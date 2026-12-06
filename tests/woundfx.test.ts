import { describe, expect, it } from 'vitest';
import { B } from '../src/render/peopleMesh';
import { addWound, hitGain, newWoundSet, poolRadius, sprayVelocities, stainRadius, WOUND_SLOTS, woundSpot, type HitPart } from '../src/render/woundFx';

describe('wound slots', () => {
  it('fills the slots in order, then reuses the oldest', () => {
    const s = newWoundSet(7);
    const parts: HitPart[] = ['leg', 'arm', 'torso', 'leg', 'arm', 'torso', 'head'];
    const written = parts.map((p, i) => addWound(s, p, 0, -1, 0, 100 - i * 15, 100, i));
    expect(s.n).toBe(7);
    expect(new Set(written.slice(0, WOUND_SLOTS)).size).toBe(WOUND_SLOTS);
    // the 7th wound reuses slot 0 (the oldest)
    expect(written[6]).toBe(s.w[0]);
    expect(s.w[0].part).toBe('head');
    expect(s.w[1].part).toBe('arm');
    expect(s.lastPart).toBe('head');
    expect(s.lastT).toBe(6);
  });

  it('severity follows health', () => {
    const s = newWoundSet(1);
    addWound(s, 'torso', 1, 0, 0, 80, 100, 0);
    expect(s.sev).toBeCloseTo(0.2);
    addWound(s, 'torso', 1, 0, 0, 10, 100, 1);
    expect(s.sev).toBeCloseTo(0.9);
    addWound(s, 'torso', 1, 0, 0, -5, 100, 2);
    expect(s.sev).toBe(1);
  });

  it('hits the limb on the side facing the shooter', () => {
    for (let seed = 1; seed < 20; seed++) {
      // facing +z (heading 0): the body's left is +x. A round travelling -x came from the left.
      const s = newWoundSet(seed);
      expect(addWound(s, 'arm', -1, 0, 0, 90, 100, 0).side).toBe(1);
      expect(addWound(s, 'leg', 1, 0, 0, 90, 100, 0).side).toBe(-1);
      // turned round (heading pi), the same round now comes from their right
      expect(addWound(s, 'arm', -1, 0, Math.PI, 90, 100, 0).side).toBe(-1);
    }
  });

  it('puts the wound on the front for a shot from the front', () => {
    const s = newWoundSet(3);
    // facing +z, round travelling -z: it came in from the front
    const w = addWound(s, 'torso', 0, -1, 0, 90, 100, 0);
    expect(Math.abs(w.ang)).toBeLessThan(0.31);
    const out = woundSpot(w, new Float64Array(7));
    expect(out[3]).toBeGreaterThan(0); // in front of the bone
    const w2 = addWound(s, 'torso', 0, 1, 0, 80, 100, 1); // from behind
    expect(woundSpot(w2, new Float64Array(7))[3]).toBeLessThan(0);
  });
});

describe('wound spots', () => {
  it('maps each part to the right bones, with unit normals', () => {
    const s = newWoundSet(11);
    const out = new Float64Array(7);
    const bones: Record<HitPart, number[]> = {
      head: [B.head],
      torso: [B.spine, B.chest],
      arm: [B.shL, B.elL, B.shR, B.elR],
      leg: [B.hipL, B.kneeL, B.hipR, B.kneeR],
    };
    for (let i = 0; i < 200; i++) {
      const part = (['head', 'torso', 'arm', 'leg'] as HitPart[])[i % 4];
      const a = (i * 0.77) % (Math.PI * 2);
      const w = addWound(s, part, Math.sin(a), Math.cos(a), 0, 50, 100, i);
      woundSpot(w, out);
      expect(bones[part]).toContain(out[0]);
      if (part === 'arm' || part === 'leg') expect(([B.shL, B.elL, B.hipL, B.kneeL] as number[]).includes(out[0])).toBe(w.side > 0);
      expect(Math.hypot(out[4], out[5], out[6])).toBeCloseTo(1, 6);
      // on the surface, within a body part's size of the bone
      expect(Math.hypot(out[1], out[3])).toBeLessThan(0.2);
      expect(Math.abs(out[2])).toBeLessThan(0.4);
    }
  });
});

describe('wound curves', () => {
  it('stains soak outwards, bounded', () => {
    const w = addWound(newWoundSet(2), 'torso', 1, 0, 0, 90, 100, 0);
    expect(stainRadius(w, -1)).toBe(0);
    let last = 0;
    for (let t = 0; t <= 60; t += 0.5) {
      const r = stainRadius(w, t);
      expect(r).toBeGreaterThanOrEqual(last);
      expect(r).toBeLessThan(0.08);
      last = r;
    }
  });

  it('flinches grow as the person weakens', () => {
    expect(hitGain(0)).toBe(1);
    expect(hitGain(0.5)).toBeGreaterThan(hitGain(0.2));
    expect(hitGain(1)).toBeCloseTo(1.8);
    expect(hitGain(5)).toBeCloseTo(1.8);
  });

  it('pools spread slowly and stop at about 0.9 m', () => {
    expect(poolRadius(0)).toBe(0);
    let last = 0;
    for (let t = 0.1; t < 300; t += 0.7) {
      const r = poolRadius(t);
      expect(r).toBeGreaterThanOrEqual(last - 1e-12);
      expect(r).toBeLessThanOrEqual(0.9);
      last = r;
    }
    expect(poolRadius(5)).toBeLessThan(0.5);
    expect(last).toBeGreaterThan(0.85);
  });

  it('sprays mostly along the shot, a little back towards the shooter', () => {
    let seed = 1;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const out = sprayVelocities(12, 1, 0, 1, r, new Float32Array(36));
    let forward = 0, back = 0;
    for (let i = 0; i < 12; i++) {
      if (out[i * 3] > 0) forward++;
      else back++;
      expect(out[i * 3 + 1]).toBeGreaterThan(0); // up, then falls
    }
    expect(forward).toBeGreaterThan(back);
    expect(back).toBeGreaterThan(0);
  });
});
