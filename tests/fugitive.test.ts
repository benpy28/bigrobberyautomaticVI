/**
 * A recognised fugitive (src/ai/fugitive.ts): people who see a wanted player know them, more
 * readily the more stars; they get away (or cower), a capped few step in, some phone in a sighting
 * (a fresh search area: no crime, no heat, no live fix). And provoking someone while wanted.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { emptyInput } from '../src/core/input';
import { Simulation } from '../src/game/simulation';
import type { PedState } from '../src/ai/peds';
import { HERO_MAX } from '../src/ai/heroes';
import {
  fugitiveReaction, RECOGNISE_RANGE, recogniseRange, recogniseTime, ROOM_RANGE, ROOM_RANGE_LOW,
} from '../src/ai/fugitive';
import { DetectionSystem, SAFE_HOLD, CALL_DELAY_MAX } from '../src/systems/detection';
import { personaOf, provoke, provokeFightChance, PROVOKE_FIGHT_MAX, type TalkContext } from '../src/systems/dialogue';

function quiet(seed = 12): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  (sim as unknown as { populate: () => void }).populate = () => {};
  return sim;
}

const run = (sim: Simulation, seconds: number) => {
  for (let i = 0; i < seconds * 60; i++) sim.step(emptyInput(), 1 / 60);
};

/** The player inside a diner, its customers at the room points (ordinary people, no wildcards). */
function diner(seed: number, stars: number, armedBrave = 0, deep = false) {
  const sim = quiet(seed);
  const bi = sim.city.buildings.findIndex((b) => b.interior === 'diner' && sim.search.frontPoints(sim.city.buildings.indexOf(b)).length >= 6);
  expect(bi).toBeGreaterThanOrEqual(0);
  const b = sim.city.buildings[bi];
  const f = b.room;
  // Just in from the door (in everyone's way out), or across the room (the dining room: the back rooms are
  // behind the staff door).
  sim.player.x = deep ? f.ox + f.ix * f.depth * 0.6 + f.ux * 2 : b.door.x + f.ix * 2;
  sim.player.z = deep ? f.oz + f.iz * f.depth * 0.6 + f.uz * 2 : b.door.z + f.iz * 2;
  sim.player.y = b.base;
  sim.player.heading = Math.atan2(f.ix, f.iz);
  expect(sim.city.buildingAt(sim.px, sim.pz)).toBe(bi);
  const people: PedState[] = [];
  for (const s of sim.search.frontPoints(bi).slice(0, 10)) {
    const p = sim.spawnPed(s.x, s.z, 'civ');
    p.post = { x: s.x, z: s.z };
    p.y = b.base;
    p.mode = 'idle';
    p.timer = 1e9;
    p.wild = false;
    p.armed = false;
    p.brave = false;
    people.push(p);
  }
  for (let i = 0; i < armedBrave && i < people.length; i++) {
    people[i].armed = true;
    people[i].brave = true;
  }
  if (stars > 0) sim.wanted.setMinimum(stars);
  return { sim, people, bi };
}

describe('recognition: the pure rules', () => {
  it('nobody knows you at 0 stars or with no description; the range grows with the stars', () => {
    expect(recogniseRange(0, false, false)).toBe(0);
    expect(recogniseRange(0, false, true)).toBe(0);
    expect(recogniseRange(3, true, true)).toBe(0);
    for (let s = 2; s <= 6; s++) expect(recogniseRange(s, false, false)).toBeGreaterThanOrEqual(recogniseRange(s - 1, false, false));
    expect(recogniseRange(1, false, false)).toBeLessThanOrEqual(8); // up close only
    expect(recogniseRange(3, false, false)).toBeGreaterThan(recogniseRange(2, false, false) * 1.5); // on the news
    expect(recogniseRange(5, false, false)).toBeGreaterThan(recogniseRange(4, false, false)); // the manhunt
    expect(recogniseRange(1, false, true)).toBe(ROOM_RANGE_LOW);
    expect(recogniseRange(3, false, true)).toBe(ROOM_RANGE);
    expect(recogniseRange(6, false, true)).toBe(RECOGNISE_RANGE[6]);
  });

  it('quick indoors, slower further off, never out of range', () => {
    expect(recogniseTime(5, 16, true)).toBeLessThan(recogniseTime(5, 16, false));
    expect(recogniseTime(2, 20, false)).toBeLessThan(recogniseTime(15, 20, false));
    expect(recogniseTime(20, 20, false)).toBe(Infinity);
    expect(recogniseTime(-1, 20, false)).toBe(Infinity);
    expect(recogniseTime(1, 0, true)).toBe(Infinity);
  });

  it('clerks cower; most run; the armed and brave are only hero candidates', () => {
    const base = { temper: 0.5, brave: false, armed: false, wild: false, clerk: false };
    expect(fugitiveReaction({ ...base, clerk: true, armed: true, brave: true }, 5, 0.9)).toBe('cower');
    expect(fugitiveReaction({ ...base, armed: true, brave: true }, 5, 0.9)).toBe('hero');
    expect(fugitiveReaction({ ...base, wild: true }, 5, 0.2)).toBe('stand');
    let flee = 0;
    for (let i = 0; i < 1000; i++) if (fugitiveReaction({ ...base, temper: (i % 10) / 10 }, 3, ((i * 7919) % 1000) / 1000) === 'flee') flee++;
    expect(flee).toBeGreaterThan(650);
  });
});

