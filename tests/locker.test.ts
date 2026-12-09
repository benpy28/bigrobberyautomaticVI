import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { carries, ownedCount, weaponIndex, WEAPONS } from '../src/player/player';

const DT = 1 / 60;

function atLocker(sim: Simulation, which = 0) {
  const g = sim.locations.filter((l) => l.kind === 'gunstore')[which];
  const f = g.building.frame;
  sim.player.x = f.ox + f.ux * (f.width / 2 - 1.1) + f.ix * (f.depth * 0.35);
  sim.player.z = f.oz + f.uz * (f.width / 2 - 1.1) + f.iz * (f.depth * 0.35);
  sim.player.y = g.building.base;
  sim.step(emptyInput(), DT);
}

const key = (k: number) => ({ ...emptyInput(), digit: k - 1 }); // weapon key 1..9
const pick = { ...emptyInput(), cycleWeapon: true };

describe('gun locker', () => {
  it('pick a gun in the locker, press a number: it goes on that key', () => {
    const sim = new Simulation(41);
    const p = sim.player;
    for (const w of ['smg', 'shotgun', 'rifle'] as const) p.locker.push(weaponIndex(w));
    atLocker(sim);
    expect(sim.nearLocker()).toBe(true);
    sim.step({ ...emptyInput(), talk: true }, DT);
    expect(sim.lockerOpen).toBe(true);
    expect(sim.lockerPick).toBe(0); // the smg is picked first
    sim.step(key(5), DT);
    expect(p.slots[4]).toBe(weaponIndex('smg'));
    expect(p.locker).toEqual([weaponIndex('shotgun'), weaponIndex('rifle')]);
    // Q moves the pick on: the rifle onto key 1.
    sim.step(pick, DT);
    expect(sim.lockerPick).toBe(1);
    sim.step(key(1), DT);
    expect(p.slots[0]).toBe(weaponIndex('rifle'));
    // Onto a taken key: the old gun swaps into the locker.
    sim.step(key(2), DT); // shotgun (the one left, picked) onto the pistol's key
    expect(p.slots[1]).toBe(weaponIndex('shotgun'));
    expect(p.locker).toEqual([weaponIndex('pistol')]);
    // Number keys don't switch weapons while the locker is open.
    expect(WEAPONS[p.weapon].id).toBe('fists');
  });

  it('with nothing picked a number key puts that key\'s gun away', () => {
    const sim = new Simulation(41);
    const p = sim.player;
    atLocker(sim);
    sim.step({ ...emptyInput(), talk: true }, DT);
    expect(sim.lockerPick).toBe(-1); // empty locker
    sim.step(key(2), DT);
    expect(p.slots[1]).toBe(-1);
    expect(p.locker).toEqual([weaponIndex('pistol')]);
  });

  it('keeps duplicates: two of the same gun are two guns', () => {
    const sim = new Simulation(41);
    const p = sim.player;
    const pistol = weaponIndex('pistol');
    p.locker.push(pistol, pistol);
    atLocker(sim);
    sim.step({ ...emptyInput(), talk: true }, DT);
    sim.step(key(3), DT);
    expect(p.slots[1]).toBe(pistol);
    expect(p.slots[2]).toBe(pistol);
    expect(ownedCount(p, pistol)).toBe(3);
    expect(p.locker).toEqual([pistol]);
  });

  it('the same stash is in every gun store', () => {
    const sim = new Simulation(41);
    const p = sim.player;
    atLocker(sim, 0);
    sim.step({ ...emptyInput(), talk: true }, DT);
    sim.step(key(2), DT); // put the pistol away
    expect(carries(p, weaponIndex('pistol'))).toBe(false);
    atLocker(sim, 1);
    sim.step({ ...emptyInput(), talk: true }, DT);
    if (sim.lockerPick < 0) sim.step(pick, DT); // Q picks the pistol
    sim.step(key(7), DT); // and take it out across town, onto key 7
    expect(p.slots[6]).toBe(weaponIndex('pistol'));
  });

  it('arrested: they take what you carry, the locker is safe', () => {
    const sim = new Simulation(41);
    const p = sim.player;
    p.locker.push(weaponIndex('rifle'));
    p.slots[4] = weaponIndex('smg');
    sim.death = { kind: 'cuffed', timer: 0.01 };
    for (let i = 0; i < 10; i++) sim.step(emptyInput(), DT);
    const q = sim.player; // a new player after the arrest
    expect(ownedCount(q, weaponIndex('smg'))).toBe(0); // was carried: confiscated
    expect(q.locker).toContain(weaponIndex('rifle')); // was in the locker
    expect(q.slots.filter((g) => g >= 0).every((g) => WEAPONS[g].id === 'pistol')).toBe(true); // only the spare sidearm
  });
});
