/**
 * Road and foot navigation shared by the police AI.
 *
 * Drivers never steer straight at a target through buildings. They plan a
 * route on the intersection graph, follow a look-ahead "carrot" in their lane,
 * brake early enough to take each corner at a speed the tyres can hold, and
 * only cut directly to the target when a car-width corridor is clear.
 */
import { AABB, clamp, dist, forward, right, segmentVsAABB, wrapAngle } from '../core/math';
import type { City } from '../world/city';
import { WALL } from '../world/interiors';
import { planStep } from '../world/floorPlan';
import { brakeDecel, forwardSpeed, lateralLimit, steerTowards, VehicleInput, VehicleState } from '../vehicle/vehicle';

/** True if a corridor `halfWidth` wide between two ground points is free of walls. */
export function corridorClear(city: City, ax: number, az: number, bx: number, bz: number, halfWidth: number): boolean {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 0.01) return true;
  const px = -(bz - az) / len;
  const pz = (bx - ax) / len;
  for (const o of [0, -halfWidth, halfWidth]) {
    if (!city.lineOfSight(ax + px * o, az + pz * o, bx + px * o, bz + pz * o)) return false;
  }
  // Signal poles, trees and lamp standards are as solid as a wall to a car.
  if (city.streetBlocks?.(ax, az, bx, bz, halfWidth)) return false;
  // Nor into a lake or pond (no quay wall round them: the bank runs down into the water).
  if (city.lakeOnLine?.(ax, az, bx, bz)) return false;
  // Keep cars off building interiors and the far side of the beach.
  return city.buildingAt(bx, bz) < 0;
}

export interface Route {
  /** Polyline: intersection centres followed by the final target. */
  pts: { x: number; z: number }[];
  idx: number;
  /** Where the route starts (the car's spot on the road), for "passed it?" checks. */
  start: { x: number; z: number };
  /** Three-point-turn state: 0 = driving, 1 = backing up, 2 = pulling forward on lock. */
  kturn?: number;
  kturnT?: number;
  /** Lane offset to the right of travel (m). */
  lane: number;
}

export interface EdgeHit {
  a: number;
  b: number;
  /** Fraction along a->b of the closest point. */
  t: number;
  dist: number;
  x: number;
  z: number;
}

/**
 * Closest road segment (between adjacent intersections) to a point. With a
 * heading, segments aligned with it are preferred (a car crossing a junction
 * is on its own road, not the cross street).
 */
export function nearestEdge(city: City, x: number, z: number, heading?: number): EdgeHit {
  const g = city.traffic;
  let best: EdgeHit = { a: 0, b: 0, t: 0, dist: Infinity, x, z };
  for (const n of g.nodes) {
    for (const mId of g.neighbours(n.id)) {
      // (Each two-way stretch once; a one-way one from the end it can be driven from.)
      if (mId < n.id && g.hasEdge(mId, n.id)) continue;
      const m = g.nodes[mId];
      const dx = m.x - n.x;
      const dz = m.z - n.z;
      const len2 = dx * dx + dz * dz;
      const t = clamp(((x - n.x) * dx + (z - n.z) * dz) / len2, 0, 1);
      const px = n.x + dx * t;
      const pz = n.z + dz * t;
      let d = Math.hypot(x - px, z - pz);
      if (heading !== undefined) {
        const align = Math.abs((dx * Math.sin(heading) + dz * Math.cos(heading)) / Math.sqrt(len2));
        d += (1 - align) * 14;
      }
      if (d < best.dist) best = { a: n.id, b: mId, t, dist: d, x: px, z: pz };
    }
  }
  return best;
}

export const TURN_PENALTY = 35; // metres of extra cost per turn: drivers prefer straight runs

/**
 * Shortest road path from `start` (arriving from `prev`, or -1) to `goal`,
 * where every change of direction costs TURN_PENALTY. Dijkstra over
 * (node, previous node) states; the graph is small.
 */
