import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { BOULEVARDS, CULDESACS, LANDMARKS, ONE_WAY, STAGGERS } from '../src/world/roadPlan';
import { createTrafficBrain, spawnPose, stepTraffic } from '../src/ai/traffic';
import { createVehicle, stepVehicle } from '../src/vehicle/vehicle';
import { Rng } from '../src/core/rng';
import type { AiContext } from '../src/ai/context';
import { nearestEdge } from '../src/ai/navigation';
import { segDist } from '../src/world/roadPlan';

/**
 * What breaks up the grid (roadPlan.ts): the diagonal boulevard with its three-phase junctions,
 * civic landmarks over two blocks, cul-de-sacs, staggered junctions and one-way lanes.
 */
const city = new City(1337);
const DT = 1 / 60;
const nobody = { x: 1e5, z: 1e5, vx: 0, vz: 0, heading: 0, vehicleId: null, onFoot: true, alive: true };

describe('the boulevard', () => {
  const bv = city.boulevards[0];

  it('links its junctions diagonally both ways, and is road all along', () => {
    expect(bv.nodes.length).toBe(BOULEVARDS[0].junctions.length);
    for (let k = 0; k + 1 < bv.nodes.length; k++) {
      expect(city.traffic.hasEdge(bv.nodes[k], bv.nodes[k + 1])).toBe(true);
      expect(city.traffic.hasEdge(bv.nodes[k + 1], bv.nodes[k])).toBe(true);
      const a = bv.pts[k];
      const b = bv.pts[k + 1];
      for (let t = 0.1; t < 0.95; t += 0.1) {
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        expect(city.isOnRoad(x, z)).toBe(true);
        expect(city.buildingAt(x, z)).toBe(-1);
      }
    }
  });

  it('no building stands on it or its pavements', () => {
    const half = bv.width / 2 + 4.5;
    for (const b of city.buildings) {
      for (const [x, z] of [[b.box.minX, b.box.minZ], [b.box.maxX, b.box.minZ], [b.box.minX, b.box.maxZ], [b.box.maxX, b.box.maxZ], [(b.box.minX + b.box.maxX) / 2, (b.box.minZ + b.box.maxZ) / 2]]) {
        for (let k = 0; k + 1 < bv.pts.length; k++) expect(segDist(x, z, bv.pts[k].x, bv.pts[k].z, bv.pts[k + 1].x, bv.pts[k + 1].z)).toBeGreaterThan(half);
      }
    }
    // ...and new buildings face it along the way.
    const facing = city.buildings.filter((b) => {
      const d0 = city.boulevardDist(b.door.x, b.door.z);
      const d1 = city.boulevardDist(b.door.x + Math.sin(b.door.facing) * 3, b.door.z + Math.cos(b.door.facing) * 3);
      return d0 < bv.width / 2 + 16 && d1 < d0 - 1;
    });
    expect(facing.length).toBeGreaterThan(6);
  });

  it('its junctions run three phases: one direction green at a time, each in turn', () => {
    for (const n of bv.nodes) {
      const seen = { x: 0, z: 0, d: 0 };
      for (let t = 0; t < 60; t += 0.25) {
        const g = (['x', 'z', 'd'] as const).filter((a) => city.lightState(n, a, t) === 'green');
        expect(g.length).toBeLessThanOrEqual(1);
        for (const a of g) seen[a]++;
      }
      expect(seen.x).toBeGreaterThan(0);
      expect(seen.z).toBeGreaterThan(0);
      expect(seen.d).toBeGreaterThan(0);
    }
  });

  it('a car drives its length in lane, stopping for the lights, without hitting anything', () => {
    const a = bv.nodes[0];
    const b = bv.nodes[1];
    const p = spawnPose(city, a, b, 0.35);
    const v = createVehicle(1, 'sedan', p.x, p.z, p.heading);
    v.driver = 'npc';
    const hp = v.health;
    const brain = createTrafficBrain(1, a, b);
    const rng = new Rng(1);
    let maxOff = 0;
    let reached = false;
    for (let s = 0; s < 120 / DT && !reached; s++) {
      // Keep going straight down the boulevard.
      const k = bv.nodes.indexOf(brain.to);
      if (k >= 0 && k + 1 < bv.nodes.length) brain.next = bv.nodes[k + 1];
      const ctx: AiContext = { city, time: s * DT, rng, vehicles: [v], peds: [], player: nobody };
      stepVehicle(v, stepTraffic(brain, v, ctx, DT), DT, city);
      if (brain.from === bv.nodes[bv.nodes.length - 2] || brain.to === bv.nodes[bv.nodes.length - 1]) maxOff = Math.max(maxOff, city.boulevardDist(v.x, v.z));
      if (Math.hypot(v.x - bv.pts[bv.pts.length - 1].x, v.z - bv.pts[bv.pts.length - 1].z) < 20) reached = true;
    }
    expect(reached).toBe(true);
    expect(maxOff).toBeLessThan(bv.width / 2);
    expect(v.health).toBe(hp);
  });

  it('pedestrians can cross it at its junctions (the ped graph is one piece)', () => {
    const g = city.peds;
    const seen = new Set<number>();
    const start = g.nodes.find((n) => g.neighbours(n.id).length > 0)!.id;
    const q = [start];
    seen.add(start);
    while (q.length) for (const m of g.neighbours(q.pop()!)) if (!seen.has(m)) seen.add(m), q.push(m);
    const linked = g.nodes.filter((n) => g.neighbours(n.id).length > 0).length;
    expect(seen.size).toBe(linked);
    // At least one crossing over the boulevard per junction it passes through mid-way.
    let over = 0;
    for (const n of g.nodes) for (const m of g.neighbours(n.id)) if (city.crossesBoulevard(n.x, n.z, g.nodes[m].x, g.nodes[m].z)) over++;
    expect(over / 2).toBeGreaterThanOrEqual(BOULEVARDS[0].junctions.length - 1);
  });
});

