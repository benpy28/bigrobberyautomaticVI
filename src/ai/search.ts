/**
 * Police search coordination. When officers lose sight of the player they do
 * not wander: the search area is broken into points worth checking, and units
 * are assigned to the best unchecked ones.
 *
 *  - perimeter: junctions near the edge of the area (cars hold them briefly to
 *    contain the suspect)
 *  - interior:  junctions inside the area (cars sweep them)
 *  - foot:      alleys, courtyards, parks and doorways (officers on foot)
 *
 * The area is centred on where the suspect was probably heading (last known
 * position pushed along their last known velocity) and grows with time.
 * Points checked by anyone are shared so nobody re-searches them for a while.
 *
 * Pure logic; deterministic.
 */
import { circleVsAABB, dist } from '../core/math';
import type { City } from '../world/city';
import { planSpots } from '../world/floorPlan';

export type SearchKind = 'perimeter' | 'interior' | 'foot';

export interface SearchPoint {
  key: string;
  kind: SearchKind;
  x: number;
  z: number;
}

export interface SearchState {
  /** Last confirmed position and velocity of the suspect. */
  lastX: number;
  lastZ: number;
  lastVx: number;
  lastVz: number;
  /** Seconds since police last had eyes on the suspect. */
  lostFor: number;
  /** Building the suspect was in (or ducking into) when they were lost; -1 if none. */
  building?: number;
  /** Building whose roof the suspect was last seen on (or went up the fire escape of); -1 if none. */
  roof?: number;
}

/** The foot of a fire escape (officers on foot watch the ladders of a roof the suspect went up on). */
export interface LadderFoot {
  building: number;
  x: number;
  z: number;
}

/** How long a checked point stays "clear" before it is worth checking again. */
export const RECHECK_AFTER = 75;

export function searchCentre(s: SearchState): { x: number; z: number } {
  // Assume they kept going for a while, then stopped to hide.
  const t = Math.min(s.lostFor, 9);
  return { x: s.lastX + s.lastVx * t, z: s.lastZ + s.lastVz * t };
}

/** Building raids start at this many stars (SWAT teams lead them from RAID_SWAT_STARS). */
export const RAID_STARS = 3;
export const RAID_SWAT_STARS = 4;
/** A cleared building isn't raided again for this long. */
export const RAID_RECHECK = 150;
/** A raid nobody could finish (no way in, no officers) is given up after this long. */
export const RAID_TIMEOUT = 75;
/** How far a suspect on foot plausibly got since they were lost: a brisk walk from the last sighting. */
export function raidReach(stars: number, lostFor: number): number {
  return Math.min(searchAreaRadius(stars, lostFor), 30 + lostFor * 2);
}
/** Buildings raided at once. */
export function raidTeams(stars: number): number {
  return stars < RAID_STARS ? 0 : stars === RAID_STARS ? 1 : stars < 6 ? 2 : 3;
}

export interface Raid {
  building: number;
  startedAt: number;
}

/**
 * From this many stars the search area grows with how fast you were going when they lost you: a car doing
 * 100 km/h isn't still round the corner. They reckon you kept going at FAST_AREA_SHARE of that speed
 * (turns, traffic), out to FAST_AREA_MAX m. (Below it, and on foot, the area grows at a walk as before.)
 */
export const FAST_AREA_STARS = 3;
export const FAST_AREA_SHARE = 0.5;
export const FAST_AREA_MAX = 650;

/** How far from the search centre the suspect could plausibly be (`lastSpeed`: how fast they were going when lost). */
export function searchFocus(stars: number, lostFor: number, lastSpeed = 0): number {
  const base = Math.min(45 + stars * 18 + lostFor * 2.5, 220);
  if (stars < FAST_AREA_STARS || lastSpeed < 8) return base;
  return Math.min(FAST_AREA_MAX, Math.max(base, 45 + stars * 18 + lostFor * lastSpeed * FAST_AREA_SHARE));
}

export function searchAreaRadius(stars: number, lostFor: number, lastSpeed = 0): number {
  // Five stars and up: the whole city (well, everything within a long drive of where you were seen).
  if (stars >= 5) return 750;
  return searchFocus(stars, lostFor, lastSpeed);
}

