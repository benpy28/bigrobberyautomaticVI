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

export type SeenKind = 'kill' | 'copKill' | 'hurt' | 'robbery' | 'carTheft' | 'runOver' | 'crash' | 'blast' | 'stunt' | 'pavement' | 'copWreck' | 'heliLost';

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
  return Math.max(m.killAt, m.hurtAt, m.robbedAt, m.carTheftAt, m.runOverAt, m.crashAt, m.blastAt, m.stuntAt, m.pavementAt, m.copWreckAt, m.heliLostAt);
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
  if (recent(m.robbedAt, 20 * 60)) return 'talkSawRobbery';
  if (recent(m.runOverAt, 15 * 60)) return 'talkSawRunOver';
  if (m.hurts > 0 && recent(m.hurtAt, 15 * 60)) return 'survivorHurt';
  if (recent(m.carTheftAt, 15 * 60) && m.car) return 'talkSawCarTheft';
  if (recent(m.copWreckAt, 10 * 60) || recent(m.stuntAt, 10 * 60) || recent(m.pavementAt, 10 * 60) || recent(m.heliLostAt, 10 * 60)) return 'talkSawChase';
  if (recent(m.blastAt, 15 * 60)) return 'talkSawBlast';
  if (recent(m.crashAt, 10 * 60)) return 'talkSawCrash';
  if (recent(m.savedAt, 30 * 60)) return 'talkSavedByYou';
  if (recent(m.paidAt, 20 * 60) && w.stars === 0) return 'talkPaidByYou';
  return null;
}

/** G to someone with a memory of violence: they react to what they saw, not as a stranger would. */
export function provokeKeyOf(m: Mem, now: number): Key | null {
  if ((m.kills > 0 && now - m.killAt < 20 * 60) || (m.hurts > 0 && now - m.hurtAt < 15 * 60)) return 'provokeSurvivor';
  if (now - Math.max(m.robbedAt, m.muggedAt, m.carTheftAt, m.runOverAt, m.blastAt) < 15 * 60) return 'provokeWitness';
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
}

/**
 * An unprompted shout from memory, or null. Each thing seen is shouted about once (`shoutedFor`): as it
 * happens (FRESH s) it's the moment itself ("He shot him!", "Did you see that?!"); seen again later it's
 * recognition ("That's him, from the diner!"); a survivor left behind cries out for help.
 */
export function shoutKeyOf(m: Mem, now: number, c: ShoutCtx): Key | null {
  const ev = latestEvent(m);
  const fresh = (t: number) => now - t < FRESH && t > m.shoutedFor;
  // The moment itself.
  if (fresh(m.killAt)) return c.gunOut && c.d < 30 ? 'shoutGunWarn' : 'shoutKilled';
  if (fresh(m.hurtAt) && c.gunOut && c.d < 30) return c.sameBuilding ? 'shoutWarnOthers' : 'shoutGunWarn';
  if (fresh(m.runOverAt)) return 'shoutRunOver';
  if (fresh(m.carTheftAt) && m.car) return 'shoutCarTheft';
  if (fresh(m.copWreckAt)) return 'shoutCopWreck';
  if (fresh(m.heliLostAt)) return 'shoutHeliLost';
  if (fresh(m.stuntAt)) return 'stuntWow';
  if (fresh(m.pavementAt)) return 'shoutPavement';
  if (fresh(m.crashAt)) return 'shoutCrash';
  // A survivor you left behind: calling for help once you're off (not at you).
  if (m.kills > 0 && now - m.killAt > 8 && now - m.killAt < 90 && m.cryFor < m.killAt && c.d > 12) return 'survivorCryOut';
  // You again, later: they know you.
  if (m.knewFor < ev && now - ev > RECOGNISE_AFTER && now - ev < RECOGNISE_FOR && now - m.shoutAt > RECOGNISE_AFTER && c.d < (c.driving ? 22 : 30)) {
    if (m.kills > 0 && m.killAt >= ev - 1) return 'shoutYouKilled';
    if (m.carTheftAt === ev && c.driving) return 'recogniseCar';
    return 'shoutRecognise';
  }
  return null;
}

/** They said it: the same thing isn't shouted again. */
export function markShouted(m: Mem, key: Key, now: number): void {
  m.shoutAt = now;
  if (key === 'survivorCryOut') m.cryFor = m.killAt;
  else if (key === 'shoutYouKilled' || key === 'shoutRecognise' || key === 'recogniseCar') m.knewFor = latestEvent(m);
  else m.shoutedFor = latestEvent(m);
}
