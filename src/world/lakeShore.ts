/**
 * Natural lake and pond shores (pure: no Three.js, no DOM).
 *
 * Canals, the river and the docks keep their stone quays. Lakes and ponds have none: the lawn falls
 * to the water as a bank. A `ShoreField` is a small grid over a lake's park (2 m cells) that holds,
 * per node, the signed distance to the shoreline (+ on land, - in the water), the bank's width there,
 * how fast the bed shelves away under the water and how steep that stretch of shore is (0 a gentle
 * beach .. 1 a steep earthy bank). `city.terrain` reads it, so the bank is the real terrain for
 * everything (walking, cars, props, the drawn ground mesh, the camera's ground check, rain):
 *
 *  - on land: natural terrain `T` blended down to the water level `L` over the bank's width
 *    (smoothstep: a flat shelf at the waterline, rolling over into the lawn at the top);
 *  - in the water: the bed falls away from the waterline at the shelf slope, down to `BED_MAX`.
 *
 * The width round the shore varies with a seeded "steepness" (gentle beaches and steeper banks), grows
 * with the drop (`T - L`) so no bank is steeper than `BANK_MAX_SLOPE`, and stays inside the park
 * (`room`). Where a lake sits well below its uphill lawn (Crest Reservoir) the shoreline is pulled in
 * (`fitShore`) to make room for the bank, rather than standing a wall there.
 */
import { polyBox, type Pt, type Shape } from './shapes';
import type { AABB } from '../core/math';

/** Steepest a bank may get (rise / run at the middle of its smoothstep). */
export const BANK_MAX_SLOPE = 0.85;
/** Gentlest bank slope (a shelving beach). */
export const BANK_MIN_SLOPE = 0.16;
/** Bank widths (m). */
export const BANK_MIN_W = 2.5;
export const BANK_MAX_W = 18;
/** The bank stops this far short of the park's edge (the pavement stays at street level). */
export const BANK_EDGE = 1.5;
/** How deep the bed goes (m below the surface). */
export const BED_MAX = 2.6;
/** Water shallower than this is waded (walked through), not swum. */
export const WADE_DEPTH = 0.7;
/** The waterline band (on land, m from the water): mud / sand / pebbles, drawn and felt. */
export const SHORE_BAND = 1.4;
/** Grid spacing of a ShoreField (m). */
export const SHORE_CELL = 2;

export interface ShoreRing {
  pts: readonly Pt[];
  /** Per vertex: steepness 0 (beach) .. 1 (steep bank). */
  steep: Float32Array;
  /** Per vertex: bank width (m). */
  width: Float32Array;
  /** An island's shore (the land is inside the ring). */
  island: boolean;
}

export interface ShoreField {
  /** The park the bank stays inside (the field covers exactly this). */
  inner: AABB;
  level: number;
  rings: ShoreRing[];
  nx: number;
  nz: number;
  /** Per node, row-major (x fastest): signed distance to the shore (+ land), bank width, shelf slope, steepness. */
  d: Float32Array;
  w: Float32Array;
  k: Float32Array;
  s: Float32Array;
  /** A pond filling a paved block: its park is lawn (painted and felt as grass). */
  lawn?: boolean;
}

/** A seeded, smooth 0..1 value round a closed ring (u = 0..1 once round). */
function ringNoise(seed: number, u: number): number {
  const h = (k: number) => {
    const v = Math.sin(seed * 91.345 + k * 47.853) * 24634.6345;
    return v - Math.floor(v);
  };
  let v = 0;
  let amp = 0;
  for (let i = 0; i < 4; i++) {
    const f = [2, 3, 5, 8][i];
    const a = 1 / (1 + i * 0.6);
    v += a * Math.sin(Math.PI * 2 * (f * u + h(i)));
    amp += a;
  }
  // (spread out a little: more clear beaches and clear banks, fewer in-betweens)
  const t = 0.5 + (0.5 * v) / amp;
  const c = Math.max(0, Math.min(1, (t - 0.5) * 1.7 + 0.5));
  return c;
}

/** Steepness 0..1 per vertex of a ring. */
export function ringSteepness(n: number, seed: number): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = ringNoise(seed, i / n);
  return out;
}

