/**
 * People in the water (pure: no Three.js, no DOM). Canals and the river sit WATER_DROP below
 * the street behind waist-high quay walls: someone who jumps (or is knocked) over one falls to
 * the water and swims. The lakes and ponds have natural banks (lakeShore.ts): you walk down
 * one, wade the shallows (under WADE_DEPTH) and swim where it gets deep, and walk back out.
 * Swimmers pass under bridges like boats, the quay walls are hard edges, and you get out where
 * there's a landing within reach (E or Space) or by swimming into a low bank (the beach, a lake shore).
 */
import type { City, WaterRegion } from '../world/city';
import { distToPoly, inShape } from '../world/shapes';
import { WADE_DEPTH } from '../world/lakeShore';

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
 * The beach shallows (the first metres of the bay) and a lake's shallows by its bank are
 * wading depth, not swimming.
 */
export function swimSurfaceAt(city: City, x: number, z: number, y: number): number | null {
  // Same answers as city.waterLevelAt / waterAt (the exact outlines and the curved coast), through a
  // cached grid: this runs for every person every step.
  const g = grid(city);
  // The bay first (as waterLevelAt: the river mouth is sea), then the inland water.
  if (x > g.coastMin - 2.5 && x > city.beach.minX && z > city.bounds.minZ - 150 && z < city.bounds.maxZ + 150) {
    const c = city.coastX(z); // only near the coast (cheap: a few exp)
    if (x > c - 2.5 && x < c + 420) return x < c ? null : -0.25; // the beach shallows: wading, not swimming
  }
  const inland = inlandWaterAt(city, x, z);
  if (!inland) return null;
  const level = inland.level;
  // A lake's shallows by the bank: wading (standing on the bed), not swimming.
  if (inland.kind === 'lake' && level - city.terrain(x, z) < WADE_DEPTH) return null;
  if (y > level + 0.5 && city.isBridge(x, z)) return null;
  return level;
}

const CELL = 32;
/** Fine cells: each is either all one region (or all land), or straddles an edge and is tested exactly. */
const FINE = 4;
const MIXED = 0;
interface WaterGrid {
  n: number;
  cells: Map<number, WaterRegion[]>;
  fine: Map<number, WaterRegion | null | typeof MIXED>;
  coastMin: number;
}
const waterGrids = new WeakMap<City, WaterGrid>();

function grid(city: City): WaterGrid {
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
    let coastMin = Infinity;
    for (let z = city.bounds.minZ - 150; z <= city.bounds.maxZ + 150; z += 2) coastMin = Math.min(coastMin, city.coastX(z));
    g = { n: city.water.length, cells, fine: new Map(), coastMin: coastMin - 1 };
    waterGrids.set(city, g);
  }
  return g;
}

function exactAt(list: readonly WaterRegion[], x: number, z: number): WaterRegion | null {
  for (const w of list) if (x >= w.box.minX && x <= w.box.maxX && z > w.box.minZ && z < w.box.maxZ && inShape(w.shape, x, z)) return w;
  return null;
}

/** city.waterAt (exact outlines, islands as holes) through a 32 m grid of the regions and a lazy 4 m cache. */
export function inlandWaterAt(city: City, x: number, z: number): WaterRegion | null {
  const g = grid(city);
  const list = g.cells.get((Math.floor(x / CELL) + 4096) * 8192 + (Math.floor(z / CELL) + 4096));
  if (!list) return null;
  const fi = Math.floor(x / FINE);
  const fj = Math.floor(z / FINE);
  const fk = (fi + 65536) * 131072 + (fj + 65536);
  let f = g.fine.get(fk);
  if (f === undefined) {
    // Uniform if no region's box edge or outline comes within the cell's half-diagonal of its centre.
    const cx = (fi + 0.5) * FINE;
    const cz = (fj + 0.5) * FINE;
    const r = FINE * 0.75;
    let uniform = true;
    for (const w of list) {
      const b = w.box;
      if (cx + r < b.minX || cx - r > b.maxX || cz + r < b.minZ || cz - r > b.maxZ) continue;
      if (cx - r < b.minX || cx + r > b.maxX || cz - r < b.minZ || cz + r > b.maxZ) { uniform = false; break; }
      if (distToPoly(w.shape.outer, cx, cz) < r || (w.shape.holes ?? []).some((h) => distToPoly(h, cx, cz) < r)) { uniform = false; break; }
    }
    f = uniform ? exactAt(list, cx, cz) : MIXED;
    g.fine.set(fk, f);
  }
  return f === MIXED ? exactAt(list, x, z) : f;
}

/**
 * Where to step ashore from the water at (x, z): the nearest dry spot (a quay, a bank, an
 * island or the beach) within `reach` metres, clear of buildings and walls, a step past the
 * edge; or null if there's none that close (out in the middle).
 */
export function landingNear(city: City, x: number, z: number, reach: number): { x: number; z: number } | null {
  const free = (px: number, pz: number) => {
    if (inlandWaterAt(city, px, pz) || px > city.coastX(pz) - 2.6 || city.buildingAt(px, pz) >= 0) return false;
    if (px < city.bounds.minX + 1 || pz < city.bounds.minZ + 1 || pz > city.bounds.maxZ - 1) return false;
    const gy = city.groundHeight(px, pz);
    let blocked = false;
    city.forEachSolidNear(px, pz, 0.5, gy + 0.2, gy + 1.6, (s) => {
      if (!blocked && px > s.box.minX - 0.45 && px < s.box.maxX + 0.45 && pz > s.box.minZ - 0.45 && pz < s.box.maxZ + 0.45) blocked = true;
    });
    return !blocked;
  };
  for (let r = 0.5; r <= reach + 1e-6; r += Math.max(0.5, r * 0.08)) {
    let best: { x: number; z: number } | null = null;
    let bestD = Infinity;
    const n = Math.min(160, Math.max(32, Math.ceil((Math.PI * 2 * r) / 2)));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const sx = Math.sin(a);
      const cz = Math.cos(a);
      const px = x + sx * r;
      const pz = z + cz * r;
      if (!free(px, pz)) continue;
      // Step on a little further, onto solid ground clear of the edge.
      const x2 = x + sx * (r + 1);
      const z2 = z + cz * (r + 1);
      const p = free(x2, z2) ? { x: x2, z: z2 } : { x: px, z: pz };
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (best) return best;
  }
  return null;
}

/** The nearest way out for someone swimming at (x, z), searching outward (for people who need to find a bank). */
export function nearestBank(city: City, x: number, z: number): { x: number; z: number } | null {
  return landingNear(city, x, z, 120);
}
