import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { forward } from '../src/core/math';

const DT = 1 / 60;

function quiet() {
  const sim = new Simulation(41);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  sim.vehicles = sim.vehicles.filter((v) => v.spec.body === 'boat');
  sim.traffic.clear();
  return sim;
}

describe('horns', () => {
  it('honking: the horn is reported for audio; someone in the road ahead looks round and steps aside, someone behind ignores it', () => {
    const sim = quiet();
    const road = sim.city.roadsX.find((r, i) => r.avenue && i > 2)!;
    const zs = sim.city.roadsZ;
    const z = (zs[10].c + zs[11].c) / 2;
    const v = sim.spawnVehicle('sedan', road.c - road.lane, z, 0);
    v.driver = 'player';
    sim.mode.mode = 'driving';
    sim.mode.vehicleId = v.id;
    sim.player.x = v.x;
    sim.player.z = v.z;
    const f = forward(0);
    const ahead = sim.spawnPed(v.x + 0.3, v.z + f.z * 9);
    const behind = sim.spawnPed(v.x, v.z - 9);
    for (const p of [ahead, behind]) {
      p.mode = 'idle';
      p.timer = 99;
      p.heading = 0; // facing away from the car
    }
    expect(sim.city.isOnRoad(ahead.x, ahead.z)).toBe(true);
    sim.step({ ...emptyInput(), horn: true, handbrake: true }, DT);
    expect(sim.honks.some((h) => h.vehicleId === v.id && h.start)).toBe(true);
    // Looks round at the car.
    expect(Math.cos(ahead.heading)).toBeLessThan(-0.9);
    expect(behind.heading).toBe(0);
    sim.step({ ...emptyInput(), horn: true, handbrake: true }, DT);
    expect(sim.honks.find((h) => h.vehicleId === v.id)?.start).toBe(false); // still sounding
    for (let i = 0; i < 180; i++) sim.step({ ...emptyInput(), handbrake: true }, DT);
    expect(sim.honks.length).toBe(0);
    // Out of the car's path.
    expect(Math.abs(ahead.x - v.x)).toBeGreaterThan(v.spec.width / 2 + 0.8);
    expect(Math.hypot(behind.x - v.x, behind.z - (v.z - 9))).toBeLessThan(0.5);
  });

  it('traffic horns are reported too', () => {
    const sim = new Simulation(41);
    let seen = 0;
    for (let i = 0; i < 60 * 20 && !seen; i++) {
      sim.step(emptyInput(), DT);
      for (const [id, b] of sim.traffic) if (b.honk > 0 && sim.honks.some((h) => h.vehicleId === id)) seen++;
    }
    // Force one if the city was polite for 20 s.
    if (!seen) {
      const [id, b] = [...sim.traffic][0];
      b.honk = 1;
      sim.step(emptyInput(), DT);
      expect(sim.honks.some((h) => h.vehicleId === id)).toBe(true);
    }
  });
});
