import { describe, expect, it } from 'vitest';
import { ARCHETYPES, lineCount, personaOf, provoke, talkTo, TalkContext, Persona } from '../src/systems/dialogue';
import { Rng } from '../src/core/rng';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';

const base: TalkContext = {
  hour: 14, district: 'coral', talks: 0, provokes: 0, wanted: 0, notorious: false, gunOut: false,
  hurt: false, tired: false, hungry: false, role: 'civ', armed: false, brave: false,
};
const persona = (temper: number, warmth: number): Persona => ({ name: 'Test', archetype: ARCHETYPES[0], temper, warmth, sex: 0, years: 40, age: 'adult', job: 'barista' });

describe('personas and lines', () => {
  it('there are hundreds of distinct lines', () => {
    expect(lineCount()).toBeGreaterThan(300);
  });

  it('personas are stable per person and varied across the city', () => {
    expect(personaOf(42, 7)).toEqual(personaOf(42, 7));
    const kinds = new Set<string>();
    const names = new Set<string>();
    for (let id = 0; id < 600; id++) {
      const p = personaOf(id, 7);
      kinds.add(p.archetype.id);
      names.add(p.name);
    }
    expect(kinds.size).toBe(ARCHETYPES.length - 1); // (wildcards come from isWildcard, where and when they turn up)
    expect(names.size).toBeGreaterThan(40);
  });

  it('chatting: patience runs out, friendlier people last longer', () => {
    const rng = new Rng(3);
    const turnsUntilLeave = (warmth: number) => {
      for (let t = 0; t < 20; t++) if (talkTo(persona(0.5, warmth), { ...base, talks: t }, rng).reaction === 'leave') return t;
      return 99;
    };
    expect(turnsUntilLeave(0.9)).toBeGreaterThan(turnsUntilLeave(0.3));
    expect(turnsUntilLeave(0.9)).toBeLessThan(20);
  });

  it('a drawn gun or being wanted makes people leave, not chat', () => {
    const rng = new Rng(4);
    expect(talkTo(persona(0.5, 1), { ...base, gunOut: true }, rng).reaction).toBe('flee');
    let fled = 0;
    for (let i = 0; i < 50; i++) if (talkTo(persona(0.5, 1), { ...base, wanted: 2 }, rng).reaction === 'flee') fled++;
    expect(fled).toBeGreaterThan(25);
  });

  it('provoking: calm people back off, hotheads fight, armed hotheads may pull a gun', () => {
    const rng = new Rng(5);
    const outcomes = (p: Persona, extra: Partial<TalkContext>) => {
      const seen = new Set<string>();
      for (let i = 0; i < 200; i++) for (let k = 0; k < 3; k++) seen.add(provoke(p, { ...base, ...extra, provokes: k }, rng).reaction);
      return seen;
    };
    const calm = outcomes(persona(0.05, 0.5), {});
    expect(calm.has('fight')).toBe(false);
    expect(calm.has('gun')).toBe(false);
    const hot = outcomes(persona(0.95, 0.5), { brave: true });
    expect(hot.has('fight')).toBe(true);
    expect(hot.has('gun')).toBe(false); // no gun to pull
    const armed = outcomes(persona(0.95, 0.5), { brave: true, armed: true });
    expect(armed.has('gun')).toBe(true);
    // Nobody squares up to a drawn gun.
    expect(outcomes(persona(0.95, 0.5), { brave: true, armed: true, gunOut: true })).toEqual(new Set(['flee']));
  });

  it('officers warn twice, then arrest', () => {
    const rng = new Rng(6);
    const p = persona(0.5, 0.5);
    expect(provoke(p, { ...base, role: 'cop', provokes: 0 }, rng).reaction).toBe('warn');
    expect(provoke(p, { ...base, role: 'cop', provokes: 1 }, rng).reaction).toBe('warn');
    expect(provoke(p, { ...base, role: 'cop', provokes: 2 }, rng).reaction).toBe('arrest');
  });
});

describe('talking in the game', () => {
  function sceneWith(role: 'civ' | 'cop') {
    const sim = new Simulation(12);
    sim.peds = [];
    for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.police.clear();
    sim.player.heading = 0;
    const p = sim.spawnPed(sim.player.x, sim.player.z + 2, role);
    p.mode = 'walk';
    return { sim, p };
  }

  it('T talks to the person in front of you: a subtitle, and they stop to chat', () => {
    const { sim, p } = sceneWith('civ');
    sim.step(emptyInput(), 1 / 60);
    expect(sim.talkTarget).toBe(p);
    sim.step({ ...emptyInput(), talk: true }, 1 / 60);
    expect(sim.speech?.text.length).toBeGreaterThan(3);
    expect(sim.speech?.name).toContain(sim.persona(p).name);
  });

  it('mouthing off to an officer three times gets you a star', () => {
    const { sim } = sceneWith('cop');
    for (let i = 0; i < 3; i++) {
      sim.step({ ...emptyInput(), provoke: true }, 1 / 60);
      for (let k = 0; k < 10; k++) sim.step(emptyInput(), 1 / 60);
    }
    expect(sim.wanted.stars).toBe(1);
    expect(sim.record.known.disorderly).toBe(1);
  });
});
