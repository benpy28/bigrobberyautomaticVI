/**
 * Throwables in the running game (pure rules and physics in systems/throwables.ts). Hangs off the
 * simulation as `sim.throws`.
 *
 *  - Ready one: its key (1-9), Q (fists -> guns -> throwables), or Ready in the inventory screen. A drawn
 *    gun puts it away. On foot, hold fire to aim (the arc preview in `arc`, frag: the pin is out and it
 *    cooks), let go to throw. At the wheel, fire drops it out of the window behind the car (a spike strip
 *    is laid across the lane behind you).
 *  - X (`InputFrame.detonate`) sets off every sticky bomb you placed. E on foot by your spike strip picks it up.
 *  - Crimes (CLAUDE.md "Throwables"): a frag, sticky, firebomb or flashbang going off is `explosives` (seen or
 *    heard, like gunfire); what it kills or wrecks goes through explode()/fire as your blast / your fire.
 *    Smoke is `obstruction` only if the police see you throw it near them; a burst police tyre is assaulting
 *    police (sim.spikeTyres), as a round in it would be.
 *  - Smoke: `blocks(a, b)` is checked by every sight test (police, witnesses, CCTV, soldiers, the helicopter).
 */
import type { InputFrame } from '../core/input';
import { dist } from '../core/math';
import { Rng } from '../core/rng';
import { integrate, scare } from '../ai/peds';
import { addToPack, countOf, itemSpec, takeFromPack } from '../systems/inventory';
import { SLOT_COUNT, selectWeapon } from '../player/player';
import { isBoat } from '../vehicle/boat';
import type { FireSource } from '../vehicle/fire';
import { newFireSource } from '../vehicle/fire';
import type { VehicleState } from '../vehicle/vehicle';
import {
  FIRE_IGNITE_TIME, FIRE_PATCH_R, FIRE_PATCH_TIME, FirePatch, FLASH_DAZE, FLASH_R, FRAG_POWER, FRAG_RADIUS, HAND_HEIGHT, Impact, isThrowable,
  newImpact, newProjectile, patchHeat, predictArc, Projectile, SCATTER_R, SCATTER_SPEED, SCATTER_TIME, SMOKE_LIFT, SMOKE_MAX, SMOKE_TIME,
  SmokeCloud, smokeBlocks, SPIKE_LEN, SPIKE_MAX, SPIKE_PICKUP, SPIKE_TIME, SpikeStrip, STICKY_MAX, STICKY_POWER, STICKY_RADIUS, STICKY_STAGGER,
  stepProjectile, THROW_COOLDOWN, THROWABLES, throwVelocity, ThrowKind, ThrowWorld, TraceHit, wheelsOnStrip,
} from '../systems/throwables';
import type { Simulation } from './simulation';

/** Arc preview: samples per second and how many. */
const ARC_DT = 1 / 30;
const ARC_POINTS = 96;
/** The preview is recomputed every this many steps (it's ~100 short traces). */
const ARC_EVERY = 3;

/** A flashbang going off (the renderer draws the flash). */
export interface Flash {
  x: number;
  y: number;
  z: number;
  t: number;
}

export class ThrowRun implements ThrowWorld {
  /** The throwable in your hand (on a key, readied), or null. */
  ready: ThrowKind | null = null;
  /** Fire is held with one ready: aiming (and a frag's pin is out). */
  holding = false;
  /** Seconds the pin has been out (a frag cooks). */
  cook = 0;
  readonly projectiles: Projectile[] = [];
  readonly smoke: SmokeCloud[] = [];
  readonly fires: FirePatch[] = [];
  readonly strips: SpikeStrip[] = [];
  readonly flashes: Flash[] = [];
  /** Arc preview while aiming on foot: x, y, z triples (`arcN` of them, the last is where it lands). */
  readonly arc = new Float32Array(ARC_POINTS * 3);
  arcN = 0;
  /** People dazed by a flashbang: ped id -> seconds left. */
  readonly dazed = new Map<number, number>();
  /** Officers (and others) getting away from a live grenade: ped id -> where it is and how long. */
  private readonly scatter = new Map<number, { x: number; z: number; t: number }>();
  /** Cars standing in a fire patch: vehicle id -> seconds in it. */
  private readonly burnT = new Map<number, number>();
  private cd = 0;
  private nextId = 1;
  private arcTick = 0;
  private scanT = 0;
  private eWas = false;
  private readonly imp: Impact = newImpact();
  private readonly hit: TraceHit = { t: 1, kind: 'none', id: -1 };
  private readonly scratch = newProjectile(0, 'frag');
  private readonly arcImp: Impact = newImpact();
  private readonly vel = { vx: 0, vy: 0, vz: 0 };
  /** The input the fists get while a throwable is in your hand (no punching): reused. */
  private readonly noFireInput = {} as InputFrame;
  /** Bound once (the helicopter's sight test asks it through PoliceIntel). */
  readonly smokeTest = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean => this.blocks(ax, ay, az, bx, by, bz);
  /** Own stream (nothing here draws on the main one). */
  private readonly rng: Rng;

