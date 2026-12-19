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
import { addRoomLight } from './roomLight';
import { B, EYE_SX, EYE_Y, FACE_K, LID, NBONES, SKIRT_LEN, SKIRT_TOP, STRIDE, UNWARP_GLSL } from './peopleMesh';
import { EYE_PITCH_MAX, EYE_YAW_MAX } from './peopleEyes';
import { FACE_GLSL } from './anthropometry';
import { CLOTH_VERT_FUNCS, CLOTH_VERT_MAIN, NECK_GLSL } from './peopleCloth';
import { HEAD_GLSL } from './peopleHead';
import { COVER_LINE } from './peopleHair';

let patched = false;

/** Instanced skinning: bones of instance i start at matrix i * STRIDE. */
export function patchInstancedSkinning(): void {
  if (patched) return;
  patched = true;
  const chunk = THREE.ShaderChunk.skinning_pars_vertex;
  const from = 'int j = int( i ) * 4;';
  const ret = 'return mat4( v1, v2, v3, v4 );';
  if (!chunk.includes(from) || !chunk.includes(ret)) throw new Error('peopleHD: unexpected skinning chunk');
  // (a bone matrix is affine: its bottom row is always 0 0 0 1, so the people's head bone carries the
  // eyes' turn and blink there, peopleEyes.packEyes; zeroed here so skinning never sees it)
  THREE.ShaderChunk.skinning_pars_vertex = chunk.replace(ret, 'return mat4( vec4( v1.xyz, 0.0 ), vec4( v2.xyz, 0.0 ), vec4( v3.xyz, 0.0 ), v4 );').replace(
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
  float sa = atan(p.x, p.z + 0.01);
  float a = abs(sa);
  float front = mix(1.737, 1.742, fem);
  float side = mix(1.69, 1.675, fem);
  float base = a < 1.3 ? mix(front, side, smoothstep(0.55, 1.3, a)) : mix(side, 1.605, smoothstep(1.75, 2.65, a));
  // (peopleMesh.hairline: the same uneven waves and the temples)
  float jag = 0.0021 * sin(sa * 9.0 + 1.3) + 0.0013 * sin(sa * 23.0 + 0.4) + 0.0007 * sin(sa * 53.0 + 2.0);
  float dx = abs(p.x) - 0.045;
  return base + jag + (1.0 - fem) * 0.006 * exp(-dx * dx / 0.0002) * smoothstep(0.0, 1.0, p.z / 0.04);
}
`;

const BODY_VERT_PARS = /* glsl */ `
float lockW = 0.0; // a facial hair lock's half-width this frame (peopleFacialHair; 0 = not one, or hidden)
vec3 lockT = vec3(0.0, 1.0, 0.0);
attribute float aPart;
attribute float aLimb;
attribute float aAO;
attribute vec3 aAux;
varying vec3 vRest;
varying vec3 vRestN;
varying float vLimb;
varying float vAO;
varying vec3 vAux;
varying float vBend;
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

/**
 * After project_vertex: a facial hair lock (its two vertices baked at one point) opens across to face the
 * camera, by its half-width (sign: the side), never much under a pixel; faded out by 5.8 m (the near
 * body's range is 6). The shadow pass doesn't run this: the locks are flat lines there (no shadow).
 */
const LOCK_PROJECT = /* glsl */ `
#ifdef USE_SKINNING
if (lockW > 0.0) {
  float lockFade = 1.0 - smoothstep(4.2, 5.8, -mvPosition.z);
  vec3 Tv = normalize(normalMatrix * (mat3(skinMatrix) * lockT));
  vec3 b = cross(Tv, normalize(mvPosition.xyz));
  float bl = length(b);
  b = bl > 0.04 ? b / bl : normalize(cross(Tv, vec3(0.0, 0.0, 1.0)) + vec3(1e-4, 0.0, 0.0));
  // (never thinner than ~0.4 px at 1080p (beard ~0.6), whatever the lens: they'd break up into dots)
  float w = max(lockW, -mvPosition.z * (aPart < 12.5 ? 0.0012 : 0.0008) / projectionMatrix[1][1]) * lockFade;
  // (b = Tv x view: the ribbon (l0, r0, l1) winds counter-clockwise on screen with -b on the +w side)
  mvPosition.xyz -= b * sign(aAO) * w;
  gl_Position = projectionMatrix * mvPosition;
  #ifndef FLAT_SHADED
  // shaded as a thin cylinder seen side on: its normal across the hair towards the eye, a little of the
  // skin's under it (the baked frame is edge on to the view: grazing reflections lit lashes silver)
  vec3 toEye = normalize(-mvPosition.xyz);
  vec3 nCyl = toEye - Tv * dot(toEye, Tv);
  vNormal = normalize(mix(vNormal, nCyl * inversesqrt(max(dot(nCyl, nCyl), 1e-6)), 0.8));
  #endif
}
#endif
`;

const BODY_FRAG_PARS = /* glsl */ `
uniform highp sampler2D boneTexture;
varying vec3 vRest;
varying vec3 vRestN;
varying float vLimb;
varying float vAO;
varying vec3 vAux;
varying float vBend;
flat varying int vPartI;
flat varying int vInst;
#ifdef PPL_FAR
const bool pplFar = true;
#else
const bool pplFar = false;
#endif
float pSkin = 0.0;
float pWet = 0.0; // the wet cornea: smoother than skin is ever allowed to be (sharp catchlights)
float pCurv = 0.0; // surface curvature (1/m), from screen-space derivatives: wider scattering on ears, nose, fingers
float pSpec = 1.0;
float pCav = 1.0; // painted cavity occlusion (folds of the face): indirect light only
float pThin = 0.0;
float pRough = 0.6;
float pMetal = 0.0;
float pH = 0.0;
vec3 pSheen = vec3(0.0);
vec4 pplOutfit(int k) {
  int size = textureSize(boneTexture, 0).x;
  int j = (vInst * ${STRIDE} + ${NBONES}) * 4 + k;
  return texelFetch(boneTexture, ivec2(j % size, j / size), 0);
}
/** The eyes' turn (eye radii on the globe) and blink, from the head bone's bottom row (peopleEyes.packEyes). */
vec3 pplEyeLook() {
  int size = textureSize(boneTexture, 0).x;
  int j = (vInst * ${STRIDE} + ${B.head}) * 4;
  float y = texelFetch(boneTexture, ivec2(j % size, j / size), 0).w;
  float p = texelFetch(boneTexture, ivec2((j + 1) % size, (j + 1) / size), 0).w;
  float b = texelFetch(boneTexture, ivec2((j + 2) % size, (j + 2) / size), 0).w;
  return vec3(sin(y * ${EYE_YAW_MAX.toFixed(3)}), sin(p * ${EYE_PITCH_MAX.toFixed(3)}), b);
}
${NOISE}
${HAIRLINE}
${FACE_GLSL}
${UNWARP_GLSL}
${NECK_GLSL}
${HEAD_GLSL}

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

// One fold across a phase x (cycles): a rounded ridge and a narrow valley. x = height (-0.5..0.5),
// y = how deep in the valley (0..1).
vec2 pplFold(float x) {
  float c = 0.5 + 0.5 * cos(x * 6.2832);
  return vec2(pow(c, 0.55) - 0.5, pow(1.0 - c, 5.0));
}

// Garment folds (bind space): height in metres and a crease (0..1) for the dye. g = the garment kind
// (top or bottom code); thick garments fold broader and deeper.
vec2 pplFolds(vec3 p, vec3 n, int part, bool isTop, bool armP, bool legP, int g, float hemY, float sleeve, float legLen, float side, float seed, float px) {
  // the folds fade out once they get under ~4 pixels across (they'd only shimmer)
  float vis = 1.0 - smoothstep(0.009, 0.022, px);
  if (vis <= 0.0) return vec2(0.0, 0.035);
  float thick = (isTop && (g == 4 || g == 5 || g == 12 || g == 13 || g == 14)) || (!isTop && (g == 4 || g == 6)) ? 1.0 : 0.0;
  float tight = (isTop && (g == 6 || g == 8 || g == 9 || g == 10)) || (!isTop && g == 8) ? 1.0 : 0.0;
  float amp = mix(0.0024, 0.0034, thick) * (1.0 - 0.75 * tight);
  float wl = mix(1.0, 1.45, thick); // wavelength scale
  float sd = seed * 13.0;
  float hh = 0.0, cr = 0.0;
  vec2 f;
  if (isTop && !armP) {
    float ax = abs(p.x);
    // drag folds fanning from each armpit down and in across the chest and back
    vec2 q = vec2(ax - 0.15, p.y - 1.31);
    float r = length(q);
    float th = atan(-q.y, -q.x); // 0 = towards the middle, pi/2 = straight down
    float envA = smoothstep(0.03, 0.07, r) * (1.0 - smoothstep(0.12, 0.26 * wl, r)) * step(q.y, 0.03) * smoothstep(-0.2, 0.3, th) * (1.0 - smoothstep(1.3, 1.6, th)) * mix(0.3, 1.0, smoothstep(-0.03, 0.03, p.z)); // (hanging arms pull the front, the back hangs)
    f = pplFold(th * 3.2 / wl + pplNoise(p * 14.0 + sd) * 0.9 + seed);
    hh += f.x * envA * amp * 1.1; cr += f.y * envA;
    // where it hangs loose over the waist: soft ripples round the body, gathering at the sides
    bool tucked = hemY > 0.99;
    float band = tucked ? smoothstep(0.99, 1.01, p.y) * (1.0 - smoothstep(1.05, 1.14, p.y))
                        : smoothstep(hemY, hemY + 0.02, p.y) * (1.0 - smoothstep(hemY + 0.07, hemY + 0.2, p.y));
    float envW = band * (0.45 + 0.55 * smoothstep(0.3, 0.8, abs(n.x)));
    float warp = (pplNoise(vec3(p.x * 9.0, p.y * 3.0, p.z * 9.0) + sd) - 0.5) * 0.06;
    // tucked: the cloth blouses over the belt (vertical pleats); loose: horizontal ripples
    if (tucked) f = pplFold(atan(p.x, p.z) * 7.0 / wl + warp * 20.0);
    else f = pplFold((p.y + warp + ax * ax * 0.6) / (0.048 * wl));
    hh += f.x * envW * amp; cr += f.y * envW * 0.8;
    // across the back: long folds falling from the shoulder blades
    float envB = smoothstep(0.0, -0.04, p.z) * smoothstep(1.0, 1.12, p.y) * (1.0 - smoothstep(1.26, 1.36, p.y)) * (1.0 - tight);
    f = pplFold((p.x + (pplNoise(p * 8.0 + sd) - 0.5) * 0.04) / (0.075 * wl));
    hh += f.x * envB * amp * 0.6; cr += f.y * envB * 0.5;
  } else if (isTop && armP) {
    float phi = atan(n.z, n.x * side); // round the arm
    // folds out of the armpit, diagonally round the upper arm
    float envU = (1.0 - smoothstep(0.08, 0.26, vLimb)) * smoothstep(-0.2, 0.5, -n.x * side + 0.3);
    f = pplFold(vLimb / (0.05 * wl) - phi * 0.45 + pplNoise(p * 20.0 + sd) * 0.6);
    hh += f.x * envU * amp * 0.9; cr += f.y * envU * 0.8;
    // long sleeves bunch above the cuff, in rings that wind round the wrist
    float envC = step(0.5, sleeve) * smoothstep(sleeve - 0.3, sleeve - 0.1, vLimb) * (1.0 - smoothstep(sleeve - 0.04, sleeve, vLimb));
    f = pplFold(vLimb / (0.034 * wl) + phi * 0.35 + pplNoise(p * 25.0 + sd) * 0.8);
    hh += f.x * envC * amp; cr += f.y * envC;
    // short sleeves: the opening hangs in a couple of soft folds
    float envS = step(sleeve, 0.5) * smoothstep(sleeve - 0.16, sleeve - 0.04, vLimb);
    f = pplFold(phi * 2.6 / 6.2832 * 3.0 + pplNoise(p * 12.0 + sd) * 0.7);
    hh += f.x * envS * amp * 0.8; cr += f.y * envS * 0.6;
  } else if (legP) {
    float phi = atan(n.z, n.x * side);
    // from the crotch: diagonals across the top of the thigh (front and inside)
    float envX = smoothstep(0.01, 0.05, vLimb) * (1.0 - smoothstep(0.14, 0.3, vLimb)) * smoothstep(-0.3, 0.4, n.z - n.x * side * 0.6);
    f = pplFold(vLimb / (0.05 * wl) + phi * 0.55 + pplNoise(p * 16.0 + sd) * 0.7);
    hh += f.x * envX * amp; cr += f.y * envX * 0.8;
    // trouser legs that fall straight from the knee hang in long soft vertical folds
    float envL = smoothstep(0.55, 0.7, vLimb) * (1.0 - smoothstep(legLen - 0.12, legLen - 0.04, vLimb)) * step(0.85, legLen) * (1.0 - tight);
    f = pplFold(phi * 2.0 / 6.2832 * 3.0 + vLimb * 2.0 + pplNoise(p * 7.0 + sd) * 0.8);
    hh += f.x * envL * amp * 0.7; cr += f.y * envL * 0.45;
    // the hollow behind the knee and the stack over the shoe, a little deeper than the stitched detail
    float envK = exp(-pow((vLimb - 0.5) / 0.07, 2.0)) * (0.5 + 0.5 * smoothstep(0.2, -0.4, n.z)) * (0.4 + vBend);
    f = pplFold(vLimb / 0.03 + phi * 0.3 + pplNoise(p * 30.0 + sd) * 0.6);
    hh += f.x * envK * amp; cr += f.y * envK;
    float envF = smoothstep(legLen - 0.16, legLen - 0.03, vLimb) * step(0.85, legLen) * (1.0 - tight);
    f = pplFold(vLimb / 0.028 - phi * 0.4 + pplNoise(p * 28.0 + sd) * 0.9);
    hh += f.x * envF * amp; cr += f.y * envF;
  } else if (!isTop && part != 11) {
    // the seat and the fly: pulled lines fanning from the crotch
    vec2 q = vec2(p.x, p.y - 0.82);
    float r = length(q);
    float th = atan(q.y, abs(q.x));
    float envP = smoothstep(0.03, 0.06, r) * (1.0 - smoothstep(0.1, 0.17, r)) * step(p.y, 0.95);
    f = pplFold(th * 2.2 + pplNoise(p * 18.0 + sd) * 0.6);
    hh += f.x * envP * amp * 0.7; cr += f.y * envP * 0.6;
  }
  return vec2(hh * vis, min(cr, 1.0) * vis + 0.035 * (1.0 - vis));
}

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
  vec3 shoeC = o3.rgb; int shoe = int(o3.a + 0.5) % 8; // (above it: the garments' fit and the hood, peopleCloth)
  vec3 hairC = o4.rgb; int hairP = int(o4.a + 0.5);
  vec3 accC = o5.rgb; int uni = int(o5.a + 0.5);
  float sleeve = o6.x, legLen = o6.y, beard = o6.z; int eyeW = int(o6.w + 0.5);
  float lipT = o7.x, age = o7.y, seed = o7.z; int patW = int(o7.w + 0.5);
  // packed extras (peopleLook): eye colour + watch + earrings; pattern + print + make-up + dirt
  int eyeI = eyeW % 8; bool watch = (eyeW / 8) % 2 == 1; int earring = eyeW / 16;
  int pat = patW % 4; int print = (patW / 4) % 8; int makeup = (patW / 32) % 4; float dirt = float(patW / 128) / 3.0;
  float hA = fract(sin(seed * 91.7 + 3.1) * 43758.5), hB = fract(sin(seed * 47.3 + 1.7) * 24634.6);
  pplFace(o0, o1, o3, o4, o5, o6, o7);

  // ---------------------------------------------------- what covers this point
  // 0 skin, 1 top, 2 bottom, 3 shoe, 4 scalp hair, 5 eye, 6 sock, 7 belt, 8 glove, 9 inner shirt
  int cls = 0;
  bool armP = part == 4 || part == 5 || part == 6;
  bool legP = part == 7 || part == 8 || part == 9;
  bool skirtWearer = bot == 3 || bot == 7;
  const float SKIRT_COVER = ${(SKIRT_TOP - SKIRT_LEN + 0.06).toFixed(3)};
  float hemY = 0.935;              // untucked tee
  if (top == 2 || top == 7 || top == 3 || top == 11) hemY = 0.995; // tucked
  if (top == 4 || top == 12 || top == 16) hemY = 0.9;
  if (top == 5 || top == 8 || top == 9 || top == 13) hemY = 0.885;
  if (top == 14) hemY = 0.86; // suit jacket
  if (top == 10) hemY = 0.97;
  bool swim = top == 18; // a two-piece swimsuit (the club's private dance)
  if (swim) hemY = 0.955;
  // the neckline: a smooth signed distance (peopleCloth.NECK_GLSL), so its edge is clean at any angle
  float nsd = pplNeckSD(p, top);
  bool neckOpen = nsd < 0.0;
  float neckLine = 1.43;
  bool collar = top == 2 || top == 3 || top == 7 || top == 14;
  bool hood = top == 4;
  float shoeTop = shoe == 2 ? 0.2 : shoe == 3 ? 0.055 : 0.105;

  float hlY = 9.0;
  if (part == 10) cls = 5;
  else if (part >= 12) cls = 12;
  else if (part == 11) cls = 2;
  else if (part == 0) {
    cls = 0;
    // (the measured forehead height moves the front of a painted (buzz cut) hair line; a hair mesh is
    // shared by everyone, so under one the paint follows the mesh's line)
    hlY = pplHairline(p, fem) + (hairP == 1 ? FM_forehead * (1.0 - smoothstep(0.5, 1.3, abs(atan(p.x, p.z + 0.01)))) : 0.0) - 0.002;
    if (hairP > 0 && p.y > hlY && p.z < 0.12) cls = 4;
  } else if (part == 1) {
    cls = neckOpen ? 0 : 1;
  } else if (part == 2 || part == 3) {
    cls = neckOpen ? 0 : 1;
    // below the top's hem it's always the bottom: trousers, or (under a skirt shell) the skirt's cloth,
    // so nothing that pokes through a skirt, or shows when it swings away, is ever bare skin
    if (p.y < hemY) cls = 2;
  } else if (armP) {
    cls = vLimb < sleeve ? 1 : 0;
    if (part == 6 && uni == 2) cls = 8;
  } else if (legP) {
    cls = (vLimb < legLen && !skirtWearer) ? 2 : 0;
    // under a skirt the upper thighs are covered too (down to just inside the skirt's hem)
    if (skirtWearer && part == 7 && p.y > SKIRT_COVER) cls = 2;
    if (bot == 8 && vLimb < 0.97) cls = 2; // leggings/tights
    if (cls == 0 && p.y < 0.17 && p.y >= shoeTop && (legLen < 0.8 || skirtWearer) && seed > 0.35 && shoe != 3) cls = 6;
    if (p.y < shoeTop || part == 9 && p.y < shoeTop + 0.01) cls = 3;
    if (part == 9 && p.y >= shoeTop + 0.01) cls = (vLimb < legLen && !skirtWearer) ? 2 : 0;
    // the thigh's triangles reach up over the hips: above the hem they're the top, like the torso
    // round them (a per-triangle part switch there is what made hems look torn)
    if (part == 7 && p.y >= hemY) cls = 1;
  }
  // the swimsuit, painted on (it fits like skin, peopleCloth stands nothing off): cups and a band round
  // the ribs, halter straps tied behind the neck, plain briefs, high at the sides and full over the seat;
  // the rest is bare (beachwear, nothing more)
  if (swim && (part == 1 || part == 2 || part == 3 || part == 7)) {
    float ax = abs(p.x);
    float fr = smoothstep(-0.03, 0.01, p.z);
    bool cup = p.z > 0.0 && p.y > 1.262 && p.y < 1.405 - 0.55 * abs(ax - 0.066) && ax < 0.155;
    bool band = abs(p.y - 1.276) < 0.017;
    bool strap = p.z > -0.01 && p.y > 1.385 && p.y < 1.49 && abs(ax - mix(0.07, 0.042, clamp((p.y - 1.39) / 0.09, 0.0, 1.0))) < 0.0065;
    bool tie = part == 1 && p.z < 0.0 && abs(p.y - 1.478) < 0.0065;
    bool brief = p.y < 0.958 - 0.012 * fr && p.y > 0.74 + 1.1 * max(0.0, ax - 0.02) + 0.02 * fr;
    cls = (cup || band || strap || tie) ? 1 : brief ? 2 : 0;
  }
  // a belt on tucked shirts and on most trousers
  bool belt = (uni == 1 || uni == 2 || uni == 3 || ((bot == 0 || bot == 1 || bot == 5) && (hemY > 0.99 || seed < 0.4)));
  if ((part == 2 || part == 3 || part == 7) && belt && cls != 0 && p.y > 0.963 && p.y < (uni > 0 ? 1.005 : 0.993) && hemY > 0.96) cls = 7;
  // open jackets show the shirt underneath
  if (top == 5 && cls == 1 && (part == 2 || part == 1) && p.z > 0.0 && abs(p.x) < 0.062 + (1.42 - p.y) * 0.03 && p.y > hemY) cls = 9;
  // a suit: the shirt in the V between the lapels and at the collar
  float suitV = (p.y - 1.075) * 0.25;
  if (top == 14 && cls == 1 && p.z > 0.0 && (part == 2 || part == 1) && abs(p.x) < suitV && p.y < 1.5) cls = 9;
  if (top == 14 && cls == 1 && part == 1) cls = 9;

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
    float mott2 = pplNoise(p * 190.0 + seed * 5.0);
    c *= 0.93 + 0.12 * mott + 0.035 * (mott2 - 0.5);
    // broad patches a little redder or yellower (skin is never one flat colour, least of all in shade)
    c *= mix(vec3(1.0), vec3(1.05, 0.96, 0.94), smoothstep(0.3, 0.75, pplFbm(p * 17.0 + seed * 5.0)) * 0.8);
    rough = 0.5 + (mott2 - 0.5) * 0.1;
    pSpec = 0.7;
    // pores: a mid-scale cell pattern that still reads at a few metres, finer ones up close;
    // the specular sits on the skin between the pores, so the sheen breaks up instead of a plastic sheet
    float near = 1.0 - smoothstep(0.0015, 0.006, px);
    float pore = pplNoise(p * 950.0);
    h += (pore - 0.5) * 0.00006 * near + (pplNoise(p * 2200.0) - 0.5) * 0.00003 * fine;
    pSpec *= 0.75 + 0.45 * smoothstep(0.2, 0.8, pore) * near + 0.25 * (1.0 - near);
    // the micro-roughness varies pore by pore (and patch by patch), so the sheen is broken, never a sheet
    rough += (pore - 0.5) * 0.12 * near + (mott - 0.5) * 0.08;
    // freckles on some fair skins
    // (few people, sparse, faint, and only where the sun reaches: across the nose and cheeks, the
    // shoulders and forearms; dense dark speckle all over reads as a rash)
    if (skin.r > 0.42 && hA > 0.84 && !pplFar) {
      float fz = part == 0 ? exp(-pow((p.y - 1.63) / 0.03, 2.0)) * step(0.04, p.z) : part == 5 ? 0.6 : part == 2 && p.y > 1.38 ? 0.5 : 0.0;
      c *= 1.0 - smoothstep(0.74, 0.86, pplNoise(p * 380.0 + seed * 3.0)) * 0.13 * fz;
    }
    if ((part == 0 || part == 1) && !pplFar) {
      float hs = mix(1.0, 0.955, fem);
      // face paint in sculpt coordinates (the face below the eyes was compressed into place); ears in mesh ones
      vec3 hp = (vec3(p.x, pplUnwarp(p.y, 1.585 + (${EYE_Y} - 1.585) * hs), p.z) - vec3(0.0, 1.585, -0.01)) / hs;
      vec3 hr = (p - vec3(0.0, 1.585, -0.01)) / hs;
      float ax = abs(hp.x);
      // ---- tone across the face: a redder centre (cheeks, nose, ears, chin), a yellower forehead,
      // darker and a touch violet under the eyes; darker skins flush less visibly
      float fair = smoothstep(0.08, 0.4, skin.r);
      vec2 cq = vec2(ax - 0.044, hp.y - 0.048);
      float cheek = exp(-dot(cq, cq) / 0.0006) * step(0.03, hp.z);
      vec2 nq = vec2(hp.x, (hp.y - 0.0525) * 0.6);
      float nose = exp(-dot(nq, nq) / 0.00028) * smoothstep(0.085, 0.1, hp.z);
      float ear = smoothstep(0.066, 0.076, ax) * step(0.03, hr.y) * step(hr.y, 0.105) * step(hr.z, 0.025);
      float chinR = exp(-(hp.x * hp.x + (hp.y + 0.036) * (hp.y + 0.036)) / 0.0005) * step(0.04, hp.z);
      float red = cheek * 0.6 + nose * 0.5 + ear * 0.22 + chinR * 0.2;
      // (the mottling breaks the flush up into the capillary blotches real cheeks have)
      red *= 0.75 + 0.5 * pplNoise(p * 140.0 + seed * 11.0);
      // and how much a face flushes at all differs person to person (ruddy to even)
      red *= 0.65 + 0.7 * fract(sin(seed * 13.7 + 4.1) * 43758.5453);
      c *= mix(vec3(1.0), vec3(1.07, 0.9, 0.88), red * mix(0.5, 1.0, fair));
      c *= mix(vec3(1.0), vec3(1.03, 1.01, 0.95), smoothstep(0.1, 0.15, hp.y) * step(0.02, hp.z) * 0.7);
      // thin ears glow red when the light is behind them
      pThin = ear * 0.35 + nose * 0.12;
      if (makeup > 0) c = mix(c, c * vec3(1.12, 0.86, 0.88), cheek * 0.5 * fair);
      float ageF = smoothstep(0.35, 0.95, age);
      // ---- the eyes' surroundings: lid margins, the upper lash line, the lid crease (the lids are
      // sculpted round the eyeball, cut along pplLidOpen: the paint follows the same curve)
      vec3 ec = pplEyeC(hs);
      float eu = (abs(p.x) - ec.x) / PPL_EYE_R, ev = (p.y - ec.y) / PPL_EYE_R;
      float lidD = pplLidOpen(eu, ev, fem) / 0.7; // eyeball radii outside the opening
      float lidF = smoothstep(ec.z - 0.004, ec.z + 0.002, p.z) * (1.0 - smoothstep(1.6, 2.2, length(vec2(eu, ev))));
      float upSide = smoothstep(-0.12, 0.12, ev - (pplLidUp(eu, fem) - 0.2));
      // the upper lash line: the darkest line in a face, thickest towards the outer corner
      float lashW = 0.07 + 0.06 * smoothstep(-0.3, 0.9, eu) + 0.04 * fem;
      float lashUp = (1.0 - smoothstep(lashW * 0.4, lashW, lidD)) * upSide * lidF;
      // the lower lid: a thin wet, pinker margin and sparse short lashes
      float lowM = (1.0 - smoothstep(0.02, 0.09, lidD)) * (1.0 - upSide) * lidF;
      // the upper lid skin up to the crease, a little darker; the crease itself a shadowed line
      float lidSkin = (1.0 - smoothstep(0.35, 0.55, lidD)) * upSide * lidF;
      // (only over the eye: past the corners the opening's distance turns a corner and the crease drew
      // an L down beside the nose)
      float overEye = 1.0 - smoothstep(0.75, 1.0, abs(eu / ${LID.half.toFixed(3)}));
      // (the person's fold, pplLidFold: as high and as deep as the sculpt's groove; hooded lids shade it)
      vec3 fold = pplLidFold(seed, fem, age);
      float crease = exp(-pow((lidD - fold.x) / 0.09, 2.0)) * upSide * lidF * overEye * fold.y * (1.0 - 0.5 * fold.z);
      float hoodSh = exp(-pow((lidD - fold.x + 0.02) / 0.14, 2.0)) * upSide * lidF * overEye * fold.z;
      c *= mix(vec3(1.0), vec3(0.93, 0.86, 0.86), lidSkin * 0.6);
      c *= 1.0 - crease * 0.2 - hoodSh * 0.12;
      pCav *= 1.0 - hoodSh * 0.3;
      // the lid margins: a thin rim of lighter, moister skin just outside the lash line catches the light
      float lidRim = pplBand(lidD, 0.012, 0.05, 0.01) * lidF * overEye;
      c = mix(c, c * vec3(1.1, 1.0, 0.98) + 0.015, lidRim * 0.5 * (1.0 - upSide * 0.4));
      rough = mix(rough, 0.32, lidRim);
      c = mix(c, c * vec3(1.05, 0.72, 0.7), lowM * 0.55);
      c = mix(c, vec3(0.025, 0.018, 0.015), lashUp * mix(0.85, 0.95, fem));
      c = mix(c, c * 0.6, (1.0 - smoothstep(0.03, 0.1, lidD)) * (1.0 - upSide) * lidF * 0.35);
      rough = mix(rough, 0.3, lowM);
      h -= crease * 0.00025;
      pCav *= 1.0 - crease * 0.35 - lidSkin * 0.1;
      if (makeup >= 2) c = mix(c, vec3(0.015, 0.01, 0.01), (1.0 - smoothstep(lashW * 0.8, lashW * 1.6 + 0.05 * max(0.0, eu), lidD)) * upSide * lidF);
      if (makeup == 3) c = mix(c, (hB > 0.5 ? vec3(0.16, 0.08, 0.07) : vec3(0.14, 0.07, 0.12)) * mix(1.0, 2.0, skin.r), lidSkin * 0.55);
      // ---- age: crow's feet, the folds from nose to mouth, bags under the eyes, age spots
      {
        vec2 a0 = vec2(0.0195, 0.046), a1 = vec2(0.034, -0.004);
        vec2 q = vec2(ax, hp.y) - a0, ab = a1 - a0;
        float tq = clamp(dot(q, ab) / dot(ab, ab), 0.0, 1.0);
        float dl = length(q - ab * tq);
        // the nasolabial fold: a shadowed crease at any age (deeper with age), lit on its cheek side
        float fold = (1.0 - smoothstep(0.0, 0.0055, dl)) * step(0.07, hp.z) * (1.0 - smoothstep(0.85, 1.0, tq));
        float foldSide = smoothstep(-0.003, 0.003, (q.x * ab.y - q.y * ab.x) / length(ab));
        h -= fold * (0.0004 + 0.001 * ageF);
        c *= 1.0 - fold * (0.04 + 0.08 * ageF) * (1.0 - foldSide * 0.5);
        pCav *= 1.0 - fold * (0.25 + 0.2 * ageF) * (1.0 - foldSide * 0.6);
        vec2 ecq = vec2(ax - 0.056, hp.y - 0.08);
        float er = length(ecq);
        float crow = sin(atan(ecq.y, ecq.x) * 26.0) * smoothstep(0.004, 0.008, er) * (1.0 - smoothstep(0.012, 0.022, er)) * step(0.0, ecq.x + 0.004);
        h += crow * 0.00008 * ageF * fine * smoothstep(0.3, 0.7, pplNoise(vec3(ecq * 900.0, seed)));
        vec2 bq = vec2(ax - 0.033, (hp.y - 0.06) * 1.5);
        float bag = exp(-dot(bq, bq) / 0.00014) * step(0.06, hp.z);
        h += bag * (0.0002 + 0.0006 * ageF);
        c *= mix(vec3(1.0), vec3(0.88, 0.83, 0.87), bag * (0.25 + 0.4 * max(ageF, hB * 0.5)));
        // jowls: the jaw line softens and the skin under it shades
        c *= 1.0 - smoothstep(0.04, -0.06, hp.y) * smoothstep(0.03, 0.06, ax) * ageF * 0.06;
        // a few small, warm age spots (big grey blotches read as dirt)
        c *= mix(vec3(1.0), vec3(0.9, 0.86, 0.8), smoothstep(0.8, 0.92, pplNoise(p * 280.0 + 9.0)) * ageF * 0.7);
      }
      // earrings: a stud or a small hoop on the lobe
      if (earring > 0) {
        vec2 lo = vec2(ax - 0.078, hr.y - 0.031 - FM_earY / hs);
        float stud = 1.0 - smoothstep(0.0022, 0.003, length(vec2(lo.x * 0.6, lo.y)));
        if (earring == 2) stud = max(stud, pplLine(length(vec2(lo.x * 0.4, lo.y + 0.006)) - 0.0065, 0.0012, px));
        stud *= smoothstep(0.06, 0.07, ax) * step(hp.z, 0.025);
        c = mix(c, hA > 0.5 ? vec3(0.9, 0.7, 0.35) : vec3(0.8), stud);
        metal = mix(metal, 1.0, stud);
        rough = mix(rough, 0.2, stud);
        sss *= 1.0 - stud;
        pThin *= 1.0 - stud;
      }
      // ---- cavities: light that can't reach into the folds (indirect light and, a little, the colour)
      {
        float inner = exp(-(pow(ax - 0.017, 2.0) + pow(hp.y - 0.077, 2.0)) / 0.00005) * step(0.05, hp.z);
        vec2 alq = vec2(ax - 0.0195, (hp.y - 0.043) * 0.7);
        float alar = exp(-pow((length(alq) - 0.0045) / 0.0022, 2.0)) * step(0.08, hp.z) * step(hp.y, 0.053);
        float nostril = exp(-(pow((ax - 0.0062) / 0.0045, 2.0) + pow((hp.y - 0.0415) / 0.003, 2.0))) * step(0.095, hp.z);
        float under = smoothstep(-0.2, -0.7, n.y) * step(0.085, hp.z) * exp(-pow((hp.y - 0.037) / 0.006, 2.0)) * (1.0 - smoothstep(0.012, 0.022, ax));
        float corner = exp(-(pow(ax - 0.027, 2.0) + pow(hp.y + 0.001, 2.0)) / 0.000018) * step(0.07, hp.z);
        float mento = exp(-pow((hp.y + 0.0145) / 0.004, 2.0)) * (1.0 - smoothstep(0.012, 0.02, ax)) * step(0.08, hp.z);
        float jawU = smoothstep(-0.3, -0.8, n.y) * step(hp.y, -0.03);
        float earB = smoothstep(0.075, 0.082, ax) * exp(-pow((hr.y - 0.067) / 0.012, 2.0)) * step(-0.012, hr.z) * step(hr.z, 0.01);
        float cav = inner * 0.5 + alar * 0.45 + nostril * 0.9 + under * 0.35 + corner * 0.5 + mento * 0.3 + jawU * 0.25 + earB * 0.45;
        pCav *= 1.0 - min(cav, 0.9);
        c *= 1.0 - min(nostril * mix(0.45, 0.75, smoothstep(0.0, -0.5, n.y)) + alar * 0.1 + corner * 0.12, 0.85);
        pSpec *= 1.0 - min(nostril, 1.0) * 0.8;
      }
      // ---- oily T-zone: forehead, the nose's ridge and tip; drier cheeks
      float tz = (exp(-hp.x * hp.x / 0.0014) * smoothstep(0.09, 0.14, hp.y) + exp(-hp.x * hp.x / 0.00015) * smoothstep(0.035, 0.06, hp.y) * (1.0 - smoothstep(0.08, 0.1, hp.y)) + nose * 0.8) * step(0.05, hp.z);
      tz = min(tz, 1.0);
      rough -= tz * 0.12;
      rough += cheek * 0.06;
      pSpec *= 1.0 + tz * 0.35;
      // forehead lines with age
      h += sin(hp.y * 900.0 + pplNoise(hp * 80.0) * 4.0) * 0.00006 * age * step(0.115, hp.y) * step(hp.y, 0.15) * step(0.04, hp.z) * fine;
      // ---- lips
      float mx = ax / 0.0265;
      // vermilion heights from the person's measurements (sculpt units: compressed by FACE_K below the
      // eyes). The upper border is a cupid's bow: two peaks either side of a dip over the philtrum, then
      // falling away to the corners; the lower one a fuller curve. Both meet the mouth line at the corners.
      float bow = 0.0008 * exp(-pow((mx - 0.21) / 0.12, 2.0)) - 0.0006 * exp(-pow(mx / 0.08, 2.0));
      float upper = 0.0139 + FM_lipU / (${FACE_K} * hs) + bow - 0.0095 * pow(smoothstep(0.22, 1.0, mx), 1.3);
      float lower = -0.0079 - FM_lipL / (${FACE_K} * hs) + 0.0102 * pow(smoothstep(0.08, 1.0, mx), 1.6);
      float ly = hp.y + 0.003; // the mouth sits 3 mm below the face's centre line
      float lip = pplBand(ly, lower, upper, max(px, 0.0016)) * step(0.08, hp.z);
      lip *= 1.0 - smoothstep(0.85, 1.03, mx);
      // (the edge of the vermilion is a soft border, not a drawn line; a faint pale rim above the upper lip)
      float rim = exp(-pow((ly - upper - 0.0012) / 0.0011, 2.0)) * step(0.08, hp.z) * (1.0 - smoothstep(0.6, 0.95, mx));
      c *= 1.0 + rim * 0.06 * fair;
      vec3 lipC = skin * mix(vec3(0.9, 0.66, 0.66), vec3(0.88, 0.72, 0.7), 1.0 - fair);
      // darker skins: the lips darker and cooler towards the outer edge
      lipC *= mix(1.0, 0.82, (1.0 - fair) * smoothstep(0.0, 0.004, abs(ly - mix(lower, upper, 0.5)) - 0.002));
      // fine vertical lines on the lips
      lipC *= 0.92 + 0.08 * sin(hp.x * 2600.0 + pplNoise(hp * 300.0) * 3.0) * fine;
      // the upper lip a little darker (it faces down), the lower one fuller in colour
      lipC *= ly > 0.0035 ? 0.9 : 1.03;
      if (makeup > 0) lipC = mix(lipC, lipC * vec3(1.15, 0.78, 0.82), 0.5);
      // lipstick on a few (most lips are natural)
      // (only a red / rose / berry accent is a lipstick: a green or blue accent was painted on the lips)
      vec3 lsC = (accC.r > accC.g * 1.4 && accC.r > accC.b) ? accC : vec3(0.55, 0.16, 0.2);
      if (lipT > 0.9 || makeup == 3) lipC = mix(lipC, lsC * 0.6 + vec3(0.12, 0.0, 0.01), 0.55);
      c = mix(c, lipC, lip);
      rough = mix(rough, ly > 0.0035 ? 0.4 : 0.32, lip);
      pSpec = mix(pSpec, 1.0, lip);
      // the mouth: where the lips meet, a soft dark line, darkest at the corners
      // (level or a touch down at the corners: a neutral mouth, not a painted smile)
      float mline = ly - 0.0035 + 0.0007 * mx * mx;
      float mouth = (1.0 - smoothstep(0.0003, max(0.0014, px * 1.2), abs(mline))) * (1.0 - smoothstep(0.95, 1.05, mx)) * step(0.08, hp.z);
      c = mix(c, vec3(0.06, 0.025, 0.022) * mix(1.0, 0.6, smoothstep(0.6, 1.0, mx)), mouth * mix(0.5, 0.75, smoothstep(0.5, 1.0, mx)));
      pCav *= 1.0 - mouth * 0.5;
      // ---- the soft edge of the hair line: fine, shorter hairs thinning out over the last centimetre
      // below it, lying along the hair's direction (up and back on the forehead, down at the temples)
      if (hairP == 2 || hairP == 1) {
        float below = hlY - p.y;
        float fr = (1.0 - smoothstep(0.0, mix(0.011, 0.008, fem), below)) * step(-0.001, below) * step(p.z, 0.12);
        if (fr > 0.0) {
          float az = atan(p.x, p.z + 0.01);
          float fs = pplNoise(vec3(az * 0.09 * 2400.0, p.y * 260.0, seed * 7.0));
          float fc = pplNoise(vec3(az * 0.09 * 300.0, p.y * 60.0, seed * 3.0));
          float dens = fr * fr * (0.55 + 0.45 * fc);
          float hairs = mix(dens * 0.75, smoothstep(1.0 - dens, 1.0 - dens + 0.2, fs), fine);
          c = mix(c, mix(hairC, c, 0.35) * 0.9, hairs * 0.85);
          rough = mix(rough, 0.55, hairs);
          sss *= 1.0 - hairs * 0.5;
        }
      }
      // ---- eyebrows: hairs drawn along the brow's direction (inner ones up, outer ones out and down)
      vec2 q;
      float brow = pplBrow(hp, ax, side, seed, fem, q);
      float bang = mix(1.2, -0.35, smoothstep(-0.02, 0.012, q.x)); // hair direction (radians from horizontal)
      vec2 bd = vec2(cos(bang), sin(bang));
      float hairs = pplNoise(vec3(dot(q, vec2(-bd.y, bd.x)) * 1400.0, dot(q, bd) * 220.0, seed * 7.0));
      float strands = mix(0.55, 0.25 + 0.9 * hairs, fine + (1.0 - fine) * 0.3);
      vec3 browC = mix(hairC * 0.7, skin * 0.35, 0.2) * mix(1.0, 1.5, smoothstep(0.7, 0.95, age) * step(0.3, hairs));
      float bdens = brow * clamp(strands, 0.0, 1.0) * mix(0.85, 0.72, fem) * mix(1.0, 0.8, ageF);
      c = mix(c, browC, bdens);
      h += bdens * 0.00015;
      rough = mix(rough, 0.6, bdens);
      sss *= 1.0 - bdens * 0.6;
      // ---- facial hair
      if (fem < 0.5) {
        int bst = pplBeardStyle(beard, seed);
        // even clean-shaven: the blue-grey shadow of the hair under the skin (darker hair on fairer skin)
        float shadowM = pplBeardMask(hp, ax, 2);
        float dark = 1.0 - smoothstep(0.05, 0.35, dot(hairC, vec3(0.33)));
        c *= mix(vec3(1.0), vec3(0.9, 0.92, 0.96), shadowM * dark * fair * 0.5 * (bst == 0 ? 1.0 : 0.6));
        if (bst == 1) {
          // stubble: short dark points over the beard area, thinning at its edges
          float edge = shadowM * smoothstep(0.25, 0.75, pplNoise(hp * 160.0) + shadowM * 0.5);
          float dots = smoothstep(0.5, 0.8, pplNoise(hp * 2400.0));
          vec3 stubC = mix(c * vec3(0.55, 0.55, 0.6), hairC * 1.4, 0.45);
          c = mix(c, stubC, edge * (0.25 + 0.55 * mix(0.5, dots, fine)) * clamp(beard * 2.4, 0.0, 1.0));
          rough += edge * 0.08;
        } else if (bst >= 2) {
          float m = pplBeardMask(hp, ax, bst);
          // hair runs down and out from the face; clumps, strands, a ragged edge
          vec3 bdir = normalize(vec3(sign(hp.x) * 0.35 * smoothstep(0.02, 0.06, ax), -1.0, 0.15));
          vec3 bq = hp - bdir * dot(hp, bdir);
          float strand = pplNoise(bq * 1100.0 + seed * 3.0);
          float clump = pplNoise(bq * 260.0 + seed * 5.0);
          float edgeN = pplNoise(hp * 220.0 + seed);
          float dens = smoothstep(0.05, 0.95, m + (edgeN - 0.5) * 0.5);
          // never a solid mat: the skin shows between the hairs, more where it is thin
          dens *= mix(0.88, mix(0.6, 1.0, strand), fine) * mix(0.8, 1.0, clump) * mix(0.75, 0.95, beard);
          // the skin shows through at the edge; strays beyond it
          dens = max(dens, smoothstep(0.82, 0.92, pplNoise(hp * 900.0)) * smoothstep(0.0, 0.3, m) * 0.6);
          // lit tips catch the light: dark hair reads as dark brown-grey, never a black hole
          vec3 tipC = hairC * 1.4 + vec3(0.02, 0.017, 0.014);
          vec3 bc = mix(hairC * 0.8, tipC, clump * mix(0.5, strand, fine)) * (0.85 + 0.3 * clump);
          // greying: the chin first
          float grey = smoothstep(0.45, 0.9, age) * (0.5 + 0.5 * exp(-pow((hp.y + 0.04) / 0.03, 2.0)));
          bc = mix(bc, vec3(0.55, 0.54, 0.52) * (0.7 + 0.5 * strand), grey * smoothstep(0.35, 0.65, pplNoise(hp * 700.0)) );
          // roots and the inside of the beard darker
          bc *= mix(0.7, 1.0, smoothstep(0.2, 0.9, m));
          c = mix(c, bc, dens);
          rough = mix(rough, 0.62 - 0.12 * strand, dens);
          pSpec = mix(pSpec, 0.5, dens);
          sss *= 1.0 - dens;
          pThin *= 1.0 - dens;
          h += (strand * 0.0005 + clump * 0.0012) * dens;
          pCav *= 1.0 - dens * 0.2 * (1.0 - clump);
        }
      }
    } else if (armP) {
      // palms lighter, knuckles and elbows a little darker/redder, nails
      float inward = -n.x * side;
      // elbows: a little darker and drier
      if (part == 5 || part == 4) {
        float elbow = exp(-pow((vLimb - 0.52) / 0.05, 2.0)) * smoothstep(0.0, 0.6, -n.z);
        c *= 1.0 - elbow * 0.12;
        rough += elbow * 0.1;
        h += sin(vLimb * 400.0 + pplNoise(p * 200.0) * 3.0) * elbow * 0.00012 * (1.0 - vBend);
      }
      if (part == 6) {
        // knuckles darker (more so on darker skin), creases on the finger joints
        float back = smoothstep(0.1, 0.6, -inward);
        float knk = exp(-pow((vLimb - 1.165) / 0.018, 2.0)) * back;
        c *= 1.0 - knk * mix(0.25, 0.1, smoothstep(0.08, 0.4, skin.r));
        h += sin(vLimb * 900.0) * 0.00008 * smoothstep(1.13, 1.17, vLimb) * fine;
        c = mix(c, c * vec3(1.18, 1.08, 1.02) + 0.03, smoothstep(0.2, 0.7, inward) * 0.6);
        float nail = smoothstep(1.285, 1.3, vLimb) * smoothstep(0.3, 0.6, -inward);
        c = mix(c, mix(skin, vec3(0.75, 0.55, 0.52), 0.5), nail * 0.7);
        rough = mix(rough, 0.3, nail);
        c *= mix(vec3(1.0), vec3(1.03, 0.92, 0.9), exp(-pow((vLimb - 1.17) / 0.02, 2.0)) * 0.6);
      }
    }
    if (part == 8 || part == 7) {
      float knee = exp(-pow((vLimb - 0.5) / 0.05, 2.0)) * smoothstep(0.0, 0.5, n.z);
      c *= 1.0 - knee * 0.1;
    }
    // dark skin tones: less red flush, keep sheen
    sheen = skin * 0.12;
    // contact shadow where a garment edge stands off the skin (sleeve and shorts hems, the neckline):
    // the layering reads from the street, where the millimetre geometry can't
    float cs = 0.0;
    if (armP && sleeve > -0.05) cs = 1.0 - smoothstep(0.0, 0.035, vLimb - sleeve);
    if (legP && !skirtWearer && legLen < 0.9) cs = max(cs, 1.0 - smoothstep(0.0, 0.035, vLimb - legLen));
    if ((part == 1 || part == 2) && !swim) cs = max(cs, smoothstep(-0.018, 0.0, nsd) * 0.7);
    // right under a sleeve's hem: the inside of the sleeve (its opening stands off the arm, peopleCloth)
    float cs2 = armP && sleeve > 0.1 && sleeve < 0.9 ? 1.0 - smoothstep(0.0, 0.022, vLimb - sleeve) : 0.0;
    c *= 1.0 - cs * 0.3 - cs2 * 0.3;
  }
  // ---------------------------------------------------- scalp hair (buzz cut / under a hair mesh)
  if (cls == 4) {
    float strand = pplNoise(vec3(p.x * 1500.0, p.y * 400.0, p.z * 1500.0));
    float above = p.y - hlY;
    if (hairP == 1) {
      // a buzz cut: short hairs over the scalp, thinning out over the last centimetre
      c = mix(skin, hairC, 0.55 + 0.3 * strand);
      sss = 0.5;
      rough = 0.55;
      float edge = smoothstep(-0.002, 0.01, above + (pplNoise(p * 260.0) - 0.5) * 0.004);
      float dots = mix(0.6, smoothstep(0.35, 0.75, pplNoise(p * 2200.0)), fine);
      c = mix(skin, mix(skin * 0.8, c * 0.85, mix(dots, 1.0, smoothstep(0.004, 0.014, above))), 0.15 + 0.85 * edge);
    } else {
      // under a hair mesh: the roots, so a gap between its wisps shows dark hair, never bare scalp
      c = mix(skin * 0.75, hairC * (0.5 + 0.3 * strand), mix(0.55, 0.85, smoothstep(0.0, 0.01, above)));
      rough = 0.6;
      sss = 0.3;
    }
  }
  // ---------------------------------------------------- eyes (lids painted on the eyeball)
  if (cls == 5) {
    // (the lids turn with the eye's tilt, pplEyeTilt; the iris stays put)
    float u0 = vAux.x, v0 = vAux.y, eth = pplEyeTilt(seed);
    float u = u0 * cos(eth) + v0 * sin(eth), v = v0 * cos(eth) - u0 * sin(eth);
    // the eye's opening: the sculpted lids' edges (pplLidUp / pplLidLo), with the measured fissure width
    // and height (relative to the mean for the sex); the paint never shows more than the lids do
    float k = clamp(u / (${LID.half.toFixed(3)} * (1.0 + FM_fissW)), -1.0, 1.0);
    float open = mix(1.0, 1.04, fem) * (1.0 + FM_fissH);
    float m0 = ${LID.mid.toFixed(3)} + ${LID.tilt.toFixed(3)} * k;
    float uk = u / (1.0 + FM_fissW);
    float vu = min(m0 + (pplLidUp(uk, fem) - m0) * open, pplLidUp(u, fem) - 0.012);
    float vl = max(m0 + (pplLidLo(uk) - m0) * open, pplLidLo(u) + 0.012);
    // the eyes' turn (both together) and blinks: the upper lid comes down over the eyeball
    vec3 el = pplEyeLook();
    vu = mix(vu, vl + 0.015, el.z * 0.97);
    vec2 eyeTurn = vec2(el.x * side * ${EYE_SX.toFixed(3)}, -el.y);
    float ins = step(0.0, vAux.z) * pplBand(v, vl, vu, 0.01);
    // the iris lies ~2.5 mm behind the cornea: seen at an angle it shifts against the eye's rim
    // (parallax through the clear dome, from the eye's own surface frame in view space)
    u0 -= eyeTurn.x;
    v0 -= eyeTurn.y;
    vec2 ip = vec2(u0, v0);
    {
      vec3 dp1 = dFdx(vViewPosition), dp2 = dFdy(vViewPosition);
      vec2 du1 = dFdx(vAux.xy), du2 = dFdy(vAux.xy);
      vec3 N = normalize(cross(dp1, dp2));
      vec3 V = normalize(vViewPosition);
      if (dot(N, V) < 0.0) N = -N;
      vec3 p2 = cross(dp2, N), p1 = cross(N, dp1);
      vec3 T = p2 * du1.x + p1 * du2.x, Bt = p2 * du1.y + p1 * du2.y;
      float im = inversesqrt(max(1e-12, max(dot(T, T), dot(Bt, Bt))));
      vec2 vt = vec2(dot(V, T * im), dot(V, Bt * im));
      ip -= vt / max(dot(V, N), 0.35) * vec2(${(0.2 * 1.2).toFixed(3)}, 0.2) * (1.0 - smoothstep(0.35, 0.6, length(vec2(u0, v0))));
    }
    // the iris sits a little low and in (the eyes converge slightly); radius ~5.8 mm
    float r = length(ip + vec2(0.02, 0.015));
    float rc = length(vec2(u0 + 0.02, v0 + 0.015)); // (on the cornea: the dome and the limbus)
    vec3 irisC = eyeI == 0 ? vec3(0.13, 0.06, 0.025) : eyeI == 1 ? vec3(0.12, 0.22, 0.36) : eyeI == 2 ? vec3(0.13, 0.19, 0.08) : eyeI == 3 ? vec3(0.04, 0.022, 0.012) : vec3(0.2, 0.12, 0.05);
    float ang = atan(ip.y + 0.015, ip.x + 0.02);
    // radial fibres (crypts and furrows) with a lighter ring round the pupil (the collarette), darker
    // towards the rim: depth, not a flat disc of colour
    float fib = pplNoise(vec3(ang * 16.0, r * 26.0, seed * 9.0)) * 0.7 + pplNoise(vec3(ang * 40.0, r * 60.0, seed * 3.0)) * 0.3;
    float collar = exp(-pow((r - 0.235) / 0.05, 2.0));
    vec3 iris = irisC * (0.55 + 0.9 * fib) * mix(1.3, 0.55, smoothstep(0.28, 0.46, r)) * (1.0 + collar * 0.45);
    // the limbal ring: a dark rim round the iris (stronger in young eyes)
    iris = mix(iris, irisC * 0.2, smoothstep(0.38, 0.46, r) * (0.6 + 0.35 * (1.0 - age)));
    // the white: never paper white; warmer and a little bloodshot towards the corners, pinker inside
    float au = abs(u);
    // (the white curves away from the light round to the corners: duller there; a fine web of vessels)
    vec3 sclera = vec3(0.66, 0.62, 0.58) * mix(1.0, 0.82, smoothstep(0.45, 1.1, au));
    float ves = smoothstep(0.62, 0.8, pplNoise(vec3(atan(v, u) * 9.0, au * 14.0, seed * 2.0))) * smoothstep(0.5, 1.0, au) * fine;
    sclera = mix(sclera, vec3(0.7, 0.42, 0.38), ves * 0.35);
    sclera = mix(sclera, vec3(0.74, 0.5, 0.46), smoothstep(0.5, 1.15, au) * (0.3 + 0.2 * pplNoise(vec3(u * 40.0, v * 40.0, seed))) * (u < 0.0 ? 1.4 : 0.7));
    sclera *= mix(1.0, 0.9, smoothstep(0.3, 0.85, age));
    sclera = mix(sclera, sclera * vec3(1.0, 0.95, 0.82), smoothstep(0.5, 1.0, age) * 0.5); // (yellowing)
    vec3 eye = mix(sclera, iris, 1.0 - smoothstep(0.455, 0.475, r));
    // the limbus: the iris's edge seen through the cornea's rim, a soft grey-blue ring blending into the white
    eye = mix(eye, eye * vec3(0.62, 0.64, 0.7), exp(-pow((rc - 0.48) / 0.03, 2.0)) * 0.5);
    // the caruncle: the small pink mound in the inner corner
    eye = mix(eye, skin * vec3(1.1, 0.66, 0.64) + vec3(0.06, 0.01, 0.01), (1.0 - smoothstep(-0.88, -0.7, k)));
    // the pupil: wide in the dark, small in daylight (and smaller with age)
    float pr = mix(0.13, 0.22, uRoomNight) * mix(1.0, 0.82, smoothstep(0.4, 1.0, age));
    eye = mix(eye, vec3(0.006), 1.0 - smoothstep(pr - 0.012, pr + 0.008, r));
    // the upper lid's margin and lashes throw a soft band of shadow over the top of the eyeball (a wide
    // one: with it the white never rings the iris, the eye doesn't stare), the lower lid a little
    eye *= mix(1.0, 0.32, smoothstep(vu - 0.34, vu - 0.02, v));
    eye *= mix(0.82, 1.0, smoothstep(vl, vl + 0.18, v));
    // and the white is wetter, darker and pinker right in the corners
    eye *= 1.0 - 0.25 * smoothstep(0.75, 1.0, abs(k));
    float liner = makeup >= 2 ? 0.05 : 0.0;
    float lash = smoothstep(vu - 0.07 - fem * 0.03 - liner, vu - 0.01, v) + (1.0 - smoothstep(vl + 0.0, vl + 0.03 + liner * 0.5, v)) * 0.45;
    eye = mix(eye, vec3(0.02, 0.012, 0.01), clamp(lash, 0.0, 1.0));
    // the wet line along the lower lid (the tear meniscus): pink, glossy
    float tear = (1.0 - smoothstep(vl + 0.02, vl + 0.06, v)) * smoothstep(vl - 0.01, vl + 0.015, v);
    eye = mix(eye, skin * vec3(1.05, 0.72, 0.7) + vec3(0.03, 0.01, 0.01), tear * 0.6);
    // the lids themselves: skin, with a crease above; liner and shadow for some
    vec3 lid = skin * mix(1.0, 0.82, pplBand(v, vu + 0.16, vu + 0.26, 0.03));
    // the upper lash line: the darkest line in a face, what makes the eyes read from a distance
    lid = mix(lid, vec3(0.03, 0.02, 0.016), pplBand(v, vu - 0.03, vu + 0.03 + 0.02 * max(0.0, k), 0.02) * mix(0.55, 0.75, fem));
    if (makeup >= 2) lid = mix(lid, vec3(0.015, 0.01, 0.01), pplBand(v, vu - 0.02, vu + 0.06 + 0.04 * max(0.0, k), 0.02));
    if (makeup == 3) lid = mix(lid, (hB > 0.5 ? vec3(0.16, 0.08, 0.07) : vec3(0.14, 0.07, 0.12)) * mix(1.0, 2.0, skin.r), pplBand(v, vu + 0.04, vu + 0.3, 0.06) * 0.6);
    c = mix(lid, eye, ins);
    rough = mix(0.48, 0.06, ins);
    pWet = ins;
    // the cornea bulges ~0.8 mm out of the globe over the iris: its highlight sits on a dome (and moves
    // over it as you move), not a flat reflection of the eyeball
    h += 0.0008 * pow(max(0.0, 1.0 - (rc / 0.53) * (rc / 0.53)), 1.5) * ins;
    // the cornea: a clear wet dome, so the sky and the sun leave a bright catchlight over the iris
    pSpec = mix(0.7, mix(1.4, 2.4, 1.0 - smoothstep(0.4, 0.5, r)), ins);
    sss = 1.0 - ins;
    sheen = skin * 0.1 * (1.0 - ins);
  }
  // ---------------------------------------------------- facial hair locks (peopleFacialHair.ts)
  if (cls == 12) {
    // vAux: across the lock (-1..1), along it (0 root .. 1 tip), the lock's hash
    float lu = vAux.x, lt = vAux.y, lh = vAux.z;
    bool lashP = part == 13, browP = part == 14;
    float tone = 0.8 + 0.4 * fract(lh * 7.31);
    float edge = 1.0 - lu * lu;
    float str = pplNoise(vec3(lu * 2.5 + lh * 91.0, lt * 3.0, lh * 13.0));
    // darker at the root and between the hairs of a clump, the tips lighter and catching the light
    vec3 tipC = hairC * 1.45 + vec3(0.02, 0.017, 0.014);
    c = mix(hairC * 0.7, tipC, smoothstep(0.15, 1.0, lt) * 0.35) * tone * (0.8 + 0.35 * str) * mix(0.78, 1.0, edge);
    // greying, salt and pepper: whole hairs go white, the beard (the chin) before the brows
    float greyP = browP ? smoothstep(0.62, 1.0, age) * 0.45 : smoothstep(0.42, 0.9, age) * (0.7 + 0.3 * smoothstep(0.02, -0.04, vRest.y - 1.585));
    if (!lashP && fract(lh * 3.17) < greyP) c = vec3(0.6, 0.59, 0.56) * (0.75 + 0.3 * str);
    // brows a little darker than the hair; lashes nearly black whatever the hair (mascara blacker)
    if (browP) c *= 0.85;
    if (lashP) c = makeup >= 2 ? vec3(0.006) : mix(vec3(0.016, 0.012, 0.01), hairC * 0.45, 0.3);
    rough = 0.46 + 0.12 * str;
    pSpec = lashP ? 0.25 : 0.5;
    if (lashP) rough = 0.7;
    sss = 0.0;
    pThin = 0.0;
    sheen = c * 0.5;
    // (the sky's reflection off a thin hair is mostly blocked by the hairs round it, the lashes by the lid and
    // the brow: with the full sky they read silver-grey)
    pCav *= lashP ? 0.25 : mix(0.45, 0.8, smoothstep(0.0, 0.6, lt));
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
      // toe cap, heel counter and the eyestay: overlays in a second tone, each edged by a stitch line
      // (a plain white upper read as one blob from the street)
      float toeCap = smoothstep(0.075, 0.085, p.z) * step(p.y, 0.06);
      float heel = smoothstep(-0.035, -0.045, p.z) * step(p.y, 0.085);
      vec3 tone2 = dot(c, vec3(0.33)) > 0.35 ? c * vec3(0.8, 0.8, 0.82) : c * 1.6 + 0.03;
      c = mix(c, shoe == 4 ? accC * 0.8 : tone2, max(toeCap, heel) * 0.75);
      c *= 1.0 - (pplLine(p.z - 0.08, 0.0012, px) * step(p.y, 0.06) + pplLine(p.z + 0.04, 0.0012, px) * step(p.y, 0.085)) * 0.35;
      // the tongue and the lacing sit in a shadowed gap
      c *= 1.0 - step(0.35, n.y) * smoothstep(0.03, 0.012, abs(lx)) * pplBand(p.z, -0.01, 0.1, px) * 0.25;
      // foam midsole (off-white, a groove round it) over a darker rubber outsole
      c = mix(c, vec3(0.52, 0.505, 0.47), sole);
      c *= 1.0 - pplLine(p.y - 0.014, 0.0015, px) * sole * 0.3;
      c = mix(c, seed > 0.8 ? vec3(0.4, 0.27, 0.14) : vec3(0.14, 0.135, 0.13), step(p.y, 0.0065) * sole);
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
  if (cls == 3) {
    // creases across the toe box, dust and scuffs (nobody's shoes are new)
    float toeCrease = sin(p.z * 700.0 + pplNoise(p * 120.0) * 4.0) * smoothstep(0.05, 0.1, p.z - side * 0.0) * step(0.03, p.y) * step(0.4, n.y);
    h += toeCrease * 0.00025 * (1.0 - step(0.5, float(shoe == 2)));
    float dust = smoothstep(0.035, 0.0, p.y) * 0.5 + smoothstep(0.55, 0.85, pplFbm(p * 60.0 + seed * 3.0)) * 0.4;
    dust *= 0.45 + dirt;
    c = mix(c, vec3(0.2, 0.185, 0.165), clamp(dust * 0.35, 0.0, 0.5));
    rough = mix(rough, 0.85, clamp(dust * 0.4, 0.0, 0.6));
    pSpec = 0.6;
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
    if (cls == 9) {
      // the open front of a jacket stands a centimetre or two off the shirt: its edges shade it
      float edgeX = top == 14 ? suitV : 0.062 + (1.42 - p.y) * 0.03;
      c *= 1.0 - (1.0 - smoothstep(0.0, 0.022, edgeX - abs(p.x))) * 0.45;
      // a tie with most suits
      if (top == 14 && hA > 0.35 && part == 2) {
        float tw = 0.011 + (1.42 - p.y) * 0.06;
        float tie = (1.0 - smoothstep(tw - 0.002, tw, abs(p.x))) * step(1.08, p.y);
        vec3 tieC = hB > 0.66 ? vec3(0.22, 0.03, 0.04) : hB > 0.33 ? vec3(0.03, 0.05, 0.14) : vec3(0.06, 0.06, 0.065);
        c = mix(c, tieC * (0.9 + 0.2 * pplNoise(p * 400.0)), tie);
        c *= 1.0 - pplLine(abs(p.x) - tw, 0.002, px) * 0.4 * step(1.08, p.y);
      }
    }
    if (cls == 2 && hemY < 0.99 && !skirtWearer) {
      // an untucked top's hem shades the trousers just under it
      c *= 1.0 - (1.0 - smoothstep(0.0, 0.03, hemY - p.y)) * step(p.y, hemY) * (top == 5 || top == 14 || top == 13 || top == 4 ? 0.4 : 0.25);
    }
    rough = 0.82;
    sheen = c * 0.6 + 0.04;
    pSpec = 0.45;
    // dye is never perfectly even; sun fades the shoulders
    c *= 0.95 + 0.1 * pplFbm(p * 7.0 + seed * 11.0);
    if (isTop) c = mix(c, c * 1.12 + 0.01, smoothstep(0.4, 0.9, n.y) * 0.5);
    // weave / knit up close
    float weave = (pplNoise(p * 1600.0) - 0.5);
    h += weave * 0.00012 * fine;
    c *= 1.0 + weave * 0.04 * fine;
    // soft drape folds
    float drape = pplNoise(vec3(p.x * 25.0, p.y * 9.0, p.z * 25.0) + seed * 5.0) - 0.5;
    h += drape * 0.002;
    c *= 1.0 + drape * 0.05;
    // Real folds, big enough to read from the street (centimetres, not the weave): where cloth hangs,
    // is pulled or bunches. A fold is a rounded ridge with a narrow valley; the valleys also darken the
    // dye a little (light never quite reaches into them), so the cloth keeps its shape in flat shade.
    if (!swim) {
      vec2 fd = pplFolds(p, n, part, isTop, armP, legP, cls == 9 ? 0 : (isTop ? top : bot), hemY, sleeve, legLen, side, seed, px);
      h += fd.x;
      c *= 1.0 - fd.y * 0.24;
    }

    if (swim) {
      // swimwear: smooth stretch fabric with a soft sheen, no seams or hems to speak of
      rough = 0.5;
      sheen = c * 0.35 + 0.03;
    } else if (isTop) {
      // folds inside the elbow and under the arms; set-in sleeve and side seams; hems
      if (armP) {
        float elb = exp(-pow((vLimb - 0.53) / 0.07, 2.0));
        // the folds deepen and tighten as the elbow bends
        h += sin(vLimb * (140.0 + 60.0 * vBend) + pplNoise(p * 60.0) * 5.0) * 0.0012 * elb * (0.35 + 1.5 * vBend) * mix(1.0, 1.5, step(0.0, n.z));
        // armpit: fabric gathers under the arm
        h += sin(atan(n.z, n.x * side) * 9.0 + vLimb * 80.0) * 0.0007 * exp(-pow(vLimb / 0.09, 2.0)) * step(0.0, -n.x * side);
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
        // binding round the neckline (crew, scoop and V alike): a raised band with a stitch line
        float nb = smoothstep(0.0, 0.0015, nsd) * (1.0 - smoothstep(0.011, 0.014, nsd));
        if (!collar) {
          h += nb * 0.0007 + smoothstep(0.0, 0.003, nsd) * (1.0 - smoothstep(0.003, 0.006, nsd)) * 0.0003;
          c *= 1.0 - pplLine(nsd - 0.0125, 0.0012, px) * 0.22;
          c *= 1.0 - (1.0 - smoothstep(0.0, 0.0025, nsd)) * 0.12; // the inside of the band shows a little
        }
      }
      // stripes / checks: woven into the cloth, so they drape (low-frequency sag, pulled along the
      // folds at the joints) and stay soft-edged at a distance; muted against the base colour
      if (pat == 1 || pat == 2) {
        vec3 dp = p + vec3(0.0, (pplNoise(p * 9.0 + seed * 7.0) - 0.5) * 0.012 - abs(p.x) * abs(p.x) * 0.25, 0.0);
        dp.y += vBend * 0.01 * sin(p.x * 90.0);
        vec3 tone = mix(c, accC, 0.7);
        if (pat == 1) {
          float sy = dp.y * 26.0;
          c = mix(c, tone, smoothstep(-0.5, 0.5, (abs(fract(sy) - 0.5) - 0.25) / max(fwidth(sy) * 1.5, 0.02)) * 0.8);
        } else {
          float sx = (dp.x + dp.z * 0.3) * 18.0 + 0.1, sy = dp.y * 18.0;
          float a = smoothstep(-0.5, 0.5, (fract(sx) - 0.64) / max(fwidth(sx) * 1.5, 0.02));
          float b = smoothstep(-0.5, 0.5, (fract(sy) - 0.64) / max(fwidth(sy) * 1.5, 0.02));
          c = mix(c, tone, (a + b) * 0.3);
          c = mix(c, c * 0.75, a * b);
        }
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
        } else if (seed > 0.45) {
          // nylon (a bomber, a windbreaker): a soft satin sheen, puckered seams
          rough = 0.46 + pplNoise(p * 60.0) * 0.08;
          pSpec = 0.75;
          sheen = c * 0.2;
          h += (pplNoise(p * 45.0) - 0.5) * 0.0012;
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
      if (st == 13 && (part == 2 || part == 1 || armP)) {
        // puffer: glossy nylon, quilted channels with stitched seams, a zip
        float ch = armP ? vLimb / 0.12 : p.y / 0.085;
        float seam = pplLine(fract(ch) - 0.5, 0.06, fwidth(ch) * 1.5);
        float lump = 0.5 + 0.5 * cos(ch * 6.2832);
        h += lump * 0.004 - seam * 0.0012;
        c *= 0.85 + 0.2 * lump;
        c *= 1.0 - seam * 0.35;
        rough = 0.34 + 0.1 * pplNoise(p * 90.0);
        pSpec = 0.9;
        sheen = c * 0.25;
        float zip = pplLine(p.x, 0.006, px) * step(0.0, p.z) * float(part == 2);
        c = mix(c, vec3(0.03), zip);
        h += zip * 0.001;
      }
      if (st == 14) {
        // suit: wool twill (a pinstripe on some), lapels, pockets, buttons; a shirt and tie in the V
        float tw = sin((p.y + p.x * side * 0.6) * 3000.0);
        h += tw * 0.00005 * fine;
        if (hA > 0.7) c = mix(c, c * 1.6 + 0.04, pplLine(fract(p.x * 55.0) - 0.5, 0.06, fwidth(p.x * 55.0) * 1.5) * 0.5 * step(-0.04, p.z));
        rough = 0.68;
        sheen = c * 0.35 + 0.02;
        if (part == 2) {
          float edge = abs(p.x) - suitV;
          float lw = 0.032 + (p.y - 1.1) * 0.06;
          float lapel = step(0.0, p.z) * smoothstep(-0.002, 0.002, edge) * (1.0 - smoothstep(lw, lw + 0.004, edge)) * step(1.08, p.y);
          h += lapel * 0.0018 + pplLine(edge, 0.002, px) * step(0.0, p.z) * step(1.075, p.y) * 0.0012;
          c *= 1.0 - pplLine(edge - lw, 0.0015, px) * step(0.0, p.z) * step(1.1, p.y) * 0.3;
          // the notch where collar meets lapel
          c *= 1.0 - pplLine(p.y - 1.37 + edge * 0.6, 0.0015, px) * step(0.0, edge) * step(edge, lw) * step(0.0, p.z) * 0.35;
          // buttons and the closed front below the V
          float bt = (1.0 - smoothstep(0.0055, 0.007, length(vec2(p.x + 0.004, p.y - 1.055)))) + (1.0 - smoothstep(0.0055, 0.007, length(vec2(p.x + 0.004, p.y - 0.975))));
          c = mix(c, vec3(0.02), bt * step(0.0, p.z));
          h += bt * 0.0012;
          c *= 1.0 - pplLine(p.x - 0.008, 0.0015, px) * step(p.y, 1.075) * step(0.0, p.z) * 0.4;
          // hip pocket flaps and a breast pocket
          float flap = step(0.0, p.z) * step(abs(abs(p.x) - 0.105), 0.055) * pplBand(p.y, 0.94, 0.965, 0.002);
          h += flap * 0.001;
          c *= 1.0 - pplLine(p.y - 0.94, 0.0015, px) * step(abs(abs(p.x) - 0.105), 0.055) * step(0.0, p.z) * 0.4;
          c *= 1.0 - pplLine(p.y - 1.33 + (p.x - 0.09) * 0.1, 0.0015, px) * step(abs(p.x - 0.09), 0.035) * step(0.0, p.z) * 0.4;
        }
      }
      if (st == 15 && (part == 2 || part == 1) && p.y > 0.93 && p.y < 1.47 && !(abs(p.x) > 0.13 && p.y > 1.3 && abs(n.x) > 0.5)) {
        // hi-vis vest: fluorescent mesh with retroreflective tape (round the waist and over the shoulders)
        bool vneck = p.z > 0.0 && abs(p.x) < 0.04 + (p.y - 1.2) * 0.3 && p.y > 1.2;
        if (!vneck && !neckOpen) {
          c = accC * (0.9 + 0.15 * pplNoise(p * 700.0)) * (1.0 - dirt * 0.25);
          h += step(0.5, fract(p.x * 400.0) * fract(p.y * 400.0)) * 0.0002 * fine + 0.0006;
          float tape = pplBand(p.y, 1.01, 1.04, 0.002) + pplBand(p.y, 1.1, 1.13, 0.002) + step(1.14, p.y) * pplBand(abs(p.x), 0.075, 0.105, 0.002);
          tape = min(tape, 1.0);
          c = mix(c, vec3(0.42, 0.43, 0.44) * (1.0 - dirt * 0.3), tape);
          rough = mix(0.7, 0.3, tape);
          pSpec = mix(0.45, 1.6, tape);
          sheen = mix(c * 0.4, vec3(0.6), tape);
          c *= 1.0 - pplLine(p.x, 0.004, px) * step(0.0, p.z) * 0.5; // zip
        }
      }
      if (st == 16) {
        // scrubs: smooth poly-cotton, a chest pocket
        rough = 0.7;
        float pk = step(0.0, p.z) * pplLine(max(abs(p.x - 0.075) - 0.045, max(1.22 - p.y, p.y - 1.33)), 0.0015, px) * float(part == 2);
        c *= 1.0 - pk * 0.3;
        h -= pk * 0.0004;
      }
      if (st == 17 && part == 2) {
        // apron over the shirt: a bib and a strap round the neck
        float aw = 0.13 + max(0.0, 1.05 - p.y) * 0.4;
        bool bib = p.z > 0.03 && abs(p.x) < aw && p.y < 1.34;
        float strap = step(0.0, p.z) * pplBand(abs(p.x), 0.09 + (p.y - 1.34) * 0.45, 0.11 + (p.y - 1.34) * 0.45, 0.002) * step(1.33, p.y);
        float tie = pplBand(p.y, 1.0, 1.02, 0.002) * step(p.z, 0.04);
        if (bib || strap > 0.5 || tie > 0.5) {
          c = accC * (0.9 + 0.15 * pplFbm(p * 60.0));
          rough = 0.85;
          h += 0.001 + (pplFbm(p * 30.0) - 0.5) * 0.002;
          c *= 1.0 - pplLine(abs(p.x) - aw, 0.002, px) * 0.4;
          c = mix(c, c * 0.7, smoothstep(0.65, 0.8, pplFbm(p * 18.0 + seed)) * 0.6); // stains
        }
      }
      // a print on the chest: generic shapes, slightly cracked
      if (print > 0 && part == 2 && p.z > 0.0 && !pplFar) {
        vec2 q = vec2(p.x, p.y - 1.27 + (pplNoise(p * 14.0 + seed) - 0.5) * 0.006 - p.x * p.x * 0.3);
        float m = 0.0;
        if (print == 1) m = 1.0 - smoothstep(0.044, 0.046, length(q));
        else if (print == 2) m = step(abs(q.x), 0.08) * step(abs(q.y), 0.03) * step(0.35, fract(q.x * 38.0)) * step(0.3, fract(q.y * 48.0 + 0.5));
        else if (print == 3) m = pplBand(q.y, 0.0, 0.035, 0.002) + pplBand(q.y, 0.05, 0.06, 0.002);
        else if (print == 4) m = step(max(abs(q.x) - 0.06, abs(q.y) - 0.05), 0.0) * (1.0 - step(max(abs(q.x) - 0.045, abs(q.y + 0.01) - 0.025), 0.0));
        else m = 1.0 - smoothstep(0.015, 0.017, length(q - vec2(0.085, 0.06)));
        m *= 1.0 - smoothstep(0.55, 0.7, pplNoise(p * 700.0)) * 0.7;
        vec3 ink = hB > 0.5 ? vec3(0.62, 0.6, 0.56) : (dot(c, vec3(0.33)) > 0.2 ? vec3(0.02) : accC);
        c = mix(c, ink, m * 0.9);
        rough = mix(rough, 0.6, m);
        h += m * 0.0002;
      }
    } else {
      // bottoms: folds behind the knee and stacking above the shoe; seams; waistband
      if (legP) {
        float knee = exp(-pow((vLimb - 0.5) / 0.06, 2.0));
        // behind the knee and over it as the leg bends; at the hip crease when it flexes
        h += sin(vLimb * (160.0 + 50.0 * vBend) + pplNoise(p * 50.0) * 5.0) * 0.0012 * knee * (0.4 + 1.6 * vBend) * mix(1.4, 0.7, step(0.0, n.z));
        h += sin(vLimb * 120.0 + pplNoise(p * 30.0) * 4.0) * 0.0009 * exp(-pow((vLimb - 0.04) / 0.05, 2.0)) * step(0.0, n.z);
        float stack = smoothstep(legLen - 0.17, legLen - 0.02, vLimb) * step(0.85, legLen);
        h += sin(vLimb * 220.0 + pplNoise(p * 40.0) * 6.0) * 0.0016 * stack;
        float outseam = pplLine(n.z, 0.05, fwidth(n.z) * 1.5) * step(0.5, n.x * side);
        float inseam = pplLine(n.z, 0.05, fwidth(n.z) * 1.5) * step(0.5, -n.x * side);
        c *= 1.0 - (outseam + inseam) * 0.2;
        float hem = pplBand(vLimb, legLen - 0.03, legLen, 0.002);
        h += hem * 0.0007;
        c *= 1.0 - pplLine(vLimb - legLen + 0.028, 0.002, px) * 0.25;
        if (st == 1 || st == 5 || st == 9) {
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
      if (st == 9) {
        rough = 0.68;
        sheen = c * 0.35 + 0.02;
        h += sin((p.y + p.x * 0.6) * 3000.0) * 0.00005 * fine;
      }
      if (st == 10) rough = 0.7;
    }
    // wear and dirt: grime at the cuffs, collar and hems, scuffed knees, the odd stain
    if (dirt > 0.0 || hB > 0.6) {
      float wear = dirt + 0.25;
      float hemWear = isTop ? (armP ? smoothstep(sleeve - 0.05, sleeve, vLimb) : smoothstep(hemY + 0.03, hemY, p.y) + float(part == 1) * 0.6) : (legP ? smoothstep(legLen - 0.08, legLen, vLimb) * 1.5 : 0.0);
      vec3 grime = vec3(0.16, 0.14, 0.11);
      c = mix(c, c * 0.75 + grime * 0.12, clamp(hemWear * wear * 0.35, 0.0, 0.6));
      if (!isTop && legP) c = mix(c, c * 1.12 + vec3(0.03, 0.028, 0.024), exp(-pow((vLimb - 0.5) / 0.06, 2.0)) * step(0.0, n.z) * wear * 0.4);
      float stain = smoothstep(0.72, 0.8, pplFbm(p * 14.0 + seed * 7.0)) * dirt;
      c = mix(c, c * 0.62 + grime * 0.05, stain * 0.7);
      rough = mix(rough, 0.9, stain * 0.5);
      // pilling / fuzz on worn cotton
      sheen *= 1.0 + dirt * 0.6;
    }
    if (uni == 3) { // (soldiers only: a builder's cargo trousers were camouflage)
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
  // a wristwatch on the left wrist (when the sleeve doesn't cover it)
  if (watch && side > 0.0 && (part == 5 || part == 6) && vLimb > 0.91 && vLimb < 0.97 && sleeve < 0.9) {
    float outward = n.x * side;
    float strapB = pplBand(vLimb, 0.926, 0.956, 0.002);
    float dial = smoothstep(0.45, 0.6, outward) * pplBand(vLimb, 0.918, 0.964, 0.002);
    vec3 strapC = hA > 0.5 ? vec3(0.03, 0.02, 0.015) : vec3(0.35, 0.34, 0.32);
    c = mix(c, strapC, strapB);
    rough = mix(rough, hA > 0.5 ? 0.5 : 0.25, strapB);
    metal = mix(metal, hA > 0.5 ? 0.0 : 1.0, strapB);
    c = mix(c, vec3(0.6, 0.58, 0.55), dial);
    metal = mix(metal, 1.0, dial);
    rough = mix(rough, 0.2, dial);
    float glass = smoothstep(0.62, 0.7, outward) * pplBand(vLimb, 0.922, 0.96, 0.002);
    c = mix(c, hB > 0.5 ? vec3(0.02) : vec3(0.7, 0.68, 0.64), glass);
    metal = mix(metal, 0.0, glass);
    rough = mix(rough, 0.15, glass);
    h += (strapB + dial) * 0.002;
    sss *= 1.0 - max(strapB, dial);
    pThin = 0.0;
  }
  pSkin = sss;
  pRough = max(rough, mix(0.15, 0.06, pWet));
  pMetal = metal;
  pH = h;
  // (fuzz catches a little light at grazing angles; much more and every outline glows like vinyl)
  pSheen = sheen * (cls == 0 || cls == 5 ? 0.4 : 0.55);
  col = c * mix(1.0, vAO, 0.35);
}
`;

/** Wrapped, red-shifted diffuse light on skin (cheap subsurface scattering). */
function skinLighting(chunk: string): string {
  const from = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );';
  const spec = 'reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;';
  if (!chunk.includes(from) || !chunk.includes(spec)) throw new Error('peopleHD: unexpected lighting chunk');
  chunk = chunk.replace(
    spec,
    `if ( pSkin > 0.0 ) {
		// skin: two specular lobes (a tight oily one and a broad one), no single plastic highlight
		PhysicalMaterial m2 = material;
		// (the broad lobe kept well short of rough 1: a near-diffuse specular film is what made skin read
		// as plastic, a pale sheet over every lit surface)
		m2.roughness = min( 0.85, material.roughness * 1.4 );
		specularBRDF = mix( specularBRDF, 0.45 * specularBRDF + 0.6 * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, m2 ), pSkin );
	}
	${spec}
	if ( pThin > 0.0 ) {
		// thin tissue (ears, nostrils) lets red light through from behind: only light that really falls
		// on the far side of the tissue (directLight.color already carries the shadow), as a Lambert
		// term like any other diffuse light, and only part of it gets through, so a backlit ear is at
		// most about half as bright as a sunlit one (no 1/pi and no N.L made it ~2.5x brighter than lit
		// skin: a glowing ear in a dim room once the exposure came up)
		float back = pow( saturate( dot( -geometryViewDir, directLight.direction ) ), 3.0 );
		float farSide = saturate( ( 0.25 - dot( geometryNormal, directLight.direction ) ) / 1.25 );
		reflectedLight.directDiffuse += directLight.color * BRDF_Lambert( material.diffuseColor ) * vec3( 1.0, 0.32, 0.18 ) * pThin * farSide * mix( 0.15, 0.6, back );
	}`,
  );
  return chunk.replace(
    from,
    `vec3 irrD = irradiance;
	if ( pSkin > 0.0 ) {
		float ndlW = dot( geometryNormal, directLight.direction );
		vec3 w = vec3( 0.32, 0.18, 0.12 ) * mix( 1.0, 1.7, smoothstep( 25.0, 110.0, pCurv ) );
		vec3 wrapL = clamp( ( vec3( ndlW ) + w ) / ( 1.0 + w ), 0.0, 1.0 );
		wrapL *= wrapL;
		vec3 soft = directLight.color * wrapL * mix( vec3( 1.0 ), vec3( 1.06, 0.97, 0.95 ), 0.5 );
		irrD = mix( irradiance, max( soft, irradiance ), pSkin );
	}
	reflectedLight.directDiffuse += irrD * diffuseBRDF * ( 1.0 - F );`,
  );
}

