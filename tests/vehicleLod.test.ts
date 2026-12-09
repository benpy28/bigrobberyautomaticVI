import { beforeAll, describe, expect, it } from 'vitest';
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

  it('plain parts keep their sheen in steps (rubber dull, trim glossy), all on shared materials', () => {
    const { restMaterial, LOD_MATERIALS } = L;
    const tyre = restMaterial(0.82, 0);
    const trim = restMaterial(0.35, 0.1);
    const chrome = restMaterial(0.2, 0.9);
    expect(tyre.roughness).toBeGreaterThan(0.8);
    expect(trim.roughness).toBeLessThan(0.45);
    expect(chrome.metalness).toBeGreaterThan(0.8);
    for (const m of [tyre, trim, chrome]) expect(LOD_MATERIALS).toContain(m);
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
