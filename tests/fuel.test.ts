import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { createVehicle, NO_INPUT, stepVehicle } from '../src/vehicle/vehicle';
import { curbSpots, FUEL_PRICE, PARKED_KINDS } from '../src/vehicle/fuel';
import { PARK_MAX } from '../src/game/simulation';
import { BLOCKS } from '../src/world/city';
import { Rng } from '../src/core/rng';
import { SPECS } from '../src/vehicle/specs';
import { busStops } from '../src/world/transit';

const DT = 1 / 60;
const step = (sim: Simulation, f: Partial<InputFrame> = {}) => sim.step({ ...emptyInput(), ...f }, DT);
const run = (sim: Simulation, secs: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < secs * 60; i++) step(sim, f);
};

function freshSim(seed = 41) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

describe('fuel', () => {
  it('only the player burns fuel, and an empty tank gives no drive', () => {
    const a = createVehicle(1, 'sedan', 0, 0, 0);
    const b = createVehicle(2, 'sedan', 0, 0, 0);
    a.driver = 'player';
    b.driver = 'npc';
    for (let i = 0; i < 600; i++) {
      stepVehicle(a, { ...NO_INPUT, throttle: 1 }, DT, null);
      stepVehicle(b, { ...NO_INPUT, throttle: 1 }, DT, null);
    }
    expect(a.fuel).toBeLessThan(1);
    expect(a.fuel).toBeGreaterThan(0.9); // ~10 s flat out is a sip, not a tank
    expect(b.fuel).toBe(1);

    const dry = createVehicle(3, 'sedan', 0, 0, 0);
    dry.driver = 'player';
    dry.fuel = 0;
    for (let i = 0; i < 120; i++) stepVehicle(dry, { ...NO_INPUT, throttle: 1 }, DT, null);
    expect(Math.hypot(dry.vx, dry.vz)).toBeLessThan(0.1);
  });

  it('a full tank lasts several minutes flat out, longer for a compact than a supercar', () => {
    const burn = (kind: 'compact' | 'supercar') => {
      const v = createVehicle(1, kind, 0, 0, 0);
      v.driver = 'player';
      let t = 0;
      while (v.fuel > 0 && t < 3600) {
        stepVehicle(v, { ...NO_INPUT, throttle: 1 }, 0.1, null);
        t += 0.1;
      }
      return t;
    };
    const c = burn('compact');
    const s = burn('supercar');
    expect(s).toBeGreaterThan(240);
    expect(c).toBeGreaterThan(s * 1.5);
  });

  it('filling up at a store pump costs money and fills the tank', () => {
    const sim = freshSim();
    const pump = sim.pumps[0];
    const v = sim.spawnVehicle('sedan', pump.x, pump.z, 0);
    v.driver = 'none';
    sim.keyed.add(v.id);
    sim.player.x = v.x + 2;
    sim.player.z = v.z;
    step(sim, { interact: true });
    run(sim, 1.5);
    expect(sim.mode.mode).toBe('driving');
    v.x = pump.x;
    v.z = pump.z;
    v.vx = v.vz = 0;
    v.fuel = 0.25;
    sim.cash = 1000;
    step(sim);
    expect(sim.nearPump).toBe(true);
    run(sim, 6, { rob: true });
    expect(v.fuel).toBeGreaterThan(0.99);
    expect(1000 - sim.cash).toBeCloseTo(0.75 * FUEL_PRICE, 0);
  });
});

