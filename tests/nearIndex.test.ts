import { describe, expect, it } from 'vitest';
import { NearIndex, PAIR } from '../src/core/nearIndex';
import { Rng } from '../src/core/rng';

describe('NearIndex', () => {
  const rng = new Rng(11);
  const pts = Array.from({ length: 300 }, () => ({ x: rng.range(-400, 400), z: rng.range(-400, 400) }));

  it('finds exactly what a scan of the whole list finds, as the list moves, grows and shrinks', () => {
    const idx = new NearIndex<{ x: number; z: number }>();
    const out: { x: number; z: number }[] = [];
    const list = pts.slice();
    for (let step = 0; step < 40; step++) {
      for (const p of list) {
        p.x += rng.range(-3, 3);
        p.z += rng.range(-3, 3);
      }
      if (step % 7 === 3) list.splice(rng.int(0, list.length - 1), 1);
      if (step % 5 === 1) list.push({ x: rng.range(-400, 400), z: rng.range(-400, 400) });
      idx.build(list);
      for (let q = 0; q < 10; q++) {
        const x = rng.range(-400, 400);
        const z = rng.range(-400, 400);
        const r = rng.range(5, 150);
        const want = list.filter((p) => Math.abs(p.x - x) <= r && Math.abs(p.z - z) <= r);
        const got = idx.near(x, z, r, out);
        expect(new Set(got)).toEqual(new Set(want));
        expect(got.length).toBe(want.length);
        // In the list's own order.
        expect(got).toEqual(want);
      }
    }
  });

  it('pairs: the same pairs, in the same order, as the double loop', () => {
    const idx = new NearIndex<{ x: number; z: number }>();
    const list = pts.map((p) => ({ x: p.x / 6, z: p.z / 6 }));
    idx.build(list);
    const want: number[] = [];
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) if (Math.abs(list[i].x - list[j].x) <= 7 && Math.abs(list[i].z - list[j].z) <= 7) want.push(i * PAIR + j);
    expect(want.length).toBeGreaterThan(50);
    expect(idx.pairs(7, [])).toEqual(want);
  });
});
