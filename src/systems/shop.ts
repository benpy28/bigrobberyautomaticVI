/**
 * Shop catalogues. Pure data: the simulation applies purchases.
 * The shop screen (src/ui/shopScreen.ts) lists them all and buys by id (sim.shopBuy); the sim's own number-key
 * path still pages 9 at a time (keys 1-9, Q = next page).
 */
import { WEAPONS } from '../player/player';
import { DEALER_KINDS, SPECS } from '../vehicle/specs';
import { ARMOR_AMOUNT, ARMOR_PRICE, LocationKind } from '../world/locations';
import { THROW_KINDS, THROWABLES } from './throwables';

export const PAGE_SIZE = 9;

/** Street-ish prices: no gun costs more than this... */
export const GUN_PRICE_CAP = 6000;
/**
 * ...except the ones that really are that dear: a belt-fed machine gun (~$9-10k), a .50 calibre rifle
 * (~$10-12k), a rocket launcher and a rotary minigun (both rare, black-market only).
 */
export const PRICEY_GUNS: ReadonlySet<string> = new Set(['lmg', 'sniper', 'launcher', 'minigun']);

export type StoreItemId =
  | 'protein' | 'energy' | 'hotdog' | 'medkit' | 'disguise' | 'scratcher' | 'scanner' | 'repair' | 'adrenaline' | 'donut' | 'cigars'
  | 'coffee' | 'sandwich';

export interface ShopEntry {
  /** 'w:<weaponIndex>' | 'armor' | 'car:<kind>' | 'item:<StoreItemId>' */
  id: string;
  label: string;
  price: number;
  detail: string;
  /** The shop buys this from you (price = what you get). */
  sell?: boolean;
}

export const STORE_ITEMS: { id: StoreItemId; label: string; price: number; detail: string }[] = [
  { id: 'protein', label: 'Protein Bar', price: 40, detail: '+30% run speed for 90s' },
  { id: 'energy', label: 'Volt Energy Drink', price: 35, detail: 'Speed + super jump for 30s' },
  { id: 'sandwich', label: 'Sourdough Sandwich', price: 12, detail: 'Fills you up' },
  { id: 'coffee', label: 'Coffee', price: 6, detail: 'Wakes you up' },
  { id: 'hotdog', label: 'Gas Station Hot Dog', price: 15, detail: '+25 health, takes the edge off hunger' },
  { id: 'donut', label: 'Glazed Donut Box', price: 25, detail: '+40 health, sugar rush' },
  { id: 'medkit', label: 'First Aid Kit', price: 250, detail: 'Full health' },
  { id: 'disguise', label: 'Disguise Kit', price: 400, detail: 'Hat + shades: witnesses and cops ID you far slower for 3 min' },
  { id: 'scratcher', label: 'Lucky Scratcher', price: 20, detail: 'Win up to $10,000. Probably not' },
  { id: 'scanner', label: 'Police Scanner', price: 1500, detail: 'Works from your bag: CCTV camera cones (map and street) and the seconds to the next 911 call' },
  { id: 'repair', label: 'Repair Kit', price: 350, detail: 'Fixes a car you stand right beside, good as new' },
  { id: 'adrenaline', label: 'Adrenaline Shot', price: 500, detail: '+50% damage, -30% damage taken for 45s' },
  { id: 'cigars', label: 'Fancy Cigars', price: 120, detail: 'Pure style. Does absolutely nothing' },
];

/** Bait & tackle. */
export const TACKLE_ITEMS: ShopEntry[] = [
  { id: 'tool:rod', label: 'Fishing Rod', price: 60, detail: 'Hold E at a quay, bank or shore, facing the water' },
  { id: 'bait:worms:10', label: 'Worms (10)', price: 5, detail: 'Freshwater favourite: river, canals, lakes' },
  { id: 'bait:lures:5', label: 'Spinner Lures (5)', price: 14, detail: 'For the bay and for pike' },
];

