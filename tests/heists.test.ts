import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { Rng } from '../src/core/rng';
import { forward } from '../src/core/math';
import { weaponIndex } from '../src/player/player';
import {
  CASE_TIME, casingRate, GUARDS, heistPlan, HEIST_KINDS, JEWEL_PIECES, parseHeistSave, pickHeists, PREP_PRICE, rollTake, SAFE_TIME, safeTool, TAKE,
} from '../src/systems/heists';
import { BANK_JOB_HEAT } from '../src/systems/wanted';
import { countOf } from '../src/systems/inventory';
import type { HeistTarget } from '../src/systems/heists';

const DT = 1 / 60;
const step = (sim: Simulation, f: Partial<InputFrame> = {}) => sim.step({ ...emptyInput(), ...f }, DT);
const secs = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < s * 60; i++) step(sim, f);
};

function freshSim(seed = 41) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  sim.streetEvents.timer = 1e9;
  sim.clock = 0.5;
  return sim;
}

/** Just outside the front door. */
function atDoor(sim: Simulation, t: HeistTarget, out = 3) {
  const b = sim.city.buildings[t.building];
  const f = forward(b.door.facing);
  sim.player.x = b.door.x + f.x * out;
  sim.player.z = b.door.z + f.z * out;
  sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
  sim.player.heading = b.door.facing;
}

/** At the safe, inside. */
function atSafe(sim: Simulation, t: HeistTarget) {
  sim.player.x = t.safeX;
  sim.player.z = t.safeZ;
  sim.player.y = sim.city.buildings[t.building].base;
}

const guardsOf = (sim: Simulation, i: number) => sim.heists.guards[i].map((id) => sim.peds.find((p) => p.id === id)!).filter(Boolean);
const idx = (sim: Simulation, kind: string) => sim.heists.targets.findIndex((t) => t.kind === kind);

describe('heists (pure)', () => {
  const sim = new Simulation(41);
  const avoid = new Set([...sim.contracts.dens.map((d) => d.building), ...sim.chop.shops.map((c) => c.building)]);
  const targets = pickHeists(sim.city, avoid);

  it('three targets in existing buildings (no shop, den or chop shop), the safe inside', () => {
    expect(targets.map((t) => t.kind)).toEqual(HEIST_KINDS);
    const shops = new Set(sim.city.locations.map((l) => sim.city.buildings.indexOf(l.building)));
    for (const t of targets) {
      expect(shops.has(t.building)).toBe(false);
      expect(avoid.has(t.building)).toBe(false);
      expect(sim.city.buildingAt(t.safeX, t.safeZ)).toBe(t.building);
    }
    expect(new Set(targets.map((t) => t.building)).size).toBe(3);
    expect(pickHeists(sim.city, avoid)).toEqual(targets);
  });

  it('casing: only unwanted, on foot, gun away, near, and not watched round the safe', () => {
    expect(casingRate(true, true, 0, false, false)).toBeCloseTo(1 / CASE_TIME);
    expect(casingRate(false, true, 0, false, false)).toBe(0);
    expect(casingRate(true, false, 0, false, false)).toBe(0);
    expect(casingRate(true, true, 1, false, false)).toBe(0);
    expect(casingRate(true, true, 0, true, false)).toBe(0);
    expect(casingRate(true, true, 0, false, true)).toBe(0);
  });

  it('prep makes it easier: casing thins the guards and keeps the alarm quiet; a tool opens the safe faster', () => {
    expect(heistPlan(true, 'drill')).toEqual({ guards: GUARDS.cased, alarmAtOnce: false, safe: 'drill', seconds: SAFE_TIME.drill });
    expect(heistPlan(false, 'none').guards).toBeGreaterThan(GUARDS.cased);
    expect(heistPlan(false, 'none').alarmAtOnce).toBe(true);
    expect(SAFE_TIME.thermal).toBeLessThan(SAFE_TIME.drill);
    expect(SAFE_TIME.drill).toBeLessThan(SAFE_TIME.none);
    expect(safeTool(true, true)).toBe('thermal');
    expect(safeTool(false, true)).toBe('drill');
    expect(safeTool(false, false)).toBe('none');
    const rng = new Rng(2);
    for (const k of HEIST_KINDS) {
      const x = rollTake(k, rng);
      expect(x).toBeGreaterThanOrEqual(TAKE[k][0]);
      expect(x).toBeLessThanOrEqual(TAKE[k][1]);
    }
  });

  it('a save survives junk', () => {
    expect(parseHeistSave(null)).toEqual({ cased: [], again: {}, casing: {}, getaway: null });
    expect(parseHeistSave({ cased: ['jewel', 'bank', 3], again: { depot: 60, x: 1, club: NaN }, casing: { club: 0.5 }, getaway: 'nope' }))
      .toEqual({ cased: ['jewel'], again: { depot: 60 }, casing: { club: 0.5 }, getaway: null });
  });
});

