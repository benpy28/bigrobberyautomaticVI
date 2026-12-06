import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { cullByRange, rangeItem } from '../src/render/rangeCull';
import { mergeStatic } from '../src/render/staticMerge';

describe('range culling of small city detail', () => {
  it('hides an item once the camera is further than its range from the item\'s edge', () => {
    const o = { visible: true };
    const items = [{ obj: o, x: 100, z: 0, r: 20, range: 50 }];
    expect(cullByRange(items, 40, 0)).toBe(1); // 60 m to the centre, 40 m to the edge
    expect(o.visible).toBe(true);
    expect(cullByRange(items, 29, 0)).toBe(0); // 71 m to the centre, 51 m to the edge
    expect(o.visible).toBe(false);
    cullByRange(items, 100, 69);
    expect(o.visible).toBe(true);
  });

  it('measures an instanced chunk and a placed group in world space', () => {
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 2);
    im.setMatrixAt(0, new THREE.Matrix4().makeTranslation(10, 0, 0));
    im.setMatrixAt(1, new THREE.Matrix4().makeTranslation(20, 0, 0));
    const a = rangeItem(im, 100);
    expect(a.x).toBeCloseTo(15, 1);
    expect(a.r).toBeGreaterThan(5);
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2)));
    g.position.set(-50, 0, 30);
    const b = rangeItem(g, 100);
    expect(b.x).toBeCloseTo(-50, 5);
    expect(b.z).toBeCloseTo(30, 5);
  });
});

describe('merging a static group', () => {
  it('one mesh per material, same triangles in the same places, shadow flags kept', () => {
    const a = new THREE.MeshStandardMaterial();
    const b = new THREE.MeshStandardMaterial();
    const g = new THREE.Group();
    g.position.set(100, 2, -40);
    g.rotation.y = 0.7;
    const put = (m: THREE.Material, x: number, cast: boolean) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), m);
      mesh.position.set(x, 0.5, 0);
      mesh.scale.set(0.2, 1, 0.2);
      mesh.castShadow = cast;
      g.add(mesh);
    };
    put(a, -1, true);
    put(a, 0, true);
    put(a, 1, true);
    put(b, 2, false);
    g.updateMatrixWorld(true);
    const before = new THREE.Box3().setFromObject(g);
    mergeStatic(g);
    const meshes = g.children as THREE.Mesh[];
    expect(meshes.length).toBe(2);
    const ma = meshes.find((m) => m.material === a)!;
    expect(ma.geometry.index!.count / 3).toBe(36);
    expect(ma.castShadow).toBe(true);
    expect(meshes.find((m) => m.material === b)!.castShadow).toBe(false);
    g.updateMatrixWorld(true);
    const after = new THREE.Box3().setFromObject(g);
    expect(after.min.distanceTo(before.min)).toBeLessThan(1e-6);
    expect(after.max.distanceTo(before.max)).toBeLessThan(1e-6);
  });
});
