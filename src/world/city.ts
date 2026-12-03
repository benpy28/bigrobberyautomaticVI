/**
 * Procedural coastal city. Fully deterministic from a seed and contains no
 * Three.js code: the renderer reads this data to build meshes, the simulation
 * reads it for collision, line of sight and waypoint graphs.
 *
 * Layout (top-down, +X east, +Z north):
 *   - A grid of BLOCKS x BLOCKS city blocks separated by roads. Every third road
 *     is a wide 4-lane avenue; the rest are 2-lane streets.
 *   - East of the last road is a beach and then the ocean (hard boundary).
 *   - Districts are colour-coded and change building style.
 */
import { FENCE_HEIGHT, MilitaryBase, planBase } from './military';
import { Rng } from '../core/rng';
import { AABB, clamp, segmentVsAABB } from '../core/math';
import { StaticGrid } from './spatial';
import { WaypointGraph } from './graph';
import { defaultInterior, DoorInfo, Frame, frameFor, furnish, Interactable, InteriorKind, shellSolids, Side, sideFacing, Solid, WALL } from './interiors';
import { Camera, GameLocation, placeLocations } from './locations';
import { terrainGradient, terrainHeight } from './terrain';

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
}

/** Inland water: canals and the river (bands across blocks and under road bridges) and lakes. */
export interface WaterRegion {
  kind: 'canal' | 'river' | 'lake';
  box: AABB;
  /** Water surface height. */
  level: number;
  name: string;
}

export const BLOCKS = 24;
/** The original city (the downtown core) sits in blocks CORE_X..CORE_X+7, CORE_Z..CORE_Z+7. */
export const CORE_X = 16;
export const CORE_Z = 8;
export const CORE = 8;
/** Water sits this far below the street in canals, the river and lakes. */
export const WATER_DROP = 1.7;
export const BLOCK_SIZE = 60;
export const SIDEWALK = 5;
export const STREET_WIDTH = 14;
export const AVENUE_WIDTH = 24;
export const BEACH_WIDTH = 55;
export const CURB_HEIGHT = 0.18;

