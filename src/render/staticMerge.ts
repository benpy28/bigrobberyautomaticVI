/**
 * Merge a static group of small meshes into one mesh per material (renderer-only): a metro entrance
 * was ~25 boxes, 25 draw calls in the view and as many per shadow cascade, for a few hundred
 * triangles. Same materials and the same vertex attributes, so the same shader programs.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Replace the meshes under `group` by one mesh per material / shadow flags / attribute layout. */
export function mergeStatic(group: THREE.Object3D): void {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const rel = new THREE.Matrix4();
  const buckets = new Map<string, { mat: THREE.Material; cast: boolean; receive: boolean; layers: number; geos: THREE.BufferGeometry[] }>();
  const merged: THREE.Mesh[] = [];
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material) || (m as THREE.InstancedMesh).isInstancedMesh || !m.visible) return;
    const g = m.geometry;
    const layout = Object.keys(g.attributes).sort().join(',') + (g.index ? 'i' : '');
    const key = `${m.material.uuid}|${m.castShadow}|${m.receiveShadow}|${m.layers.mask}|${layout}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { mat: m.material, cast: m.castShadow, receive: m.receiveShadow, layers: m.layers.mask, geos: [] }));
    rel.multiplyMatrices(inv, m.matrixWorld);
    const c = g.clone().applyMatrix4(rel);
    // A mirrored part would turn inside out: keep its own mesh.
    if (rel.determinant() < 0) return;
    b.geos.push(c);
    merged.push(m);
  });
  for (const m of merged) m.removeFromParent();
  for (const b of buckets.values()) {
    if (!b.geos.length) continue;
    const geo = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, b.mat);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    mesh.layers.mask = b.layers;
    mesh.name = group.name;
    group.add(mesh);
  }
}

/**
 * Merge loose static meshes (no parent transform) into one mesh per material, shadow flags, layers,
 * attribute layout and square map cell of `cell` metres (by bounding-box centre), so whole cells off
 * screen are still culled. Each mesh's own transform is baked into the merged geometry; materials
 * that read world positions (the water) see exactly the same values. Mirrored meshes stay as they are.
 */
export function mergeByCell(meshes: THREE.Mesh[], cell: number): THREE.Mesh[] {
  const buckets = new Map<string, { src: THREE.Mesh; geos: THREE.BufferGeometry[] }>();
  const out: THREE.Mesh[] = [];
  const c = new THREE.Vector3();
  for (const m of meshes) {
    m.updateMatrix();
    if (Array.isArray(m.material) || m.matrix.determinant() < 0) { out.push(m); continue; }
    const g = m.geometry.clone().applyMatrix4(m.matrix);
    g.computeBoundingBox();
    g.boundingBox!.getCenter(c);
    const layout = Object.keys(g.attributes).sort().join(',') + (g.index ? 'i' : '');
    const key = `${m.material.uuid}|${m.castShadow}|${m.receiveShadow}|${m.layers.mask}|${m.name}|${layout}|${Math.floor(c.x / cell)},${Math.floor(c.z / cell)}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { src: m, geos: [] }));
    b.geos.push(g);
  }
  for (const b of buckets.values()) {
    const geo = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, b.src.material);
    mesh.castShadow = b.src.castShadow;
    mesh.receiveShadow = b.src.receiveShadow;
    mesh.layers.mask = b.src.layers.mask;
    mesh.name = b.src.name;
    mesh.renderOrder = b.src.renderOrder;
    out.push(mesh);
  }
  return out;
}
