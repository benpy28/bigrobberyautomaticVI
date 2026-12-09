/**
 * A stolen tank on a rampage climbs past the four stars the theft gives (wanted.ts RAMPAGE_CRIMES),
 * while an ordinary car chase still can't get past four. Fairness holds: only what the police get
 * to know counts.
 */
import { describe, expect, it } from 'vitest';
import { CHASE_STAR_CAP, RAMPAGE_HEAT_MULT, STAR_THRESHOLDS, WantedSystem } from '../src/systems/wanted';
import { DetectionSystem } from '../src/systems/detection';
import { Simulation, TANK_SIGHT_SCALE } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { CAR_SIGHT } from '../src/ai/police';
import { runTankRampage } from './helpers/tankBot';

const DT = 1 / 60;

/** Seconds of play: `every` s a crime is reported, police watching (or not) all along. */
function play(w: WantedSystem, seconds: number, every: number, crime: Parameters<WantedSystem['commit']>[0], rampage: boolean, seen = true): number[] {
  const at: number[] = [];
  let next = every;
  for (let t = 0; t < seconds; t += 0.1) {
    const before = w.stars;
    if (t >= next) {
      w.commit(crime, rampage);
      next += every;
    }
    w.update(0.1, seen);
    if (w.stars > before) at[w.stars] = t;
  }
  return at;
}

describe('wanted: a tank rampage', () => {
  it('from the four stars of the theft, a wrecked car every 6 s is five stars within a minute and six with more', () => {
    const w = new WantedSystem();
    w.setMinimum(4);
    const at = play(w, 150, 6, 'vehicleDestroyed', true);
    expect(at[5]).toBeLessThan(60);
    expect(at[6]).toBeDefined();
    // 650 -> 1200 heat at 45 a wreck is 13 more wrecks: about two minutes of it in all (~126 s).
    expect(at[6]).toBeLessThan(130);
  });

  it('the same wrecks from an ordinary car only climb slowly (no rampage multiplier)', () => {
    const w = new WantedSystem();
    w.setMinimum(4);
    const at = play(w, 60, 6, 'vehicleDestroyed', false);
    // 450 heat to find at 18 a wreck: 25 wrecks, more than two minutes of it.
    expect(at[5]).toBeUndefined();
  });

  it('an ordinary car chase still never gets past four stars, however long it runs', () => {
    for (const c of ['policeRammed', 'gunfire', 'stolenVehicle', 'recklessCollision'] as const) {
      const w = new WantedSystem();
      w.setMinimum(3);
      // A tank's flag on a chase crime changes nothing either: only destruction escalates.
      play(w, 400, 2, c, c === 'gunfire');
      expect(w.stars).toBe(CHASE_STAR_CAP);
      expect(w.heat).toBeLessThan(STAR_THRESHOLDS[CHASE_STAR_CAP + 1]);
    }
  });

  it('the multiplier is only on destruction', () => {
    const a = new WantedSystem();
    const b = new WantedSystem();
    a.commit('pedKilled', true);
    b.commit('pedKilled', false);
    expect(a.heat).toBeCloseTo(b.heat * RAMPAGE_HEAT_MULT);
    const c = new WantedSystem();
    c.commit('assault', true);
    expect(c.heat).toBe(new WantedSystem().heat + 10);
  });
});

describe('detection: the rampage flag travels with the incident', () => {
  it('a reported tank wreck carries it; an unwitnessed one reports nothing', () => {
    const d = new DetectionSystem(() => 0.5);
    const seen = d.register('vehicleDestroyed', 0, 0, 0, { policeSaw: true, cameras: [], peds: [] }, 7, true);
    expect(seen?.incidents[0].rampage).toBe(true);
    const unseen = d.register('vehicleDestroyed', 0, 0, 1, { policeSaw: false, cameras: [], peds: [] }, 7, true);
    expect(unseen).toBeNull();
    const q = { pedSeesPlayer: () => -1, pedAlive: () => true, pedIntimidated: () => false, cameraAlive: () => true };
    for (let i = 0; i < 600; i++) expect(d.update(0.1, q).length).toBe(0);
  });
});

describe('in the game', () => {
  it('a tank is seen from further off than a car', () => {
    const sim = new Simulation(41);
    const tank = sim.vehicles.find((v) => v.spec.kind === 'tank')!;
    const pu = sim as unknown as { policeCarSees(u: unknown, v: unknown): boolean };
    // A police car facing the player, beyond ordinary car sight but within a tank's.
    const d = CAR_SIGHT * (1 + TANK_SIGHT_SCALE) / 2;
    tank.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: tank.id, timer: 0, jacking: false };
    sim.player.x = tank.x;
    sim.player.z = tank.z;
    // Out on the open ground south of the base: nothing in between.
    const cx = tank.x;
    const cz = tank.z - d;
    const cop = { x: cx, y: sim.city.groundHeight(cx, cz), z: cz, heading: 0, alive: true };
    const u = { crewOut: false };
    const clear = sim.clearShot(cx, cop.y + 1.4, cz, tank.x, sim.player.y + 1.2, tank.z);
    expect(pu.policeCarSees(u, cop)).toBe(clear);
    sim.mode = { mode: 'onFoot', vehicleId: null, timer: 0, jacking: false };
    expect(pu.policeCarSees(u, cop)).toBe(false);
  });

  it('police who see a tank wreck a car report it at once, with the rampage weight', () => {
    const sim = new Simulation(41);
    const tank = sim.vehicles.find((v) => v.spec.kind === 'tank')!;
    tank.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: tank.id, timer: 0, jacking: false };
    sim.wanted.setMinimum(4);
    // A police car parked right beside the tank, looking at it.
    const cop = sim.spawnVehicle('cruiser', tank.x + 10, tank.z, -Math.PI / 2);
    cop.driver = 'police';
    sim.step(emptyInput(), DT);
    const h0 = sim.wanted.heat;
    sim.crime('vehicleDestroyed', tank.x, tank.z);
    // (When nobody's watching it waits for a witness; here the garrison and patrol see it.)
    expect(sim.wanted.heat - h0).toBeGreaterThan(18 * 1.5);
  });

  it(
    'a seeded rampage (a shell every 7 s) reaches five stars within about a minute of the theft, six later',
    () => {
      const r = runTankRampage(41, 110, { fireGap: 7 });
      // Before the fix this seed sat at four stars for 76 s and never reached six in 150 s.
      expect(r.at5).toBeGreaterThan(0);
      expect(r.at5).toBeLessThan(65);
      expect(r.at6).toBeGreaterThan(r.at5);
    },
    600_000,
  );
});
