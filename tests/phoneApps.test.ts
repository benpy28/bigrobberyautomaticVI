import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import type { PlayerAction } from '../src/core/input';
import {
  appDef, BANK_ROWS, homeMove, OLD_APP_HOME, PHONE_APPS, phonePath, phonePathsIn, pinTracked, rowVerb, tabStep, type OldApp,
} from '../src/systems/phone/apps';
import type { PhoneCtx, PhoneNav } from '../src/systems/phone/app';
import { WorkApp } from '../src/systems/phone/workApp';
import { MoneyApp } from '../src/systems/phone/moneyApp';
import { RecordApp } from '../src/systems/phone/recordApp';
import { NewsApp } from '../src/systems/phone/newsApp';
import { GuideApp } from '../src/systems/phone/guideApp';
import { ICONS } from '../src/ui/icons';
import { GUIDE } from '../src/systems/guide';

// Source files as text (no Node types in this project).
const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as {
  readFileSync(p: URL, e: string): string;
  readdirSync(p: URL, o: { recursive: true }): string[];
};
const srcDir = new URL('../src/', import.meta.url);
const sources = fs.readdirSync(srcDir, { recursive: true }).filter((f) => f.endsWith('.ts')).map((f) => ({ f, text: fs.readFileSync(new URL(f, srcDir), 'utf8') }));
/** Lines that are code (string literals live there), not comments. */
const codeLines = (text: string) => text.split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l));

const OLD: OldApp[] = ['guide', 'news', 'jobs', 'contacts', 'plans', 'bank', 'homes', 'record', 'stats', 'bag', 'loopr', 'rail', 'settings'];

function ctxFor(sim: Simulation) {
  const acts: PlayerAction[] = [];
  const ctx: PhoneCtx = { sim, act: (a) => acts.push(a) };
  return { ctx, acts };
}

describe('phone apps: the registry', () => {
  it('six apps, the Guide first, each with an icon and at least one tab', () => {
    expect(PHONE_APPS.map((a) => a.name)).toEqual(['Guide', 'Work', 'Money', 'Record', 'News', 'Arcade']);
    for (const a of PHONE_APPS) {
      expect(a.tabs.length, a.id).toBeGreaterThan(0);
      expect(ICONS[a.icon], a.id).toBeTruthy();
      expect(new Set(a.tabs.map((t) => t.id)).size).toBe(a.tabs.length);
    }
    expect(appDef('work').tabs.map((t) => t.label)).toEqual(['Gigs', 'Contacts', 'Plans']);
    expect(appDef('money').tabs.map((t) => t.label)).toEqual(['Bank', 'Homes']);
    expect(appDef('record').tabs.map((t) => t.label)).toEqual(['Record', 'Stats']);
    expect(appDef('news').tabs.map((t) => t.label)).toEqual(['Headlines', 'Loopr']);
  });

  it('every one of the 13 old apps has a home, and every tab holds one of them', () => {
    expect(Object.keys(OLD_APP_HOME).sort()).toEqual([...OLD].sort());
    const used = new Set<string>();
    for (const old of OLD) {
      const h = OLD_APP_HOME[old];
      if ('outside' in h) {
        // Bag: the inventory screen (I / Tab, the touch bag button); Settings: the gear in the status bar.
        expect(['inventory', 'settings']).toContain(h.outside);
        continue;
      }
      expect(appDef(h.app).tabs.some((t) => t.id === h.tab), old).toBe(true);
      used.add(`${h.app}:${h.tab}`);
    }
    for (const a of PHONE_APPS) for (const t of a.tabs) expect(used.has(`${a.id}:${t.id}`), `${a.id}:${t.id}`).toBe(true);
  });

  it('paths name the app and the tab', () => {
    expect(phonePath('work', 'gigs')).toBe('Phone > Work > Gigs');
    expect(phonePath('money', 'homes', true)).toBe('Phone (P) > Money > Homes');
    expect(phonePath('guide', 'guide')).toBe('Phone > Guide');
    expect(phonePath('arcade')).toBe('Phone > Arcade');
    expect(() => phonePath('work', 'bank')).toThrow();
    expect(phonePathsIn('Track it: Phone > Work > Contacts.')).toEqual([{ path: 'Phone > Work > Contacts', ok: true }]);
    expect(phonePathsIn('Next: phone (P) > Work > Plans > buy a drill')[0].ok).toBe(true);
    expect(phonePathsIn('Phone > Jobs')[0].ok).toBe(false);
    expect(phonePathsIn('use Phone > Bank while standing')[0].ok).toBe(false);
    expect(phonePathsIn('Phone > Money > Gigs')[0].ok).toBe(false);
  });

  it('home screen: 2 columns, arrows clamp; tabs step, left from the first goes home', () => {
    expect(homeMove(0, 'ArrowRight')).toBe(1);
    expect(homeMove(0, 'ArrowDown')).toBe(2);
    expect(homeMove(0, 'ArrowLeft')).toBe(0);
    expect(homeMove(0, 'ArrowUp')).toBe(0);
    expect(homeMove(5, 'ArrowDown')).toBe(5);
    expect(homeMove(4, 'ArrowRight')).toBe(5);
    expect(tabStep('work', 'gigs', 1)).toBe('contacts');
    expect(tabStep('work', 'plans', 1)).toBe('plans');
    expect(tabStep('work', 'contacts', -1)).toBe('gigs');
    expect(tabStep('work', 'gigs', -1)).toBeNull();
    expect(tabStep('guide', 'guide', -1)).toBeNull();
  });

  it('rows: the tracked one on top, each keeps its own action; verbs', () => {
    const rows = [
      { tag: 'A', title: 'a', detail: '', action: 'call:fence', shady: true },
      { tag: 'B', title: 'b', detail: '', action: 'mark:chop:1', shady: true },
      { tag: 'C', title: 'c', detail: '', action: null, shady: false },
    ];
    const pinned = pinTracked(rows, 'chop:1');
    expect(pinned.map((r) => r.action)).toEqual(['mark:chop:1', 'call:fence', null]);
    expect(pinned[0].tracked).toBe(true);
    expect(pinTracked(rows, null).map((r) => r.title)).toEqual(['a', 'b', 'c']);
    expect(rowVerb('mark:den:0', false)).toBe('Enter: track it');
    expect(rowVerb('mark:den:0', true)).toBe('Enter: stop tracking');
    expect(rowVerb('drop:contract', false)).toBe('Enter: give it up');
    expect(rowVerb('buy:drill', false)).toBe('Enter: buy');
    expect(rowVerb('getaway:sports', false)).toBe('Enter: buy');
    expect(rowVerb('call:fence', false)).toBe('Enter: call');
    expect(rowVerb(null, false)).toBe('');
  });

  it('bank rows: three deposits, three withdrawals', () => {
    expect(BANK_ROWS.map((r) => r.amount)).toEqual([100, 1000, 10000, -100, -1000, -10000]);
    expect(BANK_ROWS[2].label).toBe('Deposit $10,000');
    expect(BANK_ROWS[5].label).toBe('Withdraw $10,000');
  });
});

