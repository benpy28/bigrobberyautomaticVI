/**
 * Car theft orders and the chop shops in the running game (chopShop.ts has the pure rules). Owns the
 * order in hand, the car it put at a kerb for it (its own Rng stream and id range) and the hand-over
 * at the garage door.
 */
import { Rng } from '../core/rng';
import { dist } from '../core/math';
import type { InputFrame } from '../core/input';
import {
  carCondition, CarOrder, ChopShop, fillsOrder, HANDOVER_TIME, handOverCheck, makeOrder, ORDER_GAP, orderPay, orderText,
  parseOrder, pickChopShops, STRIP_COOLDOWN, stripPay,
} from '../systems/chopShop';
import { SPECS } from '../vehicle/specs';
import { speed } from '../vehicle/vehicle';
import type { Simulation } from './simulation';

/** The ordered car is parked at its kerb once you're within this (out of sight). */
const ORDER_NEAR = 260;
const ORDER_FAR = 600;
/** Pull up within this of the roller door. */
const DOOR_REACH = 7;

export interface ChopSave {
  order: unknown;
  nextOrder: number;
  strip: number[];
}

export class ChopRun {
  readonly shops: ChopShop[];
  order: CarOrder | null = null;
  /** The car put at the kerb for the order (-1: not in the world now). */
  orderCar = -1;
  /** You've seen it: a subtle marker. */
  seen = false;
  /** Seconds until the next order comes in. */
  nextOrder = 45;
  /** Seconds until each shop strips another car. */
  strip: number[];
  /** Hand-over progress 0..1 while you hold E at a door. */
  progress = 0;
  private rng: Rng;
  private tick = 0;

  constructor(private readonly sim: Simulation, avoid: ReadonlySet<number>) {
    this.shops = pickChopShops(sim.city, avoid);
    this.strip = this.shops.map(() => 0);
    this.rng = new Rng((sim.city.seed ^ 0xc4a2) >>> 0);
  }

  /** Time passing all at once (sleeping): the next order and each shop's stripping wait move on. */
  passTime(sec: number): void {
    this.nextOrder = Math.max(0, this.nextOrder - sec);
    for (let i = 0; i < this.strip.length; i++) this.strip[i] = Math.max(0, this.strip[i] - sec);
  }

  keepsVehicle(id: number): boolean {
    return id === this.orderCar;
  }

  /** The shop door you're stopped at in a car, or -1. */
  shopHere(): number {
    const s = this.sim;
    const v = s.playerVehicle;
    if (!v || s.mode.mode !== 'driving') return -1;
    for (let i = 0; i < this.shops.length; i++) if (dist(this.shops[i].x, this.shops[i].z, v.x, v.z) < DOOR_REACH) return i;
    return -1;
  }

  prompt(): string | null {
    const i = this.shopHere();
    if (i < 0) return null;
    const s = this.sim;
    const v = s.playerVehicle!;
    if (speed(v) > 1) return 'Stop at the roller door';
    if (this.progress > 0) return `Handing over the ${v.spec.label}… ${Math.round(this.progress * 100)}%`;
    const hot = s.hotVehicles.has(v.id);
    const r = handOverCheck(this.order, v.spec.kind, v.color, s.wanted.stars, this.strip[i]);
    const cond = carCondition(v);
    if (r === 'refused') return `"Not touching a ${v.spec.label}. Get it away from my door."`;
    if (r === 'wanted') return '"Not with the cops on you. Lose them first."';
    if (r === 'order') return `Hold [E]: deliver the ${orderText(this.order!)} (~$${orderPay(v.spec.kind, cond, hot).toLocaleString()}${hot ? ', hot: half' : ''})`;
    if (r === 'busy') return `The shop's full. Strip jobs again in ${Math.ceil(this.strip[i] / 60)} min`;
    return `Hold [E]: strip the ${v.spec.label} for parts (~$${stripPay(v.spec.kind, cond, hot)})`;
  }

  objective(): { label: string; x: number; z: number; marker: boolean; subtle: boolean } | null {
    const o = this.order;
    if (!o) return null;
    const s = this.sim;
    const v = s.playerVehicle;
    if (v && fillsOrder(o, v.spec.kind, v.color)) {
      // In one: off to the nearest door.
      let best = this.shops[0];
      for (const sh of this.shops) if (dist(sh.x, sh.z, s.px, s.pz) < dist(best.x, best.z, s.px, s.pz)) best = sh;
      if (!best) return null;
      return { label: `Order: take the ${orderText(o)} to ${best.name} (${Math.round(dist(best.x, best.z, s.px, s.pz))} m)`, x: best.x, z: best.z, marker: true, subtle: false };
    }
    const car = s.vehicleById(this.orderCar);
    if (this.seen && car) return { label: `Order: a ${orderText(o)} (${Math.round(dist(car.x, car.z, s.px, s.pz))} m)`, x: car.x, z: car.z, marker: true, subtle: true };
    return { label: `Order: a ${orderText(o)}, one's parked in ${o.district}`, x: o.x, z: o.z, marker: false, subtle: false };
  }

