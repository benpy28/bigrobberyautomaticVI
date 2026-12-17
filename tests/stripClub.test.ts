import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { City } from '../src/world/city';
import { CLUB_NAME, pickStripClub } from '../src/world/stripClub';
import { pickDens } from '../src/systems/contracts';
import { pickChopShops } from '../src/systems/chopShop';
import { pickHeists } from '../src/systems/heists';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { BANK } from '../src/systems/lines/roles';
import { dist } from '../src/core/math';
import { weaponIndex } from '../src/player/player';
import { POSE_POLE, POSE_SEAT, POSE_SWAY, type ClubActor } from '../src/game/clubRun';
import {
  BAN_TIME, clubBusy, clubRoster, clubStaffing, COVER_CHARGE, coverCharge, DRINK_PRICE, drink, onPole, PRIVATE_TIME, REGULAR_AT, soberUp, STAGE_SET,
  tipAmount, tipsySway, TIPS,
} from '../src/systems/club';
import { danceBones, DANCE_POLE, DANCE_PRIVATE, DANCE_SWAY, orbitAngle, poleOrbit, POLE_LOOP } from '../src/render/clubDance';
import { NBONES } from '../src/render/peopleMesh';

// The Strip's club, The Bare Minimum (world/stripClub.ts, game/clubRun.ts, systems/club.ts): a working
// club, kept non-graphic: a bouncer on the door, a bartender, a DJ, dancers on a stage rota and customers;
// tips, drinks, a private dance; trouble gets you thrown out.

const DT = 1 / 60;
const step = (sim: Simulation, f: Partial<InputFrame> = {}) => sim.step({ ...emptyInput(), ...f }, DT);
const steps = (sim: Simulation, n: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < n; i++) step(sim, f);
};
const NIGHT = 22.5 / 24;
const NOON = 12 / 24;

/** A sim with the club's people in (you 40 m out in the street, then walked in through the door). */
function clubSim(clock = NIGHT, cash = 2000, seed = 1): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  sim.clock = clock;
  sim.cash = cash;
  const c = sim.city.club!;
  sim.player.x = c.doorX + Math.sin(c.facing) * 40;
  sim.player.z = c.doorZ + Math.cos(c.facing) * 40;
  sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
  for (let i = 0; i < 120 && sim.club.actors.size === 0; i++) step(sim);
  return sim;
}

/** Stand at (x, z) on the club's floor, facing (fx, fz). */
function standAt(sim: Simulation, x: number, z: number, fx?: number, fz?: number): void {
  const L = sim.club.layout!;
  sim.player.x = x;
  sim.player.z = z;
  sim.player.y = L.base;
  sim.player.vx = 0;
  sim.player.vz = 0;
  if (fx !== undefined && fz !== undefined) sim.player.heading = Math.atan2(fx - x, fz - z);
}

/** Through the door: a step inside it. */
function walkIn(sim: Simulation): void {
  const c = sim.city.club!;
  standAt(sim, c.doorX - Math.sin(c.facing) * 1.6, c.doorZ - Math.cos(c.facing) * 1.6);
  step(sim);
}

const actors = (sim: Simulation, role: ClubActor['role']) => [...sim.club.actors.values()].filter((a) => a.role === role);

function press(sim: Simulation): void {
  step(sim, { rob: true });
  step(sim);
}

