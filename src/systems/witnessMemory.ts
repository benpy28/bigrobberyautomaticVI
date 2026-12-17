/**
 * What each person has seen you do (pure; no DOM, no Three.js, no Rng; tests/witnessLines.test.ts).
 *
 * One small record per person who witnessed something (`Mem`, bounded: `MEMORY_CAP` records, pooled and
 * reused oldest-first, so nothing is allocated once the pool is full). The talk runner (talkRun.ts)
 * writes it when something happens (a killing, a shoot-up, a robbery, a car theft, a crash, a stunt in
 * a chase...) for everyone who was there, and reads it (a Map lookup) when they talk to you (T / G) or
 * when they shout something on their own. Which situation key a memory gives is decided here:
 * `talkKeyOf` (T), `provokeKeyOf` (G) and `shoutKeyOf` (unprompted shouts), so the rules are testable
 * without a running city.
 */
import type { Key } from './lines/keys';

export type SeenKind = 'kill' | 'copKill' | 'hurt' | 'robbery' | 'carTheft' | 'runOver' | 'crash' | 'blast' | 'stunt' | 'pavement' | 'copWreck' | 'heliLost'
  | 'shots' | 'mugSeen' | 'pickSeen' | 'smash' | 'fled';

/** Records kept (oldest reused first). */
export const MEMORY_CAP = 256;
/** A memory older than this is forgotten (game s). */
export const MEMORY_LIFE = 30 * 60;
/** Killings / injuries in one place count together while the last was within this (s). */
export const SPREE_WINDOW = 5 * 60;
/** Within this of a killing (m) counts as "there" (outdoors; indoors the whole building does). */
export const SPREE_RADIUS = 25;
/** Something just happened: within this a shout is about it as it happens (s). */
export const FRESH = 6;
/** You come back: a witness who sees you again within this long shouts that it's you (s). */
export const RECOGNISE_FOR = 15 * 60;
/** And only after this long (the moment itself has its own shouts). */
export const RECOGNISE_AFTER = 25;
/** Someone who saw you (did something, ran past, hid) tells an officer searching for you within this long (s). */
export const TIP_FOR = 4 * 60;
/** Someone you helped covers for you this long (s). */
export const COVER_FOR = 30 * 60;
/** You ran past while wanted: one shout per person this often (s). */
export const FLED_GAP = 60;
/** Hiding: stood still this long (s), while wanted and not seen by the police, and this close (m) is noticed. */
export const HIDE_STILL = 4;
export const HIDE_SEE = 12;
/** An officer who saw you in a chase knows you again (at 0 stars) after this long, for this long (s). */
export const COP_KNOW_AFTER = 90;
export const COP_KNOW_FOR = 30 * 60;
/** And this close (m). */
export const COP_KNOW_RANGE = 14;

export interface Mem {
  id: number;
  /** Last time anything was written. */
  t: number;
  /** Killings / injuries by you in the place they were (building or within SPREE_RADIUS), this spree. */
  kills: number;
  hurts: number;
  killAt: number;
  hurtAt: number;
  copKillAt: number;
  /** The last one you killed there: first name, and was it the clerk / an officer. */
  victim: string;
  victimClerk: boolean;
  /** The victim is a woman (pronouns). */
  victimF: boolean;
  /** Where the spree was: building index (-1 outdoors) and the spot. */
  building: number;
  x: number;
  z: number;
  /** "the diner" / a street name (tokens.ts {place}). */
  place: string;
  /** The weapon word you used ({weapon}), if any. */
  weapon: string;
  robbedAt: number;
  /** You mugged THEM. */
  muggedAt: number;
  carTheftAt: number;
  car: string;
  colour: string;
  plate: string;
  runOverAt: number;
  crashAt: number;
  blastAt: number;
  stuntAt: number;
  pavementAt: number;
  copWreckAt: number;
  heliLostAt: number;
  /** Shots fired by you near them (nobody hit, maybe), a mugging / pickpocketing of someone else seen. */
  shotsAt: number;
  sawMugAt: number;
  /** The mugging they saw was at a cash machine. */
  mugAtm: boolean;
  sawPickAt: number;
  /** A parked car you smashed up. */
  smashAt: number;
  /** You ran past them while wanted; the last time they shouted about it. */
  fledAt: number;
  fledFor: number;
  /** They noticed you hiding. */
  hidingAt: number;
  /** The plate of the car you crashed (a stolen car crashed where they saw it taken). */
  crashPlate: string;
  /** What they last told (or kept from) the police about you (the event time). */
  tipFor: number;
  /** An officer: the last time they had eyes on you in a chase. */
  copSawAt: number;
  /** You helped them (a street event) / bought from them. */
  savedAt: number;
  paidAt: number;
  /** The event time they last shouted about (one shout per thing seen). */
  shoutedFor: number;
  /** Last shout of any kind from memory. */
  shoutAt: number;
  /** The killing they last cried out for help about, and the event they last recognised you for. */
  cryFor: number;
  knewFor: number;
}

