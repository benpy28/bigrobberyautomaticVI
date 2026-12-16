/**
 * What the pause menu and the Controls (help) screen say (pure, no DOM; tests/menuText.test.ts).
 *  - `helpSheet`: the controls sheet built from the live key bindings (keymap.ts), so a rebound key shows as
 *    the key you press now. Every bindable action is on it exactly once; fixed keys (mouse, digits, Esc, Tab,
 *    F3) beside them. On touch: what the thumbs and buttons do instead (no keys).
 *  - `POLICE_TIPS`: the few lines on how the police find out (the old title-screen tip, now on the help screen).
 *  - `pauseSummary`: the pause menu's one line (cash, stars or record, time, district).
 */
import { BINDABLE, keyLabel, physicalOf, type Bindings } from '../core/keymap';

/** One line of the sheet: keys (labels, as shown) and what they do. */
export interface HelpRow {
  keys: string[];
  label: string;
  /** The keymap actions on this row (the test checks every one is listed once). */
  actions: string[];
}

export interface HelpGroup {
  title: string;
  rows: HelpRow[];
}

/** A row of the desktop sheet: bindable actions and / or fixed keys (shown as written). */
interface SheetRow {
  actions?: string[];
  fixed?: string[];
  /** Fixed keys go before the actions' keys (mouse first: "Left click" then the keyboard key). */
  fixedFirst?: boolean;
  label: string;
  ultraOnly?: boolean;
}

const DESKTOP_SHEET: readonly { title: string; rows: readonly SheetRow[] }[] = [
  {
    title: 'Moving',
    rows: [
      { actions: ['up', 'left', 'down', 'right'], label: 'Move / drive' },
      { fixed: ['Mouse'], label: 'Look' },
      { actions: ['sprint'], label: 'Sprint' },
      { actions: ['jump'], label: 'Jump · handbrake' },
      { actions: ['interact'], label: 'Get in · jack · get out · board' },
    ],
  },
  {
    title: 'Doing things',
    rows: [
      { actions: ['use'], label: 'Use · hold: rob, loot, buy, fish' },
      { actions: ['talk'], label: 'Talk' },
      { actions: ['provoke'], label: 'Provoke' },
      { actions: ['horn'], label: 'Horn · hold on foot: hands up · hold in a police car: siren' },
    ],
  },
  {
    title: 'Weapons',
    rows: [
      { fixed: ['Left click'], fixedFirst: true, actions: ['fire'], label: 'Shoot · punch · throw' },
      { fixed: ['Right click'], fixedFirst: true, actions: ['aim'], label: 'Aim · scope' },
      { fixed: ['1-9'], label: 'Draw or use what is on that key (again: put away)' },
      { actions: ['cycle'], label: 'Next weapon' },
      { actions: ['reload'], label: 'Reload · in a car: radio station' },
      { actions: ['detonate'], label: 'Set off sticky bombs' },
    ],
  },
  {
    title: 'Screens',
    rows: [
      { fixed: ['Esc'], label: 'Pause · close a screen' },
      { actions: ['phone'], label: 'Phone' },
      { actions: ['map'], label: 'City map' },
      { actions: ['bag'], fixed: ['Tab'], label: 'Inventory' },
      { actions: ['mute'], label: 'Mute' },
      { fixed: ['C'], label: 'Cinematic camera', ultraOnly: true },
      { fixed: ['F3'], label: 'Debug screen' },
    ],
  },
];

const TOUCH_SHEET: readonly HelpGroup[] = [
  {
    title: 'Left thumb',
    rows: [
      { keys: [], label: 'Move: the stick appears under your thumb', actions: [] },
      { keys: [], label: 'Push to the rim to sprint', actions: [] },
      { keys: [], label: 'Driving: steer; push well up / down for gas / brake', actions: [] },
    ],
  },
  {
    title: 'Right thumb',
    rows: [
      { keys: [], label: 'Drag anywhere to look', actions: [] },
      { keys: [], label: 'FIRE (drag it to aim too), JUMP, AIM, WEAPON (tap: next, hold: put away)', actions: [] },
      { keys: [], label: 'Driving: GAS, BRAKE, DRIFT, HORN, RADIO, Exit', actions: [] },
      { keys: [], label: 'F / E / T / G buttons appear when you can use them', actions: [] },
    ],
  },
  {
    title: 'Screens',
    rows: [
      { keys: [], label: 'Beside the minimap: pause, map, phone, inventory', actions: [] },
      { keys: [], label: 'Map: drag to move, pinch to zoom, tap to set a waypoint', actions: [] },
    ],
  },
];

/** The controls sheet for these key bindings (desktop), or the touch one. */
export function helpSheet(b: Bindings, opts: { touch?: boolean; ultra?: boolean } = {}): HelpGroup[] {
  if (opts.touch) return TOUCH_SHEET.map((g) => ({ title: g.title, rows: g.rows.map((r) => ({ ...r, keys: [...r.keys], actions: [...r.actions] })) }));
  return DESKTOP_SHEET.map((g) => ({
    title: g.title,
    rows: g.rows
      .filter((r) => !r.ultraOnly || opts.ultra)
      .map((r) => {
        const bound = (r.actions ?? []).map((id) => keyLabel(physicalOf(b, id)));
        const fixed = r.fixed ?? [];
        return { keys: r.fixedFirst ? [...fixed, ...bound] : [...bound, ...fixed], label: r.label, actions: [...(r.actions ?? [])] };
      }),
  }));
}

/** Every bindable action id (the sheet must list each once). */
export const HELP_ACTIONS: readonly string[] = BINDABLE.map((a) => a.id);

export const POLICE_TIPS: readonly string[] = [
  'Your gun starts holstered. A drawn gun gets noticed; point it at someone up close to mug them.',
  'Police only come if they know: witnesses stare to identify you, then run and call it in. Stop them or get out of sight.',
  'CCTV watches the stores and the bank: shoot the cameras first.',
  "Shops won't serve you while you're wanted. Lose the stars first.",
];

export interface SummaryInput {
  cash: number;
  stars: number;
  /** The criminal record's threat tier name ("Clean record", "Known offender"...). */
  record: string;
  /** Time of day 0..1 (0.5 = noon). */
  clock: number;
  district: string;
}

export interface Summary {
  cash: string;
  /** Stars to draw (0 = none: the record line shows instead). */
  stars: number;
  /** "Wanted: 2 stars" or the record tier. */
  status: string;
  time: string;
  district: string;
}

/** The clock as the phone shows it (24 h, "7:05"). */
export function clockText(t: number): string {
  const d = ((t % 1) + 1) % 1;
  const mins = Math.floor(d * 24 * 60 + 1e-6);
  return `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`;
}

export function pauseSummary(s: SummaryInput): Summary {
  const stars = Math.max(0, Math.min(6, Math.floor(s.stars)));
  return {
    cash: `$${Math.floor(s.cash).toLocaleString('en-US')}`,
    stars,
    status: stars > 0 ? `Wanted: ${stars} star${stars > 1 ? 's' : ''}` : s.record,
    time: clockText(s.clock),
    district: s.district,
  };
}
