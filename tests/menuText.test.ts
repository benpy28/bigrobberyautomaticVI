import { describe, expect, it } from 'vitest';
import { BINDABLE, bindKey, keyLabel } from '../src/core/keymap';
import { clockText, helpSheet, pauseSummary, POLICE_TIPS } from '../src/ui/menuText';

const rows = (sheet: ReturnType<typeof helpSheet>) => sheet.flatMap((g) => g.rows);

describe('controls sheet from the key bindings', () => {
  it('lists every bindable action exactly once, with its default key', () => {
    const sheet = helpSheet({});
    const count = new Map<string, number>();
    for (const r of rows(sheet)) for (const a of r.actions) count.set(a, (count.get(a) ?? 0) + 1);
    for (const a of BINDABLE) expect(count.get(a.id), a.id).toBe(1);
    expect([...count.keys()].every((id) => BINDABLE.some((a) => a.id === id))).toBe(true);
    for (const r of rows(sheet)) {
      for (const id of r.actions) expect(r.keys).toContain(keyLabel(BINDABLE.find((a) => a.id === id)!.code));
    }
    const move = rows(sheet).find((r) => r.actions.includes('up'))!;
    expect(move.keys).toEqual(['W', 'A', 'S', 'D']);
    const fire = rows(sheet).find((r) => r.actions.includes('fire'))!;
    expect(fire.keys).toEqual(['Left click', 'J']);
  });

  it('shows a rebound key (and the key it swapped with)', () => {
    let b = bindKey({}, 'interact', 'KeyY');
    b = bindKey(b, 'map', 'KeyF'); // F is free now
    b = bindKey(b, 'talk', 'KeyE'); // swaps with use
    const r = rows(helpSheet(b));
    const of = (id: string) => r.find((x) => x.actions.includes(id))!.keys;
    expect(of('interact')).toEqual(['Y']);
    expect(of('map')).toEqual(['F']);
    expect(of('talk')).toEqual(['E']);
    expect(of('use')).toEqual(['T']);
    // no key shows for two actions
    const shown = r.flatMap((x) => x.actions.map((id) => r.find((y) => y.actions.includes(id))!.keys[x.actions.indexOf(id)]));
    expect(new Set(shown).size).toBe(shown.length);
  });

  it('fixed keys stay fixed; the cinematic key only on Ultra', () => {
    const labels = (o = {}) => rows(helpSheet({}, o)).map((r) => r.label);
    expect(rows(helpSheet({})).some((r) => r.keys.includes('Esc'))).toBe(true);
    expect(rows(helpSheet({})).find((r) => r.actions.includes('bag'))!.keys).toEqual(['I', 'Tab']);
    expect(labels()).not.toContain('Cinematic camera');
    expect(labels({ ultra: true })).toContain('Cinematic camera');
  });

  it('touch: no keys, the thumbs instead', () => {
    const t = helpSheet({}, { touch: true });
    expect(t.map((g) => g.title)).toEqual(['Left thumb', 'Right thumb', 'Screens']);
    expect(rows(t).every((r) => r.keys.length === 0)).toBe(true);
    // a copy: changing it doesn't change the next one
    t[0].rows[0].label = 'x';
    expect(helpSheet({}, { touch: true })[0].rows[0].label).not.toBe('x');
  });

  it('has the police tips', () => {
    expect(POLICE_TIPS.length).toBeGreaterThanOrEqual(3);
    expect(POLICE_TIPS.some((t) => /CCTV/.test(t))).toBe(true);
  });
});

describe('pause summary', () => {
  it('cash, record when not wanted, time and district', () => {
    const s = pauseSummary({ cash: 20250.7, stars: 0, record: 'Clean record', clock: 0.5, district: 'Downtown' });
    expect(s).toEqual({ cash: '$20,250', stars: 0, status: 'Clean record', time: '12:00', district: 'Downtown' });
  });
  it('stars instead of the record while wanted (clamped 0-6)', () => {
    expect(pauseSummary({ cash: 0, stars: 1, record: 'r', clock: 0, district: 'd' }).status).toBe('Wanted: 1 star');
    expect(pauseSummary({ cash: 0, stars: 3, record: 'r', clock: 0, district: 'd' }).status).toBe('Wanted: 3 stars');
    expect(pauseSummary({ cash: 0, stars: 9, record: 'r', clock: 0, district: 'd' }).stars).toBe(6);
  });
  it('clock text wraps and pads', () => {
    expect(clockText(0)).toBe('0:00');
    expect(clockText(7 / 24 + 5 / 1440)).toBe('7:05');
    expect(clockText(1.25)).toBe('6:00');
    expect(clockText(-0.25)).toBe('18:00');
    expect(clockText(23 / 24 + 59 / 1440)).toBe('23:59');
  });
});
