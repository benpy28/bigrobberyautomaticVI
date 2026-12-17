import { describe, expect, it } from 'vitest';
import { BEAM_POOL_EDGE, beamDensity, beamFacing, beamFlicker, beamTan, insideBeam } from '../src/render/heliBeamLook';

describe('helicopter searchlight look', () => {
  it('the cone reaches past the sim radius at the pool', () => {
    // 15 m radius, 60 m away: the edge at 21 m
    expect(beamTan(15, 60) * 60).toBeCloseTo(15 * BEAM_POOL_EDGE, 6);
    expect(beamTan(15, 0)).toBeGreaterThan(0);
  });

  it('thick air shows the beam more; daylight barely', () => {
    const night = beamDensity(1, 'clear', 0);
    expect(night).toBeCloseTo(1, 6);
    expect(beamDensity(0, 'clear', 0)).toBeCloseTo(0.12, 6);
    expect(beamDensity(1, 'fog', 1)).toBeCloseTo(3.5, 6);
    expect(beamDensity(1, 'rain', 1)).toBeCloseTo(2.8, 6);
    expect(beamDensity(1, 'rain', 0.5)).toBeGreaterThan(night);
    // clamped inputs
    expect(beamDensity(3, 'fog', 9)).toBeCloseTo(3.5, 6);
  });

  it('glare only while the lamp points at the camera', () => {
    const tan = Math.tan(0.2);
    expect(beamFacing(1, tan)).toBe(1);
    // at the cone's edge: partly; well outside: none
    const edge = beamFacing(Math.cos(0.2), tan);
    expect(edge).toBeGreaterThan(0.05);
    expect(edge).toBeLessThan(0.95);
    expect(beamFacing(Math.cos(0.4), tan)).toBe(0);
    expect(beamFacing(-1, tan)).toBe(0);
  });

  it('inside the cone, not beyond its ends or the mirror cone', () => {
    const tan = 0.3;
    // lamp at (0, 50, 0) pointing straight down, 60 m long
    const at = (x: number, y: number, z: number) => insideBeam(x, y, z, 0, 50, 0, 0, -1, 0, tan, 60);
    expect(at(0, 0, 0)).toBe(true);
    expect(at(14, 0, 0)).toBe(true); // 50 m down: radius 15
    expect(at(16, 0, 0)).toBe(false);
    expect(at(0, 60, 0)).toBe(false); // above the lamp
    expect(at(0, -20, 0)).toBe(false); // past its length
  });

  it('flicker stays a slight wobble', () => {
    for (let t = 0; t < 30; t += 0.07) {
      const f = beamFlicker(t);
      expect(f).toBeGreaterThan(0.92);
      expect(f).toBeLessThan(1.08);
    }
  });
});