describe('the strip club (world)', () => {
  let city: City;
  beforeAll(() => {
    city = new City(1);
  });

  it('is a club on the Strip, open to the street, and no shop, den, chop shop or heist target', () => {
    const c = city.club!;
    expect(c).not.toBeNull();
    expect(c.name).toBe(CLUB_NAME);
    const b = city.buildings[c.building];
    expect(b.interior).toBe('club');
    expect(b.district).toBe('strip');
    expect(b.landmark).toBeUndefined();
    expect(city.locations.some((l) => l.building === b)).toBe(false);
    const dens = pickDens(city).map((d) => d.building);
    const chops = pickChopShops(city, new Set(dens)).map((s) => s.building);
    const heists = pickHeists(city, new Set([...dens, ...chops])).map((h) => h.building);
    expect([...dens, ...chops, ...heists]).not.toContain(c.building);
    expect(city.isOnRoad(c.doorX + Math.sin(c.facing) * 8, c.doorZ + Math.cos(c.facing) * 8)).toBe(true);
    // The bouncer stands on the pavement outside, beside the door, not in it.
    expect(city.buildingAt(c.bouncerX, c.bouncerZ)).toBe(-1);
    const dd = dist(c.bouncerX, c.bouncerZ, c.doorX, c.doorZ);
    expect(dd).toBeGreaterThan(1.2);
    expect(dd).toBeLessThan(3.5);
  });

  it('is picked deterministically (the same city, the same pick inputs, the same club)', () => {
    const again = new City(1);
    expect(again.club).toEqual(city.club);
    const inp = { seed: 1, buildings: city.buildings, located: new Set(city.locations.map((l) => l.building)), avoid: new Set<number>(), onOpenStreet: () => true };
    expect(pickStripClub(inp)).toEqual(pickStripClub(inp));
    const other = new City(7);
    expect(other.club).not.toBeNull();
    expect(other.buildings[other.club!.building].interior).toBe('club');
  });

  it('is furnished as a lounge (stage, bar shelves...), no machines, the bar off the wall with room behind it', () => {
    const i = city.club!.building;
    const looks = city.dressing(i).pieces.map((p) => p.look);
    expect(looks).toContain('stage');
    expect(looks).toContain('bottles');
    expect(looks.length).toBeGreaterThanOrEqual(15);
    expect(city.machines.filter((m) => m.building === i)).toEqual([]);
    // Every other club keeps its jukebox and arcade cabinet.
    const other = city.buildings.findIndex((b, k) => k !== i && b.interior === 'club' && b.frame.width > 6.4 && b.landmark === undefined);
    expect(city.machines.some((m) => m.building === other)).toBe(true);
    // Nothing solid where the DJ, the dancers at the poles or the VIP dance stand (the bartender stands
    // inside the bar's box, between its back bar and its counter: below).
    const sim = new Simulation(1);
    const L = sim.club.layout!;
    const solidAt = (x: number, z: number, y: number) =>
      sim.city.solids.some((s) => s.building === i && s.collide && s.kind === 'furniture' && x > s.box.minX && x < s.box.maxX && z > s.box.minZ && z < s.box.maxZ && y > s.minY && y < s.maxY);
    for (const sp of [L.dj, ...L.poleSpots, L.vipDance, ...L.rail, ...L.floor]) {
      expect(solidAt(sp.x, sp.z, sp.y + 0.5), JSON.stringify(sp)).toBe(false);
      expect(sim.city.buildingAt(sp.x, sp.z)).toBe(i);
    }
    // The dancers at the poles stand on the stage; the bar is between the bartender and the room.
    expect(L.poleSpots[0].y).toBeGreaterThan(L.base + 0.3);
    expect(L.floor.length).toBeGreaterThanOrEqual(3);
    expect(L.seats.length).toBeGreaterThanOrEqual(4);
    const barMid = { x: (L.barA.x + L.barB.x) / 2, z: (L.barA.z + L.barB.z) / 2 };
    expect(dist(L.bartender.x, L.bartender.z, barMid.x, barMid.z)).toBeGreaterThan(0.8);
    expect(solidAt((L.bartender.x + barMid.x) / 2, (L.bartender.z + barMid.z) / 2, L.base + 0.8)).toBe(true);
    // The bar's box runs from the wall out past the counter front: the counter (drawn at its room side)
    // is over a metre in front of him, the back bar (drawn at its wall side) behind him.
    const bar = sim.city.solids.find((s) => s.building === i && s.kind === 'furniture' && s.color === 0xff2fa8 && s.maxY - L.base > 1.05 && s.maxY - L.base < 1.15)!;
    const f = sim.city.buildings[i].frame;
    const along = (x: number, z: number) => (x - f.ox) * f.ux + (z - f.oz) * f.uz;
    const lo = Math.min(along(bar.box.minX, bar.box.minZ), along(bar.box.maxX, bar.box.maxZ));
    const hi = Math.max(along(bar.box.minX, bar.box.minZ), along(bar.box.maxX, bar.box.maxZ));
    const bu = along(L.bartender.x, L.bartender.z);
    expect(bu - lo).toBeGreaterThan(0.3);
    expect(hi - bu).toBeGreaterThan(1.2);
    expect(hi - lo).toBeGreaterThan(1.7);
  });
});

