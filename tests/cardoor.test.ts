import { describe, expect, it } from 'vitest';
import { DOOR_MAX, doorShown, newDoor, stepDoor } from '../src/render/carDoor';
import { ENTER_DURATION, EXIT_DURATION } from '../src/core/stateMachine';

const DT = 1 / 60;

describe('driver door swing', () => {
  it('is shut and hidden until someone uses it', () => {
    const s = newDoor();
    for (let i = 0; i < 30; i++) expect(stepDoor(s, false, DT)).toBe(0);
    expect(doorShown(s)).toBe(false);
  });

  it('is wide open within the time it takes to get in, and out', () => {
    for (const dur of [ENTER_DURATION, EXIT_DURATION]) {
      const s = newDoor();
      let ang = 0;
      for (let t = 0; t < dur * 0.9; t += DT) ang = stepDoor(s, true, DT);
      expect(ang).toBeGreaterThan(DOOR_MAX * 0.9);
      expect(ang).toBeLessThanOrEqual(DOOR_MAX);
    }
  });

  it('stays open a moment, then shuts with a small rebound and hides again', () => {
    const s = newDoor();
    for (let t = 0; t < 0.6; t += DT) stepDoor(s, true, DT);
    // held open briefly after the user is done
    expect(stepDoor(s, false, 0.2)).toBeCloseTo(DOOR_MAX, 5);
    let prev = DOOR_MAX, t = 0, minAng = 0;
    while (s.a > 0 && t < 2) {
      const a = stepDoor(s, false, DT);
      expect(a).toBeLessThanOrEqual(prev + 1e-9); // never swings back open while closing
      prev = a;
      t += DT;
    }
    expect(t).toBeLessThan(1);
    let bounced = false;
    while (doorShown(s) && t < 3) {
      const a = stepDoor(s, false, DT);
      if (a > 0.005) bounced = true;
      minAng = Math.min(minAng, a);
      t += DT;
    }
    expect(bounced).toBe(true);
    expect(minAng).toBeGreaterThanOrEqual(0); // never swings inside the body
    expect(doorShown(s)).toBe(false);
    expect(stepDoor(s, false, DT)).toBe(0);
  });

  it('closing speeds up into the frame (slam), opening slows at the check strap', () => {
    const s = newDoor();
    const open: number[] = [];
    for (let i = 0; i < 20; i++) open.push(stepDoor(s, true, DT));
    expect(open[1] - open[0]).toBeGreaterThan(open[14] - open[13]);
    stepDoor(s, false, 0.39);
    const close: number[] = [];
    while (s.a > 0) close.push(stepDoor(s, false, DT));
    const n = close.length;
    expect(close[n - 3] - close[n - 2]).toBeGreaterThan(close[0] - close[1]);
  });
});
