import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { uploadPrefix } from '../src/render/instanceUpload';

describe('instance uploads', () => {
  it('uploads only the instances drawn this frame', () => {
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 160);
    m.setColorAt(0, new THREE.Color(1, 1, 1));
    const v0 = m.instanceMatrix.version;
    uploadPrefix(m.instanceMatrix, 12);
    uploadPrefix(m.instanceColor, 12);
    expect(m.instanceMatrix.updateRanges).toEqual([{ start: 0, count: 12 * 16 }]);
    expect(m.instanceColor!.updateRanges).toEqual([{ start: 0, count: 12 * 3 }]);
    expect(m.instanceMatrix.version).toBe(v0 + 1);
    // Next frame: the range replaces the last one (never piles up), capped at capacity.
    uploadPrefix(m.instanceMatrix, 500);
    expect(m.instanceMatrix.updateRanges).toEqual([{ start: 0, count: 160 * 16 }]);
    // Nobody drawn: nothing to send.
    const v1 = m.instanceMatrix.version;
    uploadPrefix(m.instanceMatrix, 0);
    expect(m.instanceMatrix.version).toBe(v1);
    uploadPrefix(null, 3);
  });
});
