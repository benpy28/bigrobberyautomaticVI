/**
 * How good a voice line is (pure data -> a number), so the picker can lean a little towards the lines a
 * player would remember or laugh at. Three layers, the strongest wins:
 *
 * 1. Hand-picked lines (`standout.ts`, read through the banks by hand): `GOLD`.
 * 2. Hand-tagged sets (`LineSet.tier` / `Exchange.tier` = 'good'): at least `GOOD`.
 * 3. A cheap automatic score for everything else (`autoScore`): short filler ("Hey.", "Murky.") scores
 *    low; a line with a turn in it (a set-up and a second sentence that undercuts it), a named detail
 *    (a place, a number, a name, the {district} / {street} tokens), a wildcard's line or a set fitted
 *    to the moment (a crime, the stars, the weather, a district) scores higher.
 *
 * The picker multiplies a line's weight by `score ** bias` (`qualityFactor`): `QUALITY_BIAS` normally
 * ("slightly rigged": a gold line ~1.8x, filler ~0.75x), up to `QUALITY_BIAS_START` in the first minutes
 * of a session (`sessionBoost`). Never exclusive, and the no-repeat window still holds, so the boost
 * fades by itself as the best lines get used.
 */
import type { Exchange, LineSet, When } from './types';
import { STANDOUT_EXCHANGES, STANDOUT_LINES } from './standout';

/** Score of a hand-picked line / exchange. */
export const GOLD = 2.6;
/** Floor for a hand-tagged set. */
export const GOOD = 1.8;
/** Bounds of the automatic score. */
export const AUTO_MIN = 0.6;
export const AUTO_MAX = 2;
/** The picker's normal lean towards good lines (weight x score^bias). */
export const QUALITY_BIAS = 0.6;
/** ... and at the very start of a session. */
export const QUALITY_BIAS_START = 1.4;
/** Session start: full boost for this long (game s), then a smooth fade to none at `SESSION_FADE_END`. */
export const SESSION_FULL = 120;
export const SESSION_FADE_END = 300;

const GOLD_LINES: ReadonlySet<string> = new Set(STANDOUT_LINES);
const GOLD_OPENERS: ReadonlySet<string> = new Set(STANDOUT_EXCHANGES);

/** 1 for the first SESSION_FULL s of a session, easing (smoothstep) to 0 at SESSION_FADE_END. */
export function sessionBoost(sinceStart: number): number {
  if (!(sinceStart > SESSION_FULL)) return 1;
  if (sinceStart >= SESSION_FADE_END) return 0;
  const u = (sinceStart - SESSION_FULL) / (SESSION_FADE_END - SESSION_FULL);
  return 1 - u * u * (3 - 2 * u);
}

/** The picker's bias for a session boost 0..1. */
export function biasFor(boost: number): number {
  return QUALITY_BIAS + (QUALITY_BIAS_START - QUALITY_BIAS) * boost;
}

/** Weight multiplier for a line of this score at this bias. */
export function qualityFactor(score: number, bias: number): number {
  return Math.pow(score, bias);
}

const SENT = /[.!?]+(?=\s|$)/g;
/** Sentences in a line ("Okay. Bye." = 2). */
export function sentences(t: string): number {
  return (t.match(SENT) ?? []).length || 1;
}
const words = (t: string): number => t.split(/\s+/).filter(Boolean).length;
/** Common capitalised words that are not a named detail when mid-sentence. */
const NOT_NAMES = new Set(['I', "I'm", "I'll", "I've", "I'd", 'Okay', 'OK', 'Mr', 'Mrs', 'Ms', 'Dr', 'God', 'Sir', 'Dispatch', 'Unit', 'Units', 'Air', 'Copy', 'Hey', 'Oh', 'No', 'Yes']);
/** A named detail: a token, a number, or a capitalised word that doesn't start a sentence. */
export function hasDetail(t: string): boolean {
  if (/\{(district|street|other)\}/.test(t) || /\d/.test(t)) return true;
  const w = t.split(/\s+/);
  for (let i = 1; i < w.length; i++) {
    if (/[.!?:"]$/.test(w[i - 1])) continue;
    const word = w[i].replace(/[^A-Za-z']/g, '');
    if (/^[A-Z][a-z]/.test(word) && !NOT_NAMES.has(word)) return true;
  }
  return false;
}

const forWild = (w: When | undefined): boolean => !!w && (w.job === 'wildcard' || (Array.isArray(w.job) && w.job.includes('wildcard')));
/** A filter fitted to the moment or to something you did (not just who the speaker is). */
const situational = (w: When | undefined): boolean => !!w && (w.crime !== undefined || w.minStars !== undefined || w.weather !== undefined || w.district !== undefined);

/** The automatic score of one line of a set (AUTO_MIN..AUTO_MAX). `context`: a situation set (passer-by @context). */
export function autoScore(t: string, when: When | undefined, context = false): number {
  const n = words(t);
  const len = t.length;
  const sn = sentences(t);
  let s = 1;
  if (n <= 3 || len < 20) s = AUTO_MIN;
  else if (len < 32 && sn === 1) s = 0.8;
  // a set-up and a turn ("Got a light? I don't smoke. I just like to ask.")
  if (sn >= 2 && len >= 40) s += 0.25;
  if (sn >= 3 && len >= 55) s += 0.15;
  if (len >= 20 && hasDetail(t)) s += 0.15;
  if (forWild(when)) s += 0.35;
  if (situational(when) || context) s += 0.1;
  return Math.min(AUTO_MAX, Math.max(AUTO_MIN, s));
}

/** A line's score: hand-picked > hand-tagged set > automatic. */
export function lineScore(t: string, set: LineSet, context = false): number {
  if (GOLD_LINES.has(t)) return GOLD;
  const a = autoScore(t, set.when, context);
  return set.tier === 'good' ? Math.max(GOOD, a) : a;
}

/** An exchange's score: hand-picked (by its opening turn) > hand-tagged > automatic. */
export function exchangeScore(ex: Exchange, topic: string): number {
  if (ex.turns.length && GOLD_OPENERS.has(ex.turns[0].t)) return GOLD;
  const n = ex.turns.length;
  let len = 0;
  for (const t of ex.turns) len += t.t.length;
  let s = 1;
  if (n <= 1 && len < 40) s = 0.8;
  if (n >= 3) s += 0.15;
  if (n >= 4) s += 0.15;
  if (len / Math.max(1, n) >= 28) s += 0.1;
  const end = n ? ex.turns[n - 1].t : '';
  // a short last turn after a build-up: a punchline
  if (n >= 3 && words(end) <= 7) s += 0.1;
  if (ex.turns.some((t) => hasDetail(t.t))) s += 0.1;
  if (topic === 'wildcard' || forWild(ex.when) || forWild(ex.whenB)) s += 0.35;
  if (situational(ex.when)) s += 0.1;
  s = Math.min(AUTO_MAX, Math.max(AUTO_MIN, s));
  return ex.tier === 'good' ? Math.max(GOOD, s) : s;
}
