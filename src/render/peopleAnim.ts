/**
 * Ultra people: per-person animation state and the layers on top of the gait (render-only state).
 *
 * - Proportions: shoulder / hip width and limb, torso and neck lengths per person (joint offsets plus
 *   matching bone stretch, so the skin follows).
 * - Upper body over the gait (peopleGait.ts): pelvis rotation, counter-rotating thorax, arm swing
 *   opposite the legs with the elbows bending more the faster they go, forward lean growing with
 *   speed and acceleration, leaning into turns, the head leading a turn and staying level.
 * - Walk styles and posture (slouch, age stoop), breathing.
 * - Gaze: fixations and quick head saccades; the player, a drawn gun, gunshots, other people nearby.
 * - Pose changes are inertialized: the offset from where each bone was heading decays smoothly to
 *   the new pose (no snapshot freeze, no pop).
 * - Reactions: hit flinches by body part (from the sim's hit events, or a health drop), startles at
 *   gunfire, look-back while fleeing, talking gestures.
 */
import * as THREE from 'three';
import { hitGain } from './woundFx';
import { B, NBONES } from './peopleMesh';
import type { Look } from './peopleLook';
import { newGait, newGaitOut } from './peopleGait';
import type { GaitOut, GaitState } from './peopleGait';
import { impulse, inertialize, newFidget, newGaze, stepGaze } from './peopleMotion';
import type { FidgetState, Gaze } from './peopleMotion';
import type { Ragdoll } from './peopleRagdoll';
import { NRP } from './peopleRagdoll';

/** sqrt(a² + b²) (Math.hypot is slow and boxes its arguments). */
function len2(a: number, b: number): number {
  return Math.sqrt(a * a + b * b);
}

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function wrap(a: number): number {
  a %= Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}
const TAU = Math.PI * 2;

/** Bones the leg IK owns (never inertialized: the feet are exact). */
const LEG = new Uint8Array(NBONES);
for (const b of [B.hipL, B.kneeL, B.ankL, B.toeL, B.hipR, B.kneeR, B.ankR, B.toeR]) LEG[b] = 1;

export interface AnimState {
  key: string;
  /** Seconds in the current pose key. */
  t: number;
  has: boolean;
  seen: number;
  /** Last two frames' local rotations (for inertialization). */
  last: Float32Array;
  prev: Float32Array;
  /** Inertialization: per bone axis (xyz) and initial angle; elapsed and duration; pending start. */
  iAxis: Float32Array;
  iX0: Float32Array;
  it: number;
  idur: number;
  pending: boolean;
  gait: GaitState;
  go: GaitOut;
  gaze: Gaze;
  fidget: FidgetState;
  fidgetKind: number;
  crouch: number;
  /** Reactions: last hit (time, part, direction the round travelled), startle, speech, ejection. */
  hitT: number;
  hitPart: string;
  /** How hurt they were by that hit (0 fit .. 1 near death): bigger, longer flinches. */
  hitSev: number;
  hitX: number;
  hitZ: number;
  health: number;
  startleT: number;
  speechT: number;
  provoke: boolean;
  ejectT: number;
  lookBackT: number;
  lookBack: number;
  /** Joint positions (ragdoll points) for the last two frames, and when. */
  jp: Float64Array;
  jpPrev: Float64Array;
  jpT: number;
  jpPrevT: number;
  jpOk: boolean;
  rag: Ragdoll | null;
  /** A body first seen dead is settled off screen a little each frame: calls left (0: done). */
  settle: number;
  ragX: number;
  ragZ: number;
  ragY: number;
  /** Where the ragdoll's pelvis started (the sim's corpse position is tethered to it from there). */
  pelX: number;
  pelZ: number;
  /** Get-up from a ragdoll: the root it left, time since. */
  upT: number;
  upRoot: THREE.Matrix4 | null;
  /**
   * Level of detail (far people are posed every 2nd / 3rd frame): frames until the next full update,
   * the world bone matrices from it and where the root was (x, y, z, heading), time skipped since.
   */
  skip: number;
  local: Float32Array | null;
  lodRoot: Float64Array;
  lodKey: string;
  skipDt: number;
  acc: number;
  punch: number;
  punchSide: number;
  legsToo: boolean;
}

