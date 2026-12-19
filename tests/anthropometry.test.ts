import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  adultAge, bmiAtQuantile, bmiClass, CORR, FACE_PARAMS, FACE_RANGE, faceShape, KEYS, meanOf, MESH, packFace, Phi, PhiInv,
  P_HI, P_LO, R_USED, samplePerson, skinCdf, skinFromSim, stream, TABLE, unpackFace, Z_BOUND,
} from '../src/render/anthropometry';
import type { Key, Sex } from '../src/render/anthropometry';
import { refineLook, TOP } from '../src/render/peopleLook';
import type { LookHost } from '../src/render/peopleLook';
import { bodySpec, EYE_R, eyeCentres, field, makeBodyType } from '../src/render/peopleMesh';

// Ultra people (render-only): bodies and faces from population statistics (anthropometry.ts).

/** SD of a standard normal squeezed into its 2nd-98th percentile (numerically). */
function squeezedSD(): number {
  let s = 0, s2 = 0;
  const n = 20000;
  for (let i = 0; i < n; i++) {
    const z = PhiInv(P_LO + (P_HI - P_LO) * ((i + 0.5) / n));
    s += z;
    s2 += z * z;
  }
  return Math.sqrt(s2 / n - (s / n) ** 2);
}

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a: number[]) => {
  const m = mean(a);
  return Math.sqrt(mean(a.map((x) => (x - m) ** 2)));
};
function corr(a: number[], b: number[]): number {
  const ma = mean(a), mb = mean(b);
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - ma) * (b[i] - mb);
  return s / a.length / (sd(a) * sd(b));
}

