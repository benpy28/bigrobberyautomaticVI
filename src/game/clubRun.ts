/**
 * The Bare Minimum (world/stripClub.ts) in the running game: the Strip's gentlemen's club, kept
 * non-graphic (clubwear, dancing, deadpan lines). Rules and prices: systems/club.ts.
 *
 * - People (while you're within CREW_NEAR of the door, spawned out of sight from the activity id range on
 *   their own Rng stream; gone past CREW_FAR once out of sight): the bouncer at the rope (fixed), a
 *   bartender behind the bar, a DJ behind the booth, dancers (2 by day, 4 from 21:00 to 04:00) on a stage
 *   rota (`onPole`: a set on a pole, then working the floor) and customers on the stools and sofas and at
 *   the stage (2 by day, 7 at night). Calm, they are moved here (`holdPed`, no AI); anything that sets them
 *   off (a gun, a punch, gunfire, recognising a fugitive) hands them back to the ordinary civilian AI: they
 *   cower, flee, phone it in, like anyone in any building.
 * - The door: a gun out, a ban or no money for the night's cover and he keeps you out (pushed back onto
 *   the carpet). Cover at night is paid on the way in.
 * - Inside (E, gun away): tip the dancer on the pole nearest you (TIPS), buy a drink at the bar (tipsy:
 *   the renderer sways the camera, so the crosshair), a private dance from a dancer on the floor (her rate,
 *   PRIVATE_TIME s on the VIP sofa; E or walking off ends it). T talks to anyone (their own line keys).
 * - Trouble: punching anyone in here, or a gun out where the bouncer can see it from the door, and he
 *   throws you out (onto the pavement, banned for BAN_TIME). Crimes are reported by the usual rules.
 * - Robbery: gun out, hold E at the bar while the bartender is there (a store robbery); with him gone,
 *   empty the till behind the bar yourself (theft).
 * - A regular: tip or book the same dancer REGULAR_AT times (one per set) and she texts you her number;
 *   now and then a tip-off about a heist target (Phone > Work > Contacts).
 */
import { Rng } from '../core/rng';
import { dist } from '../core/math';
import { ageCodeOfFace, sexOfFace } from '../core/personTraits';
import type { InputFrame } from '../core/input';
import type { PedState } from '../ai/peds';
import { selectWeapon } from '../player/player';
import type { Simulation } from './simulation';
import { clubLayout, type ClubLayout, type ClubSpot } from '../world/stripClub';
import {
  BAN_TIME, becomesRegular, clubRoster, clubStaffing, coverCharge, drink, DRINK_PRICE, onPole, PRIVATE_TIME, soberUp, tipAmount,
  TIP_OFF_FIRST, TIP_OFF_GAP, type Dancer,
} from '../systems/club';

/** Everyone is put in while you're within this of the door, taken away past CREW_FAR (out of sight). */
export const BOUNCER_NEAR = 80;
export const BOUNCER_FAR = 120;
export const CREW_NEAR = BOUNCER_NEAR;
export const CREW_FAR = BOUNCER_FAR;
/** Within this of the bar's front: "at the bar". Of a dancer: close enough to tip / book her. */
const BAR_REACH = 1.6;
const TIP_REACH = 2.8;
const BOOK_REACH = 2.2;
/** Inside within this of the door, a drawn gun is in the bouncer's sight. */
const EJECT_SEE = 7;
/** The hold-up at the bar and the till. */
const HOLDUP_TIME = 3;
const TILL_TIME = 2;
const TILL_COOLDOWN = 600;
/** Walking speed (m/s) of the staff and dancers when they move about. */
const WALK = 1.0;

/** What the renderer poses (PersonDraw.dance / seat): see clubDance.ts. */
export const POSE_STAND = 0;
export const POSE_SEAT = 1;
export const POSE_POLE = 2;
export const POSE_SWAY = 3;
export const POSE_PRIVATE = 4;
export const POSE_DJ = 5;

export type ClubRole = 'bartender' | 'dj' | 'dancer' | 'patron';

export interface ClubActor {
  role: ClubRole;
  ped: PedState;
  /** Dancer: index into the roster. */
  idx: number;
  /** Moved by the club (false: set off, the ordinary AI has them). */
  calm: boolean;
  pose: number;
  /** Seconds in the current pose (the dance's clock). */
  t: number;
  /** Where they're going / are (null: stay put). */
  spot: ClubSpot;
  arrived: boolean;
  /** The pole a dancer is on (-1 none). */
  pole: number;
  /** Seated: knee bend (PersonDraw.seatKnee). */
  knee: number;
  /** Tips from you this set. */
  tips: number;
  /** Health last seen (a drop while you're inside = trouble). */
  hp: number;
}

