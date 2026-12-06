/**
 * Ambient traffic: cars follow the intersection waypoint graph in the right-hand
 * lane, stop at red/amber lights and for obstacles, pick random turns (no
 * U-turns), and panic (speed up, ignore lights) after nearby gunfire.
 */
import { clamp, dist2, forward, right, wrapAngle } from '../core/math';
import { cornerSpeed } from './navigation';
import { chooseNextNode } from '../world/graph';
import type { City } from '../world/city';
import { steerTowards, VehicleInput, VehicleState, forwardSpeed, lateralLimit, speed } from '../vehicle/vehicle';
import type { AiContext } from './context';

export interface TrafficBrain {
  vehicleId: number;
  from: number;
  to: number;
  panic: number; // seconds remaining
  stuck: number;
  reverse: number;
  honk: number;
  /** Debug/test: the reason the car is currently braking. */
  brakingFor: 'none' | 'light' | 'obstacle' | 'box';
  /** Pulled over for an emergency vehicle. */
  yielding: boolean;
  /** The turn already chosen for the next intersection (-1 = not yet). */
  next: number;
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
  /** Seconds stopped face to face (or across) with a car that is also stopped and has it in its way. */
  standoff?: number;
  /** Seconds left holding still after backing off to give way. */
  giveWay?: number;
  /** Unsticks (backing up) since last properly under way: each one backs off further. */
  unsticks?: number;
  /** Seconds stopped against something while out of line with the lane. */
  wedged?: number;
  /** Seconds left keeping right to edge past a car met head-on (dodgeId), which has to back off for us. */
  dodge?: number;
  dodgeId?: number;
  /** Debug/test: why it couldn't pull out round the obstacle last time it looked (a vehicle id in the way, -1 no room before the junction, -2 someone walking there; 0 = it could). */
  passFail?: number;
}

export function createTrafficBrain(vehicleId: number, from: number, to: number): TrafficBrain {
  // (The optional fields are declared here so every brain has one object shape: stepTraffic runs
  // per car per step and deoptimised on the mix of shapes.)
  return {
    vehicleId, from, to, panic: 0, stuck: 0, reverse: 0, honk: 0, brakingFor: 'none', yielding: false, next: -1, turnSignal: 0,
    blockedT: undefined, fuming: undefined, honked: undefined, overtake: undefined,
    blockerId: undefined, standoff: 0, giveWay: 0, unsticks: 0, passFail: 0, dodge: 0, dodgeId: -1, wedged: 0,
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
  return speed(o) < 0.5 && (!o.alive || o.driver === 'none' || o.driver === 'player');
}

export interface LaneGeometry {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  dx: number;
  dz: number;
  len: number;
  axis: 'x' | 'z';
  lane: number;
  /** Half-width of the road being crossed at the destination intersection. */
  crossHalf: number;
  /** Half-width of the road this edge runs along. */
  roadHalf: number;
  cruise: number;
}

/** Geometry of the right-hand lane for travelling from node a to node b. */
export function laneGeometry(city: City, a: number, b: number): LaneGeometry {
  const na = city.traffic.nodes[a];
  const nb = city.traffic.nodes[b];
  const len = Math.hypot(nb.x - na.x, nb.z - na.z) || 1;
  const dx = (nb.x - na.x) / len;
  const dz = (nb.z - na.z) / len;
  const axis: 'x' | 'z' = Math.abs(dx) > Math.abs(dz) ? 'x' : 'z';
  // Travelling along Z happens on a N-S road (roadsX), along X on an E-W road (roadsZ).
  const road = axis === 'z' ? city.roadsX[na.gx] : city.roadsZ[na.gz];
  const cross = axis === 'z' ? city.roadsZ[nb.gz] : city.roadsX[nb.gx];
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
    roadHalf: road.width / 2,
    cruise: road.avenue ? 16 : 12,
  };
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
};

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
    if (isPlayer && gap < 6) sc.honkPlayer = true;
  }
}

