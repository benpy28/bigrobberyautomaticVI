/**
 * Procedural coastal city. Fully deterministic from a seed and contains no
 * Three.js code: the renderer reads this data to build meshes, the simulation
 * reads it for collision, line of sight and waypoint graphs.
 *
 * Layout (top-down, +X east, +Z north):
 *   - A grid of BLOCKS x BLOCKS city blocks separated by roads. Every third road
 *     is a wide 4-lane avenue; the rest are 2-lane streets.
 *   - East of the last road is a beach and then the bay. The coast is curved
 *     (`coastX(z)`, see coast.ts): coves, a headland and a rocky point.
 *   - Water has natural outlines (`WaterRegion.shape`): the river and canals bend
 *     between their bridges, lakes have bays and islands.
 *   - Districts are colour-coded and change building style.
 */
import { FENCE_HEIGHT, MilitaryBase, planBase } from './military';
import { Rng } from '../core/rng';
import { AABB, clamp, segmentVsAABB } from '../core/math';
import { StaticGrid } from './spatial';
import { WaypointGraph } from './graph';
import { defaultInterior, DoorInfo, Frame, frameFor, furnish, Interactable, InteriorKind, shellSolids, Side, sideFacing, Solid, WALL } from './interiors';
import { Camera, GameLocation, placeLocations } from './locations';
import { SHORE_TO_COAST, terrainGradient, terrainHeight } from './terrain';
import { CABLE_CAR_ROAD } from './terrainConstants';
import { wetSurface, type SurfaceKind } from './surface';
import { blob, distToPoly, edgePieces, inPoly, inShape, pieceBox, polyBox, Pt, Shape } from './shapes';
import { coastMax, coastX } from './coast';
import { ROOF_DECK } from './roofs';

export type DistrictId = 'strip' | 'downtown' | 'heights' | 'harbor' | 'coral' | 'lantern' | 'canals' | 'westgate' | 'palmcrest';

/** Building silhouettes the renderer knows how to dress. */
export type BuildingStyle = 'tower' | 'victorian' | 'pagoda' | 'warehouse' | 'mural' | 'waterfront' | 'pyramid' | 'canalhouse' | 'terrace' | 'mansion' | 'clocktower';

export interface District {
  id: DistrictId;
  name: string;
  /** Building body colours. */
  palette: number[];
  /** Neon accent colours. */
  neon: number[];
  minHeight: number;
  maxHeight: number;
  /** Colour used on the minimap and ground tint. */
  mapColor: number;
  style: BuildingStyle;
}

/** A coastal hill city in the spirit of San Francisco (names are original). */
export const DISTRICTS: Record<DistrictId, District> = {
  strip: {
    id: 'strip',
    name: 'The Wharf',
    palette: [0xf2efe6, 0x9fd3c7, 0xc0392b, 0xe8d5b5, 0x6c8ea4, 0xffffff],
    neon: [0xff3040, 0x18e0ff, 0xffd166],
    minHeight: 8,
    maxHeight: 22,
    mapColor: 0x2fb6c9,
    style: 'waterfront',
  },
  downtown: {
    id: 'downtown',
    name: 'Financial District',
    palette: [0x56657a, 0x8b96a6, 0x3d4a5c, 0xb8c2cc, 0x6f7f95, 0x2c3644],
    neon: [0x37b6ff, 0xffffff],
    minHeight: 34,
    maxHeight: 120,
    mapColor: 0x5a8cff,
    style: 'tower',
  },
  heights: {
    id: 'heights',
    name: 'Nob Heights',
    // Painted-lady Victorians.
    palette: [0xf6c6d0, 0xb5d8eb, 0xf9e79f, 0xc3e6cb, 0xe2c6f5, 0xffd8b1, 0xa8dadc],
    neon: [0xffb347],
    minHeight: 8,
    maxHeight: 13,
    mapColor: 0x9ad36a,
    style: 'victorian',
  },
  harbor: {
    id: 'harbor',
    name: 'Dogpatch Yards',
    palette: [0x8a7f74, 0x6f7b85, 0xa3533f, 0x5f6b5a, 0x9c8b6e],
    neon: [0xffa200],
    minHeight: 7,
    maxHeight: 18,
    mapColor: 0xffa23a,
    style: 'warehouse',
  },
  coral: {
    id: 'coral',
    name: 'Mission Flats',
    palette: [0xf4a261, 0xe9c46a, 0x2a9d8f, 0xe76f51, 0xf2cc8f, 0x81b29a],
    neon: [0xff3860, 0x2ef2a0],
    minHeight: 7,
    maxHeight: 18,
    mapColor: 0xff7a6b,
    style: 'mural',
  },
  canals: {
    id: 'canals',
    name: 'Canal Ring',
    // Tall, narrow brick canal houses with white trim.
    palette: [0x6b2d1f, 0x4a2c22, 0x7a3b2e, 0x2f2f33, 0x5c4033, 0x8b5a3c, 0x3d2b24],
    neon: [0xffd27a],
    minHeight: 12,
    maxHeight: 19,
    mapColor: 0xc98b5a,
    style: 'canalhouse',
  },
  westgate: {
    id: 'westgate',
    name: 'Westgate',
    // Brick and Portland-stone terraces.
    palette: [0x8e4b3b, 0xb9a88c, 0xd6cfc0, 0x7d3f31, 0xa49a87, 0x5e5e60],
    neon: [0xff2b2b, 0x2b6cff],
    minHeight: 10,
    maxHeight: 17,
    mapColor: 0x9aa0b5,
    style: 'terrace',
  },
  palmcrest: {
    id: 'palmcrest',
    name: 'Palm Crest',
    // White stucco and cream villas.
    palette: [0xf8f4ec, 0xefe3cf, 0xf3d9c4, 0xe8eef2, 0xfff7e6, 0xd9cbb3],
    neon: [0xffd166],
    minHeight: 6,
    maxHeight: 10,
    mapColor: 0x7fd18b,
    style: 'mansion',
  },
  lantern: {
    id: 'lantern',
    name: 'Lantern Row',
    palette: [0xb22222, 0xd4a017, 0x2e7d32, 0xf5e6c8, 0x8b1e1e],
    neon: [0xff2020, 0xffd700],
    minHeight: 9,
    maxHeight: 22,
    mapColor: 0xe63946,
    style: 'pagoda',
  },
};

export interface Road {
  /** Centre line coordinate (x for N-S roads, z for E-W roads). */
  c: number;
  width: number;
  avenue: boolean;
  /** Lane centre offset from the road centre line. */
  lane: number;
}

export interface Building {
  box: AABB;
  height: number;
  color: number;
  neon: number | null;
  district: DistrictId;
  /** Roof detail flag for the renderer (water tank / antenna / sign). */
  roof: 0 | 1 | 2 | 3;
  door: DoorInfo;
  frame: Frame;
  interior: InteriorKind;
  /** Behind-the-counter clerk spot (if the interior has a counter). */
  clerk: { x: number; z: number; facing: number } | null;
  /** Interaction point inside, in front of the counter. */
  marker: { x: number; z: number };
  cameraMounts: { x: number; z: number }[];
  /** Random value used to pick interior type deterministically. */
  pick: number;
  /** Floor height: the street level at the front door. */
  base: number;
  /** Lowest natural ground under the footprint (walls reach down to it). */
  groundMin: number;
  style: BuildingStyle;
}

export interface Prop {
  kind: 'lamp' | 'palm' | 'hydrant' | 'bench' | 'bin' | 'newsbox' | 'mailbox' | 'planter' | 'bikerack' | 'cafe' | 'stall' | 'cart';
  x: number;
  z: number;
  rot: number;
}

export interface LootSpot {
  id: number;
  kind: 'register' | 'safe';
  x: number;
  z: number;
  building: number;
  min: number;
  max: number;
  /** Seconds of holding E needed. */
  time: number;
  cooldown: number;
  progress: number;
}

export interface Block {
  bx: number;
  bz: number;
  box: AABB; // includes sidewalk
  district: DistrictId;
  park: boolean;
  /** A lake fills the block inside its sidewalks. */
  lake?: boolean;
  /** A canal / river band runs east-west through the middle of the block (z range). */
  band?: { minZ: number; maxZ: number };
  /** Part of a superblock (a big park or lake where the streets between blocks are closed): index into City.superblocks. */
  sb?: number;
}

/**
 * A superblock: several blocks merged into one big park or lake, with the
 * streets between them closed (no traffic). Block indices inclusive.
 */
export interface Superblock {
  name: string;
  kind: 'park' | 'lake';
  bx0: number;
  bz0: number;
  bx1: number;
  bz1: number;
  /** Lakes: an island in the middle block. */
  island?: boolean;
  /** Parks: a pond in the middle block. */
  pond?: boolean;
}

/** What a closed stretch of road became: lawn (parks and lake shores) or paving (pedestrian streets). */
export type ClosedKind = 'park' | 'plaza';

/**
 * Inland water: canals and the river (one stretch per block, running on under the
 * road bridges) and lakes. Each has a natural outline (`shape`): the river bends
 * and widens between its bridges, canals curve gently, lakes have bays, points and
 * islands. `box` is just the outline's bounding box (a quick first test).
 */
export interface WaterRegion {
  kind: 'canal' | 'river' | 'lake';
  box: AABB;
  /** The water's exact outline (with islands as holes). */
  shape: Shape;
  /** Canals and the river: the straight channel under the bridges at either end (z range). */
  channel?: { minZ: number; maxZ: number };
  /** Water surface height. */
  level: number;
  name: string;
  /** Sides that carry on into more of the same water (no quay wall there). */
  open?: { minX?: boolean; maxX?: boolean; minZ?: boolean; maxZ?: boolean };
  /** Boats are moored here at the start. */
  moor?: boolean;
  /** Part of a superblock lake. */
  sb?: boolean;
}

