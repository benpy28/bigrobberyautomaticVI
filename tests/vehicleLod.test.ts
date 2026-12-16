import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SPECS, type VehicleKind } from '../src/vehicle/specs';

// The detailed models paint a few canvas textures (plates, seats): a do-nothing 2D canvas is enough
// in Node (only geometry and mesh structure are checked here).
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
beforeAll(async () => {
  stubCanvas();
  buildVehicle = (await import('../src/render/vehicleModel')).buildVehicle;
  L = await import('../src/render/vehicleLod');
});

// Ultra far-detail copies: one merged template per vehicle kind, whatever per-car extras (roof bars,
// spoiler, cabin clutter) each car happens to get. A template per combination was merged on the
// main thread the first time each combination drove into view (a hitch on a busy street).
describe('vehicle LOD templates', () => {
  it('every car of a kind shares one template and goes far without a rebuild', () => {
    const kinds: VehicleKind[] = ['sedan', 'compact', 'hatch', 'wagon', 'minivan', 'taxi'];
    const { applyLod, lodFrame, lodTemplates, newLodState } = L;
    const before = lodTemplates();
    for (const k of kinds) {
      const spec = SPECS[k];
      for (let i = 0; i < 40; i++) {
        const m = buildVehicle(spec, spec.colors[i % spec.colors.length], true);
        const st = newLodState();
        lodFrame(); // one merge per frame at most: each car here is a new frame
        expect(applyLod(spec, m, st, 2, false)).toBe(true);
        expect(st.failed).toBe(false);
        // Back to full detail shows everything again.
        applyLod(spec, m, st, 0, false);
        let hidden = 0;
        m.body.traverse((o) => {
          if (o.userData.perCar && !o.visible) hidden++;
        });
        expect(hidden).toBe(0);
      }
    }
    expect(lodTemplates() - before).toBe(kinds.length);
  }, 60000);
});

describe('template memory', () => {
  it('frees the merged arrays on upload, through one shared callback (no closure keeping the build alive)', () => {
    const spec = SPECS.sedan;
    L.prepareTemplate(spec, buildVehicle(spec, spec.colors[0], true));
    const meshes = L.lodTemplateMeshes();
    expect(meshes.length).toBeGreaterThan(0);
    const callbacks = new Set<unknown>();
    for (const m of meshes) {
      for (const a of Object.values(m.geometry.attributes)) callbacks.add((a as { onUploadCallback: unknown }).onUploadCallback);
    }
    // A closure made inside the template build kept its whole scope (every per-part clone) alive.
    expect(callbacks.size).toBe(1);
    const a = meshes[0].geometry.attributes.position as unknown as { array: Float32Array; onUploadCallback: () => void };
    expect(a.array.length).toBeGreaterThan(0);
    a.onUploadCallback.call(a);
    expect(a.array.length).toBe(0);
  });
});

