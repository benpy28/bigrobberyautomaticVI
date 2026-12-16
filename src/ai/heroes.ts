/**
 * Have-a-go heroes: armed, brave civilians who step in against the player. Pure.
 *
 * Real crowds produce one, maybe two people who pull a gun on a criminal, not a
 * firing squad. Each crime used to give EVERY armed, brave person within 22 m a
 * fresh 35% roll, so a stolen bus clipping things down a street (a crime every
 * few seconds) soon had everyone eligible shooting, gang corners included.
 * Now: only ordinary civilians who saw it, each decides once per `HERO_REROLL`
 * seconds, at most `HERO_MAX` at a time, and nobody opens fire on a vehicle
 * tearing past (they get out of the way instead).
 */

/** Most bystanders fighting the player at once. */
export const HERO_MAX = 2;
/** How close they must be to step in (m). */
export const HERO_RANGE = 22;
/** Chance an eligible bystander steps in when they decide. */
export const HERO_CHANCE = 0.35;
/** Seconds before the same person decides again. */
export const HERO_REROLL = 90;
/** Above this speed (m/s) the player's vehicle is just something to dive away from. */
export const HERO_MAX_TARGET_SPEED = 6;

export interface HeroCandidate {
  alive: boolean;
  role: string;
  armed: boolean;
  brave: boolean;
  /** Fighting already. */
  fighting: boolean;
  /** A clerk / posted person. */
  fixed: boolean;
  /** A gang member (crews have their own rules). */
  gang: boolean;
  soldier: boolean;
  /** Saw (or heard right beside them) this crime. */
  witnessed: boolean;
  dist: number;
}

/** Could this person step in at all (before the roll and the cap)? */
export function heroEligible(p: HeroCandidate, playerSpeed: number): boolean {
  if (!p.alive || p.role !== 'civ' || !p.armed || !p.brave || p.fighting) return false;
  if (p.fixed || p.gang || p.soldier || !p.witnessed) return false;
  if (p.dist >= HERO_RANGE) return false;
  return playerSpeed <= HERO_MAX_TARGET_SPEED;
}

/** Free hero slots given how many bystanders already fight the player. */
export function heroSlots(active: number): number {
  return Math.max(0, HERO_MAX - active);
}

/** May this person roll again (last decision at `last`, -1 never)? */
export function heroMayRoll(last: number | undefined, now: number): boolean {
  return last === undefined || now - last >= HERO_REROLL;
}
