/**
 * Ultra vehicles: lofted body surfaces. A body is swept along its length as a
 * stack of rounded cross-sections (superellipse halves around a "bulge" line),
 * each sized by smooth side-, plan- and top-view profile functions: plan-view
 * rounded corners, a bonnet that falls away to the nose, a boot deck, wheel
 * arches cut out of the sill line. The glasshouse is lofted the same way (raked
 * screens blended into a crowned roof, tumblehome) and split, quad by quad, into
 * window glass, pillars, roof and black trim. Everything is baked into a "Kit"
 * of triangle buckets that later become a handful of merged meshes per car.
 * Pure geometry: nothing here touches the simulation.
 */
import * as THREE from 'three';

// ------------------------------------------------------------------ kit

/** Triangle soup per bucket: position + normal + uv, plus the body-space copy the paint shader reads. */
export class Tris {
  pos: number[] = [];
  nrm: number[] = [];
  uv: number[] = [];
  /** Signed distance into a window (glass where > 0, paint where < 0); -1 elsewhere. */
  win: number[] = [];
  /** A second window distance (side glass on the glasshouse paint): the shader takes the max per pixel. */
  win2: number[] = [];
}

/** A bucket key is "material|role|region". */
export class Kit {
  readonly buckets = new Map<string, Tris>();
  constructor(readonly halfL: number, readonly halfW: number) {}

  bucket(key: string): Tris {
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, (b = new Tris()));
    return b;
  }

  region(x: number, z: number): string {
    const rz = z > 0.42 * this.halfL ? 'F' : z < -0.42 * this.halfL ? 'B' : 'M';
    const rx = x > 0.55 * this.halfW ? 'L' : x < -0.55 * this.halfW ? 'R' : 'C';
    return rz + rx;
  }

  /** Bake a geometry (any indexed/non-indexed, with normals) into a bucket through `m`. */
  add(mat: string, role: string, geo: THREE.BufferGeometry, m: THREE.Matrix4, region?: string): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute | undefined;
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const flip = m.determinant() < 0;
    const v = new THREE.Vector3();
    const c = new THREE.Vector3();
    if (!region) {
      const bb = new THREE.Box3().setFromBufferAttribute(p);
      bb.getCenter(c).applyMatrix4(m);
      region = this.region(c.x, c.z);
    }
    const b = this.bucket(`${mat}|${role}|${region}`);
    for (let i = 0; i < p.count; i += 3) {
      const order = flip ? [0, 2, 1] : [0, 1, 2];
      for (const k of order) {
        const j = i + k;
        v.fromBufferAttribute(p, j).applyMatrix4(m);
        b.pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(n, j).applyMatrix3(nm).normalize();
        b.nrm.push(v.x, v.y, v.z);
        if (uv) b.uv.push(uv.getX(j), uv.getY(j));
        else b.uv.push(0, 0);
        b.win.push(-1);
        b.win2.push(-1);
      }
    }
    if (g !== geo) g.dispose();
  }

  tri(key: string, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, na: THREE.Vector3, nb: THREE.Vector3, nc: THREE.Vector3, uv?: number[], win?: number[], win2?: number[]): void {
    const t = this.bucket(key);
    t.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    t.nrm.push(na.x, na.y, na.z, nb.x, nb.y, nb.z, nc.x, nc.y, nc.z);
    if (uv) t.uv.push(...uv);
    else t.uv.push(0, 0, 0, 0, 0, 0);
    if (win) t.win.push(...win);
    else t.win.push(-1, -1, -1);
    if (win2) t.win2.push(...win2);
    else t.win2.push(-1, -1, -1);
  }
}

// ------------------------------------------------------------------ design

