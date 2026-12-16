/**
 * Vehicle dynamics: a single-track ("bicycle") model with real tyre physics.
 *
 *  - Front and rear axles each produce lateral force from their slip angle
 *    (linear up to a peak, then saturating at mu * axle load). Load moves
 *    between the axles under braking/acceleration (weight transfer), so
 *    lifting off mid-corner tightens the line and braking hard can spin you.
 *  - Driven axle (FWD / RWD / AWD) with a friction circle: too much throttle
 *    spins the wheels and eats lateral grip (power oversteer on RWD cars).
 *  - Engine: power-limited traction with an automatic gearbox (RPM, gear
 *    changes with a brief torque cut), aerodynamic drag and rolling resistance
 *    tuned so each car tops out at its listed speed.
 *  - Brakes limited by tyre grip (ABS); the handbrake locks the rear wheels.
 *  - Big slides: past the peak slip angle a tyre keeps ~80% of its grip, and the
 *    tyre model runs whichever way the car is pointing (sideways, backwards), so a
 *    spin or a drift scrubs speed over seconds; only parking speeds (by total
 *    speed) use the kinematic model. Locked rear wheels oppose the contact patch's
 *    motion and unlock progressively when the handbrake is released.
 *  - Crashes: rigid-body impulses at the contact point (cars spin realistically),
 *    per-zone damage (front/rear/left/right) that cuts power, pulls the steering
 *    and breaks lights, plus occupant injuries reported via `crash`.
 *
 * Pure TypeScript, deterministic, no Three.js.
 */
import type { BulletHole } from './bullets';
import { fuelBurn, usesFuel } from './fuel';
import { AABB, circleVsAABB, clamp, damp, forward, moveTowards, right, wrapAngle } from '../core/math';
import type { City } from '../world/city';
import { SPECS, VehicleKind, VehicleSpec } from './specs';
import { PARTS, partsImpact } from './parts';
import { kerbStep, springKerb } from './kerbs';
import { rolledBody, rollKick, rollStep } from './rollover';
import { SURFACES, surfaceFor, surfaceNoise, type SurfaceGrip, type SurfaceKind } from '../world/surface';

export const GRAVITY = 9.81;
/** Extra gravity used only for airtime so jumps feel weighty rather than floaty. */
export const AIR_GRAVITY = 16;
const SUBSTEPS = 4;
const ROLLING = 0.015;
/** A tyre sliding well past its peak slip angle keeps this share of its peak grip. */
const SLIDE_GRIP = 0.8;
/** Share of the peak slip angle over which a tyre rounds over into its peak (gradual breakaway). */
const BREAK_SPAN = 0.6;
/** Slip angle (rad) past the peak over which grip falls to the sliding value. */
const SLIDE_SPAN = 0.6;
/** Locked (handbraked) rear tyres: friction along / across the wheel, as a share of mu. */
const LOCK_LONG = 0.75;
const LOCK_LAT = 0.45;
/** Total speeds (m/s) between which the parking-speed kinematic model hands over to the tyre model. */
const KIN_LO = 2;
const KIN_HI = 4;
/** Motorbikes: share of tyre grip a corner may use, and how fast (1/s) the bike leans into a turn. */
const BIKE_LEAN_GRIP = 0.85;
const BIKE_LEAN_RATE = 7;

export type Driver = 'none' | 'player' | 'npc' | 'police';
export type Drivetrain = 'fwd' | 'rwd' | 'awd';

export interface VehicleInput {
  throttle: number; // -1..1 (negative = brake, then reverse)
  steer: number; // -1..1 (positive = right)
  handbrake: boolean;
  boost: boolean;
}

export interface DamageZones {
  front: number;
  rear: number;
  left: number;
  right: number;
}

export interface VehicleState {
  id: number;
  spec: VehicleSpec;
  color: number;
  x: number;
  z: number;
  y: number;
  vy: number;
  heading: number;
  vx: number;
  vz: number;
  yawRate: number;
  steer: number; // smoothed -1..1
  throttle: number;
  health: number;
  nitro: number; // 0..1 fuel
  boosting: boolean;
  handbrake: boolean;
  airborne: boolean;
  airTime: number;
  pitch: number;
  roll: number;
  skidding: boolean;
  /** Lateral (sideways) speed, m/s, positive = sliding to the right. */
  slip: number;
  driver: Driver;
  alive: boolean;
  burning: number;
  siren: boolean;
  /** Largest impact speed (m/s) this step (crashes, for damage/sound/crime logic). */
  impact: number;
  /** Change in velocity felt by the occupants this step (m/s), for injuries. */
  jolt: number;
  /** Which way the biggest hit came from this step. */
  joltZone: keyof DamageZones | null;
  wheelSpin: number;
  occupantHealth: number;
  damage: DamageZones;
  gear: number;
  rpm: number;
  /** Seconds left of a gear change (no drive). */
  shift: number;
  /** Longitudinal acceleration last step (for weight transfer and body pitch). */
  ax: number;
  /** Wheels spinning under power this step. */
  wheelspin: boolean;
  /** Seconds left of a car alarm going off. */
  alarm: number;
  /** Ground slope under the car: rise per metre ahead / to the right (for physics and body tilt). */
  slopeF: number;
  slopeR: number;
  /** Fuel tank 0..1 (only the player's car burns it). */
  fuel: number;
  /** A dead driver slumped at the wheel (pulled out when someone gets in). */
  deadDriver?: 'civ' | 'cop';
  /** Burst tyres, bit mask: 1 front-left, 2 front-right, 4 rear-left, 8 rear-right. */
  flats: number;
  /** Shattered windows, bit mask (bullets.ts GLASS_BIT): 1 windscreen, 2 rear, 4 left, 8 right. */
  glass: number;
  /** Bullet holes (local coordinates), for the renderer. */
  holes: BulletHole[];
  /** Holes in the fuel tank (it drains). */
  leak: number;
  /** Rear wheels locked by the handbrake, 0..1 (eases off after release so grip returns progressively). */
  rearLock: number;
  /** What the wheels are on this step (world/surface.ts). */
  surface: SurfaceKind;
  /** Ride jitter (m) from a rough surface, for the renderer (deterministic, from the position). */
  bump: number;
  /** Bikes on soft ground at a crawl: how close to going over, 0..1. */
  wobble: number;
  /** Set for one step when a bike goes over in the sand (the simulation puts the rider down). */
  toppled: boolean;
  /** Extra rolling resistance (x g) from bodywork dragging on the road (a hanging bumper). */
  dragging: number;
  /** Damage 0..1 per body part (parts.ts PARTS): dented, hanging loose, fallen off. */
  parts: number[];
  /** Parts that fell off this step (indices into PARTS); the simulation drops them in the road. */
  shed: number[];
  /** Wheels up on the pavement, bit mask as `flats` (-1 = not checked yet; kerbs.ts). */
  kerbs: number;
  /** How hard the last kerb was hit, and a count of kerb hits (the renderer / audio watch it change). */
  kerbHit: number;
  kerbSeq: number;
  /** Body bounce from kerbs (rad) and its rate, added to pitch / roll. */
  kerbPitch: number;
  kerbPitchV: number;
  kerbRoll: number;
  kerbRollV: number;
  /** Roll over about the long axis (rad, + = left side up) and its rate (rollover.ts). */
  tip: number;
  tipRate: number;
  /** On its side or roof: no drive, no steering (rollover.ts). Seconds since it came to rest there. */
  overturned: boolean;
  overturnedFor: number;
  /** Stopped on the road at a job with someone at the wheel (a fire engine / ambulance at work): traffic
   *  treats it like a parked car and goes round (traffic.ts stationaryObstacle). */
  standing: boolean;
  /** Front wheel angle this step (rad, + = left): the driver's steering plus the player's counter-steer help. */
  wheelAngle: number;
}

