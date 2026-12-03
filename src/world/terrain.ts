/**
 * San Francisco-style terrain: a handful of smooth hills over the city grid,
 * fading out to sea level at the waterfront. Streets climb straight over the
 * hills (no switchbacks), so the steepest blocks reach ~20% grades and cars
 * get airborne cresting them at speed.
 *
 * Pure function of position; no state.
 */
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
  return h * fade * fade * (3 - 2 * fade);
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
