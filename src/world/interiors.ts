/**
 * Walk-in buildings. Every building is a hollow shell on the ground floor:
 * four thick walls with a door gap facing the street, a lintel over the door,
 * and a solid "core" for the upper floors starting at the ceiling. The ground
 * floor gets furniture according to its interior type.
 *
 * Everything is expressed as `Solid`s (axis-aligned boxes with a vertical
 * extent) which drive collision, bullets, line of sight and rendering.
 */
import type { AABB } from '../core/math';
import { Rng } from '../core/rng';
import type { FloorPlan } from './floorPlan';

export const WALL = 0.6;
export const CEILING = 4.2;
export const DOOR_WIDTH = 1.7; // wide enough for people, too narrow for any car
export const DOOR_HEIGHT = 2.7;

/**
 * 'doorway' is an invisible plug in each door that only stops cars (bikes fit). 'partition': an inside wall
 * between rooms (floorPlan.ts): blocks people, rounds and sight like a wall; drawn with the interiors.
 */
export type SolidKind = 'wall' | 'core' | 'lintel' | 'furniture' | 'doorway' | 'partition';

export interface Solid {
  box: AABB;
  minY: number;
  maxY: number;
  kind: SolidKind;
  /** Index of the owning building (-1 for none). */
  building: number;
  color: number;
  /** Emissive strength for glowing furniture (fridges, neon, screens). */
  glow: number;
  /** Furniture that blocks movement (rugs and floor decals don't). */
  collide: boolean;
}

export type InteriorKind =
  | 'store' | 'bank' | 'gunstore' | 'dealership' | 'hospital' | 'police'
  | 'diner' | 'club' | 'office' | 'apartment' | 'warehouse' | 'boutique';

export type Side = 'x-' | 'x+' | 'z-' | 'z+';

export interface DoorInfo {
  side: Side;
  /** Door centre on the outer face of the wall. */
  x: number;
  z: number;
  /** Heading pointing out of the building. */
  facing: number;
}

/** Local frame of a building: u runs along the front wall, d runs inward from it. */
export interface Frame {
  ox: number; // front wall inner face centre
  oz: number;
  ux: number; // along-wall unit vector
  uz: number;
  ix: number; // inward unit vector
  iz: number;
  width: number; // interior width along u
  depth: number; // interior depth along d
}

export function sideFacing(side: Side): number {
  switch (side) {
    case 'x-': return -Math.PI / 2;
    case 'x+': return Math.PI / 2;
    case 'z-': return Math.PI;
    case 'z+': return 0;
  }
}

export function frameFor(box: AABB, side: Side): Frame {
  const cx = (box.minX + box.maxX) / 2;
  const cz = (box.minZ + box.maxZ) / 2;
  const wx = box.maxX - box.minX - WALL * 2;
  const wz = box.maxZ - box.minZ - WALL * 2;
  switch (side) {
    case 'z+': return { ox: cx, oz: box.maxZ - WALL, ux: 1, uz: 0, ix: 0, iz: -1, width: wx, depth: wz };
    case 'z-': return { ox: cx, oz: box.minZ + WALL, ux: -1, uz: 0, ix: 0, iz: 1, width: wx, depth: wz };
    case 'x+': return { ox: box.maxX - WALL, oz: cz, ux: 0, uz: -1, ix: -1, iz: 0, width: wz, depth: wx };
    case 'x-': return { ox: box.minX + WALL, oz: cz, ux: 0, uz: 1, ix: 1, iz: 0, width: wz, depth: wx };
  }
}

/** World point from local (u along the front wall, d inward). */
export function localPoint(f: Frame, u: number, d: number): { x: number; z: number } {
  return { x: f.ox + f.ux * u + f.ix * d, z: f.oz + f.uz * u + f.iz * d };
}

/** World AABB from a local rectangle centred at (u,d) with half sizes. */
export function localBox(f: Frame, u: number, d: number, hu: number, hd: number): AABB {
  const c = localPoint(f, u, d);
  const ex = Math.abs(f.ux) * hu + Math.abs(f.ix) * hd;
  const ez = Math.abs(f.uz) * hu + Math.abs(f.iz) * hd;
  return { minX: c.x - ex, maxX: c.x + ex, minZ: c.z - ez, maxZ: c.z + ez };
}

