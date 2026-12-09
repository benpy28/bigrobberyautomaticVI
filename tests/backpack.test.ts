import { describe, expect, it } from 'vitest';
import { emptyInput, InputFrame } from '../src/core/input';
import { Simulation } from '../src/game/simulation';
import type { GameLocation } from '../src/world/locations';
import type { ShopEntry } from '../src/systems/shop';
import { createPlayer, weaponIndex, WEAPONS } from '../src/player/player';
import {
  addToPack, allItems, bindFromPack, canCarry, carriedWeight, confiscateGuns, countOf, gunItem, itemSpec, keyContent, PACK_LIMIT,
  stackAdd, stashAdd, stashRows, storeFromKey, storeFromPack, swapKeys, takeFromStash, unbindKey, type Stash,
} from '../src/systems/inventory';
import { sellPrice } from '../src/systems/fishing';

const DT = 1 / 60;
const W = (id: Parameters<typeof weaponIndex>[0]) => weaponIndex(id);

describe('the item model', () => {
  it('every item has a kind, a weight, a stack size and a use', () => {
    const items = allItems();
    for (const s of items) {
      expect(s.weight).toBeGreaterThanOrEqual(0);
      expect(s.stack).toBeGreaterThanOrEqual(1);
      expect(s.label.length).toBeGreaterThan(0);
    }
    // Guns, fish, valuables, food, the kits, armour, the rod and bait are all in it.
    for (const id of ['gun:pistol', 'gun:minigun', 'trout', 'gold_ring', 'boot', 'sandwich', 'coffee', 'medkit', 'armor', 'armor_worn', 'disguise', 'rod', 'worms', 'lures', 'scanner', 'repair', 'nitro', 'scratcher', 'cigars', 'adrenaline']) {
      expect(itemSpec(id), id).not.toBeNull();
    }
    expect(itemSpec('gun:pistol')!.stack).toBe(1); // guns never stack
    expect(itemSpec('sandwich')!.use).toBe('eat');
    expect(itemSpec('coffee')!.use).toBe('drink');
    expect(itemSpec('medkit')!.use).toBe('heal');
    expect(itemSpec('armor')!.use).toBe('wear');
    expect(itemSpec('trout')!.kind).toBe('fish');
    expect(itemSpec('gold_ring')!.kind).toBe('valuable');
  });

  it('stacks fill up to their size, then start a new one', () => {
    const list: { id: string; n: number }[] = [];
    stackAdd(list, 'worms', 60);
    expect(list).toEqual([{ id: 'worms', n: 50 }, { id: 'worms', n: 10 }]);
    stackAdd(list, 'worms', 45);
    expect(list).toEqual([{ id: 'worms', n: 50 }, { id: 'worms', n: 50 }, { id: 'worms', n: 5 }]);
    expect(countOf(list, 'worms')).toBe(105);
  });

  it('duplicates stay separate: two pistols are two guns; guns go on keys, never in the backpack', () => {
    const p = createPlayer(0, 0);
    expect(addToPack(p, gunItem(W('pistol')))).toBe(false);
    expect(p.pack).toEqual([]);
    const s: Stash = { guns: [], items: [] };
    stashAdd(s, 'gun:pistol', 2);
    expect(s.guns).toEqual([W('pistol'), W('pistol')]);
    expect(stashRows(s)).toEqual([{ id: 'gun:pistol', n: 1 }, { id: 'gun:pistol', n: 1 }]);
  });
});