export function roadPath(city: City, start: number, prev: number, goal: number): number[] {
  const g = city.traffic;
  if (start === goal) return [start];
  const key = (n: number, p: number) => n * 4096 + (p + 1);
  const best = new Map<number, number>();
  const came = new Map<number, number>();
  const open: { n: number; p: number; c: number }[] = [{ n: start, p: prev, c: 0 }];
  best.set(key(start, prev), 0);
  let endKey = -1;
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].c < open[bi].c) bi = i;
    const cur = open.splice(bi, 1)[0];
    const ck = key(cur.n, cur.p);
    if (cur.c > (best.get(ck) ?? Infinity)) continue;
    if (cur.n === goal) {
      endKey = ck;
      break;
    }
    const a = g.nodes[cur.n];
    for (const m of g.neighbours(cur.n)) {
      if (m === cur.p) continue; // no U-turns mid-route
      const b = g.nodes[m];
      let c = cur.c + g.edgeLength(cur.n, m);
      if (cur.p >= 0) {
        const pp = g.nodes[cur.p];
        const turn = Math.abs(wrapAngle(Math.atan2(b.x - a.x, b.z - a.z) - Math.atan2(a.x - pp.x, a.z - pp.z)));
        // (Round a roundabout every node is a bend: that's the road, not a turn.)
        if (turn > 0.3 && city.ringOf[cur.n] < 0 && city.ringOf[cur.p] < 0 && city.ringOf[m] < 0) c += TURN_PENALTY;
      }
      const nk = key(m, cur.n);
      if (c < (best.get(nk) ?? Infinity)) {
        best.set(nk, c);
        came.set(nk, ck);
        open.push({ n: m, p: cur.n, c });
      }
    }
  }
  if (endKey < 0) return g.findPath(start, goal);
  const path: number[] = [];
  let k: number | undefined = endKey;
  while (k !== undefined) {
    path.push(Math.floor(k / 4096));
    k = came.get(k);
  }
  return path.reverse();
}

/**
 * Plan a road route. The car joins the road it is on, continues to the next
 * intersection in its direction of travel (a U-turn is only chosen when slow
 * or when it is much shorter), then follows the shortest path to the target.
 */
export function planRoute(city: City, v: VehicleState, tx: number, tz: number, lane: number): Route {
  const g = city.traffic;
  const e = nearestEdge(city, v.x, v.z, forwardSpeed(v) > 2 ? v.heading : undefined);
  const na = g.nodes[e.a];
  const nb = g.nodes[e.b];
  const f = forward(v.heading);
  const towardsB = (nb.x - na.x) * f.x + (nb.z - na.z) * f.z >= 0;
  const fs = forwardSpeed(v);
  const te = nearestEdge(city, tx, tz);
  const options: { next: number; cost: number; uturn: boolean }[] = [];
  const goal = g.nearest(tx, tz);
  const paths = new Map<number, number[]>();
  for (const next of [e.b, e.a]) {
    const forwardDir = (next === e.b) === towardsB;
    const nn = g.nodes[next];
    const from = next === e.b ? e.a : e.b;
    const path = roadPath(city, next, from, goal);
    paths.set(next, path);
    const cost = dist(v.x, v.z, nn.x, nn.z) + g.pathLength(path) + (forwardDir ? 0 : 30 + Math.max(0, fs) * 4);
    options.push({ next, cost, uturn: !forwardDir });
  }
  options.sort((p, q) => p.cost - q.cost);
  const choice = options[0];
  const pts: { x: number; z: number }[] = [];
  // Target on this same stretch of road, ahead of us: just drive to it.
  const sameEdge = (te.a === e.a && te.b === e.b) || (te.a === e.b && te.b === e.a);
  const nextNode = g.nodes[choice.next];
  const targetAhead = (tx - v.x) * (nextNode.x - v.x) + (tz - v.z) * (nextNode.z - v.z) > 0;
  if (sameEdge && targetAhead && !choice.uturn) {
    pts.push({ x: te.x, z: te.z }, { x: tx, z: tz });
    return { pts, idx: 0, lane, start: { x: e.x, z: e.z } };
  }
  // Join the road a little ahead of where we are, then on to the junction.
  const dirx = nextNode.x - e.x;
  const dirz = nextNode.z - e.z;
  const dl = Math.hypot(dirx, dirz) || 1;
  const join = Math.min(6, dl * 0.5);
  pts.push({ x: e.x + (dirx / dl) * join, z: e.z + (dirz / dl) * join });
  const path = paths.get(choice.next) ?? g.findPath(choice.next, goal);
  // Already inside that junction: don't aim back at its centre.
  if (path.length > 1 && dist(v.x, v.z, g.nodes[path[0]].x, g.nodes[path[0]].z) < 10) {
    path.shift();
    pts.length = 0;
  }
  for (const id of path) pts.push({ x: g.nodes[id].x, z: g.nodes[id].z });
  pts.push({ x: tx, z: tz });
  return { pts, idx: 0, lane, start: { x: e.x, z: e.z } };
}

