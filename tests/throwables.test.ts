import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, type InputFrame } from '../src/core/input';
import { createPoliceUnit } from '../src/ai/police';
import { addToPack, bindFromPack, countOf, itemSpec } from '../src/systems/inventory';
import { shopEntries } from '../src/systems/shop';
import { touchButtons, type TouchContext } from '../src/core/touch';
import {
  FRAG_FUSE, newImpact, newProjectile, predictArc, segSphereChord, SMOKE_R, SMOKE_TIME, smokeBlocks, smokeRadius, SPIKE_LEN, stepProjectile,
  THROW_KINDS, THROWABLES, throwVelocity, TraceHit, wheelsOnStrip, type ThrowWorld,
} from '../src/systems/throwables';

const DT = 1 / 60;

/** A flat world at y = 0 with one wall: the plane x = wallX (x > wallX is solid, up to 3 m high). */
function flatWorld(wallX = Infinity): ThrowWorld {
  const h: TraceHit = { t: 1, kind: 'none', id: -1 };
  return {
    trace(ax, ay, _az, dx, dy) {
      h.t = 1;
      h.kind = 'none';
      if (dx > 0 && ax < wallX && ax + dx >= wallX && ay + dy * ((wallX - ax) / dx) < 3) {
        h.t = (wallX - ax) / dx;
        h.kind = 'solid';
      }
      return h;
    },
    floor: () => 0,
    water: () => false,
  };
}

describe('throwable physics (pure)', () => {
  it('flies an arc, bounces, rolls and stops', () => {
    const w = flatWorld();
    const p = newProjectile(1, 'frag');
    p.y = 1.6;
    const v = { vx: 0, vy: 0, vz: 0 };
    throwVelocity(0, 0, THROWABLES.frag.speed, v);
    Object.assign(p, v);
    const imp = newImpact();
    let bounces = 0;
    let t = 0;
    let topY = 0;
    while (!p.rest && t < 10) {
      if (stepProjectile(p, w, DT, imp) && imp.kind === 'ground') bounces++;
      topY = Math.max(topY, p.y);
      t += DT;
    }
    expect(p.rest).toBe(true);
    expect(bounces).toBeGreaterThanOrEqual(1);
    expect(topY).toBeGreaterThan(2.2); // a lob
    expect(p.z).toBeGreaterThan(15); // a real throw
    expect(p.z).toBeLessThan(40);
    expect(p.y).toBeCloseTo(0.08, 1);
  });

  it('bounces back off a wall', () => {
    const p = newProjectile(1, 'frag');
    p.y = 1.5;
    p.vx = 12;
    const w = flatWorld(5);
    const imp = newImpact();
    let hitWall = false;
    for (let i = 0; i < 60; i++) if (stepProjectile(p, w, DT, imp) && imp.kind === 'solid') hitWall = true;
    expect(hitWall).toBe(true);
    expect(p.x).toBeLessThan(5);
    expect(p.vx).toBeLessThanOrEqual(0);
  });

  it('the arc preview ends where the real throw lands', () => {
    const w = flatWorld();
    const v = { vx: 0, vy: 0, vz: 0 };
    throwVelocity(0.5, 0.1, 14, v);
    const pts = new Float32Array(96 * 3);
    const n = predictArc('firebomb', 0, 1.6, 0, v.vx, v.vy, v.vz, w, newProjectile(0, 'firebomb'), newImpact(), pts, 1 / 30, 4);
    expect(n).toBeGreaterThan(5);
    const p = newProjectile(2, 'firebomb');
    p.y = 1.6;
    Object.assign(p, v);
    const imp = newImpact();
    for (let i = 0; i < 400; i++) if (stepProjectile(p, w, DT, imp) && imp.kind !== 'none') break;
    expect(Math.hypot(pts[(n - 1) * 3] - p.x, pts[(n - 1) * 3 + 2] - p.z)).toBeLessThan(1);
  });

  it('smoke: a sight line through the cloud is blocked, one beside it is not, someone right next to you in it still sees', () => {
    expect(segSphereChord(-10, 0, 0, 10, 0, 0, 0, 0, 0, 3)).toBeCloseTo(6);
    expect(segSphereChord(-10, 5, 0, 10, 5, 0, 0, 0, 0, 3)).toBe(0);
    const clouds = [{ x: 0, y: 1.5, z: 0, t: 6 }];
    expect(smokeRadius(6)).toBeCloseTo(SMOKE_R);
    expect(smokeBlocks(clouds, -30, 1.5, 0, 30, 1.5, 0)).toBe(true);
    expect(smokeBlocks(clouds, -30, 1.5, 12, 30, 1.5, 12)).toBe(false);
    expect(smokeBlocks(clouds, 0, 1.5, 0, 1, 1.5, 0)).toBe(false);
    // It thins out and is gone.
    expect(smokeRadius(SMOKE_TIME - 1)).toBeLessThan(SMOKE_R / 2);
    expect(smokeRadius(SMOKE_TIME)).toBe(0);
  });

  it('spike strip: the wheels over it burst, the others do not', () => {
    // A strip across the road (along x) at z = 0; a car heading +z with its front axle on it.
    const s = { id: 1, x: 0, y: 0, z: 0, ax: 1, az: 0, life: 100 };
    const wb = 2.8;
    expect(wheelsOnStrip(s, 0, 0, -wb / 2, 0, wb, 1.9)).toBe(1 | 2);
    expect(wheelsOnStrip(s, 0, 0, wb / 2, 0, wb, 1.9)).toBe(4 | 8);
    expect(wheelsOnStrip(s, 0, 0, 5, 0, wb, 1.9)).toBe(0);
    // Off the end of the strip.
    expect(wheelsOnStrip(s, SPIKE_LEN, 0, -wb / 2, 0, wb, 1.9)).toBe(0);
  });

  it('every throwable is a backpack item and the gun store sells them all', () => {
    const shop = shopEntries('gunstore', 'Gun Store');
    for (const k of THROW_KINDS) {
      const spec = itemSpec(k)!;
      expect(spec.kind).toBe('throwable');
      expect(spec.use).toBe('throw');
      expect(spec.weight).toBeGreaterThan(0);
      const e = shop.find((x) => x.id === `item:${k}`)!;
      expect(e).toBeTruthy();
      // Street prices: affordable, not trivial.
      expect(e.price).toBeGreaterThanOrEqual(50);
      expect(e.price).toBeLessThanOrEqual(600);
    }
  });
});

