/**
 * What a tap (click) or a drop does on the inventory screen: pure, no DOM, so the mouse and a finger share one
 * rule and it can be tested.
 *
 * Tap-tap (the main flow on a touch screen): tap a thing to select it, then tap where it should go: a key
 * (empty or not), the backpack's area (off a key / out of the stash) or the stash's area (into it). With a
 * mouse (`place` false) only an empty key takes the selection on a tap, as it always did; a tap on a full
 * key selects that key, and a tap on a column's background does nothing.
 */
import type { InvOp } from './inventory';

export type InvWhere = 'pack' | 'key' | 'stash';
export type InvSel = { where: InvWhere; i: number } | null;
/** What was tapped: a cell (pack / stash entry, a key: `empty` when nothing is on it) or a column's background. */
export type InvCell = { w: InvWhere; i: number; empty?: boolean };
export type InvTarget = InvCell | { w: 'packArea' | 'stashArea' };

/** A cell or key (not a column's background). */
export function isCell(t: InvTarget): t is InvCell {
  return t.w === 'pack' || t.w === 'key' || t.w === 'stash';
}

export interface TapResult {
  /** The selection afterwards. */
  sel: InvSel;
  /** What to ask `sim.inventoryOp` for (null: nothing changes in the game). */
  op: InvOp | null;
}

/** Put the selection on key `k`. */
export function bindOp(from: NonNullable<InvSel>, k: number): InvOp | null {
  if (from.where === 'key') return from.i === k ? null : { op: 'bind', fromKey: from.i, key: k };
  if (from.where === 'pack') return { op: 'bind', pack: from.i, key: k };
  return { op: 'bind', row: from.i, key: k };
}

/** Move `from` into the backpack (off its key / out of the stash), or null when it's already there. */
function toPack(from: NonNullable<InvSel>): InvOp | null {
  if (from.where === 'key') return { op: 'unbind', key: from.i };
  if (from.where === 'stash') return { op: 'take', row: from.i };
  return null;
}

/** Move `from` into the stash, or null when it's already there. */
function toStash(from: NonNullable<InvSel>): InvOp | null {
  if (from.where === 'key') return { op: 'store', key: from.i };
  if (from.where === 'pack') return { op: 'store', pack: from.i };
  return null;
}

const same = (a: InvSel, w: string, i: number) => !!a && a.where === w && a.i === i;

/**
 * A tap on `t` with `sel` selected. `place`: tap-tap placing (touch screens): a tap on a full key, or on a
 * column's background, moves the selection there.
 */
export function tapResult(sel: InvSel, t: InvTarget, place: boolean): TapResult {
  if (!isCell(t)) {
    if (!place || !sel) return { sel, op: null };
    const op = t.w === 'packArea' ? toPack(sel) : toStash(sel);
    return { sel: op ? null : sel, op };
  }
  if (t.w === 'key') {
    if (t.empty) {
      if (!sel) return { sel, op: null };
      const op = bindOp(sel, t.i);
      return { sel: { where: 'key', i: t.i }, op };
    }
    // A full key: placing moves something from the backpack or the stash onto it (what was there goes back);
    // a key tapped with another key selected just selects it (swapping keys is a drag).
    if (place && sel && sel.where !== 'key') return { sel: { where: 'key', i: t.i }, op: bindOp(sel, t.i) };
  }
  // A cell: select it, or tapped again, nothing selected.
  return { sel: same(sel, t.w, t.i) ? null : { where: t.w, i: t.i }, op: null };
}

/** A drag from `from` let go over `t`: the op to run (null: nothing). */
export function dropOp(from: NonNullable<InvSel>, t: InvTarget): InvOp | null {
  if (t.w === 'key') return bindOp(from, t.i);
  if (t.w === 'pack' || t.w === 'packArea') return toPack(from);
  return toStash(from);
}
