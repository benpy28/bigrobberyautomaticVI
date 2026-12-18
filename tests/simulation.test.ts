import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { createPoliceUnit } from '../src/ai/police';
import { forward } from '../src/core/math';
import { weaponIndex, ensureCarried } from '../src/player/player';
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
    // (They run first and phone it in once they've got away.)
    for (let i = 0; i < 60 * 25 && sim.wanted.stars === 0; i++) {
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
    // The driver is still in the seat while you pull (this one hands it over).
    (sim as unknown as { jack: { reaction: string } }).jack.reaction = 'comply';
    expect(npc.driver).toBe('npc');
    run(sim, 1.2);
    expect(sim.mode.mode).toBe('driving');
    expect(npc.driver).toBe('player');
    expect(sim.peds.some((p) => p.alive && Math.hypot(p.x - npc.x, p.z - npc.z) < 5)).toBe(true);
    expect(sim.stats.carsJacked).toBe(1);
    // Drive forward.
    run(sim, 2, { moveZ: 1 });
    expect(Math.hypot(npc.vx, npc.vz)).toBeGreaterThan(5);
    // Exit.
    run(sim, 3, { moveZ: -1 });
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 1);
    expect(sim.mode.mode).toBe('onFoot');
  });

  it('buying a protein bar costs cash, goes in your backpack, and eating it makes you faster', () => {
    const sim = new Simulation(2);
    const store = sim.locations.find((l) => l.kind === 'store')!;
    sim.player.x = store.x;
    sim.player.z = store.z;
    sim.cash = 1000;
    sim.step(emptyInput(), DT);
    expect(sim.nearLocation).toBe(store);
    expect(sim.shopEntries()).toHaveLength(0); // ask the clerk first
    sim.step({ ...emptyInput(), talk: true }, DT);
    const idx = sim.shopPageEntries().entries.findIndex((e) => e.id === 'item:protein');
    sim.step({ ...emptyInput(), digit: idx }, DT);
    expect(sim.cash).toBe(960);
    expect(sim.player.pack).toEqual([{ id: 'protein', n: 1 }]);
    expect(sim.player.buffs.speed).toBe(0);
    // Eat it (the inventory screen's Use).
    expect(sim.inventoryOp({ op: 'use', pack: 0 })).toBe(true);
    expect(sim.player.buffs.speed).toBeGreaterThan(80);
    expect(sim.player.pack).toEqual([]);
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
    sim.step({ ...emptyInput(), talk: true }, DT);
    const { entries } = sim.shopPageEntries();
    expect(entries.length).toBeGreaterThan(3);
    const before = new Set(sim.vehicles.map((v) => v.id));
    sim.step({ ...emptyInput(), digit: 0 }, DT);
    expect(sim.cash).toBe(100000 - entries[0].price);
    // (The street round the lot is still filling in after the jump there: parked cars and traffic aside, one new car.)
    const bought = sim.vehicles.filter((v) => !before.has(v.id) && !sim.parked.has(v.id) && !sim.traffic.has(v.id));
    expect(bought.length).toBe(1);
    expect(sim.lastVehicleId).toBe(bought[0].id);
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
    sim.policeSearchingArea = () => true; // officers are out looking (the test removes the cars)
    const before = sim.cash;
    for (let i = 0; i < 60 * 60 && sim.wanted.stars > 0; i++) {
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

  it('pedestrians get out of the way of a car coming at them (given a fair chance)', () => {
    const sim = new Simulation(6);
    isolate(sim);
    const v = sim.spawnVehicle('sports', sim.player.x - 40, sim.player.z + 20, Math.PI / 2);
    v.driver = 'none';
    v.vx = 14; // ~50 km/h
    const p = sim.spawnPed(v.x + 30, v.z + 0.3);
    p.mode = 'idle';
    p.timer = 100;
    for (let i = 0; i < 150; i++) {
      v.vx = 14; // keep it coming
      v.vz = 0;
      sim.step(emptyInput(), DT);
    }
    expect(p.alive).toBe(true);
  });

  it('pedestrians wait at the kerb until cars on the road they cross have a red light', async () => {
    const { mayCross } = await import('../src/ai/peds');
    const sim = new Simulation(6);
    const g = sim.city.peds;
    // Find a crossing edge (between two blocks along X) over a street that's open to traffic. (The
    // first one used to be by the south-west corner block; since the army base took the corner four by
    // two blocks the street there is closed, and crossing a closed street needs no lights.)
    let from = -1;
    let to = -1;
    for (const n of g.nodes) for (const m of g.neighbours(n.id)) {
      const open = sim.city.isOnRoad((n.x + g.nodes[m].x) / 2, (n.z + g.nodes[m].z) / 2);
      if (open && Math.floor(n.gx / 2) !== Math.floor(g.nodes[m].gx / 2) && from < 0) {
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

describe('Simulation combat regressions', () => {
  it('a car hit side-on in the middle registers (regression: two-circle hit shape had a gap at the doors)', () => {
    const sim = new Simulation(5);
    isolate(sim);
    sim.player.weapon = weaponIndex('pistol');
    const car = sim.spawnVehicle('sedan', sim.player.x + 10, sim.player.z, 0);
    const hp = car.health;
    const yaw = Math.PI / 2;
    for (let i = 0; i < 30; i++) sim.step({ ...emptyInput(), cameraYaw: yaw, aimYaw: yaw, aimPitch: -0.08, fire: i === 0, firePressed: i === 0 }, DT);
    expect(car.health).toBeLessThan(hp);
  });

  it('cops can be hurt: on foot, and through a police car window', () => {
    const sim = new Simulation(5);
    isolate(sim);
    sim.player.weapon = weaponIndex('pistol');
    const cop = sim.spawnPed(sim.player.x, sim.player.z + 8, 'cop');
    const aimAt = (x: number, y: number, z: number) => {
      const yaw = Math.atan2(x - sim.player.x, z - sim.player.z);
      const pitch = Math.atan2(y - (sim.player.y + 1.45), Math.hypot(x - sim.player.x, z - sim.player.z));
      return { cameraYaw: yaw, aimYaw: yaw, aimPitch: pitch };
    };
    for (let i = 0; i < 120 && cop.alive; i++) sim.step({ ...emptyInput(), ...aimAt(cop.x, cop.y + 1.2, cop.z), fire: i % 20 === 0, firePressed: i % 20 === 0 }, DT);
    expect(cop.alive).toBe(false);
    // The body has to actually fall (the renderer animates from deadTime).
    for (let i = 0; i < 60; i++) sim.step(emptyInput(), DT);
    expect(cop.deadTime).toBeGreaterThan(0.5);

    const car = sim.spawnVehicle('cruiser', sim.player.x + 10, sim.player.z, 0);
    car.driver = 'police';
    for (let i = 0; i < 240 && car.driver === 'police'; i++) {
      car.vx = car.vz = 0;
      sim.step({ ...emptyInput(), ...aimAt(car.x, car.y + car.spec.height * 0.85, car.z), fire: i % 20 === 0, firePressed: i % 20 === 0 }, DT);
    }
    expect(car.occupantHealth).toBeLessThanOrEqual(0);
    expect(car.driver).toBe('none');
    // The officer died in the seat; getting in drags the body out, no hot-wiring needed.
    expect(car.deadDriver).toBe('cop');
    expect(sim.peds.some((p) => p.role === 'cop' && !p.alive && Math.hypot(p.x - car.x, p.z - car.z) < 4)).toBe(false);
    sim.player.x = car.x - 2.5;
    sim.player.z = car.z;
    sim.step({ ...emptyInput(), interact: true }, DT);
    for (let i = 0; i < 90; i++) sim.step(emptyInput(), DT);
    expect(sim.mode.mode).toBe('driving');
    expect(car.deadDriver).toBeUndefined();
    expect(sim.hotwire).toBeNull();
    expect(sim.peds.some((p) => p.role === 'cop' && !p.alive && Math.hypot(p.x - car.x, p.z - car.z) < 4)).toBe(true);
  });
});

describe('Shops and clerks', () => {
  it('the shop opens by talking to the clerk, and closes if you draw a gun', () => {
    const sim = new Simulation(2);
    const store = sim.locations.find((l) => l.kind === 'store')!;
    sim.player.x = store.x;
    sim.player.z = store.z;
    sim.step(emptyInput(), DT);
    expect(sim.inShopMenu()).toBe(false);
    sim.step({ ...emptyInput(), talk: true }, DT);
    expect(sim.inShopMenu()).toBe(true);
    ensureCarried(sim.player, weaponIndex('pistol'));
    sim.player.weapon = weaponIndex('pistol');
    sim.step(emptyInput(), DT);
    expect(sim.inShopMenu()).toBe(false);
  });

  it('a clerk only ever carries a little cash: looting one gives no items or guns', () => {
    const sim = new Simulation(2);
    const clerks = sim.peds.filter((p) => p.fixed);
    expect(clerks.length).toBeGreaterThan(3);
    for (const c of clerks) expect(c.wallet).toBeLessThanOrEqual(80);
    const owned = JSON.stringify([sim.player.slots, sim.player.locker]);
    const c = clerks[0];
    c.alive = false;
    c.mode = 'dead';
    sim.player.x = c.x;
    sim.player.z = c.z;
    const cash = sim.cash;
    for (let i = 0; i < 120; i++) sim.step({ ...emptyInput(), rob: true }, DT);
    expect(sim.cash - cash).toBeLessThanOrEqual(80);
    expect(JSON.stringify([sim.player.slots, sim.player.locker])).toBe(owned);
  });
});

describe('Shooting at drivers', () => {
  it('a wounded civilian driver in a slow car bails out and runs, leaving the keys', () => {
    const sim = new Simulation(5);
    isolate(sim);
    for (const id of [...sim.traffic.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.traffic.clear();
    sim.player.weapon = weaponIndex('pistol');
    const car = sim.spawnVehicle('sedan', sim.player.x + 10, sim.player.z, 0);
    car.driver = 'npc';
    car.occupantHealth = 100;
    const aimAt = (x: number, y: number, z: number) => {
      const dx = x - sim.player.x;
      const dy = y - (sim.player.y + 1.45);
      const dz = z - sim.player.z;
      return { cameraYaw: Math.atan2(dx, dz), aimYaw: Math.atan2(dx, dz), aimPitch: Math.atan2(dy, Math.hypot(dx, dz)) };
    };
    for (let i = 0; i < 120 && car.driver === 'npc'; i++) {
      car.vx = car.vz = 0;
      sim.step({ ...emptyInput(), ...aimAt(car.x, car.y + car.spec.height * 0.72, car.z), fire: i % 20 === 0, firePressed: i % 20 === 0 }, DT);
    }
    expect(car.driver).toBe('none');
    expect(car.occupantHealth).toBeGreaterThan(0); // they got out alive
    expect(sim.keyed.has(car.id)).toBe(true);
    expect(sim.peds.some((p) => p.alive && p.role === 'civ' && Math.hypot(p.x - car.x, p.z - car.z) < 8)).toBe(true);
  });
});

describe('Crashing into other drivers', () => {
  it('after a crash the other driver gets out (and leaves the keys)', () => {
    const sim = new Simulation(5);
    isolate(sim);
    for (const id of [...sim.traffic.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.traffic.clear();
    const road = sim.city.roadsX[20];
    const z = sim.city.roadsZ[11].c + 20;
    const mine = sim.spawnVehicle('sedan', road.c - road.lane, z, 0);
    mine.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: mine.id, timer: 0, jacking: false };
    sim.player.x = mine.x;
    sim.player.z = mine.z;
    const other = sim.spawnTrafficCar('sedan')!;
    other.x = mine.x;
    other.z = mine.z + 9;
    other.heading = 0;
    other.vx = other.vz = 0;
    const before = sim.peds.length;
    for (let i = 0; i < 60 * 5; i++) {
      if (i < 40) mine.vz = 14;
      sim.step(emptyInput(), DT);
    }
    expect(other.driver).toBe('none');
    expect(sim.keyed.has(other.id)).toBe(true);
    expect(sim.peds.length).toBeGreaterThan(before);
  });
});

describe('Crash injuries', () => {
  function driveInto(kind: 'sedan' | 'bike', speedMs: number, throttle = 1) {
    const sim = new Simulation(8);
    isolate(sim);
    // A building whose west wall (not its door) faces a road, with the car on that road.
    const b = sim.city.buildings.find((q) => q.door.side !== 'x-' && sim.city.isOnRoad(q.box.minX - 12, (q.box.minZ + q.box.maxZ) / 2 + 3))!;
    const z = (b.box.minZ + b.box.maxZ) / 2 + 3;
    const v = sim.spawnVehicle(kind, b.box.minX - 12, z, Math.PI / 2);
    sim.player.x = v.x;
    sim.player.z = v.z;
    sim.mode = { mode: 'driving', vehicleId: v.id, timer: 0, jacking: false };
    v.driver = 'player';
    v.vx = speedMs;
    const hp = sim.player.health;
    for (let i = 0; i < 90; i++) sim.step({ ...emptyInput(), moveZ: throttle }, DT);
    return { sim, v, hp };
  }

  it('a 15 km/h bump does not hurt; a 70 km/h wall hit does', () => {
    const slow = driveInto('sedan', 4, 0);
    expect(slow.sim.player.health).toBe(slow.hp);
    const fast = driveInto('sedan', 20);
    expect(fast.sim.player.health).toBeLessThan(fast.hp);
    expect(fast.v.damage.front).toBeGreaterThan(0.3);
  });

  it('a huge frontal crash throws you through the windshield', () => {
    const r = driveInto('sedan', 34);
    expect(r.sim.mode.mode).toBe('onFoot');
  });

  it('crashing a motorbike throws you off', () => {
    const r = driveInto('bike', 14);
    expect(r.sim.mode.mode).toBe('onFoot');
    expect(r.sim.player.health).toBeLessThan(r.hp);
  });

  it('getting hit by a car knocks you down and hurts', () => {
    const sim = new Simulation(8);
    isolate(sim);
    const v = sim.spawnVehicle('sedan', sim.player.x, sim.player.z - 15, 0);
    v.driver = 'none';
    v.vz = 14;
    const hp = sim.player.health;
    let wasDown = false;
    for (let i = 0; i < 60; i++) {
      sim.step(emptyInput(), DT);
      wasDown ||= sim.player.down > 0;
    }
    expect(wasDown).toBe(true);
    expect(sim.player.health).toBeLessThan(hp - 20);
  });
});

describe('NPC reactions', () => {
  it('someone shot at runs for cover (no staring) and calls once out of your sight', () => {
    const sim = new Simulation(12);
    isolate(sim);
    sim.player.weapon = weaponIndex('pistol');
    const p = sim.spawnPed(sim.player.x, sim.player.z + 10);
    p.heading = Math.PI;
    p.armed = false;
    p.brave = false;
    p.health = 500;
    sim.step({ ...emptyInput(), cameraYaw: 0, aimYaw: 0, aimPitch: -0.02, fire: true, firePressed: true }, DT);
    expect(p.mode).toBe('flee');
    expect(p.coverX).toBeDefined();
    sim.step(emptyInput(), DT);
    expect(sim.detection.witnesses.get(p.id)?.state).toBe('fleeing');
    // Once they've got away they make the call.
    sim.player.x += 200;
    for (let i = 0; i < 90; i++) sim.step(emptyInput(), DT);
    expect(sim.detection.witnesses.get(p.id)?.state).toBe('calling');
  });

  it('an armed civilian pulls a gun when attacked', () => {
    const sim = new Simulation(12);
    isolate(sim);
    const p = sim.spawnPed(sim.player.x, sim.player.z + 1.2);
    p.armed = true;
    p.brave = true; // the kind who fights back (not all armed people do)
    p.health = 500;
    let fought = false;
    for (let k = 0; k < 6 && !fought; k++) {
      sim.step({ ...emptyInput(), cameraYaw: 0, aimYaw: 0, fire: true, firePressed: true }, DT);
      fought = p.mode === 'fight';
      for (let i = 0; i < 30; i++) sim.step(emptyInput(), DT);
    }
    expect(fought).toBe(true);
    const hp = sim.player.health;
    for (let i = 0; i < 60 * 15; i++) sim.step(emptyInput(), DT);
    expect(sim.player.health).toBeLessThan(hp);
  });

  it('the city has rare life of its own: events happen without the player, and do not give you stars', () => {
    const sim = new Simulation(13);
    let alarms = 0;
    let fights = 0;
    let maniacs = 0;
    for (let i = 0; i < 60 * 60 * 12; i++) {
      sim.step(emptyInput(), DT);
      if (i % 30 === 0) {
        if (sim.vehicles.some((v) => v.alarm > 0)) alarms++;
        if (sim.peds.some((p) => p.mode === 'fight')) fights++;
        // (Somebody driving like a maniac is one of them too.)
        if ([...sim.traffic.values()].some((b) => (b.panic ?? 0) > 0)) maniacs++;
      }
    }
    expect(alarms + fights + maniacs).toBeGreaterThan(0);
    expect(sim.wanted.stars).toBe(0);
    // Long run (simulated hours of city life): ~100 s alone, past 120 s in a full parallel run on 4 cores.
  }, 300000);
});
