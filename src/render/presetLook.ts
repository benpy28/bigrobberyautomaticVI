/**
 * What each graphics preset draws (renderer-only; the simulation is the same on every setting).
 * Pure, so the table is tested in Node (tests/presetLook.test.ts).
 *
 *  - Low / Phone: box-built city, cars and people, no shadows (Low) and no reflection map.
 *  - High on a desktop: Ultra's detailed models and materials (vehicleHD cars, the jointed peopleHD
 *    rig, facade relief and building detail, street dressing, modelled interiors near the camera, the
 *    HD ground / water / quay shaders) and the sky reflection map for paint and glass, drawn straight to
 *    the canvas: the plain sky and fog, one 2048 sun map with soft filtering, canvas MSAA and ACES. None
 *    of Ultra's post chain (GTAO, SSGI, SSR, TAA, film, DoF, bloom), no physical sky, no pooled street
 *    lamp point lights, no second shadow cascade.
 *  - High on a touch device (an iPad can pick it): exactly the old High (box models), for memory.
 *  - Ultra: everything, through the post chain; on touch the phone budget keeps High's old geometry.
 */
import { DESKTOP_HIGH, ultraBudget, type RenderBudget } from './budget';
import type { Quality } from './quality';

export interface PresetLook {
  /** Ultra's post chain (composer, physical sky, cascaded shadow, street-lamp lights, metered exposure). */
  readonly ultraChain: boolean;
  /** Detailed car models (vehicleHD.ts), people (peopleHD.ts), city (facade relief, interiorsHD...). */
  readonly carsHD: boolean;
  readonly peopleHD: boolean;
  readonly cityHD: boolean;
  /** The sky baked into a PMREM reflection map for paint, chrome, glass and window glass. */
  readonly reflectionMap: boolean;
  /**
   * How strongly the reflection map lights rough surfaces (scene.environmentIntensity). Ultra's sky
   * light is the map itself (1); High keeps its hemisphere light as the ambient and lets the map add
   * a little sky colour, so the city is no brighter than before.
   */
  readonly envIntensity: number;
  /** The memory / size budget the renderer builds with. */
  readonly budget: RenderBudget;
}

export function presetLook(quality: Quality, touch: boolean): PresetLook {
  if (quality === 'ultra') {
    const b = ultraBudget(touch);
    return { ultraChain: true, carsHD: b.carsHD, peopleHD: b.peopleHD, cityHD: b.cityHD, reflectionMap: true, envIntensity: 1, budget: b };
  }
  if (quality === 'high' && !touch) {
    const b = DESKTOP_HIGH;
    return { ultraChain: false, carsHD: b.carsHD, peopleHD: b.peopleHD, cityHD: b.cityHD, reflectionMap: true, envIntensity: HIGH_ENV, budget: b };
  }
  // Low, Phone, and High on a touch device: as before (the budget only sets the phone's memory knobs).
  return { ultraChain: false, carsHD: false, peopleHD: false, cityHD: false, reflectionMap: false, envIntensity: 0, budget: ultraBudget(touch) };
}

/** High: the reflection map's share of the ambient light (the hemisphere light is scaled down to match). */
export const HIGH_ENV = 0.45;
/** High: the hemisphere light's scale with the reflection map in (so the sum stays about the same). */
export const HIGH_HEMI = 0.65;
/** High: the sun map's PCF filter radius in texels (soft shadow edges; three's default is 1). */
export const HIGH_SHADOW_RADIUS = 2.5;

/**
 * Distance scale for the detailed city's small pieces (buildingDetail ranges, streetHD LOD switches):
 * 1 on Ultra; desktop High sets `hdDetail.range` before the city is built, so window frames, sills,
 * railings and street furniture drop to their cheaper level (or go) sooner. Read once a frame.
 */
export const hdDetail = { range: 1 };
/** Desktop High's detail distance scale. */
export const HIGH_DETAIL_RANGE = 0.6;
/**
 * Desktop High's car level-of-detail distance scale: a car switches to its kind's merged copy at
 * LOD_MID x this and to the far copy at LOD_FAR x this (vehicleLod.ts), nearer than on Ultra.
 */
export const HIGH_CAR_LOD = 0.75;
