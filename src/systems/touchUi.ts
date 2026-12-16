/**
 * Touch controls for phones and tablets (browser layer; the pure mapping lives in
 * `src/core/touch.ts`). Everything goes through the InputManager - virtual keys and an
 * analog stick written into the same `InputFrame` - never into the simulation directly.
 *
 * Layout (landscape):
 *  - left half: a floating stick that appears under the thumb (walk; push to the rim to
 *    sprint; steer when driving, and push up / down for gas / brake if no pedal is held),
 *  - right half: drag anywhere to look; FIRE also aims while you drag it,
 *  - bottom-right cluster: on foot FIRE, JUMP, AIM (gun out), WEAPON (tap: next, hold: holster);
 *    driving GAS, BRAKE, HANDBRAKE, HORN, RADIO, EXIT,
 *  - context buttons (F / E / T / G) only while the HUD prompt offers that key, labelled
 *    with the prompt's verb ("Jack", "Rob", "Talk"...),
 *  - top-left, beside the minimap: pause, map, phone, inventory.
 * Shop / locker rows and the full map are tappable; the map pans with one finger and pinches to zoom.
 *
 * Only built on touch devices (coarse pointer, or the first real touch); desktop is untouched.
 */
import './touch.css';
import type { Simulation } from '../game/simulation';
import type { InputManager } from '../core/input';
import { WEAPONS, carriedCount } from '../player/player';
import { magCapacity } from '../player/magazine';
import { countOf } from './inventory';
import { THROW_KINDS } from './throwables';

const THROW_IDS: ReadonlySet<string> = new Set(THROW_KINDS);
import {
  applyTouchMove, clampKnob, emptyPad, isTap, menuDigit, pinchToWheel, promptActions, stickVector, STICK_RADIUS,
  touchButtons, touchLook, type TouchButton,
} from '../core/touch';
import { detectTouch } from '../render/mobilePreset';

export interface TouchDeps {
  sim: Simulation;
  input: InputManager;
  /** The full-map canvas (pan / pinch while it is open). */
  mapEl: () => HTMLCanvasElement;
  mapOpen: () => boolean;
  /** Show the pause / start screen. */
  pause: () => void;
  /** Start or resume WebAudio (iOS only allows it inside a touch handler). */
  unlockAudio: () => void;
}

const SENS_KEY = 'bra6-touch-look';

/** Held keys for hold-buttons; taps are sent on release (or press, for instant ones). */
const HOLD: Partial<Record<TouchButton, string>> = { fire: 'KeyJ', jump: 'Space', handbrake: 'Space', horn: 'KeyH', handsup: 'KeyH', E: 'KeyE' };
const TAP: Partial<Record<TouchButton, string>> = { F: 'KeyF', T: 'KeyT', G: 'KeyG', X: 'KeyX', radio: 'KeyR', reload: 'KeyR' };

const DEFAULT_LABEL: Record<TouchButton, string> = {
  fire: 'FIRE', jump: 'JUMP', aim: 'AIM', weapon: '', reload: 'RELOAD', handsup: 'HANDS UP', gas: 'GAS', brake: 'BRAKE', handbrake: 'DRIFT', horn: 'HORN', radio: 'RADIO',
  F: 'Enter', E: 'Use', T: 'Talk', G: 'Provoke', X: 'Detonate',
};

interface Grab {
  kind: 'stick' | 'look' | 'button';
  button?: TouchButton;
  x0: number;
  y0: number;
  x: number;
  y: number;
  t0: number;
  travel: number;
}

export class TouchControls {
  enabled = false;
  sensitivity = 1;
  /** The stick's radius (px): STICK_RADIUS times the settings' stick size. */
  private stickR = STICK_RADIUS;
  private root!: HTMLElement;
  private stickEl!: HTMLElement;
  private knobEl!: HTMLElement;
  private buttons = new Map<TouchButton, HTMLElement>();
  private mapClose!: HTMLElement;
  private grabs = new Map<number, Grab>();
  private pad = emptyPad();
  private aimOn = false;
  private shownKey = '';
  private mapTouches = new Map<number, { x: number; y: number }>();

