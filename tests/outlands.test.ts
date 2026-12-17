/**
 * The land past the city edge (outlands.ts): it meets the drawn ground exactly at the ground mesh's edge,
 * rises into hills and ridges towards the distance (no flat plane, no even band on the skyline), falls
 * into the bay at the coast, and Ultra's skyline ring stands up to the land beyond the far plane.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { City } from '../src/world/city';
import { groundMesh, groundRect } from '../src/render/terrainMesh';
import { buildOutlandArrays, loopPoint, OutlandField, OutlandHeights, OUT_REACH, ringProfile, RING_SEGMENTS, rowOffsets, rowParams, type OutlandArrays } from '../src/render/outlands';
import { shelfHeight } from '../src/render/rainFloor';

let city: City;
let rect: ReturnType<typeof groundRect>;
let arr: OutlandArrays;
let F: OutlandField;

beforeAll(() => {
  city = new City(1337);
  rect = groundRect(city);
  F = new OutlandField(city, rect);
  arr = buildOutlandArrays(city, rect, new THREE.Color(0x7d8a55));
});

describe('the outlands', () => {
  it('start exactly on the ground mesh edge: same vertices, same heights, all the way round', () => {
    const { geo } = groundMesh(city);
    const P = geo.attributes.position.array as Float32Array;
    // The ground's own outer vertices on the west, north and south edges.
    const edge = new Map<string, number>();
    for (let i = 0; i < P.length; i += 3) {
      const x = P[i];
      const z = P[i + 2];
      const onW = x === Math.fround(rect.minX);
      const onN = z === Math.fround(rect.maxZ);
      const onS = z === Math.fround(rect.minZ);
      if (onW || onN || onS) edge.set(`${x},${z}`, P[i + 1]);
    }
    expect(edge.size).toBe(2 * (rect.nx + 1) + rect.nz - 1);
    // The outlands' first row.
    const seam = rowParams(rect, 0).length;
    const O = arr.position;
    const seen = new Set<string>();
    for (let v = 0; v < seam; v++) {
      const k = `${O[v * 3]},${O[v * 3 + 2]}`;
      expect(edge.has(k), k).toBe(true);
      expect(O[v * 3 + 1]).toBe(edge.get(k));
      seen.add(k);
    }
    expect(seen.size).toBe(edge.size);
  });

  it('every triangle faces up (no holes or flipped land), and the land is a few hundred thousand triangles at most', () => {
    const P = arr.position;
    const I = arr.index;
    let land = 0;
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t], I[t + 1], I[t + 2]];
      if (a >= arr.landVerts) continue;
      land++;
      const ux = P[b * 3] - P[a * 3], uz = P[b * 3 + 2] - P[a * 3 + 2];
      const vx = P[c * 3] - P[a * 3], vz = P[c * 3 + 2] - P[a * 3 + 2];
      expect(uz * vx - ux * vz).toBeGreaterThan(0);
    }
    expect(land).toBeLessThan(200_000);
    expect(I.length / 3).toBeLessThan(400_000);
    expect(arr.trees).toBeGreaterThan(2000);
    expect(arr.farms).toBeGreaterThan(10);
    expect(arr.pylons).toBeGreaterThan(5);
  });

  it('rise into hills towards the distance, with a skyline that is never an even band', () => {
    const avg = (t: number) => {
      let s = 0;
      let n = 0;
      for (let u = 0.2; u < 4.8; u += 0.01) {
        const p = loopPoint(rect, u, t);
        if (p.x > city.coastX(p.z) - 500) continue;
        s += F.height(p.x, p.z);
        n++;
      }
      return s / n;
    };
    expect(avg(300)).toBeGreaterThan(avg(0) + 3);
    expect(avg(900)).toBeGreaterThan(avg(300) + 15);
    expect(avg(1700)).toBeGreaterThan(avg(900));
    // the far row: tall in places, low in others
    const far: number[] = [];
    for (let u = 1; u < 4; u += 0.005) {
      const p = loopPoint(rect, u, OUT_REACH);
      far.push(F.height(p.x, p.z));
    }
    expect(Math.max(...far) - Math.min(...far)).toBeGreaterThan(60);
    // it changes over a few hundred metres, not just once round the city
    let turns = 0;
    for (let i = 2; i < far.length; i++) if ((far[i] - far[i - 1]) * (far[i - 1] - far[i - 2]) < 0) turns++;
    expect(turns).toBeGreaterThan(20);
  });

  it('fall into the bay at the coast', () => {
    for (const z of [rect.maxZ + 300, rect.maxZ + 1200, rect.minZ - 300, rect.minZ - 1200]) {
      const c = city.coastX(z);
      expect(F.height(c + 30, z)).toBeLessThan(-0.3);
      expect(F.ground(c - 600, z)).toBeGreaterThan(-0.3);
    }
  });

  it('rows get coarser further out', () => {
    const rows = rowOffsets();
    expect(rows[0]).toBe(0);
    expect(rows[1]).toBe(4);
    expect(rows[rows.length - 1]).toBe(OUT_REACH);
    expect(rows.length).toBeLessThan(120);
  });

  it("Ultra's ring stands to the skyline beyond the far plane over the land, and lies flat out to sea", () => {
    const H = new OutlandHeights(F);
    const prof = new Float32Array(RING_SEGMENTS * 2);
    const cx = -600;
    const cz = 0;
    const cy = city.terrain(cx, cz) + 30;
    ringProfile(H, cx, cy, cz, 1600, (x, z) => shelfHeight(city, x, z), prof);
    const at = (deg: number) => {
      const k = Math.round((deg / 360) * RING_SEGMENTS) % RING_SEGMENTS;
      return { bottom: prof[k * 2], top: prof[k * 2 + 1] };
    };
    // west (x-): land rising beyond, the ring stands up above the ground there
    const w = at(180);
    expect(w.top - w.bottom).toBeGreaterThan(30);
    // east (x+): the bay, nothing stands up
    const e = at(0);
    expect(e.top).toBeLessThanOrEqual(e.bottom + 0.01);
  });
});

describe("the skyline ring's radius", () => {
  it('stays nearer than where the post chain reads the depth buffer as sky', async () => {
    const { ringRadius, SKY_DEPTH } = await import('../src/render/outlands');
    for (const [near, far] of [[0.1, 1700], [0.1, 1150], [0.1, 2210], [0.3, 1700]]) {
      const R = ringRadius(near, far);
      // perspective depth (0..1) at R
      const d = (far / (far - near)) * (1 - near / R);
      expect(d).toBeLessThan(SKY_DEPTH);
      expect(R).toBeLessThan(far);
      expect(R).toBeGreaterThan(far * 0.5);
    }
  });
});
