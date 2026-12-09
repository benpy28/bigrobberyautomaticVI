/**
 * The fence (pure: no Three.js, no DOM). Stolen goods (lifted phones and watches, heist jewellery) and
 * valuables sell to a fence for more than a pawn shop pays, and a fence takes them hot, but only
 * meets you when you're not wanted. A pawn shop won't touch anything stolen until it has cooled off
 * (HOT_GOODS_TIME in the simulation), and never heist jewellery.
 */
import type { ItemStack } from './inventory';

/** What the goods are worth on the street (each). */
export const STREET_VALUE: Record<string, number> = {
  stolen_phone: 240, stolen_watch: 340, jewellery: 160, gold_ring: 650, pocket_watch: 420,
};
/** A fence pays this share of street value; a pawn shop less. */
export const FENCE_RATE = 0.8;
export const PAWN_RATE = 0.45;
/** Goods a pawn shop never takes, however long you wait. */
export const FENCE_ONLY: ReadonlySet<string> = new Set(['jewellery']);
/** Stolen in the sense the pawn shop cares about (they cool off). */
export const STOLEN: ReadonlySet<string> = new Set(['stolen_phone', 'stolen_watch', 'jewellery']);
/** Minutes the fence waits at a meeting spot. */
export const MEET_WAIT = 300;
/** Seconds before you can call the fence again. */
export const CALL_AGAIN = 60;

export function fenceEach(id: string): number {
  return Math.round((STREET_VALUE[id] ?? 0) * FENCE_RATE);
}

export function pawnEach(id: string): number {
  return Math.round((STREET_VALUE[id] ?? 0) * PAWN_RATE);
}

/** Everything in the backpack a fence buys: id, how many, price each. */
export function fenceOffer(pack: readonly ItemStack[]): { id: string; n: number; each: number }[] {
  const m = new Map<string, number>();
  for (const s of pack) if (STREET_VALUE[s.id] !== undefined) m.set(s.id, (m.get(s.id) ?? 0) + s.n);
  return [...m].map(([id, n]) => ({ id, n, each: fenceEach(id) }));
}

/** Will a pawn shop buy this now? Not heist goods, and nothing stolen while it's still hot. */
export function pawnTakes(id: string, hot: boolean): boolean {
  if (FENCE_ONLY.has(id)) return false;
  return !(STOLEN.has(id) && hot);
}
