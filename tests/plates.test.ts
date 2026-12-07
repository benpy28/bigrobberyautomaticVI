import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function quiet(seed = 8) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

function driving(sim: Simulation) {
  const car = sim.spawnVehicle('sedan', sim.player.x, sim.player.z, 0);
  car.driver = 'player';
  sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
  return car;
}

describe('witnesses report the plate', () => {
  it('a witness to a hit-and-run reports the car: it goes on the hot list', () => {
    const sim = quiet();
    const car = driving(sim);
    const w = sim.spawnPed(car.x + 8, car.z + 8, 'civ');
    w.heading = Math.atan2(car.x - w.x, car.z - w.z);
    w.mode = 'idle';
    w.timer = 99;
    const victim = sim.spawnPed(car.x, car.z + 3, 'civ');
    sim.crime('pedHit', victim.x, victim.z, { victims: [victim.id] });
    expect(sim.hotVehicles.has(car.id)).toBe(false);
    run(sim, 20);
    expect(sim.wanted.stars).toBeGreaterThan(0);
    expect(sim.hotVehicles.has(car.id)).toBe(true);
  });

  it('a driver who just got out and sees you drive off in their car calls it in: theft, and the car is hot', () => {
    const sim = quiet();
    const car = sim.spawnVehicle('sedan', sim.player.x + 2.6, sim.player.z, sim.player.heading);
    car.driver = 'npc';
    // They step out after a bump (stepCrashedDrivers).
    (sim as unknown as { crashedDrivers: Map<number, number> }).crashedDrivers.set(car.id, sim.time);
    run(sim, 0.1);
    expect(car.driver).toBe('none');
    const owner = sim.peds.find((p) => p.alive && p.role === 'civ');
    expect(owner).toBeDefined();
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 2.5);
    expect(sim.mode.mode).toBe('driving');
    expect((sim.record.unsolved.carTheft ?? 0) + (sim.record.known.carTheft ?? 0)).toBeGreaterThan(0);
    run(sim, 20);
    expect(sim.hotVehicles.has(car.id)).toBe(true);
  });

  it('someone who only heard it has no plate to give', () => {
    const sim = quiet();
    const car = driving(sim);
    sim.player.x = car.x;
    const ear = sim.spawnPed(car.x + 30, car.z - 30, 'civ');
    ear.heading = Math.atan2(ear.x - car.x, ear.z - car.z); // looking away
    ear.mode = 'idle';
    ear.timer = 99;
    sim.crime('gunfire');
    run(sim, 12);
    expect(sim.hotVehicles.has(car.id)).toBe(false);
  });
});