export function createVehicle(id: number, kind: VehicleKind, x: number, z: number, heading: number, color?: number): VehicleState {
  const spec = SPECS[kind];
  return {
    id, spec, color: color ?? spec.colors[0], x, z, y: 0, vy: 0, heading,
    vx: 0, vz: 0, yawRate: 0, steer: 0, throttle: 0, health: spec.maxHealth, nitro: 1,
    boosting: false, handbrake: false, airborne: false, airTime: 0, pitch: 0, roll: 0,
    skidding: false, slip: 0, driver: 'none', alive: true, burning: 0, siren: false, impact: 0, jolt: 0, joltZone: null,
    wheelSpin: 0, occupantHealth: 100, damage: { front: 0, rear: 0, left: 0, right: 0 }, gear: 1, rpm: 900, shift: 0, ax: 0, wheelspin: false, alarm: 0, slopeF: 0, slopeR: 0, fuel: 1, flats: 0,
    glass: 0, holes: [], leak: 0, rearLock: 0, surface: 'asphalt', bump: 0, wobble: 0, toppled: false, dragging: 0, parts: PARTS.map(() => 0), shed: [],
    kerbs: -1, kerbHit: 0, kerbSeq: 0, kerbPitch: 0, kerbPitchV: 0, kerbRoll: 0, kerbRollV: 0,
    tip: 0, tipRate: 0, overturned: false, overturnedFor: 0, standing: false, wheelAngle: 0,
  };
}

export const NO_INPUT: VehicleInput = { throttle: 0, steer: 0, handbrake: false, boost: false };

/**
 * Put a vehicle that has just been placed down on the ground there, tilted with the slope (as
 * stepVehicle keeps a moving one). createVehicle leaves y at 0, and a car parked at rest never
 * steps (it sleeps), so without this one parked on a hillside sat buried in it. Boats: the water.
 */
export function settleVehicle(v: VehicleState, city: City): void {
  v.vy = 0;
  v.airborne = false;
  if (v.spec.body === 'boat') {
    v.y = city.waterLevelAt(v.x, v.z) ?? v.y;
    v.slopeF = 0;
    v.slopeR = 0;
    return;
  }
  v.y = city.groundHeight(v.x, v.z);
  const g = city.gradient(v.x, v.z);
  const f = forward(v.heading);
  const r = right(v.heading);
  v.slopeF = g.gx * f.x + g.gz * f.z;
  v.slopeR = g.gx * r.x + g.gz * r.z;
}

// ---------------------------------------------------------------- spec helpers

/** Peak tyre friction coefficient. */
export function tireMu(s: VehicleSpec): number {
  return clamp(0.55 + s.grip * 0.05, 0.8, 1.25);
}

/** Maximum sustainable lateral acceleration (m/s^2). */
export function lateralLimit(s: VehicleSpec): number {
  return tireMu(s) * GRAVITY;
}

/** Realistic maximum braking deceleration (m/s^2): brakes are limited by the tyres. */
export function brakeDecel(s: VehicleSpec): number {
  return Math.min(s.brake * 0.45, tireMu(s) * GRAVITY);
}

export function drivetrain(s: VehicleSpec): Drivetrain {
  switch (s.kind) {
    case 'compact':
    case 'hatch':
    case 'sedan':
    case 'taxi':
    case 'van':
    case 'wagon':
    case 'minivan':
    case 'microcar':
      return 'fwd';
    case 'supercar':
    case 'suv':
    case 'swat':
    case 'guard':
    case 'tank':
    case 'buggy':
    case 'electric':
    case 'crossover':
    case 'offroad':
    case 'rally':
      return 'awd';
    default:
      return 'rwd';
  }
}

/** Peak tractive acceleration from the engine (m/s^2), before grip limits. */
function engineAccel(s: VehicleSpec): number {
  return s.accel * 0.55;
}

/** Engine power expressed per kg (W/kg): full accel up to ~35% of top speed. */
function powerPerKg(s: VehicleSpec): number {
  return engineAccel(s) * s.maxSpeed * 0.35;
}

/** Drag coefficient (per kg) chosen so drive force equals resistance at top speed. */
function dragPerKg(s: VehicleSpec): number {
  return Math.max(1e-5, (powerPerKg(s) / s.maxSpeed - ROLLING * GRAVITY) / (s.maxSpeed * s.maxSpeed));
}

const GEAR_TOPS = [0, 0.22, 0.38, 0.55, 0.72, 0.87, 1.05];

export function forwardSpeed(v: VehicleState): number {
  const f = forward(v.heading);
  return v.vx * f.x + v.vz * f.z;
}

export function speed(v: VehicleState): number {
  return Math.hypot(v.vx, v.vz);
}

/** Collision circles along the car's long axis (front, middle, back). */
/** collisionCircles written into `out` (reused objects); returns how many (2 or 3). */
export function collisionCirclesInto(v: VehicleState, out: { x: number; z: number; r: number }[]): number {
  const fx = Math.sin(v.heading);
  const fz = Math.cos(v.heading);
  // A car on its side or roof lies beside where it went over: the circles go where the body is
  // (they stayed on the old spot, so a car that rolled towards a wall slid half into it).
  let cx = v.x;
  let cz = v.z;
  let half = v.spec.width / 2;
  if (v.tip !== 0) {
    const rb = rolledBody(v);
    // left(h) = (cos h, -sin h)
    cx += fz * rb.off;
    cz -= fx * rb.off;
    half = rb.hw;
  }
  const r = half + 0.05;
  const off = Math.max(0, v.spec.length / 2 - r);
  out[0].x = cx + fx * off;
  out[0].z = cz + fz * off;
  out[0].r = r;
  out[1].x = cx - fx * off;
  out[1].z = cz - fz * off;
  out[1].r = r;
  if (off <= r * 0.8) return 2;
  out[2].x = cx;
  out[2].z = cz;
  out[2].r = r;
  return 3;
}

export function collisionCircles(v: VehicleState): { x: number; z: number; r: number }[] {
  const out = [{ x: 0, z: 0, r: 0 }, { x: 0, z: 0, r: 0 }, { x: 0, z: 0, r: 0 }];
  out.length = collisionCirclesInto(v, out);
  return out;
}

/**
 * The cross-slope that pushes the car sideways (rises to the right, positive). `v.slopeR` is the
 * hillside's (the renderer tilts the body by it). A road across a hillside here leans with the
 * hill (5-12%, far more than a real road's crossfall), and hands-off that pushed the player's car
 * into a steady turn downhill (about a degree every 2 s, metres of drift per 100 m): at motorway
 * speed on keyboard steering, an undamaged car swerved into the kerb. A real driver holds a
 * touch of steering against it without thinking; AI drivers do (`steerTowards`' slope hold), a
 * keyboard can't. So on paved ground the player's car is held straight; on loose ground (grass,
 * dirt, sand...) the hill still pushes it about. Police cars get the same rule, so a pursuer on the
 * camber handles exactly like the getaway car it chases (their slope hold then has nothing to hold).
 */
export function sideSlope(v: VehicleState): number {
  return (v.driver === 'player' || v.driver === 'police') && !SURFACES[v.surface].loose ? 0 : v.slopeR;
}

function yawInertia(s: VehicleSpec): number {
  return (s.mass * (s.length * s.length + s.width * s.width)) / 12;
}

// ------------------------------------------------------------------ dynamics

