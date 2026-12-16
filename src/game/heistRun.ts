/**
 * Heists in the running game (heists.ts has the pure rules): casing, the guards on shift (the
 * runner's own Rng stream and id range, inside the building, posted only while you're near and
 * outside), prep from the phone (Work > Plans), the safe and the take (hot cash; stars as the bank).
 */
import { Rng } from '../core/rng';
import { dist } from '../core/math';
import type { InputFrame } from '../core/input';
import type { PedState } from '../ai/peds';
import { inViewCone } from '../systems/detection';
import {
  CASE_REACH, casingRate, GETAWAY_NEAR, HEIST_AGAIN, HEIST_KINDS, heistPlan, HeistKind, HeistSave, HeistTarget, JEWEL_PIECES, loudTool,
  parseHeistSave, pickHeists, PREP_PRICE, rollTake, safeTool, SafeTool,
} from '../systems/heists';
import { countOf, takeFromPack } from '../systems/inventory';
import type { Simulation } from './simulation';

/** Guards are posted once you're within this (and outside the building); stood down past GUARDS_FAR. */
const GUARDS_NEAR = 140;
const GUARDS_FAR = 320;
/** The getaway car is parked once you're within this of the target. */
const GETAWAY_PARK = 300;
/** A guard spots you within this (in his cone, line of sight). */
const GUARD_SIGHT = 18;
/** Snooping round the safe: a guard's eyes on you within this of it stops the casing. */
const SNOOP = 6;
/** Stand within this of the safe to work on it. */
const SAFE_REACH = 1.7;

const VERB: Record<SafeTool, string> = { thermal: 'set the thermal charge', drill: 'drill the safe', none: 'crack the safe by hand (slow)' };

interface Job {
  target: number;
  tool: SafeTool;
  progress: number;
  seconds: number;
}

export class HeistRun {
  readonly targets: HeistTarget[];
  readonly cased = new Set<HeistKind>();
  readonly casing = new Map<HeistKind, number>();
  /** Sim time each target can be hit again. */
  readonly again = new Map<HeistKind, number>();
  /** The target the getaway car is arranged for. */
  getaway: HeistKind | null = null;
  getawayCar = -1;
  /** Guards on shift, by target index (empty while not posted). */
  guards: number[][];
  /** The guards at this target are on to you. */
  alert: boolean[];
  job: Job | null = null;
  /** After the safe: the getaway car to get to (-1: none, or you're in it / it's gone). */
  fleeCar = -1;
  private shotsSeen = 0;
  private parkT = 0;
  private rng: Rng;

  constructor(private readonly sim: Simulation, avoid: ReadonlySet<number>) {
    this.targets = pickHeists(sim.city, avoid);
    this.guards = this.targets.map(() => []);
    this.alert = this.targets.map(() => false);
    this.rng = new Rng((sim.city.seed ^ 0x4e1a) >>> 0);
  }

  keepsPed(id: number): boolean {
    for (const g of this.guards) if (g.includes(id)) return true;
    return false;
  }

  keepsVehicle(id: number): boolean {
    return (id === this.getawayCar && this.getaway !== null) || id === this.fleeCar;
  }

  isGuard(id: number): boolean {
    return this.keepsPed(id);
  }

  ready(k: HeistKind): boolean {
    return (this.again.get(k) ?? 0) <= this.sim.time;
  }

  tool(): SafeTool {
    const p = this.sim.player;
    return safeTool(countOf(p.pack, 'thermal') > 0, countOf(p.pack, 'drill') > 0);
  }

  /** The target whose safe you're standing at (on foot, inside), or -1. */
  atSafe(): number {
    const s = this.sim;
    if (s.mode.mode !== 'onFoot') return -1;
    for (let i = 0; i < this.targets.length; i++) {
      const t = this.targets[i];
      if (dist(t.safeX, t.safeZ, s.px, s.pz) < SAFE_REACH && s.city.buildingAt(s.px, s.pz) === t.building && this.ready(t.kind)) return i;
    }
    return -1;
  }

  prompt(): string | null {
    const i = this.atSafe();
    if (i < 0) return null;
    const j = this.job;
    const tool = j && j.target === i ? j.tool : this.tool();
    return `Hold [E]: ${VERB[tool]}`;
  }

