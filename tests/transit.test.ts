import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { busStops, BUS_FARE } from '../src/world/transit';
import { City } from '../src/world/city';
import { dist } from '../src/core/math';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

describe('bus stops', () => {
  it('stops are in the road and their shelters on the sidewalk', () => {
    const city = new City(41);
    const stops = busStops(city);
    expect(stops.length).toBeGreaterThan(8);
    for (const s of stops) {
      expect(city.isOnRoad(s.x, s.z)).toBe(true);
      expect(city.isOnRoad(s.sx, s.sz)).toBe(false);
    }
  });
});

describe('riding the bus', () => {
  function busAtStop() {
    const sim = new Simulation(41);
    for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.police.clear();
    for (const id of [...sim.traffic.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.traffic.clear();
    const stop = sim.busStops[0];
    // A bus 30 m before the stop, heading for it.
    const bus = sim.spawnTrafficCar('bus')!;
    bus.x = stop.x - stop.dx * 30;
    bus.z = stop.z - stop.dz * 30;
    bus.heading = stop.heading;
    bus.vx = stop.dx * 8;
    bus.vz = stop.dz * 8;
    const n = sim.city.traffic.nearest(bus.x - stop.dx * 40, bus.z - stop.dz * 40);
    const m = sim.city.traffic.nearest(stop.x + stop.dx * 40, stop.z + stop.dz * 40);
    const b = sim.traffic.get(bus.id)!;
    b.from = n;
    b.to = m;
    sim.player.x = stop.sx;
    sim.player.z = stop.sz;
    return { sim, bus, stop };
  }

  it('a bus pulls in and waits at the stop', () => {
    const { sim, bus, stop } = busAtStop();
    let stopped = false;
    for (let i = 0; i < 60 * 12 && !stopped; i++) {
      sim.step(emptyInput(), DT);
      stopped = Math.hypot(bus.vx, bus.vz) < 0.3 && dist(bus.x, bus.z, stop.x, stop.z) < 4;
    }
    expect(stopped).toBe(true);
  });

  it('board with your gun away, ride along, get off at a later stop', () => {
    const { sim, bus, stop } = busAtStop();
    for (let i = 0; i < 60 * 12 && !sim.transitNear(); i++) sim.step(emptyInput(), DT);
    expect(sim.transitNear()?.vehicle).toBe(bus);
    sim.cash = 50;
    sim.step({ ...emptyInput(), interact: true }, DT);
    expect(sim.riding?.vehicleId).toBe(bus.id);
    expect(sim.cash).toBe(50 - BUS_FARE);
    expect(sim.mode.mode).toBe('onFoot'); // a passenger, not the driver
    expect(bus.driver).toBe('npc');
    run(sim, 20);
    expect(dist(sim.player.x, sim.player.z, bus.x, bus.z)).toBeLessThan(3);
    expect(dist(bus.x, bus.z, stop.x, stop.z)).toBeGreaterThan(20); // we went somewhere
    // Wait for it to stop, then get off.
    for (let i = 0; i < 60 * 60 && Math.hypot(bus.vx, bus.vz) > 0.3; i++) sim.step(emptyInput(), DT);
    sim.step({ ...emptyInput(), interact: true }, DT);
    expect(sim.riding).toBeNull();
    expect(dist(sim.player.x, sim.player.z, bus.x, bus.z)).toBeGreaterThan(1.5);
  }, 180000); // ~23 s alone; past 30 s in a full parallel run
});
