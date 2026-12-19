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
 * `danceBones` writes Ultra / High rig rotations (peopleHD's bone order, radians; 0 = the rest pose, the
 * I-pose with the arms straight down): thighs forward = -x, knees bend +x, shoulders forward / up = -x,
 * the left arm out = +z, the right -z (in to the body is the other way: an arm there goes through it).
 * `clearArms` then opens any arm that still reaches into the body (the sway carrying the hips into a
 * hand) just far enough to clear it.
 * `lowDance` gives the plain Low / Phone rig the same moves in its few parts. Nothing here is more than
 * dancing in clubwear.
 */
import { B, NBONES, PARENT } from './peopleMesh';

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

/** A part's weight: 1 inside [a, b], cross-fading over `e` s centred on each end (two neighbours sum to 1). */
function part(t: number, a: number, b: number, e = 0.8): number {
  return smooth((t - a) / e + 0.5) * smooth((b - t) / e + 0.5);
}
/**
 * The parts' weights at t in the loop: each cross-fades into the next (they always sum to 1, so no
 * part drops back to the rest pose between two others and the arms never fall and fly up again), the
 * flip into the next loop's walk across the seam.
 */
export function poleParts(t: number): { walk: number; spin: number; lean: number; flip: number } {
  const u = ((t % POLE_LOOP) + POLE_LOOP) % POLE_LOOP;
  return {
    walk: part(u, 0, WALK_END) + part(u - POLE_LOOP, 0, WALK_END),
    spin: part(u, WALK_END, SPIN_END),
    lean: part(u, SPIN_END, LEAN_END),
    flip: part(u, LEAN_END, POLE_LOOP) + part(u + POLE_LOOP, LEAN_END, POLE_LOOP),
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
  // (the hanging arm swings out on the side the hips sway to, so the hip never meets the hand)
  const outR = 0.24 + 0.1 * Math.max(0, -s);
  set(rot, B.shR, -0.25 - 2.5 * up, 0, -outR - 0.2 * up, w);
  set(rot, B.elR, -0.45 - 0.45 * up, 0, 0, w);
  set(rot, B.wrR, 0, 0, -0.3 * s, w);
  // left: hand on the hip (the elbow out to the side and back a little, the forearm in to the hip; the
  // elbow rides out as the hip sways into it), or up
  const hip = 1 - up2;
  set(rot, B.shL, 0.84 * hip - 2.75 * up2, -0.8 * hip, (0.97 + 0.08 * s) * hip + 0.44 * up2, w);
  set(rot, B.elL, -1.02 * hip - 0.5 * up2, 0, 0, w);
  set(rot, B.wrL, 0, 0, 0.1 * hip, w);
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
    set(rot, B.shL, -0.85, 0, 0.14);
    set(rot, B.elL, -0.95, 0, 0);
    const hp = window(t % 10, 6, 8.5, 0.4);
    set(rot, B.shR, -0.85 - 0.75 * hp, 0, -0.14 - 0.5 * hp);
    set(rot, B.elR, -0.95 - 1.3 * hp, 0, 0);
    set(rot, B.head, 0, 0, -0.15 * hp);
    return;
  }
  if (kind !== DANCE_POLE) return;
  const w = poleParts(t);
  const u = ((t % POLE_LOOP) + POLE_LOOP) % POLE_LOOP;
  // walking round: steps on a short stride, the left hand high on the pole, a little lean out
  if (w.walk > 0) {
    const ph = (t * TAU) / 1.2;
    const s = Math.sin(ph);
    set(rot, B.hipL, -0.32 * s, 0, 0, w.walk);
    set(rot, B.hipR, 0.32 * s, 0, 0, w.walk);
    set(rot, B.kneeL, 0.1 + 0.45 * Math.max(0, -Math.cos(ph)), 0, 0, w.walk);
    set(rot, B.kneeR, 0.1 + 0.45 * Math.max(0, Math.cos(ph)), 0, 0, w.walk);
    set(rot, B.pelvis, 0, 0.1 * s, 0.1 * s, w.walk);
    set(rot, B.shL, -0.15, 0, 2.55, w.walk);
    set(rot, B.elL, -0.35, 0, 0, w.walk);
    set(rot, B.shR, -0.2 - 0.3 * Math.max(0, s), 0, -0.32, w.walk);
    set(rot, B.elR, -0.6, 0, 0, w.walk);
    set(rot, B.spine, 0, 0, 0.08, w.walk);
    set(rot, B.head, 0.05, 0.25, 0, w.walk);
  }
  // the spin: left hand on the pole, leaning out from it, the outside knee lifted and hooked
  if (w.spin > 0) {
    set(rot, B.shL, -0.3, 0, 2.75, w.spin);
    set(rot, B.elL, -0.2, 0, 0, w.spin);
    set(rot, B.shR, -0.4, 0, -1.1, w.spin);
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
    set(rot, B.shL, -1.75, 0, -0.12, w.lean);
    set(rot, B.shR, -1.75, 0, 0.12, w.lean);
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

/**
 * The plain rig's version (a few angles; the same beat and parts as `danceBones`), arms cleared of the
 * body boxes (`clearLowArms`). The box arms turn Euler 'XYZ' (pitch a, roll z) about the shoulder: the
 * -x arm (aL, their right) opens out with -z, the +x arm (aR, their left) with +z.
 */
export function lowDance(kind: number, t: number, seed: number, out: LowDance): void {
  out.roll = 0;
  out.lean = 0;
  out.aL = 0;
  out.aR = 0;
  out.zL = -0.05;
  out.zR = 0.05;
  out.legL = 0;
  out.legR = 0;
  if (kind === DANCE_DJ) {
    out.lean = 0.08 + 0.05 * Math.max(0, Math.sin(beat(kind, t)));
    out.aL = -0.9;
    out.aR = -0.9;
  } else if (kind === DANCE_POLE) {
    const w = poleParts(t);
    // (the plain rig's +x arm is the left: up and out to the pole on her left)
    out.aR = -0.3 * (w.walk + w.spin) - 1.75 * w.lean;
    out.zR = 0.05 + 2.5 * w.walk + 2.7 * w.spin - 0.15 * w.lean;
    out.aL = -0.3 * w.walk - 1.75 * w.lean - 0.4 * w.spin;
    out.zL = -0.05 - 0.3 * w.walk - 1.05 * w.spin + 0.15 * w.lean;
    out.roll = 0.15 * w.spin;
    out.lean = -0.18 * w.lean;
    out.legL = -0.9 * w.spin;
    if (w.flip > 0) {
      const s = Math.sin(beat(DANCE_SWAY, t));
      const up = smooth(Math.sin((t + seed * 8) * (TAU / 8)) * 1.4);
      out.roll += 0.1 * s * w.flip;
      out.lean += 0.3 * hairFlip(((t % POLE_LOOP) + POLE_LOOP) % POLE_LOOP - LEAN_END, 99, 0.2) * w.flip;
      out.aL += -2.6 * up * w.flip;
      out.zL += -(0.2 + 0.2 * up) * w.flip;
      out.aR += -0.2 * w.flip;
      out.zR += 0.4 * w.flip;
    }
  } else {
    const s = Math.sin(beat(kind, t));
    const ph = (t + seed * 8) * (TAU / 8);
    const up = smooth(Math.sin(ph) * 1.4);
    const up2 = kind === DANCE_PRIVATE ? smooth(Math.sin(ph - Math.PI) * 1.4) : 0;
    out.roll = 0.1 * s;
    // their right arm drifts up over the head (out to the side, so it never comes down through it), the
    // left hand to the hip with the elbow out, or (private) up in turn
    out.aL = -2.6 * up;
    out.zL = -0.2 - 0.2 * up - 0.08 * Math.max(0, s);
    out.aR = -0.2 * (1 - up2) - 2.6 * up2;
    out.zR = 0.42 * (1 - up2) + 0.4 * up2 + 0.08 * Math.max(0, -s);
    out.legL = -0.2 * Math.max(0, -s);
    out.legR = -0.2 * Math.max(0, s);
    out.lean = 0.2 * hairFlip(t + seed * 5, kind === DANCE_PRIVATE ? 12 : 9, 6);
  }
  clearLowArms(out);
}

// The plain rig's boxes (people.ts, body frame, standing: hip 0.92): the trunk, the head, the legs and
// the arms hung from the shoulders.
const LOW_HIP = 0.92;
const LOW_SH = LOW_HIP + 0.62;
const LOW_ARM_X = 0.33;
/** How far the arm's box reaches from its axis (half its 0.14 x 0.16 section, rounded up). */
const LOW_ARM_R = 0.075;
const LOW_ARM_LEN = 0.61;
/** [cx, cy, cz, hx, hy, hz]: the trunk, the head. */
const LOW_TORSO = [0, LOW_HIP + 0.34, 0, 0.25, 0.34, 0.14];
const LOW_HEAD = [0, LOW_SH + 0.24, 0, 0.15, 0.16, 0.15];

/** How deep a point (with `r`) is in an inflated box (< 0 = inside; metres to its nearest face). */
function boxIn(b: number[], x: number, y: number, z: number, r: number): number {
  return Math.max(Math.abs(x - b[0]) - b[3] - r, Math.abs(y - b[1]) - b[4] - r, Math.abs(z - b[2]) - b[5] - r);
}

/**
 * How far into the plain rig's body an arm reaches (side -1 the -x arm, 1 the +x arm; pitch a, roll z):
 * the most negative clearance (m) of points down its lower part against the trunk, the head and the legs
 * (legs pitched by `legX` / `legP`: the -x and +x legs). >= 0 = clear by `margin`.
 */
export function lowArmClear(side: number, a: number, z: number, legN = 0, legP = 0, margin = 0.005): number {
  // the arm's direction: Rx(a) Rz(z) (0, -1, 0)
  const sz = Math.sin(z), cz = Math.cos(z), sa = Math.sin(a), ca = Math.cos(a);
  const dx = sz, dy = -cz * ca, dz = -cz * sa;
  let worst = 9;
  for (let k = 1; k <= 8; k++) {
    const u = k / 8;
    const L = LOW_ARM_LEN * u;
    const x = side * LOW_ARM_X + dx * L, y = LOW_SH + dy * L, zz = dz * L;
    const r = LOW_ARM_R + margin;
    let c = boxIn(LOW_HEAD, x, y, zz, r);
    // (the arm's top hangs beside the trunk, a centimetre off it: only its lower half is checked there)
    if (u >= 0.4) {
      c = Math.min(c, boxIn(LOW_TORSO, x, y, zz, r));
      for (let l = -1; l <= 1; l += 2) {
        // into the leg's frame: about its hip pivot by -pitch
        const p = l < 0 ? legN : legP;
        const ry = y - LOW_HIP, rz = zz;
        const cp = Math.cos(-p), sp = Math.sin(-p);
        const ly = ry * cp - rz * sp, lz = ry * sp + rz * cp;
        c = Math.min(c, Math.max(Math.abs(x - l * 0.12) - 0.09 - r, Math.abs(ly + 0.45) - 0.45 - r, Math.abs(lz) - 0.1 - r));
      }
    }
    if (c < worst) worst = c;
  }
  return worst;
}

/** Opens the plain rig's arms (out, in place) out from the shoulder until they clear the body boxes. */
export function clearLowArms(out: LowDance): void {
  // (people.ts: the -x leg box takes legR, the +x one legL)
  for (let i = 0; i < 80 && lowArmClear(-1, out.aL, out.zL, out.legR, out.legL) < 0; i++) out.zL -= 0.02;
  for (let i = 0; i < 80 && lowArmClear(1, out.aR, out.zR, out.legR, out.legL) < 0; i++) out.zR += 0.02;
}

// ---------------------------------------------------------------- arms clear of the body
//
// The dance rotations are written by hand, so on their own an arm can swing into the hips, the waist or
// the head (the hip sway and the chest twist carry the body into a hand that stays put). `clearArms`
// runs the rig's forward kinematics (pure: peopleHD's bone order and Euler 'XYZ' convention) and, while
// the elbow, forearm, wrist or hand of an arm is inside the body (ellipsoids fitted to the base sculpt,
// peopleMesh.bodySpec, inflated by the limb's own radius and a margin), opens the arm out from the
// shoulder a little at a time. The body volumes ride their bones, so a twist or a sway moves them too.

/** World rotations (row-major 3x3) and positions of every bone, for `danceFK`. */
export interface DanceFK {
  R: Float64Array;
  P: Float64Array;
  /** The rest (I-pose) joint positions the offsets add up to. */
  J: Float64Array;
}
export function newDanceFK(): DanceFK {
  return { R: new Float64Array(NBONES * 9), P: new Float64Array(NBONES * 3), J: new Float64Array(NBONES * 3) };
}

/** Euler 'XYZ' (three.js: R = Rx Ry Rz) into out[o..o+8], row-major. */
function euler(x: number, y: number, z: number, out: Float64Array, o: number): void {
  const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z);
  const ae = a * e, af = a * f, be = b * e, bf = b * f;
  out[o] = c * e; out[o + 1] = -c * f; out[o + 2] = d;
  out[o + 3] = af + be * d; out[o + 4] = ae - bf * d; out[o + 5] = -b * c;
  out[o + 6] = bf - ae * d; out[o + 7] = be + af * d; out[o + 8] = a * c;
}
const _E = new Float64Array(9);

/**
 * Forward kinematics of the rig from the root (no heading, unit scale): `off` = each joint's rest offset
 * from its parent (peopleHD.poseDance's `off`), `rot` = the bone rotations. Fills fk.R / fk.P / fk.J.
 */
export function danceFK(rot: ArrayLike<number>, off: ArrayLike<number>, fk: DanceFK): void {
  const { R, P, J } = fk;
  for (let b = 0; b < NBONES; b++) {
    const pa = PARENT[b];
    euler(rot[b * 3], rot[b * 3 + 1], rot[b * 3 + 2], _E, 0);
    const ox = off[b * 3], oy = off[b * 3 + 1], oz = off[b * 3 + 2];
    const r = b * 9;
    if (pa < 0) {
      P[b * 3] = ox; P[b * 3 + 1] = oy; P[b * 3 + 2] = oz;
      J[b * 3] = ox; J[b * 3 + 1] = oy; J[b * 3 + 2] = oz;
      for (let k = 0; k < 9; k++) R[r + k] = _E[k];
      continue;
    }
    const q = pa * 9;
    P[b * 3] = P[pa * 3] + R[q] * ox + R[q + 1] * oy + R[q + 2] * oz;
    P[b * 3 + 1] = P[pa * 3 + 1] + R[q + 3] * ox + R[q + 4] * oy + R[q + 5] * oz;
    P[b * 3 + 2] = P[pa * 3 + 2] + R[q + 6] * ox + R[q + 7] * oy + R[q + 8] * oz;
    J[b * 3] = J[pa * 3] + ox; J[b * 3 + 1] = J[pa * 3 + 1] + oy; J[b * 3 + 2] = J[pa * 3 + 2] + oz;
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) R[r + i * 3 + j] = R[q + i * 3] * _E[j] + R[q + i * 3 + 1] * _E[3 + j] + R[q + i * 3 + 2] * _E[6 + j];
  }
}