export const BLOCKS = 24;
/** The original city (the downtown core) sits in blocks CORE_X..CORE_X+7, CORE_Z..CORE_Z+7. */
export const CORE_X = 16;
export const CORE_Z = 8;
export const CORE = 8;
/** Water sits this far below the street in canals, the river and lakes. */
export const WATER_DROP = 1.7;
export const BLOCK_SIZE = 60;
/**
 * Block depths (m) between consecutive roads, so the city isn't a uniform grid.
 * The original 8x8 core (and the rows/columns it shares) keep BLOCK_SIZE.
 * Index = block bx (for roadsX) or bz (for roadsZ). Fixed, not seeded, so the
 * map is the same in every city.
 */
const GAPS_X = [72, 54, 66, 58, 80, 50, 64, 70, 56, 62, 76, 52, 68, 58, 74, 60];
const GAPS_Z = [64, 56, 74, 60, 52, 84, 58, 66];
const GAPS_Z_NORTH = [70, 58, 78, 62, 54, 72, 60, 66];
function gapFor(axis: 'x' | 'z', i: number): number {
  if (axis === 'x') return i < CORE_X ? GAPS_X[i] : BLOCK_SIZE;
  if (i < CORE_Z) return GAPS_Z[i];
  if (i >= CORE_Z + CORE) return GAPS_Z_NORTH[i - CORE_Z - CORE] ?? BLOCK_SIZE;
  return BLOCK_SIZE;
}

/**
 * The superblocks. Each is bounded by avenues, clear of the original core, the canals,
 * the river and Fort Bayview. Mirror Lake is the big one: 6x6 blocks (the avenues
 * that ran through it are gone), a natural lake with bays and two islands.
 */
export const SUPERBLOCKS: Superblock[] = [
  { name: 'Mirror Lake', kind: 'lake', bx0: 7, bz0: 8, bx1: 12, bz1: 13, island: true },
  { name: 'Crest Reservoir', kind: 'lake', bx0: 13, bz0: 17, bx1: 15, bz1: 19 },
  { name: 'Founders Park', kind: 'park', bx0: 13, bz0: 8, bx1: 15, bz1: 10, pond: true },
  { name: 'Kingsmere Common', kind: 'park', bx0: 1, bz0: 2, bx1: 3, bz1: 4 },
  { name: 'Tulip Green', kind: 'park', bx0: 4, bz0: 11, bx1: 6, bz1: 12 },
];
/** Pedestrian streets (closed stretches of side street between built-up blocks). */
const PLAZA_COUNT = 12;
export const SIDEWALK = 5;
export const STREET_WIDTH = 14;
export const AVENUE_WIDTH = 24;
export const BEACH_WIDTH = 55;
export const CURB_HEIGHT = 0.18;

export class City {
  /** Tyre grip multiplier from the weather (1 = dry). Set by the simulation each step. */
  grip = 1;
  /** How soaked the ground is, 0..1 (set by the simulation with `grip`): wet dirt and lawns turn to mud. */
  wetness = 0;
  /**
   * Standing street poles and trees in the way of a straight drive (set by the simulation
   * from its StreetProps), so AI shortcuts don't cut through them. Null: none known.
   */
  streetBlocks: ((ax: number, az: number, bx: number, bz: number, halfWidth: number) => boolean) | null = null;
  readonly roadsX: Road[] = []; // run north-south, positioned along X
  readonly roadsZ: Road[] = []; // run east-west, positioned along Z
  readonly blocks: Block[] = [];
  /** Fort Bayview (on a park). */
  base: MilitaryBase | null = null;
  readonly buildings: Building[] = [];
  readonly props: Prop[] = [];
  readonly traffic = new WaypointGraph();
  readonly peds = new WaypointGraph();
  /** Driveable bounds (walls around the city, ocean on the east). */
  readonly bounds: AABB;
  readonly beach: AABB;
  /** Where the hills fade out towards the bay (x). */
  readonly shoreX: number;
  /** The shore path round each superblock lake (walkable rings, also painted on the ground). */
  readonly lakePaths: Pt[][] = [];
  /** All collidable / renderable boxes: walls, lintels, upper-floor cores, furniture. */
  readonly solids: Solid[] = [];
  readonly grid: StaticGrid<Solid>;
  readonly locations: GameLocation[];
  readonly cameras: Camera[];
  readonly loot: LootSpot[] = [];
  /** Per-intersection light phase offset (seconds). */
  readonly lightOffset: number[] = [];
  /** traffic node id for intersection (i,j). */
  readonly nodeAt: number[][] = [];
  /** Big parks and lakes made of several blocks. */
  readonly superblocks: Superblock[] = SUPERBLOCKS;
  /**
   * Closed stretches of road (no traffic): `x${i},${j}` is roadsX[i] between roadsZ[j]
   * and roadsZ[j+1]; `z${j},${i}` is roadsZ[j] between roadsX[i] and roadsX[i+1].
   */
  readonly closed = new Map<string, ClosedKind>();
  /** Intersections with every approach closed (inside a superblock): `${i},${j}`. */
  private readonly deadJunctions = new Set<string>();

  constructor(readonly seed = 1337) {
    const rng = new Rng(seed);
    this.layoutRoads();
    const first = this.roadsX[0];
    const last = this.roadsX[this.roadsX.length - 1];
    const firstZ = this.roadsZ[0];
    const lastZ = this.roadsZ[this.roadsZ.length - 1];
    const eastEdge = last.c + last.width / 2;
    this.beach = { minX: eastEdge, maxX: eastEdge + BEACH_WIDTH, minZ: firstZ.c - firstZ.width / 2, maxZ: lastZ.c + lastZ.width / 2 };
    this.bounds = {
      minX: first.c - first.width / 2,
      // The furthest the land reaches into the bay (the headland); coastX(z) is the real edge.
      maxX: coastMax(firstZ.c - firstZ.width / 2, lastZ.c + lastZ.width / 2, this.beach.maxX),
      minZ: firstZ.c - firstZ.width / 2,
      maxZ: lastZ.c + lastZ.width / 2,
    };
    this.shoreX = this.beach.maxX - SHORE_TO_COAST; // = beach.minX + 6
    this.planSuperblocks();
    this.generateBlocks(rng);
    // Fort Bayview takes the north-west corner block: clear what was built there
    // (the block is still generated, so the rest of the city doesn't change).
    this.base = planBase(this.blocks);
    if (this.base) {
      const y = this.base.block.box;
      for (let i = this.buildings.length - 1; i >= 0; i--) {
        const b = this.buildings[i].box;
        if (b.maxX > y.minX && b.minX < y.maxX && b.maxZ > y.minZ && b.minZ < y.maxZ) this.buildings.splice(i, 1);
      }
    }
    this.buildings.forEach((b, i) => {
      const k = this.blockKeyAt((b.box.minX + b.box.maxX) / 2, (b.box.minZ + b.box.maxZ) / 2);
      let list = this.blockBuildings.get(k);
      if (!list) this.blockBuildings.set(k, (list = []));
      list.push(i);
    });
    this.planPlazas(new Rng(seed ^ 0x9a2b));
    this.generateProps(rng);
    this.streetFurniture(new Rng(seed ^ 0x5f3e));
    // Clear trees and benches inside the base.
    if (this.base) {
      const y = this.base.yard;
      for (let i = this.props.length - 1; i >= 0; i--) {
        const p = this.props[i];
        if (p.x > y.minX - 1 && p.x < y.maxX + 1 && p.z > y.minZ - 1 && p.z < y.maxZ + 1) this.props.splice(i, 1);
      }
    }
    this.buildTrafficGraph(rng);
    this.buildPedGraph();
    const placed = placeLocations(this, seed);
    this.locations = placed.locations;
    this.cameras = placed.cameras;
    // Westgate's clock tower stands by the river.
    const wg = this.buildings.filter((b) => b.district === 'westgate').sort((a, b) => Math.abs((a.box.minZ + a.box.maxZ) / 2 - this.riverZ()) - Math.abs((b.box.minZ + b.box.maxZ) / 2 - this.riverZ()));
    if (wg[0]) {
      wg[0].style = 'clocktower';
      wg[0].height = Math.max(wg[0].height, 24);
    }
    // The pyramid tower: the tallest downtown building gets the landmark spire.
    const towers = this.buildings.filter((b) => b.district === 'downtown').sort((a, b) => b.height - a.height);
    if (towers[0]) {
      towers[0].style = 'pyramid';
      towers[0].height = Math.max(towers[0].height, 150);
    }
    this.buildings.forEach((b, i) => {
      // Floor level = the street at the front door; the hill runs underneath.
      b.base = this.terrain(b.door.x, b.door.z);
      b.groundMin = Math.min(
        b.base,
        this.terrain(b.box.minX, b.box.minZ), this.terrain(b.box.maxX, b.box.minZ),
        this.terrain(b.box.minX, b.box.maxZ), this.terrain(b.box.maxX, b.box.maxZ),
      );
      this.solids.push(...shellSolids(b.box, b.door.side, b.height, b.color, i, b.base, b.groundMin));
      const res = furnish(b.interior, b.frame, new Rng((seed * 7919 + i * 104729) >>> 0), i, b.base);
      this.solids.push(...res.solids);
      this.machines.push(...res.machines);
      b.clerk = res.clerk;
      b.marker = res.marker;
      b.cameraMounts = res.cameraMounts;
    });
    // Locations need the furnished marker / camera positions.
    for (const l of this.locations) {
      const b = l.building;
      if (b.clerk || l.kind === 'bank') {
        l.x = b.marker.x;
        l.z = b.marker.z;
      }
      for (const id of l.cameras) {
        const cam = this.cameras[id];
        const mount = b.cameraMounts[cam.mount];
        cam.x = mount.x;
        cam.z = mount.z;
        cam.y = b.base + 3.7;
        cam.heading = Math.atan2(l.x - cam.x, l.z - cam.z);
      }
    }
    this.placeLoot();
    this.buildWater();
    // Nothing standing in the water (lamps on a lake shore, palms on the river mouth...).
    for (let i = this.props.length - 1; i >= 0; i--) {
      const p = this.props[i];
      if ((this.waterAt(p.x, p.z) && !this.isBridge(p.x, p.z)) || p.x > this.coastX(p.z) - 3) this.props.splice(i, 1);
    }
    if (this.base) {
      for (const f of this.base.fences) {
        const g = this.terrain((f.minX + f.maxX) / 2, (f.minZ + f.maxZ) / 2);
        this.solids.push({ box: f, minY: g - 1, maxY: g + FENCE_HEIGHT, kind: 'wall', building: -1, color: 0x7d8471, glow: 0, collide: true });
      }
      // Towers, the barracks, containers and sandbags: solid, and they block sight and rounds.
      for (const s of this.base.structures) {
        const g = this.terrain((s.box.minX + s.box.maxX) / 2, (s.box.minZ + s.box.maxZ) / 2);
        this.solids.push({ box: s.box, minY: g - 1, maxY: g + s.h, kind: 'wall', building: -1, color: s.color, glow: 0, collide: true });
      }
    }
    this.grid = new StaticGrid(this.solids, 24);
  }

