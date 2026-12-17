/**
 * What people say about what they saw you do (systems/witnessMemory.ts): survivors of a shoot-up,
 * witnesses of a killing / robbery / car theft / crash / chase, the good side (saved, paid, on the news),
 * the shouts they call out on their own, phone calls and police radio with the car's details, and
 * witnesses talking to each other about it. Lines live in ./witness/*.ts. Detail tokens: lines/tokens.ts.
 */
import type { Bank } from './types';
import { join } from './extra/util';
import { SURVIVORS } from './witness/survivors';
import { SIGHTINGS } from './witness/sightings';
import { SHOUTS } from './witness/shouts';
import { CALLS } from './witness/calls';
import { FLAVOUR } from './witness/flavour';
import { DEPTH } from './witness/depth';
export { WITNESS_EXCHANGES as EXCHANGES } from './witness/talk';

export const BANK: Bank = join(SURVIVORS, SIGHTINGS, SHOUTS, CALLS, FLAVOUR, DEPTH);
