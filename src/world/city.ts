/**
 * Procedural coastal city. Fully deterministic from a seed and contains no
 * Three.js code: the renderer reads this data to build meshes, the simulation
 * reads it for collision, line of sight, ramps and waypoint graphs.
 *
 * Layout (top-down, +X east, +Z north):
 *   - A grid of BLOCKS x BLOCKS city blocks separated by roads. Every third road
 *     is a wide 4-lane avenue; the rest are 2-lane streets.
 *   - East of the last road is a beach and then the ocean (hard boundary).
 *   - Districts are colour-coded and change building style.
 */
import { Rng } from '../core/rng';
import { AABB, clamp, pointInAABB, segmentVsAABB } from '../core/math';
import { StaticGrid } from './spatial';
import { WaypointGraph } from './graph';
import { defaultInterior, DoorInfo, Frame, frameFor, furnish, InteriorKind, shellSolids, Side, sideFacing, Solid, WALL } from './interiors';
import { Camera, GameLocation, placeLocations } from './locations';
import { terrainGradient, terrainHeight } from './terrain';

export type DistrictId = 'strip' | 'downtown' | 'heights' | 'harbor' | 'coral' | 'lantern';

/** Building silhouettes the renderer knows how to dress. */
export type BuildingStyle = 'tower' | 'victorian' | 'pagoda' | 'warehouse' | 'mural' | 'waterfront' | 'pyramid';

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

export interface Ramp {
  box: AABB;
  /** Direction the ramp rises towards. */
  dir: 'x+' | 'x-' | 'z+' | 'z-';
  height: number;
}

export interface Prop {
  kind: 'lamp' | 'palm' | 'hydrant' | 'bench';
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

export interface PickupSpawn {
  kind: 'collectible' | 'health' | 'armor';
  x: number;
  z: number;
}

export interface Block {
  bx: number;
  bz: number;
  box: AABB; // includes sidewalk
  district: DistrictId;
  park: boolean;
}

export const BLOCKS = 8;
export const BLOCK_SIZE = 60;
export const SIDEWALK = 5;
export const STREET_WIDTH = 14;
export const AVENUE_WIDTH = 24;
export const BEACH_WIDTH = 55;
export const CURB_HEIGHT = 0.18;

export class City {
  readonly roadsX: Road[] = []; // run north-south, positioned along X
  readonly roadsZ: Road[] = []; // run east-west, positioned along Z
  readonly blocks: Block[] = [];
  readonly buildings: Building[] = [];
  readonly ramps: Ramp[] = [];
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
  readonly pickupSpawns: PickupSpawn[] = [];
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
    this.buildings.forEach((b, i) => {
      const k = this.blockKeyAt((b.box.minX + b.box.maxX) / 2, (b.box.minZ + b.box.maxZ) / 2);
      let list = this.blockBuildings.get(k);
      if (!list) this.blockBuildings.set(k, (list = []));
      list.push(i);
    });
    this.generateRamps();
    this.generateProps(rng);
    this.buildTrafficGraph(rng);
    this.buildPedGraph();
    const placed = placeLocations(this, seed);
    this.locations = placed.locations;
    this.cameras = placed.cameras;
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
    // The tall end of each kicker ramp is a solid face: drive into it the wrong way and you crash.
    for (const r of this.ramps) {
      const b = r.box;
      const t = 0.4;
      const face: AABB =
        r.dir === 'x+' ? { minX: b.maxX - t, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ }
        : r.dir === 'x-' ? { minX: b.minX, maxX: b.minX + t, minZ: b.minZ, maxZ: b.maxZ }
        : r.dir === 'z+' ? { minX: b.minX, maxX: b.maxX, minZ: b.maxZ - t, maxZ: b.maxZ }
        : { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.minZ + t };
      const g = this.terrain((face.minX + face.maxX) / 2, (face.minZ + face.maxZ) / 2);
      this.solids.push({ box: face, minY: g - 0.5, maxY: g + r.height - 0.05, kind: 'wall', building: -1, color: 0xffa200, glow: 0, collide: true });
    }
    this.placeLoot();
    this.placePickups(new Rng(seed ^ 0xf1a9));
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

  private placePickups(rng: Rng): void {
    // Hidden neon flamingo collectibles: alleys, parks, the beach and inside random buildings.
    const spots: { x: number; z: number }[] = [];
    for (const b of this.blocks) {
      if (b.park) spots.push({ x: rng.range(b.box.minX + 6, b.box.maxX - 6), z: rng.range(b.box.minZ + 6, b.box.maxZ - 6) });
    }
    for (let i = 0; i < 6; i++) spots.push({ x: rng.range(this.beach.minX + 5, this.beach.maxX - 5), z: rng.range(this.beach.minZ + 10, this.beach.maxZ - 10) });
    const interiors = this.buildings.filter(() => rng.chance(0.08));
    for (const b of interiors) {
      const f = b.frame;
      spots.push({ x: f.ox + f.ix * f.depth * 0.5 + f.ux * f.width * 0.3, z: f.oz + f.iz * f.depth * 0.5 + f.uz * f.width * 0.3 });
    }
    // Alleys: the gap between paired lots.
    for (const r of this.ramps) spots.push({ x: (r.box.minX + r.box.maxX) / 2 + 9, z: (r.box.minZ + r.box.maxZ) / 2 + 9 });
    while (spots.length > 30) spots.splice(rng.int(0, spots.length - 1), 1);
    for (const p of spots) this.pickupSpawns.push({ kind: 'collectible', ...p });
    for (const b of this.blocks.filter((q) => q.park)) {
      this.pickupSpawns.push({ kind: 'health', x: (b.box.minX + b.box.maxX) / 2 + 3, z: (b.box.minZ + b.box.maxZ) / 2 });
    }
    for (const b of this.blocks.filter((q) => q.district === 'harbor').slice(0, 4)) {
      this.pickupSpawns.push({ kind: 'armor', x: b.box.minX + 2.5, z: (b.box.minZ + b.box.maxZ) / 2 });
    }
  }