  /** Give up the order (the phone). */
  drop(): void {
    if (!this.order) return;
    this.sim.notify(`Order for a ${orderText(this.order)} dropped`);
    this.clearCar();
    this.order = null;
    this.nextOrder = ORDER_GAP;
  }

  step(input: InputFrame, dt: number): void {
    const s = this.sim;
    for (let i = 0; i < this.strip.length; i++) this.strip[i] = Math.max(0, this.strip[i] - dt);
    this.stepHandOver(input, dt);
    this.tick -= dt;
    if (this.tick > 0) return;
    this.tick = 0.3;
    if (!this.order) {
      this.nextOrder -= 0.3;
      if (this.nextOrder <= 0 && s.wanted.stars === 0 && !s.death) {
        this.order = makeOrder(this.rng, s.curbSpotList(), { x: s.px, z: s.pz }, (x, z) => s.city.districtAt(x, z).name);
        this.seen = false;
        if (this.order) s.notify(`Text from ${this.shops[0]?.name ?? 'the chop shop'}: "Need a ${orderText(this.order)}. One's parked in ${this.order.district}. Bring it in clean." Track it: Phone > Work > Contacts.`);
        else this.nextOrder = 30;
      }
      return;
    }
    const o = this.order;
    const car = s.vehicleById(this.orderCar);
    if (this.orderCar >= 0 && (!car || !car.alive)) {
      // Wrecked or gone: another of the same will do, if you find one.
      this.orderCar = -1;
    }
    if (this.orderCar < 0 && dist(o.x, o.z, s.px, s.pz) < ORDER_NEAR && !s.inView(o.x, o.z)) this.parkOrderCar();
    if (car && s.mode.vehicleId !== car.id && dist(car.x, car.z, s.px, s.pz) > ORDER_FAR && !s.inView(car.x, car.z)) this.clearCar();
    if (car && !this.seen && dist(car.x, car.z, s.px, s.pz) < 40 && s.inView(car.x, car.z, car.y + 1)) {
      this.seen = true;
      s.notify(`There's the ${orderText(o)}.`);
    }
  }

  private parkOrderCar(): void {
    const s = this.sim;
    const o = this.order!;
    // A parked car already at that kerb goes (out of sight) to make room.
    for (const v of s.vehicles) {
      if (dist(v.x, v.z, o.x, o.z) < 4 && s.parked.has(v.id) && v.driver === 'none' && v.id !== s.lastVehicleId) {
        s.removeVehicle(v.id);
        break;
      }
    }
    const v = s.spawnVehicleFrom(o.kind, o.x, o.z, o.heading, o.paint);
    v.driver = 'none';
    s.parked.add(v.id);
    this.orderCar = v.id;
  }

  private clearCar(): void {
    if (this.orderCar >= 0 && this.sim.mode.vehicleId !== this.orderCar) this.sim.removeVehicle(this.orderCar);
    this.orderCar = -1;
  }

  private stepHandOver(input: InputFrame, dt: number): void {
    const s = this.sim;
    const i = this.shopHere();
    const v = s.playerVehicle;
    const holding = input.rob && i >= 0 && !!v && speed(v) < 1;
    if (!holding) {
      this.progress = 0;
      return;
    }
    const r = handOverCheck(this.order, v!.spec.kind, v!.color, s.wanted.stars, this.strip[i]);
    if (r === 'refused' || r === 'wanted' || r === 'busy') {
      this.progress = 0;
      return;
    }
    this.progress = Math.min(1, this.progress + dt / HANDOVER_TIME);
    if (this.progress < 1) return;
    this.progress = 0;
    const hot = s.hotVehicles.has(v!.id);
    const cond = carCondition(v!);
    const shop = this.shops[i];
    if (r === 'order') {
      const pay = orderPay(v!.spec.kind, cond, hot);
      s.addCash(pay, `${shop.name}: the ${orderText(this.order!)}${hot ? ' (hot: half)' : cond < 0.6 ? ' (banged up)' : ''}`);
      if (v!.id === this.orderCar) this.orderCar = -1;
      this.order = null;
      this.nextOrder = ORDER_GAP;
    } else {
      s.addCash(stripPay(v!.spec.kind, cond, hot), `${shop.name}: stripped the ${SPECS[v!.spec.kind].label} for parts`);
      this.strip[i] = STRIP_COOLDOWN;
    }
    s.handOverVehicle(v!);
  }

  save(): ChopSave {
    return { order: this.order ? { ...this.order } : null, nextOrder: this.nextOrder, strip: [...this.strip] };
  }

  load(d: Partial<ChopSave> | undefined): void {
    if (!d) return;
    this.clearCar();
    this.order = parseOrder(d.order);
    if (typeof d.nextOrder === 'number' && Number.isFinite(d.nextOrder)) this.nextOrder = d.nextOrder;
    if (Array.isArray(d.strip)) this.strip = this.shops.map((_s, k) => (typeof d.strip![k] === 'number' ? Math.max(0, d.strip![k]) : 0));
    this.seen = false;
  }
}
