import { describe, expect, it } from 'vitest';
import { bodySpec, buildHair, makeBodyType } from '../src/render/peopleMesh';
import type { HairStyle } from '../src/render/peopleMesh';
import { COVER_LINE, hairCover, LOCKS } from '../src/render/peopleHair';

// Ultra / desktop High hair: a thin shell with locks grown over it (peopleHair.ts). Pure geometry.
const STYLES: HairStyle[] = ['crop', 'side', 'curly', 'afro', 'long', 'bob', 'bun', 'pony', 'waves', 'slick', 'fringe', 'braids', 'rows'];
const spec = [bodySpec(makeBodyType(0)), bodySpec(makeBodyType(1))];

function locksOf(g: ReturnType<typeof buildHair>) {
  const lock = g.getAttribute('aLock'), pos = g.getAttribute('position');
  const idx = g.index!.array;
  let shellTris = 0, lockTris = 0;
  for (let i = 0; i < idx.length; i += 3) (lock.getY(idx[i]) < 0 ? shellTris++ : lockTris++);
  return { lock, pos, shellTris, lockTris };
}

describe('hair locks', () => {
  for (const style of STYLES) {
    it(`${style}: locks over the shell, within budget, clear of the face`, () => {
      const sex = style === 'bob' || style === 'pony' || style === 'waves' || style === 'braids' ? 1 : 0;
      const g = buildHair(spec[sex], style, 0.0045, 0);
      const { lock, pos, shellTris, lockTris } = locksOf(g);
      expect(shellTris).toBeGreaterThan(1000);
      expect(lockTris).toBeGreaterThan(1500);
      // per head at the near level (the body is ~100k)
      expect(shellTris + lockTris).toBeLessThan(95000);
      let lowest = 9;
      for (let v = 0; v < lock.count; v++) {
        const t = lock.getY(v);
        if (t < 0) continue;
        const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
        expect(Number.isFinite(x + y + z)).toBe(true);
        // no runaway strands
        expect(Math.abs(x)).toBeLessThan(0.2);
        expect(y).toBeGreaterThan(1.33);
        expect(y).toBeLessThan(1.95);
        expect(z).toBeGreaterThan(-0.26);
        expect(z).toBeLessThan(0.16);
        // nothing over the eyes, nose or mouth
        if (Math.abs(x) < 0.045 && z > 0.06) expect(y).toBeGreaterThan(1.69);
        // a lock tapers to a point
        if (t === 1) expect(lock.getW(v)).toBeLessThan(1e-6);
        expect(lock.getW(v)).toBeLessThan(0.01);
        // u is -1 / 1; the seed's whole part is the style's shine
        expect(Math.abs(lock.getX(v))).toBe(1);
        expect(Math.floor(lock.getZ(v))).toBe(Math.round(LOCKS[style]!.gloss * 7));
        lowest = Math.min(lowest, y);
      }
      // curtains reach their length, strand tips past the shell's edge
      const hang = LOCKS[style]!.hang;
      if (hang !== undefined) expect(lowest).toBeLessThan(hang - 0.01);
    }, 30000);
  }

  it('the mid level is the same outline with far fewer triangles', () => {
    for (const style of ['long', 'afro', 'crop'] as HairStyle[]) {
      const near = locksOf(buildHair(spec[0], style, 0.0045, 0));
      const mid = locksOf(buildHair(spec[0], style, 0.009, 1));
      expect(mid.lockTris).toBeGreaterThan(500);
      expect(mid.shellTris + mid.lockTris).toBeLessThan((near.shellTris + near.lockTris) * 0.3);
      let hiN = 0, hiM = 0;
      for (let v = 0; v < near.pos.count; v++) hiN = Math.max(hiN, near.pos.getY(v));
      for (let v = 0; v < mid.pos.count; v++) hiM = Math.max(hiM, mid.pos.getY(v));
      expect(Math.abs(hiN - hiM)).toBeLessThan(0.006);
    }
  }, 60000);

  it('hats and hoods cover the locks under them', () => {
    expect(hairCover(null, false, false)).toBe(0);
    expect(hairCover('cap', false, false)).toBe(1);
    expect(hairCover('police', false, false)).toBe(1);
    expect(hairCover(null, false, true)).toBe(1);
    expect(hairCover('beanie', false, false)).toBe(2);
    expect(hairCover('helmet', false, false)).toBe(2);
    expect(hairCover('cap', true, false)).toBe(3);
    // the lines sit under the hats' own lower edges (peopleMesh.buildHat: caps ~1.72, beanies ~1.66)
    expect(COVER_LINE[1]).toBeLessThan(1.722);
    expect(COVER_LINE[2]).toBeLessThan(1.665);
  });

  it('no locks without the flag (the old shell)', () => {
    const g = buildHair(spec[0], 'crop', 0.009);
    const { lockTris } = locksOf(g);
    expect(lockTris).toBe(0);
  }, 30000);
});
