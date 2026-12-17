/**
 * Rain lands on what is drawn (rainFloor.ts): the water over canals and lakes (not the street 1.7 m
 * above it), bridge decks, roofs, and the drawn ground; and a drop blown by the wind is aimed so it
 * comes down where its floor was taken.
 */
import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { rainFloor, shelfHeight, upwind } from '../src/render/rainFloor';

describe('rainFloor', () => {
  const city = new City(1337);

  it('over inland water it is the water surface, under the street', () => {
    let n = 0;
    for (const w of city.water) {
      const x = (w.box.minX + w.box.maxX) / 2;
      for (let z = w.box.minZ; z <= w.box.maxZ; z += 1) {
        if (city.waterAt(x, z) !== w || city.isBridge(x, z) || city.roofAt(x, z) > -Infinity) continue;
        expect(rainFloor(city, x, z)).toBeCloseTo(w.level, 5);
        // (a canal's under its street; a lake's bed shelves away under its surface: lakeShore.ts)
        if (w.kind === 'lake') expect(rainFloor(city, x, z)).toBeGreaterThanOrEqual(city.terrain(x, z) - 1e-6);
        else expect(rainFloor(city, x, z)).toBeLessThan(city.terrain(x, z) - 0.5);
        n++;
      }
    }
    expect(n).toBeGreaterThan(100);
  });

  it('on a bridge it is the deck (the street), on a roof the roof, on land the drawn ground', () => {
    let bridges = 0;
    for (const w of city.water) {
      if (!w.channel) continue;
      for (const r of city.roadsX) {
        const z = (w.channel.minZ + w.channel.maxZ) / 2;
        if (!city.isBridge(r.c, z)) continue;
        expect(rainFloor(city, r.c, z)).toBeCloseTo(city.terrain(r.c, z), 5);
        bridges++;
      }
    }
    expect(bridges).toBeGreaterThan(5);
    const b = city.buildings[0];
    const cx = (b.box.minX + b.box.maxX) / 2;
    const cz = (b.box.minZ + b.box.maxZ) / 2;
    expect(rainFloor(city, cx, cz)).toBeCloseTo(city.roofAt(cx, cz), 5);
    expect(rainFloor(city, cx, cz, false)).toBe(-Infinity);
    // The beach slopes under the bay: the drawn shelf, not the flat terrain.
    const z = 0;
    const x = city.coastX(z) - 4;
    expect(rainFloor(city, x, z)).toBeCloseTo(shelfHeight(city, x, z), 5);
    expect(shelfHeight(city, x, z)).toBeLessThan(city.terrain(x, z));
  });

  it('a drop started upwind lands on the spot it was aimed at', () => {
    const y = 30;
    const floor = 4;
    const wind = { x: 3.2, z: -1.7 };
    const u = upwind(y, floor, wind.x, wind.z, 26);
    // fall from y to floor at 26 m/s, carried by the wind
    const t = (y - floor) / 26;
    expect(u.dx + wind.x * t).toBeCloseTo(0, 9);
    expect(u.dz + wind.z * t).toBeCloseTo(0, 9);
    expect(upwind(2, 4, 3, 3, 26)).toEqual({ dx: -0, dz: -0 });
  });
});
