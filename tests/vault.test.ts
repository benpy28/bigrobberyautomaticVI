import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { PLAYER_RADIUS } from '../src/player/player';
import { beltLine, bodyTop } from '../src/vehicle/bodyBox';
import { clearAt } from '../src/core/footCollision';
import type { VehicleState } from '../src/vehicle/vehicle';

const DT = 1 / 60;
const WEST = -Math.PI / 2; // cameraYaw facing -X

function quiet() {
  const sim = new Simulation(41);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  sim.vehicles = sim.vehicles.filter((v) => Math.hypot(v.x - sim.player.x, v.z - sim.player.z) > 40);
  return sim;
}

/** A parked sedan 3 m west of the player, side-on (heading 0: its width runs along X). */
function parked(sim: Simulation): VehicleState {
  const car = sim.spawnVehicle('sedan', sim.player.x - 3, sim.player.z, 0);
  car.driver = 'none';
  return car;
}

const run = (sim: Simulation, n: number, f: Partial<InputFrame>, each?: (i: number) => void) => {
  for (let i = 0; i < n; i++) {
    sim.step({ ...emptyInput(), cameraYaw: WEST, ...f }, DT);
    each?.(i);
  }
};

const inside = (car: VehicleState, x: number, z: number, pad = 0) =>
  Math.abs(x - car.x) < car.spec.width / 2 + pad && Math.abs(z - car.z) < car.spec.length / 2 + pad;

