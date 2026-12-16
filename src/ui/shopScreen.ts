/**
 * The shop screen (T at a clerk: store, gun store, dealership, boutique, pawn shop, bait & tackle, fish market),
 * on the shared screen frame and registered in the screen stack ('shop': the game waits, the mouse is free,
 * nothing reaches the game). Buy / Sell tabs (Sell only where the clerk buys), one row per thing with its icon,
 * price, weight and state; the selected row is lit; a bar at the bottom says what the row does and asks to
 * confirm big buys. Mouse: click a row to select it, click it again (or Buy) to buy. Touch: the same with taps,
 * lists scroll by swipe. Keys: arrows choose, Enter buys, 1-9 buy that row of the tab, Left / Right switch tabs,
 * I opens the inventory over it, Esc closes (or cancels a confirm).
 *
 * Rules (rows, states, confirm, digits, wanted = closed) are pure in shopModel.ts. Buying goes through
 * `sim.shopBuy(id)` and closing through `sim.closeShop()`: nothing here changes the game itself.
 */
import type { Simulation } from '../game/simulation';
import { freeSlot } from '../player/player';
import { carriedWeight, countOf, hasItem, PACK_LIMIT } from '../systems/inventory';
import { button, escapeHtml, keycap } from './components';
import { icon } from './icons';
import { Screen } from './screen';
import type { HostedScreen } from './screenHost';
import {
  cancelConfirm, confirmBuy, confirmText, digitRow, fixUi, initialUi, moveSel, pressRow, setTab, shopModel, TAB_LABEL, weightText,
  type PressResult, type ShopModel, type ShopRow, type ShopTab, type ShopUi,
} from './shopModel';
import './shops.css';

/** What the bar says a row does when bought. */
const DEST_TEXT: Record<string, string> = {
  key: 'Goes on a free key',
  pack: 'Into your backpack',
  locker: 'Into your locker (any gun store)',
  car: 'Parked out front, keys included',
  worn: 'You put it on here',
  cash: 'Sells every one you carry',
};

export class ShopScreen implements HostedScreen {
  readonly frame: Screen;
  private readonly cashEl: HTMLElement;
  private readonly loadEl: HTMLElement;
  private readonly closedEl: HTMLElement;
  private readonly list: HTMLElement;
  private readonly bar: HTMLElement;
  private model: ShopModel | null = null;
  private ui: ShopUi = { tab: 'buy', sel: 0, confirm: null };
  private sig = '';
  private tabsSig = '';
  /** The last thing the game said while it's open (bought, need $X...), and until when (performance.now ms). */
  private msg = '';
  private msgUntil = 0;
  /** Opens the inventory over the shop (main.ts, through the stack). */
  onInventory: (() => void) | null = null;

  constructor(parent: HTMLElement, private readonly sim: Simulation) {
    this.frame = new Screen(parent, {
      id: 'shop',
      title: 'Shop',
      tabs: [],
      onTab: (id) => this.apply(setTab(this.ui, this.model!, id as ShopTab)),
      hints: () => {
        const two = (this.model?.tabs.length ?? 1) > 1;
        return [
          { keys: ['ArrowUp', 'ArrowDown'], label: 'Choose', touch: false },
          { keys: ['Enter'], label: this.ui.tab === 'sell' ? 'Sell' : 'Buy', touch: false },
          { keys: ['1-9'], label: 'That row', touch: false },
          ...(two ? [{ keys: ['ArrowLeft', 'ArrowRight'], label: 'Buy / Sell', touch: false }] : []),
          { label: this.ui.tab === 'sell' ? 'Tap a row, tap again to sell' : 'Tap a row, tap again to buy', desktop: false },
          { keys: ['bag'], label: 'Inventory', run: () => this.onInventory?.(), icon: 'bag' as const },
          { keys: ['Escape'], label: 'Close', run: () => this.frame.requestClose(), touch: false },
        ];
      },
    });
    this.frame.root.classList.add('shop-scr');
    this.cashEl = pill('money');
    this.cashEl.classList.add('shop-cash');
    this.loadEl = pill('weight');
    this.loadEl.classList.add('shop-load');
    this.frame.addAction(this.cashEl);
    this.frame.addAction(this.loadEl);
    this.closedEl = document.createElement('div');
    this.closedEl.className = 'shop-closed';
    this.list = document.createElement('div');
    this.list.className = 'shop-list';
    this.list.setAttribute('role', 'listbox');
    this.bar = document.createElement('div');
    this.bar.className = 'shop-bar';
    this.frame.body.append(this.closedEl, this.list, this.bar);
    this.list.addEventListener('click', (e) => {
      const r = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
      if (r) this.press(pressRow(this.ui, this.model!, Number(r.dataset.i), 'tap'));
    });
    // Nothing under the screen hears its clicks and taps (the game's touch layer, the canvas).
    for (const t of ['touchstart', 'mousedown'] as const) this.frame.root.addEventListener(t, (e) => e.stopPropagation());
    sim.bus.on('notify', ({ text }) => {
      if (!this.open) return;
      this.msg = text;
      this.msgUntil = performance.now() + 4000;
    });
  }

