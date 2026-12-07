import { describe, expect, it } from 'vitest';
import { emptyInput } from '../src/core/input';
import { Simulation } from '../src/game/simulation';
import { collideVehicles, createVehicle, speed, stepVehicle, type VehicleState } from '../src/vehicle/vehicle';
import { SPECS, type VehicleKind } from '../src/vehicle/specs';
import { canRoll, rolledBody, rollPose, tipOverRate } from '../src/vehicle/rollover';
import type { City } from '../src/world/city';

const DT = 1 / 60;

function flat(raised: (x: number, z: number) => boolean = () => false): City {
  return {
    grip: 1,
    wetness: 0,
    surfaceKind: () => 'asphalt',
    raisedAt: raised,
    gradient: () => ({ gx: 0, gz: 0 }),
    groundHeight: () => 0,
    surfaceAt: () => 0,
    clampToBounds: (x: number, z: number) => ({ x, z, hitX: false, hitZ: false }),
    forEachSolidNear: () => {},
  } as unknown as City;
}

const coast = { throttle: 0, steer: 0, handbrake: false, boost: false };

/** `striker` drives into the left side of a parked `target` (heading +Z) at `kmh`. */
function tBone(target: VehicleKind, striker: VehicleKind, kmh: number): VehicleState {
  const city = flat();
  const t = createVehicle(1, target, 0, 0, 0);
  t.driver = 'npc';
  const s = createVehicle(2, striker, SPECS[target].width / 2 + SPECS[striker].length / 2 + 0.3, 0, -Math.PI / 2);
  s.driver = 'npc';
  s.vx = -kmh / 3.6;
  for (let i = 0; i < 6 * 60; i++) {
    stepVehicle(t, coast, DT, city);
    stepVehicle(s, coast, DT, city);
    collideVehicles(s, t);
  }
  return t;
}

