import { describe, expect, it } from 'vitest';
import { FALL, KnockTracker, RISE } from '../src/render/knockPose';

describe('knock pose (render-only)', () => {
  it('falls flat, stays down, then gets up through a kneel', () => {
    const k = new KnockTracker();
    const dt = 1 / 60;
    expect(k.update(1, false, 0, 0, 0, dt)).toBeNull();
    // shoved along the way they face (+Z at heading 0): onto their front
    let s = k.update(1, true, 0, 0, 6, dt)!;
    expect(s.dir).toBe(1);
    for (let t = 0; t < FALL + 0.1; t += dt) s = k.update(1, true, 0.3, 0, 2, dt)!;
    expect(s.lie).toBeCloseTo(1, 5);
    expect(s.heading).toBe(0); // frozen while sliding
    let maxKneel = 0;
    let n = 0;
    let r = k.update(1, false, 0.3, 0, 0, dt);
    while (r && n++ < 200) {
      maxKneel = Math.max(maxKneel, r.kneel);
      r = k.update(1, false, 0.3, 0, 0, dt);
    }
    expect(r).toBeNull();
    expect(n * dt).toBeGreaterThan(RISE - 0.1);
    expect(maxKneel).toBeGreaterThan(0.8);
    expect(k.size).toBe(0);
  });

  it('a shove from in front (or none) topples them backwards', () => {
    const k = new KnockTracker();
    expect(k.update(2, true, 0, 0, -5, 1 / 60)!.dir).toBe(-1);
    expect(k.update(3, true, 0, 0, 0, 1 / 60)!.dir).toBe(-1);
  });
});
