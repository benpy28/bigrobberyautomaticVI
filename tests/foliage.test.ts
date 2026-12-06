import { describe, expect, it } from 'vitest';
import { createVehicle, speed } from '../src/vehicle/vehicle';
import { City } from '../src/world/city';
import { Foliage, footing, type FoliageItem } from '../src/world/foliage';
import { RESET_AGE, RESET_DIST } from '../src/world/knockdown';

const DT = 1 / 60;

/** One hedge segment across the road ahead (running along x), the car heading +z towards it. */
function hedgeAhead(): { fol: Foliage; item: FoliageItem } {
  const item: FoliageItem = { kind: 'hedge', x: 0, z: 10, ax: 1, az: 0, hl: 1.2, hw: 0.4, h: 1.4, mass: 260, seed: 0.3 };
  return { fol: new Foliage({ items: [item] }), item };
}

/** Drive straight through (no tyre model: just the contact), returning the speed after. */
function driveThrough(kind: 'sedan' | 'bus' | 'compact', v0: number, driver: 'player' | 'npc' = 'player') {
  const { fol } = hedgeAhead();
  const v = createVehicle(1, kind, 0, 0, 0);
  v.driver = driver;
  v.vz = v0;
  for (let t = 0; t < 3; t += DT) {
    v.z += v.vz * DT;
    fol.collide(v, t, DT);
  }
  return { fol, after: speed(v) };
}

