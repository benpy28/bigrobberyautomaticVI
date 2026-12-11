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
import { clamp, dist, forward, right, wrapAngle } from '../core/math';
import { brakeDecel, forwardSpeed, speed, steerTowards, VehicleInput, VehicleState } from '../vehicle/vehicle';
import { avoidWalls, corridorClear, crestSpeed, driveRoute, footWaypoint, planRoute, Route } from './navigation';
import type { AiContext } from './context';
import type { City } from '../world/city';
import { integrate, PedState, stepCorpse, swimToBank } from './peds';
import { landingNear, nearestBank } from '../player/swim';
import { npcGunFired, npcGunReady, npcGunTick, type NpcGunHolder } from '../player/magazine';
import { createTrafficBrain, stepTraffic, TrafficBrain } from './traffic';

export { createHelicopter, HELI_LIGHT_RADIUS, heliCanSee, stepHelicopter } from './heli';
export type { Helicopter } from './heli';

export type PoliceMode = 'patrol' | 'pursue' | 'search' | 'roadblock' | 'leave' | 'respond' | 'stop' | 'escort';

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
  /** The crew's sidearm magazine (drive-by fire pauses to reload: magazine.ts). */
  gun: NpcGunHolder;
  crewOut: boolean;
  side: number;
  seesPlayer: boolean;
  lastSawAt: number;
  /** Time spent on scene when responding. */
  onScene: number;
  /** Current search assignment (key from the SearchCoordinator). */
  taskKey: string | null;
  taskKind: 'perimeter' | 'interior' | 'foot' | 'raid' | null;
  /** Set when the assigned point has been checked; the coordinator gives a new one. */
  taskDone: boolean;
  holdT: number;
  /** The station this unit came from (and goes back to). */
  home?: { x: number; z: number };
  /** Dispatched to set up a roadblock here. */
  roadblockAt?: { x: number; z: number };
  /** Which rule sent it (a roadblock ahead of a chase, or a barricade from 4 stars): bookkeeping. */
  blockKind?: 'roadblock' | 'barricade';
  /** When it parked across the road (sim time). */
  blockSince?: number;
  /** The crew is running back to the car to follow a suspect who drove off. */
  recall?: boolean;
  /** Canvassing the streets around a body (no suspect yet). */
  investigating?: boolean;
  /** Pursuit role from the coordinator (assignPursuitRoles). */
  role?: PursuitRole;
  /** Which side a flanker takes (+1 / -1). */
  flankSide?: number;
  /** Seconds held nose-to-tail behind a car that isn't moving; then squeeze past at walking pace. */
  walledT?: number;
  /** Turning round on full lock (steer sign; 0 = not), and for how long. */
  uTurn?: number;
  uTurnT?: number;
  backBlocked?: number;
  /** Escorting a car (a politician's motorcade, contractRun.ts): its id and how far behind to keep. */
  escortOf?: number;
  escortGap?: number;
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
/** Pressure floor while chasing a suspect (any star level): never idles behind traffic. */
export const PURSUIT_PRESSURE = 0.72;
/** Share of a car's top speed used in a pursuit. */
export const PURSUIT_TOP = 1;

