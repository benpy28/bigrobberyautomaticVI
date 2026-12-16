import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { fillTokens, fits, LinePicker, REPEAT_WINDOW, WILD_BOOST, type Moment, type Speaker } from '../src/systems/lines/pick';
import type { Bank, ExchangeBank } from '../src/systems/lines/types';

const man: Speaker = { name: 'Theo', sex: 'm', age: 'adult', job: 'barista', role: 'civ', temper: 0.5, warmth: 0.5 };
const nan: Speaker = { name: 'Dot', sex: 'f', age: 'old', job: 'retiree', role: 'civ', temper: 0.1, warmth: 0.9 };
const noon: Moment = { time: 'day', weather: 'clear', district: 'coral', districtName: 'Mission Flats', stars: 0, street: 'Cedar Street' };

const BANK: Bank = {
  greet: [
    { lines: ['Hello.', 'Hi there.'] },
    { when: { sex: 'f', age: 'old' }, lines: ['Good afternoon, young man.'] },
    { when: { time: 'night' }, lines: ['Out late?'] },
    { when: { job: ['barista', 'chef'] }, lines: ['Coffee?'] },
  ],
  hot: [{ when: { temper: 'hot' }, lines: ['Back off.'] }],
  wanted: [{ when: { minStars: 2, maxStars: 3 }, lines: ['You again.'] }],
  call: [{ lines: ['Police? Someone...'] }, { when: { crime: 'mugging' }, lines: ['He took my neighbour\'s wallet!'] }],
  many: [{ lines: Array.from({ length: 40 }, (_, i) => `Line ${i}.`) }],
  dupA: [{ lines: ['Same words.'] }],
  dupB: [{ lines: ['Same words.'] }],
  token: [{ lines: ['I am {name}, on {street} in {district}.'] }],
};

describe('fits (When filters)', () => {
  it('matches sex, age, job, time, temper, stars and crime', () => {
    expect(fits({ sex: 'f', age: 'old' }, nan, noon)).toBe(true);
    expect(fits({ sex: 'f', age: 'old' }, man, noon)).toBe(false);
    expect(fits({ job: ['barista', 'chef'] }, man, noon)).toBe(true);
    expect(fits({ job: 'chef' }, man, noon)).toBe(false);
    expect(fits({ time: 'night' }, man, noon)).toBe(false);
    expect(fits({ temper: 'hot' }, man, noon)).toBe(false);
    expect(fits({ temper: 'calm' }, nan, noon)).toBe(true);
    expect(fits({ warmth: 'warm' }, nan, noon)).toBe(true);
    expect(fits({ minStars: 2 }, man, { ...noon, stars: 1 })).toBe(false);
    expect(fits({ minStars: 2, maxStars: 3 }, man, { ...noon, stars: 3 })).toBe(true);
    expect(fits({ crime: 'mugging' }, man, noon)).toBe(false); // no crime in the moment
    expect(fits({ crime: ['mugging', 'robbery'] }, man, { ...noon, crime: 'robbery' })).toBe(true);
    expect(fits(undefined, man, noon)).toBe(true);
  });
});

