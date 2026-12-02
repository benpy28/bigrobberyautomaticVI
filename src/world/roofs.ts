/**
 * Fire escapes: ladders up the street side of low and mid-rise buildings, so
 * roofs are reachable on foot. Pure: no Three.js, no DOM.
 */
import type { City } from './city';
import { WALL } from './interiors';

export interface FireEscape {
  building: number;
  /** Foot of the ladder, on the sidewalk against the wall. */
  x: number;
  z: number;
  /** Where you step off at the top (on the roof, just inside the parapet). */
  topX: number;
  topZ: number;
  /** Ground and roof heights. */
  y0: number;
  y1: number;
  /** Facing out to the street. */
  facing: number;
}

/** Climbing speed, m/s. */
export const CLIMB_SPEED = 3.2;

export function fireEscapes(city: City): FireEscape[] {
  const out: FireEscape[] = [];
  const used = new Set(city.locations.map((l) => l.building));
  city.buildings.forEach((b, i) => {
    if (used.has(b) || b.height < 7 || b.height > 24 || i % 3 !== 0) return;
    const f = b.frame;
    const u = f.width * 0.32; // off to one side of the door
    const ox = f.ox + f.ux * u;
    const oz = f.oz + f.uz * u;
    const x = ox - f.ix * (WALL + 0.45);
    const z = oz - f.iz * (WALL + 0.45);
    out.push({ building: i, x, z, topX: ox + f.ix * 1.2, topZ: oz + f.iz * 1.2, y0: city.groundHeight(x, z), y1: b.base + b.height, facing: b.door.facing });
  });
  return out;
}
