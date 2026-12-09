/**
 * Hit contracts (pure: no Three.js, no DOM). Three handlers work out of the back of three ordinary
 * places in different districts (a bar, a laundromat, a pool hall). Talk (T) to one for a contract;
 * one at a time. The contract is done when the target is dead (whoever did it), and paid only back at
 * the SAME place with no stars.
 *
 *  tier 1  a nobody with a pistol he pulls when he spots you or is threatened; twice a person's health
 *  tier 2  a target with three bodyguards (a pistol, two rifles) who cover him and shoot back
 *  tier 3  a politician driven about in a car with a police escort and two bodyguards aboard
 *
 * A target keeps a schedule (an area and hours) and a look; no marker until you've laid eyes on them.
 * Contract targets keep the plain x4 head-shot maths (they're not "ordinary people": wounds.ts).
 */
import { Rng } from '../core/rng';
import type { City, DistrictId } from '../world/city';

export type Tier = 1 | 2 | 3;

export interface Den {
  /** Index into city.buildings. */
  building: number;
  name: string;
  kind: 'bar' | 'laundromat' | 'poolhall';
  /** What it does: the tier of work this handler deals in. */
  tier: Tier;
  handler: string;
  /** Where the handler stands (inside, at the back) and faces. */
  x: number;
  z: number;
  facing: number;
  district: DistrictId;
}

export interface Contract {
  id: number;
  den: number;
  tier: Tier;
  name: string;
  /** The clothing hint ("a red tracksuit"). */
  look: string;
  shirt: number;
  pants: number;
  /** Where they're usually found, and when (hours of the day, from..to, may wrap midnight). */
  areaX: number;
  areaZ: number;
  areaName: string;
  from: number;
  to: number;
  pay: number;
  /** The target is dead. */
  done: boolean;
  /** You've laid eyes on them (a subtle marker from then on). */
  seen: boolean;
  /** Run down by a car: looks like an accident (ACCIDENT_BONUS). */
  accident?: boolean;
}

/** A contract that looks like a traffic accident pays this much more. */
export const ACCIDENT_BONUS = 1.5;

/** Contracts you need to have finished before a handler deals in that tier. */
export const TIER_UNLOCK: Record<Tier, number> = { 1: 0, 2: 1, 3: 2 };
/** Pay range per tier. */
export const TIER_PAY: Record<Tier, [number, number]> = { 1: [2500, 4000], 2: [7000, 10000], 3: [18000, 25000] };
/** A tier-1 target has twice an ordinary person's health. */
export const TARGET_HEALTH: Record<Tier, number> = { 1: 120, 2: 110, 3: 100 };
/** How many bodyguards come with the target. */
export const GUARDS: Record<Tier, number> = { 1: 0, 2: 3, 3: 2 };
/** The target is put in the world within this of you (out of your sight), and taken out past CONTRACT_FAR. */
export const CONTRACT_NEAR = 170;
export const CONTRACT_FAR = 320;

const DEN_PLANS: { kind: Den['kind']; tier: Tier; names: string[]; handler: string; districts: DistrictId[]; interiors: string[] }[] = [
  { kind: 'bar', tier: 1, names: ['The Rusty Anchor', 'The Lantern Tap', 'Slack Tide'], handler: 'Vic', districts: ['harbor', 'lantern', 'strip'], interiors: ['diner', 'club'] },
  { kind: 'laundromat', tier: 2, names: ['Suds & Spin', 'Bright Wash', 'Coin-Op Clean'], handler: 'Mrs. Albescu', districts: ['canals', 'westgate', 'coral'], interiors: ['boutique', 'diner'] },
  { kind: 'poolhall', tier: 3, names: ['Corner Pocket', 'The Green Baize', 'Eight Ball'], handler: 'Lonnie', districts: ['heights', 'strip', 'downtown', 'coral'], interiors: ['club', 'diner', 'boutique'] },
];

