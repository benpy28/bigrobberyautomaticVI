import { describe, expect, it } from 'vitest';
import { SPECS } from '../src/vehicle/specs';
import {
  FIRE_CAB_SHARE, FIRE_PUMP_Y, firePump, hosePoints, JET_G, jetVelocity, muzzleFlash, recoilOffset, RECOIL_BACK, RECOIL_IN, RECOIL_OUT, ripple,
  SIREN_CYCLE, sirenFlash, sirenKind, sirenTone,
} from '../src/render/emergencyLook';

describe('light bar flash', () => {
  it('kinds', () => {
    expect(sirenKind('firetruck')).toBe('fire');
    expect(sirenKind('ambulance')).toBe('medic');
    expect(sirenKind('cruiser')).toBe('police');
    expect(sirenKind('policeboat')).toBe('police');
  });

  it('flashes each side twice a cycle, never both at once, dark between the pairs', () => {
    for (const kind of ['police', 'fire', 'medic'] as const) {
      const cyc = SIREN_CYCLE[kind];
      let onA = 0, onB = 0, both = 0, dark = 0, risesA = 0, risesB = 0;
      let lastA = 0, lastB = 0;
      const N = 6000;
      const o = { a: 0, b: 0 };
      for (let i = 0; i < N; i++) {
        sirenFlash((i / N) * cyc, 7, kind, o);
        if (o.a) onA++;
        if (o.b) onB++;
        if (o.a && o.b) both++;
        if (!o.a && !o.b) dark++;
        if (o.a && !lastA) risesA++;
        if (o.b && !lastB) risesB++;
        lastA = o.a;
        lastB = o.b;
      }
      expect(both).toBe(0);
      // Each side lit ~2 x 0.72 / 6 of the time.
      expect(onA / N).toBeCloseTo((2 * 0.72) / 6, 2);
      expect(onB / N).toBeCloseTo((2 * 0.72) / 6, 2);
      expect(dark / N).toBeGreaterThan(0.4);
      expect(risesA).toBeGreaterThanOrEqual(2);
      expect(risesB).toBeGreaterThanOrEqual(2);
    }
  });

  it('neighbours are out of step; one car repeats each cycle', () => {
    const a = { a: 0, b: 0 };
    const b = { a: 0, b: 0 };
    let differ = 0;
    for (let i = 0; i < 200; i++) {
      const t = i * 0.013;
      sirenFlash(t, 10, 'police', a);
      sirenFlash(t, 11, 'police', b);
      if (a.a !== b.a || a.b !== b.b) differ++;
      const c = sirenFlash(t + SIREN_CYCLE.police * 3, 10, 'police');
      expect(c.a).toBe(a.a);
      expect(c.b).toBe(a.b);
    }
    expect(differ).toBeGreaterThan(40);
  });

  it('negative time and ids stay in range', () => {
    const o = sirenFlash(-3.21, -5, 'fire');
    expect([0, 1]).toContain(o.a);
    expect([0, 1]).toContain(o.b);
  });
});

describe('siren tones', () => {
  it('stay in an audible siren band; ambulance alternates two notes; fire winds up and down', () => {
    const medic = new Set<number>();
    let fMin = 1e9, fMax = 0;
    for (let t = 0; t < 10; t += 0.01) {
      for (const k of ['police', 'fire', 'medic'] as const) {
        const f = sirenTone(k, t);
        expect(f).toBeGreaterThan(350);
        expect(f).toBeLessThan(1100);
      }
      medic.add(sirenTone('medic', t));
      const f = sirenTone('fire', t);
      fMin = Math.min(fMin, f);
      fMax = Math.max(fMax, f);
    }
    expect([...medic].sort()).toEqual([770, 960]);
    expect(fMin).toBeLessThan(440);
    expect(fMax).toBeGreaterThan(960);
  });
});

