import { describe, expect, it } from 'vitest';
import { acceptMouse, HARD_MAX_PX, mouseResync, newMouseFilter, SETTLE_MS } from '../src/core/mouseFilter';

describe('mouse-look outlier filter', () => {
  it('passes ordinary movement and fast flicks that build up', () => {
    const s = newMouseFilter();
    let t = 1000;
    // slow look: small events at 1000 Hz
    for (let i = 0; i < 50; i++) expect(acceptMouse(s, 3, -1, (t += 1))).toBe(true);
    // a fast flick at 125 Hz polling: 40, 120, 260, 380, 300, 150 px per event
    for (const d of [40, 120, 260, 380, 300, 150]) expect(acceptMouse(s, d, 10, (t += 8))).toBe(true);
    // a flick from rest of up to ~220 px in the first event is still real
    t += 2000;
    expect(acceptMouse(s, -210, 5, t)).toBe(true);
    expect(s.dropped).toBe(0);
  });

  it('drops a lone huge jump in the middle of small movement (the Chromium pointer-lock spike)', () => {
    const s = newMouseFilter();
    let t = 1000;
    for (let i = 0; i < 30; i++) acceptMouse(s, 2, 1, (t += 4));
    expect(acceptMouse(s, -940, 12, (t += 4))).toBe(false);
    expect(acceptMouse(s, 2, 1, (t += 4))).toBe(true);
    expect(acceptMouse(s, 0, HARD_MAX_PX + 1, (t += 4))).toBe(false);
    expect(acceptMouse(s, NaN, 0, (t += 4))).toBe(false);
    expect(s.dropped).toBe(3);
  });

  it('ignores movement right after the lock is taken or focus returns', () => {
    const s = newMouseFilter();
    mouseResync(s, 5000);
    expect(acceptMouse(s, 600, 0, 5010)).toBe(false);
    expect(acceptMouse(s, 3, 0, 5000 + SETTLE_MS - 1)).toBe(false);
    expect(acceptMouse(s, 3, 0, 5000 + SETTLE_MS + 1)).toBe(true);
  });
});
