/**
 * Litter and wind, the pure part (no Three.js, no DOM; renderer-only, so it never touches the sim):
 *
 * - `LITTER_DENSITY`: how much rubbish, cigarette ends and fallen leaves each district has (the docks,
 *   Dogpatch, the Wharf and Mission Flats are dirtier, Palm Crest is swept, parks get leaves, not rubbish).
 * - `litterHash` / `litterRoll`: the deterministic placement rolls (same city, same litter, every load).
 * - `windAt`: a renderer-side wind (direction and gusts from a smooth noise over time): stronger in rain
 *   and at the waterfront, calm in fog, none indoors. `PREVAILING` is its mean direction, so the leaves
 *   drifted downwind of trees (static) and the ones blowing about agree.
 * - `LitterPool` + `stepLitter`: a small pool of loose leaves, paper and plastic bags that tumble, skitter
 *   along the ground, lift in gusts, pile up against walls and kerbs, swirl in a little vortex now and
 *   then, and get pulled along in the slipstream of passing cars and scuffed by people walking through.
 *   Wet: paper goes soggy and stays down, leaves stick. Struct of arrays, no allocation per step.
 */

export type DistrictKey = 'strip' | 'downtown' | 'heights' | 'harbor' | 'coral' | 'canals' | 'westgate' | 'palmcrest' | 'lantern';

/** Per district: rubbish (paper, cups, cans, packets), cigarette ends by doors, loose leaves (x1 = typical). */
export const LITTER_DENSITY: Record<DistrictKey, { rubbish: number; butts: number; leaves: number }> = {
  harbor: { rubbish: 1.7, butts: 1.5, leaves: 0.8 }, // Dogpatch Yards / the docks
  strip: { rubbish: 1.5, butts: 1.8, leaves: 0.6 }, // the Wharf: bars and clubs
  coral: { rubbish: 1.5, butts: 1.4, leaves: 0.9 }, // Mission Flats
  lantern: { rubbish: 1.2, butts: 1.3, leaves: 0.8 },
  downtown: { rubbish: 0.8, butts: 1.2, leaves: 0.6 },
  canals: { rubbish: 0.7, butts: 0.9, leaves: 1.3 },
  westgate: { rubbish: 0.75, butts: 0.9, leaves: 1.3 },
  heights: { rubbish: 0.45, butts: 0.6, leaves: 1.1 },
  palmcrest: { rubbish: 0.12, butts: 0.15, leaves: 0.7 },
};

export function densityOf(id: string): { rubbish: number; butts: number; leaves: number } {
  return LITTER_DENSITY[id as DistrictKey] ?? { rubbish: 1, butts: 1, leaves: 1 };
}

/** Hash of three integers in [0, 1). */
export function litterHash(a: number, b: number, c = 0): number {
  let x = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x165667b1, 0x27d4eb2d);
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39);
  x ^= x >>> 15;
  return (x >>> 0) / 4294967296;
}