/** Bank width wanted for a drop `drop` at steepness `steep`, given `room` (m to the park's edge). */
export function bankWidth(drop: number, steep: number, room: number): number {
  const D = Math.max(0.3, drop);
  const slope = BANK_MIN_SLOPE + (BANK_MAX_SLOPE * 0.8 - BANK_MIN_SLOPE) * steep ** 1.4;
  const need = (1.5 * D) / BANK_MAX_SLOPE;
  const want = Math.min(BANK_MAX_W, (1.5 * D) / slope);
  const w = Math.max(need, BANK_MIN_W, want);
  return Math.max(1, Math.min(w, room - BANK_EDGE));
}

/** Distance from a point inside `box` to its nearest edge. */
function edgeDist(b: AABB, x: number, z: number): number {
  return Math.min(x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z);
}

function smoothRing(a: Float32Array, passes: number): void {
  const n = a.length;
  const t = new Float32Array(n);
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < n; i++) t[i] = (a[(i + n - 1) % n] + 2 * a[i] + a[(i + 1) % n]) / 4;
    a.set(t);
  }
}

/**
 * Pull a lake's outline (star-shaped about cx, cz) in where the bank its drop needs (at
 * BANK_MAX_SLOPE) wouldn't fit between the water and the park's edge. Returns a new outline;
 * the rest of the shore is left where it was.
 */
export function fitShore(outer: readonly Pt[], cx: number, cz: number, inner: AABB, base: (x: number, z: number) => number, level: number): Pt[] {
  let pts = outer.map((p) => ({ x: p.x, z: p.z }));
  const n = pts.length;
  for (let iter = 0; iter < 4; iter++) {
    const pull = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const need = Math.max(BANK_MIN_W, (1.5 * Math.max(0.3, base(p.x, p.z) - level)) / BANK_MAX_SLOPE);
      pull[i] = Math.max(0, need + BANK_EDGE + 0.5 - edgeDist(inner, p.x, p.z));
    }
    // Spread each pull over its neighbours (no notch), keeping the largest.
    const spread = new Float32Array(n);
    const R = Math.max(2, Math.round(n / 24));
    for (let i = 0; i < n; i++) {
      let m = 0;
      for (let j = -R; j <= R; j++) m = Math.max(m, pull[(i + j + n) % n] * (1 - Math.abs(j) / (R + 1)));
      spread[i] = m;
    }
    smoothRing(spread, 3);
    let moved = false;
    pts = pts.map((p, i) => {
      const dx = p.x - cx;
      const dz = p.z - cz;
      const r = Math.hypot(dx, dz) || 1;
      const by = Math.min(spread[i], r * 0.45 - (Math.hypot(outer[i].x - cx, outer[i].z - cz) - r));
      if (by <= 0.01) return p;
      moved = true;
      return { x: p.x - (dx / r) * by, z: p.z - (dz / r) * by };
    });
    if (!moved) break;
  }
  return pts;
}

/** Point-to-segment: squared distance and the fraction along. */
function segNear(x: number, z: number, ax: number, az: number, bx: number, bz: number, out: { d2: number; t: number }): void {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = x - (ax + dx * t);
  const ez = z - (az + dz * t);
  out.d2 = ex * ex + ez * ez;
  out.t = t;
}

/**
 * The shore field for a lake: `shape` its outline (islands as holes), `level` its surface, `inner`
 * the park round it, `base` the natural terrain (without any bank), `seed` its own.
 */
