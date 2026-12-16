import { describe, expect, it } from 'vitest';
import { CAM_SLIDE_MAX, CAM_SLIDE_SWING, CAM_TURN_LEAD_MAX, chaseYawTarget, expLag, FOLLOW_MAX_SPEED, followStep } from '../src/render/chaseFollow';
import { Rng } from '../src/core/rng';

/** Drive a target at `speed` with the given frame times; returns the lag (target - camera) per frame. */
function chase(speed: number, dts: number[], k: number, step: (pos: number, t: number, pt: number, dt: number) => number): number[] {
  let target = 0;
  let cam = -speed / k;
  const lags: number[] = [];
  for (const dt of dts) {
    const prev = target;
    target += speed * dt;
    cam = step(cam, target, prev, dt);
    lags.push(target - cam);
  }
  return lags;
}
const sd = (a: number[]) => {
  const m = a.reduce((s, x) => s + x, 0) / a.length;
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length);
};

describe('chase camera follow', () => {
  // Frame times that wobble between 60, 45 and 30 fps (vsync misses, busy frames).
  const rng = new Rng(7);
  const dts = Array.from({ length: 600 }, () => [1 / 60, 1 / 45, 1 / 30][Math.floor(rng.next() * 3)]);
  const k = 14;

  it('keeps the car at the same distance at 50 m/s however the frame time wobbles', () => {
    const lag = chase(50, dts, k, (p, t, pt, dt) => followStep(p, t, pt, dt, k)).slice(30);
    expect(sd(lag)).toBeLessThan(1e-6);
    expect(lag[lag.length - 1]).toBeCloseTo(50 / k, 6);
    // The plain exponential ease it replaces rocked the car back and forth by tenths of a metre.
    const old = chase(50, dts, k, (p, t, _pt, dt) => p + (t - p) * (1 - Math.exp(-k * dt))).slice(30);
    expect(sd(old)).toBeGreaterThan(0.05);
    expect(Math.max(...old) - Math.min(...old)).toBeGreaterThan(0.2);
    expect(expLag(50, 1 / 60, k) - expLag(50, 1 / 30, k)).toBeGreaterThan(0.3);
  });

  it('with the target still it is the old ease (same rate, same settling)', () => {
    for (const dt of [1 / 144, 1 / 60, 1 / 20]) {
      const p = followStep(-3, 0, 0, dt, k);
      expect(p).toBeCloseTo(-3 * Math.exp(-k * dt), 9);
    }
  });

  it('a jump (respawn, teleport) is eased, not tracked at the speed it implies', () => {
    // 400 m in one frame: the camera keeps the ordinary lag and makes up the rest smoothly.
    const p1 = followStep(0, 400, 0, 1 / 60, k);
    const lead = FOLLOW_MAX_SPEED / k;
    expect(400 - p1).toBeGreaterThan(lead);
    expect(p1).toBeGreaterThan(0);
    let p = p1;
    for (let i = 0; i < 200; i++) p = followStep(p, 400, 400, 1 / 60, k);
    expect(p).toBeCloseTo(400, 3);
  });

  it('a paused frame (dt 0) leaves the camera where it is', () => {
    expect(followStep(5, 9, 7, 0, k)).toBe(5);
  });
});

describe('chase camera yaw', () => {
  it('sits behind the car at rest and when driving straight', () => {
    expect(chaseYawTarget(1, 0, 0, 0, 0)).toBeCloseTo(1);
    expect(chaseYawTarget(1, 0, 0, 30, 30)).toBeCloseTo(1);
  });

  it('looks back when reversing', () => {
    expect(chaseYawTarget(0.5, 0, 0, 5, -5)).toBeCloseTo(0.5 + Math.PI);
  });

  it('leads into a turn, by a capped amount, faded in with speed', () => {
    const left = chaseYawTarget(0, 0, 0.6, 20, 20);
    expect(left).toBeGreaterThan(0.05); // turning left: looks left of the nose
    expect(chaseYawTarget(0, 0, -0.6, 20, 20)).toBeCloseTo(-left);
    expect(chaseYawTarget(0, 0, 5, 20, 20)).toBeCloseTo(CAM_TURN_LEAD_MAX);
    expect(chaseYawTarget(0, 0, 0.6, 2, 2)).toBeCloseTo(0);
  });

  it('swings towards where a sliding car is going, more than the turn lead, capped', () => {
    const drift = chaseYawTarget(0, 0.5, 0, 20, 18);
    expect(drift).toBeCloseTo(0.5 * CAM_SLIDE_SWING);
    expect(drift).toBeGreaterThan(CAM_TURN_LEAD_MAX);
    expect(chaseYawTarget(0, 2, 0, 20, 5)).toBeCloseTo(CAM_SLIDE_MAX * CAM_SLIDE_SWING);
    // Continuous in speed (no snap as the swing fades in).
    let prev = chaseYawTarget(0, 0.5, 0.5, 0, 0);
    for (let s = 0.1; s < 15; s += 0.1) {
      const y = chaseYawTarget(0, 0.5, 0.5, s, s);
      expect(Math.abs(y - prev)).toBeLessThan(0.02);
      prev = y;
    }
  });
});
