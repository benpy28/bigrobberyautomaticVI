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
  it('speeding and red lights past a patrol never get you in trouble', () => {
    const { sim, car } = setup();
    const cash = sim.cash;
    for (let i = 0; i < 60 * 6; i++) {
      car.vz = Math.max(car.vz, 30); // ~108 km/h straight past them
      sim.step({ ...emptyInput(), phoneOut: true }, DT);
    }
    expect(sim.trafficStop).toBeNull();
    expect(sim.wanted.stars).toBe(0);
    expect(sim.cash).toBe(cash);
  }, 30000);

  it('clipping other cars is not a crime either', () => {
    const { sim, car } = setup();
    const other = sim.spawnVehicle('sedan', car.x, car.z + 8, 0);
    other.driver = 'npc';
    const crimes: string[] = [];
    sim.bus.on('crime', (e) => crimes.push(e.crime));
    for (let i = 0; i < 60; i++) {
      if (i < 10) car.vz = 20;
      sim.step(emptyInput(), DT);
    }
    expect(crimes).toEqual([]);
  });

  it('a reported stolen car gets you stopped on sight', () => {
    const { sim, car } = setup();
    sim.hotVehicles.add(car.id);
    car.vz = 8; // driving legally
    run(sim, 2, { moveZ: 0.3 });
    expect(sim.wanted.stars).toBeGreaterThanOrEqual(1);
    expect(sim.record.known.stolenVehicle).toBe(1);
  });
});
