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
import { callsFamily, copKnowsYou, FLED_GAP, FRESH, hideNoticed, markShouted, provokeKeyOf, shoutKeyOf, talkKeyOf, tipKeyOf, WitnessMemory, type Mem } from '../src/systems/witnessMemory';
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

  it('every witness key has at least 40 lines, and lines without tokens where a token may be missing', () => {
    const count = new Map<string, number>();
    const plain = new Map<string, number>();
    for (const b of BANKS) for (const k of Object.keys(b)) for (const s of b[k]) for (const t of s.lines) {
      count.set(k, (count.get(k) ?? 0) + 1);
      if (!tokenMask(t)) plain.set(k, (plain.get(k) ?? 0) + 1);
    }
    const start = Object.keys(KEYS).indexOf('survivorMany');
    const added = Object.keys(KEYS).slice(start);
    expect(added.length).toBeGreaterThan(40);
    for (const k of added) expect(count.get(k) ?? 0, k).toBeGreaterThanOrEqual(40);
    // the ones heard most: a hundred or more
    for (const k of ['stuntWow', 'chaseNarrate', 'shoutKilled', 'survivorMany', 'shoutRecognise', 'witnessCallCar', 'copRadioChase']) expect(count.get(k) ?? 0, k).toBeGreaterThanOrEqual(100);
    // keys said whatever the details: some plain lines too
    for (const k of added) if (!['witnessCallCar', 'copDropWeapon'].includes(k)) expect(plain.get(k) ?? 0, k).toBeGreaterThan(0);
    for (const t of ['afterShootout', 'afterChase', 'afterCarTheft']) expect(EXCHANGES[t].length, t).toBeGreaterThanOrEqual(60);
    for (const t of ['afterRobbery', 'afterRunOver', 'afterBlast', 'afterCopKilled']) expect(EXCHANGES[t].length, t).toBeGreaterThanOrEqual(30);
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

// ---------------------------------------------------------------------------------------------------------
// New situations: calling to family, shots with nobody hit, a mugging / cash machine / pickpocketing seen,
// running past, hiding, arrest and death watched, a stolen car crashed where it was taken, bystanders and
// the search, a parked car smashed, a car on fire, an officer who knows your face.

/** A fresh memory record for pure tests. */
function mem(id = 7, now = 100): { m: Mem; w: WitnessMemory } {
  const w = new WitnessMemory();
  return { m: w.touch(id, now), w };
}
const ctx = (d = 10, outdoors = false) => ({ d, driving: false, gunOut: false, sameBuilding: false, outdoors });
const who = (stars = 0) => ({ clerk: false, inPlace: false, stars, wild: false });

describe('new situations (pure)', () => {
  it('shots with nobody hit: a shout once, then T; a hit or a killing has its own shout', () => {
    const { m } = mem();
    m.shotsAt = 100;
    expect(shoutKeyOf(m, 101, ctx())).toBe('shoutShotsFired');
    markShouted(m, 'shoutShotsFired', 101);
    expect(shoutKeyOf(m, 102, ctx())).toBeNull();
    expect(talkKeyOf(m, 160, who())).toBe('talkSawShots');
    expect(provokeKeyOf(m, 160)).toBe('provokeWitness');
    // shots and a killing in the same moment: the killing
    const { m: k } = mem(8);
    k.shotsAt = 100;
    k.killAt = 100;
    k.kills = 1;
    expect(shoutKeyOf(k, 101, ctx())).toBe('shoutKilled');
  });

  it('some people outdoors call to their own people instead (a fixed share, by person)', () => {
    let fam = 0;
    for (let id = 0; id < 400; id++) {
      const { m } = mem(id);
      m.killAt = 100;
      m.kills = 1;
      const k = shoutKeyOf(m, 101, ctx(15, true));
      expect(k === 'shoutFamily').toBe(callsFamily(m, 100));
      if (k === 'shoutFamily') fam++;
      // indoors or right by you: never
      expect(shoutKeyOf(m, 101, ctx(15, false))).toBe('shoutKilled');
      expect(shoutKeyOf(m, 101, ctx(5, true))).toBe('shoutKilled');
    }
    expect(fam).toBeGreaterThan(60);
    expect(fam).toBeLessThan(170);
  });

  it('a mugging, a cash-machine robbery, a pickpocketing, a smashed car seen', () => {
    const { m } = mem();
    m.sawMugAt = 100;
    expect(shoutKeyOf(m, 101, ctx())).toBe('shoutSawMugging');
    m.mugAtm = true;
    expect(shoutKeyOf(m, 101, ctx())).toBe('shoutSawAtm');
    expect(talkKeyOf(m, 200, who())).toBe('talkSawMugging');
    const { m: p } = mem(9);
    p.sawPickAt = 100;
    expect(shoutKeyOf(p, 101, ctx())).toBe('shoutSawPickpocket');
    expect(talkKeyOf(p, 200, who())).toBe('talkSawPickpocket');
    const { m: s } = mem(10);
    s.smashAt = 100;
    expect(shoutKeyOf(s, 101, ctx())).toBe('shoutSmashedCar');
    expect(talkKeyOf(s, 200, who())).toBe('talkSawSmash');
  });

  it('the car they saw you steal, crashed: its own shout (another car: a plain crash)', () => {
    const { m } = mem();
    m.carTheftAt = 100;
    m.car = 'Movemaster';
    m.plate = '7-K-Q';
    m.shoutedFor = 100;
    m.crashAt = 120;
    m.crashPlate = '7-K-Q';
    expect(shoutKeyOf(m, 121, ctx())).toBe('shoutCrashStolen');
    m.crashPlate = '1-A-B';
    expect(shoutKeyOf(m, 121, ctx())).toBe('shoutCrash');
  });

  it('you running past: once a minute per person', () => {
    const { m } = mem();
    m.fledAt = 100;
    expect(shoutKeyOf(m, 101, ctx())).toBe('shoutFleeingPast');
    markShouted(m, 'shoutFleeingPast', 101);
    m.fledAt = 110;
    expect(shoutKeyOf(m, 110.5, ctx())).toBeNull();
    m.fledAt = 101 + FLED_GAP + 1;
    expect(shoutKeyOf(m, 101 + FLED_GAP + 1.5, ctx())).toBe('shoutFleeingPast');
  });

  it('hiding: noticed only while wanted, still, unseen by the police and close; then T', () => {
    expect(hideNoticed(2, false, 5, 8)).toBe(true);
    expect(hideNoticed(0, false, 5, 8)).toBe(false);
    expect(hideNoticed(2, true, 5, 8)).toBe(false);
    expect(hideNoticed(2, false, 1, 8)).toBe(false);
    expect(hideNoticed(2, false, 5, 20)).toBe(false);
    const { m } = mem();
    markShouted(m, 'shoutHiding', 100);
    expect(talkKeyOf(m, 150, who(2))).toBe('talkSawHiding');
    expect(talkKeyOf(m, 150, who(0))).toBeNull();
  });

  it('the search: a witness tells the officer which way you went once; someone you helped covers', () => {
    const { m } = mem();
    m.fledAt = 100;
    expect(tipKeyOf(m, 130)).toBe('copLostTellWay');
    markShouted(m, 'copLostTellWay', 130);
    expect(tipKeyOf(m, 140)).toBeNull();
    // stale: nothing
    const { m: o } = mem(11);
    o.robbedAt = 100;
    expect(tipKeyOf(o, 100 + 10 * 60)).toBeNull();
    const { m: f } = mem(12);
    f.savedAt = 50;
    f.fledAt = 100;
    expect(tipKeyOf(f, 110)).toBe('copLostCover');
  });

  it('an officer who chased you knows your face later, once, at 0 stars, no disguise', () => {
    const { m } = mem();
    m.copSawAt = 100;
    expect(copKnowsYou(m, 300, 8, 0, false)).toBe(true);
    expect(copKnowsYou(m, 150, 8, 0, false)).toBe(false);
    expect(copKnowsYou(m, 300, 8, 1, false)).toBe(false);
    expect(copKnowsYou(m, 300, 8, 0, true)).toBe(false);
    expect(copKnowsYou(m, 300, 30, 0, false)).toBe(false);
    markShouted(m, 'copRecogniseYou', 300);
    expect(copKnowsYou(m, 400, 8, 0, false)).toBe(false);
  });
});

/** An outdoor spot (a junction) and its neighbourhood; the player stands there. */
function outdoors(sim: Simulation, i = 0.5): { x: number; z: number } {
  const nodes = sim.city.traffic.nodes;
  for (let k = 0; k < nodes.length; k++) {
    const n = nodes[(Math.floor(nodes.length * i) + k * 7) % nodes.length];
    let ok = true;
    for (const [dx, dz] of [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8], [5, 5]]) if (sim.city.buildingAt(n.x + dx, n.z + dz) >= 0) ok = false;
    if (ok) {
      sim.player.x = n.x;
      sim.player.z = n.z;
      return { x: n.x, z: n.z };
    }
  }
  throw new Error('no outdoor spot');
}

function idlePed(sim: Simulation, x: number, z: number, role: 'civ' | 'cop' = 'civ'): PedState {
  const p = sim.spawnPed(x, z, role);
  p.mode = 'idle';
  p.timer = 999;
  p.armed = false;
  p.brave = false;
  return p;
}

/** Steps `n` times (calling `each` before every step), collecting every new line's key. */
function listen(sim: Simulation, n: number, each: () => void = () => {}, input = emptyInput()): { keys: string[]; texts: string[] } {
  const keys: string[] = [];
  const texts: string[] = [];
  let last = sim.speech?.serial ?? -1;
  for (let i = 0; i < n; i++) {
    each();
    sim.step(input, 1 / 60);
    const sp4 = sim.speech;
    if (sp4 && sp4.serial !== last) {
      last = sp4.serial;
      keys.push(sp4.key ?? '');
      texts.push(sp4.text);
    }
  }
  return { keys, texts };
}

/** T to this person (put right in front of you): the key of what they say. */
function talkTo(sim: Simulation, p: PedState): string | undefined {
  p.mode = 'idle';
  p.timer = 99;
  p.x = sim.player.x + Math.sin(0.3) * 1.5;
  p.z = sim.player.z + Math.cos(0.3) * 1.5;
  p.talkAt = undefined;
  sim.player.heading = 0.3;
  sim.speech = null;
  sim.step({ ...emptyInput(), talk: true }, 1 / 60);
  return cur(sim)?.key;
}

const hold = (p: PedState, x: number, z: number) => () => {
  p.x = x;
  p.z = z;
  p.mode = 'idle';
  p.timer = 99;
};

describe('new situations (in the game)', () => {
  it('a shot fired with nobody hit: the people there shout about it, then talk about it', () => {
    const sim = quietSim(61);
    const o = outdoors(sim);
    sim.talk.ambientAt = 1e9;
    const w = idlePed(sim, o.x + 6, o.z + 3);
    sim.player.weapon = weaponIndex('pistol');
    sim.crime('gunfire');
    const { keys, texts } = listen(sim, 60 * 4, hold(w, o.x + 6, o.z + 3));
    expect(keys.some((k) => k === 'shoutShotsFired' || k === 'shoutFamily')).toBe(true);
    for (const t of texts) expect(t).not.toMatch(/[{}]/);
    expect(sim.talk.memory.get(w.id, sim.time)!.shotsAt).toBeGreaterThanOrEqual(0);
    sim.time += 30;
    expect(talkTo(sim, w)).toBe('talkSawShots');
  });

  it('a mugging seen: the bystander shouts it, and remembers it', () => {
    const sim = quietSim(62);
    const o = outdoors(sim, 0.3);
    sim.talk.ambientAt = 1e9;
    const v = idlePed(sim, o.x + 2, o.z);
    const w = idlePed(sim, o.x - 7, o.z + 4);
    sim.crime('mugging', o.x, o.z, { victims: [v.id] });
    // (the victim runs off: their own lines aren't what's tested here)
    v.x += 300;
    const { keys } = listen(sim, 60 * 4, hold(w, o.x - 7, o.z + 4));
    expect(keys).toContain('shoutSawMugging');
    sim.time += 60;
    expect(talkTo(sim, w)).toBe('talkSawMugging');
  });

  it('a robbery at a cash machine: "at the machine"', () => {
    const sim = quietSim(63);
    sim.talk.ambientAt = 1e9;
    const atm = sim.city.machines.find((mc) => mc.kind === 'atm')!;
    const b = sim.city.buildingAt(atm.x, atm.z);
    let spot: { x: number; z: number } | null = null;
    for (let dx = -5; dx <= 5 && !spot; dx += 1) for (let dz = -5; dz <= 5 && !spot; dz += 1) {
      if (Math.hypot(dx, dz) > 2.5 && sim.city.buildingAt(atm.x + dx, atm.z + dz) === b) spot = { x: atm.x + dx, z: atm.z + dz };
    }
    expect(spot).not.toBeNull();
    sim.player.x = atm.x;
    sim.player.z = atm.z;
    const v = idlePed(sim, atm.x, atm.z);
    const w = idlePed(sim, spot!.x, spot!.z);
    sim.crime('mugging', atm.x, atm.z, { victims: [v.id] });
    expect(sim.talk.memory.get(w.id, sim.time)?.mugAtm).toBe(true);
    v.x += 300;
    const { keys } = listen(sim, 60 * 4, hold(w, spot!.x, spot!.z));
    expect(keys).toContain('shoutSawAtm');
  });

  it('a pickpocketing seen, and a parked car smashed', () => {
    const sim = quietSim(64);
    const o = outdoors(sim, 0.7);
    sim.talk.ambientAt = 1e9;
    const w = idlePed(sim, o.x + 5, o.z - 5);
    sim.crime('theft', o.x, o.z);
    expect(listen(sim, 60 * 3, hold(w, o.x + 5, o.z - 5)).keys).toContain('shoutSawPickpocket');
    sim.time += 60;
    expect(talkTo(sim, w)).toBe('talkSawPickpocket');
    const sim2 = quietSim(65);
    const o2 = outdoors(sim2, 0.2);
    sim2.talk.ambientAt = 1e9;
    const car = sim2.spawnVehicle('sedan', o2.x + 3, o2.z, 0, 0xffffff);
    expect(car.driver).toBe('none');
    const w2 = idlePed(sim2, o2.x - 6, o2.z + 2);
    sim2.crime('vandalism', car.x, car.z);
    expect(listen(sim2, 60 * 3, hold(w2, o2.x - 6, o2.z + 2)).keys).toContain('shoutSmashedCar');
    sim2.time += 60;
    expect(talkTo(sim2, w2)).toBe('talkSawSmash');
  });

  it('running past people while wanted gets a shout', () => {
    const sim = quietSim(66);
    const o = outdoors(sim, 0.4);
    sim.talk.ambientAt = 1e9;
    sim.wanted.stars = 2;
    const w = idlePed(sim, o.x + 8, o.z);
    const run = { ...emptyInput(), moveZ: 1, sprint: true };
    const { keys } = listen(sim, 60 * 5, () => {
      sim.player.x = o.x;
      sim.player.z = o.z;
      sim.wanted.stars = 2;
      hold(w, o.x + 8, o.z)();
    }, run);
    expect(keys).toContain('shoutFleeingPast');
    expect(keys.filter((k) => k === 'shoutFleeingPast').length).toBe(1);
  });

  it('hiding: someone close notices, and T to them is about it', () => {
    const sim = quietSim(67);
    const o = outdoors(sim, 0.6);
    sim.talk.ambientAt = 1e9;
    sim.wanted.stars = 2;
    const w = idlePed(sim, o.x + 5, o.z + 2);
    const { keys } = listen(sim, 60 * 45, () => {
      // (no police come: they'd have eyes on you, and that's not hiding)
      for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
      sim.police.clear();
      sim.peds = sim.peds.filter((p) => p.role !== 'cop');
      sim.wanted.stars = 2;
      sim.liveFix = false;
      hold(w, o.x + 5, o.z + 2)();
    });
    expect(keys).toContain('shoutHiding');
    expect(talkTo(sim, w)).toBe('talkSawHiding');
  });

  it('a bystander tells the searching officer which way you went (and one you helped covers)', () => {
    for (const saved of [false, true]) {
      const sim = quietSim(68);
      const o = outdoors(sim, 0.45);
      sim.talk.ambientAt = 1e9;
      const w = idlePed(sim, o.x + 20, o.z);
      sim.talk.rememberAt('fled', w.x, w.z, 5);
      if (saved) sim.talk.noteSaved(w);
      sim.time += 5;
      const cop = idlePed(sim, o.x + 22, o.z, 'cop');
      const { keys } = listen(sim, 60 * 4, () => {
        sim.wanted.stars = 2;
        sim.liveFix = false;
        hold(w, o.x + 20, o.z)();
        cop.x = o.x + 22;
        cop.z = o.z;
        cop.heading = Math.PI / 2;
      });
      expect(keys).toContain(saved ? 'copLostCover' : 'copLostTellWay');
    }
  });

  it('a stolen car crashed where it was taken gets its own shout', () => {
    const sim = quietSim(69);
    const o = outdoors(sim, 0.55);
    sim.talk.ambientAt = 1e9;
    const car = sim.spawnVehicle('sedan', o.x + 3, o.z, 0, 0x3a5a8c);
    const w = idlePed(sim, o.x - 8, o.z + 3);
    sim.talk.rememberAt('carTheft', car.x, car.z, 30, car.id);
    const a = listen(sim, 60 * 3, hold(w, o.x - 8, o.z + 3));
    expect(a.keys).toContain('shoutCarTheft');
    sim.time += 20;
    w.talkAt = undefined;
    sim.talk.reactAt = 0;
    sim.talk.rememberAt('crash', car.x, car.z, 30, car.id);
    const b = listen(sim, 60 * 3, hold(w, o.x - 8, o.z + 3));
    expect(b.keys).toContain('shoutCrashStolen');
    const t = b.texts[b.keys.indexOf('shoutCrashStolen')];
    expect(t).not.toMatch(/[{}]/);
  });

  it('a car on fire gets shouted about', () => {
    const sim = quietSim(70);
    const o = outdoors(sim, 0.35);
    sim.talk.ambientAt = 1e9;
    const car = sim.spawnVehicle('sedan', o.x + 6, o.z, 0, 0xffffff);
    const w = idlePed(sim, o.x + 3, o.z + 5);
    const { keys } = listen(sim, 60 * 4, () => {
      car.health = car.spec.maxHealth * 0.1;
      car.burning = 1;
      hold(w, o.x + 3, o.z + 5)();
    });
    expect(keys).toContain('shoutBurningCar');
  });

  it('an officer who chased you knows you at 0 stars', () => {
    const sim = quietSim(71);
    const o = outdoors(sim, 0.65);
    sim.talk.ambientAt = 1e9;
    const cop = idlePed(sim, o.x + 6, o.z, 'cop');
    sim.talk.memory.touch(cop.id, sim.time).copSawAt = sim.time - 300;
    const { keys } = listen(sim, 60 * 3, () => {
      cop.x = o.x + 6;
      cop.z = o.z;
    });
    expect(keys).toContain('copRecogniseYou');
    expect(keys.filter((k) => k === 'copRecogniseYou').length).toBe(1);
  });

  it('dying or being arrested in front of people: a bystander says something', () => {
    const sim = quietSim(72);
    const o = outdoors(sim, 0.25);
    const w = idlePed(sim, o.x + 6, o.z + 4);
    sim.player.health = -50;
    const a = listen(sim, 60 * 3, hold(w, o.x + 6, o.z + 4));
    expect(a.keys).toContain('shoutPlayerDied');
    const sim2 = quietSim(73);
    const o2 = outdoors(sim2, 0.75);
    const w2 = idlePed(sim2, o2.x + 6, o2.z + 4);
    sim2.step(emptyInput(), 1 / 60);
    // (the arrest itself is tested elsewhere: here, its event)
    sim2.death = { kind: 'cuffed', timer: 4 };
    sim2.bus.emit('playerBusted', {});
    const b = listen(sim2, 60 * 3.5, hold(w2, o2.x + 6, o2.z + 4));
    expect(b.keys).toContain('shoutArrested');
  });

  it('two witnesses talk about the robbery, the run-down, the blast, the officer killed', () => {
    const sim = quietSim(74);
    const o = outdoors(sim, 0.5);
    const a = idlePed(sim, o.x + 2, o.z);
    const b = idlePed(sim, o.x + 3, o.z);
    const now = sim.time;
    const cases: [string, (m: Mem) => void][] = [
      ['afterRobbery', (m) => { m.robbedAt = now; m.place = 'the corner store'; }],
      ['afterRunOver', (m) => { m.runOverAt = now; }],
      ['afterBlast', (m) => { m.blastAt = now; }],
      ['afterCopKilled', (m) => { m.kills = 1; m.killAt = m.copKillAt = now; m.victim = 'Diaz'; }],
    ];
    for (const [topic, set] of cases) {
      sim.talk.memory.clear();
      set(sim.talk.memory.touch(a.id, now));
      const seen = new Set<string>();
      for (let i = 0; i < 30; i++) seen.add(sim.talk.topicFor(a, b, 'civ'));
      expect(seen.has(topic), topic).toBe(true);
      const sa = sim.talk.speakerOf(a);
      const tok = sim.talk.prepTokens(a, topic);
      const ex = sim.talk.picker.pickExchange(topic, sa, sim.talk.speakerOf(b), { ...sim.talk.moment(a.x, a.z), tok }, sim.time);
      expect(ex, topic).not.toBeNull();
      for (const t of ex!.turns) expect(t.text).not.toMatch(/[{}]/);
    }
  });

  it('is deterministic for the new situations too', () => {
    const run = () => {
      const sim = quietSim(75);
      const o = outdoors(sim);
      sim.talk.ambientAt = 1e9;
      const w = idlePed(sim, o.x + 6, o.z + 3);
      const v = idlePed(sim, o.x + 2, o.z);
      sim.crime('gunfire');
      const a = listen(sim, 60 * 3, hold(w, o.x + 6, o.z + 3));
      sim.time += 20;
      sim.crime('mugging', o.x, o.z, { victims: [v.id] });
      const b = listen(sim, 60 * 3, hold(w, o.x + 6, o.z + 3));
      return [...a.texts, ...b.texts];
    };
    const r = run();
    expect(r.length).toBeGreaterThan(0);
    expect(run()).toEqual(r);
  });
});
