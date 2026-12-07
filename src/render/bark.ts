/**
 * Ultra bark: one material (one program) for every modelled tree trunk, branch and palm stem.
 * Everything is procedural in the fragment shader, per bark kind (a vertex attribute, so
 * one program serves every species):
 *
 * - London plane: smooth bark shedding in small jigsaw plates (warped Worley cells, 5-15 cm)
 *   in cream, olive, grey-green and tan, in larger patches, with a fine lip at the plate edges.
 * - Linden / elm: deep, flat-topped ridges split by narrow interlacing furrows, dark grey-brown,
 *   cross-cracked; maple: the same, finer, shallower and greyer.
 * - Queen palm: smooth grey stem with wavy leaf-scar rings, vertical fibres, rain streaks.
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
    // ---- London plane: the outer bark flakes off in thin jigsaw plates, layer over layer. Each layer
    // shows where its own (warped) noise is high; the newest (cream) is underneath, the oldest
    // (grey) on top, so every patch edge is a small step with a dark rim.
    vec3 q = bc * vec3(12.0, 9.5, 12.0);
    q += (vec3(bN(q * 0.45), bN(q * 0.45 + 5.3), bN(q * 0.45 + 9.1)) - 0.5) * 1.5;
    q += (vec3(bN(q * 2.3 + 2.0), bN(q * 2.3 + 7.0), bN(q * 2.3 + 3.0)) - 0.5) * 0.42;
    float l1 = bN(q) * 0.7 + bN(q * 2.9 + 1.7) * 0.3;
    float l2 = bN(q * 1.25 + 11.0) * 0.7 + bN(q * 3.3 + 4.1) * 0.3;
    float l3 = bN(q * 0.85 + 23.0) * 0.7 + bN(q * 2.6 + 8.3) * 0.3;
    float l4 = bN(q * 1.6 + 31.0) * 0.75 + bN(q * 4.0 + 2.2) * 0.25;
    float foot = 1.0 - smoothstep(0.0, 1.4, y);
    float plateFade = 1.0 - smoothstep(0.018, 0.06, bFw);
    float fineFade = 1.0 - smoothstep(0.0015, 0.006, bFw);
    float ew = 0.012 + fwidth(l1) * 1.2;
    float e1 = smoothstep(0.47 - ew, 0.47 + ew, l1);
    float e2 = smoothstep(0.53 - ew, 0.53 + ew, l2);
    float e3 = smoothstep(0.56 - foot * 0.14 - ew, 0.56 - foot * 0.14 + ew, l3);
    float e4 = smoothstep(0.62 - ew, 0.62 + ew, l4);
    vec3 cream = vec3(0.30, 0.28, 0.17);
    vec3 yellow = vec3(0.27, 0.26, 0.12);
    vec3 tan = vec3(0.21, 0.16, 0.09);
    vec3 olive = vec3(0.14, 0.14, 0.08);
    vec3 greyGreen = vec3(0.165, 0.165, 0.12);
    vec3 grey = vec3(0.155, 0.148, 0.125);
    vec3 pc = mix(cream, yellow, bN(q * 0.6 + 40.0));
    pc = mix(pc, mix(tan, olive, smoothstep(0.35, 0.65, bN(q * 0.5 + 17.0))), e1);
    pc = mix(pc, greyGreen, e2);
    pc = mix(pc, grey, e3);
    pc = mix(pc, mix(olive, tan, 0.4) * 0.9, e4 * e3);
    // A thin dark rim where a plate lifts off the layer under it.
    float rim = 0.0;
    rim = max(rim, e1 * (1.0 - smoothstep(0.47 + ew, 0.47 + ew + 0.05, l1)));
    rim = max(rim, e2 * (1.0 - smoothstep(0.53 + ew, 0.53 + ew + 0.05, l2)));
    rim = max(rim, e3 * (1.0 - smoothstep(0.56 - foot * 0.14 + ew, 0.56 - foot * 0.14 + ew + 0.05, l3)));
    pc *= 1.0 - rim * 0.35 * fineFade;
    pc *= 0.9 + 0.2 * bN(q * 7.0);
    vec3 avg = vec3(0.2, 0.19, 0.135);
    alb = mix(avg, pc, plateFade);
    alb *= 1.0 + (bN(bc * 220.0) - 0.5) * 0.14 * fineFade;
    bHgt = (e1 + e2 + e3 * 1.3 + e4 * e3 * 0.7) * 0.0007 * plateFade + rim * 0.00035 + bN(bc * 120.0) * 0.00025 * fineFade;
    cav = 1.0 - rim * 0.25 * plateFade;
    bRough = mix(0.68, 0.86, max(e2, e3));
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
    // ---- Queen palm: grey stem ringed by old leaf scars a few centimetres apart (a deeper one on
    // each of the stem's bulges), each band a slightly different grey, rain streaks down it.
    float wob = (bN(bc * vec3(5.0, 0.8, 5.0)) - 0.5) * 0.5 + (bN(bc * vec3(14.0, 2.0, 14.0)) - 0.5) * 0.15;
    float ry = y / 0.32 + wob * 0.2;
    float ph = fract(ry);
    float fwR = fwidth(ry);
    float ringFade = 1.0 - smoothstep(0.03, 0.12, fwR * 6.0);
    float scar = 1.0 - smoothstep(0.008, 0.025 + fwR * 1.5, abs(ph - 0.5));
    float scarLip = (1.0 - smoothstep(0.0, 0.05, abs(ph - 0.54))) * (1.0 - scar);
    // Minor rings: uneven spacing and strength, the band between two of them its own shade.
    float rm = ry * 6.0 + wob * 1.2 + bN(vec3(ry * 2.0, 0.0, 7.0)) * 0.8;
    float band = floor(rm);
    float mi = fract(rm);
    float rk = bH1(vec3(band, 2.0, 3.0));
    float minor = (1.0 - smoothstep(0.02, 0.05 + fwR * 9.0, abs(mi - 0.5))) * (0.25 + 0.75 * rk) * (1.0 - scar);
    float fineFade = 1.0 - smoothstep(0.002, 0.008, bFw);
    float rough = bN(bc * 90.0) * 0.6 + bN(bc * 230.0) * 0.4;
    float streak = smoothstep(0.5, 0.85, bN(bc * vec3(16.0, 0.6, 16.0)) * 0.8 + bN(bc * vec3(50.0, 2.0, 50.0)) * 0.2) * (1.0 - smoothstep(0.5, 4.0, y) * 0.6);
    vec3 base = mix(vec3(0.17, 0.163, 0.148), vec3(0.135, 0.13, 0.12), bN(bc * vec3(3.0, 0.6, 3.0)));
    base = mix(base, vec3(0.17, 0.15, 0.12), smoothstep(0.55, 0.8, bN(bc * vec3(8.0, 1.5, 8.0) + 20.0)) * 0.6);
    base *= 1.0 + (bH1(vec3(band, 5.0, 1.0)) - 0.5) * 0.14 * ringFade;
    base *= 1.0 + (rough - 0.5) * 0.25 * fineFade;
    base *= 0.78 + 0.44 * (bN(bc * vec3(7.0, 2.5, 7.0) + 9.0) * 0.6 + bN(bc * vec3(22.0, 9.0, 22.0)) * 0.4);
    alb = mix(base, vec3(0.06, 0.052, 0.042), scar * 0.9 * ringFade);
    alb *= 1.0 - minor * 0.4 * ringFade - streak * 0.4 + scarLip * 0.1 * ringFade;
    bHgt = (-scar * 0.003 + scarLip * 0.001 - minor * 0.0006) * ringFade + (rough - 0.5) * 0.0005 * fineFade;
    cav = 1.0 - scar * 0.3 * ringFade;
    bRough = 0.84 + scar * 0.1;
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
