import { describe, expect, it } from 'vitest';
import { sidestep, type PedState } from '../src/ai/peds';

/**
 * Someone walking into a corner they can't get out of (a stopped van's nose on one side, the side
 * of a parked car on the other) used to slide back and forth there for minutes, and the van sat
 * waiting for them (seed 7, 2 minutes). After a few seconds of getting nowhere they step aside.
 */
const DT = 1 / 60;

function body(): PedState {
  return { x: 10, z: 10 } as PedState;
}

describe('getting out of a corner on foot', () => {
  it('someone walking but getting nowhere steps aside after a few seconds, the other way next time', () => {
    const p = body();
    const sides: number[] = [];
    let first = -1;
    for (let i = 0; i < 12 / DT; i++) {
      // Jostled about a little, never more than a step from where they started.
      p.x = 10 + Math.sin(i * 0.05) * 0.8;
      const k = sidestep(p, -1.3, 0, DT);
      if (k !== 0 && (sides.length === 0 || sides[sides.length - 1] !== k)) sides.push(k);
      if (k !== 0 && first < 0) first = i * DT;
    }
    expect(first).toBeGreaterThan(2.5);
    expect(first).toBeLessThan(3.5);
    // Both ways in turn.
    expect(sides.length).toBeGreaterThanOrEqual(2);
    expect(sides[0]).toBe(-sides[1]);
  });

  it('nobody walking along, or standing still on purpose, ever sidesteps', () => {
    const walker = body();
    const waiting = body();
    for (let i = 0; i < 30 / DT; i++) {
      walker.x += 1.3 * DT;
      expect(sidestep(walker, 1.3, 0, DT)).toBe(0);
      // (Waiting at the kerb for the lights: they don't want to go anywhere.)
      expect(sidestep(waiting, 0, 0, DT)).toBe(0);
    }
  });
});
