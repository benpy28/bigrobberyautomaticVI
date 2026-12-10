/**
 * Throwables and deployables (pure: no Three.js, no DOM, no Math.random). Sold at gun stores, carried as
 * backpack items, put on keys 1-9 like any item. The running game is src/game/throwRun.ts; this file has
 * the catalogue, the projectile physics (an arc, bounces off walls, cars and the ground, rolling, a stop)
 * against an abstract world, the arc preview, smoke sight-blocking and the spike strip's wheel test.
 *
 *  - frag: a timed fuse (FRAG_FUSE) that starts when you pull the pin (fire pressed) and cooks while held.
 *  - sticky: sticks to the first thing it meets (car, wall, ground, person); X sets off every one placed.
 *  - firebomb: a bottle that shatters on impact into a burning patch (FIRE_PATCH_R, FIRE_PATCH_TIME).
 *  - smoke: a cloud up to SMOKE_R that hides you from police, witnesses, CCTV and the helicopter.
 *  - spikes: a strip laid across the road (on foot in front of you, from a car behind it): bursts tyres.
 *  - flashbang: anyone in FLASH_R who can see it is dazed for FLASH_DAZE s (no shooting, no chasing).
 */

export type ThrowKind = 'frag' | 'sticky' | 'firebomb' | 'smoke' | 'spikes' | 'flashbang';

export interface ThrowSpec {
  id: ThrowKind;
  label: string;
  /** kg each. */
  weight: number;
  stack: number;
  /** Gun-store price, each. */
  price: number;
  detail: string;
  /** Seconds from the pin to the bang (frag: cooks in the hand); Infinity: goes off on impact / never. */
  fuse: number;
  /** Throw speed (m/s). */
  speed: number;
  /** Bounciness (0..1) off walls and the ground. */
  bounce: number;
}

const T = (id: ThrowKind, label: string, weight: number, stack: number, price: number, fuse: number, speed: number, bounce: number, detail: string): ThrowSpec =>
  ({ id, label, weight, stack, price, fuse, speed, bounce, detail });

/** Street prices: a few hundred dollars each, so a handful is a real spend when you're starting out ($500). */
export const THROWABLES: Record<ThrowKind, ThrowSpec> = {
  frag: T('frag', 'Frag Grenade', 0.4, 10, 250, 3, 15, 0.35, 'Pull the pin (hold fire), let go to throw. 3 s fuse, it cooks while you hold it'),
  sticky: T('sticky', 'Sticky Bomb', 0.8, 5, 450, Infinity, 13, 0, 'Sticks to cars, walls and people. X sets off every one you placed'),
  firebomb: T('firebomb', 'Firebomb', 0.7, 5, 90, Infinity, 13, 0, 'A bottle of petrol and a rag: a burning patch for 10 s. Sets cars alight'),
  smoke: T('smoke', 'Smoke Grenade', 0.5, 10, 120, 1, 14, 0.3, 'A thick cloud for 20 s: nobody sees through it. Police lose sight of you'),
  spikes: T('spikes', 'Spike Strip', 3.5, 3, 300, Infinity, 0, 0, 'Lay it across the road (from a car: dropped behind you). Bursts tyres. E picks it up'),
  flashbang: T('flashbang', 'Flashbang', 0.4, 10, 180, 1.5, 15, 0.3, 'Dazes everyone who sees it go off for 4 s: they can\'t shoot or chase'),
};

export const THROW_KINDS = Object.keys(THROWABLES) as ThrowKind[];

export function isThrowable(id: string | null | undefined): id is ThrowKind {
  return !!id && Object.prototype.hasOwnProperty.call(THROWABLES, id);
}

// ---------------------------------------------------------------- tuning

export const THROW_G = 9.81;
/** The throw leaves the hand this much above where you aim (rad): a lob, not a pitch. */
export const THROW_LOFT = 0.28;
/** Where it leaves the hand, above your feet. */
export const HAND_HEIGHT = 1.6;
/** Size of the thing (m): what it keeps off surfaces by. */
export const THROW_RADIUS = 0.08;
/** Below this speed on the ground it stops rolling. */
export const REST_SPEED = 0.3;
/** Rolling deceleration on the ground (m/s^2). */
export const ROLL_DECEL = 3.5;
/** Fastest you can throw another. */
export const THROW_COOLDOWN = 0.6;

export const FRAG_FUSE = THROWABLES.frag.fuse;
export const FRAG_RADIUS = 6;
export const FRAG_POWER = 110;
export const STICKY_RADIUS = 6;
export const STICKY_POWER = 150;
/** Sticky bombs go off this far apart when you press X (a ripple, not one bang). */
export const STICKY_STAGGER = 0.12;
/** Most sticky bombs out at once. */
export const STICKY_MAX = 6;

