/**
 * The settings menu (DOM) on the shared screen frame (src/ui/screen.ts) and the screen stack: opened from the
 * pause menu, the title screen and the gear on the phone's status bar. Five tabs (Graphics, Controls, Audio, Display,
 * Game), laid out by `sectionLayout` (settings.ts, pure): headed groups of rows drawn from SETTINGS_SCHEMA,
 * plus the menu's own pieces (the graphics preset, the key bindings inside Controls on desktop, New save in
 * Game behind a confirm). One close control (the header's ✕, Esc), the body scrolls inside the panel.
 * Rows are big enough for a thumb (sliders with a wide track, toggles and segmented choices you tap).
 * Every change is applied and saved at once; rows that need a reload say so, and a "Reload to apply"
 * button appears in the footer once one has changed.
 */
import { formatValue, needsReload, sectionLayout, validValue, visibleSections } from './settings';
import { BINDABLE, bindableCode, bindKey, keyLabel, physicalOf, type Bindings } from '../core/keymap';
import type { LayoutGroup, MenuContext, Row, SectionId, Settings } from './settings';
import { Screen } from '../ui/screen';
import { button, focusStep, section } from '../ui/components';
import type { HostedScreen } from '../ui/screenHost';

export interface PresetChoice {
  id: string;
  label: string;
}

export interface SettingsMenuDeps {
  ctx: MenuContext;
  get: () => Settings;
  /** A value changed (already validated): apply and save it. */
  set: (s: Settings) => void;
  presets: readonly PresetChoice[];
  preset: string;
  /** Switch the graphics preset (reloads the page; may ask to confirm first: return a message to show). */
  choosePreset: (id: string) => string | void;
  /** Render scale is run by the frame-rate governor on this preset. */
  autoScale: boolean;
  reload: () => void;
  /** Key bindings (the Keys group of Controls, desktop only). */
  keys?: { get: () => Bindings; set: (b: Bindings) => void };
  /** Game > New save: wipe the save and start over (after the confirm). */
  newSave?: () => void;
}

export class SettingsMenu implements HostedScreen {
  readonly frame: Screen;
  private section: SectionId = 'graphics';
  private pending = new Set<string>();
  private note: HTMLElement;
  /** The Keys group is waiting for a key for this action. */
  private capturing: string | null = null;
  /** Game > New save: the confirm is showing. */
  private confirmWipe = false;

  constructor(parent: HTMLElement, private readonly d: SettingsMenuDeps) {
    this.frame = new Screen(parent, {
      id: 'settings',
      title: 'Settings',
      tabs: visibleSections(d.ctx).map(([id, label]) => ({ id, label })),
      tab: this.section,
      onTab: (id) => {
        this.section = id as SectionId;
        this.capturing = null;
        this.confirmWipe = false;
        this.note.textContent = '';
        this.render();
        this.frame.body.scrollTop = 0;
      },
      hints: () => [
        ...(this.pending.size ? [{ label: 'Reload to apply', run: () => this.d.reload(), icon: 'check' as const }] : []),
        { keys: ['KeyQ', 'KeyE'], label: 'Tabs', touch: false },
        { keys: ['Escape'], label: 'Close', run: () => this.frame.requestClose(), touch: false },
      ],
    });
    this.frame.root.classList.add('st');
    this.note = document.createElement('p');
    this.note.className = 'st-note';
    this.note.setAttribute('role', 'status');
  }

  get open(): boolean {
    return this.frame.open;
  }

  show(): void {
    this.capturing = null;
    this.confirmWipe = false;
    this.note.textContent = '';
    this.frame.show();
    this.render();
  }

  hide(): void {
    this.capturing = null;
    this.frame.hide();
  }

  /** The Keys group is waiting for a key: every key comes here first (Esc cancels). */
  grabsKeys(): boolean {
    return this.capturing !== null;
  }

  key(code: string): boolean | void {
    if (this.capturing) {
      const id = this.capturing;
      this.capturing = null;
      if (code !== 'Escape' && this.d.keys) {
        if (bindableCode(code)) this.d.keys.set(bindKey(this.d.keys.get(), id, code));
        else this.note.textContent = `${keyLabel(code)} can't be bound (Esc, Tab, number and F keys are fixed).`;
      } else this.note.textContent = '';
      this.render();
      return;
    }
    if (code === 'KeyQ' || code === 'BracketLeft') return this.frame.stepTab(-1);
    if (code === 'KeyE' || code === 'BracketRight') return this.frame.stepTab(1);
    if (code === 'ArrowDown' || code === 'ArrowUp') return focusStep(this.frame.body, code === 'ArrowDown' ? 1 : -1);
    // Tab / Enter / Space: the browser's own focus and button handling.
    return false;
  }

  private render(): void {
    const body = this.frame.body;
    const scroll = body.scrollTop;
    body.replaceChildren(this.note);
    for (const g of sectionLayout(this.section, this.d.ctx)) body.appendChild(this.group(g));
    body.scrollTop = scroll;
    this.frame.renderHints();
  }

  private group(g: LayoutGroup): HTMLElement {
    const { el, body } = section(g.spec.label, `st-group st-g-${g.spec.id}`);
    if (g.spec.kind === 'preset') body.appendChild(this.presetRow());
    else if (g.spec.kind === 'keys') this.keyRows(body);
    else if (g.spec.kind === 'save') this.saveRows(body);
    for (const r of g.rows) body.appendChild(this.row(r));
    return el;
  }

