/**
 * Ultra bark: one material (one program) for every modelled tree trunk, branch and palm stem.
 * Everything is procedural in the fragment shader, per bark kind (a vertex attribute, so
 * one program serves every species):
 *
 * - London plane: bark shedding in jigsaw plates (warped Worley cells, 8-14 cm, smaller higher up)
 *   with crisp cracked edges and a lifted rim, each plate cream-yellow (fresh), olive, grey-green,
 *   grey or tan, in larger patches, finely mottled inside.
 * - Linden / elm: deep, flat-topped ridges split by narrow interlacing furrows, dark grey-brown,
 *   cross-cracked; maple: the same, finer, shallower and greyer.
 * - Queen palm: smooth grey stem with irregular raised leaf-scar rings, slight bulges,
 *   short horizontal cracks, weathered patches.
 * - Date palm: the diamond leaf-base "boots" (the same pattern the geometry is knobbed with),
 *   dark fibre-packed crevices between them.
 *
 * Coordinates: `aTube` (metres along the tube, angle round, radius) is turned into a straightened
 * cylinder (r cos a, along, r sin a), so the pattern is to scale on every branch, seamless round
 * it, and never stretches along tapering limbs. A per-tree offset from the instance's position
 * keeps neighbours different. Relief is a height in metres turned into a normal with screen-space
 * derivatives (the bump-map maths); furrows and plate edges are darkened as cavities. Moss and
 * lichen grow on one side and round the foot, with a damp band at the bottom. Detail finer than
 * a pixel fades to its average (fwidth of the pattern coordinate), so nothing shimmers far off.
 * Pieces of the same models that are not bark (kind -1: palm crownshaft, dates) keep their
 * vertex colour and roughness.
 */
import * as THREE from 'three';

export const BARK_PLANE = 0;
export const BARK_LINDEN = 1;
export const BARK_MAPLE = 2;
export const BARK_QUEEN = 3;
export const BARK_DATE = 4;

const PARS = /* glsl */ `
varying vec4 vBTube;
varying vec3 vBC;
varying vec3 vBN;
varying vec2 vBRM;
varying float vBY;
float bH1(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 bH3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float bN(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bH1(i), bH1(i + vec3(1, 0, 0)), f.x), mix(bH1(i + vec3(0, 1, 0)), bH1(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(bH1(i + vec3(0, 0, 1)), bH1(i + vec3(1, 0, 1)), f.x), mix(bH1(i + vec3(0, 1, 1)), bH1(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// Worley: distance to the nearest and second-nearest feature point, and the nearest cell.
vec2 bCell(vec3 p, out vec3 cid) {
  vec3 i = floor(p); vec3 f = fract(p);
  float d1 = 9.0; float d2 = 9.0; cid = i;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 r = g + bH3(i + g) * 0.9 + 0.05 - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; cid = i + g; } else if (d < d2) { d2 = d; }
  }
  return sqrt(vec2(d1, d2));
}
// A narrow line where n crosses 0.5, widened (and faded) by its own screen footprint.
float bLine(float n, float w) {
  float fw = fwidth(n);
  return (1.0 - smoothstep(0.0, w + fw, abs(n - 0.5))) * (1.0 - smoothstep(0.08, 0.35, fw));
}
`;

