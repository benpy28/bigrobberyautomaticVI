/** Helpers for the extra banks: one line per row of a template string. */
import type { Bank } from '../types';

/** Splits a block of text into lines: one per row, blank rows and edge spaces dropped. */
export function L(block: string): string[] {
  return block.split('\n').map((s) => s.trim()).filter((s) => s.length > 0);
}

/** Joins banks: sets under the same key are concatenated. */
export function join(...banks: Bank[]): Bank {
  const out: Bank = {};
  for (const b of banks) for (const k of Object.keys(b)) out[k] = (out[k] ?? []).concat(b[k]);
  return out;
}
