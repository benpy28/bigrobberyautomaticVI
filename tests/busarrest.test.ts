import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';

const DT = 1 / 60;

/** A bus on its way, you aboard, nobody else around. */
function onTheBus(seed = 41) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  for (const id of [...sim.traffic.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.traffic.clear();
  const stop = sim.busStops[0];
  const bus = sim.spawnTrafficCar('bus')!;
  bus.x = stop.x + stop.dx * 10;
  bus.z = stop.z + stop.dz * 10;
  bus.heading = stop.heading;
  bus.vx = stop.dx * 8;
  bus.vz = stop.dz * 8;
  const b = sim.traffic.get(bus.id)!;
  b.from = sim.city.traffic.nearest(bus.x - stop.dx * 40, bus.z - stop.dz * 40);
  b.to = sim.city.traffic.nearest(stop.x + stop.dx * 60, stop.z + stop.dz * 60);
  sim.riding = { vehicleId: bus.id, kind: 'bus' };
  sim.player.x = bus.x;
  sim.player.z = bus.z;
  return { sim, bus, stop };
}

describe('wanted on public transport', () => {
  it('police who see you on the bus have it stopped, come to the door and arrest you', () => {
    const { sim, bus, stop } = onTheBus();
    sim.wanted.setMinimum(1);
    // An officer on the pavement just ahead, watching the bus come.
    const cop = sim.spawnPed(bus.x + stop.dx * 14 + stop.dz * 3, bus.z + stop.dz * 14 - stop.dx * 3, 'cop');
    cop.heading = stop.heading + Math.PI;
    let pulled = false;
    let stoppedAt = -1;
    for (let i = 0; i < 60 * 25 && !sim.death; i++) {
      sim.step(emptyInput(), DT);
      if (sim.pulledOver === bus.id) pulled = true;
      if (pulled && stoppedAt < 0 && Math.hypot(bus.vx, bus.vz) < 0.3) stoppedAt = sim.time;
      // Keep the officer's view of you (a bus window).
      if (cop.alive) cop.heading = Math.atan2(sim.player.x - cop.x, sim.player.z - cop.z);
    }
    expect(pulled).toBe(true);
    expect(stoppedAt).toBeGreaterThan(0);
    expect(sim.death?.kind).toBe('cuffed');
  }, 60000);

  it('at 3+ stars the driver sometimes keeps the doors shut', () => {
    let refused = 0;
    let boarded = 0;
    for (let k = 0; k < 8; k++) {
      const { sim, bus } = onTheBus();
      sim.riding = null;
      sim.wanted.setMinimum(3);
      sim.cash = 100;
      for (let i = 0; i < k * 3 + 1; i++) sim.rng.next();
      (sim as unknown as { board(t: { vehicle: typeof bus; kind: 'bus' }): void }).board({ vehicle: bus, kind: 'bus' });
      if (sim.riding) boarded++;
      else refused++;
    }
    expect(refused).toBeGreaterThan(0);
    // At 1 star you're let on.
    const { sim, bus } = onTheBus();
    sim.riding = null;
    sim.wanted.setMinimum(1);
    (sim as unknown as { board(t: { vehicle: typeof bus; kind: 'bus' }): void }).board({ vehicle: bus, kind: 'bus' });
    expect(sim.riding).not.toBeNull();
    void boarded;
  }, 90_000);
});