/** A face seed for a man of 25-45, or a woman of 21-38 (`n`: the n-th such face from `start`). */
function faceFrom(start: number, woman: boolean, n = 0): number {
  for (let f = start; ; f++) {
    const age = ageCodeOfFace(f);
    const ok = woman ? sexOfFace(f, false) === 1 && age > 0.06 && age < 0.32 : sexOfFace(f, false) === 0 && age > 0.12 && age < 0.42;
    if (ok && n-- === 0) return f;
  }
}

/** The bouncer's face (the first one from a fixed start, no Rng draw). */
export function bouncerFace(): number {
  return faceFrom(0xb0c0, false);
}

/** Dancer k's face. */
export function dancerFace(seed: number, k: number): number {
  return faceFrom(0xd0c0 + (seed % 97) * 13, true, k);
}

const FALLBACK = ['Go on in.', 'Enjoy your evening.', 'Evening.'];

export interface PrivateDance {
  dancer: ClubActor;
  /** Seconds of dance (from when she reached you). */
  t: number;
  /** Seconds since you paid. */
  since: number;
  price: number;
}

export interface ClubSave {
  regular: number[];
  contact: number;
  nextTip: number;
  tipOff: number;
}

export class ClubRun {
  bouncer: PedState | null = null;
  /** Everyone inside, by ped id (the renderer reads poses from here). */
  readonly actors = new Map<number, ClubActor>();
  readonly layout: ClubLayout | null;
  readonly roster: Dancer[];
  /** The private dance under way (you're on the VIP sofa). */
  privateDance: PrivateDance | null = null;
  /** 0..1: drinks (the camera sways). */
  tipsy = 0;
  coverPaid = false;
  bannedUntil = -1;
  /** Hold-up / till progress 0..1 (the HUD prompt). */
  progress = 0;
  /** Per dancer: tips / dances (one per set). The dancer who gave you her number (-1 none). */
  regular = [0, 0, 0, 0];
  contact = -1;
  nextTip = 0;
  /** The heist target her last tip-off was about (-1 none). */
  tipOff = -1;
  private rng: Rng;
  private crewRng: Rng;
  private crewOn = false;
  private poles = 1;
  private spawnT = 0;
  private wasInside = false;
  private prevE = false;
  private tillCooldown = 0;
  private moveT = 0;
  private recalmT = 0;
  private prompt_: string | null = null;

  constructor(private readonly sim: Simulation) {
    this.rng = new Rng((sim.city.seed ^ 0xc1b5) >>> 0);
    this.crewRng = new Rng((sim.city.seed ^ 0xc1b6d) >>> 0);
    this.roster = clubRoster(sim.city.seed);
    const c = sim.city.club;
    if (!c) {
      this.layout = null;
      return;
    }
    const b = sim.city.buildings[c.building];
    const city = sim.city;
    const blocked = (x: number, z: number, r: number) => {
      let hit = false;
      city.grid.forEachIn(x - r, z - r, x + r, z + r, (s) => {
        if (hit || s.building !== c.building || s.kind !== 'furniture' || !s.collide) return;
        if (s.maxY - b.base < 0.3) return;
        if (x + r > s.box.minX && x - r < s.box.maxX && z + r > s.box.minZ && z - r < s.box.maxZ) hit = true;
      });
      return hit;
    };
    this.layout = clubLayout(b.frame, b.base, city.dressing(c.building).pieces, blocked);
  }

  /** The club's building (-1 if the city has none): the sim's generic customer pass leaves it to us. */
  get emptyBuilding(): number {
    return this.sim.city.club?.building ?? -1;
  }

  keepsPed(id: number): boolean {
    return (!!this.bouncer && this.bouncer.id === id) || this.actors.has(id);
  }

  isBouncer(p: PedState): boolean {
    return this.bouncer === p;
  }

  /** The club's part in this person (renderer: pose, clubwear). */
  actor(id: number): ClubActor | undefined {
    return this.actors.get(id);
  }

  /** You, on the VIP sofa (the renderer seats you there and eases the camera to the booth view). */
  get seated(): boolean {
    return !!this.privateDance;
  }

  /** Are you inside the club? */
  inside(): boolean {
    const c = this.sim.city.club;
    return !!c && this.sim.mode.mode === 'onFoot' && this.sim.city.buildingAt(this.sim.px, this.sim.pz) === c.building;
  }

  /**
   * He's at his post. A gun drawn at the door doesn't send him anywhere (he steps back in front of it: the
   * ordinary AI would have him flinch away); shots fired in the last few seconds or a fight with him do.
   */
  private bouncerCalm(): boolean {
    const b = this.bouncer;
    const c = this.sim.city.club;
    if (!b || !c || !b.alive || b.down || b.mode === 'fight' || this.sim.time - this.sim.lastShotTime < 8) return false;
    return dist(b.x, b.z, c.bouncerX, c.bouncerZ) < 6;
  }

