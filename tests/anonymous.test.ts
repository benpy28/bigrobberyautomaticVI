import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { weaponIndex, ensureCarried, slotOf } from '../src/player/player';
import { DetectionSystem, Report } from '../src/systems/detection';
import { cooldownFor, STAR_THRESHOLDS, WantedSystem } from '../src/systems/wanted';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

describe('ear witnesses: heard it, never saw you', () => {
  const q = (sees: number) => ({ pedSeesPlayer: () => sees, pedAlive: () => true, pedIntimidated: () => false, cameraAlive: () => true });

  it('someone who only heard the shots calls it in without a description', () => {
    const d = new DetectionSystem(() => 0.5);
    d.register('pedKilled', 0, 0, 0, { policeSaw: false, cameras: [], peds: [{ id: 1, dist: 30, heard: true }] });
    let reports: Report[] = [];
    for (let i = 0; i < 60 * 10 && !reports.length; i++) reports = d.update(DT, q(-1));
    expect(reports).toHaveLength(1);
    expect(reports[0].described).toBe(false);
  });

  it('a witness who saw you gives your description', () => {
    const d = new DetectionSystem(() => 0.5);
    d.register('pedKilled', 0, 0, 0, { policeSaw: false, cameras: [], peds: [{ id: 1, dist: 8, instant: true }] });
    let reports: Report[] = [];
    // (They saw it from 8 m, got away out of your sight, then phoned.)
    for (let i = 0; i < 60 * 10 && !reports.length; i++) reports = d.update(DT, q(-1));
    expect(reports[0].described).toBe(true);
  });

  it('an ear witness who then gets a close look at you can describe you after all', () => {
    const d = new DetectionSystem(() => 0.5);
    d.register('gunfire', 0, 0, 0, { policeSaw: false, cameras: [], peds: [{ id: 1, dist: 40, heard: true }] });
    let reports: Report[] = [];
    for (let i = 0; i < 60 * 10 && !reports.length; i++) reports = d.update(DT, q(12));
    expect(reports[0].described).toBe(true);
  });

  it('police and CCTV always know what you look like', () => {
    const d = new DetectionSystem(() => 0.5);
    expect(d.register('gunfire', 0, 0, 0, { policeSaw: true, cameras: [], peds: [] })!.described).toBe(true);
    d.register('gunfire', 0, 0, 0, { policeSaw: false, cameras: [3], peds: [] });
    let reports: Report[] = [];
    for (let i = 0; i < 60 * 3 && !reports.length; i++) reports = d.update(DT, q(-1));
    expect(reports[0].described).toBe(true);
  });
});

