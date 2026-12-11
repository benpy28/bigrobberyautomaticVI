import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { groundPlane } from '../src/render/terrainMesh';

describe('ground grid (terrainMesh groundPlane)', () => {
  it('is the PlaneGeometry it replaced, turned flat and moved: same vertices, uvs, triangles and facing', () => {
    const [minX, minZ, W, D, nx, nz] = [-1234, -987, 400, 360, 100, 90];
    const ref = new THREE.PlaneGeometry(W, D, nx, nz);
    ref.rotateX(-Math.PI / 2);
    ref.translate(minX + W / 2, 0, minZ + D / 2);
    const g = groundPlane(minX, minZ, W, D, nx, nz);
    const a = ref.attributes.position.array, b = g.attributes.position.array;
    expect(b.length).toBe(a.length);
    for (let i = 0; i < a.length; i++) expect(Math.abs(a[i] - b[i])).toBeLessThan(1e-3);
    expect(Array.from(g.attributes.uv.array)).toEqual(Array.from(ref.attributes.uv.array));
    expect(Array.from(g.index!.array)).toEqual(Array.from(ref.index!.array));
    expect(g.index!.array).toBeInstanceOf(Uint32Array);
    g.computeVertexNormals();
    for (let i = 0; i < g.attributes.normal.count; i++) expect(g.attributes.normal.getY(i)).toBeCloseTo(1, 6);
  });
});