  /** Keys: one row per action, click its key then press the new one (a key in use swaps). */
  private keyRows(into: HTMLElement): void {
    const k = this.d.keys;
    if (!k) return;
    const b = k.get();
    for (const a of BINDABLE) {
      const { row, ctl } = this.shell(a.label);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'st-btn st-key';
      const waiting = this.capturing === a.id;
      btn.textContent = waiting ? 'Press a key…' : keyLabel(physicalOf(b, a.id));
      btn.classList.toggle('is-active', waiting);
      btn.classList.toggle('st-changed', physicalOf(b, a.id) !== a.code);
      btn.addEventListener('click', () => {
        this.capturing = waiting ? null : a.id;
        this.note.textContent = this.capturing ? 'Press the new key (Esc cancels). A key already in use swaps over.' : '';
        this.render();
      });
      ctl.appendChild(btn);
      into.appendChild(row);
    }
    if (Object.keys(b).length) {
      const { row, ctl } = this.shell('All keys');
      ctl.appendChild(button('Reset to defaults', 'secondary', () => {
        k.set({});
        this.render();
      }));
      into.appendChild(row);
    }
  }

  /** Game: what is saved and when, and New save behind a confirm. */
  private saveRows(into: HTMLElement): void {
    const p = document.createElement('p');
    p.className = 'st-text';
    p.textContent = "The game saves itself in this browser every 20 s, when you pause and when you sleep at home, but not while you're wanted, dead or holding hot cash.";
    into.appendChild(p);
    const { row, ctl } = this.shell('New save', 'Start over from nothing');
    if (!this.confirmWipe) {
      ctl.appendChild(button('New save…', 'danger', () => {
        this.confirmWipe = true;
        this.render();
      }));
      into.appendChild(row);
      return;
    }
    into.appendChild(row);
    const box = document.createElement('div');
    box.className = 'st-confirm';
    box.setAttribute('role', 'alertdialog');
    const msg = document.createElement('p');
    msg.textContent = 'Wipe this save? Your cash, bank, homes, cars, guns, items and record go for good. This cannot be undone.';
    const acts = document.createElement('div');
    acts.className = 'st-confirm-acts';
    const keep = button('Keep my save', 'secondary', () => {
      this.confirmWipe = false;
      this.render();
    });
    acts.append(keep, button('Wipe it and start over', 'danger', () => this.d.newSave?.()));
    box.append(msg, acts);
    into.appendChild(box);
    keep.focus();
  }

  private shell(label: string, hint?: string, reload?: boolean): { row: HTMLElement; ctl: HTMLElement } {
    const row = document.createElement('div');
    row.className = 'st-row';
    const l = document.createElement('div');
    l.className = 'st-label';
    l.textContent = label;
    if (hint || reload) {
      const h = document.createElement('small');
      h.textContent = [hint, reload ? 'after a reload' : ''].filter(Boolean).join(' · ');
      l.appendChild(h);
    }
    const ctl = document.createElement('div');
    ctl.className = 'st-ctl';
    row.append(l, ctl);
    return { row, ctl };
  }

  private segment(options: readonly (readonly [string | number, string])[], current: unknown, pick: (v: string | number, b: HTMLButtonElement) => void): HTMLElement {
    const seg = document.createElement('div');
    seg.className = 'st-seg';
    seg.setAttribute('role', 'radiogroup');
    for (const [val, label] of options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'st-btn';
      b.textContent = label;
      b.setAttribute('role', 'radio');
      const on = val === current;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', String(on));
      b.addEventListener('click', () => pick(val, b));
      seg.appendChild(b);
    }
    return seg;
  }

  private presetRow(): HTMLElement {
    const { row, ctl } = this.shell('Preset', 'Detail level', true);
    ctl.appendChild(this.segment(this.d.presets.map((p) => [p.id, p.label] as const), this.d.preset, (id) => {
      if (id === this.d.preset) return;
      const msg = this.d.choosePreset(String(id));
      this.note.textContent = msg || '';
    }));
    return row;
  }

  private change(r: Row, v: unknown): void {
    const s = { ...this.d.get() };
    const ok = validValue(r.key, v);
    if (ok === undefined) return;
    const before = s[r.key];
    (s as unknown as Record<string, unknown>)[r.key] = ok;
    this.d.set(s);
    if (needsReload(r, this.d.ctx) && ok !== before) {
      this.pending.add(r.key);
      this.frame.renderHints();
    }
  }

  private row(r: Row): HTMLElement {
    const reload = needsReload(r, this.d.ctx);
    const auto = r.key === 'renderScale' && this.d.autoScale;
    const { row, ctl } = this.shell(r.label, auto ? 'Automatic on this preset' : r.hint, reload);
    row.dataset.key = r.key;
    const v = this.d.get()[r.key];
    if (r.kind === 'range') {
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(r.min);
      input.max = String(r.max);
      input.step = String(r.step);
      input.value = String(v);
      input.disabled = auto;
      input.setAttribute('aria-label', r.label);
      const out = document.createElement('output');
      out.textContent = formatValue(r, v);
      input.addEventListener('input', () => {
        const n = Number(input.value);
        out.textContent = formatValue(r, n);
        this.change(r, n);
      });
      ctl.append(input, out);
    } else if (r.kind === 'toggle') {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'st-btn st-toggle';
      b.setAttribute('role', 'switch');
      const paint = (on: boolean) => {
        b.classList.toggle('is-active', on);
        b.textContent = on ? 'On' : 'Off';
        b.setAttribute('aria-checked', String(on));
      };
      paint(!!v);
      b.addEventListener('click', () => {
        const on = !this.d.get()[r.key];
        paint(on);
        this.change(r, on);
      });
      ctl.appendChild(b);
    } else {
      const seg = this.segment(r.options!, v, (val, b) => {
        for (const c of b.parentElement!.children) {
          c.classList.toggle('is-active', c === b);
          c.setAttribute('aria-checked', String(c === b));
        }
        this.change(r, val);
      });
      ctl.appendChild(seg);
    }
    return row;
  }
}