  constructor(private readonly sim: Simulation) {
    this.rng = new Rng((sim.city.seed ^ 0x7e4b) >>> 0);
  }

  // ------------------------------------------------------------ the world, for the physics

  trace(ax: number, ay: number, az: number, dx: number, dy: number, dz: number, skipVehicle: number): TraceHit {
    const r = this.sim.traceRound(ax, ay, az, dx, dy, dz, 1, -1, skipVehicle);
    const h = this.hit;
    h.t = r.kind === 'none' ? 1 : r.t;
    h.kind = r.kind === 'vehicle' ? 'vehicle' : r.kind === 'ped' ? 'ped' : r.kind === 'none' ? 'none' : 'solid';
    h.id = r.id;
    return h;
  }

  floor(x: number, z: number): number {
    return this.sim.city.waterLevelAt(x, z) ?? this.sim.city.groundHeight(x, z);
  }

  water(x: number, z: number): boolean {
    return this.sim.city.waterLevelAt(x, z) != null;
  }

  // ------------------------------------------------------------ queries

  /** Is the sight line a-b hidden by smoke? (Free when there's none.) */
  blocks(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    return this.smoke.length > 0 && smokeBlocks(this.smoke, ax, ay, az, bx, by, bz);
  }

  isDazed(id: number): boolean {
    return this.dazed.size > 0 && (this.dazed.get(id) ?? 0) > 0;
  }

  /** Sticky bombs out there waiting for X. */
  placedStickies(): number {
    let n = 0;
    for (const p of this.projectiles) if (p.kind === 'sticky' && p.fuse === Infinity) n++;
    return n;
  }

  /** How many of the readied one you carry. */
  readyCount(): number {
    return this.ready ? countOf(this.sim.player.pack, this.ready) : 0;
  }

  /** Your spike strip within reach on foot (to pick up), or null. */
  stripNear(): SpikeStrip | null {
    const s = this.sim;
    if (s.mode.mode !== 'onFoot' || s.riding || s.metro || s.climbing) return null;
    let best: SpikeStrip | null = null;
    let bd = SPIKE_PICKUP;
    for (const st of this.strips) {
      const d = dist(st.x, st.z, s.px, s.pz);
      if (d < bd && Math.abs(st.y - s.player.y) < 1.5) {
        bd = d;
        best = st;
      }
    }
    return best;
  }

  /** One prompt line (keys in [brackets]) or null. */
  prompt(): string | null {
    if (this.stripNear() && !this.holding) return '[E] Pick up the spike strip';
    const n = this.placedStickies();
    if (n > 0 && !this.holding) return `[X] Detonate ${n === 1 ? 'the sticky bomb' : `${n} sticky bombs`}`;
    if (this.ready && this.holding && this.ready === 'frag') return `Frag: ${Math.max(0, THROWABLES.frag.fuse - this.cook).toFixed(1)} s · let go to throw`;
    return null;
  }

  /** The input the weapon code sees (no punching while a throwable is in your hand). */
  weaponInput(input: InputFrame): InputFrame {
    if (!this.ready) return input;
    const o = Object.assign(this.noFireInput, input);
    o.fire = false;
    o.firePressed = false;
    return o;
  }

