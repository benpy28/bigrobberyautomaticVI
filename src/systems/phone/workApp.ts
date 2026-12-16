/**
 * Work: Gigs (legal jobs and the odd shady run: Enter takes one, X cancels the one under way), Contacts
 * (contracts, the fence, car orders, chop shops, race meets, contract dens: sim.contactRows) and Plans
 * (cased heist targets and their prep: sim.planRows). A Contacts / Plans row sends `act:<verb>:<what>`
 * (simulation.ts activityAction); the row being tracked sits on top with its badge, and Enter on it stops
 * tracking.
 */
import { gigTag, pinTracked, rowVerb } from './apps';
import { empty, esc, listHints, rowHtml, type PhoneApp, type PhoneCtx, type PhoneNav } from './app';
import type { Hint } from '../../ui/components';

export class WorkApp implements PhoneApp {
  constructor(private readonly ctx: PhoneCtx) {}

  private activity(tab: string) {
    const sim = this.ctx.sim;
    return pinTracked(tab === 'plans' ? sim.planRows() : sim.contactRows(), sim.waypoint?.ref);
  }

  rows(nav: PhoneNav): number {
    if (nav.tab === 'gigs') return this.ctx.sim.activeJob ? 0 : this.ctx.sim.jobOffers.length;
    return this.activity(nav.tab).length;
  }

  key(nav: PhoneNav, k: string): boolean {
    const sim = this.ctx.sim;
    if (nav.tab === 'gigs') {
      if (k === 'Enter' && !sim.activeJob && sim.jobOffers.length > 0) this.ctx.act({ type: 'acceptJob', index: nav.sel });
      else if (k === 'KeyX' && sim.activeJob) this.ctx.act({ type: 'cancelJob' });
      else return false;
      return true;
    }
    const r = this.activity(nav.tab)[nav.sel];
    if (k === 'Enter' && r?.action) {
      this.ctx.act({ type: 'service', id: `act:${r.action}` });
      return true;
    }
    return false;
  }

  render(nav: PhoneNav): string {
    const sim = this.ctx.sim;
    if (nav.tab === 'gigs') {
      const j = sim.activeJob;
      const active = j
        ? `<div class="ph-row ph-active"><div class="ph-tag"><span class="ph-badge">IN PROGRESS</span>${esc(gigTag(j.kind))}</div><div class="ph-row-main"><b>${esc(j.title)}</b></div><p>${esc(sim.jobMarker()?.label ?? '')}</p><button type="button" class="ui-btn danger ph-touch" data-k="KeyX">Cancel the job</button></div>`
        : '';
      const list = sim.jobOffers
        .map((o, i) => rowHtml({ i, sel: !j && i === nav.sel, tag: gigTag(o.kind), title: o.title, detail: o.desc, trail: `$${o.pay.toLocaleString()}`, cls: `${o.kind === 'smuggle' ? 'shady' : ''}${j ? ' is-disabled' : ''}` }))
        .join('');
      return `${active}<div class="ph-list">${list || empty('No offers right now.')}</div>`;
    }
    const plans = nav.tab === 'plans';
    const rows = this.activity(nav.tab);
    const html = rows
      .map((r, i) => rowHtml({
        i, sel: i === nav.sel, tag: r.tag, badge: r.tracked ? 'TRACKING ✓' : undefined, title: r.title, detail: r.detail,
        trail: i === nav.sel ? rowVerb(r.action, r.tracked) : '', cls: `${r.shady ? 'shady' : ''}${r.tracked ? ' tracking' : ''}`,
      }))
      .join('');
    return `<div class="ph-list">${html || empty(plans ? 'Nothing planned. Case a place first (the Guide says how).' : 'Nobody to call.')}</div>`;
  }

  hints(nav: PhoneNav): Hint[] {
    const tabs: Hint = { keys: ['←→'], label: 'Tabs' };
    if (nav.tab === 'gigs') return this.ctx.sim.activeJob ? [{ keys: ['KeyX'], label: 'Cancel job' }, tabs, { keys: ['⌫'], label: 'Home' }] : listHints('Accept', [tabs]);
    const r = this.activity(nav.tab)[nav.sel];
    return listHints(r?.action ? rowVerb(r.action, r.tracked).replace('Enter: ', '').replace(/^./, (c) => c.toUpperCase()) : null, [tabs]);
  }
}
