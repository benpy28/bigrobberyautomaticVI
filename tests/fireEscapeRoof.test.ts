import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { fireEscapes } from '../src/world/roofs';
import { flatRoofStyle } from '../src/world/roofProps';

describe('fire escapes', () => {
  it('only climb to flat roofs (never into a pitched roof), and there are still plenty', () => {
    for (const seed of [1, 7, 1337]) {
      const city = new City(seed);
      const es = fireEscapes(city);
      for (const e of es) expect(flatRoofStyle(city.buildings[e.building])).toBe(true);
      expect(es.length).toBeGreaterThan(500);
    }
  });
});
