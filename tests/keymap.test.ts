import { describe, expect, it } from 'vitest';
import { BINDABLE, bindableCode, bindKey, keyLabel, physicalOf, promptKey, remapTable, sanitizeBindings } from '../src/core/keymap';
import { DEFAULT_SETTINGS, parseSettings, sectionLayout, serializeSettings } from '../src/systems/settings';

describe('key rebinding', () => {
  it('defaults: every action on its own key, nothing remapped', () => {
    const codes = BINDABLE.map((a) => a.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const a of BINDABLE) expect(physicalOf({}, a.id)).toBe(a.code);
    expect(remapTable({})).toBeNull();
  });

  it('binding a free key: the new key does the action, the old one does nothing', () => {
    const b = bindKey({}, 'interact', 'KeyY');
    expect(physicalOf(b, 'interact')).toBe('KeyY');
    const m = remapTable(b)!;
    expect(m.get('KeyY')).toBe('KeyF');
    expect(m.get('KeyF')).toBe('');
    // untouched keys pass straight through (not in the table)
    expect(m.get('KeyE')).toBe('KeyE');
    expect(m.get('KeyZ')).toBeUndefined();
  });

  it('binding a key another action has swaps the two', () => {
    const b = bindKey({}, 'interact', 'KeyE');
    expect(physicalOf(b, 'interact')).toBe('KeyE');
    expect(physicalOf(b, 'use')).toBe('KeyF');
    const m = remapTable(b)!;
    expect(m.get('KeyE')).toBe('KeyF');
    expect(m.get('KeyF')).toBe('KeyE');
    // swapping back stores nothing
    expect(bindKey(b, 'interact', 'KeyF')).toEqual({});
  });

  it('never two actions on one key, whatever the order of binds', () => {
    let b = {};
    const keys = ['KeyE', 'KeyW', 'Space', 'KeyF', 'ArrowUp', 'KeyQ', 'KeyT', 'KeyE'];
    BINDABLE.slice(0, keys.length).forEach((a, i) => (b = bindKey(b, a.id, keys[i])));
    const phys = BINDABLE.map((a) => physicalOf(b, a.id));
    expect(new Set(phys).size).toBe(phys.length);
  });

  it('Escape, Tab, digits and F keys stay fixed; junk is dropped', () => {
    for (const c of ['Escape', 'Tab', 'Digit1', 'F3', 'Numpad4', '']) expect(bindableCode(c)).toBe(false);
    expect(bindKey({}, 'interact', 'Digit2')).toEqual({});
    expect(sanitizeBindings({ interact: 'KeyY', nonsense: 'KeyZ', use: 'Escape', talk: 5 })).toEqual({ interact: 'KeyY' });
    expect(sanitizeBindings('x')).toEqual({});
    // two actions saved on one key: the later one wins and the other is swapped off it
    const s = sanitizeBindings({ interact: 'KeyY', use: 'KeyY' });
    expect(physicalOf(s, 'use')).toBe('KeyY');
    expect(physicalOf(s, 'interact')).not.toBe('KeyY');
  });

  it('prompts show the key you press now', () => {
    const b = bindKey({}, 'interact', 'KeyY');
    expect(promptKey(b, 'F')).toBe('Y');
    expect(promptKey(b, 'E')).toBe('E');
    expect(promptKey(b, 'Click')).toBe('Click');
    expect(promptKey(bindKey({}, 'sprint', 'ControlLeft'), 'Shift')).toBe('Ctrl');
    expect(keyLabel('ArrowUp')).toBe('↑');
  });
});

describe('settings: mute is remembered, the Keys group only with a keyboard', () => {
  it('mute round-trips', () => {
    expect(DEFAULT_SETTINGS.muted).toBe(false);
    const s = parseSettings(serializeSettings({ ...DEFAULT_SETTINGS, muted: true }));
    expect(s.muted).toBe(true);
  });
  it('Keys sit inside Controls on desktop, not on touch', () => {
    const keys = (touch: boolean) => sectionLayout('controls', { ultra: false, low: false, touch }).some((g) => g.spec.kind === 'keys');
    expect(keys(false)).toBe(true);
    expect(keys(true)).toBe(false);
  });
});
