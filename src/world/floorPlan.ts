/**
 * Floor plans: the ground floor of every building split into believable rooms (pure, deterministic).
 *
 * Coordinates are the building's room frame (interiors.ts `Frame`): u along the front wall (-W/2..W/2),
 * d inward from it (0..D); the front door is at (0, 0). A plan is a list of rooms (their clear floor, the
 * inner faces of the walls round them), partition walls (boxes, door gaps already cut out, with a lintel
 * over each opening) and the doors between rooms (open gaps, or closed doors drawn on a wall: other flats).
 *
 * - Homes (`apartment`): a studio, a row of rooms one behind the other (narrow canal houses), or a hall
 *   with rooms off it and the living room behind; a kitchen, a bedroom (the double bed), a bathroom, a study
 *   or second bedroom when there is room. A big footprint gets a shared entrance lobby (mailboxes, stairs,
 *   a lift, the doors of the other flats, closed) with one flat behind it; the rest of the footprint is
 *   sealed off (other flats).
 * - Shops, diners, clubs, offices, gun stores, warehouses: the shop floor at the front (capped to a
 *   believable size; the rest sealed off as the neighbouring units), and behind a staff door a back strip:
 *   a stock room / kitchen / bar store with a WC in its corner and an office or staff room beside it.
 * - Banks, the hospital, police stations, dealerships, the civic halls: one room, as before.
 *
 * Rooms[0] is always the room the front door opens into and is symmetric about u = 0 (its sub-frame,
 * `roomFrame`, is what the game's old room maths now runs in). The plan has its own Rng (seeded per
 * building by the city, never the main stream). Walls become sim solids (kind 'partition': they block
 * people, rounds and sight like walls); every room is reachable from the front door through the doors
 * (tests/floorPlan.test.ts).
 */
import { Rng } from '../core/rng';
import type { Frame, InteriorKind } from './interiors';

/** Partition thickness (m). */
export const PART = 0.12;
/** An interior door opening (m): wide enough for anyone (and the foot routing's 0.4 m body). */
export const DOOR_IN = 0.95;
/** Interior door opening height (the lintel above it). */
export const DOOR_IN_H = 2.1;
/** Ceiling height in homes (shops, offices and halls keep the old 4.2 m). */
export const HOME_CEILING = 3.0;
/** The shop / office / hall ceiling (interiors.ts CEILING, repeated here to keep this file free of imports). */
const TALL_CEILING = 4.2;

export type RoomRole =
  | 'shop' // the shop floor / the whole room
  | 'lobby' | 'hall' | 'living' | 'kitchen' | 'bedroom' | 'study' | 'bath'
  | 'stock' | 'wc' | 'staff' | 'office' | 'galley';

export interface PlanRect { u0: number; u1: number; d0: number; d1: number }

export interface PlanRoom extends PlanRect {
  role: RoomRole;
  /** Per-room variation (paint, wallpaper, flooring, art) for the renderers. */
  seed: number;
  /** A home's living room with the kitchen along one of its walls (open plan, no kitchen room). */
  kitchenette?: boolean;
}

/** A wall box (local rectangle) from y0 to y1 above the floor. */
export interface PlanWall extends PlanRect { y0: number; y1: number }

export interface PlanDoor {
  /** Centre of the opening (on the wall's centre line). */
  u: number;
  d: number;
  /** The wall runs along u (the door is passed going along d); else it runs along d. */
  alongU: boolean;
  /** Opening width. */
  w: number;
  /** Lintel height (top of the opening). */
  h: number;
  /** A closed door drawn on the wall (another flat, a riser cupboard): no opening. */
  closed: boolean;
  /** Rooms either side (index; -1: sealed / outside). `a` is on the -d (or -u) side. */
  a: number;
  b: number;
}

export interface Spot { u: number; d: number }

/** Where the double bed goes: footprint centre, its width and length, and which way its foot points. */
export interface BedSpot { u: number; d: number; w: number; len: number; face: 'door' | 'back' | 'left' | 'right'; room: number }

export interface FloorPlan {
  rooms: PlanRoom[];
  walls: PlanWall[];
  doors: PlanDoor[];
  /** Ceiling height over the floor. */
  ceiling: number;
  /** Homes: the bed, where you stand to sleep, the safe, where a resident waits. */
  bed: BedSpot | null;
  bedSide: Spot | null;
  safe: Spot | null;
  home: Spot | null;
  /** Shops: the staff door in the shop floor's back wall (u), if there's a back strip. */
  staffDoor: number | null;
}

/** The largest shop floor (m) before the rest of a footprint is walled off as the units next door. */
const SHOP_CAP: Partial<Record<InteriorKind, { w: number; d: number }>> = {
  store: { w: 22, d: 26 },
  boutique: { w: 18, d: 24 },
  diner: { w: 22, d: 26 },
  club: { w: 26, d: 30 },
  office: { w: 24, d: 26 },
  gunstore: { w: 20, d: 24 },
  warehouse: { w: 48, d: 48 },
};

/** The back strip's rooms by kind: the hub (staff door into it, a WC in its corner) and the room beside it. */
const BACK: Partial<Record<InteriorKind, [RoomRole, RoomRole]>> = {
  store: ['stock', 'staff'],
  boutique: ['stock', 'office'],
  diner: ['galley', 'stock'],
  club: ['stock', 'office'],
  office: ['staff', 'office'],
  gunstore: ['stock', 'office'],
  warehouse: ['staff', 'office'],
};

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

