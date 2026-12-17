/**
 * People talking in the running game (`sim.talk`): the one subtitle line, who may take it, and the
 * unprompted speech around you. Pure (no DOM): the renderer side (src/systems/voices.ts) speaks what
 * ends up in `sim.speech`.
 *
 * - One line at a time, by priority: your own conversation (T / G) > things about you (a carjacking,
 *   a witness phoning you in, someone you hurt) > reactions (fleeing, a fire, a body) > overheard talk.
 *   A line only replaces one of lower priority (or the same, for lines aimed at you).
 * - Barks: every SCAN s the people within BARK_RANGE of you are looked at once (no allocation per
 *   person): what is happening to them gives a key (lines/keys.ts); events the sim reports (a mugging,
 *   a body found, a blast...) wait in a small queue. The best one is said if the gates allow: a short
 *   gap after any line for reactions, a longer one for ambient lines, a per-person and a per-key gap,
 *   and nothing at all while a screen is open (`sim.quiet`) or you're dead.
 * - Ambient: now and then a calm stranger walking your way starts talking to you (approachYou), a
 *   passer-by remarks, a police car's radio crackles, or two people close together stop, face each
 *   other and talk (an EXCHANGE played turn by turn).
 * - Session start (`boost()`, quality.ts `sessionBoost`: full for the first 2 min of game time since this
 *   runner was made, fading out by 5 min): the picker leans harder towards the best lines (`biasFor`), the
 *   ambient gaps are shorter (`START_GAP_CUT`), NPC-to-NPC talk and strangers walking up are a little more
 *   likely and a local character (wildcard) nearby is asked first. REACT_GAP, PERSON_GAP, KEY_GAP and the
 *   quiet gates are unchanged.
 * - Its own Rng stream (city.seed ^ TALK_SEED): the main stream never shifts for talk.
 */
import { Rng } from '../core/rng';
import type { PedState } from '../ai/peds';
import type { Simulation } from './simulation';
import { LinePicker, type Moment, type PickedExchange, type Speaker } from '../systems/lines/pick';
import { BANKS, EXCHANGES } from '../systems/lines';
import { biasFor, sessionBoost } from '../systems/lines/quality';
import type { Bank, ExchangeBank, LineSet, ShopKind } from '../systems/lines/types';
import type { Key, Topic } from '../systems/lines/keys';
import { fallbackLines, personaOf, surnameOf, timeOfDay, type Persona } from '../systems/dialogue';
import { driverFace, pedFace, PLAYER_FACE } from '../core/personTraits';
import { streetNear } from '../world/streetNames';
import { threatLevel } from '../systems/record';
import type { Crime } from '../systems/wanted';
import { itemSpec } from '../systems/inventory';
import { isBike } from '../vehicle/rider';
import { isBoat } from '../vehicle/boat';
import { PASSERBY_CONTEXT, type PasserbyContext } from '../systems/lines';
import type { CrimeKind } from '../systems/lines/types';
import { carName, clearTokens, colourName, countWord, headingPhrase, placeOf, plateOf, shirtOf, weaponWord, type LineTokens } from '../systems/lines/tokens';
import { copKnowsYou, hideNoticed, markShouted, provokeKeyOf, shoutKeyOf, talkKeyOf, tipKeyOf, WitnessMemory, type SeenKind } from '../systems/witnessMemory';
import { WEAPONS } from '../player/player';
import type { VehicleState } from '../vehicle/vehicle';

export const TALK_SEED = 0x7a1c;

/** Line priority: overheard talk < reactions < things about you < your own conversation. */
export const PRIO = { overheard: 0, react: 1, you: 2, convo: 3 } as const;

/** How a line should sound (voices.ts): a stable voice per person. */
export interface Voice {
  /** Face seed (core/personTraits.ts): hashed onto a voice of that sex. */
  id: number;
  sex: 0 | 1;
  years: number;
  /** 0 calm .. 1 hothead. */
  temper: number;
  /** Shouting / scared: faster, higher. */
  panic: boolean;
  /** Westgate people prefer an en-GB voice. */
  accent: 'us' | 'gb';
  /** Over a police radio. */
  radio: boolean;
}

/** The subtitle on screen. */
export interface Speech {
  name: string;
  text: string;
  /** What you said first (provoking). */
  you?: string;
  /** Seconds left on screen. */
  t: number;
  prio: number;
  /** Who's talking (-1: nobody on foot: a driver, a radio, the player). */
  pedId: number;
  key?: string;
  voice?: Voice;
  /** Where it's said (voice volume by distance). */
  x: number;
  z: number;
  /** Counts up with every line (the voice knows a line is new). */
  serial: number;
}

export interface SayOpts {
  name?: string;
  ped?: PedState | null;
  /** Said from this vehicle's driver's seat (no ped). */
  vehicleId?: number;
  t?: number;
  prio?: number;
  you?: string;
  key?: string;
  panic?: boolean;
  radio?: boolean;
  /** Unprompted (a bark): sets the gaps before the next one. */
  bark?: 'react' | 'ambient' | 'exchange';
  /** The vehicle a line's {car} / {colour} / {plate} tokens describe (default: yours, if you drive). */
  tokVehicle?: number;
}

/** People this close can bark at you (m). */
export const BARK_RANGE = 16;
/** Look around this often (s). */
export const SCAN = 0.35;
/** After a line ends: this long before a reaction bark (s). */
export const REACT_GAP = 2.2;
/** After a line ends: this long (and a random extra) before an ambient one (s). */
export const AMBIENT_GAP = 5;
/** One person barks at most this often (s). */
export const PERSON_GAP = 22;
/** The same key from anyone at most this often (s). */
export const KEY_GAP = 7;
/** Per scan once the ambient gap is up: the chance a stranger nearby is asked to walk up to you. */
export const APPROACH_ROLL = 0.04;
/** Session start (boost 1): ambient gaps this much shorter. */
export const START_GAP_CUT = 0.4;
/** Session start: the first ambient line may come this soon (s; else 12). */
export const FIRST_AMBIENT = 12;
export const FIRST_AMBIENT_START = 7;
/** Session start: approaches x(1 + this), exchanges x(1 + this), the wildcard topic chance + this. */
export const START_APPROACH = 0.6;
export const START_EXCHANGE = 0.6;
export const START_WILD_TOPIC = 0.25;
/** A driver yelling at you in the road: at most one this often (s). */
export const HONK_YELL_GAP = 30;
/** Overheard talk: the pair stands within this of each other (m), and you within this of them. */
const PAIR_R = 4.5;
const PAIR_NEAR = 15;
/** An exchange stops if you go this far off (m). */
const PAIR_LOST = 26;
/** Shouts from memory carry this far (m): further than a muttered bark (BARK_RANGE). */
export const SHOUT_RANGE = 40;
/** A chase going past is narrated from this far (m). */
export const NARRATE_RANGE = 38;
/** A chase is narrated at most this often (s; KEY_GAP is the floor for every key). */
export const NARRATE_GAP = 12;
/** Witnesses of something outdoors: within this of it (m). */
export const SEE_RANGE = 35;
/** A stunt in a pursuit (drift, a jump, a near miss): seen within this (m), at most one per STUNT_GAP s. */
export const STUNT_RANGE = 45;
export const STUNT_GAP = 4;
/** Sideways slide (m/s) at speed (m/s) that counts as a drift, and air time (s) that counts as a jump. */
export const DRIFT_SLIP = 4;
export const DRIFT_SPEED = 9;
export const JUMP_AIR = 0.35;
/** Running past people while wanted on foot: faster than this (m/s) is noticed within FLED_RANGE (m). */
export const FLED_SPEED = 3.5;
export const FLED_RANGE = 22;
/** An officer this close to someone who saw you (m) gets told which way you went. */
export const TIP_RANGE = 9;
/** A burning car this close to someone (m) gets shouted about. */
export const BURN_SEE = 20;
/** A bystander who saw you die / get arrested: within this (m); the line comes this long after (s). */
export const END_SEE = 30;
export const WASTED_DELAY = 1.1;
export const BUSTED_DELAY = 2.6;
/** Someone noticing you hiding: at most one this often (s). */
export const HIDE_GAP = 20;
/** An ATM this close to a mugging (m) makes it a cash-machine robbery. */
const ATM_NEAR = 4;
/** Keys spoken in a hurry (scared / shouting). */
const PANIC = new Set<string>([
  'shoutKilled', 'shoutGunWarn', 'shoutWarnOthers', 'survivorCryOut', 'shoutYouKilled', 'shoutRecognise', 'shoutCarTheft', 'shoutRunOver', 'shoutCrash',
  'stuntWow', 'chaseNarrate', 'shoutPavement', 'shoutCopWreck', 'shoutYouOnFire', 'witnessCallCar', 'witnessCallDescribe', 'copStepOut', 'copDropWeapon',
  'survivorMany', 'provokeSurvivor',
  'flee', 'cower', 'gunPointed', 'pleadForLife', 'hurtByYou', 'hurtByYouLimb', 'mugAfter', 'carjackFlee', 'carjackPassenger', 'carStolenShout',
  'knownWantedHigh', 'explosionAfter', 'seeFire', 'nearMissCar', 'copWanted', 'copWantedArmed', 'copChase', 'soldierAlarm', 'clerkRobbed',
  'gangAttack', 'roadRageShout', 'driverRage', 'squareUp', 'witnessCall',
  'shoutFamily', 'shoutShotsFired', 'shoutSawMugging', 'shoutSawAtm', 'shoutFleeingPast', 'shoutCrashStolen', 'shoutBurningCar', 'shoutPlayerDied',
]);

interface Pending {
  pedId: number;
  key: Key;
  prio: number;
  at: number;
  until: number;
}
const PENDING_MAX = 8;