describe('heists in the game', () => {
  it('casing by the door works the place out, opens the plan and thins the shift', () => {
    const sim = freshSim();
    const i = idx(sim, 'jewel');
    const t = sim.heists.targets[i];
    atDoor(sim, t, 10);
    step(sim);
    expect(guardsOf(sim, i).length).toBe(GUARDS.blind);
    expect(sim.planRows()[i].tag).toBe('TARGET');
    // Looking out at the street (the guards inside are out of your sight when the shift thins).
    const away = { cameraYaw: sim.city.buildings[t.building].door.facing };
    secs(sim, 3, away);
    expect(sim.objectiveLine()).toMatch(/Casing Marlowe/);
    secs(sim, CASE_TIME, away);
    expect(sim.heists.cased.has('jewel')).toBe(true);
    expect(sim.planRows()[i].tag).toBe('PLAN · CASED');
    expect(guardsOf(sim, i).length).toBe(GUARDS.cased);
    expect(sim.wanted.stars).toBe(0);
  }, 60000);

  it('a gun out where a guard can see it: no casing, and the guards turn on you', () => {
    const sim = freshSim();
    const i = idx(sim, 'jewel');
    const t = sim.heists.targets[i];
    atDoor(sim, t);
    step(sim);
    sim.heists.casing.clear();
    sim.player.weapon = weaponIndex('pistol');
    sim.player.x = t.safeX + (sim.city.buildings[t.building].door.x - t.safeX) * 0.6;
    sim.player.z = t.safeZ + (sim.city.buildings[t.building].door.z - t.safeZ) * 0.6;
    sim.player.y = sim.city.buildings[t.building].base;
    secs(sim, 1);
    expect(sim.heists.casing.get('jewel') ?? 0).toBe(0);
    expect(sim.heists.alert[i]).toBe(true);
  }, 60000);

  it('wanted, nothing counts', () => {
    const sim = freshSim();
    const t = sim.heists.targets[0];
    atDoor(sim, t);
    sim.wanted.setMinimum(1);
    secs(sim, 3);
    expect(sim.heists.casing.get(t.kind) ?? 0).toBe(0);
  }, 60000);

  it('the prepped job: cased, a drill, the guard dealt with unseen: hot cash, no stars, and it settles', () => {
    const sim = freshSim();
    const i = idx(sim, 'jewel');
    const t = sim.heists.targets[i];
    atDoor(sim, t);
    step(sim);
    sim.heists.cased.add('jewel');
    // Buy the drill from the phone.
    sim.cash = 5000;
    step(sim, { action: { type: 'service', id: 'act:buy:drill' } });
    expect(countOf(sim.player.pack, 'drill')).toBe(1);
    expect(sim.cash).toBe(5000 - PREP_PRICE.drill);
    // The guard's gone (taken out of the picture: nobody left inside to see).
    for (const g of guardsOf(sim, i)) sim.removePed(g);
    sim.peds = sim.peds.filter((p) => sim.city.buildingAt(p.x, p.z) !== t.building);
    atSafe(sim, t);
    step(sim);
    expect(sim.activityPrompt()).toMatch(/drill the safe/);
    const cash = sim.cash;
    secs(sim, SAFE_TIME.drill + 0.5, { rob: true });
    expect(sim.hotCash.amount).toBeGreaterThanOrEqual(TAKE.jewel[0]);
    expect(countOf(sim.player.pack, 'jewellery')).toBe(JEWEL_PIECES);
    expect(sim.goodsHot('jewellery')).toBe(true);
    expect(countOf(sim.player.pack, 'drill')).toBe(1); // kept
    // Done: laying low, the safe's shut to you for a while.
    expect(sim.heists.prompt()).toBeNull();
    expect(sim.planRows()[i].tag).toBe('LAYING LOW');
    secs(sim, 16);
    expect(sim.wanted.stars).toBe(0);
    expect(sim.hotCash.amount).toBe(0);
    expect(sim.cash).toBeGreaterThanOrEqual(cash + TAKE.jewel[0]);
  }, 60000);

  it('going in blind: the alarm goes at once (bank-job stars), more guards turn on you; the take is hot', () => {
    const sim = freshSim();
    const i = idx(sim, 'depot');
    const t = sim.heists.targets[i];
    atDoor(sim, t);
    step(sim);
    const guards = guardsOf(sim, i);
    expect(guards.length).toBe(GUARDS.blind);
    sim.receiveItem('thermal', 1);
    atSafe(sim, t);
    step(sim);
    expect(sim.activityPrompt()).toMatch(/thermal/);
    step(sim, { rob: true });
    expect(sim.heists.alert[i]).toBe(true);
    expect(guards.filter((g) => g.alive).every((g) => g.mode === 'fight')).toBe(true);
    // Out of the fight for the test: the guards stand down.
    for (const g of guards) sim.removePed(g);
    sim.heists.guards[i] = [];
    secs(sim, SAFE_TIME.thermal + 0.2, { rob: true });
    expect(countOf(sim.player.pack, 'thermal')).toBe(0);
    expect(sim.hotCash.amount).toBeGreaterThanOrEqual(TAKE.depot[0]);
    secs(sim, 2.5);
    expect(sim.wanted.stars).toBe(2);
    expect(sim.wanted.heat).toBeGreaterThanOrEqual(BANK_JOB_HEAT - 1);
  }, 60000);

  it('no tool: the safe is locked and takes a long time', () => {
    const sim = freshSim();
    const i = idx(sim, 'club');
    const t = sim.heists.targets[i];
    atDoor(sim, t);
    step(sim);
    for (const g of guardsOf(sim, i)) sim.removePed(g);
    sim.heists.guards[i] = [];
    atSafe(sim, t);
    secs(sim, SAFE_TIME.drill, { rob: true });
    expect(sim.hotCash.amount).toBe(0);
    expect(sim.heists.job?.tool).toBe('none');
    secs(sim, SAFE_TIME.none - SAFE_TIME.drill + 0.5, { rob: true });
    expect(sim.hotCash.amount).toBeGreaterThanOrEqual(TAKE.club[0]);
  }, 60000);

  it('the getaway car waits at a kerb near the target, keys in', () => {
    const sim = freshSim();
    const t = sim.heists.targets[0];
    sim.heists.cased.add(t.kind);
    sim.cash = 1000;
    step(sim, { action: { type: 'service', id: `act:getaway:${t.kind}` } });
    expect(sim.cash).toBe(1000 - PREP_PRICE.getaway);
    expect(sim.heists.getaway).toBe(t.kind);
    atDoor(sim, t);
    sim.player.heading = sim.city.buildings[t.building].door.facing + Math.PI;
    for (let k = 0; k < 10 && sim.heists.getawayCar < 0; k++) step(sim, { cameraYaw: sim.player.heading });
    const v = sim.vehicleById(sim.heists.getawayCar)!;
    expect(v).not.toBeNull();
    expect(sim.keyed.has(v.id)).toBe(true);
    expect(Math.hypot(v.x - t.doorX, v.z - t.doorZ)).toBeLessThan(95);
  }, 60000);

  it('casing, cooldowns and the getaway survive a save', () => {
    const sim = freshSim();
    sim.heists.cased.add('club');
    sim.heists.casing.set('jewel', 0.4);
    sim.heists.again.set('depot', sim.time + 500);
    sim.heists.getaway = 'club';
    const b = freshSim();
    b.importSave(JSON.parse(JSON.stringify(sim.exportSave())));
    expect([...b.heists.cased]).toEqual(['club']);
    expect(b.heists.casing.get('jewel')).toBeCloseTo(0.4);
    expect(b.heists.ready('depot')).toBe(false);
    expect(b.heists.getaway).toBe('club');
  }, 60000);
});