  private placeLoot(): void {
    const registerKinds = ['store', 'diner', 'boutique', 'gunstore', 'club', 'dealership'];
    const safeKinds = ['office', 'apartment', 'warehouse', 'police'];
    this.buildings.forEach((b, i) => {
      if (b.clerk && registerKinds.includes(b.interior)) {
        this.loot.push({ id: this.loot.length, kind: 'register', x: b.clerk.x, z: b.clerk.z, building: i, min: 60, max: 420, time: 1.6, cooldown: 0, progress: 0 });
      }
      if (safeKinds.includes(b.interior)) {
        const f = b.frame;
        const u = -f.width / 2 + 0.9;
        const d = f.depth - 0.9;
        const p = { x: f.ox + f.ux * u + f.ix * d, z: f.oz + f.uz * u + f.iz * d };
        const rich = b.interior === 'office' || b.interior === 'police';
        this.loot.push({ id: this.loot.length, kind: 'safe', x: p.x, z: p.z, building: i, min: rich ? 600 : 200, max: rich ? 3200 : 1400, time: 5, cooldown: 0, progress: 0 });
        this.solids.push({
          box: { minX: p.x - 0.35, maxX: p.x + 0.35, minZ: p.z - 0.35, maxZ: p.z + 0.35 }, minY: b.base, maxY: b.base + 0.9, kind: 'furniture', building: i,
          color: 0x4b5563, glow: 0, collide: false,
        });
      }
    });
  }

  private layoutRoads(): void {
    const make = (out: Road[]) => {
      let cursor = 0;
      for (let i = 0; i <= BLOCKS; i++) {
        const avenue = (((i - offset) % 3) + 3) % 3 === 0;
        const width = avenue ? AVENUE_WIDTH : STREET_WIDTH;
        out.push({ c: cursor + width / 2, width, avenue, lane: avenue ? 6.5 : 3.5 });
        cursor += width + (i < BLOCKS ? gapFor(axis, i) : 0);
      }
      // Keep the original city exactly where it was: centre its 8x8 core on the origin.
      const a = out[offset];
      const b = out[offset + CORE];
      const shift = -((a.c - a.width / 2) + (b.c + b.width / 2)) / 2;
      for (const r of out) r.c += shift;
    };
    let offset = CORE_X;
    let axis: 'x' | 'z' = 'x';
    make(this.roadsX);
    offset = CORE_Z;
    axis = 'z';
    make(this.roadsZ);
  }

  districtFor(bx: number, bz: number): DistrictId {
    // The original city keeps its layout.
    const cx = bx - CORE_X;
    const cz = bz - CORE_Z;
    if (cx >= 0 && cz >= 0 && cz < CORE) {
      if (cx >= CORE - 2) return 'strip';
      if (cz <= 1) return 'harbor';
      if (cx >= 3 && cx <= 5 && cz >= 3 && cz <= 5) return 'downtown';
      if (cx === 2 && cz >= 3 && cz <= 5) return 'lantern';
      if (cz >= 6) return 'heights';
      return 'coral';
    }
    if (bx >= BLOCKS - 2) return 'strip'; // the waterfront runs the length of the coast
    if (bx >= 12 && bz < CORE_Z) return 'harbor'; // the docks stretch south
    if (bx >= 12 && bz >= CORE_Z + CORE) return 'palmcrest'; // hills and villas to the north
    if (bx >= 12) return 'heights'; // more hillside west of the old city
    return bz >= 12 ? 'canals' : 'westgate';
  }

  /** Vending machines, ATMs, jukeboxes and the rest (inside buildings). */
  readonly machines: Interactable[] = [];

  /** Inland water: canals, the river and lakes. */
  readonly water: WaterRegion[] = [];

  /** Index of the superblock containing block (bx, bz), or -1. */
  superblockOf(bx: number, bz: number): number {
    return this.superblocks.findIndex((q) => bx >= q.bx0 && bx <= q.bx1 && bz >= q.bz0 && bz <= q.bz1);
  }

  /** The area of a superblock inside its outer sidewalks. */
  superblockInner(q: Superblock): AABB {
    const x0 = this.roadsX[q.bx0];
    const x1 = this.roadsX[q.bx1 + 1];
    const z0 = this.roadsZ[q.bz0];
    const z1 = this.roadsZ[q.bz1 + 1];
    return {
      minX: x0.c + x0.width / 2 + SIDEWALK,
      maxX: x1.c - x1.width / 2 - SIDEWALK,
      minZ: z0.c + z0.width / 2 + SIDEWALK,
      maxZ: z1.c - z1.width / 2 - SIDEWALK,
    };
  }

  /** Close the streets inside every superblock and fill the lakes. Runs before the blocks are built. */
  private planSuperblocks(): void {
    for (const q of this.superblocks) {
      for (let i = q.bx0 + 1; i <= q.bx1; i++) for (let j = q.bz0; j <= q.bz1; j++) this.closed.set(`x${i},${j}`, 'park');
      for (let j = q.bz0 + 1; j <= q.bz1; j++) for (let i = q.bx0; i <= q.bx1; i++) this.closed.set(`z${j},${i}`, 'park');
      for (let i = q.bx0 + 1; i <= q.bx1; i++) for (let j = q.bz0 + 1; j <= q.bz1; j++) this.deadJunctions.add(`${i},${j}`);
      if (q.kind !== 'lake') continue;
      const inner = this.superblockInner(q);
      // One level for the whole lake: a little below the lowest street around it.
      let low = Infinity;
      for (let a = 0; a <= 8; a++)
        for (let b = 0; b <= 8; b++) low = Math.min(low, this.terrain(inner.minX + ((inner.maxX - inner.minX) * a) / 8, inner.minZ + ((inner.maxZ - inner.minZ) * b) / 8));
      const level = low - WATER_DROP;
      this.water.push(this.lakeRegion(q, inner, level));
    }
  }

  /**
   * A superblock lake: a natural outline with bays and points inside a lawn margin
   * (the shore path runs round it), and islands for the big one.
   */
  private lakeRegion(q: Superblock, inner: AABB, level: number): WaterRegion {
    const big = (inner.maxX - inner.minX) > 300;
    const margin = big ? 14 : 11;
    const fit = { minX: inner.minX + margin, maxX: inner.maxX - margin, minZ: inner.minZ + margin, maxZ: inner.maxZ - margin };
    const cx = (fit.minX + fit.maxX) / 2;
    const cz = (fit.minZ + fit.maxZ) / 2;
    const rx = (fit.maxX - fit.minX) / 2;
    const rz = (fit.maxZ - fit.minZ) / 2;
    const seed = q.bx0 * 31 + q.bz0 * 7;
    const outer = blob(cx, cz, rx, rz, seed, {
      wobble: big ? 0.2 : 0.14,
      points: big ? 160 : 96,
      fit,
      // A couple of deep bays (negative) and a long point (positive) make it read as a natural lake.
      bays: big
        ? [{ angle: 0.5, depth: -0.32, width: 0.22 }, { angle: 2.6, depth: -0.26, width: 0.18 }, { angle: 4.3, depth: 0.14, width: 0.35 }, { angle: 5.4, depth: -0.2, width: 0.16 }]
        : [{ angle: 1.9, depth: -0.18, width: 0.25 }],
    });
    const holes: Pt[][] = [];
    if (q.island) {
      // Two wooded islands, kept well inside the shore.
      const spots = [{ x: cx - rx * 0.18, z: cz + rz * 0.12, r: 0.17 }, { x: cx + rx * 0.36, z: cz - rz * 0.3, r: 0.08 }];
      spots.forEach((p, i) => {
        let k = 1;
        for (let tries = 0; tries < 8; tries++) {
          const isl = blob(p.x, p.z, rx * p.r * k, rz * p.r * 0.8 * k, seed + 17 + i, { wobble: 0.22, points: 48 });
          if (isl.every((v) => inPoly(outer, v.x, v.z) && distToPoly(outer, v.x, v.z) > 18)) {
            holes.push(isl);
            return;
          }
          k *= 0.8;
        }
      });
    }
    const shape: Shape = holes.length ? { outer, holes } : { outer };
    // The shore path: a ring a few metres out from the water.
    const ring: Pt[] = [];
    for (let i = 0; i < outer.length; i += big ? 4 : 3) {
      const p = outer[i];
      const dx = p.x - cx;
      const dz = p.z - cz;
      const d = Math.hypot(dx, dz) || 1;
      const x = Math.max(inner.minX + 2, Math.min(inner.maxX - 2, p.x + (dx / d) * 5));
      const z = Math.max(inner.minZ + 2, Math.min(inner.maxZ - 2, p.z + (dz / d) * 5));
      ring.push({ x, z });
    }
    this.lakePaths.push(ring);
    return { kind: 'lake', box: polyBox(outer), shape, level, name: q.name, moor: true, sb: true };
  }

