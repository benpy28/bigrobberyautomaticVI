/**
 * Ultra people: materials.
 *
 * Bodies are drawn as instanced *skinned* meshes. three has no instanced skinning, so the skinning
 * chunk is patched (once, globally) so that an object that is both an InstancedMesh and a SkinnedMesh
 * reads its bones at `gl_InstanceID * STRIDE` in its bone texture. Because the patch lives in the
 * shared chunk, every pass that redraws the scene with its own material (shadow maps, the AO pass's
 * normal/depth render) poses the people exactly like the main pass. No other object in the game is
 * both instanced and skinned, so nothing else is affected.
 *
 * The body material is a MeshPhysicalMaterial whose surface is painted procedurally per fragment from
 * the bind-pose position, the body part and per-instance outfit data (stored in the bone texture after
 * the bones): skin with wrapped, red-shifted "subsurface" light, mottling, flush, pores, brows, beard
 * and stubble, lips, eyes with irises and lids; clothes with weave, seams and stitching, hems, folds at
 * the elbows, knees and ankles, collars and plackets, pockets, denim fades, knit ribs, uniforms with
 * badges and patches, tactical vests, camouflage; shoes with soles and laces.
 */
import * as THREE from 'three';
import { NBONES, STRIDE } from './peopleMesh';

let patched = false;

/** Instanced skinning: bones of instance i start at matrix i * STRIDE. */
export function patchInstancedSkinning(): void {
  if (patched) return;
  patched = true;
  const chunk = THREE.ShaderChunk.skinning_pars_vertex;
  const from = 'int j = int( i ) * 4;';
  if (!chunk.includes(from)) throw new Error('peopleHD: unexpected skinning chunk');
  THREE.ShaderChunk.skinning_pars_vertex = chunk.replace(
    from,
    `#ifdef USE_INSTANCING
			int j = ( int( i ) + gl_InstanceID * ${STRIDE} ) * 4;
		#else
			int j = int( i ) * 4;
		#endif`,
  );
}

const NOISE = /* glsl */ `
float pplHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float pplNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(pplHash(i), pplHash(i + vec3(1, 0, 0)), f.x), mix(pplHash(i + vec3(0, 1, 0)), pplHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(pplHash(i + vec3(0, 0, 1)), pplHash(i + vec3(1, 0, 1)), f.x), mix(pplHash(i + vec3(0, 1, 1)), pplHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float pplFbm(vec3 p) { return 0.5 * pplNoise(p) + 0.25 * pplNoise(p * 2.03) + 0.125 * pplNoise(p * 4.07); }
// Antialiased line at d = 0 (width w): fades out instead of shimmering when smaller than a pixel.
float pplLine(float d, float w, float px) { float ww = max(w, px * 1.2); return (1.0 - smoothstep(ww * 0.5, ww, abs(d))) * min(1.0, w / ww); }
float pplBand(float x, float a, float b, float px) { float e = max(px, 0.0008); return smoothstep(a - e, a + e, x) * (1.0 - smoothstep(b - e, b + e, x)); }
`;

/** Shared by the body material (GLSL): the hair line around the head (bind space). */
const HAIRLINE = /* glsl */ `
float pplHairline(vec3 p, float fem) {
  float a = abs(atan(p.x, p.z + 0.01));
  float front = mix(1.737, 1.742, fem);
  float side = mix(1.69, 1.675, fem);
  if (a < 1.3) return mix(front, side, smoothstep(0.55, 1.3, a));
  return mix(side, 1.605, smoothstep(1.75, 2.65, a));
}
`;

const BODY_VERT_PARS = /* glsl */ `
attribute float aPart;
attribute float aLimb;
attribute float aAO;
attribute vec3 aAux;
varying vec3 vRest;
varying vec3 vRestN;
varying float vLimb;
varying float vAO;
varying vec3 vAux;
flat varying int vPartI;
flat varying int vInst;
`;

const BODY_VERT_MAIN = /* glsl */ `
vRest = position;
vRestN = normal;
vLimb = aLimb;
vAO = aPart < 0.5 ? mix(aAO, 1.0, 0.45) : aAO;
vAux = aAux;
vPartI = int(aPart + 0.5);
#ifdef USE_INSTANCING
vInst = gl_InstanceID;
#else
vInst = 0;
#endif
`;

