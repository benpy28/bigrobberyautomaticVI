/**
 * The club's dancing (render-only, pure maths; game/clubRun.ts says who does what, `PersonDraw.dance`):
 *
 * - 2 the pole routine (a 14 s loop): a slow walk round the pole holding it, a spin, a lean back from it
 *   with both hands on it, a hair flip facing the room. `poleOrbit` puts her round the pole.
 * - 3 floor sway: hips side to side on the beat, weight shifting, one arm drifting up over the head and
 *   down again, a hair flip now and then.
 * - 4 the private dance: the same, slower, both arms, a slow turn now and then (`danceYaw`).
 * - 5 the DJ: a nod on the beat, a hand on the deck, now and then a hand to the headphones.
 *
 * `danceBones` writes Ultra / High rig rotations (peopleHD's bone order, radians; 0 = the rest pose):
 * thighs forward = -x, knees bend +x, shoulders forward / up = -x, the left arm out = -z, the right +z.
 * `lowDance` gives the plain Low / Phone rig the same moves in its few parts. Nothing here is more than
 * dancing in clubwear.
 */
import { B, NBONES } from './peopleMesh';

export const DANCE_POLE = 2;
export const DANCE_SWAY = 3;
export const DANCE_PRIVATE = 4;
export const DANCE_DJ = 5;

const TAU = Math.PI * 2;
/** The pole loop and its parts (s): walk round, spin, lean back, hair flip. */
export const POLE_LOOP = 14;
const WALK_END = 5;
const SPIN_END = 8;
const LEAN_END = 12;
const WALK_RATE = 0.6;
const SPIN_RATE = 2.6;
const ORBIT_R = 0.36;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => {
  const k = clamp01(x);
  return k * k * (3 - 2 * k);
};
/** 1 inside [a, b], easing in and out over `e` s at each end. */
function window(t: number, a: number, b: number, e = 0.45): number {
  return smooth((t - a) / e) * smooth((b - t) / e);
}

/** How far round the pole she is (rad) at t (continuous across loops). */
export function orbitAngle(t: number): number {
  const loops = Math.floor(t / POLE_LOOP);
  const u = t - loops * POLE_LOOP;
  const per = WALK_RATE * WALK_END + SPIN_RATE * (SPIN_END - WALK_END);
  return loops * per + WALK_RATE * Math.min(u, WALK_END) + SPIN_RATE * Math.max(0, Math.min(u, SPIN_END) - WALK_END);
}

/** The parts' weights at t in the loop (they overlap a little at the joins, so nothing pops). */
export function poleParts(t: number): { walk: number; spin: number; lean: number; flip: number } {
  const u = ((t % POLE_LOOP) + POLE_LOOP) % POLE_LOOP;
  return {
    walk: window(u, 0, WALK_END),
    spin: window(u, WALK_END, SPIN_END),
    lean: window(u, SPIN_END, LEAN_END),
    flip: window(u, LEAN_END, POLE_LOOP),
  };
}

/**
 * Where she is round the pole and which way she faces: walking and spinning the pole is on her left
 * (her left hand on it), leaning back she faces it, for the flip she faces out.
 */
export function poleOrbit(t: number, poleX: number, poleZ: number, out: { x: number; z: number; heading: number }): void {
  const a = orbitAngle(t);
  const w = poleParts(t);
  const r = ORBIT_R + w.lean * 0.12 - w.spin * 0.04;
  out.x = poleX + Math.sin(a) * r;
  out.z = poleZ + Math.cos(a) * r;
  // travelling round (a + pi/2) -> facing the pole (a + pi) -> facing out (a)
  out.heading = a + Math.PI / 2 + (Math.PI / 2) * w.lean - (Math.PI / 2) * w.flip;
}

/** The extra turn of the body (rad) for a dance (the private dance's slow turn; DJ none). */
export function danceYaw(kind: number, t: number): number {
  if (kind !== DANCE_PRIVATE) return 0;
  // every 16 s a slow half turn away and back
  const u = t % 16;
  return Math.PI * window(u, 10, 14, 1.4);
}

