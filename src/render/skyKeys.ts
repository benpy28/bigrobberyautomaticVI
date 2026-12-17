/**
 * The plain sky's day cycle (Low / Phone / desktop High; Ultra has its own physical sky): dome colours,
 * the sun / moon light and the hemisphere light by time of day. Pure (no Three.js), tested in
 * `tests/skyKeys.test.ts`.
 *
 * Keyed to where the sun really is (`sunElevation`): sunset at t = 0.75, the directional light hands over
 * to the moon at `LIGHT_SWITCH_ELEV` (t ~0.758 / ~0.242), where it is at its dimmest so the swap of
 * direction doesn't show. Dusk goes golden -> orange afterglow under a deepening blue -> blue hour ->
 * a dark blue-grey night (the old palette had a magenta sunset key at t = 0.79, after the sun had set,
 * which tinted the whole city pink-purple: sky, hemisphere fill, the "moon" and the reflection map).
 */

/** t: 0 = midnight, 0.25 = sunrise, 0.5 = noon, 0.75 = sunset. Colours are sRGB hex. */
export interface SkyKey { t: number; top: number; horizon: number; sun: number; sunI: number; hemi: number; hemiI: number }

/** Below this sun elevation (sine) the directional light is the moon, from the other side of the sky. */
export const LIGHT_SWITCH_ELEV = -0.05;

const NIGHT: Omit<SkyKey, 't'> = { top: 0x06080f, horizon: 0x1a1f2c, sun: 0xa8b6d4, sunI: 0.42, hemi: 0x5e6679, hemiI: 1.12 };
const DAY: Omit<SkyKey, 't'> = { top: 0x4aa3ff, horizon: 0xbfe6ff, sun: 0xfff3dc, sunI: 2.6, hemi: 0xcfe8ff, hemiI: 1.0 };

export const SKY_KEYS: readonly SkyKey[] = [
  { t: 0.0, ...NIGHT },
  { t: 0.2, ...NIGHT },
  // First light: blue hour before sunrise, the moon fading.
  { t: 0.228, top: 0x101a3a, horizon: 0x4a5266, sun: 0xa8b6d4, sunI: 0.3, hemi: 0x646e8a, hemiI: 0.85 },
  // The light swaps from the moon to the sun here: dim either side.
  { t: 0.242, top: 0x22325e, horizon: 0xc88060, sun: 0xc8b4a8, sunI: 0.1, hemi: 0x7a86a8, hemiI: 0.85 },
  { t: 0.262, top: 0x3a5a98, horizon: 0xf09a62, sun: 0xffa060, sunI: 1.0, hemi: 0xb0b8cc, hemiI: 0.9 },
  { t: 0.3, top: 0x4f82c8, horizon: 0xf2cfae, sun: 0xffcf9a, sunI: 2.0, hemi: 0xc8d8ec, hemiI: 0.95 },
  { t: 0.4, ...DAY },
  { t: 0.6, ...DAY },
  { t: 0.69, top: 0x4c84cc, horizon: 0xf0d2b0, sun: 0xffd09a, sunI: 2.3, hemi: 0xd0dcec, hemiI: 1.0 },
  // Golden hour: sun low and orange, sky still blue overhead.
  { t: 0.728, top: 0x3d5c9c, horizon: 0xf8a462, sun: 0xffa04e, sunI: 1.6, hemi: 0xbcc2d4, hemiI: 0.95 },
  // Just set: orange afterglow on the horizon, the light swaps from the sun to the moon (dim).
  { t: 0.758, top: 0x22325e, horizon: 0xc87a58, sun: 0xc8b4a8, sunI: 0.1, hemi: 0x7a86a8, hemiI: 0.9 },
  // Blue hour.
  { t: 0.775, top: 0x121c40, horizon: 0x52505c, sun: 0xa8b6d4, sunI: 0.3, hemi: 0x646e8a, hemiI: 0.88 },
  { t: 0.8, ...NIGHT },
  { t: 1.0, ...NIGHT },
];

export interface SkyColours { top: number[]; horizon: number[]; sun: number[]; sunI: number; hemi: number[]; hemiI: number }

function rgb(hex: number): number[] {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}
function mix(a: number, b: number, k: number): number[] {
  const x = rgb(a);
  const y = rgb(b);
  return [x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k];
}

/** The sky's colours (sRGB 0..1) and light intensities at time of day t (0..1). */
export function skyColours(t: number): SkyColours {
  t = ((t % 1) + 1) % 1;
  let a = SKY_KEYS[0];
  let b = SKY_KEYS[SKY_KEYS.length - 1];
  for (let i = 0; i < SKY_KEYS.length - 1; i++) {
    if (t >= SKY_KEYS[i].t && t <= SKY_KEYS[i + 1].t) {
      a = SKY_KEYS[i];
      b = SKY_KEYS[i + 1];
      break;
    }
  }
  const k = (t - a.t) / Math.max(1e-6, b.t - a.t);
  return {
    top: mix(a.top, b.top, k),
    horizon: mix(a.horizon, b.horizon, k),
    sun: mix(a.sun, b.sun, k),
    sunI: a.sunI + (b.sunI - a.sunI) * k,
    hemi: mix(a.hemi, b.hemi, k),
    hemiI: a.hemiI + (b.hemiI - a.hemiI) * k,
  };
}

/** Sine of the sun's elevation at time of day t (0 at sunrise and sunset). */
export function sunElevation(t: number): number {
  return Math.sin((t - 0.25) * Math.PI * 2);
}

/** How magenta / purple a colour is: how far green sits below both red and blue (<= 0: not at all). */
export function magentaCast(c: number[]): number {
  return Math.min(c[0], c[2]) - c[1];
}