function newState(key: string, seed: number, time: number): AnimState {
  return {
    key, t: 0, has: false, seen: time,
    last: new Float32Array(NBONES * 4), prev: new Float32Array(NBONES * 4),
    iAxis: new Float32Array(NBONES * 3), iX0: new Float32Array(NBONES), it: 1, idur: 0.3, pending: false,
    gait: newGait(seed), go: newGaitOut(), gaze: newGaze(seed), fidget: newFidget(seed), fidgetKind: 0, crouch: 0,
    hitT: -9, hitPart: 'torso', hitSev: 0, hitX: 0, hitZ: 0, health: -1, startleT: -9, speechT: -9, provoke: false, ejectT: -9,
    lookBackT: 1 + seed * 2, lookBack: 0,
    jp: new Float64Array(NRP * 3), jpPrev: new Float64Array(NRP * 3), jpT: -9, jpPrevT: -9, jpOk: false,
    rag: null, settle: 0, ragX: 0, ragZ: 0, ragY: 0, pelX: 0, pelZ: 0, upT: 9, upRoot: null,
    skip: 0, local: null, lodRoot: new Float64Array(4), lodKey: '', skipDt: 0, acc: 0, punch: 0, punchSide: 1, legsToo: false,
  };
}

/** Shoulder / hip width and segment lengths: scale the joint offsets (I-pose, parent frame). */
export function applyProportions(off: Float32Array, look: Look | undefined): void {
  if (!look) return;
  off[B.shL * 3] *= look.shW;
  off[B.shR * 3] *= look.shW;
  off[B.hipL * 3] *= look.hipW;
  off[B.hipR * 3] *= look.hipW;
  for (const b of LEGS) off[b * 3 + 1] *= look.legK;
  for (const b of ARMS) off[b * 3 + 1] *= look.armK;
  off[B.chest * 3 + 1] *= look.torsoK;
  off[B.neck * 3 + 1] *= look.torsoK;
  off[B.head * 3 + 1] *= look.neckK;
}
const LEGS = [B.kneeL, B.ankL, B.kneeR, B.ankR];
const ARMS = [B.elL, B.wrL, B.elR, B.wrR];

/** Matching bone stretch (multiplies a diagonal scale matrix in place). */
export function proportionScale(b: number, look: Look | undefined, m: THREE.Matrix4): THREE.Matrix4 {
  if (!look) return m;
  const e = m.elements;
  switch (b) {
    case B.pelvis: e[0] *= 1 + (look.hipW - 1) * 0.8; break;
    case B.spine: e[5] *= look.torsoK; break;
    case B.chest: e[0] *= 1 + (look.shW - 1) * 0.55; e[5] *= look.torsoK; break;
    case B.neck: e[5] *= look.neckK; break;
    case B.hipL: case B.hipR: case B.kneeL: case B.kneeR: e[5] *= look.legK; e[0] *= 1 + (look.hipW - 1) * 0.4; break;
    case B.shL: case B.shR: case B.elL: case B.elR: e[5] *= look.armK; break;
  }
  return m;
}

/** Distance covered per gait cycle (kept for callers; the gait now uses peopleGait.strideLength). */
export function strideOf(sp: number, look: Look | undefined, height: number): number {
  const base = 0.95 + 0.5 * sp;
  return look ? base * look.walk.stride * look.legK * height : base;
}

export class PeopleAnim {
  private st = new Map<number, AnimState>();
  cur!: AnimState;
  /** The last gazeAt's eye-in-head turn (peopleEyes.ts); the caller zeroes it before posing. */
  eyeYaw = 0;
  eyePitch = 0;
  time = 0;
  private calls = 0;
  private q0 = new THREE.Quaternion();
  private q1 = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private ax = new THREE.Vector3();
  /** The player (people look at them): position, whether a gun is out, last shot. */
  readonly player = new THREE.Vector3();
  havePlayer = false;
  playerGun = false;
  playerShotT = -9;
  private playerFire = 0;
  /** People drawn last frame (x, y, z per person) for glances at each other. */
  crowd = new Float32Array(160 * 3);
  crowdN = 0;
  private next = new Float32Array(160 * 3);
  private nextN = 0;
  /** Set by the renderer while posing someone who is texting (the phone goes in their hand). */
  texting = false;

