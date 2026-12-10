/**
 * Car alarms (sim.carAlarm): most parked cars have one (hasCarAlarm, by id); it goes off when the
 * car is hit, shot, struck or broken into, wails for CAR_ALARM_TIME, and people within
 * CAR_ALARM_HEARD stop and look over at it (a mild noise: nobody flees, nobody calls about it).
 */
import { describe, expect, it } from 'vitest';
import { Simulation, CAR_ALARM_HEARD, hasCarAlarm } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { createVehicle, type VehicleState } from '../src/vehicle/vehicle';

const DT = 1 / 60;

function quiet(seed = 41): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  (sim as unknown as { populate: () => void }).populate = () => {};
  return sim;
}

/** A parked car with an alarm on a clear street, and someone strolling 20 m off. */
function scene(sim: Simulation) {
  const road = sim.city.roadsX[20];
  const x = road.c - road.lane;
  const z = sim.city.roadsZ[11].c + 25;
  for (const o of sim.vehicles) if (Math.hypot(o.x - x, o.z - z) < 50) o.x += 1e4;
  let v: VehicleState;
  for (;;) {
    v = sim.spawnVehicle('sedan', x, z, 0);
    if (hasCarAlarm(v)) break;
    sim.removeVehicle(v.id);
  }
  sim.parked.add(v.id);
  const p = sim.spawnPed(road.c + road.width / 2 + 1.5, z + 20);
  p.mode = 'walk';
  return { v, p, x, z };
}

describe('car alarms', () => {
  it('six cars in ten have one; never a bike, a bus or a police car', () => {
    let n = 0;
    for (let id = 0; id < 100; id++) if (hasCarAlarm(createVehicle(id, 'sedan', 0, 0, 0))) n++;
    expect(n).toBe(60);
    for (const k of ['bike', 'bus', 'cruiser', 'speedboat'] as const) for (let id = 0; id < 10; id++) expect(hasCarAlarm(createVehicle(id, k, 0, 0, 0))).toBe(false);
  });

  it('bumping a parked car sets it off, and people about look over', () => {
    const sim = quiet();
    const { v, p, x, z } = scene(sim);
    const car = sim.spawnVehicle('compact', x, z - 8, 0);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    sim.player.x = car.x;
    sim.player.z = car.z;
    car.vz = 5;
    for (let i = 0; i < 90 && v.alarm <= 0; i++) sim.step(emptyInput(), DT);
    expect(v.alarm).toBeGreaterThan(0);
    expect(Math.hypot(p.x - v.x, p.z - v.z)).toBeLessThan(CAR_ALARM_HEARD);
    // Stopped, looking over at it (they'd see whoever's at it).
    expect(p.mode).toBe('idle');
    const look = Math.atan2(v.x - p.x, v.z - p.z);
    expect(Math.abs(Math.atan2(Math.sin(p.heading - look), Math.cos(p.heading - look)))).toBeLessThan(0.3);
  });

  it('breaking into it sets it off', () => {
    const sim = quiet();
    const { v } = scene(sim);
    sim.player.x = v.x - 1.8;
    sim.player.z = v.z;
    sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
    sim.step({ ...emptyInput(), interact: true }, DT);
    expect(sim.mode.mode).toBe('entering');
    expect(v.alarm).toBeGreaterThan(0);
  });

  it('a car without one stays quiet', () => {
    const sim = quiet();
    const road = sim.city.roadsX[20];
    let v: VehicleState;
    for (;;) {
      v = sim.spawnVehicle('sedan', road.c - road.lane, sim.city.roadsZ[11].c + 25, 0);
      if (!hasCarAlarm(v)) break;
      sim.removeVehicle(v.id);
    }
    sim.carAlarm(v);
    expect(v.alarm).toBe(0);
  });
});