export interface Design {
  L: number;
  W: number;
  wheelR: number;
  /** Ground clearance line (sill bottom). */
  sill: number;
  belt: number;
  roof: number;
  axles: number[];
  /** Wheel arch radius. */
  ar: number;
  /** Lower body extents (a lorry cab only covers the front). */
  zMin: number;
  zMax: number;
  /** Glasshouse: base front/rear on the beltline, roof front/rear. */
  zfb: number;
  zrb: number;
  zft: number;
  zrt: number;
  noseY: number;
  tailY: number;
  bonnetPow: number;
  rPlanF: number;
  rPlanR: number;
  rTopF: number;
  rTopR: number;
  rBotF: number;
  rBotR: number;
  nTop: number;
  nBot: number;
  /** Bulge (widest) line as a fraction from sill to belt. */
  bulge: number;
  /** Extra half-width over the arches. */
  flare: number;
  /** Glasshouse. */
  nGlass: number;
  tumble: number;
  roofSag: number;
  /** Side window rear edge on the beltline, and its lean (m forward per m up). */
  dloRear: number;
  dloLean: number;
  /** Side window front edge (0 = all the way to the A-pillar). */
  dloFront: number;
  /** Black pillars between the side windows. */
  pillars: number[];
  pillarW: number;
  /** No roof (convertible): just the windscreen. */
  open: boolean;
  /** Lower-body top within the cabin rises this far above the belt (hidden inside the glass). */
  cabinHump: number;
  /** Pickup: load bed from the cab back to the tail. */
  bedFrom?: number;
  /** Pickup: the bed floor height (the lower shell drops to it behind bedFrom; walls are added separately). */
  bedFloor?: number;
  /** How far the side glass sits in from the body side at the beltline (the shoulder ledge). */
  glassInset?: number;
  /** Extra width over the rear wheels (wide hips). */
  hips?: number;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** How much a profile falls away within radius r of either end (a quarter circle). */
function endRound(z: number, zMin: number, zMax: number, rF: number, rR: number): number {
  if (rF > 0 && z > zMax - rF) {
    const d = Math.min(rF, z - (zMax - rF));
    return rF - Math.sqrt(Math.max(0, rF * rF - d * d));
  }
  if (rR > 0 && z < zMin + rR) {
    const d = Math.min(rR, zMin + rR - z);
    return rR - Math.sqrt(Math.max(0, rR * rR - d * d));
  }
  return 0;
}

export interface Section {
  hw: number;
  yBot: number;
  yMax: number;
  yTop: number;
}

/** The lower body's cross-section at station z. */
export function section(d: Design, z: number): Section {
  let hw = d.W / 2 - endRound(z, d.zMin, d.zMax, d.rPlanF, d.rPlanR);
  // Arch flares and the arch cut-outs.
  let arch = -1;
  for (const ax of d.axles) {
    const dz = z - ax;
    hw += d.flare * Math.exp(-(dz * dz) / (d.ar * d.ar * 0.9));
    if (d.hips && ax === d.axles[d.axles.length - 1]) hw += d.hips * Math.exp(-(dz * dz) / (d.ar * d.ar * 2.2));
    if (Math.abs(dz) < d.ar) arch = Math.max(arch, d.wheelR + Math.sqrt(d.ar * d.ar - dz * dz));
  }
  // Top: bonnet, cabin, boot deck.
  let top: number;
  const cowl = d.belt - 0.015;
  if (z >= d.zfb) {
    const u = clamp((z - d.zfb) / Math.max(0.01, d.zMax - d.zfb), 0, 1);
    top = cowl + (d.noseY - cowl) * Math.pow(u, d.bonnetPow);
  } else if (z >= d.zrb) top = d.belt;
  else {
    const u = clamp((d.zrb - z) / Math.max(0.01, d.zrb - d.zMin), 0, 1);
    top = d.belt + (d.tailY - d.belt) * Math.pow(u, 1.5);
  }
  if (d.bedFrom !== undefined && d.bedFloor !== undefined && z < d.bedFrom) top = d.bedFloor;
  // Inside the glasshouse the lower shell rises a little so the glass meets it flush at the belt.
  const inCab = smooth(d.zrb - 0.02, d.zrb + 0.12, z) * (1 - smooth(d.zfb - 0.12, d.zfb + 0.02, z));
  top += d.cabinHump * inCab;
  top -= endRound(z, d.zMin, d.zMax, d.rTopF, d.rTopR);
  let bot = d.sill + endRound(z, d.zMin, d.zMax, d.rBotF, d.rBotR);
  // Overhangs: the bumpers' lower edge climbs a little towards the ends (approach/departure).
  const fa = d.axles[0] + d.ar;
  const ra = d.axles[d.axles.length - 1] - d.ar;
  if (z > fa) bot += (z - fa) * 0.05;
  if (z < ra) bot += (ra - z) * 0.06;
  if (arch > 0) bot = Math.max(bot, arch);
  bot = Math.min(bot, top - 0.04);
  let yMax = d.sill + (d.belt - d.sill) * d.bulge;
  // Over the arches the opening's lip is a short turned-in edge, not a deep underside.
  yMax = clamp(Math.max(yMax, bot + (arch > 0 && bot >= arch - 1e-6 ? 0.022 : 0.035)), bot + 0.02, top - 0.02);
  return { hw, yBot: bot, yMax, yTop: top };
}

/** Half-width of the lower body at height y, station z (exact, analytic). */
export function sectionX(d: Design, z: number, y: number): number {
  const s = section(d, z);
  if (y >= s.yMax) {
    const t = clamp((y - s.yMax) / (s.yTop - s.yMax), 0, 1);
    return s.hw * Math.pow(1 - Math.pow(t, d.nTop), 1 / d.nTop);
  }
  const t = clamp((s.yMax - y) / (s.yMax - s.yBot), 0, 1);
  return s.hw * Math.pow(1 - Math.pow(t, d.nBot), 1 / d.nBot);
}

/** Resample a 2D polyline to `n` points evenly spaced along its length. */
function resample(pts: [number, number][], n: number): [number, number][] {
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = acc[acc.length - 1] || 1;
  const out: [number, number][] = [];
  let k = 0;
  for (let i = 0; i < n; i++) {
    const s = (i / (n - 1)) * total;
    while (k < acc.length - 2 && acc[k + 1] < s) k++;
    const t = clamp((s - acc[k]) / Math.max(1e-9, acc[k + 1] - acc[k]), 0, 1);
    out.push([pts[k][0] + (pts[k + 1][0] - pts[k][0]) * t, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * t]);
  }
  return out;
}

/** Superellipse quarter from (a, 0) to (0, b) around the origin: x^n + y^n = 1. */
function quarter(a: number, b: number, n: number, steps = 90): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const th = (i / steps) * (Math.PI / 2);
    pts.push([a * Math.pow(Math.cos(th), 2 / n), b * Math.pow(Math.sin(th), 2 / n)]);
  }
  return pts;
}