/** A body volume: an ellipsoid on a bone, in rest (I-pose) coordinates: bone, centre, radii. */
type Vol = [number, number, number, number, number, number, number];
/** The body's volumes (the base sculpt's torso, neck, head with hair, upper thighs), `f` 0 man .. 1 woman. */
export function bodyVolumes(f: number): Vol[] {
  const l = (a: number, b: number) => a + (b - a) * f;
  const v: Vol[] = [
    [B.pelvis, 0, 0.955, -0.005, l(0.162, 0.178), 0.11, l(0.105, 0.11)],
    [B.pelvis, 0.068, 0.9, l(-0.048, -0.056), l(0.085, 0.092), l(0.098, 0.105), l(0.072, 0.08)],
    [B.pelvis, -0.068, 0.9, l(-0.048, -0.056), l(0.085, 0.092), l(0.098, 0.105), l(0.072, 0.08)],
    [B.spine, 0, 1.075, 0.003, l(0.15, 0.123), 0.12, l(0.096, 0.088)],
    [B.chest, 0, 1.255, -0.01, l(0.172, 0.142), 0.175, l(0.112, 0.1)],
    [B.chest, 0, 1.3, -0.045, l(0.182, 0.148), 0.13, 0.08],
    [B.neck, 0, 1.5, -0.02, l(0.062, 0.055), 0.09, l(0.062, 0.055)],
    // the head with its hair
    [B.head, 0, 1.68, -0.01, 0.1, 0.13, 0.115],
    // the upper thighs
    [B.hipL, 0.095, 0.8, 0, 0.088, 0.13, 0.09],
    [B.hipR, -0.095, 0.8, 0, 0.088, 0.13, 0.09],
  ];
  if (f > 0.5) {
    v.push([B.chest, 0.064, 1.33, 0.058, 0.088, 0.075, 0.046]);
    v.push([B.chest, -0.064, 1.33, 0.058, 0.088, 0.075, 0.046]);
  }
  return v;
}
const VOLS: Vol[][] = [bodyVolumes(0), bodyVolumes(1)];
/** The neck's and head's volumes (in that order) in `bodyVolumes`. */
const HEAD_VOL = 6;

