import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { RESET_AGE, StreetProps } from '../src/world/knockdown';

const DT = 1 / 60;

describe('street furniture falls over', () => {
  it('a car driving through a lamp post knocks it over the way it was going, losing a little speed and no health', () => {
    const sim = new Simulation(5);
    sim.peds = [];
    for (const id of [...sim.traffic.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.traffic.clear();
    // A lamp on the north kerb of a block: drive at it from the road, heading +z.
    const i = sim.city.props.findIndex((p) => p.kind === 'lamp' && p.rot === Math.PI && Math.hypot(p.x - sim.px, p.z - sim.pz) < 400);
    const lamp = sim.city.props[i];
    const car = sim.spawnVehicle('sedan', lamp.x, lamp.z - 9, 0);
    car.driver = 'none';
    sim.player.x = lamp.x + 6; // watching from nearby (so nothing gets despawned)
    sim.player.z = lamp.z - 4;
    const hp = car.health;
    let hitSpeed = 0;
    for (let k = 0; k < 90 && !sim.streetProps.fallen.has(i); k++) {
      car.vx = 0;
      car.vz = 18;
      car.heading = 0;
      car.x = lamp.x;
      sim.step(emptyInput(), DT);
      hitSpeed = Math.hypot(car.vx, car.vz);
    }
    const f = sim.streetProps.fallen.get(i);
    expect(f).toBeDefined();
    expect(f!.dz).toBeGreaterThan(0.8); // falls ahead of the car
    expect(hitSpeed).toBeGreaterThan(18 * 0.8); // slowed a bit, not stopped
    expect(hitSpeed).toBeLessThan(18);
    expect(car.health).toBe(hp);
  });

  it('walking or creeping past knocks nothing over', () => {
    const props = [{ kind: 'bin' as const, x: 0, z: 0, rot: 0 }];
    const sp = new StreetProps({ props });
    expect(sp.hit({ x: 0, z: 0, vx: 1, vz: 0, heading: 0, spec: { length: 4, width: 2 } }, 0)).toEqual([]);
    expect(sp.hit({ x: 0, z: 0, vx: 0, vz: 10, heading: 0, spec: { length: 4, width: 2 } }, 0)).toEqual([0]);
    // Already down: not hit twice.
    expect(sp.hit({ x: 0, z: 0, vx: 0, vz: 10, heading: 0, spec: { length: 4, width: 2 } }, 0)).toEqual([]);
  });

  it('only things actually under the car are hit', () => {
    const props = [{ kind: 'lamp' as const, x: 3, z: 0, rot: 0 }];
    const sp = new StreetProps({ props });
    // A 2 m wide car heading +z at x = 0 passes 3 m from the lamp.
    expect(sp.hit({ x: 0, z: 0, vx: 0, vz: 15, heading: 0, spec: { length: 4.5, width: 2 } }, 0)).toEqual([]);
  });

  it('fallen props are stood back up once you are far away', () => {
    const props = [{ kind: 'lamp' as const, x: 0, z: 0, rot: 0 }];
    const sp = new StreetProps({ props });
    sp.hit({ x: 0, z: 0, vx: 0, vz: 15, heading: 0, spec: { length: 4.5, width: 2 } }, 0);
    sp.tidy(10, 0, RESET_AGE + 1);
    expect(sp.fallen.size).toBe(1); // you're still right there
    sp.tidy(500, 0, RESET_AGE + 1);
    expect(sp.fallen.size).toBe(0);
  });
});