export function stepVehicle(v: VehicleState, input: VehicleInput, dt: number, city: City | null): void {
  v.impact = 0;
  v.jolt = 0;
  v.joltZone = null;
  // Tipping, or lying on its side or roof (rollover.ts): no drive, it just slides.
  if ((v.overturned || v.tip !== 0 || v.tipRate !== 0) && rollStep(v, dt)) {
    offWheels(v, dt, city);
    return;
  }
  if (!v.alive) {
    // Wrecks just slide to a stop.
    const k = Math.exp(-2.5 * dt);
    v.vx *= k;
    v.vz *= k;
    v.yawRate *= k;
    v.heading = wrapAngle(v.heading + v.yawRate * dt);
    // Sub-stepped like a running car, so a burning wreck rolling on can't pass through a wall.
    const sub = city ? Math.max(1, Math.ceil((Math.hypot(v.vx, v.vz) * dt) / 0.35)) : 1;
    for (let i = 0; i < sub; i++) {
      v.x += (v.vx * dt) / sub;
      v.z += (v.vz * dt) / sub;
      if (city) resolveWorld(v, city);
    }
    if (city) vertical(v, dt, city);
    return;
  }
  const s = v.spec;
  v.throttle = clamp(input.throttle, -1, 1);
  v.handbrake = input.handbrake;
  // Steering rack: quick at parking speeds, slower at speed.
  const sp0 = speed(v);
  const want = clamp(input.steer, -1, 1);
  if (v.driver === 'player' && v.spec.body !== 'bike') v.steer = playerSteer(v.steer, want, v.spec, sp0, dt);
  else {
    const rate = 4.5 / (1 + sp0 / 30);
    v.steer = moveTowards(v.steer, want, dt * (Math.abs(input.steer) > 0.01 ? rate : rate * 1.5));
  }

  const boost = input.boost && v.nitro > 0.02 && v.throttle > 0.1 && !v.airborne;
  v.boosting = boost;
  v.nitro = boost ? Math.max(0, v.nitro - dt * 0.25) : Math.min(1, v.nitro + dt * 0.05);
  v.shift = Math.max(0, v.shift - dt);
  if (v.driver === 'player' && usesFuel(s.kind)) v.fuel = Math.max(0, v.fuel - dt * fuelBurn(s, v.throttle, boost));
  // A holed tank drips whether the engine's running or not (a full tank lasts a few minutes).
  if (v.leak > 0 && usesFuel(s.kind)) v.fuel = Math.max(0, v.fuel - dt * 0.003 * v.leak);

  if (city && !v.airborne) {
    const g = city.gradient(v.x, v.z);
    const f = forward(v.heading);
    const r = right(v.heading);
    v.slopeF = g.gx * f.x + g.gz * f.z;
    v.slopeR = g.gx * r.x + g.gz * r.z;
  } else if (!city) {
    v.slopeF = 0;
    v.slopeR = 0;
  }
  // What the tyres are on: grip, drag and roughness (world/surface.ts).
  v.toppled = false;
  if (city && !v.airborne) v.surface = city.surfaceKind(v.x, v.z);
  else if (!city) v.surface = 'asphalt';
  const sg = surfaceFor(v.surface, s, city ? city.wetness : 0, city ? city.grip : 1);
  if (!v.airborne) {
    const h = dt / SUBSTEPS;
    for (let i = 0; i < SUBSTEPS; i++) tyreStep(v, h, boost, sg);
    roughGround(v, sg, dt);
  } else {
    v.yawRate *= Math.exp(-0.3 * dt);
    v.heading = wrapAngle(v.heading + v.yawRate * dt);
    v.wheelspin = false;
  }

  // Automatic gearbox (for sound / HUD, plus a short torque cut on upshifts).
  const fs = forwardSpeed(v);
  const frac = Math.abs(fs) / s.maxSpeed;
  // Upshift at the top of each gear, downshift only well below it (hysteresis).
  let gear = Math.max(1, v.gear);
  while (gear < GEAR_TOPS.length - 1 && frac > GEAR_TOPS[gear]) gear++;
  while (gear > 1 && frac < GEAR_TOPS[gear - 1] - 0.05) gear--;
  if (fs < -0.5) gear = -1;
  if (gear > v.gear && v.gear > 0 && v.throttle > 0.2) v.shift = 0.18;
  v.gear = gear;
  const lo = gear > 0 ? GEAR_TOPS[gear - 1] : 0;
  const hi = gear > 0 ? GEAR_TOPS[gear] : 0.15;
  const inGear = clamp((frac - lo) / Math.max(0.01, hi - lo), 0, 1);
  const targetRpm = v.wheelspin ? 6800 : 900 + inGear * 5600 * (gear > 0 ? 1 : 0.5) + (Math.abs(v.throttle) > 0.1 && fs < 1 ? 1500 : 0);
  v.rpm = damp(v.rpm, targetRpm, 10, dt);

  // Move in sub-steps so fast cars can't tunnel through thin walls.
  const travel = Math.hypot(v.vx, v.vz) * dt;
  const sub = city ? Math.max(1, Math.ceil(travel / 0.35)) : 1;
  for (let i = 0; i < sub; i++) {
    v.x += (v.vx * dt) / sub;
    v.z += (v.vz * dt) / sub;
    if (city && i < sub - 1) resolveWorld(v, city);
  }
  v.wheelSpin += (fs * dt) / 0.35;

  if (city) {
    vertical(v, dt, city);
    resolveWorld(v, city);
    kerbStep(v, city);
  }
  // Take last step's kerb bounce back out of the body tilt before working out the new one.
  v.pitch -= v.kerbPitch;
  v.roll -= v.kerbRoll;
  springKerb(v, dt);

  // Visual body tilt from weight transfer and cornering.
  // Positive pitch = nose down (dives under braking, squats under power); positive roll = left side up,
  // so a left-hander leans the body out to the right. Soft cars move further and settle slower.
  const latAcc = v.yawRate * fs;
  const soft = suspensionSoftness(s);
  const bodyRate = 8 / soft;
  v.pitch = damp(v.pitch, clamp(-v.ax * 0.008 * soft, -0.08 * soft, 0.08 * soft) + (v.airborne ? clamp(-v.vy * 0.012, -0.3, 0.3) : 0), bodyRate, dt);
  v.roll = damp(v.roll, s.body === 'bike' ? 0 : clamp(latAcc * 0.007 * soft, -0.08 * soft, 0.08 * soft), bodyRate, dt);
  if (v.bump !== 0) {
    // Rough ground rocks the body a little (deterministic, from the position).
    v.pitch += v.bump * 0.9 * surfaceNoise(v.x * 1.7 + 3.1, v.z * 1.7, 11);
    v.roll += v.bump * 1.2 * surfaceNoise(v.x * 1.7, v.z * 1.7 + 5.3, 12);
  }
  // Kerb bounce (kerbs.ts) rides on top; the damping above pulls it back out next step.
  v.pitch += v.kerbPitch;
  v.roll += v.kerbRoll;

  // Fire: heavily damaged cars start burning and eventually go up.
  if (v.health <= s.maxHealth * 0.15) v.burning += dt;
  if (v.burning > 7) destroy(v);
}

/** A car off its wheels slides to a stop on its side or roof (and can be shoved about). */
function offWheels(v: VehicleState, dt: number, city: City | null): void {
  v.throttle = 0;
  v.steer = 0;
  v.boosting = false;
  v.wheelspin = false;
  v.skidding = false;
  v.rpm = damp(v.rpm, v.alive && !v.overturned ? 6000 : 0, 3, dt);
  const sp = Math.hypot(v.vx, v.vz);
  // Metal on the road: about 0.6 g of friction (less while still tipping on two wheels).
  const decel = (v.overturned ? 6 : 3) * dt;
  const k = sp > decel ? (sp - decel) / sp : 0;
  v.vx *= k;
  v.vz *= k;
  v.yawRate *= Math.exp(-2.5 * dt);
  v.heading = wrapAngle(v.heading + v.yawRate * dt);
  const sub = city ? Math.max(1, Math.ceil((sp * dt) / 0.35)) : 1;
  for (let i = 0; i < sub; i++) {
    v.x += (v.vx * dt) / sub;
    v.z += (v.vz * dt) / sub;
    if (city) resolveWorld(v, city);
  }
  if (city) vertical(v, dt, city);
  v.pitch = damp(v.pitch, 0, 7, dt);
  v.roll = damp(v.roll, 0, 7, dt);
  v.kerbs = -1;
  if (v.alive && v.health <= v.spec.maxHealth * 0.15) v.burning += dt;
  if (v.alive && v.burning > 7) destroy(v);
}

