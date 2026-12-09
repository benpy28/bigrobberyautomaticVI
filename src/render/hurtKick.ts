/**
 * The camera's flinch when you're hit (sim `playerHurt`: cause and, for rounds, the part): view-only,
 * pure maths. A head shot snaps the view up and over, a body round a small shove away from the side it
 * came from, an arm a roll, a leg or a fall dips the view, a car or a blast knocks it about. Each kick
 * rises over a couple of frames and settles in ~0.3 s; several hits add up but stay capped (subtle).
 */

export interface HurtKick {
  /** Targets the springs are pulled towards (decay to 0), and the current values. */
  tp: number;
  tr: number;
  td: number;
  pitch: number;
  roll: number;
  dip: number;
  active: boolean;
}

export function newHurtKick(): HurtKick {
  return { tp: 0, tr: 0, td: 0, pitch: 0, roll: 0, dip: 0, active: false };
}

const MAX_PITCH = 0.06;
const MAX_ROLL = 0.05;
const MAX_DIP = 0.3;

/**
 * A hit: `cause` and `part` from the event, `amount` hp, `side` +1 from your right / -1 left / 0
 * unknown. Rounds kick away from the shooter's side.
 */
export function kickHurt(k: HurtKick, cause: string, part: string | undefined, amount: number, side: number): void {
  const a = Math.min(1, 0.35 + amount / 30);
  let p = 0, r = 0, d = 0;
  if (cause === 'fall') {
    d = 0.12 + 0.18 * a;
    p = -0.02 * a;
  } else if (cause === 'shot' || cause === 'melee') {
    const sd = side || 1;
    if (part === 'head') {
      p = 0.04 * a;
      r = -sd * 0.035 * a;
    } else if (part === 'arm') {
      r = -sd * 0.03 * a;
      p = 0.008 * a;
    } else if (part === 'leg') {
      d = 0.08 * a;
      p = -0.015 * a;
      r = -sd * 0.01 * a;
    } else {
      p = 0.015 * a;
      r = -sd * 0.018 * a;
    }
  } else if (cause === 'car' || cause === 'blast' || cause === 'crash') {
    p = 0.02 * a;
    r = -(side || 1) * 0.035 * a;
    d = 0.06 * a;
  } else {
    // fire and the rest: a wince
    p = 0.006 * a;
  }
  k.tp = clamp(k.tp + p, -MAX_PITCH, MAX_PITCH);
  k.tr = clamp(k.tr + r, -MAX_ROLL, MAX_ROLL);
  k.td = clamp(k.td + d, 0, MAX_DIP);
  k.active = true;
}

/** One frame: the values follow the targets quickly, the targets fade. */
export function stepHurtKick(k: HurtKick, dt: number): HurtKick {
  if (!k.active || dt <= 0) return k;
  const follow = 1 - Math.exp(-dt / 0.035);
  const fade = Math.exp(-dt / 0.11);
  k.pitch += (k.tp - k.pitch) * follow;
  k.roll += (k.tr - k.roll) * follow;
  k.dip += (k.td - k.dip) * follow;
  k.tp *= fade;
  k.tr *= fade;
  k.td *= fade;
  if (Math.abs(k.pitch) + Math.abs(k.roll) + k.dip + Math.abs(k.tp) + Math.abs(k.tr) + k.td < 1e-4) {
    k.pitch = k.roll = k.dip = k.tp = k.tr = k.td = 0;
    k.active = false;
  }
  return k;
}

function clamp(x: number, a: number, b: number): number {
  return x < a ? a : x > b ? b : x;
}
