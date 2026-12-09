import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { Rng } from '../src/core/rng';
import { isNight, pickEvent, REWARD } from '../src/systems/streetEvents';
import { countOf } from '../src/systems/inventory';
import type { PedState } from '../src/ai/peds';
import type { Crime } from '../src/systems/wanted';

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
  sim.streetEvents.timer = 1e9; // only the ones a test starts
  return sim;
}

/** Every crime the player is charged with. */
function crimes(sim: Simulation): Crime[] {
  const out: Crime[] = [];
  const orig = sim.crime.bind(sim);
  sim.crime = ((c: Crime, ...a: Parameters<Simulation['crime']> extends [Crime, ...infer R] ? R : never) => {
    out.push(c);
    orig(c, ...a);
  }) as Simulation['crime'];
  return out;
}

const pedById = (sim: Simulation, id: number) => sim.peds.find((p) => p.id === id)!;

/** Stand 1.5 m from someone, facing them. */
function faceUp(sim: Simulation, p: PedState) {
  sim.player.x = p.x + 1.5;
  sim.player.z = p.z;
  sim.player.y = p.y;
  sim.player.heading = -Math.PI / 2;
}

describe('street events (pure)', () => {
  it('drivers mostly meet drunks; club fights only at night by a club', () => {
    const rng = new Rng(3);
    const tally = (ctx: Parameters<typeof pickEvent>[0]) => {
      const t: Record<string, number> = {};
      for (let i = 0; i < 400; i++) {
        const k = pickEvent(ctx, rng);
        t[k] = (t[k] ?? 0) + 1;
      }
      return t;
    };
    const driving = tally({ hour: 14, driving: true, clubNear: false });
    expect(driving.drunk).toBeGreaterThan(200);
    expect(driving.clubfight).toBeUndefined();
    expect(tally({ hour: 14, driving: false, clubNear: true }).clubfight).toBeUndefined();
    expect(tally({ hour: 23, driving: false, clubNear: false }).clubfight).toBeUndefined();
    expect(tally({ hour: 23, driving: false, clubNear: true }).clubfight).toBeGreaterThan(100);
    expect(isNight(2)).toBe(true);
    expect(isNight(12)).toBe(false);
  });
});

