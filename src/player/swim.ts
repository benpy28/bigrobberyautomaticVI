/**
 * People in the water (pure: no Three.js, no DOM). Canals, the river, the lakes and the bay
 * sit WATER_DROP below the street behind waist-high quay walls: someone who jumps (or is
 * knocked) over one falls to the water and swims. Swimmers pass under bridges like boats,
 * the quay walls are hard edges, and you get out where there's a landing within reach (E or
 * Space) or by swimming into a low bank (the beach).
 */
import type { City, WaterRegion } from '../world/city';

/** Swimming speed (m/s) and flat-out crawl (drains energy). */
export const SWIM_SPEED = 1.2;
export const SWIM_SPRINT_SPEED = 1.8;
/** Feet below the surface while swimming: the head stays out, the body is sunk to the shoulders. */
export const SWIM_DEPTH = 1.35;
/** How far from the water's edge you can pull yourself out (m). */
export const CLIMB_REACH = 1.5;
/** A bank this low above the water (m) you just swim into and walk out (the beach). */
export const LOW_BANK = 0.75;
/** Extra energy drained per second by a flat-out crawl (on top of the normal sprint drain). */
export const SWIM_SPRINT_DRAIN = 0.6;

/**
 * The water surface a person at (x, z, height y) would be in, or null on land. Bridge decks
 * are land for someone up on them (y above the water) and water for a swimmer underneath.
 * The beach shallows (the first metres of the bay) are wading depth, not swimming.
 */
export function swimSurfaceAt(city: City, x: number, z: number, y: number): number | null {
  // Same answers as city.waterLevelAt / waterAt, through a coarse grid (this runs for every person every step).
  const inland = inlandWaterAt(city, x, z);
  const ocean = x > city.beach.maxX - 2.5 && x < city.beach.maxX + 420 && z > city.bounds.minZ - 150 && z < city.bounds.maxZ + 150;
  const level = ocean ? -0.25 : inland ? inland.level : null;
  if (level === null) return null;
  if (!inland && x < city.beach.maxX) return null;
  if (inland && y > level + 0.5 && city.isBridge(x, z)) return null;
  return level;
}

const CELL = 32;
const waterGrids = new WeakMap<City, { n: number; cells: Map<number, WaterRegion[]> }>();

/** city.waterAt through a 32 m grid of the regions (built once per city). */
export function inlandWaterAt(city: City, x: number, z: number): WaterRegion | null {
  let g = waterGrids.get(city);
  if (!g || g.n !== city.water.length) {
    const cells = new Map<number, WaterRegion[]>();
    for (const w of city.water) {
      for (let i = Math.floor(w.box.minX / CELL); i <= Math.floor(w.box.maxX / CELL); i++) {
        for (let j = Math.floor(w.box.minZ / CELL); j <= Math.floor(w.box.maxZ / CELL); j++) {
          const k = (i + 4096) * 8192 + (j + 4096);
          let list = cells.get(k);
          if (!list) cells.set(k, (list = []));
          list.push(w);
        }
      }
    }
    g = { n: city.water.length, cells };
    waterGrids.set(city, g);
  }
  const list = g.cells.get((Math.floor(x / CELL) + 4096) * 8192 + (Math.floor(z / CELL) + 4096));
  if (!list) return null;
  for (const w of list) if (x >= w.box.minX && x <= w.box.maxX && z > w.box.minZ && z < w.box.maxZ) return w;
  return null;
}

/**
 * Where to step ashore from the water at (x, z): the nearest quay, bank or the beach within
 * `reach` metres of the water's edge, or null if it's too far (out in the middle).
 */
export function landingNear(city: City, x: number, z: number, reach: number): { x: number; z: number } | null {
  const w = city.waterAt(x, z);
  if (!w) {
    // The bay: only near the beach.
    if (x > city.beach.maxX + reach * 2) return null;
    return { x: city.beach.maxX - 1, z: Math.max(city.beach.minZ + 1, Math.min(city.beach.maxZ - 1, z)) };
  }
  const options = [
    { d: z - w.box.minZ, x, z: w.box.minZ - 1.0 },
    { d: w.box.maxZ - z, x, z: w.box.maxZ + 1.0 },
  ];
  if (w.kind === 'lake') {
    options.push({ d: x - w.box.minX, x: w.box.minX - 1.0, z }, { d: w.box.maxX - x, x: w.box.maxX + 1.0, z });
  }
  options.sort((a, b) => a.d - b.d);
  for (const o of options) {
    if (o.d > reach) break;
    // Not into a building or another stretch of water.
    if (city.buildingAt(o.x, o.z) >= 0 || city.waterAt(o.x, o.z)) continue;
    return { x: o.x, z: o.z };
  }
  return null;
}

/** The nearest way out for someone swimming at (x, z), searching outward (for people who need to find a bank). */
export function nearestBank(city: City, x: number, z: number): { x: number; z: number } | null {
  for (const r of [CLIMB_REACH, 6, 15, 40, 120]) {
    const l = landingNear(city, x, z, r);
    if (l) return l;
  }
  return null;
}
