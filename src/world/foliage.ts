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

/** Unit vectors at 45 degree steps (x, z pairs). */
const DIRS = Float64Array.from({ length: 16 }, (_, i) => (i % 2 ? Math.sin : Math.cos)((Math.floor(i / 2) * Math.PI) / 4));

/** Clumps of shrubs on the park lawns (their own seeded stream: the city's layout is unchanged). */
function parkBushes(city: City): FoliageItem[] {
  const out: FoliageItem[] = [];
  const rng = new Rng((city.seed * 7919 + 101) >>> 0);
  const palms = city.props.filter((p) => p.kind === 'palm' || p.kind === 'bench');
  // Lawn all round (8 ways: a bush checked only along the axes hung over a lake shore on the diagonal,
  // its root in the air over the water), with a hand's room to spare (lakes: off the waterline's mud and sand).
  const lawn = (x: number, z: number, r: number) => {
    if (city.groundKind(x, z) !== 'grass') return false;
    const e = r + 0.3;
    for (let k = 0; k < 8; k++) {
      const px = x + e * DIRS[k * 2];
      const pz = z + e * DIRS[k * 2 + 1];
      // (and not on a lake's bank: a bush seated on that slope stood half out of it)
      if (city.groundKind(px, pz) !== 'grass' || city.onBank(px, pz)) return false;
    }
    return true;
  };
  const clear = (x: number, z: number, r: number) =>
    lawn(x, z, r) &&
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

/**
 * Where an item meets the ground: the height at each end along its axis (bushes: both the
 * same), each the lowest point across its width there, and never above the ground in the
 * middle either. The renderer runs the base in a straight line from one end to the other and
 * sinks it a little more, so nothing floats on a slope and nothing is buried more than a hand.
 */
export function footing(it: FoliageItem, ground: (x: number, z: number) => number): { y0: number; y1: number } {
  const cx = it.az;
  const cz = -it.ax;
  const low = (t: number) => {
    const x = it.x + it.ax * t;
    const z = it.z + it.az * t;
    return Math.min(ground(x, z), ground(x + cx * it.hw, z + cz * it.hw), ground(x - cx * it.hw, z - cz * it.hw));
  };
  if (it.kind === 'bush') {
    const r = it.hl * 0.7;
    const y = Math.min(low(0), low(r), low(-r));
    return { y0: y, y1: y };
  }
  let y0 = low(-it.hl);
  let y1 = low(it.hl);
  // Ground that dips between the ends: drop the line to it.
  let sag = 0;
  for (let k = -10; k <= 10; k++) {
    const f = k / 10;
    const line = y0 + ((y1 - y0) * (f + 1)) / 2;
    sag = Math.max(sag, line - low(f * it.hl));
  }
  y0 -= sag;
  y1 -= sag;
  return { y0, y1 };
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
  /** Per-item stamp of the last query that visited it (dedupes grid cells without a Set per call). */
  private seen: Uint32Array;
  private query = 0;

  private newQuery(): number {
    if (++this.query === 0xffffffff) {
      this.seen.fill(0);
      this.query = 1;
    }
    return this.query;
  }

  constructor(city: City | { items: FoliageItem[] }) {
    this.items = 'items' in city ? city.items : [...villaHedges(city), ...parkBushes(city)];
    this.seen = new Uint32Array(this.items.length);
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
    const q = this.newQuery();
    for (let gx = Math.floor((v.x - reach) / CELL); gx <= Math.floor((v.x + reach) / CELL); gx++) {
      for (let gz = Math.floor((v.z - reach) / CELL); gz <= Math.floor((v.z + reach) / CELL); gz++) {
        const list = this.grid.get(key(gx, gz));
        if (!list) continue;
        for (const i of list) {
          if (this.seen[i] === q) continue;
          this.seen[i] = q;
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

  /**
   * A blast at (x, z): hedges and bushes within `reach` are flattened away from it (blown over,
   * like a car ploughing through: they stand back up later, `tidy`). Returns the indices.
   */
  blast(x: number, z: number, reach: number, time: number): number[] {
    const out: number[] = [];
    const q = this.newQuery();
    for (let gx = Math.floor((x - reach) / CELL); gx <= Math.floor((x + reach) / CELL); gx++) {
      for (let gz = Math.floor((z - reach) / CELL); gz <= Math.floor((z + reach) / CELL); gz++) {
        const list = this.grid.get(key(gx, gz));
        if (!list) continue;
        for (const i of list) {
          if (this.seen[i] === q || this.flat.has(i)) continue;
          this.seen[i] = q;
          const p = this.items[i];
          // Nearest point of the item's box to the blast.
          const dx = x - p.x;
          const dz = z - p.z;
          const a = Math.max(-p.hl, Math.min(p.hl, dx * p.ax + dz * p.az));
          const b = Math.max(-p.hw, Math.min(p.hw, dx * p.az - dz * p.ax));
          const nx = p.x + p.ax * a + p.az * b;
          const nz = p.z + p.az * a - p.ax * b;
          const d = Math.hypot(nx - x, nz - z);
          if (d >= reach) continue;
          const ux = d > 1e-3 ? (nx - x) / d : 1;
          const uz = d > 1e-3 ? (nz - z) / d : 0;
          this.flat.set(i, { t: time, touched: time, dx: ux, dz: uz, speed: 12 * (1 - d / reach) });
          out.push(i);
        }
      }
    }
    return out;
  }

  /** Standing items near a point (flattened ones can be stepped over). */
  private standing(x: number, z: number, r: number, fn: (i: number, p: FoliageItem) => void): void {
    const q = this.newQuery();
    for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++) {
      for (let gz = Math.floor((z - r) / CELL); gz <= Math.floor((z + r) / CELL); gz++) {
        const list = this.grid.get(key(gx, gz));
        if (!list) continue;
        for (const i of list) {
          if (this.seen[i] === q || this.flat.has(i)) continue;
          this.seen[i] = q;
          fn(i, this.items[i]);
        }
      }
    }
  }

  /** Point in an item's local frame: distance along its axis and across it. */
  private static local(p: FoliageItem, x: number, z: number): { u: number; w: number } {
    const dx = x - p.x;
    const dz = z - p.z;
    return { u: dx * p.ax + dz * p.az, w: dx * p.az - dz * p.ax };
  }

  /**
   * Someone on foot (radius r) at (x, z): pushed back out of any standing hedge or bush
   * (hedges are boxes, bushes round). Flattened ones can be walked over.
   */
  pushOut(x: number, z: number, r: number): { x: number; z: number } {
    this.standing(x, z, r + 3, (_i, p) => {
      if (p.kind === 'bush') {
        const dx = x - p.x;
        const dz = z - p.z;
        const d = Math.hypot(dx, dz);
        const min = r + p.hw * 0.85;
        if (d >= min) return;
        const nx = d > 1e-6 ? dx / d : 1;
        const nz = d > 1e-6 ? dz / d : 0;
        x = p.x + nx * min;
        z = p.z + nz * min;
        return;
      }
      const { u, w } = Foliage.local(p, x, z);
      const ou = p.hl + r - Math.abs(u);
      const ow = p.hw + r - Math.abs(w);
      if (ou <= 0 || ow <= 0) return;
      // Out the shorter way: through the side (or past the end of the run).
      if (ow < ou) {
        const s = (w >= 0 ? 1 : -1) * ow;
        x += p.az * s;
        z += -p.ax * s;
      } else {
        const s = (u >= 0 ? 1 : -1) * ou;
        x += p.ax * s;
        z += p.az * s;
      }
    });
    return { x, z };
  }

  /** Does a straight walk / drive from a to b (half width hw) cross a standing hedge or bush? (AI shortcuts.) */
  blocksPath(ax: number, az: number, bx: number, bz: number, hw: number): boolean {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.01) return false;
    let hit = false;
    const n = Math.ceil(len / 0.5);
    this.standing((ax + bx) / 2, (az + bz) / 2, len / 2 + hw + 3, (_i, p) => {
      if (hit) return;
      for (let k = 0; k <= n && !hit; k++) {
        const x = ax + ((bx - ax) * k) / n;
        const z = az + ((bz - az) * k) / n;
        if (p.kind === 'bush') hit = Math.hypot(x - p.x, z - p.z) < p.hw * 0.85 + hw;
        else {
          const { u, w } = Foliage.local(p, x, z);
          hit = Math.abs(u) < p.hl + hw && Math.abs(w) < p.hw + hw;
        }
      }
    });
    return hit;
  }

  /**
   * How far a round from (ox, oy, oz) along (dx, dy, dz) gets before a standing hedge stops it
   * (dense clipped privet; loose shrubs let it through). `ground` gives each hedge's base.
   * Returns the ray parameter, or `max` if nothing stops it.
   */
  stopsRound(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, ground: (x: number, z: number) => number): number {
    let best = max;
    const ex = ox + dx * max;
    const ez = oz + dz * max;
    const q = this.newQuery();
    const steps = Math.ceil((Math.hypot(ex - ox, ez - oz) || 1) / CELL) + 1;
    for (let s = 0; s <= steps; s++) {
      const x = ox + ((ex - ox) * s) / steps;
      const z = oz + ((ez - oz) * s) / steps;
      const list = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
      if (!list) continue;
      for (const i of list) {
        if (this.seen[i] === q || this.flat.has(i)) continue;
        this.seen[i] = q;
        const p = this.items[i];
        if (p.kind !== 'hedge') continue;
        // Slab test in the hedge's frame (it stands from its base to base + h).
        const lu = (ox - p.x) * p.ax + (oz - p.z) * p.az;
        const lw = (ox - p.x) * p.az - (oz - p.z) * p.ax;
        const du = dx * p.ax + dz * p.az;
        const dw = dx * p.az - dz * p.ax;
        let t0 = 0;
        let t1 = best;
        const slab = (o: number, d: number, h: number) => {
          if (Math.abs(d) < 1e-9) return Math.abs(o) <= h;
          let a = (-h - o) / d;
          let b = (h - o) / d;
          if (a > b) [a, b] = [b, a];
          t0 = Math.max(t0, a);
          t1 = Math.min(t1, b);
          return t0 <= t1;
        };
        if (!slab(lu, du, p.hl) || !slab(lw, dw, p.hw)) continue;
        const y = oy + dy * t0;
        const base = ground(ox + dx * t0, oz + dz * t0);
        if (y < base + p.h && t0 < best) best = t0;
      }
    }
    return best;
  }

  /** Grow it all back once nobody's around to see it. */
  tidy(px: number, pz: number, time: number): void {
    for (const [i, f] of this.flat) {
      const p = this.items[i];
      if (time - f.touched > RESET_AGE && Math.hypot(p.x - px, p.z - pz) > RESET_DIST) this.flat.delete(i);
    }
  }
}
