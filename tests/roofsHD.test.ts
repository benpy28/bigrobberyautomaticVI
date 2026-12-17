import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { COVER, RoofKit, buildingRoof, gableRoof, hdRoofStyle, hipHeight, hipRoof, type RoofLook } from '../src/render/roofsHD';
import { flatRoofStyle, roofHash } from '../src/world/roofProps';

const LOOK: RoofLook = { cover: COVER.slate, coverCol: 0x404040, trim: 0xffffff, wall: 0x885544, capCol: 0x333333, gutter: 0x222222 };

/** World-space bounds and sanity of what a kit holds. */
function inspect(k: RoofKit) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  let bad = 0;
  let coveredUp = 0;
  let coveredDown = 0;
  for (let i = 0; i < k.pos.length; i += 3) {
    const [x, y, z] = [k.pos[i], k.pos[i + 1], k.pos[i + 2]];
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    const n = Math.hypot(k.nor[i], k.nor[i + 1], k.nor[i + 2]);
    if (!Number.isFinite(x + y + z) || Math.abs(n - 1) > 1e-4) bad++;
  }
  for (let v = 0; v < k.cov.length / 4; v++) {
    const c = k.cov[v * 4 + 2];
    if (c === COVER.slate || c === COVER.clay || c === COVER.shingle) {
      if (k.nor[v * 3 + 1] > 0.05) coveredUp++;
      else coveredDown++;
    }
    if (!Number.isFinite(k.cov[v * 4]) || !Number.isFinite(k.cov[v * 4 + 1]) || k.cov[v * 4 + 1] < -1e-4) bad++;
  }
  return { minX, maxX, minY, maxY, minZ, maxZ, bad, coveredUp, coveredDown, tris: k.triangles };
}

describe('roofsHD geometry', () => {
  it('a gable roof overhangs its walls, has thickness, faces out and covers only the top', () => {
    const k = new RoofKit().frame(0, 10, 0, 0);
    gableRoof(k, 8, 12, 4, LOOK, { eave: 0.5, verge0: 0.3, verge1: 0.4, close0: true, close1: true });
    const s = inspect(k);
    expect(s.bad).toBe(0);
    // eaves past the walls (x = +-4) and verges past the gables (z = -6 / +6)
    expect(s.minX).toBeLessThan(-4.4);
    expect(s.maxX).toBeGreaterThan(4.4);
    expect(s.minZ).toBeLessThan(-6.25);
    expect(s.maxZ).toBeGreaterThan(6.35);
    // ridge cap above the ridge, eaves drooping below the wall top (same pitch past the wall)
    expect(s.maxY).toBeGreaterThan(14);
    expect(s.minY).toBeLessThan(10);
    // only upward faces carry the covering
    expect(s.coveredUp).toBeGreaterThan(0);
    expect(s.coveredDown).toBe(0);
    // cheap: a few hundred triangles at most
    expect(s.tris).toBeLessThan(200);
  });

  it('turns with the frame (local z = the heading)', () => {
    const k = new RoofKit().frame(100, 0, 50, Math.PI / 2);
    gableRoof(k, 6, 20, 3, LOOK, { eave: 0.3, verge0: 0.3, verge1: 0.3, close0: true, close1: true });
    const s = inspect(k);
    // the ridge (20 m) runs along world x now
    expect(s.maxX - s.minX).toBeGreaterThan(20);
    expect(s.maxZ - s.minZ).toBeLessThan(8);
  });

  it('a hip roof has no gable walls and the slab faces point out of the roof', () => {
    const k = new RoofKit().frame(0, 0, 0, 0.3);
    hipRoof(k, [{ a: 6.7, b: 4.7, y: -0.4 }, { a: 2, b: 0, y: 2.2 }], LOOK);
    const s = inspect(k);
    expect(s.bad).toBe(0);
    expect(s.coveredDown).toBe(0);
    // the covering faces lean outwards: their normals point away from the roof's axis
    let wrong = 0;
    for (let v = 0; v < k.cov.length / 4; v += 3) {
      if (k.cov[v * 4 + 2] !== COVER.slate) continue;
      const i = v * 3;
      const cx = (k.pos[i] + k.pos[i + 3] + k.pos[i + 6]) / 3;
      const cz = (k.pos[i + 2] + k.pos[i + 5] + k.pos[i + 8]) / 3;
      if (cx * k.nor[i] + cz * k.nor[i + 2] < -1e-6) wrong++;
    }
    expect(wrong).toBe(0);
    expect(hipHeight(6, 4, 2.2, 0, 0)).toBeCloseTo(2.2);
    expect(hipHeight(6, 4, 2.2, 6, 0)).toBeCloseTo(0);
  });

  it('every pitched style of the city gets a sound roof over its footprint', () => {
    const city = new City(3);
    let n = 0;
    let tris = 0;
    for (const [i, b] of city.buildings.entries()) {
      if (!hdRoofStyle(b.style)) continue;
      // the roofs drawn here are exactly the ones the simulation keeps off (no props, no fire escapes)
      expect(flatRoofStyle(b)).toBe(false);
      const k = new RoofKit();
      buildingRoof(k, b, 0x886655, (key) => roofHash(i, 400 + key));
      const s = inspect(k);
      expect(s.bad, b.style).toBe(0);
      expect(s.coveredDown, b.style).toBe(0);
      const top = b.base + b.height;
      if (b.style !== 'clocktower') {
        // covers the walls (eaves past them, or inside the parapet for the warehouses' sawtooth)
        const inset = b.style === 'warehouse' ? 0.6 : b.style === 'canalhouse' ? 0.35 : -0.1;
        expect(s.minX, b.style).toBeLessThan(b.box.minX + inset);
        expect(s.maxX, b.style).toBeGreaterThan(b.box.maxX - inset);
        // (villas' downpipes run down to the ground)
        if (b.style !== 'mansion') expect(s.minY, b.style).toBeGreaterThan(top - 1.5);
        else expect(s.minY).toBeGreaterThan(b.groundMin - 0.1);
      }
      n++;
      tris += s.tris;
    }
    expect(n).toBeGreaterThan(1000);
    // budget: ~200 triangles a roof on average
    expect(tris / n).toBeLessThan(260);
  });
});
