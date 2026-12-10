/**
 * GPS route to the waypoint along the traffic graph (pure; tests/guide.test.ts). The minimap draws it
 * to whatever the maps point at. A* over a few hundred junctions: `GpsRoute` recomputes at most every REROUTE
 * seconds (at once for a new target).
 */
import type { WaypointGraph } from '../world/graph';

export const REROUTE = 1.5;

export interface Pt {
  x: number;
  z: number;
}

const d2 = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

/** From (px, pz) through the junctions to (wx, wz); [] if there's no road route. */
export function gpsRoute(graph: WaypointGraph, px: number, pz: number, wx: number, wz: number): Pt[] {
  const a = graph.nearest(px, pz);
  const b = graph.nearest(wx, wz);
  if (a < 0 || b < 0) return [];
  const path = graph.findPath(a, b);
  if (!path.length) return [];
  const nodes = path.map((id) => graph.nodes[id]);
  // Don't send you back to a junction behind you, or on past the waypoint to the next one.
  if (nodes.length >= 2 && d2(px, pz, nodes[1].x, nodes[1].z) < d2(nodes[0].x, nodes[0].z, nodes[1].x, nodes[1].z)) nodes.shift();
  const n = nodes.length;
  if (n >= 2 && d2(wx, wz, nodes[n - 2].x, nodes[n - 2].z) < d2(nodes[n - 2].x, nodes[n - 2].z, nodes[n - 1].x, nodes[n - 1].z)) nodes.pop();
  return [{ x: px, z: pz }, ...nodes.map((q) => ({ x: q.x, z: q.z })), { x: wx, z: wz }];
}

/** The route, kept and recomputed at most every REROUTE s (or at once when the waypoint moves). */
export class GpsRoute {
  pts: Pt[] = [];
  private at = -Infinity;
  private wx = NaN;
  private wz = NaN;

  update(graph: WaypointGraph, now: number, px: number, pz: number, w: Pt | null): Pt[] {
    if (!w) {
      this.pts = [];
      this.wx = NaN;
      return this.pts;
    }
    // A new target (moved over 30 m: a walking contract target only re-routes on the clock).
    if (!(Math.hypot(w.x - this.wx, w.z - this.wz) <= 30) || now - this.at >= REROUTE) {
      this.pts = gpsRoute(graph, px, pz, w.x, w.z);
      this.at = now;
      this.wx = w.x;
      this.wz = w.z;
    } else if (this.pts.length) this.pts[0] = { x: px, z: pz };
    return this.pts;
  }
}

/** No route once you're this close (m), or well inside the target's zone. */
export const GPS_DONE = 25;

export function routeWanted(px: number, pz: number, t: { x: number; z: number; area?: number } | null): boolean {
  if (!t) return false;
  return Math.hypot(t.x - px, t.z - pz) > Math.max(GPS_DONE, (t.area ?? 0) * 0.6);
}