/** Right-hand lane offset for the road running between two points (avenues have wider lanes). */
export function laneFor(city: City, ax: number, az: number, bx: number, bz: number, fallback: number): number {
  // Round a roundabout (the ring's middle) and down the boulevard the city knows better.
  const hint = city.laneHint(ax, az, bx, bz);
  if (hint >= 0) return hint;
  const alongZ = Math.abs(bz - az) > Math.abs(bx - ax);
  const roads = alongZ ? city.roadsX : city.roadsZ;
  const c = alongZ ? (ax + bx) / 2 : (az + bz) / 2;
  let best = roads[0];
  for (const r of roads) if (Math.abs(r.c - c) < Math.abs(best.c - c)) best = r;
  // On avenues keep to the outer lane.
  return Math.abs(best.c - c) < best.width ? (best.avenue ? best.width / 2 - 3.5 : best.lane) : fallback;
}

/** Speed (m/s) at which a car can take a turn of `angle` radians at an intersection. */
export function cornerSpeed(angle: number, latLimit: number): number {
  const a = Math.abs(angle);
  if (a < 0.2) return Infinity;
  // Tighter turns have a smaller radius; a right angle is roughly a 9 m radius.
  const radius = clamp(9 * (Math.PI / 2) / a, 5, 60);
  return Math.sqrt(latLimit * radius);
}

export interface DriveOptions {
  city: City;
  cruise: number;
  /** Allow using the oncoming lane to overtake (sirens on). */
  overtake: boolean;
  others: readonly VehicleState[];
}

/**
 * Follow a route: carrot steering in lane, corner braking, obstacle slowing
 * and overtaking. Returns driver input.
 */
