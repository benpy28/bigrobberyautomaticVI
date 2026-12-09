import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { Rng } from '../src/core/rng';
import { behind, feelChance, rollLoot } from '../src/systems/pickpocket';
import { countOf } from '../src/systems/inventory';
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

/** A person standing on the beach-side pavement facing +z, the player right behind them. */
function scene(sim: Simulation, feel: number) {
  const n = sim.city.peds.nodes[sim.city.peds.nearest(sim.player.x + 30, sim.player.z)];
  const p = sim.spawnPed(n.x, n.z);
  p.mode = 'idle';
  p.timer = 1e9;
  p.heading = 0;
  p.brave = false;
  p.armed = false;
  p.wallet = 100;
  sim.player.x = n.x;
  sim.player.z = n.z - 1;
  sim.player.y = p.y;
  // The roll at the end: fixed (0.99: they never feel it; 0: they always do).
  const r = new Rng(1);
  r.next = () => feel;
  (sim.pickpocket as unknown as { rng: Rng }).rng = r;
  const crimes: string[] = [];
  sim.bus.on('crime', ({ crime }) => crimes.push(crime));
  return { p, crimes };
}

function lifted(sim: Simulation, cash0: number): boolean {
  return sim.cash > cash0 || countOf(sim.player.pack, 'stolen_phone') + countOf(sim.player.pack, 'stolen_watch') > 0;
}

function onlooker(sim: Simulation, p: PedState): PedState {
  // Someone a few metres off to the side, looking straight at you.
  const q = sim.spawnPed(sim.player.x + 6, sim.player.z);
  q.mode = 'idle';
  q.timer = 1e9;
  q.heading = Math.atan2(sim.player.x - q.x, sim.player.z - q.z);
  q.y = p.y;
  return q;
}

describe('pickpocketing (pure)', () => {
  it('behind them and within reach only', () => {
    expect(behind(0, -1, 0, 0, 0)).toBe(true);
    expect(behind(0, 1, 0, 0, 0)).toBe(false); // in front
    expect(behind(1, 0, 0, 0, 0)).toBe(false); // at their side: they'd see
    expect(behind(0, -3, 0, 0, 0)).toBe(false); // too far
  });
  it('warier marks, nervous marks and a crowd make it riskier', () => {
    expect(feelChance('security', false, 0)).toBeGreaterThan(feelChance('tourist', false, 0));
    expect(feelChance('tourist', true, 0)).toBeGreaterThan(feelChance('tourist', false, 0));
    expect(feelChance('tourist', false, 4)).toBeGreaterThan(feelChance('tourist', false, 0));
    expect(feelChance('security', true, 20)).toBeLessThan(1);
  });
  it('the well-off carry phones and watches; some carry nothing much', () => {
    const items = new Set<string>();
    const rng = new Rng(3);
    for (let i = 0; i < 50; i++) {
      const l = rollLoot('founder', 300, rng);
      if (l.item) items.add(l.item);
    }
    expect(items.has('stolen_phone')).toBe(true);
    for (let i = 0; i < 20; i++) expect(rollLoot('unhoused', 300, rng).cash).toBeLessThanOrEqual(25);
  });
});

describe('pickpocketing in the game', () => {
  it('clean: from behind, nobody watching, it is never felt: loot and no crime anybody knows about', () => {
    const sim = freshSim();
    const { crimes } = scene(sim, 0.99);
    step(sim);
    expect(sim.activityPrompt()).toMatch(/pick their pocket/);
    const cash = sim.cash;
    for (let i = 0; i < 100; i++) step(sim, { rob: true });
    expect(lifted(sim, cash)).toBe(true);
    expect(crimes).toEqual([]);
    for (let i = 0; i < 60 * 10; i++) step(sim);
    expect(sim.wanted.stars).toBe(0);
    expect(sim.stats.pickpockets).toBe(1);
    // The same person won't be dipped again soon.
    step(sim);
    expect(sim.activityPrompt()).toBeNull();
  }, 60000);

  it('in their view: caught, they shout, and the theft is reported', () => {
    const sim = freshSim();
    const { p, crimes } = scene(sim, 0.99);
    p.heading = Math.PI; // facing you
    // You can't start from the front...
    step(sim);
    expect(sim.pickpocket.mark).toBeNull();
    // ...and if they turn round mid-lift, you're caught.
    p.heading = 0;
    const cash = sim.cash;
    for (let i = 0; i < 30; i++) step(sim, { rob: true });
    expect(sim.pickpocket.target).toBe(p);
    p.heading = Math.PI;
    for (let i = 0; i < 5; i++) step(sim, { rob: true });
    expect(crimes).toContain('theft');
    expect(lifted(sim, cash)).toBe(false);
    for (let i = 0; i < 60 * 25 && sim.wanted.stars === 0; i++) step(sim);
    expect(sim.wanted.stars).toBeGreaterThanOrEqual(1);
  }, 60000);

  it('felt at the end: caught (a brave mark swings at you)', () => {
    const sim = freshSim();
    const { p, crimes } = scene(sim, 0);
    p.brave = true;
    const cash = sim.cash;
    for (let i = 0; i < 100; i++) step(sim, { rob: true });
    expect(lifted(sim, cash)).toBe(false);
    expect(crimes).toContain('theft');
    expect(p.mode).toBe('fight');
  }, 60000);

  it('clean but watched: an onlooker can report the theft', () => {
    const sim = freshSim();
    const { p, crimes } = scene(sim, 0.99);
    const q = onlooker(sim, p);
    const cash = sim.cash;
    for (let i = 0; i < 100; i++) step(sim, { rob: true });
    expect(lifted(sim, cash)).toBe(true);
    expect(crimes).toContain('theft');
    expect(sim.detection.witnesses.has(q.id)).toBe(true);
  }, 60000);

  it('holding E behind someone, you creep at their pace', () => {
    const sim = freshSim();
    scene(sim, 0.99);
    for (let i = 0; i < 30; i++) step(sim, { rob: true, moveZ: 1, cameraYaw: Math.PI / 2 });
    expect(sim.player.sneaking).toBe(true);
    expect(Math.hypot(sim.player.vx, sim.player.vz)).toBeLessThan(1.7);
  }, 60000);
});
