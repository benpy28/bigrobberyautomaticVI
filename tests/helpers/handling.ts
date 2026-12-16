/**
 * Driving harness for the player's car (`tests/handling.test.ts`). Each manoeuvre drives a fresh car
 * on open flat asphalt (no city) through scripted inputs, the way a player does: digital keyboard
 * steering (-1 / 0 / 1, pulsed by a simple "human" with a reaction dead band) or an analog driver
 * for the timed courses, and measures what the player feels.
 *
 * Coordinates: the car starts at the origin heading +Z (heading 0). Right of it is -X
 * (`right(0) = (-1, 0)`), so `lat = -x` is the sideways offset to the right.
 *
 * Print a table: `HANDLING=1 npx vitest run tests/handling.test.ts`.
 */
import { createVehicle, forwardSpeed, speed, stepVehicle, type VehicleInput, type VehicleState } from '../../src/vehicle/vehicle';
import type { VehicleKind } from '../../src/vehicle/specs';
import { clamp, wrapAngle } from '../../src/core/math';

export const DT = 1 / 60;
const G = 9.81;

function car(kind: VehicleKind, v0: number): VehicleState {
  const v = createVehicle(1, kind, 0, 0, 0);
  v.driver = 'player';
  v.vz = v0;
  return v;
}

const inp: VehicleInput = { throttle: 0, steer: 0, handbrake: false, boost: false };
function drive(v: VehicleState, throttle: number, steer: number, handbrake = false): void {
  inp.throttle = throttle;
  inp.steer = steer;
  inp.handbrake = handbrake;
  inp.boost = false;
  stepVehicle(v, inp, DT, null);
}

/** Throttle that holds a target speed (a player feathering the pedal). */
function hold(v: VehicleState, target: number): number {
  const e = target - forwardSpeed(v);
  return e > 0.5 ? 1 : e < -2 ? -0.5 : clamp(0.3 + e * 0.4, 0, 1);
}

/** Slip angle (rad): between where the nose points and where the car is going. 0 at a standstill. */
export function slipAngle(v: VehicleState): number {
  if (speed(v) < 1) return 0;
  return wrapAngle(Math.atan2(v.vx, v.vz) - v.heading);
}

/** Lateral acceleration in g felt this step (velocity change across the direction of travel). */
function latG(v: VehicleState, pvx: number, pvz: number): number {
  const sp = Math.hypot(pvx, pvz);
  if (sp < 1) return 0;
  const ax = (v.vx - pvx) / DT;
  const az = (v.vz - pvz) / DT;
  return Math.abs((ax * pvz - az * pvx) / sp) / G;
}

/** Keyboard steering: a pulse from a continuous wish, held for at least `minHold` s (a finger on a key). */
class Keys {
  private held = 0;
  private t = 0;
  constructor(private dead = 0.15, private minHold = 0.06) {}
  /** wish: -1..1 analog; returns -1 / 0 / 1. */
  press(wish: number): number {
    this.t += DT;
    const want = wish > this.dead ? 1 : wish < -this.dead ? -1 : 0;
    if (want !== this.held && this.t >= this.minHold) {
      this.held = want;
      this.t = 0;
    }
    return this.held;
  }
}

export interface Slalom { time: number; maxMiss: number; peakG: number; done: boolean }

/**
 * Slalom: gates every `gap` m along +Z, alternately `off` m left and right, at `v0`. An analog driver
 * (pure pursuit on the gate line) steers; the throttle holds `v0`. Time to the last gate, the worst
 * miss at a gate, peak lateral g.
 */