export function buildShoreField(shape: Shape, level: number, inner: AABB, base: (x: number, z: number) => number, seed: number): ShoreField {
  const rings: ShoreRing[] = [];
  const mk = (pts: readonly Pt[], island: boolean, rseed: number) => {
    const n = pts.length;
    const steep = ringSteepness(n, rseed);
    const width = new Float32Array(n);
    let cap = Infinity;
    if (island) {
      const b = polyBox(pts);
      cap = Math.min(b.maxX - b.minX, b.maxZ - b.minZ) * 0.42;
    }
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const room = island ? cap + BANK_EDGE : edgeDist(inner, p.x, p.z);
      width[i] = bankWidth(base(p.x, p.z) - level, steep[i], room);
    }
    smoothRing(width, 4);
    rings.push({ pts, steep, width, island });
  };
  mk(shape.outer, false, seed);
  (shape.holes ?? []).forEach((h, i) => mk(h, true, seed + 101 * (i + 1)));
  const nx = Math.max(1, Math.ceil((inner.maxX - inner.minX) / SHORE_CELL));
  const nz = Math.max(1, Math.ceil((inner.maxZ - inner.minZ) / SHORE_CELL));
  const N = (nx + 1) * (nz + 1);
  const d = new Float32Array(N);
  const w = new Float32Array(N);
  const k = new Float32Array(N);
  const s = new Float32Array(N);
  const cx = (inner.maxX - inner.minX) / nx;
  const cz = (inner.maxZ - inner.minZ) / nz;
  const row = nx + 1;
  // Which nodes are in the water: even-odd crossings of every ring along each row.
  const wet = new Uint8Array(N);
  const xs: number[] = [];
  for (let jz = 0; jz <= nz; jz++) {
    const z = inner.minZ + jz * cz;
    xs.length = 0;
    for (const r of rings) {
      const P = r.pts;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        const a = P[i];
        const b = P[j];
        if (a.z > z !== b.z > z) xs.push(((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x);
      }
    }
    xs.sort((a, b) => a - b);
    for (let q = 0; q + 1 < xs.length; q += 2) {
      const i0 = Math.max(0, Math.ceil((xs[q] - inner.minX) / cx));
      const i1 = Math.min(nx, Math.floor((xs[q + 1] - inner.minX) / cx));
      for (let ix = i0; ix <= i1; ix++) {
        const x = inner.minX + ix * cx;
        if (x > xs[q] && x < xs[q + 1]) wet[ix + jz * row] = 1;
      }
    }
  }
  // Distances: each shore segment stamps the nodes within reach of it (its bank's width on land, the
  // shelf's depth in the water); nodes out of every segment's reach are far from the shore.
  const FAR = 1e4;
  const best = new Float32Array(N).fill(FAR * FAR);
  w.fill(1);
  s.fill(0.5);
  const tmp = { d2: 0, t: 0 };
  for (const r of rings) {
    const P = r.pts;
    const n = P.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = P[i];
      const b = P[j];
      const R = Math.max(r.width[i], r.width[j], BED_MAX / 0.22) + 2 * SHORE_CELL;
      const ix0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - R - inner.minX) / cx));
      const ix1 = Math.min(nx, Math.ceil((Math.max(a.x, b.x) + R - inner.minX) / cx));
      const iz0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - R - inner.minZ) / cz));
      const iz1 = Math.min(nz, Math.ceil((Math.max(a.z, b.z) + R - inner.minZ) / cz));
      for (let jz = iz0; jz <= iz1; jz++) {
        const z = inner.minZ + jz * cz;
        for (let ix = ix0, v = ix0 + jz * row; ix <= ix1; ix++, v++) {
          segNear(inner.minX + ix * cx, z, a.x, a.z, b.x, b.z, tmp);
          if (tmp.d2 >= best[v]) continue;
          best[v] = tmp.d2;
          w[v] = r.width[i] + (r.width[j] - r.width[i]) * tmp.t;
          s[v] = r.steep[i] + (r.steep[j] - r.steep[i]) * tmp.t;
        }
      }
    }
  }
  for (let v = 0; v < N; v++) {
    const dist = Math.min(FAR, Math.sqrt(best[v]));
    d[v] = wet[v] ? -dist : dist;
    k[v] = 0.22 + 0.6 * s[v];
  }
  return { inner, level, rings, nx, nz, d, w, k, s };
}

/** Bilinear sample of the field's channels at (x, z) (inside `inner`). */
export function sampleShore(f: ShoreField, x: number, z: number, out: { d: number; w: number; k: number; s: number }): void {
  const b = f.inner;
  const fx = ((x - b.minX) / (b.maxX - b.minX)) * f.nx;
  const fz = ((z - b.minZ) / (b.maxZ - b.minZ)) * f.nz;
  let ix = Math.floor(fx);
  let iz = Math.floor(fz);
  if (ix < 0) ix = 0;
  else if (ix > f.nx - 1) ix = f.nx - 1;
  if (iz < 0) iz = 0;
  else if (iz > f.nz - 1) iz = f.nz - 1;
  const tx = Math.max(0, Math.min(1, fx - ix));
  const tz = Math.max(0, Math.min(1, fz - iz));
  const row = f.nx + 1;
  const a = ix + iz * row;
  const w00 = (1 - tx) * (1 - tz);
  const w10 = tx * (1 - tz);
  const w01 = (1 - tx) * tz;
  const w11 = tx * tz;
  out.d = f.d[a] * w00 + f.d[a + 1] * w10 + f.d[a + row] * w01 + f.d[a + row + 1] * w11;
  out.w = f.w[a] * w00 + f.w[a + 1] * w10 + f.w[a + row] * w01 + f.w[a + row + 1] * w11;
  out.k = f.k[a] * w00 + f.k[a + 1] * w10 + f.k[a + row] * w01 + f.k[a + row + 1] * w11;
  out.s = f.s[a] * w00 + f.s[a + 1] * w10 + f.s[a + row] * w01 + f.s[a + row + 1] * w11;
}

