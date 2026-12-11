import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { Rng } from '../src/core/rng';
import { claimCheck, contractFee, inWindow, makeContract, parseContract, pickDens, tierUnlocked } from '../src/systems/contracts';
import type { PedState } from '../src/ai/peds';

const DT = 1 / 60;
const step = (sim: Simulation, f: Partial<InputFrame> = {}) => sim.step({ ...emptyInput(), ...f }, DT);

function freshSim(seed = 41) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

/** Stand in front of a den's handler, facing them (the handler is put there once you're near). */
function atHandler(sim: Simulation, d: number): PedState {
  const den = sim.contracts.dens[d];
  const f = { x: Math.sin(den.facing), z: Math.cos(den.facing) };
  sim.player.x = den.x + f.x * 1.4;
  sim.player.z = den.z + f.z * 1.4;
  sim.player.y = sim.city.buildings[den.building].base;
  sim.player.heading = Math.atan2(den.x - sim.player.x, den.z - sim.player.z);
  for (let i = 0; i < 20; i++) step(sim);
  sim.player.heading = Math.atan2(den.x - sim.player.x, den.z - sim.player.z);
  const h = sim.peds.find((p) => p.fixed && Math.hypot(p.x - den.x, p.z - den.z) < 0.5);
  expect(h).toBeDefined();
  step(sim);
  expect(sim.talkTarget).toBe(h);
  return h!;
}

function take(sim: Simulation, d: number) {
  atHandler(sim, d);
  step(sim, { talk: true });
  expect(sim.speech?.text).toMatch(/Press T/);
  step(sim, { talk: true });
  expect(sim.contracts.contract).not.toBeNull();
  return sim.contracts.contract!;
}

/** Wait somewhere ~120 m from the target's area, looking away, until they're put in the world. */
function waitForTarget(sim: Simulation): void {
  const c = sim.contracts.contract!;
  sim.clock = ((c.from + 1) % 24) / 24;
  sim.player.x = c.areaX + 110;
  sim.player.z = c.areaZ;
  for (let i = 0; i < 60 * 4 && sim.contracts.targetPos() === null; i++) step(sim, { cameraYaw: Math.PI / 2 });
  expect(sim.contracts.targetPos()).not.toBeNull();
}

describe('contracts (pure)', () => {
  const sim = new Simulation(41);
  it('three dens in three districts, none of them a shop', () => {
    const dens = pickDens(sim.city);
    expect(dens.length).toBe(3);
    expect(new Set(dens.map((d) => d.district)).size).toBe(3);
    const shops = new Set(sim.city.locations.map((l) => sim.city.buildings.indexOf(l.building)));
    for (const d of dens) expect(shops.has(d.building)).toBe(false);
    expect(dens.map((d) => d.tier)).toEqual([1, 2, 3]);
    // Same city, same dens.
    expect(pickDens(sim.city)).toEqual(dens);
  });

  it('a contract: some way off, a schedule, pay by tier', () => {
    const dens = pickDens(sim.city);
    for (const d of dens) {
      const c = makeContract(1, d, 0, sim.city, new Rng(9), { x: d.x, z: d.z });
      const far = Math.hypot(c.areaX - d.x, c.areaZ - d.z);
      expect(far).toBeGreaterThan(240);
      expect(c.tier).toBe(d.tier);
      expect(c.pay).toBeGreaterThan(d.tier === 1 ? 2000 : d.tier === 2 ? 6000 : 15000);
      expect(parseContract(JSON.parse(JSON.stringify(c)))).toEqual({ ...c, accident: false });
    }
    expect(parseContract({ id: 'x' })).toBeNull();
  });

  it('hours wrap past midnight', () => {
    expect(inWindow({ from: 18, to: 6 }, 23)).toBe(true);
    expect(inWindow({ from: 18, to: 6 }, 3)).toBe(true);
    expect(inWindow({ from: 18, to: 6 }, 12)).toBe(false);
    expect(inWindow({ from: 8, to: 20 }, 12)).toBe(true);
    expect(inWindow({ from: 8, to: 20 }, 20)).toBe(false);
  });

  it('paid only at the same den, the target dead, no stars', () => {
    const c = makeContract(1, pickDens(sim.city)[0], 0, sim.city, new Rng(3), { x: 0, z: 0 });
    expect(claimCheck(c, 0, 0)).toBe('notDone');
    c.done = true;
    expect(claimCheck(c, 1, 0)).toBe('wrongDen');
    expect(claimCheck(c, 0, 1)).toBe('wanted');
    expect(claimCheck(c, 0, 0)).toBe('paid');
    expect(contractFee(c)).toBe(c.pay);
    c.accident = true;
    expect(contractFee(c)).toBe(Math.round(c.pay * 1.5));
    expect(claimCheck(null, 0, 0)).toBe('none');
  });

  it('the higher tiers open up with work done', () => {
    expect(tierUnlocked(1, 0)).toBe(true);
    expect(tierUnlocked(2, 0)).toBe(false);
    expect(tierUnlocked(2, 1)).toBe(true);
    expect(tierUnlocked(3, 1)).toBe(false);
    expect(tierUnlocked(3, 2)).toBe(true);
  });
});

