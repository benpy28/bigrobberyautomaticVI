/**
 * Street furniture and what happens when a vehicle hits it. Pure (no Three.js).
 *
 * Three classes, like the real thing:
 * - **Rooted**: mature street trees and palms, traffic-signal poles, the big lamp
 *   standards on the avenues, concrete planters. To a car these are walls: it
 *   stops hard, takes crash damage through the normal crash path (so a wreck
 *   burns as usual) and the jolt hurts whoever is inside. Bikes crash off them
 *   too. A heavy vehicle (bus, truck, armored van, SWAT truck) at speed snaps an
 *   avenue lamp, losing a lot of speed and taking some damage.
 * - **Thin poles**: the slim lamp posts on the side streets bend and go down
 *   when hit above ~40 km/h (a big loss of speed and some damage); slower than
 *   that they stop you like a wall.
 * - **Breakaway**: bins, news boxes, mailboxes, café tables, stalls, carts, bike
 *   racks, benches, hydrants, young saplings. They're knocked flying along the
 *   impact; the car loses speed by their mass (a bin: nothing to speak of, a
 *   hydrant or a bench: a real thump and a little damage).
 * A tank flattens anything. AI-driven cars keep the old forgiving contact (AI_DRAG).
 *
 * Signal poles aren't `city.props` (the renderer places them from the traffic
 * graph); `signalPoles` works them out the same way and they follow the props
 * in `StreetProps.items` (index `props.length + k`).
 * Knocked-down things are stood back up once you're well away (RESET_DIST).
 */
import { segmentVsAABB } from '../core/math';
import { collisionCircles, crashDamage, impactAt, type VehicleState } from '../vehicle/vehicle';
import type { City, Prop } from './city';
import type { FootBox } from '../core/footCollision';

export type StreetKind = Prop['kind'] | 'signal';
export type PropClass = 'rooted' | 'pole' | 'breakaway';

/** One thing on the street a vehicle can hit. */
export interface StreetItem {
  kind: StreetKind;
  x: number;
  z: number;
  cls: PropClass;
  /** Collision radius (m). */
  r: number;
  /** Breakaway: effective mass (kg; bolted-down things count heavier). */
  mass: number;
  /** Rooted: a heavy vehicle at speed can snap it (avenue lamps). */
  snaps: boolean;
  /** A young street tree (breakaway). */
  sapling?: boolean;
}

/** Collision radius by kind (metres). */
export const PROP_RADIUS: Record<StreetKind, number> = {
  lamp: 0.22, palm: 0.35, hydrant: 0.25, bench: 1.1, bin: 0.35, newsbox: 0.35, mailbox: 0.35,
  planter: 0.65, bikerack: 0.9, cafe: 1.0, stall: 1.2, cart: 1.0, signal: 0.22,
};

/** Effective mass (kg) of breakaway things: how much they slow a car. */
export const PROP_MASS: Record<StreetKind, number> = {
  lamp: 250, palm: 90, hydrant: 300, bench: 150, bin: 20, newsbox: 45, mailbox: 90,
  planter: 600, bikerack: 70, cafe: 25, stall: 110, cart: 140, signal: 400,
};

/**
 * AI-driven cars (traffic, police) keep the old forgiving contact: rooted things and poles
 * tip over and breakaway things fly, for this fraction of speed kept, no damage; they pass
 * signal poles. Their routing clips the kerb at corners (harmless before poles were solid),
 * and making those real crashes wrecks pursuits (tests/policefun.test.ts).
 */
export const AI_DRAG: Record<StreetKind, number> = {
  lamp: 0.9, palm: 0.85, hydrant: 0.95, bench: 0.93, bin: 0.97, newsbox: 0.97, mailbox: 0.96,
  planter: 0.92, bikerack: 0.95, cafe: 0.97, stall: 0.92, cart: 0.94, signal: 1,
};

/**
 * Height (m) of the solid part of rooted things and thin poles that stops a round: lamp and
 * signal poles, tree trunks (palms: the trunk; the crown doesn't stop anything), a planter.
 */
export const PROP_SHOT_HEIGHT: Partial<Record<StreetKind, number>> = { lamp: 6, palm: 7, signal: 5.5, planter: 0.75 };