describe('the backpack', () => {
  it('weighs the backpack and the guns on your keys', () => {
    const p = createPlayer(0, 0); // the pistol on key 2
    expect(carriedWeight(p)).toBeCloseTo(itemSpec('gun:pistol')!.weight);
    addToPack(p, 'medkit', 2);
    p.slots[5] = W('lmg');
    expect(carriedWeight(p)).toBeCloseTo(itemSpec('gun:pistol')!.weight + 2 * itemSpec('medkit')!.weight + itemSpec('gun:lmg')!.weight);
  });

  it('over the limit nothing more goes in', () => {
    const p = createPlayer(0, 0);
    p.slots[2] = W('minigun');
    p.slots[3] = W('sniper');
    p.slots[4] = W('lmg'); // 1 + 18 + 13 + 10 = 42 kg > 40
    expect(carriedWeight(p)).toBeGreaterThan(PACK_LIMIT);
    expect(canCarry(p, 'protein')).toBe(false);
    expect(addToPack(p, 'protein')).toBe(false);
    expect(p.pack).toEqual([]);
    p.slots[4] = -1;
    expect(addToPack(p, 'repair', 2)).toBe(true); // 32 + 6
    expect(addToPack(p, 'armor')).toBe(false); // +4 would be 42
  });

  it('keys hold any item: an item key points at the backpack, a gun key holds the gun', () => {
    const p = createPlayer(0, 0); // the pistol on key 2
    addToPack(p, 'sandwich', 3);
    addToPack(p, 'medkit');
    expect(bindFromPack(p, 0, 4)).toBe(true);
    expect(keyContent(p, 4)).toEqual({ item: 'sandwich', n: 3 });
    expect(keyContent(p, 1)).toEqual({ gun: W('pistol') });
    expect(p.pack.length).toBe(2); // the sandwiches stay in the backpack
    // Onto another key: it moves (one key per item).
    expect(bindFromPack(p, 0, 7)).toBe(true);
    expect(p.keyItems[4]).toBe(null);
    expect(p.keyItems[7]).toBe('sandwich');
    // An item onto the pistol's key: the pistol moves to a free key (key 3).
    expect(bindFromPack(p, 1, 1)).toBe(true);
    expect(p.keyItems[1]).toBe('medkit');
    expect(p.slots[2]).toBe(W('pistol'));
    // Swap keys; an item comes off a key (still in the backpack), a gun can't (it needs a key or a stash).
    expect(swapKeys(p, 2, 8)).toBe(true);
    expect(p.slots[8]).toBe(W('pistol'));
    expect(unbindKey(p, 7)).toBe(true);
    expect(countOf(p.pack, 'sandwich')).toBe(3);
    expect(unbindKey(p, 8)).toBe(false);
    // All keys taken by guns: an item can't push one off.
    p.slots.fill(W('knife'));
    p.keyItems.fill(null);
    expect(bindFromPack(p, 0, 0)).toBe(false);
  });

  it('putting a drawn gun away holsters it', () => {
    const p = createPlayer(0, 0);
    p.weapon = W('pistol');
    storeFromKey(p, { guns: [], items: [] }, 1);
    expect(p.weapon).toBe(W('fists'));
  });

  it('arrest takes every gun you carry, nothing else', () => {
    const p = createPlayer(0, 0);
    p.slots[5] = W('smg');
    addToPack(p, 'trout', 2);
    const taken = confiscateGuns(p);
    expect(taken.sort()).toEqual([W('pistol'), W('smg')].sort());
    expect(p.slots.every((g) => g < 0)).toBe(true);
    expect(p.pack).toEqual([{ id: 'trout', n: 2 }]);
  });
});

describe('stashes', () => {
  it('store and take: guns one by one, stacks whole, duplicates kept', () => {
    const p = createPlayer(0, 0);
    const s: Stash = { guns: [W('pistol')], items: [] };
    addToPack(p, 'worms', 20);
    expect(storeFromPack(p, s, 0)).toEqual({ id: 'worms', n: 20 });
    expect(storeFromKey(p, s, 1)).toEqual({ id: 'gun:pistol', n: 1 });
    expect(s.guns).toEqual([W('pistol'), W('pistol')]);
    expect(stashRows(s)).toEqual([{ id: 'gun:pistol', n: 1 }, { id: 'gun:pistol', n: 1 }, { id: 'worms', n: 20 }]);
    // Row 2 (the worms) back into the backpack, a pistol straight onto key 9.
    expect(takeFromStash(p, s, 2)).toBe(20);
    expect(takeFromStash(p, s, 0, 8)).toBe(1);
    expect(p.slots[8]).toBe(W('pistol'));
    expect(s.guns).toEqual([W('pistol')]);
  });

  it('taking from a stash stops at the weight limit (as many as fit)', () => {
    const p = createPlayer(0, 0);
    p.slots[2] = W('minigun');
    p.slots[3] = W('sniper'); // 32 kg
    const s: Stash = { guns: [W('lmg')], items: [{ id: 'repair', n: 5 }] };
    expect(takeFromStash(p, s, 0)).toBe(0); // the LMG (10 kg) won't fit
    expect(takeFromStash(p, s, 1)).toBe(2); // two 3 kg kits do
    expect(s.items).toEqual([{ id: 'repair', n: 3 }]);
  });
});

