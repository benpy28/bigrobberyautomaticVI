/**
 * Polices the real voice-line banks (src/systems/lines/*.ts). Passes on empty banks; when the
 * content lands it checks every key and topic is known, lines are short, no line is repeated and
 * tokens are valid.
 */
import { describe, expect, it } from 'vitest';
import { BANKS, EXCHANGES, PASSERBY_CONTEXT } from '../src/systems/lines';
import { KEYS, TOPICS } from '../src/systems/lines/keys';
import { JOBS, type LineSet, type When } from '../src/systems/lines/types';
import { STANDOUT_EXCHANGES, STANDOUT_LINES } from '../src/systems/lines/standout';
import { DETAIL_TOKENS } from '../src/systems/lines/tokens';
import { AUTO_MAX, AUTO_MIN, exchangeScore, GOLD, GOOD, lineScore } from '../src/systems/lines/quality';

const TOKENS = new Set(['{name}', '{other}', '{district}', '{street}', ...DETAIL_TOKENS.map((t) => `{${t}}`)]);
const MAX = 160;

function checkLine(t: string, where: string, errs: string[]): void {
  if (t.length > MAX) errs.push(`${where}: over ${MAX} chars: ${t}`);
  if (!t.trim()) errs.push(`${where}: empty line`);
  for (const m of t.match(/\{[^}]*\}/g) ?? []) if (!TOKENS.has(m)) errs.push(`${where}: unknown token ${m}`);
  if (/[{}]/.test(t.replace(/\{(name|other|district|street|car|colour|plate|heading|weapon|count|victim|shirt|place|he|him|his)\}/g, ''))) errs.push(`${where}: stray brace: ${t}`);
}
function checkWhen(w: When | undefined, where: string, errs: string[]): void {
  if (!w) return;
  const jobs = w.job === undefined ? [] : Array.isArray(w.job) ? w.job : [w.job];
  for (const j of jobs) if (!(JOBS as readonly string[]).includes(j)) errs.push(`${where}: unknown job ${j}`);
}