export function driveRoute(v: VehicleState, route: Route, opt: DriveOptions): VehicleInput {
  const pts = route.pts;
  // Advance past points we've reached or overshot.
  while (route.idx < pts.length - 1) {
    const p = pts[route.idx];
    const q = route.idx === 0 ? route.start : pts[route.idx - 1];
    const d = dist(v.x, v.z, p.x, p.z);
    // Passed = beyond the point along the direction of the segment leading to it.
    const sx = p.x - q.x;
    const sz = p.z - q.z;
    const passed = (v.x - p.x) * sx + (v.z - p.z) * sz > 0;
    if (d < 7 || (passed && d < 18)) route.idx++;
    else break;
  }
  const vf = forwardSpeed(v);
  const look = 9 + Math.max(0, vf) * 0.45;
  // Pure pursuit: project the car onto the current segment, then walk `look`
  // metres along the path from there to find the carrot.
  const segA = route.idx === 0 ? route.start : pts[route.idx - 1];
  const segB = pts[route.idx];
  const sdx = segB.x - segA.x;
  const sdz = segB.z - segA.z;
  const sl2 = sdx * sdx + sdz * sdz;
  const tProj = sl2 > 1e-6 ? clamp(((v.x - segA.x) * sdx + (v.z - segA.z) * sdz) / sl2, 0, 1) : 1;
  let px = segA.x + sdx * tProj;
  let pz = segA.z + sdz * tProj;
  let remaining = look;
  let cx = segB.x;
  let cz = segB.z;
  let segH = Math.atan2(sdx, sdz);
  for (let i = route.idx; i < pts.length; i++) {
    const q = pts[i];
    const seg = dist(px, pz, q.x, q.z);
    if (seg > 1e-6) segH = Math.atan2(q.x - px, q.z - pz);
    if (seg >= remaining || i === pts.length - 1) {
      const t = seg > 1e-6 ? Math.min(1, remaining / seg) : 1;
      cx = px + (q.x - px) * t;
      cz = pz + (q.z - pz) * t;
      break;
    }
    remaining -= seg;
    px = q.x;
    pz = q.z;
  }

  // Corner speed: look at the next few turns and brake in time for each.
  const latLimit = lateralLimit(v.spec) * 0.75; // keep a safety margin on grip
  const brake = brakeDecel(v.spec) * 0.8;
  let target = opt.cruise;
  let along = dist(v.x, v.z, pts[route.idx].x, pts[route.idx].z);
  let prevH = Math.atan2(pts[route.idx].x - v.x, pts[route.idx].z - v.z);
  // Still finishing a turn: don't accelerate until the nose points down the road.
  if (along > 2) target = Math.min(target, cornerSpeed(wrapAngle(prevH - v.heading), latLimit) + 2);
  for (let i = route.idx; i < Math.min(pts.length - 1, route.idx + 3); i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const h = Math.atan2(b.x - a.x, b.z - a.z);
    const vc = cornerSpeed(wrapAngle(h - prevH), latLimit);
    if (vc < Infinity) target = Math.min(target, Math.sqrt(vc * vc + 2 * brake * Math.max(0, along - 4)));
    along += dist(a.x, a.z, b.x, b.z);
    prevH = h;
  }
  // Arrive gently at the final point.
  const last = pts[pts.length - 1];
  if (route.idx >= pts.length - 1) target = Math.min(target, Math.sqrt(2 * brake * Math.max(0, dist(v.x, v.z, last.x, last.z) - 3)));

  // Obstacles in our path: slow down, or swing into the oncoming lane to pass.
  const f = forward(v.heading);
  const r = right(v.heading);
  // Lane discipline on the roads; centre on the final approach.
  const segFrom = route.idx === 0 ? route.start : pts[route.idx - 1];
  const roadLane = laneFor(opt.city, segFrom.x, segFrom.z, pts[route.idx].x, pts[route.idx].z, route.lane);
  // No lane offset on the final approach or while swinging through a junction.
  const nearCorner = dist(v.x, v.z, pts[route.idx].x, pts[route.idx].z) < 12;
  let lane = route.idx >= pts.length - 1 || nearCorner ? 0 : roadLane;
  const scan = 12 + Math.max(0, vf) * 0.8;
  // Where the car already is across the road (the lane offset is from the road's centre line, `ld` from the car).
  const segR = right(Math.atan2(sdx, sdz));
  const own = sl2 > 1e-6 ? (v.x - segA.x) * segR.x + (v.z - segA.z) * segR.z : 0;
  for (const o of opt.others) {
    if (o === v) continue;
    const rx = o.x - v.x;
    const rz = o.z - v.z;
    const fd = rx * f.x + rz * f.z;
    if (fd <= 0 || fd > scan) continue;
    const ld = rx * r.x + rz * r.z;
    // A wreck can't be overtaken: it only counts if it's really on the line the car is driving
    // (one at the kerb beside the lane held a police car still for 20 s).
    if (o.alive ? Math.abs(ld - lane) > 2.6 : Math.abs(ld - (lane - own)) > (v.spec.width + o.spec.width) / 2 + 0.5) continue;
    const gap = fd - (v.spec.length + o.spec.length) / 2 - 2;
    const theirs = o.vx * f.x + o.vz * f.z;
    if (opt.overtake && o.alive) {
      lane = -roadLane; // pass in the oncoming lane
      target = Math.min(target, Math.max(theirs + 8, 12));
    } else {
      target = Math.min(target, Math.max(0, theirs) + Math.sqrt(2 * brake * Math.max(0, gap)));
    }
  }

  target = Math.min(target, crestSpeed(opt.city, v));
  const lr = right(segH);
  const aimX = cx + lr.x * lane;
  const aimZ = cz + lr.z * lane;
  // Three-point turn with hysteresis when the route points behind us.
  const err = wrapAngle(Math.atan2(aimX - v.x, aimZ - v.z) - v.heading);
  if (!route.kturn && Math.abs(err) > 1.75 && vf < 6 && dist(v.x, v.z, aimX, aimZ) > 5) {
    route.kturn = 1;
    route.kturnT = 0;
  }
  if (route.kturn) {
    route.kturnT = (route.kturnT ?? 0) + 1 / 60;
    if (Math.abs(err) < 0.8) route.kturn = 0;
    else {
      const room = v.spec.length / 2 + 1.4 + (vf * vf) / (2 * brakeDecel(v.spec) * 0.8);
      const backRoom = clearance(opt.city, v, v.heading + Math.PI);
      const frontRoom = clearance(opt.city, v, v.heading);
      // Each phase runs at least half a second (no frame-by-frame flip-flopping); switch when
      // that end is about to touch, but only if the other way has more room.
      const minDone = route.kturnT > 0.5;
      if (route.kturn === 1 && (route.kturnT > 2.2 || (minDone && backRoom < room && frontRoom > backRoom))) (route.kturn = 2), (route.kturnT = 0);
      else if (route.kturn === 2 && (route.kturnT > 1.6 || (minDone && frontRoom < room && backRoom > frontRoom))) (route.kturn = 1), (route.kturnT = 0);
      const lock = err > 0 ? 1 : -1;
      // Reversing with right lock swings the nose left, and vice versa.
      // Gentle: creep at walking pace in both directions.
      const back = { throttle: vf < -3.5 ? 0.4 : -0.55, steer: lock, handbrake: false, boost: false };
      const fwd = { throttle: vf > 3.5 ? -0.4 : 0.5, steer: -lock, handbrake: false, boost: false };
      const out = route.kturn === 1 ? back : fwd;
      if (route.kturn === 1 && vf > 3) out.throttle = -1;
      avoidWalls(opt.city, v, out);
      return out;
    }
  }
  const input = steerTowards(v, aimX, aimZ, target);
  avoidWalls(cityOf(opt), v, input);
  // Brake harder than steerTowards' gentle controller when well over target.
  if (vf > target + 3) input.throttle = -1;
  return input;
}

