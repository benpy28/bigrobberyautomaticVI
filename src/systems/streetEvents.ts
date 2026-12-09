/**
 * Witnessed street events (pure: no Three.js, no DOM). Now and then, out of your sight but within
 * earshot, something happens you can get involved in or walk past: a bag snatch (the thief runs past
 * you), a hold-up, a fight outside a club at night, a drunk driver weaving down the street. No markers:
 * you hear it (a shout, a horn) and read it on the subtitle line. The bad guys in them are fair game:
 * stopping them is no crime (`culprit`), though a gun is still a gun.
 */
import type { Rng } from '../core/rng';

export type StreetEventKind = 'snatch' | 'holdup' | 'clubfight' | 'drunk';

export interface EventContext {
  hour: number;
  driving: boolean;
  /** A club door within reach (for a fight outside it). */
  clubNear: boolean;
}

/** Seconds between events (they're rare). */
export const EVENT_GAP: [number, number] = [140, 280];
/** The first one comes no sooner than this. */
export const FIRST_EVENT = 100;
/** The actors are put this far from you (out of your sight). */
export const EVENT_RING: [number, number] = [28, 60];
/** Thanks for getting a bag back / stopping a hold-up. */
export const REWARD: Record<'snatch' | 'holdup', [number, number]> = { snatch: [40, 140], holdup: [60, 220] };
/** A snatched bag holds this much (keep it and go through it). */
export const BAG_CASH: [number, number] = [50, 260];
/** How long each lasts before it's over (the thief got away, the mugger walked off...). */
export const EVENT_LIFE: Record<StreetEventKind, number> = { snatch: 70, holdup: 16, clubfight: 40, drunk: 60 };

export function isNight(hour: number): boolean {
  return hour >= 21 || hour < 4;
}

/** What happens this time (by the hour and what you're doing). */
export function pickEvent(ctx: EventContext, rng: Rng): StreetEventKind {
  const r = rng.next();
  if (ctx.driving) return r < 0.6 ? 'drunk' : r < 0.85 ? 'snatch' : 'holdup';
  if (isNight(ctx.hour) && ctx.clubNear && r < 0.45) return 'clubfight';
  if (r < 0.15) return 'drunk';
  return r < 0.6 ? 'snatch' : 'holdup';
}

/** What you hear first (the subtitle line), by event. */
export const SHOUTS: Record<StreetEventKind, string[]> = {
  snatch: ['Stop him! He took my bag!', 'Thief! My bag! Somebody stop him!', 'Hey! Give that back!'],
  holdup: ['Please, just take it, don\'t hurt me!', 'Okay, okay! It\'s all I have!', 'Somebody help me!'],
  clubfight: ['Fight! Fight!', 'Somebody break it up!', 'Get off him!'],
  drunk: ['That guy\'s all over the road!', 'Is he drunk?! Watch out!', 'Somebody stop that car!'],
};

export const THANKS = ['Thank you! Here, take this, please.', 'You\'re a lifesaver. Take this.', 'I can\'t believe it. Thank you!'];
