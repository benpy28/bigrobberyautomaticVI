import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { collideVehicles, createVehicle, forwardSpeed, lateralLimit, speed, stepVehicle, VehicleInput } from '../src/vehicle/vehicle';

const DT = 1 / 60;
const city = new City(1337);
const gas: VehicleInput = { throttle: 1, steer: 0, handbrake: false, boost: false };

function run(v: ReturnType<typeof createVehicle>, input: VehicleInput, seconds: number, c: City | null = null) {
  for (let i = 0; i < Math.round(seconds / DT); i++) stepVehicle(v, input, DT, c);
}

describe('vehicle physics', () => {
  /** Seconds to reach 100 km/h from a standstill (Infinity if never). */
  function zeroTo100(kind: Parameters<typeof createVehicle>[1]): number {
    const v = createVehicle(1, kind, 0, 0, 0);
    for (let i = 0; i < 60 * 30; i++) {
      stepVehicle(v, gas, DT, null);
      if (forwardSpeed(v) >= 27.78) return i * DT;
    }
    return Infinity;
  }

  it('ordinary cars accelerate like real ones; sports cars are quicker', () => {
    const sedan = zeroTo100('sedan');
    const compact = zeroTo100('compact');
    const sports = zeroTo100('sports');
    const supercar = zeroTo100('supercar');
    expect(sedan).toBeGreaterThan(7);
    expect(sedan).toBeLessThan(13);
    expect(compact).toBeGreaterThan(8);
    expect(sports).toBeLessThan(sedan);
    expect(supercar).toBeLessThan(sports);
    expect(supercar).toBeGreaterThan(2.5);
  });

  it('reaches but does not exceed its top speed', () => {
    const v = createVehicle(1, 'sedan', 0, 0, 0);
    run(v, gas, 60);
    expect(forwardSpeed(v)).toBeGreaterThan(v.spec.maxSpeed * 0.9);
    expect(forwardSpeed(v)).toBeLessThanOrEqual(v.spec.maxSpeed * 1.01);
  });

  it('brakes from 100 km/h in a realistic distance (ABS, tyre-limited)', () => {
    const v = createVehicle(1, 'sedan', 0, 0, 0);
    v.vz = 27.78;
    let i = 0;
    while (forwardSpeed(v) > 0.3 && i++ < 600) stepVehicle(v, { ...gas, throttle: -1 }, DT, null);
    expect(v.z).toBeGreaterThan(30);
    expect(v.z).toBeLessThan(50);
  });

  it('nitro gives more speed and drains', () => {
    const a = createVehicle(1, 'sports', 0, 0, 0);
    const b = createVehicle(2, 'sports', 0, 0, 0);
    a.vz = b.vz = 38; // above the traction limit nitro shows: it adds power, not grip
    run(a, gas, 3);
    run(b, { ...gas, boost: true }, 3);
    expect(forwardSpeed(b)).toBeGreaterThan(forwardSpeed(a));
    expect(b.nitro).toBeLessThan(1);
  });

  it('brakes to a stop, then reverses slowly', () => {
    const v = createVehicle(1, 'sports', 0, 0, 0);
    run(v, gas, 4);
    expect(forwardSpeed(v)).toBeGreaterThan(15);
    let minAbs = Infinity;
    for (let i = 0; i < 240; i++) {
      stepVehicle(v, { ...gas, throttle: -1 }, DT, null);
      minAbs = Math.min(minAbs, Math.abs(forwardSpeed(v)));
    }
    expect(minAbs).toBeLessThan(1);
    run(v, { ...gas, throttle: -1 }, 4);
    expect(forwardSpeed(v)).toBeLessThan(-3);
    expect(forwardSpeed(v)).toBeGreaterThanOrEqual(-v.spec.reverseMax - 0.5);
  });

  it('steering right (positive) turns clockwise from above: heading decreases', () => {
    const v = createVehicle(1, 'compact', 0, 0, 0);
    v.vz = 12;
    run(v, { ...gas, steer: 1 }, 0.6);
    expect(v.heading).toBeLessThan(-0.1);
    expect(v.x).toBeLessThan(0);
  });

  it('gentle steering holds a smooth arc within the tyre limit', () => {
    const v = createVehicle(1, 'sedan', 0, 0, 0);
    v.vz = 20;
    run(v, { ...gas, throttle: 0.25, steer: 0.12 }, 3);
    const lat = Math.abs(v.yawRate * forwardSpeed(v));
    expect(lat).toBeGreaterThan(2);
    expect(lat).toBeLessThan(lateralLimit(v.spec) * 1.05);
    expect(Math.abs(v.slip)).toBeLessThan(1.5);
  });

  it('handbrake breaks the rear loose (big slide) and is reported as skidding', () => {
    const grip = createVehicle(1, 'muscle', 0, 0, 0);
    const drift = createVehicle(2, 'muscle', 0, 0, 0);
    grip.vz = drift.vz = 20;
    let maxGrip = 0;
    let maxDrift = 0;
    let skid = false;
    for (let i = 0; i < 90; i++) {
      stepVehicle(grip, { ...gas, throttle: 0.2, steer: 0.4 }, DT, null);
      stepVehicle(drift, { ...gas, throttle: 0.2, steer: 0.4, handbrake: i < 40 }, DT, null);
      maxGrip = Math.max(maxGrip, Math.abs(grip.slip));
      maxDrift = Math.max(maxDrift, Math.abs(drift.slip));
      skid ||= drift.skidding;
    }
    expect(maxDrift).toBeGreaterThan(maxGrip * 1.5);
    expect(skid).toBe(true);
  });

  it('is deterministic', () => {
    const a = createVehicle(1, 'sports', 0, 0, 0.3);
    const b = createVehicle(1, 'sports', 0, 0, 0.3);
    for (let i = 0; i < 600; i++) {
      const input = { throttle: Math.sin(i * 0.05), steer: Math.cos(i * 0.03), handbrake: i % 90 < 20, boost: i % 200 < 50 };
      stepVehicle(a, input, DT, city);
      stepVehicle(b, input, DT, city);
    }
    expect(a).toEqual(b);
  });

  it('crashing into a building stops the car and damages it', () => {
    // Aim straight at the door of a building whose door faces west: cars must not fit through.
    const b = city.buildings.find((q) => q.door.side === 'x-')!;
    const z = b.door.z;
    const v = createVehicle(1, 'compact', b.box.minX - 30, z, Math.PI / 2); // facing +X towards the door
    run(v, gas, 6, city);
    expect(v.x).toBeLessThan(b.box.minX);
    expect(v.health).toBeLessThan(v.spec.maxHealth);
  });

  it('ramps launch the car into the air', () => {
    const r = city.ramps.find((q) => q.dir === 'z+')!;
    const x = (r.box.minX + r.box.maxX) / 2;
    const v = createVehicle(1, 'sports', x, r.box.minZ - 4, 0);
    v.vz = 35;
    let air = false;
    let maxY = 0;
    for (let i = 0; i < 120; i++) {
      stepVehicle(v, gas, DT, city);
      air ||= v.airborne;
      maxY = Math.max(maxY, v.y);
    }
    expect(air).toBe(true);
    expect(maxY).toBeGreaterThan(r.height);
  });

  it('vehicle collisions conserve momentum roughly and push cars apart', () => {
    const a = createVehicle(1, 'compact', 0, 0, 0);
    const b = createVehicle(2, 'compact', 0, 3.3, 0);
    a.vz = 20;
    const before = a.spec.mass * a.vz + b.spec.mass * b.vz;
    const impact = collideVehicles(a, b);
    expect(impact).toBeGreaterThan(15);
    const after = a.spec.mass * a.vz + b.spec.mass * b.vz;
    expect(after).toBeCloseTo(before, 3);
    expect(b.vz).toBeGreaterThan(a.vz);
    expect(speed(a)).toBeLessThan(20);
  });
});
