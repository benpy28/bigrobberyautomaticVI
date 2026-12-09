/**
 * Car theft orders and the chop shop (pure: no Three.js, no DOM).
 *
 * A contact at a chop shop (a back-street garage in the docks) texts an order: a kind of car in a
 * colour, parked somewhere in the city. Steal one that matches and drive it to the garage's roller
 * door: pay by how good a car it is and how well you treated it. A car the police have a plate for
 * pays half, and nobody opens the door while you're wanted. Any other car can be stripped for parts
 * for a little cash, with a cooldown (the shop can only move so many).
 */
import { Rng } from '../core/rng';
import type { City } from '../world/city';
import { SPECS, type VehicleKind } from '../vehicle/specs';
import { PARTS } from '../vehicle/parts';

export interface ChopShop {
  building: number;
  name: string;
  /** Where you stop the car (the street outside the roller door) and the door's facing. */
  x: number;
  z: number;
  facing: number;
}

export interface CarOrder {
  kind: VehicleKind;
  /** Colour name (colourName of the car's paint). */
  colour: string;
  /** Where one is parked (a kerb spot): the district for the text, the spot for the car. */
  x: number;
  z: number;
  heading: number;
  paint: number;
  district: string;
}

/** Cars the buyers want (worth something, not too common). */
export const ORDER_KINDS: VehicleKind[] = ['luxury', 'sports', 'supercar', 'gt', 'muscle', 'classic', 'convertible', 'roadster', 'suv', 'lowrider', 'hotrod', 'electric', 'offroad'];
/** Nobody takes these. */
export const UNTOUCHABLE: ReadonlySet<VehicleKind> = new Set<VehicleKind>([
  'cruiser', 'interceptor', 'swat', 'guard', 'tank', 'cablecar', 'bus', 'armored', 'speedboat', 'fishingboat', 'policeboat', 'jetski', 'ambulance',
]);
/** Seconds between strip jobs at a shop. */
export const STRIP_COOLDOWN = 300;
/** Seconds after a delivered (or dropped) order before the next one comes in. */
export const ORDER_GAP = 90;
/** Holding E this long at the door hands the car over. */
export const HANDOVER_TIME = 1.5;
/** A car the police have a plate for is worth this much less. */
export const HOT_FACTOR = 0.5;

const NAMES = ['Mack\'s Body & Fender', 'Dockside Auto Salvage', 'Pier 9 Motors'];

/** One or two back-street garages in the docks (warehouses nobody else uses). Own Rng stream. */
export function pickChopShops(city: City, avoid: ReadonlySet<number>): ChopShop[] {
  const rng = new Rng((city.seed ^ 0xc409) >>> 0);
  const used = new Set(city.locations.map((l) => l.building));
  const cands: number[] = [];
  city.buildings.forEach((b, i) => {
    if (b.district !== 'harbor' || b.interior !== 'warehouse' || used.has(b) || avoid.has(i) || b.landmark !== undefined) return;
    const d = b.door;
    // The street out front must be a road (you drive up to the door).
    if (!city.isOnRoad(d.x + Math.sin(d.facing) * 7, d.z + Math.cos(d.facing) * 7)) return;
    cands.push(i);
  });
  const out: ChopShop[] = [];
  for (let k = 0; k < 2 && cands.length; k++) {
    let pick = -1;
    for (let tries = 0; tries < 20; tries++) {
      const i = cands[rng.int(0, cands.length - 1)];
      const b = city.buildings[i];
      // The second one well away from the first.
      if (out.some((o) => Math.hypot(city.buildings[o.building].door.x - b.door.x, city.buildings[o.building].door.z - b.door.z) < 300)) continue;
      pick = i;
      break;
    }
    if (pick < 0) break;
    const d = city.buildings[pick].door;
    out.push({ building: pick, name: NAMES[k % NAMES.length], x: d.x + Math.sin(d.facing) * 6, z: d.z + Math.cos(d.facing) * 6, facing: d.facing });
  }
  return out;
}