/** Stand by the locker inside a gun store. */
function inGunStore(sim: Simulation, which = 0) {
  const g = sim.locations.filter((l) => l.kind === 'gunstore')[which];
  const f = g.building.frame;
  sim.player.x = f.ox + f.ux * (f.width / 2 - 1.1) + f.ix * (f.depth * 0.35);
  sim.player.z = f.oz + f.uz * (f.width / 2 - 1.1) + f.iz * (f.depth * 0.35);
  sim.player.y = g.building.base;
  sim.step(emptyInput(), DT);
}

type Priv = { buy(e: ShopEntry, l: GameLocation): void; sellEntries(b: 'pawn' | 'fishmonger'): ShopEntry[] };

describe('in the game', () => {
  function atStore(sim: Simulation, kind: GameLocation['kind']) {
    const l = sim.locations.find((x) => x.kind === kind)!;
    sim.player.x = l.x;
    sim.player.z = l.z;
    sim.cash = 5000;
    sim.step(emptyInput(), DT);
    sim.step({ ...emptyInput(), talk: true }, DT);
    return l;
  }
  const buyId = (sim: Simulation, id: string) => {
    for (let page = 0; page < 4; page++) {
      const i = sim.shopPageEntries().entries.findIndex((e) => e.id === id);
      if (i >= 0) return sim.step({ ...emptyInput(), digit: i }, DT);
      sim.step({ ...emptyInput(), cycleWeapon: true }, DT);
    }
    throw new Error(`${id} not for sale here`);
  };

  it('a shop buy goes into the backpack; full, it goes to the locker and the prompt says so', () => {
    const sim = new Simulation(2);
    atStore(sim, 'store');
    buyId(sim, 'item:medkit');
    expect(countOf(sim.player.pack, 'medkit')).toBe(1);
    expect(sim.player.health).toBe(100); // nothing used yet
    // Load up past the limit: the next buy goes to the locker stash.
    sim.player.slots[2] = W('minigun');
    sim.player.slots[3] = W('sniper');
    sim.player.slots[4] = W('lmg');
    const cash = sim.cash;
    buyId(sim, 'item:repair');
    expect(sim.cash).toBe(cash - 350);
    expect(countOf(sim.player.pack, 'repair')).toBe(0);
    expect(countOf(sim.player.lockerItems, 'repair')).toBe(1);
    expect(sim.invNote?.text).toMatch(/backpack full/);
  });

  it('bait and the rod from the tackle shop; armour from the gun store goes on when you use it', () => {
    const sim = new Simulation(2);
    atStore(sim, 'tackle');
    buyId(sim, 'tool:rod');
    buyId(sim, 'bait:worms:10');
    expect(countOf(sim.player.pack, 'rod')).toBe(1);
    expect(countOf(sim.player.pack, 'worms')).toBe(10);
    const cash = sim.cash;
    buyId(sim, 'tool:rod'); // one is enough
    expect(sim.cash).toBe(cash);
    const g = atStore(sim, 'gunstore');
    expect(g.kind).toBe('gunstore');
    buyId(sim, 'armor');
    expect(sim.player.armor).toBe(0);
    const i = sim.player.pack.findIndex((s) => s.id === 'armor');
    expect(sim.inventoryOp({ op: 'use', pack: i })).toBe(true);
    expect(sim.player.armor).toBe(100);
    expect(countOf(sim.player.pack, 'armor')).toBe(0);
  });

  it('eat from the hotbar: the key uses one, and the gun keys still draw', () => {
    const sim = new Simulation(5);
    sim.peds = [];
    const p = sim.player;
    p.pack = [{ id: 'sandwich', n: 2 }];
    expect(sim.inventoryOp({ op: 'bind', pack: 0, key: 3 })).toBe(true);
    p.hunger = 20;
    sim.step({ ...emptyInput(), digit: 3 }, DT);
    expect(p.hunger).toBeGreaterThan(70);
    expect(countOf(p.pack, 'sandwich')).toBe(1);
    expect(WEAPONS[p.weapon].id).toBe('fists'); // eating draws nothing
    sim.step({ ...emptyInput(), digit: 3 }, DT);
    expect(countOf(p.pack, 'sandwich')).toBe(0);
    expect(p.keyItems[3]).toBe(null); // all gone: the key is free again
    sim.step({ ...emptyInput(), digit: 1 }, DT);
    expect(WEAPONS[p.weapon].id).toBe('pistol');
    // Q cycles guns and fists only.
    p.pack = [{ id: 'coffee', n: 1 }];
    sim.inventoryOp({ op: 'bind', pack: 0, key: 0 });
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      sim.step({ ...emptyInput(), cycleWeapon: true }, DT);
      seen.push(WEAPONS[p.weapon].id);
    }
    expect(seen).toEqual(['fists', 'pistol', 'fists']);
    expect(countOf(p.pack, 'coffee')).toBe(1);
  });

  it('a first aid kit is kept when you are not hurt; used when you are', () => {
    const sim = new Simulation(5);
    const p = sim.player;
    p.pack = [{ id: 'medkit', n: 1 }];
    expect(sim.useFromPack('medkit')).toBe(false);
    expect(countOf(p.pack, 'medkit')).toBe(1);
    p.health = 30;
    expect(sim.useFromPack('medkit')).toBe(true);
    expect(p.health).toBe(100);
  });

  it('a catch goes into the backpack; too heavy and you let it go', () => {
    const sim = new Simulation(4);
    sim.peds = [];
    const p = sim.player;
    let ok = false;
    for (const w of sim.city.water) {
      if (w.kind !== 'canal' || ok) continue;
      const cx = (w.box.minX + w.box.maxX) / 2;
      const cz = (w.box.minZ + w.box.maxZ) / 2;
      if (!sim.city.waterAt(cx, cz) || sim.city.isBridge(cx, cz)) continue;
      for (let z = cz; z < cz + 40 && !ok; z += 0.5) {
        if (sim.city.waterLevelAt(cx, z) === null) {
          p.x = cx;
          p.z = z + 1.2;
          p.y = sim.city.groundHeight(cx, z + 1.2);
          ok = true;
        }
      }
    }
    expect(ok).toBe(true);
    const fish = (heavy: boolean) => {
      p.pack = [{ id: 'rod', n: 1 }, { id: 'worms', n: 10 }];
      p.slots[2] = heavy ? W('minigun') : -1;
      p.slots[3] = heavy ? W('sniper') : -1;
      p.slots[4] = heavy ? W('lmg') : -1;
      const hold = (secs: number, extra: Partial<InputFrame> = {}) => {
        for (let i = 0; i < secs * 60; i++) {
          p.heading = Math.PI;
          sim.step({ ...emptyInput(), cameraYaw: Math.PI, ...extra }, DT);
        }
      };
      hold(1, { rob: true });
      let t = 0;
      while (sim.fishing?.phase === 'wait' && t++ < 60 * 30) hold(1 / 60);
      expect(sim.fishing?.phase).toBe('bite');
      sim.step({ ...emptyInput(), rob: true }, DT);
      return p.pack.filter((s) => s.id !== 'rod' && s.id !== 'worms');
    };
    expect(fish(false).length).toBe(1);
    expect(fish(true)).toEqual([]);
    expect(sim.invNote?.text).toMatch(/backpack full/);
  });

  it('selling at a pawn shop reads the backpack', () => {
    const sim = new Simulation(6);
    const p = sim.player;
    p.pack = [{ id: 'seabass', n: 2 }, { id: 'sandwich', n: 1 }, { id: 'gold_ring', n: 1 }];
    const pawn = sim.locations.find((l) => l.kind === 'pawn')!;
    p.x = pawn.x;
    p.z = pawn.z;
    sim.step(emptyInput(), DT);
    const priv = sim as unknown as Priv;
    const rows = priv.sellEntries('pawn');
    expect(rows.map((r) => r.id).sort()).toEqual(['sell:gold_ring', 'sell:seabass']); // food isn't bought
    const cash = sim.cash;
    for (const r of rows) priv.buy(r, pawn);
    expect(sim.cash).toBe(cash + 2 * sellPrice('seabass', 'pawn') + sellPrice('gold_ring', 'pawn'));
    expect(p.pack).toEqual([{ id: 'sandwich', n: 1 }]);
  });

  it('a gun too heavy to carry stays on the ground, and the prompt says so', () => {
    const sim = new Simulation(5);
    const p = sim.player;
    p.slots[2] = W('minigun');
    p.slots[3] = W('sniper');
    p.slots[4] = W('lmg');
    const pk = sim.dropWeapon(p.x, p.z, 'rifle')!;
    sim.step(emptyInput(), DT);
    expect(pk.taken).toBe(0);
    expect(sim.invNote?.text).toMatch(/Too heavy to pick up the Assault Rifle/);
    // Lighter: onto a free key.
    p.slots[2] = -1;
    sim.step(emptyInput(), DT);
    expect(p.slots[2]).toBe(W('rifle'));
  });

  it('the locker stash takes anything, and it is the same in every gun store', () => {
    const sim = new Simulation(41);
    const p = sim.player;
    p.pack = [{ id: 'trout', n: 3 }];
    inGunStore(sim, 0);
    expect(sim.stashHere()?.kind).toBe('locker');
    expect(sim.inventoryOp({ op: 'store', pack: 0 })).toBe(true);
    expect(sim.inventoryOp({ op: 'store', key: 1 })).toBe(true); // the pistol
    expect(p.lockerItems).toEqual([{ id: 'trout', n: 3 }]);
    expect(p.locker).toEqual([W('pistol')]);
    inGunStore(sim, 1);
    expect(sim.inventoryOp({ op: 'take', row: 1 })).toBe(true); // the trout
    expect(sim.inventoryOp({ op: 'bind', row: 0, key: 6 })).toBe(true); // the pistol onto key 7
    expect(p.slots[6]).toBe(W('pistol'));
    expect(countOf(p.pack, 'trout')).toBe(3);
    // Out in the street there's no stash.
    p.x += 200;
    sim.step(emptyInput(), DT);
    expect(sim.inventoryOp({ op: 'store', pack: 0 })).toBe(false);
  });

  it('drop a gun: it lands at your feet and is not picked straight back up; a dropped item is gone', () => {
    const sim = new Simulation(5);
    sim.peds = [];
    const p = sim.player;
    p.pack = [{ id: 'cigars', n: 3 }];
    expect(sim.inventoryOp({ op: 'drop', key: 1 })).toBe(true); // the pistol
    expect(p.slots[1]).toBe(-1);
    const pk = sim.pickups.find((x) => x.kind === 'weapon' && x.weapon === W('pistol'))!;
    expect(pk).toBeTruthy();
    for (let i = 0; i < 30; i++) sim.step(emptyInput(), DT);
    expect(pk.taken).toBe(0); // still there
    expect(sim.inventoryOp({ op: 'drop', pack: 0 })).toBe(true);
    expect(p.pack).toEqual([]);
  });

  it('a gun from the locker menu onto an item key: the item comes off the key, stays in the backpack', () => {
    const sim = new Simulation(41);
    const p = sim.player;
    p.pack = [{ id: 'coffee', n: 1 }];
    p.keyItems[4] = 'coffee';
    p.locker.push(W('smg'));
    inGunStore(sim);
    sim.step({ ...emptyInput(), talk: true }, DT);
    sim.step({ ...emptyInput(), digit: 4 }, DT);
    expect(p.slots[4]).toBe(W('smg'));
    expect(p.keyItems[4]).toBe(null);
    expect(countOf(p.pack, 'coffee')).toBe(1);
  });

  it('a home you own has a stash too', () => {
    const sim = new Simulation(7);
    const b = sim.homeListings()[0].building;
    sim.homes.add(b);
    const p = sim.player;
    const bed = sim.bedOf(b);
    p.x = bed.x;
    p.z = bed.z;
    p.y = sim.city.buildings[b].base;
    sim.step(emptyInput(), DT);
    expect(sim.stashHere()?.kind).toBe('home');
    p.pack = [{ id: 'gold_ring', n: 1 }];
    expect(sim.inventoryOp({ op: 'store', pack: 0 })).toBe(true);
    expect(p.home.items).toEqual([{ id: 'gold_ring', n: 1 }]);
    // Saved and loaded.
    const c = new Simulation(7);
    c.importSave(JSON.parse(JSON.stringify(sim.exportSave())));
    expect(c.player.home.items).toEqual([{ id: 'gold_ring', n: 1 }]);
  });

  it('arrested: carried guns go, the rest of the backpack stays; killed: you keep it all', () => {
    const sim = new Simulation(41);
    sim.player.pack = [{ id: 'trout', n: 2 }, { id: 'medkit', n: 1 }];
    sim.player.slots[4] = W('smg');
    sim.player.keyItems[5] = 'medkit';
    sim.death = { kind: 'cuffed', timer: 0.01 };
    for (let i = 0; i < 10; i++) sim.step(emptyInput(), DT);
    let q = sim.player;
    expect(q.slots).not.toContain(W('smg'));
    expect(countOf(q.pack, 'trout')).toBe(2);
    expect(q.keyItems[5]).toBe('medkit');
    q.slots[3] = W('shotgun');
    sim.death = { kind: 'flatlined', timer: 0.01 };
    for (let i = 0; i < 10; i++) sim.step(emptyInput(), DT);
    q = sim.player;
    expect(q.slots[3]).toBe(W('shotgun'));
    expect(countOf(q.pack, 'medkit')).toBe(1);
  });
});