describe('landmarks', () => {
  it('each is one big walk-in building on two blocks, the street between them closed', () => {
    expect(city.landmarks.length).toBe(LANDMARKS.length);
    for (const l of city.landmarks) {
      const b = city.buildings[l.building];
      expect(b.landmark).toBe(city.landmarks.indexOf(l));
      expect(b.style).toBe(l.kind);
      expect(city.closed.get(l.closedKey)).toBe('civic');
      // Inside its site, and far bigger than an ordinary building.
      expect(b.box.minX).toBeGreaterThanOrEqual(l.site.minX);
      expect(b.box.maxX).toBeLessThanOrEqual(l.site.maxX);
      expect(b.box.minZ).toBeGreaterThanOrEqual(l.site.minZ);
      expect(b.box.maxZ).toBeLessThanOrEqual(l.site.maxZ);
      expect((b.box.maxX - b.box.minX) * (b.box.maxZ - b.box.minZ)).toBeGreaterThan(2400);
      // Nothing else on the site.
      for (const o of city.buildings) {
        if (o === b) continue;
        const cx = (o.box.minX + o.box.maxX) / 2;
        const cz = (o.box.minZ + o.box.maxZ) / 2;
        expect(cx > l.site.minX && cx < l.site.maxX && cz > l.site.minZ && cz < l.site.maxZ).toBe(false);
      }
      // The closed street is paved over (no traffic edge across it).
      const [r, sg] = l.closedKey.slice(1).split(',').map(Number);
      const a = l.closedKey[0] === 'x' ? city.nodeAt[r][sg] : city.nodeAt[sg][r];
      const c = l.closedKey[0] === 'x' ? city.nodeAt[r][sg + 1] : city.nodeAt[sg + 1][r];
      expect(city.traffic.hasEdge(a, c)).toBe(false);
      // You can walk up to the door from the street: out in front is walkable ground, not water or a wall.
      const f = b.door.facing;
      for (let d = 1; d < 6; d++) {
        const x = b.door.x + Math.sin(f) * d;
        const z = b.door.z + Math.cos(f) * d;
        expect(city.buildingAt(x, z)).toBe(-1);
        expect(city.waterAt(x, z)).toBeFalsy();
      }
    }
  });

  it('the hospital campus is a hospital (somewhere to wake up), and no landmark is a shop', () => {
    const hosp = city.landmarks.find((l) => l.kind === 'hospital')!;
    expect(city.locations.some((loc) => loc.kind === 'hospital' && loc.building === city.buildings[hosp.building])).toBe(true);
    for (const loc of city.locations) if (loc.building.landmark !== undefined) expect(loc.kind).toBe('hospital');
  });
});

