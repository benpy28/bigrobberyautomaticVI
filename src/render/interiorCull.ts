/**
 * Interiors seen from outside (renderer-only). Every room is a closed box whose only opening is its
 * front door (the facade's windows are drawn by the window shader, not glass), so from the street a
 * chunk of furnished rooms can only be seen through one of its doors. A chunk is drawn when the
 * camera is in (or right by) one of its buildings, or when one of its doors is in view with the
 * camera on its street side and not so far off to the side that the jambs close it; otherwise it is skipped (on Ultra the rooms of every chunk within 150 m
 * were drawn from the street: ~400 draw calls behind solid walls).
 *
 * A door in view can still be hidden behind other buildings (a chunk reaches round the block): with an
 * `OccluderGrid` (desktop) a door counts only if a line from the eye to it (its middle or either side)
 * clears every building footprint on the way. The grid holds only cells wholly inside a building, so an
 * alley or a gap never blocks: it can only fail to block (draw rooms that turn out hidden), never hide a
 * door that can be seen.
 *
 * Pure geometry on flat arrays (no allocation per test); tests/interiorCull.test.ts.
 */
import type * as THREE from 'three';
import { DOOR_HEIGHT, DOOR_WIDTH, WALL } from '../world/interiors';

/** Floats per door: x, z, outward normal nx, nz, centre height, radius of the opening's sphere. */
export const DOOR_STRIDE = 6;
/** Floats per room: minX, minZ, maxX, maxZ, top (roof height). */
export const ROOM_STRIDE = 5;
/** The camera within this (m) of a room's footprint counts as in it (doorways, walls, the near plane). */
export const ROOM_PAD = 1.5;
/** The camera may be this far (m) behind a door's plane and still look in (the wall is 0.6 m thick). */
export const DOOR_BEHIND = 0.25;
/** Slack (m) round the door's opening for the view test. */
const DOOR_SLACK = 0.4;
/**
 * The doorway is a 1.7 m gap in a 0.6 m wall: seen at a steep angle its jambs close it off (past ~70 deg
 * from straight on nothing of the room shows). The eye, `a` m out in front of the door and `b` m to the
 * side of its middle, can see in only while b <= JAMB_B + JAMB_K * a (the exact limit is w/2 + w a / WALL;
 * these are a little wider: an opening 0.1 m wider in a 0.55 m wall).
 */
export const JAMB_B = (DOOR_WIDTH + 0.1) / 2;
export const JAMB_K = (DOOR_WIDTH + 0.1) / (WALL - 0.05);

export interface InteriorDoors {
  doors: Float32Array;
  rooms: Float32Array;
}

/** Grid cells with no building. */
const NO_ROOF = -32768;
/** Lines of sight are traced this far out in front of a door (m), clear of its own wall. */
const DOOR_OUT = 0.8;

/**
 * Building footprints on a grid of `cell` m: each cell wholly inside a building holds its roof height
 * (quarter metres), the rest NO_ROOF. A line of sight is blocked where it passes a cell below the roof.
 */
export class OccluderGrid {
  readonly nx: number;
  readonly nz: number;
  private roof: Int16Array;
  constructor(
    buildings: readonly BuildingLike[],
    readonly minX: number,
    readonly minZ: number,
    maxX: number,
    maxZ: number,
    readonly cell = 2,
  ) {
    this.nx = Math.max(1, Math.ceil((maxX - minX) / cell));
    this.nz = Math.max(1, Math.ceil((maxZ - minZ) / cell));
    this.roof = new Int16Array(this.nx * this.nz).fill(NO_ROOF);
    for (const b of buildings) {
      // cells wholly inside the footprint
      const i0 = Math.max(0, Math.ceil((b.box.minX - minX) / cell));
      const i1 = Math.min(this.nx, Math.floor((b.box.maxX - minX) / cell));
      const j0 = Math.max(0, Math.ceil((b.box.minZ - minZ) / cell));
      const j1 = Math.min(this.nz, Math.floor((b.box.maxZ - minZ) / cell));
      const top = Math.min(32000, Math.floor((b.base + b.height) * 4));
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        const k = j * this.nx + i;
        if (top > this.roof[k]) this.roof[k] = top;
      }
    }
  }

  /** Roof height (m) of the cell under (x, z), or -Infinity. */
  roofAt(x: number, z: number): number {
    const i = Math.floor((x - this.minX) / this.cell);
    const j = Math.floor((z - this.minZ) / this.cell);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -Infinity;
    const r = this.roof[j * this.nx + i];
    return r === NO_ROOF ? -Infinity : r / 4;
  }

  /** Does the segment pass no building below its roof? Sampled every half cell (a miss only ever says clear). */
  clear(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const n = Math.floor(len / (this.cell * 0.5));
    const inv = 1 / this.cell;
    const roof = this.roof;
    const nx = this.nx;
    for (let s = 1; s < n; s++) {
      const t = s / n;
      const i = Math.floor((x0 + dx * t - this.minX) * inv);
      const j = Math.floor((z0 + dz * t - this.minZ) * inv);
      if (i < 0 || j < 0 || i >= nx || j >= this.nz) continue;
      const r = roof[j * nx + i];
      if (r !== NO_ROOF && (y0 + dy * t) * 4 < r) return false;
    }
    return true;
  }
}

