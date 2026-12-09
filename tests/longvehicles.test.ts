import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { createTrafficBrain, laneGeometry, spawnPose, stepTraffic } from '../src/ai/traffic';
import { createVehicle, stepVehicle, type VehicleState } from '../src/vehicle/vehicle';
import type { VehicleKind } from '../src/vehicle/specs';
import { wrapAngle } from '../src/core/math';
import { Rng } from '../src/core/rng';
import type { AiContext } from '../src/ai/context';

/**
 * Turning through junctions on the city's 14 m side streets, buses and lorries included: every
 * vehicle keeps to its own half of the street it turns into. (A bus swung right across it on a
 * right turn, and every car cut its left turns into the lane of cars waiting at the line: they met
 * nose to nose and wedged against each other or the parked cars for 40-80 s.)
 */
const city = new City(1337);
const DT = 1 / 60;

/** A long green for travel along `axis` into junction b. */
function green(b: number, axis: 'x' | 'z' | 'd'): number {
  let t = 0;
  while (!(city.lightState(b, axis, t) === 'green' && city.lightState(b, axis, t + 30) === 'green')) t += 0.25;
  return t;
}

/** The neighbour of b that is a right (side -1) or left (side 1) turn coming from a. */
function turnAt(a: number, b: number, side: number): number {
  const n = city.traffic.nodes;
  const h = Math.atan2(n[b].x - n[a].x, n[b].z - n[a].z);
  for (const k of city.traffic.neighbours(b)) {
    const d = wrapAngle(Math.atan2(n[k].x - n[b].x, n[k].z - n[b].z) - h);
    if (side * d > 1 && side * d < 2) return k;
  }
  return -1;
}

/** How far the footprint reaches to the left of g's lane line (m, negative; the centre line is at -g.lane). */
function leftmost(v: VehicleState, g: ReturnType<typeof laneGeometry>): number {
  const s = Math.sin(v.heading);
  const c = Math.cos(v.heading);
  const hl = v.spec.length / 2;
  const hw = v.spec.width / 2;
  let m = Infinity;
  for (const [a, b] of [[hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw]]) {
    // forward (s, c), right (-c, s)
    const x = v.x + s * a - c * b;
    const z = v.z + c * a + s * b;
    m = Math.min(m, -(x - g.x0) * g.dz + (z - g.z0) * g.dx);
  }
  return m;
}

const nobody = { x: 1e5, z: 1e5, vx: 0, vz: 0, heading: 0, vehicleId: null, onFoot: true, alive: true };

/** Side streets both ways at junction (237, 5), coming up to it from the south. */
const junction = city.traffic.nodes.reduce((best, n) => (Math.hypot(n.x - 237, n.z - 5) < Math.hypot(best.x - 237, best.z - 5) ? n : best)).id;
const fromSouth = city.traffic.neighbours(junction).find((k) => city.traffic.nodes[k].z < city.traffic.nodes[junction].z - 10)!;

function turn(kind: VehicleKind, side: number) {
  const a = fromSouth;
  const b = junction;
  const c = turnAt(a, b, side);
  const g1 = laneGeometry(city, a, b);
  const g2 = laneGeometry(city, b, c);
  // Pulling away from the stop line.
  const p = spawnPose(city, a, b, (g1.len - g1.crossHalf - 2 - 6) / g1.len);
  const v = createVehicle(1, kind, p.x, p.z, p.heading);
  v.driver = 'npc';
  const brain = createTrafficBrain(1, a, b);
  brain.next = c;
  const t0 = green(b, g1.axis);
  let worst = Infinity;
  let settledAt = -1;
  const health = v.health;
  for (let i = 0; i < 20 / DT; i++) {
    const ctx: AiContext = { city, time: t0 + i * DT, rng: new Rng(4), vehicles: [v], peds: [], player: nobody };
    stepVehicle(v, stepTraffic(brain, v, ctx, DT), DT, city);
    const along = (v.x - g2.x0) * g2.dx + (v.z - g2.z0) * g2.dz;
    // Once all of it is out of the junction box, in the street it turned into.
    if (along - v.spec.length / 2 > g1.roadHalf + 1 && along < 60) worst = Math.min(worst, leftmost(v, g2));
    const lat = -(v.x - g2.x0) * g2.dz + (v.z - g2.z0) * g2.dx;
    if (settledAt < 0 && along > g1.roadHalf && Math.abs(lat) < 0.6 && Math.abs(wrapAngle(v.heading - Math.atan2(g2.dx, g2.dz))) < 0.06) settledAt = along;
  }
  return { worst, settledAt, g2, hurt: health - v.health };
}

describe('turning at a junction of two side streets', () => {
  for (const kind of ['compact', 'sedan', 'limo', 'boxtruck', 'truck', 'garbage', 'bus'] as VehicleKind[]) {
    for (const side of [-1, 1]) {
      it(`a ${kind} turning ${side < 0 ? 'right' : 'left'} keeps to its own half of the street it turns into`, () => {
        const r = turn(kind, side);
        // Never over the centre line (it was up to 7 m over: a bus on a right turn reached the far kerb).
        expect(r.worst).toBeGreaterThan(-r.g2.lane);
        // And straight in its lane soon after.
        expect(r.settledAt).toBeGreaterThan(0);
        expect(r.settledAt).toBeLessThan(35);
        expect(r.hurt).toBe(0);
      });
    }
  }
});

describe('a parked car beside the lane', () => {
  it("doesn't stop a van that's just out of a turn and still a little crooked", () => {
    // East from the junction (the van came round the corner): it's 0.7 m off its lane line towards
    // the centre and pointing 0.17 rad towards the kerb, with a car parked at the kerb 6.4 m ahead.
    const b = junction;
    const c = turnAt(fromSouth, b, 1);
    const g = laneGeometry(city, b, c);
    const h = Math.atan2(g.dx, g.dz);
    // right() of the lane is (-dz, dx); the kerb side is to the right.
    const at = (along: number, lat: number) => ({ x: g.x0 + g.dx * along - g.dz * lat, z: g.z0 + g.dz * along + g.dx * lat });
    const p = at(g.roadHalf + 4, -0.7);
    const van = createVehicle(1, 'armored', p.x, p.z, h - 0.17);
    van.driver = 'npc';
    const q = at(g.roadHalf + 4 + 6.4, 2.5);
    const parked = createVehicle(2, 'offroad', q.x, q.z, h);
    parked.driver = 'none';
    const brain = createTrafficBrain(1, b, c);
    const t0 = green(c, g.axis);
    let stoppedFor = 0;
    for (let i = 0; i < 8 / DT; i++) {
      const ctx: AiContext = { city, time: t0 + i * DT, rng: new Rng(4), vehicles: [van, parked], peds: [], player: nobody };
      stepVehicle(van, stepTraffic(brain, van, ctx, DT), DT, city);
      if (brain.brakingFor === 'obstacle' && brain.blockerId === 2) stoppedFor += DT;
    }
    expect(stoppedFor).toBe(0);
    // Past it, and it never touched it.
    expect((van.x - parked.x) * g.dx + (van.z - parked.z) * g.dz).toBeGreaterThan(5);
    expect(parked.health).toBe(parked.spec.maxHealth);
  });
});
