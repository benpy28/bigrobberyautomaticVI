/**
 * Boats: a hull on water, not wheels on tarmac. Pure: no Three.js, no DOM.
 *
 * Thrust pushes along the hull; the rudder only bites with water flowing
 * past it (no turning on the spot); the hull slides sideways and slows
 * through drag; waves rock it. The shoreline is a hard edge.
 */
import { clamp, forward, right, wrapAngle } from '../core/math';
import type { City } from '../world/city';
import type { VehicleInput, VehicleState } from './vehicle';

export const WATER_Y = -0.25;

export function isBoat(v: VehicleState): boolean {
  return v.spec.body === 'boat';
}

/** Hitting a quay or the shore faster than this (m/s) damages the hull. */
export const BOAT_CRASH_SPEED = 6;
/** What hitting the shore at `speed` m/s feels like inside (a crash jolt, as for cars: a hull gives a little). */
export function boatJolt(speed: number): number {
  return speed * 0.7;
}

/**
 * The hull takes `amount`: at nothing left it's smashed and sinks (no fireball: only a blast or
 * fire blows a boat up). Returns true if it just went down.
 */
export function holeHull(v: VehicleState, amount: number): boolean {
  if (!v.alive || amount <= 0) return false;
  v.health = Math.max(0, v.health - amount);
  if (v.health > 0) return false;
  v.alive = false;
  v.siren = false;
  return true;
}

export function stepBoat(v: VehicleState, input: VehicleInput, dt: number, city: City, time: number, rough = 0): void {
  v.impact = 0;
  v.jolt = 0;
  const s = v.spec;
  if (!v.alive) {
    // Sinking.
    v.vx *= Math.exp(-1.5 * dt);
    v.vz *= Math.exp(-1.5 * dt);
    v.y = Math.max(WATER_Y - 3, v.y - dt * 0.5);
    return;
  }
  v.throttle = clamp(input.throttle, -1, 1);
  v.steer += (clamp(input.steer, -1, 1) - v.steer) * Math.min(1, dt * 4);
  const f = forward(v.heading);
  const r = right(v.heading);
  let vF = v.vx * f.x + v.vz * f.z;
  let vR = v.vx * r.x + v.vz * r.z;
  // Thrust and drag along the hull, strong drag sideways.
  // Rough water (rain on the bay: `waterRoughness`) slows you: up to a fifth off the top speed out there.
  const open = (city.waterLevelAt(v.x, v.z) ?? WATER_Y) === WATER_Y;
  const top = s.maxSpeed * (1 - (open ? 0.2 : 0.05) * rough);
  const thrust = v.throttle > 0 ? s.accel * v.throttle * (1 - Math.max(0, vF) / top) : v.throttle * (vF > 0 ? s.brake + 2 : s.accel * 0.5);
  if (!(v.fuel <= 0)) vF += thrust * dt;
  vF -= vF * 0.18 * dt;
  if (v.throttle < 0 && vF < -s.reverseMax) vF = -s.reverseMax;
  vR -= vR * 2.2 * dt;
  // Rudder: turning needs water flowing past it. Steer +1 = right = heading down.
  const flow = clamp(Math.abs(vF) / 6, 0, 1);
  v.yawRate = -v.steer * s.steerMax * flow * Math.sign(vF || 1) * 1.1;
  v.heading = wrapAngle(v.heading + v.yawRate * dt);
  // The stern kicks out a little in a turn.
  vR += -v.yawRate * vF * 0.08 * dt;
  const f2 = forward(v.heading);
  const r2 = right(v.heading);
  v.vx = f2.x * vF + r2.x * vR;
  v.vz = f2.z * vF + r2.z * vR;
  // Move, but only onto water: quays and the shoreline are hard edges (slide along them).
  const sp = Math.hypot(v.vx, v.vz);
  const hull = Math.min(s.width / 2, 1.2);
  const wet = (x: number, z: number) => {
    // The bow, the stern and both sides must all be over water.
    const fx = forward(v.heading);
    const L = s.length / 2 - 0.3;
    return city.waterLevelAt(x + fx.x * L, z + fx.z * L) !== null && city.waterLevelAt(x - fx.x * L, z - fx.z * L) !== null
      && city.waterLevelAt(x + fx.z * hull, z - fx.x * hull) !== null && city.waterLevelAt(x - fx.z * hull, z + fx.x * hull) !== null;
  };
  const nx = v.x + v.vx * dt;
  const nz = v.z + v.vz * dt;
  if (wet(nx, nz)) {
    v.x = nx;
    v.z = nz;
  } else {
    if (sp > BOAT_CRASH_SPEED) {
      v.impact = sp;
      v.jolt = boatJolt(sp);
      v.joltZone = 'front';
      holeHull(v, (sp - BOAT_CRASH_SPEED) * 3);
    }
    if (wet(nx, v.z)) {
      v.x = nx;
      v.vz *= -0.2;
    } else if (wet(v.x, nz)) {
      v.z = nz;
      v.vx *= -0.2;
    } else {
      v.vx *= -0.2;
      v.vz *= -0.2;
    }
  }
  // Riding the swell (calmer on the canals).
  const level = city.waterLevelAt(v.x, v.z) ?? WATER_Y;
  const swell = (level === WATER_Y ? 0.12 : 0.03) * (1 + (level === WATER_Y ? 2.5 : 0.5) * rough);
  v.y = level + Math.sin(time * 1.3 + v.x * 0.05) * swell;
  v.pitch = Math.sin(time * 1.1 + v.z * 0.07) * 0.04 - clamp(vF / s.maxSpeed, -0.2, 1) * 0.08;
  v.roll = Math.sin(time * 0.9 + v.x * 0.03) * 0.05 + clamp(v.yawRate * vF * 0.02, -0.15, 0.15);
  v.slopeF = 0;
  v.slopeR = 0;
  v.airborne = false;
  v.skidding = false;
  v.wheelSpin += vF * dt;
  v.rpm = 900 + Math.abs(v.throttle) * 4500;
  v.gear = vF < -0.5 ? -1 : 1;
  if (v.driver === 'player') v.fuel = Math.max(0, v.fuel - dt * (0.05 + Math.abs(v.throttle)) / 600);
}
