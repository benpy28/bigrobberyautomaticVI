import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { weaponIndex, type WeaponId } from '../src/player/player';
import { GLASS_BIT } from '../src/vehicle/bullets';

const DT = 1 / 60;

function empty(seed = 12): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  sim.vehicles = [];
  sim.police.clear();
  sim.traffic.clear();
  return sim;
}

function arm(sim: Simulation, w: WeaponId): void {
  sim.player.owned[weaponIndex(w)] = sim.player.carried[weaponIndex(w)] = true;
  sim.player.weapon = weaponIndex(w);
}

function swing(sim: Simulation, yaw: number): void {
  sim.player.heading = yaw;
  sim.step({ ...emptyInput(), cameraYaw: yaw, aimYaw: yaw, fire: true, firePressed: true }, DT);
  for (let i = 0; i < 50; i++) sim.step({ ...emptyInput(), cameraYaw: yaw, aimYaw: yaw }, DT);
}

function spy(sim: Simulation): string[] {
  const crimes: string[] = [];
  const orig = sim.crime.bind(sim);
  sim.crime = (c, ...rest) => {
    crimes.push(c);
    orig(c, ...rest);
  };
  return crimes;
}

/** A thin building wall and its normal (x-running or z-running). */
function wall(sim: Simulation) {
  for (const s of sim.city.solids) {
    if (s.kind !== 'wall' || s.building < 0 || s.maxY - s.minY < 3) continue;
    const w = s.box.maxX - s.box.minX;
    const d = s.box.maxZ - s.box.minZ;
    if (Math.min(w, d) > 0.8 || Math.max(w, d) < 6) continue;
    const alongX = w > d;
    return { cx: (s.box.minX + s.box.maxX) / 2, cz: (s.box.minZ + s.box.maxZ) / 2, nx: alongX ? 0 : 1, nz: alongX ? 1 : 0, half: Math.min(w, d) / 2 };
  }
  throw new Error('no wall');
}

describe('melee', () => {
  it('no punching through a wall', () => {
    const sim = empty();
    const w = wall(sim);
    arm(sim, 'fists');
    sim.player.x = w.cx + w.nx * (w.half + 0.5);
    sim.player.z = w.cz + w.nz * (w.half + 0.5);
    sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
    const p = sim.spawnPed(w.cx - w.nx * (w.half + 0.45), w.cz - w.nz * (w.half + 0.45));
    p.fixed = { x: p.x, z: p.z, facing: 0 };
    const h0 = p.health;
    swing(sim, Math.atan2(-w.nx, -w.nz));
    expect(p.health).toBe(h0);
  });

  it('a punch through a broken window hits the driver', () => {
    const sim = empty();
    const road = sim.city.roadsX[20];
    const z = sim.city.roadsZ[11].c + 25;
    const car = sim.spawnVehicle('sedan', road.c, z, 0);
    car.y = sim.city.groundHeight(car.x, car.z);
    car.driver = 'npc';
    // Heading 0: the driver's side (left) is +X.
    arm(sim, 'fists');
    sim.player.x = car.x + car.spec.width / 2 + 0.7;
    sim.player.z = car.z - 0.3;
    sim.player.y = car.y;
    swing(sim, -Math.PI / 2);
    expect(car.occupantHealth).toBe(100); // window up: nothing
    car.glass |= GLASS_BIT.left;
    sim.player.x = car.x + car.spec.width / 2 + 0.7;
    sim.player.z = car.z - 0.3;
    swing(sim, -Math.PI / 2);
    expect(car.occupantHealth).toBeLessThan(100);
  });

  it('a bat smashes a parked car\'s window (vandalism), then dents the panel', () => {
    const sim = empty();
    const road = sim.city.roadsX[20];
    const z = sim.city.roadsZ[11].c + 25;
    const car = sim.spawnVehicle('sedan', road.c, z, 0);
    car.y = sim.city.groundHeight(car.x, car.z);
    const crimes = spy(sim);
    arm(sim, 'bat');
    const at = () => {
      sim.player.x = car.x + car.spec.width / 2 + 1;
      sim.player.z = car.z - 0.3;
      sim.player.y = car.y;
    };
    at();
    swing(sim, -Math.PI / 2);
    expect(car.glass & GLASS_BIT.left).toBeTruthy();
    expect(crimes).toContain('vandalism');
    const h = car.health;
    const parts = car.parts.slice();
    // Window gone: the next swing goes into the door.
    at();
    sim.player.y = car.y - 0.2;
    swing(sim, -Math.PI / 2);
    expect(car.health < h || car.parts.some((p, i) => p > parts[i])).toBe(true);
  });

  it('a bat reaches a CCTV camera on the ceiling', () => {
    const sim = empty();
    const cam = sim.cameras[0];
    arm(sim, 'bat');
    // Find a standing spot below and a little in front of it.
    const f = { x: Math.sin(cam.heading), z: Math.cos(cam.heading) };
    sim.player.x = cam.x + f.x * 1.2;
    sim.player.z = cam.z + f.z * 1.2;
    sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
    const crimes = spy(sim);
    sim.player.y = cam.y - 3.1;
    swing(sim, Math.atan2(cam.x - sim.player.x, cam.z - sim.player.z));
    expect(cam.alive).toBe(false);
    expect(crimes).toContain('vandalism');
  });
});