export const FIRE_PATCH_R = 3;
export const FIRE_PATCH_TIME = 10;
/** A car standing in the flames this long catches fire. */
export const FIRE_IGNITE_TIME = 0.4;

export const SMOKE_R = 8;
export const SMOKE_TIME = 20;
/** Seconds to billow to full size, and the last seconds it thins out over. */
export const SMOKE_GROW = 3;
export const SMOKE_FADE = 4;
/** A sight line through this much of a cloud is blocked (someone right beside you in it still sees you). */
export const SMOKE_SEE = 2;
/** Centre of the cloud above the canister. */
export const SMOKE_LIFT = 1.5;
/** Most clouds at once. */
export const SMOKE_MAX = 6;

export const SPIKE_LEN = 4;
export const SPIKE_WIDTH = 0.6;
export const SPIKE_TIME = 120;
/** Picking one back up: within this reach on foot. */
export const SPIKE_PICKUP = 2;
/** Most strips out at once. */
export const SPIKE_MAX = 4;

export const FLASH_R = 10;
export const FLASH_DAZE = 4;

/** Officers who see a live grenade this close get away from it, for SCATTER_TIME s. */
export const SCATTER_R = 9;
export const SCATTER_TIME = 1.6;
export const SCATTER_SPEED = 6.5;

// ---------------------------------------------------------------- physics

/** A thrown thing in the world. */
export interface Projectile {
  id: number;
  kind: ThrowKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds to the bang (Infinity: none). */
  fuse: number;
  /** Lying still. */
  rest: boolean;
  /** In the water (gone to the bottom: only a frag or a sticky still goes off). */
  sunk: boolean;
  /** A sticky bomb stuck to something: a vehicle / person (by id, at an offset in its frame) or the world (-1). */
  stuckTo: 'none' | 'vehicle' | 'ped' | 'world';
  stuckId: number;
  lx: number;
  ly: number;
  lz: number;
  /** The car it came out of (ignored for a moment so it clears it). */
  skipVehicle: number;
  skipT: number;
  age: number;
}

export function newProjectile(id: number, kind: ThrowKind): Projectile {
  return {
    id, kind, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fuse: THROWABLES[kind].fuse, rest: false, sunk: false,
    stuckTo: 'none', stuckId: -1, lx: 0, ly: 0, lz: 0, skipVehicle: -1, skipT: 0, age: 0,
  };
}

/** What the world answers for a segment a + d t, t in [0, 1]. */
export interface TraceHit {
  /** >= 1: nothing in the way. */
  t: number;
  kind: 'none' | 'solid' | 'vehicle' | 'ped';
  id: number;
}

/** The world a projectile flies through (the sim answers with its own traces). */
export interface ThrowWorld {
  /** First thing on the segment (buildings, props, hedges, vehicles, people). Answer in a reused object is fine. */
  trace(ax: number, ay: number, az: number, dx: number, dy: number, dz: number, skipVehicle: number): TraceHit;
  /** The ground (or water surface) under (x, z). */
  floor(x: number, z: number): number;
  /** Water at (x, z)? */
  water(x: number, z: number): boolean;
}

/** What a step of flight met (the first impact this step), or kind 'none'. */
export interface Impact {
  kind: 'none' | 'solid' | 'vehicle' | 'ped' | 'ground' | 'water';
  id: number;
  x: number;
  y: number;
  z: number;
}

export function newImpact(): Impact {
  return { kind: 'none', id: -1, x: 0, y: 0, z: 0 };
}

/** The velocity of a throw towards (yaw, pitch) with the loft added. */
export function throwVelocity(yaw: number, pitch: number, speed: number, out: { vx: number; vy: number; vz: number }): void {
  const a = Math.min(1.35, pitch + THROW_LOFT);
  const c = Math.cos(a);
  out.vx = Math.sin(yaw) * c * speed;
  out.vy = Math.sin(a) * speed;
  out.vz = Math.cos(yaw) * c * speed;
}

/**
 * One step of flight: gravity, the segment traced against the world, a bounce off what it met (the
 * blocked axes reflect, the rest keeps going with some friction), the ground (bounce, then roll to a
 * stop), water (it sinks). Stuck and resting things don't move here. Returns true if it hit something
 * this step (details in `out`).
 */
