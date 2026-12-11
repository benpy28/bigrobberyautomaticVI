/**
 * The "Phone" graphics preset (render-only: the simulation is identical on every setting).
 *
 * It is Low (no shadows, no antialiasing, no post, the short 470 m view and the Low car /
 * interior draw distances, none of the Ultra-only HD builds) with a sharper but capped
 * resolution and a dynamic-resolution governor that trades pixels for frame rate.
 *
 * Auto-selected on touch devices unless the player picked a setting on the start
 * screen; Ultra is never chosen automatically. No Three.js import here, so the pure
 * parts are tested in Node.
 */
import { nextQuality, QUALITY_LABEL, type Quality } from './quality';

export type Preset = Quality | 'phone';

const KEY = 'bra6-gfx';

/** Pixel ratio bounds for the phone preset (an iPhone screen is 3x; 1.3x looks sharp enough at arm's length). */
export const PHONE_RATIO = { start: 1.3, min: 0.75, max: 1.5 };

/** Which preset to use: URL flag, then the saved choice, then Phone on touch / High elsewhere. */
export function choosePreset(params: URLSearchParams, stored: string | null, touch: boolean): Preset {
  for (const p of ['phone', 'low', 'high', 'ultra'] as const) if (params.has(p)) return p;
  if (stored === 'phone' || stored === 'low' || stored === 'high' || stored === 'ultra') return stored;
  return touch ? 'phone' : 'high';
}

/** The renderer's base setting for a preset. */
export function presetQuality(p: Preset): Quality {
  return p === 'phone' ? 'low' : p;
}

/** Start-screen button: desktop keeps Low -> High -> Ultra; touch devices get Phone first in the loop. */
export function nextPreset(p: Preset, touch: boolean): Preset {
  if (p === 'phone') return 'low';
  if (touch && p === 'ultra') return 'phone';
  return nextQuality(p);
}

export const PRESET_LABEL: Record<Preset, string> = { ...QUALITY_LABEL, phone: 'Phone' };

/** Browser: is this a touch-first device (phone / tablet)? */
export function detectTouch(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const mq = (q: string) => !!window.matchMedia?.(q).matches;
    if (mq('(pointer: coarse)')) return true;
    // Embedded viewers (in-app web views) don't always report a coarse primary pointer.
    if (mq('(any-pointer: coarse)') && !mq('(hover: hover) and (pointer: fine)')) return true;
    const ua = navigator.userAgent || '';
    if ((navigator.maxTouchPoints || 0) > 0 && /iPhone|iPad|iPod|Android|Mobile/i.test(ua)) return true;
    // iPadOS reports itself as a Mac with touch points.
    if ((navigator.maxTouchPoints || 0) > 1 && /Macintosh/.test(ua) && !mq('(hover: hover) and (pointer: fine)')) return true;
  } catch {
    /* old browsers */
  }
  return false;
}

export function loadPreset(touch: boolean): Preset {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(KEY);
  } catch {
    /* storage blocked */
  }
  return choosePreset(new URLSearchParams(location.search), stored, touch);
}

export function savePreset(p: Preset): void {
  try {
    window.localStorage.setItem(KEY, p);
  } catch {
    /* storage unavailable */
  }
}

/**
 * Dynamic resolution step: given the current pixel ratio and the average frame time
 * over the last window, the next ratio. Drops quickly under ~50 fps, creeps back up
 * only with clear headroom (no ping-pong), always within [min, max].
 */
export function nextPixelRatio(current: number, avgFrameMs: number, min = PHONE_RATIO.min, max = PHONE_RATIO.max): number {
  let r = current;
  if (avgFrameMs > 1000 / 48) r -= avgFrameMs > 1000 / 30 ? 0.2 : 0.1;
  else if (avgFrameMs < 1000 / 58) r += 0.05;
  r = Math.round(Math.max(min, Math.min(max, r)) * 100) / 100;
  return r;
}