describe('contracts in the game', () => {
  it('tier 1: take it at the den, the target is put in his area out of sight, killing him is done, paid back at the same den at 0 stars', () => {
    const sim = freshSim();
    const c = take(sim, 0);
    expect(sim.objectiveLine()).toMatch(c.name);
    // No marker until you've seen him.
    expect(sim.jobMarker()).toBeNull();
    waitForTarget(sim);
    const t = sim.peds.find((p) => sim.contracts.isTarget(p.id))!;
    expect(t.health).toBe(120);
    expect(t.armed).toBe(true);
    expect(t.shirt).toBe(c.shirt);
    expect(t.id).toBeGreaterThanOrEqual(3_000_000);
    // Walk up in his view: he makes you and pulls his gun.
    sim.player.x = t.x + Math.sin(t.heading) * 5;
    sim.player.z = t.z + Math.cos(t.heading) * 5;
    sim.player.y = t.y;
    t.mode = 'idle';
    t.timer = 99;
    t.vx = t.vz = 0;
    for (let i = 0; i < 60 * 3 && (t.mode as string) !== 'fight'; i++) step(sim, { cameraYaw: Math.atan2(t.x - sim.player.x, t.z - sim.player.z) });
    expect(t.mode).toBe('fight');
    expect(c.seen).toBe(true);
    expect(sim.jobMarker()?.subtle).toBe(true);
    // A heavy head shot doesn't drop a contract target outright (plain x4 maths).
    const hit = (sim as unknown as { hitPed(p: PedState, a: number, kx: number, kz: number, part: string, side: number, lethal: boolean): void }).hitPed.bind(sim);
    hit(t, 30, 0, 0, 'head', 0, true);
    expect(t.alive).toBe(true);
    hit(t, 500, 0, 0, 'torso', 0, false);
    expect(t.alive).toBe(false);
    step(sim);
    expect(c.done).toBe(true);
    // Wanted: no pay.
    sim.wanted.setMinimum(1);
    atHandler(sim, 0);
    const cash = sim.cash;
    step(sim, { talk: true });
    expect(sim.cash).toBe(cash);
    expect(sim.contracts.contract).not.toBeNull();
    // Another den won't pay it either.
    sim.wanted.clear();
    atHandler(sim, 1);
    step(sim, { talk: true });
    expect(sim.cash).toBe(cash);
    // The same den with no stars does.
    atHandler(sim, 0);
    step(sim, { talk: true });
    expect(sim.cash).toBe(cash + c.pay);
    expect(sim.contracts.contract).toBeNull();
    expect(sim.contracts.finished).toBe(1);
  }, 60000);

  it('tier 2: three minders (a pistol, two rifles); shots nearby and they fight while he runs', () => {
    const sim = freshSim();
    sim.contracts.finished = 1;
    take(sim, 1);
    waitForTarget(sim);
    const guards = sim.contracts.guardIds.map((id) => sim.peds.find((p) => p.id === id)!);
    expect(guards.length).toBe(3);
    expect(guards.filter((g) => g.gun === 'rifle').length).toBe(2);
    expect(guards.every((g) => g.armed)).toBe(true);
    const t = sim.peds.find((p) => sim.contracts.isTarget(p.id))!;
    sim.player.x = t.x + 20;
    sim.player.z = t.z;
    sim.counters.shots++;
    for (let i = 0; i < 30; i++) step(sim);
    expect(sim.contracts.alerted).toBe(true);
    expect(guards.filter((g) => g.mode === 'fight').length).toBeGreaterThanOrEqual(2);
    expect(t.mode).toBe('flee');
  }, 60000);

  it('tier 3: a car with the politician aboard and a police escort; the escort is no crime, the passenger dead is done', () => {
    const sim = freshSim();
    sim.contracts.finished = 2;
    take(sim, 2);
    waitForTarget(sim);
    const vip = sim.vehicleById(sim.contracts.vipCar)!;
    expect(vip.id % 3).toBe(0);
    expect(sim.hasPassenger(vip)).toBe(true);
    expect(sim.contracts.escortIds.length).toBe(2);
    for (const id of sim.contracts.escortIds) expect(sim.police.get(id)?.mode).toBe('escort');
    // A while later: still escorting, no stars, nobody chasing anyone.
    for (let i = 0; i < 60 * 5; i++) step(sim, { cameraYaw: Math.PI / 2 });
    expect(sim.wanted.stars).toBe(0);
    for (const id of sim.contracts.escortIds) expect(sim.police.get(id)?.mode).toBe('escort');
    // The escort kept up with the car.
    const e = sim.vehicleById(sim.contracts.escortIds[0])!;
    expect(Math.hypot(e.x - vip.x, e.z - vip.z)).toBeLessThan(60);
    // Kill the politician through the glass: contract done.
    const hp = (sim as unknown as { hitPassenger(v: unknown, a: number, part: string, lethal: boolean): void }).hitPassenger.bind(sim);
    hp(vip, 30, 'head', true);
    expect(sim.passengerDead(vip.id)).toBe(false); // (a contract target: no instant head kill)
    hp(vip, 200, 'torso', false);
    step(sim);
    expect(sim.contracts.contract!.done).toBe(true);
  }, 60000);

  it('the contract and the work done are saved', () => {
    const sim = freshSim();
    const c = take(sim, 0);
    sim.contracts.finished = 3;
    const save = JSON.parse(JSON.stringify(sim.exportSave()));
    const b = freshSim();
    b.importSave(save);
    expect(b.contracts.contract).toEqual({ ...c, accident: false });
    expect(b.contracts.finished).toBe(3);
  }, 60000);

  it('the phone lists the dens and the contract; picking a den marks it', () => {
    const sim = freshSim();
    const rows = sim.contactRows();
    expect(rows.filter((r) => r.tag.startsWith('CONTRACTS')).length).toBe(3);
    const den0 = rows.find((r) => r.action === 'mark:den:0')!;
    step(sim, { action: { type: 'service', id: `act:${den0.action}` } });
    expect(sim.waypoint).not.toBeNull();
    expect(sim.objectiveLine()).toMatch(sim.contracts.dens[0].name);
    expect(sim.jobMarker()).not.toBeNull();
  }, 60000);
});

describe('contracts: only your kill pays', () => {
  it('the target killed by someone else (a stray police round, a crash, a fire) calls the contract off, unpaid', () => {
    const sim = freshSim();
    take(sim, 0);
    waitForTarget(sim);
    const t = sim.peds.find((p) => sim.contracts.isTarget(p.id))!;
    // Dies by no hand of yours.
    t.health = 0;
    t.alive = false;
    t.mode = 'dead';
    step(sim);
    expect(sim.contracts.contract).toBeNull();
    expect(sim.contracts.finished).toBe(0);
    expect(sim.killedByPlayer(t.id)).toBe(false);
  }, 60000);

  it('your own kill is remembered by who it was', () => {
    const sim = freshSim();
    take(sim, 0);
    waitForTarget(sim);
    const t = sim.peds.find((p) => sim.contracts.isTarget(p.id))!;
    const hit = (sim as unknown as { hitPed(p: PedState, a: number, kx: number, kz: number, part: string, side: number, lethal: boolean): void }).hitPed.bind(sim);
    hit(t, 500, 0, 0, 'torso', 0, false);
    step(sim);
    expect(sim.killedByPlayer(t.id)).toBe(true);
    expect(sim.contracts.contract?.done).toBe(true);
  }, 60000);
});