  frame(dt: number): void {
    this.time += dt;
    this.havePlayer = false;
    // swap the crowd lists
    const t = this.crowd;
    this.crowd = this.next;
    this.crowdN = this.nextN;
    this.next = t;
    this.nextN = 0;
    if (++this.calls % 600 === 0) for (const [k, s] of this.st) if (this.time - s.seen > 20 && !(s.rag && this.time - s.seen < 400)) this.st.delete(k);
  }

  notePlayer(x: number, y: number, z: number, gun: boolean, fire: number): void {
    this.player.set(x, y, z);
    this.havePlayer = true;
    this.playerGun = gun;
    if (fire > this.playerFire + 1e-4) this.playerShotT = this.time;
    this.playerFire = fire;
  }

  noteCrowd(x: number, y: number, z: number): void {
    if (this.nextN >= 160) return;
    this.next[this.nextN * 3] = x;
    this.next[this.nextN * 3 + 1] = y;
    this.next[this.nextN * 3 + 2] = z;
    this.nextN++;
  }

  get(face: number, seed: number): AnimState {
    let s = this.st.get(face);
    if (!s) {
      s = newState('', seed, this.time);
      this.st.set(face, s);
    }
    return s;
  }
  peek(face: number): AnimState | undefined {
    return this.st.get(face);
  }

  /** A round hit this person (part, and the direction it travelled). */
  hit(face: number, part: string, dx: number, dz: number, sev = 0): void {
    const s = this.st.get(face);
    if (!s) return;
    const l = len2(dx, dz) || 1;
    s.hitT = this.time;
    s.hitPart = part;
    s.hitX = dx / l;
    s.hitZ = dz / l;
    s.hitSev = sev;
  }
  speech(face: number, provoke: boolean): void {
    const s = this.st.get(face);
    if (!s) return;
    s.speechT = this.time;
    s.provoke = provoke;
  }

  /** Start posing one person; `key` names their pose (a change starts an inertialized blend). */
  begin(face: number, seed: number, key: string, dt: number, quick: boolean): AnimState {
    const s = this.get(face, seed);
    if (this.time - s.seen > 0.5) {
      s.has = false; // out of sight a while: no stale blend
      s.jpOk = false;
    }
    s.seen = this.time;
    if (s.key !== key) {
      const dead = /^dead/.test(key) || /^dead/.test(s.key);
      if (s.has && !dead) this.kick(/aim|punch/.test(key) ? (quick ? 0.1 : 0.16) : quick ? 0.16 : 0.32);
      s.key = key;
      s.t = 0;
    } else s.t += dt;
    s.it += dt;
    this.cur = s;
    this.texting = false;
    return s;
  }

  /** Blend from the current motion into whatever the bones do from this frame on, over `dur`. */
  kick(dur: number, legs = false): void {
    const s = this.cur;
    if (!s || !s.has) return;
    s.legsToo = legs;
    // a blend already running is folded in (the new offset is measured from where it is now)
    s.pending = true;
    s.it = 0;
    s.idur = dur;
  }