describe('saves', () => {
  it('an old save (slots, locker, scanner / rod / bait flags, the fishing bag) loads with everything in place', () => {
    const a = new Simulation(3);
    const save = JSON.parse(JSON.stringify(a.exportSave()));
    for (const k of ['pack', 'keyItems', 'lockerItems', 'home']) delete save[k];
    save.slots = [-1, W('pistol'), W('smg'), -1, -1, -1, -1, -1, -1];
    save.locker = [W('rifle'), W('rifle')];
    save.scanner = true;
    save.rod = true;
    save.worms = 12;
    save.lures = 3;
    save.bag = { trout: 2, gold_ring: 1 };
    const b = new Simulation(3);
    b.importSave(save);
    const p = b.player;
    expect(p.slots.slice(0, 3)).toEqual([-1, W('pistol'), W('smg')]);
    expect(p.locker).toEqual([W('rifle'), W('rifle')]);
    for (const [id, n] of [['scanner', 1], ['rod', 1], ['worms', 12], ['lures', 3], ['trout', 2], ['gold_ring', 1]] as const) {
      expect(countOf(p.pack, id), id).toBe(n);
    }
    expect(p.keyItems.every((k) => k === null)).toBe(true);
    // And the old fields are still written for older builds.
    const again = b.exportSave();
    expect(again.scanner).toBe(true);
    expect(again.rod).toBe(true);
    expect(again.worms).toBe(12);
    expect(again.bag).toEqual({ trout: 2, gold_ring: 1 });
  });

  it('a new save round-trips the backpack, item keys and both stashes', () => {
    const a = new Simulation(3);
    const p = a.player;
    p.pack = [{ id: 'sandwich', n: 4 }, { id: 'trout', n: 1 }];
    p.keyItems[6] = 'sandwich';
    p.lockerItems = [{ id: 'armor', n: 1 }];
    p.home = { guns: [W('sniper')], items: [{ id: 'lures', n: 9 }] };
    const b = new Simulation(3);
    b.importSave(JSON.parse(JSON.stringify(a.exportSave())));
    expect(b.player.pack).toEqual(p.pack);
    expect(b.player.keyItems).toEqual(p.keyItems);
    expect(b.player.lockerItems).toEqual(p.lockerItems);
    expect(b.player.home).toEqual(p.home);
  });
});
