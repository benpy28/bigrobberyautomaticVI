/**
 * Street races (pure): where the racers meet at night, the seeded checkpoint route through the
 * streets, the entry and the pot, and who's ahead. No cash for driving well on its own: you put
 * your entry in and the winner takes the pot (raceRun.ts runs it in the game).
 */
import { Rng } from '../core/rng';
import { dist } from '../core/math';
import type { City } from '../world/city';

export interface RaceMeet {
  name: string;
  /** Where the cars line up: mid-block on a traffic edge a -> b, facing b. */
  x: number;
  z: number;
  heading: number;
  a: number;
  b: number;
}

/** Racers meet from 22:00 to 04:00. */
export function isRaceHour(hour: number): boolean {
  return hour >= 22 || hour < 4;
}

/** Drivers you race. */
export const RIVALS = 3;
/** Through a checkpoint within this (a junction, flares either side). */
export const CHECKPOINT_R = 16;
/** Checkpoints on a route (the last one is the finish). */
export const CHECKPOINTS = 7;
/** Pull up within this of the meet to join. */
export const MEET_REACH = 14;
/** A patrol that gets a look at the crowd from within this breaks the meet up. */
export const CROWD_SEEN = 70;
/** Entry fees by meet (the docks meet is the cheaper one). */
export const ENTRY: [number, number][] = [[300, 600], [700, 1200]];
/** Seconds before a meet gathers again after a race or a bust. */
export const MEET_AGAIN = 300;
/** Hold E this long to put your money in. */
export const JOIN_TIME = 1;
/** Seconds of countdown on the line. */
export const COUNTDOWN = 3;

const NAMES = ['The Slipway', 'Neon Mile'];

/**
 * One or two meets, out of the way: a long straight stretch in the docks, and one by the Neon
 * Strip / Coral Bay, well apart and well away from every police station.
 */
export function pickMeets(city: City, stations: readonly { x: number; z: number }[]): RaceMeet[] {
  const g = city.traffic;
  const out: RaceMeet[] = [];
  const wants: string[][] = [['harbor'], ['strip', 'coral', 'lantern']];
  for (let k = 0; k < wants.length; k++) {
    let best: RaceMeet | null = null;
    let bestLen = 0;
    for (let a = 0; a < g.nodes.length; a++) {
      for (const b of g.edges[a]) {
        if (b < a) continue;
        const na = g.nodes[a];
        const nb = g.nodes[b];
        const len = dist(na.x, na.z, nb.x, nb.z);
        if (len < 50 || len <= bestLen) continue;
        const x = (na.x + nb.x) / 2;
        const z = (na.z + nb.z) / 2;
        if (!wants[k].includes(city.districtAt(x, z).id)) continue;
        if (!city.isOnRoad(x, z) || city.isBridge(x, z) || g.edges[b].length < 2) continue;
        if (stations.some((s) => dist(s.x, s.z, x, z) < 350)) continue;
        if (out.some((m) => dist(m.x, m.z, x, z) < 500)) continue;
        bestLen = len;
        best = { name: NAMES[k], x, z, heading: Math.atan2(nb.x - na.x, nb.z - na.z), a, b };
      }
    }
    if (best) out.push(best);
  }
  return out;
}

/**
 * The route from a meet: a seeded wander along the streets away from the line (never straight
 * back the way it came), a checkpoint at a junction every two or three blocks.
 */
export interface RaceRoute {
  /** The checkpoints, the last one the finish. */
  cps: { x: number; z: number }[];
  /** Every junction on the way (the racers' line), ending at the finish. */
  path: { x: number; z: number }[];
}

export function makeRoute(city: City, meet: RaceMeet, rng: Rng, n = CHECKPOINTS): RaceRoute {
  const g = city.traffic;
  const pts: { x: number; z: number }[] = [];
  const path: { x: number; z: number }[] = [];
  const seen = new Set<number>([meet.a]);
  let prev = meet.a;
  let at = meet.b;
  let hop = 0;
  for (let guard = 0; guard < 400 && pts.length < n; guard++) {
    const here = g.nodes[at];
    hop++;
    path.push({ x: here.x, z: here.z });
    const last = pts.length ? pts[pts.length - 1] : { x: meet.x, z: meet.z };
    if (hop >= 2 && dist(here.x, here.z, last.x, last.z) > 110 && g.edges[at].length >= 3) {
      pts.push({ x: here.x, z: here.z });
      hop = 0;
    }
    const opts = g.edges[at].filter((q) => q !== prev && !city.isBridge(g.nodes[q].x, g.nodes[q].z));
    if (!opts.length) {
      [prev, at] = [at, prev];
      hop = 0;
      continue;
    }
    // Mostly on to somewhere new, keeping on the same line now and then (a long straight).
    const fresh = opts.filter((q) => !seen.has(q));
    const pool = fresh.length ? fresh : opts;
    const px = g.nodes[prev].x;
    const pz = g.nodes[prev].z;
    let next = pool[rng.int(0, pool.length - 1)];
    if (rng.chance(0.45)) {
      for (const q of pool) {
        const nq = g.nodes[q];
        // Straight on: the turn between prev -> at and at -> q is small.
        const ax = here.x - px;
        const az = here.z - pz;
        const bx = nq.x - here.x;
        const bz = nq.z - here.z;
        if ((ax * bx + az * bz) / ((Math.hypot(ax, az) * Math.hypot(bx, bz)) || 1) > 0.9) next = q;
      }
    }
    seen.add(at);
    prev = at;
    at = next;
  }
  return { cps: pts, path };
}

/** The pot the winner takes: everyone's entry. */
export function racePot(entry: number, racers = RIVALS): number {
  return entry * (racers + 1);
}

/** The entry at a meet tonight (same all night: seeded by the day). */
export function entryFor(meet: number, day: number, seed: number): number {
  const [lo, hi] = ENTRY[Math.min(meet, ENTRY.length - 1)];
  const r = new Rng(((seed ^ 0x7ace) + day * 131 + meet * 17) >>> 0);
  return Math.round(r.range(lo, hi) / 50) * 50;
}

/** How far along a racer is (bigger is further): checkpoints passed, then closeness to the next. */
export function raceProgress(passed: number, toNext: number): number {
  return passed * 100000 - toNext;
}

export function ordinal(n: number): string {
  return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
}
