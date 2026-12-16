/**
 * The phone (P): a LIVE screen (screenStack.ts: the game keeps running; WASD still walks / drives, so using
 * it at the wheel is a real challenge). Six apps on a 2 x 3 home screen (apps.ts): Guide, Work, Money,
 * Record, News, Arcade; merged apps have tabs. The gear in the status bar opens Settings.
 *
 * Keys (the screen stack hands the phone only these: arrows, Enter, Backspace, X, L):
 *   home: arrows pick an app, Enter opens it;
 *   in an app: ↑↓ pick a row, Enter does the row's thing, ←→ change tabs (← on the first tab: home),
 *   Backspace: home (the Guide: back to its list first). X cancels a gig, L likes a Loopr post,
 *   Rail Dash takes the arrows.
 * Touch: tap an app, a tab or a row (tap a picked row again to confirm), swipe sideways for tabs (right on
 * the first tab: home), the back arrow and ✕ in the header.
 *
 * Purely UI: it reads the simulation and changes it only through PlayerActions and the waypoint.
 */
import type { Simulation } from '../../game/simulation';
import type { PlayerAction } from '../../core/input';
import { swipeDir } from '../../core/touch';
import { icon } from '../../ui/icons';
import { hintBar, type Hint } from '../../ui/components';
import { clockText } from '../../ui/menuText';
import { appDef, homeMove, PHONE_APPS, tabStep, type AppId, type OldApp, OLD_APP_HOME } from './apps';
import { esc, type PhoneApp, type PhoneCtx, type PhoneNav } from './app';
import { GuideApp } from './guideApp';
import { WorkApp } from './workApp';
import { MoneyApp } from './moneyApp';
import { RecordApp } from './recordApp';
import { NewsApp } from './newsApp';
import { ArcadeApp } from './arcadeApp';

export class Phone {
  readonly el: HTMLElement;
  open = false;
  private app: AppId | 'home' = 'home';
  /** The picked tile on the home screen. */
  private homeSel = 0;
  private readonly nav: PhoneNav = { tab: '', sel: 0 };
  private readonly apps: Record<AppId, PhoneApp>;
  private readonly arcade = new ArcadeApp();
  private readonly body: HTMLElement;
  private readonly title: HTMLElement;
  private readonly tabsEl: HTMLElement;
  private readonly foot: HTMLElement;
  private readonly time: HTMLElement;
  private shown = { body: '', tabs: '', hints: '', view: '', title: '' };

  /** The status bar's gear opens the game's settings (main.ts: through the pause menu). */
  onSettings: (() => void) | null = null;
  /** Set by main.ts: closes / opens the phone on the screen stack. */
  onClose: (() => void) | null = null;
  onOpen: (() => void) | null = null;

  constructor(sim: Simulation, parent: HTMLElement, act: (a: PlayerAction) => void) {
    const ctx: PhoneCtx = { sim, act };
    this.apps = { guide: new GuideApp(ctx), work: new WorkApp(ctx), money: new MoneyApp(ctx), record: new RecordApp(ctx), news: new NewsApp(ctx), arcade: this.arcade };
    this.el = document.createElement('div');
    this.el.className = 'phone';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-label', 'Phone');
    this.el.innerHTML = `<header class="ph-bar"><button type="button" class="ui-btn icon ghost ph-back" data-k="Backspace" aria-label="Back" title="Back">${icon('back', 20)}</button>`
      + '<h2 class="ph-title"></h2><span class="ph-time"></span>'
      + `<button type="button" class="ui-btn icon ghost ph-gear" data-k="settings" aria-label="Settings" title="Settings">${icon('settings', 18)}</button>`
      + `<button type="button" class="ui-btn icon ghost ph-x" data-k="close" aria-label="Close" title="Close">${icon('close', 18)}</button></header>`
      + '<nav class="ph-tabs ui-tabs" role="tablist"></nav><div class="ph-body"></div><footer class="ph-foot"></footer>';
    parent.appendChild(this.el);
    this.body = this.el.querySelector('.ph-body')!;
    this.title = this.el.querySelector('.ph-title')!;
    this.tabsEl = this.el.querySelector('.ph-tabs')!;
    this.foot = this.el.querySelector('.ph-foot')!;
    this.time = this.el.querySelector('.ph-time')!;
    // Keys come from the screen stack (src/ui/screenHost.ts: the phone is a live screen that takes its own
    // keys); Esc / P / ✕ close it through the stack (`onClose`).
    this.touchInput();
  }

