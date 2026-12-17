import type { Bank, ExchangeBank, LineSet } from './types';
import { BANK as civTalk } from './civTalk';
import { BANK as civSituation } from './civSituation';
import { BANK as roles } from './roles';
import * as exchanges from './exchanges';
import { BANK as wildcards, EXCHANGES as wildTalk } from './wildcards';
import { BANK as extra } from './extra';
import { BANK as witness, EXCHANGES as witnessTalk } from './witness';
import { tagCrimes } from './crimeTags';

/** Every bank: sets under the same key from several files are combined by the picker. */
export const BANKS: Bank[] = [civTalk, civSituation, roles, exchanges.BANK, wildcards, extra, witness].map(tagCrimes);
/** NPC-to-NPC talk: the topics of every file combined. */
export const EXCHANGES: ExchangeBank = mergeTopics(exchanges.EXCHANGES, wildTalk, witnessTalk);

function mergeTopics(...banks: ExchangeBank[]): ExchangeBank {
  const out: ExchangeBank = {};
  for (const b of banks) for (const k of Object.keys(b)) out[k] = [...(out[k] ?? []), ...b[k]];
  return out;
}

/** Situations a passer-by may remark on (the picker mixes their sets into passerbyRemark while one holds). */
export type PasserbyContext = 'inCar' | 'speeding' | 'hurt' | 'fish' | 'wet' | 'gunOut' | 'onBike';
/** exchanges.ts's extra passerbyRemark sets by situation. */
export const PASSERBY_CONTEXT: Partial<Record<PasserbyContext, LineSet[]>> = exchanges.PASSERBY_CONTEXT;
