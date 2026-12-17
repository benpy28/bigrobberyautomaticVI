/**
 * Voice-line banks: the shared shape every bank file uses. Pure data, no logic.
 *
 * A bank maps a situation key (what is happening) to sets of lines. Each set can
 * carry a `when` filter (who says it, where, when); the picker keeps only the
 * sets whose filter matches the speaker and the moment, then picks a line it has
 * not used lately. A set with no `when` suits anyone.
 *
 * Line text may use these tokens, filled by the picker:
 *   {name}     the speaker's first name
 *   {other}    the other person's first name (NPC-to-NPC talk)
 *   {district} the district's name, e.g. "Canal Ring"
 *   {street}   a nearby street name, if known (else dropped with the word before it)
 * A line may be several sentences, but keep it under ~140 characters: it is one
 * subtitle and is also spoken aloud.
 *
 * Conversations between two people are `Exchange`s: an ordered list of turns,
 * 'a' the one who starts, 'b' the other.
 */

export type Sex = 'm' | 'f';
/** young 18-29, adult 30-59, old 60+. */
export type AgeBand = 'young' | 'adult' | 'old';
export type TimeOfDay = 'morning' | 'day' | 'evening' | 'night';
export type Weather = 'clear' | 'fog' | 'rain';
export type District = 'strip' | 'downtown' | 'heights' | 'harbor' | 'coral' | 'lantern' | 'canals' | 'westgate' | 'palmcrest';

/** Civilian jobs (persona archetypes). Keep in step with dialogue.ts's personas. */
export const JOBS = [
  'barista', 'tech', 'retiree', 'student', 'fisher', 'busker', 'nurse', 'chef', 'courier', 'artist', 'lawyer', 'founder',
  'jogger', 'construction', 'unhoused', 'tourist', 'skater', 'preacher', 'mechanic', 'influencer', 'security', 'sailor',
  'teacher', 'gamer', 'conspiracy', 'parent',
  // new
  'office', 'banker', 'doctor', 'cabbie', 'bartender', 'realtor', 'plumber', 'gardener', 'cleaner', 'journalist',
  'musician', 'dogwalker', 'retail', 'electrician', 'paramedic_offduty', 'gymrat', 'bookseller', 'hairdresser', 'pilot', 'accountant',
  // the wired, wildly overconfident street eccentric (~4% of people: lines/wildcards.ts)
  'wildcard',
] as const;
export type Job = (typeof JOBS)[number];

/** The speaker's side. */
export type Role = 'civ' | 'cop' | 'clerk' | 'gang' | 'soldier' | 'medic' | 'firefighter' | 'driver';
/** Shop / counter kind for clerks. */
export type ShopKind = 'store' | 'bank' | 'gunstore' | 'dealership' | 'hospital' | 'police' | 'tackle' | 'pawn' | 'fishmarket' | 'boutique' | 'diner' | 'club' | 'bodyshop';

export interface When {
  sex?: Sex;
  age?: AgeBand | AgeBand[];
  job?: Job | Job[];
  role?: Role | Role[];
  shop?: ShopKind | ShopKind[];
  time?: TimeOfDay | TimeOfDay[];
  weather?: Weather | Weather[];
  district?: District | District[];
  /** 'calm' = temper < 0.35, 'hot' = temper > 0.65. */
  temper?: 'calm' | 'hot';
  /** 'cold' = warmth < 0.3, 'warm' = warmth > 0.7. */
  warmth?: 'cold' | 'warm';
  /** Player's stars at least / at most. */
  minStars?: number;
  maxStars?: number;
  /** Gang crew. */
  crew?: 'rust' | 'verde';
  /**
   * The crime behind it (witnessCall / witnessCallHeard / afterCrime / gossip): what the caller saw or
   * heard. A set without it suits any crime.
   */
  crime?: CrimeKind | CrimeKind[];
}

/** Crimes as people talk about them (the picker maps the sim's crimes onto these). */
export type CrimeKind = 'shooting' | 'robbery' | 'mugging' | 'carjack' | 'assault' | 'body' | 'other';

export interface LineSet {
  when?: When;
  /** Hand-tagged: a set of strong lines (quality.ts GOOD floor; single standouts are in standout.ts). */
  tier?: 'good';
  lines: string[];
}

/** situation key -> sets. */
export type Bank = Record<string, LineSet[]>;

export interface Exchange {
  when?: When;
  /** Filter on the second speaker. */
  whenB?: When;
  /** Hand-tagged: a strong conversation (quality.ts). */
  tier?: 'good';
  turns: { who: 'a' | 'b'; t: string }[];
}

/** topic key -> conversations. */
export type ExchangeBank = Record<string, Exchange[]>;