  /** Where the phone is (tests / the screenshot script): the app and its tab. */
  get where(): { app: AppId | 'home'; tab: string } {
    return { app: this.app, tab: this.app === 'home' ? '' : this.nav.tab };
  }

  /**
   * Touch (and a free mouse): tap an app, a tab or a row (tap a picked row again to confirm), swipe
   * sideways for tabs, Rail Dash by swipes. Vertical drags scroll the list natively.
   */
  private touchInput(): void {
    let start: { x: number; y: number } | null = null;
    this.el.addEventListener('pointerdown', (e) => {
      start = { x: e.clientX, y: e.clientY };
    });
    this.el.addEventListener('pointercancel', () => {
      start = null;
    });
    this.el.addEventListener('pointerup', (e) => {
      if (!start || !this.open) return;
      const swipe = swipeDir(e.clientX - start.x, e.clientY - start.y);
      start = null;
      const t = e.target as HTMLElement;
      const rail = this.app === 'arcade';
      const loopr = this.app === 'news' && this.nav.tab === 'loopr';
      if (swipe) {
        if (rail) this.key({ left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' }[swipe]);
        else if (loopr && (swipe === 'up' || swipe === 'down')) this.key(swipe === 'up' ? 'ArrowDown' : 'ArrowUp');
        else if (swipe === 'left' && this.app !== 'home') this.key('ArrowRight');
        else if (swipe === 'right' && this.app !== 'home') this.tabOrHome(-1);
        return;
      }
      const k = (t.closest('[data-k]') as HTMLElement | null)?.dataset.k;
      if (k === 'close') return this.close();
      if (k === 'settings') return this.settings();
      if (k) return this.key(k);
      const tab = (t.closest('[data-tab]') as HTMLElement | null)?.dataset.tab;
      if (tab) return this.setTab(tab);
      const app = (t.closest('[data-app]') as HTMLElement | null)?.dataset.app as AppId | undefined;
      if (app) return this.openApp(app);
      if (rail && this.arcade.game?.over) return this.key('Enter');
      const row = t.closest('[data-i]') as HTMLElement | null;
      if (!row || row.classList.contains('is-disabled')) return;
      const i = Number(row.dataset.i);
      // The first tap picks the row, a second tap does it (lists that spend money or take a job).
      if (this.nav.sel === i) this.key('Enter');
      else this.nav.sel = i;
    });
  }

  private settings(): void {
    this.close();
    this.onSettings?.();
  }

  /** Open straight into an app (an old app's name works too: the arcade cabinet opens 'rail'). */
  openApp(id: AppId | OldApp, tab?: string): void {
    if (!this.open) {
      if (this.onOpen) this.onOpen();
      else this.toggle();
    }
    let app = id as AppId;
    if (!PHONE_APPS.some((a) => a.id === id)) {
      const home = OLD_APP_HOME[id as OldApp];
      if ('outside' in home) return;
      app = home.app;
      tab = home.tab;
    }
    this.app = app;
    this.homeSel = PHONE_APPS.findIndex((a) => a.id === app);
    this.nav.tab = tab ?? appDef(app).tabs[0].id;
    this.nav.sel = 0;
    this.apps[app].enter?.(this.nav);
  }

  private setTab(tab: string): void {
    if (this.app === 'home' || tab === this.nav.tab) return;
    this.nav.tab = tab;
    this.nav.sel = 0;
    this.apps[this.app].enter?.(this.nav);
  }

  /** ← / swipe right: the tab before, or home from the first. */
  private tabOrHome(d: -1 | 1): void {
    if (this.app === 'home') return;
    const t = tabStep(this.app, this.nav.tab, d);
    if (t === null) this.home();
    else this.setTab(t);
  }

  private home(): void {
    this.app = 'home';
  }

  /** Close through the screen stack (main.ts sets onClose), else straight away. */
  close(): void {
    if (this.onClose) this.onClose();
    else if (this.open) this.toggle();
  }

  toggle(): void {
    this.open = !this.open;
    this.el.classList.toggle('open', this.open);
    if (!this.open) this.app = 'home';
  }

  /** A key while the phone is up (from the screen stack, and taps / swipes). */
  key(k: string): void {
    if (!this.open) return;
    if (this.app === 'home') {
      if (k === 'Enter') this.openApp(PHONE_APPS[this.homeSel].id);
      else this.homeSel = homeMove(this.homeSel, k);
      return;
    }
    const app = this.apps[this.app];
    if (app.key?.(this.nav, k)) return;
    if (k === 'Backspace') this.home();
    else if (k === 'ArrowLeft') this.tabOrHome(-1);
    else if (k === 'ArrowRight') this.tabOrHome(1);
    else if (k === 'ArrowDown') this.nav.sel = Math.min(Math.max(0, app.rows(this.nav) - 1), this.nav.sel + 1);
    else if (k === 'ArrowUp') this.nav.sel = Math.max(0, this.nav.sel - 1);
  }

  update(dt: number, timeOfDay: number): void {
    if (!this.open) return;
    this.time.textContent = clockText(timeOfDay);
    const now = performance.now() / 1000;
    const id = this.app === 'home' ? null : this.app;
    const home = !id;
    const def = id ? appDef(id) : null;
    const app = id ? this.apps[id] : null;
    this.el.classList.toggle('at-home', home);

    // Header and tabs.
    const title = def ? def.name : 'Phone';
    if (title !== this.shown.title) this.title.textContent = this.shown.title = title;
    const tabs = def && def.tabs.length > 1
      ? def.tabs.map((t) => `<button type="button" class="ui-tab${t.id === this.nav.tab ? ' is-active' : ''}" role="tab" aria-selected="${t.id === this.nav.tab}" data-tab="${t.id}">${esc(t.label)}</button>`).join('')
      : '';
    if (tabs !== this.shown.tabs) {
      this.tabsEl.innerHTML = this.shown.tabs = tabs;
      this.tabsEl.hidden = !tabs;
    }

    // Body: the app's HTML, swapped in only when it changed; Rail Dash is a canvas.
    const view = home ? 'home' : `${this.app}:${this.nav.tab}`;
    const cv = app?.canvas?.(this.nav, dt) ?? null;
    if (cv) {
      // The game's canvas takes the body's size (its picture scales with it), so nothing is cropped.
      const w = Math.round(this.body.clientWidth);
      const h = Math.round(this.body.clientHeight);
      if (w > 0 && h > 0 && (cv.width !== w || cv.height !== h)) {
        cv.width = w;
        cv.height = h;
      }
      if (!this.body.contains(cv)) {
        this.body.replaceChildren(cv);
        this.shown.body = '';
      }
    } else {
      const html = home ? this.homeHtml() : app!.render(this.nav, now);
      if (html !== this.shown.body) {
        const old = this.body.scrollTop;
        this.body.innerHTML = this.shown.body = html;
        // Keep the scroll where it was (a tapped row must not move under the finger), the picked row in view.
        this.body.scrollTop = view === this.shown.view ? old : 0;
        const sel = this.body.querySelector<HTMLElement>('.is-selected');
        if (sel) {
          const top = sel.offsetTop - this.body.offsetTop;
          if (top < this.body.scrollTop + 8) this.body.scrollTop = Math.max(0, top - 40);
          else if (top + sel.offsetHeight > this.body.scrollTop + this.body.clientHeight - 8) this.body.scrollTop = top + sel.offsetHeight - this.body.clientHeight + 40;
        }
      }
    }
    this.body.classList.toggle('ph-canvas', !!cv);
    this.body.classList.toggle('ph-feed', this.app === 'news' && this.nav.tab === 'loopr');
    this.shown.view = view;

    // Footer: the keys for what's on screen (desktop; touch has the header back and ✕).
    const hints: Hint[] = home
      ? [{ keys: ['←→', '↑↓'], label: 'Choose' }, { keys: ['Enter'], label: 'Open' }, { keys: ['phone'], label: 'Close' }]
      : app!.hints(this.nav);
    const sig = hints.map((h) => `${(h.keys ?? []).join('+')}:${h.label}`).join('|');
    if (sig !== this.shown.hints) {
      this.shown.hints = sig;
      this.foot.replaceChildren(hintBar(hints, false));
    }
  }

  private homeHtml(): string {
    return `<div class="ph-grid">${PHONE_APPS.map((a, i) => `<button type="button" class="ph-app${i === this.homeSel ? ' is-selected' : ''}" data-app="${a.id}"><span class="ph-icon">${icon(a.icon, 28)}</span><b>${esc(a.name)}</b><small>${esc(a.blurb)}</small></button>`).join('')}</div>`;
  }
}
