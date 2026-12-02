/**
 * Police response AI.
 *
 *  patrol    - ambient cruisers at 0 stars driving the traffic network. They
 *              are police witnesses: crimes inside their view cone are reported
 *              instantly.
 *  pursue    - someone has a live fix on the player (radio). Units with their
 *              own line of sight drive straight at the player (with lead/PIT
 *              aim at 3+ stars); others route along the road graph.
 *  search    - no live fix: drive to the last known/reported position and
 *              sweep random intersections inside the search radius.
 *  roadblock - parked across an intersection ahead of the player (4+ stars).
 *  leave     - wanted level cleared: drive off and despawn out of view.
 *
 * Cops on foot: dismount near a stopped/on-foot player, chase on foot, arrest
 * at 1-2 stars or shoot at 2+ stars.
 */
import { clamp, dist, forward, right, wrapAngle } from '../core/math';
import type { City } from '../world/city';
import { forwardSpeed, speed, steerTowards, VehicleInput, VehicleState } from '../vehicle/vehicle';
import type { AiContext } from './context';
import { integrate, PedState } from './peds';
import { createTrafficBrain, stepTraffic, TrafficBrain } from './traffic';

export type PoliceMode = 'patrol' | 'pursue' | 'search' | 'roadblock' | 'leave';

export const CAR_FOV = (140 * Math.PI) / 180;
export const CAR_SIGHT = 75;
export const FOOT_FOV = (160 * Math.PI) / 180;
export const FOOT_SIGHT = 50;
export const CLOSE_SENSE = 16; // 360 degree awareness radius
export const HELI_LIGHT_RADIUS = 15;

/** Police units wanted on the map at each star level (index = stars). */
export const UNITS_FOR_STARS = [2, 2, 3, 5, 6, 8, 10];

export function searchRadius(stars: number): number {
  return 45 + stars * 18;
}

export interface PoliceUnit {
  vehicleId: number;
  mode: PoliceMode;
  brain: TrafficBrain;
  path: number[];
  pathIdx: number;
  repath: number;
  searchX: number;
  searchZ: number;
  stuck: number;
  reverse: number;
  shootCd: number;
  crewOut: boolean;
  side: number;
  seesPlayer: boolean;
  lastSawAt: number;
}

export function createPoliceUnit(vehicleId: number, mode: PoliceMode, from: number, to: number, side: number): PoliceUnit {
  return {
    vehicleId, mode, brain: createTrafficBrain(vehicleId, from, to), path: [], pathIdx: 0, repath: 0,
    searchX: 0, searchZ: 0, stuck: 0, reverse: 0, shootCd: 1, crewOut: false, side, seesPlayer: false, lastSawAt: -999,
  };
}

export interface PoliceIntel {
  stars: number;
  /** Someone has eyes on the player right now. */
  liveFix: boolean;
  /** Last known / reported position. */
  knownX: number;
  knownZ: number;
  playerSpeed: number;
  playerVx: number;
  playerVz: number;
  playerHeading: number;
}

export interface PoliceAction {
  input: VehicleInput;
  /** Wants to shoot at the player this step (hit chance 0..1). */
  shoot: number;
  dismount: boolean;
}

function followPath(u: PoliceUnit, v: VehicleState, city: City, tx: number, tz: number, spd: number, dt: number): VehicleInput {
  u.repath -= dt;
  if (u.repath <= 0 || u.path.length === 0) {
    u.repath = 2;
    const a = city.traffic.nearest(v.x, v.z);
    const b = city.traffic.nearest(tx, tz);
    u.path = city.traffic.findPath(a, b);
    u.pathIdx = 0;
    // Skip the first node if it is behind us.
    if (u.path.length > 1) {
      const n0 = city.traffic.nodes[u.path[0]];
      const f = forward(v.heading);
      if ((n0.x - v.x) * f.x + (n0.z - v.z) * f.z < 0) u.pathIdx = 1;
    }
  }
  while (u.pathIdx < u.path.length) {
    const n = city.traffic.nodes[u.path[u.pathIdx]];
    if (dist(v.x, v.z, n.x, n.z) < 9) u.pathIdx++;
    else break;
  }
  if (u.pathIdx >= u.path.length) return steerTowards(v, tx, tz, Math.min(spd, dist(v.x, v.z, tx, tz) * 0.6));
  const n = city.traffic.nodes[u.path[u.pathIdx]];
  // Slow down for corners: look at the turn angle at this node.
  let s = spd;
  if (u.pathIdx + 1 < u.path.length) {
    const nn = city.traffic.nodes[u.path[u.pathIdx + 1]];
    const a1 = Math.atan2(n.x - v.x, n.z - v.z);
    const a2 = Math.atan2(nn.x - n.x, nn.z - n.z);
    const turn = Math.abs(wrapAngle(a2 - a1));
    const d = dist(v.x, v.z, n.x, n.z);
    if (turn > 0.6 && d < 35) s = Math.min(s, 11 + d * 0.5);
  }
  return steerTowards(v, n.x, n.z, s);
}

