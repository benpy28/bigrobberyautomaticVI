/**
 * Ultra people: animation layered on the renderer's procedural gait (render-only state).
 *
 * - Proportions: shoulder / hip width and limb, torso and neck lengths per person (joint offsets plus
 *   matching bone stretch, so the skin follows).
 * - Walk styles: stride, arm swing, hip sway, lean, elbows and a swagger's shoulder roll; posture
 *   (slouching people round their shoulders but keep their eyes level).
 * - Head look-at: people glance at the player when they're close (and stare at a drawn gun), turning
 *   neck and head with a little lag.
 * - Pose blending: when someone switches pose (walk -> cower, phone, watch, aim...) their bones ease
 *   from where they were instead of snapping (a short crossfade from a snapshot of the last frame).
 */
import * as THREE from 'three';
import { B, NBONES } from './peopleMesh';
import type { Look } from './peopleLook';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (x: number) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};
function wrap(a: number): number {
  a %= Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

interface State {
  key: string;
  t: number;
  dur: number;
  has: boolean;
  snap: Float32Array;
  last: Float32Array;
  yaw: number;
  pitch: number;
  seen: number;
}

/** Shoulder / hip width and segment lengths: scale the joint offsets (I-pose, parent frame). */
export function applyProportions(off: Float32Array, look: Look | undefined): void {
  if (!look) return;
  off[B.shL * 3] *= look.shW;
  off[B.shR * 3] *= look.shW;
  off[B.hipL * 3] *= look.hipW;
  off[B.hipR * 3] *= look.hipW;
  for (const b of [B.kneeL, B.ankL, B.kneeR, B.ankR]) off[b * 3 + 1] *= look.legK;
  for (const b of [B.elL, B.wrL, B.elR, B.wrR]) off[b * 3 + 1] *= look.armK;
  for (const b of [B.chest, B.neck]) off[b * 3 + 1] *= look.torsoK;
  off[B.head * 3 + 1] *= look.neckK;
}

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

/** Distance covered per gait cycle (two steps) at a speed: the phase advances by speed / stride. */
export function strideOf(sp: number, look: Look | undefined, height: number): number {
  const base = 0.95 + 0.5 * sp;
  return look ? base * look.walk.stride * look.legK * height : base;
}

/** Planar two-bone leg IK: ankle at (dy < 0, dz) from the hip -> [hip x-rotation, knee flexion]. */
function legIK(dy: number, dz: number, a: number, b: number, out: number[]): void {
  let d = Math.hypot(dy, dz);
  d = clamp(d, 0.05, a + b - 0.001);
  const g = Math.atan2(dz, -dy);
  const al = Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
  const be = Math.acos(clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1));
  out[0] = -(g + al);
  out[1] = Math.PI - be;
}
const ik = [0, 0];
const legTmp = new Float32Array(8);
/** Foot pitch at heel strike (toes up) and at toe-off (heel up). */
const STANCE_P0 = -0.22, STANCE_P1 = 0.85;
/** Heel contact point in the ankle frame (body units). */
const HEEL_Y = -0.068, HEEL_Z = -0.05;
/**
 * Where the ankle sits, relative to where it sits with the foot flat, when the foot is pitched by p
 * about its heel (p < 0) or the ball (p > 0) and that point stays put: P - R(p) P.
 */
function pivotZ(p: number, ballY: number, ballZ: number): number {
  const y = p < 0 ? HEEL_Y : ballY, z = p < 0 ? HEEL_Z : ballZ;
  return z - (y * Math.sin(p) + z * Math.cos(p));
}
function pivotY(p: number, ballY: number, ballZ: number): number {
  const y = p < 0 ? HEEL_Y : ballY, z = p < 0 ? HEEL_Z : ballZ;
  return y - (y * Math.cos(p) - z * Math.sin(p));
}

export class PeopleAnim {
  private st = new Map<number, State>();
  private cur: State | null = null;
  private time = 0;
  private calls = 0;
  private q0 = new THREE.Quaternion();
  /** The player (people look at them): position, and whether a gun is out. */
  private player = new THREE.Vector3();
  private havePlayer = false;
  private playerGun = false;
  /** Set by the renderer while posing someone who is texting (the phone goes in their hand). */
  texting = false;

  frame(dt: number): void {
    this.time += dt;
    this.havePlayer = false;
    if (++this.calls % 600 === 0) for (const [k, s] of this.st) if (this.time - s.seen > 10) this.st.delete(k);
  }

  notePlayer(x: number, y: number, z: number, gun: boolean): void {
    this.player.set(x, y, z);
    this.havePlayer = true;
    this.playerGun = gun;
  }

