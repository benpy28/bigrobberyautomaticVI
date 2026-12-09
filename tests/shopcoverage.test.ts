import { describe, expect, it } from 'vitest';
import { City, DistrictId } from '../src/world/city';

const SEEDS = [1, 7, 21];

function worstGap(c: City, kind: string): number {
  const b = c.bounds;
  let worst = 0;
  for (let x = b.minX + 10; x <= b.maxX; x += 30) {
    for (let z = b.minZ + 10; z <= b.maxZ; z += 30) {
      if (c.waterAt(x, z) || x > c.coastX(z)) continue;
      let d = Infinity;
      for (const l of c.locations) if (l.kind === kind) d = Math.min(d, Math.hypot(l.x - x, l.z - z));
      worst = Math.max(worst, d);
    }
  }
  return worst;
}

describe('shops everywhere', () => {
  const cities = SEEDS.map((s) => new City(s));

  it('a gun store is never more than ~550 m away on land, a corner shop ~380 m, a dealership ~800 m', () => {
    for (const c of cities) {
      expect(worstGap(c, 'gunstore'), `seed ${c.seed}`).toBeLessThan(550);
      expect(worstGap(c, 'store'), `seed ${c.seed}`).toBeLessThan(380);
      expect(worstGap(c, 'dealership'), `seed ${c.seed}`).toBeLessThan(800);
    }
  });

  it('every district has its share', () => {
    const districts: DistrictId[] = ['strip', 'downtown', 'heights', 'harbor', 'coral', 'canals', 'westgate', 'palmcrest'];
    for (const c of cities) {
      for (const d of districts) {
        expect(c.locations.some((l) => l.kind === 'store' && l.building.district === d), `${d} store, seed ${c.seed}`).toBe(true);
      }
      const guns = c.locations.filter((l) => l.kind === 'gunstore');
      expect(guns.length).toBeGreaterThanOrEqual(8);
      expect(guns.length).toBeLessThanOrEqual(20);
      // Spread out, not a cluster: no two closer than a block apart.
      for (let i = 0; i < guns.length; i++) {
        for (let j = i + 1; j < guns.length; j++) expect(Math.hypot(guns[i].x - guns[j].x, guns[i].z - guns[j].z)).toBeGreaterThan(60);
      }
    }
  });

  it('is deterministic and every shop is a furnished walk-in building with a clerk', () => {
    const again = new City(SEEDS[0]);
    const a = cities[0].locations.map((l) => `${l.kind}:${l.name}:${l.x.toFixed(2)}:${l.z.toFixed(2)}`);
    const b = again.locations.map((l) => `${l.kind}:${l.name}:${l.x.toFixed(2)}:${l.z.toFixed(2)}`);
    expect(b).toEqual(a);
    for (const l of cities[0].locations) {
      if (l.kind === 'store' || l.kind === 'gunstore' || l.kind === 'dealership') {
        expect(l.building.interior).toBe(l.kind);
        expect(l.building.clerk, `${l.kind} ${l.id}`).toBeTruthy();
      }
    }
  });
});
