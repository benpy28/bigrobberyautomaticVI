/**
 * Civilian lines about you and them, right now: guns, muggings, being wanted,
 * injuries, witnesses, fleeing, cars and carjackings. Owned keys: see keys.ts.
 * The lines live in ./civSituation/*.ts, one file per theme; sets under the same
 * key from different files are joined.
 */
import type { Bank } from './types';
import { ARMED } from './civSituation/armed';
import { KNOWN } from './civSituation/known';
import { HURT } from './civSituation/hurt';
import { PANIC } from './civSituation/panic';
import { STREET } from './civSituation/street';
import { CARJACK } from './civSituation/carjack';
import { MORE } from './civSituation/more';

function join(...banks: Bank[]): Bank {
  const out: Bank = {};
  for (const b of banks) for (const k of Object.keys(b)) out[k] = (out[k] ?? []).concat(b[k]);
  return out;
}

export const BANK: Bank = join(ARMED, KNOWN, HURT, PANIC, STREET, CARJACK, MORE);