/** The body material; `far` is the cheaper variant for distant people (no face or print detail). */
export function makeBodyMaterial(double = false, far = false): THREE.MeshPhysicalMaterial {
  patchInstancedSkinning();
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0, sheen: 1, sheenRoughness: 0.55, sheenColor: 0x000000 });
  m.side = double ? THREE.DoubleSide : THREE.FrontSide;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${far ? '#define PPL_FAR\n' : ''}${BODY_VERT_PARS}`)
      .replace('#include <skinning_pars_vertex>', `#include <skinning_pars_vertex>\n${CLOTH_VERT_FUNCS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${BODY_VERT_MAIN}\n${CLOTH_VERT_MAIN}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${LOCK_PROJECT}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${far ? '#define PPL_FAR\n' : ''}${BODY_FRAG_PARS}`)
      .replace('#include <lights_physical_pars_fragment>', skinLighting(THREE.ShaderChunk.lights_physical_pars_fragment))
      .replace('#include <color_fragment>', '#include <color_fragment>\npplSurface(diffuseColor.rgb);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = pRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = pMetal;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = pplBump(-vViewPosition, normal, pH, faceDirection);\npCurv = clamp(length(fwidth(normal)) / max(length(fwidth(vViewPosition)), 1e-5), 0.0, 400.0);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.sheenColor = pSheen;\nmaterial.specularColor *= mix(pSpec, 1.0, pMetal);\nmaterial.specularF90 = mix(mix(1.0, min(pSpec, 1.0), 0.6), 1.0, pMetal);\n' +
        // (three's GGX reads specularColorBlended, set before this: pSpec never reached the direct highlight.
        // Facial hair needs it (silver lashes); the rest of the body was tuned without it, so left as it is)
        'if (vPartI >= 12) material.specularColorBlended = material.specularColor;')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' +
        // occlusion on skin is warmer than grey: light that scattered through the tissue fills the creases with red
        'reflectedLight.indirectDiffuse *= mix(vec3(vAO), pow(vec3(vAO), vec3(0.72, 1.04, 1.18)) * vec3(1.03, 0.99, 0.97), pSkin);\n' +
        // and skin never takes the sky's blue-grey ambient as it is: some of it comes back out warm
        'reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, vec3(dot(reflectedLight.indirectDiffuse, vec3(0.3, 0.55, 0.15))) * vec3(1.06, 0.98, 0.93), 0.3 * pSkin);\nreflectedLight.indirectSpecular *= mix(1.0, vAO, 0.7) * pCav;\n' +
        // the folds of a face (painted cavities): occluded like the baked AO, the light in them reddened by the skin
        'reflectedLight.indirectDiffuse *= mix(vec3(pCav), pow(vec3(pCav), vec3(0.8, 1.1, 1.2)), pSkin);');
    addRoomLight(s);
  };
  m.customProgramCacheKey = () => 'peopleBodyHD' + (double ? '2' : '1') + (far ? 'f' : '');
  return m;
}

