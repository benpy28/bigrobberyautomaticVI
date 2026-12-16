/**
 * Ultra: the scene target's alpha tells the "light" pass (ultra.ts) what a pixel is, so its screen-space
 * reflections only go where something really mirrors (pure: GLSL strings and their JS twins, tested).
 *
 * - 1: any ordinary opaque surface (cars, hedges, bushes, roofs, people...): no wet reflection.
 * - WATER_A0 + WATER_FOAM_SPAN * foam: inland water and the bay (water.ts).
 * - GROUND_A0..GROUND_A1: the ground (groundShader.ts), carrying how glossy it is when wet (asphalt,
 *   paving and kerbs are; lawn and sand are not) and its puddles.
 *
 * The light pass used to put wet reflections on every surface facing up and to guess puddles from
 * brightness ("about as bright as the sky it reflects"): in the rain the beach and the lawns became
 * mirrors of the whole street (cars and trees hanging upside down in the sand, a reflected player under
 * the player), and car roofs, hedge tops and roof decks mirrored like puddles.
 *
 * The bands keep apart under 4x MSAA: a pixel shared by the ground and anything opaque averages into
 * GROUND_A0..1 (more ground or less), never into the water band; one shared by water and the ground or
 * an object lands between the bands.
 */

/** The ground's band in the scene target's alpha. */
export const GROUND_A0 = 0.78;
export const GROUND_A1 = 0.96;
/** Water: WATER_A0 plus foam (0..1) times the span. */
export const WATER_A0 = 0.5;
export const WATER_FOAM_SPAN = 0.2;
/** Roughness over which the wet ground goes from glossy (wet asphalt 0.32-0.42, paving 0.34, puddles 0.16) to matte (wet sand 0.55+, lawn 0.75). */
export const GLOSS_ROUGH: readonly [number, number] = [0.4, 0.55];

/** GLSL expression for the ground's alpha (needs floats `gSheen` 0..1 and `gS.pud` 0..1 in scope). */
export const GROUND_MARK_GLSL_ENCODE = `${GROUND_A0.toFixed(3)} + ${(GROUND_A1 - GROUND_A0).toFixed(3)} * clamp(0.5 * gSheen * (1.0 + gS.pud), 0.0, 1.0)`;

/** GLSL: decode a scene alpha. groundMark(a) = (how much this pixel is ground, wet gloss, puddle). */
export const GROUND_MARK_GLSL = /* glsl */ `
vec3 groundMark(float a) {
  float g = smoothstep(${(GROUND_A0 - 0.012).toFixed(3)}, ${(GROUND_A0 - 0.004).toFixed(3)}, a) * (1.0 - smoothstep(${(GROUND_A1 + 0.006).toFixed(3)}, ${(GROUND_A1 + 0.022).toFixed(3)}, a));
  float v = clamp((a - ${GROUND_A0.toFixed(3)}) / ${(GROUND_A1 - GROUND_A0).toFixed(3)}, 0.0, 1.0);
  return vec3(g, min(1.0, 2.0 * v), max(0.0, 2.0 * v - 1.0));
}
// How much a pixel is water (foam fades it out, as it always did).
float waterMark(float a) {
  return (1.0 - smoothstep(${(WATER_A0 + WATER_FOAM_SPAN * 0.12).toFixed(3)}, ${(WATER_A0 + WATER_FOAM_SPAN * 0.44).toFixed(3)}, a)) * step(0.3, a);
}
`;

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** JS twin of the ground shader's alpha. */
export function encodeGround(rough: number, pud: number): number {
  const sheen = 1 - smooth(GLOSS_ROUGH[0], GLOSS_ROUGH[1], rough);
  return GROUND_A0 + (GROUND_A1 - GROUND_A0) * Math.min(1, Math.max(0, 0.5 * sheen * (1 + pud)));
}

/** JS twin of `groundMark`. */
export function groundMark(a: number): { ground: number; gloss: number; puddle: number } {
  const g = smooth(GROUND_A0 - 0.012, GROUND_A0 - 0.004, a) * (1 - smooth(GROUND_A1 + 0.006, GROUND_A1 + 0.022, a));
  const v = Math.min(1, Math.max(0, (a - GROUND_A0) / (GROUND_A1 - GROUND_A0)));
  return { ground: g, gloss: Math.min(1, 2 * v), puddle: Math.max(0, 2 * v - 1) };
}

/** JS twin of `waterMark`. */
export function waterMark(a: number): number {
  return (1 - smooth(WATER_A0 + WATER_FOAM_SPAN * 0.12, WATER_A0 + WATER_FOAM_SPAN * 0.44, a)) * (a >= 0.3 ? 1 : 0);
}

/** The water shader's alpha for a foam amount. */
export function encodeWater(foam: number): number {
  return WATER_A0 + WATER_FOAM_SPAN * foam;
}