describe('rollovers', () => {
  it('a 70 km/h T-bone by a truck rolls a van over onto its side or roof', () => {
    const van = tBone('van', 'truck', 70);
    expect(van.overturned).toBe(true);
    // Pushed to its right: goes over to the right (left side up).
    expect(van.tip).toBeGreaterThan(1.5);
  });

  it('a 70 km/h T-bone by a car can roll a tall van, but not a low car', () => {
    expect(tBone('van', 'sedan', 70).overturned).toBe(true);
    const sedan = tBone('sedan', 'sedan', 70);
    expect(sedan.overturned).toBe(false);
    expect(sedan.tip).toBe(0);
    expect(tBone('sports', 'suv', 70).overturned).toBe(false);
  });

  it('a gentle side bump only rocks it', () => {
    const van = tBone('van', 'sedan', 15);
    expect(van.overturned).toBe(false);
    expect(van.tip).toBe(0);
  });

  it('tall vehicles go over more easily than low ones', () => {
    expect(tipOverRate(SPECS.van)).toBeLessThan(tipOverRate(SPECS.sedan));
    expect(tipOverRate(SPECS.bus)).toBeLessThan(tipOverRate(SPECS.sports));
  });

  it('hard cornering on asphalt never rolls anything', () => {
    const city = flat();
    for (const kind of Object.keys(SPECS) as VehicleKind[]) {
      if (!canRoll(SPECS[kind])) continue;
      const v = createVehicle(1, kind, 0, 0, 0);
      v.driver = 'player';
      for (let i = 0; i < 12 * 60; i++) {
        // Flat out, full lock one way then the other, yanking the handbrake.
        const steer = Math.floor(i / 120) % 2 ? 1 : -1;
        stepVehicle(v, { throttle: 1, steer, handbrake: i % 90 < 20, boost: false }, DT, city);
        expect(v.tip).toBe(0);
      }
      expect(v.overturned).toBe(false);
    }
  });

  it('sliding sideways into a kerb can trip a tall vehicle over', () => {
    // Pavement on the car's right (x < -3); slide right into it at 50 km/h.
    const city = flat((x) => x < -3);
    const van = createVehicle(1, 'van', 0, 0, 0);
    van.driver = 'player';
    van.vx = -14;
    for (let i = 0; i < 4 * 60; i++) stepVehicle(van, coast, DT, city);
    expect(van.overturned).toBe(true);
    const sedan = createVehicle(1, 'sedan', 0, 0, 0);
    sedan.driver = 'player';
    sedan.vx = -14;
    for (let i = 0; i < 4 * 60; i++) stepVehicle(sedan, coast, DT, city);
    expect(sedan.overturned).toBe(false);
  });

  it('a car on its roof has no drive and slides to a stop; it can still be pushed', () => {
    const city = flat();
    const v = createVehicle(1, 'sedan', 0, 0, 0);
    v.driver = 'player';
    v.overturned = true;
    v.tip = Math.PI;
    v.vz = 10;
    for (let i = 0; i < 4 * 60; i++) stepVehicle(v, { throttle: 1, steer: 1, handbrake: false, boost: false }, DT, city);
    expect(speed(v)).toBe(0);
    const z0 = v.z;
    for (let i = 0; i < 3 * 60; i++) stepVehicle(v, { throttle: 1, steer: 0, handbrake: false, boost: false }, DT, city);
    expect(v.z).toBe(z0);
    // Another car shoves it along (lined up behind where the body lies: it rolled over to the side).
    const pusher = createVehicle(2, 'suv', v.x + rolledBody(v).off, v.z - 5, 0);
    pusher.driver = 'npc';
    pusher.vz = 8;
    for (let i = 0; i < 60; i++) {
      stepVehicle(pusher, { throttle: 0.6, steer: 0, handbrake: false, boost: false }, DT, city);
      stepVehicle(v, coast, DT, city);
      collideVehicles(pusher, v);
    }
    expect(v.z).toBeGreaterThan(z0 + 0.5);
  });

  it('the body rests on the edge it rolled onto (renderer pose)', () => {
    const side = rollPose(SPECS.van, Math.PI / 2);
    expect(side.dy).toBeCloseTo(SPECS.van.width / 2, 5);
    const roof = rollPose(SPECS.van, Math.PI);
    expect(roof.dy).toBeCloseTo(SPECS.van.height, 5);
    expect(rollPose(SPECS.van, 0)).toEqual({ dx: 0, dy: 0 });
  });

  it('it is deterministic', () => {
    const a = tBone('suv', 'pickup', 80);
    const b = tBone('suv', 'pickup', 80);
    expect(a.tip).toBe(b.tip);
    expect(a.x).toBe(b.x);
  });

  it('you crawl out of a car on its roof with F; NPC drivers crawl out on their own', () => {
    const sim = new Simulation(21);
    sim.peds = [];
    const road = sim.city.roadsX[20];
    const x = road.c - road.lane;
    const z = sim.city.roadsZ[11].c + 25;
    for (const v of [...sim.vehicles]) if (Math.hypot(v.x - x, v.z - z) < 80) v.x += 1e4;
    const car = sim.spawnVehicle('sedan', x, z, 0);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    car.overturned = true;
    car.tip = Math.PI;
    for (let i = 0; i < 30; i++) sim.step(emptyInput(), DT);
    expect(sim.mode.mode).toBe('driving');
    sim.step({ ...emptyInput(), interact: true }, DT);
    for (let i = 0; i < 120; i++) sim.step(emptyInput(), DT);
    expect(sim.mode.mode).toBe('onFoot');

    const npc = sim.spawnVehicle('van', x, z + 30, 0);
    npc.driver = 'npc';
    npc.overturned = true;
    npc.tip = Math.PI / 2;
    const peds = sim.peds.length;
    for (let i = 0; i < 3 * 60; i++) sim.step(emptyInput(), DT);
    expect(npc.driver).toBe('none');
    expect(sim.peds.length).toBeGreaterThan(peds);
  });
});