  /** Start posing one person; `key` names their pose (a change starts a crossfade). */
  begin(face: number, key: string, dt: number): void {
    let s = this.st.get(face);
    if (!s) {
      s = { key, t: 1, dur: 0.3, has: false, snap: new Float32Array(NBONES * 4), last: new Float32Array(NBONES * 4), yaw: 0, pitch: 0, seen: this.time };
      this.st.set(face, s);
    }
    if (this.time - s.seen > 0.5) s.has = false; // out of sight a while: no stale blend
    s.seen = this.time;
    if (s.key !== key) {
      if (s.has) {
        s.snap.set(s.last);
        s.t = 0;
        s.dur = /aim|punch/.test(key) ? 0.14 : /dead/.test(key) ? 0.2 : 0.32;
      }
      s.key = key;
    } else s.t += dt;
    this.cur = s;
    this.texting = false;
  }

  /** Ease a bone's local rotation from the snapshot (in place) and remember it. */
  blend(b: number, q: THREE.Quaternion): THREE.Quaternion {
    const s = this.cur;
    if (!s) return q;
    const w = smooth(s.t / s.dur);
    if (w < 1 && s.has) {
      const a = s.snap;
      this.q0.set(a[b * 4], a[b * 4 + 1], a[b * 4 + 2], a[b * 4 + 3]);
      q.copy(this.q0.slerp(q, w));
    }
    q.toArray(s.last, b * 4);
    if (b === NBONES - 1) s.has = true;
    return q;
  }

  /**
   * Planted feet: walking and running legs from foot placement instead of joint curves. In stance the
   * ankle sweeps back under the hip at exactly the body's speed (less the heel-to-toe roll), so the
   * foot on the ground stays put; in swing it travels forward with a lift. Overrides the hip, knee,
   * ankle and toe pitch of the base gait, blended in with walking speed. `stride` is the distance per
   * cycle (the renderer advances the phase by speed / stride).
   */
  legs(rot: Float32Array, off: Float32Array, ph: number, amt: number, run: number, stride: number, height: number): void {
    if (amt <= 0.001) return;
    const a = -off[B.kneeL * 3 + 1], b = -off[B.ankL * 3 + 1];
    const L = a + b;
    // bone lengths are in the body's own units; the stride is in metres
    const st = stride / height;
    const D = 0.62 - 0.26 * run; // duty factor: share of the cycle a foot is on the ground
    // the body covers D * st while a foot is down; the planted point (heel, sole, then ball) must not move
    const sweep = D * st;
    const K = sweep * lerp(0.53, 0.42, run);
    const ballY = off[B.toeL * 3 + 1] - 0.01, ballZ = off[B.toeL * 3 + 2];
    const p0 = STANCE_P0 * (1 - run * 0.7);
    const zf = K + pivotZ(p0, ballY, ballZ);
    const zb = K - sweep + pivotZ(STANCE_P1, ballY, ballZ);
    // the stance leg is a near-straight strut the body vaults over (running: a compressed spring)
    const Le = L * lerp(0.985, 0.9, run);
    let hipH = Infinity;
    for (let k = 0; k < 2; k++) {
      const pp = k === 0 ? ph : (ph + 0.5) % 1;
      let dz: number, lift: number, pitch: number;
      if (pp < D) {
        const u = pp / D;
        // heel strike toes-up, flat, then the heel peels off and the foot rolls onto the ball
        pitch = u < 0.12 ? lerp(p0, 0, u / 0.12) : u > 0.6 ? STANCE_P1 * smooth((u - 0.6) / 0.4) : 0;
        dz = K - sweep * u + pivotZ(pitch, ballY, ballZ);
        lift = 0;
        hipH = Math.min(hipH, Math.sqrt(Math.max(0.01, Le * Le - dz * dz)));
      } else {
        const u = (pp - D) / (1 - D);
        // Hermite swing: the foot leaves and lands moving back under the body (ground speed matched),
        // so it doesn't skate at touch-down; the leg reaches a little past its landing point and retracts
        const m = -st * (1 - D) * lerp(0.45, 0.85, run);
        const u2 = u * u, u3 = u2 * u;
        dz = (2 * u3 - 3 * u2 + 1) * zb + (u3 - 2 * u2 + u) * m + (3 * u2 - 2 * u3) * zf + (u3 - u2) * m;
        lift = Math.pow(Math.sin(Math.PI * Math.min(1, u * lerp(1.12, 1, run))), 0.8) * lerp(0.08, 0.3, run) * L;
        pitch = u < 0.25 ? STANCE_P1 * (1 - smooth(u / 0.25)) : p0 * smooth((u - 0.6) / 0.4);
      }
      // the ankle rises as the foot pivots on its heel or ball
      lift += pivotY(pitch, ballY, ballZ);
      legTmp[k * 4] = dz;
      legTmp[k * 4 + 1] = lift;
      legTmp[k * 4 + 2] = pitch;
      legTmp[k * 4 + 3] = pp < D ? 1 : 0;
    }
    if (!isFinite(hipH)) hipH = Le * 0.985; // in flight
    const w = smooth(amt * 1.4);
    for (let k = 0; k < 2; k++) {
      const dz = legTmp[k * 4], lift = legTmp[k * 4 + 1], pitch = legTmp[k * 4 + 2], stance = legTmp[k * 4 + 3];
      const dy = stance ? -Math.sqrt(Math.max(0.01, Le * Le - dz * dz)) + lift : -hipH + lift;
      legIK(dy, dz, a, b, ik);
      const o = k === 0 ? 0 : 4;
      const h0 = rot[(B.hipL + o) * 3], k0 = rot[(B.kneeL + o) * 3], a0 = rot[(B.ankL + o) * 3];
      const hx2 = lerp(h0, ik[0], w), kx2 = lerp(k0, ik[1], w);
      rot[(B.hipL + o) * 3] = hx2;
      rot[(B.kneeL + o) * 3] = kx2;
      // foot pitch in the world = hip + knee + ankle
      rot[(B.ankL + o) * 3] = lerp(a0 + h0 + k0, pitch, w) - hx2 - kx2;
      // the toes stay flat on the ground while the heel is up, and level out after toe-off
      rot[(B.toeL + o) * 3] = lerp(rot[(B.toeL + o) * 3], -Math.max(0, pitch), w);
    }
  }

