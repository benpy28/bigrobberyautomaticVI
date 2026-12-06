/**
 * Blast physics (pure: no Three.js, no DOM, no randomness).
 *
 * A blast is a short pressure pulse: an impulse that falls off with the square of (1 - d / reach).
 * On a vehicle it acts at the end of the car nearer the blast, so the car is pushed away, lifted and
 * spun; how much depends on its mass (a sedan is thrown, a bus barely rocks). It also shatters the
 * windows facing it.
 */
import { GLASS_BIT, sideFacing } from '../vehicle/bullets';
import type { VehicleState } from '../vehicle/vehicle';

/** How far (m) a blast of the given radius still shoves cars. */
export function blastReach(radius: number): number {
  return Math.max(8, radius * 2);
}

/** Impulse (N·s) at the centre of a blast of this power (a car going up is ~120). */
export function blastStrength(power: number): number {
  return 150 * Math.min(200, Math.max(20, power));
}

/** Windows break out to this fraction of the reach. */
const GLASS_REACH = 0.75;

export interface BlastResult {
  /** 0 (out of reach) .. 1 (at the centre). */
  k: number;
  /** Change in speed (m/s) the push gave the car. */
  dv: number;
}

/**
 * Push, lift and spin a vehicle away from a blast at (x, z), and break the glass facing it.
 * `strength` is the impulse at the centre (see `blastStrength`), `reach` how far it carries.
 */
export function blastVehicle(v: VehicleState, x: number, z: number, reach: number, strength: number): BlastResult {
  const dx = v.x - x;
  const dz = v.z - z;
  const d = Math.hypot(dx, dz);
  if (d >= reach) return { k: 0, dv: 0 };
  const k = 1 - d / reach;
  const nx = d > 1e-3 ? dx / d : 1;
  const nz = d > 1e-3 ? dz / d : 0;
  const m = v.spec.mass;
  const J = strength * k * k;
  const dvLin = J / m;
  v.vx += nx * dvLin;
  v.vz += nz * dvLin;
  // Lift: thrown up a little (capped so a car flips and lands rather than flies).
  const lift = Math.min(7, dvLin * 0.55);
  if (lift > 0.6) {
    v.vy = Math.max(v.vy, lift);
    v.airborne = true;
  }
  // Spin: the pulse hits the near end of the car harder, so it acts off-centre.
  const fx = Math.sin(v.heading);
  const fz = Math.cos(v.heading);
  const along = -(dx * fx + dz * fz); // blast position along the car's axis (+ ahead of the centre)
  const half = v.spec.length / 2;
  const a = Math.abs(along) < half * 0.2 ? half * 0.2 * (along < 0 ? -1 : 1) : Math.max(-half * 0.7, Math.min(half * 0.7, along));
  const rx = fx * a;
  const rz = fz * a;
  const cross = rz * nx - rx * nz;
  const I = (m * (v.spec.length * v.spec.length + v.spec.width * v.spec.width)) / 12;
  v.yawRate += Math.max(-6, Math.min(6, (J * cross) / I));
  // Glass: the windows facing the blast blow in; up close, all of them.
  if (v.spec.body !== 'bike' && v.spec.body !== 'boat' && k > 1 - GLASS_REACH) {
    v.glass |= GLASS_BIT[sideFacing(v, x, z)];
    if (k > 0.75) v.glass |= 15;
  }
  return { k, dv: dvLin };
}