const NEVER = -1e9;

function blank(m: Mem, id: number, now: number): Mem {
  m.id = id;
  m.t = now;
  m.kills = m.hurts = 0;
  m.killAt = m.hurtAt = m.copKillAt = NEVER;
  m.victim = '';
  m.victimClerk = false;
  m.victimF = false;
  m.building = -1;
  m.x = m.z = 0;
  m.place = '';
  m.weapon = '';
  m.robbedAt = m.muggedAt = m.carTheftAt = m.runOverAt = m.crashAt = m.blastAt = m.stuntAt = m.pavementAt = m.copWreckAt = m.heliLostAt = NEVER;
  m.car = m.colour = m.plate = '';
  m.savedAt = m.paidAt = NEVER;
  m.shotsAt = m.sawMugAt = m.sawPickAt = m.smashAt = m.fledAt = m.fledFor = m.hidingAt = m.tipFor = m.copSawAt = NEVER;
  m.mugAtm = false;
  m.crashPlate = '';
  m.shoutedFor = NEVER;
  m.shoutAt = NEVER;
  m.cryFor = m.knewFor = NEVER;
  return m;
}

export class WitnessMemory {
  private readonly map = new Map<number, Mem>();

  get size(): number {
    return this.map.size;
  }

  /** Their memory, if they have one that isn't stale. */
  get(id: number, now: number): Mem | undefined {
    const m = this.map.get(id);
    if (m && now - m.t > MEMORY_LIFE) {
      this.map.delete(id);
      return undefined;
    }
    return m;
  }

  /** Their record to write to (made, or the oldest one reused, if they have none). */
  touch(id: number, now: number): Mem {
    let m = this.map.get(id);
    if (m) {
      if (now - m.t > MEMORY_LIFE) blank(m, id, now);
      m.t = now;
      return m;
    }
    if (this.map.size >= MEMORY_CAP) {
      let oldK = -1;
      let oldT = Infinity;
      for (const [k, v] of this.map) if (v.t < oldT) {
        oldT = v.t;
        oldK = k;
      }
      m = this.map.get(oldK)!;
      this.map.delete(oldK);
    } else m = {} as Mem;
    blank(m, id, now);
    this.map.set(id, m);
    return m;
  }

  /** Forget everyone (a new game, a respawn far away). */
  clear(): void {
    this.map.clear();
  }

  /**
   * A killing (or an injury) by you seen from here: counts towards the spree in this place.
   * `building` -1 outdoors. Returns the record.
   */
  violence(id: number, now: number, kind: 'kill' | 'copKill' | 'hurt', building: number, x: number, z: number, victim: string, clerk: boolean, place: string, weapon: string, female = false): Mem {
    const m = this.touch(id, now);
    const same = now - Math.max(m.killAt, m.hurtAt) < SPREE_WINDOW && (building >= 0 ? m.building === building : m.building < 0 && Math.hypot(m.x - x, m.z - z) < SPREE_RADIUS);
    if (!same) {
      m.kills = 0;
      m.hurts = 0;
      m.building = building;
      m.x = x;
      m.z = z;
    }
    if (place) m.place = place;
    if (weapon) m.weapon = weapon;
    if (kind === 'hurt') {
      m.hurts++;
      m.hurtAt = now;
    } else {
      m.kills++;
      m.killAt = now;
      if (kind === 'copKill') m.copKillAt = now;
      if (victim) {
        m.victim = victim;
        m.victimClerk = clerk;
        m.victimF = female;
      }
    }
    return m;
  }
}

/** The latest thing in a memory and when (for "one shout per thing seen"). */
export function latestEvent(m: Mem): number {
  return Math.max(m.killAt, m.hurtAt, m.robbedAt, m.carTheftAt, m.runOverAt, m.crashAt, m.blastAt, m.stuntAt, m.pavementAt, m.copWreckAt, m.heliLostAt,
    m.shotsAt, m.sawMugAt, m.sawPickAt, m.smashAt);
}

/** The last time they saw you at all (did something, ran past, hid). */
export function lastSeen(m: Mem): number {
  return Math.max(latestEvent(m), m.fledAt, m.hidingAt);
}

