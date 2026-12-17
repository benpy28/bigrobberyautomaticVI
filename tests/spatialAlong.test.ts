import { describe, expect, it } from 'vitest';
import { StaticGrid } from '../src/world/spatial';
import { Rng } from '../src/core/rng';
import { segmentVsAABB, type AABB } from '../src/core/math';

describe('StaticGrid.forEachAlong', () => {
  it('finds every box a segment touches, the same as a bounding-box query', () => {
    const rng = new Rng(4242);
    const items: { box: AABB }[] = [];
    for (let i = 0; i < 600; i++) {
      const x = rng.range(-200, 200);
      const z = rng.range(-200, 200);
      // Some boxes sit exactly on cell edges (multiples of 24).
      const snap = rng.chance(0.2);
      const minX = snap ? Math.round(x / 24) * 24 : x;
      const minZ = snap ? Math.round(z / 24) * 24 : z;
      items.push({ box: { minX, minZ, maxX: minX + rng.range(0.1, 30), maxZ: minZ + rng.range(0.1, 30) } });
    }
    const grid = new StaticGrid(items, 24);
    for (let k = 0; k < 400; k++) {
      const ax = rng.range(-220, 220);
      const az = rng.range(-220, 220);
      // Long, short, axis-aligned, on a cell line and zero-length segments.
      const kind = k % 5;
      const bx = kind === 1 ? ax : kind === 4 ? ax : rng.range(-220, 220);
      const bz = kind === 2 ? az : kind === 4 ? az : rng.range(-220, 220);
      const ax2 = kind === 3 ? Math.round(ax / 24) * 24 : ax;
      const bx2 = kind === 3 ? ax2 : bx;
      const want: number[] = [];
      grid.forEachIn(Math.min(ax2, bx2), Math.min(az, bz), Math.max(ax2, bx2), Math.max(az, bz), (it, i) => {
        if (segmentVsAABB(ax2, az, bx2, bz, it.box) >= 0) want.push(i);
      });
      const got: number[] = [];
      grid.forEachAlong(ax2, az, bx2, bz, (it, i) => {
        if (segmentVsAABB(ax2, az, bx2, bz, it.box) >= 0) got.push(i);
      });
      expect(got.sort((a, b) => a - b)).toEqual(want.sort((a, b) => a - b));
    }
  });

  it('stops when the visitor says so', () => {
    const items = [0, 1, 2, 3].map((i) => ({ box: { minX: i * 10, minZ: 0, maxX: i * 10 + 1, maxZ: 1 } }));
    const grid = new StaticGrid(items, 24);
    let seen = 0;
    grid.forEachAlong(-5, 0.5, 50, 0.5, () => (++seen, true));
    expect(seen).toBe(1);
  });
});
