/**
 * The inventory screen (I or Tab; the phone's Bag app; the bag button on touch screens; T at the gun locker),
 * on the shared screen frame (src/ui/screen.ts) and registered in the screen stack ('inventory': the game
 * waits, the mouse is free, nothing reaches the game). It shows the backpack with weights, keys 1-9, and the
 * stash when you're at one (a gun store's locker, a home you own): the locker menu is this screen.
 *
 * Click (tap) something to select it: Use, Drop, Store / Take, or press 1-9 to put it on that key. Drag
 * (mouse or finger) onto a key, back into the backpack (off a key) or into the stash. On a touch screen,
 * tap-tap does the same with no keyboard: tap a thing, then tap a key, the backpack or the stash
 * (`inventoryTap.ts`). Pointer events only, so the mouse and a finger share one path; while it's open
 * nothing reaches the game underneath (it is paused, and the screen covers the controls layer).
 *
 * DOM only: every change goes through `sim.inventoryOp` (the same pure code a step's input action runs).
 */
import type { Simulation } from '../game/simulation';
import { SLOT_COUNT, WEAPONS } from '../player/player';
import { carriedWeight, countOf, gunItem, InvOp, itemSpec, ItemKind, itemWeight, PACK_LIMIT, stashRows } from './inventory';
import { dropOp, isCell, tapResult, type InvSel, type InvTarget } from './inventoryTap';
import { escapeHtml as esc } from '../ui/components';
import { icon } from '../ui/icons';
import { Screen } from '../ui/screen';
import type { HostedScreen } from '../ui/screenHost';
import { KIND_ICON } from '../ui/shopModel';
import '../ui/shops.css';

type Sel = InvSel;

const glyph = (k: ItemKind, size = 18) => `<span class="inv-g">${icon(KIND_ICON[k], size)}</span>`;

export class InventoryScreen implements HostedScreen {
  readonly frame: Screen;
  /** The screen's body: every cell, key and button lives in it. */
  readonly el: HTMLElement;
  private readonly loadEl: HTMLElement;
  private sel: Sel = null;
  /** A press under way: on a cell / key (may become a drag), a column's background, or a button. */
  private drag: { from: InvTarget | null; act: string | null; x0: number; y0: number; moved: boolean; ghost: HTMLElement | null; id: number; place: boolean } | null = null;
  /** The touch hint line (what a tap does now). */
  private tapHint = '';
  /** A touch screen (the touch controls are on): hints that name taps, lit columns (taps place on any pointer). */
  private get touch(): boolean {
    return document.body.classList.contains('touch');
  }
  private sig = '';
  /** The last thing the game said (eating, a full backpack...), shown under the panel while it's open. */
  private msg = '';

  constructor(private readonly sim: Simulation, parent: HTMLElement) {
    this.frame = new Screen(parent, {
      id: 'inventory',
      title: 'Inventory',
      hints: () => [
        { keys: ['Click'], label: 'Select', touch: false },
        { keys: ['Drag'], label: 'Onto a key', touch: false },
        { keys: ['1-9'], label: 'Put it on that key', touch: false },
        { keys: ['Enter'], label: 'Use', touch: false },
        { keys: ['Delete'], label: 'Drop', touch: false },
        { keys: ['bag', 'Escape'], label: 'Close', run: () => this.frame.requestClose(), touch: false },
        { label: this.tapHint, desktop: false },
      ],
    });
    this.frame.root.classList.add('inv');
    this.el = this.frame.body;
    this.loadEl = document.createElement('div');
    this.loadEl.className = 'inv-load';
    this.frame.addAction(this.loadEl);
    sim.bus.on('notify', ({ text }) => {
      if (this.open) this.msg = text;
    });
    this.el.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => this.cancel(e));
    // Nothing under the screen hears its taps (the game's touch layer, the canvas's mouse).
    for (const t of ['touchstart', 'mousedown'] as const) this.frame.root.addEventListener(t, (e) => e.stopPropagation());
    this.frame.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  get open(): boolean {
    return this.frame.open;
  }

  show(): void {
    this.sel = null;
    this.sig = '';
    this.msg = '';
    this.frame.show();
    this.render();
  }

  hide(): void {
    this.frame.hide();
    this.drag?.ghost?.remove();
    this.drag = null;
  }

