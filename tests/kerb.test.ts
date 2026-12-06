import { describe, expect, it } from 'vitest';
import { createVehicle, speed, stepVehicle, type VehicleState } from '../src/vehicle/vehicle';
import type { VehicleKind } from '../src/vehicle/specs';
import { City } from '../src/world/city';
import { KERB_MAX_JOLT } from '../src/vehicle/kerbs';

const DT = 1 / 60;
/** Car injuries start at this jolt (simulation.ts), rider injuries at 4 (rider.ts). */
const CAR_INJURY_JOLT = 6;

/** Flat asphalt with the pavement (a kerb step) from z = 20 on. */
function kerbCity(): City {
  return {
    grip: 1,
    wetness: 0,
    surfaceKind: () => 'asphalt',
    raisedAt: (_x: number, z: number) => z > 20,
    gradient: () => ({ gx: 0, gz: 0 }),
    groundHeight: () => 0,
    surfaceAt: () => 0,
    clampToBounds: (x: number, z: number) => ({ x, z, hitX: false, hitZ: false }),
    forEachSolidNear: () => {},
  } as unknown as City;
}

interface Run {
  v: VehicleState;
  maxJolt: number;
  minPitch: number;
  maxPitch: number;
  before: number;
  after: number;
  bounces: number;
}

/** Coast straight at the kerb at `kmh` (heading 0 = +Z), then on along the pavement. */
function hitKerb(kind: VehicleKind, kmh: number, driver: 'player' | 'npc' = 'player', x = 0): Run {
  const v = createVehicle(3, kind, x, 0, 0);
  v.driver = driver;
  v.vz = kmh / 3.6;
  const city = kerbCity();
  const r: Run = { v, maxJolt: 0, minPitch: 0, maxPitch: 0, before: 0, after: 0, bounces: 0 };
  let lastSign = 0;
  for (let i = 0; i < 4 * 60; i++) {
    const near = v.z > 14 && v.z < 20;
    if (near) r.before = speed(v);
    stepVehicle(v, { throttle: 0, steer: 0, handbrake: false, boost: false }, DT, city);
    r.maxJolt = Math.max(r.maxJolt, v.jolt);
    if (v.z > 20 && v.z < 30) {
      r.minPitch = Math.min(r.minPitch, v.kerbPitch);
      r.maxPitch = Math.max(r.maxPitch, v.kerbPitch);
      const s = Math.sign(v.kerbPitchV);
      if (s && lastSign && s !== lastSign) r.bounces++;
      if (s) lastSign = s;
    }
    if (v.z > 26 && !r.after) r.after = speed(v);
  }
  return r;
}

describe('kerbs', () => {
  it('crossing a kerb at 50 km/h kicks the body and jolts the car, below any injury', () => {
    const r = hitKerb('sedan', 50);
    // Front wheels go up first: nose up (negative pitch), then the rear lifts it back.
    expect(r.minPitch).toBeLessThan(-0.01);
    expect(r.maxPitch).toBeGreaterThan(0.005);
    expect(r.maxJolt).toBeGreaterThan(0.5);
    expect(r.maxJolt).toBeLessThan(CAR_INJURY_JOLT);
    expect(r.maxJolt).toBeLessThanOrEqual(KERB_MAX_JOLT);
    // It costs some speed, not much.
    expect(r.after).toBeLessThan(r.before - 0.05);
    expect(r.after).toBeGreaterThan(r.before * 0.85);
    // No burst tyre at town speed.
    expect(r.v.flats).toBe(0);
    expect(r.v.health).toBe(r.v.spec.maxHealth);
  });

  it('is harder at speed', () => {
    expect(hitKerb('sedan', 90).maxJolt).toBeGreaterThan(hitKerb('sedan', 30).maxJolt);
  });

  it('sports cars bounce, trucks thud', () => {
    const sports = hitKerb('sports', 50);
    const truck = hitKerb('truck', 50);
    expect(sports.bounces).toBeGreaterThan(truck.bounces);
    expect(sports.maxPitch - sports.minPitch).toBeGreaterThan(truck.maxPitch - truck.minPitch);
  });

  it('off-roaders hardly notice', () => {
    expect(hitKerb('offroad', 50).maxJolt).toBeLessThan(hitKerb('sedan', 50).maxJolt);
  });

  it('a bike never gets a hurting jolt from a kerb', () => {
    expect(hitKerb('bike', 100).maxJolt).toBeLessThan(4);
  });

  it('hitting kerbs flat out bursts a tyre now and then (deterministically)', () => {
    let bursts = 0;
    for (let i = 0; i < 30; i++) if (hitKerb('sedan', 130, 'player', i * 0.37).v.flats) bursts++;
    expect(bursts).toBeGreaterThan(0);
    expect(bursts).toBeLessThan(30);
    const a = hitKerb('sedan', 130, 'player', 1.11).v.flats;
    expect(hitKerb('sedan', 130, 'player', 1.11).v.flats).toBe(a);
  });

  it('AI cars only rock: no speed loss, no jolt, no bursts', () => {
    const r = hitKerb('sedan', 130, 'npc');
    expect(r.minPitch).toBeLessThan(-0.01);
    expect(r.maxJolt).toBe(0);
    expect(r.v.flats).toBe(0);
    const ai = hitKerb('sedan', 50, 'npc');
    const plain = createVehicle(3, 'sedan', 0, 0, 0);
    plain.driver = 'npc';
    plain.vz = 50 / 3.6;
    const flat = { ...(kerbCity() as object), raisedAt: () => false } as unknown as City;
    for (let i = 0; i < 4 * 60; i++) stepVehicle(plain, { throttle: 0, steer: 0, handbrake: false, boost: false }, DT, flat);
    expect(speed(ai.v)).toBeCloseTo(speed(plain), 3);
  });

  it('the city knows where the kerb is: blocks are raised, roads are not', () => {
    const city = new City(1337);
    const road = city.roadsX[20];
    const zMid = (city.roadsZ[10].c + city.roadsZ[11].c) / 2;
    expect(city.raisedAt(road.c, zMid)).toBe(false);
    const b = city.blocks.find((k) => !k.park && city.raisedAt((k.box.minX + k.box.maxX) / 2, (k.box.minZ + k.box.maxZ) / 2));
    expect(b).toBeTruthy();
  });
});
