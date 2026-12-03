import { describe, expect, it } from 'vitest';
import { crowdFactor, initialWeather, isOpen, roadGrip, stepWeather, visibility } from '../src/world/weather';
import { Rng } from '../src/core/rng';
import { City } from '../src/world/city';
import { createVehicle, NO_INPUT, stepVehicle } from '../src/vehicle/vehicle';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';

describe('weather', () => {
  it('cycles through all three kinds over time', () => {
    const w = initialWeather();
    const rng = new Rng(9);
    const seen = new Set<string>();
    for (let i = 0; i < 60 * 60 * 2; i++) {
      stepWeather(w, 1, rng);
      seen.add(w.kind);
    }
    expect(seen).toEqual(new Set(['clear', 'fog', 'rain']));
  });

  it('rain soaks the roads and longer braking follows', () => {
    const w = { ...initialWeather(), kind: 'rain' as const, intensity: 1 };
    for (let i = 0; i < 100; i++) stepWeather(w, 1, new Rng(1));
    expect(w.wetness).toBeGreaterThan(0.9);
    expect(roadGrip(w)).toBeLessThan(0.8);

    const city = new City(5);
    const road = city.roadsX[20];
    const stop = (grip: number) => {
      city.grip = grip;
      const v = createVehicle(1, 'sedan', road.c - road.lane, city.roadsZ[10].c + 10, 0);
      v.vz = 25;
      let d = 0;
      for (let i = 0; i < 600 && Math.hypot(v.vx, v.vz) > 0.3; i++) {
        const z0 = v.z;
        stepVehicle(v, { ...NO_INPUT, throttle: -1 }, 1 / 60, city);
        d += Math.abs(v.z - z0);
      }
      return d;
    };
    const dry = stop(1);
    const wet = stop(roadGrip(w));
    city.grip = 1;
    expect(wet).toBeGreaterThan(dry * 1.15);
  });

  it('fog cuts visibility the most', () => {
    const fog = { ...initialWeather(), kind: 'fog' as const, intensity: 1 };
    const rain = { ...initialWeather(), kind: 'rain' as const, intensity: 1 };
    expect(visibility(initialWeather())).toBe(1);
    expect(visibility(fog)).toBeLessThan(visibility(rain));
    expect(visibility(rain)).toBeLessThan(1);
  });
});

describe('crowds and opening hours', () => {
  it('rush hour is busier than the middle of the night; rain keeps people indoors', () => {
    const w = initialWeather();
    expect(crowdFactor(8, 'traffic', w)).toBeGreaterThan(crowdFactor(3, 'traffic', w) * 3);
    expect(crowdFactor(17.5, 'peds', w)).toBeGreaterThan(crowdFactor(13, 'peds', w));
    const rain = { ...w, kind: 'rain' as const, intensity: 1 };
    expect(crowdFactor(13, 'peds', rain)).toBeLessThan(crowdFactor(13, 'peds', w) * 0.7);
  });

  it('gun stores close at night; corner stores never do', () => {
    expect(isOpen('gunstore', 3)).toBe(false);
    expect(isOpen('gunstore', 12)).toBe(true);
    expect(isOpen('store', 3)).toBe(true);
    expect(isOpen('diner', 23.5)).toBe(false);
  });

  it('a closed shop has nothing to sell', () => {
    const sim = new Simulation(41);
    const g = sim.locations.find((l) => l.kind === 'gunstore')!;
    sim.player.x = g.x;
    sim.player.z = g.z;
    sim.clock = 3 / 24;
    sim.step(emptyInput(), 1 / 60);
    expect(sim.nearLocation).toBe(g);
    expect(sim.shopEntries()).toHaveLength(0);
    sim.step({ ...emptyInput(), talk: true }, 1 / 60);
    expect(sim.shopEntries()).toHaveLength(0); // the clerk's gone home
    sim.clock = 12 / 24;
    sim.step({ ...emptyInput(), talk: true }, 1 / 60);
    expect(sim.shopEntries().length).toBeGreaterThan(0);
  });
});