export function slalom(kind: VehicleKind, v0: number, gain = 2.5, gates = 8, gap = 30, off = 2.5): Slalom {
  const v = car(kind, v0);
  let peakG = 0;
  let maxMiss = 0;
  let next = 0;
  for (let i = 0; i < 60 * 30; i++) {
    const gz = (next + 1) * gap;
    const gx = next % 2 === 0 ? off : -off;
    // Pure pursuit a short way down a smooth sine through the gates.
    const ahead = Math.max(5, forwardSpeed(v) * 0.4);
    const tz = v.z + ahead;
    const px = off * Math.cos((tz / gap - 1) * Math.PI) * clamp(tz / gap, 0, 1);
    const want = Math.atan2(px - v.x, tz - v.z);
    const err = wrapAngle(want - v.heading);
    const steer = clamp(-err * gain + v.yawRate * 0.04 * gain, -1, 1);
    const pvx = v.vx;
    const pvz = v.vz;
    drive(v, hold(v, v0), steer);
    peakG = Math.max(peakG, latG(v, pvx, pvz));
    if (v.z >= gz) {
      maxMiss = Math.max(maxMiss, Math.abs(v.x - gx));
      next++;
      if (next >= gates) return { time: (i + 1) * DT, maxMiss, peakG, done: true };
    }
  }
  return { time: Infinity, maxMiss, peakG, done: false };
}

export interface Corner { time: number; exitSpeed: number; peakG: number; maxSlip: number }

/**
 * A 90-degree right-hander taken flat out at `v0` on full lock (keyboard), throttle held: time until
 * the car has turned 90 degrees, its speed then, peak lateral g and the biggest slip angle (deg).
 */
export function corner90(kind: VehicleKind, v0: number): Corner {
  const v = car(kind, v0);
  let peakG = 0;
  let maxSlip = 0;
  for (let i = 0; i < 60 * 15; i++) {
    const pvx = v.vx;
    const pvz = v.vz;
    drive(v, hold(v, v0), 1);
    peakG = Math.max(peakG, latG(v, pvx, pvz));
    maxSlip = Math.max(maxSlip, Math.abs(slipAngle(v)));
    if (v.heading <= -Math.PI / 2) return { time: (i + 1) * DT, exitSpeed: speed(v), peakG, maxSlip: (maxSlip * 180) / Math.PI };
  }
  return { time: Infinity, exitSpeed: speed(v), peakG, maxSlip: (maxSlip * 180) / Math.PI };
}

export interface LaneChange { overshoot: number; settle: number; steerFlips: number; done: boolean }

/**
 * Lane change by keyboard at `v0`: move 3.5 m right. The "player" taps the key towards a heading
 * that closes the gap, judging the heading a moment ahead from the yaw rate (as a person looking down
 * the road does). Overshoot past the lane (m), the time until it is settled (within 0.4 m, heading
 * within 2.5 deg, yaw rate under 0.08 rad/s, for good), and how many times the key changed in the
 * last 3 s (a car that keeps hunting makes the player keep correcting).
 */
export function laneChange(kind: VehicleKind, v0: number, lane = 3.5): LaneChange {
  const v = car(kind, v0);
  const keys = new Keys(1, 0.05);
  let overshoot = 0;
  let settledAt = -1;
  let flips = 0;
  let last = 0;
  const N = 60 * 8;
  for (let i = 0; i < N; i++) {
    const lat = -v.x;
    const hdg = -v.heading; // right positive
    // Aim the nose at a heading that closes the gap (at most ~6 deg), judged 0.3 s ahead from the
    // way the car is turning; press when it's more than ~1 deg off.
    const want = clamp((lane - lat) * 0.05, -0.1, 0.1);
    const wish = (want - (hdg - v.yawRate * 0.3)) / 0.015;
    const key = keys.press(wish);
    if (i >= N - 180 && key !== last) flips++;
    last = key;
    drive(v, hold(v, v0), key);
    overshoot = Math.max(overshoot, -v.x - lane);
    const ok = Math.abs(-v.x - lane) < 0.4 && Math.abs(v.heading) < (2.5 * Math.PI) / 180 && Math.abs(v.yawRate) < 0.08;
    if (ok && settledAt < 0) settledAt = (i + 1) * DT;
    else if (!ok) settledAt = -1;
  }
  return { overshoot, settle: settledAt < 0 ? Infinity : settledAt, steerFlips: flips, done: settledAt >= 0 };
}

export interface Tap { heading: number; yawPeak: number; yawFlips: number; lat: number }

/**
 * Keyboard taps at speed: `taps` short presses (`len` s, alternating or one way) with gaps. Heading
 * change (deg), peak yaw rate, how many times the yaw rate swung back and forth past 0.03 rad/s after
 * the last tap (a car that rocks), and the sideways step (m).
 */
