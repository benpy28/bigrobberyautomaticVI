import { describe, expect, it } from 'vitest';
import { cableCarRiders } from '../src/render/seatedPeople';

describe('cable car riders', () => {
  it('is fixed by the car id, always has its crew and fits on the car', () => {
    for (let id = 1; id < 60; id++) {
      const a = cableCarRiders(id);
      const b = cableCarRiders(id);
      expect(b).toEqual(a);
      expect(a.filter((r) => r.seat === 3).length).toBe(2);
      expect(a.length).toBeLessThanOrEqual(2 + 12 + 8 + 4);
      const faces = new Set(a.map((r) => r.face));
      expect(faces.size).toBe(a.length);
      for (const r of a) {
        expect(Math.abs(r.x)).toBeLessThan(1.7);
        expect(Math.abs(r.z)).toBeLessThan(4.1);
        expect(r.y).toBeGreaterThan(0.5);
        expect(Number.isFinite(r.heading)).toBe(true);
      }
      // nobody sits in anyone else's lap
      for (let i = 0; i < a.length; i++)
        for (let j = i + 1; j < a.length; j++)
          expect(Math.hypot(a[i].x - a[j].x, a[i].z - a[j].z) + Math.abs(a[i].y - a[j].y)).toBeGreaterThan(0.45);
    }
  });
  it('varies with the id', () => {
    const counts = new Set<number>();
    for (let id = 1; id < 60; id++) counts.add(cableCarRiders(id).length);
    expect(counts.size).toBeGreaterThan(3);
  });
});
