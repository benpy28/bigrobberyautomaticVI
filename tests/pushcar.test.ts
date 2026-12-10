/**
 * Pushing a car on foot (sim.pushCar): walk (not sprint) into an empty car from behind or in front
 * and it rolls along at walking pace or less; a bus or a car with someone in it doesn't budge.
 */
import { describe, expect, it } from 'vitest';
import { Simulation, PUSH_SPEED } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import type { VehicleKind } from '../src/vehicle/specs';
import { speed } from '../src/vehicle/vehicle';

const DT = 1 / 60;

function setup(kind: VehicleKind, driver: 'none' | 'npc' = 'none') {
  const sim = new Simulation(41);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  const road = sim.city.roadsX[20];
  const x = road.c - road.lane;
  const z = sim.city.roadsZ[11].c + 25;
  for (const o of sim.vehicles) if (Math.hypot(o.x - x, o.z - z) < 40) o.x += 1e4;
  const v = sim.spawnVehicle(kind, x, z, 0);
  v.driver = driver;
  // Right behind it, facing the same way (+z).
  sim.player.x = x;
  sim.player.z = z - v.spec.length / 2 - 0.6;
  sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
  return { sim, v, z0: v.z };
}

const walk = (sim: Simulation, s: number, sprint = false) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), moveZ: 1, sprint, cameraYaw: 0 }, DT);
};

describe('pushing a car', () => {
  it('walking into an empty car from behind rolls it forward, no faster than a slow walk', () => {
    const { sim, v, z0 } = setup('sedan');
    let top = 0;
    for (let i = 0; i < 60 * 5; i++) {
      sim.step({ ...emptyInput(), moveZ: 1, cameraYaw: 0 }, DT);
      top = Math.max(top, speed(v));
    }
    expect(v.z - z0).toBeGreaterThan(2);
    expect(top).toBeLessThanOrEqual(PUSH_SPEED * 1.3 + 0.05);
    expect(v.health).toBe(v.spec.maxHealth);
    expect(sim.player.health).toBe(100);
  });

  it('a bus is too heavy, and a car with a driver in it stays put', () => {
    for (const [kind, driver] of [['bus', 'none'], ['sedan', 'npc']] as const) {
      const { sim, v, z0 } = setup(kind, driver);
      walk(sim, 4);
      expect(Math.abs(v.z - z0), `${kind} ${driver}`).toBeLessThan(0.3);
    }
  });

  it('sprinting into it is a bump, not a push', () => {
    const { sim, v, z0 } = setup('sedan');
    walk(sim, 3, true);
    expect(v.z - z0).toBeLessThan(0.3);
  });
});
