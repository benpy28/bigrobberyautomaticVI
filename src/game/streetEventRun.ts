/**
 * Witnessed street events in the running game (streetEvents.ts has the pure parts). One at a time,
 * rare, from its own Rng stream; the people in them come from the activities' id range and are put
 * out of your sight. You notice by sound and the subtitle line; no markers.
 */
import { Rng } from '../core/rng';
import { dist } from '../core/math';
import type { InputFrame } from '../core/input';
import { scare, type PedState } from '../ai/peds';
import type { VehicleInput, VehicleState } from '../vehicle/vehicle';
import { speed } from '../vehicle/vehicle';
import { POLICE_KINDS } from '../vehicle/specs';
import {
  BAG_CASH, EVENT_GAP, EVENT_LIFE, EVENT_RING, FIRST_EVENT, isNight, pickEvent, REWARD, SHOUTS, StreetEventKind, THANKS,
} from '../systems/streetEvents';
import { countOf, takeFromPack } from '../systems/inventory';
import type { Simulation } from './simulation';

/** You hear it from here. */
const EARSHOT = 60;
/** Pointing a gun at a mugger within this sends him running. */
const SCARE_OFF = 15;

export interface StreetEvent {
  kind: StreetEventKind;
  t: number;
  x: number;
  z: number;
  culprit: number;
  /** A second culprit (the other one in a fight). */
  culprit2: number;
  victim: number;
  /** The drunk's car. */
  car: number;
  phase: 'on' | 'bag' | 'return' | 'over';
  bagX: number;
  bagZ: number;
  heard: boolean;
  stopped: number;
}

export class StreetEventRun {
  ev: StreetEvent | null = null;
  /** Seconds to the next one. */
  timer = FIRST_EVENT;
  /** Other people it's no crime to stop (a thief at a parked car...): id -> until. */
  private marked = new Map<number, number>();
  private rng: Rng;

  constructor(private readonly sim: Simulation) {
    this.rng = new Rng((sim.city.seed ^ 0x57e7) >>> 0);
  }

  /** Stopping this person is no assault (a thief, a mugger, a brawler, a drunk at the wheel). */
  isCulprit(id: number): boolean {
    const e = this.ev;
    if (e && e.phase !== 'over' && (id === e.culprit || id === e.culprit2)) return true;
    const until = this.marked.get(id);
    return until !== undefined && until > this.sim.time;
  }

  /** Someone up to no good in the ambient life (a car break-in): fair game for a minute. */
  mark(id: number): void {
    this.marked.set(id, this.sim.time + 60);
  }

  keepsPed(id: number): boolean {
    const e = this.ev;
    return !!e && e.phase !== 'over' && (id === e.culprit || id === e.culprit2 || id === e.victim);
  }

  get drunkCar(): number {
    return this.ev && this.ev.kind === 'drunk' && this.ev.phase === 'on' ? this.ev.car : -1;
  }

  /** The drunk at the wheel: drifting from side to side, speeding up and lifting off. In place: no allocation. */
  weave(v: VehicleState, inp: VehicleInput): void {
    const t = this.sim.time + v.id;
    inp.steer = Math.max(-1, Math.min(1, inp.steer + Math.sin(t * 1.3) * 0.4 + Math.sin(t * 0.47) * 0.25));
    if (Math.sin(t * 0.8) > 0.6) inp.throttle = Math.min(1, inp.throttle + 0.4);
  }

  prompt(): string | null {
    const e = this.ev;
    const s = this.sim;
    if (!e) return null;
    if (e.phase === 'bag' && dist(e.bagX, e.bagZ, s.px, s.pz) < 1.8) return 'Hold [E]: pick up the bag';
    const t = s.talkTarget;
    if (e.phase === 'return' && t && t.id === e.victim) return '[T] Give the bag back';
    if (e.kind === 'clubfight' && e.phase === 'on' && t && (t.id === e.culprit || t.id === e.culprit2)) return '[T] Break it up';
    return null;
  }

  objective(): { label: string; x: number; z: number; marker: boolean; subtle: boolean } | null {
    const e = this.ev;
    if (!e || e.kind !== 'snatch' || e.phase !== 'return') return null;
    const v = this.ped(e.victim);
    if (!v) return null;
    return { label: 'Give the bag back to its owner (T), or keep it', x: v.x, z: v.z, marker: false, subtle: false };
  }

