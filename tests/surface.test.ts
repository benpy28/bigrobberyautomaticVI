import { describe, expect, it } from 'vitest';
import { emptyInput } from '../src/core/input';
import { createPlayer, stepPlayerOnFoot } from '../src/player/player';
import { createVehicle, speed, stepVehicle, type VehicleState } from '../src/vehicle/vehicle';
import type { VehicleKind } from '../src/vehicle/specs';
import { City } from '../src/world/city';
import { surfaceFor, surfaceNoise, wetSurface, type SurfaceKind } from '../src/world/surface';

const DT = 1 / 60;

/** A flat, endless test ground made entirely of one surface. */
function ground(kind: SurfaceKind, wetness = 0): City {
  return {
    grip: 1 - 0.25 * wetness,
    wetness,
    surfaceKind: () => wetSurface(kind, wetness),
    gradient: () => ({ gx: 0, gz: 0 }),
    groundHeight: () => 0,
    surfaceAt: () => 0,
    clampToBounds: (x: number, z: number) => ({ x, z, hitX: false, hitZ: false }),
    forEachSolidNear: () => {},
    water: [],
    beach: { minX: 1e6, maxX: 1e6, minZ: 0, maxZ: 0 },
    coastX: () => 1e6,
    bounds: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 },
    isBridge: () => false,
  } as unknown as City;
}

/** Full throttle in a straight line: speed after 5 s and the top speed within 40 s. */
function sprint(kind: VehicleKind, surf: SurfaceKind): { at5: number; top: number; v: VehicleState } {
  const v = createVehicle(1, kind, 0, 0, 0);
  v.driver = 'player';
  const city = ground(surf);
  let at5 = 0;
  let top = 0;
  for (let i = 0; i < 40 * 60; i++) {
    stepVehicle(v, { throttle: 1, steer: 0, handbrake: false, boost: false }, DT, city);
    if (i === 5 * 60) at5 = speed(v);
    top = Math.max(top, speed(v));
  }
  return { at5, top, v };
}

/** Braking distance from 50 km/h. */
function stopping(surf: SurfaceKind, wetness = 0): number {
  const v = createVehicle(1, 'sedan', 0, 0, 0);
  v.driver = 'player';
  v.vz = 50 / 3.6;
  const city = ground(surf, wetness);
  for (let i = 0; i < 20 * 60 && speed(v) > 0.05; i++) stepVehicle(v, { throttle: -1, steer: 0, handbrake: false, boost: false }, DT, city);
  return v.z;
}

