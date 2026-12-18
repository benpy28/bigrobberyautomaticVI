import { describe, expect, it } from 'vitest';
import { limbCanKill, Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { createVehicle, NO_INPUT, stepVehicle } from '../src/vehicle/vehicle';
import { weaponIndex } from '../src/player/player';

const DT = 1 / 60;

function quiet(seed = 5) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  for (const id of [...sim.traffic.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.traffic.clear();
  sim.player.weapon = weaponIndex('pistol');
  return sim;
}

function aimAt(sim: Simulation, x: number, y: number, z: number) {
  const yaw = Math.atan2(x - sim.player.x, z - sim.player.z);
  const pitch = Math.atan2(y - (sim.player.y + 1.45), Math.hypot(x - sim.player.x, z - sim.player.z));
  return { cameraYaw: yaw, aimYaw: yaw, aimPitch: pitch };
}

describe('tyres', () => {
  it('shooting a tyre bursts it without hurting the car', () => {
    const sim = quiet();
    // Car side-on to the player, 8 m away: aim at its front tyre.
    const car = sim.spawnVehicle('sedan', sim.player.x + 8, sim.player.z, 0);
    car.driver = 'none';
    const hp = car.health;
    const tx = car.x - car.spec.width / 2 + 0.05; // near side
    const tz = car.z + car.spec.wheelBase / 2;
    for (let i = 0; i < 60 && !car.flats; i++) {
      car.vx = car.vz = 0;
      sim.step({ ...emptyInput(), ...aimAt(sim, tx, car.y + 0.35, tz), fire: i % 15 === 0, firePressed: i % 15 === 0 }, DT);
    }
    expect(car.flats).not.toBe(0);
    expect(car.health).toBe(hp);
  });

  it('a burst front-left tyre pulls the car left and slows it down', () => {
    const drive = (flats: number) => {
      const v = createVehicle(1, 'sedan', 0, 0, 0);
      v.flats = flats;
      v.vz = 15;
      for (let i = 0; i < 180; i++) stepVehicle(v, { ...NO_INPUT, throttle: 0.6 }, DT, null);
      return v;
    };
    const ok = drive(0);
    const flat = drive(1);
    expect(flat.heading).toBeGreaterThan(ok.heading + 0.1); // positive heading = turned left
    expect(Math.hypot(flat.vx, flat.vz)).toBeLessThan(Math.hypot(ok.vx, ok.vz));
  });
});

describe('gunfire never blows up a car', () => {
  it('a car can be shot to a wreck but stays in one piece', () => {
    const sim = quiet();
    const car = sim.spawnVehicle('compact', sim.player.x + 8, sim.player.z, 0);
    car.driver = 'none';
    sim.player.weapon = weaponIndex('rifle') >= 0 ? weaponIndex('rifle') : weaponIndex('pistol');
    for (let i = 0; i < 60 * 15; i++) {
      car.vx = car.vz = 0;
      sim.step({ ...emptyInput(), ...aimAt(sim, car.x, car.y + 0.7, car.z), fire: true, firePressed: i % 6 === 0 }, DT);
    }
    expect(car.alive).toBe(true);
    expect(car.health).toBeLessThan(car.spec.maxHealth * 0.25);
    expect(sim.counters.explosions).toBe(0);
  });
});

describe('arms and legs', () => {
  it('one or two leg shots make people limp without killing them', () => {
    const sim = quiet();
    const p = sim.spawnPed(sim.player.x, sim.player.z + 7, 'civ');
    p.mode = 'idle';
    p.timer = 999;
    let shots = 0;
    for (let i = 0; i < 60 * 6 && (p.wounds ?? 0) < 2; i++) {
      p.x = sim.player.x;
      p.z = sim.player.z + 7;
      const f = i % 20 === 0;
      if (f) shots++;
      sim.step({ ...emptyInput(), ...aimAt(sim, p.x, p.y + 0.5, p.z), fire: f, firePressed: f }, DT);
    }
    expect(p.wounds).toBe(2);
    expect(p.alive).toBe(true);
    expect(p.limp ?? 0).toBeGreaterThan(0.25);
  });

  it('nobody survives six rounds: arm and leg wounds add up and kill', () => {
    for (const y of [0.5, 1.2]) {
      const sim = quiet();
      const p = sim.spawnPed(sim.player.x, sim.player.z + 7, 'civ');
      p.mode = 'idle';
      p.timer = 999;
      let shots = 0;
      for (let i = 0; i < 60 * 8 && p.alive; i++) {
        p.x = sim.player.x;
        p.z = sim.player.z + 7;
        // (Standing: one who cowers drops under the arm-height aim.)
        if ((p.mode as string) === 'cower') p.mode = 'flee';
        const f = i % 20 === 0;
        if (f) shots++;
        // Leg height, then arm height (aimed off the centre line onto the arm).
        const side = y > 1 ? 0.34 : 0;
        sim.step({ ...emptyInput(), ...aimAt(sim, p.x + side, p.y + y, p.z), fire: f, firePressed: f }, DT);
      }
      expect(p.alive).toBe(false);
      expect(shots).toBeLessThanOrEqual(6);
    }
  });

  it('limbCanKill: not the first wound on a healthy person; yes once worn down', () => {
    expect(limbCanKill(60, 60, 1)).toBe(false);
    expect(limbCanKill(40, 60, 2)).toBe(false);
    expect(limbCanKill(40, 60, 3)).toBe(true);
    expect(limbCanKill(20, 60, 2)).toBe(true);
  });

  it('a headshot still kills', () => {
    const sim = quiet();
    const p = sim.spawnPed(sim.player.x, sim.player.z + 7, 'civ');
    for (let i = 0; i < 60 && p.alive; i++) {
      p.x = sim.player.x;
      p.z = sim.player.z + 7;
      sim.step({ ...emptyInput(), ...aimAt(sim, p.x, p.y + 1.7, p.z), fire: i % 20 === 0, firePressed: i % 20 === 0 }, DT);
    }
    expect(p.alive).toBe(false);
  });
});