interface Playing {
  a: PedState;
  b: PedState;
  ex: PickedExchange;
  i: number;
  nextAt: number;
}

/** A line's time on screen (s). */
export const lineTime = (text: string) => Math.min(9, 2 + text.length * 0.05);

export class TalkRun {
  readonly rng: Rng;
  picker: LinePicker;
  /** Every line shown (the voice sees a new serial). */
  private serial = 0;
  /** Gates: earliest sim time for the next reaction / ambient line. */
  reactAt = 0;
  ambientAt = FIRST_AMBIENT;
  /** Lean towards the better lines and the session-start boost (false: plain weighting, as before; tests). */
  static rig = true;
  readonly rig: boolean;
  /** Game time this runner started (the session start). */
  readonly startAt: number;
  private keyAt = new Map<string, number>();
  private pending: Pending[] = [];
  private scanT = 0;
  /** Last time you were in the water (people notice you're soaking). */
  wetAt = -99;
  /** The NPC-to-NPC talk being played, if any. */
  playing: Playing | null = null;
  /** Counters (tests, F3): lines shown by kind. */
  readonly stats = { convo: 0, you: 0, react: 0, ambient: 0, exchangeTurns: 0, exchanges: 0, approaches: 0, dropped: 0 };
  /** Things seen this scan (reused arrays: no allocation per step). */
  private alarmCars: { x: number; z: number }[] = [];
  private near: PedState[] = [];
  private lastBlastN = 0;
  private gunfireAt = -99;
  /** Your last crime (afterCrime / gossip talk about it). */
  private crimeAt = -99;
  private crimeKind: CrimeKind = 'other';
  private crimeX = 0;
  private crimeZ = 0;
  private gunfireX = 0;
  private gunfireZ = 0;
  private shopOf = new Map<number, ShopKind>();
  /** Result of stateKey (no object per person). */
  private sKey: Key | null = null;
  private sPrio = 0;
  /** stateKey's vehicle for the line's {car} tokens (a witness calling about a car), -1 none. */
  private sVeh = -1;
  /** What each person saw you do (witnessMemory.ts). */
  readonly memory = new WitnessMemory();
  /** Detail tokens for the line being picked (reused). */
  readonly tok: LineTokens = {};
  /** Witnesses of the event being written (reused). */
  private wit: PedState[] = [];
  /** Driving watch: the last stunt / pavement / crash seen, the car's health at the last scan. */
  private stuntAt = -99;
  private pavementAt = -99;
  private crashAt = -99;
  private vehId = -1;
  private vehHealth = 0;
  private nearMissFlag = false;
  private heliSawAt = -99;
  private heliOn = false;
  /** Your last robbery (clerks elsewhere have heard) and when you were last on the news. */
  private robberyAt = -1e9;
  private robberyBuilding = -1;
  private robberyPlace = '';
  newsYouAt = -1e9;
  private newsSeen: unknown = null;
  /** One injury event per victim per HURT_GAP s. */
  private hurtSeen = new Map<number, number>();
  /** You on foot: standing still since (hiding), the last "ran past" write. */
  private stillSince = 0;
  private fledScanAt = -99;
  /** Officers (on foot, police cars) and burning cars near you this scan (reused). */
  private copSpots: { x: number; z: number }[] = [];
  private copN = 0;
  private burnCars: { x: number; z: number }[] = [];
  /** A bystander's line after you die / are arrested: the key and when (0: none). */
  private endKey: Key | null = null;
  private endAt = 0;

  constructor(private readonly sim: Simulation) {
    this.rng = new Rng((sim.city.seed ^ TALK_SEED) >>> 0);
    this.picker = new LinePicker(BANKS, EXCHANGES, this.rng, undefined, contextBank(PASSERBY_CONTEXT));
    this.rig = TalkRun.rig;
    this.startAt = sim.time;
    this.ambientAt = sim.time + (this.rig ? FIRST_AMBIENT_START : FIRST_AMBIENT);
    this.picker.bias = this.rig ? biasFor(1) : 0;
    sim.bus.on('crime', (e) => {
      this.crimeAt = sim.time;
      this.crimeKind = crimeKindOf(e.crime, sim.time - sim.lastShotTime < 10);
      this.crimeX = e.x;
      this.crimeZ = e.z;
      // An officer down: the nearest other officer on foot calls it in.
      if (e.crime === 'policeKilled') this.officerDown(e.x, e.z);
      this.rememberCrime(e.crime, e.x, e.z, e.victims, e.vehicleId, e.byCar);
    });
    sim.bus.on('pedKilled', (e) => {
      if (!sim.killedByPlayer(e.pedId)) return;
      const p = this.pedById(e.pedId);
      if (p) this.rememberViolence(p, p.role === 'cop' ? 'copKill' : 'kill');
    });
    sim.bus.on('pedHit', (e) => {
      if (e.pedId < 0 || e.health <= 0) return;
      const last = this.hurtSeen.get(e.pedId);
      if (last !== undefined && sim.time - last < 3) return;
      const p = this.pedById(e.pedId);
      if (!p || !p.alive || p.hurtByYouAt !== sim.time) return;
      if (this.hurtSeen.size > 64) this.hurtSeen.clear();
      this.hurtSeen.set(e.pedId, sim.time);
      this.rememberViolence(p, 'hurt');
    });
    sim.bus.on('playerWasted', () => {
      this.endKey = 'shoutPlayerDied';
      this.endAt = sim.time + WASTED_DELAY;
    });
    sim.bus.on('playerBusted', () => {
      this.endKey = 'shoutArrested';
      this.endAt = sim.time + BUSTED_DELAY;
    });
    sim.bus.on('gunfire', (e) => {
      this.gunfireAt = sim.time;
      this.gunfireX = e.x;
      this.gunfireZ = e.z;
    });
  }

  /** Use other banks (tests: a small fixture; the real ones are lines/index.ts). */
  useBanks(banks: readonly Bank[], exchanges: ExchangeBank = {}, passerby: Partial<Record<PasserbyContext, LineSet[]>> = {}): void {
    this.picker = new LinePicker(banks, exchanges, this.rng, undefined, contextBank(passerby));
    this.picker.bias = this.rig ? biasFor(this.boost()) : 0;
  }

  /** Session-start boost now: 1 at the start, fading to 0 (quality.ts sessionBoost); 0 unrigged. */
  boost(): number {
    return this.rig ? sessionBoost(this.sim.time - this.startAt) : 0;
  }

  /** The ambient gap scale now (shorter at the session start). */
  private gapScale(): number {
    return 1 - START_GAP_CUT * this.boost();
  }

  // ------------------------------------------------------------ who and where

  /** What the banks filter on, for a person. */
  speakerOf(p: PedState, per: Persona = this.sim.persona(p)): Speaker {
    const s = this.sim;
    const crewKind = s.services.crewKind(p.id);
    const role = p.role === 'cop' ? (p.soldier ? 'soldier' : 'cop') : p.fixed ? 'clerk' : p.gang !== undefined ? 'gang' : crewKind === 'fire' ? 'firefighter' : crewKind === 'medic' ? 'medic' : 'civ';
    return {
      name: per.name, sex: per.sex ? 'f' : 'm', age: per.age, job: per.job, role,
      shop: p.fixed ? this.shopKindOf(p) : undefined,
      crew: p.gang === 0 ? 'rust' : p.gang === 1 ? 'verde' : undefined,
      temper: per.temper, warmth: per.warmth,
    };
  }

  /** The person at a vehicle's wheel (no ped: they're seated). */
  driverPersona(vehicleId: number): Persona {
    return personaOf(vehicleId + 0x40000, this.sim.city.seed, driverFace(vehicleId), this.sim.police.has(vehicleId));
  }

  driverSpeaker(vehicleId: number): Speaker {
    const per = this.driverPersona(vehicleId);
    return { name: per.name, sex: per.sex ? 'f' : 'm', age: per.age, job: per.job, role: this.sim.police.has(vehicleId) ? 'cop' : 'driver', temper: per.temper, warmth: per.warmth };
  }

  /** You (provoking): a man of about thirty. */
  playerSpeaker(): Speaker {
    return { name: 'You', sex: 'm', age: 'adult', role: 'civ', temper: 0.5, warmth: 0.5 };
  }

  private shopKindOf(p: PedState): ShopKind {
    let k = this.shopOf.get(p.id);
    if (k) return k;
    const f = p.fixed!;
    k = 'store';
    for (const l of this.sim.locations) {
      const c = l.building.clerk;
      if (c && Math.abs(c.x - f.x) < 0.5 && Math.abs(c.z - f.z) < 0.5) {
        k = l.kind;
        break;
      }
    }
    if (k === 'store') {
      const bi = this.sim.city.buildingAt(p.x, p.z);
      const kind = bi >= 0 ? this.sim.city.buildings[bi].interior : undefined;
      if (kind === 'diner' || kind === 'club' || kind === 'boutique' || kind === 'bank' || kind === 'gunstore' || kind === 'dealership' || kind === 'hospital' || kind === 'police') k = kind;
    }
    this.shopOf.set(p.id, k);
    if (this.shopOf.size > 256) this.shopOf.clear();
    return k;
  }

  /** When and where (a line's filters and tokens). */
  moment(x: number, z: number, crime?: CrimeKind): Moment {
    const s = this.sim;
    const d = s.city.districtAt(x, z);
    return { time: timeOfDay(s.clock * 24), weather: s.weather.kind, district: d.id, districtName: d.name, stars: s.wanted.stars, street: streetNear(s.city, x, z), crime };
  }