export function taps(kind: VehicleKind, v0: number, len = 0.1, count = 1, alternate = false): Tap {
  const v = car(kind, v0);
  let yawPeak = 0;
  let flips = 0;
  let sign = 0;
  const tapEnd = count * 0.5;
  for (let i = 0; i < 60 * (tapEnd + 3); i++) {
    const t = i * DT;
    const k = Math.floor(t / 0.5);
    const on = k < count && t - k * 0.5 < len;
    const dir = alternate && k % 2 === 1 ? -1 : 1;
    drive(v, hold(v, v0), on ? dir : 0);
    yawPeak = Math.max(yawPeak, Math.abs(v.yawRate));
    if (t > tapEnd) {
      const s = v.yawRate > 0.03 ? 1 : v.yawRate < -0.03 ? -1 : 0;
      if (s !== 0 && sign !== 0 && s !== sign) flips++;
      if (s !== 0) sign = s;
    }
  }
  return { heading: (Math.abs(v.heading) * 180) / Math.PI, yawPeak, yawFlips: flips, lat: Math.abs(v.x) };
}

export interface Handbrake { rotation: number; recover: number; speedKept: number; maxSlip: number; caught: boolean }

/**
 * Handbrake turn at `v0`: full right lock with the handbrake for `pull` s, then let go and catch it
 * on the keyboard (steer the way the tail goes, half throttle). How far it rotated by the release
 * (deg), the time from release until straight and gripping (slip under 5 deg, yaw rate under 0.15 for
 * 0.3 s), the share of speed kept, and the biggest slip angle (deg).
 */
export function handbrakeTurn(kind: VehicleKind, v0: number, pull = 0.6): Handbrake {
  const v = car(kind, v0);
  const keys = new Keys(0.12, 0.05);
  let rot = 0;
  let maxSlip = 0;
  let calm = 0;
  for (let i = 0; i < 60 * 8; i++) {
    const t = i * DT;
    const hb = t < pull;
    let steer = 1;
    if (!hb) {
      // Counter-steer: point the nose where the car is going (slip > 0: going left of the nose).
      const sa = slipAngle(v);
      steer = keys.press(-sa * 2.5 + v.yawRate * 0.6);
    }
    drive(v, hb ? 0 : 0.5, steer, hb);
    maxSlip = Math.max(maxSlip, Math.abs(slipAngle(v)));
    if (hb) rot = Math.abs(v.heading);
    else {
      const ok = Math.abs(slipAngle(v)) < (5 * Math.PI) / 180 && Math.abs(v.yawRate) < 0.15;
      calm = ok ? calm + DT : 0;
      if (calm >= 0.3) return { rotation: (rot * 180) / Math.PI, recover: t - pull - 0.3, speedKept: speed(v) / v0, maxSlip: (maxSlip * 180) / Math.PI, caught: true };
    }
  }
  return { rotation: (rot * 180) / Math.PI, recover: Infinity, speedKept: speed(v) / v0, maxSlip: (maxSlip * 180) / Math.PI, caught: false };
}

/** Turn-in: seconds from pressing full lock (keyboard) at `v0` until the car pulls 0.5 g. */
export function turnIn(kind: VehicleKind, v0: number, g = 0.5): number {
  const v = car(kind, v0);
  for (let i = 0; i < 120; i++) {
    const pvx = v.vx;
    const pvz = v.vz;
    drive(v, hold(v, v0), 1);
    if (latG(v, pvx, pvz) >= g) return (i + 1) * DT;
  }
  return Infinity;
}

/**
 * Hold a drift: a flick of handbrake at `v0` to get the tail out, then hold the slide on keyboard
 * steering and the throttle (more steer / throttle when the slide closes, counter-steer and lift when
 * it opens). Seconds out of the next 4 with the slide angle between 10 and 50 degrees, and the speed
 * kept at the end. Never a spin (slide over 90 degrees) for `spun`.
 */
