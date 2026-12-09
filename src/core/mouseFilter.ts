/**
 * Mouse-look outlier filter (pure, no DOM; tested in tests/mouseFilter.test.ts).
 *
 * Chromium (Chrome / Edge, notably on Windows) sometimes reports one bogus `movementX/Y` under pointer
 * lock: hundreds to thousands of pixels in a single event, right after the lock is (re)acquired, the
 * window regains focus or becomes visible again, or after a long frame hitch. Fed straight into the
 * camera that is an instant snap to a random direction. Real hand movement is continuous: even a fast
 * flick arrives as a run of moderate events, so a lone huge event is dropped, and events in the first
 * moments after the lock / focus changes are ignored.
 */

/** Ignore movement this long (ms) after pointer lock is acquired, focus returns or the tab is shown. */
export const SETTLE_MS = 120;
/** Any single event bigger than this (px, either axis) is checked against recent movement. */
export const SPIKE_PX = 220;
/** ...and dropped if it is this many times bigger than the recent typical event (plus slack). */
export const SPIKE_RATIO = 6;
/** No real event is this big (px): always dropped. */
export const HARD_MAX_PX = 1500;

export interface MouseFilterState {
  /** Time (ms) movement is accepted again (after a lock / focus change). */
  settleUntil: number;
  /** Recent typical event size (px), decaying average. */
  avg: number;
  /** Time (ms) of the last accepted event. */
  lastT: number;
  /** Events dropped so far (debug). */
  dropped: number;
}

export function newMouseFilter(): MouseFilterState {
  return { settleUntil: 0, avg: 0, lastT: -1e9, dropped: 0 };
}

/** Pointer lock acquired, window focused or tab shown at `t` ms: the next moments are untrusted. */
export function mouseResync(s: MouseFilterState, t: number): void {
  s.settleUntil = t + SETTLE_MS;
  s.avg = 0;
}

/**
 * One mousemove (movementX/Y at `t` ms). Returns true to use it, false to drop it. Keeps the average
 * of accepted events (it fades after a pause, so a flick from rest still has room: SPIKE_PX).
 */
export function acceptMouse(s: MouseFilterState, dx: number, dy: number, t: number): boolean {
  const m = Math.max(Math.abs(dx), Math.abs(dy));
  if (!Number.isFinite(m) || t < s.settleUntil || m > HARD_MAX_PX) {
    s.dropped++;
    return false;
  }
  // the average of recent event sizes, faded by the time since the last one (a pause resets it)
  const gap = Math.max(0, t - s.lastT);
  const recent = s.avg * Math.exp(-gap / 150);
  if (m > SPIKE_PX && m > SPIKE_RATIO * (recent + 15)) {
    s.dropped++;
    return false;
  }
  s.avg = recent * 0.7 + m * 0.3;
  s.lastT = t;
  return true;
}
