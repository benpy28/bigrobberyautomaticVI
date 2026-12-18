import { describe, expect, it } from 'vitest';
import {
  BAG, densityOf, gutterWeight, LEAF, LITTER_DENSITY, litterHash, LitterPool, litterRoll, PAPER, PREVAILING, startVortex, stepLitter, swayAmp, windAt,
  type LitterWorld, type Movers, type Wind,
} from '../src/render/litterRules';

/** A flat street: road for x < 0, a kerb at x = 0, pavement to a wall at x = 4. */
const street: LitterWorld = {
  ground: () => 0,
  wall: (x) => x >= 4,
  kerb: (x) => x >= 0,
  water: () => false,
};
const none: Movers = { data: new Float32Array(0), count: 0 };
const calm = (): Wind => ({ x: 0, z: 0, speed: 0, gust: 0 });
const blowing = (x: number, z: number): Wind => ({ x, z, speed: Math.hypot(x, z), gust: 0.5 });
const run = (p: LitterPool, secs: number, w: Wind, wet = 0, world = street, movers = none) => {
  for (let t = 0; t < secs; t += 1 / 60) stepLitter(p, 1 / 60, w, wet, world, movers);
};

describe('litter placement rules', () => {
  it('dirty districts are dirtier than Palm Crest; parks are not a district', () => {
    for (const id of ['harbor', 'strip', 'coral'] as const) expect(LITTER_DENSITY[id].rubbish).toBeGreaterThan(LITTER_DENSITY.downtown.rubbish);
    expect(LITTER_DENSITY.palmcrest.rubbish).toBeLessThan(0.2);
    expect(densityOf('nowhere').rubbish).toBe(1);
  });
  it('litter keeps to the gutter strip, never the middle of the lanes', () => {
    expect(gutterWeight(0.1)).toBe(1);
    expect(gutterWeight(0.6)).toBeGreaterThan(0);
    expect(gutterWeight(0.95)).toBe(0);
    expect(gutterWeight(3)).toBe(0);
    expect(gutterWeight(-0.1)).toBe(0);
  });
  it('the hashes are deterministic and spread over [0, 1)', () => {
    expect(litterHash(3, 4, 5)).toBe(litterHash(3, 4, 5));
    const a = litterRoll(7, 8, 9);
    const b = litterRoll(7, 8, 9);
    let sum = 0;
    for (let i = 0; i < 2000; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      sum += v;
    }
    expect(sum / 2000).toBeGreaterThan(0.45);
    expect(sum / 2000).toBeLessThan(0.55);
  });
});

describe('wind', () => {
  it('blows mostly the prevailing way, gusts come and go, never wild', () => {
    const w = calm();
    let along = 0;
    let gusts = 0;
    let max = 0;
    for (let t = 0; t < 3600; t += 0.5) {
      windAt(t, 'clear', 0, 0, false, w);
      along += (w.x * PREVAILING.x + w.z * PREVAILING.z) / Math.max(w.speed, 1e-6);
      if (w.gust > 0.5) gusts++;
      max = Math.max(max, w.speed);
      expect(Math.hypot(w.x, w.z)).toBeCloseTo(w.speed, 5);
    }
    expect(along / 7200).toBeGreaterThan(0.6);
    expect(gusts).toBeGreaterThan(50);
    expect(gusts).toBeLessThan(7200 * 0.4);
    expect(max).toBeLessThan(14);
  });
  it('rain and the waterfront are windier, fog calmer, indoors still', () => {
    const avg = (kind: 'clear' | 'fog' | 'rain', wf: number, indoor = false) => {
      const w = calm();
      let s = 0;
      for (let t = 0; t < 600; t += 0.5) s += windAt(t, kind, 1, wf, indoor, w).speed;
      return s / 1200;
    };
    const clear = avg('clear', 0);
    expect(avg('rain', 0)).toBeGreaterThan(clear * 1.4);
    expect(avg('fog', 0)).toBeLessThan(clear * 0.6);
    expect(avg('clear', 1)).toBeGreaterThan(clear * 1.3);
    expect(avg('clear', 1, true)).toBe(0);
  });
  it('tree sway grows with the wind, within bounds', () => {
    expect(swayAmp(0)).toBeLessThan(swayAmp(4));
    expect(swayAmp(100)).toBeLessThanOrEqual(2.2);
  });
});

