/**
 * The lighting zones of a building's rooms (render-only, pure: no Three.js).
 *
 * Every interior surface (interiorsHD.ts) and every person (roomLight.ts) is lit by the ceiling-light grid of
 * the room it is in: the room's world bounds, floor height, a code (door side, low home ceiling, no window
 * to the street) and its lamp kind. A building with a floor plan (world/floorPlan.ts) is one zone per room,
 * its lamp kind by the room's role (kitchen spots, a bathroom tube, a bedroom pendant...); a plain one-room
 * building is the whole interior, as before.
 */
import type { Building } from '../world/city';
import { WALL, type InteriorKind } from '../world/interiors';
import type { FloorPlan, PlanRect, RoomRole } from '../world/floorPlan';
import { innerRooms } from '../world/floorPlan';

/** Lamp kinds: the 12 interior kinds, then the rooms of a plan with their own look. */
export const KINDS: InteriorKind[] = ['store', 'bank', 'gunstore', 'dealership', 'hospital', 'police', 'diner', 'club', 'office', 'apartment', 'warehouse', 'boutique'];
export const K_KITCHEN = 12;
export const K_BATH = 13;
export const K_BEDROOM = 14;
export const K_HALL = 15;
export const K_BACK = 16;
/** Number of lamp kinds (the shaders' table sizes). */
export const LAMP_KINDS = 17;

const KIND_INDEX = new Map(KINDS.map((k, i) => [k, i]));
export const interiorKindIndex = (k: InteriorKind): number => KIND_INDEX.get(k) ?? 0;

const SIDE_INDEX = { 'x-': 0, 'x+': 1, 'z-': 2, 'z+': 3 } as const;

/** Lamp kind of a room by its role ('shop': the building's own kind). */
export function roleKind(role: RoomRole, building: InteriorKind): number {
  switch (role) {
    case 'kitchen': return K_KITCHEN;
    case 'bath': case 'wc': return K_BATH;
    case 'bedroom': return K_BEDROOM;
    case 'hall': case 'lobby': return K_HALL;
    case 'stock': case 'staff': case 'galley': return K_BACK;
    case 'office': return interiorKindIndex('office');
    case 'living': case 'study': return interiorKindIndex('apartment');
    default: return interiorKindIndex(building);
  }
}

/** Code bits (in roomB.y): door side 0..3, +4 a low (home) ceiling, +8 a room with no window to the street. */
export const CODE_LOW = 4;
export const CODE_INNER = 8;

export interface RoomZone {
  /** World bounds of the lamp grid (minX, minZ, maxX, maxZ). */
  a: [number, number, number, number];
  /** Floor height, code, lamp kind, seed (0..1). */
  b: [number, number, number, number];
}

/** World bounds of a rectangle in the building's frame. */
export function worldRect(b: Building, r: PlanRect): [number, number, number, number] {
  const f = b.frame;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const u of [r.u0, r.u1]) {
    for (const d of [r.d0, r.d1]) {
      const x = f.ox + f.ux * u + f.ix * d;
      const z = f.oz + f.uz * u + f.iz * d;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
  }
  return [x0, z0, x1, z1];
}

/** The part of room i the lamps light: the room less the rooms carved out of it (the biggest strip left). */
export function lampRect(plan: FloorPlan, i: number): PlanRect {
  let r: PlanRect = { ...plan.rooms[i] };
  for (const k of innerRooms(plan, i)) {
    const o = plan.rooms[k];
    if (o.u0 >= r.u1 || o.u1 <= r.u0 || o.d0 >= r.d1 || o.d1 <= r.d0) continue;
    const opts: PlanRect[] = [
      { ...r, u1: Math.min(r.u1, o.u0) },
      { ...r, u0: Math.max(r.u0, o.u1) },
      { ...r, d1: Math.min(r.d1, o.d0) },
      { ...r, d0: Math.max(r.d0, o.d1) },
    ];
    const area = (q: PlanRect) => Math.max(0, q.u1 - q.u0) * Math.max(0, q.d1 - q.d0);
    opts.sort((p, q) => area(q) - area(p));
    if (area(opts[0]) > 1) r = opts[0];
  }
  return r;
}

/** Whether a building is drawn room by room (its plan has walls). */
export const planned = (b: Building): boolean => b.plan.walls.length > 0;

/** The zones of a building: one per plan room (index = room index), or one for the whole interior. */
export function roomZones(b: Building, bi: number): RoomZone[] {
  const side = SIDE_INDEX[b.door.side];
  const seed0 = ((bi * 0.618034) % 1 + 1) % 1;
  const low = b.plan.ceiling < 3.9 ? CODE_LOW : 0;
  if (!planned(b)) {
    return [{ a: [b.box.minX + WALL, b.box.minZ + WALL, b.box.maxX - WALL, b.box.maxZ - WALL], b: [b.base, side + low, interiorKindIndex(b.interior), seed0] }];
  }
  return b.plan.rooms.map((r, i) => {
    const inner = r.d0 > 0.05 ? CODE_INNER : 0;
    const k = i === 0 && r.role === 'shop' ? interiorKindIndex(b.interior) : roleKind(r.role, b.interior);
    return { a: worldRect(b, lampRect(b.plan, i)), b: [b.base, side + low + inner, k, (r.seed % 1000) / 1000] };
  });
}
