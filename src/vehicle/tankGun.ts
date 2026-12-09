/**
 * The tank's main gun: where the shell leaves the barrel, and where it lands. Pure (no Three.js,
 * no DOM): the simulation fires along `tankMuzzle` and works out the same impact point for the
 * HUD's reticle (`Simulation.tankAim`), so the reticle is exactly where the shell goes off.
 */

/** Seconds between shells. */
export const TANK_RELOAD = 2.5;
/** How far a shell flies (m): beyond that it's gone, no blast. */
export const TANK_SHELL_RANGE = 180;
/** The muzzle: this far out along the aim from the hull's centre, this high above it. */
export const TANK_MUZZLE_AHEAD = 4.5;
export const TANK_MUZZLE_UP = 2.1;

export interface ShellRay {
  ox: number;
  oy: number;
  oz: number;
  /** Unit direction. */
  dx: number;
  dy: number;
  dz: number;
}

/** The shell's ray for a tank at (x, y, z) aiming at `yaw` / `pitch` (heading convention: 0 = +z). */
export function tankMuzzle(x: number, y: number, z: number, yaw: number, pitch: number, out: ShellRay = { ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: 1 }): ShellRay {
  const sy = Math.sin(yaw);
  const cy = Math.cos(yaw);
  const cp = Math.cos(pitch);
  out.ox = x + sy * TANK_MUZZLE_AHEAD;
  out.oy = y + TANK_MUZZLE_UP;
  out.oz = z + cy * TANK_MUZZLE_AHEAD;
  out.dx = sy * cp;
  out.dy = Math.sin(pitch);
  out.dz = cy * cp;
  return out;
}

export interface ShellImpact {
  x: number;
  y: number;
  z: number;
  /** Distance along the ray (m). */
  t: number;
  /** It meets something within range (and goes off there); false: it flies on out of range. */
  hits: boolean;
}

/**
 * Where the shell ends up, given `reach`: the distance along the ray to the first thing it meets
 * (a wall, the ground, a vehicle...), or Infinity if nothing within range.
 */
export function shellImpact(r: ShellRay, reach: number, out: ShellImpact = { x: 0, y: 0, z: 0, t: 0, hits: false }): ShellImpact {
  const t = Math.min(reach, TANK_SHELL_RANGE);
  out.t = t;
  out.hits = reach < TANK_SHELL_RANGE;
  out.x = r.ox + r.dx * t;
  out.y = r.oy + r.dy * t;
  out.z = r.oz + r.dz * t;
  return out;
}

/** 0 just fired .. 1 loaded, from the gun's cooldown (seconds left). */
export function reloadFraction(cooldown: number): number {
  return Math.max(0, Math.min(1, 1 - cooldown / TANK_RELOAD));
}
