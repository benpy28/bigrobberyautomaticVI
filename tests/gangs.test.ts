import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { GANG_HOSTILE, GANGS, turfAt, turfOf } from '../src/world/gangs';
import { City } from '../src/world/city';
import { weaponIndex } from '../src/player/player';
import { dist } from '../src/core/math';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

/** Player standing a few metres from a crew's corner, police out of the way. */
function onTheCorner(gang = 0) {
  const sim = new Simulation(41);
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  const t = sim.turf.find((q) => q.gang === gang)!;
  // Arrive from far away so the crew is there when we get close.
  sim.player.x = t.spot.x + 90;
  sim.player.z = t.spot.z;
  run(sim, 8);
  sim.player.x = t.spot.x + 6;
  sim.player.z = t.spot.z;
  run(sim, 0.5);
  return { sim, t };
}

describe('turf', () => {
  it('each crew holds blocks in its own district', () => {
    for (const seed of [1, 41, 77]) {
      const city = new City(seed);
      const turf = turfOf(city);
      for (const g of GANGS) {
        const mine = turf.filter((t) => t.gang === g.id);
        expect(mine.length).toBeGreaterThan(0);
        for (const t of mine) expect(t.block.district).toBe(g.district);
        expect(turfAt(turf, mine[0].spot.x, mine[0].spot.z)).toBe(g.id);
      }
    }
  });

  it('crew members hang out on their corner in their colours', () => {
    const { sim, t } = onTheCorner();
    const crew = sim.peds.filter((p) => p.gang === t.gang && p.alive);
    expect(crew.length).toBeGreaterThanOrEqual(3);
    for (const p of crew) {
      expect(p.shirt).toBe(GANGS[t.gang].color);
      expect(dist(p.x, p.z, t.spot.x, t.spot.z)).toBeLessThan(8);
    }
    expect(sim.onTurf).toBe(t.gang);
  });
});

describe('crew behaviour', () => {
  it('walking their turf with a gun out makes them come for you', () => {
    const { sim, t } = onTheCorner();
    sim.player.weapon = weaponIndex('pistol');
    run(sim, 5);
    expect(sim.gangHeat[t.gang]).toBeGreaterThanOrEqual(GANG_HOSTILE);
    expect(sim.peds.some((p) => p.gang === t.gang && p.mode === 'fight')).toBe(true);
  });

  it('just passing through quietly is fine', () => {
    const { sim, t } = onTheCorner();
    sim.player.x += 6; // not right on top of them
    run(sim, 6);
    expect(sim.gangHeat[t.gang]).toBeLessThan(GANG_HOSTILE);
    expect(sim.peds.some((p) => p.gang === t.gang && p.mode === 'fight')).toBe(false);
  });

  it("they don't call the police on you", () => {
    const { sim, t } = onTheCorner();
    // Only crew members around to see it.
    sim.peds = sim.peds.filter((p) => p.gang === t.gang);
    sim.crime('assault');
    run(sim, 10);
    expect(sim.wanted.stars).toBe(0);
  });

  it('police shooting on their turf: armed members turn on the officers', () => {
    const { sim, t } = onTheCorner();
    const crew = sim.peds.filter((p) => p.gang === t.gang && p.alive);
    for (const p of crew) p.armed = true;
    const cop = sim.spawnPed(t.spot.x + 15, t.spot.z, 'cop');
    sim.wanted.setMinimum(2);
    (sim as unknown as { policeShot(x: number, y: number, z: number, c: number): void }).policeShot(cop.x, 1.4, cop.z, 0);
    expect(crew.some((p) => p.mode === 'fight' && p.fightTarget === cop.id)).toBe(true);
  });

  it('a rival crew sometimes turns up on the corner: a clash between the two crews', () => {
    const { sim, t } = onTheCorner();
    sim.player.x = t.spot.x + 70;
    const clash = (sim as unknown as { rivalClash(): boolean }).rivalClash();
    expect(clash).toBe(true);
    const rivals = sim.peds.filter((p) => p.alive && p.gang !== undefined && p.gang !== t.gang);
    expect(rivals.length).toBeGreaterThanOrEqual(2);
    expect(rivals.every((r) => r.mode === 'fight' && r.fightTarget >= 0)).toBe(true);
    expect(sim.wanted.stars).toBe(0);
  });

  it('running one of them down makes the crew hostile', () => {
    const { sim, t } = onTheCorner();
    const m = sim.peds.find((p) => p.gang === t.gang && p.alive)!;
    // (Clear the street: a passing car where ours appears shoved it off the line before it got there.)
    sim.vehicles = sim.vehicles.filter((v) => Math.hypot(v.x - (m.x - 4), v.z - m.z) > 8);
    const car = sim.spawnVehicle('sedan', m.x - 6, m.z, Math.PI / 2);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    car.vx = 12;
    car.vz = 0;
    m.mode = 'idle';
    m.timer = 99;
    run(sim, 0.8, { moveZ: 1 });
    expect(sim.gangHeat[t.gang]).toBeGreaterThanOrEqual(GANG_HOSTILE);
  });
});
