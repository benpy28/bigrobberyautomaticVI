/**
 * Hit contracts in the running game (contracts.ts has the pure rules). Owns the handlers at the three
 * dens, the active contract and the people / cars it puts in the world: the target, the bodyguards,
 * and for a tier-3 job the politician's car with its police escort. Everything it spawns comes from
 * its own Rng stream and id range (sim.spawnPedFrom / spawnVehicleFrom), so the main stream never shifts.
 */
import { Rng } from '../core/rng';
import { dist, forward, right } from '../core/math';
import { inViewCone } from '../systems/detection';
import {
  claimCheck, CONTRACT_FAR, contractFee, CONTRACT_NEAR, Contract, describeContract, Den, GUARDS, inWindow, makeContract, parseContract, pickDens,
  scheduleText, TARGET_HEALTH, tierUnlocked, TIER_UNLOCK,
} from '../systems/contracts';
import { integrate, type PedState } from '../ai/peds';
import { createTrafficBrain, spawnPose } from '../ai/traffic';
import { createPoliceUnit } from '../ai/police';
import { speed } from '../vehicle/vehicle';
import { passengerKillKey, type Simulation } from './simulation';

/** Handlers are put behind their counter while you're within this of the den. */
const HANDLER_NEAR = 70;
const HANDLER_FAR = 110;
/** A tier-1 target who sees you this close (or with a gun out within SPOT_GUN) pulls his gun once he's sure. */
const SPOT_RANGE = 9;
const SPOT_GUN = 22;
/** Seconds of looking at you before a tier-1 target makes you. */
const SPOT_TIME = 1.6;
/** Bodyguards hear shots / notice trouble within this. */
const GUARD_ALERT = 45;

export interface ContractSave {
  contract: unknown;
  finished: number;
  nextId: number;
}

export class ContractRun {
  readonly dens: Den[];
  contract: Contract | null = null;
  /** Contracts paid out so far (unlocks the higher tiers). */
  finished = 0;
  /** People and vehicles in the world for the active contract. */
  targetId = -1;
  guardIds: number[] = [];
  vipCar = -1;
  escortIds: number[] = [];
  /** The motorcade has been hit: guards out, car running. */
  alerted = false;
  private rng: Rng;
  private nextId = 1;
  private handlers = new Map<number, PedState>();
  /** An offer the handler made you: T again within the time takes it. */
  private offer: { den: number; c: Contract; until: number } | null = null;
  private spotT = 0;
  private tick = 0;
  private shotsSeen = 0;
  private guardsOut = false;

  constructor(private readonly sim: Simulation) {
    this.dens = pickDens(sim.city);
    this.rng = new Rng((sim.city.seed ^ 0xc047) >>> 0);
  }

  // ------------------------------------------------------------ queries

  isHandler(p: PedState): number {
    for (const [d, h] of this.handlers) if (h === p) return d;
    return -1;
  }

  /** Never despawned by the population pass (the runner takes them out itself). */
  keepsPed(id: number): boolean {
    if (id === this.targetId) return true;
    for (const g of this.guardIds) if (g === id) return true;
    for (const h of this.handlers.values()) if (h.id === id) return true;
    return false;
  }

  keepsVehicle(id: number): boolean {
    return id === this.vipCar || this.escortIds.includes(id);
  }

  /** The contract target (on foot): keeps the plain x4 head-shot maths. */
  isTarget(pedId: number): boolean {
    return pedId >= 0 && pedId === this.targetId;
  }

  /** The target's seat in the motorcade car (the front passenger). */
  isTargetSeat(vehicleId: number): boolean {
    return vehicleId === this.vipCar && this.contract?.tier === 3;
  }

  /** The handler you're facing: a context prompt. */
  prompt(): string | null {
    const t = this.sim.talkTarget;
    if (!t) return null;
    const d = this.isHandler(t);
    if (d < 0) return null;
    const c = this.contract;
    if (this.offer && this.offer.den === d && this.offer.until > this.sim.time) return '[T] Take the contract';
    if (c && c.den === d && c.done) return this.sim.wanted.stars > 0 ? 'Lose the heat before you collect' : '[T] Collect your fee';
    return `[T] Talk to ${this.dens[d].handler} about work`;
  }