export function stepPoliceUnit(u: PoliceUnit, v: VehicleState, ctx: AiContext, intel: PoliceIntel, dt: number): PoliceAction {
  const { city, player } = ctx;
  u.shootCd = Math.max(0, u.shootCd - dt);
  const act: PoliceAction = { input: { throttle: 0, steer: 0, handbrake: false, boost: false }, shoot: 0, dismount: false };
  if (!v.alive) return act;
  v.siren = u.mode === 'pursue' || u.mode === 'search' || u.mode === 'roadblock';

  if (u.mode === 'patrol' || u.mode === 'leave') {
    act.input = stepTraffic(u.brain, v, ctx, dt);
    return act;
  }
  if (u.mode === 'roadblock') {
    act.input = { throttle: 0, steer: 0, handbrake: true, boost: false };
    const d = dist(v.x, v.z, player.x, player.z);
    if (u.seesPlayer && d < 40 && !u.crewOut) act.dismount = true;
    return act;
  }

  const top = v.spec.maxSpeed * clamp(0.72 + intel.stars * 0.05, 0.7, 1);
  if (u.mode === 'search') {
    const d = dist(v.x, v.z, u.searchX, u.searchZ);
    act.input = followPath(u, v, city, u.searchX, u.searchZ, d < 40 ? 11 : top * 0.85, dt);
    if (d < 12) {
      // Pick a new sweep point inside the search area.
      const r = searchRadius(intel.stars);
      const a = ctx.rng.range(0, Math.PI * 2);
      const rr = ctx.rng.range(0.2, 1) * r;
      const n = city.traffic.nodes[city.traffic.nearest(intel.knownX + Math.sin(a) * rr, intel.knownZ + Math.cos(a) * rr)];
      u.searchX = n.x;
      u.searchZ = n.z;
      u.repath = 0;
    }
  } else {
    // pursue
    const d = dist(v.x, v.z, player.x, player.z);
    if (u.seesPlayer || d < 30) {
      let tx = player.x;
      let tz = player.z;
      const lead = intel.stars >= 3 ? clamp(d / 40, 0.2, 1.0) : 0.15;
      tx += intel.playerVx * lead;
      tz += intel.playerVz * lead;
      // PIT manoeuvre: aim for the rear quarter of the player's car.
      if (intel.stars >= 3 && !player.onFoot && d < 22 && intel.playerSpeed > 8) {
        const pf = forward(intel.playerHeading);
        const pr = right(intel.playerHeading);
        tx = player.x - pf.x * 1.6 + pr.x * 1.3 * u.side;
        tz = player.z - pf.z * 1.6 + pr.z * 1.3 * u.side;
      }
      let spd = top;
      // Box in a slow / on-foot player instead of running them over (unless it's a 5+ star manhunt).
      if (intel.playerSpeed < 4 && d < 20) spd = intel.stars >= 5 ? 14 : Math.max(0, (d - 7) * 0.9);
      else if (intel.stars >= 3 && d < 25) spd = Math.max(top, intel.playerSpeed * 1.25);
      act.input = steerTowards(v, tx, tz, spd);
      act.input.boost = intel.stars >= 4 && d > 45;
      if (intel.playerSpeed < 4 && d < 22 && speed(v) < 3 && !u.crewOut) act.dismount = true;
      // Drive-by fire from the passenger seat.
      if (u.seesPlayer && intel.stars >= 3 && d < 38 && u.shootCd === 0) {
        u.shootCd = ctx.rng.range(0.7, 1.3);
        act.shoot = clamp(0.55 - d / 90 - intel.playerSpeed / 120 + intel.stars * 0.04, 0.05, 0.6);
      }
    } else {
      act.input = followPath(u, v, city, intel.knownX, intel.knownZ, top, dt);
      act.input.boost = intel.stars >= 4;
    }
  }

  // Unstick.
  if (u.reverse > 0) {
    u.reverse -= dt;
    act.input = { throttle: -1, steer: -act.input.steer, handbrake: false, boost: false };
    return act;
  }
  if (act.input.throttle > 0.3 && Math.abs(forwardSpeed(v)) < 1) u.stuck += dt;
  else u.stuck = Math.max(0, u.stuck - dt * 2);
  if (u.stuck > 1.6) {
    u.stuck = 0;
    u.reverse = 1.1;
    u.repath = 0;
  }
  return act;
}

export interface CopFootAction {
  shoot: number;
  arresting: boolean;
}