/** Shell solids: 4 walls (front split around the door), lintel, upper-floor core. */
/**
 * Shell solids, anchored to the terrain: floor at `base` (street level at the
 * door), walls reaching down to `groundMin` so a sloping hill never shows a gap.
 */
export function shellSolids(box: AABB, side: Side, height: number, color: number, building: number, base = 0, groundMin = 0, ceiling = CEILING): Solid[] {
  const lo = Math.min(base, groundMin) - 1;
  const s = (b: AABB, minY: number, maxY: number, kind: SolidKind): Solid => ({
    box: b, minY: minY === 0 ? lo : base + minY, maxY: base + maxY, kind, building, color, glow: 0, collide: true,
  });
  const out: Solid[] = [];
  const T = WALL;
  const walls: Record<Side, AABB> = {
    'x-': { minX: box.minX, maxX: box.minX + T, minZ: box.minZ, maxZ: box.maxZ },
    'x+': { minX: box.maxX - T, maxX: box.maxX, minZ: box.minZ, maxZ: box.maxZ },
    'z-': { minX: box.minX, maxX: box.maxX, minZ: box.minZ, maxZ: box.minZ + T },
    'z+': { minX: box.minX, maxX: box.maxX, minZ: box.maxZ - T, maxZ: box.maxZ },
  };
  for (const k of ['x-', 'x+', 'z-', 'z+'] as Side[]) {
    const w = walls[k];
    if (k !== side) {
      out.push(s(w, 0, height, 'wall'));
      continue;
    }
    const half = DOOR_WIDTH / 2;
    if (k === 'z-' || k === 'z+') {
      const cx = (box.minX + box.maxX) / 2;
      out.push(s({ ...w, maxX: cx - half }, 0, height, 'wall'));
      out.push(s({ ...w, minX: cx + half }, 0, height, 'wall'));
      out.push(s({ ...w, minX: cx - half, maxX: cx + half }, DOOR_HEIGHT, height, 'lintel'));
      out.push(s({ ...w, minX: cx - half, maxX: cx + half }, 0, DOOR_HEIGHT, 'doorway'));
    } else {
      const cz = (box.minZ + box.maxZ) / 2;
      out.push(s({ ...w, maxZ: cz - half }, 0, height, 'wall'));
      out.push(s({ ...w, minZ: cz + half }, 0, height, 'wall'));
      out.push(s({ ...w, minZ: cz - half, maxZ: cz + half }, DOOR_HEIGHT, height, 'lintel'));
      out.push(s({ ...w, minZ: cz - half, maxZ: cz + half }, 0, DOOR_HEIGHT, 'doorway'));
    }
  }
  if (height > ceiling) {
    out.push(s({ minX: box.minX + T, maxX: box.maxX - T, minZ: box.minZ + T, maxZ: box.maxZ - T }, ceiling, height, 'core'));
  }
  return out;
}

/** Inside walls between rooms, colour of plaster. */
export const PARTITION_COLOR = 0xe9e4da;

/** A floor plan's walls (and the lintels over its openings) as solids, in world space. */
export function partitionSolids(f: Frame, plan: FloorPlan, base: number, building: number): Solid[] {
  return plan.walls.map((w) => ({
    box: localBox(f, (w.u0 + w.u1) / 2, (w.d0 + w.d1) / 2, (w.u1 - w.u0) / 2, (w.d1 - w.d0) / 2),
    minY: base + w.y0, maxY: base + w.y1, kind: 'partition' as const, building, color: PARTITION_COLOR, glow: 0, collide: true,
  }));
}

export type InteractKind = 'vending' | 'coffee' | 'fountain' | 'atm' | 'jukebox' | 'arcade';

/** A machine you can use (hold E), in world coordinates. */
export interface Interactable {
  kind: InteractKind;
  x: number;
  z: number;
  /** Floor height. */
  y: number;
  building: number;
}

