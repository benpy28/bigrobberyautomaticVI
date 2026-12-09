/**
 * Rollovers. A car's roll about its long axis (`tip`, rad; positive = left side up, so it goes
 * over to its right) is a rigid body pivoting on the edge it is tipping onto: gravity pulls it
 * back onto its wheels until the centre of mass passes over the edge, then it goes over onto its
 * side, and with enough spin on over onto its roof.
 *
 * Only sideways kicks start it: a big hit in the side (vehicle collisions), landing sideways out
 * of a jump, or tripping on a kerb while sliding. Tall, narrow vehicles (vans, buses, SUVs,
 * pickups) go over far more easily than low cars; cornering on its own never tips anything.
 * On its side or roof a car has no drive and no steering; it slides to a stop and can be pushed.
 *
 * Pure: no Three.js, no randomness.
 */
import type { VehicleSpec } from './specs';
import type { VehicleState } from './vehicle';

const G = 9.81;
const HALF_PI = Math.PI / 2;
/** Spin (rad/s) a car needs when it lands on its side to carry on over onto the roof. */
export const ROLL_ON = 2.6;
/** Past this angle the wheels on one side are off the ground: no drive, no steering. */
export const TIP_NO_GRIP = 0.25;

/** Can this vehicle roll at all? (Bikes fall over their own way; boats, trams and tanks don't.) */
export function canRoll(spec: VehicleSpec): boolean {
  return spec.body !== 'bike' && spec.body !== 'boat' && spec.body !== 'cablecar' && spec.body !== 'tank';
}

/** Body geometry for rolling: half track, centre-of-mass height, edge inertia (k^2, m^2). */
export function rollGeometry(spec: VehicleSpec): { b: number; h: number; k2: number; trip: number } {
  const b = spec.width / 2;
  const h = spec.height * 0.45;
  const k2 = (b * b + h * h) * 1.2;
  // How much a sideways kick goes into roll rather than sliding: tall and narrow trips.
  const trip = Math.max(0.2, Math.min(1, (spec.height / spec.width - 0.55) * 1.6));
  return { b, h, k2, trip };
}

/** The roll rate (rad/s) a car needs, from flat on its wheels, to go over onto its side. */
export function tipOverRate(spec: VehicleSpec): number {
  const { b, h, k2 } = rollGeometry(spec);
  return Math.sqrt((2 * G * (Math.hypot(b, h) - h)) / k2);
}

/**
 * A sideways change of velocity (m/s, + = towards the car's right) at the body: it starts the car
 * rolling the way it was pushed. `share` is how much of it acts above the tyres (1 for a hit in the side).
 */
export function rollKick(v: VehicleState, dvRight: number, share = 1): void {
  if (!canRoll(v.spec) || v.overturned) return;
  const { h, k2, trip } = rollGeometry(v.spec);
  const dw = ((dvRight * h) / k2) * trip * share;
  // A small push just rocks it on its springs (kerb bounce does that); only a real kick tips it.
  if (Math.abs(dw) < 0.6) return;
  if (v.tip === 0) v.tipRate = dw;
  else v.tipRate += dw;
}

/** Advance the roll. Returns true while the car is off its wheels (tipping, on its side or roof). */
export function rollStep(v: VehicleState, dt: number): boolean {
  if (v.overturned) {
    v.overturnedFor += dt;
    return true;
  }
  if (v.tip === 0 && v.tipRate === 0) return false;
  const { b, h, k2 } = rollGeometry(v.spec);
  const s = Math.sign(v.tip || v.tipRate);
  let a = Math.abs(v.tip);
  let w = v.tipRate * s;
  // Phase A (0..90 deg): pivot on the wheel edge. Phase B (90..180): pivot on the roof edge,
  // where the car is "height" wide and "width" tall.
  const sub = 4;
  const hdt = dt / sub;
  for (let i = 0; i < sub; i++) {
    let alpha: number;
    if (a < HALF_PI) alpha = (-G * (b * Math.cos(a) - h * Math.sin(a))) / k2;
    else {
      const p = a - HALF_PI;
      const bb = v.spec.height * 0.5;
      const hh = v.spec.width * 0.5;
      alpha = (-G * (bb * Math.cos(p) - hh * Math.sin(p))) / ((bb * bb + hh * hh) * 1.2);
    }
    w += alpha * hdt;
    w *= Math.exp(-0.6 * hdt);
    const next = a + w * hdt;
    if (a >= HALF_PI && next < HALF_PI) return settle(v, s * HALF_PI, w);
    if (a < HALF_PI && next >= HALF_PI) {
      // Lands on its side: carries on over if it's spinning hard, otherwise stays there.
      if (w <= ROLL_ON) return settle(v, s * HALF_PI, w);
      w *= 0.45;
      a = HALF_PI + 1e-3;
      continue;
    }
    a = next;
    if (a <= 0) {
      // Back down on all four wheels: a thump, and it's over.
      v.tip = 0;
      v.tipRate = 0;
      v.jolt = Math.max(v.jolt, Math.min(3, Math.abs(w) * 0.8));
      return false;
    }
    if (a >= Math.PI) return settle(v, s * Math.PI, w);
  }
  v.tip = s * a;
  v.tipRate = s * w;
  return a > TIP_NO_GRIP;
}

