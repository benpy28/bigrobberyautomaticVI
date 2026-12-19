/**
 * Ultra people: small pure helpers for procedural motion (no Three.js; render-only).
 *
 * - Inertialization: when a pose switches, the offset between where the bones were heading and the
 *   new pose decays to zero along a quintic that starts with the old motion's velocity and lands
 *   with zero velocity and acceleration (no pop, no visible "crossfade" mush).
 * - Impulse responses for flinches.
 * - Gaze: fixations with quick, saccade-like head moves between them.
 * - Idle fidgets: a per-person schedule of small actions.
 */

/**
 * Inertialization offset at time t (s) for an initial offset x0 (>= 0) and velocity v0, decaying
 * over at most t1 seconds. Returns 0 once done.
 */
export function inertialize(x0: number, v0: number, t: number, t1: number): number {
  if (x0 <= 1e-6) return 0;
  if (v0 > 0) v0 = 0; // moving away from the target: don't overshoot further
  if (v0 < 0) t1 = Math.min(t1, (-5 * x0) / v0);
  if (t >= t1 || t1 <= 1e-4) return 0;
  const t2 = t1 * t1, t3 = t2 * t1, t4 = t3 * t1, t5 = t4 * t1;
  const a0 = (-8 * v0 * t1 - 20 * x0) / t2;
  const A = -(a0 * t2 + 6 * v0 * t1 + 12 * x0) / (2 * t5);
  const Bc = (3 * a0 * t2 + 16 * v0 * t1 + 30 * x0) / (2 * t4);
  const C = -(3 * a0 * t2 + 12 * v0 * t1 + 20 * x0) / (2 * t3);
  return (((A * t + Bc) * t + C) * t + a0 / 2) * t * t + v0 * t + x0;
}

/** A sharp rise and a softer decay, peaking at 1 when t = tau (a flinch, a recoil). */
export function impulse(t: number, tau: number): number {
  if (t <= 0) return 0;
  const x = t / tau;
  return x * Math.exp(1 - x);
}

/** Damped oscillation after a jolt (starts at 0, rings down). */
export function ring(t: number, freq: number, decay: number): number {
  if (t <= 0) return 0;
  return Math.sin(t * freq * Math.PI * 2) * Math.exp(-t / decay);
}

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

/** xorshift on a state cell: 0..1 */
export function rnd(s: { r: number }): number {
  let x = s.r | 0 || 1;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  s.r = x >>> 0;
  return s.r / 4294967296;
}

export interface Gaze {
  r: number;
  /** Current and target head yaw / pitch (relative to the body), seconds to the next fixation. */
  yaw: number;
  pitch: number;
  ty: number;
  tp: number;
  next: number;
  /** Saccade in progress: from, time. */
  fy: number;
  fp: number;
  st: number;
}

export function newGaze(seed: number): Gaze {
  return { r: (Math.floor(seed * 1e7) ^ 0x2545f491) >>> 0 || 7, yaw: 0, pitch: 0, ty: 0, tp: 0, next: 0.5 + (seed * 13) % 2, fy: 0, fp: 0, st: 1 };
}

/**
 * Update gaze. With a point of interest (relative yaw / pitch, `want` 0..1 how strongly), the head
 * fixes on it; without, it wanders: holds a fixation 0.6-3 s, then a quick move (~0.12-0.25 s, ease
 * out like a head saccade) to a new nearby one, now and then a real glance round.
 */
