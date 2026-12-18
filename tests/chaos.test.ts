import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { Rng } from '../src/core/rng';
import { WEAPONS } from '../src/player/player';

/**
 * Randomised "chaos monkey" runs: random movement, shooting, jacking, robbing,
 * mugging, buying and crimes in front of crowds, across several seeds. The
 * simulation must never throw and must keep its invariants.
 */
function chaos(seed: number, seconds: number) {
  const sim = new Simulation(seed);
  const rng = new Rng(seed * 31 + 7);
  sim.cash = 200000;
  sim.player.locker = WEAPONS.map((_w, i) => i).filter((i) => i > 0); // every gun in the locker
  let input: InputFrame = emptyInput();
  for (let i = 0; i < seconds * 60; i++) {
    if (i % 30 === 0) {
      input = {
        ...emptyInput(),
        moveX: rng.range(-1, 1),
        moveZ: rng.range(-0.3, 1),
        sprint: rng.chance(0.5),
        boost: rng.chance(0.3),
        handbrake: rng.chance(0.15),
        fire: rng.chance(0.35),
        rob: rng.chance(0.25),
        cameraYaw: rng.range(-Math.PI, Math.PI),
        cameraPitch: rng.range(-0.3, 0.3),
      };
      input.aimYaw = input.cameraYaw;
    }
    const f: InputFrame = {
      ...input,
      firePressed: input.fire && i % 10 === 0,
      interact: i % 240 === 0,
      jump: i % 97 === 0,
      digit: i % 333 === 0 ? rng.int(0, 9) : -1,
      cycleWeapon: i % 500 === 0,
    };
    // Every so often, teleport into a shop, the bank, a safe, or next to a car.
    if (i % 600 === 300) {
      const r = rng.next();
      const spot = r < 0.4 ? rng.pick(sim.locations) : r < 0.7 ? rng.pick(sim.city.loot) : null;
      if (spot && sim.mode.mode === 'onFoot') {
        sim.player.x = spot.x;
        sim.player.z = spot.z;
      }
    }
    if (i % 900 === 450) sim.crime(rng.pick(['assault', 'pedKilled', 'carjack', 'gunfire', 'theft'] as const));
    sim.step(f, 1 / 60);
    // Invariants.
    expect(Number.isFinite(sim.player.x) && Number.isFinite(sim.player.z)).toBe(true);
    expect(sim.wanted.stars).toBeGreaterThanOrEqual(0);
    expect(sim.wanted.stars).toBeLessThanOrEqual(6);
    expect(sim.cash).toBeGreaterThanOrEqual(0);
  }
  for (const v of sim.vehicles) expect(Number.isFinite(v.x) && Number.isFinite(v.z) && Number.isFinite(v.heading)).toBe(true);
  for (const p of sim.peds) expect(Number.isFinite(p.x) && Number.isFinite(p.z)).toBe(true);
  return sim;
}

describe('chaos runs', () => {
  for (const seed of [1, 2, 3, 1337, 9001]) {
    it(`seed ${seed}: 3 minutes of mayhem without errors`, () => {
      const sim = chaos(seed, 180);
      expect(sim.time).toBeGreaterThan(179);
    }, 150_000);
  }
});
