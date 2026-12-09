import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { createTrafficBrain, spawnPose, stepTraffic, type TrafficBrain } from '../src/ai/traffic';
import { createVehicle, stepVehicle, type VehicleState } from '../src/vehicle/vehicle';
import type { VehicleKind } from '../src/vehicle/specs';
import { wrapAngle } from '../src/core/math';
import { Rng } from '../src/core/rng';
import type { AiContext } from '../src/ai/context';
import { roadPath } from '../src/ai/navigation';

/**
 * Roundabouts (roadPlan.ts ROUNDABOUTS): a one-way ring round a kerbed, planted island, no lights.
 * Traffic goes round with the island on the driver's left (ring angle increasing), gives way to
 * cars already on the ring, and leaves by whichever arm it picks.
 */
const city = new City(1337);
const DT = 1 / 60;
const nobody = { x: 1e5, z: 1e5, vx: 0, vz: 0, heading: 0, vehicleId: null, onFoot: true, alive: true };

describe('roundabout layout', () => {
  it('five roundabouts, each a one-way ring of 8 nodes with four arms and no lights', () => {
    expect(city.roundabouts.length).toBe(5);
    for (const rb of city.roundabouts) {
      expect(rb.nodes.length).toBe(8);
      for (let k = 0; k < 8; k++) {
        const a = rb.nodes[k];
        const b = rb.nodes[(k + 1) % 8];
        expect(city.traffic.hasEdge(a, b)).toBe(true);
        expect(city.traffic.hasEdge(b, a)).toBe(false); // one way round
        expect(city.hasLights(a)).toBe(false);
        for (const t of [0, 7, 19, 33]) expect(city.lightState(a, 'z', t)).toBe('green');
      }
      expect(rb.arms.filter((a) => a >= 0).length).toBe(4);
      // The old junction is gone from the graph.
      expect(city.traffic.neighbours(city.nodeAt[rb.i][rb.j]).length).toBe(0);
      // Island: kerbed (raised) and not road; the ring is road; the monument is a solid.
      expect(city.raisedAt(rb.x + 3, rb.z + 2)).toBe(true);
      expect(city.isOnRoad(rb.x + 3, rb.z + 2)).toBe(false);
      expect(city.groundKind(rb.x + 3, rb.z + 2)).toBe('grass');
      expect(city.isOnRoad(rb.x + rb.ring, rb.z)).toBe(true);
      expect(city.raisedAt(rb.x, rb.z + rb.ring)).toBe(false);
      expect(city.solids.some((s) => s.box.minX < rb.x && s.box.maxX > rb.x && s.box.minZ < rb.z && s.box.maxZ > rb.z && s.kind === 'wall')).toBe(true);
      // No signal heads on or into a roundabout.
      expect(city.signals().some((s) => Math.hypot(s.x - rb.x, s.z - rb.z) < rb.outer + 4)).toBe(false);
    }
  });

  it('police routing goes round the ring the right way', () => {
    const rb = city.roundabouts[0];
    const g = city.traffic;
    // From the south arm's junction to the east arm's: a left turn, three quarters of the way round
    // (S, SW, W, NW, N, NE, E). The turn penalty doesn't count the ring's bends, so it isn't avoided.
    const path = roadPath(city, rb.arms[2], -1, rb.arms[1]);
    const ring = path.filter((n) => city.ringOf[n] >= 0);
    expect(ring.length).toBe(7);
    for (let i = 1; i < ring.length; i++) {
      const a = g.nodes[ring[i - 1]];
      const b = g.nodes[ring[i]];
      expect(wrapAngle(Math.atan2(b.x - rb.x, b.z - rb.z) - Math.atan2(a.x - rb.x, a.z - rb.z))).toBeGreaterThan(0);
    }
  });
});

interface Car {
  v: VehicleState;
  brain: TrafficBrain;
  /** Ring angle seen last step, and how far round it has gone (rad). */
  lastA: number;
  round: number;
  backwards: number;
  inIsland: number;
  exits: number;
  wasOn: boolean;
  yielded: boolean;
}