  /** The single objective line (and a marker: none until you've seen the target, then a subtle one). */
  objective(): { label: string; x: number; z: number; marker: boolean; subtle: boolean } | null {
    const c = this.contract;
    if (!c) return null;
    const s = this.sim;
    const den = this.dens[c.den];
    if (c.done) {
      const d = Math.round(dist(den.x, den.z, s.px, s.pz));
      return { label: `Contract done. Collect from ${den.handler} at ${den.name}${s.wanted.stars > 0 ? ' once the heat is off' : ''} (${d} m)`, x: den.x, z: den.z, marker: true, subtle: false };
    }
    const pos = this.targetPos();
    if (c.seen && pos) {
      const d = Math.round(dist(pos.x, pos.z, s.px, s.pz));
      return { label: `Contract: ${c.name} (${d} m)`, x: pos.x, z: pos.z, marker: true, subtle: true };
    }
    const where = c.tier === 3 ? 'driven round' : 'around';
    return { label: `Contract: ${c.name}, ${c.tier === 3 ? 'dark saloon, police escort' : c.look}, ${where} ${c.areaName} ${scheduleText(c)}`, x: c.areaX, z: c.areaZ, marker: false, subtle: false };
  }

  targetPos(): { x: number; z: number } | null {
    if (this.contract?.tier === 3) {
      const v = this.sim.vehicleById(this.vipCar);
      return v ? { x: v.x, z: v.z } : null;
    }
    const p = this.ped(this.targetId);
    return p ? { x: p.x, z: p.z } : null;
  }

  // ------------------------------------------------------------ talking to a handler

  /** T at a handler. Returns true if it was one (the usual chat doesn't run). */
  talk(p: PedState): boolean {
    const d = this.isHandler(p);
    if (d < 0) return false;
    const s = this.sim;
    const den = this.dens[d];
    const say = (text: string) => {
      s.say(text, { name: `${den.handler}, ${den.name}`, t: 3 + text.length * 0.04, prio: 3 });
      p.heading = Math.atan2(s.px - p.x, s.pz - p.z);
    };
    if (s.gunDrawn()) {
      say('Put that away before you talk to me.');
      return true;
    }
    const c = this.contract;
    if (c) {
      const r = claimCheck(c, d, s.wanted.stars);
      if (r === 'paid') {
        const fee = contractFee(c);
        s.addCash(fee, c.accident ? `Contract on ${c.name}: a tragic accident (+50%)` : `Contract on ${c.name}: paid`);
        this.finished++;
        this.contract = null;
        this.clearWorld();
        say(this.rng.pick(['Clean work. Here.', "It's in the envelope. Count it later.", 'Good. Now forget my face.']));
      } else if (r === 'wanted') say('Not with the cops on you. Come back when it\'s quiet.');
      else if (r === 'wrongDen') say(`You've already got work from ${this.dens[c.den].handler}. Finish that first.`);
      else say(`${c.name} is still breathing. ${describeContract(c)}`);
      return true;
    }
    if (!tierUnlocked(den.tier, this.finished)) {
      say(`I don't know you. Do ${TIER_UNLOCK[den.tier] - this.finished > 1 ? 'a couple of jobs' : 'a job'} for someone else first.`);
      return true;
    }
    if (s.wanted.stars > 0) {
      say("You're hot. Get lost till it cools off.");
      return true;
    }
    if (this.offer && this.offer.den === d && this.offer.until > s.time) {
      this.contract = this.offer.c;
      this.offer = null;
      this.spotT = 0;
      this.alerted = false;
      this.guardsOut = false;
      s.notify(`Contract taken: ${this.contract.name} ($${this.contract.pay.toLocaleString()}). Details: Phone > Work > Contacts.`);
      say('Half the city owes them money. Nobody will miss them.');
      return true;
    }
    const offer = makeContract(this.nextId++, den, d, s.city, this.rng, { x: den.x, z: den.z });
    this.offer = { den: d, c: offer, until: s.time + 12 };
    say(`${describeContract(offer)} $${offer.pay.toLocaleString()}. Press T if you're in.`);
    return true;
  }

