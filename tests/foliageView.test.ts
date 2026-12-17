import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Foliage, type FoliageItem } from '../src/world/foliage';
import type { City } from '../src/world/city';
import { FOLIAGE_CELL, FOLIAGE_FAR, FoliageView, foliageCell, hedgeRuns } from '../src/render/foliageView';
import { bushGeometryHD, hedgeGeometryHD } from '../src/render/foliageHD';

const item = (kind: 'hedge' | 'bush', x: number, z: number, seed = 0.3): FoliageItem =>
  ({ kind, x, z, ax: 1, az: 0, hl: kind === 'hedge' ? 1.2 : 0.8, hw: kind === 'hedge' ? 0.4 : 0.8, h: 1.2, mass: 200, seed });

/** Ultra foliage: one instanced batch per kind per map chunk, a coarse shell past FOLIAGE_FAR. */
describe('foliage view chunks', () => {
  const city = { terrain: () => 0 } as unknown as City;
  const items = [item('hedge', 5, 5), item('hedge', 8, 5), item('bush', 6, 9), item('bush', FOLIAGE_CELL * 3 + 5, 4), item('hedge', -FOLIAGE_CELL + 3, 2)];
  const fol = new Foliage({ items });
  const view = new FoliageView(fol, city, true);
  const lods = view.group.children as THREE.LOD[];

  it('splits items by kind and chunk, every item drawn once, both levels sharing the instances', () => {
    expect(foliageCell(5, 5)).toBe(foliageCell(8, 9));
    expect(foliageCell(5, 5)).not.toBe(foliageCell(FOLIAGE_CELL * 3 + 5, 4));
    expect(lods.length).toBe(4); // hedges in cell 0, bush in cell 0, bush in cell 3, hedge in cell -1
    let total = 0;
    for (const lod of lods) {
      expect(lod.isLOD).toBe(true);
      expect(lod.levels.length).toBe(2);
      const [near, far] = lod.levels.map((l) => l.object as THREE.InstancedMesh);
      expect(lod.levels[1].distance).toBe(FOLIAGE_FAR);
      expect(far.instanceMatrix).toBe(near.instanceMatrix);
      expect(far.count).toBe(near.count);
      expect(far.geometry.index!.count).toBeLessThan(near.geometry.index!.count);
      total += near.count;
      // instances are in world space: the mesh undoes the LOD's offset
      lod.updateMatrixWorld(true);
      const m = new THREE.Matrix4();
      near.getMatrixAt(0, m);
      const p = new THREE.Vector3().setFromMatrixPosition(m).applyMatrix4(near.matrixWorld);
      expect(items.some((it) => Math.abs(it.x - p.x) < 1e-6 && Math.abs(it.z - p.z) < 1e-6)).toBe(true);
    }
    expect(total).toBe(items.length);
  });

  it('a flattened bush only re-uploads its own chunk', () => {
    const versions = () => lods.map((l) => (l.levels[0].object as THREE.InstancedMesh).instanceMatrix.version);
    const before = versions();
    fol.flat.set(3, { t: 0, touched: 0, speed: 10, dx: 0, dz: 1 } as never);
    view.update(0.1);
    const after = versions();
    const changed = after.map((v, i) => v !== before[i]);
    expect(changed.filter(Boolean).length).toBe(1);
  });
});

