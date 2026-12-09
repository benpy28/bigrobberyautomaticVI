import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import {
  carriedCount, confiscateCarried, createPlayer, giveGun, migrateGuns, ownedCount, selectSlot, selectWeapon, SLOT_COUNT,
  stashSlot, takeFromLocker, weaponIndex, WEAPONS,
} from '../src/player/player';

const DT = 1 / 60;
const W = (id: Parameters<typeof weaponIndex>[0]) => weaponIndex(id);

describe('weapon slots', () => {
  it('a new player: nine keys, the pistol on key 2, holstered', () => {
    const p = createPlayer(0, 0);
    expect(p.slots).toHaveLength(SLOT_COUNT);
    expect(p.slots[1]).toBe(W('pistol'));
    expect(carriedCount(p)).toBe(1);
    expect(p.weapon).toBe(W('fists'));
  });

  it('new guns fill keys 2..9, then key 1, then the locker', () => {
    const p = createPlayer(0, 0);
    const got: number[] = [];
    for (let i = 0; i < 9; i++) got.push(giveGun(p, W('smg')));
    expect(got).toEqual([2, 3, 4, 5, 6, 7, 8, 0, -1]);
    expect(p.locker).toEqual([W('smg')]);
    expect(ownedCount(p, W('smg'))).toBe(9);
  });

  it('a key draws its gun; the same key again, or an empty key, holsters', () => {
    const p = createPlayer(0, 0);
    p.slots[4] = W('rifle');
    expect(selectSlot(p, 4)).toBe(true);
    expect(p.weapon).toBe(W('rifle'));
    expect(selectSlot(p, 4)).toBe(true);
    expect(p.weapon).toBe(W('fists'));
    selectSlot(p, 1);
    expect(p.weapon).toBe(W('pistol'));
    selectSlot(p, 7);
    expect(p.weapon).toBe(W('fists'));
  });

  it('Q cycles fists, then each filled key in order', () => {
    const p = createPlayer(0, 0);
    p.slots[0] = W('knife');
    p.slots[6] = W('shotgun');
    const seen: string[] = [];
    for (let i = 0; i < 5; i++) {
      selectWeapon(p, -2);
      seen.push(WEAPONS[p.weapon].id);
    }
    expect(seen).toEqual(['knife', 'pistol', 'shotgun', 'fists', 'knife']);
  });

  it('stash and take back: the drawn gun is holstered when it goes away', () => {
    const p = createPlayer(0, 0);
    selectSlot(p, 1);
    expect(stashSlot(p, 1)).toBe(W('pistol'));
    expect(p.weapon).toBe(W('fists'));
    expect(takeFromLocker(p, 0, 8)).toBe(true);
    expect(p.slots[8]).toBe(W('pistol'));
    expect(p.locker).toEqual([]);
  });

  it('arrest takes every carried gun, never the locker', () => {
    const p = createPlayer(0, 0);
    p.slots[3] = W('smg');
    p.locker.push(W('lmg'), W('lmg'));
    selectSlot(p, 3);
    expect(confiscateCarried(p).sort()).toEqual([W('pistol'), W('smg')].sort());
    expect(carriedCount(p)).toBe(0);
    expect(p.weapon).toBe(W('fists'));
    expect(p.locker).toEqual([W('lmg'), W('lmg')]);
  });
});

describe('old saves', () => {
  it('owned / carried flags become slots and a locker', () => {
    const owned = WEAPONS.map((w) => ['fists', 'pistol', 'smg', 'rifle', 'lmg', 'sniper', 'knife'].includes(w.id));
    const carried = WEAPONS.map((w) => ['fists', 'pistol', 'rifle', 'knife'].includes(w.id));
    const { slots, locker } = migrateGuns(owned, carried);
    // Carried guns go on keys 2.. in catalogue order (knife, pistol, rifle); the rest into the locker.
    expect(slots).toEqual([-1, W('knife'), W('pistol'), W('rifle'), -1, -1, -1, -1, -1]);
    expect(locker.sort()).toEqual([W('smg'), W('lmg'), W('sniper')].sort());
  });

  it('a save with no carried list carries what it can', () => {
    const owned = WEAPONS.map(() => true);
    const { slots, locker } = migrateGuns(owned, undefined);
    expect(slots.every((g) => g >= 0)).toBe(true);
    expect(slots.length + locker.length).toBe(WEAPONS.length - 1); // everything but fists
  });

  it('loading an old-format save in the game', () => {
    const a = new Simulation(3);
    const save = JSON.parse(JSON.stringify(a.exportSave()));
    delete save.slots;
    delete save.locker;
    save.owned = WEAPONS.map((w) => ['fists', 'pistol', 'smg', 'lmg'].includes(w.id));
    save.carried = WEAPONS.map((w) => ['fists', 'smg'].includes(w.id));
    const b = new Simulation(3);
    b.importSave(save);
    expect(b.player.slots[1]).toBe(W('smg'));
    expect(b.player.locker.sort()).toEqual([W('pistol'), W('lmg')].sort());
    expect(b.player.weapon).toBe(W('fists'));
  });

  it('a new save round-trips slots and the locker exactly', () => {
    const a = new Simulation(3);
    a.player.slots[6] = W('shotgun');
    a.player.locker.push(W('smg'), W('smg'));
    a.step(emptyInput(), DT);
    const b = new Simulation(3);
    b.importSave(JSON.parse(JSON.stringify(a.exportSave())));
    expect(b.player.slots).toEqual(a.player.slots);
    expect(b.player.locker).toEqual(a.player.locker);
  });
});
