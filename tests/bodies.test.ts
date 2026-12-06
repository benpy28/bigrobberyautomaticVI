import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { hurtPed, PED_RADIUS, PedState, stepCorpse } from '../src/ai/peds';
import { circleVsAABB } from '../src/core/math';

const DT = 1 / 60;

function body(x: number, z: number, y: number): PedState {
  return {
    id: 1, role: 'civ', x, z, y, vx: 0, vz: 0, heading: 0, from: 0, to: 0, mode: 'walk', timer: 0, threatX: 0, threatZ: 0,
    health: 1, alive: true, deadTime: 0, shirt: 0, pants: 0, skin: 0, phase: 0, walkSpeed: 1.4, fireCooldown: 0, muzzle: 0,
    wallet: 0, fixed: null, mugged: 0, brave: false, attackCd: 0, armed: false, fightTarget: -1,
  };
}

describe('bodies', () => {
  const city = new City(41);

  it("a body knocked into a building's wall stops at the wall instead of sliding through it", () => {
    const open = (x: number, z: number) => city.buildingAt(x, z) < 0 && city.roofAt(x, z) === -Infinity;
    const b = city.buildings.find((q) => {
      const z = (q.box.minZ + q.box.maxZ) / 2;
      return Math.abs(q.door.x - q.box.minX) > 2 && q.box.maxX - q.box.minX > 8 && q.box.maxZ - q.box.minZ > 8 && open(q.box.minX - 1.5, z) && open(q.box.minX - 4, z);
    })!;
    const z = (b.box.minZ + b.box.maxZ) / 2;
    const p = body(b.box.minX - 1.5, z, city.groundHeight(b.box.minX - 1.5, z));
    hurtPed(p, 50, 14, 0); // a blast throws them at the wall
    expect(p.alive).toBe(false);
    for (let i = 0; i < 180; i++) stepCorpse(p, DT, city);
    expect(p.x).toBeLessThan(b.box.minX + 0.01);
    expect(city.buildingAt(p.x, p.z)).toBe(-1);
    let inside = false;
    city.forEachSolidNear(p.x, p.z, 1, p.y + 0.1, p.y + 1.2, (s) => {
      const h = circleVsAABB(p.x, p.z, PED_RADIUS, s.box);
      if (h.hit && Math.hypot(h.px, h.pz) > 0.05) inside = true;
    });
    expect(inside).toBe(false);
  });

  it('a body on a slope lies on the ground (not floating at the old height or sunk into it)', () => {
    // Find a steep bit of open ground (a hill, not a building, not water).
    let spot: { x: number; z: number } | null = null;
    for (let x = city.bounds.minX + 20; x < city.bounds.maxX - 80 && !spot; x += 7) {
      for (let z = city.bounds.minZ + 20; z < city.bounds.maxZ - 20 && !spot; z += 7) {
        const g = city.gradient(x, z);
        if (Math.hypot(g.gx, g.gz) > 0.08 && city.buildingAt(x, z) < 0 && city.waterLevelAt(x, z) === null && city.buildingAt(x + 4, z) < 0) spot = { x, z };
      }
    }
    expect(spot).not.toBeNull();
    const g = city.gradient(spot!.x, spot!.z);
    const n = Math.hypot(g.gx, g.gz);
    const p = body(spot!.x, spot!.z, city.groundHeight(spot!.x, spot!.z));
    // Thrown downhill.
    hurtPed(p, 50, (-g.gx / n) * 8, (-g.gz / n) * 8);
    for (let i = 0; i < 120; i++) stepCorpse(p, DT, city);
    expect(Math.hypot(p.x - spot!.x, p.z - spot!.z)).toBeGreaterThan(1);
    expect(p.y).toBeCloseTo(city.surfaceAt(p.x, p.z, p.y), 5);
    expect(Math.abs(p.y - city.groundHeight(spot!.x, spot!.z))).toBeGreaterThan(0.05);
  });
});
