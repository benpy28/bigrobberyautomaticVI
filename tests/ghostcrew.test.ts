import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { createPoliceUnit } from '../src/ai/police';
import { hurtPed } from '../src/ai/peds';
import { right } from '../src/core/math';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

/** A cruiser parked beside the player, its crew out on foot. */
function crewOut(seed = 8) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  const r = right(sim.player.heading);
  const car = sim.spawnVehicle('cruiser', sim.player.x + r.x * 2.4, sim.player.z + r.z * 2.4, sim.player.heading);
  car.driver = 'police';
  const u = createPoliceUnit(car.id, 'pursue', 0, 1, 1);
  sim.police.set(car.id, u);
  (sim as unknown as { dismountCrew(u: unknown, v: unknown): void }).dismountCrew(u, car);
  const crew = sim.peds.filter((p) => p.role === 'cop');
  return { sim, car, u, crew };
}

describe('an empty police car has nobody in it', () => {
  it('when the whole crew is killed the car is left empty, not driven off by a ghost', () => {
    const { sim, car, crew } = crewOut();
    expect(crew.length).toBe(2);
    for (const c of crew) hurtPed(c, 999);
    sim.wanted.setMinimum(1);
    run(sim, 0.5);
    expect(sim.police.has(car.id)).toBe(false);
    expect(car.driver).toBe('none');
  });

  it('getting in a cruiser its crew left: no struggle, no extra officer, and the car is hot at once', () => {
    const { sim, car } = crewOut();
    // Crew far away (out searching).
    for (const p of sim.peds) {
      p.x += 60;
    }
    const copsBefore = sim.peds.filter((p) => p.role === 'cop').length;
    sim.step({ ...emptyInput(), interact: true }, DT);
    expect(sim.mode.mode).toBe('entering');
    expect(sim.mode.jacking).toBe(false);
    run(sim, 3);
    expect(sim.mode.mode).toBe('driving');
    expect(car.driver).toBe('player');
    expect(sim.peds.filter((p) => p.role === 'cop').length).toBe(copsBefore);
    expect(sim.police.has(car.id)).toBe(false);
    expect(sim.hotVehicles.has(car.id)).toBe(true);
  });

  it('a round through the window of an empty cruiser kills nobody', () => {
    const { sim, car } = crewOut();
    const kills = sim.stats.kills;
    (sim as unknown as { hitOccupant(v: unknown, a: number): void }).hitOccupant(car, 500);
    expect(sim.stats.kills).toBe(kills);
    expect(sim.record.known.policeKilled ?? 0).toBe(0);
    expect(car.deadDriver).toBeUndefined();
  });

  it('a stolen harbour patrol boat stops being the patrol (it no longer sees or shoots you)', () => {
    const sim = new Simulation(8);
    sim.peds = [];
    for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.police.clear();
    const w = sim.city.water.find((q) => q.name && sim.city.berths(q, 1, 8, 3).length > 0)!;
    const berth = sim.city.berths(w, 1, 8, 3)[0];
    const boat = sim.spawnVehicle('policeboat', berth.x, berth.z, berth.heading);
    boat.y = w.level;
    boat.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: boat.id, timer: 0, jacking: false };
    sim.player.x = boat.x;
    sim.player.z = boat.z;
    (sim as unknown as { patrolBoat: number }).patrolBoat = boat.id;
    sim.wanted.setMinimum(1);
    sim.liveFix = false;
    run(sim, 0.2);
    expect((sim as unknown as { patrolBoat: number }).patrolBoat).toBe(-1);
    expect((sim as unknown as { computePoliceSight(): boolean }).computePoliceSight()).toBe(false);
  });
});