  /** The crime someone on the phone is calling about (witnessCall lines filter on it). */
  witnessCrime(pedId: number): CrimeKind | undefined {
    const w = this.sim.detection.witnesses.get(pedId);
    if (!w || !w.incidents.length) return undefined;
    const inc = this.sim.detection.incidents.get(w.incidents[w.incidents.length - 1]);
    return inc ? crimeKindOf(inc.crime, this.sim.time - inc.time < 10 && this.sim.time - this.sim.lastShotTime < 10) : undefined;
  }

  /** The crime people near here would be talking about (your last one, within 3 min and 150 m). */
  recentCrime(x: number, z: number): CrimeKind | undefined {
    if (this.sim.time - this.crimeAt > 180 || Math.abs(this.crimeX - x) > 150 || Math.abs(this.crimeZ - z) > 150) return undefined;
    return this.crimeKind;
  }

  voiceOf(p: PedState, per: Persona = this.sim.persona(p), key?: string): Voice {
    const panic = (key !== undefined && PANIC.has(key)) || p.mode === 'flee' || p.mode === 'cower';
    return { id: pedFace(p), sex: per.sex, years: per.years, temper: per.temper, panic, accent: this.sim.city.districtAt(p.x, p.z).id === 'westgate' ? 'gb' : 'us', radio: false };
  }

  /** A bank line (tokens filled) or null if the key has nothing for this speaker. */
  line(key: Key | Topic, sp: Speaker, x: number, z: number, other?: string, key2?: string, crime?: CrimeKind, tok?: LineTokens): string | null {
    const m = this.moment(x, z, crime);
    m.tok = tok;
    return this.picker.pick(key, sp, m, this.sim.time, other, key2);
  }

  /** "Vic, The Rusty Anchor": a handler's subtitle name. */
  handlerName(p: PedState): string {
    const den = this.sim.contracts.dens[this.sim.contracts.isHandler(p)];
    return den ? `${den.handler}, ${den.name}` : this.sim.speakerName(p);
  }

  // ------------------------------------------------------------ saying it

  /**
   * Put a line on screen (and in the voice) if nothing more important is on. Returns whether it
   * was shown.
   */
  show(text: string, o: SayOpts = {}): boolean {
    const s = this.sim;
    const prio = o.prio ?? PRIO.you;
    const cur = s.speech;
    if (cur && cur.t > 0 && !(prio > cur.prio || (prio === cur.prio && prio >= PRIO.you))) {
      this.stats.dropped++;
      return false;
    }
    const p = o.ped ?? null;
    const now = s.time;
    let voice: Voice | undefined;
    let x = s.px;
    let z = s.pz;
    let name = o.name;
    if (p) {
      const per = s.persona(p);
      voice = this.voiceOf(p, per, o.key);
      if (o.panic) voice.panic = true;
      x = p.x;
      z = p.z;
      name ??= s.speakerName(p);
      p.talkAt = now;
    } else if (o.vehicleId !== undefined) {
      const v = s.vehicleById(o.vehicleId);
      const per = this.driverPersona(o.vehicleId);
      if (v) {
        x = v.x;
        z = v.z;
      }
      voice = { id: driverFace(o.vehicleId), sex: per.sex, years: per.years, temper: per.temper, panic: !!o.panic || (o.key !== undefined && PANIC.has(o.key)), accent: s.city.districtAt(x, z).id === 'westgate' ? 'gb' : 'us', radio: !!o.radio };
      name ??= o.radio ? 'Police radio' : `${per.name}, driver`;
    }
    const t = o.t ?? lineTime(text) + (o.you ? lineTime(o.you) * 0.6 : 0);
    s.speech = { name: name ?? 'Someone', text, you: o.you, t, prio, pedId: p ? p.id : -1, key: o.key, voice, x, z, serial: ++this.serial };
    if (p) s.bus.emit('speech', { pedId: p.id });
    if (o.key) this.keyAt.set(o.key, now);
    if (prio === PRIO.convo) this.stats.convo++;
    else if (!o.bark) this.stats.you++;
    if (o.bark === 'react') this.stats.react++;
    else if (o.bark === 'ambient') this.stats.ambient++;
    else if (o.bark === 'exchange') this.stats.exchangeTurns++;
    // The gaps before the next unprompted line (from when this one ends).
    const end = now + t;
    this.reactAt = Math.max(this.reactAt, end + REACT_GAP);
    if (o.bark !== 'exchange') this.ambientAt = Math.max(this.ambientAt, end + (o.bark ? (AMBIENT_GAP + this.rng.range(0, 6)) * this.gapScale() : 3));
    return true;
  }

  /**
   * Say a bank line as this person (or from this vehicle's driver's seat), with old fixed lines to
   * fall back on while the key is empty. Returns whether a line was shown.
   */
  sayKey(key: Key, who: PedState | number, fallback: readonly string[] = fallbackLines(key), o: SayOpts = {}, key2?: string): boolean {
    const s = this.sim;
    const ped = typeof who === 'number' ? null : who;
    const sp = ped ? this.speakerOf(ped) : this.driverSpeaker(who as number);
    const v = ped ? null : s.vehicleById(who as number);
    const x = ped ? ped.x : v ? v.x : s.px;
    const z = ped ? ped.z : v ? v.z : s.pz;
    const crime = ped && (key === 'witnessCall' || key === 'witnessCallHeard') ? this.witnessCrime(ped.id) : undefined;
    const tok = this.prepTokens(ped, key, o.tokVehicle);
    const text = this.line(key, sp, x, z, undefined, key2, crime, tok) ?? (fallback.length ? this.rng.pick(fallback) : null);
    if (!text) return false;
    return this.show(text, { ...o, key, ped, vehicleId: ped ? undefined : (who as number), prio: o.prio ?? PRIO.you });
  }

  /** Something happened to this person: they may say so (a bark, through the gates). */
  react(p: PedState, key: Key, prio: number = PRIO.react, delay = 0, life = 2.5): void {
    const now = this.sim.time;
    const q = this.pending;
    for (const e of q) if (e.pedId === p.id && e.key === key) return;
    if (q.length >= PENDING_MAX) {
      // drop the oldest / least important
      let w = 0;
      for (let i = 1; i < q.length; i++) if (q[i].prio < q[w].prio || (q[i].prio === q[w].prio && q[i].until < q[w].until)) w = i;
      if (q[w].prio > prio) return;
      q.splice(w, 1);
    }
    q.push({ pedId: p.id, key, prio, at: now + delay, until: now + delay + life });
  }

  /** You started talking to this person: any overheard talk they were in stops. */
  interrupt(p: PedState): void {
    const pl = this.playing;
    if (pl && (pl.a === p || pl.b === p)) this.endExchange(false);
  }

  // ------------------------------------------------------------ memory: what people saw you do

  /** Detail tokens (lines/tokens.ts) for a line said by this person (or a driver / radio: null). */
  prepTokens(p: PedState | null, key: string, vehicleId?: number): LineTokens {
    const s = this.sim;
    const tok = this.tok;
    clearTokens(tok);
    const m = p ? this.memory.get(p.id, s.time) : undefined;
    const pv = s.mode.mode === 'driving' ? s.playerVehicle : null;
    if (m && m.car && (key === 'talkSawCarTheft' || key === 'shoutCarTheft' || key === 'recogniseCar' || key === 'afterCarTheft' || key === 'provokeWitness' || key === 'shoutCrashStolen')) {
      tok.car = m.car;
      tok.colour = m.colour;
      tok.plate = m.plate;
    } else {
      const v = vehicleId !== undefined && vehicleId >= 0 ? s.vehicleById(vehicleId) : pv;
      if (v) this.carTokens(v);
    }
    if (pv) tok.heading = headingPhrase(pv.x, pv.z, pv.vx, pv.vz, s.city.coastX(pv.z));
    else tok.heading = headingPhrase(s.px, s.pz, s.player.vx, s.player.vz, s.city.coastX(s.pz));
    if (s.gunDrawn()) tok.weapon = weaponWord(WEAPONS[s.player.weapon].id);
    else if (m && m.weapon) tok.weapon = m.weapon;
    if (m) {
      if (m.victim) {
        tok.victim = m.victim;
        tok.he = m.victimF ? 'she' : 'he';
        tok.him = m.victimF ? 'her' : 'him';
        tok.his = m.victimF ? 'her' : 'his';
      }
      if (m.kills > 0) tok.count = countWord(m.kills);
      if (m.place) tok.place = m.place;
    } else if (key === 'clerkKnowsRobbery' && this.robberyPlace) tok.place = this.robberyPlace;
    // a disguise: they can't say what you're wearing
    if (s.player.buffs.disguise <= 0 && !pv) tok.shirt = shirtOf(s.outfit);
    return tok;
  }

  private carTokens(v: VehicleState): void {
    this.tok.car = carName(v.spec.label);
    this.tok.colour = colourName(v.color);
    this.tok.plate = plateOf(v.id);
  }

  /** "the diner", else the street, else the district (tokens.ts {place}). */
  private placeAt(x: number, z: number, building: number): string {
    const c = this.sim.city;
    const kind = building >= 0 ? c.buildings[building].interior : undefined;
    return placeOf(kind) ?? streetNear(c, x, z) ?? c.districtAt(x, z).name;
  }

  /**
   * Who saw something at (x, z): ordinary people (clerks too) in the same building as it, or outdoors
   * within `range` (fills `this.wit`). Not the one it happened to (`except`).
   */
  private gather(x: number, z: number, building: number, range: number, except = -1): PedState[] {
    const s = this.sim;
    const out = this.wit;
    out.length = 0;
    const r2 = range * range;
    for (const p of s.peds) {
      if (!p.alive || p.role !== 'civ' || p.gang !== undefined || p.id === except) continue;
      const dx = p.x - x;
      const dz = p.z - z;
      if (dx * dx + dz * dz > (building >= 0 ? 60 * 60 : r2)) continue;
      const b = s.city.buildingAt(p.x, p.z);
      if (building >= 0 ? b !== building : b >= 0) continue;
      out.push(p);
      if (out.length >= 24) break;
    }
    return out;
  }