/**
 * Lateral tyre force for a slip angle: linear up to the peak, then a sliding
 * tyre keeps most of its grip (SLIDE_GRIP of the peak once well past it), so a
 * big slide scrubs speed smoothly instead of grabbing or letting go.
 */
function lateralForce(C: number, alpha: number, max: number, slide = SLIDE_GRIP, span = 0): number {
  const lin = -C * alpha;
  const x = Math.abs(lin) / Math.max(1e-6, max);
  if (x <= 1 - span / 2) return lin;
  // Breakaway is gradual (the player's car: `span` = BREAK_SPAN): past (1 - span/2) of the peak the force
  // rounds over smoothly (a quadratic that meets the line with its slope) to the full peak at
  // (1 + span/2) x the peak slip angle, and only then falls towards the sliding grip. A car near the
  // limit squeals and drifts wide before it lets go. Traffic and police keep the sharp knee (span 0):
  // their driving was tuned on it.
  const top = 1 + span / 2;
  if (x < top) return -Math.sign(alpha) * max * (1 - ((top - x) * (top - x)) / (2 * span));
  const peak = (top * max) / Math.max(1e-6, C);
  const over = clamp((Math.abs(alpha) - peak) / SLIDE_SPAN, 0, 1);
  return -Math.sign(alpha) * max * (1 - (1 - slide) * over);
}

/**
 * Motorbikes ride on a lean model instead of the four-wheel tyre model (a short,
 * light bike on that model is twitchy and slides out). The bike turns at the
 * rate its steering asks for, capped by what the tyres can hold at this speed,
 * and leans into it with a short lag, so it never oversteers; the tyres then
 * kill any sideways motion as fast as grip allows. A locked rear wheel (the
 * handbrake) lowers the grip so you can still back it in. Sets v.yawRate and
 * returns the lateral acceleration (left positive).
 */
function bikeLateral(v: VehicleState, vF: number, vL: number, spd: number, delta: number, mu: number, lock: number, h: number): number {
  const latMax = mu * GRAVITY * (1 - 0.45 * lock);
  const wKin = (vF / v.spec.wheelBase) * Math.tan(delta);
  const wCap = (latMax * BIKE_LEAN_GRIP) / Math.max(2, spd);
  const wT = clamp(wKin, -wCap, wCap);
  v.yawRate += (wT - v.yawRate) * Math.min(1, h * BIKE_LEAN_RATE);
  return clamp(v.yawRate * vF - vL * 10, -latMax, latMax);
}

/** One tyre-model integration sub-step. */
/** Old cars and bikes: no stability control. */
const NO_ESC: ReadonlySet<string> = new Set(['muscle', 'bike', 'lowrider', 'buggy', 'hotrod', 'classic', 'scooter', 'chopper', 'rally']);

// ---------------------------------------------------------- the player's steering
// The player steers with keys (or a stick) and no feel through a wheel, so their car gets the help a
// driver's hands give: the rack winds on at a rate that suits the car, unwinds quicker than it winds on
// (self-centring), full lock at speed is what the tyres can use (no more ploughing on a locked-up
// front or snapping the tail round from one key press), the front wheels follow a slide a little on
// their own (counter-steer help) and a spin that isn't asked for (no handbrake) is calmed. Traffic and
// police steer with their own controllers and keep the plain rack.

/** How quick the steering rack is, by kind: light, short, grippy cars turn in sharply, heavy ones slowly. */
export function steerQuickness(s: VehicleSpec): number {
  return clamp(Math.pow(1500 / s.mass, 0.3) * Math.pow(2.8 / Math.max(2, s.wheelBase), 0.25) * Math.pow(s.grip / 10, 0.4), 0.6, 1.25);
}

/** The player's rack: winds on at `STEER_RATE` x quickness (slower at speed), unwinds `STEER_RETURN`x as fast. */
export const STEER_RATE = 5.5;
export const STEER_RETURN = 2.2;
export function playerSteer(cur: number, want: number, s: VehicleSpec, sp: number, dt: number): number {
  const rate = (STEER_RATE * steerQuickness(s)) / (1 + sp / 40);
  const back = rate * STEER_RETURN + 2;
  if (want * cur >= 0 && Math.abs(want) >= Math.abs(cur)) return moveTowards(cur, want, dt * rate);
  if (want * cur < 0) {
    // The other way: back to the centre quickly, then on at the winding rate.
    const c = moveTowards(cur, 0, dt * back);
    return c !== 0 ? c : moveTowards(0, want, dt * rate * 0.5);
  }
  return moveTowards(cur, want, dt * back);
}

/**
 * The most front-wheel angle (rad) the player's full lock gives at `spd`: the angle that holds a
 * corner at the tyres' limit (wheelbase x lateral limit / speed^2) plus most of the front tyres' peak
 * slip angle. Quick cars get a little more. Parking speeds keep the full rack.
 */
export function gripLock(s: VehicleSpec, mu: number, spd: number): number {
  const v2 = Math.max(4, spd * spd);
  return (s.wheelBase * mu * GRAVITY * 1.25) / v2 + (mu / 7) * (0.95 + 0.25 * steerQuickness(s));
}

/** Share of the body's slide angle the front wheels follow on their own (player's car). */
export const COUNTER_STEER = 0.6;
/** A yaw rate past this many times what the grip can turn the velocity is calmed (player, no handbrake). */
export const SPIN_GUARD = 1.25;
/** Yaw (rad/s per rad of slide, per second) drawing the player's nose back in line with a slide. */
export const SLIDE_RECOVER = 2.5;
/** How fast (1/s) that excess yaw is taken out once the rear wheels roll again. */
export const SPIN_GUARD_RATE = 6;

/** Body softness for the drawn pitch / roll (1 = a saloon; off-roaders wallow, sports cars are stiff). */
export function suspensionSoftness(s: VehicleSpec): number {
  switch (s.kind) {
    case 'offroad':
    case 'buggy':
      return 1.6;
    case 'lowrider':
    case 'classic':
    case 'limo':
      return 1.25;
    default:
  }
  switch (s.body) {
    case 'super':
    case 'coupe':
      return 0.75;
    case 'suv':
    case 'van':
    case 'pickup':
      return 1.3;
    case 'bus':
    case 'truck':
      return 1.15;
    default:
      return 1;
  }
}

/** Wheel angle (rad) one fully bent side adds at walking pace; scaled down with speed in tyreStep. */
export const DAMAGE_PULL = 0.06;
/** Most yaw rate (rad/s) one fully bent side asks for at any speed: a pull you feel, not a swerve. */
export const DAMAGE_PULL_YAW = 0.06;

