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
});
