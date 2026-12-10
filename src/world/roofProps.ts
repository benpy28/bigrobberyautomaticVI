/**
 * What stands on the flat roofs: parapets, stair bulkheads, water tanks, air-handling units,
 * condensers, vents, skylights, dishes, aerials, solar racks, rooftop extensions, tower crowns,
 * billboards and guard rails. Pure: no Three.js, no DOM.
 *
 * The layout used to be picked in the renderer (buildingDetail.ts) only, so on a roof everything
 * you could see was a ghost: you walked through the tanks, the plant and the parapet. Now it is
 * laid out once here, from the same per-building hash, and both sides read it: the renderer draws
 * each item, and the simulation gets a foot-collision box (with a top) for each one, so low things
 * are stood on, waist-high ones vaulted and tall ones block (`RoofProps.footBoxes`).
 */
import type { Building, City } from './city';
import { fireEscapes, ROOF_DECK } from './roofs';
import { rayVsOrientedBox } from '../core/math';

/** Deterministic per-building hash (the renderer's colours and details use the same one). */
export function roofHash(i: number, k: number): number {
  const s = Math.sin(i * 127.1 + k * 311.7 + 17.3) * 43758.5453;
  return s - Math.floor(s);
}

/** Roof styles that are flat (the others have pitched, hipped or gabled roofs). */
export function flatRoofStyle(b: Building): boolean {
  const s = b.style;
  return s !== 'victorian' && s !== 'pagoda' && s !== 'pyramid' && s !== 'canalhouse' && s !== 'mansion' && s !== 'warehouse' && s !== 'clocktower';
}

/** One side of a building, as the renderer's facade code sees it (outer wall face, outward normal n, along t). */
export interface RoofFace {
  cx: number;
  cz: number;
  nx: number;
  nz: number;
  tx: number;
  tz: number;
  ry: number;
  w: number;
  alongX: boolean;
  tSign: number;
  street: boolean;
}

export function roofFaces(b: Building): RoofFace[] {
  const { minX, maxX, minZ, maxZ } = b.box;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const mk = (side: 'x-' | 'x+' | 'z-' | 'z+'): RoofFace => {
    const ry = side === 'z+' ? 0 : side === 'z-' ? Math.PI : side === 'x+' ? Math.PI / 2 : -Math.PI / 2;
    const alongX = side[0] === 'z';
    const tx = Math.round(Math.cos(ry));
    const tz = Math.round(-Math.sin(ry));
    return {
      cx: side === 'x-' ? minX : side === 'x+' ? maxX : cx,
      cz: side === 'z-' ? minZ : side === 'z+' ? maxZ : cz,
      nx: Math.round(Math.sin(ry)),
      nz: Math.round(Math.cos(ry)),
      tx,
      tz,
      ry,
      w: alongX ? maxX - minX : maxZ - minZ,
      alongX,
      tSign: alongX ? tx : tz,
      street: b.door.side === side,
    };
  };
  return [mk('z+'), mk('x+'), mk('z-'), mk('x-')];
}

export type RoofItemKind =
  | 'parapet' // one run along a face: w long, d thick, h tall; `face` its index
  | 'centre' // raised blocking course / pediment on the street front
  | 'bulkhead'
  | 'tank'
  | 'ahu'
  | 'condenser'
  | 'vent'
  | 'turbine'
  | 'skylight'
  | 'dish'
  | 'antenna'
  | 'solar'
  | 'extension'
  | 'crown'
  | 'bmu'
  | 'billboard'
  | 'rail';

/**
 * An item on a roof. (x, z) is the centre of its footprint on the deck, w along its local x and d along
 * its local z after turning by ry (three.js convention: local z = forward(ry)), h its height above the
 * deck. `k` is the item's own index for the renderer's hashes (colours, details). `solid` false: drawn
 * only (thin wires, lights), no collision.
 */
export interface RoofItem {
  kind: RoofItemKind;
  x: number;
  z: number;
  ry: number;
  w: number;
  d: number;
  h: number;
  k: number;
  /** Raised off the deck by this much (a sign's catwalk, a billboard poster). */
  lift: number;
  solid: boolean;
  /** Face index (parapet, rail, centre, billboard), else -1. */
  face: number;
}

export interface RoofLayout {
  building: number;
  /** Walking height of the deck (the drawn membrane). */
  deck: number;
  /** Parapet height above the deck (0: none). */
  parapet: number;
  /** Tower crown kind (0 stepped glass, 1 plant room + mast, 2 lantern), -1 for no tower. */
  crown: number;
  items: RoofItem[];
}