export function holdDrift(kind: VehicleKind, v0 = 18): { held: number; speedKept: number; spun: boolean } {
  const v = car(kind, v0);
  const keys = new Keys(0.2, 0.05);
  let held = 0;
  let spun = false;
  for (let i = 0; i < 60 * 4.4; i++) {
    const t = i * DT;
    const hb = t < 0.4;
    const sa = slipAngle(v); // > 0: the nose is right of the travel (a right-hand drift)
    const err = sa - 0.45; // aim for ~26 deg
    const steer = hb ? 1 : keys.press(-err * 3 - v.yawRate * 0.5 * 0);
    const thr = hb ? 0 : clamp(0.6 - err * 2, 0.2, 1);
    drive(v, thr, steer, hb);
    if (t >= 0.4) {
      const d = (Math.abs(sa) * 180) / Math.PI;
      if (d >= 10 && d <= 50) held += DT;
      if (d > 90) spun = true;
    }
  }
  return { held, speedKept: speed(v) / v0, spun };
}

export interface Brake { dip: number; stopDist: number }

/** Full braking from `v0` to a stop: the most nose-dip pitch the body shows (rad) and the distance. */
export function brakeDive(kind: VehicleKind, v0: number): Brake {
  const v = car(kind, v0);
  let dip = 0;
  for (let i = 0; i < 60 * 10 && forwardSpeed(v) > 0.3; i++) {
    drive(v, -1, 0);
    dip = Math.max(dip, Math.abs(v.pitch));
  }
  return { dip, stopDist: v.z };
}

/** The fastest speed (m/s, whole numbers) the slalom is driven at with every gate within `tol` m. */
export function slalomSpeed(kind: VehicleKind, tol = 0.5): number {
  let best = 0;
  for (let sp = 10; sp <= 32; sp++) {
    // A player adapts how hard they steer to the car: the best of a few.
    const ok = [2, 3, 4.5, 6.5].some((g) => {
      const r = slalom(kind, sp, g);
      return r.done && r.maxMiss <= tol;
    });
    if (ok) best = sp;
    else if (best > 0) break;
  }
  return best;
}

export const KINDS: VehicleKind[] = ['sedan', 'sports', 'van', 'boxtruck', 'bike'];

/** Everything for one kind (speeds suit what it can do). */
export function measure(kind: VehicleKind) {
  const heavy = kind === 'van' || kind === 'boxtruck';
  return {
    kind,
    slalom: slalom(kind, heavy ? 14 : 18),
    slalomMax: slalomSpeed(kind),
    turnIn: turnIn(kind, 25),
    corner: corner90(kind, heavy ? 15 : 22),
    lane: laneChange(kind, heavy ? 20 : 28),
    tap: taps(kind, 30, 0.1, 1),
    taps: taps(kind, 30, 0.08, 6, true),
    hb: handbrakeTurn(kind, heavy ? 15 : 20),
    brake: brakeDive(kind, 25),
  };
}

export function table(): string {
  const f = (n: number, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : 'inf');
  const rows = KINDS.map((k) => measure(k)).map((m) =>
    [m.kind, f(m.turnIn), String(m.slalomMax), f(m.slalom.time), f(m.slalom.maxMiss), f(m.slalom.peakG), f(m.corner.time), f(m.corner.exitSpeed, 1), f(m.corner.peakG), f(m.corner.maxSlip, 1),
      f(m.lane.overshoot), f(m.lane.settle), String(m.lane.steerFlips), f(m.tap.heading, 1), String(m.tap.yawFlips), String(m.taps.yawFlips), f(m.taps.heading, 1),
      f(m.hb.rotation, 0), f(m.hb.recover), f(m.hb.speedKept), f(m.hb.maxSlip, 0), f(m.brake.dip, 3), f(m.brake.stopDist, 1)].join('\t'));
  return ['kind\tturnIn\tslalV\tslalT\tmiss\tslalG\tcornT\texitV\tcornG\tcSlip\tlaneOS\tsettle\tflips\ttapHdg\ttapFl\ttapsFl\ttapsHdg\thbRot\thbRec\thbKeep\thbSlip\tdip\tstop', ...rows].join('\n');
}
