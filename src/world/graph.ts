/** Directed waypoint graph used by traffic (road lanes) and pedestrians (sidewalks). */
export interface GraphNode {
  id: number;
  x: number;
  z: number;
  /** Grid coordinates for intersections (traffic graph) or block corners (ped graph). */
  gx: number;
  gz: number;
}

/** Bucket size (m) of the nearest-node index. */
const BUCKET = 40;

function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export class WaypointGraph {
  readonly nodes: GraphNode[] = [];
  readonly edges: number[][] = [];

  addNode(x: number, z: number, gx = 0, gz = 0): number {
    const id = this.nodes.length;
    this.nodes.push({ id, x, z, gx, gz });
    this.edges.push([]);
    this.buckets = null;
    return id;
  }

  addEdge(a: number, b: number, bidirectional = true): void {
    if (!this.edges[a].includes(b)) this.edges[a].push(b);
    if (bidirectional && !this.edges[b].includes(a)) this.edges[b].push(a);
    this.buckets = null;
  }

  /** Remove the link a -> b (and b -> a too unless `oneWay`). */
  removeEdge(a: number, b: number, oneWay = false): void {
    const i = this.edges[a].indexOf(b);
    if (i >= 0) this.edges[a].splice(i, 1);
    if (!oneWay) {
      const k = this.edges[b].indexOf(a);
      if (k >= 0) this.edges[b].splice(k, 1);
    }
    this.buckets = null;
  }

  /** Is there a link a -> b? */
  hasEdge(a: number, b: number): boolean {
    return this.edges[a].includes(b);
  }

  neighbours(id: number): readonly number[] {
    return this.edges[id];
  }

  /**
   * Nearest linked node. Uses a uniform bucket grid (built on first use) and searches outwards
   * ring by ring, so it costs a few dozen distance checks instead of one per node (the ped graph
   * has thousands and this runs for every spawn). Same answer as a full scan, ties included
   * (the lowest id wins).
   */
  nearest(x: number, z: number, filter?: (n: GraphNode) => boolean): number {
    if (filter) return this.nearestScan(x, z, filter);
    const bk = this.buckets ?? this.buildBuckets();
    if (!bk.cells.length) return -1;
    const cs = BUCKET;
    const cx = clampInt(Math.floor((x - bk.minX) / cs), 0, bk.nx - 1);
    const cz = clampInt(Math.floor((z - bk.minZ) / cs), 0, bk.nz - 1);
    let best = -1;
    let bestD = Infinity;
    const maxRing = Math.max(bk.nx, bk.nz);
    for (let ring = 0; ring <= maxRing; ring++) {
      // Every node in this ring or beyond is at least this far away (from a point clamped into
      // the grid, the bound only gets looser for points outside it).
      if (best >= 0) {
        const gap = (ring - 1) * cs + Math.min(x - (bk.minX + cx * cs), bk.minX + (cx + 1) * cs - x, z - (bk.minZ + cz * cs), bk.minZ + (cz + 1) * cs - z);
        if (gap > 0 && gap * gap > bestD) break;
      }
      for (let ix = cx - ring; ix <= cx + ring; ix++) {
        if (ix < 0 || ix >= bk.nx) continue;
        const edge = ix === cx - ring || ix === cx + ring;
        for (let iz = cz - ring; iz <= cz + ring; iz += edge ? 1 : 2 * ring) {
          if (iz < 0 || iz >= bk.nz) continue;
          const list = bk.cells[ix * bk.nz + iz];
          for (let k = 0; k < list.length; k++) {
            const n = this.nodes[list[k]];
            const d = (n.x - x) ** 2 + (n.z - z) ** 2;
            if (d < bestD || (d === bestD && n.id < best)) {
              bestD = d;
              best = n.id;
            }
          }
          if (ring === 0) break;
        }
      }
    }
    return best;
  }

  private nearestScan(x: number, z: number, filter: (n: GraphNode) => boolean): number {
    let best = -1;
    let bestD = Infinity;
    for (const n of this.nodes) {
      // A node with no links (a junction inside a park) is never somewhere to go.
      if (!this.edges[n.id].length) continue;
      if (!filter(n)) continue;
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = n.id;
      }
    }
    return best;
  }

  private buckets: { minX: number; minZ: number; nx: number; nz: number; cells: number[][] } | null = null;

  private buildBuckets(): NonNullable<WaypointGraph['buckets']> {
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const n of this.nodes) {
      if (!this.edges[n.id].length) continue;
      minX = Math.min(minX, n.x);
      minZ = Math.min(minZ, n.z);
      maxX = Math.max(maxX, n.x);
      maxZ = Math.max(maxZ, n.z);
    }
    if (minX === Infinity) return (this.buckets = { minX: 0, minZ: 0, nx: 0, nz: 0, cells: [] });
    const nx = Math.floor((maxX - minX) / BUCKET) + 1;
    const nz = Math.floor((maxZ - minZ) / BUCKET) + 1;
    const cells: number[][] = Array.from({ length: nx * nz }, () => []);
    for (const n of this.nodes) {
      if (!this.edges[n.id].length) continue;
      cells[Math.floor((n.x - minX) / BUCKET) * nz + Math.floor((n.z - minZ) / BUCKET)].push(n.id);
    }
    return (this.buckets = { minX, minZ, nx, nz, cells });
  }

  edgeLength(a: number, b: number): number {
    const na = this.nodes[a];
    const nb = this.nodes[b];
    return Math.hypot(nb.x - na.x, nb.z - na.z);
  }

  /** A* shortest path. Returns node ids from start to goal inclusive, or [] if unreachable. */
  findPath(start: number, goal: number): number[] {
    if (start === goal) return [start];
    const n = this.nodes.length;
    const g = new Float64Array(n).fill(Infinity);
    const f = new Float64Array(n).fill(Infinity);
    const came = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const open: number[] = [start];
    const goalNode = this.nodes[goal];
    const h = (id: number) => Math.hypot(this.nodes[id].x - goalNode.x, this.nodes[id].z - goalNode.z);
    g[start] = 0;
    f[start] = h(start);
    while (open.length) {
      // Small graphs: linear scan for the lowest f is fine and deterministic.
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]] || (f[open[i]] === f[open[bi]] && open[i] < open[bi])) bi = i;
      const cur = open[bi];
      open.splice(bi, 1);
      if (cur === goal) {
        const path = [cur];
        let c = cur;
        while (came[c] !== -1) {
          c = came[c];
          path.push(c);
        }
        return path.reverse();
      }
      closed[cur] = 1;
      for (const nb of this.edges[cur]) {
        if (closed[nb]) continue;
        const tg = g[cur] + this.edgeLength(cur, nb);
        if (tg < g[nb]) {
          came[nb] = cur;
          g[nb] = tg;
          f[nb] = tg + h(nb);
          if (!open.includes(nb)) open.push(nb);
        }
      }
    }
    return [];
  }

  pathLength(path: readonly number[]): number {
    let len = 0;
    for (let i = 1; i < path.length; i++) len += this.edgeLength(path[i - 1], path[i]);
    return len;
  }
}

/**
 * Pick the next node when arriving at `at` coming from `from`. Avoids U-turns
 * unless it is a dead end. `r` is a [0,1) random number (deterministic RNG).
 */
export function chooseNextNode(graph: WaypointGraph, from: number, at: number, r: number): number {
  const opts = graph.neighbours(at).filter((n) => n !== from);
  if (opts.length === 0) return from;
  return opts[Math.min(opts.length - 1, Math.floor(r * opts.length))];
}