/** Which machines stand by the front wall of each kind of room (left, right). */
const MACHINES: Partial<Record<InteriorKind, (InteractKind | null)[]>> = {
  store: ['atm', null],
  bank: ['atm', 'atm'],
  office: ['vending', 'coffee'],
  hospital: ['vending', 'fountain'],
  police: ['vending', null],
  diner: ['jukebox', 'arcade'],
  club: ['jukebox', 'arcade'],
  warehouse: ['vending', null],
  dealership: [null, 'coffee'],
};

export interface FurnishResult {
  solids: Solid[];
  /** Machines you can use. */
  machines: Interactable[];
  /** Where a clerk stands (behind the counter), if any. */
  clerk: { x: number; z: number; facing: number } | null;
  /** Interaction marker inside (in front of the counter). */
  marker: { x: number; z: number };
  /** Ceiling camera mounts (corners) aimed at the marker. */
  cameraMounts: { x: number; z: number }[];
}

/**
 * Populate a building interior. Furniture never blocks the doorway corridor
 * (|u| < 1.2 for the first 2.5 m) so you can always walk in.
 */
type AddFn = (u: number, d: number, hu: number, hd: number, y0: number, y1: number, color: number, glow?: number, collide?: boolean) => void;

const ART = [0xe63946, 0x457b9d, 0xf4a261, 0x2a9d8f, 0xe9c46a, 0x8338ec, 0xff006e, 0x3a86ff, 0x606c38];
const RUGS = [0x7f5539, 0x9d4edd, 0x386641, 0x6d597a, 0xb56576, 0x264653];

/**
 * Lived-in details for every room: pictures on the walls, plants by the door,
 * rugs, and a few things specific to the kind of place. Pictures and rugs don't
 * collide; plants and furniture do (all kept clear of the door corridor).
 */
function decorate(kind: InteriorKind, W: number, D: number, add: AddFn, rng: Rng): void {
  // Framed pictures on both side walls.
  for (const side of [-1, 1]) {
    for (const d of [D * 0.35, D * 0.7]) {
      if (rng.chance(0.75)) add(side * (W / 2 - 0.04), d, 0.03, rng.range(0.3, 0.6), 1.4, rng.range(2.0, 2.5), rng.pick(ART), 0, false);
    }
  }
  // Plants in the front corners (well clear of the doorway).
  if (W > 5 && kind !== 'gunstore' && kind !== 'bank') {
    for (const side of [-1, 1]) if (rng.chance(0.7)) add(side * (W / 2 - 0.45), 0.55, 0.25, 0.25, 0, rng.range(0.9, 1.5), rng.pick([0x2d6a4f, 0x40916c, 0x52b788]));
  }
  // A rug.
  if (kind === 'apartment' || kind === 'office' || kind === 'boutique' || kind === 'diner' || kind === 'lantern' as InteriorKind) {
    add(0, D * 0.55, Math.min(1.6, W / 3), Math.min(1.4, D / 4), 0, 0.02, rng.pick(RUGS), 0, false);
  }
  switch (kind) {
    case 'apartment':
      // Kitchenette along the left wall, and a lamp.
      add(-W / 2 + 0.35, D - 2.2, 0.3, 0.9, 0, 0.95, 0xdedede);
      add(-W / 2 + 0.35, D - 2.2, 0.3, 0.9, 1.6, 2.2, 0xbfb7a8);
      add(W / 2 - 0.5, D * 0.5, 0.12, 0.12, 0, 1.6, 0xfff2cc, 0.8);
      break;
    case 'office': {
      // Rows of desks with glowing monitors.
      const d0 = Math.min(D * 0.55, D - 2.4) + 1.8;
      for (let d = d0; d < D - 1.2; d += 2.2) {
        for (const u of [-W / 4, W / 4]) {
          if (Math.abs(u) + 0.7 > W / 2 - 0.3) continue;
          add(u, d, 0.7, 0.35, 0, 0.75, 0xc9ada7);
          add(u, d + 0.15, 0.25, 0.03, 0.78, 1.15, 0x9fe8ff, 1.0, false);
        }
      }
      break;
    }
    case 'warehouse':
      // Tall shelving racks down one side.
      for (let d = 3.5; d < D - 1.5; d += 3) add(W / 2 - 0.5, d, 0.4, 1.1, 0, 3.4, 0x5c677d);
      break;
    case 'boutique':
      // Mannequins.
      for (const u of [-W / 6, W / 6]) add(u, D * 0.6, 0.18, 0.12, 0, 1.75, rng.pick([0xf8edeb, 0xd8e2dc, 0xffe5d9]));
      break;
    case 'club':
      // Coloured light strips on the walls.
      for (const side of [-1, 1]) add(side * (W / 2 - 0.04), D * 0.5, 0.02, D * 0.35, 2.6, 2.75, rng.pick([0x18f0ff, 0xff2fa8, 0xb44dff]), 1.4, false);
      break;
    case 'store':
      // A rack of magazines by the window.
      if (W > 6) add(W / 2 - 0.35, 1.1, 0.2, 0.5, 0, 1.3, 0xffbe0b);
      break;
  }
}

