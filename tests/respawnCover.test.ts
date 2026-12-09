import { describe, expect, it } from 'vitest';
import { CATCH_UP_MAX, catchingUp, COVER_IN, COVER_OUT, newCover, stepCover } from '../src/render/respawnCover';

const DT = 1 / 60;

describe('respawn cover', () => {
  it('fades to black before the respawn, holds it over the cut until the near set is built, then clears', () => {
    const s = newCover();
    // The death screen's last moments: fade in.
    for (let t = 0; t < COVER_IN + 0.05; t += DT) stepCover(s, DT, true, false, true);
    expect(s.cover).toBe(1);
    // The cut: catch-up starts, the black is held while things are missing.
    stepCover(s, DT, false, true, false);
    expect(catchingUp(s)).toBe(true);
    for (let i = 0; i < 30; i++) stepCover(s, DT, false, false, false);
    expect(s.cover).toBe(1);
    // Ready: one frame flags it (histories restart), then it fades out.
    stepCover(s, DT, false, false, true);
    expect(s.readyNow).toBe(true);
    expect(catchingUp(s)).toBe(false);
    stepCover(s, DT, false, false, true);
    expect(s.readyNow).toBe(false);
    for (let t = 0; t < COVER_OUT + 0.05; t += DT) stepCover(s, DT, false, false, true);
    expect(s.cover).toBe(0);
  });

  it('never holds the black longer than CATCH_UP_MAX', () => {
    const s = newCover();
    for (let t = 0; t < 1; t += DT) stepCover(s, DT, true, false, false);
    stepCover(s, DT, false, true, false);
    let held = 0;
    while (s.cover > 0 && held < 10) {
      stepCover(s, DT, false, false, false);
      held += DT;
    }
    expect(held).toBeLessThan(CATCH_UP_MAX + COVER_OUT + 0.1);
    expect(held).toBeGreaterThan(CATCH_UP_MAX - 0.1);
  });

  it('a cut with no black (teleport, metro) catches up without covering the screen', () => {
    const s = newCover();
    stepCover(s, DT, false, true, false);
    expect(catchingUp(s)).toBe(true);
    for (let i = 0; i < 20; i++) stepCover(s, DT, false, false, false);
    expect(s.cover).toBe(0);
    stepCover(s, DT, false, false, true);
    expect(s.readyNow).toBe(false);
    expect(catchingUp(s)).toBe(false);
  });
});
