import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { hurtPed } from '../src/ai/peds';

function quiet(seed = 8) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

describe('the news', () => {
  it('a crime the police know about makes the news, naming the district', () => {
    const sim = quiet();
    const cop = sim.spawnPed(sim.player.x, sim.player.z + 6, 'cop');
    cop.heading = Math.PI;
    sim.crime('storeRobbery');
    expect(sim.news.length).toBeGreaterThan(0);
    const district = sim.city.districtAt(sim.player.x, sim.player.z).name;
    expect(sim.news[0].you).toBe(true);
    expect(sim.news.some((n) => n.text.includes(district) || /robb/i.test(n.text))).toBe(true);
  });

  it('a killing nobody saw stays out of the news until the body is found', () => {
    const sim = quiet();
    const v = sim.spawnPed(sim.player.x + 2, sim.player.z, 'civ');
    hurtPed(v, 999);
    sim.crime('pedKilled', v.x, v.z);
    expect(sim.news.filter((n) => n.you)).toHaveLength(0);
    sim.player.x += 40;
    for (let i = 0; i < 60 * 3.5; i++) sim.step(emptyInput(), 1 / 60);
    sim.peds = sim.peds.filter((p) => p === v);
    const passer = sim.spawnPed(v.x + 6, v.z, 'civ');
    passer.mode = 'walk';
    for (let i = 0; i < 60 * 9; i++) sim.step(emptyInput(), 1 / 60);
    expect(sim.news.some((n) => n.you && /body|death|discovery/i.test(n.text))).toBe(true);
  });

  it('quiet days still have local stories', () => {
    const sim = quiet();
    for (let i = 0; i < 60 * 30; i++) sim.step(emptyInput(), 1 / 60);
    expect(sim.news.some((n) => !n.you)).toBe(true);
  });

  it('"killed by police" only when police fire killed you', () => {
    const sim = quiet();
    sim.wanted.setMinimum(2);
    sim.hurtPlayer(9999, { cause: 'crash' });
    sim.step(emptyInput(), 1 / 60);
    expect(sim.news.some((n) => n.text.includes('confrontation with police'))).toBe(false);
    const sim2 = quiet();
    sim2.wanted.setMinimum(2);
    sim2.player.health = 1;
    for (let i = 0; i < 200 && !sim2.death; i++) (sim2 as unknown as { policeShot(x: number, y: number, z: number, c: number): void }).policeShot(sim2.player.x + 10, 1.4, sim2.player.z, 1);
    sim2.step(emptyInput(), 1 / 60);
    expect(sim2.news.some((n) => n.text.includes('confrontation with police'))).toBe(true);
  });
});
