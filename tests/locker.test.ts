import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { CARRY_LIMIT, carriedCount, weaponIndex, WEAPONS } from '../src/player/player';

const DT = 1 / 60;

function atLocker(sim: Simulation, which = 0) {
  const g = sim.locations.filter((l) => l.kind === 'gunstore')[which];
  const f = g.building.frame;
  sim.player.x = f.ox + f.ux * (f.width / 2 - 1.1) + f.ix * (f.depth * 0.35);
  sim.player.z = f.oz + f.uz * (f.width / 2 - 1.1) + f.iz * (f.depth * 0.35);
  sim.player.y = g.building.base;
  sim.step(emptyInput(), DT);
}

describe('gun locker', () => {
  it('guns you own wait in the locker; you take out up to four', () => {
    const sim = new Simulation(41);
    const p = sim.player;
    for (const w of ['smg', 'shotgun', 'rifle', 'sniper', 'lmg']) p.owned[weaponIndex(w as never)] = true;
    atLocker(sim);
    expect(sim.nearLocker()).toBe(true);
    sim.step({ ...emptyInput(), talk: true }, DT);
    expect(sim.lockerOpen).toBe(true);
    for (const w of ['smg', 'shotgun', 'rifle', 'sniper', 'lmg']) sim.step({ ...emptyInput(), digit: weaponIndex(w as never) }, DT);
    expect(carriedCount(p)).toBe(CARRY_LIMIT); // pistol + 3 of them; the 5th stays in the locker
    expect(p.carried[weaponIndex('lmg')]).toBe(false);
    // Number keys don't switch weapons while the locker is open.
    expect(WEAPONS[p.weapon].id).toBe('fists');
  });

  it('the same stash is in every gun store', () => {
    const sim = new Simulation(41);
    const p = sim.player;
    p.owned[weaponIndex('rifle')] = true;
    atLocker(sim, 0);
    sim.step({ ...emptyInput(), talk: true }, DT);
    sim.step({ ...emptyInput(), digit: weaponIndex('pistol') }, DT); // put the pistol away
    expect(p.carried[weaponIndex('pistol')]).toBe(false);
    atLocker(sim, 1);
    sim.step({ ...emptyInput(), talk: true }, DT);
    sim.step({ ...emptyInput(), digit: weaponIndex('pistol') }, DT); // and take it out across town
    expect(p.carried[weaponIndex('pistol')]).toBe(true);
  });

  it('arrested: they take what you carry, the locker is safe', () => {
    const sim = new Simulation(41);
    const p = sim.player;
    p.owned[weaponIndex('rifle')] = true; // in the locker
    p.carried[weaponIndex('rifle')] = false;
    sim.death = { kind: 'cuffed', timer: 0.01 };
    for (let i = 0; i < 10; i++) sim.step(emptyInput(), DT);
    expect(sim.player.owned[weaponIndex('pistol')]).toBe(false); // was carried: confiscated
    expect(sim.player.owned[weaponIndex('rifle')]).toBe(true); // was in the locker
  });
});