/** How thick the parapet is (wall plus the coping's overhang inwards). */
export const PARAPET_T = 0.36;

/** Parapet height (above the deck) for a building with index i. */
export function parapetHeight(b: Building, i: number): number {
  const wall = b.style === 'tower' ? 1.1 : 0.45 + roofHash(i, 160) * 0.9;
  // The drawn parapet: a wall scaled by wall / 0.55 with a coping, set 5 cm into the deck.
  return wall * 1.155 - 0.05;
}

/** Lay out one building's roof (null: not a flat roof). Same answers every run. */
export function roofLayout(city: City, i: number, escapeTops: { x: number; z: number }[] = []): RoofLayout | null {
  const b = city.buildings[i];
  if (!flatRoofStyle(b)) return null;
  const H = (k: number) => roofHash(i, k);
  const style = b.style;
  const deck = b.base + b.height + ROOF_DECK;
  const bx0 = (b.box.minX + b.box.maxX) / 2;
  const bz0 = (b.box.minZ + b.box.maxZ) / 2;
  const bw = b.box.maxX - b.box.minX;
  const bd = b.box.maxZ - b.box.minZ;
  const tall = b.height > 30;
  const dist = b.district;
  const grit = dist === 'palmcrest' ? 0 : dist === 'downtown' || dist === 'heights' || dist === 'canals' ? 1 : dist === 'harbor' || dist === 'coral' ? 3 : 2;
  const fs = roofFaces(b);
  const f = fs.find((q) => q.street)!;
  const P = (q: RoofFace, uu: number, o: number): [number, number] => [q.cx + q.tx * uu + q.nx * o, q.cz + q.tz * uu + q.nz * o];
  const items: RoofItem[] = [];
  const add = (kind: RoofItemKind, x: number, z: number, w: number, d: number, h: number, ry = 0, k = 0, lift = 0, solid = true, face = -1) =>
    items.push({ kind, x, z, ry, w, d, h, k, lift, solid, face });

  // Parapet walls with a coping on top, all the way round.
  const ph = parapetHeight(b, i);
  fs.forEach((q, fi) => {
    const [x, z] = P(q, 0, -PARAPET_T / 2);
    add('parapet', x, z, q.w + 0.1, PARAPET_T, ph, q.ry, fi, 0, true, fi);
  });
  // Raised centrepiece on the street front: a blocking course with a panel, or a pediment.
  if (style !== 'tower' && f.w > 9 && H(161) < 0.45) {
    const pw = f.w * (0.3 + H(162) * 0.25);
    const rh = 1.1 + H(163) * 1.3;
    const [x, z] = P(f, 0, -0.2);
    add('centre', x, z, pw, 0.4, ph + rh, f.ry, 0, 0, true, fs.indexOf(f));
  }

  // Free spots on the roof (rejection sampling around things already there). The fire escape's
  // landing on the roof is kept clear.
  const taken: [number, number, number][] = [];
  for (const e of escapeTops) taken.push([e.x, e.z, 1.3]);
  if (b.roof === 1) taken.push([bx0 + bw * 0.2, bz0, 2.2]);
  if (b.roof === 2) taken.push([bx0, bz0 + bd * 0.2, bw * 0.3 + 1.2]);
  if (b.roof === 3 || style === 'waterfront') taken.push([bx0, bz0, 1.4]);
  if (style === 'terrace') for (const s of [-1, 1]) taken.push([bx0 + f.tx * s * f.w * 0.3, bz0 + f.tz * s * f.w * 0.3, 1.2]);
  let seed = 40;
  // Inside the parapet (its inner face is PARAPET_T in from the outer wall).
  const edge = PARAPET_T + 0.55;
  const spot = (r: number): [number, number] | null => {
    for (let tries = 0; tries < 12; tries++) {
      const x = b.box.minX + edge + r + H(seed++) * Math.max(0, bw - 2 * edge - 2 * r);
      const z = b.box.minZ + edge + r + H(seed++) * Math.max(0, bd - 2 * edge - 2 * r);
      if (bw - 2 * edge < 2 * r || bd - 2 * edge < 2 * r) return null;
      if (taken.every(([tx, tz, tr]) => Math.hypot(tx - x, tz - z) > tr + r)) {
        taken.push([x, z, r]);
        return [x, z];
      }
    }
    return null;
  };

  // Rooftop extension set back from the street: glazed walls, a thin overhanging roof, a terrace rail.
  if (style !== 'tower' && b.height > 11 && bw > 9 && bd > 9 && H(170) < 0.25) {
    const back = 2.6;
    const w = (f.alongX ? bw : bd) - 2.2;
    const d2 = (f.alongX ? bd : bw) - back - 1.4;
    if (w > 5 && d2 > 4) {
      const [cx3, cz3] = P(f, 0, -(back + d2 / 2));
      const sx = f.alongX ? w : d2;
      const sz = f.alongX ? d2 : w;
      // (extensions overlapping an escape landing would wall it in: keep the landing free)
      if (escapeTops.every((e) => Math.abs(e.x - cx3) > sx / 2 + 1.2 || Math.abs(e.z - cz3) > sz / 2 + 1.2)) {
        add('extension', cx3, cz3, sx, sz, 3.34);
        const [rx2, rz2] = P(f, 0, -0.6);
        add('rail', rx2, rz2, w, 0.08, 1.0, f.ry, 0, 0, true, fs.indexOf(f));
        taken.push([cx3, cz3, Math.max(sx, sz) * 0.6]);
      }
    }
  }

  // Tower crowns take the middle of the roof.
  let crown = -1;
  if (style === 'tower') {
    crown = Math.floor(H(50) * 3);
    if (crown === 0) {
      let w = bw * 0.82;
      let d = bd * 0.82;
      let y = 0;
      for (let t = 0; t < 3; t++) {
        const h = 5 + H(52 + t) * 6;
        add('crown', bx0, bz0, w, d, h + 0.5, 0, t, y);
        y += h + 0.5;
        w *= 0.74;
        d *= 0.74;
        if (w < 5 || d < 5) break;
      }
    } else if (crown === 1) {
      add('crown', bx0, bz0, Math.max(6, bw * 0.55), Math.max(6, bd * 0.55), 5.9);
    } else {
      add('crown', bx0, bz0, bw * 0.8 * 0.9, bd * 0.8 * 0.9, 5);
    }
    taken.push([bx0, bz0, Math.min(bw, bd) * 0.45]);
    const bm = spot(1.6);
    if (bm) add('bmu', bm[0], bm[1], 1.8, 1.8, 1.8);
  }

  const area = bw * bd;
  // Stair / lift bulkhead with a door.
  if (((tall || H(60) < 0.55) && style !== 'terrace') || (style === 'terrace' && H(60) < 0.15)) {
    const s = spot(1.8);
    if (s) add('bulkhead', s[0], s[1], 2.6 + H(61), 2.2 + H(62) * 0.6, 2.4 + (tall ? 1.2 : 0) + 0.14, H(63) < 0.5 ? 0 : Math.PI / 2);
  }
  // Timber water tank on a steel stand (New York style) on mid-rise blocks.
  if (b.height > 13 && style !== 'terrace' && style !== 'tower' && H(64) < 0.45) {
    const s = spot(1.8);
    if (s) add('tank', s[0], s[1], 2.4, 2.4, 6.45, H(66) * 6.28);
  }
  // Air-handling unit on big roofs.
  if (area > 380 && style !== 'terrace') {
    const s = spot(3.2);
    if (s) add('ahu', s[0], s[1], 5.6, 2.3, 2.1, bw > bd ? 0 : Math.PI / 2);
  }
  // Condensers.
  const nAc = Math.min(14, Math.floor((style === 'terrace' ? (H(67) < 0.3 ? 1 : 0) : 1 + area / 90) * (0.6 + H(68))));
  for (let k = 0; k < nAc; k++) {
    const s = spot(0.85);
    if (!s) break;
    add('condenser', s[0], s[1], 1.26, 1.06, 0.98, H(80 + k) < 0.5 ? 0 : Math.PI / 2, k);
  }
  // Vents and turbines.
  const nV = style === 'terrace' ? 1 + Math.floor(H(100) * 2) : 2 + Math.floor(H(100) * 3);
  for (let k = 0; k < nV; k++) {
    const s = spot(0.3);
    if (!s) break;
    const sy = 0.8 + H(110 + k) * 0.8;
    if (H(101 + k) < 0.35) add('turbine', s[0], s[1], 0.6, 0.6, 1.1 * sy, 0, k);
    else add('vent', s[0], s[1], 0.44, 0.44, 1.03 * sy, 0, k);
  }
  // Skylights.
  if (area > 120 && H(130) < 0.5) {
    const s = spot(1.6);
    if (s) add('skylight', s[0], s[1], 2.2 + H(131) * 1.2 + 0.2, 1.6 + H(132) * 1.4 + 0.2, 0.95);
  }
  // Satellite dish.
  if (H(140) < (style === 'terrace' ? 0.35 : 0.5)) {
    const s = spot(0.6);
    if (s) add('dish', s[0], s[1], 0.7, 0.7, 1.45, H(141) * 6.28);
  }
  // TV aerials on the older blocks (a mast: thin, but you can't walk through its foot).
  if (style !== 'tower' && H(300) < (grit === 0 ? 0.2 : 0.6)) {
    const nA = 1 + Math.floor(H(301) * 2.2);
    for (let k = 0; k < nA; k++) {
      const s2 = spot(0.5);
      if (!s2) break;
      add('antenna', s2[0], s2[1], 0.34, 0.34, 3.3 * (0.75 + H(302 + k) * 0.6), H(308 + k) * 6.28, k);
    }
  }
  // Solar arrays: rows of tilted panels on a steel rack, facing south.
  if (style !== 'tower' && area > 140 && H(310) < (dist === 'palmcrest' || dist === 'canals' || dist === 'heights' ? 0.4 : 0.18)) {
    const nP = 3 + Math.floor(H(311) * 4);
    const rows2 = area > 400 ? 2 : 1;
    for (let rr = 0; rr < rows2; rr++) {
      const s2 = spot((nP * 1.06) / 2 + 0.5);
      if (!s2) break;
      add('solar', s2[0], s2[1], nP * 1.06, 1.4, 1.0, 0, nP);
    }
  }
  // A billboard over the street on a few mid-rise roofs: three posts, a catwalk and the poster.
  if (style !== 'tower' && b.height > 8 && b.height < 32 && f.w > 11 && H(320) < 0.1) {
    const bw2 = Math.min(12, f.w - 2);
    const off = (H(321) - 0.5) * (f.w - bw2 - 1);
    const [cx3, cz3] = P(f, off, -2.2);
    add('billboard', cx3, cz3, bw2, 0.4, 2.4 + bw2 / 2 + 0.15, f.ry, 0, 0, false, fs.indexOf(f));
    for (const s2 of [-0.4, 0, 0.4]) {
      const [lx, lz] = P(f, off + s2 * bw2, -2.6);
      add('antenna', lx, lz, 0.3, 0.3, 2.4 + bw2 / 4, 0, -1, 0, true);
    }
    taken.push([cx3, cz3, bw2 / 2]);
  }
  // Guard rails along the roof edge on bigger roofs (inside the parapet).
  if (area > 200 && style !== 'terrace' && H(150) < 0.5) {
    fs.forEach((q, fi) => {
      const [x, z] = P(q, 0, -0.55);
      add('rail', x, z, q.w - 1.2, 0.08, 1.1, q.ry, 0, 0, true, fi);
    });
  }
  return { building: i, deck, parapet: ph, crown, items };
}