  // ------------------------------------------------------------ choosing one

  /** Ready (or put away, if it's ready already) a throwable from the backpack. */
  select(id: string): void {
    const s = this.sim;
    if (!isThrowable(id) || countOf(s.player.pack, id) <= 0) return;
    if (this.ready === id) {
      this.putAway();
      return;
    }
    if (s.player.swimming) return;
    // Guns away: it's in your hand now.
    if (s.player.weapon !== 0) selectWeapon(s.player, 0);
    this.ready = id;
    this.holding = false;
    this.cook = 0;
  }

  putAway(): void {
    this.ready = null;
    this.holding = false;
    this.cook = 0;
    this.arcN = 0;
  }

  /** Keys (in order) that hold a throwable you carry. */
  private throwKeys(): number[] {
    const p = this.sim.player;
    const out: number[] = [];
    for (let k = 0; k < SLOT_COUNT; k++) {
      const id = p.keyItems[k];
      if (p.slots[k] < 0 && isThrowable(id) && countOf(p.pack, id) > 0) out.push(k);
    }
    return out;
  }

  /**
   * Q: fists, then each gun key, then each throwable key, then fists again. At the wheel: the throwables
   * only (and none).
   */
  cycle(driving: boolean): void {
    const p = this.sim.player;
    const keys = this.throwKeys();
    if (this.ready) {
      const at = keys.findIndex((k) => p.keyItems[k] === this.ready);
      const next = keys[at + 1];
      if (next !== undefined) this.select(p.keyItems[next]!);
      else this.putAway();
      return;
    }
    if (driving) {
      if (keys.length) this.select(p.keyItems[keys[0]]!);
      return;
    }
    const wasGun = p.weapon !== 0;
    const hasGun = p.slots.some((g) => g > 0);
    // From the last gun (or from fists with no gun at all) the cycle goes on to the throwables.
    if (keys.length && ((!wasGun && !hasGun) || (wasGun && p.slots.lastIndexOf(p.weapon) === lastGunKey(p.slots)))) {
      selectWeapon(p, 0);
      this.select(p.keyItems[keys[0]]!);
      return;
    }
    selectWeapon(p, -2);
  }

  // ------------------------------------------------------------ the step

  step(input: InputFrame, dt: number): void {
    const s = this.sim;
    const p = s.player;
    this.cd = Math.max(0, this.cd - dt);
    if (this.ready && (p.weapon !== 0 || countOf(p.pack, this.ready) <= 0)) this.putAway();
    // Holster (key 0, or holding WEAPON on touch): it goes back in the bag too.
    if (this.ready && input.digit === 9) this.putAway();
    const driving = s.mode.mode === 'driving' && !!s.playerVehicle;
    const onFoot = s.mode.mode === 'onFoot' && !s.riding && !s.metro && !s.climbing && !p.swimming && !(p.down > 0) && !s.handsUp;
    // At the wheel the number keys and Q reach the throwables (guns aren't drawn in a car).
    if (driving && !s.inTank()) {
      const d = input.digit;
      if (d >= 0 && d < SLOT_COUNT && p.slots[d] < 0 && isThrowable(p.keyItems[d])) this.select(p.keyItems[d]!);
      if (input.cycleWeapon) this.cycle(true);
    }
    if (s.death || !(onFoot || (driving && !s.inTank()))) {
      if (this.holding) this.holding = false;
      this.arcN = 0;
    } else if (this.ready) {
      if (!this.holding && (input.firePressed || input.fire) && this.cd === 0) {
        this.holding = true;
        this.cook = 0;
        this.arcTick = 0;
      }
      if (this.holding) {
        this.cook += dt;
        if (this.ready === 'frag' && this.cook >= THROWABLES.frag.fuse) {
          // Held too long: it goes off in your hand.
          this.release(input, driving, true);
        } else if (!input.fire) this.release(input, driving, false);
        else if (onFoot && this.arcTick-- <= 0) {
          this.arcTick = ARC_EVERY - 1;
          this.preview(input);
        }
      }
    }
    if (!this.holding) this.arcN = 0;

    // E by your spike strip picks it up.
    const e = !!input.rob;
    if (e && !this.eWas) {
      const st = this.stripNear();
      if (st) {
        if (addToPack(p, 'spikes')) {
          this.strips.splice(this.strips.indexOf(st), 1);
          s.notify('Spike strip picked up');
        } else s.notify('No room in your backpack for the spike strip');
      }
    }
    this.eWas = e;

    // X: every sticky bomb out there goes off (a quick ripple).
    if (input.detonate && !s.death) {
      let k = 0;
      for (const q of this.projectiles) if (q.kind === 'sticky' && q.fuse === Infinity) q.fuse = STICKY_STAGGER * k++;
      if (k === 0) s.notify('No sticky bombs placed');
    }

    this.stepProjectiles(dt);
    this.stepEffects(dt);
  }

