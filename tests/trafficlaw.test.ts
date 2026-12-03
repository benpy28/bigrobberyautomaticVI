import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { createPoliceUnit } from '../src/ai/police';

const DT = 1 / 60;

/** Player driving north up an avenue, a patrol car parked ahead facing them. */
function setup() {
  const sim = new Simulation(31);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  for (const id of [...sim.traffic.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.traffic.clear();
  const road = sim.city.roadsX[22]; // a flat-ish avenue
  const z = sim.city.roadsZ[10].c + 20;
  const car = sim.spawnVehicle('sedan', road.c - 4, z, 0);
  car.driver = 'player';
  sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
  sim.player.x = car.x;
  sim.player.z = car.z;
  const cop = sim.spawnVehicle('cruiser', road.c + 4, z + 40, Math.PI);
  cop.driver = 'police';
  sim.police.set(cop.id, createPoliceUnit(cop.id, 'patrol', 0, 1, 1));
  // Keep the patrol parked while it watches.
  return { sim, car, cop };
}

const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

describe('traffic stops', () => {
  it('speeding past a patrol gets you pulled over; stopping gets you a ticket', () => {
    const { sim, car } = setup();
    car.vz = 30; // ~108 km/h in a 64 km/h zone
    let stopped = false;
    for (let i = 0; i < 60 * 3 && !sim.trafficStop; i++) {
      car.vz = Math.max(car.vz, 28);
      sim.step(emptyInput(), DT);
    }
    expect(sim.trafficStop).not.toBeNull();
    expect(sim.trafficStop!.reason).toMatch(/Speeding/);
    const cash = sim.cash;
    // Pull over and wait.
    for (let i = 0; i < 60 * 30 && sim.trafficStop; i++) {
      sim.step({ ...emptyInput(), handbrake: true, moveZ: -1 }, DT);
      stopped ||= sim.trafficStop?.phase === 'stopped';
    }
    expect(stopped).toBe(true);
    expect(sim.cash).toBeLessThan(cash);
    expect(sim.wanted.stars).toBe(0);
    expect(sim.record.known.trafficViolation).toBe(1);
  }, 30000);

  it('running from a traffic stop turns it into a chase', () => {
    const { sim, car } = setup();
    for (let i = 0; i < 60 * 3 && !sim.trafficStop; i++) {
      car.vz = Math.max(car.vz, 28);
      sim.step(emptyInput(), DT);
    }
    expect(sim.trafficStop).not.toBeNull();
    let maxStars = 0;
    for (let i = 0; i < 60 * 15; i++) {
      sim.step({ ...emptyInput(), moveZ: 1 }, DT);
      maxStars = Math.max(maxStars, sim.wanted.stars);
    }
    expect(maxStars).toBeGreaterThanOrEqual(2);
    expect(sim.record.known.evadingPolice).toBe(1);
  }, 30000);

  it('a reported stolen car gets you stopped on sight', () => {
    const { sim, car } = setup();
    sim.hotVehicles.add(car.id);
    car.vz = 8; // driving legally
    run(sim, 2, { moveZ: 0.3 });
    expect(sim.wanted.stars).toBeGreaterThanOrEqual(1);
    expect(sim.record.known.stolenVehicle).toBe(1);
  });
});