const MB = 9; // points on the lower half-section (below the bulge)
const MT = 15; // points on the upper half-section

/** Right half of the lower section, bottom centre -> bulge -> top centre (MB + MT - 1 points). */
function lowerRing(d: Design, z: number): [number, number][] {
  const s = section(d, z);
  const lo = quarter(s.hw, s.yMax - s.yBot, d.nBot)
    .map(([x, y]) => [x, s.yMax - y] as [number, number])
    .reverse();
  const hi = quarter(s.hw, s.yTop - s.yMax, d.nTop).map(([x, y]) => [x, s.yMax + y] as [number, number]);
  return [...resample(lo, MB), ...resample(hi, MT).slice(1)];
}

/** Station positions: even spacing, denser around the ends and the wheel arches. */
function stations(d: Design, z0: number, z1: number, step: number, extra: number[]): number[] {
  const zs: number[] = [];
  for (let z = z0; z <= z1 + 1e-6; z += step) zs.push(z);
  zs.push(z1);
  const endR = Math.max(d.rPlanF, d.rTopF, d.rBotF);
  const endRr = Math.max(d.rPlanR, d.rTopR, d.rBotR);
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * (Math.PI / 2);
    if (z1 >= d.zMax - 1e-6) zs.push(d.zMax - endR * (1 - Math.sin(a)));
    if (z0 <= d.zMin + 1e-6) zs.push(d.zMin + endRr * (1 - Math.sin(a)));
  }
  for (const ax of d.axles) {
    for (let i = 0; i <= 22; i++) zs.push(ax + d.ar * Math.cos((i / 22) * Math.PI));
    zs.push(ax - d.ar - 0.004, ax + d.ar + 0.004, ax - d.ar * 0.999, ax + d.ar * 0.999);
  }
  zs.push(...extra);
  const out = zs.filter((z) => z >= z0 - 1e-6 && z <= z1 + 1e-6).sort((a, b) => a - b);
  return out.filter((z, i) => i === 0 || z - out[i - 1] > 0.0035);
}

/** A grid of points [station][ring] with smooth normals. */
interface Grid {
  p: THREE.Vector3[][];
  n: THREE.Vector3[][];
  closed: boolean;
}

function gridNormals(p: THREE.Vector3[][], closed: boolean, outward: (pt: THREE.Vector3) => THREE.Vector3): THREE.Vector3[][] {
  const S = p.length;
  const R = p[0].length;
  const n = p.map((row) => row.map(() => new THREE.Vector3()));
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const f = new THREE.Vector3();
  const add = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, ia: [number, number], ib: [number, number], ic: [number, number]) => {
    e1.subVectors(b, a);
    e2.subVectors(c, a);
    f.crossVectors(e1, e2);
    n[ia[0]][ia[1]].add(f);
    n[ib[0]][ib[1]].add(f);
    n[ic[0]][ic[1]].add(f);
  };
  const jMax = closed ? R : R - 1;
  for (let i = 0; i < S - 1; i++) {
    for (let j = 0; j < jMax; j++) {
      const j2 = (j + 1) % R;
      add(p[i][j], p[i + 1][j], p[i + 1][j2], [i, j], [i + 1, j], [i + 1, j2]);
      add(p[i][j], p[i + 1][j2], p[i][j2], [i, j], [i + 1, j2], [i, j2]);
    }
  }
  // Orient outward (the winding depends on the ring direction).
  let dot = 0;
  for (let i = 0; i < S; i++) for (let j = 0; j < R; j++) dot += n[i][j].dot(outward(p[i][j]));
  const s = dot < 0 ? -1 : 1;
  for (const row of n) for (const v of row) {
    if (v.lengthSq() < 1e-14) v.set(0, 1, 0);
    v.normalize().multiplyScalar(s);
  }
  return n;
}