describe('new car models per frame', () => {
  it('near cars and the player car at once, far ones within the budget, out-of-range ones later', () => {
    const { admitBuild, BUILD_BUDGET_MS, BUILD_NOW_DIST } = L;
    expect(admitBuild(50, 10, 700, false)).toBe(true);
    expect(admitBuild(50, BUILD_NOW_DIST + 1, 700, false)).toBe(false);
    expect(admitBuild(50, 900, 700, true)).toBe(true);
    expect(admitBuild(0, 300, 700, false)).toBe(true);
    expect(admitBuild(BUILD_BUDGET_MS + 0.1, 300, 700, false)).toBe(false);
    expect(admitBuild(0, 701, 700, false)).toBe(false);
    // near but out of view: only within the budget
    expect(admitBuild(0, 10, 700, false, false)).toBe(true);
    expect(admitBuild(BUILD_BUDGET_MS + 0.1, 10, 700, false, false)).toBe(false);
    expect(admitBuild(BUILD_BUDGET_MS + 0.1, 10, 700, false, true)).toBe(true);
  });

  it('with a stand-in to show, even a near car in view waits for the budget; one a frame always', () => {
    const { admitBuild, BUILD_BUDGET_MS } = L;
    // near, in view, a stand-in available: budget spent and something built already -> waits
    expect(admitBuild(BUILD_BUDGET_MS + 0.1, 10, 700, false, true, 1, true)).toBe(false);
    // the first of the frame is built whatever it costs (the queue always moves)
    expect(admitBuild(BUILD_BUDGET_MS + 50, 10, 700, false, true, 0, true)).toBe(true);
    expect(admitBuild(BUILD_BUDGET_MS + 50, 300, 700, false, false, 0, true)).toBe(true);
    // within the budget: yes; beyond the draw distance: never (the player's car: always)
    expect(admitBuild(1, 10, 700, false, true, 3, true)).toBe(true);
    expect(admitBuild(0, 701, 700, false, false, 0, true)).toBe(false);
    expect(admitBuild(BUILD_BUDGET_MS + 50, 5, 700, true, true, 9, true)).toBe(true);
  });

  it('the queue: cars in view first, nearest first', () => {
    const q = [
      { id: 1, seen: false, d: 5 },
      { id: 2, seen: true, d: 80 },
      { id: 3, seen: true, d: 12 },
      { id: 4, seen: false, d: 2 },
    ];
    expect(q.sort(L.buildOrder).map((e) => e.id)).toEqual([3, 2, 4, 1]);
  });

  it('a stand-in is the kind\'s merged copy in the car\'s own colour, on the same programs', () => {
    const spec = SPECS.hatch;
    const m = buildVehicle(spec, spec.colors[0], true);
    L.lodFrame();
    expect(L.prepareTemplate(spec, m)).not.toBeNull();
    expect(L.hasStandIn('hatch')).toBe(true);
    expect(L.hasStandIn('no-such-kind')).toBe(false);
    const before = L.standInPaints();
    const other = spec.colors.find((c) => c !== spec.colors[0]) ?? 0x123456;
    const a = L.buildStandIn('hatch', other)!;
    const b = L.buildStandIn('hatch', other)!;
    expect(a.children.length).toBeGreaterThan(3);
    const paintOf = (g: THREE.Group) => g.children.map((c) => (c as THREE.Mesh).material as THREE.MeshPhysicalMaterial).filter((mt) => mt.userData.standIn);
    const pa = paintOf(a);
    expect(pa.length).toBeGreaterThan(0);
    for (const mt of pa) {
      expect(mt.color.getHex()).toBe(other);
      // the same shader hooks as the car paint: three reuses its program (no compile in play)
      expect(mt.customProgramCacheKey()).toBe((m.paint[0].material as THREE.Material).customProgramCacheKey());
    }
    // two stand-ins in one colour share one copy; it goes with the last of them
    expect(paintOf(b)[0]).toBe(pa[0]);
    expect(L.standInPaints()).toBe(before + 1);
    L.releaseStandIn(a);
    expect(L.standInPaints()).toBe(before + 1);
    L.releaseStandIn(b);
    expect(L.standInPaints()).toBe(before);
    // geometry is the template's (shared, nothing built per stand-in)
    const c = L.buildStandIn('hatch', spec.colors[0])!;
    const proxy = L.lodTemplateMeshes('hatch');
    for (const ch of c.children.slice(0, proxy.length)) expect(proxy.some((p) => p.geometry === (ch as THREE.Mesh).geometry)).toBe(true);
    L.releaseStandIn(c);
  });
});

