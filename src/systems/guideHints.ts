/**
 * First-time hints (pure; tests/guide.test.ts): the first time you pass near a kind of place (a bait
 * shop, a contract den, a race meet...) one line says what it is and points at the Guide. One per kind
 * ever (remembered in this browser), at most one a minute, never while you're wanted. Switchable off
 * in Settings > HUD ("Place hints").
 */
import type { Simulation } from '../game/simulation';
import { mapPlaces } from './minimap';
import type { MapIconKind } from './mapIcons';
import { turfOf } from '../world/gangs';

export const HINTS_KEY = 'bra6-hints-seen';
/** How close (m) you pass for a hint, and the least time (s) between two. */
export const HINT_RANGE = 30;
export const HINT_GAP = 60;

export type HintKind = MapIconKind | 'gang' | 'club';

export const HINT_TEXT: Partial<Record<HintKind, string>> = {
  tackle: 'A bait & tackle shop: a rod and bait for fishing.',
  pawn: 'A pawn shop: they buy your catches and valuables, and sell cheap used gear.',
  fishmarket: 'The fish market pays full price for your catch.',
  boutique: 'A clothes shop: a new outfit changes how you look.',
  store: 'A corner shop: food, first aid, disguise kits. Fuel pump at the kerb.',
  gunstore: 'A gun store: guns, ammo, armour, and your locker.',
  dealership: 'A car dealer. Stop outside in a car and hold E for the body shop.',
  bank: 'The bank. Big money, and big heat.',
  hospital: 'The hospital: hold E at the entrance to get patched up.',
  metro: 'A metro entrance: F rides to the next station.',
  den: 'Someone in here hands out contracts. T to ask about work.',
  chop: 'A chop shop: they take cars to order, and strip the rest.',
  race: 'Street racers meet here from 22:00 to 04:00.',
  heist: 'Worth a closer look: case it (hang about, gun away) and plan a job.',
  military: 'Fort Bayview: army ground, no entry.',
  gang: 'Gang turf. Keep your gun away round here.',
  club: "The Bare Minimum: the Strip's club. Dancers, a bar, a bouncer who means it.",
};

export interface HintSpot {
  kind: HintKind;
  x: number;
  z: number;
}

/** Every place that has a hint. */
export function hintSpots(sim: Simulation): HintSpot[] {
  const out: HintSpot[] = [];
  for (const p of mapPlaces(sim)) if (HINT_TEXT[p.kind]) out.push({ kind: p.kind, x: p.x, z: p.z });
  for (const t of turfOf(sim.city)) out.push({ kind: 'gang', x: t.spot.x, z: t.spot.z });
  const c = sim.city.club;
  if (c) out.push({ kind: 'club', x: c.doorX, z: c.doorZ });
  return out;
}

/** The hint to show now, or null: an unseen kind within HINT_RANGE, HINT_GAP after the last one. */
export function pickHint(spots: readonly HintSpot[], px: number, pz: number, seen: ReadonlySet<string>, now: number, lastAt: number): HintSpot | null {
  if (now - lastAt < HINT_GAP) return null;
  let best: HintSpot | null = null;
  let bd = HINT_RANGE;
  for (const s of spots) {
    if (seen.has(s.kind)) continue;
    const d = Math.hypot(s.x - px, s.z - pz);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}

/** The hint's line, with where to read more. */
export function hintLine(kind: HintKind, touch: boolean): string {
  return `${HINT_TEXT[kind] ?? ''} Guide on your phone (${touch ? 'phone button' : 'P'}).`;
}

export interface HintStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

/** The running state: seen kinds (saved) and when the last hint went up. */
export class GuideHints {
  readonly seen = new Set<string>();
  enabled = true;
  private lastAt = -Infinity;
  private spots: HintSpot[] | null = null;
  private checkAt = -Infinity;

  constructor(private readonly store: HintStore | null) {
    try {
      const v = JSON.parse(store?.getItem(HINTS_KEY) ?? '[]') as unknown;
      if (Array.isArray(v)) for (const k of v) if (typeof k === 'string') this.seen.add(k);
    } catch {
      // nothing seen yet
    }
  }

  /** Call every frame (checks twice a second): the line to show, or null. */
  update(sim: Simulation, now: number, touch: boolean): string | null {
    if (!this.enabled || now - this.checkAt < 0.5) return null;
    this.checkAt = now;
    if (sim.wanted.stars > 0 || sim.death || sim.time < 20) return null;
    this.spots ??= hintSpots(sim);
    const h = pickHint(this.spots, sim.px, sim.pz, this.seen, now, this.lastAt);
    if (!h) return null;
    this.seen.add(h.kind);
    this.lastAt = now;
    try {
      this.store?.setItem(HINTS_KEY, JSON.stringify([...this.seen]));
    } catch {
      // not remembered
    }
    return hintLine(h.kind, touch);
  }
}
