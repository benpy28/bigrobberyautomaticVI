/**
 * A recognised fugitive: ordinary people who see a wanted player know who they are, more readily
 * the bigger the manhunt. Pure: the simulation does the seeing (the witness cone, line of sight,
 * weather / night, smoke, the disguise) and calls these for the numbers and the reaction.
 *
 * - 1-2 stars: a local news item. Only up close, and only if the police have a description
 *   (`anonymous`: nobody knows your face, nobody recognises it).
 * - 3-4 stars: on the news, helicopters overhead: across the street.
 * - 5-6 stars: a city-wide manhunt, your face on every screen: further still.
 * Indoors (the same building as you) a room is small and everyone looks at who walks in: at
 * least `ROOM_RANGE` (`ROOM_RANGE_LOW` at 1-2 stars) and quicker.
 *
 * Recognising you is a one-off reaction per person per wanted spell. Most get away (outdoors
 * into a doorway, indoors out of the door, or cower where they are if you stand between them
 * and the door), some freeze and cower, a wildcard may stand their ground; an armed, brave one
 * may step in, but only through the have-a-go hero rules (heroes.ts). Some phone it in: a
 * sighting (detection.ts `sighted`): a fresh search area, never a crime, heat or a live fix.
 */

/** How far (m, the witness distance: disguise and weather already in it) people know you, by stars. */
export const RECOGNISE_RANGE = [0, 6, 8, 18, 22, 30, 34] as const;
/** Inside the same building: at least this far (a room), from 3 stars / at 1-2. */
export const ROOM_RANGE = 20;
export const ROOM_RANGE_LOW = 9;
/** Seconds of looking before they're sure: base + per range fraction, outdoors / indoors. */
export const RECOGNISE_BASE = 1.2;
export const RECOGNISE_SPAN = 2.4;
export const RECOGNISE_BASE_ROOM = 0.5;
export const RECOGNISE_SPAN_ROOM = 1.0;
/** A car tearing past is just a car (m/s): nobody makes out the face at the wheel. */
export const RECOGNISE_CAR_SPEED = 8;
/** Share of those who recognise you (and get away) who phone it in. */
export const SIGHTING_CALL_CHANCE = 0.45;
/** Sighting calls on the go at once (more add nothing: the police already have the place). */
export const SIGHTING_CALLS_MAX = 2;

/** Recognition range (0 = nobody knows you). */
export function recogniseRange(stars: number, anonymous: boolean, indoors: boolean): number {
  if (stars <= 0 || anonymous) return 0;
  const r = RECOGNISE_RANGE[Math.min(stars, RECOGNISE_RANGE.length - 1)];
  return indoors ? Math.max(r, stars >= 3 ? ROOM_RANGE : ROOM_RANGE_LOW) : r;
}

/** Seconds someone at witness distance `d` must look before they're sure (Infinity out of range). */
export function recogniseTime(d: number, range: number, indoors: boolean): number {
  if (range <= 0 || d < 0 || d >= range) return Infinity;
  const f = d / range;
  return indoors ? RECOGNISE_BASE_ROOM + RECOGNISE_SPAN_ROOM * f : RECOGNISE_BASE + RECOGNISE_SPAN * f;
}

/** A stable 0..1 draw per person and purpose (no Rng: the streams never shift). */
export function fugitiveRoll(id: number, seed: number, salt: number): number {
  let h = (Math.imul(id ^ salt, 374761393) + Math.imul(seed, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const ROLL_REACT = 0x51ed27;
export const ROLL_CALL = 0x2c1b3f;
export const ROLL_HERO = 0x7a3d91;
export const ROLL_SIDE = 0x19e377;

export type FugitiveReaction = 'flee' | 'cower' | 'stand' | 'hero';

export interface FugitiveWitness {
  temper: number;
  brave: boolean;
  armed: boolean;
  wild: boolean;
  /** A clerk: stays behind the counter. */
  clerk: boolean;
}

/**
 * How someone takes it (`u`: their own 0..1 roll). 'hero' only says they might step in: the sim
 * puts it through the hero rules (eligible, a free slot, their roll), else they run.
 */
export function fugitiveReaction(w: FugitiveWitness, stars: number, u: number): FugitiveReaction {
  if (w.clerk) return 'cower';
  if (w.wild && u < 0.5) return 'stand';
  if (w.armed && w.brave) return 'hero';
  // Calm, timid people freeze more; a big manhunt freezes a few more.
  const cower = 0.1 + 0.18 * (1 - w.temper) + (stars >= 5 ? 0.05 : 0);
  return u < cower ? 'cower' : 'flee';
}
