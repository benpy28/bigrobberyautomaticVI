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
import { baseGround, FENCE_HEIGHT, fencePieces, MilitaryBase, planBase } from './military';
import { Rng } from '../core/rng';
import { AABB, clamp, segmentVsAABB } from '../core/math';
import { StaticGrid } from './spatial';
import { GraphNode, WaypointGraph } from './graph';
import { defaultInterior, DoorInfo, Frame, frameFor, furnish, Interactable, InteriorKind, landmarkInterior, partitionSolids, shellSolids, Side, sideFacing, Solid, WALL } from './interiors';
import { Camera, GameLocation, placeLocations } from './locations';
import { dressRoom, type DressVariant, type Dressing } from './dressing';
import { planFloor, roomFrame, type FloorPlan } from './floorPlan';

/** Placeholder until the city plans the floor (after the interiors are settled). */
const EMPTY_PLAN: FloorPlan = { rooms: [], walls: [], doors: [], ceiling: 4.2, bed: null, bedSide: null, safe: null, home: null, staffDoor: null };

/** A building's floor-plan stream: its own, never the city's main one. */
export function planSeed(citySeed: number, building: number): number {
  return (Math.imul(citySeed | 0, 0x2545f491) ^ Math.imul(building + 7, 0x9e3779b1) ^ 0x51a7e) >>> 0;
}
import { pickStripClub, shiftClubBar, type StripClub } from './stripClub';
import { pickDens } from '../systems/contracts';
import { pickChopShops } from '../systems/chopShop';
import { pickHeists } from '../systems/heists';
import { SHORE_TO_COAST, terrainGradient, terrainHeight } from './terrain';
import { CABLE_CAR_ROAD } from './terrainConstants';
import { wetSurface, type SurfaceKind } from './surface';
import { blob, distToPoly, distToSeg, edgePieces, inPoly, inShape, pieceBox, polyBox, Pt, Shape } from './shapes';
import { buildShoreField, fitShore, inShoreField, sampleShore, shoreBand, shoreHeight, type ShoreField } from './lakeShore';
import { coastMax, coastX } from './coast';
import { ROOF_DECK } from './roofs';
import {
  BOULEVARD_WALK, BOULEVARDS, CULDESAC_BULB, CULDESAC_REACH, CULDESACS, LandmarkKind, LANDMARKS, LIGHT_CYCLE_3, lineCircle, ONE_WAY,
  RB_CROSSING, RB_ISLAND, RB_NODES, RB_OUTER, RB_RING, RB_SPEED, ringAngle, RoundaboutPlan, ROUNDABOUTS, segDist, STAGGERS,
  landmarkKey, LANDMARK_COLOR, LANDMARK_INTERIOR, landmarkLayout,
} from './roadPlan';

export type DistrictId = 'strip' | 'downtown' | 'heights' | 'harbor' | 'coral' | 'lantern' | 'canals' | 'westgate' | 'palmcrest';

/** Building silhouettes the renderer knows how to dress. */
export type BuildingStyle = 'tower' | 'victorian' | 'pagoda' | 'warehouse' | 'mural' | 'waterfront' | 'pyramid' | 'canalhouse' | 'terrace' | 'mansion' | 'clocktower'
  // Civic landmarks (roadPlan.ts LANDMARKS).
  | 'cityhall' | 'courthouse' | 'station' | 'arena' | 'mall' | 'hospital';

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
  /** The whole ground floor (inner faces of the outer walls). */
  frame: Frame;
  /**
   * The room the front door opens into (floorPlan.ts rooms[0]: the shop floor, a home's hall or living
   * room, a lobby): same axes as `frame`, origin at its own front middle. The counter, clerk, machines and
   * the old room maths run in this.
   */
  room: Frame;
  /** The ground floor's rooms, partitions and doors (floorPlan.ts). */
  plan: FloorPlan;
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
  /** A civic landmark's main building: index into City.landmarks. */
  landmark?: number;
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
  /** Half of a civic landmark's site: index into City.landmarks. */
  landmark?: number;
  /** Cut in two by a diagonal boulevard: index into City.boulevards. */
  cut?: number;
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

/**
 * What a closed stretch of road became: lawn (parks, lake shores, pocket parks where a street is
 * staggered), paving (pedestrian streets), a civic landmark's site (`civic`, built over), or a
 * cul-de-sac (`culdesac`: road part way, a turning circle, then a footpath).
 */
export type ClosedKind = 'park' | 'plaza' | 'civic' | 'culdesac' | 'base';

/** Travel direction for the lights: along Z, along X, or a diagonal boulevard. */
export type TravelAxis = 'x' | 'z' | 'd';

/** A roundabout: island, ring and the traffic nodes round it. */
export interface Roundabout extends RoundaboutPlan {
  x: number;
  z: number;
  island: number;
  ring: number;
  outer: number;
  /** Traffic nodes round the ring: k at ring angle k * 2pi / RB_NODES (even k: the arms N, E, S, W). */
  nodes: number[];
  /** The junction each arm (N, E, S, W) leads to, or -1 (no road that way). */
  arms: number[];
  /** Lane offset of each arm. */
  armLane: number[];
}

/** A diagonal boulevard through the grid. */
export interface Boulevard {
  name: string;
  width: number;
  lane: number;
  /** Traffic nodes (grid junctions) along it. */
  nodes: number[];
  pts: Pt[];
}

/** A civic landmark: its whole site (both blocks and the street between), the main building and what's in front. */
export interface Landmark {
  kind: LandmarkKind;
  name: string;
  site: AABB;
  building: number;
  /** A paved square or forecourt in front (walkable, no traffic). */
  plaza: AABB | null;
  /** A car park (the mall). */
  lot: AABB | null;
  blocks: [number, number][];
  closedKey: string;
}

/** A cul-de-sac: the stub that's still road and the turning circle at its end. */
export interface CulDeSac {
  key: string;
  axis: 'x' | 'z';
  road: number;
  seg: number;
  stub: AABB;
  bulb: { x: number; z: number; r: number };
  /** The footpath on to the far junction. */
  path: AABB;
}

/** Part of a ring: centre, radius and the ring angles where the edge starts and ends (a1 > a0). */
export interface RingArc {
  cx: number;
  cz: number;
  r: number;
  a0: number;
  a1: number;
}

/**
 * Lane geometry for a traffic edge that isn't a plain grid street: round a roundabout, onto and off
 * it, along a diagonal boulevard, or into a junction a diagonal crosses (where the box is bigger).
 */
export interface LaneSpec {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  lane: number;
  crossHalf: number;
  startHalf: number;
  roadHalf: number;
  cruise: number;
  axis: TravelAxis;
  /** Round the ring of a roundabout (null: a straight lane). */
  ring: RingArc | null;
  /** Approach to a roundabout: its index (give way to the ring), else -1. */
  rb: number;
  /** Approach: ring angle where it joins the ring. */
  mergeA: number;
  /** Exit from a roundabout: ring angle where it leaves the ring (NaN otherwise). */
  exitA: number;
}