/**
 * Some people outdoors call to their own people (a friend, a kid, a partner at the window) instead of
 * shouting about you: a fixed share by person and event (a hash, no Rng draw).
 */
export function callsFamily(m: Mem, ev: number): boolean {
  const h = Math.imul(m.id ^ 0x2c1b3c6d, 0x297a2d39) ^ Math.floor(ev * 8);
  return ((h >>> 0) % 7) < 2;
}

/** What the person is like, for the choice of reaction. */
export interface Who {
  clerk: boolean;
  /** Inside the same building as the spree right now (survivor of a shoot-up). */
  inPlace: boolean;
  stars: number;
  wild: boolean;
}

/** T to someone with a memory: the situation key, or null (nothing they'd bring up). */
export function talkKeyOf(m: Mem, now: number, w: Who): Key | null {
  const recent = (t: number, life: number) => now - t < life;
  if (m.kills > 0 && recent(m.killAt, 20 * 60)) {
    if (m.copKillAt === m.killAt && !w.inPlace) return 'talkSawCopKilled';
    if (w.inPlace || m.building >= 0) return m.kills >= 3 ? 'survivorMany' : 'survivorFew';
    return 'talkSawKilling';
  }
  if (m.hurts > 0 && recent(m.hurtAt, 15 * 60) && (w.inPlace || m.building >= 0)) return 'survivorHurt';
  if (recent(m.muggedAt, 20 * 60)) return 'talkMuggedByYou';
  if (recent(m.hidingAt, 10 * 60) && w.stars > 0) return 'talkSawHiding';
  if (recent(m.sawMugAt, 15 * 60)) return 'talkSawMugging';
  if (recent(m.sawPickAt, 15 * 60)) return 'talkSawPickpocket';
  if (recent(m.robbedAt, 20 * 60)) return 'talkSawRobbery';
  if (recent(m.runOverAt, 15 * 60)) return 'talkSawRunOver';
  if (m.hurts > 0 && recent(m.hurtAt, 15 * 60)) return 'survivorHurt';
  if (recent(m.carTheftAt, 15 * 60) && m.car) return 'talkSawCarTheft';
  if (recent(m.copWreckAt, 10 * 60) || recent(m.stuntAt, 10 * 60) || recent(m.pavementAt, 10 * 60) || recent(m.heliLostAt, 10 * 60)) return 'talkSawChase';
  if (recent(m.blastAt, 15 * 60)) return 'talkSawBlast';
  if (recent(m.smashAt, 10 * 60)) return 'talkSawSmash';
  if (recent(m.shotsAt, 10 * 60)) return 'talkSawShots';
  if (recent(m.crashAt, 10 * 60)) return 'talkSawCrash';
  if (recent(m.savedAt, 30 * 60)) return 'talkSavedByYou';
  if (recent(m.paidAt, 20 * 60) && w.stars === 0) return 'talkPaidByYou';
  return null;
}

/** G to someone with a memory of violence: they react to what they saw, not as a stranger would. */
export function provokeKeyOf(m: Mem, now: number): Key | null {
  if ((m.kills > 0 && now - m.killAt < 20 * 60) || (m.hurts > 0 && now - m.hurtAt < 15 * 60)) return 'provokeSurvivor';
  if (now - Math.max(m.robbedAt, m.muggedAt, m.carTheftAt, m.runOverAt, m.blastAt, m.shotsAt, m.sawMugAt, m.sawPickAt, m.smashAt) < 15 * 60) return 'provokeWitness';
  return null;
}

/** Where you are relative to them, for a shout. */
export interface ShoutCtx {
  /** Distance to you (m). */
  d: number;
  /** You're driving. */
  driving: boolean;
  gunOut: boolean;
  /** They and you are in the same building. */
  sameBuilding: boolean;
  /** They're outdoors (calling to their own people is an outdoor thing). */
  outdoors?: boolean;
}

/**
 * An unprompted shout from memory, or null. Each thing seen is shouted about once (`shoutedFor`): as it
 * happens (FRESH s) it's the moment itself ("He shot him!", "Did you see that?!"); seen again later it's
 * recognition ("That's him, from the diner!"); a survivor left behind cries out for help.
 */
