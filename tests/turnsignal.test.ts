import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { createTrafficBrain, laneGeometry, stepTraffic } from '../src/ai/traffic';
import { createVehicle } from '../src/vehicle/vehicle';
import { Rng } from '../src/core/rng';
import type { AiContext } from '../src/ai/context';
import { wrapAngle } from '../src/core/math';

const city = new City(1337);

function ctxFor(vehicles: ReturnType<typeof createVehicle>[]): AiContext {
  return {
    city, time: 0, rng: new Rng(4), vehicles, peds: [],
    player: { x: 1e5, z: 1e5, vx: 0, vz: 0, heading: 0, vehicleId: null, onFoot: true, alive: true },
  };
}

/** A car on edge a->b, `fromEnd` metres before b, with `next` already chosen. */
function carBefore(a: number, b: number, next: number, fromEnd: number) {
  const g = laneGeometry(city, a, b);
  const t = g.len - fromEnd;
  const v = createVehicle(1, 'sedan', g.x0 + g.dx * t, g.z0 + g.dz * t, Math.atan2(g.dx, g.dz));
  v.driver = 'npc';
  v.vx = g.dx * 8;
  v.vz = g.dz * 8;
  const brain = createTrafficBrain(v.id, a, b);
  brain.next = next;
  return { v, brain };
}

describe('traffic indicators (brain.turnSignal)', () => {
  const a = city.nodeAt[20][11];
  const b = city.nodeAt[20][12];
  const nb = city.traffic.neighbours(b);
  const na = city.traffic.nodes[a];
  const nbN = city.traffic.nodes[b];
  const turnOf = (n: number) => {
    const m = city.traffic.nodes[n];
    return wrapAngle(Math.atan2(m.x - nbN.x, m.z - nbN.z) - Math.atan2(nbN.x - na.x, nbN.z - na.z));
  };

  it('blinks the side of the coming turn (left = -1, right = 1), off going straight', () => {
    const turns = nb.filter((n) => n !== a);
    expect(turns.length).toBeGreaterThan(1);
    for (const n of turns) {
      const { v, brain } = carBefore(a, b, n, 25);
      stepTraffic(brain, v, ctxFor([v]), 1 / 60);
      const turn = turnOf(n);
      const want = Math.abs(turn) < 0.3 ? 0 : turn > 0 ? -1 : 1;
      expect(brain.turnSignal).toBe(want);
    }
  });

  it('is off far from the junction', () => {
    const left = nb.find((n) => n !== a && Math.abs(turnOf(n)) > 0.3)!;
    const g = laneGeometry(city, a, b);
    const { v, brain } = carBefore(a, b, left, g.len - g.crossHalf - 10);
    stepTraffic(brain, v, ctxFor([v]), 1 / 60);
    expect(brain.turnSignal).toBe(0);
  });
});