/** What a pawn shop might have in the window: used, cheap, no questions asked. */
const PAWN_POOL: ShopEntry[] = [
  { id: 'tool:rod', label: 'Used Fishing Rod', price: 30, detail: 'A bit bent. Still catches fish' },
  { id: 'w:pistol', label: 'Second-hand Pistol', price: 340, detail: 'Serial number filed off. Probably' },
  { id: 'w:bat', label: 'Signed Baseball Bat', price: 25, detail: 'The signature is not real' },
  { id: 'w:knife', label: 'Old Switchblade', price: 35, detail: 'Still sharp' },
  { id: 'w:revolver', label: 'Pawned Hand Cannon', price: 900, detail: "Its owner never came back for it" },
  { id: 'w:shotgun', label: 'Farm Shotgun', price: 300, detail: 'Scratched stock, works fine' },
  { id: 'armor:50', label: 'Worn Body Armour', price: 280, detail: '+50 armour (it has seen things)' },
  { id: 'item:scanner', label: 'Used Police Scanner', price: 900, detail: 'Works from your bag: CCTV cones and the seconds to the next 911 call' },
  { id: 'item:repair', label: 'Half-used Repair Kit', price: 180, detail: 'Fully repairs your last vehicle' },
  { id: 'item:cigars', label: 'Vintage Cigars', price: 60, detail: 'Smell of somebody else\'s attic' },
  { id: 'bait:lures:5', label: 'Tackle Box Odds & Ends', price: 8, detail: '5 lures' },
  { id: 'item:medkit', label: 'Dented First Aid Kit', price: 140, detail: 'Full health' },
];

/**
 * A pawn shop's stock: 6 things from the pool, different in each shop and each day (`key` = building
 * index, `day` = days since the start). Pure hash, no Rng stream.
 */
export function pawnStock(key: number, day: number): ShopEntry[] {
  const idx = PAWN_POOL.map((_e, i) => i);
  let h = (Math.imul(key + 1, 0x9e3779b1) ^ Math.imul(day + 7, 0x85ebca6b)) >>> 0;
  for (let i = idx.length - 1; i > 0; i--) {
    h = (Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x297a2d39) >>> 0;
    const j = h % (i + 1);
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx.slice(0, 6).sort((a, b) => a - b).map((i) => {
    const e = PAWN_POOL[i];
    // Guns by catalogue index, like the gun store's.
    return e.id.startsWith('w:') ? { ...e, id: `w:${WEAPONS.findIndex((w) => w.id === e.id.slice(2))}` } : { ...e };
  });
}

export function shopEntries(kind: LocationKind, name: string): ShopEntry[] {
  if (kind === 'tackle') return TACKLE_ITEMS.map((e) => ({ ...e }));
  if (kind === 'store') return STORE_ITEMS.map((i) => ({ id: `item:${i.id}`, label: i.label, price: i.price, detail: i.detail }));
  if (kind === 'gunstore') {
    const out: ShopEntry[] = WEAPONS.map((w, i) => ({ id: `w:${i}`, label: w.label, price: w.price, detail: w.blurb })).filter((e) => e.price > 0);
    out.push({ id: 'armor', label: 'Body Armor', price: ARMOR_PRICE, detail: `+${ARMOR_AMOUNT} armor` });
    // Throwables and deployables (throwables.ts): one each, into the backpack.
    for (const k of THROW_KINDS) out.push({ id: `item:${k}`, label: THROWABLES[k].label, price: THROWABLES[k].price, detail: THROWABLES[k].detail });
    return out;
  }
  if (kind === 'dealership') {
    const all = DEALER_KINDS.map((k) => ({ id: `car:${k}`, label: SPECS[k].label, price: SPECS[k].price, detail: SPECS[k].blurb }));
    // Two dealerships: the budget lot and the luxury showroom.
    const half = Math.ceil(all.length / 2);
    return name.startsWith('Prestige') ? all.slice(half - 2) : all.slice(0, half + 1);
  }
  return [];
}

/**
 * What a catalogue entry puts in your inventory, and how many (null: not an item: a gun, a car, an outfit,
 * a sell row). The simulation's buy and the shop screen's weight / "goes to the locker" notes both use it.
 */
export function shopGoods(entryId: string): { id: string; n: number } | null {
  const [kind, arg, n] = entryId.split(':');
  if (kind === 'item') return { id: arg, n: 1 };
  if (kind === 'armor') return { id: arg && Number(arg) < ARMOR_AMOUNT ? 'armor_worn' : 'armor', n: 1 };
  if (kind === 'tool') return { id: 'rod', n: 1 };
  if (kind === 'bait') return { id: arg === 'worms' ? 'worms' : 'lures', n: Number(n) || (arg === 'worms' ? 10 : 5) };
  return null;
}

export function pageOf(entries: ShopEntry[], page: number): ShopEntry[] {
  const pages = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
  const p = ((page % pages) + pages) % pages;
  return entries.slice(p * PAGE_SIZE, p * PAGE_SIZE + PAGE_SIZE);
}

export function pageCount(entries: ShopEntry[]): number {
  return Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
}

/** Lottery scratcher outcome from a [0,1) roll. */
export function scratcherPrize(r: number): number {
  if (r < 0.005) return 10000;
  if (r < 0.03) return 1000;
  if (r < 0.15) return 100;
  if (r < 0.35) return 20;
  return 0;
}