/** Speed the suspect was doing when the police lost them. */
export function lostSpeed(s: SearchState): number {
  return Math.hypot(s.lastVx, s.lastVz);
}

export class SearchCoordinator {
  /** key -> time the point was last checked. */
  readonly checked = new Map<string, number>();
  /** key -> unit / officer id that is heading there. */
  readonly claimed = new Map<string, number>();
  private footSpots: SearchPoint[] = [];
  private rooms = new Map<number, SearchPoint[]>();
  private fronts = new Map<number, SearchPoint[]>();
  private ladders: SearchPoint[] = [];
  private ladderBuilding: number[] = [];

  /** Fire escapes (roofs.ts): their feet become search points when the suspect was last seen on a roof. */
  setLadders(list: readonly LadderFoot[]): void {
    this.ladders = list.map((l, i) => ({ key: `l${i}`, kind: 'foot' as const, x: l.x, z: l.z }));
    this.ladderBuilding = list.map((l) => l.building);
  }

  /** Ladder feet to watch for a suspect last seen on the roof of `roof`: its own, else the nearest ones. */
  roofPoints(roof: number, x: number, z: number): SearchPoint[] {
    const own = this.ladders.filter((_l, i) => this.ladderBuilding[i] === roof);
    if (own.length) return own;
    return this.ladders.filter((l) => dist(l.x, l.z, x, z) < 60);
  }

  constructor(private readonly city: City) {
    // Pre-compute places someone on foot could hide: open ground inside blocks
    // (alleys, courtyards, parks) and every doorway.
    for (const b of city.blocks) {
      for (let x = b.box.minX + 4; x < b.box.maxX - 3; x += 9) {
        for (let z = b.box.minZ + 4; z < b.box.maxZ - 3; z += 9) {
          if (city.buildingAt(x, z) >= 0) continue;
          let blocked = false;
          const gy = city.groundHeight(x, z);
          city.forEachSolidNear(x, z, 1.2, gy + 0.2, gy + 1.8, (sd) => {
            if (circleVsAABB(x, z, 1.2, sd.box).hit) blocked = true;
          });
          if (!blocked && !city.isOnRoad(x, z)) this.footSpots.push({ key: `f${Math.round(x)},${Math.round(z)}`, kind: 'foot', x, z });
        }
      }
    }
    city.buildings.forEach((bd, i) => {
      const f = bd.frame;
      this.footSpots.push({ key: `d${i}`, kind: 'foot', x: f.ox + f.ix * Math.min(3, f.depth * 0.4), z: f.oz + f.iz * Math.min(3, f.depth * 0.4) });
    });
  }

  reset(): void {
    this.checked.clear();
    this.claimed.clear();
    this.raids.length = 0;
    this.cleared.clear();
  }

  /** Buildings being raided right now (3+ stars, suspect lost). */
  readonly raids: Raid[] = [];
  /** building -> time it was cleared. */
  readonly cleared = new Map<number, number>();

  /**
   * Buildings the suspect could plausibly be in, most likely first: every door within a brisk walk of the
   * last sighting (`raidReach`), nearest the last sighting (or where they were heading) first. Police don't
   * know which one: they work down the list.
   */
  raidCandidates(s: SearchState, stars: number, time: number): number[] {
    const reach = raidReach(stars, s.lostFor);
    const c = searchCentre(s);
    const scored: { b: number; d: number }[] = [];
    const bs = this.city.buildings;
    for (let i = 0; i < bs.length; i++) {
      const door = bs[i].door;
      const d = Math.min(dist(door.x, door.z, s.lastX, s.lastZ), dist(door.x, door.z, c.x, c.z) + 10);
      if (d > reach) continue;
      const cl = this.cleared.get(i);
      if (cl !== undefined && time - cl < RAID_RECHECK) continue;
      if (this.raids.some((r) => r.building === i)) continue;
      // The building they were seen going into is first.
      scored.push({ b: i, d: i === s.building ? -1 : d });
    }
    scored.sort((a, b) => a.d - b.d || a.b - b.b);
    return scored.map((x) => x.b);
  }

