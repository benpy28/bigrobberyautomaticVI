import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BOT, fleshy, nearSkin, refineLook, TOP } from '../src/render/peopleLook';
import type { LookHost } from '../src/render/peopleLook';
import { PeopleRendererHD } from '../src/render/peopleHD';
import { B, bodySpec, buildBody, buildHair, buildHat, eyeCentres, makeBodyType, P, SKIRT_LEN, SKIRT_TOP, skirtBack, skirtShape } from '../src/render/peopleMesh';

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
      // (measured shoulders and arms on the rig: women's run wider and longer than the base sculpt's)
      for (const k of [l.shW, l.hipW, l.legK, l.armK, l.torsoK, l.neckK]) {
        expect(k).toBeGreaterThan(0.8);
        expect(k).toBeLessThan(1.3);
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
      expect(Math.abs(hsl.h - pink)).toBeLessThan(0.05);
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

describe('clothes always cover', () => {
  it('the skirt shell contains the hips and thighs it covers (nothing pokes through)', () => {
    for (const lod of [2, 1] as const) {
      const bt = makeBodyType(1);
      const g = buildBody(bodySpec(bt), lod);
      const shape = skirtShape(bt);
      const pos = g.getAttribute('position');
      const part = g.getAttribute('aPart');
      let n = 0, worst = 0, wp: number[] = [];
      for (let i = 0; i < pos.count; i++) {
        const pt = Math.round(part.getX(i));
        if (pt !== P.torso && pt !== P.pelvis && pt !== P.thigh) continue;
        const y = pos.getY(i);
        if (y > SKIRT_TOP - 0.01 || y < SKIRT_TOP - SKIRT_LEN + 0.02) continue;
        const t = (SKIRT_TOP - y) / SKIRT_LEN;
        // the mesh: rings at rows, straight between them, fold troughs 3.5% in
        const rows = 6, k = Math.min(rows - 1, Math.floor(t * rows)), u = t * rows - k;
        const a0 = shape(k / rows), a1 = shape((k + 1) / rows), fold = 1 - 0.035 * t;
        const rx = (a0[0] + (a1[0] - a0[0]) * u) * fold, rz = (a0[1] + (a1[1] - a0[1]) * u) * fold;
        const zc = pos.getZ(i) + 0.01;
        const rzz = zc < 0 ? rz + skirtBack(t) : rz;
        const e = Math.hypot(pos.getX(i) / rx, zc / rzz);
        if (e > worst) wp = [pt, pos.getX(i), y, pos.getZ(i), rx, rz].map((v) => +v.toFixed(3));
        worst = Math.max(worst, e);
        n++;
      }
      expect(n).toBeGreaterThan(30);
      // inside the shell everywhere, even the 6-ring skirt the mid and far LODs wear
      expect(worst, `worst point ${wp}`).toBeLessThan(1);
    }
  }, 300000);

  it('no garment is skin-coloured on its wearer (a tan suit on tan skin reads as naked)', () => {
    const tans = [0xc8a27a, 0xa47a55, 0x8a6a4a, 0x6b4a32, 0xd9b89a, 0x4a3020, 0xb08968];
    let moved = 0, skinOk = 0;
    for (let f = 1; f <= 1200; f++) {
      const h = host(f * 17 + 3);
      // the sim hands out plenty of browns, beiges and tans
      const c = new THREE.Color(tans[f % tans.length]);
      if (f % 2) { h.outfit[0] = c.r; h.outfit[1] = c.g; h.outfit[2] = c.b; } else { h.outfit[4] = c.r; h.outfit[5] = c.g; h.outfit[6] = c.b; }
      const before = nearSkin(h.outfit, f % 2 ? 0 : 4);
      refineLook(h, f * 17 + 3);
      expect(nearSkin(h.outfit, 0)).toBe(false);
      expect(nearSkin(h.outfit, 4)).toBe(false);
      // flesh colours (peach, tan, nude...) never on a torso or hips, whoever wears them
      expect(fleshy(h.outfit, 0)).toBe(false);
      expect(fleshy(h.outfit, 4)).toBe(false);
      if (fleshy(h.outfit, 8)) skinOk++;
      if (before) moved++;
    }
    expect(moved).toBeGreaterThan(20); // the check really had something to do
    expect(skinOk).toBeGreaterThan(1200 * 0.95); // and the flesh test does recognise real skin
  });

  it('a skirt shell is drawn exactly for skirts and dresses on women', () => {
    for (let f = 1; f <= 300; f++) {
      const h = host(f * 13 + 5);
      h.sex = 1;
      h.outfit[11] = 1;
      h.outfit[7] = f % 2 ? BOT.skirt : BOT.dressBot;
      if (f % 2 === 0) h.outfit[3] = TOP.dress;
      refineLook(h, f * 13 + 5);
      const bot = h.outfit[7];
      expect(h.skirt).toBe(bot === BOT.skirt || bot === BOT.dressBot);
    }
    const m = host(8);
    m.outfit[7] = BOT.jeans;
    refineLook(m, 8);
    expect(m.skirt).toBe(false);
  });
});

describe('anatomy', () => {
  // front profile of a body: the furthest-forward point near (x, y)
  const front = (pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, part: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, parts: number[], x: number, y: number, r = 0.012) => {
    let z = -1;
    for (let i = 0; i < pos.count; i++) {
      if (!parts.includes(Math.round(part.getX(i)))) continue;
      if (Math.abs(pos.getX(i) - x) < r && Math.abs(pos.getY(i) - y) < r) z = Math.max(z, pos.getZ(i));
    }
    return z;
  };

  it('men have flat chests, women a modest bust', () => {
    const bust: number[] = [];
    for (const sex of [0, 1] as const) {
      const g = buildBody(bodySpec(makeBodyType(sex)), 1);
      const pos = g.getAttribute('position'), part = g.getAttribute('aPart');
      // how far the chest stands proud of the sternum, at its fullest
      let most = 0;
      for (let y = 1.24; y <= 1.34; y += 0.01) {
        const mid = front(pos, part, [P.torso], 0, y);
        const side = Math.max(front(pos, part, [P.torso], 0.06, y), front(pos, part, [P.torso], -0.06, y));
        most = Math.max(most, side - mid);
      }
      bust.push(most);
    }
    expect(bust[0]).toBeLessThan(0.006); // pecs: planes, not mounds
    expect(bust[1]).toBeGreaterThan(0.006);
    expect(bust[1]).toBeLessThan(0.03); // modest
  }, 300000);

  it('faces have adult proportions (eyes at half height, a real lower face)', () => {
    for (const sex of [0, 1] as const) {
      const bt = makeBodyType(sex);
      const g = buildBody(bodySpec(bt), 1);
      const pos = g.getAttribute('position'), part = g.getAttribute('aPart');
      let top = -1, chin = 9;
      for (let i = 0; i < pos.count; i++) {
        if (Math.round(part.getX(i)) !== P.head) continue;
        top = Math.max(top, pos.getY(i));
        if (Math.abs(pos.getX(i)) < 0.012 && pos.getZ(i) > 0.05) chin = Math.min(chin, pos.getY(i));
      }
      const eye = eyeCentres(bt)[0][1];
      const k = (eye - chin) / (top - chin);
      expect(k).toBeGreaterThan(0.45);
      expect(k).toBeLessThan(0.535);
      // eyes to chin is a good half of the head (no squashed lower face)
      expect(eye - chin).toBeGreaterThan(0.11 * (sex ? 0.955 : 1));
    }
  }, 300000);

  it('people given the same colour by the sim still look different', () => {
    let same = 0;
    const n = 300;
    for (let f = 0; f < n; f++) {
      const a = host(2 * f * 7 + 1), b = host(2 * f * 7 + 15); // both pink tops
      refineLook(a, 2 * f * 7 + 1);
      refineLook(b, 2 * f * 7 + 15);
      const ca = new THREE.Color(a.outfit[0], a.outfit[1], a.outfit[2]).convertLinearToSRGB();
      const cb = new THREE.Color(b.outfit[0], b.outfit[1], b.outfit[2]).convertLinearToSRGB();
      const d = Math.hypot(ca.r - cb.r, ca.g - cb.g, ca.b - cb.b);
      if (d < 0.08 && a.outfit[3] === b.outfit[3]) same++;
    }
    expect(same / n).toBeLessThan(0.08);
  });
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