describe('recognition in the city', () => {
  it('five stars walking into a diner: within a few seconds nobody stands about, at most HERO_MAX fight', () => {
    for (const seed of [12, 5, 40]) {
      const { sim, people } = diner(seed, 5, 5);
      run(sim, 4);
      const alive = people.filter((p) => p.alive);
      const fighting = alive.filter((p) => p.mode === 'fight').length;
      const reacting = alive.filter((p) => p.mode === 'flee' || p.mode === 'cower' || p.mode === 'call' || p.mode === 'fight').length;
      expect(fighting).toBeLessThanOrEqual(HERO_MAX);
      expect(alive.filter((p) => p.mode === 'idle' || p.mode === 'walk' || p.mode === 'watch').length).toBe(0);
      expect(reacting).toBe(alive.length);
      expect(alive.every((p) => p.knowsYou !== undefined)).toBe(true);
    }
  });

  it('with you across the room, people get out of the door', () => {
    for (const seed of [12, 5, 40]) {
      const { sim, people, bi } = diner(seed, 5, 0, true);
      run(sim, 14);
      const out = people.filter((p) => p.alive && sim.city.buildingAt(p.x, p.z) !== bi).length;
      expect(out).toBeGreaterThanOrEqual(2);
      expect(people.filter((p) => p.mode === 'fight').length).toBe(0); // nobody armed: no heroes
    }
  });

  it('nobody reacts at 0 stars', () => {
    const { sim, people } = diner(12, 0, 5);
    run(sim, 4);
    expect(people.every((p) => p.mode === 'idle' && p.knowsYou === undefined)).toBe(true);
  });

  it('one or two stars with no description: nobody knows your face', () => {
    const { sim, people } = diner(12, 2);
    sim.anonymous = true;
    run(sim, 1);
    sim.anonymous = true;
    run(sim, 2);
    expect(people.every((p) => p.knowsYou === undefined)).toBe(true);
  });

  it('a disguise makes you look 1.7x further off: out of reach at 20 m on the street at 5 stars', () => {
    const at = (disguised: boolean) => {
      const sim = quiet(12);
      sim.clock = 0.5; // noon, clear: no night or weather on the sight
      const p = sim.spawnPed(sim.player.x + 20, sim.player.z, 'civ');
      p.heading = Math.atan2(sim.player.x - p.x, sim.player.z - p.z);
      p.mode = 'idle';
      p.timer = 1e9;
      p.wild = false;
      sim.wanted.setMinimum(5);
      if (disguised) sim.player.buffs.disguise = 999;
      run(sim, 5);
      return p.knowsYou !== undefined;
    };
    expect(at(false)).toBe(true);
    expect(at(true)).toBe(false);
  });
});

