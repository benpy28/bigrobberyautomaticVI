import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { BANK_JOB_HEAT, STAR_THRESHOLDS, WantedSystem } from '../src/systems/wanted';
import { addHot, HOT_CASH_SETTLE, loseHot, newHotCash, stepHotCash } from '../src/systems/hotCash';
import { ensureCarried, weaponIndex } from '../src/player/player';
import { ROB_PAYOUT } from '../src/world/locations';

const DT = 1 / 60;

describe('bank job heat', () => {
  it('a reported bank robbery is a hair under three stars at once, whatever the record', () => {
    for (const mult of [1, 1.5, 2.5]) {
      const w = new WantedSystem();
      w.heatMult = mult;
      w.commit('bankRobbery');
      expect(w.heat).toBe(BANK_JOB_HEAT);
      expect(BANK_JOB_HEAT).toBe(STAR_THRESHOLDS[3] - 1);
      expect(w.stars).toBe(2);
    }
  });
  it('then the normal rules: being seen tips it to three once the raise gap is over', () => {
    const w = new WantedSystem();
    w.commit('bankRobbery');
    for (let i = 0; i < 60 * 14; i++) w.update(DT, true);
    expect(w.stars).toBe(3);
  });
  it('already hotter than that: it adds as a crime as before', () => {
    const w = new WantedSystem();
    w.commit('policeKilled');
    w.commit('policeKilled');
    w.commit('policeKilled');
    const h = w.heat;
    w.commit('bankRobbery');
    expect(w.heat).toBeGreaterThan(h);
  });
});

describe('hot money', () => {
  it('stays apart while wanted and is yours the moment the stars hit 0', () => {
    const h = newHotCash();
    addHot(h, 8000, 2);
    expect(stepHotCash(h, 2, 5)).toBe(0);
    expect(h.amount).toBe(8000);
    expect(stepHotCash(h, 0, DT)).toBe(8000);
    expect(h.amount).toBe(0);
  });
  it('never wanted: yours after a quiet spell; stars in the meantime restart it', () => {
    const h = newHotCash();
    addHot(h, 500, 0);
    expect(stepHotCash(h, 0, HOT_CASH_SETTLE - 1)).toBe(0);
    expect(stepHotCash(h, 1, DT)).toBe(0);
    expect(stepHotCash(h, 0, DT)).toBe(500);
  });
  it('arrest or death loses it', () => {
    const h = newHotCash();
    addHot(h, 7000, 3);
    expect(loseHot(h)).toBe(7000);
    expect(stepHotCash(h, 0, 1)).toBe(0);
  });
});

/** You at the bank counter, gun out, holding E until the vault is cracked. */
function robBank(seed = 3) {
  const sim = new Simulation(seed);
  const bank = sim.locations.find((l) => l.kind === 'bank')!;
  const p = sim.player;
  p.x = bank.x;
  p.z = bank.z;
  p.y = sim.city.groundHeight(bank.x, bank.z);
  p.weapon = weaponIndex('pistol');
  ensureCarried(p, p.weapon);
  p.weapon = weaponIndex('pistol');
  const cash0 = sim.cash;
  let stars2At = -1;
  for (let i = 0; i < 60 * 14 && sim.hotCash.amount === 0; i++) {
    p.x = bank.x;
    p.z = bank.z;
    sim.step({ ...emptyInput(), rob: true }, DT);
    if (stars2At < 0 && sim.wanted.stars >= 2) stars2At = sim.time;
  }
  return { sim, cash0, stars2At };
}

describe('robbing the bank', () => {
  it('the vault holds about $8,000, hot: kept apart from your money', () => {
    const [lo, hi] = ROB_PAYOUT.bank!;
    expect(lo).toBeGreaterThanOrEqual(6000);
    expect(hi).toBeLessThanOrEqual(10000);
    const { sim, cash0, stars2At } = robBank();
    expect(sim.hotCash.amount).toBeGreaterThanOrEqual(lo);
    expect(sim.hotCash.amount).toBeLessThanOrEqual(hi);
    expect(sim.cash).toBe(cash0);
    // The silent alarm reports it: two stars (heat just under three) within seconds.
    expect(stars2At).toBeGreaterThan(0);
    expect(stars2At).toBeLessThan(5);
    expect(sim.wanted.heat).toBeGreaterThanOrEqual(BANK_JOB_HEAT);
  });

  it('lost if you are arrested before the heat is off', () => {
    const { sim, cash0 } = robBank();
    expect(sim.hotCash.amount).toBeGreaterThan(0);
    (sim as unknown as { death: object }).death = { kind: 'cuffed', timer: 0.01 };
    sim.step(emptyInput(), DT);
    sim.step(emptyInput(), DT);
    expect(sim.hotCash.amount).toBe(0);
    expect(sim.cash).toBeLessThanOrEqual(cash0);
  });

  it('yours once the stars are back to 0', () => {
    const { sim, cash0 } = robBank();
    const hot = sim.hotCash.amount;
    expect(hot).toBeGreaterThan(0);
    sim.wanted.clear();
    sim.step(emptyInput(), DT);
    expect(sim.hotCash.amount).toBe(0);
    expect(sim.cash).toBe(cash0 + hot);
  });
});