class Builder {
  rooms: PlanRoom[] = [];
  /** Wall centre-line segments before the doors are cut: rect + its openings. */
  private raw: { r: PlanRect; alongU: boolean; gaps: { c: number; w: number; h: number }[] }[] = [];
  doors: PlanDoor[] = [];
  constructor(readonly ceiling: number, readonly rng: Rng) {}
  room(role: RoomRole, r: PlanRect, extra: Partial<PlanRoom> = {}): number {
    this.rooms.push({ role, u0: r.u0, u1: r.u1, d0: r.d0, d1: r.d1, seed: this.rng.int(0, 0x7fffffff), ...extra });
    return this.rooms.length - 1;
  }
  /** A wall running along u at depth d (centre line), from u0 to u1. */
  across(d: number, u0: number, u1: number): void {
    if (u1 - u0 > 0.05) this.raw.push({ r: { u0, u1, d0: d - PART / 2, d1: d + PART / 2 }, alongU: true, gaps: [] });
  }
  /** A wall running along d at u (centre line), from d0 to d1. */
  along(u: number, d0: number, d1: number): void {
    if (d1 - d0 > 0.05) this.raw.push({ r: { u0: u - PART / 2, u1: u + PART / 2, d0, d1 }, alongU: false, gaps: [] });
  }
  /** An opening (or a closed door) in the wall through (u, d). */
  door(u: number, d: number, w = DOOR_IN, opts: { closed?: boolean; h?: number } = {}): void {
    const h = opts.h ?? DOOR_IN_H;
    for (const s of this.raw) {
      const r = s.r;
      if (u < r.u0 - 0.02 || u > r.u1 + 0.02 || d < r.d0 - 0.02 || d > r.d1 + 0.02) continue;
      const c = s.alongU ? u : d;
      const lo = s.alongU ? r.u0 : r.d0;
      const hi = s.alongU ? r.u1 : r.d1;
      const ww = Math.min(w, hi - lo - 0.1);
      const cc = clamp(c, lo + ww / 2 + 0.05, hi - ww / 2 - 0.05);
      if (!opts.closed) s.gaps.push({ c: cc, w: ww, h });
      this.doors.push({ u: s.alongU ? cc : (r.u0 + r.u1) / 2, d: s.alongU ? (r.d0 + r.d1) / 2 : cc, alongU: s.alongU, w: ww, h, closed: !!opts.closed, a: -1, b: -1 });
      return;
    }
  }
  finish(extra: Omit<FloorPlan, 'rooms' | 'walls' | 'doors' | 'ceiling'>): FloorPlan {
    const walls: PlanWall[] = [];
    for (const s of this.raw) {
      const r = s.r;
      const lo = s.alongU ? r.u0 : r.d0;
      const hi = s.alongU ? r.u1 : r.d1;
      const gaps = [...s.gaps].sort((a, b) => a.c - b.c);
      let at = lo;
      const seg = (a: number, b: number, y0: number, y1: number) => {
        if (b - a < 0.02 || y1 - y0 < 0.02) return;
        walls.push(s.alongU ? { u0: a, u1: b, d0: r.d0, d1: r.d1, y0, y1 } : { u0: r.u0, u1: r.u1, d0: a, d1: b, y0, y1 });
      };
      for (const g of gaps) {
        seg(at, g.c - g.w / 2, 0, this.ceiling);
        seg(g.c - g.w / 2, g.c + g.w / 2, g.h, this.ceiling);
        at = g.c + g.w / 2;
      }
      seg(at, hi, 0, this.ceiling);
    }
    const rooms = this.rooms;
    for (const dr of this.doors) {
      const off = PART / 2 + 0.3;
      dr.a = roomIndexAt(rooms, dr.alongU ? dr.u : dr.u - off, dr.alongU ? dr.d - off : dr.d);
      dr.b = roomIndexAt(rooms, dr.alongU ? dr.u : dr.u + off, dr.alongU ? dr.d + off : dr.d);
    }
    return { rooms, walls, doors: this.doors, ceiling: this.ceiling, ...extra };
  }
}

/** The smallest room holding (u, d): a shower room or WC carved out of a corner of a bigger room wins. */
function roomIndexAt(rooms: readonly PlanRect[], u: number, d: number, pad = 0): number {
  let best = -1;
  let area = Infinity;
  for (let i = 0; i < rooms.length; i++) {
    const r = rooms[i];
    if (u < r.u0 - pad || u > r.u1 + pad || d < r.d0 - pad || d > r.d1 + pad) continue;
    const a = (r.u1 - r.u0) * (r.d1 - r.d0);
    if (a < area) { area = a; best = i; }
  }
  return best;
}

/** Rooms carved out of room i (smaller rooms inside its rectangle). */
export function innerRooms(plan: FloorPlan, i: number): number[] {
  const r = plan.rooms[i];
  const out: number[] = [];
  const a = (r.u1 - r.u0) * (r.d1 - r.d0);
  plan.rooms.forEach((o, k) => {
    if (k === i || (o.u1 - o.u0) * (o.d1 - o.d0) >= a) return;
    if (o.u0 >= r.u0 - 0.01 && o.u1 <= r.u1 + 0.01 && o.d0 >= r.d0 - 0.01 && o.d1 <= r.d1 + 0.01) out.push(k);
  });
  return out;
}

/** The walls of the rooms carved out of room i, as rectangles (their footprint plus the partition). */
export function innerBlocks(plan: FloorPlan, i: number): PlanRect[] {
  return innerRooms(plan, i).map((k) => {
    const o = plan.rooms[k];
    return { u0: o.u0 - PART, u1: o.u1 + PART, d0: o.d0 - PART, d1: o.d1 + PART };
  });
}

/** The room holding (u, d) (a point in a doorway counts for the nearest room), or -1. */
export function roomAt(plan: FloorPlan, u: number, d: number): number {
  const i = roomIndexAt(plan.rooms, u, d);
  if (i >= 0) return i;
  return roomIndexAt(plan.rooms, u, d, PART + 0.05);
}

/** One room: the whole interior (banks, halls, the hospital...). */
function single(W: number, D: number, ceiling: number, rng: Rng): FloorPlan {
  const b = new Builder(ceiling, rng);
  b.room('shop', { u0: -W / 2, u1: W / 2, d0: 0, d1: D });
  return b.finish({ bed: null, bedSide: null, safe: null, home: null, staffDoor: null });
}

/**
 * The floor plan of a building's ground floor. `open`: one room whatever the kind (civic halls, the Strip's
 * club). W, D: the interior's width and depth (frame width / depth).
 */
export function planFloor(kind: InteriorKind, W: number, D: number, seed: number, open = false): FloorPlan {
  const rng = new Rng(seed);
  if (open) return single(W, D, TALL_CEILING, rng);
  if (kind === 'apartment') return planHome(W, D, rng);
  if (SHOP_CAP[kind]) return planShop(kind, W, D, rng);
  return single(W, D, TALL_CEILING, rng);
}

// ------------------------------------------------------------------------------------------- shops

