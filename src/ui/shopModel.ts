/**
 * The shop screen's rules (pure: no DOM, no simulation; tests/shopScreen.test.ts). T at a clerk opens a shop
 * screen (src/ui/shopScreen.ts) over the paused game; this file decides what it shows and what a press does:
 *  - tabs: Buy (anything on sale) and Sell, only where the place buys (pawn shops, the fish market);
 *  - one row per catalogue entry: icon, name, detail, price, weight, and its state: can't afford ("need $X
 *    more"), already yours, wearing it, nothing to sell, or where it goes when you buy it (a key, the backpack,
 *    or the locker when you can't carry it: all keys taken, too heavy, backpack full);
 *  - wanted: the shop is closed to you (every row off, one line says so);
 *  - a confirm step for big buys (CONFIRM_PRICE and over, and every car);
 *  - digits 1-9 press the rows of the current tab (muscle memory from the old card; Q no longer pages).
 * Buying itself is the simulation's (`sim.shopBuy(id)`): this only says which row id to send.
 */
import type { ShopEntry } from '../systems/shop';
import { shopGoods } from '../systems/shop';
import { gunItem, itemSpec, itemWeight, type ItemKind } from '../systems/inventory';
import { WEAPONS } from '../player/player';
import type { LocationKind } from '../world/locations';
import type { IconName } from './icons';

export type ShopTab = 'buy' | 'sell';

/** A buy at this price or over asks "Buy X for $Y?" first (and every car). */
export const CONFIRM_PRICE = 1000;

/** Places whose clerk buys things from you (a Sell tab). */
export const BUYERS: ReadonlySet<LocationKind> = new Set<LocationKind>(['pawn', 'fishmarket']);

/** The icon for each kind of thing you carry (inventory cells, shop rows). */
export const KIND_ICON: Readonly<Record<ItemKind, IconName>> = {
  gun: 'gun', food: 'food', fish: 'fish', valuable: 'gem', junk: 'box', tool: 'wrench', consumable: 'medkit', gear: 'shield', throwable: 'grenade',
};

export interface ShopContext {
  kind: LocationKind;
  name: string;
  entries: readonly ShopEntry[];
  cash: number;
  stars: number;
  /** Kilograms carried now and the most you can carry (backpack + the guns on your keys). */
  carried: number;
  limit: number;
  /** A weapon key is free for a new gun. */
  freeKey: boolean;
  /** You already have one of these items (the rod and the scanner: one each). */
  owns?: (itemId: string) => boolean;
  /** The outfit you're wearing (its row says so). */
  outfit?: string;
}

export type RowState = 'ok' | 'poor' | 'owned' | 'wearing' | 'none' | 'closed';
/** Where a buy ends up. */
export type RowDest = 'key' | 'pack' | 'locker' | 'car' | 'worn' | 'cash' | null;

export interface ShopRow {
  id: string;
  label: string;
  detail: string;
  price: number;
  /** '$1,200' / '+$45' (a sale) / '' (nothing to sell). */
  priceText: string;
  tab: ShopTab;
  icon: IconName;
  state: RowState;
  /** Can be bought / sold now. */
  enabled: boolean;
  dest: RowDest;
  /** Total kilograms it adds (null: not carried). */
  weight: number | null;
  /** One short line: "Need $300 more", "Backpack full: goes to your locker"... ('' when nothing to say). */
  note: string;
  /** Asks to confirm first. */
  confirm: boolean;
}

export interface ShopModel {
  title: string;
  tabs: ShopTab[];
  rows: Record<ShopTab, ShopRow[]>;
  /** Wanted: nobody sells to you (rows shown, all off). */
  closed: boolean;
  closedText: string;
  cashText: string;
  loadText: string;
  /** The load is near or over the limit (the meter turns warn / danger). */
  load: 'ok' | 'heavy' | 'over';
}

export const TAB_LABEL: Readonly<Record<ShopTab, string>> = { buy: 'Buy', sell: 'Sell' };

export const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
const kg = (w: number): string => `${w < 1 ? w.toFixed(2).replace(/0$/, '') : w.toFixed(1)} kg`;

