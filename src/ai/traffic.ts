/**
 * Ambient traffic: cars follow the intersection waypoint graph in the right-hand
 * lane, stop at red/amber lights and for obstacles, pick random turns (no
 * U-turns), and panic (speed up, ignore lights) after nearby gunfire.
 */
import { clamp, dist2, forward, right, wrapAngle } from '../core/math';
import { cornerSpeed, nearestEdge } from './navigation';
import { chooseNextNode } from '../world/graph';
import type { City, RingArc, Roundabout, TravelAxis } from '../world/city';
import { steerTowards, VehicleInput, VehicleState, forwardSpeed, lateralLimit, speed } from '../vehicle/vehicle';
import type { AiContext, Hazard } from './context';

export interface TrafficBrain {
  vehicleId: number;
  from: number;
  to: number;
  panic: number; // seconds remaining
  stuck: number;
  reverse: number;
  honk: number;
  /** Debug/test: the reason the car is currently braking. */
  brakingFor: 'none' | 'light' | 'obstacle' | 'box' | 'yield';
  /** Pulled over for an emergency vehicle. */
  yielding: boolean;
  /** The turn already chosen for the next intersection (-1 = not yet). */
  next: number;
  /** The node before `from` (-1 = none): the turn just taken, followed until we're out of the box. */
  prev?: number;
  /** Indicator (read-only, for the renderer): -1 left, 1 right, 0 off. On before a turn and through it. */
  turnSignal: -1 | 0 | 1;
  /** Seconds sat behind something that isn't going anywhere (a parked car, a wreck, a stopped player). */
  blockedT?: number;
  /** A hothead or a driver already wound up: they sit behind the player's car and fume (road rage) rather than go round it. */
  fuming?: boolean;
  /** Set on the step a honk starts (the simulation reports horns from it). */
  honked?: boolean;
  /** Going round a stationary obstacle: who, and how far along ('back' = reversing for room first). */
  overtake?: { id: number; phase: 'back' | 'pass'; t: number } | null;
  /** Debug/test: the vehicle it is braking for this step (undefined = none). */
  blockerId?: number;
  /** Seconds stopped beside (not behind) a car that's waiting to go round someone standing in the road: we're in its way out. */
  besideT?: number;
  /** Seconds stopped face to face (or across) with a car that is also stopped and has it in its way. */
  standoff?: number;
  /** Seconds left holding still after backing off to give way. */
  giveWay?: number;
  /** Unsticks (backing up) since last properly under way: each one backs off further. */
  unsticks?: number;
  /** Seconds stopped against something while out of line with the lane. */
  wedged?: number;
  /** Seconds crawling while pointing well away from its own edge (shoved or swerved into another street): see LOST_AFTER. */
  lost?: number;
  /** Seconds left keeping right to edge past a car met head-on (dodgeId), which has to back off for us. */
  dodge?: number;
  dodgeId?: number;
  /** Debug/test: why it couldn't pull out round the obstacle last time it looked (a vehicle id in the way, -1 no room before the junction, -2 someone walking there; 0 = it could). */
  passFail?: number;
  /** Seconds stopped for someone standing still in the road ahead (not crossing). */
  personT?: number;
  /** Where the person we're stopped for was, and how long they've been within a metre of it (s). */
  personX?: number;
  personZ?: number;
  personStill?: number;
  /** Edging round someone standing in the road, at walking pace (see PERSON_PASS_AFTER). */
  edge?: PersonPass | null;
}

/**
 * Going round someone standing in the road: a straight line (origin, direction) the car was on, the
 * side offset it passes at, and who it is (the player, or a pedestrian by id) and where they stood.
 */
export interface PersonPass {
  ox: number;
  oz: number;
  dx: number;
  dz: number;
  /** Offset of the passing line from (ox, oz), along right() of (dx, dz) (negative = left). */
  shift: number;
  /** The person: -1 = the player, else a pedestrian id. And where they were standing. */
  who: number;
  px: number;
  pz: number;
  phase: 'back' | 'pass';
  t: number;
  /** Seconds in this phase backing up, or held still because the car would come too close to them. */
  held: number;
  /** Steering while backing up: straight at first (for room); away from them after getting stuck too close. */
  backSteer: number;
}

export function createTrafficBrain(vehicleId: number, from: number, to: number): TrafficBrain {
  // (The optional fields are declared here so every brain has one object shape: stepTraffic runs
  // per car per step and deoptimised on the mix of shapes.)
  return {
    vehicleId, from, to, panic: 0, stuck: 0, reverse: 0, honk: 0, brakingFor: 'none', yielding: false, next: -1, turnSignal: 0,
    blockedT: undefined, fuming: undefined, honked: undefined, overtake: undefined,
    blockerId: undefined, standoff: 0, giveWay: 0, unsticks: 0, passFail: 0, dodge: 0, dodgeId: -1, wedged: 0, lost: 0,
    personT: 0, edge: null, prev: -1, personX: 0, personZ: 0, personStill: 0,
  };
}

/** Seconds stuck behind a stationary obstacle before a driver honks and looks to go round. */
export const OVERTAKE_AFTER = 4;
/** Clear road needed in the lane they pull out into (m ahead of them, past the obstacle). */
export const OVERTAKE_CLEAR = 45;

/** Stopped this long with a stopped car that also has us in its way: one of the two gives way. */
export const STANDOFF_AFTER = 1.5;
/** Backing off to give way: seconds in reverse, then seconds holding still while the other goes. */
export const GIVE_WAY_REVERSE = 1.3;
export const GIVE_WAY_HOLD = 2.5;
/** Edging past a car met head-on: seconds, and how far right of our line. */
export const DODGE_TIME = 3;
export const DODGE_SHIFT = 2.6;
/** Stuck nose-first into a parked car out of line with the lane, with no way round: back off and re-align after this long. */
export const REALIGN_AFTER = 4;
/** Stopped against a car while out of line with the lane this long: back off and re-align. */
export const WEDGED_AFTER = 10;
/**
 * Crawling this long while pointing well away from its edge (a swerve or a shove turned it into the
 * side street): it takes the street it is actually in. (A bus turned into a 14 m side street by a
 * near miss crawled back and forth for 40 s trying to face the avenue behind it.)
 */
export const LOST_AFTER = 4;
/** The stop line, this far (m) back from the edge of the road crossed (the grid's painted lines; the boulevard's and the give-way lines at roundabouts are nearer). */
export const STOP_LINE = 3.6;
export const STOP_LINE_NEAR = 2;
/** ...or crawling this far (m) beyond the edge of the street its edge runs along: it's in another street. */
export const LOST_OFF_STREET = 6;

/**
 * Someone standing still in the lane (not crossing): after this long stopped for them (a honk
 * first), an ordinary car edges round them if the other side is clear. Police drive their own way.
 */
export const PERSON_PASS_AFTER = 3.5;
/** Going round someone just short of the stop line only with this much green left (s). */
const PASS_GREEN_LEFT = 4;
/** Someone who stays within this of one spot (m) isn't getting anywhere, whatever their speed says. */
const PINNED_R = 2;
/** Seconds stopped for someone standing in the road before the honk. */
export const PERSON_HONK_AFTER = 1.2;
/** Gap kept between the car's side and the person's body going round them (m), and the body's radius. */
export const PERSON_GAP = 1.2;
export const PERSON_BODY = 0.3;
/** Closest the car's corner may come to their body while swinging out round them (m). */
export const PERSON_MIN_GAP = 0.9;
/** Walking pace while going round someone (m/s). */
export const PERSON_PASS_SPEED = 2;
/** Slower than this (m/s) counts as standing still. */
const STANDING = 0.35;
/** Extra room (m) an ordinary driver leaves when stopping for someone standing still in the road. */
const STANDING_BERTH = 1.8;

/**
 * Room (m, from the nose to them) a vehicle needs to swing out a lane's width round someone
 * standing in front of it: an S-bend at full lock, the nose clear of them about half way through.
 * About 3.6 m for a compact, 5 for a pickup, 7 for a bus.
 */
export function swingRoom(spec: VehicleState['spec']): number {
  const r = spec.wheelBase / Math.tan(Math.max(0.2, spec.steerMax));
  const c = Math.max(-1, 1 - 3 / (2 * r));
  return Math.max(3.5, r * Math.sqrt(1 - c * c) + 1);
}

/** How much further back than usual a driver stops for someone standing: enough to swing round them. */
function standingBerth(spec: VehicleState['spec']): number {
  return Math.max(STANDING_BERTH, swingRoom(spec) - 1.4);
}

/** Is `p` in the path of vehicle `o` (ahead of it, within a lane's width, close)? Same band the obstacle scan uses. */
export function inPathOf(o: VehicleState, px: number, pz: number, range = 12, half = 2.3): boolean {
  const s = Math.sin(o.heading);
  const c = Math.cos(o.heading);
  const rx = px - o.x;
  const rz = pz - o.z;
  const fd = rx * s + rz * c; // forward (sin h, cos h)
  return fd > 0 && fd < range && Math.abs(-rx * c + rz * s) <= half; // right (-cos h, sin h)
}

/**
 * Two stopped cars in each other's way (face to face, or across each other in a junction):
 * does `me` give way to `other`? Deterministic, so exactly one of a pair backs off: emergency
 * vehicles and anyone not in ambient traffic (police, the player) go first; between two
 * ordinary cars the one that has been in the world longer (lower id) goes first.
 */
export function givesWay(me: VehicleState, other: VehicleState): boolean {
  if (me.siren !== other.siren) return other.siren;
  if (other.driver !== 'npc') return true;
  if (me.driver !== 'npc') return false;
  return me.id > other.id;
}