describe('hose', () => {
  it('starts at the panel, ends at the hands, lies on the ground between', () => {
    const n = 24;
    const out = new Float32Array(n * 3);
    const len = hosePoints(0, 1.1, 0, 8, 1.2, 3, 0, 0.2, n, out);
    expect(out[0]).toBeCloseTo(0, 5);
    expect(out[1]).toBeCloseTo(1.1, 5);
    expect(out[(n - 1) * 3]).toBeCloseTo(8, 5);
    expect(out[(n - 1) * 3 + 1]).toBeCloseTo(1.2, 5);
    expect(out[(n - 1) * 3 + 2]).toBeCloseTo(3, 5);
    // The middle stretch lies on the ground (blended heights, a few cm up).
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const y = out[i * 3 + 1];
      if (t > 0.2 && t < 0.7) expect(Math.abs(y - (0.2 * t + 0.06))).toBeLessThan(1e-5);
      expect(y).toBeGreaterThanOrEqual(0.05);
    }
    // Longer than the straight line (the S and the drops), but not wildly.
    const straight = Math.hypot(8, 3);
    expect(len).toBeGreaterThan(straight);
    expect(len).toBeLessThan(straight + 4);
  });

  it('a zero-length run does not produce NaN', () => {
    const out = new Float32Array(9);
    hosePoints(1, 1, 1, 1, 1, 1, 0, 0, 3, out);
    for (const v of out) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('water jet', () => {
  it('the launch velocity lands on the target', () => {
    const v = [0, 0, 0];
    for (const [tx, ty, tz] of [[8, 1, 0], [3, -0.5, 6], [12, 2, -4]]) {
      const T = jetVelocity(0, 1.2, 0, tx, ty, tz, 16, v);
      const x = v[0] * T, z = v[2] * T, y = 1.2 + v[1] * T - 0.5 * JET_G * T * T;
      expect(x).toBeCloseTo(tx, 3);
      expect(z).toBeCloseTo(tz, 3);
      expect(y).toBeCloseTo(ty, 3);
      // The low arc: under 45 degrees.
      expect(v[1]).toBeLessThan(Math.hypot(v[0], v[2]));
    }
  });

  it('out of reach: 45 degrees at full speed', () => {
    const v = [0, 0, 0];
    jetVelocity(0, 0, 0, 500, 0, 0, 10, v);
    expect(v[1]).toBeCloseTo(v[0], 5);
    expect(Math.hypot(v[0], v[1], v[2])).toBeCloseTo(10, 5);
  });
});

describe('tank gun recoil and flash', () => {
  it('slams back to full, runs out smoothly to rest', () => {
    expect(recoilOffset(-1)).toBe(0);
    expect(recoilOffset(0)).toBe(0);
    expect(recoilOffset(RECOIL_IN)).toBeCloseTo(RECOIL_BACK, 6);
    expect(recoilOffset(RECOIL_IN + RECOIL_OUT)).toBe(0);
    expect(recoilOffset(5)).toBe(0);
    let last = RECOIL_BACK + 1e-9;
    for (let t = RECOIL_IN; t < RECOIL_IN + RECOIL_OUT; t += 0.01) {
      const r = recoilOffset(t);
      expect(r).toBeLessThanOrEqual(last + 1e-9);
      expect(r).toBeGreaterThanOrEqual(0);
      last = r;
    }
  });

  it('the flash is brief', () => {
    expect(muzzleFlash(-0.1)).toBe(0);
    expect(muzzleFlash(0.02)).toBeCloseTo(1, 6);
    expect(muzzleFlash(0.2)).toBe(0);
  });

  it('ripples grow and fade', () => {
    const a = ripple(0, 2, 0.5, 3);
    expect(a.r).toBeCloseTo(0.5);
    expect(a.a).toBeCloseTo(1);
    const b = ripple(1, 2, 0.5, 3);
    expect(b.r).toBeGreaterThan(0.5);
    expect(b.a).toBeLessThan(1);
    const c = ripple(3, 2, 0.5, 3);
    expect(c.a).toBe(0);
    expect(c.r).toBeCloseTo(3.5);
  });
});

describe('fire engine pump panel (where the hoses leave it)', () => {
  const s = SPECS.firetruck;
  const out = { f: 0, y: 0, half: 0 };
  it('detailed engine: the middle of the panel just behind the crew cab, ahead of the rear wheels', () => {
    // Hand-worked: 8.2 m long -> cab 3.116 m, its back at 0.984 m forward; the panel runs from 0.04 to
    // 0.94 m behind the body's front (0.06 m behind the cab): its middle 0.55 m behind the cab.
    const p = firePump(s.length, s.width, true, out);
    expect(p).toBe(out);
    expect(p.f).toBeCloseTo(4.1 - 8.2 * FIRE_CAB_SHARE - 0.55, 6);
    expect(p.f).toBeCloseTo(0.434, 3);
    const cabBack = s.length / 2 - s.length * FIRE_CAB_SHARE;
    expect(p.f).toBeLessThan(cabBack - 0.1);
    // ahead of the front edge of the tandem's wheel opening (rear axle -wb/2 + 0.2, arch ~0.65 m)
    expect(p.f).toBeGreaterThan(-s.wheelBase / 2 + 0.2 + 0.65);
    expect(p.y).toBe(FIRE_PUMP_Y);
    expect(p.half).toBeGreaterThan(s.width / 2);
    expect(p.half).toBeLessThan(s.width / 2 + 0.3);
  });
  it('plain engine (Low / Phone): the old place behind its short cab', () => {
    const p = firePump(s.length, s.width, false, out);
    expect(p.f).toBeCloseTo(4.1 - 2.05 - 0.4, 6);
    expect(p.half).toBeCloseTo(s.width / 2 + 0.06, 6);
  });
});
