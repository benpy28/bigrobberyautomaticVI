/**
 * The screen stack (pure; tests/screenStack.test.ts). Every full screen (title, pause menu, settings,
 * controls, map, phone, inventory, shops) is one entry here, and these rules are the same for all of them:
 *  - its own key toggles it (the key of its keymap action, so a rebound key works; or fixed codes like Tab);
 *    pressing it while another screen is on top opens it over that one (the map from the phone, say);
 *  - Esc always closes the TOP screen, never jumps to the pause menu while one is up; with none open it is
 *    "pause" (the caller decides what that means); a screen that `stays` (the title screen) is left up;
 *  - closing a screen closes everything opened on top of it;
 *  - pausing is per screen (`pauses`): the game waits while any open screen pauses;
 *  - input capture (`capture`): 'all' = the game underneath gets no keys, mouse or taps at all (an empty
 *    InputFrame, `screenFrame`); 'own' = a LIVE screen (the game keeps running and you keep driving / looking)
 *    that takes only its `ownKeys` (the phone's arrows, Enter, Backspace...): those never reach the game.
 *
 * The DOM side (src/ui/screenHost.ts) feeds physical key codes in and shows / hides the screens.
 */
import { emptyInput, type InputFrame } from '../core/input';
import { physicalOf, type Bindings } from '../core/keymap';

export type ScreenId = 'title' | 'pause' | 'settings' | 'help' | 'map' | 'phone' | 'inventory' | 'shop';

export type Capture = 'all' | 'own';

export interface ScreenSpec {
  id: ScreenId;
  /** Keymap actions (BINDABLE ids) whose key toggles it. */
  actions: readonly string[];
  /** Fixed key codes that toggle it too (not rebindable, e.g. Tab). */
  codes: readonly string[];
  /** The game waits while it's open. */
  pauses: boolean;
  /** The pointer lock is let go while it's open (the mouse clicks the screen instead of turning the camera). */
  freesPointer: boolean;
  capture: Capture;
  /** capture 'own': the keys it takes from the game while open. */
  ownKeys: readonly string[];
  /** Esc doesn't close it (the title screen: the bottom of everything; Play leaves it). */
  stays?: boolean;
}

/**
 * Every screen and its rules, in one place. Only screens a caller registers with a ScreenStack are live;
 * the rest are here so later steps move them over with these rules (a one-line change to flip one).
 */
export const SCREEN_SPECS: Readonly<Record<ScreenId, ScreenSpec>> = {
  map: { id: 'map', actions: ['map'], codes: [], pauses: true, freesPointer: true, capture: 'all', ownKeys: [] },
  // The player's decision: the phone stays LIVE (usable mid-chase). It keeps the pointer (you can still
  // look around) and takes only its own keys.
  phone: {
    id: 'phone', actions: ['phone'], codes: [], pauses: false, freesPointer: false, capture: 'own',
    ownKeys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Backspace', 'KeyX', 'KeyL'],
  },
  inventory: { id: 'inventory', actions: ['bag'], codes: ['Tab'], pauses: true, freesPointer: true, capture: 'all', ownKeys: [] },
  // T at a clerk (src/ui/shopScreen.ts): Q no longer turns shop pages, number keys still buy that row
  shop: { id: 'shop', actions: [], codes: [], pauses: true, freesPointer: true, capture: 'all', ownKeys: [] },
  // The title screen is the bottom of the stack while it's up: Esc leaves it be (Play / Continue leaves it);
  // only Settings and Controls open over it (the caller's canOpen).
  title: { id: 'title', actions: [], codes: [], pauses: true, freesPointer: true, capture: 'all', ownKeys: [], stays: true },
  // Esc with nothing open opens it (the caller, on a 'pause' result); Esc on it resumes.
  pause: { id: 'pause', actions: [], codes: [], pauses: true, freesPointer: true, capture: 'all', ownKeys: [] },
  settings: { id: 'settings', actions: [], codes: [], pauses: true, freesPointer: true, capture: 'all', ownKeys: [] },
  // the controls sheet (from the pause menu and the title screen)
  help: { id: 'help', actions: [], codes: [], pauses: true, freesPointer: true, capture: 'all', ownKeys: [] },
};

/** What a key press did. 'local': the top screen should handle it itself; 'pass': it goes to the game. */
export type KeyResult =
  | { kind: 'opened'; id: ScreenId }
  | { kind: 'closed'; id: ScreenId }
  | { kind: 'pause' }
  | { kind: 'local'; id: ScreenId }
  | { kind: 'pass' };