function planShop(kind: InteriorKind, W: number, D: number, rng: Rng): FloorPlan {
  const b = new Builder(TALL_CEILING, rng);
  const cap = SHOP_CAP[kind]!;
  const T = PART;
  // The unit: capped, centred on the door; the rest of the footprint walled off.
  let u0 = -W / 2;
  let u1 = W / 2;
  let d1 = D;
  if (W > cap.w + 3) {
    const fw = cap.w - rng.range(0, 3);
    u0 = -fw / 2;
    u1 = fw / 2;
  }
  if (D > cap.d + 3) d1 = cap.d - rng.range(0, 3);
  const sealSide = u1 < W / 2 - 0.01;
  const sealBack = d1 < D - 0.01;
  if (sealBack) b.across(d1 + T / 2, u0 - (sealSide ? T : 0), u1 + (sealSide ? T : 0));
  if (sealSide) {
    b.along(u0 - T / 2, 0, d1 + (sealBack ? T : 0));
    b.along(u1 + T / 2, 0, d1 + (sealBack ? T : 0));
  }
  const fw = u1 - u0;
  const fd = d1;
  const roles = BACK[kind]!;
  // A back strip only where the shop floor stays a sensible size in front of it.
  const strip = fd >= 10.5 && fw >= 5.6 ? clamp(fd * 0.26, 3.2, 6.0) : 0;
  if (!strip) {
    b.room('shop', { u0, u1, d0: 0, d1 });
    return b.finish({ bed: null, bedSide: null, safe: { u: u0 + 0.9, d: d1 - 0.9 }, home: null, staffDoor: null });
  }
  const t = d1 - strip - T / 2; // the shop floor's back wall (centre line)
  b.room('shop', { u0, u1, d0: 0, d1: t - T / 2 });
  b.across(t, u0, u1);
  // The staff door: behind the counter, near one side (the store's drinks fridges run down the left wall).
  const s = kind === 'store' ? 1 : rng.chance(0.5) ? 1 : -1;
  const doorU = s * (fw / 2 - Math.min(1.7, fw * 0.2));
  b.door(doorU, t, DOOR_IN);
  const sd0 = t + T / 2;
  // Split the strip: the hub at the staff door's end, the other room beside it (wide units).
  const hubW = fw >= 7.5 ? clamp(fw * 0.55, 3.6, fw - 3.0) : fw;
  const outer = s > 0 ? u1 : u0; // the side wall at the staff door's end
  const hubInner = outer - s * hubW; // the hub's inner wall face
  const hub = s > 0 ? { u0: hubInner, u1, d0: sd0, d1 } : { u0, u1: hubInner, d0: sd0, d1 };
  let safe: Spot;
  if (hubW < fw) {
    const wu = hubInner - s * T / 2;
    b.along(wu, sd0, d1);
    b.door(wu, sd0 + Math.min(1.0, strip / 2), DOOR_IN);
    const other = s > 0 ? { u0, u1: wu - T / 2, d0: sd0, d1 } : { u0: wu + T / 2, u1, d0: sd0, d1 };
    b.room(roles[0], hub);
    b.room(roles[1], other);
    // The safe in the office (or the room beside the hub), in its back corner away from the door.
    const far = s > 0 ? other.u0 + 0.55 : other.u1 - 0.55;
    safe = { u: far, d: d1 - 0.55 };
  } else {
    b.room(roles[0], hub);
    safe = { u: s > 0 ? hub.u0 + 0.55 : hub.u1 - 0.55, d: d1 - 0.55 };
  }
  // A WC in the hub's back corner at the outer wall, its door facing into the hub.
  if (hubW >= 3.4 && strip >= 3.0) {
    const ww = 1.5;
    const wd = 1.9;
    const wcIn = outer - s * ww; // inner face of the WC
    const wcFront = d1 - wd;
    b.across(wcFront - T / 2, Math.min(outer, wcIn - s * T), Math.max(outer, wcIn - s * T));
    b.along(wcIn - s * T / 2, wcFront - T, d1);
    b.door(wcIn - s * T / 2, d1 - wd / 2, 0.9);
    // Carved out of the hub's corner (rooms are rectangles: roomAt picks the smallest one holding a point).
    b.room('wc', s > 0 ? { u0: wcIn, u1: outer, d0: wcFront, d1 } : { u0: outer, u1: wcIn, d0: wcFront, d1 });
  }
  return b.finish({ bed: null, bedSide: null, safe, home: null, staffDoor: doorU });
}

// ------------------------------------------------------------------------------------------- homes

function planHome(W: number, D: number, rng: Rng): FloorPlan {
  const b = new Builder(HOME_CEILING, rng);
  const T = PART;
  let R: PlanRect = { u0: -W / 2, u1: W / 2, d0: 0, d1: D };
  const big = (W > 13.5 || D > 18) && D >= 9.5;
  if (!big && W > 13.5) {
    // A wide, shallow footprint: a row of homes; this one is the middle, the rest walled off.
    const fw = Math.min(W, 9.5 + rng.range(0, 3.5));
    b.along(-fw / 2 - T / 2, 0, D);
    b.along(fw / 2 + T / 2, 0, D);
    R = { u0: -fw / 2, u1: fw / 2, d0: 0, d1: D };
  }
  if (big) {
    // The shared entrance lobby across the front, the flat behind it, the rest sealed (other flats).
    const lw = Math.min(W, 11 + rng.range(0, 3));
    const ld = 3.4;
    const sealL = lw < W - 0.3;
    const lu0 = sealL ? -lw / 2 : -W / 2;
    const lu1 = sealL ? lw / 2 : W / 2;
    b.room('lobby', { u0: lu0, u1: lu1, d0: 0, d1: ld });
    if (sealL) {
      b.along(lu0 - T / 2, 0, ld + T);
      b.along(lu1 + T / 2, 0, ld + T);
    }
    b.across(ld + T / 2, lu0 - (sealL ? T : 0), lu1 + (sealL ? T : 0));
    b.door(0, ld + T / 2, DOOR_IN);
    // The other flats' doors along the lobby's back wall (closed).
    if (lu1 - lu0 >= 7.4) for (const e of [-1, 1]) b.door(e * ((lu1 - lu0) / 2 - 2.0), ld + T / 2, 0.9, { closed: true });
    const fw = Math.min(lu1 - lu0, 8.5 + rng.range(0, 3.5));
    const fd0 = ld + T;
    const fd = Math.min(D - fd0, 10 + rng.range(0, 4));
    const sealF = fw < lu1 - lu0 - 0.3;
    const sealB = fd0 + fd < D - 0.3;
    const fu0 = sealF ? -fw / 2 : lu0;
    const fu1 = sealF ? fw / 2 : lu1;
    if (sealF) {
      b.along(fu0 - T / 2, fd0, fd0 + fd + (sealB ? T : 0));
      b.along(fu1 + T / 2, fd0, fd0 + fd + (sealB ? T : 0));
    }
    if (sealB) b.across(fd0 + fd + T / 2, fu0 - (sealF ? T : 0), fu1 + (sealF ? T : 0));
    R = { u0: fu0, u1: fu1, d0: fd0, d1: fd0 + fd };
  }
  flat(b, R, rng);
  return homeSpots(b, rng);
}

/** Lay out one flat in R, entered at (0, R.d0). */
function flat(b: Builder, R: PlanRect, rng: Rng): void {
  const T = PART;
  const Rw = R.u1 - R.u0;
  const Rd = R.d1 - R.d0;
  const m = rng.chance(0.5) ? 1 : -1; // mirror
  if (Rd < 7.5 && Rw >= 9.2) {
    wideFlat(b, R, m);
    return;
  }
  if (Rw * Rd < 30 || Rd < 5.6 || Rw < 3.6) {
    studio(b, R, m);
    return;
  }
  if (Rw >= 6.8) {
    let Fb = clamp(Rd * 0.45, 3.2, 5.8);
    if (Rd - Fb - T < 3.4) Fb = Rd - T - 3.4;
    if (Fb >= 3.0) {
      hallFlat(b, R, Fb, m, rng);
      return;
    }
  }
  seriesFlat(b, R, m, rng);
}

