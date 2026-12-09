/**
 * A focus puller for the Ultra depth of field (pure, tested in tests/focuspull.test.ts).
 *
 * The raw focus target (the crosshair's hit distance, or the depth of the player / their car) jumps
 * about: a car or a lamp post crossing the crosshair, the spring arm pulling in for a moment, the
 * chase cam's lag. Fed straight into the lens it "hunts". Like a focus puller on a set, this holds the
 * focus where it is and only racks to a new distance once the change has lasted (`hold` seconds) and
 * is big enough to matter (`band`, relative): a brief occluder never moves it. Small, slow changes
 * (walking towards the camera, a chase cam easing back) are followed gently, and every move is a
 * critically damped rack (no overshoot, no step).
 */
export interface FocusPull {
  /** The focus distance the lens uses (m). */
  dist: number;
  /** Its rate of change (m/s), for the damped rack. */
  vel: number;
  /** The distance it is racking to (m). */
  set: number;
  /** A new distance waiting to be confirmed (m), and how long it has held (s). */
  cand: number;
  candT: number;
}

export interface FocusOpts {
  /** How long a change must last before the focus racks to it (s). */
  hold: number;
  /** Changes smaller than this fraction of the distance are not a new subject. */
  band: number;
  /** Time constant of the rack (s). */
  rack: number;
}

/** Normal cinematic framing: patient. */
export const FOCUS_CALM: FocusOpts = { hold: 0.6, band: 0.12, rack: 0.55 };
/** Aiming: the crosshair target matters, rack sooner. */
export const FOCUS_AIM: FocusOpts = { hold: 0.25, band: 0.12, rack: 0.3 };

export function newFocusPull(d: number): FocusPull {
  return { dist: d, vel: 0, set: d, cand: d, candT: 0 };
}

/** Snap to a distance (a jump cut: respawn, teleport, metro). */
export function resetFocus(f: FocusPull, d: number): void {
  f.dist = f.set = f.cand = d;
  f.vel = 0;
  f.candT = 0;
}

const rel = (a: number, b: number): number => Math.abs(a - b) / Math.max(1, Math.min(a, b));

/** One frame: `target` is this frame's raw focus distance (m). Returns the lens distance. */
export function stepFocus(f: FocusPull, target: number, dt: number, o: FocusOpts): number {
  if (!(dt > 0) || !Number.isFinite(target)) return f.dist;
  target = Math.max(0.3, target);
  if (rel(target, f.set) < o.band) {
    // Same subject: follow slow drift gently (a few seconds), forget any candidate.
    f.set += (target - f.set) * (1 - Math.exp(-dt / 1.5));
    f.candT = 0;
    f.cand = f.set;
  } else if (rel(target, f.cand) < o.band) {
    // The new distance is holding: confirm it once it has lasted.
    f.cand += (target - f.cand) * (1 - Math.exp(-dt / 0.15));
    f.candT += dt;
    if (f.candT >= o.hold) {
      f.set = f.cand;
      f.candT = 0;
    }
  } else {
    // Something else again: start timing this one.
    f.cand = target;
    f.candT = dt;
  }
  // Critically damped rack towards `set`.
  const w = 2 / o.rack;
  const x = f.dist - f.set;
  const e = Math.exp(-w * dt);
  const t = (f.vel + w * x) * dt;
  f.vel = (f.vel - w * t) * e;
  f.dist = f.set + (x + t) * e;
  return f.dist;
}
