import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SPECS } from '../src/vehicle/specs';

// See vehicleLod.test.ts: a do-nothing 2D canvas for the models' painted textures.
function stubCanvas(): void {
  const g = globalThis as unknown as { document?: unknown };
  if (g.document) return;
  const noop: ProxyHandler<object> = {
    get: (_t, k) => (k === 'data' ? new Uint8ClampedArray(4) : k === 'width' ? 1 : () => new Proxy({}, noop)),
    set: () => true,
  };
  g.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => new Proxy({}, noop) }) };
}

let buildVehicle: typeof import('../src/render/vehicleModel').buildVehicle;
let L: typeof import('../src/render/vehicleLod');
let B: typeof import('../src/render/carBatch');
beforeAll(async () => {
  stubCanvas();
  buildVehicle = (await import('../src/render/vehicleModel')).buildVehicle;
  L = await import('../src/render/vehicleLod');
  B = await import('../src/render/carBatch');
});

/** A merged far copy of a car of `kind`, as the renderer holds it. */
function farCar(kind: 'hatch' | 'sedan', color: number, level = 2) {
  const spec = SPECS[kind];
  const m = buildVehicle(spec, color, true);
  const st = L.newLodState();
  L.lodFrame();
  expect(L.applyLod(spec, m, st, level, false, true)).toBe(true);
  return { m, st, meshes: [...st.proxyMeshes, ...st.lampMeshes] };
}