/**
 * Damage (health points) to someone struck by a thrown thing of `mass` kg at `speed` m/s:
 * a bin barely bruises, a bench or a cart at speed hurts badly. Capped at 60.
 */
export function strikeDamage(mass: number, speed: number): number {
  if (speed < 3) return 0;
  return Math.min(60, (Math.min(mass, 300) * speed) / 45);
}

/** A thrown or falling thing this heavy (kg) and fast (m/s) knocks people off their feet. */
export function strikeKnocksDown(mass: number, speed: number): boolean {
  return mass >= 40 && speed >= 4;
}

/**
 * The stretch of ground a downed item sweeps (people on it are struck): a thrown thing flies
 * from its spot to where it comes to rest; a pole falls its own length along the fall direction.
 * Null for things that only tip over in place (and a tank's flattening).
 */
export function strikePath(p: StreetItem, f: FallenProp): { ax: number; az: number; bx: number; bz: number; w: number; speed: number } | null {
  if (f.how === 'thrown') return f.speed >= 3 ? { ax: p.x, az: p.z, bx: f.rx, bz: f.rz, w: p.r + 0.2, speed: f.speed } : null;
  if (f.how === 'bend' || f.how === 'snap') {
    const len = (PROP_SHOT_HEIGHT[p.kind] ?? 5) * 0.9;
    // The top comes down fast (a falling pole's tip lands at ~sqrt(3 g L)).
    return { ax: p.x + f.dx * 0.8, az: p.z + f.dz * 0.8, bx: p.x + f.dx * len, bz: p.z + f.dz * len, w: 0.45, speed: Math.sqrt(3 * 9.8 * len) };
  }
  return null;
}

/** Breakaway things heavy enough to dent the car. */
const DENTS = 85;

/** Breakaway things are knocked away above this speed (m/s); slower, the car just nudges past. */
export const KNOCK_SPEED = 1.5;
/** Thin lamp posts go down above this closing speed (~40 km/h); slower, they stop you. */
export const POLE_BREAK_SPEED = 11.1;
/** Heavy vehicles (bus, trucks, armored van, SWAT) snap avenue lamps above this (m/s). */
export const SNAP_SPEED = 12;
/** What counts as a heavy vehicle (kg). */
export const HEAVY_MASS = 4500;
/** Fallen props are tidied up once you're this far away and they've been down a while. */
export const RESET_DIST = 260;
export const RESET_AGE = 45;

export type FallKind = 'tip' | 'bend' | 'snap' | 'thrown' | 'flat';

export interface FallenProp {
  /** Simulation time it was hit. */
  t: number;
  /** Direction it falls / flies (unit vector on the ground). */
  dx: number;
  dz: number;
  /** How it went down. */
  how: FallKind;
  /** Launch speed (m/s) of a thrown thing (0 for things that tip over). */
  speed: number;
  /** Where it comes to rest (thrown things travel; poles stay at their base). */
  rx: number;
  rz: number;
}

/** What a vehicle did to a street item this step. */
export interface PropHit {
  index: number;
  kind: StreetKind;
  /** 'blocked': a rooted thing (or a slow hit on a thin pole) stopped the car. */
  how: FallKind | 'blocked';
  /** Closing speed (m/s). */
  impact: number;
}

/** The minimal vehicle `hit` needs (detection only, no physics). */
export interface KnockVehicle {
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  spec: { length: number; width: number };
}

/** Low things people on foot meet as boxes (length along the local x, depth, top height). */
const LOW_SHAPE: Partial<Record<StreetKind, { len: number; depth: number; h: number }>> = {
  planter: { len: 1.2, depth: 0.6, h: 0.75 },
  bench: { len: 1.8, depth: 0.6, h: 0.8 },
};

type StreetCity = Pick<City, 'props'> & Partial<Pick<City, 'roadsX' | 'roadsZ' | 'traffic' | 'forEachSolidNear' | 'groundHeight'>>;

const CELL = 8;

/** Deterministic young-tree pick (the renderer's shortest trees). */
function isSapling(p: Prop): boolean {
  return p.kind === 'palm' && Math.abs(Math.sin(p.rot * 5)) < 0.22;
}