/** Every flat roof's layout (index = building index; null for the others). */
export function roofLayouts(city: City): (RoofLayout | null)[] {
  const tops = new Map<number, { x: number; z: number }[]>();
  for (const e of fireEscapes(city)) {
    let l = tops.get(e.building);
    if (!l) tops.set(e.building, (l = []));
    l.push({ x: e.topX, z: e.topZ });
  }
  return city.buildings.map((_, i) => roofLayout(city, i, tops.get(i) ?? []));
}

/** A roof item as a foot-collision box (the shape of `FootBox` in core/footCollision.ts). */
export interface RoofBox {
  x: number;
  z: number;
  heading: number;
  hw: number;
  hl: number;
  y0: number;
  y1: number;
  kind: 'solid';
  id: number;
  /** What it stops besides people on foot: ROOF_RAY_NONE (a guard rail), ROOF_RAY_ROUNDS (thin masts
   *  and vents: a round, not the eye), ROOF_RAY_ALL (plant, tanks, parapets, the billboard poster). */
  ray: number;
}

export const ROOF_RAY_NONE = 0;
export const ROOF_RAY_ROUNDS = 1;
export const ROOF_RAY_ALL = 2;

/** Thin things you see past (rounds still stop on them); rails stop neither. */
function rayClass(kind: RoofItemKind): number {
  if (kind === 'rail') return ROOF_RAY_NONE;
  if (kind === 'antenna' || kind === 'vent' || kind === 'turbine' || kind === 'dish') return ROOF_RAY_ROUNDS;
  return ROOF_RAY_ALL;
}

