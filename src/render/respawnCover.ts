/**
 * The respawn cut (pure: no Three.js, no DOM; tested in tests/respawnCover.test.ts).
 *
 * After a death or an arrest the camera jumps to the hospital or a police station. Everything round
 * the new spot (interior chunks, car models) used to be built in the first frame there: a ~140 ms
 * hitch, then rooms and cars popping in. Now:
 *  - the screen fades to black over the last moments of the death screen (`dying`);
 *  - a camera cut (`cut`: a jump of more than CUT_DIST) starts a catch-up: the renderer builds the
 *    near set a time budget per frame, nearest first (no build is forced into one frame);
 *  - if the cut came under the black, the black stays up until the near set is ready (`ready`) or
 *    CATCH_UP_MAX seconds have passed, then fades out.
 * A cut with no black (a teleport, the metro) still gets the catch-up budgets, just no cover.
 */

/** A camera move longer than this in one frame is a cut (m). */
export const CUT_DIST = 60;
/** Fade to black over the death screen's last seconds (s before the respawn). */
export const COVER_LEAD = 0.7;
/** Fade in / out times (s). */
export const COVER_IN = 0.45;
export const COVER_OUT = 0.35;
/** Longest the black is held after a cut while the near set is built (s). */
export const CATCH_UP_MAX = 2.5;
/** Build time per frame (ms) for interiors and for cars while catching up behind the black. */
export const CATCH_UP_STREAM_MS = 12;
export const CATCH_UP_CARS_MS = 10;

export interface CoverState {
  /** 0 clear .. 1 black. */
  cover: number;
  /** Seconds of catch-up left (0: none). */
  catchUp: number;
  /** The black is held for this catch-up. */
  hold: boolean;
  /** The near set just became ready under the black this frame (restart the temporal histories). */
  readyNow: boolean;
}

export function newCover(): CoverState {
  return { cover: 0, catchUp: 0, hold: false, readyNow: false };
}

/**
 * One frame. `dying`: the death / arrest screen is about to cut to the respawn. `cut`: the camera
 * jumped this frame. `ready`: nothing near the camera is still waiting to be built.
 */
export function stepCover(s: CoverState, dt: number, dying: boolean, cut: boolean, ready: boolean): void {
  s.readyNow = false;
  if (cut) {
    s.catchUp = CATCH_UP_MAX;
    s.hold = s.cover > 0.5;
  } else if (s.catchUp > 0) {
    s.catchUp = Math.max(0, s.catchUp - dt);
    if (ready) {
      if (s.hold) s.readyNow = true;
      s.catchUp = 0;
    }
    if (s.catchUp === 0) s.hold = false;
  }
  const want = dying || (s.hold && s.catchUp > 0) ? 1 : 0;
  if (want > s.cover) s.cover = Math.min(1, s.cover + dt / COVER_IN);
  else if (want < s.cover) s.cover = Math.max(0, s.cover - dt / COVER_OUT);
}

/** Catching up after a cut (build budgets instead of forced builds). */
export function catchingUp(s: CoverState): boolean {
  return s.catchUp > 0;
}
