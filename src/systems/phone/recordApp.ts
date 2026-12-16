/**
 * Record: your criminal record (police threat level = your reputation, arrests, deaths, charges known /
 * unsolved) and Stats (cash, robberies, muggings, safes, cars jacked, kills, highest wanted).
 */
import { recordRows, threatLevel, threatScore, THREAT_TIERS } from '../record';
import { empty, esc, type PhoneApp, type PhoneCtx, type PhoneNav } from './app';
import type { Hint } from '../../ui/components';

export class RecordApp implements PhoneApp {
  constructor(private readonly ctx: PhoneCtx) {}

  rows(nav: PhoneNav): number {
    return nav.tab === 'record' ? recordRows(this.ctx.sim.record).length : 0;
  }

  render(nav: PhoneNav): string {
    const sim = this.ctx.sim;
    if (nav.tab === 'stats') {
      const s = sim.stats;
      const rows: [string, string | number][] = [
        ['Cash', `$${sim.cash.toLocaleString()}`], ['In the bank', `$${sim.bank.toLocaleString()}`], ['Robberies', s.robberies], ['People mugged', s.mugged],
        ['Safes cracked', s.safes], ['Cars jacked', s.carsJacked], ['Kills', s.kills], ['Highest wanted', `${s.maxStars} ${s.maxStars === 1 ? 'star' : 'stars'}`],
      ];
      return `<div class="ph-table">${rows.map(([a, b]) => `<div class="ph-tr two"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('')}</div>`;
    }
    const r = sim.record;
    const lvl = threatLevel(r);
    const score = threatScore(r);
    const next = THREAT_TIERS[lvl + 1];
    const pct = next ? Math.min(100, ((score - THREAT_TIERS[lvl].min) / (next.min - THREAT_TIERS[lvl].min)) * 100) : 100;
    const rows = recordRows(r);
    return `<div class="ph-stat"><small>Reputation</small><b class="ph-threat t${lvl}">${esc(THREAT_TIERS[lvl].name)}</b></div>
      <div class="ph-meter"><div style="width:${pct.toFixed(0)}%"></div></div>
      <p class="ph-sub">Police threat level ${lvl}/5 · arrests ${r.arrests} · deaths ${r.deaths}</p>
      <div class="ph-table"><div class="ph-tr ph-th"><span>Charge</span><b>Known</b><i>Unsolved</i></div>
      ${rows.length ? rows.map((x, i) => `<div class="ph-tr${i === nav.sel ? ' is-selected' : ''}" data-i="${i}"><span>${esc(x.charge)}</span><b>${x.known}x</b><i>${x.unsolved}x</i></div>`).join('') : empty('Spotless. For now.')}</div>`;
  }

  hints(nav: PhoneNav): Hint[] {
    return [...(nav.tab === 'record' ? [{ keys: ['↑↓'], label: 'Scroll' }] : []), { keys: ['←→'], label: 'Tabs' }, { keys: ['⌫'], label: 'Home' }];
  }
}
