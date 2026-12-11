/**
 * Inventory (pure: no Three.js, no DOM). One item model for everything you can own: guns, food and drink,
 * fish, valuables and junk from the water, the first aid kit, armour, the disguise kit, the rod and bait,
 * the scanner and the rest of the shop shelves.
 *
 *  - The backpack (`pack`) holds stacks of everything but guns. It is limited by weight (`PACK_LIMIT` kg),
 *    and the guns on your keys count too.
 *  - Keys 1-9 (`slots` / `keyItems`): a key holds a gun (`slots[k]`, a WEAPONS index) or points at an item
 *    in the backpack (`keyItems[k]`, its id: the key shows how many you have and uses one). Never both.
 *    A gun you carry is always on a key (two pistols are two guns on two keys); the rest are in a stash.
 *  - Stashes (`Stash`): your locker (the same one in every gun store) and your home (the same in every home
 *    you own). Guns stay separate guns there too; stashes have no weight limit.
 */
import { WEAPONS, type WeaponId } from '../player/player';
import { CATCHES, isCatchId } from './fishing';
import { THROWABLES } from './throwables';

export type ItemKind = 'gun' | 'food' | 'fish' | 'valuable' | 'junk' | 'tool' | 'consumable' | 'gear' | 'throwable';
/** What using one does (the simulation applies it). `throw`: ready it in your hand (throwables.ts). */
export type UseAction = 'draw' | 'eat' | 'drink' | 'heal' | 'wear' | 'apply' | 'throw' | 'none';

export interface ItemSpec {
  id: string;
  label: string;
  kind: ItemKind;
  /** Kilograms each. */
  weight: number;
  /** Most in one stack (1 = never stacks: guns, armour). */
  stack: number;
  use: UseAction;
  detail: string;
}

export interface ItemStack {
  id: string;
  n: number;
}

/** A stash: guns (WEAPONS indices, one entry per gun) and item stacks. */
export interface Stash {
  guns: number[];
  items: ItemStack[];
}

/** What you can carry (kg): the backpack plus the guns on your keys. */
export const PACK_LIMIT = 40;

/** How much armour a vest gives when you put it on. */
export const ARMOUR_ITEMS: Record<string, number> = { armor: 100, armor_worn: 50 };

const it = (id: string, label: string, kind: ItemKind, weight: number, stack: number, use: UseAction, detail: string): ItemSpec =>
  ({ id, label, kind, weight, stack, use, detail });

/** Everything but guns and catches (those come from WEAPONS and CATCHES). */
const SHOP_ITEMS: ItemSpec[] = [
  it('protein', 'Protein Bar', 'food', 0.1, 10, 'eat', '+30% run speed for 90s'),
  it('energy', 'Volt Energy Drink', 'food', 0.4, 10, 'drink', 'Speed + super jump for 30s'),
  it('sandwich', 'Sourdough Sandwich', 'food', 0.3, 10, 'eat', 'Fills you up'),
  it('coffee', 'Coffee', 'food', 0.3, 10, 'drink', 'Wakes you up'),
  it('hotdog', 'Gas Station Hot Dog', 'food', 0.2, 10, 'eat', '+25 health, takes the edge off hunger'),
  it('donut', 'Glazed Donut Box', 'food', 0.6, 5, 'eat', '+40 health, sugar rush'),
  it('medkit', 'First Aid Kit', 'consumable', 1, 5, 'heal', 'Full health'),
  it('disguise', 'Disguise Kit', 'consumable', 0.5, 5, 'apply', 'Hat + shades: witnesses and cops ID you far slower for 3 min'),
  it('scratcher', 'Lucky Scratcher', 'consumable', 0.01, 20, 'apply', 'Win up to $10,000. Probably not'),
  it('scanner', 'Police Scanner', 'gear', 0.6, 1, 'none', 'Works from your bag: CCTV camera cones (map and street) and the seconds to the next 911 call'),
  it('repair', 'Repair Kit', 'consumable', 3, 5, 'apply', 'Fixes a car you stand right beside, good as new'),
  it('adrenaline', 'Adrenaline Shot', 'consumable', 0.1, 10, 'apply', '+50% damage, -30% damage taken for 45s'),
  it('cigars', 'Fancy Cigars', 'consumable', 0.2, 10, 'apply', 'Pure style. Does absolutely nothing'),
  it('armor', 'Body Armor', 'gear', 4, 1, 'wear', '+100 armour when you put it on'),
  it('armor_worn', 'Worn Body Armour', 'gear', 4, 1, 'wear', '+50 armour when you put it on'),
  it('rod', 'Fishing Rod', 'tool', 1.2, 1, 'none', 'In your backpack: hold E at a quay, bank or shore, facing the water'),
  it('worms', 'Worms', 'consumable', 0.02, 50, 'none', 'Bait: river, canals, lakes'),
  it('lures', 'Spinner Lures', 'consumable', 0.03, 20, 'none', 'Bait: the bay and pike'),
  // Stolen goods (a fence buys them; a pawn shop only once they've cooled off) and heist gear.
  it('stolen_phone', 'Smartphone (not yours)', 'valuable', 0.2, 10, 'none', 'Lifted. A fence pays best for it'),
  it('stolen_watch', 'Wristwatch (not yours)', 'valuable', 0.1, 10, 'none', 'Lifted. A fence pays best for it'),
  it('handbag', 'Someone\'s Handbag', 'valuable', 0.6, 5, 'apply', 'Give it back to its owner (T), or go through it'),
  it('jewellery', 'Jewellery', 'valuable', 0.05, 100, 'none', 'Rings, chains, stones. Only a fence will touch it'),
  it('drill', 'Safe Drill', 'tool', 3, 1, 'none', 'Works from your backpack: opens a safe quietly'),
  it('thermal', 'Thermal Charge', 'consumable', 1, 5, 'none', 'Burns through a vault door. Used up on the job'),
];