/** A person at (px, pz): only counts once they're ahead of the front half of the car. */
function considerPerson(sc: typeof scanState, px: number, pz: number, halfWidth: number, isPlayer: boolean): void {
  if ((px - sc.vx) * sc.fx + (pz - sc.vz) * sc.fz < sc.halfLen * 0.6) return;
  consider(sc, px, pz, halfWidth, isPlayer, 0.4, null);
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
  let along = (v.x - g.x0) * g.dx + (v.z - g.z0) * g.dz;
  let toEnd = g.len - along;
  // Arrived at the intersection: pick the next edge.
  if (brain.next < 0) brain.next = chooseNextNode(city.traffic, brain.from, brain.to, ctx.rng.next());
  if (toEnd < g.crossHalf + 1) {
    const next = brain.next;
    brain.from = brain.to;
    brain.to = next;
    brain.next = chooseNextNode(city.traffic, brain.from, brain.to, ctx.rng.next());
    g = laneGeometry(city, brain.from, brain.to);
    along = (v.x - g.x0) * g.dx + (v.z - g.z0) * g.dz;
    toEnd = g.len - along;
  }

  const vf = forwardSpeed(v);
  const look = 6 + Math.max(0, vf) * 0.45;
  const t = clamp(along + look, 0, g.len);
  const tx = g.x0 + g.dx * t;
  const tz = g.z0 + g.dz * t;

  const panicking = brain.panic > 0;
  let target = g.cruise * (panicking ? 1.7 : 1);
  // Slow for the upcoming turn so the tyres can hold it.
  {
    const nb = city.traffic.nodes[brain.next];
    const nt = city.traffic.nodes[brain.to];
    const turn = Math.abs(wrapAngle(Math.atan2(nb.x - nt.x, nb.z - nt.z) - Math.atan2(g.dx, g.dz)));
    if (turn > 0.3) {
      const vc = cornerSpeed(turn, lateralLimit(v.spec) * (panicking ? 0.85 : 0.55));
      target = Math.min(target, Math.sqrt(vc * vc + 2 * 4 * Math.max(0, toEnd - g.crossHalf)));
    }
    // Indicate ~35 m before a turn (positive heading change = left); keep it on through the junction.
    if (turn > 0.3 && toEnd < 35) brain.turnSignal = wrapAngle(Math.atan2(nb.x - nt.x, nb.z - nt.z) - Math.atan2(g.dx, g.dz)) > 0 ? -1 : 1;
    else if (along > g.crossHalf + 4) brain.turnSignal = 0;
  }

  // Traffic lights.
  let boxBlocker: VehicleState | null = null;
  const stopLine = g.len - g.crossHalf - 2;
  if (!panicking) {
    const stopDist = toEnd - g.crossHalf - 2;
    if (stopDist > -0.5 && stopDist < 30) {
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
    // Don't block the box: wait at the line until there's room on the far side to get clear of it.
    const full = stopDist > -0.5 && stopDist < 25 ? exitBlocked(v, brain, g, ctx) : null;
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
  const ot = brain.overtake ?? null;
  brain.dodge = Math.max(0, (brain.dodge ?? 0) - dt);
  const dodging = brain.dodge > 0;
  const vs = ctx.vehicles;
  for (let i = 0; i < vs.length; i++) {
    const o = vs[i];
    if (o === v || dist2(o.x, o.z, v.x, v.z) > scan * scan) continue;
    if (ot && o.id === ot.id) continue; // going round it
    // Keeping right of a car met head-on: judge it from the line we're edging out along.
    if (dodging && o.id === brain.dodgeId) consider(sc, o.x - r.x * DODGE_SHIFT, o.z - r.z * DODGE_SHIFT, 2.3, false, o.spec.length / 2, o);
    else consider(sc, o.x, o.z, 2.3, o.driver === 'player', o.spec.length / 2, o);
  }
  // (People: only in front of the bonnet. Someone pressed against the doors at a crossing isn't
  // in the way, and stopping for them pinned them there for good.)
  if (ctx.player.onFoot && ctx.player.alive) considerPerson(sc, ctx.player.x, ctx.player.z, 1.8, true);
  if (!panicking) {
    const ps = ctx.peds;
    for (let i = 0; i < ps.length; i++) if (ps[i].alive) considerPerson(sc, ps[i].x, ps[i].z, 1.6, false);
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
  if (!ot && !panicking && block && (stationaryObstacle(block) || stuckFast) && !(block.driver === 'player' && atLights(block)) && !(brain.fuming && block.driver === 'player') && Math.abs(vf) < 1 && blockGap < 6) {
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

/** Out of line with the lane: well off to one side of it, or pointing across it. */
function offLane(v: VehicleState, g: LaneGeometry): boolean {
  const lat = -(v.x - g.x0) * g.dz + (v.z - g.z0) * g.dx; // along right() of the lane heading
  return Math.abs(lat) > 1.5 || Math.abs(wrapAngle(v.heading - Math.atan2(g.dx, g.dz))) > 0.25;
}

/** Room to back up: nothing right behind (another car, or the player on foot). */
function roomBehind(v: VehicleState, ctx: AiContext): boolean {
  const vs = ctx.vehicles;
  for (let i = 0; i < vs.length; i++) if (vs[i] !== v && behind(v, vs[i].x, vs[i].z, vs[i].spec.length / 2)) return false;
  if (ctx.player.onFoot && ctx.player.alive && behind(v, ctx.player.x, ctx.player.z, 0.4)) return false;
  const ps = ctx.peds;
  for (let i = 0; i < ps.length; i++) if (ps[i].alive && behind(v, ps[i].x, ps[i].z, 0.4)) return false;
  return true;
}

/** Is (x, z) (something `halfLen` long) right behind v, in the way of backing up? */
function behind(v: VehicleState, x: number, z: number, halfLen: number): boolean {
  const s = Math.sin(v.heading);
  const c = Math.cos(v.heading);
  const rx = x - v.x;
  const rz = z - v.z;
  const fd = rx * s + rz * c;
  return fd < 0 && fd > -(v.spec.length / 2 + halfLen + 2.5) && Math.abs(-rx * c + rz * s) < 2;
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
  const exitAxis = Math.abs(dx) > Math.abs(dz) ? 'x' : 'z';
  const lane = (exitAxis === 'z' ? ctx.city.roadsX[na.gx] : ctx.city.roadsZ[na.gz]).lane;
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
    if (Math.abs(-ox * dz + oz * dx) < 2.4) return o;
  }
  return null;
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
  // Nobody walking in that lane either.
  for (const p of ctx.peds) {
    if (!p.alive) continue;
    const along = (p.x - g.x0) * g.dx + (p.z - g.z0) * g.dz - myAlong;
    const lat = (p.x - g.x0) * lr.x + (p.z - g.z0) * lr.z + offset;
    if (Math.abs(lat) < 2.5 && along > -2 && along < 25) return false;
  }
  passFail = 0;
  return true;
}