/** Cars on the arms of roundabout `ri` heading in; returns them after `secs` of driving. */
function run(ri: number, kinds: VehicleKind[], secs: number, seed = 3, spacing = 0.3) {
  const rb = city.roundabouts[ri];
  const cars: Car[] = [];
  kinds.forEach((kind, i) => {
    const m = i % 4;
    const G = rb.arms[m];
    const P = rb.nodes[m * 2];
    const back = Math.floor(i / 4);
    const p = spawnPose(city, G, P, Math.max(0.05, 0.55 - back * spacing));
    const v = createVehicle(i + 1, kind, p.x, p.z, p.heading);
    v.driver = 'npc';
    cars.push({ v, brain: createTrafficBrain(i + 1, G, P), lastA: Math.atan2(v.x - rb.x, v.z - rb.z), round: 0, backwards: 0, inIsland: 0, exits: 0, wasOn: false, yielded: false });
  });
  const rng = new Rng(seed);
  const vehicles = cars.map((c) => c.v);
  let minGap = Infinity;
  for (let s = 0; s < secs / DT; s++) {
    const ctx: AiContext = { city, time: s * DT, rng, vehicles, peds: [], player: nobody };
    for (const c of cars) {
      stepVehicle(c.v, stepTraffic(c.brain, c.v, ctx, DT), DT, city);
      if (c.brain.brakingFor === 'yield') c.yielded = true;
      const d = Math.hypot(c.v.x - rb.x, c.v.z - rb.z);
      const a = Math.atan2(c.v.x - rb.x, c.v.z - rb.z);
      const on = d < rb.outer;
      if (on && c.wasOn) {
        const da = wrapAngle(a - c.lastA);
        c.round += da;
        if (da < -0.002 && Math.hypot(c.v.vx, c.v.vz) > 0.5) c.backwards += DT;
      }
      if (!on && c.wasOn) c.exits++;
      if (d < rb.island + 0.3) c.inIsland += DT;
      c.wasOn = on;
      c.lastA = a;
    }
    for (let i = 0; i < cars.length; i++)
      for (let j = i + 1; j < cars.length; j++) minGap = Math.min(minGap, Math.hypot(cars[i].v.x - cars[j].v.x, cars[i].v.z - cars[j].v.z));
  }
  return { rb, cars, minGap };
}

describe('roundabout traffic', () => {
  it('a lone car from each arm goes round with the island on its left and leaves', () => {
    for (let ri = 0; ri < city.roundabouts.length; ri++) {
      for (let m = 0; m < 4; m++) {
        const rb = city.roundabouts[ri];
        const solo = runSolo(ri, m, 'compact');
        expect(solo.round, `${rb.name} arm ${m}`).toBeGreaterThan(0.3);
        expect(solo.backwards).toBe(0);
        expect(solo.inIsland).toBe(0);
        expect(solo.exits, `${rb.name} arm ${m}`).toBeGreaterThanOrEqual(1);
        expect(solo.hurt).toBe(false);
      }
    }
  });

  it('a car coming in gives way to one already on the ring', () => {
    for (let ri = 0; ri < city.roundabouts.length; ri++) {
      const rb = city.roundabouts[ri];
      for (let m = 0; m < 4; m++) {
        const r = giveWay(ri, m);
        expect(r.yielded, `${rb.name} arm ${m}`).toBe(true);
        // When it pulled onto the ring the other car had gone by (not still coming at it).
        expect(r.relAtEntry, `${rb.name} arm ${m}`).toBeGreaterThan(0.25);
        expect(r.minGap).toBeGreaterThan(3);
      }
    }
  });

  it('cars coming in from every arm at once all get through without touching', () => {
    const kinds: VehicleKind[] = [];
    for (let i = 0; i < 16; i++) kinds.push((['compact', 'sedan', 'taxi', 'van'] as VehicleKind[])[i % 4]);
    const { cars, minGap } = run(2, kinds, 90, 5, 0.22);
    // Every car got through the roundabout (none stuck, none circling for good)...
    for (const c of cars) expect(c.exits, `car ${c.v.id}`).toBeGreaterThanOrEqual(1);
    // ...nobody drove round the wrong way or over the island, and nobody hit anybody.
    for (const c of cars) {
      expect(c.backwards).toBeLessThan(0.3);
      expect(c.inIsland).toBe(0);
    }
    expect(minGap).toBeGreaterThan(2.2);
  });
});

