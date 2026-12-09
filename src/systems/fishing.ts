/**
 * Fishing (pure: no Three.js, no DOM). With a rod, hold E at a quay, a bank, the pier or a lake
 * shore facing the water to cast; after a short wait something bites and you have BITE_WINDOW
 * seconds to strike (E again). What you land depends on the water (the bay, the river, a canal, a
 * lake), the hour and the bait: common fish, rarer ones, junk, and now and then something valuable.
 * Catches go in your bag: eat them (phone, Bag) or sell them at a pawn shop or the Wharf fish market.
 */

export type WaterKind = 'sea' | 'river' | 'canal' | 'lake';
export type BaitKind = 'worms' | 'lures';
export type CatchKind = 'fish' | 'junk' | 'valuable';

export type CatchId =
  | 'mackerel' | 'seabass' | 'flounder' | 'tuna'
  | 'trout' | 'perch' | 'pike' | 'carp' | 'roach' | 'eel' | 'catfish' | 'sturgeon'
  | 'boot' | 'can' | 'bike_wheel' | 'phone'
  | 'gold_ring' | 'pocket_watch';

export interface CatchSpec {
  label: string;
  kind: CatchKind;
  /** What the fish market pays (pawn shops pay less for fish). */
  value: number;
  /** Hunger restored by eating it (0 = not food). */
  food: number;
}

export const CATCHES: Record<CatchId, CatchSpec> = {
  mackerel: { label: 'Mackerel', kind: 'fish', value: 9, food: 25 },
  seabass: { label: 'Sea Bass', kind: 'fish', value: 28, food: 40 },
  flounder: { label: 'Flounder', kind: 'fish', value: 18, food: 30 },
  tuna: { label: 'Bluefin Tuna', kind: 'fish', value: 240, food: 80 },
  trout: { label: 'Brown Trout', kind: 'fish', value: 22, food: 35 },
  perch: { label: 'Perch', kind: 'fish', value: 8, food: 20 },
  pike: { label: 'Pike', kind: 'fish', value: 35, food: 45 },
  carp: { label: 'Carp', kind: 'fish', value: 14, food: 35 },
  roach: { label: 'Roach', kind: 'fish', value: 5, food: 15 },
  eel: { label: 'Eel', kind: 'fish', value: 30, food: 35 },
  catfish: { label: 'Catfish', kind: 'fish', value: 26, food: 45 },
  sturgeon: { label: 'Sturgeon', kind: 'fish', value: 180, food: 70 },
  boot: { label: 'Old Boot', kind: 'junk', value: 0, food: 0 },
  can: { label: 'Rusty Can', kind: 'junk', value: 0, food: 0 },
  bike_wheel: { label: 'Bicycle Wheel', kind: 'junk', value: 4, food: 0 },
  phone: { label: 'Waterlogged Phone', kind: 'junk', value: 6, food: 0 },
  gold_ring: { label: 'Gold Ring', kind: 'valuable', value: 650, food: 0 },
  pocket_watch: { label: 'Silver Pocket Watch', kind: 'valuable', value: 420, food: 0 },
};

/** [catch, weight, x at night, x with worms, x with lures] */
type Row = [CatchId, number, number, number, number];
const JUNK: Row[] = [['boot', 5, 1, 1, 1], ['can', 6, 1, 1, 1], ['bike_wheel', 2, 1, 1, 1], ['phone', 1.5, 1, 1, 1]];
const VALUABLE: Row[] = [['gold_ring', 0.35, 1, 1, 1], ['pocket_watch', 0.45, 1, 1, 1]];
export const CATCH_TABLE: Record<WaterKind, Row[]> = {
  sea: [['mackerel', 40, 0.7, 0.8, 1.4], ['flounder', 22, 1.2, 1.4, 0.7], ['seabass', 12, 1.4, 0.8, 1.6], ['tuna', 1.2, 1.5, 0.3, 2.2], ...JUNK, ...VALUABLE],
  river: [['trout', 30, 0.7, 1.2, 1.3], ['perch', 25, 0.8, 1.3, 0.9], ['pike', 8, 1, 0.5, 2], ['eel', 8, 3, 1.5, 0.4], ['sturgeon', 0.8, 1.6, 1.3, 0.8], ...JUNK, ...VALUABLE],
  canal: [['roach', 38, 0.8, 1.3, 0.6], ['perch', 20, 0.8, 1.2, 0.9], ['eel', 10, 3, 1.4, 0.4], ['pike', 4, 1, 0.5, 2], ...JUNK.map((r): Row => [r[0], r[1] * 2.5, 1, 1, 1]), ...VALUABLE.map((r): Row => [r[0], r[1] * 1.5, 1, 1, 1])],
  lake: [['carp', 32, 1.1, 1.4, 0.6], ['perch', 24, 0.8, 1.2, 0.9], ['pike', 9, 1, 0.5, 2], ['catfish', 8, 2.5, 1.3, 0.8], ['trout', 10, 0.7, 1.1, 1.3], ['sturgeon', 0.6, 1.6, 1.3, 0.8], ...JUNK.map((r): Row => [r[0], r[1] * 0.8, 1, 1, 1]), ...VALUABLE],
};

