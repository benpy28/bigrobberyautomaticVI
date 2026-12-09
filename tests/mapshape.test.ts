import { describe, expect, it } from 'vitest';
import { BLOCKS, City, CORE, CORE_X, CORE_Z, SIDEWALK } from '../src/world/city';

/**
 * The city is not a uniform grid: block sizes vary outside the original core,
 * superblocks merge blocks into big parks and lakes (their inner streets are
 * closed), a dozen side streets are pedestrianised, and the River Wend runs
 * right across the city into the bay.
 */
describe('map shape', () => {
  const city = new City(1337);

  it('blocks come in many sizes, but the original core is untouched', () => {
    const gaps = new Set<number>();
    for (let i = 0; i < CORE_X; i++) {
      const a = city.roadsX[i];
      const b = city.roadsX[i + 1];
      gaps.add(Math.round(b.c - b.width / 2 - (a.c + a.width / 2)));
    }
    expect(gaps.size).toBeGreaterThanOrEqual(8);
    for (let i = CORE_X; i < CORE_X + CORE; i++) {
      const a = city.roadsX[i];
      const b = city.roadsX[i + 1];
      expect(b.c - b.width / 2 - (a.c + a.width / 2)).toBe(60);
    }
    for (let j = CORE_Z; j < CORE_Z + CORE; j++) {
      const a = city.roadsZ[j];
      const b = city.roadsZ[j + 1];
      expect(b.c - b.width / 2 - (a.c + a.width / 2)).toBe(60);
    }
    // The core is still centred on the origin.
    const w = city.roadsX[CORE_X];
    const e = city.roadsX[CORE_X + CORE];
    expect(Math.abs(w.c - w.width / 2 + (e.c + e.width / 2))).toBeLessThan(1e-6);
  });

  it('superblocks: no traffic inside, no road surface, avenues around them stay open', () => {
    for (const q of city.superblocks) {
      // Junctions inside have no roads left.
      for (let i = q.bx0 + 1; i <= q.bx1; i++)
        for (let j = q.bz0 + 1; j <= q.bz1; j++) {
          expect(city.traffic.neighbours(city.nodeAt[i][j]).length).toBe(0);
          expect(city.isOnRoad(city.roadsX[i].c, city.roadsZ[j].c)).toBe(false);
        }
      // Inner streets are not road.
      for (let i = q.bx0 + 1; i <= q.bx1; i++) {
        const z = (city.roadsZ[q.bz0].c + city.roadsZ[q.bz0 + 1].c) / 2;
        expect(city.isOnRoad(city.roadsX[i].c, z)).toBe(false);
      }
      // The roads round the edge are still there (and they're all avenues on the west/east sides).
      expect(city.roadsX[q.bx0].avenue).toBe(true);
      expect(city.roadsX[q.bx1 + 1].avenue).toBe(true);
      const zMid = (city.roadsZ[q.bz0].c + city.roadsZ[q.bz0 + 1].c) / 2;
      expect(city.isOnRoad(city.roadsX[q.bx0].c, zMid)).toBe(true);
      expect(city.isOnRoad(city.roadsX[q.bx1 + 1].c, zMid)).toBe(true);
      // No buildings in a superblock (it's a park or a lake).
      const inner = city.superblockInner(q);
      expect(city.buildings.some((b) => b.box.maxX > inner.minX && b.box.minX < inner.maxX && b.box.maxZ > inner.minZ && b.box.minZ < inner.maxZ)).toBe(false);
    }
  });

  it('nobody routes into water: ped corners and live junctions are dry, ped links never cross a lake', () => {
    for (const n of city.peds.nodes) expect(city.waterAt(n.x, n.z)).toBeNull();
    for (const n of city.peds.nodes) {
      for (const m of city.peds.neighbours(n.id)) {
        const o = city.peds.nodes[m];
        for (let t = 0.1; t < 1; t += 0.2) {
          const w = city.waterAt(n.x + (o.x - n.x) * t, n.z + (o.z - n.z) * t);
          // Crossing a canal or the river is fine (a bridge), never a lake.
          if (w) expect(w.kind).not.toBe('lake');
        }
      }
    }
    for (const n of city.traffic.nodes) if (city.traffic.neighbours(n.id).length) expect(city.waterAt(n.x, n.z)?.kind ?? 'dry').not.toBe('lake');
  });

  it('the River Wend runs unbroken from the west edge into the bay', () => {
    const river = city.water.filter((w) => w.kind === 'river').sort((a, b) => a.box.minX - b.box.minX);
    expect(river.length).toBe(BLOCKS);
    // Follow the bends of the river: its centre line is water all the way out past the coast.
    const mid = (x: number) => {
      let i = 0;
      while (i + 1 < BLOCKS && city.roadsX[i + 1].c <= x) i++;
      return city.bandShape(i, 5)!.zc(x);
    };
    for (let x = river[0].box.minX + 1; x < city.coastX(mid(city.beach.maxX)) + 20; x += 3) expect(city.waterLevelAt(x, mid(x)), `x ${x}`).not.toBeNull();
    const z = mid(city.beach.minX + 20);
    // Each stretch sits a little below the street beside it; the level only steps under a bridge.
    for (const w of river) {
      const g = city.terrain((w.box.minX + Math.min(w.box.maxX, city.beach.minX)) / 2, w.box.minZ - 2);
      expect(g - w.level).toBeGreaterThan(1.0);
    }
    // The river mouth across the beach is open water, not a bridge.
    expect(city.isBridge(city.beach.minX + 20, z)).toBe(false);
  });

  it('Mirror Lake has an island; Crest Reservoir is open water', () => {
    const mirror = city.superblocks.find((q) => q.name === 'Mirror Lake')!;
    const isl = city.islandOf(mirror)!;
    const cx = (isl.minX + isl.maxX) / 2;
    const cz = (isl.minZ + isl.maxZ) / 2;
    expect(city.waterAt(cx, cz)).toBeNull();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const half = (isl.maxX - isl.minX) / 2 + 8;
      expect(city.waterAt(cx + dx * half, cz + dz * half)?.name).toBe('Mirror Lake');
    }
    const res = city.superblocks.find((q) => q.name === 'Crest Reservoir')!;
    const inner = city.superblockInner(res);
    expect(city.waterAt((inner.minX + inner.maxX) / 2, (inner.minZ + inner.maxZ) / 2)?.name).toBe('Crest Reservoir');
  });

  it('a dozen pedestrian streets, none in the core; every shop, station and hospital fronts an open street', () => {
    const plazas = [...city.closed].filter(([, k]) => k === 'plaza');
    expect(plazas.length).toBe(12);
    for (const [key] of plazas) {
      const [r, sg] = key.slice(1).split(',').map(Number);
      const inCore = key[0] === 'x' ? r >= CORE_X && sg >= CORE_Z && sg < CORE_Z + CORE : sg >= CORE_X && r >= CORE_Z && r <= CORE_Z + CORE;
      expect(inCore).toBe(false);
    }
    for (const l of city.locations) {
      const d = l.building.door;
      // A landmark (Wend General) opens onto its own forecourt first: the street is past that.
      const lm = l.building.landmark !== undefined ? city.landmarks[l.building.landmark] : undefined;
      const p = lm?.plaza;
      const fx = Math.sin(d.facing);
      const fz = Math.cos(d.facing);
      let court = 0;
      if (p) while (court < 60 && d.x + fx * (court + 0.5) > p.minX && d.x + fx * (court + 0.5) < p.maxX && d.z + fz * (court + 0.5) > p.minZ && d.z + fz * (court + 0.5) < p.maxZ) court += 0.5;
      if (lm) expect(court, lm.name).toBeLessThan(30);
      expect(city.isOnRoad(d.x + fx * (court + SIDEWALK + 3), d.z + fz * (court + SIDEWALK + 3)), l.name).toBe(true);
    }
  });

  it('nothing stands in the water: buildings, loot, props (bridges aside)', () => {
    for (const b of city.buildings) {
      expect(city.waterAt(b.door.x, b.door.z)).toBeNull();
      expect(city.waterAt((b.box.minX + b.box.maxX) / 2, (b.box.minZ + b.box.maxZ) / 2)).toBeNull();
    }
    for (const l of city.loot) expect(city.waterAt(l.x, l.z)).toBeNull();
    for (const p of city.props) if (city.waterAt(p.x, p.z)) expect(city.isBridge(p.x, p.z)).toBe(true);
  });
});