const FRAG = /* glsl */ `
float bHgt = 0.0;
float bRough = vBRM.x;
float bKind = vBTube.w;
if (bKind > -0.5) {
  vec3 bc = vBC;
  float bFw = max(length(fwidth(bc)), 1e-5);
  float y = vBY;
  vec3 alb;
  float cav = 1.0;
  float lichenAmt = 1.0;
  if (bKind < 0.5) {
    // ---- London plane: the outer bark flakes off in thin jigsaw plates (warped Worley cells with
    // crisp edges), smaller higher up the trunk. Each plate is its own shade (patches of them
    // grouped): fresh cream-yellow where an old plate has just fallen (a little lower, no lip),
    // olive, grey-green, grey and tan on the older ones, each mottled finely inside. The edge of an
    // older plate is a dark hairline crack with a slightly lifted, light-catching rim inside it.
    float sc = mix(7.0, 13.0, smoothstep(0.6, 6.0, y));
    vec3 q = bc * vec3(sc, sc * 0.75, sc);
    q += (vec3(bN(q * 0.7), bN(q * 0.7 + 5.3), bN(q * 0.7 + 9.1)) - 0.5) * 0.9;
    q += (vec3(bN(q * 2.7 + 2.0), bN(q * 2.7 + 7.0), bN(q * 2.7 + 3.0)) - 0.5) * 0.3;
    vec3 cid;
    vec2 F = bCell(q, cid);
    float gap = F.y - F.x;
    float ch = bH1(cid + 0.37);
    float plateFade = 1.0 - smoothstep(0.012, 0.045, bFw);
    float fineFade = 1.0 - smoothstep(0.0015, 0.006, bFw);
    float ew = fwidth(gap) * 1.2;
    float pk = fract(ch * 0.6 + bN(bc * 2.4 + 3.0) * 0.85);
    bool fresh = pk < 0.2;
    float crack = (1.0 - smoothstep(0.0, 0.035 + ew, gap)) * (fresh ? 0.45 : 1.0);
    float lip = fresh ? 0.0 : smoothstep(0.03 + ew, 0.07 + ew, gap) * (1.0 - smoothstep(0.08 + ew, 0.17 + ew, gap));
    vec3 cream = mix(vec3(0.36, 0.33, 0.17), vec3(0.40, 0.36, 0.20), ch);
    vec3 olive = vec3(0.21, 0.205, 0.115);
    vec3 greyGreen = vec3(0.17, 0.175, 0.13);
    vec3 grey = vec3(0.165, 0.158, 0.135);
    vec3 tan = vec3(0.22, 0.17, 0.10);
    vec3 pc = fresh ? cream : pk < 0.4 ? olive : pk < 0.62 ? greyGreen : pk < 0.85 ? grey : tan;
    pc *= 0.92 + 0.16 * bH1(cid + 9.1);
    // fine mottling inside each plate (and darker specks on the old ones)
    float mot = bN(bc * 48.0 + cid) * 0.6 + bN(bc * 130.0) * 0.4;
    pc *= 1.0 + (mot - 0.5) * (fresh ? 0.12 : 0.3) * fineFade;
    pc *= 1.0 - smoothstep(0.72, 0.8, bN(bc * 95.0 + 4.0)) * (fresh ? 0.0 : 0.25) * fineFade;
    pc *= (1.0 - crack * 0.65) * (1.0 + lip * 0.14);
    vec3 avg = vec3(0.2, 0.19, 0.135);
    alb = mix(avg, pc, plateFade);
    bHgt = ((fresh ? 0.0 : 0.0009) - crack * 0.0006 + lip * 0.00045) * plateFade + (mot - 0.5) * 0.0003 * fineFade;
    cav = 1.0 - crack * 0.45 * plateFade;
    bRough = fresh ? 0.62 : 0.8 + 0.06 * ch;
    lichenAmt = 0.35;
  } else if (bKind < 2.5) {
    // ---- Linden / elm (1), maple (2): long flat-topped ridges split by deep furrows that braid
    // round them (vertically stretched Worley cells: the gaps between cells are the furrows).
    bool maple = bKind > 1.5;
    float fa = maple ? 36.0 : 24.0;
    vec3 p = bc * vec3(fa, fa / (maple ? 8.0 : 8.5), fa);
    p += (vec3(bN(p * vec3(0.3, 0.6, 0.3)), bN(p * 0.35 + 3.7), bN(p * vec3(0.3, 0.6, 0.3) + 6.1)) - 0.5) * vec3(1.4, 0.5, 1.4);
    vec3 cid;
    vec2 F = bCell(p, cid);
    float gap = F.y - F.x;
    float ch = bH1(cid);
    float fwG = fwidth(gap);
    float detailFade = 1.0 - smoothstep(0.008, 0.03, bFw);
    float wid = maple ? 0.5 : 0.55;
    float ridge = smoothstep(0.02, wid + fwG, gap);
    ridge = sqrt(ridge);
    // Cracks across the ridges: the plates break into lengths.
    float crk = bLine(bN(vec3(p.x * 0.6, p.y * 3.2 + ch * 9.0, p.z * 0.6)) , 0.03) * smoothstep(0.1, 0.4, gap) * (maple ? 0.4 : 0.8);
    float tex = bN(bc * vec3(180.0, 60.0, 180.0));
    float deep = maple ? 0.005 : 0.012;
    bHgt = (ridge * (0.8 + 0.2 * ch) - crk * 0.4) * deep * detailFade + (tex - 0.5) * 0.0007 * detailFade;
    vec3 top = maple ? vec3(0.12, 0.11, 0.098) : vec3(0.075, 0.064, 0.053);
    vec3 weathered = maple ? vec3(0.16, 0.155, 0.145) : vec3(0.115, 0.108, 0.098);
    vec3 bottom = maple ? vec3(0.04, 0.034, 0.028) : vec3(0.022, 0.018, 0.014);
    // Ridge tops are bleached grey, the flanks stay brown.
    vec3 rc = mix(top, weathered, smoothstep(0.55, 0.95, ridge) * (0.35 + 0.65 * bN(bc * vec3(12.0, 2.5, 12.0))));
    rc *= 0.82 + 0.36 * tex;
    rc *= 0.9 + 0.2 * ch;
    alb = mix(bottom, rc, mix(1.0, ridge, detailFade));
    alb *= 1.0 - crk * 0.5 * detailFade;
    vec3 avg = maple ? vec3(0.1, 0.093, 0.082) : vec3(0.06, 0.053, 0.044);
    alb = mix(avg, alb, 1.0 - smoothstep(0.03, 0.08, bFw));
    cav = 1.0 - (1.0 - ridge) * 0.5 * detailFade;
    bRough = 0.94 - ridge * 0.04;
  } else if (bKind < 3.5) {
    // ---- Queen palm: a smooth grey stem. Old leaf scars stand out as low raised rings, irregularly
    // spaced (8-20 cm), some fading out part way round, each with a crisp shadow under it; slight
    // swellings along the stem, short horizontal cracks, paler weathered patches and faint streaks.
    float wob = (bN(bc * vec3(4.0, 0.7, 4.0)) - 0.5) * 0.6;
    float ry = y * 7.0 + bN(vec3(y * 1.3, 3.0, 1.0)) * 3.0 + wob * 0.5;
    float ph = fract(ry);
    float ri = floor(ry);
    float rk = bH1(vec3(ri, 4.0, 2.0));
    float fwR = fwidth(ry);
    float ringFade = 1.0 - smoothstep(0.08, 0.3, fwR);
    float rw = 0.05 + 0.04 * rk;
    float ridge = exp(-((ph - 0.5) * (ph - 0.5)) / (rw * rw));
    float shade = (1.0 - smoothstep(0.0, 0.035 + fwR, abs(ph - (0.5 - rw * 1.2)))) * (0.4 + 0.6 * rk);
    float whole = smoothstep(0.2, 0.45, bN(vec3(bc.x * 5.0, ri * 1.7, bc.z * 5.0)) * 0.7 + rk * 0.5);
    ridge *= whole;
    shade *= whole;
    float fineFade = 1.0 - smoothstep(0.002, 0.008, bFw);
    float fine = bN(bc * 70.0) * 0.6 + bN(bc * 190.0) * 0.4;
    float bulge = bN(vec3(bc.x * 0.5, y * 0.6, bc.z * 0.5) + 2.0);
    float crk = bLine(bN(vec3(bc.x * 8.0, y * 30.0, bc.z * 8.0) + 5.0), 0.02) * smoothstep(0.58, 0.75, bN(bc * vec3(5.0, 1.2, 5.0) + 11.0)) * (1.0 - ridge);
    float streak = smoothstep(0.62, 0.85, bN(bc * vec3(14.0, 0.5, 14.0))) * (1.0 - smoothstep(0.5, 5.0, y) * 0.5);
    vec3 base = mix(vec3(0.205, 0.2, 0.185), vec3(0.165, 0.16, 0.15), bN(bc * vec3(2.0, 0.45, 2.0)));
    base = mix(base, vec3(0.27, 0.268, 0.252), smoothstep(0.62, 0.82, bN(bc * vec3(9.0, 3.5, 9.0) + 20.0)) * 0.7);
    base *= 1.0 + (bulge - 0.5) * 0.1;
    alb = base * (1.0 + (fine - 0.5) * 0.12 * fineFade);
    alb *= (1.0 + ridge * 0.07 * ringFade) * (1.0 - shade * 0.4 * ringFade) * (1.0 - crk * 0.5 * fineFade) * (1.0 - streak * 0.18);
    bHgt = (ridge * (0.0011 + 0.0011 * rk) - shade * 0.0003) * ringFade + bulge * 0.012 - crk * 0.0005 * fineFade + (fine - 0.5) * 0.00025 * fineFade;
    cav = 1.0 - (shade * 0.25 * ringFade + crk * 0.3);
    bRough = 0.8 - ridge * 0.06;
    lichenAmt = 0.3;
  } else {
    // ---- Date palm: diamond leaf-base boots, fibre in the crevices.
    float a = vBTube.y * 6.2831853;
    float jit = (bN(bc * 6.0) - 0.5) * 0.7;
    float s1 = sin(a * 6.0 + y * 5.5 + jit);
    float s2 = sin(a * 6.0 - y * 5.5 + jit * 0.8);
    float knob = abs(s1 * s2);
    float gw = 0.36 + (bN(bc * 14.0) - 0.5) * 0.4;
    float crev = 1.0 - smoothstep(gw * 0.3, gw + fwidth(s1) * 2.0, min(abs(s1), abs(s2)));
    float fibre = bN(bc * vec3(70.0, 70.0, 70.0) + vec3(0.0, bc.x * 30.0, 0.0)) * 0.5 + bN(bc * vec3(150.0, 40.0, 150.0)) * 0.5;
    float fineFade = 1.0 - smoothstep(0.002, 0.008, bFw);
    // The upper half of each boot is the cut stub of an old leaf: lighter, harder edged.
    float up = (fract((a * 6.0 + y * 5.5) / 3.14159265) - fract((a * 6.0 - y * 5.5) / 3.14159265)) * 0.5;
    float cut = smoothstep(-0.02, 0.2, up);
    vec3 boot = mix(vec3(0.065, 0.05, 0.035), vec3(0.135, 0.105, 0.075), cut);
    boot = mix(boot, boot.ggg * vec3(1.05, 1.0, 0.92), smoothstep(2.5, 0.5, y) * 0.35);
    boot *= 0.75 + 0.5 * (bN(bc * 25.0) * 0.6 + bN(bc * vec3(120.0, 30.0, 120.0)) * 0.4);
    vec3 fib = mix(vec3(0.04, 0.03, 0.02), vec3(0.12, 0.08, 0.05), fibre * fineFade + (1.0 - fineFade) * 0.4);
    alb = mix(boot, fib, crev);
    bHgt = (1.0 - crev) * (0.006 + knob * 0.008) + (fibre - 0.5) * 0.002 * fineFade * (0.3 + crev);
    cav = 1.0 - crev * 0.6;
    bRough = 0.9;
    lichenAmt = 0.2;
  }
  // ---- Weathering: lichen on the shady side, moss and street grime round the foot, damp band.
  vec3 L = normalize(vec3(-0.35, 0.0, -0.94));
  float side = smoothstep(-0.25, 0.7, dot(normalize(vBN), L));
  float ln = bN(bc * 7.0) * 0.6 + bN(bc * 23.0) * 0.4;
  float lichen = smoothstep(0.6, 0.72, ln + side * 0.22 - 0.12) * side * lichenAmt * cav;
  alb = mix(alb, mix(vec3(0.19, 0.22, 0.15), vec3(0.24, 0.23, 0.11), bN(bc * 41.0)), lichen * 0.75);
  float footN = bN(bc * 5.0);
  float moss = (1.0 - smoothstep(0.05, 0.45 + footN * 0.5, y)) * smoothstep(0.35, 0.6, footN * 0.6 + side * 0.4 + (1.0 - cav) * 0.5);
  alb = mix(alb, mix(vec3(0.045, 0.065, 0.02), vec3(0.08, 0.10, 0.03), bN(bc * 60.0)), moss * 0.85);
  float damp = 1.0 - smoothstep(0.04, 0.2 + footN * 0.15, y);
  float grime = 1.0 - smoothstep(0.1, 0.9, y);
  alb *= (1.0 - damp * 0.4) * (1.0 - grime * 0.12);
  alb *= mix(0.4, 1.0, cav);
  bRough = mix(bRough, 0.62, damp * 0.7);
  bRough = mix(bRough, 0.95, moss);
  bHgt += moss * 0.002 * bN(bc * 120.0);
  diffuseColor.rgb = alb * vColor.rgb;
}
`;