const HAIR_FRAG = /* glsl */ `
varying vec3 vHP;
varying float vHairAO;
varying vec3 vHairT;
varying float vEdge;
// the lock: u across (-1..1), t along (0 root .. 1 tip; < 0 = the shell), its seed
varying vec3 vLock;
// across the lock, facing the camera (view space)
varying vec3 vStrandB;
${NOISE}
float hH = 0.0;
float hRough = 0.5;
float hShift = 0.0;
float hGlint = 1.0;
float hThin = 0.0;
float hStrand = 0.0;
float hGloss = 0.6;
void hairSurface(inout vec3 col) {
  if (vLock.y >= 0.0) {
    // a lock (peopleHair.ts): strands along it, painted in the lock's own space
    hStrand = 1.0;
    // (the seed's whole part is the style's shine, 0..7)
    float u = vLock.x, t = vLock.y, sd = fract(vLock.z);
    hGloss = floor(vLock.z + 1e-3) / 7.0;
    // sub-strands across the lock: shown only while each is over ~2 px, else their average (no shimmer)
    float pu = fwidth(u);
    float k = 6.0;
    float fs = 1.0 - smoothstep(0.12, 0.4, pu * k);
    float fs2 = 1.0 - smoothstep(0.12, 0.4, pu * k * 2.6);
    float s1 = pplNoise(vec3(u * k + sd * 91.0, t * 2.5, sd * 13.0));
    float s2 = pplNoise(vec3(u * k * 2.6 + sd * 37.0, t * 4.0 + 5.0, sd * 7.0));
    float str = mix(0.5, s1, fs) * 0.65 + mix(0.5, s2, fs2) * 0.35;
    // each lock its own tone; the edges of a lock (the gaps between clumps) and the roots darker
    float tone = 0.8 + 0.4 * fract(sd * 7.31);
    float edge = 1.0 - u * u;
    col *= tone * (0.72 + 0.56 * str) * mix(0.72, 1.0, edge) * vHairAO;
    // ends lighter and drier
    col *= 1.0 + 0.18 * smoothstep(0.55, 1.0, t);
    // greying hair is salt and pepper: some strands stay dark
    float lum = dot(col, vec3(0.33));
    float sat = (max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b))) / max(1e-3, max(col.r, max(col.g, col.b)));
    float greyish = (1.0 - smoothstep(0.06, 0.2, sat)) * smoothstep(0.06, 0.18, lum);
    float dark = step(0.62, fract(sd * 3.17 + floor((u * 0.5 + 0.5) * 3.0) * 0.37));
    col = mix(col, col * 0.45, greyish * mix(0.33, dark, fs) * 0.6);
    hH = str * 0.00025 * fs;
    hRough = 0.36 + 0.14 * str;
    // Kajiya-Kay: each lock's highlight sits a little differently (the broken, clumped highlight of hair)
    hShift = (fract(sd * 3.71) - 0.5) * 0.4 - 0.06;
    hGlint = (0.3 + 0.7 * fract(sd * 5.13)) * (0.6 + 0.4 * mix(0.5, s1, fs)) * mix(0.6, 1.0, edge);
    // thin towards the tip and the edges: light comes through
    hThin = smoothstep(0.45, 1.0, t) * 0.7 + (1.0 - edge) * 0.3;
    return;
  }
  hGloss = vLock.x;
  vec3 crown = vec3(0.0, 1.78, -0.03);
  // the shell under the locks: strand space round the crown (across the strands) and away from it
  // (along them); below the ears the hair hangs, so "along" becomes the height. q is stretched ~12x
  // along the strand.
  vec3 rel = vHP - crown;
  float az = atan(rel.x, rel.z);
  float pol = acos(clamp(rel.y / max(length(rel), 1e-4), -1.0, 1.0));
  float along = mix(pol * 0.1, (1.78 - vHP.y) * 0.9 + 0.1, smoothstep(1.68, 1.56, vHP.y));
  vec3 q = vec3(sin(az) * 0.085, cos(az) * 0.085, along / 12.0);
  float px = max(length(fwidth(vHP)), 1e-5);
  float fine = 1.0 - smoothstep(0.0006, 0.002, px);
  // a soft hair line: strands thin out towards the edge (only up close; far away the edge is sub-pixel)
  // (strand-shaped gaps: long and thin along the hair; the scalp under them is painted as roots, so a
  // gap reads as hair thinning out, not as a hole)
  float wisp = pplNoise(q * 1400.0) * 0.55 + pplNoise(q * 330.0) * 0.45;
  if (wisp > smoothstep(0.0, 0.012, vEdge) * 1.25 + (1.0 - fine) * 0.6) discard;
  // detail fades with the pixel's size: strands finer than a pixel turned into pixel noise
  float fine1 = 1.0 - smoothstep(0.0015, 0.005, px);
  float s1 = mix(0.5, pplNoise(q * 420.0), fine1);
  float clump = pplNoise(q * 90.0);
  float lock = pplNoise(q * 32.0 + vec3(5.0));
  // the depth of the hair between the locks: a little darker than they are
  col *= (0.78 + 0.3 * clump) * (0.86 + 0.24 * lock) * (0.9 + 0.2 * s1) * mix(0.5, 1.0, vHairAO) * 0.82;
  float lum = dot(col, vec3(0.33));
  float sat = (max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b))) / max(1e-3, max(col.r, max(col.g, col.b)));
  float greyish = (1.0 - smoothstep(0.06, 0.2, sat)) * smoothstep(0.06, 0.18, lum);
  col = mix(col, col * 0.4, greyish * 0.3);
  hH = (s1 * 0.0006) + clump * 0.0008 + lock * 0.001;
  hRough = 0.42 + 0.15 * s1;
  hShift = (s1 - 0.5) * 0.25 - 0.08 + (lock - 0.5) * 0.2;
  hGlint = (0.3 + 0.5 * clump * (0.6 + 0.4 * lock)) * 0.6;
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
/** Strand-direction specular (Kajiya-Kay, two lobes: a white one and a tinted one shifted towards the tip). */
function hairLighting(chunk: string): string {
  const spec = 'reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;';
  if (!chunk.includes(spec)) throw new Error('peopleHD: unexpected lighting chunk');
  return chunk.replace(
    spec,
    `{
		vec3 T = normalize( vHairT - geometryNormal * dot( vHairT, geometryNormal ) + 1e-5 );
		vec3 Hh = normalize( directLight.direction + geometryViewDir );
		vec3 T1 = normalize( T + geometryNormal * ( hShift + 0.1 ) );
		vec3 T2 = normalize( T + geometryNormal * ( hShift - 0.12 ) );
		float c1 = dot( T1, Hh ), c2 = dot( T2, Hh );
		float k1 = pow( sqrt( max( 0.0, 1.0 - c1 * c1 ) ), 110.0 );
		float k2 = pow( sqrt( max( 0.0, 1.0 - c2 * c2 ) ), 24.0 );
		float wrapNL = saturate( dot( geometryNormal, directLight.direction ) * 0.7 + 0.3 );
		// primary: white-ish and sharp; secondary: tinted by the hair, broader, shifted towards the tip
		reflectedLight.directSpecular += directLight.color * wrapNL * ( vec3( 0.1 ) * k1 * mix( 0.5, 1.0, hGlint ) * hGloss + material.diffuseColor * 0.9 * k2 * hGlint * ( 0.3 + 0.7 * hGloss ) );
		// light through the thin ends and edges of a lock when it is behind the hair
		float back = pow( saturate( -dot( directLight.direction, geometryViewDir ) ), 3.0 );
		reflectedLight.directDiffuse += directLight.color * material.diffuseColor * hThin * hStrand * back * 0.8;
	}`,
  );
}

/**
 * Hair (peopleHair.ts): the shell and the locks over it in one mesh, one program. Locks turn to face the
 * camera round their centre line in the vertex shader; strands, tone and greying are painted in each
 * lock's own space; a two-lobe strand highlight and light through the thin ends.
 */
export function makeHairMaterial(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0, sheen: 1, sheenRoughness: 0.35, sheenColor: 0x1a1714, specularIntensity: 0.45 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aAO;\nattribute float aEdge;\nattribute vec3 aHairT;\nattribute vec4 aLock;\nvarying float vEdge;\nvarying vec3 vHP;\nvarying float vHairAO;\nvarying vec3 vHairT;\nvarying vec3 vLock;\nvarying vec3 vStrandB;',
      )
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
// a hat: the instance colour's red carries what covers the hair (peopleHair.hairCover)
float hCover = 0.0;
#ifdef USE_INSTANCING_COLOR
hCover = floor(instanceColor.r * 0.5);
vColor.r -= 2.0 * hCover;
#endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vHP = position;
vHairAO = aAO;
vEdge = aEdge;
vLock = aLock.xyz;
mat3 hIM = mat3(1.0);
#ifdef USE_INSTANCING
hIM = mat3(instanceMatrix);
#endif
// the strand direction (peopleHair: along the lock, or the flow over the shell)
vHairT = normalize(mat3(modelViewMatrix) * (hIM * aHairT) + 1e-6);`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vStrandB = vec3(0.0);
if (aLock.y >= 0.0) {
  // a lock: turn its width to face the camera round its centre line (baked across it: cross(T, N) x the
  // half-width aLock.w)
  vec3 offV = mat3(modelViewMatrix) * (hIM * (normalize(cross(aHairT, normal) + 1e-6) * aLock.w * aLock.x));
  float w = length(offV);
  vec3 c = mvPosition.xyz - offV;
  vec3 bb = offV / max(w, 1e-7) * aLock.x;
  vec3 b = cross(vHairT, normalize(-c));
  float bl = length(b);
  b = bl > 0.05 ? b / bl : bb;
  // never much thinner than a pixel: MSAA / TAA average the rest
  w = max(w, -c.z * 0.0006 * step(1e-7, w));
  // under a hat: the locks it covers are left out (zero width)
  float line = hCover > 2.5 ? -9.0 : hCover > 1.5 ? ${COVER_LINE[2].toFixed(3)} : hCover > 0.5 ? ${COVER_LINE[1].toFixed(3)} : 9.0;
  if (position.y > line) w = 0.0;
  mvPosition.xyz = c + b * aLock.x * w;
  vStrandB = b;
  gl_Position = projectionMatrix * mvPosition;
}`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${HAIR_FRAG}`)
      .replace('#include <lights_physical_pars_fragment>', hairLighting(THREE.ShaderChunk.lights_physical_pars_fragment))
      .replace('#include <color_fragment>', '#include <color_fragment>\nhairSurface(diffuseColor.rgb);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = hRough;')
      // a lock is round across: it faces the camera, so its normal turns with u like a cylinder's
      .replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\nif (hStrand > 0.5) normal = normalize(normal * sqrt(max(0.0, 1.0 - vLock.x * vLock.x * 0.6)) + vStrandB * vLock.x * 0.55);\nnormal = pplBump(-vViewPosition, normal, hH, faceDirection);',
      )
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= vHairAO;\n// (the sky in a smooth surface made the hair plastic: hair scatters it)\nreflectedLight.indirectSpecular *= vHairAO * mix(0.06, 0.4, hGloss) * mix(0.6, 1.0, hStrand);');
    addRoomLight(s);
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
 * kind: 0 fabric (police cap: + badge), 1 knit, 2 hard (helmet, gun, phone), 3 cap, 4 woven, 5 leather.
 * The kind is a uniform (one branch per material, the same for every pixel): the kinds share two
 * programs (with and without sheen) instead of one each.
 */
