import type { Bank, ExchangeBank } from './types';
import type { Topic } from './keys';
import { APPROACH_YOU, APPROACH_YOU_WANTED } from './exchanges/approach';
import { BUMP_INTO_YOU, PASSERBY_REMARK, PASSERBY_CONTEXT } from './exchanges/passing';
import { DIRECTIONS, NIGHT, RAIN, SMALLTALK } from './exchanges/street';
import { COUPLE, FRIENDS, OLD_TIMERS, PARENT_KID, YOUNGSTERS } from './exchanges/people';
import { CLERK_CUSTOMER, COPS, COWORKERS, GANG } from './exchanges/work';
import { ABOUT_PLAYER, AFTER_CRIME, ARGUMENT, GOSSIP } from './exchanges/trouble';
import { PHONE } from './exchanges/phone';

/** Owned keys (approachYou, approachYouWanted, bumpIntoYou, passerbyRemark): see keys.ts. */
export const BANK: Bank = {
  approachYou: APPROACH_YOU,
  approachYouWanted: APPROACH_YOU_WANTED,
  bumpIntoYou: BUMP_INTO_YOU,
  passerbyRemark: PASSERBY_REMARK,
};

/**
 * Extra passerbyRemark sets for situations a When filter cannot express (in a car, speeding, hurt,
 * carrying a fish, wet from a swim, gun out, on a bike). The picker adds a situation's sets to
 * passerbyRemark while it holds.
 */
export { PASSERBY_CONTEXT };

/** NPC-to-NPC conversations by topic (TOPICS in keys.ts; wildcard is in wildcards.ts). */
export const EXCHANGES: ExchangeBank & Record<Exclude<Topic, 'wildcard' | 'afterShootout' | 'afterChase' | 'afterCarTheft' | 'afterRobbery' | 'afterRunOver' | 'afterBlast' | 'afterCopKilled'>, unknown> = {
  smalltalk: SMALLTALK,
  friends: FRIENDS,
  couple: COUPLE,
  coworkers: COWORKERS,
  argument: ARGUMENT,
  directions: DIRECTIONS,
  gossip: GOSSIP,
  afterCrime: AFTER_CRIME,
  aboutPlayer: ABOUT_PLAYER,
  night: NIGHT,
  rain: RAIN,
  phone: PHONE,
  cops: COPS,
  gang: GANG,
  clerkCustomer: CLERK_CUSTOMER,
  oldTimers: OLD_TIMERS,
  youngsters: YOUNGSTERS,
  parentKid: PARENT_KID,
};
