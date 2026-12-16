import { describe, expect, it } from 'vitest';
import {
  BUYERS, cancelConfirm, CONFIRM_PRICE, confirmBuy, confirmText, digitRow, fixUi, initialUi, KIND_ICON, moveSel, pressRow, rowIcon, setTab,
  shopModel, shopTabs, type ShopContext,
} from '../src/ui/shopModel';
import { ICONS } from '../src/ui/icons';
import { shopEntries, shopGoods, TACKLE_ITEMS, type ShopEntry } from '../src/systems/shop';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { countOf, PACK_LIMIT } from '../src/systems/inventory';
import { weaponIndex } from '../src/player/player';
import type { GameLocation } from '../src/world/locations';

const ctx = (over: Partial<ShopContext> = {}): ShopContext => ({
  kind: 'store', name: 'Quik Mart', entries: shopEntries('store', 'Quik Mart'), cash: 1000, stars: 0, carried: 2, limit: PACK_LIMIT, freeKey: true, ...over,
});
const row = (m: ReturnType<typeof shopModel>, id: string) => [...m.rows.buy, ...m.rows.sell].find((r) => r.id === id)!;

describe('shop screen model', () => {
  it('tabs: Buy where things are on sale, Sell only where the clerk buys', () => {
    expect(shopTabs('store', shopEntries('store', 'x'))).toEqual(['buy']);
    expect(shopTabs('gunstore', shopEntries('gunstore', 'x'))).toEqual(['buy']);
    expect(shopTabs('dealership', shopEntries('dealership', 'x'))).toEqual(['buy']);
    expect(shopTabs('tackle', TACKLE_ITEMS)).toEqual(['buy']);
    const sell: ShopEntry = { id: 'sell:mackerel', label: 'Sell Mackerel x2', price: 40, detail: '$20 each', sell: true };
    expect(shopTabs('pawn', [sell, ...TACKLE_ITEMS])).toEqual(['buy', 'sell']);
    // a pawn shop with nothing of yours to buy still has its Sell tab (empty); the fish market only buys
    expect(shopTabs('pawn', TACKLE_ITEMS)).toEqual(['buy', 'sell']);
    expect(shopTabs('fishmarket', [sell])).toEqual(['sell']);
    expect([...BUYERS].sort()).toEqual(['fishmarket', 'pawn']);
    // sell rows never land on the Buy tab, buy rows never on Sell
    const m = shopModel(ctx({ kind: 'pawn', entries: [sell, ...TACKLE_ITEMS] }));
    expect(m.rows.sell.map((r) => r.id)).toEqual(['sell:mackerel']);
    expect(m.rows.buy.every((r) => !r.id.startsWith('sell:'))).toBe(true);
    expect(row(m, 'sell:mackerel').priceText).toBe('+$40');
    expect(row(m, 'sell:mackerel').dest).toBe('cash');
  });

  it('affordability: a row you cannot pay for is off and says how much more you need', () => {
    const m = shopModel(ctx({ cash: 100 }));
    const med = row(m, 'item:medkit');
    expect(med.price).toBe(250);
    expect(med.state).toBe('poor');
    expect(med.enabled).toBe(false);
    expect(med.note).toBe('Need $150 more');
    const coffee = row(m, 'item:coffee');
    expect(coffee.state).toBe('ok');
    expect(coffee.enabled).toBe(true);
    expect(coffee.dest).toBe('pack');
    // exactly enough is enough
    expect(row(shopModel(ctx({ cash: 250 })), 'item:medkit').enabled).toBe(true);
    // sell rows are never "poor"
    const sell: ShopEntry = { id: 'sell:tuna', label: 'Sell Tuna', price: 900, detail: '', sell: true };
    expect(row(shopModel(ctx({ kind: 'fishmarket', cash: 0, entries: [sell] })), 'sell:tuna').enabled).toBe(true);
  });

  it('where a buy goes: a key, the backpack, or the locker when you cannot carry it', () => {
    const gun = shopEntries('gunstore', 'x');
    const pistol = `w:${weaponIndex('pistol')}`;
    const minigun = `w:${weaponIndex('minigun')}`;
    let m = shopModel(ctx({ kind: 'gunstore', entries: gun, cash: 1e6 }));
    expect(row(m, pistol).dest).toBe('key');
    expect(row(m, pistol).note).toBe('');
    expect(row(m, pistol).weight).toBe(1);
    m = shopModel(ctx({ kind: 'gunstore', entries: gun, cash: 1e6, freeKey: false }));
    expect(row(m, pistol).dest).toBe('locker');
    expect(row(m, pistol).note).toMatch(/All keys taken: goes to your locker/);
    expect(row(m, pistol).enabled).toBe(true); // still for sale: it just goes to the locker
    m = shopModel(ctx({ kind: 'gunstore', entries: gun, cash: 1e6, carried: 30 }));
    expect(row(m, minigun).dest).toBe('locker');
    expect(row(m, minigun).note).toMatch(/Too heavy to carry/);
    expect(row(m, pistol).dest).toBe('key');
    // items: a full backpack sends it to the locker
    m = shopModel(ctx({ carried: PACK_LIMIT - 0.05 }));
    expect(row(m, 'item:repair').dest).toBe('locker');
    expect(row(m, 'item:repair').note).toBe('Backpack full: goes to your locker');
    expect(row(m, 'item:scratcher').dest).toBe('pack');
    // bait counts every worm in the tin
    const t = shopModel(ctx({ kind: 'tackle', entries: TACKLE_ITEMS }));
    expect(row(t, 'bait:worms:10').weight).toBeCloseTo(0.2, 5);
    // cars and outfits are not carried
    const cars = shopModel(ctx({ kind: 'dealership', entries: shopEntries('dealership', 'x'), cash: 1e6 }));
    expect(cars.rows.buy.every((r) => r.dest === 'car' && r.weight === null)).toBe(true);
  });

  it('one rod, one scanner; the outfit you wear is not for sale', () => {
    const owns = (id: string) => id === 'rod';
    const t = shopModel(ctx({ kind: 'tackle', entries: TACKLE_ITEMS, owns }));
    expect(row(t, 'tool:rod').state).toBe('owned');
    expect(row(t, 'tool:rod').enabled).toBe(false);
    expect(row(t, 'bait:lures:5').enabled).toBe(true);
    const outfits: ShopEntry[] = [{ id: 'outfit:charcoal', label: 'Charcoal Suit', price: 600, detail: '' }, { id: 'outfit:street', label: 'Street', price: 90, detail: '' }];
    const b = shopModel(ctx({ kind: 'boutique', entries: outfits, outfit: 'street' }));
    expect(row(b, 'outfit:street').state).toBe('wearing');
    expect(row(b, 'outfit:charcoal').state).toBe('ok');
    expect(row(b, 'outfit:charcoal').dest).toBe('worn');
  });

  it('wanted = closed: every row off and one line says so', () => {
    const m = shopModel(ctx({ stars: 2, cash: 1e6 }));
    expect(m.closed).toBe(true);
    expect(m.closedText).toMatch(/Closed to wanted customers/);
    expect([...m.rows.buy, ...m.rows.sell].every((r) => !r.enabled && r.state === 'closed')).toBe(true);
    // nothing can be bought: a press only selects
    let ui = initialUi(m);
    const r = pressRow(ui, m, 0, 'key');
    expect(r.buy).toBeNull();
    ui = r.ui;
    expect(confirmBuy(ui, m).buy).toBeNull();
    expect(shopModel(ctx({ stars: 0 })).closed).toBe(false);
  });

  it('a confirm step for big buys and every car; small buys go at once', () => {
    const gun = shopModel(ctx({ kind: 'gunstore', entries: shopEntries('gunstore', 'x'), cash: 1e6 }));
    for (const r of gun.rows.buy) expect(r.confirm, r.id).toBe(r.price >= CONFIRM_PRICE);
    const cars = shopModel(ctx({ kind: 'dealership', entries: shopEntries('dealership', 'x'), cash: 1e6 }));
    expect(cars.rows.buy.every((r) => r.confirm)).toBe(true);
    // a row you can't afford never asks
    const poor = shopModel(ctx({ kind: 'dealership', entries: shopEntries('dealership', 'x'), cash: 0 }));
    expect(poor.rows.buy.some((r) => r.confirm)).toBe(false);
    // the flow: Enter on a big one asks, Enter again buys; moving away cancels
    const i = gun.rows.buy.findIndex((r) => r.confirm);
    const big = gun.rows.buy[i];
    let ui = { ...initialUi(gun), sel: i };
    let r = pressRow(ui, gun, i, 'key');
    expect(r.buy).toBeNull();
    expect(r.ui.confirm).toBe(big.id);
    expect(confirmText(big)).toBe(`Buy ${big.label} for ${big.priceText}?`);
    expect(moveSel(r.ui, gun, 1).confirm).toBeNull();
    expect(cancelConfirm(r.ui).confirm).toBeNull();
    ui = r.ui;
    r = pressRow(ui, gun, i, 'key');
    expect(r.buy).toBe(big.id);
    expect(r.ui.confirm).toBeNull();
    // the confirm button does the same
    expect(confirmBuy(pressRow({ ...initialUi(gun), sel: i }, gun, i, 'key').ui, gun).buy).toBe(big.id);
    // a cheap one goes at once
    const j = gun.rows.buy.findIndex((x) => !x.confirm);
    expect(pressRow(initialUi(gun), gun, j, 'key').buy).toBe(gun.rows.buy[j].id);
  });

  it('a tap selects first, the next tap on it acts (no stray buys)', () => {
    const m = shopModel(ctx());
    let ui = initialUi(m);
    let r = pressRow(ui, m, 3, 'tap');
    expect(r.buy).toBeNull();
    expect(r.ui.sel).toBe(3);
    ui = r.ui;
    r = pressRow(ui, m, 3, 'tap');
    expect(r.buy).toBe(m.rows.buy[3].id);
    // out of range: nothing
    expect(pressRow(ui, m, 99, 'tap')).toEqual({ ui, buy: null });
  });

  it('digits 1-9 press the rows of the current tab', () => {
    const m = shopModel(ctx({ kind: 'gunstore', entries: shopEntries('gunstore', 'x') }));
    const rows = m.rows.buy;
    expect(rows.length).toBeGreaterThan(9);
    expect(digitRow(rows, 0)).toBe(0);
    expect(digitRow(rows, 8)).toBe(8);
    expect(digitRow(rows, 9)).toBe(-1); // 1-9 only
    expect(digitRow(rows, -1)).toBe(-1);
    expect(digitRow(rows.slice(0, 3), 4)).toBe(-1);
    // on the Sell tab the digits are the sell rows
    const sell: ShopEntry[] = [{ id: 'sell:a', label: 'A', price: 1, detail: '', sell: true }, { id: 'sell:b', label: 'B', price: 2, detail: '', sell: true }];
    const p = shopModel(ctx({ kind: 'pawn', entries: [...sell, ...TACKLE_ITEMS] }));
    let ui = setTab(initialUi(p), p, 'sell');
    expect(ui.tab).toBe('sell');
    expect(pressRow(ui, p, digitRow(p.rows.sell, 1), 'key').buy).toBe('sell:b');
    // tabs step round and land on the top row
    ui = { ...ui, sel: 1 };
    expect(setTab(ui, p, 1)).toEqual({ tab: 'buy', sel: 0, confirm: null });
    expect(setTab(ui, p, 'sell')).toBe(ui);
  });

  it('nothing to sell: the row is shown but off', () => {
    const none: ShopEntry = { id: 'none', label: 'Nothing to sell', price: 0, detail: 'Bring fish', sell: true };
    const m = shopModel(ctx({ kind: 'fishmarket', entries: [none] }));
    expect(m.tabs).toEqual(['sell']);
    expect(m.rows.sell[0].state).toBe('none');
    expect(m.rows.sell[0].enabled).toBe(false);
    expect(m.rows.sell[0].priceText).toBe('');
    expect(pressRow(initialUi(m), m, 0, 'key').buy).toBeNull();
  });

  it('the state stays valid when rows go (sold everything)', () => {
    const sell: ShopEntry[] = [{ id: 'sell:a', label: 'A', price: 1, detail: '', sell: true }, { id: 'sell:b', label: 'B', price: 2, detail: '', sell: true }];
    const a = shopModel(ctx({ kind: 'pawn', entries: [...sell, ...TACKLE_ITEMS] }));
    const ui = { tab: 'sell' as const, sel: 1, confirm: null };
    const b = shopModel(ctx({ kind: 'pawn', entries: [sell[0], ...TACKLE_ITEMS] }));
    expect(fixUi(ui, b)).toEqual({ tab: 'sell', sel: 0, confirm: null });
    expect(fixUi(ui, a)).toBe(ui);
    const fish = shopModel(ctx({ kind: 'fishmarket', entries: sell }));
    expect(fixUi({ tab: 'buy', sel: 4, confirm: null }, fish)).toEqual({ tab: 'sell', sel: 1, confirm: null });
  });

  it('every row and item kind has a drawn icon', () => {
    for (const k of Object.values(KIND_ICON)) expect(ICONS[k]).toBeDefined();
    const all = [...shopEntries('store', 'x'), ...shopEntries('gunstore', 'x'), ...shopEntries('dealership', 'x'), ...TACKLE_ITEMS];
    for (const e of all) expect(ICONS[rowIcon(e.id)], e.id).toBeDefined();
    expect(rowIcon(`w:${weaponIndex('bat')}`)).toBe('blade');
    expect(rowIcon(`w:${weaponIndex('pistol')}`)).toBe('gun');
    expect(rowIcon('armor')).toBe('shield');
    expect(rowIcon('outfit:street')).toBe('shirt');
    expect(rowIcon('sell:tuna')).toBe('fish');
  });
});

