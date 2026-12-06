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
import type { City } from '../world/city';
import { integrate, PedState, stepCorpse, swimToBank } from './peds';
import { landingNear, nearestBank } from '../player/swim';
import { createTrafficBrain, stepTraffic, TrafficBrain } from './traffic';

export { createHelicopter, HELI_LIGHT_RADIUS, heliCanSee, stepHelicopter } from './heli';
export type { Helicopter } from './heli';

export type PoliceMode = 'patrol' | 'pursue' | 'search' | 'roadblock' | 'leave' | 'respond' | 'stop';

export const CAR_FOV = (140 * Math.PI) / 180;
export const CAR_SIGHT = 75;
export const FOOT_FOV = (160 * Math.PI) / 180;
export const FOOT_SIGHT = 50;
export const CLOSE_SENSE = 16; // 360 degree awareness radius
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
  /** Pursuit role from the coordinator (assignPursuitRoles). */
  role?: PursuitRole;
  /** Which side a flanker takes (+1 / -1). */
  flankSide?: number;
}

/**
 * Pursuit roles: the units work as a team instead of piling into one lane.
 *  lead   - on the suspect's tail (shadows at 1-2 stars, PIT from 3)
 *  cutoff - heads for the junction ahead on the suspect's predicted route
 *  flank  - runs the parallel street to one side, ready to turn in
 *  trail  - backs up the lead at a safe gap; holds the road behind a stopped suspect
 */
export type PursuitRole = 'lead' | 'cutoff' | 'flank' | 'trail';

/** Roles for the units after the lead, in the order they are filled. */
const ROLE_ORDER: PursuitRole[] = ['cutoff', 'flank', 'flank', 'trail', 'cutoff', 'trail', 'flank', 'flank', 'trail'];

/**
 * How hard the police are pushing, 0..1: stars, a live fix and the suspect's
 * speed raise it. Low pressure = careful driving (slow junctions, yield to
 * people and traffic); high pressure = aggressive.
 */
export function pursuitPressure(intel: PoliceIntel): number {
  if (intel.stars <= 0) return 0;
  const p = (intel.stars - 1) * 0.22 + (intel.liveFix ? 0.12 : 0) + clamp((intel.playerSpeed - 8) / 30, 0, 0.4);
  return clamp(p, 0, 1);
}

/** Point a role steers for (the suspect, the junction ahead, the parallel street...). */
export function roleTarget(role: PursuitRole, flankSide: number, city: City, intel: PoliceIntel, px: number, pz: number, fromX: number, fromZ: number): { x: number; z: number } {
  const fix = intel.liveFix;
  const x = fix ? px : intel.knownX;
  const z = fix ? pz : intel.knownZ;
  // Without a fix nobody knows how fast you're going.
  const vx = fix ? intel.playerVx : 0;
  const vz = fix ? intel.playerVz : 0;
  const sp = Math.hypot(vx, vz);
  const f = sp > 3 ? { x: vx / sp, z: vz / sp } : forward(intel.playerHeading);
  const r = { x: -f.z, z: f.x };
  const node = (qx: number, qz: number) => {
    const n = city.traffic.nodes[city.traffic.nearest(qx, qz)];
    return { x: n.x, z: n.z };
  };
  const d = dist(fromX, fromZ, x, z);
  switch (role) {
    case 'cutoff': {
      if (!fix) return { x, z };
      if (sp > 6) {
        const ahead = clamp(d / 18, 2, 6);
        return node(x + vx * ahead, z + vz * ahead);
      }
      return node(x + f.x * 45, z + f.z * 45);
    }
    case 'flank': {
      if (!fix) return node(x + r.x * flankSide * 45, z + r.z * flankSide * 45);
      const ahead = sp > 6 ? 2.5 : 0;
      return node(x + vx * ahead + r.x * flankSide * 55, z + vz * ahead + r.z * flankSide * 55);
    }
    case 'trail':
      if (fix && sp < 6) return { x: x - f.x * 30, z: z - f.z * 30 };
      return { x, z };
    default:
      return { x, z };
  }
}

/**
 * Give every pursuing unit a role. The lead is the closest unit that can see
 * the suspect (it keeps the job unless it lost sight and another unit has
 * eyes on them); the others keep their role while it is still needed, and
 * free roles go to the nearest unit to where that role has to be.
 */