/**
 * A standoff: both stopped, `other` is an AI-driven car (traffic or police; empty cars, wrecks and
 * the player's car are the overtake rule's), and it isn't simply the car in front in the same
 * queue (it has us in its way too, or it's pointing across or against our lane).
 */
export function inStandoff(me: VehicleState, other: VehicleState): boolean {
  if (!other.alive || (other.driver !== 'npc' && other.driver !== 'police') || speed(me) > 1 || speed(other) > 1) return false;
  // (A little wider than the scan: alongside and angled in, we're in its way even if its scan
  // is on something else, e.g. waiting for us to clear the lane it wants to pull out into.)
  if (inPathOf(other, me.x, me.z, 12, 2.8)) return true;
  return Math.abs(wrapAngle(other.heading - me.heading)) > 0.6;
}

/** Something worth going round: parked or abandoned, a wreck, or the player's car sitting there (not a car in a queue). */
function stationaryObstacle(o: VehicleState): boolean {
  return speed(o) < 0.5 && (!o.alive || o.driver === 'none' || o.driver === 'player' || o.standing);
}

export interface LaneGeometry {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  dx: number;
  dz: number;
  len: number;
  axis: TravelAxis;
  lane: number;
  /** Half-width of the road being crossed at the destination intersection. */
  crossHalf: number;
  /** Half-width of the road crossed at the start (the junction box this edge leaves from). */
  startHalf: number;
  /** Half-width of the road this edge runs along. */
  roadHalf: number;
  cruise: number;
  /** Round a roundabout's ring (along and toEnd are by angle: see edgeProgress). */
  ring: RingArc | null;
  /** Approach to a roundabout (index): give way to the ring at the line. -1 otherwise. */
  rb: number;
  /** Approach: ring angle where it joins. */
  mergeA: number;
  /** Way off a roundabout: ring angle where it leaves the ring (NaN otherwise). */
  exitA: number;
}

/** Geometry of the right-hand lane for travelling from node a to node b. */
export function laneGeometry(city: City, a: number, b: number): LaneGeometry {
  // Off the grid (a roundabout, the boulevard, a junction it crosses): the city has it worked out.
  const s = city.laneSpec(a, b);
  if (s) {
    const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0) || 1;
    return {
      x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1, dx: (s.x1 - s.x0) / len, dz: (s.z1 - s.z0) / len,
      len: s.ring ? s.ring.r * (s.ring.a1 - s.ring.a0) : len,
      axis: s.axis, lane: s.lane, crossHalf: s.crossHalf, startHalf: s.startHalf, roadHalf: s.roadHalf, cruise: s.cruise,
      ring: s.ring, rb: s.rb, mergeA: s.mergeA, exitA: s.exitA,
    };
  }
  const na = city.traffic.nodes[a];
  const nb = city.traffic.nodes[b];
  const len = Math.hypot(nb.x - na.x, nb.z - na.z) || 1;
  const dx = (nb.x - na.x) / len;
  const dz = (nb.z - na.z) / len;
  const axis: 'x' | 'z' = Math.abs(dx) > Math.abs(dz) ? 'x' : 'z';
  // Travelling along Z happens on a N-S road (roadsX), along X on an E-W road (roadsZ).
  const road = axis === 'z' ? city.roadsX[na.gx] : city.roadsZ[na.gz];
  const cross = axis === 'z' ? city.roadsZ[nb.gz] : city.roadsX[nb.gx];
  const start = axis === 'z' ? city.roadsZ[na.gz] : city.roadsX[na.gx];
  const r = right(Math.atan2(dx, dz));
  return {
    x0: na.x + r.x * road.lane,
    z0: na.z + r.z * road.lane,
    x1: nb.x + r.x * road.lane,
    z1: nb.z + r.z * road.lane,
    dx,
    dz,
    len,
    axis,
    lane: road.lane,
    crossHalf: cross.width / 2,
    startHalf: start.width / 2,
    roadHalf: road.width / 2,
    cruise: road.avenue ? 16 : 12,
    ring: null,
    rb: -1,
    mergeA: 0,
    exitA: NaN,
  };
}

/** Where a car is along an edge (m from its start) and how far it has to go (set by edgeProgress). */
const prog = { along: 0, toEnd: 0 };

/**
 * Progress along edge g. Straight edges: projected onto the lane line. Round a ring: by angle, and
 * when the car leaves the ring at the next node (`exit`, the edge after) the edge ends at the exit.
 */
function edgeProgress(g: LaneGeometry, x: number, z: number, exit: LaneGeometry | null): void {
  const ring = g.ring;
  if (!ring) {
    prog.along = (x - g.x0) * g.dx + (z - g.z0) * g.dz;
    prog.toEnd = g.len - prog.along;
    return;
  }
  prog.along = ring.r * wrapAngle(Math.atan2(x - ring.cx, z - ring.cz) - ring.a0);
  prog.toEnd = ringEnd(g, exit) - prog.along;
}

/** Length of a ring edge, up to the exit if the car leaves the ring at its end. */
function ringEnd(g: LaneGeometry, exit: LaneGeometry | null): number {
  const ring = g.ring!;
  if (exit && !Number.isNaN(exit.exitA)) {
    const e = wrapAngle(exit.exitA - ring.a0);
    if (e > 0 && e <= ring.a1 - ring.a0 + 1e-6) return ring.r * e;
  }
  return g.len;
}

/**
 * Something on the ring that an approaching car has to give way to: circulating towards where it
 * joins (from up to ~90 degrees round), or sat right where it would join.
 */
export function ringTrafficFor(v: VehicleState, rb: Roundabout, mergeA: number, ctx: AiContext): VehicleState | null {
  const vs = ctx.vehicles;
  const r0 = rb.island - 0.5;
  for (let i = 0; i < vs.length; i++) {
    const o = vs[i];
    if (o === v || !o.alive) continue;
    const dx = o.x - rb.x;
    const dz = o.z - rb.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < r0 * r0 || d2 > rb.outer * rb.outer) continue;
    const phi = Math.atan2(dx, dz);
    const rel = wrapAngle(mergeA - phi);
    if (rel < -0.35 || rel > 1.7) continue;
    // Moving round the ring (its direction of travel at phi is (cos phi, -sin phi)).
    const tang = o.vx * Math.cos(phi) - o.vz * Math.sin(phi);
    if (tang > 1) return o;
    if (rel < 0.6 && speed(o) < 1) return o;
  }
  return null;
}

/** Spawn pose for a car at fraction t along edge a->b. */
export function spawnPose(city: City, a: number, b: number, t: number): { x: number; z: number; heading: number } {
  const g = laneGeometry(city, a, b);
  return { x: g.x0 + (g.x1 - g.x0) * t, z: g.z0 + (g.z1 - g.z0) * t, heading: Math.atan2(g.dx, g.dz) };
}

/** Scratch for stepTraffic's obstacle scan (one module-level object: no closure per car per step). */
const scanState = {
  vx: 0, vz: 0, fx: 0, fz: 0, rx: 0, rz: 0, scan2: 0, halfLen: 0, decel: 5, target: 0,
  brakingFor: 'none' as TrafficBrain['brakingFor'], honkPlayer: false,
  /** The vehicle we're braking for (null: a person, or nothing) and the gap to it. */
  blocker: null as VehicleState | null, blockGap: Infinity,
  /** The person we're braking for (-2 none, -1 the player, else an index into ctx.peds), and the one being considered. */
  person: -2, considering: -2,
  /** An ordinary (traffic) driver, not police; the berth it leaves someone standing. */
  npc: false, berth: STANDING_BERTH,
  /** Our forward speed (m/s). */
  speed: 0,
};

/** How far ahead (s) a person walking towards our path is looked at (stepping off the kerb in front of us). */
export const STEP_IN_LOOK = 2.5;
/** ...and counted as in the way if they are in our path within this long (s) of when we would get there. */
export const STEP_IN_MARGIN = 0.7;

/** Something at (ox, oz) ahead in our path: slow so we can stop short of it. */
function consider(sc: typeof scanState, ox: number, oz: number, halfWidth: number, isPlayer: boolean, otherHalfLen: number, o: VehicleState | null): void {
  const rx = ox - sc.vx;
  const rz = oz - sc.vz;
  if (rx * rx + rz * rz > sc.scan2) return;
  const fd = rx * sc.fx + rz * sc.fz;
  const ld = rx * sc.rx + rz * sc.rz;
  if (fd <= 0 || Math.abs(ld) > halfWidth) return;
  const gap = fd - sc.halfLen - otherHalfLen - 2.2;
  const lim = Math.sqrt(2 * sc.decel * Math.max(0, gap));
  if (lim < sc.target) {
    sc.target = lim;
    sc.brakingFor = 'obstacle';
    sc.blocker = o;
    sc.blockGap = gap;
    sc.person = sc.considering;
    if (isPlayer && gap < 6) sc.honkPlayer = true;
  }
}

/**
 * A person at (px, pz): only counts once they're ahead of the front half of the car. An ordinary
 * driver stops a little further back from someone standing still in the road (`still`), leaving
 * room to steer round them later.
 */
