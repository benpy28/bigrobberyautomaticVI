import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { WEAPONS } from '../src/player/player';
import { makeCases, runAim } from './helpers/aimHarness';

/**
 * Hit registration: with the crosshair on someone (head or torso, standing or cowering, 0.3-40 m),
 * an aimed pistol round through the full step path hits that part. The only misses allowed are
 * rounds that really meet something between your hand and them (a wall corner or a pole the camera
 * looks past), and those show an impact puff.
 */
describe('hit registration', () => {
  for (const pose of ['stand', 'cower'] as const) {
    for (const seed of [7, 31]) {
      it(`crosshair on a ${pose === 'stand' ? 'standing' : 'cowering'} person hits the part it is on (seed ${seed})`, () => {
        const sim = new Simulation(seed);
        const r = runAim(sim, makeCases(160, seed * 3 + 1, pose), 'camera');
        expect(r.trials).toBeGreaterThan(100);
        // Every miss met something solid first, and shows it.
        expect(r.misses.length - r.blocked).toBe(0);
        expect(r.misses.length).toBeLessThanOrEqual(Math.ceil(r.trials * 0.02));
        expect(r.rightPart).toBeGreaterThanOrEqual(r.hits - Math.ceil(r.hits * 0.02));
      }, 120000);
    }
  }

  it('the bang of your first shot does not make its target duck under that same round', () => {
    // The gunfire scares everyone within earshot, and a scared person ducks 15% of the time (scare's
    // Rng draw: forced to 0.1 here). The round is judged first, on the person standing as they were.
    let tried = 0;
    for (const bearing of [0, 1.2, 2.5]) {
      const sim = new Simulation(31);
      const rng = sim.rng as unknown as { next(): number };
      rng.next = () => 0.1;
      const r = runAim(sim, [{ dist: 9, bearing, y: 1.72, target: 'head', pose: 'stand' }], 'camera');
      if (r.trials === 0) continue;
      tried++;
      expect(r.misses.length, `bearing ${bearing}`).toBe(0);
      expect(r.rightPart).toBe(1);
    }
    expect(tried).toBeGreaterThan(0);
  });

  it('point blank (0.3-1.5 m): every round connects', () => {
    for (const pose of ['stand', 'cower'] as const) {
      const sim = new Simulation(7);
      const r = runAim(sim, makeCases(80, 5, pose, 0.3, 1.5), 'camera');
      expect(r.trials).toBeGreaterThan(50);
      expect(r.misses.length, pose).toBe(0);
    }
  }, 120000);

  it('the old aim (hand at the wall behind the crosshair) missed most people: the harness sees it', () => {
    const sim = new Simulation(7);
    const r = runAim(sim, makeCases(120, 11, 'stand'), 'legacy');
    expect(r.misses.length).toBeGreaterThan(r.trials * 0.5);
  }, 120000);

  it('a round from a muzzle already inside someone\'s body cylinder hits them (it used to be a miss)', () => {
    const sim = new Simulation(7);
    sim.peds = [];
    const p = sim.spawnPed(sim.player.x + 0.3, sim.player.z, 'civ');
    p.x = sim.player.x + 0.3;
    p.z = sim.player.z;
    p.y = sim.player.y;
    p.health = 500;
    const parts: string[] = [];
    sim.bus.on('pedHit', (e) => parts.push(e.part));
    const pistol = WEAPONS.find((w) => w.id === 'pistol')!;
    (sim as unknown as { hitscan(s: object): void }).hitscan({ weapon: pistol, ox: sim.player.x, oy: sim.player.y + 1.45, oz: sim.player.z, dx: 1, dy: 0, dz: 0 });
    expect(parts).toEqual(['torso']);
  });
});
