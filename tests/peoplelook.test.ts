import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { refineLook, TOP } from '../src/render/peopleLook';
import type { LookHost } from '../src/render/peopleLook';
import { PeopleRendererHD } from '../src/render/peopleHD';
import { B, bodySpec, buildHair, buildHat, makeBodyType } from '../src/render/peopleMesh';

// Ultra people (render-only): individual looks, extra hair / head gear, and feet that stay planted.

function host(face: number): LookHost {
  const o = new Float32Array(32);
  const c = new THREE.Color(face % 2 ? 0xff5fb8 : 0x18f0ff);
  o[0] = c.r; o[1] = c.g; o[2] = c.b; o[3] = face % 3 === 0 ? TOP.hoodie : TOP.tee;
  o[4] = 0.05; o[5] = 0.08; o[6] = 0.15; o[7] = 0;
  // renderer skin albedo for the sim's six tones (light .. deep)
  o[8] = [0.9, 0.72, 0.58, 0.37, 0.15, 0.09][face % 6];
  o[11] = face % 2;
  o[29] = (face * 37 % 100) / 100;
  o[30] = (face * 53 % 1000) / 1000;
  return { sex: (face % 2) as 0 | 1, height: 1, build: 1, belly: 1, hair: 'crop', hairCol: new THREE.Color(0x2f1e12), hat: null, hatCol: new THREE.Color(), glasses: false, seed: o[30], outfit: o };
}

describe('people looks', () => {
  it('are deterministic per person', () => {
    const a = host(1234), b = host(1234);
    refineLook(a, 1234);
    refineLook(b, 1234);
    expect(Array.from(a.outfit)).toEqual(Array.from(b.outfit));
    expect(a.look).toEqual(b.look);
  });

  it('vary: skin tones, jobs, gear, proportions', () => {
    const reds: number[] = [];
    const tops = new Set<number>();
    const combos = new Set<string>();
    let gear = 0;
    for (let f = 1; f <= 400; f++) {
      const h = host(f * 31 + 7);
      const l = refineLook(h, f * 31 + 7);
      reds.push(h.outfit[8]);
      tops.add(h.outfit[3]);
      if (l.gear) gear++;
      combos.add(`${h.outfit[3]}|${h.hair}|${l.gear}|${l.walk.stride}|${Math.round(l.shW * 20)}`);
      for (const k of [l.shW, l.hipW, l.legK, l.armK, l.torsoK, l.neckK]) {
        expect(k).toBeGreaterThan(0.85);
        expect(k).toBeLessThan(1.2);
      }
      // real skin keeps more red than green than blue
      expect(h.outfit[8]).toBeGreaterThan(h.outfit[9]);
      expect(h.outfit[9]).toBeGreaterThan(h.outfit[10]);
    }
    expect(Math.min(...reds)).toBeLessThan(0.1);
    expect(Math.max(...reds)).toBeGreaterThan(0.5);
    for (const t of [TOP.hivis, TOP.scrubs, TOP.apron, TOP.suit]) expect(tops.has(t)).toBe(true);
    expect(gear).toBeGreaterThan(60);
    expect(combos.size).toBeGreaterThan(200);
  });

  it('keep the hue of the sim colour (witness descriptions still match)', () => {
    const hsl = { h: 0, s: 0, l: 0 };
    for (let f = 1; f <= 100; f++) {
      const h = host(f * 2 + 1); // pink shirts
      refineLook(h, f * 2 + 1);
      if (h.outfit[3] === TOP.suit || h.outfit[3] === TOP.hivis) continue;
      new THREE.Color(h.outfit[0], h.outfit[1], h.outfit[2]).getHSL(hsl);
      const pink = new THREE.Color(0xff5fb8).getHSL({ h: 0, s: 0, l: 0 }).h;
      expect(Math.abs(hsl.h - pink)).toBeLessThan(0.03);
    }
  });

  it('build the extra hair styles and head gear', () => {
    const spec = [bodySpec(makeBodyType(0)), bodySpec(makeBodyType(1))];
    for (const st of ['slick', 'fringe', 'rows', 'braids'] as const) {
      const g = buildHair(spec[st === 'braids' ? 1 : 0], st, 0.009);
      expect(g.getAttribute('position').count).toBeGreaterThan(200);
    }
    for (const k of ['hood', 'hardhat', 'phones'] as const) expect(buildHat(k).getAttribute('position').count).toBeGreaterThan(100);
  }, 120000);
});

describe('people animation', () => {
  it('keeps the planted foot still while walking', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = new PeopleRendererHD(undefined, 8) as any;
    const v = new THREE.Vector3();
    for (const sp of [0.8, 1.4, 2.0, 3.5]) {
      for (const face of [7, 162, 286, 410]) {
        let z = 0, slip = 0, n = 0;
        const dt = 1 / 120;
        let prev: number[][] | null = null;
        for (let i = 0; i < 480; i++) {
          r.dt = dt;
          r.time += dt;
          for (const c of r.crowds.flat()) c.begin();
          z += sp * dt;
          r.add({ x: 0, y: 0, z, heading: 0, phase: 0, speed: sp, pose: 'walk', shirt: 0xffffff, pants: 0x3a5a8c, skin: 0xe0ac69, hat: null, gun: false, gunSize: 1, deadTime: 0, face });
          const W = r.W as THREE.Matrix4[];
          // each foot's contact point (heel or toe tip, whichever is lower)
          const feet = [[B.ankL, B.toeL], [B.ankR, B.toeR]].map(([a, t]) => {
            const heel = v.set(0, -0.068, -0.05).applyMatrix4(W[a]).toArray();
            const tip = v.set(0, -0.012, 0.07).applyMatrix4(W[t]).toArray();
            return heel[1] < tip[1] ? [...heel, 0] : [...tip, 1];
          });
          if (prev && i > 120) {
            for (let k = 0; k < 2; k++) {
              if (feet[k][1] < 0.014 && prev[k][1] < 0.014 && feet[k][3] === prev[k][3]) {
                slip += (feet[k][2] - prev[k][2]) / dt;
                n++;
              }
            }
          }
          prev = feet;
        }
        // a foot on the ground barely moves (it used to slide at ~70% of the walking speed); jogging is
        // allowed a little skid at touch-down
        expect(n).toBeGreaterThan(sp > 3 ? 100 : 250);
        expect(Math.abs(slip / n)).toBeLessThan(sp * (sp > 3 ? 0.25 : 0.06));
      }
    }
  }, 120000);
});
