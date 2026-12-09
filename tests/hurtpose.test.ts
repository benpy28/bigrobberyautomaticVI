import { describe, expect, it } from 'vitest';
import { Hand, headTouch, hurtPose, hurtStance, limpDip, newHurtOut, ownSide } from '../src/render/hurtPose';
import type { HurtIn } from '../src/render/hurtPose';

const base = (o: Partial<HurtIn> = {}): HurtIn => ({
  leg: 0, limp: 0, arm: 0, torso: 0, head: false, run: 0, t: 3, seed: 0.7, gun: false, gunSide: -1, armsBusy: false, ...o,
});
// own sides: +1 left, -1 right; hand index 0 = left, 1 = right
const L = 1, R = -1;

describe('hurt pose (render-only)', () => {
  it('converts the sim sides (-1 left) to the person-own sides (+1 left)', () => {
    expect(ownSide(-1)).toBe(L);
    expect(ownSide(1)).toBe(R);
    expect(ownSide(0)).toBe(0);
    expect(ownSide(undefined)).toBe(0);
  });

  it('an unhurt person is left alone', () => {
    const o = hurtPose(base(), newHurtOut());
    expect(o.on).toBe(false);
    expect([o.hand[0], o.hand[1]]).toEqual([Hand.Free, Hand.Free]);
    expect([o.swing[0], o.swing[1]]).toEqual([1, 1]);
    expect(o.stride).toBe(1);
    expect(o.hunch).toBe(0);
    expect(o.sig).toBe(0);
  });

  it('a right leg: limps on it, shorter stride, the right hand on the thigh walking but not running', () => {
    const o = newHurtOut();
    hurtPose(base({ leg: R, limp: 0.6 }), o);
    expect(o.limp).toBeCloseTo(0.6);
    expect(o.limpSide).toBe(R);
    expect(o.stride).toBeLessThan(0.75);
    expect(o.hand[1]).toBe(Hand.Thigh);
    expect(o.handW[1]).toBeGreaterThan(0.9);
    expect(o.hand[0]).toBe(Hand.Free);
    hurtPose(base({ leg: R, limp: 0.6, run: 1 }), o);
    expect(o.handW[1]).toBeLessThan(0.01);
    expect(o.swing[1]).toBeGreaterThan(0.99);
    // a light wound still shows
    hurtPose(base({ leg: L, limp: 0.05 }), o);
    expect(o.limp).toBeGreaterThanOrEqual(0.2);
    expect(o.limpSide).toBe(L);
  });

  it('a hurt arm doesn\'t swing; the good hand holds it; running it hangs', () => {
    const o = newHurtOut();
    hurtPose(base({ arm: L }), o);
    expect(o.hand[0]).toBe(Hand.Hurt);
    expect(o.handW[0]).toBeGreaterThan(0.9); // held in across the belly
    expect(o.swing[0]).toBeLessThan(0.2);
    expect(o.hand[1]).toBe(Hand.Clutch);
    expect(o.handW[1]).toBeGreaterThan(0.9);
    hurtPose(base({ arm: L, run: 1 }), o);
    expect(o.hand[0]).toBe(Hand.Hurt);
    expect(o.handW[0]).toBeLessThan(0.01); // hanging
    expect(o.handW[1]).toBeLessThan(0.01); // the good arm pumps
  });

  it('the gun goes in the good hand when the gun arm is hurt', () => {
    const o = newHurtOut();
    hurtPose(base({ arm: R, gun: true, gunSide: R }), o);
    expect(o.gunSide).toBe(L);
    expect(o.hand[0]).toBe(Hand.Gun);
    expect(o.hand[1]).toBe(Hand.Hurt);
    // the other arm hurt: the gun stays where it was
    hurtPose(base({ arm: L, gun: true, gunSide: R }), o);
    expect(o.gunSide).toBe(R);
    expect(o.hand[1]).toBe(Hand.Gun);
    expect(o.hand[0]).toBe(Hand.Hurt);
    // aiming (the pose owns the arms): no hand jobs, but the gun still changes hands
    hurtPose(base({ arm: R, gun: true, gunSide: R, armsBusy: true }), o);
    expect(o.gunSide).toBe(L);
    expect([o.hand[0], o.hand[1]]).toEqual([Hand.Free, Hand.Free]);
    expect(o.headW).toBe(0);
  });

  it('a body wound hunches them over (more with severity) with a hand on the side', () => {
    const o = newHurtOut();
    hurtPose(base({ torso: 0.2 }), o);
    const light = o.hunch;
    hurtPose(base({ torso: 1 }), o);
    expect(o.hunch).toBeGreaterThan(light);
    expect(o.hunch).toBeGreaterThan(0.25);
    expect(o.stride).toBeLessThan(0.85);
    expect([o.hand[0], o.hand[1]].filter((h) => h === Hand.Side).length).toBe(1);
    // uneven: the lurch varies over time
    let lo = 9, hi = -9;
    for (let t = 0; t < 20; t += 0.1) {
      hurtPose(base({ torso: 1, t }), o);
      lo = Math.min(lo, o.stagger);
      hi = Math.max(hi, o.stagger);
    }
    expect(hi - lo).toBeGreaterThan(0.02);
  });

  it('a head wound: a hand up now and then, a tilt and a stagger', () => {
    const o = newHurtOut();
    let up = 0, down = 0, lo = 9, hi = -9;
    const n = 3000;
    for (let i = 0; i < n; i++) {
      const t = i * 0.02;
      hurtPose(base({ head: true, t }), o);
      if (o.headW > 0.9) up++;
      if (o.headW < 0.05) down++;
      lo = Math.min(lo, o.stagger);
      hi = Math.max(hi, o.stagger);
      expect(o.headSide).not.toBe(0);
    }
    expect(up / n).toBeGreaterThan(0.03);
    expect(up / n).toBeLessThan(0.3);
    expect(down / n).toBeGreaterThan(0.5);
    expect(Math.abs(o.headRoll)).toBeGreaterThan(0.03);
    expect(hi - lo).toBeGreaterThan(0.03);
    expect(headTouch(1, 0.3)).toBeGreaterThanOrEqual(0);
  });

  it('combos share the hands: the hurt arm wins over a hand on the thigh, the body over holding the arm', () => {
    const o = newHurtOut();
    hurtPose(base({ leg: L, limp: 0.4, arm: L }), o);
    expect(o.hand[0]).toBe(Hand.Hurt);
    expect(o.hand[1]).toBe(Hand.Clutch);
    expect(o.limpSide).toBe(L);
    hurtPose(base({ arm: L, torso: 0.8 }), o);
    expect(o.hand[0]).toBe(Hand.Hurt);
    expect(o.hand[1]).toBe(Hand.Side);
    hurtPose(base({ leg: R, limp: 0.6, arm: L, gun: true, gunSide: R }), o);
    // gun in the right hand, the left arm hurt: no hand left for the thigh, the limp still there
    expect([o.hand[0], o.hand[1]]).toEqual([Hand.Hurt, Hand.Gun]);
    expect(o.limp).toBeGreaterThan(0.5);
    // a head touch never takes the gun hand or the hurt arm
    for (let t = 0; t < 40; t += 0.05) {
      hurtPose(base({ head: true, arm: L, gun: true, gunSide: R, t }), o);
      expect(o.headSide).toBe(0);
    }
  });

  it('the hand jobs are stable over time and speed (no pops): only the wounds change them', () => {
    const o = newHurtOut();
    hurtPose(base({ leg: R, limp: 0.5, torso: 0.6, head: true }), o);
    const sig = o.sig;
    let prev = o.handW[1];
    for (let i = 0; i <= 100; i++) {
      const run = i / 100;
      hurtPose(base({ leg: R, limp: 0.5, torso: 0.6, head: true, run, t: i * 0.1 }), o);
      expect(o.sig).toBe(sig);
      expect(Math.abs(o.handW[1] - prev)).toBeLessThan(0.06);
      prev = o.handW[1];
    }
    const o2 = newHurtOut();
    expect(hurtPose(base({ arm: R }), o2)).toBe(o2); // writes in place
    expect(o2.sig).not.toBe(sig);
  });

  it('the hips dip on the hurt leg walking; running it is a hop-skip off the good one', () => {
    // left heel strike at phase 0: the left leg is loaded through [0, duty)
    expect(hurtStance(0.25, 0.6, L)).toBeGreaterThan(0.8);
    expect(hurtStance(0.75, 0.6, L)).toBe(0);
    expect(hurtStance(0.75, 0.6, R)).toBeGreaterThan(0.8);
    expect(limpDip(1, 0, 0.6, 0)).toBeLessThan(-0.03);
    expect(limpDip(0, 1, 0.6, 1)).toBeGreaterThan(0.02);
    expect(limpDip(0, 1, 0.6, 0)).toBe(0);
    expect(limpDip(1, 0, 0.3, 0)).toBeGreaterThan(limpDip(1, 0, 0.6, 0));
  });
});