function tyreStep(v: VehicleState, h: number, boost: boolean, sg: SurfaceGrip): void {
  const s = v.spec;
  const m = s.mass;
  const L = s.wheelBase;
  const a = L * 0.5; // CG to front axle
  const b = L * 0.5; // CG to rear axle
  const cgH = Math.max(0.45, s.height * 0.38);
  const mu = tireMu(s) * sg.mu;
  const f = forward(v.heading);
  const r = right(v.heading);
  let vF = v.vx * f.x + v.vz * f.z;
  let vL = -(v.vx * r.x + v.vz * r.z); // lateral, positive = left
  let w = v.yawRate; // positive = turning left

  // Steering: speed-sensitive so keyboard input stays controllable at speed.
  const spd = Math.hypot(vF, vL);
  const dmg = v.damage;
  // Bent suspension pulls to one side. Scaled down with speed like the steering lock (unscaled, one
  // side scrape made a sports car at 50 m/s yaw 5 deg and leave the lane in 2 s with no input): you
  // feel it, and a touch of counter-steer holds it straight.
  const steerScale = 1 / (1 + (spd * spd) / 700);
  // Also capped so the yaw it asks for is at most DAMAGE_PULL_YAW rad/s per unit of damage.
  const pull = (dmg.right - dmg.left) * Math.min(DAMAGE_PULL * steerScale, (DAMAGE_PULL_YAW * L) / Math.max(1, spd));
  const player = v.driver === 'player' && s.body !== 'bike';
  const rack = s.steerMax * steerScale;
  // The player's full lock at speed is what the tyres can use; with the handbrake pulled the full rack
  // comes back (you're throwing the car, not cornering it).
  const lockMax = player ? Math.min(rack, gripLock(s, mu, spd)) : rack;
  let delta = -v.steer * (lockMax + (rack - lockMax) * (player ? v.rearLock : 0)) + pull;
  // Slide angle of the body (+ = going left of where the nose points), forwards only.
  const beta = vF > 2 ? Math.atan2(vL, vF) : 0;
  if (player && beta !== 0) {
    // Counter-steer help: the front wheels follow the slide (fades in past ~2 deg, gone while the
    // handbrake holds the rear locked, so a handbrake turn still swings round).
    const on = clamp((Math.abs(beta) - 0.035) / 0.1, 0, 1) * clamp((spd - 4) / 4, 0, 1) * (1 - v.rearLock);
    delta = clamp(delta + beta * COUNTER_STEER * on, -s.steerMax, s.steerMax);
  }
  v.wheelAngle = delta;
  // Direction the wheels roll, smoothed through zero (a car sliding sideways has no
  // clear "forwards": hard sign flips there would make the forces chatter).
  const roll = clamp(vF / 0.5, -1, 1);

  // Axle loads with longitudinal weight transfer.
  const transfer = (m * v.ax * cgH) / L;
  const Nf = Math.max(m * GRAVITY * 0.15, (m * GRAVITY * b) / L - transfer);
  const Nr = Math.max(m * GRAVITY * 0.15, (m * GRAVITY * a) / L + transfer);

  // Handbrake: the rear wheels lock quickly and unlock progressively (grip comes back
  // over a few tenths of a second, so letting go mid-drift doesn't snap the car straight).
  v.rearLock = v.handbrake ? Math.min(1, (v.rearLock || 0) + h / 0.08) : Math.max(0, (v.rearLock || 0) - h / 0.3);
  const lock = v.rearLock;
  const parked = v.handbrake && spd <= 0.3;

  // ---- Longitudinal forces.
  const dt = drivetrain(s);
  // A smashed front end means a damaged engine; an empty tank means no engine at all.
  const power = v.fuel <= 0 && usesFuel(s.kind) ? 0 : 1 - 0.6 * dmg.front;
  // Sliding sideways (or spun round): the pedals act on the wheels, they don't pick a gear.
  const sideways = spd > 3 && Math.abs(vL) > Math.abs(vF);
  let Fdrive = 0;
  let Fbrake = 0;
  if (v.throttle > 0.01) {
    if (vF < -0.4) Fbrake = brakeDecel(s) * m * v.throttle;
    else if (v.shift <= 0) {
      // Nitro = more power (it can't add grip, so it shines once you're rolling).
      const pw = powerPerKg(s) * (boost ? 1 + s.boostAccel / 20 : 1);
      const tractive = Math.min(engineAccel(s) * (boost ? 1.25 : 1), pw / Math.max(1, Math.abs(vF)));
      Fdrive = m * tractive * v.throttle * power;
    }
  } else if (v.throttle < -0.01) {
    if (vF > 0.4 || sideways) Fbrake = brakeDecel(s) * m * -v.throttle;
    else if (vF > -s.reverseMax) Fdrive = m * engineAccel(s) * 0.45 * v.throttle * power; // reverse gear
  }
  // Stability control (modern cars): cut power when the car starts sliding sideways.
  // Old cars and bikes have no stability control.
  const hasEsc = !NO_ESC.has(s.kind);
  // The player's car gets a sport setting: a slide of up to ~11 degrees keeps full power (a drift can be
  // held on the throttle; its spin guard and counter-steer help catch the rest).
  if (hasEsc && !v.handbrake && Fdrive > 0 && Math.abs(vF) > 5 && Math.abs(vL) / Math.abs(vF) > (player ? 0.2 : 0.1)) Fdrive *= player ? 0.3 : 0.25;
  const drivenN = dt === 'fwd' ? Nf : dt === 'rwd' ? Nr : Nf + Nr;
  let wheelspin = false;
  if (Math.abs(Fdrive) > mu * drivenN) {
    // Modern cars have traction control; muscle cars and bikes let you spin them up.
    // (Motorbikes get it too: a power slide on two wheels is a crash, not fun.)
    const tc = s.kind !== 'muscle' && s.kind !== 'lowrider';
    Fdrive = Math.sign(Fdrive) * mu * drivenN * (tc ? 0.97 : 0.85);
    wheelspin = !tc || Math.abs(vF) < 3;
  }
  // Split drive / brake forces per axle.
  let FxF = dt === 'fwd' ? Fdrive : dt === 'awd' ? Fdrive * 0.4 : 0;
  let FxR = dt === 'rwd' ? Fdrive : dt === 'awd' ? Fdrive * 0.6 : 0;
  FxF -= Fbrake * 0.62 * roll;
  FxR -= Fbrake * 0.38 * roll;
  if (parked) {
    vF = 0;
    FxF = 0;
    FxR = 0;
  }
  // Locked rear wheels slide: friction opposes the contact patch's motion (mostly
  // along the wheel, less across it), whichever way the car is pointing.
  const vrL = vL - w * b;
  const vr = Math.max(0.5, Math.hypot(vF, vrL));
  if (lock > 0 && !parked) FxR += ((-LOCK_LONG * mu * Nr * vF) / vr - FxR) * lock;
  FxF = clamp(FxF, -mu * Nf, mu * Nf);
  FxR = clamp(FxR, -mu * Nr, mu * Nr);

  // ---- Lateral forces from slip angles, limited by the friction circle.
  // Slip angles are ill-defined near a standstill, so parking speeds blend into a
  // kinematic model. The blend goes by the car's total speed, never the forward
  // speed alone: a car sliding sideways or backwards keeps its momentum and the
  // tyres scrub it off (the old forward-speed test zeroed a sideways slide at once).
  const kin = clamp((KIN_HI - spd) / (KIN_HI - KIN_LO), 0, 1);
  let FyF = 0;
  let FyR = 0;
  const bike = s.body === 'bike';
  if (bike) {
    FyR = bikeLateral(v, vF, vL, spd, delta, mu * (1 - 0.32 * ((v.flats & 1 ? 1 : 0) + (v.flats & 4 ? 1 : 0)) / 2), lock, h) * m - FxF * Math.sin(delta);
    w = v.yawRate;
  } else if (kin < 1) {
    const vLat = Math.max(0.5, Math.abs(vF));
    const af = Math.atan2(vL + w * a, vLat) - delta * clamp(vF / 2, -1, 1);
    const ar = Math.atan2(vL - w * b, vLat);
    // Burst tyres: a rim on the road has little grip and a soft, vague response.
    const flatF = (v.flats & 1 ? 1 : 0) + (v.flats & 2 ? 1 : 0);
    const flatR = (v.flats & 4 ? 1 : 0) + (v.flats & 8 ? 1 : 0);
    const Cf = Nf * 7 * (1 - 0.3 * flatF);
    const Cr = Nr * 7.5 * (1 - 0.3 * flatR);
    const maxF = Math.sqrt(Math.max(0, (mu * Nf) ** 2 - FxF * FxF)) * (1 - 0.32 * flatF);
    let maxR = Math.sqrt(Math.max(0, (mu * Nr) ** 2 - FxR * FxR)) * (1 - 0.32 * flatR);
    if (wheelspin && dt !== 'fwd') maxR *= 0.55;
    const span = player ? BREAK_SPAN : 0;
    FyF = lateralForce(Cf, af, maxF, sg.slide, span);
    FyR = lateralForce(Cr, ar, maxR, sg.slide, span);
    if (lock > 0 && !parked) FyR += (((-LOCK_LAT * mu * Nr * vrL) / vr) * (1 - 0.32 * flatR) - FyR) * lock;
    FyF *= 1 - kin;
    FyR *= 1 - kin;
  }
  if (kin > 0 && !bike) {
    const wKin = (vF / L) * Math.tan(delta);
    w += (wKin - w) * Math.min(1, h * 12 * kin);
    // Sideways creep dies out, but no faster than the tyres can grip.
    vL -= Math.sign(vL) * Math.min(Math.abs(vL) * 12 * h, mu * GRAVITY * h) * kin;
  }

  // ---- Resistances.
  const drag = dragPerKg(s) * m;
  const nFlat = (v.flats & 1 ? 1 : 0) + (v.flats & 2 ? 1 : 0) + (v.flats & 4 ? 1 : 0) + (v.flats & 8 ? 1 : 0);
  // Soft ground: more rolling resistance, and the wheels sink in and plough (sand eats top speed).
  const Fres = -drag * vF * Math.abs(vF) - (ROLLING + 0.07 * nFlat + sg.roll + v.dragging) * m * GRAVITY * Math.sign(vF) * Math.min(1, Math.abs(vF)) - sg.soft * m * vF;
  if (sg.soft > 0) vL -= vL * Math.min(1, sg.soft * 2 * h);
  // The car squirms on loose ground (deterministic noise from the position).
  if (sg.wander > 0 && spd > 1) w += sg.wander * surfaceNoise(v.x * 0.6 + 7.7, v.z * 0.6, 21) * Math.min(1.5, spd / 8) * h * 2;
  // A flat on one side drags the car towards it.
  const flatPull = (v.flats & 1 ? 1 : 0) + (v.flats & 4 ? 0.5 : 0) - (v.flats & 2 ? 1 : 0) - (v.flats & 8 ? 0.5 : 0);
  if (flatPull !== 0) w += flatPull * 0.35 * Math.min(1, Math.abs(vF) / 12) * Math.sign(vF) * h;

  // ---- Integrate in the body frame (with rotating-frame terms).
  const cd = Math.cos(delta);
  const sd = Math.sin(delta);
  const Fx = FxF * cd - FyF * sd + FxR + Fres;
  const Fy = FxF * sd + FyF * cd + FyR;
  // Gravity along the hill: climbing slows you, descending speeds you up.
  const gF = -GRAVITY * v.slopeF / Math.sqrt(1 + v.slopeF * v.slopeF);
  const sR = sideSlope(v);
  const gL = GRAVITY * sR / Math.sqrt(1 + sR * sR); // rises to the right pushes you left
  const axl = Fx / m + (parked ? 0 : gF);
  vF += (axl + w * vL) * h;
  vL += (Fy / m + gL * (1 - kin) - w * vF) * h;
  if (!bike) w += (((a * (FyF * cd + FxF * sd) - b * FyR) / yawInertia(s)) * (1 - kin)) * h;
  // Light yaw damping (tyre self-aligning, suspension).
  w *= Math.exp(-0.4 * h);
  if (player && v.rearLock < 1 && beta !== 0 && w * beta < 0 && kin < 1) {
    // Spin guard: yawing further into a slide well past what the grip can turn the car's path is
    // eased back (a slide you can hold and catch; a spin needs the handbrake).
    const wCap = (SPIN_GUARD * mu * GRAVITY) / Math.max(5, spd);
    if (Math.abs(w) > wCap) w -= Math.sign(w) * (Math.abs(w) - wCap) * Math.min(1, SPIN_GUARD_RATE * (1 - v.rearLock) * h);
  }
  if (player && beta !== 0 && kin < 1) {
    // Slide recovery: the nose is drawn back towards where the car is going, fully while counter-
    // steering, half with the wheel straight, not at all with full lock into the turn (so a drift can
    // be held on the throttle and steering, and let go of to straighten up). Never with the handbrake on.
    const counter = -v.steer * Math.sign(beta);
    const help = counter >= 0 ? 0.5 + 0.5 * counter : 0.5 * (1 + counter);
    w += beta * SLIDE_RECOVER * help * (1 - v.rearLock) * clamp((spd - 4) / 4, 0, 1) * h;
  }
  if (Math.abs(v.throttle) < 0.01 && !v.handbrake && Math.abs(vF) < 0.25 && Math.abs(vL) < 0.5) vF = 0;

  v.ax = damp(v.ax, axl, 20, h);
  v.yawRate = w;
  v.heading = wrapAngle(v.heading + w * h);
  const nf = forward(v.heading);
  const nr = right(v.heading);
  v.vx = nf.x * vF - nr.x * vL;
  v.vz = nf.z * vF - nr.z * vL;
  v.slip = -vL;
  v.wheelspin = wheelspin;
  v.skidding = Math.abs(vL) > 2.2 || (v.handbrake && spd > 4) || (wheelspin && Math.abs(vF) < 15) || (Fbrake > 0 && Math.abs(vF) > 12 && Fbrake > mu * (Nf + Nr) * 0.95);
}