const NORMAL = /* glsl */ `
if (vBTube.w > -0.5) {
  // Bump from the bark height (metres): screen-space derivatives, as three's bump map does.
  vec3 dpx = dFdx(-vViewPosition);
  vec3 dpy = dFdy(-vViewPosition);
  float hx = dFdx(bHgt);
  float hy = dFdy(bHgt);
  vec3 r1 = cross(dpy, normal);
  vec3 r2 = cross(normal, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (hx * r1 + hy * r2);
  // Never tip the normal past ~70 degrees (no sparkle on grazing pixels).
  vec3 g = grad / max(abs(det), 1e-8);
  float gl = length(g);
  g *= min(1.0, 2.7 / max(gl, 1e-5));
  normal = normalize(normal - g);
}
`;

/** Trunks, branches and palm stems: colour and roughness from the bark shader (aRM for the non-bark pieces). */
export function barkMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aRM;\nattribute vec4 aTube;\n' + PARS.split('float bH1')[0])
      .replace(
        '#include <color_vertex>',
        `vColor = vec4(color, 1.0);
        vBRM = aRM;
        vBTube = aTube;
        vBY = position.y;
        float ang = aTube.y * 6.2831853;
        vec3 seed = vec3(0.0);
        mat3 bm = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          seed = fract(instanceMatrix[3].xyz * vec3(0.0137, 0.0, 0.0191)) * vec3(40.0, 0.0, 40.0);
          seed.y = fract(instanceMatrix[3].x * 0.023 + instanceMatrix[3].z * 0.031) * 30.0;
          bm = bm * mat3(instanceMatrix);
        #endif
        vBC = vec3(cos(ang) * aTube.z, aTube.x, sin(ang) * aTube.z) + seed;
        vBN = bm * normal;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PARS)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = bRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + NORMAL);
  };
  m.customProgramCacheKey = () => 'streetHD-bark';
  return m;
}

/**
 * High: a cheap bark for the instanced box-city trunks (cityMesh.ts props; one program). Per
 * instance `aBarkK`: 0 street tree (plane-like jigsaw plates: a 2D Worley wrapped round the trunk,
 * crisp dark edges, cream / olive / grey-green / tan plates), 1 palm stem (grey, irregular leaf-scar
 * rings). The instance colour tints it. No bump, no weathering: a few hash lookups.
 */
export function barkLiteMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBarkK;\nvarying vec3 vBL;\nvarying float vBK;\nvarying float vBR;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 bw = vec4(transformed, 1.0);
        vec3 bctr = vec3(0.0);
        float brad = 0.15;
        #ifdef USE_INSTANCING
          bw = instanceMatrix * bw;
          bctr = instanceMatrix[3].xyz;
          brad = length(instanceMatrix[0].xyz) * 0.5;
        #endif
        // round the trunk's axis in x / z (from its centre), height in the world (continuous up a palm)
        vec3 bwp = (modelMatrix * bw).xyz;
        vec3 bwc = (modelMatrix * vec4(bctr, 1.0)).xyz;
        vBL = vec3(bwp.x - bwc.x, bwp.y, bwp.z - bwc.z);
        vBK = aBarkK + fract(bwc.x * 0.173 + bwc.z * 0.311) * 0.5;
        vBR = brad;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vBL;
        varying float vBK;
        varying float vBR;
        float blH(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float seed = fract(vBK) * 20.0;
          float ang = atan(vBL.z, vBL.x) / 6.2831853 + 0.5;
          float px = max(fwidth(vBL.y), 1e-4);
          if (vBK < 0.75) {
            // plates: a Worley pattern wrapped round the trunk (n cells round, about 9 cm each)
            float n = max(3.0, floor(vBR * 6.2831853 / 0.09));
            vec2 q = vec2(ang * n, vBL.y / 0.11 + seed);
            vec2 i = floor(q);
            vec2 f = fract(q);
            float d1 = 9.0;
            float d2 = 9.0;
            vec2 cid = i;
            for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
              vec2 g = vec2(float(x), float(y));
              vec2 c = i + g;
              vec2 cw = vec2(mod(c.x, n), c.y);
              vec2 r = g + vec2(blH(cw), blH(cw + 7.1)) * 0.8 + 0.1 - f;
              float d = dot(r, r);
              if (d < d1) { d2 = d1; d1 = d; cid = cw; } else if (d < d2) d2 = d;
            }
            float gap = sqrt(d2) - sqrt(d1);
            float h = blH(cid + 3.3);
            float fade = 1.0 - smoothstep(0.02, 0.06, px);
            vec3 pc = h < 0.22 ? vec3(1.45, 1.35, 0.85) : h < 0.5 ? vec3(0.95, 0.95, 0.7) : h < 0.78 ? vec3(0.8, 0.84, 0.72) : vec3(0.85, 0.75, 0.62);
            pc *= 1.0 - (1.0 - smoothstep(0.0, 0.08 + fwidth(gap), gap)) * 0.55;
            diffuseColor.rgb *= mix(vec3(0.95, 0.92, 0.8), pc, fade);
          } else {
            // palm: grey, raised leaf-scar rings at irregular spacing
            float ry = vBL.y * 6.0 + blH(vec2(floor(vBL.y * 1.5), seed)) * 0.6;
            float ph = fract(ry);
            float fade = 1.0 - smoothstep(0.03, 0.1, px * 6.0);
            float ring = (1.0 - smoothstep(0.0, 0.07, abs(ph - 0.5))) * (0.5 + 0.5 * blH(vec2(floor(ry), 2.0)));
            diffuseColor.rgb *= mix(1.0, 1.0 - ring * 0.4, fade);
          }
        }`,
      );
  };
  m.customProgramCacheKey = () => 'barkLite';
  return m;
}