function considerPerson(sc: typeof scanState, px: number, pz: number, halfWidth: number, isPlayer: boolean, who: number, still: boolean, pvx: number, pvz: number): void {
  const fd = (px - sc.vx) * sc.fx + (pz - sc.vz) * sc.fz;
  if (fd < sc.halfLen * 0.6) return;
  sc.considering = who;
  // Stepping in from the side: where they'll be by the time we get there (a walker heading into our
  // path is braked for before they're in front of the bonnet, not once they are).
  const ld = (px - sc.vx) * sc.rx + (pz - sc.vz) * sc.rz;
  const lv = pvx * sc.rx + pvz * sc.rz;
  if (Math.abs(ld) > halfWidth && ld * lv < 0 && Math.abs(lv) > 0.3) {
    // When we'd reach them, and when they're into and out of our path.
    const t = Math.min(STEP_IN_LOOK, Math.max(0, fd - sc.halfLen) / Math.max(sc.speed, 2));
    const tIn = (Math.abs(ld) - halfWidth) / Math.abs(lv);
    const tOut = (Math.abs(ld) + halfWidth) / Math.abs(lv);
    if (tIn <= t + STEP_IN_MARGIN && tOut >= t - STEP_IN_MARGIN) {
      px -= sc.rx * (ld - Math.sign(ld) * Math.min(Math.abs(ld), halfWidth * 0.5));
      pz -= sc.rz * (ld - Math.sign(ld) * Math.min(Math.abs(ld), halfWidth * 0.5));
    }
  }
  consider(sc, px, pz, halfWidth, isPlayer, still && sc.npc ? 0.4 + sc.berth : 0.4, null);
  sc.considering = -2;
}

export function stepTraffic(brain: TrafficBrain, v: VehicleState, ctx: AiContext, dt: number): VehicleInput {
  brain.panic = Math.max(0, brain.panic - dt);
  const honking = brain.honk > 0;
  brain.honk = Math.max(0, brain.honk - dt);
  brain.brakingFor = 'none';
  try {
    return driveTraffic(brain, v, ctx, dt);
  } finally {
    brain.honked = brain.honk > 0 && !honking;
  }
}

