import { describe, expect, it } from 'vitest';
import {
  addCrumb, BootTrail, BOOT_STAGES, crashSkip, CRASH_KEY, crumbText, parseSkips, PASS_LABEL, POST_PASSES, SKIP_KEY, SKIPPABLE, stoppedAt, stoppedAtLine, TRAIL_KEY, TRAIL_MAX, type Trail,
} from '../src/render/bootTrail';
import { storageBytes, texelBytes } from '../src/render/gpuTally';
import { bootGuard } from '../src/render/mobilePreset';
import { DESKTOP_ULTRA, fixedGpuMB, PHONE_ULTRA } from '../src/render/budget';

class FakeStore {
  m = new Map<string, string>();
  getItem(k: string): string | null {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.m.set(k, v);
  }
  removeItem(k: string): void {
    this.m.delete(k);
  }
}

describe('boot breadcrumbs', () => {
  it('every post pass and stage has a label, and the chain order is the pipeline order', () => {
    expect(POST_PASSES).toEqual(['scene', 'normals', 'gtao', 'meter', 'gi', 'light', 'taa', 'film', 'bloom', 'camera']);
    for (const p of POST_PASSES) expect(PASS_LABEL[p]).toBeTruthy();
    for (const p of SKIPPABLE) expect(PASS_LABEL[p]).toBeTruthy();
    // The passes that carry the image itself can never be switched off.
    for (const p of ['scene', 'normals', 'meter', 'light', 'camera'] as const) expect(SKIPPABLE).not.toContain(p);
    expect(Object.keys(BOOT_STAGES)).toEqual(['start', 'sim', 'gl', 'world', 'pmrem', 'post', 'compile', 'upload', 'warm', 'frames', 'settle', 'play', 'ok']);
  });

  it('formats one short line', () => {
    expect(crumbText({ t: 0, stage: 'post', step: [5, 10], pass: 'gi' })).toBe('post chain 5/10, SSGI pass');
    expect(crumbText({ t: 0, stage: 'warm' })).toBe('warm-up frame');
    expect(crumbText({ t: 0, stage: 'compile', step: [3, 7], detail: 'paint on Mesh' })).toBe('shaders 3/7, paint on Mesh');
    expect(stoppedAtLine({ t: 0, stage: 'post', step: [5, 10], pass: 'gi', gpu: 212.4 }, 'gi')).toBe(
      'Stopped at: post chain 5/10, SSGI pass (GPU ~212 MB); next Ultra skips it.',
    );
    expect(stoppedAtLine({ t: 0, stage: 'upload', step: [2, 9], detail: 'geometry' }, null)).toBe('Stopped at: upload 2/9, geometry.');
    expect(stoppedAtLine(null, null)).toBe('');
  });

  it('switches off only a pass that can go, once', () => {
    expect(crashSkip({ t: 0, stage: 'post', pass: 'gtao' }, [])).toBe('gtao');
    expect(crashSkip({ t: 0, stage: 'post', pass: 'gtao' }, ['gtao'])).toBeNull();
    expect(crashSkip({ t: 0, stage: 'post', pass: 'scene' }, [])).toBeNull();
    expect(crashSkip({ t: 0, stage: 'post', pass: 'light' }, [])).toBeNull();
    expect(crashSkip({ t: 0, stage: 'pmrem' }, [])).toBe('pmrem');
    expect(crashSkip({ t: 0, stage: 'warm' }, [])).toBeNull();
    expect(crashSkip(null, [])).toBeNull();
  });

  it('keeps the head and the latest crumbs of a long trail', () => {
    const t: Trail = { preset: 'ultra', at: 0, crumbs: [] };
    for (let i = 0; i < 300; i++) addCrumb(t, { t: i, stage: 'compile', step: [i, 300] });
    expect(t.crumbs.length).toBe(TRAIL_MAX);
    expect(t.crumbs[0].t).toBe(0);
    expect(t.crumbs[t.crumbs.length - 1].t).toBe(299);
  });

  it('writes every crumb at once, and a killed start is read back by the next one', () => {
    const store = new FakeStore();
    let now = 1000;
    const a = new BootTrail(store, 'ultra', () => now);
    a.gauge = () => ({ gpu: 180, heap: undefined });
    a.mark('start');
    now += 500;
    a.mark('post', { step: [5, 10], pass: 'gi' });
    // Written synchronously: the store holds the crumb before the step runs.
    const saved = JSON.parse(store.getItem(TRAIL_KEY)!) as Trail;
    expect(saved.crumbs.map((c) => c.stage)).toEqual(['start', 'post']);
    expect(saved.crumbs[1]).toMatchObject({ t: 500, pass: 'gi', gpu: 180 });
    expect(saved.crumbs[1].heap).toBeUndefined();

    // ...the page dies here. Next start: the guard fires (the Ultra mark was left behind).
    const guard = bootGuard('ultra', true, false, false, true);
    expect(guard).toMatchObject({ preset: 'phone', fellBack: true });
    const b = new BootTrail(store, guard.preset, () => now);
    const r = b.noteCrash();
    expect(r.skipped).toBe('gi');
    expect(r.line).toBe('Stopped at: post chain 5/10, SSGI pass (GPU ~180 MB); next Ultra skips it.');
    expect(parseSkips(store.getItem(SKIP_KEY))).toEqual(['gi']);
    expect(JSON.parse(store.getItem(CRASH_KEY)!).crumbs.length).toBe(2);
    // The new start's own trail replaces the old one; the crash trail stays.
    b.mark('start');
    expect((JSON.parse(store.getItem(TRAIL_KEY)!) as Trail).preset).toBe('phone');
    expect(b.text()).toContain('SSGI pass');

    // A later Ultra start on this device sees the switched-off pass.
    const c = new BootTrail(store, 'ultra', () => now);
    expect(c.skips).toEqual(['gi']);
    expect(c.crash?.crumbs.length).toBe(2);
  });

  it('a Phone start killed while the simulation builds the city: named on the next start, no Ultra pass switched off', () => {
    const store = new FakeStore();
    let now = 0;
    const a = new BootTrail(store, 'phone', () => now);
    a.gauge = () => ({ heap: 150 });
    a.mark('start', { detail: 'phone touch 852x393@3' });
    now += 40;
    a.mark('sim', { detail: 'seed 1337' });
    // ...killed. The guard: Phone -> Phone in safe mode.
    const guard = bootGuard('phone', true, false, false, true);
    expect(guard).toMatchObject({ preset: 'phone', safe: true, fellBack: true });
    const b = new BootTrail(store, guard.preset, () => now);
    const r = b.noteCrash();
    expect(r.skipped).toBeNull();
    expect(r.line).toBe('Stopped at: city (simulation), seed 1337 (JS 150 MB).');
    expect(stoppedAt(r.last)).toBe('city (simulation), seed 1337 (JS 150 MB)');
    expect(store.getItem(SKIP_KEY)).toBeNull();
  });

  it('a Phone trail that happens to end on a post crumb switches nothing off (only Ultra has the passes)', () => {
    const store = new FakeStore();
    const a = new BootTrail(store, 'phone');
    a.mark('post', { step: [3, 10], pass: 'gtao' });
    expect(new BootTrail(store, 'phone').noteCrash().skipped).toBeNull();
  });

  it('after "running" the play crumbs stop, a lost context is still written', () => {
    const store = new FakeStore();
    const t = new BootTrail(store, 'high');
    t.mark('ok');
    t.mark('play', { detail: '5 s on screen' });
    expect(t.last?.stage).toBe('ok');
    t.mark('play', { detail: 'WebGL context lost' });
    expect(t.last?.detail).toBe('WebGL context lost');
  });

  it('survives blocked or corrupt storage', () => {
    const bad = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); }, removeItem: () => undefined };
    const t = new BootTrail(bad, 'ultra');
    t.mark('start');
    expect(t.last?.stage).toBe('start');
    const s = new FakeStore();
    s.setItem(TRAIL_KEY, '{not json');
    s.setItem(SKIP_KEY, '["gi","nonsense",3]');
    const u = new BootTrail(s, 'ultra');
    expect(u.previous).toBeNull();
    expect(u.skips).toEqual(['gi']);
    expect(u.noteCrash()).toEqual({ line: '', skipped: null, last: null });
  });
});