describe('the strip club (rules)', () => {
  it('prices, hours, tips and the stage rota', () => {
    expect(clubBusy(22)).toBe(true);
    expect(clubBusy(2)).toBe(true);
    expect(clubBusy(12)).toBe(false);
    expect(coverCharge(23)).toBe(COVER_CHARGE);
    expect(coverCharge(15)).toBe(0);
    expect(clubStaffing(23).dancers).toBe(4);
    expect(clubStaffing(13).dancers).toBe(2);
    expect([0, 1, 2, 3, 9].map(tipAmount)).toEqual([TIPS[0], TIPS[1], TIPS[2], TIPS[2], TIPS[2]]);
    // Never the same dancer on both poles; everyone gets a turn.
    const seen = new Set<number>();
    for (let t = 0; t < STAGE_SET * 8; t += 7) {
      const a = onPole(t, 0, 4, 2);
      const b = onPole(t, 1, 4, 2);
      expect(a).not.toBe(b);
      seen.add(a).add(b);
      expect(onPole(t, 1, 2, 1)).toBe(-1);
    }
    expect(seen.size).toBe(4);
    // A roster of four distinct names and tops, the same for the same city.
    const r = clubRoster(1);
    expect(new Set(r.map((d) => d.name)).size).toBe(4);
    expect(new Set(r.map((d) => d.top)).size).toBe(4);
    expect(clubRoster(1)).toEqual(r);
    for (const d of r) expect(d.price).toBeGreaterThanOrEqual(100);
    // Drinks make you tipsy; it wears off; one drink barely shows.
    let t = drink(drink(drink(0)));
    expect(t).toBeGreaterThan(0.8);
    expect(Math.abs(tipsySway(t, 3).roll) + Math.abs(tipsySway(t, 3).yaw)).toBeGreaterThan(0);
    expect(tipsySway(drink(0), 3)).toEqual({ yaw: 0, pitch: 0, roll: 0 });
    for (let k = 0; k < 600; k++) t = soberUp(t, 1);
    expect(t).toBe(0);
  });

  it('the dance maths: continuous round the pole, finite bones', () => {
    const o = { x: 0, z: 0, heading: 0 };
    let last = { x: 0, z: 0 };
    for (let t = 0; t < POLE_LOOP * 2; t += 1 / 60) {
      poleOrbit(t, 0, 0, o);
      const r = Math.hypot(o.x, o.z);
      expect(r).toBeGreaterThan(0.25);
      expect(r).toBeLessThan(0.6);
      if (t > 0) expect(dist(o.x, o.z, last.x, last.z)).toBeLessThan(0.08);
      last = { x: o.x, z: o.z };
    }
    expect(orbitAngle(POLE_LOOP * 2)).toBeGreaterThan(orbitAngle(POLE_LOOP));
    for (const kind of [DANCE_POLE, DANCE_SWAY, DANCE_PRIVATE]) {
      for (let t = 0; t < 20; t += 0.37) {
        const rot = new Float32Array(NBONES * 3);
        danceBones(kind, t, 0.3, rot);
        for (const v of rot) {
          expect(Number.isFinite(v)).toBe(true);
          expect(Math.abs(v)).toBeLessThan(4);
        }
      }
    }
  });
});