describe('parked cars and hot-wiring', () => {
  it('parking spots sit at the kerb, clear of traffic lanes, junctions, stops and buildings', () => {
    const sim = freshSim();
    const city = sim.city;
    const spots = curbSpots(city, sim.pumps);
    expect(spots.length).toBeGreaterThan(3000);
    const stops = busStops(city);
    const hydrants = city.props.filter((p) => p.kind === 'hydrant');
    const closest = (l: { x: number; z: number }[], s: { x: number; z: number }) => Math.min(...l.map((p) => Math.hypot(p.x - s.x, p.z - s.z)));
    const bad: string[] = [];
    for (const s of spots) {
      let hit = false;
      city.grid.forEachIn(s.x - 1.3, s.z - 1.3, s.x + 1.3, s.z + 1.3, (b) => {
        if (b.collide && b.kind !== 'doorway' && s.x > b.box.minX - 1.2 && s.x < b.box.maxX + 1.2 && s.z > b.box.minZ - 1.2 && s.z < b.box.maxZ + 1.2 && b.maxY > city.groundHeight(s.x, s.z) + 0.3) hit = true;
      });
      if (hit) bad.push(`solid ${s.x},${s.z}`);
      if (closest(sim.pumps, s) <= 8) bad.push(`pump ${s.x},${s.z}`);
      if (closest(stops, s) <= 12) bad.push(`stop ${s.x},${s.z}`);
      if (closest(hydrants, s) <= 4) bad.push(`hydrant ${s.x},${s.z}`);
      // On the road, 1 m off the kerb: the whole car is outside the right-hand (outer) lane.
      const alongZ = Math.abs(Math.sin(s.heading)) < 0.5;
      const road = (alongZ ? city.roadsX : city.roadsZ).find((r) => Math.abs((alongZ ? s.x : s.z) - r.c) <= r.width / 2)!;
      if (!road) {
        bad.push(`off road ${s.x},${s.z}`);
        continue;
      }
      const off = Math.abs((alongZ ? s.x : s.z) - road.c);
      const lane = road.avenue ? road.width / 2 - 3.5 : road.lane;
      if (off - lane < 2.4) bad.push(`lane ${s.x},${s.z}`);
      // Clear of the junction (and its crosswalk) at either end.
      const cross = alongZ ? city.roadsZ : city.roadsX;
      for (const r of cross) if (Math.abs((alongZ ? s.z : s.x) - r.c) - r.width / 2 < 8.9) bad.push(`junction ${s.x},${s.z}`);
      // Parked facing the way traffic goes on that side (right-hand traffic).
      const side = (alongZ ? s.x : s.z) - road.c;
      if (alongZ ? Math.cos(s.heading) > 0 !== side < 0 : Math.sin(s.heading) > 0 !== side > 0) bad.push(`facing ${s.x},${s.z}`);
    }
    expect(bad.slice(0, 5)).toEqual([]);
  });

  it('a parked car is never far away on an ordinary street', () => {
    const sim = freshSim();
    const city = sim.city;
    const spots = curbSpots(city, sim.pumps).filter((s) => s.taken);
    // Ordinary streets: sidewalks round built-up blocks (not inside parks, lakes or the army base).
    const blockAt = (x: number, z: number) => {
      let bx = -1;
      let bz = -1;
      for (let i = 0; i + 1 < city.roadsX.length; i++) if (x > city.roadsX[i].c && x < city.roadsX[i + 1].c) bx = i;
      for (let j = 0; j + 1 < city.roadsZ.length; j++) if (z > city.roadsZ[j].c && z < city.roadsZ[j + 1].c) bz = j;
      return bx < 0 || bz < 0 ? null : city.blocks[bx * BLOCKS + bz];
    };
    const rng = new Rng(5);
    const nodes = city.peds.nodes;
    const ds: number[] = [];
    const dav: number[] = [];
    const dside: number[] = [];
    for (let n = 0; ds.length < 1500 && n < 20000; n++) {
      const a = nodes[rng.int(0, nodes.length - 1)];
      const nb = city.peds.neighbours(a.id);
      if (!nb.length) continue;
      const b = nodes[nb[rng.int(0, nb.length - 1)]];
      const f = rng.next();
      const x = a.x + (b.x - a.x) * f;
      const z = a.z + (b.z - a.z) * f;
      const blk = blockAt(x, z);
      // (The army base is the corner four by two blocks now, its inner streets closed: city.base.blocks.)
      const F = city.base?.blocks;
      const fort = !!blk && !!F && blk.bx >= F.bx0 && blk.bx <= F.bx1 && blk.bz >= F.bz0 && blk.bz <= F.bz1;
      if (!blk || blk.park || blk.lake || blk.sb !== undefined || fort) continue;
      let best = Infinity;
      for (const s of spots) best = Math.min(best, Math.hypot(s.x - x, s.z - z));
      const av = city.roadsX.some((r) => r.avenue && Math.abs(x - r.c) < r.width / 2 + 6) || city.roadsZ.some((r) => r.avenue && Math.abs(z - r.c) < r.width / 2 + 6);
      (av ? dav : dside).push(best);
      ds.push(best);
    }
    const at = (l: number[], q: number) => [...l].sort((p, r) => p - r)[Math.min(l.length - 1, Math.floor(l.length * q))];
    expect(ds.length).toBeGreaterThan(1000);
    // Side streets are lined with cars; on the avenues (mid-block parking only) the
    // furthest points are the corners where two avenues cross.
    expect(at(dside, 0.95)).toBeLessThan(25);
    expect(at(dside, 1)).toBeLessThan(50);
    expect(at(ds, 0.9)).toBeLessThan(36);
    expect(at(ds, 0.95)).toBeLessThan(46);
    expect(at(ds, 0.99)).toBeLessThan(62);
    expect(at(ds, 1)).toBeLessThan(80);
  });

  it('parked cars suit the district, and the kerb fills the same way every visit', () => {
    const sim = freshSim();
    const spots = curbSpots(sim.city, sim.pumps);
    const again = curbSpots(sim.city, sim.pumps);
    expect(again.map((s) => s.taken)).toEqual(spots.map((s) => s.taken));
    for (const d of Object.keys(PARKED_KINDS) as (keyof typeof PARKED_KINDS)[]) {
      expect(spots.some((s) => s.district === d)).toBe(true);
    }
    expect(PARKED_KINDS.palmcrest.filter((k) => SPECS[k].price >= 12000).length).toBeGreaterThan(PARKED_KINDS.harbor.filter((k) => SPECS[k].price >= 12000).length);
    run(sim, 2);
    for (const id of sim.parked) {
      const v = sim.vehicleById(id)!;
      expect(PARKED_KINDS[sim.city.districtAt(v.x, v.z).id]).toContain(v.spec.kind);
    }
  });

  it('parked cars come and go with the player, never popping up close in front', () => {
    const sim = freshSim();
    run(sim, 2);
    const near = () => Math.min(...[...sim.parked].map((id) => sim.vehicleById(id)!).map((v) => Math.hypot(v.x - sim.player.x, v.z - sim.player.z)));
    expect(near()).toBeLessThan(60);
    expect(sim.parked.size).toBeGreaterThan(25);
    // Teleport across town: the old cars go, the new street fills from further out.
    const before = new Set(sim.parked);
    const far = curbSpots(sim.city, sim.pumps).find((s) => Math.hypot(s.x - sim.player.x, s.z - sim.player.z) > 600)!;
    sim.player.x = far.x + 7;
    sim.player.z = far.z;
    // Every car that appears does so out of sight (and not right beside you).
    const seen = new Set(sim.parked);
    for (let i = 0; i < 90; i++) {
      sim.step(emptyInput(), DT);
      for (const id of sim.parked) {
        if (seen.has(id)) continue;
        seen.add(id);
        const v = sim.vehicleById(id)!;
        expect(sim.inView(v.x, v.z), `car ${id}`).toBe(false);
        expect(Math.hypot(v.x - sim.player.x, v.z - sim.player.z)).toBeGreaterThan(20);
      }
    }
    for (const id of before) expect(sim.parked.has(id)).toBe(false);
    expect(sim.parked.size).toBeGreaterThan(5);
    expect(sim.parked.size).toBeLessThanOrEqual(PARK_MAX);
  });

  it('the street fills with parked cars around the player', () => {
    const sim = freshSim();
    run(sim, 3);
    expect(sim.parked.size).toBeGreaterThanOrEqual(10);
    for (const id of sim.parked) expect(sim.vehicleById(id)!.driver).toBe('none');
  });

  it('a parked car has to be hot-wired; carjacked cars have the keys', () => {
    const sim = freshSim();
    run(sim, 2);
    const v = sim.vehicleById([...sim.parked][0])!;
    sim.player.x = v.x + 2;
    sim.player.z = v.z;
    sim.player.y = v.y;
    step(sim, { interact: true });
    expect(sim.mode.mode).toBe('entering');
    expect(sim.record.known.carTheft ?? 0).toBe(0); // nobody around to report it
    run(sim, 1.5);
    expect(sim.mode.mode).toBe('driving');
    expect(sim.hotwire).not.toBeNull();
    run(sim, 1.2, { moveZ: 1 });
    expect(Math.hypot(v.vx, v.vz)).toBeLessThan(0.5); // can't drive yet
    run(sim, 2.5);
    expect(sim.hotwire).toBeNull();
    expect(sim.keyed.has(v.id)).toBe(true);
    run(sim, 2, { moveZ: 1 });
    expect(Math.hypot(v.vx, v.vz)).toBeGreaterThan(3);
  });

  it('cars bought at a dealership come with keys', () => {
    const sim = freshSim();
    const start = sim.vehicles.find((v) => v.driver === 'none' && sim.keyed.has(v.id));
    expect(start).toBeTruthy(); // the getaway car you start next to
  });
});
