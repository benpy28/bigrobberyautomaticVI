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

/** Constraints: [a, b, stiffness]. Rest lengths come from the starting pose. */
const LINKS: [number, number, number][] = [
  // torso: braced, a little give between pelvis and chest
  [RP.pelvis, RP.chest, 1], [RP.chest, RP.neck, 1], [RP.neck, RP.head, 1],
  [RP.pelvis, RP.hipL, 1], [RP.pelvis, RP.hipR, 1], [RP.hipL, RP.hipR, 1],
  [RP.chest, RP.shL, 1], [RP.chest, RP.shR, 1], [RP.shL, RP.shR, 1], [RP.neck, RP.shL, 1], [RP.neck, RP.shR, 1],
  [RP.hipL, RP.chest, 0.6], [RP.hipR, RP.chest, 0.6], [RP.pelvis, RP.shL, 0.35], [RP.pelvis, RP.shR, 0.35],
  [RP.hipL, RP.shR, 0.2], [RP.hipR, RP.shL, 0.2], [RP.pelvis, RP.neck, 0.5],
  [RP.head, RP.shL, 0.25], [RP.head, RP.shR, 0.25], [RP.chest, RP.head, 0.5],
  // limbs
  [RP.shL, RP.elL, 1], [RP.elL, RP.wrL, 1], [RP.shR, RP.elR, 1], [RP.elR, RP.wrR, 1],
  [RP.hipL, RP.kneeL, 1], [RP.kneeL, RP.ankL, 1], [RP.ankL, RP.toeL, 1], [RP.kneeL, RP.toeL, 0.5],
  [RP.hipR, RP.kneeR, 1], [RP.kneeR, RP.ankR, 1], [RP.ankR, RP.toeR, 1], [RP.kneeR, RP.toeR, 0.5],
];

export interface Ragdoll {
  p: Float64Array;
  q: Float64Array; // previous positions (Verlet)
  rest: Float64Array;
  asleep: boolean;
  still: number;
  t: number;
  acc: number;
}

export type RagGround = (x: number, z: number, y: number) => number;

export const RAG_DT = 1 / 120;

/** Start a ragdoll from joint positions now (`pos`) and a moment ago (`prev`, `dtPrev` seconds before). */
export function startRagdoll(pos: ArrayLike<number>, prev: ArrayLike<number>, dtPrev: number): Ragdoll {
  const p = new Float64Array(NRP * 3);
  const q = new Float64Array(NRP * 3);
  const k = RAG_DT / Math.max(dtPrev, 1e-3);
  for (let i = 0; i < NRP * 3; i++) {
    p[i] = pos[i];
    // velocity carried over, clamped (a teleport is not momentum)
    let v = (pos[i] - prev[i]) * k;
    v = Math.max(-0.12, Math.min(0.12, v));
    q[i] = pos[i] - v;
  }
  const rest = new Float64Array(LINKS.length);
  for (let i = 0; i < LINKS.length; i++) {
    const [a, b] = LINKS[i];
    rest[i] = Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
  }
  return { p, q, rest, asleep: false, still: 0, t: 0, acc: 0 };
}

/** Add a velocity (m/s) to one point. */
export function pushPoint(r: Ragdoll, i: number, vx: number, vy: number, vz: number): void {
  r.q[i * 3] -= vx * RAG_DT;
  r.q[i * 3 + 1] -= vy * RAG_DT;
  r.q[i * 3 + 2] -= vz * RAG_DT;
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
}

