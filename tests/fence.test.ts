import { describe, expect, it } from 'vitest';
import { HOT_GOODS_TIME, Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { fenceEach, fenceOffer, pawnEach, pawnTakes } from '../src/systems/fence';
import { countOf } from '../src/systems/inventory';
import type { ShopEntry } from '../src/systems/shop';

const DT = 1 / 60;
const step = (sim: Simulation, f: Partial<InputFrame> = {}) => sim.step({ ...emptyInput(), ...f }, DT);

function freshSim(seed = 41) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

const pawnRows = (sim: Simulation) => (sim as unknown as { sellEntries(b: string): ShopEntry[] }).sellEntries('pawn');

describe('fence (pure)', () => {
  it('a fence pays better than a pawn shop; jewellery is fence-only; hot goods wait for the pawn shop', () => {
    for (const id of ['stolen_phone', 'stolen_watch', 'gold_ring']) expect(fenceEach(id)).toBeGreaterThan(pawnEach(id));
    expect(pawnTakes('jewellery', false)).toBe(false);
    expect(pawnTakes('stolen_phone', true)).toBe(false);
    expect(pawnTakes('stolen_phone', false)).toBe(true);
    expect(pawnTakes('gold_ring', true)).toBe(true); // fished up: not stolen
    expect(fenceOffer([{ id: 'stolen_phone', n: 2 }, { id: 'worms', n: 5 }, { id: 'stolen_phone', n: 1 }])).toEqual([{ id: 'stolen_phone', n: 3, each: fenceEach('stolen_phone') }]);
  });
});

describe('fence in the game', () => {
  it('call, meet out of sight, T sells everything; the pawn shop waits till goods cool off', () => {
    const sim = freshSim();
    expect(sim.receiveItem('stolen_phone', 2)).toBe(true);
    expect(sim.receiveItem('jewellery', 5)).toBe(true);
    sim.markHotGoods('stolen_phone');
    // The pawn shop: not while it's hot, never the jewellery.
    expect(pawnRows(sim).filter((r) => r.id.startsWith('sell:stolen_phone'))).toEqual([]);
    expect(pawnRows(sim).some((r) => r.id === 'none' && /Too hot/.test(r.detail))).toBe(true);
    // Wanted: they won't come.
    sim.wanted.setMinimum(1);
    step(sim, { action: { type: 'service', id: 'act:call:fence' } });
    expect(sim.fence.meeting).toBeNull();
    sim.wanted.clear();
    step(sim, { action: { type: 'service', id: 'act:call:fence' } });
    const m = sim.fence.meeting!;
    expect(m).not.toBeNull();
    expect(sim.objectiveLine()).toMatch(/Meet Silk/);
    // Come close looking away: they turn up.
    sim.player.x = m.x + 30;
    sim.player.z = m.z;
    for (let i = 0; i < 30 && !sim.fence.fence; i++) step(sim, { cameraYaw: Math.PI / 2 });
    const f = sim.fence.fence!;
    expect(f).not.toBeNull();
    sim.player.x = f.x + 1.5;
    sim.player.z = f.z;
    sim.player.y = f.y;
    sim.player.heading = -Math.PI / 2;
    step(sim);
    expect(sim.talkTarget).toBe(f);
    expect(sim.activityPrompt()).toMatch(/Sell Silk/);
    const cash = sim.cash;
    step(sim, { talk: true });
    expect(sim.cash).toBe(cash + 2 * fenceEach('stolen_phone') + 5 * fenceEach('jewellery'));
    expect(countOf(sim.player.pack, 'stolen_phone')).toBe(0);
    expect(sim.fence.meeting).toBeNull();
    // Cooled off, the pawn shop buys a phone (for less).
    sim.receiveItem('stolen_phone', 1);
    sim.markHotGoods('stolen_phone');
    sim.time += HOT_GOODS_TIME + 1;
    expect(pawnRows(sim).find((r) => r.id === 'sell:stolen_phone')?.price).toBe(pawnEach('stolen_phone'));
  }, 60000);

  it('the heat turns up while they wait: gone', () => {
    const sim = freshSim();
    step(sim, { action: { type: 'service', id: 'act:call:fence' } });
    expect(sim.fence.meeting).not.toBeNull();
    sim.wanted.setMinimum(1);
    step(sim);
    expect(sim.fence.meeting).toBeNull();
  }, 60000);

  it('hot goods stay hot across a save', () => {
    const sim = freshSim();
    sim.markHotGoods('stolen_watch');
    const b = freshSim();
    b.importSave(JSON.parse(JSON.stringify(sim.exportSave())));
    expect(b.goodsHot('stolen_watch')).toBe(true);
    expect(b.goodsHot('stolen_phone')).toBe(false);
  }, 60000);
});
