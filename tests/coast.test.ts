import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { COAST_BUMPS, coastOffset } from '../src/world/coast';
import { inShape } from '../src/world/shapes';
import { Rng } from '../src/core/rng';
import { CAR_SEA_REACH, createVehicle, stepVehicle, NO_INPUT } from '../src/vehicle/vehicle';
import { stepBoat } from '../src/vehicle/boat';
import { LANDING_REACH, Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';

/** The natural edges of the city: the curved coast, the big lake, the bends of the river and canals. */
const city = new City(41);
const DT = 1 / 60;

describe('the coast and the water', () => {
  it('the coast is curved: a headland, a rocky point and coves, and it stays put at the pier and marina', () => {
    const base = city.beach.maxX;
    const off = (z: number) => city.coastX(z) - base;
    expect(off(770)).toBeGreaterThan(100); // Gull Head
    expect(off(-820)).toBeGreaterThan(60); // Rook Point
    expect(off(330)).toBeLessThan(-12); // Shell Cove
    expect(off(-245)).toBeLessThan(-12); // Driftwood Cove
    for (let z = -40; z <= 150; z += 10) expect(Math.abs(coastOffset(z))).toBeLessThan(0.01); // pier + marina
    // Smooth: no cliff in the line from one metre to the next.
    for (let z = city.bounds.minZ - 300; z < city.bounds.maxZ + 300; z += 1) expect(Math.abs(city.coastX(z + 1) - city.coastX(z))).toBeLessThan(6);
    expect(COAST_BUMPS.filter((b) => b.name).length).toBeGreaterThanOrEqual(4);
  });

  it('points either side of the coastline classify exactly: sand inland, sea out', () => {
    for (let z = city.bounds.minZ + 2; z < city.bounds.maxZ - 2; z += 7) {
      const cx = city.coastX(z);
      expect(city.waterLevelAt(cx + 0.5, z), `sea at z ${z}`).not.toBeNull();
      expect(city.waterLevelAt(cx + 60, z)).not.toBeNull();
      // Inland of the waterline it's dry, unless the river mouth runs out across the beach.
      const river = city.water.some((w) => w.kind === 'river' && z > w.box.minZ - 1 && z < w.box.maxZ + 1);
      if (!river) {
        expect(city.waterLevelAt(cx - 3.5, z), `sand at z ${z}`).toBeNull();
        expect(city.waterAt(cx - 3.5, z)).toBeNull();
      }
    }
    // The city's east bound follows the furthest point of land.
    expect(city.bounds.maxX).toBeGreaterThanOrEqual(Math.max(...city.coastline(4).filter((p) => p.z > city.bounds.minZ && p.z < city.bounds.maxZ).map((p) => p.x)) - 0.01);
  });

  it('waterAt follows the exact outlines (bends, bays, islands), not the bounding boxes', () => {
    const rng = new Rng(9);
    let inBoxDry = 0;
    for (let n = 0; n < 40000; n++) {
      const w = city.water[rng.int(0, city.water.length - 1)];
      const x = rng.range(w.box.minX, w.box.maxX);
      const z = rng.range(w.box.minZ, w.box.maxZ);
      const hit = city.waterAt(x, z);
      const inside = city.water.find((r) => inShape(r.shape, x, z));
      expect(hit ?? null).toBe(inside ?? null);
      if (!inside) inBoxDry++;
    }
    // Plenty of each box is land: the shapes really are curved.
    expect(inBoxDry).toBeGreaterThan(2000);
  });

  it('there is a big lake with bays and islands, boats moored on it and a shore path', () => {
    const lake = city.water.find((w) => w.name === 'Mirror Lake')!;
    expect(lake.box.maxX - lake.box.minX).toBeGreaterThan(300);
    expect(lake.box.maxZ - lake.box.minZ).toBeGreaterThan(300);
    expect(lake.shape.holes?.length ?? 0).toBeGreaterThanOrEqual(1);
    // An island is dry land you can stand on.
    const isl = city.islandOf(city.superblocks.find((q) => q.name === 'Mirror Lake')!)!;
    expect(city.waterAt((isl.minX + isl.maxX) / 2, (isl.minZ + isl.maxZ) / 2)).toBeNull();
    expect(city.lakePaths.length).toBeGreaterThanOrEqual(2);
    for (const ring of city.lakePaths) for (const p of ring) expect(city.waterAt(p.x, p.z)).toBeNull();
    const berths = city.berths(lake, 5, 7.5, 2.8, 40);
    expect(berths.length).toBe(5);
  });

  it('footpaths never cross open water (only bridges do)', () => {
    const g = city.peds;
    for (const a of g.nodes) {
      for (const bi of g.neighbours(a.id)) {
        const b = g.nodes[bi];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        for (let s = 0; s <= len; s += 1.5) {
          const x = a.x + ((b.x - a.x) * s) / (len || 1);
          const z = a.z + ((b.z - a.z) * s) / (len || 1);
          if (city.waterAt(x, z) && !city.isBridge(x, z)) throw new Error(`ped link ${a.id}-${b.id} crosses water at ${x.toFixed(1)},${z.toFixed(1)}`);
        }
      }
    }
  });

  it('a boat driven flat out at the shore stops at the waterline (headland, cove, lake shore)', () => {
    const shots: { x: number; z: number; h: number }[] = [
      { x: city.coastX(770) + 60, z: 770, h: -Math.PI / 2 }, // at Gull Head, heading west
      { x: city.coastX(330) + 60, z: 330, h: -Math.PI / 2 }, // into Shell Cove
      { x: city.coastX(-820) + 40, z: -880, h: -Math.PI / 2 + 0.6 }, // slanting onto Rook Point
    ];
    const lake = city.water.find((w) => w.name === 'Mirror Lake')!;
    const lc = { x: (lake.box.minX + lake.box.maxX) / 2, z: (lake.box.minZ + lake.box.maxZ) / 2 };
    for (let k = 0; k < 8; k++) shots.push({ x: lc.x, z: lake.box.minZ + 30, h: (k / 8) * Math.PI * 2 });
    let ran = 0;
    let beached = 0;
    for (const s of shots) {
      const v = createVehicle(1, 'speedboat', s.x, s.z, s.h);
      if (!city.waterLevelAt(v.x, v.z)) continue;
      ran++;
      for (let i = 0; i < 60 * 25; i++) {
        stepBoat(v, { ...NO_INPUT, throttle: 1 }, DT, city, i * DT);
        expect(city.waterLevelAt(v.x, v.z), `boat ${s.x.toFixed(0)},${s.z.toFixed(0)} at ${v.x.toFixed(1)},${v.z.toFixed(1)}`).not.toBeNull();
      }
      // It ran up against the shore (within a hull's length of dry land).
      if ([0, 1, 2, 3].some((k) => !city.waterLevelAt(v.x + 6 * Math.sin(v.heading + k * 1.57), v.z + 6 * Math.cos(v.heading + k * 1.57)))) beached++;
    }
    expect(ran).toBe(shots.length);
    expect(beached).toBeGreaterThanOrEqual(shots.length - 2);
  });

  it('a car driven flat out across the sand runs on into the water, at most CAR_SEA_REACH (where the sim sinks it)', () => {
    for (const z of [770, 330, -245, -820, 560]) {
      const v = createVehicle(1, 'sedan', city.beach.minX + 4, z, Math.PI / 2);
      for (let i = 0; i < 60 * 40; i++) {
        stepVehicle(v, { ...NO_INPUT, throttle: 1 }, DT, city);
        expect(v.x, `z ${z}`).toBeLessThan(city.coastX(v.z) + CAR_SEA_REACH + 0.01);
      }
      // It really got there (nothing on the beach stopped it short): out past the waterline.
      expect(v.x, `z ${z}`).toBeGreaterThan(city.coastX(v.z));
    }
  });

  it('you step off a boat onto the nearest dry ground: the lake shore, the river bank, the beach', () => {
    const sim = new Simulation(41);
    const check = (x: number, z: number) => {
      const v = createVehicle(999, 'jetski', x, z, 0);
      const land = sim.landingFor(v);
      expect(land, `${x.toFixed(0)},${z.toFixed(0)}`).not.toBeNull();
      expect(sim.city.waterLevelAt(land!.x, land!.z)).toBeNull();
      expect(sim.city.buildingAt(land!.x, land!.z)).toBe(-1);
      expect(Math.hypot(land!.x - x, land!.z - z)).toBeLessThan(LANDING_REACH + 1.01);
    };
    // Every moored boat can be left onto land.
    for (const b of sim.vehicles.filter((q) => q.spec.body === 'boat' && sim.city.waterAt(q.x, q.z))) check(b.x, b.z);
    // Off the curved beach.
    for (const z of [770, 330, -245]) check(sim.city.coastX(z) + 1.5, z);
    // Far out on the big lake: too far to step ashore.
    const lake = sim.city.water.find((w) => w.name === 'Mirror Lake')!;
    const far = createVehicle(998, 'jetski', (lake.box.minX + lake.box.maxX) / 2, lake.box.minZ + 40, 0);
    if (sim.city.waterAt(far.x, far.z)) expect(sim.landingFor(far)).toBeNull();
  });

  it('wanted on the big lake: the lake police launch on it', () => {
    const sim = new Simulation(41);
    for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.police.clear();
    const lake = sim.city.water.find((w) => w.name === 'Mirror Lake')!;
    const boat = sim.vehicles.find((v) => v.spec.body === 'boat' && sim.city.waterAt(v.x, v.z) === lake)!;
    expect(boat).toBeTruthy();
    sim.player.x = boat.x;
    sim.player.z = boat.z;
    sim.mode = { mode: 'driving', vehicleId: boat.id, timer: 0, jacking: false };
    boat.driver = 'player';
    sim.step(emptyInput(), DT);
    sim.wanted.setMinimum(3);
    for (let i = 0; i < 60; i++) sim.step(emptyInput(), DT);
    const pb = sim.vehicles.find((v) => v.spec.kind === 'policeboat');
    expect(pb).toBeTruthy();
    expect(sim.city.waterAt(pb!.x, pb!.z)).toBe(lake);
  });
});
