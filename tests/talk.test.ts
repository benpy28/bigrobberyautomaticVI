/**
 * Talk in the game (talkRun.ts) with a small fixture bank: which key each situation asks for, the one
 * subtitle and its priorities, unprompted barks and their gaps, overheard NPC-to-NPC talk turn by turn,
 * and a long walk through the city that produces talk without spam.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { emptyInput } from '../src/core/input';
import { Simulation } from '../src/game/simulation';
import { ARCHETYPES, provoke, talkTo, type Persona, type TalkContext } from '../src/systems/dialogue';
import { KEYS, TOPICS } from '../src/systems/lines/keys';
import type { Bank, ExchangeBank } from '../src/systems/lines/types';
import { KEY_GAP, PRIO, REACT_GAP, TalkRun } from '../src/game/talkRun';
import { QUALITY_BIAS, QUALITY_BIAS_START, SESSION_FADE_END, SESSION_FULL } from '../src/systems/lines/quality';
import { talkSummary, talkWalk } from './helpers/talkWalk';

/** Every key: three lines naming the key, so a test can see which key was asked for. */
const FIX: Bank = Object.fromEntries(Object.keys(KEYS).map((k) => [k, [{ lines: [`[${k}] one.`, `[${k}] two.`, `[${k}] three.`] }]]));
const FIX_EX: ExchangeBank = Object.fromEntries(Object.keys(TOPICS).map((t) => [t, [{ turns: [{ who: 'a' as const, t: `<${t}> a1` }, { who: 'b' as const, t: `<${t}> b1` }, { who: 'a' as const, t: `<${t}> a2` }] }]]));

const base: TalkContext = {
  hour: 14, district: 'coral', talks: 0, provokes: 0, wanted: 0, notorious: false, gunOut: false,
  hurt: false, tired: false, hungry: false, role: 'civ', armed: false, brave: false,
};
const per = (job = 'barista', temper = 0.5, warmth = 0.6): Persona => ({ name: 'Ana', archetype: ARCHETYPES.find((a) => a.id === job)!, temper, warmth, sex: 1, years: 34, age: 'adult', job: job as Persona['job'] });

describe('talkTo asks the right key for the situation', () => {
  const key = (c: Partial<TalkContext>, p = per()) => talkTo(p, { ...base, ...c }, new Rng(1)).key;
  it('situations about them and you', () => {
    expect(key({ downed: true })).toBe('downed');
    expect(key({ hurtByYou: true })).toBe('hurtByYou');
    expect(key({ hurtByYou: true, hurtByYouLimb: true })).toBe('hurtByYouLimb');
    expect(key({ hurtByYou: true, gunOut: true })).toBe('pleadForLife');
    expect(key({ gunOut: true })).toBe('seeGun');
    expect(key({ gunOut: true, aiming: true })).toBe('gunPointed');
    expect(key({ hurtOther: true })).toBe('hurtOther');
    expect(key({ swimming: true })).toBe('youSwimming');
    expect(key({})).toBe('greet');
    expect(key({}, per('barista', 0.5, 0.1))).toBe('brushOff');
    expect(key({ talks: 2 })).toMatch(/^(smalltalk|district|weather|tip)$/);
    const w = new Set<string>();
    for (let i = 0; i < 40; i++) w.add(talkTo(per(), { ...base, wanted: 4 }, new Rng(i)).key);
    expect(w.has('knownWantedHigh')).toBe(true);
    expect(w.has('knownWanted')).toBe(false);
  });
  it('roles', () => {
    expect(key({ role: 'cop' })).toBe('copChat');
    expect(key({ role: 'cop', wanted: 2 })).toBe('copWanted');
    expect(key({ role: 'cop', wanted: 2, gunOut: true })).toBe('copWantedArmed');
    expect(key({ role: 'gang' })).toBe('gangTalk');
    expect(key({ role: 'clerk' })).toBe('clerkWelcome');
    expect(key({ role: 'clerk', talks: 1 })).toBe('clerkTalk');
    expect(key({ role: 'clerk', gunOut: true })).toBe('clerkGunOut');
    expect(provoke(per(), { ...base, role: 'cop', provokes: 2 }, new Rng(1)).key).toBe('copArrest');
    expect(provoke(per(), base, new Rng(1)).youKey).toBe('youProvoke1');
  });
  it('lines come from the banks through `say`, else the old ones', () => {
    const ex = talkTo(per(), base, new Rng(1), (k) => `BANK ${k}`);
    expect(ex.them).toBe('BANK greet');
    expect(talkTo(per(), base, new Rng(1)).them.startsWith('BANK')).toBe(false);
  });
  it('a wildcard stands their ground about half the time', () => {
    let stay = 0;
    for (let i = 0; i < 200; i++) if (talkTo(per('wildcard'), { ...base, gunOut: true }, new Rng(i)).reaction === 'chat') stay++;
    expect(stay).toBeGreaterThan(60);
    expect(stay).toBeLessThan(140);
    for (let i = 0; i < 50; i++) expect(talkTo(per(), { ...base, gunOut: true }, new Rng(i)).reaction).toBe('flee');
  });
});

