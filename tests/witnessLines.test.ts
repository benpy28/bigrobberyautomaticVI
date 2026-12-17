/**
 * Witness memory and the detailed lines it drives (systems/witnessMemory.ts, lines/tokens.ts,
 * talkRun.ts): the last survivor of a store shoot-up talks about it (and names the dead), a drift in a
 * chase gets a "did you see that" shout with no T / G, a caller describes the car, lines with a token
 * that can't be filled are skipped, and it is all deterministic.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { emptyInput } from '../src/core/input';
import { Simulation } from '../src/game/simulation';
import type { PedState } from '../src/ai/peds';
import { LinePicker, type Moment, type Speaker } from '../src/systems/lines/pick';
import { availMask, carName, colourName, fillDetail, headingPhrase, plateOf, tokenMask } from '../src/systems/lines/tokens';
import { BANKS, EXCHANGES } from '../src/systems/lines';
import { KEYS } from '../src/systems/lines/keys';
import { FRESH, markShouted, shoutKeyOf, talkKeyOf, WitnessMemory } from '../src/systems/witnessMemory';
import { weaponIndex } from '../src/player/player';

const sp: Speaker = { name: 'Ana', sex: 'f', age: 'adult', role: 'civ', temper: 0.5, warmth: 0.5 };
const mo = (tok?: Moment['tok']): Moment => ({ time: 'day', weather: 'clear', district: 'downtown', districtName: 'Downtown', stars: 0, tok });

/** The subtitle now (a function, so TS doesn't narrow it after `sim.speech = null`). */
const cur = (sim: Simulation) => sim.speech;

type HitPed = (p: PedState, amount: number, kx: number, kz: number, part?: 'head' | 'torso' | 'arm' | 'leg') => void;

function quietSim(seed = 21): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

/** Five people in a store; you kill four of them. Returns the survivor and the dead's names. */
function storeShootUp(seed = 21) {
  const sim = quietSim(seed);
  const loc = sim.locations.find((l) => l.kind === 'store' && l.building.clerk)!;
  const c = loc.building.clerk!;
  const b = sim.city.buildingAt(c.x, c.z);
  // spots inside the same building near the clerk
  const spots: { x: number; z: number }[] = [];
  for (let dx = -4; dx <= 4 && spots.length < 6; dx += 1.5) for (let dz = -4; dz <= 4 && spots.length < 6; dz += 1.5) {
    const x = c.x + dx;
    const z = c.z + dz;
    if (Math.hypot(dx, dz) > 1.2 && sim.city.buildingAt(x, z) === b) spots.push({ x, z });
  }
  expect(spots.length).toBeGreaterThanOrEqual(6);
  sim.player.x = spots[0].x;
  sim.player.z = spots[0].z;
  sim.player.weapon = weaponIndex('pistol');
  const people = spots.slice(1, 6).map((s) => {
    const p = sim.spawnPed(s.x, s.z, 'civ');
    p.mode = 'idle';
    p.timer = 99;
    p.armed = false;
    p.brave = false;
    return p;
  });
  sim.step(emptyInput(), 1 / 60);
  const hit = (sim as unknown as { hitPed: HitPed }).hitPed.bind(sim);
  const dead = people.slice(0, 4);
  const names = dead.map((p) => sim.persona(p).name);
  for (const p of dead) hit(p, 999, 0, 0, 'torso');
  const survivor = people[4];
  return { sim, survivor, names, building: b };
}