/** Fish and the rest of a catch weigh what they would (a tuna is a load). */
const CATCH_WEIGHT: Record<string, number> = {
  mackerel: 0.5, seabass: 1.5, flounder: 0.8, tuna: 12, trout: 1, perch: 0.4, pike: 3, carp: 2.5, roach: 0.2, eel: 1,
  catfish: 3, sturgeon: 8, boot: 0.8, can: 0.2, bike_wheel: 1.5, phone: 0.2, gold_ring: 0.01, pocket_watch: 0.1,
};

/** Kilograms per gun. */
const GUN_WEIGHT: Record<WeaponId, number> = {
  fists: 0, bat: 1, knife: 0.2, pistol: 1, revolver: 1.8, smg: 3, shotgun: 3.5, autoshotgun: 5, rifle: 3.5, lmg: 10,
  sniper: 13, launcher: 7, minigun: 18,
};

const SPECS = new Map<string, ItemSpec>();
for (const s of SHOP_ITEMS) SPECS.set(s.id, s);
// Grenades, bombs and the rest (gun stores sell them): carried in the backpack, readied on a key.
for (const t of Object.values(THROWABLES)) SPECS.set(t.id, it(t.id, t.label, 'throwable', t.weight, t.stack, 'throw', t.detail));
for (const [id, c] of Object.entries(CATCHES)) {
  SPECS.set(id, it(id, c.label, c.kind === 'fish' ? 'fish' : c.kind, CATCH_WEIGHT[id] ?? 0.5, c.kind === 'fish' ? 10 : 5, c.food > 0 ? 'eat' : 'none',
    c.food > 0 ? 'Eat it, or sell it at the fish market' : c.kind === 'valuable' ? 'Worth something at a pawn shop' : 'Junk'));
}
for (const w of WEAPONS) if (w.id !== 'fists') SPECS.set(`gun:${w.id}`, it(`gun:${w.id}`, w.label, 'gun', GUN_WEIGHT[w.id], 1, 'draw', w.blurb));

/** The item id of a gun (WEAPONS index). */
export function gunItem(wi: number): string {
  return `gun:${WEAPONS[wi].id}`;
}

/** The WEAPONS index of a gun item, or -1 if it isn't one. */
export function gunOfItem(id: string): number {
  if (!id.startsWith('gun:')) return -1;
  const wi = WEAPONS.findIndex((w) => w.id === id.slice(4));
  return wi > 0 ? wi : -1;
}

export function itemSpec(id: string): ItemSpec | null {
  return SPECS.get(id) ?? null;
}

export function isItemId(id: string): boolean {
  return SPECS.has(id);
}

/** Every item type (for the UI and tests). */
export function allItems(): ItemSpec[] {
  return [...SPECS.values()];
}

export function itemWeight(id: string): number {
  return SPECS.get(id)?.weight ?? 0;
}

export function isCatchItem(id: string): boolean {
  return isCatchId(id);
}