describe('level by distance', () => {
  it('a moving car merges at LOD_MID, an untouched parked one from LOD_MID_PARKED, both with hysteresis', () => {
    const { lodLevel, LOD_MID, LOD_MID_PARKED, LOD_FAR } = L;
    expect(LOD_MID_PARKED).toBeLessThanOrEqual(LOD_MID);
    expect(lodLevel(0, LOD_MID - 1)).toBe(0);
    expect(lodLevel(0, LOD_MID + 1)).toBe(1);
    expect(lodLevel(1, LOD_MID - 2)).toBe(1); // stays merged just inside the line
    expect(lodLevel(0, LOD_MID_PARKED - 1, true)).toBe(0);
    expect(lodLevel(0, LOD_MID_PARKED + 1, true)).toBe(1);
    expect(lodLevel(1, LOD_MID_PARKED - 1, true)).toBe(1);
    expect(lodLevel(1, LOD_MID_PARKED - 5, true)).toBe(0);
    expect(lodLevel(1, LOD_FAR + 1, true)).toBe(2);
  });

  it('plain parts keep their own sheen per vertex, all on one shared material (one draw a template)', () => {
    const { LOD_MATERIALS } = L;
    const spec = SPECS.sedan;
    const m = buildVehicle(spec, spec.colors[0], true);
    const st = L.newLodState();
    L.lodFrame();
    L.applyLod(spec, m, st, 1, false, false);
    const plain = st.proxyMeshes.filter((p) => p.material === LOD_MATERIALS[0]);
    // one slot for the big plain parts, one for the small ones (left out far away)
    expect(plain.length).toBeLessThanOrEqual(2);
    expect(plain.length).toBeGreaterThan(0);
    const rough = new Set<number>();
    const metal = new Set<number>();
    for (const p of plain) {
      const a = p.geometry.attributes.carPbr;
      expect(a.count).toBe(p.geometry.attributes.position.count);
      for (let i = 0; i < a.count; i += 7) {
        rough.add(a.array[i * 4]);
        metal.add(a.array[i * 4 + 1]);
      }
    }
    // rubber, trim and chrome keep different roughness and metalness
    expect(rough.size).toBeGreaterThan(2);
    expect(metal.size).toBeGreaterThan(1);
    // far fewer slots than materials the live model draws with
    const mats = new Set<unknown>();
    m.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) mats.add((o as THREE.Mesh).material);
    });
    expect(st.proxyMeshes.length).toBeLessThan(18);
    expect(mats.size).toBeGreaterThan(st.proxyMeshes.length);
  });

  it('far away the same slots draw only their big parts (a prefix of the same buffers, no extra draws)', () => {
    const spec = SPECS.sedan;
    const m = buildVehicle(spec, spec.colors[0], true);
    const st = L.newLodState();
    L.lodFrame();
    L.applyLod(spec, m, st, 1, false, false);
    const near = st.proxyMeshes.map((p) => ({ geo: p.geometry, n: p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position.count }));
    L.applyLod(spec, m, st, 2, false, false);
    let shorter = 0;
    st.proxyMeshes.forEach((p, i) => {
      if (!p.visible) return;
      const r = p.geometry.drawRange;
      expect(p.geometry.attributes.position).toBe(near[i].geo.attributes.position);
      if (r.count < near[i].n) shorter++;
    });
    expect(shorter).toBeGreaterThan(0);
    // back near: the whole slot again
    L.applyLod(spec, m, st, 1, false, false);
    st.proxyMeshes.forEach((p, i) => expect(p.geometry).toBe(near[i].geo));
  });

  it('the merged copy of a parked car casts into the near shadow cascade only', () => {
    const spec = SPECS.sedan;
    const m = buildVehicle(spec, spec.colors[0], true);
    const st = L.newLodState();
    L.lodFrame();
    L.applyLod(spec, m, st, 1, false, true);
    expect(st.proxyMeshes.every((p) => p.layers.mask === 1 << 2)).toBe(true);
    L.applyLod(spec, m, st, 1, false, false);
    expect(st.proxyMeshes.every((p) => p.layers.mask === 1)).toBe(true);
  });
});

describe('glass on the merged copy', () => {
  it("each car's panes keep its own dirt and tint (not the template car's)", () => {
    const spec = SPECS.van;
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const m = buildVehicle(spec, spec.colors[i % spec.colors.length], true);
      let live: number[] | null = null;
      m.root.traverse((o) => {
        const a = (o as import('three').Mesh).geometry?.attributes?.gcar;
        if (a && !live) live = [a.array[0], a.array[1]];
      });
      expect(live).not.toBeNull();
      const st = L.newLodState();
      L.lodFrame();
      L.applyLod(spec, m, st, 1, false);
      const panes = st.proxyMeshes.filter((p) => p.geometry.attributes.gcar);
      expect(panes.length).toBeGreaterThan(0);
      for (const p of panes) {
        const a = p.geometry.attributes.gcar;
        expect([a.array[0], a.array[1]]).toEqual(live);
        expect(a.count).toBe(p.geometry.attributes.position.count);
      }
      seen.add(String(live));
    }
    expect(seen.size).toBeGreaterThan(1); // the cars really differ
  });
});

describe('lamps of a parked car', () => {
  it('are merged into one mesh per dark look on an untouched parked car, live again when it is used', () => {
    const spec = SPECS.sedan;
    const m = buildVehicle(spec, spec.colors[0], true);
    const st = L.newLodState();
    L.lodFrame();
    const drawn = () => {
      let n = 0;
      m.root.traverseVisible((o) => {
        if ((o as import('three').Mesh).isMesh) n++;
      });
      return n;
    };
    const liveLamps = () => {
      let n = 0;
      m.root.traverseVisible((o) => {
        if (m.brake.includes(o as import('three').Mesh)) n++;
      });
      return n;
    };
    L.applyLod(spec, m, st, 1, false, false);
    const moving = drawn();
    expect(liveLamps()).toBe(m.brake.length);
    expect(st.lampMeshes.every((l) => !l.visible)).toBe(true);
    L.applyLod(spec, m, st, 1, false, true);
    expect(liveLamps()).toBe(0);
    expect(st.lampMeshes.length).toBeGreaterThan(0);
    expect(st.lampMeshes.every((l) => l.visible)).toBe(true);
    expect(drawn()).toBeLessThan(moving);
    // Someone gets in: back to the live lamps.
    L.applyLod(spec, m, st, 1, false, false);
    expect(liveLamps()).toBe(m.brake.length);
    expect(drawn()).toBe(moving);
  });
});