export function stepGaze(g: Gaze, dt: number, poiYaw: number, poiPitch: number, want: number, wander: number): void {
  g.next -= dt;
  let newT = false;
  if (want > 0.3) {
    if (Math.abs(poiYaw - g.ty) > 0.08 || Math.abs(poiPitch - g.tp) > 0.06) {
      g.ty = poiYaw;
      g.tp = poiPitch;
      newT = true;
    }
    if (g.next < 0) g.next = 0.4 + rnd(g) * 1.5;
  } else if (g.next < 0) {
    const r = rnd(g);
    const big = r < 0.18;
    g.ty = clamp((big ? (rnd(g) - 0.5) * 2.2 : (rnd(g) - 0.5) * 0.7) * wander, -1.1, 1.1);
    g.tp = clamp(((rnd(g) - 0.6) * 0.3) * wander, -0.25, 0.2);
    g.next = big ? 0.8 + rnd(g) * 1.2 : 0.7 + rnd(g) * 2.6;
    newT = true;
  }
  if (newT) {
    g.fy = g.yaw;
    g.fp = g.pitch;
    g.st = 0;
  }
  // head saccade: duration grows with amplitude
  const amp = Math.abs(g.ty - g.fy) + Math.abs(g.tp - g.fp);
  const dur = 0.12 + amp * 0.18;
  g.st += dt;
  const u = clamp(g.st / dur, 0, 1);
  const e = 1 - Math.pow(1 - u, 3);
  g.yaw = g.fy + (g.ty - g.fy) * e;
  g.pitch = g.fp + (g.tp - g.fp) * e;
}

/** Idle fidgets. */
export const Fidget = {
  None: 0,
  Phone: 1,
  Scratch: 2,
  LookAround: 3,
  Bag: 4,
  CrossArms: 5,
  Pockets: 6,
  HandsHips: 7,
  Watch: 8,
  RubNeck: 9,
  Stretch: 10,
} as const;
export type Fidget = number;

export interface FidgetState {
  r: number;
  kind: Fidget;
  t: number;
  dur: number;
  wait: number;
  /** Side used (+1 left hand / -1 right). */
  side: number;
}

export function newFidget(seed: number): FidgetState {
  // the first one waits a few seconds (people don't twitch the moment they're seen)
  return { r: (Math.floor(seed * 1e7) ^ 0x68e31da4) >>> 0 || 3, kind: Fidget.None, t: 0, dur: 0, wait: 4 + (seed * 17) % 6, side: 1 };
}

/**
 * Advance the fidget schedule while idle (`idle` false resets the wait). `hasBag` allows bag
 * adjusting; `calm` (0..1) makes long holds (crossed arms, pockets) likelier; `phone` false (anyone on
 * duty: officers, soldiers, clerks) never takes a phone out.
 */
export function stepFidget(f: FidgetState, dt: number, idle: boolean, hasBag: boolean, calm: number, phone = true): void {
  if (!idle) {
    f.kind = Fidget.None;
    f.wait = Math.max(f.wait, 2.5);
    return;
  }
  if (f.kind !== Fidget.None) {
    f.t += dt;
    if (f.t >= f.dur) {
      f.kind = Fidget.None;
      f.wait = 3 + rnd(f) * 9;
    }
    return;
  }
  f.wait -= dt;
  if (f.wait > 0) return;
  const r = rnd(f);
  const kinds: [Fidget, number, number, number][] = [
    // kind, weight, min, max seconds
    [Fidget.Phone, phone ? 0.6 : 0, 4, 9],
    [Fidget.Scratch, 0.8, 1.2, 2.2],
    [Fidget.LookAround, 1.3, 2, 4],
    [Fidget.Bag, hasBag ? 0.9 : 0, 1.4, 2.2],
    [Fidget.CrossArms, 0.9 * (0.5 + calm), 5, 12],
    [Fidget.Pockets, 0.8 * (0.5 + calm), 5, 12],
    [Fidget.HandsHips, 0.4, 3, 7],
    [Fidget.Watch, 0.6, 1.4, 2.4],
    [Fidget.RubNeck, 0.5, 1.6, 2.6],
    [Fidget.Stretch, 0.25, 2, 3],
  ];
  let total = 0;
  for (const k of kinds) total += k[1];
  let x = r * total;
  for (const k of kinds) {
    x -= k[1];
    if (x <= 0) {
      f.kind = k[0];
      f.dur = k[2] + rnd(f) * (k[3] - k[2]);
      break;
    }
  }
  f.t = 0;
  f.side = rnd(f) < 0.5 ? 1 : -1;
}

/** Ease in / hold / ease out over a fidget's life (0..1). */
export function envelope(t: number, dur: number, fade = 0.45): number {
  const a = clamp(t / fade, 0, 1), b = clamp((dur - t) / fade, 0, 1);
  const s = (x: number) => x * x * (3 - 2 * x);
  return Math.min(s(a), s(b));
}