/** The beat (rad) and a slow phrase (0..1 of an 8-count). */
function beat(kind: number, t: number): number {
  return (t * TAU) / (kind === DANCE_PRIVATE ? 2.4 : kind === DANCE_DJ ? 0.5 : 1.9);
}

/** A hair flip now and then: 0 -> 1 (head down) -> back over ~1.2 s. */
function hairFlip(t: number, every: number, at: number): number {
  const u = (t % every) - at;
  if (u < 0 || u > 1.2) return 0;
  return Math.sin((u / 1.2) * Math.PI) * (u < 0.5 ? 1 : 0.6) - (u > 0.7 ? 0.25 * Math.sin(((u - 0.7) / 0.5) * Math.PI) : 0);
}

function set(rot: Float32Array, b: number, x: number, y: number, z: number, w = 1): void {
  rot[b * 3] += x * w;
  rot[b * 3 + 1] += y * w;
  rot[b * 3 + 2] += z * w;
}

/** The sway (floor / private): hips, weight shift, arms, head. `k` scales it (private: a little more). */
function sway(rot: Float32Array, t: number, seed: number, kind: number, w: number): void {
  const ph = beat(kind, t);
  const s = Math.sin(ph);
  const half = Math.sin(ph * 0.5);
  const big = kind === DANCE_PRIVATE ? 1.25 : 1;
  set(rot, B.pelvis, 0, 0.16 * half * big, 0.12 * s * big, w);
  set(rot, B.spine, 0.03, -0.06 * half, -0.08 * s * big, w);
  set(rot, B.chest, 0.02, -0.08 * half, -0.05 * s, w);
  // weight from foot to foot: the loaded leg straight, the other knee in
  const l = Math.max(0, s);
  const r = Math.max(0, -s);
  set(rot, B.hipL, -0.08 - 0.12 * r, 0.1 * r, -0.12 * s * big, w);
  set(rot, B.kneeL, 0.06 + 0.32 * r, 0, 0, w);
  set(rot, B.ankL, 0.1 * r, 0, 0, w);
  set(rot, B.hipR, -0.08 - 0.12 * l, -0.1 * l, -0.12 * s * big, w);
  set(rot, B.kneeR, 0.06 + 0.32 * l, 0, 0, w);
  set(rot, B.ankR, 0.1 * l, 0, 0, w);
  // arms: an 8 s phrase; one arm drifts up over the head and down, the other hand to the hip (private:
  // the other arm follows half a phrase later)
  const phrase = (t + seed * 8) * (TAU / 8);
  const up = smooth(Math.sin(phrase) * 1.4);
  const up2 = kind === DANCE_PRIVATE ? smooth(Math.sin(phrase - Math.PI) * 1.4) : 0;
  set(rot, B.shR, -0.25 - 2.45 * up, 0, 0.18 + 0.25 * up, w);
  set(rot, B.elR, -0.5 - 0.4 * up, 0, 0, w);
  set(rot, B.wrR, 0, 0, 0.3 * s, w);
  // left: hand on the hip (elbow out), or up as well
  const hip = 1 - up2;
  set(rot, B.shL, -0.15 * hip - 2.45 * up2, 0, -0.55 * hip - 0.25 * up2, w);
  set(rot, B.elL, -1.5 * hip - 0.5 * up2, 0, 0, w);
  set(rot, B.wrL, 0, 0, -0.3 * hip, w);
  // the head rides the beat, a hair flip every so often
  const flip = hairFlip(t + seed * 5, kind === DANCE_PRIVATE ? 12 : 9, 6);
  set(rot, B.neck, 0.04 * s + 0.35 * flip, 0.12 * half, 0, w);
  set(rot, B.head, 0.03 * s + 0.3 * flip, 0.15 * half, 0.06 * s, w);
  set(rot, B.chest, 0.2 * flip, 0, 0, w);
}

/**
 * Bone rotations for a dance at time t (added to `rot`, which the caller zeroes first). `seed` 0..1 per
 * person (so two dancers are never in step).
 */