describe('tokens', () => {
  it('car names, colours, plates, headings', () => {
    expect(carName('Movemaster 16')).toBe('Movemaster');
    expect(carName('Bel Rosa 58')).toBe('Bel Rosa');
    expect(carName('Zippa GTi')).toBe('Zippa GTi');
    expect(colourName(0xffffff)).toBe('white');
    expect(colourName(0x111111)).toBe('black');
    expect(colourName(0xff3b5c)).toBe('red');
    expect(colourName(0x3a5a8c)).toBe('blue');
    expect(colourName(0x6f7b85)).toBe('grey');
    expect(plateOf(7)).toMatch(/^\d-[A-Z]-[A-Z]$/);
    expect(plateOf(7)).toBe(plateOf(7));
    expect(headingPhrase(0, 0, 0, 10, 2000)).toBe('north');
    expect(headingPhrase(0, 0, -10, 0, 2000)).toBe('west');
    expect(headingPhrase(900, 0, 10, 0, 1100)).toBe('towards the water');
    expect(headingPhrase(-800, 0, 10, 0, 2000)).toBe('towards downtown');
    expect(headingPhrase(0, 0, 0.2, 0, 2000)).toBeUndefined();
    expect(fillDetail('a {colour} {car}', { colour: 'orange', car: 'Hauler' })).toBe('An orange Hauler');
    expect(fillDetail('Yes. {colour} {car}!', { colour: 'white', car: 'Hauler' })).toBe('Yes. White Hauler!');
  });

  it('a line whose token cannot be filled is skipped', () => {
    const bank = { shoutCarTheft: [{ lines: ['Hey, the {colour} {car}!', 'Stop, thief!'] }] };
    const pk = new LinePicker([bank], {}, new Rng(3), 0);
    for (let i = 0; i < 30; i++) expect(pk.pick('shoutCarTheft', sp, mo(), i)).toBe('Stop, thief!');
    // with both tokens both come up, filled
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) seen.add(pk.pick('shoutCarTheft', sp, mo({ car: 'Movemaster', colour: 'white' }), i)!);
    expect(seen.has('Hey, the white Movemaster!')).toBe(true);
    // half the tokens is still not enough
    for (let i = 0; i < 30; i++) expect(pk.pick('shoutCarTheft', sp, mo({ car: 'Movemaster' }), i)).toBe('Stop, thief!');
    // nothing fits at all: null (the caller falls back)
    const only = new LinePicker([{ chaseNarrate: [{ lines: ['{car}!'] }] }], {}, new Rng(1), 0);
    expect(only.pick('chaseNarrate', sp, mo(), 0)).toBeNull();
    expect(tokenMask('x {victim} {count}') & availMask({ victim: 'Rosa' })).not.toBe(tokenMask('x {victim} {count}'));
  });

  it('every new key has at least 15 lines, and lines without tokens where a token may be missing', () => {
    const count = new Map<string, number>();
    const plain = new Map<string, number>();
    for (const b of BANKS) for (const k of Object.keys(b)) for (const s of b[k]) for (const t of s.lines) {
      count.set(k, (count.get(k) ?? 0) + 1);
      if (!tokenMask(t)) plain.set(k, (plain.get(k) ?? 0) + 1);
    }
    const start = Object.keys(KEYS).indexOf('survivorMany');
    const added = Object.keys(KEYS).slice(start);
    expect(added.length).toBeGreaterThan(40);
    for (const k of added) expect(count.get(k) ?? 0, k).toBeGreaterThanOrEqual(15);
    // keys said whatever the details: some plain lines too
    for (const k of added) if (!['witnessCallCar', 'copDropWeapon'].includes(k)) expect(plain.get(k) ?? 0, k).toBeGreaterThan(0);
    for (const t of ['afterShootout', 'afterChase', 'afterCarTheft']) expect(EXCHANGES[t].length, t).toBeGreaterThanOrEqual(15);
  });
});