  step(input: InputFrame, dt: number): void {
    const s = this.sim;
    const c = s.city.club;
    this.tipsy = soberUp(this.tipsy, dt);
    this.tillCooldown = Math.max(0, this.tillCooldown - dt);
    if (!c || !this.layout) return;
    const d = dist(c.doorX, c.doorZ, s.px, s.pz);
    this.stepBouncer(c, d);
    this.stepCrew(d, dt);
    this.stepRegular();
    const press = input.rob && !this.prevE;
    this.prevE = input.rob;
    this.prompt_ = null;
    this.stepDoor(this.inside());
    const inside = this.inside();
    this.wasInside = inside;
    if (this.privateDance) {
      this.stepPrivate(input, press, dt);
      return;
    }
    if (!inside || s.death) {
      this.progress = 0;
      return;
    }
    this.stepTrouble();
    if (this.inside()) this.stepInside(input, press, dt);
  }

  // ------------------------------------------------------------ the door

  private stepBouncer(c: NonNullable<Simulation['city']['club']>, d: number): void {
    const s = this.sim;
    const b = this.bouncer;
    if (b) {
      // Gone if he's dead and you've left, or you're far off and can't see the spot.
      const gone = !s.peds.includes(b);
      if (gone || (d > BOUNCER_FAR && !s.inView(c.bouncerX, c.bouncerZ))) {
        if (!gone) s.removePed(b);
        this.bouncer = null;
      }
      return;
    }
    if (d > BOUNCER_NEAR || s.inView(c.bouncerX, c.bouncerZ)) return;
    const p = s.spawnPedFrom(this.rng, c.bouncerX, c.bouncerZ);
    p.fixed = { x: c.bouncerX, z: c.bouncerZ, facing: c.bouncerFacing };
    p.mode = 'idle';
    p.heading = c.bouncerFacing;
    p.armed = false;
    p.face = bouncerFace();
    p.shirt = 0x141414;
    p.pants = 0x1a1a1f;
    p.y = s.city.groundHeight(c.bouncerX, c.bouncerZ);
    this.bouncer = p;
  }

  /** Stepping in through the door: kept out (pushed back onto the carpet) or the cover paid. */
  private stepDoor(inside: boolean): void {
    const s = this.sim;
    const c = s.city.club!;
    if (!inside || this.wasInside || !this.bouncerCalm()) return;
    const cover = this.coverPaid ? 0 : coverCharge(s.hour);
    let why: 'gun' | 'ban' | 'broke' | null = null;
    if (s.gunDrawn()) why = 'gun';
    else if (s.time < this.bannedUntil) why = 'ban';
    else if (cover > s.cash) why = 'broke';
    if (!why) {
      if (cover > 0) {
        s.addCash(-cover, `Cover charge, ${c.name}`);
        this.coverPaid = true;
      }
      return;
    }
    this.putOutside(0.9);
    const name = `Bouncer, ${c.name}`;
    const b = this.bouncer!;
    b.mode = 'idle';
    b.heading = Math.atan2(s.px - b.x, s.pz - b.z);
    if (why === 'gun') s.sayKey('bouncerBlock', b, ['Not with that. Put it away.'], { name, prio: 3, t: 3 });
    else if (why === 'ban') s.say('Not tonight. You know why.', { ped: b, name, prio: 3, t: 3 });
    else s.say(`Cover's $${cover} tonight. Come back when you've got it.`, { ped: b, name, prio: 3, t: 3.2 });
  }

  /** You, on the pavement outside the door (`out` m out), facing the street. */
  private putOutside(out: number): void {
    const s = this.sim;
    const c = s.city.club!;
    const p = s.player;
    p.x = c.doorX + Math.sin(c.facing) * out;
    p.z = c.doorZ + Math.cos(c.facing) * out;
    p.y = s.city.groundHeight(p.x, p.z);
    p.vx = 0;
    p.vz = 0;
    p.heading = c.facing;
  }

  // ------------------------------------------------------------ the people

