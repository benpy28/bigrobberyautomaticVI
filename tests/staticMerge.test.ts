import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { mergeByCell } from '../src/render/staticMerge';

const sheet = (mat: THREE.Material, x: number, z: number, y: number): THREE.Mesh => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2).translate(x, 0, z), mat);
  m.position.y = y;
  m.receiveShadow = true;
  m.name = 'water';
  return m;
};

describe('mergeByCell', () => {
  it('merges per material and cell, baking each transform', () => {
    const a = new THREE.MeshStandardMaterial();
    const b = new THREE.MeshStandardMaterial();
    const out = mergeByCell([sheet(a, 10, 10, -2), sheet(a, 40, 10, -2.5), sheet(b, 20, 20, -2), sheet(a, 900, 10, -2)], 600);
    expect(out.length).toBe(3);
    const big = out.find((m) => m.material === a && m.geometry.attributes.position.count === 8)!;
    expect(big).toBeTruthy();
    expect(big.receiveShadow).toBe(true);
    expect(big.name).toBe('water');
    // Each sheet keeps its own level (the transform is baked in).
    const ys = new Set(Array.from(big.geometry.attributes.position.array as Float32Array).filter((_, i) => i % 3 === 1));
    expect([...ys].sort((p, q) => p - q)).toEqual([-2.5, -2]);
    expect(big.position.y).toBe(0);
    // Same triangle count in total.
    const tris = (ms: THREE.Mesh[]) => ms.reduce((s, m) => s + (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3, 0);
    expect(tris(out)).toBe(8);
  });
});