/** Emit grid quads into buckets chosen per quad. Triangles are wound to face along the normals. */
function emitGrid(kit: Kit, g: Grid, pick: (c: THREE.Vector3, n: THREE.Vector3, i: number, j: number) => string | null, uvOf?: (i: number, j: number) => [number, number]): void {
  const S = g.p.length;
  const R = g.p[0].length;
  const jMax = g.closed ? R : R - 1;
  const c = new THREE.Vector3();
  const nn = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const fn = new THREE.Vector3();
  for (let i = 0; i < S - 1; i++) {
    for (let j = 0; j < jMax; j++) {
      const j2 = (j + 1) % R;
      const a = g.p[i][j], b = g.p[i + 1][j], cc = g.p[i + 1][j2], dd = g.p[i][j2];
      c.copy(a).add(b).add(cc).add(dd).multiplyScalar(0.25);
      nn.copy(g.n[i][j]).add(g.n[i + 1][j]).add(g.n[i + 1][j2]).add(g.n[i][j2]).normalize();
      // The face's own normal (the quad's diagonals), oriented like the smooth normals.
      e1.subVectors(cc, a);
      e2.subVectors(dd, b);
      fn.crossVectors(e1, e2);
      if (fn.lengthSq() > 1e-16) {
        fn.normalize();
        if (fn.dot(nn) < 0) fn.negate();
      } else fn.copy(nn);
      // Classify by the face itself, not by normals smoothed across a hard edge (the arch lips).
      const key = pick(c, fn.dot(nn) > 0.8 ? nn : fn, i, j);
      if (!key) continue;
      e1.subVectors(b, a);
      e2.subVectors(cc, a);
      const flip = e1.cross(e2).dot(nn) < 0;
      const uvs = uvOf ? [uvOf(i, j), uvOf(i + 1, j), uvOf(i + 1, j2), uvOf(i, j2)] : null;
      // Hard edges: a vertex normal far from the face's own normal is replaced by it.
      const N = [g.n[i][j], g.n[i + 1][j], g.n[i + 1][j2], g.n[i][j2]].map((v) => (v.dot(fn) < 0.5 ? fn.clone() : v));
      const T = (x: number, y: number, z: number) => {
        const P = [a, b, cc, dd];
        const o = flip ? [x, z, y] : [x, y, z];
        kit.tri(key, P[o[0]], P[o[1]], P[o[2]], N[o[0]], N[o[1]], N[o[2]], uvs ? [...uvs[o[0]], ...uvs[o[1]], ...uvs[o[2]]] : undefined);
      };
      T(0, 1, 2);
      T(0, 2, 3);
    }
  }
}

/** Close a station ring with a flat fan (bumper faces). */
function emitCap(kit: Kit, key: string, ring: THREE.Vector3[], dir: number): void {
  const c = new THREE.Vector3();
  for (const p of ring) c.add(p);
  c.multiplyScalar(1 / ring.length);
  const n = new THREE.Vector3(0, 0, dir);
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  for (let j = 0; j < ring.length; j++) {
    const a = ring[j];
    const b = ring[(j + 1) % ring.length];
    e1.subVectors(a, c);
    e2.subVectors(b, c);
    const flip = e1.cross(e2).z * dir < 0;
    if (flip) kit.tri(key, c, b, a, n, n, n);
    else kit.tri(key, c, a, b, n, n, n);
  }
}

export interface LowerOpts {
  /** Bucket for a quad on the lower body: return a key, or null to drop it. */
  pick?: (c: THREE.Vector3, n: THREE.Vector3) => string | null;
}

/**
 * The lower body: paint over the sides, bonnet and boot; dark underneath and inside the arches;
 * a dark cabin floor where you look in through the glass.
 */
