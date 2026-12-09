/**
 * Street races in the running game (races.ts has the pure rules). At night the racers gather at a
 * meet (three cars and a small crowd, put there out of your sight from the runner's own Rng stream
 * and id range); pull up in a car and hold E to put your entry in, and it's a seeded checkpoint
 * route through live traffic. The winner takes the pot. Speeding is no crime; anything you wreck on
 * the way is the usual crime. A patrol that sees the crowd breaks the meet up (no stars: the
 * organiser runs off with the pot).
 */
import { Rng } from '../core/rng';
import { dist, forward, right } from '../core/math';
import type { InputFrame } from '../core/input';
import type { PedState } from '../ai/peds';
import { scare } from '../ai/peds';
import { avoidWalls, driveRoute, nearestEdge, planRoute, type Route } from '../ai/navigation';
import { createTrafficBrain } from '../ai/traffic';
import type { VehicleInput } from '../vehicle/vehicle';
import { speed } from '../vehicle/vehicle';
import { POLICE_KINDS, SPECS, type VehicleKind } from '../vehicle/specs';
import {
  CHECKPOINT_R, COUNTDOWN, CROWD_SEEN, entryFor, isRaceHour, JOIN_TIME, makeRoute, MEET_AGAIN, MEET_REACH, ordinal, pickMeets,
  raceProgress, racePot, RaceMeet, RaceRoute, RIVALS,
} from '../systems/races';
import type { Simulation } from './simulation';
import { DAY_LENGTH } from './simulation';

/** The meet gathers once you're this close (out of sight), breaks up past MEET_FAR. */
const MEET_NEAR = 220;
const MEET_FAR = 350;
/** Out of your car this long mid-race and you're out. */
const OUT_OF_CAR = 10;
/** A race that runs this long is over (everyone's gone home). */
const RACE_LIMIT = 360;
const RIVAL_KINDS: VehicleKind[] = ['sports', 'muscle', 'hatch', 'gt', 'rally', 'hotrod'];
const CROWD = 6;
const HOLD: VehicleInput = { throttle: 0, steer: 0, handbrake: true, boost: false };

export interface Racer {
  car: number;
  route: Route;
  passed: number;
  stuck: number;
  reverse: number;
  cruise: number;
}

export type RaceState = 'idle' | 'meet' | 'grid' | 'race';

export class RaceRun {
  readonly meets: RaceMeet[];
  state: RaceState = 'idle';
  /** The meet gathered now (-1: none). */
  meet = -1;
  racers: Racer[] = [];
  crowd: number[] = [];
  entry = 0;
  route: RaceRoute | null = null;
  /** Your checkpoints passed. */
  passed = 0;
  t = 0;
  /** Hold-E progress 0..1 putting your money in. */
  progress = 0;
  /** Sim time each meet can gather again. */
  again: number[];
  wins = 0;
  /** Flares at the next two checkpoints (two a checkpoint, either side of the road): the renderer's. */
  readonly flarePts: { x: number; z: number }[] = [];
  private out = 0;
  private tick = 0;
  private rng: Rng;

  constructor(private readonly sim: Simulation) {
    this.meets = pickMeets(sim.city, sim.stations.map((l) => l.building.door));
    this.again = this.meets.map(() => 0);
    this.rng = new Rng((sim.city.seed ^ 0x2ace) >>> 0);
  }

  keepsVehicle(id: number): boolean {
    if (this.state === 'idle') return false;
    for (const r of this.racers) if (r.car === id) return true;
    return false;
  }

  keepsPed(id: number): boolean {
    return this.state !== 'idle' && this.crowd.includes(id);
  }

  isRacer(id: number): boolean {
    return this.keepsVehicle(id);
  }

  get pot(): number {
    return racePot(this.entry);
  }

  /** Your place now (1 = leading). */
  place(): number {
    const s = this.sim;
    const r = this.route;
    const v = s.playerVehicle;
    if (!r || !v || this.passed >= r.cps.length) return 1;
    const cp = r.cps[this.passed];
    const mine = raceProgress(this.passed, dist(v.x, v.z, cp.x, cp.z));
    let ahead = 0;
    for (const x of this.racers) {
      const c = s.vehicleById(x.car);
      if (!c || !c.alive || x.passed >= r.cps.length) {
        if (x.passed >= r.cps.length) ahead++;
        continue;
      }
      const q = r.cps[x.passed];
      if (raceProgress(x.passed, dist(c.x, c.z, q.x, q.z)) > mine) ahead++;
    }
    return 1 + ahead;
  }

