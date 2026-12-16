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
function farCar(kind: 'hatch' | 'sedan' | 'bike' | 'scooter', color: number, level = 2, parked = true) {
  const spec = SPECS[kind];
  const m = buildVehicle(spec, color, true);
  const st = L.newLodState();
  L.lodFrame();
  expect(L.applyLod(spec, m, st, level, false, parked)).toBe(true);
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

  it('one paint batch per kind: colours, finishes and wear go per instance (PAINT_LOOK)', () => {
    B.clearInstancedPrograms();
    const colors = SPECS.sedan.colors;
    const cars = Array.from({ length: 24 }, (_, i) => farCar('sedan', colors[i % colors.length]));
    const same = Array.from({ length: 3 }, () => farCar('sedan', colors[0]));
    for (const p of L.lodInstancedProbes([])) B.noteInstancedProgram(p.userData.instSig as string);
    const paints = new Set(cars.map((c) => c.m.paint[0].material as THREE.MeshPhysicalMaterial));
    // (more than one look among them, or the test proves nothing)
    expect(paints.size).toBeGreaterThan(3);
    expect(new Set([...paints].map((m) => m.metalness)).size).toBeGreaterThan(1);
    const cb = new B.CarBatcher();
    const mats = cars.map((_, i) => new THREE.Matrix4().makeTranslation(i * 9, 0, 0));
    cb.begin();
    cars.forEach((car, i) => cb.addCar(car.meshes, mats[i].elements));
    cb.commit();
    const many = cb.size;
    // As many draws as three cars of one colour (other per-car looks, trim and rims, may add a few).
    const one = new B.CarBatcher();
    one.begin();
    same.forEach((car, i) => one.addCar(car.meshes, mats[i].elements));
    one.commit();
    const paintBatches = (cb.group.children as THREE.InstancedMesh[]).filter((im) => im.visible && im.geometry.attributes.iPaintA);
    const paintSlots = cars[0].meshes.filter((m) => m.visible && B.hasPaintLook(m.material as THREE.Material)).length;
    expect(paintSlots).toBeGreaterThan(0);
    expect(paintBatches.length).toBe(paintSlots);
    expect(many).toBeLessThanOrEqual(one.size + 4);
    // Each instance carries its own car's look, in the order the cars went in.
    for (const im of paintBatches) {
      expect(im.count).toBe(cars.length);
      const a = im.geometry.attributes.iPaintA as THREE.InterleavedBufferAttribute;
      const d = im.geometry.attributes.iPaintD as THREE.InterleavedBufferAttribute;
      const c = im.geometry.attributes.iPaintC as THREE.InterleavedBufferAttribute;
      cars.forEach((car, i) => {
        const pm = car.m.paint[0].material as THREE.MeshPhysicalMaterial;
        const look = pm.userData.paintLook as number[];
        expect([a.getX(i), a.getY(i), a.getZ(i)]).toEqual([pm.color.r, pm.color.g, pm.color.b].map(Math.fround));
        expect(a.getW(i)).toBe(Math.fround(look[0]));
        expect([d.getX(i), d.getY(i), d.getZ(i), d.getW(i)]).toEqual([pm.metalness, pm.roughness, pm.clearcoat, pm.clearcoatRoughness].map(Math.fround));
        expect(c.getW(i)).toBe(look[8] + 2 * look[9]);
        const got = new THREE.Matrix4();
        im.getMatrixAt(i, got);
        expect(got.elements[12]).toBe(i * 9);
      });
    }
    // Nothing changed: nothing re-sent.
    const v = paintBatches.map((im) => (im.geometry.attributes.iPaintA as THREE.InterleavedBufferAttribute).data.version);
    cb.begin();
    cars.forEach((car, i) => cb.addCar(car.meshes, mats[i].elements));
    cb.commit();
    expect(paintBatches.map((im) => (im.geometry.attributes.iPaintA as THREE.InterleavedBufferAttribute).data.version)).toEqual(v);
  });

  it('paint batches are per kind, and a dented paint (its own dent uniforms) keeps a batch of its own', async () => {
    const { dentPaint } = await import('../src/render/vehicleHD');
    B.clearInstancedPrograms();
    const s1 = farCar('sedan', SPECS.sedan.colors[0]);
    const s2 = farCar('sedan', SPECS.sedan.colors[1]);
    const h = farCar('hatch', SPECS.hatch.colors[0]);
    const d = farCar('sedan', SPECS.sedan.colors[2]);
    const base = d.m.paint[0].material as THREE.MeshPhysicalMaterial;
    const dented = dentPaint(base);
    expect(dented.userData.paintLook).toEqual(base.userData.paintLook);
    expect(dented.userData.batchFamily).toBeUndefined();
    for (const pm of d.meshes) if (pm.material === base) pm.material = dented;
    for (const p of L.lodInstancedProbes([dented])) B.noteInstancedProgram(p.userData.instSig as string);
    const cb = new B.CarBatcher();
    cb.begin();
    [s1, s2, h, d].forEach((car, i) => cb.addCar(car.meshes, new THREE.Matrix4().makeTranslation(i * 9, 0, 0).elements));
    cb.commit();
    const paint = (cb.group.children as THREE.InstancedMesh[]).filter((im) => im.visible && im.geometry.attributes.iPaintA);
    // sedan (both colours), hatch, the dented sedan
    expect(paint.map((im) => im.count).sort()).toEqual([1, 1, 2]);
  });

  it('drops an idle batch that shares its template buffers without touching them', () => {
    B.clearInstancedPrograms();
    const car = farCar('sedan', SPECS.sedan.colors[0]);
    for (const p of L.lodInstancedProbes([])) B.noteInstancedProgram(p.userData.instSig as string);
    const cb = new B.CarBatcher();
    cb.begin();
    cb.addCar(car.meshes, new THREE.Matrix4().elements);
    cb.commit();
    const shared = (cb.group.children as THREE.InstancedMesh[]).filter((im) => im.geometry.attributes.iPaintA || im.geometry.attributes.gcar);
    expect(shared.length).toBeGreaterThan(0);
    const bases = car.meshes.filter((m) => m.visible && (m.userData.lodBase as THREE.BufferGeometry).attributes.position).map((m) => m.userData.lodBase as THREE.BufferGeometry);
    const before = bases.map((g) => Object.keys(g.attributes).length);
    let disposedBase = 0;
    for (const g of bases) g.addEventListener('dispose', () => disposedBase++);
    for (let f = 0; f < 1805; f++) {
      cb.begin();
      cb.commit();
    }
    expect(cb.group.children.length).toBe(0);
    for (const im of shared) expect(Object.keys(im.geometry.attributes).every((n) => n === 'gcar' || n.startsWith('iPaint'))).toBe(true);
    expect(bases.map((g) => Object.keys(g.attributes).length)).toEqual(before);
    expect(disposedBase).toBe(0);
  });

  it('motorbikes: their clear-coated paint in every colour shares a batch too', () => {
    B.clearInstancedPrograms();
    const bikes = SPECS.bike.colors.map((c) => farCar('bike', c));
    for (const p of L.lodInstancedProbes([])) B.noteInstancedProgram(p.userData.instSig as string);
    const paints = new Set(bikes.map((b) => b.m.paint[0].material as THREE.Material));
    expect(paints.size).toBe(SPECS.bike.colors.length);
    for (const m of paints) expect(B.hasPaintLook(m)).toBe(true);
    const cb = new B.CarBatcher();
    cb.begin();
    bikes.forEach((b, i) => cb.addCar(b.meshes, new THREE.Matrix4().makeTranslation(i * 9, 0, 0).elements));
    cb.commit();
    const paint = (cb.group.children as THREE.InstancedMesh[]).filter((im) => im.visible && im.geometry.attributes.iPaintA);
    expect(paint.length).toBeGreaterThan(0);
    for (const im of paint) expect(im.count).toBe(bikes.length);
    // Every bike shows the same parts: as many draws as one bike.
    const one = new B.CarBatcher();
    one.begin();
    one.addCar(bikes[0].meshes, new THREE.Matrix4().elements);
    one.commit();
    expect(cb.size).toBe(one.size);
  });

  it('main pass and shadows batch apart: one main draw per part whatever its car casts', async () => {
    const { SHADOW_ONLY_LAYER, SHADOW_ONLY_NEAR_LAYER } = await import('../src/render/portalCull');
    B.clearInstancedPrograms();
    const c = SPECS.sedan.colors[0];
    // a moving car at the middle level (casts into both cascades), a parked one (near cascade only), a far one (none)
    const cars = [farCar('sedan', c, 1, false), farCar('sedan', c, 1, true), farCar('sedan', c, 2, false)];
    for (const p of L.lodInstancedProbes([])) B.noteInstancedProgram(p.userData.instSig as string);
    const cb = new B.CarBatcher();
    cb.begin();
    cars.forEach((car, i) => cb.addCar(car.meshes, new THREE.Matrix4().makeTranslation(i * 9, 0, 0).elements));
    cb.commit();
    const shown = (car: (typeof cars)[number]) => car.meshes.filter((m) => m.visible);
    const live = (cb.group.children as THREE.InstancedMesh[]).filter((im) => im.visible);
    const main = live.filter((im) => !im.castShadow);
    const shadow = live.filter((im) => im.castShadow);
    // Main pass: every shown part once per car, on the view's layer, no part split by how it casts.
    for (const im of main) expect(im.layers.mask).toBe(1);
    expect(main.reduce((a, im) => a + im.count, 0)).toBe(cars.reduce((a, car) => a + shown(car).length, 0));
    const parts = new Set(cars.flatMap((car) => shown(car).map((m) => m.userData.lodBase as THREE.BufferGeometry)));
    expect(main.length).toBeLessThanOrEqual(parts.size);
    expect(cb.size).toBe(main.length);
    // Shadows: exactly the casting parts, into the cascades their layer casts into; never in the main pass.
    const castMid = shown(cars[0]).filter((m) => m.castShadow).length;
    const castParked = shown(cars[1]).filter((m) => m.castShadow).length;
    expect(castMid).toBeGreaterThan(0);
    expect(shown(cars[2]).filter((m) => m.castShadow).length).toBe(0);
    const on = (layer: number) => shadow.filter((im) => im.layers.mask === 1 << layer).reduce((a, im) => a + im.count, 0);
    expect(on(SHADOW_ONLY_LAYER)).toBe(castMid);
    expect(on(SHADOW_ONLY_NEAR_LAYER)).toBe(castParked);
    expect(on(SHADOW_ONLY_LAYER) + on(SHADOW_ONLY_NEAR_LAYER)).toBe(shadow.reduce((a, im) => a + im.count, 0));
    expect(cb.shadowSize).toBe(shadow.length);
    for (const im of shadow) expect(im.receiveShadow).toBe(false);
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