export function buildLower(kit: Kit, d: Design, paintKey: string, underKey: string, cabinKey: string, opts: LowerOpts = {}): void {
  const zs = stations(d, d.zMin, d.zMax, 0.06, d.bedFrom !== undefined ? [d.zfb, d.zrb, d.bedFrom + 0.01, d.bedFrom - 0.01] : [d.zfb, d.zrb]);
  const p: THREE.Vector3[][] = [];
  for (const z of zs) {
    const half = lowerRing(d, z);
    const row: THREE.Vector3[] = half.map(([x, y]) => new THREE.Vector3(x, y, z));
    // Left half, mirrored, back down to (not including) the bottom centre.
    for (let j = half.length - 2; j >= 1; j--) row.push(new THREE.Vector3(-half[j][0], half[j][1], z));
    p.push(row);
  }
  const mid = (d.zMin + d.zMax) / 2;
  const n = gridNormals(p, true, (pt) => new THREE.Vector3(pt.x, pt.y - (d.sill + d.belt) / 2, (pt.z - mid) * 0.3));
  const gwAt = (z: number) => sectionX(d, z, d.belt);
  emitGrid(kit, { p, n, closed: true }, (c, nn) => {
    const custom = opts.pick?.(c, nn);
    if (custom !== undefined && custom !== null) return custom;
    if (nn.y < -0.55) return underKey;
    // Inner faces of the arch cut-outs.
    for (const ax of d.axles) if (Math.abs(c.z - ax) < d.ar + 0.01 && c.y < d.wheelR + d.ar + 0.02 && Math.abs(nn.z) > 0.6 && c.y < d.wheelR + 0.05) return underKey;
    // Cabin floor seen through the glass.
    if (!d.open && c.z < d.zfb - 0.03 && c.z > d.zrb + 0.03 && c.y > d.belt - 0.004 && Math.abs(c.x) < gwAt(c.z) - 0.015) return cabinKey;
    if (d.open && c.z < d.zfb - 0.03 && c.z > d.zrb + 0.05 && c.y > d.belt - 0.01 && Math.abs(c.x) < gwAt(c.z) - 0.06) return cabinKey;
    return paintKey;
  });
  emitCap(kit, paintKey, p[p.length - 1], 1);
  emitCap(kit, paintKey, p[0], -1);
}

// ------------------------------------------------------------------ glasshouse

/** Height of the glasshouse top at z (roof blended into the raked screens). */
export function glassTop(d: Design, z: number): number {
  const rise = d.roof - d.belt;
  const front = d.belt + ((d.zfb - z) * rise) / Math.max(0.01, d.zfb - d.zft);
  const rear = d.belt + ((z - d.zrb) * rise) / Math.max(0.01, d.zrt - d.zrb);
  const u = clamp((z - d.zrt) / Math.max(0.01, d.zft - d.zrt), 0, 1);
  const roof = d.roof - d.roofSag * Math.pow(2 * u - 1, 2);
  const k = 0.09;
  const smin = (a: number, b: number) => {
    const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
    return b + (a - b) * h - k * h * (1 - h);
  };
  return Math.max(d.belt, smin(smin(roof, front), rear));
}

const MG = 18; // points up each side of the glasshouse section
/** The roof rail: how far the side glass's top edge stays below the side/roof corner line (arc length). */
export const SIDE_RAIL = 0.035;

/** The exact glasshouse section curve (right half, belt -> roof centre), its arc lengths and the corner. */
function glassCurve(d: Design, z: number, gw: number): { q: [number, number][]; acc: number[]; sc: number } {
  const top = glassTop(d, z);
  const h = Math.max(0.0005, top - d.belt);
  const q = quarter(gw, h, d.nGlass, 160).map(([x, y]) => [x * (1 - (d.tumble * y) / Math.max(0.05, d.roof - d.belt)), d.belt + y] as [number, number]);
  // Arc length, and where the surface turns through 45 degrees (side -> top): the pillar line.
  const acc = [0];
  let sc = -1;
  for (let i = 1; i < q.length; i++) {
    const dx = q[i][0] - q[i - 1][0];
    const dy = q[i][1] - q[i - 1][1];
    acc.push(acc[i - 1] + Math.hypot(dx, dy));
    if (sc < 0 && -dx > dy) sc = acc[i - 1];
  }
  if (sc < 0) sc = acc[acc.length - 1] * 0.5;
  return { q, acc, sc };
}

/** Right half of a glasshouse section, belt -> roof centre, with arc positions and the corner. */
function glassRing(d: Design, z: number, gw: number): { pts: [number, number][]; s: number[]; sc: number } {
  const { q, acc, sc } = glassCurve(d, z, gw);
  const total = acc[acc.length - 1];
  const pts = resample(q, MG);
  const s = pts.map((_, i) => (i / (MG - 1)) * total);
  return { pts, s, sc };
}

/**
 * Where a door's window frame ends on the glasshouse side at station z: the point `margin` (arc
 * length) above the side glass's top edge, towards the roof. Returns its height and half-width.
 */
export function sideCut(d: Design, z: number, margin: number): [number, number] {
  const { q, acc, sc } = glassCurve(d, z, sectionX(d, z, d.belt) - (d.glassInset ?? 0.002));
  const s = clamp(sc - SIDE_RAIL + margin, 0, acc[acc.length - 1]);
  let k = 1;
  while (k < acc.length - 1 && acc[k] < s) k++;
  const t = clamp((s - acc[k - 1]) / Math.max(1e-9, acc[k] - acc[k - 1]), 0, 1);
  return [q[k - 1][1] + (q[k][1] - q[k - 1][1]) * t, q[k - 1][0] + (q[k][0] - q[k - 1][0]) * t];
}

