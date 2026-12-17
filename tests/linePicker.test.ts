import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { fillTokens, fits, LinePicker, REPEAT_WINDOW, WILD_BOOST, type Moment, type Speaker } from '../src/systems/lines/pick';
import type { Bank, ExchangeBank } from '../src/systems/lines/types';
import { autoScore, biasFor, GOOD, QUALITY_BIAS, QUALITY_BIAS_START, qualityFactor, SESSION_FADE_END, SESSION_FULL, sessionBoost } from '../src/systems/lines/quality';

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

describe('quality: the better lines a little more often', () => {
  // 10 plain filler lines and 10 lines from a hand-tagged set (score >= GOOD)
  const plain = Array.from({ length: 10 }, (_, i) => `Hey ${i}.`);
  const good = Array.from({ length: 10 }, (_, i) => `Got a light? I don't smoke. I just like to ask, number ${i}.`);
  const bank: Bank = { greet: [{ lines: plain }, { tier: 'good', lines: good }] };
  const share = (bias: number, seed = 11) => {
    // window 0: no repeat memory, so this is the raw weighting
    const p = new LinePicker([bank], {}, new Rng(seed), 0);
    p.bias = bias;
    let g = 0;
    for (let i = 0; i < 4000; i++) if (good.includes(p.pick('greet', man, noon, i)!)) g++;
    return g / 4000;
  };

  it('scores: filler low, a line with a turn and a detail higher, a tagged set at least GOOD', () => {
    expect(autoScore('Hey.', undefined)).toBeLessThan(1);
    expect(autoScore('Murky.', undefined)).toBeLessThan(autoScore('Excuse me, is this the way to the park?', undefined));
    expect(autoScore('Have you seen a small brown dog? Answers to Biscuit. Doesn\'t actually answer.', undefined)).toBeGreaterThan(1.3);
    expect(autoScore('Nice walk. Bit stiff. Loosen the shoulders, my friend.', { job: 'wildcard' })).toBeGreaterThan(autoScore('Nice walk. Bit stiff. Loosen the shoulders, my friend.', undefined));
  });

  it('good lines come up measurably more often, never exclusively; bias 0 is the plain weighting', () => {
    const flat = share(0);
    const normal = share(QUALITY_BIAS);
    const start = share(QUALITY_BIAS_START);
    expect(flat).toBeGreaterThan(0.45);
    expect(flat).toBeLessThan(0.55);
    // slightly rigged: ~0.66 normally, ~0.8 at the session start
    expect(normal).toBeGreaterThan(flat + 0.08);
    expect(normal).toBeLessThan(0.75);
    expect(start).toBeGreaterThan(normal + 0.07);
    expect(start).toBeLessThan(0.9);
    expect(qualityFactor(GOOD, QUALITY_BIAS)).toBeLessThan(2);
  });

  it('the no-repeat window still holds: once the good lines are used the plain ones fill in', () => {
    const p = new LinePicker([bank], {}, new Rng(2));
    p.bias = QUALITY_BIAS_START;
    const used = new Map<string, number>();
    const order: string[] = [];
    for (let t = 0; t < 20 * 30; t += 30) {
      const l = p.pick('greet', man, noon, t)!;
      expect(used.has(l)).toBe(false);
      used.set(l, t);
      order.push(l);
    }
    expect(used.size).toBe(20);
    // the good ones lean to the front, but not all of them first
    const goodFirstHalf = order.slice(0, 10).filter((l) => good.includes(l)).length;
    expect(goodFirstHalf).toBeGreaterThan(5);
    expect(goodFirstHalf).toBeLessThan(10);
  });

  it('exchanges lean the same way', () => {
    const turns = (a: string, b: string) => [{ who: 'a' as const, t: a }, { who: 'b' as const, t: b }];
    const ex: ExchangeBank = { smalltalk: [{ turns: turns('Hi.', 'Hi.') }, { tier: 'good', turns: turns('You hear that?', 'Hear what?') }] };
    const count = (bias: number) => {
      const p = new LinePicker([], ex, new Rng(5), 0);
      p.bias = bias;
      let g = 0;
      for (let i = 0; i < 2000; i++) if (p.pickExchange('smalltalk', man, nan, noon, i)!.turns[0].text === 'You hear that?') g++;
      return g / 2000;
    };
    expect(count(0)).toBeLessThan(0.56);
    expect(count(QUALITY_BIAS)).toBeGreaterThan(count(0) + 0.08);
    expect(count(QUALITY_BIAS)).toBeLessThan(0.9);
  });

  it('session start: full boost, then a smooth fade to none', () => {
    expect(sessionBoost(0)).toBe(1);
    expect(sessionBoost(SESSION_FULL)).toBe(1);
    expect(sessionBoost(SESSION_FADE_END)).toBe(0);
    expect(sessionBoost(3600)).toBe(0);
    const mid = sessionBoost((SESSION_FULL + SESSION_FADE_END) / 2);
    expect(mid).toBeCloseTo(0.5, 5);
    let prev = 1;
    for (let t = 0; t <= SESSION_FADE_END + 10; t += 5) {
      const b = sessionBoost(t);
      expect(b).toBeLessThanOrEqual(prev + 1e-12);
      // no jump bigger than a few percent per 5 s
      expect(prev - b).toBeLessThan(0.05);
      prev = b;
    }
    expect(biasFor(1)).toBe(QUALITY_BIAS_START);
    expect(biasFor(0)).toBe(QUALITY_BIAS);
  });
});
