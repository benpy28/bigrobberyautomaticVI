import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { WEAPONS, weaponIndex, ensureCarried, slotOf } from '../src/player/player';
import { CRIME_HEAT, STAR_THRESHOLDS } from '../src/systems/wanted';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function quiet(seed = 8) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

const charged = (sim: Simulation, c: 'trespass' | 'vandalism' | 'burglary' | 'safeCracking') => (sim.record.unsolved[c] ?? 0) + (sim.record.known[c] ?? 0);

/** Stand just inside the door of a building of this kind. */
function inside(sim: Simulation, kind: string) {
  const i = sim.city.buildings.findIndex((b) => b.interior === kind && b.frame.depth > 6);
  const f = sim.city.buildings[i].frame;
  sim.player.x = f.ox + f.ix * 2.5;
  sim.player.z = f.oz + f.iz * 2.5;
  sim.player.y = sim.city.buildings[i].base;
  return i;
}

describe('trespass, burglary, vandalism', () => {
  it("in someone's flat for a few seconds is trespass; a store is public", () => {
    const sim = quiet();
    inside(sim, 'store');
    run(sim, 4);
    expect(charged(sim, 'trespass')).toBe(0);
    const sim2 = quiet();
    const b = inside(sim2, 'apartment');
    expect(sim2.city.buildingAt(sim2.player.x, sim2.player.z)).toBe(b);
    run(sim2, 4);
    expect(charged(sim2, 'trespass')).toBe(1);
    // Your own home is not.
    const sim3 = quiet();
    const h = inside(sim3, 'apartment');
    sim3.homes.add(h);
    run(sim3, 4);
    expect(charged(sim3, 'trespass')).toBe(0);
  }, 90_000);

  it('an office is public enough, unless you walk in with a gun out', () => {
    const sim = quiet();
    inside(sim, 'office');
    run(sim, 4);
    expect(charged(sim, 'trespass')).toBe(0);
    const sim2 = quiet();
    inside(sim2, 'office');
    ensureCarried(sim2.player, weaponIndex('pistol'));
    sim2.step({ ...emptyInput(), digit: slotOf(sim2.player, weaponIndex('pistol')) }, 1 / 60); // draw it (one key press)
    run(sim2, 4);
    expect(charged(sim2, 'trespass')).toBe(1);
  });

  it('cracking the safe in a flat is burglary; your own safe has nothing for you', () => {
    const sim = quiet();
    const t = sim.city.loot.find((l) => l.kind === 'safe' && sim.city.buildings[l.building].interior === 'apartment')!;
    expect(t).toBeDefined();
    sim.player.x = t.x;
    sim.player.z = t.z;
    const cash = sim.cash;
    (sim as unknown as { stepLoot(t: unknown, i: InputFrame, dt: number): boolean }).stepLoot(t, { ...emptyInput(), rob: true }, t.time + 0.1);
    expect(sim.cash).toBeGreaterThan(cash);
    expect(charged(sim, 'burglary')).toBe(1);
    expect(charged(sim, 'safeCracking')).toBe(0);
    const sim2 = quiet();
    const t2 = sim2.city.loot.find((l) => l.id === t.id)!;
    sim2.homes.add(t2.building);
    const c2 = sim2.cash;
    (sim2 as unknown as { stepLoot(t: unknown, i: InputFrame, dt: number): boolean }).stepLoot(t2, { ...emptyInput(), rob: true }, t2.time + 0.1);
    expect(sim2.cash).toBe(c2);
    expect(charged(sim2, 'burglary')).toBe(0);
  });

  it('shooting out a CCTV camera or a parked car window is vandalism (small heat)', () => {
    const sim = quiet();
    const cam = sim.cameras[0];
    const ox = cam.x + Math.sin(cam.heading) * 1.5;
    const oz = cam.z + Math.cos(cam.heading) * 1.5;
    const oy = cam.y - 0.3;
    const d = Math.hypot(cam.x - ox, cam.y - oy, cam.z - oz);
    const w = WEAPONS[weaponIndex('pistol')];
    (sim as unknown as { hitscan(s: unknown): void }).hitscan({ weapon: w, ox, oy, oz, dx: (cam.x - ox) / d, dy: (cam.y - oy) / d, dz: (cam.z - oz) / d });
    expect(cam.alive).toBe(false);
    expect(charged(sim, 'vandalism')).toBe(1);
    expect(CRIME_HEAT.vandalism).toBeLessThan(STAR_THRESHOLDS[1]);
  });
});
