import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { Rng } from '../src/core/rng';
import { dist, forward } from '../src/core/math';
import { createPoliceUnit } from '../src/ai/police';
import { CHECKPOINTS, ENTRY, entryFor, isRaceHour, makeRoute, pickMeets, racePot, RIVALS } from '../src/systems/races';
import type { VehicleState } from '../src/vehicle/vehicle';

const DT = 1 / 60;
const step = (sim: Simulation, f: Partial<InputFrame> = {}) => sim.step({ ...emptyInput(), ...f }, DT);

function freshSim(seed = 41) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  sim.streetEvents.timer = 1e9;
  sim.clock = 23 / 24;
  return sim;
}

/** Walk up to ~150 m from the meet, looking away: it gathers. */
function gather(sim: Simulation, meet = 0) {
  const m = sim.races.meets[meet];
  const f = forward(m.heading);
  sim.player.x = m.x - f.x * 150;
  sim.player.z = m.z - f.z * 150;
  sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
  const away = Math.atan2(-f.x, -f.z);
  for (let i = 0; i < 180 && sim.races.state === 'idle'; i++) step(sim, { cameraYaw: away });
}

/** At the wheel of a car on the line. */
function onTheLine(sim: Simulation): VehicleState {
  const m = sim.races.meets[sim.races.meet];
  const f = forward(m.heading);
  const v = sim.spawnVehicleFrom('sports', m.x - f.x * 3, m.z - f.z * 3, m.heading, 0x223344);
  v.y = sim.city.groundHeight(v.x, v.z);
  v.driver = 'player';
  sim.mode = { mode: 'driving', vehicleId: v.id, timer: 0, jacking: false };
  sim.player.x = v.x;
  sim.player.z = v.z;
  step(sim, { handbrake: true });
  return v;
}

function holdE(sim: Simulation, s = 1.3) {
  for (let i = 0; i < 60 * s; i++) step(sim, { rob: true, handbrake: true });
}

describe('street races (pure)', () => {
  const sim = new Simulation(41);
  const stations = sim.stations.map((l) => l.building.door);
  const meets = pickMeets(sim.city, stations);

  it('one or two meets on a road, well apart and away from every police station', () => {
    expect(meets.length).toBeGreaterThanOrEqual(1);
    for (const m of meets) {
      expect(sim.city.isOnRoad(m.x, m.z)).toBe(true);
      for (const s of stations) expect(dist(s.x, s.z, m.x, m.z)).toBeGreaterThan(350);
    }
    if (meets.length === 2) expect(dist(meets[0].x, meets[0].z, meets[1].x, meets[1].z)).toBeGreaterThan(500);
    expect(pickMeets(sim.city, stations)).toEqual(meets);
  });

  it('a seeded route of junction checkpoints, spaced out, the same for the same seed', () => {
    for (const m of meets) {
      const a = makeRoute(sim.city, m, new Rng(7));
      expect(a).toEqual(makeRoute(sim.city, m, new Rng(7)));
      expect(a.cps.length).toBe(CHECKPOINTS);
      let prev = { x: m.x, z: m.z };
      for (const c of a.cps) {
        expect(dist(prev.x, prev.z, c.x, c.z)).toBeGreaterThan(110);
        // On the racers' line.
        expect(a.path.some((p) => p.x === c.x && p.z === c.z)).toBe(true);
        prev = c;
      }
      expect(a.path[a.path.length - 1]).toEqual(a.cps[a.cps.length - 1]);
    }
  });

  it('nights only; the pot is everyone\'s entry; entries steady all night', () => {
    expect(isRaceHour(23)).toBe(true);
    expect(isRaceHour(2)).toBe(true);
    expect(isRaceHour(12)).toBe(false);
    expect(racePot(500)).toBe(500 * (RIVALS + 1));
    const e = entryFor(0, 3, 41);
    expect(e).toBe(entryFor(0, 3, 41));
    expect(e).toBeGreaterThanOrEqual(ENTRY[0][0]);
    expect(e).toBeLessThanOrEqual(ENTRY[0][1]);
  });
});

