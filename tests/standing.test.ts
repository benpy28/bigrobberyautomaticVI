import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { createTrafficBrain, laneGeometry, PERSON_BODY, spawnPose, stepTraffic } from '../src/ai/traffic';
import { createVehicle, stepVehicle, VehicleState } from '../src/vehicle/vehicle';
import { Rng } from '../src/core/rng';
import type { AiContext } from '../src/ai/context';
import type { PedState } from '../src/ai/peds';

/** Traffic and someone standing still in the road: wait a moment, honk, then go round them slowly. */
const city = new City(1337);
const DT = 1 / 60;

/** A moment when the light for z-travel into junction b is green and stays so for a while. */
function green(b: number): number {
  let t = 0;
  while (!(city.lightState(b, 'z', t) === 'green' && city.lightState(b, 'z', t + 25) === 'green')) t += 0.25;
  return t;
}

/** Distance from a point to a vehicle's footprint (0 inside it). */
function clearance(v: VehicleState, x: number, z: number): number {
  const s = Math.sin(v.heading);
  const c = Math.cos(v.heading);
  const rx = x - v.x;
  const rz = z - v.z;
  const fd = Math.abs(rx * s + rz * c) - v.spec.length / 2;
  const ld = Math.abs(-rx * c + rz * s) - v.spec.width / 2;
  return Math.hypot(Math.max(0, fd), Math.max(0, ld));
}

const ped = (id: number, x: number, z: number): PedState => ({ id, x, z, y: 0, vx: 0, vz: 0, alive: true, heading: 0 }) as unknown as PedState;

