import { describe, expect, it } from 'vitest';
import { DESKTOP_ULTRA, fixedGpuMB, KindRefs, kindsToRelease, PHONE_ULTRA, ultraBudget, ultraShadowSize, uploadStages } from '../src/render/budget';
import { ULTRA_BOOT_OK_AFTER, ULTRA_TOUCH_RATIO, ultraBootGuard } from '../src/render/mobilePreset';

describe('Ultra memory budgets', () => {
  it('desktop keeps the original Ultra settings', () => {
    expect(ultraBudget(false)).toBe(DESKTOP_ULTRA);
    expect(DESKTOP_ULTRA).toMatchObject({
      msaa: 4, shadowMap: 4096, groundMask: 4096, groundPaint: 3072, carDraw: 700,
      interiorBuildR: 170, interiorDropR: 240, interiorKeep: 24, streamVehicles: false, freeCanvases: false,
      cityHD: true, peopleHD: true, carsHD: true, uploadStageMB: 0,
    });
  });

  it('touch devices get the phone budget, never more than desktop on any knob', () => {
    const p = ultraBudget(true);
    expect(p).toBe(PHONE_ULTRA);
    expect(p.streamVehicles).toBe(true);
    expect(p.freeCanvases).toBe(true);
    for (const k of ['msaa', 'shadowMap', 'groundMask', 'groundPaint', 'carDraw', 'interiorBuildR', 'interiorDropR', 'interiorKeep', 'idleKinds'] as const) {
      expect(p[k]).toBeLessThanOrEqual(DESKTOP_ULTRA[k]);
    }
    // No multisampled half-float target on WebKit / Metal: TAA antialiases. Interiors still stream in ahead of you.
    expect(p.msaa).toBe(0);
    expect(p.interiorDropR).toBeGreaterThan(p.interiorBuildR);
    // High's city, cars and people under Ultra lighting, uploaded in stages before the warm-up frame.
    expect(p.cityHD).toBe(false);
    expect(p.carsHD).toBe(false);
    expect(p.peopleHD).toBe(false);
    expect(p.uploadStageMB).toBeGreaterThan(0);
  });

  it('splits uploads into stages in order, an oversized item on its own', () => {
    expect(uploadStages([], 10)).toEqual([]);
    expect(uploadStages([4, 4, 4, 30, 1, 9, 2], 10)).toEqual([[0, 1], [2], [3], [4, 5], [6]]);
    const sizes = Array.from({ length: 200 }, (_, i) => ((i * 7919) % 13) + 1);
    const st = uploadStages(sizes, 25);
    expect(st.flat()).toEqual(sizes.map((_, i) => i));
    for (const s of st) if (s.length > 1) expect(s.reduce((a, j) => a + sizes[j], 0)).toBeLessThanOrEqual(25);
  });

  it('the phone fixed allocations fit an iPhone at the top of the dynamic resolution range', () => {
    // iPhone 15 Pro landscape: 852 x 393 CSS px at 3x; Ultra on touch is capped at 1.75x.
    expect(ULTRA_TOUCH_RATIO.max).toBeLessThanOrEqual(1.75);
    const phone = fixedGpuMB(PHONE_ULTRA, 852, 393, ULTRA_TOUCH_RATIO.max);
    const desktop = fixedGpuMB(DESKTOP_ULTRA, 852, 393, ULTRA_TOUCH_RATIO.max);
    expect(phone).toBeLessThan(210);
    expect(desktop - phone).toBeGreaterThan(250);
    // The full 3x screen would not be cheap even on the phone budget: the cap matters.
    expect(fixedGpuMB(PHONE_ULTRA, 852, 393, 3)).toBeGreaterThan(phone + 60);
  });

  it('the Shadows setting never takes a phone past its shadow budget', () => {
    // Desktop: High is the full 4096, Low at most 2048, Preset the budget; a software GPU 1536.
    expect(ultraShadowSize(DESKTOP_ULTRA, 'high', false)).toBe(4096);
    expect(ultraShadowSize(DESKTOP_ULTRA, 'auto', false)).toBe(4096);
    expect(ultraShadowSize(DESKTOP_ULTRA, 'low', false)).toBe(2048);
    expect(ultraShadowSize(DESKTOP_ULTRA, 'high', true)).toBe(1536);
    // Phone: High used to force two 4096 cascades (256 MB); it stays at the budget's 2048 (64 MB).
    for (const s of ['auto', 'high', 'low'] as const) expect(ultraShadowSize(PHONE_ULTRA, s, false)).toBe(PHONE_ULTRA.shadowMap);
    const at = (size: number) => fixedGpuMB({ ...PHONE_ULTRA, shadowMap: size }, 852, 393, ULTRA_TOUCH_RATIO.max);
    expect(at(4096) - at(ultraShadowSize(PHONE_ULTRA, 'high', false))).toBeGreaterThan(180);
  });
});

describe('vehicle kinds released when no car uses them', () => {
  it('keeps the most recently used idle kinds', () => {
    const idle = ['a', 'b', 'c', 'd'];
    expect(kindsToRelease(idle, 2)).toEqual(['a', 'b']);
    expect(idle).toEqual(['c', 'd']);
    expect(kindsToRelease(idle, 5)).toEqual([]);
  });

  it('frees a kind only once its last model is gone, oldest idle first', () => {
    const r = new KindRefs(1);
    r.add('sedan');
    r.add('sedan');
    r.add('bus');
    expect(r.remove('sedan')).toEqual([]);
    expect(r.liveCount('sedan')).toBe(1);
    expect(r.remove('sedan')).toEqual([]); // idle, kept as the one recent kind
    expect(r.idleKinds).toEqual(['sedan']);
    expect(r.remove('bus')).toEqual(['sedan']);
    expect(r.idleKinds).toEqual(['bus']);
  });

  it('a kind that comes back is no longer idle', () => {
    const r = new KindRefs(0);
    r.add('van');
    r.add('taxi');
    expect(r.remove('van')).toEqual(['van']);
    r.add('van');
    expect(r.idleKinds).toEqual([]);
    expect(r.remove('taxi')).toEqual(['taxi']);
    expect(r.liveCount('van')).toBe(1);
  });

  it('after loading, every cached kind without a car can be freed', () => {
    const r = new KindRefs(4);
    r.add('sedan');
    expect(r.noteIdle(['sedan', 'bus', 'tank'], 0)).toEqual(['bus', 'tank']);
    expect(r.liveCount('sedan')).toBe(1);
  });
});

describe('Ultra crash guard', () => {
  it('marks an Ultra start, and falls back (phone on touch, high on desktop) if the mark survived', () => {
    expect(ultraBootGuard('ultra', false, false, true)).toEqual({ preset: 'ultra', fellBack: false, mark: 'set' });
    expect(ultraBootGuard('ultra', true, false, true)).toEqual({ preset: 'phone', fellBack: true, mark: 'clear' });
    expect(ultraBootGuard('ultra', true, false, false)).toEqual({ preset: 'high', fellBack: true, mark: 'clear' });
  });
  it('leaves other presets and an explicit ?ultra alone', () => {
    expect(ultraBootGuard('phone', true, false, true)).toEqual({ preset: 'phone', fellBack: false, mark: 'keep' });
    expect(ultraBootGuard('ultra', true, true, true)).toEqual({ preset: 'ultra', fellBack: false, mark: 'keep' });
  });
  it('a kill after loading but early in play still counts as a crash', () => {
    expect(ULTRA_BOOT_OK_AFTER).toBeGreaterThanOrEqual(10);
  });
});
