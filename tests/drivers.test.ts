import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { dist, forward, right } from '../src/core/math';
import { findEnterable, JACK_DURATION, JACK_MAX_SPEED } from '../src/core/stateMachine';
import { frontSeats, jackReaction, occupantHit, rageFor, RAGE_SNAP, seatWorld } from '../src/ai/drivers';
import { createVehicle, speed } from '../src/vehicle/vehicle';
import { weaponIndex, WEAPONS } from '../src/player/player';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function quiet(seed = 12): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  for (const id of [...sim.traffic.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.traffic.clear();
  return sim;
}

/** A traffic car stopped on a core street, pointing north, with the player on foot at its driver's door. */
function stoppedCar(sim: Simulation, temper?: (t: number) => boolean) {
  const road = sim.city.roadsX[20];
  const z = sim.city.roadsZ[11].c + 25;
  let car = sim.spawnTrafficCar('sedan')!;
  for (let k = 0; k < 40 && temper && !temper(sim.temperOf(car.id)); k++) {
    sim.vehicles = sim.vehicles.filter((v) => v !== car);
    sim.traffic.delete(car.id);
    car = sim.spawnTrafficCar('sedan')!;
  }
  car.x = road.c - road.lane;
  car.z = z;
  car.heading = 0;
  car.vx = car.vz = 0;
  car.y = sim.city.groundHeight(car.x, car.z);
  const b = sim.traffic.get(car.id)!;
  b.from = sim.city.nodeAt[20][11];
  b.to = sim.city.nodeAt[20][12];
  b.next = -1;
  return car;
}

describe('people inside cars', () => {
  it('a round through the glass only hits someone if it passes their seat', () => {
    const v = createVehicle(1, 'sedan', 0, 0, 0);
    const [driver, passenger] = frontSeats(v.spec).map((s) => seatWorld(v, s));
    // Straight through the driver's window (the driver sits on the left, +X at heading 0).
    expect(occupantHit(v, [true, true], driver.x + 6, driver.y, driver.z, -1, 0, 0)).toBe(0);
    // Through the back side window: nobody there.
    expect(occupantHit(v, [true, true], driver.x + 6, driver.y, driver.z - 1.6, -1, 0, 0)).toBe(-1);
    // From the right, the passenger is first in line.
    expect(occupantHit(v, [true, true], passenger.x - 6, passenger.y, passenger.z, 1, 0, 0)).toBe(1);
    // An empty passenger seat: the round carries on into the driver.
    expect(occupantHit(v, [true, false], passenger.x - 6, passenger.y, passenger.z, 1, 0, 0)).toBe(0);
    // High over their heads through the roof glass line: nobody.
    expect(occupantHit(v, [true, true], driver.x + 6, driver.y + 0.8, driver.z, -1, 0, 0)).toBe(-1);
    // The driver sits on the left: heading 0 faces +Z, so left is +X.
    expect(driver.x).toBeGreaterThan(0);
  });

  it('shooting out an empty back window breaks the glass and hurts nobody', () => {
    const sim = quiet();
    const car = stoppedCar(sim);
    const hp = car.occupantHealth;
    sim.player.weapon = weaponIndex('pistol');
    // Aim through the rear side window from the left of the car.
    const f = forward(car.heading);
    const r = right(car.heading);
    sim.player.x = car.x - r.x * 7 - f.x * 1.6;
    sim.player.z = car.z - r.z * 7 - f.z * 1.6;
    const sh = sim as unknown as { hitscan: (s: unknown) => void };
    const shot = { ox: sim.player.x, oy: car.y + car.spec.height * 0.75, oz: sim.player.z, dx: r.x, dy: 0, dz: r.z, weapon: WEAPONS[weaponIndex('pistol')] };
    sh.hitscan(shot);
    expect(car.glass).not.toBe(0);
    expect(car.occupantHealth).toBe(hp);
    expect(car.driver).toBe('npc');
    // The same shot level with the driver's head goes through them.
    const s2 = { ...shot, ox: car.x - r.x * 7 + f.x * frontSeats(car.spec)[0].lf, oz: car.z - r.z * 7 + f.z * frontSeats(car.spec)[0].lf, oy: car.y + frontSeats(car.spec)[0].head };
    sh.hitscan(s2);
    expect(car.occupantHealth).toBeLessThan(hp);
  });

  it('you can only yank open the door of an occupied car that has (nearly) stopped', () => {
    const near = (speed: number, occupied: boolean) => findEnterable(0, 0, [{ id: 1, x: 1, z: 0, speed, occupied, alive: true }]);
    expect(near(JACK_MAX_SPEED + 1.5, true)).toBeNull();
    expect(near(JACK_MAX_SPEED - 0.5, true)).not.toBeNull();
    expect(near(JACK_MAX_SPEED + 1.5, false)).not.toBeNull(); // an empty car rolling slowly: hop in
  });

  it('drivers react in character: a gun makes most comply, hotheads fight, plenty floor it', () => {
    const tally = (temper: number, gun: boolean, canDrive = true) => {
      const t = { comply: 0, resist: 0, floor: 0 };
      for (let i = 0; i < 1000; i++) t[jackReaction(temper, gun, canDrive, (i + 0.5) / 1000)]++;
      return t;
    };
    expect(tally(0.3, true).comply).toBeGreaterThan(800);
    expect(tally(0.9, false).resist).toBeGreaterThan(350);
    expect(tally(0.3, false).floor).toBeGreaterThan(200);
    expect(tally(0.3, false, false).floor).toBe(0);
  });

  it('a carjacking takes the pull: the car is held, the driver ends up on the road, you drive off', () => {
    const sim = quiet();
    const car = stoppedCar(sim);
    const l = right(car.heading);
    sim.player.x = car.x + l.x * -2;
    sim.player.z = car.z + l.z * -2;
    sim.player.weapon = weaponIndex('pistol');
    sim.step({ ...emptyInput(), interact: true }, DT);
    expect(sim.mode.mode).toBe('entering');
    const j = (sim as unknown as { jack: { reaction: string } }).jack;
    j.reaction = 'comply';
    sim.mode.timer = JACK_DURATION - DT; // (whatever the roll was: a plain pull)
    const before = sim.peds.length;
    // Mid-pull the driver is still in the seat and the car hasn't moved.
    run(sim, 0.4);
    expect(car.driver).toBe('npc');
    expect(speed(car)).toBeLessThan(0.5);
    run(sim, 1.2);
    expect(sim.mode.mode).toBe('driving');
    expect(car.driver).toBe('player');
    expect(sim.peds.length).toBeGreaterThan(before);
  });

  it('a driver who floors it gets away and throws you clear', () => {
    const sim = quiet();
    // (A calm one: a hothead snaps at the bump and gets out to fight instead of driving off.)
    const car = stoppedCar(sim, (t) => t < 0.4);
    const l = right(car.heading);
    sim.player.x = car.x - l.x * 2;
    sim.player.z = car.z - l.z * 2;
    sim.step({ ...emptyInput(), interact: true }, DT);
    (sim as unknown as { jack: { reaction: string } }).jack.reaction = 'floor';
    sim.mode.timer = JACK_DURATION - DT;
    const z0 = car.z;
    run(sim, 2);
    expect(sim.mode.mode).toBe('onFoot');
    expect(car.driver).toBe('npc');
    expect(car.z - z0).toBeGreaterThan(4);
  });

  it('a driver who fights for the wheel takes longer to drag out, then comes at you', () => {
    const sim = quiet();
    const car = stoppedCar(sim);
    const l = right(car.heading);
    sim.player.x = car.x - l.x * 2;
    sim.player.z = car.z - l.z * 2;
    sim.step({ ...emptyInput(), interact: true }, DT);
    const jack = (sim as unknown as { jack: { reaction: string } }).jack;
    jack.reaction = 'resist';
    sim.mode.timer = JACK_DURATION - DT + 1.4;
    run(sim, 1.2);
    expect(sim.mode.mode).toBe('entering'); // still struggling
    run(sim, 1.5);
    expect(sim.mode.mode).toBe('driving');
    const fighter = sim.peds.find((p) => p.mode === 'fight' && p.fightTarget === -1);
    expect(fighter).toBeTruthy();
  });
});

describe('road rage', () => {
  it('annoyances add up faster for hotheads', () => {
    expect(rageFor('bump', 0.9)).toBeGreaterThan(rageFor('bump', 0.1) * 2);
    // A few honks don't make a calm driver snap; a long stand-off or a couple of shunts does.
    expect(rageFor('honk', 0.2) * 3).toBeLessThan(RAGE_SNAP);
    expect(rageFor('bump', 0.8, 2)).toBeGreaterThan(RAGE_SNAP);
  });

  it('block a hothead, lean on the horn: they snap, come for you, and get out to fight when you stop', () => {
    const sim = quiet();
    const them = stoppedCar(sim, (t) => t > 0.8);
    const mine = sim.spawnVehicle('sedan', them.x, them.z + 8, 0);
    mine.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: mine.id, timer: 0, jacking: false };
    sim.player.x = mine.x;
    sim.player.z = mine.z;
    let snapped = false;
    let fighter = false;
    for (let i = 0; i < 60 * 40 && !fighter; i++) {
      // Sit there, blocking them, and honk (at nothing) every second.
      sim.step({ ...emptyInput(), horn: i % 60 < 3 }, DT);
      mine.vx = mine.vz = 0;
      snapped ||= sim.rage.get(them.id)?.mode === 'chase';
      fighter = sim.peds.some((p) => p.mode === 'fight' && p.fightTarget === -1);
    }
    expect(snapped).toBe(true);
    expect(fighter).toBe(true);
    expect(them.driver).toBe('none');
  });

  it('a calm driver just shouts and honks, and never comes after you', () => {
    const sim = quiet();
    const them = stoppedCar(sim, (t) => t < 0.4);
    const mine = sim.spawnVehicle('sedan', them.x, them.z + 8, 0);
    mine.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: mine.id, timer: 0, jacking: false };
    sim.player.x = mine.x;
    sim.player.z = mine.z;
    let worst = 'calm';
    for (let i = 0; i < 60 * 40; i++) {
      sim.step(emptyInput(), DT);
      mine.vx = mine.vz = 0;
      const m = sim.rage.get(them.id)?.mode;
      if (m && m !== 'calm') worst = m;
    }
    expect(worst).not.toBe('chase');
    expect(them.driver).toBe('npc');
    expect(dist(them.x, them.z, mine.x, mine.z)).toBeGreaterThan(2);
  });
});