/** Wide and shallow: the living room at the door, the bedroom on one side, the kitchen and bathroom on the other. */
function wideFlat(b: Builder, R: PlanRect, m: number): void {
  const T = PART;
  const Rw = R.u1 - R.u0;
  const Rd = R.d1 - R.d0;
  const lw = clamp(Rw * 0.42, 3.4, 5.5);
  const side = (Rw - lw) / 2 - T; // each side room's width
  const withKitchen = Rd >= 5.2 && side >= 2.4;
  b.room('living', { u0: -lw / 2, u1: lw / 2, d0: R.d0, d1: R.d1 }, { kitchenette: !withKitchen });
  const wb = m * (lw / 2 + T / 2); // the bedroom's wall
  const wo = -wb; // the other side's
  b.along(wb, R.d0, R.d1);
  b.along(wo, R.d0, R.d1);
  const bedR = m > 0 ? { u0: lw / 2 + T, u1: R.u1, d0: R.d0, d1: R.d1 } : { u0: R.u0, u1: -lw / 2 - T, d0: R.d0, d1: R.d1 };
  const oth = m > 0 ? { u0: R.u0, u1: -lw / 2 - T, d0: R.d0, d1: R.d1 } : { u0: lw / 2 + T, u1: R.u1, d0: R.d0, d1: R.d1 };
  b.room('bedroom', bedR);
  b.door(wb, R.d1 - 1.1, DOOR_IN);
  if (withKitchen) {
    const kd = R.d1 - 2.2 - T / 2; // the wall between the kitchen (front) and the bathroom (back)
    b.across(kd, oth.u0, oth.u1);
    b.room('kitchen', { ...oth, d1: kd - T / 2 });
    b.room('bath', { ...oth, d0: kd + T / 2 });
    b.door(wo, R.d0 + Math.max(1.0, (kd - R.d0) * 0.55), DOOR_IN);
    b.door(wo, (kd + R.d1) / 2, DOOR_IN);
  } else {
    b.room('bath', oth);
    b.door(wo, R.d1 - 1.1, DOOR_IN);
  }
}

/** One room (the bed in it) and a shower room in a back corner. */
function studio(b: Builder, R: PlanRect, m: number): void {
  const T = PART;
  const Rw = R.u1 - R.u0;
  const Rd = R.d1 - R.d0;
  if (Rw >= 3.6 && Rd >= 5.0) {
    const bw = Math.min(2.0, Rw * 0.45);
    const bd = 1.8;
    const outer = m > 0 ? R.u1 : R.u0;
    const inner = outer - m * bw;
    const front = R.d1 - bd;
    b.room('living', R, { kitchenette: true });
    b.across(front - T / 2, m > 0 ? inner - T : outer, m > 0 ? outer : inner + T);
    b.along(inner - m * T / 2, front - T, R.d1);
    b.door((inner + outer) / 2, front - T / 2, 0.9);
    // Carved out of the living room's back corner.
    b.room('bath', m > 0 ? { u0: inner, u1: outer, d0: front, d1: R.d1 } : { u0: outer, u1: inner, d0: front, d1: R.d1 });
    return;
  }
  b.room('living', R, { kitchenette: true });
}

/** Narrow houses: living room at the front, kitchen, then the bedroom and bathroom at the back. */
function seriesFlat(b: Builder, R: PlanRect, m: number, rng: Rng): void {
  const T = PART;
  const Rw = R.u1 - R.u0;
  const Rd = R.d1 - R.d0;
  const L = clamp(Rd * 0.38, 3.4, 5.4);
  const rest = Rd - L - T;
  const w1 = R.d0 + L + T / 2;
  if (rest < 2.8) {
    studio(b, R, m);
    return;
  }
  b.room('living', { ...R, d1: w1 - T / 2 }, { kitchenette: rest < 6 });
  b.across(w1, R.u0, R.u1);
  if (rest < 6) {
    // Living room, then the bedroom with a shower room in its corner by the door wall.
    b.door(m * (Rw / 2 - 0.85), w1, DOOR_IN);
    const bed = { ...R, d0: w1 + T / 2 };
    if (Rw >= 3.6 && rest >= 3.6) {
      const bw = Math.min(1.9, Rw * 0.42);
      const bd = 1.8;
      const outer = -m > 0 ? R.u1 : R.u0; // the far side from the door
      const inner = outer + m * bw;
      b.along(inner + m * T / 2, bed.d0, bed.d0 + bd + T);
      b.across(bed.d0 + bd + T / 2, Math.min(outer, inner + m * T), Math.max(outer, inner + m * T));
      b.door((inner + outer) / 2, bed.d0 + bd + T / 2, 0.9);
      b.room('bath', m > 0 ? { u0: outer, u1: inner, d0: bed.d0, d1: bed.d0 + bd } : { u0: inner, u1: outer, d0: bed.d0, d1: bed.d0 + bd });
    }
    b.room('bedroom', bed);
    return;
  }
  // An open kitchen behind the living room (a wide opening), then the bedroom and the bathroom.
  const K = clamp(rest * 0.36, 2.5, 3.4);
  b.door(-m * (Rw / 2 - 0.2 - Math.min(2.0, Rw - 1.6) / 2), w1, Math.min(2.0, Rw - 1.6), { h: 2.3 });
  const w2 = w1 + T / 2 + K + T / 2;
  b.room('kitchen', { ...R, d0: w1 + T / 2, d1: w2 - T / 2 });
  b.across(w2, R.u0, R.u1);
  const back = { ...R, d0: w2 + T / 2 };
  if (Rw >= 5.0) {
    const bw = clamp(Rw * 0.36, 1.8, 2.4);
    const wu = m > 0 ? R.u1 - bw - T / 2 : R.u0 + bw + T / 2;
    b.along(wu, back.d0, back.d1);
    b.door(m > 0 ? wu + T / 2 + bw / 2 : wu - T / 2 - bw / 2, w2, 0.9);
    b.door(m > 0 ? (R.u0 + wu) / 2 + 0.3 * rng.range(-1, 1) : (wu + R.u1) / 2 + 0.3 * rng.range(-1, 1), w2, DOOR_IN);
    b.room('bedroom', m > 0 ? { ...back, u1: wu - T / 2 } : { ...back, u0: wu + T / 2 });
    b.room('bath', m > 0 ? { ...back, u0: wu + T / 2 } : { ...back, u1: wu - T / 2 });
  } else {
    b.door(m * (Rw / 2 - 0.85), w2, DOOR_IN);
    // A shower room in the bedroom's corner by the door wall.
    const bw = Math.min(1.8, Rw * 0.42);
    const bd = 1.7;
    const outer = -m > 0 ? R.u1 : R.u0;
    const inner = outer + m * bw;
    if (back.d1 - back.d0 >= 3.8) {
      b.along(inner + m * T / 2, back.d0, back.d0 + bd + T);
      b.across(back.d0 + bd + T / 2, Math.min(outer, inner + m * T), Math.max(outer, inner + m * T));
      b.door((inner + outer) / 2, back.d0 + bd + T / 2, 0.9);
      b.room('bath', m > 0 ? { u0: outer, u1: inner, d0: back.d0, d1: back.d0 + bd } : { u0: inner, u1: outer, d0: back.d0, d1: back.d0 + bd });
    }
    b.room('bedroom', back);
  }
}