  prompt(): string | null {
    const s = this.sim;
    if (this.state !== 'meet') return null;
    const m = this.meets[this.meet];
    const v = s.playerVehicle;
    if (s.mode.mode === 'driving' && v && dist(v.x, v.z, m.x, m.z) < MEET_REACH) {
      if (v.spec.body === 'boat') return null;
      return `Hold [E]: race for the $${this.pot.toLocaleString()} pot ($${this.entry.toLocaleString()} in)`;
    }
    if (s.mode.mode === 'onFoot' && dist(s.px, s.pz, m.x, m.z) < MEET_REACH) return `Racers. Pull up in a car to race ($${this.entry.toLocaleString()} in)`;
    return null;
  }

  objective(): { label: string; x: number; z: number; marker: boolean; subtle: boolean } | null {
    const r = this.route;
    if (this.state === 'grid') {
      const m = this.meets[this.meet];
      return { label: `On the line · ${Math.max(1, Math.ceil(COUNTDOWN - this.t))}`, x: m.x, z: m.z, marker: false, subtle: true };
    }
    if (this.state !== 'race' || !r) return null;
    const cp = r.cps[Math.min(this.passed, r.cps.length - 1)];
    const last = this.passed >= r.cps.length - 1;
    return { label: `Race · ${last ? 'finish' : `checkpoint ${this.passed + 1}/${r.cps.length}`} · ${ordinal(this.place())}`, x: cp.x, z: cp.z, marker: true, subtle: true };
  }

  step(input: InputFrame, dt: number): void {
    const s = this.sim;
    this.tick -= dt;
    const hour = s.clock * 24;
    if (this.state === 'idle') {
      if (this.tick > 0) return;
      this.tick = 1;
      if (!isRaceHour(hour) || s.wanted.stars > 0 || s.metro || s.death) return;
      for (let i = 0; i < this.meets.length; i++) {
        const m = this.meets[i];
        const d = dist(m.x, m.z, s.px, s.pz);
        if (this.again[i] > s.time || d < 60 || d > MEET_NEAR || s.inView(m.x, m.z)) continue;
        this.gather(i);
        return;
      }
      return;
    }
    const m = this.meets[this.meet];
    // A patrol gets a look at the crowd: everyone scatters.
    if (this.crowdSeen()) return this.bust();
    if (this.state === 'meet') {
      if (dist(m.x, m.z, s.px, s.pz) > MEET_FAR || !isRaceHour(hour)) return this.disperse(0);
      this.stepJoin(input, dt);
      return;
    }
    this.t += dt;
    if (this.state === 'grid') {
      const before = Math.ceil(COUNTDOWN - (this.t - dt));
      const now = Math.ceil(COUNTDOWN - this.t);
      if (now !== before && now > 0) s.speech = { name: 'Starter', text: `${now}...`, t: 0.9 };
      if (this.t >= COUNTDOWN) {
        this.state = 'race';
        this.t = 0;
        s.speech = { name: 'Starter', text: 'Go!', t: 1.2 };
      }
      return;
    }
    this.stepRace(dt);
  }

  /** The racers' driving (called with the AI's inputs, after traffic): allocation-free per car but the route. */
  drive(inputs: Map<number, VehicleInput>, dt: number): void {
    if (this.state === 'idle') return;
    const s = this.sim;
    const r = this.route;
    for (const x of this.racers) {
      const v = s.vehicleById(x.car);
      if (!v || !v.alive || v.driver !== 'npc') continue;
      if (this.state !== 'race' || !r || x.passed >= r.cps.length) {
        inputs.set(v.id, HOLD);
        continue;
      }
      // Stuck (a wall, a car across the road): back off, then pick up the line again.
      x.stuck = speed(v) < 1.2 ? x.stuck + dt : 0;
      if (x.stuck > 2.5 && x.reverse <= 0) {
        x.reverse = 1.4;
        x.stuck = 0;
      }
      if (x.reverse > 0) {
        x.reverse -= dt;
        inputs.set(v.id, { throttle: -1, steer: Math.sin(v.id) > 0 ? 1 : -1, handbrake: false, boost: false });
        if (x.reverse <= 0) x.route = this.lineFrom(x.passed, v);
        continue;
      }
      // Knocked well off the line: route back to the next checkpoint.
      const tgt = x.route.pts[x.route.idx];
      if (tgt && dist(v.x, v.z, tgt.x, tgt.z) > 160) x.route = this.lineFrom(x.passed, v);
      const inp = driveRoute(v, x.route, { city: s.city, cruise: x.cruise, overtake: true, others: s.vehicles });
      avoidWalls(s.city, v, inp);
      inputs.set(v.id, inp);
    }
  }

