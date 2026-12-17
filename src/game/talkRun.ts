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
import { PASSERBY_CONTEXT, type PasserbyContext } from '../systems/lines';
import type { CrimeKind } from '../systems/lines/types';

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
/** Keys spoken in a hurry (scared / shouting). */
const PANIC = new Set<string>([
  'flee', 'cower', 'gunPointed', 'pleadForLife', 'hurtByYou', 'hurtByYouLimb', 'mugAfter', 'carjackFlee', 'carjackPassenger', 'carStolenShout',
  'knownWantedHigh', 'explosionAfter', 'seeFire', 'nearMissCar', 'copWanted', 'copWantedArmed', 'copChase', 'soldierAlarm', 'clerkRobbed',
  'gangAttack', 'roadRageShout', 'driverRage', 'squareUp', 'witnessCall',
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
  line(key: Key | Topic, sp: Speaker, x: number, z: number, other?: string, key2?: string, crime?: CrimeKind): string | null {
    return this.picker.pick(key, sp, this.moment(x, z, crime), this.sim.time, other, key2);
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
    const text = this.line(key, sp, x, z, undefined, key2, crime) ?? (fallback.length ? this.rng.pick(fallback) : null);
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

  // ------------------------------------------------------------ the step

  step(dt: number): void {
    const s = this.sim;
    if (s.player.swimming) this.wetAt = s.time;
    // New blasts: someone near one says something a moment later.
    const n = s.explosions.length;
    if (n > this.lastBlastN) for (let i = this.lastBlastN; i < n; i++) if (s.explosions[i].t === 0) this.afterBlast(s.explosions[i].x, s.explosions[i].z);
    this.lastBlastN = n;
    if (this.playing) this.stepExchange();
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
      if (p.mode === 'cop' && stars > 0) {
        if (s.handsUp && d < 14) set('copSurrender', PRIO.you);
        else if (s.liveFix && d < 25) set(gun ? 'copWantedArmed' : 'copChase', PRIO.you);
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
    }
    const crew = s.services.crewKind(p.id);
    if (crew) return set(crew === 'fire' ? 'firefighterTalk' : 'medicTalk', PRIO.overheard);
    if (p.down !== undefined && p.down > 0) return set('downed', PRIO.react);
    if (p.hurtByYouAt !== undefined && now - p.hurtByYouAt < 12) {
      if (gun && d < 10) return set('pleadForLife', PRIO.you);
      return set(p.hurtLimb ? 'hurtByYouLimb' : 'hurtByYou', PRIO.you);
    }
    const w = s.detection.witnesses.get(p.id);
    if (w && w.state === 'calling') return set(w.heardOnly ? 'witnessCallHeard' : 'witnessCall', PRIO.you);
    if (p.fixed) {
      if (s.robbing && p.mode === 'cower') return set(p.brave ? 'clerkRobbedBrave' : 'clerkRobbed', PRIO.you);
      if (d < 6 && (p.talkAt === undefined || now - p.talkAt > 120) && Math.abs(p.y - s.player.y) < 2) {
        if (gun) set('clerkGunOut', PRIO.you);
        else if (stars > 0) set('clerkWantedRefuse', PRIO.react);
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
    if (pv && s.mode.mode === 'driving' && d < 3.4 && s.playerSpeed() > 7) return set('nearMissCar', PRIO.you);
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

  private scan(): void {
    const s = this.sim;
    const now = s.time;
    const px = s.px;
    const pz = s.pz;
    const boost = this.boost();
    if (this.rig) this.picker.bias = biasFor(boost);
    // Things that make noise this scan.
    this.alarmCars.length = 0;
    for (const v of s.vehicles) if (v.alarm > 0 && Math.abs(v.x - px) < 40 && Math.abs(v.z - pz) < 40) this.alarmCars.push(v);
    // Expired events go.
    const q = this.pending;
    for (let i = q.length - 1; i >= 0; i--) if (q[i].until < now) q.splice(i, 1);
    let best: PedState | null = null;
    let bestKey: Key | null = null;
    let bestPrio = -1;
    let bestScore = -Infinity;
    let bestPending = -1;
    const R2 = BARK_RANGE * BARK_RANGE;
    const near = this.near;
    near.length = 0;
    const pl = this.playing;
    let wildNear = false;
    for (const p of s.peds) {
      if (!p.alive) continue;
      const dx = p.x - px;
      const dz = p.z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 > R2 || Math.abs(p.y - s.player.y) > 6) continue;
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
      }
    }
    if (best && bestKey) {
      const gateOk = bestPrio >= PRIO.react ? now >= this.reactAt : now >= this.ambientAt;
      if (gateOk) {
        if (bestPending >= 0) q.splice(bestPending, 1);
        const key2 = bestKey === 'handlerTalk' ? HANDLER_KEY[s.contracts.dens[s.contracts.isHandler(best)]?.kind ?? 'bar'] : undefined;
        const said = this.sayKey(bestKey, best, fallbackLines(bestKey), { prio: bestPrio, bark: bestPrio >= PRIO.react ? 'react' : 'ambient', name: key2 ? this.handlerName(best) : undefined }, key2);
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
      const text = this.line('copRadio', sp, v.x, v.z);
      if (!text) return false;
      return this.show(text, { vehicleId: id, radio: true, key: 'copRadio', prio: PRIO.overheard, bark: 'ambient' });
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
    let ex = this.picker.pickExchange(topic, sa, sb, m, s.time);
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
