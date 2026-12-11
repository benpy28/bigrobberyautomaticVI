/**
 * Key rebinding (pure; tests/keymap.test.ts). Each action has a default key (its "logical" code, the one
 * the game reads: InputManager, main.ts, the HUD's prompts) and the physical key you press for it. The
 * InputManager translates a physical key to its logical code as the event comes in, so nothing else
 * changes; the HUD shows the physical key in its prompts (`promptKey`).
 *
 * Binding a key another action uses swaps the two. A key no action uses any more (you moved F to Y and
 * nothing took F) does nothing. Escape, the digit keys (weapon keys 1-9) and F1-F12 can't be bound.
 * Stored as only the changed actions (action id -> code) under KEYS_KEY.
 */

export const KEYS_KEY = 'bra6-keys-v1';

export interface Bindable {
  id: string;
  label: string;
  /** Its default (and logical) key code. */
  code: string;
}

export const BINDABLE: readonly Bindable[] = [
  { id: 'up', label: 'Forward / accelerate', code: 'KeyW' },
  { id: 'down', label: 'Back / brake', code: 'KeyS' },
  { id: 'left', label: 'Left', code: 'KeyA' },
  { id: 'right', label: 'Right', code: 'KeyD' },
  { id: 'sprint', label: 'Sprint', code: 'ShiftLeft' },
  { id: 'jump', label: 'Jump / handbrake', code: 'Space' },
  { id: 'interact', label: 'Get in / out, board', code: 'KeyF' },
  { id: 'use', label: 'Use / hold (rob, buy, fish...)', code: 'KeyE' },
  { id: 'talk', label: 'Talk', code: 'KeyT' },
  { id: 'provoke', label: 'Provoke', code: 'KeyG' },
  { id: 'horn', label: 'Horn / hands up / siren', code: 'KeyH' },
  { id: 'reload', label: 'Reload / radio', code: 'KeyR' },
  { id: 'cycle', label: 'Next weapon', code: 'KeyQ' },
  { id: 'fire', label: 'Fire (keyboard)', code: 'KeyJ' },
  { id: 'aim', label: 'Aim (keyboard)', code: 'KeyK' },
  { id: 'detonate', label: 'Detonate', code: 'KeyX' },
  { id: 'phone', label: 'Phone', code: 'KeyP' },
  { id: 'map', label: 'City map', code: 'KeyM' },
  { id: 'bag', label: 'Inventory', code: 'KeyI' },
  { id: 'mute', label: 'Mute', code: 'KeyN' },
];

const BY_ID = new Map(BINDABLE.map((b) => [b.id, b]));

/** Action id -> physical code, only where it differs from the default. */
export type Bindings = Record<string, string>;

/** Can this key be bound at all? */
export function bindableCode(code: string): boolean {
  if (!code || code === 'Escape' || code === 'Tab' || /^Digit\d$/.test(code) || /^Numpad\d$/.test(code) || /^F\d{1,2}$/.test(code)) return false;
  return /^(Key[A-Z]|Space|Shift(Left|Right)|Control(Left|Right)|Alt(Left|Right)|Arrow(Up|Down|Left|Right)|Backquote|Minus|Equal|Bracket(Left|Right)|Backslash|Semicolon|Quote|Comma|Period|Slash|CapsLock|Enter|Backspace)$/.test(code);
}

/** The physical key for an action. */
export function physicalOf(b: Bindings, id: string): string {
  return b[id] ?? BY_ID.get(id)?.code ?? '';
}

/** Bind an action to a key: a key another action has is swapped onto this one's old key. */
export function bindKey(b: Bindings, id: string, code: string): Bindings {
  const me = BY_ID.get(id);
  if (!me || !bindableCode(code)) return { ...b };
  const old = physicalOf(b, id);
  const out: Bindings = { ...b };
  for (const a of BINDABLE) if (a.id !== id && physicalOf(b, a.id) === code) out[a.id] = old;
  out[id] = code;
  for (const a of BINDABLE) if (out[a.id] === a.code) delete out[a.id];
  return out;
}

/** Junk in, valid bindings out (unknown actions and unbindable codes dropped; no two actions on one key). */
export function sanitizeBindings(raw: unknown): Bindings {
  let out: Bindings = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, code] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof code === 'string' && BY_ID.has(id) && bindableCode(code)) out = bindKey(out, id, code);
  }
  return out;
}

/**
 * Physical code -> logical code for the InputManager ('' = this key does nothing now). Null when
 * nothing is rebound (the codes pass straight through).
 */
export function remapTable(b: Bindings): Map<string, string> | null {
  if (!Object.keys(b).length) return null;
  const m = new Map<string, string>();
  for (const a of BINDABLE) m.set(physicalOf(b, a.id), a.code);
  for (const a of BINDABLE) if (!m.has(a.code)) m.set(a.code, '');
  return m;
}

/** A key code as a short label: KeyF -> F, ShiftLeft -> Shift, ArrowUp -> ↑. */
export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Shift')) return 'Shift';
  if (code.startsWith('Control')) return 'Ctrl';
  if (code.startsWith('Alt')) return 'Alt';
  const arrows: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
  return arrows[code] ?? code;
}

/**
 * What a prompt that names a default key ("F", "Space", "Shift") should show with these bindings: the
 * physical key for that action (unchanged when it isn't a bindable action's key, e.g. "Click", "1").
 */
export function promptKey(b: Bindings, shown: string): string {
  const code = shown.length === 1 && /[A-Z]/.test(shown) ? `Key${shown}` : shown === 'Shift' ? 'ShiftLeft' : shown;
  const a = BINDABLE.find((x) => x.code === code);
  return a ? keyLabel(physicalOf(b, a.id)) : shown;
}

/** The bindings in use (set by main.ts from storage; read by the HUD's prompts). View-side state. */
export const activeKeys: { b: Bindings } = { b: {} };