export interface GlassKeys {
  /** Pillars, roof, window surrounds (the paint shader discards where a window is). */
  paint: string;
  front: string;
  rear: string;
  left: string;
  right: string;
  /** Black strips over the glass (B-pillars). */
  trim: string;
  /** Headliner: the inside of the roof and pillars, seen through the far windows from below the roofline. */
  lining?: string;
  /** Darker (privacy / coach) glass: on the side windows only, or on every pane. */
  tint?: 'sides' | 'all';
}

/**
 * Window shapes as signed distances (metres, + inside) per vertex: the windscreen and rear
 * screen above the pillar lines, side glass below the roof rail between the A-pillar and the
 * rear edge of the daylight opening. Linear interpolation of these keeps window edges straight
 * and smooth instead of stair-stepping along the mesh.
 */
export function buildGlasshouse(kit: Kit, d: Design, keys: GlassKeys): void {
  const extra = [d.zft, d.zrt, d.dloRear, ...d.pillars.flatMap((z) => [z - d.pillarW / 2, z + d.pillarW / 2])];
  const zs = stations(d, d.zrb, d.zfb, 0.035, extra).filter((z) => z >= d.zrb && z <= d.zfb);
  const S = zs.length;
  const p: THREE.Vector3[][] = [];
  const wF: number[][] = [];
  const wR: number[][] = [];
  const wS: number[][] = [];
  const pil: boolean[][] = [];
  const wA = 0.045; // A-pillar half width
  const wC = 0.05;
  const wTop = SIDE_RAIL; // roof rail above the side glass
  const lean = Math.sqrt(1 + d.dloLean * d.dloLean);
  for (const z of zs) {
    const gw = sectionX(d, z, d.belt) - (d.glassInset ?? 0.002);
    const ring = glassRing(d, z, gw);
    const row: THREE.Vector3[] = [];
    const f: number[] = [];
    const r: number[] = [];
    const sd: number[] = [];
    const pl: boolean[] = [];
    const push = (x: number, y: number, s: number) => {
      row.push(new THREE.Vector3(x, y, z));
      const c = s - ring.sc; // + towards the roof centre
      f.push(Math.min(c - wA, z - d.zft - 0.02));
      r.push(Math.min(c - wC, d.zrt - z - 0.02));
      const rearEdge = d.dloRear + (y - d.belt) * d.dloLean;
      let side = Math.min(-c - wTop, y - d.belt - 0.03, (z - rearEdge) / lean);
      if (d.dloFront) side = Math.min(side, d.dloFront - z);
      sd.push(side);
      pl.push(d.pillars.some((pz) => Math.abs(z - pz) < d.pillarW / 2 + 1e-4));
    };
    for (let j = 0; j < MG; j++) push(ring.pts[j][0], ring.pts[j][1], ring.s[j]);
    for (let j = MG - 2; j >= 0; j--) push(-ring.pts[j][0], ring.pts[j][1], ring.s[j]);
    p.push(row);
    wF.push(f);
    wR.push(r);
    wS.push(sd);
    pil.push(pl);
  }
  const mid = (d.zrt + d.zft) / 2;
  const n = gridNormals(p, false, (pt) => new THREE.Vector3(pt.x, pt.y - d.belt + 0.2, (pt.z - mid) * 0.5));
  const R = p[0].length;
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const off = new THREE.Vector3();
  for (let i = 0; i < S - 1; i++) {
    for (let j = 0; j < R - 1; j++) {
      const quad: [number, number][] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      const tris: [number, number, number][] = [[0, 1, 2], [0, 2, 3]];
      for (const t of tris) {
        const v = t.map((k) => quad[k]);
        const P = v.map(([a, b]) => p[a][b]);
        const N = v.map(([a, b]) => n[a][b]);
        e1.subVectors(P[1], P[0]);
        e2.subVectors(P[2], P[0]);
        const nn = new THREE.Vector3().add(N[0]).add(N[1]).add(N[2]);
        const o = e1.cross(e2).dot(nn) < 0 ? [0, 2, 1] : [0, 1, 2];
        const emit = (key: string, w: number[], lift = 0) => {
          const PP = o.map((k) => (lift ? off.copy(N[k]).multiplyScalar(lift).add(P[k]).clone() : P[k]));
          // The second window field carries the tint flag on glass (the glass shader reads it).
          const tinted = keys.tint === 'all' ? key !== keys.paint && key !== keys.trim : keys.tint === 'sides' && (key === keys.left || key === keys.right);
          kit.tri(key, PP[0], PP[1], PP[2], N[o[0]], N[o[1]], N[o[2]], undefined, o.map((k) => w[k]), tinted ? [1, 1, 1] : undefined);
        };
        const f = v.map(([a, b]) => wF[a][b]);
        const r = v.map(([a, b]) => wR[a][b]);
        const sd = v.map(([a, b]) => wS[a][b]);
        const left = P[0].x + P[1].x + P[2].x > 0;
        const glassIn = (w: number[]) => Math.max(...w) > 0;
        if (d.open) {
          if (glassIn(f)) emit(keys.front, f);
          const best = f.map((x) => Math.max(x, -0.03));
          if (Math.min(...f) < 0 && (P[0].z > d.zft - 0.1)) emit(keys.paint, best);
          continue;
        }
        if (glassIn(f)) emit(keys.front, f);
        if (glassIn(r)) emit(keys.rear, r);
        if (glassIn(sd)) emit(left ? keys.left : keys.right, sd);
        const best = [0, 1, 2].map((k) => Math.max(f[k], r[k], sd[k]));
        if (Math.min(...best) < 0) {
          // Screens and side glass as two fields: the max of the two is taken per pixel, so
          // narrow pillars between them stay crisp instead of breaking up along the mesh.
          const PP = o.map((k) => P[k]);
          const sc = [0, 1, 2].map((k) => Math.max(f[k], r[k]));
          kit.tri(keys.paint, PP[0], PP[1], PP[2], N[o[0]], N[o[1]], N[o[2]], undefined, o.map((k) => sc[k]), o.map((k) => sd[k]));
          if (keys.lining) {
            // Inward-facing copy 12 mm inside (reversed winding, flipped normals).
            const PQ = o.map((k) => off.copy(N[k]).multiplyScalar(-0.012).add(P[k]).clone());
            const NN = o.map((k) => N[k].clone().negate());
            const w1 = o.map((k) => sc[k]);
            const w2 = o.map((k) => sd[k]);
            kit.tri(keys.lining, PQ[0], PQ[2], PQ[1], NN[0], NN[2], NN[1], undefined, [w1[0], w1[2], w1[1]], [w2[0], w2[2], w2[1]]);
          }
        }
        // B-pillars: black strips laid over the side glass.
        if (glassIn(sd) && v.every(([a, b]) => pil[a][b])) emit(keys.trim, [1, 1, 1], 0.003);
      }
    }
  }
}

