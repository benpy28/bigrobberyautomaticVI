/**
 * Weather, crowds and opening hours. Pure: no Three.js, no DOM.
 */
import { Rng } from '../core/rng';
import type { LocationKind } from './locations';

export type WeatherKind = 'clear' | 'fog' | 'rain';

export interface WeatherState {
  kind: WeatherKind;
  /** 0..1, eases in and out. */
  intensity: number;
  /** Seconds until the weather changes. */
  timer: number;
  /** Road wetness 0..1 (rises in rain, dries slowly). */
  wetness: number;
}

export function initialWeather(): WeatherState {
  return { kind: 'clear', intensity: 0, timer: 240, wetness: 0 };
}

export function stepWeather(w: WeatherState, dt: number, rng: Rng): void {
  w.timer -= dt;
  if (w.timer <= 0) {
    const r = rng.next();
    w.kind = r < 0.55 ? 'clear' : r < 0.8 ? 'fog' : 'rain';
    w.timer = rng.range(180, 420);
  }
  const target = w.kind === 'clear' ? 0 : 1;
  w.intensity += Math.sign(target - w.intensity) * Math.min(Math.abs(target - w.intensity), dt / 25);
  if (w.kind === 'rain') w.wetness = Math.min(1, w.wetness + dt * 0.02 * w.intensity);
  else w.wetness = Math.max(0, w.wetness - dt * 0.004);
}

/**
 * How far people on the street make you out at this time of day, relative to daylight: the city is lit
 * (street lamps, shop fronts), so night only takes a quarter off; dusk and dawn ease between.
 * (CCTV and the army have their own rules: cameras see in the dark, soldiers use `darkAt` / floodlights.)
 */
export const NIGHT_SIGHT = 0.75;
export function daylightSight(clock: number): number {
  // Full dark 21:00-05:00, full day 07:00-19:00, linear between.
  const h = (((clock % 1) + 1) % 1) * 24;
  const k = h < 5 || h >= 21 ? 0 : h < 7 ? (h - 5) / 2 : h < 19 ? 1 : (21 - h) / 2;
  return NIGHT_SIGHT + (1 - NIGHT_SIGHT) * k;
}

/** How rough open water is, 0..1: rain on the bay whips it up, fog a little (boats: swell, top speed). */
export function waterRoughness(w: WeatherState): number {
  return (w.kind === 'rain' ? 1 : w.kind === 'fog' ? 0.3 : 0) * w.intensity;
}

/** How far people can see, relative to a clear day (fog and rain cut it). */
export function visibility(w: WeatherState): number {
  return 1 - (w.kind === 'fog' ? 0.4 : w.kind === 'rain' ? 0.18 : 0) * w.intensity;
}

/** Tyre grip multiplier on wet roads. */
export function roadGrip(w: WeatherState): number {
  return 1 - 0.25 * w.wetness;
}

/** How busy the streets are at this hour (1 = normal daytime). */
export function crowdFactor(hour: number, kind: 'traffic' | 'peds', w: WeatherState): number {
  const curve =
    hour < 5 ? 0.3
    : hour < 7 ? 0.55
    : hour < 9.5 ? 1.25 // morning rush
    : hour < 16 ? 0.95
    : hour < 19 ? 1.3 // evening rush
    : hour < 23 ? 0.8
    : 0.45;
  const rain = w.kind === 'rain' ? 1 - (kind === 'peds' ? 0.45 : 0.1) * w.intensity : 1;
  return curve * rain;
}

/** Opening hours [open, close) in 24 h time; undefined = always open. Every shop is open 24/7. */
export const HOURS: Partial<Record<LocationKind | 'diner', [number, number]>> = {};

export function isOpen(kind: LocationKind | 'diner', hour: number): boolean {
  const h = HOURS[kind];
  return !h || (hour >= h[0] && hour < h[1]);
}

export function opensAt(kind: LocationKind | 'diner'): string {
  const h = HOURS[kind];
  return h ? `${h[0]}:00` : '';
}