function quiet(): Simulation {
  const sim = new Simulation(7);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

function anonymousSearch(sim: Simulation): void {
  // A killing that someone only heard: stars, a search, and no suspect.
  (sim as unknown as { applyReport(r: Report): void }).applyReport({
    source: 'witness', described: false, x: sim.player.x + 15, z: sim.player.z,
    incidents: [{ id: 1, crime: 'pedKilled', x: sim.player.x + 15, z: sim.player.z, time: 0, reported: true }],
  });
}

describe('an anonymous search', () => {
  it('a report with no description gives stars but nobody to chase', () => {
    const sim = quiet();
    anonymousSearch(sim);
    expect(sim.wanted.stars).toBeGreaterThan(0);
    expect(sim.anonymous).toBe(true);
    expect(sim.liveFix).toBe(false);
  });

  it('an officer looking right at you walks on by while your gun is away', () => {
    const sim = quiet();
    anonymousSearch(sim);
    const cop = sim.spawnPed(sim.player.x, sim.player.z + 10, 'cop');
    cop.heading = Math.PI; // facing the player
    run(sim, 1.5);
    expect(sim.liveFix).toBe(false);
    expect(sim.anonymous).toBe(true);
  });

  it('pull a gun in front of them and they know who they are looking for', () => {
    const sim = quiet();
    anonymousSearch(sim);
    ensureCarried(sim.player, weaponIndex('pistol'));
    const cop = sim.spawnPed(sim.player.x, sim.player.z + 10, 'cop');
    cop.heading = Math.PI;
    sim.step({ ...emptyInput(), digit: slotOf(sim.player, weaponIndex('pistol')) }, 1 / 60); // draw it (one key press)
    run(sim, 0.6);
    expect(sim.anonymous).toBe(false);
    expect(sim.liveFix).toBe(true);
  });

  it('a later witness with a description turns the search into a hunt for you', () => {
    const sim = quiet();
    anonymousSearch(sim);
    (sim as unknown as { applyReport(r: Report): void }).applyReport({
      source: 'witness', described: true, x: sim.player.x, z: sim.player.z,
      incidents: [{ id: 2, crime: 'gunfire', x: sim.player.x, z: sim.player.z, time: 0, reported: true }],
    });
    expect(sim.anonymous).toBe(false);
    const cop = sim.spawnPed(sim.player.x, sim.player.z + 10, 'cop');
    cop.heading = Math.PI;
    run(sim, 0.5);
    expect(sim.liveFix).toBe(true);
  });

  it('a disguise puts you back to being a stranger', () => {
    const sim = quiet();
    sim.wanted.setMinimum(2);
    expect(sim.anonymous).toBe(false);
    sim.liveFix = false; // they've lost sight of you
    (sim as unknown as { useItem(k: string): void }).useItem('disguise');
    expect(sim.anonymous).toBe(true);
    const cop = sim.spawnPed(sim.player.x, sim.player.z + 10, 'cop');
    cop.heading = Math.PI;
    run(sim, 1);
    expect(sim.liveFix).toBe(false);
  });

  it('a call already in progress when you changed your look describes your old look: still a stranger', () => {
    const sim = quiet();
    sim.wanted.setMinimum(2);
    sim.liveFix = false;
    sim.time = 50;
    (sim as unknown as { useItem(k: string): void }).useItem('disguise');
    expect(sim.anonymous).toBe(true);
    // The witness who saw you before the disguise finally gets through.
    (sim as unknown as { applyReport(r: Report): void }).applyReport({
      source: 'witness', described: true, x: sim.player.x, z: sim.player.z,
      incidents: [{ id: 7, crime: 'assault', x: sim.player.x, z: sim.player.z, time: 45, reported: true }],
    });
    expect(sim.anonymous).toBe(true);
    // Something you do after the disguise is described as you look now.
    (sim as unknown as { applyReport(r: Report): void }).applyReport({
      source: 'witness', described: true, x: sim.player.x, z: sim.player.z,
      incidents: [{ id: 8, crime: 'assault', x: sim.player.x, z: sim.player.z, time: 51, reported: true }],
    });
    expect(sim.anonymous).toBe(false);
  });
});

describe('five stars and up', () => {
  it('are a long way past four: an ordinary rampage stays at 4', () => {
    const w = new WantedSystem();
    for (let i = 0; i < 8; i++) w.commit('policeKilled');
    for (let i = 0; i < 4; i++) w.commit('policeVehicleDestroyed');
    for (let i = 0; i < 6; i++) w.commit('pedKilled');
    for (let i = 0; i < 60 * 120; i++) w.update(DT, true);
    expect(w.stars).toBe(4);
    expect(STAR_THRESHOLDS[5]).toBeGreaterThan(600);
  });

  it('there is no search area to slip out of: the whole city is looking', () => {
    const sim = quiet();
    sim.wanted.setMinimum(5);
    sim.step(emptyInput(), DT);
    expect(sim.searchRadius()).toBeGreaterThanOrEqual(700);
    expect(sim.anonymous).toBe(false);
    expect(cooldownFor(5)).toBeGreaterThan(cooldownFor(4) * 1.5);
  });

  it('driving far away does not shake five stars faster', () => {
    const w4 = new WantedSystem();
    w4.setMinimum(4);
    const w5 = new WantedSystem();
    w5.setMinimum(5);
    // The sim never passes outsideArea at 5+; with it false the clock runs at the search rate.
    let t4 = 0;
    while (w4.stars > 0 && t4 < 1000) { w4.update(1, false, true, true); t4++; }
    let t5 = 0;
    while (w5.stars > 0 && t5 < 1000) { w5.update(1, false, true, false); t5++; }
    // (Four stars out of the area: 75 s (OUTSIDE_AREA_RATE_HIGH); it was 47 s when getting out still sped the clock up.)
    expect(t5).toBeGreaterThan(t4 * 2.2);
  });
});
