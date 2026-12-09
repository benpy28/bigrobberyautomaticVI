import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { createPoliceUnit } from '../src/ai/police';
import { weaponIndex, ensureCarried } from '../src/player/player';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function quiet(seed = 8) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

type Priv = {
  policeShot(x: number, y: number, z: number, c: number): void;
  npcShotAtPlayer(x: number, z: number, c: number): void;
  hitPed(p: unknown, a: number, kx: number, kz: number): void;
  hitVehicle(v: unknown, a: number): void;
  hitOccupant(v: unknown, a: number): void;
};

describe("gunfire and blasts that aren't yours", () => {
  it('police gunfire sends bystanders running, with no crime against you', () => {
    const sim = quiet();
    const p = sim.spawnPed(sim.player.x + 20, sim.player.z + 5, 'civ');
    p.mode = 'walk';
    const q = sim.spawnPed(sim.player.x + 120, sim.player.z, 'civ');
    q.mode = 'walk';
    (sim as unknown as Priv).policeShot(sim.player.x + 15, 1.3, sim.player.z, 0);
    expect(['flee', 'cower']).toContain(p.mode);
    expect(q.mode).toBe('walk');
    expect(sim.wanted.stars).toBe(0);
    expect(sim.detection.incidents.size).toBe(0);
  });

  it('an armed civilian shooting at you scares people too', () => {
    const sim = quiet();
    const p = sim.spawnPed(sim.player.x - 20, sim.player.z, 'civ');
    p.mode = 'walk';
    (sim as unknown as Priv).npcShotAtPlayer(sim.player.x - 10, sim.player.z, 0);
    expect(['flee', 'cower']).toContain(p.mode);
    expect(sim.detection.incidents.size).toBe(0);
  });

  it("a blast that wasn't yours (a tank shell) scares people within earshot", () => {
    const sim = quiet();
    const p = sim.spawnPed(sim.player.x + 30, sim.player.z, 'civ');
    p.mode = 'walk';
    sim.explode(sim.player.x + 60, 0.5, sim.player.z, 6, 90, false);
    expect(['flee', 'cower']).toContain(p.mode);
    expect(sim.detection.incidents.size).toBe(0);
  });
});

describe('one assault per victim per 6 s', () => {
  it('a flurry of punches on a civilian is one assault', () => {
    const sim = quiet();
    const p = sim.spawnPed(sim.player.x + 1, sim.player.z, 'civ');
    p.health = 500;
    for (let i = 0; i < 5; i++) (sim as unknown as Priv).hitPed(p, 5, 0, 0);
    expect(sim.record.unsolved.assault ?? 0).toBe(1);
    sim.time += 7;
    (sim as unknown as Priv).hitPed(p, 5, 0, 0);
    expect(sim.record.unsolved.assault ?? 0).toBe(2);
  });

  it('a burst through a police car window is one assault on police', () => {
    const sim = quiet();
    const car = sim.spawnVehicle('cruiser', sim.player.x + 15, sim.player.z, 0);
    car.driver = 'police';
    sim.police.set(car.id, createPoliceUnit(car.id, 'patrol', 0, 1, 1));
    car.occupantHealth = 1000;
    for (let i = 0; i < 4; i++) (sim as unknown as Priv).hitOccupant(car, 5);
    const n = (sim.record.known.assaultPolice ?? 0) + (sim.record.unsolved.assaultPolice ?? 0);
    expect(n).toBe(1);
  });

  it("shooting a police car's bodywork is attacking the police: the crew gets out", () => {
    const sim = quiet();
    ensureCarried(sim.player, weaponIndex('pistol'));
    const car = sim.spawnVehicle('cruiser', sim.player.x + 15, sim.player.z, 0);
    car.driver = 'police';
    const u = createPoliceUnit(car.id, 'patrol', 0, 1, 1);
    sim.police.set(car.id, u);
    (sim as unknown as Priv).hitVehicle(car, 10);
    (sim as unknown as Priv).hitVehicle(car, 10);
    const n = (sim.record.known.assaultPolice ?? 0) + (sim.record.unsolved.assaultPolice ?? 0);
    expect(n).toBe(1);
    expect(u.crewOut).toBe(true);
    expect(sim.peds.filter((p) => p.role === 'cop').length).toBe(2);
    run(sim, 0.1);
  });
});
