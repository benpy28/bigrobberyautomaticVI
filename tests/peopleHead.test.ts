import { describe, expect, it } from 'vitest';
import { lidOpening, HEAD_FINE, HEAD_FINE_GRID, HEAD_GRID, LID } from '../src/render/peopleMesh';
import { HEAD_GLSL } from '../src/render/peopleHead';

describe('people heads', () => {
  it('the lids open over the iris and close past the corners', () => {
    for (const fem of [0, 1]) {
      expect(lidOpening(0.02, 0, fem)).toBeLessThan(0); // the iris centre is open
      expect(lidOpening(0.02, 0.6, fem)).toBeGreaterThan(0); // above the upper lid
      expect(lidOpening(0.02, -0.6, fem)).toBeGreaterThan(0); // below the lower lid
      expect(lidOpening(1.2, 0, fem)).toBeGreaterThan(0); // past the outer corner
      expect(lidOpening(-1.2, 0, fem)).toBeGreaterThan(0); // past the inner corner
    }
    // the upper lid covers more than the lower one exposes below (an almond, not a circle)
    expect(lidOpening(0.03, 0.36, 0)).toBeGreaterThan(lidOpening(0.03, -0.36, 0));
  });
  it('the fine face grid is finer than the head grid and its boxes are on the face and ears', () => {
    expect(HEAD_FINE_GRID).toBeLessThan(HEAD_GRID);
    for (const b of HEAD_FINE) {
      expect(b[0]).toBeLessThan(b[3]);
      expect(b[1]).toBeGreaterThan(1.5);
      expect(b[4]).toBeLessThan(1.75);
    }
  });
  it('the GLSL lid opening matches the sculpt', () => {
    expect(HEAD_GLSL).toContain('float pplLidOpen(float u, float v, float fem)');
    expect(HEAD_GLSL).toContain(`(${LID.up.toFixed(3)} + ${LID.upF.toFixed(3)} * fem)`);
  });
});
