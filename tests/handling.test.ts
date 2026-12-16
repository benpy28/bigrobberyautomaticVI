import { describe, expect, it } from 'vitest';
import { createVehicle, lateralLimit, stepVehicle, gripLock, tireMu } from '../src/vehicle/vehicle';
import { SPECS } from '../src/vehicle/specs';
import { brakeDive, corner90, DT, handbrakeTurn, holdDrift, KINDS, laneChange, slalomSpeed, table, taps, turnIn } from './helpers/handling';

/**
 * How the player's car drives (tests/helpers/handling.ts drives it through scripted keyboard inputs).
 * Numbers when this was tuned (before -> after the player's steering help):
 *   turn-in to 0.5 g at 25 m/s: sedan 0.20 -> 0.20 s, sports 0.18 -> 0.15, box truck 0.18 -> 0.30
 *   90-degree full-lock corner at 22 m/s: sedan 4.33 -> 3.98 s, sports 3.62 -> 3.12
 *   handbrake turn at 20 m/s: biggest slide sedan 78 -> 40 deg, sports 97 -> 45 deg; caught in
 *   2.25 -> 1.6 s / 2.68 -> 1.6 s; speed kept 51 -> 81% / 42 -> 86%
 *   drift held (10-50 deg) out of 4 s: muscle 1.25 -> 3.9 s, sports 1.48 -> 3.6 s
 * `HANDLING=1 npx vitest run tests/handling.test.ts` prints the whole table.
 */
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;

describe('player handling', () => {
  it('prints the table on request', () => {
    if (env.HANDLING) console.log('\n' + table());
  });

  it('turns in briskly; sports cars sharpest, trucks slowest', () => {
    const t = (k: Parameters<typeof turnIn>[0]) => turnIn(k, 25);
    expect(t('sedan')).toBeLessThan(0.25);
    expect(t('sports')).toBeLessThan(t('sedan'));
    expect(t('boxtruck')).toBeGreaterThan(t('sedan') + 0.05);
    expect(t('van')).toBeGreaterThan(t('sports'));
  });

  it('keyboard taps nudge the car and never set it rocking', () => {
    for (const kind of KINDS) {
      const one = taps(kind, 30, 0.1, 1);
      expect(one.yawFlips, kind).toBe(0);
      expect(one.heading, kind).toBeGreaterThan(0.3);
      expect(one.heading, kind).toBeLessThan(3);
      const alt = taps(kind, 30, 0.08, 6, true);
      expect(alt.yawFlips, kind).toBe(0);
      expect(alt.heading, kind).toBeLessThan(1);
    }
  });

  it('a keyboard lane change at speed settles without hunting', () => {
    for (const kind of KINDS) {
      const heavy = kind === 'van' || kind === 'boxtruck';
      const r = laneChange(kind, heavy ? 20 : 28);
      expect(r.done, kind).toBe(true);
      expect(r.overshoot, kind).toBeLessThan(1);
      expect(r.settle, kind).toBeLessThan(kind === 'bike' ? 5.5 : 4.5);
      expect(r.steerFlips, kind).toBeLessThanOrEqual(3);
    }
  });

  it('a flat-out full-lock corner uses the grip without spinning', () => {
    for (const kind of KINDS) {
      const heavy = kind === 'van' || kind === 'boxtruck';
      const r = corner90(kind, heavy ? 15 : 22);
      const lim = lateralLimit(SPECS[kind]) / 9.81;
      expect(r.time, kind).toBeLessThan(4.5);
      expect(r.peakG, kind).toBeGreaterThan(0.75);
      expect(r.peakG, kind).toBeLessThan(lim * 1.12);
      expect(r.maxSlip, kind).toBeLessThan(25); // a tail-out on the power at most, never a spin
      expect(r.exitSpeed, kind).toBeGreaterThan((heavy ? 15 : 22) * 0.85);
    }
    expect(corner90('sports', 22).time).toBeLessThan(corner90('sedan', 22).time);
  });

  it('the slalom can be driven at a good pace by every kind', () => {
    for (const kind of KINDS) expect(slalomSpeed(kind), kind).toBeGreaterThanOrEqual(18);
  });

  it('handbrake turns swing the car round and are caught cleanly', () => {
    for (const kind of ['sedan', 'sports', 'van', 'boxtruck'] as const) {
      const heavy = kind === 'van' || kind === 'boxtruck';
      const r = handbrakeTurn(kind, heavy ? 15 : 20);
      expect(r.rotation, kind).toBeGreaterThan(17);
      expect(r.caught, kind).toBe(true);
      expect(r.recover, kind).toBeLessThan(2);
      expect(r.maxSlip, kind).toBeLessThan(55);
      expect(r.speedKept, kind).toBeGreaterThan(0.65); // a slide never stops dead
    }
    // Bikes don't slide.
    expect(handbrakeTurn('bike', 20).maxSlip).toBeLessThan(3);
  });

  it('a drift can be held on the throttle in a rear-driven car', () => {
    for (const kind of ['muscle', 'sports'] as const) {
      const d = holdDrift(kind);
      expect(d.spun, kind).toBe(false);
      expect(d.held, kind).toBeGreaterThan(3);
      expect(d.speedKept, kind).toBeGreaterThan(0.6);
    }
  });

  it('the body dives under braking and leans out of a corner; soft cars move more', () => {
    const van = brakeDive('van', 25);
    const sports = brakeDive('sports', 25);
    expect(sports.dip).toBeGreaterThan(0.03);
    expect(van.dip).toBeGreaterThan(sports.dip * 1.3);
    const v = createVehicle(1, 'sedan', 0, 0, 0);
    v.vz = 25;
    let pitch = 0;
    for (let i = 0; i < 30; i++) {
      stepVehicle(v, { throttle: -1, steer: 0, handbrake: false, boost: false }, DT, null);
      pitch = Math.max(pitch, v.pitch);
    }
    expect(pitch).toBeGreaterThan(0.03); // positive pitch = nose down
    const c = createVehicle(1, 'sedan', 0, 0, 0);
    c.vz = 15;
    for (let i = 0; i < 90; i++) stepVehicle(c, { throttle: 0.3, steer: -0.4, handbrake: false, boost: false }, DT, null);
    expect(c.yawRate).toBeGreaterThan(0.3); // turning left
    expect(c.roll).toBeGreaterThan(0.02); // positive roll = left side up: leaning out to the right
  });

  it('the steering help is the player\'s only: traffic and police keep the plain rack', () => {
    for (const driver of ['npc', 'police', 'player'] as const) {
      const v = createVehicle(1, 'sedan', 0, 0, 0);
      v.driver = driver;
      v.vz = 30;
      for (let i = 0; i < 30; i++) stepVehicle(v, { throttle: 0.3, steer: 1, handbrake: false, boost: false }, DT, null);
      const sp = Math.hypot(v.vx, v.vz);
      const rack = SPECS.sedan.steerMax / (1 + (sp * sp) / 700);
      if (driver === 'player') expect(Math.abs(v.wheelAngle)).toBeLessThanOrEqual(Math.min(rack, gripLock(SPECS.sedan, tireMu(SPECS.sedan), sp)) + 0.03);
      else expect(Math.abs(v.wheelAngle)).toBeGreaterThan(rack * 0.6);
    }
  });
});
