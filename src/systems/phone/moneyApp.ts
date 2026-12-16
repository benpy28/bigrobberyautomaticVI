/**
 * Money: Bank (balance, cash on you, deposit / withdraw: transfers need an ATM, inside any store or the
 * bank) and Homes (flats for sale and yours, with their garage spaces: Enter buys).
 */
import { BANK_ROWS } from './apps';
import { empty, listHints, rowHtml, type PhoneApp, type PhoneCtx, type PhoneNav } from './app';
import type { Hint } from '../../ui/components';

export class MoneyApp implements PhoneApp {
  constructor(private readonly ctx: PhoneCtx) {}

  rows(nav: PhoneNav): number {
    return nav.tab === 'bank' ? BANK_ROWS.length : this.ctx.sim.homeListings().length;
  }

  key(nav: PhoneNav, k: string): boolean {
    if (k !== 'Enter') return false;
    if (nav.tab === 'bank') {
      const r = BANK_ROWS[nav.sel];
      if (r) this.ctx.act({ type: 'bank', amount: r.amount });
      return true;
    }
    const l = this.ctx.sim.homeListings()[nav.sel];
    if (l) this.ctx.act({ type: 'service', id: `buyHome:${l.building}` });
    return true;
  }

  render(nav: PhoneNav): string {
    const sim = this.ctx.sim;
    if (nav.tab === 'bank') {
      const atm = sim.atATM();
      return `<div class="ph-stat"><small>Balance</small><b class="money">$${sim.bank.toLocaleString()}</b></div>
        <p class="ph-sub">Cash on you: <b>$${sim.cash.toLocaleString()}</b>. Money in the bank is safe if you're arrested or killed.</p>
        <div class="ph-note ${atm ? 'ok' : ''}">${atm ? 'At an ATM ✓' : 'Transfers need an ATM: any store or the bank'}</div>
        <div class="ph-list">${BANK_ROWS.map((r, i) => rowHtml({ i, sel: i === nav.sel, title: r.label, cls: `ph-slim${atm ? '' : ' is-off'}` })).join('')}</div>`;
    }
    const ls = sim.homeListings();
    return `<p class="ph-sub">Sleep in your own bed to rest, heal and save. Bigger homes have more garage spaces.</p><div class="ph-list">${ls
      .map((l, i) => {
        const own = sim.homes.has(l.building);
        return rowHtml({ i, sel: i === nav.sel, tag: own ? 'YOURS' : 'FOR SALE', title: l.name, detail: `${l.district}. Garage for ${l.spaces} ${l.spaces > 1 ? 'cars' : 'car'}`, trail: own ? 'Yours' : `$${l.price.toLocaleString()}`, cls: own ? 'owned' : '' });
      })
      .join('') || empty('Nothing for sale.')}</div>`;
  }

  hints(nav: PhoneNav): Hint[] {
    return listHints(nav.tab === 'bank' ? 'Transfer' : 'Buy', [{ keys: ['←→'], label: 'Tabs' }]);
  }
}
