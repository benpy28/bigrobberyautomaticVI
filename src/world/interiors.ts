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
import type { Rng } from '../core/rng';

export const WALL = 0.6;
export const CEILING = 4.2;
export const DOOR_WIDTH = 1.7; // wide enough for people, too narrow for any car
export const DOOR_HEIGHT = 2.7;

/** 'doorway' is an invisible plug in each door that only stops cars (bikes fit). */
export type SolidKind = 'wall' | 'core' | 'lintel' | 'furniture' | 'doorway';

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
export function shellSolids(box: AABB, side: Side, height: number, color: number, building: number, base = 0, groundMin = 0): Solid[] {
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
  if (height > CEILING) {
    out.push(s({ minX: box.minX + T, maxX: box.maxX - T, minZ: box.minZ + T, maxZ: box.maxZ - T }, CEILING, height, 'core'));
  }
  return out;
}

export interface FurnishResult {
  solids: Solid[];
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
export function furnish(kind: InteriorKind, f: Frame, rng: Rng, building: number, base = 0): FurnishResult {
  const solids: Solid[] = [];
  const W = f.width;
  const D = f.depth;
  const add = (u: number, d: number, hu: number, hd: number, y0: number, y1: number, color: number, glow = 0, collide = true) => {
    // Keep inside the room.
    hu = Math.min(hu, W / 2 - 0.05);
    hd = Math.min(hd, D / 2 - 0.05);
    u = Math.max(-W / 2 + hu + 0.02, Math.min(W / 2 - hu - 0.02, u));
    d = Math.max(hd + 0.02, Math.min(D - hd - 0.02, d));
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
      for (let i = 0; i < 3; i++) {
        const u = W / 2 - 1.6 - i * 1.8;
        if (u < 1.4) break;
        add(u, Math.min(counterD - 0.6, D * 0.35) , 0.3, Math.max(0.6, D * 0.18), 0, 1.6, rng.pick([0xff5fb8, 0xffd166, 0x7fe0d3]));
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
      add(0, back, W / 2 - 0.4, 0.15, 1.0, 2.6, 0x5b4636); // gun wall
      for (let i = 0; i < 5; i++) add(-W / 2 + 1.2 + i * ((W - 2.4) / 4), back - 0.2, 0.5, 0.05, 1.5 + (i % 2) * 0.5, 1.6 + (i % 2) * 0.5, 0x111111);
      add(-W / 2 + 0.4, D * 0.4, 0.2, D * 0.25, 0, 1.8, 0x6b7f3a); // ammo shelf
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
    case 'apartment': {
      add(-W / 4, D * 0.45, 1.0, 0.45, 0, 0.8, rng.pick([0xff7a6b, 0x5a8cff, 0x2ef2a0])); // sofa
      add(-W / 4, D * 0.45 - 1.5, 0.6, 0.4, 0, 0.45, 0x7c5a3a); // coffee table
      add(-W / 4, D * 0.45 + 1.6, 0.9, 0.1, 0.6, 1.3, 0x111111, 0.6); // tv
      add(W / 4, back - 1.2, 1.0, 1.1, 0, 0.6, 0xf9f0dc); // bed
      add(W / 2 - 0.4, 1.6, 0.3, 0.6, 0, 1.9, 0x7c5a3a); // shelf
      break;
    }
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
      for (let i = 0; i < 3; i++) add(-W / 2 + 0.6, 1.8 + i * 1.8, 0.15, 0.7, 1.3, 1.4, 0xc9a7f5); // clothes rails
      for (let i = 0; i < 2; i++) add(W / 2 - 1.2, 2.4 + i * 2.6, 0.5, 0.5, 0, 0.9, 0xffffff); // display tables
      add(0, back, 1.2, 0.1, 2.7, 3.1, 0xffc59e, 1.0, false);
      break;
    }
  }
  // Ceiling light panels (non-colliding, glow).
  for (let d = 2; d < D - 1; d += 4) add(0, d, Math.min(1.2, W / 4), 0.3, CEILING - 0.08, CEILING - 0.02, 0xfff6e0, 1.3, false);

  const cameraMounts = [localPoint(f, -W / 2 + 0.4, 0.4), localPoint(f, W / 2 - 0.4, 0.4)];
  return { solids, clerk, marker: markerPos, cameraMounts };
}

export function defaultInterior(district: string, rngPick: number): InteriorKind {
  switch (district) {
    case 'downtown': return rngPick < 0.75 ? 'office' : 'boutique';
    case 'lantern': return rngPick < 0.45 ? 'diner' : rngPick < 0.8 ? 'boutique' : 'apartment';
    case 'harbor': return 'warehouse';
    case 'heights': return rngPick < 0.85 ? 'apartment' : 'diner';
    case 'strip': return rngPick < 0.4 ? 'club' : rngPick < 0.75 ? 'diner' : 'boutique';
    default: return rngPick < 0.45 ? 'diner' : rngPick < 0.8 ? 'boutique' : 'apartment';
  }
}
