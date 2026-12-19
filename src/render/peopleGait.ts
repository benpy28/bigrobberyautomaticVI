/**
 * Ultra people: a biomechanical gait with planted feet (pure maths: no Three.js, no DOM; render-only state).
 *
 * The feet live in the WORLD. A foot on the ground is locked where it landed (heel strike, flat, then
 * the heel peels off and it rolls over the ball, the contact point never moving); a foot in the air
 * swings from where it lifted to where it will land, predicted from the body's measured velocity.
 * The renderer then solves each leg with two-bone IK to the ankle target, so nothing slides at any
 * speed. The pelvis height falls out of the legs: as high as the stance legs reach (with the knee
 * flexion real people show: a little in walking's loading response, a lot at mid-stance in running),
 * so walking vaults over a stiff leg (highest at mid-stance, lowest in double support) and running
 * compresses a spring (lowest at mid-stance, highest in the flight phase).
 *
 * Timing is human: stride length follows Alexander's relative-stride law (stride / leg = 2.5 Fr^0.3,
 * Fr = v^2 / g L), which gives 95-120 steps/min walking, 155-175 jogging and running, ~230 sprinting;
 * the duty factor (share of the cycle a foot is down) falls from ~0.62 walking to ~0.24 sprinting, so
 * a flight phase only appears once running.
 *
 * Standing still, the feet stay put and the body turns over them; once a foot is twisted or left too
 * far from where it belongs it takes a step (turning on the spot, the settling steps after a stop,
 * shuffles). Starting off, the foot that's furthest from where it wants to be lifts first.
 */

/** sqrt(a² + b²) (Math.hypot is slow and boxes its arguments). */
function len2(a: number, b: number): number {
  return Math.sqrt(a * a + b * b);
}

export const GRAV = 9.81;

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth01 = (x: number) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};
export function wrapAngle(a: number): number {
  a %= Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}