  /**
   * Pedestrian streets: a few stretches of side street between two built-up blocks
   * in the older neighbourhoods become paved squares with trees (no traffic).
   */
  private planPlazas(rng: Rng): void {
    const blockAt = (bx: number, bz: number) => (bx >= 0 && bz >= 0 && bx < BLOCKS && bz < BLOCKS ? this.blocks[bx * BLOCKS + bz] : undefined);
    const built = (b: Block | undefined) => !!b && !b.park && !b.lake && !b.band && b.sb === undefined && b !== this.base?.block;
    const near = (b: Block) => this.base && Math.abs(b.bx - this.base.block.bx) <= 1 && Math.abs(b.bz - this.base.block.bz) <= 1;
    const cands: { key: string; a: Block; b: Block }[] = [];
    for (let i = 1; i < BLOCKS; i++) {
      if (this.roadsX[i].avenue || i === CABLE_CAR_ROAD) continue;
      for (let j = 0; j < BLOCKS; j++) {
        const a = blockAt(i - 1, j);
        const b = blockAt(i, j);
        if (!a || !b || !built(a) || !built(b) || near(a) || near(b)) continue;
        // The original core keeps every street.
        if (i >= CORE_X && j >= CORE_Z && j < CORE_Z + CORE) continue;
        if (!['canals', 'westgate', 'heights'].includes(a.district)) continue;
        cands.push({ key: `x${i},${j}`, a, b });
      }
    }
    for (let j = 1; j < BLOCKS; j++) {
      if (this.roadsZ[j].avenue) continue;
      for (let i = 0; i < BLOCKS; i++) {
        const a = blockAt(i, j - 1);
        const b = blockAt(i, j);
        if (!a || !b || !built(a) || !built(b) || near(a) || near(b)) continue;
        if (i >= CORE_X && j >= CORE_Z && j <= CORE_Z + CORE) continue;
        if (!['canals', 'westgate', 'heights'].includes(a.district)) continue;
        cands.push({ key: `z${j},${i}`, a, b });
      }
    }
    // Spread them out: no two pedestrian streets touch the same block.
    const usedBlocks = new Set<Block>();
    for (let n = 0; n < PLAZA_COUNT && cands.length; ) {
      const k = rng.int(0, cands.length - 1);
      const c = cands.splice(k, 1)[0];
      if (usedBlocks.has(c.a) || usedBlocks.has(c.b)) continue;
      usedBlocks.add(c.a);
      usedBlocks.add(c.b);
      this.closed.set(c.key, 'plaza');
      n++;
    }
  }

  /** Is this stretch of road open to traffic? axis 'x' = roadsX[road] between roadsZ[seg] and [seg+1]. */
  segmentOpen(axis: 'x' | 'z', road: number, seg: number): boolean {
    return !this.closed.has(`${axis}${road},${seg}`);
  }

  /** Every closed stretch of road (and the junctions between them) as a box, with what it became. */
  closedAreas(): { box: AABB; kind: ClosedKind }[] {
    const out: { box: AABB; kind: ClosedKind }[] = [];
    for (const [key, kind] of this.closed) {
      const [r, sg] = key.slice(1).split(',').map(Number);
      if (key[0] === 'x') {
        const R = this.roadsX[r];
        const a = this.roadsZ[sg];
        const b = this.roadsZ[sg + 1];
        out.push({ kind, box: { minX: R.c - R.width / 2, maxX: R.c + R.width / 2, minZ: a.c + a.width / 2, maxZ: b.c - b.width / 2 } });
      } else {
        const R = this.roadsZ[r];
        const a = this.roadsX[sg];
        const b = this.roadsX[sg + 1];
        out.push({ kind, box: { minX: a.c + a.width / 2, maxX: b.c - b.width / 2, minZ: R.c - R.width / 2, maxZ: R.c + R.width / 2 } });
      }
    }
    for (const key of this.deadJunctions) {
      const [i, j] = key.split(',').map(Number);
      const X = this.roadsX[i];
      const Z = this.roadsZ[j];
      out.push({ kind: 'park', box: { minX: X.c - X.width / 2, maxX: X.c + X.width / 2, minZ: Z.c - Z.width / 2, maxZ: Z.c + Z.width / 2 } });
    }
    return out;
  }

  /**
   * The river or a canal through block (bx, bz): its centre line and half-width
   * along x. Straight (the base width) under the bridges at both ends, it bends
   * and widens or narrows in between: the river swings well over in Westgate and
   * barely in the docks, the canals curve gently. Fixed per block (not seeded).
   */
  bandShape(bx: number, bz: number): { kind: 'canal' | 'river'; base: number; mid: number; zc: (x: number) => number; half: (x: number) => number } | null {
    const band = this.bandFor(bx, bz);
    if (!band) return null;
    const z0 = this.roadsZ[bz];
    const z1 = this.roadsZ[bz + 1];
    const mid = (z0.c + z0.width / 2 + z1.c - z1.width / 2) / 2;
    const ra = this.roadsX[bx];
    const rb = this.roadsX[bx + 1];
    const a = ra.c + ra.width / 2 + SIDEWALK + 2;
    const b = rb.c - rb.width / 2 - SIDEWALK - 2;
    const h1 = fract(Math.sin(bx * 12.9898 + bz * 78.233) * 43758.5453);
    const h2 = fract(Math.sin(bx * 39.346 + bz * 11.135) * 24634.6345);
    const sign = (bx + bz) % 2 ? 1 : -1;
    const river = band.kind === 'river';
    const amp = sign * (river ? (bx < 12 ? 9 + 5 * h1 : 2.5) : 3 + 2 * h1);
    const widen = river ? (bx < 12 ? -0.1 + 0.55 * h2 : 0.15 * h2) : 0.3 * h2;
    const bend = (x: number) => {
      const t = (x - a) / (b - a);
      if (t <= 0 || t >= 1) return 0;
      const sn = Math.sin(Math.PI * t);
      return sn * sn;
    };
    const base = band.width;
    // The river mouth: past the coast road the banks open out across the beach into the bay.
    const last = this.roadsX[BLOCKS];
    const e0 = last.c + last.width / 2 + 3;
    const reach = Math.max(10, coastX(mid, last.c + last.width / 2 + BEACH_WIDTH) - e0);
    const mouth = (x: number) => (river && bx === BLOCKS - 1 && x > e0 ? Math.min(1, (x - e0) / reach) : 0);
    return {
      kind: band.kind,
      base,
      mid,
      zc: (x) => mid + amp * bend(x) + 5 * mouth(x) * mouth(x),
      half: (x) => (base / 2) * (1 + widen * bend(x)) + 24 * mouth(x) * mouth(x),
    };
  }

  /**
   * Turn block bands and lakes into water regions (with the canal running on under
   * the road and pavement bridges) and wall them in with quays so you can't drive
   * or walk in. Canals and the river are split into one stretch per block, each a
   * little below the street there (the steps hide under the bridges), so the water
   * follows the hills. Every outline is natural: the walls follow the curves.
   */
  private buildWater(): void {
    const rowsDone = new Set<number>();
    const lastRoad = this.roadsX[this.roadsX.length - 1];
    for (const b of this.blocks) {
      if (b.band && !rowsDone.has(b.bz)) {
        rowsDone.add(b.bz);
        const row = this.blocks.filter((q) => q.bz === b.bz && q.band).sort((p, q) => p.bx - q.bx);
        const river = b.bz === 5;
        const name = river ? 'the River Wend' : `Keizer Canal ${rowsDone.size - 1}`;
        row.forEach((q, k) => {
          const sh = this.bandShape(q.bx, q.bz)!;
          const first = k === 0;
          const last = k === row.length - 1;
          const minX = first ? q.box.minX - (this.roadsX[0].width / 2 + 2) : this.roadsX[q.bx].c;
          // The river runs on across the beach into the bay.
          const maxX = last ? (river && q.bx === BLOCKS - 1 ? this.coastX(sh.mid) + 14 : q.box.maxX + 2) : this.roadsX[q.bx + 1].c;
          let low = Infinity;
          for (let a = 0; a <= 6; a++) low = Math.min(low, this.terrain(minX + ((Math.min(maxX, lastRoad.c) - minX) * a) / 6, sh.mid));
          const moor = river ? q.bx === 2 || q.bx === 14 : q.bx === 2;
          const xs: number[] = [];
          for (let x = minX; x < maxX; x += 2.5) xs.push(x);
          xs.push(maxX);
          const top = xs.map((x) => ({ x, z: sh.zc(x) + sh.half(x) }));
          const bottom = xs.map((x) => ({ x, z: sh.zc(x) - sh.half(x) })).reverse();
          const outer = [...top, ...bottom];
          this.water.push({
            kind: river ? 'river' : 'canal',
            box: polyBox(outer),
            shape: { outer },
            channel: { minZ: sh.mid - sh.base / 2, maxZ: sh.mid + sh.base / 2 },
            level: low - WATER_DROP,
            name,
            moor,
            open: { minX: !first, maxX: !last },
          });
        });
      }
      if (b.lake) {
        const fit = { minX: b.box.minX + SIDEWALK + 3, maxX: b.box.maxX - SIDEWALK - 3, minZ: b.box.minZ + SIDEWALK + 3, maxZ: b.box.maxZ - SIDEWALK - 3 };
        const name = b.sb !== undefined ? 'Founders Pond' : 'Crest Lake';
        const cx = (fit.minX + fit.maxX) / 2;
        const cz = (fit.minZ + fit.maxZ) / 2;
        const outer = blob(cx, cz, (fit.maxX - fit.minX) / 2, (fit.maxZ - fit.minZ) / 2, b.bx * 13 + b.bz, { fit, wobble: 0.18, points: 64, bays: [{ angle: 2.2, depth: -0.2, width: 0.3 }] });
        this.water.push({ kind: 'lake', box: polyBox(outer), shape: { outer }, level: this.terrain(cx, cz) - WATER_DROP, name, moor: true });
      }
    }
    // Quays: a waist-high wall along every edge where pavement meets water.
    const wall = (box: AABB) => {
      const g = this.terrain((box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2);
      // Down to below the water on either side (the level steps with the hills).
      let level = g - WATER_DROP;
      const cx = (box.minX + box.maxX) / 2;
      const cz = (box.minZ + box.maxZ) / 2;
      for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const w = this.waterAt(cx + dx, cz + dz);
        if (w) level = Math.min(level, w.level);
      }
      const bottom = level - 1;
      this.solids.push({ box, minY: bottom, maxY: g + 0.6, kind: 'wall', building: -1, color: 0x8d7b68, glow: 0, collide: true });
    };
    const t = 0.35;
    const follow = (pts: Pt[], closed: boolean) => {
      for (const [p, q] of edgePieces(pts, 2, closed)) wall(pieceBox(p, q, t));
    };
    for (const b of this.blocks) {
      const inX0 = b.box.minX + SIDEWALK;
      const inX1 = b.box.maxX - SIDEWALK;
      if (b.band) {
        const sh = this.bandShape(b.bx, b.bz)!;
        const along = (x0: number, x1: number, side: 1 | -1) => {
          const pts: Pt[] = [];
          for (let x = x0; x < x1; x += 2) pts.push({ x, z: sh.zc(x) + side * (sh.half(x) + t / 2) });
          pts.push({ x: x1, z: sh.zc(x1) + side * (sh.half(x1) + t / 2) });
          follow(pts, false);
        };
        along(inX0, inX1, 1);
        along(inX0, inX1, -1);
        // Railings where the pavement crosses the water (footbridges).
        for (const x of [inX0 - t / 2, inX1 + t / 2]) wall({ minX: x - t / 2, maxX: x + t / 2, minZ: sh.zc(x) - sh.half(x), maxZ: sh.zc(x) + sh.half(x) });
        // The river mouth: banks along the beach, out to the water's edge.
        if (b.bz === 5 && b.bx === BLOCKS - 1) {
          const e = this.beach.minX;
          const end = this.coastX(sh.mid) - 2;
          along(e, end, 1);
          along(e, end, -1);
        }
      }
    }
    // Lakes and ponds: a low wall all round the shore, and round each island.
    for (const w of this.water) {
      if (w.kind !== 'lake') continue;
      follow(w.shape.outer.map((p) => outward(p, w.shape.outer, t / 2)), true);
      for (const h of w.shape.holes ?? []) follow(h.map((p) => outward(p, h, -t / 2)), true);
    }
  }