/** Cops on foot. `sees` = this cop currently has line of sight. */
export function stepCopOnFoot(p: PedState, ctx: AiContext, intel: PoliceIntel, sees: boolean, dt: number): CopFootAction {
  const res: CopFootAction = { shoot: 0, arresting: false };
  if (!p.alive) return res;
  p.fireCooldown = Math.max(0, p.fireCooldown - dt);
  p.muzzle = Math.max(0, p.muzzle - dt);
  const { player, city } = ctx;
  let tvx = 0;
  let tvz = 0;
  if (intel.stars === 0) {
    integrate(p, 0, 0, dt, city);
    return res;
  }
  const tx = sees || intel.liveFix ? player.x : intel.knownX;
  const tz = sees || intel.liveFix ? player.z : intel.knownZ;
  const d = dist(p.x, p.z, tx, tz);
  const lethal = intel.stars >= 2;
  const keep = lethal && sees ? 9 : 0.9;
  if (d > keep) {
    const s = d > 14 ? 6.2 : 4.5;
    tvx = ((tx - p.x) / d) * s;
    tvz = ((tz - p.z) / d) * s;
  }
  integrate(p, tvx, tvz, dt, city);
  if (sees) p.heading = Math.atan2(player.x - p.x, player.z - p.z);
  if (sees && lethal && p.fireCooldown === 0 && d < 45) {
    p.fireCooldown = ctx.rng.range(0.6, 1.2);
    p.muzzle = 0.06;
    res.shoot = clamp(0.6 - d / 70 - intel.playerSpeed / 60, 0.05, 0.55);
  }
  res.arresting = d < 1.8 && intel.playerSpeed < 3;
  return res;
}

export interface Helicopter {
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  heading: number;
  lightX: number;
  lightZ: number;
  health: number;
  alive: boolean;
  seesPlayer: boolean;
  shootCd: number;
  sweep: number;
  rotor: number;
  /** Crash animation (falls when shot down). */
  vy: number;
}

export function createHelicopter(x: number, z: number): Helicopter {
  return { x, z, y: 55, vx: 0, vz: 0, heading: 0, lightX: x, lightZ: z, health: 450, alive: true, seesPlayer: false, shootCd: 2, sweep: 0, rotor: 0, vy: 0 };
}

/** Helicopter: follows the player when it has a fix, otherwise sweeps the search area with its spotlight. */
export function stepHelicopter(h: Helicopter, ctx: AiContext, intel: PoliceIntel, dt: number): number {
  h.rotor += dt * 30;
  if (!h.alive) {
    h.vy -= 20 * dt;
    h.y = Math.max(0, h.y + h.vy * dt);
    h.heading += dt * 3;
    return 0;
  }
  const { player } = ctx;
  h.sweep += dt;
  let tx: number;
  let tz: number;
  if (intel.liveFix) {
    tx = player.x + intel.playerVx * 1.2;
    tz = player.z + intel.playerVz * 1.2;
  } else {
    const r = searchRadius(intel.stars) * 0.6;
    tx = intel.knownX + Math.sin(h.sweep * 0.35) * r;
    tz = intel.knownZ + Math.cos(h.sweep * 0.27) * r;
  }
  // Hover offset from the target so the light is angled.
  const hx = tx - 20;
  const hz = tz - 20;
  const dx = hx - h.x;
  const dz = hz - h.z;
  const d = Math.hypot(dx, dz) || 1;
  const sp = Math.min(38, d * 0.8);
  h.vx += ((dx / d) * sp - h.vx) * Math.min(1, dt * 1.2);
  h.vz += ((dz / d) * sp - h.vz) * Math.min(1, dt * 1.2);
  h.x += h.vx * dt;
  h.z += h.vz * dt;
  h.heading = Math.atan2(tx - h.x, tz - h.z);
  // Spotlight lags behind the target.
  const lightSpeed = intel.liveFix ? 26 : 14;
  const lx = tx - h.lightX;
  const lz = tz - h.lightZ;
  const ld = Math.hypot(lx, lz);
  if (ld > 0.01) {
    const step = Math.min(ld, lightSpeed * dt);
    h.lightX += (lx / ld) * step;
    h.lightZ += (lz / ld) * step;
  }
  h.seesPlayer = dist(h.lightX, h.lightZ, player.x, player.z) < HELI_LIGHT_RADIUS;
  h.shootCd = Math.max(0, h.shootCd - dt);
  if (h.seesPlayer && intel.stars >= 5 && h.shootCd === 0) {
    h.shootCd = ctx.rng.range(0.25, 0.5);
    return clamp(0.35 - intel.playerSpeed / 100, 0.08, 0.35);
  }
  return 0;
}