  /** You killed or hurt this person: everyone there remembers (the spree in that place counts up). */
  rememberViolence(victim: PedState, kind: 'kill' | 'copKill' | 'hurt'): void {
    const s = this.sim;
    const now = s.time;
    const b = s.city.buildingAt(victim.x, victim.z);
    const name = kind === 'hurt' ? '' : victim.role === 'cop' ? officerName(victim.id, s.city.seed, !!victim.soldier) : s.persona(victim).name;
    const female = s.persona(victim).sex === 1;
    const place = this.placeAt(victim.x, victim.z, b);
    const weapon = s.mode.mode === 'onFoot' ? weaponWord(WEAPONS[s.player.weapon].id) ?? '' : '';
    for (const p of this.gather(victim.x, victim.z, b, SEE_RANGE, victim.id)) this.memory.violence(p.id, now, kind, b, victim.x, victim.z, name, !!victim.fixed, place, weapon, female);
    // the one you hurt remembers too
    if (kind === 'hurt') this.memory.violence(victim.id, now, 'hurt', b, victim.x, victim.z, '', false, place, weapon);
  }

  /** Something else they saw (a robbery, a car taken, a crash...): written into each witness's memory. */
  rememberAt(kind: SeenKind, x: number, z: number, range: number, vehicleId = -1, except = -1, atm = false): number {
    const s = this.sim;
    const now = s.time;
    const b = s.city.buildingAt(x, z);
    const v = vehicleId >= 0 ? s.vehicleById(vehicleId) : null;
    const place = this.placeAt(x, z, b);
    const list = this.gather(x, z, b, range, except);
    for (const p of list) {
      const m = this.memory.touch(p.id, now);
      m.place = place;
      switch (kind) {
        case 'robbery': m.robbedAt = now; break;
        case 'carTheft':
          m.carTheftAt = now;
          if (v) {
            m.car = carName(v.spec.label);
            m.colour = colourName(v.color);
            m.plate = plateOf(v.id);
          }
          break;
        case 'runOver': m.runOverAt = now; break;
        case 'crash':
          m.crashAt = now;
          m.crashPlate = v ? plateOf(v.id) : '';
          break;
        case 'shots': m.shotsAt = now; break;
        case 'mugSeen':
          m.sawMugAt = now;
          m.mugAtm = atm;
          break;
        case 'pickSeen': m.sawPickAt = now; break;
        case 'smash': m.smashAt = now; break;
        case 'fled': m.fledAt = now; break;
        case 'blast': m.blastAt = now; break;
        case 'stunt': m.stuntAt = now; break;
        case 'pavement': m.pavementAt = now; break;
        case 'copWreck': m.copWreckAt = now; break;
        case 'heliLost': m.heliLostAt = now; break;
        default: break;
      }
    }
    return list.length;
  }

  private rememberCrime(c: Crime, x: number, z: number, victims?: number[], vehicleId?: number, byCar?: boolean): void {
    const s = this.sim;
    switch (c) {
      case 'storeRobbery': case 'bankRobbery': case 'heist': {
        this.rememberAt('robbery', x, z, SEE_RANGE);
        this.robberyAt = s.time;
        this.robberyBuilding = s.city.buildingAt(x, z);
        this.robberyPlace = this.placeAt(x, z, this.robberyBuilding);
        break;
      }
      case 'mugging': {
        const v = victims && victims.length ? this.pedById(victims[0]) : null;
        if (v) this.memory.touch(v.id, s.time).muggedAt = s.time;
        // the people who saw it (at a cash machine: said so)
        let atm = false;
        for (const mc of s.city.machines) if (mc.kind === 'atm' && Math.abs(mc.x - x) < ATM_NEAR && Math.abs(mc.z - z) < ATM_NEAR) atm = true;
        this.rememberAt('mugSeen', x, z, SEE_RANGE, -1, v ? v.id : -1, atm);
        break;
      }
      case 'theft':
        // a pickpocketing seen (its victim, if they noticed, is a mugging victim of sorts: they remember it too)
        this.rememberAt('pickSeen', x, z, 20, -1, victims?.[0] ?? -1);
        break;
      case 'gunfire':
        this.rememberAt('shots', x, z, SEE_RANGE);
        break;
      case 'vandalism': {
        // a parked car's glass or panels (not a camera)
        for (const v of s.vehicles) if (v.driver === 'none' && Math.abs(v.x - x) < 3.5 && Math.abs(v.z - z) < 3.5) {
          this.rememberAt('smash', x, z, SEE_RANGE, v.id);
          break;
        }
        break;
      }
      case 'carjack': case 'carTheft':
        if (vehicleId !== undefined) this.rememberAt('carTheft', x, z, SEE_RANGE, vehicleId, victims?.[0] ?? -1);
        break;
      case 'vehicularManslaughter':
        this.rememberAt('runOver', x, z, SEE_RANGE);
        break;
      case 'pedHit':
        if (byCar) this.rememberAt('runOver', x, z, SEE_RANGE, -1, victims?.[0] ?? -1);
        break;
      case 'vehicleDestroyed': case 'explosives':
        this.rememberAt('blast', x, z, SEE_RANGE + 10);
        break;
      case 'policeVehicleDestroyed': case 'policeRammed':
        this.rememberAt('copWreck', x, z, SEE_RANGE + 10);
        break;
      default: break;
    }
  }

  /** You helped this person (a street event): they remember it. */
  noteSaved(p: PedState): void {
    this.memory.touch(p.id, this.sim.time).savedAt = this.sim.time;
  }

  /** You bought something from this person. */
  notePaid(p: PedState): void {
    this.memory.touch(p.id, this.sim.time).paidAt = this.sim.time;
  }

  /**
   * Your driving, once a scan: a drift, a jump or a near miss in a chase, the pavement, a crash, the
   * helicopter losing you, a news story about you. Written into the memory of whoever saw it.
   */
  private watch(): void {
    const s = this.sim;
    const now = s.time;
    if (s.news.length && s.news[0] !== this.newsSeen) {
      this.newsSeen = s.news[0];
      if (s.news[0].you) this.newsYouAt = now;
    }
    const v = s.mode.mode === 'driving' ? s.playerVehicle : null;
    if (v && v.alive) {
      const sp = Math.hypot(v.vx, v.vz);
      const chase = s.wanted.stars > 0;
      if (chase && now - this.stuntAt > STUNT_GAP && ((Math.abs(v.slip) > DRIFT_SLIP && sp > DRIFT_SPEED) || (v.airborne && v.airTime > JUMP_AIR) || this.nearMissFlag)) {
        this.stuntAt = now;
        this.rememberAt('stunt', v.x, v.z, STUNT_RANGE);
      }
      if (sp > 8 && now - this.pavementAt > 6 && !isBoat(v) && !s.city.isOnRoad(v.x, v.z)) {
        const k = s.city.surfaceKind(v.x, v.z);
        if ((k === 'concrete' || k === 'cobbles') && s.city.buildingAt(v.x, v.z) < 0) {
          this.pavementAt = now;
          this.rememberAt('pavement', v.x, v.z, 25);
        }
      }
      if (v.id === this.vehId && this.vehHealth - v.health >= 6 && now - this.crashAt > 3) {
        this.crashAt = now;
        this.rememberAt('crash', v.x, v.z, SEE_RANGE, v.id);
      }
      this.vehId = v.id;
      this.vehHealth = v.health;
    } else this.vehId = -1;
    this.nearMissFlag = false;
    // On foot: running past people while wanted; standing still (hiding).
    if (s.mode.mode === 'onFoot' && !s.player.swimming) {
      const sp = Math.hypot(s.player.vx, s.player.vz);
      if (sp > 0.6) this.stillSince = now;
      if (s.wanted.stars > 0 && sp > FLED_SPEED && now - this.fledScanAt > 1) {
        this.fledScanAt = now;
        this.rememberAt('fled', s.px, s.pz, FLED_RANGE);
      }
    } else this.stillSince = now;
    const h = s.heli;
    if (h && h.alive && s.wanted.stars > 0) {
      if (h.seesPlayer) {
        this.heliSawAt = now;
        this.heliOn = true;
      } else if (this.heliOn && now - this.heliSawAt > 6) {
        this.heliOn = false;
        this.rememberAt('heliLost', s.px, s.pz, SEE_RANGE + 10);
      }
    } else this.heliOn = false;
  }

  /** A shout from what this person remembers (sets sKey); true if one was set. */
  private memoryShout(p: PedState, d: number): boolean {
    const s = this.sim;
    const m = this.memory.get(p.id, s.time);
    if (!m || d > SHOUT_RANGE) return false;
    const driving = s.mode.mode === 'driving';
    const sameBuilding = m.building >= 0 && s.city.buildingAt(s.px, s.pz) === m.building && s.city.buildingAt(p.x, p.z) === m.building;
    const k = shoutKeyOf(m, s.time, { d, driving, gunOut: s.gunDrawn(), sameBuilding, outdoors: s.city.buildingAt(p.x, p.z) < 0 });
    if (!k) return false;
    // at you: higher priority than a reaction (it's about you, and specific)
    const atYou = k === 'shoutYouKilled' || k === 'shoutRecognise' || k === 'recogniseCar' || k === 'shoutCarTheft';
    this.setKey(k, atYou ? PRIO.you : PRIO.react);
    return true;
  }

