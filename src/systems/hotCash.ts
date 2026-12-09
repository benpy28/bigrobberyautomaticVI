/**
 * Hot money (pure): cash from a job the police are after isn't yours yet. It's kept apart from
 * your money until the heat is off, and lost if you're arrested or killed first.
 *
 * - It becomes yours the moment your stars drop to 0 after being wanted (you got away).
 * - If nobody ever came after you (no stars since you took it), it's yours after
 *   `HOT_CASH_SETTLE` s at 0 stars (long enough for a call or the alarm to come through).
 * - Any stars while you hold it restart that wait.
 */

/** Seconds at 0 stars, never wanted since the take, before hot money is yours. */
export const HOT_CASH_SETTLE = 15;

export interface HotCash {
  amount: number;
  /** Seconds at 0 stars since the last time you were wanted (or since the take). */
  clearFor: number;
  /** Wanted at some point since the take. */
  wanted: boolean;
}

export function newHotCash(): HotCash {
  return { amount: 0, clearFor: 0, wanted: false };
}

export function addHot(h: HotCash, amount: number, stars: number): void {
  h.amount += Math.max(0, Math.round(amount));
  h.clearFor = 0;
  h.wanted = h.wanted || stars > 0;
}

/** One step: returns the amount that just became yours (0 if none). */
export function stepHotCash(h: HotCash, stars: number, dt: number): number {
  if (h.amount <= 0) return 0;
  if (stars > 0) {
    h.wanted = true;
    h.clearFor = 0;
    return 0;
  }
  h.clearFor += dt;
  if (!h.wanted && h.clearFor < HOT_CASH_SETTLE) return 0;
  const a = h.amount;
  h.amount = 0;
  h.clearFor = 0;
  h.wanted = false;
  return a;
}

/** Arrested or killed with it: it's gone. Returns how much was lost. */
export function loseHot(h: HotCash): number {
  const a = h.amount;
  h.amount = 0;
  h.clearFor = 0;
  h.wanted = false;
  return a;
}
