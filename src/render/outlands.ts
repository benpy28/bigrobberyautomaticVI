/**
 * The land beyond the city (renderer only; Ultra and desktop High): what you see past the west, north
 * and south edges instead of a flat green plane. One merged mesh carries it all, in one vertex-coloured
 * material: rolling farmland that rises into wooded hills and ridges towards the distance (fields in a
 * patchwork with hedgerows, dry grass and scrub on the slopes, rock on the steepest, forest on the high
 * ground), low-poly trees in the woods and hedgerows, a few farmsteads, a line of pylons and a country
 * road. Its inner edge is the ground mesh's own outer edge (terrainMesh.ts `groundRect`: the same 4 m
 * vertices at the same heights), so it meets the drawn ground without a seam; the land falls into the
 * bay towards the coast. Nobody can go there (the map edge is `clampToBounds`), so none of it is in the
 * simulation.
 *
 * Ultra sees 1700 m: past the far plane the hills would end in a cut, so a ring just inside the far plane
 * follows the camera and stands up to the skyline of the land beyond it (`OutlandRing`, refilled on the
 * CPU from a coarse height grid when the camera moves; same material).
 *
 * The maths (heights, colours, placement) is pure and tested (tests/outlands.test.ts).
 */
import * as THREE from 'three';
import { shelfHeight } from './rainFloor';

/** The ground mesh's rectangle and grid (terrainMesh.ts `groundRect`). */
export interface OutlandRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  nx: number;
  nz: number;
}

/** What the outlands need from the city. */
export type OutlandCity = { terrain(x: number, z: number): number; coastX(z: number): number };

/** How far past the ground mesh the drawn land runs (m). */
export const OUT_REACH = 1800;
/** Trees (blobs and cones) stand out to this far past the ground mesh. */
const TREE_REACH = 950;

// ---- Noise (deterministic value noise; no Math.random).