  /**
   * The police searching (no live fix) and an officer (or a police car) right by this person, who saw
   * you lately: they tell the officer which way you went, or cover for you if you helped them. Sets sKey.
   */
  private tipShout(p: PedState): boolean {
    if (!this.copN || p.fixed) return false;
    const s = this.sim;
    const m = this.memory.get(p.id, s.time);
    if (!m) return false;
    let near = false;
    for (let i = 0; i < this.copN; i++) {
      const c = this.copSpots[i];
      if (Math.abs(c.x - p.x) < TIP_RANGE && Math.abs(c.z - p.z) < TIP_RANGE) {
        near = true;
        break;
      }
    }
    if (!near) return false;
    const k = tipKeyOf(m, s.time);
    if (!k) return false;
    this.setKey(k, PRIO.react);
    return true;
  }

  /** It was said: that memory isn't shouted about again. */
  private shouted(p: PedState, key: Key): void {
    const m = this.memory.get(p.id, this.sim.time);
    if (m) markShouted(m, key, this.sim.time);
  }

  /**
   * T / G to this person: the situation key (and how they react) if they remember something you did, or
   * null for the usual talk. Pure policy in witnessMemory.ts.
   */
  recallFor(p: PedState, provoke: boolean): { key: Key; reaction: 'chat' | 'flee' | 'stay' | 'leave' | 'retort' } | null {
    const s = this.sim;
    const now = s.time;
    if (p.role !== 'civ' || p.gang !== undefined) return null;
    const m = this.memory.get(p.id, now);
    const per = s.persona(p);
    const wild = per.job === 'wildcard';
    const fixed = !!p.fixed;
    let key: Key | null = null;
    if (m) {
      const inPlace = m.building >= 0 && s.city.buildingAt(p.x, p.z) === m.building;
      key = provoke ? provokeKeyOf(m, now) : talkKeyOf(m, now, { clerk: fixed, inPlace, stars: s.wanted.stars, wild });
    }
    if (!key && !provoke && p.hurtByYouAt !== undefined && now - p.hurtByYouAt >= 120 && now - p.hurtByYouAt < 1800) key = 'talkShotByYouEarlier';
    if (!key && !provoke && s.wanted.stars === 0 && now - this.newsYouAt < 900 && threatLevel(s.record) >= 2 && this.rng.chance(0.4)) key = 'talkOnTheNews';
    if (!key) return null;
    if (key === 'provokeWitness') return { key, reaction: per.temper > 0.65 ? 'retort' : fixed ? 'stay' : 'flee' };
    const calm = key === 'talkSawCarTheft' || key === 'talkSawCrash' || key === 'talkSawBlast' || key === 'talkSawChase' || key === 'talkSavedByYou' || key === 'talkPaidByYou' || key === 'talkOnTheNews'
      || key === 'talkSawHiding' || key === 'talkSawSmash' || key === 'talkSawPickpocket';
    if (calm) return { key, reaction: 'chat' };
    if (fixed) return { key, reaction: 'stay' };
    return { key, reaction: wild && this.rng.chance(0.5) ? 'chat' : 'flee' };
  }

  // ------------------------------------------------------------ the step

  step(dt: number): void {
    const s = this.sim;
    if (s.player.swimming) this.wetAt = s.time;
    // New blasts: someone near one says something a moment later.
    const n = s.explosions.length;
    if (n > this.lastBlastN) for (let i = this.lastBlastN; i < n; i++) if (s.explosions[i].t === 0) this.afterBlast(s.explosions[i].x, s.explosions[i].z);
    this.lastBlastN = n;
    if (this.playing) this.stepExchange();
    if (this.endKey && (!s.death || s.time >= this.endAt)) this.endLine();
    if (s.quiet || s.death) {
      this.pending.length = 0;
      return;
    }
    // A car honking at you while you stand in the road: its driver yells.
    if (s.mode.mode === 'onFoot' && s.time >= this.reactAt && s.time - (this.keyAt.get('driverHonk') ?? -1e9) > HONK_YELL_GAP) {
      const pv = s.playerVehicle;
      for (const h of s.honks) {
        if ((pv && h.vehicleId === pv.id) || Math.abs(h.x - s.px) > 14 || Math.abs(h.z - s.pz) > 14 || !this.keyFree('driverHonk')) continue;
        this.sayKey('driverHonk', h.vehicleId, fallbackLines('driverHonk'), { prio: PRIO.react, bark: 'react' });
        break;
      }
    }
    this.scanT -= dt;
    if (this.scanT > 0) return;
    this.scanT = SCAN;
    this.scan();
  }

  /** You just died / were arrested: a bystander who saw it says something (once). */
  private endLine(): void {
    const s = this.sim;
    const key = this.endKey!;
    this.endKey = null;
    if (!s.death || s.quiet) return;
    const b = s.city.buildingAt(s.px, s.pz);
    let best: PedState | null = null;
    let bd = END_SEE;
    for (const p of s.peds) {
      if (!p.alive || p.role !== 'civ' || p.gang !== undefined || (p.down !== undefined && p.down > 0) || Math.abs(p.y - s.player.y) > 6) continue;
      const d = Math.hypot(p.x - s.px, p.z - s.pz);
      if (d < 1.5 || d >= bd || s.city.buildingAt(p.x, p.z) !== b) continue;
      bd = d;
      best = p;
    }
    if (best) this.sayKey(key, best, [], { prio: PRIO.convo, bark: 'react' });
  }