/** The tabs this place has: Buy when anything is on sale, Sell where the clerk buys (never none). */
export function shopTabs(kind: LocationKind, entries: readonly ShopEntry[]): ShopTab[] {
  const out: ShopTab[] = [];
  if (entries.some((e) => !e.sell)) out.push('buy');
  if (BUYERS.has(kind)) out.push('sell');
  return out.length ? out : ['buy'];
}

/** The icon for a catalogue row. */
export function rowIcon(id: string): IconName {
  const [kind, arg] = id.split(':');
  if (kind === 'w') return WEAPONS[Number(arg)]?.melee ? 'blade' : 'gun';
  if (kind === 'car') return 'car';
  if (kind === 'outfit') return 'shirt';
  if (kind === 'armor') return 'shield';
  const item = kind === 'sell' ? arg : shopGoods(id)?.id;
  const spec = item ? itemSpec(item) : null;
  return spec ? KIND_ICON[spec.kind] : 'money';
}

function row(e: ShopEntry, c: ShopContext): ShopRow {
  const sell = !!e.sell;
  const [kind, arg] = e.id.split(':');
  const r: ShopRow = {
    id: e.id, label: e.label, detail: e.detail, price: e.price, tab: sell ? 'sell' : 'buy', icon: rowIcon(e.id),
    priceText: e.id === 'none' ? '' : sell ? `+${money(e.price)}` : money(e.price),
    state: 'ok', enabled: true, dest: null, weight: null, note: '', confirm: false,
  };
  if (sell) {
    r.dest = 'cash';
    if (e.id === 'none') r.state = 'none';
  } else if (kind === 'car') r.dest = 'car';
  else if (kind === 'outfit') {
    r.dest = 'worn';
    if (arg === c.outfit) {
      r.state = 'wearing';
      r.note = 'You are wearing it';
    }
  } else if (kind === 'w') {
    const w = itemWeight(gunItem(Number(arg)));
    r.weight = w;
    const fits = c.carried + w <= c.limit + 1e-6;
    r.dest = c.freeKey && fits ? 'key' : 'locker';
    if (!c.freeKey) r.note = 'All keys taken: goes to your locker';
    else if (!fits) r.note = 'Too heavy to carry: goes to your locker';
  } else {
    const got = shopGoods(e.id);
    if (got) {
      const w = itemWeight(got.id) * got.n;
      r.weight = w;
      r.dest = c.carried + w <= c.limit + 1e-6 ? 'pack' : 'locker';
      if (r.dest === 'locker') r.note = 'Backpack full: goes to your locker';
      if ((got.id === 'rod' || got.id === 'scanner') && c.owns?.(got.id)) {
        r.state = 'owned';
        r.note = 'You already have one';
      }
    }
  }
  if (r.state === 'ok' && !sell && e.price > c.cash) {
    r.state = 'poor';
    r.note = `Need ${money(e.price - c.cash)} more`;
  }
  if (c.stars > 0 && r.state !== 'none') r.state = 'closed';
  r.enabled = r.state === 'ok';
  r.confirm = r.enabled && !sell && (e.price >= CONFIRM_PRICE || kind === 'car');
  return r;
}

export function shopModel(c: ShopContext): ShopModel {
  const rows: Record<ShopTab, ShopRow[]> = { buy: [], sell: [] };
  for (const e of c.entries) {
    const r = row(e, c);
    rows[r.tab].push(r);
  }
  const closed = c.stars > 0;
  return {
    title: c.name,
    tabs: shopTabs(c.kind, c.entries),
    rows,
    closed,
    closedText: closed ? '"Get out! I\'m calling the cops!" Closed to wanted customers' : '',
    cashText: money(c.cash),
    loadText: `${c.carried.toFixed(1)} / ${c.limit} kg`,
    load: c.carried > c.limit ? 'over' : c.carried > c.limit * 0.8 ? 'heavy' : 'ok',
  };
}

