import { describe, expect, it } from 'vitest';
import { createHelicopter, HELI_HEALTH, heliRayHit } from '../src/ai/heli';
import { emptyInput } from '../src/core/input';
import { Simulation } from '../src/game/simulation';
import { AIM_PITCH_LIMIT, createPlayer, updateWeapon, weaponIndex, WEAPONS } from '../src/player/player';
import { insideBase } from '../src/world/military';

const DT = 1 / 60;

describe('aiming at any angle', () => {
  it('rounds go near straight up and near straight down', () => {
    for (const pitch of [1.4, -1.4, 0.8, -0.8]) {
      const p = createPlayer(0, 0);
      const gun = weaponIndex('revolver');
      p.owned[gun] = true;
      p.carried[gun] = true;
      p.weapon = gun;
      const shots = updateWeapon(p, { ...emptyInput(), fire: true, firePressed: true, aim: true, aimYaw: 0, aimPitch: pitch }, () => 0.5);
      expect(shots.length).toBe(1);
      expect(shots[0].dy).toBeCloseTo(Math.sin(pitch), 2);
    }
    expect(AIM_PITCH_LIMIT).toBeGreaterThanOrEqual(1.4);
  });
});

/** A sim with the police helicopter hovering 30 m up, 12 m in front of you. */
function heliScene() {
  const sim = new Simulation(7);
  sim.wanted.setMinimum(3);
  const h = createHelicopter(sim.player.x, sim.player.z + 12, sim.player.y + 30);
  h.heading = Math.PI / 2;
  sim.heli = h;
  const crimes: string[] = [];
  sim.bus.on('crime', (e) => crimes.push(e.crime));
  const shoot = (id: string, aimDy = 0) => {
    const w = WEAPONS[weaponIndex(id as never)];
    const ox = sim.player.x;
    const oy = sim.player.y + 1.45;
    const oz = sim.player.z;
    const dx = h.x - ox;
    const dy = h.y + aimDy - oy;
    const dz = h.z - oz;
    const l = Math.hypot(dx, dy, dz);
    (sim as unknown as { hitscan(s: object): void }).hitscan({ weapon: w, ox, oy, oz, dx: dx / l, dy: dy / l, dz: dz / l });
  };
  return { sim, h, crimes, shoot };
}

describe('shooting at helicopters', () => {
  it('the airframe is a real 3D target: body and tail hit, a round past the nose or over the rotor misses', () => {
    const h = createHelicopter(0, 0, 50);
    h.heading = 0;
    expect(heliRayHit(h, 0, 0, 0, 0, 1, 0, 100)).toBeCloseTo(48.6, 1); // from straight below: the belly
    expect(heliRayHit(h, 0, 50.5, -30, 0, 0, 1, 100)).toBeGreaterThan(20); // the tail boom end on
    expect(heliRayHit(h, 4, 0, 0, 0, 1, 0, 100)).toBe(-1); // beside it
    expect(heliRayHit(h, 0, 0, 4, 0, 1, 0, 100)).toBe(-1); // past the nose
    h.heading = Math.PI / 2; // turned: now it's long along x
    expect(heliRayHit(h, 2.2, 0, 0, 0, 1, 0, 100)).toBeGreaterThan(0);
    expect(heliRayHit(h, 0, 0, 2.2, 0, 1, 0, 100)).toBe(-1);
  });

  it('a round hits it, does next to nothing, and counts as assaulting police', () => {
    const { h, crimes, shoot } = heliScene();
    shoot('rifle');
    expect(h.health).toBeLessThan(HELI_HEALTH);
    expect(HELI_HEALTH - h.health).toBeLessThan(2);
    expect(crimes).toContain('assaultPolice');
  });

  it('it takes thousands of pistol rounds or a few hundred rifle rounds to bring down', () => {
    const a = heliScene();
    for (let i = 0; i < 2900; i++) a.shoot('pistol');
    expect(a.h.alive).toBe(true);
    for (let i = 0; i < 200; i++) a.shoot('pistol');
    expect(a.h.alive).toBe(false);
    const b = heliScene();
    for (let i = 0; i < 280; i++) b.shoot('rifle');
    expect(b.h.alive).toBe(true);
    for (let i = 0; i < 40; i++) b.shoot('rifle');
    expect(b.h.alive).toBe(false);
    // Once it's down it falls and crashes (stepHeliFall) and the crew of two die.
    let killed = 0;
    b.sim.bus.on('crime', (e) => {
      if (e.crime === 'policeKilled') killed++;
    });
    for (let i = 0; i < 60 * 6 && !b.h.wreckDone; i++) b.sim.step(emptyInput(), DT);
    expect(b.h.crashed).toBe(true);
    expect(killed).toBe(2);
  });

  it('explosives still bring it down quickly', () => {
    const { h, shoot } = heliScene();
    for (let i = 0; i < 4 && h.alive; i++) shoot('launcher');
    expect(h.alive).toBe(false);
  });
});

describe('army helicopters', () => {
  it('two sit on the Fort Bayview helipad; one scrambles at 5 stars, both at 6', () => {
    const sim = new Simulation(7);
    expect(sim.milHelis.length).toBe(2);
    for (const h of sim.milHelis) {
      expect(h.parked).toBe(true);
      expect(insideBase(sim.city.base, h.x, h.z)).toBe(true);
    }
    for (let i = 0; i < 30; i++) sim.step(emptyInput(), DT);
    expect(sim.milHelis.every((h) => h.parked)).toBe(true);
    sim.wanted.setMinimum(5);
    for (let i = 0; i < 60; i++) sim.step(emptyInput(), DT);
    expect(sim.milHelis.filter((h) => !h.parked).length).toBe(1);
    const flying = sim.milHelis.find((h) => !h.parked)!;
    const y0 = flying.y;
    for (let i = 0; i < 60 * 5; i++) sim.step(emptyInput(), DT);
    expect(flying.y).toBeGreaterThan(y0 + 10); // up and away
    sim.wanted.setMinimum(6);
    for (let i = 0; i < 60; i++) sim.step(emptyInput(), DT);
    expect(sim.milHelis.filter((h) => !h.parked).length).toBe(2);
  });

  it('its gunner only hits you with a clear line of sight: indoors you are safe', () => {
    const sim = new Simulation(7);
    sim.wanted.setMinimum(6);
    // A building interior: no helicopter can see in.
    const bi = sim.city.buildings.findIndex((b) => b.frame.depth > 12 && b.frame.width > 10 && b.height > 8);
    const f = sim.city.buildings[bi].frame;
    const x = f.ox + f.ix * f.depth * 0.6;
    const z = f.oz + f.iz * f.depth * 0.6;
    let hurt = 0;
    sim.bus.on('playerHurt', (e) => {
      if (e.cause === 'shot') hurt += e.amount;
    });
    for (let i = 0; i < 60 * 3; i++) sim.step(emptyInput(), DT);
    for (const h of sim.milHelis) {
      h.x = x + 30;
      h.z = z;
      h.y = 80;
      h.track = 'track';
    }
    sim.heli = null;
    for (let i = 0; i < 60 * 6; i++) {
      sim.player.x = x;
      sim.player.z = z;
      sim.player.health = 100;
      for (const p of sim.peds) if (p.role === 'cop') p.alive = false;
      sim.step(emptyInput(), DT);
      sim.heli = null;
    }
    expect(sim.milHelis.some((h) => h.seesPlayer)).toBe(false);
    expect(hurt).toBe(0);
  });
});