  /** T at someone in the event. */
  talk(p: PedState): boolean {
    const e = this.ev;
    const s = this.sim;
    if (!e) return false;
    if (e.phase === 'return' && p.id === e.victim && countOf(s.player.pack, 'handbag') > 0) {
      takeFromPack(s.player, 'handbag', 1);
      const reward = this.rng.int(REWARD.snatch[0], REWARD.snatch[1]);
      const thanks = this.rng.pick(THANKS);
      s.talk.noteSaved(p);
      s.say(s.talk.line('afterYouHelped', s.talk.speakerOf(p), p.x, p.z) ?? thanks, { ped: p, key: 'afterYouHelped', prio: 3 });
      s.addCash(reward, 'A thank-you for the bag');
      this.end();
      return true;
    }
    if (e.kind === 'clubfight' && e.phase === 'on' && (p.id === e.culprit || p.id === e.culprit2)) {
      for (const id of [e.culprit, e.culprit2]) {
        const q = this.ped(id);
        if (q && q.alive && q.mode === 'fight') {
          q.mode = 'walk';
          q.fightTarget = -1;
        }
      }
      s.say(this.rng.pick(['Alright, alright. We\'re done.', 'He started it! ...Fine.', 'Yeah, okay. Not worth it.']), { ped: p, t: 2.6, prio: 3 });
      this.end();
      return true;
    }
    return false;
  }

  /** Go through a bag you kept (the inventory's "use"): the cash in it. */
  openBag(): number {
    return this.rng.int(BAG_CASH[0], BAG_CASH[1]);
  }

  step(input: InputFrame, dt: number): void {
    const s = this.sim;
    if (this.marked.size) for (const [id, until] of this.marked) if (until <= s.time) this.marked.delete(id);
    const e = this.ev;
    if (!e) {
      this.timer -= dt;
      if (this.timer > 0) return;
      this.timer = this.rng.range(EVENT_GAP[0], EVENT_GAP[1]);
      if (s.death || s.wanted.stars > 0 || s.metro || s.riding) return;
      this.start();
      return;
    }
    e.t += dt;
    // You hear it: the shout on the subtitle line (or a horn going for the drunk).
    if (!e.heard && dist(e.x, e.z, s.px, s.pz) < EARSHOT) {
      e.heard = true;
      s.say(this.rng.pick(SHOUTS[e.kind]), { name: e.kind === 'drunk' ? 'Passer-by' : 'Someone', t: 3, panic: true });
    }
    switch (e.kind) {
      case 'snatch': this.stepSnatch(e, input); break;
      case 'holdup': this.stepHoldup(e); break;
      case 'clubfight': this.stepClubFight(e); break;
      case 'drunk': this.stepDrunk(e, dt); break;
    }
    if (this.ev && this.ev.phase !== 'return' && this.ev.t > EVENT_LIFE[this.ev.kind] + (this.ev.phase === 'bag' ? 60 : 0)) this.end();
  }

  // ------------------------------------------------------------ starting one

  private start(): void {
    const s = this.sim;
    const hour = s.clock * 24;
    const club = isNight(hour) ? this.clubDoor() : null;
    const kind = pickEvent({ hour, driving: s.mode.mode === 'driving', clubNear: !!club }, this.rng);
    this.begin(kind, club);
  }

