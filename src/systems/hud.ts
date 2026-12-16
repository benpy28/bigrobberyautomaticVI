/**
 * DOM HUD overlay: wanted stars, cash, detection panel (witnesses / CCTV /
 * police), health + armor, weapon / speedometer, contextual prompts, shop
 * menus, notifications, death screens, district toasts and world-space
 * witness icons.
 */
import { activeKeys, promptKey } from '../core/keymap';
import { countOf, hasItem } from './inventory';
import { MACHINE_LABEL } from '../game/simulation';
import type { Simulation } from '../game/simulation';
import { MAX_STARS } from './wanted';
import { WEAPONS } from '../player/player';
import { magCapacity, reloadProgress } from '../player/magazine';
import { forwardSpeed, speed } from '../vehicle/vehicle';
import { Minimap } from './minimap';
import { FullMap } from './fullmap';
import { PLAYER_MAX_HEALTH } from '../player/player';
import { ARMOR_AMOUNT } from '../world/locations';
import { HitFeedback } from './hitFeedback';
import { statusIconHtml, type StatusIconKind } from './statusIcons';

export interface Projector {
  project(x: number, y: number, z: number): { x: number; y: number } | null;
}

const el = (tag: string, cls: string, parent: HTMLElement, html = ''): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  if (html) e.innerHTML = html;
  parent.appendChild(e);
  return e;
};

// The HUD is refreshed every frame: only touch the DOM when a value actually changed (assigning the
// same innerHTML / textContent again still re-parses or replaces nodes and forces style + layout).
const shownText = new WeakMap<HTMLElement, string>();
function setHtml(el: HTMLElement, html: string): void {
  if (shownText.get(el) === html) return;
  shownText.set(el, html);
  el.innerHTML = html;
}
function setText(el: HTMLElement, text: string): void {
  if (shownText.get(el) === '\u0000' + text) return;
  shownText.set(el, '\u0000' + text);
  el.textContent = text;
}

export class Hud {
  private root: HTMLElement;
  private stars: HTMLElement[] = [];
  private starRow: HTMLElement;
  private wantedText: HTMLElement;
  private escapeBar: HTMLElement;
  private cash: HTMLElement;
  /** Hot money from a job (sim.hotCash): one small line under the cash, only while there is some. */
  private hot: HTMLElement;
  private detect: HTMLElement;
  private health: HTMLElement;
  private armor: HTMLElement;
  private weapon: HTMLElement;
  private bottomLeft: HTMLElement | null = null;
  private speedo: HTMLElement;
  private prompt: HTMLElement;
  private shop: HTMLElement;
  private feed: HTMLElement;
  private popups: HTMLElement;
  private big: HTMLElement;
  private district: HTMLElement;
  private crosshair: HTMLElement;
  /** The tank gun's reticle: where the shell will land, with its reload ring. */
  private tankRet: HTMLElement;
  private tankRetCss = '';
  private swayT = 0;
  private swayCss = '';
  private buffs: HTMLElement;
  private icons: HTMLElement;
  private iconPool: HTMLElement[] = [];
  private objective: HTMLElement;
  private subtitle: HTMLElement;
  /** Settings: conversation subtitles shown. */
  subtitles = true;
  readonly minimap: Minimap;
  readonly fullMap: FullMap;
  private feedback: HitFeedback;
  private lastDistrict = '';
  private displayedCash = 0;
  /** Seconds the gun has been out (for the one-off hint). */
  private armedTime = 0;

