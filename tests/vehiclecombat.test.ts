import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { weaponIndex } from '../src/player/player';
import { bulletHitsCar } from '../src/vehicle/bullets';
import { createVehicle, stepVehicle, type VehicleState } from '../src/vehicle/vehicle';
import { rolloverJolt } from '../src/vehicle/rollover';
import { boatJolt, holeHull } from '../src/vehicle/boat';

const DT = 1 / 60;

function empty(seed = 12): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  sim.vehicles = [];
  sim.police.clear();
  sim.traffic.clear();
  return sim;
}

function onStreet(sim: Simulation, kind: Parameters<Simulation['spawnVehicle']>[0], heading = 0): VehicleState {
  const road = sim.city.roadsX[20];
  const z = sim.city.roadsZ[11].c + 25;
  const v = sim.spawnVehicle(kind, road.c, z, heading);
  v.y = sim.city.groundHeight(v.x, v.z);
  return v;
}

function drive(sim: Simulation, v: VehicleState): void {
  v.driver = 'player';
  sim.mode = { mode: 'driving', vehicleId: v.id, timer: 0, jacking: false };
  sim.player.x = v.x;
  sim.player.z = v.z;
}

type Shooter = { policeShot(x: number, y: number, z: number, chance: number, gun?: string): void };