  private stepCrew(d: number, dt: number): void {
    const s = this.sim;
    const c = s.city.club!;
    const L = this.layout!;
    if (this.crewOn) {
      // Forget the dead and the gone; everyone goes once you've left and can't see the door.
      for (const [id, a] of this.actors) if (!s.peds.includes(a.ped)) this.actors.delete(id);
      if (d > CREW_FAR && !s.inView(c.doorX, c.doorZ) && !this.inside()) {
        for (const a of this.actors.values()) if (a.ped.alive) s.removePed(a.ped);
        this.actors.clear();
        this.crewOn = false;
        this.coverPaid = false;
        if (this.privateDance) this.privateDance = null;
      }
      this.stepRota();
      this.stepRecalm(dt);
      this.stepMusic();
      return;
    }
    this.spawnT -= dt;
    if (d > CREW_NEAR || this.inside() || this.spawnT > 0) return;
    this.spawnT = 0.5;
    if (d < 30 && s.inView(c.doorX, c.doorZ)) return;
    const staff = clubStaffing(s.hour);
    this.poles = staff.poles;
    const add = (role: ClubRole, spot: ClubSpot, idx: number, pose: number, knee = 0): ClubActor => {
      const p = s.spawnPedFrom(this.crewRng, spot.x, spot.z);
      p.mode = 'idle';
      p.timer = 1e9;
      p.armed = false;
      p.brave = false;
      p.wild = false;
      p.heading = spot.facing;
      p.x = spot.x;
      p.z = spot.z;
      p.y = spot.y;
      const a: ClubActor = { role, ped: p, idx, calm: true, pose, t: this.crewRng.range(0, 8), spot, arrived: true, pole: -1, knee, tips: 0, hp: p.health };
      this.actors.set(p.id, a);
      return a;
    };
    const bt = add('bartender', L.bartender, 0, POSE_STAND);
    bt.ped.shirt = 0x111114;
    bt.ped.pants = 0x111114;
    bt.ped.face = faceFrom(0xba70 + (s.city.seed % 31), this.crewRng.chance(0.5), 0);
    const dj = add('dj', L.dj, 0, POSE_DJ);
    dj.ped.shirt = 0x1c1c22;
    dj.ped.face = faceFrom(0xd1a0 + (s.city.seed % 17), false, 1);
    for (let k = 0; k < staff.dancers; k++) {
      const dn = this.roster[k];
      const spot = L.floor.length ? L.floor[k % L.floor.length] : L.vipDance;
      const a = add('dancer', spot, k, POSE_SWAY);
      a.ped.face = dancerFace(s.city.seed, k);
      a.ped.shirt = dn.top;
      a.ped.pants = dn.bottom;
      a.ped.wallet = 0;
    }
    // Customers: standing at the stage first, then the seats (their own order, from the club's stream).
    const seats = L.seats.slice();
    for (let k = seats.length - 1; k > 0; k--) {
      const j = this.crewRng.int(0, k);
      [seats[k], seats[j]] = [seats[j], seats[k]];
    }
    const rail = Math.min(L.rail.length, Math.ceil(staff.patrons / 3));
    for (let k = 0; k < staff.patrons; k++) {
      if (k < rail) {
        const a = add('patron', L.rail[k], k, POSE_STAND);
        a.ped.heading = L.rail[k].facing;
      } else if (seats.length) {
        const st = seats.pop()!;
        add('patron', st, k, POSE_SEAT, st.knee);
      }
    }
    this.crewOn = true;
    this.stepRota();
  }

  /** Who's on which pole (the rota), the rest working the floor. */
  private stepRota(): void {
    const L = this.layout!;
    const dancers = [...this.actors.values()].filter((a) => a.role === 'dancer');
    const n = dancers.length;
    if (!n) return;
    const busy = new Set<number>();
    for (let k = 0; k < this.poles; k++) {
      const idx = onPole(this.sim.time, k, n, this.poles);
      const a = dancers.find((x) => x.idx === idx);
      if (!a || !a.calm || (this.privateDance && this.privateDance.dancer === a)) continue;
      busy.add(a.idx);
      if (a.pole !== k) {
        a.pole = k;
        a.tips = 0;
        this.goTo(a, L.poleSpots[k], POSE_POLE);
      }
    }
    for (const a of dancers) {
      if (busy.has(a.idx) || !a.calm || (this.privateDance && this.privateDance.dancer === a)) continue;
      if (a.pole >= 0 || a.pose === POSE_PRIVATE) {
        a.pole = -1;
        const f = L.floor.length ? L.floor[(a.idx * 3 + Math.floor(this.sim.time / 50)) % L.floor.length] : L.vipDance;
        this.goTo(a, f, POSE_SWAY);
      }
    }
  }

  private goTo(a: ClubActor, spot: ClubSpot, pose: number): void {
    a.spot = spot;
    a.pose = pose;
    a.arrived = false;
    a.t = 0;
  }

  /** People set off by something who've calmed down inside (no gun out, no stars) go back to what they were doing. */
  private stepRecalm(dt: number): void {
    this.recalmT -= dt;
    if (this.recalmT > 0) return;
    this.recalmT = 1;
    const s = this.sim;
    const ci = s.city.club!.building;
    if (s.gunDrawn() || s.wanted.stars > 0) return;
    for (const a of this.actors.values()) {
      const p = a.ped;
      if (a.calm || !p.alive || p.down || (p.mode !== 'idle' && p.mode !== 'walk') || s.city.buildingAt(p.x, p.z) !== ci) continue;
      a.calm = true;
      a.arrived = false;
      p.mode = 'idle';
      p.timer = 1e9;
    }
  }

