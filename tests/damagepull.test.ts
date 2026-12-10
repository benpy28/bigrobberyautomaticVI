import { describe, expect, it } from 'vitest';
import { createVehicle, forwardSpeed, stepVehicle, VehicleInput } from '../src/vehicle/vehicle';
import { wrapAngle } from '../src/core/math';

/**
 * A car bent on one side pulls to that side (`DAMAGE_PULL` in tyreStep), but gently at speed: the pull is
 * scaled down with speed like the steering lock and capped as a yaw rate. Unscaled, one side scrape (0.1)
 * made a sports car at 50 m/s yaw 5 deg and drift 2.3 m in 2 s hands off, into the kerb at 2.6 s.
 */
const DT = 1 / 60;

function cruise(kind: 'sports' | 'sedan', speed: number, side: number, steer: number, seconds: number) {
  const v = createVehicle(1, kind, 0, 0, Math.PI / 2); // heading +x
  v.vx = speed;
  v.damage.right = side;
  let maxLat = 0;
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    const fs = forwardSpeed(v);
    const input: VehicleInput = { throttle: fs < speed - 0.3 ? 1 : fs > speed + 0.3 ? -0.3 : 0.2, steer, handbrake: false, boost: false };
    stepVehicle(v, input, DT, null);
    maxLat = Math.max(maxLat, Math.abs(v.z));
  }
  return { lat: Math.abs(v.z), maxLat, turn: Math.abs(wrapAngle(v.heading - Math.PI / 2)) };
}

describe('side damage pull', () => {
  it('a side scrape pulls gently at motorway speed, hands off', () => {
    for (const spd of [30, 50]) {
      const r = cruise('sports', spd, 0.1, 0, 2);
      expect(r.maxLat).toBeLessThan(0.3);
      expect(r.turn).toBeLessThan((1 * Math.PI) / 180);
    }
  });

  it('a badly bent car still pulls, and you can feel it', () => {
    const straight = cruise('sedan', 20, 0, 0, 3);
    const bent = cruise('sedan', 20, 1, 0, 3);
    expect(bent.turn).toBeGreaterThan(straight.turn + (3 * Math.PI) / 180);
    // ...but a small counter-steer holds it in its lane.
    let best = Infinity;
    for (const steer of [-0.04, -0.02, 0.02, 0.04]) best = Math.min(best, cruise('sedan', 20, 1, steer, 4).maxLat);
    expect(best).toBeLessThan(1.5);
  });
});
