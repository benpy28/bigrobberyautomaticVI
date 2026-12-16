import { describe, expect, it } from 'vitest';
import { hintItems, type Hint } from '../src/ui/components';
import { ICONS, icon, pathNumbers } from '../src/ui/icons';
import { COLOR, contrast, FONT_SIZE, FONT_UI, over, parseColor, RADIUS, SPACE, TAP } from '../src/ui/tokens';

// Read the stylesheet as text (vitest turns CSS imports into nothing; no Node types in this project).
const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, e: string): string };
const css = fs.readFileSync(new URL('../src/ui/tokens.css', import.meta.url), 'utf8');
const block = (sel: string) => {
  const i = css.indexOf(`${sel} {`);
  return css.slice(i, css.indexOf('}', i));
};
const vars = (text: string) => new Map([...text.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const root = vars(block(':root'));
const touch = vars(block('body.touch'));
const rgb = (c: string): [number, number, number] => parseColor(c).slice(0, 3) as [number, number, number];

describe('design tokens', () => {
  it('the CSS and the TS constants agree', () => {
    for (const [k, v] of Object.entries(COLOR)) expect(root.get(k), k).toBe(v);
    for (const [k, v] of Object.entries(FONT_SIZE.desktop)) expect(root.get(`fs-${k}`), k).toBe(`${v}px`);
    for (const [k, v] of Object.entries(FONT_SIZE.touch)) expect(touch.get(`fs-${k}`), k).toBe(`${v}px`);
    for (const [k, v] of Object.entries(SPACE)) expect(root.get(k)).toBe(`${v}px`);
    for (const [k, v] of Object.entries(RADIUS)) expect(root.get(`r-${k}`)).toBe(`${v}px`);
    expect(root.get('tap')).toBe(`${TAP.desktop}px`);
    expect(touch.get('tap')).toBe(`${TAP.touch}px`);
    expect(root.get('font-ui')).toBe(FONT_UI);
  });

  it('no text under 12 px, touch targets at least 44 px', () => {
    for (const set of [FONT_SIZE.desktop, FONT_SIZE.touch]) for (const v of Object.values(set)) expect(v).toBeGreaterThanOrEqual(12);
    expect(TAP.touch).toBeGreaterThanOrEqual(44);
    // the scale goes up step by step
    for (const set of [FONT_SIZE.desktop, FONT_SIZE.touch]) {
      const v = Object.values(set);
      for (let i = 1; i < v.length; i++) expect(v[i]).toBeGreaterThan(v[i - 1]);
    }
  });

  it('text colours read on the surfaces they sit on, worst case a bright sky behind the glass', () => {
    const page = rgb(COLOR['bg-0']);
    // the panel over the darkest page and over a bright sky (the game shows through its 8% transparency)
    const bases: [number, number, number][] = [over(COLOR.panel, page), over(COLOR.panel, [235, 235, 245])];
    const rows = bases.flatMap((b) => [b, over(COLOR['panel-2'], b)]);
    const raised = bases.map((b) => over(COLOR['panel-3'], b));
    const check = (t: keyof typeof COLOR, on: [number, number, number][], min: number) => {
      for (const s of on) expect(contrast(rgb(COLOR[t]), s), t).toBeGreaterThanOrEqual(min);
    };
    // body text (4.5:1) on panels and rows; the main two on raised (hover / selected / key caps) too
    for (const t of ['text', 'text-2', 'text-3', 'accent-2', 'money', 'hot', 'warn', 'ok'] as const) check(t, rows, 4.5);
    for (const t of ['text', 'text-2'] as const) check(t, raised, 4.5);
    // pink, red and blue: 4.5:1 on the dark panel, 3:1 (bold labels, borders, fills) on every surface
    for (const t of ['accent', 'danger', 'police'] as const) {
      check(t, [bases[0]], 4.5);
      check(t, [...rows, ...raised], 3);
    }
    // text on an accent fill (primary buttons, the active tab)
    expect(contrast(rgb(COLOR['on-accent']), rgb(COLOR.accent))).toBeGreaterThanOrEqual(4.5);
  });

  it('contrast maths: black on white is 21, a colour on itself 1', () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrast([120, 30, 200], [120, 30, 200])).toBe(1);
    expect(parseColor('rgba(1, 2, 3, 0.5)')).toEqual([1, 2, 3, 0.5]);
    expect(over('rgba(255, 255, 255, 0.5)', [0, 0, 0])).toEqual([127.5, 127.5, 127.5]);
  });
});

describe('icons', () => {
  it('every icon stays on the 24 x 24 grid and renders as one path in currentColor', () => {
    for (const [name, def] of Object.entries(ICONS)) {
      expect(def.d, name).toMatch(/^[MLHVCSQTAZ0-9.\s-]+$/);
      for (const n of pathNumbers(def.d)) {
        expect(n, name).toBeGreaterThanOrEqual(0);
        expect(n, name).toBeLessThanOrEqual(24);
      }
      const svg = icon(name as keyof typeof ICONS, 20);
      expect(svg).toContain('viewBox="0 0 24 24"');
      expect(svg).toContain('currentColor');
    }
  });
});

describe('footer key hints', () => {
  const run = () => {};
  const hints: Hint[] = [
    { keys: ['Drag'], label: 'Move', touch: 'Drag: move' },
    { keys: ['Wheel'], label: 'Zoom', touch: false },
    { keys: ['KeyL'], label: 'Legend', run },
    { keys: ['Escape'], label: 'Close', run, touch: false },
    { label: 'Two fingers: tilt', desktop: false },
  ];

  it('desktop: every hint with its keys, in order', () => {
    const d = hintItems(hints, false);
    expect(d.map((h) => h.label)).toEqual(['Move', 'Zoom', 'Legend', 'Close']);
    expect(d[2]).toMatchObject({ keys: ['KeyL'], action: true });
  });

  it('touch: no key caps, mouse-only hints gone, touch wording, buttons first', () => {
    const t = hintItems(hints, true);
    expect(t.map((h) => h.label)).toEqual(['Legend', 'Drag: move', 'Two fingers: tilt']);
    expect(t.every((h) => h.keys.length === 0)).toBe(true);
    expect(t[0].action).toBe(true);
  });
});