  /** The DJ's set: the club's music (the sim's jukebox, so the audio plays it there). */
  private stepMusic(): void {
    const s = this.sim;
    const dj = [...this.actors.values()].find((a) => a.role === 'dj');
    if (!dj || !dj.calm) return;
    const L = this.layout!;
    if (s.jukebox && s.jukebox.x !== L.dj.x) return;
    if (!s.jukebox || s.jukebox.until - s.time < 5) s.jukebox = { x: L.dj.x, z: L.dj.z, until: s.time + 30, track: 1 };
  }

  /**
   * One person's step while calm (from the sim's people loop instead of the AI): walk to their spot
   * (up onto the stage when it's in the way), then the pose. False: not ours, or set off (the AI has them).
   */
  holdPed(p: PedState, dt: number): boolean {
    const a = this.actors.get(p.id);
    if (!a || !a.calm) return false;
    if (!p.alive || p.down || p.mode !== 'idle') {
      a.calm = false;
      a.pose = POSE_STAND;
      if (this.privateDance?.dancer === a) this.endPrivate(false);
      return false;
    }
    const L = this.layout!;
    const sp = a.spot;
    const dx = sp.x - p.x;
    const dz = sp.z - p.z;
    const d = Math.hypot(dx, dz);
    if (!a.arrived && d > 0.05) {
      const v = Math.min(WALK, d / dt);
      p.vx = (dx / d) * v;
      p.vz = (dz / d) * v;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.heading = Math.atan2(dx, dz);
      p.phase += v * dt * 1.8;
      // On the stage's footprint: up on it.
      p.y = this.onStage(p.x, p.z) ? L.stage.top : L.base;
      if (d - v * dt <= 0.05) a.arrived = true;
      return true;
    }
    a.arrived = true;
    p.x = sp.x;
    p.z = sp.z;
    p.y = sp.y;
    p.vx = 0;
    p.vz = 0;
    p.restX = p.x;
    p.restZ = p.z;
    a.t += dt;
    // Staff and customers face their way; a dancer working the floor turns to the nearest customer (or you).
    let face = sp.facing;
    if (a.role === 'dancer' && a.pose === POSE_SWAY) {
      const s = this.sim;
      let best = 4;
      if (this.inside()) {
        const pd = dist(s.px, s.pz, p.x, p.z);
        if (pd < best) {
          best = pd;
          face = Math.atan2(s.px - p.x, s.pz - p.z);
        }
      }
      for (const q of this.actors.values()) {
        if (q.role !== 'patron' || !q.calm) continue;
        const qd = dist(q.ped.x, q.ped.z, p.x, p.z);
        if (qd < best) {
          best = qd;
          face = Math.atan2(q.ped.x - p.x, q.ped.z - p.z);
        }
      }
    }
    let dh = face - p.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    p.heading += dh * Math.min(1, dt * 4);
    return true;
  }

  private onStage(x: number, z: number): boolean {
    const st = this.layout!.stage;
    const f = this.sim.city.buildings[this.sim.city.club!.building].frame;
    const ru = (x - st.x) * f.ux + (z - st.z) * f.uz;
    const rd = (x - st.x) * f.ix + (z - st.z) * f.iz;
    return Math.abs(ru) < st.hw && Math.abs(rd) < st.hd;
  }

  // ------------------------------------------------------------ trouble

  /** A punch thrown in here, or a gun out in the bouncer's sight from the door: he throws you out. */
  private stepTrouble(): void {
    const s = this.sim;
    const c = s.city.club!;
    let hurt = false;
    for (const a of this.actors.values()) {
      // (hurt by you just now: punched, shoved, kicked)
      if (a.ped.health < a.hp - 0.01 && a.ped.hurtByYouAt !== undefined && s.time - a.ped.hurtByYouAt < 1) hurt = true;
      a.hp = a.ped.health;
    }
    const gunSeen = s.gunDrawn() && dist(s.px, s.pz, c.doorX, c.doorZ) < EJECT_SEE;
    if ((!hurt && !gunSeen) || s.wanted.stars > 0 || !this.bouncerCalm() || s.time - s.lastShotTime < 8) return;
    this.eject(gunSeen ? 'gun' : 'fight');
  }

  /** Thrown out: onto the pavement, gun put away, banned for BAN_TIME. */
  eject(_why: 'gun' | 'fight'): void {
    const s = this.sim;
    const c = s.city.club!;
    if (this.privateDance) this.endPrivate(false);
    this.putOutside(1.6);
    selectWeapon(s.player, 0);
    this.bannedUntil = s.time + BAN_TIME;
    this.wasInside = false;
    this.progress = 0;
    const b = this.bouncer!;
    b.mode = 'idle';
    b.heading = Math.atan2(s.px - b.x, s.pz - b.z);
    s.sayKey('bouncerEject', b, ["And stay out. Come back when you've learned some manners."], { name: `Bouncer, ${c.name}`, prio: 3, t: 3.4 });
    s.notify(`Thrown out of ${c.name}. Not welcome back for a while.`);
  }

