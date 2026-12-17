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

/**
 * The roof deck (the membrane you walk on) sits this far above the top of a building's walls: the
 * roof slab and its insulation. Everything on a roof stands on it.
 */
export const ROOF_DECK = 0.66;

/** Climbing speed, m/s. */
export const CLIMB_SPEED = 3.2;

/** Roof styles that aren't flat (same list as roofProps' `flatRoofStyle`). */
const PITCHED = new Set(['victorian', 'pagoda', 'pyramid', 'canalhouse', 'mansion', 'warehouse', 'clocktower']);

export function fireEscapes(city: City): FireEscape[] {
  const out: FireEscape[] = [];
  const used = new Set(city.locations.map((l) => l.building));
  city.buildings.forEach((b, i) => {
    if (used.has(b) || b.height < 7 || b.height > 24 || i % 3 === 2) return;
    // Only flat roofs (roofProps' flatRoofStyle): on a gabled / hipped / pitched roof the top of the ladder
    // left you standing at the wall tops, inside the drawn roof (a black void with the slopes over you).
    if (PITCHED.has(b.style)) return;
    // (Two in three flat-roofed buildings get one, so there are about as many ladders as before.)
    const f = b.frame;
    const u = f.width * 0.32; // off to one side of the door
    const ox = f.ox + f.ux * u;
    const oz = f.oz + f.uz * u;
    const x = ox - f.ix * (WALL + 0.45);
    const z = oz - f.iz * (WALL + 0.45);
    out.push({ building: i, x, z, topX: ox + f.ix * 1.2, topZ: oz + f.iz * 1.2, y0: city.groundHeight(x, z), y1: b.base + b.height + ROOF_DECK, facing: b.door.facing });
  });
  return out;
}