function driveTraffic(brain: TrafficBrain, v: VehicleState, ctx: AiContext, dt: number): VehicleInput {
  const { city } = ctx;

  let g = laneGeometry(city, brain.from, brain.to);
  // Arrived at the intersection: pick the next edge.
  if (brain.next < 0) brain.next = chooseNextNode(city.traffic, brain.from, brain.to, ctx.rng.next());
  // (Round a ring the edge after matters: leaving the ring there ends this one early.)
  let exitG = g.ring && city.ringOf[brain.next] < 0 ? laneGeometry(city, brain.to, brain.next) : null;
  edgeProgress(g, v.x, v.z, exitG);
  let along = prog.along;
  let toEnd = prog.toEnd;
  if (toEnd < g.crossHalf + 1) {
    const next = brain.next;
    brain.prev = brain.from;
    brain.from = brain.to;
    brain.to = next;
    brain.next = chooseNextNode(city.traffic, brain.from, brain.to, ctx.rng.next());
    g = exitG ?? laneGeometry(city, brain.from, brain.to);
    exitG = g.ring && city.ringOf[brain.next] < 0 ? laneGeometry(city, brain.to, brain.next) : null;
    edgeProgress(g, v.x, v.z, exitG);
    along = prog.along;
    toEnd = prog.toEnd;
  }
  // On or onto a roundabout: no grid turn arcs, overtaking or going round people on the ring.
  const ring = g.ring;
  const roundabout = ring !== null || g.rb >= 0 || city.ringOf[brain.to] >= 0;

  const vf = forwardSpeed(v);
  // (Or right off the street the edge is on: a bus that swung wide out of a left turn ended up
  // across the avenue beyond, inching back and forth against the kerb for over a minute.)
  const offStreet = Math.abs(-(v.x - g.x0) * g.dz + (v.z - g.z0) * g.dx) > g.roadHalf + LOST_OFF_STREET;
  if (!roundabout && Math.abs(vf) < 1.5 && (offStreet || Math.abs(wrapAngle(v.heading - Math.atan2(g.dx, g.dz))) > 1.3)) {
    brain.lost = (brain.lost ?? 0) + dt;
    if (brain.lost > LOST_AFTER) {
      brain.lost = 0;
      rehome(brain, v, city);
      if (brain.next < 0) brain.next = chooseNextNode(city.traffic, brain.from, brain.to, ctx.rng.next());
      g = laneGeometry(city, brain.from, brain.to);
      edgeProgress(g, v.x, v.z, null);
      along = prog.along;
      toEnd = prog.toEnd;
    }
  } else brain.lost = 0;
  // (A long wheelbase needs a point further ahead: aiming just past a bus's bumper makes it
  // over-steer, swing across the street and wedge itself against the parked cars.)
  const look = 6 + Math.max(0, v.spec.wheelBase - 3) + Math.max(0, vf) * 0.45;
  const t = clamp(along + look, 0, g.len);
  let tx = g.x0 + g.dx * t;
  let tz = g.z0 + g.dz * t;
  if (ring) {
    // Round the ring: a point `look` on round the circle; past the exit, on down the exit lane.
    const ahead = along + Math.min(look, 9);
    const end = toEnd + along;
    if (exitG && ahead > end) {
      tx = exitG.x0 + exitG.dx * (ahead - end);
      tz = exitG.z0 + exitG.dz * (ahead - end);
    } else {
      const a = ring.a0 + ahead / ring.r;
      tx = ring.cx + Math.sin(a) * ring.r;
      tz = ring.cz + Math.cos(a) * ring.r;
    }
  }
  // Through a turn: follow an arc from lane to lane, not the corner of the two lane lines (a long
  // car can't make that: it swung right across the street it turned into, and the rest cut the
  // corner into the lane of cars waiting at the line there).
  const rMin = (v.spec.wheelBase / Math.tan(Math.max(0.2, v.spec.steerMax))) * 1.05;
  turnAim.before = -1;
  if (roundabout || city.ringOf[brain.from] >= 0) {
    // (Lane lines are laid to meet the ring: no arcs.)
  } else if (toEnd < 40 && brain.next >= 0 && brain.next !== brain.from && aimThroughTurn(g, laneGeometry(city, brain.to, brain.next), v.x, v.z, look, rMin)) {
    tx = turnAim.x;
    tz = turnAim.z;
  } else if (along < g.roadHalf + 25 && (brain.prev ?? -1) >= 0 && brain.prev !== brain.to && aimThroughTurn(laneGeometry(city, brain.prev!, brain.from), g, v.x, v.z, look, rMin)) {
    tx = turnAim.x;
    tz = turnAim.z;
  }

  const panicking = brain.panic > 0;
  let target = g.cruise * (panicking ? 1.7 : 1);
  // Slow for the upcoming turn so the tyres can hold it.
  if (roundabout) {
    // Down to ring speed by the give-way line; indicate right (out) on the stretch before the exit.
    const rs = city.laneSpec(brain.to, brain.next)?.cruise ?? g.cruise;
    if (g.rb >= 0) target = Math.min(target, Math.sqrt(rs * rs + 2 * 3 * Math.max(0, toEnd - g.crossHalf - 2)));
    brain.turnSignal = ring && exitG ? 1 : 0;
  } else {
    const nb = city.traffic.nodes[brain.next];
    const nt = city.traffic.nodes[brain.to];
    const turn = Math.abs(wrapAngle(Math.atan2(nb.x - nt.x, nb.z - nt.z) - Math.atan2(g.dx, g.dz)));
    if (turn > 0.3) {
      const vc = cornerSpeed(turn, lateralLimit(v.spec) * (panicking ? 0.85 : 0.55));
      target = Math.min(target, Math.sqrt(vc * vc + 2 * 4 * Math.max(0, toEnd - g.crossHalf)));
    }
    // And slow enough for the arc actually being driven, all the way round it (a bus missed a turn
    // onto an avenue at 12 m/s, ending up across the side street beyond).
    if (turnAim.before >= 0) {
      const va = Math.sqrt(lateralLimit(v.spec) * (panicking ? 0.85 : 0.55) * turnAim.r);
      target = Math.min(target, Math.sqrt(va * va + 2 * 4 * turnAim.before));
    }
    // Indicate ~35 m before a turn (positive heading change = left); keep it on through the junction.
    if (turn > 0.3 && toEnd < 35) brain.turnSignal = wrapAngle(Math.atan2(nb.x - nt.x, nb.z - nt.z) - Math.atan2(g.dx, g.dz)) > 0 ? -1 : 1;
    else if (along > g.crossHalf + 4) brain.turnSignal = 0;
  }

  // Traffic lights.
  let boxBlocker: VehicleState | null = null;
  // The painted stop line (terrainMesh: behind the zebra; the boulevard's planPaint lines nearer), and how far
  // our front bumper is from it: traffic stops with its bumper at the line, not its middle (a lorry's bonnet
  // used to sit over the crossing, on the people walking it).
  const lineAt = g.crossHalf + (g.axis === 'd' || g.rb >= 0 ? STOP_LINE_NEAR : STOP_LINE);
  const stopLine = g.len - lineAt;
  if (!panicking) {
    const stopDist = toEnd - lineAt - v.spec.length / 2;
    // (A heavy that came to rest with its bumper a little over the line still waits there.)
    if ((stopDist > -0.5 || (stopDist > -2.5 && vf < 2)) && stopDist < 30) {
      const light = city.lightState(brain.to, g.axis, ctx.time);
      // Commit through amber if too close to stop comfortably.
      const canStop = stopDist > vf * vf / (2 * 9);
      if (light === 'red' || (light === 'amber' && canStop)) {
        const lim = Math.sqrt(2 * 5 * Math.max(0, stopDist - 0.5));
        if (lim < target) {
          target = lim;
          brain.brakingFor = 'light';
        }
      }
    }
    // A roundabout: give way to traffic already on the ring.
    if (g.rb >= 0 && stopDist > -0.5 && stopDist < 25 && ringTrafficFor(v, city.roundabouts[g.rb], g.mergeA, ctx)) {
      const lim = Math.sqrt(2 * 5 * Math.max(0, stopDist - 0.5));
      if (lim < target) {
        target = lim;
        brain.brakingFor = 'yield';
      }
    }
    // Don't block the box: wait at the line until there's room on the far side to get clear of it.
    const full = !roundabout && stopDist > -0.5 && stopDist < 25 ? exitBlocked(v, brain, g, ctx) : null;
    if (full) {
      const lim = Math.sqrt(2 * 5 * Math.max(0, stopDist - 0.5));
      if (lim < target) {
        target = lim;
        brain.brakingFor = 'box';
        boxBlocker = full;
      }
    }
  }

  // Obstacles ahead (other vehicles, the player, pedestrians).
  const f = forward(v.heading);
  const r = right(v.heading);
  const scan = 10 + Math.max(0, vf) * 0.9;
  const sc = scanState;
  sc.vx = v.x;
  sc.vz = v.z;
  sc.fx = f.x;
  sc.fz = f.z;
  sc.rx = r.x;
  sc.rz = r.z;
  sc.scan2 = scan * scan;
  sc.halfLen = v.spec.length * 0.5;
  sc.decel = panicking ? 8 : 5;
  sc.target = target;
  sc.brakingFor = brain.brakingFor;
  sc.honkPlayer = false;
  sc.blocker = null;
  sc.blockGap = Infinity;
  sc.person = -2;
  sc.considering = -2;
  // (A patrol car in traffic drives like everyone else: it goes round someone standing in the road too.)
  sc.npc = v.driver === 'npc' || v.driver === 'police';
  sc.berth = standingBerth(v.spec);
  sc.speed = Math.max(0, vf);
  const ot = brain.overtake ?? null;
  // Going round someone standing in the road: they're kept clear of by the pass itself (passPerson).
  const edging = brain.edge ?? null;
  const skip = edging ? edging.who : -2;
  brain.dodge = Math.max(0, (brain.dodge ?? 0) - dt);
  const dodging = brain.dodge > 0;
  const vs = ctx.vehicles;
  // Where we are across our lane (right of the lane line), and whether we're more or less in it and
  // pointing along it (just out of a turn, still a little crooked).
  const myLat = -(v.x - g.x0) * g.dz + (v.z - g.z0) * g.dx;
  const roughlyInLane = Math.abs(myLat) < 1.5 && Math.abs(wrapAngle(v.heading - Math.atan2(g.dx, g.dz))) < 0.5 && along > g.startHalf;
  for (let i = 0; i < vs.length; i++) {
    const o = vs[i];
    if (o === v || dist2(o.x, o.z, v.x, v.z) > scan * scan) continue;
    if (ot && o.id === ot.id) continue; // going round it
    // A parked car beside the lane: we're straightening up into the lane, not driving on along our
    // crooked nose into it. (Judged by the nose it stopped a van just out of a turn for good.)
    if (roughlyInLane && o.driver === 'none' && clearOfLane(o, g, myLat, v.spec.width / 2)) continue;
    // Keeping right of a car met head-on: judge it from the line we're edging out along.
    if (dodging && o.id === brain.dodgeId) consider(sc, o.x - r.x * DODGE_SHIFT, o.z - r.z * DODGE_SHIFT, 2.3, false, o.spec.length / 2, o);
    else consider(sc, o.x, o.z, 2.3, o.driver === 'player', o.spec.length / 2, o);
  }
  if (ring) {
    // Round the ring a car ahead is off to the side of a straight look: follow it by angle.
    const myA = Math.atan2(v.x - ring.cx, v.z - ring.cz);
    for (let i = 0; i < vs.length; i++) {
      const o = vs[i];
      if (o === v) continue;
      const ox = o.x - ring.cx;
      const oz = o.z - ring.cz;
      const d = Math.sqrt(ox * ox + oz * oz);
      if (Math.abs(d - ring.r) > 3.2) continue;
      const da = wrapAngle(Math.atan2(ox, oz) - myA);
      if (da <= 0 || da * ring.r > scan) continue;
      const gap = da * ring.r - sc.halfLen - o.spec.length / 2 - 2.2;
      const lim = Math.sqrt(2 * sc.decel * Math.max(0, gap));
      if (lim < sc.target) {
        sc.target = lim;
        sc.brakingFor = 'obstacle';
        sc.blocker = o;
        sc.blockGap = gap;
        sc.person = -2;
      }
    }
  }
  // (People: only in front of the bonnet. Someone pressed against the doors at a crossing isn't
  // in the way, and stopping for them pinned them there for good.)
  if (ctx.player.onFoot && ctx.player.alive && skip !== -1) considerPerson(sc, ctx.player.x, ctx.player.z, 1.8, true, -1, ctx.player.vx * ctx.player.vx + ctx.player.vz * ctx.player.vz < STANDING * STANDING, ctx.player.vx, ctx.player.vz);
  if (!panicking) {
    const ps = ctx.peds;
    for (let i = 0; i < ps.length; i++) if (ps[i].alive && ps[i].id !== skip) considerPerson(sc, ps[i].x, ps[i].z, 1.6, false, i, ps[i].vx * ps[i].vx + ps[i].vz * ps[i].vz < STANDING * STANDING, ps[i].vx, ps[i].vz);
  }
  target = sc.target;
  brain.brakingFor = sc.brakingFor;
  if (sc.honkPlayer && brain.honk === 0) brain.honk = 1.5;
  const blocker = sc.blocker;
  const blockGap = sc.blockGap;
  sc.blocker = null; // (don't hold on to a car between calls)

  // Stuck behind something that isn't going anywhere (not a queue at the lights): after a while,
  // a honk, then round it through the next lane over once it's clear, and back into the lane.
  const passOffset = Math.min(2 * g.lane, 3.3);
  const block = blocker as VehicleState | null;
  brain.blockerId = brain.brakingFor === 'box' ? boxBlocker?.id : block?.id;
  // A standoff (two cars stopped nose to nose, or across each other in the junction, each
  // braking for the other) never sorts itself out: one gives way by the fixed rule in givesWay
  // and backs off, then holds still while the other goes. If it can't (a car right behind it),
  // the other one backs off instead after a while.
  brain.giveWay = Math.max(0, (brain.giveWay ?? 0) - dt);
  if (!ot && !panicking && brain.reverse <= 0 && block && inStandoff(v, block)) {
    brain.standoff = (brain.standoff ?? 0) + dt;
    const turn = givesWay(v, block) ? STANDOFF_AFTER : STANDOFF_AFTER * 3;
    // Face to face (both on the same line, e.g. after cutting a turn): the one with priority
    // keeps right and edges past while the other backs off, so they pass instead of meeting again.
    if (turn === STANDOFF_AFTER * 3 && brain.standoff > STANDOFF_AFTER && Math.abs(wrapAngle(block.heading - v.heading)) > 2.2) {
      brain.dodge = DODGE_TIME;
      brain.dodgeId = block.id;
    }
    if (brain.standoff > turn && roomBehind(v, ctx)) {
      brain.standoff = 0;
      // (A heavy truck or bus takes longer to get going backwards.)
      const back = GIVE_WAY_REVERSE * (v.spec.mass > 4000 ? 2.2 : 1);
      brain.reverse = back;
      brain.giveWay = back + GIVE_WAY_HOLD;
    }
  } else if (brain.reverse <= 0) brain.standoff = 0;
  // Pulled up alongside a car that's stopped for someone standing in the road: we're sitting in the
  // line it needs to go round them, and it's what we're waiting for. Back off and let it out.
  if (!ot && !panicking && block && brain.reverse <= 0 && Math.abs(vf) < 0.5 && speed(block) < 0.5 && (block.driver === 'npc' || block.driver === 'police') && beside(v, block) && waitingForPerson(block, ctx)) {
    brain.besideT = (brain.besideT ?? 0) + dt;
    if (brain.besideT > BESIDE_AFTER && roomBehind(v, ctx)) {
      brain.besideT = 0;
      brain.reverse = GIVE_WAY_REVERSE * (v.spec.mass > 4000 ? 2.2 : 1);
      brain.giveWay = brain.reverse + GIVE_WAY_HOLD * 2;
    }
  } else if (brain.reverse <= 0) brain.besideT = 0;
  if ((brain.giveWay ?? 0) > 0 && brain.reverse <= 0) {
    target = 0;
    brain.brakingFor = 'obstacle';
  }
  // Wedged at an angle against a car (half pulled out, or swung wide): after a while, back off
  // and come at the lane again straight rather than sit there nose to its side for good.
  if (!ot && !panicking && block && brain.reverse <= 0 && Math.abs(vf) < 0.5 && (brain.giveWay ?? 0) <= 0) {
    brain.wedged = (brain.wedged ?? 0) + dt;
    if (brain.wedged > WEDGED_AFTER && offLane(v, g) && roomBehind(v, ctx)) {
      brain.wedged = 0;
      brain.reverse = 2.8 * (v.spec.mass > 4000 ? 1.5 : 1);
    }
  } else if (brain.reverse <= 0) brain.wedged = 0;
  // A car sat at the stop line on a red is waiting for the lights, not abandoned.
  const redAhead = city.lightState(brain.to, g.axis, ctx.time) !== 'green';
  const atLights = (o: VehicleState) => redAhead && stopLine - ((o.x - g.x0) * g.dx + (o.z - g.z0) * g.dz) < 14;
  // (Only the player's car can be waiting at the lights: empty cars and wrecks are never "at the lights".)
  // A standoff neither side can back out of (cars right behind both) is a stationary obstacle too: go round.
  const stuckFast = (brain.standoff ?? 0) > STANDOFF_AFTER * 6;
  // So is a car we're stuck alongside that's waiting to go round someone, if we can't back off for it.
  const besideStuck = (brain.besideT ?? 0) > BESIDE_AFTER;
  if (!ot && !panicking && !ring && block && (stationaryObstacle(block) || stuckFast || besideStuck) && !(block.driver === 'player' && atLights(block)) && !(brain.fuming && block.driver === 'player') && Math.abs(vf) < 1 && blockGap < 6) {
    brain.blockedT = (brain.blockedT ?? 0) + dt;
    if (brain.blockedT > OVERTAKE_AFTER) {
      if (brain.blockedT - dt <= OVERTAKE_AFTER && brain.honk === 0) brain.honk = 0.6;
      // Left just short of the junction, there's no room to get back in before it: after a while
      // longer, go round it anyway and on through the junction (the lane over is still checked).
      const squeeze = brain.blockedT > OVERTAKE_AFTER + REALIGN_AFTER;
      const clear = passClear(v, block, g, passOffset, toEnd, ctx, squeeze);
      brain.passFail = passFail;
      if (clear) {
        brain.overtake = { id: block.id, phase: blockGap < 4.5 ? 'back' : 'pass', t: 0 };
        brain.blockedT = 0;
      } else if (brain.blockedT > OVERTAKE_AFTER + REALIGN_AFTER && offLane(v, g) && roomBehind(v, ctx)) {
        // Nosed into it out of line (swung wide on a turn, into the kerb): back off, steering
        // the other way, and come at the lane again rather than sit there for good.
        brain.reverse = 2.8;
        brain.blockedT = OVERTAKE_AFTER;
      }
    }
  } else if (!ot) brain.blockedT = 0;
  // Someone standing still in the lane (not crossing): a honk, then round them at walking pace.
  const person = sc.person;
  sc.person = -2;
  if (!edging && !ot && !panicking && !ring && sc.npc && person > -2 && !block && brain.reverse <= 0 && (brain.giveWay ?? 0) <= 0 && Math.abs(vf) < 1 && blockGap < 6) {
    const who = person === -1 ? -1 : ctx.peds[person].id;
    const px = person === -1 ? ctx.player.x : ctx.peds[person].x;
    const pz = person === -1 ? ctx.player.z : ctx.peds[person].z;
    const pvx = person === -1 ? ctx.player.vx : ctx.peds[person].vx;
    const pvz = person === -1 ? ctx.player.vz : ctx.peds[person].vz;
    // Not getting anywhere counts as standing too: someone pinned between us and a parked car
    // still "walks" into it (a van waited 2 minutes for two people who couldn't get out of its way).
    if ((px - (brain.personX ?? 0)) ** 2 + (pz - (brain.personZ ?? 0)) ** 2 < PINNED_R * PINNED_R) brain.personStill = (brain.personStill ?? 0) + dt;
    else {
      brain.personX = px;
      brain.personZ = pz;
      brain.personStill = 0;
    }
    if (pvx * pvx + pvz * pvz < STANDING * STANDING || brain.personStill > PERSON_PASS_AFTER) {
      const before = brain.personT ?? 0;
      brain.personT = before + dt;
      if (before < PERSON_HONK_AFTER && brain.personT >= PERSON_HONK_AFTER && brain.honk === 0) brain.honk = 0.8;
      // Standing just short of the stop line on a red: wait for the green, or we'd end up queued in
      // the oncoming lane beside them.
      const offLine = Math.abs(wrapAngle(v.heading - Math.atan2(g.dx, g.dz))) > 1.6;
      const nearLine = !offLine && stopLine - ((px - g.x0) * g.dx + (pz - g.z0) * g.dz) < v.spec.length + 6;
      // (Or with the lights about to change: caught half way round on the red, a car sits astride
      // the centre line at the junction mouth and knots up everyone turning in.)
      if (brain.personT > PERSON_PASS_AFTER && nearLine && (redAhead || city.lightState(brain.to, g.axis, ctx.time + PASS_GREEN_LEFT) !== 'green')) brain.personT = PERSON_PASS_AFTER;
      else if (brain.personT > PERSON_PASS_AFTER) {
        passFail = PASS_NO_ROOM;
        brain.edge = planPersonPass(v, g, offLine, who, px, pz, ctx);
        brain.passFail = brain.edge ? 0 : passFail;
        // No way round just now: look again in a moment.
        brain.personT = brain.edge ? 0 : PERSON_PASS_AFTER - 0.75;
        // Someone pinned against the bonnet (between us and a parked car, say) with no way round them:
        // back off a little to let them out, rather than both wait there for good.
        if (!brain.edge && (brain.personStill ?? 0) > PINNED_BACK_OFF && (px - v.x) ** 2 + (pz - v.z) ** 2 < (v.spec.length / 2 + 2.2) ** 2 && roomBehind(v, ctx, 4)) {
          brain.reverse = 1.2 * (v.spec.mass > 4000 ? 1.6 : 1);
          brain.personStill = 0;
        }
      }
    } else brain.personT = 0;
  } else if (!edging) brain.personT = 0;
  if (brain.edge) {
    const inp = passPerson(brain, brain.edge, v, target, ctx, dt, panicking);
    if (inp) return inp;
  }
  const pass = brain.overtake ?? null;
  if (pass) {
    pass.t += dt;
    const o = ctx.vehicles.find((q) => q.id === pass.id);
    const lr = right(Math.atan2(g.dx, g.dz));
    if (!o || pass.t > 14 || speed(o) > 2 || panicking) brain.overtake = null;
    else {
      const oAlong = (o.x - g.x0) * g.dx + (o.z - g.z0) * g.dz;
      const myAlong = (v.x - g.x0) * g.dx + (v.z - g.z0) * g.dz;
      if (pass.phase === 'back') {
        // Back up a little for room to pull out.
        const room = oAlong - myAlong - o.spec.length / 2 - v.spec.length / 2;
        if (room > 5.5 || pass.t > 2.5) pass.phase = 'pass';
        else return { throttle: -0.8, steer: 0, handbrake: false, boost: false };
      }
      if (myAlong > oAlong + o.spec.length / 2 + v.spec.length / 2 + 3) brain.overtake = null; // past it: back into the lane
      else {
        const aim = Math.max(myAlong, 0) + 7;
        const px0 = g.x0 + g.dx * aim - lr.x * passOffset;
        const pz0 = g.z0 + g.dz * aim - lr.z * passOffset;
        brain.turnSignal = -1; // pulling out round it
        const inp = steerTowards(v, px0, pz0, Math.min(target, 7));
        return inp;
      }
    }
  }

  // Pull over towards the curb and slow right down when a siren comes up behind
  // (only a little: the kerbs are lined with parked cars).
  let px = tx;
  let pz = tz;
  if (dodging) {
    px += r.x * DODGE_SHIFT;
    pz += r.z * DODGE_SHIFT;
    target = Math.min(target, 3);
  }
  brain.yielding = false;
  if (!panicking) {
    for (let i = 0; i < ctx.vehicles.length; i++) {
      const o = ctx.vehicles[i];
      if (!o.siren || o === v) continue;
      const rx = o.x - v.x;
      const rz = o.z - v.z;
      const fd = rx * f.x + rz * f.z;
      if (fd < 0 && fd > -40 && Math.abs(rx * r.x + rz * r.z) < 7) {
        brain.yielding = true;
        break;
      }
    }
    if (brain.yielding) {
      const lr = right(Math.atan2(g.dx, g.dz));
      px += lr.x * 0.5;
      pz += lr.z * 0.5;
      target = Math.min(target, 3);
    }
  }
  // A fire (or a fresh blast site) in or by the lane ahead: swing wide of it, slowly, if the way is
  // clear; else stop well short of it.
  const hz = ctx.hazards;
  if (hz && hz.length && !ring) {
    hazardAhead(v, g, hz, ctx);
    if (hazardScan.stop < target) {
      target = hazardScan.stop;
      brain.brakingFor = 'obstacle';
    }
    if (hazardScan.shift !== 0) {
      const lr = right(Math.atan2(g.dx, g.dz));
      px -= lr.x * hazardScan.shift;
      pz -= lr.z * hazardScan.shift;
      target = Math.min(target, HAZARD_PASS_SPEED);
      if (hazardScan.shift > 0) brain.turnSignal = -1;
    }
  }
  let input = steerTowards(v, px, pz, target);
  // Hold position cleanly when stopped (no brake/reverse oscillation).
  if (target < 0.5 && Math.abs(vf) < 1.5) input = { ...input, throttle: 0, handbrake: true };

  // Unstick: if we want to move but cannot, back up for a moment.
  if (brain.reverse > 0) {
    brain.reverse -= dt;
    return { throttle: -0.8, steer: -input.steer, handbrake: false, boost: false };
  }
  if (target > 3 && Math.abs(vf) < 0.6 && brain.brakingFor === 'none' && !brain.yielding) brain.stuck += dt;
  else brain.stuck = Math.max(0, brain.stuck - dt);
  // Each unstick in the same spot backs off further (a heavy bus barely moves in 1.4 s).
  if (Math.abs(vf) > 3) brain.unsticks = 0;
  if (brain.stuck > 2.5) {
    brain.stuck = 0;
    brain.unsticks = (brain.unsticks ?? 0) + 1;
    brain.reverse = 1.4 * (v.spec.mass > 4000 ? 2.2 : 1) * Math.min(3, 1 + 0.5 * (brain.unsticks - 1));
  }
  return input;
}

