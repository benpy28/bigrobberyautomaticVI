/**
 * Pure maths for how the helicopter's searchlight looks (renderer only; no Three.js, no DOM; nothing
 * here feeds back into the simulation, which owns where the light points: `heli.ts`).
 *
 *  - The beam is a cone from the lamp to the pool on the ground (or roof) the sim aims at. Its width at
 *    the pool is `BEAM_POOL_EDGE` x the sim's light radius (the soft edge reaches past the radius the
 *    crew can see you in; half brightness is about at that radius).
 *  - How thick the air in it looks: faint by day, clear at night, much thicker in fog and rain.
 *  - The lamp's glare: only while the lamp points (nearly) at the camera and nothing is in the way.
 */

/** The cone's edge at the pool, as a share of the sim's light radius (`HELI_LIGHT_RADIUS`). */
export const BEAM_POOL_EDGE = 1.25;
/** Light colour: a slightly warm white (xenon / LED searchlights read a touch warm against sodium-free air). */
export const BEAM_COLOR: readonly [number, number, number] = [1.0, 0.95, 0.86];
/** Locked on the suspect: a faint red cast, so the player still reads "they have me" from the beam. */
export const BEAM_LOCKED: readonly [number, number, number] = [1.0, 0.8, 0.78];

/** The cone's half-angle tangent for a lamp `len` m from a pool of radius `radius` m. */
export function beamTan(radius: number, len: number): number {
  return (radius * BEAM_POOL_EDGE) / Math.max(len, 1);
}

/**
 * How much the air in the beam scatters (1 = a clear night). Day: barely visible against the sky
 * (night 0 -> 0.12); fog up to 3.5x and rain up to 2.8x (wet air and drops catch the light).
 */
export function beamDensity(night: number, weather: string, intensity: number): number {
  const n = Math.min(1, Math.max(0, night));
  const k = Math.min(1, Math.max(0, intensity));
  const air = weather === 'fog' ? 1 + 2.5 * k : weather === 'rain' ? 1 + 1.8 * k : 1;
  return (0.12 + 0.88 * n) * air;
}

/**
 * The lamp's glare towards the camera, 0..1: full while the camera is well inside the beam (its axis
 * within 0.3 of the cone's half-angle), gone outside 1.3 of it. `cosToCam`: cosine of the angle between
 * the beam's axis and the direction from the lamp to the camera; `tan`: the cone's half-angle tangent.
 */
export function beamFacing(cosToCam: number, tan: number): number {
  const half = Math.atan(tan);
  const ang = Math.acos(Math.min(1, Math.max(-1, cosToCam)));
  const r = ang / Math.max(half, 1e-4);
  const t = Math.min(1, Math.max(0, (r - 0.3) / 1.0));
  return 1 - t * t * (3 - 2 * t);
}

/**
 * Whether a point is inside the cone (apex `a`, unit axis `d`, half-angle tangent `tan`, `len` m long).
 * The mesh is drawn from inside (its back faces) only then.
 */
export function insideBeam(px: number, py: number, pz: number, ax: number, ay: number, az: number, dx: number, dy: number, dz: number, tan: number, len: number): boolean {
  const vx = px - ax;
  const vy = py - ay;
  const vz = pz - az;
  const h = vx * dx + vy * dy + vz * dz;
  if (h <= 0 || h > len) return false;
  const rx = vx - dx * h;
  const ry = vy - dy * h;
  const rz = vz - dz * h;
  return Math.hypot(rx, ry, rz) < h * tan;
}

/**
 * The lamp's flicker as the airframe sways and the gimbal hunts (a slow breath and a little shimmer),
 * around 1. `t`: seconds.
 */
export function beamFlicker(t: number): number {
  return 1 + 0.035 * Math.sin(t * 1.7) + 0.02 * Math.sin(t * 5.3 + 1.1) + 0.012 * Math.sin(t * 13.1 + 0.4);
}