// ------------------------------------------------------------------ conformal patches

/**
 * A point on the lower body's outline at height y, by perimeter distance u from
 * the front centre (u < 0 not used): along the nose face, round the corner and
 * back down the side, then across the tail. Returns position and outward plan normal.
 */
export class Outline {
  private cache = new Map<number, { pts: THREE.Vector3[]; nrm: THREE.Vector3[]; acc: number[] }>();
  constructor(private readonly d: Design) {}

  private line(y: number) {
    const key = Math.round(y * 2000);
    let o = this.cache.get(key);
    if (o) return o;
    const d = this.d;
    const pts: THREE.Vector3[] = [];
    const zs = stations(d, d.zMin, d.zMax, 0.03, []).reverse();
    const ok = (z: number) => {
      const s = section(d, z);
      return y > s.yBot + 0.002 && y < s.yTop - 0.002;
    };
    // Nose face (the cap), front centre outwards.
    const zf = zs.find(ok) ?? d.zMax;
    const xf = sectionX(d, zf, y);
    for (let k = 0; k <= 8; k++) pts.push(new THREE.Vector3((k / 8) * xf, y, zf));
    for (const z of zs) if (z < zf && ok(z)) pts.push(new THREE.Vector3(sectionX(d, z, y), y, z));
    const zr = pts[pts.length - 1].z;
    const xr = pts[pts.length - 1].x;
    for (let k = 7; k >= 0; k--) pts.push(new THREE.Vector3((k / 8) * xr, y, zr));
    const nrm: THREE.Vector3[] = [];
    const acc = [0];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      // Tangent (dx, dz) -> outward normal (dz, -dx) for a path running front -> back on the +x side.
      const t = new THREE.Vector3().subVectors(b, a);
      const nn = new THREE.Vector3(-t.z, 0, t.x).normalize();
      if (nn.x < -0.01 || (Math.abs(nn.x) <= 0.01 && nn.z * (pts[i].z - (d.zMin + d.zMax) / 2) < 0)) nn.negate();
      nrm.push(nn);
      if (i > 0) acc.push(acc[i - 1] + pts[i].distanceTo(pts[i - 1]));
    }
    o = { pts, nrm, acc };
    this.cache.set(key, o);
    return o;
  }

  /** Total perimeter (front centre to rear centre) at height y. */
  length(y: number): number {
    const o = this.line(y);
    return o.acc[o.acc.length - 1];
  }

  /** Perimeter distance where the nose face ends / the tail face begins at height y. */
  faceEnds(y: number): [number, number] {
    const o = this.line(y);
    return [o.acc[8], o.acc[o.acc.length - 9]];
  }

  at(u: number, y: number, off: number, outP: THREE.Vector3, outN: THREE.Vector3): void {
    const o = this.line(y);
    const acc = o.acc;
    u = clamp(u, 0, acc[acc.length - 1]);
    let lo = 0;
    let hi = acc.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (acc[m] < u) lo = m;
      else hi = m;
    }
    const t = (u - acc[lo]) / Math.max(1e-9, acc[hi] - acc[lo]);
    outN.lerpVectors(o.nrm[lo], o.nrm[hi], t).normalize();
    outP.lerpVectors(o.pts[lo], o.pts[hi], t).addScaledVector(outN, off);
  }
}