const SAMPLE = { d: 0, w: 0, k: 0, s: 0 };

/** Is (x, z) inside the field's park? */
export function inShoreField(f: ShoreField, x: number, z: number): boolean {
  const b = f.inner;
  return x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ;
}

/** The ground height at (x, z) inside the field, given the natural terrain `T` there. */
export function shoreHeight(f: ShoreField, T: number, x: number, z: number): number {
  sampleShore(f, x, z, SAMPLE);
  const L = f.level;
  if (SAMPLE.d < 0) return L - Math.min(BED_MAX, -SAMPLE.d * SAMPLE.k);
  let t = SAMPLE.d / Math.max(0.5, SAMPLE.w);
  // Back at the natural ground by the park's edge, whatever the shore's width says.
  const e = edgeDist(f.inner, x, z);
  if (e < BANK_EDGE) t = Math.max(t, 1 - e / BANK_EDGE);
  if (t >= 1) return T;
  const c = t * t * (3 - 2 * t);
  return L + (T - L) * c;
}

/** On land within SHORE_BAND of the water: 'sand' on a beach, 'dirt' on a bank; else null. */
export function shoreBand(f: ShoreField, x: number, z: number): 'sand' | 'dirt' | null {
  sampleShore(f, x, z, SAMPLE);
  if (SAMPLE.d < 0 || SAMPLE.d > SHORE_BAND) return null;
  return SAMPLE.s < 0.35 ? 'sand' : 'dirt';
}

/** Across the bank: the fractions of its width the drawn ground is split along; in the water: metres out. */
const BANK_LINES = [0.08, 0.2, 0.35, 0.55, 0.75, 1];
const SHELF_LINES = [0.7, 1.8, 4];

/**
 * Lines along the shore at set distances up the bank and out over the shelf (offsets of each ring by
 * its own width), for the ground mesh to be split along (terrainCut.ts `contours`): the drawn bank then
 * follows the profile `terrain` gives it. Points are kept inside the park.
 */
export function shoreContours(f: ShoreField): Pt[][] {
  const out: Pt[][] = [];
  const b = f.inner;
  for (const r of f.rings) {
    const P = r.pts;
    const n = P.length;
    if (n < 3) continue;
    // Outward normal sign from the ring's orientation (signed area); land is outside the outer ring, inside an island's.
    let area = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) area += P[j].x * P[i].z - P[i].x * P[j].z;
    const outSign = area > 0 ? 1 : -1;
    const toLand = r.island ? -outSign : outSign;
    const normals = P.map((_, i) => {
      const a = P[(i + n - 1) % n];
      const c = P[(i + 1) % n];
      const tx = c.x - a.x;
      const tz = c.z - a.z;
      const l = Math.hypot(tx, tz) || 1;
      // (tz, -tx) points out of a counter-clockwise ring
      return { x: (tz / l) * toLand, z: (-tx / l) * toLand };
    });
    const ring = (dist: (i: number) => number) => {
      const pts: Pt[] = [];
      for (let i = 0; i < n; i++) {
        const d = dist(i);
        const x = Math.max(b.minX + 0.2, Math.min(b.maxX - 0.2, P[i].x + normals[i].x * d));
        const z = Math.max(b.minZ + 0.2, Math.min(b.maxZ - 0.2, P[i].z + normals[i].z * d));
        pts.push({ x, z });
      }
      out.push(pts);
    };
    for (const t of BANK_LINES) ring((i) => Math.max(0.4, r.width[i] * t));
    // (an island's shelf is narrow: keep the lines off the far side of it)
    for (const m of SHELF_LINES) if (!r.island || m < 2) ring(() => -m);
  }
  return out;
}
