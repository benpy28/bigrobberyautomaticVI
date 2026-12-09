/**
 * Shop catalogues. Pure data: the simulation applies purchases.
 * Menus are paged 9 items at a time (keys 1-9, Q = next page).
 */
import { WEAPONS } from '../player/player';
import { DEALER_KINDS, SPECS } from '../vehicle/specs';
import { ARMOR_AMOUNT, ARMOR_PRICE, LocationKind } from '../world/locations';

export const PAGE_SIZE = 9;

/** Street-ish prices: no gun costs more than this... */
export const GUN_PRICE_CAP = 6000;
/**
 * ...except the ones that really are that dear: a belt-fed machine gun (~$9-10k), a .50 calibre rifle
 * (~$10-12k), a rocket launcher and a rotary minigun (both rare, black-market only).
 */
export const PRICEY_GUNS: ReadonlySet<string> = new Set(['lmg', 'sniper', 'launcher', 'minigun']);

export type StoreItemId =
  | 'protein' | 'energy' | 'hotdog' | 'medkit' | 'disguise' | 'scratcher' | 'scanner' | 'repair' | 'nitro' | 'adrenaline' | 'donut' | 'cigars'
  | 'coffee' | 'sandwich';

export interface ShopEntry {
  /** 'w:<weaponIndex>' | 'armor' | 'car:<kind>' | 'item:<StoreItemId>' */
  id: string;
  label: string;
  price: number;
  detail: string;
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
  { id: 'scanner', label: 'Police Scanner', price: 1500, detail: 'Permanent: see police vision cones and incoming 911 calls' },
  { id: 'repair', label: 'Repair Kit', price: 350, detail: 'Fully repairs your last vehicle' },
  { id: 'nitro', label: 'Nitro Canister', price: 200, detail: 'Refills nitro in your last vehicle' },
  { id: 'adrenaline', label: 'Adrenaline Shot', price: 500, detail: '+50% damage, -30% damage taken for 45s' },
  { id: 'cigars', label: 'Fancy Cigars', price: 120, detail: 'Pure style. Does absolutely nothing' },
];

export function shopEntries(kind: LocationKind, name: string): ShopEntry[] {
  if (kind === 'store') return STORE_ITEMS.map((i) => ({ id: `item:${i.id}`, label: i.label, price: i.price, detail: i.detail }));
  if (kind === 'gunstore') {
    const out: ShopEntry[] = WEAPONS.map((w, i) => ({ id: `w:${i}`, label: w.label, price: w.price, detail: w.blurb })).filter((e) => e.price > 0);
    out.push({ id: 'armor', label: 'Body Armor', price: ARMOR_PRICE, detail: `+${ARMOR_AMOUNT} armor` });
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
