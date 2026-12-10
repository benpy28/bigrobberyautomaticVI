import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { forward } from '../src/core/math';
import { PLAYER_RADIUS } from '../src/player/player';
import type { VehicleState } from '../src/vehicle/vehicle';

// Bug report: "I exited the car in the (heist casing) circle and got teleported to spawn."
// The cause: a vault (sprinting into a car's side goes over the bonnet) that was still under way when
// you pressed F was left on the player. Nothing stepped it while you drove, so the first on-foot step
// after getting out, anywhere in the city, carried on with it and put you back where it started:
// beside the car you got into (after loading a save, the car parked at the start).

const DT = 1 / 60;
const WEST = -Math.PI / 2;
const step = (sim: Simulation, f: Partial<InputFrame> = {}) => sim.step({ ...emptyInput(), cameraYaw: WEST, ...f }, DT);

/** Sprint at the side of the car (heading 0: width along X) from the east until a vault starts. */
function startVault(sim: Simulation, car: VehicleState): void {
  const p = sim.player;
  p.x = car.x + car.spec.width / 2 + PLAYER_RADIUS + 0.6;
  p.z = car.z + car.spec.length / 2 - 0.55;
  p.y = sim.city.groundHeight(p.x, p.z);
  for (let i = 0; i < 60 && !p.vault; i++) step(sim, { moveZ: 1, sprint: true });
  expect(p.vault).toBeDefined();
}

/** Press F mid-vault and sit in the car. */
function enterMidVault(sim: Simulation, car: VehicleState): void {
  startVault(sim, car);
  step(sim, { moveZ: 1, sprint: true, interact: true });
  for (let i = 0; i < 60 && sim.mode.mode !== 'driving'; i++) step(sim);
  expect(sim.mode.mode).toBe('driving');
  expect(sim.mode.vehicleId).toBe(car.id);
}

/** Put the car (with you in it) at a spot, stopped, and let it settle. */
function parkAt(sim: Simulation, car: VehicleState, x: number, z: number, heading: number): void {
  car.x = x;
  car.z = z;
  car.y = sim.city.groundHeight(x, z);
  car.heading = heading;
  car.vx = car.vz = car.yawRate = 0;
  for (let i = 0; i < 30; i++) step(sim, { handbrake: true });
}

/** F to get out, then a few seconds standing about: where are you? */
function exitAndWait(sim: Simulation, car: VehicleState): number {
  step(sim, { interact: true });
  let worst = 0;
  for (let i = 0; i < 180; i++) {
    step(sim);
    const p = sim.player;
    expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
    worst = Math.max(worst, Math.hypot(p.x - car.x, p.z - car.z));
  }
  expect(sim.mode.mode).toBe('onFoot');
  return worst;
}

describe('getting out of a car never teleports you', () => {
  it('the report: got into the start car mid-vault, drove to the Velvet Lantern, got out by the door', () => {
    const sim = new Simulation(1337); // the game's default city
    const club = sim.heists.targets.find((t) => t.kind === 'club')!;
    expect(club.name).toBe('Velvet Lantern back office');
    sim.track('heist:2', club.doorX, club.doorZ, club.name);
    const car = sim.vehicles[0]; // the sports car parked beside the start
    expect(car.spec.kind).toBe('sports');
    enterMidVault(sim, car);
    const b = sim.city.buildings[club.building];
    const f = forward(b.door.facing);
    parkAt(sim, car, b.door.x + f.x * 6, b.door.z + f.z * 6, b.door.facing + Math.PI / 2);
    expect(exitAndWait(sim, car)).toBeLessThan(4);
    // In the casing circle, on foot.
    expect(Math.hypot(sim.player.x - club.doorX, sim.player.z - club.doorZ)).toBeLessThan(12);
  });

  it('a vault under way is dropped by anything that takes you off your feet: a car, the bus, the metro, a ladder, the water', () => {
    const sim = new Simulation(1337);
    const car = sim.vehicles[0];
    // Each of these leaves on-foot control; the vault must not survive any of them.
    startVault(sim, car);
    const vault = { ...sim.player.vault! };
    sim.mode = { mode: 'entering', vehicleId: car.id, timer: 0.5, jacking: false };
    step(sim);
    expect(sim.player.vault).toBeUndefined();
    sim.mode = { mode: 'onFoot', vehicleId: null, timer: 0, jacking: false };
    for (let i = 0; i < 60; i++) step(sim);

    sim.player.vault = { ...vault };
    const st = sim.metroStations[0];
    sim.metro = { from: st.id, to: sim.nextStation(st).id, t: 1 };
    step(sim);
    expect(sim.player.vault).toBeUndefined();
    for (let i = 0; i < 90; i++) step(sim);
    expect(sim.metro).toBeNull();
    // Up at the next station you stay there.
    const to = sim.nextStation(st);
    for (let i = 0; i < 60; i++) step(sim);
    expect(Math.hypot(sim.player.x - to.x, sim.player.z - to.z)).toBeLessThan(3);

    sim.player.vault = { ...vault };
    sim.player.swimming = true;
    step(sim);
    expect(sim.player.vault).toBeUndefined();
  });

  it('getting out next to many places (heists, dens, chop shops) puts you beside the car', () => {
    const sim = new Simulation(1337);
    const car = sim.vehicles[0];
    enterMidVault(sim, car);
    const spots: { x: number; z: number; facing: number }[] = [];
    for (const t of sim.heists.targets) spots.push(sim.city.buildings[t.building].door);
    for (const d of sim.contracts.dens) spots.push(sim.city.buildings[d.building].door);
    for (const c of sim.chop.shops) spots.push(sim.city.buildings[c.building].door);
    const driving = () => sim.mode.mode === 'driving';
    for (const s of spots) {
      if (!driving()) {
        // Back in (a plain walk up and F).
        const p = sim.player;
        p.x = car.x + car.spec.width / 2 + 1;
        p.z = car.z;
        step(sim, { interact: true });
        for (let i = 0; i < 60 && !driving(); i++) step(sim);
        expect(sim.mode.mode).toBe('driving');
      }
      const f = forward(s.facing);
      parkAt(sim, car, s.x + f.x * 7, s.z + f.z * 7, s.facing + Math.PI / 2);
      expect(exitAndWait(sim, car)).toBeLessThan(4);
    }
  });
});