export function danceBones(kind: number, t: number, seed: number, rot: Float32Array): void {
  if (rot.length < NBONES * 3) return;
  if (kind === DANCE_SWAY || kind === DANCE_PRIVATE) {
    sway(rot, t, seed, kind, 1);
    return;
  }
  if (kind === DANCE_DJ) {
    const ph = beat(kind, t);
    const s = Math.sin(ph);
    set(rot, B.neck, 0.12 * Math.max(0, s), 0, 0);
    set(rot, B.head, 0.1 * Math.max(0, s), 0.1 * Math.sin(t * 0.4), 0);
    set(rot, B.spine, 0.08, 0, 0);
    set(rot, B.kneeL, 0.08 + 0.06 * Math.max(0, s), 0, 0);
    set(rot, B.kneeR, 0.08 + 0.06 * Math.max(0, s), 0, 0);
    set(rot, B.hipL, -0.05, 0, 0);
    set(rot, B.hipR, -0.05, 0, 0);
    // left hand on the deck; the right on the deck too, up to the headphones every 10 s or so
    set(rot, B.shL, -0.85, 0, -0.1);
    set(rot, B.elL, -0.95, 0, 0);
    const hp = window(t % 10, 6, 8.5, 0.4);
    set(rot, B.shR, -0.85 - 1.1 * hp, 0, 0.1 + 0.9 * hp);
    set(rot, B.elR, -0.95 - 1.2 * hp, 0, 0);
    set(rot, B.head, 0, 0, -0.15 * hp);
    return;
  }
  if (kind !== DANCE_POLE) return;
  const w = poleParts(t);
  const u = ((t % POLE_LOOP) + POLE_LOOP) % POLE_LOOP;
  // walking round: steps on a short stride, the left hand high on the pole, a little lean out
  if (w.walk > 0) {
    const ph = (u * TAU) / 1.2;
    const s = Math.sin(ph);
    set(rot, B.hipL, -0.32 * s, 0, 0, w.walk);
    set(rot, B.hipR, 0.32 * s, 0, 0, w.walk);
    set(rot, B.kneeL, 0.1 + 0.45 * Math.max(0, -Math.cos(ph)), 0, 0, w.walk);
    set(rot, B.kneeR, 0.1 + 0.45 * Math.max(0, Math.cos(ph)), 0, 0, w.walk);
    set(rot, B.pelvis, 0, 0.1 * s, 0.1 * s, w.walk);
    set(rot, B.shL, -1.5, 0, -1.25, w.walk);
    set(rot, B.elL, -0.25, 0, 0, w.walk);
    set(rot, B.shR, -0.2 - 0.3 * Math.max(0, s), 0, 0.35, w.walk);
    set(rot, B.elR, -0.6, 0, 0, w.walk);
    set(rot, B.spine, 0, 0, 0.08, w.walk);
    set(rot, B.head, 0.05, 0.25, 0, w.walk);
  }
  // the spin: left hand on the pole, leaning out from it, the outside knee lifted and hooked
  if (w.spin > 0) {
    set(rot, B.shL, -1.85, 0, -1.2, w.spin);
    set(rot, B.elL, -0.2, 0, 0, w.spin);
    set(rot, B.shR, -0.4, 0, 1.1, w.spin);
    set(rot, B.elR, -0.3, 0, 0, w.spin);
    set(rot, B.pelvis, 0, 0, 0.18, w.spin);
    set(rot, B.spine, 0, 0, 0.12, w.spin);
    set(rot, B.chest, -0.1, 0, 0.1, w.spin);
    set(rot, B.hipR, -1.0, 0, 0.25, w.spin);
    set(rot, B.kneeR, 1.35, 0, 0, w.spin);
    set(rot, B.ankR, 0.5, 0, 0, w.spin);
    set(rot, B.hipL, 0, 0, -0.18, w.spin);
    set(rot, B.head, -0.15, 0.3, 0.1, w.spin);
  }
  // the lean: facing the pole, both hands on it at head height, leaning back from it, knees soft
  if (w.lean > 0) {
    const breathe = Math.sin(u * 1.6) * 0.06;
    set(rot, B.shL, -1.75, 0, 0.25, w.lean);
    set(rot, B.shR, -1.75, 0, -0.25, w.lean);
    set(rot, B.elL, -0.15, 0, 0, w.lean);
    set(rot, B.elR, -0.15, 0, 0, w.lean);
    set(rot, B.pelvis, -0.12, 0.1 * Math.sin(u * 2), 0.08 * Math.sin(u * 2), w.lean);
    set(rot, B.spine, -0.18 - breathe, 0, 0, w.lean);
    set(rot, B.chest, -0.14 - breathe, 0, 0, w.lean);
    set(rot, B.hipL, 0.12, 0, 0, w.lean);
    set(rot, B.hipR, 0.12, 0, 0, w.lean);
    set(rot, B.kneeL, 0.3, 0, 0, w.lean);
    set(rot, B.kneeR, 0.3, 0, 0, w.lean);
    set(rot, B.neck, -0.15, 0, 0, w.lean);
    set(rot, B.head, -0.2, 0, 0, w.lean);
  }
  // the flip: facing the room, the sway with a big hair flip
  if (w.flip > 0) {
    const f = hairFlip(u - LEAN_END, 99, 0.2);
    sway(rot, t, seed, DANCE_SWAY, w.flip);
    set(rot, B.spine, 0.25 * f, 0, 0, w.flip);
    set(rot, B.neck, 0.2 * f, 0, 0, w.flip);
  }
}