  /** A key while it's the top screen (the stack sends it here): 1-9 put the selection on that key, Enter uses, Delete drops. */
  key(code: string): boolean | void {
    const d = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    if (d) return this.toKey(Number(d[1]) - 1);
    if (code === 'Delete' || code === 'Backspace') return this.button('drop');
    if (code === 'Enter') return this.button('use');
    return false;
  }

  /** Redraw when something changed (cheap check: the inventory's own state as a string). */
  update(): void {
    if (!this.open) return;
    const p = this.sim.player;
    const here = this.sim.stashHere();
    const sig = JSON.stringify([p.pack, p.slots, p.keyItems, p.weapon, here && stashRows(here.stash), this.sel, this.sim.invNote?.text, this.msg]);
    if (sig !== this.sig) this.render();
  }

  private op(o: InvOp): void {
    this.sim.inventoryOp(o);
    this.render();
  }

  private render(): void {
    const sim = this.sim;
    const p = sim.player;
    const here = sim.stashHere();
    const rows = here ? stashRows(here.stash) : [];
    // A selection that no longer points at anything is dropped.
    if (this.sel?.where === 'pack' && !p.pack[this.sel.i]) this.sel = null;
    if (this.sel?.where === 'stash' && !rows[this.sel.i]) this.sel = null;
    if (this.sel?.where === 'key' && p.slots[this.sel.i] < 0 && !p.keyItems[this.sel.i]) this.sel = null;
    const kg = carriedWeight(p);
    const cell = (where: 'pack' | 'stash', i: number, id: string, n: number) => {
      const s = itemSpec(id);
      if (!s) return '';
      const sel = this.sel?.where === where && this.sel.i === i ? ' sel' : '';
      const key = where === 'pack' ? p.keyItems.indexOf(id) : -1;
      return `<div class="inv-cell k-${s.kind}${sel}" data-w="${where}" data-i="${i}">
        ${glyph(s.kind)}${key >= 0 ? `<span class="inv-on">${key + 1}</span>` : ''}
        <b>${esc(s.label)}</b><i>${n > 1 ? `x${n} · ` : ''}${(s.weight * n).toFixed(s.weight * n < 1 ? 2 : 1)} kg</i></div>`;
    };
    // Touch: the hint says what a tap does now, and the columns a selection can move into light up.
    const stashName = here?.kind === 'home' ? 'Home stash' : 'Locker';
    const w = this.sel?.where;
    const selGun = this.sel?.where === 'key' && p.slots[this.sel.i] > 0;
    const into = (area: 'pack' | 'stash') => (this.touch && this.canMove(area) ? ' can-drop' : '');
    const hint = !this.touch ? ''
      : !w ? `Tap something to select it${here ? `, then tap a key, the backpack or the ${stashName.toLowerCase()}` : ', then tap a key'} · drag works too`
      : w === 'stash' ? 'Now tap a key to put it there, or the Backpack to take it'
      : w === 'pack' ? `Now tap a key to put it there${here ? `, or the ${stashName} to store it` : ''}`
      : selGun ? (here ? `Tap the ${stashName} to put this gun away, or drag it onto another key` : 'Drag it onto another key to swap, or Draw / Drop it')
      : `Now tap the Backpack to take it off the key${here ? `, or the ${stashName} to store it` : ''}`;
    const keys = Array.from({ length: SLOT_COUNT }, (_x, k) => {
      const g = p.slots[k];
      const id = g > 0 ? gunItem(g) : p.keyItems[k];
      const s = id ? itemSpec(id) : null;
      const sel = this.sel?.where === 'key' && this.sel.i === k ? ' sel' : '';
      const drawn = g > 0 && g === p.weapon ? ' drawn' : '';
      const n = id && g <= 0 ? countOf(p.pack, id) : 0;
      return `<div class="inv-key${sel}${drawn}${s ? ` k-${s.kind}` : ' empty'}" data-w="key" data-i="${k}"><em>${k + 1}</em>${s ? `${glyph(s.kind, 16)}<b>${esc(s.label)}</b>${n > 1 ? `<i>x${n}</i>` : ''}` : ''}</div>`;
    }).join('');
    const packCells = p.pack.map((st, i) => cell('pack', i, st.id, st.n)).join('') || '<div class="inv-empty">Empty. Shop buys and catches go in here.</div>';
    const stash = here
      ? `<div class="inv-col inv-stash${into('stash')}" data-w="stashArea"><div class="inv-h">${icon('locker', 16)}<b>${here.kind === 'home' ? 'Home stash' : 'Locker'}</b><span>${here.kind === 'home' ? 'the same in every home you own' : 'the same in every gun store'}</span>${into('stash') ? '<em>Tap here</em>' : ''}</div>
          <div class="inv-grid">${rows.map((r, i) => cell('stash', i, r.id, r.n)).join('') || '<div class="inv-empty">Empty. Drag things here to keep them.</div>'}</div></div>`
      : '';
    // The selected thing and what you can do with it.
    let detail = '<div class="inv-detail dim">Select something to use it, put it on a key, or drop it.</div>';
    const s = this.selected();
    if (s) {
      const spec = itemSpec(s.id)!;
      const acts: string[] = [];
      if (this.sel!.where !== 'stash') {
        if (spec.use === 'draw') acts.push(`<button type="button" class="ui-btn primary" data-act="use">${p.weapon === WEAPONS.findIndex((w) => `gun:${w.id}` === s.id) ? 'Holster' : 'Draw'}</button>`);
        else if (spec.use !== 'none') acts.push(`<button type="button" class="ui-btn primary" data-act="use">${{ eat: 'Eat', drink: 'Drink', heal: 'Use', wear: 'Put on', apply: 'Use', throw: 'Ready' }[spec.use]}</button>`);
        if (this.sel!.where === 'key' && spec.kind !== 'gun') acts.push('<button type="button" class="ui-btn secondary" data-act="unbind">Off the key</button>');
        if (here) acts.push('<button type="button" class="ui-btn secondary" data-act="store">Store</button>');
        acts.push('<button type="button" class="ui-btn danger" data-act="drop">Drop</button>');
      } else acts.push('<button type="button" class="ui-btn primary" data-act="take">Take</button>');
      detail = `<div class="inv-detail"><div><b>${esc(spec.label)}</b><span>${esc(spec.detail)}</span><i>${itemWeight(s.id)} kg each</i></div><div class="inv-acts">${acts.join('')}</div></div>`;
    }
    const line = sim.invNote && sim.invNote.until > sim.time ? sim.invNote.text : this.msg;
    const note = line ? `<div class="inv-note">${esc(line)}</div>` : '';
    const load = kg > PACK_LIMIT ? 'over' : kg > PACK_LIMIT * 0.8 ? 'heavy' : 'ok';
    this.loadEl.dataset.load = load;
    this.loadEl.innerHTML = `${icon('weight', 16)}<span>${kg.toFixed(1)} / ${PACK_LIMIT} kg</span><i class="inv-bar"><b style="width:${Math.min(100, (kg / PACK_LIMIT) * 100).toFixed(0)}%"></b></i>`;
    this.el.innerHTML = `<div class="inv-keys">${keys}</div>
      <div class="inv-body"><div class="inv-col${into('pack')}" data-w="packArea"><div class="inv-h">${icon('bag', 16)}<b>Backpack</b><span>the guns on your keys count too</span>${into('pack') ? '<em>Tap here</em>' : ''}</div><div class="inv-grid">${packCells}</div></div>${stash}</div>
      ${detail}${note}`;
    if (hint !== this.tapHint) {
      this.tapHint = hint;
      if (this.touch) this.frame.renderHints();
    }
    this.frame.setTitle(here ? (here.kind === 'home' ? 'Inventory · home stash' : 'Inventory · locker') : 'Inventory');
    this.sig = JSON.stringify([p.pack, p.slots, p.keyItems, p.weapon, here && stashRows(here.stash), this.sel, sim.invNote?.text, this.msg]);
  }