function hash2(ix: number, iz: number): number {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function vnoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/** Fractal noise, 0..1. */
export function fbm(x: number, z: number, oct: number): number {
  let s = 0;
  let a = 0.5;
  let n = 0;
  for (let i = 0; i < oct; i++) {
    s += vnoise(x, z) * a;
    n += a;
    a *= 0.5;
    // rotate and scale between octaves (no grid alignment)
    const nx = x * 1.6 + z * 1.2 + 17.3;
    z = -x * 1.2 + z * 1.6 + 5.1;
    x = nx;
  }
  return s / n;
}

/** Ridged fractal noise, 0..1: sharp crests, rounded valleys. */
function ridged(x: number, z: number, oct: number): number {
  let s = 0;
  let a = 0.5;
  let n = 0;
  let w = 1;
  for (let i = 0; i < oct; i++) {
    let r = 1 - Math.abs(vnoise(x, z) * 2 - 1);
    r *= r;
    s += r * a * w;
    n += a;
    w = Math.min(1, r * 1.6);
    a *= 0.5;
    const nx = x * 1.7 + z * 1.1 + 3.7;
    z = -x * 1.1 + z * 1.7 + 11.9;
    x = nx;
  }
  return s / n;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Crop / ground colours (sRGB). */
const PAL = {
  pasture: 0x6c8a46,
  lush: 0x5a7f3c,
  wheat: 0xc0a862,
  stubble: 0xb3a676,
  ploughed: 0x7a6447,
  dryField: 0xa59b69,
  rape: 0xc8b64c,
  hedge: 0x3d5629,
  scrubA: 0x8c8857,
  scrubB: 0xa1955f,
  rock: 0x857b6d,
  forestA: 0x2f4625,
  forestB: 0x3f5b2f,
  sand: 0xcdb98b,
};
const CROPS = [PAL.pasture, PAL.lush, PAL.wheat, PAL.stubble, PAL.ploughed, PAL.dryField, PAL.pasture, PAL.wheat, PAL.rape, PAL.lush];

/**
 * The land's shape and look. `rect` is the ground mesh, `seamColor` the colour the ground is drawn in
 * at its edge (the outlands blend into it over their first metres).
 */
export class OutlandField {
  constructor(
    readonly city: OutlandCity,
    readonly rect: OutlandRect,
  ) {}

  /** Distance past the ground mesh (0 on or inside it) and the nearest point on its edge. */
  outside(x: number, z: number): { d: number; px: number; pz: number } {
    const r = this.rect;
    const px = x < r.minX ? r.minX : x > r.maxX ? r.maxX : x;
    const pz = z < r.minZ ? r.minZ : z > r.maxZ ? r.maxZ : z;
    return { d: Math.hypot(x - px, z - pz), px, pz };
  }

  /** How far inland of the coast (1 well inland, 0 at the shore). */
  private inland(x: number, z: number): number {
    return smooth(0, 1, (this.city.coastX(z) - 40 - x) / 380);
  }

  /** The bare ground (no forest canopy): the ground mesh's own height at its edge, rising into hills. */
  ground(x: number, z: number): number {
    const { d, px, pz } = this.outside(x, z);
    const seam = shelfHeight(this.city, px, pz);
    if (d <= 0) return seam;
    const w = smooth(0, 200, d);
    const macro = fbm(x * 0.0007 + 3.1, z * 0.0007 - 1.7, 3);
    const grow = Math.min(1, d / 1100) ** 0.75;
    const amp = grow * (35 + 170 * macro * macro) + smooth(1500, 4200, d) * (60 + 120 * fbm(x * 0.0004 - 8, z * 0.0004 + 2, 2));
    const ridge = ridged(x / 700 + 0.37, z / 700 - 0.91, 4);
    const roll = (fbm(x / 240, z / 240, 3) - 0.3) * (6 + 24 * Math.min(1, d / 450));
    let h = (roll + ridge * amp) * this.inland(x, z);
    h = seam * (1 - w) + h * w;
    const c = this.city.coastX(z);
    if (x > c - 6) h = Math.min(h, -Math.min(4, (x - (c - 6)) * 0.4));
    return h;
  }

  /** Slope (rise over run) of the bare ground. */
  slope(x: number, z: number, h = this.ground(x, z)): number {
    const e = 6;
    return Math.hypot(this.ground(x + e, z) - h, this.ground(x, z + e) - h) / e;
  }

  /** 0..1 woodland cover (high, steep, noisy ground; little by the city's edge or the shore). */
  forest(x: number, z: number, h: number, slope: number, d: number): number {
    if (d <= 0) return 0;
    let v = fbm(x / 430 + 7.7, z / 430 - 3.3, 4) + 0.9 * Math.min(slope, 0.5) + 0.0022 * h - 0.6;
    v -= (1 - smooth(0, 220, d)) * 0.12;
    v -= (1 - this.inland(x, z)) * 0.3;
    return smooth(0, 0.07, v);
  }

  /** Forest canopy lift far out (the woods' skyline; near the city real trees stand there instead). */
  canopy(forest: number, x: number, z: number, d: number): number {
    return forest * smooth(TREE_REACH - 250, TREE_REACH + 100, d) * (9 + 6 * vnoise(x / 37, z / 37));
  }

  /** The drawn height: bare ground plus the canopy of far woods. */
  height(x: number, z: number): number {
    const h = this.ground(x, z);
    const { d } = this.outside(x, z);
    if (d <= 0) return h;
    const s = this.slope(x, z, h);
    return h + this.canopy(this.forest(x, z, h, s, d), x, z, d);
  }

  /** A field at (x, z): its crop colour and whether a hedge runs along here. */
  field(x: number, z: number): { color: number; hedge: boolean; id: number } {
    const a = 0.35 + 1.1 * fbm(x / 2600 + 1.3, z / 2600, 2);
    const cs = Math.cos(a);
    const sn = Math.sin(a);
    const v = (-x * sn + z * cs) / 95;
    const row = Math.floor(v);
    const u = (x * cs + z * sn) / (120 + 80 * hash2(row, 7)) + hash2(row, 3) * 3.1;
    const col = Math.floor(u);
    const id = hash2(col, row);
    const eu = Math.min(u - col, col + 1 - u) * 140;
    const ev = Math.min(v - row, row + 1 - v) * 95;
    const hedge = (eu < 3.5 && hash2(col, row + 911) < 0.6) || (ev < 3.5 && hash2(col + 37, row) < 0.5);
    return { color: CROPS[Math.floor(id * CROPS.length) % CROPS.length], hedge, id };
  }

  /** The ground's colour (linear RGB into `out`). */
  color(x: number, z: number, h: number, slope: number, out: THREE.Color, seamColor: THREE.Color): THREE.Color {
    const { d } = this.outside(x, z);
    const f = this.forest(x, z, h, slope, d);
    // Rough country: dry grass and scrub, rock on the steepest.
    const sc = vnoise(x / 55, z / 55);
    out.setHex(sc > 0.5 ? PAL.scrubA : PAL.scrubB);
    tmp.setHex(PAL.lush);
    out.lerp(tmp, 0.35 * smooth(0.4, 0.8, vnoise(x / 140 + 4, z / 140)));
    // Fields on the flat, low ground.
    const flat = (1 - smooth(0.07, 0.17, slope)) * (1 - smooth(30, 75, h));
    if (flat > 0.01) {
      const fl = this.field(x, z);
      tmp.setHex(fl.hedge && d < 1100 ? PAL.hedge : fl.color);
      // a little variation within a field (wet patches, tramlines)
      tmp.multiplyScalar(0.92 + 0.16 * vnoise(x / 23, z / 23));
      out.lerp(tmp, flat);
    }
    if (slope > 0.35) out.lerp(tmp.setHex(PAL.rock), smooth(0.35, 0.7, slope) * 0.8);
    if (f > 0) out.lerp(tmp.setHex(vnoise(x / 90, z / 90) > 0.5 ? PAL.forestA : PAL.forestB), f);
    // The beach towards the bay.
    const c = this.city.coastX(z);
    if (x > c - 70) out.lerp(tmp.setHex(PAL.sand), smooth(c - 70, c - 25, x));
    // Into the ground's own colour at the seam.
    if (d < 90) out.lerp(seamColor, 1 - smooth(0, 90, d));
    return out;
  }
}
const tmp = new THREE.Color();

// ---- The loop round the ground mesh: north edge (east to west), the north-west corner, the west edge,
// the south-west corner, the south edge (west to east). The east side is the bay.

/** A point `t` m out from the ground mesh at loop parameter `s` (0..5: piece + fraction). */
export function loopPoint(r: OutlandRect, s: number, t: number): { x: number; z: number } {
  const k = Math.min(4, Math.floor(s));
  const f = s - k;
  switch (k) {
    case 0:
      return { x: r.maxX + (r.minX - r.maxX) * f, z: r.maxZ + t };
    case 1: {
      const a = Math.PI / 2 + f * (Math.PI / 2);
      return { x: r.minX + Math.cos(a) * t, z: r.maxZ + Math.sin(a) * t };
    }
    case 2:
      return { x: r.minX - t, z: r.maxZ + (r.minZ - r.maxZ) * f };
    case 3: {
      const a = Math.PI + f * (Math.PI / 2);
      return { x: r.minX + Math.cos(a) * t, z: r.minZ + Math.sin(a) * t };
    }
    default:
      return { x: r.minX + (r.maxX - r.minX) * f, z: r.minZ - t };
  }
}

/** Vertex spacing (m) at `t` m out: the ground's 4 m at the seam, coarser further out. */
export function rowSpacing(t: number): number {
  return Math.min(64, 4 + 0.036 * t);
}

/** The rows' distances out (0 = the seam). */
export function rowOffsets(reach = OUT_REACH): number[] {
  const out = [0];
  let t = 0;
  while (t < reach) {
    t += rowSpacing(t);
    out.push(Math.min(t, reach));
  }
  return out;
}

/**
 * One row's samples (loop parameters) at `t` m out. Row 0 has exactly the ground mesh's edge vertices
 * (`nx` along the north and south edges, `nz` down the west edge); its corners are one point each,
 * given twice (s = 1 and 2, 3 and 4) so the next row's corner fan hangs off the corner itself.
 */
export function rowParams(r: OutlandRect, t: number): number[] {
  const W = r.maxX - r.minX;
  const D = r.maxZ - r.minZ;
  const sp = rowSpacing(t);
  const arc = Math.ceil((t * Math.PI) / 2 / sp);
  const counts = t === 0 ? [r.nx, 1, r.nz, 1, r.nx] : [Math.ceil(W / sp), arc, Math.ceil(D / sp), arc, Math.ceil(W / sp)];
  const s: number[] = [];
  for (let k = 0; k < 5; k++) for (let i = 0; i < counts[k]; i++) s.push(k + i / counts[k]);
  s.push(5);
  return s;
}

/** The seam row's points, placed exactly as the ground mesh places its edge vertices (float32). */
export function seamPoint(r: OutlandRect, s: number): { x: number; z: number } {
  const W = r.maxX - r.minX;
  const D = r.maxZ - r.minZ;
  const gx = (ix: number) => Math.fround(r.minX + (ix * W) / r.nx);
  const gz = (iz: number) => Math.fround(r.minZ + (iz * D) / r.nz);
  const k = Math.min(4, Math.floor(s));
  const f = s - k;
  switch (k) {
    case 0:
      return { x: gx(r.nx - Math.round(f * r.nx)), z: gz(r.nz) };
    case 1:
      return { x: gx(0), z: gz(r.nz) };
    case 2:
      return { x: gx(0), z: gz(r.nz - Math.round(f * r.nz)) };
    case 3:
      return { x: gx(0), z: gz(0) };
    default:
      return { x: gx(Math.round(f * r.nx)), z: gz(0) };
  }
}

/** Plain geometry arrays (Node-testable). */
export interface OutlandArrays {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  index: Uint32Array;
  /** Vertices of the land (the rest are trees, farms, pylons, the road). */
  landVerts: number;
  trees: number;
  farms: number;
  pylons: number;
}

class Builder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  get count(): number {
    return this.pos.length / 3;
  }
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: THREE.Color): number {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.col.push(c.r, c.g, c.b);
    return this.count - 1;
  }
  /** A triangle facing up / outwards (the winding is fixed by `face`: the direction it should face). */
  tri(a: number, b: number, c: number, fx = 0, fy = 1, fz = 0): void {
    const P = this.pos;
    const ux = P[b * 3] - P[a * 3];
    const uy = P[b * 3 + 1] - P[a * 3 + 1];
    const uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3];
    const vy = P[c * 3 + 1] - P[a * 3 + 1];
    const vz = P[c * 3 + 2] - P[a * 3 + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const dot = nx * fx + ny * fy + nz * fz;
    if (dot === 0 && nx === 0 && ny === 0 && nz === 0) return; // degenerate
    if (dot >= 0) this.idx.push(a, b, c);
    else this.idx.push(a, c, b);
  }
  /** A flat-shaded quad (four corners in order round it), facing `n`. */
  quad(p: number[][], n: number[], c: THREE.Color): void {
    const i = p.map((q) => this.vert(q[0], q[1], q[2], n[0], n[1], n[2], c));
    this.tri(i[0], i[1], i[2], n[0], n[1], n[2]);
    this.tri(i[0], i[2], i[3], n[0], n[1], n[2]);
  }
}