export interface ResolutionTarget {
  renderer: { getPixelRatio(): number; setPixelRatio(r: number): void };
  resize(): void;
}

/** Watches frame times and adjusts the canvas resolution every couple of seconds. */
export class DynamicResolution {
  private acc = 0;
  private frames = 0;
  private settle = 3; // let shaders compile and the city stream in first

  constructor(private readonly view: ResolutionTarget, private readonly min = PHONE_RATIO.min, private readonly max = PHONE_RATIO.max) {}

  /** Call once per rendered frame with its real duration in seconds. */
  frame(dt: number): void {
    if (dt <= 0 || dt > 0.25) return; // paused, a tab switch or a hitch: not a measure of the GPU
    if (this.settle > 0) {
      this.settle -= dt;
      return;
    }
    this.acc += dt;
    this.frames++;
    if (this.acc < 2) return;
    const avgMs = (this.acc / this.frames) * 1000;
    this.acc = 0;
    this.frames = 0;
    const cur = this.view.renderer.getPixelRatio();
    const next = nextPixelRatio(cur, avgMs, this.min, this.max);
    if (Math.abs(next - cur) > 0.001) {
      this.view.renderer.setPixelRatio(next);
      this.view.resize();
    }
  }
}

/** Apply the phone preset on top of a Low renderer. */
export function applyPhonePreset(view: ResolutionTarget, safe = false): DynamicResolution {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const r = safe ? SAFE_MODE.ratio : PHONE_RATIO;
  view.renderer.setPixelRatio(Math.min(dpr, r.start));
  view.resize();
  return new DynamicResolution(view, Math.min(dpr, r.min), Math.min(dpr, r.max));
}

/**
 * Ultra on a phone (the player chose it, past a warning): the full Ultra pipeline, but a
 * 3x screen would push 9x the pixels through every post pass, so the resolution starts
 * at 1.5x and the same governor trades sharpness for frame rate (0.6x - 1.75x: every post target is
 * full size, so the top of the range is capped for memory too: see budget.ts).
 */
export const ULTRA_TOUCH_RATIO = { start: 1.5, min: 0.6, max: 1.75 };

export function applyUltraTouch(view: ResolutionTarget): DynamicResolution {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  view.renderer.setPixelRatio(Math.min(dpr, ULTRA_TOUCH_RATIO.start));
  view.resize();
  return new DynamicResolution(view, Math.min(dpr, ULTRA_TOUCH_RATIO.min), Math.min(dpr, ULTRA_TOUCH_RATIO.max));
}

/** Shown before switching a touch device to Ultra, and under the button while it's on. */
export const ULTRA_PHONE_WARNING =
  'Ultra is built for desktop graphics cards. On a phone expect a low frame rate, a hot phone and fast battery drain, ' +
  'and Safari may reload the page if it runs out of memory. The resolution drops automatically to keep it playable.';

/**
 * Crash guard: every preset on a phone or tablet, Ultra on a desktop. A tab that iOS kills for memory (or a GPU that dies) while the game builds,
 * compiles or starts playing would crash again on every reload with no way back to the menu and no word
 * on why. Each start leaves a mark before anything is built (the city included); play clears it once it
 * has run `BOOT_OK_AFTER` seconds unpaused. A mark still there at the next start means the last one never
 * got that far: the start screen says where it stopped (bootTrail.ts) and this start goes one step
 * lighter (`bootGuard`): Ultra -> Phone (touch) / High (desktop); High -> Phone; Low / Phone -> Phone
 * in safe mode (`SAFE_MODE`: lower resolution, shorter view, plainer rooms).
 * Picking a preset under Graphics leaves safe mode.
 */
export const BOOT_OK_AFTER = 15;

/** localStorage: the start mark ('pending' until play has run a while) and safe mode ('1'). */
export const BOOT_KEY = 'bra6-ultra-boot';
export const SAFE_KEY = 'bra6-safe-gfx';