describe('voice-line banks (content validator)', () => {
  it('every key is in KEYS, every line short, tokens valid, no duplicate lines', () => {
    const errs: string[] = [];
    // The same line under one key twice, or in two files, is a duplicate. One file may reuse a short line
    // under two keys ("Watch it." when bumped and when shoved): the picker's memory is per text, so it
    // still never comes round twice within the window.
    const seen = new Map<string, { where: string; bank: number; key: string }[]>();
    const sets: [string, number, string, LineSet[]][] = [];
    BANKS.forEach((b, i) => {
      for (const k of Object.keys(b)) {
        if (!(k in KEYS)) errs.push(`bank ${i}: unknown key ${k}`);
        sets.push([`bank ${i}.${k}`, i, k, b[k]]);
      }
    });
    // passerby sets live in exchanges.ts (bank 3) and are mixed into passerbyRemark.
    for (const [k, s] of Object.entries(PASSERBY_CONTEXT)) sets.push([`passerby.${k}`, 3, 'passerbyRemark', s ?? []]);
    const dups: string[] = [];
    for (const [where, bank, key, list] of sets) {
      for (const s of list) {
        checkWhen(s.when, where, errs);
        if (!s.lines.length) errs.push(`${where}: a set with no lines`);
        for (const t of s.lines) {
          checkLine(t, where, errs);
          const prev = seen.get(t) ?? [];
          const clash = prev.find((q) => q.bank !== bank || q.key === key);
          if (clash) { errs.push(`${where}: duplicate of ${clash.where}: ${t}`); dups.push(`${bank}\t${t}`); }
          prev.push({ where, bank, key });
          seen.set(t, prev);
        }
      }
    }
    // DUPS_OUT=file writes the later copies (bank, text) for a clean-up script.
    const out = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env.DUPS_OUT;
    if (out) void import(/* @vite-ignore */ ['node', 'fs'].join(':')).then((fs: { writeFileSync(p: string, d: string): void }) => fs.writeFileSync(out, dups.join('\n')));
    expect(errs.slice(0, 30)).toEqual([]);
  });

  it('every topic is in TOPICS, exchanges have turns by a and b, lines valid', () => {
    const errs: string[] = [];
    for (const [topic, list] of Object.entries(EXCHANGES)) {
      if (!(topic in TOPICS)) errs.push(`unknown topic ${topic}`);
      for (const [i, ex] of list.entries()) {
        const where = `${topic}[${i}]`;
        checkWhen(ex.when, where, errs);
        checkWhen(ex.whenB, where, errs);
        if (!ex.turns.length) errs.push(`${where}: no turns`);
        if (ex.turns[0] && ex.turns[0].who !== 'a') errs.push(`${where}: b speaks first`);
        for (const t of ex.turns) {
          if (t.who !== 'a' && t.who !== 'b') errs.push(`${where}: who ${t.who}`);
          checkLine(t.t, where, errs);
        }
      }
    }
    expect(errs.slice(0, 30)).toEqual([]);
  });

  it('every key has a meaning', () => {
    for (const [k, v] of Object.entries(KEYS)) expect(v.length, k).toBeGreaterThan(5);
  });

  it('quality tags: every standout line / conversation is in the banks once, tiers are known', () => {
    const texts = new Map<string, number>();
    const all: [LineSet, boolean][] = [];
    for (const b of BANKS) for (const k of Object.keys(b)) for (const s of b[k]) all.push([s, false]);
    for (const s of Object.values(PASSERBY_CONTEXT)) for (const x of s ?? []) all.push([x, true]);
    for (const [s] of all) {
      if (s.tier !== undefined) expect(s.tier).toBe('good');
      for (const t of s.lines) texts.set(t, (texts.get(t) ?? 0) + 1);
    }
    const missing = STANDOUT_LINES.filter((t) => !texts.has(t));
    expect(missing).toEqual([]);
    expect(new Set(STANDOUT_LINES).size).toBe(STANDOUT_LINES.length);
    const openers = new Map<string, number>();
    for (const list of Object.values(EXCHANGES)) for (const ex of list) {
      if (ex.tier !== undefined) expect(ex.tier).toBe('good');
      openers.set(ex.turns[0].t, (openers.get(ex.turns[0].t) ?? 0) + 1);
    }
    expect(STANDOUT_EXCHANGES.filter((t) => !openers.has(t))).toEqual([]);
    // an opener names one conversation
    expect(STANDOUT_EXCHANGES.filter((t) => openers.get(t)! > 1)).toEqual([]);
    expect(new Set(STANDOUT_EXCHANGES).size).toBe(STANDOUT_EXCHANGES.length);
    // scores: standouts are GOLD, tagged sets at least GOOD, everything in range
    let gold = 0;
    let good = 0;
    let low = 0;
    let n = 0;
    for (const [s, ctx] of all) for (const t of s.lines) {
      const q = lineScore(t, s, ctx);
      n++;
      expect(q).toBeGreaterThanOrEqual(AUTO_MIN);
      expect(q).toBeLessThanOrEqual(GOLD);
      if (q === GOLD) gold++;
      else if (q >= GOOD) good++;
      if (q <= AUTO_MIN) low++;
      if (s.tier === 'good') expect(q).toBeGreaterThanOrEqual(GOOD);
    }
    for (const [topic, list] of Object.entries(EXCHANGES)) for (const ex of list) {
      const q = exchangeScore(ex, topic);
      expect(q).toBeGreaterThanOrEqual(AUTO_MIN);
      expect(q).toBeLessThanOrEqual(GOLD);
    }
    // a lean, not a filter: most lines sit in the plain middle
    expect(gold).toBeGreaterThan(150);
    expect(gold + good).toBeLessThan(n * 0.15);
    expect(low).toBeLessThan(n * 0.15);
    expect(AUTO_MAX).toBeLessThan(GOOD + 0.5);
  });
});
