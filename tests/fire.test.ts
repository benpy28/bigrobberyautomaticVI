/**
 * Standing in a fire hurts (vehicle/fire.ts, sim.stepFire): a burning car or a wreck that went up
 * burns anyone on foot in or touching its flames, with a short lingering burn after; sitting in a
 * burning car hurts slowly; people keep out of the flames.
 */
import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import type { VehicleState } from '../src/vehicle/vehicle';
import { AFTERBURN, BURN_DPS, burnRate, cabinBurn, FIRE_REACH, fireExposure, newFireSource, vehicleFire, vehicleHeat, WRECK_FLAMES } from '../src/vehicle/fire';
import { createVehicle } from '../src/vehicle/vehicle';
import { PLAYER_MAX_HEALTH } from '../src/player/player';

const DT = 1 / 60;

describe('fire (pure)', () => {
  const v = createVehicle(1, 'sedan', 10, 20, 0.7);
  v.burning = 3;
  const s = newFireSource();
  it('flames cover the body, its roof and a metre round it; nothing beyond, above or below', () => {
    expect(vehicleFire(v, undefined, false, s)).toBe(true);
    expect(fireExposure(s, v.x, v.y + v.spec.height, v.z)).toBe(1); // on the roof
    const f = { x: Math.sin(v.heading), z: Math.cos(v.heading) };
    const nose = v.spec.length / 2;
    expect(fireExposure(s, v.x + f.x * (nose + 0.5), v.y, v.z + f.z * (nose + 0.5))).toBeCloseTo(0.5, 5);
    expect(fireExposure(s, v.x + f.x * (nose + FIRE_REACH + 0.05), v.y, v.z + f.z * (nose + FIRE_REACH + 0.05))).toBe(0);
    expect(fireExposure(s, v.x, v.y + 8, v.z)).toBe(0); // a balcony above
  });
  it('an unburnt car is no fire; a wreck burns out', () => {
    const c = createVehicle(2, 'sedan', 0, 0, 0);
    expect(vehicleFire(c, undefined, false, s)).toBe(false);
    c.alive = false;
    expect(vehicleHeat(c, 1)).toBeGreaterThan(0.9);
    expect(vehicleHeat(c, WRECK_FLAMES + 1)).toBe(0);
    expect(burnRate(1, 1)).toBe(BURN_DPS);
  });
  it('a burning cabin hurts slowly (time to get out before it goes up)', () => {
    let total = 0;
    const c = createVehicle(3, 'sedan', 0, 0, 0);
    for (let t = 0; t < 7; t += DT) {
      c.burning = t;
      total += cabinBurn(c) * DT;
    }
    expect(total).toBeGreaterThan(15);
    expect(total).toBeLessThan(PLAYER_MAX_HEALTH * 0.5);
  });
});

function quiet(seed = 21): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  (sim as unknown as { populate: () => void }).populate = () => {};
  return sim;
}

/** A wreck that has just gone up and landed, in a clear stretch of street. */
function wreck(sim: Simulation): VehicleState {
  const road = sim.city.roadsX[20];
  const x = road.c - road.lane;
  const z = sim.city.roadsZ[11].c + 25;
  for (const o of sim.vehicles) if (Math.hypot(o.x - x, o.z - z) < 80) o.x += 1e4;
  sim.player.x = x + 40;
  sim.player.z = z;
  sim.player.y = sim.city.groundHeight(x + 40, z);
  for (let i = 0; i < 10; i++) sim.step(emptyInput(), DT);
  const v = sim.spawnVehicle('sedan', x, z, 0);
  v.health = 1;
  v.burning = 6.99;
  for (let i = 0; i < 90; i++) sim.step(emptyInput(), DT);
  expect(v.alive).toBe(false);
  expect(sim.player.health).toBe(PLAYER_MAX_HEALTH);
  return v;
}

function onRoof(sim: Simulation, v: VehicleState): void {
  sim.player.x = v.x;
  sim.player.z = v.z;
  sim.player.y = v.y + v.spec.height;
  sim.player.vy = 0;
}