  /** The bounding box of the (first) island in a superblock lake, or null. */
  islandOf(q: Superblock): AABB | null {
    if (!q.island) return null;
    const w = this.water.find((r) => r.sb && r.name === q.name);
    const h = w?.shape.holes?.[0];
    return h ? polyBox(h) : null;
  }

  /**
   * Places to tie up boats on a stretch of water: points in the water a little
   * off the shore (or the south quay), each with a heading along the bank, where a
   * hull `length` x `width` sits entirely on water. Up to `n`, at least `gap` apart.
   */
  berths(w: WaterRegion, n: number, length = 6, width = 2.6, gap = 9): { x: number; z: number; heading: number }[] {
    const out: { x: number; z: number; heading: number }[] = [];
    const fits = (x: number, z: number, h: number) => {
      const fx = Math.sin(h);
      const fz = Math.cos(h);
      const L = length / 2;
      const W = width / 2 + 0.4;
      for (const [a, b] of [[L, 0], [-L, 0], [0, W], [0, -W], [L, W], [L, -W], [-L, W], [-L, -W]]) {
        const px = x + fx * a + fz * b;
        const pz = z + fz * a - fx * b;
        if (this.waterAt(px, pz) !== w || this.isBridge(px, pz)) return false;
      }
      return true;
    };
    const poly = w.shape.outer;
    // Start from the southernmost point of the shore and work round.
    let start = 0;
    poly.forEach((p, i) => {
      if (p.z < poly[start].z) start = i;
    });
    for (let k = 0; k < poly.length && out.length < n; k++) {
      const i = (start + k) % poly.length;
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 0.5) continue;
      const h = Math.atan2(b.x - a.x, b.z - a.z);
      for (const off of [width / 2 + 1, width / 2 + 2.5, width / 2 + 4]) {
        // Try both sides of the edge (the water's side depends on the winding).
        let placed = false;
        for (const side of [1, -1]) {
          const mx = (a.x + b.x) / 2 + Math.cos(h) * off * side;
          const mz = (a.z + b.z) / 2 - Math.sin(h) * off * side;
          if (out.some((o) => Math.hypot(o.x - mx, o.z - mz) < gap)) continue;
          if (fits(mx, mz, h)) {
            out.push({ x: mx, z: mz, heading: h });
            placed = true;
            break;
          }
        }
        if (placed) break;
      }
    }
    return out;
  }

  /** Where the sand meets the sea at z (the bay is east of this line). */
  coastX(z: number): number {
    return coastX(z, this.beach.maxX);
  }

  /** The coastline sampled every few metres from south to north (well past both ends of the city). */
  coastline(step = 6): Pt[] {
    const out: Pt[] = [];
    for (let z = this.bounds.minZ - 400; z <= this.bounds.maxZ + 400; z += step) out.push({ x: this.coastX(z), z });
    return out;
  }

  /** Middle of the river (z). */
  riverZ(): number {
    const r = this.blocks.find((b) => b.bz === 5 && b.band);
    return r?.band ? (r.band.minZ + r.band.maxZ) / 2 : 0;
  }

  /** Water surface height at a point (ocean, river, canal or lake), or null on land. Bridges count as water underneath. */
  waterLevelAt(x: number, z: number): number | null {
    if (x > this.beach.minX && z > this.bounds.minZ - 150 && z < this.bounds.maxZ + 150) {
      const c = this.coastX(z);
      if (x > c - 2.5 && x < c + 420) return -0.25;
    }
    const w = this.waterAt(x, z);
    return w ? w.level : null;
  }

  /** Inland water region at a point (under bridges included), or null. */
  waterAt(x: number, z: number): WaterRegion | null {
    for (const w of this.water) if (x >= w.box.minX && x <= w.box.maxX && z > w.box.minZ && z < w.box.maxZ && inShape(w.shape, x, z)) return w;
    return null;
  }

  /** Is this a bridge (road or pavement over water)? */
  isBridge(x: number, z: number): boolean {
    const w = this.waterAt(x, z);
    if (!w || w.sb || w.kind === 'lake') return false;
    // The river mouth across the beach is open water.
    const last = this.roadsX[this.roadsX.length - 1];
    if (x > last.c + last.width / 2) return false;
    const k = this.blockKeyAt(x, z);
    if (k < 0) return true;
    const b = this.blocks[Math.floor(k / 64) * BLOCKS + (k % 64)];
    if (!b || x < b.box.minX || x > b.box.maxX) return true; // on the road
    return x < b.box.minX + SIDEWALK || x > b.box.maxX - SIDEWALK;
  }

  /** Canal rows in the Canal Ring and the river row through Westgate (block rows with a water band). */
  private bandFor(bx: number, bz: number): { width: number; kind: 'canal' | 'river' } | null {
    // The River Wend runs right across the city, through the docks and out into the bay.
    if (bz === 5) return { width: 26, kind: 'river' };
    if (bx >= 12) return null;
    if (bz >= 12 && bz % 3 === 2 && this.superblockOf(bx, bz) < 0) return { width: 12, kind: 'canal' };
    return null;
  }

  private generateBlocks(rng: Rng): void {
    for (let bx = 0; bx < BLOCKS; bx++) {
      for (let bz = 0; bz < BLOCKS; bz++) {
        const rx0 = this.roadsX[bx];
        const rx1 = this.roadsX[bx + 1];
        const rz0 = this.roadsZ[bz];
        const rz1 = this.roadsZ[bz + 1];
        const box: AABB = {
          minX: rx0.c + rx0.width / 2,
          maxX: rx1.c - rx1.width / 2,
          minZ: rz0.c + rz0.width / 2,
          maxZ: rz1.c - rz1.width / 2,
        };
        const district = this.districtFor(bx, bz);
        let park = district !== 'downtown' && district !== 'harbor' && rng.chance(0.1);
        const band = this.bandFor(bx, bz);
        const sb = this.superblockOf(bx, bz);
        const sbk = sb >= 0 ? this.superblocks[sb] : null;
        // Ponds in the middle of a park superblock, and a lake up in the Palm Crest hills.
        const lake = sbk ? !!sbk.pond && bx === sbk.bx0 + 1 && bz === sbk.bz0 + 1 : district === 'palmcrest' && bx === 18 && bz === 21;
        if (sbk) park = true;
        const blk: Block = { bx, bz, box, district, park: park && !band && !lake, lake };
        if (sb >= 0) blk.sb = sb;
        if (band) {
          // Buildings keep clear of the whole bend (the envelope of the water across the block).
          const sh = this.bandShape(bx, bz)!;
          let z0 = Infinity;
          let z1 = -Infinity;
          for (let x = box.minX; x <= box.maxX; x += 1) {
            z0 = Math.min(z0, sh.zc(x) - sh.half(x));
            z1 = Math.max(z1, sh.zc(x) + sh.half(x));
          }
          blk.band = { minZ: z0, maxZ: z1 };
        }
        this.blocks.push(blk);
        if (!blk.park && !lake) this.fillBlock(rng, box, district, blk.band);
      }
    }
  }

  private fillBlock(rng: Rng, block: AABB, districtId: DistrictId, band?: { minZ: number; maxZ: number }): void {
    const inner: AABB = {
      minX: block.minX + SIDEWALK,
      maxX: block.maxX - SIDEWALK,
      minZ: block.minZ + SIDEWALK,
      maxZ: block.maxZ - SIDEWALK,
    };
    if (districtId === 'canals' || districtId === 'westgate' || districtId === 'palmcrest') {
      this.fillNewBlock(rng, block, inner, districtId, band);
      return;
    }
    const d = DISTRICTS[districtId];
    // The river through the docks: a row of buildings either side of the water.
    const rows: AABB[] = band
      ? [{ ...inner, maxZ: band.minZ - 1.5 }, { ...inner, minZ: band.maxZ + 1.5 }].filter((r) => r.maxZ - r.minZ > 8)
      : [inner];
    for (const row of rows) {
    const nx = districtId === 'harbor' ? 1 : districtId === 'heights' ? 2 : rng.int(1, 2);
    // Row houses: many narrow lots shoulder to shoulder.
    const nz = band ? 1 : districtId === 'heights' ? 5 : districtId === 'harbor' ? rng.int(1, 2) : rng.int(1, 3);
    // An alley splits the block in two with ~45% probability.
    const alley = nx === 2 && rng.chance(0.45) ? 6 : 0;
    const gap = districtId === 'heights' ? 0.6 : 1.5;
    const w = row.maxX - row.minX;
    const h = row.maxZ - row.minZ;
    const cellW = (w - (nx - 1) * Math.max(alley, gap)) / nx;
    const cellH = (h - (nz - 1) * gap) / nz;
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const x0 = row.minX + i * (cellW + Math.max(alley, gap));
        const z0 = row.minZ + j * (cellH + gap);
        const setback = districtId === 'heights' ? rng.range(0.2, 0.6) : rng.range(0, 1.2);
        const box: AABB = { minX: x0 + setback, maxX: x0 + cellW - setback, minZ: z0 + setback, maxZ: z0 + cellH - setback };
        let height = rng.range(d.minHeight, d.maxHeight);
        if (districtId === 'downtown' && rng.chance(0.25)) height *= 1.4;
        const side = streetSide(box, block);
        const frame = frameFor(box, side);
        const pick = rng.next();
        const door = doorFor(box, side);
        this.buildings.push({
          box,
          height: Math.max(5, Math.round(height)),
          color: rng.pick(d.palette),
          neon: rng.chance(districtId === 'heights' ? 0.15 : 0.6) ? rng.pick(d.neon) : null,
          district: districtId,
          roof: rng.int(0, 3) as 0 | 1 | 2 | 3,
          door,
          frame,
          interior: defaultInterior(districtId, pick),
          clerk: null,
          marker: { x: door.x, z: door.z },
          cameraMounts: [],
          pick,
          base: 0,
          groundMin: 0,
          style: d.style,
        });
      }
    }
    }
  }

  /**
   * The new districts. Canal Ring: rows of tall, narrow gabled houses shoulder to
   * shoulder, facing the street (and the canal behind). Westgate: long brick and
   * stone terraces. Palm Crest: a few big villas set back on lawns.
   */
  private fillNewBlock(rng: Rng, block: AABB, inner: AABB, districtId: DistrictId, band?: { minZ: number; maxZ: number }): void {
    const d = DISTRICTS[districtId];
    const rows: AABB[] = band
      ? [
          { ...inner, maxZ: band.minZ - 1.5 },
          { ...inner, minZ: band.maxZ + 1.5 },
        ].filter((r) => r.maxZ - r.minZ > 8)
      : districtId === 'palmcrest'
        ? [inner]
        : [{ ...inner, maxZ: (inner.minZ + inner.maxZ) / 2 - 1 }, { ...inner, minZ: (inner.minZ + inner.maxZ) / 2 + 1 }];
    for (const row of rows) {
      const w = row.maxX - row.minX;
      const nx = districtId === 'canals' ? rng.int(5, 7) : districtId === 'westgate' ? rng.int(4, 6) : 2;
      const nz = districtId === 'palmcrest' ? 2 : 1;
      const gap = districtId === 'palmcrest' ? 10 : 0.4;
      const cellW = (w - (nx - 1) * gap) / nx;
      const cellH = (row.maxZ - row.minZ - (nz - 1) * gap) / nz;
      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < nz; j++) {
          const x0 = row.minX + i * (cellW + gap);
          const z0 = row.minZ + j * (cellH + gap);
          // Villas sit back on their lawns; town houses go right up to the pavement.
          const back = districtId === 'palmcrest' ? rng.range(4, 7) : 0.1;
          const box: AABB = { minX: x0 + back * 0.6, maxX: x0 + cellW - back * 0.6, minZ: z0 + back, maxZ: z0 + cellH - back };
          if (box.maxX - box.minX < 4.5 || box.maxZ - box.minZ < 6) continue;
          let height = rng.range(d.minHeight, d.maxHeight);
          // Every house a slightly different height in the canal rows.
          if (districtId === 'canals') height += rng.range(-1.5, 2.5);
          const side = streetSide(box, block);
          const frame = frameFor(box, side);
          const pick = rng.next();
          const door = doorFor(box, side);
          this.buildings.push({
            box,
            height: Math.max(5, Math.round(height)),
            color: rng.pick(d.palette),
            neon: rng.chance(districtId === 'palmcrest' ? 0.05 : 0.25) ? rng.pick(d.neon) : null,
            district: districtId,
            roof: rng.int(0, 3) as 0 | 1 | 2 | 3,
            door,
            frame,
            interior: defaultInterior(districtId, pick),
            clerk: null,
            marker: { x: door.x, z: door.z },
            cameraMounts: [],
            pick,
            base: 0,
            groundMin: 0,
            style: d.style,
          });
        }
      }
    }
  }

  private generateProps(rng: Rng): void {
    for (const b of this.blocks) {
      const { box } = b;
      // Lamps along every block edge, inside the sidewalk near the curb.
      const inset = 1.2;
      for (let x = box.minX + 8; x < box.maxX - 4; x += 22) {
        this.props.push({ kind: 'lamp', x, z: box.minZ + inset, rot: Math.PI });
        this.props.push({ kind: 'lamp', x, z: box.maxZ - inset, rot: 0 });
      }
      for (let z = box.minZ + 8; z < box.maxZ - 4; z += 22) {
        this.props.push({ kind: 'lamp', x: box.minX + inset, z, rot: -Math.PI / 2 });
        this.props.push({ kind: 'lamp', x: box.maxX - inset, z, rot: Math.PI / 2 });
      }
      const palmy = b.district === 'strip' || b.district === 'heights' || b.district === 'coral';
      if (palmy) {
        for (let x = box.minX + 19; x < box.maxX - 6; x += 22) {
          this.props.push({ kind: 'palm', x, z: box.minZ + 2.2, rot: rng.range(0, 6.28) });
          this.props.push({ kind: 'palm', x, z: box.maxZ - 2.2, rot: rng.range(0, 6.28) });
        }
      }
      if (b.park) {
        for (let i = 0; i < 9; i++) {
          this.props.push({ kind: 'palm', x: rng.range(box.minX + 8, box.maxX - 8), z: rng.range(box.minZ + 8, box.maxZ - 8), rot: rng.range(0, 6.28) });
        }
        this.props.push({ kind: 'bench', x: (box.minX + box.maxX) / 2, z: (box.minZ + box.maxZ) / 2, rot: 0 });
      }
      this.props.push({ kind: 'hydrant', x: box.minX + 3, z: box.minZ + 3, rot: 0 });
    }
    // Closed streets: a double row of trees and benches down pedestrian streets, trees on the park lawns.
    for (const a of this.closedAreas()) {
      const b = a.box;
      const alongZ = b.maxZ - b.minZ > b.maxX - b.minX;
      const len = alongZ ? b.maxZ - b.minZ : b.maxX - b.minX;
      const cx = (b.minX + b.maxX) / 2;
      const cz = (b.minZ + b.maxZ) / 2;
      if (len < 10) continue;
      for (let t = 6; t < len - 4; t += a.kind === 'plaza' ? 9 : 14) {
        const along = (alongZ ? b.minZ : b.minX) + t;
        const off = a.kind === 'plaza' ? 3.2 : rng.range(-3, 3);
        for (const sgn of a.kind === 'plaza' ? [-1, 1] : [1]) {
          const x = alongZ ? cx + sgn * off : along;
          const z = alongZ ? along : cz + sgn * off;
          this.props.push({ kind: 'palm', x, z, rot: rng.range(0, 6.28) });
        }
        if (a.kind === 'plaza' && t + 4.5 < len - 4) {
          const x = alongZ ? cx : along + 4.5;
          const z = alongZ ? along + 4.5 : cz;
          this.props.push({ kind: 'bench', x, z, rot: alongZ ? Math.PI / 2 : 0 });
        }
      }
    }
    for (let z = this.beach.minZ + 10; z < this.beach.maxZ; z += 18) {
      this.props.push({ kind: 'palm', x: this.beach.minX + 4 + rng.range(0, 6), z, rot: rng.range(0, 6.28) });
      // The back row follows the curve of the shore.
      const x = Math.max(this.beach.minX + 12, this.coastX(z + 7) - 10 - rng.range(0, 8));
      this.props.push({ kind: 'palm', x, z: z + 7, rot: rng.range(0, 6.28) });
    }
    this.woodland(new Rng(this.seed ^ 0x77d1));
  }

  /**
   * Woods round the edges of the map (west, north and south, past the last road)
   * and trees on the headland and the point: clumps, not rows. Out of reach of
   * traffic, so they're scenery that softens the city's square outline.
   */
  private woodland(rng: Rng): void {
    const b = this.bounds;
    const clump = (cx: number, cz: number, r: number, n: number) => {
      for (let i = 0; i < n; i++) {
        const a = rng.range(0, Math.PI * 2);
        const d = r * Math.sqrt(rng.next());
        const x = cx + Math.sin(a) * d;
        const z = cz + Math.cos(a) * d;
        // Off the city (past the edge roads), on dry land.
        const outside = x < b.minX - 6 || z < b.minZ - 6 || z > b.maxZ + 6;
        if (!outside || x > this.coastX(z) - 8 || this.waterAt(x, z)) continue;
        this.props.push({ kind: 'palm', x, z, rot: rng.range(0, 6.28) });
      }
    };
    // West edge.
    for (let z = b.minZ - 120; z < b.maxZ + 120; z += rng.range(55, 95)) clump(b.minX - rng.range(22, 110), z, rng.range(14, 30), rng.int(8, 18));
    // North and south edges.
    for (let x = b.minX - 60; x < this.beach.minX; x += rng.range(60, 100)) {
      clump(x, b.maxZ + rng.range(22, 110), rng.range(14, 30), rng.int(8, 18));
      clump(x, b.minZ - rng.range(22, 110), rng.range(14, 30), rng.int(8, 18));
    }
    // Wind-bent trees on the headland and the rocky point (inside the bounds, on the sand side of the coast).
    for (const [z, n] of [[770, 26], [-820, 10]] as const) {
      for (let i = 0; i < n; i++) {
        const zz = z + rng.range(-55, 55);
        const x = rng.range(this.beach.maxX + 4, this.coastX(zz) - 14);
        if (x < this.beach.maxX + 2 || this.waterLevelAt(x, zz) !== null) continue;
        this.props.push({ kind: 'palm', x, z: zz, rot: rng.range(0, 6.28) });
      }
    }
  }

  /**
   * Everyday clutter on the sidewalks: bins, news boxes, mailboxes, planters,
   * bike racks; café tables outside diners, market stalls on Lantern Row and
   * food carts on the Wharf. Visual only (no collision), kept off doorways.
   */
  private streetFurniture(rng: Rng): void {
    const doors = this.buildings.map((b) => b.door);
    const clear = (x: number, z: number) => !doors.some((d) => Math.hypot(d.x - x, d.z - z) < 3.5);
    const kinds: Prop['kind'][] = ['bin', 'bin', 'newsbox', 'mailbox', 'planter', 'planter', 'bikerack'];
    for (const b of this.blocks) {
      if (b.park) continue;
      const { box } = b;
      const inset = 1.6;
      const along = (x: number, z: number, rot: number) => {
        if (!clear(x, z) || !rng.chance(0.75)) return;
        const kind = b.district === 'lantern' && rng.chance(0.35) ? 'stall' : b.district === 'strip' && rng.chance(0.2) ? 'cart' : rng.pick(kinds);
        this.props.push({ kind, x, z, rot });
      };
      for (let x = box.minX + 14; x < box.maxX - 6; x += 22) {
        along(x, box.minZ + inset, Math.PI);
        along(x, box.maxZ - inset, 0);
      }
      for (let z = box.minZ + 14; z < box.maxZ - 6; z += 22) {
        along(box.minX + inset, z, -Math.PI / 2);
        along(box.maxX - inset, z, Math.PI / 2);
      }
    }
    // Café tables outside diners (either side of the door).
    for (const b of this.buildings) {
      if (b.interior !== 'diner') continue;
      const d = b.door;
      const fx = Math.sin(d.facing);
      const fz = Math.cos(d.facing);
      for (const s of [-1, 1]) this.props.push({ kind: 'cafe', x: d.x + fx * 2.2 - fz * s * 2.6, z: d.z + fz * 2.2 + fx * s * 2.6, rot: d.facing });
    }
  }

  private buildTrafficGraph(rng: Rng): void {
    for (let i = 0; i < this.roadsX.length; i++) {
      this.nodeAt[i] = [];
      for (let j = 0; j < this.roadsZ.length; j++) {
        const id = this.traffic.addNode(this.roadsX[i].c, this.roadsZ[j].c, i, j);
        this.nodeAt[i][j] = id;
        this.lightOffset[id] = rng.range(0, LIGHT_CYCLE);
      }
    }
    for (let i = 0; i < this.roadsX.length; i++)
      for (let j = 0; j < this.roadsZ.length; j++) {
        if (i + 1 < this.roadsX.length && this.segmentOpen('z', j, i)) this.traffic.addEdge(this.nodeAt[i][j], this.nodeAt[i + 1][j]);
        if (j + 1 < this.roadsZ.length && this.segmentOpen('x', i, j)) this.traffic.addEdge(this.nodeAt[i][j], this.nodeAt[i][j + 1]);
      }
  }

  private buildPedGraph(): void {
    // Corners of every block (inside the sidewalk) linked along the edges and across crosswalks.
    // Inside a superblock lake only the shore path is walkable.
    const lakes = this.superblocks.filter((q) => q.kind === 'lake').map((q) => this.superblockInner(q));
    const wet = (x: number, z: number) => lakes.some((l) => x > l.minX - 0.5 && x < l.maxX + 0.5 && z > l.minZ - 0.5 && z < l.maxZ + 0.5);
    const idx = new Map<string, number>();
    const inset = 2.5;
    const link = (a: number | undefined, b: number | undefined): void => {
      if (a === undefined || b === undefined || a < 0 || b < 0) return;
      this.peds.addEdge(a, b);
    };
    for (const b of this.blocks) {
      const c = [
        [b.box.minX + inset, b.box.minZ + inset],
        [b.box.maxX - inset, b.box.minZ + inset],
        [b.box.maxX - inset, b.box.maxZ - inset],
        [b.box.minX + inset, b.box.maxZ - inset],
      ];
      const ids = c.map(([x, z], k) => {
        if (wet(x, z)) return -1;
        const id = this.peds.addNode(x, z, b.bx * 2 + (k === 1 || k === 2 ? 1 : 0), b.bz * 2 + (k >= 2 ? 1 : 0));
        idx.set(`${b.bx},${b.bz},${k}`, id);
        return id;
      });
      for (let k = 0; k < 4; k++) link(ids[k], ids[(k + 1) % 4]);
    }
    for (const b of this.blocks) {
      const g = (bx: number, bz: number, k: number) => idx.get(`${bx},${bz},${k}`);
      link(g(b.bx, b.bz, 1), g(b.bx + 1, b.bz, 0));
      link(g(b.bx, b.bz, 2), g(b.bx + 1, b.bz, 3));
      link(g(b.bx, b.bz, 3), g(b.bx, b.bz + 1, 0));
      link(g(b.bx, b.bz, 2), g(b.bx, b.bz + 1, 1));
    }
    // The shore path round each superblock lake: a ring of nodes, joined to the
    // corners round the edge of the park.
    const dry = (ax: number, az: number, bx: number, bz: number) => {
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5);
      for (let i = 0; i <= n; i++) if (this.waterAt(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)) return false;
      return true;
    };
    for (const ring of this.lakePaths) {
      const ids: number[] = [];
      for (const p of ring) {
        const w = this.water.find((q) => q.sb && q.box.minX - 30 < p.x && q.box.maxX + 30 > p.x && q.box.minZ - 30 < p.z && q.box.maxZ + 30 > p.z);
        if (this.waterAt(p.x, p.z) || (w && distToPoly(w.shape.outer, p.x, p.z) < 2)) {
          ids.push(-1);
          continue;
        }
        ids.push(this.peds.addNode(p.x, p.z, -1, -1));
      }
      for (let i = 0; i < ids.length; i++) {
        const a = ids[i];
        const b = ids[(i + 1) % ids.length];
        if (a >= 0 && b >= 0 && dry(ring[i].x, ring[i].z, ring[(i + 1) % ids.length].x, ring[(i + 1) % ids.length].z)) link(a, b);
      }
      // Paths in from the corners round the park.
      const box = polyBox(ring);
      for (const n of [...this.peds.nodes]) {
        if (n.gx < 0 || n.x < box.minX - 40 || n.x > box.maxX + 40 || n.z < box.minZ - 40 || n.z > box.maxZ + 40) continue;
        let best = -1;
        let bd = 45;
        ids.forEach((id, i) => {
          if (id < 0) return;
          const d = Math.hypot(ring[i].x - n.x, ring[i].z - n.z);
          if (d < bd && dry(n.x, n.z, ring[i].x, ring[i].z)) {
            bd = d;
            best = id;
          }
        });
        if (best >= 0) link(n.id, best);
      }
    }
  }

  /** Natural terrain height (hills), without buildings. */
  terrain(x: number, z: number): number {
    return terrainHeight(x, z, this.shoreX);
  }

  /** Terrain slope at (x,z). */
  gradient(x: number, z: number): { gx: number; gz: number } {
    return terrainGradient(x, z, this.shoreX);
  }

  /** Walkable / drivable ground height: building floors, else terrain. */
  groundHeight(x: number, z: number): number {
    const b = this.buildingAt(x, z);
    if (b >= 0) return this.buildings[b].base;
    return this.terrain(x, z);
  }

  /** What the ground is made of here, with the weather (surface.ts gives each kind its grip, drag and bumps). */
  surfaceKind(x: number, z: number): SurfaceKind {
    return wetSurface(this.groundKind(x, z), this.wetness);
  }

  /**
   * Is this point up on the pavement level, behind a kerb (CURB_HEIGHT above the road)?
   * Blocks are; roads, pedestrianised and park streets (flush paving), the beach and water
   * aren't. For the vehicle kerb bump only: walking height is unchanged (groundHeight).
   */
  raisedAt(x: number, z: number): boolean {
    const bd = this.bounds;
    if (x >= this.beach.minX || x < bd.minX || z < bd.minZ || z > bd.maxZ) return false;
    if (roadAt(this.roadsX, x) >= 0 || roadAt(this.roadsZ, z) >= 0) return false;
    const w = this.waterAt(x, z);
    return !w || this.isBridge(x, z);
  }

  private closedBoxes: { box: AABB; kind: ClosedKind }[] | null = null;

  /**
   * The dry ground at a point, matching what the ground is painted as: asphalt on open roads
   * (a steel deck on the river bridges), concrete or brick paving on pavements and plazas,
   * lawns with gravel paths in the parks and on Palm Crest lots, sand on the beach, water in
   * the shallows.
   */
  groundKind(x: number, z: number): SurfaceKind {
    const bd = this.bounds;
    if (x >= this.beach.minX) {
      if (x > this.coastX(z) - 2.5 || this.waterAt(x, z)) return 'water';
      return 'sand';
    }
    if (x < bd.minX || z < bd.minZ || z > bd.maxZ) return 'grass';
    const w = this.waterAt(x, z);
    const bridge = !!w && this.isBridge(x, z);
    if (w && !bridge) return 'water';
    if (this.isOnRoad(x, z)) return bridge && w!.kind === 'river' ? 'metal' : 'asphalt';
    if (roadAt(this.roadsX, x) >= 0 || roadAt(this.roadsZ, z) >= 0) {
      // A closed stretch of street: paving, or a lawn with a gravel path down the middle.
      this.closedBoxes ??= this.closedAreas();
      for (const a of this.closedBoxes) {
        const b = a.box;
        if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
        if (a.kind === 'plaza') return 'cobbles';
        const alongZ = b.maxZ - b.minZ >= b.maxX - b.minX;
        const off = alongZ ? Math.abs(x - (b.minX + b.maxX) / 2) : Math.abs(z - (b.minZ + b.maxZ) / 2);
        return off < 1.4 ? 'dirt' : 'grass';
      }
      return 'asphalt';
    }
    const blk = this.blocks[segAt(this.roadsX, x) * BLOCKS + segAt(this.roadsZ, z)];
    if (!blk) return 'concrete';
    const pave: SurfaceKind = blk.district === 'lantern' || blk.district === 'canals' ? 'cobbles' : 'concrete';
    if (this.buildingAt(x, z) >= 0) return 'concrete';
    const b = blk.box;
    const edge = Math.min(x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z);
    if (blk.park) {
      if (edge < 3) return pave;
      // Gravel paths corner to corner.
      const w2 = b.maxX - b.minX - 6;
      const h2 = b.maxZ - b.minZ - 6;
      const len = Math.hypot(w2, h2);
      const u = x - b.minX - 3;
      const v = z - b.minZ - 3;
      const d1 = Math.abs(u * h2 - v * w2) / len;
      const d2 = Math.abs(u * h2 - (h2 - v) * w2) / len;
      return Math.min(d1, d2) < 1.1 ? 'dirt' : 'grass';
    }
    if (blk.district === 'palmcrest' && !blk.lake && edge >= SIDEWALK) return 'grass';
    return pave;
  }

  /** Is the point on a road surface (not sidewalk / block / beach)? */
  isOnRoad(x: number, z: number): boolean {
    const i = roadAt(this.roadsX, x);
    const j = roadAt(this.roadsZ, z);
    if (i >= 0) {
      if (z < this.bounds.minZ || z > this.bounds.maxZ) return false;
    } else if (j >= 0) {
      const last = this.roadsX[this.roadsX.length - 1];
      if (x < this.bounds.minX || x > last.c + last.width / 2) return false;
    } else return false;
    if (!this.closed.size) return true;
    // Closed stretches (parks, lake shores, pedestrian streets) aren't road.
    if (i >= 0 && j >= 0) return !this.deadJunctions.has(`${i},${j}`);
    if (i >= 0) return this.segmentOpen('x', i, segAt(this.roadsZ, z));
    return this.segmentOpen('z', j, segAt(this.roadsX, x));
  }

  districtAt(x: number, z: number): District {
    if (x >= this.beach.minX) return DISTRICTS.strip;
    let bx = 0;
    let bz = 0;
    for (let i = 0; i < BLOCKS; i++) if (x > this.roadsX[i].c) bx = i;
    for (let j = 0; j < BLOCKS; j++) if (z > this.roadsZ[j].c) bz = j;
    return DISTRICTS[this.districtFor(bx, bz)];
  }

  /** True if no wall blocks the straight line between two points at head height (2D). */
  lineOfSight(ax: number, az: number, bx: number, bz: number): boolean {
    let blocked = false;
    this.grid.forEachIn(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), (b) => {
      if (!blocked && b.kind === 'wall' && segmentVsAABB(ax, az, bx, bz, b.box) >= 0) blocked = true;
    });
    return !blocked;
  }

  /** Distance along a ray to the first building (2D), or `max` if none. */
  raycast(ox: number, oz: number, dx: number, dz: number, max: number): number {
    const ex = ox + dx * max;
    const ez = oz + dz * max;
    let best = max;
    this.grid.forEachIn(Math.min(ox, ex), Math.min(oz, ez), Math.max(ox, ex), Math.max(oz, ez), (b) => {
      if (b.kind !== 'wall') return;
      const t = segmentVsAABB(ox, oz, ex, ez, b.box);
      if (t >= 0 && t * max < best) best = t * max;
    });
    return best;
  }

  /**
   * Visit collidable solids near (x,z) that overlap the vertical span [y0,y1]
   * (e.g. a person from feet to head). Lintels and upper floors are skipped
   * when you pass underneath them.
   */
  forEachSolidNear(x: number, z: number, r: number, y0: number, y1: number, fn: (s: Solid) => void, blockDoorways = false): void {
    this.grid.forEachIn(x - r, z - r, x + r, z + r, (s) => {
      if (!s.collide || y1 <= s.minY || y0 >= s.maxY) return;
      if (s.kind === 'doorway' && !blockDoorways) return;
      fn(s);
    });
  }

  /** Building whose interior contains the point, or -1. Uses a per-block index (fast). */
  buildingAt(x: number, z: number): number {
    const list = this.blockBuildings.get(this.blockKeyAt(x, z));
    if (!list) return -1;
    for (const i of list) {
      const b = this.buildings[i].box;
      if (x > b.minX + WALL && x < b.maxX - WALL && z > b.minZ + WALL && z < b.maxZ - WALL) return i;
    }
    return -1;
  }

  /** Roof height of the building whose footprint (walls included) covers the point, or -Infinity. */
  roofAt(x: number, z: number): number {
    const list = this.blockBuildings.get(this.blockKeyAt(x, z));
    if (!list) return -Infinity;
    for (const i of list) {
      const b = this.buildings[i].box;
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) return this.buildings[i].base + this.buildings[i].height + ROOF_DECK;
    }
    return -Infinity;
  }

  /** Where someone on foot at height y stands: on a roof if they're up there, else the ground. */
  surfaceAt(x: number, z: number, y: number): number {
    const roof = this.roofAt(x, z);
    return roof > -Infinity && y >= roof - 0.6 ? roof : this.groundHeight(x, z);
  }

  private blockBuildings = new Map<number, number[]>();

  private blockKeyAt(x: number, z: number): number {
    let bx = -1;
    let bz = -1;
    for (let i = 0; i < BLOCKS; i++) if (x > this.roadsX[i].c && x < this.roadsX[i + 1].c) bx = i;
    for (let j = 0; j < BLOCKS; j++) if (z > this.roadsZ[j].c && z < this.roadsZ[j + 1].c) bz = j;
    return bx < 0 || bz < 0 ? -1 : bx * 64 + bz;
  }

  /** Clamp a position inside the world bounds. Returns the clamped value and whether it was clamped. */
  clampToBounds(x: number, z: number, r: number): { x: number; z: number; hitX: boolean; hitZ: boolean } {
    const cz = clamp(z, this.bounds.minZ + r, this.bounds.maxZ - r);
    // East: the water's edge, wherever the coast is.
    const cx = clamp(x, this.bounds.minX + r, Math.min(this.bounds.maxX, this.coastX(cz)) - r);
    return { x: cx, z: cz, hitX: cx !== x, hitZ: cz !== z };
  }

  /** Traffic light state for traffic travelling along `axis` into intersection node `id`. */
  lightState(id: number, axis: 'x' | 'z', time: number): LightState {
    return lightStateAt(time + this.lightOffset[id], axis);
  }
}

