import { describe, expect, it } from 'vitest';
import { emptyInput } from '../src/core/input';
import { Simulation } from '../src/game/simulation';
import { createVehicle, speed, stepVehicle, VehicleInput } from '../src/vehicle/vehicle';
import { riderCrashHurt, riderThrown } from '../src/vehicle/rider';

const DT = 1 / 60;

/** You on a bike in the right-hand lane of an avenue, heading +Z, with a clear road. */
function onBike(kind: 'bike' | 'scooter' = 'bike') {
  const sim = new Simulation(21);
  sim.peds = [];
  const road = sim.city.roadsX[20];
  const x = road.c - road.lane;
  const z = sim.city.roadsZ[11].c + 25;
  for (const v of [...sim.vehicles]) if (Math.hypot(v.x - x, v.z - z) < 80) v.x += 1e4; // clear the stretch
  const bike = sim.spawnVehicle(kind, x, z, 0);
  bike.driver = 'player';
  sim.mode = { mode: 'driving', vehicleId: bike.id, timer: 0, jacking: false };
  sim.player.x = bike.x;
  sim.player.z = bike.z;
  return { sim, bike };
}

function run(sim: Simulation, seconds: number, each?: () => void) {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    each?.();
    sim.step(emptyInput(), DT);
    if (sim.death) break;
  }
}

describe('motorbike riders in crashes', () => {
  it('the injury scale: scrapes at 15 km/h, thrown and badly hurt at 40, fatal at 70+', () => {
    expect(riderCrashHurt(15 / 3.6)).toBeLessThan(5);
    expect(riderThrown(15 / 3.6)).toBe(false);
    expect(riderCrashHurt(40 / 3.6)).toBeGreaterThan(35);
    expect(riderThrown(40 / 3.6)).toBe(true);
    expect(riderCrashHurt(70 / 3.6)).toBeGreaterThanOrEqual(95);
  });

  it('a bike into a parked car at 90 km/h is (near) fatal', () => {
    const { sim, bike } = onBike();
    const car = sim.spawnVehicle('sedan', bike.x, bike.z + 14, Math.PI / 2); // broadside across the lane
    car.driver = 'none';
    bike.vz = 25;
    run(sim, 1.5);
    expect(sim.death !== null || sim.player.health <= 10).toBe(true);
  });

  it('a bike bumping a car at 15 km/h is a minor knock: you stay on', () => {
    const { sim, bike } = onBike();
    const car = sim.spawnVehicle('sedan', bike.x, bike.z + 5, 0);
    car.driver = 'none';
    car.handbrake = true;
    bike.vz = 15 / 3.6;
    run(sim, 1.5);
    expect(sim.death).toBeNull();
    expect(sim.player.health).toBeGreaterThan(90);
    expect(sim.mode.mode).toBe('driving');
  });

  it('a car hitting you side-on knocks you off the bike and hurts you', () => {
    const { sim, bike } = onBike();
    bike.vz = 6;
    const car = sim.spawnVehicle('sedan', bike.x - 7, bike.z + 2, Math.PI / 2); // coming from the left at 50 km/h
    car.driver = 'none';
    car.vx = 14;
    run(sim, 1.5, () => {
      if (sim.mode.mode === 'driving') car.vx = Math.max(car.vx, 14);
    });
    expect(sim.mode.mode).not.toBe('driving');
    expect(sim.player.health).toBeLessThan(75);
  });

  it('driving into a bike rider knocks them off and hurts them like a pedestrian', () => {
    const { sim, bike: mine } = onBike();
    // Swap: you're in a car this time, the bike is ridden by a civilian ahead of you.
    mine.driver = 'none';
    mine.x += 1e4;
    const car = sim.spawnVehicle('sedan', mine.x - 1e4, mine.z, 0);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    const rider = sim.spawnVehicle('scooter', car.x, car.z + 12, 0);
    rider.driver = 'npc';
    const pedsBefore = sim.peds.length;
    car.vz = 16;
    let thrown = false;
    run(sim, 2, () => {
      if (rider.driver === 'npc') {
        rider.vx = 0;
        rider.vz = Math.min(rider.vz, 3);
      } else thrown = true;
    });
    expect(thrown).toBe(true);
    expect(rider.driver).toBe('none');
    const fallen = sim.peds.slice(pedsBefore);
    expect(fallen.length).toBeGreaterThan(0);
    expect(fallen.some((p) => !p.alive || p.health < 60)).toBe(true);
  });

  it('an NPC rider worn down by knocks too small to throw them off still comes off when hurt enough', () => {
    const { sim, bike: mine } = onBike();
    mine.driver = 'none';
    mine.x += 1e4;
    const rider = sim.spawnVehicle('scooter', mine.x - 1e4 + 30, mine.z, 0);
    rider.driver = 'npc';
    rider.occupantHealth = 10;
    rider.jolt = 6.5; // under the throw-off jolt, but a 16-point knock
    (sim as unknown as { stepCrashInjuries(): void }).stepCrashInjuries();
    // A rider on no health can't ride on: they come off (and here, don't survive it).
    expect(rider.driver).toBe('none');
    expect(sim.peds.some((p) => !p.alive && Math.hypot(p.x - rider.x, p.z - rider.z) < 4)).toBe(true);
  });
});