/** Waiting this long (s) on someone pinned at the bonnet with no way round: back off to let them out. */
export const PINNED_BACK_OFF = 6;

/** Speed (m/s) going round a fire. */
export const HAZARD_PASS_SPEED = 5;
/** How far ahead (m) fires are looked for. */
export const HAZARD_LOOK = 35;
/** Scratch for hazardAhead: how far to move over (m, + = left, towards the centre line) and the speed cap. */
const hazardScan = { shift: 0, stop: Infinity };

/**
 * The nearest hazard ahead in or near our path. Moves the aim over (left into the other lane, or a
 * little right towards the kerb) far enough for our side to clear it by its radius, as long as
 * nothing is coming the other way down that side; otherwise a stop short of it.
 */
function hazardAhead(v: VehicleState, g: LaneGeometry, hz: readonly Hazard[], ctx: AiContext): void {
  hazardScan.shift = 0;
  hazardScan.stop = Infinity;
  const hx = g.dx;
  const hzz = g.dz;
  // Lane frame: along the edge, and across it (right of the lane line positive).
  const myAlong = (v.x - g.x0) * hx + (v.z - g.z0) * hzz;
  const hw = v.spec.width / 2;
  const hl = v.spec.length / 2;
  let best = -1;
  let bestAlong = Infinity;
  for (let i = 0; i < hz.length; i++) {
    const h = hz[i];
    const along = (h.x - g.x0) * hx + (h.z - g.z0) * hzz - myAlong;
    if (along < -h.r - hl || along > HAZARD_LOOK) continue;
    const lat = -(h.x - g.x0) * hzz + (h.z - g.z0) * hx;
    if (Math.abs(lat) > g.lane + h.r + hw + 2) continue;
    if (along < bestAlong) {
      bestAlong = along;
      best = i;
    }
  }
  if (best < 0) return;
  const h = hz[best];
  const lat = -(h.x - g.x0) * hzz + (h.z - g.z0) * hx;
  const clear = h.r + hw + 0.4;
  // Where our centre must be across the lane line to pass on its left, or on its right.
  const leftAt = lat - clear;
  const rightAt = lat + clear;
  const kerb = g.roadHalf - g.lane - hw - 0.3; // furthest right of the lane line we can be
  const far = -Math.min(2 * g.lane, 6) - 0.5; // furthest left (over the centre line)
  let want = NaN;
  if (Math.abs(lat) >= clear) want = 0; // our lane line is clear of it already
  else if (rightAt <= kerb) want = rightAt;
  else if (leftAt >= far) want = leftAt;
  if (want === 0) return;
  if (want === want && want < 0 && oncomingOn(v, g, want, hw, ctx)) want = NaN;
  if (want !== want) {
    // No way round just now: stop short of it.
    const gap = bestAlong - h.r - hl - 1.5;
    hazardScan.stop = Math.sqrt(2 * 5 * Math.max(0, gap));
    return;
  }
  hazardScan.shift = -want;
}

