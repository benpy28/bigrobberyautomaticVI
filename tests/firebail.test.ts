/**
 * People in a car that catches fire get out (sim.stepFire / stepFireBail): a traffic driver pulls
 * up, then driver and passenger get out and run from the flames, burnt a little by the cabin; a
 * police crew piles out and leaves the car. Nobody sits in it until it goes up.
 */
import { describe, expect, it } from 'vitest';
import { Simulation, FIRE_BAIL } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import type { VehicleState } from '../src/vehicle/vehicle';
import { createPoliceUnit } from '../src/ai/police';

const DT = 1 / 60;

function quiet(seed = 21): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  (sim as unknown as { populate: () => void }).populate = () => {};
  return sim;
}

/** A clear stretch of street, the player 40 m off. */
function street(sim: Simulation): { x: number; z: number } {
  const road = sim.city.roadsX[20];
  const x = road.c - road.lane;
  const z = sim.city.roadsZ[11].c + 25;
  for (const o of sim.vehicles) if (Math.hypot(o.x - x, o.z - z) < 80) o.x += 1e4;
  sim.player.x = x + 40;
  sim.player.z = z;
  sim.player.y = sim.city.groundHeight(x + 40, z);
  return { x, z };
}

/** A car with a passenger (the renderer's rule: id % 3 === 0). */
function carWithPassenger(sim: Simulation, x: number, z: number): VehicleState {
  for (;;) {
    const v = sim.spawnVehicle('sedan', x, z, 0);
    if (v.id % 3 === 0) return v;
    sim.removeVehicle(v.id);
  }
}

describe('a burning car', () => {
  it('the driver pulls up and everyone gets out and runs from the flames before it goes up', () => {
    const sim = quiet();
    const { x, z } = street(sim);
    const v = carWithPassenger(sim, x, z);
    v.driver = 'npc';
    v.vz = 8;
    v.health = v.spec.maxHealth * 0.1;
    v.burning = 0.01;
    expect(sim.hasPassenger(v)).toBe(true);
    const before = new Set(sim.peds.map((p) => p.id));
    let outAt = -1;
    let out: typeof sim.peds = [];
    for (let i = 0; i < 60 * 6 && v.alive; i++) {
      sim.step(emptyInput(), DT);
      if (outAt < 0 && (v.driver as string) === 'none') {
        outAt = i * DT;
        out = sim.peds.filter((p) => !before.has(p.id) && Math.hypot(p.x - v.x, p.z - v.z) < 4);
      }
    }
    expect(outAt).toBeGreaterThanOrEqual(FIRE_BAIL);
    expect(outAt).toBeLessThan(3);
    expect(out.length).toBe(2);
    for (const p of out) {
      expect(p.alive).toBe(true);
      // The cabin hurt them a little; they're running from the car, not from you.
      expect(p.health).toBeLessThan(100);
      expect(p.mode).toBe('flee');
      expect(Math.hypot(p.threatX - v.x, p.threatZ - v.z)).toBeLessThan(6);
    }
    // Clear of it when it goes up.
    for (let i = 0; i < 60 * 3 && v.alive; i++) sim.step(emptyInput(), DT);
    expect(v.alive).toBe(false);
    for (const p of out) expect(Math.hypot(p.x - v.x, p.z - v.z)).toBeGreaterThan(3);
    expect(sim.wanted.stars).toBe(0);
  });

  it('a police crew gets out and leaves the car', () => {
    const sim = quiet();
    const { x, z } = street(sim);
    const v = sim.spawnVehicle('cruiser', x, z, 0);
    v.driver = 'police';
    sim.police.set(v.id, createPoliceUnit(v.id, 'patrol', 0, 1, 1));
    v.health = v.spec.maxHealth * 0.1;
    v.burning = 0.01;
    const before = new Set(sim.peds.map((p) => p.id));
    for (let i = 0; i < 60 * 3; i++) sim.step(emptyInput(), DT);
    expect(sim.police.has(v.id)).toBe(false);
    expect(v.driver).toBe('none');
    const cops = sim.peds.filter((p) => !before.has(p.id) && p.role === 'cop' && Math.hypot(p.x - v.x, p.z - v.z) < 8);
    expect(cops.length).toBe(2);
  });
});