export class City {
  /** Tyre grip multiplier from the weather (1 = dry). Set by the simulation each step. */
  grip = 1;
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
  /** Where the land meets the bay (x). */
  readonly shoreX: number;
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
      maxX: this.beach.maxX,
      minZ: firstZ.c - firstZ.width / 2,
      maxZ: lastZ.c + lastZ.width / 2,
    };
    this.shoreX = this.beach.minX + 6;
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
    if (this.base) {
      for (const f of this.base.fences) {
        const g = this.terrain((f.minX + f.maxX) / 2, (f.minZ + f.maxZ) / 2);
        this.solids.push({ box: f, minY: g - 1, maxY: g + FENCE_HEIGHT, kind: 'wall', building: -1, color: 0x7d8471, glow: 0, collide: true });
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
        cursor += width + (i < BLOCKS ? BLOCK_SIZE : 0);
      }
      // Keep the original city exactly where it was: centre its 8x8 core on the origin.
      const a = out[offset];
      const b = out[offset + CORE];
      const shift = -((a.c - a.width / 2) + (b.c + b.width / 2)) / 2;
      for (const r of out) r.c += shift;
    };
    let offset = CORE_X;
    make(this.roadsX);
    offset = CORE_Z;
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

  /**
   * Turn block bands and lakes into water regions (with the canal running on under
   * the road and pavement bridges) and wall them in with quays so you can't drive
   * or walk in.
   */
  private buildWater(): void {
    const rowsDone = new Set<number>();
    for (const b of this.blocks) {
      if (b.band && !rowsDone.has(b.bz)) {
        rowsDone.add(b.bz);
        const row = this.blocks.filter((q) => q.bz === b.bz && q.band);
        const minX = Math.min(...row.map((q) => q.box.minX)) - (this.roadsX[0].width / 2 + 2);
        const maxX = Math.max(...row.map((q) => q.box.maxX)) + 2;
        const kind = b.bz === 5 ? 'river' : 'canal';
        const level = this.terrain((minX + maxX) / 2, (b.band.minZ + b.band.maxZ) / 2) - WATER_DROP;
        this.water.push({ kind, box: { minX, maxX, minZ: b.band.minZ, maxZ: b.band.maxZ }, level, name: kind === 'river' ? 'the River Wend' : `Keizer Canal ${rowsDone.size}` });
      }
      if (b.lake) {
        const inner = { minX: b.box.minX + SIDEWALK, maxX: b.box.maxX - SIDEWALK, minZ: b.box.minZ + SIDEWALK, maxZ: b.box.maxZ - SIDEWALK };
        this.water.push({ kind: 'lake', box: inner, level: this.terrain((inner.minX + inner.maxX) / 2, (inner.minZ + inner.maxZ) / 2) - WATER_DROP, name: 'Crest Lake' });
      }
    }
    // Quays: a waist-high wall along every edge where pavement meets water.
    const wall = (box: AABB) => {
      const g = this.terrain((box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2);
      this.solids.push({ box, minY: g - WATER_DROP - 1, maxY: g + 0.6, kind: 'wall', building: -1, color: 0x8d7b68, glow: 0, collide: true });
    };
    const t = 0.35;
    for (const b of this.blocks) {
      const inX0 = b.box.minX + SIDEWALK;
      const inX1 = b.box.maxX - SIDEWALK;
      if (b.band) {
        wall({ minX: inX0, maxX: inX1, minZ: b.band.minZ - t, maxZ: b.band.minZ });
        wall({ minX: inX0, maxX: inX1, minZ: b.band.maxZ, maxZ: b.band.maxZ + t });
        // Railings where the pavement crosses the water (footbridges).
        wall({ minX: inX0 - t, maxX: inX0, minZ: b.band.minZ, maxZ: b.band.maxZ });
        wall({ minX: inX1, maxX: inX1 + t, minZ: b.band.minZ, maxZ: b.band.maxZ });
      }
      if (b.lake) {
        const iz0 = b.box.minZ + SIDEWALK;
        const iz1 = b.box.maxZ - SIDEWALK;
        wall({ minX: inX0 - t, maxX: inX0, minZ: iz0, maxZ: iz1 });
        wall({ minX: inX1, maxX: inX1 + t, minZ: iz0, maxZ: iz1 });
        wall({ minX: inX0, maxX: inX1, minZ: iz0 - t, maxZ: iz0 });
        wall({ minX: inX0, maxX: inX1, minZ: iz1, maxZ: iz1 + t });
      }
    }
  }

  /** Middle of the river (z). */
  riverZ(): number {
    const r = this.blocks.find((b) => b.bz === 5 && b.band);
    return r?.band ? (r.band.minZ + r.band.maxZ) / 2 : 0;
  }

  /** Water surface height at a point (ocean, river, canal or lake), or null on land. Bridges count as water underneath. */
  waterLevelAt(x: number, z: number): number | null {
    if (x > this.beach.maxX - 2.5 && x < this.beach.maxX + 420 && z > this.bounds.minZ - 150 && z < this.bounds.maxZ + 150) return -0.25;
    for (const w of this.water) if (x > w.box.minX && x < w.box.maxX && z > w.box.minZ && z < w.box.maxZ) return w.level;
    return null;
  }

  /** Inland water region at a point (under bridges included), or null. */
  waterAt(x: number, z: number): WaterRegion | null {
    for (const w of this.water) if (x > w.box.minX && x < w.box.maxX && z > w.box.minZ && z < w.box.maxZ) return w;
    return null;
  }

  /** Is this a bridge (road or pavement over water)? */
  isBridge(x: number, z: number): boolean {
    if (!this.waterAt(x, z)) return false;
    const k = this.blockKeyAt(x, z);
    if (k < 0) return true;
    const b = this.blocks[Math.floor(k / 64) * BLOCKS + (k % 64)];
    if (!b || x < b.box.minX || x > b.box.maxX) return true; // on the road
    return x < b.box.minX + SIDEWALK || x > b.box.maxX - SIDEWALK;
  }

  /** Canal rows in the Canal Ring and the river row through Westgate (block rows with a water band). */
  private bandFor(bx: number, bz: number): { width: number; kind: 'canal' | 'river' } | null {
    if (bx >= 12) return null;
    if (bz >= 12 && bz % 3 === 2) return { width: 12, kind: 'canal' };
    if (bz === 5) return { width: 26, kind: 'river' };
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
        const park = district !== 'downtown' && district !== 'harbor' && rng.chance(0.1);
        const band = this.bandFor(bx, bz);
        // A couple of lakes in the Palm Crest hills.
        const lake = district === 'palmcrest' && ((bx === 15 && bz === 19) || (bx === 18 && bz === 21));
        const blk: Block = { bx, bz, box, district, park: park && !band && !lake, lake };
        if (band) {
          const mid = (box.minZ + box.maxZ) / 2;
          blk.band = { minZ: mid - band.width / 2, maxZ: mid + band.width / 2 };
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
    const nx = districtId === 'harbor' ? 1 : districtId === 'heights' ? 2 : rng.int(1, 2);
    // Row houses: many narrow lots shoulder to shoulder.
    const nz = districtId === 'heights' ? 5 : districtId === 'harbor' ? rng.int(1, 2) : rng.int(1, 3);
    // An alley splits the block in two with ~45% probability.
    const alley = nx === 2 && rng.chance(0.45) ? 6 : 0;
    const gap = districtId === 'heights' ? 0.6 : 1.5;
    const w = inner.maxX - inner.minX;
    const h = inner.maxZ - inner.minZ;
    const cellW = (w - (nx - 1) * Math.max(alley, gap)) / nx;
    const cellH = (h - (nz - 1) * gap) / nz;
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const x0 = inner.minX + i * (cellW + Math.max(alley, gap));
        const z0 = inner.minZ + j * (cellH + gap);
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
    for (let z = this.beach.minZ + 10; z < this.beach.maxZ; z += 18) {
      this.props.push({ kind: 'palm', x: this.beach.minX + 4 + rng.range(0, 6), z, rot: rng.range(0, 6.28) });
      this.props.push({ kind: 'palm', x: this.beach.maxX - 10 - rng.range(0, 8), z: z + 7, rot: rng.range(0, 6.28) });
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
        if (i + 1 < this.roadsX.length) this.traffic.addEdge(this.nodeAt[i][j], this.nodeAt[i + 1][j]);
        if (j + 1 < this.roadsZ.length) this.traffic.addEdge(this.nodeAt[i][j], this.nodeAt[i][j + 1]);
      }
  }

  private buildPedGraph(): void {
    // Corners of every block (inside the sidewalk) linked along the edges and across crosswalks.
    const idx = new Map<string, number>();
    const inset = 2.5;
    for (const b of this.blocks) {
      const c = [
        [b.box.minX + inset, b.box.minZ + inset],
        [b.box.maxX - inset, b.box.minZ + inset],
        [b.box.maxX - inset, b.box.maxZ - inset],
        [b.box.minX + inset, b.box.maxZ - inset],
      ];
      const ids = c.map(([x, z], k) => {
        const id = this.peds.addNode(x, z, b.bx * 2 + (k === 1 || k === 2 ? 1 : 0), b.bz * 2 + (k >= 2 ? 1 : 0));
        idx.set(`${b.bx},${b.bz},${k}`, id);
        return id;
      });
      for (let k = 0; k < 4; k++) this.peds.addEdge(ids[k], ids[(k + 1) % 4]);
    }
    for (const b of this.blocks) {
      const g = (bx: number, bz: number, k: number) => idx.get(`${bx},${bz},${k}`);
      const east = g(b.bx + 1, b.bz, 0);
      if (east !== undefined) {
        this.peds.addEdge(g(b.bx, b.bz, 1)!, east);
        this.peds.addEdge(g(b.bx, b.bz, 2)!, g(b.bx + 1, b.bz, 3)!);
      }
      const north = g(b.bx, b.bz + 1, 0);
      if (north !== undefined) {
        this.peds.addEdge(g(b.bx, b.bz, 3)!, north);
        this.peds.addEdge(g(b.bx, b.bz, 2)!, g(b.bx, b.bz + 1, 1)!);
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

  /** Is the point on a road surface (not sidewalk / block / beach)? */
  isOnRoad(x: number, z: number): boolean {
    for (const r of this.roadsX) if (Math.abs(x - r.c) <= r.width / 2) return z >= this.bounds.minZ && z <= this.bounds.maxZ;
    for (const r of this.roadsZ) if (Math.abs(z - r.c) <= r.width / 2) return x >= this.bounds.minX && x <= this.roadsX[this.roadsX.length - 1].c + this.roadsX[this.roadsX.length - 1].width / 2;
    return false;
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
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) return this.buildings[i].base + this.buildings[i].height;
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
    const cx = clamp(x, this.bounds.minX + r, this.bounds.maxX - r);
    const cz = clamp(z, this.bounds.minZ + r, this.bounds.maxZ - r);
    return { x: cx, z: cz, hitX: cx !== x, hitZ: cz !== z };
  }

  /** Traffic light state for traffic travelling along `axis` into intersection node `id`. */
  lightState(id: number, axis: 'x' | 'z', time: number): LightState {
    return lightStateAt(time + this.lightOffset[id], axis);
  }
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
