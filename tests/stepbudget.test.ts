import { afterEach, describe, expect, it, vi } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { WaypointGraph } from '../src/world/graph';
import { drivePlayer, pct, type BenchMode } from './helpers/stepBench';

/**
 * Step budget: moving fast or arriving somewhere new must not make one step do a burst of work
 * (the "freeze when entering a new area" report). Counts work, not wall time, so it holds on a
 * loaded machine; the one timing check is CPU time with a wide margin.
 * The full timing measurement is tests/step.measure.test.ts (BENCH=1).
 */

const proc = (globalThis as unknown as { process: { cpuUsage(): { user: number; system: number }; env: Record<string, string | undefined>; stderr: { write(s: string): void } } }).process;
const cpuMs = (): number => {
  const c = proc.cpuUsage();
  return (c.user + c.system) / 1000;
};

interface Tally {
  maxNewVehicles: number;
  maxNewPeople: number;
  maxPaths: number;
  maxNearest: number;
  newVehicles: number;
  newPeople: number;
  stepMs: number[];
}

function tally(seed: number, mode: BenchMode, seconds: number): Tally {
  const sim = new Simulation(seed);
  const seenV = new Set(sim.vehicles.map((v) => v.id));
  const seenP = new Set(sim.peds.map((p) => p.id));
  let paths = 0;
  let nearest = 0;
  const findPath = WaypointGraph.prototype.findPath;
  const near = WaypointGraph.prototype.nearest;
  vi.spyOn(WaypointGraph.prototype, 'findPath').mockImplementation(function (this: WaypointGraph, a: number, b: number) {
    paths++;
    return findPath.call(this, a, b);
  });
  vi.spyOn(WaypointGraph.prototype, 'nearest').mockImplementation(function (this: WaypointGraph, x: number, z: number, f?: Parameters<WaypointGraph['nearest']>[2]) {
    nearest++;
    return near.call(this, x, z, f);
  });
  const t: Tally = { maxNewVehicles: 0, maxNewPeople: 0, maxPaths: 0, maxNearest: 0, newVehicles: 0, newPeople: 0, stepMs: [] };
  let t0 = 0;
  drivePlayer(sim, seed, mode, seconds, mode === 'run' ? 8 : 50, () => {
    t.stepMs.push(cpuMs() - t0);
    let nv = 0;
    for (const v of sim.vehicles) if (!seenV.has(v.id)) seenV.add(v.id), nv++;
    let np = 0;
    for (const p of sim.peds) if (!seenP.has(p.id)) seenP.add(p.id), np++;
    // (The first 1.5 s is the start-of-game fill: parked cars all at once, by design.)
    if (sim.time < 1.5) return;
    t.maxNewVehicles = Math.max(t.maxNewVehicles, nv);
    t.maxNewPeople = Math.max(t.maxNewPeople, np);
    t.newVehicles += nv;
    t.newPeople += np;
    t.maxPaths = Math.max(t.maxPaths, paths);
    t.maxNearest = Math.max(t.maxNearest, nearest);
  }, () => {
    paths = 0;
    nearest = 0;
    t0 = cpuMs();
  });
  vi.restoreAllMocks();
  if (proc.env.VERBOSE) proc.stderr.write(`\n${mode} seed ${seed}: new ${t.newVehicles}/${t.newPeople}, max per step: vehicles ${t.maxNewVehicles} people ${t.maxNewPeople} paths ${t.maxPaths} nearest ${t.maxNearest}; step cpu p50 ${pct(t.stepMs, 0.5).toFixed(2)} p99 ${pct(t.stepMs, 0.99).toFixed(2)} ms\n`);
  return t;
}

describe('step budget while moving fast', () => {
  afterEach(() => vi.restoreAllMocks());

  // Driving at 50 m/s across the map, and jumping to a random junction every 10 s.
  for (const mode of ['drive', 'teleport'] as BenchMode[]) {
    it(`${mode}: spawns and graph searches are spread over steps`, () => {
      const t = tally(2, mode, 25);
      // The city really does fill in around you (this isn't passing by doing nothing)...
      expect(t.newVehicles + t.newPeople).toBeGreaterThan(30);
      // ...but a little at a time: traffic tops up 2 cars per 0.4 s tick (+ a bus, a few parked
      // cars), people 3 per tick, shop customers one per shop per 2 s (a few dozen in a busy street).
      expect(t.maxNewVehicles).toBeLessThanOrEqual(8);
      expect(t.maxNewPeople).toBeLessThanOrEqual(40);
      // No step plans a pile of routes or nearest-node lookups at once.
      expect(t.maxPaths).toBeLessThanOrEqual(6);
      expect(t.maxNearest).toBeLessThanOrEqual(60);
      // CPU time (not wall time, so other load doesn't count): a typical step is ~1-2 ms here;
      // the bound is ~10x that so only a real regression trips it.
      expect(pct(t.stepMs, 0.5)).toBeLessThan(15);
    }, 240000);
  }
});
