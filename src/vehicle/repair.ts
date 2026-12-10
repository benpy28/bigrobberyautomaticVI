/**
 * Fixing a car completely (pure): the body shop and a repair kit both use it. Health, crumple
 * zones, every body part, burst tyres, broken glass, bullet holes, a holed tank, a dragging
 * bumper and a fire on its fuse. Fuel stays as it was (that's the pump's job).
 */
import type { VehicleState } from './vehicle';

/** A repair kit only works with you on foot right beside the car (m from its side). */
export const REPAIR_REACH = 1.6;

export function repairVehicle(v: VehicleState): void {
  v.health = v.spec.maxHealth;
  v.damage.front = 0;
  v.damage.rear = 0;
  v.damage.left = 0;
  v.damage.right = 0;
  v.burning = 0;
  v.parts.fill(0);
  v.dragging = 0;
  v.flats = 0;
  v.glass = 0;
  v.holes.length = 0;
  v.leak = 0;
}

/** Is a car in need of anything a repair gives? */
export function needsRepair(v: VehicleState): boolean {
  return v.health < v.spec.maxHealth || v.flats !== 0 || v.glass !== 0 || v.holes.length > 0 || v.leak > 0 || v.parts.some((p) => p > 0) || v.burning > 0;
}

/** Distance (m) from (x, z) to the side of the car's body (0 inside it). */
export function distToBody(v: VehicleState, x: number, z: number): number {
  const s = Math.sin(v.heading);
  const c = Math.cos(v.heading);
  const dx = x - v.x;
  const dz = z - v.z;
  const u = Math.abs(dx * s + dz * c) - v.spec.length / 2;
  const w = Math.abs(-dx * c + dz * s) - v.spec.width / 2;
  return Math.hypot(Math.max(0, u), Math.max(0, w));
}
