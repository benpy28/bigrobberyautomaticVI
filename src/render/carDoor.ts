/**
 * The driver's door swing (pure, render-only): opens briskly while someone gets in, gets out or is
 * dragged out, stays open a moment after, then is pulled shut with a little slam (it speeds up as it
 * closes and bounces once on the seal).
 */

/** Widest the door opens (rad, ~65 degrees). */
export const DOOR_MAX = 1.13;
/** Seconds to swing fully open. */
const OPEN_TIME = 0.26;
/** Seconds to pull it shut. */
const CLOSE_TIME = 0.42;
/** How long it stays open once nobody needs it. */
const HOLD = 0.4;

export interface DoorState {
  /** 0 shut .. 1 open (progress along the swing). */
  a: number;
  /** Seconds left to keep it open. */
  hold: number;
  /** Seconds since it shut (for the bounce on the seal), -1 = settled. */
  shut: number;
}

export function newDoor(): DoorState {
  return { a: 0, hold: 0, shut: -1 };
}

/** Advance the door; `want` = someone is using it now. Returns the hinge angle (rad, 0 = shut). */
export function stepDoor(s: DoorState, want: boolean, dt: number): number {
  if (want) s.hold = HOLD;
  else s.hold = Math.max(0, s.hold - dt);
  const open = want || s.hold > 0;
  if (open) {
    s.a = Math.min(1, s.a + dt / OPEN_TIME);
    s.shut = -1;
  } else if (s.a > 0) {
    s.a = Math.max(0, s.a - dt / CLOSE_TIME);
    if (s.a === 0) s.shut = 0;
  } else if (s.shut >= 0) {
    s.shut += dt;
    if (s.shut > 0.25) s.shut = -1;
  }
  if (s.a > 0) {
    // fast near shut, slow near fully open: opening eases out against the check strap, closing
    // starts gently and speeds into the frame
    const e = 1 - (1 - s.a) * (1 - s.a);
    return DOOR_MAX * e;
  }
  // a small rebound off the seal just after it shuts
  if (s.shut >= 0) return 0.035 * Math.sin((s.shut / 0.25) * Math.PI) * (1 - s.shut / 0.25);
  return 0;
}

/** Whether the door needs drawing at all (open, or still bouncing shut). */
export function doorShown(s: DoorState): boolean {
  return s.a > 0 || s.shut >= 0;
}