/**
 * Rough ground: a deterministic ride jitter for the renderer, and bikes wobbling in soft
 * ground: crawl through sand (or mud) and the front wheel digs in; keep it up and you go over.
 */
function roughGround(v: VehicleState, sg: SurfaceGrip, dt: number): void {
  const sp = speed(v);
  v.bump = sg.bump > 0 ? sg.bump * surfaceNoise(v.x * 2.3, v.z * 2.3, 7) * Math.min(1, sp / 8) : 0;
  if (v.spec.body !== 'bike') return;
  const soft = v.surface === 'sand' || v.surface === 'mud' || v.surface === 'water';
  if (soft && sp > 0.4 && sp < BIKE_SAND_SAFE) {
    // The slower you go the worse it gets; steering hard makes it worse.
    v.wobble += dt * (0.32 * (1 - sp / BIKE_SAND_SAFE) + Math.abs(v.steer) * 0.12);
    // The bars shake.
    v.yawRate += surfaceNoise(v.x * 3, v.z * 3, 31) * v.wobble * 2.5 * dt;
    if (v.wobble >= 1) {
      v.wobble = 0;
      v.toppled = true;
      v.vx *= 0.3;
      v.vz *= 0.3;
    }
  } else v.wobble = Math.max(0, v.wobble - dt * (soft ? 0.25 : 0.8));
}

/** Bikes in sand are safe above this speed (m/s); slower, they wobble and can go over. */
export const BIKE_SAND_SAFE = 6;

