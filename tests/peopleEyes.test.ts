import { describe, expect, it } from 'vitest';
import { BLINK_TIME, blinkAt, EYE_PITCH_MAX, EYE_YAW_MAX, eyeLook, packEyes, type EyeLook } from '../src/render/peopleEyes';

// Ultra / desktop High: the eyes' turn in the head and blinks (render only, carried in the head bone's
// spare bottom row).

describe('peopleEyes', () => {
  it('blinks every few seconds, briefly, for everyone', () => {
    for (const seed of [0, 0.13, 0.5, 0.77, 0.999]) {
      let shut = 0, starts = 0, prev = 0, longestGap = 0, last = 0;
      const dt = 1 / 120;
      for (let t = 0; t < 120; t += dt) {
        const b = blinkAt(t, seed);
        expect(b).toBeGreaterThanOrEqual(0);
        expect(b).toBeLessThanOrEqual(1);
        if (b > 0.9) shut += dt;
        if (b > 0.5 && prev <= 0.5) {
          starts++;
          longestGap = Math.max(longestGap, t - last);
          last = t;
        }
        prev = b;
      }
      // ~15-40 blinks in two minutes, never more than ~8 s apart, shut well under 5% of the time
      expect(starts).toBeGreaterThan(15);
      expect(starts).toBeLessThan(45);
      expect(longestGap).toBeLessThan(8.5);
      expect(shut / 120).toBeLessThan(0.05);
    }
  });

  it('a blink is quick: down then up within BLINK_TIME', () => {
    let t0 = -1;
    for (let t = 0; t < 10 && t0 < 0; t += 0.001) if (blinkAt(t, 0.3) > 0) t0 = t;
    expect(t0).toBeGreaterThanOrEqual(0);
    let end = t0;
    while (blinkAt(end, 0.3) > 0) end += 0.001;
    expect(end - t0).toBeLessThanOrEqual(BLINK_TIME + 0.01);
  });

  it('the eyes take the rest of the turn, within their range, with small saccades', () => {
    const e: EyeLook = { yaw: 0, pitch: 0, blink: 0 };
    eyeLook(0.2, -0.1, 3, 0.4, false, e);
    expect(Math.abs(e.yaw - 0.2)).toBeLessThan(0.031);
    expect(Math.abs(e.pitch + 0.1)).toBeLessThan(0.021);
    eyeLook(2, -2, 3, 0.4, false, e);
    expect(e.yaw).toBe(EYE_YAW_MAX);
    expect(e.pitch).toBe(-EYE_PITCH_MAX);
    // fixating straight ahead the eyes still move a little now and then
    const seen = new Set<number>();
    for (let t = 0; t < 10; t += 0.1) seen.add(Math.round(eyeLook(0, 0, t, 0.4, false, e).yaw * 1e4));
    expect(seen.size).toBeGreaterThan(4);
    for (const v of seen) expect(Math.abs(v / 1e4)).toBeLessThanOrEqual(0.03);
  });

  it('the dead stare half-lidded', () => {
    const e = eyeLook(0.4, 0.2, 7, 0.1, true, { yaw: 0, pitch: 0, blink: 0 });
    expect(e.yaw).toBe(0);
    expect(e.blink).toBeGreaterThan(0.4);
    expect(e.blink).toBeLessThan(0.7);
  });

  it('packs into the head bone bottom row only', () => {
    const block = new Float32Array(25 * 16);
    packEyes({ yaw: -EYE_YAW_MAX, pitch: EYE_PITCH_MAX * 0.5, blink: 0.25 }, block, 4);
    expect([block[4 * 16 + 3], block[4 * 16 + 7], block[4 * 16 + 11]]).toEqual([-1, 0.5, 0.25]);
    let others = 0;
    for (let i = 0; i < block.length; i++) if (![4 * 16 + 3, 4 * 16 + 7, 4 * 16 + 11].includes(i)) others += Math.abs(block[i]);
    expect(others).toBe(0);
  });
});
