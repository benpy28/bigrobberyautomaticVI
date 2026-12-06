import { describe, expect, it } from 'vitest';
import { NBONES, bodySpec, buildBody, buildHat, makeBodyType } from '../src/render/peopleMesh';

// The Ultra people meshes are generated procedurally (SDF sculpt + surface nets); check the coarse LOD
// is a sane, adult-sized, properly skinned mesh. (Pure geometry: no WebGL needed.)
describe('procedural people mesh', () => {
  for (const sex of [0, 1] as const) {
    it(`builds a skinned body (sex ${sex})`, () => {
      const g = buildBody(bodySpec(makeBodyType(sex)), 2);
      const pos = g.getAttribute('position');
      const w = g.getAttribute('skinWeight');
      const idx = g.getAttribute('skinIndex');
      expect(pos.count).toBeGreaterThan(500);
      g.computeBoundingBox();
      const bb = g.boundingBox!;
      const height = bb.max.y - bb.min.y;
      expect(height).toBeGreaterThan(1.55);
      expect(height).toBeLessThan(1.95);
      expect(bb.min.y).toBeGreaterThan(-0.05);
      for (let i = 0; i < pos.count; i++) {
        const s = w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i);
        expect(Math.abs(s - 1)).toBeLessThan(1e-3);
        for (let k = 0; k < 4; k++) expect(idx.getComponent(i, k)).toBeLessThan(NBONES);
      }
    }, 60000);
  }

  it('builds hats', () => {
    for (const k of ['police', 'beanie', 'helmet', 'cap'] as const) expect(buildHat(k).getAttribute('position').count).toBeGreaterThan(50);
  }, 60000);
});
