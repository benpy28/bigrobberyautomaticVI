/**
 * Fuel, gas pumps and kerbside parking spots. Pure: no Three.js, no DOM.
 *
 * Only the player's car burns fuel (traffic is assumed to have filled up).
 * Every convenience store doubles as a gas station with a pump at the kerb
 * out front. Parked cars line both kerbs of the side streets; they have no
 * keys, so taking one means breaking in and hot-wiring it.
 */
import { forward } from '../core/math';
import type { City, DistrictId } from '../world/city';
import { SIDEWALK } from '../world/city';
import { busStops } from '../world/transit';
import { CABLE_CAR_ROAD } from '../world/terrainConstants';
import type { GameLocation } from '../world/locations';
import type { VehicleKind, VehicleSpec } from './specs';

/** Price of a full tank. */
export const FUEL_PRICE = 60;
/** Tank fraction per second at the pump. */
export const PUMP_RATE = 0.2;
/** Seconds to hot-wire a parked car (bikes are quicker). */
export const HOTWIRE_TIME = 2.8;
export const HOTWIRE_TIME_BIKE = 1.6;

/** Hot-wire time for a parked vehicle: every two-wheeler (bike, scooter, chopper) is the quick one. */
export function hotwireTime(spec: VehicleSpec): number {
  return spec.body === 'bike' ? HOTWIRE_TIME_BIKE : HOTWIRE_TIME;
}

/** Breaking into a two-wheeler is just getting on: no glass to smash, so it is never loud on its own. */
export function breakInHasGlass(spec: VehicleSpec): boolean {
  return spec.body !== 'bike' && spec.body !== 'boat';
}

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
  district: DistrictId;
  /** Is a car parked here when the street fills up? (Fixed per spot, not random per visit.) */
  taken: boolean;
}

/** Spacing between parallel-parking spots along a kerb (m). */
export const CURB_PITCH = 6.5;
/** Distance kept clear of the cross street's edge (the junction and its crosswalk). */
export const CURB_JUNCTION_CLEAR = 9;
/** Avenues park only mid-block, well back from the junctions where chases turn... */
export const AVENUE_JUNCTION_CLEAR = 18;
/** ...and sparsely (a share of the district's fill). */
export const AVENUE_FILL = 0.5;

/**
 * How full the kerbs are, by district (the rest of the spots stay empty).
 * Mostly full in the daytime city (three cars in four on a side street); tight old neighbourhoods
 * are packed; the warehouses' kerbs have loading bays; villas have drives and garages.
 */
export const CURB_FILL: Record<DistrictId, number> = {
  heights: 0.82, coral: 0.78, lantern: 0.8, canals: 0.76, westgate: 0.78, downtown: 0.72, harbor: 0.62, strip: 0.68, palmcrest: 0.5,
};

/**
 * Avenues park sparsely (they carry the buses, the chases and anyone going round someone in the road):
 * this share of the spots, x AVENUE_FILL. (The side streets filled up; the avenues stayed as they were.)
 */
export const AVENUE_CURB_FILL: Record<DistrictId, number> = {
  heights: 0.62, coral: 0.58, lantern: 0.58, canals: 0.58, westgate: 0.56, downtown: 0.52, harbor: 0.52, strip: 0.52, palmcrest: 0.55,
};

