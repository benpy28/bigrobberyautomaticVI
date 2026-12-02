import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { PLAYER_MAX_HEALTH } from '../src/player/player';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function quiet(seed = 41) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

describe('services', () => {
  it('diners serve a hot meal', () => {
    const sim = quiet();
    const d = sim.diners[0];
    expect(d).toBeTruthy();
    sim.player.x = d.x;
    sim.player.z = d.z;
    sim.player.hunger = 10;
    sim.cash = 100;
    run(sim, 0.1);
    expect(sim.nearService?.kind).toBe('meal');
    run(sim, 1.5, { rob: true });
    expect(sim.player.hunger).toBeGreaterThan(80);
    expect(sim.cash).toBe(82);
  });

  it('the hospital patches you up for a fee', () => {
    const sim = quiet();
    const h = sim.locations.find((l) => l.kind === 'hospital')!;
    sim.player.x = h.x;
    sim.player.z = h.z;
    sim.player.health = 30;
    sim.cash = 500;
    run(sim, 1.5, { rob: true });
    expect(sim.player.health).toBe(PLAYER_MAX_HEALTH);
    expect(sim.cash).toBe(350);
  });

  it('a dealership body shop repairs, resprays and takes a hot plate off the list', () => {
    const sim = quiet();
    const shop = sim.locations.find((l) => l.kind === 'dealership')!;
    const v = sim.spawnVehicle('sedan', shop.building.door.x, shop.building.door.z, 0);
    v.x += Math.sin(shop.building.door.facing) * 9;
    v.z += Math.cos(shop.building.door.facing) * 9;
    v.driver = 'player';
    v.health = 20;
    sim.mode = { mode: 'driving', vehicleId: v.id, timer: 0, jacking: false };
    sim.hotVehicles.add(v.id);
    sim.cash = 1000;
    const color = v.color;
    run(sim, 0.1);
    expect(sim.nearService?.kind).toBe('respray');
    run(sim, 1.5, { rob: true, handbrake: true });
    expect(v.health).toBe(v.spec.maxHealth);
    expect(v.color).not.toBe(color);
    expect(sim.hotVehicles.has(v.id)).toBe(false);
    expect(sim.cash).toBe(600);
  });

  it('no services while the police are after you', () => {
    const sim = quiet();
    const d = sim.diners[0];
    sim.player.x = d.x;
    sim.player.z = d.z;
    sim.wanted.setMinimum(1);
    run(sim, 0.1);
    expect(sim.nearService).toBeNull();
  });
});
