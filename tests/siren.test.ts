/**
 * Your siren (sim.stepSiren): hold H in a police car, the ambulance or the fire engine to switch
 * it on or off (a tap is still the horn); traffic ahead pulls over for it; it's no crime, except
 * that on a stolen car the police know about it gives you away.
 */
import { describe, expect, it } from 'vitest';
import { Simulation, SIREN_HOLD, hasSiren } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import type { VehicleKind } from '../src/vehicle/specs';
import { createTrafficBrain, spawnPose } from '../src/ai/traffic';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function quiet(seed = 41): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  (sim as unknown as { populate: () => void }).populate = () => {};
  return sim;
}

function driving(sim: Simulation, kind: VehicleKind) {
  const a = sim.city.nodeAt[17][10];
  const b = sim.city.nodeAt[17][11];
  const pose = spawnPose(sim.city, a, b, 0.2);
  for (const o of sim.vehicles) if (Math.hypot(o.x - pose.x, o.z - pose.z) < 60) o.x += 1e4;
  const v = sim.spawnVehicle(kind, pose.x, pose.z, pose.heading);
  v.driver = 'player';
  sim.mode = { mode: 'driving', vehicleId: v.id, timer: 0, jacking: false };
  sim.lastVehicleId = v.id;
  sim.player.x = v.x;
  sim.player.z = v.z;
  return { v, a, b };
}

describe('your siren', () => {
  it('which vehicles have one', () => {
    const sim = quiet();
    for (const k of ['cruiser', 'interceptor', 'swat', 'ambulance', 'firetruck'] as VehicleKind[]) expect(hasSiren(sim.spawnVehicle(k, 0, 0, 0)), k).toBe(true);
    for (const k of ['sedan', 'taxi', 'bus'] as VehicleKind[]) expect(hasSiren(sim.spawnVehicle(k, 0, 0, 0)), k).toBe(false);
  });

  it('hold H to switch it on and off; a tap is just the horn', () => {
    const sim = quiet();
    const { v } = driving(sim, 'ambulance');
    run(sim, 0.2, { horn: true });
    run(sim, 0.2);
    expect(v.siren).toBe(false);
    expect(sim.honks.length).toBe(0);
    run(sim, SIREN_HOLD + 0.1, { horn: true });
    expect(v.siren).toBe(true);
    run(sim, 1, { horn: true }); // still held: no second switch
    expect(v.siren).toBe(true);
    run(sim, 0.2);
    run(sim, SIREN_HOLD + 0.1, { horn: true });
    expect(v.siren).toBe(false);
  });

  it('nothing in an ordinary car', () => {
    const sim = quiet();
    const { v } = driving(sim, 'sedan');
    run(sim, 1.5, { horn: true });
    expect(v.siren).toBe(false);
  });

  it('traffic ahead pulls over for it, and using it is no crime', () => {
    const sim = quiet();
    const { v, a, b } = driving(sim, 'ambulance');
    const ahead = spawnPose(sim.city, a, b, 0.45);
    const car = sim.spawnVehicle('sedan', ahead.x, ahead.z, ahead.heading);
    car.driver = 'npc';
    const brain = createTrafficBrain(car.id, a, b);
    sim.traffic.set(car.id, brain);
    run(sim, SIREN_HOLD + 0.1, { horn: true });
    expect(v.siren).toBe(true);
    let yielded = false;
    for (let i = 0; i < 120; i++) {
      sim.step({ ...emptyInput(), moveZ: 0.4 }, DT);
      if (brain.yielding) yielded = true;
    }
    expect(yielded).toBe(true);
    run(sim, 3);
    expect(sim.wanted.stars).toBe(0);
  });
});