/** Free distance from the car centre along a heading (walls and world edges), up to 12 m. */
function clearance(city: City, v: VehicleState, h: number): number {
  const dx = Math.sin(h);
  const dz = Math.cos(h);
  let d = city.raycast(v.x, v.z, dx, dz, 12);
  const b = city.bounds;
  const tx = dx > 0 ? (b.maxX - v.x) / dx : dx < 0 ? (b.minX - v.x) / dx : Infinity;
  const tz = dz > 0 ? (b.maxZ - v.z) / dz : dz < 0 ? (b.minZ - v.z) / dz : Infinity;
  d = Math.min(d, tx, tz);
  // Check the rear/front corners too.
  const r = right(h);
  for (const s of [-1, 1]) {
    const ox = v.x + r.x * s * (v.spec.width / 2);
    const oz = v.z + r.z * s * (v.spec.width / 2);
    d = Math.min(d, city.raycast(ox, oz, dx, dz, 12));
  }
  return d;
}

function cityOf(opt: DriveOptions): City {
  return opt.city;
}

/**
 * Whiskers: look ahead along the nose and 25 degrees either side. Brake if a
 * wall is inside stopping distance and steer away from the closer side.
 */
export function avoidWalls(city: City, v: VehicleState, input: VehicleInput): void {
  const vf = forwardSpeed(v);
  if (vf < 1.5) return;
  const reach = 5 + (vf * vf) / (2 * brakeDecel(v.spec) * 0.85) + v.spec.length / 2;
  const probe = (a: number) => {
    const h = v.heading + a;
    const dx = Math.sin(h);
    const dz = Math.cos(h);
    let d = city.raycast(v.x, v.z, dx, dz, reach);
    // World edges count as walls too.
    const b = city.bounds;
    const ex = v.x + dx * d;
    const ez = v.z + dz * d;
    if (ex < b.minX + 1 || ex > b.maxX - 1 || ez < b.minZ + 1 || ez > b.maxZ - 1) {
      const tx = dx > 0 ? (b.maxX - 1 - v.x) / dx : dx < 0 ? (b.minX + 1 - v.x) / dx : Infinity;
      const tz = dz > 0 ? (b.maxZ - 1 - v.z) / dz : dz < 0 ? (b.minZ + 1 - v.z) / dz : Infinity;
      d = Math.max(0, Math.min(d, tx, tz));
    }
    return d;
  };
  const mid = probe(0);
  const left = probe(0.45);
  const rightD = probe(-0.45);
  const stop = (vf * vf) / (2 * brakeDecel(v.spec) * 0.85) + v.spec.length / 2 + 2;
  if (mid < stop) input.throttle = Math.min(input.throttle, -1);
  // Steer away from a wall closing in beside the path (positive steer = right). A wall
  // running parallel to the road at a safe distance is ignored: judge by sideways gap.
  const sideGap = Math.min(left, rightD) * Math.sin(0.45);
  const tight = v.spec.width / 2 + 1.2;
  if (sideGap < tight && Math.min(left, rightD) < reach * 0.6) {
    const push = clamp((tight - sideGap) / tight, 0, 1);
    input.steer = clamp(input.steer + (left < rightD ? push : -push) * 0.8, -1, 1);
  }
}

