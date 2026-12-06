import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import type { GameEvents } from '../src/core/events';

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

function listen(sim: Simulation): GameEvents['playerHurt'][] {
  const got: GameEvents['playerHurt'][] = [];
  sim.bus.on('playerHurt', (e) => got.push(e));
  return got;
}

describe('playerHurt (for the HUD damage-direction arc)', () => {
  it('a blast says where it came from, how much, and the health left', () => {
    const sim = quiet();
    const got = listen(sim);
    const x = sim.px + 3;
    const z = sim.pz - 2;
    sim.explode(x, sim.player.y, z, 8, 60, false);
    expect(got.length).toBe(1);
    expect(got[0].cause).toBe('blast');
    expect(got[0].x).toBe(x);
    expect(got[0].z).toBe(z);
    expect(got[0].amount).toBeGreaterThan(0);
    expect(got[0].health).toBe(sim.player.health);
  });

  it('a car that runs you over is the source; the adrenaline buff shows in the amount', () => {
    const sim = quiet();
    const got = listen(sim);
    const road = sim.city.roadsX[20];
    sim.player.x = road.c;
    sim.player.z = sim.city.roadsZ[11].c + 25;
    sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
    const car = sim.spawnVehicle('sedan', sim.player.x, sim.player.z - 6, 0);
    car.driver = 'npc';
    for (let i = 0; i < 60 && !got.length; i++) {
      car.vx = 0;
      car.vz = 12;
      sim.step(emptyInput(), DT);
    }
    expect(got.length).toBeGreaterThan(0);
    expect(got[0].cause).toBe('car');
    expect(Math.hypot((got[0].x ?? 1e9) - car.x, (got[0].z ?? 1e9) - car.z)).toBeLessThan(3);

    const s2 = quiet();
    const g2 = listen(s2);
    s2.player.buffs.damage = 10;
    s2.hurtPlayer(20);
    expect(g2[0].amount).toBeCloseTo(14, 5);
    expect(g2[0].x).toBeUndefined();
    expect(g2[0].cause).toBe('other');
  });
});