  constructor(private readonly d: TouchDeps) {
    if (detectTouch()) this.enable();
    else {
      // A touchscreen laptop or a browser that hides its pointer type: switch on at the first real touch.
      const first = () => {
        window.removeEventListener('touchstart', first);
        this.enable();
      };
      window.addEventListener('touchstart', first, { passive: true });
    }
  }

  private enable(): void {
    if (this.enabled) return;
    this.enabled = true;
    try {
      this.sensitivity = Number(window.localStorage.getItem(SENS_KEY)) || 1;
    } catch {
      /* storage blocked */
    }
    document.body.classList.add('touch');
    this.build();
    this.d.input.touchHook = (f) => applyTouchMove(f, this.pad, this.d.sim.mode.mode === 'driving');
    this.guardPage();
    this.startScreen();
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  // ---------------------------------------------------------------- DOM

  private build(): void {
    const root = document.createElement('div');
    root.id = 'touch';
    // Under #ui (so the phone, shop and full map stay on top and tappable), over the canvas.
    const ui = document.getElementById('ui');
    document.body.insertBefore(root, ui);
    this.root = root;
    this.stickEl = document.createElement('div');
    this.stickEl.className = 't-stick idle';
    this.knobEl = document.createElement('div');
    this.knobEl.className = 't-knob';
    this.stickEl.appendChild(this.knobEl);
    root.appendChild(this.stickEl);

    const sys = document.createElement('div');
    sys.className = 't-sys';
    root.appendChild(sys);
    const sysBtn = (cls: string, title: string, glyph: string, fn: () => void) => {
      const b = document.createElement('div');
      b.className = `t-sysbtn s-${cls}`;
      b.setAttribute('aria-label', title);
      b.innerHTML = glyph;
      b.dataset.sys = cls;
      sys.appendChild(b);
      this.sysFns.set(cls, fn);
    };
    sysBtn('pause', 'Pause', '<i class="g-pause"></i>', () => this.d.pause());
    sysBtn('map', 'Map', '<i class="g-map"></i>', () => this.d.input.virtualTap('KeyM'));
    sysBtn('phone', 'Phone', '<i class="g-phone"></i>', () => this.d.input.virtualTap('KeyP'));
    sysBtn('bag', 'Inventory', '<i class="g-bag"></i>', () => this.d.input.virtualTap('KeyI'));

    const all: TouchButton[] = ['fire', 'jump', 'aim', 'handsup', 'weapon', 'reload', 'gas', 'brake', 'handbrake', 'horn', 'radio', 'F', 'E', 'T', 'G', 'X'];
    for (const id of all) {
      const b = document.createElement('div');
      b.className = `t-btn b-${id}`;
      b.dataset.b = id;
      b.innerHTML = `<span class="t-key">${id.length === 1 ? id : ''}</span><span class="t-lbl">${DEFAULT_LABEL[id]}</span>`;
      b.style.display = 'none';
      root.appendChild(b);
      this.buttons.set(id, b);
    }

    root.addEventListener('touchstart', (e) => this.onStart(e), { passive: false });
    root.addEventListener('touchmove', (e) => this.onMove(e), { passive: false });
    root.addEventListener('touchend', (e) => this.onEnd(e), { passive: false });
    root.addEventListener('touchcancel', (e) => this.onEnd(e), { passive: false });

    // Full map: a close button on top of it, one finger pans, two pinch.
    this.mapClose = document.createElement('div');
    this.mapClose.className = 't-mapclose';
    this.mapClose.textContent = '✕';
    this.mapClose.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.d.input.virtualTap('KeyM');
    });
    (ui ?? document.body).appendChild(this.mapClose);
    const map = this.d.mapEl();
    map.addEventListener('touchstart', (e) => this.mapTouch(e), { passive: false });
    map.addEventListener('touchmove', (e) => this.mapTouch(e), { passive: false });
    map.addEventListener('touchend', (e) => this.mapTouch(e), { passive: false });
    map.addEventListener('touchcancel', (e) => this.mapTouch(e), { passive: false });