  /** Give up the contract (the phone). */
  cancel(): void {
    if (!this.contract) return;
    this.sim.notify(`Contract on ${this.contract.name} dropped`);
    this.contract = null;
    this.clearWorld();
  }

  // ------------------------------------------------------------ every step

  step(dt: number): void {
    const s = this.sim;
    this.tick -= dt;
    const slow = this.tick <= 0;
    if (slow) {
      this.tick = 0.25;
      this.stepHandlers();
    }
    const c = this.contract;
    if (!c || c.done) return;
    // Dead: done if it was your doing; someone else's round, a crash or a fire you'd nothing to do with
    // and the handler won't pay for it: the contract is off.
    if (this.targetDead()) {
      if (!this.yourKill()) {
        s.notify(`${c.name} is dead, but not by your hand. ${this.dens[c.den].handler} won't pay for that: the contract is off.`);
        this.contract = null;
        this.release();
        return;
      }
      c.done = true;
      c.accident = c.tier !== 3 && this.targetId >= 0 && s.lastVehicularKill === this.targetId;
      c.seen = true;
      s.notify(`${c.name} is dead. Collect from ${this.dens[c.den].handler} at ${this.dens[c.den].name}${s.wanted.stars > 0 ? ' once the heat is off' : ''}.`);
      // Any minders left keep fighting where they are, then the population pass takes them.
      this.release();
      return;
    }
    if (slow) this.stepPresence();
    if (c.tier === 3) this.stepMotorcade(dt);
    else this.stepTargetOnFoot(dt);
    // You've laid eyes on them: from now on there's a (subtle) marker.
    if (!c.seen && slow) {
      const pos = this.targetPos();
      if (pos && dist(pos.x, pos.z, s.px, s.pz) < 45 && s.inView(pos.x, pos.z, s.city.groundHeight(pos.x, pos.z) + 1.4)) {
        c.seen = true;
        s.notify(`That's ${c.name}.`);
      }
    }
  }

  /** The target's death was yours (the politician's seat, for the motorcade). */
  private yourKill(): boolean {
    const c = this.contract!;
    return c.tier === 3 ? this.sim.killedByPlayer(passengerKillKey(this.vipCar)) : this.sim.killedByPlayer(this.targetId);
  }

  private targetDead(): boolean {
    const c = this.contract!;
    if (c.tier === 3) {
      if (this.vipCar < 0) return false;
      const v = this.sim.vehicleById(this.vipCar);
      return !v || !v.alive || this.sim.passengerDead(this.vipCar);
    }
    if (this.targetId < 0) return false;
    const p = this.ped(this.targetId);
    return !p || !p.alive;
  }

  private ped(id: number): PedState | null {
    if (id < 0) return null;
    for (const p of this.sim.peds) if (p.id === id) return p;
    return null;
  }

  /** Handlers stand at their dens while you're about (one replaced once you're well away if killed). */
  private stepHandlers(): void {
    const s = this.sim;
    this.dens.forEach((den, i) => {
      const d = dist(den.x, den.z, s.px, s.pz);
      const h = this.handlers.get(i);
      if (h && (d > HANDLER_FAR || (!h.alive && d > 120))) {
        if (h.alive || d > 120) s.removePed(h);
        this.handlers.delete(i);
      }
      if (!this.handlers.has(i) && d < HANDLER_NEAR) {
        const p = s.spawnPedFrom(this.rng, den.x, den.z);
        p.fixed = { x: den.x, z: den.z, facing: den.facing };
        p.mode = 'idle';
        p.heading = den.facing;
        p.armed = false;
        p.wallet = 250;
        p.y = s.city.buildings[den.building].base;
        this.handlers.set(i, p);
      }
    });
  }

