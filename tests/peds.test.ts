import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { integrate, PED_ACCEL } from '../src/ai/peds';

const DT = 1 / 60;

describe('pedestrian movement is human', () => {
  it('takes a couple of seconds to get up to a run', () => {
    const sim = new Simulation(5);
    const p = sim.spawnPed(sim.player.x + 5, sim.player.z, 'civ');
    p.vx = p.vz = 0;
    let t = 0;
    while (Math.hypot(p.vx, p.vz) < 5.5 && t < 5) {
      integrate(p, 6, 0, DT, sim.city);
      t += DT;
      if (Math.abs(t - 0.5) < DT / 2) expect(Math.hypot(p.vx, p.vz)).toBeLessThan(PED_ACCEL * 0.5 + 0.1);
    }
    expect(t).toBeGreaterThan(1.5);
  });

  it('a car bearing down: a beat to react, then a human-speed run sideways', () => {
    const sim = new Simulation(5);
    sim.peds = [];
    for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.police.clear();
    for (const id of [...sim.traffic.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.traffic.clear();
    const road = sim.city.roadsX[20];
    const z = sim.city.roadsZ[11].c + 25;
    sim.player.x = road.c + road.width / 2 + 3; // watching from the sidewalk
    sim.player.z = z;
    const ped = sim.spawnPed(road.c, z, 'civ');
    ped.mode = 'idle';
    ped.timer = 999;
    ped.vx = ped.vz = 0;
    const car = sim.spawnVehicle('sedan', road.c, z - 40, 0);
    car.driver = 'none';
    car.vz = 14;
    let firstMove = -1;
    let maxSpeed = 0;
    let maxAccel = 0;
    let prev = 0;
    for (let i = 0; i < 180; i++) {
      car.vz = 14; // keep rolling at ~50 km/h
      sim.step(emptyInput(), DT);
      const sp = Math.hypot(ped.vx, ped.vz);
      if (firstMove < 0 && sp > 0.3) firstMove = i * DT;
      maxSpeed = Math.max(maxSpeed, sp);
      if (i > 0) maxAccel = Math.max(maxAccel, (sp - prev) / DT);
      prev = sp;
      if (!ped.alive) break;
    }
    expect(firstMove).toBeGreaterThan(0.3); // reaction time
    expect(maxAccel).toBeLessThan(PED_ACCEL + 0.5);
    expect(maxSpeed).toBeLessThanOrEqual((ped.runSpeed ?? 5) + 0.01);
    // They moved sideways, not along the road.
    expect(Math.abs(ped.vx)).toBeGreaterThan(Math.abs(ped.vz));
  });
});