function nearestRoad(roads: readonly { c: number; width: number; avenue: boolean }[], v: number): { c: number; width: number; avenue: boolean } | null {
  let best = null;
  let bd = Infinity;
  for (const r of roads) {
    const d = Math.abs(r.c - v) - r.width / 2;
    if (d < bd) (bd = d), (best = r);
  }
  return bd < 4 ? best : null;
}

/** Classify a city prop. */
export function classify(city: StreetCity, p: Prop): StreetItem {
  const base = { kind: p.kind, x: p.x, z: p.z, r: PROP_RADIUS[p.kind], mass: PROP_MASS[p.kind], snaps: false };
  if (p.kind === 'lamp') {
    // Lamps along an x-running kerb (rot 0 / PI) light a road of roadsZ; the others one of roadsX.
    const alongX = Math.abs(Math.sin(p.rot)) < 0.5;
    const road = city.roadsX && city.roadsZ ? nearestRoad(alongX ? city.roadsZ : city.roadsX, alongX ? p.z : p.x) : null;
    if (road?.avenue) return { ...base, cls: 'rooted', r: 0.28, snaps: true };
    return { ...base, cls: 'pole' };
  }
  if (p.kind === 'palm') {
    if (isSapling(p)) return { ...base, cls: 'breakaway', r: 0.2, sapling: true };
    return { ...base, cls: 'rooted' };
  }
  if (p.kind === 'planter') return { ...base, cls: 'rooted' };
  return { ...base, cls: 'breakaway' };
}

/**
 * Traffic-signal poles, placed exactly as the renderer places them: on the near-right
 * corner of every approach to every junction, in traffic-graph order.
 */
export function signalPoles(city: Pick<City, 'traffic' | 'roadsX' | 'roadsZ'>): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (const n of city.traffic.nodes) {
    for (const nb of city.traffic.neighbours(n.id)) {
      const m = city.traffic.nodes[nb];
      const dx = n.x - m.x;
      const dz = n.z - m.z;
      const len = Math.hypot(dx, dz);
      const ux = dx / len;
      const uz = dz / len;
      const axis = Math.abs(ux) > Math.abs(uz) ? 'x' : 'z';
      const travelRoad = axis === 'z' ? city.roadsX[n.gx] : city.roadsZ[n.gz];
      const crossRoad = axis === 'z' ? city.roadsZ[n.gz] : city.roadsX[n.gx];
      // right(h) for h = atan2(ux, uz) is (-uz, ux).
      const rx = -uz;
      const rz = ux;
      out.push({
        x: n.x + rx * (travelRoad.width / 2 + 1) - ux * (crossRoad.width / 2 + 1),
        z: n.z + rz * (travelRoad.width / 2 + 1) - uz * (crossRoad.width / 2 + 1),
      });
    }
  }
  return out;
}

export class StreetProps {
  /** Everything a vehicle can hit: city props (same indices), then signal poles. */
  readonly items: StreetItem[];
  /** item index → how it went down. */
  readonly fallen = new Map<number, FallenProp>();
  private grid = new Map<number, number[]>();
  /** rayBlock's per-query visit marks (no Set per shot). */
  private stamp: Int32Array = new Int32Array(0);
  private query = 0;