/**
 * One thing done in the inventory screen: `pack` = backpack stack index, `key` = key 0..8, `fromKey` = the key
 * dragged from, `row` = stash row (as `stashRows` lists them).
 *  use: eat / drink / heal / wear one (a gun: onto a free key) · bind: put it on `key` · unbind: clear `key`
 *  store: into the stash here · take: from the stash into the backpack · drop: leave it (a gun lands at your feet)
 */
export interface InvOp {
  op: 'use' | 'bind' | 'unbind' | 'store' | 'take' | 'drop';
  pack?: number;
  key?: number;
  fromKey?: number;
  row?: number;
}

// ------------------------------------------------------------ stacks

export function countOf(list: readonly ItemStack[], id: string): number {
  let n = 0;
  for (const s of list) if (s.id === id) n += s.n;
  return n;
}

/** Add `n` of `id`: tops up stacks that aren't full, then starts new ones (guns: one entry each). */
export function stackAdd(list: ItemStack[], id: string, n = 1): void {
  const max = SPECS.get(id)?.stack ?? 1;
  for (const s of list) {
    if (n <= 0) return;
    if (s.id !== id || s.n >= max) continue;
    const k = Math.min(n, max - s.n);
    s.n += k;
    n -= k;
  }
  while (n > 0) {
    const k = Math.min(n, max);
    list.push({ id, n: k });
    n -= k;
  }
}

/** Take up to `n` of `id` (from the last stacks first). Returns how many were taken. */
export function stackTake(list: ItemStack[], id: string, n = 1): number {
  let got = 0;
  for (let i = list.length - 1; i >= 0 && got < n; i--) {
    const s = list[i];
    if (s.id !== id) continue;
    const k = Math.min(n - got, s.n);
    s.n -= k;
    got += k;
    if (s.n <= 0) list.splice(i, 1);
  }
  return got;
}

export function listWeight(list: readonly ItemStack[]): number {
  let w = 0;
  for (const s of list) w += itemWeight(s.id) * s.n;
  return w;
}

// ------------------------------------------------------------ the backpack and keys

/** What the inventory works on (PlayerState has all of these). */
export interface InvHolder {
  /** Gun on each key (WEAPONS index), -1 none. */
  slots: number[];
  /** Item (backpack id) on each key, null none. */
  keyItems: (string | null)[];
  pack: ItemStack[];
  /** The drawn weapon (WEAPONS index; 0 = fists). */
  weapon: number;
}

/** Kilograms carried: the backpack plus the guns on your keys. */
export function carriedWeight(h: InvHolder): number {
  let w = listWeight(h.pack);
  for (const g of h.slots) if (g > 0) w += GUN_WEIGHT[WEAPONS[g].id];
  return Math.round(w * 100) / 100;
}

/** Room for `n` more of `id` under PACK_LIMIT? */
export function canCarry(h: InvHolder, id: string, n = 1): boolean {
  return carriedWeight(h) + itemWeight(id) * n <= PACK_LIMIT + 1e-6;
}

/** How many of this you carry (a gun: on keys). */
export function packCount(h: InvHolder, id: string): number {
  const wi = gunOfItem(id);
  let n = countOf(h.pack, id);
  if (wi > 0) for (const g of h.slots) if (g === wi) n++;
  return n;
}

export function hasItem(h: InvHolder, id: string): boolean {
  return packCount(h, id) > 0;
}

/** Into the backpack if it isn't too heavy (all or nothing). Guns go on keys, never in the backpack. */
export function addToPack(h: InvHolder, id: string, n = 1): boolean {
  if (!isItemId(id) || gunOfItem(id) > 0 || n <= 0 || !canCarry(h, id, n)) return false;
  stackAdd(h.pack, id, n);
  return true;
}

/** Take `n` out of the backpack (keys pointing at it are cleared once it's all gone). */
export function takeFromPack(h: InvHolder, id: string, n = 1): number {
  const got = stackTake(h.pack, id, n);
  if (countOf(h.pack, id) <= 0) clearKeysFor(h, id);
  return got;
}

function clearKeysFor(h: InvHolder, id: string): void {
  for (let k = 0; k < h.keyItems.length; k++) if (h.keyItems[k] === id) h.keyItems[k] = null;
}

/** What's on key `k`: a gun, an item, or nothing. */
export function keyContent(h: InvHolder, k: number): { gun: number } | { item: string; n: number } | null {
  if (h.slots[k] > 0) return { gun: h.slots[k] };
  const id = h.keyItems[k];
  if (id) return { item: id, n: countOf(h.pack, id) };
  return null;
}