  private officerDown(x: number, z: number): void {
    let best: PedState | null = null;
    let bd = 40;
    for (const p of this.sim.peds) {
      if (p.role !== 'cop' || !p.alive || p.soldier) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > 1 && d < bd) {
        bd = d;
        best = p;
      }
    }
    if (best) this.react(best, 'copMedicCall', PRIO.react, 0.8, 5);
  }

    private afterBlast(x: number, z: number): void {
    const s = this.sim;
    let best: PedState | null = null;
    let bd = 30;
    for (const p of s.peds) {
      if (!p.alive || p.role !== 'civ' || p.gang !== undefined) continue;
      const d = Math.abs(p.x - x) + Math.abs(p.z - z);
      if (d > bd || Math.abs(p.x - s.px) + Math.abs(p.z - s.pz) > BARK_RANGE * 1.5) continue;
      bd = d;
      best = p;
    }
    if (best) this.react(best, 'explosionAfter', PRIO.react, 1.2, 3);
  }

  /** (bound once: stateKey sets its result through this, no closure per person) */
  private readonly setKey = (k: Key, prio: number): void => {
    this.sKey = k;
    this.sPrio = prio;
  };

  /** What this person might say now, from their state: sets sKey / sPrio (null: nothing). */
  private stateKey(p: PedState, d: number): void {
    const s = this.sim;
    const now = s.time;
    this.sKey = null;
    this.sPrio = PRIO.react;
    this.sVeh = -1;
    const set = this.setKey;
    const stars = s.wanted.stars;
    const gun = s.gunDrawn();
    if (p.role === 'cop') {
      if (p.soldier) {
        if (s.baseAlarm) set('soldierAlarm', PRIO.react);
        else if (p.soldier.aware > 0.35 && d < 40) set('soldierChallenge', PRIO.you);
        else if (stars === 0 && d < 12 && p.soldier.aware < 0.05 && this.rng.chance(0.06)) set('soldierChat', PRIO.overheard);
        return;
      }
      if (p.hurtByYouAt !== undefined && now - p.hurtByYouAt < 8) return set('copHurt', PRIO.you);
      // An officer who had eyes on you in the chase remembers your face (copRecogniseYou at 0 stars).
      if (stars > 0 && s.liveFix && d < 25) this.memory.touch(p.id, now).copSawAt = now;
      else if (stars === 0) {
        const cm = this.memory.get(p.id, now);
        if (cm && copKnowsYou(cm, now, d, stars, s.player.buffs.disguise > 0)) return set('copRecogniseYou', PRIO.you);
      }
      if (p.mode === 'cop' && stars > 0) {
        if (s.handsUp && d < 14) set('copSurrender', PRIO.you);
        else if (s.liveFix && d < 25) {
          const pv = s.mode.mode === 'driving' ? s.playerVehicle : null;
          if (pv && Math.hypot(pv.vx, pv.vz) < 2 && this.rng.chance(0.5)) set('copStepOut', PRIO.you);
          else set(gun ? 'copWantedArmed' : 'copChase', PRIO.you);
        }
        else if (!s.liveFix) set('copSearch', PRIO.react);
      }
      return;
    }
    if (p.id >= ACTIVITY_ID_MIN && d < 6) {
      const den = s.contracts.isHandler(p);
      if (den >= 0) {
        if (p.talkAt === undefined || now - p.talkAt > 90) set('handlerTalk', PRIO.react);
        return;
      }
      // The club's bouncer greets you as you pass (once in a while), and says nothing else.
      if (s.club.isBouncer(p)) {
        if (d < 5 && (p.talkAt === undefined || now - p.talkAt > 120)) set('bouncerTalk', PRIO.react);
        return;
      }
    }
    const crew = s.services.crewKind(p.id);
    if (crew) return set(crew === 'fire' ? 'firefighterTalk' : 'medicTalk', PRIO.overheard);
    if (p.down !== undefined && p.down > 0) return set('downed', PRIO.react);
    if (p.hurtByYouAt !== undefined && now - p.hurtByYouAt < 12) {
      if (gun && d < 10) return set('pleadForLife', PRIO.you);
      return set(p.hurtLimb ? 'hurtByYouLimb' : 'hurtByYou', PRIO.you);
    }
    const w = s.detection.witnesses.get(p.id);
    if (w && w.state === 'calling') {
      if (w.heardOnly) return set('witnessCallHeard', PRIO.you);
      // A caller who saw the car gives its kind, colour, plate and way; one who saw you on foot, your look.
      const inc = w.incidents.length ? s.detection.incidents.get(w.incidents[w.incidents.length - 1]) : undefined;
      if (inc && inc.vehicleId !== undefined && this.rng.chance(0.75)) {
        this.sVeh = inc.vehicleId;
        return set('witnessCallCar', PRIO.you);
      }
      if (s.mode.mode === 'onFoot' && this.rng.chance(0.5)) return set('witnessCallDescribe', PRIO.you);
      return set('witnessCall', PRIO.you);
    }
    // What they saw you do: shouted as it happens, at you when they see you again, for help after.
    if (this.memoryShout(p, d)) return;
    // The police searching, an officer right by them: they say which way you went (or cover for you).
    if (this.tipShout(p)) return;
    // You hiding near them.
    if (!p.fixed && (p.mode === 'walk' || p.mode === 'idle' || p.mode === 'watch' || p.mode === 'flee') && s.mode.mode === 'onFoot' && hideNoticed(stars, s.liveFix, now - this.stillSince, d) && now - (this.keyAt.get('shoutHiding') ?? -1e9) > HIDE_GAP) {
      const hm = this.memory.get(p.id, now);
      if (!hm || now - hm.hidingAt > 120) {
        this.memory.touch(p.id, now);
        return set('shoutHiding', PRIO.react);
      }
    }
    // A car on fire near them (scared or not, they shout about it).
    if (!p.fixed) for (const c of this.burnCars) if (Math.abs(c.x - p.x) < BURN_SEE && Math.abs(c.z - p.z) < BURN_SEE && this.rng.chance(0.6)) return set('shoutBurningCar', PRIO.react);
    if (p.fixed) {
      if (s.robbing && p.mode === 'cower') return set(p.brave ? 'clerkRobbedBrave' : 'clerkRobbed', PRIO.you);
      if (d < 6 && (p.talkAt === undefined || now - p.talkAt > 120) && Math.abs(p.y - s.player.y) < 2) {
        if (gun) set('clerkGunOut', PRIO.you);
        else if (stars > 0) set('clerkWantedRefuse', PRIO.react);
        else if (now - this.robberyAt < 600 && s.city.buildingAt(p.x, p.z) !== this.robberyBuilding && this.rng.chance(0.5)) set('clerkKnowsRobbery', PRIO.react);
        else set('clerkWelcome', PRIO.react);
      }
      return;
    }
    if (p.mode === 'fight' && p.fightTarget === -1) return set(p.gang !== undefined ? 'gangAttack' : 'squareUp', PRIO.you);
    if (p.mode === 'fight' && p.gang !== undefined) {
      // a crew member fighting someone else: the other crew, or the police
      const foe = this.pedById(p.fightTarget);
      if (foe && foe.role === 'cop') return set('gangFightPolice', PRIO.react);
      if (foe && foe.gang !== undefined && foe.gang !== p.gang) return set('gangRival', PRIO.react);
    }
    // the crowd at a street-race meet
    if (p.id >= ACTIVITY_ID_MIN && d < 8 && s.races.keepsPed(p.id) && this.rng.chance(0.25)) return set('racerTalk', PRIO.overheard);
    if (p.mode === 'cower') return set(gun && d < 10 && s.muggingTarget !== p ? 'pleadForLife' : 'cower', PRIO.react);
    if (p.mode === 'flee') return set('flee', PRIO.react);
    if (p.hurtOtherAt !== undefined && now - p.hurtOtherAt < 15) return set('hurtOther', PRIO.react);
    if (p.gang !== undefined) {
      if (s.gangHeat[p.gang] >= 30 && d < 14) set('gangWarn', PRIO.you);
      else if (s.gangHeat[p.gang] > 5 && d < 8) set('gangWarn', PRIO.react);
      return;
    }
    if (p.mode === 'watch' && gun && d < 14) return set('seeGun', PRIO.you);
    // Your car flying past close.
    const pv = s.playerVehicle;
    if (pv && s.mode.mode === 'driving' && d < 3.4 && s.playerSpeed() > 7) {
      if (stars > 0 && s.playerSpeed() > 12) this.nearMissFlag = true;
      return set('nearMissCar', PRIO.you);
    }
    // You, as you look right now: on fire, bleeding, in a police car, the face from the news.
    if (s.playerBurn > 0 && d < 14) return set('shoutYouOnFire', PRIO.react);
    if (s.mode.mode === 'onFoot' && d < 10 && (s.player.health < 30 || (s.player.limp ?? 0) > 0.2) && this.rng.chance(0.12)) return set('shoutYouBleeding', PRIO.react);
    if (pv && s.police.has(pv.id) && d < 18 && this.rng.chance(0.2)) return set('shoutPoliceCar', PRIO.react);
    // the car they've heard about (a reported plate): someone knows it
    if (pv && s.hotVehicles.has(pv.id) && !s.police.has(pv.id) && d < 16 && this.rng.chance(0.05)) return set('recogniseCar', PRIO.react);
    if (stars === 0 && d < 8 && p.mode === 'walk' && now - this.newsYouAt < 900 && this.rng.chance(0.03)) return set('newsSpotted', PRIO.overheard);
    // Walking into someone.
    if (s.mode.mode === 'onFoot' && d < 0.9 && p.mode !== 'idle') {
      const vx = s.player.vx, vz = s.player.vz;
      // (p.vx / vz is only a shove: a walker moves along their heading)
      const w = p.mode === 'walk' ? p.walkSpeed : 0;
      const toMe = ((s.px - p.x) * (p.vx + Math.sin(p.heading) * w) + (s.pz - p.z) * (p.vz + Math.cos(p.heading) * w)) / (d || 1);
      const toThem = ((p.x - s.px) * vx + (p.z - s.pz) * vz) / (d || 1);
      if (toThem > 1 && toThem >= toMe) return set('bumpedByYou', PRIO.you);
      if (toMe > 0.8) return set('bumpIntoYou', PRIO.you);
    }
    for (const f of s.fires) if (Math.abs(f.x - p.x) < 14 && Math.abs(f.z - p.z) < 14) return set('seeFire', PRIO.react);
    for (const c of this.alarmCars) if (Math.abs(c.x - p.x) < 25 && Math.abs(c.z - p.z) < 25) return set('carAlarmLook', PRIO.react);
    if (now - this.gunfireAt < 20 && Math.abs(this.gunfireX - p.x) < 40 && Math.abs(this.gunfireZ - p.z) < 40 && p.mode === 'walk' && this.rng.chance(0.15)) return set('copsNearby', PRIO.overheard);
    if (p.mode === 'walk' && stars > 0 && d < 14 && this.rng.chance(0.08)) return set('copsNearby', PRIO.overheard);
    if (p.mode === 'walk' && s.weather.kind === 'rain' && this.rng.chance(0.04) && s.city.buildingAt(p.x, p.z) < 0) return set('rainComplain', PRIO.overheard);
  }

  /** A person further off than BARK_RANGE: only a shout (a memory, a chase going past) reaches you. */
  private farKey(p: PedState, d: number): void {
    const s = this.sim;
    this.sKey = null;
    this.sPrio = PRIO.react;
    this.sVeh = -1;
    if (!p.alive || p.role !== 'civ' || p.gang !== undefined || (p.down !== undefined && p.down > 0)) return;
    if (this.memoryShout(p, d)) return;
    if (this.tipShout(p)) return;
    const pv = s.mode.mode === 'driving' ? s.playerVehicle : null;
    if (!pv || s.wanted.stars === 0 || d > NARRATE_RANGE || s.city.buildingAt(p.x, p.z) >= 0) return;
    // A chase tearing past: someone narrates it.
    if (s.playerSpeed() > 10 && s.time - (this.keyAt.get('chaseNarrate') ?? -1e9) > NARRATE_GAP && (p.mode === 'walk' || p.mode === 'idle' || p.mode === 'watch') && this.rng.chance(0.3)) this.setKey('chaseNarrate', PRIO.react);
    else if (s.police.has(pv.id) && d < 25 && this.rng.chance(0.1)) this.setKey('shoutPoliceCar', PRIO.react);
    else if (s.hotVehicles.has(pv.id) && d < 25 && this.rng.chance(0.04)) this.setKey('recogniseCar', PRIO.react);
  }

  private scan(): void {
    const s = this.sim;
    const now = s.time;
    const px = s.px;
    const pz = s.pz;
    const boost = this.boost();
    if (this.rig) this.picker.bias = biasFor(boost);
    // Things that make noise this scan.
    this.alarmCars.length = 0;
    this.burnCars.length = 0;
    for (const v of s.vehicles) {
      if (Math.abs(v.x - px) > 60 || Math.abs(v.z - pz) > 60) continue;
      if (v.alarm > 0 && Math.abs(v.x - px) < 40 && Math.abs(v.z - pz) < 40) this.alarmCars.push(v);
      if (v.alive && v.burning > 0 && this.burnCars.length < 4) this.burnCars.push(v);
    }
    // Officers near you while they search (a bystander may tell them where you went).
    this.copN = 0;
    if (s.wanted.stars > 0 && !s.liveFix) {
      const cs = this.copSpots;
      for (const p of s.peds) if (p.alive && p.role === 'cop' && !p.soldier && Math.abs(p.x - px) < 70 && Math.abs(p.z - pz) < 70 && this.copN < 16) {
        if (this.copN === cs.length) cs.push({ x: 0, z: 0 });
        cs[this.copN].x = p.x;
        cs[this.copN++].z = p.z;
      }
      for (const id of s.police.keys()) {
        const v = s.vehicleById(id);
        if (!v || !v.alive || Math.abs(v.x - px) > 70 || Math.abs(v.z - pz) > 70 || this.copN >= 16) continue;
        if (this.copN === cs.length) cs.push({ x: 0, z: 0 });
        cs[this.copN].x = v.x;
        cs[this.copN++].z = v.z;
      }
    }
    // Expired events go.
    const q = this.pending;
    for (let i = q.length - 1; i >= 0; i--) if (q[i].until < now) q.splice(i, 1);
    let best: PedState | null = null;
    let bestKey: Key | null = null;
    let bestPrio = -1;
    let bestScore = -Infinity;
    let bestPending = -1;
    let bestVeh = -1;
    const R2 = BARK_RANGE * BARK_RANGE;
    const SHOUT_R2 = SHOUT_RANGE * SHOUT_RANGE;
    this.watch();
    const near = this.near;
    near.length = 0;
    const pl = this.playing;
    let wildNear = false;
    for (const p of s.peds) {
      if (!p.alive) continue;
      const dx = p.x - px;
      const dz = p.z - pz;
      const d2 = dx * dx + dz * dz;
      if (Math.abs(p.y - s.player.y) > 6) continue;
      if (d2 > R2) {
        // Further off: only shouts (what they remember, a chase going past) carry this far.
        if (d2 > SHOUT_R2 || (p.talkAt !== undefined && now - p.talkAt < PERSON_GAP) || (pl && (pl.a === p || pl.b === p))) continue;
        const d = Math.sqrt(d2);
        this.farKey(p, d);
        const k = this.sKey;
        if (!k) continue;
        const score = this.sPrio * 100 - d;
        if (score > bestScore && this.keyFree(k)) {
          bestScore = score;
          best = p;
          bestKey = k;
          bestPrio = this.sPrio;
          bestPending = -1;
          bestVeh = this.sVeh;
        }
        continue;
      }
      if (near.length < 32) {
        near.push(p);
        if (p.wild) wildNear = true;
      }
      if (pl && (pl.a === p || pl.b === p)) continue;
      if (p.talkAt !== undefined && now - p.talkAt < PERSON_GAP) continue;
      const d = Math.sqrt(d2);
      this.stateKey(p, d);
      const k = this.sKey;
      if (!k) continue;
      const score = this.sPrio * 100 - d;
      if (score > bestScore && this.keyFree(k)) {
        bestScore = score;
        best = p;
        bestKey = k;
        bestPrio = this.sPrio;
        bestPending = -1;
        bestVeh = this.sVeh;
      }
    }
    for (let i = 0; i < q.length; i++) {
      const e = q[i];
      if (e.at > now) continue;
      const p = this.pedById(e.pedId);
      if (!p || !(p.alive || e.key === 'downed')) continue;
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d > BARK_RANGE * 1.5) continue;
      const score = e.prio * 100 + 50 - d;
      if (score > bestScore) {
        bestScore = score;
        best = p;
        bestKey = e.key;
        bestPrio = e.prio;
        bestPending = i;
        bestVeh = -1;
      }
    }
    if (best && bestKey) {
      const gateOk = bestPrio >= PRIO.react ? now >= this.reactAt : now >= this.ambientAt;
      if (gateOk) {
        if (bestPending >= 0) q.splice(bestPending, 1);
        const key2 = bestKey === 'handlerTalk' ? HANDLER_KEY[s.contracts.dens[s.contracts.isHandler(best)]?.kind ?? 'bar'] : bestKey === 'copWantedArmed' ? 'copDropWeapon' : undefined;
        const said = this.sayKey(bestKey, best, fallbackLines(bestKey), { prio: bestPrio, bark: bestPrio >= PRIO.react ? 'react' : 'ambient', name: key2 && bestKey === 'handlerTalk' ? this.handlerName(best) : bestKey === 'bouncerTalk' && s.city.club ? `Bouncer, ${s.city.club.name}` : undefined, tokVehicle: bestVeh >= 0 ? bestVeh : undefined }, key2);
        if (said) this.shouted(best, bestKey);
        // nothing to say (an empty key): don't ask them again for a while
        if (!said && !(s.speech && s.speech.t > 0)) best.talkAt = now - PERSON_GAP + 6;
        return;
      }
    }
    if (now < this.ambientAt || this.playing || s.mode.mode !== 'onFoot' && s.mode.mode !== 'driving') return;
    // Ambient: someone walks up to you, a remark, a police radio, two people talking.
    const r = this.rng.next();
    // (wildcards walk up to strangers three times as often)
    // (session start: a little more of both: approaches and two people talking)
    const ap = (wildNear ? 3 * APPROACH_ROLL : APPROACH_ROLL) * (1 + START_APPROACH * boost);
    const exw = 0.1 * (1 + START_EXCHANGE * boost);
    // The picked kind first; if nobody fits it, the others in turn (a street with no one
    // walking your way may still have two people talking or a police radio).
    if (r < ap) this.tryApproach() || this.tryExchange() || this.tryRemark() || this.tryRadio();
    else if (r < ap + 0.04) this.tryRemark() || this.tryExchange() || this.tryRadio();
    else if (r < ap + 0.06) this.tryRadio() || this.tryExchange() || this.tryRemark();
    else if (r < ap + 0.06 + exw) this.tryExchange() || this.tryRemark() || this.tryRadio();
  }

  private keyFree(k: string): boolean {
    const t = this.keyAt.get(k);
    return t === undefined || this.sim.time - t >= KEY_GAP;
  }

  private pedById(id: number): PedState | null {
    for (const p of this.sim.peds) if (p.id === id) return p;
    return null;
  }

  /** Someone ordinary and free to chat (not working, hurt, scared or busy). */
  private free(p: PedState): boolean {
    return p.alive && p.role === 'civ' && !p.fixed && p.gang === undefined && (p.mode === 'walk' || p.mode === 'idle') && !(p.down && p.down > 0)
      && (p.hurtByYouAt === undefined || this.sim.time - p.hurtByYouAt > 120) && (p.talkAt === undefined || this.sim.time - p.talkAt > PERSON_GAP)
      && !this.sim.services.crewKind(p.id) && !this.sim.keepsForActivity(p.id);
  }

  /** A calm stranger walking your way starts talking to you. */
  tryApproach(): boolean {
    const s = this.sim;
    if (s.mode.mode !== 'onFoot' || s.gunDrawn() || s.wanted.stars >= 4) return false;
    const wanted = s.wanted.stars > 0;
    if (wanted && !this.rng.chance(0.25)) return false;
    // (session start: a local character nearby is asked first)
    const wildFirst = this.boost() > 0.25;
    for (let pass = wildFirst ? 0 : 1; pass < 2; pass++) for (const p of this.near) {
      if (pass === 0 && !p.wild) continue;
      if (!this.free(p) || p.mode !== 'walk') continue;
      const dx = s.px - p.x;
      const dz = s.pz - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 2 || d > 10) continue;
      // not walking away (a walker moves along their heading)
      if (dx * Math.sin(p.heading) + dz * Math.cos(p.heading) < 0) continue;
      const per = s.persona(p);
      if (!p.wild && (per.warmth < 0.35 || per.temper > 0.8)) continue;
      const key: Key = wanted ? 'approachYouWanted' : 'approachYou';
      const text = this.line(key, this.speakerOf(p, per), p.x, p.z);
      if (!text) return false;
      // They stop and face you.
      p.mode = 'idle';
      p.timer = 6;
      p.vx = 0;
      p.vz = 0;
      p.heading = Math.atan2(dx, dz);
      this.show(text, { ped: p, key, prio: PRIO.react, bark: 'ambient' });
      this.stats.approaches++;
      return true;
    }
    return false;
  }

  /** A passer-by says something about you as they go by. */
  /** What a passer-by would remark on about you now (PASSERBY_CONTEXT), if anything. */
  passerbyContext(): PasserbyContext | undefined {
    const s = this.sim;
    const v = s.playerVehicle;
    if (v && s.mode.mode === 'driving') {
      if (s.playerSpeed() > 14) return 'speeding';
      return isBike(v.spec) ? 'onBike' : 'inCar';
    }
    if (s.gunDrawn()) return 'gunOut';
    if (s.player.health < 45) return 'hurt';
    if (s.player.swimming || s.time - this.wetAt < 30) return 'wet';
    for (const st of s.player.pack) if (itemSpec(st.id)?.kind === 'fish') return 'fish';
    return undefined;
  }

  private tryRemark(): boolean {
    const s = this.sim;
    if (s.mode.mode === 'driving' && s.playerSpeed() > 16) return false;
    const ctx = this.passerbyContext();
    for (const p of this.near) {
      if (!this.free(p) || p.mode !== 'walk') continue;
      const d = Math.hypot(s.px - p.x, s.pz - p.z);
      if (d > (ctx === 'speeding' ? 9 : 7) || d < 1.2) continue;
      const text = this.line('passerbyRemark', this.speakerOf(p), p.x, p.z, undefined, ctx && `passerbyRemark@${ctx}`);
      if (!text) return false;
      return this.show(text, { ped: p, key: 'passerbyRemark', prio: PRIO.overheard, bark: 'ambient' });
    }
    return false;
  }

  /** A police car's radio, heard from beside it. */
  private tryRadio(): boolean {
    const s = this.sim;
    for (const [id, u] of s.police) {
      if (u.crewOut) continue;
      const v = s.vehicleById(id);
      if (!v || !v.alive || Math.abs(v.x - s.px) > 14 || Math.abs(v.z - s.pz) > 14) continue;
      const sp = this.driverSpeaker(id);
      // In a chase the radio describes you: the car, its colour, the plate, the way you went.
      const chase = s.wanted.stars > 0 && this.picker.hasKey('copRadioChase') && this.rng.chance(0.7);
      const key: Key = chase ? 'copRadioChase' : 'copRadio';
      const text = this.line(key, sp, v.x, v.z, undefined, undefined, undefined, this.prepTokens(null, key)) ?? (chase ? this.line('copRadio', sp, v.x, v.z) : null);
      if (!text) return false;
      return this.show(text, { vehicleId: id, radio: true, key, prio: PRIO.overheard, bark: 'ambient' });
    }
    return false;
  }

  /** Two people close together near you start talking (or one on the phone). */
  tryExchange(): boolean {
    const s = this.sim;
    const near = this.near;
    // (session start: a pair with a local character in it is asked first)
    const wildFirst = this.boost() > 0.25;
    for (let pass = wildFirst ? 0 : 1; pass < 2; pass++) for (let i = 0; i < near.length; i++) {
      const a = near[i];
      const da = Math.hypot(a.x - s.px, a.z - s.pz);
      if (da > PAIR_NEAR || da < 2) continue;
      const civA = this.free(a);
      const copA = a.role === 'cop' && !a.soldier && a.mode === 'cop' && s.wanted.stars === 0;
      const gangA = a.gang !== undefined && a.mode === 'idle' && a.alive;
      if (!civA && !copA && !gangA) continue;
      for (let j = i + 1; j < near.length; j++) {
        const b = near[j];
        if (Math.abs(b.x - a.x) > PAIR_R || Math.abs(b.z - a.z) > PAIR_R) continue;
        const ok = civA ? this.free(b) : copA ? b.role === 'cop' && !b.soldier && b.mode === 'cop' : b.gang === a.gang && b.mode === 'idle' && b.alive;
        if (!ok || (pass === 0 && !a.wild && !b.wild)) continue;
        if (this.startExchange(a, b, this.topicFor(a, b, civA ? 'civ' : copA ? 'cop' : 'gang'))) return true;
      }
    }
    // Nobody in pairs: someone on their own on the phone.
    for (const a of near) {
      if (!this.free(a) || a.mode !== 'idle' || !this.rng.chance(0.12)) continue;
      if (this.startExchange(a, a, 'phone')) return true;
    }
    return false;
  }

  /** What two people would talk about, given who they are and what's going on. */
  topicFor(a: PedState, b: PedState, kind: 'civ' | 'cop' | 'gang'): Topic {
    if (kind === 'cop') return 'cops';
    if (kind === 'gang') return 'gang';
    const s = this.sim;
    const r = this.rng;
    if ((a.wild || b.wild) && r.chance(0.6 + START_WILD_TOPIC * this.boost())) return 'wildcard';
    const now = s.time;
    const pa = s.persona(a);
    const pb = s.persona(b);
    // What they saw themselves: talk about exactly that (the shoot-up, the chase, the car).
    const ma = this.memory.get(a.id, now) ?? this.memory.get(b.id, now);
    if (ma && r.chance(0.8)) {
      if (ma.kills > 0 && now - ma.copKillAt < 600) return 'afterCopKilled';
      if ((ma.kills > 0 && now - ma.killAt < 600) || (ma.hurts > 0 && now - ma.hurtAt < 600)) return 'afterShootout';
      if (now - ma.runOverAt < 600) return 'afterRunOver';
      if (now - ma.robbedAt < 600) return 'afterRobbery';
      if (now - ma.blastAt < 600) return 'afterBlast';
      if (now - Math.max(ma.stuntAt, ma.pavementAt, ma.copWreckAt, ma.heliLostAt, ma.crashAt) < 300) return 'afterChase';
      if (ma.car && now - ma.carTheftAt < 600) return 'afterCarTheft';
    }
    if ((now - this.gunfireAt < 90 || s.explosions.length > 0 || this.recentCrime(a.x, a.z)) && r.chance(0.6)) return 'afterCrime';
    if ((s.wanted.stars > 0 || s.gunDrawn() || threatLevel(s.record) >= 3) && r.chance(0.5)) return 'aboutPlayer';
    if (s.weather.kind === 'rain' && r.chance(0.4)) return 'rain';
    const night = timeOfDay(s.clock * 24) === 'night';
    if (night && r.chance(0.4)) return 'night';
    if (pa.age === 'old' && pb.age === 'old' && r.chance(0.5)) return 'oldTimers';
    if (pa.age === 'young' && pb.age === 'young' && r.chance(0.4)) return 'youngsters';
    if (pa.job === pb.job && r.chance(0.6)) return 'coworkers';
    if ((pa.job === 'parent' || pb.job === 'parent') && r.chance(0.3)) return 'parentKid';
    if (r.chance(0.12)) return 'gossip';
    return r.pick(GENERAL);
  }

  /** Start NPC-to-NPC talk on a topic (smalltalk if none fits). */
  startExchange(a: PedState, b: PedState, topic: Topic): boolean {
    const s = this.sim;
    const sa = this.speakerOf(a);
    const sb = a === b ? sa : this.speakerOf(b);
    const m = this.moment(a.x, a.z, topic === 'afterCrime' || topic === 'gossip' || topic === 'aboutPlayer' ? this.recentCrime(a.x, a.z) : undefined);
    const own = topic === 'afterShootout' || topic === 'afterChase' || topic === 'afterCarTheft' || topic === 'afterRobbery' || topic === 'afterRunOver' || topic === 'afterBlast' || topic === 'afterCopKilled';
    if (own) m.tok = this.prepTokens(this.memory.get(a.id, s.time) ? a : b, topic);
    let ex = this.picker.pickExchange(topic, sa, sb, m, s.time);
    if (!ex && own) {
      m.crime = this.recentCrime(a.x, a.z);
      ex = this.picker.pickExchange('afterCrime', sa, sb, m, s.time);
    }
    if (!ex && topic !== 'phone' && a !== b) ex = this.picker.pickExchange('smalltalk', sa, sb, m, s.time);
    if (!ex) return false;
    // A one-person topic: everything is said by `a`.
    if (a === b) for (const t of ex.turns) t.who = 0;
    this.playing = { a, b, ex, i: 0, nextAt: s.time };
    for (const p of a === b ? [a] : [a, b]) {
      p.vx = 0;
      p.vz = 0;
      if (p.role === 'civ' && p.gang === undefined) {
        p.mode = 'idle';
        p.timer = 6;
      }
    }
    if (a !== b) {
      a.heading = Math.atan2(b.x - a.x, b.z - a.z);
      b.heading = Math.atan2(a.x - b.x, a.z - b.z);
    }
    this.stats.exchanges++;
    return true;
  }

  private stepExchange(): void {
    const s = this.sim;
    const pl = this.playing!;
    const { a, b } = pl;
    const civ = a.role === 'civ' && a.gang === undefined;
    const busy = (p: PedState) => !p.alive || (p.down !== undefined && p.down > 0) || (civ ? p.mode !== 'idle' : p.mode === 'fight' || p.mode === 'flee');
    if (busy(a) || busy(b) || s.quiet || s.death || Math.hypot(a.x - s.px, a.z - s.pz) > PAIR_LOST) {
      this.endExchange(true);
      return;
    }
    if (s.time < pl.nextAt) return;
    if (pl.i >= pl.ex.turns.length) {
      this.endExchange(true);
      return;
    }
    const turn = pl.ex.turns[pl.i++];
    const who = turn.who === 0 ? a : b;
    const other = turn.who === 0 ? b : a;
    if (!this.show(turn.text, { ped: who, prio: PRIO.overheard, key: pl.ex.topic, bark: 'exchange' })) {
      this.endExchange(false);
      return;
    }
    const dur = s.speech!.t;
    pl.nextAt = s.time + dur + 0.35;
    // Keep them standing there till it's done; face whoever is talking.
    for (const p of [a, b]) if (civ) p.timer = Math.max(p.timer, dur + 2);
    if (a !== b) other.heading = Math.atan2(who.x - other.x, who.z - other.z);
  }

  private endExchange(release: boolean): void {
    const pl = this.playing;
    this.playing = null;
    if (!pl) return;
    this.ambientAt = Math.max(this.ambientAt, this.sim.time + (AMBIENT_GAP + this.rng.range(4, 12)) * this.gapScale());
    if (release) for (const p of [pl.a, pl.b]) if (p.alive && p.mode === 'idle' && p.role === 'civ' && p.gang === undefined && !p.fixed) p.timer = Math.min(p.timer, 0.8);
  }
}

