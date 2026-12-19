import { describe, expect, it } from 'vitest';
import { bodySpec, buildBody, EYE_Y, FACIAL_HAIR, faceUnwarp, field, makeBodyType } from '../src/render/peopleMesh';
import { beardFlow, beardLength, beardMask, beardUnion, browRegion, FH_PART, layLock, newFacialHair, scatter } from '../src/render/peopleFacialHair';
import { HEAD_GLSL } from '../src/render/peopleHead';
const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, e: string): string };

// Ultra / desktop High facial hair: beard, lashes and brows as locks in the near body mesh (pure geometry;
// the vertex shader picks this person's style and opens the ribbons to face the camera).

const hp = (x: number, y: number, z: number, fem = 0) => {
  const hs = 1 + (0.955 - 1) * fem;
  const pivot = 1.585 + (EYE_Y - 1.585) * hs;
  return [x / hs, (faceUnwarp(y, pivot) - 1.585) / hs, (z + 0.01) / hs];
};

/** The numbers in a function's source, in order (for keeping a TS twin in step with its GLSL). */
function numbersOf(src: string, name: string, lang: 'glsl' | 'ts'): number[] {
  const at = src.indexOf(lang === 'glsl' ? `float ${name}(` : `export function ${name}(`);
  expect(at).toBeGreaterThanOrEqual(0);
  let depth = 0, i = src.indexOf('{', at), end = i;
  for (; end < src.length; end++) {
    if (src[end] === '{') depth++;
    else if (src[end] === '}' && --depth === 0) break;
  }
  const body = src.slice(i, end).replace(/\/\/[^\n]*/g, '');
  return (body.match(/(?<![\w.])\d+\.\d+|(?<![\w.])\d+(?![\w.])/g) ?? []).map(Number);
}

describe('beard mask', () => {
  it('keeps step with the shader (pplBeardMask)', () => {
    const ts = fs.readFileSync(new URL('../src/render/peopleFacialHair.ts', import.meta.url), 'utf8');
    const g = numbersOf(HEAD_GLSL, 'pplBeardMask', 'glsl');
    const t = numbersOf(ts, 'beardMask', 'ts');
    // (the TS spells the GLSL's mix(a, b, x) as a + (b - a) * x: every GLSL number is in the TS)
    const strip = (a: number[]) => a.filter((x) => ![0, 1, 2, 3, 4, 5].includes(x));
    const tsn = strip(t);
    for (const x of strip(g)) expect(tsn).toContain(x);
  });
  it('covers the cheeks, chin and upper lip, never the lips, eyes or forehead', () => {
    // a full beard: the cheek low down, the chin, under the jaw
    expect(beardMask(0.045, 0.0, 0.06, 2)).toBeGreaterThan(0.9);
    expect(beardMask(0.0, -0.045, 0.08, 2)).toBeGreaterThan(0.8);
    // the moustache over the upper lip (every style but stubble has one)
    for (const st of [2, 3, 4, 5]) expect(beardMask(0.008, 0.016, 0.098, st)).toBeGreaterThan(0.8);
    // the lips, the eyes, the forehead, the nose
    for (const st of [1, 2, 3, 4, 5]) {
      expect(beardMask(0.0, -0.0005, 0.105, st)).toBeLessThan(0.01);
      expect(beardMask(0.032, 0.0815, 0.07, st)).toBeLessThan(0.01);
      expect(beardMask(0.0, 0.14, 0.08, st)).toBeLessThan(0.01);
    }
    // a goatee leaves the cheeks bare, a moustache the chin
    expect(beardMask(0.05, 0.01, 0.05, 4)).toBeLessThan(0.05);
    expect(beardMask(0.0, -0.045, 0.08, 5)).toBeLessThan(0.05);
    // the union holds every style
    for (const p of [[0.045, 0.0, 0.06], [0.0, -0.045, 0.08], [0.008, 0.016, 0.098], [0.02, -0.03, 0.08]]) {
      for (const st of [2, 3, 4, 5]) expect(beardUnion(p[0], p[1], p[2])).toBeGreaterThanOrEqual(beardMask(p[0], p[1], p[2], st));
    }
  });
  it('grows down the cheeks, down and out on the moustache, back under the jaw', () => {
    const d = [0, 0, 0];
    beardFlow(0.045, 0.01, 0.06, 0.3, d);
    expect(d[1]).toBeLessThan(-0.8);
    beardFlow(0.015, 0.016, 0.098, 0.6, d);
    expect(d[1]).toBeLessThan(0);
    expect(d[0]).toBeGreaterThan(0.2); // out (the left side: +x)
    beardFlow(-0.015, 0.016, 0.098, 0.6, d);
    expect(d[0]).toBeLessThan(-0.2);
    beardFlow(0.0, -0.07, 0.03, -0.9, d);
    expect(d[2]).toBeLessThan(-0.5);
    // longest on the chin
    expect(beardLength(0, -0.045, 0.08)).toBeGreaterThan(beardLength(0.05, 0.04, 0.05));
  });
});