describe('motorbike handling', () => {
  const I = (o: Partial<VehicleInput>): VehicleInput => ({ throttle: 0.3, steer: 0, handbrake: false, boost: false, ...o });

  it('a quick lane change at 90 km/h is stable: no slide, no wobble, straight again after', () => {
    for (const kind of ['bike', 'scooter', 'chopper'] as const) {
      const v = createVehicle(1, kind, 0, 0, 0);
      v.vz = Math.min(25, v.spec.maxSpeed * 0.9);
      let maxSlip = 0;
      const yaws: number[] = [];
      for (let i = 0; i < 240; i++) {
        const steer = i < 20 ? 0.6 : i < 40 ? -0.6 : 0;
        stepVehicle(v, I({ steer }), DT, null);
        maxSlip = Math.max(maxSlip, Math.abs(v.slip));
        yaws.push(v.yawRate);
      }
      expect(maxSlip).toBeLessThan(1);
      let flips = 0;
      for (let i = 60; i < yaws.length; i++) if (Math.sign(yaws[i]) !== Math.sign(yaws[i - 1]) && Math.abs(yaws[i]) > 0.02) flips++;
      expect(flips).toBe(0);
      expect(Math.abs(v.yawRate)).toBeLessThan(0.01);
      expect(Math.abs(v.heading)).toBeLessThan(0.3);
    }
  });

  it('full lock and full throttle never slide a bike out', () => {
    const v = createVehicle(1, 'bike', 0, 0, 0);
    v.vz = 8;
    let maxSlip = 0;
    for (let i = 0; i < 240; i++) {
      stepVehicle(v, I({ throttle: 1, steer: 1 }), DT, null);
      maxSlip = Math.max(maxSlip, Math.abs(v.slip));
    }
    expect(maxSlip).toBeLessThan(1);
    expect(speed(v)).toBeGreaterThan(10);
  });

  it('makes a tight U-turn at walking-pace speeds', () => {
    const v = createVehicle(1, 'bike', 0, 0, 0);
    v.vz = 5;
    let width = 0;
    let turned = false;
    for (let i = 0; i < 600 && !turned; i++) {
      const vf = v.vx * Math.sin(v.heading) + v.vz * Math.cos(v.heading);
      stepVehicle(v, I({ throttle: Math.max(-1, Math.min(1, (5 - vf) * 0.5)), steer: 1 }), DT, null);
      width = Math.max(width, Math.abs(v.x));
      turned = Math.abs(v.heading) > 3.1;
    }
    expect(turned).toBe(true);
    expect(width).toBeLessThan(7);
  });
});
