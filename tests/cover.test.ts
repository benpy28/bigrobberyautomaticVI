import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import type { VehicleState } from '../src/vehicle/vehicle';
import { StreetProps } from '../src/world/knockdown';
import type { City } from '../src/world/city';

/** A sim with nobody about: no people, no traffic, no police, no parked cars. */
function empty(seed = 12): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  sim.vehicles = [];
  sim.police.clear();
  sim.traffic.clear();
  return sim;
}

/** A spot in the middle of a core street (open on both sides along z). */
function street(sim: Simulation): { x: number; z: number } {
  const road = sim.city.roadsX[20];
  return { x: road.c, z: sim.city.roadsZ[11].c + 25 };
}

function place(sim: Simulation, x: number, z: number): void {
  sim.player.x = x;
  sim.player.z = z;
  sim.player.y = sim.city.groundHeight(x, z);
}

function parkAcross(sim: Simulation, kind: Parameters<Simulation['spawnVehicle']>[0], x: number, z: number): VehicleState {
  const v = sim.spawnVehicle(kind, x, z, Math.PI / 2);
  v.y = sim.city.groundHeight(x, z);
  return v;
}

// Private methods under test.
type Shooter = { policeShot(x: number, y: number, z: number, chance: number, gun?: string, skipPed?: number, skipVehicle?: number): void };

describe('cover from NPC fire', () => {
  it('an officer on target hits you in the open', () => {
    const sim = empty();
    const s = street(sim);
    place(sim, s.x, s.z);
    const h0 = sim.player.health;
    (sim as unknown as Shooter).policeShot(s.x, sim.player.y + 1.4, s.z + 20, 1);
    expect(sim.player.health).toBeLessThan(h0);
  });

  it('crouched behind a parked van, the rounds hit the van, not you; the tracer ends at the van', () => {
    const sim = empty();
    const s = street(sim);
    place(sim, s.x, s.z);
    const van = parkAcross(sim, 'van', s.x, s.z + 1.8);
    const shooter = sim as unknown as Shooter;
    for (let i = 0; i < 30; i++) {
      sim.tracers = [];
      shooter.policeShot(s.x, sim.player.y + 1.4, s.z + 20, 1);
      const t = sim.tracers[0];
      expect(t.bz).toBeGreaterThan(s.z + 0.5);
      expect(t.bz).toBeLessThan(s.z + 3.5);
    }
    expect(sim.player.health).toBe(100);
    expect(van.holes.length).toBeGreaterThan(0);
  });

  it('behind a sedan nearly every round from someone standing on the street is stopped', () => {
    const sim = empty();
    const s = street(sim);
    place(sim, s.x, s.z);
    parkAcross(sim, 'sedan', s.x, s.z + 1.8);
    let hurt = 0;
    const off = sim.bus.on('playerHurt', () => hurt++);
    for (let i = 0; i < 60; i++) {
      (sim as unknown as Shooter).policeShot(s.x, sim.player.y + 1.4, s.z + 20, 1);
      sim.player.health = 100;
    }
    off?.();
    expect(hurt).toBeLessThan(15);
  });

  it('a tree trunk stops a round that crosses it, by its radius and height', () => {
    const city = { props: [{ kind: 'palm', x: 0, z: 10, rot: 0.5 }] } as unknown as City;
    const sp = new StreetProps(city);
    expect(sp.items[0].cls).toBe('rooted');
    // Straight through the trunk at chest height: stopped about 9.65 m out.
    const t = sp.rayBlock(0, 1.4, 0, 0, 0, 1, 30);
    expect(t).toBeGreaterThan(9.5);
    expect(t).toBeLessThan(9.8);
    // Half a metre to the side of a 0.35 m trunk: clear.
    expect(sp.rayBlock(0.5, 1.4, 0, 0, 0, 1, 30)).toBe(30);
    // Over the top of it: clear.
    expect(sp.rayBlock(0, 9, 0, 0, 0, 1, 30)).toBe(30);
    // Knocked down: no longer in the way.
    sp.fallen.set(0, { t: 0, dx: 1, dz: 0, how: 'snap', speed: 0, rx: 0, rz: 10 });
    expect(sp.rayBlock(0, 1.4, 0, 0, 0, 1, 30)).toBe(30);
  });

  it('your rounds stop at a lamp post or trunk in the street', () => {
    const sim = empty();
    const items = sim.streetProps.items;
    const i = items.findIndex((p) => p.cls !== 'breakaway' && p.kind === 'palm');
    expect(i).toBeGreaterThanOrEqual(0);
    const tree = items[i];
    const g = sim.city.groundHeight(tree.x, tree.z);
    // A person right behind the trunk, you 8 m in front of it.
    const p = sim.spawnPed(tree.x, tree.z + 1.2);
    p.y = sim.city.groundHeight(p.x, p.z);
    const hit = (sim as unknown as { traceRound(...a: number[]): { kind: string } }).traceRound(tree.x, g + 1.4, tree.z - 8, 0, 0, 1, 12);
    expect(hit.kind).toBe('prop');
  });
});

describe('NPC rounds hit what is in between', () => {
  it('a bystander in the line of fire takes the round: hurt, and no crime on you', () => {
    const sim = empty();
    const s = street(sim);
    place(sim, s.x, s.z);
    const by = sim.spawnPed(s.x, s.z + 6);
    by.y = sim.city.groundHeight(by.x, by.z);
    const crimes: string[] = [];
    const orig = sim.crime.bind(sim);
    sim.crime = (c, ...rest) => {
      crimes.push(c);
      orig(c, ...rest);
    };
    const h0 = by.health;
    for (let i = 0; i < 5 && by.alive; i++) (sim as unknown as Shooter).policeShot(s.x, sim.player.y + 1.4, s.z + 20, 1);
    expect(by.health).toBeLessThan(h0);
    expect(crimes).toEqual([]);
    expect(sim.wanted.stars).toBe(0);
  });

  it('a miss flies on and holes a car parked behind you', () => {
    const sim = empty();
    const s = street(sim);
    place(sim, s.x, s.z);
    const car = parkAcross(sim, 'van', s.x, s.z - 4);
    // chance 0: every round is a miss (within a couple of metres): some land in the van behind you.
    for (let i = 0; i < 60; i++) (sim as unknown as Shooter).policeShot(s.x, sim.player.y + 1.4, s.z + 20, 0);
    expect(car.holes.length + (car.glass ? 1 : 0)).toBeGreaterThan(0);
    expect(sim.player.health).toBe(100);
  });
});