/** A traffic signal head: on the near-right corner of one approach to a junction. */
export interface SignalHead {
  node: number;
  from: number;
  /** Pole position. */
  x: number;
  z: number;
  /** Unit direction of travel into the junction. */
  ux: number;
  uz: number;
  axis: TravelAxis;
  /** Half-width of the road being travelled (the arm reaches over it). */
  half: number;
  avenue: boolean;
}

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
/** Half widths of a superblock lake's gravel shore path and the paths in to it (as painted: 2.6 m / 2.2 m). */
export const LAKE_PATH_HALF = 1.3;
export const LAKE_SPUR_HALF = 1.1;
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
  /**
   * The straight paths in from the corners round each superblock lake's park to its shore path (the
   * pedestrian links, also painted as gravel). The park is one lawn: no block pavements or corner-to-corner
   * paths running down the bank (`lakeParkKind`).
   */
  readonly lakeSpurs: [Pt, Pt][] = [];
  /** Natural banks round the lakes and ponds (lakeShore.ts): `terrain` falls to the water over them. */
  private readonly shores: ShoreField[] = [];
  /** All collidable / renderable boxes: walls, lintels, upper-floor cores, furniture. */
  readonly solids: Solid[] = [];
  readonly grid: StaticGrid<Solid>;
  /**
   * `forEachSolidNear`'s own split of the same solids: the shells, doorways and everything outdoors on the
   * 24 m grid, the rooms' furniture and partitions on a finer one, so a car or a person on the street
   * beside a building no longer walks every piece of furniture in the 24 m cells it touches.
   */
  private readonly outerGrid: StaticGrid<Solid>;
  private readonly innerGrid: StaticGrid<Solid>;
  /** The furniture solids the lived-in dressing pass added (dressing.ts): the renderers draw them from `dressing(i)`. */
  readonly dressed = new Set<Solid>();
  /** The Strip's club, The Bare Minimum (stripClub.ts; its people: game/clubRun.ts). */
  club: StripClub | null = null;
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
  /** The dead junctions inside Fort Bayview (closedAreas gives them as 'base'). */
  private readonly baseJunctions = new Set<string>();
  /** Roundabouts (roadPlan.ts ROUNDABOUTS). */
  readonly roundabouts: Roundabout[] = [];
  /** Diagonal boulevards. */
  readonly boulevards: Boulevard[] = [];
  /** Civic landmarks (each with its main building). */
  readonly landmarks: Landmark[] = [];
  /** Cul-de-sacs. */
  readonly culdesacs: CulDeSac[] = [];
  /** One-way stretches: closed-style key -> +1 (traffic towards the higher road index) or -1. */
  readonly oneWay = new Map<string, 1 | -1>();
  /** Boulevard stretches as segments (road half-width), for the road queries. */
  private readonly blvdSegs: { ax: number; az: number; bx: number; bz: number; half: number; box: AABB }[] = [];
  /** Lane geometry of the traffic edges that aren't plain grid streets, keyed a * 65536 + b. */
  private readonly laneSpecs = new Map<number, LaneSpec>();
  /** Per traffic node: 0 no lights (roundabouts), 2 the usual two phases, 3 three (a diagonal crosses). */
  lightPhases: Uint8Array = new Uint8Array(0);
  /** Per traffic node: the roundabout whose ring it is on, or -1. */
  ringOf: Int8Array = new Int8Array(0);
  /** Ped graph: block corner `${bx},${bz},${k}` -> node. */
  private readonly pedCorner = new Map<string, number>();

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
    this.planStreets();
    this.generateBlocks(rng);
    this.planPonds();
    // Fort Bayview takes the blocks in the south-west corner: the streets between them are closed and
    // what was built there is cleared (the blocks are still generated, so the rest of the city doesn't change).
    this.base = planBase(this.blocks);
    if (this.base) {
      const F = this.base.blocks;
      for (let i = F.bx0 + 1; i <= F.bx1; i++) for (let j = F.bz0; j <= F.bz1; j++) this.closed.set(`x${i},${j}`, 'base');
      for (let j = F.bz0 + 1; j <= F.bz1; j++) for (let i = F.bx0; i <= F.bx1; i++) this.closed.set(`z${j},${i}`, 'base');
      for (let i = F.bx0 + 1; i <= F.bx1; i++)
        for (let j = F.bz0 + 1; j <= F.bz1; j++) {
          this.deadJunctions.add(`${i},${j}`);
          this.baseJunctions.add(`${i},${j}`);
        }
      const y = this.base.area;
      for (let i = this.buildings.length - 1; i >= 0; i--) {
        const b = this.buildings[i].box;
        if (b.maxX > y.minX && b.minX < y.maxX && b.maxZ > y.minZ && b.minZ < y.maxZ) this.buildings.splice(i, 1);
      }
    }
    // Landmarks, the boulevard's cut and its new frontages (their own Rng: the rest of the city is unchanged).
    this.applyPlan(new Rng((seed ^ 0x6c1d) >>> 0));
    this.buildings.forEach((b, i) => {
      // (A landmark spans two blocks and the street between: listed in every block it covers.)
      const keys = new Set<number>([this.blockKeyAt((b.box.minX + b.box.maxX) / 2, (b.box.minZ + b.box.maxZ) / 2)]);
      if (b.landmark !== undefined) {
        for (const x of [b.box.minX + 1, (b.box.minX + b.box.maxX) / 2, b.box.maxX - 1])
          for (const z of [b.box.minZ + 1, (b.box.minZ + b.box.maxZ) / 2, b.box.maxZ - 1]) keys.add(this.blockKeyAt(x, z));
      }
      for (const k of keys) {
        let list = this.blockBuildings.get(k);
        if (!list) this.blockBuildings.set(k, (list = []));
        list.push(i);
      }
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
    this.dressPlan(new Rng((seed ^ 0x2c51) >>> 0));
    this.buildTrafficGraph(rng);
    this.planTraffic();
    this.buildPedGraph();
    this.planPedGraph();
    const placed = placeLocations(this, seed);
    this.locations = placed.locations;
    this.cameras = placed.cameras;
    // Westgate's clock tower stands by the river.
    const wg = this.buildings.filter((b) => b.district === 'westgate' && b.landmark === undefined).sort((a, b) => Math.abs((a.box.minZ + a.box.maxZ) / 2 - this.riverZ()) - Math.abs((b.box.minZ + b.box.maxZ) / 2 - this.riverZ()));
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
      // The rooms (floorPlan.ts, own stream): partitions are solids that block people, rounds and sight.
      b.plan = planFloor(b.interior, b.frame.width, b.frame.depth, planSeed(seed, i), b.landmark !== undefined);
      b.room = roomFrame(b.frame, b.plan);
      this.solids.push(...shellSolids(b.box, b.door.side, b.height, b.color, i, b.base, b.groundMin, b.plan.ceiling));
      this.solids.push(...partitionSolids(b.frame, b.plan, b.base, i));
      const res = furnish(b.interior, b.room, new Rng((seed * 7919 + i * 104729) >>> 0), i, b.base, true, b.plan.staffDoor);
      this.solids.push(...res.solids);
      this.machines.push(...res.machines);
      b.clerk = res.clerk;
      b.marker = res.marker;
      b.cameraMounts = res.cameraMounts;
      if (b.landmark !== undefined) this.solids.push(...landmarkInterior(this.landmarks[b.landmark].kind, b.frame, b.base, i));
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
    this.placeClub(seed);
    this.placeLoot();
    this.dressRooms();
    this.buildWater();
    // Nothing standing in the water (lamps on a lake shore, palms on the river mouth...).
    for (let i = this.props.length - 1; i >= 0; i--) {
      const p = this.props[i];
      if ((this.waterAt(p.x, p.z) && !this.isBridge(p.x, p.z)) || p.x > this.coastX(p.z) - 3 || this.shoreDistance(p.x, p.z) < 1.5) this.props.splice(i, 1);
    }
    this.planSolids();
    if (this.base) {
      for (const f of this.base.fences.flatMap((q) => fencePieces(q))) {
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
    const inner = (q: Solid) => q.kind === 'furniture' || q.kind === 'partition';
    this.outerGrid = new StaticGrid(this.solids.filter((q) => !inner(q)), 24);
    this.innerGrid = new StaticGrid(this.solids.filter(inner), 6);
  }

  /**
   * The Strip's club (stripClub.ts): a club no activity would take (the dens, chop shops and heist
   * targets the sim will pick are worked out here the same way, from their own streams), furnished again
   * without its jukebox and arcade cabinet, the bar a metre off the wall for the bartender. Nothing else moves.
   */
  private placeClub(seed: number): void {
    const busy = new Set(pickDens(this).map((d) => d.building));
    for (const c of pickChopShops(this, busy)) busy.add(c.building);
    for (const h of pickHeists(this, new Set(busy))) busy.add(h.building);
    this.club = pickStripClub({
      seed, buildings: this.buildings, located: new Set(this.locations.map((l) => l.building)), avoid: busy,
      onOpenStreet: (b) => this.isOnRoad(b.door.x + Math.sin(b.door.facing) * 8, b.door.z + Math.cos(b.door.facing) * 8),
    });
    if (!this.club) return;
    const ci = this.club.building;
    const b = this.buildings[ci];
    // One open lounge (no back rooms): the venue stays as it was built.
    for (let k = this.solids.length - 1; k >= 0; k--) if (this.solids[k].building === ci && (this.solids[k].kind === 'furniture' || this.solids[k].kind === 'partition')) this.solids.splice(k, 1);
    for (let k = this.machines.length - 1; k >= 0; k--) if (this.machines[k].building === ci) this.machines.splice(k, 1);
    b.plan = planFloor(b.interior, b.frame.width, b.frame.depth, planSeed(seed, ci), true);
    b.room = b.frame;
    const res = furnish(b.interior, b.frame, new Rng((seed * 7919 + ci * 104729) >>> 0), ci, b.base, false);
    shiftClubBar(res.solids, b.frame, b.base);
    this.solids.push(...res.solids);
    b.marker = res.marker;
  }

  /** Dress every room (dressing.ts, its own Rng streams): the big pieces become furniture solids. */
  private dressRooms(): void {
    const existing: Solid[][] = this.buildings.map(() => []);
    for (const s of this.solids) if (s.kind === 'furniture' && s.building >= 0) existing[s.building].push(s);
    this.buildings.forEach((_b, i) => {
      const res = dressRoom(this.dressInput(i, existing[i]));
      for (const s of res.solids) {
        this.solids.push(s);
        this.dressed.add(s);
      }
    });
  }

  private dressInput(i: number, existing: Solid[]): Parameters<typeof dressRoom>[0] {
    const b = this.buildings[i];
    let variant: DressVariant | undefined;
    if (b.landmark !== undefined) variant = this.landmarks[b.landmark].kind;
    else {
      const loc = this.locations.find((l) => l.building === b);
      if (loc && (loc.kind === 'tackle' || loc.kind === 'pawn' || loc.kind === 'fishmarket')) variant = loc.kind;
      else if (this.club?.building === i) variant = 'lounge';
    }
    // Homes are dressed room by room over the whole floor; a shop's legacy pass works on its shop floor.
    const frame = b.interior === 'apartment' ? b.frame : b.room;
    return { kind: b.interior, frame, whole: b.frame, plan: b.plan, base: b.base, building: i, seed: this.seed, existing, variant };
  }

  /**
   * A room's dressing (every piece, the render-only ones too), worked out again on demand for the
   * renderers: the same pass over the same furniture as at construction, so the solids match.
   */
  dressing(i: number): Dressing {
    const b = this.buildings[i];
    const existing: Solid[] = [];
    this.grid.forEachIn(b.box.minX, b.box.minZ, b.box.maxX, b.box.maxZ, (s) => {
      if (s.building === i && s.kind === 'furniture' && !this.dressed.has(s)) existing.push(s);
    });
    return dressRoom(this.dressInput(i, existing));
  }

  private placeLoot(): void {
    const registerKinds = ['store', 'diner', 'boutique', 'gunstore', 'club', 'dealership'];
    const safeKinds = ['office', 'apartment', 'warehouse', 'police'];
    this.buildings.forEach((b, i) => {
      if (b.clerk && registerKinds.includes(b.interior)) {
        this.loot.push({ id: this.loot.length, kind: 'register', x: b.clerk.x, z: b.clerk.z, building: i, min: 60, max: 420, time: 1.6, cooldown: 0, progress: 0 });
      }
      if (safeKinds.includes(b.interior)) {
        // In the plan's place (a home's bedroom, the back office), else the back-left corner as before.
        const f = b.frame;
        const u = b.plan.safe ? b.plan.safe.u : -f.width / 2 + 0.9;
        const d = b.plan.safe ? b.plan.safe.d : f.depth - 0.9;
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
      const w = this.lakeRegion(q, inner, level);
      this.water.push(w);
      const f = this.addShore(w, inner, q.bx0 * 31 + q.bz0 * 7);
      this.lakePaths.push(this.shorePath(f, inner, inner.maxX - inner.minX > 300));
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
    const blobOuter = blob(cx, cz, rx, rz, seed, {
      wobble: big ? 0.2 : 0.14,
      points: big ? 160 : 96,
      fit,
      // A couple of deep bays (negative) and a long point (positive) make it read as a natural lake.
      bays: big
        ? [{ angle: 0.5, depth: -0.32, width: 0.22 }, { angle: 2.6, depth: -0.26, width: 0.18 }, { angle: 4.3, depth: 0.14, width: 0.35 }, { angle: 5.4, depth: -0.2, width: 0.16 }]
        : [{ angle: 1.9, depth: -0.18, width: 0.25 }],
    });
    // No quay: where the lawn stands well above the water the shore is pulled in to make room for a bank.
    const outer = fitShore(blobOuter, cx, cz, inner, (x, z) => this.baseTerrain(x, z), level);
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
    return { kind: 'lake', box: polyBox(outer), shape, level, name: q.name, moor: true, sb: true };
  }

  /**
   * Pedestrian streets: a few stretches of side street between two built-up blocks
   * in the older neighbourhoods become paved squares with trees (no traffic).
   */
  private planPlazas(rng: Rng): void {
    const blockAt = (bx: number, bz: number) => (bx >= 0 && bz >= 0 && bx < BLOCKS && bz < BLOCKS ? this.blocks[bx * BLOCKS + bz] : undefined);
    const built = (b: Block | undefined) => !!b && !b.park && !b.lake && !b.band && b.sb === undefined && b !== this.base?.block && b.landmark === undefined && b.cut === undefined;
    // (Stretches already planned as something else stay as they are: cul-de-sacs, one-way lanes, landmark sites.)
    const free = (key: string) => !this.closed.has(key) && !this.oneWay.has(key);
    const F = this.base?.blocks;
    const near = (b: Block) => !!F && b.bx >= F.bx0 - 1 && b.bx <= F.bx1 + 1 && b.bz >= F.bz0 - 1 && b.bz <= F.bz1 + 1;
    const cands: { key: string; a: Block; b: Block }[] = [];
    for (let i = 1; i < BLOCKS; i++) {
      if (this.roadsX[i].avenue || i === CABLE_CAR_ROAD) continue;
      for (let j = 0; j < BLOCKS; j++) {
        const a = blockAt(i - 1, j);
        const b = blockAt(i, j);
        if (!a || !b || !built(a) || !built(b) || near(a) || near(b)) continue;
        // The original core keeps every street.
        if (i >= CORE_X && j >= CORE_Z && j < CORE_Z + CORE) continue;
        if (!['canals', 'westgate', 'heights'].includes(a.district) || !free(`x${i},${j}`)) continue;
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
        if (!['canals', 'westgate', 'heights'].includes(a.district) || !free(`z${j},${i}`)) continue;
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
      out.push({ kind: this.baseJunctions.has(key) ? 'base' : 'park', box: { minX: X.c - X.width / 2, maxX: X.c + X.width / 2, minZ: Z.c - Z.width / 2, maxZ: Z.c + Z.width / 2 } });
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
      // (planned with its bank right after the blocks: planPonds)
      const pond = this.ponds.get(b);
      if (pond) this.water.push(pond);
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
    // Lakes and ponds have no wall: the ground falls to the water as a natural bank (lakeShore.ts).
  }

  /**
   * A lake's or pond's natural bank (lakeShore.ts): from now on `terrain` falls to the water over it.
   * Its own seed; the natural terrain (`baseTerrain`) sets the drop.
   */
  private addShore(w: WaterRegion, inner: AABB, seed: number): ShoreField {
    const f = buildShoreField(w.shape, w.level, inner, (x, z) => this.baseTerrain(x, z), seed);
    this.shores.push(f);
    return f;
  }

  /** The shore path round a superblock lake: a ring along the top of the bank (5 m out at least), inside the park. */
  private shorePath(f: ShoreField, inner: AABB, big: boolean): Pt[] {
    const r = f.rings[0];
    const outer = r.pts;
    const b = polyBox(outer);
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    const ring: Pt[] = [];
    for (let i = 0; i < outer.length; i += big ? 4 : 3) {
      const p = outer[i];
      const dx = p.x - cx;
      const dz = p.z - cz;
      const d = Math.hypot(dx, dz) || 1;
      const room = Math.min(p.x - inner.minX, inner.maxX - p.x, p.z - inner.minZ, inner.maxZ - p.z);
      const out = Math.max(5, Math.min(r.width[i] * 0.8, room - 2.5));
      const x = Math.max(inner.minX + 2, Math.min(inner.maxX - 2, p.x + (dx / d) * out));
      const z = Math.max(inner.minZ + 2, Math.min(inner.maxZ - 2, p.z + (dz / d) * out));
      ring.push({ x, z });
    }
    return ring;
  }

  /** The natural lakes' and ponds' banks (lakeShore.ts), for the renderer. */
  get shoreFields(): readonly ShoreField[] {
    return this.shores;
  }

  /** The shore field covering (x, z), or null. */
  shoreFieldAt(x: number, z: number): ShoreField | null {
    for (const f of this.shores) if (inShoreField(f, x, z)) return f;
    return null;
  }

  /**
   * Metres from (x, z) to the nearest natural lake shore (+ on land, - in the water), or Infinity
   * away from every lake.
   */
  shoreDistance(x: number, z: number): number {
    const f = this.shoreFieldAt(x, z);
    if (!f) return Infinity;
    sampleShore(f, x, z, this.shoreTmp);
    return this.shoreTmp.d;
  }

  private readonly shoreTmp = { d: 0, w: 0, k: 0, s: 0 };

  /** On a lake's or pond's bank (dry, but where the ground falls to the water)? */
  onBank(x: number, z: number): boolean {
    const f = this.shoreFieldAt(x, z);
    if (!f) return false;
    sampleShore(f, x, z, this.shoreTmp);
    return this.shoreTmp.d >= 0 && this.shoreTmp.d < this.shoreTmp.w + 0.5;
  }

  /** Does the line from a to b cross a natural lake or pond (no quay wall stops a car there any more)? */
  lakeOnLine(ax: number, az: number, bx: number, bz: number): boolean {
    for (const f of this.shores) {
      const q = f.inner;
      if (Math.max(ax, bx) < q.minX || Math.min(ax, bx) > q.maxX || Math.max(az, bz) < q.minZ || Math.min(az, bz) > q.maxZ) continue;
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
      for (let i = 0; i <= n; i++) {
        const x = ax + ((bx - ax) * i) / n;
        const z = az + ((bz - az) * i) / n;
        if (inShoreField(f, x, z) && this.shoreDistance(x, z) < 0.5) return true;
      }
    }
    return false;
  }

  private readonly ponds = new Map<Block, WaterRegion>();

  /**
   * The ponds (Founders Pond, Crest Lake), each filling a block: outlined and given their banks as soon
   * as the blocks exist, so everything placed on the ground round them later stands on the bank.
   */
  private planPonds(): void {
    for (const b of this.blocks) {
      if (!b.lake) continue;
      const fit = { minX: b.box.minX + SIDEWALK + 3, maxX: b.box.maxX - SIDEWALK - 3, minZ: b.box.minZ + SIDEWALK + 3, maxZ: b.box.maxZ - SIDEWALK - 3 };
      const inner = { minX: b.box.minX + SIDEWALK, maxX: b.box.maxX - SIDEWALK, minZ: b.box.minZ + SIDEWALK, maxZ: b.box.maxZ - SIDEWALK };
      const name = b.sb !== undefined ? 'Founders Pond' : 'Crest Lake';
      const cx = (fit.minX + fit.maxX) / 2;
      const cz = (fit.minZ + fit.maxZ) / 2;
      // Below the lowest of its lawn, so the bank falls to it all round.
      let low = this.baseTerrain(cx, cz);
      for (let a = 0; a <= 6; a++) for (let c = 0; c <= 6; c++) low = Math.min(low, this.baseTerrain(inner.minX + ((inner.maxX - inner.minX) * a) / 6, inner.minZ + ((inner.maxZ - inner.minZ) * c) / 6));
      const level = Math.min(this.baseTerrain(cx, cz) - WATER_DROP, low - 0.6);
      const shaped = blob(cx, cz, (fit.maxX - fit.minX) / 2, (fit.maxZ - fit.minZ) / 2, b.bx * 13 + b.bz, { fit, wobble: 0.18, points: 64, bays: [{ angle: 2.2, depth: -0.2, width: 0.3 }] });
      const outer = fitShore(shaped, cx, cz, inner, (x, z) => this.baseTerrain(x, z), level);
      const w: WaterRegion = { kind: 'lake', box: polyBox(outer), shape: { outer }, level, name, moor: true };
      this.ponds.set(b, w);
      this.addShore(w, inner, b.bx * 13 + b.bz + 5).lawn = true;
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
          room: frame,
          plan: EMPTY_PLAN,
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
            room: frame,
            plan: EMPTY_PLAN,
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
      // (Landmark sites are built over; cul-de-sac footpaths get their trees in dressPlan.)
      if (a.kind === 'civic' || a.kind === 'culdesac' || a.kind === 'base') continue;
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
    // (the box test first: the same answer, without a hypot per door per spot while the city is built)
    const clear = (x: number, z: number) => !doors.some((d) => Math.abs(d.x - x) < 3.5 && Math.abs(d.z - z) < 3.5 && Math.hypot(d.x - x, d.z - z) < 3.5);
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
    // (Nor inside Fort Bayview's wire: the pavement round it is.)
    const fort = this.base?.yard;
    const wet = (x: number, z: number) =>
      lakes.some((l) => x > l.minX - 0.5 && x < l.maxX + 0.5 && z > l.minZ - 0.5 && z < l.maxZ + 0.5) ||
      (!!fort && x > fort.minX - 1 && x < fort.maxX + 1 && z > fort.minZ - 1 && z < fort.maxZ + 1);
    const idx = this.pedCorner;
    const inset = PED_INSET;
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
        if (best >= 0) {
          link(n.id, best);
          const p = this.peds.nodes[best];
          this.lakeSpurs.push([{ x: n.x, z: n.z }, { x: p.x, z: p.z }]);
        }
      }
    }
  }

  // ---- The road plan: roundabouts, the boulevard, landmarks, cul-de-sacs, one-way lanes ----

  /** Close the streets the road plan closes, note the one-way lanes, lay out roundabouts, boulevards and cul-de-sacs. */
  private planStreets(): void {
    for (const lp of LANDMARKS) this.closed.set(landmarkKey(lp.blocks), 'civic');
    for (const k of STAGGERS) this.closed.set(k, 'park');
    for (const c of CULDESACS) this.closed.set(c.key, 'culdesac');
    for (const [k, d] of ONE_WAY) if (!this.closed.has(k)) this.oneWay.set(k, d);
    for (const p of ROUNDABOUTS) {
      this.roundabouts.push({ ...p, x: this.roadsX[p.i].c, z: this.roadsZ[p.j].c, island: RB_ISLAND, ring: RB_RING, outer: RB_OUTER, nodes: [], arms: [-1, -1, -1, -1], armLane: [0, 0, 0, 0] });
    }
    for (const bp of BOULEVARDS) {
      const pts = bp.junctions.map(([i, j]) => ({ x: this.roadsX[i].c, z: this.roadsZ[j].c }));
      this.boulevards.push({ name: bp.name, width: bp.width, lane: bp.lane, nodes: [], pts });
      const half = bp.width / 2;
      for (let k = 0; k + 1 < pts.length; k++) {
        const a = pts[k];
        const b = pts[k + 1];
        this.blvdSegs.push({
          ax: a.x, az: a.z, bx: b.x, bz: b.z, half,
          box: { minX: Math.min(a.x, b.x) - half, maxX: Math.max(a.x, b.x) + half, minZ: Math.min(a.z, b.z) - half, maxZ: Math.max(a.z, b.z) + half },
        });
      }
    }
    for (const c of CULDESACS) {
      const axis = c.key[0] as 'x' | 'z';
      const [road, seg] = c.key.slice(1).split(',').map(Number);
      const R = axis === 'x' ? this.roadsX[road] : this.roadsZ[road];
      const cross = axis === 'x' ? this.roadsZ : this.roadsX;
      const a = cross[seg].c + cross[seg].width / 2;
      const b = cross[seg + 1].c - cross[seg + 1].width / 2;
      const reach = (b - a) * CULDESAC_REACH;
      const end = c.open === 'start' ? a + reach : b - reach;
      const box = (lo: number, hi: number): AABB =>
        axis === 'x' ? { minX: R.c - R.width / 2, maxX: R.c + R.width / 2, minZ: lo, maxZ: hi } : { minX: lo, maxX: hi, minZ: R.c - R.width / 2, maxZ: R.c + R.width / 2 };
      this.culdesacs.push({
        key: c.key, axis, road, seg,
        stub: c.open === 'start' ? box(a - 0.5, end) : box(end, b + 0.5),
        bulb: axis === 'x' ? { x: R.c, z: end, r: CULDESAC_BULB } : { x: end, z: R.c, r: CULDESAC_BULB },
        path: c.open === 'start' ? box(end, b) : box(a, end),
      });
    }
  }

  /** Distance from a box to the nearest boulevard centre line. */
  private boulevardDistToBox(b: AABB): number {
    let best = Infinity;
    for (const s of this.blvdSegs) {
      const n = 60;
      for (let k = 0; k <= n; k++) {
        const x = s.ax + ((s.bx - s.ax) * k) / n;
        const z = s.az + ((s.bz - s.az) * k) / n;
        const dx = Math.max(b.minX - x, 0, x - b.maxX);
        const dz = Math.max(b.minZ - z, 0, z - b.maxZ);
        best = Math.min(best, Math.hypot(dx, dz));
      }
    }
    return best;
  }

  /** Distance from a point to the nearest boulevard centre line (Infinity if none near). */
  boulevardDist(x: number, z: number): number {
    let best = Infinity;
    for (const s of this.blvdSegs) {
      if (x < s.box.minX - 30 || x > s.box.maxX + 30 || z < s.box.minZ - 30 || z > s.box.maxZ + 30) continue;
      best = Math.min(best, segDist(x, z, s.ax, s.az, s.bx, s.bz));
    }
    return best;
  }

  /**
   * Build the plan into the blocks: clear the boulevard's corridor and give it new frontages, then
   * put up the landmarks (each one building over both its blocks and the street between).
   */
  private applyPlan(rng: Rng): void {
    const blockAt = (bx: number, bz: number) => this.blocks[bx * BLOCKS + bz];
    const removeIn = (test: (b: AABB) => boolean) => {
      for (let i = this.buildings.length - 1; i >= 0; i--) if (test(this.buildings[i].box)) this.buildings.splice(i, 1);
    };
    const make = (box: AABB, side: Side, height: number, color: number, district: DistrictId, style: BuildingStyle, interior: InteriorKind, neon: number | null): Building => {
      const door = doorFor(box, side);
      return {
        box, height, color, neon, district, roof: 0, door, frame: frameFor(box, side), room: frameFor(box, side), plan: EMPTY_PLAN, interior, clerk: null,
        marker: { x: door.x, z: door.z }, cameraMounts: [], pick: rng.next(), base: 0, groundMin: 0, style,
      };
    };
    // Boulevards: clear the road and its pavements, then line it with new buildings facing it.
    BOULEVARDS.forEach((bp, bi) => {
      const bv = this.boulevards[bi];
      const half = bv.width / 2 + BOULEVARD_WALK;
      removeIn((b) => this.boulevardDistToBox(b) < half + 0.3);
      for (let k = 0; k + 1 < bv.pts.length; k++) {
        const [i, j] = bp.junctions[k];
        const blk = blockAt(i, j);
        blk.cut = bi;
        if (blk.park || blk.lake) continue;
        const d = DISTRICTS[blk.district];
        const inner = { minX: blk.box.minX + SIDEWALK, maxX: blk.box.maxX - SIDEWALK, minZ: blk.box.minZ + SIDEWALK, maxZ: blk.box.maxZ - SIDEWALK };
        const mine = this.buildings.filter((q) => q.box.maxX > blk.box.minX && q.box.minX < blk.box.maxX && q.box.maxZ > blk.box.minZ && q.box.minZ < blk.box.maxZ).map((q) => q.box);
        // New frontages along the cut: try every spot on a 1 m grid, nearest the boulevard first,
        // biggest first; each keeps clear of the corridor and of the others.
        const cands: { box: AABB; d: number; area: number }[] = [];
        for (const [w, h] of [[14, 12], [12, 14], [11, 10], [10, 11], [8, 9], [9, 8], [7, 8]]) {
          for (let x = inner.minX; x + w <= inner.maxX + 1e-6; x += 1) {
            for (let z = inner.minZ; z + h <= inner.maxZ + 1e-6; z += 1) {
              const box = { minX: x, maxX: x + w, minZ: z, maxZ: z + h };
              const d = this.boulevardDistToBox(box);
              if (d < half + 0.4 || d > half + 40) continue;
              cands.push({ box, d, area: w * h });
            }
          }
        }
        cands.sort((p, q) => p.d - q.d || q.area - p.area);
        for (const cnd of cands) {
          const box = cnd.box;
          if (mine.some((q) => q.maxX > box.minX - 0.5 && q.minX < box.maxX + 0.5 && q.maxZ > box.minZ - 0.5 && q.minZ < box.maxZ + 0.5)) continue;
          // The door on the face nearest the boulevard.
          const cx = (box.minX + box.maxX) / 2;
          const cz = (box.minZ + box.maxZ) / 2;
          const faces: [Side, number, number][] = [['x-', box.minX, cz], ['x+', box.maxX, cz], ['z-', cx, box.minZ], ['z+', cx, box.maxZ]];
          let doorSide: Side = 'x-';
          let best = Infinity;
          for (const [s, fx, fz] of faces) {
            const dd = this.boulevardDist(fx, fz);
            if (dd < best) (best = dd), (doorSide = s);
          }
          const pick = rng.next();
          const nb = make(box, doorSide, Math.round(rng.range(d.minHeight + 2, d.maxHeight + 4)), rng.pick(d.palette), blk.district, d.style, defaultInterior(blk.district, pick), rng.chance(0.3) ? rng.pick(d.neon) : null);
          nb.pick = pick;
          this.buildings.push(nb);
          mine.push(box);
        }
      }
    });
    // Nothing stands in a roundabout or a cul-de-sac's turning circle.
    for (const r of this.roundabouts) removeIn((b) => boxCircle(b, r.x, r.z, r.outer + SIDEWALK));
    for (const c of this.culdesacs) removeIn((b) => boxCircle(b, c.bulb.x, c.bulb.z, c.bulb.r + 1));
    // Landmarks (last: nothing is removed after, so their building indices hold).
    const sites = LANDMARKS.map((lp) => {
      const [A, B] = lp.blocks.map(([bx, bz]) => blockAt(bx, bz));
      const site: AABB = {
        minX: Math.min(A.box.minX, B.box.minX), maxX: Math.max(A.box.maxX, B.box.maxX),
        minZ: Math.min(A.box.minZ, B.box.minZ), maxZ: Math.max(A.box.maxZ, B.box.maxZ),
      };
      removeIn((b) => b.maxX > site.minX && b.minX < site.maxX && b.maxZ > site.minZ && b.minZ < site.maxZ);
      return site;
    });
    LANDMARKS.forEach((lp, li) => {
      const [A, B] = lp.blocks.map(([bx, bz]) => blockAt(bx, bz));
      A.landmark = B.landmark = li;
      const site = sites[li];
      const inner = { minX: site.minX + SIDEWALK, maxX: site.maxX - SIDEWALK, minZ: site.minZ + SIDEWALK, maxZ: site.maxZ - SIDEWALK };
      const lay = landmarkLayout(lp.kind, inner);
      const nb = make(lay.box, lay.side, lay.height, LANDMARK_COLOR[lp.kind], A.district, lp.kind, LANDMARK_INTERIOR[lp.kind], null);
      nb.landmark = li;
      this.landmarks.push({ kind: lp.kind, name: lp.name, site, building: this.buildings.length, plaza: lay.plaza, lot: lay.lot, blocks: lp.blocks.map(([x, z]) => [x, z]), closedKey: landmarkKey(lp.blocks) });
      this.buildings.push(nb);
    });
    this.buildPlanMask();
  }

  /**
   * Street dressing for the plan: clear props off the new roads, plant the roundabout islands, line
   * the boulevard with trees and lamps, bollards across the end of each cul-de-sac, benches and lamps
   * on the landmark squares, lamps round the car park.
   */
  private dressPlan(rng: Rng): void {
    const inBuilding = (x: number, z: number) =>
      this.landmarks.some((l) => {
        const b = this.buildings[l.building].box;
        return x > b.minX - 0.5 && x < b.maxX + 0.5 && z > b.minZ - 0.5 && z < b.maxZ + 0.5;
      });
    for (let i = this.props.length - 1; i >= 0; i--) {
      const p = this.props[i];
      const off =
        this.roundabouts.some((r) => Math.hypot(p.x - r.x, p.z - r.z) < r.outer + 1.5) ||
        this.boulevardDist(p.x, p.z) < (this.blvdSegs[0]?.half ?? 0) + 1.2 ||
        this.culdesacs.some((c) => Math.hypot(p.x - c.bulb.x, p.z - c.bulb.z) < c.bulb.r + 1.2) ||
        inBuilding(p.x, p.z) ||
        this.landmarks.some((l) => l.lot && p.x > l.lot.minX && p.x < l.lot.maxX && p.z > l.lot.minZ && p.z < l.lot.maxZ);
      if (off) this.props.splice(i, 1);
    }
    // Roundabout islands: a ring of trees round the monument (a fountain stands alone in flowers).
    for (const r of this.roundabouts) {
      if (r.monument === 'fountain') continue;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.3;
        this.props.push({ kind: 'palm', x: r.x + Math.sin(a) * (r.island - 2), z: r.z + Math.cos(a) * (r.island - 2), rot: rng.range(0, 6.28) });
      }
    }
    // The boulevard: trees along both pavements, lamps between them.
    for (const bv of this.boulevards) {
      for (let k = 0; k + 1 < bv.pts.length; k++) {
        const a = bv.pts[k];
        const b = bv.pts[k + 1];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const dx = (b.x - a.x) / len;
        const dz = (b.z - a.z) / len;
        for (const side of [1, -1]) {
          const nx = dz * side;
          const nz = -dx * side;
          for (let s = 26; s < len - 26; s += 12) {
            const x = a.x + dx * s + nx * (bv.width / 2 + 2);
            const z = a.z + dz * s + nz * (bv.width / 2 + 2);
            if (this.isOnRoad(x, z) || this.buildingAt(x, z) >= 0) continue;
            const lamp = Math.round(s / 12) % 2 === 0;
            this.props.push(lamp ? { kind: 'lamp', x, z, rot: Math.atan2(-nx, -nz) } : { kind: 'palm', x, z, rot: rng.range(0, 6.28) });
          }
        }
      }
    }
    // Cul-de-sacs: bollard planters across the footpath at the end of the turning circle, trees along it.
    for (const c of this.culdesacs) {
      const R = c.axis === 'x' ? this.roadsX[c.road] : this.roadsZ[c.road];
      const toPath = c.axis === 'x' ? Math.sign((c.path.minZ + c.path.maxZ) / 2 - c.bulb.z) : Math.sign((c.path.minX + c.path.maxX) / 2 - c.bulb.x);
      const at = (along: number, across: number) => (c.axis === 'x' ? { x: R.c + across, z: along } : { x: along, z: R.c + across });
      const end = (c.axis === 'x' ? c.bulb.z : c.bulb.x) + toPath * (c.bulb.r + 0.6);
      for (const across of [-4.5, -1.5, 1.5, 4.5]) this.props.push({ kind: 'planter', ...at(end, across), rot: 0 });
      const lo = c.axis === 'x' ? c.path.minZ : c.path.minX;
      const hi = c.axis === 'x' ? c.path.maxZ : c.path.maxX;
      for (let t = lo + 6; t < hi - 4; t += 10) {
        if (Math.abs(t - end) < 4) continue;
        for (const across of [-3.6, 3.6]) this.props.push({ kind: 'palm', ...at(t, across), rot: rng.range(0, 6.28) });
      }
    }
    // Landmark squares and forecourts: benches, lamps, trees; lamps round the car park.
    for (const l of this.landmarks) {
      const p = l.plaza;
      if (p) {
        const w = p.maxX - p.minX;
        const h = p.maxZ - p.minZ;
        const alongX = w >= h;
        const n = Math.max(2, Math.floor((alongX ? w : h) / 16));
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          const cx = alongX ? p.minX + w * t : (p.minX + p.maxX) / 2;
          const cz = alongX ? (p.minZ + p.maxZ) / 2 : p.minZ + h * t;
          if (l.kind === 'station' || l.kind === 'hospital') {
            // A forecourt: lamps only (the taxis and ambulances pull in here).
            this.props.push({ kind: 'lamp', x: alongX ? cx : p.minX + 1.2, z: alongX ? p.minZ + 1.2 : cz, rot: alongX ? Math.PI : -Math.PI / 2 });
            continue;
          }
          this.props.push({ kind: k % 2 ? 'bench' : 'palm', x: cx, z: cz, rot: alongX ? 0 : Math.PI / 2 });
          this.props.push({ kind: 'lamp', x: alongX ? cx : p.minX + 1.2, z: alongX ? p.minZ + 1.2 : cz, rot: alongX ? Math.PI : -Math.PI / 2 });
        }
      }
      const lot = l.lot;
      if (lot) {
        for (let x = lot.minX + 6; x < lot.maxX - 3; x += 18) for (let z = lot.minZ + 8; z < lot.maxZ - 3; z += 16) this.props.push({ kind: 'lamp', x, z, rot: 0 });
      }
    }
  }

  /**
   * Traffic for the plan: one-way lanes lose their reverse link; each roundabout replaces its junction
   * with a one-way ring (approaches give way); the boulevard links its junctions diagonally and they
   * get three-phase lights and a bigger box.
   */
  private planTraffic(): void {
    const g = this.traffic;
    for (const [key, dir] of this.oneWay) {
      const [r, sg] = key.slice(1).split(',').map(Number);
      const a = key[0] === 'x' ? this.nodeAt[r][sg] : this.nodeAt[sg][r];
      const b = key[0] === 'x' ? this.nodeAt[r][sg + 1] : this.nodeAt[sg + 1][r];
      if (dir > 0) g.removeEdge(b, a, true);
      else g.removeEdge(a, b, true);
    }
    const ringNodes: [number, number][] = [];
    const dead: number[] = [];
    this.roundabouts.forEach((rb, ri) => {
      const J = this.nodeAt[rb.i][rb.j];
      dead.push(J);
      const armNodes = [this.nodeAt[rb.i][rb.j + 1], this.nodeAt[rb.i + 1]?.[rb.j], this.nodeAt[rb.i][rb.j - 1], this.nodeAt[rb.i - 1]?.[rb.j]];
      const armRoad = [this.roadsX[rb.i], this.roadsZ[rb.j], this.roadsX[rb.i], this.roadsZ[rb.j]];
      const step = (Math.PI * 2) / RB_NODES;
      for (let k = 0; k < RB_NODES; k++) {
        const id = g.addNode(rb.x + Math.sin(k * step) * rb.ring, rb.z + Math.cos(k * step) * rb.ring, rb.i, rb.j);
        rb.nodes.push(id);
        ringNodes.push([id, ri]);
      }
      for (let k = 0; k < RB_NODES; k++) g.addEdge(rb.nodes[k], rb.nodes[(k + 1) % RB_NODES], false);
      for (let m = 0; m < 4; m++) {
        const G = armNodes[m];
        if (G === undefined || !g.hasEdge(J, G)) continue;
        g.removeEdge(J, G);
        g.addEdge(G, rb.nodes[(m * RB_NODES) / 4]);
        rb.arms[m] = G;
        rb.armLane[m] = armRoad[m].lane;
      }
      const R = rb.ring;
      for (let k = 0; k < RB_NODES; k++) {
        const na = g.nodes[rb.nodes[k]];
        const nb = g.nodes[rb.nodes[(k + 1) % RB_NODES]];
        this.setSpec(rb.nodes[k], rb.nodes[(k + 1) % RB_NODES], {
          x0: na.x, z0: na.z, x1: nb.x, z1: nb.z, lane: 0, crossHalf: 0.5, startHalf: 0, roadHalf: (rb.outer - rb.island) / 2, cruise: RB_SPEED, axis: 'x',
          ring: { cx: rb.x, cz: rb.z, r: R, a0: k * step, a1: (k + 1) * step }, rb: -1, mergeA: 0, exitA: NaN,
        });
      }
      for (let m = 0; m < 4; m++) {
        const G = rb.arms[m];
        if (G < 0) continue;
        const P = rb.nodes[(m * RB_NODES) / 4];
        const gn = g.nodes[G];
        const L = rb.armLane[m];
        const road = armRoad[m];
        const dl = Math.hypot(rb.x - gn.x, rb.z - gn.z);
        const ux = (rb.x - gn.x) / dl;
        const uz = (rb.z - gn.z) / dl;
        const axis: TravelAxis = m % 2 === 0 ? 'z' : 'x';
        const start = axis === 'z' ? this.roadsZ[gn.gz] : this.roadsX[gn.gx];
        const cruise = road.avenue ? 16 : 12;
        // In: the lane line (right of heading u is (-uz, ux)) up to where it meets the ring.
        const ox = gn.x - uz * L;
        const oz = gn.z + ux * L;
        const tM = lineCircle(ox, oz, ux, uz, rb.x, rb.z, R);
        const tG = lineCircle(ox, oz, ux, uz, rb.x, rb.z, rb.outer + 0.5);
        const mx = ox + ux * tM;
        const mz = oz + uz * tM;
        this.setSpec(G, P, {
          x0: ox, z0: oz, x1: mx, z1: mz, lane: L, crossHalf: tM - tG - 2, startHalf: start.width / 2, roadHalf: road.width / 2, cruise, axis,
          ring: null, rb: ri, mergeA: ringAngle(rb.x, rb.z, mx, mz), exitA: NaN,
        });
        // Out: heading -u; its lane line from where it leaves the ring.
        const vx = -ux;
        const vz = -uz;
        const sX = Math.sqrt(R * R - L * L);
        const xx = rb.x - vz * L + vx * sX;
        const xz = rb.z + vx * L + vz * sX;
        this.setSpec(P, G, {
          x0: xx, z0: xz, x1: gn.x - vz * L, z1: gn.z + vx * L, lane: L, crossHalf: start.width / 2, startHalf: rb.outer - sX, roadHalf: road.width / 2, cruise, axis,
          ring: null, rb: -1, mergeA: 0, exitA: ringAngle(rb.x, rb.z, xx, xz),
        });
      }
    });
    // Boulevards: diagonal links between their junctions.
    const diag: number[] = [];
    BOULEVARDS.forEach((bp, bi) => {
      const bv = this.boulevards[bi];
      bv.nodes = bp.junctions.map(([i, j]) => this.nodeAt[i][j]);
      for (let k = 0; k + 1 < bv.nodes.length; k++) g.addEdge(bv.nodes[k], bv.nodes[k + 1]);
      diag.push(...bv.nodes);
    });
    this.lightPhases = new Uint8Array(g.nodes.length).fill(2);
    this.ringOf = new Int8Array(g.nodes.length).fill(-1);
    for (const [id, ri] of ringNodes) {
      this.lightPhases[id] = 0;
      this.ringOf[id] = ri;
    }
    for (const J of dead) this.lightPhases[J] = 0;
    for (const n of diag) this.lightPhases[n] = 3;
    // Every edge into or out of a junction the boulevard crosses: its box reaches further.
    for (const n of diag) {
      for (const m of [...g.neighbours(n)]) {
        this.setSpec(n, m, this.straightSpec(n, m));
        this.setSpec(m, n, this.straightSpec(m, n));
      }
    }
  }

  private setSpec(a: number, b: number, s: LaneSpec): void {
    this.laneSpecs.set(a * 65536 + b, s);
  }

  /** Lane geometry of a traffic edge that isn't a plain grid street (null: work it out from the grid). */
  laneSpec(a: number, b: number): LaneSpec | null {
    return this.laneSpecs.get(a * 65536 + b) ?? null;
  }

  /** Lights at this traffic node? (Roundabouts have none.) */
  hasLights(id: number): boolean {
    return (this.lightPhases[id] ?? 2) > 0;
  }

  /** The boulevard a diagonal edge a-b belongs to, or null. */
  private boulevardOf(a: number, b: number): Boulevard | null {
    for (const bv of this.boulevards) {
      const ia = bv.nodes.indexOf(a);
      const ib = bv.nodes.indexOf(b);
      if (ia >= 0 && ib >= 0 && Math.abs(ia - ib) === 1) return bv;
    }
    return null;
  }

  /**
   * A straight edge at a junction the boulevard runs through: the lane line, and how far the box
   * reaches along it at each end (until it's clear of every other road there, and past the crossing).
   */
  private straightSpec(a: number, b: number): LaneSpec {
    const na = this.traffic.nodes[a];
    const nb = this.traffic.nodes[b];
    const len = Math.hypot(nb.x - na.x, nb.z - na.z) || 1;
    const dx = (nb.x - na.x) / len;
    const dz = (nb.z - na.z) / len;
    const bv = this.boulevardOf(a, b);
    const axis: TravelAxis = bv ? 'd' : Math.abs(dx) > Math.abs(dz) ? 'x' : 'z';
    const road = bv ? { width: bv.width, lane: bv.lane, avenue: true } : axis === 'z' ? this.roadsX[na.gx] : this.roadsZ[na.gz];
    const lane = road.lane;
    const rx = -dz;
    const rz = dx;
    const x0 = na.x + rx * lane;
    const z0 = na.z + rz * lane;
    const x1 = nb.x + rx * lane;
    const z1 = nb.z + rz * lane;
    const gridReach = (n: GraphNode, alongZ: boolean) => (alongZ ? this.roadsZ[n.gz].width : this.roadsX[n.gx].width) / 2;
    const reach = (n: number, ox: number, oz: number, ex: number, ez: number, alongZ: boolean): number => {
      if (this.lightPhases[n] !== 3) return axis === 'd' ? 0 : gridReach(this.traffic.nodes[n], alongZ);
      return this.boxReach(n, ox, oz, ex, ez, axis, bv);
    };
    const crossHalf = reach(b, x1, z1, -dx, -dz, axis === 'z');
    const startHalf = reach(a, x0, z0, dx, dz, axis === 'z');
    return {
      x0, z0, x1, z1, lane, crossHalf, startHalf, roadHalf: road.width / 2, cruise: road.avenue ? 16 : 12, axis,
      ring: null, rb: -1, mergeA: 0, exitA: NaN,
    };
  }

  /**
   * How far from junction n a lane line (through o, running away from n along e) is still in the box:
   * inside another road that meets there, or short of the pedestrian crossing on its arm.
   */
  private boxReach(n: number, ox: number, oz: number, ex: number, ez: number, axis: TravelAxis, own: Boulevard | null): number {
    const nd = this.traffic.nodes[n];
    const X = this.roadsX[nd.gx];
    const Z = this.roadsZ[nd.gz];
    const arms: { ax: number; az: number; bx: number; bz: number; half: number }[] = [];
    for (const bv of this.boulevards) {
      const k = bv.nodes.indexOf(n);
      if (k < 0) continue;
      for (const o of [k - 1, k + 1]) {
        if (o < 0 || o >= bv.nodes.length) continue;
        const q = this.traffic.nodes[bv.nodes[o]];
        // (Not the edge's own stretch of boulevard.)
        if (own === bv && Math.abs((q.x - nd.x) * ex + (q.z - nd.z) * ez) > 1 && (q.x - nd.x) * ex + (q.z - nd.z) * ez > 0) continue;
        arms.push({ ax: nd.x, az: nd.z, bx: q.x, bz: q.z, half: bv.width / 2 });
      }
    }
    // Start from where the line is level with the junction centre.
    const t0 = (nd.x - ox) * ex + (nd.z - oz) * ez;
    let t = Math.max(0, t0);
    for (; t < 60; t += 0.25) {
      const x = ox + ex * t;
      const z = oz + ez * t;
      const inX = axis !== 'z' && Math.abs(x - X.c) < X.width / 2 + 0.5;
      const inZ = axis !== 'x' && Math.abs(z - Z.c) < Z.width / 2 + 0.5;
      let inD = false;
      for (const s of arms) if (segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.half + 0.5) inD = true;
      if (!inX && !inZ && !inD) break;
    }
    const along = t - t0;
    // The crossing on this arm.
    const cross = this.junctionCrossing(n, ex, ez, axis);
    return Math.max(along, cross - 2.5);
  }

  /**
   * Distance from junction n to the pedestrian crossing on the arm leaving it along (ex, ez): set back
   * past the boulevard's mouth (the corner it cuts) and round a roundabout's ring. 0 = the usual place.
   */
  junctionCrossing(n: number, ex: number, ez: number, axis: TravelAxis): number {
    const plan = this.crossingPlan(n);
    if (!plan) return 0;
    if (axis === 'd') return plan.diag;
    if (Math.abs(ex) > Math.abs(ez)) return ex > 0 ? plan.e : plan.w;
    return ez > 0 ? plan.n : plan.s;
  }

  private crossingPlans = new Map<number, ReturnType<City['makeCrossingPlan']>>();

  private crossingPlan(n: number): ReturnType<City['makeCrossingPlan']> {
    if (!this.crossingPlans.has(n)) this.crossingPlans.set(n, this.makeCrossingPlan(n));
    return this.crossingPlans.get(n)!;
  }

  /**
   * Where the pedestrian crossings go round junction n (a boulevard junction or a roundabout): distance
   * from the centre along each grid arm (n, e, s, w) and, for the cut corners, the two points either
   * side of the boulevard's mouth (on the block's two edges) and the crossing over the boulevard.
   */
  private makeCrossingPlan(n: number): {
    n: number; e: number; s: number; w: number; diag: number;
    cuts: { q: 'ne' | 'sw'; a: Pt; b: Pt }[];
  } | null {
    const nd = this.traffic.nodes[n];
    const rb = this.roundabouts.find((r) => this.nodeAt[r.i][r.j] === n);
    const onBlvd = this.boulevards.some((bv) => bv.nodes.includes(n));
    if (!rb && !onBlvd) return null;
    const X = this.roadsX[nd.gx];
    const Z = this.roadsZ[nd.gz];
    const out = { n: Z.width / 2 + PED_INSET, s: Z.width / 2 + PED_INSET, e: X.width / 2 + PED_INSET, w: X.width / 2 + PED_INSET, diag: 0, cuts: [] as { q: 'ne' | 'sw'; a: Pt; b: Pt }[] };
    if (rb) {
      for (const k of ['n', 's', 'e', 'w'] as const) out[k] = RB_CROSSING;
      return out;
    }
    for (const bv of this.boulevards) {
      const k = bv.nodes.indexOf(n);
      if (k < 0) continue;
      const half = bv.width / 2 + PED_INSET;
      for (const o of [k + 1, k - 1]) {
        if (o < 0 || o >= bv.nodes.length) continue;
        const q = this.traffic.nodes[bv.nodes[o]];
        const sx = Math.sign(q.x - nd.x);
        const sz = Math.sign(q.z - nd.z);
        const dist = (x: number, z: number) => segDist(x, z, nd.x, nd.z, q.x, q.z);
        // Along the vertical edge (x fixed at the block's inset line) and the horizontal one.
        const xv = nd.x + sx * (X.width / 2 + PED_INSET);
        const zh = nd.z + sz * (Z.width / 2 + PED_INSET);
        let dv = Z.width / 2 + PED_INSET;
        while (dist(xv, nd.z + sz * dv) < half && dv < 60) dv += 0.25;
        let dh = X.width / 2 + PED_INSET;
        while (dist(nd.x + sx * dh, zh) < half && dh < 60) dh += 0.25;
        const a = { x: xv, z: nd.z + sz * dv };
        const b = { x: nd.x + sx * dh, z: zh };
        out.cuts.push({ q: sz > 0 ? 'ne' : 'sw', a, b });
        if (sz > 0) out.n = Math.max(out.n, dv);
        else out.s = Math.max(out.s, dv);
        if (sx > 0) out.e = Math.max(out.e, dh);
        else out.w = Math.max(out.w, dh);
        // The crossing over the boulevard: the midpoint of a-b, measured along it.
        const len = Math.hypot(q.x - nd.x, q.z - nd.z);
        out.diag = Math.max(out.diag, (((a.x + b.x) / 2 - nd.x) * (q.x - nd.x) + ((a.z + b.z) / 2 - nd.z) * (q.z - nd.z)) / len);
      }
    }
    return out;
  }

  /**
   * Pedestrians round the plan's junctions: crossings set back round each roundabout, and where the
   * boulevard cuts a block's corner, the corner gives way to a node either side of its mouth with a
   * crossing over it (the crossings over the side streets move out to line up).
   */
  private planPedGraph(): void {
    const g = this.peds;
    const corner = (bx: number, bz: number, k: number) => this.pedCorner.get(`${bx},${bz},${k}`) ?? -1;
    const link = (a: number, b: number) => {
      if (a >= 0 && b >= 0 && a !== b) g.addEdge(a, b);
    };
    const junctions = new Set<number>();
    for (const r of this.roundabouts) junctions.add(this.nodeAt[r.i][r.j]);
    for (const bv of this.boulevards) for (const n of bv.nodes) junctions.add(n);
    for (const n of junctions) {
      const plan = this.crossingPlan(n)!;
      const nd = this.traffic.nodes[n];
      const i = nd.gx;
      const j = nd.gz;
      const X = this.roadsX[i];
      const Z = this.roadsZ[j];
      const cut = new Set<'ne' | 'nw' | 'sw' | 'se'>(plan.cuts.map((c) => c.q));
      // Quadrants: block, its corner at the junction, and the far corners along its vertical / horizontal edges.
      const quads = {
        ne: { bx: i, bz: j, k: 0, kv: 3, kh: 1, sx: 1, sz: 1 },
        nw: { bx: i - 1, bz: j, k: 1, kv: 2, kh: 0, sx: -1, sz: 1 },
        sw: { bx: i - 1, bz: j - 1, k: 2, kv: 1, kh: 3, sx: -1, sz: -1 },
        se: { bx: i, bz: j - 1, k: 3, kv: 0, kh: 2, sx: 1, sz: -1 },
      } as const;
      const def = { n: Z.width / 2 + PED_INSET, s: Z.width / 2 + PED_INSET, e: X.width / 2 + PED_INSET, w: X.width / 2 + PED_INSET };
      // Arm -> its two quadrants (the vertical arms n/s cross on vertical edges, e/w on horizontal ones).
      const arms = [
        { arm: 'n' as const, qs: ['nw', 'ne'] as const, vertical: true },
        { arm: 's' as const, qs: ['sw', 'se'] as const, vertical: true },
        { arm: 'e' as const, qs: ['ne', 'se'] as const, vertical: false },
        { arm: 'w' as const, qs: ['nw', 'sw'] as const, vertical: false },
      ];
      const cutNodes = new Map<string, { v: number; h: number }>();
      for (const q of cut) {
        const Q = quads[q];
        const c = corner(Q.bx, Q.bz, Q.k);
        if (c >= 0) for (const m of [...g.neighbours(c)]) g.removeEdge(c, m);
        cutNodes.set(q, { v: -1, h: -1 });
      }
      for (const { arm, qs, vertical } of arms) {
        const D = plan[arm];
        if (D <= def[arm] + 0.01 && !qs.some((q) => cut.has(q))) continue;
        const ids: number[] = [];
        for (const q of qs) {
          const Q = quads[q];
          const c = corner(Q.bx, Q.bz, Q.k);
          const far = corner(Q.bx, Q.bz, vertical ? Q.kv : Q.kh);
          const x = vertical ? nd.x + Q.sx * (X.width / 2 + PED_INSET) : nd.x + Q.sx * D;
          const z = vertical ? nd.z + Q.sz * D : nd.z + Q.sz * (Z.width / 2 + PED_INSET);
          if (this.waterAt(x, z) && !this.isBridge(x, z)) {
            ids.push(-1);
            continue;
          }
          const gx = Q.bx * 2 + (Q.sx < 0 ? 1 : 0);
          const gz = Q.bz * 2 + (Q.sz < 0 ? 1 : 0);
          const id = g.addNode(x, z, gx, gz);
          ids.push(id);
          if (!cut.has(q)) link(c, id);
          else {
            const cn = cutNodes.get(q)!;
            if (vertical) cn.v = id;
            else cn.h = id;
          }
          link(id, far);
        }
        // The old crossing at the corners goes; the new one is straight across, further out.
        const [q1, q2] = qs;
        g.removeEdge(corner(quads[q1].bx, quads[q1].bz, quads[q1].k), corner(quads[q2].bx, quads[q2].bz, quads[q2].k));
        link(ids[0], ids[1]);
      }
      // Over the boulevard's mouth.
      for (const cn of cutNodes.values()) link(cn.v, cn.h);
    }
  }

  /** A pedestrian crossing over a boulevard (rather than a grid street)? */
  crossesBoulevard(ax: number, az: number, bx: number, bz: number): boolean {
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    return this.boulevardDist(mx, mz) < (this.blvdSegs[0]?.half ?? 0) && roadAt(this.roadsX, mx) < 0 && roadAt(this.roadsZ, mz) < 0;
  }

  /** Solids for the plan: the monuments on the roundabout islands. */
  private planSolids(): void {
    for (const r of this.roundabouts) {
      const g = this.terrain(r.x, r.z);
      const s = r.monument === 'fountain' ? 3.4 : r.monument === 'statue' ? 1.6 : 1.3;
      const h = r.monument === 'fountain' ? 0.8 : r.monument === 'statue' ? 2.6 : 3;
      this.solids.push({ box: { minX: r.x - s, maxX: r.x + s, minZ: r.z - s, maxZ: r.z + s }, minY: g - 1, maxY: g + h, kind: 'wall', building: -1, color: 0xcfc6b4, glow: 0, collide: true });
    }
  }

  /** Signal heads for every approach to every junction with lights (renderer and knock-down poles share these). */
  signals(): SignalHead[] {
    if (this.signalCache) return this.signalCache;
    const out: SignalHead[] = [];
    const g = this.traffic;
    // Every approach: traffic coming from m into n (one-way lanes have it one way only).
    const into: number[][] = g.nodes.map(() => []);
    for (const n of g.nodes) for (const m of g.neighbours(n.id)) into[m].push(n.id);
    for (const n of g.nodes) {
      if (!this.hasLights(n.id)) continue;
      for (const m of into[n.id]) {
        const nm = g.nodes[m];
        const dx = n.x - nm.x;
        const dz = n.z - nm.z;
        const len = Math.hypot(dx, dz);
        const ux = dx / len;
        const uz = dz / len;
        const spec = this.laneSpec(m, n.id);
        const diag = spec?.axis === 'd';
        const axis: TravelAxis = diag ? 'd' : Math.abs(ux) > Math.abs(uz) ? 'x' : 'z';
        const travel = diag ? { width: spec!.roadHalf * 2, avenue: true } : axis === 'z' ? this.roadsX[n.gx] : this.roadsZ[n.gz];
        const reach = spec ? spec.crossHalf : (axis === 'z' ? this.roadsZ[n.gz] : this.roadsX[n.gx]).width / 2;
        // right(h) for h = atan2(ux, uz) is (-uz, ux).
        const rx = -uz;
        const rz = ux;
        out.push({
          node: n.id, from: m, x: n.x + rx * (travel.width / 2 + 1) - ux * (reach + 1), z: n.z + rz * (travel.width / 2 + 1) - uz * (reach + 1),
          ux, uz, axis, half: travel.width / 2, avenue: travel.avenue,
        });
      }
    }
    return (this.signalCache = out);
  }

  private signalCache: SignalHead[] | null = null;

  /**
   * No parking here: on a roundabout or just off it, in a cul-de-sac's turning circle, on the boulevard,
   * or by a junction it crosses (the box reaches further there).
   */
  noParking(x: number, z: number): boolean {
    for (const r of this.roundabouts) if (Math.hypot(x - r.x, z - r.z) < RB_CROSSING + 6) return true;
    for (const c of this.culdesacs) if (Math.hypot(x - c.bulb.x, z - c.bulb.z) < c.bulb.r + 3) return true;
    if (this.boulevardDist(x, z) < (this.blvdSegs[0]?.half ?? 0) + 2) return true;
    for (const bv of this.boulevards) {
      for (const n of bv.nodes) {
        const nd = this.traffic.nodes[n];
        if (Math.hypot(x - nd.x, z - nd.z) < 40) return true;
      }
    }
    return false;
  }

  /**
   * Lane offset for driving from a to b where the grid's guess is wrong: 0 round a roundabout (the
   * middle of the ring), the boulevard's own lane along it; -1 = no opinion.
   */
  laneHint(ax: number, az: number, bx: number, bz: number): number {
    for (const r of this.roundabouts) {
      const R = r.outer + 2;
      if ((ax - r.x) ** 2 + (az - r.z) ** 2 < R * R && (bx - r.x) ** 2 + (bz - r.z) ** 2 < R * R) return 0;
    }
    for (const bv of this.boulevards) {
      const half = bv.width / 2;
      if (this.boulevardDist(ax, az) < half && this.boulevardDist(bx, bz) < half) {
        // Along it (not across): the segment runs diagonally.
        const dx = Math.abs(bx - ax);
        const dz = Math.abs(bz - az);
        if (dx > 0.3 * dz && dz > 0.3 * dx) return bv.lane;
      }
    }
    return -1;
  }

  /** The roundabout at a point (within its outer kerb, plus `margin`), or null. */
  roundaboutAt(x: number, z: number, margin = 0): Roundabout | null {
    for (const r of this.roundabouts) {
      const dx = x - r.x;
      const dz = z - r.z;
      const R = r.outer + margin;
      if (dx * dx + dz * dz < R * R) return r;
    }
    return null;
  }

  /** Light phase of a three-phase junction for travel along `axis`. */
  private static light3(t: number, axis: TravelAxis): LightState {
    const p = ((t % LIGHT_CYCLE_3) + LIGHT_CYCLE_3) % LIGHT_CYCLE_3;
    const third = LIGHT_CYCLE_3 / 3;
    const local = (p - (axis === 'z' ? 0 : axis === 'x' ? third : 2 * third) + LIGHT_CYCLE_3) % LIGHT_CYCLE_3;
    if (local < GREEN) return 'green';
    if (local < GREEN + AMBER) return 'amber';
    return 'red';
  }


  /** Natural terrain height (hills), without buildings; the banks of the lakes and ponds fall to their water. */
  terrain(x: number, z: number): number {
    const h = terrainHeight(x, z, this.shoreX);
    const S = this.shores;
    for (let i = 0; i < S.length; i++) if (inShoreField(S[i], x, z)) return shoreHeight(S[i], h, x, z);
    return h;
  }

  /** The hills alone (no lake banks): what sets a lake's level and how far its bank drops. */
  private baseTerrain(x: number, z: number): number {
    return terrainHeight(x, z, this.shoreX);
  }

  /** Terrain slope at (x,z). */
  gradient(x: number, z: number): { gx: number; gz: number } {
    if (!this.shoreFieldAt(x, z)) return terrainGradient(x, z, this.shoreX);
    const e = 0.5;
    return { gx: (this.terrain(x + e, z) - this.terrain(x - e, z)) / (2 * e), gz: (this.terrain(x, z + e) - this.terrain(x, z - e)) / (2 * e) };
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
    const plan = this.planRoad(x, z);
    if (plan === 2) return true;
    if (plan === 1) return false;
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
    // A lake's or pond's waterline: mud / sand / pebbles.
    const sf = this.shoreFieldAt(x, z);
    const band = sf ? shoreBand(sf, x, z) : null;
    if (band) return band;
    if (sf && !sf.lawn) return this.lakeParkKind(x, z);
    const fa = this.base?.area;
    if (fa && x > fa.minX && x < fa.maxX && z > fa.minZ && z < fa.maxZ) return baseGround(this.base!, x, z);
    const plan = this.planRoad(x, z);
    if (plan === 2) return 'grass';
    if (plan === 1 || (plan === 0 && this.isOnRoad(x, z))) return bridge && w!.kind === 'river' ? 'metal' : 'asphalt';
    const paved = this.planPaved(x, z);
    if (paved) return paved;
    if (roadAt(this.roadsX, x) >= 0 || roadAt(this.roadsZ, z) >= 0) {
      // A closed stretch of street: paving, or a lawn with a gravel path down the middle.
      this.closedBoxes ??= this.closedAreas();
      for (const a of this.closedBoxes) {
        const b = a.box;
        if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
        if (a.kind === 'plaza' || a.kind === 'civic') return 'cobbles';
        if (a.kind === 'culdesac') return 'concrete';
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
    // A pond's block: lawn down to the water inside the pavement.
    if (sf?.lawn) return 'grass';
    return pave;
  }

  private lakePathBoxes: AABB[] | null = null;

  /** Inside a superblock lake's park: lawn, gravel on the shore path and the paths in to it. */
  private lakeParkKind(x: number, z: number): SurfaceKind {
    this.lakePathBoxes ??= this.lakePaths.map((r) => polyBox(r));
    for (let i = 0; i < this.lakePaths.length; i++) {
      const ring = this.lakePaths[i];
      const b = this.lakePathBoxes[i];
      if (x < b.minX - 2 || x > b.maxX + 2 || z < b.minZ - 2 || z > b.maxZ + 2) continue;
      if (distToPoly(ring, x, z) < LAKE_PATH_HALF) return 'dirt';
    }
    for (const [a, q] of this.lakeSpurs) if (distToSeg(x, z, a, q) < LAKE_SPUR_HALF) return 'dirt';
    return 'grass';
  }

  /**
   * The road plan at a point: 1 road (a roundabout's ring, the boulevard, a cul-de-sac's stub or
   * turning circle), 2 a roundabout's island (kerbed, planted), -1 not road (a stretch the plan
   * took off the grid that the grid would call road), 0 nothing to say (ask the grid).
   */
  planRoad(x: number, z: number): number {
    if (!this.nearPlan(x, z)) return 0;
    for (const r of this.roundabouts) {
      const dx = x - r.x;
      const dz = z - r.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < r.island * r.island) return 2;
      if (d2 < r.outer * r.outer) return 1;
    }
    for (const c of this.culdesacs) {
      const s = c.stub;
      if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) return 1;
      if (Math.hypot(x - c.bulb.x, z - c.bulb.z) < c.bulb.r) return 1;
    }
    for (const s of this.blvdSegs) {
      if (x < s.box.minX || x > s.box.maxX || z < s.box.minZ || z > s.box.maxZ) continue;
      if (segDist(x, z, s.ax, s.az, s.bx, s.bz) <= s.half) return 1;
    }
    return 0;
  }

  /** 16 m cells that something in the road plan touches (the road queries are hot: most points skip it all). */
  private planMask: Uint8Array | null = null;
  private planMaskNx = 0;

  private nearPlan(x: number, z: number): boolean {
    const m = this.planMask;
    if (!m) return true;
    const i = Math.floor((x - this.bounds.minX) / 16);
    const j = Math.floor((z - this.bounds.minZ) / 16);
    if (i < 0 || j < 0 || i >= this.planMaskNx) return false;
    return m[j * this.planMaskNx + i] === 1;
  }

  private buildPlanMask(): void {
    const nx = Math.ceil((this.bounds.maxX + 40 - this.bounds.minX) / 16);
    const nz = Math.ceil((this.bounds.maxZ - this.bounds.minZ) / 16) + 1;
    const m = new Uint8Array(nx * nz);
    const mark = (b: AABB) => {
      for (let j = Math.max(0, Math.floor((b.minZ - this.bounds.minZ) / 16)); j <= Math.min(nz - 1, Math.floor((b.maxZ - this.bounds.minZ) / 16)); j++)
        for (let i = Math.max(0, Math.floor((b.minX - this.bounds.minX) / 16)); i <= Math.min(nx - 1, Math.floor((b.maxX - this.bounds.minX) / 16)); i++) m[j * nx + i] = 1;
    };
    const disc = (x: number, z: number, r: number) => mark({ minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r });
    for (const r of this.roundabouts) disc(r.x, r.z, r.outer + 1);
    for (const c of this.culdesacs) {
      mark(c.stub);
      disc(c.bulb.x, c.bulb.z, c.bulb.r + 1);
    }
    for (const s of this.blvdSegs) {
      const w = BOULEVARD_WALK + 1;
      mark({ minX: s.box.minX - w, maxX: s.box.maxX + w, minZ: s.box.minZ - w, maxZ: s.box.maxZ + w });
    }
    for (const l of this.landmarks) {
      if (l.plaza) mark(l.plaza);
      if (l.lot) mark(l.lot);
    }
    this.planMask = m;
    this.planMaskNx = nx;
  }

  /** Paving the plan laid off the grid: the boulevard's pavements, the landmark squares and car park. */
  private planPaved(x: number, z: number): SurfaceKind | null {
    if (!this.nearPlan(x, z)) return null;
    for (const l of this.landmarks) {
      const p = l.plaza;
      if (p && x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ) return 'cobbles';
      const q = l.lot;
      if (q && x >= q.minX && x <= q.maxX && z >= q.minZ && z <= q.maxZ) return 'asphalt';
    }
    if (this.blvdSegs.length && this.boulevardDist(x, z) <= this.blvdSegs[0].half + BOULEVARD_WALK) return 'concrete';
    return null;
  }

  /** Is the point on a road surface (not sidewalk / block / beach)? */
  isOnRoad(x: number, z: number): boolean {
    const plan = this.planRoad(x, z);
    if (plan !== 0) return plan === 1;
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

  /** True if no wall (or a room's partition: not the lintel over its doorway) blocks the straight line between two points at head height (2D). */
  lineOfSight(ax: number, az: number, bx: number, bz: number): boolean {
    let blocked = false;
    this.grid.forEachAlong(ax, az, bx, bz, (b) => {
      const solid = b.kind === 'wall' || (b.kind === 'partition' && b.minY < this.buildings[b.building].base + 0.5);
      if (solid && segmentVsAABB(ax, az, bx, bz, b.box) >= 0) blocked = true;
      return blocked;
    });
    return !blocked;
  }

  /** Distance along a ray to the first building (2D), or `max` if none. */
  raycast(ox: number, oz: number, dx: number, dz: number, max: number): number {
    const ex = ox + dx * max;
    const ez = oz + dz * max;
    let best = max;
    this.grid.forEachAlong(ox, oz, ex, ez, (b) => {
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
    const visit = (s: Solid) => {
      if (!s.collide || y1 <= s.minY || y0 >= s.maxY) return;
      if (s.kind === 'doorway' && !blockDoorways) return;
      fn(s);
    };
    this.outerGrid.forEachIn(x - r, z - r, x + r, z + r, visit);
    this.innerGrid.forEachIn(x - r, z - r, x + r, z + r, visit);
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
  clampToBounds(x: number, z: number, r: number, sea = 0): { x: number; z: number; hitX: boolean; hitZ: boolean } {
    const cz = clamp(z, this.bounds.minZ + r, this.bounds.maxZ - r);
    // East: the water's edge, wherever the coast is (`sea` m out past it: a car can drive into the bay).
    const cx = clamp(x, this.bounds.minX + r, Math.min(this.bounds.maxX + sea, this.coastX(cz) + sea) - r);
    return { x: cx, z: cz, hitX: cx !== x, hitZ: cz !== z };
  }

  /** Traffic light state for traffic travelling along `axis` into intersection node `id`. */
  lightState(id: number, axis: TravelAxis, time: number): LightState {
    const ph = this.lightPhases[id] ?? 2;
    if (ph === 0) return 'green';
    if (ph === 3) return City.light3(time + this.lightOffset[id], axis);
    return lightStateAt(time + this.lightOffset[id], axis === 'z' ? 'z' : 'x');
  }
}

function fract(v: number): number {
  return v - Math.floor(v);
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

/** Inset of the pedestrian corners from a block's edge. */
const PED_INSET = 2.5;

/** Does a box come within r of a point? */
function boxCircle(b: AABB, x: number, z: number, r: number): boolean {
  const dx = Math.max(b.minX - x, 0, x - b.maxX);
  const dz = Math.max(b.minZ - z, 0, z - b.maxZ);
  return dx * dx + dz * dz < r * r;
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
