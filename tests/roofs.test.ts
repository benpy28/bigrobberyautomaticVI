import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { dist } from '../src/core/math';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function atLadder() {
  const sim = new Simulation(41);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  const e = sim.fireEscapes[0];
  sim.player.x = e.x;
  sim.player.z = e.z;
  sim.player.y = e.y0;
  run(sim, 0.1);
  return { sim, e };
}

describe('rooftops', () => {
  it('there are fire escapes on low and mid-rise buildings, clear of walls at the foot', () => {
    const sim = new Simulation(41);
    expect(sim.fireEscapes.length).toBeGreaterThan(10);
    for (const e of sim.fireEscapes) {
      expect(e.y1 - e.y0).toBeGreaterThan(5);
      expect(sim.city.buildingAt(e.x, e.z)).toBe(-1); // outside the building
      expect(sim.city.roofAt(e.topX, e.topZ)).toBeCloseTo(e.y1, 3);
    }
  });

  it('climb up, walk the roof, climb back down', () => {
    const { sim, e } = atLadder();
    expect(sim.nearLadder?.up).toBe(true);
    run(sim, (e.y1 - e.y0) / 3 + 1.5, { rob: true });
    expect(sim.player.y).toBeCloseTo(e.y1, 1);
    // Walk around up there: stays on the roof.
    const b = sim.city.buildings[e.building];
    const cx = (b.box.minX + b.box.maxX) / 2;
    const cz = (b.box.minZ + b.box.maxZ) / 2;
    const yaw = Math.atan2(cx - sim.player.x, cz - sim.player.z);
    run(sim, 1, { moveZ: 1, cameraYaw: yaw });
    expect(sim.player.y).toBeCloseTo(e.y1, 1);
    expect(sim.city.buildingAt(sim.player.x, sim.player.z)).toBe(e.building); // above its interior
    // Back to the top of the ladder and down.
    sim.player.x = e.topX;
    sim.player.z = e.topZ;
    run(sim, 0.2); // (let go of E)
    expect(sim.nearLadder?.up).toBe(false);
    run(sim, (e.y1 - e.y0) / 3 + 1.5, { rob: true });
    expect(sim.player.y).toBeCloseTo(e.y0, 1);
    expect(dist(sim.player.x, sim.player.z, e.x, e.z)).toBeLessThan(1.5);
  });

  it('the parapet stops a walk off the edge; climbing over it is a long way down', () => {
    const { sim, e } = atLadder();
    run(sim, (e.y1 - e.y0) / 3 + 1.5, { rob: true });
    const hp = sim.player.health;
    // Walk straight out towards the street: the parapet holds you on the roof.
    run(sim, 3, { moveZ: 1, cameraYaw: e.facing });
    expect(sim.player.y).toBeCloseTo(e.y1, 1);
    // Run and jump at it: over the top and down to the street.
    for (let i = 0; i < 240 && sim.player.y > e.y0 + 0.5; i++) sim.step({ ...emptyInput(), moveZ: 1, sprint: true, jump: i % 20 === 0, cameraYaw: e.facing }, DT);
    run(sim, 3);
    expect(sim.player.y).toBeLessThan(e.y0 + 0.5);
    expect(sim.player.health).toBeLessThan(hp);
  });
});