/** The billboard poster: raised on its posts, from POSTER_LIFT over the deck to the top of the item. */
export const POSTER_LIFT = 2.4;

/** Boxes ids start here (other solids use building indices). */
export const ROOF_BOX_ID = 1 << 24;

/**
 * Every solid roof item as a box, bucketed on a grid so a query near the player looks at a few
 * cells. Built once (the roofs never change).
 */
export class RoofProps {
  static readonly CELL = 16;
  readonly layouts: (RoofLayout | null)[];
  readonly boxes: RoofBox[] = [];
  private readonly grid = new Map<number, number[]>();
  /** The lowest box bottom anywhere: a ray that stays under it meets no roof item. */
  private lowest = Infinity;

  constructor(city: City) {
    this.layouts = roofLayouts(city);
    for (const L of this.layouts) {
      if (!L) continue;
      for (const it of L.items) {
        // The billboard is drawn only (posts are their own items), but its poster is a solid board
        // up on the posts: you walk under it, and it hides you and stops rounds.
        const poster = it.kind === 'billboard';
        if (!it.solid && !poster) continue;
        const y0 = L.deck + it.lift + (poster ? POSTER_LIFT : -0.05);
        // heading = ry: the box's length (hl) runs along forward(ry) = the item's local z.
        this.boxes.push({ x: it.x, z: it.z, heading: it.ry, hw: it.w / 2, hl: it.d / 2, y0, y1: L.deck + it.lift + it.h, kind: 'solid', id: ROOF_BOX_ID + this.boxes.length, ray: rayClass(it.kind) });
        if (y0 < this.lowest) this.lowest = y0;
      }
    }
    const C = RoofProps.CELL;
    this.boxes.forEach((bx, k) => {
      const r = Math.hypot(bx.hw, bx.hl);
      for (let gx = Math.floor((bx.x - r) / C); gx <= Math.floor((bx.x + r) / C); gx++) {
        for (let gz = Math.floor((bx.z - r) / C); gz <= Math.floor((bx.z + r) / C); gz++) {
          const key = (gx + 4096) * 8192 + (gz + 4096);
          let l = this.grid.get(key);
          if (!l) this.grid.set(key, (l = []));
          l.push(k);
        }
      }
    });
  }

