import { describe, expect, it } from 'vitest';
import { Simulation, type SimSection } from '../src/game/simulation';
import type { GameEvents } from '../src/core/events';
import { emptyInput } from '../src/core/input';
import { WEAPONS, weaponIndex } from '../src/player/player';

const DT = 1 / 60;

function quiet(seed = 5) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  for (const id of [...sim.traffic.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.traffic.clear();
  sim.player.weapon = weaponIndex('pistol');
  return sim;
}

function aimAt(sim: Simulation, x: number, y: number, z: number) {
  const yaw = Math.atan2(x - sim.player.x, z - sim.player.z);
  const pitch = Math.atan2(y - (sim.player.y + 1.45), Math.hypot(x - sim.player.x, z - sim.player.z));
  return { cameraYaw: yaw, aimYaw: yaw, aimPitch: pitch };
}

/** Shoot once at a standing civilian (aim height above their feet); return the events and the ped. */
function shootOnce(height: number) {
  const sim = quiet();
  const p = sim.spawnPed(sim.player.x, sim.player.z + 6, 'civ');
  p.mode = 'idle';
  p.timer = 999;
  const hp = p.health;
  const hits: GameEvents['pedHit'][] = [];
  sim.bus.on('pedHit', (e) => hits.push(e));
  for (let i = 0; i < 30; i++) {
    p.x = sim.player.x;
    p.z = sim.player.z + 6;
    p.vx = p.vz = 0;
    sim.step({ ...emptyInput(), ...aimAt(sim, p.x, p.y + height, p.z), fire: i === 0, firePressed: i === 0 }, DT);
  }
  return { sim, p, hp, hits };
}

describe('pedHit event (F3 damage numbers)', () => {
  it('one torso shot: one event with the part, the amount taken and the health left', () => {
    const { p, hp, hits } = shootOnce(1.25);
    expect(hits).toHaveLength(1);
    const e = hits[0];
    expect(e.pedId).toBe(p.id);
    expect(e.part).toBe('torso');
    expect(e.amount).toBeCloseTo(WEAPONS[weaponIndex('pistol')].damage, 5);
    expect(e.amount).toBeCloseTo(hp - p.health, 5);
    expect(e.health).toBeCloseTo(p.health, 5);
    expect(e.maxHealth).toBe(hp);
    expect(e.y).toBeGreaterThan(p.y + 1);
  });

  it('a leg shot reports the leg and a smaller amount', () => {
    const { hp, p, hits } = shootOnce(0.5);
    expect(hits).toHaveLength(1);
    expect(hits[0].part).toBe('leg');
    expect(hits[0].amount).toBeCloseTo(WEAPONS[weaponIndex('pistol')].damage * 0.6, 5);
    expect(hits[0].amount).toBeCloseTo(hp - p.health, 5);
  });

  it('a miss sends nothing', () => {
    const { hits } = shootOnce(3.5);
    expect(hits).toHaveLength(0);
  });
});

describe('sim profiler hook', () => {
  it('reports each section while set, and nothing changes when it is not', () => {
    const a = quiet(9);
    const b = quiet(9);
    const seen = new Map<SimSection, number>();
    let clock = 0;
    a.profiler = { now: () => (clock += 0.01), add: (s, ms) => seen.set(s, (seen.get(s) ?? 0) + ms) };
    for (let i = 0; i < 30; i++) {
      a.step(emptyInput(), DT);
      b.step(emptyInput(), DT);
    }
    for (const s of ['player', 'traffic', 'police', 'peds', 'vehicles', 'detection', 'spawning', 'other'] as SimSection[]) expect(seen.get(s) ?? 0).toBeGreaterThan(0);
    // Timing is observation only: same state either way.
    expect(a.player.x).toBe(b.player.x);
    expect(a.peds.length).toBe(b.peds.length);
    expect(a.vehicles.map((v) => v.x)).toEqual(b.vehicles.map((v) => v.x));
  });
});