describe('witness memory (pure)', () => {
  it('a shoot-up counts up per place; T and shouts follow what they saw', () => {
    const mem = new WitnessMemory();
    for (let i = 0; i < 3; i++) mem.violence(1, 10 + i, 'kill', 5, 0, 0, `V${i}`, false, 'the corner store', 'pistol');
    const m = mem.get(1, 20)!;
    expect(m.kills).toBe(3);
    expect(m.victim).toBe('V2');
    expect(talkKeyOf(m, 30, { clerk: false, inPlace: true, stars: 3, wild: false })).toBe('survivorMany');
    // another place: a new spree
    mem.violence(1, 40, 'kill', 9, 0, 0, 'W', false, 'the diner', '');
    expect(mem.get(1, 40)!.kills).toBe(1);
    expect(talkKeyOf(mem.get(1, 40)!, 50, { clerk: false, inPlace: true, stars: 3, wild: false })).toBe('survivorFew');
    // the moment: a shout, once
    const k = shoutKeyOf(m, 41, { d: 10, driving: false, gunOut: false, sameBuilding: true });
    expect(k).toBe('shoutKilled');
    markShouted(m, k!, 41);
    expect(shoutKeyOf(m, 42, { d: 10, driving: false, gunOut: false, sameBuilding: true })).toBeNull();
    // you walk off: they cry for help; later they know you
    expect(shoutKeyOf(m, 40 + FRESH + 5, { d: 20, driving: false, gunOut: false, sameBuilding: false })).toBe('survivorCryOut');
    markShouted(m, 'survivorCryOut', 55);
    expect(shoutKeyOf(m, 300, { d: 10, driving: false, gunOut: false, sameBuilding: false })).toBe('shoutYouKilled');
  });

  it('is bounded', () => {
    const mem = new WitnessMemory();
    for (let i = 0; i < 1000; i++) mem.touch(i, i);
    expect(mem.size).toBeLessThanOrEqual(256);
    expect(mem.get(999, 1000)).toBeDefined();
    expect(mem.get(0, 1000)).toBeUndefined();
  });
});

