/**
 * The drawn ground against the water and the plants on it (terrainMesh.ts groundMesh, terrainCut.ts
 * cutWater, foliage.ts footing). The ground used to be lowered only at the 4 m grid vertices inside the
 * water: every triangle crossing an outline sloped from the bed up to the bank, so the bank sank under
 * the water's surface within a cell of it (the water's edge hung in the air) and bushes placed on the
 * real terrain there floated (up to 12 m over the reservoir's bank).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { Foliage, footing } from '../src/world/foliage';
import { groundMesh, WATER_BED } from '../src/render/terrainMesh';
import { cutWater, type CutMesh } from '../src/render/terrainCut';
import * as THREE from 'three';
import { quayBox } from '../src/render/cityMesh';

/** Point queries on a triangle mesh: the highest triangle over (x, z), or null. */
class Surface {
  private cells = new Map<number, number[]>();
  constructor(private m: { P: ArrayLike<number>; I: ArrayLike<number> }, private cell = 8) {
    const { P, I } = m;
    for (let t = 0; t < I.length; t += 3) {
      const xs = [P[I[t] * 3], P[I[t + 1] * 3], P[I[t + 2] * 3]];
      const zs = [P[I[t] * 3 + 2], P[I[t + 1] * 3 + 2], P[I[t + 2] * 3 + 2]];
      for (let cx = Math.floor(Math.min(...xs) / cell); cx <= Math.floor(Math.max(...xs) / cell); cx++) {
        for (let cz = Math.floor(Math.min(...zs) / cell); cz <= Math.floor(Math.max(...zs) / cell); cz++) {
          const k = (cx + 4096) * 8192 + cz + 4096;
          let l = this.cells.get(k);
          if (!l) this.cells.set(k, (l = []));
          l.push(t);
        }
      }
    }
  }
  at(x: number, z: number): number | null {
    const { P, I } = this.m;
    const l = this.cells.get((Math.floor(x / this.cell) + 4096) * 8192 + Math.floor(z / this.cell) + 4096);
    let best: number | null = null;
    for (const t of l ?? []) {
      const a = I[t], b = I[t + 1], c = I[t + 2];
      const ax = P[a * 3], az = P[a * 3 + 2], bx = P[b * 3], bz = P[b * 3 + 2], cx = P[c * 3], cz = P[c * 3 + 2];
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-9) continue;
      const w0 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
      const w1 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-5 || w1 < -1e-5 || w2 < -1e-5) continue;
      const y = w0 * P[a * 3 + 1] + w1 * P[b * 3 + 1] + w2 * P[c * 3 + 1];
      if (best === null || y > best) best = y;
    }
    return best;
  }
}

describe('quay walls (cityMesh.ts quayBox)', () => {
  it('stand upright along the edge they line, whichever way it bends, from under the bed to over the bank', () => {
    // (the turn used to be passed as a tilt about x: the walls leant out of the water like slabs)
    const hill = { terrain: (x: number, z: number) => 3 + 0.2 * x - 0.1 * z };
    for (let k = 0; k < 24; k++) {
      const a = { x: 3 * k, z: -k };
      const ang = (k / 24) * Math.PI * 2;
      const b = { x: a.x + 5 * Math.cos(ang), z: a.z + 5 * Math.sin(ang) };
      const q = quayBox(hill, 1, a, b);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(q.x, q.y, q.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, q.ry, 0)), new THREE.Vector3(q.sx, q.sy, q.sz));
      // The box's ends are on the edge line, its top over the bank at both ends, its bottom under the bed.
      for (const [t, p] of [[-0.5, a], [0.5, b]] as const) {
        const end = new THREE.Vector3(t * (5 / (5 + 0.3)), 0.5, 0).applyMatrix4(m);
        expect(end.x).toBeCloseTo(p.x, 5);
        expect(end.z).toBeCloseTo(p.z, 5);
        expect(end.y).toBeGreaterThan(hill.terrain(p.x, p.z));
        expect(new THREE.Vector3(t * (5 / (5 + 0.3)), -0.5, 0).applyMatrix4(m).y).toBeLessThan(1 - WATER_BED);
      }
    }
  });
});

describe('cutWater on a slope', () => {
  // A 4 m grid rising along x, and a round pond (well off the grid lines) whose bed is at 0.
  const n = 12;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) pos.push(i * 4, 2 + i * 0.25, j * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i;
    idx.push(a, a + n + 1, a + 1, a + n + 1, a + n + 2, a + 1);
  }
  const mesh: CutMesh = { position: Float32Array.from(pos), normal: new Float32Array(pos.length), uv: new Float32Array((pos.length / 3) * 2), index: Uint32Array.from(idx) };
  const ring = Array.from({ length: 40 }, (_, k) => ({ x: 23.3 + 9.1 * Math.cos((k / 40) * Math.PI * 2), z: 24.7 + 9.1 * Math.sin((k / 40) * Math.PI * 2) }));
  const cut = cutWater(mesh, [{ rings: [ring], below: 0 }]);
  const s = new Surface({ P: cut.position, I: cut.index });
  const inside = (x: number, z: number) => {
    let r = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if (ring[i].z > z !== ring[j].z > z && x < ((ring[j].x - ring[i].x) * (z - ring[i].z)) / (ring[j].z - ring[i].z) + ring[i].x) r = !r;
    return r;
  };
  it('the bank is the terrain right up to the outline, the water side is at the bed', () => {
    for (let x = 0.3; x < 48; x += 0.53) {
      for (let z = 0.3; z < 48; z += 0.47) {
        const y = s.at(x, z);
        expect(y).not.toBeNull();
        if (inside(x, z)) expect(y!).toBeCloseTo(0, 4);
        else expect(y!).toBeCloseTo(2 + x * 0.0625, 4);
      }
    }
  });
  it('adds only the split points', () => {
    expect(cut.position.length / 3 - (n + 1) * (n + 1)).toBeLessThan(400);
    expect(cut.index.length % 3).toBe(0);
  });
});

