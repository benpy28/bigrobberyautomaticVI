import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { breakInHasGlass, HOTWIRE_TIME, HOTWIRE_TIME_BIKE, hotwireTime } from '../src/vehicle/fuel';
import { SPECS } from '../src/vehicle/specs';

/** Scooters and choppers are two-wheelers like the bike: quick to hot-wire, and no glass to smash. */
const DT = 1 / 60;

describe('two-wheelers', () => {
  it('every bike body hot-wires in the bike time; cars take the car time', () => {
    for (const k of ['bike', 'scooter', 'chopper'] as const) {
      expect(hotwireTime(SPECS[k])).toBe(HOTWIRE_TIME_BIKE);
      expect(breakInHasGlass(SPECS[k])).toBe(false);
    }
    expect(hotwireTime(SPECS.sedan)).toBe(HOTWIRE_TIME);
    expect(breakInHasGlass(SPECS.sedan)).toBe(true);
  });

  for (const kind of ['scooter', 'chopper'] as const) {
    it(`a parked ${kind}: quiet to get on, hot-wired in ${HOTWIRE_TIME_BIKE} s`, () => {
      const sim = new Simulation(5);
      sim.peds = [];
      const v = sim.spawnVehicle(kind, sim.player.x + 1.5, sim.player.z, 0);
      v.driver = 'none';
      (sim as unknown as { parked: Set<number> }).parked.add(v.id);
      const loud: boolean[] = [];
      const crime = sim.crime.bind(sim);
      sim.crime = (c, x, z, extra = {}) => {
        if (c === 'carTheft') loud.push(!!extra.loud);
        crime(c, x, z, extra);
      };
      sim.step({ ...emptyInput(), interact: true }, DT);
      let t = 0;
      while (sim.mode.mode !== 'driving' && t < 3) {
        sim.step(emptyInput(), DT);
        t += DT;
      }
      expect(sim.playerVehicle).toBe(v);
      expect(loud).toEqual([false]);
      expect(sim.hotwire?.need).toBe(HOTWIRE_TIME_BIKE);
      for (let i = 0; i < Math.round((HOTWIRE_TIME_BIKE + 0.2) / DT); i++) sim.step(emptyInput(), DT);
      expect(sim.hotwire).toBeNull();
    });
  }
});