/** `withMachines` false: no machines by the front wall (the Strip's empty club, stripClub.ts). */
export function furnish(kind: InteriorKind, f: Frame, rng: Rng, building: number, base = 0, withMachines = true, staffDoor: number | null = null): FurnishResult {
  const solids: Solid[] = [];
  const W = f.width;
  const D = f.depth;
  const add = (u: number, d: number, hu: number, hd: number, y0: number, y1: number, color: number, glow = 0, collide = true) => {
    // Keep inside the room.
    hu = Math.min(hu, W / 2 - 0.05);
    hd = Math.min(hd, D / 2 - 0.05);
    u = Math.max(-W / 2 + hu + 0.02, Math.min(W / 2 - hu - 0.02, u));
    d = Math.max(hd + 0.02, Math.min(D - hd - 0.02, d));
    // The staff door in the back wall (floorPlan.ts): anything standing against the back wall in front of
    // it (a gun wall, the diner's bar) is cut short of it.
    if (staffDoor !== null && collide && y0 < 1.9 && d + hd > D - 1.5) {
      const a = staffDoor - 0.95;
      const b = staffDoor + 0.95;
      if (u - hu < b && u + hu > a) {
        const left = a - (u - hu);
        const right = u + hu - b;
        if (left < 0.25 && right < 0.25) return;
        if (left >= right) { hu = left / 2; u = a - hu; } else { hu = right / 2; u = b + hu; }
      }
    }
    solids.push({ box: localBox(f, u, d, hu, hd), minY: base + y0, maxY: base + y1, kind: 'furniture', building, color, glow, collide });
  };
  const back = D - 0.6;
  const counterD = Math.min(D * 0.55, D - 2.4);
  const facingOut = Math.atan2(-f.ix, -f.iz);
  const clerkPos = localPoint(f, 0, Math.min(counterD + 1.1, D - 0.6));
  const markerPos = localPoint(f, 0, Math.max(2.2, counterD - 1.2));
  let clerk: FurnishResult['clerk'] = null;
  // Floor rug / tiles accent (no collision).
  const counter = (color: number, len: number) => {
    add(0, counterD, Math.min(len, W / 2 - 1.2), 0.45, 0, 1.1, color);
    clerk = { x: clerkPos.x, z: clerkPos.z, facing: facingOut };
  };

  switch (kind) {
    case 'store': {
      counter(0xd9d4c7, 2.2);
      add(-W / 2 + 0.5, D * 0.5, 0.35, D * 0.4, 0, 2.2, 0xdff7ff, 0.9); // drinks fridges
      // Bottles lit up behind the fridge glass.
      for (let y = 0.35; y < 2.0; y += 0.42) {
        for (let d = D * 0.15; d < D * 0.85; d += 0.32) add(-W / 2 + 0.88, d, 0.04, 0.08, y, y + 0.28, [0xff3b5c, 0x2ec4b6, 0xffd166, 0x8ac926, 0x1982c4][Math.floor((d * 7 + y * 3) % 5)], 0.6, false);
      }
      const goods = [0xff5fb8, 0xffd166, 0x7fe0d3, 0xf94144, 0x90be6d, 0x577590, 0xf8961e, 0xffffff];
      for (let i = 0; i < 3; i++) {
        const u = W / 2 - 1.6 - i * 1.8;
        if (u < 1.4) break;
        const sd = Math.min(counterD - 0.6, D * 0.35);
        const sl = Math.max(0.6, D * 0.18);
        add(u, sd, 0.3, sl, 0, 1.6, 0xd6d0c4); // shelving unit
        // Packets, cans and boxes on three shelves, both faces.
        for (const face of [-1, 1]) {
          for (const y of [0.25, 0.75, 1.25]) {
            for (let d = sd - sl + 0.15; d < sd + sl - 0.1; d += 0.26) {
              const h = 0.16 + ((Math.floor(d * 13 + y * 7) % 3) * 0.06);
              add(u + face * 0.33, d, 0.05, 0.1, y, y + h, goods[Math.floor(d * 11 + y * 5 + i) % goods.length], 0, false);
            }
          }
        }
      }
      add(0, back, 1.4, 0.2, 2.6, 3.0, 0xff2fa8, 1.2, false); // neon sign
      break;
    }
    case 'bank': {
      counter(0x6b4f3a, W / 2);
      for (const u of [-W / 4, W / 4]) for (const d of [1.8, counterD - 1.6]) add(u, d, 0.35, 0.35, 0, CEILING, 0xe8e2d0);
      add(0, back, 1.1, 0.25, 0, 2.6, 0x9aa3ad, 0.15); // vault door
      add(0, back - 0.1, 0.35, 0.05, 1.1, 1.5, 0xffd166, 0.6, false); // vault wheel
      add(-W / 2 + 1, back - 0.3, 0.5, 0.3, 0, 1.4, 0x2c3e66); // safe deposit boxes
      break;
    }
    case 'gunstore': {
      counter(0x3a3a3a, 2.4);
      add(0, back, W / 2 - 0.4, 0.15, 1.0, 2.6, 0x5b4636); // gun wall (pegboard)
      // The whole range hung on the wall: long guns on top, handguns below.
      const cols = Math.max(3, Math.floor((W - 2) / 1.3));
      for (let i = 0; i < cols; i++) {
        const u = -W / 2 + 1.2 + i * ((W - 2.4) / Math.max(1, cols - 1));
        add(u, back - 0.2, 0.5, 0.04, 2.2, 2.32, 0x1b1b1f, 0, false); // rifle
        add(u - 0.25, back - 0.2, 0.08, 0.04, 2.0, 2.2, 0x3b2a1a, 0, false); // stock
        add(u, back - 0.2, 0.42, 0.04, 1.8, 1.9, i % 3 === 0 ? 0x4b5320 : 0x1b1b1f, 0, false); // shotgun / carbine
        add(u, back - 0.2, 0.14, 0.04, 1.35, 1.47, 0x2b2b30, 0, false); // pistol
        add(u + 0.06, back - 0.2, 0.04, 0.04, 1.2, 1.35, 0x2b2b30, 0, false); // grip
      }
      add(-W / 2 + 0.4, D * 0.4, 0.2, D * 0.25, 0, 1.8, 0x6b7f3a); // ammo shelf
      // Your gun locker (the same stash in every gun store).
      add(W / 2 - 0.35, D * 0.35, 0.3, 0.55, 0, 2.1, 0x24496b);
      add(W / 2 - 0.66, D * 0.35, 0.02, 0.45, 0.4, 1.9, 0x18f0ff, 0.9, false);
      for (const y of [0.3, 0.8, 1.3]) for (let d = D * 0.18; d < D * 0.62; d += 0.3) add(-W / 2 + 0.66, d, 0.06, 0.12, y, y + 0.18, [0x6b7f3a, 0xb08d57, 0x8d1c1c][Math.floor(d * 9 + y * 4) % 3], 0, false);
      // Glass display case under the counter top.
      add(0, counterD - 0.5, Math.min(2.2, W / 2 - 1.2), 0.04, 0.9, 1.05, 0x9fe8ff, 0.3, false);
      add(0, back, 1.0, 0.1, 2.8, 3.2, 0xff4b2b, 1.2, false);
      break;
    }
    case 'dealership': {
      counter(0xffffff, 1.6);
      add(-W / 4, D * 0.3, 1.6, 2.4, 0, 0.25, 0xcccccc, 0.3); // turntable podium
      add(W / 4, D * 0.3, 1.6, 2.4, 0, 0.25, 0xcccccc, 0.3);
      add(0, back, W / 2 - 0.5, 0.1, 2.4, 3.2, 0xff8a00, 1.0, false);
      break;
    }
    case 'hospital': {
      counter(0xffffff, 2.5);
      for (let i = 0; i < 3; i++) add(W / 2 - 1.2, 1.8 + i * 2.4, 0.9, 0.45, 0, 0.7, 0x7fe0d3); // waiting benches
      add(0, back, 1.0, 0.1, 2.6, 3.4, 0xff3355, 1.3, false); // red cross sign
      break;
    }
    case 'police': {
      counter(0x1e3a8a, 2.5);
      add(W / 2 - 0.8, back - 0.6, 0.6, 0.6, 0, 2.2, 0x6f7b85); // lockers
      add(0, back, 1.4, 0.1, 2.6, 3.2, 0x37b6ff, 1.2, false);
      break;
    }
    case 'diner': {
      add(0, back - 0.4, W / 2 - 0.6, 0.45, 0, 1.1, 0xff5fb8); // bar
      for (let i = 0; i < Math.floor((W - 2) / 1.2); i++) add(-W / 2 + 1.2 + i * 1.2, back - 1.4, 0.2, 0.2, 0, 0.75, 0xeeeeee); // stools
      for (const s of [-1, 1]) for (let j = 0; j < 2; j++) {
        const u = s * (W / 2 - 1.1);
        const d = 2.6 + j * 2.6;
        if (d > back - 2.4) continue;
        add(u, d, 0.7, 0.5, 0, 0.75, 0x7fe0d3); // booth tables
      }
      add(0, back, 2, 0.1, 2.9, 3.3, rng.pick([0x18f0ff, 0xff2fa8]), 1.4, false);
      break;
    }
    case 'club': {
      add(0, D * 0.5, Math.min(3, W / 2 - 1), Math.min(3, D / 2 - 1.5), 0, 0.04, 0xb44dff, 1.0, false); // dance floor
      add(0, back - 0.5, 1.4, 0.5, 0, 1.2, 0x111111); // DJ booth
      add(0, back - 0.5, 1.2, 0.3, 1.2, 1.35, 0x18f0ff, 1.5, false);
      add(-W / 2 + 0.5, D * 0.5, 0.4, D * 0.3, 0, 1.1, 0xff2fa8, 0.6); // bar
      break;
    }
    case 'office': {
      counter(0xdedede, 1.8);
      add(-W / 2 + 0.6, 1.4, 0.4, 0.4, 0, 1.4, 0x2e8b57); // plants
      add(W / 2 - 0.6, 1.4, 0.4, 0.4, 0, 1.4, 0x2e8b57);
      add(0, back, 1.0, 0.1, 0, 2.6, 0xb8c2cc, 0.2); // elevator doors
      for (let i = 0; i < 2; i++) add(W / 2 - 1.2, 3 + i * 1.6, 0.9, 0.35, 0, 0.6, 0x24324f); // lobby sofas
      break;
    }
    case 'apartment':
      // Homes are laid out room by room (floorPlan.ts) and furnished by the dressing pass (dressing.ts).
      break;
    case 'warehouse': {
      const n = 4 + rng.int(0, 4);
      for (let i = 0; i < n; i++) {
        const u = rng.range(-W / 2 + 1.5, W / 2 - 1.5);
        const d = rng.range(3.2, back - 1);
        if (Math.abs(u) < 1.6 && d < 5) continue;
        const h = rng.pick([1.2, 2.4, 3.6]);
        add(u, d, 0.6, 0.6, 0, h, rng.pick([0xa3533f, 0x5f6b5a, 0x9c8b6e, 0x3a5a8c]));
      }
      break;
    }
    case 'boutique': {
      counter(0xfff1c9, 1.4);
      for (let i = 0; i < 3; i++) {
        add(-W / 2 + 0.6, 1.8 + i * 1.8, 0.15, 0.7, 1.3, 1.4, 0xc9a7f5); // clothes rail
        for (let k = -3; k <= 3; k++) add(-W / 2 + 0.6, 1.8 + i * 1.8 + k * 0.19, 0.22, 0.04, 0.55, 1.28, [0xe63946, 0xf1faee, 0x457b9d, 0x1d3557, 0xf4a261, 0x2a9d8f][(k + 3 + i) % 6], 0, false);
      }
      for (let i = 0; i < 2; i++) add(W / 2 - 1.2, 2.4 + i * 2.6, 0.5, 0.5, 0, 0.9, 0xffffff); // display tables
      add(0, back, 1.2, 0.1, 2.7, 3.1, 0xffc59e, 1.0, false);
      break;
    }
  }
  if (kind !== 'apartment') {
    // Ceiling light panels (non-colliding, glow).
    for (let d = 2; d < D - 1; d += 4) add(0, d, Math.min(1.2, W / 4), 0.3, CEILING - 0.08, CEILING - 0.02, 0xfff6e0, 1.3, false);
    decorate(kind, W, D, add, new Rng((building * 7919 + 17) >>> 0));
  }
  // Machines by the front wall, either side of the door (clear of the doorway and the corner plants).
  const machines: Interactable[] = [];
  if (W > 6.4 && withMachines) {
    (MACHINES[kind] ?? []).forEach((m, i) => {
      if (!m) return;
      const u = (i === 0 ? -1 : 1) * (W / 2 - 1.6);
      const d = 0.4;
      const looks: Record<InteractKind, () => void> = {
        vending: () => {
          add(u, d, 0.42, 0.32, 0, 1.9, 0xc1121f);
          add(u, d + 0.33, 0.32, 0.01, 0.6, 1.7, 0xfff3b0, 1.0, false);
        },
        coffee: () => {
          add(u, d, 0.35, 0.3, 0, 0.9, 0x3a3a3a);
          add(u, d, 0.25, 0.22, 0.9, 1.5, 0x6f4e37);
          add(u, d + 0.23, 0.12, 0.01, 1.15, 1.35, 0x7dff9a, 1.0, false);
        },
        fountain: () => {
          add(u, d, 0.25, 0.2, 0, 0.95, 0xd9dde3);
          add(u, d + 0.05, 0.22, 0.17, 0.95, 1.0, 0x48cae4, 0.6, false);
        },
        atm: () => {
          add(u, d, 0.38, 0.3, 0, 1.65, 0x2b2d42);
          add(u, d + 0.31, 0.22, 0.01, 1.15, 1.45, 0x18f0ff, 1.0, false);
          add(u, d + 0.31, 0.3, 0.01, 1.55, 1.62, 0x2a9d8f, 1.0, false);
        },
        jukebox: () => {
          add(u, d, 0.45, 0.3, 0, 1.55, 0x5a189a);
          add(u, d + 0.31, 0.35, 0.01, 0.4, 1.45, 0xff9f1c, 1.2, false);
        },
        arcade: () => {
          add(u, d, 0.38, 0.38, 0, 1.8, 0x14213d);
          add(u, d + 0.39, 0.28, 0.01, 1.1, 1.55, 0x80ffdb, 1.3, false);
          add(u, d + 0.45, 0.3, 0.1, 0.95, 1.0, 0xe63946);
        },
      };
      looks[m]();
      const p = localPoint(f, u, d + 1.0);
      machines.push({ kind: m, x: p.x, z: p.z, y: base, building });
    });
  }

  const cameraMounts = [localPoint(f, -W / 2 + 0.4, 0.4), localPoint(f, W / 2 - 0.4, 0.4)];
  return { solids, machines, clerk, marker: markerPos, cameraMounts };
}

