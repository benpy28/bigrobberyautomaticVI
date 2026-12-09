import { describe, expect, it } from 'vitest';
import { Simulation, WEAPON_PICKUP_TTL } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { hurtPed } from '../src/ai/peds';
import { WATER_DROP } from '../src/world/city';
import { carriedCount, CARRY_LIMIT, weaponIndex, WEAPONS, owns, carries, giveGun } from '../src/player/player';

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
    // An unarmed bystander (spawnPed arms a few civilians at random: since the army base grew, the Rng
    // stream here hands this one a pistol, which it rightly drops).
    civ.armed = false;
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
    expect(owns(sim.player, rifle)).toBe(false);
    const pk = sim.dropWeapon(sim.player.x - 4, sim.player.z, 'rifle')!;
    run(sim, 2, { moveZ: 1, cameraYaw: -Math.PI / 2 });
    expect(sim.pickups.includes(pk)).toBe(false);
    expect(carries(sim.player, rifle)).toBe(true);
  });

  it('with your hands full the gun stays on the ground', () => {
    const sim = quiet();
    const p = sim.player;
    for (const id of ['smg', 'shotgun', 'revolver', 'bat', 'knife', 'smg', 'shotgun', 'revolver'] as const) giveGun(p, weaponIndex(id));
    expect(carriedCount(p)).toBe(CARRY_LIMIT);
    const pk = sim.dropWeapon(p.x - 1, p.z, 'rifle')!;
    run(sim, 0.5, { moveZ: 1, cameraYaw: -Math.PI / 2 });
    expect(sim.pickups.includes(pk)).toBe(true);
    expect(owns(p, weaponIndex('rifle'))).toBe(false);
  });

  it('dropped guns are gone after ~2 minutes', () => {
    const sim = quiet();
    // (Inland: the player starts by the beach, and +60 m east is the sea, where a gun sinks.)
    const pk = sim.dropWeapon(sim.player.x - 60, sim.player.z + 60, 'pistol')!;
    expect(pk.expires).toBeCloseTo(sim.time + WEAPON_PICKUP_TTL, 5);
    expect(WEAPON_PICKUP_TTL).toBeGreaterThanOrEqual(100);
    expect(WEAPON_PICKUP_TTL).toBeLessThanOrEqual(150);
    run(sim, 0.2);
    expect(sim.pickups.includes(pk)).toBe(true);
    sim.time += WEAPON_PICKUP_TTL;
    run(sim, 0.1);
    expect(sim.pickups.includes(pk)).toBe(false);
  });

  it('a gun dropped into the water sinks: the exact outlines and the curved coast, not the old boxes', () => {
    const sim = quiet();
    const c = sim.city;
    // Out in the bay past the curved shore (Gull Head pushes the coast well past the old straight line).
    expect(sim.dropWeapon(c.coastX(770) + 8, 770, 'pistol')).toBeNull();
    // On the headland's sand, east of the old beach edge: dry ground, the gun stays.
    expect(sim.dropWeapon(c.coastX(770) - 10, 770, 'pistol')).not.toBeNull();
    // A lake's bounding-box corner that is really shore: the gun stays; the open middle: it sinks.
    let corner = 0;
    let open = 0;
    for (const w of c.water.filter((q) => q.kind === 'lake')) {
      const b = w.box;
      const cx = (b.minX + b.maxX) / 2;
      const cz = (b.minZ + b.maxZ) / 2;
      if (c.waterAt(cx, cz) === w && !c.isBridge(cx, cz)) {
        expect(sim.dropWeapon(cx, cz, 'rifle', w.level - 0.5)).toBeNull();
        open++;
      }
      const kx = b.minX + 1.5;
      const kz = b.minZ + 1.5;
      if (!c.waterAt(kx, kz) && c.waterLevelAt(kx, kz) === null) {
        expect(sim.dropWeapon(kx, kz, 'rifle', c.groundHeight(kx, kz))).not.toBeNull();
        corner++;
      }
    }
    expect(open).toBeGreaterThan(0);
    expect(corner).toBeGreaterThan(0);
    // Dropped on a bridge deck (up above the water): it lies on the deck.
    const canal = c.water.find((w) => w.kind === 'canal' && w.channel)!;
    let bridge: { x: number; z: number } | null = null;
    for (let x = canal.box.minX; x < canal.box.maxX && !bridge; x += 1) {
      for (let z = canal.box.minZ; z < canal.box.maxZ && !bridge; z += 1) if (c.isBridge(x, z)) bridge = { x, z };
    }
    expect(bridge).not.toBeNull();
    expect(sim.dropWeapon(bridge!.x, bridge!.z, 'pistol', canal.level + WATER_DROP)).not.toBeNull();
    expect(sim.dropWeapon(bridge!.x, bridge!.z, 'pistol', canal.level - 0.5)).toBeNull();
  });
});