export function assignPursuitRoles(units: readonly { u: PoliceUnit; v: VehicleState }[], city: City, intel: PoliceIntel, px: number, pz: number): void {
  const live = units.filter((q) => q.u.mode === 'pursue' && q.v.alive);
  for (const q of units) if (q.u.mode !== 'pursue') q.u.role = undefined;
  if (!live.length) return;
  const dTo = (q: { v: VehicleState }) => dist(q.v.x, q.v.z, px, pz);
  const leads = live.filter((q) => q.u.role === 'lead').sort((a, b) => dTo(a) - dTo(b));
  let lead = leads[0];
  for (const q of leads) if (q !== lead) q.u.role = undefined;
  const seeing = live.filter((q) => q.u.seesPlayer && !q.u.crewOut).sort((a, b) => dTo(a) - dTo(b));
  if (!lead || (lead.u.crewOut && seeing.length) || (!lead.u.seesPlayer && seeing.length && dTo(seeing[0]) < dTo(lead) - 15)) {
    if (lead) lead.u.role = undefined;
    lead = seeing[0] ?? [...live].sort((a, b) => dTo(a) - dTo(b))[0];
    lead.u.role = 'lead';
  }
  const rest = live.filter((q) => q !== lead);
  const needed = ROLE_ORDER.slice(0, rest.length);
  const free: typeof rest = [];
  const flankSides: number[] = [];
  for (const q of rest) {
    const k = q.u.role ? needed.indexOf(q.u.role) : -1;
    if (k >= 0) {
      needed.splice(k, 1);
      if (q.u.role === 'flank') flankSides.push(q.u.flankSide ?? 1);
    } else {
      q.u.role = undefined;
      free.push(q);
    }
  }
  for (const role of needed) {
    if (!free.length) break;
    const side = role === 'flank' ? (flankSides.filter((s) => s > 0).length <= flankSides.filter((s) => s < 0).length ? 1 : -1) : 1;
    const t = roleTarget(role, side, city, intel, px, pz, lead.v.x, lead.v.z);
    const ax = role === 'trail' ? lead.v.x : t.x;
    const az = role === 'trail' ? lead.v.z : t.z;
    let bi = 0;
    for (let i = 1; i < free.length; i++) if (dist(free[i].v.x, free[i].v.z, ax, az) < dist(free[bi].v.x, free[bi].v.z, ax, az)) bi = i;
    const q = free.splice(bi, 1)[0];
    q.u.role = role;
    if (role === 'flank') {
      q.u.flankSide = side;
      flankSides.push(side);
    }
  }
}

/**
 * The careful-driving layer on top of any police driving: never run people
 * down, keep a gap to the police car in front (no rear-ending each other),
 * and at low pressure yield to traffic and take junctions slowly.
 * `ramId` is the suspect's car when it may be rammed / PIT'd (3+ stars).
 */
