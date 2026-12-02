import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { createPoliceUnit } from '../src/ai/police';
import { forward } from '../src/core/math';
import { weaponIndex } from '../src/player/player';
import { MUG_TIME } from '../src/game/simulation';

const DT = 1 / 60;

function run(sim: Simulation, seconds: number, input: Partial<InputFrame> = {}) {
  for (let i = 0; i < Math.round(seconds / DT); i++) sim.step({ ...emptyInput(), ...input }, DT);
}

/** Remove everyone who could witness anything. */
function isolate(sim: Simulation) {
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
}

describe('Simulation', () => {
  it('runs and is deterministic for a seed', () => {
    const a = new Simulation(7);
    const b = new Simulation(7);
    const input = { moveZ: 1, sprint: true, cameraYaw: 0.4 };
    run(a, 8, input);
    run(b, 8, input);
    expect(a.player.x).toBe(b.player.x);
    expect(a.player.z).toBe(b.player.z);
    expect(a.vehicles.map((v) => [v.x, v.z])).toEqual(b.vehicles.map((v) => [v.x, v.z]));
    expect(a.peds.length).toBeGreaterThan(10);
    expect(a.vehicles.length).toBeGreaterThan(10);
  });

  it('an unwitnessed murder never brings the police', () => {
    const sim = new Simulation(3);
    isolate(sim);
    sim.peds = [];
    // Shoot into the air: nobody around to hear or see it.
    const ped = sim.spawnPed(sim.player.x + 2, sim.player.z);
    ped.heading = Math.atan2(sim.player.x - ped.x, sim.player.z - ped.z) + Math.PI; // facing away
    ped.health = 1;
    sim.crime('pedKilled', ped.x, ped.z); // the only witness...
    ped.alive = false; // ...is the victim
    run(sim, 0.1);
    isolate(sim);
    run(sim, 15);
    expect(sim.wanted.stars).toBe(0);
  });

  it('a crime in front of a cop is reported instantly with a live fix', () => {
    const sim = new Simulation(3);
    isolate(sim);
    const h = Math.PI; // car faces -Z
    const v = sim.spawnVehicle('cruiser', sim.player.x, sim.player.z + 12, h);
    v.driver = 'police';
    sim.police.set(v.id, createPoliceUnit(v.id, 'patrol', 0, 1, 1));
    // Make sure the car can see the player (clear the spot if a wall is in the way).
    expect(sim.clearShot(v.x, 1.4, v.z, sim.player.x, 1.2, sim.player.z)).toBe(true);
    sim.crime('assault');
    expect(sim.wanted.stars).toBeGreaterThanOrEqual(1);
    expect(sim.liveFix).toBe(true);
  });

  it('a witness report gives stars but only a search area, not a live fix', () => {
    const sim = new Simulation(5);
    isolate(sim);
    const ped = sim.spawnPed(sim.player.x + 4, sim.player.z);
    ped.heading = Math.atan2(sim.player.x - ped.x, sim.player.z - ped.z);
    expect(sim.clearShot(ped.x, 1.6, ped.z, sim.player.x, 1.2, sim.player.z)).toBe(true);
    sim.crime('carjack');
    expect(sim.detection.witnesses.size).toBe(1);
    expect(sim.wanted.stars).toBe(0);
    for (let i = 0; i < 60 * 10 && sim.wanted.stars === 0; i++) {
      sim.step(emptyInput(), DT);
      // keep cops off the board so the report is the only source
      for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
      sim.police.clear();
    }
    expect(sim.wanted.stars).toBe(1);
    expect(sim.liveFix).toBe(false);
  });

  it('carjacking: F next to an occupied car ejects the driver and puts you behind the wheel', () => {
    const sim = new Simulation(11);
    const npc = [...sim.traffic.keys()].map((id) => sim.vehicleById(id)!).find(Boolean)!;
    npc.vx = 0;
    npc.vz = 0;
    sim.player.x = npc.x + 2;
    sim.player.z = npc.z;
    sim.step({ ...emptyInput(), interact: true }, DT);
    expect(sim.mode.mode).toBe('entering');
    expect(sim.mode.jacking).toBe(true);
    expect(npc.driver).toBe('none');
    expect(sim.peds.some((p) => p.alive && Math.hypot(p.x - npc.x, p.z - npc.z) < 4)).toBe(true);
    expect(sim.stats.carsJacked).toBe(1);
    run(sim, 1.2);
    expect(sim.mode.mode).toBe('driving');
    expect(npc.driver).toBe('player');
    // Drive forward.
    run(sim, 2, { moveZ: 1 });
    expect(Math.hypot(npc.vx, npc.vz)).toBeGreaterThan(5);
    // Exit.
    run(sim, 3, { moveZ: -1 });
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 1);
    expect(sim.mode.mode).toBe('onFoot');
  });

  it('buying a protein bar costs cash and makes you faster', () => {
    const sim = new Simulation(2);
    const store = sim.locations.find((l) => l.kind === 'store')!;
    sim.player.x = store.x;
    sim.player.z = store.z;
    sim.cash = 1000;
    sim.step(emptyInput(), DT);
    expect(sim.nearLocation).toBe(store);
    const idx = sim.shopPageEntries().entries.findIndex((e) => e.id === 'item:protein');
    sim.step({ ...emptyInput(), digit: idx }, DT);
    expect(sim.cash).toBe(960);
    expect(sim.player.buffs.speed).toBeGreaterThan(80);
  });

  it('robbing a store at gunpoint pays out', () => {
    const sim = new Simulation(2);
    const store = sim.locations.find((l) => l.kind === 'store')!;
    sim.player.x = store.x;
    sim.player.z = store.z;
    sim.player.weapon = weaponIndex('pistol');
    const before = sim.cash;
    run(sim, 4, { rob: true });
    expect(sim.cash).toBeGreaterThan(before + 300);
    expect(sim.stats.robberies).toBe(1);
    expect(store.cooldown).toBeGreaterThan(0);
  });

  it('walking into a building through its door works', () => {
    const sim = new Simulation(2);
    isolate(sim);
    const b = sim.city.buildings.find((q) => q.interior === 'office' || q.interior === 'apartment')!;
    const f = forward(b.door.facing);
    sim.player.x = b.door.x + f.x * 3;
    sim.player.z = b.door.z + f.z * 3;
    const yaw = b.door.facing + Math.PI; // walk inward
    run(sim, 2.5, { moveZ: 1, cameraYaw: yaw });
    expect(sim.city.buildingAt(sim.player.x, sim.player.z)).toBe(sim.city.buildings.indexOf(b));
  });

  it('simulates a busy minute quickly', () => {
    const sim = new Simulation(9);
    const t0 = performance.now();
    run(sim, 60, { moveZ: 1, moveX: 0.3, sprint: true });
    const ms = performance.now() - t0;
    // 3600 steps; must be well under real time.
    expect(ms).toBeLessThan(30000);
  });
});

