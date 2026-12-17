import type { Bank } from './types';
import { POLICE } from './roles/police';
import { CLERKS } from './roles/clerks';
import { GANGS } from './roles/gangs';
import { SERVICES } from './roles/services';
import { DRIVERS } from './roles/drivers';
import { UNDERWORLD } from './roles/underworld';
import { VENUES } from './roles/venues';

/** Owned keys: see keys.ts (copChat ... bouncerTalk). Each part file owns a disjoint set of them. */
export const BANK: Bank = { ...POLICE, ...CLERKS, ...GANGS, ...SERVICES, ...DRIVERS, ...UNDERWORLD, ...VENUES };