  /** Inertialize a bone's local rotation (in place) and remember it. */
  blend(b: number, q: THREE.Quaternion): THREE.Quaternion {
    const s = this.cur;
    if (!s) return q;
    const o = b * 4;
    if ((!LEG[b] || s.legsToo) && s.has) {
      if (s.pending) {
        // where the bone was heading: last frame's rotation, carried on at last frame's rate
        this.q0.set(s.last[o], s.last[o + 1], s.last[o + 2], s.last[o + 3]);
        this.q1.set(s.prev[o], s.prev[o + 1], s.prev[o + 2], s.prev[o + 3]);
        this.q2.copy(this.q1).invert().premultiply(this.q0); // last * prev^-1
        const vel = 2 * Math.acos(clamp(Math.abs(this.q2.w), 0, 1));
        if (vel < 0.25) this.q0.premultiply(this.q2);
        // offset = source * target^-1, as axis-angle
        this.q1.copy(q).invert().premultiply(this.q0);
        if (this.q1.w < 0) this.q1.set(-this.q1.x, -this.q1.y, -this.q1.z, -this.q1.w);
        const ang = 2 * Math.acos(clamp(this.q1.w, -1, 1));
        const sn = Math.sqrt(Math.max(0, 1 - this.q1.w * this.q1.w));
        s.iX0[b] = ang;
        if (sn > 1e-6) {
          s.iAxis[b * 3] = this.q1.x / sn;
          s.iAxis[b * 3 + 1] = this.q1.y / sn;
          s.iAxis[b * 3 + 2] = this.q1.z / sn;
        } else s.iX0[b] = 0;
      }
      if (s.it < s.idur && s.iX0[b] > 1e-5) {
        const x = inertialize(s.iX0[b], 0, s.it, s.idur);
        if (x > 1e-6) {
          this.ax.set(s.iAxis[b * 3], s.iAxis[b * 3 + 1], s.iAxis[b * 3 + 2]);
          q.premultiply(this.q0.setFromAxisAngle(this.ax, x));
        }
      }
    }
    s.prev[o] = s.last[o];
    s.prev[o + 1] = s.last[o + 1];
    s.prev[o + 2] = s.last[o + 2];
    s.prev[o + 3] = s.last[o + 3];
    q.toArray(s.last, o);
    if (b === NBONES - 1) {
      if (!s.has) s.prev.set(s.last);
      s.has = true;
      s.pending = false;
      if (s.it >= s.idur) s.legsToo = false;
    }
    return q;
  }

