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

const smooth = (x: number, a: number, b: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Share of the slide angle (nose vs. travel) the chase cam swings towards the travel, and its cap (rad). */
export const CAM_SLIDE_SWING = 0.45;
export const CAM_SLIDE_MAX = 0.7;
/** Look-ahead into a turn: seconds of yaw rate the cam leads by, and its cap (rad). */
export const CAM_TURN_LEAD = 0.18;
export const CAM_TURN_LEAD_MAX = 0.16;

/**
 * Where the chase cam wants to look (yaw, the same convention as the car's heading): behind the car,
 * swung part of the way towards where a sliding car is going (a drift reads from the side), and led a
 * little into a turn by the yaw rate, so the corner opens up on screen instead of the camera only
 * catching up with it. Reversing: it looks back. `slide` = travel direction minus heading (rad),
 * `turn` = yaw rate (rad/s, + = left). Both effects fade in with speed. The angle is an offset from
 * `heading` (mixing raw angles goes wrong across +-180 degrees).
 */
export function chaseYawTarget(heading: number, slide: number, turn: number, speed: number, fwd: number): number {
  if (fwd < -2) return heading + Math.PI;
  const s = Math.max(-CAM_SLIDE_MAX, Math.min(CAM_SLIDE_MAX, slide)) * CAM_SLIDE_SWING * smooth(speed, 3, 9);
  const lead = Math.max(-CAM_TURN_LEAD_MAX, Math.min(CAM_TURN_LEAD_MAX, turn * CAM_TURN_LEAD)) * smooth(speed, 4, 12);
  return heading + s + lead;
}
