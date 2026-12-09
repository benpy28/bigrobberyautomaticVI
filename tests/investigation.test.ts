import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { hurtPed } from '../src/ai/peds';
import { weaponIndex, ensureCarried, slotOf } from '../src/player/player';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

/** No people or police around, and none spawning in the next moment. */
function quiet(seed = 8) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

/** Kill someone where nobody can see it. Returns the body. */
function secretKill(sim: Simulation) {
  const victim = sim.spawnPed(sim.player.x + 2, sim.player.z, 'civ');
  hurtPed(victim, 999);
  sim.crime('pedKilled', victim.x, victim.z, { victims: [victim.id] });
  return victim;
}

describe('bodies and investigations', () => {
  it('an unseen killing gives no stars, but the body stays until someone finds it', () => {
    const sim = quiet();
    const body = secretKill(sim);
    expect(sim.wanted.stars).toBe(0);
    expect(sim.bodies.get(body.id)?.found).toBe(false);
  });

  it('a passer-by finds the body and calls it in; police canvass the area with no suspect', () => {
    const sim = quiet();
    const body = secretKill(sim);
    // Walk the player well away so nobody connects them to it.
    sim.player.x += 40;
    run(sim, 3.5);
    sim.peds = sim.peds.filter((p) => p === body);
    const passerBy = sim.spawnPed(body.x + 6, body.z, 'civ');
    passerBy.mode = 'walk';
    run(sim, 9);
    expect(sim.bodies.get(body.id)?.found).toBe(true);
    expect(sim.investigation).not.toBeNull();
    expect(sim.wanted.stars).toBe(0);
    expect([...sim.police.values()].some((u) => u.investigating)).toBe(true);
  });

  it('a passer-by who never makes the call means no investigation', () => {
    const sim = quiet();
    const body = secretKill(sim);
    sim.player.x += 40;
    run(sim, 3.5);
    sim.peds = sim.peds.filter((p) => p === body);
    const passerBy = sim.spawnPed(body.x + 6, body.z, 'civ');
    passerBy.mode = 'walk';
    run(sim, 1);
    hurtPed(passerBy, 999); // something happened to them
    run(sim, 8);
    expect(sim.investigation).toBeNull();
  });

  it('during an investigation an officer who sees you armed treats you as the suspect', () => {
    const sim = quiet();
    secretKill(sim);
    sim.investigation = { x: sim.player.x, z: sim.player.z, t: 0, crime: 'pedKilled' };
    ensureCarried(sim.player, weaponIndex('pistol'));
    const cop = sim.spawnPed(sim.player.x, sim.player.z + 10, 'cop');
    cop.heading = Math.PI; // facing the player
    sim.step({ ...emptyInput(), digit: slotOf(sim.player, weaponIndex('pistol')) }, 1 / 60); // draw it (one key press)
    run(sim, 0.5);
    expect(sim.wanted.stars).toBeGreaterThanOrEqual(2);
    expect(sim.liveFix).toBe(true);
    expect(sim.record.known.pedKilled).toBe(1);
  });

  it('an unarmed person away from the scene is left alone', () => {
    const sim = quiet();
    secretKill(sim);
    sim.investigation = { x: sim.player.x + 80, z: sim.player.z, t: 0, crime: 'pedKilled' };
    const cop = sim.spawnPed(sim.player.x, sim.player.z + 10, 'cop');
    cop.heading = Math.PI;
    run(sim, 2);
    expect(sim.wanted.stars).toBe(0);
  });
});

describe('descriptions', () => {
  function escapedAfterBeingSeen(sim: Simulation) {
    sim.wanted.setMinimum(3);
    (sim as unknown as { describedThisChase: boolean }).describedThisChase = true;
    sim.wanted.update(1e6, false, true); // the search runs out
    expect(sim.wanted.stars).toBe(0);
    expect(sim.description).not.toBeNull();
  }

  it('after a witnessed chase, an officer who gets a good look recognises you', () => {
    const sim = quiet();
    escapedAfterBeingSeen(sim);
    const cop = sim.spawnPed(sim.player.x, sim.player.z + 8, 'cop');
    cop.heading = Math.PI;
    run(sim, 0.5);
    expect(sim.wanted.stars).toBe(2);
    expect(sim.liveFix).toBe(true);
  });

  it('a disguise beats the description', () => {
    const sim = quiet();
    escapedAfterBeingSeen(sim);
    sim.player.buffs.disguise = 100;
    const cop = sim.spawnPed(sim.player.x, sim.player.z + 8, 'cop');
    cop.heading = Math.PI;
    run(sim, 1);
    expect(sim.wanted.stars).toBe(0);
  });
});
