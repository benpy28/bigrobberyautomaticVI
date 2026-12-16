/**
 * Ultra's wet reflections only go on the ground (groundMark.ts): the scene alpha bands for the ground,
 * the water and everything else stay apart, survive 4x MSAA averaging at edges, and say which ground
 * mirrors when wet (asphalt, paving, puddles) and which doesn't (lawn, sand).
 */
import { describe, expect, it } from 'vitest';
import { encodeGround, encodeWater, groundMark, GROUND_MARK_GLSL, GROUND_MARK_GLSL_ENCODE, waterMark } from '../src/render/groundMark';

const OTHER = 1; // any ordinary opaque surface

describe('scene alpha marks (Ultra light pass)', () => {
  it('ordinary surfaces (cars, hedges, roofs) get no wet reflection and are not water', () => {
    expect(groundMark(OTHER).ground).toBe(0);
    expect(waterMark(OTHER)).toBe(0);
  });

  it('the ground: wet asphalt, paving and puddles are glossy; lawn and wet sand are not', () => {
    const asphalt = groundMark(encodeGround(0.42, 0));
    const paving = groundMark(encodeGround(0.34, 0));
    const puddle = groundMark(encodeGround(0.16, 1));
    const lawn = groundMark(encodeGround(0.75, 0));
    const sand = groundMark(encodeGround(0.585, 0));
    for (const g of [asphalt, paving, puddle, lawn, sand]) expect(g.ground).toBe(1);
    expect(asphalt.gloss).toBeGreaterThan(0.9);
    expect(paving.gloss).toBe(1);
    expect(puddle.puddle).toBe(1);
    expect(asphalt.puddle).toBe(0);
    expect(lawn.gloss).toBe(0);
    expect(sand.gloss).toBe(0);
    expect(lawn.puddle).toBe(0);
    for (const r of [0.16, 0.42, 0.75]) for (const p of [0, 0.5, 1]) expect(waterMark(encodeGround(r, p))).toBe(0);
  });

  it('water stays water (foam fading it out as before) and is never read as ground', () => {
    expect(waterMark(encodeWater(0))).toBe(1);
    expect(waterMark(encodeWater(1))).toBeLessThan(0.01);
    for (let f = 0; f <= 1; f += 0.1) expect(groundMark(encodeWater(f)).ground).toBe(0);
  });

  it('pixels shared under 4x MSAA never fall into the other band', () => {
    const grounds = [encodeGround(0.16, 1), encodeGround(0.42, 0), encodeGround(0.75, 0)];
    for (const g of grounds) {
      for (let k = 1; k < 4; k++) {
        // ground with an ordinary surface: still not water
        expect(waterMark((g * k + OTHER * (4 - k)) / 4)).toBe(0);
        // ground with water: not full water; half or less ground is no glossy ground either
        const a = (g * k + encodeWater(0) * (4 - k)) / 4;
        expect(waterMark(a)).toBeLessThan(0.5);
        if (k <= 2) expect(groundMark(a).ground * groundMark(a).gloss).toBeLessThan(0.05);
      }
    }
    // water with an ordinary surface (a hull, a quay wall), half or more water: not ground
    for (let k = 2; k < 4; k++) expect(groundMark((encodeWater(0) * k + OTHER * (4 - k)) / 4).ground).toBeLessThan(0.05);
  });

  it('the GLSL uses the same constants as its JS twins', () => {
    expect(GROUND_MARK_GLSL_ENCODE).toContain('0.780');
    expect(GROUND_MARK_GLSL).toContain('vec3 groundMark(float a)');
    expect(GROUND_MARK_GLSL).toContain('float waterMark(float a)');
  });
});