  /** Where the throw starts and its velocity (on foot): the hand, towards the crosshair, with a loft. */
  private launch(input: InputFrame, out: { x: number; y: number; z: number }): number {
    const s = this.sim;
    const p = s.player;
    const yaw = input.aimYaw ?? input.cameraYaw;
    const pitch = input.aimPitch ?? input.cameraPitch;
    const k = this.ready!;
    throwVelocity(yaw, pitch, THROWABLES[k].speed, this.vel);
    const hx = p.x + Math.sin(yaw) * 0.35;
    const hz = p.z + Math.cos(yaw) * 0.35;
    const hy = p.y + HAND_HEIGHT;
    // Never from inside a wall you're facing.
    const r = s.traceRound(p.x, hy, p.z, hx - p.x, 0, hz - p.z, 1, -1, -1);
    out.x = r.kind === 'none' ? hx : p.x;
    out.z = r.kind === 'none' ? hz : p.z;
    out.y = hy;
    return yaw;
  }

  private readonly at = { x: 0, y: 0, z: 0 };

  private preview(input: InputFrame): void {
    const k = this.ready!;
    if (k === 'spikes') {
      const s = this.sim;
      const yaw = input.cameraYaw;
      const x = s.px + Math.sin(yaw) * 1.6;
      const z = s.pz + Math.cos(yaw) * 1.6;
      this.arc[0] = x;
      this.arc[1] = this.floor(x, z);
      this.arc[2] = z;
      this.arcN = 1;
      return;
    }
    this.launch(input, this.at);
    const maxT = k === 'frag' ? Math.max(0.2, THROWABLES.frag.fuse - this.cook) : 4;
    this.arcN = predictArc(k, this.at.x, this.at.y, this.at.z, this.vel.vx, this.vel.vy, this.vel.vz, this, this.scratch, this.arcImp, this.arc, ARC_DT, maxT);
  }

  /** Let go: throw it (on foot), drop it behind the car (driving), or it goes off in your hand. */
  private release(input: InputFrame, driving: boolean, inHand: boolean): void {
    const s = this.sim;
    const p = s.player;
    const k = this.ready!;
    this.holding = false;
    this.arcN = 0;
    if (!takeFromPack(p, k, 1)) return;
    this.cd = THROW_COOLDOWN;
    const v = s.playerVehicle;
    if (k === 'spikes') {
      if (driving && v) {
        const fx = Math.sin(v.heading);
        const fz = Math.cos(v.heading);
        const back = v.spec.length / 2 + 1.4;
        this.layStrip(v.x - fx * back, v.z - fz * back, v.heading + Math.PI / 2);
      } else {
        const yaw = input.cameraYaw;
        p.heading = yaw;
        this.layStrip(s.px + Math.sin(yaw) * 1.6, s.pz + Math.cos(yaw) * 1.6, yaw + Math.PI / 2);
      }
      if (countOf(p.pack, k) <= 0) this.putAway();
      return;
    }
    const q = newProjectile(this.nextId++, k);
    if (driving && v) {
      // Out of the window, tossed back: it keeps some of the car's speed and tumbles behind it.
      const fx = Math.sin(v.heading);
      const fz = Math.cos(v.heading);
      const back = v.spec.length / 2 + 0.5;
      q.x = v.x - fx * back;
      q.z = v.z - fz * back;
      q.y = v.y + 1;
      q.vx = v.vx * 0.5 - fx * 3;
      q.vz = v.vz * 0.5 - fz * 3;
      q.vy = 1.5;
      q.skipVehicle = v.id;
      q.skipT = 0.5;
    } else {
      const yaw = this.launch(input, this.at);
      p.heading = yaw;
      q.x = this.at.x;
      q.y = this.at.y;
      q.z = this.at.z;
      if (!inHand) {
        q.vx = this.vel.vx;
        q.vy = this.vel.vy;
        q.vz = this.vel.vz;
      }
    }
    if (k === 'frag') q.fuse = Math.max(0, THROWABLES.frag.fuse - this.cook);
    this.cook = 0;
    if (k === 'sticky' && this.placedStickies() >= STICKY_MAX) {
      // The oldest one goes off first (you only have so many detonator channels).
      const old = this.projectiles.find((o) => o.kind === 'sticky' && o.fuse === Infinity);
      if (old) old.fuse = 0;
    }
    this.projectiles.push(q);
    if (countOf(p.pack, k) <= 0) this.putAway();
  }