  get open(): boolean {
    return this.frame.open;
  }

  show(): void {
    this.sig = '';
    this.tabsSig = '';
    this.msg = '';
    this.model = this.build();
    this.ui = initialUi(this.model);
    this.frame.show();
    this.render(true);
  }

  hide(): void {
    this.frame.hide();
    // Esc / ✕ / a click on the backdrop: you've walked away from the counter.
    if (this.sim.shopOpen) this.sim.closeShop();
  }

  /** Esc cancels a confirm first (instead of closing the screen). */
  grabsKeys(): boolean {
    return this.ui.confirm !== null;
  }

  key(code: string): boolean | void {
    const m = this.model;
    if (!m) return;
    if (this.ui.confirm) {
      if (code === 'Escape' || code === 'Backspace') return this.apply(cancelConfirm(this.ui));
      if (code === 'Enter' || code === 'Space' || code === 'KeyE') return this.press(confirmBuy(this.ui, m));
    }
    if (code === 'ArrowDown' || code === 'KeyS') return this.apply(moveSel(this.ui, m, 1), true);
    if (code === 'ArrowUp' || code === 'KeyW') return this.apply(moveSel(this.ui, m, -1), true);
    if (code === 'ArrowRight' || code === 'KeyD') return this.apply(setTab(this.ui, m, 1));
    if (code === 'ArrowLeft' || code === 'KeyA') return this.apply(setTab(this.ui, m, -1));
    if (code === 'Enter' || code === 'Space' || code === 'KeyE') return this.press(pressRow(this.ui, m, this.ui.sel, 'key'));
    const d = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    if (d) {
      const i = digitRow(m.rows[this.ui.tab], Number(d[1]) - 1);
      if (i >= 0) this.press(pressRow(this.ui, m, i, 'key'));
      return;
    }
    // (the inventory key is the stack's: it opens the inventory over the shop)
  }

  /** Every frame while open: redraw when anything shown changed (cash, the backpack, a message). */
  update(): void {
    if (!this.open) return;
    if (!this.sim.shopOpen) return;
    this.model = this.build();
    this.ui = fixUi(this.ui, this.model);
    if (this.msg && performance.now() > this.msgUntil) this.msg = '';
    this.render(false);
  }

  private build(): ShopModel {
    const sim = this.sim;
    const p = sim.player;
    const l = sim.nearLocation;
    return shopModel({
      kind: l?.kind ?? 'store',
      name: l?.name ?? 'Shop',
      entries: sim.shopEntries(),
      cash: sim.cash,
      stars: sim.wanted.stars,
      carried: carriedWeight(p),
      limit: PACK_LIMIT,
      freeKey: freeSlot(p) >= 0,
      owns: (id) => hasItem(p, id) || countOf(p.lockerItems, id) > 0 || countOf(p.home.items, id) > 0,
      outfit: sim.outfit,
    });
  }

  private press(r: PressResult): void {
    if (r.buy) {
      this.ui = r.ui;
      this.sim.shopBuy(r.buy);
      this.model = this.build();
      this.ui = fixUi(this.ui, this.model);
      this.render(false);
      return;
    }
    this.apply(r.ui, true);
  }

  private apply(ui: ShopUi, scroll = false): void {
    if (ui === this.ui) return;
    this.ui = ui;
    this.render(false, scroll);
  }

