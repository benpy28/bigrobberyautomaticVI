/**
 * Arcade vehicle physics. Bicycle-model yaw, exponential lateral grip (low grip
 * while the handbrake is held = drift), throttle/brake/reverse, nitro, ramps
 * and airtime, building collisions with damage, and visual pitch/roll.
 *
 * Pure TypeScript: no Three.js. Deterministic for a given input sequence.
 */
import { AABB, circleVsAABB, clamp, damp, forward, moveTowards, right, wrapAngle } from '../core/math';
import type { City } from '../world/city';
import { SPECS, VehicleKind, VehicleSpec } from './specs';

export const GRAVITY = 25; // slightly heavier than real for snappy arcade jumps

export type Driver = 'none' | 'player' | 'npc' | 'police';

export interface VehicleInput {
  throttle: number; // -1..1 (negative = brake/reverse)
  steer: number; // -1..1 (positive = right)
  handbrake: boolean;
  boost: boolean;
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
  slip: number; // lateral speed (m/s)
  driver: Driver;
  alive: boolean;
  /** Set when the vehicle is on fire (health low); explodes when it reaches 0. */
  burning: number;
  siren: boolean;
  /** Last impact speed this step (for damage/sound/crime detection). */
  impact: number;
  wheelSpin: number;
}

export function createVehicle(id: number, kind: VehicleKind, x: number, z: number, heading: number, color?: number): VehicleState {
  const spec = SPECS[kind];
  return {
    id, spec, color: color ?? spec.colors[0], x, z, y: 0, vy: 0, heading,
    vx: 0, vz: 0, yawRate: 0, steer: 0, throttle: 0, health: spec.maxHealth, nitro: 1,
    boosting: false, handbrake: false, airborne: false, airTime: 0, pitch: 0, roll: 0,
    skidding: false, slip: 0, driver: 'none', alive: true, burning: 0, siren: false, impact: 0, wheelSpin: 0,
  };
}

export const NO_INPUT: VehicleInput = { throttle: 0, steer: 0, handbrake: false, boost: false };

export function forwardSpeed(v: VehicleState): number {
  const f = forward(v.heading);
  return v.vx * f.x + v.vz * f.z;
}

export function speed(v: VehicleState): number {
  return Math.hypot(v.vx, v.vz);
}

/** Collision circles along the car's long axis (front & back). */
export function collisionCircles(v: VehicleState): { x: number; z: number; r: number }[] {
  const f = forward(v.heading);
  const r = v.spec.width / 2 + 0.05;
  const off = v.spec.length / 2 - r;
  return [
    { x: v.x + f.x * off, z: v.z + f.z * off, r },
    { x: v.x - f.x * off, z: v.z - f.z * off, r },
  ];
}