/** Ultra / High hedges: runs of segments join without seams, rounded only where a run ends. */
describe('HD hedge runs and leaves', () => {
  const seg = (x: number, z: number, ax = 1, az = 0): FoliageItem => ({ kind: 'hedge', x, z, ax, az, hl: 1.2, hw: 0.4, h: 1.4, mass: 260, seed: x / 100 + 0.01 });
  // A run of three along x, a lone segment, and a run of two along z.
  const items = [seg(0, 0), seg(2.4, 0), seg(4.8, 0), seg(20, 20), seg(40, 0, 0, 1), seg(40, 2.4, 0, 1), item('bush', 60, 60)];

  it('flags the run ends (1 = rounded) and gives a run one tone', () => {
    const runs = hedgeRuns(items);
    expect(runs.size).toBe(6);
    expect(runs.get(0)).toMatchObject({ a: 1, b: 0 });
    expect(runs.get(1)).toMatchObject({ a: 0, b: 0 });
    expect(runs.get(2)).toMatchObject({ a: 0, b: 1 });
    expect(runs.get(3)).toMatchObject({ a: 1, b: 1 });
    expect(runs.get(4)).toMatchObject({ a: 1, b: 0 });
    expect(runs.get(5)).toMatchObject({ a: 0, b: 1 });
    expect(runs.get(0)!.tone).toBe(runs.get(2)!.tone);
    expect(runs.get(4)!.tone).toBe(runs.get(5)!.tone);
  });

  it('writes the flags into each chunk, shared by both levels, on the shared geometry buffers', () => {
    const view = new FoliageView(new Foliage({ items }), { terrain: () => 0 } as unknown as City, true, true);
    const lods = view.group.children as THREE.LOD[];
    for (const lod of lods) {
      const [near, far] = lod.levels.map((l) => l.object as THREE.InstancedMesh);
      const ends = near.geometry.getAttribute('folEnd');
      expect(ends).toBeDefined();
      expect(far.geometry.getAttribute('folEnd')).toBe(ends);
      expect(near.geometry.getAttribute('folLeaf')).toBeDefined();
    }
    const hedgeLods = lods.filter((l) => (l.levels[0].object as THREE.InstancedMesh).count >= 3);
    const ends = (hedgeLods[0].levels[0].object as THREE.InstancedMesh).geometry.getAttribute('folEnd');
    const flags = Array.from({ length: ends.count }, (_, k) => ends.getX(k) + ends.getY(k));
    expect(flags.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    // Two chunks' geometries share the position buffer (one upload).
    const a = (lods[0].levels[0].object as THREE.InstancedMesh).geometry;
    const same = lods.slice(1).map((l) => (l.levels[0].object as THREE.InstancedMesh).geometry).find((g) => g.getAttribute('folLeaf').count === a.getAttribute('folLeaf').count);
    if (same) expect(same.getAttribute('position')).toBe(a.getAttribute('position'));
  });

  it('rounds the ends either side of a flattened segment, and opens them again when it grows back', () => {
    const fol = new Foliage({ items });
    const view = new FoliageView(fol, { terrain: () => 0 } as unknown as City, true, true);
    const near = (view.group.children as THREE.LOD[]).map((l) => l.levels[0].object as THREE.InstancedMesh).find((m) => m.count === 6)!;
    const ends = near.geometry.getAttribute('folEnd');
    // all six hedges share chunk 0, in item order: 0, 1, 2 are the run of three.
    const flags = () => [0, 1, 2].map((k) => [ends.getX(k), ends.getY(k)]);
    expect(flags()).toEqual([[1, 0], [0, 0], [0, 1]]);
    fol.flat.set(1, { t: 0, touched: 0, speed: 10, dx: 0, dz: 1 } as never);
    view.update(0.1);
    expect(flags()).toEqual([[1, 1], [1, 1], [1, 1]]);
    fol.flat.delete(1);
    view.update(0.2);
    expect(flags()).toEqual([[1, 0], [0, 0], [0, 1]]);
  });

  it('keeps the leaf budget: near hedge segment and shrub, coarse far shells', () => {
    const tris = (g: THREE.BufferGeometry) => g.index!.count / 3;
    expect(tris(hedgeGeometryHD(false))).toBeLessThan(2400);
    expect(tris(hedgeGeometryHD(true))).toBeLessThan(200);
    expect(tris(bushGeometryHD(false))).toBeLessThan(1300);
    expect(tris(bushGeometryHD(true))).toBeLessThan(200);
    // Leaves sit on the shell: their anchors are on the unit profile, their shape in metres (folLeaf.xyz).
    const g = hedgeGeometryHD(false);
    const leaf = g.getAttribute('folLeaf');
    let leaves = 0;
    for (let i = 0; i < leaf.count; i++) {
      if (leaf.getW(i) <= 0) continue;
      leaves++;
      expect(Math.hypot(leaf.getX(i), leaf.getY(i), leaf.getZ(i))).toBeLessThan(0.35);
    }
    expect(leaves).toBeGreaterThan(1000);
  });
});

describe('Low / Phone foliage', () => {
  it('keeps the plain shells (no leaves, no end flags)', () => {
    const view = new FoliageView(new Foliage({ items: [item('hedge', 5, 5), item('bush', 9, 9)] }), { terrain: () => 0 } as unknown as City, false, false);
    for (const lod of view.group.children as THREE.LOD[]) {
      const g = (lod.levels[0].object as THREE.InstancedMesh).geometry;
      expect(g.getAttribute('folEnd')).toBeUndefined();
      expect(g.getAttribute('folLeaf')).toBeUndefined();
    }
  });
});
