/**
 * Have-a-go heroes (src/ai/heroes.ts): one or two armed bystanders may step in, never a crowd,
 * never a gang corner through this path, never at a vehicle tearing past.
 */
import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { HERO_MAX, HERO_MAX_TARGET_SPEED, HERO_REROLL, heroEligible, heroMayRoll, heroSlots } from '../src/ai/heroes';
import { GANGS } from '../src/world/gangs';

function quiet(seed = 12): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  (sim as unknown as { populate: () => void }).populate = () => {};
  return sim;
}

/** A ring of armed, brave people all facing the player. */
function crowd(sim: Simulation, n: number, gang?: number) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const p = sim.spawnPed(sim.player.x + Math.sin(a) * 8, sim.player.z + Math.cos(a) * 8);
    p.heading = Math.atan2(sim.player.x - p.x, sim.player.z - p.z);
    p.armed = true;
    p.brave = true;
    if (gang !== undefined) p.gang = gang;
    out.push(p);
  }
  return out;
}

const fighters = (sim: Simulation) => sim.peds.filter((p) => p.mode === 'fight' && p.fightTarget === -1).length;

describe('heroes: pure rules', () => {
  const base = { alive: true, role: 'civ', armed: true, brave: true, fighting: false, fixed: false, gang: false, soldier: false, witnessed: true, dist: 10 };
  it('only armed, brave, ordinary civilians who saw it, in range, against a slow target', () => {
    expect(heroEligible(base, 0)).toBe(true);
    expect(heroEligible({ ...base, gang: true }, 0)).toBe(false);
    expect(heroEligible({ ...base, witnessed: false }, 0)).toBe(false);
    expect(heroEligible({ ...base, fixed: true }, 0)).toBe(false);
    expect(heroEligible({ ...base, armed: false }, 0)).toBe(false);
    expect(heroEligible({ ...base, dist: 30 }, 0)).toBe(false);
    expect(heroEligible(base, HERO_MAX_TARGET_SPEED + 1)).toBe(false);
  });
  it('a cap and one decision per person per window', () => {
    expect(heroSlots(0)).toBe(HERO_MAX);
    expect(heroSlots(HERO_MAX)).toBe(0);
    expect(heroMayRoll(undefined, 5)).toBe(true);
    expect(heroMayRoll(5, 5 + HERO_REROLL - 1)).toBe(false);
    expect(heroMayRoll(5, 5 + HERO_REROLL)).toBe(true);
  });
});

describe('heroes in the city', () => {
  it('twelve armed, brave witnesses and a string of crimes: at most HERO_MAX fight', () => {
    for (const seed of [12, 3, 77]) {
      const sim = quiet(seed);
      crowd(sim, 12);
      for (let i = 0; i < 40; i++) sim.crime('gunfire');
      expect(fighters(sim)).toBeLessThanOrEqual(HERO_MAX);
    }
  });

  it('a gang corner does not join in as "heroes" (crews answer to their own heat rules)', () => {
    const sim = quiet();
    crowd(sim, 7, 0);
    expect(GANGS.length).toBeGreaterThan(0);
    for (let i = 0; i < 40; i++) sim.crime('assault');
    expect(fighters(sim)).toBe(0);
  });
});