  /** Set one going now (the timer's pick, or a test's). False if there was nowhere to put it. */
  begin(kind: StreetEventKind, club: { x: number; z: number } | null = null): boolean {
    const s = this.sim;
    if (kind === 'drunk') {
      this.startDrunk();
      return !!this.ev;
    }
    const spot = kind === 'clubfight' && club ? club : this.spotOutOfView();
    if (!spot) return false;
    const ev: StreetEvent = { kind, t: 0, x: spot.x, z: spot.z, culprit: -1, culprit2: -1, victim: -1, car: -1, phase: 'on', bagX: 0, bagZ: 0, heard: false, stopped: 0 };
    if (kind === 'snatch') {
      const v = s.spawnPedFrom(this.rng, spot.x, spot.z);
      v.mode = 'idle';
      v.timer = 1e9;
      v.armed = false;
      const th = s.spawnPedFrom(this.rng, spot.x + 1.2, spot.z + 0.6);
      th.armed = false;
      th.brave = false;
      th.shirt = 0x222222;
      th.runSpeed = 5.6;
      // He runs past you: to a spot well beyond you on the far side.
      const dx = s.px - spot.x;
      const dz = s.pz - spot.z;
      const l = Math.hypot(dx, dz) || 1;
      th.mode = 'flee';
      th.timer = 999;
      th.threatX = spot.x;
      th.threatZ = spot.z;
      th.coverX = s.px + (dx / l) * 50;
      th.coverZ = s.pz + (dz / l) * 50;
      th.navT = 0;
      v.heading = Math.atan2(th.x - v.x, th.z - v.z);
      ev.victim = v.id;
      ev.culprit = th.id;
    } else if (kind === 'holdup') {
      const v = s.spawnPedFrom(this.rng, spot.x, spot.z);
      const m = s.spawnPedFrom(this.rng, spot.x + 1.6, spot.z);
      v.mode = 'cower';
      v.timer = 1e9;
      v.armed = false;
      m.armed = true;
      m.brave = this.rng.chance(0.35);
      m.mode = 'idle';
      m.timer = 1e9;
      m.shirt = 0x1d3557;
      m.heading = Math.atan2(v.x - m.x, v.z - m.z);
      v.heading = Math.atan2(m.x - v.x, m.z - v.z);
      ev.victim = v.id;
      ev.culprit = m.id;
    } else {
      const a = s.spawnPedFrom(this.rng, spot.x - 0.8, spot.z);
      const b = s.spawnPedFrom(this.rng, spot.x + 0.8, spot.z);
      a.armed = b.armed = false;
      s.startFight(a, b.id);
      s.startFight(b, a.id);
      a.fists = b.fists = true;
      a.timer = b.timer = 40;
      ev.culprit = a.id;
      ev.culprit2 = b.id;
    }
    this.ev = ev;
    return true;
  }

  private startDrunk(): void {
    const s = this.sim;
    let pick: VehicleState | null = null;
    for (const b of s.traffic.values()) {
      const v = s.vehicleById(b.vehicleId);
      if (!v || !v.alive || v.driver !== 'npc' || POLICE_KINDS.includes(v.spec.kind) || v.spec.kind === 'bus' || v.spec.body === 'bike' || speed(v) < 4) continue;
      const d = dist(v.x, v.z, s.px, s.pz);
      if (d < 50 || d > 160) continue;
      pick = v;
      break;
    }
    if (!pick) return;
    this.ev = { kind: 'drunk', t: 0, x: pick.x, z: pick.z, culprit: -1, culprit2: -1, victim: -1, car: pick.id, phase: 'on', bagX: 0, bagZ: 0, heard: false, stopped: 0 };
  }

  private spotOutOfView(): { x: number; z: number } | null {
    const s = this.sim;
    const ring = s.nodesNear('peds', s.px, s.pz, EVENT_RING[0], EVENT_RING[1]);
    for (let i = 0; i < 10 && ring.length; i++) {
      const n = s.city.peds.nodes[ring[this.rng.int(0, ring.length - 1)]];
      if (s.inView(n.x, n.z) || s.city.waterAt(n.x, n.z)) continue;
      return { x: n.x, z: n.z };
    }
    return null;
  }

  /** The street outside a club's door within ~120 m, out of sight. */
  private clubDoor(): { x: number; z: number } | null {
    const s = this.sim;
    for (const b of s.city.buildings) {
      if (b.interior !== 'club') continue;
      const d = b.door;
      const x = d.x + Math.sin(d.facing) * 3;
      const z = d.z + Math.cos(d.facing) * 3;
      const dd = dist(x, z, s.px, s.pz);
      if (dd < EVENT_RING[0] || dd > 120 || s.inView(x, z)) continue;
      return { x, z };
    }
    return null;
  }

  // ------------------------------------------------------------ each kind

