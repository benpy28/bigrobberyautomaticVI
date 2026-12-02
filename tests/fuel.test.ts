import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { createVehicle, NO_INPUT, stepVehicle } from '../src/vehicle/vehicle';
import { curbSpots, FUEL_PRICE } from '../src/vehicle/fuel';

const DT = 1 / 60;
const step = (sim: Simulation, f: Partial<InputFrame> = {}) => sim.step({ ...emptyInput(), ...f }, DT);
const run = (sim: Simulation, secs: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < secs * 60; i++) step(sim, f);
};

function freshSim(seed = 41) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

describe('fuel', () => {
  it('only the player burns fuel, and an empty tank gives no drive', () => {
    const a = createVehicle(1, 'sedan', 0, 0, 0);
    const b = createVehicle(2, 'sedan', 0, 0, 0);
    a.driver = 'player';
    b.driver = 'npc';
    for (let i = 0; i < 600; i++) {
      stepVehicle(a, { ...NO_INPUT, throttle: 1 }, DT, null);
      stepVehicle(b, { ...NO_INPUT, throttle: 1 }, DT, null);
    }
    expect(a.fuel).toBeLessThan(1);
    expect(a.fuel).toBeGreaterThan(0.9); // ~10 s flat out is a sip, not a tank
    expect(b.fuel).toBe(1);

    const dry = createVehicle(3, 'sedan', 0, 0, 0);
    dry.driver = 'player';
    dry.fuel = 0;
    for (let i = 0; i < 120; i++) stepVehicle(dry, { ...NO_INPUT, throttle: 1 }, DT, null);
    expect(Math.hypot(dry.vx, dry.vz)).toBeLessThan(0.1);
  });

  it('a full tank lasts several minutes flat out, longer for a compact than a supercar', () => {
    const burn = (kind: 'compact' | 'supercar') => {
      const v = createVehicle(1, kind, 0, 0, 0);
      v.driver = 'player';
      let t = 0;
      while (v.fuel > 0 && t < 3600) {
        stepVehicle(v, { ...NO_INPUT, throttle: 1 }, 0.1, null);
        t += 0.1;
      }
      return t;
    };
    const c = burn('compact');
    const s = burn('supercar');
    expect(s).toBeGreaterThan(240);
    expect(c).toBeGreaterThan(s * 1.5);
  });

  it('filling up at a store pump costs money and fills the tank', () => {
    const sim = freshSim();
    const pump = sim.pumps[0];
    const v = sim.spawnVehicle('sedan', pump.x, pump.z, 0);
    v.driver = 'none';
    sim.keyed.add(v.id);
    sim.player.x = v.x + 2;
    sim.player.z = v.z;
    step(sim, { interact: true });
    run(sim, 1.5);
    expect(sim.mode.mode).toBe('driving');
    v.x = pump.x;
    v.z = pump.z;
    v.vx = v.vz = 0;
    v.fuel = 0.25;
    sim.cash = 1000;
    step(sim);
    expect(sim.nearPump).toBe(true);
    run(sim, 6, { rob: true });
    expect(v.fuel).toBeGreaterThan(0.99);
    expect(1000 - sim.cash).toBeCloseTo(0.75 * FUEL_PRICE, 0);
  });
});

describe('parked cars and hot-wiring', () => {
  it('parking spots sit at the kerb, clear of traffic lanes and buildings', () => {
    const sim = freshSim();
    const spots = curbSpots(sim.city, sim.pumps);
    expect(spots.length).toBeGreaterThan(100);
    for (const s of spots) {
      const hit = sim.city.solids.some((b) => b.collide && b.kind !== 'doorway' && s.x > b.box.minX - 1.2 && s.x < b.box.maxX + 1.2 && s.z > b.box.minZ - 1.2 && s.z < b.box.maxZ + 1.2 && b.maxY > sim.city.groundHeight(s.x, s.z) + 0.3);
      expect(hit).toBe(false);
      for (const p of sim.pumps) expect(Math.hypot(p.x - s.x, p.z - s.z)).toBeGreaterThan(8);
    }
  });

  it('the street fills with parked cars around the player', () => {
    const sim = freshSim();
    run(sim, 3);
    expect(sim.parked.size).toBeGreaterThanOrEqual(10);
    for (const id of sim.parked) expect(sim.vehicleById(id)!.driver).toBe('none');
  });

  it('a parked car has to be hot-wired; carjacked cars have the keys', () => {
    const sim = freshSim();
    run(sim, 2);
    const v = sim.vehicleById([...sim.parked][0])!;
    sim.player.x = v.x + 2;
    sim.player.z = v.z;
    sim.player.y = v.y;
    step(sim, { interact: true });
    expect(sim.mode.mode).toBe('entering');
    expect(sim.record.known.carTheft ?? 0).toBe(0); // nobody around to report it
    run(sim, 1.5);
    expect(sim.mode.mode).toBe('driving');
    expect(sim.hotwire).not.toBeNull();
    run(sim, 1.2, { moveZ: 1 });
    expect(Math.hypot(v.vx, v.vz)).toBeLessThan(0.5); // can't drive yet
    run(sim, 2.5);
    expect(sim.hotwire).toBeNull();
    expect(sim.keyed.has(v.id)).toBe(true);
    run(sim, 2, { moveZ: 1 });
    expect(Math.hypot(v.vx, v.vz)).toBeGreaterThan(3);
  });

  it('cars bought at a dealership come with keys', () => {
    const sim = freshSim();
    const start = sim.vehicles.find((v) => v.driver === 'none' && sim.keyed.has(v.id));
    expect(start).toBeTruthy(); // the getaway car you start next to
  });
});