describe('bushes and hedges', () => {
  it('driving through a hedge at 50 km/h slows the car but never stops it, and flattens the hedge', () => {
    const { fol, after } = driveThrough('sedan', 50 / 3.6);
    expect(after).toBeLessThan((50 / 3.6) * 0.92);
    expect(after).toBeGreaterThan((50 / 3.6) * 0.6);
    expect(fol.flat.has(0)).toBe(true);
    const f = fol.flat.get(0)!;
    expect(f.dz).toBeCloseTo(1, 3); // pushed over the way the car went
  });

  it('a heavy bus barely notices; a light car loses more; AI cars keep the forgiving contact', () => {
    const bus = driveThrough('bus', 12).after / 12;
    const compact = driveThrough('compact', 12).after / 12;
    const npc = driveThrough('compact', 12, 'npc').after / 12;
    expect(bus).toBeGreaterThan(compact);
    expect(npc).toBeGreaterThan(compact);
    expect(npc).toBeGreaterThan(0.9);
  });

  it('grows back once you are well away and some time has passed (like knocked-down props)', () => {
    const { fol } = driveThrough('sedan', 12);
    fol.tidy(0, 0, 10);
    expect(fol.flat.size).toBe(1); // too soon, too close
    fol.tidy(RESET_DIST + 50, 0, 10 + RESET_AGE + 5);
    expect(fol.flat.size).toBe(0);
  });

  it('the city has hedges round the Palm Crest villas and bushes in the parks, deterministically', () => {
    const a = new Foliage(new City(1337));
    const b = new Foliage(new City(1337));
    expect(a.items.filter((i) => i.kind === 'hedge').length).toBeGreaterThan(20);
    expect(a.items.filter((i) => i.kind === 'bush').length).toBeGreaterThan(20);
    expect(a.items.map((i) => [i.x, i.z, i.h])).toEqual(b.items.map((i) => [i.x, i.z, i.h]));
  });
  it('seats a hedge on sloping ground along its whole length: never floats, never buried deep', () => {
    // A 1-in-6 slope along the hedge, with a bump and a dip, and a cross-fall.
    const ground = (x: number, z: number) => x / 6 + 0.05 * Math.sin(x * 3) + z * 0.08;
    const it: FoliageItem = { kind: 'hedge', x: 3, z: 0, ax: 1, az: 0, hl: 1.2, hw: 0.4, h: 1.4, mass: 260, seed: 0.1 };
    const { y0, y1 } = footing(it, ground);
    for (let u = -1; u <= 1; u += 0.05) {
      for (const w of [-1, 0, 1]) {
        const base = y0 + ((y1 - y0) * (u + 1)) / 2;
        const g = ground(it.x + u * it.hl, it.z + w * it.hw);
        expect(base).toBeLessThanOrEqual(g + 1e-9); // no gap under it
        expect(g - base).toBeLessThan(0.35); // and not swallowed
      }
    }
    const bush: FoliageItem = { ...it, kind: 'bush', hl: 0.9, hw: 0.9 };
    const b = footing(bush, ground);
    expect(b.y0).toBe(b.y1);
    expect(b.y0).toBeLessThanOrEqual(ground(bush.x, bush.z));
  });

  it('people on foot cannot walk through a standing hedge or bush, but can step over a flattened one', () => {
    const { fol } = hedgeAhead(); // runs along x at z = 10, 0.8 m thick
    let x = 0.3;
    let z = 8;
    for (let i = 0; i < 200; i++) {
      z += 0.05; // walking +z into it
      ({ x, z } = fol.pushOut(x, z, 0.35));
    }
    expect(z).toBeLessThan(10 - 0.4 - 0.35 + 0.01);
    expect(fol.blocksPath(0, 8, 0, 12, 0.3)).toBe(true);
    expect(fol.blocksPath(5, 8, 5, 12, 0.3)).toBe(false);
    const bush = new Foliage({ items: [{ kind: 'bush', x: 0, z: 0, ax: 0, az: 1, hl: 1, hw: 1, h: 1.2, mass: 150, seed: 0 }] });
    const q = bush.pushOut(0.2, 0.1, 0.35);
    expect(Math.hypot(q.x, q.z)).toBeGreaterThan(1.1);
    // Driven flat: you can walk over it.
    fol.flat.set(0, { t: 0, touched: 0, dx: 0, dz: 1, speed: 10 });
    expect(fol.pushOut(0.3, 10, 0.35)).toEqual({ x: 0.3, z: 10 });
  });

  it('a thick hedge stops a round; a shot over the top or through a shrub goes on', () => {
    const { fol } = hedgeAhead();
    const flat = () => 0;
    // Chest-high shot straight through it.
    expect(fol.stopsRound(0, 1.2, 0, 0, 0, 1, 50, flat)).toBeCloseTo(9.6, 3);
    // Over the top (aimed up).
    expect(fol.stopsRound(0, 1.6, 0, 0, 0.05, 1, 50, flat)).toBe(50);
    // Off to the side.
    expect(fol.stopsRound(3, 1.2, 0, 0, 0, 1, 50, flat)).toBe(50);
    const bush = new Foliage({ items: [{ kind: 'bush', x: 0, z: 10, ax: 0, az: 1, hl: 1, hw: 1, h: 1.2, mass: 150, seed: 0 }] });
    expect(bush.stopsRound(0, 1, 0, 0, 0, 1, 50, flat)).toBe(50);
  });

  it('in the city: the player walking at a Palm Crest hedge stays on their side of it', async () => {
    const { Simulation } = await import('../src/game/simulation');
    const { emptyInput } = await import('../src/core/input');
    const sim = new Simulation(1337);
    sim.peds = [];
    const it = sim.foliage.items.find((i) => i.kind === 'hedge')!;
    // Stand 2 m off the hedge's side and walk straight at it.
    const nx = it.az;
    const nz = -it.ax;
    sim.player.x = it.x + nx * 2;
    sim.player.z = it.z + nz * 2;
    sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
    const toward = Math.atan2(-nx, -nz);
    for (let i = 0; i < 4 * 60; i++) sim.step({ ...emptyInput(), moveZ: 1, cameraYaw: toward }, 1 / 60);
    const side = (sim.player.x - it.x) * nx + (sim.player.z - it.z) * nz;
    expect(side).toBeGreaterThan(it.hw);
  }, 120000);
});