function scene(seed = 12) {
  const sim = new Simulation(seed);
  sim.talk.useBanks([FIX], FIX_EX);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  sim.player.heading = 0;
  return sim;
}

describe('the subtitle and who gets it', () => {
  it('your conversation uses the bank, shows the speaker and beats a bark', () => {
    const sim = scene();
    const p = sim.spawnPed(sim.player.x, sim.player.z + 2, 'civ');
    p.mode = 'walk';
    sim.step(emptyInput(), 1 / 60);
    sim.step({ ...emptyInput(), talk: true }, 1 / 60);
    expect(sim.speech?.text).toMatch(/^\[(greet|brushOff|youHurt)\]/);
    expect(sim.speech?.name).toContain(sim.persona(p).name);
    expect(sim.speech?.prio).toBe(PRIO.convo);
    expect(sim.speech?.voice?.sex).toBe(sim.persona(p).sex);
    // a bark can't take the line while you're talking
    expect(sim.talk.show('a bark', { prio: PRIO.react, bark: 'react' })).toBe(false);
    expect(sim.talk.show('something about you', { prio: PRIO.you })).toBe(false);
    expect(sim.talk.show('you again', { prio: PRIO.convo })).toBe(true);
  });

  it('something about you beats overheard talk, not the other way round', () => {
    const sim = scene();
    expect(sim.talk.show('overheard', { prio: PRIO.overheard, bark: 'exchange' })).toBe(true);
    expect(sim.talk.show('another overheard', { prio: PRIO.overheard, bark: 'exchange' })).toBe(false);
    expect(sim.talk.show('Hey, that is my car!', { prio: PRIO.you })).toBe(true);
    expect(sim.talk.show('overheard', { prio: PRIO.overheard })).toBe(false);
  });

  it('someone you hurt says so (hurtByYou), once, with a gap before the next bark', () => {
    const sim = scene();
    const p = sim.spawnPed(sim.player.x + 3, sim.player.z + 3, 'civ');
    p.mode = 'idle';
    p.timer = 99;
    p.hurtByYouAt = 0;
    p.hurtLimb = true;
    sim.talk.ambientAt = 1e9;
    const keys: string[] = [];
    let last = -1;
    for (let i = 0; i < 60 * 8; i++) {
      sim.step(emptyInput(), 1 / 60);
      if (sim.speech && sim.speech.serial !== last) {
        last = sim.speech.serial;
        keys.push(sim.speech.key ?? '');
      }
    }
    expect(keys[0]).toBe('hurtByYouLimb');
    expect(keys.filter((k) => k === 'hurtByYouLimb').length).toBe(1);
  });

  it('nobody talks unprompted while a screen is open', () => {
    const sim = scene();
    const p = sim.spawnPed(sim.player.x + 3, sim.player.z + 3, 'civ');
    p.hurtByYouAt = 0;
    sim.quiet = true;
    for (let i = 0; i < 60 * 3; i++) sim.step(emptyInput(), 1 / 60);
    expect(sim.speech).toBeNull();
  });

  it('two people close together talk turn by turn, facing each other', () => {
    const sim = scene();
    const a = sim.spawnPed(sim.player.x + 6, sim.player.z + 6, 'civ');
    const b = sim.spawnPed(sim.player.x + 7.5, sim.player.z + 6, 'civ');
    for (const p of [a, b]) {
      p.mode = 'idle';
      p.timer = 30;
      p.wild = false;
    }
    sim.step(emptyInput(), 1 / 60);
    expect(sim.talk.startExchange(a, b, 'smalltalk')).toBe(true);
    const lines: { text: string; ped: number }[] = [];
    let last = -1;
    for (let i = 0; i < 60 * 20 && (sim.talk.playing || lines.length === 0); i++) {
      sim.step(emptyInput(), 1 / 60);
      if (sim.speech && sim.speech.serial !== last) {
        last = sim.speech.serial;
        lines.push({ text: sim.speech.text, ped: sim.speech.pedId });
      }
    }
    expect(lines.map((l) => l.text)).toEqual(['<smalltalk> a1', '<smalltalk> b1', '<smalltalk> a2']);
    expect(lines.map((l) => l.ped)).toEqual([a.id, b.id, a.id]);
    expect(Math.abs(Math.atan2(b.x - a.x, b.z - a.z) - a.heading)).toBeLessThan(0.01);
  });
});

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;

