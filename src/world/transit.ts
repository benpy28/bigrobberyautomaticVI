/**
 * Public transport: bus stops along the avenues. Pure: no Three.js, no DOM.
 *
 * Buses are ordinary traffic that pull in at stops in the outer lane. You can
 * ride a bus (or the cable car) as a passenger: board at a stop with your gun
 * away, get off at a later stop.
 */
import type { City } from './city';
import { CABLE_CAR_ROAD } from './terrainConstants';

export interface BusStop {
  id: number;
  /** Where the bus stops (outer lane). */
  x: number;
  z: number;
  /** Direction of travel at this stop (unit vector). */
  dx: number;
  dz: number;
  /** Shelter on the sidewalk. */
  sx: number;
  sz: number;
  heading: number;
}

export const BUS_FARE = 3;
export const CABLE_CAR_FARE = 8;
/** Seconds a bus waits at a stop. */
export const BUS_DWELL = 7;

/** Two stops per avenue block (one each way), mid-block in the outer lane. */
export function busStops(city: City): BusStop[] {
  const out: BusStop[] = [];
  const add = (x: number, z: number, dx: number, dz: number, sx: number, sz: number) =>
    out.push({ id: out.length, x, z, dx, dz, sx, sz, heading: Math.atan2(dx, dz) });
  // N-S avenues (along Z). Right-hand traffic: heading +Z keeps to -X.
  city.roadsX.forEach((r, ri) => {
    if (!r.avenue || ri === CABLE_CAR_ROAD) return; // the cable car avenue has its own stops
    const lane = r.width / 2 - 3.5;
    for (let i = 0; i + 1 < city.roadsZ.length; i += 2) {
      const a = city.roadsZ[i];
      const b = city.roadsZ[i + 1];
      if (!city.segmentOpen('x', ri, i)) continue; // closed (through a park or lake)
      const z = (a.c + a.width / 2 + b.c - b.width / 2) / 2;
      add(r.c - lane, z - 8, 0, 1, r.c - r.width / 2 - 1.6, z - 8);
      add(r.c + lane, z + 8, 0, -1, r.c + r.width / 2 + 1.6, z + 8);
    }
  });
  // E-W avenues (along X). Heading +X keeps to +Z.
  city.roadsZ.forEach((r, rj) => {
    if (!r.avenue) return;
    const lane = r.width / 2 - 3.5;
    for (let i = 0; i + 1 < city.roadsX.length; i += 2) {
      const a = city.roadsX[i];
      const b = city.roadsX[i + 1];
      if (!city.segmentOpen('z', rj, i)) continue;
      const x = (a.c + a.width / 2 + b.c - b.width / 2) / 2;
      add(x - 8, r.c + lane, 1, 0, x - 8, r.c + r.width / 2 + 1.6);
      add(x + 8, r.c - lane, -1, 0, x + 8, r.c - r.width / 2 - 1.6);
    }
  });
  return out;
}
