/**
 * Guide (first on the home screen): how and where to do everything (guide.ts). ↑↓ pick, Enter (or →) opens
 * an entry; in an entry ↑↓ picks one of the nearest places and Enter sets (or clears) the waypoint on it;
 * ← / ⌫ back to the list.
 */
import { distanceText, GUIDE_GROUPS, guideList, nearestPlaces, type GuideEntry, type NearPlace } from '../guide';
import { esc, empty, rowHtml, type PhoneApp, type PhoneCtx, type PhoneNav } from './app';

export class GuideApp implements PhoneApp {
  /** The entry open (null: the list), and its nearest places (refreshed every second). */
  private open: GuideEntry | null = null;
  private places: NearPlace[] = [];
  private near = new Map<string, NearPlace | null>();
  private at = -Infinity;

  constructor(private readonly ctx: PhoneCtx) {}

  enter(): void {
    this.open = null;
    this.at = -Infinity;
  }

  rows(): number {
    return this.open ? this.places.length : guideList().length;
  }

  /** Is this place the one being tracked? */
  private tracking(e: GuideEntry, p: NearPlace): boolean {
    const w = this.ctx.sim.waypoint;
    if (!w) return false;
    // An activity's place (a heist, a den...) moves with its steps: the ref says it; else the same place.
    return p.ref ? w.ref === p.ref : w.ref === `guide:${e.id}` && w.label === p.label;
  }

  key(nav: PhoneNav, k: string): boolean {
    const list = guideList();
    const sim = this.ctx.sim;
    if (this.open) {
      if (k === 'Backspace' || k === 'ArrowLeft') {
        nav.sel = Math.max(0, list.indexOf(this.open));
        this.open = null;
        return true;
      }
      const p = this.places[nav.sel];
      if (k === 'Enter' && p) {
        // The waypoint is UI state (simulation.ts track / clearWaypoint): set straight away, like the map does.
        const e = this.open;
        if (this.tracking(e, p)) sim.clearWaypoint();
        else {
          sim.clearWaypoint();
          sim.track(p.ref ?? `guide:${e.id}`, p.x, p.z, p.label);
        }
        return true;
      }
      return false;
    }
    if (k === 'Enter' || k === 'ArrowRight') {
      this.open = list[nav.sel] ?? null;
      this.at = -Infinity;
      nav.sel = 0;
      return true;
    }
    return false;
  }

  render(nav: PhoneNav, now: number): string {
    const sim = this.ctx.sim;
    if (now - this.at > 1) {
      this.at = now;
      if (this.open) this.places = nearestPlaces(this.open, sim);
      else for (const e of guideList()) this.near.set(e.id, nearestPlaces(e, sim, sim.px, sim.pz, 1)[0] ?? null);
    }
    const e = this.open;
    if (e) {
      const places = this.places
        .map((p, i) => {
          const on = this.tracking(e, p);
          const trail = i === nav.sel ? (on ? 'Enter: stop tracking' : 'Enter: track') : '';
          return rowHtml({ i, sel: i === nav.sel, tag: `${distanceText(p.dist)}${p.note ? ` · ${p.note}` : ''}`, badge: on ? 'TRACKING ✓' : undefined, title: p.label, trail, cls: on ? 'tracking' : '' });
        })
        .join('');
      const where = e.noPlace
        ? `<div class="ph-group">Where</div><div class="ph-where">${esc(e.noPlace)}</div>`
        : places ? `<div class="ph-group">Nearest</div><div class="ph-list">${places}</div>` : empty('None in this city.');
      return `<div class="ph-h">${esc(e.title)}</div><div class="ph-how">${e.how.map((l) => `<p>${esc(l)}</p>`).join('')}</div>${where}`;
    }
    let html = '<p class="ph-sub">How and where to do everything. Pick one for the nearest place and a waypoint.</p><div class="ph-list">';
    let group = '';
    guideList().forEach((x, i) => {
      if (x.group !== group) {
        group = x.group;
        html += `<div class="ph-group">${esc(GUIDE_GROUPS.find(([g]) => g === group)?.[1] ?? '')}</div>`;
      }
      const near = this.near.get(x.id);
      html += rowHtml({ i, sel: i === nav.sel, title: x.title, trail: near ? distanceText(near.dist) : '', cls: 'ph-slim' });
    });
    return `${html}</div>`;
  }

  hints(): ReturnType<PhoneApp['hints']> {
    return this.open
      ? [{ keys: ['↑↓'], label: 'Place' }, { keys: ['Enter'], label: 'Waypoint' }, { keys: ['⌫'], label: 'Back' }]
      : [{ keys: ['↑↓'], label: 'Choose' }, { keys: ['Enter'], label: 'Open' }, { keys: ['⌫'], label: 'Home' }];
  }
}
