/**
 * Extra lines topping up the keys a player hears most (strangers, bumps, near misses, guns, fear,
 * being recognised, greetings, police radio, clerks, horns, rain), so repeats over a session are
 * rare. Any key from keys.ts; sets join the other banks' sets under the same key.
 * The lines live in ./extra/*.ts, one file per theme.
 */
import type { Bank } from './types';
import { join } from './extra/util';
import { STREET } from './extra/street';
import { FEAR } from './extra/fear';
import { KNOWN } from './extra/known';
import { TALK } from './extra/talk';
import { ROLES } from './extra/roles';
import { MORE } from './extra/more';

export const BANK: Bank = join(STREET, FEAR, KNOWN, TALK, ROLES, MORE);
