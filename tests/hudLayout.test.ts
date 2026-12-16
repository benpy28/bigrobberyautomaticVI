import { describe, expect, it } from 'vitest';
import {
  CTX, hudLayout, layoutProblems, MAX_NOTICES, NOTICE_GAP, NOTICE_H, overlaps, SYS_COLUMN, TOUCH_SPOTS, touchReserved,
  type HudLayoutInput, type Insets,
} from '../src/systems/hudLayout';

const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, e: string): string };
const touchCss = fs.readFileSync(new URL('../src/systems/touch.css', import.meta.url), 'utf8');

const DESKTOP: [number, number][] = [[1600, 900], [1280, 720]];
const PHONE: [number, number][] = [[852, 393], [734, 343]];
const NOTCH: Insets = { t: 0, r: 59, b: 21, l: 59 };

function states(w: number, h: number, touch: boolean, safe?: Insets): HudLayoutInput[] {
  return [
    { w, h, touch, driving: false, menu: false, safe },
    { w, h, touch, driving: true, menu: false, safe },
    { w, h, touch, driving: false, menu: true, safe },
  ];
}
const label = (i: HudLayoutInput) => `${i.w}x${i.h}${i.touch ? ' touch' : ''}${i.driving ? ' driving' : ''}${i.menu ? ' menu' : ''}${i.safe ? ' notch' : ''}`;

describe('HUD zones', () => {
  it('overlaps is strict (touching edges do not count)', () => {
    expect(overlaps({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 })).toBe(false);
    expect(overlaps({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 10, h: 10 })).toBe(true);
  });

  for (const [w, h] of DESKTOP) {
    for (const i of states(w, h, false)) {
      it(`desktop ${label(i)}: no two zones meet, all on screen`, () => {
        expect(layoutProblems(i)).toEqual([]);
      });
    }
  }
  for (const [w, h] of PHONE) {
    for (const i of states(w, h, true)) {
      it(`phone ${label(i)}: no zones meet each other, a touch button, or the screen edge`, () => {
        expect(layoutProblems(i)).toEqual([]);
      });
    }
  }
  for (const i of states(852, 393, true, NOTCH)) {
    it(`phone with a notch and a home bar ${label(i)}`, () => {
      expect(layoutProblems(i)).toEqual([]);
    });
  }

  it('the checker does find a collision (mutation check)', () => {
    // a phone screen too short for the stack between the thumbs
    expect(layoutProblems({ w: 600, h: 240, touch: true, driving: false, menu: false }).length).toBeGreaterThan(0);
  });

  it('right column = the police, notices on the left (on the right only while a menu covers the left)', () => {
    for (const [w, h] of [...DESKTOP, ...PHONE]) {
      const touch = w < 1000;
      const z = hudLayout({ w, h, touch, driving: false, menu: false });
      expect(z.status!.rect.x + z.status!.rect.w).toBeGreaterThan(w * 0.9);
      expect(z.notices!.rect.x).toBeLessThan(w * 0.3);
      const m = hudLayout({ w, h, touch, driving: false, menu: true });
      expect(m.notices!.rect.x).toBeGreaterThan(m.menu!.rect.x + m.menu!.rect.w - 1);
    }
  });

  it('notice zones fit their maximum', () => {
    expect(MAX_NOTICES.desktop).toBe(3);
    expect(MAX_NOTICES.touch).toBe(2);
    for (const [w, h] of DESKTOP) {
      const n = hudLayout({ w, h, touch: false, driving: false, menu: false }).notices!;
      expect(n.max).toBe(3);
      expect(n.rect.h).toBeGreaterThanOrEqual(3 * NOTICE_H.desktop + 2 * NOTICE_GAP);
    }
    for (const [w, h] of PHONE) {
      for (const i of states(w, h, true)) {
        const n = hudLayout(i).notices!;
        expect(n.max).toBeGreaterThanOrEqual(1);
        expect(n.max).toBeLessThanOrEqual(2);
        expect(n.rect.h).toBeGreaterThanOrEqual(n.max * NOTICE_H.touch + (n.max - 1) * NOTICE_GAP);
      }
    }
  });

  it('touch: the prompt sits between the thumbs, the weapon block is left to the WEAPON button', () => {
    for (const [w, h] of PHONE) {
      const z = hudLayout({ w, h, touch: true, driving: false, menu: false });
      expect(z.gear).toBeUndefined();
      expect(z.prompt!.rect.y).toBeGreaterThan(h * 0.6);
      expect(z.prompt!.rect.w).toBeGreaterThanOrEqual(200);
      const d = hudLayout({ w, h, touch: true, driving: true, menu: false });
      expect(d.gear).toBeDefined();
      expect(d.crosshair).toBeUndefined();
      expect(d.speech!.rect.w).toBeGreaterThanOrEqual(180);
    }
  });

  it('the touch button table matches touch.css', () => {
    const num = (re: RegExp, text: string) => Number(re.exec(text)?.[1]);
    for (const t of TOUCH_SPOTS) {
      const i = touchCss.indexOf(`${t.sel} {`);
      expect(i, t.sel).toBeGreaterThanOrEqual(0);
      let rule = touchCss.slice(i, touchCss.indexOf('}', i));
      // a driving override takes its size from the base rule
      const base = t.sel.replace('#touch.driving ', '');
      if (base !== t.sel && !/width:/.test(rule)) rule += touchCss.slice(touchCss.indexOf(`${base} {`), touchCss.indexOf('}', touchCss.indexOf(`${base} {`))).replace(/right:[^;]+;|bottom:[^;]+;/g, '');
      expect(num(/right: calc\(var\(--sr\) \+ (\d+)px\)/, rule), t.sel).toBe(t.right);
      expect(num(/bottom: calc\(var\(--sb\) \+ (\d+)px\)/, rule), t.sel).toBe(t.bottom);
      // size: the rule's own, else the .t-btn default (60)
      const w = num(/width: (\d+)px/, rule);
      const h = num(/height: (\d+)px/, rule);
      if (!Number.isNaN(w)) expect(w, t.sel).toBe(t.w);
      else expect(t.w, t.sel).toBe(60);
      if (!Number.isNaN(h)) expect(h, t.sel).toBe(t.h);
      else expect(t.h, t.sel).toBe(60);
    }
    expect(touchCss).toContain(`right: calc(var(--sr) + ${CTX.foot.right}px); bottom: calc(var(--sb) + ${CTX.foot.bottom}px + var(--slot, 0) * ${CTX.step}px); width: ${CTX.size}px; height: ${CTX.size}px;`);
    expect(touchCss).toContain(`right: calc(var(--sr) + ${CTX.drive.right}px); bottom: calc(var(--sb) + ${CTX.drive.bottom}px + var(--slot, 0) * ${CTX.step}px);`);
    expect(touchCss).toContain(`.t-sys { position: absolute; left: calc(var(--sl) + ${SYS_COLUMN.left}px); top: calc(var(--st) + ${SYS_COLUMN.top}px);`);
  });

  it('touch reserves nothing off touch', () => {
    expect(touchReserved({ w: 1600, h: 900, touch: false, driving: false, menu: false })).toEqual([]);
    expect(touchReserved({ w: 852, h: 393, touch: true, driving: true, menu: false }).length).toBeGreaterThan(5);
  });
});
