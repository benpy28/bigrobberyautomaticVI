import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Batch, FarPacker } from '../src/render/streetHD';

// A flat city stand-in: Batch.build only asks for the ground height.
const city = { terrain: () => 0 } as unknown as Parameters<Batch['build']>[1];

const at = (x: number, z: number) => new THREE.Matrix4().makeTranslation(x, 0, z);

function scene() {
  const near = new THREE.BoxGeometry(1, 1, 1);
  const far = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshStandardMaterial();
  // Full detail (casts) to 140 m, a far model (no shadow) to 900 m.
  const b = new Batch([[near, 0], [far, 140], [null, 900]], mat, true);
  // Cells of 150 m: two near the origin, two far out east (same 600 m chunk), one north.
  for (const [x, z] of [[10, 10], [20, 20], [610, 10], [620, 20], [10, 610]]) b.add(at(x, z));
  const reg = new Map();
  const packer = new FarPacker();
  const group = b.build(reg, city, 150, false, packer);
  packer.finish();
  const cam = new THREE.PerspectiveCamera();
  return { b, group, packer, cam, near, far };
}

const shown = (o: THREE.Object3D) => {
  let n = 0;
  o.traverse((m) => {
    const im = m as THREE.InstancedMesh;
    let vis = true;
    for (let q: THREE.Object3D | null = m; q; q = q.parent) if (!q.visible) vis = false;
    if (im.isInstancedMesh && vis) n += im.count;
  });
  return n;
};

describe('FarPacker', () => {
  it('draws each instance exactly once, from the cell or the shared chunk', () => {
    const { group, packer, cam } = scene();
    for (const x of [0, 200, 615, 1000, 2000]) {
      cam.position.set(x, 2, 0);
      packer.update(cam);
      const total = shown(group) + shown(packer.group);
      const d = (px: number, pz: number) => Math.hypot(px - x, pz, 2);
      // Instances whose cell is within 900 m of the camera are drawn (cell centre decides).
      const expected = [[15, 15, 2], [615, 15, 2], [10, 610, 1]].reduce((s, [cx, cz, n]) => s + (d(cx, cz) < 900 ? n : 0), 0);
      expect(total).toBe(expected);
    }
  });

  it('packs the far cells of one chunk into one mesh', () => {
    const { packer, cam } = scene();
    cam.position.set(0, 2, 0);
    packer.update(cam);
    // East pair (one 600 m chunk) and north cell: the two that are far; near cells draw their own.
    const meshes = packer.group.children.filter((m) => m.visible) as THREE.InstancedMesh[];
    expect(meshes.map((m) => m.count).sort()).toEqual([1, 2]);
    expect(meshes.every((m) => !m.castShadow)).toBe(true);
  });

  it('copies a knocked-down prop edited in the cell mesh', () => {
    const { packer, cam } = scene();
    cam.position.set(0, 2, 0);
    packer.update(cam);
    const east = (packer.group.children as THREE.InstancedMesh[]).find((m) => m.count === 2)!;
    // The registry edits the cell's own (source) mesh; find it through the packer's members.
    const members = (packer as unknown as { chunks: { mesh: THREE.InstancedMesh; members: { src: THREE.InstancedMesh }[] }[] }).chunks.find((c) => c.mesh === east)!.members;
    const src = members[0].src;
    src.setMatrixAt(0, at(1, 1));
    src.instanceMatrix.needsUpdate = true;
    packer.update(cam);
    const m = new THREE.Matrix4();
    const xs = [0, 1].map((i) => (east.getMatrixAt(i, m), new THREE.Vector3().setFromMatrixPosition(m).x));
    expect(xs).toContain(1);
  });
});