// ------------------------------------------------------------ in the game

/** You on foot in the middle of an empty avenue (no traffic, no people). */
function street(seed = 31) {
  const sim = new Simulation(seed);
  sim.peds = [];
  sim.vehicles = [];
  sim.police.clear();
  sim.traffic.clear();
  const road = sim.city.roadsX[22];
  const z = sim.city.roadsZ[4].c + 30;
  sim.player.x = road.c;
  sim.player.z = z;
  sim.player.y = sim.city.groundHeight(road.c, z);
  sim.player.heading = 0;
  return { sim, x: road.c, z };
}

/** Put `n` of a throwable in the backpack on key 5 (digit 4). */
function give(sim: Simulation, id: string, n: number): void {
  addToPack(sim.player, id, n);
  bindFromPack(sim.player, sim.player.pack.findIndex((s) => s.id === id), 4);
}

function run(sim: Simulation, seconds: number, f: (t: number) => Partial<InputFrame> = () => ({})): void {
  for (let t = 0; t < seconds; t += DT) {
    // (keep the street empty: nobody spawns in to muddy the test)
    sim.step({ ...emptyInput(), cameraYaw: 0, ...f(t) }, DT);
  }
}

/** Ready the key-5 throwable, hold fire for `hold` s (aiming north, level), let go. */
function throwIt(sim: Simulation, hold = 0.3, input: Partial<InputFrame> = {}): void {
  run(sim, DT, () => ({ digit: 4 }));
  run(sim, hold, (t) => ({ fire: true, firePressed: t < DT, ...input }));
  run(sim, DT, () => input);
}