/** Wider flats: a hall from the door with a bedroom and the bathroom (and a study) off it, the living room behind. */
function hallFlat(b: Builder, R: PlanRect, Fb: number, m: number, rng: Rng): void {
  const T = PART;
  const Rw = R.u1 - R.u0;
  const Rd = R.d1 - R.d0;
  const hw = Rw >= 9 ? 1.5 : 1.3;
  const fb1 = R.d0 + Fb; // the front band's back face
  b.room('hall', { u0: -hw / 2, u1: hw / 2, d0: R.d0, d1: fb1 });
  for (const e of [-1, 1]) b.along(e * (hw / 2 + T / 2), R.d0, fb1);
  b.across(fb1 + T / 2, R.u0, R.u1);
  b.door(0, fb1 + T / 2, hw, { h: 2.3 }); // the hall opens into the living room
  // Left of the hall (-m side): the bedroom; right: the bathroom (front) and a study behind if there's room.
  const sideL = m > 0 ? { u0: R.u0, u1: -hw / 2 - T } : { u0: hw / 2 + T, u1: R.u1 };
  const sideR = m > 0 ? { u0: hw / 2 + T, u1: R.u1 } : { u0: R.u0, u1: -hw / 2 - T };
  const hallWallL = m > 0 ? -hw / 2 - T / 2 : hw / 2 + T / 2;
  const hallWallR = -hallWallL;
  b.room('bedroom', { ...sideL, d0: R.d0, d1: fb1 });
  b.door(hallWallL, fb1 - 0.75, DOOR_IN);
  const bathD = 2.2;
  if (Fb >= bathD + T + 2.4) {
    const wd = R.d0 + bathD + T / 2;
    b.across(wd, sideR.u0, sideR.u1);
    b.room('bath', { ...sideR, d0: R.d0, d1: wd - T / 2 });
    b.room('study', { ...sideR, d0: wd + T / 2, d1: fb1 });
    b.door(hallWallR, R.d0 + bathD / 2, 0.9);
    b.door(hallWallR, (wd + fb1) / 2 + 0.2, DOOR_IN);
  } else {
    b.room('bath', { ...sideR, d0: R.d0, d1: fb1 });
    b.door(hallWallR, fb1 - 0.7, 0.9);
  }
  // The back band: living room (and the kitchen beside it in wide flats, a second bedroom behind in deep ones).
  const band = { u0: R.u0, u1: R.u1, d0: fb1 + T, d1: R.d1 };
  const Bd = band.d1 - band.d0;
  let liv = band;
  if (Bd >= 8.2) {
    const ld = clamp(Bd * 0.55, 3.8, 5.6);
    const wd = band.d0 + ld + T / 2;
    b.across(wd, band.u0, band.u1);
    b.door(m * (Rw / 2 - 1.0), wd, DOOR_IN);
    b.room('bedroom', { ...band, d0: wd + T / 2 });
    liv = { ...band, d1: wd - T / 2 };
  }
  if (Rw >= 9.5) {
    const kw = clamp(Rw * 0.3, 2.6, 3.6);
    const ks = rng.chance(0.5) ? 1 : -1;
    const wu = ks > 0 ? liv.u1 - kw - T / 2 : liv.u0 + kw + T / 2;
    b.along(wu, liv.d0, liv.d1);
    b.door(wu, liv.d0 + Math.min(1.4, (liv.d1 - liv.d0) / 2), 1.4, { h: 2.3 });
    b.room('living', ks > 0 ? { ...liv, u1: wu - T / 2 } : { ...liv, u0: wu + T / 2 });
    b.room('kitchen', ks > 0 ? { ...liv, u0: wu + T / 2 } : { ...liv, u1: wu - T / 2 });
  } else b.room('living', liv, { kitchenette: true });
  void Rd;
}

function bedRect(b: BedSpot): PlanRect {
  const side = b.face === 'left' || b.face === 'right';
  const hu = (side ? b.len : b.w) / 2;
  const hd = (side ? b.w : b.len) / 2;
  return { u0: b.u - hu, u1: b.u + hu, d0: b.d - hd, d1: b.d + hd };
}