/** A box with a gable or flat roof (a farm building), turned `a` about y, sat on height `y`. */
function farmBuilding(B: Builder, x: number, y: number, z: number, a: number, w: number, d: number, h: number, roofH: number, wall: THREE.Color, roof: THREE.Color): void {
  const cs = Math.cos(a);
  const sn = Math.sin(a);
  const P = (u: number, v: number, yy: number) => [x + u * cs - v * sn, yy, z + u * sn + v * cs];
  const N = (u: number, v: number) => [u * cs - v * sn, 0, u * sn + v * cs];
  const hw = w / 2;
  const hd = d / 2;
  const y0 = y - 1.5;
  const y1 = y + h;
  // walls
  B.quad([P(-hw, -hd, y0), P(hw, -hd, y0), P(hw, -hd, y1), P(-hw, -hd, y1)], N(0, -1), wall);
  B.quad([P(hw, hd, y0), P(-hw, hd, y0), P(-hw, hd, y1), P(hw, hd, y1)], N(0, 1), wall);
  B.quad([P(-hw, hd, y0), P(-hw, -hd, y0), P(-hw, -hd, y1), P(-hw, hd, y1)], N(-1, 0), wall);
  B.quad([P(hw, -hd, y0), P(hw, hd, y0), P(hw, hd, y1), P(hw, -hd, y1)], N(1, 0), wall);
  // gable ends and the two roof slopes (ridge along u)
  const yr = y1 + roofH;
  const gl = [P(-hw, -hd, y1), P(-hw, hd, y1), P(-hw, 0, yr)].map((q) => B.vert(q[0], q[1], q[2], ...(N(-1, 0) as [number, number, number]), wall));
  B.tri(gl[0], gl[1], gl[2], ...(N(-1, 0) as [number, number, number]));
  const gr = [P(hw, -hd, y1), P(hw, hd, y1), P(hw, 0, yr)].map((q) => B.vert(q[0], q[1], q[2], ...(N(1, 0) as [number, number, number]), wall));
  B.tri(gr[0], gr[1], gr[2], ...(N(1, 0) as [number, number, number]));
  const ov = 0.6; // eaves
  const sl = Math.hypot(hd, roofH);
  const ns = [N(0, -roofH / sl)[0], hd / sl, N(0, -roofH / sl)[2]];
  B.quad([P(-hw - ov, -hd - ov, y1 - 0.3), P(hw + ov, -hd - ov, y1 - 0.3), P(hw + ov, 0, yr), P(-hw - ov, 0, yr)], ns, roof);
  const nn = [N(0, roofH / sl)[0], hd / sl, N(0, roofH / sl)[2]];
  B.quad([P(hw + ov, hd + ov, y1 - 0.3), P(-hw - ov, hd + ov, y1 - 0.3), P(-hw - ov, 0, yr), P(hw + ov, 0, yr)], nn, roof);
}