/** A row's weight as shown ('' when it isn't carried). */
export function weightText(r: ShopRow): string {
  return r.weight === null ? '' : kg(r.weight);
}

/** What the bottom bar asks before a confirmed buy. */
export function confirmText(r: ShopRow): string {
  return `Buy ${r.label} for ${r.priceText}?`;
}

/** The row a number key (0 = key 1 .. 8 = key 9) presses on this tab, or -1. */
export function digitRow(rows: readonly ShopRow[], d: number): number {
  return Number.isInteger(d) && d >= 0 && d < 9 && d < rows.length ? d : -1;
}

/** The screen's own state: the tab, the selected row, the row waiting for a confirm (its id). */
export interface ShopUi {
  tab: ShopTab;
  sel: number;
  confirm: string | null;
}

export function initialUi(m: ShopModel): ShopUi {
  return { tab: m.tabs[0], sel: 0, confirm: null };
}

/** Keep the state valid after the model changed (rows sold out, a tab gone). */
export function fixUi(ui: ShopUi, m: ShopModel): ShopUi {
  const tab = m.tabs.includes(ui.tab) ? ui.tab : m.tabs[0];
  const n = m.rows[tab].length;
  const sel = n ? Math.min(Math.max(0, ui.sel), n - 1) : 0;
  const confirm = ui.confirm && m.rows[tab].some((r) => r.id === ui.confirm && r.enabled) ? ui.confirm : null;
  return tab === ui.tab && sel === ui.sel && confirm === ui.confirm ? ui : { tab, sel, confirm };
}

/** Arrow keys: move the selection (wraps); a pending confirm is dropped. */
export function moveSel(ui: ShopUi, m: ShopModel, d: number): ShopUi {
  const n = m.rows[ui.tab].length;
  if (!n) return ui;
  return { ...ui, sel: (((ui.sel + d) % n) + n) % n, confirm: null };
}

/** Another tab (by id, or a step through the list): selection back to the top. */
export function setTab(ui: ShopUi, m: ShopModel, t: ShopTab | number): ShopUi {
  const i = m.tabs.indexOf(ui.tab);
  const tab = typeof t === 'number' ? m.tabs[(((i + t) % m.tabs.length) + m.tabs.length) % m.tabs.length] : m.tabs.includes(t) ? t : ui.tab;
  return tab === ui.tab ? ui : { tab, sel: 0, confirm: null };
}

export interface PressResult {
  ui: ShopUi;
  /** The row id to buy / sell now (null: nothing yet). */
  buy: string | null;
}

/**
 * A row pressed. `how`: 'key' = Enter or its digit (acts at once), 'tap' = a click or tap (the first one only
 * selects the row, the next acts: nothing is bought by a stray tap). Acting on a row that is off only selects
 * it (its note says why); on a big buy the first act asks to confirm and the next one buys.
 */
export function pressRow(ui: ShopUi, m: ShopModel, i: number, how: 'key' | 'tap'): PressResult {
  const r = m.rows[ui.tab][i];
  if (!r) return { ui, buy: null };
  if (how === 'tap' && ui.sel !== i) return { ui: { ...ui, sel: i, confirm: null }, buy: null };
  const sel = { ...ui, sel: i };
  if (!r.enabled) return { ui: { ...sel, confirm: null }, buy: null };
  if (r.confirm && ui.confirm !== r.id) return { ui: { ...sel, confirm: r.id }, buy: null };
  return { ui: { ...sel, confirm: null }, buy: r.id };
}

/** The confirm's Buy (Enter / its button): buys the row waiting for it. */
export function confirmBuy(ui: ShopUi, m: ShopModel): PressResult {
  const r = m.rows[ui.tab].find((x) => x.id === ui.confirm);
  if (!r || !r.enabled) return { ui: { ...ui, confirm: null }, buy: null };
  return { ui: { ...ui, confirm: null }, buy: r.id };
}

/** Esc / Cancel while a confirm is up: back to the list (the screen stays open). */
export function cancelConfirm(ui: ShopUi): ShopUi {
  return ui.confirm ? { ...ui, confirm: null } : ui;
}