  /** Is this building one the police would raid now (in reach, not cleared)? */
  inRaidReach(building: number, s: SearchState, stars: number, time: number): boolean {
    if (building < 0 || stars < RAID_STARS) return false;
    if (this.raids.some((r) => r.building === building)) return true;
    const cl = this.cleared.get(building);
    if (cl !== undefined && time - cl < RAID_RECHECK) return false;
    const door = this.city.buildings[building].door;
    const c = searchCentre(s);
    return Math.min(dist(door.x, door.z, s.lastX, s.lastZ), dist(door.x, door.z, c.x, c.z) + 10) <= raidReach(stars, s.lostFor);
  }

  /** Is every spot in this building checked since the raid began? */
  private raidDone(r: Raid): boolean {
    for (const p of this.roomPoints(r.building)) {
      const t = this.checked.get(p.key);
      if (t === undefined || t < r.startedAt) return false;
    }
    return true;
  }

  /** Close finished raids and start the next ones down the list. Returns the buildings newly raided. */
  updateRaids(s: SearchState, stars: number, time: number): number[] {
    for (let i = this.raids.length - 1; i >= 0; i--) {
      const r = this.raids[i];
      if (this.raidDone(r) || time - r.startedAt > RAID_TIMEOUT) {
        this.cleared.set(r.building, time);
        this.raids.splice(i, 1);
      }
    }
    const want = raidTeams(stars);
    const fresh: number[] = [];
    if (this.raids.length >= want) return fresh;
    for (const b of this.raidCandidates(s, stars, time)) {
      if (this.raids.length >= want) break;
      if (!this.roomPoints(b).length) {
        this.cleared.set(b, time);
        continue;
      }
      this.raids.push({ building: b, startedAt: time });
      fresh.push(b);
    }
    return fresh;
  }

  /** Is this room-point key in a building being raided? */
  private raidOf(key: string): boolean {
    const n = parseInt(key.slice(1), 10);
    for (const r of this.raids) if (r.building === n) return true;
    return false;
  }

  /** A point just outside a building's door, on the street, for the raid team's car. */
  raidStaging(building: number): { x: number; z: number } {
    const d = this.city.buildings[building].door;
    return { x: d.x + Math.sin(d.facing) * 7, z: d.z + Math.cos(d.facing) * 7 };
  }

  markChecked(key: string, time: number): void {
    this.checked.set(key, time);
    this.claimed.delete(key);
  }

  release(owner: number): void {
    for (const [k, o] of this.claimed) if (o === owner) this.claimed.delete(k);
  }

  /**
   * Spots to check inside a building, clear of furniture: a grid across the room the door opens into, from
   * the door to its back wall, then a spot or more in every other room of the floor plan (floorPlan.ts
   * `planSpots`: a raid sweeps the kitchen, the bathroom and the stock room too).
   */
  roomPoints(building: number): SearchPoint[] {
    const cached = this.rooms.get(building);
    if (cached) return cached;
    this.buildPoints(building);
    return this.rooms.get(building)!;
  }

  /** The room points in the room the door opens into (where customers stand). */
  frontPoints(building: number): SearchPoint[] {
    const cached = this.fronts.get(building);
    if (cached) return cached;
    this.buildPoints(building);
    return this.fronts.get(building)!;
  }

  private buildPoints(building: number): void {
    const bd = this.city.buildings[building];
    const f = bd.frame;
    const base = bd.base;
    const out: SearchPoint[] = [];
    const front: SearchPoint[] = [];
    let k = 0;
    for (const p of planSpots(bd.plan)) {
      const x = f.ox + f.ix * p.d + f.ux * p.u;
      const z = f.oz + f.iz * p.d + f.uz * p.u;
      // A small room's spot (just inside its door) needs less room round it.
      const r = Math.min(0.6, p.r);
      let blocked = false;
      this.city.forEachSolidNear(x, z, r, base + 0.2, base + 1.8, (b) => {
        if (circleVsAABB(x, z, r, b.box).hit) blocked = true;
      });
      if (blocked) continue;
      const pt: SearchPoint = { key: `b${building}:${k++}`, kind: 'foot', x, z };
      out.push(pt);
      if (p.room === 0) front.push(pt);
    }
    this.rooms.set(building, out);
    this.fronts.set(building, front);
  }