export function driveSafely(v: VehicleState, ctx: AiContext, input: VehicleInput, pressure: number, ramId: number | null): void {
  const caution = 1 - pressure;
  const f = forward(v.heading);
  const r = right(v.heading);
  const vf = forwardSpeed(v);
  if (vf < 0.5) return;
  const brake = brakeDecel(v.spec) * 0.8;
  const halfL = v.spec.length / 2;
  let cap = Infinity;
  let nudge = 0;
  // People: anyone in (or stepping into) the path ahead.
  const reach = halfL + 5 + vf * (0.9 + caution * 0.5) + (vf * vf) / (2 * brake * 0.75);
  for (const p of ctx.peds) {
    if (!p.alive) continue;
    const rx0 = p.x - v.x;
    const rz0 = p.z - v.z;
    const ax0 = rx0 * f.x + rz0 * f.z;
    if (ax0 < -halfL - 3 || ax0 > reach) continue;
    // Someone about to run into the side of the car: slow to a crawl (too slow to hurt anyone).
    if (dist(p.x, p.z, v.x, v.z) < halfL + 4 + vf * 0.8) {
      const rvx = p.vx - v.vx;
      const rvz = p.vz - v.vz;
      const m = 0.8 + Math.min(0.8, vf * 0.04);
      for (const t of [0.15, 0.35, 0.6, 0.85, 1.1, 1.4]) {
        const qx = rx0 + rvx * t;
        const qz = rz0 + rvz * t;
        // The car is turning: check against where its body will be pointing then.
        const ht = v.heading + v.yawRate * t;
        const fx = Math.sin(ht);
        const fz = Math.cos(ht);
        if (Math.abs(qx * fx + qz * fz) < halfL + m && Math.abs(-qx * fz + qz * fx) < v.spec.width / 2 + m) {
          cap = Math.min(cap, 1.2);
          break;
        }
      }
    }
    if (ax0 < 0) continue;
    // Far ahead only people out in the road matter (the path ahead may bend away from the kerb).
    if (ax0 > halfL + 10 && !ctx.city.isOnRoad(p.x, p.z)) continue;
    // Where they'll be when we get there.
    const tArr = Math.min(1.5, ax0 / Math.max(vf, 1));
    const rx = rx0 + p.vx * tArr;
    const rz = rz0 + p.vz * tArr;
    const ax = rx * f.x + rz * f.z;
    const lat = rx * r.x + rz * r.z;
    const lat0 = rx0 * r.x + rz0 * r.z;
    const half = v.spec.width / 2 + 0.9 + caution * 0.5;
    if (Math.abs(lat) > half && Math.abs(lat0) > half) continue;
    // Plan to stop well short (people get a bigger margin than cars).
    const gap = Math.min(ax, ax0) - halfL - 2.4;
    cap = Math.min(cap, Math.sqrt(2 * brake * 0.75 * Math.max(0, gap)));
    if (Math.abs(lat0) > 0.5 && ax0 > halfL + 3) nudge -= Math.sign(lat0) * 0.3;
  }
  // Cars ahead in our path.
  const reachV = halfL + 8 + vf * 1.2;
  for (const o of ctx.vehicles) {
    if (o === v || o.id === ramId) continue;
    const rx = o.x - v.x;
    const rz = o.z - v.z;
    const ax = rx * f.x + rz * f.z;
    if (ax <= 0 || ax > reachV + o.spec.length / 2) continue;
    const lat = rx * r.x + rz * r.z;
    if (Math.abs(lat) > (v.spec.width + o.spec.width) / 2 + 0.5) continue;
    const theirs = Math.max(0, o.vx * f.x + o.vz * f.z);
    const cop = o.driver === 'police';
    const keep = cop ? 5 + vf * 0.35 : 2.5 + caution * 3;
    const gap = ax - (v.spec.length + o.spec.length) / 2 - keep;
    // Under pressure they'll still swing out to pass traffic, but never drive into it.
    if (cop || caution > 0.6 || gap < 3) cap = Math.min(cap, theirs + Math.sqrt(2 * brake * Math.max(0, gap)));
  }
  // No real chase on: ease through junctions.
  if (caution > 0.6) {
    const n = ctx.city.traffic.nodes[ctx.city.traffic.nearest(v.x + f.x * 10, v.z + f.z * 10)];
    const nd = dist(v.x, v.z, n.x, n.z);
    const ahead = (n.x - v.x) * f.x + (n.z - v.z) * f.z;
    if (nd < 28 && ahead > -4) cap = Math.min(cap, 9 + pressure * 22 + Math.max(0, nd - 8) * 0.6);
  }
  if (nudge !== 0) input.steer = clamp(input.steer + clamp(nudge, -0.35, 0.35), -1, 1);
  if (vf > cap + 0.4) {
    input.throttle = vf > cap + 1.5 ? -1 : Math.min(input.throttle, 0);
    input.handbrake = false;
  }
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
  /** The suspect's height (feet), for 3D sight lines from the helicopter. */
  playerY?: number;
  /** Out of sight of everyone (underground on the metro). */
  hidden?: boolean;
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

/** Anyone (or any car) right behind a car that wants to reverse? */
function somethingBehind(v: VehicleState, ctx: AiContext): boolean {
  const f = forward(v.heading);
  const r = right(v.heading);
  const back = v.spec.length / 2 + 4;
  const check = (x: number, z: number, len: number, w: number) => {
    const ax = (x - v.x) * f.x + (z - v.z) * f.z;
    const lat = (x - v.x) * r.x + (z - v.z) * r.z;
    return ax < 0 && ax > -back - len && Math.abs(lat) < v.spec.width / 2 + w;
  };
  for (const p of ctx.peds) if (p.alive && check(p.x, p.z, 0.5, 0.9)) return true;
  for (const o of ctx.vehicles) if (o !== v && check(o.x, o.z, o.spec.length / 2, o.spec.width / 2)) return true;
  return false;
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
    // Look over the shoulder: never back into someone (or another car).
    if (somethingBehind(v, ctx)) act.input = { throttle: forwardSpeed(v) < -0.3 ? 1 : 0, steer: 0, handbrake: false, boost: false };
    return act;
  }

  if (u.mode === 'leave' && u.home) {
    // Head back to the station.
    act.input = navigateTo(u, v, ctx, u.home.x, u.home.z, v.spec.maxSpeed * 0.45, dt, true);
    driveSafely(v, ctx, act.input, 0, null);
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
    driveSafely(v, ctx, act.input, 0.2, null);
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
    driveSafely(v, ctx, act.input, u.roadblockAt ? 0.5 : 0.15, null);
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
    // Pursuit: each unit plays its role (see assignPursuitRoles).
    const d = dist(v.x, v.z, player.x, player.z);
    const role: PursuitRole = u.role ?? 'lead';
    const isLead = role === 'lead';
    const tx0 = intel.liveFix ? player.x : intel.knownX;
    const tz0 = intel.liveFix ? player.z : intel.knownZ;
    const lead = intel.stars >= 3 ? clamp(d / 40, 0.2, 0.9) : 0.15;
    let tx = tx0 + (intel.liveFix ? intel.playerVx * lead : 0);
    let tz = tz0 + (intel.liveFix ? intel.playerVz * lead : 0);
    // Is the suspect heading for this unit (so it should wait, not charge)?
    const towardsUs = intel.liveFix && intel.playerSpeed > 6 && ((v.x - player.x) * intel.playerVx + (v.z - player.z) * intel.playerVz) / (d * intel.playerSpeed + 1e-6) > 0.5;
    // Back-up units close in only once they're right there; until then they work their own target.
    const closeIn = isLead || (u.seesPlayer && d < (role === 'trail' ? 40 : 28) && !towardsUs);
    if (!closeIn) {
      const t = roleTarget(role, u.flankSide ?? u.side, city, intel, player.x, player.z, v.x, v.z);
      tx = t.x;
      tz = t.z;
    }
    const direct = closeIn && intel.liveFix && d < 45 && corridorClear(city, v.x, v.z, tx, tz, v.spec.width / 2 + 0.4);
    if (direct) {
      // PIT manoeuvre at 3+ stars: aim for the rear quarter of a moving car (the lead only).
      if (isLead && intel.stars >= 3 && !player.onFoot && d < 22 && intel.playerSpeed > 8) {
        const pf = forward(intel.playerHeading);
        const pr = right(intel.playerHeading);
        tx = player.x - pf.x * 1.6 + pr.x * 1.3 * u.side;
        tz = player.z - pf.z * 1.6 + pr.z * 1.3 * u.side;
      }
      let spd = top;
      if (intel.playerSpeed < 4) {
        // Stop short and get out; only a 5+ star manhunt drives at people on foot.
        spd = intel.stars >= 5 ? 14 : Math.sqrt(2 * 9 * Math.max(0, d - 8));
      } else if (isLead && intel.stars >= 3 && d < 25) spd = Math.max(top, intel.playerSpeed * 1.2);
      else if (d < 36 || !isLead) {
        // Below 3 stars (and for the back-up), shadow the car at a following distance, never tailgate or ram it.
        const gap = isLead ? followGap(intel.stars) : followGap(intel.stars) + 12;
        spd = clamp(intel.playerSpeed + (d - gap) * 0.6, 0, top);
      }
      // Never arrive faster than we can stop (unless it's a car we're ramming).
      if (player.onFoot || intel.playerSpeed < 4) spd = Math.min(spd, Math.sqrt(2 * brakeDecel(v.spec) * 0.7 * Math.max(0, d - 6)));
      act.input = steerTowards(v, tx, tz, Math.min(spd, crestSpeed(city, v)));
      avoidWalls(city, v, act.input);
      if (forwardSpeed(v) > spd + 3) act.input.throttle = -1;
      u.route = null;
    } else {
      let cruise = top;
      // A cutoff that got to the junction first waits there, ready to turn in (no barricade: that's the roadblock rules).
      if (role === 'cutoff' && dist(v.x, v.z, tx, tz) < 25 && towardsUs) cruise = 5;
      // Flankers pace the suspect on the parallel street rather than racing past.
      if (role === 'flank' && intel.liveFix) cruise = clamp(intel.playerSpeed * 1.15 + 6, 10, top);
      act.input = navigateTo(u, v, ctx, tx, tz, cruise, dt, true);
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

  // Never run anyone down, keep a gap to the car in front; ease off when there's no pressure.
  const ramId = u.mode === 'pursue' && u.role === 'lead' && intel.stars >= 3 ? player.vehicleId : null;
  driveSafely(v, ctx, act.input, u.mode === 'search' ? Math.min(0.6, pursuitPressure(intel)) : pursuitPressure(intel), ramId);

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
