/**
 * Bushes and hedges: soft things a car can drive through. Pure (no Three.js).
 *
 * The clipped hedges round the Palm Crest villas (split into short segments, so a car
 * through the middle flattens one stretch, not the whole row) and clumps of shrubs on
 * the park lawns. A car pushes through: it loses speed by the hedge's mass against its
 * own (more the faster it goes in, like knocking a breakaway prop) and a little more while
 * it ploughs on through, but it is never stopped. What it went through is flattened in
 * the direction of travel (`flat`; the renderer squashes and shakes it and throws out
 * leaves) and grows back once you're well away (the same rule as knockdown.ts).
 * AI cars keep a forgiving contact (they never really go off the road anyway).
 */
import { forward, right } from '../core/math';
import { Rng } from '../core/rng';
import type { VehicleState } from '../vehicle/vehicle';
import type { City } from './city';
import { RESET_AGE, RESET_DIST } from './knockdown';

export type FoliageKind = 'hedge' | 'bush';

export interface FoliageItem {
  kind: FoliageKind;
  x: number;
  z: number;
  /** Unit axis the item runs along (hedges), and its half length / half width (m). */
  ax: number;
  az: number;
  hl: number;
  hw: number;
  /** Height (m). */
  h: number;
  /** Effective mass (kg): how much it slows a car. */
  mass: number;
  /** Variation seed for the renderer (0..1). */
  seed: number;
}

export interface FlatFoliage {
  /** Simulation time it was first driven through. */
  t: number;
  /** Last time a vehicle was in it (leaves keep coming while you plough on). */
  touched: number;
  /** Direction it was pushed over. */
  dx: number;
  dz: number;
  /** Speed it was hit at (m/s). */
  speed: number;
}

/** Hedge segment length (m). */
export const HEDGE_SEGMENT = 2.4;
/** Breaking through takes this share of the momentum exchange (soft branches give). */
const GIVE = 0.9;
/** Ploughing on through foliage: speed lost per second while inside it, per (its mass / the car's). */
const PLOUGH = 2;
/** AI cars: speed kept per item. */
const AI_KEEP = 0.97;

/** The hedges round the Palm Crest villas, the same boxes the renderer used to draw (landmarks.ts). */
function villaHedges(city: Pick<City, 'buildings'>): FoliageItem[] {
  const out: FoliageItem[] = [];
  for (const [bi, b] of city.buildings.entries()) {
    if (b.style !== 'mansion') continue;
    const d = b.door;
    const f = forward(d.facing);
    const r = right(d.facing);
    const bx = (b.box.minX + b.box.maxX) / 2;
    const bz = (b.box.minZ + b.box.maxZ) / 2;
    const bw = b.box.maxX - b.box.minX;
    const bd = b.box.maxZ - b.box.minZ;
    const fw = d.side === 'x-' || d.side === 'x+' ? bd : bw;
    const fd = d.side === 'x-' || d.side === 'x+' ? bw : bd;
    for (const sgn of [-1, 1]) {
      const cx = bx + r.x * sgn * (fw / 2 + 3);
      const cz = bz + r.z * sgn * (fw / 2 + 3);
      const len = fd + 6;
      const n = Math.max(1, Math.round(len / HEDGE_SEGMENT));
      const seg = len / n;
      for (let k = 0; k < n; k++) {
        const t = -len / 2 + seg * (k + 0.5);
        out.push({ kind: 'hedge', x: cx + f.x * t, z: cz + f.z * t, ax: f.x, az: f.z, hl: seg / 2, hw: 0.4, h: 1.4, mass: 260, seed: ((bi * 7 + k * 13 + (sgn + 1)) % 97) / 97 });
      }
    }
  }
  return out;
}

/** Clumps of shrubs on the park lawns (their own seeded stream: the city's layout is unchanged). */
function parkBushes(city: City): FoliageItem[] {
  const out: FoliageItem[] = [];
  const rng = new Rng((city.seed * 7919 + 101) >>> 0);
  const palms = city.props.filter((p) => p.kind === 'palm' || p.kind === 'bench');
  const clear = (x: number, z: number, r: number) =>
    city.groundKind(x, z) === 'grass' && city.groundKind(x + r, z) === 'grass' && city.groundKind(x - r, z) === 'grass' &&
    city.groundKind(x, z + r) === 'grass' && city.groundKind(x, z - r) === 'grass' &&
    !palms.some((p) => Math.hypot(p.x - x, p.z - z) < r + 1.8) && !out.some((o) => Math.hypot(o.x - x, o.z - z) < r + o.hw + 0.3);
  for (const blk of city.blocks) {
    if (!blk.park || blk.lake || blk === city.base?.block) continue;
    const b = blk.box;
    const clusters = rng.int(2, 4);
    for (let c = 0; c < clusters; c++) {
      const cx = rng.range(b.minX + 8, b.maxX - 8);
      const cz = rng.range(b.minZ + 8, b.maxZ - 8);
      const n = rng.int(2, 5);
      for (let i = 0; i < n; i++) {
        const r = rng.range(0.6, 1.15);
        const x = cx + rng.range(-3.5, 3.5);
        const z = cz + rng.range(-3.5, 3.5);
        const h = rng.range(0.8, 1.5);
        const a = rng.range(0, Math.PI);
        const seed = rng.next();
        if (!clear(x, z, r)) continue;
        out.push({ kind: 'bush', x, z, ax: Math.sin(a), az: Math.cos(a), hl: r, hw: r, h, mass: 70 + r * r * 90, seed });
      }
    }
  }
  return out;
}

