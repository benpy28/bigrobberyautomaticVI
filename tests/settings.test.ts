import { describe, expect, it } from 'vitest';
import {
  bloodLook, DEFAULT_SETTINGS, formatValue, groupOf, lookScale, parseSettings, rowVisible, sanitizeSettings, sectionLayout, serializeSettings, SETTINGS_KEY, SETTINGS_SCHEMA,
  validValue, visibleRows, visibleSections, needsReload,
} from '../src/systems/settings';
import type { MenuContext, Settings } from '../src/systems/settings';

describe('settings', () => {
  it('has a schema row for every setting and a default for every row', () => {
    const keys = Object.keys(DEFAULT_SETTINGS).sort();
    expect(SETTINGS_SCHEMA.map((r) => r.key).sort()).toEqual(keys);
    for (const r of SETTINGS_SCHEMA) expect(validValue(r.key, DEFAULT_SETTINGS[r.key])).toEqual(DEFAULT_SETTINGS[r.key]);
  });

  it('loads missing, empty or corrupt storage as the defaults', () => {
    for (const t of [null, undefined, '', '{', 'not json', 'null', '42', '"x"', '[1,2]', 'true']) {
      expect(parseSettings(t)).toEqual(DEFAULT_SETTINGS);
    }
  });

  it('keeps valid values, drops wrong types and unknown keys, clamps and snaps numbers', () => {
    const s = parseSettings(JSON.stringify({
      master: 0.42, effects: '0.5', music: 7, ambience: -3, fov: 200, sensFoot: NaN, sensAim: 0.33,
      invertY: true, subtitles: 'no', blood: 'reduced', shadows: 'ultra', fpsCap: 45, fpsCounter: 1, unknownThing: 5, __proto__: { x: 1 },
    }));
    expect(s.master).toBeCloseTo(0.4); // snapped to 0.05 steps
    expect(s.effects).toBe(DEFAULT_SETTINGS.effects); // string: dropped
    expect(s.music).toBe(1); // clamped
    expect(s.ambience).toBe(0);
    expect(s.fov).toBe(95);
    expect(s.sensFoot).toBe(DEFAULT_SETTINGS.sensFoot); // NaN in JSON is null: dropped
    expect(s.sensAim).toBeCloseTo(0.35);
    expect(s.invertY).toBe(true);
    expect(s.subtitles).toBe(true);
    expect(s.blood).toBe('reduced');
    expect(s.shadows).toBe('auto');
    expect(s.fpsCap).toBe(0);
    expect(s.fpsCounter).toBe(false);
    expect('unknownThing' in s).toBe(false);
  });

  it('round-trips, storing only what differs from the defaults', () => {
    const s: Settings = { ...DEFAULT_SETTINGS, fov: 82, blood: 'off', fpsCap: 60, invertY: true };
    const text = serializeSettings(s);
    expect(JSON.parse(text)).toEqual({ fov: 82, blood: 'off', fpsCap: 60, invertY: true });
    expect(parseSettings(text)).toEqual(s);
    expect(serializeSettings(DEFAULT_SETTINGS)).toBe('{}');
    expect(sanitizeSettings(JSON.parse(serializeSettings(DEFAULT_SETTINGS)))).toEqual(DEFAULT_SETTINGS);
  });

  it('shows Ultra-only rows on Ultra and the stick size only on touch', () => {
    const desk = { ultra: false, low: false, touch: false };
    const lo = visibleRows('graphics', desk).map((r) => r.key);
    const ul = visibleRows('graphics', { ...desk, ultra: true }).map((r) => r.key);
    expect(lo).not.toContain('motionBlur');
    expect(ul).toContain('motionBlur');
    expect(lo).toContain('shadows');
    expect(visibleRows('graphics', { ...desk, low: true }).map((r) => r.key)).not.toContain('shadows');
    expect(visibleRows('controls', desk).map((r) => r.key)).not.toContain('touchStick');
    expect(visibleRows('controls', { ...desk, touch: true }).map((r) => r.key)).toContain('touchStick');
    const aa = SETTINGS_SCHEMA.find((r) => r.key === 'antialias')!;
    expect(needsReload(aa, desk)).toBe(true);
    expect(needsReload(aa, { ...desk, ultra: true })).toBe(false);
  });

  it('formats values for the menu', () => {
    const row = (k: keyof Settings) => SETTINGS_SCHEMA.find((r) => r.key === k)!;
    expect(formatValue(row('master'), 0.45)).toBe('45%');
    expect(formatValue(row('fov'), 70)).toBe('70°');
    expect(formatValue(row('renderScale'), 0.75)).toBe('0.75x');
    expect(formatValue(row('invertY'), true)).toBe('On');
    expect(formatValue(row('blood'), 'reduced')).toBe('Reduced');
    expect(formatValue(row('fpsCap'), 0)).toBe('Off');
  });

  it('look scale picks the situation and inverts Y', () => {
    const s: Settings = { ...DEFAULT_SETTINGS, sensFoot: 1.5, sensAim: 0.5, sensDrive: 2, invertY: true };
    expect(lookScale(s, false, false)).toEqual({ x: 1.5, y: -1.5 });
    expect(lookScale(s, false, true)).toEqual({ x: 0.5, y: -0.5 });
    expect(lookScale(s, true, true)).toEqual({ x: 2, y: -2 });
  });

  it('blood levels: reduced is less and never red pools; off draws none and no wounds', () => {
    const f = bloodLook('full'), r = bloodLook('reduced'), o = bloodLook('off');
    expect(r.spray).toBeLessThan(f.spray);
    expect(r.size).toBeLessThan(f.size);
    expect(r.pools).toBe(false);
    expect(r.dark).toBeGreaterThan(f.dark);
    expect(o.spray).toBe(0);
    expect(o.pools).toBe(false);
    expect(o.wounds).toBe(false);
    expect(f.wounds && r.wounds).toBe(true);
  });
});

