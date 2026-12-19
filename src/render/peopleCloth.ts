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
import { EYE_Y, LID, NBONES, STRIDE } from './peopleMesh';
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

float pplHemY(int top) {
  if (top == 2 || top == 7 || top == 3 || top == 11) return 0.995;
  if (top == 4 || top == 12 || top == 16) return 0.9;
  if (top == 5 || top == 8 || top == 9 || top == 13) return 0.885;
  if (top == 14) return 0.86;
  if (top == 10) return 0.97;
  return 0.935;
}

/**
 * How far the clothes stand off the skin here (m). Garments are cut, not painted on: a loose top falls
 * from the chest, the shoulder blades and under the arms instead of following the waist (and bridges the
 * muscles under it), sleeves and trouser legs hang as tubes round the limb (aux: the vertex's offset from
 * the bone line), short sleeves and shorts stand off at the opening, trousers fall straight from the knee
 * by their cut and break over the shoe, an open jacket stands off the shirt under it with a rolled lapel,
 * a hoodie's hood lies bunched at the back of the neck. 'fit' 0 slim .. 3 oversized.
 */
float pplGarment(vec3 p, vec3 n, vec2 ax, bool haveAx, int part, float limb, float bend, int top, int bot, int uni, float fem, float sleeve, float legLen, float seed, float fit, bool hoodUp) {
  // (a swimsuit fits like skin: painted on, nothing stands off)
  if (top == 18) return 0.0;
  bool skirtW = bot == 3 || bot == 7;
  float hemY = pplHemY(top);
  float fitK = 0.5 + 0.33 * fit;
  float side = p.x >= 0.0 ? 1.0 : -1.0;
  float t = 0.0;
  float nsd = pplNeckSD(p, top);
  // the tops of the thighs (over the hips) dress like the torso round them, so the hem is one clean line
  if (part == 1 || part == 2 || part == 3 || (part == 7 && p.y > hemY - 0.03)) {
    // The top and the trousers are separate layers of different thickness, blended across a narrow band at
    // the hem (a hard switch per vertex follows the sculpt grid and leaves a sawtooth).
    float tTop = 0.0, tBot = 0.0;
    {
      float tt = pplTopT(top);
      bool loose = !(top == 6 || top == 10 || top == 8 || top == 9);
      float front = smoothstep(0.1, 0.6, n.z), back = smoothstep(0.1, 0.6, -n.z);
      if (loose) {
        float below = smoothstep(1.31, 1.16, p.y);
        // falls straight from the chest (or the bust) to the hem
        float eF = clamp(mix(0.106, 0.114, fem) - p.z, 0.0, 0.032) * front * below;
        // the back hangs from the shoulder blades over the small of the back
        float eB = clamp(p.z + 0.117, 0.0, 0.03) * back * smoothstep(1.27, 1.13, p.y) * 0.6;
        // the sides fall from under the arms (no V taper down to the waist)
        float eS = clamp(mix(0.16, 0.136, fem) - abs(p.x), 0.0, 0.02) * smoothstep(0.45, 0.85, abs(n.x)) * smoothstep(1.24, 1.12, p.y) * 0.55;
        // cloth bridges the breastbone and the hollow under the chest muscles
        float bridge = (1.0 - fem) * pplG(vec3(p.x * 0.55, p.y - 1.23, 0.0), 0.06) * front * 0.004;
        tt += (eF + eB + eS) * fitK + bridge + 0.0025 * fitK * below;
      }
      // the hem: a rolled lip, flaring a touch
      tt += (1.0 - smoothstep(0.0, 0.02, p.y - hemY)) * (hemY > 0.99 ? 0.0025 : 0.004);
      if (top == 13) tt += (0.5 + 0.5 * cos(p.y * 6.2832 / 0.085)) * 0.007; // quilting channels
      if ((top == 8 || top == 9) && p.y > 1.0 && p.y < 1.43 && abs(n.x) < 0.75) tt += 0.018; // plate carrier
      if (top == 15 && p.y > 0.95 && p.y < 1.45) tt += 0.004; // vest over the tee
      // an open jacket: the shirt shows between its fronts, which stand well off it, with a rolled lapel
      if ((top == 5 || top == 14) && p.z > -0.02) {
        float edge = top == 14 ? max((p.y - 1.075) * 0.25, 0.0) : 0.062 + (1.42 - p.y) * 0.03;
        float lo = top == 14 ? 1.075 : hemY;
        float open = (1.0 - smoothstep(edge - 0.004, edge + 0.004, abs(p.x))) * step(lo, p.y) * smoothstep(-0.02, 0.02, p.z);
        float inner = 0.004 + clamp(mix(0.104, 0.112, fem) - p.z, 0.0, 0.02) * 0.4 * smoothstep(1.31, 1.16, p.y);
        tt = mix(tt + 0.004, inner, open);
        float lw = top == 14 ? 0.032 + (p.y - 1.1) * 0.06 : 0.03;
        float lapel = smoothstep(edge - 0.002, edge + 0.004, abs(p.x)) * (1.0 - smoothstep(edge + lw, edge + lw + 0.01, abs(p.x))) * smoothstep(top == 14 ? 1.08 : 1.22, top == 14 ? 1.12 : 1.28, p.y) * front;
        tt += lapel * 0.004;
      }
      // thinner up the neck; nothing inside the neckline, rising over a centimetre at its edge
      tt *= mix(1.0, 0.6, smoothstep(1.41, 1.45, p.y));
      tTop = tt * smoothstep(-0.003, 0.009, nsd);
      // shirt collars stand up round the neck, the points lie on the chest
      if (top == 2 || top == 3 || top == 7 || top == 14) {
        tTop += 0.007 * smoothstep(1.4, 1.43, p.y) * smoothstep(-0.003, 0.006, nsd);
        tTop += 0.003 * front * step(1.37, p.y) * smoothstep(-0.003, 0.004, nsd);
      }
      // a hoodie's hood, down: bunched at the back of the neck and round the sides of it
      if (top == 4 && !hoodUp) {
        float hb = pplG(vec3(p.x * 0.8, (p.y - 1.425) * 1.25, 0.0), 0.075) * smoothstep(0.25, -0.35, n.z) * step(p.y, 1.5);
        float hs = pplG(vec3(abs(p.x) - 0.085, p.y - 1.45, (p.z + 0.01) * 0.6), 0.035);
        tTop += hb * 0.032 + hs * 0.012;
      }
    }
    if (!skirtW && part != 1) {
      tBot = pplBotT(bot) + (1.0 - smoothstep(0.0, 0.03, abs(p.y - 0.975))) * 0.002; // waistband
      bool belt = uni > 0 || ((bot == 0 || bot == 1 || bot == 5) && (hemY > 0.99 || seed < 0.4));
      if (belt && hemY > 0.96) tBot += 0.003 * smoothstep(0.958, 0.966, p.y) * (1.0 - smoothstep(0.993, 1.0, p.y)); // belt
      // trousers ease over the seat and the front of the hips
      if (bot != 8) tBot += 0.002 * fitK * (1.0 - smoothstep(0.9, 0.96, p.y));
    }
    float bw = hemY > 0.99 ? 0.014 : 0.005;
    t = mix(tBot, tTop, smoothstep(hemY - bw, hemY + bw, p.y));
  } else if (part == 4 || part == 5) {
    if (limb < sleeve + 0.06) {
      float base = pplTopT(top) * (top == 13 ? 0.9 : 0.75);
      // the sleeve as a tube from the shoulder: it hangs off the biceps and forearm, more on the outside
      float r = length(ax);
      float lat = haveAx && r > 1e-4 ? smoothstep(-0.7, 0.5, ax.x * side / r) : 1.0;
      float R = sleeve < 0.5 ? mix(0.056, 0.049, fem) + 0.007 * fitK : mix(mix(0.053, 0.047, fem), mix(0.045, 0.04, fem), smoothstep(0.35, 0.8, limb)) + 0.005 * fitK;
      if (top == 5 || top == 14) R += 0.008;
      if (top == 13) R += 0.02;
      if (top == 4 || top == 12) R += 0.004;
      if (top == 6 || top == 10 || top == 8 || top == 9) R -= 0.01;
      float hang = haveAx ? max(0.0, R - r) * mix(0.45, 1.0, lat) * smoothstep(0.04, 0.16, limb) : 0.0;
      float tt = max(base, hang);
      if (top == 13) tt += (0.5 + 0.5 * cos(limb * 6.2832 / 0.12)) * 0.006;
      // long sleeves gather into the cuff at the wrist
      if (sleeve > 0.8) tt = mix(tt, base + 0.003 + (haveAx ? max(0.0, 0.034 - r) : 0.0), smoothstep(sleeve - 0.12, sleeve - 0.04, limb));
      else if (sleeve > 0.5) tt += smoothstep(sleeve - 0.12, sleeve - 0.03, limb) * 0.006; // rolled up: a thick turn-up
      tt += (1.0 - smoothstep(0.0, 0.02, sleeve - limb)) * 0.0015; // hem lip
      // the opening ends in a step a centimetre or two deep (its inside shades the arm)
      tt *= 1.0 - smoothstep(sleeve - 0.004, sleeve + 0.03, limb);
      t = tt;
    }
  } else if (part == 7 || part == 8 || part == 9) {
    if (limb < legLen + 0.06 && !skirtW) {
      float base = pplBotT(bot);
      float tt = base;
      float r = length(ax);
      // trouser legs fall from the knee as a tube by their cut (centred a little behind the bone: the calf)
      float R = 0.0;
      if (bot == 1 || bot == 5 || bot == 9 || bot == 10) R = 0.061;
      else if (bot == 0) R = 0.055;
      else if (bot == 6) R = 0.066;
      else if (bot == 4) R = 0.063;
      else if (bot == 2) R = 0.075; // shorts: wide at the opening
      if (R > 0.0) R += (fit - 1.0) * 0.005;
      float rq = length(vec2(ax.x, ax.y + 0.012));
      float from = bot == 2 ? smoothstep(0.08, 0.25, limb) : smoothstep(0.32, 0.52, limb);
      float hang = haveAx && R > 0.0 ? max(0.0, R - rq) * from : 0.0;
      // the thigh: ease at the front (cloth bridges the quads down to the knee)
      float thighE = bot == 8 ? 0.0 : (0.002 + 0.003 * fitK) * (1.0 - smoothstep(0.35, 0.5, limb)) * mix(0.6, 1.0, smoothstep(-0.2, 0.5, n.z));
      tt += max(hang, thighE);
      // joggers gather into a cuff at the ankle
      if (bot == 4) tt = mix(tt, base + 0.002, smoothstep(legLen - 0.08, legLen - 0.02, limb));
      // the break: long trousers rest on the shoe and fold forward over it
      if (legLen > 0.85 && bot != 4 && bot != 8) tt += 0.007 * smoothstep(legLen - 0.1, legLen - 0.02, limb) * (haveAx ? smoothstep(-0.01, 0.03, ax.y) : 0.5);
      if (bot == 6) tt += smoothstep(0.5, 0.7, n.x * side) * (1.0 - smoothstep(0.0, 0.08, abs(p.y - 0.68))) * 0.012; // cargo pockets
      tt += (1.0 - smoothstep(0.0, 0.025, legLen - limb)) * 0.0015;
      // knees push out the fabric as they bend
      tt += bend * 0.004 * exp(-pow((limb - 0.5) / 0.08, 2.0)) * step(0.0, n.z);
      tt *= 1.0 - smoothstep(legLen - 0.004, legLen + 0.03, limb);
      t = tt;
    }
  }
  return t;
}

