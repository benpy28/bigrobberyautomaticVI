import { describe, expect, it } from 'vitest';
import { City, lightStateAt, LIGHT_CYCLE } from '../src/world/city';
import { chooseNextNode, WaypointGraph } from '../src/world/graph';
import { createTrafficBrain, laneGeometry, spawnPose, stepTraffic } from '../src/ai/traffic';
import { createVehicle, stepVehicle } from '../src/vehicle/vehicle';
import { Rng } from '../src/core/rng';
import type { AiContext } from '../src/ai/context';
import { right } from '../src/core/math';

const city = new City(1337);
const DT = 1 / 60;

function ctxFor(vehicles: ReturnType<typeof createVehicle>[], time = 0): AiContext {
  return {
    city, time, rng: new Rng(4), vehicles, peds: [],
    player: { x: 1e5, z: 1e5, vx: 0, vz: 0, heading: 0, vehicleId: null, onFoot: true, alive: true },
  };
}

describe('waypoint graph routing', () => {
  it('finds the shortest path on a small hand-built graph', () => {
    const g = new WaypointGraph();
    const a = g.addNode(0, 0);
    const b = g.addNode(10, 0);
    const c = g.addNode(10, 10);
    const d = g.addNode(0, 10);
    const e = g.addNode(20, 10);
    g.addEdge(a, b);
    g.addEdge(b, c);
    g.addEdge(c, e);
    g.addEdge(a, d);
    g.addEdge(d, c);
    expect(g.findPath(a, e)).toHaveLength(4);
    expect(g.pathLength(g.findPath(a, e))).toBeCloseTo(30);
    expect(g.findPath(a, a)).toEqual([a]);
    const lonely = g.addNode(99, 99);
    expect(g.findPath(a, lonely)).toEqual([]);
  });

  it('every intersection in the city can reach every other, via manhattan-optimal routes', () => {
    const t = city.traffic;
    const corner0 = city.nodeAt[16][8];
    const last = city.roadsX.length - 1;
    const corner1 = city.nodeAt[last][last];
    const path = t.findPath(corner0, corner1);
    expect(path[0]).toBe(corner0);
    expect(path[path.length - 1]).toBe(corner1);
    const n0 = t.nodes[corner0];
    const n1 = t.nodes[corner1];
    expect(t.pathLength(path)).toBeCloseTo(Math.abs(n1.x - n0.x) + Math.abs(n1.z - n0.z), 6);
    // Consecutive path nodes are connected.
    for (let i = 1; i < path.length; i++) expect(t.neighbours(path[i - 1])).toContain(path[i]);
    // Spot-check reachability from the centre.
    const mid = city.nodeAt[20][12];
    // (Junctions inside a park or lake have no roads left and are skipped.)
    for (const n of t.nodes) if (t.neighbours(n.id).length) expect(t.findPath(mid, n.id).length).toBeGreaterThan(0);
  });

  it('chooseNextNode never U-turns unless at a dead end', () => {
    const t = city.traffic;
    const at = city.nodeAt[19][11];
    const from = city.nodeAt[18][11];
    for (let r = 0; r < 1; r += 0.05) expect(chooseNextNode(t, from, at, r)).not.toBe(from);
    const g = new WaypointGraph();
    const a = g.addNode(0, 0);
    const b = g.addNode(1, 0);
    g.addEdge(a, b);
    expect(chooseNextNode(g, a, b, 0.5)).toBe(a);
  });

  it('lanes are on the right-hand side of the direction of travel', () => {
    const a = city.nodeAt[18][10];
    const b = city.nodeAt[18][11]; // north (+z)
    const g = laneGeometry(city, a, b);
    const r = right(Math.atan2(g.dx, g.dz));
    const na = city.traffic.nodes[a];
    expect((g.x0 - na.x) * r.x + (g.z0 - na.z) * r.z).toBeCloseTo(g.lane);
    // Opposite directions use opposite lanes.
    const back = laneGeometry(city, b, a);
    expect(Math.sign(back.x0 - na.x)).toBe(-Math.sign(g.x0 - na.x));
  });
});

