/**
 * Cars in the water (sim.startSinking / stepSinking): driven into the bay (or flown over a quay
 * into a canal) a car stalls, drifts to a stop and goes under; you get out and swim (F any time,
 * or on your own when the water reaches the roof); traffic drivers swim for it; no damage, nobody
 * drowns, and the map edge itself never hurts (mapedge.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import type { VehicleState } from '../src/vehicle/vehicle';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function quiet(seed = 41): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

/** You at the wheel of a car on the sand, `gap` m short of the water, facing out to sea. */
function onTheBeach(sim: Simulation, kind: 'sedan' | 'compact' = 'sedan', gap = 12): VehicleState {
  const z = 330;
  const x = sim.city.coastX(z) - gap;
  for (const o of sim.vehicles) if (Math.hypot(o.x - x, o.z - z) < 40) o.x += 1e4;
  const v = sim.spawnVehicle(kind, x, z, Math.PI / 2);
  v.driver = 'player';
  sim.mode = { mode: 'driving', vehicleId: v.id, timer: 0, jacking: false };
  sim.lastVehicleId = v.id;
  sim.player.x = x;
  sim.player.z = z;
  return v;
}

describe('cars in the water', () => {
  it('driven into the bay it stalls and sinks; you get out and swim, unhurt', () => {
    const sim = quiet();
    const v = onTheBeach(sim);
    run(sim, 6, { moveZ: 1 });
    expect(sim.sinkingCars.has(v.id)).toBe(true);
    const x0 = v.x;
    // The throttle does nothing now; it drifts to a stop.
    run(sim, 2, { moveZ: 1 });
    expect(Math.hypot(v.vx, v.vz)).toBeLessThan(2);
    expect(v.x - x0).toBeLessThan(8);
    // F: out and swimming.
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 1);
    expect(sim.mode.mode).toBe('onFoot');
    expect(sim.player.swimming).toBe(true);
    expect(sim.player.health).toBe(100);
    // It goes under and is gone.
    run(sim, 10);
    expect(sim.vehicleById(v.id)).toBeNull();
  });

  it('stay in it and you are out swimming when the water reaches the roof', () => {
    const sim = quiet();
    const v = onTheBeach(sim);
    run(sim, 6, { moveZ: 1 });
    expect(sim.sinkingCars.has(v.id)).toBe(true);
    run(sim, 8);
    expect(sim.mode.mode).toBe('onFoot');
    expect(sim.player.swimming).toBe(true);
    expect(sim.death).toBeNull();
  });

  it('a traffic car that ends up in the water: the driver swims for it', () => {
    const sim = quiet();
    const v = onTheBeach(sim, 'compact', 2);
    v.driver = 'npc';
    sim.mode = { mode: 'onFoot', vehicleId: null, timer: 0, jacking: false };
    sim.player.x = v.x - 30;
    v.vx = 10;
    const before = new Set(sim.peds.map((p) => p.id));
    run(sim, 2);
    expect(sim.sinkingCars.has(v.id)).toBe(true);
    expect(v.driver).toBe('none');
    // Out of it and in the water (or already wading ashore: it went in by the beach).
    const out = sim.peds.filter((p) => !before.has(p.id) && p.alive && Math.hypot(p.x - v.x, p.z - v.z) < 15);
    expect(out.length).toBeGreaterThanOrEqual(1);
  });

  it('a car flown over a quay into a canal sinks too', () => {
    const sim = quiet();
    const canal = sim.city.water.find((w) => w.kind === 'canal')!;
    const x = (canal.box.minX + canal.box.maxX) / 2;
    const z = (canal.box.minZ + canal.box.maxZ) / 2;
    for (const o of sim.vehicles) if (Math.hypot(o.x - x, o.z - z) < 30) o.x += 1e4;
    sim.player.x = x + 40;
    sim.player.z = canal.box.minZ - 6;
    const v = sim.spawnVehicle('sedan', x, z, 0);
    v.y = sim.city.groundHeight(x, canal.box.minZ - 2) + 1.5;
    v.airborne = true;
    run(sim, 0.5);
    expect(sim.sinkingCars.has(v.id)).toBe(true);
    run(sim, 1.5);
    expect(v.y).toBeLessThan(canal.level);
  });
});