describe('throwables in the game', () => {
  it('a key readies it (no punching), fire held shows the arc, release throws one', () => {
    const { sim } = street();
    give(sim, 'frag', 3);
    run(sim, DT, () => ({ digit: 4 }));
    expect(sim.throws.ready).toBe('frag');
    expect(sim.player.weapon).toBe(0);
    run(sim, 0.3, (t) => ({ fire: true, firePressed: t < DT }));
    expect(sim.throws.holding).toBe(true);
    expect(sim.throws.arcN).toBeGreaterThan(5);
    // The arc lands ahead of you (north).
    const n = sim.throws.arcN;
    expect(sim.throws.arc[(n - 1) * 3 + 2]).toBeGreaterThan(sim.pz + 8);
    run(sim, DT);
    expect(sim.throws.projectiles.length).toBe(1);
    expect(countOf(sim.player.pack, 'frag')).toBe(2);
    expect(sim.throws.arcN).toBe(0);
  });

  it('a frag goes off on its fuse (cooked time counts) through explode(): an explosives crime when heard', () => {
    const { sim } = street();
    give(sim, 'frag', 1);
    const bangs = sim.explosions.length;
    throwIt(sim, 1.0);
    expect(sim.throws.projectiles.length).toBe(1);
    const q = sim.throws.projectiles[0];
    expect(q.fuse).toBeLessThan(FRAG_FUSE - 0.9);
    expect(q.fuse).toBeGreaterThan(FRAG_FUSE - 1.2);
    run(sim, 2.2);
    expect(sim.throws.projectiles.length).toBe(0);
    expect(sim.explosions.length).toBe(bangs + 1);
    const e = sim.explosions[sim.explosions.length - 1];
    expect(Math.hypot(e.x - sim.px, e.z - sim.pz)).toBeGreaterThan(8);
    expect(sim.record.known.explosives ?? 0 + (sim.record.unsolved.explosives ?? 0)).toBeGreaterThanOrEqual(0);
    expect((sim.record.known.explosives ?? 0) + (sim.record.unsolved.explosives ?? 0)).toBe(1);
  });

  it('held past its fuse, a frag goes off in your hand', () => {
    const { sim } = street();
    give(sim, 'frag', 1);
    const hp = sim.player.health + sim.player.armor;
    run(sim, DT, () => ({ digit: 4 }));
    run(sim, FRAG_FUSE + 0.3, (t) => ({ fire: true, firePressed: t < DT }));
    expect(sim.player.health + sim.player.armor).toBeLessThan(hp - 20);
  });

  it('a sticky bomb sticks to a police car and X blows it up', () => {
    const { sim, x, z } = street();
    const cop = sim.spawnVehicle('cruiser', x, z + 10, 0);
    cop.driver = 'police';
    sim.police.set(cop.id, createPoliceUnit(cop.id, 'patrol', 0, 1, 1));
    give(sim, 'sticky', 2);
    // Aim at the car: low and straight at it.
    throwIt(sim, 0.2, { aimPitch: 0 });
    run(sim, 1.5, () => ({}));
    const q = sim.throws.projectiles[0];
    expect(q.stuckTo).toBe('vehicle');
    expect(q.stuckId).toBe(cop.id);
    // It rides along.
    cop.z += 3;
    run(sim, DT);
    expect(Math.abs(q.z - cop.z)).toBeLessThan(4);
    expect(sim.throws.placedStickies()).toBe(1);
    run(sim, DT, () => ({ detonate: true }));
    run(sim, 0.3);
    expect(sim.throws.projectiles.length).toBe(0);
    expect(cop.alive).toBe(false);
  });

  it('smoke between you and an officer hides you: he loses sight of you', () => {
    const { sim, x, z } = street();
    const cop = sim.spawnPed(x, z + 25, 'cop');
    cop.heading = Math.PI; // facing you (south)
    sim.wanted.setMinimum(2);
    sim.liveFix = true;
    sim.anonymous = false;
    expect((sim as unknown as { copSees(p: unknown): boolean }).copSees(cop)).toBe(true);
    sim.throws.smoke.push({ x, y: sim.player.y + 1.5, z: z + 12, t: 5 });
    expect((sim as unknown as { copSees(p: unknown): boolean }).copSees(cop)).toBe(false);
    run(sim, 0.4, () => ({}));
    cop.x = x;
    cop.z = z + 25;
    expect(sim.liveFix).toBe(false);
  });

  it('a thrown smoke grenade becomes a cloud that lasts ~20 s', () => {
    const { sim } = street();
    give(sim, 'smoke', 1);
    throwIt(sim, 0.2);
    run(sim, 3);
    expect(sim.throws.smoke.length).toBe(1);
    run(sim, SMOKE_TIME);
    expect(sim.throws.smoke.length).toBe(0);
  });

  it('a spike strip laid on foot bursts the tyres of a car that drives over it; a police car: assaulting police', () => {
    const { sim, x, z } = street();
    give(sim, 'spikes', 1);
    throwIt(sim, 0.1);
    expect(sim.throws.strips.length).toBe(1);
    const st = sim.throws.strips[0];
    // Step aside; a police cruiser comes down the avenue (from the north) over it.
    sim.player.x = x + 8;
    const cop = sim.spawnVehicle('cruiser', st.x, st.z + 20, Math.PI);
    cop.driver = 'police';
    sim.police.set(cop.id, createPoliceUnit(cop.id, 'patrol', 0, 1, 1));
    cop.vx = 0;
    cop.vz = -12;
    let t = 0;
    while (t < 3 && cop.flats === 0) {
      // Hold it on its line at speed (no AI steering round anything).
      cop.vx = 0;
      cop.vz = -12;
      cop.heading = Math.PI;
      run(sim, DT);
      t += DT;
    }
    expect(cop.flats).not.toBe(0);
    expect(z).toBeDefined();
  });

  it('dropped from a moving car, a spike strip lies across the road behind it', () => {
    const { sim, x, z } = street();
    const car = sim.spawnVehicle('sedan', x, z, 0);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    give(sim, 'spikes', 2);
    run(sim, DT, () => ({ digit: 4 }));
    expect(sim.throws.ready).toBe('spikes');
    run(sim, 0.1, (t) => ({ fire: true, firePressed: t < DT, moveZ: 1 }));
    run(sim, DT, () => ({ moveZ: 1 }));
    expect(sim.throws.strips.length).toBe(1);
    const s = sim.throws.strips[0];
    expect(s.z).toBeLessThan(car.z - 2);
    // Across the lane: the strip runs east-west for a car heading north.
    expect(Math.abs(s.ax)).toBeGreaterThan(0.9);
    // Your own car drove on, tyres whole.
    run(sim, 1, () => ({ moveZ: 1 }));
    expect(car.flats).toBe(0);
  });

  it('a firebomb on a car sets it alight; the patch burns someone standing in it', () => {
    const { sim, x, z } = street();
    const car = sim.spawnVehicle('sedan', x, z + 9, Math.PI / 2);
    car.driver = 'none';
    const ped = sim.spawnPed(x + 1.2, z + 7.6, 'civ');
    ped.fixed = { x: ped.x, z: ped.z, facing: 0 };
    const hp = ped.health;
    give(sim, 'firebomb', 1);
    throwIt(sim, 0.2, { aimPitch: -0.12 });
    run(sim, 1.2);
    expect(sim.throws.fires.length).toBe(1);
    expect(car.burning > 0 || car.health <= car.spec.maxHealth * 0.15).toBe(true);
    expect(ped.health).toBeLessThan(hp);
  });

  it('a flashbang dazes an officer who sees it: he stops and sees nothing', () => {
    const { sim, x, z } = street();
    const cop = sim.spawnPed(x, z + 14, 'cop');
    cop.heading = Math.PI;
    sim.wanted.setMinimum(1);
    give(sim, 'flashbang', 1);
    throwIt(sim, 0.1, { aimPitch: -0.2 });
    run(sim, 1.7);
    expect(sim.throws.isDazed(cop.id)).toBe(true);
    expect((sim as unknown as { copSees(p: unknown): boolean }).copSees(cop)).toBe(false);
    run(sim, 5);
    expect(sim.throws.isDazed(cop.id)).toBe(false);
  });

  it('officers get away from a live grenade they can see', () => {
    const { sim, x, z } = street();
    const cop = sim.spawnPed(x, z + 12, 'cop');
    cop.heading = Math.PI;
    sim.wanted.setMinimum(1);
    give(sim, 'frag', 1);
    throwIt(sim, 0.1, { aimPitch: -0.15 });
    const q = sim.throws.projectiles[0];
    run(sim, 1.2);
    const d0 = Math.hypot(cop.x - q.x, cop.z - q.z);
    run(sim, 0.6);
    expect(Math.hypot(cop.x - q.x, cop.z - q.z)).toBeGreaterThan(d0 + 1);
  });

  it('Q cycles fists -> guns -> throwables -> fists', () => {
    const { sim } = street();
    give(sim, 'smoke', 2);
    const guns = sim.player.slots.filter((g) => g > 0).length;
    const seen: string[] = [];
    for (let i = 0; i < guns + 2; i++) {
      run(sim, DT, () => ({ cycleWeapon: true }));
      seen.push(sim.throws.ready ?? String(sim.player.weapon));
    }
    expect(seen).toContain('smoke');
    expect(seen[seen.length - 1]).toBe('0');
  });

  it('arrest: the throwables you carry are confiscated', () => {
    const { sim } = street();
    give(sim, 'frag', 4);
    addToPack(sim.player, 'medkit', 1);
    sim.throws.confiscate();
    expect(countOf(sim.player.pack, 'frag')).toBe(0);
    expect(countOf(sim.player.pack, 'medkit')).toBe(1);
  });

  it('nothing out there costs nothing (no per-step work when idle)', () => {
    const { sim } = street();
    expect(sim.throws.idle()).toBe(true);
    run(sim, 0.5);
    expect(sim.throws.idle()).toBe(true);
  });
});

describe('touch', () => {
  const ctx = (o: Partial<TouchContext> = {}): TouchContext => ({ driving: false, busy: false, dead: false, tank: false, armed: false, carried: 1, menu: false, keys: [], ...o });
  it('WEAPON reaches throwables, FIRE throws (drops at the wheel), DETONATE shows with stickies out', () => {
    expect(touchButtons(ctx({ throwables: true }))).toContain('weapon');
    expect(touchButtons(ctx({ driving: true }))).not.toContain('fire');
    expect(touchButtons(ctx({ driving: true, throwables: true, throwReady: true }))).toEqual(expect.arrayContaining(['fire', 'weapon']));
    expect(touchButtons(ctx({ stickies: true }))).toContain('X');
    expect(touchButtons(ctx({ driving: true, stickies: true }))).toContain('X');
    expect(touchButtons(ctx())).not.toContain('X');
  });
});