/**
 * Three ordinary buildings (not a shop or anything placed by locations.ts), each in a different
 * district. Their own Rng stream; nothing in the city changes.
 */
export function pickDens(city: City): Den[] {
  const rng = new Rng((city.seed ^ 0xd3e5) >>> 0);
  const used = new Set(city.locations.map((l) => l.building));
  const out: Den[] = [];
  const takenDistricts = new Set<DistrictId>();
  for (const plan of DEN_PLANS) {
    let pick = -1;
    for (const d of plan.districts) {
      if (takenDistricts.has(d)) continue;
      const cands: number[] = [];
      city.buildings.forEach((b, i) => {
        if (b.district !== d || used.has(b) || b.landmark !== undefined || !plan.interiors.includes(b.interior)) return;
        const w = b.box.maxX - b.box.minX;
        const dd = b.box.maxZ - b.box.minZ;
        if (Math.min(w, dd) < 9) return;
        if (out.some((o) => o.building === i)) return;
        cands.push(i);
      });
      if (cands.length) {
        pick = cands[rng.int(0, cands.length - 1)];
        takenDistricts.add(d);
        break;
      }
    }
    if (pick < 0) continue;
    const b = city.buildings[pick];
    const spot = handlerSpot(b);
    out.push({
      building: pick, name: rng.pick(plan.names), kind: plan.kind, tier: plan.tier, handler: plan.handler,
      x: spot.x, z: spot.z, facing: spot.facing, district: b.district,
    });
  }
  return out;
}

/** Where someone who runs things from the back stands: behind a counter, else in a back corner by the bar. */
export function handlerSpot(b: City['buildings'][number]): { x: number; z: number; facing: number } {
  const f = b.frame;
  const facing = Math.atan2(-f.ix, -f.iz);
  if (b.clerk) return { x: b.clerk.x, z: b.clerk.z, facing: b.clerk.facing };
  const u = b.interior === 'club' ? -f.width / 2 + 1.4 : f.width / 2 - 1.3;
  const d = b.interior === 'club' ? f.depth * 0.5 : Math.max(2.5, f.depth - 2.6);
  return { x: f.ox + f.ux * u + f.ix * d, z: f.oz + f.uz * u + f.iz * d, facing };
}

const FIRST = ['Dana', 'Marco', 'Priya', 'Jules', 'Wen', 'Tasha', 'Diego', 'Noor', 'Kai', 'Rosa', 'Omar', 'Lena', 'Ilya', 'Bram', 'Odile', 'Teo'];
const LAST = ['Okafor', 'Lindqvist', 'Mendez', 'Huang', 'Kowalski', 'Reyes', 'Nakamura', 'Duarte', 'Haddad', 'Moreau', 'Varga', 'Achterberg'];
const LOOKS: [string, number][] = [
  ['a gold jacket', 0xd4a017], ['a red tracksuit', 0xc1121f], ['a white suit', 0xf4f4f4], ['a green hoodie', 0x2a9d8f],
  ['a purple coat', 0x7b2cbf], ['an orange windbreaker', 0xf77f00], ['a sky-blue shirt', 0x8ecae6],
];
const TITLES = ['Councillor', 'Deputy Mayor', 'Commissioner', 'Senator'];
/** Hours they're about: [from, to] (wraps past midnight). */
const WINDOWS: [number, number][] = [[8, 20], [11, 23], [14, 2], [18, 6], [6, 18]];