  // ------------------------------------------------------------ inside

  private dancerName(a: ClubActor): string {
    return `${this.roster[a.idx].name}, dancer`;
  }

  /** The bar's front: how far you are from it. */
  private barDist(): number {
    const L = this.layout!;
    const s = this.sim;
    const ax = L.barA.x, az = L.barA.z;
    const bx = L.barB.x - ax, bz = L.barB.z - az;
    const l2 = bx * bx + bz * bz || 1;
    const t = Math.max(0, Math.min(1, ((s.px - ax) * bx + (s.pz - az) * bz) / l2));
    return dist(s.px, s.pz, ax + bx * t, az + bz * t);
  }

  /** The calm dancer on a pole nearest you (within TIP_REACH), and one working the floor (BOOK_REACH). */
  private nearDancers(): { stage: ClubActor | null; floor: ClubActor | null } {
    const s = this.sim;
    let stage: ClubActor | null = null;
    let floor: ClubActor | null = null;
    let bs = TIP_REACH;
    let bf = BOOK_REACH;
    for (const a of this.actors.values()) {
      if (a.role !== 'dancer' || !a.calm) continue;
      const d = dist(a.ped.x, a.ped.z, s.px, s.pz);
      if (a.pole >= 0 && a.arrived && d < bs) {
        bs = d;
        stage = a;
      } else if (a.pole < 0 && a.pose === POSE_SWAY && d < bf) {
        bf = d;
        floor = a;
      }
    }
    return { stage, floor };
  }

  private staff(role: ClubRole): ClubActor | undefined {
    for (const a of this.actors.values()) if (a.role === role) return a;
    return undefined;
  }

  private stepInside(input: InputFrame, press: boolean, dt: number): void {
    const s = this.sim;
    const c = s.city.club!;
    const L = this.layout!;
    const armed = s.gunDrawn();
    const bt = this.staff('bartender');
    const btHere = !!bt && bt.ped.alive && s.city.buildingAt(bt.ped.x, bt.ped.z) === c.building;
    if (armed) {
      // The hold-up at the bar, or the till by hand with nobody behind it.
      const atBar = this.barDist() < BAR_REACH;
      const atTill = dist(s.px, s.pz, L.till.x, L.till.z) < 1.3;
      if ((!atBar || !btHere) && !atTill) {
        this.progress = 0;
        return;
      }
      if (this.tillCooldown > 0) {
        this.prompt_ = 'Till: empty';
        return;
      }
      const holdUp = atBar && btHere;
      if (!input.rob) {
        this.progress = Math.max(0, this.progress - dt);
        this.prompt_ = holdUp ? 'Hold [E] to hold up the bar' : 'Hold [E] to empty the till';
        return;
      }
      this.progress += dt / (holdUp ? HOLDUP_TIME : TILL_TIME);
      this.prompt_ = `${holdUp ? 'Holding up the bar' : 'Emptying the till'}… ${Math.round(this.progress * 100)}%`;
      if (holdUp) {
        const p = bt!.ped;
        if (p.mode !== 'cower') {
          p.mode = 'cower';
          p.timer = 6;
        }
      }
      if (this.progress < 1) return;
      this.progress = 0;
      this.tillCooldown = TILL_COOLDOWN;
      const victims = [...this.actors.values()].filter((a) => a.ped.alive && s.city.buildingAt(a.ped.x, a.ped.z) === c.building).map((a) => a.ped.id);
      if (holdUp) {
        s.addCash(Math.round(this.rng.range(180, 480) / 5) * 5, 'The bartender emptied the till');
        s.crime('storeRobbery', s.px, s.pz, { victims });
      } else {
        s.addCash(Math.round(this.rng.range(80, 300) / 5) * 5, 'Emptied the till');
        s.crime('theft', s.px, s.pz, { victims });
      }
      return;
    }
    this.progress = 0;
    const { stage, floor } = this.nearDancers();
    const atBar = btHere && bt!.calm && this.barDist() < BAR_REACH;
    if (stage) {
      const amt = tipAmount(stage.tips);
      this.prompt_ = `[E] Tip ${this.roster[stage.idx].name} $${amt} · [T] Talk`;
      if (press) this.tip(stage);
    } else if (floor) {
      const dn = this.roster[floor.idx];
      this.prompt_ = `[E] Private dance with ${dn.name} ($${dn.price}) · [T] Talk`;
      if (press) this.bookPrivate(floor);
    } else if (atBar) {
      this.prompt_ = `[E] Buy a drink ($${this.drinkPrice()}) · [T] Talk`;
      if (press) this.buyDrink(bt!);
    }
  }