describe('the strip club (in the game)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('at night: the bouncer, a bartender, a DJ, four dancers on the rota and customers; by day fewer', () => {
    const sim = clubSim(NIGHT);
    expect(sim.club.bouncer).not.toBeNull();
    expect(actors(sim, 'bartender')).toHaveLength(1);
    expect(actors(sim, 'dj')).toHaveLength(1);
    expect(actors(sim, 'dancer')).toHaveLength(4);
    expect(actors(sim, 'patron').length).toBeGreaterThanOrEqual(5);
    expect(actors(sim, 'patron').some((a) => a.pose === POSE_SEAT)).toBe(true);
    // Spawned from the activity range, inside the club, out of your sight.
    const b = sim.city.club!.building;
    for (const a of sim.club.actors.values()) {
      expect(a.ped.id).toBeGreaterThanOrEqual(3_000_000);
      expect(sim.city.buildingAt(a.ped.x, a.ped.z)).toBe(b);
    }
    // Two of the dancers make it onto the poles; the other two work the floor.
    steps(sim, 60 * 20);
    const ds = actors(sim, 'dancer');
    expect(ds.filter((a) => a.pole >= 0 && a.arrived && a.pose === POSE_POLE)).toHaveLength(2);
    expect(ds.filter((a) => a.pole < 0 && a.pose === POSE_SWAY)).toHaveLength(2);
    for (const a of ds.filter((x) => x.pole >= 0)) expect(a.ped.y).toBeGreaterThan(sim.club.layout!.base + 0.3);
    // A minute later the rota has moved on: someone else is on a pole.
    const before = ds.filter((a) => a.pole >= 0).map((a) => a.idx).sort();
    steps(sim, 60 * 60);
    const after = actors(sim, 'dancer').filter((a) => a.pole >= 0).map((a) => a.idx).sort();
    expect(after).not.toEqual(before);
    // Calm the whole time: nobody wandered off.
    for (const a of sim.club.actors.values()) expect(a.calm).toBe(true);

    const day = clubSim(NOON);
    expect(actors(day, 'dancer')).toHaveLength(2);
    expect(actors(day, 'patron').length).toBeLessThanOrEqual(2);
  }, 60000);

  it('the door: cover at night (once), kept out when broke or with a gun out; free by day', () => {
    const sim = clubSim(NIGHT, 500);
    const club = sim.city.club!.building;
    walkIn(sim);
    expect(sim.city.buildingAt(sim.px, sim.pz)).toBe(club);
    expect(sim.cash).toBe(500 - COVER_CHARGE);
    // Out and back in: paid already.
    standAt(sim, sim.city.club!.doorX + Math.sin(sim.city.club!.facing) * 3, sim.city.club!.doorZ + Math.cos(sim.city.club!.facing) * 3);
    step(sim);
    walkIn(sim);
    expect(sim.cash).toBe(500 - COVER_CHARGE);

    const broke = clubSim(NIGHT, 5);
    walkIn(broke);
    expect(broke.city.buildingAt(broke.px, broke.pz)).toBe(-1);
    expect(broke.cash).toBe(5);

    const armed = clubSim(NIGHT, 500);
    armed.player.weapon = weaponIndex('pistol');
    walkIn(armed);
    expect(armed.city.buildingAt(armed.px, armed.pz)).toBe(-1);
    expect(armed.speech?.name).toMatch(/Bouncer/);
    expect(BANK.bouncerBlock.flatMap((s) => s.lines)).toContain(armed.speech!.text);

    const day = clubSim(NOON, 500);
    walkIn(day);
    expect(day.city.buildingAt(day.px, day.pz)).toBe(day.city.club!.building);
    expect(day.cash).toBe(500);
  }, 60000);

  it('tips the dancer on the pole (more each time), buys a drink (tipsy); nothing when broke', () => {
    const sim = clubSim(NIGHT, 300);
    walkIn(sim);
    steps(sim, 60 * 20);
    const L = sim.club.layout!;
    const dn = actors(sim, 'dancer').find((a) => a.pole >= 0 && a.arrived)!;
    expect(dn).toBeDefined();
    const sp = L.poleSpots[dn.pole];
    // In front of the stage, facing her.
    const fx = Math.sin(sp.facing);
    const fz = Math.cos(sp.facing);
    standAt(sim, sp.x + fx * 1.6, sp.z + fz * 1.6, sp.x, sp.z);
    step(sim);
    expect(sim.activityPrompt()).toMatch(/Tip/);
    const c0 = sim.cash;
    press(sim);
    expect(sim.cash).toBe(c0 - TIPS[0]);
    expect(BANK.dancerTip.flatMap((s) => s.lines)).toContain(sim.speech!.text);
    press(sim);
    expect(sim.cash).toBe(c0 - TIPS[0] - TIPS[1]);
    // The bar: a drink, a little tipsy.
    const bt = actors(sim, 'bartender')[0];
    const mid = { x: (L.barA.x + L.barB.x) / 2, z: (L.barA.z + L.barB.z) / 2 };
    const ox = mid.x - bt.ped.x;
    const oz = mid.z - bt.ped.z;
    const ol = Math.hypot(ox, oz);
    standAt(sim, mid.x + (ox / ol) * 0.6, mid.z + (oz / ol) * 0.6, bt.ped.x, bt.ped.z);
    step(sim);
    expect(sim.activityPrompt()).toMatch(/drink/);
    const c1 = sim.cash;
    press(sim);
    expect(sim.cash).toBe(c1 - DRINK_PRICE);
    expect(sim.club.tipsy).toBeGreaterThan(0.2);
    // Broke: nothing happens.
    sim.cash = 3;
    press(sim);
    expect(sim.cash).toBe(3);
    standAt(sim, sp.x + fx * 1.6, sp.z + fz * 1.6, sp.x, sp.z);
    step(sim);
    press(sim);
    expect(sim.cash).toBe(3);
  }, 60000);

  it('a private dance: paid, sat on the VIP sofa, she dances, it ends and you are free; E stops it early; broke: nothing', () => {
    const sim = clubSim(NIGHT, 1000);
    walkIn(sim);
    steps(sim, 60 * 20);
    const dn = actors(sim, 'dancer').find((a) => a.pole < 0 && a.arrived && a.pose === POSE_SWAY)!;
    expect(dn).toBeDefined();
    const price = sim.club.roster[dn.idx].price;
    // Find a spot a step from her that's no nearer the stage dancers.
    const L = sim.club.layout!;
    standAt(sim, dn.ped.x + Math.sin(dn.spot.facing) * 1.2, dn.ped.z + Math.cos(dn.spot.facing) * 1.2, dn.ped.x, dn.ped.z);
    step(sim);
    expect(sim.activityPrompt()).toMatch(/Private dance/);
    const c0 = sim.cash;
    press(sim);
    expect(sim.cash).toBe(c0 - price);
    expect(sim.club.seated).toBe(true);
    expect(sim.club.view).not.toBeNull();
    // Walking keys are ignored for a moment (you're sat down), she comes over and dances.
    steps(sim, 60 * 10);
    expect(dn.arrived).toBe(true);
    expect(dist(dn.ped.x, dn.ped.z, L.vipDance.x, L.vipDance.z)).toBeLessThan(0.2);
    expect(dist(sim.px, sim.pz, L.vipSeat.x, L.vipSeat.z)).toBeLessThan(1);
    steps(sim, 60 * (PRIVATE_TIME + 2));
    expect(sim.club.seated).toBe(false);
    expect(sim.club.privateDance).toBeNull();
    // Free to walk again.
    const x0 = sim.player.x;
    const z0 = sim.player.z;
    steps(sim, 60, { moveZ: 1 });
    expect(dist(sim.player.x, sim.player.z, x0, z0)).toBeGreaterThan(0.5);

    // E stops it early (no refund); broke: nothing happens.
    steps(sim, 60 * 3);
    const d2 = actors(sim, 'dancer').find((a) => a.pole < 0 && a.arrived && a.pose === POSE_SWAY)!;
    standAt(sim, d2.ped.x + Math.sin(d2.spot.facing) * 1.2, d2.ped.z + Math.cos(d2.spot.facing) * 1.2, d2.ped.x, d2.ped.z);
    step(sim);
    const c1 = sim.cash;
    press(sim);
    expect(sim.club.seated).toBe(true);
    steps(sim, 30);
    press(sim);
    expect(sim.club.seated).toBe(false);
    expect(sim.cash).toBe(c1 - sim.club.roster[d2.idx].price);
    steps(sim, 60 * 6);
    const d3 = actors(sim, 'dancer').find((a) => a.pole < 0 && a.arrived && a.pose === POSE_SWAY)!;
    standAt(sim, d3.ped.x + Math.sin(d3.spot.facing) * 1.2, d3.ped.z + Math.cos(d3.spot.facing) * 1.2, d3.ped.x, d3.ped.z);
    sim.cash = 50;
    step(sim);
    press(sim);
    expect(sim.club.seated).toBe(false);
    expect(sim.cash).toBe(50);
  }, 60000);

  it('trouble: a gun out by the door gets you thrown out and barred for a while', () => {
    const sim = clubSim(NIGHT, 500);
    walkIn(sim);
    sim.player.weapon = weaponIndex('pistol');
    step(sim);
    step(sim);
    const c = sim.city.club!;
    expect(sim.city.buildingAt(sim.px, sim.pz)).toBe(-1);
    expect(dist(sim.px, sim.pz, c.doorX, c.doorZ)).toBeLessThan(3);
    expect(sim.player.weapon).toBe(weaponIndex('fists'));
    expect(BANK.bouncerEject.flatMap((s) => s.lines)).toContain(sim.speech!.text);
    expect(sim.club.bannedUntil).toBeGreaterThan(sim.time + BAN_TIME - 5);
    // Barred: kept out at the door.
    steps(sim, 60);
    walkIn(sim);
    expect(sim.city.buildingAt(sim.px, sim.pz)).toBe(-1);
  }, 60000);

  it('T talks to the bouncer, the dancers, the bartender, the DJ and the customers in their own lines', () => {
    const sim = clubSim(NIGHT, 500);
    const p = sim.club.bouncer!;
    const c = sim.city.club!;
    standAt(sim, p.x + Math.sin(c.facing) * 1.4, p.z + Math.cos(c.facing) * 1.4, p.x, p.z);
    sim.player.y = p.y;
    step(sim);
    step(sim, { talk: true });
    expect(BANK.bouncerTalk.flatMap((s) => s.lines)).toContain(sim.speech!.text);
    walkIn(sim);
    steps(sim, 60 * 20);
    const keys: Record<string, keyof typeof BANK> = { dancer: 'dancerTalk', bartender: 'bartenderTalk', dj: 'djTalk', patron: 'clubPatronTalk' };
    for (const role of ['dancer', 'bartender', 'dj', 'patron'] as const) {
      const a = actors(sim, role)[0];
      expect(sim.club.talk(a.ped), role).toBe(true);
      expect(BANK[keys[role]].flatMap((s) => s.lines), role).toContain(sim.speech!.text);
      sim.speech = null;
      steps(sim, 60 * 4);
    }
  }, 60000);

  it('a regular: the same dancer often enough and she texts you; her tip-off points at a heist target', () => {
    const sim = clubSim(NIGHT, 5000);
    walkIn(sim);
    steps(sim, 60 * 20);
    const dn = actors(sim, 'dancer')[0];
    for (let k = 0; k < REGULAR_AT; k++) {
      dn.tips = 0;
      sim.club.tip(dn);
    }
    expect(sim.club.contact).toBe(dn.idx);
    expect(sim.contactRows().some((r) => r.tag === 'THE BARE MINIMUM')).toBe(true);
    sim.club.nextTip = sim.time;
    step(sim);
    expect(sim.club.tipOff).toBeGreaterThanOrEqual(0);
    const row = sim.contactRows().find((r) => r.tag === 'THE BARE MINIMUM')!;
    expect(row.action).toBe(`mark:heist:${sim.club.tipOff}`);
    // Saved and loaded.
    const again = new Simulation(1);
    again.club.load(JSON.parse(JSON.stringify(sim.club.save())));
    expect(again.club.contact).toBe(dn.idx);
  }, 60000);

  it('never uses Math.random, and the same seed plays out the same', () => {
    const spy = vi.spyOn(Math, 'random');
    const run = () => {
      const sim = clubSim(NIGHT, 1000);
      walkIn(sim);
      steps(sim, 60 * 30);
      return [sim.cash, ...[...sim.club.actors.values()].map((a) => `${a.role}:${a.idx}:${a.ped.x.toFixed(3)},${a.ped.z.toFixed(3)}:${a.pose}:${a.pole}`)];
    };
    const a = run();
    const b = run();
    expect(a).toEqual(b);
    expect(spy).not.toHaveBeenCalled();
  }, 60000);
});