export function pursuitPressure(intel: PoliceIntel): number {
  if (intel.stars <= 0) return 0;
  let p = (intel.stars - 1) * 0.22 + (intel.liveFix ? 0.12 : 0) + clamp((intel.playerSpeed - 8) / 30, 0, 0.4);
  // A live chase is a live chase at any star level: lights and siren, push through traffic.
  if (intel.liveFix || intel.chasing) p = Math.max(p, PURSUIT_PRESSURE);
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
  // Hand the lead over to a unit that has the suspect in sight and is clearly closer (the old lead backs up).
  if (!lead || (lead.u.crewOut && seeing.length) || (seeing.length && dTo(seeing[0]) < dTo(lead) - (lead.u.seesPlayer ? 25 : 15))) {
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
 * `ramId` is the suspect's car in a chase: not traffic to queue behind (the pursuit
 * code keeps the follow gap below 3 stars and lines up the PIT from 3).
 */
export function driveSafely(v: VehicleState, ctx: AiContext, input: VehicleInput, pressure: number, ramId: number | null, path: { x: number; z: number }[] = [], squeeze = false): boolean {
  const caution = 1 - pressure;
  const f = forward(v.heading);
  const r = right(v.heading);
  const vf = forwardSpeed(v);
  // Held behind a car that isn't going anywhere (so the caller can back out and go round).
  let walled = false;
  if (vf < -1.5) return false;
  const brake = brakeDecel(v.spec) * 0.8;
  const halfL = v.spec.length / 2;
  let cap = Infinity;
  let nudge = 0;
  let passSteer = 0;
  /** Is there room to pass `o` (left by default: the oncoming lane), and steer for the gap if so. */
  const overtake = (v: VehicleState, o: VehicleState, ctx: AiContext, f: { x: number; z: number }, r: { x: number; z: number }, lat: number, ax: number, reach: number): boolean => {
    const side = lat > 0.4 ? -1 : lat < -0.4 ? 1 : -1;
    const off = (v.spec.width + o.spec.width) / 2 + 0.9;
    const want = lat + side * off; // where the gap is, relative to our centre line
    const px = v.x + f.x * (ax + o.spec.length / 2 + 6) + r.x * want;
    const pz = v.z + f.z * (ax + o.spec.length / 2 + 6) + r.z * want;
    if (!corridorClear(ctx.city, v.x, v.z, px, pz, v.spec.width / 2 + 0.3)) return false;
    for (const q of ctx.vehicles) {
      if (q === v || q === o || q.id === ramId || !q.alive) continue;
      const qx = q.x - v.x;
      const qz = q.z - v.z;
      const qa = qx * f.x + qz * f.z;
      if (qa < -2 || qa > reach + 25) continue;
      // Anything in the passing lane (oncoming traffic closes fast).
      if (Math.abs(qx * r.x + qz * r.z - want) < (v.spec.width + q.spec.width) / 2 + 0.6) return false;
    }
    if (Math.abs(want) > 0.2) passSteer = clamp(want * 0.12, -0.35, 0.35);
    return true;
  };
  // Curvature of the path ahead (towards +right), from the yaw now and where the wheel is turned.
  const pathCurve = (-v.yawRate - input.steer * 0.25) / Math.max(vf, 4);
  // People: anyone in (or stepping into) the path ahead.
  const reach = halfL + 5 + vf * (0.9 + caution * 0.5) + (vf * vf) / (2 * brake * 0.75);
  for (const p of ctx.peds) {
    if (!p.alive) continue;
    const rx0 = p.x - v.x;
    const rz0 = p.z - v.z;
    const ax0 = rx0 * f.x + rz0 * f.z;
    if (ax0 < -halfL - 3 || ax0 > reach) continue;
    // Someone about to run into the side of the car: slow to a crawl (too slow to hurt anyone).
    // (Someone running towards the car, or anyone the body will sweep over in a tight turn.)
    const pSpeed = Math.hypot(p.vx, p.vz);
    const running = pSpeed > 2 && p.vx * (v.x - p.x) + p.vz * (v.z - p.z) > 0;
    if ((running || Math.abs(v.yawRate) > 0.3) && dist(p.x, p.z, v.x, v.z) < halfL + 4 + vf * 0.8) {
      const rvx = p.vx - v.vx;
      const rvz = p.vz - v.vz;
      const m = running ? 0.8 + Math.min(0.8, vf * 0.04) : 0.5 + Math.min(0.4, vf * 0.02);
      for (const t of [0.15, 0.35, 0.6, 0.85, 1.1, 1.4]) {
        const qx = rx0 + rvx * t;
        const qz = rz0 + rvz * t;
        // The car is turning: check against where its body will be pointing then.
        const ht = v.heading + v.yawRate * t;
        const fx = Math.sin(ht);
        const fz = Math.cos(ht);
        if (Math.abs(qx * fx + qz * fz) < halfL + m && Math.abs(-qx * fz + qz * fx) < v.spec.width / 2 + m) {
          // About to touch: crawl. Further off: just be able to stop short of them.
          cap = Math.min(cap, running && t < 0.7 ? 1.2 : Math.max(1.2, Math.sqrt(2 * brake * 0.75 * Math.max(0, vf * t - 1.5))));
          break;
        }
      }
    }
    // Right alongside the body: creep past (a wing or the back end clips people otherwise).
    if (Math.abs(ax0) < halfL + 1 && Math.abs(rx0 * r.x + rz0 * r.z) < v.spec.width / 2 + 0.9) cap = Math.min(cap, 2);
    if (ax0 < 0) continue;
    // Far ahead only people out in the road matter (the path ahead may bend away from the kerb).
    // People running scared can dart anywhere (and speed up): give them more room.
    const scared = p.mode === 'flee' || pSpeed > 2.5;
    // Someone running scared close to the line we're on: slow enough to stop if they bolt across.
    if (scared && ax0 > 0 && ax0 < 30 && Math.abs(rx0 * r.x + rz0 * r.z) < 7) cap = Math.min(cap, 4 + Math.sqrt(2 * brake * 0.6 * Math.max(0, ax0 - halfL - 2)));
    if (ax0 > halfL + 10 && !ctx.city.isOnRoad(p.x, p.z) && !(scared && ax0 < halfL + 30)) continue;
    // Where they'll be when we get there, and when the back of the car has gone by.
    const tArr = Math.min(1.5, ax0 / Math.max(vf, 1));
    const tEnd = Math.min(1.8, (ax0 + halfL * 2 + 1) / Math.max(vf, 1));
    const pvx = scared ? p.vx * 1.6 : p.vx;
    const pvz = scared ? p.vz * 1.6 : p.vz;
    const rx = rx0 + pvx * tArr;
    const rz = rz0 + pvz * tArr;
    const ax = rx * f.x + rz * f.z;
    // Relative to where the car's path will be (it may be sliding or turning towards them).
    const slide = v.vx * r.x + v.vz * r.z;
    const bend = (d: number): number => (d * d * pathCurve) / 2;
    const lat0 = rx0 * r.x + rz0 * r.z;
    const lat = rx * r.x + rz * r.z - slide * tArr - bend(ax0);
    const lat1 = (rx0 + pvx * tEnd) * r.x + (rz0 + pvz * tEnd) * r.z - slide * tEnd - bend(ax0 + halfL);
    const half = v.spec.width / 2 + 0.9 + caution * 0.5 + (scared ? 0.8 : 0);
    if (Math.abs(lat) > half && Math.abs(lat0) > half && Math.abs(lat1) > half && Math.sign(lat0) === Math.sign(lat1) && Math.sign(lat) === Math.sign(lat0)) continue;
    // Plan to stop well short (people get a bigger margin than cars).
    const gap = Math.min(ax, ax0) - halfL - 2.4;
    cap = Math.min(cap, Math.sqrt(2 * brake * 0.75 * Math.max(0, gap)));
    if (Math.abs(lat0) > 0.5 && ax0 > halfL + 3) nudge -= Math.sign(lat0) * 0.3;
  }
  // Round the corner: people on the line the car is steering along (the straight-ahead check misses a
  // crossing in the street it's about to turn into).
  if (path.length) {
    const halfP = v.spec.width / 2 + 1.2;
    for (const p of ctx.peds) {
      if (!p.alive || dist(p.x, p.z, v.x, v.z) > reach) continue;
      // Only what's in front: a car turning round on the spot doesn't drive down that line.
      if ((p.x - v.x) * f.x + (p.z - v.z) * f.z < 0) continue;
      let ax = v.x;
      let az = v.z;
      let run = 0;
      for (const q of path) {
        const sx = q.x - ax;
        const sz = q.z - az;
        const len = Math.hypot(sx, sz);
        if (len > 0.5) {
          // Where they'll be by the time we get level with them.
          const tA = Math.min(1.5, (run + Math.max(0, ((p.x - ax) * sx + (p.z - az) * sz) / len)) / Math.max(vf, 1));
          const px = p.x + p.vx * tA - ax;
          const pz = p.z + p.vz * tA - az;
          const along = (px * sx + pz * sz) / len;
          const off = Math.abs(px * sz - pz * sx) / len;
          if (along > -1 && along < len + 1 && off < halfP) {
            cap = Math.min(cap, Math.sqrt(2 * brake * 0.75 * Math.max(0, run + along - halfL - 2.4)));
            break;
          }
        }
        run += len;
        if (run > reach) break;
        ax = q.x;
        az = q.z;
      }
    }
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
    // In a chase, swing out and pass slow traffic when the other side is clear.
    if (!cop && pressure >= PURSUIT_PRESSURE && theirs < Math.max(vf - 1.5, 0.5) && overtake(v, o, ctx, f, r, lat, ax, reachV)) {
      const room = ax - (v.spec.length + o.spec.length) / 2 - 1;
      cap = Math.min(cap, theirs + 4 + Math.sqrt(2 * brake * Math.max(0, room)));
      continue;
    }
    const keep = cop ? 5 + vf * 0.35 : 2.5 + caution * 3;
    const gap = ax - (v.spec.length + o.spec.length) / 2 - keep;
    // Under pressure they'll still swing out to pass traffic, but never drive into it.
    if (cop || caution > 0.6 || gap < 3) {
      cap = Math.min(cap, Math.max(squeeze ? 2.5 : 0, theirs + Math.sqrt(2 * brake * Math.max(0, gap))));
      if (theirs < 0.5 && gap < 1.5 && Math.hypot(o.vx, o.vz) < 0.5) walled = true;
    }
  }
  // No real chase on: ease through junctions.
  if (caution > 0.6) {
    const n = ctx.city.traffic.nodes[ctx.city.traffic.nearest(v.x + f.x * 10, v.z + f.z * 10)];
    const nd = dist(v.x, v.z, n.x, n.z);
    const ahead = (n.x - v.x) * f.x + (n.z - v.z) * f.z;
    if (nd < 28 && ahead > -4) cap = Math.min(cap, 9 + pressure * 22 + Math.max(0, nd - 8) * 0.6);
  }
  if (passSteer !== 0) nudge += passSteer;
  if (nudge !== 0) input.steer = clamp(input.steer + clamp(nudge, -0.35, 0.35), -1, 1);
  if (vf > cap + 0.4 || (cap < 0.5 && input.throttle > 0)) {
    // (Easier on the brakes mid-turn: locking up in a corner slides the car sideways into people.)
    input.throttle = vf > cap + 1.5 ? (Math.abs(v.yawRate) > 0.4 ? -0.6 : -1) : Math.min(input.throttle, 0);
    input.handbrake = false;
  }
  return walled && cap < 1;
}

export function createPoliceUnit(vehicleId: number, mode: PoliceMode, from: number, to: number, side: number): PoliceUnit {
  return {
    vehicleId, mode, brain: createTrafficBrain(vehicleId, from, to), route: null, routeX: 0, routeZ: 0, repath: 0,
    searchX: 0, searchZ: 0, stuck: 0, reverse: 0, reverseSteer: 0, shootCd: 1, gun: { id: vehicleId, mag: undefined, reloadT: undefined }, crewOut: false, side, seesPlayer: false, lastSawAt: -999, onScene: 0,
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
  /** Hot pursuit: a live chase that lost sight of the suspect only seconds ago. */
  chasing?: boolean;
  /** The suspect is up on a roof: officers on foot wait at the foot of this fire escape (they don't climb after you). */
  ladderX?: number;
  ladderZ?: number;
  /** Hands up, no gun: officers walk up and cuff you instead of shooting. */
  surrendered?: boolean;
  /** The suspect is at the wheel of a tank: box it in from a distance, never ram it (TANK_STANDOFF). */
  tank?: boolean;
  /** Radius of the search area (m), while searching. */
  searchRadius?: number;
  /** Smoke between two points blocks the view (throwables: the helicopter can't see through a cloud). */
  smoke?: (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => boolean;
  /** The helicopter's sight range factor, 0..1 (fog and rain: `visibility`). */
  skySight?: number;
}

/** Against a tank the lead holds this far off (m): close enough to keep it in sight, too far to be run over. */
export const TANK_STANDOFF = 30;
/** Officers on foot keep at least this far from a tank (they fire launchers from here, never walk up to it). */
export const TANK_FOOT_KEEP = 28;
/** From this many stars SWAT and Guard crews get out within this range of a tank they can see and use launchers. */
export const TANK_LAUNCHER_STARS = 5;
export const TANK_DISMOUNT_RANGE = 75;

/** An officer cuffs you only right beside you: this close on the ground... */
export const ARREST_REACH = 1.8;
/** ...and at about the same height (a suspect on a roof or an upper floor can't be cuffed from the street). */
export const ARREST_HEIGHT = 1.2;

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

/** Room to turn round on full lock (half a circle) without touching a wall, kerb post or tree? */
export function uTurnClear(city: City, v: VehicleState, left: boolean): boolean {
  const R = v.spec.wheelBase / Math.tan(v.spec.steerMax) + 0.4;
  const side = left ? 1 : -1;
  // Centre of the turn: to the left (or right) of the car.
  const cx = v.x + Math.cos(v.heading) * R * side;
  const cz = v.z - Math.sin(v.heading) * R * side;
  let px = v.x;
  let pz = v.z;
  for (let k = 1; k <= 6; k++) {
    const h = v.heading + (side * Math.PI * k) / 6;
    const qx = cx - Math.cos(h) * R * side;
    const qz = cz + Math.sin(h) * R * side;
    if (!corridorClear(city, px, pz, qx, qz, v.spec.width / 2 + 0.25)) return false;
    px = qx;
    pz = qz;
  }
  return true;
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
  npcGunTick(u.gun, 'pistol', dt);
  const act: PoliceAction = { input: { throttle: 0, steer: 0, handbrake: false, boost: false }, shoot: 0, dismount: false };
  let aim: { x: number; z: number } | null = null;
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
  if (u.mode === 'escort') {
    // Keep station behind the escorted car at its pace (no siren, no hurry); lose it and go home.
    let lead: VehicleState | null = null;
    for (const o of ctx.vehicles) if (o.id === u.escortOf) lead = o;
    if (!lead || !lead.alive) {
      u.mode = 'leave';
      return act;
    }
    const lf = forward(lead.heading);
    const gap = u.escortGap ?? 10;
    const tx = lead.x - lf.x * gap;
    const tz = lead.z - lf.z * gap;
    const d = dist(v.x, v.z, tx, tz);
    const ls = speed(lead);
    if (ls < 1 && d < 6) act.input = { throttle: 0, steer: 0, handbrake: true, boost: false };
    else if (d < 40 && corridorClear(city, v.x, v.z, tx, tz, v.spec.width / 2 + 0.3)) {
      act.input = steerTowards(v, tx, tz, Math.min(ls + d * 0.5, v.spec.maxSpeed * 0.8, Math.sqrt(2 * brakeDecel(v.spec) * 0.6 * Math.max(0, d - 1)) + ls));
      avoidWalls(city, v, act.input);
    } else act.input = navigateTo(u, v, ctx, tx, tz, v.spec.maxSpeed * 0.7, dt, true);
    driveSafely(v, ctx, act.input, 0.2, null);
    return act;
  }
  if (u.mode === 'respond') {
    const d = dist(v.x, v.z, u.searchX, u.searchZ);
    // As close as the roads go (the scene can be in a courtyard or a park): stopped near it counts as there.
    u.holdT = d < 70 && speed(v) < 0.5 ? u.holdT + dt : 0;
    if (d > 16 && u.onScene === 0 && u.holdT < 2) act.input = navigateTo(u, v, ctx, u.searchX, u.searchZ, v.spec.maxSpeed * (u.roadblockAt ? 0.9 : 0.6), dt, true);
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

  // In a chase every unit drives flat out (the careful-driving layer still keeps people safe).
  const top = u.mode === 'pursue' ? v.spec.maxSpeed * PURSUIT_TOP : v.spec.maxSpeed * clamp(0.62 + intel.stars * 0.06, 0.6, 0.95);
  if (u.mode === 'search') {
    // Drive to the assigned search point, then hold and look around.
    const d = dist(v.x, v.z, u.searchX, u.searchZ);
    if (u.holdT > 0) {
      u.holdT -= dt;
      act.input = { throttle: 0, steer: 0, handbrake: true, boost: false };
      if (u.holdT <= 0) u.taskDone = true;
    } else if (d < 14 || (u.route && u.route.idx >= u.route.pts.length - 1 && forwardSpeed(v) < 2 && d < 40)) {
      // Perimeter units hold the junction to contain the area; sweepers glance and move on.
      u.holdT = u.taskKind === 'perimeter' ? 8 : u.taskKind === 'raid' ? 20 : 2.5;
      act.input = { throttle: -1, steer: 0, handbrake: false, boost: false };
      // A raid team goes in through the door; some other crews get out to search alleys and doorways on foot.
      if (u.taskKind === 'raid') act.dismount = !u.crewOut;
      else if (u.taskKind === 'interior' && !u.crewOut && ctx.rng.chance(0.45)) act.dismount = true;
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
    // (From 3 stars a suspect who has stopped gets surrounded: flank and cutoff come in too.)
    const closeIn = isLead || (intel.liveFix && intel.stars >= 3 && intel.playerSpeed < 4 && role !== 'trail') || (u.seesPlayer && d < (role === 'trail' ? 40 : 28) && !towardsUs);
    if (!closeIn) {
      const t = roleTarget(role, u.flankSide ?? u.side, city, intel, player.x, player.z, v.x, v.z);
      tx = t.x;
      tz = t.z;
    }
    const direct = closeIn && intel.liveFix && d < 45 && corridorClear(city, v.x, v.z, tx, tz, v.spec.width / 2 + 0.4);
    if (direct) {
      // PIT manoeuvre at 3+ stars: aim for the rear quarter of a moving car (the lead only). Never a tank.
      if (isLead && intel.stars >= 3 && !player.onFoot && d < 22 && intel.playerSpeed > 8 && !intel.tank) {
        const pf = forward(intel.playerHeading);
        const pr = right(intel.playerHeading);
        tx = player.x - pf.x * 1.6 + pr.x * 1.3 * u.side;
        tz = player.z - pf.z * 1.6 + pr.z * 1.3 * u.side;
      }
      let spd = top;
      if (intel.tank) {
        // A tank: stay on it at a stand-off (lead) or a little further (back-up), never into it.
        const gap = isLead ? TANK_STANDOFF : TANK_STANDOFF + 10;
        spd = clamp(intel.playerSpeed + (d - gap) * 0.7, 0, top);
      } else if (intel.playerSpeed < 4) {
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
      aim = { x: tx, z: tz };
    } else {
      let cruise = top;
      // A cutoff that got to the junction first waits there, ready to turn in (no barricade: that's the roadblock rules).
      if (role === 'cutoff' && dist(v.x, v.z, tx, tz) < 25 && towardsUs) cruise = 5;
      // Flankers pace the suspect on the parallel street rather than racing past.
      if (role === 'flank' && intel.liveFix) cruise = clamp(intel.playerSpeed * 1.15 + 6, 10, top);
      act.input = navigateTo(u, v, ctx, tx, tz, cruise, dt, true);
    }
    // Suspect gone by the other way: swing round on full lock if the street is wide enough,
    // rather than a slow three-point turn.
    // Once started, the turn is finished (or given up after a few seconds).
    const err = wrapAngle(Math.atan2(tx - v.x, tz - v.z) - v.heading);
    if (u.uTurn) {
      u.uTurnT = (u.uTurnT ?? 0) + dt;
      if (Math.abs(err) < 0.6 || u.uTurnT > 5 || v.impact > 1 || !uTurnClear(city, v, u.uTurn < 0)) u.uTurn = 0;
      else act.input = { throttle: 0.6, steer: u.uTurn, handbrake: false, boost: false };
    } else if ((intel.liveFix || intel.chasing) && act.input.throttle < 0 && forwardSpeed(v) < 6 && forwardSpeed(v) > -1 && Math.abs(v.yawRate) < 0.6 && Math.abs(err) > 1.75 && uTurnClear(city, v, err > 0)) {
      u.uTurn = err > 0 ? -1 : 1;
      u.uTurnT = 0;
      u.route = null;
      act.input = { throttle: 0.6, steer: u.uTurn, handbrake: false, boost: false };
    }
    act.input.boost = false; // real cars: no nitro, police included
    // A tank at 5+ stars: SWAT and Guard crews pull up where they can see it (not in its path) and get
    // out with launchers; the rest keep boxing it in from their cars.
    if (intel.tank && intel.stars >= TANK_LAUNCHER_STARS && (v.spec.kind === 'swat' || v.spec.kind === 'guard') && u.seesPlayer && !u.crewOut && d < TANK_DISMOUNT_RANGE && d > 18) {
      act.input = { throttle: forwardSpeed(v) > 0.5 ? -1 : 0, steer: 0, handbrake: speed(v) < 3, boost: false };
      if (speed(v) < 2) act.dismount = true;
    }
    // Only get out once the suspect has really stopped (not a car pulling away), so
    // officers don't step out in front of a car that's about to floor it.
    if (intel.liveFix && !intel.tank && intel.playerSpeed < 4 && (intel.stoppedFor ?? 99) > (player.onFoot ? 0 : 2) && d < 22 && speed(v) < 3 && !u.crewOut) act.dismount = true;
    // Drive-by fire from the passenger seat at 3+ stars.
    // Below 3 stars only at a dangerous suspect (armed, shooting, a killing), whatever their record.
    const armedThreat = !intel.surrendered && (intel.stars >= 3 || (intel.dangerous ?? true));
    if (u.seesPlayer && armedThreat && intel.stars >= Math.max(1, (intel.lethalFrom ?? 2) + 1) && d < 38 && u.shootCd === 0 && npcGunReady(u.gun)) {
      u.shootCd = ctx.rng.range(0.8, 1.4);
      npcGunFired(u.gun, 'pistol');
      act.shoot = clamp(0.5 - d / 90 - intel.playerSpeed / 120 + intel.stars * 0.04, 0.05, 0.55);
    }
  }

  // Never run anyone down, keep a gap to the car in front; ease off when there's no pressure.
  // In a chase the suspect's own car is not traffic to queue behind (followGap / PIT handle it).
  const ramId = u.mode === 'pursue' ? player.vehicleId : null;
  const path = aim ? [aim] : u.route ? u.route.pts.slice(u.route.idx, u.route.idx + 2) : [];
  const go = act.input.throttle > 0.5;
  const walled = driveSafely(v, ctx, act.input, u.mode === 'search' ? Math.min(0.6, pursuitPressure(intel)) : pursuitPressure(intel), ramId, path, (u.walledT ?? 0) > 2);
  // Two cars waiting on each other: after a moment nose in gently and push past (too slow to be a crash).
  u.walledT = go && walled ? (u.walledT ?? 0) + dt : (u.walledT ?? 0) > 2 && (u.walledT ?? 0) < 5 ? (u.walledT ?? 0) + dt : 0;

  // Stuck against something: reverse out the other way and re-plan.
  if (act.input.throttle > 0.5 && Math.abs(forwardSpeed(v)) < 2.5) u.stuck += dt;
  else u.stuck = Math.max(0, u.stuck - dt * 2);
  // Backing up (a three-point turn) into something that doesn't give: drop the plan and think again.
  u.backBlocked = act.input.throttle < -0.3 && Math.abs(forwardSpeed(v)) < 0.3 && u.reverse <= 0 ? (u.backBlocked ?? 0) + dt : 0;
  if (u.backBlocked > 2) {
    u.backBlocked = 0;
    u.route = null;
    // Pull forward on the other lock (the second leg of the turn).
    if (u.mode === 'pursue' && uTurnClear(ctx.city, v, act.input.steer > 0)) {
      u.uTurn = act.input.steer > 0 ? -1 : 1;
      u.uTurnT = 2;
    }
  }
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
  npcGunTick(p, p.gun ?? 'pistol', dt);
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
  if ((sees || intel.liveFix) && intel.ladderX !== undefined && intel.ladderZ !== undefined) {
    // Up on a roof: wait at the foot of the ladder (the helicopter has the roof).
    tx = intel.ladderX + ((p.id % 3) - 1) * 1.2;
    tz = intel.ladderZ;
  }
  const d = dist(p.x, p.z, tx, tz);
  const dp = dist(p.x, p.z, player.x, player.z);
  const lethal = intel.stars >= (intel.lethalFrom ?? 2) && (intel.dangerous ?? true) && !intel.surrendered;
  // Keep a firing distance when shooting; close in to cuff otherwise. A tank: well back.
  const keep = intel.tank && (sees || intel.liveFix) ? TANK_FOOT_KEEP : lethal && sees ? 8 : searching ? 0.5 : 0.9;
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
  // Too close to a tank: back away from it (it can turn its gun, and it flattens what it drives over).
  if (intel.tank && dp < TANK_FOOT_KEEP - 6) {
    const s = 5.5 / (dp || 1);
    tvx = (p.x - player.x) * s;
    tvz = (p.z - player.z) * s;
  }
  // The suspect's car pulls away or comes at them: get out of its path, sideways.
  if (intel.driving && intel.playerSpeed > 1.5) {
    const sp = intel.playerSpeed;
    const rx = p.x - player.x;
    const rz = p.z - player.z;
    const along = (rx * intel.playerVx + rz * intel.playerVz) / sp;
    const across = (rx * intel.playerVz - rz * intel.playerVx) / sp;
    if (along > -1 && along < 3 + sp * 0.8 && Math.abs(across) < (intel.tank ? 3.8 : 2.8)) {
      const sgn = across >= 0 ? 1 : -1;
      tvx = (intel.playerVz / sp) * sgn * 6.5;
      tvz = (-intel.playerVx / sp) * sgn * 6.5;
    }
  }
  integrate(p, tvx, tvz, dt, city);
  if (sees) p.heading = Math.atan2(player.x - p.x, player.z - p.z);
  if (sees && lethal && p.fireCooldown === 0 && dp < 45 && npcGunReady(p)) {
    p.fireCooldown = ctx.rng.range(0.7, 1.3);
    p.muzzle = 0.06;
    npcGunFired(p, p.gun ?? 'pistol');
    res.shoot = clamp(0.55 - dp / 70 - intel.playerSpeed / 60, 0.05, 0.5);
  }
  // Cuffs need the officer right next to you (3D: not from the street below a roof), seeing you, above ground.
  const dy = Math.abs((intel.playerY ?? p.y) - p.y);
  res.arresting = sees && !intel.hidden && dp < ARREST_REACH && dy < ARREST_HEIGHT && intel.playerSpeed < 3 && !player.swimming;
  return res;
}