/**
 * Highest speed at which the car stays on the ground over the crest ahead.
 * A convex road profile with radius R throws you off above sqrt(g * R).
 */
export function crestSpeed(city: City, v: VehicleState): number {
  const f = forward(v.heading);
  let limit = Infinity;
  for (const L of [8, 14, 22]) {
    const h0 = city.groundHeight(v.x, v.z);
    const h1 = city.groundHeight(v.x + f.x * L, v.z + f.z * L);
    const h2 = city.groundHeight(v.x + f.x * L * 2, v.z + f.z * L * 2);
    const curv = (h2 - 2 * h1 + h0) / (L * L);
    if (curv < -1e-4) limit = Math.min(limit, Math.sqrt((9.81 / -curv) * 0.8));
  }
  return Math.max(10, limit);
}

/** Point just outside a building's door (or inside, if `inside`). */
export function doorPoint(city: City, b: number, inside: boolean): { x: number; z: number } {
  const d = city.buildings[b].door;
  const f = forward(d.facing);
  const k = inside ? -(WALL + 1.2) : 1.4;
  return { x: d.x + f.x * k, z: d.z + f.z * k };
}

/**
 * Next waypoint for someone on foot going from (ax,az) to (bx,bz): straight if
 * the way is clear, through doors if either end is inside a building, and
 * otherwise along the sidewalk graph.
 */
export function footWaypoint(city: City, ax: number, az: number, bx: number, bz: number): { x: number; z: number } {
  const ba = city.buildingAt(ax, az);
  const bb = city.buildingAt(bx, bz);
  if (ba >= 0 && ba !== bb) {
    // Leave our building first: out of a back room through the doors, then the street door.
    const via = planWay(city, ba, ax, az, null);
    if (via) return via.through ? via : roomStep(city, ax, az, via.x, via.z);
    const inner = doorPoint(city, ba, true);
    const outer = doorPoint(city, ba, false);
    return dist(ax, az, inner.x, inner.z) > 1.2 && !city.lineOfSight(ax, az, outer.x, outer.z) ? inner : outer;
  }
  if (bb >= 0 && ba !== bb) {
    // Enter the target's building (once at the door, keep going in - no dithering in the doorway).
    const outer = doorPoint(city, bb, false);
    const d = city.buildings[bb].door;
    if (dist(ax, az, d.x, d.z) > 2.2 && dist(ax, az, outer.x, outer.z) > 1.5) {
      if (city.lineOfSight(ax, az, outer.x, outer.z)) return outer;
      return sidewalkStep(city, ax, az, outer.x, outer.z);
    }
    return doorPoint(city, bb, true);
  }
  if (ba >= 0 && ba === bb) return roomStep(city, ax, az, bx, bz);
  if (city.lineOfSight(ax, az, bx, bz)) return { x: bx, z: bz };
  return sidewalkStep(city, ax, az, bx, bz);
}

