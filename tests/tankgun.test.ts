/**
 * The tank gun's aim point (src/vehicle/tankGun.ts, sim.tankAim): the HUD's reticle is drawn where
 * the sim says the shell will go off, so it has to be exactly where it does.
 */
import { describe, expect, it } from 'vitest';
import { reloadFraction, shellImpact, tankMuzzle, TANK_MUZZLE_AHEAD, TANK_MUZZLE_UP, TANK_RELOAD, TANK_SHELL_RANGE } from '../src/vehicle/tankGun';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';

const DT = 1 / 60;

describe('tank gun geometry (pure)', () => {
  it('the muzzle sits out along the aim and up; the ray is a unit vector along yaw / pitch', () => {
    const r = tankMuzzle(10, 1, 20, 0, 0);
    expect(r.ox).toBeCloseTo(10);
    expect(r.oy).toBeCloseTo(1 + TANK_MUZZLE_UP);
    expect(r.oz).toBeCloseTo(20 + TANK_MUZZLE_AHEAD);
    expect([r.dx, r.dy, r.dz]).toEqual([0, 0, 1]);
    const q = tankMuzzle(0, 0, 0, Math.PI / 2, -0.3);
    expect(q.ox).toBeCloseTo(TANK_MUZZLE_AHEAD);
    expect(q.dx).toBeCloseTo(Math.cos(-0.3));
    expect(q.dy).toBeCloseTo(Math.sin(-0.3));
    expect(Math.hypot(q.dx, q.dy, q.dz)).toBeCloseTo(1);
  });

  it('the impact is where the ray meets something; nothing within range: it flies on (no blast)', () => {
    const r = tankMuzzle(0, 0, 0, 0, 0);
    const a = shellImpact(r, 40);
    expect(a.hits).toBe(true);
    expect(a.z).toBeCloseTo(TANK_MUZZLE_AHEAD + 40);
    const b = shellImpact(r, Infinity);
    expect(b.hits).toBe(false);
    expect(b.t).toBe(TANK_SHELL_RANGE);
  });

  it('reload runs 0 -> 1 over the reload time', () => {
    expect(reloadFraction(TANK_RELOAD)).toBe(0);
    expect(reloadFraction(TANK_RELOAD / 2)).toBeCloseTo(0.5);
    expect(reloadFraction(0)).toBe(1);
  });
});

describe('the reticle in the game', () => {
  function inTank() {
    const sim = new Simulation(41);
    const tank = sim.vehicles.find((v) => v.spec.kind === 'tank')!;
    tank.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: tank.id, timer: 0, jacking: false };
    sim.player.x = tank.x;
    sim.player.z = tank.z;
    return { sim, tank };
  }
  const aim = (yaw: number, pitch: number, f: Partial<InputFrame> = {}): InputFrame => ({ ...emptyInput(), cameraYaw: yaw, aimYaw: yaw, aimPitch: pitch, ...f });

  it('aimed down at the yard: the point is on the ground where the line meets it, and the shell goes off there', () => {
    const { sim, tank } = inTank();
    const pitch = -0.2;
    sim.step(aim(tank.heading, pitch), DT);
    const a = sim.tankAim!;
    expect(a).not.toBeNull();
    expect(a.hits).toBe(true);
    expect(a.reload).toBe(1);
    expect(Math.abs(a.y - sim.city.groundHeight(a.x, a.z))).toBeLessThan(0.6);
    // Out along the aim, ~2.1 / tan(0.2) = 10 m past the muzzle on flat ground.
    const along = Math.hypot(a.x - tank.x, a.z - tank.z) - TANK_MUZZLE_AHEAD;
    expect(along).toBeGreaterThan(7);
    expect(along).toBeLessThan(14);
    const n = sim.explosions.length;
    const ax = a.x;
    const az = a.z;
    sim.step(aim(tank.heading, pitch, { fire: true, firePressed: true }), DT);
    expect(sim.explosions.length).toBeGreaterThan(n);
    const e = sim.explosions[n];
    expect(Math.hypot(e.x - ax, e.z - az)).toBeLessThan(1.5);
    // Reloading: the ring starts over and is full again after TANK_RELOAD.
    expect(sim.tankAim!.reload).toBeLessThan(0.05);
    for (let i = 0; i < Math.ceil(TANK_RELOAD / DT); i++) sim.step(aim(tank.heading, pitch), DT);
    expect(sim.tankAim!.reload).toBeCloseTo(1, 6);
  });

  it('aimed at a wall: the point is on the wall (the shell stops there), not beyond it', () => {
    // Out in the city (the start street): the tanks' motor pool is in the middle of the army base's
    // yard, ~120 m and more from the nearest tall wall since the base grew to four by two blocks.
    const sim0 = new Simulation(41);
    const sx = sim0.player.x;
    const sz = sim0.player.z;
    const { sim, tank } = inTank();
    tank.x = sx;
    tank.z = sz;
    tank.y = sim.city.groundHeight(sx, sz);
    tank.vx = 0;
    tank.vz = 0;
    sim.player.x = sx;
    sim.player.z = sz;
    // The nearest tall building wall straight along some heading: march rays round the tank.
    let best: { yaw: number; t: number } | null = null;
    for (let k = 0; k < 72; k++) {
      const yaw = (k / 72) * Math.PI * 2;
      for (let t = 8; t < 150; t += 1) {
        const x = tank.x + Math.sin(yaw) * (TANK_MUZZLE_AHEAD + t);
        const z = tank.z + Math.cos(yaw) * (TANK_MUZZLE_AHEAD + t);
        const b = sim.city.buildingAt(x, z);
        if (b >= 0 && sim.city.buildings[b].height > 6) {
          if (!best || t < best.t) best = { yaw, t };
          break;
        }
      }
    }
    expect(best).not.toBeNull();
    sim.step(aim(best!.yaw, 0.02), DT);
    const a = sim.tankAim!;
    expect(a.hits).toBe(true);
    const along = Math.hypot(a.x - tank.x, a.z - tank.z) - TANK_MUZZLE_AHEAD;
    // On the wall: no further than where the building starts along that line (and not short of it by much
    // unless something's in front of it: a fence, a pole, a parked car).
    expect(along).toBeLessThanOrEqual(best!.t + 0.5);
  });

  it("only at a tank's wheel", () => {
    const { sim } = inTank();
    sim.mode = { mode: 'onFoot', vehicleId: null, timer: 0, jacking: false };
    sim.step(emptyInput(), DT);
    expect(sim.tankAim).toBeNull();
  });
});
