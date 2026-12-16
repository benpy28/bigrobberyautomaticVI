/**
 * Witness calls name what they saw ("he took her car", "there's a body"), but most were written
 * without a `crime` filter. This tags them when the banks load: a line that clearly names one kind
 * of crime goes into a copy of its set filtered to that crime; lines that name none stay for any
 * crime. Pure; tests/crimeTags.test.ts.
 */
import type { Bank, CrimeKind, LineSet } from './types';

/** Keys whose lines describe a particular crime. */
export const CRIME_KEYS = ['witnessCall', 'witnessCallHeard', 'afterCrime'] as const;

const RULES: [CrimeKind, RegExp][] = [
  ['body', /\b(body|bodies|dead|not moving|isn't moving|corpse|lying there)\b/i],
  ['carjack', /\b(car ?jack\w*|took (his|her|their|my|the|a) (car|truck|van)|dragged \w+ out|pulled \w+ out of|stole (his|her|their|my|the|a) (car|truck|van)|drove off in)\b/i],
  ['mugging', /\b(mugg\w*|wallet|purse|handbag|phone off)\b/i],
  ['robbery', /\b(robb\w*|hold ?up|held up|the till|register|the store|the shop|the bank|the counter|cashier)\b/i],
  ['shooting', /\b(shot|shoot\w*|shots|gunshots?|gunfire|firing|fired)\b/i],
  ['assault', /\b(punch\w*|hit (him|her|them|someone|a)|beat\w*|beating|attack\w*|a fight|fighting|kicked)\b/i],
];

/** The single crime a line names, or null (none, or more than one). */
export function crimeOfLine(t: string): CrimeKind | null {
  let found: CrimeKind | null = null;
  for (const [k, re] of RULES) {
    if (!re.test(t)) continue;
    if (found) return null;
    found = k;
  }
  return found;
}

/** Split crime-key sets with no crime filter into per-crime sets plus a general one. */
export function tagCrimes(bank: Bank): Bank {
  const out: Bank = { ...bank };
  for (const key of CRIME_KEYS) {
    const sets = bank[key];
    if (!sets) continue;
    const next: LineSet[] = [];
    for (const s of sets) {
      if (s.when?.crime) {
        next.push(s);
        continue;
      }
      const general: string[] = [];
      const by = new Map<CrimeKind, string[]>();
      for (const t of s.lines) {
        const c = crimeOfLine(t);
        if (!c) general.push(t);
        else by.set(c, [...(by.get(c) ?? []), t]);
      }
      if (general.length) next.push({ ...s, lines: general });
      for (const [c, lines] of by) next.push({ when: { ...(s.when ?? {}), crime: c }, lines });
    }
    out[key] = next;
  }
  return out;
}
