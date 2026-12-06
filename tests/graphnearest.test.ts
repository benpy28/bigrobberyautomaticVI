import { describe, expect, it } from 'vitest';
import { WaypointGraph } from '../src/world/graph';
import { City } from '../src/world/city';
import { Rng } from '../src/core/rng';

/** The bucket-grid nearest() must give exactly what a full scan gives (ties: lowest id). */
function scan(g: WaypointGraph, x: number, z: number): number {
  let best = -1;
  let bestD = Infinity;
  for (const n of g.nodes) {
    if (!g.edges[n.id].length) continue;
    const d = (n.x - x) ** 2 + (n.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = n.id;
    }
  }
  return best;
}

describe('WaypointGraph.nearest', () => {
  it('matches a full scan on the city graphs, inside and outside the map', () => {
    const city = new City(5);
    const rng = new Rng(9);
    for (const g of [city.traffic, city.peds]) {
      for (let i = 0; i < 3000; i++) {
        const x = rng.range(-2200, 900);
        const z = rng.range(-1500, 1500);
        expect(g.nearest(x, z)).toBe(scan(g, x, z));
      }
      // Exactly on nodes too.
      for (let i = 0; i < 200; i++) {
        const n = g.nodes[rng.int(0, g.nodes.length - 1)];
        expect(g.nearest(n.x, n.z)).toBe(scan(g, n.x, n.z));
      }
    }
  });

  it('breaks ties by lowest id, skips unlinked nodes and sees nodes added later', () => {
    const g = new WaypointGraph();
    const a = g.addNode(10, 0);
    const b = g.addNode(-10, 0);
    const lone = g.addNode(0, 1);
    g.addEdge(a, b);
    expect(g.nearest(0, 0)).toBe(a);
    expect(g.nearest(0, 1)).toBe(a); // the unlinked node right there doesn't count
    const c = g.addNode(500, 500);
    const d = g.addNode(501, 500);
    g.addEdge(c, d);
    expect(g.nearest(480, 490)).toBe(c);
    g.addEdge(lone, a);
    expect(g.nearest(0, 1)).toBe(lone);
    expect(new WaypointGraph().nearest(0, 0)).toBe(-1);
  });
});
