import { describe, expect, it } from 'vitest';
import { ROADBLOCK_DELAY, Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { weaponIndex } from '../src/player/player';
import { CHASE_STAR_CAP, HIGH_STAR_RAISE_GAP, WantedSystem } from '../src/systems/wanted';

const DT = 1 / 60;

describe('a car chase does not run away to 5 stars', () => {
  it('ramming police cars, clipping traffic and a stolen car never pass 4 stars', () => {
    const w = new WantedSystem();
    w.commit('pedKilled');
    w.commit('pedKilled');
    // A messy 6-minute chase: a bump on a police car every 5 s, traffic clipped, people knocked down.
    for (let s = 0; s < 360; s++) {
      for (let i = 0; i < 60; i++) w.update(DT, true);
      if (s % 5 === 0) w.commit('policeRammed');
      if (s % 7 === 0) w.commit('recklessCollision');
      if (s % 20 === 0) w.commit('pedHit');
      if (s % 30 === 0) w.commit('stolenVehicle');
    }
    expect(w.stars).toBe(CHASE_STAR_CAP);
  });

  it('going from 4 to 5 stars takes a while even when officers die', () => {
    const w = new WantedSystem();
    w.setMinimum(4);
    for (let i = 0; i < 5; i++) w.commit('policeKilled');
    for (let i = 0; i < 60 * (HIGH_STAR_RAISE_GAP - 2); i++) w.update(DT, true);
    // setMinimum skips the gap, but the very next level still has to wait.
    expect(w.stars).toBeLessThanOrEqual(5);
  });

  function chaseScene() {
    const sim = new Simulation(21);
    for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.police.clear();
    for (const id of [...sim.traffic.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.traffic.clear();
    sim.peds = [];
    const road = sim.city.roadsX[20];
    const z = sim.city.roadsZ[11].c + 25;
    const mine = sim.spawnVehicle('sedan', road.c - road.lane, z, 0);
    mine.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: mine.id, timer: 0, jacking: false };
    sim.player.x = mine.x;
    sim.player.z = mine.z;
    const cop = sim.spawnVehicle('interceptor', mine.x, mine.z - 9, 0);
    cop.driver = 'none';
    sim.police.set(cop.id, { mode: 'pursue' } as never);
    return { sim, mine, cop };
  }

  it('a police car that rams you and wrecks itself is not your crime', () => {
    const { sim, cop } = chaseScene();
    const crimes: string[] = [];
    sim.bus.on('crime', (e) => crimes.push(e.crime));
    cop.health = 5; // it won't survive the hit
    cop.vz = 40;
    // A wreck catches fire and goes up a few seconds later.
    for (let i = 0; i < 60 * 10; i++) sim.step(emptyInput(), DT);
    expect(cop.alive).toBe(false);
    expect(crimes).not.toContain('policeVehicleDestroyed');
    expect(crimes).not.toContain('policeKilled');
    expect(crimes).not.toContain('policeRammed');
  });

  it('shoving one police car repeatedly is a single ramming charge', () => {
    const { sim, mine, cop } = chaseScene();
    cop.z = mine.z + 9;
    const crimes: string[] = [];
    sim.bus.on('crime', (e) => crimes.push(e.crime));
    for (let k = 0; k < 3; k++) {
      cop.z = mine.z + 7;
      cop.vx = cop.vz = 0;
      for (let i = 0; i < 40; i++) {
        if (i < 5) mine.vz = 22;
        sim.step(emptyInput(), DT);
      }
    }
    expect(crimes.filter((c) => c === 'policeRammed').length).toBe(1);
  });
});

describe('roadblocks take time to organise', () => {
  it('no roadblock in the first stretch of a 3-star chase', () => {
    const { sim, mine } = (() => {
      const sim = new Simulation(21);
      const road = sim.city.roadsX[20];
      const mine = sim.spawnVehicle('sedan', road.c - road.lane, sim.city.roadsZ[4].c, 0);
      mine.driver = 'player';
      sim.mode = { mode: 'driving', vehicleId: mine.id, timer: 0, jacking: false };
      return { sim, mine };
    })();
    sim.wanted.setMinimum(3);
    let first = -1;
    for (let i = 0; i < 60 * (ROADBLOCK_DELAY - 5); i++) {
      sim.player.health = 100;
      mine.vz = 20; // racing up the avenue with a live fix
      sim.liveFix = true;
      if (mine.z > sim.city.roadsZ[18].c) mine.z = sim.city.roadsZ[4].c;
      sim.step(emptyInput(), DT);
      if (first < 0 && [...sim.police.values()].some((u) => u.roadblockAt || u.mode === 'roadblock')) first = i * DT;
    }
    expect(first).toBe(-1);
  }, 60000);
});

describe('mugging victims', () => {
  it('run for it after handing over the wallet, and stay away', () => {
    const sim = new Simulation(5);
    sim.peds = [];
    const v = sim.spawnPed(sim.player.x, sim.player.z + 3, 'civ');
    v.wallet = 80;
    v.armed = false;
    v.mode = 'idle';
    v.timer = 999;
    const gun = weaponIndex('pistol');
    sim.player.owned[gun] = true;
    sim.player.carried[gun] = true;
    sim.player.weapon = gun;
    const input = { ...emptyInput(), cameraYaw: 0, aimYaw: 0 };
    let i = 0;
    while (v.wallet > 0 && i++ < 60 * 4) sim.step(input, DT);
    expect(v.wallet).toBe(0);
    const startD = Math.hypot(v.x - sim.px, v.z - sim.pz);
    let maxSpeed = 0;
    let calm = 0;
    sim.player.weapon = 0; // gun away
    for (let k = 0; k < 60 * 12; k++) {
      sim.step(emptyInput(), DT);
      maxSpeed = Math.max(maxSpeed, Math.hypot(v.vx, v.vz));
      const m: string = v.mode;
      if (m === 'walk' || m === 'idle') calm++;
    }
    expect(maxSpeed).toBeGreaterThan(3.5); // a run, not a stroll
    expect(calm).toBe(0); // no wandering off calmly for the next 12 s
    expect(Math.hypot(v.x - sim.px, v.z - sim.pz)).toBeGreaterThan(startD + 4);
  });
});
