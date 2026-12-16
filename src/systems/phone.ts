/**
 * The phone (P to toggle). It keeps information off the HUD: the criminal
 * record, stats and apps live here. While it is open the ARROW keys go to the
 * phone (WASD still walks / drives - using it while driving is a real
 * challenge), Enter / → opens, Backspace / ← goes back.
 *
 * Apps:
 *  - Record:    your permanent criminal record and police threat level
 *  - Stats
 *  - Loopr:     short-video feed. ↑/↓ scroll, L like. Witnesses post your crimes.
 *  - Rail Dash: endless runner. ←/→ lanes, ↑ jump, ↓ slide, Enter restart.
 *  - Contacts:  the people you do business with (contracts, orders, the fence...): Enter marks the place
 *               or does the row's thing (drop a contract).
 *  - Guide:     how and where to do everything (guide.ts): ↑↓ pick, Enter opens an entry; in an entry
 *               ↑↓ picks one of the nearest places, Enter sets (or clears) the waypoint on it.
 *
 * Purely UI: it reads the simulation and never changes gameplay state.
 */
import type { Simulation } from '../game/simulation';
import { recordRows, threatLevel, threatScore, THREAT_TIERS } from './record';
import { CRIME_LABEL } from '../game/simulation';
import type { PlayerAction } from '../core/input';
import { swipeDir } from '../core/touch';
import { icon } from '../ui/icons';
import { refOfAction } from './tracking';
import { distanceText, GUIDE_GROUPS, guideList, nearestPlaces, type GuideEntry, type NearPlace } from './guide';

type AppId = 'guide' | 'home' | 'record' | 'stats' | 'loopr' | 'rail' | 'jobs' | 'bank' | 'homes' | 'news' | 'settings' | 'bag' | 'contacts' | 'plans';

interface Post {
  handle: string;
  caption: string;
  likes: number;
  liked: boolean;
  hue: number;
  shape: number;
  you: boolean;
}

const HANDLES = ['@karl.the.fog', '@sourdough_sam', '@hillbomber', '@cablecar_kate', '@missionburrito', '@techbro_tyler', '@wharf_rat', '@lanternrow_eats', '@nob_hill_nana', '@bay_bridge_bro'];
const CAPTIONS = [
  'the fog really said not today 🌫️', 'third coffee and it is 9am', 'this hill is a leg day fr', 'rate my burrito 1-10',
  'someone parked ON the cable car tracks again', 'sunset from the pier hits different', 'my rent went up again lol',
  'POV: you tried to parallel park on a 22% grade', 'sea lions are LOUD today',
  'tech interview went great (it did not)', 'who keeps smashing car windows on my street', 'night market in lantern row 🏮',
];
const APPS: { id: AppId; name: string; color: string; glyph: string }[] = [
  { id: 'guide', name: 'Guide', color: '#f4a300', glyph: '?' },
  { id: 'news', name: 'News', color: '#e63946', glyph: '◉' },
  { id: 'jobs', name: 'Jobs', color: '#8338ec', glyph: '$' },
  { id: 'contacts', name: 'Contacts', color: '#3d405b', glyph: '☏' },
  { id: 'plans', name: 'Plans', color: '#5c3d2e', glyph: '⌖' },
  { id: 'bank', name: 'Bank', color: '#2a9d8f', glyph: '¤' },
  { id: 'homes', name: 'Homes', color: '#e76f51', glyph: '⌂' },
  { id: 'record', name: 'Record', color: '#37b6ff', glyph: '⚖' },
  { id: 'stats', name: 'Stats', color: '#7dffa6', glyph: '★' },
  { id: 'bag', name: 'Bag', color: '#5c8d4f', glyph: '◒' },
  { id: 'loopr', name: 'Loopr', color: '#ff2fa8', glyph: '∞' },
  { id: 'rail', name: 'Rail Dash', color: '#ffb703', glyph: '⇶' },
  { id: 'settings', name: 'Settings', color: '#5c6b7a', glyph: '⚙' },
];

export class Phone {
  readonly el: HTMLElement;
  private screen: HTMLElement;
  open = false;
  private app: AppId = 'home';
  private sel = 0;
  private scroll = 0;
  private posts: Post[] = [];
  private feedIdx = 0;
  private game: RailDash | null = null;
  private seed = 7;
  /** Guide: the entry open (null: the list), and its nearest places (refreshed every second). */
  private guideOpen: GuideEntry | null = null;
  private guidePlaces: NearPlace[] = [];
  private guideNear = new Map<string, NearPlace | null>();
  private guideAt = -Infinity;
  private guideHtml = '';
  private guideView = '';

