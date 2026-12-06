import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { gH, gritOf, windowAt, windowLayout } from '../src/render/facade';
import { SIGN_CELLS, SIGN_KIND, SIGN_TO_LET, signName } from '../src/render/signAtlas';

// The Ultra window layout is mirrored in JS so building-detail geometry (flower boxes, window AC units,
// dishes, washing lines) sits on the sills the facade shader draws. Render-only, but it must stay sane.
describe('facade window layout (render helper)', () => {
  const city = new City(3);

  it('hashes like the shader: deterministic, in [0, 1)', () => {
    for (let i = 0; i < 500; i++) {
      const v = gH(i * 0.37, i * 1.91 + 3);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      expect(gH(i * 0.37, i * 1.91 + 3)).toBe(v);
    }
  });

  it('keeps every window inside its 3.1 m bay and its 3.4 m storey', () => {
    city.buildings.forEach((b, i) => {
      const L = windowLayout(b, i);
      expect(L.winW).toBeLessThanOrEqual(3.04);
      expect(L.winH).toBeLessThanOrEqual(3.34);
      for (let ci = -3; ci < 3; ci++) {
        for (let row = 0; row < 4; row++) {
          const w = windowAt(L, ci, row, i % 4);
          // Off-grid jitter on old fronts stays small: clear of pilasters on the bay lines.
          expect(Math.abs(w.c - (ci + 0.5) * 3.1)).toBeLessThanOrEqual(0.12);
          expect(w.sill).toBeGreaterThanOrEqual(0);
          expect(w.sill + L.winH).toBeLessThanOrEqual(3.4);
        }
      }
    });
  });

  it('keeps Palm Crest spotless and the docks rough', () => {
    for (const b of city.buildings) {
      const g = gritOf(b);
      if (b.district === 'palmcrest') expect(g).toBe(0);
      if (b.district === 'harbor' || b.district === 'coral') expect(g).toBe(3);
    }
  });

  it('names every shop sign (made-up names, a letting board at the end)', () => {
    for (let c = 0; c < SIGN_CELLS; c++) expect(signName(c).length).toBeGreaterThan(2);
    expect(signName(SIGN_TO_LET)).toBe('TO LET');
    for (const [k0, n] of Object.values(SIGN_KIND)) expect(k0 + n).toBeLessThanOrEqual(SIGN_TO_LET);
  });
});