  /** Boxes near (x, z) within r whose height range overlaps y0..y1 (a box may come up more than once). */
  footBoxes(x: number, z: number, r: number, y0: number, y1: number, fn: (b: RoofBox) => void): void {
    const C = RoofProps.CELL;
    const gx0 = Math.floor((x - r) / C);
    const gx1 = Math.floor((x + r) / C);
    const gz0 = Math.floor((z - r) / C);
    const gz1 = Math.floor((z + r) / C);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const l = this.grid.get((gx + 4096) * 8192 + (gz + 4096));
        if (!l) continue;
        for (let n = 0; n < l.length; n++) {
          const b = this.boxes[l[n]];
          if (b.y1 < y0 || b.y0 > y1) continue;
          fn(b);
        }
      }
    }
  }
  /**
   * How far along a + d t (t in [0, tMax]) gets before a roof item stops it: `need` ROOF_RAY_ROUNDS for a
   * round, ROOF_RAY_ALL for an eye. tMax when nothing does. Allocation-free; a ray that stays below
   * every roof (most of them: street to street) returns at once.
   */
  rayBlock(ax: number, ay: number, az: number, dx: number, dy: number, dz: number, tMax: number, need: number): number {
    const ey = ay + dy * tMax;
    if (Math.max(ay, ey) < this.lowest) return tMax;
    const ex = ax + dx * tMax;
    const ez = az + dz * tMax;
    const C = RoofProps.CELL;
    const gx0 = Math.floor(Math.min(ax, ex) / C);
    const gx1 = Math.floor(Math.max(ax, ex) / C);
    const gz0 = Math.floor(Math.min(az, ez) / C);
    const gz1 = Math.floor(Math.max(az, ez) / C);
    const hl = Math.hypot(dx, dz);
    let best = tMax;
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        // Skip cells the segment can't touch (its distance to the cell centre beyond the cell's half-diagonal).
        if (hl > 1e-6) {
          const cx = (gx + 0.5) * C - ax;
          const cz = (gz + 0.5) * C - az;
          if (Math.abs(cx * dz - cz * dx) / hl > C * 0.75) continue;
        }
        const l = this.grid.get((gx + 4096) * 8192 + (gz + 4096));
        if (!l) continue;
        for (let n = 0; n < l.length; n++) {
          const b = this.boxes[l[n]];
          if (b.ray < need) continue;
          const t = rayVsOrientedBox(ax, ay, az, dx, dy, dz, b.x, b.z, b.heading, b.hw, b.hl, b.y0, b.y1, best);
          if (t >= 0 && t < best) best = t;
        }
      }
    }
    return best;
  }
}
