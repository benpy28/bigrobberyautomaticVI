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
    if (window.matchMedia?.('(pointer: coarse)').matches) return true;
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
export function applyPhonePreset(view: ResolutionTarget): DynamicResolution {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  view.renderer.setPixelRatio(Math.min(dpr, PHONE_RATIO.start));
  view.resize();
  return new DynamicResolution(view, Math.min(dpr, PHONE_RATIO.min), Math.min(dpr, PHONE_RATIO.max));
}
