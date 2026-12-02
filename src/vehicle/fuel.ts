/**
 * Fuel, gas pumps and kerbside parking spots. Pure: no Three.js, no DOM.
 *
 * Only the player's car burns fuel (traffic is assumed to have filled up).
 * Every convenience store doubles as a gas station with a pump at the kerb
 * out front. Parked cars line the side streets mid-block; they have no keys,
 * so taking one means breaking in and hot-wiring it.
 */
import { forward } from '../core/math';
import type { City } from '../world/city';
import { SIDEWALK } from '../world/city';
import type { GameLocation } from '../world/locations';
import type { VehicleKind, VehicleSpec } from './specs';

/** Price of a full tank. */
export const FUEL_PRICE = 60;
/** Tank fraction per second at the pump. */
export const PUMP_RATE = 0.2;
/** Seconds to hot-wire a parked car (bikes are quicker). */
export const HOTWIRE_TIME = 3.5;
export const HOTWIRE_TIME_BIKE = 2;

export function usesFuel(kind: VehicleKind): boolean {
  return kind !== 'cablecar';
}

const THIRST: Partial<Record<VehicleKind, number>> = {
  compact: 0.7, bike: 0.6, hatch: 0.85, supercar: 1.45, sports: 1.2, muscle: 1.3, interceptor: 1.2,
  truck: 1.35, bus: 1.35, armored: 1.4, limo: 1.2, suv: 1.15, pickup: 1.15, swat: 1.3,
};

/**
 * Tank fraction burned per second. Idling barely sips; flat out a typical
 * car empties a full tank in about seven minutes, cruising lasts much longer.
 */
export function fuelBurn(spec: VehicleSpec, throttle: number, boosting: boolean): number {
  const load = 0.08 + Math.abs(throttle) * (boosting ? 1.8 : 1);
  return (load / 460) * (THIRST[spec.kind] ?? 1);
}

/** Where a car stops to fill up: at the kerb in front of a store. */
export function pumpSpot(l: GameLocation): { x: number; z: number } {
  const d = l.building.door;
  const f = forward(d.facing);
  return { x: d.x + f.x * (SIDEWALK + 1.6), z: d.z + f.z * (SIDEWALK + 1.6) };
}

export interface CurbSpot {
  x: number;
  z: number;
  heading: number;
}

/**
 * Parallel-parking spots along the kerbs of the (non-avenue) side streets,
 * mid-block only, clear of ramps, shop fronts and pumps.
 */
export function curbSpots(city: City, avoid: { x: number; z: number }[]): CurbSpot[] {
  const out: CurbSpot[] = [];
  const off = (r: { width: number }) => r.width / 2 - 1.0; // car centre 1 m from the kerb
  const clear = (x: number, z: number) => {
    for (const a of avoid) if (Math.hypot(a.x - x, a.z - z) < 13) return false;
    for (const r of city.ramps) {
      const b = r.box;
      if (x > b.minX - 10 && x < b.maxX + 10 && z > b.minZ - 10 && z < b.maxZ + 10) return false;
    }
    return x > city.bounds.minX + 5 && x < city.bounds.maxX - 5 && z > city.bounds.minZ + 5 && z < city.bounds.maxZ - 5;
  };
  // N-S streets (along Z).
  for (const r of city.roadsX) {
    if (r.avenue) continue;
    for (let i = 0; i + 1 < city.roadsZ.length; i++) {
      const a = city.roadsZ[i];
      const b = city.roadsZ[i + 1];
      const z0 = a.c + a.width / 2 + 9;
      const z1 = b.c - b.width / 2 - 9;
      for (let z = z0; z <= z1; z += 7) {
        // Right-hand traffic: heading 0 (+Z) keeps to the -X side.
        if (clear(r.c - off(r), z)) out.push({ x: r.c - off(r), z, heading: 0 });
        if (clear(r.c + off(r), z)) out.push({ x: r.c + off(r), z, heading: Math.PI });
      }
    }
  }
  // E-W streets (along X).
  for (const r of city.roadsZ) {
    if (r.avenue) continue;
    for (let i = 0; i + 1 < city.roadsX.length; i++) {
      const a = city.roadsX[i];
      const b = city.roadsX[i + 1];
      const x0 = a.c + a.width / 2 + 9;
      const x1 = b.c - b.width / 2 - 9;
      for (let x = x0; x <= x1; x += 7) {
        if (clear(x, r.c + off(r))) out.push({ x, z: r.c + off(r), heading: Math.PI / 2 });
        if (clear(x, r.c - off(r))) out.push({ x, z: r.c - off(r), heading: -Math.PI / 2 });
      }
    }
  }
  return out;
}
