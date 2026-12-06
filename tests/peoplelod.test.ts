import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { bodyLod, CULL_ALWAYS, PEOPLE_LOD, PeopleRendererHD, personInView } from '../src/render/peopleHD';
import { B } from '../src/render/peopleMesh';
import type { PersonDraw } from '../src/render/people';

/** Ultra people: far people are posed at a reduced rate and carried along rigidly in between. */
describe('animation level of detail', () => {
  const person = (face: number, x: number, z: number, speed: number): PersonDraw => ({
    x, y: 0, z, heading: 0, phase: 0, speed, pose: 'walk', shirt: 0xffffff, pants: 0x3a5a8c, skin: 0xe0ac69,
    hat: null, gun: false, gunSize: 1, deadTime: 0, face,
  });

  it('poses near people every frame, far ones every 2nd / 3rd, and moves the cached pose with the body', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = new PeopleRendererHD(undefined, 8) as any;
    const calls = new Map<number, number>();
    const pose0 = r.pose.bind(r);
    r.pose = (p: PersonDraw, ...a: unknown[]) => {
      calls.set(p.face!, (calls.get(p.face!) ?? 0) + 1);
      pose0(p, ...a);
    };
    const dt = 1 / 60;
    const near = person(11, 0, 0, 1.3), mid = person(12, 0, -45, 1.3), far = person(13, 0, -90, 1.3);
    const v = new THREE.Vector3();
    let maxErr = 0;
    for (let i = 0; i < 120; i++) {
      r.dt = dt;
      r.time += dt;
      for (const c of r.crowds.flat()) c.begin();
      for (const p of [near, mid, far]) p.z += p.speed * dt;
      r.add(near);
      r.add(mid);
      const before = calls.get(13) ?? 0;
      r.add(far);
      // on a skipped frame the pelvis is where the body is now (carried along, not left behind)
      if (i > 10 && calls.get(13) === before) {
        const W = r.W as THREE.Matrix4[];
        v.setFromMatrixPosition(W[B.pelvis]);
        maxErr = Math.max(maxErr, Math.abs(v.z - far.z));
      }
    }
    expect(calls.get(11)).toBe(120);
    expect(calls.get(12)! / 120).toBeCloseTo(1 / 2, 1);
    expect(calls.get(13)! / 120).toBeCloseTo(1 / 3, 1);
    // within a walking pelvis's own fore-aft sway of the root
    expect(maxErr).toBeLessThan(0.12);
  });
});

describe('view cull', () => {
  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 1000);
  cam.position.set(0, 1.7, 0);
  cam.lookAt(0, 1.7, 10); // looking down +Z
  cam.updateMatrixWorld();
  const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const s = new THREE.Sphere();
  const d = (x: number, z: number) => Math.hypot(x, z);
  it('draws people in front, skips people well behind or off to the side', () => {
    expect(personInView(fr, s, 0, 0, 40, d(0, 40))).toBe(true);
    expect(personInView(fr, s, 0, 0, -40, d(0, -40))).toBe(false);
    expect(personInView(fr, s, 200, 0, 20, d(200, 20))).toBe(false);
    // close by: always drawn (their shadow can be in view)
    expect(personInView(fr, s, 0, 0, -(CULL_ALWAYS - 1), CULL_ALWAYS - 1)).toBe(true);
    // just off the edge of the view: still drawn (shadow pad)
    const edge = Math.tan(THREE.MathUtils.degToRad(35)) * 40 * (16 / 9);
    expect(personInView(fr, s, edge + 3, 0, 40, d(edge + 3, 40))).toBe(true);
  });
});

describe('body level by distance', () => {
  it('the detailed sculpt only close up (and always for the player), the coarse one past mid', () => {
    expect(bodyLod(PEOPLE_LOD.near - 1, false)).toBe(0);
    expect(bodyLod(PEOPLE_LOD.near + 1, false)).toBe(1);
    expect(bodyLod(PEOPLE_LOD.near + 1, true)).toBe(0);
    expect(bodyLod(PEOPLE_LOD.mid + 1, false)).toBe(2);
    expect(PEOPLE_LOD.near).toBeLessThanOrEqual(8);
  });
});
