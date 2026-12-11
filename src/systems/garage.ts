/**
 * Cars you own and where they're kept (pure; the sim runs it: `sim.ownedCars`, tests/garage.test.ts).
 *
 * - A car bought at a dealership is yours: it's kept in the garage of a home you own with a free space
 *   (the nearest to the dealer), else on that dealer's lot. Any ordinary road car you drive up to your
 *   home's kerb can be put in the garage too (hold E), if there's a space: not a police car, a reported
 *   (hot) car, a tank, a bus, a boat or a bike.
 * - Garages are kerbside spaces in front of the home. How many: the home's premium (`homePremium`): a
 *   plain flat 1, the Heights / the Strip 2, downtown 3 (`garageSpaces`). Pricier homes hold more cars.
 * - Out of its space, an owned car is an ordinary car in the world; once it's gone from the world
 *   (left far behind) it's back in its garage, as it was (health, fuel). Wrecked or sunk: written off.
 * - Saved (kind, colour, garage, health, fuel); the cars are put back at their garages as you come by.
 */
import type { VehicleKind, VehicleSpec } from '../vehicle/specs';

export interface OwnedCar {
  kind: VehicleKind;
  color: number;
  /** The building it's kept at: a home you own, or the dealership it came from (its lot). */
  garage: number;
  /** 0..1 of its spec's max health, and its fuel (0..1), as it was last seen. */
  health: number;
  fuel: number;
  /** The vehicle in the world now (-1: in its garage). Not saved. */
  vehicleId: number;
}

export type OwnedCarSave = Omit<OwnedCar, 'vehicleId'>;

/** Price premium of a home by its district id (also the listing price factor). */
export function homePremium(district: string): number {
  return district === 'heights' ? 1.6 : district === 'strip' ? 1.4 : district === 'downtown' ? 2 : 1;
}

/** Garage spaces at a home of this premium. */
export function garageSpaces(premium: number): number {
  return premium >= 2 ? 3 : premium > 1 ? 2 : 1;
}

/** Can this car go in your garage? Null if yes, else why not (one line). */
export function garageRefusal(spec: VehicleSpec, police: boolean, hot: boolean): string | null {
  if (police) return "You can't keep a police car";
  if (hot) return 'This car is reported stolen: get it resprayed first';
  if (spec.body === 'tank' || spec.body === 'boat' || spec.body === 'bus' || spec.body === 'cablecar' || spec.body === 'truck') return "That won't fit in a garage";
  return null;
}

/**
 * Where a new car goes: the home with a free space nearest `from` (a dealer), else `fallback` (the lot).
 * `homes`: building, its spaces and its door position.
 */
export function pickGarage(cars: readonly OwnedCar[], homes: readonly { building: number; spaces: number; x: number; z: number }[], from: { x: number; z: number }, fallback: number): number {
  let best = fallback;
  let bd = Infinity;
  for (const h of homes) {
    if (cars.filter((c) => c.garage === h.building).length >= h.spaces) continue;
    const d = Math.hypot(h.x - from.x, h.z - from.z);
    if (d < bd) {
      bd = d;
      best = h.building;
    }
  }
  return best;
}

export function saveCars(cars: readonly OwnedCar[]): OwnedCarSave[] {
  return cars.map(({ kind, color, garage, health, fuel }) => ({ kind, color, garage, health: Math.round(health * 100) / 100, fuel: Math.round(fuel * 100) / 100 }));
}

export function loadCars(raw: unknown, isKind: (k: string) => boolean, buildings: number): OwnedCar[] {
  if (!Array.isArray(raw)) return [];
  const out: OwnedCar[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const c = r as Partial<OwnedCarSave>;
    if (typeof c.kind !== 'string' || !isKind(c.kind) || typeof c.garage !== 'number' || !Number.isInteger(c.garage) || c.garage < 0 || c.garage >= buildings) continue;
    const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0.05, Math.min(1, v)) : d);
    out.push({ kind: c.kind, color: typeof c.color === 'number' ? c.color : 0xffffff, garage: c.garage, health: num(c.health, 1), fuel: num(c.fuel, 1), vehicleId: -1 });
  }
  return out;
}