/** Something coming the other way (or stopped) near the line `lat` (m right of our lane line) in the next 40 m. */
function oncomingOn(v: VehicleState, g: LaneGeometry, lat: number, hw: number, ctx: AiContext): boolean {
  const vs = ctx.vehicles;
  const myAlong = (v.x - g.x0) * g.dx + (v.z - g.z0) * g.dz;
  for (let i = 0; i < vs.length; i++) {
    const o = vs[i];
    if (o === v) continue;
    const along = (o.x - g.x0) * g.dx + (o.z - g.z0) * g.dz - myAlong;
    if (along < -2 || along > 40) continue;
    const olat = -(o.x - g.x0) * g.dz + (o.z - g.z0) * g.dx;
    if (Math.abs(olat - lat) > hw + o.spec.width / 2 + 0.6) continue;
    const closing = -(o.vx * g.dx + o.vz * g.dz);
    // Moving towards us, or standing in that line before the fire.
    if (closing > 1 || speed(o) < 1) return true;
  }
  return false;
}

/**
 * A parked vehicle well to one side of the strip between where we are across the lane (`myLat`,
 * right of the lane line) and the lane line itself, with room for our half width `hw`.
 */
function clearOfLane(o: VehicleState, g: LaneGeometry, myLat: number, hw: number): boolean {
  const lat = -(o.x - g.x0) * g.dz + (o.z - g.z0) * g.dx;
  // Its half extent across the lane (it may be parked at an angle).
  const rel = o.heading - Math.atan2(g.dx, g.dz);
  const half = Math.abs(Math.sin(rel)) * o.spec.length / 2 + Math.abs(Math.cos(rel)) * o.spec.width / 2;
  const lo = Math.min(myLat, 0);
  const hi = Math.max(myLat, 0);
  const gap = lat > hi ? lat - hi : lat < lo ? lo - lat : -1;
  // (Right at the edge counts: a bus in the middle of its lane clears a van parked at the kerb of
  // a side street by inches, and judging that as in the way held one there for good.)
  return gap >= half + hw;
}

/** Radius (m) of an ordinary car's line through a turn (longer vehicles: their own turning circle). */
const TURN_RADIUS = 6;

/** Where aimThroughTurn says to steer for. */
const turnAim = {
  x: 0, z: 0,
  /** The arc's radius, and how far ahead its start is (m, 0 on it, -1 past its end). */
  r: 0, before: -1,
};

/**
 * Pure pursuit through a turn from lane g1 into lane g2: the path is g1's lane line, a circular arc,
 * then g2's. The arc is tight (TURN_RADIUS) where the junction box has room, never tighter than the
 * car can turn (`rMin`): a bus starts its turn a little before the box.
 * Sets turnAim to the point `look` metres on from the car along that path. False: not a turn
 * (straight on, or a U-turn), nothing set.
 */
function aimThroughTurn(g1: LaneGeometry, g2: LaneGeometry, x: number, z: number, look: number, rMin: number): boolean {
  const h1 = Math.atan2(g1.dx, g1.dz);
  const th = wrapAngle(Math.atan2(g2.dx, g2.dz) - h1);
  const a = Math.abs(th);
  if (a < 0.3 || a > 2.4) return false;
  // Where the lane lines cross (s along g1, u along g2).
  const cr = g1.dx * g2.dz - g1.dz * g2.dx;
  const wx = g2.x0 - g1.x0;
  const wz = g2.z0 - g1.z0;
  const sP = (wx * g2.dz - wz * g2.dx) / cr;
  const px = g1.x0 + g1.dx * sP;
  const pz = g1.z0 + g1.dz * sP;
  const uP = (px - g2.x0) * g2.dx + (pz - g2.z0) * g2.dz;
  // The box: entered on g1 a cross-road half-width before the junction, left on g2 past g1's road.
  // A tight line (TURN_RADIUS) where the box allows: a wide sweep through the middle of the box put
  // two cars turning left from opposite sides nose to nose in the centre.
  const tanH = Math.tan(a / 2);
  const room = Math.max(0.5, Math.min(sP - (g1.len - g1.crossHalf), g1.roadHalf - uP));
  const r = Math.max(Math.min(room / tanH, TURN_RADIUS), rMin);
  const tl = r * tanH;
  const s1 = sP - tl;
  const sg = th > 0 ? 1 : -1;
  // Centre: to the inside of the turn (left of heading h is (cos h, -sin h); right is minus that).
  const nx = sg * Math.cos(h1);
  const nz = -sg * Math.sin(h1);
  const cx = g1.x0 + g1.dx * s1 + nx * r;
  const cz = g1.z0 + g1.dz * s1 + nz * r;
  // How far along the path the car is.
  const sCar = (x - g1.x0) * g1.dx + (z - g1.z0) * g1.dz;
  let pos: number;
  if (sCar < s1) pos = sCar - s1;
  else {
    // Heading on the arc whose inside normal points from the car to the centre.
    const ex = cx - x;
    const ez = cz - z;
    const hh = sg > 0 ? Math.atan2(-ez, ex) : Math.atan2(ez, -ex);
    const phi = sg * wrapAngle(hh - h1);
    if (phi < 0) pos = 0;
    else if (phi <= a) pos = r * phi;
    else pos = r * a + (x - g2.x0) * g2.dx + (z - g2.z0) * g2.dz - (uP + tl);
  }
  // (A shorter look round the arc: one far ahead on it starts the turn early and cuts inside.)
  turnAim.r = r;
  turnAim.before = pos < 0 ? -pos : pos <= r * a ? 0 : -1;
  const tp = pos + Math.min(look, Math.max(4, r * 0.5));
  if (tp < 0) {
    turnAim.x = g1.x0 + g1.dx * (s1 + tp);
    turnAim.z = g1.z0 + g1.dz * (s1 + tp);
  } else if (tp <= r * a) {
    const hh = h1 + (sg * tp) / r;
    turnAim.x = cx - sg * Math.cos(hh) * r;
    turnAim.z = cz + sg * Math.sin(hh) * r;
  } else {
    const u = uP + tl + tp - r * a;
    turnAim.x = g2.x0 + g2.dx * u;
    turnAim.z = g2.z0 + g2.dz * u;
  }
  return true;
}

/**
 * Take the street the car is really in, the way it is facing (rare: see LOST_AFTER). Leaves the brain
 * as it is if that way is one-way against it or a roundabout's.
 */
function rehome(brain: TrafficBrain, v: VehicleState, city: City): void {
  const e = nearestEdge(city, v.x, v.z, v.heading);
  if (e.dist === Infinity) return;
  const na = city.traffic.nodes[e.a];
  const nb = city.traffic.nodes[e.b];
  const fwd = (nb.x - na.x) * Math.sin(v.heading) + (nb.z - na.z) * Math.cos(v.heading) >= 0;
  const from = fwd ? e.a : e.b;
  const to = fwd ? e.b : e.a;
  if (!city.traffic.hasEdge(from, to) || city.ringOf[from] >= 0 || city.ringOf[to] >= 0) return;
  if (from === brain.from && to === brain.to) return;
  brain.prev = -1;
  brain.from = from;
  brain.to = to;
  brain.next = -1;
  brain.reverse = 0;
  brain.stuck = 0;
  brain.unsticks = 0;
}