describe('Simulation economy', () => {
  it('mugging: pointing a gun at someone up close makes them hand over their wallet (no button)', () => {
    const sim = new Simulation(4);
    isolate(sim);
    sim.player.weapon = weaponIndex('pistol');
    const victim = sim.spawnPed(sim.player.x, sim.player.z + 3);
    victim.wallet = 120;
    const before = sim.cash;
    run(sim, MUG_TIME + 0.5, { cameraYaw: 0, aimYaw: 0 });
    expect(sim.cash).toBe(before + 120);
    expect(victim.wallet).toBe(0);
    expect(sim.stats.mugged).toBe(1);
    // They run off, and since they saw your face, they'll probably phone the police.
    expect(['flee', 'call', 'watch', 'cower']).toContain(victim.mode);
  });

  it('no mugging with the gun holstered or pointed away', () => {
    const sim = new Simulation(4);
    isolate(sim);
    const victim = sim.spawnPed(sim.player.x, sim.player.z + 3);
    victim.wallet = 120;
    const before = sim.cash;
    run(sim, 3, { cameraYaw: 0, aimYaw: 0 }); // unarmed
    sim.player.weapon = weaponIndex('pistol');
    run(sim, 3, { cameraYaw: Math.PI, aimYaw: Math.PI }); // pointing the other way
    expect(sim.cash).toBe(before);
    expect(victim.wallet).toBe(120);
  });

  it('walking over a body loots the wallet', () => {
    const sim = new Simulation(4);
    isolate(sim);
    const body = sim.spawnPed(sim.player.x + 0.5, sim.player.z);
    body.wallet = 77;
    body.alive = false;
    body.mode = 'dead';
    const before = sim.cash;
    run(sim, 0.1);
    expect(sim.cash).toBe(before + 77);
  });

  it('registers and safes pay out and then go on cooldown', () => {
    const sim = new Simulation(4);
    const spot = sim.city.loot.find((l) => l.kind === 'safe')!;
    sim.player.x = spot.x;
    sim.player.z = spot.z;
    const before = sim.cash;
    run(sim, spot.time + 0.3, { rob: true });
    expect(sim.cash).toBeGreaterThanOrEqual(before + spot.min);
    expect(spot.cooldown).toBeGreaterThan(0);
    const after = sim.cash;
    run(sim, spot.time + 0.3, { rob: true });
    expect(sim.cash).toBe(after);
  });

  it('the dealership sells a car and parks it outside', () => {
    const sim = new Simulation(4);
    const lot = sim.locations.find((l) => l.kind === 'dealership')!;
    sim.player.x = lot.x;
    sim.player.z = lot.z;
    sim.cash = 100000;
    sim.step(emptyInput(), DT);
    const { entries } = sim.shopPageEntries();
    expect(entries.length).toBeGreaterThan(3);
    const count = sim.vehicles.length;
    sim.step({ ...emptyInput(), digit: 0 }, DT);
    expect(sim.cash).toBe(100000 - entries[0].price);
    expect(sim.vehicles.length).toBe(count + 1);
    expect(sim.lastVehicleId).toBe(sim.vehicles[sim.vehicles.length - 1].id);
  });

  it('shops refuse service while wanted', () => {
    const sim = new Simulation(4);
    const gun = sim.locations.find((l) => l.kind === 'gunstore')!;
    sim.player.x = gun.x;
    sim.player.z = gun.z;
    sim.cash = 100000;
    sim.wanted.commit('carjack');
    sim.step(emptyInput(), DT);
    sim.step({ ...emptyInput(), digit: 0 }, DT);
    expect(sim.cash).toBe(100000);
  });
});