export function stepProjectile(p: Projectile, w: ThrowWorld, dt: number, out: Impact): boolean {
  out.kind = 'none';
  out.id = -1;
  p.age += dt;
  if (p.skipT > 0) p.skipT = Math.max(0, p.skipT - dt);
  if (p.rest || p.sunk || p.stuckTo !== 'none') return false;
  p.vy -= THROW_G * dt;
  const dx = p.vx * dt;
  const dy = p.vy * dt;
  const dz = p.vz * dt;
  const skip = p.skipT > 0 ? p.skipVehicle : -1;
  const h = w.trace(p.x, p.y, p.z, dx, dy, dz, skip);
  const e = THROWABLES[p.kind].bounce;
  let hit = false;
  if (h.t < 1) {
    hit = true;
    const kind = h.kind;
    const id = h.id;
    // Back off a little from the contact point.
    const t = Math.max(0, h.t - 0.05);
    p.x += dx * t;
    p.y += dy * t;
    p.z += dz * t;
    // Which way was it blocked? Each axis on its own (a corner: both horizontal ones).
    const bx = dx !== 0 && w.trace(p.x, p.y, p.z, dx, 0, 0, skip).t < 1;
    const bz = dz !== 0 && w.trace(p.x, p.y, p.z, 0, 0, dz, skip).t < 1;
    const by = dy !== 0 && w.trace(p.x, p.y, p.z, 0, dy, 0, skip).t < 1;
    if (!bx && !bz && !by) {
      p.vx = -p.vx * e;
      p.vz = -p.vz * e;
    } else {
      if (bx) p.vx = -p.vx * e;
      if (bz) p.vz = -p.vz * e;
      if (by) {
        const down = p.vy < 0;
        p.vy = -p.vy * e;
        p.vx *= 0.7;
        p.vz *= 0.7;
        // Landed on top of something (a roof, a car's bonnet): it settles there once slow.
        if (down && Math.hypot(p.vx, p.vy, p.vz) < 1.2) {
          p.vx = p.vy = p.vz = 0;
          p.rest = true;
        }
      } else {
        p.vy *= 0.8;
      }
    }
    out.kind = kind === 'none' ? 'solid' : kind;
    out.id = id;
    out.x = p.x;
    out.y = p.y;
    out.z = p.z;
  } else {
    p.x += dx;
    p.y += dy;
    p.z += dz;
  }
  const f = w.floor(p.x, p.z);
  if (p.y < f + THROW_RADIUS) {
    p.y = f + THROW_RADIUS;
    if (w.water(p.x, p.z)) {
      p.sunk = true;
      p.vx = p.vy = p.vz = 0;
      if (!hit) {
        out.kind = 'water';
        out.x = p.x;
        out.y = p.y;
        out.z = p.z;
      }
      return true;
    }
    if (p.vy < 0) {
      const hard = -p.vy > 1.5;
      p.vy = -p.vy * e;
      if (p.vy < 0.9) p.vy = 0;
      p.vx *= 0.75;
      p.vz *= 0.75;
      if (hard && !hit) {
        hit = true;
        out.kind = 'ground';
        out.id = -1;
        out.x = p.x;
        out.y = p.y;
        out.z = p.z;
      }
    }
  }
  // Rolling along the ground.
  if (p.vy === 0 && p.y <= f + THROW_RADIUS + 0.02) {
    const sp = Math.hypot(p.vx, p.vz);
    const ns = Math.max(0, sp - ROLL_DECEL * dt);
    if (ns < REST_SPEED) {
      p.vx = p.vz = 0;
      p.rest = true;
    } else {
      p.vx *= ns / sp;
      p.vz *= ns / sp;
    }
  }
  return hit;
}

/** Does this kind stop at the first thing it meets (sticks / shatters)? */
export function stopsOnImpact(kind: ThrowKind): boolean {
  return kind === 'sticky' || kind === 'firebomb';
}

/**
 * The arc preview: where a throw from (x, y, z) at (vx, vy, vz) goes, sampled every `dt`, until it lands
 * for good (rests, sticks, shatters, sinks) or `maxT` runs out (a frag: its fuse). Points go into `pts`
 * (x, y, z triples). Returns the number of points; the last is the landing point.
 */
export function predictArc(kind: ThrowKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, w: ThrowWorld,
  scratch: Projectile, imp: Impact, pts: Float32Array, dt: number, maxT: number, skipVehicle = -1): number {
  const p = scratch;
  p.kind = kind;
  p.x = x;
  p.y = y;
  p.z = z;
  p.vx = vx;
  p.vy = vy;
  p.vz = vz;
  p.rest = p.sunk = false;
  p.stuckTo = 'none';
  p.skipVehicle = skipVehicle;
  p.skipT = skipVehicle >= 0 ? 0.4 : 0;
  p.age = 0;
  const max = Math.floor(pts.length / 3);
  let n = 0;
  pts[0] = x;
  pts[1] = y;
  pts[2] = z;
  n = 1;
  for (let t = 0; t < maxT && n < max; t += dt) {
    const hit = stepProjectile(p, w, dt, imp);
    pts[n * 3] = p.x;
    pts[n * 3 + 1] = p.y;
    pts[n * 3 + 2] = p.z;
    n++;
    if (p.rest || p.sunk || (hit && stopsOnImpact(kind) && imp.kind !== 'none')) break;
  }
  return n;
}