    // Shop and gun-locker rows: tap a row = its number key; the pager = Q. A drag scrolls the list instead.
    let down: { x: number; y: number; t: number } | null = null;
    document.addEventListener('pointerdown', (e) => {
      down = (e.target as HTMLElement | null)?.closest?.('.hud .shop') ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
    });
    document.addEventListener('pointerup', (e) => {
      const t = e.target as HTMLElement | null;
      if (!down || !t?.closest?.('.hud .shop') || !isTap(Math.hypot(e.clientX - down.x, e.clientY - down.y), Math.min(250, performance.now() - down.t))) return;
      down = null;
      const b = t.closest('.item')?.querySelector('b');
      const dg = b ? menuDigit(b.textContent ?? '') : -1;
      const row = t.closest<HTMLElement>('[data-locker]');
      if (t.closest('[data-inv]')) this.d.input.virtualTap('KeyI'); // the locker: everything in it, tap-tap
      else if (dg >= 0) this.d.input.virtualTap(dg < 9 ? `Digit${dg + 1}` : 'Digit0');
      else if (row && this.d.sim.lockerOpen) {
        // A gun in the locker: pick it (Q steps the pick through the list and back to none).
        const n = this.d.sim.player.locker.length + 1;
        this.lockerTaps = (((Number(row.dataset.locker) - this.d.sim.lockerPick) % n) + n) % n;
      } else if (t.closest('.pager:not(.note)')) this.d.input.virtualTap('KeyQ');
    });
  }

  /** Q presses still to send to move the locker pick to the tapped row (one per sim step). */
  private lockerTaps = 0;
  private sysFns = new Map<string, () => void>();

  /** No page scroll, pinch-zoom, double-tap zoom, long-press callouts or text selection. */
  private guardPage(): void {
    const stop = (e: Event) => e.preventDefault();
    document.addEventListener('gesturestart', stop, { passive: false } as AddEventListenerOptions);
    document.addEventListener('gesturechange', stop, { passive: false } as AddEventListenerOptions);
    document.addEventListener('dblclick', stop, { passive: false });
    document.addEventListener('contextmenu', stop);
    document.addEventListener(
      'touchmove',
      (e) => {
        // The start screen (on very short screens), shop lists and the inventory's lists may scroll; nothing else does.
        if (!(e.target as HTMLElement | null)?.closest?.('#overlay, .hud .shop, .inv-grid, .inv-panel')) e.preventDefault();
      },
      { passive: false },
    );
    // iOS: audio only starts from a touch, and is suspended again after the app is backgrounded.
    document.addEventListener('touchend', () => this.d.unlockAudio(), { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.releaseAll();
        this.d.pause();
      }
    });
  }

  /** Start screen: touch wording, look sensitivity, fullscreen + landscape on play. */
  private startScreen(): void {
    const play = document.getElementById('play');
    if (play) {
      play.textContent = 'TAP TO PLAY';
      play.addEventListener('click', () => this.goFullscreen());
    }
    const panel = document.querySelector('#overlay .panel');
    if (panel) {
      const help = document.createElement('div');
      help.className = 'touch-help';
      help.innerHTML =
        '<div><b>Left thumb</b> move · push to the edge to sprint · steer</div><div><b>Right thumb</b> drag to look · buttons appear when you can use them</div>';
      panel.querySelector('.controls')?.after(help);
      // (Look speed lives in Settings now: Camera & controls.)
      const row = panel.querySelector('#settings-btn')?.parentElement;
      if (row) {
        if (!isStandalone()) {
          const fs = document.createElement('button');
          fs.className = 'small';
          fs.textContent = 'Full screen';
          const hint = document.createElement('p');
          hint.className = 'fs-hint';
          hint.hidden = true;
          fs.addEventListener('click', () => {
            if (this.goFullscreen()) return;
            // iPhone Safari: pages can't go full screen; a home-screen web app can.
            const framed = window.top !== window.self;
            hint.innerHTML = framed
              ? 'iPhone can\'t make an embedded page full screen. Tap <b>Open on its own</b>, then in Safari tap <b>Share → Add to Home Screen</b> and start the game from the new icon.'
              : 'On iPhone: tap <b>Share</b> (the square with the arrow) → <b>Add to Home Screen</b>, then start the game from the new icon. It runs full screen, no browser bars.';
            if (framed) {
              const open = document.createElement('button');
              open.className = 'small';
              open.textContent = 'Open on its own';
              open.addEventListener('click', () => window.open(location.href, '_blank'));
              hint.appendChild(document.createElement('br'));
              hint.appendChild(open);
            }
            hint.hidden = false;
          });
          row.appendChild(document.createTextNode(' '));
          row.appendChild(fs);
          row.after(hint);
        }
      }
    }
    const rot = document.createElement('div');
    rot.id = 'rotate';
    rot.innerHTML = '<div class="rot-phone"></div><div>Turn your phone sideways</div>';
    document.body.appendChild(rot);
  }

  /** Try real full screen; false when this browser can't (iPhone Safari pages, or a frame that isn't allowed). */
  private goFullscreen(): boolean {
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    const doc = document as Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null };
    let ok = false;
    try {
      if (document.fullscreenElement || doc.webkitFullscreenElement) ok = true;
      else if (el.requestFullscreen && document.fullscreenEnabled !== false) {
        ok = true;
        void el.requestFullscreen({ navigationUI: 'hide' }).then(() => this.lockLandscape()).catch(() => {});
      } else if (el.webkitRequestFullscreen && doc.webkitFullscreenEnabled) {
        ok = true;
        el.webkitRequestFullscreen();
      }
    } catch {
      ok = false;
    }
    this.lockLandscape();
    return ok || isStandalone();
  }

  private lockLandscape(): void {
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    try {
      void o?.lock?.('landscape').catch(() => {});
    } catch {
      /* unsupported (iOS): the rotate hint covers it */
    }
  }

  private resize(): void {
    // The phone is 480 px tall: shrink it to fit a landscape screen.
    const s = Math.min(1, (window.innerHeight - 12) / 480);
    document.body.style.setProperty('--phs', s.toFixed(3));
  }

  // ---------------------------------------------------------------- touches

  private onStart(e: TouchEvent): void {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      const target = t.target as HTMLElement | null;
      const sys = target?.closest?.('[data-sys]') as HTMLElement | null;
      if (sys) {
        this.sysFns.get(sys.dataset.sys!)?.();
        continue;
      }
      const btnEl = target?.closest?.('[data-b]') as HTMLElement | null;
      const g: Grab = { kind: 'look', x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY, t0: performance.now(), travel: 0 };
      if (btnEl && btnEl.style.display !== 'none') {
        g.kind = 'button';
        g.button = btnEl.dataset.b as TouchButton;
        this.press(g.button, true);
      } else if (t.clientX < window.innerWidth * 0.45 && ![...this.grabs.values()].some((q) => q.kind === 'stick')) {
        g.kind = 'stick';
        // Keep the whole ring on screen.
        g.x0 = Math.max(this.stickR + 8, t.clientX);
        g.y0 = Math.min(window.innerHeight - this.stickR - 8, Math.max(this.stickR + 8, t.clientY));
        this.pad.stickActive = true;
        this.stickEl.classList.remove('idle');
        this.stickEl.style.transform = `translate(${g.x0}px, ${g.y0}px)`;
        this.updateStick(g);
      } else if ([...this.grabs.values()].some((q) => q.kind === 'look')) {
        continue; // one look finger at a time
      }
      this.grabs.set(t.identifier, g);
    }
  }

  private onMove(e: TouchEvent): void {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      const g = this.grabs.get(t.identifier);
      if (!g) continue;
      const dx = t.clientX - g.x;
      const dy = t.clientY - g.y;
      g.x = t.clientX;
      g.y = t.clientY;
      g.travel += Math.hypot(dx, dy);
      if (g.kind === 'stick') this.updateStick(g);
      else if (g.kind === 'look' || g.button === 'fire' || g.button === 'aim') this.look(dx, dy);
    }
  }

  private onEnd(e: TouchEvent): void {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      const g = this.grabs.get(t.identifier);
      if (!g) continue;
      this.grabs.delete(t.identifier);
      if (g.kind === 'stick') this.stickUp();
      else if (g.kind === 'button' && g.button) this.press(g.button, false, performance.now() - g.t0);
    }
  }

  private look(dx: number, dy: number): void {
    const l = touchLook(dx, dy, this.sensitivity);
    this.d.input.mouseDX += l.dx;
    this.d.input.mouseDY += l.dy;
  }

  private updateStick(g: Grab): void {
    const dx = g.x - g.x0;
    const dy = g.y - g.y0;
    this.pad.stick = stickVector(dx, dy, this.stickR);
    const k = clampKnob(dx, dy, this.stickR);
    this.knobEl.style.transform = `translate(${k.x}px, ${k.y}px)`;
    this.stickEl.classList.toggle('sprint', this.d.sim.mode.mode === 'onFoot' && this.pad.stick.mag >= 0.92);
  }

  private stickUp(): void {
    this.pad.stickActive = false;
    this.pad.stick = { x: 0, y: 0, mag: 0 };
    this.stickEl.classList.add('idle');
    this.stickEl.classList.remove('sprint');
    this.stickEl.style.transform = '';
    this.knobEl.style.transform = '';
  }

  private press(b: TouchButton, down: boolean, heldMs = 0): void {
    const input = this.d.input;
    this.buttons.get(b)?.classList.toggle('down', down || (b === 'aim' && this.aimOn));
    const hold = HOLD[b];
    if (hold) return input.virtualKey(hold, down);
    if (b === 'gas') this.pad.gas = down;
    else if (b === 'brake') this.pad.brake = down;
    else if (b === 'weapon') {
      if (!down) input.virtualTap(heldMs > 450 ? 'Digit0' : 'KeyQ'); // tap: next gun, hold: holster (key 0)
    } else if (down) {
      const tap = TAP[b];
      if (tap) input.virtualTap(tap);
      else if (b === 'aim') this.setAim(!this.aimOn);
    }
  }

  private setAim(on: boolean): void {
    this.aimOn = on;
    this.d.input.virtualKey('KeyK', on);
    this.buttons.get('aim')?.classList.toggle('down', on);
  }

  private releaseAll(): void {
    for (const g of this.grabs.values()) if (g.kind === 'button' && g.button) this.press(g.button, false);
    this.grabs.clear();
    this.stickUp();
    this.pad.gas = this.pad.brake = false;
    this.setAim(false);
  }

  private mapTouch(e: TouchEvent): void {
    e.preventDefault();
    const before = [...this.mapTouches.values()];
    for (const t of Array.from(e.changedTouches)) {
      if (e.type === 'touchend' || e.type === 'touchcancel') this.mapTouches.delete(t.identifier);
      else this.mapTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
    }
    const after = [...this.mapTouches.values()];
    if (e.type !== 'touchmove' || before.length !== after.length || !after.length) return;
    const cx = (p: { x: number; y: number }[]) => p.reduce((s, q) => s + q.x, 0) / p.length;
    const cy = (p: { x: number; y: number }[]) => p.reduce((s, q) => s + q.y, 0) / p.length;
    // The map follows the finger(s): the full map pans opposite to mouse movement.
    this.d.input.mouseDX -= cx(after) - cx(before);
    this.d.input.mouseDY -= cy(after) - cy(before);
    if (after.length >= 2) {
      const dist = (p: { x: number; y: number }[]) => Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      this.d.input.wheel += pinchToWheel(dist(before), dist(after));
    }
  }

  // ---------------------------------------------------------------- per frame

  /** After the HUD has updated: show the buttons that do something right now. */
  /** Settings: stick size (1 = the default 116 px ring). */
  setStickScale(k: number): void {
    this.stickR = STICK_RADIUS * k;
    if (!this.stickEl) return;
    const d = this.stickR * 2;
    this.stickEl.style.width = this.stickEl.style.height = `${d}px`;
    this.stickEl.style.margin = `${-this.stickR}px 0 0 ${-this.stickR}px`;
  }

  update(): void {
    if (!this.enabled) return;
    const sim = this.d.sim;
    if (!sim.lockerOpen) this.lockerTaps = 0;
    else if (this.lockerTaps > 0 && !this.d.input.wasPressed('KeyQ')) {
      this.d.input.virtualTap('KeyQ');
      this.lockerTaps--;
    }
    const p = sim.player;
    const mode = sim.mode.mode;
    const promptEl = document.querySelector('.hud .prompt') as HTMLElement | null;
    const actions = promptEl && promptEl.style.display !== 'none' ? promptActions(promptEl.innerHTML) : [];
    const wpn = WEAPONS[p.weapon];
    const v = sim.playerVehicle;
    const list = touchButtons({
      driving: mode === 'driving',
      busy: mode === 'entering' || mode === 'exiting' || !!sim.riding || !!sim.metro || !!sim.climbing,
      dead: !!sim.death,
      tank: v?.spec.kind === 'tank',
      armed: !wpn.melee,
      carried: carriedCount(p) + 1, // + fists
      reloadable: !p.reload && p.mags[p.weapon] < magCapacity(wpn.id),
      menu: sim.inShopMenu() || sim.lockerOpen,
      wanted: sim.wanted.stars > 0,
      keys: actions.map((a) => a.key),
      throwReady: !!sim.throws.ready,
      throwables: p.keyItems.some((id, k) => p.slots[k] < 0 && !!id && THROW_IDS.has(id) && countOf(p.pack, id) > 0),
      stickies: sim.throws.placedStickies() > 0,
    });
    if (this.aimOn && !list.includes('aim')) this.setAim(false);
    const labels = new Map(actions.map((a) => [a.key, a.label]));
    if (mode === 'driving' && !labels.has('F')) labels.set('F', 'Exit');
    const fireLbl = sim.throws.ready ? (mode === 'driving' ? 'DROP' : 'THROW') : mode === 'driving' ? 'FIRE' : wpn.melee ? (wpn.id === 'fists' ? 'PUNCH' : 'HIT') : 'FIRE';
    // The WEAPON button names the gun and the rounds in it (the HUD readout is hidden on touch).
    const cap = magCapacity(wpn.id);
    const wLbl = sim.throws.hudLabel() ?? (cap > 0 ? `${wpn.label} ${p.reload ? '…' : p.mags[p.weapon]}` : mode === 'driving' ? 'Throwables' : wpn.label);
    const sig = `${mode}|${list.join(',')}|${[...labels].join(',')}|${fireLbl}|${wLbl}`;
    this.root.classList.toggle('driving', mode === 'driving');
    this.mapClose.style.display = this.d.mapOpen() ? 'flex' : 'none';
    if (sig === this.shownKey) return;
    this.shownKey = sig;
    for (const [id, el] of this.buttons) {
      const show = list.includes(id);
      if (!show && el.style.display !== 'none') {
        // A button that vanishes under a thumb lets go of its key.
        for (const [tid, g] of this.grabs) if (g.button === id) (this.press(id, false), this.grabs.delete(tid));
      }
      el.style.display = show ? '' : 'none';
    }
    const setLbl = (id: TouchButton, text: string) => {
      const l = this.buttons.get(id)?.querySelector('.t-lbl');
      if (l && l.textContent !== text) l.textContent = text;
    };
    for (const k of ['F', 'E', 'T', 'G'] as const) setLbl(k, labels.get(k) ?? DEFAULT_LABEL[k]);
    setLbl('fire', fireLbl);
    setLbl('weapon', wLbl);
    // Context buttons stack in a column, in the order they appear.
    let slot = 0;
    for (const k of ['F', 'E', 'T', 'G', 'X'] as const) {
      const el = this.buttons.get(k)!;
      if (list.includes(k)) el.style.setProperty('--slot', String(slot++));
    }
  }
}

/** Running as a home-screen web app (already full screen, no browser bars)? */
function isStandalone(): boolean {
  try {
    if ((navigator as Navigator & { standalone?: boolean }).standalone) return true;
    return window.matchMedia?.('(display-mode: fullscreen)').matches || window.matchMedia?.('(display-mode: standalone)').matches;
  } catch {
    return false;
  }
}
