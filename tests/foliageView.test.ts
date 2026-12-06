import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Foliage, type FoliageItem } from '../src/world/foliage';
import type { City } from '../src/world/city';
import { FOLIAGE_CELL, FOLIAGE_FAR, FoliageView, foliageCell } from '../src/render/foliageView';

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
