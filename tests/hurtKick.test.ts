import { describe, expect, it } from 'vitest';
import { kickHurt, newHurtKick, stepHurtKick } from '../src/render/hurtKick';

describe('camera flinch on a hit (render-only)', () => {
  it('a head shot kicks up and rolls away from the shooter, then settles', () => {
    const k = newHurtKick();
    kickHurt(k, 'shot', 'head', 20, 1);
    let peakP = 0, peakR = 0;
    for (let i = 0; i < 6; i++) {
      stepHurtKick(k, 1 / 60);
      peakP = Math.max(peakP, k.pitch);
      peakR = Math.min(peakR, k.roll);
    }
    expect(peakP).toBeGreaterThan(0.01);
    expect(peakR).toBeLessThan(-0.005);
    for (let i = 0; i < 120; i++) stepHurtKick(k, 1 / 60);
    expect(k.active).toBe(false);
    expect(k.pitch).toBe(0);
  });

  it('a fall dips the view; many hits stay capped', () => {
    const k = newHurtKick();
    kickHurt(k, 'fall', undefined, 30, 0);
    stepHurtKick(k, 1 / 30);
    expect(k.dip).toBeGreaterThan(0.05);
    for (let i = 0; i < 50; i++) kickHurt(k, 'shot', 'head', 50, 1);
    for (let i = 0; i < 10; i++) stepHurtKick(k, 1 / 60);
    expect(k.pitch).toBeLessThanOrEqual(0.06);
    expect(Math.abs(k.roll)).toBeLessThanOrEqual(0.05);
  });
});