/** One car on arm m of roundabout ri, alone: drives 40 s. */
function runSolo(ri: number, m: number, kind: VehicleKind) {
  const rb = city.roundabouts[ri];
  const G = rb.arms[m];
  const P = rb.nodes[m * 2];
  const p = spawnPose(city, G, P, 0.5);
  const v = createVehicle(1, kind, p.x, p.z, p.heading);
  v.driver = 'npc';
  const health = v.health;
  const brain = createTrafficBrain(1, G, P);
  const rng = new Rng(11 + m);
  let round = 0;
  let backwards = 0;
  let inIsland = 0;
  let exits = 0;
  let wasOn = false;
  let lastA = 0;
  for (let s = 0; s < 40 / DT; s++) {
    const ctx: AiContext = { city, time: s * DT, rng, vehicles: [v], peds: [], player: nobody };
    stepVehicle(v, stepTraffic(brain, v, ctx, DT), DT, city);
    const d = Math.hypot(v.x - rb.x, v.z - rb.z);
    const a = Math.atan2(v.x - rb.x, v.z - rb.z);
    const on = d < rb.outer;
    if (on && wasOn) {
      const da = wrapAngle(a - lastA);
      if (exits === 0) round += da;
      if (da < -0.002 && Math.hypot(v.vx, v.vz) > 0.5) backwards += DT;
    }
    if (!on && wasOn) exits++;
    if (d < rb.island + 0.3) inIsland += DT;
    wasOn = on;
    lastA = a;
  }
  return { round, backwards, inIsland, exits, hurt: v.health !== health };
}

/**
 * A car already going round, a quarter of the ring short of where arm m joins at speed, and a car
 * on arm m coming up to the give-way line: it waits, and pulls on behind.
 */
function giveWay(ri: number, m: number) {
  const rb = city.roundabouts[ri];
  const G = rb.arms[m];
  const P = rb.nodes[m * 2];
  const p = spawnPose(city, G, P, 0.62);
  const inCar = createVehicle(1, 'sedan', p.x, p.z, p.heading);
  inCar.driver = 'npc';
  const inBrain = createTrafficBrain(1, G, P);
  // On the ring, on the stretch before the one the arm joins.
  const k = (m * 2 + 7) % 8;
  const a0 = (k * Math.PI) / 4 + 0.15;
  const ringCar = createVehicle(2, 'sedan', rb.x + Math.sin(a0) * rb.ring, rb.z + Math.cos(a0) * rb.ring, a0 + Math.PI / 2);
  ringCar.vx = Math.cos(a0) * 7;
  ringCar.vz = -Math.sin(a0) * 7;
  ringCar.driver = 'npc';
  const ringBrain = createTrafficBrain(2, rb.nodes[k], rb.nodes[(k + 1) % 8]);
  ringBrain.next = rb.nodes[(k + 2) % 8]; // carries on round
  const rng = new Rng(2);
  let yielded = false;
  let relAtEntry = NaN;
  let minGap = Infinity;
  const mergeA = city.laneSpec(G, P)!.mergeA;
  for (let s = 0; s < 20 / DT; s++) {
    const ctx: AiContext = { city, time: s * DT, rng, vehicles: [inCar, ringCar], peds: [], player: nobody };
    stepVehicle(inCar, stepTraffic(inBrain, inCar, ctx, DT), DT, city);
    stepVehicle(ringCar, stepTraffic(ringBrain, ringCar, ctx, DT), DT, city);
    if (inBrain.brakingFor === 'yield') yielded = true;
    if (Number.isNaN(relAtEntry) && Math.hypot(inCar.x - rb.x, inCar.z - rb.z) < rb.outer - 1) relAtEntry = wrapAngle(Math.atan2(ringCar.x - rb.x, ringCar.z - rb.z) - mergeA);
    minGap = Math.min(minGap, Math.hypot(inCar.x - ringCar.x, inCar.z - ringCar.z));
  }
  return { yielded, relAtEntry, minGap };
}