describe('cul-de-sacs, staggered junctions, one-way lanes', () => {
  it('a cul-de-sac is road to its turning circle, then a footpath; no traffic edge runs through', () => {
    expect(city.culdesacs.length).toBe(CULDESACS.length);
    for (const c of city.culdesacs) {
      expect(city.closed.get(c.key)).toBe('culdesac');
      expect(city.isOnRoad(c.bulb.x, c.bulb.z)).toBe(true);
      // The turning circle is wider than the street.
      const R = c.axis === 'x' ? city.roadsX[c.road] : city.roadsZ[c.road];
      expect(c.bulb.r * 2).toBeGreaterThan(R.width);
      const px = (c.path.minX + c.path.maxX) / 2;
      const pz = (c.path.minZ + c.path.maxZ) / 2;
      // Halfway down the footpath: not road.
      expect(city.isOnRoad(px, pz)).toBe(false);
      const a = c.axis === 'x' ? city.nodeAt[c.road][c.seg] : city.nodeAt[c.seg][c.road];
      const b = c.axis === 'x' ? city.nodeAt[c.road][c.seg + 1] : city.nodeAt[c.seg + 1][c.road];
      expect(city.traffic.hasEdge(a, b) || city.traffic.hasEdge(b, a)).toBe(false);
      // Nobody parks in the turning circle.
      expect(city.noParking(c.bulb.x, c.bulb.z)).toBe(true);
    }
  });

  it('staggered junctions: the side street stops at the avenue and goes on one street over', () => {
    for (const k of STAGGERS) expect(city.closed.get(k)).toBe('park');
  });

  it('one-way lanes are linked one way only, and the network is still all reachable', () => {
    for (const [key, dir] of ONE_WAY) {
      const [r, sg] = key.slice(1).split(',').map(Number);
      const lo = key[0] === 'x' ? city.nodeAt[r][sg] : city.nodeAt[sg][r];
      const hi = key[0] === 'x' ? city.nodeAt[r][sg + 1] : city.nodeAt[sg + 1][r];
      const [from, to] = dir > 0 ? [lo, hi] : [hi, lo];
      expect(city.traffic.hasEdge(from, to), key).toBe(true);
      expect(city.traffic.hasEdge(to, from), key).toBe(false);
      // Police find it (nearestEdge looks at one-way stretches too).
      const na = city.traffic.nodes[from];
      const nb = city.traffic.nodes[to];
      const e = nearestEdge(city, (na.x + nb.x) / 2, (na.z + nb.z) / 2);
      expect([e.a, e.b].sort()).toEqual([from, to].sort());
    }
    // Every linked node can reach and be reached from every other (no trap in the one-way maze).
    const g = city.traffic;
    const linked = g.nodes.filter((n) => g.neighbours(n.id).length > 0);
    const reach = (start: number, back: boolean) => {
      const into: number[][] = g.nodes.map(() => []);
      for (const n of g.nodes) for (const m of g.neighbours(n.id)) into[m].push(n.id);
      const seen = new Set([start]);
      const q = [start];
      while (q.length) for (const m of back ? into[q.pop()!] : g.neighbours(q.pop()!)) if (!seen.has(m)) seen.add(m), q.push(m);
      return seen.size;
    };
    expect(reach(linked[0].id, false)).toBe(linked.length);
    expect(reach(linked[0].id, true)).toBe(linked.length);
  });

  it('the same seed builds the same plan', () => {
    const again = new City(1337);
    expect(again.buildings.length).toBe(city.buildings.length);
    expect(again.props.length).toBe(city.props.length);
    expect(again.traffic.nodes.length).toBe(city.traffic.nodes.length);
    expect(again.landmarks.map((l) => city.buildings[l.building].box)).toEqual(city.landmarks.map((l) => city.buildings[l.building].box));
  });
});