describe('street races in the game', () => {
  it('the meet gathers out of sight at night only', () => {
    const day = freshSim();
    day.clock = 0.5;
    gather(day);
    expect(day.races.state).toBe('idle');
    const sim = freshSim();
    gather(sim);
    expect(sim.races.state).toBe('meet');
    expect(sim.races.racers.length).toBe(RIVALS);
    expect(sim.races.crowd.length).toBeGreaterThan(0);
  }, 60000);

  it('put your money in, win: the pot is yours; no stars for the speeding', () => {
    const sim = freshSim();
    gather(sim);
    const v = onTheLine(sim);
    expect(sim.activityPrompt()).toMatch(/race for the/);
    sim.cash = 5000;
    const entry = sim.races.entry;
    holdE(sim);
    expect(sim.races.state).toBe('grid');
    expect(sim.cash).toBe(5000 - entry);
    // Rivals hold on the line through the countdown.
    const r0 = sim.vehicleById(sim.races.racers[0].car)!;
    const x0 = r0.x;
    for (let i = 0; i < 2 * 60; i++) step(sim, { handbrake: true });
    expect(Math.abs(r0.x - x0)).toBeLessThan(0.5);
    for (let i = 0; i < 1.2 * 60; i++) step(sim, { handbrake: true });
    expect(sim.races.state).toBe('race');
    expect(sim.objectiveLine()).toMatch(/Race · checkpoint 1\//);
    expect(sim.jobMarker()?.subtle).toBe(true);
    expect(sim.races.flarePts.length).toBe(4);
    // Through every checkpoint (a very fast lap).
    const route = sim.races.route!;
    for (const c of route.cps) {
      v.x = c.x;
      v.z = c.z;
      v.y = sim.city.groundHeight(c.x, c.z);
      step(sim);
    }
    expect(sim.races.state).toBe('idle');
    expect(sim.cash).toBe(5000 - entry + racePot(entry));
    expect(sim.wanted.stars).toBe(0);
  }, 60000);

  it('the rivals really drive the course; one that finishes first takes the pot', () => {
    const sim = freshSim();
    gather(sim);
    onTheLine(sim);
    sim.cash = 5000;
    const entry = sim.races.entry;
    holdE(sim);
    for (let i = 0; i < 3.2 * 60; i++) step(sim, { handbrake: true });
    const starts = sim.races.racers.map((r) => {
      const c = sim.vehicleById(r.car)!;
      return { x: c.x, z: c.z };
    });
    for (let i = 0; i < 25 * 60 && sim.races.state === 'race'; i++) step(sim, { handbrake: true });
    const racers = sim.races.racers;
    const moved = racers.filter((r, k) => {
      const c = sim.vehicleById(r.car)!;
      return dist(c.x, c.z, starts[k].x, starts[k].z) > 120;
    });
    expect(moved.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...racers.map((r) => r.passed))).toBeGreaterThanOrEqual(1);
    // One of them through the rest.
    const leader = sim.vehicleById(racers[0].car)!;
    for (const c of sim.races.route!.cps.slice(racers[0].passed)) {
      leader.x = c.x;
      leader.z = c.z;
      step(sim, { handbrake: true });
    }
    expect(sim.races.state).toBe('idle');
    expect(sim.cash).toBe(5000 - entry);
  }, 120000);

  it('no money, no race; a police car gets laughed off', () => {
    const sim = freshSim();
    gather(sim);
    onTheLine(sim);
    sim.cash = 10;
    holdE(sim);
    expect(sim.races.state).toBe('meet');
    expect(sim.cash).toBe(10);
    const v = sim.playerVehicle!;
    const cop = sim.spawnVehicleFrom('cruiser', v.x, v.z, v.heading, 0xffffff);
    sim.vehicles = sim.vehicles.filter((x) => x !== v);
    cop.y = v.y;
    cop.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: cop.id, timer: 0, jacking: false };
    sim.cash = 5000;
    holdE(sim);
    expect(sim.races.state).toBe('meet');
    expect(sim.cash).toBe(5000);
  }, 60000);

  it('a patrol that sees the crowd breaks it up: no stars, the entry is gone; one that can\'t see it changes nothing', () => {
    const sim = freshSim();
    gather(sim);
    const m = sim.races.meets[0];
    const g = sim.city.traffic;
    const addPatrol = (x: number, z: number) => {
      const pv = sim.spawnVehicleFrom('cruiser', x, z, m.heading, 0xffffff);
      pv.y = sim.city.groundHeight(x, z);
      pv.driver = 'police';
      sim.police.set(pv.id, createPoliceUnit(pv.id, 'patrol', m.a, m.b, 1));
      return pv;
    };
    // Far off: nothing.
    const far = addPatrol(m.x + 400, m.z + 400);
    step(sim);
    expect(sim.races.state).toBe('meet');
    sim.vehicles = sim.vehicles.filter((v) => v.id !== far.id);
    sim.police.delete(far.id);
    // Join, then a patrol rolls up the street.
    onTheLine(sim);
    sim.cash = 5000;
    const entry = sim.races.entry;
    holdE(sim);
    expect(sim.races.state).toBe('grid');
    const na = g.nodes[m.a];
    addPatrol(na.x * 0.6 + m.x * 0.4, na.z * 0.6 + m.z * 0.4);
    step(sim, { handbrake: true });
    expect(sim.races.state).toBe('idle');
    expect(sim.cash).toBe(5000 - entry);
    expect(sim.wanted.stars).toBe(0);
    // It won't gather again straight away.
    gather(sim);
    expect(sim.races.state).toBe('idle');
  }, 60000);
});