  objective(): { label: string; x: number; z: number; marker: boolean; subtle: boolean } | null {
    const j = this.job;
    if (j) {
      const t = this.targets[j.target];
      return { label: `${t.name}: ${VERB[j.tool].replace(/ \(slow\)/, '')} · ${Math.floor(j.progress * 100)}%`, x: t.safeX, z: t.safeZ, marker: false, subtle: true };
    }
    if (this.fleeCar >= 0) {
      const v = this.sim.vehicleById(this.fleeCar);
      if (!v || !v.alive || this.sim.mode.vehicleId === v.id || this.sim.hotCash.amount <= 0) this.fleeCar = -1;
      else return { label: `Get to the getaway car round the corner (${Math.round(dist(v.x, v.z, this.sim.px, this.sim.pz))} m)`, x: v.x, z: v.z, marker: true, subtle: false };
    }
    for (const t of this.targets) {
      const c = this.casing.get(t.kind) ?? 0;
      if (c <= 0 || this.cased.has(t.kind) || !this.near(t)) continue;
      return { label: `Casing ${t.name} · ${Math.floor(c * 100)}%`, x: t.doorX, z: t.doorZ, marker: false, subtle: true };
    }
    return null;
  }

  step(input: InputFrame, dt: number): void {
    const s = this.sim;
    for (let i = 0; i < this.targets.length; i++) {
      const t = this.targets[i];
      this.stepGuards(i, t);
      this.stepCasing(i, t, dt);
    }
    this.stepGetaway(dt);
    const j = this.job;
    if (j && dist(this.targets[j.target].doorX, this.targets[j.target].doorZ, s.px, s.pz) > 150) this.job = null;
    this.stepSafe(input, dt);
    this.shotsSeen = s.counters.shots;
  }

  // ------------------------------------------------------------ phone

  /** The phone's Work > Plans tab: one row per target, then the prep you can buy. */
  planRows(): { tag: string; title: string; detail: string; action: string | null; shady: boolean }[] {
    const s = this.sim;
    const rows: { tag: string; title: string; detail: string; action: string | null; shady: boolean }[] = [];
    const disguise = s.player.buffs.disguise > 0 || countOf(s.player.pack, 'disguise') > 0;
    const tool = this.tool();
    this.targets.forEach((t, i) => {
      const where = s.city.districtAt(t.doorX, t.doorZ).name;
      if (!this.ready(t.kind)) {
        rows.push({ tag: 'LAYING LOW', title: t.name, detail: `${where}. Hit recently: give it ${Math.ceil(((this.again.get(t.kind) ?? 0) - s.time) / 60)} min.`, action: `mark:heist:${i}`, shady: true });
        return;
      }
      if (!this.cased.has(t.kind)) {
        const c = Math.floor((this.casing.get(t.kind) ?? 0) * 100);
        rows.push({ tag: 'TARGET', title: t.name, detail: `${where}. Case it first: hang about by the door or inside, gun away, no stars, out of the guards' sight round the safe${c ? ` (${c}%)` : ''}. Going in blind: the alarm goes at once and there are more guards.`, action: `mark:heist:${i}`, shady: true });
        return;
      }
      const plan = heistPlan(true, tool);
      rows.push({
        tag: 'PLAN · CASED', title: t.name,
        detail: `${where}. ${plan.guards} guard on shift, alarm by the back door: quiet if nobody sees you. Safe: ${tool === 'none' ? 'locked, no tool (slow)' : tool === 'drill' ? 'drill (quiet)' : 'thermal charge (fast, loud)'}. Getaway: ${this.getaway === t.kind ? 'parked nearby ✓' : 'none'}. Disguise: ${disguise ? '✓' : 'none (a kit from any store)'}.`,
        action: `mark:heist:${i}`, shady: true,
      });
    });
    const cased = this.targets.filter((t) => this.cased.has(t.kind) && this.ready(t.kind));
    if (cased.length) {
      const has = (id: string) => countOf(s.player.pack, id);
      rows.push({ tag: 'PREP', title: `Safe drill · $${PREP_PRICE.drill.toLocaleString()}`, detail: has('drill') ? 'You have one ✓' : 'Opens a safe quietly in about ten seconds. Delivered to your backpack.', action: has('drill') ? null : 'buy:drill', shady: true });
      rows.push({ tag: 'PREP', title: `Thermal charge · $${PREP_PRICE.thermal}`, detail: `Burns through in seconds, but it's heard down the street. Used up.${has('thermal') ? ` You have ${has('thermal')}.` : ''}`, action: 'buy:thermal', shady: true });
      for (const t of cased) {
        if (this.getaway === t.kind) continue;
        rows.push({ tag: 'PREP', title: `Getaway car by ${t.name} · $${PREP_PRICE.getaway}`, detail: 'A clean car with the keys in it, left at a kerb round the corner.', action: `getaway:${t.kind}`, shady: true });
      }
    }
    return rows;
  }

