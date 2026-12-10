import { describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { createVehicle } from '../src/vehicle/vehicle';
import { driveRoute, laneFor, Route } from '../src/ai/navigation';

const city = new City(1337);

/** A car at rest in its lane on a side street, routed straight up it, with a wreck nearby. */
function setup(wreckLat: number, wreckAhead: number) {
  const road = city.roadsX.find((r, i) => !r.avenue && i > 10)!;
  const z0 = city.roadsZ[12].c + 20;
  const lane = laneFor(city, road.c, z0, road.c, z0 + 100, 3.5);
  // Heading 0 = +Z; the lane is to the right of travel, i.e. towards -X.
  const x = road.c - lane;
  const car = createVehicle(1, 'interceptor', x, z0, 0);
  const wreck = createVehicle(2, 'bike', x - wreckLat, z0 + wreckAhead, 0);
  wreck.alive = false;
  const route: Route = { pts: [{ x: road.c, z: z0 + 150 }, { x: road.c, z: z0 + 300 }], idx: 0, start: { x: road.c, z: z0 }, lane: 3.5 };
  return driveRoute(car, route, { city, cruise: 10, overtake: true, others: [car, wreck] });
}

describe('driving past a wreck', () => {
  it('a wreck at the kerb beside the lane is no reason to stop', () => {
    // (A wrecked bike by the kerb held a police car still for 20 s: it was judged against the road's centre line.)
    expect(setup(2.7, 4.5).throttle).toBeGreaterThan(0.3);
  });

  it('a wreck in the lane still stops the car', () => {
    expect(setup(0, 4.5).throttle).toBeLessThanOrEqual(0);
  });
});