/** A tree: a rounded crown (broadleaf) or a cone (conifer), smooth normals out from its axis. */
function tree(B: Builder, x: number, y: number, z: number, h: number, r: number, conifer: boolean, c: THREE.Color, spin: number): void {
  const sides = 5;
  const dark = c.clone().multiplyScalar(0.55);
  const lite = c.clone().multiplyScalar(1.12);
  const ring = (yy: number, rr: number, col: THREE.Color, ny: number): number[] => {
    const out: number[] = [];
    for (let i = 0; i < sides; i++) {
      const a = spin + (i / sides) * Math.PI * 2;
      const cx = Math.cos(a);
      const sz = Math.sin(a);
      const l = Math.hypot(1, ny);
      out.push(B.vert(x + cx * rr, yy, z + sz * rr, cx / l, ny / l, sz / l, col));
    }
    return out;
  };
  const fan = (center: number, rg: number[], up: boolean) => {
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      B.tri(center, rg[i], rg[j], 0, up ? 1 : -1, 0);
    }
  };
  const band = (a: number[], b: number[]) => {
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const p = B.pos;
      const ox = p[a[i] * 3] - x;
      const oz = p[a[i] * 3 + 2] - z;
      B.tri(a[i], b[i], b[j], ox, 0, oz);
      B.tri(a[i], b[j], a[j], ox, 0, oz);
    }
  };
  if (conifer) {
    const base = ring(y + h * 0.12, r, dark, 0.45);
    const top = B.vert(x, y + h, z, 0, 1, 0, lite);
    const bot = B.vert(x, y + h * 0.08, z, 0, -1, 0, dark);
    fan(top, base, true);
    fan(bot, base, false);
  } else {
    const r1 = ring(y + h * 0.42, r, c, -0.1);
    const r2 = ring(y + h * 0.78, r * 0.68, lite, 0.7);
    const top = B.vert(x, y + h, z, 0, 1, 0, lite);
    const bot = B.vert(x, y + h * 0.12, z, 0, -1, 0, dark);
    band(r1, r2);
    fan(top, r2, true);
    fan(bot, r1, false);
  }
}

/**
 * Build the outlands' arrays. `seamColor` (linear) is the ground's colour at the ground mesh's edge.
 */