function fract(v: number): number {
  return v - Math.floor(v);
}

/** A polygon vertex pushed `d` metres outwards (away from the polygon's centre; negative = inwards). */
function outward(p: Pt, poly: Pt[], d: number): Pt {
  let cx = 0;
  let cz = 0;
  for (const q of poly) {
    cx += q.x;
    cz += q.z;
  }
  cx /= poly.length;
  cz /= poly.length;
  const dx = p.x - cx;
  const dz = p.z - cz;
  const l = Math.hypot(dx, dz) || 1;
  return { x: p.x + (dx / l) * d, z: p.z + (dz / l) * d };
}

/** Index of the road whose strip contains v, or -1. */
function roadAt(roads: Road[], v: number): number {
  for (let i = 0; i < roads.length; i++) if (Math.abs(v - roads[i].c) <= roads[i].width / 2) return i;
  return -1;
}

/** Index of the stretch between roads[k] and roads[k+1] that contains v. */
function segAt(roads: Road[], v: number): number {
  let k = 0;
  for (let i = 0; i < roads.length - 1; i++) if (v >= roads[i].c) k = i;
  return k;
}

export type LightState = 'green' | 'amber' | 'red';
export const LIGHT_CYCLE = 36;
const GREEN = 15;
const AMBER = 3;