  constructor(private readonly sim: Simulation, parent: HTMLElement, private readonly projector: Projector) {
    this.root = el('div', 'hud', parent);
    this.icons = el('div', 'icons', this.root);
    const tr = el('div', 'top-right', this.root);
    this.cash = el('div', 'cash', tr, '$0');
    this.hot = el('div', 'hot-cash', tr);
    this.starRow = el('div', 'stars', tr);
    for (let i = 0; i < MAX_STARS; i++) this.stars.push(el('span', 'star', this.starRow, '★'));
    this.wantedText = el('div', 'wanted-text', tr);
    const eb = el('div', 'escape', tr);
    this.escapeBar = el('div', 'escape-fill', eb);
    this.detect = el('div', 'detect', tr);
    // Notifications stack under the wanted / detection info, so they never collide.
    this.feed = el('div', 'feed', tr);
    this.objective = el('div', 'objective', this.root);
    this.subtitle = el('div', 'subtitle', this.root);

    const bl = el('div', 'bottom-left', this.root);
    this.bottomLeft = bl;
    this.minimap = new Minimap(sim);
    bl.appendChild(this.minimap.canvas);
    const bars = el('div', 'bars', bl);
    const hb = el('div', 'bar health', bars);
    this.health = el('div', 'fill', hb);
    const ab = el('div', 'bar armor', bars);
    this.armor = el('div', 'fill', ab);
    this.buffs = el('div', 'buffs', bl);

    const br = el('div', 'bottom-right', this.root);
    this.weapon = el('div', 'weapon', br);
    this.speedo = el('div', 'speedo', br);

    this.crosshair = el('div', 'crosshair', this.root);
    this.tankRet = el('div', 'tankret', this.root);
    this.prompt = el('div', 'prompt', this.root);
    this.shop = el('div', 'shop', this.root);
    this.popups = el('div', 'popups', this.root);
    this.big = el('div', 'big', this.root);
    this.district = el('div', 'district', this.root);
    this.fullMap = new FullMap(sim, this.minimap, parent);
    this.feedback = new HitFeedback(sim, this.root);

    sim.bus.on('notify', ({ text }) => this.toast(text));
    sim.bus.on('cash', ({ amount, reason }) => this.popup(amount, reason));
    sim.bus.on('wantedChanged', ({ stars, previous }) => {
      if (stars > previous) this.starRow.classList.remove('bump'), void this.starRow.offsetWidth, this.starRow.classList.add('bump');
    });
    sim.bus.on('evaded', ({ stars }) => this.toast(`You lost the cops (${stars}★)`));
    sim.bus.on('playerWasted', () => this.showBig('FLATLINED', '#ff3355'));
    sim.bus.on('playerBusted', () => this.showBig('CUFFED', '#37b6ff'));
    this.displayedCash = sim.cash;
  }

  /** A notice with a drawn icon (e.g. the radio station). */
  notice(text: string, icon: StatusIconKind): void {
    this.toast(statusIconHtml(icon, esc(text)));
  }

  /** A first-time place hint (guideHints.ts): one plain line in the notice feed. */
  hint(text: string): void {
    this.toast(esc(text));
  }

  private toast(text: string): void {
    const t = el('div', 'toast', this.feed, text);
    setTimeout(() => t.classList.add('out'), 3800);
    setTimeout(() => t.remove(), 4400);
    while (this.feed.children.length > 6) this.feed.firstChild!.remove();
  }

  private popup(amount: number, reason: string): void {
    if (amount === 0) return;
    const t = el('div', `cash-pop ${amount < 0 ? 'neg' : ''}`, this.popups, `${amount > 0 ? '+' : '-'}$${Math.abs(amount).toLocaleString()} <small>${reason}</small>`);
    setTimeout(() => t.remove(), 2400);
    while (this.popups.children.length > 4) this.popups.firstChild!.remove();
  }

  private showBig(text: string, color: string): void {
    this.big.textContent = text;
    this.big.style.color = color;
    this.big.classList.add('show');
    setTimeout(() => this.big.classList.remove('show'), 3800);
  }

