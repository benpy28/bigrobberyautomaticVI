/**
 * The inventory screen (I or Tab; the phone's Bag app; the bag button on touch screens). The game waits
 * while it's open, like the full map. It shows the backpack with weights, keys 1-9, and the stash when
 * you're at one (a gun store's locker, a home you own).
 *
 * Click (tap) something to select it: Use, Drop, Store / Take, or press 1-9 to put it on that key. Drag
 * (mouse or finger) onto a key, back into the backpack (off a key) or into the stash.
 *
 * DOM only: every change goes through `sim.inventoryOp` (the same pure code a step's input action runs).
 */
import type { Simulation } from '../game/simulation';
import { SLOT_COUNT, WEAPONS } from '../player/player';
import { carriedWeight, countOf, gunItem, InvOp, itemSpec, ItemKind, itemWeight, PACK_LIMIT, stashRows } from './inventory';

type Sel = { where: 'pack' | 'key' | 'stash'; i: number } | null;

const GLYPH: Record<ItemKind, string> = {
  gun: '▰', food: '◕', fish: '⋟', valuable: '◆', junk: '◌', tool: '⟋', consumable: '✚', gear: '▣', throwable: '●',
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class InventoryScreen {
  readonly el: HTMLElement;
  open = false;
  private sel: Sel = null;
  private drag: { from: NonNullable<Sel>; x0: number; y0: number; moved: boolean; ghost: HTMLElement | null } | null = null;
  /** Hint line (touch screens get their own wording). */
  hint = 'Click: select · drag onto a key · 1-9: put it on that key · I / Tab / Esc: close';
  private sig = '';
  /** The last thing the game said (eating, a full backpack...), shown under the panel while it's open. */
  private msg = '';

  constructor(private readonly sim: Simulation, parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'inv';
    this.el.style.display = 'none';
    parent.appendChild(this.el);
    sim.bus.on('notify', ({ text }) => {
      if (this.open) this.msg = text;
    });
    this.el.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (b) this.button(b.dataset.act!);
    });
    window.addEventListener('keydown', (e) => {
      if (!this.open) return;
      const d = /^Digit([1-9])$/.exec(e.code);
      if (d) this.toKey(Number(d[1]) - 1);
      if (e.code === 'Delete' || e.code === 'Backspace') this.button('drop');
      if (e.code === 'Enter') this.button('use');
    });
  }

  toggle(): void {
    this.open = !this.open;
    this.el.style.display = this.open ? 'flex' : 'none';
    this.sel = null;
    this.sig = '';
    this.msg = '';
    if (this.open) this.render();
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
        <span class="inv-g">${GLYPH[s.kind]}</span>${key >= 0 ? `<span class="inv-on">${key + 1}</span>` : ''}
        <b>${esc(s.label)}</b><i>${n > 1 ? `x${n} · ` : ''}${(s.weight * n).toFixed(s.weight * n < 1 ? 2 : 1)} kg</i></div>`;
    };
    const keys = Array.from({ length: SLOT_COUNT }, (_x, k) => {
      const g = p.slots[k];
      const id = g > 0 ? gunItem(g) : p.keyItems[k];
      const s = id ? itemSpec(id) : null;
      const sel = this.sel?.where === 'key' && this.sel.i === k ? ' sel' : '';
      const drawn = g > 0 && g === p.weapon ? ' drawn' : '';
      const n = id && g <= 0 ? countOf(p.pack, id) : 0;
      return `<div class="inv-key${sel}${drawn}${s ? ` k-${s.kind}` : ''}" data-w="key" data-i="${k}"><em>${k + 1}</em>${s ? `<span class="inv-g">${GLYPH[s.kind]}</span><b>${esc(s.label)}</b>${n > 1 ? `<i>x${n}</i>` : ''}` : ''}</div>`;
    }).join('');
    const packCells = p.pack.map((st, i) => cell('pack', i, st.id, st.n)).join('') || '<div class="inv-empty">Empty. Shop buys and catches go in here.</div>';
    const stash = here
      ? `<div class="inv-col inv-stash" data-w="stashArea"><div class="inv-h"><b>${here.kind === 'home' ? 'Home stash' : 'Locker'}</b><span>${here.kind === 'home' ? 'the same in every home you own' : 'the same in every gun store'}</span></div>
          <div class="inv-grid">${rows.map((r, i) => cell('stash', i, r.id, r.n)).join('') || '<div class="inv-empty">Empty. Drag things here to keep them.</div>'}</div></div>`
      : '';
    // The selected thing and what you can do with it.
    let detail = '<div class="inv-detail dim">Select something to use it, put it on a key, or drop it.</div>';
    const s = this.selected();
    if (s) {
      const spec = itemSpec(s.id)!;
      const acts: string[] = [];
      if (this.sel!.where !== 'stash') {
        if (spec.use === 'draw') acts.push(`<button data-act="use">${p.weapon === WEAPONS.findIndex((w) => `gun:${w.id}` === s.id) ? 'Holster' : 'Draw'}</button>`);
        else if (spec.use !== 'none') acts.push(`<button data-act="use">${{ eat: 'Eat', drink: 'Drink', heal: 'Use', wear: 'Put on', apply: 'Use', throw: 'Ready' }[spec.use]}</button>`);
        if (this.sel!.where === 'key' && spec.kind !== 'gun') acts.push('<button data-act="unbind">Off the key</button>');
        if (here) acts.push('<button data-act="store">Store</button>');
        acts.push('<button data-act="drop" class="warn">Drop</button>');
      } else acts.push('<button data-act="take">Take</button>');
      detail = `<div class="inv-detail"><div><b>${esc(spec.label)}</b><span>${esc(spec.detail)}</span><i>${itemWeight(s.id)} kg each</i></div><div class="inv-acts">${acts.join('')}</div></div>`;
    }
    const line = sim.invNote && sim.invNote.until > sim.time ? sim.invNote.text : this.msg;
    const note = line ? `<div class="inv-note">${esc(line)}</div>` : '';
    this.el.innerHTML = `<div class="inv-panel">
      <div class="inv-top"><div class="inv-title">Inventory</div><div class="inv-kg ${kg > PACK_LIMIT ? 'over' : ''}">${kg.toFixed(1)} / ${PACK_LIMIT} kg</div>
        <div class="inv-bar ${kg > PACK_LIMIT ? 'over' : kg > PACK_LIMIT * 0.8 ? 'heavy' : ''}"><div style="width:${Math.min(100, (kg / PACK_LIMIT) * 100).toFixed(0)}%"></div></div><div class="inv-x" data-act="close">✕</div></div>
      <div class="inv-keys">${keys}</div>
      <div class="inv-body"><div class="inv-col" data-w="packArea"><div class="inv-h"><b>Backpack</b><span>the guns on your keys count too</span></div><div class="inv-grid">${packCells}</div></div>${stash}</div>
      ${detail}${note}<div class="inv-hint">${this.hint}</div></div>`;
    this.sig = JSON.stringify([p.pack, p.slots, p.keyItems, p.weapon, here && stashRows(here.stash), this.sel, sim.invNote?.text, this.msg]);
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
    if (act === 'close') {
      this.onClose?.();
      return;
    }
    const s = this.sel;
    if (!s) return;
    const at = s.where === 'pack' ? { pack: s.i } : s.where === 'key' ? { key: s.i } : { row: s.i };
    if (act === 'use' || act === 'unbind' || act === 'store' || act === 'drop' || act === 'take') this.op({ op: act, ...at });
  }

  /** Put the selected thing on key `k`. */
  private toKey(k: number): void {
    const s = this.sel;
    if (!s) return;
    if (s.where === 'pack') this.op({ op: 'bind', pack: s.i, key: k });
    else if (s.where === 'key') this.op({ op: 'bind', fromKey: s.i, key: k });
    else this.op({ op: 'bind', row: s.i, key: k });
    this.sel = { where: 'key', i: k };
    this.render();
  }

  /** main.ts closes the screen (and takes the mouse back). */
  onClose: (() => void) | null = null;

  private target(x: number, y: number): { w: string; i: number } | null {
    const t = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest('[data-w]') as HTMLElement | null;
    if (!t || !this.el.contains(t)) return null;
    return { w: t.dataset.w!, i: Number(t.dataset.i ?? -1) };
  }

  private down(e: PointerEvent): void {
    const t = (e.target as HTMLElement).closest('.inv-cell, .inv-key') as HTMLElement | null;
    if (!t) return;
    const w = t.dataset.w as 'pack' | 'key' | 'stash';
    const i = Number(t.dataset.i);
    if (w === 'key' && this.sim.player.slots[i] < 0 && !this.sim.player.keyItems[i]) {
      // An empty key: with something selected, put it there.
      if (this.sel) this.toKey(i);
      return;
    }
    this.drag = { from: { where: w, i }, x0: e.clientX, y0: e.clientY, moved: false, ghost: null };
  }

  private move(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 8) {
      d.moved = true;
      const src = this.el.querySelector(`[data-w="${d.from.where}"][data-i="${d.from.i}"]`) as HTMLElement | null;
      if (src) {
        d.ghost = src.cloneNode(true) as HTMLElement;
        d.ghost.classList.add('inv-ghost');
        document.body.appendChild(d.ghost);
      }
    }
    if (d.ghost) d.ghost.style.transform = `translate(${e.clientX - 40}px, ${e.clientY - 20}px)`;
  }

  private up(e: PointerEvent): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    d.ghost?.remove();
    if (!d.moved) {
      // A click: select (again on the same one: nothing selected).
      this.sel = this.sel && this.sel.where === d.from.where && this.sel.i === d.from.i ? null : d.from;
      this.render();
      return;
    }
    const t = this.target(e.clientX, e.clientY);
    if (!t) return;
    const f = d.from;
    const into = t.w === 'pack' ? 'packArea' : t.w === 'stash' ? 'stashArea' : t.w;
    if (into === 'key') {
      this.sel = f;
      this.toKey(t.i);
    } else if (into === 'packArea') {
      if (f.where === 'key') this.op({ op: 'unbind', key: f.i });
      else if (f.where === 'stash') this.op({ op: 'take', row: f.i });
    } else if (into === 'stashArea') {
      if (f.where === 'key') this.op({ op: 'store', key: f.i });
      else if (f.where === 'pack') this.op({ op: 'store', pack: f.i });
    }
  }
}
