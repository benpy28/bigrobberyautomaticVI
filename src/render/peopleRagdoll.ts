/**
 * Ultra people: a ragdoll-lite for deaths (pure maths, no Three.js; render-only, never touches the sim).
 *
 * The body becomes 18 point masses at its joints (pelvis, chest, neck, head, shoulders, elbows,
 * wrists, hips, knees, ankles, toes) joined by distance constraints (bones, plus a braced torso
 * that can still bend a little), with joint limits (knees and elbows only fold one way and not all
 * the way, the head can't snap back through the chest), ground collision against the real ground
 * height (slopes, kerbs, steps) with friction, Verlet integration at 120 Hz. It starts from the pose
 * and velocities of the last animated frames, so a runner pitches forward and a standing man folds;
 * a hit adds a shove to the part that was hit, and the legs lose their tone at once (the knees go).
 * Once nothing has moved for a moment it sleeps: the body then stays exactly where it lies.
 */

/** sqrt(a² + b² + c²). */
function len3(a: number, b: number, c: number): number {
  return Math.sqrt(a * a + b * b + c * c);
}

export const RP = {
  pelvis: 0, chest: 1, neck: 2, head: 3,
  shL: 4, elL: 5, wrL: 6, shR: 7, elR: 8, wrR: 9,
  hipL: 10, kneeL: 11, ankL: 12, toeL: 13, hipR: 14, kneeR: 15, ankR: 16, toeR: 17,
} as const;
export const NRP = 18;

/** Collision radius of each point (m). */
const RAD = [0.1, 0.11, 0.06, 0.1, 0.06, 0.045, 0.035, 0.06, 0.045, 0.035, 0.08, 0.055, 0.045, 0.025, 0.08, 0.055, 0.045, 0.025];
/** Relative mass (inverse used in the solver). */
const MASS = [12, 14, 3, 5, 2, 1.6, 0.6, 2, 1.6, 0.6, 8, 4, 1.2, 0.4, 8, 4, 1.2, 0.4];
const MASS_SUM = MASS.reduce((a, b) => a + b, 0);

/**
 * Constraints: [a, b, stiffness, slack]. Rest lengths come from the starting pose; a link with slack
 * may shorten by that share of its length (the spine and neck bend: a limp body folds, it doesn't
 * stay a plank) but never stretch.
 */
const LINKS: [number, number, number, number][] = [
  // torso: the bones themselves, then soft braces that let the spine curl and the head loll
  [RP.pelvis, RP.chest, 1, 0], [RP.chest, RP.neck, 1, 0], [RP.neck, RP.head, 1, 0],
  [RP.pelvis, RP.hipL, 1, 0], [RP.pelvis, RP.hipR, 1, 0], [RP.hipL, RP.hipR, 1, 0],
  [RP.chest, RP.shL, 1, 0], [RP.chest, RP.shR, 1, 0], [RP.shL, RP.shR, 1, 0], [RP.neck, RP.shL, 1, 0], [RP.neck, RP.shR, 1, 0],
  [RP.hipL, RP.chest, 0.5, 0.12], [RP.hipR, RP.chest, 0.5, 0.12], [RP.pelvis, RP.shL, 0.3, 0.16], [RP.pelvis, RP.shR, 0.3, 0.16],
  [RP.hipL, RP.shR, 0.2, 0.1], [RP.hipR, RP.shL, 0.2, 0.1], [RP.pelvis, RP.neck, 0.4, 0.14],
  [RP.head, RP.shL, 0.2, 0.22], [RP.head, RP.shR, 0.2, 0.22], [RP.chest, RP.head, 0.4, 0.16],
  // limbs
  [RP.shL, RP.elL, 1, 0], [RP.elL, RP.wrL, 1, 0], [RP.shR, RP.elR, 1, 0], [RP.elR, RP.wrR, 1, 0],
  [RP.hipL, RP.kneeL, 1, 0], [RP.kneeL, RP.ankL, 1, 0], [RP.ankL, RP.toeL, 1, 0], [RP.kneeL, RP.toeL, 0.5, 0],
  [RP.hipR, RP.kneeR, 1, 0], [RP.kneeR, RP.ankR, 1, 0], [RP.ankR, RP.toeR, 1, 0], [RP.kneeR, RP.toeR, 0.5, 0],
];

