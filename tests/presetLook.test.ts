import { describe, expect, it } from 'vitest';
import { presetLook, hdDetail, HIGH_CAR_LOD, HIGH_DETAIL_RANGE, HIGH_ENV, HIGH_HEMI, HIGH_SHADOW_RADIUS } from '../src/render/presetLook';
import { DESKTOP_HIGH, DESKTOP_ULTRA, PHONE_ULTRA } from '../src/render/budget';

describe('what each graphics preset draws', () => {
  it('desktop High gets the detailed models and the reflection map, without the post chain', () => {
    const h = presetLook('high', false);
    expect(h).toMatchObject({ ultraChain: false, carsHD: true, peopleHD: true, cityHD: true, reflectionMap: true });
    expect(h.budget).toBe(DESKTOP_HIGH);
    expect(h.budget.name).toBe('high');
    // a share of the sky light from the map, the rest still from the hemisphere light
    expect(h.envIntensity).toBe(HIGH_ENV);
    expect(HIGH_ENV).toBeGreaterThan(0);
    expect(HIGH_ENV).toBeLessThan(1);
    expect(HIGH_HEMI).toBeGreaterThan(0);
    expect(HIGH_HEMI).toBeLessThan(1);
    expect(HIGH_SHADOW_RADIUS).toBeGreaterThan(1);
  });

  it('desktop High is never bigger than desktop Ultra on any memory knob', () => {
    for (const k of ['shadowMap', 'groundMask', 'groundPaint', 'carDraw', 'interiorBuildR', 'interiorDropR', 'interiorKeep', 'idleKinds'] as const) {
      expect(DESKTOP_HIGH[k]).toBeLessThanOrEqual(DESKTOP_ULTRA[k]);
    }
    // interiors still stream in ahead of you, and a dropped chunk is dropped further out than it's built
    expect(DESKTOP_HIGH.interiorDropR).toBeGreaterThan(DESKTOP_HIGH.interiorBuildR);
    // one sun map at most half Ultra's size per side (Ultra has two cascades of 4096)
    expect(DESKTOP_HIGH.shadowMap).toBeLessThanOrEqual(DESKTOP_ULTRA.shadowMap / 2);
  });

  it('Low, Phone and High on a touch device stay exactly as they were', () => {
    for (const touch of [false, true]) {
      const l = presetLook('low', touch);
      expect(l).toMatchObject({ ultraChain: false, carsHD: false, peopleHD: false, cityHD: false, reflectionMap: false, envIntensity: 0 });
      expect(l.budget).toBe(touch ? PHONE_ULTRA : DESKTOP_ULTRA);
    }
    const t = presetLook('high', true);
    expect(t).toMatchObject({ ultraChain: false, carsHD: false, peopleHD: false, cityHD: false, reflectionMap: false });
    expect(t.budget).toBe(PHONE_ULTRA);
  });

  it('Ultra keeps its chain; on touch the phone budget keeps the light geometry', () => {
    expect(presetLook('ultra', false)).toMatchObject({ ultraChain: true, carsHD: true, peopleHD: true, cityHD: true, reflectionMap: true, envIntensity: 1, budget: DESKTOP_ULTRA });
    expect(presetLook('ultra', true)).toMatchObject({ ultraChain: true, carsHD: false, peopleHD: false, cityHD: false, reflectionMap: true, budget: PHONE_ULTRA });
  });

  it('the detail range scale is 1 (Ultra) until desktop High shortens it', () => {
    expect(hdDetail.range).toBe(1);
    expect(HIGH_DETAIL_RANGE).toBeGreaterThan(0.4);
    expect(HIGH_DETAIL_RANGE).toBeLessThan(1);
    expect(HIGH_CAR_LOD).toBeGreaterThan(0.5);
    expect(HIGH_CAR_LOD).toBeLessThanOrEqual(1);
  });
});