const BODY_FRAG_PARS = /* glsl */ `
uniform highp sampler2D boneTexture;
varying vec3 vRest;
varying vec3 vRestN;
varying float vLimb;
varying float vAO;
varying vec3 vAux;
flat varying int vPartI;
flat varying int vInst;
float pSkin = 0.0;
float pRough = 0.6;
float pMetal = 0.0;
float pH = 0.0;
vec3 pSheen = vec3(0.0);
vec4 pplOutfit(int k) {
  int size = textureSize(boneTexture, 0).x;
  int j = (vInst * ${STRIDE} + ${NBONES}) * 4 + k;
  return texelFetch(boneTexture, ivec2(j % size, j / size), 0);
}
${NOISE}
${HAIRLINE}

// Mikkelsen bump from a height field in metres (unnormalised screen derivatives, so the bump is true to scale).
vec3 pplBump(vec3 surfPos, vec3 n, float h, float faceDir) {
  vec3 sx = dFdx(surfPos);
  vec3 sy = dFdy(surfPos);
  vec3 r1 = cross(sy, n);
  vec3 r2 = cross(n, sx);
  float det = dot(sx, r1) * faceDir;
  vec2 dh = vec2(dFdx(h), dFdy(h));
  vec2 lim = 0.35 * vec2(length(sx), length(sy));
  dh = clamp(dh, -lim, lim);
  vec3 g = sign(det) * (dh.x * r1 + dh.y * r2);
  return normalize(abs(det) * n - g);
}

vec3 pplDenimStitch() { return vec3(0.42, 0.25, 0.07); }

// ------------------------------------------------------------------ the surface
void pplSurface(inout vec3 col) {
  vec3 p = vRest;
  vec3 n = normalize(vRestN);
  int part = vPartI;
  float px = max(length(fwidth(p)), 1e-5);
  float fine = 1.0 - smoothstep(0.0008, 0.0025, px); // sub-millimetre detail only up close
  float side = p.x >= 0.0 ? 1.0 : -1.0;

  vec4 o0 = pplOutfit(0), o1 = pplOutfit(1), o2 = pplOutfit(2), o3 = pplOutfit(3);
  vec4 o4 = pplOutfit(4), o5 = pplOutfit(5), o6 = pplOutfit(6), o7 = pplOutfit(7);
  vec3 topC = o0.rgb; int top = int(o0.a + 0.5);
  vec3 botC = o1.rgb; int bot = int(o1.a + 0.5);
  vec3 skin = o2.rgb; float fem = o2.a;
  vec3 shoeC = o3.rgb; int shoe = int(o3.a + 0.5);
  vec3 hairC = o4.rgb; int hairP = int(o4.a + 0.5);
  vec3 accC = o5.rgb; int uni = int(o5.a + 0.5);
  float sleeve = o6.x, legLen = o6.y, beard = o6.z; int eyeI = int(o6.w + 0.5);
  float lipT = o7.x, age = o7.y, seed = o7.z; int pat = int(o7.w + 0.5);

  // ---------------------------------------------------- what covers this point
  // 0 skin, 1 top, 2 bottom, 3 shoe, 4 scalp hair, 5 eye, 6 sock, 7 belt, 8 glove, 9 inner shirt
  int cls = 0;
  bool armP = part == 4 || part == 5 || part == 6;
  bool legP = part == 7 || part == 8 || part == 9;
  bool skirtWearer = bot == 3 || bot == 7;
  float hemY = 0.935;              // untucked tee
  if (top == 2 || top == 7 || top == 3 || top == 11) hemY = 0.995; // tucked
  if (top == 4) hemY = 0.9;
  if (top == 5 || top == 8 || top == 9) hemY = 0.885;
  if (top == 10) hemY = 0.97;
  // neckline: an opening around the neck (wider for scoop necks), plus a V for open collars
  vec2 openR = (top == 6 || top == 10 || top == 11) ? vec2(0.1, 0.1) : vec2(0.074, 0.074);
  float openD = length(vec2(p.x / openR.x, (p.z + 0.018 - ((top == 6 || top == 10 || top == 11) ? 0.025 : 0.0)) / openR.y));
  float vBot = (top == 11 || top == 2 || top == 7) ? 1.36 : top == 5 ? 1.3 : 9.0;
  bool vOpen = p.z > 0.0 && abs(p.x) < (p.y - vBot) * 0.75;
  float neckY = (top == 6 || top == 10 || top == 11) ? 1.37 : 1.415;
  bool neckOpen = openD < clamp((p.y - neckY) / ((top == 6 || top == 10 || top == 11) ? 0.04 : 0.025), 0.0, 1.0) || vOpen;
  float neckLine = 1.43;
  bool collar = top == 2 || top == 3 || top == 7;
  bool hood = top == 4;
  float shoeTop = shoe == 2 ? 0.2 : shoe == 3 ? 0.055 : 0.105;

  if (part == 10) cls = 5;
  else if (part == 11) cls = 2;
  else if (part == 0) {
    cls = 0;
    if (hairP > 0 && p.y > pplHairline(p, fem) - 0.002 && p.z < 0.12) cls = 4;
  } else if (part == 1) {
    cls = neckOpen || p.y > 1.5 ? 0 : 1;
    if ((collar || top == 12 || top == 8) && p.y < (top == 12 ? 1.5 : 1.47) && !vOpen) cls = 1;
  } else if (part == 2 || part == 3) {
    cls = neckOpen && !((collar || top == 12 || top == 8) && !vOpen) ? 0 : 1;
    if (p.y < hemY) cls = skirtWearer ? 0 : 2;
    if (skirtWearer && top == 10 && p.y < hemY) cls = 2;
  } else if (armP) {
    cls = vLimb < sleeve ? 1 : 0;
    if (part == 6 && uni == 2) cls = 8;
  } else if (legP) {
    cls = (vLimb < legLen && !skirtWearer) ? 2 : 0;
    if (bot == 8 && vLimb < 0.97) cls = 2; // leggings/tights
    if (cls == 0 && p.y < 0.17 && p.y >= shoeTop && (legLen < 0.8 || skirtWearer) && seed > 0.35 && shoe != 3) cls = 6;
    if (p.y < shoeTop || part == 9 && p.y < shoeTop + 0.01) cls = 3;
    if (part == 9 && p.y >= shoeTop + 0.01) cls = (vLimb < legLen && !skirtWearer) ? 2 : 0;
  }
  // a belt on tucked shirts and on most trousers
  bool belt = (uni == 1 || uni == 2 || uni == 3 || ((bot == 0 || bot == 1 || bot == 5) && (hemY > 0.99 || seed < 0.4)));
  if ((part == 2 || part == 3) && belt && cls != 0 && p.y > 0.963 && p.y < (uni > 0 ? 1.005 : 0.993) && hemY > 0.96) cls = 7;
  // open jackets show the shirt underneath
  if (top == 5 && cls == 1 && (part == 2 || part == 1) && p.z > 0.0 && abs(p.x) < 0.062 + (1.42 - p.y) * 0.03 && p.y > hemY) cls = 9;

  vec3 c = vec3(0.5);
  float rough = 0.75;
  float metal = 0.0;
  float h = 0.0;
  vec3 sheen = vec3(0.0);
  float sss = 0.0;

  // ---------------------------------------------------- skin
  if (cls == 0) {
    c = skin;
    sss = 1.0;
    float mott = pplFbm(p * 55.0 + seed * 17.0);
    c *= 0.93 + 0.14 * mott;
    rough = 0.5;
    // pores and fine lines up close
    h += (pplNoise(p * 2200.0) - 0.5) * 0.00006 * fine;
    if (part == 0 || part == 1) {
      float hs = mix(1.0, 0.955, fem);
      vec3 hp = (p - vec3(0.0, 1.585, -0.01)) / hs;
      float ax = abs(hp.x);
      // flush: cheeks, nose, ears, chin; slightly darker around the eyes
      float cheek = exp(-dot(vec2(ax - 0.046, hp.y - 0.052), vec2(ax - 0.046, hp.y - 0.052)) / 0.0005) * step(0.03, hp.z);
      float nose = exp(-dot(vec2(hp.x, hp.y - 0.036), vec2(hp.x, hp.y - 0.036)) / 0.00025) * step(0.09, hp.z);
      float ear = smoothstep(0.068, 0.078, ax) * step(0.03, hp.y) * step(hp.y, 0.105);
      float red = cheek * 0.55 + nose * 0.45 + ear * 0.5;
      c *= mix(vec3(1.0), vec3(1.06, 0.9, 0.88), red);
      float socket = exp(-dot(vec2(ax - 0.032, hp.y - 0.075), vec2(ax - 0.032, hp.y - 0.075)) / 0.00035) * step(0.04, hp.z);
      c *= mix(vec3(1.0), vec3(0.95, 0.92, 0.93), socket * 0.4);
      // oily T-zone
      float tz = (exp(-hp.x * hp.x / 0.0012) * smoothstep(0.1, 0.125, hp.y) + exp(-hp.x * hp.x / 0.0002) * step(0.06, hp.y) + nose) * step(0.05, hp.z);
      rough -= min(tz, 1.0) * 0.17;
      // forehead lines with age
      h += sin(hp.y * 900.0 + pplNoise(hp * 80.0) * 4.0) * 0.00005 * age * step(0.115, hp.y) * step(hp.y, 0.15) * step(0.04, hp.z) * fine;
      // lips
      float mx = ax / 0.0255;
      float upper = 0.0135 - 0.003 * smoothstep(0.0, 0.25, mx) * (1.0 - smoothstep(0.25, 0.6, mx)) - 0.006 * mx * mx;
      float lower = -0.0095 + 0.0055 * mx * mx;
      float lip = pplBand(hp.y, lower, upper, max(px, 0.0016)) * step(0.08, hp.z);
      lip *= 1.0 - smoothstep(0.7, 1.0, mx);
      vec3 lipC = skin * vec3(0.88, 0.66, 0.64);
      if (lipT > 0.66) lipC = mix(lipC, accC * 0.6 + vec3(0.12, 0.0, 0.01), 0.75);
      c = mix(c, lipC, lip);
      rough = mix(rough, 0.33, lip);
      float mouth = pplLine(hp.y - 0.0035 - 0.002 * mx * mx, 0.0012, px) * step(mx, 0.95) * step(0.08, hp.z);
      c = mix(c, vec3(0.04, 0.015, 0.015), mouth * 0.8);
      // eyebrows
      // (each face its own: thickness, arch and height vary, and the two sides differ a little)
      float bs = fract(seed * 7.31), ba = fract(seed * 3.17);
      vec2 q = vec2(ax - 0.033, hp.y - 0.1065 - (ba - 0.5) * 0.003 - side * (bs - 0.5) * 0.0012);
      float yc = (0.0022 + 0.0022 * ba) * (1.0 - (q.x / 0.026) * (q.x / 0.026)) - 0.0015 * max(0.0, q.x / 0.026);
      float th = mix(0.0042, 0.0029, fem) * (0.8 + 0.4 * bs) * (1.0 - 0.5 * smoothstep(-0.01, 0.024, q.x));
      float brow = (1.0 - smoothstep(th * 0.3, th, abs(q.y - yc))) * smoothstep(-0.025, -0.016, q.x) * (1.0 - smoothstep(0.018, 0.028, q.x)) * step(0.05, hp.z);
      float strands = 0.5 + 0.5 * pplNoise(vec3(hp.x * 900.0, hp.y * 160.0, 1.0));
      vec3 browC = mix(hairC * 0.85, skin * 0.45, 0.3);
      c = mix(c, browC, brow * strands * mix(0.55, 0.45, fem));
      // beard / stubble
      if (beard > 0.01 && fem < 0.5) {
        float by = ax > 0.06 ? 0.072 : mix(0.026, 0.072, smoothstep(0.034, 0.06, ax));
        float bm = (1.0 - smoothstep(-0.004, 0.004, hp.y - by)) * smoothstep(-0.065, -0.045, hp.y) * smoothstep(-0.012, 0.0, hp.z);
        bm *= 1.0 - lip;
        bm *= 1.0 - smoothstep(0.072, 0.08, ax) * step(-0.01, -hp.z);
        if (beard < 0.45) {
          // stubble: fine dark dots
          float dots = smoothstep(0.55, 0.8, pplNoise(hp * 2400.0));
          c = mix(c, c * mix(vec3(0.55, 0.55, 0.6), hairC * 2.0, 0.3), bm * (0.35 + dots * 0.4 * fine) * beard * 2.0);
        } else {
          float strand = pplNoise(vec3(hp.x * 700.0, hp.y * 220.0, hp.z * 700.0));
          float dens = bm * smoothstep(0.2, 0.5, beard + (pplNoise(hp * 160.0) - 0.5) * 0.3);
          c = mix(c, hairC * (0.65 + 0.5 * strand), dens);
          rough = mix(rough, 0.6, dens);
          sss *= 1.0 - dens;
          h += strand * 0.0004 * dens;
        }
      }
    } else if (armP) {
      // palms lighter, knuckles and elbows a little darker/redder, nails
      float inward = -n.x * side;
      if (part == 6) {
        c = mix(c, c * vec3(1.18, 1.08, 1.02) + 0.03, smoothstep(0.2, 0.7, inward) * 0.6);
        float nail = smoothstep(1.285, 1.3, vLimb) * smoothstep(0.3, 0.6, -inward);
        c = mix(c, mix(skin, vec3(0.75, 0.55, 0.52), 0.5), nail * 0.7);
        rough = mix(rough, 0.3, nail);
        c *= mix(vec3(1.0), vec3(1.03, 0.92, 0.9), exp(-pow((vLimb - 1.17) / 0.02, 2.0)) * 0.6);
      }
    }
    // dark skin tones: less red flush, keep sheen
    sheen = skin * 0.12;
  }
  // ---------------------------------------------------- scalp hair (buzz cut / under a hair mesh)
  if (cls == 4) {
    float strand = pplNoise(vec3(p.x * 1500.0, p.y * 400.0, p.z * 1500.0));
    if (hairP == 1) {
      c = mix(skin, hairC, 0.55 + 0.3 * strand);
      sss = 0.5;
      rough = 0.55;
    } else {
      c = hairC * (0.55 + 0.25 * strand);
      rough = 0.6;
    }
    float edge = smoothstep(0.0, 0.006, p.y - pplHairline(p, fem));
    c = mix(skin, c, 0.35 + 0.65 * edge);
  }
  // ---------------------------------------------------- eyes (lids painted on the eyeball)
  if (cls == 5) {
    float u = vAux.x, v = vAux.y;
    float k = clamp((u - 0.05) / 0.9, -1.0, 1.0);
    float open = mix(1.0, 1.12, fem);
    float vu = 0.37 * open * pow(max(0.0, 1.0 - k * k), 0.7) - 0.03;
    float vl = -0.3 * open * pow(max(0.0, 1.0 - k * k), 0.8) - 0.02;
    float ins = step(0.0, vAux.z) * pplBand(v, vl, vu, 0.01);
    float r = length(vec2(u - 0.02, v + 0.02));
    vec3 irisC = eyeI == 0 ? vec3(0.13, 0.06, 0.025) : eyeI == 1 ? vec3(0.12, 0.22, 0.36) : eyeI == 2 ? vec3(0.13, 0.19, 0.08) : eyeI == 3 ? vec3(0.04, 0.022, 0.012) : vec3(0.2, 0.12, 0.05);
    float ang = atan(v + 0.02, u - 0.02);
    float fib = pplNoise(vec3(ang * 14.0, r * 30.0, seed * 9.0));
    vec3 iris = irisC * (0.6 + 0.8 * fib) * mix(1.25, 0.5, smoothstep(0.32, 0.47, r));
    vec3 sclera = vec3(0.74, 0.7, 0.66) * mix(1.0, 0.85, smoothstep(0.4, 0.85, abs(u))) + vec3(0.04, 0.0, 0.0) * smoothstep(0.5, 0.9, abs(u));
    vec3 eye = mix(sclera, iris, 1.0 - smoothstep(0.455, 0.47, r));
    eye = mix(eye, vec3(0.008), 1.0 - smoothstep(0.15, 0.165, r));
    // the upper lid shadows the eyeball; lash lines
    eye *= mix(1.0, 0.62, smoothstep(vu - 0.25, vu, v));
    float lash = smoothstep(vu - 0.09 - fem * 0.03, vu - 0.02, v) + (1.0 - smoothstep(vl + 0.0, vl + 0.035, v)) * 0.6;
    eye = mix(eye, vec3(0.02, 0.012, 0.01), clamp(lash, 0.0, 1.0));
    // the lids themselves: skin, with a crease above
    vec3 lid = skin * mix(1.0, 0.82, pplBand(v, vu + 0.16, vu + 0.26, 0.03));
    c = mix(lid, eye, ins);
    rough = mix(0.48, 0.15, ins);
    sss = 1.0 - ins;
    sheen = skin * 0.1 * (1.0 - ins);
  }
  // ---------------------------------------------------- shoes
  if (cls == 3) {
    float sole = 1.0 - smoothstep(0.022, 0.025, p.y);
    float footX = side * 0.156;
    float lx = p.x - footX;
    c = shoeC;
    rough = shoe == 1 ? 0.3 : shoe == 2 ? 0.55 : 0.62;
    if (shoe == 0 || shoe == 4) {
      // canvas / mesh uppers, laces, a side panel and a toe cap
      h += (pplNoise(p * 1800.0) - 0.5) * 0.0001 * fine;
      float laces = step(0.35, n.y) * step(abs(lx), 0.017) * pplBand(p.z, -0.005, 0.105, px);
      float bars = 0.5 + 0.5 * sin(p.z * 520.0);
      c = mix(c, mix(vec3(0.75), accC, step(0.5, seed)), laces * smoothstep(0.3, 0.7, bars));
      h += laces * bars * 0.0006;
      float panel = step(0.2, abs(n.x)) * pplBand(p.y, 0.03, 0.065 - p.z * 0.1, px) * pplBand(p.z, -0.04, 0.09, px);
      if (shoe == 4) c = mix(c, accC, panel * 0.85);
      else c = mix(c, c * 0.82, panel * 0.5);
      c = mix(c, vec3(0.78, 0.76, 0.72), sole);
      if (seed > 0.8) c = mix(c, vec3(0.45, 0.3, 0.16), sole * step(p.y, 0.012)); // gum sole
      c = mix(c, c * 0.6, pplLine(p.y - 0.024, 0.0012, px));
    } else if (shoe == 1 || shoe == 3) {
      // polished leather: welt, a darker sole, laces up top
      c = mix(c, vec3(0.025, 0.018, 0.014), sole);
      c = mix(c, c * 0.55, pplLine(p.y - 0.026, 0.001, px) * 0.8);
      sheen = vec3(0.0);
      rough = mix(0.26 + pplNoise(p * 300.0) * 0.08, 0.6, sole);
    } else {
      // boots: rubber lug sole, lacing, scuffs
      c = mix(c, vec3(0.03), sole);
      h += sole * step(0.5, fract(p.z * 120.0)) * 0.0008;
      float laces = step(0.25, n.y + 0.4 * step(0.07, p.y)) * step(abs(lx) - (p.y > 0.07 ? 0.022 : 0.016), 0.0) * step(-0.03, p.z);
      c = mix(c, vec3(0.03), laces * step(0.5, fract(p.y * 90.0 + p.z * 90.0)) * 0.6);
      c *= 0.85 + 0.3 * pplFbm(p * 90.0);
    }
  }
  // ---------------------------------------------------- socks, belts, gloves
  if (cls == 6) {
    c = seed > 0.7 ? vec3(0.02) : seed > 0.55 ? vec3(0.18) : vec3(0.72);
    rough = 0.9;
    h += sin(atan(n.z, n.x) * 60.0) * 0.00025 * fine;
  }
  if (cls == 7) {
    c = uni > 0 ? vec3(0.012) : seed > 0.5 ? vec3(0.06, 0.035, 0.02) : vec3(0.015);
    rough = uni > 0 ? 0.35 : 0.45;
    h += pplLine(p.y - 0.966, 0.001, px) * 0.0004 + pplLine(p.y - (uni > 0 ? 1.002 : 0.991), 0.001, px) * 0.0004;
    float buckle = step(0.05, p.z) * step(abs(p.x), 0.022) * pplBand(p.y, 0.966, uni > 0 ? 1.003 : 0.992, px);
    c = mix(c, vec3(0.55, 0.53, 0.5), buckle);
    metal = buckle;
    rough = mix(rough, 0.3, buckle);
  }
  if (cls == 8) {
    c = vec3(0.02);
    rough = 0.6;
    h += (pplNoise(p * 900.0) - 0.5) * 0.0003 * fine;
  }
  // ---------------------------------------------------- clothes
  if (cls == 1 || cls == 2 || cls == 9) {
    bool isTop = cls != 2;
    c = cls == 9 ? accC : isTop ? topC : botC;
    int st = isTop ? top : bot;
    if (cls == 9) st = 0;
    rough = 0.82;
    sheen = c * 0.6 + 0.04;
    // weave / knit up close
    float weave = (pplNoise(p * 1600.0) - 0.5);
    h += weave * 0.00012 * fine;
    c *= 1.0 + weave * 0.04 * fine;
    // soft drape folds
    float drape = pplNoise(vec3(p.x * 25.0, p.y * 9.0, p.z * 25.0) + seed * 5.0) - 0.5;
    h += drape * 0.003;
    c *= 1.0 + drape * 0.06;

    if (isTop) {
      // folds inside the elbow and under the arms; set-in sleeve and side seams; hems
      if (armP) {
        float elb = exp(-pow((vLimb - 0.53) / 0.07, 2.0));
        h += sin(vLimb * 140.0 + pplNoise(p * 60.0) * 5.0) * 0.0012 * elb;
        h -= exp(-pow(vLimb / 0.06, 2.0)) * 0.0006;
        float inner = step(0.0, -n.x * side);
        float seam = pplLine(n.z, 0.06, fwidth(n.z) * 1.5) * inner * 0.6;
        c *= 1.0 - seam * 0.25;
        float hem = pplBand(vLimb, sleeve - 0.04, sleeve, 0.002);
        h += hem * 0.0006 + pplLine(vLimb - (sleeve - 0.035), 0.002, px) * -0.0004;
        if (st == 4 || st == 12 || st == 8) h += hem * sin(atan(n.z, n.x) * 70.0) * 0.0005; // ribbed cuffs
        c *= 1.0 - pplLine(vLimb - 0.02, 0.004, px) * 0.15 * step(float(st), 7.5);
      } else {
        float sideSeam = pplLine(n.z, 0.05, fwidth(n.z) * 1.5) * step(0.6, abs(n.x)) * step(p.y, 1.36);
        c *= 1.0 - sideSeam * 0.22;
        h += sideSeam * 0.0004;
        // bunching above the hem
        h += sin(p.y * 260.0 + pplNoise(p * 40.0) * 6.0) * 0.0007 * smoothstep(hemY + 0.12, hemY, p.y);
        float hemB = pplBand(p.y, hemY, hemY + 0.022, 0.002);
        h += hemB * 0.0005;
        c *= 1.0 - pplLine(p.y - hemY - 0.019, 0.0015, px) * 0.2;
        // neckline rib
        float nb = smoothstep(1.0, 1.08, openD) * (1.0 - smoothstep(1.2, 1.26, openD)) * smoothstep(neckY - 0.004, neckY + 0.012, p.y);
        if (!collar) {
          h += nb * 0.0007;
          c *= 1.0 - pplLine(openD - 1.23, 0.02, fwidth(openD)) * 0.2 * smoothstep(neckY - 0.004, neckY + 0.012, p.y);
        }
      }
      // stripes / checks
      if (pat == 1) c = mix(c, accC, step(0.5, fract(p.y * 28.0)) * 0.85);
      if (pat == 2) {
        float a = step(0.62, fract((p.x + p.z * 0.3) * 18.0 + 0.1)), b = step(0.62, fract(p.y * 18.0));
        c = mix(c, accC, (a + b) * 0.35);
        c = mix(c, c * 0.65, a * b);
      }
      // button plackets (shirts, polos, uniforms)
      if ((st == 2 || st == 3 || st == 7) && p.z > 0.0 && (part == 2 || part == 1)) {
        float top0 = st == 3 ? 1.25 : 1.6;
        float pl = pplLine(abs(p.x) - 0.016, 0.0012, px) * step(top0, 2.0) * step(p.y, 1.43);
        c *= 1.0 - pl * 0.25;
        h += step(abs(p.x), 0.016) * step(p.y, 1.43) * step(st == 3 ? 1.24 : 0.0, p.y) * 0.0005;
        float by = fract((p.y - 0.97) / 0.085);
        float btn = step(length(vec2(p.x, (by - 0.5) * 0.085)), 0.0055) * step(p.y, 1.41) * step(st == 3 ? 1.26 : 0.98, p.y);
        c = mix(c, st == 7 ? vec3(0.32, 0.3, 0.26) : vec3(0.75, 0.73, 0.68), btn);
        h += btn * 0.0012;
        rough = mix(rough, 0.35, btn);
        metal = mix(metal, st == 7 ? 0.8 : 0.0, btn);
      }
      // collars: band on the neck, points on the chest
      if (collar && (part == 1 || part == 2)) {
        float band = step(1.42, p.y);
        float pts = step(0.0, p.z) * pplBand(p.y, 1.39 - abs(p.x) * 0.3, 1.45, 0.002) * pplBand(abs(p.x), 0.004, 0.075, 0.002);
        float coll = max(band * step(float(part), 1.5), pts);
        h += coll * 0.0015;
        c *= 1.0 - pplLine(p.y - (1.39 - abs(p.x) * 0.3), 0.0015, px) * pts * 0.4;
      }
      if (st == 4 && part == 2) {
        // hoodie: kangaroo pocket, drawstrings, ribbed waistband
        float pw = 0.13 - (p.y - 0.95) * 0.35;
        float pocket = step(0.03, p.z) * pplBand(p.y, 0.95, 1.12, 0.002) * step(abs(p.x), pw);
        float edge = pplLine(abs(p.x) - pw, 0.002, px) * pplBand(p.y, 0.95, 1.12, 0.002) + pplLine(p.y - 1.12, 0.002, px) * step(abs(p.x), pw);
        h += pocket * 0.0012 - edge * 0.0008 * step(0.03, p.z);
        c *= 1.0 - edge * 0.25 * step(0.03, p.z);
        float cord = pplLine(abs(p.x) - 0.034 - (1.43 - p.y) * 0.05, 0.004, px) * pplBand(p.y, 1.27, 1.43, 0.002) * step(0.0, p.z);
        c = mix(c, vec3(0.7), cord);
        h += cord * 0.0012;
        h += sin(atan(p.z, p.x) * 140.0) * 0.0004 * pplBand(p.y, 0.9, 0.95, 0.002);
      }
      if (st == 12) h += sin(p.x * 260.0 + sin(p.y * 70.0) * 1.5) * 0.0007 * step(0.0, p.z) * float(part == 2); // cable knit
      if (st == 5) {
        // jacket: zip / edge where it opens, heavier fabric, leather for some
        float edge = pplLine(abs(p.x) - 0.062 - (1.42 - p.y) * 0.03, 0.003, px) * step(0.0, p.z) * float(part == 2);
        h += edge * 0.002;
        c *= 1.0 - edge * 0.4;
        if (seed > 0.65) {
          rough = 0.42 + pplFbm(p * 150.0) * 0.15;
          sheen = vec3(0.0);
          h += (pplFbm(p * 220.0) - 0.4) * 0.0007;
        }
      }
      if (st == 7 && (part == 2 || armP)) {
        // police: badge, name plate, chest pockets with flaps, shoulder patches, radio
        vec2 b = vec2(p.x - 0.088, p.y - 1.335);
        float badge = step(0.0, p.z) * step(length(b * vec2(1.0, 0.85)), 0.024) * step(0.0, 0.018 - abs(b.x) * 0.7 - max(0.0, -b.y) * 0.6);
        c = mix(c, vec3(0.75, 0.58, 0.25), badge);
        metal = mix(metal, 1.0, badge);
        rough = mix(rough, 0.28, badge);
        h += badge * 0.0015;
        float plate = step(0.0, p.z) * step(abs(p.x + 0.088), 0.03) * pplBand(p.y, 1.295, 1.307, 0.001);
        c = mix(c, vec3(0.7), plate);
        metal = mix(metal, 0.9, plate);
        float pocket = step(0.0, p.z) * step(abs(abs(p.x) - 0.085), 0.045) * pplBand(p.y, 1.2, 1.33, 0.002) * float(part == 2);
        float flap = step(0.0, p.z) * step(abs(abs(p.x) - 0.085), 0.046) * pplBand(p.y, 1.3, 1.335, 0.002) * float(part == 2);
        h += pocket * 0.0008 + flap * 0.0012;
        c *= 1.0 - (pplLine(p.y - 1.3, 0.0015, px) * step(abs(abs(p.x) - 0.085), 0.046)) * 0.4 * float(part == 2);
        if (armP) {
          float outer = n.x * side;
          float ptch = smoothstep(0.3, 0.5, outer) * pplBand(vLimb, 0.06, 0.2, 0.004);
          c = mix(c, mix(vec3(0.5, 0.4, 0.12), vec3(0.05, 0.06, 0.14), step(0.012, abs(vLimb - 0.13))), ptch);
          h += ptch * 0.0008;
        }
        float radio = step(0.0, p.z) * step(abs(p.x + 0.1), 0.017) * pplBand(p.y, 1.36, 1.41, 0.002) * float(part == 2);
        c = mix(c, vec3(0.015), radio);
        h += radio * 0.003;
      }
      if ((st == 8 || st == 9) && part == 2 && p.y > 1.0 && p.y < 1.43 && abs(n.x) < 0.75) {
        // plate carrier with pouches and webbing
        vec3 vest = st == 8 ? vec3(0.018) : vec3(0.12, 0.11, 0.07);
        c = vest * (0.8 + 0.3 * pplFbm(p * 80.0));
        rough = 0.85;
        h += 0.003 * pplBand(p.y, 1.02, 1.42, 0.004);
        h += step(0.6, fract(p.y * 40.0)) * 0.0005;
        float pouch = step(0.04, p.z) * pplBand(p.y, 1.04, 1.13, 0.003) * step(0.008, abs(fract((p.x + 0.15) / 0.1) - 0.5) * 0.1);
        h += pouch * 0.004;
        c *= 1.0 - pplLine(p.y - 1.13, 0.003, px) * step(0.04, p.z) * 0.5;
        sheen = vec3(0.0);
      }
    } else {
      // bottoms: folds behind the knee and stacking above the shoe; seams; waistband
      if (legP) {
        float knee = exp(-pow((vLimb - 0.5) / 0.06, 2.0));
        h += sin(vLimb * 160.0 + pplNoise(p * 50.0) * 5.0) * 0.0012 * knee;
        float stack = smoothstep(legLen - 0.17, legLen - 0.02, vLimb) * step(0.85, legLen);
        h += sin(vLimb * 220.0 + pplNoise(p * 40.0) * 6.0) * 0.0016 * stack;
        float outseam = pplLine(n.z, 0.05, fwidth(n.z) * 1.5) * step(0.5, n.x * side);
        float inseam = pplLine(n.z, 0.05, fwidth(n.z) * 1.5) * step(0.5, -n.x * side);
        c *= 1.0 - (outseam + inseam) * 0.2;
        float hem = pplBand(vLimb, legLen - 0.03, legLen, 0.002);
        h += hem * 0.0007;
        c *= 1.0 - pplLine(vLimb - legLen + 0.028, 0.002, px) * 0.25;
        if (st == 1 || st == 5) {
          // pressed crease down the front
          float crease = pplLine(n.x * 0.5 + (p.x - side * (0.1 + 0.06 * vLimb)) * 0.0, 0.05, fwidth(n.x)) * step(0.5, n.z);
          h += crease * 0.0006;
        }
        if (st == 4) {
          h += sin(atan(n.z, n.x) * 80.0) * 0.0005 * pplBand(vLimb, 0.9, 0.96, 0.004);
          if (pat == 1) c = mix(c, accC, pplLine(n.z, 0.12, fwidth(n.z)) * step(0.5, n.x * side));
        }
        if (st == 6) {
          float cargo = smoothstep(0.5, 0.7, n.x * side) * pplBand(p.y, 0.6, 0.76, 0.002);
          h += cargo * 0.002;
          c *= 1.0 - pplLine(p.y - 0.735, 0.002, px) * smoothstep(0.5, 0.7, n.x * side) * 0.4;
        }
      } else if (part != 11) {
        // waistband, fly, pockets
        h += pplBand(p.y, 0.958, 0.998, 0.002) * 0.0008;
        c *= 1.0 - pplLine(p.y - 0.958, 0.0012, px) * 0.2;
        float fly = step(0.0, p.z) * pplLine(p.x - 0.03 * (1.0 - smoothstep(0.86, 0.88, p.y)) * 1.0 + 0.0, 0.0015, px) * pplBand(p.y, 0.86, 0.958, 0.002);
        float pk = step(0.02, p.z) * pplLine(length(vec2(abs(p.x) - 0.165, p.y - 0.97)) - 0.06, 0.0015, px) * step(p.y, 0.958);
        float bpk = step(p.z, -0.03) * (pplLine(abs(abs(p.x) - 0.078) - 0.047, 0.0015, px) * pplBand(p.y, 0.82, 0.935, 0.002) + pplLine(p.y - 0.935, 0.0015, px) * step(abs(abs(p.x) - 0.078), 0.047) + pplLine(p.y - 0.82 - abs(abs(p.x) - 0.078) * 0.25, 0.0015, px) * step(abs(abs(p.x) - 0.078), 0.047));
        float stitch = fly + pk + bpk;
        c = mix(c, st == 0 ? pplDenimStitch() : c * 0.6, clamp(stitch, 0.0, 1.0) * (st == 0 ? 0.8 : 0.4));
        h -= stitch * 0.0004;
        if (st == 0) {
          float rivet = step(0.0, p.z) * step(length(vec2(p.x, p.y - 0.978)), 0.0065);
          c = mix(c, vec3(0.5, 0.36, 0.2), rivet);
          metal = mix(metal, 1.0, rivet);
          rough = mix(rough, 0.35, rivet);
        }
      } else {
        // skirt: pleats / drape and a hem
        h += sin(atan(p.x, p.z) * 18.0) * 0.003 * vLimb;
        h += pplBand(vLimb, 0.96, 1.0, 0.01) * 0.0008;
      }
      if (st == 0) {
        // denim: twill, fades on the thighs, knees and seat, whiskers
        float tw = sin((p.y + (p.x + p.z) * 0.7) * 2200.0);
        h += tw * 0.00008 * fine;
        c *= 1.0 + tw * 0.05 * fine;
        float fade = smoothstep(0.2, 0.8, n.z) * (legP ? exp(-pow((vLimb - 0.3) / 0.25, 2.0)) : 0.0) + exp(-pow((vLimb - 0.5) / 0.05, 2.0)) * step(0.3, n.z) * 0.6;
        fade += step(p.z, -0.04) * float(part == 3) * 0.5;
        fade *= 0.6 + 0.6 * pplFbm(p * 30.0);
        c = mix(c, c * 1.55 + vec3(0.03, 0.04, 0.06), clamp(fade, 0.0, 1.0) * 0.45);
        float wh = exp(-pow((vLimb - 0.08) / 0.05, 2.0)) * step(0.2, -n.x * side + n.z) * step(0.0, sin(p.x * side * 120.0 + p.y * 300.0)) * float(part == 7);
        c *= 1.0 + wh * 0.12;
        rough = 0.86;
        sheen = c * 0.4;
      }
      if (st == 8) {
        rough = 0.5;
        sheen = c * 1.2 + 0.08;
      }
    }
    if (uni == 3 || (cls == 2 && bot == 6)) {
      // woodland camouflage
      vec3 q = p * 9.0;
      float n1 = pplFbm(q), n2 = pplFbm(q * 1.3 + 7.1), n3 = pplFbm(q * 1.7 + 3.3);
      vec3 cam = vec3(0.075, 0.08, 0.04);
      cam = mix(cam, vec3(0.13, 0.12, 0.07), step(0.5, n1));
      cam = mix(cam, vec3(0.06, 0.045, 0.025), step(0.55, n2));
      cam = mix(cam, vec3(0.015, 0.016, 0.012), step(0.6, n3));
      if (!(part == 2 && p.y > 1.0 && p.y < 1.43 && abs(n.x) < 0.75)) c = cam;
      sheen = c * 0.3;
    }
  }
  pSkin = sss;
  pRough = max(rough, 0.15);
  pMetal = metal;
  pH = h;
  pSheen = sheen;
  col = c * mix(1.0, vAO, 0.35);
}
`;