const CELL = 8;

function key(x: number, z: number): number {
  return (x + 4096) * 8192 + (z + 4096);
}

export class Foliage {
  readonly items: FoliageItem[];
  /** item index → flattened. */
  readonly flat = new Map<number, FlatFoliage>();
  private grid = new Map<number, number[]>();

  constructor(city: City | { items: FoliageItem[] }) {
    this.items = 'items' in city ? city.items : [...villaHedges(city), ...parkBushes(city)];
    this.items.forEach((p, i) => {
      const r = Math.max(p.hl, p.hw);
      for (let gx = Math.floor((p.x - r) / CELL); gx <= Math.floor((p.x + r) / CELL); gx++) {
        for (let gz = Math.floor((p.z - r) / CELL); gz <= Math.floor((p.z + r) / CELL); gz++) {
          const k = key(gx, gz);
          let list = this.grid.get(k);
          if (!list) this.grid.set(k, (list = []));
          list.push(i);
        }
      }
    });
  }

  /** Items whose footprint overlaps the vehicle's box. */
  private under(v: VehicleState, fn: (i: number, p: FoliageItem) => void): void {
    const f = forward(v.heading);
    const r = right(v.heading);
    const reach = Math.max(v.spec.length, v.spec.width) / 2 + 2.5;
    const seen = new Set<number>();
    for (let gx = Math.floor((v.x - reach) / CELL); gx <= Math.floor((v.x + reach) / CELL); gx++) {
      for (let gz = Math.floor((v.z - reach) / CELL); gz <= Math.floor((v.z + reach) / CELL); gz++) {
        const list = this.grid.get(key(gx, gz));
        if (!list) continue;
        for (const i of list) {
          if (seen.has(i)) continue;
          seen.add(i);
          const p = this.items[i];
          const dx = p.x - v.x;
          const dz = p.z - v.z;
          // Separating axes: the car's two axes (the item's own are close enough for these sizes).
          const along = dx * f.x + dz * f.z;
          const across = dx * r.x + dz * r.z;
          const ef = Math.abs(p.hl * (p.ax * f.x + p.az * f.z)) + Math.abs(p.hw * (p.az * f.x - p.ax * f.z));
          const er = Math.abs(p.hl * (p.ax * r.x + p.az * r.z)) + Math.abs(p.hw * (p.az * r.x - p.ax * r.z));
          if (Math.abs(along) > v.spec.length / 2 + ef || Math.abs(across) > v.spec.width / 2 + er) continue;
          fn(i, p);
        }
      }
    }
  }

  /**
   * A vehicle pushing through foliage: speed lost by mass on breaking through, a steady
   * drag while ploughing on, the item flattened the way the car was going. Returns the
   * indices it broke through this step.
   */
  collide(v: VehicleState, time: number, dt: number): number[] {
    const out: number[] = [];
    const sp = Math.hypot(v.vx, v.vz);
    if (sp < 0.3 || v.spec.body === 'boat' || v.airborne) return out;
    const ai = v.driver === 'npc' || v.driver === 'police';
    const tank = v.spec.kind === 'tank';
    let inside = 0;
    this.under(v, (i, p) => {
      inside += p.mass;
      const f = this.flat.get(i);
      if (f) {
        f.touched = time;
        return;
      }
      this.flat.set(i, { t: time, touched: time, dx: v.vx / sp, dz: v.vz / sp, speed: sp });
      out.push(i);
      if (tank) return;
      const M = v.spec.mass;
      // Momentum into the branches: heavier hedges and faster hits take more (never a stop).
      const keep = ai ? AI_KEEP : Math.max(0.55, 1 - GIVE * (p.mass / (M + p.mass)) * (0.75 + Math.min(0.5, sp / 40)));
      v.vx *= keep;
      v.vz *= keep;
      const lost = sp * (1 - keep);
      if (lost > v.jolt) (v.jolt = lost), (v.joltZone = 'front');
    });
    if (inside && !ai && !tank) {
      const k = Math.exp(-PLOUGH * Math.min(1, inside / v.spec.mass) * dt);
      v.vx *= k;
      v.vz *= k;
    }
    return out;
  }

  /** Grow it all back once nobody's around to see it. */
  tidy(px: number, pz: number, time: number): void {
    for (const [i, f] of this.flat) {
      const p = this.items[i];
      if (time - f.touched > RESET_AGE && Math.hypot(p.x - px, p.z - pz) > RESET_DIST) this.flat.delete(i);
    }
  }
}
