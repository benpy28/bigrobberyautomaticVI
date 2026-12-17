/**
 * What people say about what they saw you do (systems/witnessMemory.ts): survivors of a shoot-up,
 * witnesses of a killing / robbery / car theft / crash / chase, the good side (saved, paid, on the news),
 * the shouts they call out on their own, phone calls and police radio with the car's details, and
 * witnesses talking to each other about it. Lines live in ./witness/*.ts. Detail tokens: lines/tokens.ts.
 */
import type { Bank, ExchangeBank } from './types';
import { join } from './extra/util';
import { SURVIVORS } from './witness/survivors';
import { SIGHTINGS } from './witness/sightings';
import { SHOUTS } from './witness/shouts';
import { CALLS } from './witness/calls';
import { FLAVOUR } from './witness/flavour';
import { DEPTH } from './witness/depth';
import { MORE_TALK } from './witness/more1';
import { MORE_SHOUTS } from './witness/more2';
import { MORE_CALLS } from './witness/more3';
import { MORE_FILL } from './witness/more4';
import { SITUATIONS } from './witness/situations';
import { SITUATIONS2 } from './witness/situations2';
import { WITNESS_EXCHANGES } from './witness/talk';
import { WITNESS_EXCHANGES2 } from './witness/talk2';

export const BANK: Bank = join(SURVIVORS, SIGHTINGS, SHOUTS, CALLS, FLAVOUR, DEPTH, MORE_TALK, MORE_SHOUTS, MORE_CALLS, MORE_FILL, SITUATIONS, SITUATIONS2);

/** Witness conversations by topic (the two files pooled). */
export const EXCHANGES: ExchangeBank = {};
for (const b of [WITNESS_EXCHANGES, WITNESS_EXCHANGES2]) for (const k of Object.keys(b)) EXCHANGES[k] = (EXCHANGES[k] ?? []).concat(b[k]);