/**
 * A facial hair lock (peopleFacialHair.ts) for this person: x = how much of its length (0 = left out),
 * y = width scale. Decided at the root (on the skin, bind space), so a lock comes and goes whole:
 * the beard by style (stubble stays paint) against a per-lock threshold (the edges thin out), shorter
 * at the edges and for a boxed beard; the brows by the person's brow shape; lashes always (longer and
 * thicker with mascara).
 */
vec2 pplLockVis(int part, vec3 root) {
  vec4 o2 = pplOutfitV(2), o3 = pplOutfitV(3), o6 = pplOutfitV(6), o7 = pplOutfitV(7);
  float fem = o2.a, beard = o6.z, age = o7.y, seed = o7.z;
  int makeup = (int(o7.w + 0.5) / 32) % 4;
  float h = fract(sin(dot(root, vec3(127.1, 311.7, 74.7)) * 1731.0) * 43758.5453);
  float ageF = smoothstep(0.35, 0.95, age);
  if (part == 13) {
    // lashes thin out and shorten with age (a third of them gone by 75); mascara lengthens and thickens
    if (h < 0.35 * ageF) return vec2(0.0);
    vec2 l = makeup >= 2 ? vec2(1.12, 1.25) : vec2(1.0, 1.0 - 0.15 * fem);
    return l * (1.0 - 0.25 * ageF);
  }
  float hs = mix(1.0, 0.955, fem);
  vec3 hp = (vec3(root.x, pplUnwarp(root.y, 1.585 + (${EYE_Y} - 1.585) * hs), root.z) - vec3(0.0, 1.585, -0.01)) / hs;
  float ax = abs(hp.x);
  if (part == 12) {
    int bst = fem > 0.5 ? 0 : pplBeardStyle(beard, seed);
    if (bst < 2) return vec2(0.0);
    // a hood up frames the face: no sideburns through it
    if ((int(o3.a + 0.5) / 32) % 2 == 1 && ax > 0.052) return vec2(0.0);
    float m = pplBeardMask(hp, ax, bst);
    if (m < 0.05 + 0.85 * h) return vec2(0.0);
    float len = bst == 2 ? 0.45 + 0.55 * beard : bst == 3 ? 0.36 + 0.2 * beard : bst == 4 ? 0.5 + 0.4 * beard : 0.8;
    len *= mix(0.5, 1.0, smoothstep(0.15, 0.75, m)) * (0.85 + 0.3 * fract(seed * 5.37));
    return vec2(len, 1.0);
  }
  vec2 q;
  float br = pplBrow(hp, ax, root.x >= 0.0 ? 1.0 : -1.0, seed, fem, q);
  if (br < 0.1 + 0.8 * h * mix(1.0, 1.3, ageF * fem)) return vec2(0.0);
  // older men's brows grow long and wiry
  return vec2(mix(0.7, 1.0, br) * (1.0 + (1.0 - fem) * ageF * 0.6), mix(1.0, 0.8, fem));
}