  /** Can the selection go into that column with a tap (touch: the column lights up)? */
  private canMove(area: 'pack' | 'stash'): boolean {
    const s = this.sel;
    if (!s || s.where === area) return false;
    if (area === 'stash') return !!this.sim.stashHere();
    // Off a key into the backpack: items only (a gun on a key is never in the backpack).
    return s.where === 'stash' || this.sim.player.slots[s.i] <= 0;
  }

  /** The selected entry's item id and count. */
  private selected(): { id: string; n: number } | null {
    const p = this.sim.player;
    const s = this.sel;
    if (!s) return null;
    if (s.where === 'pack') return p.pack[s.i] ?? null;
    if (s.where === 'key') {
      const g = p.slots[s.i];
      if (g > 0) return { id: gunItem(g), n: 1 };
      const id = p.keyItems[s.i];
      return id ? { id, n: countOf(p.pack, id) } : null;
    }
    const here = this.sim.stashHere();
    return here ? stashRows(here.stash)[s.i] ?? null : null;
  }

  private button(act: string): void {
    const s = this.sel;
    if (!s) return;
    const at = s.where === 'pack' ? { pack: s.i } : s.where === 'key' ? { key: s.i } : { row: s.i };
    if (act === 'use' || act === 'unbind' || act === 'store' || act === 'drop' || act === 'take') this.op({ op: act, ...at });
  }

