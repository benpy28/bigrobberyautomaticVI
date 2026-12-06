import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { easeLift, gridHeight, groundLiftNeeded, nearPlanePoints, type CameraFrame, type GroundGrid } from '../src/core/cameraGround';
import { City } from '../src/world/city';

/** A grid sampled from a height function, laid out like terrainMesh.ts lays out its PlaneGeometry. */
function sampleGrid(minX: number, minZ: number, nx: number, nz: number, cell: number, h: (x: number, z: number) => number): GroundGrid {
  const heights = new Float32Array((nx + 1) * (nz + 1));
  for (let iz = 0; iz <= nz; iz++) for (let ix = 0; ix <= nx; ix++) heights[ix + iz * (nx + 1)] = h(minX + ix * cell, minZ + iz * cell);
  return { minX, minZ, cellX: cell, cellZ: cell, nx, nz, heights };
}

/** Camera looking along yaw (0 = +z) and pitch (negative = down), like the renderer's rig. */
function frame(pos: { x: number; y: number; z: number }, yaw: number, pitch: number, fovDeg = 70, aspect = 16 / 9): CameraFrame {
  const cam = new THREE.PerspectiveCamera(fovDeg, aspect, 0.1, 1000);
  cam.position.set(pos.x, pos.y, pos.z);
  cam.rotation.order = 'YXZ';
  cam.rotation.y = yaw + Math.PI;
  cam.rotation.x = pitch;
  cam.updateMatrixWorld();
  const e = cam.matrixWorld.elements;
  return {
    pos, near: cam.near, fovY: THREE.MathUtils.degToRad(fovDeg), aspect,
    right: { x: e[0], y: e[1], z: e[2] }, up: { x: e[4], y: e[5], z: e[6] }, forward: { x: -e[8], y: -e[9], z: -e[10] },
  };
}

const lifted = (c: CameraFrame, dy: number): CameraFrame => ({ ...c, pos: { ...c.pos, y: c.pos.y + dy } });

describe('drawn ground height (gridHeight)', () => {
  it('matches the triangles THREE.PlaneGeometry actually draws, as terrainMesh.ts builds it', () => {
    const W = 12, D = 8, nx = 3, nz = 2, minX = -20, minZ = 5;
    const geo = new THREE.PlaneGeometry(W, D, nx, nz);
    geo.rotateX(-Math.PI / 2);
    geo.translate(minX + W / 2, 0, minZ + D / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const hf = (x: number, z: number) => Math.sin(x * 0.7) * 2 + Math.cos(z * 1.3) * 1.5 + x * 0.1;
    for (let i = 0; i < pos.count; i++) pos.setY(i, hf(pos.getX(i), pos.getZ(i)));
    const heights = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) heights[i] = pos.getY(i);
    const g: GroundGrid = { minX, minZ, cellX: W / nx, cellZ: D / nz, nx, nz, heights };
    // Every vertex reproduces exactly.
    for (let i = 0; i < pos.count; i++) expect(gridHeight(g, pos.getX(i), pos.getZ(i))).toBeCloseTo(pos.getY(i), 5);
    // Points inside the triangles: a vertical ray onto the real mesh gives the same height.
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    for (let k = 0; k < 60; k++) {
      const x = minX + 0.13 + ((k * 7.31) % (W - 0.26));
      const z = minZ + 0.11 + ((k * 3.17) % (D - 0.22));
      ray.set(new THREE.Vector3(x, 100, z), new THREE.Vector3(0, -1, 0));
      const hit = ray.intersectObject(mesh)[0];
      expect(hit).toBeTruthy();
      expect(gridHeight(g, x, z)).toBeCloseTo(hit.point.y, 4);
    }
    expect(Number.isNaN(gridHeight(g, minX - 1, minZ + 1))).toBe(true);
  });
});