/** First solid (wall or furniture) a person walking from a to b would bump into, or null. */
function blockerOnFoot(city: City, ax: number, az: number, bx: number, bz: number): AABB | null {
  const r = 0.4;
  let best: AABB | null = null;
  let bestT = Infinity;
  const y = city.groundHeight(ax, az);
  city.forEachSolidNear((ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az) / 2 + 1, y + 0.2, y + 1.6, (s) => {
    const e: AABB = { minX: s.box.minX - r, maxX: s.box.maxX + r, minZ: s.box.minZ - r, maxZ: s.box.maxZ + r };
    const t = segmentVsAABB(ax, az, bx, bz, e);
    if (t >= 0 && t < 1 && t < bestT) {
      bestT = t;
      best = e;
    }
  });
  return best;
}

/**
 * Through a building's floor plan (floorPlan.ts): the next doorway to walk to from (ax, az) towards (bx, bz),
 * or towards the street door (`null` target), or null when both are in the same room.
 */
function planWay(city: City, bi: number, ax: number, az: number, to: { x: number; z: number } | null): { x: number; z: number; through: boolean } | null {
  const b = city.buildings[bi];
  if (b.plan.rooms.length < 2) return null;
  const f = b.frame;
  const au = (ax - f.ox) * f.ux + (az - f.oz) * f.uz;
  const ad = (ax - f.ox) * f.ix + (az - f.oz) * f.iz;
  const bu = to ? (to.x - f.ox) * f.ux + (to.z - f.oz) * f.uz : 0;
  const bd = to ? (to.x - f.ox) * f.ix + (to.z - f.oz) * f.iz : 0.6;
  const s = planStep(b.plan, au, ad, bu, bd);
  if (!s) return null;
  return { x: f.ox + f.ux * s.u + f.ix * s.d, z: f.oz + f.uz * s.u + f.iz * s.d, through: s.through };
}

/** Inside a room: walk straight if nothing's in the way, else around the nearest clear corner of what is. */
function roomStep(city: City, ax0: number, az0: number, bx0: number, bz0: number): { x: number; z: number } {
  // Another room of the same building: the doorway on the way there first.
  const bi = city.buildingAt(ax0, az0);
  const via = bi >= 0 ? planWay(city, bi, ax0, az0, { x: bx0, z: bz0 }) : null;
  if (via?.through) return via; // through the doorway
  const ax = ax0;
  const az = az0;
  const bx = via ? via.x : bx0;
  const bz = via ? via.z : bz0;
  const blk = blockerOnFoot(city, ax, az, bx, bz);
  if (!blk) return { x: bx, z: bz };
  const m = 0.5;
  const corners = [
    { x: blk.minX - m, z: blk.minZ - m }, { x: blk.maxX + m, z: blk.minZ - m },
    { x: blk.minX - m, z: blk.maxZ + m }, { x: blk.maxX + m, z: blk.maxZ + m },
  ];
  let best: { x: number; z: number } | null = null;
  let bestCost = Infinity;
  for (const c of corners) {
    if (dist(ax, az, c.x, c.z) < 0.3) continue;
    if (blockerOnFoot(city, ax, az, c.x, c.z)) continue;
    const cost = dist(ax, az, c.x, c.z) + dist(c.x, c.z, bx, bz);
    if (cost < bestCost) {
      bestCost = cost;
      best = c;
    }
  }
  return best ?? { x: bx, z: bz };
}

function sidewalkStep(city: City, ax: number, az: number, bx: number, bz: number): { x: number; z: number } {
  const g = city.peds;
  const a = g.nearest(ax, az);
  const b = g.nearest(bx, bz);
  const path = g.findPath(a, b);
  // Skip nodes we can already see past.
  for (let i = path.length - 1; i >= 0; i--) {
    const n = g.nodes[path[i]];
    if (city.lineOfSight(ax, az, n.x, n.z)) return { x: n.x, z: n.z };
  }
  const n = g.nodes[a];
  return { x: n.x, z: n.z };
}