describe('driving surfaces', () => {
  it('sand: a car accelerates far slower and tops out well below its road speed', () => {
    const road = sprint('sedan', 'asphalt');
    const sand = sprint('sedan', 'sand');
    expect(sand.at5).toBeLessThan(road.at5 * 0.6);
    expect(sand.top).toBeLessThan(road.top * 0.6);
    expect(sand.top).toBeGreaterThan(8); // slow going, but you still get through
  });

  it('grass has less grip than asphalt (longer stops), and wet grass is worse again', () => {
    const asphalt = stopping('asphalt');
    const grass = stopping('grass');
    const wet = stopping('grass', 0.6);
    expect(grass).toBeGreaterThan(asphalt * 1.2);
    expect(wet).toBeGreaterThan(grass * 1.15);
    expect(surfaceFor('grass', { kind: 'sedan' }, 0, 1).mu).toBeLessThan(0.75);
  });

  it('off-road vehicles cope with sand far better than a sports car', () => {
    const sports = sprint('sports', 'sand');
    const offroad = sprint('offroad', 'sand');
    const pickup = sprint('pickup', 'sand');
    expect(offroad.top).toBeGreaterThan(sports.top * 1.6);
    expect(pickup.top).toBeGreaterThan(sports.top * 1.6);
    // Relative to what they do on the road, the gap is even bigger.
    const sportsKeep = sports.top / sprint('sports', 'asphalt').top;
    const offKeep = offroad.top / sprint('offroad', 'asphalt').top;
    expect(offKeep).toBeGreaterThan(sportsKeep * 2.5);
  });

  it('dirt is loose (lower peak grip, keeps more of it sliding); rain turns dirt and soaked lawns to mud', () => {
    const dirt = { ...surfaceFor('dirt', { kind: 'sedan' }, 0, 1) };
    expect(dirt.mu).toBeLessThan(0.8);
    expect(dirt.slide).toBeGreaterThan(0.9);
    expect(wetSurface('dirt', 0.5)).toBe('mud');
    expect(wetSurface('grass', 0.5)).toBe('grass');
    expect(wetSurface('grass', 0.9)).toBe('mud');
    expect(surfaceFor('mud', { kind: 'sedan' }, 1, 0.75).mu).toBeLessThan(dirt.mu);
  });

  it('cobbles rumble (body jitter at speed), asphalt does not', () => {
    const run = (surf: SurfaceKind) => {
      const v = createVehicle(1, 'sedan', 0, 0, 0);
      v.driver = 'player';
      v.vz = 14;
      let jitter = 0;
      for (let i = 0; i < 120; i++) {
        stepVehicle(v, { throttle: 0.3, steer: 0, handbrake: false, boost: false }, DT, ground(surf));
        jitter = Math.max(jitter, Math.abs(v.bump));
      }
      return jitter;
    };
    expect(run('asphalt')).toBe(0);
    expect(run('cobbles')).toBeGreaterThan(0.003);
  });

  it('surfaces are deterministic: the same drive gives the same result', () => {
    const a = sprint('hatch', 'sand').v;
    const b = sprint('hatch', 'sand').v;
    expect([a.x, a.z, a.heading, a.vx, a.vz]).toEqual([b.x, b.z, b.heading, b.vx, b.vz]);
    expect(surfaceNoise(12.3, -4.5, 7)).toBe(surfaceNoise(12.3, -4.5, 7));
    for (let i = 0; i < 50; i++) expect(Math.abs(surfaceNoise(i * 1.37, i * -0.71))).toBeLessThanOrEqual(1);
  });

  it('a motorbike crawling through sand wobbles and goes over; at speed, or on asphalt, it does not', () => {
    const crawl = (surf: SurfaceKind, target: number) => {
      const v = createVehicle(1, 'bike', 0, 0, 0);
      v.driver = 'player';
      let fell = false;
      for (let i = 0; i < 10 * 60 && !fell; i++) {
        const thr = speed(v) < target ? 0.4 : -0.2;
        stepVehicle(v, { throttle: thr, steer: 0.2, handbrake: false, boost: false }, DT, ground(surf));
        if (v.toppled) fell = true;
      }
      return fell;
    };
    expect(crawl('sand', 2.5)).toBe(true);
    expect(crawl('asphalt', 2.5)).toBe(false);
    expect(crawl('sand', 12)).toBe(false);
  });

  it('on foot: sand is slower going and a sprint fades to a jog', () => {
    const run = (surf: SurfaceKind, sprint: boolean, seconds: number) => {
      const p = createPlayer(0, 0);
      const inp = { ...emptyInput(), moveZ: 1, sprint };
      let sp = 0;
      for (let i = 0; i < seconds * 60; i++) {
        stepPlayerOnFoot(p, inp, DT, ground(surf));
        sp = Math.hypot(p.vx, p.vz);
      }
      return sp;
    };
    expect(run('sand', false, 2)).toBeLessThan(run('concrete', false, 2) * 0.85);
    const sandEarly = run('sand', true, 1.5);
    const sandLate = run('sand', true, 9);
    expect(sandEarly).toBeLessThan(run('concrete', true, 1.5) * 0.8);
    expect(sandLate).toBeLessThan(sandEarly * 0.8);
  });

  it('the city knows its ground: beach sand, road asphalt, park lawns, plaza paving, shallows', () => {
    const city = new City(1337);
    const b = city.beach;
    expect(city.surfaceKind(b.minX + 20, 0)).toBe('sand');
    expect(city.surfaceKind(b.maxX - 1, 0)).toBe('water');
    const road = city.roadsX[20];
    expect(city.surfaceKind(road.c, city.roadsZ[11].c + 25)).toBe('asphalt');
    const park = city.blocks.find((k) => k.park && !k.lake && city.superblockOf(k.bx, k.bz) < 0)!;
    const mid = { x: (park.box.minX + park.box.maxX) / 2 + 6, z: (park.box.minZ + park.box.maxZ) / 2 - 12 };
    expect(['grass', 'dirt']).toContain(city.surfaceKind(mid.x, mid.z));
    expect(city.surfaceKind(park.box.minX + 1, mid.z)).not.toBe('grass');
    const plaza = city.closedAreas().find((a) => a.kind === 'plaza');
    if (plaza) expect(city.surfaceKind((plaza.box.minX + plaza.box.maxX) / 2, (plaza.box.minZ + plaza.box.maxZ) / 2)).toBe('cobbles');
    // Rain turns the park paths to mud.
    const path = { x: park.box.minX + 3.5, z: park.box.minZ + 3.5 + ((park.box.maxZ - park.box.minZ - 6) / (park.box.maxX - park.box.minX - 6)) * 0.5 };
    expect(city.groundKind(path.x, path.z)).toBe('dirt');
    city.wetness = 0.6;
    expect(city.surfaceKind(path.x, path.z)).toBe('mud');
  });
});
