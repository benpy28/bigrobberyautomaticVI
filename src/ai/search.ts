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

export function searchAreaRadius(stars: number, lostFor: number): number {
  // Five stars and up: the whole city (well, everything within a long drive of where you were seen).
  if (stars >= 5) return 750;
  return Math.min(45 + stars * 18 + lostFor * 2.5, 220);
}

export class SearchCoordinator {
  /** key -> time the point was last checked. */
  readonly checked = new Map<string, number>();
  /** key -> unit / officer id that is heading there. */
  readonly claimed = new Map<string, number>();
  private footSpots: SearchPoint[] = [];
  private rooms = new Map<number, SearchPoint[]>();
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
  }

  markChecked(key: string, time: number): void {
    this.checked.set(key, time);
    this.claimed.delete(key);
  }

  release(owner: number): void {
    for (const [k, o] of this.claimed) if (o === owner) this.claimed.delete(k);
  }

  /**
   * Spots to check inside a building: a grid across the ground floor, clear of
   * furniture, from the door to the back wall.
   */
  roomPoints(building: number): SearchPoint[] {
    const cached = this.rooms.get(building);
    if (cached) return cached;
    const f = this.city.buildings[building].frame;
    const base = this.city.buildings[building].base;
    const out: SearchPoint[] = [];
    let k = 0;
    for (const dd of [0.3, 0.6, 0.88]) {
      for (const uu of [-0.32, 0, 0.32]) {
        const d = Math.max(1.5, Math.min(f.depth - 1.2, f.depth * dd));
        const u = f.width * uu;
        const x = f.ox + f.ix * d + f.ux * u;
        const z = f.oz + f.iz * d + f.uz * u;
        let blocked = false;
        this.city.forEachSolidNear(x, z, 0.6, base + 0.2, base + 1.8, (b) => {
          if (circleVsAABB(x, z, 0.6, b.box).hit) blocked = true;
        });
        if (!blocked) out.push({ key: `b${building}:${k++}`, kind: 'foot', x, z });
      }
    }
    this.rooms.set(building, out);
    return out;
  }

  /** Points worth checking right now. */
  points(s: SearchState, stars: number, forFoot: boolean): SearchPoint[] {
    const c = searchCentre(s);
    const r = searchAreaRadius(stars, s.lostFor);
    const out: SearchPoint[] = [];
    if (forFoot) {
      // The building they were last seen going into comes first.
      if (s.building !== undefined && s.building >= 0) out.push(...this.roomPoints(s.building));
      // Up on a roof: the ladders down come first (they wait at the foot; the helicopter has the roof).
      if (s.roof !== undefined && s.roof >= 0) out.push(...this.roofPoints(s.roof, s.lastX, s.lastZ));
      for (const p of this.footSpots) if (dist(p.x, p.z, c.x, c.z) < r * 0.7) out.push(p);
      return out;
    }
    for (const n of this.city.traffic.nodes) {
      if (!this.city.traffic.edges[n.id].length) continue;
      const d = dist(n.x, n.z, c.x, c.z);
      if (d > r * 1.15) continue;
      out.push({ key: `n${n.id}`, kind: d > r * 0.7 ? 'perimeter' : 'interior', x: n.x, z: n.z });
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
    const r = searchAreaRadius(stars, s.lostFor);
    const sp = Math.hypot(s.lastVx, s.lastVz);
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
      let score = 100 - toC * (forFoot ? 1.2 : 0.4) - dist(ux, uz, p.x, p.z) * 0.2 + ahead * 40;
      // Clear the building they ran into before anything else.
      if (forFoot && s.building !== undefined && s.building >= 0 && p.key.startsWith(`b${s.building}:`)) score += 400 - dist(ux, uz, p.x, p.z);
      if (forFoot && s.roof !== undefined && s.roof >= 0 && p.key.startsWith('l')) score += 450 - dist(ux, uz, p.x, p.z);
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