describe('sightings: a fresh search area, never a crime', () => {
  const q = (alive: boolean, sees = -1, scared = false) => ({
    pedSeesPlayer: () => sees,
    pedAlive: () => alive,
    pedIntimidated: () => scared,
    cameraAlive: () => true,
  });
  const callIn = (alive: boolean, scared = false) => {
    const det = new DetectionSystem(() => 0.5);
    expect(det.sighted(7, 100, 200)).toBe(true);
    const out = [];
    for (let t = 0; t < SAFE_HOLD + CALL_DELAY_MAX + 1; t += 0.1) out.push(...det.update(0.1, q(alive, -1, scared)));
    return out;
  };

  it('once out of your sight they phone it in: where you were seen, no incidents', () => {
    const r = callIn(true);
    expect(r.length).toBe(1);
    expect(r[0]).toMatchObject({ sighting: true, x: 100, z: 200, incidents: [] });
  });

  it('killed or intimidated before the call: nothing', () => {
    expect(callIn(false).length).toBe(0);
    expect(callIn(true, true).length).toBe(0);
  });

  it('no call while you can still see them, and only a couple of sighting calls at once', () => {
    const det = new DetectionSystem(() => 0.5);
    det.sighted(1, 0, 0);
    for (let i = 0; i < 100; i++) expect(det.update(0.1, q(true, 5)).length).toBe(0);
    expect(det.sighted(2, 0, 0)).toBe(true);
    expect(det.sighted(3, 0, 0)).toBe(false);
    expect(det.sighted(2, 0, 0)).toBe(false);
  });

  it('in the sim: no heat, no stars, no live fix; the search moves to where you were seen', () => {
    const sim = quiet(12);
    sim.wanted.setMinimum(3);
    run(sim, 1);
    const heat = sim.wanted.heat;
    const stars = sim.wanted.stars;
    (sim as unknown as { applyReport: (r: object) => void }).applyReport({ source: 'witness', incidents: [], x: sim.px + 50, z: sim.pz, described: true, sighting: true });
    expect(sim.wanted.heat).toBe(heat);
    expect(sim.wanted.stars).toBe(stars);
    expect(sim.liveFix).toBe(false);
    run(sim, 0.1);
    expect(sim.searchState.lastX).toBeCloseTo(sim.px + 50, 0);
  });

  it('at 0 stars a late sighting does nothing', () => {
    const sim = quiet(12);
    const kx = sim.searchState.lastX;
    (sim as unknown as { applyReport: (r: object) => void }).applyReport({ source: 'witness', incidents: [], x: sim.px + 50, z: sim.pz, described: true, sighting: true });
    expect(sim.wanted.stars).toBe(0);
    expect(sim.wanted.heat).toBe(0);
    run(sim, 0.1);
    expect(sim.searchState.lastX).not.toBeCloseTo(sim.px + 50, 0);
    void kx;
  });
});

describe('provoking while wanted', () => {
  const base: TalkContext = {
    hour: 14, district: 'coral', talks: 0, provokes: 0, wanted: 0, notorious: false, gunOut: false,
    hurt: false, tired: false, hungry: false, role: 'civ', armed: false, brave: false,
  };
  const tally = (c: Partial<TalkContext>) => {
    const n: Record<string, number> = {};
    const rng = new Rng(3);
    for (let id = 1; id <= 2000; id++) {
      const per = personaOf(id, 77);
      const ex = provoke(per, { ...base, brave: id % 10 < 3, armed: id % 13 === 0, ...c }, rng);
      n[ex.reaction] = (n[ex.reaction] ?? 0) + 1;
    }
    return n;
  };

  it('most people run, a few square up or pull a gun', () => {
    for (const wanted of [1, 3, 5]) {
      const n = tally({ wanted });
      const fight = (n.fight ?? 0) + (n.gun ?? 0);
      expect(n.flee ?? 0).toBeGreaterThan(1400);
      expect(fight).toBeGreaterThan(60);
      expect(fight).toBeLessThan(500);
    }
  });

  it('with the hero cap full nobody fights', () => {
    const n = tally({ wanted: 4, heroFull: true });
    expect((n.fight ?? 0) + (n.gun ?? 0)).toBe(0);
  });

  it('not wanted: as before (mostly retorts)', () => {
    const n = tally({});
    expect(n.retort ?? 0).toBeGreaterThan(n.flee ?? 0);
  });

  it('the fight chance: only the hot-tempered, capped', () => {
    expect(provokeFightChance(0.3, false, 0, 3)).toBe(0);
    expect(provokeFightChance(1, true, 5, 1)).toBeLessThanOrEqual(PROVOKE_FIGHT_MAX);
    expect(provokeFightChance(0.9, false, 0, 5)).toBeLessThan(provokeFightChance(0.9, false, 0, 3));
  });

  it('in the sim: with HERO_MAX already fighting you, a provoked hothead runs instead', () => {
    const sim = quiet(12);
    sim.wanted.setMinimum(3);
    sim.player.heading = 0;
    for (let i = 0; i < HERO_MAX; i++) {
      const h = sim.spawnPed(sim.px + 6 + i, sim.pz - 6, 'civ');
      sim.startFight(h, -1);
    }
    // someone who would square up
    let target: PedState | null = null;
    for (let i = 0; i < 400 && !target; i++) {
      const p = sim.spawnPed(sim.px, sim.pz + 2, 'civ');
      if (sim.persona(p).temper > 0.95 && !p.wild) target = p;
      else sim.peds.splice(sim.peds.indexOf(p), 1);
    }
    expect(target).not.toBeNull();
    const t = target!;
    t.brave = true;
    t.mode = 'idle';
    t.timer = 1e9;
    t.knowsYou = 1; // (the first wanted spell: keep the recognition scan out of it)
    sim.step(emptyInput(), 1 / 60);
    for (let k = 0; k < 3; k++) {
      sim.step({ ...emptyInput(), provoke: true }, 1 / 60);
      for (let i = 0; i < 30; i++) sim.step(emptyInput(), 1 / 60);
    }
    expect(t.mode).not.toBe('fight');
  });
});
