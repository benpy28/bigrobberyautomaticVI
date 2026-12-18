import { describe, expect, it } from 'vitest';
import { DAY_LENGTH, Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';

const DT = 1 / 60;
const step = (sim: Simulation, f: Partial<InputFrame> = {}) => sim.step({ ...emptyInput(), ...f }, DT);

function freshSim() {
  const sim = new Simulation(41);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

function stand(sim: Simulation, p: { x: number; z: number }) {
  sim.player.x = p.x;
  sim.player.z = p.z;
  step(sim);
}

describe('daily life', () => {
  it('the clock advances with the simulation', () => {
    const sim = freshSim();
    const c0 = sim.clock;
    for (let i = 0; i < 600; i++) step(sim);
    expect(sim.clock - c0).toBeCloseTo(10 / DAY_LENGTH, 4);
  });

  it('hunger and energy drain; starving does no damage but slows sprinting by 20%', () => {
    const sim = freshSim();
    const h0 = sim.player.hunger;
    for (let i = 0; i < 60 * 30; i++) step(sim);
    expect(sim.player.hunger).toBeLessThan(h0);
    expect(sim.player.energy).toBeLessThan(90);
    sim.player.hunger = 0;
    const hp = sim.player.health;
    for (let i = 0; i < 60 * 10; i++) step(sim);
    expect(sim.player.health).toBe(hp);
    expect(sim.death).toBeFalsy();

    // Sprint distance over 1 s on open ground: fed vs starving. The player spawns on the beach, where sand
    // slows a sprint too (surface.ts), and the slower runner would spend longer on it; so run up the
    // asphalt of the coast road instead.
    const run = (hunger: number) => {
      const s = freshSim();
      s.player.hunger = hunger;
      s.player.energy = 100;
      s.player.x = s.city.beach.minX - 6;
      s.player.heading = 0;
      expect(s.city.surfaceKind(s.player.x, s.player.z)).toBe('asphalt');
      for (let i = 0; i < 20; i++) step(s, { moveZ: 1, sprint: true, cameraYaw: s.player.heading });
      const x0 = s.player.x, z0 = s.player.z;
      for (let i = 0; i < 60; i++) step(s, { moveZ: 1, sprint: true, cameraYaw: s.player.heading });
      return Math.hypot(s.player.x - x0, s.player.z - z0);
    };
    const fed = run(80);
    const starving = run(0);
    expect(fed).toBeGreaterThan(6); // nothing in the way
    expect(starving / fed).toBeCloseTo(0.8, 1);
  }, 90_000);

  it('exhausted players cannot sprint', () => {
    const sim = freshSim();
    sim.player.energy = 5;
    for (let i = 0; i < 30; i++) step(sim, { moveZ: 1, sprint: true });
    expect(sim.player.sprinting).toBe(false);
  });

  it('bank transfers only work at an ATM and never overdraw', () => {
    const sim = freshSim();
    sim.cash = 500;
    step(sim, { action: { type: 'bank', amount: 1000 } });
    expect(sim.bank).toBe(0);
    const store = sim.locations.find((l) => l.kind === 'store')!;
    stand(sim, store);
    expect(sim.atATM()).toBe(true);
    step(sim, { action: { type: 'bank', amount: 1000 } });
    expect(sim.bank).toBe(500);
    expect(sim.cash).toBe(0);
    step(sim, { action: { type: 'bank', amount: -100 } });
    expect(sim.bank).toBe(400);
    expect(sim.cash).toBe(100);
  });

  it('buying a home uses bank then cash; sleeping skips 8 hours, heals and saves', () => {
    const sim = freshSim();
    const listing = sim.homeListings()[0];
    expect(listing).toBeTruthy();
    sim.cash = 10;
    step(sim, { action: { type: 'service', id: `buyHome:${listing.building}` } });
    expect(sim.homes.has(listing.building)).toBe(false);
    sim.bank = listing.price - 100;
    sim.cash = 300;
    step(sim, { action: { type: 'service', id: `buyHome:${listing.building}` } });
    expect(sim.homes.has(listing.building)).toBe(true);
    expect(sim.bank).toBe(0);
    expect(sim.cash).toBe(200);

    let slept = 0;
    sim.bus.on('slept', () => slept++);
    stand(sim, sim.bedOf(listing.building));
    expect(sim.nearBed).toBe(true);
    sim.player.energy = 10;
    sim.player.health = 30;
    const c0 = sim.clock;
    for (let i = 0; i < 90 && slept === 0; i++) step(sim, { rob: true });
    expect(slept).toBe(1);
    expect(sim.player.energy).toBe(100);
    expect(sim.player.health).toBeGreaterThan(90);
    expect(((sim.clock - c0 + 1) % 1) * 24).toBeCloseTo(8, 0);
  });

  it('every bedside spot is clear of walls and furniture', () => {
    for (const seed of [41, 1, 7]) {
      const sim = new Simulation(seed);
      for (const l of sim.homeListings()) {
        const b = sim.bedOf(l.building);
        const g = sim.city.groundHeight(b.x, b.z);
        const hits = sim.city.solids.filter(
          (s) => s.collide && s.kind !== 'doorway' && b.x > s.box.minX - 0.35 && b.x < s.box.maxX + 0.35 && b.z > s.box.minZ - 0.35 && b.z < s.box.maxZ + 0.35 && s.minY < g + 1.5 && s.maxY > g + 0.3,
        );
        expect(hits.length).toBe(0);
      }
    }
  });

  it('bank, homes, clock and needs survive a save round-trip', () => {
    const sim = freshSim();
    const l = sim.homeListings()[1];
    sim.bank = 4321;
    sim.homes.add(l.building);
    sim.clock = 0.25;
    sim.player.hunger = 33;
    sim.player.energy = 44;
    const data = JSON.parse(JSON.stringify(sim.exportSave()));
    const sim2 = freshSim();
    sim2.importSave(data);
    expect(sim2.bank).toBe(4321);
    expect(sim2.homes.has(l.building)).toBe(true);
    expect(sim2.clock).toBe(0.25);
    expect(sim2.player.hunger).toBe(33);
    expect(sim2.player.energy).toBe(44);
  });
});