/** Where the bed, the safe and a resident go in a home. */
function homeSpots(b: Builder, rng: Rng): FloorPlan {
  const plan = b.finish({ bed: null, bedSide: null, safe: null, home: null, staffDoor: null });
  const rooms = plan.rooms;
  let bi = rooms.findIndex((r) => r.role === 'bedroom');
  if (bi < 0) bi = rooms.findIndex((r) => r.role === 'living');
  if (bi < 0) bi = 0;
  const br = rooms[bi];
  const doors = plan.doors.filter((d) => !d.closed && (d.a === bi || d.b === bi));
  // Keep-clear squares in front of the room's doors (and the front door in a studio).
  const keep: PlanRect[] = doors.map((d) => (d.alongU ? { u0: d.u - d.w / 2 - 0.1, u1: d.u + d.w / 2 + 0.1, d0: d.d - 1.0, d1: d.d + 1.0 } : { u0: d.u - 1.0, u1: d.u + 1.0, d0: d.d - d.w / 2 - 0.1, d1: d.d + d.w / 2 + 0.1 }));
  if (bi === 0) keep.push({ u0: -1.35, u1: 1.35, d0: br.d0 - 0.2, d1: br.d0 + 2.6 });
  keep.push(...innerBlocks(plan, bi));
  for (const k of innerRooms(plan, bi)) for (const d of plan.doors) if (!d.closed && (d.a === k || d.b === k)) keep.push(d.alongU ? { u0: d.u - d.w / 2 - 0.1, u1: d.u + d.w / 2 + 0.1, d0: d.d - 1.0, d1: d.d + 1.0 } : { u0: d.u - 1.0, u1: d.u + 1.0, d0: d.d - d.w / 2 - 0.1, d1: d.d + d.w / 2 + 0.1 });
  const w = br.u1 - br.u0 >= 2.9 && br.d1 - br.d0 >= 2.9 ? 1.6 : 1.4;
  const len = 2.05;
  let bed: BedSpot | null = null;
  const cands: { score: number; bed: BedSpot }[] = [];
  const hit = (r: PlanRect) => keep.some((k) => r.u0 < k.u1 && r.u1 > k.u0 && r.d0 < k.d1 && r.d1 > k.d0);
  // Head against each wall, slid along it; the best leaves room on a long side and clears the doors.
  for (const face of ['door', 'back', 'left', 'right'] as const) {
    const side = face === 'left' || face === 'right';
    const hu = side ? len / 2 : w / 2;
    const hd = side ? w / 2 : len / 2;
    for (const t of [0.5, 0.3, 0.7, 0.15, 0.85, 0, 1]) {
      let u: number;
      let d: number;
      if (face === 'door') { d = br.d1 - hd - 0.02; u = br.u0 + hu + (br.u1 - br.u0 - 2 * hu) * t; }
      else if (face === 'back') { d = br.d0 + hd + 0.02; u = br.u0 + hu + (br.u1 - br.u0 - 2 * hu) * t; }
      else if (face === 'right') { u = br.u0 + hu + 0.02; d = br.d0 + hd + (br.d1 - br.d0 - 2 * hd) * t; }
      else { u = br.u1 - hu - 0.02; d = br.d0 + hd + (br.d1 - br.d0 - 2 * hd) * t; }
      const r = { u0: u - hu, u1: u + hu, d0: d - hd, d1: d + hd };
      if (r.u0 < br.u0 - 0.01 || r.u1 > br.u1 + 0.01 || r.d0 < br.d0 - 0.01 || r.d1 > br.d1 + 0.01 || hit(r)) continue;
      // Room beside the long sides.
      const sideRoom = side ? Math.max(r.d0 - br.d0, br.d1 - r.d1) : Math.max(r.u0 - br.u0, br.u1 - r.u1);
      const footRoom = face === 'door' ? r.d0 - br.d0 : face === 'back' ? br.d1 - r.d1 : face === 'right' ? br.u1 - r.u1 : r.u0 - br.u0;
      if (sideRoom < 0.95) continue;
      const score = Math.min(sideRoom, 1.6) + Math.min(footRoom, 1.2) * 0.6 - Math.abs(t - 0.5) * 0.8 + rng.range(0, 0.2);
      cands.push({ score, bed: { u, d, w, len, face, room: bi } });
    }
  }
  /** Where you stand to sleep: beside the bed, on its roomier long side. */
  const sideOf = (bd: BedSpot): Spot => {
    const side = bd.face === 'left' || bd.face === 'right';
    const hu = side ? bd.len / 2 : bd.w / 2;
    const hd = side ? bd.w / 2 : bd.len / 2;
    if (side) {
      const up = br.d1 - (bd.d + hd) >= (bd.d - hd) - br.d0;
      return { u: bd.u, d: up ? bd.d + hd + 0.62 : bd.d - hd - 0.62 };
    }
    const right = br.u1 - (bd.u + hu) >= (bd.u - hu) - br.u0;
    return { u: right ? bd.u + hu + 0.62 : bd.u - hu - 0.62, d: bd.d };
  };
  // The best-scoring bed that leaves every room (and its own side) reachable from the front door.
  cands.sort((a, b) => b.score - a.score);
  let gAt: Flood | null = null;
  if (cands.length) {
    const base = floodPlan(plan, []);
    const roomsBefore = rooms.map((_r, k) => roomReached(plan, base, k));
    const spotsBefore = planSpots(plan).filter((p) => cellNear(base, p.u, p.d, 0.9));
    for (const c of cands) {
      const side = c.bed.face === 'left' || c.bed.face === 'right';
      const hu = (side ? c.bed.len : c.bed.w) / 2;
      const hd = (side ? c.bed.w : c.bed.len) / 2;
      const g = floodPlan(plan, [{ u0: c.bed.u - hu, u1: c.bed.u + hu, d0: c.bed.d - hd, d1: c.bed.d + hd }]);
      const sd = sideOf(c.bed);
      if (!cellNear(g, sd.u, sd.d, 0.45)) continue;
      if (rooms.some((_r, k) => roomsBefore[k] && !roomReached(plan, g, k))) continue;
      const spots = planSpots({ ...plan, bed: c.bed, bedSide: sd }).filter((p) => p.room !== c.bed.room || spotsBefore.some((q) => q.room === p.room));
      if (spots.some((p) => !cellNear(g, p.u, p.d, 0.9))) continue;
      bed = c.bed;
      gAt = g;
      break;
    }
    // None leaves everything as it was: at least one you can get to the side of.
    if (!bed) bed = cands.find((c) => cellNear(floodPlan(plan, [bedRect(c.bed)]), sideOf(c.bed).u, sideOf(c.bed).d, 0.45))?.bed ?? cands[0].bed;
  }
  let bedSide: Spot | null = null;
  let safe: Spot | null = null;
  let gBed: Flood | null = null;
  if (bed) {
    const side = bed.face === 'left' || bed.face === 'right';
    const hu = side ? bed.len / 2 : bed.w / 2;
    const hd = side ? bed.w / 2 : bed.len / 2;
    bedSide = sideOf(bed);
    gBed = gAt ?? floodPlan(plan, [{ u0: bed.u - hu, u1: bed.u + hu, d0: bed.d - hd, d1: bed.d + hd }]);
    // The safe: a corner of the bedroom clear of the bed and the doors.
    const corners = [
      { u: br.u0 + 0.5, d: br.d1 - 0.5 }, { u: br.u1 - 0.5, d: br.d1 - 0.5 },
      { u: br.u0 + 0.5, d: br.d0 + 0.5 }, { u: br.u1 - 0.5, d: br.d0 + 0.5 },
    ];
    const bedR = { u0: bed.u - hu - 0.5, u1: bed.u + hu + 0.5, d0: bed.d - hd - 0.5, d1: bed.d + hd + 0.5 };
    for (const c of corners) {
      const r = { u0: c.u - 0.4, u1: c.u + 0.4, d0: c.d - 0.4, d1: c.d + 0.4 };
      const onBed = r.u0 < bedR.u1 && r.u1 > bedR.u0 && r.d0 < bedR.d1 && r.d1 > bedR.d0;
      const nearSide = bedSide && Math.hypot(bedSide.u - c.u, bedSide.d - c.d) < 1.0;
      if (!onBed && !hit(r) && !nearSide && (!gBed || cellNear(gBed, c.u, c.d, 0.75))) { safe = c; break; }
    }
  }
  if (!safe) {
    // Another room's corner (not a bathroom, hall or lobby), clear of every doorway and the bed.
    const allKeep: PlanRect[] = plan.doors.filter((d) => !d.closed).map((d) => (d.alongU ? { u0: d.u - d.w / 2 - 0.1, u1: d.u + d.w / 2 + 0.1, d0: d.d - 1.0, d1: d.d + 1.0 } : { u0: d.u - 1.0, u1: d.u + 1.0, d0: d.d - d.w / 2 - 0.1, d1: d.d + d.w / 2 + 0.1 }));
    allKeep.push({ u0: -1.35, u1: 1.35, d0: -0.2, d1: 2.6 });
    const bedR = bed ? (() => {
      const side = bed.face === 'left' || bed.face === 'right';
      const hu = (side ? bed.len : bed.w) / 2 + 0.5;
      const hd = (side ? bed.w : bed.len) / 2 + 0.5;
      return { u0: bed.u - hu, u1: bed.u + hu, d0: bed.d - hd, d1: bed.d + hd };
    })() : null;
    const order = rooms.map((_r, k) => k).filter((k) => !['bath', 'wc', 'hall', 'lobby'].includes(rooms[k].role));
    order.sort((a, b) => (a === bi ? -1 : b === bi ? 1 : a - b));
    outer: for (const k of order) {
      const rm = rooms[k];
      const inner = innerBlocks(plan, k);
      for (const c of [{ u: rm.u0 + 0.5, d: rm.d1 - 0.5 }, { u: rm.u1 - 0.5, d: rm.d1 - 0.5 }, { u: rm.u0 + 0.5, d: rm.d0 + 0.5 }, { u: rm.u1 - 0.5, d: rm.d0 + 0.5 }]) {
        const r = { u0: c.u - 0.4, u1: c.u + 0.4, d0: c.d - 0.4, d1: c.d + 0.4 };
        const ov = (k2: PlanRect) => r.u0 < k2.u1 && r.u1 > k2.u0 && r.d0 < k2.d1 && r.d1 > k2.d0;
        if (allKeep.some(ov) || inner.some(ov) || (bedR && ov(bedR))) continue;
        if (bedSide && Math.hypot(bedSide.u - c.u, bedSide.d - c.d) < 1.0) continue;
        if (gBed && !cellNear(gBed, c.u, c.d, 0.75)) continue;
        safe = c;
        break outer;
      }
    }
  }
  if (!safe) {
    // Last resort: any room's corner off the bed.
    const bedR = bed ? { u0: bed.u - 1.1, u1: bed.u + 1.1, d0: bed.d - 1.1, d1: bed.d + 1.1 } : null;
    for (const rm of rooms) {
      for (const c of [{ u: rm.u0 + 0.5, d: rm.d1 - 0.5 }, { u: rm.u1 - 0.5, d: rm.d1 - 0.5 }, { u: rm.u1 - 0.5, d: rm.d0 + 0.5 }, { u: rm.u0 + 0.5, d: rm.d0 + 0.5 }]) {
        if (bedR && c.u > bedR.u0 - 0.4 && c.u < bedR.u1 + 0.4 && c.d > bedR.d0 - 0.4 && c.d < bedR.d1 + 0.4) continue;
        if (Math.abs(c.u) < 1.4 && c.d < 2.6) continue;
        safe = c;
        break;
      }
      if (safe) break;
    }
  }
  if (!safe) safe = { u: br.u0 + 0.5, d: br.d1 - 0.5 };
  const li = rooms.findIndex((r) => r.role === 'living');
  const lr = rooms[li >= 0 ? li : 0];
  const home = { u: (lr.u0 + lr.u1) / 2, d: (lr.d0 + lr.d1) / 2 };
  return { ...plan, bed, bedSide, safe, home };
}