/**
 * A thin conformal slab on the body: u in [u0,u1] along the outline (per row),
 * rows from y0 to y1, raised `off` off the surface with `depth` sides. Mirrored to -x if `mirror`.
 * `shape(v)` returns [u0, u1] for row fraction v (0 bottom, 1 top), letting lamps taper.
 */
export function patch(kit: Kit, key: string, ol: Outline, y0: number, y1: number, shape: (v: number) => [number, number], off: number, depth: number, mirror: boolean, cols = 14, rows = 4): void {
  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const grid: THREE.Vector3[][] = [];
  const grid0: THREE.Vector3[][] = [];
  const nr: THREE.Vector3[][] = [];
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const y = y0 + (y1 - y0) * v;
    const [ua, ub] = shape(v);
    const row: THREE.Vector3[] = [];
    const row0: THREE.Vector3[] = [];
    const rn: THREE.Vector3[] = [];
    for (let k = 0; k <= cols; k++) {
      const u = ua + ((ub - ua) * k) / cols;
      ol.at(u, y, off, P, N);
      row.push(P.clone());
      ol.at(u, y, off - depth, P, N);
      row0.push(P.clone());
      rn.push(N.clone());
    }
    grid.push(row);
    grid0.push(row0);
    nr.push(rn);
  }
  const sides = mirror ? [1, -1] : [1];
  for (const sx of sides) {
    const M = (v: THREE.Vector3) => new THREE.Vector3(v.x * sx, v.y, v.z);
    const face = (g: THREE.Vector3[][], useN: boolean) => {
      for (let r = 0; r < rows; r++) {
        for (let k = 0; k < cols; k++) {
          const a = M(g[r][k]), b = M(g[r][k + 1]), c = M(g[r + 1][k + 1]), e = M(g[r + 1][k]);
          const na = useN ? M(nr[r][k]) : new THREE.Vector3();
          const nb = useN ? M(nr[r][k + 1]) : na;
          const nc = useN ? M(nr[r + 1][k + 1]) : na;
          const ne = useN ? M(nr[r + 1][k]) : na;
          const fn = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(e, a));
          const flip = fn.dot(na) < 0;
          const uv = (rr: number, kk: number) => [kk / cols, rr / rows];
          if (!flip) {
            kit.tri(key, a, b, c, na, nb, nc, [...uv(r, k), ...uv(r, k + 1), ...uv(r + 1, k + 1)]);
            kit.tri(key, a, c, e, na, nc, ne, [...uv(r, k), ...uv(r + 1, k + 1), ...uv(r + 1, k)]);
          } else {
            kit.tri(key, a, c, b, na, nc, nb, [...uv(r, k), ...uv(r + 1, k + 1), ...uv(r, k + 1)]);
            kit.tri(key, a, e, c, na, ne, nc, [...uv(r, k), ...uv(r + 1, k), ...uv(r + 1, k + 1)]);
          }
        }
      }
    };
    face(grid, true);
    if (depth > 0) {
      // Edges: a skirt round the slab from the outer face back to the surface.
      const ring: [number, number][] = [];
      for (let k = 0; k <= cols; k++) ring.push([0, k]);
      for (let r = 1; r <= rows; r++) ring.push([r, cols]);
      for (let k = cols - 1; k >= 0; k--) ring.push([rows, k]);
      for (let r = rows - 1; r >= 0; r--) ring.push([r, 0]);
      for (let q = 0; q < ring.length - 1; q++) {
        const [r1, k1] = ring[q];
        const [r2, k2] = ring[q + 1];
        const a = M(grid[r1][k1]), b = M(grid[r2][k2]), c = M(grid0[r2][k2]), e = M(grid0[r1][k1]);
        const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
        const cen = M(grid[rows >> 1][cols >> 1]);
        const out = new THREE.Vector3().subVectors(mid, cen);
        const fn = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(e, a)).normalize();
        const nn = fn.dot(out) < 0 ? fn.clone().negate() : fn;
        if (fn.dot(out) >= 0) {
          kit.tri(key, a, b, c, nn, nn, nn);
          kit.tri(key, a, c, e, nn, nn, nn);
        } else {
          kit.tri(key, a, c, b, nn, nn, nn);
          kit.tri(key, a, e, c, nn, nn, nn);
        }
      }
    }
  }
}
