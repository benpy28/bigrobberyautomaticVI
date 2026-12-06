/**
 * Pure math helpers for the simulation. The simulation works on the XZ ground
 * plane (Y is up). Heading 0 faces +Z; a positive heading change turns LEFT
 * (counter-clockwise when viewed from above with +Y towards the viewer),
 * matching Three.js `rotation.y`.
 */

export interface Vec2 {
  x: number;
  z: number;
}

export interface AABB {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export const TAU = Math.PI * 2;

export const v2 = (x = 0, z = 0): Vec2 => ({ x, z });
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const sign = (v: number): number => (v > 0 ? 1 : v < 0 ? -1 : 0);
export const dist2 = (ax: number, az: number, bx: number, bz: number): number => {
  const dx = bx - ax;
  const dz = bz - az;
  return dx * dx + dz * dz;
};
export const dist = (ax: number, az: number, bx: number, bz: number): number => Math.sqrt(dist2(ax, az, bx, bz));

/** Wrap an angle into (-PI, PI]. */
export function wrapAngle(a: number): number {
  a = a % TAU;
  if (a > Math.PI) a -= TAU;
  else if (a <= -Math.PI) a += TAU;
  return a;
}

/** Forward unit vector for a heading. */
export function forward(heading: number): Vec2 {
  return { x: Math.sin(heading), z: Math.cos(heading) };
}

/** Right unit vector (screen-right for a camera behind the entity). */
export function right(heading: number): Vec2 {
  return { x: -Math.cos(heading), z: Math.sin(heading) };
}

/** Heading that faces from (ax,az) towards (bx,bz). */
export function headingTo(ax: number, az: number, bx: number, bz: number): number {
  return Math.atan2(bx - ax, bz - az);
}

/** Exponential smoothing factor that is framerate independent. */
export function damp(current: number, target: number, rate: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-rate * dt));
}

export function moveTowards(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + sign(target - current) * maxDelta;
}

export function pointInAABB(x: number, z: number, b: AABB): boolean {
  return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
}

/**
 * Push a circle out of an AABB. Returns the push vector (zero if no overlap)
 * plus the contact normal.
 */
/** Shared "no contact" result (most queries miss: no allocation for them). Never mutate. */
const CIRCLE_MISS: Readonly<{ hit: boolean; px: number; pz: number; nx: number; nz: number }> = Object.freeze({ hit: false, px: 0, pz: 0, nx: 0, nz: 0 });

export function circleVsAABB(
  cx: number,
  cz: number,
  r: number,
  b: AABB,
): { hit: boolean; px: number; pz: number; nx: number; nz: number } {
  const qx = clamp(cx, b.minX, b.maxX);
  const qz = clamp(cz, b.minZ, b.maxZ);
  let dx = cx - qx;
  let dz = cz - qz;
  const d2 = dx * dx + dz * dz;
  if (d2 > r * r) return CIRCLE_MISS;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    const nx = dx / d;
    const nz = dz / d;
    return { hit: true, px: nx * (r - d), pz: nz * (r - d), nx, nz };
  }
  // Centre is inside the box: push out along the axis of least penetration.
  const left = cx - b.minX;
  const rightD = b.maxX - cx;
  const down = cz - b.minZ;
  const up = b.maxZ - cz;
  const m = Math.min(left, rightD, down, up);
  if (m === left) dx = -1, dz = 0;
  else if (m === rightD) dx = 1, dz = 0;
  else if (m === down) dx = 0, dz = -1;
  else dx = 0, dz = 1;
  return { hit: true, px: dx * (m + r), pz: dz * (m + r), nx: dx, nz: dz };
}

/**
 * 2D segment vs AABB (slab test). Returns the entry parameter t in [0,1] or
 * -1 when the segment misses.
 */
export function segmentVsAABB(ax: number, az: number, bx: number, bz: number, b: AABB): number {
  const dx = bx - ax;
  const dz = bz - az;
  let tmin = 0;
  let tmax = 1;
  if (Math.abs(dx) < 1e-12) {
    if (ax < b.minX || ax > b.maxX) return -1;
  } else {
    let t1 = (b.minX - ax) / dx;
    let t2 = (b.maxX - ax) / dx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return -1;
  }
  if (Math.abs(dz) < 1e-12) {
    if (az < b.minZ || az > b.maxZ) return -1;
  } else {
    let t1 = (b.minZ - az) / dz;
    let t2 = (b.maxZ - az) / dz;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return -1;
  }
  return tmin;
}

/** 3D ray vs axis-aligned box. Returns hit distance or -1. Direction need not be normalised. */
export function rayVsBox3(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  minX: number, minY: number, minZ: number,
  maxX: number, maxY: number, maxZ: number,
  maxT: number,
): number {
  let tmin = 0;
  let tmax = maxT;
  const o = [ox, oy, oz];
  const d = [dx, dy, dz];
  const mn = [minX, minY, minZ];
  const mx = [maxX, maxY, maxZ];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-12) {
      if (o[i] < mn[i] || o[i] > mx[i]) return -1;
    } else {
      let t1 = (mn[i] - o[i]) / d[i];
      let t2 = (mx[i] - o[i]) / d[i];
      if (t1 > t2) [t1, t2] = [t2, t1];
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
  }
  return tmin;
}

/** Signed distance of point from a ray in 2D (used for hitscan against circles). */
export function rayCircle(ox: number, oz: number, dx: number, dz: number, cx: number, cz: number, r: number): number {
  // d must be normalised.
  const fx = cx - ox;
  const fz = cz - oz;
  const t = fx * dx + fz * dz;
  if (t < 0) return -1;
  const px = ox + dx * t - cx;
  const pz = oz + dz * t - cz;
  const d2 = px * px + pz * pz;
  if (d2 > r * r) return -1;
  return t - Math.sqrt(r * r - d2);
}

/**
 * 3D ray vs an oriented box that is rotated about Y (a car). Returns hit
 * distance along the (unnormalised) direction, or -1.
 */
export function rayVsOrientedBox(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  cx: number, cz: number, heading: number,
  halfW: number, halfL: number, y0: number, y1: number,
  maxT: number,
): number {
  // Into the box frame: local x = right(heading)... use forward f=(sin,cos), side s=(cos,-sin).
  const s = Math.sin(heading);
  const c = Math.cos(heading);
  const rx = ox - cx;
  const rz = oz - cz;
  const lx = rx * c - rz * s; // side axis
  const lz = rx * s + rz * c; // forward axis
  const ldx = dx * c - dz * s;
  const ldz = dx * s + dz * c;
  return rayVsBox3(lx, oy, lz, ldx, dy, ldz, -halfW, y0, -halfL, halfW, y1, halfL, maxT);
}
