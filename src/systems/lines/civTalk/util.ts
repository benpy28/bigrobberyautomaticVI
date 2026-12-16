/**
 * Helpers for writing the civilian talk banks: lines are written one per line in a
 * template string (no quoting per line), blank lines and surrounding spaces dropped.
 */
import type { Job, LineSet, When } from '../types';

/** One line per row of the text. */
export function L(text: string): string[] {
  return text.split('\n').map((s) => s.trim()).filter((s) => s.length > 0);
}

/** A set of lines under a filter. */
export function S(when: When | undefined, text: string): LineSet {
  return when ? { when, lines: L(text) } : { lines: L(text) };
}

/** A set of lines for one job, with an optional extra filter (age, sex, time...). */
export function J(job: Job, text: string, extra: Omit<When, 'job'> = {}): LineSet {
  return { when: { job, ...extra }, lines: L(text) };
}

/** What one job file gives: chat and comebacks. */
export interface JobLines {
  smalltalk: LineSet[];
  retort: LineSet[];
}