/** A new contract from this den. `near` is where you are (the target's area is some way off). */
export function makeContract(id: number, den: Den, denIndex: number, city: City, rng: Rng, near: { x: number; z: number }): Contract {
  const tier = den.tier;
  const [look, shirt] = rng.pick(LOOKS);
  const first = rng.pick(FIRST);
  const last = rng.pick(LAST);
  const name = tier === 3 ? `${rng.pick(TITLES)} ${last}` : `${first} ${last}`;
  const [from, to] = rng.pick(WINDOWS);
  // An area: a pedestrian junction (tiers 1-2) or a traffic junction (tier 3) 250-650 m from here.
  const graph = tier === 3 ? city.traffic : city.peds;
  let ax = near.x;
  let az = near.z;
  for (let i = 0; i < 80; i++) {
    const n = graph.nodes[rng.int(0, graph.nodes.length - 1)];
    const d = Math.hypot(n.x - near.x, n.z - near.z);
    if (d < 250 || d > 650 || city.waterAt(n.x, n.z) || city.buildingAt(n.x, n.z) >= 0) continue;
    if (tier === 3 && graph.neighbours(graph.nodes.indexOf(n)).length < 2) continue;
    ax = n.x;
    az = n.z;
    break;
  }
  const [lo, hi] = TIER_PAY[tier];
  return {
    id, den: denIndex, tier, name, look, shirt, pants: tier === 3 ? 0x111827 : rng.pick([0x1f2937, 0x334155, 0x7c5a3a]),
    areaX: ax, areaZ: az, areaName: city.districtAt(ax, az).name, from, to,
    pay: Math.round(rng.range(lo, hi) / 100) * 100, done: false, seen: false,
  };
}

/** Is `hour` (0..24) inside [from, to) (wrapping past midnight)? */
export function inWindow(c: { from: number; to: number }, hour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  return c.from <= c.to ? h >= c.from && h < c.to : h >= c.from || h < c.to;
}

const hh = (h: number) => `${String(h % 24).padStart(2, '0')}:00`;

/** The schedule as the handler tells it. */
export function scheduleText(c: Contract): string {
  return `${hh(c.from)}-${hh(c.to)}`;
}

/** One line for the phone / the handler. */
export function describeContract(c: Contract): string {
  if (c.tier === 3) return `${c.name}. Driven round ${c.areaName} ${scheduleText(c)}, police escort, two minders in the car. Dark saloon.`;
  const who = c.tier === 2 ? 'Never alone: three minders, two with rifles.' : 'Carries a pistol and isn\'t shy with it.';
  return `${c.name}, wears ${c.look}. Hangs around ${c.areaName} ${scheduleText(c)}. ${who}`;
}

/** Can a handler offer this tier yet (contracts finished so far)? */
export function tierUnlocked(tier: Tier, finished: number): boolean {
  return finished >= TIER_UNLOCK[tier];
}

export type ClaimResult = 'paid' | 'notDone' | 'wrongDen' | 'wanted' | 'none';

/** What the handler pays for a finished contract. */
export function contractFee(c: Contract): number {
  return Math.round(c.pay * (c.accident ? ACCIDENT_BONUS : 1));
}

/** Paid only back at the den that gave it, with no stars. */
export function claimCheck(c: Contract | null, denIndex: number, stars: number): ClaimResult {
  if (!c) return 'none';
  if (c.den !== denIndex) return 'wrongDen';
  if (!c.done) return 'notDone';
  if (stars > 0) return 'wanted';
  return 'paid';
}

/** A contract from a save (anything malformed: null). */
export function parseContract(raw: unknown): Contract | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Partial<Contract>;
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (!num(c.id) || !num(c.den) || (c.tier !== 1 && c.tier !== 2 && c.tier !== 3) || typeof c.name !== 'string' || !num(c.pay)) return null;
  if (!num(c.areaX) || !num(c.areaZ) || !num(c.from) || !num(c.to)) return null;
  return {
    id: c.id!, den: c.den!, tier: c.tier, name: c.name, look: String(c.look ?? ''), shirt: num(c.shirt) ? c.shirt! : 0xffffff, pants: num(c.pants) ? c.pants! : 0x111827,
    areaX: c.areaX!, areaZ: c.areaZ!, areaName: String(c.areaName ?? ''), from: c.from!, to: c.to!, pay: c.pay!, done: !!c.done, seen: !!c.seen, accident: !!c.accident,
  };
}