/** What gets parked where: nice cars in Palm Crest, beaters in Dogpatch. */
export const PARKED_KINDS: Record<DistrictId, VehicleKind[]> = {
  palmcrest: ['luxury', 'luxury', 'convertible', 'roadster', 'supercar', 'gt', 'suv', 'suv', 'electric', 'electric', 'crossover', 'sports', 'classic'],
  downtown: ['sedan', 'sedan', 'luxury', 'electric', 'electric', 'crossover', 'hatch', 'taxi', 'suv', 'gt', 'sports', 'scooter'],
  harbor: ['pickup', 'pickup', 'van', 'van', 'compact', 'wagon', 'classic', 'hotrod', 'boxtruck', 'offroad', 'sedan', 'muscle', 'chopper'],
  coral: ['lowrider', 'lowrider', 'compact', 'hatch', 'minivan', 'muscle', 'wagon', 'sedan', 'scooter', 'pickup', 'hotrod'],
  lantern: ['compact', 'compact', 'microcar', 'hatch', 'sedan', 'van', 'scooter', 'scooter', 'minivan', 'electric'],
  heights: ['hatch', 'compact', 'sedan', 'wagon', 'crossover', 'electric', 'classic', 'convertible', 'minivan', 'microcar', 'bike'],
  strip: ['convertible', 'compact', 'sedan', 'buggy', 'van', 'icecream', 'hatch', 'muscle', 'scooter', 'offroad', 'bike'],
  canals: ['microcar', 'microcar', 'hatch', 'compact', 'electric', 'electric', 'wagon', 'scooter', 'bike', 'bike', 'sedan'],
  westgate: ['hatch', 'sedan', 'sedan', 'taxi', 'compact', 'wagon', 'luxury', 'crossover', 'microcar', 'electric'],
};

/** Old, knocked-about cars: some of what's parked in these districts has seen better days. */
export const BEATER_CHANCE: Partial<Record<DistrictId, number>> = { harbor: 0.55, coral: 0.3, strip: 0.15, lantern: 0.15 };

