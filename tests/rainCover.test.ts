/**
 * No rain in a room (rainCover.ts): streaks inside a building's footprint under its roof are not drawn,
 * nor anything over the building the camera is in; the street outside is open.
 */
import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { ROOF_DECK } from '../src/world/roofs';
import { COVER_CELL, COVER_N, COVER_STEP, OPEN, RainCover, SEALED } from '../src/render/rainCover';

describe('rainCover', () => {
  const city = new City(1337);

  it('agrees with the city roofs round the camera (away from the walls by a cell)', () => {
    const cover = new RainCover(city.buildings, ROOF_DECK);
    let inside = 0;
    let open = 0;
    for (const b of city.buildings.slice(0, 400).filter((_, i) => i % 20 === 0)) {
      const cx = (b.box.minX + b.box.maxX) / 2;
      const cz = (b.box.minZ + b.box.maxZ) / 2;
      cover.update(cx, cz, -1);
      for (let k = 0; k < 400; k++) {
        const x = cx + ((k * 7919) % 600) / 600 * 56 - 28;
        const z = cz + ((k * 104729) % 600) / 600 * 56 - 28;
        // skip points within a cell of any wall line (the grid is 0.5 m)
        const edge = city.buildings.some((o) =>
          x > o.box.minX - COVER_CELL && x < o.box.maxX + COVER_CELL && z > o.box.minZ - COVER_CELL && z < o.box.maxZ + COVER_CELL &&
          !(x > o.box.minX + COVER_CELL && x < o.box.maxX - COVER_CELL && z > o.box.minZ + COVER_CELL && z < o.box.maxZ - COVER_CELL));
        if (edge) continue;
        const roof = city.roofAt(x, z);
        const c = cover.coverAt(x, z);
        if (roof > -Infinity) {
          expect(c).toBeGreaterThanOrEqual(roof - 1e-3);
          // a drop in the room is hidden, one over the roof is not
          expect(cover.open(x, roof - 1, z)).toBe(false);
          expect(cover.open(x, c + 0.1, z)).toBe(true);
          inside++;
        } else {
          expect(c).toBe(OPEN);
          expect(cover.open(x, city.terrain(x, z) + 0.2, z)).toBe(true);
          open++;
        }
      }
    }
    expect(inside).toBeGreaterThan(500);
    expect(open).toBeGreaterThan(500);
  });

  it('the building the camera is in is covered all the way up; others keep their roof', () => {
    const cover = new RainCover(city.buildings, ROOF_DECK);
    const i = city.buildings.findIndex((b) => b.box.maxX - b.box.minX > 8 && b.box.maxZ - b.box.minZ > 8);
    const b = city.buildings[i];
    const cx = (b.box.minX + b.box.maxX) / 2;
    const cz = (b.box.minZ + b.box.maxZ) / 2;
    cover.update(cx, cz, -1);
    expect(cover.coverAt(cx, cz)).toBeCloseTo(b.base + b.height + ROOF_DECK, 4);
    expect(cover.update(cx, cz, i)).toBe(true);
    expect(cover.coverAt(cx, cz)).toBe(SEALED);
    expect(cover.open(cx, 500, cz)).toBe(false);
  });

  it('rebuilds only when the camera moves a step or changes building', () => {
    const cover = new RainCover(city.buildings, ROOF_DECK);
    expect(cover.update(0, 0, -1)).toBe(true);
    expect(cover.update(COVER_STEP * 0.4, -COVER_STEP * 0.4, -1)).toBe(false);
    expect(cover.update(COVER_STEP * 1.2, 0, -1)).toBe(true);
    expect(cover.update(COVER_STEP * 1.2, 0, 3)).toBe(true);
    // the rain box (44 m on Ultra) stays inside the window wherever the camera is within a step
    const half = (COVER_N * COVER_CELL) / 2;
    expect(half - COVER_STEP / 2).toBeGreaterThanOrEqual(22 + 2);
    expect(cover.coverAt(1e5, 1e5)).toBe(OPEN);
  });
});