describe('in the game', () => {
  it('the last survivor of a store shoot-up talks about it (survivorMany) and names the dead', () => {
    const { sim, survivor, names } = storeShootUp();
    expect(names.length).toBe(4);
    expect(survivor.alive).toBe(true);
    const texts: string[] = [];
    for (let i = 0; i < 40; i++) {
      survivor.mode = 'idle';
      survivor.timer = 99;
      survivor.x = sim.player.x + Math.sin(0.3) * 1.5;
      survivor.z = sim.player.z + Math.cos(0.3) * 1.5;
      sim.player.heading = 0.3;
      sim.speech = null;
      sim.step({ ...emptyInput(), talk: true }, 1 / 60);
      expect(cur(sim)?.key).toBe('survivorMany');
      texts.push(cur(sim)!.text);
      for (let j = 0; j < 30; j++) sim.step(emptyInput(), 1 / 60);
    }
    for (const t of texts) expect(t).not.toMatch(/[{}]/);
    // a line naming the dead names one of the four you killed; the count is "four"
    expect(texts.some((t) => names.some((n) => t.includes(n)))).toBe(true);
    const counted = texts.filter((t) => /people/.test(t) && /\b(four|three|five)\b/.test(t));
    for (const t of counted) expect(t).toMatch(/\bfour\b/);
  });

  it('provoking the survivor is about it too', () => {
    const { sim, survivor } = storeShootUp(22);
    survivor.x = sim.player.x;
    survivor.z = sim.player.z + 1.5;
    survivor.mode = 'idle';
    sim.player.heading = 0;
    sim.speech = null;
    sim.step({ ...emptyInput(), provoke: true }, 1 / 60);
    expect(cur(sim)?.key).toBe('provokeSurvivor');
  });

  it('a drift in a pursuit gets an unprompted "did you see that" (no T / G)', () => {
    const sim = quietSim(31);
    const n = sim.city.traffic.nodes[Math.floor(sim.city.traffic.nodes.length / 2)];
    const car = sim.spawnVehicle('muscle', n.x, n.z, 0, 0xffffff);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    sim.player.x = car.x;
    sim.player.z = car.z;
    sim.wanted.stars = 2;
    const w = sim.spawnPed(car.x + 18, car.z + 6, 'civ');
    w.mode = 'idle';
    w.timer = 999;
    sim.talk.ambientAt = 1e9;
    const keys: string[] = [];
    let last = -1;
    for (let i = 0; i < 60 * 3; i++) {
      // sliding sideways at speed (a drift), held in place so nothing else changes
      car.x = n.x;
      car.z = n.z;
      car.vx = 7;
      car.vz = 13;
      car.slip = 6;
      sim.player.x = car.x;
      sim.player.z = car.z;
      w.x = car.x + 18;
      w.z = car.z + 6;
      w.mode = 'idle';
      sim.wanted.stars = 2;
      sim.step(emptyInput(), 1 / 60);
      if (sim.speech && sim.speech.serial !== last) {
        last = sim.speech.serial;
        keys.push(sim.speech.key ?? '');
      }
    }
    expect(keys).toContain('stuntWow');
    expect(keys.filter((k) => k === 'stuntWow').length).toBe(1);
    const mem = sim.talk.memory.get(w.id, sim.time);
    expect(mem && mem.stuntAt > 0).toBe(true);
  });

  it('a witness phoning in a car theft names the car kind and colour', () => {
    const sim = quietSim(41);
    const car = sim.spawnVehicle('boxtruck', sim.player.x + 10, sim.player.z, 0, 0xffffff);
    const p = sim.spawnPed(sim.player.x + 4, sim.player.z, 'civ');
    // a caller on the phone about an incident with that car: stateKey picks witnessCallCar
    const inc = { id: 999, crime: 'carTheft' as const, x: car.x, z: car.z, time: sim.time, reported: false, vehicleId: car.id };
    sim.detection.incidents.set(inc.id, inc);
    sim.detection.witnesses.set(p.id, { pedId: p.id, incidents: [inc.id], awareness: 1, state: 'calling', callTimer: 99, callDuration: 99, heardOnly: false });
    p.mode = 'call';
    const texts: string[] = [];
    for (let i = 0; i < 12; i++) {
      p.talkAt = undefined;
      sim.speech = null;
      sim.talk.reactAt = 0;
      (sim.talk as unknown as { keyAt: Map<string, number> }).keyAt.clear();
      for (let j = 0; j < 30 && !cur(sim); j++) sim.step(emptyInput(), 1 / 60);
      const sp3 = cur(sim);
      if (sp3?.key === 'witnessCallCar') texts.push(sp3.text);
      sim.time += 60;
    }
    expect(texts.length).toBeGreaterThan(4);
    for (const t of texts) {
      expect(t).toContain('Movemaster');
      expect(t.toLowerCase()).toContain('white');
    }
  });

  it('a police radio in a chase gives your car', () => {
    const sim = quietSim(51);
    const car = sim.spawnVehicle('sedan', sim.player.x, sim.player.z, 0, 0x3a5a8c);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    sim.wanted.stars = 2;
    const sp2: Speaker = sim.talk.driverSpeaker(car.id);
    const seen: string[] = [];
    for (let i = 0; i < 20; i++) {
      const tok = sim.talk.prepTokens(null, 'copRadioChase');
      const t = sim.talk.picker.pick('copRadioChase', { ...sp2, role: 'cop' }, { ...sim.talk.moment(car.x, car.z), tok }, sim.time + i * 1000);
      if (t) seen.push(t);
    }
    expect(seen.length).toBe(20);
    expect(seen.some((t) => t.includes('Cruisemaster') && t.toLowerCase().includes('blue'))).toBe(true);
    for (const t of seen) expect(t).not.toMatch(/[{}]|on foot/);
  });

  it('is deterministic: same seed, same lines', () => {
    const run = () => {
      const { sim, survivor } = storeShootUp(23);
      const out: string[] = [];
      for (let i = 0; i < 8; i++) {
        survivor.mode = 'idle';
        survivor.x = sim.player.x;
        survivor.z = sim.player.z + 1.5;
        sim.player.heading = 0;
        sim.speech = null;
        sim.step({ ...emptyInput(), talk: true }, 1 / 60);
        out.push(cur(sim)?.text ?? '');
        for (let j = 0; j < 60; j++) sim.step(emptyInput(), 1 / 60);
        const b = cur(sim);
        if (b && !out.includes(b.text)) out.push(`bark:${b.text}`);
      }
      return out;
    };
    expect(run()).toEqual(run());
  });
});