describe('armour on wheels', () => {
  it('in a tank small arms cannot touch you: no glass, no tyres, no way in', () => {
    const sim = empty();
    const tank = onStreet(sim, 'tank');
    drive(sim, tank);
    for (let i = 0; i < 80; i++) (sim as unknown as Shooter).policeShot(tank.x + 15, tank.y + 1.4, tank.z + 10, 1, 'rifle');
    expect(sim.player.health).toBe(100);
    expect(tank.flats).toBe(0);
    expect(tank.glass).toBe(0);
    expect(tank.health).toBeGreaterThan(tank.spec.maxHealth * 0.9);
  });

  it('armoured glass (armoured van, SWAT truck) lets far fewer rounds through than a car window', () => {
    let car = 0;
    let van = 0;
    let n = 0;
    const r = () => ((n = (n * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let i = 0; i < 600; i++) {
      const a = createVehicle(1, 'sedan', 0, 0, 0);
      const b = createVehicle(2, 'armored', 0, 0, 0);
      if (bulletHitsCar(a, 10, 0, r).throughToYou) car++;
      if (bulletHitsCar(b, 10, 0, r).throughToYou) van++;
    }
    expect(van).toBeLessThan(car * 0.45);
  });
});

describe('people inside vehicles', () => {
  it('a crash hurts the passenger as well as the driver', () => {
    const sim = empty();
    let v = onStreet(sim, 'sedan');
    while (v.id % 3 !== 0) v = onStreet(sim, 'sedan');
    v.driver = 'npc';
    expect(sim.hasPassenger(v)).toBe(true);
    v.jolt = 22;
    (sim as unknown as { stepCrashInjuries(): void }).stepCrashInjuries();
    const ph = (sim as unknown as { passengerHealth: Map<number, number> }).passengerHealth.get(v.id) ?? 100;
    expect(ph).toBeLessThan(100);
    expect(v.occupantHealth).toBeLessThan(100);
  });

  it('a rollover at speed is a real crash; tipping over at a crawl is not', () => {
    expect(rolloverJolt(2, 1, false)).toBeLessThan(14);
    expect(rolloverJolt(30, 3, false)).toBeGreaterThan(14);
    expect(rolloverJolt(30, 3, true)).toBeGreaterThan(rolloverJolt(30, 3, false));
    const sim = empty();
    const car = onStreet(sim, 'sedan');
    drive(sim, car);
    // Already rolling hard towards the roof at 30 m/s.
    car.vx = 30;
    car.tip = 2.9;
    car.tipRate = 4;
    const hurt: number[] = [];
    sim.bus.on('playerHurt', (e) => hurt.push(e.amount));
    for (let i = 0; i < 10 && !car.overturned; i++) sim.step(emptyInput(), DT);
    expect(car.overturned).toBe(true);
    expect(hurt.length).toBeGreaterThan(0);
    expect(sim.player.health).toBeLessThan(100);
  });

  it('people sitting in a burning car burn', () => {
    const sim = empty();
    let v = onStreet(sim, 'sedan');
    while (v.id % 3 !== 0) v = onStreet(sim, 'sedan');
    v.driver = 'npc';
    v.health = v.spec.maxHealth * 0.1;
    v.burning = 3;
    sim.player.x = v.x + 30;
    sim.player.z = v.z;
    for (let i = 0; i < 60; i++) sim.step(emptyInput(), DT);
    expect(v.occupantHealth).toBeLessThan(100);
  });

  it('a blast next to a car hurts the people in it (not yours: no crime)', () => {
    const sim = empty();
    const v = onStreet(sim, 'sedan');
    v.driver = 'npc';
    v.health = v.spec.maxHealth * 50;
    sim.explode(v.x + 3, v.y + 1, v.z, 7, 120, false);
    expect(v.occupantHealth).toBeLessThan(100);
  });
});

describe('your rounds on other cars', () => {
  it('rounds into the front hole the radiator: the engine loses power', () => {
    const sim = empty();
    const car = onStreet(sim, 'sedan');
    sim.player.owned[weaponIndex('pistol')] = sim.player.carried[weaponIndex('pistol')] = true;
    sim.player.weapon = weaponIndex('pistol');
    // Stand 8 m ahead of the grille, aim at the bonnet line (0.7 m up).
    sim.player.x = car.x;
    sim.player.z = car.z + car.spec.length / 2 + 8;
    sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
    const yaw = Math.PI;
    const ty = car.y + 0.75;
    const pitch = Math.atan2(ty - (sim.player.y + 1.45), 8);
    for (let i = 0; i < 6 * 30; i++) {
      const fire = i % 30 === 0;
      sim.step({ ...emptyInput(), cameraYaw: yaw, aimYaw: yaw, aimPitch: pitch, aim: true, fire, firePressed: fire }, DT);
    }
    expect(car.damage.front).toBeGreaterThan(0.15);
    expect(car.holes.length).toBeGreaterThan(0);
    // Less power: slower off the line than an undamaged car.
    const a = createVehicle(1, 'sedan', 0, 0, 0);
    const b = createVehicle(2, 'sedan', 0, 0, 0);
    b.damage.front = car.damage.front;
    for (let i = 0; i < 600; i++) {
      stepVehicle(a, { throttle: 1, steer: 0, handbrake: false, boost: false }, DT, null);
      stepVehicle(b, { throttle: 1, steer: 0, handbrake: false, boost: false }, DT, null);
    }
    expect(Math.hypot(b.vx, b.vz)).toBeLessThan(Math.hypot(a.vx, a.vz) * 0.97);
  });

  it('a car on its roof or side is hit where it lies, not where it stood', () => {
    const sim = empty();
    const car = onStreet(sim, 'sedan');
    const ray = sim as unknown as { rayVsVehicle(v: VehicleState, ...a: number[]): number };
    // Upright the roof is ~1.67 m up (on its wheels): a round at 1.55 m across the middle hits it.
    const across = (y: number) => ray.rayVsVehicle(car, car.x - 10, car.y + y, car.z, 1, 0, 0, 30);
    expect(across(1.55)).toBeGreaterThan(0);
    // On its roof the body is only its own height (no wheels under it): that round flies over.
    car.tip = Math.PI;
    car.overturned = true;
    expect(across(1.55)).toBeLessThan(0);
    expect(across(0.6)).toBeGreaterThan(0);
    // On its side it stands as tall as it is wide.
    car.tip = Math.PI / 2;
    expect(across(car.spec.width - 0.1)).toBeGreaterThan(0);
  });
});

describe('boats', () => {
  it('ramming the shore hurts, and a smashed boat sinks without a fireball', () => {
    expect(boatJolt(25)).toBeGreaterThan(14);
    const v = createVehicle(1, 'speedboat', 0, 0, 0);
    expect(holeHull(v, v.spec.maxHealth * 2)).toBe(true);
    expect(v.alive).toBe(false);
  });

  it('a boat smashed on the quay sinks and you swim', () => {
    const sim = empty();
    const w = sim.city.water.find((r) => r.name && r.moor) ?? sim.city.water[0];
    let spot: { x: number; z: number } | null = null;
    for (let x = w.box.minX; x < w.box.maxX && !spot; x += 2) {
      for (let z = w.box.minZ; z < w.box.maxZ && !spot; z += 2) if (sim.city.waterAt(x, z) && sim.city.waterAt(x + 3, z) && sim.city.waterAt(x - 3, z) && sim.city.waterAt(x, z + 3) && sim.city.waterAt(x, z - 3)) spot = { x, z };
    }
    expect(spot).not.toBeNull();
    const boat = sim.spawnVehicle('speedboat', spot!.x, spot!.z, 0);
    boat.y = sim.city.waterLevelAt(boat.x, boat.z)!;
    drive(sim, boat);
    const before = sim.counters.explosions;
    boat.health = 5;
    // Full speed into whatever edge is ahead.
    for (let i = 0; i < 600 && boat.alive; i++) {
      boat.vx = Math.sin(boat.heading) * 22;
      boat.vz = Math.cos(boat.heading) * 22;
      sim.step({ ...emptyInput(), moveZ: 1 }, DT);
    }
    expect(boat.alive).toBe(false);
    expect(sim.counters.explosions).toBe(before);
    expect(sim.player.swimming).toBe(true);
    expect(sim.playerVehicle).toBeNull();
  });

  it('the crew on an open deck can be shot', () => {
    const sim = empty();
    const w = sim.city.water[0];
    let spot: { x: number; z: number } | null = null;
    for (let x = w.box.minX; x < w.box.maxX && !spot; x += 2) {
      for (let z = w.box.minZ; z < w.box.maxZ && !spot; z += 2) if (sim.city.waterAt(x, z) && sim.city.waterAt(x + 4, z) && sim.city.waterAt(x - 4, z)) spot = { x, z };
    }
    const boat = sim.spawnVehicle('speedboat', spot!.x, spot!.z, Math.PI / 2);
    boat.y = sim.city.waterLevelAt(boat.x, boat.z)!;
    boat.driver = 'npc';
    const hit = (sim as unknown as { traceRound(...a: number[]): { kind: string; id: number } }).traceRound(boat.x, boat.y + boat.spec.height + 0.5, boat.z + 12, 0, 0, -1, 20);
    expect(hit.kind).toBe('vehicle');
    expect(hit.id).toBe(boat.id);
  });
});
