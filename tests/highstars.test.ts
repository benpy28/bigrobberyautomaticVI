import { describe, expect, it } from 'vitest';
import { BLOCK_HOLD, BLOCK_REJOIN_BEHIND, ROADBLOCK_DELAY, Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { Rng } from '../src/core/rng';
import { City } from '../src/world/city';
import { createPoliceUnit } from '../src/ai/police';
import { FAST_AREA_STARS, searchAreaRadius, searchFocus } from '../src/ai/search';
import { createHelicopter, HELI_CRUISE_Y, HELI_SPOT_STARS, stepHelicopter } from '../src/ai/heli';
import type { AiContext } from '../src/ai/context';
import type { VehicleState } from '../src/vehicle/vehicle';
import { cooldownFor, OUTSIDE_AREA_HIGH_STARS, OUTSIDE_AREA_RATE, OUTSIDE_AREA_RATE_HIGH, WantedSystem } from '../src/systems/wanted';

/**
 * High-star police are a threat you can't just outrun (tests/highstar.measure.test.ts measures the
 * whole thing with the chase bot): roadblocks on the street ahead of a fast car, set up by units already
 * out, passed blocks rejoin the hunt, the search area keeps up with a fast car, and the helicopter picks
 * out a car racing along in the open.
 */
const DT = 1 / 60;

/** You in a sedan on a north-south street, `stars`, a live fix. */
function avenueScene(stars: number): { sim: Simulation; mine: VehicleState; x: number } {
  const sim = new Simulation(21);
  const road = sim.city.roadsX[18];
  const x = road.c - road.lane;
  const mine = sim.spawnVehicle('sedan', x, sim.city.roadsZ[3].c + 20, 0);
  mine.driver = 'player';
  sim.mode = { mode: 'driving', vehicleId: mine.id, timer: 0, jacking: false };
  sim.wanted.setMinimum(stars);
  return { sim, mine, x };
}

/** Racing up the street (velocity held), the police keeping a live fix. */
function race(sim: Simulation, mine: VehicleState, x: number, seconds: number, each?: () => boolean): void {
  for (let i = 0; i < 60 * seconds; i++) {
    sim.player.health = 100;
    mine.health = mine.spec.maxHealth;
    mine.x = x;
    mine.vx = 0;
    mine.vz = 25;
    mine.heading = 0;
    sim.liveFix = true;
    sim.wanted.unseenTime = 0;
    if (mine.z > sim.city.roadsZ[20].c) mine.z = sim.city.roadsZ[3].c + 20;
    sim.step(emptyInput(), DT);
    if (each?.()) return;
  }
}

describe('roadblocks ahead of a fast car', () => {
  it('a 4-star getaway up the street gets a roadblock on that street ahead of it, soon after the delay', () => {
    const { sim, mine, x } = avenueScene(4);
    let found: { x: number; z: number; carZ: number; t: number } | null = null;
    let t = 0;
    race(sim, mine, x, ROADBLOCK_DELAY + 20, () => {
      t += DT;
      for (const u of sim.police.values()) {
        if (u.roadblockAt && u.blockKind === 'roadblock' && !found) found = { ...u.roadblockAt, carZ: mine.z, t };
      }
      return !!found;
    });
    expect(found).not.toBeNull();
    const f = found!;
    expect(f.t).toBeGreaterThanOrEqual(ROADBLOCK_DELAY - 1);
    // On your street, ahead of you.
    expect(Math.abs(f.x - x)).toBeLessThan(15);
    expect(f.z).toBeGreaterThan(f.carZ + 60);
  }, 120_000);

  it('units already out (well up the street) are re-tasked to it rather than waiting for station cars', () => {
    const { sim, mine, x } = avenueScene(4);
    const g = sim.city.traffic;
    const cop = sim.spawnVehicle('cruiser', x + 400, mine.z, 0);
    cop.driver = 'police';
    const u = createPoliceUnit(cop.id, 'search', g.nearest(cop.x, cop.z), g.neighbours(g.nearest(cop.x, cop.z))[0], 1);
    sim.police.set(cop.id, u);
    let t = 0;
    let spot: { x: number; z: number } | null = null;
    const before = new Set<number>();
    let blockers: number[] = [];
    race(sim, mine, x, ROADBLOCK_DELAY + 15, () => {
      t += DT;
      blockers = [...sim.police.values()].filter((q) => q.blockKind === 'roadblock').map((q) => q.vehicleId);
      if (blockers.length) return true;
      // Just before the roadblock is due: one is at a junction well up the street (out of your sight).
      if (t > ROADBLOCK_DELAY - 2 && !spot) {
        const n = g.nodes[g.nearest(x, mine.z + 420)];
        spot = { x: n.x, z: n.z };
      }
      if (spot) {
        cop.x = spot.x;
        cop.z = spot.z;
        cop.vx = cop.vz = 0;
      }
      before.clear();
      for (const id of sim.police.keys()) before.add(id);
      return false;
    });
    expect(blockers.length).toBeGreaterThan(0);
    // At least one of them was already out on the streets.
    expect(blockers.some((id) => before.has(id))).toBe(true);
  }, 120_000);

  it('a roadblock you have got past rejoins the hunt', () => {
    const { sim, mine, x } = avenueScene(4);
    // A block parked behind you on your street.
    const g = sim.city.traffic;
    const behind = g.nodes[g.nearest(x, mine.z - BLOCK_REJOIN_BEHIND - 60)];
    const cop = sim.spawnVehicle('cruiser', behind.x + 30, behind.z, Math.PI / 2);
    cop.driver = 'police';
    const u = createPoliceUnit(cop.id, 'roadblock', behind.id, g.neighbours(behind.id)[0], 1);
    sim.police.set(cop.id, u);
    race(sim, mine, x, 2);
    expect(u.mode).not.toBe('roadblock');
    expect(['pursue', 'search']).toContain(u.mode);
  });

  it(`a block nobody has come near for ${BLOCK_HOLD} s (no fix) goes back to searching`, () => {
    const sim = new Simulation(21);
    sim.wanted.setMinimum(4);
    const g = sim.city.traffic;
    const n = g.nodes[g.nearest(sim.px + 200, sim.pz)];
    const cop = sim.spawnVehicle('cruiser', n.x, n.z, Math.PI / 2);
    cop.driver = 'police';
    const u = createPoliceUnit(cop.id, 'roadblock', n.id, g.neighbours(n.id)[0], 1);
    u.blockSince = sim.time;
    sim.police.set(cop.id, u);
    for (let i = 0; i < 60 * (BLOCK_HOLD - 5); i++) {
      sim.player.health = 100;
      sim.wanted.unseenTime = 0;
      sim.step(emptyInput(), DT);
    }
    expect(u.mode).toBe('roadblock');
    for (let i = 0; i < 60 * 10; i++) {
      sim.player.health = 100;
      sim.wanted.unseenTime = 0;
      sim.step(emptyInput(), DT);
    }
    expect(u.mode).toBe('search');
  }, 120_000);

  it('no roadblocks below 3 stars', () => {
    const { sim, mine, x } = avenueScene(2);
    let any = false;
    race(sim, mine, x, 40, () => (any = [...sim.police.values()].some((u) => u.roadblockAt || u.mode === 'roadblock')));
    expect(any).toBe(false);
  }, 120_000);
});

describe('the search keeps up with a fast car', () => {
  it('from 3 stars the area grows with the speed you were doing when they lost you', () => {
    expect(searchFocus(FAST_AREA_STARS, 20, 30)).toBeGreaterThan(searchFocus(FAST_AREA_STARS, 20, 0) + 150);
    // Below 3 stars, and on foot, as before.
    expect(searchFocus(2, 20, 30)).toBe(searchFocus(2, 20, 0));
    expect(searchFocus(4, 20, 3)).toBe(searchFocus(4, 20, 0));
    // Five stars: the whole city is searched, the cordon goes round the likely area.
    expect(searchAreaRadius(5, 10, 30)).toBe(750);
    expect(searchFocus(5, 10, 30)).toBeLessThan(400);
  });
});

describe('the helicopter picks out a car racing in the open', () => {
  const city = new City(1337);
  const beach = { x: (city.beach.minX + city.beach.maxX) / 2 - 8, z: -200 };
  const spotsIn = (stars: number, speed: number, driving = true): number => {
    // Searching somewhere else (the light is 250 m away): the car comes past within sight.
    const h = createHelicopter(beach.x - 60, beach.z + 100, HELI_CRUISE_Y);
    h.lightX = beach.x + 250;
    h.lightZ = beach.z + 100;
    const rng = new Rng(3);
    for (let i = 0; i < 60 * 12; i++) {
      const t = i * DT;
      const p = { x: beach.x, z: beach.z + t * speed };
      const ctx: AiContext = { city, time: t, rng, vehicles: [], peds: [], player: { x: p.x, z: p.z, vx: 0, vz: speed, heading: 0, vehicleId: driving ? 1 : null, onFoot: !driving, alive: true } };
      stepHelicopter(h, ctx, { stars, liveFix: false, knownX: beach.x + 250, knownZ: beach.z + 100, playerSpeed: speed, playerVx: 0, playerVz: speed, playerHeading: 0, driving, playerY: city.groundHeight(p.x, p.z) }, DT);
      if (h.seesPlayer) return t;
    }
    return -1;
  };
  it(`from ${HELI_SPOT_STARS} stars, without the light on it`, () => {
    const t = spotsIn(HELI_SPOT_STARS, 22);
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThan(8);
  });
  it('...but not below that, nor a car crawling along', () => {
    expect(spotsIn(HELI_SPOT_STARS - 1, 22)).toBe(-1);
    expect(spotsIn(HELI_SPOT_STARS, 4)).toBe(-1);
  });
});

describe('getting out of the search area', () => {
  const escapeTime = (stars: number): number => {
    const w = new WantedSystem();
    w.setMinimum(stars);
    let t = 0;
    while (w.stars > 0 && t < 600) {
      w.update(DT, false, true, true);
      t += DT;
    }
    return t;
  };
  it('below 3 stars still speeds the escape clock up; from 3 it no longer does', () => {
    expect(escapeTime(2)).toBeCloseTo(cooldownFor(2) / OUTSIDE_AREA_RATE, 0);
    expect(escapeTime(OUTSIDE_AREA_HIGH_STARS)).toBeCloseTo(cooldownFor(OUTSIDE_AREA_HIGH_STARS) / OUTSIDE_AREA_RATE_HIGH, 0);
    expect(OUTSIDE_AREA_RATE_HIGH).toBeLessThan(1);
  });
});