  /** The Settings app opens the game's settings menu (main.ts: it pauses the game). */
  onSettings: (() => void) | null = null;
  /** The Bag app opens the inventory screen (main.ts: it pauses the game). */
  onInventory: (() => void) | null = null;

  constructor(private readonly sim: Simulation, parent: HTMLElement, private readonly act: (a: PlayerAction) => void) {
    this.el = document.createElement('div');
    this.el.className = 'phone';
    this.el.innerHTML = `<div class="phone-notch"></div><div class="phone-status"><span class="ph-time"></span><span>▂▄▆ 5G ▮</span></div><div class="phone-screen"></div><div class="phone-hint"></div><div class="phone-touchbar"><span data-k="Backspace">‹ Back</span><span data-k="close">Close</span></div><button type="button" class="ui-btn icon ph-x" data-k="close" aria-label="Close" title="Close">${icon('close', 18)}</button>`;
    parent.appendChild(this.el);
    this.screen = this.el.querySelector('.phone-screen')!;
    for (let i = 0; i < 12; i++) this.posts.push(this.randomPost());
    // Your crimes go viral: witnesses post about what they saw.
    sim.bus.on('crime', ({ crime }) => {
      if (crime === 'gunfire' || crime === 'brandishing' || this.rand() < 0.5) return;
      const where = sim.city.districtAt(sim.px, sim.pz).name;
      this.posts.splice(this.feedIdx + 1 + Math.floor(this.rand() * 3), 0, {
        handle: HANDLES[Math.floor(this.rand() * HANDLES.length)],
        caption: `just saw ${CRIME_LABEL[crime]} in ${where}?!?! 😳 #${where.replace(/\s/g, '')} #sf`,
        likes: Math.floor(this.rand() * 40),
        liked: false,
        hue: 0,
        shape: 3,
        you: true,
      });
    });
    // Keys come from the screen stack (src/ui/screenHost.ts: the phone is a live screen that takes its own
    // keys: arrows, Enter, Backspace, X, L); Esc / P / ✕ close it through the stack (`onClose`).
    this.touchInput();
  }