interface BuildingLike {
  box: { minX: number; minZ: number; maxX: number; maxZ: number };
  base: number;
  height: number;
  door: { x: number; z: number; facing: number };
}

/** The doors and rooms of these buildings, packed for `interiorSeen`. */
export function packDoors(buildings: readonly BuildingLike[]): InteriorDoors {
  const doors = new Float32Array(buildings.length * DOOR_STRIDE);
  const rooms = new Float32Array(buildings.length * ROOM_STRIDE);
  const r = Math.hypot(DOOR_WIDTH / 2, DOOR_HEIGHT / 2) + DOOR_SLACK;
  buildings.forEach((b, i) => {
    const o = i * DOOR_STRIDE;
    doors[o] = b.door.x;
    doors[o + 1] = b.door.z;
    doors[o + 2] = Math.sin(b.door.facing);
    doors[o + 3] = Math.cos(b.door.facing);
    doors[o + 4] = b.base + DOOR_HEIGHT / 2;
    doors[o + 5] = r;
    const q = i * ROOM_STRIDE;
    rooms[q] = b.box.minX;
    rooms[q + 1] = b.box.minZ;
    rooms[q + 2] = b.box.maxX;
    rooms[q + 3] = b.box.maxZ;
    rooms[q + 4] = b.base + b.height;
  });
  return { doors, rooms };
}

/** Is the eye in (or within ROOM_PAD of) one of the rooms, below its roof? */
export function eyeInRoom(d: InteriorDoors, ex: number, ey: number, ez: number): boolean {
  const r = d.rooms;
  for (let q = 0; q < r.length; q += ROOM_STRIDE) {
    if (ex > r[q] - ROOM_PAD && ex < r[q + 2] + ROOM_PAD && ez > r[q + 1] - ROOM_PAD && ez < r[q + 3] + ROOM_PAD && ey < r[q + 4] + ROOM_PAD) return true;
  }
  return false;
}

/** Scratch sphere-like for the frustum test (three's Frustum.intersectsSphere reads center and radius). */
const probe = { center: { x: 0, y: 0, z: 0 }, radius: 0 };

/**
 * Can anything of these rooms be seen from the eye: the eye is in one of them, or one of their doors is
 * within `maxDist`, faces the eye and is in the view frustum.
 */
export function interiorSeen(d: InteriorDoors, ex: number, ey: number, ez: number, maxDist: number, frustum: THREE.Frustum, occ: OccluderGrid | null = null): boolean {
  if (eyeInRoom(d, ex, ey, ez)) return true;
  // Inside a building (another chunk's) every line out starts in its walls: no occlusion test from there.
  if (occ && ey < occ.roofAt(ex, ez)) occ = null;
  const a = d.doors;
  const m2 = maxDist * maxDist;
  for (let o = 0; o < a.length; o += DOOR_STRIDE) {
    const dx = ex - a[o];
    const dz = ez - a[o + 1];
    // Behind the door's plane: only the wall is seen from there.
    const front = dx * a[o + 2] + dz * a[o + 3];
    if (front < -DOOR_BEHIND) continue;
    if (dx * dx + dz * dz > m2) continue;
    // Too far to the side: the jambs hide the room (along a street, most doors are seen like this).
    const side = Math.abs(dz * a[o + 2] - dx * a[o + 3]);
    if (side > JAMB_B + JAMB_K * Math.max(0, front)) continue;
    probe.center.x = a[o];
    probe.center.y = a[o + 4];
    probe.center.z = a[o + 1];
    probe.radius = a[o + 5];
    if (!frustum.intersectsSphere(probe as unknown as THREE.Sphere)) continue;
    if (!occ || doorClear(occ, a, o, ex, ey, ez)) return true;
  }
  return false;
}

/** A line of sight from the eye to the door's middle or either side (just out in front of it). */
function doorClear(occ: OccluderGrid, a: Float32Array, o: number, ex: number, ey: number, ez: number): boolean {
  const nx = a[o + 2];
  const nz = a[o + 3];
  const x = a[o] + nx * DOOR_OUT;
  const z = a[o + 1] + nz * DOOR_OUT;
  const y = a[o + 4];
  if (occ.clear(ex, ey, ez, x, y, z)) return true;
  // the door's sides (the tangent is the normal turned a quarter)
  const w = DOOR_WIDTH / 2 + DOOR_SLACK;
  return occ.clear(ex, ey, ez, x - nz * w, y, z + nx * w) || occ.clear(ex, ey, ez, x + nz * w, y, z - nx * w);
}
