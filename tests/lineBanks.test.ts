/**
 * Polices the real voice-line banks (src/systems/lines/*.ts). Passes on empty banks; when the
 * content lands it checks every key and topic is known, lines are short, no line is repeated and
 * tokens are valid.
 */
import { describe, expect, it } from 'vitest';
import { BANKS, EXCHANGES, PASSERBY_CONTEXT } from '../src/systems/lines';
import { KEYS, TOPICS } from '../src/systems/lines/keys';
import { JOBS, type LineSet, type When } from '../src/systems/lines/types';

const TOKENS = new Set(['{name}', '{other}', '{district}', '{street}']);
const MAX = 160;

function checkLine(t: string, where: string, errs: string[]): void {
  if (t.length > MAX) errs.push(`${where}: over ${MAX} chars: ${t}`);
  if (!t.trim()) errs.push(`${where}: empty line`);
  for (const m of t.match(/\{[^}]*\}/g) ?? []) if (!TOKENS.has(m)) errs.push(`${where}: unknown token ${m}`);
  if (/[{}]/.test(t.replace(/\{(name|other|district|street)\}/g, ''))) errs.push(`${where}: stray brace: ${t}`);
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
});
