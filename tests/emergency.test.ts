/**
 * The fire service and the ambulance (emergency.ts rules, serviceRun.ts in the city): a burning
 * wreck near you gets a fire engine whose crew puts it out; someone lying badly hurt gets an
 * ambulance whose crew gets them back on their feet; a body is only collected once it's known.
 * Never while you're wanted, one of each at a time, sent from out of sight.
 */
import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { mayDispatch, needsMedic, SERVICE_MAX_STARS } from '../src/systems/emergency';
import type { VehicleState } from '../src/vehicle/vehicle';

const DT = 1 / 60;

describe('emergency rules (pure)', () => {
  it('nobody is sent in a chase, or twice at once', () => {
    expect(mayDispatch(0, false, 0)).toBe(true);
    expect(mayDispatch(SERVICE_MAX_STARS, false, 0)).toBe(false);
    expect(mayDispatch(0, true, 0)).toBe(false);
    expect(mayDispatch(0, false, 5)).toBe(false);
  });
  it('an ambulance for someone down and badly hurt, or a known body that has lain a while', () => {
    const base = { alive: true, health: 20, maxHealth: 100, down: 10, deadTime: 0 };
    expect(needsMedic(base, true)).toBe(true);
    expect(needsMedic({ ...base, health: 80 }, true)).toBe(false);
    expect(needsMedic({ ...base, down: 0 }, true)).toBe(false);
    expect(needsMedic({ ...base, alive: false, deadTime: 30 }, true)).toBe(true);
    expect(needsMedic({ ...base, alive: false, deadTime: 30 }, false)).toBe(false); // nobody knows yet
    expect(needsMedic({ ...base, alive: false, deadTime: 2 }, true)).toBe(false);
  });
});

function quiet(seed = 21): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

function scene(sim: Simulation): { x: number; z: number } {
  const road = sim.city.roadsX[20];
  const x = road.c - road.lane;
  const z = sim.city.roadsZ[11].c + 25;
  for (const o of sim.vehicles) if (Math.hypot(o.x - x, o.z - z) < 40 && o.spec.kind !== 'cablecar') o.x += 1e4;
  // You watch from the pavement 20 m off.
  sim.player.x = road.c + road.width / 2 + 2;
  sim.player.z = z - 20;
  sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
  return { x, z };
}

describe('in the city', () => {
  it('a burning wreck gets a fire engine, out of sight first, and its crew puts the fire out', () => {
    const sim = quiet();
    const { x, z } = scene(sim);
    const v: VehicleState = sim.spawnVehicle('sedan', x, z, 0);
    v.health = 1;
    v.burning = 6.99;
    for (let i = 0; i < 30; i++) sim.step(emptyInput(), DT);
    expect(v.alive).toBe(false);
    expect(sim.fireHeat(v)).toBeGreaterThan(0.9);
    let engine: VehicleState | null = null;
    let outAt = -1;
    for (let i = 0; i < 60 * 27 && outAt < 0; i++) {
      sim.step(emptyInput(), DT);
      const c = sim.services.calls.find((q) => q.kind === 'fire');
      if (c && !engine) {
        engine = sim.vehicleById(c.vehicle);
        expect(engine!.spec.kind).toBe('firetruck');
        expect(engine!.siren).toBe(true);
        expect(Math.hypot(engine!.x - x, engine!.z - z)).toBeGreaterThan(50);
        expect(sim.inView(engine!.x, engine!.z, engine!.y + 1.5)).toBe(false);
      }
      if (sim.fireHeat(v) === 0) outAt = i * DT;
    }
    expect(engine).not.toBeNull();
    // Out well before it would have burnt out on its own (28 s).
    expect(outAt).toBeGreaterThan(0);
    expect(sim.extinguished.has(v.id)).toBe(true);
    // ...and the engine drives off again.
    for (let i = 0; i < 60 * 30; i++) sim.step(emptyInput(), DT);
    expect(sim.services.calls.some((c) => c.target === v.id)).toBe(false);
    expect(!sim.vehicleById(engine!.id) || sim.traffic.has(engine!.id)).toBe(true);
    expect(sim.wanted.stars).toBe(0);
  }, 120_000);

  it('someone lying badly hurt gets an ambulance and is back on their feet', () => {
    const sim = quiet();
    const { x, z } = scene(sim);
    const p = sim.spawnPed(sim.city.roadsX[20].c + sim.city.roadsX[20].width / 2 + 1.5, z);
    p.health = 15;
    p.maxHealth = 100;
    p.down = 999;
    void x;
    let sent = false;
    for (let i = 0; i < 60 * 45 && p.health < 50; i++) {
      sim.step(emptyInput(), DT);
      if (sim.services.calls.some((c) => c.kind === 'medic' && c.target === p.id)) sent = true;
      p.down = Math.max(p.down ?? 0, p.health < 50 ? 5 : 0);
    }
    expect(sent).toBe(true);
    expect(p.alive).toBe(true);
    expect(p.health).toBeGreaterThanOrEqual(60);
  }, 120_000);

  it('nobody comes while you are wanted', () => {
    const sim = quiet();
    const { x, z } = scene(sim);
    sim.wanted.setMinimum(SERVICE_MAX_STARS);
    const v = sim.spawnVehicle('sedan', x, z, 0);
    v.health = 1;
    v.burning = 6.99;
    for (let i = 0; i < 60 * 6; i++) sim.step(emptyInput(), DT);
    expect(sim.services.calls.length).toBe(0);
  }, 120_000);
});
