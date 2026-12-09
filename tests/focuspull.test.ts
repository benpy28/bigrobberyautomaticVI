import { describe, expect, it } from 'vitest';
import { FOCUS_AIM, FOCUS_CALM, newFocusPull, resetFocus, stepFocus } from '../src/render/focusPull';

const DT = 1 / 60;
function run(f: ReturnType<typeof newFocusPull>, target: (t: number) => number, secs: number, o = FOCUS_CALM, t0 = 0): number[] {
  const out: number[] = [];
  for (let i = 0; i < Math.round(secs / DT); i++) out.push(stepFocus(f, target(t0 + i * DT), DT, o));
  return out;
}

describe('focus puller', () => {
  it('ignores a brief occluder crossing the shot', () => {
    const f = newFocusPull(6);
    // A post at 2 m for 0.3 s, a passing car at 12 m for 0.4 s, then the subject again.
    const d = run(f, (t) => (t > 1 && t < 1.3 ? 2 : t > 2 && t < 2.4 ? 12 : 6), 4);
    for (const x of d) expect(Math.abs(x - 6)).toBeLessThan(0.05);
  });

  it('does not hunt on jitter round the subject', () => {
    const f = newFocusPull(8);
    let seed = 7;
    const noise = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
    const d = run(f, () => 8 * (1 + noise() * 0.08), 5);
    const lo = Math.min(...d), hi = Math.max(...d);
    expect(hi - lo).toBeLessThan(0.4);
    // and frame to frame it barely moves
    let step = 0;
    for (let i = 1; i < d.length; i++) step = Math.max(step, Math.abs(d[i] - d[i - 1]));
    expect(step).toBeLessThan(0.02);
  });

  it('racks to a lasting change, smoothly and without overshoot', () => {
    const f = newFocusPull(5);
    const d = run(f, (t) => (t < 0.5 ? 5 : 20), 4);
    expect(d[Math.round(0.9 / DT)]).toBeLessThan(5.1); // still holding before the hold time is up
    expect(d[d.length - 1]).toBeCloseTo(20, 1);
    let step = 0;
    for (let i = 1; i < d.length; i++) {
      expect(d[i]).toBeGreaterThanOrEqual(d[i - 1] - 1e-9); // monotonic
      expect(d[i]).toBeLessThanOrEqual(20 + 1e-6); // no overshoot
      step = Math.max(step, d[i] - d[i - 1]);
    }
    expect(step).toBeLessThan(1); // never a jump
  });

  it('follows a slow drift (walking towards the camera) without stepping', () => {
    const f = newFocusPull(10);
    const d = run(f, (t) => 10 - t, 6);
    expect(d[d.length - 1]).toBeLessThan(6.5);
    expect(d[d.length - 1]).toBeGreaterThan(3.5);
  });

  it('aiming racks sooner than calm framing', () => {
    const a = newFocusPull(5);
    const c = newFocusPull(5);
    const da = run(a, () => 30, 1, FOCUS_AIM);
    const dc = run(c, () => 30, 1, FOCUS_CALM);
    expect(da[da.length - 1]).toBeGreaterThan(dc[dc.length - 1] + 5);
  });

  it('a jump cut snaps', () => {
    const f = newFocusPull(5);
    resetFocus(f, 40);
    expect(stepFocus(f, 40, DT, FOCUS_CALM)).toBeCloseTo(40, 5);
  });
});