describe('phone apps: every old function is still reachable', () => {
  const nav = (tab: string, sel = 0): PhoneNav => ({ tab, sel });

  it('Work > Gigs: offers listed, Enter accepts, X cancels the one under way', () => {
    const sim = new Simulation(3);
    const { ctx, acts } = ctxFor(sim);
    const work = new WorkApp(ctx);
    sim.jobOffers = [{ id: 1, kind: 'courier', title: 'Courier run', desc: 'Package', pay: 120, pickup: { x: 0, z: 0 }, dropoff: { x: 10, z: 0 }, timeLimit: 60 } as never];
    expect(work.render(nav('gigs'))).toContain('Courier run');
    expect(work.rows(nav('gigs'))).toBe(1);
    work.key(nav('gigs'), 'Enter');
    expect(acts).toEqual([{ type: 'acceptJob', index: 0 }]);
    sim.activeJob = { kind: 'courier', title: 'Courier run', stage: 'pickup', pickup: { x: 0, z: 0 }, dropoff: { x: 10, z: 0 }, timeLimit: 0 } as never;
    expect(work.render(nav('gigs'))).toContain('IN PROGRESS');
    work.key(nav('gigs'), 'KeyX');
    expect(acts[1]).toEqual({ type: 'cancelJob' });
  });

  it('Work > Contacts and Plans: every row shown, Enter sends act:<verb>:<what>, the tracked row says so', () => {
    const sim = new Simulation(3);
    const { ctx, acts } = ctxFor(sim);
    const work = new WorkApp(ctx);
    const contacts = sim.contactRows();
    expect(contacts.length).toBeGreaterThan(3);
    expect(work.rows(nav('contacts'))).toBe(contacts.length);
    const html = work.render(nav('contacts'));
    for (const r of contacts) expect(html).toContain(r.title.replace(/&/g, '&amp;'));
    // the fence's call, a chop shop, a race meet, a den
    const verbs = new Set(contacts.map((r) => r.action?.split(':')[0]));
    expect([...verbs]).toEqual(expect.arrayContaining(['call', 'mark']));
    contacts.forEach((_, i) => work.key(nav('contacts', i), 'Enter'));
    expect(acts.map((a) => (a.type === 'service' ? a.id : ''))).toEqual(contacts.filter((r) => r.action).map((r) => `act:${r.action}`));
    // Track a chop shop: it moves to the top with its badge and "Enter: stop tracking".
    const chop = contacts.findIndex((r) => r.action === 'mark:chop:0');
    expect(chop).toBeGreaterThan(0);
    sim.track('chop:0', 0, 0, 'x');
    const pinned = work.render(nav('contacts', 0));
    expect(pinned).toContain('TRACKING ✓');
    expect(pinned).toContain('Enter: stop tracking');
    expect(pinned.indexOf('TRACKING ✓')).toBeLessThan(pinned.indexOf(contacts[0].title));
    // Plans: a cased target and its prep to buy.
    const t = sim.heists.targets[0];
    sim.heists.cased.add(t.kind);
    const plans = sim.planRows();
    expect(plans.length).toBeGreaterThan(0);
    expect(work.rows(nav('plans'))).toBe(plans.length);
    const ph = work.render(nav('plans'));
    for (const r of plans) expect(ph).toContain(r.title.replace(/&/g, '&amp;'));
    const n = acts.length;
    work.key(nav('plans', plans.length - 1), 'Enter');
    expect(acts.length).toBe(n + 1);
  });

  it('Money: bank transfers (and the ATM note), homes for sale (Enter buys)', () => {
    const sim = new Simulation(3);
    const { ctx, acts } = ctxFor(sim);
    const money = new MoneyApp(ctx);
    const bank = money.render(nav('bank'));
    expect(bank).toContain('Balance');
    expect(bank).toMatch(/Transfers need an ATM|At an ATM/);
    for (const r of BANK_ROWS) expect(bank).toContain(r.label);
    money.key(nav('bank', 4), 'Enter');
    expect(acts[0]).toEqual({ type: 'bank', amount: -1000 });
    const ls = sim.homeListings();
    expect(ls.length).toBeGreaterThan(0);
    expect(money.render(nav('homes'))).toContain('FOR SALE');
    money.key(nav('homes', 0), 'Enter');
    expect(acts[1]).toEqual({ type: 'service', id: `buyHome:${ls[0].building}` });
  });

  it('Record: the record (with the reputation the News app used to show) and the stats', () => {
    const sim = new Simulation(3);
    const rec = new RecordApp(ctxFor(sim).ctx);
    const r = rec.render(nav('record'));
    expect(r).toContain('Reputation');
    expect(r).toContain('Clean record');
    expect(r).toContain('Police threat level 0/5');
    const s = rec.render(nav('stats'));
    for (const k of ['Cash', 'Robberies', 'People mugged', 'Safes cracked', 'Cars jacked', 'Kills', 'Highest wanted']) expect(s).toContain(k);
  });

  it('News: headlines, and the Loopr feed scrolls and likes', () => {
    const sim = new Simulation(3);
    const news = new NewsApp(ctxFor(sim).ctx);
    sim.news.unshift({ hour: 9.5, text: 'Test headline', you: true });
    expect(news.render(nav('headlines'), 0)).toContain('Test headline');
    const first = news.render(nav('loopr'), 0);
    expect(first).toContain('lp-post');
    expect(news.key(nav('loopr'), 'KeyL')).toBe(true);
    expect(news.render(nav('loopr'), 0)).toContain('lp-side on');
    expect(news.key(nav('loopr'), 'ArrowDown')).toBe(true);
    expect(news.key(nav('headlines'), 'ArrowDown')).toBe(false); // the shell moves the pick
  });

  it('Guide: the list, an entry with its nearest places, Enter tracks one', () => {
    const sim = new Simulation(3);
    const guide = new GuideApp(ctxFor(sim).ctx);
    const n = nav('guide');
    expect(guide.render(n, 0)).toContain('Corner shops');
    const stores = GUIDE.findIndex((e) => e.id === 'stores');
    expect(stores).toBeGreaterThanOrEqual(0);
    // open the first entry with places
    n.sel = 0;
    while (n.sel < guide.rows()) {
      guide.key(n, 'Enter');
      guide.render(n, 10 + n.sel);
      if (guide.rows() > 0) break;
      guide.key(n, 'Backspace');
      n.sel++;
    }
    expect(guide.rows()).toBeGreaterThan(0);
    guide.key(n, 'Enter');
    expect(sim.waypoint).not.toBeNull();
    expect(guide.render(n, 99)).toContain('TRACKING ✓');
    guide.key(n, 'Enter');
    expect(sim.waypoint).toBeNull();
    expect(guide.key(n, 'Backspace')).toBe(true);
    expect(guide.render(n, 200)).toContain('How and where');
  });
});

