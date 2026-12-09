/**
 * Boat fuel (sim.stepFuel, boat.ts): out of fuel a boat has no drive and drifts; fuel docks at the
 * marina and on each moored stretch of water fill it up; you can always go over the side and swim,
 * and doing it at speed hurts like a (softer) car bail.
 */
import { describe, expect, it } from 'vitest';
import { Simulation, BOAT_BAIL_HURT, FUEL_DOCK_REACH } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { speed, type VehicleState } from '../src/vehicle/vehicle';
import { bailHurt } from '../src/vehicle/rider';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

/** You at the wheel of a speedboat at (x, z) on the bay. */
function aboard(x?: number, z?: number): { sim: Simulation; boat: VehicleState } {
  const sim = new Simulation(41);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  const boat = sim.vehicles.find((v) => v.spec.kind === 'speedboat')!;
  if (x !== undefined && z !== undefined) {
    boat.x = x;
    boat.z = z;
  }
  boat.driver = 'player';
  sim.mode = { mode: 'driving', vehicleId: boat.id, timer: 0, jacking: false };
  sim.lastVehicleId = boat.id;
  sim.player.x = boat.x;
  sim.player.z = boat.z;
  for (const v of sim.vehicles) if (v !== boat && Math.hypot(v.x - boat.x, v.z - boat.z) < 30) v.x += 1e4;
  return { sim, boat };
}

describe('boat fuel', () => {
  it('dry, the throttle does nothing: it drifts', () => {
    const { sim, boat } = aboard();
    const x = sim.city.coastX(boat.z) + 80;
    boat.x = x;
    boat.fuel = 0;
    run(sim, 3, { moveZ: 1 });
    expect(speed(boat)).toBeLessThan(0.5);
    boat.fuel = 0.5;
    run(sim, 3, { moveZ: 1 });
    expect(speed(boat)).toBeGreaterThan(3);
  });

  it('there is a fuel dock at the marina and on every stretch of water with moored boats', () => {
    const { sim } = aboard();
    const docks = sim.fuelDocks;
    const names = new Set(sim.city.water.filter((w) => w.moor).map((w) => w.name));
    expect(docks.length).toBe(names.size + 1);
    // Each one is on the water.
    for (const d of docks) expect(sim.city.waterLevelAt(d.x, d.z)).not.toBeNull();
  });

  it('stopped at a fuel dock, holding E fills the tank for cash', () => {
    const d0 = new Simulation(41).fuelDocks[0];
    const { sim, boat } = aboard(d0.x + FUEL_DOCK_REACH * 0.5, d0.z);
    boat.fuel = 0.2;
    sim.cash = 500;
    run(sim, 0.2);
    expect(sim.nearPump).toBe(true);
    run(sim, 5, { rob: true });
    expect(boat.fuel).toBeGreaterThan(0.99);
    expect(sim.cash).toBeLessThan(500);
  });

  it('out on the bay, F puts you over the side swimming; at speed it hurts', () => {
    const { sim, boat } = aboard();
    boat.x = sim.city.coastX(boat.z) + 90;
    run(sim, 0.1);
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 1);
    expect(sim.mode.mode).toBe('onFoot');
    expect(sim.player.swimming).toBe(true);
    expect(sim.player.health).toBe(100);

    const b = aboard();
    b.boat.x = b.sim.city.coastX(b.boat.z) + 90;
    run(b.sim, 0.1);
    b.boat.vx = 14;
    b.boat.vz = 0;
    b.boat.heading = Math.PI / 2;
    const sp = speed(b.boat);
    b.sim.step({ ...emptyInput(), interact: true }, DT);
    run(b.sim, 1);
    expect(b.sim.player.swimming).toBe(true);
    const lost = 100 - b.sim.player.health;
    expect(lost).toBeGreaterThan(bailHurt(sp * 0.8) * BOAT_BAIL_HURT * 0.8);
    expect(b.sim.player.health).toBeGreaterThan(0);
  });
});
