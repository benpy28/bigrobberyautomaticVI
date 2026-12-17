import { describe, expect, it } from 'vitest';
import { LIGHT_SWITCH_ELEV, SKY_KEYS, magentaCast, skyColours, sunElevation } from '../src/render/skyKeys';

const sweep = (): number[] => Array.from({ length: 1000 }, (_, i) => i / 1000);
const luma = (c: number[]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

describe('plain sky day cycle', () => {
  it('keys are in order and cover the day', () => {
    expect(SKY_KEYS[0].t).toBe(0);
    expect(SKY_KEYS[SKY_KEYS.length - 1].t).toBe(1);
    for (let i = 1; i < SKY_KEYS.length; i++) expect(SKY_KEYS[i].t).toBeGreaterThan(SKY_KEYS[i - 1].t);
  });

  it('never tints the light or the sky magenta (the old dusk key turned the city pink)', () => {
    for (const t of sweep()) {
      const k = skyColours(t);
      for (const [name, c] of [['hemi', k.hemi], ['sun', k.sun], ['horizon', k.horizon], ['top', k.top]] as const) {
        expect(magentaCast(c), `${name} at t=${t}`).toBeLessThan(0.04);
      }
    }
    // The old key (horizon 0xb4407a, hemi 0xa07ad0) fails the same check.
    expect(magentaCast([0xb4 / 255, 0x40 / 255, 0x7a / 255])).toBeGreaterThan(0.04);
    expect(magentaCast([0xa0 / 255, 0x7a / 255, 0xd0 / 255])).toBeGreaterThan(0.04);
  });

  it('the directional light is dim where it swaps between sun and moon', () => {
    for (const t of sweep()) {
      const e = sunElevation(t);
      if (Math.abs(e - LIGHT_SWITCH_ELEV) < 0.01) expect(skyColours(t).sunI, `t=${t}`).toBeLessThan(0.25);
    }
  });

  it('once the sun is down the light is cool moonlight and the sky is dark', () => {
    for (const t of sweep()) {
      if (sunElevation(t) > -0.2) continue;
      const k = skyColours(t);
      expect(k.sun[2], `t=${t}`).toBeGreaterThanOrEqual(k.sun[0]);
      expect(k.hemi[2], `t=${t}`).toBeGreaterThanOrEqual(k.hemi[0]);
      expect(luma(k.top), `t=${t}`).toBeLessThan(0.1);
      expect(k.sunI).toBeLessThan(0.5);
    }
  });

  it('the sun is warm near the horizon and white at midday', () => {
    const golden = skyColours(0.728).sun;
    expect(golden[0]).toBeGreaterThan(golden[2] + 0.3);
    const noon = skyColours(0.5).sun;
    expect(noon[0] - noon[2]).toBeLessThan(0.2);
    expect(skyColours(0.5).sunI).toBeGreaterThan(2);
  });

  it('is continuous (no jumps between neighbouring moments)', () => {
    let prev = skyColours(0);
    for (const t of sweep().slice(1)) {
      const k = skyColours(t);
      expect(Math.abs(k.sunI - prev.sunI), `t=${t}`).toBeLessThan(0.15);
      for (let j = 0; j < 3; j++) expect(Math.abs(k.horizon[j] - prev.horizon[j]), `t=${t}`).toBeLessThan(0.12);
      prev = k;
    }
  });
});