// ---------------------------------------------------------------- smoke

export interface SmokeCloud {
  x: number;
  y: number;
  z: number;
  /** Seconds since it started billowing. */
  t: number;
}

/** How big a cloud is `t` s after it started (0 when it's gone). */
export function smokeRadius(t: number): number {
  if (t < 0 || t >= SMOKE_TIME) return 0;
  const grow = Math.min(1, 0.25 + (0.75 * t) / SMOKE_GROW);
  const fade = Math.min(1, (SMOKE_TIME - t) / SMOKE_FADE);
  return SMOKE_R * grow * fade;
}

/** Length of the segment a-b inside the sphere (c, r). */
export function segSphereChord(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, r: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const L = Math.hypot(dx, dy, dz);
  if (L < 1e-6 || r <= 0) return 0;
  const ux = dx / L;
  const uy = dy / L;
  const uz = dz / L;
  const mx = ax - cx;
  const my = ay - cy;
  const mz = az - cz;
  const b = mx * ux + my * uy + mz * uz;
  const c = mx * mx + my * my + mz * mz - r * r;
  const disc = b * b - c;
  if (disc <= 0) return 0;
  const s = Math.sqrt(disc);
  const t0 = Math.max(0, -b - s);
  const t1 = Math.min(L, -b + s);
  return Math.max(0, t1 - t0);
}

/** Is the sight line a-b blocked by any of the clouds? (Allocation-free; clouds as given.) */
export function smokeBlocks(clouds: readonly SmokeCloud[], ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  for (let i = 0; i < clouds.length; i++) {
    const c = clouds[i];
    const r = smokeRadius(c.t);
    if (r <= 0) continue;
    if (segSphereChord(ax, ay, az, bx, by, bz, c.x, c.y, c.z, r) >= SMOKE_SEE) return true;
  }
  return false;
}

// ---------------------------------------------------------------- spikes

export interface SpikeStrip {
  id: number;
  x: number;
  y: number;
  z: number;
  /** Unit vector along the strip. */
  ax: number;
  az: number;
  /** Seconds left. */
  life: number;
}

/** Is a wheel at (wx, wy, wz) on the strip? */
export function wheelOnStrip(s: SpikeStrip, wx: number, wy: number, wz: number): boolean {
  if (Math.abs(wy - s.y) > 1) return false;
  const rx = wx - s.x;
  const rz = wz - s.z;
  const along = rx * s.ax + rz * s.az;
  const across = -rx * s.az + rz * s.ax;
  return Math.abs(along) <= SPIKE_LEN / 2 && Math.abs(across) <= SPIKE_WIDTH / 2 + 0.15;
}

/**
 * Which tyres of a vehicle at (x, y, z) heading `h` sit on the strip: a bit mask as VehicleState.flats
 * (1 front-left, 2 front-right, 4 rear-left, 8 rear-right). forward(h) = (sin h, cos h), right(h) = (-cos h, sin h).
 */
export function wheelsOnStrip(s: SpikeStrip, x: number, y: number, z: number, h: number, wheelBase: number, width: number): number {
  const fx = Math.sin(h);
  const fz = Math.cos(h);
  const rx = -Math.cos(h);
  const rz = Math.sin(h);
  const a = wheelBase / 2;
  const b = width / 2 - 0.15;
  let bits = 0;
  // front-left, front-right, rear-left, rear-right
  if (wheelOnStrip(s, x + fx * a - rx * b, y, z + fz * a - rz * b)) bits |= 1;
  if (wheelOnStrip(s, x + fx * a + rx * b, y, z + fz * a + rz * b)) bits |= 2;
  if (wheelOnStrip(s, x - fx * a - rx * b, y, z - fz * a - rz * b)) bits |= 4;
  if (wheelOnStrip(s, x - fx * a + rx * b, y, z - fz * a + rz * b)) bits |= 8;
  return bits;
}

// ---------------------------------------------------------------- fire patches

export interface FirePatch {
  x: number;
  y: number;
  z: number;
  /** Seconds since it caught. */
  t: number;
}

/** How fierce a patch is (0..1): full, then dying down over the last 3 s. */
export function patchHeat(t: number): number {
  if (t < 0 || t >= FIRE_PATCH_TIME) return 0;
  return Math.min(1, (FIRE_PATCH_TIME - t) / 3) * 0.85;
}