  private render(first: boolean, scroll = first): void {
    const m = this.model;
    if (!m) return;
    const ui = this.ui;
    const tabsSig = `${m.tabs.join()}|${ui.tab}`;
    if (tabsSig !== this.tabsSig) {
      // (the hints name Buy or Sell, so they follow the tab too)
      this.tabsSig = tabsSig;
      this.frame.setTabs(m.tabs.length > 1 ? m.tabs.map((t) => ({ id: t, label: TAB_LABEL[t] })) : [], ui.tab);
      this.frame.renderHints();
    }
    const rows = m.rows[ui.tab];
    const sig = JSON.stringify([m, ui, this.msg]);
    if (sig === this.sig) return;
    this.sig = sig;
    this.frame.setTitle(m.title);
    this.cashEl.querySelector('span')!.textContent = m.cashText;
    this.loadEl.querySelector('span')!.textContent = m.loadText;
    this.loadEl.dataset.load = m.load;
    this.closedEl.hidden = !m.closed;
    this.closedEl.innerHTML = m.closed ? `${icon('warning', 18)}<span>${escapeHtml(m.closedText)}</span>` : '';
    const touch = this.frame.touch;
    this.list.innerHTML = rows.length
      ? rows.map((r, i) => rowHtml(r, i, i === ui.sel, touch)).join('')
      : `<div class="shop-empty">${ui.tab === 'sell' ? 'Nothing in your backpack they would buy.' : 'Nothing on sale.'}</div>`;
    this.renderBar(rows[ui.sel] ?? null);
    if (scroll) this.list.querySelector('.is-selected')?.scrollIntoView({ block: 'nearest' });
  }

  private renderBar(r: ShopRow | null): void {
    const ui = this.ui;
    const bar = this.bar;
    bar.replaceChildren();
    const msg = this.msg ? `<div class="shop-msg">${escapeHtml(this.msg)}</div>` : '';
    const info = document.createElement('div');
    info.className = 'shop-info';
    const acts = document.createElement('div');
    acts.className = 'shop-acts';
    if (r && ui.confirm === r.id) {
      bar.classList.add('is-confirm');
      info.innerHTML = `${msg}<b>${escapeHtml(confirmText(r))}</b><span>${escapeHtml(DEST_TEXT[r.dest ?? ''] ?? '')}</span>`;
      acts.append(
        button('Cancel', 'ghost', () => this.apply(cancelConfirm(this.ui))),
        button(`Buy for ${r.priceText}`, 'primary', () => this.press(confirmBuy(this.ui, this.model!)), 'check'),
      );
    } else {
      bar.classList.remove('is-confirm');
      if (r) {
        const why = r.state === 'closed' ? 'Not while you are wanted' : r.note || (r.state === 'ok' ? DEST_TEXT[r.dest ?? ''] ?? '' : '');
        info.innerHTML = `${msg}<b>${escapeHtml(r.label)}</b><span class="${r.enabled ? '' : 'off'}">${escapeHtml(why || r.detail)}</span>`;
        if (r.state !== 'none') {
          const b = button(r.tab === 'sell' ? `Sell for ${r.priceText}` : `Buy for ${r.priceText}`, 'primary', () => this.press(pressRow(this.ui, this.model!, this.ui.sel, 'key')), r.tab === 'sell' ? 'money' : 'cart');
          if (!r.enabled) {
            b.disabled = true;
            b.classList.add('is-disabled');
          }
          acts.append(b);
        }
      } else info.innerHTML = msg;
    }
    bar.append(info, acts);
  }
}

function pill(ico: 'money' | 'weight'): HTMLElement {
  const el = document.createElement('div');
  el.className = 'shop-pill';
  el.innerHTML = `${icon(ico, 16)}<span></span>`;
  return el;
}

function rowHtml(r: ShopRow, i: number, sel: boolean, touch: boolean): string {
  const meta = [weightText(r), r.note].filter(Boolean).join(' · ');
  const cls = `ui-row shop-row s-${r.state}${sel ? ' is-selected' : ''}${r.enabled ? '' : ' is-off'}`;
  const n = !touch && i < 9 ? keycap(String(i + 1)) : '';
  return `<button type="button" class="${cls}" data-i="${i}" data-dest="${r.dest ?? ''}" role="option" aria-selected="${sel}">`
    + `<span class="shop-n">${n}</span><span class="shop-ic">${icon(r.icon, 20)}</span>`
    + `<span class="shop-main"><b>${escapeHtml(r.label)}</b><span class="sub">${escapeHtml(r.detail)}</span></span>`
    + `<span class="shop-side"><span class="shop-price">${escapeHtml(r.priceText)}</span>${meta ? `<span class="shop-meta">${escapeHtml(meta)}</span>` : ''}</span></button>`;
}