  /**
   * Walk style and posture on the gait's local rotations (XYZ Euler per bone, in place).
   * amt: how much the person is walking (0 idle .. 1), run: 0 walk .. 1 run.
   */
  style(rot: Float32Array, look: Look | undefined, amt: number, run: number): void {
    if (!look) return;
    const w = look.walk;
    const k = amt * (1 - run * 0.6);
    for (const s of [1, -1]) {
      const hip = s > 0 ? B.hipL : B.hipR;
      const ank = s > 0 ? B.ankL : B.ankR;
      const sh = s > 0 ? B.shL : B.shR;
      const el = s > 0 ? B.elL : B.elR;
      void hip;
      void ank;
      rot[sh * 3] *= 1 + (w.arms - 1) * k;
      rot[sh * 3 + 2] += s * 0.07 * w.roll * amt;
      rot[el * 3] -= w.elbow * amt;
    }
    // hip sway: pelvis roll and yaw, the legs compensating the roll
    const roll = rot[B.pelvis * 3 + 2];
    const dr = roll * (w.sway - 1) * k;
    rot[B.pelvis * 3 + 2] += dr;
    rot[B.pelvis * 3 + 1] *= 1 + (w.sway - 1) * k;
    rot[B.hipL * 3 + 2] -= dr;
    rot[B.hipR * 3 + 2] -= dr;
    rot[B.chest * 3 + 1] *= 1 + w.roll * 0.9 * k;
    // lean and posture (eyes stay level)
    rot[B.spine * 3] += w.lean * amt + look.slouch * 0.35;
    rot[B.chest * 3] += look.slouch * 0.6;
    rot[B.neck * 3] += look.slouch * 0.45;
    rot[B.head * 3] -= look.slouch * 1.25 + w.lean * amt * 0.8;
  }

  /**
   * Turn the head towards the player when they're close and in view (idle or walking people only).
   * Adds to neck and head yaw / pitch.
   */
  lookAt(rot: Float32Array, look: Look | undefined, x: number, y: number, z: number, heading: number, amt: number, dt: number): void {
    const s = this.cur;
    if (!s || !look) return;
    let yaw = 0, pitch = 0;
    if (this.havePlayer) {
      const dx = this.player.x - x, dz = this.player.z - z;
      const d = Math.hypot(dx, dz);
      const range = this.playerGun ? 16 : 7.5;
      if (d > 0.4 && d < range) {
        const rel = wrap(Math.atan2(dx, dz) - heading);
        const fov = this.playerGun ? 2.2 : 1.7;
        if (Math.abs(rel) < fov) {
          const want = (this.playerGun ? 1 : look.curious) * smooth((range - d) / 2.5) * smooth((fov - Math.abs(rel)) / 0.4);
          const lim = 1.15 - amt * 0.55;
          yaw = clamp(rel, -lim, lim) * want;
          pitch = clamp(-Math.atan2(this.player.y + 1.5 - (y + 1.6), d), -0.4, 0.4) * want;
        }
      }
    }
    // heads turn with a little lag
    const k = 1 - Math.exp(-dt * 4);
    s.yaw += (yaw - s.yaw) * k;
    s.pitch += (pitch - s.pitch) * k;
    rot[B.neck * 3 + 1] += s.yaw * 0.4;
    rot[B.head * 3 + 1] += s.yaw * 0.6;
    rot[B.chest * 3 + 1] += s.yaw * 0.15;
    rot[B.head * 3] += s.pitch * 0.7;
    rot[B.neck * 3] += s.pitch * 0.3;
  }
}