  update(cameraYaw: number, dt: number): void {
    const sim = this.sim;
    const p = sim.player;
    // Cash counts up smoothly.
    this.displayedCash += (sim.cash - this.displayedCash) * Math.min(1, dt * 6);
    if (Math.abs(sim.cash - this.displayedCash) < 1) this.displayedCash = sim.cash;
    setText(this.cash, `$${Math.round(this.displayedCash).toLocaleString()}`);
    const hot = sim.hotCash.amount;
    this.hot.style.display = hot > 0 ? 'block' : 'none';
    if (hot > 0) setText(this.hot, `+$${hot.toLocaleString()} hot`);

    // Stars.
    const w = sim.wanted;
    const blink = w.searching && Math.floor(performance.now() / 350) % 2 === 0;
    this.stars.forEach((s, i) => {
      s.classList.toggle('on', i < w.stars && !blink);
      s.classList.toggle('dim', i < w.stars && blink);
    });
    this.starRow.classList.toggle('hidden', w.stars === 0 && w.heat < 1);
    const searchingArea = sim.policeSearchingArea();
    setText(this.wantedText,
      w.stars === 0 ? ''
      : w.stars >= 6 ? (sim.liveFix ? 'MANHUNT - no escape' : 'MANHUNT - they will not stop looking')
      : sim.liveFix ? 'PURSUIT'
      : searchingArea ? 'SEARCHING - stay out of sight'
      : 'Police on their way');
    this.wantedText.className = `wanted-text ${sim.liveFix ? 'hot' : 'cool'}`;
    (this.escapeBar.parentElement as HTMLElement).style.display = w.stars > 0 && w.stars < 6 && !sim.liveFix ? 'block' : 'none';
    this.escapeBar.style.width = `${w.escapeProgress * 100}%`;

    // Detection panel.
    const d = sim.detectionSummary();
    const parts: string[] = [];
    if (d.noticing) parts.push(`<span class="det-eye">👁 ${d.noticing} watching</span>`);
    if (d.calling) parts.push(`<span class="det-call">📞 ${d.calling} calling the cops${isFinite(d.nextCall) && hasItem(p, 'scanner') ? ` · ${d.nextCall.toFixed(1)}s` : ''}</span>`);
    if (d.cctv) parts.push(`<span class="det-cctv">● REC CCTV sending footage</span>`);
    setHtml(this.detect, parts.join(''));

    // Health / armor.
    this.health.style.width = `${(p.health / PLAYER_MAX_HEALTH) * 100}%`;
    this.armor.style.width = `${(p.armor / ARMOR_AMOUNT) * 100}%`;
    this.health.parentElement!.classList.toggle('low', p.health < 30);
    const b = p.buffs;
    const bl: string[] = [];
    // Drawn icons (statusIcons.ts, the minimap's style), not emoji.
    if (b.speed > 0) bl.push(statusIconHtml('speed', `${Math.ceil(b.speed)}s`));
    if (b.jump > 0) bl.push(statusIconHtml('jump', `${Math.ceil(b.jump)}s`));
    if (b.disguise > 0) bl.push(statusIconHtml('disguise', `${Math.ceil(b.disguise)}s`));
    if (b.damage > 0) bl.push(statusIconHtml('adrenaline', `${Math.ceil(b.damage)}s`));
    if (hasItem(p, 'scanner')) bl.push(statusIconHtml('scanner'));
    // Needs only show up when they matter.
    if (p.hunger < 30) bl.push(statusIconHtml('hunger', p.hunger <= 0 ? 'starving (slower)' : 'hungry'));
    if (p.energy < 25) bl.push(statusIconHtml('tired', p.energy <= 12 ? 'exhausted' : 'tired'));
    setHtml(this.buffs, bl.join(''));

    // Weapon / vehicle.
    const v = sim.playerVehicle;
    const wpn = WEAPONS[p.weapon];
    if (v) {
      const kmh = Math.round(Math.abs(forwardSpeed(v)) * 3.6);
      const hot = sim.hotVehicles.has(v.id) ? '<span class="hot">HOT</span>' : '';
      setHtml(this.speedo, `<div class="kmh">${kmh}<small>km/h</small><span class="gear">${v.gear < 0 ? 'R' : v.gear}</span>${hot}</div><div class="vname">${v.spec.label}</div>
        <div class="vbar"><div style="width:${(v.health / v.spec.maxHealth) * 100}%" class="vhp"></div></div>
        <div class="vbar fuelbar"><div style="width:${v.fuel * 100}%" class="fuel ${v.fuel < 0.15 ? 'low' : ''}"></div></div>`);
      this.speedo.style.display = 'block';
      this.weapon.style.display = 'none';
    } else {
      this.speedo.style.display = 'none';
      this.weapon.style.display = 'block';
      const owned = p.slots.map((g, k) => (g >= 0 ? `<span class="${g === p.weapon ? 'sel' : ''}">${k + 1}</span>` : p.keyItems[k] ? `<span class="itm">${k + 1}</span>` : '')).join('');
      // Rounds in the magazine / unlimited reserve, and a thin line while reloading.
      const cap = magCapacity(wpn.id);
      const prog = reloadProgress(p);
      const ammo = cap > 0 ? ` <span class="wammo">${p.mags[p.weapon]} / ∞</span>` : '';
      const reload = prog >= 0 ? `<div class="wreload"><div style="width:${Math.round(prog * 50) * 2}%"></div></div>` : '';
      setHtml(this.weapon, `<div class="wname">${sim.throws.hudLabel() ?? wpn.label}${sim.throws.ready ? '' : ammo}</div>${reload}<div class="wslots">${owned}</div>`);
    }
    this.crosshair.style.display = !v && !sim.death && !wpn.melee ? 'block' : 'none';
    this.crosshair.classList.toggle('scope', wpn.zoom > 2);
    // A wounded arm (player.armHurt) can't hold the sights still: the crosshair wavers (the sim's own
    // spread does the rest). Smooth layered sines, more while aiming; whole pixels, only on change.
    const arm = v || sim.death ? 0 : p.armHurt ?? 0;
    this.swayT += dt;
    let sway = '';
    if (arm > 0.02) {
      const a = arm * (p.aimTimer > 0 ? 7 : 4);
      const t = this.swayT;
      const sx = Math.round((Math.sin(t * 2.3) * 0.6 + Math.sin(t * 5.7 + 1.3) * 0.3 + Math.sin(t * 11.1) * 0.1) * a);
      const sy = Math.round((Math.sin(t * 1.9 + 0.7) * 0.6 + Math.sin(t * 6.3) * 0.3 + Math.sin(t * 12.7 + 2) * 0.1) * a);
      if (sx || sy) sway = `translate(${sx}px, ${sy}px)`;
    }
    if (sway !== this.swayCss) {
      this.swayCss = sway;
      this.crosshair.style.transform = sway;
    }

    this.armedTime = sim.gunDrawn() ? this.armedTime + dt : 0;
    // One line for the current job (or activity: a contract, an order...), nothing more.
    // With no job on: one line on how the police hunt stands, when it matters.
    const st = sim.wanted.stars;
    const hunt = st >= 5 && !sim.liveFix ? 'The whole city is looking for you. Lie low.'
      : st > 0 && sim.anonymous ? "Police are searching, but they don't know what you look like. Keep your gun away."
      : '';
    // Early on: how to get your gun out (you start holstered).
    const gunKey = p.slots.findIndex((g) => g >= 0 && !WEAPONS[g].melee);
    const drawHint = !v && sim.time < 40 && wpn.melee && gunKey >= 0 && !sim.death ? `Your ${WEAPONS[p.slots[gunKey]].label.toLowerCase()} is holstered: ${document.body.classList.contains('touch') ? 'tap the weapon button' : `press ${gunKey + 1} or Q`} to draw it` : '';
    const line = sim.objectiveLine() || hunt || drawHint;
    setText(this.objective, line);
    this.objective.style.display = line ? 'block' : 'none';
    // One subtitle line for conversations.
    const sp = this.subtitles ? sim.speech : null;
    this.subtitle.style.display = sp ? 'block' : 'none';
    if (sp) {
      setHtml(this.subtitle, `${sp.you ? `<div class="you">You: ${esc(sp.you)}</div>` : ''}<div><b>${esc(sp.name)}:</b> ${esc(sp.text)}</div>`);
      this.subtitle.style.opacity = String(Math.min(1, sp.t * 2));
    }
    // Context prompt.
    const promptHtml = rebindPrompt(this.promptText());
    setHtml(this.prompt, promptHtml);
    this.prompt.style.display = promptHtml ? 'block' : 'none';

    // Gun locker.
    if (sim.lockerOpen) {
      const keys = p.slots.map((g, k) => `<div class="item ${g >= 0 ? 'owned' : ''}"><b>${k + 1}</b> ${g >= 0 ? WEAPONS[g].label : '-'}<span>${g >= 0 ? 'ON KEY' : ''}</span></div>`).join('');
      const kept = p.locker.map((g, i) => `<div class="item ${i === sim.lockerPick ? 'owned' : ''}" data-locker="${i}"><b>${i === sim.lockerPick ? '&gt;' : ''}</b>${WEAPONS[g].label}<span>${i === sim.lockerPick ? 'PICKED' : 'IN LOCKER'}</span></div>`).join('')
        || '<div class="item"><b></b>Locker empty. Guns you buy end up on a free key, or here.</div>';
      // Touch: a row opens the inventory screen on the locker (everything in it, tap-tap), the locker's guns come
      // first (nine key rows pushed them out of the short panel), and the pager names taps.
      const touch = document.body.classList.contains('touch');
      const open = touch ? '<div class="item inv-open" data-inv="1"><b>▣</b> Open the locker: guns and items<span>TAP</span></div>' : '';
      const pager = touch
        ? `Tap a gun in the locker, then tap a key to put it there${sim.lockerPick < 0 ? " · nothing picked: tap a key to put its gun away" : ''}`
        : `Q pick a gun · number key: put it on that key${sim.lockerPick < 0 ? " / put that key's gun away" : ''} · <kbd>I</kbd> everything in it`;
      setHtml(this.shop, `<div class="shop-title">Your gun locker</div>${open}${touch ? kept + keys : keys + kept}<div class="pager${touch ? ' note' : ''}">${pager}</div>`);
      this.shop.style.display = 'block';
    } else if (sim.inShopMenu()) {
      const { entries, page, pages } = sim.shopPageEntries();
      const l = sim.nearLocation!;
      setHtml(this.shop, `<div class="shop-title">${l.name}</div>${entries
        .map((e, i) => {
          const afford = e.sell || sim.cash >= e.price;
          return `<div class="item ${afford ? '' : 'poor'}"><b>${i + 1}</b> ${e.label}<span>${e.sell ? '+' : ''}$${e.price.toLocaleString()}</span><em>${e.detail}</em></div>`;
        })
        .join('')}${pages > 1 ? `<div class="pager">Q · page ${page + 1}/${pages}</div>` : ''}${sim.wanted.stars > 0 ? '<div class="warn">Closed to wanted customers</div>' : ''}`);
      this.shop.style.display = 'block';
    } else this.shop.style.display = 'none';

    // District toast.
    const dist = sim.city.districtAt(sim.px, sim.pz).name;
    if (dist !== this.lastDistrict) {
      this.lastDistrict = dist;
      setText(this.district, dist);
      this.district.classList.remove('show');
      void this.district.offsetWidth;
      this.district.classList.add('show');
    }

    this.feedback.update(cameraYaw, dt);
    this.minimap.draw(cameraYaw);
    this.fullMap.draw();
    this.drawIcons();
    this.drawTankReticle();
  }

