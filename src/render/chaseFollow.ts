/**
 * The chase camera's lag behind the car, the same at any frame rate (renderer-only, pure).
 *
 * The chase cam used a plain exponential follow, x += (target - x) * (1 - e^(-k dt)). Behind a target
 * moving at speed V that settles at a lag of V dt e^(-k dt) / (1 - e^(-k dt)), which depends on the
 * frame time: for k = 14 at 50 m/s, 3.2 m at 60 fps but 2.8 m at 30 fps. A frame rate that wobbles
 * (vsync misses, a busy frame) moved the car back and forth on screen by up to ~0.4 m: the "jitters
 * slightly at high speed". `followStep` is the exact first-order follow of a target moving in a
 * straight line through the frame: the lag settles at V / k whatever the frame times are, and with
 * the target still it is the old exponential ease.
 */

/** Speeds above this (m/s) between two frames are a jump (respawn, teleport): eased, not tracked. */
export const FOLLOW_MAX_SPEED = 150;

/**
 * One axis of the follow: the camera at `pos` chasing a target that moved from `prevTarget` to
 * `target` over `dt` seconds, with rate `k` (1/s). Returns the new position.
 */
export function followStep(pos: number, target: number, prevTarget: number, dt: number, k: number, maxSpeed = FOLLOW_MAX_SPEED): number {
  if (!(dt > 0) || !(k > 0)) return pos;
  const moved = target - prevTarget;
  const v = Math.max(-maxSpeed, Math.min(maxSpeed, moved / dt));
  // Movement past the speed limit isn't tracked: it is lag to make up, eased like a still target.
  const err = prevTarget - pos + (moved - v * dt);
  const f = Math.exp(-k * dt);
  const lead = v / k;
  return target - (lead + (err - lead) * f);
}

/** The lag a plain exponential follow settles at behind a target moving at `v` (for comparison). */
export function expLag(v: number, dt: number, k: number): number {
  const f = Math.exp(-k * dt);
  return (v * dt * f) / (1 - f);
}