export interface LowDance {
  /** Body roll (hip sway) and forward lean (rad), extra turn (rad). */
  roll: number;
  lean: number;
  /** Arm pitch (- forward / up) and spread for the plain rig's -x arm (aL) and +x arm (aR). */
  aL: number;
  aR: number;
  zL: number;
  zR: number;
  /** Leg pitch (one knee in). */
  legL: number;
  legR: number;
}

/** The plain rig's version (a few angles; the same beat and parts as `danceBones`). */
export function lowDance(kind: number, t: number, seed: number, out: LowDance): void {
  out.roll = 0;
  out.lean = 0;
  out.aL = 0;
  out.aR = 0;
  out.zL = 0.05;
  out.zR = -0.05;
  out.legL = 0;
  out.legR = 0;
  if (kind === DANCE_DJ) {
    out.lean = 0.08 + 0.05 * Math.max(0, Math.sin(beat(kind, t)));
    out.aL = -0.9;
    out.aR = -0.9;
    return;
  }
  if (kind === DANCE_POLE) {
    const w = poleParts(t);
    // (the plain rig's +x arm is the left: up on the pole)
    out.aR = -2.4 * (w.walk + w.spin) - 1.9 * w.lean;
    out.zR = -0.5 * (w.walk + w.spin);
    out.aL = -0.4 * w.walk - 1.9 * w.lean - 0.5 * w.spin;
    out.zL = 0.5 * w.spin;
    out.roll = 0.15 * w.spin;
    out.lean = -0.18 * w.lean;
    out.legL = -0.9 * w.spin;
    if (w.flip > 0) {
      const s = Math.sin(beat(DANCE_SWAY, t));
      out.roll += 0.1 * s * w.flip;
      out.lean += 0.3 * hairFlip(((t % POLE_LOOP) + POLE_LOOP) % POLE_LOOP - LEAN_END, 99, 0.2) * w.flip;
    }
    return;
  }
  const s = Math.sin(beat(kind, t));
  const up = smooth(Math.sin((t + seed * 8) * (TAU / 8)) * 1.4);
  out.roll = 0.1 * s;
  out.aL = -2.6 * up;
  out.zL = 0.05 + 0.25 * up;
  out.aR = kind === DANCE_PRIVATE ? -2.6 * smooth(Math.sin((t + seed * 8) * (TAU / 8) - Math.PI) * 1.4) : -0.2;
  out.zR = -0.35;
  out.legL = -0.2 * Math.max(0, -s);
  out.legR = -0.2 * Math.max(0, s);
  out.lean = 0.2 * hairFlip(t + seed * 5, kind === DANCE_PRIVATE ? 12 : 9, 6);
}