/** Pure light timing: Z-axis traffic gets the first half of the cycle, X-axis the second. */
export function lightStateAt(t: number, axis: 'x' | 'z'): LightState {
  const p = ((t % LIGHT_CYCLE) + LIGHT_CYCLE) % LIGHT_CYCLE;
  const half = LIGHT_CYCLE / 2;
  const local = axis === 'z' ? p : (p + half) % LIGHT_CYCLE;
  if (local < GREEN) return 'green';
  if (local < GREEN + AMBER) return 'amber';
  return 'red';
}

/** The side of a lot that is closest to its block edge (i.e. faces a street). */
function streetSide(box: AABB, block: AABB): Side {
  const gaps: [number, Side][] = [
    [box.minX - block.minX, 'x-'],
    [block.maxX - box.maxX, 'x+'],
    [box.minZ - block.minZ, 'z-'],
    [block.maxZ - box.maxZ, 'z+'],
  ];
  gaps.sort((a, b) => a[0] - b[0]);
  return gaps[0][1];
}

function doorFor(box: AABB, side: Side): DoorInfo {
  const cx = (box.minX + box.maxX) / 2;
  const cz = (box.minZ + box.maxZ) / 2;
  const facing = sideFacing(side);
  switch (side) {
    case 'x-': return { side, x: box.minX, z: cz, facing };
    case 'x+': return { side, x: box.maxX, z: cz, facing };
    case 'z-': return { side, x: cx, z: box.minZ, facing };
    case 'z+': return { side, x: cx, z: box.maxZ, facing };
  }
}
