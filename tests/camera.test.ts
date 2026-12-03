import { describe, expect, it } from 'vitest';
import { wrapAngle } from '../src/core/math';

// The chase-cam target (mirrors GameRenderer.updateCamera): behind the car, leaning into a slide.
function chaseTarget(heading: number, vx: number, vz: number): number {
  const sp = Math.hypot(vx, vz);
  const slip = sp > 5 ? wrapAngle(Math.atan2(vx, vz) - heading) : 0;
  return heading + Math.max(-0.6, Math.min(0.6, slip)) * 0.35;
}

describe('chase camera', () => {
  it('stays behind the car driving due south, where angles wrap at +-180 degrees', () => {
    for (const h of [Math.PI - 0.01, -Math.PI + 0.01, Math.PI + 0.02]) {
      // Velocity just either side of south.
      for (const va of [Math.PI - 0.02, -Math.PI + 0.02]) {
        const t = chaseTarget(h, Math.sin(va) * 20, Math.cos(va) * 20);
        expect(Math.abs(wrapAngle(t - h))).toBeLessThan(0.05);
      }
    }
  });

  it('works with an unwrapped heading after many laps', () => {
    const h = 0.3 + Math.PI * 8; // four full turns
    const t = chaseTarget(h, Math.sin(0.3) * 20, Math.cos(0.3) * 20);
    expect(Math.abs(wrapAngle(t - h))).toBeLessThan(1e-9);
  });
});