  private layStrip(x: number, z: number, heading: number): void {
    const s = this.sim;
    if (this.water(x, z)) {
      s.notify('The spike strip sinks');
      return;
    }
    if (this.strips.length >= SPIKE_MAX) this.strips.shift();
    this.strips.push({ id: this.nextId++, x, y: this.floor(x, z), z, ax: Math.sin(heading), az: Math.cos(heading), life: SPIKE_TIME });
  }

  private stepProjectiles(dt: number): void {
    const s = this.sim;
    const list = this.projectiles;
    for (let i = 0; i < list.length; i++) {
      const q = list[i];
      if (q.stuckTo === 'vehicle' || q.stuckTo === 'ped') this.follow(q);
      const hit = stepProjectile(q, this, dt, this.imp);
      if (hit && this.imp.kind !== 'none') this.impact(q, this.imp);
      else if (q.kind === 'sticky' && q.rest && q.stuckTo === 'none') q.stuckTo = 'world';
      else if (q.kind === 'firebomb' && q.rest && q.age >= 0) {
        // Rolled to a stop without breaking (dropped softly): it breaks where it lies.
        const im = this.imp;
        im.kind = 'ground';
        im.id = -1;
        im.x = q.x;
        im.y = q.y;
        im.z = q.z;
        this.impact(q, im);
      }
      if (q.fuse !== Infinity) q.fuse -= dt;
      if (q.kind !== 'firebomb' && q.fuse <= 0) {
        this.goOff(q);
        list.splice(i--, 1);
        continue;
      }
      // Shattered, or lost (a firebomb in the water, anything far out of the city for long).
      if (q.kind === 'firebomb' && (q.age < 0 || q.sunk)) {
        list.splice(i--, 1);
        continue;
      }
      if (q.age > 600 || (q.sunk && q.kind !== 'frag' && q.kind !== 'sticky')) {
        list.splice(i--, 1);
        continue;
      }
      // Things that slid off the map edge.
      if (dist(q.x, q.z, s.px, s.pz) > 3000) list.splice(i--, 1);
    }
  }

  /** A sticky bomb rides along with what it's stuck to (dropped where it was if that's gone). */
  private follow(q: Projectile): void {
    const s = this.sim;
    if (q.stuckTo === 'vehicle') {
      const v = s.vehicleById(q.stuckId);
      if (!v) {
        q.stuckTo = 'none';
        q.vx = q.vy = q.vz = 0;
        return;
      }
      const fx = Math.sin(v.heading);
      const fz = Math.cos(v.heading);
      q.x = v.x - fz * q.lx + fx * q.lz;
      q.z = v.z + fx * q.lx + fz * q.lz;
      q.y = v.y + q.ly;
      return;
    }
    const ped = s.peds.find((o) => o.id === q.stuckId);
    if (!ped) {
      q.stuckTo = 'none';
      return;
    }
    q.x = ped.x;
    q.z = ped.z;
    q.y = ped.y + (ped.alive && !ped.down ? 1.1 : 0.25);
  }