describe('a long walk', () => {
  /** Walk the pavement graph for `secs`, logging every new line. */
  function walk(seed: number, secs: number, real = false, rig = true) {
    TalkRun.rig = rig;
    const sim = new Simulation(seed);
    TalkRun.rig = true;
    if (!real) sim.talk.useBanks([FIX], FIX_EX);
    const g = sim.city.peds;
    let node = g.nearest(sim.player.x, sim.player.z);
    let prev = node;
    const r = new Rng(seed);
    const log: { t: number; key: string; prio: number; name: string; text: string }[] = [];
    let last = -1;
    for (let i = 0; i < secs * 60; i++) {
      const n = g.nodes[node];
      const dx = n.x - sim.player.x, dz = n.z - sim.player.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.8) {
        const nb = g.neighbours(node).filter((k) => k !== prev);
        prev = node;
        node = nb.length ? nb[Math.floor(r.next() * nb.length)] : prev;
      } else {
        // walk there (the input is camera-relative: face it, walk forward)
        sim.step({ ...emptyInput(), moveZ: 1, cameraYaw: Math.atan2(dx, dz) }, 1 / 60);
        if (sim.speech && sim.speech.serial !== last) {
          last = sim.speech.serial;
          log.push({ t: sim.time, key: sim.speech.key ?? '', prio: sim.speech.prio, name: sim.speech.name, text: sim.speech.text });
        }
        continue;
      }
      sim.step({ ...emptyInput(), moveZ: 1, cameraYaw: sim.player.heading }, 1 / 60);
    }
    return { sim, log };
  }

  it('people talk as you pass, without spam, and it is the same every time', () => {
    const { sim, log } = walk(5, 200);
    if ((globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.TALK) console.log(log.map((l) => `${l.t.toFixed(1)} ${l.key} ${l.name}: ${l.text}`).join("\n"), sim.talk.stats);
    const barks = log.filter((l) => l.prio < PRIO.convo);
    expect(barks.length).toBeGreaterThan(3);
    // no more than one unprompted line every ~4 s on average
    expect(barks.length).toBeLessThan(200 / 4);
    // the same key again from anyone only after KEY_GAP; lines never start back to back
    const keyAt = new Map<string, number>();
    for (const b of barks) {
      if (b.prio === PRIO.overheard && b.key in TOPICS) continue;
      const k = keyAt.get(b.key);
      if (k !== undefined) expect(b.t - k).toBeGreaterThanOrEqual(KEY_GAP - 0.05);
      keyAt.set(b.key, b.t);
    }
    expect(REACT_GAP).toBeGreaterThan(1);
    expect(sim.talk.stats.convo).toBe(0);
    // determinism
    expect(walk(5, 60).log).toEqual(log.filter((l) => l.t <= 60 + 1e-9));
  }, 120_000);

  it('session start: more ambient talk early (gaps shorter, more conversations), then back to normal', () => {
    const rigged = walk(5, 150);
    const plain = walk(5, 150, false, false);
    const amb = (l: typeof rigged.log) => l.filter((x) => x.prio < PRIO.convo && x.t < 150).length;
    expect(amb(rigged.log)).toBeGreaterThan(amb(plain.log));
    expect(rigged.sim.talk.stats.exchanges + rigged.sim.talk.stats.approaches).toBeGreaterThanOrEqual(plain.sim.talk.stats.exchanges + plain.sim.talk.stats.approaches);
    // the boost fades by the clock: full, half way, gone; unrigged it is never on
    const t = rigged.sim.talk;
    const s = rigged.sim;
    s.time = t.startAt + 10;
    expect(t.boost()).toBe(1);
    s.time = t.startAt + (SESSION_FULL + SESSION_FADE_END) / 2;
    expect(t.boost()).toBeCloseTo(0.5, 5);
    s.time = t.startAt + SESSION_FADE_END + 1;
    expect(t.boost()).toBe(0);
    expect(plain.sim.talk.boost()).toBe(0);
    expect(plain.sim.talk.picker.bias).toBe(0);
    expect(rigged.sim.talk.picker.bias).toBeGreaterThanOrEqual(QUALITY_BIAS);
    expect(rigged.sim.talk.picker.bias).toBeLessThanOrEqual(QUALITY_BIAS_START);
  }, 120_000);

  // TALK_REAL=1 (slow, prints the log): a long walk with the real banks; no text twice. TALK_RIG=0: no
  // lean towards the better lines / session-start boost (as before), for a before / after.
  it.runIf(!!env.TALK_REAL)('with the real banks', () => {
    const { sim, log, exStarts } = talkWalk(7, Number(env.TALK_REAL) > 1 ? Number(env.TALK_REAL) : 400, env.TALK_RIG !== '0');
    console.log(log.map((l) => `${l.t.toFixed(1)} ${l.key} [${l.score.toFixed(2)}] ${l.name}: ${l.text}`).join('\n'), sim.talk.stats, (globalThis as any).__dbg);
    console.log('first 2 min', talkSummary(log, exStarts, 0, 120), '2-5 min', talkSummary(log, exStarts, 120, 300), 'after', talkSummary(log, exStarts, 300, 1e9));
    expect(log.length).toBeGreaterThan(5);
    const texts = log.filter((l) => l.key && l.key !== 'phone').map((l) => l.text);
    expect(new Set(texts).size).toBe(texts.length);
  }, 600_000);
});