  private promptText(): string {
    const sim = this.sim;
    if (sim.death) return '';
    const key = (k: string) => `<kbd>${k}</kbd>`;
    const armed = !WEAPONS[sim.player.weapon].melee;
    // Something didn't fit (too heavy to pick up, buy or keep): says so for a moment.
    if (sim.invNote && sim.invNote.until > sim.time) return sim.invNote.text;
    const ts = sim.trafficStop;
    if (ts) return ts.phase === 'signal' ? `Police are pulling you over: ${ts.reason}. Stop and wait - or run.` : 'Wait while the officer writes you up...';
    const burning = sim.playerVehicle;
    if (burning && burning.alive && burning.burning > 0) return `Your car is on fire! ${key('F')} get out before it goes up`;
    if (sim.metro) return `On the metro to ${sim.metroStations[sim.metro.to].name}… ${Math.ceil(sim.metro.t)}s`;
    const ms = sim.mode.mode === 'onFoot' && !sim.gunDrawn() ? sim.metroNear() : null;
    if (ms) return `${key('F')} Metro to ${sim.nextStation(ms).name} ($3)`;
    if (sim.climbing) return sim.climbing.up ? 'Climbing…' : 'Climbing down…';
    if (sim.nearLadder) return `Hold ${key('E')} to climb ${sim.nearLadder.up ? 'the fire escape' : 'down'}`;
    if (sim.riding) return `Riding the ${sim.riding.kind === 'bus' ? 'bus' : 'cable car'} · ${key('F')} get off when it stops`;
    if (sim.mode.mode === 'onFoot' && !sim.gunDrawn()) {
      const tn = sim.transitNear();
      if (tn) return `${key('F')} Board the ${tn.kind === 'bus' ? 'bus ($3)' : 'cable car ($8)'}`;
    }
    const mc = sim.nearMachine;
    if (mc && sim.mode.mode === 'onFoot') {
      const label = MACHINE_LABEL[mc.kind];
      return sim.machineProgress > 0 && sim.machineProgress < 1 ? `${label}…` : `Hold ${key('E')}: ${label}`;
    }
    const sv = sim.nearService;
    if (sv) return sv.progress > 0 ? `${sv.label}… ${Math.round(sv.progress * 100)}%` : `Hold ${key('E')}: ${sv.label}${sv.price > 0 ? ` ($${sv.price})` : ''}`;
    if (sim.hotwire) return `Hot-wiring… ${Math.round((sim.hotwire.t / sim.hotwire.need) * 100)}%`;
    if (sim.nearPump) return `Hold ${key('E')} to fill up · ${key('F')} Exit`;
    // An activity's prompt (a handler, a garage door...): keys in [brackets].
    const ap = sim.activityPrompt();
    if (ap) return ap.replace(/\[([^\]]+)\]/g, (_m, k: string) => key(k));
    if (sim.mode.mode === 'driving' && sim.playerVehicle?.spec.kind === 'tank') return `${key('Click')} Fire the main gun · ${key('F')} Exit`;
    if (sim.mode.mode === 'driving') return speed(sim.playerVehicle!) < 18 ? `${key('F')} Exit` : '';
    if (sim.mode.mode !== 'onFoot') return '';
    const l = sim.nearLocation;
    if (l && (l.kind === 'gunstore' || l.kind === 'dealership') && !sim.isOpen(l.kind)) return `${l.name} is closed. Opens at ${sim.opensAt(l.kind)}.`;
    if (sim.robbing) return `Robbing… ${Math.round(sim.robbing.progress * 100)}% — keep holding ${key('E')}`;
    if (l && armed && (l.kind === 'store' || l.kind === 'bank')) {
      if (l.cooldown > 0) return `${l.name}: cleaned out (${Math.ceil(l.cooldown)}s)`;
      return `Hold ${key('E')} to rob ${l.name}${l.kind === 'bank' ? ' — trips the silent alarm!' : ''}`;
    }
    if (sim.nearLocker() && !sim.lockerOpen) return `${key('T')} Open your gun locker`;
    if (l && sim.sellsHere(l) && !sim.shopOpen) return `${key('T')} Talk to the clerk to shop`;
    const fsh = sim.fishing;
    if (fsh) return fsh.phase === 'bite' ? `Bite! ${key('E')} strike` : fsh.phase === 'wait' ? `Waiting for a bite… ${key('E')} reel in` : 'Casting…';
    if (hasItem(sim.player, 'rod') && !armed && !l && !sim.nearLoot && sim.fishableWater()) return `Hold ${key('E')} to cast${countOf(sim.player.pack, 'worms') + countOf(sim.player.pack, 'lures') === 0 ? ' (no bait)' : ''}`;
    const tt = sim.talkTarget;
    if (tt && !sim.nearLoot && !sim.nearLocation) return `${key('T')} Talk · ${key('G')} Provoke`;
    if (sim.nearBed) return `Hold ${key('E')} to sleep (8 hours, saves the game)`;
    const t = sim.nearLoot;
    if (t) {
      if (t.cooldown > 0) return t.kind === 'safe' ? 'Safe: empty' : 'Register: empty';
      return `Hold ${key('E')} to ${t.kind === 'safe' ? 'crack the safe' : 'empty the register'}${t.progress > 0 ? ` ${Math.round(t.progress * 100)}%` : ''}`;
    }
    if (sim.muggingTarget) return `Hands up! Keep your gun on them… ${Math.round(sim.muggingTarget.mugged * 100)}%`;
    const v = sim.enterHint;
    if (v) return `${key('F')} ${v.driver === 'npc' || v.driver === 'police' ? 'Jack' : 'Enter'} ${v.spec.label}`;
    if (armed && this.armedTime < 6) return `Gun out: people notice. Point it at someone close to mug them · ${document.body.classList.contains('touch') ? 'hold the weapon button to' : key('1')} holster`;
    return '';
  }

  /**
   * At a tank's wheel: a reticle on the spot the sim says the shell will go off (sim.tankAim), dimmed
   * when the shot would fly on out of range, with a ring that fills as the gun reloads. Whole pixels,
   * style only touched on change.
   */
  private drawTankReticle(): void {
    const a = this.sim.tankAim;
    const s = a ? this.projector.project(a.x, a.y, a.z) : null;
    let css = 'none';
    if (a && s) css = `${Math.round(s.x)}|${Math.round(s.y)}|${Math.round(a.reload * 20)}|${a.hits ? 1 : 0}`;
    if (css === this.tankRetCss) return;
    this.tankRetCss = css;
    const r = this.tankRet;
    if (!a || !s) {
      r.style.display = 'none';
      return;
    }
    r.style.display = 'block';
    r.style.transform = `translate(${Math.round(s.x)}px, ${Math.round(s.y)}px)`;
    r.style.setProperty('--reload', `${Math.round(a.reload * 20) * 5}%`);
    r.classList.toggle('ready', a.reload >= 1);
    r.classList.toggle('far', !a.hits);
  }

  private cornerBoxes(): DOMRect[] {
    const out: DOMRect[] = [];
    for (const e of [this.weapon.parentElement, this.bottomLeft]) {
      if (!e) continue;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push(r);
    }
    return out;
  }

  /** Eye / phone icons over witnesses' heads. */
  private drawIcons(): void {
    const sim = this.sim;
    let n = 0;
    // The corner boxes (weapon / speedo, minimap and bars): an icon over a head that lands on one is
    // lifted to sit just above it, never drawn over the text (read once a frame, only with witnesses).
    let boxes: DOMRect[] | null = null;
    for (const [id, w] of sim.detection.witnesses) {
      const p = sim.peds.find((q) => q.id === id);
      if (!p) continue;
      const s = this.projector.project(p.x, p.y + 2.4, p.z);
      if (!s) continue;
      boxes ??= this.cornerBoxes();
      s.y = iconClear(s.x, s.y, boxes);
      let icon = this.iconPool[n];
      if (!icon) {
        icon = el('div', 'wicon', this.icons);
        this.iconPool.push(icon);
      }
      n++;
      icon.style.display = 'flex';
      icon.style.transform = `translate(${s.x - 16}px, ${s.y - 16}px)`;
      if (w.state !== 'calling') {
        // Staring at you, or (fleeing) knows who you are and is getting away before calling.
        icon.className = 'wicon noticing';
        icon.style.setProperty('--fill', `${Math.round(w.awareness * 100)}%`);
        icon.textContent = '👁';
      } else {
        icon.className = 'wicon calling';
        icon.style.setProperty('--fill', `${Math.round((1 - w.callTimer / w.callDuration) * 100)}%`);
        icon.textContent = '📞';
      }
    }
    for (let i = n; i < this.iconPool.length; i++) this.iconPool[i].style.display = 'none';
  }
}

/** An icon (32 px, centred on x, y) that would sit on one of these boxes is moved up to just above it. */
export function iconClear(x: number, y: number, boxes: readonly { left: number; right: number; top: number; bottom: number }[]): number {
  const R = 16;
  for (const b of boxes) {
    if (x + R > b.left && x - R < b.right && y + R > b.top && y - R < b.bottom) return b.top - R - 4;
  }
  return y;
}

function esc(t: string): string {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Prompts name the default keys (<kbd>F</kbd>); with keys rebound they show the key you press now. */
export function rebindPrompt(html: string): string {
  const b = activeKeys.b;
  if (!html || !Object.keys(b).length) return html;
  return html.replace(/<kbd>([^<]+)<\/kbd>/g, (_m, k: string) => `<kbd>${promptKey(b, k)}</kbd>`);
}
