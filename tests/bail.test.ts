import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { forward, right } from '../src/core/math';
import { bailHurt, riderCrashHurt } from '../src/vehicle/rider';

const DT = 1 / 60;

function quiet() {
  const sim = new Simulation(41);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  sim.vehicles = sim.vehicles.filter((v) => v.spec.body === 'boat');
  return sim;
}

/** Put the player at the wheel of a new car. */
function driving(sim: Simulation, x: number, z: number, heading: number) {
  const v = sim.spawnVehicle('sedan', x, z, heading);
  v.driver = 'player';
  sim.mode.mode = 'driving';
  sim.mode.vehicleId = v.id;
  sim.mode.timer = 0;
  sim.player.x = x;
  sim.player.z = z;
  return v;
}

/** A long straight stretch of an avenue (north-south) away from the player's start. */
function onAvenue(sim: Simulation) {
  const road = sim.city.roadsX.find((r, i) => r.avenue && i > 2 && i < sim.city.roadsX.length - 3)!;
  const zs = sim.city.roadsZ;
  const z = (zs[10].c + zs[11].c) / 2;
  return { x: road.c + road.lane, z };
}

describe('getting out of a moving car', () => {
  it('bailing at 60 km/h knocks you down and hurts; the car rolls on driverless', () => {
    const sim = quiet();
    const a = onAvenue(sim);
    const v = driving(sim, a.x, a.z - 60, 0);
    const sp = 60 / 3.6;
    for (let i = 0; i < 4; i++) {
      v.vx = 0;
      v.vz = sp;
      sim.step({ ...emptyInput(), moveZ: 1, interact: i === 0 }, DT);
    }
    for (let i = 0; i < 40 && sim.mode.mode !== 'onFoot'; i++) sim.step(emptyInput(), DT);
    expect(sim.mode.mode).toBe('onFoot');
    expect(sim.player.down).toBeGreaterThan(0.5);
    expect(sim.player.health).toBeLessThan(70);
    expect(sim.player.health).toBeGreaterThan(30);
    expect(v.driver).toBe('none');
    // The car carries on without you.
    expect(Math.hypot(v.vx, v.vz)).toBeGreaterThan(10);
    // You tumble along the road, not stop dead.
    const z0 = sim.player.z;
    for (let i = 0; i < 20; i++) sim.step(emptyInput(), DT);
    expect(sim.player.z - z0).toBeGreaterThan(1);
  });

  it('jumping is gentler than coming off a bike in a crash', () => {
    for (const s of [8, 12, 16]) expect(bailHurt(s)).toBeLessThan(riderCrashHurt(s));
    expect(bailHurt(4)).toBe(0);
  });

  it('getting out at 2 km/h is clean', () => {
    const sim = quiet();
    const a = onAvenue(sim);
    const v = driving(sim, a.x, a.z, 0);
    v.vz = 2 / 3.6;
    sim.step({ ...emptyInput(), interact: true }, DT);
    for (let i = 0; i < 40 && sim.mode.mode !== 'onFoot'; i++) sim.step(emptyInput(), DT);
    expect(sim.mode.mode).toBe('onFoot');
    expect(sim.player.down).toBe(0);
    expect(sim.player.health).toBe(100);
    // Out of your own (left) door.
    const l = right(v.heading);
    expect((sim.player.x - v.x) * -l.x + (sim.player.z - v.z) * -l.z).toBeGreaterThan(1);
  });

  it('parked against a wall on your side, you get out the other side', () => {
    const sim = quiet();
    const b = sim.city.buildings.find((q) => q.box.maxX - q.box.minX > 10 && q.box.maxZ - q.box.minZ > 12 && Math.abs(q.base - sim.city.terrain(q.box.minX - 2, q.box.minZ + 3)) < 0.3)!;
    // Heading 0 (+Z): your door (left) faces +X, the building.
    const width = 1.9;
    const v = driving(sim, b.box.minX - width / 2 - 0.4, b.box.minZ + 3, 0);
    const lx = -right(0).x;
    expect(lx).toBe(1);
    sim.step({ ...emptyInput(), interact: true }, DT);
    for (let i = 0; i < 40 && sim.mode.mode !== 'onFoot'; i++) sim.step(emptyInput(), DT);
    expect(sim.mode.mode).toBe('onFoot');
    expect(sim.player.x).toBeLessThan(v.x - 1);
    expect(sim.city.buildingAt(sim.player.x, sim.player.z)).toBe(-1);
  });

  it("doesn't get out into a lane with a car coming", () => {
    const sim = quiet();
    const a = onAvenue(sim);
    const v = driving(sim, a.x, a.z, 0);
    // A car right beside your door (in the next lane over: your left is +X at heading 0).
    const f = forward(0);
    const other = sim.spawnVehicle('sedan', v.x + 2.6, v.z - f.z * 6, 0);
    other.driver = 'none';
    other.vz = 8;
    sim.step({ ...emptyInput(), interact: true }, DT);
    for (let i = 0; i < 40 && sim.mode.mode !== 'onFoot'; i++) sim.step(emptyInput(), DT);
    expect(sim.mode.mode).toBe('onFoot');
    expect(sim.player.x).toBeLessThan(v.x - 1);
  });
});