  /** In the target's hours and you're near: put them in the world out of your sight; far off, take them out. */
  private stepPresence(): void {
    const s = this.sim;
    const c = this.contract!;
    const hour = s.clock * 24;
    const d = dist(c.areaX, c.areaZ, s.px, s.pz);
    const present = c.tier === 3 ? this.vipCar >= 0 : this.targetId >= 0;
    if (present) {
      const pos = this.targetPos();
      const far = pos ? dist(pos.x, pos.z, s.px, s.pz) : Infinity;
      // Gone home (out of hours) or you're far away: they leave once you can't see them.
      if ((far > CONTRACT_FAR || (!inWindow(c, hour) && !this.alerted)) && (!pos || !s.inView(pos.x, pos.z))) this.clearWorld();
      return;
    }
    if (!inWindow(c, hour) || d > CONTRACT_NEAR || s.wanted.stars >= 3) return;
    if (c.tier === 3) this.spawnMotorcade();
    else this.spawnOnFoot();
  }

  private spawnOnFoot(): void {
    const s = this.sim;
    const c = this.contract!;
    // A spot on the pavement near their area that you can't see.
    const g = s.city.peds;
    let spot: { x: number; z: number } | null = null;
    for (let i = 0; i < 12; i++) {
      const n = g.nodes[g.nearest(c.areaX + this.rng.range(-30, 30), c.areaZ + this.rng.range(-30, 30))];
      if (!n || s.inView(n.x, n.z, s.city.groundHeight(n.x, n.z) + 1.5) || dist(n.x, n.z, s.px, s.pz) < 25) continue;
      spot = { x: n.x, z: n.z };
      break;
    }
    if (!spot) return;
    const t = s.spawnPedFrom(this.rng, spot.x, spot.z);
    t.shirt = c.shirt;
    t.pants = c.pants;
    t.health = TARGET_HEALTH[c.tier];
    t.maxHealth = t.health;
    t.armed = true;
    t.brave = true;
    t.wallet = this.rng.int(200, 900);
    this.targetId = t.id;
    this.spotT = 0;
    this.alerted = false;
    if (c.tier === 2) {
      // A meeting on the corner: he stands about, the minders round him.
      t.mode = 'idle';
      t.timer = 1e9;
      this.guardIds = [];
      for (let k = 0; k < GUARDS[2]; k++) {
        const a = (k / GUARDS[2]) * Math.PI * 2 + 0.6;
        const gp = s.spawnPedFrom(this.rng, spot.x + Math.sin(a) * 2.2, spot.z + Math.cos(a) * 2.2);
        this.dressGuard(gp, k === 0 ? 'pistol' : 'rifle');
        gp.heading = a;
        this.guardIds.push(gp.id);
      }
    }
  }

  private dressGuard(g: PedState, gun: 'pistol' | 'rifle'): void {
    g.shirt = 0x111111;
    g.pants = 0x111111;
    g.armed = true;
    g.brave = true;
    g.gun = gun === 'rifle' ? 'rifle' : undefined;
    g.health = 100;
    g.maxHealth = 100;
    g.mode = 'idle';
    g.timer = 1e9;
    g.wallet = this.rng.int(40, 220);
  }

