import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WEAPONS } from '../src/player/player';
import { npcWeapon, phoneGeo, weaponModels } from '../src/render/weaponsHD';

// Real-world overall lengths (m) the models should roughly match.
const LENGTH: Record<string, [number, number]> = {
  pistol: [0.17, 0.22], revolver: [0.25, 0.36], smg: [0.45, 0.6], shotgun: [0.95, 1.12], autoshotgun: [0.78, 0.95],
  rifle: [0.82, 0.95], lmg: [1.1, 1.3], sniper: [1.45, 1.7], launcher: [1.3, 1.5], minigun: [0.8, 1.0],
};

describe('Ultra weapon models', () => {
  const models = weaponModels();

  it('models every weapon you can hold', () => {
    for (const w of WEAPONS) if (w.id !== 'fists') expect(models.has(w.id as never)).toBe(true);
  });

  it('builds complete geometry at real scale', () => {
    for (const [id, m] of models) {
      for (const g of [m.body, m.moving?.geo].filter(Boolean) as THREE.BufferGeometry[]) {
        expect(g.attributes.position.count).toBeGreaterThan(30);
        expect(g.attributes.normal.count).toBe(g.attributes.position.count);
        expect(g.attributes.aux.count).toBe(g.attributes.position.count);
        const aux = g.attributes.aux.array as Float32Array;
        for (let i = 0; i < aux.length; i += 4) expect(aux[i]).toBeGreaterThanOrEqual(0.15); // roughness floor
        expect([...(g.attributes.position.array as Float32Array)].every(Number.isFinite)).toBe(true);
      }
      m.body.computeBoundingBox();
      const b = m.body.boundingBox!.clone();
      if (m.moving) {
        m.moving.geo.computeBoundingBox();
        b.union(m.moving.geo.boundingBox!);
      }
      const len = id === 'bat' || id === 'knife' ? b.max.y - b.min.y : b.max.z - b.min.z;
      const r = LENGTH[id];
      if (r) {
        expect(len, id).toBeGreaterThan(r[0]);
        expect(len, id).toBeLessThan(r[1]);
      }
    }
  });

  it('builds a phone', () => {
    const g = phoneGeo();
    g.computeBoundingBox();
    const s = g.boundingBox!.getSize(new THREE.Vector3());
    expect(s.y).toBeGreaterThan(0.14);
    expect(s.y).toBeLessThan(0.16);
  });

  it('arms NPCs by role and uniform', () => {
    expect(npcWeapon('cop', 0x1e3a8a, 1, false)).toBe('pistol');
    expect(npcWeapon('cop', 0x1f2937, 1, false)).toBe('rifle');
    expect(npcWeapon('cop', 0x4b5320, 1, false)).toBe('rifle');
    expect(['pistol', 'revolver']).toContain(npcWeapon('civ', 0xffffff, 5, false));
  });
});