describe('street events in the game', () => {
  it('bag snatch: stopping the thief is no assault, pick up the bag, give it back for a thank-you', () => {
    const sim = freshSim();
    const charged = crimes(sim);
    expect(sim.streetEvents.begin('snatch')).toBe(true);
    const e = sim.streetEvents.ev!;
    const th = pedById(sim, e.culprit);
    expect(sim.streetEvents.isCulprit(th.id)).toBe(true);
    expect(sim.streetEvents.isCulprit(e.victim)).toBe(false);
    // Spawned out of your sight.
    expect(Math.hypot(e.x - sim.px, e.z - sim.pz)).toBeGreaterThan(20);
    (sim as unknown as { hitPed(p: PedState, n: number, kx: number, kz: number): void }).hitPed(th, 20, 0, 0);
    step(sim);
    expect(charged).not.toContain('assault');
    expect(e.phase).toBe('bag');
    // Pick it up.
    sim.player.x = e.bagX + 0.5;
    sim.player.z = e.bagZ;
    step(sim);
    expect(sim.activityPrompt()).toMatch(/pick up the bag/);
    step(sim, { rob: true });
    expect(countOf(sim.player.pack, 'handbag')).toBe(1);
    expect(e.phase).toBe('return');
    expect(sim.objectiveLine()).toMatch(/Give the bag back/);
    // Back to the owner.
    const v = pedById(sim, e.victim);
    th.x = v.x + 40; // he's made off
    faceUp(sim, v);
    step(sim);
    expect(sim.talkTarget?.id).toBe(v.id);
    const cash = sim.cash;
    step(sim, { talk: true });
    expect(sim.cash - cash).toBeGreaterThanOrEqual(REWARD.snatch[0]);
    expect(sim.cash - cash).toBeLessThanOrEqual(REWARD.snatch[1]);
    expect(countOf(sim.player.pack, 'handbag')).toBe(0);
    expect(sim.streetEvents.ev).toBeNull();
  }, 60000);

  it('a kept bag can be gone through for its cash', () => {
    const sim = freshSim();
    sim.receiveItem('handbag', 1);
    const cash = sim.cash;
    expect(sim.useFromPack('handbag')).toBe(true);
    expect(countOf(sim.player.pack, 'handbag')).toBe(0);
    expect(sim.cash).toBeGreaterThan(cash);
  }, 60000);

  it('hold-up: stepping in sends the mugger off and the victim pays you a thank-you', () => {
    const sim = freshSim();
    const charged = crimes(sim);
    expect(sim.streetEvents.begin('holdup')).toBe(true);
    const e = sim.streetEvents.ev!;
    const m = pedById(sim, e.culprit);
    m.brave = false;
    sim.player.x = m.x + 1.5;
    sim.player.z = m.z + 0.5;
    sim.player.y = m.y;
    step(sim);
    expect(e.phase).toBe('return');
    const v = pedById(sim, e.victim);
    sim.player.x = v.x + 2;
    sim.player.z = v.z;
    const cash = sim.cash;
    step(sim);
    expect(sim.cash - cash).toBeGreaterThanOrEqual(REWARD.holdup[0]);
    expect(sim.streetEvents.ev).toBeNull();
    expect(charged).toEqual([]);
    expect(sim.wanted.stars).toBe(0);
  }, 60000);

  it('hold-up ignored: he takes the wallet and the victim calls the police (not about you)', () => {
    const sim = freshSim();
    let called = 0;
    const orig = sim.requestResponse.bind(sim);
    sim.requestResponse = (x: number, z: number) => {
      called++;
      orig(x, z);
    };
    expect(sim.streetEvents.begin('holdup')).toBe(true);
    const v = pedById(sim, sim.streetEvents.ev!.victim);
    secs(sim, 15);
    expect(sim.streetEvents.ev).toBeNull();
    expect(v.wallet).toBe(0);
    expect(called).toBe(1);
    expect(sim.wanted.stars).toBe(0);
  }, 60000);

  it('club fight: T breaks it up; hitting a brawler is no assault', () => {
    const sim = freshSim();
    const charged = crimes(sim);
    expect(sim.streetEvents.begin('clubfight', { x: sim.px + 30, z: sim.pz })).toBe(true);
    const e = sim.streetEvents.ev!;
    const a = pedById(sim, e.culprit);
    const b = pedById(sim, e.culprit2);
    expect(a.mode).toBe('fight');
    (sim as unknown as { hitPed(p: PedState, n: number, kx: number, kz: number): void }).hitPed(b, 5, 0, 0);
    expect(charged).not.toContain('assault');
    faceUp(sim, a);
    step(sim);
    expect(sim.activityPrompt()).toMatch(/Break it up/);
    step(sim, { talk: true });
    expect(sim.streetEvents.ev).toBeNull();
    expect(a.mode).not.toBe('fight');
  }, 60000);

  it('drunk driver: weaves, and once stopped he gets out and it is called in', () => {
    const sim = new Simulation(41);
    sim.streetEvents.timer = 1e9;
    secs(sim, 8);
    let ok = false;
    for (let i = 0; i < 20 && !ok; i++) {
      ok = sim.streetEvents.begin('drunk');
      if (!ok) secs(sim, 1);
    }
    expect(ok).toBe(true);
    const e = sim.streetEvents.ev!;
    const v = sim.vehicleById(e.car)!;
    expect(sim.streetEvents.drunkCar).toBe(v.id);
    let called = 0;
    const orig = sim.requestResponse.bind(sim);
    sim.requestResponse = (x: number, z: number) => {
      called++;
      orig(x, z);
    };
    for (let i = 0; i < 4 * 60 && sim.streetEvents.ev; i++) {
      v.vx = 0;
      v.vz = 0;
      step(sim);
    }
    expect(sim.streetEvents.ev).toBeNull();
    expect(v.driver).toBe('none');
    expect(sim.traffic.has(v.id)).toBe(false);
    expect(called).toBe(1);
    expect(sim.wanted.stars).toBe(0);
  }, 120000);

  it('nothing starts while you are wanted', () => {
    const sim = freshSim();
    sim.wanted.setMinimum(1);
    sim.streetEvents.timer = 0;
    step(sim);
    expect(sim.streetEvents.ev).toBeNull();
  }, 60000);
});