/** A seeded stream for one placement site (deterministic). */
export function litterRoll(a: number, b: number, c = 0): () => number {
  let s = (Math.floor(litterHash(a, b, c) * 4294967296) >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Where litter may lie across a street, from the kerb (0) to the road's centre line (half): only the
 * gutter strip by each kerb, never the driving lanes' middle. Returns the chance multiplier at `fromKerb` m.
 */
export function gutterWeight(fromKerb: number): number {
  if (fromKerb < 0) return 0;
  if (fromKerb < 0.35) return 1;
  if (fromKerb > 0.9) return 0;
  return 1 - (fromKerb - 0.35) / 0.55;
}

// ---------------------------------------------------------------------------
// Wind

/** Mean direction the wind blows TOWARDS (unit, XZ): an onshore breeze off the bay (east) bending north. */
export const PREVAILING = { x: -0.857, z: 0.514 };

export interface Wind {
  /** Wind velocity at street level, m/s. */
  x: number;
  z: number;
  /** Its speed, m/s. */
  speed: number;
  /** 0..1: how much of a gust is blowing right now. */
  gust: number;
}

export type WeatherKind = 'clear' | 'fog' | 'rain';

/** Smooth 1D value noise in [0, 1]. */
export function noise1(t: number, seed = 0): number {
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * (3 - 2 * f);
  const a = litterHash(i, seed, 71);
  const b = litterHash(i + 1, seed, 71);
  return a + (b - a) * u;
}

/**
 * The wind at time `t` (seconds). `waterfront` 0..1 (by the bay or a quay: stronger), `indoor` = none.
 * Writes into `out` (no allocation).
 */
export function windAt(t: number, kind: WeatherKind, intensity: number, waterfront: number, indoor: boolean, out: Wind): Wind {
  const base = Math.atan2(PREVAILING.x, PREVAILING.z);
  const ang = base + (noise1(t * 0.011, 1) - 0.5) * 1.6 + (noise1(t * 0.07, 2) - 0.5) * 0.5;
  // Gusts: a few seconds each, a lull between; a slower swell decides how gusty a spell is.
  const spell = noise1(t * 0.02, 3);
  const g = noise1(t * 0.32, 4) * 0.7 + noise1(t * 0.9, 5) * 0.3;
  const gust = Math.max(0, Math.min(1, (g - 0.62 + spell * 0.25) / 0.3));
  let speed = (1.2 + spell * 1.6) * (1 + gust * 2.2);
  if (kind === 'rain') speed *= 1.35 + 0.6 * Math.max(0, Math.min(1, intensity));
  else if (kind === 'fog') speed *= 0.4;
  speed *= 1 + 0.5 * Math.max(0, Math.min(1, waterfront));
  if (indoor) speed = 0;
  out.x = Math.sin(ang) * speed;
  out.z = Math.cos(ang) * speed;
  out.speed = speed;
  out.gust = indoor ? 0 : gust;
  return out;
}

/** How hard the street trees sway for a wind speed (1 = the old fixed sway). */
export function swayAmp(speed: number): number {
  return Math.min(2.2, 0.45 + speed * 0.22);
}

// ---------------------------------------------------------------------------
// Loose debris

export const LEAF = 0;
export const PAPER = 1;
export const BAG = 2;

/**
 * Per kind: drag towards the air (1/s), lift per m/s of wind on the ground, wind needed to move it on the
 * ground (m/s), how fast its fall settles (1/s) to its sinking speed (m/s), and its size (m).
 */
export const KIND = [
  { drag: 2.4, lift: 0.22, move: 1.6, fall: 3.2, sink: 1.0, size: 0.075 }, // leaf
  { drag: 1.7, lift: 0.16, move: 2.3, fall: 2.2, sink: 1.4, size: 0.2 }, // paper
  { drag: 2.8, lift: 0.34, move: 1.6, fall: 4.5, sink: 0.7, size: 0.36 }, // plastic bag
] as const;


export class LitterPool {
  readonly n: number;
  readonly px: Float32Array;
  readonly py: Float32Array;
  readonly pz: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
  /** Orientation (Euler XYZ) and spin. */
  readonly rx: Float32Array;
  readonly ry: Float32Array;
  readonly rz: Float32Array;
  readonly sx: Float32Array;
  readonly sy: Float32Array;
  readonly sz: Float32Array;
  readonly kind: Uint8Array;
  /** Ground under it last step. */
  readonly gy: Float32Array;
  /** Seconds since it last moved (recycled when long still and out of the way). */
  readonly still: Float32Array;
  /** 0..1: soaked (stuck down). */
  readonly soak: Float32Array;
  /** Per piece tint / shape pick (0..1). */
  readonly look: Float32Array;
  /** The little whirl: centre, radius, strength (m/s), time left. */
  vortex = { x: 0, z: 0, r: 0, s: 0, t: 0 };
  private seed = 1;
  constructor(n: number) {
    this.n = n;
    const f = () => new Float32Array(n);
    this.px = f(); this.py = f(); this.pz = f();
    this.vx = f(); this.vy = f(); this.vz = f();
    this.rx = f(); this.ry = f(); this.rz = f();
    this.sx = f(); this.sy = f(); this.sz = f();
    this.gy = f(); this.still = f(); this.soak = f(); this.look = f();
    this.kind = new Uint8Array(n);
  }
  /** Deterministic stream for the pool's own rolls (hops, flutter). */
  rnd(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
  /** Put piece `i` down at rest at a point. */
  place(i: number, kind: number, x: number, y: number, z: number, look: number): void {
    this.kind[i] = kind;
    this.px[i] = x; this.py[i] = y; this.pz[i] = z;
    this.gy[i] = y;
    this.vx[i] = 0; this.vy[i] = 0; this.vz[i] = 0;
    this.rx[i] = 0; this.rz[i] = 0; this.ry[i] = look * Math.PI * 2;
    this.sx[i] = 0; this.sy[i] = 0; this.sz[i] = 0;
    this.still[i] = 0;
    this.soak[i] = 0;
    this.look[i] = look;
  }
}

/** What the pieces need to know about the street (renderer supplies it from the city). */
export interface LitterWorld {
  ground(x: number, z: number): number;
  /** A wall (building footprint) here. */
  wall(x: number, z: number): boolean;
  /** Up on the pavement behind a kerb (a step for things sliding along the road). */
  kerb(x: number, z: number): boolean;
  /** Water here (pieces that land on it are recycled). */
  water(x: number, z: number): boolean;
}

/**
 * Things that stir the air: `movers[k*5 .. k*5+4]` = x, z, vx, vz, kind (1 = vehicle, 0 = person),
 * `count` of them. Filled by the renderer from the sim each frame (no allocation).
 */
export interface Movers {
  data: Float32Array;
  count: number;
}

const ON_GROUND = 0.015;

/** Effective air velocity at a point: the wind, a vortex, and car slipstreams. Writes into `out` [x, z, up]. */
export function airAt(pool: LitterPool, x: number, z: number, y: number, wind: Wind, movers: Movers, out: Float32Array): void {
  let ax = wind.x;
  let az = wind.z;
  // A gust holds light things up a little longer.
  let up = wind.gust * wind.speed * 0.08;
  // Gusts swirl: the direction wanders a little piece to piece.
  const v = pool.vortex;
  if (v.t > 0 && v.r > 0) {
    const dx = x - v.x;
    const dz = z - v.z;
    const d = Math.hypot(dx, dz);
    if (d < v.r * 1.6 && d > 1e-3) {
      const fall = d < v.r ? d / v.r : Math.max(0, 1 - (d - v.r) / (v.r * 0.6));
      const life = Math.min(1, v.t / 1.5);
      const s = v.s * fall * life;
      // Tangential (anticlockwise seen from above), a little inward, lifting in the middle.
      ax += (-dz / d) * s - (dx / d) * s * 0.25;
      az += (dx / d) * s - (dz / d) * s * 0.25;
      up += s * 0.6 * (1 - 0.5 * Math.min(1, d / v.r));
    }
  }
  // Slipstream: a car drags air along behind and beside it (and kicks it up just behind).
  const m = movers.data;
  for (let k = 0; k < movers.count; k++) {
    const o = k * 5;
    const dx = x - m[o];
    const dz = z - m[o + 1];
    if (dx * dx + dz * dz > 225) continue;
    const mvx = m[o + 2];
    const mvz = m[o + 3];
    const sp = Math.hypot(mvx, mvz);
    if (m[o + 4] > 0.5) {
      if (sp < 3) continue;
      const fx = mvx / sp;
      const fz = mvz / sp;
      const along = dx * fx + dz * fz;
      const lat = Math.abs(dx * fz - dz * fx);
      if (along > 2.5 || along < -14 || lat > 2.8 || y > 1.5) continue;
      const k1 = (1 - lat / 2.8) * (along > 0 ? 1 - along / 2.5 : Math.exp(along / 5));
      const pull = sp * 0.55 * k1;
      ax += fx * pull;
      az += fz * pull;
      // Outwash beside the car and turbulence close behind.
      const side = dx * fz - dz * fx >= 0 ? 1 : -1;
      ax += fz * side * pull * 0.25;
      az += -fx * side * pull * 0.25;
      up += pull * 0.3 * (lat < 1.6 ? 1 : 0.4);
    } else {
      // Someone walking through: scuffed along with their feet.
      if (sp < 0.4) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 > 0.42 * 0.42 || y > 0.4) continue;
      const k1 = 1 - Math.sqrt(d2) / 0.42;
      ax += mvx * 2.5 * k1;
      az += mvz * 2.5 * k1;
      up += sp * 1.2 * k1;
    }
  }
  out[0] = ax;
  out[1] = az;
  out[2] = up;
}

const AIR = new Float32Array(3);
const flat = (a: number) => Math.round(a / Math.PI) * Math.PI;

/**
 * One step of the loose debris. `wet` 0..1 (street wetness): soaked paper stays down, leaves stick.
 * Pure and allocation-free; deterministic for the same inputs.
 */
export function stepLitter(pool: LitterPool, dt: number, wind: Wind, wet: number, world: LitterWorld, movers: Movers): void {
  const v = pool.vortex;
  if (v.t > 0) v.t = Math.max(0, v.t - dt);
  for (let i = 0; i < pool.n; i++) {
    const K = KIND[pool.kind[i]];
    let x = pool.px[i];
    let y = pool.py[i];
    let z = pool.pz[i];
    let vx = pool.vx[i];
    let vy = pool.vy[i];
    let vz = pool.vz[i];
    // Rain soaks things lying in it; they dry slowly.
    const soakTo = pool.kind[i] === BAG ? wet * 0.4 : wet;
    pool.soak[i] += (soakTo - pool.soak[i]) * Math.min(1, dt * (soakTo > pool.soak[i] ? 0.5 : 0.05));
    const soak = pool.soak[i];
    airAt(pool, x, z, y - pool.gy[i], wind, movers, AIR);
    const ax = AIR[0];
    const az = AIR[1];
    const aSp = Math.hypot(ax, az);
    const g = pool.gy[i];
    const grounded = y <= g + ON_GROUND && vy <= 0.05;
    // Soggy paper and wet leaves need far more to shift (and never lift).
    const need = K.move * (1 + soak * (pool.kind[i] === PAPER ? 6 : 3.5));
    const liftK = K.lift * (1 - soak * 0.95);
    if (grounded) {
      y = g;
      vy = 0;
      if (aSp > need || AIR[2] > 1) {
        // Skitter: pushed along by the part of the wind above the threshold; a hop now and then in a gust.
        // (Kicked up from below (a foot, a car's wake): carried along with that air, whatever the threshold.)
        const push = Math.max((aSp - need) / Math.max(aSp, 1e-3), AIR[2] > 1 ? 0.6 : 0);
        vx += (ax * push - vx) * Math.min(1, K.drag * 0.7 * dt);
        vz += (az * push - vz) * Math.min(1, K.drag * 0.7 * dt);
        const hop = (aSp - need) * liftK + AIR[2] * (1 - soak);
        if (hop > 0.4 && pool.rnd() < dt * (0.35 + hop * 0.8)) vy = hop * (0.5 + pool.rnd() * 0.7);
      } else {
        // Friction: it settles.
        const f = Math.exp(-7 * dt);
        vx *= f;
        vz *= f;
      }
    } else {
      // In the air: carried by the wind, falling at its own (slow) terminal speed, fluttering.
      const kd = Math.min(1, K.drag * dt);
      vx += (ax - vx) * kd;
      vz += (az - vz) * kd;
      // Falls at its own slow sinking speed (soaked: like a stone), held up by rising air.
      const vT = -K.sink - soak * 4 + AIR[2] * (1 - soak);
      vy += (vT - vy) * Math.min(1, K.fall * dt);
      const fl = Math.sin(pool.rx[i] * 2 + pool.look[i] * 9) * 0.9;
      vx += fl * dt * (1 - soak);
      vz += Math.cos(pool.rz[i] * 2 + pool.look[i] * 5) * 0.9 * dt * (1 - soak);
    }
    // Move, stopped by walls (they pile up against them) and, low down, by the kerb step.
    let nx = x + vx * dt;
    let nz = z + vz * dt;
    const low = y - g < 0.1;
    const kerbHere = world.kerb(x, z);
    if (world.wall(nx, z) || (low && !kerbHere && world.kerb(nx, z) && Math.abs(vx) < 3)) {
      nx = x;
      vx = -vx * 0.15;
    }
    if (world.wall(nx, nz) || (low && !kerbHere && world.kerb(nx, nz) && Math.abs(vz) < 3)) {
      nz = z;
      vz = -vz * 0.15;
    }
    x = nx;
    z = nz;
    y += vy * dt;
    const ng = world.ground(x, z);
    pool.gy[i] = ng;
    if (y < ng) {
      y = ng;
      if (vy < 0) vy = 0;
    }
    // Spin: tumbling in the air, flipping along the ground, settling flat when still.
    const hs = Math.hypot(vx, vz);
    const airborne = y > ng + ON_GROUND;
    const spin = airborne ? 3 + hs * 1.5 : hs * 6;
    const target = airborne ? spin : 0;
    pool.sx[i] += ((pool.look[i] - 0.5) * 2 * target - pool.sx[i]) * Math.min(1, dt * 3);
    pool.sz[i] += ((pool.look[i] > 0.5 ? 1 : -1) * target * 0.7 - pool.sz[i]) * Math.min(1, dt * 3);
    pool.sy[i] = (vx * 0.7 - vz * 0.5) * (airborne ? 1 : 0.4);
    pool.rx[i] += pool.sx[i] * dt;
    pool.ry[i] += pool.sy[i] * dt;
    pool.rz[i] += pool.sz[i] * dt;
    if (!airborne) {
      // Lie flat: ease to the nearest face down / face up.
      const e = Math.min(1, dt * (hs < 0.3 ? 6 : 1.5));
      pool.rx[i] += (flat(pool.rx[i]) - pool.rx[i]) * e;
      pool.rz[i] += (flat(pool.rz[i]) - pool.rz[i]) * e;
    }
    pool.still[i] = hs + Math.abs(vy) < 0.05 ? pool.still[i] + dt : 0;
    pool.px[i] = x;
    pool.py[i] = y;
    pool.pz[i] = z;
    pool.vx[i] = vx;
    pool.vy[i] = vy;
    pool.vz[i] = vz;
  }
}

/** Start a little whirl at a point (a street corner, a doorway) if none is going. */
export function startVortex(pool: LitterPool, x: number, z: number, r: number, strength: number, time: number): boolean {
  if (pool.vortex.t > 0) return false;
  pool.vortex.x = x;
  pool.vortex.z = z;
  pool.vortex.r = r;
  pool.vortex.s = strength;
  pool.vortex.t = time;
  return true;
}
