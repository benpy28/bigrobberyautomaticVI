/**
 * The phone's apps (pure: no DOM). Six apps on a 2 x 3 home screen; the ones that merged old apps have
 * tabs inside. This table is the one place that says what lives where, so the Guide, notices and texts
 * name a place in the phone with `phonePath` and tests/phoneApps.test.ts can check every old app's
 * content is still reachable and that no player-facing text names an app that's gone.
 *
 *   Guide   how and where to do everything (guide.ts)
 *   Work    Gigs (legal jobs and the odd shady run), Contacts (contracts, the fence, orders, chop shops,
 *           race meets, contract dens), Plans (cased heist targets and their prep)
 *   Money   Bank (deposit / withdraw at an ATM), Homes (flats for sale, yours, garage spaces)
 *   Record  Record (threat level, reputation, charges), Stats
 *   News    Headlines, Loopr (the short-video feed)
 *   Arcade  Rail Dash
 *
 * The inventory (I / Tab, the bag button on touch) and Settings (the gear in the phone's status bar, or
 * Esc > Settings) are not phone apps.
 */
import type { IconName } from '../../ui/icons';
import { refOfAction } from '../tracking';

export type AppId = 'guide' | 'work' | 'money' | 'record' | 'news' | 'arcade';

export interface PhoneTab {
  id: string;
  label: string;
}

export interface PhoneAppDef {
  id: AppId;
  name: string;
  icon: IconName;
  /** One line under the name on the home screen. */
  blurb: string;
  /** Tabs inside the app (one tab: no tab bar). */
  tabs: readonly PhoneTab[];
}

export const PHONE_APPS: readonly PhoneAppDef[] = [
  { id: 'guide', name: 'Guide', icon: 'guide', blurb: 'What to do, and where', tabs: [{ id: 'guide', label: 'Guide' }] },
  {
    id: 'work', name: 'Work', icon: 'work', blurb: 'Gigs, contacts, plans',
    tabs: [{ id: 'gigs', label: 'Gigs' }, { id: 'contacts', label: 'Contacts' }, { id: 'plans', label: 'Plans' }],
  },
  { id: 'money', name: 'Money', icon: 'money', blurb: 'Bank and homes', tabs: [{ id: 'bank', label: 'Bank' }, { id: 'homes', label: 'Homes' }] },
  { id: 'record', name: 'Record', icon: 'record', blurb: 'Your record and stats', tabs: [{ id: 'record', label: 'Record' }, { id: 'stats', label: 'Stats' }] },
  { id: 'news', name: 'News', icon: 'news', blurb: 'Headlines and Loopr', tabs: [{ id: 'headlines', label: 'Headlines' }, { id: 'loopr', label: 'Loopr' }] },
  { id: 'arcade', name: 'Arcade', icon: 'arcade', blurb: 'Rail Dash', tabs: [{ id: 'rail', label: 'Rail Dash' }] },
];

/** The 13 apps the phone used to have, and where each one's content lives now. */
export type OldApp = 'guide' | 'news' | 'jobs' | 'contacts' | 'plans' | 'bank' | 'homes' | 'record' | 'stats' | 'bag' | 'loopr' | 'rail' | 'settings';

export type NewHome = { app: AppId; tab: string } | { outside: 'inventory' | 'settings' };

export const OLD_APP_HOME: Readonly<Record<OldApp, NewHome>> = {
  guide: { app: 'guide', tab: 'guide' },
  news: { app: 'news', tab: 'headlines' },
  jobs: { app: 'work', tab: 'gigs' },
  contacts: { app: 'work', tab: 'contacts' },
  plans: { app: 'work', tab: 'plans' },
  bank: { app: 'money', tab: 'bank' },
  homes: { app: 'money', tab: 'homes' },
  record: { app: 'record', tab: 'record' },
  stats: { app: 'record', tab: 'stats' },
  loopr: { app: 'news', tab: 'loopr' },
  rail: { app: 'arcade', tab: 'rail' },
  // The inventory screen (I / Tab, the bag button on touch); the phone's status-bar gear opens Settings.
  bag: { outside: 'inventory' },
  settings: { outside: 'settings' },
};

export function appDef(id: AppId): PhoneAppDef {
  return PHONE_APPS.find((a) => a.id === id)!;
}

/** "Phone > Work > Gigs" (a single-tab app: "Phone > Guide"). `pKey`: "Phone (P) > ...". */
export function phonePath(app: AppId, tab?: string, pKey = false): string {
  const a = appDef(app);
  const t = tab ? a.tabs.find((x) => x.id === tab) : undefined;
  if (tab && !t) throw new Error(`no tab ${tab} in ${app}`);
  const head = pKey ? 'Phone (P)' : 'Phone';
  return t && a.tabs.length > 1 ? `${head} > ${a.name} > ${t.label}` : `${head} > ${a.name}`;
}

