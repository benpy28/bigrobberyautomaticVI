/**
 * Repairs are complete (vehicle/repair.ts): the body shop and a repair kit fix health, crumple
 * zones, every part, burst tyres, glass, bullet holes and a holed tank. A repair kit only works on
 * foot, right beside the car.
 */
import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { createVehicle, type VehicleState } from '../src/vehicle/vehicle';
import { needsRepair, repairVehicle } from '../src/vehicle/repair';
import { addToPack, countOf } from '../src/systems/inventory';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

/** A car in a bad way: dented, parts hanging, two flats, glass out, bullet holes, a leaking tank. */
function wrecked(v: VehicleState): void {
  v.health = v.spec.maxHealth * 0.3;
  v.damage.front = 0.8;
  v.damage.left = 0.5;
  v.parts[0] = 0.6;
  v.parts[3] = 1;
  v.dragging = 0.1;
  v.flats = 0b0101;
  v.glass = 0b0011;
  v.holes.push({ x: 0.9, y: 0.8, z: 0.3, nx: 1, ny: 0, nz: 0 } as unknown as VehicleState['holes'][number]);
  v.leak = 2;
  v.fuel = 0.4;
}

function expectFixed(v: VehicleState): void {
  expect(v.health).toBe(v.spec.maxHealth);
  expect(v.damage).toEqual({ front: 0, rear: 0, left: 0, right: 0 });
  expect(v.parts.every((p) => p === 0)).toBe(true);
  expect(v.dragging).toBe(0);
  expect(v.flats).toBe(0);
  expect(v.glass).toBe(0);
  expect(v.holes.length).toBe(0);
  expect(v.leak).toBe(0);
  expect(needsRepair(v)).toBe(false);
}

function quiet(seed = 41) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

describe('repairs', () => {
  it('repairVehicle fixes everything but the fuel', () => {
    const v = createVehicle(1, 'sedan', 0, 0, 0);
    wrecked(v);
    expect(needsRepair(v)).toBe(true);
    repairVehicle(v);
    expectFixed(v);
    expect(v.fuel).toBe(0.4);
  });

  it('the body shop fixes flats, glass, holes and the leak too', () => {
    const sim = quiet();
    const shop = sim.locations.find((l) => l.kind === 'dealership')!;
    const v = sim.spawnVehicle('sedan', shop.building.door.x + Math.sin(shop.building.door.facing) * 9, shop.building.door.z + Math.cos(shop.building.door.facing) * 9, 0);
    v.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: v.id, timer: 0, jacking: false };
    wrecked(v);
    sim.cash = 1000;
    run(sim, 0.1);
    run(sim, 1.5, { rob: true, handbrake: true });
    expectFixed(v);
  });

  it('a repair kit works only standing right beside the car, and then fixes it all', () => {
    const sim = quiet();
    const road = sim.city.roadsX[20];
    const x = road.c - road.lane;
    const z = sim.city.roadsZ[11].c + 25;
    for (const o of sim.vehicles) if (Math.hypot(o.x - x, o.z - z) < 30) o.x += 1e4;
    const v = sim.spawnVehicle('sedan', x, z, 0);
    wrecked(v);
    addToPack(sim.player, 'repair', 1);
    // In the driver's seat: no.
    v.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: v.id, timer: 0, jacking: false };
    sim.lastVehicleId = v.id;
    expect(sim.useFromPack('repair')).toBe(false);
    // On foot, 6 m off: no.
    v.driver = 'none';
    sim.mode = { mode: 'onFoot', vehicleId: null, timer: 0, jacking: false };
    sim.player.x = x + 6;
    sim.player.z = z;
    sim.player.y = sim.city.groundHeight(x + 6, z);
    expect(sim.useFromPack('repair')).toBe(false);
    expect(countOf(sim.player.pack, 'repair')).toBe(1);
    // Beside the driver's door: yes.
    sim.player.x = x - (v.spec.width / 2 + 0.6) * Math.cos(v.heading);
    sim.player.z = z + (v.spec.width / 2 + 0.6) * Math.sin(v.heading);
    expect(sim.useFromPack('repair')).toBe(true);
    expect(countOf(sim.player.pack, 'repair')).toBe(0);
    expectFixed(v);
  });
});