  drinkPrice(): number {
    return DRINK_PRICE;
  }

  /** E at a dancer on the pole: a tip (more each time this set), a short reaction. */
  tip(a: ClubActor): boolean {
    const s = this.sim;
    const amt = tipAmount(a.tips);
    if (s.cash < amt) {
      s.notify(`Not enough cash for a $${amt} tip`);
      return false;
    }
    s.addCash(-amt, `Tipped ${this.roster[a.idx].name}`);
    if (a.tips === 0) this.countRegular(a.idx);
    a.tips++;
    s.sayKey('dancerTip', a.ped, ['Thanks, sugar.'], { name: this.dancerName(a), prio: 3, t: 2.6 });
    return true;
  }

  /** E at the bar: a drink, a line from the bartender, a little tipsier. */
  buyDrink(bt: ClubActor): boolean {
    const s = this.sim;
    const price = this.drinkPrice();
    if (s.cash < price) {
      s.notify(`A drink is $${price}. You're short.`);
      return false;
    }
    s.addCash(-price, 'A drink at the bar');
    this.tipsy = drink(this.tipsy);
    const name = `${s.persona(bt.ped).name}, bartender`;
    s.sayKey('bartenderDrink', bt.ped, ['There you go.'], { name, prio: 3, t: 2.6 });
    return true;
  }

  /** E at a dancer on the floor: pay her rate, sit on the VIP sofa, she dances for PRIVATE_TIME s. */
  bookPrivate(a: ClubActor): boolean {
    const s = this.sim;
    const dn = this.roster[a.idx];
    if (s.cash < dn.price) {
      s.notify(`A private dance with ${dn.name} is $${dn.price}. You're short.`);
      return false;
    }
    s.addCash(-dn.price, `Private dance, ${dn.name}`);
    this.countRegular(a.idx);
    this.privateDance = { dancer: a, t: 0, since: 0, price: dn.price };
    this.goTo(a, this.layout!.vipDance, POSE_PRIVATE);
    a.pole = -1;
    this.seatPlayer();
    this.moveT = 0;
    s.sayKey('dancerPrivate', a.ped, ['Right this way. Have a seat.'], { name: this.dancerName(a), prio: 3, t: 3 });
    return true;
  }

  /** On the VIP sofa: the sim keeps you just in front of it (clear of its box); the renderer draws you sat on it. */
  private seatPlayer(): void {
    const s = this.sim;
    const L = this.layout!;
    const p = s.player;
    const fx = Math.sin(L.vipSeat.facing);
    const fz = Math.cos(L.vipSeat.facing);
    p.x = L.vipSeat.x + fx * 0.55;
    p.z = L.vipSeat.z + fz * 0.55;
    p.y = L.base;
    p.vx = 0;
    p.vz = 0;
    p.heading = L.vipSeat.facing;
  }

  private stepPrivate(input: InputFrame, press: boolean, dt: number): void {
    const s = this.sim;
    const pd = this.privateDance!;
    const a = pd.dancer;
    pd.since += dt;
    // Walking off (half a second of stick), E, a gun, trouble or the police: it's over.
    const moving = Math.abs(input.moveX) + Math.abs(input.moveZ) > 0.5;
    this.moveT = moving ? this.moveT + dt : 0;
    if (press || this.moveT > 0.5 || s.gunDrawn() || s.death || s.mode.mode !== 'onFoot' || s.wanted.stars > 0 || !a.calm || !a.ped.alive) {
      this.endPrivate(press || this.moveT > 0.5);
      return;
    }
    this.seatPlayer();
    // She takes up to 8 s to get there (then she's there).
    if (!a.arrived && pd.since > 8) {
      a.ped.x = a.spot.x;
      a.ped.z = a.spot.z;
      a.arrived = true;
    }
    if (a.arrived) pd.t += dt;
    this.prompt_ = `Private dance · ${Math.max(0, Math.ceil(PRIVATE_TIME - pd.t))}s · [E] Stop`;
    if (pd.t >= PRIVATE_TIME) this.endPrivate(false, true);
  }

  /** The dance is over (you stopped it, the song ended, or something happened): you stand up. */
  endPrivate(stopped: boolean, finished = false): void {
    const pd = this.privateDance;
    if (!pd) return;
    this.privateDance = null;
    const s = this.sim;
    const a = pd.dancer;
    if (a.calm) {
      a.pole = -1;
      const L = this.layout!;
      const f = L.floor.length ? L.floor[(a.idx * 5 + 1) % L.floor.length] : L.vipDance;
      this.goTo(a, f, POSE_SWAY);
      if (finished) s.say('That was the song. Thanks, hon.', { ped: a.ped, name: this.dancerName(a), prio: 3, t: 2.6 });
      else if (stopped) s.say('Suit yourself. No refunds, house rules.', { ped: a.ped, name: this.dancerName(a), prio: 3, t: 2.6 });
    }
  }