describe('camera near plane above the drawn ground', () => {
  it('in a dip the flat triangles sit above the smooth terrain: a camera 0.4 m over the analytic ground is caught and lifted', () => {
    // A valley along x: the drawn chords bridge it above the curve.
    const h = (_x: number, z: number) => 0.08 * z * z;
    const g = sampleGrid(-40, -40, 20, 20, 4, h);
    const cam = frame({ x: 1, y: h(1, 2) + 0.4, z: 2 }, 0, -0.35);
    expect(gridHeight(g, 1, 2)).toBeGreaterThan(h(1, 2)); // the chord is above the curve here
    const need = groundLiftNeeded(cam, (x, z) => gridHeight(g, x, z));
    expect(need).toBeGreaterThan(0);
    for (const p of nearPlanePoints(lifted(cam, need))) expect(p.y).toBeGreaterThanOrEqual(gridHeight(g, p.x, p.z) + 0.25 - 1e-6);
    // Clear of the ground: nothing to do.
    expect(groundLiftNeeded(lifted(cam, 5), (x, z) => gridHeight(g, x, z))).toBe(0);
    // Points with no ground to check (inside a building) are skipped.
    expect(groundLiftNeeded(cam, () => NaN)).toBe(0);
  });

  it('on the real Palm Crest hillside, a chase cam lagging between two clamped spots dips under the drawn grid and is lifted clear', () => {
    const city = new City(1);
    const cx = -515, cz = 669;
    const g = sampleGrid(cx - 100, cz - 100, 50, 50, 4, (x, z) => city.terrain(x, z));
    const ground = (x: number, z: number) => (city.buildingAt(x, z) >= 0 ? NaN : gridHeight(g, x, z));
    let under = 0;
    let checked = 0;
    for (let i = 0; i < 600; i++) {
      // Last frame's camera and this frame's target, each 0.4 m over the ground (the old clamp),
      // 20 m apart (a teleport, or a car cresting the hill); the lerp puts the camera half way.
      const x0 = cx - 70 + ((i * 37.3) % 140);
      const z0 = cz - 70 + ((i * 53.9) % 140);
      const a = i * 0.61;
      const x1 = x0 + Math.sin(a) * 20;
      const z1 = z0 + Math.cos(a) * 20;
      const x = (x0 + x1) / 2;
      const z = (z0 + z1) / 2;
      if (city.buildingAt(x, z) >= 0) continue;
      const y = (city.groundHeight(x0, z0) + city.groundHeight(x1, z1)) / 2 + 0.4;
      const cam = frame({ x, y, z }, a, -0.1 - (i % 5) * 0.12);
      if (nearPlanePoints(cam).some((p) => p.y < (ground(p.x, p.z) || -Infinity))) under++;
      const need = groundLiftNeeded(cam, ground);
      for (const p of nearPlanePoints(lifted(cam, need))) {
        const gh = ground(p.x, p.z);
        if (gh > -Infinity) expect(p.y).toBeGreaterThan(gh);
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(300);
    expect(under).toBeGreaterThan(0); // the one-point clamp on the target alone really does let it under
  });
});

describe('easing the lift', () => {
  it('rises to the full margin over a few frames but never leaves the near plane under the surface', () => {
    let lift = 0;
    const need = 1.2;
    lift = easeLift(lift, need, 1 / 60);
    expect(lift).toBeGreaterThanOrEqual(need - 0.25); // at once: at least on the surface
    expect(lift).toBeLessThan(need); // the margin eases in
    for (let i = 0; i < 30; i++) lift = easeLift(lift, need, 1 / 60);
    expect(lift).toBeCloseTo(need, 2);
  });

  it('settles back down slowly once clear, and never goes negative', () => {
    let lift = 1;
    lift = easeLift(lift, 0, 1 / 60);
    expect(lift).toBeGreaterThan(0.9);
    for (let i = 0; i < 600; i++) lift = easeLift(lift, 0, 1 / 60);
    expect(lift).toBeGreaterThanOrEqual(0);
    expect(lift).toBeLessThan(0.01);
    expect(easeLift(0, 0, 0)).toBe(0);
  });
});