  /** Points worth checking right now. */
  points(s: SearchState, stars: number, forFoot: boolean): SearchPoint[] {
    const c = searchCentre(s);
    const r = searchAreaRadius(stars, s.lostFor, lostSpeed(s));
    // The ring to contain: where they could plausibly have got to (at 5+ the whole city is searched, but
    // the cordon is still thrown round the likely area, not round the edge of the map).
    const ring = searchFocus(stars, s.lostFor, lostSpeed(s));
    const out: SearchPoint[] = [];
    if (forFoot) {
      // The building they were last seen going into comes first.
      if (s.building !== undefined && s.building >= 0) out.push(...this.roomPoints(s.building));
      // Buildings being raided: room by room.
      for (const r of this.raids) if (r.building !== s.building) out.push(...this.roomPoints(r.building));
      // Up on a roof: the ladders down come first (they wait at the foot; the helicopter has the roof).
      if (s.roof !== undefined && s.roof >= 0) out.push(...this.roofPoints(s.roof, s.lastX, s.lastZ));
      for (const p of this.footSpots) if (dist(p.x, p.z, c.x, c.z) < r * 0.7) out.push(p);
      return out;
    }
    for (const n of this.city.traffic.nodes) {
      if (!this.city.traffic.edges[n.id].length) continue;
      const d = dist(n.x, n.z, c.x, c.z);
      if (d > r * 1.15) continue;
      out.push({ key: `n${n.id}`, kind: d > ring * 0.7 && d < ring * 1.15 ? 'perimeter' : 'interior', x: n.x, z: n.z });
    }
    return out;
  }

  /**
   * Best point for a unit at (ux,uz). Scores favour unchecked, unclaimed points
   * near the predicted hiding area and in the direction the suspect was going;
   * the perimeter matters most early (containment), the interior later.
   */
  assign(owner: number, ux: number, uz: number, s: SearchState, stars: number, forFoot: boolean, time: number): SearchPoint | null {
    const c = searchCentre(s);
    const sp = Math.hypot(s.lastVx, s.lastVz);
    const r = searchFocus(stars, s.lostFor, sp);
    const dx = sp > 1 ? s.lastVx / sp : 0;
    const dz = sp > 1 ? s.lastVz / sp : 0;
    let best: SearchPoint | null = null;
    let bestScore = -Infinity;
    for (const p of this.points(s, stars, forFoot)) {
      const owner2 = this.claimed.get(p.key);
      if (owner2 !== undefined && owner2 !== owner) continue;
      const last = this.checked.get(p.key);
      const fresh = last === undefined || time - last > RECHECK_AFTER;
      if (!fresh) continue;
      const toC = dist(p.x, p.z, c.x, c.z);
      const ahead = ((p.x - s.lastX) * dx + (p.z - s.lastZ) * dz) / Math.max(1, dist(p.x, p.z, s.lastX, s.lastZ));
      // (From 3 stars a fast car is more likely still going the way it went: ahead counts for more.)
      let score = 100 - toC * (forFoot ? 1.2 : 0.4) - dist(ux, uz, p.x, p.z) * 0.2 + ahead * (40 + (forFoot || stars < FAST_AREA_STARS ? 0 : Math.min(30, sp)));
      // Clear the building they ran into before anything else.
      if (forFoot && s.building !== undefined && s.building >= 0 && p.key.startsWith(`b${s.building}:`)) score += 400 - dist(ux, uz, p.x, p.z);
      if (forFoot && s.roof !== undefined && s.roof >= 0 && p.key.startsWith('l')) score += 450 - dist(ux, uz, p.x, p.z);
      // A raid: the team sweeps the rooms (nearest officers first; a raid is worth crossing the area for).
      else if (forFoot && p.key.charCodeAt(0) === 98 /* b */ && this.raidOf(p.key)) score += 380 - dist(ux, uz, p.x, p.z) * 0.8;
      if (!forFoot) score += p.kind === 'perimeter' ? (s.lostFor < 25 ? 30 : 0) : s.lostFor < 25 ? 0 : 20;
      if (toC > r) score -= 40;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    if (best) {
      this.release(owner);
      this.claimed.set(best.key, owner);
    }
    return best;
  }
}