export function shoutKeyOf(m: Mem, now: number, c: ShoutCtx): Key | null {
  const ev = latestEvent(m);
  const fresh = (t: number) => now - t < FRESH && t > m.shoutedFor;
  const family = !!c.outdoors && c.d > 10 && callsFamily(m, ev);
  // The moment itself.
  if (fresh(m.killAt)) return family ? 'shoutFamily' : c.gunOut && c.d < 30 ? 'shoutGunWarn' : 'shoutKilled';
  if (fresh(m.hurtAt) && c.gunOut && c.d < 30) return family ? 'shoutFamily' : c.sameBuilding ? 'shoutWarnOthers' : 'shoutGunWarn';
  if (fresh(m.runOverAt)) return 'shoutRunOver';
  if (fresh(m.carTheftAt) && m.car) return 'shoutCarTheft';
  if (fresh(m.copWreckAt)) return 'shoutCopWreck';
  if (fresh(m.heliLostAt)) return 'shoutHeliLost';
  if (fresh(m.stuntAt)) return 'stuntWow';
  if (fresh(m.pavementAt)) return 'shoutPavement';
  // The car they saw you take, crashed (where they saw it taken).
  if (fresh(m.crashAt)) return m.plate && m.crashPlate === m.plate && now - m.carTheftAt < 10 * 60 ? 'shoutCrashStolen' : 'shoutCrash';
  if (fresh(m.sawMugAt)) return m.mugAtm ? 'shoutSawAtm' : 'shoutSawMugging';
  if (fresh(m.sawPickAt)) return 'shoutSawPickpocket';
  if (fresh(m.smashAt)) return 'shoutSmashedCar';
  if (fresh(m.blastAt) && family) return 'shoutFamily';
  // Shots and nobody hit (a hit or a killing has its own shouts, above).
  if (fresh(m.shotsAt) && now - Math.max(m.killAt, m.hurtAt) > FRESH) return family ? 'shoutFamily' : 'shoutShotsFired';
  // A survivor you left behind: calling for help once you're off (not at you).
  if (m.kills > 0 && now - m.killAt > 8 && now - m.killAt < 90 && m.cryFor < m.killAt && c.d > 12) return 'survivorCryOut';
  // You running past them while wanted.
  if (now - m.fledAt < 2 && now - m.fledFor > FLED_GAP && now - m.shoutAt > 8) return 'shoutFleeingPast';
  // You again, later: they know you.
  if (m.knewFor < ev && now - ev > RECOGNISE_AFTER && now - ev < RECOGNISE_FOR && now - m.shoutAt > RECOGNISE_AFTER && c.d < (c.driving ? 22 : 30)) {
    if (m.kills > 0 && m.killAt >= ev - 1) return 'shoutYouKilled';
    if (m.carTheftAt === ev && c.driving) return 'recogniseCar';
    return 'shoutRecognise';
  }
  return null;
}

/**
 * The police are searching for you and an officer is right by someone who saw you lately: they tell
 * the officer which way you went (or, if you helped them, cover for you). Once per thing seen.
 */
export function tipKeyOf(m: Mem, now: number): Key | null {
  const seen = lastSeen(m);
  if (m.tipFor >= seen) return null;
  if (now - m.savedAt < COVER_FOR) return 'copLostCover';
  if (now - seen < TIP_FOR) return 'copLostTellWay';
  return null;
}

/** Hiding (stood still, wanted, the police without a fix on you) and this person close by. */
export function hideNoticed(stars: number, liveFix: boolean, stillFor: number, d: number): boolean {
  return stars > 0 && !liveFix && stillFor >= HIDE_STILL && d < HIDE_SEE;
}

/** An officer who had eyes on you in a chase earlier meets you at 0 stars (no disguise): once. */
export function copKnowsYou(m: Mem, now: number, d: number, stars: number, disguised: boolean): boolean {
  return stars === 0 && !disguised && d < COP_KNOW_RANGE && m.knewFor < m.copSawAt && now - m.copSawAt > COP_KNOW_AFTER && now - m.copSawAt < COP_KNOW_FOR;
}

/** They said it: the same thing isn't shouted again. */
export function markShouted(m: Mem, key: Key, now: number): void {
  m.shoutAt = now;
  if (key === 'survivorCryOut') m.cryFor = m.killAt;
  else if (key === 'shoutYouKilled' || key === 'shoutRecognise' || key === 'recogniseCar') m.knewFor = latestEvent(m);
  else if (key === 'shoutFleeingPast') m.fledFor = now;
  else if (key === 'shoutHiding') m.hidingAt = now;
  else if (key === 'copLostTellWay' || key === 'copLostCover') m.tipFor = lastSeen(m);
  else if (key === 'copRecogniseYou') m.knewFor = m.copSawAt;
  else m.shoutedFor = latestEvent(m);
}