describe('loose litter', () => {
  it('lies still in calm air', () => {
    const p = new LitterPool(3);
    p.place(0, LEAF, -2, 0, 0, 0.3);
    p.place(1, PAPER, 1, 0, 0, 0.6);
    p.place(2, BAG, 2, 0, 3, 0.9);
    run(p, 3, calm());
    for (let i = 0; i < 3; i++) expect(Math.hypot(p.vx[i], p.vz[i])).toBeLessThan(1e-3);
    expect(p.px[0]).toBeCloseTo(-2, 5);
  });
  it('a breeze skitters leaves along and they pile up against a wall', () => {
    const p = new LitterPool(10);
    for (let i = 0; i < 10; i++) p.place(i, LEAF, 0.5 + i * 0.3, 0, i * 0.5, i / 10);
    run(p, 20, blowing(5, 0));
    for (let i = 0; i < 10; i++) {
      expect(p.px[i]).toBeLessThan(4);
      expect(p.px[i]).toBeGreaterThan(3.3);
      expect(p.py[i]).toBeGreaterThanOrEqual(0);
    }
  });
  it('leaves sliding along the road stop at the kerb in a light breeze', () => {
    const p = new LitterPool(1);
    p.place(0, LEAF, -3, 0, 0, 0.2);
    run(p, 15, blowing(3, 0));
    expect(p.px[0]).toBeLessThan(0);
    expect(p.px[0]).toBeGreaterThan(-0.5);
  });
  it('a plastic bag lifts in a strong gust; soaked paper stays down', () => {
    const bag = new LitterPool(1);
    bag.place(0, BAG, -20, 0, 0, 0.4);
    let maxY = 0;
    for (let t = 0; t < 6; t += 1 / 60) {
      stepLitter(bag, 1 / 60, blowing(0, 9), 0, street, none);
      maxY = Math.max(maxY, bag.py[0]);
    }
    expect(maxY).toBeGreaterThan(0.1);
    const wet = new LitterPool(1);
    wet.place(0, PAPER, -20, 0, 0, 0.4);
    wet.soak[0] = 1;
    run(wet, 6, blowing(0, 6), 1);
    expect(Math.hypot(wet.px[0] + 20, wet.pz[0])).toBeLessThan(0.05);
    expect(wet.py[0]).toBe(0);
  });
  it('a passing car drags leaves along behind it; a parked one does not', () => {
    const mk = (vx: number) => {
      const p = new LitterPool(1);
      p.place(0, LEAF, -10, 0, 0, 0.5);
      const movers: Movers = { data: new Float32Array(5), count: 1 };
      for (let t = 0; t < 1.5; t += 1 / 60) {
        // The car drives along +z past the leaf, 1 m to its side.
        movers.data.set([-11, -8 + t * vx, 0, vx, 1]);
        stepLitter(p, 1 / 60, calm(), 0, street, movers);
      }
      return p;
    };
    const moving = mk(14);
    expect(moving.pz[0]).toBeGreaterThan(0.3);
    const parked = mk(0);
    expect(parked.pz[0]).toBeCloseTo(0, 5);
  });
  it('walking through scuffs a piece along', () => {
    const p = new LitterPool(1);
    p.place(0, PAPER, -10, 0, 0, 0.5);
    const movers: Movers = { data: new Float32Array(5), count: 1 };
    for (let t = 0; t < 1; t += 1 / 60) {
      movers.data.set([-10.2 + t * 1.4, 0, 1.4, 0, 0]);
      stepLitter(p, 1 / 60, calm(), 0, street, movers);
    }
    expect(p.px[0]).toBeGreaterThan(-9.9);
  });
  it('a little whirl swirls pieces round and up, then dies away', () => {
    const p = new LitterPool(8);
    for (let i = 0; i < 8; i++) p.place(i, LEAF, -20 + Math.cos(i) * 1, 0, Math.sin(i) * 1, i / 8);
    expect(startVortex(p, -20, 0, 1.6, 4, 3)).toBe(true);
    expect(startVortex(p, -20, 0, 1.6, 4, 3)).toBe(false);
    let maxY = 0;
    for (let t = 0; t < 3; t += 1 / 60) {
      stepLitter(p, 1 / 60, calm(), 0, street, none);
      for (let i = 0; i < 8; i++) maxY = Math.max(maxY, p.py[i]);
    }
    expect(maxY).toBeGreaterThan(0.05);
    expect(p.vortex.t).toBe(0);
    run(p, 5, calm());
    for (let i = 0; i < 8; i++) expect(p.py[i]).toBe(0);
  });
  it('is deterministic', () => {
    const a = new LitterPool(5);
    const b = new LitterPool(5);
    for (let i = 0; i < 5; i++) {
      a.place(i, i % 3, -10 + i, 0, 0, i / 5);
      b.place(i, i % 3, -10 + i, 0, 0, i / 5);
    }
    run(a, 4, blowing(6, 3));
    run(b, 4, blowing(6, 3));
    for (let i = 0; i < 5; i++) {
      expect(a.px[i]).toBe(b.px[i]);
      expect(a.py[i]).toBe(b.py[i]);
    }
  });
});
