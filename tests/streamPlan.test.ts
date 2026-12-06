import { describe, expect, it } from 'vitest';
import { aheadPoint, FrameBudget, planStream, segDist } from '../src/render/streamPlan';

const O = { buildR: 170, dropR: 240, lookahead: 3, maxAhead: 150 };

describe('streamPlan', () => {
  it('looks ahead along the velocity, capped', () => {
    expect(aheadPoint(0, 0, 10, 0, O)).toEqual({ x: 30, z: 0 });
    const far = aheadPoint(0, 0, 0, 1000, O);
    expect(far.x).toBeCloseTo(0);
    expect(far.z).toBeCloseTo(150);
    expect(aheadPoint(5, 5, 0, 0, O)).toEqual({ x: 5, z: 5 });
  });

  it('measures distance to a segment', () => {
    expect(segDist(5, 3, 0, 0, 10, 0)).toBeCloseTo(3);
    expect(segDist(-4, 3, 0, 0, 10, 0)).toBeCloseTo(5);
    expect(segDist(13, 4, 0, 0, 10, 0)).toBeCloseTo(5);
    expect(segDist(3, 4, 0, 0, 0, 0)).toBeCloseTo(5);
  });

  it('standing still: builds the ring around the camera, nearest first, drops far chunks', () => {
    const chunks = [{ x: 300, z: 0 }, { x: 50, z: 0 }, { x: 0, z: 160 }, { x: -100, z: 0 }];
    const p = planStream(chunks, 0, 0, 0, 0, O);
    expect(p.build).toEqual([1, 3, 2]);
    expect(p.drop).toEqual([0]);
  });

  it('driving fast: a chunk ahead is built before one the same distance behind, and is not dropped', () => {
    // 50 m/s along +z: the chunk 200 m ahead is within 170 m of the path (150 m look-ahead).
    const chunks = [{ x: 0, z: -120 }, { x: 0, z: 120 }, { x: 0, z: 200 }, { x: 0, z: -260 }];
    const p = planStream(chunks, 0, 0, 0, 50, O);
    expect(p.build[0]).toBe(1);
    expect(p.build).toContain(2);
    expect(p.build).toContain(0);
    expect(p.build.indexOf(1)).toBeLessThan(p.build.indexOf(0));
    expect(p.drop).toEqual([3]);
  });

  it('budget runs out on the injected clock', () => {
    let t = 0;
    const b = new FrameBudget(() => t);
    b.start(4);
    expect(b.spent()).toBe(false);
    t = 3;
    expect(b.left()).toBeCloseTo(1);
    t = 4;
    expect(b.spent()).toBe(true);
  });
});