export class ScreenStack {
  private readonly specs = new Map<ScreenId, ScreenSpec>();
  private list: ScreenId[] = [];
  /** May this screen open now (the caller's rule: not on the title screen, not under the inventory...). */
  canOpen: (id: ScreenId) => boolean = () => true;
  /** Called after every change with the screens opened and closed by it (in that order). */
  onChange: ((opened: ScreenId[], closed: ScreenId[]) => void) | null = null;

  constructor(specs: readonly ScreenSpec[]) {
    for (const s of specs) this.specs.set(s.id, s);
  }

  spec(id: ScreenId): ScreenSpec | undefined {
    return this.specs.get(id);
  }

  /** Bottom to top. */
  get stack(): readonly ScreenId[] {
    return this.list;
  }

  get top(): ScreenId | null {
    return this.list.length ? this.list[this.list.length - 1] : null;
  }

  isOpen(id: ScreenId): boolean {
    return this.list.includes(id);
  }

  /** The game waits: some open screen pauses. */
  get paused(): boolean {
    return this.list.some((id) => this.specs.get(id)!.pauses);
  }

  /** The pointer lock should be let go. */
  get freesPointer(): boolean {
    return this.list.some((id) => this.specs.get(id)!.freesPointer);
  }

  /** The strongest capture of the open screens ('none' with nothing open). */
  get capture(): Capture | 'none' {
    if (!this.list.length) return 'none';
    return this.list.some((id) => this.specs.get(id)!.capture === 'all') ? 'all' : 'own';
  }

  /** Open it on top (already open: everything above it closes, so it is the top). */
  open(id: ScreenId): boolean {
    if (!this.specs.has(id)) return false;
    if (this.isOpen(id)) {
      const closed = this.list.splice(this.list.indexOf(id) + 1).reverse();
      if (closed.length) this.onChange?.([], closed);
      return true;
    }
    if (!this.canOpen(id)) return false;
    this.list.push(id);
    this.onChange?.([id], []);
    return true;
  }

  /** Close it and everything opened on top of it (default: the top screen). */
  close(id: ScreenId | null = this.top): boolean {
    if (!id || !this.isOpen(id)) return false;
    const closed = this.list.splice(this.list.indexOf(id)).reverse();
    this.onChange?.([], closed);
    return true;
  }

  closeAll(): void {
    if (this.list.length) this.close(this.list[0]);
  }

  /** Its key: open if closed, close if open. */
  toggle(id: ScreenId): boolean {
    return this.isOpen(id) ? this.close(id) : this.open(id);
  }

  /** The screen this physical key toggles, if any. */
  screenForKey(code: string, b: Bindings): ScreenId | null {
    for (const s of this.specs.values()) {
      if (s.codes.includes(code) || s.actions.some((a) => physicalOf(b, a) === code)) return s.id;
    }
    return null;
  }

  /** A physical key press (with these key bindings). */
  key(code: string, b: Bindings = {}): KeyResult {
    const top = this.top;
    if (code === 'Escape') {
      if (!top) return { kind: 'pause' };
      if (this.specs.get(top)!.stays) return { kind: 'local', id: top };
      this.close(top);
      return { kind: 'closed', id: top };
    }
    const own = top ? this.specs.get(top)! : null;
    // A live screen's own keys are its own, even if a screen's toggle key shares them.
    if (own?.capture === 'own' && own.ownKeys.includes(code)) return { kind: 'local', id: own.id };
    const target = this.screenForKey(code, b);
    if (target) {
      if (this.isOpen(target)) {
        this.close(target);
        return { kind: 'closed', id: target };
      }
      if (this.open(target)) return { kind: 'opened', id: target };
    }
    if (top && this.capture === 'all') return { kind: 'local', id: top };
    return { kind: 'pass' };
  }
}

/**
 * The frame the game gets this step: with a screen that captures everything up, nothing but the camera
 * (no movement, fire, keys, actions); a live screen's keys never got into the frame, so it passes through.
 */
export function screenFrame(f: InputFrame, capture: Capture | 'none'): InputFrame {
  if (capture !== 'all') return f;
  const e = emptyInput();
  e.cameraYaw = f.cameraYaw;
  e.cameraPitch = f.cameraPitch;
  e.aimYaw = f.aimYaw;
  e.aimPitch = f.aimPitch;
  return e;
}