export function buildOutlandArrays(city: OutlandCity, rect: OutlandRect, seamColor: THREE.Color): OutlandArrays {
  const F = new OutlandField(city, rect);
  const B = new Builder();
  const c = new THREE.Color();
  // ---- The land: rows out from the seam, stitched by walking both rows along the loop.
  const rows = rowOffsets();
  let prev: { s: number[]; v: number[] } | null = null;
  for (const t of rows) {
    const s = rowParams(rect, t);
    const v: number[] = [];
    for (let i = 0; i < s.length; i++) {
      const p = t === 0 ? seamPoint(rect, s[i]) : loopPoint(rect, s[i], t);
      const g = t === 0 ? shelfHeight(city, p.x, p.z) : F.ground(p.x, p.z);
      const sl = t === 0 ? 0 : F.slope(p.x, p.z, g);
      const d = t;
      const f = F.forest(p.x, p.z, g, sl, d);
      const y = g + F.canopy(f, p.x, p.z, d);
      F.color(p.x, p.z, g, sl, c, seamColor);
      v.push(B.vert(p.x, t === 0 ? Math.fround(y) : y, p.z, 0, 1, 0, c));
    }
    if (prev) {
      const A = prev;
      let i = 0;
      let j = 0;
      while (i < A.v.length - 1 || j < v.length - 1) {
        if (i < A.v.length - 1 && (j === v.length - 1 || A.s[i + 1] <= s[j + 1])) {
          B.tri(A.v[i], v[j], A.v[i + 1]);
          i++;
        } else {
          B.tri(A.v[i], v[j], v[j + 1]);
          j++;
        }
      }
    }
    prev = { s, v };
  }
  const landVerts = B.count;
  // Smooth normals for the land.
  {
    const N = new Float32Array(landVerts * 3);
    const P = B.pos;
    for (let q = 0; q < B.idx.length; q += 3) {
      const a = B.idx[q];
      const b = B.idx[q + 1];
      const cc = B.idx[q + 2];
      const ux = P[b * 3] - P[a * 3];
      const uy = P[b * 3 + 1] - P[a * 3 + 1];
      const uz = P[b * 3 + 2] - P[a * 3 + 2];
      const vx = P[cc * 3] - P[a * 3];
      const vy = P[cc * 3 + 1] - P[a * 3 + 1];
      const vz = P[cc * 3 + 2] - P[a * 3 + 2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      for (const k of [a, b, cc]) {
        N[k * 3] += nx;
        N[k * 3 + 1] += ny;
        N[k * 3 + 2] += nz;
      }
    }
    for (let k = 0; k < landVerts; k++) {
      const l = Math.hypot(N[k * 3], N[k * 3 + 1], N[k * 3 + 2]) || 1;
      B.nor[k * 3] = N[k * 3] / l;
      B.nor[k * 3 + 1] = N[k * 3 + 1] / l;
      B.nor[k * 3 + 2] = N[k * 3 + 2] / l;
    }
  }
  // ---- Trees: woods (dense), hedgerows and lone field trees, out to TREE_REACH.
  let trees = 0;
  const cell = 13;
  const r = rect;
  const leaf = new THREE.Color();
  for (let gz = Math.floor((r.minZ - TREE_REACH) / cell); gz <= Math.ceil((r.maxZ + TREE_REACH) / cell); gz++) {
    for (let gx = Math.floor((r.minX - TREE_REACH) / cell); gx <= Math.ceil(r.maxX / cell); gx++) {
      const x = (gx + hash2(gx, gz + 101)) * cell;
      const z = (gz + hash2(gx + 57, gz)) * cell;
      const { d } = F.outside(x, z);
      if (d < 8 || d > TREE_REACH) continue;
      if (x > city.coastX(z) - 60) continue;
      const g = F.ground(x, z);
      const sl = F.slope(x, z, g);
      const f = F.forest(x, z, g, sl, d);
      const roll = hash2(gx * 7 + 3, gz * 13 + 5);
      const fade = 1 - smooth(TREE_REACH - 200, TREE_REACH, d);
      let p = f * 0.85;
      const flat = (1 - smooth(0.07, 0.17, sl)) * (1 - smooth(30, 75, g));
      if (f < 0.5 && flat > 0.5) {
        const fl = F.field(x, z);
        if (fl.hedge) p = 0.45;
        else if (fl.id < 0.18) p = 0.02; // lone trees in the pasture
      } else if (f < 0.5) p = Math.max(p, 0.06); // scattered scrub trees on the slopes
      if (roll > p * fade) continue;
      const conifer = g > 45 || hash2(gx + 5, gz - 9) < (f > 0.5 ? 0.35 : 0.1);
      const size = 0.75 + 0.6 * hash2(gx - 3, gz + 17);
      const h = (conifer ? 15 : 11) * size;
      const rad = (conifer ? 3.2 : 4.6) * size;
      leaf.setHex(conifer ? 0x2c4423 : 0x3f5f2c).lerp(tmp.setHex(0x56703a), hash2(gx + 1, gz + 1) * 0.6);
      tree(B, x, g - 0.3, z, h, rad, conifer, leaf, roll * 6.28);
      trees++;
    }
  }
  // ---- Farmsteads: a house and a barn (sometimes a shed) in the fields.
  let farms = 0;
  const wallCols = [0xd9d2c0, 0xe4e1d8, 0x9a5c46, 0xc8bba0];
  const roofCols = [0x4a4a4e, 0x7a3b2e, 0x5d4a3c, 0x6b6e72];
  const barnCols = [0x8a3a2c, 0x8d9196, 0x6e5a44];
  const fc = 240;
  for (let gz = Math.floor((r.minZ - 1400) / fc); gz <= Math.ceil((r.maxZ + 1400) / fc); gz++) {
    for (let gx = Math.floor((r.minX - 1400) / fc); gx <= Math.ceil(r.maxX / fc); gx++) {
      if (hash2(gx + 200, gz - 300) > 0.3) continue;
      const x = (gx + 0.2 + 0.6 * hash2(gx, gz + 7)) * fc;
      const z = (gz + 0.2 + 0.6 * hash2(gx + 9, gz)) * fc;
      const { d } = F.outside(x, z);
      if (d < 60 || d > 1400 || x > city.coastX(z) - 120) continue;
      const g = F.ground(x, z);
      const sl = F.slope(x, z, g);
      if (sl > 0.08 || F.forest(x, z, g, sl, d) > 0.2) continue;
      const a = 0.35 + 1.1 * fbm(x / 2600 + 1.3, z / 2600, 2) + (hash2(gx, gz) > 0.5 ? Math.PI / 2 : 0);
      const k = hash2(gx - 11, gz + 13);
      const wall = new THREE.Color(wallCols[Math.floor(k * 4)]);
      const roof = new THREE.Color(roofCols[Math.floor(hash2(gx, gz + 1) * 4)]);
      farmBuilding(B, x, g, z, a, 11, 8, 5.5, 3.2, wall, roof);
      const bx = x + Math.cos(a) * 22 - Math.sin(a) * 8;
      const bz = z + Math.sin(a) * 22 + Math.cos(a) * 8;
      const barn = new THREE.Color(barnCols[Math.floor(hash2(gx + 1, gz) * 3)]);
      farmBuilding(B, bx, F.ground(bx, bz), bz, a, 20, 11, 6.5, 4, barn, tmp.setHex(0x55585c).clone());
      if (k > 0.5) {
        const sx = x - Math.sin(a) * 16;
        const sz = z + Math.cos(a) * 16;
        farmBuilding(B, sx, F.ground(sx, sz), sz, a + Math.PI / 2, 8, 6, 3.5, 1.6, barn, roof);
      }
      // a few trees round the yard
      for (let i = 0; i < 4; i++) {
        const tx = x + (hash2(gx + i, gz - i) - 0.5) * 50;
        const tz = z + (hash2(gx - i, gz + i * 3) - 0.5) * 50;
        if (Math.hypot(tx - x, tz - z) < 12 || Math.hypot(tx - bx, tz - bz) < 14) continue;
        tree(B, tx, F.ground(tx, tz) - 0.3, tz, 12, 5, false, leaf.setHex(0x46652f), i);
        trees++;
      }
      farms++;
    }
  }
  // ---- A country road and a line of pylons, following the city round at a distance.
  const pathAt = (s: number, base: number, wig: number) => loopPoint(r, s, base + (fbm(s * 3.1 + 1.7, base * 0.01, 3) - 0.5) * wig);
  const road = new THREE.Color(0x5b5b5e);
  {
    const N = 2400;
    let last: { l: number; r: number } | null = null;
    for (let i = 0; i <= N; i++) {
      const s = (i / N) * 5;
      const p = pathAt(s, 360, 240);
      const q = pathAt(Math.min(5, s + 0.002), 360, 240);
      const p0 = i ? pathAt(Math.max(0, s - 0.002), 360, 240) : p;
      const tx = q.x - p0.x;
      const tz = q.z - p0.z;
      const tl = Math.hypot(tx, tz) || 1;
      const nx = -tz / tl;
      const nz = tx / tl;
      if (p.x > city.coastX(p.z) - 90) {
        last = null;
        continue;
      }
      const hw = 3.4;
      const ax = p.x + nx * hw;
      const az = p.z + nz * hw;
      const bx = p.x - nx * hw;
      const bz = p.z - nz * hw;
      const shade = 0.9 + 0.1 * vnoise(s * 400, 1);
      c.copy(road).multiplyScalar(shade);
      const l = B.vert(ax, F.height(ax, az) + 0.45, az, 0, 1, 0, c);
      const rr = B.vert(bx, F.height(bx, bz) + 0.45, bz, 0, 1, 0, c);
      if (last) {
        B.tri(last.l, last.r, rr);
        B.tri(last.l, rr, l);
      }
      last = { l, r: rr };
    }
  }
  let pylons = 0;
  {
    const steel = new THREE.Color(0x9a9ea3);
    const W = r.maxX - r.minX;
    const D = r.maxZ - r.minZ;
    const t0 = 560;
    const len = 2 * W + D + Math.PI * t0;
    const n = Math.floor(len / 330);
    for (let i = 0; i <= n; i++) {
      const s = (i / n) * 5;
      const p = pathAt(s, t0, 140);
      if (p.x > city.coastX(p.z) - 160) continue;
      const q = pathAt(Math.min(5, s + 0.01), t0, 140);
      const a = Math.atan2(q.z - p.z, q.x - p.x);
      const g = F.ground(p.x, p.z);
      if (F.forest(p.x, p.z, g, F.slope(p.x, p.z, g), F.outside(p.x, p.z).d) > 0.6) continue;
      pylon(B, p.x, g, p.z, a, steel);
      pylons++;
    }
  }
  return {
    position: new Float32Array(B.pos),
    normal: new Float32Array(B.nor),
    color: new Float32Array(B.col),
    index: new Uint32Array(B.idx),
    landVerts,
    trees,
    farms,
    pylons,
  };
}

/** A lattice pylon as a tapered four-sided mast with two cross-arms (the line runs along `a`). */
function pylon(B: Builder, x: number, y: number, z: number, a: number, col: THREE.Color): void {
  const cs = Math.cos(a);
  const sn = Math.sin(a);
  // arms run across the line
  const P = (u: number, v: number, yy: number) => [x + u * cs - v * sn, yy, z + u * sn + v * cs];
  const H = 36;
  const b0 = 3.2;
  const b1 = 0.7;
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  for (let k = 0; k < 4; k++) {
    const [u0, v0] = corners[k];
    const [u1, v1] = corners[(k + 1) % 4];
    const nu = (u0 + u1) / 2;
    const nv = (v0 + v1) / 2;
    const n = P(nu, nv, 0);
    B.quad([P(u0 * b0, v0 * b0, y - 1), P(u1 * b0, v1 * b0, y - 1), P(u1 * b1, v1 * b1, y + H), P(u0 * b1, v0 * b1, y + H)], [n[0] - x, 0.2, n[2] - z], col);
  }
  for (const [ah, half] of [
    [H - 6, 9],
    [H - 12, 7],
  ]) {
    const t = 0.45;
    B.quad([P(-t, -half, ah - t), P(t, -half, ah - t), P(t, half, ah - t), P(-t, half, ah - t)], [0, -1, 0], col);
    B.quad([P(-t, half, ah + t), P(t, half, ah + t), P(t, -half, ah + t), P(-t, -half, ah + t)], [0, 1, 0], col);
    const sNeg = P(-1, 0, 0);
    const sPos = P(1, 0, 0);
    B.quad([P(-t, -half, ah - t), P(-t, half, ah - t), P(-t, half, ah + t), P(-t, -half, ah + t)], [sNeg[0] - x, 0, sNeg[2] - z], col);
    B.quad([P(t, half, ah - t), P(t, -half, ah - t), P(t, -half, ah + t), P(t, half, ah + t)], [sPos[0] - x, 0, sPos[2] - z], col);
  }
}

/** The outlands' one material (vertex colours; shared by the land and the ring: one program). */
export function outlandMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  m.name = 'outlands';
  return m;
}

