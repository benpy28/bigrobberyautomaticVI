/**
 * What breaks up the street grid (fixed, not seeded, like the superblocks): roundabouts at a
 * handful of avenue junctions, a diagonal boulevard across Westgate to City Hall, civic
 * landmarks that take two blocks and close the street between them, cul-de-sacs and staggered
 * T-junctions in the residential streets, and one-way lanes in the old canal quarter.
 *
 * Indices: a junction (i, j) is roadsX[i] x roadsZ[j]; a block (bx, bz) lies between roadsX[bx]
 * and roadsX[bx + 1], roadsZ[bz] and roadsZ[bz + 1]. Everything here keeps clear of the original
 * 8x8 core (blocks 16..23 x 8..15), whose junctions the traffic tests are written against.
 * Pure data and geometry helpers: no Three.js, no DOM.
 */

export type Monument = 'fountain' | 'statue' | 'obelisk';

export interface RoundaboutPlan {
  i: number;
  j: number;
  name: string;
  monument: Monument;
}

/** Roundabouts (all at junctions with an avenue on both axes). */
export const ROUNDABOUTS: readonly RoundaboutPlan[] = [
  { i: 7, j: 2, name: 'Westgate Circus', monument: 'statue' },
  { i: 19, j: 2, name: 'Dockside Circle', monument: 'obelisk' },
  { i: 13, j: 8, name: 'Lakeside Circle', monument: 'fountain' },
  { i: 16, j: 20, name: 'Crest Circle', monument: 'fountain' },
  { i: 7, j: 20, name: 'Canal Circle', monument: 'obelisk' },
];

/** Radius of the kerbed, planted island (m). */
export const RB_ISLAND = 7;
/** Radius of the line traffic drives round the ring. */
export const RB_RING = 11.5;
/** Radius of the ring's outer kerb (the give-way line is just outside it). */
export const RB_OUTER = 16;
/** Ring nodes: one where each arm meets the ring, one between each pair of arms. */
export const RB_NODES = 8;
/** Speed round the ring (m/s, ~25 km/h). */
export const RB_SPEED = 7.5;
/** Pedestrian crossings on the arms are set back this far from the centre (m). */
export const RB_CROSSING = RB_OUTER + 5;

export interface BoulevardPlan {
  name: string;
  /** Junctions it runs through, in order (each step is one block diagonally). */
  junctions: readonly [number, number][];
  width: number;
  /** Lane line offset from the centre line. */
  lane: number;
}

/** The Parade: from the river bank in Westgate diagonally up to City Hall. */
export const BOULEVARDS: readonly BoulevardPlan[] = [
  { name: 'The Parade', junctions: [[1, 6], [2, 7], [3, 8], [4, 9]], width: 18, lane: 4.5 },
];
/** Pavement either side of a boulevard (m). */
export const BOULEVARD_WALK = 5;

export type LandmarkKind = 'cityhall' | 'courthouse' | 'station' | 'arena' | 'mall' | 'hospital';

export interface LandmarkPlan {
  kind: LandmarkKind;
  name: string;
  /** Two neighbouring blocks; the street between them is closed (paved over). */
  blocks: readonly [[number, number], [number, number]];
}

/** Civic landmarks. Each is one walk-in building over both blocks (some leave room for a plaza or a car park). */
export const LANDMARKS: readonly LandmarkPlan[] = [
  { kind: 'cityhall', name: 'City Hall', blocks: [[4, 9], [5, 9]] },
  { kind: 'courthouse', name: 'Westgate Law Courts', blocks: [[2, 8], [2, 9]] },
  { kind: 'station', name: 'Central Station', blocks: [[14, 13], [15, 13]] },
  { kind: 'arena', name: 'Dogpatch Arena', blocks: [[13, 3], [14, 3]] },
  { kind: 'mall', name: 'Crest Galleria', blocks: [[19, 17], [20, 17]] },
  { kind: 'hospital', name: 'Wend General Hospital', blocks: [[4, 15], [5, 15]] },
];

/**
 * Cul-de-sacs: a side street paved only part way from one end (`open`), finishing in a turning
 * circle; a footpath runs on to the far junction. Keys as in City.closed.
 */
export const CULDESACS: readonly { key: string; open: 'start' | 'end' }[] = [
  { key: 'x17,22', open: 'start' },
  { key: 'x18,18', open: 'end' },
  { key: 'z19,20', open: 'start' },
  { key: 'x5,1', open: 'start' },
  { key: 'x14,14', open: 'end' },
];
/** Turning circle radius at the end of a cul-de-sac. */
export const CULDESAC_BULB = 9;
/** How much of the stretch is still road (from the open end, to the middle of the turning circle). */
export const CULDESAC_REACH = 0.62;

/**
 * Staggered junctions: the side street stops at the avenue and carries on one street over on the
 * far side (closed stretches become pocket parks), so you can't run straight across.
 */
export const STAGGERS: readonly string[] = ['x2,10', 'x3,11', 'z6,12', 'z7,13'];