describe('Simulation realism', () => {
  it('you start with your gun holstered', () => {
    const sim = new Simulation(4);
    expect(sim.gunDrawn()).toBe(false);
  });

  it('drawing a gun in front of people gets you reported; holstered you are just a person', () => {
    const calm = new Simulation(6);
    isolate(calm);
    const a = calm.spawnPed(calm.player.x + 8, calm.player.z);
    a.heading = Math.atan2(calm.player.x - a.x, calm.player.z - a.z);
    for (let i = 0; i < 60 * 15; i++) {
      calm.step({ ...emptyInput(), cameraYaw: Math.PI, aimYaw: Math.PI }, DT);
      for (const id of [...calm.police.keys()]) calm.vehicles = calm.vehicles.filter((v) => v.id !== id);
      calm.police.clear();
    }
    expect(calm.wanted.stars).toBe(0);

    const sim = new Simulation(6);
    isolate(sim);
    sim.player.weapon = weaponIndex('pistol');
    const p = sim.spawnPed(sim.player.x + 8, sim.player.z);
    p.heading = Math.atan2(sim.player.x - p.x, sim.player.z - p.z);
    let reacted = false;
    for (let i = 0; i < 60 * 15 && sim.wanted.stars === 0; i++) {
      sim.step({ ...emptyInput(), cameraYaw: Math.PI, aimYaw: Math.PI }, DT);
      for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
      sim.police.clear();
      if (p.mode !== 'walk' && p.mode !== 'idle') reacted = true;
    }
    expect(reacted).toBe(true);
    expect(sim.wanted.stars).toBe(1);
  });

  it('losing the cops pays nothing', () => {
    const sim = new Simulation(6);
    isolate(sim);
    sim.wanted.commit('carjack');
    const before = sim.cash;
    for (let i = 0; i < 60 * 30 && sim.wanted.stars > 0; i++) {
      sim.step(emptyInput(), DT);
      isolate(sim);
    }
    expect(sim.wanted.stars).toBe(0);
    expect(sim.cash).toBe(before);
  });

  it('a brave pedestrian fights back when punched', () => {
    const sim = new Simulation(6);
    isolate(sim);
    const p = sim.spawnPed(sim.player.x, sim.player.z + 1.2);
    p.brave = true;
    p.health = 500;
    const hp = sim.player.health;
    sim.player.heading = 0;
    sim.step({ ...emptyInput(), cameraYaw: 0, aimYaw: 0, fire: true, firePressed: true }, DT);
    expect(p.mode).toBe('fight');
    run(sim, 3);
    expect(sim.player.health).toBeLessThan(hp);
  });

  it('pedestrians dive out of the way of a speeding car', () => {
    const sim = new Simulation(6);
    isolate(sim);
    const v = sim.spawnVehicle('sports', sim.player.x - 40, sim.player.z + 20, Math.PI / 2);
    v.driver = 'none';
    v.vx = 25;
    const p = sim.spawnPed(v.x + 22, v.z + 0.3);
    p.mode = 'idle';
    p.timer = 100;
    for (let i = 0; i < 90; i++) {
      v.vx = 25; // keep it coming
      v.vz = 0;
      sim.step(emptyInput(), DT);
    }
    expect(p.alive).toBe(true);
  });

  it('pedestrians wait at the kerb until cars on the road they cross have a red light', async () => {
    const { mayCross } = await import('../src/ai/peds');
    const sim = new Simulation(6);
    const g = sim.city.peds;
    // Find a crossing edge (between two blocks along X).
    let from = -1;
    let to = -1;
    for (const n of g.nodes) for (const m of g.neighbours(n.id)) {
      if (Math.floor(n.gx / 2) !== Math.floor(g.nodes[m].gx / 2) && from < 0) {
        from = n.id;
        to = m;
      }
    }
    const a = g.nodes[from];
    const p = sim.spawnPed(a.x, a.z);
    p.from = from;
    p.to = to;
    const mid = sim.city.traffic.nearest((a.x + g.nodes[to].x) / 2, (a.z + g.nodes[to].z) / 2);
    let sawWait = false;
    let sawGo = false;
    for (let t = 0; t < 40; t += 0.5) {
      const ok = mayCross(sim.city, p, t);
      expect(ok).toBe(sim.city.lightState(mid, 'z', t) === 'red');
      if (ok) sawGo = true;
      else sawWait = true;
    }
    expect(sawWait && sawGo).toBe(true);
  });
});
