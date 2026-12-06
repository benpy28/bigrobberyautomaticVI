import { describe, expect, it } from 'vitest';
import { Simulation, WEAPON_PICKUP_TTL } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { hurtPed } from '../src/ai/peds';
import { carriedCount, CARRY_LIMIT, weaponIndex, WEAPONS } from '../src/player/player';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function quiet() {
  const sim = new Simulation(41);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  sim.vehicles = sim.vehicles.filter((v) => Math.hypot(v.x - sim.player.x, v.z - sim.player.z) > 40);
  return sim;
}

const guns = (sim: Simulation) => sim.pickups.filter((p) => p.kind === 'weapon');

describe('dropped weapons', () => {
  it('a dead officer drops a pistol, SWAT a rifle, an armed crew member their gun; a bystander nothing', () => {
    const sim = quiet();
    const x = sim.player.x - 10;
    const z = sim.player.z + 10;
    const cop = sim.spawnPed(x, z, 'cop');
    const swat = sim.spawnPed(x + 3, z, 'cop');
    swat.gun = 'rifle';
    const crew = sim.spawnPed(x + 6, z);
    crew.armed = true;
    crew.gang = 0;
    const civ = sim.spawnPed(x + 9, z);
    for (const p of [cop, swat, crew, civ]) hurtPed(p, 999);
    run(sim, 0.1);
    const g = guns(sim);
    expect(g.length).toBe(3);
    const near = (px: number) => g.find((pk) => Math.abs(pk.x - px) < 1.2)!;
    expect(WEAPONS[near(cop.x).weapon!].id).toBe('pistol');
    expect(WEAPONS[near(swat.x).weapon!].id).toBe('rifle');
    expect(WEAPONS[near(crew.x).weapon!].id).toBe('pistol');
    expect(g.every((pk) => Math.abs(pk.x - civ.x) > 1.2)).toBe(true);
    // Only once.
    run(sim, 0.5);
    expect(guns(sim).length).toBe(3);
  });

  it('walk over a gun to pick it up (carried if there is room)', () => {
    const sim = quiet();
    const rifle = weaponIndex('rifle');
    expect(sim.player.owned[rifle]).toBe(false);
    const pk = sim.dropWeapon(sim.player.x - 4, sim.player.z, 'rifle');
    run(sim, 2, { moveZ: 1, cameraYaw: -Math.PI / 2 });
    expect(sim.pickups.includes(pk)).toBe(false);
    expect(sim.player.owned[rifle]).toBe(true);
    expect(sim.player.carried[rifle]).toBe(true);
  });

  it('with your hands full the gun stays on the ground', () => {
    const sim = quiet();
    const p = sim.player;
    for (const id of ['smg', 'shotgun', 'revolver'] as const) {
      p.owned[weaponIndex(id)] = true;
      p.carried[weaponIndex(id)] = true;
    }
    expect(carriedCount(p)).toBe(CARRY_LIMIT);
    const pk = sim.dropWeapon(p.x - 1, p.z, 'rifle');
    run(sim, 0.5, { moveZ: 1, cameraYaw: -Math.PI / 2 });
    expect(sim.pickups.includes(pk)).toBe(true);
    expect(p.carried[weaponIndex('rifle')]).toBe(false);
    expect(p.owned[weaponIndex('rifle')]).toBe(false);
  });

  it('dropped guns are gone after ~2 minutes', () => {
    const sim = quiet();
    const pk = sim.dropWeapon(sim.player.x + 60, sim.player.z + 60, 'pistol');
    expect(pk.expires).toBeCloseTo(sim.time + WEAPON_PICKUP_TTL, 5);
    expect(WEAPON_PICKUP_TTL).toBeGreaterThanOrEqual(100);
    expect(WEAPON_PICKUP_TTL).toBeLessThanOrEqual(150);
    run(sim, 0.2);
    expect(sim.pickups.includes(pk)).toBe(true);
    sim.time += WEAPON_PICKUP_TTL;
    run(sim, 0.1);
    expect(sim.pickups.includes(pk)).toBe(false);
  });
});
