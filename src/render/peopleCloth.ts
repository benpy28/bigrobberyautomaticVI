/**
 * Ultra people: vertex-stage shape (GLSL, used by peopleShader's body material).
 *
 * - Garment layers: clothes stand off the skin by their thickness (a tee a few mm, a hoodie a
 *   centimetre, a puffer three with its quilted channels), loose tops hang from the chest instead of
 *   following the waist, sleeves and shorts flare at the opening, straight trousers fall from the knee,
 *   hems have a rolled lip. The fragment shader paints the same regions, so the paint lines up.
 * - Faces: jaw, chin, cheekbones, nose, lips, brow, ears and forehead are morphed per person (and
 *   sag a little with age), so no two faces share a shape. The eyes and their sockets are left alone.
 * - Bodies: bust and seat vary.
 * - Joint bend (elbows, knees) is measured from the bone matrices and passed on, so the fabric folds
 *   there deepen as the joint bends.
 */
import { EYE_Y, NBONES, STRIDE } from './peopleMesh';
import { FACE_GLSL } from './anthropometry';
import { UNWARP_GLSL } from './peopleMesh';
import { HEAD_GLSL } from './peopleHead';

/**
 * The neckline of a top (bind space, shared by the vertex and fragment shaders): a signed distance in
 * metres, < 0 inside the opening (skin), > 0 on the cloth. Round or scoop necks, V-necks and open
 * collars; collared and high-necked tops cover the neck up to the collar.
 */
export const NECK_GLSL = /* glsl */ `
float pplVSD(vec3 p, int top) {
  float vBot = (top == 11 || top == 2 || top == 7 || top == 16) ? 1.36 : top == 5 ? 1.3 : 9.0;
  // a V: |x| < (y - vBot) * 0.75 on the front (rounded where it meets the sides)
  float d = (abs(p.x) - (p.y - vBot) * 0.75) * 0.8;
  return max(d, -p.z - 0.01);
}
float pplNeckSD(vec3 p, int top) {
  float v = pplVSD(p, top);
  bool scoop = top == 6 || top == 10 || top == 11;
  bool collar = top == 2 || top == 3 || top == 7 || top == 14 || top == 12 || top == 8;
  if (collar) return min(v, (top == 12 ? 1.5 : 1.47) - p.y);
  float R = scoop ? 0.1 : 0.074;
  float neckY = scoop ? 1.38 : 1.428, rise = scoop ? 0.04 : 0.025;
  float openD = length(vec2(p.x, p.z + 0.018 - (scoop ? 0.025 : 0.0))) / R;
  float lim = clamp((p.y - neckY) / rise, 0.0, 1.0);
  float g = (p.y - neckY) / rise < 1.0 && p.y > neckY ? length(vec2(1.0 / R, 1.0 / rise)) : 1.0 / R;
  float rd = (openD - lim) / g;
  return min(min(rd, v), 1.48 - p.y);
}
`;

