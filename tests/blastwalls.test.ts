import { describe, expect, it } from 'vitest';
import { BLAST_BEHIND_WALL, Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { Foliage, type FoliageItem } from '../src/world/foliage';
import { DebrisField } from '../src/vehicle/parts';
import { createVehicle } from '../src/vehicle/vehicle';

function empty(seed = 12): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  sim.vehicles = [];
  sim.police.clear();
  sim.traffic.clear();
  return sim;
}

/** A tall street wall of a building (a 0.6 m slab), and its outward normal. */
function wall(sim: Simulation) {
  for (const s of sim.city.solids) {
    if (s.kind !== 'wall' || s.building < 0 || s.maxY - s.minY < 6) continue;
    const w = s.box.maxX - s.box.minX;
    const d = s.box.maxZ - s.box.minZ;
    if (w > 0.8 && d > 0.8) continue;
    if (Math.max(w, d) < 8) continue;
    const alongX = w > d;
    const cx = (s.box.minX + s.box.maxX) / 2;
    const cz = (s.box.minZ + s.box.maxZ) / 2;
    return { s, cx, cz, nx: alongX ? 0 : 1, nz: alongX ? 1 : 0, g: s.minY };
  }
  throw new Error('no wall');
}

describe('blasts: line of sight and height', () => {
  it('a wall between shields most of a blast; nothing gets through a floor', () => {
    const sim = empty();
    const w = wall(sim);
    const y = w.g + 1;
    // 2 m out on one side vs 2 m out on the other.
    const ax = w.cx + w.nx * 2;
    const az = w.cz + w.nz * 2;
    expect(sim.blastExposure(ax, y, az, w.cx + w.nx * 4, y, w.cz + w.nz * 4)).toBe(1);
    expect(sim.blastExposure(ax, y, az, w.cx - w.nx * 2, y, w.cz - w.nz * 2)).toBe(BLAST_BEHIND_WALL);
  });

  it('someone behind a wall takes a fraction of what someone the same distance away in the open does', () => {
    const sim = empty();
    const w = wall(sim);
    const y = w.g + 0.5;
    const open = sim.spawnPed(w.cx + w.nx * 5.5, w.cz + w.nz * 5.5);
    const hidden = sim.spawnPed(w.cx - w.nx * 1.5, w.cz - w.nz * 1.5);
    open.y = hidden.y = w.g;
    open.health = hidden.health = 1000;
    sim.explode(w.cx + w.nx * 2, y, w.cz + w.nz * 2, 7, 120, false);
    const lostOpen = 1000 - open.health;
    const lostHidden = 1000 - hidden.health;
    expect(lostOpen).toBeGreaterThan(10);
    expect(lostHidden).toBeLessThan(lostOpen * 0.35);
  });

  it('a blast up on a roof does not reach people in the street below (3D distance)', () => {
    const sim = empty();
    const s = sim.city.roadsX[20];
    const z = sim.city.roadsZ[11].c + 25;
    const p = sim.spawnPed(s.c, z);
    p.y = sim.city.groundHeight(s.c, z);
    const h0 = p.health;
    // 9 m straight up (a 7 m radius blast): out of reach, though it's right overhead on the map.
    sim.explode(s.c, p.y + 10, z, 7, 120, false);
    expect(p.health).toBe(h0);
  });

  it('a blast flattens hedges, moves loose car parts and wrecks a CCTV camera', () => {
    const items: FoliageItem[] = [{ kind: 'hedge', x: 3, z: 0, ax: 0, az: 1, hl: 1.2, hw: 0.4, h: 1.4, mass: 300, seed: 0.5 } as FoliageItem];
    const f = new Foliage({ items });
    expect(f.blast(0, 0, 5, 1)).toEqual([0]);
    expect(f.flat.has(0)).toBe(true);
    expect(f.flat.get(0)!.dx).toBeGreaterThan(0.9);

    const d = new DebrisField();
    const car = createVehicle(1, 'sedan', 0, 0, 0);
    car.shed.push(0);
    d.collect(car);
    const part = d.list[0];
    part.vx = part.vz = 0;
    d.blast(part.x - 2, part.z, 10);
    expect(part.vx).toBeGreaterThan(3);

    const sim = empty();
    const cam = sim.cameras[0];
    sim.explode(cam.x, cam.y - 0.5, cam.z, 7, 120, false);
    expect(cam.alive).toBe(false);
  });

  it('police in the outer ring of a blast are shoved and knocked down too', () => {
    const sim = empty();
    const s = sim.city.roadsX[20];
    const z = sim.city.roadsZ[11].c + 25;
    const cop = sim.spawnPed(s.c + 4.5, z, 'cop');
    cop.y = sim.city.groundHeight(cop.x, cop.z);
    cop.health = 1000;
    sim.explode(s.c, cop.y + 0.5, z, 6, 120, false);
    expect(cop.vx).toBeGreaterThan(0.5);
    expect(cop.down ?? 0).toBeGreaterThan(0);
  });

  it('you are shielded by the vehicle you sit in: a tank completely, a car partly', () => {
    for (const [kind, max] of [['tank', 0], ['sedan', 30]] as const) {
      const sim = empty();
      const s = sim.city.roadsX[20];
      const z = sim.city.roadsZ[11].c + 25;
      const v = sim.spawnVehicle(kind, s.c, z, 0);
      v.y = sim.city.groundHeight(s.c, z);
      v.health = v.spec.maxHealth * 100;
      sim.player.x = v.x;
      sim.player.z = v.z;
      sim.mode = { mode: 'driving', vehicleId: v.id, timer: 0, jacking: false };
      v.driver = 'player';
      sim.explode(s.c + 4, v.y + 1, z, 7, 120, false);
      expect(100 - sim.player.health).toBeLessThanOrEqual(max);
      if (kind === 'sedan') expect(sim.player.health).toBeLessThan(100);
      sim.step(emptyInput(), 1 / 60);
    }
  });
});
