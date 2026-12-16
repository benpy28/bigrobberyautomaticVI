/**
 * Wildcards: the wired, wildly overconfident street characters (job 'wildcard').
 * Every set is filtered to job 'wildcard'; conversations are under topic 'wildcard'.
 * The lines live in wildcards/*.ts. All lines original to this game.
 */
import type { Bank, ExchangeBank } from './types';
import { TALK } from './wildcards/talk';
import { STREET } from './wildcards/street';
import { ARMED } from './wildcards/armed';
import { TROUBLE } from './wildcards/trouble';
import { WILDCARD_TALK } from './wildcards/exchanges';

function merge(...banks: Bank[]): Bank {
  const out: Bank = {};
  for (const b of banks) for (const k of Object.keys(b)) out[k] = [...(out[k] ?? []), ...b[k]];
  return out;
}

export const BANK: Bank = merge(TALK, STREET, ARMED, TROUBLE);
export const EXCHANGES: ExchangeBank = { wildcard: WILDCARD_TALK };
