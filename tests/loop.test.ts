import { describe, expect, it } from 'vitest';
import { FixedStepper, MAX_STEPS_PER_FRAME, STEP } from '../src/core/loop';

describe('FixedStepper', () => {
  it('runs whole steps and returns the interpolation alpha', () => {
    let n = 0;
    const s = new FixedStepper(() => n++);
    const a = s.advance(STEP * 2.5);
    expect(n).toBe(2);
    expect(a).toBeCloseTo(0.5, 6);
    // The leftover half step carries over.
    s.advance(STEP * 0.6);
    expect(n).toBe(3);
  });

  it('caps catch-up after a slow frame (no spiral of death)', () => {
    let n = 0;
    const s = new FixedStepper(() => n++);
    s.advance(1.0);
    expect(n).toBe(MAX_STEPS_PER_FRAME);
    // The backlog is dropped, not carried into the next frames.
    n = 0;
    s.advance(STEP);
    expect(n).toBeLessThanOrEqual(2);
  });

  it('alternates 1 and 2 steps at 40 fps, with alpha in [0, 1)', () => {
    let n = 0;
    const s = new FixedStepper(() => n++);
    const counts: number[] = [];
    for (let i = 0; i < 40; i++) {
      const before = n;
      const a = s.advance(1 / 40);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(1);
      counts.push(n - before);
    }
    expect(Math.min(...counts)).toBe(1);
    expect(Math.max(...counts)).toBe(2);
    expect(n).toBeGreaterThanOrEqual(59);
  });
});