export function stepVehicle(v: VehicleState, input: VehicleInput, dt: number, city: City | null): void {
  v.impact = 0;
  if (!v.alive) {
    // Wrecks just coast to a stop.
    v.vx = damp(v.vx, 0, 2, dt);
    v.vz = damp(v.vz, 0, 2, dt);
    v.x += v.vx * dt;
    v.z += v.vz * dt;
    if (city) resolveWorld(v, city);
    return;
  }
  const s = v.spec;
  const fwd = forward(v.heading);
  const rgt = right(v.heading);
  let vf = v.vx * fwd.x + v.vz * fwd.z;
  let vl = v.vx * rgt.x + v.vz * rgt.z;
  const prevVf = vf;
  const prevVl = vl;

  v.throttle = clamp(input.throttle, -1, 1);
  v.handbrake = input.handbrake;
  v.steer = moveTowards(v.steer, clamp(input.steer, -1, 1), dt * (Math.abs(input.steer) > 0.01 ? 5 : 7));

  const grounded = !v.airborne;
  v.boosting = false;
  if (grounded) {
    // ---- Longitudinal ----
    const boost = input.boost && v.nitro > 0.02 && v.throttle > 0.1;
    const top = s.maxSpeed * (boost ? 1.3 : 1);
    if (v.throttle > 0.01) {
      if (vf < -0.5) {
        vf = moveTowards(vf, 0, s.brake * v.throttle * dt);
      } else {
        const falloff = Math.max(0, 1 - Math.max(0, vf) / top);
        vf += (s.accel * (0.35 + 0.65 * falloff) * v.throttle + (boost ? s.boostAccel : 0)) * dt;
        if (vf > top) vf = damp(vf, top, 2, dt);
      }
    } else if (v.throttle < -0.01) {
      if (vf > 0.5) {
        vf = moveTowards(vf, 0, s.brake * -v.throttle * dt);
      } else {
        vf = Math.max(-s.reverseMax, vf + s.accel * 0.6 * v.throttle * dt);
      }
    }
    if (boost) {
      v.boosting = true;
      v.nitro = Math.max(0, v.nitro - dt * 0.28);
    } else {
      v.nitro = Math.min(1, v.nitro + dt * 0.06);
    }
    // Rolling resistance + aero drag.
    vf -= vf * (0.05 + Math.abs(vf) * 0.0012) * dt;
    if (Math.abs(v.throttle) < 0.01 && Math.abs(vf) < 0.4) vf = 0;
    if (v.handbrake) vf = moveTowards(vf, 0, 7 * dt);

    // ---- Lateral grip / drift ----
    // Velocity does not rotate with the body; tyres bleed off the sideways part.
    // Part of what they remove is redirected forward (carving) so grippy
    // cornering doesn't scrub speed; drifting redirects less and scrubs more.
    const grip = v.handbrake ? s.driftGrip : s.grip * (Math.abs(vl) > 7 ? 0.55 : 1);
    const before = vl;
    vl *= Math.exp(-grip * dt);
    const removed = Math.abs(before - vl);
    if (Math.abs(vf) > 0.5) vf += Math.sign(vf) * removed * (v.handbrake ? 0.35 : 0.9);

    // ---- Yaw (bicycle model with speed-sensitive steering) ----
    const steerAngle = s.steerMax * v.steer / (1 + Math.abs(vf) / 32);
    let targetYaw = -(vf / s.wheelBase) * Math.tan(steerAngle);
    // Tyres can only provide so much lateral acceleration: cap yaw rate so
    // fast cars can't pivot on the spot. The handbrake lifts the cap (drift).
    const latLimit = s.grip * 1.6 * (v.handbrake ? 2.2 : 1);
    const yawCap = latLimit / Math.max(4, Math.abs(vf));
    targetYaw = clamp(targetYaw * (v.handbrake && Math.abs(vf) > 5 ? 1.6 : 1), -yawCap, yawCap);
    v.yawRate = damp(v.yawRate, targetYaw, v.handbrake ? 5 : 10, dt);
  } else {
    v.yawRate = damp(v.yawRate, 0, 0.8, dt);
  }

  v.vx = fwd.x * vf + rgt.x * vl;
  v.vz = fwd.z * vf + rgt.z * vl;
  v.slip = vl;
  // Rotate the body; the velocity vector stays put and becomes slip next step.
  v.heading = wrapAngle(v.heading + v.yawRate * dt);
  v.skidding = grounded && (Math.abs(v.slip) > 3.2 || (v.handbrake && Math.abs(vf) > 6) || (v.throttle > 0.9 && Math.abs(vf) < 6 && v.spec.accel > 14));

  // Move in sub-steps so fast cars can't tunnel through thin walls.
  const travel = Math.hypot(v.vx, v.vz) * dt;
  const sub = city ? Math.max(1, Math.ceil(travel / 0.35)) : 1;
  for (let i = 0; i < sub; i++) {
    v.x += (v.vx * dt) / sub;
    v.z += (v.vz * dt) / sub;
    if (city && i < sub - 1) resolveWorld(v, city);
  }
  v.wheelSpin += vf * dt / 0.35;

  // ---- Vertical / ramps ----
  if (city) {
    const g = city.groundHeight(v.x, v.z);
    if (!v.airborne) {
      if (g >= v.y - 0.35) {
        v.vy = (g - v.y) / dt;
        v.y = g;
      } else {
        v.airborne = true;
        v.airTime = 0;
      }
    }
    if (v.airborne) {
      v.airTime += dt;
      v.vy -= GRAVITY * dt;
      v.y += v.vy * dt;
      if (v.y <= g) {
        const landing = -v.vy;
        v.y = g;
        v.vy = 0;
        v.airborne = false;
        if (landing > 14) damage(v, (landing - 14) * 1.5);
      }
    }
    resolveWorld(v, city);
  }

  // ---- Visual body tilt ----
  const longAccel = (vf - prevVf) / dt;
  const latAccel = (v.slip - prevVl) / dt + v.yawRate * vf;
  v.pitch = damp(v.pitch, clamp(-longAccel * 0.006, -0.09, 0.09) + (v.airborne ? clamp(-v.vy * 0.01, -0.25, 0.25) : 0), 6, dt);
  v.roll = damp(v.roll, clamp(latAccel * 0.004, -0.1, 0.1), 6, dt);

  if (v.health <= v.spec.maxHealth * 0.15) v.burning += dt;
  if (v.burning > 6) destroy(v);
}

function resolveWorld(v: VehicleState, city: City): void {
  // World bounds.
  const r = v.spec.width / 2;
  const c = city.clampToBounds(v.x, v.z, r);
  if (c.hitX) {
    v.x = c.x;
    impactAlong(v, Math.sign(-v.vx) || 1, 0);
  }
  if (c.hitZ) {
    v.z = c.z;
    impactAlong(v, 0, Math.sign(-v.vz) || 1);
  }
  // Buildings (two circles).
  for (let iter = 0; iter < 2; iter++) {
    for (const circ of collisionCircles(v)) {
      city.forEachSolidNear(circ.x, circ.z, circ.r + 1, v.y + 0.25, v.y + v.spec.height, (b) => {
        const hit = circleVsAABB(circ.x, circ.z, circ.r, b.box as AABB);
        if (!hit.hit) return;
        v.x += hit.px;
        v.z += hit.pz;
        circ.x += hit.px;
        circ.z += hit.pz;
        impactAlong(v, hit.nx, hit.nz);
      }, v.spec.width > 1);
    }
  }
}

