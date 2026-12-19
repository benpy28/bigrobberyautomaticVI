/**
 * Ultra / desktop High people: where the eyes look inside the head, and blinks (pure, render only).
 *
 * The head's gaze (peopleMotion.stepGaze) swings to a new fixation in a quick head saccade; the eyes
 * get there first and wait for the head (the eye offset is the head's remaining turn, so it shrinks to
 * nothing as the head arrives), cover what the head can't turn (past its limit), and make small
 * micro-saccades while fixating. Blinks every few seconds (fast down, slower up); the dead stare
 * half-lidded. The renderer writes the result into the head bone's spare row (peopleShader reads it
 * for the eyeball's paint: the iris moves, the lids close).
 */

export interface EyeLook {
  /** Eye-in-head yaw (+ = the person's left) and pitch (+ = down), radians. */
  yaw: number;
  pitch: number;
  /** 0 open .. 1 shut. */
  blink: number;
}

/** How far the eyes turn in the head (radians). */
export const EYE_YAW_MAX = 0.5;
export const EYE_PITCH_MAX = 0.3;
/** A blink: shut in 35% of it, open again in the rest. */
export const BLINK_TIME = 0.17;
/** Dev switch (stills for comparison): blinks off. */
export const EYE_DEV = { blinks: true };

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
function hash(a: number, b: number): number {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Blink amount at time t for a person (seed 0..1): about one every 2-6 s. */
export function blinkAt(t: number, seed: number): number {
  const P = 4;
  const k = Math.floor((t + seed * 17.3) / P);
  let b = 0;
  // this period's blink and (sometimes) a double blink
  for (const j of [k, k - 1]) {
    const start = j * P - seed * 17.3 + hash(j, seed) * (P - 0.6);
    for (let n = 0; n < (hash(j, seed + 0.5) < 0.15 ? 2 : 1); n++) {
      const ph = (t - start - n * 0.32) / BLINK_TIME;
      if (ph < 0 || ph > 1) continue;
      b = Math.max(b, ph < 0.35 ? ph / 0.35 : 1 - (ph - 0.35) / 0.65);
    }
  }
  return b;
}

/**
 * The eyes for this frame: `dYaw` / `dPitch` what's left of the head's turn to its target (peopleAnim
 * gazeAt: the head lags a saccade, or can't turn that far), `t` the time (s), `seed` the person's,
 * `dead`: a fixed half-lidded stare.
 */
export function eyeLook(dYaw: number, dPitch: number, t: number, seed: number, dead: boolean, out: EyeLook): EyeLook {
  if (dead) {
    out.yaw = 0;
    out.pitch = 0.05;
    out.blink = 0.55;
    return out;
  }
  // micro-saccades: a small jump every ~0.9 s
  const m = Math.floor((t + seed * 5.1) / 0.9);
  const my = (hash(m, seed) - 0.5) * 0.06, mp = (hash(m, seed + 0.25) - 0.5) * 0.04;
  out.yaw = clamp(dYaw + my, -EYE_YAW_MAX, EYE_YAW_MAX);
  out.pitch = clamp(dPitch + mp, -EYE_PITCH_MAX, EYE_PITCH_MAX);
  out.blink = EYE_DEV.blinks ? blinkAt(t, seed) : 0;
  return out;
}

/** Packed into the head bone's bottom row (elements 3, 7, 11), each -1..1 (the shader scales back). */
export function packEyes(e: EyeLook, block: Float32Array, headBone: number): void {
  block[headBone * 16 + 3] = clamp(e.yaw / EYE_YAW_MAX, -1, 1);
  block[headBone * 16 + 7] = clamp(e.pitch / EYE_PITCH_MAX, -1, 1);
  block[headBone * 16 + 11] = clamp(e.blink, 0, 1);
}