  /** Tiers 1-2 on foot: a tier-1 target makes you and pulls his gun; tier-2 minders cover him and fight. */
  private stepTargetOnFoot(dt: number): void {
    const s = this.sim;
    const c = this.contract!;
    const t = this.ped(this.targetId);
    if (!t || !t.alive) return;
    if (c.tier === 1) {
      if (t.mode === 'fight') return;
      const d = dist(t.x, t.z, s.px, s.pz);
      const gun = s.gunDrawn();
      const sees = (d < SPOT_RANGE || (gun && d < SPOT_GUN)) && inViewCone(t.x, t.z, t.heading, 2.1, SPOT_GUN, s.px, s.pz)
        && s.clearShot(t.x, t.y + 1.6, t.z, s.px, s.player.y + 1.2, s.pz);
      this.spotT = sees ? this.spotT + dt * (gun ? 2 : 1) : Math.max(0, this.spotT - dt * 0.5);
      // Hurt (threatened for real) or made you: out comes the pistol.
      if (this.spotT >= SPOT_TIME || (t.maxHealth !== undefined && t.health < t.maxHealth && !t.down)) {
        t.armed = true;
        t.fists = false;
        s.startFight(t, -1);
        if (this.spotT >= SPOT_TIME) s.say(this.rng.pick(['I know who sent you!', "You picked the wrong guy.", 'Not today, friend!']), { name: c.name, ped: t, t: 2.4, panic: true });
        this.spotT = 0;
      }
      return;
    }
    // Tier 2: anything wrong near them and the minders go to work.
    if (!this.alerted) {
      const near = dist(t.x, t.z, s.px, s.pz) < GUARD_ALERT;
      const shots = s.counters.shots !== this.shotsSeen && near;
      this.shotsSeen = s.counters.shots;
      let trouble = shots || (t.maxHealth !== undefined && t.health < t.maxHealth);
      for (const id of this.guardIds) {
        const g = this.ped(id);
        if (!g) continue;
        if (!g.alive || (g.maxHealth !== undefined && g.health < g.maxHealth)) trouble = true;
        else if (s.gunDrawn() && dist(g.x, g.z, s.px, s.pz) < 25 && s.clearShot(g.x, g.y + 1.6, g.z, s.px, s.player.y + 1.2, s.pz)) trouble = true;
        else if (dist(t.x, t.z, s.px, s.pz) < 2.5 && dist(g.x, g.z, s.px, s.pz) < 8) trouble = true;
      }
      if (trouble) {
        this.alerted = true;
        s.say(this.rng.pick(['Get him out of here!', 'Contact! Cover the boss!', 'Down, sir, down!']), { name: 'Bodyguard', t: 2.2, panic: true });
      }
    }
    if (this.alerted) {
      // Minders fight; the boss runs for cover (one minder stays with him).
      this.guardIds.forEach((id, k) => {
        const g = this.ped(id);
        if (!g || !g.alive || g.down) return;
        if (k === 0 && t.mode === 'flee' && dist(g.x, g.z, t.x, t.z) > 3) {
          // The close-protection man sticks with him.
          g.mode = 'idle';
          g.timer = 1e9;
          const dx = t.x - g.x;
          const dz = t.z - g.z;
          const l = Math.hypot(dx, dz) || 1;
          integrate(g, (dx / l) * 4, (dz / l) * 4, dt, s.city);
          g.heading = Math.atan2(s.px - g.x, s.pz - g.z);
          return;
        }
        if (g.mode !== 'fight' || g.timer < 2) s.startFight(g, -1);
      });
      if (t.mode !== 'flee' && t.mode !== 'fight') {
        t.timer = 0;
        s.sendToCover(t, s.px, s.pz);
      }
    }
  }

  // ------------------------------------------------------------ tier 3: the motorcade

  private spawnMotorcade(): void {
    const s = this.sim;
    const c = this.contract!;
    const g = s.city.traffic;
    const a = g.nearest(c.areaX, c.areaZ);
    const nb = g.neighbours(a);
    if (!nb.length) return;
    const b = nb[this.rng.int(0, nb.length - 1)];
    const pose = spawnPose(s.city, a, b, 0.6);
    if (s.inView(pose.x, pose.z) || dist(pose.x, pose.z, s.px, s.pz) < 40) return;
    // The car with the politician in the front passenger seat (ids from the runner's own range, divisible by 3).
    const vip = s.spawnVehicleFrom('luxury', pose.x, pose.z, pose.heading, 0x0b0c10, true);
    vip.driver = 'npc';
    s.traffic.set(vip.id, createTrafficBrain(vip.id, a, b));
    this.vipCar = vip.id;
    this.escortIds = [];
    const f = forward(pose.heading);
    for (let k = 0; k < 2; k++) {
      const back = 10 + k * 9;
      const pv = s.spawnVehicleFrom('cruiser', pose.x - f.x * back, pose.z - f.z * back, pose.heading, 0xf8f9fa, false);
      pv.driver = 'police';
      const u = createPoliceUnit(pv.id, 'escort', a, b, k === 0 ? 1 : -1);
      u.escortOf = vip.id;
      u.escortGap = back;
      s.police.set(pv.id, u);
      this.escortIds.push(pv.id);
    }
    this.alerted = false;
    this.guardsOut = false;
  }