/** Remove velocity into a surface with normal n, bounce a little, apply damage. */
function impactAlong(v: VehicleState, nx: number, nz: number): void {
  const vn = v.vx * nx + v.vz * nz;
  if (vn >= 0) return;
  const restitution = 0.25;
  v.vx -= (1 + restitution) * vn * nx;
  v.vz -= (1 + restitution) * vn * nz;
  // Scrub some tangential speed too.
  v.vx *= 0.92;
  v.vz *= 0.92;
  const impact = -vn;
  v.impact = Math.max(v.impact, impact);
  if (impact > 7) damage(v, (impact - 7) * 2.2);
  // Glancing hits kick the car's yaw.
  const f = forward(v.heading);
  const side = f.x * nz - f.z * nx;
  v.yawRate += side * impact * 0.06;
}

export function damage(v: VehicleState, amount: number): void {
  if (!v.alive) return;
  v.health = Math.max(0, v.health - amount);
  if (v.health <= 0) destroy(v);
}

export function destroy(v: VehicleState): void {
  if (!v.alive) return;
  v.alive = false;
  v.health = 0;
  v.siren = false;
  v.vy = 9;
  v.airborne = true;
}

/**
 * Vehicle vs vehicle collision (circle pairs). Exchanges momentum along the
 * contact normal. Returns the relative impact speed (0 if no contact).
 */
export function collideVehicles(a: VehicleState, b: VehicleState): number {
  if (Math.abs(a.y - b.y) > 1.6) return 0;
  let maxImpact = 0;
  for (const ca of collisionCircles(a)) {
    for (const cb of collisionCircles(b)) {
      const dx = cb.x - ca.x;
      const dz = cb.z - ca.z;
      const rr = ca.r + cb.r;
      const d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-9) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const nz = dz / d;
      const pen = rr - d;
      const ma = a.spec.mass;
      const mb = b.spec.mass;
      const wa = mb / (ma + mb);
      const wb = ma / (ma + mb);
      a.x -= nx * pen * wa;
      a.z -= nz * pen * wa;
      b.x += nx * pen * wb;
      b.z += nz * pen * wb;
      const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      if (rel >= 0) continue;
      const e = 0.3;
      const j = (-(1 + e) * rel) / (1 / ma + 1 / mb);
      a.vx -= (j / ma) * nx;
      a.vz -= (j / ma) * nz;
      b.vx += (j / mb) * nx;
      b.vz += (j / mb) * nz;
      const impact = -rel;
      maxImpact = Math.max(maxImpact, impact);
      // Spin both cars a bit: this is what makes PIT manoeuvres work.
      const fa = forward(a.heading);
      const fb = forward(b.heading);
      a.yawRate += (fa.x * nz - fa.z * nx) * impact * 0.05 * (mb / ma);
      b.yawRate -= (fb.x * nz - fb.z * nx) * impact * 0.05 * (ma / mb);
    }
  }
  if (maxImpact > 6) {
    damage(a, (maxImpact - 6) * 1.6 * (b.spec.mass / a.spec.mass));
    damage(b, (maxImpact - 6) * 1.6 * (a.spec.mass / b.spec.mass));
  }
  a.impact = Math.max(a.impact, maxImpact);
  b.impact = Math.max(b.impact, maxImpact);
  return maxImpact;
}

/** Simple steering controller used by AI drivers to reach a target point at a target speed. */
export function steerTowards(v: VehicleState, tx: number, tz: number, targetSpeed: number): VehicleInput {
  const desired = Math.atan2(tx - v.x, tz - v.z);
  const err = wrapAngle(desired - v.heading);
  const vf = forwardSpeed(v);
  // Positive heading error = target is to the left = steer negative (left).
  let steer = clamp(-err * 2.2, -1, 1);
  let throttle: number;
  if (Math.abs(err) > 1.75 && vf > 6) {
    // Target well behind at speed: brake first, then turn around.
    return { throttle: -1, steer, handbrake: false, boost: false };
  }
  const reversing = Math.abs(err) > 1.75 && vf < 6;
  if (reversing) {
    // Three-point turn: back up with opposite lock until we face the target.
    throttle = -0.7;
    steer = err > 0 ? 1 : -1;
  } else {
    const cornerSlow = 1 - Math.min(0.6, Math.abs(err) * 0.5);
    const want = targetSpeed * cornerSlow;
    throttle = clamp((want - vf) * 0.5, -1, 1);
  }
  return { throttle, steer, handbrake: false, boost: false };
}