  /** Put the selected thing on key `k`. */
  private toKey(k: number): void {
    const s = this.sel;
    if (!s) return;
    const r = tapResult(s, { w: 'key', i: k, empty: true }, false);
    if (r.op) this.sim.inventoryOp(r.op);
    this.sel = r.sel;
    this.render();
  }

  /** What's under a point: a cell / key, or a column's background (null: anything else). */
  private target(x: number, y: number): InvTarget | null {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    return el && this.el.contains(el) ? this.targetOf(el) : null;
  }

  private targetOf(el: HTMLElement): InvTarget | null {
    const t = el.closest('[data-w]') as HTMLElement | null;
    if (!t || !this.el.contains(t)) return null;
    const w = t.dataset.w!;
    if (w === 'packArea' || w === 'stashArea') return { w };
    if (w !== 'pack' && w !== 'key' && w !== 'stash') return null;
    const i = Number(t.dataset.i);
    const p = this.sim.player;
    return w === 'key' ? { w, i, empty: p.slots[i] < 0 && !p.keyItems[i] } : { w, i };
  }

  private down(e: PointerEvent): void {
    if (this.drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const el = e.target as HTMLElement;
    const act = (el.closest('[data-act]') as HTMLElement | null)?.dataset.act ?? null;
    const from = act ? null : this.targetOf(el);
    if (!act && !from) return;
    // A finger on a cell may still turn into a scroll of its list (touch-action: pan-y): the browser then
    // cancels the pointer and nothing happens. A tap with a mouse never places on a full key (desktop as before).
    this.drag = { from, act, x0: e.clientX, y0: e.clientY, moved: false, ghost: null, id: e.pointerId, place: e.pointerType !== 'mouse' };
  }

  private move(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const f = d.from;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 8) {
      d.moved = true;
      // Only a cell or a key with something on it can be dragged.
      if (f && isCell(f) && !(f.w === 'key' && f.empty)) {
        const src = this.el.querySelector(`[data-w="${f.w}"][data-i="${f.i}"]`) as HTMLElement | null;
        if (src) {
          d.ghost = src.cloneNode(true) as HTMLElement;
          d.ghost.classList.add('inv-ghost');
          document.body.appendChild(d.ghost);
        }
      }
    }
    if (d.ghost) d.ghost.style.transform = `translate(${e.clientX - 40}px, ${e.clientY - 20}px)`;
  }

  private cancel(e: PointerEvent): void {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    this.drag.ghost?.remove();
    this.drag = null;
  }

  private up(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.drag = null;
    d.ghost?.remove();
    if (!this.open) return;
    const at = this.target(e.clientX, e.clientY);
    if (d.act) {
      // A button: let go on it (a finger that slid off doesn't press it).
      const under = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest('[data-act]') as HTMLElement | null;
      if (under?.dataset.act === d.act) this.button(d.act);
      return;
    }
    const f = d.from;
    if (!f) return;
    if (!d.moved) {
      // A tap: select, or (tap-tap) move the selection to what was tapped.
      if ((f.w === 'packArea' || f.w === 'stashArea') && !this.canMove(f.w === 'packArea' ? 'pack' : 'stash')) return;
      const r = tapResult(this.sel, f, d.place);
      if (r.op) this.sim.inventoryOp(r.op);
      this.sel = r.sel;
      this.render();
      return;
    }
    if (!d.ghost || !at || !isCell(f)) return;
    const op = dropOp({ where: f.w, i: f.i }, at);
    if (op) this.sim.inventoryOp(op);
    if (at.w === 'key') this.sel = { where: 'key', i: at.i };
    this.render();
  }
}