describe('locks', () => {
  it('lays a ribbon of vertex pairs at one point, tapering to the tip, its sides signed', () => {
    const out = newFacialHair();
    layLock(out, FH_PART.beard, { p: [0, 1.6, 0.1], n: [0, 0, 1] }, [0, -1, 0], 0.5, [0, -0.2, 0], 0.02, 3, 0.001, 0.0008, 0, null);
    expect(out.pos.length / 3).toBe(8);
    expect(out.idx.length).toBe(18);
    for (let i = 0; i < 4; i++) {
      const a = i * 2, b = a + 1;
      expect(out.pos.slice(a * 3, a * 3 + 3)).toEqual(out.pos.slice(b * 3, b * 3 + 3));
      expect(Math.sign(out.w[a])).toBe(-1);
      expect(Math.sign(out.w[b])).toBe(1);
      expect(out.t[a]).toBeCloseTo(i / 3);
      if (i > 1) expect(Math.abs(out.w[a])).toBeLessThanOrEqual(Math.abs(out.w[a - 2]) + 1e-9);
      expect(out.root.slice(a * 3, a * 3 + 3)).toEqual([0, 1.6, 0.1]);
    }
    // the root under the skin, the tip off it and lower (it grows down)
    expect(out.pos[2]).toBeLessThan(0.1);
    expect(out.pos[7 * 3 + 2]).toBeGreaterThan(0.1);
    expect(out.pos[7 * 3 + 1]).toBeLessThan(1.6);
  });
  it('scatters points no closer than the spacing', () => {
    // a 2 cm square of two triangles
    const pos = [0, 0, 0, 0.02, 0, 0, 0.02, 0.02, 0, 0, 0.02, 0];
    const nrm = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
    let s = 1;
    const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const pts = scatter(pos, nrm, [0, 1, 2, 0, 2, 3], 2e6, 0.002, () => true, rand);
    expect(pts.length).toBeGreaterThan(40);
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++) expect(Math.hypot(pts[i].p[0] - pts[j].p[0], pts[i].p[1] - pts[j].p[1])).toBeGreaterThanOrEqual(0.002);
  });
});

describe('facial hair on the near body', () => {
  for (const sex of [0, 1] as const) {
    it(`${sex ? 'woman' : 'man'}: lashes and brows${sex ? '' : ' and the beard'}, in place and within budget`, () => {
      const spec = bodySpec(makeBodyType(sex));
      const g = buildBody(spec, 0);
      const part = g.getAttribute('aPart'), pos = g.getAttribute('position'), aux = g.getAttribute('aAux'), t = g.getAttribute('aLimb'), w = g.getAttribute('aAO');
      const count: Record<number, number> = { [FH_PART.beard]: 0, [FH_PART.lash]: 0, [FH_PART.brow]: 0 };
      const fhead = (x: number, y: number, z: number) => field(spec, x, y, z, { regions: 2, stubs: true });
      for (let v = 0; v < part.count; v++) {
        const pt = part.getX(v);
        if (pt < 12) continue;
        count[pt]++;
        const rx = aux.getX(v), ry = aux.getY(v), rz = aux.getZ(v);
        const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
        expect(Number.isFinite(x + y + z + w.getX(v))).toBe(true);
        expect(Math.abs(w.getX(v))).toBeLessThan(0.0015);
        const tv = t.getX(v);
        expect(tv).toBeGreaterThanOrEqual(0);
        expect(tv).toBeLessThanOrEqual(1);
        // no lock reaches further than a beard does from its root
        expect(Math.hypot(x - rx, y - ry, z - rz)).toBeLessThan(0.035);
        const h = hp(rx, ry, rz, sex);
        if (pt === FH_PART.beard) {
          expect(sex).toBe(0);
          expect(beardUnion(h[0], h[1], h[2])).toBeGreaterThan(0.02);
          // the locks lie on (just off) the skin, never sunk into the face past the root
          if (tv > 0.3) expect(fhead(x, y, z)).toBeGreaterThan(-0.0008);
        } else if (pt === FH_PART.brow) {
          expect(browRegion(h[0], h[1], h[2])).toBe(true);
          if (tv > 0.3) expect(fhead(x, y, z)).toBeGreaterThan(-0.0008);
        } else {
          // lashes: on the lids' edge, the tips in front of the eye
          expect(Math.abs(Math.abs(rx) - 0.032 * (sex ? 0.955 : 1))).toBeLessThan(0.02);
          if (tv === 1) expect(z).toBeGreaterThan(rz);
        }
      }
      expect(count[FH_PART.lash] / 2).toBeGreaterThan(30);
      expect(count[FH_PART.brow]).toBeGreaterThan(400);
      if (sex === 0) expect(count[FH_PART.beard]).toBeGreaterThan(6000);
      else expect(count[FH_PART.beard]).toBe(0);
      // the budget: what the near level adds per head
      expect(FACIAL_HAIR.tris).toBeLessThan(sex ? 6000 : 26000);
    });
  }
});