  // ------------------------------------------------------------ the meet

  private gather(i: number): void {
    const s = this.sim;
    const m = this.meets[i];
    const f = forward(m.heading);
    const rt = right(m.heading);
    const lane = 2.4;
    this.racers = [];
    this.crowd = [];
    const slots = [[lane, 7], [-lane, 7], [lane, -2]];
    for (let k = 0; k < RIVALS; k++) {
      const kind = RIVAL_KINDS[this.rng.int(0, RIVAL_KINDS.length - 1)];
      const spec = SPECS[kind];
      const [side, ahead] = slots[k];
      const x = m.x + rt.x * side + f.x * ahead;
      const z = m.z + rt.z * side + f.z * ahead;
      const v = s.spawnVehicleFrom(kind, x, z, m.heading, this.rng.pick(spec.colors));
      v.driver = 'npc';
      this.racers.push({ car: v.id, route: { pts: [], idx: 0, start: { x, z }, lane: 2 }, passed: 0, stuck: 0, reverse: 0, cruise: Math.min(42, spec.maxSpeed * this.rng.range(0.72, 0.82)) });
    }
    // The crowd on the pavements either side, and a starter out front.
    for (let k = 0; k < CROWD; k++) {
      const side = k % 2 ? 1 : -1;
      const along = (k >> 1) * 4 - 2;
      const off = k === CROWD - 1 ? 0 : side * 8.5;
      const p = s.spawnPedFrom(this.rng, m.x + rt.x * off + f.x * (k === CROWD - 1 ? 13 : along), m.z + rt.z * off + f.z * (k === CROWD - 1 ? 13 : along));
      p.mode = 'idle';
      p.timer = 1e9;
      p.armed = false;
      p.heading = Math.atan2(m.x - p.x, m.z - p.z);
      this.crowd.push(p.id);
    }
    this.meet = i;
    this.state = 'meet';
    this.entry = entryFor(i, Math.floor(s.time / DAY_LENGTH), s.city.seed);
    this.progress = 0;
    this.passed = 0;
    this.route = null;
    this.flarePts.length = 0;
  }

  private stepJoin(input: InputFrame, dt: number): void {
    const s = this.sim;
    const m = this.meets[this.meet];
    const v = s.playerVehicle;
    const ok = s.mode.mode === 'driving' && !!v && v.spec.body !== 'boat' && dist(v.x, v.z, m.x, m.z) < MEET_REACH && speed(v) < 2;
    if (!ok || !input.rob) {
      this.progress = 0;
      return;
    }
    this.progress += dt / JOIN_TIME;
    if (this.progress < 1) return;
    this.progress = 0;
    if (POLICE_KINDS.includes(v!.spec.kind)) {
      s.speech = { name: 'Racer', text: 'In a cop car? Get lost.', t: 2.4 };
      return;
    }
    if (s.wanted.stars > 0) {
      s.speech = { name: 'Racer', text: 'You\'re bringing heat. Not tonight.', t: 2.4 };
      return;
    }
    if (s.cash < this.entry) {
      s.speech = { name: 'Racer', text: `It's $${this.entry} to get in. Come back with it.`, t: 2.4 };
      return;
    }
    s.addCash(-this.entry, 'Race entry');
    this.route = makeRoute(s.city, m, this.rng);
    if (this.route.cps.length < 2) {
      s.addCash(this.entry, 'Race off');
      return this.disperse(0);
    }
    for (const x of this.racers) {
      const c = s.vehicleById(x.car);
      x.route = { pts: this.route.path.slice(), idx: 0, start: c ? { x: c.x, z: c.z } : { x: m.x, z: m.z }, lane: 2 };
    }
    this.state = 'grid';
    this.t = 0;
    this.passed = 0;
    this.out = 0;
    this.setFlares();
    s.notify(`Race: ${this.route.cps.length} checkpoints, flares at each. Winner takes $${this.pot.toLocaleString()}.`);
  }

  // ------------------------------------------------------------ the race