describe('cars are solid to people on foot', () => {
  it('walking into a parked car stops you at its side', () => {
    const sim = quiet();
    const car = parked(sim);
    let minX = Infinity;
    run(sim, 150, { moveZ: 1 }, () => (minX = Math.min(minX, sim.player.x)));
    expect(minX).toBeGreaterThan(car.x + car.spec.width / 2 + PLAYER_RADIUS - 0.05);
    expect(sim.player.vault).toBeUndefined();
    expect(sim.player.y).toBeLessThan(0.3 + sim.city.groundHeight(sim.player.x, sim.player.z));
  });

  it('walking at it on a slant slides along the side instead of sticking', () => {
    const sim = quiet();
    const car = parked(sim);
    const z0 = sim.player.z;
    // Walk west-south-west into the car's side.
    run(sim, 180, { moveZ: 1, cameraYaw: WEST - 0.5 });
    expect(sim.player.z).toBeLessThan(z0 - 3);
    expect(inside(car, sim.player.x, sim.player.z)).toBe(false);
  });

  it('sprinting into the side over the bonnet vaults you to the far side in under a second', () => {
    const sim = quiet();
    const car = parked(sim);
    sim.player.z = car.z + car.spec.length / 2 - 0.55;
    const far = car.x - car.spec.width / 2 - PLAYER_RADIUS;
    expect(clearAt(sim.footWorld, far - 0.3, sim.player.z, sim.player.y, PLAYER_RADIUS)).toBe(true);
    let started = -1;
    let landed = -1;
    run(sim, 150, { moveZ: 1, sprint: true }, (i) => {
      if (started < 0 && sim.player.vault) started = i;
      if (started >= 0 && landed < 0 && !sim.player.vault) landed = i;
      if (sim.player.vault) expect(sim.player.vault.topY - car.y).toBeCloseTo(beltLine(car.spec), 3);
    });
    expect(started).toBeGreaterThanOrEqual(0);
    expect((landed - started) * DT).toBeLessThan(1);
    expect(sim.player.x).toBeLessThan(far);
    expect(sim.player.health).toBe(100);
  });

  it('a jump at the side climbs onto the roof and you stand there', () => {
    const sim = quiet();
    const car = parked(sim);
    sim.player.z = car.z - 0.3; // beside the cabin
    sim.player.x = car.x + car.spec.width / 2 + PLAYER_RADIUS + 0.2;
    run(sim, 1, { moveZ: 1, jump: true });
    expect(sim.player.vault?.kind).toBe('climb');
    run(sim, 90, {});
    expect(sim.player.y).toBeCloseTo(car.y + bodyTop(car.spec), 2);
    expect(inside(car, sim.player.x, sim.player.z)).toBe(true);
    // Walk off the far side: down you come, beside the car.
    run(sim, 90, { moveZ: 1 });
    expect(sim.player.y).toBeLessThan(sim.city.groundHeight(sim.player.x, sim.player.z) + 0.05);
    expect(inside(car, sim.player.x, sim.player.z)).toBe(false);
  });

  it('no tunnelling: thrown at the car at 30 m/s you stop at its side', () => {
    const sim = quiet();
    const car = parked(sim);
    sim.player.down = 0.6;
    sim.player.vx = -30;
    sim.player.vy = 0.5;
    sim.player.onGround = false;
    run(sim, 20, {});
    expect(sim.player.x).toBeGreaterThan(car.x + car.spec.width / 2);
  });

  it('a top sprint (speed buff) into the cabin never ends inside the car', () => {
    const sim = quiet();
    const car = parked(sim);
    sim.player.z = car.z - 0.3;
    sim.player.buffs.speed = 30;
    run(sim, 120, { moveZ: 1, sprint: true }, () => expect(inside(car, sim.player.x, sim.player.z, -0.05)).toBe(false));
    expect(sim.player.x).toBeGreaterThan(car.x);
  });

  it('a tall building wall blocks a sprint and is never vaulted', () => {
    const sim = quiet();
    // Run at the side wall of a building near the player, away from its door.
    const b = sim.city.buildings.find((q) => {
      const x = q.box.minX - 3;
      const z = q.box.minZ + 1.2;
      return q.height > 4 && q.box.maxZ - q.box.minZ > 8 && Math.hypot(x - sim.player.x, z - sim.player.z) < 200 &&
        clearAt(sim.footWorld, x, z, sim.city.groundHeight(x, z), PLAYER_RADIUS) && sim.city.buildingAt(x, z) < 0;
    })!;
    expect(b).toBeDefined();
    sim.vehicles = [];
    sim.player.x = b.box.minX - 3;
    sim.player.z = b.box.minZ + 1.2;
    sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
    run(sim, 120, { moveZ: 1, sprint: true, cameraYaw: Math.PI / 2 }, () => expect(sim.player.vault).toBeUndefined());
    run(sim, 1, { moveZ: 1, jump: true, cameraYaw: Math.PI / 2 });
    run(sim, 60, { moveZ: 1, cameraYaw: Math.PI / 2 }, () => expect(sim.player.vault).toBeUndefined());
    expect(sim.player.x).toBeLessThan(b.box.minX - PLAYER_RADIUS + 0.05);
  });

  it('F still gets you in (and out beside the car, not inside it)', () => {
    const sim = quiet();
    const car = parked(sim);
    sim.player.x = car.x + car.spec.width / 2 + 0.8;
    run(sim, 1, { interact: true });
    run(sim, 120, {});
    expect(sim.mode.mode).toBe('driving');
    run(sim, 1, { interact: true });
    run(sim, 120, {});
    expect(sim.mode.mode).toBe('onFoot');
    expect(inside(car, sim.player.x, sim.player.z, PLAYER_RADIUS - 0.05)).toBe(false);
  });

  it('a moving car still knocks you down', () => {
    const sim = quiet();
    const v = sim.spawnVehicle('sedan', sim.player.x, sim.player.z - 15, 0);
    v.driver = 'none';
    v.vz = 14;
    let wasDown = false;
    run(sim, 60, {}, () => (wasDown ||= sim.player.down > 0));
    expect(wasDown).toBe(true);
    expect(sim.player.health).toBeLessThan(90);
  });

  it('parked cars keep pedestrians out too', () => {
    const sim = quiet();
    const car = parked(sim);
    const q = sim.spawnPed(car.x + 0.3, car.z + 0.5, 'civ');
    q.mode = 'idle';
    q.timer = 99;
    run(sim, 30, {});
    expect(inside(car, q.x, q.z)).toBe(false);
  });
});