/** The den's own handler key (mixed with the generic handlerTalk). */
const HANDLER_KEY: Record<string, Key> = { bar: 'handlerTalkBar', laundromat: 'handlerTalkLaundromat', poolhall: 'handlerTalkPool' };
/** Activity people's ids start here (handlers among them). */
const ACTIVITY_ID_MIN = 3_000_000;

/** The sim's crimes as people talk about them (When.crime). `shot`: a gun was fired lately. */
export function crimeKindOf(c: Crime, shot: boolean): CrimeKind {
  switch (c) {
    case 'gunfire': case 'explosives': return 'shooting';
    case 'storeRobbery': case 'bankRobbery': case 'heist': case 'safeCracking': case 'theft': case 'burglary': return 'robbery';
    case 'mugging': return 'mugging';
    case 'carjack': case 'carTheft': return 'carjack';
    case 'assault': case 'pedHit': case 'assaultPolice': return 'assault';
    case 'pedKilled': case 'policeKilled': return shot ? 'shooting' : 'assault';
    default: return 'other';
  }
}

/** PASSERBY_CONTEXT's sets under 'passerbyRemark@<situation>' keys. */
function contextBank(ctx: Partial<Record<PasserbyContext, LineSet[]>>): Bank {
  const b: Bank = {};
  for (const k of Object.keys(ctx) as PasserbyContext[]) b[`passerbyRemark@${k}`] = ctx[k] ?? [];
  return b;
}

const GENERAL: Topic[] = ['smalltalk', 'smalltalk', 'friends', 'couple', 'argument', 'directions', 'gossip'];

/** Spoken name for a cop (stable surname). */
export function officerName(id: number, seed: number, soldier: boolean): string {
  return `${soldier ? 'Private' : 'Officer'} ${surnameOf(id, seed)}`;
}

export { PLAYER_FACE };