  // ------------------------------------------------------------ talk

  /** T at someone in the club: their own lines. True if it was one of ours. */
  talk(p: PedState): boolean {
    const s = this.sim;
    if (this.isBouncer(p) && p.alive) {
      p.heading = Math.atan2(s.px - p.x, s.pz - p.z);
      const name = `Bouncer, ${s.city.club!.name}`;
      if (s.gunDrawn()) s.say('Put that away, friend. Then we can talk.', { ped: p, name, prio: 3, t: 3 });
      else s.sayKey('bouncerTalk', p, FALLBACK, { name, prio: 3, t: 3.4 });
      return true;
    }
    const a = this.actors.get(p.id);
    if (!a || !a.calm || !p.alive) return false;
    if (a.role === 'dancer') s.sayKey('dancerTalk', p, ['Hey, you.'], { name: this.dancerName(a), prio: 3, t: 3.4 });
    else if (a.role === 'bartender') s.sayKey('bartenderTalk', p, ['What can I get you?'], { name: `${s.persona(p).name}, bartender`, prio: 3, t: 3.4 });
    else if (a.role === 'dj') s.sayKey('djTalk', p, ['Requests are a tip, friend.'], { name: `DJ ${s.persona(p).name}`, prio: 3, t: 3.4 });
    else s.sayKey('clubPatronTalk', p, ['Mind the view.'], { name: `${s.persona(p).name}, customer`, prio: 3, t: 3.4 });
    return true;
  }

  /** The HUD's context line in here. */
  prompt(): string | null {
    return this.prompt_;
  }

  // ------------------------------------------------------------ a regular

  private countRegular(idx: number): void {
    const s = this.sim;
    if (this.contact >= 0) return;
    this.regular[idx] = (this.regular[idx] ?? 0) + 1;
    if (!becomesRegular(this.regular[idx])) return;
    this.contact = idx;
    this.nextTip = s.time + TIP_OFF_FIRST;
    const n = this.roster[idx].name;
    s.notify(`${n} slipped you her number: "For a regular. I hear things at the bar. Phone > Work > Contacts."`);
  }

  /** Now and then the regular's text: who at the bar was bragging about which safe. */
  private stepRegular(): void {
    const s = this.sim;
    if (this.contact < 0 || s.time < this.nextTip) return;
    this.nextTip = s.time + TIP_OFF_GAP;
    const targets = s.heists.targets;
    const open = targets.map((t, i) => ({ t, i })).filter(({ t }) => !s.heists.cased.has(t.kind));
    const pool = open.length ? open : targets.map((t, i) => ({ t, i }));
    if (!pool.length) return;
    const pick = pool[this.rng.int(0, pool.length - 1)];
    this.tipOff = pick.i;
    const n = this.roster[this.contact].name;
    s.notify(`Text from ${n}: "Guy at the bar last night would not shut up about the safe at ${pick.t.name}. You didn't hear it from me." Track it: Phone > Work > Contacts.`);
  }

  /** Her row in Phone > Work > Contacts. */
  contactRow(): { tag: string; title: string; detail: string; action: string | null; shady: boolean } | null {
    if (this.contact < 0) return null;
    const n = this.roster[this.contact].name;
    const t = this.tipOff >= 0 ? this.sim.heists.targets[this.tipOff] : undefined;
    return {
      tag: 'THE BARE MINIMUM', title: `${n} · hears things at the bar`,
      detail: t ? `Her last tip: someone bragging about the safe at ${t.name}.` : 'A regular gets the gossip. She texts when she hears something.',
      action: t ? `mark:heist:${this.tipOff}` : null, shady: true,
    };
  }

  save(): ClubSave {
    return { regular: [...this.regular], contact: this.contact, nextTip: Math.max(0, Math.round(this.nextTip - this.sim.time)), tipOff: this.tipOff };
  }

  load(d: ClubSave | undefined): void {
    if (!d) return;
    if (Array.isArray(d.regular)) this.regular = [0, 1, 2, 3].map((k) => (typeof d.regular[k] === 'number' ? d.regular[k] : 0));
    this.contact = typeof d.contact === 'number' && d.contact >= 0 && d.contact < 4 ? d.contact : -1;
    this.nextTip = this.sim.time + (typeof d.nextTip === 'number' ? d.nextTip : TIP_OFF_GAP);
    this.tipOff = typeof d.tipOff === 'number' ? d.tipOff : -1;
  }

  /** The booth camera while you're on the VIP sofa (renderer), else null. */
  get view(): ClubLayout['vipCam'] | null {
    return this.privateDance ? this.layout!.vipCam : null;
  }
}