// ------------------------------------------------------------------------------------------- reach

const FLOOD_STEP = 0.25;
const FLOOD_BODY = 0.3;
interface Flood { u0: number; nu: number; nd: number; ok: Uint8Array }

/** Floor cells a person can reach from the street door, given the partitions and some extra blocks. */
const wallMasks = new WeakMap<FloorPlan, Uint8Array>();
/** The flood fill's stack, reused (grown when a footprint needs more). */
let floodStack = new Int32Array(4096);

/** Clear the cells whose centre is within a body's reach (FLOOD_BODY, open bounds) of r. */
function stamp(free: Uint8Array, r: PlanRect, u0: number, nu: number, nd: number): void {
  const S = FLOOD_STEP;
  const B = FLOOD_BODY;
  // cell centre (i + 0.5) S strictly inside (r.u0 - B, r.u1 + B)
  const i0 = Math.max(0, Math.floor((r.u0 - B - u0) / S - 0.5) + 1);
  const i1 = Math.min(nu - 1, Math.ceil((r.u1 + B - u0) / S - 0.5) - 1);
  const j0 = Math.max(0, Math.floor((r.d0 - B) / S - 0.5) + 1);
  const j1 = Math.min(nd - 1, Math.ceil((r.d1 + B) / S - 0.5) - 1);
  if (i1 < i0) return;
  for (let j = j0; j <= j1; j++) free.fill(0, j * nu + i0, j * nu + i1 + 1);
}

export function floodPlan(plan: FloorPlan, blocks: readonly PlanRect[]): Flood {
  const S = FLOOD_STEP;
  const B = FLOOD_BODY;
  let u0 = Infinity;
  let u1 = -Infinity;
  let d1 = 0;
  for (const r of plan.rooms) { u0 = Math.min(u0, r.u0); u1 = Math.max(u1, r.u1); d1 = Math.max(d1, r.d1); }
  const nu = Math.max(1, Math.floor((u1 - u0) / S));
  const nd = Math.max(1, Math.floor(d1 / S));
  // Free cells: inside the footprint less a body's reach, then every wall (below head height) and block
  // stamped out over the cells it covers (the walls' mask is built once per plan and copied).
  let base = wallMasks.get(plan);
  if (!base || base.length !== nu * nd) {
    base = new Uint8Array(nu * nd);
    for (let j = 0; j < nd; j++) {
      const d = (j + 0.5) * S;
      if (d < B || d > d1 - B) continue;
      for (let i = 0; i < nu; i++) {
        const u = u0 + (i + 0.5) * S;
        if (u >= u0 + B && u <= u1 - B) base[j * nu + i] = 1;
      }
    }
    for (const w of plan.walls) if (w.y0 < 1.8) stamp(base, w, u0, nu, nd);
    wallMasks.set(plan, base);
  }
  const free = base.slice();
  for (const b of blocks) stamp(free, b, u0, nu, nd);
  const ok = new Uint8Array(nu * nd);
  if (floodStack.length < nu * nd) floodStack = new Int32Array(nu * nd * 2);
  const q = floodStack;
  let n = 0;
  const mid = Math.min(nu - 1, Math.max(0, Math.floor(-u0 / S)));
  for (let j = 0; j < Math.min(nd, 4); j++) if (free[j * nu + mid] && !ok[j * nu + mid]) { ok[j * nu + mid] = 1; q[n++] = j * nu + mid; }
  // (each cell is pushed once: ok is set on the push)
  while (n > 0) {
    const c = q[--n];
    const i = c % nu;
    if (i > 0 && free[c - 1] && !ok[c - 1]) { ok[c - 1] = 1; q[n++] = c - 1; }
    if (i < nu - 1 && free[c + 1] && !ok[c + 1]) { ok[c + 1] = 1; q[n++] = c + 1; }
    if (c >= nu && free[c - nu] && !ok[c - nu]) { ok[c - nu] = 1; q[n++] = c - nu; }
    if (c + nu < nu * nd && free[c + nu] && !ok[c + nu]) { ok[c + nu] = 1; q[n++] = c + nu; }
  }
  return { u0, nu, nd, ok };
}

/** Is a reached cell within r of (u, d)? */
export function cellNear(g: Flood, u: number, d: number, r: number): boolean {
  const S = FLOOD_STEP;
  for (let j = Math.max(0, Math.floor((d - r) / S)); j <= Math.min(g.nd - 1, Math.floor((d + r) / S)); j++) {
    const cd = (j + 0.5) * S;
    for (let i = Math.max(0, Math.floor((u - r - g.u0) / S)); i <= Math.min(g.nu - 1, Math.floor((u + r - g.u0) / S)); i++) {
      if (!g.ok[j * g.nu + i]) continue;
      const cu = g.u0 + (i + 0.5) * S;
      if ((cu - u) ** 2 + (cd - d) ** 2 <= r * r) return true;
    }
  }
  return false;
}

