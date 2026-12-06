/**
 * Police response AI.
 *
 *  patrol    - ambient cruisers at 0 stars driving the traffic network. They
 *              are police witnesses: crimes inside their view cone are reported
 *              instantly.
 *  pursue    - someone has a live fix on the player (radio). Units route along
 *              the road graph (lane discipline, corner braking, overtaking) and
 *              only cut straight at the player when a car-wide corridor is clear
 *              (with lead / PIT aim at 3+ stars).
 *  search    - no live fix: drive to the last known/reported position and
 *              sweep random intersections inside the search radius.
 *  roadblock - parked across an intersection ahead of the player (4+ stars).
 *  leave     - wanted level cleared: drive off and despawn out of view.
 *  respond   - answering a 911 call about NPC crime: drive there with lights,
 *              stop, look around, then leave.
 *  stop      - pulling the player over for a traffic violation: lights on,
 *              tuck in behind them, park behind when they stop.
 *
 * Cops on foot: dismount near a stopped/on-foot player, chase on foot, arrest
 * at 1-2 stars or shoot at 2+ stars.
 */
import { clamp, dist, forward, right } from '../core/math';
import { brakeDecel, forwardSpeed, speed, steerTowards, VehicleInput, VehicleState } from '../vehicle/vehicle';
import { avoidWalls, corridorClear, crestSpeed, driveRoute, footWaypoint, planRoute, Route } from './navigation';
import type { AiContext } from './context';
import { integrate, PedState, stepCorpse, swimToBank } from './peds';
import { landingNear, nearestBank } from '../player/swim';
import { createTrafficBrain, stepTraffic, TrafficBrain } from './traffic';

export type PoliceMode = 'patrol' | 'pursue' | 'search' | 'roadblock' | 'leave' | 'respond' | 'stop';

export const CAR_FOV = (140 * Math.PI) / 180;
export const CAR_SIGHT = 75;
export const FOOT_FOV = (160 * Math.PI) / 180;
export const FOOT_SIGHT = 50;
export const CLOSE_SENSE = 16; // 360 degree awareness radius
export const HELI_LIGHT_RADIUS = 15;
/** Below 3 stars a pursuing car holds this far back from the suspect's car (1 star: further). */
export const FOLLOW_GAP = 16;
export function followGap(stars: number): number {
  return stars <= 1 ? 22 : FOLLOW_GAP;
}

/** Police units wanted on the map at each star level (index = stars). */
/**
 * Police response by wanted level (original to this game):
 *  1  a patrol or two, they try to arrest you
 *  2  more units; lethal force if you're armed
 *  3  interceptors, the helicopter, roadblocks ahead of you
 *  4  SWAT tactical trucks join
 *  5  the National Guard: utility trucks and soldiers
 *  6  everything they have, and it never stops: only arrest or death ends it
 */
export const UNITS_FOR_STARS = [2, 2, 3, 4, 6, 8, 10];
export const HELI_FROM_STARS = 3;
export const ROADBLOCKS_FROM_STARS = 3;

export function searchRadius(stars: number): number {
  return 45 + stars * 18;
}

export interface PoliceUnit {
  vehicleId: number;
  mode: PoliceMode;
  brain: TrafficBrain;
  route: Route | null;
  /** Where the current route goes (re-plan when the target moves far). */
  routeX: number;
  routeZ: number;
  repath: number;
  searchX: number;
  searchZ: number;
  stuck: number;
  reverse: number;
  reverseSteer: number;
  shootCd: number;
  crewOut: boolean;
  side: number;
  seesPlayer: boolean;
  lastSawAt: number;
  /** Time spent on scene when responding. */
  onScene: number;
  /** Current search assignment (key from the SearchCoordinator). */
  taskKey: string | null;
  taskKind: 'perimeter' | 'interior' | 'foot' | null;
  /** Set when the assigned point has been checked; the coordinator gives a new one. */
  taskDone: boolean;
  holdT: number;
  /** The station this unit came from (and goes back to). */
  home?: { x: number; z: number };
  /** Dispatched to set up a roadblock here. */
  roadblockAt?: { x: number; z: number };
  /** The crew is running back to the car to follow a suspect who drove off. */
  recall?: boolean;
  /** Canvassing the streets around a body (no suspect yet). */
  investigating?: boolean;
}

