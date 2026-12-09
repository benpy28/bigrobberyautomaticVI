/**
 * Riding on a car roof (sim.findRoofCar / carryOnRoof): standing on top of a vehicle you go
 * where it goes and turn with it while it drives gently; a hard turn or hard braking throws you
 * off, hurt by how fast it was going.
 */
import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { createTrafficBrain, spawnPose } from '../src/ai/traffic';
import type { VehicleState } from '../src/vehicle/vehicle';

const DT = 1 / 60;

function onTheRoof(): { sim: Simulation; v: VehicleState } {
  const sim = new Simulation(41);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  (sim as unknown as { populate: () => void }).populate = () => {};
  const a = sim.city.nodeAt[17][10];
  const b = sim.city.nodeAt[17][11];
  const pose = spawnPose(sim.city, a, b, 0.1);
  for (const o of sim.vehicles) if (Math.hypot(o.x - pose.x, o.z - pose.z) < 90) o.x += 1e4;
  const v = sim.spawnVehicle('van', pose.x, pose.z, pose.heading);
  v.driver = 'npc';
  sim.player.x = v.x;
  sim.player.z = v.z;
  sim.player.y = v.y + v.spec.height;
  sim.step(emptyInput(), DT);
  return { sim, v };
}

/** Drive the van ourselves: speed up to `sp` m/s straight on, then `then` (a hard turn / a hard stop). */
function drive(sim: Simulation, v: VehicleState, sp: number, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    const f = Math.sin(v.heading);
    const g = Math.cos(v.heading);
    const cur = v.vx * f + v.vz * g;
    // (From a standstill straight to a crawl: vehicle.ts parks anything creeping under 0.25 m/s.)
    const next = Math.max(sp > 0 ? 0.5 : 0, cur + Math.sign(sp - cur) * Math.min(Math.abs(sp - cur), 1.5 * DT));
    v.vx = f * next;
    v.vz = g * next;
    sim.step(emptyInput(), DT);
  }
}

describe('riding on a roof', () => {
  it('standing on a van that pulls away gently, you go with it', () => {
    const { sim, v } = onTheRoof();
    expect(sim.roofCar).toBe(v.id);
    const x0 = v.x;
    const z0 = v.z;
    drive(sim, v, 6, 5);
    expect(Math.hypot(v.x - x0, v.z - z0)).toBeGreaterThan(12);
    expect(sim.roofCar).toBe(v.id);
    expect(Math.hypot(sim.player.x - v.x, sim.player.z - v.z)).toBeLessThan(1.5);
    expect(sim.player.y).toBeGreaterThan(v.y + v.spec.height - 0.3);
    expect(sim.player.health).toBe(100);
  });

  it('it turns gently: you turn with it', () => {
    const { sim, v } = onTheRoof();
    drive(sim, v, 4, 3);
    const h0 = v.heading;
    for (let i = 0; i < 60 * 2; i++) {
      v.yawRate = 0.25;
      v.heading += 0.25 * DT;
      sim.step(emptyInput(), DT);
    }
    expect(Math.abs(v.heading - h0)).toBeGreaterThan(0.3);
    expect(sim.roofCar).toBe(v.id);
    expect(Math.hypot(sim.player.x - v.x, sim.player.z - v.z)).toBeLessThan(1.5);
  });

  it('a hard stop throws you off, hurt', () => {
    const { sim, v } = onTheRoof();
    drive(sim, v, 10, 6);
    expect(sim.roofCar).toBe(v.id);
    expect(Math.hypot(v.vx, v.vz)).toBeGreaterThan(6.5);
    // The driver stamps on the brakes (as one does after a crash: crashedDrivers pulls up hard).
    sim.traffic.set(v.id, createTrafficBrain(v.id, sim.city.nodeAt[17][10], sim.city.nodeAt[17][11]));
    (sim as unknown as { crashedDrivers: Map<number, number> }).crashedDrivers.set(v.id, sim.time + 99);
    for (let i = 0; i < 30 && sim.roofCar === v.id; i++) {
      sim.step(emptyInput(), DT);
    }
    expect(sim.roofCar).toBe(-1);
    for (let i = 0; i < 60 * 2; i++) sim.step(emptyInput(), DT);
    expect(sim.player.health).toBeLessThan(100);
    expect(sim.player.y).toBeLessThan(v.y + 1);
  });

  it('in traffic: a van taking a corner at speed shakes you off sooner or later', () => {
    const { sim, v } = onTheRoof();
    sim.traffic.set(v.id, createTrafficBrain(v.id, sim.city.nodeAt[17][10], sim.city.nodeAt[17][11]));
    let off = false;
    for (let i = 0; i < 60 * 40 && !off; i++) {
      sim.step(emptyInput(), DT);
      off = sim.roofCar !== v.id;
    }
    expect(off).toBe(true);
  });
});
