import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { overBox } from '../src/core/footCollision';
import { RoofItem, roofLayouts, RoofLayout } from '../src/world/roofProps';
import { City } from '../src/world/city';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function quietSim(): Simulation {
  const sim = new Simulation(41);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

/** World corners of an item's footprint. */
function corners(it: RoofItem): [number, number][] {
  const c = Math.cos(it.ry);
  const s = Math.sin(it.ry);
  const out: [number, number][] = [];
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const lx = (a * it.w) / 2;
    const lz = (b * it.d) / 2;
    out.push([it.x + lx * c + lz * s, it.z - lx * s + lz * c]);
  }
  return out;
}

/** Stand the player on a roof next to an item and walk at it. */
function walkAt(sim: Simulation, L: RoofLayout, it: RoofItem, from = 2.6) {
  const p = sim.player;
  // Start on the side of the item towards the roof's middle, so there is deck to stand on.
  const b = sim.city.buildings[L.building];
  const mx = (b.box.minX + b.box.maxX) / 2 - it.x;
  const mz = (b.box.minZ + b.box.maxZ) / 2 - it.z;
  const m = Math.hypot(mx, mz) || 1;
  const reach = Math.max(it.w, it.d) / 2 + from;
  p.x = it.x + (mx / m) * reach;
  p.z = it.z + (mz / m) * reach;
  p.y = L.deck;
  p.vx = p.vz = p.vy = 0;
  run(sim, 0.1);
  const yaw = Math.atan2(it.x - p.x, it.z - p.z);
  run(sim, 2.5, { moveZ: 1, cameraYaw: yaw });
}

describe('roof props are solid', () => {
  const city = new City(41);
  const layouts = roofLayouts(city);

  it('lays out the same every time, inside the roof, clear of the fire escape landings', () => {
    const again = roofLayouts(new City(41));
    expect(JSON.stringify(again)).toBe(JSON.stringify(layouts));
    let n = 0;
    for (const L of layouts) {
      if (!L) continue;
      const b = city.buildings[L.building];
      for (const it of L.items) {
        n++;
        if (it.kind === 'billboard') continue;
        for (const [x, z] of corners(it)) {
          expect(x).toBeGreaterThan(b.box.minX - 0.1);
          expect(x).toBeLessThan(b.box.maxX + 0.1);
          expect(z).toBeGreaterThan(b.box.minZ - 0.1);
          expect(z).toBeLessThan(b.box.maxZ + 0.1);
        }
      }
    }
    expect(n).toBeGreaterThan(1000);
    const sim = new Simulation(41);
    for (const e of sim.fireEscapes) {
      // Nothing solid where you step off the ladder.
      const hits: string[] = [];
      sim.roofProps.footBoxes(e.topX, e.topZ, 1, e.y1 - 1, e.y1 + 3, (bx) => {
        if (overBox(bx, e.topX, e.topZ, 0.45) && bx.y1 > e.y1 + 0.35) hits.push(`${bx.x.toFixed(1)},${bx.z.toFixed(1)}`);
      });
      expect(hits).toEqual([]);
    }
  });

  it('tall things block you, whichever way round they stand', () => {
    const sim = quietSim();
    let tested = 0;
    for (const L of sim.roofProps.layouts) {
      if (!L || L.deck > 40) continue;
      for (const it of L.items) {
        if (tested >= 6 || !['tank', 'bulkhead', 'ahu'].includes(it.kind)) continue;
        walkAt(sim, L, it);
        const p = sim.player;
        // Not inside its footprint, and still on the deck (not on top of it, not fallen off the roof).
        const inside = sim.roofProps.boxes.some((bx) => bx.x === it.x && bx.z === it.z && overBox(bx, p.x, p.z, -0.05));
        expect(inside).toBe(false);
        expect(Math.abs(p.y - L.deck)).toBeLessThan(0.4);
        tested++;
      }
    }
    expect(tested).toBe(6);
  });

  it('you can stand on a skylight or a condenser, and the parapet keeps you on the roof', () => {
    const sim = quietSim();
    let found = false;
    for (const L of sim.roofProps.layouts) {
      if (!L || found || L.deck > 40) continue;
      const it = L.items.find((q) => q.kind === 'skylight' || q.kind === 'condenser');
      if (!it) continue;
      const p = sim.player;
      p.x = it.x;
      p.z = it.z;
      p.y = L.deck + it.h + 0.05;
      p.vx = p.vz = p.vy = 0;
      run(sim, 1);
      expect(p.y).toBeCloseTo(L.deck + it.h, 1);
      found = true;
      // Walk at the parapet from the middle of the roof: it holds.
      const b = sim.city.buildings[L.building];
      p.x = (b.box.minX + b.box.maxX) / 2;
      p.z = (b.box.minZ + b.box.maxZ) / 2;
      p.y = L.deck;
      // Find a clear line to the nearest side.
      run(sim, 0.1);
      run(sim, 6, { moveZ: 1, cameraYaw: Math.PI / 2 });
      expect(p.y).toBeGreaterThan(L.deck - 0.4);
      expect(sim.city.roofAt(p.x, p.z)).toBeGreaterThan(L.deck - 0.01);
    }
    expect(found).toBe(true);
  });
});