describe('wheels on the merged far copy', () => {
  it('rims and tyres have a coarse stand-in of the same size with a fraction of the triangles', async () => {
    const THREE = await import('three');
    const { farGeometry } = await import('../src/render/vehicleHD');
    const tris = (g: import('three').BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
    for (const kind of ['sedan', 'hatch', 'sports'] as VehicleKind[]) {
      const spec = SPECS[kind];
      const m = buildVehicle(spec, spec.colors[0], true);
      let full = 0;
      let coarse = 0;
      let n = 0;
      m.root.traverse((o) => {
        const g = (o as import('three').Mesh).geometry;
        const f = g && farGeometry(g);
        if (!f) return;
        n++;
        full += tris(g);
        coarse += tris(f);
        g.computeBoundingBox();
        f.computeBoundingBox();
        const a = g.boundingBox!.getSize(new THREE.Vector3());
        const b = f.boundingBox!.getSize(new THREE.Vector3());
        expect(a.distanceTo(b)).toBeLessThan(0.03); // the same outline (a unit wheel)
      });
      expect(n).toBeGreaterThanOrEqual(8); // four tyres and four rims at least
      expect(coarse).toBeLessThan(full * 0.5);
    }
  });
});

describe('paint looks for the instanced far copies (carBatch.ts)', () => {
  it("a kind's paints share a batch family; each carries its look; the probe is laid out as the batch", async () => {
    const B = await import('../src/render/carBatch');
    const fam = (k: VehicleKind, c: number) => {
      const pm = buildVehicle(SPECS[k], c, true).paint[0].material as import('three').MeshPhysicalMaterial;
      return pm;
    };
    const a = fam('sedan', SPECS.sedan.colors[0]);
    const b = fam('sedan', SPECS.sedan.colors[1]);
    const h = fam('hatch', SPECS.hatch.colors[0]);
    expect(a).not.toBe(b);
    expect(a.userData.batchFamily).toBe(b.userData.batchFamily);
    expect(h.userData.batchFamily).not.toBe(a.userData.batchFamily);
    // Same program: only values differ (a family member compiles nothing new).
    expect(a.customProgramCacheKey()).toBe(b.customProgramCacheKey());
    expect(B.hasPaintLook(a)).toBe(true);
    expect((a.userData.paintLook as number[]).length).toBe(10);
    // The paint probes carry the per-instance look attributes, filled from their material.
    const probes = L.lodInstancedProbes([]).filter((p) => B.hasPaintLook(p.material as import('three').Material));
    expect(probes.length).toBeGreaterThan(0);
    for (const p of probes) {
      for (const n of B.PAINT_LOOK) expect(p.geometry.attributes[n]).toBeTruthy();
      const pa = p.geometry.attributes.iPaintA as import('three').InterleavedBufferAttribute;
      const mt = p.material as import('three').MeshPhysicalMaterial;
      expect(pa.getX(0)).toBe(Math.fround(mt.color.r));
      expect(pa.data).toBeInstanceOf((await import('three')).InstancedInterleavedBuffer);
    }
  });
});

describe('per-instance look in the shaders', () => {
  it('every vehicle shader that reads the instanced look declares it (a stray chunk would fail to compile)', async () => {
    const THREE = await import('three');
    const kinds: VehicleKind[] = ['sedan', 'hatch', 'bus', 'van', 'bike', 'scooter', 'buggy'];
    const mats = new Set<import('three').Material>();
    for (const k of kinds) {
      const m = buildVehicle(SPECS[k], SPECS[k].colors[0], true);
      m.root.traverse((o) => {
        const mt = (o as import('three').Mesh).material;
        if (mt && !Array.isArray(mt)) mats.add(mt as import('three').Material);
      });
    }
    let looked = 0;
    for (const mt of mats) {
      const lib = mt.type === 'MeshBasicMaterial' ? THREE.ShaderLib.basic : mt.type === 'MeshPhysicalMaterial' ? THREE.ShaderLib.physical : mt.type === 'MeshStandardMaterial' ? THREE.ShaderLib.standard : null;
      if (!lib) continue;
      const sh = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: {} as Record<string, unknown> };
      mt.onBeforeCompile(sh as never, null as never);
      const f = sh.fragmentShader;
      const v = sh.vertexShader;
      if (f.includes('pInst')) expect(f).toContain('bool pInst');
      if (f.includes('vPkD')) expect(f).toContain('varying vec4 vPkD');
      if (v.includes('iPaintA')) expect(v).toContain('attribute vec4 iPaintA');
      // A material that takes its look per instance must read it; one that reads it must take it.
      const B = await import('../src/render/carBatch');
      expect(f.includes('vPkD')).toBe(B.hasPaintLook(mt));
      if (B.hasPaintLook(mt)) looked++;
    }
    expect(looked).toBeGreaterThanOrEqual(2); // the car paint and the motorbikes' paint
  });
});
