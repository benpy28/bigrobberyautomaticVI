import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function quiet(seed = 8) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

type Priv = { hitPed(p: unknown, a: number, kx: number, kz: number): void };
const charges = (sim: Simulation, c: 'assault' | 'pedKilled') => (sim.record.unsolved[c] ?? 0) + (sim.record.known[c] ?? 0);

describe('self-defence', () => {
  it('hitting back at someone who is beating you up is not a crime', () => {
    const sim = quiet();
    const a = sim.spawnPed(sim.player.x + 1, sim.player.z, 'civ');
    a.armed = false;
    sim.startFight(a, -1);
    a.fists = true;
    const hp = sim.player.health;
    run(sim, 2);
    expect(sim.player.health).toBeLessThan(hp); // they really hit you
    expect(sim.selfDefence(a)).toBe(true);
    (sim as unknown as Priv).hitPed(a, 10, 0, 0);
    expect(charges(sim, 'assault')).toBe(0);
    (sim as unknown as Priv).hitPed(a, 999, 0, 0);
    expect(a.alive).toBe(false);
    expect(charges(sim, 'pedKilled')).toBe(0);
  });

  it('once they run away it is no longer self-defence', () => {
    const sim = quiet();
    const a = sim.spawnPed(sim.player.x + 1, sim.player.z, 'civ');
    sim.startFight(a, -1);
    a.fists = true;
    run(sim, 2);
    a.mode = 'flee';
    expect(sim.selfDefence(a)).toBe(false);
    (sim as unknown as Priv).hitPed(a, 999, 0, 0);
    expect(charges(sim, 'pedKilled')).toBe(1);
  });

  it('hitting someone who never touched you is assault', () => {
    const sim = quiet();
    const a = sim.spawnPed(sim.player.x + 1, sim.player.z, 'civ');
    a.health = 300;
    (sim as unknown as Priv).hitPed(a, 10, 0, 0);
    expect(charges(sim, 'assault')).toBe(1);
  });
});

describe('police deal with NPC attackers', () => {
  it('an officer who sees a street fight goes in and takes the aggressor away', () => {
    const sim = quiet();
    const x = sim.player.x + 40;
    const z = sim.player.z;
    const a = sim.spawnPed(x, z, 'civ');
    const b = sim.spawnPed(x + 1, z, 'civ');
    a.armed = b.armed = false;
    a.health = b.health = 400;
    sim.startFight(a, b.id);
    sim.startFight(b, a.id);
    const cop = sim.spawnPed(x - 12, z, 'cop');
    cop.heading = Math.PI / 2;
    let gone = false;
    for (let i = 0; i < 60 * 20 && !gone; i++) {
      sim.step(emptyInput(), DT);
      gone = !sim.peds.includes(a) || !sim.peds.includes(b);
    }
    expect(gone).toBe(true);
    expect(sim.wanted.stars).toBe(0);
  });

  it('police on a call about a fight break it up instead of parking 25 s and leaving', () => {
    const sim = quiet();
    const x = sim.player.x + 40;
    const z = sim.player.z;
    const a = sim.spawnPed(x, z, 'civ');
    const b = sim.spawnPed(x + 1, z, 'civ');
    a.armed = b.armed = false;
    a.health = b.health = 900; // the fight must still be on when the car gets there (it can take ~60 s)
    sim.startFight(a, b.id);
    sim.startFight(b, a.id);
    sim.requestResponse(x, z);
    let gone = false;
    for (let i = 0; i < 60 * 90 && !gone; i++) {
      sim.step(emptyInput(), DT);
      // Keep the fight going until they get there.
      for (const p of [a, b]) if (p.alive && p.mode !== 'fight') sim.startFight(p, p === a ? b.id : a.id);
      gone = !sim.peds.includes(a) || !sim.peds.includes(b);
    }
    expect(gone).toBe(true);
  }, 60000);
});
