/**
 * "A hole in the street": nothing in the world data opens a pit beside the road.
 *  - the drawn ground beside every open road (the terrain mesh's own heights, before rooms are
 *    cut out: coast shelf and water channels included) never dips into a local pit below the
 *    pavement, outside buildings and water;
 *  - every building the renderer cuts a room into (terrainMesh.ts lowers the ground inside
 *    `city.buildings` to base - 0.2) has its four walls as solids, so no cut is left open;
 *  - metro entrances sit on flat pavement clear of buildings, the road and water (the stairwell
 *    itself is drawn by the renderer: there's no cut in the ground for it).
 */
import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { metroStations } from '../src/world/metro';

/** Mirrors terrainMesh.ts (the drawn heights before the room cuts). */
function drawn(city: City, x: number, z: number): number {
  let h = city.terrain(x, z);
  const cxs = city.coastX(z);
  if (x > cxs - 6) h = Math.min(h, -Math.min(4, (x - (cxs - 6)) * 0.4));
  const w = city.waterAt(x, z);
  if (w) h = Math.min(h, w.level - 1.4);
  return h;
}

const SEEDS = [1337, 7];

describe.each(SEEDS)('seed %i', (seed) => {
  const city = new City(seed);

  it('no pit in the ground beside any open road', () => {
    const bad: string[] = [];
    for (const axis of ['x', 'z'] as const) {
      for (const R of axis === 'x' ? city.roadsX : city.roadsZ) {
        for (let s = -1200; s < 1200; s += 2) {
          for (const side of [-1, 1]) {
            const ex = axis === 'x' ? R.c + side * (R.width / 2 - 1) : s;
            const ez = axis === 'x' ? s : R.c + side * (R.width / 2 - 1);
            if (!city.isOnRoad(ex, ez) || city.waterAt(ex, ez)) continue;
            const road = city.groundHeight(ex, ez);
            for (let o = 1; o <= 8; o++) {
              const at = (k: number) => (axis === 'x' ? { x: ex + side * k, z: ez } : { x: ex, z: ez + side * k });
              const p = at(o);
              if (city.buildingAt(p.x, p.z) >= 0 || city.waterAt(p.x, p.z) || p.x > city.coastX(p.z) - 8) break;
              const g = drawn(city, p.x, p.z);
              const beyond = at(o + 3);
              const g2 = city.buildingAt(beyond.x, beyond.z) >= 0 || city.waterAt(beyond.x, beyond.z) ? g : drawn(city, beyond.x, beyond.z);
              // A pit: well below the road AND below the ground further on (a hillside falling away is fine).
              if (g < road - 0.5 && g < g2 - 0.5) bad.push(`${p.x.toFixed(0)},${p.z.toFixed(0)} road ${road.toFixed(2)} ground ${g.toFixed(2)} beyond ${g2.toFixed(2)}`);
            }
          }
        }
      }
    }
    expect(bad.slice(0, 10)).toEqual([]);
  });

  it('every building has its walls (no room cut left open)', () => {
    const walls = new Map<number, number>();
    for (const s of city.solids) if (s.kind === 'wall' && s.building >= 0) walls.set(s.building, (walls.get(s.building) ?? 0) + 1);
    const open = city.buildings.map((_, i) => i).filter((i) => (walls.get(i) ?? 0) < 4);
    expect(open).toEqual([]);
    // And the walls stand round that building's own footprint.
    city.buildings.forEach((b, i) => {
      for (const s of city.solids) {
        if (s.building !== i || s.kind !== 'wall') continue;
        expect(s.box.minX).toBeGreaterThanOrEqual(b.box.minX - 0.01);
        expect(s.box.maxX).toBeLessThanOrEqual(b.box.maxX + 0.01);
        expect(s.box.minZ).toBeGreaterThanOrEqual(b.box.minZ - 0.01);
        expect(s.box.maxZ).toBeLessThanOrEqual(b.box.maxZ + 0.01);
      }
    });
  });

  it('metro entrances stand on flat pavement, clear of buildings, road and water', () => {
    for (const st of metroStations(city)) {
      const g0 = city.groundHeight(st.x, st.z);
      // The drawn stairwell: 1.8 x 3 m with its railings.
      for (const dx of [-1.1, 0, 1.1]) {
        for (const dz of [-1.7, 0, 1.7]) {
          const x = st.x + dx;
          const z = st.z + dz;
          expect(city.buildingAt(x, z), st.name).toBe(-1);
          expect(city.isOnRoad(x, z), st.name).toBe(false);
          expect(city.waterAt(x, z), st.name).toBeFalsy();
          expect(Math.abs(drawn(city, x, z) - g0), st.name).toBeLessThan(0.4);
        }
      }
    }
  });
});