describe('phone apps: no player-facing text names an app that is gone', () => {
  it('every "Phone > ..." path names one of the six apps and its tab', () => {
    const bad: string[] = [];
    for (const { f, text } of sources) for (const line of codeLines(text)) for (const p of phonePathsIn(line)) if (!p.ok) bad.push(`${f}: ${p.path}`);
    expect(bad).toEqual([]);
    // and the Guide uses them
    const all = GUIDE.flatMap((e) => [...e.how, e.noPlace ?? '', e.step ?? '']).join(' ');
    expect(all).toContain('Phone > Work > Gigs');
    expect(all).toContain('Phone > Money > Homes');
  });

  it('no "<old app> app" in strings, no Bag app in the Guide', () => {
    const bad: string[] = [];
    for (const { f, text } of sources) {
      for (const line of codeLines(text)) {
        if (/\b(Jobs|Contacts|Plans|Bank|Homes|Stats|Bag|Loopr|Settings) app\b/.test(line)) bad.push(`${f}: ${line.trim()}`);
        if (/[Pp]hone'?s? (Bag|Jobs|Contacts|Plans|Homes|Stats|Settings)\b/.test(line)) bad.push(`${f}: ${line.trim()}`);
      }
    }
    expect(bad).toEqual([]);
    expect(GUIDE.find((e) => e.id === 'inventory')?.noPlace).not.toMatch(/Bag/);
  });
});