/** The gun was drawn and isn't on any key now: back to fists (caller cancels a reload). */
function holsterIfGone(h: InvHolder): boolean {
  if (h.weapon !== 0 && h.slots.indexOf(h.weapon) < 0) {
    h.weapon = 0;
    return true;
  }
  return false;
}

/** A key with nothing on it (key 2 first, key 1 last, like new guns), or -1. */
export function freeKey(h: InvHolder): number {
  const free = (k: number) => h.slots[k] < 0 && !h.keyItems[k];
  for (let k = 1; k < h.slots.length; k++) if (free(k)) return k;
  return free(0) ? 0 : -1;
}

/**
 * Put backpack stack `i` on key `k`: the key points at it (it stays in the backpack). An item already on
 * that key just comes off it; a gun there moves to a free key (no free key: nothing happens).
 */
export function bindFromPack(h: InvHolder, i: number, k: number): boolean {
  const s = h.pack[i];
  if (!s || k < 0 || k >= h.slots.length || h.keyItems[k] === s.id) return false;
  if (h.slots[k] > 0) {
    const to = freeKey(h);
    if (to < 0) return false;
    h.slots[to] = h.slots[k];
    h.slots[k] = -1;
  }
  clearKeysFor(h, s.id);
  h.keyItems[k] = s.id;
  return true;
}

/** Take an item off key `k` (it stays in the backpack). A gun can't come off: it needs a key or a stash. */
export function unbindKey(h: InvHolder, k: number): boolean {
  if (h.slots[k] > 0 || !h.keyItems[k]) return false;
  h.keyItems[k] = null;
  return true;
}

/** Swap two keys (drag one key onto another). */
export function swapKeys(h: InvHolder, a: number, b: number): boolean {
  if (a === b || a < 0 || b < 0 || a >= h.slots.length || b >= h.slots.length) return false;
  [h.slots[a], h.slots[b]] = [h.slots[b], h.slots[a]];
  [h.keyItems[a], h.keyItems[b]] = [h.keyItems[b], h.keyItems[a]];
  return true;
}

/** Arrested: every gun you carry is taken; the rest of what you carry (the backpack, item keys) stays. Returns the guns. */
export function confiscateGuns(h: InvHolder): number[] {
  const taken = h.slots.filter((g) => g > 0);
  h.slots.fill(-1);
  h.weapon = 0;
  return taken;
}

// ------------------------------------------------------------ stashes

/** A stash as one list: its guns first (one row each), then the item stacks. */
export function stashRows(s: Stash): ItemStack[] {
  return [...s.guns.map((g) => ({ id: gunItem(g), n: 1 })), ...s.items.map((x) => ({ ...x }))];
}

export function stashCount(s: Stash, id: string): number {
  const wi = gunOfItem(id);
  return wi > 0 ? s.guns.filter((g) => g === wi).length : countOf(s.items, id);
}

/** Put `n` of an item (or one gun) in a stash. */
export function stashAdd(s: Stash, id: string, n = 1): void {
  const wi = gunOfItem(id);
  if (wi > 0) for (let j = 0; j < n; j++) s.guns.push(wi);
  else stackAdd(s.items, id, n);
}

/**
 * Backpack stack `i` (all of it) into the stash. Guns go one by one; the stash has no weight limit.
 * Returns what moved, or null.
 */
export function storeFromPack(h: InvHolder, s: Stash, i: number): ItemStack | null {
  const st = h.pack[i];
  if (!st) return null;
  h.pack.splice(i, 1);
  stashAdd(s, st.id, st.n);
  if (countOf(h.pack, st.id) <= 0) clearKeysFor(h, st.id);
  return st;
}

/** Key `k` into the stash: its gun, or every one of the item it points at. */
export function storeFromKey(h: InvHolder, s: Stash, k: number): ItemStack | null {
  const g = h.slots[k];
  if (g > 0) {
    h.slots[k] = -1;
    s.guns.push(g);
    holsterIfGone(h);
    return { id: gunItem(g), n: 1 };
  }
  const id = h.keyItems[k];
  if (!id) return null;
  const n = takeFromPack(h, id, countOf(h.pack, id));
  stashAdd(s, id, n);
  return { id, n };
}

/**
 * Stash row `row` (as `stashRows` lists them) into the backpack, or onto key `key`. A gun goes onto that key
 * (a gun already there swaps into the stash) or the first free one; an item goes into the backpack and the key
 * points at it. As much of a stack as fits under the weight limit. Returns how many moved (0: too heavy, no
 * free key, or nothing there).
 */
