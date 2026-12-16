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
  /**
   * A key while it's on top (physical code). Return false to leave the browser's own handling (Tab moves
   * the focus, Enter / Space press the focused button); anything else and the key's default is stopped.
   */
  key?(code: string, e: KeyboardEvent): boolean | void;
  /** While true every key (Esc and screen keys too) goes to `key` first: Settings waiting for a new key. */
  grabsKeys?(): boolean;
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
  /**
   * The key being handled right now (during onChange / onPause), else null. main.ts doesn't ask for the pointer
   * lock on Esc: the browser takes a lock granted inside an Esc press straight back (and that read as "pause").
   */
  handlingKey: string | null = null;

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
      // Stacked in the order they were opened (a screen opened from another is drawn over it); a screen
      // under another is `scr-under` (its card hidden, no second dim: menus.css).
      const list = this.stack.stack;
      list.forEach((id, i) => {
        const f = this.views.get(id)?.frame;
        if (!f) return;
        f.root.style.zIndex = String(40 + i);
        f.root.classList.toggle('scr-under', i < list.length - 1);
      });
      for (const id of closed) this.views.get(id)?.frame?.root.classList.remove('scr-under');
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
    this.handlingKey = e.code;
    try {
      this.handleKey(e);
    } finally {
      this.handlingKey = null;
    }
  }

  private handleKey(e: KeyboardEvent): void {
    const t = e.target as HTMLElement | null;
    const top = this.stack.top;
    const topView = top ? this.views.get(top) : undefined;
    if (topView?.grabsKeys?.() && !/^F\d{1,2}$/.test(e.code)) {
      this.swallow(e);
      topView.key?.(e.code, e);
      return;
    }
    // A slider keeps its arrow keys (Esc still closes the screen); text fields keep everything.
    if (t && t.tagName === 'INPUT' && (t as HTMLInputElement).type === 'range' && e.code !== 'Escape') {
      if (top) e.stopPropagation();
      return;
    }
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') && (t as HTMLInputElement).type !== 'range') return;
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
    if (r.kind === 'local') {
      e.stopPropagation();
      if (this.views.get(r.id)?.key?.(e.code, e) !== false) e.preventDefault();
      return;
    }
    this.swallow(e);
  }

  private swallow(e: KeyboardEvent): void {
    e.preventDefault();
    e.stopPropagation();
  }
}