// ------------------------------------------------------------------ navigation

/** Home screen: 2 columns. ←→ step one, ↑↓ one row (two apps); clamped, no wrap. */
export const HOME_COLS = 2;

export function homeMove(sel: number, key: string): number {
  const n = PHONE_APPS.length;
  const d = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : key === 'ArrowUp' ? -HOME_COLS : key === 'ArrowDown' ? HOME_COLS : 0;
  const next = sel + d;
  return next < 0 || next >= n ? sel : next;
}

/** ←/→ inside an app: the tab before / after; null = ← on the first tab (back to the home screen). */
export function tabStep(app: AppId, tab: string, d: -1 | 1): string | null {
  const tabs = appDef(app).tabs;
  const i = Math.max(0, tabs.findIndex((t) => t.id === tab));
  const j = i + d;
  if (j < 0) return null;
  return tabs[Math.min(tabs.length - 1, j)].id;
}

// ------------------------------------------------------------------ rows

/** A Contacts / Plans row (sim.contactRows / planRows). */
export interface ActivityRow {
  tag: string;
  title: string;
  detail: string;
  action: string | null;
  shady: boolean;
}

/** Is this row the one being tracked (tracking.ts)? */
export function rowTracked(action: string | null, waypointRef: string | null | undefined): boolean {
  const ref = refOfAction(action);
  return !!ref && waypointRef === ref;
}

/**
 * The rows in the order shown: the tracked one pinned on top (with its badge), the rest as the sim
 * lists them. Each keeps its own action, so Enter does the same thing wherever it sits.
 */
export function pinTracked<R extends ActivityRow>(rows: readonly R[], waypointRef: string | null | undefined): (R & { tracked: boolean })[] {
  const out = rows.map((r) => ({ ...r, tracked: rowTracked(r.action, waypointRef) }));
  const i = out.findIndex((r) => r.tracked);
  if (i > 0) out.unshift(...out.splice(i, 1));
  return out;
}

/** What Enter does on a row, as the row says it ("Enter: track it"). */
export function rowVerb(action: string | null, tracked: boolean): string {
  if (!action) return '';
  if (tracked) return 'Enter: stop tracking';
  if (action.startsWith('mark')) return 'Enter: track it';
  if (action.startsWith('drop')) return 'Enter: give it up';
  if (action.startsWith('buy') || action.startsWith('getaway')) return 'Enter: buy';
  if (action.startsWith('call')) return 'Enter: call';
  return 'Enter';
}

/** The Bank tab's rows: deposit then withdraw, three amounts each (a PlayerAction 'bank' amount; < 0 withdraws). */
export const BANK_ROWS: readonly { label: string; amount: number }[] = [100, 1000, 10000]
  .map((a) => ({ label: `Deposit $${a.toLocaleString('en-US')}`, amount: a }))
  .concat([100, 1000, 10000].map((a) => ({ label: `Withdraw $${a.toLocaleString('en-US')}`, amount: -a })));

/** A gig's tag. */
export function gigTag(kind: string): string {
  return ({ rideshare: 'RIDE', courier: 'COURIER', smuggle: 'RUN' } as Record<string, string>)[kind] ?? kind.toUpperCase();
}

/**
 * Names that must not appear as a place in the phone in player-facing text any more (an old app that
 * merged into another): "Phone > Jobs", "the Homes app", "Plans app"... The test scans src/ for them.
 */
export const RETIRED_APP_NAMES = ['Jobs', 'Contacts', 'Plans', 'Bank', 'Homes', 'Stats', 'Bag', 'Loopr', 'Rail Dash', 'Settings'] as const;

/**
 * Every "Phone > A > B" / "phone (P) > A > B" path in a piece of text, with whether it names a real app and
 * (when there's a second step) one of its tabs. A third step ("> buy a drill") is the row, not checked.
 */
export function phonePathsIn(text: string): { path: string; ok: boolean }[] {
  const out: { path: string; ok: boolean }[] = [];
  for (const m of text.matchAll(/[Pp]hone(?: \(P\))? > ([A-Z][A-Za-z ]*?)(?: > ([A-Z][A-Za-z ]*?))?(?=[.,:;)'"`]| >| [a-z(]|$)/g)) {
    const app = PHONE_APPS.find((a) => a.name === m[1]);
    const ok = !!app && (!m[2] || app.tabs.some((t) => t.label === m[2]));
    out.push({ path: m[0], ok });
  }
  return out;
}