export function defaultInterior(district: string, rngPick: number): InteriorKind {
  switch (district) {
    case 'downtown': return rngPick < 0.75 ? 'office' : 'boutique';
    case 'lantern': return rngPick < 0.45 ? 'diner' : rngPick < 0.8 ? 'boutique' : 'apartment';
    case 'harbor': return 'warehouse';
    case 'heights': return rngPick < 0.85 ? 'apartment' : 'diner';
    case 'strip': return rngPick < 0.4 ? 'club' : rngPick < 0.75 ? 'diner' : 'boutique';
    case 'canals': return rngPick < 0.5 ? 'apartment' : rngPick < 0.7 ? 'diner' : rngPick < 0.85 ? 'boutique' : 'club';
    case 'westgate': return rngPick < 0.4 ? 'apartment' : rngPick < 0.6 ? 'diner' : rngPick < 0.85 ? 'office' : 'boutique';
    case 'palmcrest': return rngPick < 0.8 ? 'apartment' : 'boutique';
    default: return rngPick < 0.45 ? 'diner' : rngPick < 0.8 ? 'boutique' : 'apartment';
  }
}

/**
 * The extra furnishing of a civic landmark's big hall (on top of what `furnish` puts in): columns
 * down the hall, rows of benches (court, station, arena stands), kiosks in the mall, booths. All
 * clear of the door (|u| > 3 near the front wall).
 */
