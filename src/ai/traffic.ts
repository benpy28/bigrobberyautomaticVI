/**
 * Ambient traffic: cars follow the intersection waypoint graph in the right-hand
 * lane, stop at red/amber lights and for obstacles, pick random turns (no
 * U-turns), and panic (speed up, ignore lights) after nearby gunfire.
 */
import { clamp, dist2, forward, right, wrapAngle } from '../core/math';
import { cornerSpeed } from './navigation';
import { chooseNextNode } from '../world/graph';
import type { City } from '../world/city';
import { steerTowards, VehicleInput, VehicleState, forwardSpeed, lateralLimit } from '../vehicle/vehicle';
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
}

export function createTrafficBrain(vehicleId: number, from: number, to: number): TrafficBrain {
  return { vehicleId, from, to, panic: 0, stuck: 0, reverse: 0, honk: 0, brakingFor: 'none', yielding: false, next: -1, turnSignal: 0 };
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

export function stepTraffic(brain: TrafficBrain, v: VehicleState, ctx: AiContext, dt: number): VehicleInput {
  const { city } = ctx;
  brain.panic = Math.max(0, brain.panic - dt);
  brain.honk = Math.max(0, brain.honk - dt);
  brain.brakingFor = 'none';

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
  const consider = (ox: number, oz: number, halfWidth: number, isPlayer: boolean, otherHalfLen = 0.4) => {
    const rx = ox - v.x;
    const rz = oz - v.z;
    if (rx * rx + rz * rz > scan * scan) return;
    const fd = rx * f.x + rz * f.z;
    const ld = rx * r.x + rz * r.z;
    if (fd <= 0 || Math.abs(ld) > halfWidth) return;
    const gap = fd - v.spec.length * 0.5 - otherHalfLen - 2.2;
    const lim = Math.sqrt(2 * (panicking ? 8 : 5) * Math.max(0, gap));
    if (lim < target) {
      target = lim;
      brain.brakingFor = 'obstacle';
      if (isPlayer && gap < 6 && brain.honk === 0) brain.honk = 1.5;
    }
  };
  for (const o of ctx.vehicles) {
    if (o === v || dist2(o.x, o.z, v.x, v.z) > scan * scan) continue;
    consider(o.x, o.z, 2.3, o.driver === 'player', o.spec.length / 2);
  }
  if (ctx.player.onFoot && ctx.player.alive) consider(ctx.player.x, ctx.player.z, 1.8, true);
  if (!panicking) for (const p of ctx.peds) if (p.alive) consider(p.x, p.z, 1.6, false);

  // Pull over towards the curb and slow right down when a siren comes up behind.
  let px = tx;
  let pz = tz;
  brain.yielding = false;
  if (!panicking) {
    for (const o of ctx.vehicles) {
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
