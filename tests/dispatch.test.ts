import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { dist } from '../src/core/math';
import { WantedSystem } from '../src/systems/wanted';

const DT = 1 / 60;

describe('police come from stations', () => {
  it('the city has three police stations', () => {
    for (const seed of [1, 21, 41]) expect(new Simulation(seed).stations.length).toBe(3);
  });

  it('every new unit first appears on the street in front of a station', () => {
    const sim = new Simulation(21);
    const seen = new Set(sim.police.keys());
    sim.wanted.commit('storeRobbery');
    sim.wanted.commit('storeRobbery');
    let checked = 0;
    for (let i = 0; i < 60 * 40; i++) {
      sim.step(emptyInput(), DT);
      for (const id of sim.police.keys()) {
        if (seen.has(id)) continue;
        seen.add(id);
        const v = sim.vehicleById(id)!;
        const near = Math.min(...sim.stations.map((s) => dist(sim.stationKerb(s).x, sim.stationKerb(s).z, v.x, v.z)));
        expect(near).toBeLessThan(45);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(2);
  }, 60000);

  it('the helicopter takes off from a station at three stars', () => {
    const sim = new Simulation(21);
    sim.wanted.setMinimum(3);
    sim.step(emptyInput(), DT);
    expect(sim.heli).not.toBeNull();
    const h = sim.heli!;
    const d = Math.min(...sim.stations.map((s) => dist(s.x, s.z, h.x, h.z)));
    expect(d).toBeLessThan(5);
  });

  it('soldiers in Guard trucks join at five stars', () => {
    const sim = new Simulation(21);
    sim.wanted.setMinimum(5);
    let guard = false;
    for (let i = 0; i < 60 * 30 && !guard; i++) {
      sim.step(emptyInput(), DT);
      guard = [...sim.police.keys()].some((id) => sim.vehicleById(id)?.spec.kind === 'guard');
    }
    expect(guard).toBe(true);
  }, 60000);
});

describe('six stars', () => {
  it('cannot be escaped by hiding', () => {
    const w = new WantedSystem();
    w.setMinimum(6);
    for (let i = 0; i < 60 * 600; i++) w.update(DT, false, true);
    expect(w.stars).toBe(6);
  });
});