/** Ground following, crests (airtime) and hard landings. */
function vertical(v: VehicleState, dt: number, city: City): void {
  const g = city.groundHeight(v.x, v.z);
  if (!v.airborne) {
    // Stay planted only if gravity can pull the car down as fast as the road falls away
    // (crest a steep hill fast enough and you fly).
    const follow = (g - v.y) / dt;
    if (g - v.y > 1.5 || follow >= v.vy - AIR_GRAVITY * dt * 1.15 || g >= v.y - 0.05) {
      // Upward speed from the ground can't exceed what driving up a steep slope gives
      // (a car bumping onto a ramp edge from the side must not be catapulted).
      const maxUp = speed(v) * 0.45 + 1;
      v.vy = clamp(follow, -40, maxUp);
      v.y = g;
    } else {
      v.airborne = true;
      v.airTime = 0;
    }
  }
  if (v.airborne) {
    v.airTime += dt;
    v.vy -= AIR_GRAVITY * dt;
    v.y += v.vy * dt;
    if (v.y <= g) {
      const landing = -v.vy;
      v.y = g;
      v.vy = 0;
      v.airborne = false;
      // Land going sideways and the tyres dig in: it can go over.
      const rr = right(v.heading);
      const lat = v.vx * rr.x + v.vz * rr.z;
      if (Math.abs(lat) > 5) rollKick(v, lat * 0.7);
      if (landing > 8) {
        crashDamage(v, (landing - 8) * 2.5);
        v.jolt = Math.max(v.jolt, landing * 0.6);
        v.joltZone = v.joltZone ?? 'front';
        // Bottoming out scrubs speed.
        v.vx *= 0.93;
        v.vz *= 0.93;
      }
    }
  }
}

/** Land vehicles can go this far (m) out past the coast line: into the bay, where they sink (sim.stepSinking). */
export const CAR_SEA_REACH = 8;

function resolveWorld(v: VehicleState, city: City): void {
  const r = v.spec.width / 2;
  const c = city.clampToBounds(v.x, v.z, r, CAR_SEA_REACH);
  if (c.hitX) {
    const nx = c.x < v.x ? -1 : 1;
    v.x = c.x;
    mapEdge(v, nx, 0, r, nx > 0); // (nx < 0: the coast: you stop at the waterline, not steered along the beach)
  }
  if (c.hitZ) {
    const nz = c.z < v.z ? -1 : 1;
    v.z = c.z;
    mapEdge(v, 0, nz, r);
  }
  // (Runs for every car every sub-step: no closure or circle arrays allocated here.)
  const top = v.tip !== 0 ? rolledBody(v).top : v.spec.height;
  for (let iter = 0; iter < 2; iter++) {
    const n = collisionCirclesInto(v, worldCircles);
    for (let k = 0; k < n; k++) {
      const circ = worldCircles[k];
      worldV = v;
      worldCirc = circ;
      city.forEachSolidNear(circ.x, circ.z, circ.r + 1, v.y + 0.25, v.y + top, worldHit, v.spec.width > 1);
    }
  }
  worldV = null;
  worldCirc = null;
}

/** Share of the speed along the edge scrubbed per sub-step while pressed against it. */
const EDGE_SCRUB = 0.006;
/** Most the heading is turned along the edge per sub-step (rad). */
const EDGE_TURN = 0.012;

/**
 * The invisible map edge (inward normal nx, nz): a soft boundary at any speed, never a wall. The
 * velocity into it is taken away (no bounce, no damage, no jolt), speed along it is scrubbed gently
 * and the vehicle is turned along it (not at the coast), so pushing at it just slides you along.
 */
function mapEdge(v: VehicleState, nx: number, nz: number, _r: number, turn = true): void {
  const vn = -(v.vx * nx + v.vz * nz); // closing speed (positive = into the edge)
  if (vn > 0) {
    v.vx += vn * nx;
    v.vz += vn * nz;
  }
  v.vx *= 1 - EDGE_SCRUB;
  v.vz *= 1 - EDGE_SCRUB;
  // Turn along the edge (whichever way along it is nearer the current heading), never into it.
  const fx = Math.sin(v.heading);
  const fz = Math.cos(v.heading);
  const into = -(fx * nx + fz * nz);
  if (turn && into > 0.02) {
    // Tangent directions: (nz, -nx) and (-nz, nx); pick the one the nose is closer to.
    const s = fx * nz - fz * nx >= 0 ? 1 : -1;
    const d = wrapAngle(Math.atan2(s * nz, -s * nx) - v.heading);
    v.heading += clamp(d, -EDGE_TURN, EDGE_TURN);
    v.yawRate *= 0.9;
  }
}

const worldCircles = [{ x: 0, z: 0, r: 0 }, { x: 0, z: 0, r: 0 }, { x: 0, z: 0, r: 0 }];
let worldV: VehicleState | null = null;
let worldCirc: { x: number; z: number; r: number } | null = null;
/** resolveWorld's per-solid test (module-level so it isn't re-created per call). */
function worldHit(b: { box: AABB }): void {
  const v = worldV!;
  const circ = worldCirc!;
  const hit = circleVsAABB(circ.x, circ.z, circ.r, b.box);
  if (!hit.hit) return;
  v.x += hit.px;
  v.z += hit.pz;
  circ.x += hit.px;
  circ.z += hit.pz;
  impactAt(v, circ.x - hit.nx * circ.r, circ.z - hit.nz * circ.r, hit.nx, hit.nz);
}

/** Cross term used for 2D rigid-body impulses in our yaw convention. */
function cross(rx: number, rz: number, nx: number, nz: number): number {
  return rz * nx - rx * nz;
}

/** Which damage zone a world-space contact point lies in. */
export function zoneAt(v: VehicleState, px: number, pz: number): keyof DamageZones {
  const f = forward(v.heading);
  const r = right(v.heading);
  const lf = (px - v.x) * f.x + (pz - v.z) * f.z;
  const lr = (px - v.x) * r.x + (pz - v.z) * r.z;
  if (lf > v.spec.length * 0.22) return 'front';
  if (lf < -v.spec.length * 0.22) return 'rear';
  return lr > 0 ? 'right' : 'left';
}

/**
 * Impact against an immovable surface at contact point p with normal n (pointing into the car).
 * Exported for rooted street furniture (knockdown.ts): a tree or a signal pole is a wall to a car.
 */
export function impactAt(v: VehicleState, px: number, pz: number, nx: number, nz: number): void {
  const rx = px - v.x;
  const rz = pz - v.z;
  const k = cross(rx, rz, nx, nz);
  // Velocity of the contact point (linear + rotational).
  const vn = v.vx * nx + v.vz * nz + v.yawRate * k;
  if (vn >= 0) return;
  const I = yawInertia(v.spec);
  const m = v.spec.mass;
  const e = 0.15;
  const j = (-(1 + e) * vn) / (1 / m + (k * k) / I);
  v.vx += (j / m) * nx;
  v.vz += (j / m) * nz;
  v.yawRate += (j * k) / I;
  // Scraping along the wall bleeds speed.
  const fr = Math.min(1, -vn / 30);
  v.vx *= 1 - fr * 0.35;
  v.vz *= 1 - fr * 0.35;
  const impact = -vn;
  v.impact = Math.max(v.impact, impact);
  const zone = zoneAt(v, px, pz);
  if (impact > v.jolt) {
    v.jolt = impact;
    v.joltZone = zone;
  }
  if (impact > 4) {
    crashDamage(v, (impact - 4) * 2.4);
    partsImpact(v, px, pz, impact);
    v.damage[zone] = Math.min(1, v.damage[zone] + (impact - 4) * 0.035);
  }
}

export function damage(v: VehicleState, amount: number): void {
  if (!v.alive) return;
  v.health = Math.max(0, v.health - amount);
  if (v.health <= 0) destroy(v);
}

/**
 * Crash damage never blows a car up on the spot: a wreck is left at 1 health,
 * catches fire (see the burning timer) and goes up a few seconds later, so
 * whoever is inside has time to get out. Explosives still use `damage`.
 */
export function crashDamage(v: VehicleState, amount: number): void {
  if (!v.alive || amount <= 0) return;
  v.health = Math.max(Math.min(v.health, 1), v.health - amount);
}