/** Night: before 6 a.m. or after 9 p.m. */
export function isNight(hour: number): boolean {
  return hour < 6 || hour >= 21;
}

/** Without bait almost nothing worth having bites: fish are a tenth as likely. */
export const NO_BAIT_FISH = 0.1;

/** Weight of a row for these conditions. */
function weight(row: Row, hour: number, bait: BaitKind | null): number {
  const [id, w, night, worms, lures] = row;
  let x = w * (isNight(hour) ? night : 1);
  if (CATCHES[id].kind === 'fish') x *= bait === 'worms' ? worms : bait === 'lures' ? lures : NO_BAIT_FISH;
  return x;
}

/** Chances of each catch (sums to 1). */
export function catchOdds(water: WaterKind, hour: number, bait: BaitKind | null): Map<CatchId, number> {
  const rows = CATCH_TABLE[water];
  let total = 0;
  for (const r of rows) total += weight(r, hour, bait);
  const out = new Map<CatchId, number>();
  for (const r of rows) out.set(r[0], (out.get(r[0]) ?? 0) + weight(r, hour, bait) / total);
  return out;
}

/** What's on the line (`r` a seeded draw in [0, 1)). */
export function rollCatch(r: number, water: WaterKind, hour: number, bait: BaitKind | null): CatchId {
  const rows = CATCH_TABLE[water];
  let total = 0;
  for (const row of rows) total += weight(row, hour, bait);
  let x = r * total;
  for (const row of rows) {
    x -= weight(row, hour, bait);
    if (x < 0) return row[0];
  }
  return rows[rows.length - 1][0];
}

/** Seconds from the cast to a bite (`r` a seeded draw): baited lines bite sooner. */
export function biteDelay(r: number, bait: BaitKind | null): number {
  return bait ? 4 + r * 8 : 10 + r * 14;
}

/** How long the bite lasts: strike (E) within this or it's gone. */
export const BITE_WINDOW = 1.4;
/** Hold E this long facing the water to cast. */
export const CAST_HOLD = 0.5;
/** The water you cast into is this far in front of you. */
export const CAST_REACH = 3.5;

/** Which bait goes on the hook: lures for the sea and predators' water, else worms; whatever you have. */
export function pickBait(water: WaterKind, worms: number, lures: number): BaitKind | null {
  const prefer: BaitKind = water === 'sea' ? 'lures' : 'worms';
  if (prefer === 'lures' ? lures > 0 : worms > 0) return prefer;
  if (worms > 0) return 'worms';
  if (lures > 0) return 'lures';
  return null;
}

/** What a buyer pays for one: the fish market pays full price for fish (and nothing else), a pawn shop less. */
export function sellPrice(id: CatchId, buyer: 'pawn' | 'fishmonger'): number {
  const c = CATCHES[id];
  if (buyer === 'fishmonger') return c.kind === 'fish' ? c.value : 0;
  if (c.kind === 'fish') return Math.floor(c.value * 0.4);
  if (c.kind === 'valuable') return Math.round(c.value * 0.6);
  return Math.floor(c.value * 0.5);
}

/** Your bag: catch id -> how many. */
export type Bag = Partial<Record<CatchId, number>>;

export function bagAdd(bag: Bag, id: CatchId, n = 1): void {
  bag[id] = (bag[id] ?? 0) + n;
}

/** Take one out; false if there was none. */
export function bagTake(bag: Bag, id: CatchId): boolean {
  const n = bag[id] ?? 0;
  if (n <= 0) return false;
  if (n === 1) delete bag[id];
  else bag[id] = n - 1;
  return true;
}

export function isCatchId(s: string): s is CatchId {
  return Object.prototype.hasOwnProperty.call(CATCHES, s);
}
