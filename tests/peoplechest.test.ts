import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PeopleRendererHD } from '../src/render/peopleHD';
import { bodySpec, buildBody, makeBodyType } from '../src/render/peopleMesh';

// The chest as people actually see it: a posed, skinned idle body (Ultra people, render-only).
// A male chest is a flat plane from the lower pecs up to the collarbones; a mound that falls away
// above it reads as breasts.
describe('posed chests', () => {
  it('men: a flat chest plane; women: a modest bust', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = new PeopleRendererHD(undefined, 8) as any;
    const res: Record<number, { peak: number; peakY: number; upper: number; belly: number }> = {};
    for (const [face, sex] of [[14, 0], [13, 1]] as const) {
      r.dt = 1 / 60;
      for (let i = 0; i < 3; i++) {
        for (const c of r.crowds.flat()) c.begin();
        r.add({ x: 0, y: 0, z: 0, heading: 0, phase: 0, speed: 0, pose: 'walk', shirt: 0xffffff, pants: 0x3a5a8c, skin: 0xe0ac69, hat: null, gun: false, gunSize: 1, deadTime: 0, face });
      }
      const tr = r.traits.get(face);
      expect(tr.sex).toBe(sex);
      // the chest's own shape: an average build (body fat is measured per person, see anthropometry.test)
      tr.build = 1;
      tr.belly = 1;
      const g = buildBody(bodySpec(makeBodyType(sex)), 1);
      const pos = g.getAttribute('position'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
      const part = g.getAttribute('aPart');
      const v = new THREE.Vector3(), acc = new THREE.Vector3(), t = new THREE.Vector3();
      const P: number[][] = [];
      for (let i = 0; i < pos.count; i++) {
        acc.set(0, 0, 0);
        v.set(pos.getX(i), pos.getY(i), pos.getZ(i));
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k);
          if (w) acc.add(t.copy(v).applyMatrix4(r.skin(si.getComponent(i, k), tr)).multiplyScalar(w));
        }
        P.push([acc.x, acc.y, acc.z, Math.round(part.getX(i))]);
      }
      const top = Math.max(...P.map((p) => p[1]));
      // furthest-forward point of the front, a few cm either side of the midline, at a height
      const front = (yy: number) => {
        let z = -1;
        // the torso only (hands in front of the chest in some idles are not the chest)
        for (const p of P) if ((p[3] === 2 || p[3] === 3) && Math.abs(p[0]) < 0.06 && Math.abs(p[1] - yy * top) < 0.012) z = Math.max(z, p[2]);
        return z;
      };
      let peak = -1, peakY = 0;
      for (let yy = 0.68; yy <= 0.78; yy += 0.005) if (front(yy) > peak) { peak = front(yy); peakY = yy; }
      res[sex] = { peak, peakY, upper: front(peakY + 0.035), belly: front(0.6) };
    }
    const m = res[0], f = res[1];
    // men: 6 cm above the fullest point the chest is still nearly as full
    expect(m.peak - m.upper).toBeLessThan(0.022);
    // and it stands only a little proud of the belly
    expect(m.peak - m.belly).toBeLessThan(0.035);
    // women: a bust, but a modest one
    expect(f.peak - f.belly).toBeGreaterThan(0.008);
    expect(f.peak - f.belly).toBeLessThan(0.04);
  }, 300000);
});
