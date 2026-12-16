import { describe, expect, it } from 'vitest';
import { adultAge, ageBandOf, ageCode, ageCodeOfFace, driverFace, faceBits, pedFace, sexOfFace, yearsOfFace } from '../src/core/personTraits';
import { FIRST_F, FIRST_M, isWildcard, personaOf } from '../src/systems/dialogue';
import { JOBS } from '../src/systems/lines/types';

const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, e: string): string };
const readFileSync = (p: string, e: string) => fs.readFileSync(new URL(`../${p}`, import.meta.url), e);

describe('speaker traits match the drawn person', () => {
  it('is the formula the renderer used (sex from the face hash; officers a quarter women; age from the age mix)', () => {
    for (let id = 0; id < 2000; id++) {
      const face = id * 31 + 7;
      // the renderer's own inline formulas before they moved here (peopleHD makeTraits)
      const b = faceBits(face), b2 = faceBits(face ^ 0x5bd1e995), b3 = faceBits(face * 7 + 13);
      expect(sexOfFace(face, false)).toBe((b >>> 4) & 1);
      expect(sexOfFace(face, true)).toBe(((b2 >>> 3) % 4) / 4 < 0.25 ? 1 : 0);
      expect(ageCodeOfFace(face)).toBe(Math.round(ageCode(adultAge((((b3 >>> 3) % 1000) + 0.5) / 1000)) * 100) / 100);
    }
  });

  it('the renderers read sex and age from the shared module', () => {
    const hd = readFileSync('src/render/peopleHD.ts', 'utf8');
    expect(hd).toContain('sexOfFace(face, law)');
    expect(hd).toContain('ageCodeOfFace(face)');
    const low = readFileSync('src/render/people.ts', 'utf8');
    expect(low).toMatch(/beard[\s\S]{0,120}sexOfFace|sexOfFace[\s\S]{0,40}=== 0\) this\.put\('beard'/);
    const r = readFileSync('src/render/renderer.ts', 'utf8');
    expect(r).toContain('d.face = pedFace(q)');
  });

  it("a persona's sex, age and first name follow the face (a dragged-out driver keeps theirs)", () => {
    let women = 0;
    for (let id = 0; id < 600; id++) {
      const face = pedFace({ id });
      const p = personaOf(id, 7, face);
      expect(p.sex).toBe(sexOfFace(face, false));
      expect(p.years).toBeCloseTo(yearsOfFace(face));
      expect(p.age).toBe(ageBandOf(p.years));
      expect((p.sex ? FIRST_F : FIRST_M).includes(p.name)).toBe(true);
      expect(JOBS).toContain(p.job);
      if (p.job === 'retiree') expect(p.age).toBe('old');
      if (p.job === 'student') expect(p.age).not.toBe('old');
      women += p.sex;
    }
    expect(women).toBeGreaterThan(220);
    expect(women).toBeLessThan(380);
    const f = driverFace(12);
    expect(personaOf(999, 7, f).sex).toBe(sexOfFace(f, false));
    expect(pedFace({ id: 999, face: f })).toBe(f);
    // temper and warmth never depend on the face (behaviour unchanged)
    expect(personaOf(5, 7, 1).temper).toBe(personaOf(5, 7, 2).temper);
  });

  it('wildcards: about 4% of people, more on the Wharf at night, few in Palm Crest', () => {
    const rate = (d: Parameters<typeof isWildcard>[2], h: number) => {
      let n = 0;
      for (let id = 0; id < 20000; id++) if (isWildcard(id, 3, d, h)) n++;
      return n / 20000;
    };
    expect(rate('canals', 12)).toBeGreaterThan(0.02);
    expect(rate('canals', 12)).toBeLessThan(0.05);
    expect(rate('strip', 23)).toBeGreaterThan(rate('strip', 12));
    expect(rate('palmcrest', 23)).toBeLessThan(0.015);
    expect(personaOf(4, 3, undefined, false, true).job).toBe('wildcard');
  });
});
