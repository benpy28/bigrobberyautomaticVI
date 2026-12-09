import { describe, expect, it } from 'vitest';
import { clearance, collapse, jolt, NRP, pushAll, RP, startRagdoll, stepRagdoll } from '../src/render/peopleRagdoll';
import type { Ragdoll } from '../src/render/peopleRagdoll';

// a standing body: joint positions in metres (as in peoplegait.test.ts)
const pose = () => {
  const p = new Float64Array(NRP * 3);
  const set = (i: number, x: number, y: number, z: number) => p.set([x, y, z], i * 3);
  set(RP.pelvis, 0, 0.97, 0); set(RP.chest, 0, 1.27, -0.015); set(RP.neck, 0, 1.47, -0.03); set(RP.head, 0, 1.68, 0);
  for (const s of [1, -1]) {
    const a = s > 0 ? 0 : 3, l = s > 0 ? 0 : 4;
    set(RP.shL + a, s * 0.18, 1.43, -0.035); set(RP.elL + a, s * 0.19, 1.13, -0.045); set(RP.wrL + a, s * 0.19, 0.88, -0.03);
    set(RP.hipL + l, s * 0.09, 0.92, 0); set(RP.kneeL + l, s * 0.09, 0.5, 0.005); set(RP.ankL + l, s * 0.09, 0.08, -0.02); set(RP.toeL + l, s * 0.09, 0.03, 0.13);
  }
  return p;
};
const flat = () => 0;

/** Run to rest: pelvis travel, its highest point, the worst rebound after first landing, clearance. */
function fall(r: Ragdoll) {
  let maxY = 0, landed = false, rebound = 0, minClear = Infinity;
  for (let i = 0; i < 60 * 12 && stepRagdoll(r, 1 / 60, flat); i++) {
    const y = r.p[RP.pelvis * 3 + 1];
    maxY = Math.max(maxY, y);
    if (y < 0.25) landed = true;
    else if (landed) rebound = Math.max(rebound, y);
    minClear = Math.min(minClear, clearance(r, flat));
  }
  return { travel: Math.hypot(r.p[0], r.p[2]), maxY, rebound, minClear };
}

describe('deaths fall believably (Ultra ragdoll, render-only)', () => {
  it('a pistol round with the sim knock: folds and drops, no launch, no bounce', () => {
    const r = startRagdoll(pose(), pose(), 1 / 60);
    collapse(r, 0, 1, 0, -1, 'torso', 1, 0.3);
    pushAll(r, 0, 0, -2.5 * 0.6); // the capped momentum renderer.ts hands over
    const f = fall(r);
    expect(r.asleep).toBe(true);
    expect(f.maxY).toBeLessThan(1.02);
    expect(f.travel).toBeLessThan(1.6);
    expect(f.rebound).toBeLessThan(0.3);
    expect(f.minClear).toBeGreaterThan(-0.02);
  });

  it('a car throws the body further, and it still settles on the ground', () => {
    const a = startRagdoll(pose(), pose(), 1 / 60);
    collapse(a, 0, 1, 0, -1, 'torso', 1, 0.3);
    const pistol = fall(a).travel;
    const r = startRagdoll(pose(), pose(), 1 / 60);
    collapse(r, 0, 1, 0, 1, 'car', 4, 0.3);
    pushAll(r, 0, 0, 5 * 0.6);
    const f = fall(r);
    expect(f.travel).toBeGreaterThan(pistol + 0.5);
    expect(f.minClear).toBeGreaterThan(-0.02);
    expect(r.asleep).toBe(true);
  });

  it('a body on the ground twitches where a round hits it, a blast moves it more', () => {
    const settle = () => {
      const r = startRagdoll(pose(), pose(), 1 / 60);
      collapse(r, 0, 1, 0, -1, 'torso', 1, 0.3);
      fall(r);
      return r;
    };
    const r = settle();
    const before = Float64Array.from(r.p);
    const ox = r.p[RP.wrL * 3], oy = r.p[RP.wrL * 3 + 1], oz = r.p[RP.wrL * 3 + 2];
    expect(jolt(r, ox, oy, oz, 1, -0.3, 0, 1.6, 0.4)).toBeGreaterThan(0);
    expect(r.asleep).toBe(false);
    const f = fall(r);
    expect(r.asleep).toBe(true);
    const moved = (i: number) => Math.hypot(r.p[i * 3] - before[i * 3], r.p[i * 3 + 2] - before[i * 3 + 2]);
    expect(moved(RP.wrL)).toBeGreaterThan(0.005);
    expect(moved(RP.pelvis)).toBeLessThan(0.15);
    expect(f.minClear).toBeGreaterThan(-0.02);
    // a blast close by: the whole body shifts, it doesn't fly
    const b = settle();
    const p0x = b.p[0];
    jolt(b, b.p[0], b.p[1], b.p[2], 1, 0.8, 0, 7, 2.5);
    const fb = fall(b);
    expect(b.p[0] - p0x).toBeGreaterThan(0.1);
    expect(fb.maxY).toBeLessThan(1);
    expect(fb.minClear).toBeGreaterThan(-0.02);
  });
});
