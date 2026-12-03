import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { WantedSystem } from '../src/systems/wanted';
import { threatEffects } from '../src/systems/record';

const DT = 1 / 60;

describe('a proportionate police response', () => {
  it('two killings and the gunfire are two stars, even with a record', () => {
    for (const level of [0, 2, 4]) {
      const w = new WantedSystem();
      w.heatMult = threatEffects(level).heatMult;
      w.commit('gunfire');
      w.commit('pedKilled');
      w.commit('pedKilled');
      expect(w.stars).toBe(2);
    }
  });

  it('the response builds up: no more than a couple of cars in the first ten seconds', () => {
    const sim = new Simulation(21);
    const before = new Set(sim.police.keys());
    sim.wanted.setMinimum(3);
    const dispatched = new Set<number>();
    for (let i = 0; i < 60 * 10; i++) {
      sim.step(emptyInput(), DT);
      for (const id of sim.police.keys()) if (!before.has(id)) dispatched.add(id);
    }
    expect(dispatched.size).toBeLessThanOrEqual(2);
    for (let i = 0; i < 60 * 30; i++) {
      sim.step(emptyInput(), DT);
      for (const id of sim.police.keys()) if (!before.has(id)) dispatched.add(id);
    }
    expect(dispatched.size).toBeGreaterThanOrEqual(3); // it does escalate
  }, 60000);

  it('police bullets never blow up your car, and ducking while hot-wiring keeps you alive', () => {
    const sim = new Simulation(21);
    for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.police.clear();
    sim.peds = [];
    const car = sim.spawnVehicle('compact', sim.player.x + 2, sim.player.z, 0);
    car.driver = 'none';
    sim.parked.add(car.id);
    sim.player.x = car.x - 2;
    sim.step({ ...emptyInput(), interact: true }, DT);
    for (let i = 0; i < 70; i++) sim.step(emptyInput(), DT);
    expect(sim.hotwire).not.toBeNull();
    const hp = sim.player.health;
    // A cop emptying a magazine at you while you work under the dash.
    const shoot = (sim as unknown as { policeShot: (x: number, y: number, z: number, c: number) => void }).policeShot.bind(sim);
    for (let i = 0; i < 40; i++) shoot(car.x + 10, 1.5, car.z, 1);
    expect(car.alive).toBe(true);
    expect(hp - sim.player.health).toBeLessThan(60);
  });

  function crashScene() {
    const sim = new Simulation(21);
    for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.police.clear();
    for (const id of [...sim.traffic.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.traffic.clear();
    sim.peds = [];
    const road = sim.city.roadsX[20];
    const z = sim.city.roadsZ[11].c + 25;
    const mine = sim.spawnVehicle('sedan', road.c - road.lane, z, 0);
    mine.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: mine.id, timer: 0, jacking: false };
    sim.player.x = mine.x;
    sim.player.z = mine.z;
    const cop = sim.spawnVehicle('interceptor', mine.x, mine.z - 9, 0);
    cop.driver = 'none'; // just a moving police car, no AI
    sim.police.set(cop.id, { mode: 'pursue' } as never);
    return { sim, mine, cop };
  }

  it('a police car ramming you at speed is not your crime, and you survive the hit', () => {
    const { sim, mine, cop } = crashScene();
    const crimes: string[] = [];
    sim.bus.on('crime', (e) => crimes.push(e.crime));
    cop.vz = 40; // ~145 km/h into your rear
    for (let i = 0; i < 30; i++) sim.step(emptyInput(), DT);
    expect(Math.abs(mine.vz)).toBeGreaterThan(5); // it really did hit us
    expect(crimes).not.toContain('policeRammed');
    expect(sim.player.health).toBeGreaterThan(0);
    expect(sim.death).toBeNull();
  });

  it('driving into a police car yourself still counts', () => {
    const { sim, mine, cop } = crashScene();
    cop.z = mine.z + 9;
    const crimes: string[] = [];
    sim.bus.on('crime', (e) => crimes.push(e.crime));
    mine.vz = 25;
    for (let i = 0; i < 30; i++) {
      if (i < 5) mine.vz = 25;
      sim.step(emptyInput(), DT);
    }
    expect(crimes).toContain('policeRammed');
  });
});