  /**
   * Upper body over the gait (XYZ Euler per bone, in place): pelvis rotation from the gait, thorax
   * counter-rotation, arm swing, elbows, lean (speed, acceleration, turns), breathing, head.
   * `age` 0..1, `fem` 0..1, `t` this person's clock.
   */
  upper(rot: Float32Array, go: GaitOut, look: Look | undefined, age: number, _fem: number, build: number, t: number, flee: number): void {
    const amt = go.amt, run = go.run, sp = go.speed;
    const ph = go.ph;
    const w = look?.walk;
    const fwdK = sp > 0.1 ? clamp(go.fwd / sp, -1, 1) : 1;
    const old = clamp((age - 0.7) / 0.3, 0, 1);
    // ---- pelvis: forward tilt grows running; the gait's yaw and roll
    const tilt = (0.04 + run * 0.1) * amt + old * 0.05;
    set(rot, B.pelvis, tilt, go.yaw, go.roll);
    // ---- trunk: lean with speed and acceleration (a sprinter's drive, braking leans back), turns
    const accLean = clamp(go.acc * 0.035, -0.12, 0.2);
    const turnLean = clamp(-(sp * go.yawRate) / 9.81, -0.3, 0.3) * 0.8;
    const lean = (w?.lean ?? 0) * amt + run * lerp(0.08, 0.16, clamp((sp - 3) / 4, 0, 1)) + amt * 0.03 * fwdK + accLean + flee * 0.08;
    const stoop = old * 0.2;
    const breathRate = lerp(1.6, 3.2, run) + flee * 1.2;
    const breath = Math.sin(t * breathRate) * lerp(0.012, 0.028, Math.max(run, flee));
    // thorax counter-rotates against the pelvis (shoulders swing opposite the hips)
    const counter = -go.yaw * lerp(1.7, 2.2, run) * (1 + (w ? w.roll * 0.5 : 0)) - 0.12 * Math.cos(TAU * ph) * amt * run * fwdK;
    set(rot, B.spine, 0.03 + lean * 0.55 + stoop * 0.15 - tilt * 0.6, -go.yaw * 0.45 + counter * 0.3, -go.roll * 0.55 + turnLean * 0.5);
    set(rot, B.chest, 0.02 + lean * 0.45 + stoop * 0.3 + breath - tilt * 0.3, counter * 0.7, -go.roll * 0.35 + turnLean * 0.5);
    // ---- head: level gaze (undo the trunk's pitch and roll), leads into turns
    const pitchSum = tilt + lean + stoop * 1 + breath;
    set(rot, B.neck, -pitchSum * 0.4 + stoop * 0.9, -counter * 0.45, go.roll * 0.4 - turnLean * 0.4);
    set(rot, B.head, -pitchSum * 0.55 + 0.03, -counter * 0.4, go.roll * 0.3 - turnLean * 0.5);
    // ---- arms: swing opposite the legs; walking from the shoulder, running driven from bent elbows
    const swingAmp = lerp(lerp(0.12, 0.38, clamp(sp / 1.6, 0, 1)), lerp(0.55, 0.95, clamp((sp - 3) / 5, 0, 1)), run) * amt * (w?.arms ?? 1) * (1 - old * 0.4) * (0.6 + 0.4 * Math.abs(fwdK)) * (1 + flee * 0.3);
    for (let k = 0; k < 2; k++) {
      const s = k === 0 ? 1 : -1;
      // left arm forward with the right leg (right heel strike at ph 0.5), lagging a touch
      const a = Math.cos(TAU * (ph - 0.5 - 0.04 - k * 0.5));
      const sh = k === 0 ? B.shL : B.shR;
      const el = k === 0 ? B.elL : B.elR;
      const wr = k === 0 ? B.wrL : B.wrR;
      const fwdSwing = -swingAmp * a * fwdK + swingAmp * 0.15 * run; // - = forward
      const abduct = s * (0.09 + run * 0.06 + (build - 1) * 0.4 + flee * 0.05);
      // running arms cross a little in front of the body
      set(rot, sh, fwdSwing - 0.03 * amt, s * run * 0.1 * Math.max(0, -a), abduct);
      // elbows: ~20-30 degrees walking, bending more as the arm swings forward; ~90 running
      const elb = lerp(0.2 + 0.25 * Math.max(0, -a) * amt, 1.45 + 0.28 * a * -1 + 0.15 * clamp((sp - 5) / 3, 0, 1), run) * Math.max(amt, 0) + (1 - amt) * 0.22 + (w?.elbow ?? 0) * amt + old * 0.15;
      set(rot, el, -elb, 0, 0);
      set(rot, wr, run * 0.1, -s * lerp(0.45, 0.9, run), 0);
      const curl = lerp(look?.curl ?? 0.22, 1.2, run);
      set(rot, k === 0 ? B.knL : B.knR, 0, 0, -s * curl);
      set(rot, k === 0 ? B.fiL : B.fiR, 0, 0, -s * curl * 1.2);
    }
    // idle: shoulders rise with the breath; weight shift shows in the shoulders
    const idle = 1 - amt;
    rot[B.shL * 3 + 2] += idle * 0.02 * Math.sin(t * 1.6);
    rot[B.shR * 3 + 2] -= idle * 0.02 * Math.sin(t * 1.6);
    rot[B.chest * 3 + 2] -= idle * go.ws * 0.03;
    rot[B.neck * 3 + 2] += idle * go.ws * 0.035;
  }

  /** Walk style touches the gait doesn't cover: elbows held, a swagger's shoulder roll. */
  style(rot: Float32Array, look: Look | undefined, amt: number): void {
    if (!look) return;
    const w = look.walk;
    rot[B.shL * 3 + 2] += 0.07 * w.roll * amt;
    rot[B.shR * 3 + 2] -= 0.07 * w.roll * amt;
  }

