import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { createVehicle } from '../src/vehicle/vehicle';
import { BULLET_FLOOR, bulletHitsCar, GLASS_BIT, sideFacing } from '../src/vehicle/bullets';
import { CRASH_HURT_JOLT, Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';

describe('rounds hitting a car', () => {
  it('the side facing the shooter takes the hit', () => {
    const v = createVehicle(1, 'sedan', 0, 0, 0); // facing +z
    expect(sideFacing(v, 0, 20)).toBe('front');
    expect(sideFacing(v, 0, -20)).toBe('rear');
    expect(sideFacing(v, -20, 0)).toBe('right'); // right is -x at heading 0
    expect(sideFacing(v, 20, 0)).toBe('left');
  });

  it('most rounds hole the car; only some come through a window, and never through the panels', () => {
    const rng = new Rng(5);
    let through = 0;
    let panel = 0;
    const N = 2000;
    for (let i = 0; i < N; i++) {
      const v = createVehicle(1, 'sedan', 0, 0, 0);
      const h = bulletHitsCar(v, 30, 4, () => rng.next());
      if (h.throughToYou) {
        through++;
        expect(h.part).toBe('glass');
      }
      if (h.part === 'body') panel++;
    }
    expect(through / N).toBeGreaterThan(0.12);
    expect(through / N).toBeLessThan(0.35);
    expect(panel / N).toBeGreaterThan(0.4);
  });

  it('a long burst wrecks the car but never past the fire floor, and leaves holes and broken glass', () => {
    const rng = new Rng(9);
    const v = createVehicle(1, 'sedan', 0, 0, 0);
    for (let i = 0; i < 400; i++) bulletHitsCar(v, 25, 25 * (i % 2 ? 1 : -1), () => rng.next());
    expect(v.alive).toBe(true);
    expect(v.health).toBeGreaterThanOrEqual(v.spec.maxHealth * BULLET_FLOOR - 1e-9);
    expect(v.holes.length).toBeGreaterThan(10);
    expect(v.glass & GLASS_BIT.left).toBeTruthy();
    expect(v.flats).not.toBe(0);
  });

  it('shooting the front holes the engine (less power); the back can hole the tank (it leaks)', () => {
    const rng = new Rng(3);
    const v = createVehicle(1, 'sedan', 0, 0, 0);
    for (let i = 0; i < 60; i++) bulletHitsCar(v, 0, 30, () => rng.next());
    expect(v.damage.front).toBeGreaterThan(0.1);
    const w = createVehicle(2, 'sedan', 0, 0, 0);
    for (let i = 0; i < 200; i++) bulletHitsCar(w, 0, -30, () => rng.next());
    expect(w.leak).toBeGreaterThan(0);
  });
});

describe('you in the car', () => {
  function inCar() {
    const sim = new Simulation(21);
    sim.peds = [];
    const road = sim.city.roadsX[20];
    const car = sim.spawnVehicle('sedan', road.c - road.lane, sim.city.roadsZ[11].c + 25, 0);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    sim.player.x = car.x;
    sim.player.z = car.z;
    return { sim, car };
  }

  it('police fire hurts you only when a round comes through the glass', () => {
    const { sim, car } = inCar();
    const roundIn = (sim as unknown as { roundIntoYourCar(v: unknown, x: number, z: number): void }).roundIntoYourCar.bind(sim);
    let hurtWithoutGlass = 0;
    let hurtThroughGlass = 0;
    for (let i = 0; i < 300; i++) {
      const hp = sim.player.health;
      const glassBefore = car.holes.filter((h) => h.glass).length;
      roundIn(car, car.x + 25, car.z);
      const glassHit = car.holes.filter((h) => h.glass).length > glassBefore || car.holes.length === 48;
      if (sim.player.health < hp) {
        if (glassHit) hurtThroughGlass++;
        else hurtWithoutGlass++;
      }
      sim.player.health = 100;
    }
    expect(hurtWithoutGlass).toBe(0);
    expect(hurtThroughGlass).toBeGreaterThan(10);
  });

  it('no nitro: holding the boost key does nothing', () => {
    const { sim, car } = inCar();
    for (let i = 0; i < 60 * 3; i++) sim.step({ ...emptyInput(), moveZ: 1, boost: true }, 1 / 60);
    expect(car.boosting).toBe(false);
    expect(car.nitro).toBe(1);
  });

  it('a low-speed knock does not hurt you; a big high-speed crash does', () => {
    const { sim, car } = inCar();
    const hp = sim.player.health;
    car.jolt = CRASH_HURT_JOLT - 1;
    (sim as unknown as { stepCrashInjuries(): void }).stepCrashInjuries();
    expect(sim.player.health).toBe(hp);
    car.jolt = CRASH_HURT_JOLT + 12;
    (sim as unknown as { stepCrashInjuries(): void }).stepCrashInjuries();
    expect(sim.player.health).toBeLessThan(hp);
  });
});