export function destroy(v: VehicleState): void {
  if (!v.alive) return;
  v.alive = false;
  v.health = 0;
  v.siren = false;
  v.vy = 7;
  v.airborne = true;
}

/**
 * Vehicle vs vehicle collision: rigid-body impulse at each contact (so a hit
 * on the rear quarter spins the other car - a PIT works for real). Returns the
 * closing speed at impact (0 if no contact).
 */
export function collideVehicles(a: VehicleState, b: VehicleState): number {
  if (Math.abs(a.y - b.y) > 1.6) return 0;
  let maxImpact = 0;
  // Each car's total change of velocity over all the contacts in this hit (a car's side meets
  // a bike's two circles: the shove is split between them, but the rider feels all of it).
  let dax = 0;
  let daz = 0;
  let dbx = 0;
  let dbz = 0;
  let za: keyof DamageZones | null = null;
  let zb: keyof DamageZones | null = null;
  let bestJ = 0;
  // Lever arms from each body's centre: a car that has rolled lies beside v.x / v.z (rollover.ts).
  const oa = a.tip !== 0 ? rolledBody(a).off : 0;
  const ob = b.tip !== 0 ? rolledBody(b).off : 0;
  const acx = a.x + Math.cos(a.heading) * oa;
  const acz = a.z - Math.sin(a.heading) * oa;
  const bcx = b.x + Math.cos(b.heading) * ob;
  const bcz = b.z - Math.sin(b.heading) * ob;
  for (const ca of collisionCircles(a)) {
    for (const cb of collisionCircles(b)) {
      const dx = cb.x - ca.x;
      const dz = cb.z - ca.z;
      const rr = ca.r + cb.r;
      const d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-9) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d; // from a to b
      const nz = dz / d;
      const pen = rr - d;
      const ma = a.spec.mass;
      const mb = b.spec.mass;
      a.x -= nx * pen * (mb / (ma + mb));
      a.z -= nz * pen * (mb / (ma + mb));
      b.x += nx * pen * (ma / (ma + mb));
      b.z += nz * pen * (ma / (ma + mb));
      // Contact point halfway between the surfaces.
      const px = ca.x + nx * (ca.r - pen / 2);
      const pz = ca.z + nz * (ca.r - pen / 2);
      const ka = cross(px - acx, pz - acz, nx, nz);
      const kb = cross(px - bcx, pz - bcz, nx, nz);
      const va = a.vx * nx + a.vz * nz + a.yawRate * ka;
      const vb = b.vx * nx + b.vz * nz + b.yawRate * kb;
      const rel = vb - va;
      if (rel >= 0) continue;
      const Ia = yawInertia(a.spec);
      const Ib = yawInertia(b.spec);
      const e = 0.2;
      const j = (-(1 + e) * rel) / (1 / ma + 1 / mb + (ka * ka) / Ia + (kb * kb) / Ib);
      a.vx -= (j / ma) * nx;
      a.vz -= (j / ma) * nz;
      dax -= (j / ma) * nx;
      daz -= (j / ma) * nz;
      dbx += (j / mb) * nx;
      dbz += (j / mb) * nz;
      if (j > bestJ) {
        bestJ = j;
        za = zoneAt(a, px, pz);
        zb = zoneAt(b, px, pz);
      }
      a.yawRate -= (j * ka) / Ia;
      b.vx += (j / mb) * nx;
      b.vz += (j / mb) * nz;
      b.yawRate += (j * kb) / Ib;
      // A big enough shove in the side can roll a tall vehicle over (rollover.ts).
      const ra = right(a.heading);
      const rb = right(b.heading);
      rollKick(a, (-j / ma) * (nx * ra.x + nz * ra.z));
      rollKick(b, (j / mb) * (nx * rb.x + nz * rb.z));
      const impact = -rel;
      if (impact > maxImpact) {
        maxImpact = impact;
        if (impact > 5) {
          const pza = zoneAt(a, px, pz);
          const pzb = zoneAt(b, px, pz);
          partsImpact(a, px, pz, impact, Math.min(1.5, Math.sqrt(mb / ma)));
          partsImpact(b, px, pz, impact, Math.min(1.5, Math.sqrt(ma / mb)));
          a.damage[pza] = Math.min(1, a.damage[pza] + (impact - 5) * 0.03 * (mb / ma) ** 0.5);
          b.damage[pzb] = Math.min(1, b.damage[pzb] + (impact - 5) * 0.03 * (ma / mb) ** 0.5);
        }
      }
    }
  }
  // Each car feels a jolt equal to its own change in velocity (zone: where the biggest shove landed).
  const dva = Math.hypot(dax, daz);
  const dvb = Math.hypot(dbx, dbz);
  if (za && dva > a.jolt) (a.jolt = dva), (a.joltZone = za);
  if (zb && dvb > b.jolt) (b.jolt = dvb), (b.joltZone = zb);
  if (maxImpact > 5) {
    crashDamage(a, (maxImpact - 5) * 1.8 * Math.sqrt(b.spec.mass / a.spec.mass));
    crashDamage(b, (maxImpact - 5) * 1.8 * Math.sqrt(a.spec.mass / b.spec.mass));
  }
  a.impact = Math.max(a.impact, maxImpact);
  b.impact = Math.max(b.impact, maxImpact);
  return maxImpact;
}

/**
 * AI driver: reach a target point at a target speed. Steering asks for a yaw
 * rate the tyres can actually deliver at this speed, converts it to a wheel
 * angle, and counter-steers any slide, so AI cars drive smoothly instead of
 * sawing at full lock.
 */
export function steerTowards(v: VehicleState, tx: number, tz: number, targetSpeed: number): VehicleInput {
  const s = v.spec;
  const desired = Math.atan2(tx - v.x, tz - v.z);
  const err = wrapAngle(desired - v.heading);
  const vf = forwardSpeed(v);
  if (Math.abs(err) > 1.75 && vf > 6) {
    // Target well behind at speed: brake first, then turn around.
    return { throttle: -1, steer: err > 0 ? -1 : 1, handbrake: false, boost: false };
  }
  if (Math.abs(err) > 1.75 && vf < 6) {
    // Back up with opposite lock to swing the nose round.
    return { throttle: -0.7, steer: err > 0 ? 1 : -1, handbrake: false, boost: false };
  }
  const sp = Math.max(2, Math.abs(vf));
  const yawMax = (lateralLimit(s) * 0.7) / sp;
  const yawWant = clamp(err * 2.2, -yawMax, yawMax);
  // Wheel angle for that yaw rate (left positive), then into steering input (right positive).
  const delta = Math.atan((s.wheelBase * yawWant) / sp);
  const effMax = s.steerMax / (1 + (sp * sp) / 700);
  const slideAngle = Math.atan2(-v.slip, sp); // velocity direction relative to the nose (left positive)
  // Hold a little steering into a cross-slope (gravity pushes the car downhill sideways), as much as
  // the slope really pushes this car (`sideSlope`: none for a police car on paved ground).
  const sR = sideSlope(v);
  const slopeHold = (sR / Math.sqrt(1 + sR * sR)) / 3.5;
  const steer = clamp(-(delta + slideAngle * 0.8) / effMax + slopeHold / effMax, -1, 1);
  const cornerSlow = 1 - Math.min(0.6, Math.abs(err) * 0.5);
  const want = targetSpeed * cornerSlow;
  let throttle = clamp((want - vf) * 0.5, -1, 1);
  // Feel a slide: lift off and let the tyres bite again.
  if (Math.abs(v.slip) > 1.2) throttle = Math.min(throttle, Math.abs(v.slip) > 3.5 ? -0.3 : 0.15);
  return { throttle, steer, handbrake: false, boost: false };
}