  /**
   * Touch screens: tap an app or a row (tap a selected row again to confirm), swipe to
   * scroll / play, Back and Close under the screen. Same actions as the keys.
   */
  private touchInput(): void {
    let start: { x: number; y: number } | null = null;
    this.el.addEventListener('pointerdown', (e) => {
      start = { x: e.clientX, y: e.clientY };
    });
    this.el.addEventListener('pointerup', (e) => {
      if (!start || !this.open) return;
      const swipe = swipeDir(e.clientX - start.x, e.clientY - start.y);
      start = null;
      const t = e.target as HTMLElement;
      if (swipe) {
        if (this.app === 'rail') this.key({ left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' }[swipe]);
        else if (swipe === 'up') this.key('ArrowDown');
        else if (swipe === 'down') this.key('ArrowUp');
        else if (swipe === 'right' && this.app !== 'home') this.key('Backspace');
        return;
      }
      const k = (t.closest('[data-k]') as HTMLElement | null)?.dataset.k;
      if (k === 'close') return this.close();
      if (k) return this.key(k);
      if (this.app === 'rail' && this.game?.over) return this.key('Enter');
      if (this.app === 'loopr' && t.closest('.lp-side')) return this.key('KeyL');
      const row = t.closest('[data-i]') as HTMLElement | null;
      if (!row) return;
      const i = Number(row.dataset.i);
      if (this.app === 'home') {
        this.sel = i;
        return this.key('Enter');
      }
      // Lists that spend money or take a job: the first tap selects, a second tap confirms.
      if (this.scroll === i) this.key('Enter');
      else this.scroll = i;
    });
  }

  private rand(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  private randomPost(): Post {
    return {
      handle: HANDLES[Math.floor(this.rand() * HANDLES.length)],
      caption: CAPTIONS[Math.floor(this.rand() * CAPTIONS.length)],
      likes: Math.floor(this.rand() * 9000),
      liked: false,
      hue: Math.floor(this.rand() * 360),
      shape: Math.floor(this.rand() * 3),
      you: false,
    };
  }

  /** Open straight into an app (e.g. the arcade cabinet starts Rail Dash). */
  openApp(id: AppId): void {
    if (!this.open) {
      if (this.onOpen) this.onOpen();
      else this.toggle();
    }
    this.app = id;
    this.scroll = 0;
    this.guideOpen = null;
    if (id === 'rail') {
      this.game = this.game ?? new RailDash();
      if (this.game.over) this.game.reset();
    }
  }

  /** Close through the screen stack (main.ts sets onClose), else straight away. */
  close(): void {
    if (this.onClose) this.onClose();
    else if (this.open) this.toggle();
  }

  /** Set by main.ts: closes / opens the phone on the screen stack. */
  onClose: (() => void) | null = null;
  onOpen: (() => void) | null = null;

  toggle(): void {
    this.open = !this.open;
    this.el.classList.toggle('open', this.open);
    if (!this.open) this.app = 'home';
  }

  /** A key while the phone is up (from the screen stack, and the touch bar / swipes). */
  key(k: string): void {
    if (!this.open) return;
    if (this.app === 'rail' && this.game) {
      if (k === 'ArrowLeft') this.game.lane(-1);
      if (k === 'ArrowRight') this.game.lane(1);
      if (k === 'ArrowUp') this.game.jump();
      if (k === 'ArrowDown') this.game.slide();
      if (k === 'Enter' && this.game.over) this.game.reset();
      if (k === 'Backspace') this.app = 'home';
      return;
    }
    if (this.app === 'guide') {
      this.guideKey(k);
      return;
    }
    if (k === 'Backspace' || (k === 'ArrowLeft' && this.app !== 'home')) {
      this.app = 'home';
      return;
    }
    if (this.app === 'home') {
      if (k === 'ArrowUp' || k === 'ArrowLeft') this.sel = (this.sel + APPS.length - 1) % APPS.length;
      if (k === 'ArrowDown' || (k === 'ArrowRight' && false)) this.sel = (this.sel + 1) % APPS.length;
      if (k === 'Enter' || k === 'ArrowRight') {
        this.app = APPS[this.sel].id;
        this.scroll = 0;
        this.guideOpen = null;
        if (this.app === 'rail') this.game = this.game ?? new RailDash();
        if (this.app === 'settings') {
          this.app = 'home';
          this.close();
          this.onSettings?.();
        }
        // The Bag app is the inventory screen (I / Tab).
        if (this.app === 'bag') {
          this.app = 'home';
          this.close();
          this.onInventory?.();
        }
      }
      return;
    }
    if (this.app === 'news') {
      if (k === 'ArrowDown') this.scroll = Math.min(Math.max(0, this.sim.news.length - 1), this.scroll + 1);
      if (k === 'ArrowUp') this.scroll = Math.max(0, this.scroll - 1);
      return;
    }
    if (this.app === 'bank') {
      const amounts = [100, 1000, 10000];
      if (k === 'ArrowDown') this.scroll = Math.min(5, this.scroll + 1);
      if (k === 'ArrowUp') this.scroll = Math.max(0, this.scroll - 1);
      if (k === 'Enter') {
        const amt = amounts[this.scroll % 3];
        this.act({ type: 'bank', amount: this.scroll < 3 ? amt : -amt });
      }
      return;
    }
    if (this.app === 'homes') {
      const n = this.sim.homeListings().length;
      if (k === 'ArrowDown') this.scroll = Math.min(n - 1, this.scroll + 1);
      if (k === 'ArrowUp') this.scroll = Math.max(0, this.scroll - 1);
      if (k === 'Enter') {
        const l = this.sim.homeListings()[this.scroll];
        if (l) this.act({ type: 'service', id: `buyHome:${l.building}` });
      }
      return;
    }
    if (this.app === 'jobs') {
      const n = this.sim.jobOffers.length;
      if (k === 'ArrowDown') this.scroll = Math.min(Math.max(0, n - 1), this.scroll + 1);
      if (k === 'ArrowUp') this.scroll = Math.max(0, this.scroll - 1);
      if (k === 'Enter' && !this.sim.activeJob && n > 0) this.act({ type: 'acceptJob', index: this.scroll });
      if (k === 'KeyX' && this.sim.activeJob) this.act({ type: 'cancelJob' });
      return;
    }
    if (this.app === 'contacts' || this.app === 'plans') {
      const rows = this.app === 'plans' ? this.sim.planRows() : this.sim.contactRows();
      if (k === 'ArrowDown') this.scroll = Math.min(Math.max(0, rows.length - 1), this.scroll + 1);
      if (k === 'ArrowUp') this.scroll = Math.max(0, this.scroll - 1);
      const r = rows[this.scroll];
      if (k === 'Enter' && r?.action) this.act({ type: 'service', id: `act:${r.action}` });
      return;
    }
    if (this.app === 'loopr') {
      if (k === 'ArrowDown') {
        this.feedIdx++;
        if (this.feedIdx >= this.posts.length - 3) for (let i = 0; i < 6; i++) this.posts.push(this.randomPost());
      }
      if (k === 'ArrowUp') this.feedIdx = Math.max(0, this.feedIdx - 1);
      if (k === 'KeyL') {
        const p = this.posts[this.feedIdx];
        p.liked = !p.liked;
        p.likes += p.liked ? 1 : -1;
      }
      return;
    }
    if (k === 'ArrowDown') this.scroll++;
    if (k === 'ArrowUp') this.scroll = Math.max(0, this.scroll - 1);
  }

  update(dt: number, timeOfDay: number): void {
    if (!this.open) return;
    const hours = Math.floor(timeOfDay * 24);
    const mins = Math.floor((timeOfDay * 24 * 60) % 60);
    (this.el.querySelector('.ph-time') as HTMLElement).textContent = `${hours}:${String(mins).padStart(2, '0')}`;
    const hint = this.el.querySelector('.phone-hint') as HTMLElement;
    switch (this.app) {
      case 'guide': {
        const html = this.guideScreen();
        if (html !== this.guideHtml) {
          this.guideHtml = html;
          const view = this.guideOpen?.id ?? '';
          const old = (this.screen.querySelector('.gd-scroll') as HTMLElement | null)?.scrollTop ?? 0;
          this.screen.innerHTML = html;
          // Keep the scroll where it was (a tapped row must not move under the finger), and the picked row in view.
          const box = this.screen.querySelector('.gd-scroll') as HTMLElement | null;
          const sel = this.screen.querySelector('.sel') as HTMLElement | null;
          if (box) {
            box.scrollTop = view === this.guideView ? old : 0;
            if (sel && sel.offsetTop < box.scrollTop + 8) box.scrollTop = Math.max(0, sel.offsetTop - 40);
            else if (sel && sel.offsetTop + sel.offsetHeight > box.scrollTop + box.clientHeight - 8) box.scrollTop = sel.offsetTop + sel.offsetHeight - box.clientHeight + 40;
          }
          this.guideView = view;
        }
        hint.textContent = this.guideOpen ? '↑↓ place · Enter waypoint · ⌫ back' : '↑↓ choose · Enter open · ⌫ back';
        break;
      }
      case 'home':
        this.screen.innerHTML = `<div class="ph-grid">${APPS.map((a, i) => `<div class="ph-app ${i === this.sel ? 'sel' : ''}" data-i="${i}"><div class="ph-icon" style="background:${a.color}">${a.glyph}</div>${a.name}</div>`).join('')}</div>`;
        hint.textContent = '↑↓ choose · Enter open · P close';
        this.guideHtml = '';
        break;
      case 'news': {
        const fmt = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
        const items = this.sim.news.slice(this.scroll);
        this.screen.innerHTML = `<div class="ph-title">Bay City News</div>
          <div class="ph-sub">Your reputation: <b>${THREAT_TIERS[threatLevel(this.sim.record)].name}</b></div>
          <div class="news">${items.length ? items.map((n) => `<div class="headline ${n.you ? 'you' : ''}"><time>${fmt(n.hour)}</time>${n.text}</div>`).join('') : '<div class="ph-empty">Quiet day in the city.</div>'}</div>`;
        hint.textContent = '↑↓ scroll · ⌫ back';
        break;
      }
      case 'bank': {
        const opts = ['Deposit $100', 'Deposit $1,000', 'Deposit $10,000', 'Withdraw $100', 'Withdraw $1,000', 'Withdraw $10,000'];
        this.screen.innerHTML = `<div class="ph-title">Bank</div>
          <div class="bank-bal"><small>Balance</small>$${this.sim.bank.toLocaleString()}</div>
          <div class="ph-sub">Cash on you: $${this.sim.cash.toLocaleString()} · money in the bank is safe if you're arrested or killed</div>
          <div class="jobs">${opts.map((o, i) => `<div class="job ${i === this.scroll ? 'sel' : ''}" data-i="${i}"><b>${o}</b></div>`).join('')}</div>
          <div class="ph-sub">${this.sim.atATM() ? 'At an ATM ✓' : 'Transfers need an ATM: any store or the bank'}</div>`;
        hint.textContent = '↑↓ choose · Enter · ⌫ back';
        break;
      }
      case 'homes': {
        const ls = this.sim.homeListings();
        this.screen.innerHTML = `<div class="ph-title">Homes</div><div class="ph-sub">Sleep in your own bed to rest, heal and save.</div><div class="jobs">${ls
          .map((l, i) => {
            const own = this.sim.homes.has(l.building);
            return `<div class="job ${i === this.scroll ? 'sel' : ''}" data-i="${i}"><em>${own ? 'YOURS' : 'FOR SALE'}</em><b>${l.name}</b><span>Garage for ${l.spaces} ${l.spaces > 1 ? 'cars' : 'car'}</span><i>${own ? '✓' : '$' + l.price.toLocaleString()}</i></div>`;
          })
          .join('')}</div>`;
        hint.textContent = '↑↓ choose · Enter buy · ⌫ back';
        break;
      }
      case 'jobs':
        this.screen.innerHTML = this.jobsHtml();
        hint.textContent = this.sim.activeJob ? 'X cancel job · ⌫ back' : '↑↓ choose · Enter accept · ⌫ back';
        break;
      case 'contacts':
      case 'plans': {
        const plans = this.app === 'plans';
        const rows = plans ? this.sim.planRows() : this.sim.contactRows();
        // The row being tracked (tracking.ts) says so; Enter on it stops tracking.
        const tracked = (a: string | null) => {
          const ref = refOfAction(a);
          return !!ref && this.sim.waypoint?.ref === ref;
        };
        const verb = (a: string | null) => (!a ? '' : tracked(a) ? 'Enter: stop tracking' : a.startsWith('mark') ? 'Enter: track it' : a.startsWith('drop') ? 'Enter: give it up' : a.startsWith('buy') || a.startsWith('getaway') ? 'Enter: buy' : 'Enter');
        this.screen.innerHTML = `<div class="ph-title">${plans ? 'Plans' : 'Contacts'}</div><div class="jobs">${rows
          .map((r, i) => `<div class="job ${i === this.scroll ? 'sel' : ''} ${r.shady ? 'shady' : ''} ${tracked(r.action) ? 'tracking' : ''}" data-i="${i}"><em>${tracked(r.action) ? 'TRACKING ✓ · ' : ''}${r.tag}</em><b>${r.title}</b><span>${r.detail}</span>${i === this.scroll && r.action ? `<i>${verb(r.action)}</i>` : ''}</div>`)
          .join('') || `<div class="ph-empty">${plans ? 'Nothing planned.' : 'Nobody to call.'}</div>`}</div>`;
        hint.textContent = '↑↓ choose · Enter · ⌫ back';
        break;
      }
      case 'record':
        this.screen.innerHTML = this.recordHtml();
        hint.textContent = '↑↓ scroll · ⌫ back';
        break;
      case 'stats': {
        const s = this.sim.stats;
        this.screen.innerHTML = `<div class="ph-title">Stats</div><div class="ph-rows">${[
          ['Cash', `$${this.sim.cash.toLocaleString()}`], ['Robberies', s.robberies], ['People mugged', s.mugged], ['Safes cracked', s.safes],
          ['Cars jacked', s.carsJacked], ['Kills', s.kills], ['Highest wanted', `${s.maxStars}★`],
        ].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('')}</div>`;
        hint.textContent = '⌫ back';
        break;
      }
      case 'loopr':
        this.screen.innerHTML = this.looprHtml(performance.now() / 1000);
        hint.textContent = '↑↓ scroll · L like · ⌫ back';
        break;
      case 'rail':
        if (this.game) {
          this.game.step(Math.min(dt, 0.05));
          if (!this.screen.contains(this.game.canvas)) {
            this.screen.innerHTML = '';
            this.screen.appendChild(this.game.canvas);
          }
          this.game.draw();
        }
        hint.textContent = this.game?.over ? 'Enter: run again · ⌫ back' : '←→ lane · ↑ jump · ↓ slide';
        break;
    }
  }

  private guideKey(k: string): void {
    const list = guideList();
    if (this.guideOpen) {
      const n = this.guidePlaces.length;
      if (k === 'Backspace' || k === 'ArrowLeft') {
        this.scroll = Math.max(0, list.indexOf(this.guideOpen));
        this.guideOpen = null;
        return;
      }
      if (k === 'ArrowDown') this.scroll = Math.min(Math.max(0, n - 1), this.scroll + 1);
      if (k === 'ArrowUp') this.scroll = Math.max(0, this.scroll - 1);
      const p = this.guidePlaces[this.scroll];
      if (k === 'Enter' && p) {
        // The waypoint is UI state (simulation.ts track / clearWaypoint): set straight away, like the map does.
        const e = this.guideOpen;
        if (this.guideTracking(e, p)) this.sim.clearWaypoint();
        else {
          this.sim.clearWaypoint();
          this.sim.track(p.ref ?? `guide:${e.id}`, p.x, p.z, p.label);
        }
      }
      return;
    }
    if (k === 'Backspace' || k === 'ArrowLeft') {
      this.app = 'home';
      return;
    }
    if (k === 'ArrowDown') this.scroll = Math.min(list.length - 1, this.scroll + 1);
    if (k === 'ArrowUp') this.scroll = Math.max(0, this.scroll - 1);
    if (k === 'Enter' || k === 'ArrowRight') {
      this.guideOpen = list[this.scroll] ?? null;
      this.guideAt = -Infinity;
      this.scroll = 0;
    }
  }

  /** Is this Guide place the one being tracked? */
  private guideTracking(e: GuideEntry, p: NearPlace): boolean {
    const w = this.sim.waypoint;
    if (!w) return false;
    // An activity's place (a heist, a den...) moves with its steps: the ref says it; else the same place.
    return p.ref ? w.ref === p.ref : w.ref === `guide:${e.id}` && w.label === p.label;
  }

  /** The Guide's screen: the grouped list, or one entry with its nearest places. */
  private guideScreen(): string {
    const sim = this.sim;
    const now = performance.now() / 1000;
    if (now - this.guideAt > 1) {
      this.guideAt = now;
      if (this.guideOpen) this.guidePlaces = nearestPlaces(this.guideOpen, sim);
      else for (const e of guideList()) this.guideNear.set(e.id, nearestPlaces(e, sim, sim.px, sim.pz, 1)[0] ?? null);
    }
    const esc = (t: string) => t.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!);
    const e = this.guideOpen;
    if (e) {
      const places = this.guidePlaces
        .map((p, i) => {
          const on = this.guideTracking(e, p);
          const act = i === this.scroll ? (on ? 'Enter: stop tracking' : 'Enter: track') : on ? 'TRACKING ✓' : '';
          return `<div class="job gd-place ${i === this.scroll ? 'sel' : ''}" data-i="${i}"><em>${distanceText(p.dist)}${p.note ? ` · ${esc(p.note)}` : ''}</em><b>${esc(p.label)}</b>${act ? `<i>${act}</i>` : ''}</div>`;
        })
        .join('');
      const where = e.noPlace ? `<div class="gd-where">Where: <b>${esc(e.noPlace)}</b></div>` : places ? `<div class="gd-where">Nearest</div><div class="jobs">${places}</div>` : '<div class="ph-empty">None in this city.</div>';
      return `<div class="gd-scroll"><div class="ph-title">${esc(e.title)}</div><div class="gd-how">${e.how.map((l) => `<p>${esc(l)}</p>`).join('')}</div>${where}</div>`;
    }
    const list = guideList();
    let html = '<div class="gd-scroll"><div class="ph-title">Guide</div><div class="ph-sub">How and where to do everything. Pick one for the nearest place and a waypoint.</div><div class="jobs">';
    let group = '';
    list.forEach((x, i) => {
      if (x.group !== group) {
        group = x.group;
        html += `<div class="gd-group">${GUIDE_GROUPS.find(([g]) => g === group)?.[1] ?? ''}</div>`;
      }
      const near = this.guideNear.get(x.id);
      html += `<div class="job gd-row ${i === this.scroll ? 'sel' : ''}" data-i="${i}"><b>${esc(x.title)}</b>${near ? `<i>${distanceText(near.dist)}</i>` : ''}</div>`;
    });
    return `${html}</div></div>`;
  }

  private jobsHtml(): string {
    const j = this.sim.activeJob;
    const tag = (k: string) => ({ rideshare: 'RIDE', courier: 'COURIER', smuggle: 'RUN' } as Record<string, string>)[k];
    const active = j ? `<div class="job active"><em>${tag(j.kind)} · in progress</em><b>${j.title}</b><span>${this.sim.jobMarker()?.label ?? ''}</span><span class="ph-touch" data-k="KeyX">Tap to cancel</span></div>` : '';
    const list = this.sim.jobOffers
      .map((o, i) => `<div class="job ${!j && i === this.scroll ? 'sel' : ''} ${o.kind === 'smuggle' ? 'shady' : ''}" data-i="${i}"><em>${tag(o.kind)}</em><b>${o.title}</b><span>${o.desc}</span><i>$${o.pay.toLocaleString()}</i></div>`)
      .join('');
    return `<div class="ph-title">Jobs</div>${active}<div class="jobs">${list || '<div class="ph-empty">No offers right now.</div>'}</div>`;
  }

  private recordHtml(): string {
    const r = this.sim.record;
    const lvl = threatLevel(r);
    const score = threatScore(r);
    const next = THREAT_TIERS[lvl + 1];
    const pct = next ? Math.min(100, ((score - THREAT_TIERS[lvl].min) / (next.min - THREAT_TIERS[lvl].min)) * 100) : 100;
    const rows = recordRows(r);
    const shown = rows.slice(this.scroll, this.scroll + 9);
    return `<div class="ph-title">Criminal record</div>
      <div class="ph-threat t${lvl}">${THREAT_TIERS[lvl].name}</div>
      <div class="ph-bar"><div style="width:${pct}%"></div></div>
      <div class="ph-sub">Police threat level ${lvl}/5 · arrests ${r.arrests} · deaths ${r.deaths}</div>
      <div class="ph-table"><div class="ph-th"><span>Charge</span><span>Known</span><span>Unsolved</span></div>
      ${shown.length ? shown.map((x) => `<div><span>${x.charge}</span><b>${x.known}x</b><i>${x.unsolved}x</i></div>`).join('') : '<div class="ph-empty">Spotless. For now.</div>'}</div>`;
  }

  private looprHtml(t: number): string {
    const p = this.posts[this.feedIdx];
    // A "video": animated abstract shapes, or a shaky street clip for posts about you.
    const shapes = p.you
      ? `<div class="lp-clip"><div class="lp-shake" style="transform:translate(${Math.sin(t * 13) * 4}px,${Math.cos(t * 11) * 3}px)">🚨</div><div class="lp-rec">● REC</div></div>`
      : `<div class="lp-art" style="background:linear-gradient(${(t * 40) % 360}deg,hsl(${p.hue},80%,55%),hsl(${(p.hue + 80) % 360},80%,35%))"><div class="lp-blob s${p.shape}" style="transform:rotate(${t * 60}deg) scale(${1 + Math.sin(t * 2) * 0.15})"></div></div>`;
    return `<div class="lp-post">${shapes}
      <div class="lp-side"><div class="lp-heart ${p.liked ? 'on' : ''}">♥</div><small>${p.likes.toLocaleString()}</small></div>
      <div class="lp-cap"><b>${p.handle}</b> ${p.caption.replace(/[<>]/g, '')}</div></div>`;
  }
}

/** Endless runner on train tracks. */
class RailDash {
  readonly canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private laneIdx = 1;
  private laneX = 1;
  private y = 0; // jump height
  private vy = 0;
  private sliding = 0;
  private obstacles: { lane: number; z: number; kind: 'train' | 'low' | 'high' | 'coin' }[] = [];
  private speed = 9;
  private dist = 0;
  private coins = 0;
  private spawn = 0;
  over = false;
  best = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 260;
    this.canvas.height = 420;
    this.canvas.className = 'rd-canvas';
    this.g = this.canvas.getContext('2d')!;
  }

  reset(): void {
    this.laneIdx = 1;
    this.laneX = 1;
    this.y = 0;
    this.vy = 0;
    this.obstacles = [];
    this.speed = 9;
    this.dist = 0;
    this.coins = 0;
    this.over = false;
  }

  lane(d: number): void {
    if (!this.over) this.laneIdx = Math.max(0, Math.min(2, this.laneIdx + d));
  }
  jump(): void {
    if (!this.over && this.y === 0) this.vy = 9;
  }
  slide(): void {
    if (!this.over) {
      this.sliding = 0.6;
      this.vy = Math.min(this.vy, -8);
    }
  }

  step(dt: number): void {
    if (this.over) return;
    this.speed += dt * 0.25;
    this.dist += this.speed * dt;
    this.laneX += (this.laneIdx - this.laneX) * Math.min(1, dt * 14);
    this.vy -= 28 * dt;
    this.y = Math.max(0, this.y + this.vy * dt);
    if (this.y === 0) this.vy = 0;
    this.sliding = Math.max(0, this.sliding - dt);
    this.spawn -= dt * this.speed;
    if (this.spawn <= 0) {
      this.spawn = 9 + Math.random() * 8;
      const r = Math.random();
      const lane = Math.floor(Math.random() * 3);
      this.obstacles.push({ lane, z: 60, kind: r < 0.35 ? 'train' : r < 0.6 ? 'low' : r < 0.8 ? 'high' : 'coin' });
      if (r > 0.5) for (let k = 0; k < 3; k++) this.obstacles.push({ lane: (lane + 1) % 3, z: 60 + k * 2.5, kind: 'coin' });
    }
    for (const o of this.obstacles) o.z -= this.speed * dt;
    for (const o of this.obstacles) {
      if (o.z > 1 || o.z < -1 || Math.round(this.laneX) !== o.lane) continue;
      if (o.kind === 'coin') {
        this.coins++;
        o.z = -99;
      } else if (o.kind === 'train' || (o.kind === 'low' && this.y < 1.2) || (o.kind === 'high' && this.sliding === 0)) {
        this.over = true;
        this.best = Math.max(this.best, Math.floor(this.dist));
      }
    }
    this.obstacles = this.obstacles.filter((o) => o.z > -3);
  }

  draw(): void {
    const g = this.g;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#ff9a8b');
    sky.addColorStop(0.45, '#ffcf88');
    sky.addColorStop(0.46, '#5b5f66');
    sky.addColorStop(1, '#2b2d31');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    const horizon = H * 0.45;
    const proj = (lane: number, z: number) => {
      const p = 1 / (1 + z * 0.12);
      return { x: W / 2 + (lane - 1) * 70 * p, y: horizon + (H - horizon) * p * 0.95, s: p };
    };
    // Rails and sleepers.
    for (let l = 0; l < 3; l++) {
      for (const off of [-0.32, 0.32]) {
        const a = proj(l + off, 60);
        const b = proj(l + off, 0);
        g.strokeStyle = '#a7adb5';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.stroke();
      }
    }
    for (let z = 60 - (this.dist % 3); z > 0; z -= 3) {
      const a = proj(-0.5, z);
      const b = proj(2.5, z);
      g.strokeStyle = 'rgba(120,90,60,0.6)';
      g.lineWidth = 3 * a.s;
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke();
    }
    // Obstacles, far to near.
    for (const o of [...this.obstacles].sort((a, b) => b.z - a.z)) {
      const p = proj(o.lane, Math.max(0, o.z));
      const w = 60 * p.s;
      if (o.kind === 'train') {
        g.fillStyle = '#c1121f';
        g.fillRect(p.x - w / 2, p.y - 90 * p.s, w, 90 * p.s);
        g.fillStyle = '#ffe8a3';
        g.fillRect(p.x - w * 0.35, p.y - 75 * p.s, w * 0.7, 18 * p.s);
      } else if (o.kind === 'low') {
        g.fillStyle = '#f4a261';
        g.fillRect(p.x - w / 2, p.y - 20 * p.s, w, 20 * p.s);
      } else if (o.kind === 'high') {
        g.fillStyle = '#2a9d8f';
        g.fillRect(p.x - w / 2, p.y - 80 * p.s, w, 30 * p.s);
        g.fillRect(p.x - w / 2, p.y - 80 * p.s, 5 * p.s, 80 * p.s);
        g.fillRect(p.x + w / 2 - 5 * p.s, p.y - 80 * p.s, 5 * p.s, 80 * p.s);
      } else {
        g.fillStyle = '#ffd60a';
        g.beginPath();
        g.arc(p.x, p.y - 25 * p.s, 9 * p.s, 0, Math.PI * 2);
        g.fill();
      }
    }
    // Runner.
    const me = proj(this.laneX, 0);
    const h = this.sliding > 0 ? 22 : 48;
    g.fillStyle = '#ff2fa8';
    g.fillRect(me.x - 12, me.y - h - this.y * 14, 24, h);
    g.fillStyle = '#e0ac69';
    g.fillRect(me.x - 9, me.y - h - 16 - this.y * 14, 18, 16);
    g.fillStyle = '#fff';
    g.font = 'bold 16px system-ui';
    g.fillText(`${Math.floor(this.dist)} m`, 10, 24);
    g.fillText(`● ${this.coins}`, W - 60, 24);
    if (this.over) {
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(0, H / 2 - 50, W, 100);
      g.fillStyle = '#fff';
      g.font = 'bold 26px system-ui';
      g.textAlign = 'center';
      g.fillText('WIPED OUT', W / 2, H / 2 - 8);
      g.font = '14px system-ui';
      g.fillText(`best ${this.best} m · Enter to run`, W / 2, H / 2 + 20);
      g.textAlign = 'left';
    }
  }
}
