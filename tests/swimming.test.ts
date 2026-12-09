import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { inlandWaterAt, SWIM_DEPTH, SWIM_SPEED, SWIM_SPRINT_SPEED, swimSurfaceAt } from '../src/player/swim';
import { createPlayer, stepPlayerOnFoot, updateWeapon, weaponIndex, WEAPONS, slotOf } from '../src/player/player';
import { City } from '../src/world/city';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

/** A quiet sim with the player on the quay of a canal, facing the water (+Z). */
function onTheQuay() {
  const sim = new Simulation(41);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  const canal = sim.city.water.find((w) => w.kind === 'canal' && sim.city.buildingAt((w.box.minX + w.box.maxX) / 2, w.box.minZ - 1) < 0)!;
  const x = (canal.box.minX + canal.box.maxX) / 2;
  // Keep the boats out of the way.
  sim.vehicles = sim.vehicles.filter((v) => Math.hypot(v.x - x, v.z - canal.box.minZ) > 25);
  sim.player.x = x;
  sim.player.z = canal.box.minZ - 1;
  sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
  run(sim, 0.1);
  return { sim, canal, x };
}

describe('swimming', () => {
  it('the fast water lookup agrees with the city everywhere', () => {
    const city = new City(41);
    let wet = 0;
    for (let x = city.bounds.minX - 10; x < city.beach.maxX + 30; x += 3.7) {
      for (let z = city.bounds.minZ - 10; z < city.bounds.maxZ + 10; z += 4.3) {
        expect(inlandWaterAt(city, x, z)).toBe(city.waterAt(x, z));
        const s = swimSurfaceAt(city, x, z, -99);
        if (s !== null) {
          wet++;
          expect(s).toBe(city.waterLevelAt(x, z));
        }
      }
    }
    expect(wet).toBeGreaterThan(100);
  });

  it('the quay wall stops you walking in', () => {
    const { sim, canal } = onTheQuay();
    run(sim, 2, { moveZ: 1 });
    expect(sim.player.swimming).toBe(false);
    expect(sim.player.z).toBeLessThan(canal.box.minZ);
  });

  it('jump off a quay and you end up in the water swimming, not walking on air', () => {
    const { sim, canal } = onTheQuay();
    const street = sim.player.y;
    sim.step({ ...emptyInput(), moveZ: 1, jump: true }, DT);
    run(sim, 1.5, { moveZ: 1 });
    expect(sim.player.swimming).toBe(true);
    expect(sim.player.z).toBeGreaterThan(canal.box.minZ);
    // Head at the surface, well below the street.
    expect(sim.player.y).toBeCloseTo(canal.level - SWIM_DEPTH, 1);
    expect(sim.player.y).toBeLessThan(street - 2);
    expect(sim.player.health).toBe(100); // no fall damage into water
  });

  it('swims slowly; a crawl is faster and drains energy', () => {
    const { sim, canal } = onTheQuay();
    sim.step({ ...emptyInput(), moveZ: 1, jump: true }, DT);
    run(sim, 1.5, { moveZ: 1 });
    expect(sim.player.swimming).toBe(true);
    // Swim along the canal (+X: camera yaw pi/2 faces +X).
    run(sim, 2, { moveZ: 1, cameraYaw: Math.PI / 2 });
    let x0 = sim.player.x;
    run(sim, 2, { moveZ: 1, cameraYaw: Math.PI / 2 });
    const v = (sim.player.x - x0) / 2;
    expect(v).toBeGreaterThan(SWIM_SPEED * 0.85);
    expect(v).toBeLessThan(SWIM_SPEED * 1.1);
    const e0 = sim.player.energy;
    run(sim, 1, { moveZ: 1, sprint: true, cameraYaw: Math.PI / 2 });
    x0 = sim.player.x;
    run(sim, 2, { moveZ: 1, sprint: true, cameraYaw: Math.PI / 2 });
    const vs = (sim.player.x - x0) / 2;
    expect(vs).toBeGreaterThan(SWIM_SPEED * 1.2);
    expect(vs).toBeLessThan(SWIM_SPRINT_SPEED * 1.1);
    expect(sim.player.energy).toBeLessThan(e0 - 1);
    expect(sim.player.swimming).toBe(true);
    expect(sim.player.z).toBeGreaterThan(canal.box.minZ);
    expect(sim.player.z).toBeLessThan(canal.box.maxZ);
  });

  it("can't fire or draw a gun while swimming", () => {
    const { sim } = onTheQuay();
    sim.step({ ...emptyInput(), moveZ: 1, jump: true }, DT);
    run(sim, 1.5, { moveZ: 1 });
    expect(sim.player.swimming).toBe(true);
    const pistol = weaponIndex('pistol');
    sim.step({ ...emptyInput(), digit: slotOf(sim.player, pistol) }, DT);
    expect(WEAPONS[sim.player.weapon].id).toBe('fists');
    const shots = sim.counters.shots;
    run(sim, 0.5, { fire: true, firePressed: true });
    expect(sim.counters.shots).toBe(shots);
    // Even forced into a gun, the trigger does nothing.
    sim.player.weapon = pistol;
    expect(updateWeapon(sim.player, { ...emptyInput(), firePressed: true }, () => 0.5)).toEqual([]);
  });

  it('climb out at the quay with E (and not from the middle of the water)', () => {
    const { sim, canal } = onTheQuay();
    sim.step({ ...emptyInput(), moveZ: 1, jump: true }, DT);
    run(sim, 1.5, { moveZ: 1 });
    // Swim to the middle of the canal: E does nothing there (if it's wide enough to be out of reach).
    run(sim, 2.5, { moveZ: 1 });
    const mid = Math.min(sim.player.z - canal.box.minZ, canal.box.maxZ - sim.player.z);
    if (mid > 1.6) {
      run(sim, 0.2, { rob: true });
      expect(sim.player.swimming).toBe(true);
    }
    // Back to the quay, then climb out.
    run(sim, 8, { moveZ: -1 });
    expect(sim.player.z - canal.box.minZ).toBeLessThan(0.6); // up against the quay wall
    run(sim, 0.2, { rob: true });
    expect(sim.player.swimming).toBe(false);
    expect(sim.player.z).toBeLessThan(canal.box.minZ);
    expect(sim.player.y).toBeCloseTo(sim.city.groundHeight(sim.player.x, sim.player.z), 3);
    // On foot again: walking (along the quay) works as normal.
    const x0 = sim.player.x;
    run(sim, 1, { moveZ: 1, cameraYaw: Math.PI / 2 });
    expect(sim.player.x - x0).toBeGreaterThan(2);
    expect(sim.player.swimming).toBe(false);
  });

  it('out in the bay: swim back to the beach and walk out', () => {
    const city = new City(41);
    const p = createPlayer(city.beach.maxX + 6, (city.beach.minZ + city.beach.maxZ) / 2 + 40);
    p.swimming = true;
    p.y = (swimSurfaceAt(city, p.x, p.z, -99) ?? 0) - SWIM_DEPTH;
    // Not clamped back onto the beach.
    stepPlayerOnFoot(p, { ...emptyInput(), cameraYaw: -Math.PI / 2 }, DT, city);
    expect(p.x).toBeGreaterThan(city.beach.maxX + 5);
    for (let i = 0; i < 60 * 12 && p.swimming; i++) stepPlayerOnFoot(p, { ...emptyInput(), moveZ: 1, cameraYaw: -Math.PI / 2 }, DT, city);
    expect(p.swimming).toBe(false);
    expect(p.x).toBeLessThan(city.beach.maxX);
    expect(p.y).toBeGreaterThan(-0.5);
  });

  it('officers on foot wait on the quay and never arrest a swimmer', () => {
    const { sim } = onTheQuay();
    sim.step({ ...emptyInput(), moveZ: 1, jump: true }, DT);
    run(sim, 1.5, { moveZ: 1 });
    expect(sim.player.swimming).toBe(true);
    sim.wanted.setMinimum(1);
    sim.liveFix = true;
    const cop = sim.spawnPed(sim.player.x + 3, sim.player.z - 3);
    cop.role = 'cop';
    cop.mode = 'cop';
    run(sim, 6);
    expect(cop.swimming ?? false).toBe(false);
    expect(sim.player.swimming).toBe(true);
    expect(sim.death).toBeNull();
  });

  it('a person knocked into the water swims to the bank and climbs out', () => {
    const { sim, canal, x } = onTheQuay();
    const p = sim.spawnPed(x + 2, (canal.box.minZ + canal.box.maxZ) / 2);
    run(sim, DT);
    expect(p.swimming).toBe(true);
    expect(p.y).toBeLessThan(canal.level);
    run(sim, 20);
    expect(p.swimming).toBe(false);
    expect(sim.city.waterAt(p.x, p.z)).toBeNull();
  });

  it('a boat lost far from the shore leaves you swimming where it was (no teleport to the beach)', () => {
    const sim = new Simulation(41);
    sim.peds = [];
    for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.police.clear();
    const boat = sim.vehicles.find((v) => v.spec.kind === 'speedboat')!;
    sim.player.x = sim.city.beach.maxX - 0.5;
    sim.player.z = boat.z;
    sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
    run(sim, 0.1);
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 1.5);
    expect(sim.playerVehicle).toBe(boat);
    run(sim, 6, { moveZ: 1 });
    expect(boat.x).toBeGreaterThan(sim.city.beach.maxX + 40);
    boat.health = 0;
    boat.alive = false;
    const bx = boat.x;
    run(sim, 0.2);
    expect(sim.mode.mode).toBe('onFoot');
    expect(sim.player.swimming).toBe(true);
    expect(Math.abs(sim.player.x - bx)).toBeLessThan(5);
    expect(sim.player.y).toBeLessThan(-1);
  });
});