  private layoutRoads(): void {
    const make = (out: Road[]) => {
      let cursor = 0;
      for (let i = 0; i <= BLOCKS; i++) {
        const avenue = i % 3 === 0;
        const width = avenue ? AVENUE_WIDTH : STREET_WIDTH;
        out.push({ c: cursor + width / 2, width, avenue, lane: avenue ? 6.5 : 3.5 });
        cursor += width + (i < BLOCKS ? BLOCK_SIZE : 0);
      }
      const shift = -cursor / 2;
      for (const r of out) r.c += shift;
    };
    make(this.roadsX);
    make(this.roadsZ);
  }

  districtFor(bx: number, bz: number): DistrictId {
    if (bx >= BLOCKS - 2) return 'strip';
    if (bz <= 1) return 'harbor';
    if (bx >= 3 && bx <= 5 && bz >= 3 && bz <= 5) return 'downtown';
    if (bx === 2 && bz >= 3 && bz <= 5) return 'lantern';
    if (bz >= 6) return 'heights';
    return 'coral';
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
        this.blocks.push({ bx, bz, box, district, park });
        if (!park) this.fillBlock(rng, box, district);
      }
    }
  }

  private fillBlock(rng: Rng, block: AABB, districtId: DistrictId): void {
    const d = DISTRICTS[districtId];
    const inner: AABB = {
      minX: block.minX + SIDEWALK,
      maxX: block.maxX - SIDEWALK,
      minZ: block.minZ + SIDEWALK,
      maxZ: block.maxZ - SIDEWALK,
    };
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

  private generateRamps(): void {
    // Kicker ramps on the centre line of avenues, mid-block, alternating direction.
    const L = 16;
    const W = 6;
    const H = 2.6;
    let flip = false;
    for (const ax of this.roadsX.filter((r) => r.avenue)) {
      for (let bz = 1; bz < BLOCKS; bz += 3) {
        const zc = (this.roadsZ[bz].c + this.roadsZ[bz + 1].c) / 2;
        this.ramps.push({ box: { minX: ax.c - W / 2, maxX: ax.c + W / 2, minZ: zc - L / 2, maxZ: zc + L / 2 }, dir: flip ? 'z-' : 'z+', height: H });
        flip = !flip;
      }
    }
    for (const az of this.roadsZ.filter((r) => r.avenue)) {
      for (let bx = 2; bx < BLOCKS; bx += 3) {
        const xc = (this.roadsX[bx].c + this.roadsX[bx + 1].c) / 2;
        this.ramps.push({ box: { minX: xc - L / 2, maxX: xc + L / 2, minZ: az.c - W / 2, maxZ: az.c + W / 2 }, dir: flip ? 'x-' : 'x+', height: H });
        flip = !flip;
      }
    }
    // Big beach jump.
    const bzc = (this.beach.minZ + this.beach.maxZ) / 2;
    this.ramps.push({ box: { minX: this.beach.minX + 8, maxX: this.beach.minX + 30, minZ: bzc - 5, maxZ: bzc + 5 }, dir: 'x+', height: 4.5 });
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

  /** Natural terrain height (hills), without buildings or ramps. */
  terrain(x: number, z: number): number {
    return terrainHeight(x, z, this.shoreX);
  }

  /** Terrain slope at (x,z). */
  gradient(x: number, z: number): { gx: number; gz: number } {
    return terrainGradient(x, z, this.shoreX);
  }

  /** Walkable / drivable ground height: building floors, ramps on the hills, else terrain. */
  groundHeight(x: number, z: number): number {
    const b = this.buildingAt(x, z);
    if (b >= 0) return this.buildings[b].base;
    const t = this.terrain(x, z);
    for (const r of this.ramps) {
      if (!pointInAABB(x, z, r.box)) continue;
      return t + r.height * rampProgress(r, x, z);
    }
    return t;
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

export function rampProgress(r: Ramp, x: number, z: number): number {
  const b = r.box;
  switch (r.dir) {
    case 'x+':
      return (x - b.minX) / (b.maxX - b.minX);
    case 'x-':
      return (b.maxX - x) / (b.maxX - b.minX);
    case 'z+':
      return (z - b.minZ) / (b.maxZ - b.minZ);
    case 'z-':
      return (b.maxZ - z) / (b.maxZ - b.minZ);
  }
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
