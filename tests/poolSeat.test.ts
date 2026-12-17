import { describe, expect, it } from 'vitest';
import { poolSeat } from '../src/render/landmarks';
import { City } from '../src/world/city';

describe('villa pools sit on the ground', () => {
  it('flat ground: water just above it, surround reaches below it', () => {
    const s = poolSeat({ groundHeight: () => 5 }, 0, 0, 6, 3, 0.7);
    expect(s.water).toBeCloseTo(5.08);
    expect(s.low).toBeLessThan(5);
  });

  it('on a slope the water follows the ground under it, not the house floor, and the plinth reaches the low side', () => {
    const slope = { groundHeight: (x: number) => 10 - x * 0.3 };
    const s = poolSeat(slope, 20, 0, 6, 3, 0);
    expect(s.water).toBeCloseTo(10 - 6 + 0.08);
    const lowest = 10 - (20 + 3.7) * 0.3;
    expect(s.low).toBeLessThanOrEqual(lowest);
  });

  it('every villa in the real city: no pool floats more than 0.2 m over the ground anywhere under it', () => {
    const city = new City(1);
    let n = 0;
    for (const b of city.buildings) {
      if (b.style !== 'mansion') continue;
      const f = { x: Math.sin(b.door.facing), z: Math.cos(b.door.facing) };
      const fw = b.box.maxX - b.box.minX, fd = b.box.maxZ - b.box.minZ;
      const across = Math.abs(f.x) > 0.5 ? fd : fw;
      const deep = Math.abs(f.x) > 0.5 ? fw : fd;
      const bx = (b.box.minX + b.box.maxX) / 2, bz = (b.box.minZ + b.box.maxZ) / 2;
      const hx = bx - f.x * (deep / 2 + 2.5), hz = bz - f.z * (deep / 2 + 2.5);
      const w = Math.min(6, across * 0.6);
      const s = poolSeat(city, hx, hz, w, 3, b.door.facing);
      // The plinth fills from `low` up to under the water, so the gap that matters is plinth bottom vs ground.
      for (const [u, v] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) {
        const c = Math.cos(b.door.facing), sn = Math.sin(b.door.facing);
        const lx = u * (w / 2 + 0.7), lz = v * 2.2;
        const g = city.groundHeight(hx + lx * c + lz * sn, hz - lx * sn + lz * c);
        expect(s.low).toBeLessThanOrEqual(g + 0.2);
      }
      n++;
    }
    expect(n).toBeGreaterThan(10);
  });
});