export interface Ragdoll {
  p: Float64Array;
  q: Float64Array; // previous positions (Verlet)
  rest: Float64Array;
  /**
   * The floor under each point (its centre's lowest height: ground + radius); NaN before the first
   * step. Where the ground rises by more than a slope's worth under a point that is below it (the face
   * of a step), the point keeps the floor it had instead of being lifted onto the step.
   */
  floor: Float64Array;
  asleep: boolean;
  /** Seconds since the trunk first touched the ground (-1 before): the limbs go slack after it. */
  landed: number;
  still: number;
  t: number;
  acc: number;
}

export type RagGround = (x: number, z: number, y: number) => number;

export const RAG_DT = 1 / 120;
/** The most upward speed (m per substep: 1.5 m/s) a body carries into its fall from the last frames. */
const CARRY_UP = 1.5 * RAG_DT;

/** Start a ragdoll from joint positions now (`pos`) and a moment ago (`prev`, `dtPrev` seconds before). */
export function startRagdoll(pos: ArrayLike<number>, prev: ArrayLike<number>, dtPrev: number): Ragdoll {
  const p = new Float64Array(NRP * 3);
  const q = new Float64Array(NRP * 3);
  const k = RAG_DT / Math.max(dtPrev, 1e-3);
  for (let i = 0; i < NRP * 3; i++) {
    p[i] = pos[i];
    // velocity carried over, clamped (a teleport is not momentum). Upwards far less: a person's own
    // parts don't rise fast, and what does is the body's root moving (a floor stepped onto, a sim
    // tumble the tether below carries anyway), which at 0.07 m a substep was 8.4 m/s straight up.
    let v = (pos[i] - prev[i]) * k;
    v = Math.max(-0.07, Math.min(i % 3 === 1 ? CARRY_UP : 0.07, v));
    q[i] = pos[i] - v;
  }
  const rest = new Float64Array(LINKS.length);
  for (let i = 0; i < LINKS.length; i++) {
    const [a, b] = LINKS[i];
    rest[i] = len3(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
  }
  return { p, q, rest, floor: new Float64Array(NRP).fill(NaN), asleep: false, landed: -1, still: 0, t: 0, acc: 0 };
}

/** Add a velocity (m/s) to one point. */
export function pushPoint(r: Ragdoll, i: number, vx: number, vy: number, vz: number): void {
  r.q[i * 3] -= vx * RAG_DT;
  r.q[i * 3 + 1] -= vy * RAG_DT;
  r.q[i * 3 + 2] -= vz * RAG_DT;
}

/** Add a velocity (m/s) to the whole body (momentum it carries as it goes down). */
export function pushAll(r: Ragdoll, vx: number, vy: number, vz: number): void {
  for (let i = 0; i < NRP; i++) pushPoint(r, i, vx, vy, vz);
}

/**
 * Something hits a body that's already down (a round, a blast): the points within `reach` m of
 * (x, y, z) are shoved along (dx, dy, dz) by up to `speed` m/s (falling off with distance), and the
 * body wakes up to move with it. Returns how many points were moved.
 */
export function jolt(r: Ragdoll, x: number, y: number, z: number, dx: number, dy: number, dz: number, speed: number, reach: number): number {
  const l = len3(dx, dy, dz) || 1;
  let n = 0;
  for (let i = 0; i < NRP; i++) {
    const o = i * 3;
    const d = len3(r.p[o] - x, r.p[o + 1] - y, r.p[o + 2] - z);
    if (d > reach) continue;
    // heavy parts move less (the pelvis and chest barely; a hand or the head more)
    const k = speed * (1 - d / reach) * Math.min(1.4, 4 / MASS[i]);
    pushPoint(r, i, (dx / l) * k, (dy / l) * k, (dz / l) * k);
    n++;
  }
  if (n) {
    r.asleep = false;
    r.still = 0;
    r.t = Math.min(r.t, 10.5);
  }
  return n;
}

/** Shift the whole body (the sim moved the corpse). */
export function shiftRagdoll(r: Ragdoll, dx: number, dy: number, dz: number): void {
  for (let i = 0; i < NRP; i++) {
    r.p[i * 3] += dx;
    r.p[i * 3 + 1] += dy;
    r.p[i * 3 + 2] += dz;
    r.q[i * 3] += dx;
    r.q[i * 3 + 1] += dy;
    r.q[i * 3 + 2] += dz;
  }
  for (let i = 0; i < NRP; i++) r.floor[i] += dy;
}

/**
 * The collapse: knees and hips buckle together (the pelvis drops, the trunk folds over it), the hit
 * part is shoved, and the upper body turns and tips to one side so not every body lands flat on its
 * back. `fx, fz`: facing; `hitX, hitZ`: the shove direction.
 */
export function collapse(r: Ragdoll, fx: number, fz: number, hitX: number, hitZ: number, part: string, power: number, seed: number): void {
  // shoved backwards the body topples more than it sits
  const back = Math.max(0, -(fx * hitX + fz * hitZ));
  const kb = 0.75 * (1 - back * 0.5);
  pushPoint(r, RP.kneeL, fx * kb, -0.5, fz * kb);
  pushPoint(r, RP.kneeR, fx * kb * 0.8, -0.45, fz * kb * 0.8);
  pushPoint(r, RP.pelvis, -fx * 0.25 * (1 - back), -0.7, -fz * 0.25 * (1 - back));
  pushPoint(r, RP.hipL, 0, -0.6, 0);
  pushPoint(r, RP.hipR, 0, -0.6, 0);
  // the trunk goes slack: the chest drops forward over the hips, the head lags behind it
  const fold = 0.7 * (1 - back * 0.8);
  pushPoint(r, RP.chest, fx * fold, -0.3, fz * fold);
  pushPoint(r, RP.neck, fx * fold * 0.8, -0.2, fz * fold * 0.8);
  // twist and a sideways tip (per person): one shoulder leads, the body rolls onto a side
  const lx = fz, lz = -fx; // body left
  const tw = (seed - 0.5) * 2; // -1..1
  const side = tw * 0.9 * (0.6 + power * 0.4);
  for (const i of TOP) pushPoint(r, i, lx * side, 0, lz * side);
  pushPoint(r, RP.shL, fx * tw * 0.8, 0, fz * tw * 0.8);
  pushPoint(r, RP.shR, -fx * tw * 0.8, 0, -fz * tw * 0.8);
  // the leg on the side it tips to gives first
  const kn = tw > 0 ? RP.kneeL : RP.kneeR;
  pushPoint(r, kn, lx * Math.sign(tw) * 0.4, -0.3, lz * Math.sign(tw) * 0.4);
  const j = (seed - 0.5) * 0.6;
  const s = power;
  if (part === 'head') {
    pushPoint(r, RP.head, hitX * 3.2 * s, 0.4 * s, hitZ * 3.2 * s);
    pushPoint(r, RP.neck, hitX * 1.4 * s, 0, hitZ * 1.4 * s);
  } else if (part === 'leg') {
    const k2 = seed < 0.5 ? RP.kneeL : RP.kneeR;
    pushPoint(r, k2, hitX * 1.8 * s, -0.8, hitZ * 1.8 * s);
    pushPoint(r, k2 + 1, hitX * 1.4 * s, 0, hitZ * 1.4 * s);
  } else if (part === 'arm') {
    const sh = seed < 0.5 ? RP.shL : RP.shR;
    pushPoint(r, sh, hitX * 2.2 * s, 0, hitZ * 2.2 * s);
    pushPoint(r, sh + 1, hitX * 2 * s, 0.4, hitZ * 2 * s);
  } else if (part === 'shove') {
    // knocked off their feet, alive: the top goes along the shove, the feet are swept the other way
    // a little; nothing flies up
    for (const i of TOP) pushPoint(r, i, hitX * 1.5 * s, 0, hitZ * 1.5 * s);
    pushPoint(r, RP.pelvis, hitX * 0.8 * s, 0, hitZ * 0.8 * s);
    for (const i of [RP.ankL, RP.ankR, RP.toeL, RP.toeR]) pushPoint(r, i, -hitX * 0.35 * s, 0.25 * s, -hitZ * 0.35 * s);
  } else if (part === 'car') {
    // run down: legs taken out, the body thrown up and over
    for (let i = 0; i < NRP; i++) pushPoint(r, i, hitX * s * (i >= RP.hipL ? 1.2 : 0.8), s * (i >= RP.hipL ? 0.9 : 0.4), hitZ * s * (i >= RP.hipL ? 1.2 : 0.8));
  } else {
    pushPoint(r, RP.chest, hitX * 2.2 * s, 0, hitZ * 2.2 * s);
    pushPoint(r, RP.neck, hitX * 2.2 * s, 0, hitZ * 2.2 * s);
    pushPoint(r, RP.shL, hitX * (1.6 + j) * s, 0, hitZ * (1.6 + j) * s);
    pushPoint(r, RP.shR, hitX * (1.6 - j) * s, 0, hitZ * (1.6 - j) * s);
  }
}
const TOP = [RP.chest, RP.neck, RP.head, RP.shL, RP.shR];

/** Advance by dt (sub-stepped at 120 Hz). Returns true while it's still moving. */
export function stepRagdoll(r: Ragdoll, dt: number, ground: RagGround): boolean {
  if (r.asleep) return false;
  r.acc += Math.min(dt, 0.1);
  while (r.acc >= RAG_DT) {
    r.acc -= RAG_DT;
    r.t += RAG_DT;
    substep(r, ground);
    if (r.asleep) break;
  }
  return !r.asleep;
}

const gY = new Float64Array(NRP);
/** Limb point and the point it hangs from (damped relative to it once the body is down). */
const SLACK: [number, number][] = [
  [RP.kneeL, RP.hipL], [RP.ankL, RP.kneeL], [RP.toeL, RP.ankL], [RP.kneeR, RP.hipR], [RP.ankR, RP.kneeR], [RP.toeR, RP.ankR],
  [RP.elL, RP.shL], [RP.wrL, RP.elL], [RP.elR, RP.shR], [RP.wrR, RP.elR], [RP.head, RP.neck],
];
/** How far (m) the ground may rise above a point in one substep and still be climbed (a slope, not a step). */
const STEP_UP = 0.04;
/** Per-substep velocity kept (air drag plus the body's own soft-tissue damping). */
const DAMP = 0.988;
function substep(r: Ragdoll, ground: RagGround): void {
  const p = r.p, q = r.q;
  let motion = 0;
  // integrate
  for (let i = 0; i < NRP; i++) {
    const o = i * 3;
    const vx = (p[o] - q[o]) * DAMP, vy = (p[o + 1] - q[o + 1]) * DAMP, vz = (p[o + 2] - q[o + 2]) * DAMP;
    q[o] = p[o];
    q[o + 1] = p[o + 1];
    q[o + 2] = p[o + 2];
    p[o] += vx;
    p[o + 1] += vy - 9.81 * RAG_DT * RAG_DT;
    p[o + 2] += vz;
    // The ground under the point now. Risen more than a slope's worth above where the point was, it
    // is the face of a step (a building's floor beside the street, a ledge): the point keeps its floor
    // and goes into the face. Lifted onto the step at once, the lift became speed (Verlet velocity is
    // p - q: 0.3 m in one 1/120 s substep is 36 m/s), the links passed it on and the body flew.
    const g = ground(p[o], p[o + 2], q[o + 1] + 0.5) + RAD[i];
    const f = r.floor[i];
    gY[i] = g <= q[o + 1] + STEP_UP ? g : f === f ? Math.min(f, g) : Math.min(g, q[o + 1]);
    r.floor[i] = gY[i];
  }
  // the centre of mass's motion (per substep) before the solve
  comVel(p, q, v0);
  // once the trunk is down the limbs lose what was left of their tone: their motion relative to the
  // joint they hang from dies away (legs flop and settle instead of springing back up)
  if (r.landed < 0 && (p[RP.pelvis * 3 + 1] < gY[RP.pelvis] + 0.03 || p[RP.chest * 3 + 1] < gY[RP.chest] + 0.03)) r.landed = 0;
  if (r.landed >= 0) {
    r.landed += RAG_DT;
    const k = Math.min(0.12, 0.03 + r.landed * 0.15);
    for (const [c, par] of SLACK) {
      const oc = c * 3, op = par * 3;
      for (let a = 0; a < 3; a++) {
        const vc = p[oc + a] - q[oc + a], vp = p[op + a] - q[op + a];
        q[oc + a] += (vc - vp) * k;
      }
    }
  }
  for (let it = 0; it < 8; it++) {
    for (let c = 0; c < LINKS.length; c++) {
      const L = LINKS[c];
      dist(p, L[0], L[1], r.rest[c] * (1 - L[3]), r.rest[c], L[2]);
    }
    limits(p, r.landed >= 0);
    // ground
    for (let i = 0; i < NRP; i++) {
      const o = i * 3;
      if (p[o + 1] < gY[i]) {
        p[o + 1] = gY[i];
        // friction: the contact barely slides
        q[o] += (p[o] - q[o]) * 0.25;
        q[o + 2] += (p[o + 2] - q[o + 2]) * 0.25;
      }
    }
  }
  // The solve may stop the body, never throw it. Links and joint limits are internal (they can't move
  // the centre of mass) and the ground is inelastic with friction (it can stop a fall or a slide, not
  // reverse or speed it). But the limits move one point at a time (the knee, not the knee and the
  // trunk), so a limit that can't be met with the body on the ground (a hip folded past its cap as the
  // body lands) pushed a leg into the ground every iteration, the ground pushed back, and as the
  // corrections turn into velocity the body jumped: up to 5 m into the air from a pistol shot on flat
  // ground, 10 m beside a step (tests/deathlaunch.test.ts), or shot off along the ground at 15 m/s.
  // Whatever the solve added to the centre of mass's speed (upwards, or along the ground) is taken back
  // off every point alike: the pose it reached stays, only the launch goes.
  comVel(p, q, v1);
  const lift = v1[1] - Math.max(v0[1], 0);
  const h0 = Math.hypot(v0[0], v0[2]), h1 = Math.hypot(v1[0], v1[2]);
  const kx = h1 > h0 ? v1[0] - v0[0] : 0, kz = h1 > h0 ? v1[2] - v0[2] : 0;
  if (lift > 0 || kx !== 0 || kz !== 0) {
    for (let i = 0; i < NRP; i++) {
      q[i * 3] += kx;
      if (lift > 0) q[i * 3 + 1] += lift;
      q[i * 3 + 2] += kz;
    }
  }
  for (let i = 0; i < NRP * 3; i++) motion += Math.abs(p[i] - q[i]);
  r.still = motion < 0.0035 ? r.still + RAG_DT : 0;
  if ((r.still > 0.5 && r.t > 0.8) || r.t > 12) {
    r.asleep = true;
    for (let i = 0; i < NRP * 3; i++) q[i] = p[i];
  }
}

const v0 = new Float64Array(3);
const v1 = new Float64Array(3);
/** The centre of mass's displacement over the last substep (its velocity x RAG_DT). */
function comVel(p: Float64Array, q: Float64Array, out: Float64Array): void {
  out[0] = out[1] = out[2] = 0;
  for (let i = 0; i < NRP; i++) {
    const m = MASS[i] / MASS_SUM;
    out[0] += m * (p[i * 3] - q[i * 3]);
    out[1] += m * (p[i * 3 + 1] - q[i * 3 + 1]);
    out[2] += m * (p[i * 3 + 2] - q[i * 3 + 2]);
  }
}

function dist(p: Float64Array, a: number, b: number, lo: number, hi: number, k: number): void {
  const oa = a * 3, ob = b * 3;
  const dx = p[ob] - p[oa], dy = p[ob + 1] - p[oa + 1], dz = p[ob + 2] - p[oa + 2];
  const d = len3(dx, dy, dz) || 1e-6;
  const want = d < lo ? lo : d > hi ? hi : d;
  if (want === d) return;
  const wa = 1 / MASS[a], wb = 1 / MASS[b];
  const s = ((d - want) / d / (wa + wb)) * k;
  p[oa] += dx * s * wa;
  p[oa + 1] += dy * s * wa;
  p[oa + 2] += dz * s * wa;
  p[ob] -= dx * s * wb;
  p[ob + 1] -= dy * s * wb;
  p[ob + 2] -= dz * s * wb;
}

const fw = new Float64Array(3);
const up = new Float64Array(3);
const LEGS = [[RP.hipL, RP.kneeL, RP.ankL], [RP.hipR, RP.kneeR, RP.ankR]] as const;
const ARMS = [[RP.shL, RP.elL, RP.wrL], [RP.shR, RP.elR, RP.wrR]] as const;
/** Body forward (from the hips and the spine): left x up. */
function torsoForward(p: Float64Array, l: number, r: number, lo: number, hi: number, out: Float64Array): void {
  const lx = p[l * 3] - p[r * 3], ly = p[l * 3 + 1] - p[r * 3 + 1], lz = p[l * 3 + 2] - p[r * 3 + 2];
  const ux = p[hi * 3] - p[lo * 3], uy = p[hi * 3 + 1] - p[lo * 3 + 1], uz = p[hi * 3 + 2] - p[lo * 3 + 2];
  // forward = left x up
  out[0] = ly * uz - lz * uy;
  out[1] = lz * ux - lx * uz;
  out[2] = lx * uy - ly * ux;
  const n = len3(out[0], out[1], out[2]) || 1;
  out[0] /= n;
  out[1] /= n;
  out[2] /= n;
}

/**
 * Knees bend forward only, elbows backwards only, neither folds flat; the hips don't flex the thigh
 * up to the chest (less still once the body is down: a limp leg never draws itself up); the head stays
 * on the neck.
 */
function limits(p: Float64Array, down: boolean): void {
  torsoForward(p, RP.hipL, RP.hipR, RP.pelvis, RP.chest, fw);
  const ux = p[RP.chest * 3] - p[0], uy = p[RP.chest * 3 + 1] - p[1], uz = p[RP.chest * 3 + 2] - p[2];
  const ul = len3(ux, uy, uz) || 1;
  up[0] = ux / ul;
  up[1] = uy / ul;
  up[2] = uz / ul;
  const maxUp = down ? 0.05 : 0.45;
  for (const [h, k, a] of LEGS) {
    {
      // hip flexion: the thigh's rise along the trunk axis is capped
      const o = k * 3, oh = h * 3;
      const tx = p[o] - p[oh], ty = p[o + 1] - p[oh + 1], tz = p[o + 2] - p[oh + 2];
      const tl = len3(tx, ty, tz) || 1;
      const along = (tx * up[0] + ty * up[1] + tz * up[2]) / tl;
      if (along > maxUp) {
        const c = (along - maxUp) * tl * 0.5;
        p[o] -= up[0] * c;
        p[o + 1] -= up[1] * c;
        p[o + 2] -= up[2] * c;
      }
    }
    hinge(p, h, k, a, fw, 1);
    // folded no tighter than ~150 degrees, not hyper-extended
    const thigh = len(p, h, k), shin = len(p, k, a);
    dist(p, h, a, Math.abs(thigh - shin) + 0.22, thigh + shin, 0.8);
    // hips: the thigh can't swing far behind the body
    const o = k * 3, oh = h * 3;
    const back = (p[o] - p[oh]) * fw[0] + (p[o + 1] - p[oh + 1]) * fw[1] + (p[o + 2] - p[oh + 2]) * fw[2];
    if (back < -0.35 * thigh) {
      const c = (-0.35 * thigh - back) * 0.5;
      p[o] += fw[0] * c;
      p[o + 1] += fw[1] * c;
      p[o + 2] += fw[2] * c;
    }
  }
  torsoForward(p, RP.shL, RP.shR, RP.chest, RP.neck, fw);
  for (const [s, e, w] of ARMS) {
    hinge(p, s, e, w, fw, -1);
    const up = len(p, s, e), fo = len(p, e, w);
    dist(p, s, w, Math.abs(up - fo) + 0.1, up + fo, 0.8);
  }
  // the head can't drop behind / through the chest: keep it on the neck's side of the shoulders
  const n = RP.neck * 3, h = RP.head * 3, c = RP.chest * 3;
  const nx2 = p[n] - p[c], ny2 = p[n + 1] - p[c + 1], nz2 = p[n + 2] - p[c + 2];
  const nl2 = len3(nx2, ny2, nz2) || 1;
  const hx = p[h] - p[n], hy = p[h + 1] - p[n + 1], hz = p[h + 2] - p[n + 2];
  const along = (hx * nx2 + hy * ny2 + hz * nz2) / nl2;
  const hl = len3(hx, hy, hz) || 1;
  if (along < 0.35 * hl) {
    const k = ((0.35 * hl - along) / nl2) * 0.5;
    p[h] += nx2 * k;
    p[h + 1] += ny2 * k;
    p[h + 2] += nz2 * k;
  }
}

function len(p: Float64Array, a: number, b: number): number {
  return len3(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
}

/** Keep the middle joint on one side (dir = +1: in front of the root-end line, -1: behind). */
function hinge(p: Float64Array, a: number, m: number, b: number, f: Float64Array, dir: number): void {
  const oa = a * 3, om = m * 3, ob = b * 3;
  const lx = p[ob] - p[oa], ly = p[ob + 1] - p[oa + 1], lz = p[ob + 2] - p[oa + 2];
  const l2 = lx * lx + ly * ly + lz * lz || 1e-6;
  const mx = p[om] - p[oa], my = p[om + 1] - p[oa + 1], mz = p[om + 2] - p[oa + 2];
  const t = (mx * lx + my * ly + mz * lz) / l2;
  const ox = mx - lx * t, oy = my - ly * t, oz = mz - lz * t;
  const side = (ox * f[0] + oy * f[1] + oz * f[2]) * dir;
  if (side < 0.005) {
    const c = (0.005 - side) * dir * 0.5;
    p[om] += f[0] * c;
    p[om + 1] += f[1] * c;
    p[om + 2] += f[2] * c;
  }
}

/** Lowest point clearance against the ground (for tests): min over points of y - ground - radius. */
export function clearance(r: Ragdoll, ground: RagGround): number {
  let m = Infinity;
  for (let i = 0; i < NRP; i++) m = Math.min(m, r.p[i * 3 + 1] - ground(r.p[i * 3], r.p[i * 3 + 2], r.p[i * 3 + 1]) - RAD[i]);
  return m;
}