  private stepMotorcade(_dt: number): void {
    const s = this.sim;
    const v = s.vehicleById(this.vipCar);
    if (!v || !v.alive) return;
    // Escorts the police took off the job (a pursuit) are no longer ours to keep.
    this.escortIds = this.escortIds.filter((id) => {
      const u = s.police.get(id);
      return !!u && u.mode === 'escort';
    });
    if (!this.alerted) {
      const shots = s.counters.shots !== this.shotsSeen && dist(v.x, v.z, s.px, s.pz) < GUARD_ALERT;
      this.shotsSeen = s.counters.shots;
      if (shots || s.hitByPlayerAt(v.id) > s.time - 1 || v.health < v.spec.maxHealth * 0.8) this.alerted = true;
    }
    const b = s.traffic.get(v.id);
    if (this.alerted && b) b.panic = Math.max(b.panic, 20);
    // Stopped once things have gone wrong (blocked, crashed, wheels shot): the minders get out and fight.
    if (this.alerted && !this.guardsOut && speed(v) < 3) {
      this.guardsOut = true;
      const r = right(v.heading);
      this.guardIds = [];
      for (const side of [-1, 1]) {
        const gx = v.x + r.x * side * (v.spec.width / 2 + 0.9);
        const gz = v.z + r.z * side * (v.spec.width / 2 + 0.9);
        const g = s.spawnPedFrom(this.rng, gx, gz);
        this.dressGuard(g, 'rifle');
        s.startFight(g, -1);
        this.guardIds.push(g.id);
      }
      s.say('Principal under attack! Stay in the car, sir!', { name: 'Close protection', t: 2.4, panic: true });
    }
    for (const id of this.guardIds) {
      const g = this.ped(id);
      if (g && g.alive && !g.down && (g.mode !== 'fight' || g.timer < 2)) s.startFight(g, -1);
    }
  }

  /** Take the contract's people and cars out of the world (they'll be put back later if still needed). */
  private clearWorld(): void {
    const s = this.sim;
    const t = this.ped(this.targetId);
    if (t) s.removePed(t);
    for (const id of this.guardIds) {
      const g = this.ped(id);
      if (g) s.removePed(g);
    }
    if (this.vipCar >= 0) s.removeVehicle(this.vipCar);
    for (const id of this.escortIds) s.removeVehicle(id);
    this.targetId = -1;
    this.guardIds = [];
    this.vipCar = -1;
    this.escortIds = [];
    this.alerted = false;
    this.guardsOut = false;
  }

  /** The target is dead: what's left (minders, the car, the escort) is ordinary world now. */
  private release(): void {
    const s = this.sim;
    for (const id of this.escortIds) {
      const u = s.police.get(id);
      if (u && u.mode === 'escort') u.mode = s.wanted.stars > 0 ? 'search' : 'leave';
    }
    this.targetId = -1;
    this.guardIds = [];
    this.vipCar = -1;
    this.escortIds = [];
  }

  // ------------------------------------------------------------ saves

  save(): ContractSave {
    return { contract: this.contract ? { ...this.contract } : null, finished: this.finished, nextId: this.nextId };
  }

  load(d: Partial<ContractSave> | undefined): void {
    if (!d) return;
    this.contract = parseContract(d.contract);
    if (this.contract && (this.contract.den < 0 || this.contract.den >= this.dens.length)) this.contract = null;
    this.finished = typeof d.finished === 'number' && d.finished >= 0 ? Math.floor(d.finished) : 0;
    this.nextId = typeof d.nextId === 'number' ? d.nextId : this.nextId;
    this.clearWorld();
  }
}