  /** A Plans row was picked: `buy:drill`, `buy:thermal`, `getaway:<kind>`. */
  action(verb: string, what: string): boolean {
    const s = this.sim;
    if (verb === 'buy' && (what === 'drill' || what === 'thermal')) {
      const price = PREP_PRICE[what];
      if (s.cash < price) {
        s.notify(`That's $${price}.`);
        return true;
      }
      if (!s.receiveItem(what, 1)) {
        s.notify('No room in your backpack');
        return true;
      }
      s.addCash(-price, what === 'drill' ? 'Bought a safe drill' : 'Bought a thermal charge');
      this.trackNearestCased();
      return true;
    }
    if (verb === 'getaway' && HEIST_KINDS.includes(what as HeistKind)) {
      if (s.cash < PREP_PRICE.getaway) {
        s.notify(`That's $${PREP_PRICE.getaway}.`);
        return true;
      }
      if (this.getawayCar >= 0 && s.mode.vehicleId !== this.getawayCar) s.removeVehicle(this.getawayCar);
      this.getawayCar = -1;
      this.getaway = what as HeistKind;
      s.addCash(-PREP_PRICE.getaway, 'Getaway car');
      s.notify('The car will be waiting round the corner.');
      return true;
    }
    return false;
  }

  /** Got the tool: the cased target nearest you is what you're on (unless you're tracking another heist). */
  private trackNearestCased(): void {
    const s = this.sim;
    if (s.waypoint?.ref?.startsWith('heist:')) return;
    let best = -1;
    let bd = Infinity;
    this.targets.forEach((t, i) => {
      if (!this.cased.has(t.kind) || !this.ready(t.kind)) return;
      const d = dist(t.safeX, t.safeZ, s.px, s.pz);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best >= 0) s.setWaypoint(this.targets[best].safeX, this.targets[best].safeZ, this.targets[best].name, `heist:${best}`);
  }

  // ------------------------------------------------------------ save

  save(): HeistSave {
    const t = this.sim.time;
    const again: Partial<Record<HeistKind, number>> = {};
    for (const [k, until] of this.again) if (until > t) again[k] = Math.round(until - t);
    return { cased: [...this.cased], again, casing: Object.fromEntries(this.casing), getaway: this.getaway };
  }

  load(raw: unknown): void {
    const d = parseHeistSave(raw);
    this.cased.clear();
    for (const k of d.cased) this.cased.add(k);
    this.again.clear();
    for (const [k, left] of Object.entries(d.again)) this.again.set(k as HeistKind, this.sim.time + (left as number));
    this.casing.clear();
    for (const [k, v] of Object.entries(d.casing)) this.casing.set(k as HeistKind, v as number);
    this.getaway = d.getaway;
    this.getawayCar = -1;
  }

  // ------------------------------------------------------------ guards

  private near(t: HeistTarget): boolean {
    const s = this.sim;
    return s.city.buildingAt(s.px, s.pz) === t.building || dist(t.doorX, t.doorZ, s.px, s.pz) < CASE_REACH;
  }

  private sees(g: PedState): boolean {
    const s = this.sim;
    return dist(g.x, g.z, s.px, s.pz) < GUARD_SIGHT && inViewCone(g.x, g.z, g.heading, 2.1, GUARD_SIGHT, s.px, s.pz)
      && s.clearShot(g.x, g.y + 1.6, g.z, s.px, s.player.y + 1.2, s.pz);
  }

  private stepGuards(i: number, t: HeistTarget): void {
    const s = this.sim;
    const ids = this.guards[i];
    const d = dist(t.doorX, t.doorZ, s.px, s.pz);
    if (!ids.length) {
      if (d < GUARDS_NEAR && this.ready(t.kind) && s.city.buildingAt(s.px, s.pz) !== t.building) this.postGuards(i, t);
      return;
    }
    if (d > GUARDS_FAR && !this.alert[i] && (!this.job || this.job.target !== i)) {
      for (const id of ids) {
        const g = this.ped(id);
        if (g) s.removePed(g);
      }
      this.guards[i] = [];
      return;
    }
    if (this.alert[i]) return;
    // Trouble: a guard hurt or down, shots close by, a gun out where one of them can see it.
    let trouble = s.counters.shots !== this.shotsSeen && d < 40;
    for (const id of ids) {
      const g = this.ped(id);
      if (!g) continue;
      if (!g.alive || (g.maxHealth !== undefined && g.health < g.maxHealth)) trouble = true;
      else if (s.gunDrawn() && this.sees(g)) trouble = true;
    }
    if (trouble) this.raiseAlert(i);
  }

  private postGuards(i: number, t: HeistTarget): void {
    const s = this.sim;
    const b = s.city.buildings[t.building];
    const n = heistPlan(this.cased.has(t.kind), 'none').guards;
    // By the safe, then by the door, then between.
    const spots = [
      { x: t.safeX + (b.door.x - t.safeX) * 0.25, z: t.safeZ + (b.door.z - t.safeZ) * 0.25 },
      { x: b.door.x - Math.sin(b.door.facing) * 2.2, z: b.door.z - Math.cos(b.door.facing) * 2.2 },
      { x: (t.safeX + b.door.x) / 2, z: (t.safeZ + b.door.z) / 2 },
    ];
    for (let k = 0; k < n; k++) {
      const p = spots[k % spots.length];
      const g = s.spawnPedFrom(this.rng, p.x, p.z);
      g.shirt = 0x2b2d42;
      g.pants = 0x111111;
      g.armed = true;
      g.brave = true;
      g.health = 100;
      g.maxHealth = 100;
      g.mode = 'idle';
      g.timer = 1e9;
      g.heading = Math.atan2(b.door.x - p.x, b.door.z - p.z);
      this.guards[i].push(g.id);
    }
    this.alert[i] = false;
  }

  private raiseAlert(i: number): void {
    const s = this.sim;
    if (this.alert[i]) return;
    this.alert[i] = true;
    for (const id of this.guards[i]) {
      const g = this.ped(id);
      if (g && g.alive && !g.down) s.startFight(g, -1);
    }
    s.say(this.rng.pick(['Hey! Hands where I can see them!', 'We\'ve got a problem back here!', 'Drop it! Now!']), { name: 'Guard', t: 2.2, panic: true });
  }

  // ------------------------------------------------------------ casing

  private stepCasing(i: number, t: HeistTarget, dt: number): void {
    const s = this.sim;
    if (this.cased.has(t.kind) || !this.ready(t.kind)) return;
    const near = this.near(t);
    if (!near) return;
    let watched = false;
    if (dist(t.safeX, t.safeZ, s.px, s.pz) < SNOOP && s.city.buildingAt(s.px, s.pz) === t.building) {
      for (const id of this.guards[i]) {
        const g = this.ped(id);
        if (g && g.alive && this.sees(g)) watched = true;
      }
    }
    const rate = casingRate(near, s.mode.mode === 'onFoot', s.wanted.stars, s.gunDrawn(), watched);
    if (rate <= 0) return;
    const c = Math.min(1, (this.casing.get(t.kind) ?? 0) + rate * dt);
    this.casing.set(t.kind, c);
    if (c < 1) return;
    this.cased.add(t.kind);
    this.casing.delete(t.kind);
    // What you're on now: tracked without having to pick it (pin, beam and route follow each step).
    s.setWaypoint(t.safeX, t.safeZ, t.name, `heist:${i}`);
    s.notify(`You've worked out ${t.name}. Next: phone (P) > Work > Plans > buy a safe drill or a thermal charge.`);
    // You know when the shift's thin now: the extra guards go off (out of your sight).
    const keep = heistPlan(true, 'none').guards;
    const ids = this.guards[i];
    for (let k = ids.length - 1; k >= keep; k--) {
      const g = this.ped(ids[k]);
      if (g && s.inView(g.x, g.z, g.y + 1)) continue;
      if (g) s.removePed(g);
      ids.splice(k, 1);
    }
  }

  // ------------------------------------------------------------ getaway car

  private stepGetaway(dt: number): void {
    const s = this.sim;
    if (!this.getaway || this.getawayCar >= 0) return;
    // Looked for once a second (the kerb list is long).
    this.parkT -= dt;
    if (this.parkT > 0) return;
    this.parkT = 1;
    const t = this.targets.find((x) => x.kind === this.getaway);
    if (!t || dist(t.doorX, t.doorZ, s.px, s.pz) > GETAWAY_PARK) return;
    let best = null as null | { x: number; z: number; heading: number };
    let bd = GETAWAY_NEAR;
    for (const c of s.curbSpotList()) {
      const d = dist(c.x, c.z, t.doorX, t.doorZ);
      if (d < 12 || d > bd || s.inView(c.x, c.z)) continue;
      let clear = true;
      for (const v of s.vehicles) if (dist(v.x, v.z, c.x, c.z) < 5) clear = false;
      if (!clear) continue;
      bd = d;
      best = c;
    }
    if (!best) return;
    const v = s.spawnVehicleFrom('sedan', best.x, best.z, best.heading, 0x6f7b85);
    v.driver = 'none';
    v.y = s.city.groundHeight(v.x, v.z);
    s.keyed.add(v.id);
    s.parked.add(v.id);
    this.getawayCar = v.id;
  }

  // ------------------------------------------------------------ the safe

  private stepSafe(input: InputFrame, dt: number): void {
    const s = this.sim;
    const i = this.atSafe();
    if (i < 0 || !input.rob) return;
    const t = this.targets[i];
    let j = this.job;
    if (!j || j.target !== i) {
      const cased = this.cased.has(t.kind);
      const tool = this.tool();
      const plan = heistPlan(cased, tool);
      if (tool === 'thermal') takeFromPack(s.player, 'thermal', 1);
      j = this.job = { target: i, tool, progress: 0, seconds: plan.seconds };
      const victims = this.guards[i].filter((id) => this.ped(id)?.alive);
      // One charge for the job, now: blind, the alarm's straight through to the police; cased,
      // only if someone sees it (a guard still up, a passer-by at the door, a camera).
      s.crime('heist', t.safeX, t.safeZ, { alarm: plan.alarmAtOnce, victims, loud: loudTool(tool) });
      if (plan.alarmAtOnce) {
        s.notify('An alarm\'s gone off somewhere. Get the safe open and get out.');
        this.raiseAlert(i);
      } else {
        for (const id of victims) {
          const g = this.ped(id);
          if (g && this.sees(g)) this.raiseAlert(i);
        }
      }
    }
    j.progress = Math.min(1, j.progress + dt / j.seconds);
    if (j.progress < 1) return;
    // Open.
    const take = rollTake(t.kind, this.rng);
    s.addHotCash(take, `${t.name}: the safe's open`);
    if (t.kind === 'jewel' && s.receiveItem('jewellery', JEWEL_PIECES)) s.markHotGoods('jewellery');
    s.stats.robberies++;
    this.again.set(t.kind, s.time + HEIST_AGAIN);
    this.cased.delete(t.kind);
    this.casing.delete(t.kind);
    if (this.getaway === t.kind) {
      this.getaway = null;
      // The car round the corner is the next place to be (objective while the take is hot).
      if (this.getawayCar >= 0) this.fleeCar = this.getawayCar;
    }
    this.getawayCar = -1;
    this.job = null;
    // Done here: the pin lets go (it would only say "laying low" now).
    if (s.waypoint?.ref === `heist:${i}`) s.clearWaypoint();
  }

  private ped(id: number): PedState | null {
    for (const p of this.sim.peds) if (p.id === id) return p;
    return null;
  }
}