  /** It met something: a sticky bomb sticks, a firebomb shatters. */
  private impact(q: Projectile, im: Impact): void {
    const s = this.sim;
    if (q.kind === 'sticky' && q.stuckTo === 'none') {
      q.vx = q.vy = q.vz = 0;
      q.rest = true;
      q.x = im.x;
      q.y = im.y;
      q.z = im.z;
      if (im.kind === 'vehicle') {
        const v = s.vehicleById(im.id);
        if (v) {
          // Its spot on the car, in the car's frame (right, up, forward).
          const fx = Math.sin(v.heading);
          const fz = Math.cos(v.heading);
          const rx = q.x - v.x;
          const rz = q.z - v.z;
          q.lx = -rx * fz + rz * fx;
          q.lz = rx * fx + rz * fz;
          q.ly = q.y - v.y;
          q.stuckTo = 'vehicle';
          q.stuckId = v.id;
          return;
        }
      }
      if (im.kind === 'ped') {
        q.stuckTo = 'ped';
        q.stuckId = im.id;
        return;
      }
      q.stuckTo = 'world';
      return;
    }
    if (q.kind === 'firebomb' && q.age >= 0) {
      q.age = -1; // (removed this step)
      if (im.kind === 'water' || q.sunk) {
        s.notify('The firebomb fizzles out in the water');
        return;
      }
      const fy = this.floor(im.x, im.z);
      // Hit high up (a wall, a car's roof): the burning petrol runs down to the ground below.
      this.addPatch(im.x, Math.abs(im.y - fy) < 3 ? Math.min(im.y, fy + 0.05) : fy, im.z);
      if (im.kind === 'vehicle') {
        const v = s.vehicleById(im.id);
        if (v) s.igniteVehicle(v);
      }
      s.crime('explosives', im.x, im.z, { loud: true });
    }
  }

  private addPatch(x: number, y: number, z: number): void {
    if (this.fires.length >= 8) this.fires.shift();
    this.fires.push({ x, y, z, t: 0 });
  }

  /** The fuse ran out (or X was pressed). */
  private goOff(q: Projectile): void {
    const s = this.sim;
    switch (q.kind) {
      case 'frag':
      case 'sticky': {
        const big = q.kind === 'sticky';
        let x = q.x;
        let y = q.y + 0.2;
        let z = q.z;
        if (q.stuckTo === 'vehicle') {
          // Stuck to a car the charge is against its body: the whole car takes the full blast.
          const v = s.vehicleById(q.stuckId);
          if (v) {
            x = v.x;
            y = v.y + 1;
            z = v.z;
          }
        }
        s.explode(x, y, z, big ? STICKY_RADIUS : FRAG_RADIUS, (big ? STICKY_POWER : FRAG_POWER) * (q.sunk ? 0.4 : 1), true);
        s.crime('explosives', q.x, q.z, { loud: true });
        break;
      }
      case 'smoke':
        if (q.sunk) return;
        if (this.smoke.length >= SMOKE_MAX) this.smoke.shift();
        this.smoke.push({ x: q.x, y: this.floor(q.x, q.z) + SMOKE_LIFT, z: q.z, t: 0 });
        // Laid in front of officers who saw you do it: obstructing them.
        if (this.policeNear(q.x, q.z, 45) && s.policeSeesNow()) s.crime('obstruction', q.x, q.z);
        break;
      case 'flashbang':
        if (q.sunk) return;
        this.flash(q.x, q.y + 0.3, q.z);
        s.crime('explosives', q.x, q.z, { loud: true });
        break;
      default:
        break;
    }
  }

  private policeNear(x: number, z: number, r: number): boolean {
    const s = this.sim;
    for (const id of s.police.keys()) {
      const v = s.vehicleById(id);
      if (v && dist(v.x, v.z, x, z) < r) return true;
    }
    for (const p of s.peds) if (p.role === 'cop' && p.alive && dist(p.x, p.z, x, z) < r) return true;
    return false;
  }

