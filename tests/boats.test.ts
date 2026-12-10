import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { isBoat, WATER_Y } from '../src/vehicle/boat';
import { dist } from '../src/core/math';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function onTheBeach() {
  const sim = new Simulation(41);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  const boat = sim.vehicles.find((v) => v.spec.kind === 'speedboat')!;
  sim.player.x = sim.city.beach.maxX - 0.5;
  sim.player.z = boat.z;
  sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
  run(sim, 0.1);
  return { sim, boat };
}

describe('boats', () => {
  it('boats are moored in the water off the beach, within reach of the shore', () => {
    const { sim, boat } = onTheBeach();
    expect(sim.vehicles.filter(isBoat).length).toBeGreaterThanOrEqual(4);
    expect(boat.x).toBeGreaterThan(sim.city.beach.maxX);
    expect(Math.abs(boat.y - WATER_Y)).toBeLessThan(0.3);
    expect(sim.enterHint?.id).toBe(boat.id);
  });

  it('get in, head out to sea, turn with the rudder; out there you can only go over the side', () => {
    const { sim, boat } = onTheBeach();
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 1.5);
    expect(sim.mode.mode).toBe('driving');
    expect(sim.playerVehicle).toBe(boat);
    run(sim, 6, { moveZ: 1 });
    expect(boat.x).toBeGreaterThan(sim.city.beach.maxX + 40); // out on the bay (heading +X)
    expect(Math.hypot(boat.vx, boat.vz)).toBeGreaterThan(12);
    const h0 = boat.heading;
    run(sim, 1.5, { moveZ: 1, moveX: 1 });
    expect(boat.heading).toBeLessThan(h0 - 0.3); // steer right = heading down
    // Out here getting off means going over the side: you swim (boatfuel.test.ts has the bail).
    run(sim, 3, { moveZ: -1 });
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 1);
    expect(sim.mode.mode).toBe('onFoot');
    expect(sim.player.swimming).toBe(true);
  });

  it('you can only drive back to the shoreline, not onto land; get off onto the beach', () => {
    const { sim, boat } = onTheBeach();
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 1.5);
    // Point at the beach and go.
    boat.heading = -Math.PI / 2;
    run(sim, 5, { moveZ: 0.6 });
    expect(boat.x).toBeGreaterThanOrEqual(sim.city.beach.maxX - 2.5);
    run(sim, 3); // drift to a stop at the water's edge
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 1.5);
    expect(sim.mode.mode).toBe('onFoot');
    expect(sim.player.x).toBeLessThan(sim.city.beach.maxX);
    expect(dist(sim.player.x, sim.player.z, boat.x, boat.z)).toBeLessThan(6);
  });

  it('at three stars on the water, the harbour patrol comes after you', () => {
    const { sim } = onTheBeach();
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 1.5);
    run(sim, 4, { moveZ: 1 });
    sim.wanted.setMinimum(3);
    run(sim, 1);
    expect(sim.vehicles.some((v) => v.spec.kind === 'policeboat' && v.driver === 'police')).toBe(true);
  });
});
