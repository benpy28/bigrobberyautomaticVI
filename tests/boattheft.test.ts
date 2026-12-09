import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';

/** A moored boat belongs to someone: taking one is theft, reported only if someone sees it. */
const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function atTheBoat(witness: boolean) {
  const sim = new Simulation(41);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  const boat = sim.vehicles.find((v) => v.spec.kind === 'speedboat' && sim.moored.has(v.id))!;
  sim.player.x = sim.city.beach.maxX - 0.5;
  sim.player.z = boat.z;
  sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
  if (witness) {
    const w = sim.spawnPed(sim.player.x - 9, sim.player.z + 4, 'civ');
    w.heading = Math.atan2(sim.player.x - w.x, sim.player.z - w.z);
    w.mode = 'idle';
    w.timer = 99;
  }
  run(sim, 0.1);
  return { sim, boat };
}

const thefts = (sim: Simulation) => (sim.record.unsolved.carTheft ?? 0) + (sim.record.known.carTheft ?? 0);

describe('taking a moored boat', () => {
  it('seen: it is theft, called in, and the boat is hot', () => {
    const { sim, boat } = atTheBoat(true);
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 1.5);
    expect(sim.playerVehicle).toBe(boat);
    expect(thefts(sim)).toBe(1);
    run(sim, 12);
    expect(sim.wanted.stars).toBeGreaterThan(0);
    expect(sim.hotVehicles.has(boat.id)).toBe(true);
    // Getting off and back on is not a second theft.
    run(sim, 2, { moveZ: -1 });
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 1);
    expect(thefts(sim)).toBe(1);
  });

  it('unseen: nobody knows', () => {
    const { sim, boat } = atTheBoat(false);
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 1.5);
    expect(sim.playerVehicle).toBe(boat);
    run(sim, 12);
    expect(sim.wanted.stars).toBe(0);
    expect(sim.hotVehicles.has(boat.id)).toBe(false);
  });
});