/**
 * Points down an arm that must stay outside the body: [from joint, to joint, fraction, radius (m), only
 * the head and neck]. (The upper arm hangs against the ribs at rest: only checked against the head.)
 */
const ARM_PTS: [number, number, number, number, boolean?][] = [
  [B.shL, B.elL, 0.5, 0.045, true],
  [B.elL, B.elL, 0, 0.038],
  [B.elL, B.wrL, 0.33, 0.034],
  [B.elL, B.wrL, 0.67, 0.03],
  [B.wrL, B.wrL, 0, 0.026],
  [B.wrL, B.knL, 0.5, 0.028],
  [B.knL, B.knL, 0, 0.022],
  [B.fiL, B.fiL, 0, 0.012],
];
/** Arm bones are the left's + 5 for the right (peopleMesh.B). */
const SIDE = [0, 5];

/**
 * How deep a point (with its own radius, plus `margin`) is in the body: the smallest normalised distance
 * to any volume's centre (< 1 = inside). `wide` scales the torso across (build).
 */
export function bodyDepth(fk: DanceFK, x: number, y: number, z: number, r: number, f: number, wide = 1, margin = 0.01, headOnly = false): number {
  const vols = VOLS[f > 0.5 ? 1 : 0];
  let best = 99;
  for (let i = headOnly ? HEAD_VOL : 0; i < (headOnly ? HEAD_VOL + 2 : vols.length); i++) {
    const v = vols[i];
    const b = v[0];
    // into the bone's rest frame: R^T (p - P) + J
    const dx = x - fk.P[b * 3], dy = y - fk.P[b * 3 + 1], dz = z - fk.P[b * 3 + 2];
    const R = fk.R, o = b * 9;
    const lx = R[o] * dx + R[o + 3] * dy + R[o + 6] * dz + fk.J[b * 3];
    const ly = R[o + 1] * dx + R[o + 4] * dy + R[o + 7] * dz + fk.J[b * 3 + 1];
    const lz = R[o + 2] * dx + R[o + 5] * dy + R[o + 8] * dz + fk.J[b * 3 + 2];
    const k = r + margin;
    const wx = b <= B.chest ? wide : 1;
    const qx = (lx - v[1] * wx) / (v[4] * wx + k), qy = (ly - v[2]) / (v[5] + k), qz = (lz - v[3]) / (v[6] + k);
    const d = Math.sqrt(qx * qx + qy * qy + qz * qz);
    if (d < best) best = d;
  }
  return best;
}