  /**
   * Gaze: where the head points (adds to neck and head yaw / pitch). Interest: the player close by
   * (a drawn gun from further, a gunshot from further still), otherwise people nearby now and then,
   * otherwise a wandering gaze with quick re-fixations.
   */
  gazeAt(rot: Float32Array, look: Look | undefined, x: number, y: number, z: number, heading: number, amt: number, dt: number, wander: number, aware: number, extraYaw: number): void {
    const s = this.cur;
    let pYaw = 0, pPitch = 0, want = 0;
    if (this.havePlayer) {
      const dx = this.player.x - x, dz = this.player.z - z;
      const d = len2(dx, dz);
      const shot = this.time - this.playerShotT < 3 && d < 32;
      const range = shot ? 32 : this.playerGun ? 16 : 7.5;
      if (d > 0.4 && d < range) {
        const rel = wrap(Math.atan2(dx, dz) - heading);
        const fov = shot ? 3 : this.playerGun ? 2.2 : 1.7;
        if (Math.abs(rel) < fov) {
          want = (shot || this.playerGun ? 1 : (look?.curious ?? 0.5)) * clamp((range - d) / 2.5, 0, 1) * clamp((fov - Math.abs(rel)) / 0.4, 0, 1);
          pYaw = rel;
          pPitch = clamp(-Math.atan2(this.player.y + 1.5 - (y + 1.6), d), -0.4, 0.4);
        }
      }
    }
    if (want < 0.3 && this.crowdN > 1 && wander > 0) {
      // glance at someone nearby in front (picked by a slow per-person clock)
      const pick = Math.floor((this.time * 0.17 + (s.gaze.r % 1000) / 1000) % 1 * 9);
      if (pick < this.crowdN && pick % 3 === 0) {
        const cx = this.crowd[pick * 3], cz = this.crowd[pick * 3 + 2];
        const dx = cx - x, dz = cz - z;
        const d = len2(dx, dz);
        if (d > 0.6 && d < 9) {
          const rel = wrap(Math.atan2(dx, dz) - heading);
          if (Math.abs(rel) < 1.4) {
            pYaw = rel;
            pPitch = 0;
            want = 0.5;
          }
        }
      }
    }
    want = Math.max(want, aware);
    // fixations and quick head moves
    const g = s.gaze;
    stepGaze(g, dt, pYaw, pPitch, want, wander);
    const lim = 1.2 - amt * 0.5;
    const yaw = clamp(g.yaw + extraYaw, -lim, lim), pitch = g.pitch;
    rot[B.neck * 3 + 1] += yaw * 0.42;
    rot[B.head * 3 + 1] += yaw * 0.5;
    rot[B.chest * 3 + 1] += yaw * 0.12;
    rot[B.spine * 3 + 1] += yaw * 0.04;
    rot[B.head * 3] += pitch * 0.7;
    rot[B.neck * 3] += pitch * 0.3;
    // a little head tilt follows a turned head
    rot[B.head * 3 + 2] += -yaw * 0.06;
    // the eyes: what's left of the turn to the target (the head lags it in a saccade, or can't reach it)
    this.eyeYaw = g.ty + extraYaw - yaw * 1.08;
    this.eyePitch = g.tp - pitch;
  }