interface Person {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/**
 * A car driving up a long street towards someone in its lane. `move` sets where the person is at time t
 * (and their velocity); `player` says whether it's the player on foot or a pedestrian.
 */
function approach(seconds: number, at: number, player: boolean, move: (p: Person, t: number) => void, others: VehicleState[] = []) {
  const a = city.nodeAt[17][10];
  const b = city.nodeAt[17][11];
  const g = laneGeometry(city, a, b);
  const p0 = spawnPose(city, a, b, 0.1);
  const car = createVehicle(1, 'compact', p0.x, p0.z, p0.heading);
  car.driver = 'npc';
  const brain = createTrafficBrain(1, a, b);
  const pp = spawnPose(city, a, b, at);
  const person: Person = { x: pp.x, z: pp.z, vx: 0, vz: 0 };
  const pd = ped(500, pp.x, pp.z);
  const t0 = green(b);
  let minGap = Infinity;
  let passedAt = -1;
  let honks = 0;
  let edged = false;
  for (let i = 0; i < seconds / DT; i++) {
    const t = i * DT;
    move(person, t);
    pd.x = person.x;
    pd.z = person.z;
    pd.vx = person.vx;
    pd.vz = person.vz;
    const ctx: AiContext = {
      city, time: t0 + t, rng: new Rng(4), vehicles: [car, ...others], peds: player ? [] : [pd],
      player: player
        ? { x: person.x, z: person.z, vx: person.vx, vz: person.vz, heading: 0, vehicleId: null, onFoot: true, alive: true }
        : { x: 1e5, z: 1e5, vx: 0, vz: 0, heading: 0, vehicleId: null, onFoot: true, alive: true },
    };
    stepVehicle(car, stepTraffic(brain, car, ctx, DT), DT, city);
    for (const o of others) stepVehicle(o, { throttle: 0, steer: 0, handbrake: true, boost: false }, DT, city);
    if (brain.honked) honks++;
    if (brain.edge) edged = true;
    minGap = Math.min(minGap, clearance(car, person.x, person.z) - PERSON_BODY);
    const along = (car.x - g.x0) * g.dx + (car.z - g.z0) * g.dz;
    const pAlong = (person.x - g.x0) * g.dx + (person.z - g.z0) * g.dz;
    if (passedAt < 0 && along - car.spec.length / 2 > pAlong + 1) passedAt = t;
  }
  return { car, brain, minGap, passedAt, honks, edged, g };
}

describe('traffic and someone standing in the road', () => {
  it('the player standing in the lane: a honk, then the car edges round within ~10 s and never touches them', () => {
    const r = approach(30, 0.45, true, () => {});
    expect(r.honks).toBeGreaterThanOrEqual(1);
    expect(r.edged).toBe(true);
    expect(r.passedAt).toBeGreaterThan(0);
    // Driving up and stopping takes ~5 s; then the wait (3.5 s) and round at walking pace: about 10 s stopped.
    expect(r.passedAt).toBeLessThan(16);
    // A safe gap from the body all the way past (about PERSON_GAP).
    expect(r.minGap).toBeGreaterThan(0.9);
  });

  it('it waits a moment first: no going round in the first few seconds stopped', () => {
    let firstEdge = -1;
    let stoppedAt = -1;
    const a = city.nodeAt[17][10];
    const b = city.nodeAt[17][11];
    const p0 = spawnPose(city, a, b, 0.1);
    const pp = spawnPose(city, a, b, 0.45);
    const car = createVehicle(1, 'compact', p0.x, p0.z, p0.heading);
    car.driver = 'npc';
    const brain = createTrafficBrain(1, a, b);
    const t0 = green(b);
    for (let i = 0; i < 20 / DT; i++) {
      const ctx: AiContext = { city, time: t0 + i * DT, rng: new Rng(4), vehicles: [car], peds: [], player: { x: pp.x, z: pp.z, vx: 0, vz: 0, heading: 0, vehicleId: null, onFoot: true, alive: true } };
      stepVehicle(car, stepTraffic(brain, car, ctx, DT), DT, city);
      if (stoppedAt < 0 && Math.hypot(car.vx, car.vz) < 0.3 && i > 30) stoppedAt = i * DT;
      if (firstEdge < 0 && brain.edge) firstEdge = i * DT;
    }
    expect(stoppedAt).toBeGreaterThan(0);
    expect(firstEdge - stoppedAt).toBeGreaterThan(3);
    expect(firstEdge - stoppedAt).toBeLessThan(6);
  });

  it('a pedestrian standing in the road is gone round too', () => {
    const r = approach(30, 0.45, false, () => {});
    expect(r.passedAt).toBeGreaterThan(0);
    expect(r.passedAt).toBeLessThan(16);
    expect(r.minGap).toBeGreaterThan(0.9);
  });

  it('someone walking across (back and forth in the lane) is waited for, not driven round', () => {
    const a = city.nodeAt[17][10];
    const b = city.nodeAt[17][11];
    const g = laneGeometry(city, a, b);
    const pp = spawnPose(city, a, b, 0.45);
    // right() of the lane: (-dz, dx). Pacing 1.3 m/s from one side of the lane to the other.
    const rx = -g.dz;
    const rz = g.dx;
    for (const player of [false, true]) {
      const r = approach(25, 0.45, player, (p, t) => {
        const ph = (t * 1.3) % 6;
        const lat = ph < 3 ? ph - 1.5 : 4.5 - ph;
        const dir = ph < 3 ? 1 : -1;
        p.x = pp.x + rx * lat;
        p.z = pp.z + rz * lat;
        p.vx = rx * 1.3 * dir;
        p.vz = rz * 1.3 * dir;
      });
      expect(r.edged, `player ${player}`).toBe(false);
      expect(r.passedAt, `player ${player}`).toBe(-1);
      expect(r.minGap, `player ${player}`).toBeGreaterThan(0.9);
    }
  });

  it("doesn't pull out round them while the other side is blocked (a parked car there), and never touches them", () => {
    const a = city.nodeAt[17][10];
    const b = city.nodeAt[17][11];
    const g = laneGeometry(city, a, b);
    // The person stands in the middle of the lane; a parked car across the centre line beside them, and the
    // kerb side is lined with one too, so there's no way round either side.
    const pp = spawnPose(city, a, b, 0.45);
    const left = createVehicle(2, 'sedan', pp.x + g.dz * 2.6, pp.z - g.dx * 2.6, Math.atan2(g.dx, g.dz));
    const kerb = createVehicle(3, 'sedan', pp.x - g.dz * 2.6, pp.z + g.dx * 2.6, Math.atan2(g.dx, g.dz));
    left.driver = 'none';
    kerb.driver = 'none';
    const r = approach(20, 0.45, true, () => {}, [left, kerb]);
    expect(r.passedAt).toBe(-1);
    expect(r.minGap).toBeGreaterThan(0.9);
  });

  it('a police car on patrol goes round them too (it sat there for good, and the street backed up behind it)', () => {
    const a = city.nodeAt[17][10];
    const b = city.nodeAt[17][11];
    const p0 = spawnPose(city, a, b, 0.1);
    const pp = spawnPose(city, a, b, 0.45);
    const car = createVehicle(1, 'cruiser', p0.x, p0.z, p0.heading);
    car.driver = 'police';
    const brain = createTrafficBrain(1, a, b);
    const t0 = green(b);
    let edged = false;
    let minGap = Infinity;
    for (let i = 0; i < 20 / DT; i++) {
      const ctx: AiContext = { city, time: t0 + i * DT, rng: new Rng(4), vehicles: [car], peds: [], player: { x: pp.x, z: pp.z, vx: 0, vz: 0, heading: 0, vehicleId: null, onFoot: true, alive: true } };
      stepVehicle(car, stepTraffic(brain, car, ctx, DT), DT, city);
      if (brain.edge) edged = true;
      minGap = Math.min(minGap, Math.hypot(car.x - pp.x, car.z - pp.z) - car.spec.width / 2);
    }
    expect(edged).toBe(true);
    const g = laneGeometry(city, a, b);
    // Past them, without touching them.
    expect((car.x - pp.x) * g.dx + (car.z - pp.z) * g.dz).toBeGreaterThan(car.spec.length / 2);
    expect(minGap).toBeGreaterThan(0.5);
  });
});
