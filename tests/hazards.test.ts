/**
 * Fires and fresh blast sites are hazards (AiContext.hazards, built by sim.stepFire): traffic swings
 * wide of a burning car in its lane when the other lane is clear, waits short of it when something
 * is coming, and people out walking turn back from where something just blew up.
 */
import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { createTrafficBrain, spawnPose, stepTraffic } from '../src/ai/traffic';
import { createVehicle, stepVehicle, type VehicleState } from '../src/vehicle/vehicle';
import { Rng } from '../src/core/rng';
import type { AiContext, Hazard } from '../src/ai/context';
import { FIRE_REACH } from '../src/vehicle/fire';
import { Simulation, BLAST_HAZARD_TIME } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';

const city = new City(1337);
const DT = 1 / 60;

function ctxFor(vehicles: VehicleState[], time: number, hazards: Hazard[]): AiContext {
  return {
    city, time, rng: new Rng(4), vehicles, peds: [], hazards,
    player: { x: 1e5, z: 1e5, vx: 0, vz: 0, heading: 0, vehicleId: null, onFoot: true, alive: true },
  };
}

/** A traffic car coming up a side street with a burning wreck in its lane ahead (and maybe someone coming the other way). */
function drive(oncoming: boolean) {
  const a = city.nodeAt[17][10];
  const b = city.nodeAt[17][11];
  let t = 0;
  while (!(city.lightState(b, 'z', t) === 'green' && city.lightState(b, 'z', t + 8) === 'green')) t += 0.25;
  const p1 = spawnPose(city, a, b, 0.12);
  const p2 = spawnPose(city, a, b, 0.55);
  const car = createVehicle(1, 'sedan', p1.x, p1.z, p1.heading);
  car.driver = 'npc';
  const wreck = createVehicle(2, 'sedan', p2.x, p2.z, p2.heading);
  wreck.alive = false;
  const hz: Hazard[] = [{ x: wreck.x, z: wreck.z, r: wreck.spec.width / 2 + FIRE_REACH + 0.6 }];
  const vs = [car, wreck];
  let other: VehicleState | null = null;
  if (oncoming) {
    // In the other lane beyond the wreck, coming down at 6 m/s.
    const p3 = spawnPose(city, b, a, 0.2);
    other = createVehicle(3, 'van', p3.x, p3.z, p3.heading);
    other.driver = 'npc';
    vs.push(other);
  }
  const brain = createTrafficBrain(1, a, b);
  const f = { x: Math.sin(car.heading), z: Math.cos(car.heading) };
  let minSide = Infinity;
  let passedAt = -1;
  let waited = false;
  let minSpeed = Infinity;
  for (let i = 0; i < 60 * 25 && passedAt < 0; i++) {
    stepVehicle(car, stepTraffic(brain, car, ctxFor(vs, t + i * DT, hz), DT), DT, city);
    if (i > 60) minSpeed = Math.min(minSpeed, Math.hypot(car.vx, car.vz));
    if (other) {
      other.vx = Math.sin(other.heading) * 6;
      other.vz = Math.cos(other.heading) * 6;
      other.x += other.vx * DT;
      other.z += other.vz * DT;
      // Waiting short of the fire while the van goes by.
      const ahead = (wreck.x - car.x) * f.x + (wreck.z - car.z) * f.z;
      const vanAhead = (other.x - car.x) * f.x + (other.z - car.z) * f.z;
      if (vanAhead > 0 && Math.hypot(car.vx, car.vz) < 0.5 && ahead > 4) waited = true;
    }
    const along = (car.x - wreck.x) * f.x + (car.z - wreck.z) * f.z;
    const lat = Math.abs((car.x - wreck.x) * f.z - (car.z - wreck.z) * f.x);
    if (Math.abs(along) < car.spec.length / 2 + wreck.spec.length / 2) minSide = Math.min(minSide, lat - car.spec.width / 2 - wreck.spec.width / 2);
    if (along > wreck.spec.length + 2) passedAt = i * DT;
  }
  return { car, minSide, passedAt, waited, minSpeed };
}

describe('traffic and fires', () => {
  it('goes round a burning wreck in its lane, wide of the flames, without stopping for long', () => {
    const r = drive(false);
    expect(r.passedAt).toBeGreaterThan(0);
    expect(r.passedAt).toBeLessThan(12);
    expect(r.minSide).toBeGreaterThan(FIRE_REACH);
    expect(r.car.impact).toBe(0);
    // It slows to go round, it doesn't sit behind it.
    expect(r.minSpeed).toBeGreaterThan(2);
  });

  it('with traffic coming the other way it waits short of the fire, then goes round', () => {
    const r = drive(true);
    expect(r.waited).toBe(true);
    expect(r.passedAt).toBeGreaterThan(0);
    expect(r.minSide).toBeGreaterThan(FIRE_REACH);
  });
});

describe('blast sites', () => {
  it('the sim lists a fresh blast site as a hazard for BLAST_HAZARD_TIME, and walkers turn back from it', () => {
    const sim = new Simulation(21);
    const road = sim.city.roadsX[20];
    const x = road.c + road.width / 2 + 2;
    const z = sim.city.roadsZ[11].c + 25;
    sim.player.x = x + 60;
    sim.player.z = z;
    sim.player.y = sim.city.groundHeight(sim.player.x, z);
    sim.peds = [];
    const p = sim.spawnPed(x, z - 12, 'civ');
    p.mode = 'walk';
    p.heading = 0; // walking towards it (+z)
    sim.explode(x, sim.city.groundHeight(x, z) + 0.5, z, 3, 10, false);
    sim.step(emptyInput(), DT);
    expect(sim.hazards.some((h) => Math.hypot(h.x - x, h.z - z) < 0.1)).toBe(true);
    // (Scared by the bang anyway; once it's quiet again and they set off the same way, they turn back.)
    p.mode = 'walk';
    p.x = x;
    p.z = z - 6.5;
    p.heading = 0;
    sim.step(emptyInput(), DT);
    expect(p.mode).toBe('flee');
    for (let i = 0; i < 60 * (BLAST_HAZARD_TIME + 1); i++) sim.step(emptyInput(), DT);
    expect(sim.hazards.some((h) => Math.hypot(h.x - x, h.z - z) < 0.1)).toBe(false);
  });
});