describe.each([1337, 1])('the city ground (seed %i)', (seed) => {
  let city: City;
  let surf: Surface;
  beforeAll(() => {
    city = new City(seed);
    const { geo } = groundMesh(city);
    surf = new Surface({ P: geo.attributes.position.array as Float32Array, I: geo.index!.array as Uint32Array });
  });

  it('every body of water sits below its banks: the drawn bank at a quay is the terrain, the bed under the water; a lake shore runs into it', () => {
    const bad: string[] = [];
    let checked = 0;
    for (const w of city.water) {
      for (const ring of [w.shape.outer, ...(w.shape.holes ?? [])]) {
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i];
          const b = ring[(i + 1) % ring.length];
          const len = Math.hypot(b.x - a.x, b.z - a.z);
          if (len < 0.5) continue;
          const nx = -(b.z - a.z) / len;
          const nz = (b.x - a.x) / len;
          for (let t = 0.25; t < 1; t += 0.5) {
            const x = a.x + (b.x - a.x) * t;
            const z = a.z + (b.z - a.z) * t;
            for (const side of [-1, 1]) {
              const px = x + nx * 0.3 * side;
              const pz = z + nz * 0.3 * side;
              const here = city.waterAt(px, pz);
              if (here && here !== w) continue; // the next stretch of the same canal / river
              const y = surf.at(px, pz);
              if (y === null || city.buildingAt(px, pz) >= 0) continue;
              checked++;
              if (w.kind === 'lake') {
                // A natural shore (no quay): the ground runs through the waterline with no step, the shelf a
                // little below it, the bank a little above (never a dip under the water's edge: the water would
                // hang in the air there; the 4 m grid leaves the bank a little steep right at the water).
                if (here ? y > w.level + 0.01 || y < w.level - 0.6 : y < w.level - 0.06 || y > w.level + 0.6 || y > city.terrain(px, pz) + 0.45)
                  bad.push(`${w.name} ${here ? 'shelf' : 'bank'} ${(y - w.level).toFixed(2)} at ${px.toFixed(1)},${pz.toFixed(1)}`);
              } else if (here) {
                if (y > w.level - WATER_BED + 0.01) bad.push(`${w.name} bed ${(y - w.level).toFixed(2)} at ${px.toFixed(1)},${pz.toFixed(1)}`);
              } else if (px < city.coastX(pz) - 10) {
                // (the shore shelf under the bay starts 6 m inland of the coast: sampled on the 4 m grid)
                // The bank: the terrain, above the water.
                if (Math.abs(y - city.terrain(px, pz)) > 0.02 || y < w.level + 0.3) bad.push(`${w.name} bank ${(y - w.level).toFixed(2)} over the water at ${px.toFixed(1)},${pz.toFixed(1)}`);
              }
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(2000);
    expect(bad.slice(0, 10)).toEqual([]);
  });

  it('no bush or hedge floats over (or is buried in) the drawn ground, across its whole footprint', () => {
    const foliage = new Foliage(city);
    const SINK = 0.12; // foliageView FOOT_SINK
    const bad: string[] = [];
    for (const it of foliage.items) {
      const f = footing(it, (x, z) => city.terrain(x, z));
      const cx = it.az;
      const cz = -it.ax;
      for (let t = -1; t <= 1; t += 0.25) {
        for (const s of [-1, 0, 1]) {
          const along = it.kind === 'hedge' ? it.hl : it.hl * 0.7;
          const x = it.x + it.ax * along * t + cx * it.hw * s;
          const z = it.z + it.az * along * t + cz * it.hw * s;
          const y = surf.at(x, z);
          if (y === null) continue;
          const base = (it.kind === 'hedge' ? f.y0 + ((f.y1 - f.y0) * (t + 1)) / 2 : f.y0) - SINK;
          // Floating: the root's bottom above the ground. Buried: more than half a metre in.
          if (base > y + 0.05 || base < y - 0.6) bad.push(`${it.kind} at ${it.x.toFixed(1)},${it.z.toFixed(1)}: ${(base - y).toFixed(2)} m`);
        }
      }
    }
    expect(foliage.items.length).toBeGreaterThan(1000);
    expect([...new Set(bad)].slice(0, 10)).toEqual([]);
  });
});
