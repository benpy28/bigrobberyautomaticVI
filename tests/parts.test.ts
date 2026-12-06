import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { bulletHitsCar } from '../src/vehicle/bullets';
import { DebrisField, partState, PARTS, type PartId } from '../src/vehicle/parts';
import { collideVehicles, createVehicle, speed, stepVehicle, type VehicleState } from '../src/vehicle/vehicle';
import type { City } from '../src/world/city';

const DT = 1 / 60;

/** Flat ground with one wall across the road at z = 20..21. */
const walled = {
  grip: 1, wetness: 0, surfaceKind: () => 'asphalt',
  gradient: () => ({ gx: 0, gz: 0 }), groundHeight: () => 0,
  clampToBounds: (x: number, z: number) => ({ x, z, hitX: false, hitZ: false }),
  forEachSolidNear: (_x: number, _z: number, _r: number, _y0: number, _y1: number, fn: (s: { box: object }) => void) => fn({ box: { minX: -10, maxX: 10, minZ: 20, maxZ: 21 } }),
} as unknown as City;

/** A sedan straight into the wall at `kmh`. */
function wallCrash(kmh: number): VehicleState {
  const v = createVehicle(1, 'sedan', 0, 10, 0);
  v.driver = 'player';
  v.vz = kmh / 3.6;
  for (let i = 0; i < 90; i++) stepVehicle(v, { throttle: 0, steer: 0, handbrake: false, boost: false }, DT, walled);
  return v;
}

const bad = (s: string) => s === 'loose' || s === 'detached';

describe('body parts: dented, hanging loose, fallen off', () => {
  it('a front-on crash at 50 km/h loosens (or knocks off) the front bumper and bonnet, and breaks the headlamps', () => {
    const v = wallCrash(50);
    expect(bad(partState(v, 'bumperF'))).toBe(true);
    expect(bad(partState(v, 'bonnet'))).toBe(true);
    expect(partState(v, 'lightFL') === 'detached' || partState(v, 'lightFR') === 'detached').toBe(true);
    // The back of the car is untouched.
    expect(partState(v, 'bumperR')).toBe('intact');
    expect(partState(v, 'boot')).toBe('intact');
    // A bumper hanging down drags on the road.
    if (partState(v, 'bumperF') === 'loose') expect(v.dragging).toBeGreaterThan(0);
  });

  it('a parking knock only dents; a big crash tears parts right off', () => {
    const knock = wallCrash(15);
    for (const p of PARTS) expect(bad(partState(knock, p)), p).toBe(false);
    const big = wallCrash(90);
    expect(partState(big, 'bumperF')).toBe('detached');
    expect(big.shed.length).toBeGreaterThan(0);
  });

  it('a side hit at 40 km/h leaves a door hanging open', () => {
    const a = createVehicle(1, 'sedan', 0, 0, Math.PI / 2); // facing +x: its left side faces -z
    const b = createVehicle(2, 'suv', 0.5, -4.2, 0);
    a.driver = 'npc';
    b.driver = 'npc';
    b.vz = 40 / 3.6;
    for (let i = 0; i < 40; i++) {
      b.z += b.vz * DT;
      collideVehicles(a, b);
    }
    const doors: PartId[] = ['doorFL', 'doorRL'];
    expect(doors.some((d) => bad(partState(a, d)))).toBe(true);
    // The far side's doors are fine.
    expect(partState(a, 'doorFR')).toBe('intact');
  });

  it('gunfire alone never takes panels off: only mirrors and lamps are shot away', () => {
    const v = createVehicle(1, 'sedan', 0, 0, 0);
    const rng = new Rng(5);
    for (let i = 0; i < 600; i++) {
      const a = (i / 600) * Math.PI * 2 * 7;
      bulletHitsCar(v, Math.sin(a) * 12, Math.cos(a) * 12, () => rng.next());
    }
    for (const p of PARTS) {
      if (p.startsWith('mirror') || p.startsWith('light')) continue;
      expect(bad(partState(v, p)), p).toBe(false);
    }
    expect(partState(v, 'mirrorL') === 'detached' || partState(v, 'mirrorR') === 'detached').toBe(true);
    expect(PARTS.filter((p) => p.startsWith('light')).some((p) => partState(v, p) === 'detached')).toBe(true);
  });

  it('parts that come off land in the road, settle, and a passing car knocks them about', () => {
    const v = wallCrash(90);
    const field = new DebrisField();
    field.collect(v);
    expect(field.list.length).toBeGreaterThan(0);
    expect(v.shed.length).toBe(0);
    for (let i = 0; i < 600; i++) field.step(DT, [], null, 0, 0);
    const d = field.list.find((x) => x.kind === 'bumper')!;
    expect(d).toBeDefined();
    expect(d.y).toBeLessThan(0.3);
    expect(Math.hypot(d.vx, d.vz)).toBeLessThan(0.05);
    // A car drives over it.
    const car = createVehicle(9, 'sedan', d.x, d.z - 6, 0);
    car.vz = 12;
    const before = { x: d.x, z: d.z };
    for (let i = 0; i < 60; i++) {
      car.z += car.vz * DT;
      field.step(DT, [car], null, 0, 0);
    }
    expect(Math.hypot(d.x - before.x, d.z - before.z)).toBeGreaterThan(1);
    expect(speed(car)).toBeGreaterThan(11); // debris never stops a car
  });

  it('is deterministic', () => {
    const a = wallCrash(70);
    const b = wallCrash(70);
    expect(a.parts).toEqual(b.parts);
    const fa = new DebrisField();
    const fb = new DebrisField();
    fa.collect(a);
    fb.collect(b);
    for (let i = 0; i < 200; i++) {
      fa.step(DT, [], null, 0, 0);
      fb.step(DT, [], null, 0, 0);
    }
    expect(fa.list).toEqual(fb.list);
  });

  it('debris is capped', () => {
    const field = new DebrisField();
    for (let k = 0; k < 10; k++) field.collect(wallCrash(100));
    expect(field.list.length).toBeLessThanOrEqual(30);
  });
});