  /** A flashbang: everyone within FLASH_R who can see it is dazed. */
  private flash(x: number, y: number, z: number): void {
    const s = this.sim;
    if (this.flashes.length >= 4) this.flashes.shift();
    this.flashes.push({ x, y, z, t: 0 });
    for (const p of s.peds) {
      if (!p.alive || p.swimming) continue;
      const d = Math.hypot(p.x - x, p.y + 1.6 - y, p.z - z);
      if (d > FLASH_R || !s.clearShot(x, y, z, p.x, p.y + 1.6, p.z)) continue;
      this.dazed.set(p.id, FLASH_DAZE * (1 - 0.4 * (d / FLASH_R)));
      p.vx = p.vz = 0;
      if (p.role === 'civ') scare(p, x, z, 1);
    }
  }

  // ------------------------------------------------------------ what's left behind

  private stepEffects(dt: number): void {
    const s = this.sim;
    for (let i = 0; i < this.smoke.length; i++) {
      this.smoke[i].t += dt;
      if (this.smoke[i].t >= SMOKE_TIME) this.smoke.splice(i--, 1);
    }
    for (let i = 0; i < this.flashes.length; i++) {
      this.flashes[i].t += dt;
      if (this.flashes[i].t > 1) this.flashes.splice(i--, 1);
    }
    if (this.dazed.size) {
      for (const [id, t] of this.dazed) {
        if (t - dt <= 0) this.dazed.delete(id);
        else this.dazed.set(id, t - dt);
      }
    }
    // Fire patches: cars standing in the flames catch fire.
    for (let i = 0; i < this.fires.length; i++) {
      const f = this.fires[i];
      f.t += dt;
      if (f.t >= FIRE_PATCH_TIME) {
        this.fires.splice(i--, 1);
        continue;
      }
      for (const v of s.vehicles) {
        if (!v.alive || v.burning > 0 || isBoat(v) || v.spec.kind === 'tank') continue;
        const reach = FIRE_PATCH_R + v.spec.width / 2;
        if (Math.abs(v.x - f.x) > reach + v.spec.length / 2 || Math.abs(v.z - f.z) > reach + v.spec.length / 2) continue;
        if (dist(v.x, v.z, f.x, f.z) > reach || Math.abs(v.y - f.y) > 2) continue;
        const t = (this.burnT.get(v.id) ?? 0) + dt;
        this.burnT.set(v.id, t);
        if (t >= FIRE_IGNITE_TIME) {
          this.burnT.delete(v.id);
          s.igniteVehicle(v);
        }
      }
    }
    if (this.fires.length === 0 && this.burnT.size) this.burnT.clear();
    // Spike strips: tyres that roll over one burst.
    for (let i = 0; i < this.strips.length; i++) {
      const st = this.strips[i];
      st.life -= dt;
      if (st.life <= 0) {
        this.strips.splice(i--, 1);
        continue;
      }
      for (const v of s.vehicles) {
        if (!v.alive || isBoat(v) || v.spec.kind === 'tank' || v.spec.kind === 'cablecar') continue;
        const reach = SPIKE_LEN / 2 + v.spec.length / 2 + 1;
        if (Math.abs(v.x - st.x) > reach || Math.abs(v.z - st.z) > reach) continue;
        if (Math.abs(v.vx) + Math.abs(v.vz) < 0.5) continue;
        const bits = wheelsOnStrip(st, v.x, v.y, v.z, v.heading, v.spec.wheelBase, v.spec.width) & ~v.flats;
        if (bits) s.spikeTyres(v, bits);
      }
    }
    // Officers and bystanders who see a live grenade near them get away from it.
    this.scanT -= dt;
    if (this.scanT <= 0) {
      this.scanT = 0.2;
      this.scanLive();
    }
    if (this.scatter.size) {
      for (const [id, sc] of this.scatter) {
        sc.t -= dt;
        if (sc.t <= 0) this.scatter.delete(id);
      }
    }
  }