/**
 * Safe mode (after a crashed start on Low / Phone): what is turned down. Render-only, like every preset.
 * `ratio`: the Phone pixel-ratio range (it was 1.3 / 0.75-1.5); `view`: camera far plane and car / room
 * draw distances scaled by this; `dressing`: false = the rooms' dressing (~51k boxes on Phone) is left
 * out and only its solid pieces are drawn, one plain box each (~32k).
 */
export const SAFE_MODE = { ratio: { start: 1, min: 0.6, max: 1.1 }, view: 0.8, dressing: false } as const;

export interface BootDecision {
  preset: Preset;
  /** Start in safe mode. */
  safe: boolean;
  /** The last start crashed and this one was made lighter (save the new preset / safe flag, say so). */
  fellBack: boolean;
  /** The last start never got going (a crash, or a page closed while loading): show where it stopped. */
  crashed: boolean;
  /** What to do with the stored mark. */
  mark: 'set' | 'clear' | 'keep';
}

/**
 * `pending`: the last start's mark was found; `safe`: safe mode is on; `fromUrl`: the preset came from the
 * URL (?ultra, ?phone...: dev / testing, no fallback and no mark).
 */
export function bootGuard(preset: Preset, pending: boolean, safe: boolean, fromUrl: boolean, touch: boolean): BootDecision {
  if (fromUrl) return { preset, safe, fellBack: false, crashed: pending, mark: 'keep' };
  // Guarded: every start on a phone / tablet, Ultra on a desktop. (A desktop on Low / High is left alone: a
  // page closed from the menu would read as a crash next time and drop the setting for nothing.)
  const guarded = (p: Preset) => touch || p === 'ultra';
  if (!guarded(preset)) return { preset, safe, fellBack: false, crashed: false, mark: 'clear' };
  if (!pending) return { preset, safe, fellBack: false, crashed: false, mark: 'set' };
  let next: Preset = preset;
  let nextSafe = safe;
  if (preset === 'ultra') next = touch ? 'phone' : 'high';
  else if (preset === 'high') next = 'phone';
  else nextSafe = true; // low / phone: nothing lighter, so the same preset in safe mode
  if (next === 'low') next = 'phone'; // (a touch device on Low: the same city with the phone budget)
  return { preset: next, safe: nextSafe, fellBack: next !== preset || nextSafe !== safe, crashed: true, mark: guarded(next) ? 'set' : 'clear' };
}

const presetName = (p: Preset) => (p === 'ultra' ? 'Ultra' : PRESET_LABEL[p]);

/**
 * The start-screen line after a crashed start, short enough for one line on a phone: where it stopped
 * (`where`: bootTrail.ts `stoppedAt`, "upload 1/1, textures (GPU ~59 MB)") and what this start does.
 */
export function crashNotice(d: BootDecision, from: Preset, where: string): string {
  if (!d.crashed) return '';
  const at = where ? ` at ${where}` : '';
  if (!d.fellBack) return d.safe ? `Crashed again in safe mode${at}.` : `Last start stopped${at}.`;
  if (d.preset === from) return `Crashed last time${at}: safe mode now.`;
  return `Crashed last time on ${presetName(from)}${at}: ${presetName(d.preset)}${d.safe ? ' (safe)' : ''} now.`;
}

/** The in-game notice after a fallback (what changed and how to undo it). */
export function fallbackNotice(d: BootDecision, from: Preset): string {
  if (!d.fellBack) return '';
  const to = d.safe && d.preset === from ? `${presetName(d.preset)} in safe mode (lower resolution, shorter view, plainer rooms)` : `${presetName(d.preset)}${d.safe ? ' in safe mode' : ''}`;
  return `The last start crashed on ${presetName(from)}, so this one uses ${to}. Settings > Graphics to change it.`;
}

/** Safe mode on? (storage blocked: no) */
export function loadSafe(): boolean {
  try {
    return window.localStorage.getItem(SAFE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveSafe(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(SAFE_KEY, '1');
    else window.localStorage.removeItem(SAFE_KEY);
  } catch {
    /* storage unavailable */
  }
}