export function landmarkInterior(kind: 'cityhall' | 'courthouse' | 'station' | 'arena' | 'mall' | 'hospital', f: Frame, base: number, building: number): Solid[] {
  const out: Solid[] = [];
  const W = f.width;
  const D = f.depth;
  const add = (u: number, d: number, hu: number, hd: number, h: number, color: number, glow = 0) => {
    if (Math.abs(u) < 3 + hu && d < 6 + hd) return;
    if (Math.abs(u) + hu > W / 2 - 0.3 || d - hd < 0.3 || d + hd > D - 0.3) return;
    out.push({ box: localBox(f, u, d, hu, hd), minY: base, maxY: base + h, kind: 'furniture', building, color, glow, collide: true });
  };
  switch (kind) {
    case 'cityhall':
    case 'courthouse':
    case 'hospital':
      // Two rows of columns down the hall.
      for (let u = -W / 2 + 6; u < W / 2 - 4; u += 8) for (const d of [D * 0.3, D * 0.7]) add(u, d, 0.45, 0.45, CEILING, 0xe8e2d0);
      if (kind === 'courthouse') for (let k = 0; k < 4; k++) add(0, D * 0.4 + k * 1.6, 4, 0.3, 0.9, 0x6b4f3a); // the public benches
      break;
    case 'station':
      // Benches in the concourse and a row of ticket booths at the back.
      for (let u = -W / 2 + 8; u < W / 2 - 6; u += 10) for (const d of [D * 0.35, D * 0.5]) add(u, d, 2.2, 0.35, 0.8, 0x6b4f3a);
      for (let u = -12; u <= 12; u += 6) add(u, D - 1.5, 2, 1, 2.6, 0xb7c3c9, 0.3);
      break;
    case 'arena':
      // Stands round the floor: tiers stepping up towards the walls.
      for (let t = 0; t < 3; t++) {
        const h = 0.6 + t * 0.6;
        add(0, D - 1.5 - t * 1.5, W / 2 - 4 - t * 1.5, 0.7, h, 0x8a8f99);
        for (const s of [-1, 1]) add(s * (W / 2 - 1.5 - t * 1.5), D / 2 + 3, 0.7, D / 2 - 8, h, 0x8a8f99);
      }
      break;
    case 'mall':
      // Kiosks down the middle of the arcade.
      for (let d = 10; d < D - 6; d += 12) add(0, d, 1.6, 1.6, 2.2, 0xf2e6c9, 0.4);
      break;
  }
  return out;
}
