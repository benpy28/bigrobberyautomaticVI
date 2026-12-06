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
  brakingFor: 'none' | 'light' | 'obstacle';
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
}

export function createTrafficBrain(vehicleId: number, from: number, to: number): TrafficBrain {
  // (The optional fields are declared here so every brain has one object shape: stepTraffic runs
  // per car per step and deoptimised on the mix of shapes.)
  return {
    vehicleId, from, to, panic: 0, stuck: 0, reverse: 0, honk: 0, brakingFor: 'none', yielding: false, next: -1, turnSignal: 0,
    blockedT: undefined, fuming: undefined, honked: undefined, overtake: undefined,
  };
}

/** Seconds stuck behind a stationary obstacle before a driver honks and looks to go round. */
export const OVERTAKE_AFTER = 4;
/** Clear road needed in the lane they pull out into (m ahead of them, past the obstacle). */
export const OVERTAKE_CLEAR = 45;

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
  const vs = ctx.vehicles;
  for (let i = 0; i < vs.length; i++) {
    const o = vs[i];
    if (o === v || dist2(o.x, o.z, v.x, v.z) > scan * scan) continue;
    if (ot && o.id === ot.id) continue; // going round it
    consider(sc, o.x, o.z, 2.3, o.driver === 'player', o.spec.length / 2, o);
  }
  if (ctx.player.onFoot && ctx.player.alive) consider(sc, ctx.player.x, ctx.player.z, 1.8, true, 0.4, null);
  if (!panicking) {
    const ps = ctx.peds;
    for (let i = 0; i < ps.length; i++) if (ps[i].alive) consider(sc, ps[i].x, ps[i].z, 1.6, false, 0.4, null);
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
  // A car sat at the stop line on a red is waiting for the lights, not abandoned.
  const redAhead = city.lightState(brain.to, g.axis, ctx.time) !== 'green';
  const atLights = (o: VehicleState) => redAhead && stopLine - ((o.x - g.x0) * g.dx + (o.z - g.z0) * g.dz) < 14;
  if (!ot && !panicking && block && stationaryObstacle(block) && !atLights(block) && !(brain.fuming && block.driver === 'player') && Math.abs(vf) < 1 && blockGap < 6) {
    brain.blockedT = (brain.blockedT ?? 0) + dt;
    if (brain.blockedT > OVERTAKE_AFTER) {
      if (brain.blockedT - dt <= OVERTAKE_AFTER && brain.honk === 0) brain.honk = 0.6;
      if (passClear(v, block, g, passOffset, toEnd, ctx)) {
        brain.overtake = { id: block.id, phase: blockGap < 4.5 ? 'back' : 'pass', t: 0 };
        brain.blockedT = 0;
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

  // Pull over towards the curb and slow right down when a siren comes up behind.
  let px = tx;
  let pz = tz;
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
      px += lr.x * 2.6;
      pz += lr.z * 2.6;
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
  if (brain.stuck > 2.5) {
    brain.stuck = 0;
    brain.reverse = 1.4;
  }
  return input;
}

/**
 * Is it safe to pull out round `block`? Room before the junction to get back in, and nothing in
 * the lane they'd use (parked, or coming the other way) for a safe distance.
 */
function passClear(v: VehicleState, block: VehicleState, g: LaneGeometry, offset: number, toEnd: number, ctx: AiContext): boolean {
  const lr = right(Math.atan2(g.dx, g.dz));
  const myAlong = (v.x - g.x0) * g.dx + (v.z - g.z0) * g.dz;
  const bAlong = (block.x - g.x0) * g.dx + (block.z - g.z0) * g.dz;
  if (toEnd - g.crossHalf - (bAlong - myAlong) - block.spec.length / 2 < v.spec.length + 6) return false;
  for (const o of ctx.vehicles) {
    if (o === v || o === block) continue;
    const ox = o.x - g.x0;
    const oz = o.z - g.z0;
    const along = ox * g.dx + oz * g.dz - myAlong;
    // Lateral position relative to the passing line (our lane shifted `offset` towards the centre).
    const lat = ox * lr.x + oz * lr.z + offset;
    if (Math.abs(lat) > 3.2) continue;
    if (along > -8 && along < OVERTAKE_CLEAR) return false;
    // Coming the other way fast enough to arrive while we're out there.
    const closing = -(o.vx * g.dx + o.vz * g.dz);
    if (along >= OVERTAKE_CLEAR && closing > 2 && along < OVERTAKE_CLEAR + closing * 6) return false;
  }
  // Nobody walking in that lane either.
  for (const p of ctx.peds) {
    if (!p.alive) continue;
    const along = (p.x - g.x0) * g.dx + (p.z - g.z0) * g.dz - myAlong;
    const lat = (p.x - g.x0) * lr.x + (p.z - g.z0) * lr.z + offset;
    if (Math.abs(lat) < 2.5 && along > -2 && along < 25) return false;
  }
  return true;
}
