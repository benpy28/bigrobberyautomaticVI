/**
 * Fort Bayview's garrison (pure: no Three.js, no DOM). The layout is world/military.ts; the
 * simulation owns the soldiers (PedState with `soldier` set) and does line-of-sight checks.
 *
 * - What each guard sees: their own cone and range by role (towers: long and narrow, sweeping
 *   a little; the gate guards: all round the gate; posts and patrols in between). At night they see
 *   a little over half as far, except in a floodlight's pool of light.
 * - Seeing you inside the wire doesn't raise the alarm at once: awareness builds faster the closer
 *   you are (`awarenessRate`) and drains while they can't see you. At 1 they raise it.
 * - Calm: tower guards stand on their tower watching their arc, posted guards hold their post and
 *   look about, patrols walk their loop. A shot they hear sends them to look (`hear`); a tower guard
 *   turns to it.
 */
import type { PedState } from './peds';
import { integrate } from './peds';
import type { City } from '../world/city';
import type { GuardRole, MilitaryBase } from '../world/military';
import { wrapAngle } from '../core/math';

export type SoldierRole = GuardRole | 'reserve';

export interface SoldierState {
  role: SoldierRole;
  /** Garrison slot (index into base.guards), -1 for reinforcements. */
  slot: number;
  facing: number;
  /** Where they stand, and how high above the ground (towers). */
  postX: number;
  postZ: number;
  up: number;
  /** Patrol route (index into base.patrols) and the waypoint they're walking to. */
  route: number;
  leg: number;
  /** 0..1: how sure they are someone's in the yard who shouldn't be (1 = alarm). */
  aware: number;
  /** A noise to check out: where, and for how much longer. */
  noiseX: number;
  noiseZ: number;
  noiseT: number;
}

/** Sight by role: range (m) and full cone width (radians). */
export const SOLDIER_SIGHT: Record<SoldierRole, { range: number; fov: number }> = {
  tower: { range: 95, fov: (70 * Math.PI) / 180 },
  gate: { range: 50, fov: (220 * Math.PI) / 180 },
  tanks: { range: 45, fov: (140 * Math.PI) / 180 },
  helipad: { range: 45, fov: (140 * Math.PI) / 180 },
  post: { range: 45, fov: (140 * Math.PI) / 180 },
  patrol: { range: 35, fov: (120 * Math.PI) / 180 },
  reserve: { range: 50, fov: (160 * Math.PI) / 180 },
};
/** Within this they sense you whichever way they face (footsteps, a shadow). Tower guards are up high. */
export const SOLDIER_CLOSE = 3.5;
/** Tower guards sweep their arc this far either side of their facing (radians), over TOWER_SWEEP_T s. */
export const TOWER_SWEEP = 0.1;
export const TOWER_SWEEP_T = 9;
/** At night they see this fraction as far, unless you're in a floodlight's pool. */
export const NIGHT_SIGHT = 0.55;
/** Gunshots are heard this far (m) by the garrison. */
export const SOLDIER_HEAR = 60;
/** Seconds they spend checking out a noise. */
export const NOISE_TIME = 14;
/** Awareness lost per second while they can't see you. */
export const AWARE_DRAIN = 0.25;
export const PATROL_SPEED = 1.4;

export function newSoldier(base: MilitaryBase, slot: number): SoldierState {
  const g = base.guards[slot];
  return { role: g.role, slot, facing: g.facing, postX: g.x, postZ: g.z, up: g.up, route: g.route, leg: 0, aware: 0, noiseX: 0, noiseZ: 0, noiseT: 0 };
}

export function reserveSoldier(x: number, z: number, facing: number): SoldierState {
  return { role: 'reserve', slot: -1, facing, postX: x, postZ: z, up: 0, route: -1, leg: 0, aware: 0, noiseX: 0, noiseZ: 0, noiseT: 0 };
}

/** Is it dark? (`clock` 0..1, 0 = midnight: before ~6 a.m. or after ~8:30 p.m.) */
export function darkAt(clock: number): boolean {
  return clock < 0.25 || clock > 0.855;
}