describe('GPU tally sizes', () => {
  it('counts texel and storage bytes', () => {
    expect(texelBytes(0x881a, 0x1908, 0x140b)).toBe(8); // RGBA16F
    expect(texelBytes(0x1908, 0x1908, 0x1401)).toBe(4); // unsized RGBA8
    expect(texelBytes(0x1908, 0x1908, 0x1406)).toBe(16); // unsized RGBA float
    expect(storageBytes(1, 0x8058, 256, 256)).toBe(256 * 256 * 4);
    expect(storageBytes(3, 0x8058, 4, 4)).toBe((16 + 4 + 1) * 4);
    expect(storageBytes(1, 0x881a, 8, 8, 6)).toBe(8 * 8 * 8 * 6);
  });
});

describe('phone Ultra formats', () => {
  it('no MSAA on phones (TAA antialiases), safe formats and a progressive chain; desktop unchanged', () => {
    expect(PHONE_ULTRA).toMatchObject({ msaa: 0, progressivePost: true, safeFormats: true });
    expect(DESKTOP_ULTRA).toMatchObject({ msaa: 4, progressivePost: false, safeFormats: false });
    // Desktop's fixed allocations are what they were (1280x720 at 1x).
    const px = 1280 * 720;
    const shadow = 2 * 4096 * 4096 * 8;
    const ground = (4096 ** 2 + 3072 ** 2) * 4 * (4 / 3);
    const expected = (shadow + ground + px * 4 * 12 + px * 4 + px * 8 * 7 + (px / 4) * 8 * 5) / 1048576;
    expect(fixedGpuMB(DESKTOP_ULTRA, 1280, 720, 1)).toBeCloseTo(expected, 6);
  });
});