/** The deepest any of an arm's points (side 0 left, 1 right) is in the body (< 1 = inside). */
export function armDepth(fk: DanceFK, side: number, f: number, wide = 1, margin = 0.01): number {
  const o = SIDE[side];
  let best = 99;
  for (const [a, b, t, r, head] of ARM_PTS) {
    const ia = (a + o) * 3, ib = (b + o) * 3;
    const x = fk.P[ia] + (fk.P[ib] - fk.P[ia]) * t;
    const y = fk.P[ia + 1] + (fk.P[ib + 1] - fk.P[ia + 1]) * t;
    const z = fk.P[ia + 2] + (fk.P[ib + 2] - fk.P[ia + 2]) * t;
    const d = bodyDepth(fk, x, y, z, r, f, wide, margin, head);
    if (d < best) best = d;
  }
  return best;
}

const CLEAR_STEP = 0.05;
const CLEAR_MAX = 30;
const _fk = newDanceFK();
/**
 * Opens each arm out from the shoulder (rot, in place) until its elbow, forearm, wrist and hand are clear
 * of the body. `off` the rest offsets the pose is built on (proportions applied), `f` 0 man .. 1 woman,
 * `wide` the build. A few cheap FK passes per arm; nothing allocated.
 */
export function clearArms(rot: Float32Array, off: ArrayLike<number>, f: number, wide = 1, margin = 0.012): void {
  for (let s = 0; s < 2; s++) {
    const sh = (B.shL + SIDE[s]) * 3 + 2;
    const out = s === 0 ? 1 : -1; // (z: + opens the left arm, - the right)
    let i = 0;
    for (; i < CLEAR_MAX; i++) {
      danceFK(rot, off, _fk);
      if (armDepth(_fk, s, f, wide, margin) >= 1) break;
      rot[sh] += out * CLEAR_STEP;
    }
    if (i === 0 || i === CLEAR_MAX) continue;
    // the last step overshot: halve back to just clear, so the arm moves smoothly from frame to frame
    let lo = rot[sh] - out * CLEAR_STEP, hi = rot[sh];
    for (let k = 0; k < 5; k++) {
      rot[sh] = (lo + hi) / 2;
      danceFK(rot, off, _fk);
      if (armDepth(_fk, s, f, wide, margin) >= 1) hi = rot[sh];
      else lo = rot[sh];
    }
    rot[sh] = hi;
  }
}
