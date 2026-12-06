import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { SPECS, type VehicleKind } from '../src/vehicle/specs';

// Ultra motorbikes, boats and the buggy: a kind is sculpted once, and every later colour is the
// first model with its colour materials swapped (no main-thread rebuild when a new colour shows up).
// The recoloured model must look exactly like one built from scratch in that colour.

type Mod = typeof import('../src/render/vehicleSpecialHD');

/** Per material look (type, colour, side, hull colours): total vertices drawn with it. */
function signature(root: THREE.Object3D): Map<string, number> {
  const out = new Map<string, number>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    const mt = m.material as THREE.MeshStandardMaterial;
    const col = mt.color ? mt.color.getHexString() : '-';
    const k = `${mt.type}|${mt.name}|${col}|${mt.side}|${mt.customProgramCacheKey()}`;
    out.set(k, (out.get(k) ?? 0) + m.geometry.attributes.position.count);
  });
  return out;
}

async function fresh(): Promise<Mod> {
  vi.resetModules();
  return import('../src/render/vehicleSpecialHD');
}

const KINDS: VehicleKind[] = ['bike', 'scooter', 'chopper', 'jetski', 'speedboat', 'fishingboat', 'buggy'];

describe('special vehicle recolouring', () => {
  for (const kind of KINDS) {
    it(`${kind}: every colour matches a from-scratch build`, async () => {
      const spec = SPECS[kind];
      const shared = await fresh();
      const base = shared.buildSpecialHD(spec, spec.colors[0]);
      const programs = (root: THREE.Object3D) => {
        const keys = new Set<string>();
        root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) keys.add(`${(m.material as THREE.Material).type}|${(m.material as THREE.Material).customProgramCacheKey()}`);
        });
        return keys;
      };
      const baseProgs = programs(base.root);
      for (const c of spec.colors.slice(1)) {
        const t0 = performance.now();
        const re = shared.buildSpecialHD(spec, c);
        const reMs = performance.now() - t0;
        const f = await fresh();
        const t1 = performance.now();
        const scratch = f.buildSpecialHD(spec, c);
        const scratchMs = performance.now() - t1;
        expect(signature(re.root)).toEqual(signature(scratch.root));
        // No new shader program for a new colour (colours are uniforms): nothing compiles mid-game.
        for (const k of programs(re.root)) expect(baseProgs.has(k), k).toBe(true);
        // Shares the base model's geometry (nothing re-sculpted).
        // Relative to a from-scratch build, so a loaded test machine doesn't make it flaky.
        expect(reMs < 50 || reMs < scratchMs * 0.25, `recolour ${reMs.toFixed(1)} ms vs scratch ${scratchMs.toFixed(1)} ms`).toBe(true);
      }
    }, 60000);
  }
});