  private stepRace(dt: number): void {
    const s = this.sim;
    const r = this.route!;
    // Rivals through their checkpoints.
    for (const x of this.racers) {
      const c = s.vehicleById(x.car);
      if (!c || !c.alive || x.passed >= r.cps.length) continue;
      const q = r.cps[x.passed];
      if (dist(c.x, c.z, q.x, q.z) < CHECKPOINT_R) {
        x.passed++;
        if (x.passed >= r.cps.length) {
          s.notify('Someone else took the race. Your money\'s gone.');
          return this.disperse(MEET_AGAIN);
        }
      }
    }
    // You.
    const v = s.playerVehicle;
    if (s.mode.mode === 'driving' && v && v.alive) {
      this.out = 0;
      const q = r.cps[this.passed];
      if (dist(v.x, v.z, q.x, q.z) < CHECKPOINT_R) {
        this.passed++;
        if (this.passed >= r.cps.length) {
          this.wins++;
          s.addCash(this.pot, 'Won a street race');
          s.speech = { name: 'Racer', text: this.rng.pick(['Damn. Take it, it\'s yours.', 'Lucky. Next time.', 'Nice driving. The pot\'s yours.']), t: 2.6 };
          return this.disperse(MEET_AGAIN);
        }
        this.setFlares();
      }
    } else {
      this.out += dt;
      if (this.out > OUT_OF_CAR || s.death) {
        s.notify('You dropped out of the race.');
        return this.disperse(MEET_AGAIN);
      }
    }
    if (this.t > RACE_LIMIT) this.disperse(MEET_AGAIN);
  }

  /** Two flares either side of the road at the next two checkpoints. */
  private setFlares(): void {
    const r = this.route;
    this.flarePts.length = 0;
    if (!r) return;
    for (let k = this.passed; k < Math.min(r.cps.length, this.passed + 2); k++) {
      const q = r.cps[k];
      const p = k === 0 ? this.meets[this.meet] : r.cps[k - 1];
      const h = Math.atan2(q.x - p.x, q.z - p.z);
      const rt = right(h);
      this.flarePts.push({ x: q.x + rt.x * 6, z: q.z + rt.z * 6 }, { x: q.x - rt.x * 6, z: q.z - rt.z * 6 });
    }
  }

  /** A line from here back onto the route: the roads to the next checkpoint, then the rest of the course. */
  private lineFrom(passed: number, v: Parameters<typeof planRoute>[1]): Route {
    const r = this.route!;
    const cp = r.cps[Math.min(passed, r.cps.length - 1)];
    const route = planRoute(this.sim.city, v, cp.x, cp.z, 2);
    // Then on along the course from that checkpoint.
    let from = 0;
    for (let i = 0; i < r.path.length; i++) if (r.path[i].x === cp.x && r.path[i].z === cp.z) from = i + 1;
    for (let i = from; i < r.path.length; i++) route.pts.push(r.path[i]);
    return route;
  }

  private crowdSeen(): boolean {
    const s = this.sim;
    const m = this.meets[this.meet];
    const gy = s.city.groundHeight(m.x, m.z) + 1.4;
    for (const [id] of s.police) {
      const v = s.vehicleById(id);
      if (!v || !v.alive || v.driver !== 'police') continue;
      if (dist(v.x, v.z, m.x, m.z) > CROWD_SEEN) continue;
      if (s.clearShot(v.x, v.y + 1.4, v.z, m.x, gy, m.z)) return true;
    }
    return false;
  }

  private bust(): void {
    const s = this.sim;
    const m = this.meets[this.meet];
    const racing = this.state === 'race' || this.state === 'grid';
    for (const id of this.crowd) {
      const p = this.ped(id);
      if (p && p.alive) scare(p, m.x, m.z, 1, 20);
    }
    s.notify(racing ? 'The police broke up the meet. The organiser ran off with the pot.' : 'The police broke up the race meet.');
    this.disperse(MEET_AGAIN, true);
  }

  /** Everyone goes home: the racers join the traffic, the crowd walks off. */
  private disperse(again: number, scatter = false): void {
    const s = this.sim;
    if (this.meet >= 0) this.again[this.meet] = s.time + again;
    for (const x of this.racers) {
      const v = s.vehicleById(x.car);
      if (!v || !v.alive || v.driver !== 'npc') continue;
      const e = nearestEdge(s.city, v.x, v.z, v.heading);
      s.traffic.set(v.id, createTrafficBrain(v.id, e.a, e.b));
    }
    if (!scatter) {
      for (const id of this.crowd) {
        const p = this.ped(id);
        if (p && p.alive && p.mode === 'idle') {
          p.mode = 'walk';
          p.timer = 0;
        }
      }
    }
    this.racers = [];
    this.crowd = [];
    this.route = null;
    this.flarePts.length = 0;
    this.state = 'idle';
    this.meet = -1;
    this.progress = 0;
  }

  private ped(id: number): PedState | null {
    for (const p of this.sim.peds) if (p.id === id) return p;
    return null;
  }
}
