import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { dist } from '../src/core/math';
import { overBox } from '../src/core/footCollision';
import { escapeLook, escapeStepZ, escapeWorld, ESCAPE_GAP, FireEscape } from '../src/world/roofs';
import { PARAPET_T, RoofItem } from '../src/world/roofProps';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

/** An item's footprint corners in the escape's local frame (x along the wall, z out to the street). */
function localCorners(e: FireEscape, it: RoofItem): [number, number][] {
  const c = Math.cos(it.ry);
  const s = Math.sin(it.ry);
  const ce = Math.cos(e.facing);
  const se = Math.sin(e.facing);
  const out: [number, number][] = [];
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const lx = (a * it.w) / 2;
    const lz = (b * it.d) / 2;
    const dx = it.x + lx * c + lz * s - e.x;
    const dz = it.z - lx * s + lz * c - e.z;
    out.push([dx * ce - dz * se, dx * se + dz * ce]);
  }
  return out;
}

const ARRIVAL = new Set(['escrail', 'hatch', 'chair', 'crate', 'planter']);

describe('the top of a fire escape', () => {
  const sim = new Simulation(41);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  const escapes = sim.fireEscapes;

  it('comes in every variant: landings, switchbacks, cages; gates and chains; hatches and roof life', () => {
    const looks = escapes.map(escapeLook);
    for (const r of ['balcony', 'switchback', 'cage']) expect(looks.filter((l) => l.run === r).length).toBeGreaterThan(escapes.length * 0.1);
    for (const g of ['gate', 'chain']) expect(looks.some((l) => l.gate === g)).toBe(true);
    // Switchbacks only on the taller ones.
    for (const [i, l] of looks.entries()) if (l.run === 'switchback') expect(escapes[i].y1 - escapes[i].y0).toBeGreaterThan(12);
    const kinds = new Map<string, number>();
    let railed = 0;
    for (const e of escapes) {
      const L = sim.roofProps.layouts[e.building]!;
      const rails = L.items.filter((it) => it.kind === 'escrail').length;
      if (rails === 2) railed++;
      for (const it of L.items) kinds.set(it.kind, (kinds.get(it.kind) ?? 0) + 1);
    }
    for (const k of ARRIVAL) expect(kinds.get(k) ?? 0).toBeGreaterThan(10);
    expect(railed).toBeGreaterThan(escapes.length * 0.8);
    // Same every run.
    expect(JSON.stringify(new Simulation(41).roofProps.layouts)).toBe(JSON.stringify(sim.roofProps.layouts));
  });

  it('keeps the climb, the step-off point and the way in clear; nothing hangs out over the street', () => {
    for (const e of escapes) {
      const L = sim.roofProps.layouts[e.building]!;
      const sz = escapeStepZ(e);
      for (const it of L.items) {
        if (!ARRIVAL.has(it.kind)) continue;
        for (const [lx, lz] of localCorners(e, it)) {
          // inside the parapet's inner face (the ladder and the climb are outside the wall)
          expect(lz).toBeLessThan(-ESCAPE_GAP - PARAPET_T + 0.05);
          // and never on the lane straight in from the step-off point
          if (it.kind !== 'escrail') expect(Math.abs(lx) > 1.0 || lz < sz - 2.5).toBe(true);
        }
      }
      // No solid box over the lane from the step-off point 1.6 m in (a body's radius each side).
      for (let d = 0; d <= 1.6; d += 0.2) {
        const [x, z] = escapeWorld(e, 0, sz - d);
        sim.roofProps.footBoxes(x, z, 1, e.y1, e.y1 + 1.8, (bx) => {
          if (overBox(bx, x, z, 0.35) && bx.y1 > e.y1 + 0.35 && bx.y0 < e.y1 + 1.8) expect.fail(`escape ${e.building}: box at ${bx.x.toFixed(1)},${bx.z.toFixed(1)} in the lane`);
        });
      }
    }
  });

  it('climb up a sample of ladders of every kind, step off and walk away into the roof', () => {
    const picks: FireEscape[] = [];
    for (const r of ['balcony', 'switchback', 'cage']) picks.push(...escapes.filter((e) => escapeLook(e).run === r).filter((_, i) => i % 11 === 0).slice(0, 4));
    for (const e of picks) {
      const p = sim.player;
      p.x = e.x;
      p.z = e.z;
      p.y = e.y0;
      p.vx = p.vz = p.vy = 0;
      run(sim, 0.3);
      expect(sim.nearLadder?.esc).toBe(e);
      run(sim, (e.y1 - e.y0) / 3 + 1.2, { rob: true });
      expect(sim.climbing).toBe(null);
      expect(p.y).toBeCloseTo(e.y1, 1);
      // Walk straight in, away from the parapet.
      run(sim, 2, { moveZ: 1, cameraYaw: e.facing + Math.PI });
      expect(p.y).toBeCloseTo(e.y1, 1);
      expect(dist(p.x, p.z, e.topX, e.topZ)).toBeGreaterThan(2);
      expect(sim.city.buildingAt(p.x, p.z)).toBe(e.building);
      run(sim, 0.2); // let go of E
    }
  }, 180000);
});