/** Wrapped, red-shifted diffuse light on skin (cheap subsurface scattering). */
function skinLighting(chunk: string): string {
  const from = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );';
  if (!chunk.includes(from)) throw new Error('peopleHD: unexpected lighting chunk');
  return chunk.replace(
    from,
    `vec3 irrD = irradiance;
	if ( pSkin > 0.0 ) {
		float ndlW = dot( geometryNormal, directLight.direction );
		vec3 w = vec3( 0.42, 0.2, 0.13 );
		vec3 wrapL = clamp( ( vec3( ndlW ) + w ) / ( 1.0 + w ), 0.0, 1.0 );
		wrapL *= wrapL;
		vec3 soft = directLight.color * wrapL * mix( vec3( 1.0 ), vec3( 1.06, 0.97, 0.95 ), 0.5 );
		irrD = mix( irradiance, max( soft, irradiance ), pSkin );
	}
	reflectedLight.directDiffuse += irrD * diffuseBRDF * ( 1.0 - F );`,
  );
}

export function makeBodyMaterial(double = false): THREE.MeshPhysicalMaterial {
  patchInstancedSkinning();
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0, sheen: 1, sheenRoughness: 0.55, sheenColor: 0x000000 });
  m.side = double ? THREE.DoubleSide : THREE.FrontSide;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${BODY_VERT_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${BODY_VERT_MAIN}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${BODY_FRAG_PARS}`)
      .replace('#include <lights_physical_pars_fragment>', skinLighting(THREE.ShaderChunk.lights_physical_pars_fragment))
      .replace('#include <color_fragment>', '#include <color_fragment>\npplSurface(diffuseColor.rgb);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = pRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = pMetal;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = pplBump(-vViewPosition, normal, pH, faceDirection);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.sheenColor = pSheen;')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= vAO;\nreflectedLight.indirectSpecular *= mix(1.0, vAO, 0.7);');
  };
  m.customProgramCacheKey = () => 'peopleBodyHD' + (double ? '2' : '1');
  return m;
}

const HAIR_FRAG = /* glsl */ `
varying vec3 vHP;
varying float vHairAO;
${NOISE}
float hH = 0.0;
float hRough = 0.5;
void hairSurface(inout vec3 col) {
  vec3 crown = vec3(0.0, 1.78, -0.03);
  vec3 d = normalize(vHP - crown + vec3(0.0, -0.06, 0.0) * smoothstep(1.7, 1.55, vHP.y));
  vec3 q = vHP - d * dot(vHP, d);
  float px = max(length(fwidth(vHP)), 1e-5);
  float fine = 1.0 - smoothstep(0.0006, 0.002, px);
  float s1 = pplNoise(q * 420.0);
  float s2 = pplNoise(q * 1500.0);
  float clump = pplNoise(q * 90.0);
  col *= (0.6 + 0.55 * clump) * (0.8 + 0.4 * mix(0.5, s2, fine)) * mix(0.55, 1.0, vHairAO);
  hH = (s1 * 0.0006 + s2 * 0.00025 * fine) + clump * 0.0012;
  hRough = 0.38 + 0.2 * s1;
}
vec3 pplBump(vec3 surfPos, vec3 n, float h, float faceDir) {
  vec3 sx = dFdx(surfPos);
  vec3 sy = dFdy(surfPos);
  vec3 r1 = cross(sy, n);
  vec3 r2 = cross(n, sx);
  float det = dot(sx, r1) * faceDir;
  vec2 dh = vec2(dFdx(h), dFdy(h));
  vec2 lim = 0.35 * vec2(length(sx), length(sy));
  dh = clamp(dh, -lim, lim);
  vec3 g = sign(det) * (dh.x * r1 + dh.y * r2);
  return normalize(abs(det) * n - g);
}
`;

/** Hair: per-instance colour, strands flowing from the crown, clumps, darker roots. */
export function makeHairMaterial(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0, sheen: 1, sheenRoughness: 0.35, sheenColor: 0x2a2520 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aAO;\nvarying vec3 vHP;\nvarying float vHairAO;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHP = position;\nvHairAO = aAO;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${HAIR_FRAG}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nhairSurface(diffuseColor.rgb);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = hRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = pplBump(-vViewPosition, normal, hH, faceDirection);')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= vHairAO;\nreflectedLight.indirectSpecular *= vHairAO;');
  };
  m.customProgramCacheKey = () => 'peopleHairHD';
  return m;
}

const FABRIC_FRAG = /* glsl */ `
varying vec3 vHP;
${NOISE}
float fH = 0.0;
vec3 pplBump(vec3 surfPos, vec3 n, float h, float faceDir) {
  vec3 sx = dFdx(surfPos);
  vec3 sy = dFdy(surfPos);
  vec3 r1 = cross(sy, n);
  vec3 r2 = cross(n, sx);
  float det = dot(sx, r1) * faceDir;
  vec2 dh = vec2(dFdx(h), dFdy(h));
  vec2 lim = 0.35 * vec2(length(sx), length(sy));
  dh = clamp(dh, -lim, lim);
  vec3 g = sign(det) * (dh.x * r1 + dh.y * r2);
  return normalize(abs(det) * n - g);
}
`;

/**
 * Hats and other worn/held rigid things: per-instance colour, a little weave / knit / grain.
 * kind: 0 fabric (police cap: + badge), 1 knit, 2 hard (helmet, gun, phone), 3 cap
 */
export function makeGearMaterial(kind: number, roughness: number, metalness = 0): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness, metalness, sheen: kind === 2 ? 0 : 0.6, sheenRoughness: 0.6, sheenColor: 0x202020 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHP = position;');
    let body = '';
    if (kind === 0)
      body = `
      fH = (pplNoise(vHP * 1500.0) - 0.5) * 0.0001;
      // badge on the front of the crown, a black band, glossy visor
      vec2 b = vec2(vHP.x, vHP.y - 1.765);
      float badge = step(0.06, vHP.z) * step(length(b), 0.013);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.55, 0.22), badge);
      float band = step(abs(vHP.y - 1.75), 0.016) * step(vHP.z, 0.1);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.01), band * (1.0 - badge));
      float visor = step(1.75, 2.0 - vHP.y + 0.0) * step(0.088, vHP.z) * step(vHP.y, 1.745);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.008), visor);
      roughnessFactor = mix(roughnessFactor, 0.2, visor + badge);
      metalnessFactor = mix(metalnessFactor, 1.0, badge);`;
    else if (kind === 1)
      body = `
      float rib = sin(atan(vHP.x, vHP.z) * 90.0);
      fH = rib * 0.0005 + step(vHP.y, 1.705) * 0.002 + (pplNoise(vHP * 900.0) - 0.5) * 0.0003;
      diffuseColor.rgb *= 0.85 + 0.2 * pplNoise(vHP * 400.0);`;
    else if (kind === 3)
      body = `
      fH = (pplNoise(vHP * 1500.0) - 0.5) * 0.0001 + sin(atan(vHP.x, vHP.z + 0.01) * 3.0) * 0.0;
      float seam = 0.0;
      for (int i = 0; i < 3; i++) { float a = float(i) * 1.047; seam += 1.0 - smoothstep(0.0, 0.0015, abs(vHP.x * cos(a) - (vHP.z + 0.012) * sin(a))); }
      diffuseColor.rgb *= 1.0 - seam * step(1.73, vHP.y) * 0.25;`;
    else body = `fH = (pplNoise(vHP * 300.0) - 0.5) * 0.0002; diffuseColor.rgb *= 0.9 + 0.15 * pplNoise(vHP * 120.0);`;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FABRIC_FRAG}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${body}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = pplBump(-vViewPosition, normal, fH, faceDirection);');
  };
  m.customProgramCacheKey = () => 'peopleGearHD' + kind;
  return m;
}
