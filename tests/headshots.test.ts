import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { WEAPONS, type WeaponId } from '../src/player/player';
import { headShotLethal, hitSide, LETHAL_HEAD, torsoHurt } from '../src/ai/wounds';
import type { PedState } from '../src/ai/peds';

type Shooter = { hitscan(s: object): void };

/** A quiet scene: you, and one person `dist` m west of you facing you (or `heading`). */
function scene(dist: number, setup: (sim: Simulation) => PedState) {
  const sim = new Simulation(21);
  sim.peds = [];
  const p = setup(sim);
  p.x = sim.player.x - dist;
  p.z = sim.player.z;
  p.y = sim.player.y;
  p.heading = Math.PI / 2; // facing +x, towards you
  return { sim, p };
}

/** One round from chest height at you, aimed at their head (or `y` above their feet, `off` m to the side). */
function shoot(sim: Simulation, p: PedState, id: WeaponId, y = 1.7, off = 0) {
  const w = WEAPONS.find((x) => x.id === id)!;
  const ox = sim.player.x;
  const oy = sim.player.y + 1.5;
  const oz = sim.player.z;
  const dx = p.x - ox;
  const dy = p.y + y - oy;
  const dz = p.z + off - oz;
  const l = Math.hypot(dx, dy, dz);
  (sim as unknown as Shooter).hitscan({ weapon: w, ox, oy, oz, dx: dx / l, dy: dy / l, dz: dz / l });
}

const civ = (health: number) => (sim: Simulation) => {
  const p = sim.spawnPed(0, 0, 'civ');
  p.health = health;
  return p;
};
const ganger = (sim: Simulation) => {
  const p = sim.spawnPed(0, 0, 'civ');
  p.gang = 0;
  p.armed = true;
  p.health = 120;
  return p;
};
const HEAVY: WeaponId[] = ['revolver', 'rifle', 'lmg', 'minigun', 'sniper', 'shotgun', 'autoshotgun'];

describe('head shots', () => {
  it('heavy guns are flagged; pistol, SMG and melee are not', () => {
    for (const id of HEAVY) expect(LETHAL_HEAD[id], id).toBeDefined();
    for (const id of ['pistol', 'smg', 'fists', 'bat', 'knife', 'launcher'] as WeaponId[]) expect(headShotLethal(id, 1)).toBe(false);
    expect(headShotLethal('shotgun', 6)).toBe(true);
    expect(headShotLethal('shotgun', 25)).toBe(false); // a stray pellet at range
    expect(headShotLethal('sniper', 300)).toBe(true);
  });

  for (const id of HEAVY) {
    it(`a ${id} head shot drops a full-health civilian, a gang member and a tough bodyguard type`, () => {
      for (const who of [civ(60), ganger, civ(400)]) {
        const { sim, p } = scene(6, who);
        shoot(sim, p, id);
        expect(p.alive, id).toBe(false);
      }
    });
  }

  it('police keep the plain maths: a tough officer survives a rifle head shot', () => {
    const { sim, p } = scene(6, (s) => {
      const c = s.spawnPed(0, 0, 'cop');
      c.health = 300;
      return c;
    });
    shoot(sim, p, 'rifle');
    expect(p.alive).toBe(true);
    expect(p.health).toBeCloseTo(300 - 27 * 4, 0);
  });

  it('pistol head shots are unchanged (x4): someone very tough survives, with a head wound', () => {
    const { sim, p } = scene(6, civ(200));
    shoot(sim, p, 'pistol');
    expect(p.alive).toBe(true);
    expect(p.health).toBeCloseTo(200 - 34 * 4, 0);
    expect(p.hurtHead).toBe(true);
  });

  it('a shotgun pellet to the head at range is not an instant kill', () => {
    const { sim, p } = scene(24, civ(200));
    shoot(sim, p, 'shotgun');
    expect(p.alive).toBe(true);
  });
});

describe('where people are hurt', () => {
  it('side: their own left / right from where the round passed, else the side facing the shooter', () => {
    // Facing +z (heading 0): their right is -x.
    expect(hitSide(0, 0, 0, -0.3, 0, 0, -10)).toBe(1);
    expect(hitSide(0, 0, 0, 0.3, 0, 0, -10)).toBe(-1);
    // Facing +x (heading pi/2): their right is +z.
    expect(hitSide(0, 0, Math.PI / 2, 0, 0.3, 10, 0)).toBe(1);
    expect(hitSide(0, 0, Math.PI / 2, 0, -0.3, 10, 0)).toBe(-1);
    // Dead centre: the side towards the shooter (standing to their right, at -x).
    expect(hitSide(0, 0, 0, 0, 0, -10, 0)).toBe(1);
    expect(hitSide(0, 0, 0, 0, 0, 10, 0)).toBe(-1);
  });

  it('torso severity adds up and is capped', () => {
    expect(torsoHurt(0, 30, 60)).toBeCloseTo(0.5, 5);
    expect(torsoHurt(0.9, 30, 60)).toBe(1);
    expect(torsoHurt(0, 1, 60)).toBeCloseTo(0.15, 5);
  });

  it('a new person is unhurt (fields declared up front)', () => {
    const sim = new Simulation(21);
    const p = sim.spawnPed(sim.player.x, sim.player.z);
    expect([p.hurtLeg, p.hurtArm, p.hurtTorso, p.hurtHead]).toEqual([0, 0, 0, false]);
  });

  it('in the game: a leg and an arm round on their right side, then the body', () => {
    // They face you (+x) from the west: their right is +z (right(h) = (-cos h, sin h) = (0, 1) at h = pi/2).
    const { sim, p } = scene(6, civ(400));
    shoot(sim, p, 'pistol', 0.5, 0.1);
    expect(p.hurtLeg).toBe(1);
    expect(p.limp).toBeGreaterThan(0);
    p.heading = Math.PI / 2;
    shoot(sim, p, 'pistol', 1.2, -0.33);
    expect(p.hurtArm).toBe(-1);
    p.heading = Math.PI / 2;
    shoot(sim, p, 'pistol', 1.2, 0);
    expect(p.hurtTorso).toBeGreaterThan(0);
  });
});