export function takeFromStash(h: InvHolder, s: Stash, row: number, key = -1): number {
  if (row < 0) return 0;
  if (row < s.guns.length) {
    const g = s.guns[row];
    const id = gunItem(g);
    if (key < 0) key = freeKey(h);
    if (key < 0) return 0;
    // A gun swapped off the key stays carried, so the weight only counts the new one.
    const old = key >= 0 ? h.slots[key] : -1;
    const freed = old > 0 ? itemWeight(gunItem(old)) : 0;
    if (carriedWeight(h) - freed + itemWeight(id) > PACK_LIMIT + 1e-6) return 0;
    if (key >= h.slots.length) return 0;
    s.guns.splice(row, 1);
    if (old > 0) s.guns.push(old);
    h.slots[key] = g;
    h.keyItems[key] = null;
    holsterIfGone(h);
    return 1;
  }
  const st = s.items[row - s.guns.length];
  if (!st) return 0;
  const each = itemWeight(st.id);
  const room = each > 0 ? Math.floor((PACK_LIMIT - carriedWeight(h)) / each + 1e-6) : st.n;
  const n = Math.min(st.n, Math.max(0, room));
  if (n <= 0) return 0;
  st.n -= n;
  if (st.n <= 0) s.items.splice(row - s.guns.length, 1);
  stackAdd(h.pack, st.id, n);
  if (key >= 0 && key < h.slots.length) {
    const i = h.pack.findIndex((x) => x.id === st.id);
    bindFromPack(h, i, key);
  }
  return n;
}

// ------------------------------------------------------------ saves

/** Old saves: the scanner flag, rod, bait counts and the fishing bag become backpack items. */
export function migrateItems(d: { scanner?: boolean; rod?: boolean; worms?: number; lures?: number; bag?: Record<string, number> }): ItemStack[] {
  const pack: ItemStack[] = [];
  if (d.scanner) stackAdd(pack, 'scanner');
  if (d.rod) stackAdd(pack, 'rod');
  if ((d.worms ?? 0) > 0) stackAdd(pack, 'worms', Math.floor(d.worms!));
  if ((d.lures ?? 0) > 0) stackAdd(pack, 'lures', Math.floor(d.lures!));
  for (const [id, n] of Object.entries(d.bag ?? {})) if (isCatchId(id) && typeof n === 'number' && n > 0) stackAdd(pack, id, Math.floor(n));
  return pack;
}

/** Stacks from a save, dropping anything unknown and re-stacking by the current stack sizes. */
export function cleanStacks(raw: unknown): ItemStack[] {
  const out: ItemStack[] = [];
  if (!Array.isArray(raw)) return out;
  for (const s of raw) {
    if (!s || typeof s !== 'object') continue;
    const { id, n } = s as { id?: unknown; n?: unknown };
    if (typeof id !== 'string' || !isItemId(id) || typeof n !== 'number' || !(n > 0)) continue;
    if (gunOfItem(id) <= 0) stackAdd(out, id, Math.floor(n));
  }
  return out;
}

/** The fishing bag as it was (catch id -> count), for older builds reading a save. */
export function bagOf(list: readonly ItemStack[]): Record<string, number> {
  const bag: Record<string, number> = {};
  for (const s of list) if (isCatchId(s.id)) bag[s.id] = (bag[s.id] ?? 0) + s.n;
  return bag;
}

/** Sell rows read straight from the backpack: catch id -> how many. */
export function catchesIn(list: readonly ItemStack[]): [string, number][] {
  const m = new Map<string, number>();
  for (const s of list) if (isCatchId(s.id)) m.set(s.id, (m.get(s.id) ?? 0) + s.n);
  return [...m];
}

/**
 * Using this item now would do nothing at all (so it isn't used up): the line to say, else null.
 * Only items whose whole effect is topping something up; anything with a buff (protein bar, energy
 * drink, donut) always does something.
 */
export function itemUseless(id: string, fullHealth: boolean, fullHunger: boolean, fullEnergy: boolean): string | null {
  switch (id) {
    case 'medkit': return fullHealth ? "You're not hurt" : null;
    case 'sandwich': return fullHunger ? "You're full" : null;
    case 'coffee': return fullEnergy ? "You're wide awake" : null;
    case 'hotdog': return fullHealth && fullHunger ? "You're full" : null;
    default: return null;
  }
}
