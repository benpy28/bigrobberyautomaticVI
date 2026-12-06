import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { forward, right } from '../src/core/math';
import { weaponIndex, type WeaponId } from '../src/player/player';
import type { VehicleState } from '../src/vehicle/vehicle';
import { bodyLift } from '../src/vehicle/bodyBox';

const DT = 1 / 60;

function quiet(seed = 12): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  for (const id of [...sim.traffic.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.traffic.clear();
  return sim;
}

/** A car stopped on a core street pointing north (heading 0), with someone at the wheel. */
function parked(sim: Simulation, police = false): VehicleState {
  const road = sim.city.roadsX[20];
  const z = sim.city.roadsZ[11].c + 25;
  const car = police ? sim.spawnVehicle('cruiser', road.c - road.lane, z, 0) : sim.spawnTrafficCar('sedan')!;
  car.x = road.c - road.lane;
  car.z = z;
  car.heading = 0;
  car.vx = car.vz = 0;
  car.y = sim.city.groundHeight(car.x, car.z);
  if (police) car.driver = 'police';
  return car;
}

/** Where the driver's head and chest are drawn (the seated model in vehicleModel.ts, Low/High). */
function driverPoint(car: VehicleState, part: 'head' | 'chest') {
  const H = car.spec.height;
  const lift = bodyLift(car.spec);
  const seatY = lift + H * 0.55 - 0.12;
  const y = car.y + seatY + (part === 'head' ? 0.64 : 0.3);
  const f = forward(car.heading);
  const r = right(car.heading);
  const lf = -car.spec.length * 0.04;
  const lr = -car.spec.width * 0.2; // driver sits on the left
  return { x: car.x + f.x * lf + r.x * lr, y, z: car.z + f.z * lf + r.z * lr };
}

/** Stand the player `d` metres from the driver in direction (ux, uz) and fire `weapon` at the target, `n` times at most. */
function shoot(sim: Simulation, car: VehicleState, ux: number, uz: number, d: number, part: 'head' | 'chest', weapon: WeaponId, n: number) {
  sim.player.weapon = weaponIndex(weapon);
  sim.player.carried[weaponIndex(weapon)] = true;
  const hits: string[] = [];
  const offHit = sim.bus.on('pedHit', (e) => hits.push(e.part));
  let shots = 0;
  for (let i = 0; i < 60 * 3 * n && shots < n && car.driver !== 'none'; i++) {
    const tgt = driverPoint(car, part);
    sim.player.x = tgt.x + ux * d;
    sim.player.z = tgt.z + uz * d;
    sim.player.vx = sim.player.vz = 0;
    car.vx = car.vz = 0;
    const yaw = Math.atan2(tgt.x - sim.player.x, tgt.z - sim.player.z);
    const pitch = Math.atan2(tgt.y - (sim.player.y + 1.45), Math.hypot(tgt.x - sim.player.x, tgt.z - sim.player.z));
    const fire = i % 50 === 25;
    if (fire) shots++;
    sim.step({ ...emptyInput(), cameraYaw: yaw, aimYaw: yaw, aimPitch: pitch, aim: true, fire, firePressed: fire }, DT);
  }
  offHit?.();
  return { shots, hits };
}

describe('shooting people in cars', () => {
  // Heading 0: left (driver's side) is +X, the front is +Z.
  const sides: [string, number, number, number][] = [
    ['through the driver window', 1, 0, 8],
    ['through the windscreen', 0.25, 1, 8],
    ['from behind through the rear window', 0.2, -1, 9],
  ];
  for (const [name, ux0, uz0, d] of sides) {
    it(`a pistol to the head ${name} kills the driver, who slumps at the wheel`, () => {
      const sim = quiet();
      const car = parked(sim);
      const l = Math.hypot(ux0, uz0);
      const { shots, hits } = shoot(sim, car, ux0 / l, uz0 / l, d, 'head', 'pistol', 6);
      expect(car.deadDriver).toBe('civ');
      expect(shots).toBeLessThanOrEqual(6);
      expect(car.glass).not.toBe(0);
      expect(hits.length).toBeGreaterThan(0);
    });
  }

  it('a round in the chest through the side window wounds the driver (visible hit)', () => {
    const sim = quiet();
    const car = parked(sim);
    const hits: { part: string }[] = [];
    sim.bus.on('pedHit', (e) => hits.push(e));
    shoot(sim, car, 1, 0, 8, 'chest', 'pistol', 1);
    expect(hits.length).toBe(1);
    expect(car.occupantHealth).toBeLessThan(100);
  });

  it('a police car crew can be shot through the glass', () => {
    const sim = quiet();
    const car = parked(sim, true);
    const { shots } = shoot(sim, car, 1, 0, 8, 'head', 'pistol', 6);
    expect(car.deadDriver).toBe('cop');
    expect(shots).toBeLessThanOrEqual(6);
  });

  it('a shotgun at the driver window and a sniper round to the head both kill', () => {
    for (const w of ['shotgun', 'sniper'] as WeaponId[]) {
      const sim = quiet();
      const car = parked(sim);
      shoot(sim, car, 1, 0, w === 'shotgun' ? 5 : 12, 'head', w, 3);
      expect(car.deadDriver, w).toBe('civ');
    }
  });
});