describe('sim.shopBuy (the shop screen buys by row id)', () => {
  const DT = 1 / 60;
  function atShop(sim: Simulation, kind: GameLocation['kind']) {
    const l = sim.locations.find((x) => x.kind === kind)!;
    sim.player.x = l.x;
    sim.player.z = l.z;
    sim.player.y = l.building.base;
    sim.step(emptyInput(), DT);
    sim.step({ ...emptyInput(), talk: true }, DT);
    return l;
  }

  it('buys the row with that id, the same as its number key; unknown ids and a closed shop do nothing', () => {
    const sim = new Simulation(2);
    sim.cash = 5000;
    expect(sim.shopBuy('item:medkit')).toBe(false); // not at a counter
    atShop(sim, 'store');
    expect(sim.shopOpen).toBe(true);
    expect(sim.shopBuy('item:medkit')).toBe(true);
    expect(countOf(sim.player.pack, 'medkit')).toBe(1);
    expect(sim.cash).toBe(5000 - 250);
    expect(sim.shopBuy('w:3')).toBe(false); // not sold in a corner shop
    expect(sim.shopBuy('none')).toBe(false);
    expect(sim.cash).toBe(5000 - 250);
    // the screen's Esc: walked away, nothing more for sale
    sim.closeShop();
    expect(sim.shopOpen).toBe(false);
    expect(sim.shopBuy('item:coffee')).toBe(false);
    expect(sim.cash).toBe(5000 - 250);
  });

  it('wanted: the clerk refuses, nothing changes hands', () => {
    const sim = new Simulation(2);
    sim.cash = 5000;
    atShop(sim, 'store');
    sim.wanted.stars = 1;
    sim.shopBuy('item:coffee');
    expect(sim.cash).toBe(5000);
    expect(countOf(sim.player.pack, 'coffee')).toBe(0);
  });

  it('shopGoods matches what a buy puts in the backpack', () => {
    expect(shopGoods('item:medkit')).toEqual({ id: 'medkit', n: 1 });
    expect(shopGoods('armor')).toEqual({ id: 'armor', n: 1 });
    expect(shopGoods('armor:50')).toEqual({ id: 'armor_worn', n: 1 });
    expect(shopGoods('tool:rod')).toEqual({ id: 'rod', n: 1 });
    expect(shopGoods('bait:worms:10')).toEqual({ id: 'worms', n: 10 });
    expect(shopGoods('bait:lures:5')).toEqual({ id: 'lures', n: 5 });
    expect(shopGoods('w:3')).toBeNull();
    expect(shopGoods('car:sedan')).toBeNull();
  });

  it('T at the gun locker sets the flag the screen reads; closeLocker clears it', () => {
    const sim = new Simulation(41);
    const g = sim.locations.filter((l) => l.kind === 'gunstore')[0];
    const f = g.building.frame;
    sim.player.x = f.ox + f.ux * (f.width / 2 - 1.1) + f.ix * (f.depth * 0.35);
    sim.player.z = f.oz + f.uz * (f.width / 2 - 1.1) + f.iz * (f.depth * 0.35);
    sim.player.y = g.building.base;
    sim.step(emptyInput(), DT);
    sim.step({ ...emptyInput(), talk: true }, DT);
    expect(sim.lockerOpen).toBe(true);
    // the inventory screen opens on the locker: you are standing at the stash
    expect(sim.stashHere()?.kind).toBe('locker');
    sim.closeLocker();
    expect(sim.lockerOpen).toBe(false);
    expect(sim.lockerPick).toBe(-1);
  });
});