describe('LinePicker', () => {
  it('only picks lines whose set fits the speaker and the moment', () => {
    const p = new LinePicker([BANK], {}, new Rng(1));
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(p.pick('greet', man, noon, i * 2000)!);
    expect(seen).toEqual(new Set(['Hello.', 'Hi there.', 'Coffee?']));
    const old = new Set<string>();
    for (let i = 0; i < 200; i++) old.add(p.pick('greet', nan, noon, i * 2000)!);
    expect(old.has('Good afternoon, young man.')).toBe(true);
    expect(old.has('Coffee?')).toBe(false);
    expect(p.pick('hot', man, noon, 0)).toBeNull();
    expect(p.pick('missing', man, noon, 0)).toBeNull();
    expect(p.pick('wanted', man, { ...noon, stars: 2 }, 0)).toBe('You again.');
  });

  it('never repeats a line within the window while others are fresh (long run)', () => {
    const p = new LinePicker([BANK], {}, new Rng(7));
    const used = new Map<string, number>();
    // a line every 20 s for 3 hours: 40 lines cover 800 s < REPEAT_WINDOW, so some repeats must come, but
    // only after the least recently used order; with a 15-minute window and 45 lines per 15 minutes...
    for (let t = 0; t < 3 * 3600; t += 25) {
      const l = p.pick('many', man, noon, t)!;
      const last = used.get(l);
      // 40 lines at one per 25 s span 1000 s >= the window: nothing comes back early
      if (last !== undefined) expect(t - last).toBeGreaterThanOrEqual(REPEAT_WINDOW);
      used.set(l, t);
    }
    expect(used.size).toBe(40);
  });

  it('falls back to the least recently used line when every one was used lately', () => {
    const p = new LinePicker([BANK], {}, new Rng(3));
    const order: string[] = [];
    for (let i = 0; i < 40; i++) order.push(p.pick('many', man, noon, i)!);
    expect(new Set(order).size).toBe(40);
    // all used within the window: the oldest comes back first, then the next oldest
    expect(p.pick('many', man, noon, 100)).toBe(order[0]);
    expect(p.pick('many', man, noon, 101)).toBe(order[1]);
  });

  it('the same text under two keys is one line (no repeat through the other key)', () => {
    const p = new LinePicker([BANK], {}, new Rng(3));
    expect(p.pick('dupA', man, noon, 0)).toBe('Same words.');
    expect(p.pick('dupB', man, noon, 10)).toBe('Same words.'); // LRU: it's the only line
    expect(p.size).toBeLessThan(Object.values(BANK).flat().reduce((n, s) => n + s.lines.length, 0));
  });

  it('fills tokens, and drops {street} with the word before it when there is none', () => {
    const p = new LinePicker([BANK], {}, new Rng(3));
    expect(p.pick('token', man, noon, 0)).toBe('I am Theo, on Cedar Street in Mission Flats.');
    expect(fillTokens('I am {name}, on {street} in {district}.', man, { ...noon, street: undefined })).toBe('I am Theo, in Mission Flats.');
    expect(fillTokens('Hey {other}, look.', man, noon, 'Dot')).toBe('Hey Dot, look.');
    expect(fillTokens('Hey, {other}.', man, noon)).toBe('Hey.');
    expect(fillTokens('Meet me at {street}.', man, { ...noon, street: undefined })).toBe('Meet me.');
  });

  it('a crime-tagged set only when the moment has that crime; a second key mixes its sets in', () => {
    const p = new LinePicker([BANK], {}, new Rng(4));
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) seen.add(p.pick('call', man, { ...noon, crime: 'mugging' }, i * 2000)!);
    expect(seen.has('He took my neighbour\'s wallet!')).toBe(true);
    for (let i = 0; i < 30; i++) expect(p.pick('call', man, { ...noon, crime: 'shooting' }, 1e6 + i * 2000)).toBe('Police? Someone...');
    const mix = new Set<string>();
    for (let i = 0; i < 80; i++) mix.add(p.pick('dupA', man, noon, 1e7 + i * 2000, undefined, 'token')!);
    expect(mix.size).toBe(2);
  });

  it("a wildcard's own sets win for a wildcard", () => {
    const bank: Bank = { greet: [{ lines: Array.from({ length: 10 }, (_, i) => `Plain ${i}`) }, { when: { job: 'wildcard' }, lines: ['WILD'] }] };
    const p = new LinePicker([bank], {}, new Rng(5), 0);
    const wild: Speaker = { ...man, job: 'wildcard' };
    let w = 0;
    for (let i = 0; i < 400; i++) if (p.pick('greet', wild, noon, i) === 'WILD') w++;
    expect(WILD_BOOST).toBeGreaterThan(10);
    expect(w).toBeGreaterThan(300);
    for (let i = 0; i < 100; i++) expect(p.pick('greet', man, noon, i)).not.toBe('WILD');
  });

  it('is deterministic for a seed', () => {
    const run = () => {
      const p = new LinePicker([BANK], {}, new Rng(99));
      return Array.from({ length: 50 }, (_, i) => p.pick(i % 2 ? 'many' : 'greet', i % 3 ? man : nan, noon, i * 7));
    };
    expect(run()).toEqual(run());
  });

  it('exchanges: filters on both speakers, swaps who starts if only that fits, plays turns in order', () => {
    const ex: ExchangeBank = {
      oldTimers: [{
        when: { age: 'old' }, whenB: { age: 'adult' },
        turns: [{ who: 'a', t: 'Morning, {other}.' }, { who: 'b', t: 'Morning, {other}. Cold one.' }, { who: 'a', t: 'Always is.' }],
      }],
    };
    const p = new LinePicker([], ex, new Rng(1));
    const fwd = p.pickExchange('oldTimers', nan, man, noon, 0)!;
    expect(fwd.turns.map((t) => t.who)).toEqual([0, 1, 0]);
    expect(fwd.turns[0].text).toBe('Morning, Theo.');
    expect(fwd.turns[1].text).toBe('Morning, Dot. Cold one.');
    // the other way round: the old woman (b here) still speaks the old person's turns
    const back = p.pickExchange('oldTimers', man, nan, noon, 5000)!;
    expect(back.turns.map((t) => t.who)).toEqual([1, 0, 1]);
    expect(back.turns[0].text).toBe('Morning, Theo.');
    expect(p.pickExchange('oldTimers', man, man, noon, 0)).toBeNull();
    expect(p.pickExchange('nope', man, nan, noon, 0)).toBeNull();
  });
});
