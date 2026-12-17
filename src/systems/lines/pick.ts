/**
 * The voice-line picker (pure; no DOM, no Math.random). Given a situation key (or an NPC-to-NPC topic),
 * the speaker and the moment, it keeps the line sets whose `when` fits and picks a line nobody has
 * heard lately: every line remembers when it was last used (one Float64Array slot per distinct text),
 * lines used within `REPEAT_WINDOW` game seconds are skipped, and when every fitting line was used
 * lately the least recently used one is taken. A more specific set (more `when` conditions) weighs
 * more, so a nurse's own line beats a generic one more often than not. Each line also has a quality
 * score (quality.ts: hand-picked, hand-tagged sets, an automatic score) and weighs x score^`bias`
 * (`QUALITY_BIAS`, raised for the first minutes of a session by the talk runner): the better lines come
 * up a little more often, never exclusively. Tokens are filled at the end.
 *
 * No allocation per pick except the returned string (and the turn list of a started exchange).
 */
import type { Rng } from '../../core/rng';
import { exchangeScore, lineScore, qualityFactor, QUALITY_BIAS } from './quality';
import { availMask, fillDetail, tokenMask, type LineTokens } from './tokens';
import type { AgeBand, Bank, CrimeKind, District, Exchange, ExchangeBank, Job, LineSet, Role, Sex, ShopKind, TimeOfDay, Weather, When } from './types';

/** A line is not used again for this long (game seconds) unless nothing else fits. */
export const REPEAT_WINDOW = 16 * 60;

/** Who is talking (lines/types.ts When filters on these). */
export interface Speaker {
  name: string;
  sex: Sex;
  age: AgeBand;
  job?: Job;
  role: Role;
  shop?: ShopKind;
  crew?: 'rust' | 'verde';
  /** 0 calm .. 1 hothead; 0 cold .. 1 warm. */
  temper: number;
  warmth: number;
}

/** When and where. */
export interface Moment {
  time: TimeOfDay;
  weather: Weather;
  district: District;
  /** The district's name for {district}. */
  districtName: string;
  /** The player's stars. */
  stars: number;
  /** A nearby street for {street} (left out: the token goes with the word before it). */
  street?: string;
  /** The crime being talked about (witness calls, afterCrime, gossip). */
  crime?: CrimeKind;
  /** Detail tokens ({car}, {victim}...: tokens.ts); a line needing one that is missing is never picked. */
  tok?: LineTokens;
}

const has = <T>(v: T | T[] | undefined, x: T | undefined): boolean => v === undefined || (Array.isArray(v) ? x !== undefined && v.includes(x) : v === x);

/** Does this filter fit the speaker and the moment? */
export function fits(w: When | undefined, s: Speaker, m: Moment): boolean {
  if (!w) return true;
  if (w.sex !== undefined && w.sex !== s.sex) return false;
  if (!has(w.age, s.age) || !has(w.job, s.job) || !has(w.role, s.role) || !has(w.shop, s.shop)) return false;
  if (!has(w.time, m.time) || !has(w.weather, m.weather) || !has(w.district, m.district)) return false;
  if (w.temper === 'calm' && !(s.temper < 0.35)) return false;
  if (w.temper === 'hot' && !(s.temper > 0.65)) return false;
  if (w.warmth === 'cold' && !(s.warmth < 0.3)) return false;
  if (w.warmth === 'warm' && !(s.warmth > 0.7)) return false;
  if (w.minStars !== undefined && m.stars < w.minStars) return false;
  if (w.maxStars !== undefined && m.stars > w.maxStars) return false;
  if (w.crew !== undefined && w.crew !== s.crew) return false;
  if (!has(w.crime, m.crime)) return false;
  return true;
}

/** How many conditions a filter has (a set's weight is 1 + this). */
export function specificity(w: When | undefined): number {
  if (!w) return 0;
  let n = 0;
  for (const k in w) if ((w as Record<string, unknown>)[k] !== undefined) n++;
  return n;
}

/** {name} {other} {district} {street}; a missing {street} goes with the word before it. */
export function fillTokens(text: string, s: Speaker, m: Moment, other?: string): string {
  if (text.indexOf('{') < 0) return text;
  let t = text.replace(/\{name\}/g, s.name).replace(/\{district\}/g, m.districtName);
  t = other !== undefined ? t.replace(/\{other\}/g, other) : t.replace(/,?\s*\{other\}/g, '');
  t = m.street ? t.replace(/\{street\}/g, m.street) : t.replace(/\s*\S+\s+\{street\}/g, '').replace(/\{street\}\s*/g, '');
  if (m.tok) t = fillDetail(t, m.tok);
  return t.replace(/\s{2,}/g, ' ').replace(/\s+([.,!?])/g, '$1').trim();
}

