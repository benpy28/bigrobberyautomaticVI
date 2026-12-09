import { describe, expect, it } from 'vitest';
import { BARRICADE_DELAY, Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { insideBase } from '../src/world/military';
import { dist } from '../src/core/math';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

describe('Fort Bayview', () => {
  it('a fenced base over four by two blocks with two gates, three parked tanks and three army trucks', () => {
    const sim = new Simulation(41);
    const base = sim.city.base!;
    expect(base).not.toBeNull();
    // (It was one block: 60 x 52 m inside the wire. Now the corner four by two blocks: ~290 x 122 m.)
    expect(base.yard.maxX - base.yard.minX).toBeGreaterThan(250);
    expect(base.yard.maxZ - base.yard.minZ).toBeGreaterThan(110);
    // North; the east pair either side of the rear gate; the south pair either side of the main gate;
    // the west pair either side of the breach.
    expect(base.fences.length).toBe(7);
    const tanks = sim.vehicles.filter((v) => v.spec.kind === 'tank');
    expect(tanks.length).toBe(3);
    for (const t of tanks) expect(insideBase(base, t.x, t.z)).toBe(true);
    const lorries = sim.vehicles.filter((v) => v.spec.kind === 'guard' && insideBase(base, v.x, v.z));
    expect(lorries.length).toBe(3);
    // The rear gate is open too.
    const r = base.rearGate;
    expect(sim.city.lineOfSight(r.x - 5, r.z, r.x + 5, r.z)).toBe(true);
    // The fence is solid; the gate is open.
    const g = base.gate;
    expect(sim.city.lineOfSight(g.x, g.z - 5, g.x, g.z + 5)).toBe(true);
  });

  it('hanging around inside gets you shot at; taking a tank is four stars at once', () => {
    const sim = new Simulation(41);
    const base = sim.city.base!;
    const tank = sim.vehicles.find((v) => v.spec.kind === 'tank')!;
    sim.player.x = tank.x + 3;
    sim.player.z = tank.z;
    // (Kept alive: this is about the alarm and the tank, not surviving it. Seeded runs where the
    // garrison's first rounds killed you before you reached the hatch made it a test of luck.)
    let hurt = false;
    for (let i = 0; i < 6 * 60; i++) {
      sim.step(emptyInput(), DT);
      if (sim.player.health < 100) hurt = true;
      sim.player.health = 100;
    }
    expect(sim.wanted.stars).toBeGreaterThanOrEqual(3);
    expect(hurt).toBe(true);
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 1.5);
    expect(sim.playerVehicle).toBe(tank);
    expect(sim.wanted.stars).toBeGreaterThanOrEqual(4);
    expect(insideBase(base, sim.px, sim.pz)).toBe(true);
  });

  it("the tank's main gun fires shells that explode where you aim", () => {
    const sim = new Simulation(41);
    const tank = sim.vehicles.find((v) => v.spec.kind === 'tank')!;
    tank.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: tank.id, timer: 0, jacking: false };
    const e0 = sim.counters.explosions;
    sim.step({ ...emptyInput(), firePressed: true, fire: true, cameraYaw: tank.heading, aimYaw: tank.heading, aimPitch: -0.05 }, DT);
    expect(sim.counters.explosions).toBe(e0 + 1);
    sim.step({ ...emptyInput(), firePressed: true, fire: true, cameraYaw: tank.heading }, DT);
    expect(sim.counters.explosions).toBe(e0 + 1); // reloading
  });
});

describe('the army joins the hunt', () => {
  it('at five stars a tank rolls out of the base gate', () => {
    const sim = new Simulation(41);
    const before = new Set(sim.vehicles.map((v) => v.id));
    sim.wanted.setMinimum(5);
    run(sim, 6);
    const tank = sim.vehicles.find((v) => v.spec.kind === 'tank' && !before.has(v.id));
    expect(tank).toBeTruthy();
    expect(tank!.driver).toBe('police');
  });

  it('from four stars, cars are sent to barricade junctions out of your sight', () => {
    const sim = new Simulation(21);
    sim.wanted.setMinimum(4);
    run(sim, 1);
    // Not straight away: it takes time to organise.
    expect([...sim.police.values()].filter((u) => u.roadblockAt).length).toBe(0);
    // Watch for the first barricade being sent (stay put somewhere the cops can't reach you).
    let first = -1;
    const sent: { x: number; z: number; px: number; pz: number }[] = [];
    // (A barricade car has to get out of the station first: allow for a jam out front.)
    for (let i = 0; i < Math.round((BARRICADE_DELAY + 15) / DT); i++) {
      sim.player.health = 100;
      sim.wanted.unseenTime = 0; // still wanted: no slipping away while we wait
      sim.step(emptyInput(), DT);
      for (const u of sim.police.values()) {
        if (u.roadblockAt && !sent.some((s) => s.x === u.roadblockAt!.x && s.z === u.roadblockAt!.z)) {
          sent.push({ ...u.roadblockAt, px: sim.px, pz: sim.pz });
          if (first < 0) first = (i + 1) * DT + 1;
        }
      }
    }
    expect(sent.length).toBeGreaterThan(0);
    expect(first).toBeGreaterThanOrEqual(BARRICADE_DELAY);
    for (const s of sent) expect(dist(s.x, s.z, s.px, s.pz)).toBeGreaterThan(100);
    // (~55 s of play stepped: 29-35 s alone, over a minute with the suite running in parallel.)
  }, 180_000);
});
