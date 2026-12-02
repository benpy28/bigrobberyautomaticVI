import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { dist } from '../src/core/math';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function atStation(seed = 41) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  const st = sim.metroStations[0];
  sim.player.x = st.x;
  sim.player.z = st.z;
  sim.player.y = sim.city.groundHeight(st.x, st.z);
  sim.cash = 100;
  run(sim, 0.1);
  return { sim, st };
}

describe('metro', () => {
  it('a station in every district, entrances on the sidewalk', () => {
    const sim = new Simulation(41);
    expect(sim.metroStations.length).toBe(6);
    for (const s of sim.metroStations) {
      expect(sim.city.isOnRoad(s.x, s.z)).toBe(false);
      expect(sim.city.buildingAt(s.x, s.z)).toBe(-1);
    }
  });

  it('ride to the next station and come up there', () => {
    const { sim, st } = atStation();
    expect(sim.metroNear()).toBe(st);
    sim.step({ ...emptyInput(), interact: true }, DT);
    expect(sim.metro).not.toBeNull();
    expect(sim.cash).toBe(97);
    const to = sim.nextStation(st);
    run(sim, sim.metro!.t + 0.5);
    expect(sim.metro).toBeNull();
    expect(dist(sim.player.x, sim.player.z, to.x, to.z)).toBeLessThan(1);
  });

  it('underground, the police lose sight of you; if they saw you go in, they search there', () => {
    const { sim, st } = atStation();
    sim.wanted.setMinimum(2);
    const cop = sim.spawnPed(st.x, st.z + 8, 'cop');
    cop.heading = Math.PI;
    run(sim, 0.3);
    expect(sim.liveFix).toBe(true);
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 1);
    expect(sim.metro).not.toBeNull();
    expect(sim.liveFix).toBe(false);
    expect(dist(sim.knownX, sim.knownZ, st.x, st.z)).toBeLessThan(3);
  });
});