/** A wildcard's own lines beat everything else for them (they almost always say one where one exists). */
export const WILD_BOOST = 40;
const forWild = (w: When | undefined): boolean => !!w && (w.job === 'wildcard' || (Array.isArray(w.job) && w.job.includes('wildcard')));

interface Entry {
  set: LineSet;
  weight: number;
  /** A set for wildcards only: it wins (x WILD_BOOST) when a wildcard speaks. */
  wild: boolean;
  /** Memory slot of each line (the same text anywhere shares a slot). */
  ids: Int32Array;
  /** Quality score of each line (quality.ts). */
  q: Float32Array;
  /** Detail tokens each line needs (tokens.ts bits). */
  need: Int32Array;
}
interface XEntry {
  ex: Exchange;
  weight: number;
  id: number;
  q: number;
  need: number;
}

/** A started NPC-to-NPC exchange: turns by speaker index 0 (a) / 1 (b), tokens filled. */
export interface PickedExchange {
  topic: string;
  turns: { who: 0 | 1; text: string }[];
}

export class LinePicker {
  private readonly lines = new Map<string, Entry[]>();
  private readonly exchanges = new Map<string, XEntry[]>();
  /** Game time each line / exchange was last used (-Infinity: never). */
  private last: Float64Array;
  private readonly slots = new Map<string, number>();
  /** Lean towards better lines: weight x score^bias (0 = plain specificity weighting). */
  bias = QUALITY_BIAS;
  /** Quality score of the last line / exchange handed out (measures, F3). */
  lastScore = 0;

  /**
   * `extra`: more sets under their own keys (e.g. 'passerbyRemark@inCar'), asked for as a second key
   * next to the main one.
   */
  constructor(banks: readonly Bank[], exchanges: ExchangeBank, private readonly rng: Rng, readonly window = REPEAT_WINDOW, extra: Bank = {}) {
    let n = 0;
    const slot = (text: string) => {
      let id = this.slots.get(text);
      if (id === undefined) this.slots.set(text, (id = n++));
      return id;
    };
    for (const bank of [...banks, extra]) for (const key of Object.keys(bank)) {
      const list = this.lines.get(key) ?? [];
      const context = key.includes('@');
      for (const set of bank[key]) {
        if (!set.lines.length) continue;
        list.push({ set, weight: 1 + specificity(set.when), wild: forWild(set.when), ids: Int32Array.from(set.lines, slot), q: Float32Array.from(set.lines, (t) => lineScore(t, set, context)), need: Int32Array.from(set.lines, tokenMask) });
      }
      if (list.length) this.lines.set(key, list);
    }
    for (const topic of Object.keys(exchanges)) {
      const list: XEntry[] = [];
      for (const ex of exchanges[topic]) if (ex.turns.length) list.push({ ex, weight: 1 + specificity(ex.when) + specificity(ex.whenB), id: n++, q: exchangeScore(ex, topic), need: ex.turns.reduce((a, t) => a | tokenMask(t.t), 0) });
      if (list.length) this.exchanges.set(topic, list);
    }
    this.last = new Float64Array(n).fill(-Infinity);
  }

  /** Any lines at all under this key (whoever says them)? */
  hasKey(key: string): boolean {
    // (a key with sets, whoever says them)
    return this.lines.has(key);
  }

  hasTopic(topic: string): boolean {
    return this.exchanges.has(topic);
  }

  /** Quality score of a line under a key (tests, the F3 / walk measures); undefined if not there. */
  scoreOf(key: string, text: string): number | undefined {
    for (const en of this.lines.get(key) ?? []) {
      const i = en.set.lines.indexOf(text);
      if (i >= 0) return en.q[i];
    }
    return undefined;
  }

  /** Distinct lines known (all banks). */
  get size(): number {
    return this.slots.size;
  }