describe('in the city', () => {
  it('standing on a burning wreck\'s roof for 6 s kills you', () => {
    const sim = quiet();
    const v = wreck(sim);
    onRoof(sim, v);
    let hurtAt2 = 0;
    for (let i = 0; i < 6 * 60 && !sim.death; i++) {
      sim.step(emptyInput(), DT);
      if (i === 120) hurtAt2 = PLAYER_MAX_HEALTH - sim.player.health;
    }
    expect(hurtAt2).toBeGreaterThan(30); // a couple of seconds: badly hurt
    expect(sim.death).not.toBeNull();
  });

  it('stepping off after 1 s leaves you hurt but alive; the burn lingers a moment', () => {
    const sim = quiet();
    const v = wreck(sim);
    onRoof(sim, v);
    for (let i = 0; i < 60; i++) sim.step(emptyInput(), DT);
    const after1 = sim.player.health;
    expect(after1).toBeLessThan(PLAYER_MAX_HEALTH - 10);
    // Off and away.
    sim.player.x = v.x + 12;
    sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
    for (let i = 0; i < 5; i++) sim.step(emptyInput(), DT);
    expect(sim.playerBurn).toBeGreaterThan(0);
    for (let i = 0; i < (AFTERBURN + 1) * 60; i++) sim.step(emptyInput(), DT);
    expect(sim.player.health).toBeLessThan(after1);
    expect(sim.player.health).toBeGreaterThan(40);
    expect(sim.death).toBeNull();
    expect(sim.playerBurn).toBe(0);
  });

  it('standing well clear of a burning car does nothing', () => {
    const sim = quiet();
    const v = wreck(sim);
    sim.player.x = v.x + 6;
    sim.player.z = v.z;
    sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
    for (let i = 0; i < 120; i++) sim.step(emptyInput(), DT);
    expect(sim.player.health).toBe(PLAYER_MAX_HEALTH);
  });

  it('someone walking towards a fire turns away and never walks into the flames', () => {
    const sim = quiet();
    const v = wreck(sim);
    const p = sim.spawnPed(v.x, v.z - 9);
    p.y = sim.city.groundHeight(p.x, p.z);
    p.heading = 0; // facing the wreck (+z)
    p.mode = 'walk';
    p.navX = v.x;
    p.navZ = v.z + 12;
    const s = newFireSource();
    let closest = Infinity;
    let fled = false;
    for (let i = 0; i < 6 * 60; i++) {
      // Keep them walking at it (as if their route ran straight through).
      if (p.mode === 'walk' || p.mode === 'idle') {
        p.heading = 0;
        p.vx = 0;
        p.vz = p.walkSpeed;
        p.z += p.walkSpeed * DT;
      }
      sim.step(emptyInput(), DT);
      vehicleFire(v, 1, false, s);
      closest = Math.min(closest, Math.hypot(p.x - v.x, p.z - v.z));
      if ((p.mode as string) === 'flee') fled = true;
      expect(fireExposure(s, p.x, p.y, p.z)).toBe(0);
    }
    expect(p.alive).toBe(true);
    expect(fled).toBe(true);
    expect(closest).toBeGreaterThan(v.spec.length / 2 + 1);
    expect(p.health).toBe(p.maxHealth ?? 60);
  });

  it('a bystander burnt to death by a car fire that was not your doing is not your crime', () => {
    const sim = quiet();
    const v = wreck(sim);
    const p = sim.spawnPed(v.x, v.z);
    p.y = v.y;
    p.mode = 'cower';
    p.timer = 1e9;
    for (let i = 0; i < 10 * 60 && p.alive; i++) {
      p.x = v.x;
      p.z = v.z;
      sim.step(emptyInput(), DT);
    }
    expect(p.alive).toBe(false);
    expect(sim.wanted.stars).toBe(0);
    expect(sim.detection.witnesses.size).toBe(0);
  });
});
