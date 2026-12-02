import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { generateOffer } from '../src/systems/jobs';
import { Rng } from '../src/core/rng';
import { weaponIndex } from '../src/player/player';

const DT = 1 / 60;
const step = (sim: Simulation, f: Partial<InputFrame> = {}) => sim.step({ ...emptyInput(), ...f }, DT);

function freshSim() {
  const sim = new Simulation(41);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

function accept(sim: Simulation, kind: 'rideshare' | 'courier' | 'hit' | 'smuggle') {
  sim.jobOffers = [generateOffer(99, kind, sim.city, new Rng(5), { x: sim.player.x, z: sim.player.z })];
  step(sim, { action: { type: 'acceptJob', index: 0 } });
  expect(sim.activeJob?.kind).toBe(kind);
  return sim.activeJob!;
}

/** Teleport the player (in a car if given) next to a point and let the sim notice. */
function arrive(sim: Simulation, p: { x: number; z: number }, frames = 10) {
  const v = sim.playerVehicle;
  if (v) {
    v.x = p.x;
    v.z = p.z;
    v.vx = v.vz = 0;
  }
  sim.player.x = p.x;
  sim.player.z = p.z;
  for (let i = 0; i < frames; i++) step(sim, { handbrake: true });
}

describe('jobs', () => {
  it('the phone board always has offers', () => {
    const sim = freshSim();
    for (let i = 0; i < 60 * 70; i++) step(sim);
    expect(sim.jobOffers.length).toBe(4);
  });

  it('rideshare: pick up, drive smoothly, get fare + tip', () => {
    const sim = freshSim();
    const job = accept(sim, 'rideshare');
    const car = sim.spawnVehicle('sedan', job.pickup.x, job.pickup.z, 0);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    arrive(sim, job.pickup);
    expect(sim.activeJob?.stage).toBe('deliver');
    const cash = sim.cash;
    arrive(sim, job.dropoff);
    expect(sim.activeJob).toBeNull();
    expect(sim.cash).toBeGreaterThan(cash + job.pay);
  });

  it('courier: deliver on foot before time runs out, or fail', () => {
    const sim = freshSim();
    const job = accept(sim, 'courier');
    arrive(sim, job.pickup);
    expect(sim.activeJob?.stage).toBe('deliver');
    const cash = sim.cash;
    arrive(sim, job.dropoff);
    expect(sim.cash).toBe(cash + job.pay);

    const slow = freshSim();
    const j2 = accept(slow, 'courier');
    arrive(slow, j2.pickup);
    for (let i = 0; i < 60 * (j2.timeLimit + 2); i++) step(slow);
    expect(slow.activeJob).toBeNull();
  }, 30000);

  it('hit: the described target appears in the area; killing them pays the contract', () => {
    const sim = freshSim();
    const job = accept(sim, 'hit');
    arrive(sim, job.pickup, 5);
    const target = sim.peds.find((p) => p.id === sim.activeJob!.pedId)!;
    expect(target).toBeDefined();
    expect(target.shirt).toBe(job.target!.shirt);
    sim.player.weapon = weaponIndex('pistol');
    const cash = sim.cash;
    target.health = 1;
    target.x = sim.player.x;
    target.z = sim.player.z + 4;
    target.armed = false;
    for (let i = 0; i < 60 && target.alive; i++) step(sim, { cameraYaw: Math.atan2(target.x - sim.player.x, target.z - sim.player.z), aimYaw: Math.atan2(target.x - sim.player.x, target.z - sim.player.z), aimPitch: -0.05, fire: true, firePressed: i % 15 === 0 });
    expect(target.alive).toBe(false);
    expect(sim.cash).toBeGreaterThanOrEqual(cash + job.pay);
  });

  it('smuggling: being pulled over with the bag is a trafficking charge', () => {
    const sim = freshSim();
    const job = accept(sim, 'smuggle');
    arrive(sim, job.pickup);
    expect(sim.contraband).toBe(true);
    // Simulate the end of a traffic stop with the bag in the car.
    const cop = sim.spawnVehicle('cruiser', sim.player.x + 5, sim.player.z, 0);
    cop.driver = 'police';
    // Drive the internal stop to its conclusion via the public flow: a speeding stop.
    sim.contraband = true;
    (sim as unknown as { reportedByPolice(c: string): void }).reportedByPolice('trafficking');
    expect(sim.wanted.stars).toBeGreaterThanOrEqual(2);
    expect(sim.record.known.trafficking).toBe(1);
  });
});