  /**
   * A line for this key, speaker and moment (tokens filled), or null if no set fits. `now` is game
   * time (s); the line is marked used at `now`. `key2`: a second key whose sets are mixed in (a den's
   * own handler lines next to the generic ones, a passer-by's situation next to the usual remarks).
   */
  pick(key: string, s: Speaker, m: Moment, now: number, other?: string, key2?: string): string | null {
    const l1 = this.lines.get(key);
    const l2 = key2 !== undefined ? this.lines.get(key2) : undefined;
    if (!l1 && !l2) return null;
    const last = this.last;
    const win = this.window;
    const bias = this.bias;
    const lack = ~availMask(m.tok);
    let total = 0;
    let lruT = Infinity;
    let lruE: Entry | null = null;
    let lruI = 0;
    for (let k = 0; k < 2; k++) {
      const list = k === 0 ? l1 : l2;
      if (!list) continue;
      for (let e = 0; e < list.length; e++) {
        const en = list[e];
        if (!fits(en.set.when, s, m)) continue;
        const ids = en.ids;
        const need = en.need;
        for (let i = 0; i < ids.length; i++) {
          if (need[i] & lack) continue;
          const t = last[ids[i]];
          if (now - t >= win) total += (en.wild && s.job === 'wildcard' ? en.weight * WILD_BOOST : en.weight) * (bias ? qualityFactor(en.q[i], bias) : 1);
          else if (t < lruT) {
            lruT = t;
            lruE = en;
            lruI = i;
          }
        }
      }
    }
    let ce: Entry | null = null;
    let ci = 0;
    if (total > 0) {
      let x = this.rng.next() * total;
      let lastFresh: Entry | null = null;
      let lastFreshI = 0;
      for (let k = 0; k < 2 && !ce; k++) {
        const list = k === 0 ? l1 : l2;
        if (!list) continue;
        for (let e = 0; e < list.length && !ce; e++) {
          const en = list[e];
          if (!fits(en.set.when, s, m)) continue;
          const ids = en.ids;
          const need = en.need;
          for (let i = 0; i < ids.length; i++) {
            if (need[i] & lack || now - last[ids[i]] < win) continue;
            lastFresh = en;
            lastFreshI = i;
            x -= (en.wild && s.job === 'wildcard' ? en.weight * WILD_BOOST : en.weight) * (bias ? qualityFactor(en.q[i], bias) : 1);
            if (x < 0) {
              ce = en;
              ci = i;
              break;
            }
          }
        }
      }
      // (rounding: x never quite reached 0) the last fresh line
      if (!ce) {
        ce = lastFresh;
        ci = lastFreshI;
      }
    } else if (lruE) {
      ce = lruE;
      ci = lruI;
    }
    if (!ce) return null;
    last[ce.ids[ci]] = now;
    this.lastScore = ce.q[ci];
    return fillTokens(ce.set.lines[ci], s, m, other);
  }

  /**
   * A conversation on this topic between `a` (who starts) and `b`. Either may start if the filters
   * only fit the other way round (then the turns are swapped onto them). Null if none fits.
   */
  pickExchange(topic: string, a: Speaker, b: Speaker, m: Moment, now: number): PickedExchange | null {
    const list = this.exchanges.get(topic);
    if (!list) return null;
    const last = this.last;
    let total = 0;
    let lru: XEntry | null = null;
    let lruSwap = false;
    let lruT = Infinity;
    const lack = ~availMask(m.tok);
    const way = (x: XEntry): 0 | 1 | 2 => (x.need & lack ? 0 : fits(x.ex.when, a, m) && fits(x.ex.whenB, b, m) ? 1 : fits(x.ex.when, b, m) && fits(x.ex.whenB, a, m) ? 2 : 0);
    for (const x of list) {
      const w = way(x);
      if (!w) continue;
      if (now - last[x.id] >= this.window) total += x.weight * (this.bias ? qualityFactor(x.q, this.bias) : 1);
      else if (last[x.id] < lruT) {
        lruT = last[x.id];
        lru = x;
        lruSwap = w === 2;
      }
    }
    let pick: XEntry | null = null;
    let swap = false;
    if (total > 0) {
      let r = this.rng.next() * total;
      for (const x of list) {
        const w = way(x);
        if (!w || now - last[x.id] < this.window) continue;
        pick = x;
        swap = w === 2;
        r -= x.weight * (this.bias ? qualityFactor(x.q, this.bias) : 1);
        if (r < 0) break;
      }
    } else if (lru) {
      pick = lru;
      swap = lruSwap;
    }
    if (!pick) return null;
    last[pick.id] = now;
    this.lastScore = pick.q;
    const sa = swap ? b : a;
    const sb = swap ? a : b;
    return {
      topic,
      turns: pick.ex.turns.map((t) => {
        const who: 0 | 1 = (t.who === 'a') !== swap ? 0 : 1;
        const sp = t.who === 'a' ? sa : sb;
        return { who, text: fillTokens(t.t, sp, m, t.who === 'a' ? sb.name : sa.name) };
      }),
    };
  }
}