/** Polynomial smooth minimum (never above the true minimum). */
export function smin(a: number, b: number, k: number): number {
  if (!isFinite(a) || !isFinite(b)) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
/** Circular gaussian bump on a 0..1 phase. */
export function bump(ph: number, c: number, s: number): number {
  let d = ph - c;
  d -= Math.round(d);
  return Math.exp(-(d * d) / (2 * s * s));
}

// ---------------------------------------------------------------- human timing

export function froude(v: number, L: number): number {
  return (v * v) / (GRAV * L);
}
/** Stride (two steps), metres, at speed v for a hip height L (relative-stride law). */
export function strideLength(v: number, L: number, k = 1): number {
  return 2.5 * L * Math.pow(froude(Math.max(v, 0.05), L), 0.3) * k;
}
/** Steps per minute. */
export function cadence(v: number, L: number, k = 1): number {
  return v <= 0 ? 0 : (120 * v) / strideLength(v, L, k);
}
/** 0 walking .. 1 running (people switch at a Froude number of ~0.5, ~2.1 m/s for an adult). */
export function runAmount(v: number, L: number): number {
  return smooth01((froude(v, L) - 0.4) / 0.25);
}
/** Share of the gait cycle each foot is on the ground. */
export function dutyFactor(v: number, run: number): number {
  return lerp(clamp(0.66 - 0.03 * v, 0.58, 0.66), clamp(0.46 - 0.028 * v, 0.2, 0.4), run);
}
/** Hip-to-ankle distance for a leg with this knee flexion. */
export function legReach(a: number, b: number, knee: number): number {
  return Math.sqrt(a * a + b * b + 2 * a * b * Math.cos(knee));
}
/**
 * Knee flexion of the stance leg through stance (u 0..1): walking, near straight at heel strike, ~15
 * degrees in loading response, near straight again by mid-stance; running, ~12 at touch-down, ~40 at
 * mid-stance (the leg works as a spring).
 */
export function stanceKnee(u: number, run: number, v: number): number {
  const walk = 0.05 + 0.22 * Math.exp(-((u - 0.18) ** 2) / (2 * 0.08 * 0.08)) * clamp(v / 1.4, 0.4, 1.2);
  const runK = 0.2 + 0.52 * Math.sin(Math.PI * clamp(u, 0, 1)) * clamp(v / 4, 0.7, 1.2);
  return lerp(walk, runK, run);
}

/**
 * Running swing: how high the foot rises (share of leg length) at speed v. The heel recovery grows
 * with speed: a jog folds the knee to ~90-100 degrees (ankle about a quarter of the leg up), only a
 * sprint draws the heel up towards the seat. (A flat 0.2 + 0.075 v gave a jog at 3-4 m/s, the
 * player's normal pace, a sprinter's heel kick: knee folded to ~130 degrees with the shin level
 * behind while the thigh was still back, which read as a crouched lunge.)
 */
export function runSwingLift(v: number): number {
  return Math.min(0.72, 0.1 + 0.012 * v * v);
}
/**
 * Lift profile through a running swing (u 0..1 -> 0..1): the heel peaks as the foot comes under the
 * hip, near mid-swing for a jog and a little earlier for a sprint (the heel snaps up sooner), never
 * right after toe-off while the leg still trails behind; it eases back to the ground for the landing.
 * Walking (run 0) peaks at mid-swing.
 */
export function swingHeight(u: number, run: number, v: number): number {
  const peak = lerp(0.5, lerp(0.47, 0.38, clamp((v - 4) / 3.5, 0, 1)), run);
  // u^a = 0.5 at u = peak
  const a = Math.log(0.5) / Math.log(peak);
  return Math.pow(Math.sin(Math.PI * Math.pow(clamp(u, 0, 1), a)), 0.8);
}

/** Foot pitch through stance (+ = heel up, rolling over the ball; - = toes up on the heel). */
export function stancePitch(u: number, p0: number, p1: number): number {
  return u < 0.12 ? lerp(p0, 0, smooth01(u / 0.12)) : u > 0.55 ? p1 * smooth01((u - 0.55) / 0.45) : 0;
}
/** Foot pitch through swing: off the toes, dorsiflexed to clear the ground, toes up for heel strike. */
export function swingPitch(u: number, p0: number, p1: number): number {
  if (u < 0.3) return lerp(p1, -0.12, smooth01(u / 0.3));
  return lerp(-0.12, p0, smooth01((u - 0.3) / 0.7));
}

// ---------------------------------------------------------------- body and state

export interface GaitBody {
  /** Thigh and shin (m). */
  thigh: number;
  shin: number;
  /** Ankle joint above the sole (m), hip joints below the pelvis joint, half the hip width. */
  ankleH: number;
  hipDrop: number;
  hipHalfW: number;
  /** Heel and ball of the foot relative to the ankle (m; y down negative, z forward). */
  heelY: number;
  heelZ: number;
  ballY: number;
  ballZ: number;
  /** Half the stance width standing, toe-out (rad), stride scale (style, age), hip sway style. */
  stanceW: number;
  toeOut: number;
  strideK: number;
  sway: number;
  /** Feet staggered when standing (m, + = left foot forward). */
  stagger: number;
}

export interface Foot {
  planted: boolean;
  /** Sole point under the ankle (foot flat): the lock while planted, else where it is now. */
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** Ground slope under the foot (pitch about its own lateral axis, roll about its length). */
  slopeP: number;
  slopeR: number;
  /** Swing: where it lifted and where it's going. */
  sx: number;
  sy: number;
  sz: number;
  syaw: number;
  sP: number;
  sR: number;
  tx: number;
  ty: number;
  tz: number;
  tyaw: number;
  /** Swing progress 0..1 and duration (standing steps); swing height. */
  u: number;
  dur: number;
  lift: number;
  /** A standing step (not part of the cycle). */
  step: boolean;
  /** Seconds since it landed. */
  since: number;
}

export interface GaitState {
  init: boolean;
  /** Displayed heading (eases to the sim's), turn rate. */
  h: number;
  hv: number;
  yawRate: number;
  /** Last root and the measured (filtered) velocity, forward acceleration. */
  px: number;
  pz: number;
  vx: number;
  vz: number;
  fwdV: number;
  acc: number;
  /** Gait phase (left heel strike at 0), cycling amount 0..1, running amount. */
  ph: number;
  cyc: boolean;
  amt: number;
  run: number;
  /** Pelvis joint height (world) and the flight phase bookkeeping. */
  hy: number;
  flight: boolean;
  fh0: number;
  ft: number;
  fT: number;
  /** Idle weight shift: current, target, time to the next shift. */
  ws: number;
  wsv: number;
  wsT: number;
  wsTimer: number;
  feet: [Foot, Foot];
  /** Per-person random stream (deterministic). */
  rng: number;
}

export interface GaitInput {
  x: number;
  y: number;
  z: number;
  heading: number;
  dt: number;
  /** 0 standing .. 1 crouched low (cowering). */
  crouch: number;
  /** 0..0.6: a hurt leg (antalgic gait); limpSide +1 left / -1 right. */
  limp: number;
  limpSide: number;
  /** The player: heading and gait follow input at once. */
  quick: boolean;
  /** Heading spring rate override (0: default). */
  turnRate?: number;
}

export type Ground = (x: number, z: number, y: number) => number;

export interface GaitOut {
  /** Pelvis joint height (world), lateral sway (m, + left), pelvis roll / yaw (rad). */
  pelvisY: number;
  sway: number;
  roll: number;
  yaw: number;
  /** Ankle targets (world xyz per foot: left, right). */
  ankle: Float64Array;
  /** Foot orientation per foot: yaw (world), pitch and roll (ground slope included). */
  footYaw: Float64Array;
  footPitch: Float64Array;
  footRoll: Float64Array;
  /** Toe bend per foot (keeps the toes flat while the heel is up). */
  toe: Float64Array;
  /** Foot on the ground (0..1) per foot. */
  stance: Float64Array;
  ph: number;
  amt: number;
  run: number;
  speed: number;
  fwd: number;
  side: number;
  acc: number;
  yawRate: number;
  heading: number;
  /** Idle weight shift (-1 right .. 1 left). */
  ws: number;
  duty: number;
}

export function newGaitOut(): GaitOut {
  return {
    pelvisY: 0, sway: 0, roll: 0, yaw: 0,
    ankle: new Float64Array(6), footYaw: new Float64Array(2), footPitch: new Float64Array(2), footRoll: new Float64Array(2),
    toe: new Float64Array(2), stance: new Float64Array(2),
    ph: 0, amt: 0, run: 0, speed: 0, fwd: 0, side: 0, acc: 0, yawRate: 0, heading: 0, ws: 0, duty: 0.6,
  };
}

function newFoot(): Foot {
  return {
    planted: true, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, slopeP: 0, slopeR: 0,
    sx: 0, sy: 0, sz: 0, syaw: 0, sP: 0, sR: 0, tx: 0, ty: 0, tz: 0, tyaw: 0,
    u: 0, dur: 0.3, lift: 0.05, step: false, since: 1,
  };
}

export function newGait(seed: number): GaitState {
  return {
    init: false, h: 0, hv: 0, yawRate: 0, px: 0, pz: 0, vx: 0, vz: 0, fwdV: 0, acc: 0,
    ph: seed % 1, cyc: false, amt: 0, run: 0, hy: 0, flight: false, fh0: 0, ft: 0, fT: 0.1,
    ws: 0, wsv: 0, wsT: 0, wsTimer: 2 + (seed * 7.3) % 4,
    feet: [newFoot(), newFoot()],
    rng: (Math.floor(seed * 1e6) ^ 0x9e3779b9) >>> 0 || 1,
  };
}

function rand(g: GaitState): number {
  let x = g.rng;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  g.rng = x >>> 0;
  return g.rng / 4294967296;
}

/** Where the ankle sits relative to the flat-foot ankle when the foot pivots on heel (p<0) or ball (p>0). */
export function pivotZ(p: number, bd: GaitBody): number {
  const y = p < 0 ? bd.heelY : bd.ballY, z = p < 0 ? bd.heelZ : bd.ballZ;
  return z - (y * Math.sin(p) + z * Math.cos(p));
}
export function pivotY(p: number, bd: GaitBody): number {
  const y = p < 0 ? bd.heelY : bd.ballY, z = p < 0 ? bd.heelZ : bd.ballZ;
  return y - (y * Math.cos(p) - z * Math.sin(p));
}

function slopeAt(f: Foot, ground: Ground, out: number[]): void {
  const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
  const y = f.y + 0.3;
  const a = ground(f.x + fx * 0.1, f.z + fz * 0.1, y), b = ground(f.x - fx * 0.1, f.z - fz * 0.1, y);
  const l = ground(f.x + fz * 0.07, f.z - fx * 0.07, y), r = ground(f.x - fz * 0.07, f.z + fx * 0.07, y);
  out[0] = clamp(-Math.atan2(a - b, 0.2), -0.35, 0.35);
  out[1] = clamp(Math.atan2(l - r, 0.14), -0.3, 0.3);
}
const slopeTmp = [0, 0];

/** Reset: both feet planted at their standing places under the body. */
export function resetGait(g: GaitState, bd: GaitBody, x: number, y: number, z: number, heading: number, ground: Ground): void {
  g.init = true;
  g.h = heading;
  g.hv = 0;
  g.yawRate = 0;
  g.px = x;
  g.pz = z;
  g.vx = g.vz = g.fwdV = g.acc = 0;
  g.cyc = false;
  g.amt = 0;
  g.run = 0;
  g.flight = false;
  // standing people already lean on one leg (nobody stands square, weight on both, like a mannequin)
  if (Math.abs(g.wsT) < 0.3) {
    g.wsT = (rand(g) < 0.5 ? 1 : -1) * (0.6 + 0.4 * rand(g));
    g.ws = g.wsT;
    g.wsv = 0;
  }
  for (let k = 0; k < 2; k++) {
    const f = g.feet[k];
    const s = k === 0 ? 1 : -1;
    restOf(g, bd, s, x, z, heading, rest);
    f.planted = true;
    f.step = false;
    f.x = rest[0];
    f.z = rest[1];
    f.yaw = rest[2];
    f.y = ground(f.x, f.z, y);
    f.pitch = 0;
    slopeAt(f, ground, slopeTmp);
    f.slopeP = slopeTmp[0];
    f.slopeR = slopeTmp[1];
    f.since = 1;
  }
  g.hy = y + bd.ankleH + bd.hipDrop + legReach(bd.thigh, bd.shin, 0.06);
}

const rest = [0, 0, 0];
/** A foot's standing place: under its hip, a little out, toes out, one foot a touch forward. */
function restOf(g: GaitState, bd: GaitBody, s: number, x: number, z: number, h: number, out: number[]): void {
  const fx = Math.sin(h), fz = Math.cos(h);
  // left = (cos h, -sin h)
  const lx = fz, lz = -fx;
  // the unweighted foot drifts out a little, a little forward, toes turned out
  const free = Math.max(0, -g.ws * s);
  const w = bd.stanceW + g.ws * s * -0.015 + free * 0.012;
  const st = bd.stagger * s * 0.5 + free * 0.06;
  out[0] = x + lx * s * w + fx * st;
  out[1] = z + lz * s * w + fz * st;
  out[2] = h + s * (bd.toeOut + free * 0.14);
}

/**
 * Advance one person's gait and write the targets for the legs and pelvis.
 */
export function stepGait(g: GaitState, bd: GaitBody, inp: GaitInput, ground: Ground, out: GaitOut): void {
  const dt = Math.max(1e-4, inp.dt);
  const L = bd.thigh + bd.shin;
  if (!g.init || len2(inp.x - g.px, inp.z - g.pz) > 3) resetGait(g, bd, inp.x, inp.y, inp.z, inp.heading, ground);
  // ---- heading: a critically damped spring towards the sim's (the player's follows at once)
  const prevH = g.h;
  if (inp.quick) {
    g.h = inp.heading;
    g.hv = 0;
  } else {
    const w = inp.turnRate || 11;
    const err = wrapAngle(inp.heading - g.h);
    if (Math.abs(err) > 2.6) {
      // a sim snap of more than ~150 degrees: turn quickly the short way
      g.hv = 0;
    }
    g.hv += (w * w * err - 2 * w * g.hv) * dt;
    g.h = wrapAngle(g.h + g.hv * dt);
  }
  const yr = wrapAngle(g.h - prevH) / dt;
  g.yawRate += (yr - g.yawRate) * (1 - Math.exp(-dt / 0.12));
  // ---- measured velocity (the root really moves this way; feet are matched to it)
  const mvx = (inp.x - g.px) / dt, mvz = (inp.z - g.pz) / dt;
  g.px = inp.x;
  g.pz = inp.z;
  const kv = 1 - Math.exp(-dt / (inp.quick ? 0.04 : 0.09));
  g.vx += (mvx - g.vx) * kv;
  g.vz += (mvz - g.vz) * kv;
  const fx = Math.sin(g.h), fz = Math.cos(g.h);
  const lx = fz, lz = -fx;
  let sp = len2(g.vx, g.vz);
  if (sp < 0.02) sp = 0;
  const fwdV = g.vx * fx + g.vz * fz;
  const sideV = g.vx * lx + g.vz * lz;
  g.acc += ((fwdV - g.fwdV) / dt - g.acc) * (1 - Math.exp(-dt / 0.2));
  g.fwdV = fwdV;
  const dirX = sp > 0.01 ? g.vx / sp : fx, dirZ = sp > 0.01 ? g.vz / sp : fz;
  const fwdK = sp > 0.05 ? clamp((fwdV / sp - 0.2) / 0.6, 0, 1) : 1;
  // ---- cycle on / off (hysteresis)
  const crouch = inp.crouch;
  const wasCyc = g.cyc;
  if (!g.cyc && sp > (crouch > 0.5 ? 0.6 : 0.32)) g.cyc = true;
  else if (g.cyc && sp < 0.18) g.cyc = false;
  const run = runAmount(sp, L) * (1 - crouch);
  g.run += (run - g.run) * (1 - Math.exp(-dt / 0.15));
  const R = g.run;
  const D = dutyFactor(sp, R);
  const stride = strideLength(Math.max(sp, 0.25), L, bd.strideK * (1 - inp.limp * 0.35));
  let f = sp / stride; // cycles per second
  // antalgic gait: hurry off the hurt leg (its stance is short), dwell on the good one
  if (inp.limp > 0 && g.cyc) {
    const k = inp.limpSide > 0 ? 0 : 1;
    const ppH = (g.ph + k * 0.5) % 1;
    f *= ppH < D ? 1 + inp.limp * 0.9 : 1 - inp.limp * 0.45;
  }
  g.amt += ((g.cyc ? 1 : 0) - g.amt) * (1 - Math.exp(-dt / (inp.quick ? 0.08 : 0.18)));
  // ---- start: the foot furthest from its place lifts first
  if (g.cyc && !wasCyc) {
    let lead = 0, best = -1;
    for (let k = 0; k < 2; k++) {
      const ft = g.feet[k];
      const s = k === 0 ? 1 : -1;
      if (!ft.planted) {
        lead = k;
        best = 99;
        break;
      }
      // behind the direction of travel and to the side: lift it
      const e = -((ft.x - inp.x) * dirX + (ft.z - inp.z) * dirZ) + 0.02 * s * (sideV > 0 ? -1 : 1);
      if (e > best) {
        best = e;
        lead = k;
      }
    }
    const fl = g.feet[lead];
    const u0 = fl.planted ? 0 : fl.u;
    g.ph = (((D + u0 * (1 - D) - lead * 0.5) % 1) + 1) % 1;
    for (let k = 0; k < 2; k++) {
      const ft = g.feet[k];
      if (k !== lead && !ft.planted) land(ft, ground, inp.y);
      if (k === lead && ft.planted) liftOff(ft);
      ft.step = false;
    }
  }
  const ph0 = g.ph;
  if (g.cyc) g.ph = (g.ph + f * dt) % 1;
  // ---- idle weight shift (contrapposto): every few seconds, onto the other foot
  if (!g.cyc) {
    g.wsTimer -= dt;
    if (g.wsTimer <= 0) {
      const r = rand(g);
      g.wsT = g.wsT > 0.3 ? (r < 0.12 ? 0 : -1) : g.wsT < -0.3 ? (r < 0.12 ? 0 : 1) : r < 0.5 ? 1 : -1;
      g.wsT *= 0.75 + 0.25 * rand(g);
      g.wsTimer = 3 + rand(g) * 6;
    }
  } else g.wsT = 0;
  // a hurt leg: standing, the weight stays on the good one
  if (inp.limp > 0 && !g.cyc) g.wsT = -inp.limpSide * Math.min(1, 0.5 + inp.limp);
  {
    const w = 3.2;
    g.wsv += (w * w * (g.wsT - g.ws) - 2 * w * g.wsv) * dt;
    g.ws += g.wsv * dt;
  }
  // ---- pelvis rotation and sway (cyclic), weight shift (idle)
  const A = g.amt * (1 - crouch);
  const sw = bd.sway;
  const yaw = -0.075 * Math.cos(2 * Math.PI * g.ph) * A * clamp(sp / 1.4, 0.5, 1.3) * (1 - R * 0.35) * fwdK;
  // (standing: the hip over the weighted leg rises and the pelvis slides over it, so the free knee bends)
  let roll = 0.065 * sw * Math.cos(2 * Math.PI * (g.ph - D * 0.3)) * A * (1 - R * 0.4) + g.ws * 0.07 * (1 - A);
  let sway = 0.024 * sw * Math.cos(2 * Math.PI * (g.ph - D * 0.5)) * A * lerp(1.2, 0.4, R) * clamp(1.6 - sp * 0.4, 0.5, 1.2) + g.ws * 0.042 * (1 - A);
  if (inp.limp > 0 && g.cyc) {
    // the trunk and pelvis lurch over the hurt leg while it's loaded
    const k = inp.limpSide > 0 ? 0 : 1;
    const ppH = (g.ph + k * 0.5) % 1;
    const on = ppH < D ? Math.sin(Math.PI * (ppH / D)) : 0;
    sway += inp.limpSide * on * inp.limp * 0.05;
    roll -= inp.limpSide * on * inp.limp * 0.08;
  }
  // ---- feet
  const toeOut = bd.toeOut * (1 - R * 0.6);
  const p0 = -0.24 * (1 - R * 0.75) * fwdK * clamp(sp / 1.2, 0.3, 1);
  const p1 = lerp(0.8, 0.95, R) * fwdK * clamp(sp / 1.0, 0.25, 1);
  const sweep = D * stride;
  const pz0 = pivotZ(p0, bd), pz1 = pivotZ(p1, bd);
  let K = Math.max(0.05, (sweep - pz1 - pz0) * lerp(0.5, 0.36, R));
  const stepW = lerp(bd.stanceW * 0.55, 0.025, R);
  let anyStance = false;
  for (let k = 0; k < 2; k++) {
    const ft = g.feet[k];
    const s = k === 0 ? 1 : -1;
    ft.since += dt;
    if (g.cyc) {
      const pp = (g.ph + k * 0.5) % 1;
      const pp0 = (ph0 + k * 0.5) % 1;
      const inStance = pp < D;
      if (ft.planted && !inStance) liftOff(ft);
      else if (!ft.planted && (inStance && (pp < pp0 || pp0 >= D))) {
        // touch-down (phase wrapped past 0)
        ft.u = 1;
        land(ft, ground, inp.y);
      }
      if (ft.planted) {
        ft.pitch = stancePitch(pp / D, p0, p1);
        anyStance = true;
      } else {
        const u = clamp((pp - D) / (1 - D), 0, 1);
        ft.u = u;
        // where it will land: the body's position at touch-down, K ahead, a little to its side
        const tt = (1 - pp) / Math.max(f, 0.05);
        const hp = g.h + g.yawRate * tt * 0.7;
        const bx = inp.x + g.vx * tt, bz = inp.z + g.vz * tt;
        const plx = Math.cos(hp), plz = -Math.sin(hp);
        ft.tx = bx + dirX * K + plx * s * stepW;
        ft.tz = bz + dirZ * K + plz * s * stepW;
        ft.tyaw = hp + s * toeOut;
        ft.ty = ground(ft.tx, ft.tz, inp.y);
        swingTo(ft, u, R, L, sp, swingPitch(u, p0, p1));
      }
    } else {
      // standing: finish a swing (towards its standing place), else stay put
      if (!ft.planted) {
        restOf(g, bd, s, inp.x, inp.z, g.h, rest);
        ft.tx = rest[0];
        ft.tz = rest[1];
        ft.tyaw = rest[2];
        ft.ty = ground(ft.tx, ft.tz, inp.y);
        if (!ft.step) {
          // a cycle step cut short: finish it quickly
          ft.step = true;
          ft.dur = Math.max(0.12, (1 - ft.u) * 0.3);
          ft.sx = ft.x;
          ft.sy = ft.y;
          ft.sz = ft.z;
          ft.syaw = ft.yaw;
          ft.sP = ft.pitch;
          ft.u = 0;
          ft.lift = Math.min(ft.lift, 0.05);
        }
        ft.u = Math.min(1, ft.u + dt / ft.dur);
        swingTo(ft, ft.u, 0, L, 0.5, lerp(ft.sP, 0, smooth01(ft.u * 1.5)));
        if (ft.u >= 1) land(ft, ground, inp.y);
      } else {
        ft.pitch *= Math.exp(-dt / 0.08);
        anyStance = true;
      }
    }
  }
  // standing steps: turn on the spot, settle after a stop, follow a drifting body
  if (!g.cyc) {
    let worst = -1, we = 0;
    let swinging = false;
    for (let k = 0; k < 2; k++) if (!g.feet[k].planted) swinging = true;
    for (let k = 0; k < 2; k++) {
      const ft = g.feet[k];
      if (!ft.planted || ft.since < 0.1) continue;
      const s = k === 0 ? 1 : -1;
      restOf(g, bd, s, inp.x, inp.z, g.h, rest);
      const ep = len2(ft.x - rest[0], ft.z - rest[1]);
      const ey = Math.abs(wrapAngle(ft.yaw - rest[2]));
      const e = Math.max(ep / 0.17, ey / 0.6) * (1 + (k === 0 ? 0.01 : 0));
      // a foot left far behind (the body was pushed, or slid) steps even if the other is moving
      if ((e > 1 && !swinging && e > we) || ep > 0.45) {
        worst = k;
        we = e;
      }
    }
    if (worst >= 0) {
      const ft = g.feet[worst];
      liftOff(ft);
      ft.step = true;
      ft.u = 0;
      ft.dur = inp.quick ? 0.2 : 0.28 + 0.06 * crouch;
      ft.lift = 0.045 * (1 - crouch * 0.5);
    }
  }
  // ---- pelvis height: as high as the stance legs reach (smoothly), capped by the posture
  const hx = Math.cos(yaw), hs = Math.sin(yaw);
  const crouchKnee = lerp(0.06, 2.05, crouch);
  const capY = inp.y + bd.ankleH + bd.hipDrop + legReach(bd.thigh, bd.shin, crouchKnee) - crouch * 0.04;
  let target = capY;
  let cons = Infinity;
  for (let k = 0; k < 2; k++) {
    const ft = g.feet[k];
    const s = k === 0 ? 1 : -1;
    // ankle target
    const fyx = Math.sin(ft.yaw), fyz = Math.cos(ft.yaw);
    const pzz = pivotZ(ft.pitch, bd), pyy = pivotY(ft.pitch, bd);
    const ax = ft.x + fyx * pzz, az = ft.z + fyz * pzz;
    const ay = ft.y + bd.ankleH + pyy;
    out.ankle[k * 3] = ax;
    out.ankle[k * 3 + 1] = ay;
    out.ankle[k * 3 + 2] = az;
    out.footYaw[k] = ft.yaw;
    out.footPitch[k] = ft.pitch + (ft.planted ? ft.slopeP : lerp(ft.sP, ft.slopeP, 0)) * (ft.planted ? 1 : 0);
    out.footRoll[k] = ft.planted ? ft.slopeR : 0;
    out.toe[k] = -Math.max(0, ft.pitch);
    out.stance[k] = ft.planted ? 1 : 0;
    if (!ft.planted) continue;
    // the hip over it
    const ox = s * bd.hipHalfW * hx, oz = -s * bd.hipHalfW * hs; // pelvis-local (left, fwd) after yaw
    const hipX = inp.x + lx * (ox + sway) + fx * oz;
    const hipZ = inp.z + lz * (ox + sway) + fz * oz;
    const d2 = (hipX - ax) ** 2 + (hipZ - az) ** 2;
    let knee = 0.05;
    if (g.cyc) {
      const pp = (g.ph + k * 0.5) % 1;
      knee = stanceKnee(clamp(pp / D, 0, 1), R, sp);
    } else knee = crouchKnee;
    const Le = legReach(bd.thigh, bd.shin, knee) * 0.999;
    const reach = ay + bd.hipDrop - s * roll * bd.hipHalfW + Math.sqrt(Math.max(0.0001, Le * Le - d2));
    cons = smin(cons, reach, 0.03);
  }
  if (anyStance) {
    target = smin(capY, cons, 0.02);
    g.flight = false;
  } else {
    // flight: a ballistic arc to where the landing leg will meet the ground
    if (!g.flight) {
      g.flight = true;
      g.fh0 = g.hy;
      g.ft = 0;
      let tt = 0.2;
      for (let k = 0; k < 2; k++) {
        const pp = (g.ph + k * 0.5) % 1;
        tt = Math.min(tt, (1 - pp) / Math.max(f, 0.05));
      }
      g.fT = Math.max(0.02, tt + dt);
    }
    g.ft += dt;
    const t = Math.min(g.ft, g.fT);
    // touch-down height: the landing leg nearly straight, K ahead
    const Ltd = legReach(bd.thigh, bd.shin, stanceKnee(0, R, sp));
    const hTd = inp.y + bd.ankleH + bd.hipDrop + Math.sqrt(Math.max(0.01, Ltd * Ltd - K * K)) - 0.004;
    target = Math.min(capY, lerp(g.fh0, hTd, t / g.fT) + 0.5 * GRAV * t * (g.fT - t));
  }
  // falling is instant (a leg never over-stretches); rising is rate limited (no pops)
  const maxUp = inp.quick ? 2.5 : 1.4;
  g.hy = Math.min(target, g.hy + maxUp * dt);
  // a planted foot the body has left behind is let go rather than dragging the pelvis to the ground
  if (g.hy < capY - 0.16 - crouch * 0.3) {
    for (let k = 0; k < 2; k++) {
      const ft = g.feet[k];
      if (ft.planted && !g.cyc) {
        liftOff(ft);
        ft.step = true;
        ft.u = 0;
        ft.dur = 0.22;
        ft.lift = 0.05;
      }
    }
    g.hy = Math.max(g.hy, capY - 0.2);
  }
  K = 0;
  out.pelvisY = g.hy;
  out.sway = sway;
  out.roll = roll;
  out.yaw = yaw;
  out.ph = g.ph;
  out.amt = g.amt;
  out.run = R;
  out.speed = sp;
  out.fwd = fwdV;
  out.side = sideV;
  out.acc = g.acc;
  out.yawRate = g.yawRate;
  out.heading = g.h;
  out.ws = g.ws;
  out.duty = D;
}

function liftOff(ft: Foot): void {
  ft.planted = false;
  ft.sx = ft.x;
  ft.sy = ft.y;
  ft.sz = ft.z;
  ft.syaw = ft.yaw;
  ft.sP = ft.pitch;
  ft.sR = ft.slopeR;
  ft.u = 0;
  ft.since = 0;
}

function land(ft: Foot, ground: Ground, y: number): void {
  ft.planted = true;
  ft.step = false;
  ft.x = ft.tx;
  ft.z = ft.tz;
  ft.yaw = ft.tyaw;
  ft.y = ground(ft.x, ft.z, y + 0.4);
  slopeAt(ft, ground, slopeTmp);
  ft.slopeP = slopeTmp[0];
  ft.slopeR = slopeTmp[1];
  ft.since = 0;
}

/** Swing a foot from its lift-off to its target: eased along the ground, lifted, pitched. */
function swingTo(ft: Foot, u: number, run: number, L: number, sp: number, pitch: number): void {
  // running: the heel comes up as the foot swings through under the hip (heel recovery, more the
  // faster: runSwingLift / swingHeight), then it reaches forward for the landing
  // (in the world the foot leaves at rest and whips through fast, then slows to land: it must not
  // trail far behind the hip while the body flies on)
  const s = run > 0 ? lerp(smooth01(u), 1 - (1 - u) * (1 - u), run * 0.35) : smooth01(u);
  ft.x = lerp(ft.sx, ft.tx, s);
  ft.z = lerp(ft.sz, ft.tz, s);
  const dy = wrapAngle(ft.tyaw - ft.syaw);
  ft.yaw = ft.syaw + dy * s;
  const lift = ft.step ? ft.lift : lerp(0.05 + 0.02 * Math.min(sp, 2), runSwingLift(sp), run) * L;
  ft.y = lerp(ft.sy, ft.ty, s) + lift * swingHeight(u, run, sp);
  ft.pitch = pitch;
}
