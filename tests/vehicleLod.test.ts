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
  });
});

describe('level by distance', () => {
  it('a moving car merges at LOD_MID, an untouched parked one from LOD_MID_PARKED, both with hysteresis', () => {
    const { lodLevel, LOD_MID, LOD_MID_PARKED, LOD_FAR } = L;
    expect(LOD_MID_PARKED).toBeLessThan(LOD_MID);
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
