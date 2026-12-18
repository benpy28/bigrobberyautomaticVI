import { describe, expect, it } from 'vitest';
import { DAY_LOOK, dayFactor, dayMix, NIGHT_LOOK } from '../src/render/dayLook';
import { HIGH_DAY } from '../src/render/presetLook';
import { sunElevation } from '../src/render/skyKeys';

describe('clear-day look', () => {
  it('is off from dusk to dawn and under cloud, fog or rain (those keep their tuned look)', () => {
    for (let i = 0; i <= 200; i++) {
      const t = i / 200;
      const e = sunElevation(t);
      if (e < 0.12) expect(dayFactor(e, 0), `t=${t}`).toBe(0);
    }
    // Dusk (0.76), night (0.92), the rain check (0.78): sun down.
    for (const t of [0.76, 0.78, 0.92]) expect(dayFactor(sunElevation(t), 0)).toBe(0);
    // Full fog / rain / overcast at midday: none of it.
    expect(dayFactor(0.9, 1)).toBe(0);
  });

  it('is full with a clear sky and the sun well up, and grows smoothly with the sun', () => {
    expect(dayFactor(sunElevation(0.45), 0)).toBe(1);
    expect(dayFactor(sunElevation(0.5), 0)).toBe(1);
    let prev = 0;
    for (let i = 0; i <= 100; i++) {
      const k = dayFactor(i / 100, 0);
      expect(k).toBeGreaterThanOrEqual(prev);
      expect(k - prev).toBeLessThan(0.08);
      prev = k;
    }
  });

  it('blends from the old values', () => {
    expect(dayMix(NIGHT_LOOK.lookPowDay, DAY_LOOK.lookPowDay, 0)).toBe(1.22);
    expect(dayMix(NIGHT_LOOK.lookSatDay, DAY_LOOK.lookSatDay, 0)).toBe(1.24);
    expect(dayMix(NIGHT_LOOK.msNight, DAY_LOOK.msDay, 1)).toBe(DAY_LOOK.msDay);
    // The night values are the ones the physical sky and the camera were tuned with.
    expect(NIGHT_LOOK).toMatchObject({ msNight: 2.2, mieDay: 3, adaptViewDay: 0.7, bloomDay: 0.16, clearDay: 70, evDay: 0 });
  });

  it('day: bluer sky, stronger sun against less fill, less near haze', () => {
    expect(DAY_LOOK.msDay).toBeLessThan(DAY_LOOK.msNight);
    expect(DAY_LOOK.mieDay).toBeLessThan(NIGHT_LOOK.mieDay);
    expect(DAY_LOOK.sunDay / DAY_LOOK.skyDay).toBeGreaterThan(1.5);
    expect(DAY_LOOK.hazeDay).toBeLessThan(1);
    // Warmer sun, but mild.
    expect(DAY_LOOK.sunWarmDay).toBeGreaterThan(0);
    expect(DAY_LOOK.sunWarmDay).toBeLessThanOrEqual(0.08);
    expect(DAY_LOOK.lookSatDay).toBeLessThan(1.6);
    expect(DAY_LOOK.clearDay).toBeGreaterThan(NIGHT_LOOK.clearDay);
    // Desktop High the same way: more sun, less (and less blue) fill, a deeper sky.
    expect(HIGH_DAY.sun).toBeGreaterThan(1);
    expect(HIGH_DAY.hemi).toBeLessThanOrEqual(1);
    expect(HIGH_DAY.env).toBeLessThan(1);
    const rgb = (h: number): number[] => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
    const [r, g, b] = rgb(HIGH_DAY.hemiColor);
    expect(b - r).toBeLessThan(0x30);
    expect(g).toBeGreaterThan(r - 1);
    expect(rgb(HIGH_DAY.top)[2]).toBeLessThan(0xff);
  });
});
