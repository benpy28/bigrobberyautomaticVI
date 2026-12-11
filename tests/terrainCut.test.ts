import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { WALL } from '../src/world/interiors';
import { cutRooms, type CutMesh, type Room } from '../src/render/terrainCut';

/** A 4 m grid over [x0, x0 + n*4] x [z0, z0 + n*4] with heights from h(x, z), like terrainMesh.ts. */
function grid(x0: number, z0: number, n: number, h: (x: number, z: number) => number): CutMesh {
  const pos: number[] = [];
  const uv: number[] = [];
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const x = x0 + i * 4;
      const z = z0 + j * 4;
      pos.push(x, h(x, z), z);
      uv.push(i / n, j / n);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
    }
  }
  return { position: Float32Array.from(pos), normal: new Float32Array(pos.length), uv: Float32Array.from(uv), index: Uint32Array.from(idx) };
}

/** Height of the mesh's surface(s) at (x, z): the highest triangle covering the point, or null. */
function surfaceAt(m: CutMesh, x: number, z: number): number | null {
  const P = m.position;
  let best: number | null = null;
  for (let t = 0; t < m.index.length; t += 3) {
    const [a, b, c] = [m.index[t], m.index[t + 1], m.index[t + 2]];
    const ax = P[a * 3], az = P[a * 3 + 2], bx = P[b * 3], bz = P[b * 3 + 2], cx = P[c * 3], cz = P[c * 3 + 2];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) continue;
    const w0 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
    const w1 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    const w2 = 1 - w0 - w1;
    if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
    const y = w0 * P[a * 3 + 1] + w1 * P[b * 3 + 1] + w2 * P[c * 3 + 1];
    if (best === null || y > best) best = y;
  }
  return best;
}

describe('ground under building floors (terrainCut)', () => {
  // A slope rising 0.3 m per metre along -x; a room 9.3 x 10.3 m whose floor is at the low (door) side.
  const slope = (x: number) => (40 - x) * 0.3;
  const room: Room = { minX: 10.7, maxX: 20, minZ: 10.7, maxZ: 21, below: slope(20) - 0.2 };

  it('nothing pokes through the floor anywhere in the room, right up to the walls', () => {
    const lowerOnlyVertices = grid(0, 0, 10, (x, z) => {
      const inRoom = x > room.minX && x < room.maxX && z > room.minZ && z < room.maxZ;
      return inRoom ? Math.min(slope(x), room.below) : slope(x);
    });
    const cut = cutRooms(grid(0, 0, 10, slope), [room]);
    let poked = 0;
    for (let x = room.minX + 0.05; x < room.maxX; x += 0.37) {
      for (let z = room.minZ + 0.05; z < room.maxZ; z += 0.41) {
        expect(surfaceAt(cut, x, z)!).toBeLessThanOrEqual(room.below + 1e-4);
        if (surfaceAt(lowerOnlyVertices, x, z)! > room.below + 0.05) poked++;
      }
    }
    // The old way (lower the grid vertices inside the room) left most of this room under a slope.
    expect(poked).toBeGreaterThan(20);
  });

  it('outside the room the surface is exactly the terrain (no dip or gap at the walls)', () => {
    const cut = cutRooms(grid(0, 0, 10, slope), [room]);
    for (const [x, z] of [[10.6, 15], [20.1, 15], [15, 10.6], [15, 21.1], [3, 3], [30, 35], [10.69, 10.69]]) {
      expect(surfaceAt(cut, x, z)!).toBeCloseTo(slope(x), 4);
    }
  });

  it('covers the plane with no holes, and leaves untouched triangles as they were', () => {
    const src = grid(0, 0, 10, slope);
    const cut = cutRooms(src, [room]);
    for (let x = 0.3; x < 40; x += 1.7) for (let z = 0.3; z < 40; z += 1.3) expect(surfaceAt(cut, x, z)).not.toBeNull();
    // Far from the room the original indices are reused.
    expect(Array.from(cut.index.slice(0, 6))).toEqual(Array.from(src.index.slice(0, 6)));
  });

  it('pieces share vertices: no vertex is made twice, and kept grid vertices are reused', () => {
    // (each piece used to get its own copies: the city's ground was 1.27M vertices, 49 MB; shared, ~0.62M)
    const src = grid(0, 0, 10, slope);
    const cut = cutRooms(src, [room]);
    const n0 = src.position.length / 3;
    const n = cut.position.length / 3;
    const seen = new Set<string>();
    const at = (i: number) => `${cut.position[i * 3].toFixed(3)},${cut.position[i * 3 + 1].toFixed(3)},${cut.position[i * 3 + 2].toFixed(3)}`;
    for (let i = 0; i < n0; i++) seen.add(at(i));
    for (let i = n0; i < n; i++) {
      expect(seen.has(at(i))).toBe(false);
      seen.add(at(i));
    }
    // Every new vertex is used, and the triangles are typed arrays of exactly their size.
    const used = new Set(cut.index);
    for (let i = n0; i < n; i++) expect(used.has(i)).toBe(true);
    expect(cut.index.length % 3).toBe(0);
    expect(cut.normal.length).toBe(cut.position.length);
    expect(cut.uv.length).toBe((cut.position.length / 3) * 2);
    // About one lowered copy per grid vertex inside the room plus the points on its walls.
    expect(n - n0).toBeLessThan(60);
  });

  it('on the real city: every room on a hillside is clear of the ground', () => {
    const city = new City(1337);
    // The steepest lots (diners by the shore rise 5-8 m behind their doors). Picked by measuring, not by index:
    // the building list changes whenever the map does.
    const rooms: Room[] = city.buildings.map((b) => ({ minX: b.box.minX + WALL, maxX: b.box.maxX - WALL, minZ: b.box.minZ + WALL, maxZ: b.box.maxZ - WALL, below: b.base - 0.2 }));
    const rise = (b: (typeof city.buildings)[number]): number => {
      let r = -Infinity;
      for (let x = b.box.minX; x <= b.box.maxX; x += 2) for (let z = b.box.minZ; z <= b.box.maxZ; z += 2) r = Math.max(r, city.terrain(x, z) - b.base);
      return r;
    };
    const steep = city.buildings.map((b) => ({ b, r: rise(b) })).sort((a, c) => c.r - a.r).slice(0, 4);
    expect(steep[0].r).toBeGreaterThan(3); // the test really covers a hillside
    for (const { b } of steep) {
      const x0 = Math.floor((b.box.minX - 8) / 4) * 4;
      const z0 = Math.floor((b.box.minZ - 8) / 4) * 4;
      const n = Math.ceil((Math.max(b.box.maxX - x0, b.box.maxZ - z0) + 8) / 4);
      const cut = cutRooms(grid(x0, z0, n, (x, z) => city.terrain(x, z)), rooms);
      for (let x = b.box.minX + WALL + 0.05; x < b.box.maxX - WALL; x += 0.9) {
        for (let z = b.box.minZ + WALL + 0.05; z < b.box.maxZ - WALL; z += 0.9) expect(surfaceAt(cut, x, z)!).toBeLessThan(b.base);
      }
    }
  });
});