/** Out of line with the lane: well off to one side of it, or pointing across it. */
function offLane(v: VehicleState, g: LaneGeometry): boolean {
  const lat = -(v.x - g.x0) * g.dz + (v.z - g.z0) * g.dx; // along right() of the lane heading
  return Math.abs(lat) > 1.5 || Math.abs(wrapAngle(v.heading - Math.atan2(g.dx, g.dz))) > 0.25;
}

/** Room to back up: nothing right behind (another car, or the player on foot) within `margin` m. */
function roomBehind(v: VehicleState, ctx: AiContext, margin = 2.5): boolean {
  const vs = ctx.vehicles;
  for (let i = 0; i < vs.length; i++) if (vs[i] !== v && behind(v, vs[i].x, vs[i].z, vs[i].spec.length / 2, margin)) return false;
  if (ctx.player.onFoot && ctx.player.alive && behind(v, ctx.player.x, ctx.player.z, 0.4, margin)) return false;
  const ps = ctx.peds;
  for (let i = 0; i < ps.length; i++) if (ps[i].alive && behind(v, ps[i].x, ps[i].z, 0.4, margin)) return false;
  return true;
}

/** Is (x, z) (something `halfLen` long) right behind v, in the way of backing up? */
function behind(v: VehicleState, x: number, z: number, halfLen: number, margin = 2.5): boolean {
  const s = Math.sin(v.heading);
  const c = Math.cos(v.heading);
  const rx = x - v.x;
  const rz = z - v.z;
  const fd = rx * s + rz * c;
  return fd < 0 && fd > -(v.spec.length / 2 + halfLen + margin) && Math.abs(-rx * c + rz * s) < 2;
}

/**
 * Would we get stuck in the junction? A driven car stopped (or crawling) just past it, in the lane
 * we're about to take, with no room for us to get all the way clear of the box behind it.
 * Empty or wrecked cars don't count: those we go round once over the junction.
 */
export function exitBlocked(v: VehicleState, brain: TrafficBrain, g: LaneGeometry, ctx: AiContext): VehicleState | null {
  if (brain.next < 0) return null;
  // The exit lane (as laneGeometry(to, next) has it, without building one every step).
  const nodes = ctx.city.traffic.nodes;
  const na = nodes[brain.to];
  const nb = nodes[brain.next];
  const len = Math.hypot(nb.x - na.x, nb.z - na.z) || 1;
  const dx = (nb.x - na.x) / len;
  const dz = (nb.z - na.z) / len;
  const spec = ctx.city.laneSpec(brain.to, brain.next);
  const exitAxis = spec ? spec.axis : Math.abs(dx) > Math.abs(dz) ? 'x' : 'z';
  const lane = spec ? spec.lane : (exitAxis === 'z' ? ctx.city.roadsX[na.gx] : ctx.city.roadsZ[na.gz]).lane;
  // right() of the exit heading atan2(dx, dz) is (-dz, dx).
  const x0 = na.x - dz * lane;
  const z0 = na.z + dx * lane;
  // How far the box reaches along the exit: half the width of the road we cross on the way out.
  const box = exitAxis === g.axis ? g.crossHalf : g.roadHalf;
  const need = box + v.spec.length + 2;
  const vs = ctx.vehicles;
  for (let i = 0; i < vs.length; i++) {
    const o = vs[i];
    if (o === v || !o.alive || o.driver === 'none' || speed(o) > 2) continue;
    // Waiting for us (we're in its way): holding back for it would deadlock; the standoff rule sorts it.
    if (inPathOf(o, v.x, v.z, 20)) continue;
    const ox = o.x - x0;
    const oz = o.z - z0;
    const along = ox * dx + oz * dz;
    const half = o.spec.length / 2;
    if (along + half < 0 || along - half > need) continue;
    // (A car stopped for someone standing in the road will go round them, and may need us out of the
    // lane it pulls out into to do it: not a queue to hold back for.)
    if (Math.abs(-ox * dz + oz * dx) < 2.4 && !((o.driver === 'npc' || o.driver === 'police') && waitingForPerson(o, ctx))) return o;
  }
  return null;
}

/** Is someone standing still in the road just ahead of `o` (what an ordinary car would stop for, then go round)? */
/** After this long (s) stopped alongside a car waiting to go round someone, back off (see besideT). */
export const BESIDE_AFTER = 2.5;

/** Are we off to the side of `o` (not queued straight behind it), our nose past its tail? */
function beside(v: VehicleState, o: VehicleState): boolean {
  const s = Math.sin(o.heading);
  const c = Math.cos(o.heading);
  const rx = v.x - o.x;
  const rz = v.z - o.z;
  const along = rx * s + rz * c;
  const lat = -rx * c + rz * s;
  return Math.abs(lat) > 1.2 && along + v.spec.length / 2 > -o.spec.length / 2;
}

function waitingForPerson(o: VehicleState, ctx: AiContext): boolean {
  const reach = o.spec.length / 2 + 0.4 + standingBerth(o.spec) + 4;
  const pl = ctx.player;
  if (pl.onFoot && pl.alive && pl.vx * pl.vx + pl.vz * pl.vz < STANDING * STANDING && inPathOf(o, pl.x, pl.z, reach, 1.8)) return true;
  const ps = ctx.peds;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (p.alive && p.vx * p.vx + p.vz * p.vz < STANDING * STANDING && inPathOf(o, p.x, p.z, reach, 1.6)) return true;
  }
  return false;
}

/**
 * Is it safe to pull out round `block`? Room before the junction to get back in, and nothing in
 * the lane they'd use (parked, or coming the other way) for a safe distance.
 */
/** Debug: why the last passClear said no (a vehicle id, PASS_NO_ROOM or PASS_PERSON; 0 = it didn't). */
let passFail = 0;
const PASS_NO_ROOM = -1;
const PASS_PERSON = -2;

function passClear(v: VehicleState, block: VehicleState, g: LaneGeometry, offset: number, toEnd: number, ctx: AiContext, squeeze = false): boolean {
  passFail = PASS_NO_ROOM;
  const lr = right(Math.atan2(g.dx, g.dz));
  const myAlong = (v.x - g.x0) * g.dx + (v.z - g.z0) * g.dz;
  const bAlong = (block.x - g.x0) * g.dx + (block.z - g.z0) * g.dz;
  if (!squeeze && toEnd - g.crossHalf - (bAlong - myAlong) - block.spec.length / 2 < v.spec.length + 6) return false;
  for (const o of ctx.vehicles) {
    if (o === v || o === block) continue;
    const ox = o.x - g.x0;
    const oz = o.z - g.z0;
    const along = ox * g.dx + oz * g.dz - myAlong;
    // Lateral position relative to the passing line (our lane shifted `offset` towards the centre).
    const lat = ox * lr.x + oz * lr.z + offset;
    // Anything moving near that line (oncoming traffic) keeps a wide berth; a car stopped in the
    // other lane (queued at the lights over there) only counts if it actually overlaps the line,
    // or a queue across the road would pin us behind an abandoned car for ever.
    const moving = o.vx * o.vx + o.vz * o.vz > 1;
    if (Math.abs(lat) > (moving ? 3.2 : (v.spec.width + o.spec.width) / 2 + 0.5)) continue;
    passFail = o.id;
    // (Something stopped behind us doesn't matter: we're pulling out forwards. Nor does one well
    // past the obstacle: we're back in our lane before we get there.)
    if (along > (moving ? -8 : -2) && along < (moving ? OVERTAKE_CLEAR : bAlong - myAlong + block.spec.length / 2 + v.spec.length + 4)) return false;
    // Coming the other way fast enough to arrive while we're out there.
    const closing = -(o.vx * g.dx + o.vz * g.dz);
    if (along >= OVERTAKE_CLEAR && closing > 2 && along < OVERTAKE_CLEAR + closing * 6) return false;
  }
  passFail = PASS_PERSON;
  // Nobody walking in that lane either (you included).
  const pl = ctx.player;
  if (pl.onFoot && pl.alive) {
    const along = (pl.x - g.x0) * g.dx + (pl.z - g.z0) * g.dz - myAlong;
    const lat = (pl.x - g.x0) * lr.x + (pl.z - g.z0) * lr.z + offset;
    if (Math.abs(lat) < 2.5 && along > -2 && along < 25) return false;
  }
  for (const p of ctx.peds) {
    if (!p.alive) continue;
    const along = (p.x - g.x0) * g.dx + (p.z - g.z0) * g.dz - myAlong;
    const lat = (p.x - g.x0) * lr.x + (p.z - g.z0) * lr.z + offset;
    if (Math.abs(lat) < 2.5 && along > -2 && along < 25) return false;
  }
  passFail = 0;
  return true;
}

/** Where someone being gone round is now (null: gone, or dead), and how fast they're moving (squared). */
const personPos = { x: 0, z: 0, v2: 0 };
function findPerson(who: number, ctx: AiContext): typeof personPos | null {
  if (who === -1) {
    if (!ctx.player.onFoot || !ctx.player.alive) return null;
    personPos.x = ctx.player.x;
    personPos.z = ctx.player.z;
    personPos.v2 = ctx.player.vx * ctx.player.vx + ctx.player.vz * ctx.player.vz;
    return personPos;
  }
  const ps = ctx.peds;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (p.id !== who) continue;
    if (!p.alive) return null;
    personPos.x = p.x;
    personPos.z = p.z;
    personPos.v2 = p.vx * p.vx + p.vz * p.vz;
    return personPos;
  }
  return null;
}

/**
 * Plan a way round someone standing in the road at (px, pz): a line parallel to our lane (or our
 * heading, if we're pointing back across it) that keeps the car's side PERSON_GAP from their body:
 * the lane itself if they're not in it (a car swinging round a corner can point straight at someone
 * standing in the next lane), else whichever side fits on the road and is clear (the nearer line
 * first). Null if none is.
 */