  constructor(private readonly city: StreetCity) {
    this.items = city.props.map((p) => classify(city, p));
    if (city.traffic && city.roadsX && city.roadsZ) {
      for (const s of signalPoles(city as Pick<City, 'traffic' | 'roadsX' | 'roadsZ'>)) {
        this.items.push({ kind: 'signal', x: s.x, z: s.z, cls: 'rooted', r: PROP_RADIUS.signal, mass: PROP_MASS.signal, snaps: false });
      }
    }
    this.items.forEach((p, i) => {
      const k = key(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
      let list = this.grid.get(k);
      if (!list) this.grid.set(k, (list = []));
      list.push(i);
    });
  }

  private near(x: number, z: number, reach: number, fn: (i: number, p: StreetItem) => void): void {
    const cx0 = Math.floor((x - reach) / CELL);
    const cx1 = Math.floor((x + reach) / CELL);
    const cz0 = Math.floor((z - reach) / CELL);
    const cz1 = Math.floor((z + reach) / CELL);
    for (let gx = cx0; gx <= cx1; gx++) {
      for (let gz = cz0; gz <= cz1; gz++) {
        const list = this.grid.get(key(gx, gz));
        if (list) for (const i of list) if (!this.fallen.has(i)) fn(i, this.items[i]);
      }
    }
  }

  /**
   * A round along (o + d t), t in [0, tMax]: the first standing tree trunk, lamp or signal pole
   * (or planter) it really crosses, by the item's own radius and height. Returns that t, or tMax.
   * Saplings and loose furniture don't stop rounds; fallen things don't either.
   */
  rayBlock(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, tMax: number): number {
    const hl = Math.hypot(dx, dz);
    if (hl < 1e-9 || tMax <= 0) return tMax;
    if (this.stamp.length !== this.items.length) this.stamp = new Int32Array(this.items.length);
    const q = ++this.query;
    const len = hl * tMax;
    const steps = Math.max(1, Math.ceil(len / 4));
    let best = tMax;
    for (let k = 0; k <= steps; k++) {
      const t = (tMax * k) / steps;
      if (t > best + 4 / hl) break; // past the nearest hit already
      const x = ox + dx * t;
      const z = oz + dz * t;
      const cx0 = Math.floor((x - 3.5) / CELL);
      const cx1 = Math.floor((x + 3.5) / CELL);
      const cz0 = Math.floor((z - 3.5) / CELL);
      const cz1 = Math.floor((z + 3.5) / CELL);
      for (let gx = cx0; gx <= cx1; gx++) {
        for (let gz = cz0; gz <= cz1; gz++) {
          const list = this.grid.get(key(gx, gz));
          if (!list) continue;
          for (let n = 0; n < list.length; n++) {
            const i = list[n];
            if (this.stamp[i] === q) continue;
            this.stamp[i] = q;
            const p = this.items[i];
            const h = PROP_SHOT_HEIGHT[p.kind];
            if (h === undefined || p.cls === 'breakaway' || this.fallen.has(i)) continue;
            // 2D: ray vs the item's circle.
            const fx = ox - p.x;
            const fz = oz - p.z;
            const a = dx * dx + dz * dz;
            const b = fx * dx + fz * dz;
            const c = fx * fx + fz * fz - p.r * p.r;
            const disc = b * b - a * c;
            if (disc < 0) continue;
            const sq = Math.sqrt(disc);
            let te = (-b - sq) / a;
            const tx = (-b + sq) / a;
            if (tx < 0) continue;
            if (te < 0) te = 0;
            if (te >= best) continue;
            const g = this.city.groundHeight ? this.city.groundHeight(p.x, p.z) : 0;
            // Within the item's height somewhere between entering and leaving the circle.
            const y0 = oy + dy * te;
            const y1 = oy + dy * Math.min(tx, tMax);
            if (Math.max(y0, y1) < g || Math.min(y0, y1) > g + h) continue;
            best = te;
          }
        }
      }
    }
    return best;
  }

  /** Standing items whose footprint overlaps the vehicle's box. */
  private under(v: KnockVehicle, fn: (i: number, p: StreetItem, across: number) => void): void {
    const s = Math.sin(v.heading);
    const c = Math.cos(v.heading);
    this.near(v.x, v.z, Math.max(v.spec.length, v.spec.width) / 2 + 1.5, (i, p) => {
      // Into the car's frame: forward = (sin h, cos h), right = (-cos h, sin h).
      const dx = p.x - v.x;
      const dz = p.z - v.z;
      const along = dx * s + dz * c;
      const across = -dx * c + dz * s;
      if (Math.abs(along) > v.spec.length / 2 + p.r || Math.abs(across) > v.spec.width / 2 + p.r) return;
      fn(i, p, across);
    });
  }

  /** Direction a struck item goes: the way the car was going, off to the side it was struck on. */
  private fallDir(v: KnockVehicle, across: number): { dx: number; dz: number } {
    const sp = Math.hypot(v.vx, v.vz) || 1;
    const s = Math.sin(v.heading);
    const c = Math.cos(v.heading);
    const side = Math.sign(across) * 0.35;
    const fx = v.vx / sp - c * side;
    const fz = v.vz / sp + s * side;
    const fl = Math.hypot(fx, fz) || 1;
    return { dx: fx / fl, dz: fz / fl };
  }

  /** Detection only (no physics): knock over whatever the vehicle is driving through. */
  hit(v: KnockVehicle, time: number): number[] {
    const sp = Math.hypot(v.vx, v.vz);
    if (sp < KNOCK_SPEED) return [];
    const out: number[] = [];
    this.under(v, (i, p, across) => {
      const d = this.fallDir(v, across);
      this.fallen.set(i, { t: time, dx: d.dx, dz: d.dz, how: 'tip', speed: 0, rx: p.x, rz: p.z });
      out.push(i);
    });
    return out;
  }

  /**
   * A vehicle against the street furniture, with physics: rooted things stop it like a
   * wall (crash damage and a jolt through `impactAt`), thin poles go down or stop it,
   * breakaway things are knocked flying for a speed loss by their mass. Call once per
   * step after the vehicle has moved; returns what it hit (for sound and shake).
   */
  collide(v: VehicleState, time: number): PropHit[] {
    const out: PropHit[] = [];
    const sp = Math.hypot(v.vx, v.vz);
    const tank = v.spec.kind === 'tank';
    const heavy = v.spec.mass >= HEAVY_MASS;
    const ai = v.driver === 'npc' || v.driver === 'police';
    this.under(v, (i, p, across) => {
      if (tank) {
        if (sp < KNOCK_SPEED) return;
        const d = this.fallDir(v, across);
        this.fallen.set(i, { t: time, dx: d.dx, dz: d.dz, how: 'flat', speed: 0, rx: p.x, rz: p.z });
        v.vx *= 0.985;
        v.vz *= 0.985;
        out.push({ index: i, kind: p.kind, how: 'flat', impact: sp });
        return;
      }
      if (ai) {
        // AI drivers keep the old, forgiving contact (see AI_DRAG): their routing clips kerbs at
        // corners, and real pole crashes there would wreck police and traffic for no gameplay gain.
        if (p.kind === 'signal' || sp < KNOCK_SPEED) return;
        const d = this.fallDir(v, across);
        if (p.cls === 'breakaway') this.throwItem(v, i, p, across, sp, time, out, true);
        else {
          this.fallen.set(i, { t: time, dx: d.dx, dz: d.dz, how: 'tip', speed: 0, rx: p.x, rz: p.z });
          out.push({ index: i, kind: p.kind, how: 'tip', impact: sp });
        }
        const keep = AI_DRAG[p.kind];
        v.vx *= keep;
        v.vz *= keep;
        return;
      }
      if (p.cls === 'breakaway') {
        if (sp < KNOCK_SPEED) return;
        this.throwItem(v, i, p, across, sp, time, out);
        return;
      }
      // Rooted things and thin poles: contact against the car's collision circles.
      const c = closestContact(v, p);
      if (!c) return;
      const into = c.closing;
      const breaks = into > 0 && (
        (p.cls === 'pole' && (into > POLE_BREAK_SPEED || (heavy && into > 4))) ||
        (p.cls === 'rooted' && p.snaps && heavy && into > SNAP_SPEED)
      );
      if (breaks) {
        const d = this.fallDir(v, across);
        const how: FallKind = p.cls === 'pole' && !heavy ? 'bend' : 'snap';
        this.fallen.set(i, { t: time, dx: d.dx, dz: d.dz, how, speed: 0, rx: p.x, rz: p.z });
        // A lamp standard is no bin: it takes a big bite out of the car's speed.
        const keep = heavy ? (p.cls === 'pole' ? 0.85 : 0.6) : 0.6;
        const lost = sp * (1 - keep);
        v.vx *= keep;
        v.vz *= keep;
        if (lost > v.jolt) (v.jolt = lost), (v.joltZone = 'front');
        v.impact = Math.max(v.impact, lost);
        crashDamage(v, heavy ? 8 + into * 0.8 : 4 + into * 0.7);
        v.damage.front = Math.min(1, v.damage.front + 0.08);
        out.push({ index: i, kind: p.kind, how, impact: into });
        return;
      }
      // A wall: push the car off it and take the hit like any crash.
      v.x += c.nx * c.depth;
      v.z += c.nz * c.depth;
      impactAt(v, p.x + c.nx * p.r, p.z + c.nz * p.r, c.nx, c.nz);
      out.push({ index: i, kind: p.kind, how: 'blocked', impact: Math.max(0, into) });
    });
    return out;
  }

  private throwItem(v: VehicleState, i: number, p: StreetItem, across: number, sp: number, time: number, out: PropHit[], visualOnly = false): void {
    const M = v.spec.mass;
    const m = p.mass;
    const e = 0.3;
    // Momentum: the item leaves at u, the car loses m*u/M.
    const u = (sp * (1 + e) * M) / (M + m);
    const keep = visualOnly ? 1 : Math.max(0.5, 1 - ((1 + e) * m) / (M + m));
    v.vx *= keep;
    v.vz *= keep;
    const lost = sp * (1 - keep);
    if (lost > v.jolt) (v.jolt = lost), (v.joltZone = 'front');
    if (m >= DENTS && !visualOnly) {
      crashDamage(v, (m / 100) * sp * 0.3);
      v.damage.front = Math.min(1, v.damage.front + (m / 100) * sp * 0.002);
    }
    const d = this.fallDir(v, across);
    // Slides / tumbles to a stop (friction ~0.8 g), never through a wall.
    let dist = Math.min(18, (u * u) / (2 * 0.8 * 9.8));
    if (this.city.forEachSolidNear) {
      const ex = p.x + d.dx * dist;
      const ez = p.z + d.dz * dist;
      this.city.forEachSolidNear((p.x + ex) / 2, (p.z + ez) / 2, dist / 2 + 1, -50, 500, (s) => {
        const t = segmentVsAABB(p.x, p.z, ex, ez, s.box);
        if (t >= 0 && t < 1) dist = Math.min(dist, Math.max(0, t * dist - 0.5));
      });
    }
    this.fallen.set(i, { t: time, dx: d.dx, dz: d.dz, how: 'thrown', speed: u, rx: p.x + d.dx * dist, rz: p.z + d.dz * dist });
    out.push({ index: i, kind: p.kind, how: 'thrown', impact: sp });
  }

  /**
   * A blast at (x, z): loose street furniture within `reach` is thrown away from it (further the
   * closer it was, never through a wall), thin poles close in are bent over, and rooted things that
   * can snap go down right next to it. Returns the items that went down.
   */
  blast(x: number, z: number, reach: number, time: number): number[] {
    const out: number[] = [];
    this.near(x, z, reach, (i, p) => {
      const dx = p.x - x;
      const dz = p.z - z;
      const d = Math.hypot(dx, dz);
      if (d >= reach) return;
      const k = 1 - d / reach;
      const ux = d > 1e-3 ? dx / d : 1;
      const uz = d > 1e-3 ? dz / d : 0;
      if (p.cls === 'breakaway') {
        // Light things fly further: launch speed from the impulse over the item's mass.
        const u = Math.min(22, (k * k * 2400) / Math.max(15, p.mass));
        if (u < 2) return;
        let dist = Math.min(18, (u * u) / (2 * 0.8 * 9.8));
        if (this.city.forEachSolidNear) {
          const ex = p.x + ux * dist;
          const ez = p.z + uz * dist;
          this.city.forEachSolidNear((p.x + ex) / 2, (p.z + ez) / 2, dist / 2 + 1, -50, 500, (sol) => {
            const t = segmentVsAABB(p.x, p.z, ex, ez, sol.box);
            if (t >= 0 && t < 1) dist = Math.min(dist, Math.max(0, t * dist - 0.5));
          });
        }
        this.fallen.set(i, { t: time, dx: ux, dz: uz, how: 'thrown', speed: u, rx: p.x + ux * dist, rz: p.z + uz * dist });
        out.push(i);
      } else if ((p.cls === 'pole' && k > 0.55) || (p.cls === 'rooted' && p.snaps && k > 0.75)) {
        this.fallen.set(i, { t: time, dx: ux, dz: uz, how: p.cls === 'pole' ? 'bend' : 'snap', speed: 0, rx: p.x, rz: p.z });
        out.push(i);
      }
    });
    return out;
  }

  /**
   * People on foot against standing poles and trees: push the circle (x, z, r) out of
   * any rooted item or thin pole. Returns the corrected position (unchanged if clear).
   */
  pushOut(x: number, z: number, r: number, lowAsBoxes = false): { x: number; z: number } {
    this.near(x, z, r + 1, (_i, p) => {
      if (p.cls === 'breakaway' || (lowAsBoxes && LOW_SHAPE[p.kind])) return;
      const dx = x - p.x;
      const dz = z - p.z;
      const d = Math.hypot(dx, dz);
      const min = r + p.r;
      if (d >= min) return;
      const nx = d > 1e-6 ? dx / d : 1;
      const nz = d > 1e-6 ? dz / d : 0;
      x = p.x + nx * min;
      z = p.z + nz * min;
    });
    return { x, z };
  }

  /**
   * Low street furniture (planters, benches) as boxes with a top, for people on foot
   * (footCollision.ts): something to vault or stand on. Sizes follow the models
   * (cityMesh.ts: the box's length runs along the prop's local x, (cos rot, -sin rot)).
   * With these, call `pushOut(..., true)` so planters aren't circles as well.
   */
  footBoxes(x: number, z: number, reach: number, fn: (b: FootBox) => void): void {
    this.near(x, z, reach + 1.2, (i, p) => {
      const s = LOW_SHAPE[p.kind];
      if (!s) return;
      const rot = this.city.props[i]?.rot ?? 0;
      const gy = this.city.groundHeight ? this.city.groundHeight(p.x, p.z) : 0;
      // heading = rot: right(rot) = (-cos rot, sin rot) runs along the local x axis, forward across it.
      fn({ x: p.x, z: p.z, heading: rot, hw: s.len / 2, hl: s.depth / 2, y0: gy, y1: gy + s.h, kind: 'prop', id: -1 - i });
    });
  }

  /**
   * Does a straight drive from a to b (half-width hw) pass through a standing
   * rooted item or thin pole? For AI shortcuts (`corridorClear`).
   */
  blocksPath(ax: number, az: number, bx: number, bz: number, hw: number): boolean {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.01) return false;
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    let hit = false;
    this.near((ax + bx) / 2, (az + bz) / 2, len / 2 + hw + 1, (_i, p) => {
      if (hit || p.cls === 'breakaway') return;
      const t = (p.x - ax) * ux + (p.z - az) * uz;
      if (t < 0 || t > len) return;
      const off = Math.abs(-(p.x - ax) * uz + (p.z - az) * ux);
      if (off < hw + p.r) hit = true;
    });
    return hit;
  }