/** The merged mesh. */
export function buildOutlands(city: OutlandCity, rect: OutlandRect, seamColor: THREE.Color, material: THREE.Material): THREE.Mesh {
  const a = buildOutlandArrays(city, rect, seamColor);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(a.position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(a.normal, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(a.color, 3));
  geo.setIndex(new THREE.BufferAttribute(a.index, 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'outlands';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = false;
  mesh.userData.outlands = { trees: a.trees, farms: a.farms, pylons: a.pylons };
  return mesh;
}

// ---- Ultra: the skyline past the far plane.

/** A coarse grid of the outlands' drawn height (NaN over the ground mesh), for the ring. */
export class OutlandHeights {
  readonly minX: number;
  readonly minZ: number;
  readonly nx: number;
  readonly nz: number;
  readonly h: Float32Array;
  /** The land's colour per cell (linear RGB). */
  readonly c: Float32Array;
  constructor(
    F: OutlandField,
    readonly cell = 48,
    far = 5200,
  ) {
    const r = F.rect;
    this.minX = r.minX - far;
    this.minZ = r.minZ - far;
    this.nx = Math.ceil((r.maxX + 200 - this.minX) / cell) + 1;
    this.nz = Math.ceil((r.maxZ + far - this.minZ) / cell) + 1;
    this.h = new Float32Array(this.nx * this.nz);
    this.c = new Float32Array(this.nx * this.nz * 3);
    const col = new THREE.Color();
    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) {
        const x = this.minX + i * cell;
        const z = this.minZ + j * cell;
        const k = j * this.nx + i;
        const { d } = F.outside(x, z);
        if (d <= 0) {
          this.h[k] = NaN;
          continue;
        }
        const g = F.ground(x, z);
        const sl = F.slope(x, z, g);
        this.h[k] = g + F.canopy(F.forest(x, z, g, sl, d), x, z, d);
        F.color(x, z, g, sl, col, col);
        this.c[k * 3] = col.r;
        this.c[k * 3 + 1] = col.g;
        this.c[k * 3 + 2] = col.b;
      }
    }
  }

  /** The cell nearest (x, z), or -1 off the grid. */
  cellAt(x: number, z: number): number {
    const i = Math.round((x - this.minX) / this.cell);
    const j = Math.round((z - this.minZ) / this.cell);
    return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? -1 : j * this.nx + i;
  }

  /** Bilinear height, NaN off the grid or over the ground mesh. */
  at(x: number, z: number): number {
    const fx = (x - this.minX) / this.cell;
    const fz = (z - this.minZ) / this.cell;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= this.nx - 1 || j >= this.nz - 1) return NaN;
    const u = fx - i;
    const v = fz - j;
    const k = j * this.nx + i;
    const H = this.h;
    return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + this.nx] * (1 - u) + H[k + this.nx + 1] * u) * v;
  }
}

