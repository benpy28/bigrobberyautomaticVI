/**
 * The settings menu (DOM): opened from the start / pause screen and the phone's Settings app. Drawn
 * from SETTINGS_SCHEMA (settings.ts); one section at a time behind tabs, so it never gets long. Rows
 * are big enough for a thumb (sliders with a wide track, toggles and segmented choices you tap).
 * Every change is applied and saved at once; rows that need a reload say so, and a Reload button
 * appears once one has changed.
 */
import { formatValue, needsReload, validValue, visibleRows, visibleSections } from './settings';
import { BINDABLE, bindableCode, bindKey, keyLabel, physicalOf, type Bindings } from '../core/keymap';
import type { MenuContext, Row, SectionId, Settings } from './settings';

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
  /** Key bindings (the Keys tab). */
  keys?: { get: () => Bindings; set: (b: Bindings) => void };
}

export class SettingsMenu {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private tabs: HTMLElement;
  private foot: HTMLElement;
  private section: SectionId = 'graphics';
  private pending = new Set<string>();
  private note: HTMLElement;
  /** The Keys tab is waiting for a key for this action. */
  private capturing: string | null = null;
  open = false;
  /** Called when the menu closes (main shows the start / pause panel again). */
  onClose: (() => void) | null = null;

  constructor(parent: HTMLElement, private readonly d: SettingsMenuDeps) {
    this.el = document.createElement('div');
    this.el.className = 'settings panel';
    this.el.hidden = true;
    this.el.innerHTML = '<div class="st-head"><h2>SETTINGS</h2><button class="st-x" aria-label="Back">✕</button></div>';
    this.tabs = document.createElement('div');
    this.tabs.className = 'st-tabs';
    for (const [id, label] of visibleSections(d.ctx)) {
      const b = document.createElement('button');
      b.className = 'st-tab';
      b.dataset.s = id;
      b.textContent = label;
      this.tabs.appendChild(b);
    }
    this.body = document.createElement('div');
    this.body.className = 'st-body';
    this.note = document.createElement('p');
    this.note.className = 'st-note';
    this.foot = document.createElement('div');
    this.foot.className = 'st-foot';
    this.el.append(this.tabs, this.body, this.note, this.foot);
    parent.appendChild(this.el);
    this.el.querySelector('.st-x')!.addEventListener('click', () => this.close());
    this.tabs.addEventListener('click', (e) => {
      const s = (e.target as HTMLElement).closest('[data-s]') as HTMLElement | null;
      if (!s) return;
      this.section = s.dataset.s as SectionId;
      this.render();
    });
    window.addEventListener('keydown', (e) => {
      if (this.open && this.capturing) {
        e.preventDefault();
        const id = this.capturing;
        this.capturing = null;
        if (e.code !== 'Escape' && this.d.keys) {
          if (bindableCode(e.code)) this.d.keys.set(bindKey(this.d.keys.get(), id, e.code));
          else this.note.textContent = `${keyLabel(e.code)} can't be bound (Esc, Tab, number and F keys are fixed).`;
        }
        this.render();
        return;
      }
      if (!this.open || e.code !== 'Escape') return;
      e.preventDefault();
      this.close();
    });
  }

  show(): void {
    this.open = true;
    this.el.hidden = false;
    this.render();
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.capturing = null;
    this.el.hidden = true;
    this.onClose?.();
  }

  private render(): void {
    for (const t of this.tabs.children) (t as HTMLElement).classList.toggle('on', (t as HTMLElement).dataset.s === this.section);
    this.body.textContent = '';
    if (this.section === 'graphics') this.body.appendChild(this.presetRow());
    if (this.section === 'keys') this.keyRows();
    for (const r of visibleRows(this.section, this.d.ctx)) this.body.appendChild(this.row(r));
    this.renderFoot();
  }

  /** Keys tab: one row per action, click its key then press the new one (a key in use swaps). */
  private keyRows(): void {
    const k = this.d.keys;
    if (!k) return;
    const b = k.get();
    for (const a of BINDABLE) {
      const { row, ctl } = this.shell(a.label);
      const btn = document.createElement('button');
      btn.className = 'st-key';
      const waiting = this.capturing === a.id;
      btn.textContent = waiting ? 'Press a key…' : keyLabel(physicalOf(b, a.id));
      btn.classList.toggle('on', waiting || physicalOf(b, a.id) !== a.code);
      btn.addEventListener('click', () => {
        this.capturing = waiting ? null : a.id;
        this.note.textContent = this.capturing ? 'Press the new key (Esc cancels). A key already in use swaps over.' : '';
        this.render();
      });
      ctl.appendChild(btn);
      this.body.appendChild(row);
    }
    if (Object.keys(b).length) {
      const { row, ctl } = this.shell('All keys');
      const reset = document.createElement('button');
      reset.className = 'st-key';
      reset.textContent = 'Reset to defaults';
      reset.addEventListener('click', () => {
        k.set({});
        this.render();
      });
      ctl.appendChild(reset);
      this.body.appendChild(row);
    }
  }

  private renderFoot(): void {
    this.foot.textContent = '';
    if (this.pending.size) {
      const b = document.createElement('button');
      b.className = 'st-reload';
      b.textContent = 'Reload to apply';
      b.addEventListener('click', () => this.d.reload());
      this.foot.appendChild(b);
    }
    const back = document.createElement('button');
    back.className = 'st-back';
    back.textContent = 'Back';
    back.addEventListener('click', () => this.close());
    this.foot.appendChild(back);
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

  private presetRow(): HTMLElement {
    const { row, ctl } = this.shell('Preset', 'Detail level', true);
    const seg = document.createElement('div');
    seg.className = 'st-seg';
    for (const p of this.d.presets) {
      const b = document.createElement('button');
      b.textContent = p.label;
      b.classList.toggle('on', p.id === this.d.preset);
      b.addEventListener('click', () => {
        if (p.id === this.d.preset) return;
        const msg = this.d.choosePreset(p.id);
        this.note.textContent = msg || '';
      });
      seg.appendChild(b);
    }
    ctl.appendChild(seg);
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
      this.renderFoot();
    }
  }

  private row(r: Row): HTMLElement {
    const reload = needsReload(r, this.d.ctx);
    const auto = r.key === 'renderScale' && this.d.autoScale;
    const { row, ctl } = this.shell(r.label, auto ? 'Automatic on this preset' : r.hint, reload);
    const v = this.d.get()[r.key];
    if (r.kind === 'range') {
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(r.min);
      input.max = String(r.max);
      input.step = String(r.step);
      input.value = String(v);
      input.disabled = auto;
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
      b.className = 'st-toggle';
      const paint = (on: boolean) => {
        b.classList.toggle('on', on);
        b.textContent = on ? 'On' : 'Off';
        b.setAttribute('aria-pressed', String(on));
      };
      paint(!!v);
      b.addEventListener('click', () => {
        const on = !this.d.get()[r.key];
        paint(on);
        this.change(r, on);
      });
      ctl.appendChild(b);
    } else {
      const seg = document.createElement('div');
      seg.className = 'st-seg';
      for (const [val, label] of r.options!) {
        const b = document.createElement('button');
        b.textContent = label;
        b.classList.toggle('on', val === v);
        b.addEventListener('click', () => {
          for (const c of seg.children) c.classList.remove('on');
          b.classList.add('on');
          this.change(r, val);
        });
        seg.appendChild(b);
      }
      ctl.appendChild(seg);
    }
    return row;
  }
}
