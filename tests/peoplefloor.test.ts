import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PeopleRendererHD } from '../src/render/peopleHD';
import { B } from '../src/render/peopleMesh';
import type { PersonDraw } from '../src/render/people';

/**
 * Ultra people: the feet stand on the floor the sim stands the body on. The city's surface (terrain)
 * can be well above it (a building's floor on a hillside) or below it (a bridge, a deck, a roof edge):
 * the legs must stay straight under a standing person, not kneel into the hill or dangle.
 */
describe('feet on the sim floor', () => {
  const run = (ground: (x: number, z: number, y: number) => number, y: (z: number) => number, speed: number) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = new PeopleRendererHD(undefined, 8) as any;
    r.ground = ground;
    const dt = 1 / 60;
    let z = 0;
    const v = new THREE.Vector3(), h = new THREE.Vector3(), a = new THREE.Vector3();
    let minStraight = Infinity, maxFoot = 0;
    for (let i = 0; i < 240; i++) {
      r.dt = dt;
      r.time += dt;
      for (const c of r.crowds.flat()) c.begin();
      z += speed * dt;
      const p: PersonDraw = { x: 0, y: y(z), z, heading: 0, phase: 0, speed, pose: 'walk', shirt: 0xffffff, pants: 0x3a5a8c, skin: 0xe0ac69, hat: null, gun: false, gunSize: 1, deadTime: 0, face: 162 };
      r.add(p);
      if (i < 60) continue;
      const W = r.W as THREE.Matrix4[];
      for (const [hb, kb, ab] of [[B.hipL, B.kneeL, B.ankL], [B.hipR, B.kneeR, B.ankR]]) {
        h.setFromMatrixPosition(W[hb]);
        v.setFromMatrixPosition(W[kb]);
        a.setFromMatrixPosition(W[ab]);
        // hip-to-ankle over thigh + shin: 1 = a straight leg
        minStraight = Math.min(minStraight, h.distanceTo(a) / (h.distanceTo(v) + v.distanceTo(a)));
        maxFoot = Math.max(maxFoot, Math.abs(a.y - p.y));
      }
    }
    return { minStraight, maxFoot };
  };

  it('indoors over a hill (terrain 0.9 m above the floor): standing legs stay straight', () => {
    const o = run(() => 0.9, () => 0, 0);
    expect(o.minStraight).toBeGreaterThan(0.97);
    expect(o.maxFoot).toBeLessThan(0.15);
  });
  it('indoors on a gentle hill under the floor line, walking: no kneeling', () => {
    const o = run((_x, z) => 0.5 + 0.3 * z, () => 0, 1.3);
    expect(o.minStraight).toBeGreaterThan(0.85);
    expect(o.maxFoot).toBeLessThan(0.3);
  });
  it('on a bridge or a deck (the surface far below): the feet stay on the deck', () => {
    const o = run(() => -3, () => 0, 0);
    expect(o.minStraight).toBeGreaterThan(0.97);
    expect(o.maxFoot).toBeLessThan(0.15);
  });
  it('outdoors on a slope the feet still follow the ground', () => {
    const slope = (z: number) => 0.15 * z;
    const o = run((_x, z) => slope(z), slope, 1.3);
    expect(o.minStraight).toBeGreaterThan(0.85);
    expect(o.maxFoot).toBeLessThan(0.3);
  });
});