describe('instanced far cars (carBatch.ts)', () => {
  it('signatures: same program, same key; anything that changes the program, a different one', () => {
    const { instancedSignature } = B;
    const a = new THREE.MeshStandardMaterial({ color: 0xff0000, roughness: 0.3 });
    const b = new THREE.MeshStandardMaterial({ color: 0x00ff00, roughness: 0.8 });
    expect(instancedSignature(a, false, true)).toBe(instancedSignature(b, false, true));
    expect(instancedSignature(a, false, true)).not.toBe(instancedSignature(a, false, false));
    const t = new THREE.MeshStandardMaterial({ transparent: true });
    expect(instancedSignature(t, false, true)).not.toBe(instancedSignature(a, false, true));
    const v = new THREE.MeshStandardMaterial({ vertexColors: true });
    expect(instancedSignature(v, true, true)).not.toBe(instancedSignature(v, false, true));
    const k = new THREE.MeshStandardMaterial();
    k.customProgramCacheKey = () => 'carpaint';
    expect(instancedSignature(k, false, true)).not.toBe(instancedSignature(a, false, true));
    expect(instancedSignature(new THREE.MeshPhysicalMaterial({ clearcoat: 1 }), false, true)).not.toBe(instancedSignature(new THREE.MeshPhysicalMaterial(), false, true));
  });

  it('only batches materials whose instanced program was precompiled', () => {
    B.clearInstancedPrograms();
    const car = farCar('hatch', SPECS.hatch.colors[0]);
    const cb = new B.CarBatcher();
    expect(cb.canBatch(car.meshes)).toBe(false);
    for (const p of L.lodInstancedProbes([])) B.noteInstancedProgram(p.userData.instSig as string);
    const fresh = new B.CarBatcher();
    expect(fresh.canBatch(car.meshes)).toBe(true);
  });

  it('cars of one kind share draws; each keeps its own matrix and pane dirt', () => {
    B.clearInstancedPrograms();
    const a = farCar('hatch', SPECS.hatch.colors[0]);
    const b = farCar('hatch', SPECS.hatch.colors[0]);
    const c = farCar('hatch', SPECS.hatch.colors[0]);
    for (const p of L.lodInstancedProbes([])) B.noteInstancedProgram(p.userData.instSig as string);
    const cb = new B.CarBatcher();
    const shown = a.meshes.filter((m) => m.visible).length;
    const mats = [new THREE.Matrix4().makeTranslation(10, 0, 0), new THREE.Matrix4().makeTranslation(0, 0, 20), new THREE.Matrix4().makeRotationY(1).setPosition(-5, 0, 3)];
    cb.begin();
    [a, b, c].forEach((car, i) => cb.addCar(car.meshes, mats[i].elements));
    cb.commit();
    // Parts the three cars share (same geometry and material) are one instanced mesh; per-car looks
    // (paint wear, trim, rims) make a few more. Every part of every car is drawn once, with its car's matrix.
    const batches = cb.group.children as THREE.InstancedMesh[];
    expect(cb.meshes).toBe(shown * 3);
    expect(cb.size).toBeLessThan(shown * 2);
    let total = 0;
    let shared = 0;
    for (const im of batches) {
      if (!im.visible) continue;
      total += im.count;
      if (im.count === 3) shared++;
      for (let i = 0; i < im.count; i++) {
        const got = new THREE.Matrix4();
        im.getMatrixAt(i, got);
        expect(mats.some((m) => m.elements.every((e, k) => Math.abs(e - got.elements[k]) < 1e-6))).toBe(true);
      }
      const g = im.geometry.attributes.gcar as THREE.InstancedBufferAttribute | undefined;
      if (g) expect(g.isInstancedBufferAttribute).toBe(true);
    }
    expect(total).toBe(shown * 3);
    expect(shared).toBeGreaterThan(shown / 2);
    // A frame later with nothing moved: nothing to send again.
    cb.begin();
    [a, b, c].forEach((car, i) => cb.addCar(car.meshes, mats[i].elements));
    cb.commit();
    for (const im of batches) if (im.visible) expect(im.instanceMatrix.version).toBeGreaterThan(0);
    const versions = batches.map((im) => im.instanceMatrix.version);
    cb.begin();
    [a, b, c].forEach((car, i) => cb.addCar(car.meshes, mats[i].elements));
    cb.commit();
    expect(batches.map((im) => im.instanceMatrix.version)).toEqual(versions);
    // One car leaves: the batches shrink to two.
    cb.begin();
    [a, b].forEach((car, i) => cb.addCar(car.meshes, mats[i].elements));
    cb.commit();
    let left = 0;
    for (const im of batches) if (im.visible) left += im.count;
    expect(left).toBe(shown * 2);
  });

  it('grows past its first capacity without losing instances', () => {
    B.clearInstancedPrograms();
    const cars = Array.from({ length: 20 }, () => farCar('sedan', SPECS.sedan.colors[0]));
    for (const p of L.lodInstancedProbes([])) B.noteInstancedProgram(p.userData.instSig as string);
    const cb = new B.CarBatcher();
    cb.begin();
    cars.forEach((car, i) => cb.addCar(car.meshes, new THREE.Matrix4().makeTranslation(i * 7, 0, 0).elements));
    cb.commit();
    const shown = cars[0].meshes.filter((m) => m.visible).length;
    let total = 0;
    let most = 0;
    for (const im of cb.group.children as THREE.InstancedMesh[]) {
      if (!im.visible) continue;
      total += im.count;
      most = Math.max(most, im.count);
      const got = new THREE.Matrix4();
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, got);
        expect(got.elements[12] % 7).toBe(0);
      }
    }
    expect(total).toBe(shown * 20);
    expect(most).toBeGreaterThan(8); // past the first capacity (8)
  });

  it('draws with a view of the material: own identity for three.js, settings read through', () => {
    const mt = new THREE.MeshStandardMaterial({ color: 0x123456, roughness: 0.4 });
    const v = B.instancedView(mt);
    expect(B.instancedView(mt)).toBe(v); // one view per material
    expect(Object.getPrototypeOf(v)).toBe(mt);
    expect(v.id).not.toBe(mt.id);
    expect(v.customProgramCacheKey()).toBe(mt.customProgramCacheKey());
    mt.color.setHex(0xff0000);
    mt.roughness = 0.9;
    mt.needsUpdate = true;
    expect((v as THREE.MeshStandardMaterial).color.getHex()).toBe(0xff0000);
    expect((v as THREE.MeshStandardMaterial).roughness).toBe(0.9);
    expect(v.version).toBe(mt.version);
    // Its dispose event is its own (three.js's listeners on the original stay put).
    let orig = 0;
    let view = 0;
    mt.addEventListener('dispose', () => orig++);
    v.addEventListener('dispose', () => view++);
    v.dispose();
    expect([orig, view]).toEqual([0, 1]);
  });
});