/** A plain name for a paint colour ("black", "silver", "red"...). */
export function colourName(hex: number): string {
  const r = ((hex >> 16) & 255) / 255;
  const g = ((hex >> 8) & 255) / 255;
  const b = (hex & 255) / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  const s = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
  if (s < 0.18 || mx - mn < 0.08) return l > 0.82 ? 'white' : l > 0.55 ? 'silver' : l > 0.2 ? 'grey' : 'black';
  let h = 0;
  if (mx === r) h = ((g - b) / (mx - mn)) % 6;
  else if (mx === g) h = (b - r) / (mx - mn) + 2;
  else h = (r - g) / (mx - mn) + 4;
  h = (h * 60 + 360) % 360;
  if (l < 0.18) return 'black';
  if (h < 15 || h >= 340) return l < 0.35 ? 'maroon' : 'red';
  if (h < 40) return l < 0.4 ? 'brown' : 'orange';
  if (h < 65) return l < 0.45 ? 'olive' : 'yellow';
  if (h < 160) return 'green';
  if (h < 195) return 'teal';
  if (h < 255) return 'blue';
  if (h < 290) return 'purple';
  return 'pink';
}

/** 0..1: how good a state the car is in (bodywork health, panels, tyres, glass). */
export function carCondition(v: { health: number; spec: { maxHealth: number }; parts: number[]; tyres?: number[]; glass?: number }): number {
  const body = Math.max(0, Math.min(1, v.health / v.spec.maxHealth));
  let partDamage = 0;
  for (let i = 0; i < PARTS.length; i++) partDamage += v.parts[i] ?? 0;
  const parts = 1 - partDamage / PARTS.length;
  return Math.max(0, Math.min(1, body * 0.7 + parts * 0.3));
}

/** What the buyer pays for an ordered car before its condition (by the car's worth). */
export function orderBase(kind: VehicleKind): number {
  return Math.round(Math.max(700, Math.min(7000, SPECS[kind].price * 0.2)) / 50) * 50;
}

/** Pay for an ordered car: by its worth and condition (a wreck still pays a little), half if it's hot. */
export function orderPay(kind: VehicleKind, condition: number, hot: boolean): number {
  const c = Math.max(0, Math.min(1, condition));
  const pay = orderBase(kind) * (0.2 + 0.8 * c * c) * (hot ? HOT_FACTOR : 1);
  return Math.round(pay / 10) * 10;
}

/** Stripping any car for parts: small, by its worth and condition. */
export function stripPay(kind: VehicleKind, condition: number, hot: boolean): number {
  const base = Math.max(120, Math.min(900, SPECS[kind].price * 0.04 + 120));
  return Math.round((base * (0.3 + 0.7 * Math.max(0, Math.min(1, condition))) * (hot ? HOT_FACTOR : 1)) / 10) * 10;
}

/** Does this car fill the order? */
export function fillsOrder(o: CarOrder | null, kind: VehicleKind, paint: number): boolean {
  return !!o && o.kind === kind && colourName(paint) === o.colour;
}

export type HandOver = 'order' | 'strip' | 'wanted' | 'refused' | 'busy';

/** What happens when you hand a car over at the door. */
export function handOverCheck(o: CarOrder | null, kind: VehicleKind, paint: number, stars: number, stripReadyIn: number): HandOver {
  if (UNTOUCHABLE.has(kind)) return 'refused';
  if (stars > 0) return 'wanted';
  if (fillsOrder(o, kind, paint)) return 'order';
  return stripReadyIn > 0 ? 'busy' : 'strip';
}

/** A new order: a car worth stealing, in a colour it comes in, parked at a kerb spot some way off. */
export function makeOrder(rng: Rng, spots: readonly { x: number; z: number; heading: number; district: string }[], near: { x: number; z: number }, districtName: (x: number, z: number) => string): CarOrder | null {
  const kind = rng.pick(ORDER_KINDS);
  const paint = rng.pick(SPECS[kind].colors);
  for (let i = 0; i < 60 && spots.length; i++) {
    const s = spots[rng.int(0, spots.length - 1)];
    const d = Math.hypot(s.x - near.x, s.z - near.z);
    if (d < 250 || d > 900) continue;
    return { kind, colour: colourName(paint), x: s.x, z: s.z, heading: s.heading, paint, district: districtName(s.x, s.z) };
  }
  return null;
}

export function orderText(o: CarOrder): string {
  return `${o.colour} ${SPECS[o.kind].label}`;
}

export function parseOrder(raw: unknown): CarOrder | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Partial<CarOrder>;
  if (typeof o.kind !== 'string' || !(o.kind in SPECS) || typeof o.colour !== 'string') return null;
  const n = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (!n(o.x) || !n(o.z) || !n(o.paint)) return null;
  return { kind: o.kind as VehicleKind, colour: o.colour, x: o.x!, z: o.z!, heading: n(o.heading) ? o.heading! : 0, paint: o.paint!, district: String(o.district ?? '') };
}
