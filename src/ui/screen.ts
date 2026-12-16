/**
 * The shared screen (modal) frame: a header with the title, optional tabs and a ✕; a body that scrolls
 * inside the panel; a footer of key hints that are buttons on touch (components.ts `hintBar`).
 * Two layouts:
 *  - 'panel': a centred card over a dimmed game (settings, shops, inventory in later steps);
 *  - 'full': the body fills the screen (a canvas: the city map) with the header and footer as bars on top.
 * Opening / closing goes through the ScreenHost (screenStack.ts rules), never straight to show / hide.
 * Styles: src/ui/screen.css on the tokens.
 */
import { hintBar, iconButton, tabs, type Hint, type Tab } from './components';

export interface ScreenOptions {
  id: string;
  title: string;
  layout?: 'panel' | 'full';
  tabs?: readonly Tab[];
  tab?: string;
  onTab?: (id: string) => void;
  /** The footer's hints (a function: re-read on every open, so rebound keys show). */
  hints?: () => readonly Hint[];
}

export class Screen {
  readonly root: HTMLElement;
  readonly panel: HTMLElement;
  readonly body: HTMLElement;
  private readonly head: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly tabsSlot: HTMLElement;
  private readonly actions: HTMLElement;
  private readonly foot: HTMLElement;
  private tab: string;
  /** Wired by the host: the ✕ (and a backdrop click on a panel) asks to close. */
  requestClose: () => void = () => {};
  touch = false;

  constructor(parent: HTMLElement, readonly opts: ScreenOptions) {
    this.tab = opts.tab ?? opts.tabs?.[0]?.id ?? '';
    this.root = document.createElement('div');
    this.root.className = `scr scr-l-${opts.layout ?? 'panel'}`;
    this.root.dataset.screen = opts.id;
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.innerHTML = `<div class="scr-panel"><header class="scr-head"><h2 class="scr-title"></h2><div class="scr-tabs"></div><div class="scr-actions"></div></header><div class="scr-body"></div><footer class="scr-foot"></footer></div>`;
    this.panel = this.root.querySelector('.scr-panel')!;
    this.head = this.root.querySelector('.scr-head')!;
    this.titleEl = this.root.querySelector('.scr-title')!;
    this.tabsSlot = this.root.querySelector('.scr-tabs')!;
    this.actions = this.root.querySelector('.scr-actions')!;
    this.body = this.root.querySelector('.scr-body')!;
    this.foot = this.root.querySelector('.scr-foot')!;
    this.root.setAttribute('aria-label', opts.title);
    this.titleEl.textContent = opts.title;
    const x = iconButton('close', 'Close', () => this.requestClose());
    x.classList.add('scr-x');
    this.head.appendChild(x);
    // A click on the dim backdrop round a panel closes it (not on a full screen: that's its content).
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root && (opts.layout ?? 'panel') === 'panel') this.requestClose();
    });
    parent.appendChild(this.root);
    this.renderTabs();
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  get activeTab(): string {
    return this.tab;
  }

  /** Header buttons left of the ✕ (e.g. the map's Legend). */
  addAction(el: HTMLElement): void {
    this.actions.appendChild(el);
  }

  setTitle(t: string): void {
    this.titleEl.textContent = t;
  }

  setTab(id: string): void {
    if (id === this.tab) return;
    this.tab = id;
    this.renderTabs();
    this.opts.onTab?.(id);
  }

  /** A new set of tabs (a shop's Buy / Sell differ per shop); `active` is shown as current (no onTab call). */
  setTabs(list: readonly Tab[], active: string): void {
    this.opts.tabs = list;
    this.tab = active;
    this.renderTabs();
  }

  /** Q / E (or [ ]) step through the tabs. */
  stepTab(d: number): void {
    const list = this.opts.tabs ?? [];
    if (list.length < 2) return;
    const i = list.findIndex((t) => t.id === this.tab);
    this.setTab(list[(i + d + list.length) % list.length].id);
  }

  private renderTabs(): void {
    this.tabsSlot.replaceChildren();
    if (this.opts.tabs?.length) this.tabsSlot.appendChild(tabs(this.opts.tabs, this.tab, (id) => this.setTab(id)));
  }

  renderHints(): void {
    const hints = this.opts.hints?.() ?? [];
    this.foot.replaceChildren(hintBar(hints, this.touch));
    this.foot.hidden = hints.length === 0;
  }

  show(): void {
    this.root.hidden = false;
    this.renderHints();
  }

  hide(): void {
    this.root.hidden = true;
  }

  /** Header and footer heights in CSS px (a full screen's content keeps clear of them). */
  insets(): { top: number; bottom: number } {
    return { top: this.head.getBoundingClientRect().bottom, bottom: this.foot.hidden ? 0 : window.innerHeight - this.foot.getBoundingClientRect().top };
  }
}