describe('traffic light timing', () => {
  it('never shows green on both axes at once', () => {
    for (let t = 0; t < LIGHT_CYCLE * 2; t += 0.1) {
      const x = lightStateAt(t, 'x');
      const z = lightStateAt(t, 'z');
      expect(x === 'green' && z === 'green').toBe(false);
    }
  });
});

describe('ambient traffic driving', () => {
  it('a car follows the road network through several intersections without leaving the road', () => {
    const a = city.nodeAt[19][11];
    const b = city.nodeAt[20][11];
    const pose = spawnPose(city, a, b, 0.3);
    const v = createVehicle(1, 'compact', pose.x, pose.z, pose.heading);
    v.driver = 'npc';
    const brain = createTrafficBrain(1, a, b);
    const visited = new Set<number>([a]);
    let offRoad = 0;
    const steps = 60 * 90;
    for (let i = 0; i < steps; i++) {
      const input = stepTraffic(brain, v, ctxFor([v], i * DT), DT);
      stepVehicle(v, input, DT, city);
      visited.add(brain.from);
      if (!city.isOnRoad(v.x, v.z)) offRoad++;
      expect(v.alive).toBe(true);
    }
    expect(visited.size).toBeGreaterThanOrEqual(4);
    expect(offRoad / steps).toBeLessThan(0.02);
    expect(v.health).toBeGreaterThan(v.spec.maxHealth * 0.9);
  });

  it('stops for a red light', () => {
    const a = city.nodeAt[19][11];
    const b = city.nodeAt[19][12]; // travelling along z
    // Find a time where the light for z-travel into b is red for a long while.
    let t0 = 0;
    while (!(city.lightState(b, 'z', t0) === 'red' && city.lightState(b, 'z', t0 + 9) === 'red')) t0 += 0.25;
    const pose = spawnPose(city, a, b, 0.2);
    const v = createVehicle(1, 'compact', pose.x, pose.z, pose.heading);
    v.driver = 'npc';
    const brain = createTrafficBrain(1, a, b);
    for (let i = 0; i < 60 * 9; i++) {
      stepVehicle(v, stepTraffic(brain, v, ctxFor([v], t0 + i * DT), DT), DT, city);
    }
    const g = laneGeometry(city, a, b);
    const along = (v.x - g.x0) * g.dx + (v.z - g.z0) * g.dz;
    expect(brain.from).toBe(a);
    expect(Math.hypot(v.vx, v.vz)).toBeLessThan(0.6);
    expect(along).toBeLessThan(g.len - g.crossHalf);
    expect(brain.brakingFor).toBe('light');
  });

  it('brakes for a stopped car ahead instead of rear-ending it', () => {
    const a = city.nodeAt[17][10];
    const b = city.nodeAt[17][11];
    const p1 = spawnPose(city, a, b, 0.15);
    const p2 = spawnPose(city, a, b, 0.6);
    const follower = createVehicle(1, 'compact', p1.x, p1.z, p1.heading);
    const blocker = createVehicle(2, 'van', p2.x, p2.z, p2.heading);
    follower.driver = 'npc';
    const brain = createTrafficBrain(1, a, b);
    let t = 0;
    while (city.lightState(b, 'z', t) !== 'green') t += 0.25;
    for (let i = 0; i < 60 * 8; i++) {
      stepVehicle(follower, stepTraffic(brain, follower, ctxFor([follower, blocker], t + i * DT), DT), DT, city);
      stepVehicle(blocker, { throttle: 0, steer: 0, handbrake: true, boost: false }, DT, city);
    }
    expect(follower.impact).toBe(0);
    expect(follower.health).toBe(follower.spec.maxHealth);
    expect(Math.hypot(blocker.x - follower.x, blocker.z - follower.z)).toBeGreaterThan(4);
  });
});
