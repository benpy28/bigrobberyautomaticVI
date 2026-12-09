/**
 * Heists (pure): three planned jobs on existing buildings (a jeweller's, the armoured-van depot,
 * a nightclub's back-office safe). Case the place first (on foot, near or inside it, with no guard
 * watching you, long enough) and the plan opens in the phone; prep (a drill, a thermal charge, a
 * getaway car, a disguise) makes it quick and quiet. Without casing it can still be done, but the
 * alarm goes at once and there are more guards; without a tool the safe is locked and slow to
 * crack. The take is hot cash; the stars are the bank job's (heistRun.ts runs it in the game).
 */
import { Rng } from '../core/rng';
import { dist } from '../core/math';
import type { City } from '../world/city';

export type HeistKind = 'jewel' | 'depot' | 'club';
export const HEIST_KINDS: HeistKind[] = ['jewel', 'depot', 'club'];

export interface HeistTarget {
  kind: HeistKind;
  name: string;
  building: number;
  /** The safe (inside, at the room's interaction point). */
  safeX: number;
  safeZ: number;
  doorX: number;
  doorZ: number;
}

const NAMES: Record<HeistKind, string> = {
  jewel: 'Marlowe & Finch Jewellers',
  depot: 'Vaultline Depot',
  club: 'Velvet Lantern back office',
};

/** Casing counts within this of the door (or anywhere inside). */
export const CASE_REACH = 30;
/** Seconds of unseen casing to work the place out. */
export const CASE_TIME = 25;
/** Guards on shift: a cased job goes when the shift is thin. */
export const GUARDS = { cased: 1, blind: 3 };
/** Seconds to open the safe by tool. */
export const SAFE_TIME = { thermal: 3, drill: 10, none: 26 } as const;
export type SafeTool = keyof typeof SAFE_TIME;
/** The take (hot cash), by job. */
export const TAKE: Record<HeistKind, [number, number]> = { jewel: [3000, 4500], depot: [6000, 9000], club: [3500, 5500] };
/** Jewellery out of the jeweller's cases (the fence's only). */
export const JEWEL_PIECES = 4;
/** Seconds before a hit place can be done again (two days). */
export const HEIST_AGAIN = 2 * 16 * 60;
/** What prep costs from the phone. */
export const PREP_PRICE = { drill: 1200, thermal: 650, getaway: 400 } as const;
/** The getaway car waits at a kerb within this of the door. */
export const GETAWAY_NEAR = 90;

/** Pick the three targets out of the existing buildings (none a shop, a den, a chop shop). */
export function pickHeists(city: City, avoid: ReadonlySet<number>): HeistTarget[] {
  const rng = new Rng((city.seed ^ 0x4e15) >>> 0);
  const used = new Set(city.locations.map((l) => l.building));
  const want: Record<HeistKind, (i: number) => boolean> = {
    jewel: (i) => city.buildings[i].interior === 'boutique',
    depot: (i) => city.buildings[i].interior === 'warehouse' && city.buildings[i].district === 'harbor',
    club: (i) => city.buildings[i].interior === 'club',
  };
  const out: HeistTarget[] = [];
  for (const kind of HEIST_KINDS) {
    const cands: number[] = [];
    city.buildings.forEach((b, i) => {
      if (used.has(b) || avoid.has(i) || b.landmark !== undefined || !want[kind](i)) return;
      const d = b.door;
      if (!city.isOnRoad(d.x + Math.sin(d.facing) * 8, d.z + Math.cos(d.facing) * 8)) return;
      if (out.some((o) => dist(o.doorX, o.doorZ, d.x, d.z) < 250)) return;
      cands.push(i);
    });
    if (!cands.length) continue;
    const i = cands[rng.int(0, cands.length - 1)];
    const b = city.buildings[i];
    out.push({ kind, name: NAMES[kind], building: i, safeX: b.marker.x, safeZ: b.marker.z, doorX: b.door.x, doorZ: b.door.z });
  }
  return out;
}

/** The best tool you have for the safe. */
export function safeTool(hasThermal: boolean, hasDrill: boolean): SafeTool {
  return hasThermal ? 'thermal' : hasDrill ? 'drill' : 'none';
}

/** Casing builds while you're on foot by the place, unwanted, gun away and no guard has eyes on you. */
export function casingRate(near: boolean, onFoot: boolean, stars: number, gunOut: boolean, watched: boolean): number {
  if (!near || !onFoot || stars > 0 || gunOut) return 0;
  return watched ? 0 : 1 / CASE_TIME;
}

export interface HeistPlan {
  guards: number;
  /** The alarm goes the moment you start (you didn't know where it was). */
  alarmAtOnce: boolean;
  safe: SafeTool;
  seconds: number;
}

/** How the job goes with what you know and what you've got. */
export function heistPlan(cased: boolean, tool: SafeTool): HeistPlan {
  return { guards: cased ? GUARDS.cased : GUARDS.blind, alarmAtOnce: !cased, safe: tool, seconds: SAFE_TIME[tool] };
}

/** The take, rounded to tens. */
export function rollTake(kind: HeistKind, rng: Rng): number {
  const [lo, hi] = TAKE[kind];
  return Math.round(rng.range(lo, hi) / 10) * 10;
}

/** Thermal charges are loud (heard like a blast); a drill or a hand crack is quiet. */
export function loudTool(tool: SafeTool): boolean {
  return tool === 'thermal';
}

export interface HeistSave {
  cased: HeistKind[];
  /** Seconds until each target can be hit again (by kind). */
  again: Partial<Record<HeistKind, number>>;
  /** Casing progress 0..1 by kind. */
  casing: Partial<Record<HeistKind, number>>;
  getaway: HeistKind | null;
}

export function parseHeistSave(raw: unknown): HeistSave {
  const r = (raw ?? {}) as Partial<HeistSave>;
  const ok = (k: unknown): k is HeistKind => HEIST_KINDS.includes(k as HeistKind);
  const num = (o: unknown): Partial<Record<HeistKind, number>> => {
    const out: Partial<Record<HeistKind, number>> = {};
    if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (ok(k) && typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    return out;
  };
  return {
    cased: Array.isArray(r.cased) ? r.cased.filter(ok) : [],
    again: num(r.again),
    casing: num(r.casing),
    getaway: ok(r.getaway) ? r.getaway : null,
  };
}
