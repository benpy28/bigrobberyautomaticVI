import { describe, expect, it } from 'vitest';
import { blastReach, blastStrength, blastVehicle } from '../src/game/blast';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { createVehicle } from '../src/vehicle/vehicle';

describe('blast physics (pure)', () => {
  it('a car 4 m from a blast is pushed away, lifted and spun; one at 30 m is untouched', () => {
    const near = createVehicle(1, 'sedan', 0, 0, 0);
    // Blast 4 m away, off the front quarter (to the car's side, a little ahead of its centre).
    const bx = -3.6;
    const bz = 1.75;
    const r = blastVehicle(near, bx, bz, blastReach(6), blastStrength(120));
    expect(r.k).toBeGreaterThan(0);
    const away = (near.vx * (near.x - bx) + near.vz * (near.z - bz)) / Math.hypot(near.x - bx, near.z - bz);
    expect(away).toBeGreaterThan(3);
    expect(near.vy).toBeGreaterThan(0.5);
    expect(Math.abs(near.yawRate)).toBeGreaterThan(0.3);
    expect(near.glass).not.toBe(0);

    const far = createVehicle(2, 'sedan', 30, 0, 0);
    blastVehicle(far, 0, 0, blastReach(6), blastStrength(120));
    expect(far.vx).toBe(0);
    expect(far.vz).toBe(0);
    expect(far.yawRate).toBe(0);
    expect(far.glass).toBe(0);
  });

  it('heavy vehicles barely move', () => {
    const car = createVehicle(1, 'sedan', 5, 0, 0);
    const bus = createVehicle(2, 'bus', 5, 0, 0);
    blastVehicle(car, 0, 0.5, 12, blastStrength(120));
    blastVehicle(bus, 0, 0.5, 12, blastStrength(120));
    expect(Math.hypot(bus.vx, bus.vz)).toBeLessThan(Math.hypot(car.vx, car.vz) * 0.4);
  });
});

describe('explosions in the simulation', () => {
  /** An open stretch of avenue, clear of traffic. */
  function setup(): { sim: Simulation; x: number; z: number } {
    const sim = new Simulation(11);
    const r = sim.city.roadsX[20];
    const x = r.c;
    const z = sim.city.roadsZ[11].c + 30;
    sim.vehicles.length = 0;
    // Stand on the pavement nearby (cars far from the player are despawned).
    sim.player.x = r.c - r.width / 2 - 2;
    sim.player.z = z - 15;
    sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
    return { sim, x, z };
  }

  it('a blast throws a car 4 m away and spins it; a car 30 m away does not move', () => {
    const { sim, x, z } = setup();
    const near = sim.spawnVehicle('sedan', x, z + 4, 0.6);
    near.y = sim.city.groundHeight(near.x, near.z);
    const far = sim.spawnVehicle('sedan', x, z + 30, 0);
    far.y = sim.city.groundHeight(far.x, far.z);
    const h0 = near.heading;
    sim.explode(x, sim.city.groundHeight(x, z) + 0.5, z, 6, 120, false);
    expect(near.vz).toBeGreaterThan(2);
    expect(Math.abs(near.yawRate)).toBeGreaterThan(0.2);
    expect(far.vx).toBe(0);
    expect(far.vz).toBe(0);
    expect(far.yawRate).toBe(0);
    for (let i = 0; i < 30; i++) sim.step(emptyInput(), 1 / 60);
    expect(Math.abs(near.heading - h0)).toBeGreaterThan(0.02);
    expect(near.z).toBeGreaterThan(z + 4.5);
    expect(Math.hypot(far.x - x, far.z - (z + 30))).toBeLessThan(0.05);
  }, 60000);

  it('a car blowing up next to a burning car sets it off a moment later (chain reaction)', () => {
    const { sim, x, z } = setup();
    const bomb = sim.spawnVehicle('sedan', x, z, 0);
    const burning = sim.spawnVehicle('sedan', x + 3, z + 1, 0);
    for (const v of [bomb, burning]) v.y = sim.city.groundHeight(v.x, v.z);
    burning.health = 1;
    burning.burning = 2;
    const before = sim.counters.explosions;
    sim.explode(x, bomb.y + 0.5, z, 3, 400, false);
    expect(bomb.alive).toBe(false);
    for (let i = 0; i < 60; i++) sim.step(emptyInput(), 1 / 60);
    expect(burning.alive).toBe(false);
    expect(sim.counters.explosions - before).toBeGreaterThanOrEqual(3);
  }, 60000);

  it('loose street furniture near a blast is thrown', () => {
    const sim = new Simulation(11);
    const items = sim.streetProps.items;
    const i = items.findIndex((p) => p.cls === 'breakaway');
    expect(i).toBeGreaterThanOrEqual(0);
    const p = items[i];
    sim.explode(p.x + 1.5, sim.city.groundHeight(p.x, p.z) + 0.5, p.z, 6, 120, false);
    const f = sim.streetProps.fallen.get(i);
    expect(f?.how).toBe('thrown');
    expect(Math.hypot(f!.rx - p.x, f!.rz - p.z)).toBeGreaterThan(0.5);
  }, 60000);

  it('gunfire still never blows a car up', () => {
    const { sim, x, z } = setup();
    const v = sim.spawnVehicle('sedan', x, z, 0);
    // hitVehicle is how rounds damage cars; it keeps them above the fire floor.
    const hit = (sim as unknown as { hitVehicle(v: unknown, n: number): void }).hitVehicle.bind(sim);
    for (let i = 0; i < 50; i++) hit(v, 40);
    expect(v.alive).toBe(true);
    expect(v.health).toBeGreaterThan(v.spec.maxHealth * 0.15);
  }, 60000);
});
