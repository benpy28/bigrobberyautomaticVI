import { describe, expect, it } from 'vitest';
import { letterStrokes } from '../src/render/landmarks';
import { LANDMARKS } from '../src/world/roadPlan';

describe('civic name boards (landmarks.ts letterStrokes)', () => {
  it('spells every landmark name in full: every letter has strokes, inside its own cell', () => {
    for (const l of LANDMARKS) {
      const letters = [...l.name.toUpperCase()].filter((c) => c !== ' ');
      const { strokes, width } = letterStrokes(l.name);
      expect(strokes.length).toBeGreaterThanOrEqual(letters.length * 2);
      let x = 0;
      for (const ch of l.name.toUpperCase()) {
        if (ch !== ' ') {
          const mine = strokes.filter(([cx]) => cx >= x - 1e-6 && cx <= x + 4 + 1e-6);
          expect(mine.length, `${l.name}: ${ch}`).toBeGreaterThan(0);
        }
        x += ch === ' ' ? 3.2 : 5.6;
      }
      for (const [cx, cy, len] of strokes) {
        expect(cx).toBeGreaterThanOrEqual(0);
        expect(cx).toBeLessThanOrEqual(width);
        expect(cy).toBeGreaterThanOrEqual(0);
        expect(cy).toBeLessThanOrEqual(6);
        expect(len).toBeGreaterThan(0);
      }
    }
  });
  it('lays letters out left to right at a fixed pitch', () => {
    expect(letterStrokes('I').width).toBeCloseTo(4, 6);
    expect(letterStrokes('II').width).toBeCloseTo(9.6, 6);
    expect(letterStrokes('I I').width).toBeCloseTo(12.8, 6);
    // A letter outside the alphabet takes its place but draws nothing.
    expect(letterStrokes('?').strokes).toHaveLength(0);
  });
});