  private scanLive(): void {
    const s = this.sim;
    for (const q of this.projectiles) {
      const live = (q.kind === 'frag' || q.kind === 'flashbang') ? q.age > 0.15 : q.kind === 'sticky' ? q.stuckTo !== 'none' && q.stuckTo !== 'ped' : false;
      if (!live) continue;
      const r = q.kind === 'sticky' ? SCATTER_R * 0.5 : SCATTER_R;
      for (const p of s.peds) {
        if (!p.alive || p.down || p.swimming || p.fixed || this.scatter.has(p.id)) continue;
        if (Math.abs(p.x - q.x) > r || Math.abs(p.z - q.z) > r) continue;
        if (Math.hypot(p.x - q.x, p.z - q.z) > r || !s.clearShot(p.x, p.y + 1.6, p.z, q.x, q.y + 0.1, q.z)) continue;
        if (p.role === 'cop') this.scatter.set(p.id, { x: q.x, z: q.z, t: SCATTER_TIME + this.rng.range(0, 0.4) });
        else if (p.role === 'civ' && p.mode !== 'flee' && p.mode !== 'cower') scare(p, q.x, q.z, this.rng.next());
      }
    }
  }

  /**
   * A person the throwables are holding this step (stepAi skips their own AI): dazed by a flashbang
   * (they stand there, no shooting, no chasing), or an officer diving away from a live grenade.
   */
  holdPed(p: { id: number; x: number; z: number; y: number; vx: number; vz: number; alive: boolean }, dt: number): boolean {
    if (!p.alive || (this.dazed.size === 0 && this.scatter.size === 0)) return false;
    if (this.isDazed(p.id)) {
      integrate(p as Parameters<typeof integrate>[0], 0, 0, dt, this.sim.city);
      return true;
    }
    const sc = this.scatter.get(p.id);
    if (!sc) return false;
    const d = Math.hypot(p.x - sc.x, p.z - sc.z) || 1;
    integrate(p as Parameters<typeof integrate>[0], ((p.x - sc.x) / d) * SCATTER_SPEED, ((p.z - sc.z) / d) * SCATTER_SPEED, dt, this.sim.city);
    return true;
  }

  /** Burning patches as fire sources (vehicle/fire.ts), after the vehicles' own in `fires`. Returns the new count. */
  addFires(fires: FireSource[], n: number): number {
    for (let i = 0; i < this.fires.length; i++) {
      const f = this.fires[i];
      const heat = patchHeat(f.t);
      if (heat <= 0) continue;
      if (n === fires.length) fires.push(newFireSource());
      const o = fires[n++];
      o.id = -1000 - i;
      o.x = f.x;
      o.z = f.z;
      o.y0 = f.y - 0.3;
      o.y1 = f.y + 1.8;
      o.fx = 0;
      o.fz = 1;
      o.hl = FIRE_PATCH_R * 0.8;
      o.hw = FIRE_PATCH_R * 0.8;
      o.heat = heat;
      o.byPlayer = true;
    }
    return n;
  }

  /** Arrested: every throwable you carry is taken (they're weapons); placed ones are cleared away. */
  confiscate(): number {
    const p = this.sim.player;
    let n = 0;
    for (const k of Object.keys(THROWABLES)) n += takeFromPack(p, k, countOf(p.pack, k));
    this.putAway();
    this.projectiles.length = 0;
    this.strips.length = 0;
    return n;
  }

  /** The label of the readied one for the HUD (with how many you have), or null. */
  hudLabel(): string | null {
    if (!this.ready) return null;
    return `${itemSpec(this.ready)?.label ?? this.ready} x${this.readyCount()}`;
  }

  /** Nothing out there and nothing in hand (the renderer can skip its work). */
  idle(): boolean {
    return !this.arcN && !this.projectiles.length && !this.smoke.length && !this.fires.length && !this.strips.length && !this.flashes.length;
  }

  /** Tidy a vehicle that's gone (removed): stickies on it drop where it was. */
  vehicleGone(v: VehicleState): void {
    for (const q of this.projectiles) if (q.stuckTo === 'vehicle' && q.stuckId === v.id) q.stuckTo = 'none';
  }
}

function lastGunKey(slots: readonly number[]): number {
  for (let k = slots.length - 1; k >= 0; k--) if (slots[k] > 0) return k;
  return -1;
}