/** One-way lanes in the Canal Ring: key -> +1 (towards the higher road index) or -1. */
export const ONE_WAY: readonly [string, 1 | -1][] = [
  ['x8,15', 1], ['x8,16', 1], ['x8,17', 1], ['x8,18', 1],
  ['x9,15', -1], ['x9,16', -1], ['x9,17', -1], ['x9,18', -1],
  ['z22,1', 1], ['z22,2', 1], ['z22,3', 1], ['z22,4', 1],
  ['z21,1', -1], ['z21,2', -1], ['z21,3', -1], ['z21,4', -1],
];

/** Light cycle at a junction with a diagonal: three phases (along Z, along X, the diagonal). */
export const LIGHT_CYCLE_3 = 54;

/** Distance from (x, z) to the segment a-b. */
export function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  const px = ax + dx * t - x;
  const pz = az + dz * t - z;
  return Math.sqrt(px * px + pz * pz);
}

/** Ring angle of a point round a centre (0 = +Z, pi/2 = +X: same convention as headings). */
export function ringAngle(cx: number, cz: number, x: number, z: number): number {
  return Math.atan2(x - cx, z - cz);
}

/**
 * Where a straight lane line (origin o, unit direction d) first crosses a circle (centre c, radius r)
 * going along d, as a distance along the line; NaN if it misses. `far` takes the second crossing.
 */
export function lineCircle(ox: number, oz: number, dx: number, dz: number, cx: number, cz: number, r: number, far = false): number {
  const fx = ox - cx;
  const fz = oz - cz;
  const b = fx * dx + fz * dz;
  const c = fx * fx + fz * fz - r * r;
  const disc = b * b - c;
  if (disc < 0) return NaN;
  const s = Math.sqrt(disc);
  return far ? -b + s : -b - s;
}

/** The closed-street key of the stretch between a landmark's two blocks (as in City.closed). */
export function landmarkKey(blocks: readonly (readonly [number, number])[]): string {
  const [[ax, az], [bx, bz]] = blocks;
  return az === bz ? `x${Math.max(ax, bx)},${az}` : `z${Math.max(az, bz)},${ax}`;
}

/** Stone / brick colours of the landmarks. */
export const LANDMARK_COLOR: Record<LandmarkKind, number> = {
  cityhall: 0xe6dcc6,
  courthouse: 0xd8d2c4,
  station: 0xa8664a,
  arena: 0xc9ccd2,
  mall: 0xe9e4da,
  hospital: 0xeef0ee,
};

/** What's inside each landmark (the furnishing kinds interiors.ts knows). */
export const LANDMARK_INTERIOR: Record<LandmarkKind, 'office' | 'diner' | 'club' | 'boutique' | 'hospital'> = {
  cityhall: 'office',
  courthouse: 'office',
  station: 'diner',
  arena: 'club',
  mall: 'boutique',
  hospital: 'hospital',
};

interface Box2 {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Where a landmark's main building stands on its site (`inner`: the site inside its pavements),
 * which side its door faces, how tall it is, and the square / forecourt / car park in front.
 */
export function landmarkLayout(kind: LandmarkKind, inner: Box2): { box: Box2; side: 'x-' | 'x+' | 'z-' | 'z+'; height: number; plaza: Box2 | null; lot: Box2 | null } {
  const W = inner.maxX - inner.minX;
  const D = inner.maxZ - inner.minZ;
  const cx = (inner.minX + inner.maxX) / 2;
  const cz = (inner.minZ + inner.maxZ) / 2;
  // Main block along the north side of the site, a square in front of it (south).
  const north = (w: number, d: number, height: number) => {
    w = Math.min(w, W - 8);
    d = Math.min(d, D * 0.58);
    const box = { minX: cx - w / 2, maxX: cx + w / 2, minZ: inner.maxZ - 2 - d, maxZ: inner.maxZ - 2 };
    return { box, side: 'z-' as const, height, plaza: { minX: inner.minX, maxX: inner.maxX, minZ: inner.minZ, maxZ: box.minZ }, lot: null };
  };
  switch (kind) {
    case 'cityhall':
      return north(92, 30, 20);
    case 'hospital':
      return north(96, 32, 26);
    case 'station':
      return north(112, 30, 19);
    case 'courthouse': {
      // Long, set back from the east street behind a flight of steps.
      const w = Math.min(36, W - 14);
      const d = Math.min(78, D - 10);
      const box = { minX: inner.maxX - 12 - w, maxX: inner.maxX - 12, minZ: cz - d / 2, maxZ: cz + d / 2 };
      return { box, side: 'x+', height: 17, plaza: { minX: box.maxX, maxX: inner.maxX, minZ: inner.minZ, maxZ: inner.maxZ }, lot: null };
    }
    case 'arena': {
      const box = { minX: inner.minX + 3, maxX: inner.maxX - 3, minZ: inner.minZ + 3, maxZ: inner.maxZ - 3 };
      return { box, side: 'z-', height: 22, plaza: null, lot: null };
    }
    case 'mall': {
      const w = Math.min(72, W * 0.55);
      const box = { minX: inner.minX + 2, maxX: inner.minX + 2 + w, minZ: inner.minZ + 2, maxZ: inner.maxZ - 2 };
      return { box, side: 'x+', height: 13, plaza: null, lot: { minX: box.maxX + 1, maxX: inner.maxX, minZ: inner.minZ, maxZ: inner.maxZ } };
    }
  }
}