const GEAR_GLSL = `
    if (uGearKind < 0.5) {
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
      metalnessFactor = mix(metalnessFactor, 1.0, badge);
    }
    else if (uGearKind < 1.5) {
      float rib = sin(atan(vHP.x, vHP.z) * 90.0);
      fH = rib * 0.0005 + step(vHP.y, 1.705) * 0.002 + (pplNoise(vHP * 900.0) - 0.5) * 0.0003;
      diffuseColor.rgb *= 0.85 + 0.2 * pplNoise(vHP * 400.0);
    }
    else if (uGearKind > 2.5 && uGearKind < 3.5) {
      fH = (pplNoise(vHP * 1500.0) - 0.5) * 0.0001 + sin(atan(vHP.x, vHP.z + 0.01) * 3.0) * 0.0;
      float seam = 0.0;
      for (int i = 0; i < 3; i++) { float a = float(i) * 1.047; seam += 1.0 - smoothstep(0.0, 0.0015, abs(vHP.x * cos(a) - (vHP.z + 0.012) * sin(a))); }
      diffuseColor.rgb *= 1.0 - seam * step(1.73, vHP.y) * 0.25;
    }
    else if (uGearKind > 3.5 && uGearKind < 4.5) {
      float wv = sin(vHP.x * 2600.0) * sin(vHP.y * 2600.0 + vHP.z * 2600.0);
      fH = wv * 0.00006 + (pplFbm(vHP * 40.0) - 0.5) * 0.0025;
      diffuseColor.rgb *= 0.86 + 0.22 * pplFbm(vHP * 25.0);
    }
    else if (uGearKind > 4.5) {
      float gr = pplNoise(vHP * 900.0);
      fH = gr * 0.00012 + (pplFbm(vHP * 60.0) - 0.5) * 0.0012;
      diffuseColor.rgb *= 0.8 + 0.3 * pplFbm(vHP * 50.0);
      roughnessFactor = clamp(roughnessFactor + (gr - 0.5) * 0.2, 0.15, 1.0);
    }
    else { fH = (pplNoise(vHP * 300.0) - 0.5) * 0.0002; diffuseColor.rgb *= 0.9 + 0.15 * pplNoise(vHP * 120.0); }`;
export function makeGearMaterial(kind: number, roughness: number, metalness = 0): THREE.MeshPhysicalMaterial {
  const sheen = !(kind === 2 || kind === 5);
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness, metalness, sheen: sheen ? 0.6 : 0, sheenRoughness: 0.6, sheenColor: 0x202020 });
  const uKind = { value: kind };
  m.onBeforeCompile = (s) => {
    s.uniforms.uGearKind = uKind;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHP = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FABRIC_FRAG}\nuniform float uGearKind;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${GEAR_GLSL}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = pplBump(-vViewPosition, normal, fH, faceDirection);');
    addRoomLight(s);
  };
  m.customProgramCacheKey = () => 'peopleGearHD' + (sheen ? 's' : 'h');
  return m;
}