/**
 * The jolt (m/s, the same scale as a crash: CRASH_HURT_JOLT) felt by whoever is inside when the car
 * comes down on its side (or its roof, `roof`) rolling at `w` rad/s while sliding at `speed` m/s.
 * Tipping over at a crawl is a fright (about 3); a rollover at motorway speed is a bad crash, worse
 * onto the roof.
 */
export function rolloverJolt(speed: number, w: number, roof: boolean): number {
  return Math.max(3, (Math.abs(w) * 1.2 + speed * 0.45) * (roof ? 1.4 : 1));
}

function settle(v: VehicleState, tip: number, w: number): boolean {
  v.tip = tip;
  v.tipRate = 0;
  v.overturned = true;
  v.overturnedFor = 0;
  const j = rolloverJolt(Math.hypot(v.vx, v.vz), w, Math.abs(tip) > 2);
  if (j > v.jolt) {
    v.jolt = j;
    v.joltZone = tip > 0 ? 'right' : 'left';
  }
  return true;
}

/**
 * Where the body sits when rolled `tip` radians (for the renderer): it turns about its own long
 * axis, then shifts sideways (dx, + = the car's left) and up (dy) so the edge it's resting on stays
 * on the ground.
 */
export function rollPose(spec: Pick<VehicleSpec, 'width' | 'height'>, tip: number): { dx: number; dy: number } {
  if (tip === 0) return { dx: 0, dy: 0 };
  const s = Math.sign(tip);
  const a = Math.abs(tip);
  const W = spec.width / 2;
  const H = spec.height;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  // Rolling to the right (s > 0) about the right-hand bottom edge (local x = -W), then the right roof edge.
  if (a <= HALF_PI) {
    // Bottom-right corner (-W, 0) stays put.
    const x = -W * c;
    const y = -W * sn;
    return { dx: s * (-W - x), dy: -y };
  }
  // Top-right corner (-W, H) stays where it was at 90 deg: x = -W - H, y = 0.
  const x = -W * c - H * sn;
  const y = -W * sn + H * c;
  return { dx: s * (-W - H - x), dy: -y };
}

/**
 * Where a car that has rolled (rollover.ts) really is: it turns about the edge it rests on, so the
 * body lies off to the side of v.x/v.z (rollPose: up to the width plus the height on its roof).
 * The lateral shift of the body's centre (+ = the car's left), its half-width across the road
 * and its height above the ground. On its wheels: (0, width / 2, height).
 */
export function rolledBody(v: { tip: number; spec: Pick<VehicleSpec, 'width' | 'height'> }): { off: number; hw: number; top: number } {
  const W = v.spec.width / 2;
  const H = v.spec.height;
  if (v.tip === 0) return { off: 0, hw: W, top: H };
  const p = rollPose(v.spec, v.tip);
  const c = Math.cos(v.tip);
  const sn = Math.sin(v.tip);
  // The body's centre (0, H/2) turned by the tip about the root, then shifted (renderer.ts does the same).
  return { off: p.dx - sn * (H / 2), hw: Math.abs(W * c) + Math.abs((H / 2) * sn), top: Math.abs(2 * W * sn) + Math.abs(H * c) };
}