  /** Flinch from a hit (by part), a startle at gunfire nearby. Additive, in the person's frame. */
  /**
   * Flinches, as rotations added on top of the finished (blended) pose so a blend never swallows
   * them, plus a pelvis drop and shove (body axes, m). Readable at 30 m: the head snaps back, the
   * trunk doubles over and twists away, an arm jerks back, a leg buckles; each grows as the person
   * weakens (`hitSev`).
   */
  react(rot: Float32Array, heading: number, dist: number, out: { drop: number; sx: number; sz: number }): void {
    const s = this.cur;
    out.drop = 0;
    out.sx = 0;
    out.sz = 0;
    const g = hitGain(s.hitSev);
    const th = this.time - s.hitT;
    if (th >= 0 && th < 1.2 + s.hitSev) {
      // direction the round travelled, in body axes: hz forward, hx left
      const fx = Math.sin(heading), fz = Math.cos(heading);
      const hz = s.hitX * fx + s.hitZ * fz;
      const hx = s.hitX * fz - s.hitZ * fx;
      const snap = impulse(th, 0.06) * g;
      const slow = impulse(th, 0.22 + 0.15 * s.hitSev) * 0.6 * g;
      const k = Math.min(2, snap + slow);
      // the whole body is knocked a little along the shot
      out.sx = hx * 0.05 * snap + hx * 0.03 * slow;
      out.sz = hz * 0.05 * snap + hz * 0.03 * slow;
      switch (s.hitPart) {
        case 'head':
          add(rot, B.neck, hz * 0.4 * k - 0.15 * snap, 0, -hx * 0.35 * k);
          add(rot, B.head, hz * 0.55 * k - 0.25 * snap, (s.hitX > 0 ? 1 : -1) * 0.2 * snap, -hx * 0.4 * k);
          add(rot, B.chest, hz * 0.12 * k, 0, 0);
          add(rot, B.shL, -0.2 * snap, 0, 0.2 * snap);
          add(rot, B.shR, -0.2 * snap, 0, -0.2 * snap);
          out.drop = 0.04 * k;
          break;
        case 'arm': {
          const left = hx < 0; // the round came from the left: the left arm took it
          const sh = left ? B.shL : B.shR;
          add(rot, sh, -hz * 0.35 * k, 0, (left ? 1 : -1) * 0.25 * k);
          add(rot, left ? B.elL : B.elR, -0.5 * k, 0, 0);
          add(rot, left ? B.wrL : B.wrR, 0.4 * k, 0, 0);
          add(rot, B.chest, 0.06 * k, (left ? 0.35 : -0.35) * k, 0);
          add(rot, B.spine, 0.05 * k, (left ? 0.12 : -0.12) * k, 0);
          add(rot, B.head, -0.1 * snap, (left ? 0.3 : -0.3) * snap, 0);
          out.drop = 0.02 * k;
          break;
        }
        case 'leg':
          // the leg gives: the body drops and pitches over it, arms fly out for balance
          add(rot, B.pelvis, 0, 0, -hx * 0.12 * k);
          add(rot, B.spine, 0.3 * k, 0, -hx * 0.15 * k);
          add(rot, B.chest, 0.2 * k, 0, 0);
          add(rot, B.head, -0.2 * k, 0, 0);
          add(rot, B.shL, -0.25 * k, 0, 0.35 * k);
          add(rot, B.shR, -0.25 * k, 0, -0.35 * k);
          out.drop = 0.14 * k;
          break;
        default:
          // doubles over the wound and twists away from it
          add(rot, B.spine, hz * 0.35 * k + 0.22 * snap, hx * 0.2 * k, -hx * 0.25 * k);
          add(rot, B.chest, hz * 0.35 * k + 0.3 * snap, hx * 0.35 * k, -hx * 0.22 * k);
          add(rot, B.neck, -hz * 0.15 * k + 0.15 * snap, 0, 0);
          add(rot, B.head, 0.15 * snap, 0, 0);
          add(rot, B.shL, -0.3 * snap, 0, -0.12 * snap);
          add(rot, B.shR, -0.3 * snap, 0, 0.12 * snap);
          add(rot, B.elL, -0.8 * snap, 0, 0);
          add(rot, B.elR, -0.8 * snap, 0, 0);
          out.drop = 0.06 * snap;
      }
    }
    // startle: a shot nearby (not the shooter): shoulders up, head ducks, a flinch down
    const ts = this.time - this.playerShotT;
    if (ts >= 0 && ts < 0.8 && dist > 1.5 && dist < 28) {
      if (s.startleT < this.playerShotT) s.startleT = this.playerShotT;
      const k = impulse(ts, 0.09) * clamp((28 - dist) / 14, 0.25, 1);
      add(rot, B.shL, 0, 0, -0.12 * k);
      add(rot, B.shR, 0, 0, 0.12 * k);
      add(rot, B.neck, 0.12 * k, 0, 0);
      add(rot, B.head, 0.1 * k, 0, 0);
      add(rot, B.elL, -0.3 * k, 0, 0);
      add(rot, B.elR, -0.3 * k, 0, 0);
      out.drop += 0.03 * k;
    }
  }
}

function set(rot: Float32Array, b: number, x: number, y: number, z: number): void {
  rot[b * 3] = x;
  rot[b * 3 + 1] = y;
  rot[b * 3 + 2] = z;
}
function add(rot: Float32Array, b: number, x: number, y: number, z: number): void {
  rot[b * 3] += x;
  rot[b * 3 + 1] += y;
  rot[b * 3 + 2] += z;
}
