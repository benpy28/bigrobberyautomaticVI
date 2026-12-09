import { describe, expect, it } from 'vitest';
import { holeMaxDepth, holeProbes } from '../src/render/holeProbe';
import type { HoleSide } from '../src/render/holeProbe';

const W = 2.1, L = 5.6, H = 2.4;

describe('bullet hole probes', () => {
  it('starts outside the box and points straight in, on every side', () => {
    const cases: [HoleSide, number, number, number, number][] = [
      // side, x, z, expected dir (dx, dz)
      ['left', W / 2, 0.4, -1, 0],
      ['right', -W / 2, -1.2, 1, 0],
      ['front', 0.3, L / 2, 0, -1],
      ['rear', -0.5, -L / 2, 0, 1],
    ];
    for (const [side, x, z, dx, dz] of cases) {
      const ps = holeProbes(side, x, 1.2, z, W, L, H);
      expect(ps.length).toBeGreaterThan(10);
      for (const p of ps) {
        expect(p.dx).toBe(dx);
        expect(p.dz).toBe(dz);
        expect(p.dy).toBe(0);
        // the origin is outside the box on that side
        if (dx) expect(Math.abs(p.ox)).toBeGreaterThan(W / 2);
        if (dz) expect(Math.abs(p.oz)).toBeGreaterThan(L / 2);
        expect(Math.sign(dx ? p.ox : p.oz)).toBe(-(dx || dz));
      }
    }
  });

  it('tries the recorded spot first, then the nearest ones', () => {
    const ps = holeProbes('left', W / 2, 1.0, 0.7, W, L, H);
    expect(ps[0].oy).toBeCloseTo(1.0);
    expect(ps[0].oz).toBeCloseTo(0.7);
    const dist = ps.map((p) => Math.abs(p.oy - 1.0) + Math.abs(p.oz - 0.7));
    for (let i = 1; i < dist.length; i++) expect(dist[i]).toBeGreaterThanOrEqual(dist[i - 1] - 1e-9);
    // no duplicates
    const keys = new Set(ps.map((p) => `${p.oy.toFixed(3)}|${p.oz.toFixed(3)}`));
    expect(keys.size).toBe(ps.length);
  });

  it('keeps probes between the ground and the roof and within the body', () => {
    for (const y of [-0.5, 0.05, 2.5, 4]) {
      for (const p of holeProbes('front', 0.95, y, L / 2, W, L, H)) {
        expect(p.oy).toBeGreaterThanOrEqual(0.1);
        expect(p.oy).toBeLessThanOrEqual(H - 0.05 + 1e-9);
        expect(Math.abs(p.ox)).toBeLessThanOrEqual(W / 2 - 0.1 + 1e-9);
      }
      for (const p of holeProbes('right', -W / 2, y, -L / 2, W, L, H)) {
        expect(Math.abs(p.oz)).toBeLessThanOrEqual(L / 2 - 0.1 + 1e-9);
      }
    }
  });

  it('lets an end ray reach a set-back windscreen but not through the whole car', () => {
    expect(holeMaxDepth('front', W, L)).toBeGreaterThan(L * 0.4);
    expect(holeMaxDepth('front', W, L)).toBeLessThan(L);
    expect(holeMaxDepth('left', W, L)).toBeLessThan(W);
    expect(holeMaxDepth('left', W, L)).toBeGreaterThan(W / 2);
  });
});
