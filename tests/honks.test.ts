import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';

const DT = 1 / 60;

function quiet(seed = 12): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  for (const id of [...sim.traffic.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.traffic.clear();
  return sim;
}

describe('horns (sim.honks, read by audio)', () => {
  it("the player's horn sounds every step H is held in a vehicle, and not on foot", () => {
    const sim = quiet();
    const road = sim.city.roadsX[20];
    const mine = sim.spawnVehicle('sedan', road.c - road.lane, sim.city.roadsZ[11].c + 25, 0);
    mine.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: mine.id, timer: 0, jacking: false };
    sim.player.x = mine.x;
    sim.player.z = mine.z;
    sim.step({ ...emptyInput(), horn: true }, DT);
    expect(sim.honks).toEqual([{ x: mine.x, z: mine.z, vehicleId: mine.id }]);
    sim.step({ ...emptyInput(), horn: true }, DT);
    expect(sim.honks.map((h) => h.vehicleId)).toEqual([mine.id]);
    sim.step(emptyInput(), DT);
    expect(sim.honks).toEqual([]);
  });

  it('a traffic driver honks once when you stand in their lane (an onset, not every step)', () => {
    const sim = quiet();
    const car = sim.spawnTrafficCar('sedan')!;
    const road = sim.city.roadsX[20];
    car.x = road.c - road.lane;
    car.z = sim.city.roadsZ[11].c + 20;
    car.heading = 0;
    car.vx = 0;
    car.vz = 6;
    car.y = sim.city.groundHeight(car.x, car.z);
    const b = sim.traffic.get(car.id)!;
    b.from = sim.city.nodeAt[20][11];
    b.to = sim.city.nodeAt[20][12];
    b.next = -1;
    // Stand in the lane just ahead of it.
    sim.player.x = car.x;
    sim.player.z = car.z + 9;
    let steps = 0;
    for (let i = 0; i < 90; i++) {
      sim.player.x = car.x;
      sim.player.z = car.z + 8;
      sim.step(emptyInput(), DT);
      steps += sim.honks.filter((h) => h.vehicleId === car.id).length;
    }
    expect(b.honk).toBeGreaterThan(0);
    // Its 1.5 s horn timer was set once in that time: one honk event.
    expect(steps).toBe(1);
  });
});