/** Does the flood reach into room k (a cell in it that no smaller room inside it holds)? */
export function roomReached(plan: FloorPlan, g: Flood, k: number): boolean {
  const r = plan.rooms[k];
  const S = FLOOD_STEP;
  for (let j = Math.max(0, Math.floor(r.d0 / S)); j <= Math.min(g.nd - 1, Math.floor(r.d1 / S)); j++) {
    const cd = (j + 0.5) * S;
    if (cd < r.d0 || cd > r.d1) continue;
    for (let i = Math.max(0, Math.floor((r.u0 - g.u0) / S)); i <= Math.min(g.nu - 1, Math.floor((r.u1 - g.u0) / S)); i++) {
      if (!g.ok[j * g.nu + i]) continue;
      const cu = g.u0 + (i + 0.5) * S;
      if (cu >= r.u0 && cu <= r.u1 && roomIndexAt(plan.rooms, cu, cd) === k) return true;
    }
  }
  return false;
}

// ------------------------------------------------------------------------------------------- queries

/** The frame of rooms[0] (the room the front door opens into): same axes, origin at its front middle. */
export function roomFrame(f: Frame, plan: FloorPlan): Frame {
  const r = plan.rooms[0];
  return { ox: f.ox + f.ix * r.d0, oz: f.oz + f.iz * r.d0, ux: f.ux, uz: f.uz, ix: f.ix, iz: f.iz, width: r.u1 - r.u0, depth: r.d1 - r.d0 };
}

/**
 * The spots police raid teams sweep and customers stand on, per room: the shop floor keeps the old nine
 * (search.ts `roomPoints`); a big room gets its middle and the middles of its halves; a small one (a
 * bathroom, a WC) the spot just inside its door. `r`: how much room to keep clear round it.
 */
export function planSpots(plan: FloorPlan): { u: number; d: number; room: number; r: number }[] {
  const out: { u: number; d: number; room: number; r: number }[] = [];
  plan.rooms.forEach((rm, i) => {
    const w = rm.u1 - rm.u0;
    const dd = rm.d1 - rm.d0;
    if (rm.role === 'shop' || (i === 0 && rm.role !== 'hall' && rm.role !== 'lobby' && rm.role !== 'living')) {
      for (const f of [0.3, 0.6, 0.88]) for (const g of [-0.32, 0, 0.32]) out.push({ u: (rm.u0 + rm.u1) / 2 + w * g, d: rm.d0 + Math.max(1.5, Math.min(dd - 1.2, dd * f)), room: i, r: 0.85 });
      return;
    }
    // Overlapping rooms (a corner room listed first) are left to the first.
    const inside = (u: number, d: number) => roomIndexAt(plan.rooms, u, d) === i;
    if (w * dd < 9 || Math.min(w, dd) < 2.2) {
      const dr = plan.doors.find((x) => !x.closed && (x.a === i || x.b === i));
      if (dr) {
        const dir = dr.alongU ? (dr.d < (rm.d0 + rm.d1) / 2 ? 1 : -1) : (dr.u < (rm.u0 + rm.u1) / 2 ? 1 : -1);
        const u = dr.alongU ? dr.u : dr.u + dir * (PART / 2 + 0.55);
        const d = dr.alongU ? dr.d + dir * (PART / 2 + 0.55) : dr.d;
        if (inside(u, d)) out.push({ u, d, room: i, r: 0.45 });
      }
      return;
    }
    const cu = (rm.u0 + rm.u1) / 2;
    const cd = (rm.d0 + rm.d1) / 2;
    const pts: Spot[] = [];
    if (rm.role === 'hall' || rm.role === 'lobby') pts.push({ u: cu, d: rm.d0 + Math.min(dd - 0.8, Math.max(1.6, dd * 0.55)) });
    else {
      pts.push({ u: cu, d: cd });
      if (w * dd > 30) {
        if (w > dd) pts.push({ u: rm.u0 + w * 0.28, d: cd }, { u: rm.u1 - w * 0.28, d: cd });
        else pts.push({ u: cu, d: rm.d0 + dd * 0.28 }, { u: cu, d: rm.d1 - dd * 0.28 });
      }
    }
    for (const p of pts) {
      // Not on the bed: beside it.
      if (plan.bed && plan.bed.room === i) {
        const b = plan.bed;
        const side = b.face === 'left' || b.face === 'right';
        const hu = (side ? b.len : b.w) / 2 + 0.7;
        const hd = (side ? b.w : b.len) / 2 + 0.7;
        if (Math.abs(p.u - b.u) < hu && Math.abs(p.d - b.d) < hd) {
          if (plan.bedSide) out.push({ u: plan.bedSide.u, d: plan.bedSide.d, room: i, r: 0.45 });
          continue;
        }
      }
      if (inside(p.u, p.d)) out.push({ u: p.u, d: p.d, room: i, r: rm.role === 'hall' ? 0.5 : 0.85 });
    }
  });
  return out;
}

/**
 * Foot routing between rooms: the next point to walk to from (au, ad) towards (bu, bd), through the doors
 * (a breadth-first search over the door graph), or null when both are in the same room (walk straight).
 */
export function planStep(plan: FloorPlan, au: number, ad: number, bu: number, bd: number): (Spot & { through: boolean }) | null {
  const ra = roomAt(plan, au, ad);
  const rb = roomAt(plan, bu, bd);
  if (ra < 0 || rb < 0 || ra === rb) return null;
  const n = plan.rooms.length;
  // Breadth-first from rb back to ra, so the first door on ra's side is known at once.
  const via = new Int16Array(n).fill(-1);
  const seen = new Uint8Array(n);
  const queue = [rb];
  seen[rb] = 1;
  while (queue.length) {
    const r = queue.shift()!;
    if (r === ra) break;
    for (let k = 0; k < plan.doors.length; k++) {
      const dr = plan.doors[k];
      if (dr.closed || dr.a < 0 || dr.b < 0) continue;
      const o = dr.a === r ? dr.b : dr.b === r ? dr.a : -1;
      if (o < 0 || seen[o]) continue;
      seen[o] = 1;
      via[o] = k;
      queue.push(o);
    }
  }
  const k = via[ra];
  if (k < 0) return null;
  const dr = plan.doors[k];
  // In front of the door on our side, then through it to the far side.
  const ours = dr.a === ra ? -1 : 1;
  const off = PART / 2 + 0.55;
  const near = dr.alongU ? { u: dr.u, d: dr.d + ours * off } : { u: dr.u + ours * off, d: dr.d };
  const far = dr.alongU ? { u: dr.u, d: dr.d - ours * off } : { u: dr.u - ours * off, d: dr.d };
  const lateral = dr.alongU ? Math.abs(au - dr.u) : Math.abs(ad - dr.d);
  const along = dr.alongU ? Math.abs(ad - dr.d) : Math.abs(au - dr.u);
  // Lined up with the opening and close to it: go through.
  if (lateral < dr.w / 2 - 0.12 && along < off + 0.6) return { ...far, through: true };
  return { ...near, through: false };
}
