/**
 * The Bare Minimum: a gag venue on the Strip. From the street it's a gentlemen's club in full neon (sign,
 * a martini glass and a high heel in tubes, blacked-out windows, a velvet rope, a red carpet, a bouncer on
 * a stool). Inside it is fully furnished as a club lounge (stage, poles, booths, bar, VIP curtain...) and
 * completely empty: no staff, no customers, no machines, no till, nothing to do. That's the joke.
 * Non-explicit by design: nobody performs here, ever.
 *
 * Pure. The building is picked from the Strip's clubs with a hash of the city seed (no Rng draw), and never
 * one the activities would take (a contract den, chop shop or heist target: the city passes those in), so
 * nothing else in the city moves.
 */
import type { Building } from './city';
import { localPoint } from './interiors';

export const CLUB_NAME = 'The Bare Minimum';
export const CLUB_TAGLINE = "GENTLEMEN'S CLUB";

export interface StripClub {
  /** Index into city.buildings. */
  building: number;
  name: string;
  /** Door centre on the outer wall face and the heading out of the building. */
  doorX: number;
  doorZ: number;
  facing: number;
  /** Where the bouncer stands on the pavement beside the door (by the rope), facing the street. */
  bouncerX: number;
  bouncerZ: number;
  bouncerFacing: number;
}

/** A club-sized room: big enough for the lounge, not a warehouse-sized hall it would be lost in. */
const MIN_W = 11;
const MIN_D = 12;
const MAX_W = 24;
const MAX_D = 26;

function hash(n: number): number {
  let h = Math.imul(n ^ 0x51c1b, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}

export interface ClubPickInput {
  seed: number;
  buildings: readonly Building[];
  /** Buildings already a shop, bank, station... (locations.ts). */
  located: ReadonlySet<Building>;
  /** Buildings the activities take (dens, chop shops, heist targets). */
  avoid: ReadonlySet<number>;
  /** The street in front of a door is open to traffic. */
  onOpenStreet: (b: Building) => boolean;
}

/** Can this building be the club? */
export function clubCandidate(inp: ClubPickInput, i: number, district: string | null): boolean {
  const b = inp.buildings[i];
  if (b.interior !== 'club' || b.landmark !== undefined || inp.located.has(b) || inp.avoid.has(i)) return false;
  if (district && b.district !== district) return false;
  if (b.frame.width < MIN_W || b.frame.depth < MIN_D || b.frame.width > MAX_W || b.frame.depth > MAX_D) return false;
  return inp.onOpenStreet(b);
}

/** Pick the club (the Strip first, else any club in the city). Null if there's no club at all. */
export function pickStripClub(inp: ClubPickInput): StripClub | null {
  for (const district of ['strip', null]) {
    const cands: number[] = [];
    for (let i = 0; i < inp.buildings.length; i++) if (clubCandidate(inp, i, district)) cands.push(i);
    if (!cands.length) continue;
    const i = cands[hash(inp.seed) % cands.length];
    const b = inp.buildings[i];
    const d = b.door;
    const f = b.frame;
    // On the pavement 1.6 m out from the wall, 1.7 m to the side of the door (u+ side).
    const out = { x: Math.sin(d.facing), z: Math.cos(d.facing) };
    const side = localPoint(f, 1.7, 0);
    const sx = side.x - f.ox;
    const sz = side.z - f.oz;
    return {
      building: i, name: CLUB_NAME, doorX: d.x, doorZ: d.z, facing: d.facing,
      bouncerX: d.x + sx + out.x * 1.6, bouncerZ: d.z + sz + out.z * 1.6,
      bouncerFacing: d.facing,
    };
  }
  return null;
}