/** Ring samples round the camera. */
export const RING_SEGMENTS = 360;
/** Samples along each ray past the ring. */
const RING_STEPS = 44;

/**
 * The skyline of the land past `R` m from the camera, seen from (cx, cy, cz): per azimuth, the height
 * at `R` (the drawn land's there, the ring starts below it) and the height at `R` that hides
 * everything further out (`top`). Pure.
 */
export function ringProfile(H: OutlandHeights, cx: number, cy: number, cz: number, R: number, ground: (x: number, z: number) => number, out: Float32Array, cells?: Int32Array): Float32Array {
  for (let k = 0; k < RING_SEGMENTS; k++) {
    const a = (k / RING_SEGMENTS) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const x0 = cx + dx * R;
    const z0 = cz + dz * R;
    let h0 = H.at(x0, z0);
    if (Number.isNaN(h0)) h0 = ground(x0, z0);
    let best = -Infinity;
    let bd = R;
    for (let s = 1; s <= RING_STEPS; s++) {
      const d = R + 40 * s + 3.2 * s * s;
      const h = H.at(cx + dx * d, cz + dz * d);
      if (Number.isNaN(h)) continue;
      const e = (h - cy) / d;
      if (e > best) {
        best = e;
        bd = d;
      }
    }
    if (cells) {
      // colours: the land just short of the skyline (below it), and the skyline itself
      cells[k * 2] = H.cellAt(cx + dx * (bd - 60), cz + dz * (bd - 60));
      cells[k * 2 + 1] = H.cellAt(cx + dx * bd, cz + dz * bd);
    }
    const top = best === -Infinity ? h0 - 30 : Math.max(h0 - 30, cy + best * R);
    out[k * 2] = h0 - 30;
    out[k * 2 + 1] = top;
  }
  return out;
}

