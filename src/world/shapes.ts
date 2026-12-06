/**
 * Plane shapes for natural water and land: polygons in the XZ plane, point
 * tests, smooth "blob" outlines for lakes and islands, and wall pieces that
 * follow a curved edge. Pure: no Three.js, no DOM.
 */
import type { AABB } from '../core/math';

export interface Pt {
  x: number;
  z: number;
}

/** A polygon with optional holes (islands). Vertices in order, not closed (the last links to the first). */
export interface Shape {
  outer: Pt[];
  holes?: Pt[][];
}

/** Even-odd point-in-polygon test. */
export function inPoly(poly: readonly Pt[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** Inside the outline and not in any hole. */
export function inShape(s: Shape, x: number, z: number): boolean {
  if (!inPoly(s.outer, x, z)) return false;
  if (s.holes) for (const h of s.holes) if (inPoly(h, x, z)) return false;
  return true;
}

export function polyBox(poly: readonly Pt[]): AABB {
  const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const p of poly) {
    b.minX = Math.min(b.minX, p.x);
    b.maxX = Math.max(b.maxX, p.x);
    b.minZ = Math.min(b.minZ, p.z);
    b.maxZ = Math.max(b.maxZ, p.z);
  }
  return b;
}

/** Signed area (positive = counter-clockwise in x/z). */
export function polyArea(poly: readonly Pt[]): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j].x * poly[i].z - poly[i].x * poly[j].z;
  return a / 2;
}

/** Shortest distance from a point to a polygon's edges. */
export function distToPoly(poly: readonly Pt[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) best = Math.min(best, distToSeg(x, z, poly[j], poly[i]));
  return best;
}

export function distToSeg(x: number, z: number, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
  return Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
}

/**
 * A smooth, irregular closed outline (a lake, a pond, an island): an ellipse whose
 * radius wobbles with a few low harmonics (bays and points), then shrunk evenly to
 * fit `fit` (no flattened sides) so it never leaves its plot. Deterministic from `seed`.
 */
export function blob(cx: number, cz: number, rx: number, rz: number, seed: number, opts: { wobble?: number; points?: number; fit?: AABB; bays?: { angle: number; depth: number; width: number }[] } = {}): Pt[] {
  const n = opts.points ?? 72;
  const wob = opts.wobble ?? 0.16;
  const h = (k: number) => {
    const v = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
    return v - Math.floor(v);
  };
  const harm = [2, 3, 4, 5].map((k, i) => ({ k, amp: wob * (0.55 - i * 0.1) * (0.5 + h(i)), ph: h(i + 7) * Math.PI * 2 }));
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    let r = 1;
    for (const q of harm) r += q.amp * Math.sin(q.k * a + q.ph);
    for (const b of opts.bays ?? []) {
      let d = Math.abs(a - b.angle) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      r += b.depth * Math.exp(-(d * d) / (2 * b.width * b.width));
    }
    out.push({ x: cx + Math.sin(a) * rx * r, z: cz + Math.cos(a) * rz * r });
  }
  // Shrink (about the centre) until it fits its plot: no flattened sides.
  const f = opts.fit;
  if (f) {
    let k = 1;
    for (const p of out) {
      if (p.x > cx) k = Math.min(k, (f.maxX - cx) / (p.x - cx));
      if (p.x < cx) k = Math.min(k, (cx - f.minX) / (cx - p.x));
      if (p.z > cz) k = Math.min(k, (f.maxZ - cz) / (p.z - cz));
      if (p.z < cz) k = Math.min(k, (cz - f.minZ) / (cz - p.z));
    }
    if (k < 1) for (const p of out) {
      p.x = cx + (p.x - cx) * k;
      p.z = cz + (p.z - cz) * k;
    }
  }
  return out;
}

/**
 * Cut a polygon's edges into short straight pieces (for quay walls and railings
 * that follow a curve): each piece is its two end points.
 */
export function edgePieces(poly: readonly Pt[], maxLen = 2.5, closed = true): [Pt, Pt][] {
  const out: [Pt, Pt][] = [];
  const m = closed ? poly.length : poly.length - 1;
  for (let i = 0; i < m; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const k = Math.max(1, Math.ceil(len / maxLen));
    for (let s = 0; s < k; s++) {
      const t0 = s / k;
      const t1 = (s + 1) / k;
      out.push([{ x: a.x + (b.x - a.x) * t0, z: a.z + (b.z - a.z) * t0 }, { x: a.x + (b.x - a.x) * t1, z: a.z + (b.z - a.z) * t1 }]);
    }
  }
  return out;
}

/** Axis-aligned box round a short wall piece, `t` thick. */
export function pieceBox(a: Pt, b: Pt, t: number): AABB {
  return { minX: Math.min(a.x, b.x) - t / 2, maxX: Math.max(a.x, b.x) + t / 2, minZ: Math.min(a.z, b.z) - t / 2, maxZ: Math.max(a.z, b.z) + t / 2 };
}

/** Smoothstep. */
export function smooth01(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}