describe('anthropometric people', () => {
  it('match the table: means, SDs (inside the 2nd-98th percentile) and correlation signs', () => {
    const k = squeezedSD();
    expect(k).toBeGreaterThan(0.85);
    expect(k).toBeLessThan(0.93);
    for (const sex of [0, 1] as Sex[]) {
      const S: Record<string, number[]> = {};
      for (let i = 0; i < 5000; i++) {
        const p = samplePerson(i * 7 + 1, sex, 40);
        for (const key of KEYS) (S[key] ??= []).push(p.meas[key]);
        (S.zbmi ??= []).push(p.z.bmi);
      }
      for (const key of KEYS) {
        if (key === 'neck' || key === 'hip' || key === 'gon') continue; // body fat adds to these
        const t = TABLE[key];
        expect(Math.abs(mean(S[key]) - t.m[sex])).toBeLessThan(0.07 * t.sd[sex]);
        expect(sd(S[key]) / (t.sd[sex] * k)).toBeGreaterThan(0.93);
        expect(sd(S[key]) / (t.sd[sex] * k)).toBeLessThan(1.07);
      }
      for (const [a, b, r] of CORR) {
        if (r < 0.25 || a === 'bmi' || b === 'bmi') continue;
        expect(corr(S[a], S[b])).toBeGreaterThan(r * 0.3);
      }
      expect(corr(S.zbmi, S.neck)).toBeGreaterThan(0.3);
    }
    // the correlation matrix is used as set (positive definite without shrinking)
    expect(R_USED[0][KEYS.indexOf('arm')]).toBeCloseTo(CORR.find((c) => c[0] === 'stature' && c[1] === 'arm')![2], 6);
  }, 120000);

  it('are deterministic per person and stay inside the 2nd-98th percentile', () => {
    expect(samplePerson(1234, 0, 33)).toEqual(samplePerson(1234, 0, 33));
    expect(samplePerson(1234, 0, 33).meas.stature).not.toBe(samplePerson(1235, 0, 33).meas.stature);
    for (let i = 0; i < 3000; i++) {
      const p = samplePerson(i, (i & 1) as Sex, 20 + (i % 60));
      for (const key of KEYS) expect(Math.abs(p.z[key])).toBeLessThanOrEqual(Z_BOUND + 1e-9);
    }
  });

  it('stature and BMI: ABS-style means, healthier-than-real shares, no extremes and no pile-up', () => {
    const st: number[][] = [[], []];
    const cls: Record<string, number> = {};
    const bm: number[][] = [[], []];
    let n = 0, nearH = 0, nearB = 0;
    const young: number[] = [], older: number[] = [], youngH: number[] = [], oldH: number[] = [];
    for (let i = 0; i < 10000; i++) {
      const sex = (i & 1) as Sex;
      const years = adultAge(stream(i, 99)());
      const p = samplePerson(i, sex, years);
      n++;
      cls[bmiClass(p.bmi)] = (cls[bmiClass(p.bmi)] ?? 0) + 1;
      bm[sex].push(p.bmi);
      // height inside its 2nd-98th percentile for the sex and age
      const m = meanOf('stature', sex, years), s = TABLE.stature.sd[sex];
      const lo = m + s * PhiInv(P_LO), hi = m + s * PhiInv(P_HI);
      expect(p.meas.stature).toBeGreaterThanOrEqual(lo - 1e-6);
      expect(p.meas.stature).toBeLessThanOrEqual(hi + 1e-6);
      if (Math.min(p.meas.stature - lo, hi - p.meas.stature) < hi * 0.001) nearH++;
      const blo = bmiAtQuantile(P_LO, sex, years), bhi = bmiAtQuantile(P_HI, sex, years);
      expect(p.bmi).toBeGreaterThanOrEqual(blo - 1e-6);
      expect(p.bmi).toBeLessThanOrEqual(bhi + 1e-6);
      if (Math.min(p.bmi - blo, bhi - p.bmi) < bhi * 0.001) nearB++;
      if (years >= 40 && years < 41) st[sex].push(p.meas.stature);
      if (years < 30) (young.push(p.bmi), youngH.push(p.meas.stature - (sex ? 1618 : 1755)));
      if (years >= 55 && years < 75) (older.push(p.bmi), oldH.push(p.meas.stature - (sex ? 1618 : 1755)));
    }
    expect(nearH / n).toBeLessThan(0.01);
    expect(nearB / n).toBeLessThan(0.01);
    // shares: ~2% underweight, ~48% healthy, ~31% overweight, ~19% obese
    const share = (c: string) => (cls[c] ?? 0) / n;
    expect(Math.abs(share('under') - 0.02)).toBeLessThan(0.015);
    expect(Math.abs(share('healthy') - 0.48)).toBeLessThan(0.03);
    expect(Math.abs(share('over') - 0.31)).toBeLessThan(0.03);
    expect(Math.abs(share('obese') - 0.19)).toBeLessThan(0.03);
    // men a bit heavier; weight rises with age; older adults shorter
    expect(mean(bm[0])).toBeGreaterThan(mean(bm[1]));
    expect(mean(older)).toBeGreaterThan(mean(young) + 1);
    expect(mean(oldH)).toBeLessThan(mean(youngH));
    // stature at 40: men ~175.5 cm, women ~161.8 cm
    expect(Math.abs(mean(st[0]) - 1755)).toBeLessThan(15);
    expect(Math.abs(mean(st[1]) - 1618)).toBeLessThan(15);
  }, 120000);

  it('age: noses and ears grow, lips thin, lids and brows droop; a median age near 38', () => {
    const at = (key: Key, years: number) => mean(Array.from({ length: 800 }, (_, i) => samplePerson(i, 0, years).meas[key]));
    expect(at('noseL', 72)).toBeGreaterThan(at('noseL', 25));
    expect(at('earL', 72)).toBeGreaterThan(at('earL', 25) + 4);
    expect(at('lipU', 72)).toBeLessThan(at('lipU', 25));
    expect(at('fissH', 72)).toBeLessThan(at('fissH', 25));
    expect(at('browEye', 72)).toBeLessThan(at('browEye', 25));
    const ages = Array.from({ length: 4001 }, (_, i) => adultAge(stream(i, 5)())).sort((a, b) => a - b);
    expect(ages[2000]).toBeGreaterThan(36);
    expect(ages[2000]).toBeLessThan(40);
    expect(ages[0]).toBeGreaterThanOrEqual(18);
    expect(ages[4000]).toBeLessThanOrEqual(81);
  });

  it('keep the eye line near half the head height, and pack losslessly enough for the shader', () => {
    for (let i = 0; i < 2000; i++) {
      const sex = (i & 1) as Sex;
      const f = faceShape(samplePerson(i, sex, adultAge(stream(i, 1)())));
      // head-local (about the head joint at 1.585): vertex, pupils, chin (moved by the lower-face morph)
      const top = sex ? 0.1988 : 0.2077, eye = sex ? 0.0778 : 0.0815, chin = (sex ? -0.0331 : -0.036) - (f.morph.lowF * FACE_RANGE.lowF) / 1000;
      const frac = (top - eye) / (top - chin);
      expect(frac).toBeGreaterThan(0.45);
      expect(frac).toBeLessThan(0.55);
      for (const s of f.head) {
        expect(s).toBeGreaterThan(0.82);
        expect(s).toBeLessThan(1.12);
      }
      const o = new Float32Array(32);
      o[3] = 14; o[7] = 9; o[15] = 4; o[19] = 3; o[23] = 2; o[27] = 47; o[31] = 511;
      o[24] = -0.06; o[25] = 0.97; o[26] = 0.55; o[28] = 0.3; o[29] = 0.67;
      const before = Float32Array.from(o);
      packFace(o, f.morph);
      const back = unpackFace(o);
      FACE_PARAMS.forEach((k, j) => expect(Math.abs(back[j] - f.morph[k])).toBeLessThan(1 / 127 + 1e-6));
      for (const s of [3, 7, 15, 19, 23, 27, 31]) expect(Math.trunc(o[s] + 0.5)).toBe(before[s]);
      for (const s of [24, 25, 26, 28, 29]) expect(Math.abs(o[s] - before[s])).toBeLessThan(0.0051);
    }
  });

  it('skin tones: a diverse, continuous mix; the face never depends on the tone', () => {
    const u = Array.from({ length: 6000 }, (_, i) => skinFromSim(i % 6, stream(i, 3)()));
    const deep = u.filter((x) => x > 0.6).length / u.length;
    expect(deep).toBeGreaterThan(0.03);
    expect(deep).toBeLessThan(0.12);
    expect(u.filter((x) => x < 0.2).length / u.length).toBeGreaterThan(0.5);
    expect(skinCdf(1)).toBeCloseTo(1, 5);
    // lighter sim tones stay lighter
    expect(skinFromSim(0, 0.9)).toBeLessThan(skinFromSim(5, 0.1));
    // the same person with any sim tone: the same face and body
    const looks = [0.9, 0.58, 0.15].map((red) => {
      const o = new Float32Array(32);
      o[3] = TOP.tee; o[8] = red; o[9] = red * 0.7; o[10] = red * 0.5; o[29] = 0.4; o[30] = 0.3;
      const h: LookHost = { sex: 0, height: 1, build: 1, belly: 1, hair: 'crop', hairCol: new THREE.Color(), hat: null, hatCol: new THREE.Color(), glasses: false, seed: 0.3, outfit: o };
      refineLook(h, 777);
      return h;
    });
    for (const h of looks) expect(h.face).toEqual(looks[0].face);
    expect(looks[0].outfit[8]).toBeGreaterThan(looks[2].outfit[8]);
  });

  it('the base head sculpt still measures what MESH says', () => {
    for (const sex of [0, 1] as Sex[]) {
      const spec = bodySpec(makeBodyType(sex));
      const F = (x: number, y: number, z: number) => field(spec, x, y, z, { regions: 2, stubs: false });
      const hit = (o: number[], d: number[]) => {
        let t = 0;
        for (let i = 0; i < 4000 && t < 0.4; i++) {
          const f = F(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t);
          if (f < 0.0002) return t;
          t += Math.max(0.0002, f * 0.5);
        }
        return NaN;
      };
      const maxX = (y0: number, y1: number, z0: number, z1: number) => {
        let m = 0;
        for (let y = y0; y <= y1; y += 0.004) for (let z = z0; z <= z1; z += 0.004) {
          const t = hit([0.25, y, z], [-1, 0, 0]);
          if (t === t) m = Math.max(m, 0.25 - t);
        }
        return m * 2000;
      };
      expect(Math.abs(maxX(1.68, 1.78, -0.1, 0.0) - MESH.headB[sex])).toBeLessThan(4);
      expect(Math.abs(maxX(1.63, 1.67, 0.018, 0.05) - MESH.zyg[sex])).toBeLessThan(5);
      expect(Math.abs(maxX(1.565, 1.59, -0.03, 0.0) - MESH.gon[sex])).toBeLessThan(5);
      const ipd = eyeCentres(makeBodyType(sex))[0][0] * 2000;
      expect(Math.abs(ipd - MESH.ipd[sex])).toBeLessThan(1);
      // chin (gnathion) and the vertex where the eye-line test assumes them
      let gy = 9;
      for (let z = 0.06; z < 0.1; z += 0.004) {
        const t = hit([0, 1.45, z], [0, 1, 0]);
        if (t === t) gy = Math.min(gy, 1.45 + t);
      }
      expect(Math.abs(gy - 1.585 - (sex ? -0.0331 : -0.036))).toBeLessThan(0.003);
      const top = 2.1 - hit([0, 2.1, 0], [0, -1, 0]);
      expect(Math.abs(top - 1.585 - (sex ? 0.1988 : 0.2077))).toBeLessThan(0.003);
      // midline profile: nasion (deepest point between the eyes), subnasale (deepest point under the nose)
      const front = (x: number, y: number) => 0.3 - hit([x, y, 0.3], [0, 0, -1]);
      const prof: [number, number][] = [];
      for (let y = 1.54; y < 1.76; y += 0.001) prof.push([y, front(0, y)]);
      const ext = (a: number, b: number, sign: number) =>
        prof.filter(([y]) => y >= a && y <= b).reduce((m, p) => (sign * p[1] > sign * m[1] ? p : m));
      const prn = ext(1.62, 1.66, 1), n = ext(1.665, 1.695, -1), sn = ext(1.605, prn[0], -1);
      const noseL = (n[0] - sn[0]) * 1000, lowF = (sn[0] - gy) * 1000;
      expect(Math.abs(noseL - MESH.noseL[sex])).toBeLessThan(3);
      expect(Math.abs(lowF - MESH.lowF[sex])).toBeLessThan(3);
      expect(Math.abs((n[0] - gy) * 1000 - MESH.faceH[sex])).toBeLessThan(4);
      // no long mid-face over a short jaw (the old sculpt: nose 63 mm over a 59 mm lower face)
      expect(noseL / lowF).toBeGreaterThan(0.7);
      expect(noseL / lowF).toBeLessThan(0.97);
      // eyes not sunk under a heavy brow: cornea a few mm behind the brow, the cheek and the nasion
      const ec = eyeCentres(makeBodyType(sex))[0], cornea = ec[2] + EYE_R, mm = (v: number) => (v - cornea) * 1000;
      expect(mm(front(0.032, 1.693))).toBeGreaterThan(2);
      expect(mm(front(0.032, 1.693))).toBeLessThan(9);
      expect(mm(front(0.032, 1.64))).toBeLessThan(8);
      expect(mm(n[1])).toBeLessThan(19);
    }
  }, 120000);
});

// keep Phi referenced for readers of the module's API
void Phi;
