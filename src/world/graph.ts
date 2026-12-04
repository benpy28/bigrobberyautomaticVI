/** Directed waypoint graph used by traffic (road lanes) and pedestrians (sidewalks). */
export interface GraphNode {
  id: number;
  x: number;
  z: number;
  /** Grid coordinates for intersections (traffic graph) or block corners (ped graph). */
  gx: number;
  gz: number;
}

export class WaypointGraph {
  readonly nodes: GraphNode[] = [];
  readonly edges: number[][] = [];

  addNode(x: number, z: number, gx = 0, gz = 0): number {
    const id = this.nodes.length;
    this.nodes.push({ id, x, z, gx, gz });
    this.edges.push([]);
    return id;
  }

  addEdge(a: number, b: number, bidirectional = true): void {
    if (!this.edges[a].includes(b)) this.edges[a].push(b);
    if (bidirectional && !this.edges[b].includes(a)) this.edges[b].push(a);
  }

  neighbours(id: number): readonly number[] {
    return this.edges[id];
  }

  nearest(x: number, z: number, filter?: (n: GraphNode) => boolean): number {
    let best = -1;
    let bestD = Infinity;
    for (const n of this.nodes) {
      // A node with no links (a junction inside a park) is never somewhere to go.
      if (!this.edges[n.id].length) continue;
      if (filter && !filter(n)) continue;
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = n.id;
      }
    }
    return best;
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