function planPersonPass(v: VehicleState, g: LaneGeometry, off: boolean, who: number, px: number, pz: number, ctx: AiContext): PersonPass | null {
  const dx = off ? Math.sin(v.heading) : g.dx;
  const dz = off ? Math.cos(v.heading) : g.dz;
  const ox = off ? v.x : g.x0;
  const oz = off ? v.z : g.z0;
  // right() of heading atan2(dx, dz) is (-dz, dx).
  const pl = -(px - ox) * dz + (pz - oz) * dx;
  const hw = v.spec.width / 2;
  const need = hw + PERSON_BODY + PERSON_GAP + 0.15;
  // The kerbs either side, from the lane line (out of line with the lane: a lane's width either side).
  const kerbR = off ? 3.5 : g.roadHalf - g.lane;
  const kerbL = off ? -3.5 : -(g.roadHalf + g.lane);
  const left = pl - need;
  const right = pl + need;
  const first = Math.abs(left) <= Math.abs(right) ? left : right;
  const second = first === left ? right : left;
  for (let k = Math.abs(pl) >= need ? 0 : 1; k < 3; k++) {
    const shift = k === 0 ? 0 : k === 1 ? first : second;
    if (shift - hw < kerbL + 0.3 || shift + hw > kerbR - 0.3) continue;
    if (!personPassClear(v, ox, oz, dx, dz, shift, who, px, pz, ctx)) continue;
    return { ox, oz, dx, dz, shift, who, px, pz, phase: 'back', t: 0, held: 0, backSteer: 0 };
  }
  return null;
}

/**
 * Nothing on (or coming along) the line we'd take round them: parked or queued cars, oncoming
 * traffic, other people. (Traffic crossing well ahead doesn't matter: we're back in lane before the
 * junction and stop for it there as usual.) Sets passFail to what's in the way.
 */
function personPassClear(v: VehicleState, ox: number, oz: number, dx: number, dz: number, shift: number, who: number, px: number, pz: number, ctx: AiContext): boolean {
  const hw = v.spec.width / 2;
  const hl = v.spec.length / 2;
  const myAlong = (v.x - ox) * dx + (v.z - oz) * dz;
  const end = (px - ox) * dx + (pz - oz) * dz + hl + 5;
  const vs = ctx.vehicles;
  for (let i = 0; i < vs.length; i++) {
    const o = vs[i];
    if (o === v) continue;
    const rx = o.x - ox;
    const rz = o.z - oz;
    const along = rx * dx + rz * dz;
    const lat = Math.abs(-rx * dz + rz * dx - shift);
    // Its half-extent across the line and along it (a car alongside is half its width wide; one across, half its length).
    const so = Math.abs(Math.sin(o.heading) * dz - Math.cos(o.heading) * dx); // |sin| of the angle between them
    const co = Math.abs(Math.sin(o.heading) * dx + Math.cos(o.heading) * dz);
    const rl = so * o.spec.length / 2 + co * o.spec.width / 2;
    const ra = co * o.spec.length / 2 + so * o.spec.width / 2;
    // On the line (stopped, or moving along it) between our tail and the far side of them.
    let inWay = lat < hw + rl + 0.4 && along + ra > myAlong - hl && along - ra < end;
    // Coming the other way along it, near enough to arrive while we're out there.
    const closing = -(o.vx * dx + o.vz * dz);
    if (!inWay && closing > 1 && lat < hw + rl + 0.8 && along > myAlong && along < end + 10 + closing * 4) inWay = true;
    if (inWay) {
      passFail = o.id;
      return false;
    }
  }
  passFail = PASS_PERSON;
  if (who !== -1 && ctx.player.onFoot && ctx.player.alive && !clearOfLine(ctx.player.x, ctx.player.z, ox, oz, dx, dz, shift, hw, myAlong - hl, end)) return false;
  const ps = ctx.peds;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (p.alive && p.id !== who && !clearOfLine(p.x, p.z, ox, oz, dx, dz, shift, hw, myAlong - hl, end)) return false;
  }
  passFail = 0;
  return true;
}

/** Is someone at (x, z) well clear of the passing line between along a0 and a1? */
function clearOfLine(x: number, z: number, ox: number, oz: number, dx: number, dz: number, shift: number, hw: number, a0: number, a1: number): boolean {
  const rx = x - ox;
  const rz = z - oz;
  const along = rx * dx + rz * dz;
  return Math.abs(-rx * dz + rz * dx - shift) > hw + PERSON_BODY + PERSON_GAP || along < a0 || along > a1 + 3;
}

/**
 * Going round someone standing in the road: back up for room if needed, then along the passing
 * line at walking pace, holding still whenever the car would come within PERSON_GAP of them.
 * Returns the input, or null once past them (or when it's off: they moved, or it took too long).
 */
function passPerson(brain: TrafficBrain, e: PersonPass, v: VehicleState, target: number, ctx: AiContext, dt: number, panicking: boolean): VehicleInput | null {
  e.t += dt;
  const p = findPerson(e.who, ctx);
  const hl = v.spec.length / 2;
  const hw = v.spec.width / 2;
  const myAlong = (v.x - e.ox) * e.dx + (v.z - e.oz) * e.dz;
  const pAlong = p ? (p.x - e.ox) * e.dx + (p.z - e.oz) * e.dz : 0;
  if (!p || panicking || (e.t > 20 && myAlong + hl < pAlong - 0.5) || p.v2 > 0.64 || Math.hypot(p.x - e.px, p.z - e.pz) > 1 || myAlong - hl > pAlong + 0.5) {
    brain.edge = null;
    brain.personT = 0;
    return null;
  }
  brain.turnSignal = e.shift < -0.5 ? -1 : e.shift > 0.5 ? 1 : 0;
  if (e.phase === 'back') {
    // Room to pull out: back off a little first, if there's room behind. (Stuck part way round
    // them: back off a moment with the nose swinging away from them, even with less room behind.)
    e.held += dt;
    const first = e.backSteer === 0;
    if ((first && pAlong - myAlong - hl > swingRoom(v.spec)) || e.held > (first ? 2.5 : 1.5) || !roomBehind(v, ctx, first ? 2.5 : 1)) {
      e.phase = 'pass';
      e.held = 0;
    } else return { throttle: -0.6, steer: e.backSteer, handbrake: false, boost: false };
  }
  const aim = myAlong + 2.5;
  // right() of heading atan2(dx, dz) is (-dz, dx).
  const ax = e.ox + e.dx * aim - e.dz * e.shift;
  const az = e.oz + e.dz * aim + e.dx * e.shift;
  const want = Math.min(target, PERSON_PASS_SPEED);
  const inp = steerTowards(v, ax, az, want);
  // (Pulling away at a crawl, a heavy bus or truck needs a firm foot to get going at all.)
  if (v.spec.mass > 4000 && forwardSpeed(v) < want - 0.4) inp.throttle = Math.max(inp.throttle, 0.6);
  // Where that takes the car (along its arc, with the wheels where we're putting them): it keeps
  // clear of them (personSafe). If it wouldn't, try the wheels straight, then turned away from them,
  // before holding still.
  const vf = Math.max(0, forwardSpeed(v));
  // Steering away from them (+1 = right): they are on the far side of the line from where we pass.
  const away = -(p.x - e.ox) * e.dz + (p.z - e.oz) * e.dx > e.shift ? -1 : 1;
  for (let k = 0; k < 3; k++) {
    const steer = k === 0 ? inp.steer : k === 1 ? 0 : away;
    if (k > 0 && steer === inp.steer) continue;
    if (!personSafe(v, steer, vf, hl, hw, p.x, p.z)) continue;
    e.held = 0;
    if (k === 0) return inp;
    return { throttle: inp.throttle, steer, handbrake: false, boost: false };
  }
  e.held += dt;
  brain.brakingFor = 'obstacle';
  // Stuck too close to them: back off and come at the line again.
  if (e.held > 2 && roomBehind(v, ctx, 1)) {
    e.held = 0;
    e.phase = 'back';
    // Reversing, the wheels turned towards them swing the nose away.
    e.backSteer = -away;
  }
  return { throttle: vf > 0.3 ? -1 : 0, steer: inp.steer, handbrake: vf < 0.3, boost: false };
}

/**
 * Driving on a metre or two with this steering (along its arc), does the car keep at least
 * PERSON_MIN_GAP from their body? (The passing line keeps PERSON_GAP; this is the floor while
 * swinging out, and the car stops rather than go under it.)
 */
function personSafe(v: VehicleState, steer: number, vf: number, hl: number, hw: number, px: number, pz: number): boolean {
  const step = 0.25;
  const n = Math.ceil((1.5 + vf * 0.5) / step);
  const k = Math.tan(-steer * v.spec.steerMax) / v.spec.wheelBase; // yaw per metre (left positive)
  let x = v.x;
  let z = v.z;
  let h = v.heading;
  for (let i = 0; i < n; i++) {
    const hm = h + (k * step) / 2;
    x += Math.sin(hm) * step;
    z += Math.cos(hm) * step;
    h += k * step;
    if (boxClearance(x, z, h, hl, hw, px, pz) < PERSON_BODY + PERSON_MIN_GAP) return false;
  }
  return true;
}

/** Distance from (px, pz) to a car's footprint (centre x, z, heading h, half length and width). */
function boxClearance(x: number, z: number, h: number, hl: number, hw: number, px: number, pz: number): number {
  const s = Math.sin(h);
  const c = Math.cos(h);
  const rx = px - x;
  const rz = pz - z;
  const ex = Math.max(0, Math.abs(rx * s + rz * c) - hl);
  const ey = Math.max(0, Math.abs(-rx * c + rz * s) - hw);
  return Math.hypot(ex, ey);
}
