/**
 * Small DOM helpers on the design tokens (no framework). Styles in src/ui/screen.css:
 *  .ui-btn (.primary / .secondary / .danger / .ghost / .icon), .ui-tabs + .ui-tab, .ui-row, .ui-kbd,
 *  and one set of states for every control: .is-selected, .is-active, .is-disabled, :focus-visible, hover.
 * `hintItems` (pure) decides what a footer of key hints shows on desktop and on touch.
 */
import { activeKeys, keyLabel, physicalOf } from '../core/keymap';
import { icon, type IconName } from './icons';

export type ButtonKind = 'primary' | 'secondary' | 'danger' | 'ghost';

export function button(label: string, kind: ButtonKind = 'secondary', onClick?: () => void, ico?: IconName): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `ui-btn ${kind}`;
  b.innerHTML = `${ico ? icon(ico, 18) : ''}<span>${escapeHtml(label)}</span>`;
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

/** A round icon-only button (✕, ‹, legend...). */
export function iconButton(ico: IconName, label: string, onClick?: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ui-btn icon';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.innerHTML = icon(ico, 20);
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

/** A key as the player presses it: a keymap action id ('map') shows its bound key, else a code / text. */
export function keyText(k: string): string {
  const bound = physicalOf(activeKeys.b, k);
  if (bound) return keyLabel(bound);
  if (k === 'Escape') return 'Esc';
  return keyLabel(k);
}

export function keycap(k: string): string {
  return `<kbd class="ui-kbd">${escapeHtml(keyText(k))}</kbd>`;
}

export interface Tab {
  id: string;
  label: string;
}

export function tabs(list: readonly Tab[], active: string, onPick: (id: string) => void): HTMLElement {
  const nav = document.createElement('nav');
  nav.className = 'ui-tabs';
  nav.setAttribute('role', 'tablist');
  for (const t of list) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `ui-tab${t.id === active ? ' is-active' : ''}`;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(t.id === active));
    b.dataset.tab = t.id;
    b.textContent = t.label;
    b.addEventListener('click', () => onPick(t.id));
    nav.appendChild(b);
  }
  return nav;
}

/** One key hint in a screen's footer. */
export interface Hint {
  /** Keys (keymap action ids, codes or text: 'map', 'Escape', 'Wheel'). None: a plain note. */
  keys?: readonly string[];
  label: string;
  /** What it does: the hint is then a button (click / tap), not just a reminder. */
  run?: () => void;
  /** Touch: false = hidden there (mouse-only hints); a string = the wording there ('Pinch: zoom'). */
  touch?: boolean | string;
  /** Desktop: false = touch only. */
  desktop?: boolean;
  icon?: IconName;
}

export interface HintItem {
  /** Key caps to show (none on touch). */
  keys: readonly string[];
  label: string;
  /** A button (has an action) or a plain note. */
  action: boolean;
  icon?: IconName;
  hint: Hint;
}

/**
 * What the footer shows. Desktop: every hint with its key caps (actionable ones are clickable too).
 * Touch: no key caps (there's no keyboard), mouse-only hints left out, touch wording used; actionable
 * hints come first as 44 px buttons, the notes after them in one line.
 */
export function hintItems(hints: readonly Hint[], touch: boolean): HintItem[] {
  const out: HintItem[] = [];
  for (const h of hints) {
    if (touch ? h.touch === false : h.desktop === false) continue;
    const label = touch && typeof h.touch === 'string' ? h.touch : h.label;
    out.push({ keys: touch ? [] : (h.keys ?? []), label, action: !!h.run, icon: h.icon, hint: h });
  }
  if (touch) out.sort((a, b) => Number(b.action) - Number(a.action));
  return out;
}

export function hintBar(hints: readonly Hint[], touch: boolean): HTMLElement {
  const bar = document.createElement('div');
  bar.className = 'ui-hints';
  const notes: string[] = [];
  for (const it of hintItems(hints, touch)) {
    if (touch && !it.action) {
      notes.push(escapeHtml(it.label));
      continue;
    }
    const el = document.createElement(it.action ? 'button' : 'span');
    el.className = it.action ? 'ui-hint act' : 'ui-hint';
    if (it.action) (el as HTMLButtonElement).type = 'button';
    el.innerHTML = `${it.keys.map(keycap).join('')}${it.icon && touch ? icon(it.icon, 18) : ''}<span>${escapeHtml(it.label)}</span>`;
    if (it.hint.run) el.addEventListener('click', it.hint.run);
    bar.appendChild(el);
  }
  if (notes.length) {
    const n = document.createElement('span');
    n.className = 'ui-hint note';
    n.innerHTML = notes.join(' · ');
    bar.appendChild(n);
  }
  return bar;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** Arrow keys in a menu: move the focus to the next / previous enabled button inside `root` (wraps). */
export function focusStep(root: HTMLElement, d: number): void {
  const list = [...root.querySelectorAll<HTMLElement>('button:not([disabled]):not([hidden])')].filter((b) => b.offsetParent !== null);
  if (!list.length) return;
  const i = list.indexOf(document.activeElement as HTMLElement);
  const next = i < 0 ? (d > 0 ? 0 : list.length - 1) : (i + d + list.length) % list.length;
  list[next].focus();
}

/** A small headed group in a screen's body ('' = no heading). */
export function section(title: string, cls = ''): { el: HTMLElement; body: HTMLElement } {
  const el = document.createElement('section');
  el.className = `ui-sec ${cls}`.trim();
  if (title) {
    const h = document.createElement('h3');
    h.className = 'ui-sec-title';
    h.textContent = title;
    el.appendChild(h);
  }
  const body = document.createElement('div');
  body.className = 'ui-sec-body';
  el.appendChild(body);
  return { el, body };
}