/**
 * Bind-space displacement of a body vertex: garment layers, face and body shape.
 * Also returns the joint bend at the vertex (0 straight .. ~1.5 fully bent) in 'bend'.
 */
vec3 pplShape(vec3 p, vec3 n, int part, float limb, out float bend, out vec3 tilt) {
  bend = 0.0;
  tilt = vec3(0.0);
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
  if (part == 0 || part == 10 || part >= 12) {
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
    float nm = pplG(vec3(hp.x * 0.7, hp.y - 0.0538, (hp.z - 0.11) * 0.6), 0.024) * step(0.07, hp.z);
    dh.x += clamp(hp.x / 0.012, -1.4, 1.4) * nm * FM_noseW * 0.5;
    dh.y -= pplG(vec3(hp.x * 0.6, (hp.y - 0.0498) * 0.8, hp.z - 0.112), 0.02) * FM_noseL * smoothstep(0.035, 0.06, hp.z + 0.0);
    dh.z += pplG(hp - vec3(0.0, 0.0498, 0.122), 0.016) * FM_noseP;
    // mouth width; fuller or thinner lips stand out more or less
    float lw = pplG(vec3(hp.x * 0.45, hp.y - 0.0005, (hp.z - 0.1) * 0.6), 0.02);
    dh.x += clamp(hp.x / 0.0265, -1.3, 1.3) * lw * FM_mouthW * 0.5;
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
    // age: young faces are fuller in the cheeks; later the jowls and cheeks sag, the cheek folds over
    // the line from the nose to the mouth, the face thins at the temples and the lips thin
    float sag = smoothstep(0.55, 1.0, age);
    float youth = 1.0 - smoothstep(0.08, 0.4, age);
    dh += n * youth * (pplG(vec3(ax - 0.036, hp.y - 0.03, (hp.z - 0.05) * 0.8), 0.026) * 0.0016 + pplG(vec3(ax - 0.03, hp.y - 0.056, hp.z - 0.07), 0.014) * 0.0008);
    dh.y -= sag * smoothstep(0.05, -0.02, hp.y) * smoothstep(0.02, 0.05, ax) * smoothstep(0.0, 0.05, hp.z) * 0.004;
    dh -= n * sag * pplG(hp - vec3(sx * 0.06, 0.1, 0.03), 0.02) * 0.002;
    {
      // (the fold's line: from beside the wing of the nose down past the corner of the mouth; the cheek
      // stands proud on its outer side)
      vec2 a0 = vec2(0.021, 0.046), ab = vec2(0.015, -0.052);
      vec2 q = vec2(ax, hp.y) - a0;
      float tq = clamp(dot(q, ab) / dot(ab, ab), 0.0, 1.0);
      vec2 dq = q - ab * tq;
      float out_ = step(0.0, dq.x * ab.y - dq.y * ab.x) > 0.5 ? 0.0 : 1.0;
      float roll = exp(-pow((length(dq) - 0.005) / 0.0045, 2.0)) * out_ * smoothstep(0.06, 0.075, hp.z) * (1.0 - smoothstep(0.8, 1.0, tq));
      float ageF = smoothstep(0.3, 0.95, age);
      dh += n * roll * (0.0004 + 0.0018 * ageF + 0.0008 * max(FM_fat, 0.0));
      dh -= n * ageF * pplG(vec3(hp.x * 0.5, hp.y - 0.0005, hp.z - 0.105), 0.008) * 0.0008;
    }
    // ---- the person's own face: shapes the measurements don't cover, from the face seed (hashes;
    // each only a few millimetres, so no one of them breaks the others)
    if (part == 0 || part >= 12) {
      float hBr = pplH1(seed, 11.31), hTip = pplH1(seed, 12.77), hBulb = pplH1(seed, 13.91), hLip = pplH1(seed, 14.53);
      float hCkY = pplH1(seed, 15.17), hCkP = pplH1(seed, 16.43), hChin = pplH1(seed, 17.89), hJaw = pplH1(seed, 18.61);
      float hBrow = pplH1(seed, 19.37);
      // nose bridge: a hump or a scooped line (more humps on men)
      float bridge = hBr * 2.0 + (0.25 - 0.3 * fem);
      dh.z += pplG(vec3(hp.x * 1.6, hp.y - 0.071, hp.z - 0.12), 0.011) * clamp(bridge, -1.0, 1.0) * 0.0016;
      // the tip turned up or down, a finer or rounder tip
      float tip = pplG(vec3(hp.x * 0.8, hp.y - 0.049, hp.z - 0.128), 0.011);
      dh.y += tip * (hTip * 2.0 + 0.25 * fem) * 0.0022;
      dh += n * tip * hBulb * 2.0 * 0.0011;
      // fuller or thinner lips (the vermilion stands out more or less)
      dh += n * pplG(vec3(hp.x * 0.7, hp.y - 0.0005, hp.z - 0.1), 0.013) * (hLip * 2.0 + 0.3 * fem) * 0.0012;
      // cheekbones higher or lower, flatter or more prominent
      float ck = pplG(vec3(ax - 0.044, hp.y - 0.062, (hp.z - 0.05) * 0.7), 0.019);
      dh.y += ck * hCkY * 2.0 * 0.0035;
      dh += n * ck * hCkP * 2.0 * 0.0018;
      // the chin forward or back, the jaw's angle squarer or softer
      dh.z += pplG(vec3(hp.x * 0.6, hp.y + 0.04, hp.z - 0.095), 0.016) * hChin * 2.0 * 0.0028;
      dh.x += sx * pplG(vec3(ax - 0.05, hp.y + 0.017, hp.z * 0.6), 0.022) * hJaw * 2.0 * 0.0025;
      // a heavier or finer brow
      dh += n * pplG(vec3((ax - 0.028) * 0.6, hp.y - 0.105, hp.z - 0.085), 0.011) * (hBrow * 2.0 + 0.4 - 0.6 * fem) * 0.0009;
    }
    // the eyes' tilt (canthal): the lids turn about the eyeball's axis (the eyeball's paint turns with
    // them, peopleShader), outer corners up for most
    {
      vec3 ecb = pplEyeC(hs);
      vec2 el = vec2(abs(p.x) - ecb.x, p.y - ecb.y);
      float tw = (1.0 - smoothstep(1.4 * PPL_EYE_R, 2.4 * PPL_EYE_R, length(el))) * smoothstep(ecb.z - 0.012, ecb.z - 0.004, p.z);
      float th = pplEyeTilt(seed) * tw;
      vec2 er = vec2(el.x * cos(th) - el.y * sin(th), el.x * sin(th) + el.y * cos(th));
      dh.x += sx * (er.x - el.x);
      dh.y += er.y - el.y;
    }
    // the lids round the eye (part 0 only: lashes are grown on the margin): the crease (supratarsal
    // fold) a groove at the person's height and depth, hooding folding the skin under the brow down
    // over it, and with age a bag under the lower lid with the tear trough below it
    if (part == 0) {
      vec3 ecl = pplEyeC(hs);
      float eu = (abs(p.x) - ecl.x) / PPL_EYE_R, ev = (p.y - ecl.y) / PPL_EYE_R;
      float lidD = pplLidOpen(eu, ev, fem) / 0.7;
      float acr = 1.0 - smoothstep(0.7, 1.05, abs(eu / ${LID.half.toFixed(3)}));
      float upS = smoothstep(-0.15, 0.15, ev - pplLidUp(eu, fem) + 0.2);
      float front = smoothstep(ecl.z - 0.008, ecl.z, p.z) * (1.0 - smoothstep(2.2, 2.8, length(vec2(eu, ev))));
      vec3 fold = pplLidFold(seed, fem, age);
      float wU = acr * upS * front;
      dh -= n * wU * fold.y * exp(-pow((lidD - fold.x) / 0.1, 2.0)) * 0.0007;
      float hoodB = smoothstep(fold.x - 0.12, fold.x + 0.12, lidD) * (1.0 - smoothstep(fold.x + 0.45, fold.x + 1.0, lidD));
      dh += n * wU * fold.z * hoodB * 0.001;
      dh.y -= wU * fold.z * hoodB * 0.0011;
      float ageL = smoothstep(0.3, 0.9, age);
      float wL = (1.0 - upS) * front * (1.0 - smoothstep(0.8, 1.15, abs(eu / ${LID.half.toFixed(3)})));
      dh += n * wL * exp(-pow((lidD - 0.32) / 0.16, 2.0)) * (0.00025 + 0.0008 * ageL);
      dh -= n * wL * exp(-pow((lidD - 0.66) / 0.11, 2.0)) * (1.0 - smoothstep(-0.6, 0.6, eu)) * 0.0008 * ageL;
    }
    // facial hair stands off the skin (peopleHead: the same mask the fragment shader paints)
    // (a lock takes the push at its root on the skin)
    if (fem < 0.5 && part != 13 && part != 14) {
      int bst = pplBeardStyle(o6.z, seed);
      vec3 hpB = hp;
      if (part == 12) hpB = (vec3(aAux.x, pplUnwarp(aAux.y, pivot), aAux.z) - c) / hs;
      if (bst >= 2) dh += n * pow(pplBeardMask(hpB, abs(hpB.x), bst), 1.6) * pplBeardThick(bst, o6.z) * (0.85 + 0.3 * pplH1(seed, 3.7)); // (thinning out at the edges)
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

  // ---- garments (and how they tilt the normal: a hem's underside faces down, an open jacket's edge
  // faces sideways; the displaced surface otherwise keeps the body's normal and the step can't be seen)
  int shoeW = int(o3.a + 0.5);
  float fit = float((shoeW / 8) % 4);
  bool hoodUp = (shoeW / 32) % 2 == 1;
  tilt = vec3(0.0);
  bool limbP = part == 4 || part == 5 || part == 7 || part == 8 || part == 9;
  bool armV = part == 4 || part == 5;
  vec3 e = armV ? vec3(side * 0.352, -0.936, 0.0) : vec3(side * 0.075, -0.997, 0.0);
  float L = armV ? 0.56 : 0.85;
  vec3 eX = vec3(-e.y, e.x, 0.0);
  vec3 T1 = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 T2 = cross(n, T1);
  float t = 0.0, tA = 0.0, tB = 0.0;
  #ifdef PPL_FAR
  const int NT = 1;
  #else
  const int NT = 3;
  #endif
  for (int k = 0; k < NT; k++) {
    if (k > 0 && (part == 6 || part == 11)) break;
    vec3 dir = k == 1 ? T1 : T2;
    float hh = k == 0 ? 0.0 : 0.004;
    vec3 q = p + dir * hh;
    float lq = limbP ? limb + dot(dir, e) * hh / L : limb;
    vec2 aq = aAux.xy + vec2(dot(dir, eX), dir.z) * hh * aAux.z;
    float tk = pplGarment(q, n, aq, aAux.z > 0.5, part, lq, bend, top, bot, uni, fem, sleeve, legLen, seed, fit, hoodUp);
    if (k == 0) t = tk; else if (k == 1) tA = tk; else tB = tk;
  }
  #ifndef PPL_FAR
  vec2 g = clamp(vec2(tA - t, tB - t) / 0.004, -2.5, 2.5);
  tilt = -(g.x * T1 + g.y * T2);
  #endif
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
  float bendV = 0.0;
  vec3 tiltB = vec3(0.0);
  int partI = int(aPart + 0.5);
  vec3 sp = position;
  bool keep = true;
  if (partI >= 12) {
    // a facial hair lock: this person's or not, how long (scaled from its root), facing the camera later
    vec2 lv = pplLockVis(partI, aAux);
    lockT = normalize(position - aAux + normal * 1e-5);
    vAux = vec3(sign(aAO), aLimb, fract(sin(dot(aAux, vec3(127.1, 311.7, 74.7)) * 1731.0) * 43758.5453));
    vAO = 1.0;
    if (lv.x <= 0.0) { keep = false; transformed = aAux - normal * 0.003; }
    else { sp = aAux + (position - aAux) * lv.x; transformed = sp; lockW = abs(aAO) * lv.y; }
  }
  if (keep) transformed += pplShape(sp, normal, partI, aLimb, bendV, tiltB);
  vBend = bendV;
  #ifndef FLAT_SHADED
  // the steps the clothes make (hems, an open jacket's edge, the hood) tilt the normal
  if (dot(tiltB, tiltB) > 1e-8) vNormal = normalize(vNormal + normalMatrix * (mat3(skinMatrix) * tiltB));
  #endif
}
#endif
`;