/** The collapse: legs give way (knees forward and down), the hit part is shoved. */
export function collapse(r: Ragdoll, fx: number, fz: number, hitX: number, hitZ: number, part: string, power: number, seed: number): void {
  // knees buckle forward
  // knees buckle forward (less when shoved backwards: the body topples more than it sits)
  const back = Math.max(0, -(fx * hitX + fz * hitZ));
  const kb = 0.8 * (1 - back * 0.6);
  pushPoint(r, RP.kneeL, fx * kb, -0.4, fz * kb);
  pushPoint(r, RP.kneeR, fx * kb * 0.8, -0.35, fz * kb * 0.8);
  pushPoint(r, RP.pelvis, -fx * 0.2 * back, -0.25, -fz * 0.2 * back);
  const j = (seed - 0.5) * 0.6;
  const s = power;
  if (part === 'head') {
    pushPoint(r, RP.head, hitX * 3.2 * s, 0.4 * s, hitZ * 3.2 * s);
    pushPoint(r, RP.neck, hitX * 1.4 * s, 0, hitZ * 1.4 * s);
  } else if (part === 'leg') {
    const kn = seed < 0.5 ? RP.kneeL : RP.kneeR;
    pushPoint(r, kn, hitX * 1.8 * s, -0.8, hitZ * 1.8 * s);
    pushPoint(r, kn + 1, hitX * 1.4 * s, 0, hitZ * 1.4 * s);
  } else if (part === 'arm') {
    const sh = seed < 0.5 ? RP.shL : RP.shR;
    pushPoint(r, sh, hitX * 2.2 * s, 0, hitZ * 2.2 * s);
    pushPoint(r, sh + 1, hitX * 2 * s, 0.4, hitZ * 2 * s);
  } else if (part === 'car') {
    // run down: legs taken out, the body thrown up and over
    for (let i = 0; i < NRP; i++) pushPoint(r, i, hitX * s * (i >= RP.hipL ? 1.2 : 0.8), s * (i >= RP.hipL ? 0.9 : 0.4), hitZ * s * (i >= RP.hipL ? 1.2 : 0.8));
  } else {
    pushPoint(r, RP.chest, hitX * 2.4 * s, 0, hitZ * 2.4 * s);
    pushPoint(r, RP.neck, hitX * 2.6 * s, 0, hitZ * 2.6 * s);
    pushPoint(r, RP.shL, hitX * (1.6 + j) * s, 0, hitZ * (1.6 + j) * s);
    pushPoint(r, RP.shR, hitX * (1.6 - j) * s, 0, hitZ * (1.6 - j) * s);
  }
}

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
    gY[i] = ground(p[o], p[o + 2], q[o + 1] + 0.5) + RAD[i];
  }
  for (let it = 0; it < 8; it++) {
    for (let c = 0; c < LINKS.length; c++) {
      const [a, b, k] = LINKS[c];
      dist(p, a, b, r.rest[c], r.rest[c], k);
    }
    limits(p);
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
  for (let i = 0; i < NRP * 3; i++) motion += Math.abs(p[i] - q[i]);
  r.still = motion < 0.0035 ? r.still + RAG_DT : 0;
  if ((r.still > 0.5 && r.t > 0.8) || r.t > 12) {
    r.asleep = true;
    for (let i = 0; i < NRP * 3; i++) q[i] = p[i];
  }
}

function dist(p: Float64Array, a: number, b: number, lo: number, hi: number, k: number): void {
  const oa = a * 3, ob = b * 3;
  const dx = p[ob] - p[oa], dy = p[ob + 1] - p[oa + 1], dz = p[ob + 2] - p[oa + 2];
  const d = Math.hypot(dx, dy, dz) || 1e-6;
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
  const n = Math.hypot(out[0], out[1], out[2]) || 1;
  out[0] /= n;
  out[1] /= n;
  out[2] /= n;
}

/** Knees bend forward only, elbows backwards only, neither folds flat; the head stays on the neck. */
function limits(p: Float64Array): void {
  torsoForward(p, RP.hipL, RP.hipR, RP.pelvis, RP.chest, fw);
  for (const [h, k, a] of LEGS) {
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
  const ux = p[n] - p[c], uy = p[n + 1] - p[c + 1], uz = p[n + 2] - p[c + 2];
  const ul = Math.hypot(ux, uy, uz) || 1;
  const hx = p[h] - p[n], hy = p[h + 1] - p[n + 1], hz = p[h + 2] - p[n + 2];
  const along = (hx * ux + hy * uy + hz * uz) / ul;
  const hl = Math.hypot(hx, hy, hz) || 1;
  if (along < 0.35 * hl) {
    const k = ((0.35 * hl - along) / ul) * 0.5;
    p[h] += ux * k;
    p[h + 1] += uy * k;
    p[h + 2] += uz * k;
  }
}

function len(p: Float64Array, a: number, b: number): number {
  return Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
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