/**
 * How far out the ring stands: inside the far plane, and nearer than where Ultra's post passes take the
 * depth buffer for sky (depth >= SKY_DEPTH: no haze, no light; ultra.ts / ssgi.ts). With a 0.1 m near
 * plane that is ~1450 m of a 1700 m far plane; land drawn past it stood out unhazed along the skyline.
 */
export function ringRadius(near: number, far: number): number {
  const zSky = near / Math.max(1e-9, 1 - (SKY_DEPTH * (far - near)) / far);
  return Math.min(far * 0.93, zSky * 0.9);
}
/** The post chain's "this is sky" depth (ultra.ts, ssgi.ts). */
export const SKY_DEPTH = 0.99999;

/** The ring mesh (Ultra): two rows of vertices round the camera, refilled when the camera moves. */
export class OutlandRing {
  readonly mesh: THREE.Mesh;
  private readonly profile = new Float32Array(RING_SEGMENTS * 2);
  private readonly cells = new Int32Array(RING_SEGMENTS * 2);
  private lx = NaN;
  private lz = NaN;
  private ly = NaN;
  private lr = NaN;
  constructor(
    private readonly H: OutlandHeights,
    private readonly ground: (x: number, z: number) => number,
    material: THREE.Material,
  ) {
    const n = RING_SEGMENTS + 1;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 2 * 3);
    const nor = new Float32Array(n * 2 * 3);
    const col = new Float32Array(n * 2 * 3);
    const lo = new THREE.Color(0x5a6a40);
    const hi = new THREE.Color(0x3e5232);
    for (let k = 0; k < n * 2; k++) {
      nor[k * 3 + 1] = 1;
      const c = k % 2 ? hi : lo;
      col[k * 3] = c.r;
      col[k * 3 + 1] = c.g;
      col[k * 3 + 2] = c.b;
    }
    const idx: number[] = [];
    for (let k = 0; k < RING_SEGMENTS; k++) {
      const a = k * 2;
      const b = a + 2;
      // faces the camera (inwards)
      idx.push(a, b + 1, a + 1, a, b, b + 1);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(idx);
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.name = 'outlands-ring';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.matrixAutoUpdate = false;
  }

  /** Refill round the camera (only when it has moved a few metres or the far plane changed). */
  update(cx: number, cy: number, cz: number, near: number, far: number): void {
    const R = ringRadius(near, far);
    if (Math.abs(cx - this.lx) < 4 && Math.abs(cz - this.lz) < 4 && Math.abs(cy - this.ly) < 2 && Math.abs(R - this.lr) < 1) return;
    this.lx = cx;
    this.lz = cz;
    this.ly = cy;
    this.lr = R;
    const P = ringProfile(this.H, cx, cy, cz, R, this.ground, this.profile, this.cells);
    const attr = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const A = attr.array as Float32Array;
    const cAttr = this.mesh.geometry.attributes.color as THREE.BufferAttribute;
    const C = cAttr.array as Float32Array;
    const HC = this.H.c;
    for (let k = 0; k <= RING_SEGMENTS; k++) {
      const m = k % RING_SEGMENTS;
      const a = (m / RING_SEGMENTS) * Math.PI * 2;
      const x = cx + Math.cos(a) * R;
      const z = cz + Math.sin(a) * R;
      A[k * 6] = x;
      A[k * 6 + 1] = P[m * 2];
      A[k * 6 + 2] = z;
      A[k * 6 + 3] = x;
      A[k * 6 + 4] = P[m * 2 + 1];
      A[k * 6 + 5] = z;
      for (let e = 0; e < 2; e++) {
        const q = this.cells[m * 2 + e];
        const o = k * 6 + e * 3;
        if (q < 0) continue;
        C[o] = HC[q * 3];
        C[o + 1] = HC[q * 3 + 1];
        C[o + 2] = HC[q * 3 + 2];
      }
    }
    attr.needsUpdate = true;
    cAttr.needsUpdate = true;
  }
}
