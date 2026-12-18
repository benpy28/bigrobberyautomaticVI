/**
 * Ultra's clear-day look (renderer-only, pure: no Three.js). A sunny day photographs with a deep blue
 * sky, a warm sun ~3 stops over the shade, cool dark shadows and haze only far off; the physical sky's
 * defaults (tuned for dusk and night, kept there) gave a pale sky and grey shade. Each value here is
 * blended in by `dayFactor`: 0 from dusk to dawn and under cloud / fog / rain (those keep their old
 * look exactly), 1 with a clear sky and the sun well up. `game.view.look` edits them live.
 */
export interface DayLook {
  /** Sky table multiple-scattering lift (atmosphere.ts `uMS`): night / dusk / overcast, and clear day. */
  msNight: number;
  msDay: number;
  /** Mie haze scale of clear daytime air (skyPhysical `mie`; 3 = the old value everywhere). */
  mieDay: number;
  /** Sky irradiance scale by day (ambient fill, the reflection map's city ring and ground). */
  skyDay: number;
  /** Sunlight scale by day. */
  sunDay: number;
  /** A flattering warm tint on the sunlight by day (0 = the atmosphere's own colour): red x(1 + w), blue x(1 - w). */
  sunWarmDay: number;
  /** Aerial-perspective haze density scale in clear daytime air, and the clear first stretch (m). */
  hazeDay: number;
  clearDay: number;
  /** AgX look: contrast power and saturation (night / dusk / overcast keep the old 1.22 / 1.24). */
  lookPowDay: number;
  lookSatDay: number;
  /** How much of a view's metered brightness the exposure makes up for (0.7 = the old value). */
  adaptViewDay: number;
  /** Exposure offset by day (stops). */
  evDay: number;
  /** Bloom strength by day (0.16 old). */
  bloomDay: number;
  /** Ambient-occlusion strength on the indirect light by day (1 old; > 1 deepens contact shade). */
  aoDay: number;
}

/** The old values: every term of `DAY_LOOK` at night. */
export const NIGHT_LOOK: Readonly<DayLook> = {
  msNight: 2.2,
  msDay: 2.2,
  mieDay: 3.0,
  skyDay: 1,
  sunDay: 1,
  sunWarmDay: 0,
  hazeDay: 1,
  clearDay: 70,
  lookPowDay: 1.22,
  lookSatDay: 1.24,
  adaptViewDay: 0.7,
  evDay: 0,
  bloomDay: 0.16,
  aoDay: 1,
};

/**
 * Measured on Ultra at 960x540, late morning (t 0.45), survey spots: sunlit asphalt ~165 sRGB against
 * ~65 in shade (was 147 / 64), sky overhead ~(60, 98, 134) (was ~(95, 116, 140) grey-blue), the skyline
 * clear at 600 m.
 */
export const DAY_LOOK: DayLook = {
  ...NIGHT_LOOK,
  // A deeper, bluer sky: less of the whitish multiple-scattering lift and of the haze aerosol.
  msDay: 0.55,
  mieDay: 1.3,
  // Sun ~3 stops over the shade: a stronger sun, less sky fill (so the shade is cool and darker).
  skyDay: 0.7,
  sunDay: 1.25,
  // A touch warmer than the bare atmosphere (mild: still a photographed city, not a golden haze).
  sunWarmDay: 0.05,
  // Aerial perspective only with distance.
  hazeDay: 0.45,
  clearDay: 120,
  // A camera's contrast and colour (AgX's base look is deliberately flat).
  lookPowDay: 1.32,
  lookSatDay: 1.45,
  // Exposed for the sunlit scene: a shady view isn't pulled back up to grey.
  adaptViewDay: 0.5,
  evDay: 0.95,
  // No daytime veil; deeper contact shade.
  bloomDay: 0.08,
  aoDay: 1.4,
};

/** The sun's height (sine of elevation) over which the day look comes in. */
export const DAY_LOOK_FROM = 0.12;
export const DAY_LOOK_FULL = 0.45;

function smooth(x: number, a: number, b: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** 0..1: how much of the clear-day look applies (sunY: sine of the sun's elevation; overcast 0..1). */
export function dayFactor(sunY: number, overcast: number): number {
  return smooth(sunY, DAY_LOOK_FROM, DAY_LOOK_FULL) * (1 - Math.min(1, Math.max(0, overcast)));
}

/** A term blended between its old value (k = 0) and the day value (k = 1). */
export function dayMix(old: number, day: number, k: number): number {
  return old + (day - old) * k;
}
