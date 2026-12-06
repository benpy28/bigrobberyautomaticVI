/**
 * Distance culling for small static city detail (renderer-only). Frustum culling alone draws every
 * chunk of bus shelters, metro railings and signs out to the far plane (1.7 km on Ultra), where a
 * whole shelter is a pixel or two: each chunk is one draw call in the view and one per shadow
 * cascade. Here each chunk is hidden once its nearest point is further than its range.
 */
import * as THREE from 'three';

export interface RangeItem {
  obj: { visible: boolean };
  /** Bounding circle on the ground plane (m). */
  x: number;
  z: number;
  r: number;
  /** Hidden when the camera is further than this from the circle's edge (m). */
  range: number;
}

const _box = new THREE.Box3();
const _sphere = new THREE.Sphere();

/** A range item for a built (static, world-space) object: an instanced chunk or a group of meshes. */
export function rangeItem(obj: THREE.Object3D, range: number): RangeItem {
  const im = obj as THREE.InstancedMesh;
  if (im.isInstancedMesh) {
    if (!im.boundingSphere) im.computeBoundingSphere();
    _sphere.copy(im.boundingSphere!);
  } else {
    obj.updateMatrixWorld(true);
    _box.setFromObject(obj).getBoundingSphere(_sphere);
  }
  return { obj, x: _sphere.center.x, z: _sphere.center.z, r: _sphere.radius, range };
}

/** Every object of a group (its direct children) as range items. */
export function rangeItems(group: THREE.Object3D, range: number): RangeItem[] {
  return group.children.map((c) => rangeItem(c, range));
}

/** Show the items in range of the camera at (cx, cz); returns how many are shown. */
export function cullByRange(items: RangeItem[], cx: number, cz: number): number {
  let shown = 0;
  for (const it of items) {
    const dx = it.x - cx;
    const dz = it.z - cz;
    const lim = it.range + it.r;
    const on = dx * dx + dz * dz < lim * lim;
    it.obj.visible = on;
    if (on) shown++;
  }
  return shown;
}