export function createPoliceUnit(vehicleId: number, mode: PoliceMode, from: number, to: number, side: number): PoliceUnit {
  return {
    vehicleId, mode, brain: createTrafficBrain(vehicleId, from, to), route: null, routeX: 0, routeZ: 0, repath: 0,
    searchX: 0, searchZ: 0, stuck: 0, reverse: 0, reverseSteer: 0, shootCd: 1, crewOut: false, side, seesPlayer: false, lastSawAt: -999, onScene: 0,
    taskKey: null, taskKind: null, taskDone: false, holdT: 0,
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
  /** Star level from which officers open fire (lower for known violent offenders). */
  lethalFrom?: number;
  /** The suspect is a danger (armed / shooting / killed someone): below 3 stars officers only shoot then. */
  dangerous?: boolean;
  /** Seconds the suspect has been stopped (on foot counts as stopped). */
  stoppedFor?: number;
  /** The suspect is at the wheel (officers on foot jump out of the car's path). */
  driving?: boolean;
}

export interface PoliceAction {
  input: VehicleInput;
  /** Wants to shoot at the player this step (hit chance 0..1). */
  shoot: number;
  dismount: boolean;
}

/** Drive to (tx,tz) on the road network, re-planning when the target moves. */
function navigateTo(u: PoliceUnit, v: VehicleState, ctx: AiContext, tx: number, tz: number, cruise: number, dt: number, overtake: boolean): VehicleInput {
  u.repath -= dt;
  // Re-plan only when the target has moved, or as a slow safety refresh.
  const finished = u.route !== null && u.route.idx >= u.route.pts.length - 1 && dist(v.x, v.z, tx, tz) > 25;
  if (!u.route || finished || dist(tx, tz, u.routeX, u.routeZ) > 30) {
    u.route = planRoute(ctx.city, v, tx, tz, 3.5);
    u.routeX = tx;
    u.routeZ = tz;
    u.repath = 12;
  }
  return driveRoute(v, u.route, { city: ctx.city, cruise, overtake, others: ctx.vehicles });
}

export function stepPoliceUnit(u: PoliceUnit, v: VehicleState, ctx: AiContext, intel: PoliceIntel, dt: number): PoliceAction {
  const { city, player } = ctx;
  u.shootCd = Math.max(0, u.shootCd - dt);
  const act: PoliceAction = { input: { throttle: 0, steer: 0, handbrake: false, boost: false }, shoot: 0, dismount: false };
  if (!v.alive) return act;
  v.siren = u.mode === 'pursue' || u.mode === 'search' || u.mode === 'roadblock' || u.mode === 'stop' || (u.mode === 'respond' && u.onScene === 0);

  // Recovering from a crash: back out with opposite lock, then re-plan.
  if (u.reverse > 0) {
    u.reverse -= dt;
    if (u.reverse <= 0) u.route = null;
    act.input = { throttle: -0.8, steer: u.reverseSteer, handbrake: false, boost: false };
    return act;
  }

  if (u.mode === 'leave' && u.home) {
    // Head back to the station.
    act.input = navigateTo(u, v, ctx, u.home.x, u.home.z, v.spec.maxSpeed * 0.45, dt, true);
    return act;
  }
  if (u.mode === 'patrol' || u.mode === 'leave') {
    act.input = stepTraffic(u.brain, v, ctx, dt);
    return act;
  }
  if (u.mode === 'stop') {
    // Tuck in ~9 m behind the player's car and match speed; park when they stop.
    const pf = forward(intel.playerHeading);
    const tx = player.x - pf.x * 9;
    const tz = player.z - pf.z * 9;
    const d = dist(v.x, v.z, tx, tz);
    if (intel.playerSpeed < 1.5 && d < 6) act.input = { throttle: 0, steer: 0, handbrake: true, boost: false };
    else if (corridorClear(city, v.x, v.z, tx, tz, v.spec.width / 2 + 0.3)) {
      act.input = steerTowards(v, tx, tz, Math.min(intel.playerSpeed + d * 0.6, v.spec.maxSpeed * 0.8, Math.sqrt(2 * brakeDecel(v.spec) * 0.6 * Math.max(0, d - 1)) + intel.playerSpeed));
      avoidWalls(city, v, act.input);
    } else act.input = navigateTo(u, v, ctx, tx, tz, v.spec.maxSpeed * 0.75, dt, true);
    return act;
  }
  if (u.mode === 'respond') {
    const d = dist(v.x, v.z, u.searchX, u.searchZ);
    if (d > 16 && u.onScene === 0) act.input = navigateTo(u, v, ctx, u.searchX, u.searchZ, v.spec.maxSpeed * (u.roadblockAt ? 0.9 : 0.6), dt, true);
    else {
      u.onScene += dt;
      act.input = { throttle: 0, steer: 0, handbrake: true, boost: false };
      if (u.onScene > 25) u.mode = 'leave';
    }
    return act;
  }
  if (u.mode === 'roadblock') {
    act.input = { throttle: 0, steer: 0, handbrake: true, boost: false };
    const d = dist(v.x, v.z, player.x, player.z);
    if (u.seesPlayer && d < 40 && !u.crewOut) act.dismount = true;
    return act;
  }

  const top = v.spec.maxSpeed * clamp(0.62 + intel.stars * 0.06, 0.6, 0.95);
  if (u.mode === 'search') {
    // Drive to the assigned search point, then hold and look around.
    const d = dist(v.x, v.z, u.searchX, u.searchZ);
    if (u.holdT > 0) {
      u.holdT -= dt;
      act.input = { throttle: 0, steer: 0, handbrake: true, boost: false };
      if (u.holdT <= 0) u.taskDone = true;
    } else if (d < 14 || (u.route && u.route.idx >= u.route.pts.length - 1 && forwardSpeed(v) < 2 && d < 40)) {
      // Perimeter units hold the junction to contain the area; sweepers glance and move on.
      u.holdT = u.taskKind === 'perimeter' ? 8 : 2.5;
      act.input = { throttle: -1, steer: 0, handbrake: false, boost: false };
      // Some crews get out to search alleys and doorways on foot.
      if (u.taskKind === 'interior' && !u.crewOut && ctx.rng.chance(0.45)) act.dismount = true;
    } else {
      act.input = navigateTo(u, v, ctx, u.searchX, u.searchZ, d < 60 ? 12 : top * 0.85, dt, true);
    }
  } else {
    // Pursuit.
    const d = dist(v.x, v.z, player.x, player.z);
    const tx0 = intel.liveFix ? player.x : intel.knownX;
    const tz0 = intel.liveFix ? player.z : intel.knownZ;
    const lead = intel.stars >= 3 ? clamp(d / 40, 0.2, 0.9) : 0.15;
    let tx = tx0 + (intel.liveFix ? intel.playerVx * lead : 0);
    let tz = tz0 + (intel.liveFix ? intel.playerVz * lead : 0);
    // Half the units don't tail the suspect: they head for the junction ahead to cut them off.
    if (intel.liveFix && !u.seesPlayer && u.side > 0 && intel.playerSpeed > 8 && d > 50) {
      const ahead = clamp(d / 18, 1.5, 5);
      const n = city.traffic.nodes[city.traffic.nearest(player.x + intel.playerVx * ahead, player.z + intel.playerVz * ahead)];
      tx = n.x;
      tz = n.z;
    }
    const direct = intel.liveFix && d < 45 && corridorClear(city, v.x, v.z, tx, tz, v.spec.width / 2 + 0.4);
    if (direct) {
      // PIT manoeuvre at 3+ stars: aim for the rear quarter of a moving car.
      if (intel.stars >= 3 && !player.onFoot && d < 22 && intel.playerSpeed > 8) {
        const pf = forward(intel.playerHeading);
        const pr = right(intel.playerHeading);
        tx = player.x - pf.x * 1.6 + pr.x * 1.3 * u.side;
        tz = player.z - pf.z * 1.6 + pr.z * 1.3 * u.side;
      }
      let spd = top;
      if (intel.playerSpeed < 4) {
        // Stop short and get out; only a 5+ star manhunt drives at people on foot.
        spd = intel.stars >= 5 ? 14 : Math.sqrt(2 * 9 * Math.max(0, d - 8));
      } else if (intel.stars >= 3 && d < 25) spd = Math.max(top, intel.playerSpeed * 1.2);
      else if (d < 36) {
        // Below 3 stars: shadow the car at a following distance, never tailgate or ram it.
        spd = clamp(intel.playerSpeed + (d - followGap(intel.stars)) * 0.6, 0, top);
      }
      // Never arrive faster than we can stop (unless it's a car we're ramming).
      if (player.onFoot || intel.playerSpeed < 4) spd = Math.min(spd, Math.sqrt(2 * brakeDecel(v.spec) * 0.7 * Math.max(0, d - 6)));
      act.input = steerTowards(v, tx, tz, Math.min(spd, crestSpeed(city, v)));
      avoidWalls(city, v, act.input);
      if (forwardSpeed(v) > spd + 3) act.input.throttle = -1;
      u.route = null;
    } else {
      act.input = navigateTo(u, v, ctx, tx, tz, top, dt, true);
    }
    act.input.boost = false; // real cars: no nitro, police included
    // Only get out once the suspect has really stopped (not a car pulling away), so
    // officers don't step out in front of a car that's about to floor it.
    if (intel.playerSpeed < 4 && (intel.stoppedFor ?? 99) > (player.onFoot ? 0 : 2) && d < 22 && speed(v) < 3 && !u.crewOut) act.dismount = true;
    // Drive-by fire from the passenger seat at 3+ stars.
    // Below 3 stars only at a dangerous suspect (armed, shooting, a killing), whatever their record.
    const armedThreat = intel.stars >= 3 || (intel.dangerous ?? true);
    if (u.seesPlayer && armedThreat && intel.stars >= Math.max(1, (intel.lethalFrom ?? 2) + 1) && d < 38 && u.shootCd === 0) {
      u.shootCd = ctx.rng.range(0.8, 1.4);
      act.shoot = clamp(0.5 - d / 90 - intel.playerSpeed / 120 + intel.stars * 0.04, 0.05, 0.55);
    }
  }

  // Stuck against something: reverse out the other way and re-plan.
  if (act.input.throttle > 0.5 && Math.abs(forwardSpeed(v)) < 2.5) u.stuck += dt;
  else u.stuck = Math.max(0, u.stuck - dt * 2);
  if (u.stuck > 1.6 || (v.impact > 6 && forwardSpeed(v) < 3)) {
    u.stuck = 0;
    u.reverse = 1.2;
    u.reverseSteer = -Math.sign(act.input.steer || 1);
  }
  return act;
}

export interface CopFootAction {
  shoot: number;
  arresting: boolean;
}

/** Cops on foot. `sees` = this cop currently has line of sight. Paths around buildings and through doors. */
export function stepCopOnFoot(p: PedState, ctx: AiContext, intel: PoliceIntel, sees: boolean, dt: number): CopFootAction {
  const res: CopFootAction = { shoot: 0, arresting: false };
  if (!p.alive) {
    // Fall down and stay down (the renderer animates the fall from deadTime).
    stepCorpse(p, dt, ctx.city);
    return res;
  }
  if (p.swimming) {
    swimToBank(p, ctx.city, dt);
    return res;
  }
  p.fireCooldown = Math.max(0, p.fireCooldown - dt);
  p.muzzle = Math.max(0, p.muzzle - dt);
  const { player, city } = ctx;
  if (intel.stars === 0) {
    integrate(p, 0, 0, dt, city);
    return res;
  }
  // Searching: go to the alley / doorway the coordinator assigned.
  const searching = !sees && !intel.liveFix && p.coverX !== undefined && p.coverZ !== undefined;
  let tx = sees || intel.liveFix ? player.x : searching ? p.coverX! : intel.knownX;
  let tz = sees || intel.liveFix ? player.z : searching ? p.coverZ! : intel.knownZ;
  if (player.swimming && (sees || intel.liveFix)) {
    // They don't jump in after you: they wait on the quay nearest you.
    const bank = landingNear(city, player.x, player.z, 6) ?? nearestBank(city, player.x, player.z);
    if (bank) {
      tx = bank.x;
      tz = bank.z;
    }
  }
  const d = dist(p.x, p.z, tx, tz);
  const lethal = intel.stars >= (intel.lethalFrom ?? 2) && (intel.dangerous ?? true);
  // Keep a firing distance when shooting; close in to cuff otherwise.
  const keep = lethal && sees ? 8 : searching ? 0.5 : 0.9;
  let tvx = 0;
  let tvz = 0;
  if (d > keep) {
    p.navT = (p.navT ?? 0) - dt;
    if (p.navT <= 0 || p.navX === undefined || p.navZ === undefined || Math.hypot(p.navX - p.x, p.navZ - p.z) < 0.8) {
      const w = footWaypoint(city, p.x, p.z, tx, tz);
      p.navX = w.x;
      p.navZ = w.z;
      p.navT = 0.4;
    }
    const wp = { x: p.navX, z: p.navZ };
    // Blocked by furniture or a car: side-step around it.
    if (Math.hypot(p.vx, p.vz) < 0.6 && d > keep + 1) {
      const side = p.id % 2 ? 1 : -1;
      const ax = wp.x - p.x;
      const az = wp.z - p.z;
      wp.x += -az * side * 1.2;
      wp.z += ax * side * 1.2;
    }
    const wd = dist(p.x, p.z, wp.x, wp.z) || 1;
    const s = d > 14 ? 6.0 : 4.2;
    tvx = ((wp.x - p.x) / wd) * s;
    tvz = ((wp.z - p.z) / wd) * s;
  }
  // The suspect's car pulls away or comes at them: get out of its path, sideways.
  if (intel.driving && intel.playerSpeed > 1.5) {
    const sp = intel.playerSpeed;
    const rx = p.x - player.x;
    const rz = p.z - player.z;
    const along = (rx * intel.playerVx + rz * intel.playerVz) / sp;
    const across = (rx * intel.playerVz - rz * intel.playerVx) / sp;
    if (along > -1 && along < 3 + sp * 0.8 && Math.abs(across) < 2.8) {
      const sgn = across >= 0 ? 1 : -1;
      tvx = (intel.playerVz / sp) * sgn * 6.5;
      tvz = (-intel.playerVx / sp) * sgn * 6.5;
    }
  }
  integrate(p, tvx, tvz, dt, city);
  if (sees) p.heading = Math.atan2(player.x - p.x, player.z - p.z);
  if (sees && lethal && p.fireCooldown === 0 && d < 45) {
    p.fireCooldown = ctx.rng.range(0.7, 1.3);
    p.muzzle = 0.06;
    res.shoot = clamp(0.55 - d / 70 - intel.playerSpeed / 60, 0.05, 0.5);
  }
  res.arresting = d < 1.8 && intel.playerSpeed < 3 && !player.swimming;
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

export function createHelicopter(x: number, z: number, y = 55): Helicopter {
  return { x, z, y, vx: 0, vz: 0, heading: 0, lightX: x, lightZ: z, health: 450, alive: true, seesPlayer: false, shootCd: 2, sweep: 0, rotor: 0, vy: 0 };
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
