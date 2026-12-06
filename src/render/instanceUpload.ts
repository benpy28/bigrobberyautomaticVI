/**
 * Instanced meshes refilled every frame: upload only the instances drawn this frame. Flagging the
 * whole attribute re-sent every slot (the full capacity, 160 people) of every attachment mesh each
 * frame, empty ones included: ~80 meshes in the Ultra crowd. Renderer-only.
 */
import type * as THREE from 'three';

/** Mark the first `count` items of `attr` for upload (nothing when `count` is 0). */
export function uploadPrefix(attr: THREE.BufferAttribute | null | undefined, count: number): void {
  if (!attr || count <= 0) return;
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, Math.min(count, attr.count) * attr.itemSize);
  attr.needsUpdate = true;
}