/** Deterministic value in [0,1) from integers (no random stream involved). */
export function hash01(a: number, b: number, seed: number): number {
  let h = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(seed | 0, 83492791)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/**
 * Parallel-parking spots along both kerbs of every open street, every
 * CURB_PITCH metres, kept clear of junctions and crosswalks, shop fronts and
 * pumps (`avoid`, 13 m unless the entry gives its own `r`: the whole street in
 * front of a police station stays clear for its cars to pull out), hydrants, bus stops, front doors and villa drives, bridges,
 * closed streets, water and the city edge. Avenues park only mid-block and
 * sparsely (they carry the buses and the chases); the cable car street not at
 * all. A car's centre sits 1 m from the kerb, well outside the traffic lane.
 */
export function curbSpots(city: City, avoid: { x: number; z: number; r?: number }[]): CurbSpot[] {
  const out: CurbSpot[] = [];
  const off = (r: { width: number }) => r.width / 2 - 1.0;
  const hydrants = city.props.filter((p) => p.kind === 'hydrant');
  const stops = busStops(city);
  const DOOR_CELL = 20;
  const doorCells = new Map<number, { x: number; z: number; wide: boolean }[]>();
  for (const b of city.buildings) {
    const k = Math.floor(b.door.x / DOOR_CELL) * 4096 + Math.floor(b.door.z / DOOR_CELL);
    let l = doorCells.get(k);
    if (!l) doorCells.set(k, (l = []));
    l.push({ x: b.door.x, z: b.door.z, wide: b.style === 'mansion' });
  }
  const near = (list: { x: number; z: number }[], x: number, z: number, r: number) => {
    for (const a of list) if (Math.abs(a.x - x) < r && Math.abs(a.z - z) < r && Math.hypot(a.x - x, a.z - z) < r) return true;
    return false;
  };
  const clear = (x: number, z: number, alongX: boolean) => {
    for (const a of avoid) if (Math.hypot(a.x - x, a.z - z) < (a.r ?? 13)) return false;
    if (near(hydrants, x, z, 5) || near(stops, x, z, 18)) return false;
    // Doors face the street: keep the kerb right in front free (a whole drive for villas).
    const cx = Math.floor(x / DOOR_CELL);
    const cz = Math.floor(z / DOOR_CELL);
    for (let i = cx - 1; i <= cx + 1; i++)
      for (let j = cz - 1; j <= cz + 1; j++)
        for (const d of doorCells.get(i * 4096 + j) ?? []) {
          const along = alongX ? Math.abs(d.x - x) : Math.abs(d.z - z);
          const across = alongX ? Math.abs(d.z - z) : Math.abs(d.x - x);
          if (across < 16 && along < (d.wide ? 5 : 2.6)) return false;
        }
    if (!city.isOnRoad(x, z) || city.noParking(x, z)) return false;
    // Not on a bridge, and the whole car (and a bit) on land.
    for (const t of [-4, 0, 4]) if (city.waterAt(alongX ? x + t : x, alongX ? z : z + t)) return false;
    return x > city.bounds.minX + 5 && x < city.bounds.maxX - 5 && z > city.bounds.minZ + 5 && z < city.bounds.maxZ - 5;
  };
  const spot = (x: number, z: number, heading: number, alongX: boolean, avenue: boolean): CurbSpot | null => {
    if (!clear(x, z, alongX)) return null;
    const district = city.districtAt(x, z).id;
    const fill = avenue ? AVENUE_CURB_FILL[district] * AVENUE_FILL : CURB_FILL[district];
    const taken = hash01(Math.round(x * 4), Math.round(z * 4), city.seed) < fill;
    return { x, z, heading, district, taken };
  };
  // One kerb of one block-long stretch. Avenues park little and only mid-block,
  // so on a side street the spot nearest an avenue is always taken: there's a
  // car round the corner from anywhere on the avenue.
  const kerb = (pts: (CurbSpot | null)[], avenueAtStart: boolean, avenueAtEnd: boolean) => {
    const ok = pts.filter((s): s is CurbSpot => s !== null);
    if (ok.length && avenueAtStart) ok[0].taken = true;
    if (ok.length && avenueAtEnd) ok[ok.length - 1].taken = true;
    out.push(...ok);
  };
  // N-S streets (along Z).
  for (const r of city.roadsX) {
    if (r === city.roadsX[CABLE_CAR_ROAD]) continue; // the cable car tracks
    for (let i = 0; i + 1 < city.roadsZ.length; i++) {
      const a = city.roadsZ[i];
      const b = city.roadsZ[i + 1];
      const clr = r.avenue ? AVENUE_JUNCTION_CLEAR : CURB_JUNCTION_CLEAR;
      const z0 = a.c + a.width / 2 + clr;
      const z1 = b.c - b.width / 2 - clr;
      const n = Math.floor((z1 - z0) / CURB_PITCH);
      const start = (z0 + z1) / 2 - (n * CURB_PITCH) / 2;
      const west: (CurbSpot | null)[] = [];
      const east: (CurbSpot | null)[] = [];
      for (let k = 0; k <= n; k++) {
        const z = start + k * CURB_PITCH;
        // Right-hand traffic: heading 0 (+Z) keeps to the -X side.
        west.push(spot(r.c - off(r), z, 0, false, r.avenue));
        east.push(spot(r.c + off(r), z, Math.PI, false, r.avenue));
      }
      kerb(west, a.avenue && !r.avenue, b.avenue && !r.avenue);
      kerb(east, a.avenue && !r.avenue, b.avenue && !r.avenue);
    }
  }
  // E-W streets (along X).
  for (const r of city.roadsZ) {
    for (let i = 0; i + 1 < city.roadsX.length; i++) {
      const a = city.roadsX[i];
      const b = city.roadsX[i + 1];
      const clr = r.avenue ? AVENUE_JUNCTION_CLEAR : CURB_JUNCTION_CLEAR;
      const x0 = a.c + a.width / 2 + clr;
      const x1 = b.c - b.width / 2 - clr;
      const n = Math.floor((x1 - x0) / CURB_PITCH);
      const start = (x0 + x1) / 2 - (n * CURB_PITCH) / 2;
      const north: (CurbSpot | null)[] = [];
      const south: (CurbSpot | null)[] = [];
      for (let k = 0; k <= n; k++) {
        const x = start + k * CURB_PITCH;
        north.push(spot(x, r.c + off(r), Math.PI / 2, true, r.avenue));
        south.push(spot(x, r.c - off(r), -Math.PI / 2, true, r.avenue));
      }
      kerb(north, a.avenue && !r.avenue, b.avenue && !r.avenue);
      kerb(south, a.avenue && !r.avenue, b.avenue && !r.avenue);
    }
  }
  return out;
}
