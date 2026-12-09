/**
 * Traffic at the stop line and people stepping in (traffic.ts): a car (or a lorry) waits at a red
 * with its front bumper at the painted stop line, not its middle (the bonnet sat over the zebra);
 * someone walking off the kerb into its path is braked for before they're in front of the bonnet.
 */
import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { createTrafficBrain, laneGeometry, spawnPose, stepTraffic, STOP_LINE } from '../src/ai/traffic';
import { createVehicle, stepVehicle } from '../src/vehicle/vehicle';
import { Rng } from '../src/core/rng';
import type { AiContext } from '../src/ai/context';
import { right } from '../src/core/math';
import type { PedState } from '../src/ai/peds';
import type { VehicleKind } from '../src/vehicle/specs';

const city = new City(1337);
const DT = 1 / 60;

function ctxFor(vehicles: ReturnType<typeof createVehicle>[], time: number, peds: PedState[] = []): AiContext {
  return {
    city, time, rng: new Rng(4), vehicles, peds,
    player: { x: 1e5, z: 1e5, vx: 0, vz: 0, heading: 0, vehicleId: null, onFoot: true, alive: true },
  };
}

describe('the stop line', () => {
  it.each(['compact', 'sedan', 'truck', 'bus'] as VehicleKind[])('a %s waits at a red with its front bumper at the line, clear of the zebra', (kind) => {
    const a = city.nodeAt[19][11];
    const b = city.nodeAt[19][12];
    let t0 = 0;
    while (!(city.lightState(b, 'z', t0) === 'red' && city.lightState(b, 'z', t0 + 14) === 'red')) t0 += 0.25;
    const pose = spawnPose(city, a, b, 0.15);
    const v = createVehicle(1, kind, pose.x, pose.z, pose.heading);
    v.driver = 'npc';
    const brain = createTrafficBrain(1, a, b);
    for (let i = 0; i < 60 * 14; i++) stepVehicle(v, stepTraffic(brain, v, ctxFor([v], t0 + i * DT), DT), DT, city);
    const g = laneGeometry(city, a, b);
    const nose = (v.x - g.x0) * g.dx + (v.z - g.z0) * g.dz + v.spec.length / 2;
    const line = g.len - g.crossHalf - STOP_LINE;
    expect(brain.brakingFor).toBe('light');
    expect(Math.hypot(v.vx, v.vz)).toBeLessThan(0.3);
    // At the line (within a couple of metres; a heavy may roll up to a metre over it, still short of the zebra).
    expect(nose).toBeLessThanOrEqual(line + 1);
    expect(nose).toBeGreaterThan(line - 2.5);
  });
});

function walker(id: number, x: number, z: number, vx: number, vz: number): PedState {
  return { id, role: 'civ', x, z, y: 0, vx, vz, heading: Math.atan2(vx, vz), alive: true, health: 100 } as unknown as PedState;
}

describe('someone stepping off the kerb', () => {
  /** A car at 11 m/s along a street; someone 4 m to the side, `ahead` m in front, walking towards its lane. */
  function run(walking: boolean): { braking: string; minGap: number } {
    const a = city.nodeAt[17][10];
    const b = city.nodeAt[17][11];
    let t = 0;
    while (!(city.lightState(b, 'z', t) === 'green' && city.lightState(b, 'z', t + 10) === 'green')) t += 0.25;
    const pose = spawnPose(city, a, b, 0.1);
    const v = createVehicle(1, 'sedan', pose.x, pose.z, pose.heading);
    v.driver = 'npc';
    v.vx = Math.sin(v.heading) * 11;
    v.vz = Math.cos(v.heading) * 11;
    const brain = createTrafficBrain(1, a, b);
    const r = right(v.heading);
    const f = { x: Math.sin(v.heading), z: Math.cos(v.heading) };
    // On the right-hand kerb side, 4.2 m out from the car's line, 20 m ahead; walking left across at 1.4 m/s.
    const p = walker(7, v.x + f.x * 20 + r.x * 4.2, v.z + f.z * 20 + r.z * 4.2, walking ? -r.x * 1.4 : 0, walking ? -r.z * 1.4 : 0);
    let braking = 'none';
    let minGap = Infinity;
    for (let i = 0; i < 60 * 3; i++) {
      const inp = stepTraffic(brain, v, ctxFor([v], t + i * DT, [p]), DT);
      // In the first half second: does it react before they're in front of the bonnet?
      if (i < 30 && brain.brakingFor === 'obstacle') braking = 'obstacle';
      stepVehicle(v, inp, DT, city);
      p.x += p.vx * DT;
      p.z += p.vz * DT;
      // They stop in the middle of the lane (a person who freezes).
      const lat = (p.x - v.x) * r.x + (p.z - v.z) * r.z;
      if (Math.abs(lat) < 0.2) p.vx = p.vz = 0;
      minGap = Math.min(minGap, Math.hypot(p.x - v.x, p.z - v.z) - v.spec.length / 2);
    }
    return { braking, minGap };
  }

  it('a walker heading into the lane ahead is braked for at once, and never reached', () => {
    const r = run(true);
    expect(r.braking).toBe('obstacle');
    expect(r.minGap).toBeGreaterThan(1);
  });

  it('someone just standing on the kerb is no reason to brake', () => {
    expect(run(false).braking).toBe('none');
  });
});
