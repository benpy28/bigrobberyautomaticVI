/**
 * San Francisco-style terrain: a handful of smooth hills over the city grid,
 * fading out to sea level at the waterfront. Streets climb straight over the
 * hills (no switchbacks), so the steepest blocks reach ~20% grades and cars
 * get airborne cresting them at speed.
 *
 * Out on the coast two rocky hills rise straight from the sea (the headland and
 * the point), and the ground round the big lake is levelled into a basin so its
 * shore sits at one height.
 *
 * Pure function of position; no state.
 */
import { coastX } from './coast';

export interface Hill {
  x: number;
  z: number;
  h: number; // peak height (m)
  r: number; // radius (m, gaussian sigma)
}

/** The hills. Peak grade of a gaussian hill is about 0.6 * h / r. */
export const HILLS: Hill[] = [
  { x: -150, z: 175, h: 34, r: 92 }, // Nob Heights - the big one (~22% grades)
  { x: 210, z: 240, h: 20, r: 62 }, // a sharp knoll above the wharf
  { x: -235, z: -125, h: 17, r: 105 }, // western rise
  { x: 40, z: -40, h: 7, r: 150 }, // gentle swell under downtown
  { x: -330, z: 640, h: 42, r: 170 }, // Palm Crest: the canyon hills
  { x: 40, z: 760, h: 30, r: 140 }, // Palm Crest: the ridge above the coast
  { x: -560, z: 300, h: 16, r: 140 }, // the hillside west of Nob Heights
  { x: -1300, z: -520, h: 6, r: 260 }, // Westgate: a gentle rise
  { x: -170, z: 905, h: 16, r: 85 }, // Palm Crest: the north knoll
];

/** From `shoreX` (where the hills fade out) to the old straight water line (the city's beach.maxX). */
export const SHORE_TO_COAST = 49;

/** Hills out on the coast, beyond the beach: they fall straight into the sea. `dx` is from the coast base. */
export const COAST_HILLS: { dx: number; z: number; h: number; r: number }[] = [
  { dx: 62, z: 770, h: 17, r: 52 }, // Gull Head
  { dx: 40, z: -820, h: 11, r: 26 }, // Rook Point
];

/** Level basins: the ground is flattened to `level` inside the ellipse, easing back over `fall` metres. */
export const BASINS: { x: number; z: number; rx: number; rz: number; level: number; fall: number }[] = [
  { x: -794, z: -74, rx: 250, rz: 240, level: 0.5, fall: 110 }, // Mirror Lake
];

/** Ground height (m) of the natural terrain at (x,z). `shoreX` is where land meets the bay. */
export function terrainHeight(x: number, z: number, shoreX: number): number {
  let h = 0;
  for (const hill of HILLS) {
    const dx = x - hill.x;
    const dz = z - hill.z;
    h += hill.h * Math.exp(-(dx * dx + dz * dz) / (2 * hill.r * hill.r));
  }
  // Flatten towards the waterfront so the beach and piers sit at sea level.
  const fade = clamp01((shoreX - x) / 90);
  h *= fade * fade * (3 - 2 * fade);
  for (const b of BASINS) {
    const ex = (x - b.x) / b.rx;
    const ez = (z - b.z) / b.rz;
    const e = Math.sqrt(ex * ex + ez * ez);
    const r = Math.min(b.rx, b.rz);
    if (e > 1 + b.fall / r) continue;
    const m = 1 - clamp01(((e - 1) * r) / b.fall);
    const k = m * m * (3 - 2 * m);
    h = h * (1 - k) + b.level * k;
  }
  // Rocky coastal hills: they drop away at the waterline.
  const base = shoreX + SHORE_TO_COAST;
  for (const c of COAST_HILLS) {
    const dx = x - (base + c.dx);
    const dz = z - c.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 9 * c.r * c.r) continue;
    const toSea = clamp01((coastX(z, base) - x) / 18);
    h += c.h * Math.exp(-d2 / (2 * c.r * c.r)) * toSea * toSea * (3 - 2 * toSea);
  }
  return h;
}

/** Terrain slope (dh/dx, dh/dz) by central differences. */
export function terrainGradient(x: number, z: number, shoreX: number): { gx: number; gz: number } {
  const e = 0.5;
  return {
    gx: (terrainHeight(x + e, z, shoreX) - terrainHeight(x - e, z, shoreX)) / (2 * e),
    gz: (terrainHeight(x, z + e, shoreX) - terrainHeight(x, z - e, shoreX)) / (2 * e),
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