/** Vertex functions (after skinning_pars_vertex: boneTexture and getBoneMatrix exist). */
export const CLOTH_VERT_FUNCS = /* glsl */ `
#ifdef USE_SKINNING
vec4 pplOutfitV(int k) {
  int size = textureSize(boneTexture, 0).x;
  int j = (gl_InstanceID * ${STRIDE} + ${NBONES}) * 4 + k;
  return texelFetch(boneTexture, ivec2(j % size, j / size), 0);
}
float pplH1(float s, float k) { return fract(sin(s * k + k * 0.13) * 43758.5453) - 0.5; }
float pplG(vec3 d, float r) { return exp(-dot(d, d) / (r * r)); }
${NECK_GLSL}
${FACE_GLSL}
${UNWARP_GLSL}
${HEAD_GLSL}

/** Thickness of the top over the torso (m). */
float pplTopT(int top) {
  if (top == 13) return 0.026; // puffer
  if (top == 5 || top == 14) return 0.012; // jacket, suit
  if (top == 4) return 0.011; // hoodie
  if (top == 12) return 0.008; // sweater
  if (top == 8 || top == 9) return 0.009; // swat, army
  if (top == 15) return 0.007; // hi-vis vest over a tee
  if (top == 6 || top == 10) return 0.0025; // tank, dress
  if (top == 16 || top == 17 || top == 7) return 0.006;
  return 0.0045;
}
float pplBotT(int bot) {
  if (bot == 8) return 0.0015; // leggings
  if (bot == 0) return 0.004;  // jeans
  if (bot == 6 || bot == 4 || bot == 10) return 0.01; // cargo, joggers, scrubs
  if (bot == 2) return 0.008;
  return 0.0065;
}

/**
 * Bind-space displacement of a body vertex: garment layers, face and body shape.
 * Also returns the joint bend at the vertex (0 straight .. ~1.5 fully bent) in 'bend'.
 */
vec3 pplShape(vec3 p, vec3 n, int part, float limb, out float bend) {
  bend = 0.0;
  vec4 o0 = pplOutfitV(0), o1 = pplOutfitV(1), o2 = pplOutfitV(2), o3 = pplOutfitV(3), o4 = pplOutfitV(4), o5 = pplOutfitV(5), o6 = pplOutfitV(6), o7 = pplOutfitV(7);
  int top = int(o0.a + 0.5), bot = int(o1.a + 0.5), uni = int(o5.a + 0.5);
  float fem = o2.a, sleeve = o6.x, legLen = o6.y, age = o7.y, seed = o7.z;
  vec3 d = vec3(0.0);
  float side = p.x >= 0.0 ? 1.0 : -1.0;

  // ---- joint bend (from this instance's bone matrices)
  #ifdef USE_SKINNING
  if (part == 4 || part == 5 || part == 6) {
    float a = side > 0.0 ? 5.0 : 10.0;
    bend = 1.0 - dot(normalize(getBoneMatrix(a)[1].xyz), normalize(getBoneMatrix(a + 1.0)[1].xyz));
  } else if (part == 7 || part == 8 || part == 9) {
    float a = side > 0.0 ? 15.0 : 19.0;
    bend = 1.0 - dot(normalize(getBoneMatrix(a)[1].xyz), normalize(getBoneMatrix(a + 1.0)[1].xyz));
  }
  #endif

  // ---- head: per-person face shape
  // ---- head: the person's measured face (anthropometry.ts), applied to the base sculpt
  if (part == 0 || part == 10) {
    pplFace(o0, o1, o3, o4, o5, o6, o7);
    float hs = mix(1.0, 0.955, fem);
    float pivot = 1.585 + (${EYE_Y} - 1.585) * hs;
    vec3 c = vec3(0.0, 1.585, -0.01);
    // sculpt coordinates (the face below the eyes was compressed into place; ears were not)
    vec3 hp = (vec3(p.x, pplUnwarp(p.y, pivot), p.z) - c) / hs;
    vec3 hr = (p - c) / hs;
    float ax = abs(hp.x), sx = p.x >= 0.0 ? 1.0 : -1.0;
    vec3 dh = vec3(0.0);
    // eye spacing: the eyeballs and their sockets move together
    float eyeW = part == 10 ? 1.0 : pplG(vec3(ax - 0.032, hp.y - 0.0815, (hp.z - 0.08) * 0.6), 0.024);
    dh.x += sx * eyeW * FM_ipd * 0.5;
    if (part == 10) return d + dh;
    // brows up or down (pupil-to-brow)
    dh.y += pplG(vec3((ax - 0.03) * 0.6, hp.y - 0.106, (hp.z - 0.09) * 0.6), 0.016) * FM_browEye;
    // cheekbones and jaw angles: wider or narrower
    dh.x += sx * smoothstep(0.015, 0.055, ax) * pplG(vec3(0.0, hp.y - 0.064, (hp.z - 0.025) * 0.5), 0.028) * FM_zyg * 0.5;
    dh.x += sx * smoothstep(0.01, 0.045, ax) * pplG(vec3(0.0, hp.y - 0.002, hp.z * 0.6), 0.032) * smoothstep(0.07, 0.05, hr.y) * FM_gon * 0.5;
    // lower face: the chin and jaw line lower or higher (subnasale to chin)
    dh.y -= FM_lowF * smoothstep(0.046, -0.053, hp.y) * smoothstep(-0.07, -0.01, hp.z);
    // nose: width at the wings, length (the base drops), protrusion of the tip
    float nm = pplG(vec3(hp.x * 0.7, hp.y - 0.051, (hp.z - 0.11) * 0.6), 0.024) * step(0.07, hp.z);
    dh.x += clamp(hp.x / 0.012, -1.4, 1.4) * nm * FM_noseW * 0.5;
    dh.y -= pplG(vec3(hp.x * 0.6, (hp.y - 0.047) * 0.8, hp.z - 0.112), 0.02) * FM_noseL * smoothstep(0.035, 0.06, hp.z + 0.0);
    dh.z += pplG(hp - vec3(0.0, 0.047, 0.122), 0.016) * FM_noseP;
    // mouth width; fuller or thinner lips stand out more or less
    float lw = pplG(vec3(hp.x * 0.45, hp.y - 0.0005, (hp.z - 0.1) * 0.6), 0.02);
    dh.x += clamp(hp.x / 0.0255, -1.3, 1.3) * lw * FM_mouthW * 0.5;
    dh += n * pplG(vec3(hp.x * 0.75, hp.y - 0.001, hp.z - 0.1), 0.016) * (FM_lipU + FM_lipL) * 0.35;
    // ears: length (about their middle) and height
    float em = smoothstep(0.062, 0.072, abs(hr.x)) * smoothstep(0.03, 0.0, hr.z) * pplG(vec3(0.0, (hr.y - 0.072) * 0.5, 0.0), 0.04);
    dh.y += em * (FM_earY + (hr.y - 0.072) * FM_earL / 0.062);
    // soft tissue with body fat: fuller cheeks, jowls, a softer jaw line and fullness under the chin
    float fat = max(FM_fat, 0.0);
    dh += n * fat * (pplG(vec3(ax - 0.042, hp.y - 0.012, (hp.z - 0.03) * 0.7), 0.03) * 0.0045
                   + pplG(vec3(hp.x * 0.5, hp.y + 0.05, hp.z - 0.02), 0.03) * 0.007 * smoothstep(-0.03, -0.065, hp.y + 0.0)
                   + pplG(vec3(ax - 0.035, hp.y + 0.02, hp.z), 0.03) * 0.004);
    dh += n * min(FM_fat, 0.0) * pplG(vec3(ax - 0.045, hp.y - 0.02, (hp.z - 0.03) * 0.7), 0.025) * 0.004;
    // age: jowls and cheeks sag, the face thins at the temples
    float sag = smoothstep(0.55, 1.0, age);
    dh.y -= sag * smoothstep(0.05, -0.02, hp.y) * smoothstep(0.02, 0.05, ax) * smoothstep(0.0, 0.05, hp.z) * 0.004;
    dh -= n * sag * pplG(hp - vec3(sx * 0.06, 0.1, 0.03), 0.02) * 0.002;
    // facial hair stands off the skin (peopleHead: the same mask the fragment shader paints)
    if (fem < 0.5) {
      int bst = pplBeardStyle(o6.z, seed);
      if (bst >= 2) dh += n * pplBeardMask(hp, ax, bst) * pplBeardThick(bst, o6.z) * (0.85 + 0.3 * pplH1(seed, 3.7));
    }
    d += dh;
    return d;
  }

  // ---- body shape: bust, seat
  if (part == 2 && fem > 0.5) {
    float bs = pplH1(seed, 5.31);
    for (int s = 0; s < 2; s++) {
      float sx = s == 0 ? 1.0 : -1.0;
      d += n * pplG((p - vec3(sx * 0.058, 1.285, 0.075)) * vec3(1.0, 1.0, 0.8), 0.05) * bs * 0.006; // modest
    }
  }
  if ((part == 3 || part == 7) && !(bot == 3 || bot == 7)) { // never push a seat out through a skirt
    float gl = pplH1(seed, 8.17) + fem * 0.25;
    for (int s = 0; s < 2; s++) {
      float sx = s == 0 ? 1.0 : -1.0;
      d += n * pplG((p - vec3(sx * 0.07, 0.89, -0.1)), 0.07) * step(p.z, -0.02) * gl * 0.012;
    }
  }

  // ---- garments
  bool skirtW = bot == 3 || bot == 7;
  float hemY = 0.935;
  if (top == 2 || top == 7 || top == 3 || top == 11) hemY = 0.995;
  if (top == 4 || top == 12 || top == 16) hemY = 0.9;
  if (top == 5 || top == 8 || top == 9 || top == 13) hemY = 0.885;
  if (top == 14) hemY = 0.86;
  if (top == 10) hemY = 0.97;
  // the neckline as a signed distance (smooth, so the cloth's edge is a clean rolled lip, never the
  // sculpt grid's sawtooth)
  float nsd = pplNeckSD(p, top);
  bool vOpen = pplVSD(p, top) < 0.0;
  float t = 0.0;
  // the tops of the thighs (over the hips) dress like the torso round them, so the hem is one clean line
  if (part == 1 || part == 2 || part == 3 || (part == 7 && p.y > hemY - 0.03)) {
    // The top and the trousers are separate layers of different thickness. Blending the two across a
    // band at the hem (rather than switching per vertex) keeps the hem a clean rolled edge: a hard switch
    // follows the sculpt grid and leaves a sawtooth.
    float tTop = 0.0, tBot = 0.0;
    {
      float t = pplTopT(top);
      bool loose = !(top == 6 || top == 10 || top == 8 || top == 9);
      // loose tops hang from the chest over the waist; a lip at the hem
      // (ease: the cloth bridges from the chest and shoulder blades instead of shrink-wrapping the
      // muscles under it, more in front where it falls from the chest, a little at the back and sides)
      if (loose) t += smoothstep(1.3, 1.08, p.y) * mix(0.4, 1.0, smoothstep(-0.08, 0.05, p.z)) * mix(0.006, 0.01, fem);
      t += (1.0 - smoothstep(0.0, 0.025, p.y - hemY)) * 0.0025;
      if (top == 13) t += (0.5 + 0.5 * cos(p.y * 6.2832 / 0.085)) * 0.007; // quilting channels
      if ((top == 8 || top == 9) && p.y > 1.0 && p.y < 1.43 && abs(n.x) < 0.75) t += 0.018; // plate carrier
      if (top == 15 && p.y > 0.95 && p.y < 1.45) t += 0.004; // vest over the tee
      if (top == 5 || top == 14 || top == 13) t += smoothstep(0.03, 0.0, abs(abs(p.x) - 0.062 - (1.42 - p.y) * 0.03)) * step(0.0, p.z) * 0.004; // the open edge
      // thinner up the neck; nothing inside the neckline, rising over a centimetre at its edge
      t *= mix(1.0, 0.6, smoothstep(1.41, 1.45, p.y));
      tTop = t * smoothstep(-0.003, 0.009, nsd);
      // shirt collars stand up a little round the neck
      if (top == 2 || top == 3 || top == 7 || top == 14) tTop += 0.004 * smoothstep(1.4, 1.43, p.y) * smoothstep(-0.003, 0.006, nsd);
    }
    if (!skirtW && part != 1) {
      tBot = pplBotT(bot) + (1.0 - smoothstep(0.0, 0.03, abs(p.y - 0.975))) * 0.002; // waistband
      if (uni > 0 || top == 2 || top == 14 || top == 7) tBot += 0.0015 * smoothstep(0.95, 0.97, p.y); // belt
    }
    t = mix(tBot, tTop, smoothstep(hemY - 0.014, hemY + 0.022, p.y));
  } else if (part == 4 || part == 5) {
    if (limb < sleeve + 0.08) {
      t = pplTopT(top) * (top == 13 ? 0.9 : 0.75);
      if (top == 13) t += (0.5 + 0.5 * cos(limb * 6.2832 / 0.12)) * 0.006;
      if (sleeve < 0.5) t += smoothstep(sleeve - 0.18, sleeve, limb) * 0.009; // short sleeves flare
      else t += smoothstep(sleeve - 0.12, sleeve - 0.03, limb) * 0.004 * (1.0 - smoothstep(sleeve - 0.03, sleeve, limb)); // bunched above the cuff
      t += (1.0 - smoothstep(0.0, 0.02, sleeve - limb)) * 0.0015;
      t *= smoothstep(sleeve + 0.08, sleeve - 0.02, limb);
    }
  } else if (part == 7 || part == 8 || part == 9) {
    if (limb < legLen + 0.06 && !skirtW) {
      t = pplBotT(bot);
      if (bot == 2) t += smoothstep(legLen - 0.3, legLen, limb) * 0.012; // shorts flare
      bool straight = bot == 1 || bot == 5 || bot == 9 || bot == 10 || bot == 6;
      if (straight) t += smoothstep(0.55, 0.92, limb) * 0.011 + smoothstep(0.05, 0.4, limb) * 0.003;
      if (bot == 0) t += smoothstep(0.55, 0.92, limb) * 0.008 + smoothstep(0.05, 0.35, limb) * 0.002; // straight-cut jeans, not tights
      if (bot == 4) t -= smoothstep(legLen - 0.06, legLen - 0.01, limb) * 0.007; // cuffed joggers
      if (bot == 6) t += smoothstep(0.5, 0.7, n.x * side) * (1.0 - smoothstep(0.0, 0.08, abs(p.y - 0.68))) * 0.012; // cargo pockets
      t += (1.0 - smoothstep(0.0, 0.025, legLen - limb)) * 0.0015;
      // knees push out the fabric as they bend
      t += bend * 0.004 * exp(-pow((limb - 0.5) / 0.08, 2.0)) * step(0.0, n.z);
      t *= smoothstep(legLen + 0.06, legLen - 0.015, limb);
    }
  }
  d += n * t;
  return d;
}
#endif
`;

/** In main, at begin_vertex: displace the bind-space position. */
export const CLOTH_VERT_MAIN = /* glsl */ `
vBend = 0.0;
#ifdef USE_SKINNING
{
  float bendV;
  transformed += pplShape(position, normal, int(aPart + 0.5), aLimb, bendV);
  vBend = bendV;
}
#endif
`;