/** In a floodlight's pool of light? */
export function floodlit(base: MilitaryBase, x: number, z: number): boolean {
  for (const f of base.floodlights) if ((x - f.lx) * (x - f.lx) + (z - f.lz) * (z - f.lz) < f.r * f.r) return true;
  return false;
}

/**
 * Could this guard see a point at (tx, tz) (before line of sight)? Their cone and range, night and
 * weather (`vis`, weather.ts visibility). Returns the effective distance, or -1.
 */
export function soldierCanSee(s: SoldierState, x: number, z: number, heading: number, tx: number, tz: number, dark: boolean, lit: boolean, vis: number): number {
  const dx = tx - x;
  const dz = tz - z;
  const d = Math.hypot(dx, dz);
  const sight = SOLDIER_SIGHT[s.role];
  const range = sight.range * vis * (dark && !lit ? NIGHT_SIGHT : 1);
  if (d > range) return -1;
  if (d < SOLDIER_CLOSE && s.up === 0) return d;
  const off = Math.abs(wrapAngle(Math.atan2(dx, dz) - heading));
  return off <= sight.fov / 2 ? d : -1;
}

/** Awareness per second while a guard can see you `d` m away (range: their sight range). */
export function awarenessRate(d: number, range: number): number {
  return 1 / (0.35 + (2.2 * d) / Math.max(1, range));
}

/** A guard hears a shot at (x, z): they go and look (a tower guard turns to it). */
export function hear(s: SoldierState, x: number, z: number): void {
  s.noiseX = x;
  s.noiseZ = z;
  s.noiseT = NOISE_TIME;
  s.aware = Math.max(s.aware, 0.3);
}

/** The way a calm guard is looking right now. */
export function watchHeading(s: SoldierState, p: PedState, time: number): number {
  if (s.noiseT > 0) return Math.atan2(s.noiseX - p.x, s.noiseZ - p.z);
  if (s.role === 'tower') return s.facing + Math.sin((time * 2 * Math.PI) / TOWER_SWEEP_T + s.slot * 1.7) * TOWER_SWEEP;
  if (s.role === 'patrol') return p.heading;
  // Posted: looking about a little.
  return s.facing + Math.sin(time * 0.7 + s.slot * 2.3) * 0.35;
}

/**
 * One step of a calm guard: on their tower, at their post, on their patrol loop, or going to look
 * where they heard something. Sets heading (watchHeading) and position.
 */
export function stepSoldierCalm(p: PedState, s: SoldierState, base: MilitaryBase, city: City, time: number, dt: number): void {
  p.fireCooldown = Math.max(0, p.fireCooldown - dt);
  p.muzzle = Math.max(0, p.muzzle - dt);
  s.noiseT = Math.max(0, s.noiseT - dt);
  if (s.role === 'tower') {
    p.x = s.postX;
    p.z = s.postZ;
    p.y = city.groundHeight(s.postX, s.postZ) + s.up;
    p.vx = 0;
    p.vz = 0;
    p.heading = watchHeading(s, p, time);
    return;
  }
  let tx = s.postX;
  let tz = s.postZ;
  let speed = PATROL_SPEED;
  let stopAt = 0.6;
  if (s.noiseT > 0) {
    tx = s.noiseX;
    tz = s.noiseZ;
    speed = 2.2;
    stopAt = 3;
  } else if (s.role === 'patrol' && s.route >= 0) {
    const route = base.patrols[s.route];
    let w = route[s.leg % route.length];
    if (Math.hypot(w.x - p.x, w.z - p.z) < 0.8) {
      s.leg = (s.leg + 1) % route.length;
      w = route[s.leg];
    }
    tx = w.x;
    tz = w.z;
    stopAt = 0;
  }
  const dx = tx - p.x;
  const dz = tz - p.z;
  const d = Math.hypot(dx, dz);
  if (d > stopAt) integrate(p, (dx / d) * speed, (dz / d) * speed, dt, city);
  else integrate(p, 0, 0, dt, city);
  if (d <= stopAt || s.noiseT > 0) p.heading = watchHeading(s, p, time);
}
