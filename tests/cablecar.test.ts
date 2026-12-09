/**
 * The cable car (sim.stepCableCar): it stops for someone waiting beside it between the corners
 * too, and with a gun out F takes it (the gripman is pulled off): you drive it along the rails.
 */
import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { weaponIndex } from '../src/player/player';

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

/** The first cable car, moving, mid-block; you standing beside its lane `ahead` m in front of it. */
function waitBeside(sim: Simulation, ahead: number) {
  const id = sim.cableCarIds()[0];
  const v = sim.vehicleById(id)!;
  const cc = sim.cableCars.get(id)!;
  // Somewhere between two corners: run it until it's rolling well clear of its last stop.
  for (let i = 0; i < 60 * 40 && !(cc.stopT <= 0 && Math.abs(v.z - cc.lastStopZ) > 15 && Math.abs(v.vz) > 1); i++) sim.step(emptyInput(), DT);
  const z = v.z + cc.dir * ahead;
  sim.player.x = v.x + (v.spec.width / 2 + 1.2) * (v.x > sim.city.roadsX[19].c ? 1 : -1);
  sim.player.z = z;
  sim.player.y = sim.city.groundHeight(sim.player.x, z);
  return { v, cc, z };
}

describe('the cable car', () => {
  it('stops for you waiting beside it, and you can board', () => {
    const sim = quiet();
    const { v, cc, z } = waitBeside(sim, 9);
    let stoppedAt = Infinity;
    for (let i = 0; i < 60 * 6; i++) {
      sim.player.vx = sim.player.vz = 0;
      sim.step(emptyInput(), DT);
      if (cc.stopT > 0 && stoppedAt === Infinity) stoppedAt = v.z;
    }
    expect(Math.abs(stoppedAt - z)).toBeLessThan(2);
    expect(sim.transitNear()?.vehicle).toBe(v);
  });

  it('with a gun out, F takes it: the gripman is off and you drive it up and down the rails', () => {
    const sim = quiet();
    const { v, cc } = waitBeside(sim, 9);
    for (let i = 0; i < 60 * 6 && cc.stopT <= 0; i++) sim.step(emptyInput(), DT);
    expect(cc.stopT).toBeGreaterThan(0);
    run(sim, 0.2);
    sim.player.weapon = weaponIndex('pistol');
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 2.5);
    expect(sim.mode.mode).toBe('driving');
    expect(sim.playerVehicle).toBe(v);
    expect(v.driver).toBe('player');
    const z0 = v.z;
    run(sim, 4, { moveZ: 1 });
    expect((v.z - z0) * cc.dir).toBeGreaterThan(4);
    const x0 = v.x;
    const z1 = v.z;
    run(sim, 6, { moveZ: -1 });
    expect((v.z - z1) * cc.dir).toBeLessThan(-4);
    expect(v.x).toBe(x0); // on the rails
  });
});