describe('settings menu layout (five tabs, headed groups)', () => {
  const ctxs: MenuContext[] = [];
  for (const ultra of [false, true]) for (const low of [false, true]) for (const touch of [false, true]) if (!(ultra && low)) ctxs.push({ ultra, low, touch });

  it('has the five tabs everywhere', () => {
    for (const c of ctxs) expect(visibleSections(c).map(([id]) => id)).toEqual(['graphics', 'controls', 'audio', 'display', 'game']);
  });

  it('shows every setting visible here exactly once, in its own tab', () => {
    for (const c of ctxs) {
      const seen = new Map<string, number>();
      for (const [id] of visibleSections(c)) {
        for (const g of sectionLayout(id, c)) {
          expect(g.spec.section).toBe(id);
          for (const r of g.rows) {
            expect(r.section).toBe(id);
            seen.set(r.key, (seen.get(r.key) ?? 0) + 1);
          }
        }
      }
      const want = SETTINGS_SCHEMA.filter((r) => rowVisible(r, c)).map((r) => r.key).sort();
      expect([...seen.keys()].sort()).toEqual(want);
      for (const n of seen.values()) expect(n).toBe(1);
    }
  });

  it('every schema row is reachable on some device', () => {
    const all = new Set<string>();
    for (const c of ctxs) for (const [id] of visibleSections(c)) for (const g of sectionLayout(id, c)) for (const r of g.rows) all.add(r.key);
    expect([...all].sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
  });

  it('puts the menu pieces where they belong: preset first in Graphics, Keys in Controls on desktop, New save in Game', () => {
    const desk = { ultra: false, low: false, touch: false };
    expect(sectionLayout('graphics', desk)[0].spec.kind).toBe('preset');
    expect(sectionLayout('controls', desk).map((g) => g.spec.id)).toEqual(['camera', 'keys']);
    expect(sectionLayout('controls', { ...desk, touch: true }).map((g) => g.spec.id)).toEqual(['camera', 'touch']);
    expect(sectionLayout('display', desk).map((g) => g.spec.id)).toEqual(['hud', 'content']);
    expect(sectionLayout('game', desk).map((g) => g.spec.kind)).toEqual(['save']);
    // No Ultra effects group off Ultra (all its rows are Ultra-only), and it shows on Ultra.
    expect(sectionLayout('graphics', desk).some((g) => g.spec.id === 'effects')).toBe(false);
    expect(sectionLayout('graphics', { ...desk, ultra: true }).some((g) => g.spec.id === 'effects')).toBe(true);
  });

  it('a row with no group (or a stale one) still shows, in its tab', () => {
    const r = { key: 'fov', section: 'controls', label: 'x', kind: 'range' } as const;
    expect(groupOf(r)).toBe('camera');
    expect(groupOf({ ...r, group: 'hud' })).toBe('camera');
    expect(groupOf({ ...r, section: 'game' })).toBe('game');
  });

  it('keeps the storage key and the stored values as they were', () => {
    expect(SETTINGS_KEY).toBe('bra6-settings-v1');
    const old = JSON.stringify({ minimap: 1.2, subtitles: false, hints: false, blood: 'off', touchStick: 0.8, sensDrive: 1.5 });
    const s = parseSettings(old);
    expect([s.minimap, s.subtitles, s.hints, s.blood, s.touchStick, s.sensDrive]).toEqual([1.2, false, false, 'off', 0.8, 1.5]);
  });

  it('has a Voices switch and volume in Audio, validated like the other buses', () => {
    const rows = visibleRows('audio', { ultra: false, low: false, touch: false }).map((r) => r.key);
    expect(rows).toContain('voicesOn');
    expect(rows).toContain('voices');
    expect(DEFAULT_SETTINGS.voicesOn).toBe(true);
    const s = parseSettings(JSON.stringify({ voices: 3, voicesOn: 'yes' }));
    expect(s.voices).toBe(1);
    expect(s.voicesOn).toBe(true);
    expect(parseSettings(JSON.stringify({ voices: 0.31, voicesOn: false }))).toMatchObject({ voices: 0.3, voicesOn: false });
  });
});
