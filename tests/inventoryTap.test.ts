import { describe, expect, it } from 'vitest';
import { dropOp, tapResult, type InvSel } from '../src/systems/inventoryTap';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { gunItem, stashRows } from '../src/systems/inventory';
import { weaponIndex } from '../src/player/player';

const pack = (i: number): InvSel => ({ where: 'pack', i });
const key = (i: number): InvSel => ({ where: 'key', i });
const row = (i: number): InvSel => ({ where: 'stash', i });

describe('inventory taps (pure)', () => {
  it('a tap selects; the same again clears; nothing changes in the game', () => {
    expect(tapResult(null, { w: 'pack', i: 2 }, true)).toEqual({ sel: pack(2), op: null });
    expect(tapResult(pack(2), { w: 'pack', i: 2 }, true)).toEqual({ sel: null, op: null });
    expect(tapResult(pack(2), { w: 'stash', i: 0 }, true)).toEqual({ sel: row(0), op: null });
    expect(tapResult(null, { w: 'key', i: 4, empty: false }, false)).toEqual({ sel: key(4), op: null });
  });

  it('an empty key takes the selection, with a mouse or a finger', () => {
    for (const place of [false, true]) {
      expect(tapResult(pack(1), { w: 'key', i: 3, empty: true }, place)).toEqual({ sel: key(3), op: { op: 'bind', pack: 1, key: 3 } });
      expect(tapResult(row(0), { w: 'key', i: 6, empty: true }, place)).toEqual({ sel: key(6), op: { op: 'bind', row: 0, key: 6 } });
      expect(tapResult(key(1), { w: 'key', i: 6, empty: true }, place)).toEqual({ sel: key(6), op: { op: 'bind', fromKey: 1, key: 6 } });
      // Nothing selected: an empty key does nothing.
      expect(tapResult(null, { w: 'key', i: 6, empty: true }, place)).toEqual({ sel: null, op: null });
    }
  });

  it('tap-tap (touch) puts the selection on a full key; a mouse click just selects that key, as before', () => {
    expect(tapResult(row(2), { w: 'key', i: 1, empty: false }, true)).toEqual({ sel: key(1), op: { op: 'bind', row: 2, key: 1 } });
    expect(tapResult(pack(0), { w: 'key', i: 1, empty: false }, true)).toEqual({ sel: key(1), op: { op: 'bind', pack: 0, key: 1 } });
    expect(tapResult(row(2), { w: 'key', i: 1, empty: false }, false)).toEqual({ sel: key(1), op: null });
    // Key to key with a tap selects (swapping is a drag).
    expect(tapResult(key(0), { w: 'key', i: 1, empty: false }, true)).toEqual({ sel: key(1), op: null });
  });

  it("tap-tap onto a column's background moves it there; a mouse click on it does nothing", () => {
    expect(tapResult(key(4), { w: 'stashArea' }, true)).toEqual({ sel: null, op: { op: 'store', key: 4 } });
    expect(tapResult(pack(3), { w: 'stashArea' }, true)).toEqual({ sel: null, op: { op: 'store', pack: 3 } });
    expect(tapResult(row(1), { w: 'packArea' }, true)).toEqual({ sel: null, op: { op: 'take', row: 1 } });
    expect(tapResult(key(5), { w: 'packArea' }, true)).toEqual({ sel: null, op: { op: 'unbind', key: 5 } });
    // Already there: nothing happens and the selection stays.
    expect(tapResult(pack(3), { w: 'packArea' }, true)).toEqual({ sel: pack(3), op: null });
    expect(tapResult(row(1), { w: 'stashArea' }, true)).toEqual({ sel: row(1), op: null });
    expect(tapResult(key(4), { w: 'stashArea' }, false)).toEqual({ sel: key(4), op: null });
    expect(tapResult(null, { w: 'stashArea' }, true)).toEqual({ sel: null, op: null });
  });

  it('drops: onto a key binds (key to key swaps), onto a column or a cell in it moves there', () => {
    expect(dropOp({ where: 'key', i: 0 }, { w: 'key', i: 2, empty: false })).toEqual({ op: 'bind', fromKey: 0, key: 2 });
    expect(dropOp({ where: 'key', i: 2 }, { w: 'key', i: 2 })).toBeNull();
    expect(dropOp({ where: 'stash', i: 0 }, { w: 'pack', i: 4 })).toEqual({ op: 'take', row: 0 });
    expect(dropOp({ where: 'pack', i: 1 }, { w: 'stash', i: 0 })).toEqual({ op: 'store', pack: 1 });
    expect(dropOp({ where: 'key', i: 3 }, { w: 'stashArea' })).toEqual({ op: 'store', key: 3 });
    expect(dropOp({ where: 'pack', i: 1 }, { w: 'packArea' })).toBeNull();
  });
});

describe('inventory taps against the sim: the gun locker with no keyboard', () => {
  it('locker gun onto a key and back, an item into the locker and back', () => {
    const sim = new Simulation(41);
    const p = sim.player;
    const g = sim.locations.filter((l) => l.kind === 'gunstore')[0];
    const f = g.building.frame;
    p.x = f.ox + f.ux * (f.width / 2 - 1.1) + f.ix * (f.depth * 0.35);
    p.z = f.oz + f.uz * (f.width / 2 - 1.1) + f.iz * (f.depth * 0.35);
    p.y = g.building.base;
    p.locker.push(weaponIndex('shotgun'));
    sim.step(emptyInput(), 1 / 60);
    const here = sim.stashHere();
    expect(here?.kind).toBe('locker');
    const run = (r: ReturnType<typeof tapResult>) => {
      if (r.op) expect(sim.inventoryOp(r.op)).toBe(true);
      return r.sel;
    };
    // Tap the shotgun in the locker, then key 5 (empty).
    const shot = stashRows(here!.stash).findIndex((r) => r.id === gunItem(weaponIndex('shotgun')));
    let sel = run(tapResult(null, { w: 'stash', i: shot }, true));
    sel = run(tapResult(sel, { w: 'key', i: 4, empty: p.slots[4] < 0 && !p.keyItems[4] }, true));
    expect(p.slots[4]).toBe(weaponIndex('shotgun'));
    expect(p.locker).not.toContain(weaponIndex('shotgun'));
    // It's selected on its key: tap the locker's column to put it back.
    expect(sel).toEqual(key(4));
    sel = run(tapResult(sel, { w: 'stashArea' }, true));
    expect(p.slots[4]).toBe(-1);
    expect(p.locker).toContain(weaponIndex('shotgun'));
    // An item: food into the locker and back into the backpack.
    p.pack.push({ id: 'hotdog', n: 2 });
    const bi = p.pack.findIndex((s) => s.id === 'hotdog');
    sel = run(tapResult(null, { w: 'pack', i: bi }, true));
    sel = run(tapResult(sel, { w: 'stashArea' }, true));
    expect(p.pack.some((s) => s.id === 'hotdog')).toBe(false);
    const ri = stashRows(here!.stash).findIndex((r) => r.id === 'hotdog');
    expect(ri).toBeGreaterThanOrEqual(0);
    sel = run(tapResult(null, { w: 'stash', i: ri }, true));
    run(tapResult(sel, { w: 'packArea' }, true));
    expect(p.pack.find((s) => s.id === 'hotdog')?.n).toBe(2);
  });
});
