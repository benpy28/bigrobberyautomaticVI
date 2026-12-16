/**
 * What every phone app gives the shell (phone.ts). An app renders its body as an HTML string for the open
 * tab; the shell swaps it in only when it changed, keeps the scroll and the picked row in view, and owns
 * the common keys (↑↓ pick a row, ←→ tabs, Backspace home). Purely UI: apps read the simulation and change
 * it only through PlayerActions (`act`) or the waypoint (UI state).
 */
import type { Hint } from '../../ui/components';
import type { Simulation } from '../../game/simulation';
import type { PlayerAction } from '../../core/input';

/** Where the phone is: the app's tab and the picked row (apps may move `sel`). */
export interface PhoneNav {
  tab: string;
  sel: number;
}

export interface PhoneCtx {
  sim: Simulation;
  act: (a: PlayerAction) => void;
}

export interface PhoneApp {
  /** The body for this tab (HTML). Rows that can be picked carry `data-i`. */
  render(nav: PhoneNav, now: number): string;
  /** How many rows ↑↓ move through. */
  rows(nav: PhoneNav): number;
  /** A key for the app first (Enter, X, L; Rail Dash takes the arrows): true = handled. */
  key?(nav: PhoneNav, k: string): boolean;
  /** The desktop footer's key hints for this tab and row. */
  hints(nav: PhoneNav): Hint[];
  /** The tab draws itself (Rail Dash: a canvas, stepped and drawn every frame). */
  canvas?(nav: PhoneNav, dt: number): HTMLCanvasElement | null;
  /** The tab was opened (from the home screen or a tab change). */
  enter?(nav: PhoneNav): void;
}

/** Escape text for HTML. */
export function esc(t: string | number): string {
  return String(t).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);
}

/** One card row: tag line, title, detail, and the trailing bit (price, distance, verb). */
export function rowHtml(o: { i: number; sel: boolean; tag?: string; title: string; detail?: string; trail?: string; cls?: string; badge?: string }): string {
  return `<div class="ph-row${o.sel ? ' is-selected' : ''}${o.cls ? ` ${o.cls}` : ''}" data-i="${o.i}">`
    + `${o.tag || o.badge ? `<div class="ph-tag">${o.badge ? `<span class="ph-badge">${esc(o.badge)}</span>` : ''}${o.tag ? esc(o.tag) : ''}</div>` : ''}`
    + `<div class="ph-row-main"><b>${esc(o.title)}</b>${o.trail ? `<span class="ph-trail">${esc(o.trail)}</span>` : ''}</div>`
    + `${o.detail ? `<p>${esc(o.detail)}</p>` : ''}</div>`;
}

export const empty = (text: string) => `<div class="ph-empty">${esc(text)}</div>`;

/** Standard ↑↓ / Enter / ⌫ hints. */
export function listHints(enter: string | null, extra: Hint[] = []): Hint[] {
  return [{ keys: ['↑↓'], label: 'Choose' }, ...(enter ? [{ keys: ['Enter'], label: enter }] : []), ...extra, { keys: ['⌫'], label: 'Home' }];
}
