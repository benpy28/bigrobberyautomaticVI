import { describe, expect, it } from 'vitest';
import { createVehicle, speed } from '../src/vehicle/vehicle';
import { City } from '../src/world/city';
import { Foliage, type FoliageItem } from '../src/world/foliage';
import { RESET_AGE, RESET_DIST } from '../src/world/knockdown';

const DT = 1 / 60;

/** One hedge segment across the road ahead (running along x), the car heading +z towards it. */
function hedgeAhead(): { fol: Foliage; item: FoliageItem } {
  const item: FoliageItem = { kind: 'hedge', x: 0, z: 10, ax: 1, az: 0, hl: 1.2, hw: 0.4, h: 1.4, mass: 260, seed: 0.3 };
  return { fol: new Foliage({ items: [item] }), item };
}

/** Drive straight through (no tyre model: just the contact), returning the speed after. */
function driveThrough(kind: 'sedan' | 'bus' | 'compact', v0: number, driver: 'player' | 'npc' = 'player') {
  const { fol } = hedgeAhead();
  const v = createVehicle(1, kind, 0, 0, 0);
  v.driver = driver;
  v.vz = v0;
  for (let t = 0; t < 3; t += DT) {
    v.z += v.vz * DT;
    fol.collide(v, t, DT);
  }
  return { fol, after: speed(v) };
}

describe('bushes and hedges', () => {
  it('driving through a hedge at 50 km/h slows the car but never stops it, and flattens the hedge', () => {
    const { fol, after } = driveThrough('sedan', 50 / 3.6);
    expect(after).toBeLessThan((50 / 3.6) * 0.92);
    expect(after).toBeGreaterThan((50 / 3.6) * 0.6);
    expect(fol.flat.has(0)).toBe(true);
    const f = fol.flat.get(0)!;
    expect(f.dz).toBeCloseTo(1, 3); // pushed over the way the car went
  });

  it('a heavy bus barely notices; a light car loses more; AI cars keep the forgiving contact', () => {
    const bus = driveThrough('bus', 12).after / 12;
    const compact = driveThrough('compact', 12).after / 12;
    const npc = driveThrough('compact', 12, 'npc').after / 12;
    expect(bus).toBeGreaterThan(compact);
    expect(npc).toBeGreaterThan(compact);
    expect(npc).toBeGreaterThan(0.9);
  });

  it('grows back once you are well away and some time has passed (like knocked-down props)', () => {
    const { fol } = driveThrough('sedan', 12);
    fol.tidy(0, 0, 10);
    expect(fol.flat.size).toBe(1); // too soon, too close
    fol.tidy(RESET_DIST + 50, 0, 10 + RESET_AGE + 5);
    expect(fol.flat.size).toBe(0);
  });

  it('the city has hedges round the Palm Crest villas and bushes in the parks, deterministically', () => {
    const a = new Foliage(new City(1337));
    const b = new Foliage(new City(1337));
    expect(a.items.filter((i) => i.kind === 'hedge').length).toBeGreaterThan(20);
    expect(a.items.filter((i) => i.kind === 'bush').length).toBeGreaterThan(20);
    expect(a.items.map((i) => [i.x, i.z, i.h])).toEqual(b.items.map((i) => [i.x, i.z, i.h]));
  });
});