  /** Put props back once nobody's around to see it. */
  tidy(px: number, pz: number, time: number): void {
    for (const [i, f] of this.fallen) {
      const p = this.items[i];
      if (time - f.t > RESET_AGE && Math.hypot(p.x - px, p.z - pz) > RESET_DIST && Math.hypot(f.rx - px, f.rz - pz) > RESET_DIST) this.fallen.delete(i);
    }
  }
}

/** Deepest overlap between the vehicle's collision circles and an item, with the closing speed there. */
function closestContact(v: VehicleState, p: StreetItem): { nx: number; nz: number; depth: number; closing: number } | null {
  let best: { nx: number; nz: number; depth: number; closing: number } | null = null;
  for (const c of collisionCircles(v)) {
    const dx = c.x - p.x;
    const dz = c.z - p.z;
    const d = Math.hypot(dx, dz);
    const depth = c.r + p.r - d;
    if (depth <= 0) continue;
    const nx = d > 1e-6 ? dx / d : Math.sin(v.heading + Math.PI);
    const nz = d > 1e-6 ? dz / d : Math.cos(v.heading + Math.PI);
    // Velocity of the contact point (linear + yaw) along the normal, into the item.
    const rx = p.x + nx * p.r - v.x;
    const rz = p.z + nz * p.r - v.z;
    const k = rz * nx - rx * nz;
    const closing = -(v.vx * nx + v.vz * nz + v.yawRate * k);
    if (!best || depth > best.depth) best = { nx, nz, depth, closing };
  }
  return best;
}

function key(x: number, z: number): number {
  return (x + 4096) * 8192 + (z + 4096);
}
