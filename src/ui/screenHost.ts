/**
 * The DOM side of the screen stack (rules: screenStack.ts, pure and tested). One keydown listener in the
 * CAPTURE phase on window, so it sees a key before the InputManager (or anything else) does:
 *  - Esc closes the top screen; a screen's own key (its keymap action's bound key) toggles it;
 *  - while a screen that captures everything is up, every other key goes to that screen (`key`) and none
 *    reaches the game; a live screen (the phone) takes only its own keys, the rest go on to the game;
 *  - with no screen up and Esc pressed, `onPause` (the browser's pointer-lock release does the rest).
 * Touch: the sys buttons tap the same keys (InputManager.virtualTap -> main.ts -> `toggle`), the ✕ and
 * the footer hints are buttons. The body gets `scr-open` and `scr-on-<id>` classes while screens are up.
 */
import { activeKeys } from '../core/keymap';
import type { Screen } from './screen';
import { ScreenStack, type ScreenId, type ScreenSpec } from './screenStack';

/** A screen as the host drives it. */
export interface HostedScreen {
  show(): void;
  hide(): void;
  /** A key while it's on top (physical code). */
  key?(code: string, e: KeyboardEvent): void;
  /** The shared frame, if it uses one (its ✕ closes through the stack). */
  frame?: Screen;
}

export class ScreenHost {
  readonly stack: ScreenStack;
  private readonly views = new Map<ScreenId, HostedScreen>();
  /** After every change (opened / closed ids): main.ts frees or takes back the pointer, clears keys. */
  onChange: ((opened: ScreenId[], closed: ScreenId[]) => void) | null = null;
  /** Esc with nothing open. */
  onPause: (() => void) | null = null;

  constructor(entries: readonly { spec: ScreenSpec; view: HostedScreen }[], touch: boolean) {
    this.stack = new ScreenStack(entries.map((e) => e.spec));
    for (const { spec, view } of entries) {
      this.views.set(spec.id, view);
      if (view.frame) {
        view.frame.touch = touch;
        view.frame.requestClose = () => this.stack.close(spec.id);
      }
    }
    this.stack.onChange = (opened, closed) => {
      for (const id of closed) this.views.get(id)?.hide();
      for (const id of opened) this.views.get(id)?.show();
      const body = document.body;
      body.classList.toggle('scr-open', this.stack.stack.length > 0);
      for (const id of this.views.keys()) body.classList.toggle(`scr-on-${id}`, this.stack.isOpen(id));
      this.onChange?.(opened, closed);
    };
    window.addEventListener('keydown', (e) => this.keydown(e), { capture: true });
  }

  toggle(id: ScreenId): boolean {
    return this.stack.toggle(id);
  }

  open(id: ScreenId): boolean {
    return this.stack.open(id);
  }

  close(id?: ScreenId): boolean {
    return this.stack.close(id ?? this.stack.top);
  }

  private keydown(e: KeyboardEvent): void {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    // Browser shortcuts and the F keys (F3 debug screen) always pass.
    if (e.ctrlKey || e.metaKey || e.altKey || /^F\d{1,2}$/.test(e.code)) return;
    // A held key repeating: only the screen's own keys repeat (arrows); never re-toggle a screen.
    if (e.repeat && (e.code === 'Escape' || this.stack.screenForKey(e.code, activeKeys.b))) {
      if (this.stack.top) this.swallow(e);
      return;
    }
    const r = this.stack.key(e.code, activeKeys.b);
    if (r.kind === 'pass') return;
    if (r.kind === 'pause') {
      this.onPause?.();
      return;
    }
    this.swallow(e);
    if (r.kind === 'local') this.views.get(r.id)?.key?.(e.code, e);
  }

  private swallow(e: KeyboardEvent): void {
    e.preventDefault();
    e.stopPropagation();
  }
}
