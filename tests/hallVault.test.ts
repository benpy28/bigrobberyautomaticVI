import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { vaultGeometry, VAULT_CUT } from '../src/render/landmarks';

describe('station vault geometry (landmarks.ts)', () => {
  const g = vaultGeometry();
  const p = g.attributes.position;
  const n = g.attributes.normal;

  it('has nothing below the cut (nothing hangs down into the hall)', () => {
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < p.count; i++) {
      minY = Math.min(minY, p.getY(i));
      maxY = Math.max(maxY, p.getY(i));
    }
    expect(minY).toBeGreaterThanOrEqual(VAULT_CUT - 1e-6);
    // the crown is where the 10-sided cylinder's was (turned on its side: its z becomes -y)
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 10).attributes.position;
    let crown = -Infinity;
    for (let i = 0; i < cyl.count; i++) crown = Math.max(crown, -cyl.getZ(i));
    expect(maxY).toBeCloseTo(crown, 5);
  });

  it('every triangle faces the way its normals point (outwards)', () => {
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    let tris = 0;
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i);
      b.fromBufferAttribute(p, i + 1);
      c.fromBufferAttribute(p, i + 2);
      const face = b.clone().sub(a).cross(c.clone().sub(a));
      if (face.length() < 1e-9) continue;
      const nn = new THREE.Vector3().fromBufferAttribute(n, i).add(new THREE.Vector3().fromBufferAttribute(n, i + 1)).add(new THREE.Vector3().fromBufferAttribute(n, i + 2));
      expect(face.dot(nn)).toBeGreaterThan(0);
      tris++;
    }
    expect(tris).toBeGreaterThan(10);
  });

  it('is closed at both ends (end faces at z = +-0.5)', () => {
    let front = 0;
    let back = 0;
    for (let i = 0; i < n.count; i++) {
      if (n.getZ(i) > 0.99) front++;
      if (n.getZ(i) < -0.99) back++;
    }
    expect(front).toBeGreaterThan(0);
    expect(back).toBe(front);
  });
});