  private stepSnatch(e: StreetEvent, input: InputFrame): void {
    const s = this.sim;
    if (e.phase === 'on') {
      const th = this.ped(e.culprit);
      if (!th) return this.end();
      e.x = th.x;
      e.z = th.z;
      // Stopped: knocked down, hurt or dead, he drops the bag (and runs for it if he can).
      const hurt = th.maxHealth !== undefined && th.health < th.maxHealth;
      if (!th.alive || th.down || hurt) {
        e.phase = 'bag';
        e.bagX = th.x;
        e.bagZ = th.z;
        if (th.alive && !th.down) scare(th, s.px, s.pz, 1, 20);
        return;
      }
      if (e.t > 6 && dist(th.x, th.z, s.px, s.pz) > 130) this.end(); // got away
      return;
    }
    if (e.phase === 'bag') {
      if (input.rob && s.mode.mode === 'onFoot' && dist(e.bagX, e.bagZ, s.px, s.pz) < 1.8) {
        if (!s.receiveItem('handbag', 1)) return;
        e.phase = 'return';
        s.notify('Got the bag back. Give it to its owner (T), or keep it.');
      }
      return;
    }
    if (e.phase === 'return') {
      const v = this.ped(e.victim);
      // Owner gone (or you left town with it): it's yours now.
      if (!v || !v.alive || dist(v.x, v.z, s.px, s.pz) > 250 || countOf(s.player.pack, 'handbag') === 0) this.end();
    }
  }

  private stepHoldup(e: StreetEvent): void {
    const s = this.sim;
    const m = this.ped(e.culprit);
    const v = this.ped(e.victim);
    if (!m || !v || !v.alive) return this.end();
    const hurt = m.maxHealth !== undefined && m.health < m.maxHealth;
    const d = dist(m.x, m.z, s.px, s.pz);
    const facedDown = s.gunDrawn() && d < SCARE_OFF && s.clearShot(m.x, m.y + 1.5, m.z, s.px, s.player.y + 1.2, s.pz);
    if (e.phase === 'on' && (!m.alive || m.down || hurt || facedDown || (d < 2.2 && s.mode.mode === 'onFoot'))) {
      // Interrupted: he runs, or (a brave one) turns on you.
      if (m.alive && !m.down) {
        if (m.brave) s.startFight(m, -1);
        else scare(m, s.px, s.pz, 1, 20);
      }
      v.mode = 'idle';
      v.timer = 1e9;
      e.phase = 'return';
      e.t = 0;
      return;
    }
    if (e.phase === 'return') {
      // Saved: the victim thanks you once you come over (and he's not still shooting at you).
      if (dist(v.x, v.z, s.px, s.pz) < 6 && m.mode !== 'fight') {
        const thanks = this.rng.pick(THANKS);
        s.talk.noteSaved(v);
        s.say(s.talk.line('afterYouHelped', s.talk.speakerOf(v), v.x, v.z) ?? thanks, { ped: v, key: 'afterYouHelped' });
        s.addCash(this.rng.int(REWARD.holdup[0], REWARD.holdup[1]), 'A thank-you for stopping a hold-up');
        this.end();
      } else if (e.t > 40) this.end();
      return;
    }
    if (e.t > 14) {
      // Nobody stepped in: he takes the wallet and goes; she runs and calls it in.
      v.wallet = 0;
      m.mode = 'walk';
      scare(v, m.x, m.z, 1, 12);
      s.requestResponse(v.x, v.z);
      this.end();
    }
  }

  private stepClubFight(e: StreetEvent): void {
    const a = this.ped(e.culprit);
    const b = this.ped(e.culprit2);
    if (!a || !b || !a.alive || !b.alive || (a.mode !== 'fight' && b.mode !== 'fight')) this.end();
  }

  private stepDrunk(e: StreetEvent, dt: number): void {
    const s = this.sim;
    const v = s.vehicleById(e.car);
    if (!v || !v.alive || v.driver !== 'npc' || !s.traffic.has(v.id)) return this.end();
    e.x = v.x;
    e.z = v.z;
    // A horn going now and then (others leaning on theirs at him).
    if (e.heard && Math.sin(s.time * 2.1) > 0.97) s.honks.push({ x: v.x, z: v.z, vehicleId: v.id });
    e.stopped = speed(v) < 1 ? e.stopped + dt : 0;
    if (e.stopped > 3) {
      // Boxed in or into something: he gets out, swaying, and somebody calls it in.
      const boxed = !!s.playerVehicle && dist(s.playerVehicle.x, s.playerVehicle.z, v.x, v.z) < 12;
      s.stopDrunk(v);
      if (boxed) s.notify('You stopped the drunk driver. Somebody\'s calling it in.');
      this.end();
    }
  }

  private end(): void {
    this.ev = null;
  }

  private ped(id: number): PedState | null {
    if (id < 0) return null;
    for (const p of this.sim.peds) if (p.id === id) return p;
    return null;
  }
}
