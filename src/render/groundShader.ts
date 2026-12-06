/**
 * Ultra ground shader: turns the painted street-plan canvas into photographic
 * streets. Everything is procedural and evaluated in world space:
 *
 *  - asphalt: aggregate grain, tonal mottling, worn wheel paths, an oil strip
 *    down each lane, repair patches and utility trenches with sealed edges,
 *    crack networks, manhole covers and kerbside drain grates, a concrete
 *    gutter pan, and crisp worn lane paint (centre lines, zebra crossings,
 *    stop lines on the approach side, cable-car rails), all box-filtered so
 *    nothing shimmers at distance;
 *  - kerbs: a parallax kerb (the pavement reads 13 cm higher: the kerb face
 *    is ray-traced against the flat ground), granite kerb stones with a
 *    rounded arris, rounded corners at junctions;
 *  - pavements by district: concrete slabs, clinker bricks, flagstones,
 *    lawn parkways, dock panels, plaza pavers, each with per-slab tint/tilt,
 *    joints, stains and chewing gum;
 *  - grass, dry hillsides, gravel paths and rippled beach sand;
 *  - rain: darker porous surfaces, lower roughness, puddles in dips, gutters
 *    and wheel ruts, with ripples.
 *
 * Inputs: the colour canvas (map), a surface-class mask on the same UVs, and
 * small lookup textures describing the road grid (so markings and kerbs are
 * exact, not limited by the canvas resolution).
 * Render-only: reads the City, never changes it.
 */
import * as THREE from 'three';
import { lampHeads } from './streetHD';
import { BLOCKS, City, CORE, CORE_Z, DISTRICTS, DistrictId } from '../world/city';
import { CABLE_CAR_ROAD } from '../world/terrainConstants';
import { withoutPointLights, WaterLampUniforms } from './water';

export interface GroundUniforms {
  uWet: { value: number };
  uGTime: { value: number };
  uGNight: { value: number };
}

/** Street lamps light the ground in the shader (pools of light, glints on wet roads). */
export interface GroundLamps {
  /** Switch a lamp (by prop index) off while it lies knocked over. */
  setLamp(prop: number, on: boolean): void;
  isOff(prop: number): boolean;
  offList(): number[];
}

const LAMP_CELL = 12;
const LAMP_K = 8;
const LAMP_R = 20;
const LAMP_I = 420;

const IDX_N = 2048;

function roadLookup(roads: { c: number }[], min: number, max: number, n: number, out: Uint8Array, row: number): void {
  for (let t = 0; t < n; t++) {
    const x = min + ((t + 0.5) / n) * (max - min);
    let best = 0;
    for (let i = 1; i < roads.length; i++) if (Math.abs(roads[i].c - x) < Math.abs(roads[best].c - x)) best = i;
    out[(row * n + t) * 4] = best;
  }
}

function dataTex(data: Uint8Array | Float32Array, w: number, h: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, data instanceof Float32Array ? THREE.FloatType : THREE.UnsignedByteType);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

const GLSL_COMMON = /* glsl */ `
varying vec3 vGPos;
uniform sampler2D uGMask;
uniform sampler2D uGRoadIdx;
uniform sampler2D uGRoads;
uniform sampler2D uGBlocks;
uniform vec4 uGExt;    // minX, minZ, 1/W, 1/D
uniform vec4 uGCity;   // city bounds minX, maxX, minZ, maxZ
uniform vec4 uGBeach;  // beach minX, maxX
uniform vec4 uGCable;  // cable-car road centre, lane offset, z0, z1
uniform vec2 uGN;      // road lookup width, blocks per side
uniform float uWet;
uniform float uGTime;
uniform float uGNight;
uniform sampler2D uGLamps;
uniform vec4 uGLampGrid; // minX, minZ, 1/cell, unused
uniform vec2 uGLampN;    // cells along x, z

float gHash(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p)) + ivec2(65536));
  q *= uvec2(1597334673u, 3812015801u);
  uint n = (q.x ^ q.y) * 1597334673u;
  n ^= n >> 15u; n *= 2246822519u; n ^= n >> 13u;
  return float(n >> 8u) * (1.0 / 16777216.0);
}
vec2 gHash2(vec2 p) { return vec2(gHash(p), gHash(p + vec2(57.0, 113.0))); }
float gNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), u.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// fBm that fades each octave to its mean once it is smaller than a pixel (fw in units of p).
float gFbm(vec2 p, float fw) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * mix(gNoise(p), 0.5, smoothstep(0.25, 0.7, fw));
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + vec2(17.3, 9.1);
    fw *= 2.0;
    a *= 0.5;
  }
  return s / 0.9375;
}
// A noise value that fades to 0.5 when its features get smaller than a pixel.
float gNoiseAA(vec2 p, float fw) { return mix(gNoise(p), 0.5, smoothstep(0.25, 0.7, fw)); }
// Box-filtered coverage of a band |d| < hw over a pixel of width fw.
float gBand(float d, float hw, float fw) {
  fw = max(fw, 1e-4);
  return clamp((min(d + hw, 0.5 * fw) - max(d - hw, -0.5 * fw)) / fw, 0.0, 1.0);
}
float gStripeI(float x, float P, float D) { float t = x / P; return (floor(t) * D + min(fract(t), D)) * P; }
// Box-filtered coverage of stripes [0, D*P) repeating every P.
float gStripes(float x, float P, float D, float fw) {
  fw = max(fw, 1e-4);
  return clamp((gStripeI(x + 0.5 * fw, P, D) - gStripeI(x - 0.5 * fw, P, D)) / fw, 0.0, 1.0);
}
// Joint lines of width w centred on multiples of P.
float gJoints(float x, float P, float w, float fw) { return gStripes(x + 0.5 * w, P, w / P, fw); }
// Cellular: x = F2 - F1 (0 on the cell borders), y = a per-cell random.
vec2 gCell(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  float d1 = 9.0;
  float d2 = 9.0;
  float id = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = gHash2(i + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; id = o.x; } else if (d < d2) { d2 = d; }
    }
  }
  return vec2(sqrt(d2) - sqrt(d1), id);
}
int gRoadIdx(float c, int row) {
  float e0 = row == 0 ? uGExt.x : uGExt.y;
  float inv = row == 0 ? uGExt.z : uGExt.w;
  int t = clamp(int((c - e0) * inv * uGN.x), 0, int(uGN.x) - 1);
  return int(texelFetch(uGRoadIdx, ivec2(t, row), 0).r * 255.0 + 0.5);
}
vec2 gUv(vec2 p) { return vec2((p.x - uGExt.x) * uGExt.z, 1.0 - (p.y - uGExt.y) * uGExt.w); }
// Signed distance into the block (pavement side) from the kerb line, with rounded corners.
float gSd(vec2 p, vec4 RX, vec4 RZ) {
  vec2 q = vec2(abs(p.x - RX.x) - RX.y * 0.5, abs(p.y - RZ.x) - RZ.y * 0.5);
  vec2 k = 2.5 - q;
  return -(length(max(k, 0.0)) + min(max(k.x, k.y), 0.0) - 2.5);
}
vec2 gSdDir(vec2 p, vec4 RX, vec4 RZ) {
  vec2 q = vec2(abs(p.x - RX.x) - RX.y * 0.5, abs(p.y - RZ.x) - RZ.y * 0.5);
  vec2 k = 2.5 - q;
  vec2 g = (k.x > 0.0 && k.y > 0.0) ? normalize(k) : (k.x > k.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
  return normalize(g * vec2(p.x >= RX.x ? 1.0 : -1.0, p.y >= RZ.x ? 1.0 : -1.0));
}
vec3 gPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
  vec3 vSigmaX = dFdx(surf_pos);
  vec3 vSigmaY = dFdy(surf_pos);
  vec3 R1 = cross(vSigmaY, surf_norm);
  vec3 R2 = cross(surf_norm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDir;
  if (abs(fDet) < 1e-14) return surf_norm;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}

struct GSurf { vec3 col; float rough; float metal; float h; vec2 tilt; float pud; };

void gAdd(inout GSurf s, GSurf o, float w) {
  s.col += o.col * w; s.rough += o.rough * w; s.metal += o.metal * w; s.h += o.h * w; s.tilt += o.tilt * w; s.pud += o.pud * w;
}

// Granite kerb stones (top and face share the joints along the kerb).
vec3 gGranite(vec2 p, float fw) {
  float n = gNoiseAA(p * 40.0, fw * 40.0);
  float n2 = gNoiseAA(p * 3.0, fw * 3.0);
  vec3 c = vec3(0.27, 0.265, 0.255) * (0.88 + 0.24 * n2);
  c *= 0.82 + 0.36 * n;
  return c;
}

// ---- Asphalt -------------------------------------------------------------
GSurf gRoad(vec2 p, vec4 RX, vec4 RZ, vec2 q, float sd0, float fw) {
  GSurf s;
  s.metal = 0.0; s.tilt = vec2(0.0); s.pud = 0.0;
  bool inX = q.x < 0.0;
  bool inZ = q.y < 0.0;
  bool seg = inX != inZ;
  float across = inX ? p.x - RX.x : p.y - RZ.x;
  float along = inX ? p.y : p.x;
  vec4 R = inX ? RX : RZ;
  float dEnd = inX ? q.y : q.x;
  float side = inX ? -sign(RZ.x - p.y) : sign(RX.x - p.x);
  float rid = inX ? floor(RX.x) : floor(RZ.x) + 7919.0;
  float hw = R.y * 0.5;
  float aa = abs(across);
  float gk = -sd0;

  float fa = 1.0 - smoothstep(0.012, 0.035, fw);
  float fb = 1.0 - smoothstep(0.005, 0.014, fw);
  // Tone: big mottling, medium blotches, aggregate, fine grain.
  float macro = gFbm(p * 0.035, fw * 0.035);
  float mid = gFbm(p * 0.5 + 3.1, fw * 0.5);
  vec3 c = vec3(0.1, 0.098, 0.1) * (0.75 + 0.5 * macro) * (0.86 + 0.28 * mid);
  float r = 0.88;
  float g1 = gNoise(p * 34.0);
  float g2 = gNoise(p * 80.0 + 5.0);
  float stones = smoothstep(0.62, 0.85, g1) * fa;
  c = mix(c, c * 1.5 + 0.01, stones * 0.4);
  c *= mix(1.0, 0.82 + 0.36 * g2, fb);
  float h = (g1 - 0.5) * 0.006 * fa + (g2 - 0.5) * 0.002 * fb;
  r += (macro - 0.5) * 0.18;
  float dep = 0.0;

  // Worn wheel paths and an oil strip down the middle of each lane.
  float track = 0.0;
  if (seg && dEnd > 0.0) {
    float t1 = abs(aa - R.z);
    if (R.w > 0.5) t1 = min(t1, min(abs(aa - 3.0), abs(aa - 9.4)));
    track = smoothstep(0.5, 0.15, abs(t1 - 0.85));
    float oil = smoothstep(0.55, 0.12, t1) * smoothstep(0.35, 0.75, gFbm(vec2(along * 0.12, across * 1.5), fw * 0.4));
    c *= 1.0 + 0.07 * track;
    c = mix(c, vec3(0.028, 0.027, 0.03), oil * 0.6);
    r -= 0.26 * track + 0.2 * oil;
    h *= 1.0 - 0.6 * track;
    dep += 0.05 * track;
  }

  // Repair patches (one cell per 9 m per side of the road) and trenches across it.
  float patchIn = 0.0;
  float seal = 0.0;
  if (seg) {
    float cellA = floor(along / 9.0);
    float sideS = across < 0.0 ? 0.0 : 1.0;
    vec2 id = vec2(cellA * 2.0 + sideS, rid);
    float hp = gHash(id);
    if (hp < 0.3) {
      float L = 1.4 + 4.5 * gHash(id + 11.0);
      float ac = (cellA + 0.25 + 0.5 * gHash(id + 23.0)) * 9.0;
      float W = 0.9 + 2.0 * gHash(id + 37.0);
      float room = max(hw - 1.1 - W, 0.0);
      float cc = (sideS * 2.0 - 1.0) * (0.5 + W * 0.5 + room * gHash(id + 41.0));
      float wob = (gNoise(p * 2.3) - 0.5) * 0.06;
      float d = max(abs(along - ac) - L * 0.5, abs(across - cc) - W * 0.5) + wob;
      patchIn = 1.0 - smoothstep(-0.5 * fw, 0.5 * fw, d);
      seal = gBand(d, 0.015 + 0.02 * gNoise(p * 5.0), fw) * smoothstep(0.2, 0.5, gNoise(p * 1.5));
      float tone = hp < 0.15 ? 0.8 : 1.14;
      c = mix(c, c * tone, patchIn);
      dep += 0.08 * gBand(d + 0.2, 0.2, fw);
    }
    float cellT = floor(along / 41.0);
    vec2 tid = vec2(cellT, rid + 3.0);
    if (gHash(tid) < 0.3) {
      float x0 = (cellT + 0.15 + 0.7 * gHash(tid + 5.0)) * 41.0;
      float tw = 0.35 + 0.3 * gHash(tid + 9.0);
      float d = abs(along - x0 + (gNoise(vec2(across * 1.7, rid)) - 0.5) * 0.05) - tw;
      float tin = 1.0 - smoothstep(-0.5 * fw, 0.5 * fw, d);
      patchIn = max(patchIn, tin);
      seal = max(seal, gBand(d, 0.03, fw));
      c = mix(c, c * 0.7, tin);
    }
    c = mix(c, vec3(0.03), seal * 0.6);
    r = mix(r, 0.6, seal);
    h += 0.003 * seal + 0.004 * patchIn;
  }

  // Cracks: alligator cracking in the wheel paths of old surfaces, transverse cracks
  // (many sealed with a shiny tar band), and the joint down the centre line.
  if (fw < 0.06) {
    float old = smoothstep(0.45, 0.7, gNoise(p * 0.05 + 7.0)) * (1.0 - patchIn);
    float cr = 0.0;
    float sealant = 0.0;
    if (old > 0.0 && seg) {
      vec2 w = (vec2(gNoise(p * 4.0), gNoise(p * 4.0 + 9.0)) - 0.5) * 0.3;
      vec2 cl = gCell(p * 2.4 + w * 2.4);
      float dm = cl.x / 2.4 * 0.5;
      cr = gBand(dm, 0.0025 + 0.003 * gNoise(p * 9.0), fw) * old * smoothstep(0.35, 0.75, track + 0.45 * gNoise(p * 0.6));
    }
    if (seg) {
      float ct = floor(along / 7.0);
      vec2 cid = vec2(ct, rid + 51.0);
      float hc = gHash(cid);
      if (hc < 0.5) {
        float x0 = (ct + 0.2 + 0.6 * gHash(cid + 2.0)) * 7.0;
        float d = along - x0 - (gNoise(vec2(across * 0.6, ct)) - 0.5) * 0.6 - (gNoise(vec2(across * 7.0, ct)) - 0.5) * 0.05;
        float reach = smoothstep(0.1, 0.3, gNoise(vec2(across * 0.35, ct + 40.0)) + 0.25 * step(hc, 0.3));
        if (hc < 0.3) sealant = max(sealant, gBand(d + (gNoise(vec2(across * 2.5, ct)) - 0.5) * 0.03, 0.022, fw) * reach);
        else cr = max(cr, gBand(d, 0.003 + 0.003 * gNoise(vec2(across * 4.0, ct)), fw) * reach);
      }
      float dl = across + (gNoise(vec2(along * 0.9, 3.0)) - 0.5) * 0.07;
      float hl = gNoise(vec2(along * 0.05, rid));
      cr = max(cr, gBand(dl, 0.004, fw) * smoothstep(0.35, 0.6, hl));
      sealant = max(sealant, gBand(dl + (gNoise(vec2(along * 2.0, 5.0)) - 0.5) * 0.03, 0.025, fw) * smoothstep(0.65, 0.75, hl));
    }
    float fcr = 1.0 - smoothstep(0.025, 0.06, fw);
    cr *= fcr;
    c *= 1.0 - 0.55 * cr;
    c = mix(c, vec3(0.02, 0.02, 0.022), sealant * 0.85);
    r = mix(r, 0.5, sealant);
    h += -0.012 * cr + 0.002 * sealant;
  }

  // Resurfaced stretches, skid marks before the junctions, oil where cars park.
  if (seg) {
    float lc = floor((along + rid * 3.7) / 57.0);
    float tone = gHash(vec2(lc * 2.0 + (across < 0.0 ? 0.0 : 1.0), rid + 91.0));
    c *= 0.88 + 0.24 * tone;
    if (dEnd > 3.0 && dEnd < 30.0) {
      vec2 kid = vec2(floor(along / 40.0), rid + (across < 0.0 ? 5.0 : 6.0));
      if (gHash(kid) < 0.35) {
        float t1 = abs(aa - R.z) + (gHash(kid + 1.0) - 0.5) * 0.6 + (dEnd - 3.0) * 0.012 * (gHash(kid + 2.0) - 0.5);
        float skid = max(gBand(t1 - 0.8, 0.09, fw), gBand(t1 + 0.8, 0.09, fw)) * smoothstep(30.0, 6.0, dEnd) * smoothstep(3.0, 6.0, dEnd);
        skid *= 0.6 + 0.4 * gNoise(vec2(along * 3.0, across * 20.0));
        c *= 1.0 - 0.45 * skid;
      }
    }
    if (gk > 0.6 && gk < 3.0) {
      vec2 op = vec2(along / 5.5, gk);
      vec2 oid = vec2(floor(op.x), rid + (across < 0.0 ? 13.0 : 14.0));
      vec2 oh = gHash2(oid);
      if (oh.x < 0.55) {
        vec2 oc = vec2((floor(op.x) + 0.3 + 0.4 * oh.y) * 5.5, 1.2 + 1.0 * gHash(oid + 3.0));
        vec2 od = (vec2(along, gk) - oc) / vec2(0.7, 0.45);
        float blob = 1.0 - smoothstep(0.4, 1.0, length(od) + (gNoise(p * 3.0) - 0.5) * 0.5);
        c = mix(c, vec3(0.025, 0.024, 0.026), blob * 0.55);
        r -= 0.15 * blob;
      }
    }
  }

  // Lane paint, worn where the tyres run.
  if (seg && dEnd > 0.0) {
    float lines = 1.0 - smoothstep(3.3, 3.45, dEnd);
    float dash = gStripes(along, 6.0, 0.5, fw);
    float pw = 0.0;
    float py = 0.0;
    if (R.w > 0.5) {
      py = gBand(aa - 0.2, 0.075, fw);
      pw = gBand(aa - hw * 0.5, 0.075, fw) * dash;
    } else pw = gBand(across, 0.075, fw) * dash;
    pw = max(pw, gBand(aa - (hw - 0.6), 0.06, fw));
    pw *= 1.0 - lines;
    py *= 1.0 - lines;
    float xs = across + hw - 1.0;
    float zebra = gStripes(xs, 1.3, 0.5, fw) * step(0.0, xs) * step(aa, hw - 0.5) * gBand(dEnd - 1.8, 1.3, fw);
    float stopL = gBand(dEnd - 3.6, 0.2, fw) * step(0.0, across * side) * step(aa, hw - 0.5);
    pw = max(pw, max(zebra, stopL));
    float wear = gNoise(p * vec2(1.3, 1.9)) * 0.6 + gNoiseAA(p * 8.0, fw * 8.0) * 0.4;
    float keep = smoothstep(0.12, 0.45, wear + 0.2 - 0.38 * track);
    float chips = 1.0 - 0.7 * smoothstep(0.55, 0.8, g1) * fa;
    float paint = keep * chips;
    vec3 pcol = mix(vec3(0.56, 0.56, 0.54), vec3(0.58, 0.38, 0.035), py / max(pw + py, 1e-3));
    float cov = max(pw, py) * paint;
    c = mix(c, pcol * (0.85 + 0.15 * g2), cov);
    r = mix(r, 0.62, cov);
    h += 0.0012 * cov;
  }

  // Cable-car tracks: steel rails in a concrete strip with the cable slot between.
  if (inX && abs(RX.x - uGCable.x) < 0.5 && p.y > uGCable.z && p.y < uGCable.w) {
    float lr = abs(aa - uGCable.y);
    float strip = 1.0 - smoothstep(1.05 - 0.5 * fw, 1.05 + 0.5 * fw, lr);
    c = mix(c, vec3(0.16, 0.155, 0.15) * (0.85 + 0.3 * mid), strip);
    c = mix(c, vec3(0.03), gJoints(along, 2.5, 0.012, fw) * strip);
    float rail = gBand(abs(lr - 0.75), 0.04, fw);
    float groove = gBand(abs(lr - 0.75) - 0.055, 0.012, fw);
    float slot = gBand(lr, 0.018, fw);
    c = mix(c, vec3(0.5, 0.49, 0.47), rail);
    c = mix(c, vec3(0.01), max(groove, slot));
    s.metal = rail * 0.9;
    r = mix(r, 0.32, rail);
    h += 0.002 * rail - 0.01 * max(groove, slot);
  }

  // Manhole covers in the lanes.
  if (seg && dEnd > 4.0 && fw < 0.08) {
    float cm = floor(along / 23.0);
    vec2 mid2 = vec2(cm, rid + 77.0);
    float hm = gHash(mid2);
    if (hm < 0.6) {
      float ca = (cm + 0.5) * 23.0 + (hm - 0.3) * 12.0;
      float cc = (gHash(mid2 + 3.0) < 0.5 ? -1.0 : 1.0) * (R.w > 0.5 ? 3.0 + 6.0 * gHash(mid2 + 5.0) : R.z + (gHash(mid2 + 7.0) - 0.5) * 2.0);
      vec2 lp = vec2(along - ca, across - cc);
      float dist = length(lp);
      float far = 1.0 - smoothstep(0.04, 0.08, fw);
      float lid = (1.0 - smoothstep(0.31 - 0.5 * fw, 0.31 + 0.5 * fw, dist)) * far;
      float ring = gBand(dist - 0.33, 0.025, fw) * far;
      float halo = (1.0 - smoothstep(0.55, 0.62, dist + (gNoise(p * 6.0) - 0.5) * 0.06)) * far;
      c = mix(c, c * 0.72, halo * (1.0 - lid));
      float ang = gHash(mid2 + 9.0) * 3.0;
      vec2 rp = mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * lp;
      float studs = gStripes(rp.x, 0.055, 0.5, fw) * gStripes(rp.y, 0.055, 0.5, fw);
      float rings = gBand(dist - 0.2, 0.012, fw) + gBand(dist - 0.1, 0.012, fw);
      vec3 iron = vec3(0.055, 0.05, 0.045) * (0.8 + 0.5 * gNoiseAA(p * 9.0, fw * 9.0));
      iron = mix(iron, vec3(0.11, 0.06, 0.035), smoothstep(0.5, 0.8, gNoise(p * 4.0)) * 0.6);
      iron *= 1.0 + 0.5 * studs - 0.3 * clamp(rings, 0.0, 1.0);
      c = mix(c, iron, lid);
      c = mix(c, vec3(0.02), ring);
      r = mix(r, 0.45, lid);
      s.metal = max(s.metal, lid * 0.4);
      h += lid * (0.0015 * studs - 0.004) - 0.01 * ring;
    }
  }

  // Concrete gutter pan along the kerb, with drain grates.
  if (gk < 0.6) {
    float pan = 1.0 - smoothstep(0.45 - 0.5 * fw, 0.45 + 0.5 * fw, gk);
    vec3 gc = vec3(0.2, 0.195, 0.185) * (0.8 + 0.35 * mid) * (0.85 + 0.3 * gNoiseAA(p * 30.0, fw * 30.0));
    gc *= mix(0.55, 1.0, smoothstep(0.0, 0.2, gk + 0.1 * gNoise(p * 3.0)));   // grime along the kerb
    float leaves = smoothstep(0.75, 0.85, gNoiseAA(p * 13.0, fw * 13.0)) * (1.0 - smoothstep(0.0, 0.3, gk)) * fa;
    gc = mix(gc, vec3(0.12, 0.07, 0.03), leaves);
    float pj = gJoints(along, 3.0, 0.01, fw);
    gc *= 1.0 - 0.6 * pj;
    c = mix(c, gc, pan);
    c *= 1.0 - 0.6 * gBand(gk - 0.45, 0.01, fw);
    r = mix(r, 0.82, pan);
    // The pan dishes down towards the kerb and stands a few mm proud of the asphalt.
    s.tilt = -gSdDir(p, RX, RZ) * 0.07 * pan;
    h += 0.006 * pan;
    dep += 0.22 * (1.0 - smoothstep(0.0, 0.6, gk));
    h -= 0.003 * pj * pan;
    // Drain grates every 31 m on each side.
    if (seg && dEnd > 5.0) {
      float cd = floor(along / 31.0);
      vec2 did = vec2(cd, rid + (across < 0.0 ? 11.0 : 29.0));
      float ca = (cd + 0.2 + 0.6 * gHash(did)) * 31.0;
      float la = abs(along - ca);
      float frame = (1.0 - smoothstep(0.47 - 0.5 * fw, 0.47 + 0.5 * fw, la)) * (1.0 - smoothstep(0.6 - 0.5 * fw, 0.6 + 0.5 * fw, gk)) * smoothstep(0.08 - 0.5 * fw, 0.08 + 0.5 * fw, gk);
      float inner = (1.0 - smoothstep(0.42 - 0.5 * fw, 0.42 + 0.5 * fw, la)) * (1.0 - smoothstep(0.55 - 0.5 * fw, 0.55 + 0.5 * fw, gk)) * smoothstep(0.13 - 0.5 * fw, 0.13 + 0.5 * fw, gk);
      float slots = gStripes(along - ca + 0.02, 0.065, 0.45, fw) * inner;
      vec3 iron = vec3(0.05, 0.045, 0.04) * (0.8 + 0.5 * gNoiseAA(p * 9.0, fw * 9.0));
      c = mix(c, iron, frame);
      c = mix(c, vec3(0.004), slots);
      r = mix(r, 0.5, frame);
      s.metal = max(s.metal, 0.35 * frame * (1.0 - slots));
      h += -0.012 * slots - 0.002 * frame;
    }
  }

  // Contact shadow at the foot of the kerb.
  c *= mix(0.3, 1.0, smoothstep(0.0, 0.12, gk));

  // Rain: porous asphalt darkens a lot and turns glossy.
  float wet = uWet;
  c *= mix(1.0, 0.5, wet);
  r = mix(r, 0.42 - 0.1 * track, wet * 0.85);
  s.col = c;
  s.rough = r;
  s.h = h;
  s.pud = dep;
  return s;
}

// ---- Pavements ------------------------------------------------------------
GSurf gPave(vec2 p, float across, float along, vec2 blk, int style, vec3 tint, float fw) {
  GSurf s;
  s.metal = 0.0; s.pud = 0.0;
  vec2 cs = vec2(1.5);
  float stagger = 0.0;
  float jw = 0.012;
  if (style == 1) { cs = vec2(0.2, 0.1); stagger = 0.5; jw = 0.008; }
  else if (style == 2) { cs = vec2(0.95, 0.72); stagger = 0.37; jw = 0.01; }
  else if (style == 4) { cs = vec2(0.6, 0.6); stagger = 0.5; jw = 0.008; }
  else if (style == 5) { cs = vec2(4.0, 3.0); stagger = 0.0; jw = 0.02; }
  float row = floor(across / cs.y);
  float a2 = along + row * stagger * cs.x;
  if (style == 2) a2 += gHash(vec2(row, blk.x + blk.y * 31.0)) * cs.x;
  vec2 id = vec2(floor(a2 / cs.x), row) + blk * 1000.0;
  vec2 f = vec2(fract(a2 / cs.x) * cs.x, fract(across / cs.y) * cs.y);
  float hs = gHash(id);
  vec2 hs2 = gHash2(id + 17.0);
  float joint = max(gJoints(a2, cs.x, jw, fw), gJoints(across, cs.y, jw, fw));
  float soft = max(gJoints(a2, cs.x, jw * 4.0, fw), gJoints(across, cs.y, jw * 4.0, fw));
  float n1 = gNoiseAA(p * 22.0, fw * 22.0);
  float n2 = gFbm(p * 0.35 + 11.0, fw * 0.35);
  vec3 c;
  vec3 jc = tint * 0.35;
  if (style == 1) {
    vec3 a = vec3(0.17, 0.075, 0.05);
    vec3 b = vec3(0.12, 0.1, 0.095);
    vec3 d = vec3(0.21, 0.12, 0.08);
    c = mix(mix(a, d, hs), b, step(0.72, hs2.x));
    // Far away the bricks blend into their average colour instead of sparkling.
    c = mix(c, vec3(0.165, 0.095, 0.07), smoothstep(0.03, 0.09, fw));
    c *= 0.8 + 0.4 * n1;
    jc = vec3(0.16, 0.15, 0.13);
  } else if (style == 2) {
    c = tint * vec3(1.0, 0.98, 0.92) * (0.7 + 0.55 * hs) * (0.85 + 0.3 * gFbm(p * 1.7 + hs * 9.0, fw * 1.7));
    c *= 0.9 + 0.2 * n1;
  } else if (style == 5) {
    c = tint * (0.75 + 0.35 * n2) * (0.9 + 0.2 * hs);
    c *= 0.88 + 0.24 * n1;
    // Rust and oil stains on the dock concrete.
    c = mix(c, vec3(0.06, 0.055, 0.05), smoothstep(0.62, 0.8, gFbm(p * 0.25 + 4.0, fw * 0.25)) * 0.6);
  } else {
    c = tint * (0.86 + 0.24 * hs) * (0.92 + 0.16 * n1);
  }
  // Grime: big stains, darker towards the joints, chewing gum.
  c *= 0.8 + 0.3 * n2;
  c *= 1.0 - 0.18 * soft;
  c = mix(c, jc, joint * (style == 1 ? 0.8 : 0.85));
  float fa = 1.0 - smoothstep(0.01, 0.03, fw);
  vec2 gp = p * 4.0;
  vec2 gid = floor(gp);
  vec2 gh = gHash2(gid + 5.0);
  float gum = (1.0 - smoothstep(0.03, 0.05, length(fract(gp) - 0.2 - 0.6 * gh))) * step(gHash(gid + 3.0), 0.05) * fa;
  c = mix(c, vec3(0.06, 0.06, 0.06), gum * 0.8);
  // Grime creeping out from the building line and the kerb.
  if (style != 4) {
    c *= mix(1.0, 0.75, smoothstep(3.0, 4.6, across + (n2 - 0.5) * 1.5) * step(across, 12.0));
    c *= mix(1.0, 0.55, smoothstep(4.5, 4.95, across) * step(across, 5.6));
    c *= mix(0.7, 1.0, smoothstep(0.3, 0.7, across + (n1 - 0.5) * 0.1));
  }
  float lidM = 0.0;
  float crk = 0.0;
  if (style != 1 && style != 5 && fw < 0.08) {
    // Cracked slabs: one straight-ish break across.
    if (hs2.y < 0.1) {
      vec2 fn = f / cs - 0.5;
      float ang = hs * 6.283;
      float d = dot(fn, vec2(cos(ang), sin(ang))) * cs.x + (gNoise(p * 9.0) - 0.5) * 0.03;
      crk = gBand(d, 0.0025, fw) * (1.0 - smoothstep(0.02, 0.05, fw));
      c *= 1.0 - 0.6 * crk;
    }
    // Utility lids (water meters, cable pits) on the odd slab.
    if (hs > 0.965 && across > 0.6) {
      vec2 lc = f - cs * 0.5;
      float lsz = 0.22 + 0.12 * hs2.x;
      float ld = max(abs(lc.x), abs(lc.y)) - lsz;
      lidM = (1.0 - smoothstep(-0.5 * fw, 0.5 * fw, ld)) * (1.0 - smoothstep(0.04, 0.08, fw));
      float frame = gBand(ld + 0.02, 0.02, fw);
      vec3 lidC = hs2.x < 0.5 ? vec3(0.07, 0.065, 0.06) * (0.8 + 0.4 * n1) * (1.0 + 0.4 * gStripes(lc.x + lc.y, 0.05, 0.5, fw)) : tint * 0.75 * (0.9 + 0.2 * n1);
      c = mix(c, lidC, lidM);
      c = mix(c, vec3(0.05), frame * 0.8 * (1.0 - smoothstep(0.04, 0.08, fw)));
      s.metal = lidM * (hs2.x < 0.5 ? 0.4 : 0.0);
    }
  }
  s.col = c;
  s.rough = mix(0.82, 0.9, hs) - 0.15 * gum - 0.3 * lidM * step(hs2.x, 0.5);
  if (style == 1) s.rough = 0.8;
  float tiltAmt = style == 1 ? 0.05 : (style == 5 ? 0.008 : 0.025);
  s.tilt = (hs2 - 0.5) * tiltAmt;
  s.h = -0.012 * soft - 0.006 * joint + (n1 - 0.5) * 0.0016 - 0.008 * crk - 0.003 * lidM;
  s.pud = hs * 0.16 + 0.05 * soft;
  // Rain: concrete darkens less than asphalt; bricks a lot.
  s.col *= mix(1.0, style == 1 ? 0.55 : 0.62, uWet);
  s.rough = mix(s.rough, 0.34, uWet * 0.8);
  return s;
}

// ---- Grass, sand, dirt -----------------------------------------------------
GSurf gGrass(vec2 p, float fw, float dry) {
  GSurf s;
  s.metal = 0.0; s.tilt = vec2(0.0); s.pud = 0.0;
  float n1 = gFbm(p * 0.09, fw * 0.09);
  float n2 = gNoiseAA(p * 1.3, fw * 1.3);
  float n3 = gNoiseAA(p * 6.0, fw * 6.0);
  float n4 = gNoiseAA(p * 21.0, fw * 21.0);
  float n5 = gNoiseAA(p * 55.0, fw * 55.0);
  vec3 green = mix(vec3(0.04, 0.085, 0.018), vec3(0.1, 0.15, 0.035), n1);
  green = mix(green, vec3(0.15, 0.14, 0.055), smoothstep(0.62, 0.85, n2) * 0.55);
  vec3 dryc = mix(vec3(0.24, 0.2, 0.095), vec3(0.15, 0.14, 0.07), n1);
  dryc = mix(dryc, vec3(0.08, 0.1, 0.04), smoothstep(0.6, 0.8, n2) * 0.7);
  vec3 c = mix(green, dryc, dry);
  // Mowing stripes in the city lawns.
  c *= 1.0 + 0.07 * (1.0 - dry) * (gStripes(p.x + 0.3 * p.y, 2.5, 0.5, fw) * 2.0 - 1.0);
  c *= 0.72 + 0.56 * n3;
  c *= 0.8 + 0.4 * n4;
  c *= 0.85 + 0.3 * n5;
  // Bare patches and clover.
  float bare = smoothstep(0.72, 0.85, gFbm(p * 0.4 + 3.0, fw * 0.4));
  c = mix(c, vec3(0.13, 0.1, 0.07), bare * 0.6);
  s.col = c * mix(1.0, 0.8, uWet);
  s.rough = mix(0.95, 0.75, uWet);
  s.h = (n3 - 0.5) * 0.02 + (n4 - 0.5) * 0.01 + (n5 - 0.5) * 0.004;
  return s;
}

GSurf gSand(vec2 p, vec3 baseMap, float fw) {
  GSurf s;
  s.metal = 0.0; s.tilt = vec2(0.0); s.pud = 0.0;
  bool beach = p.x > uGBeach.x - 1.0;
  float n1 = gFbm(p * 0.15, fw * 0.15);
  float n4 = gNoiseAA(p * 40.0, fw * 40.0);
  vec3 c;
  if (beach) {
    float shore = smoothstep(uGBeach.y - 14.0, uGBeach.y - 4.0, p.x);
    c = mix(vec3(0.46, 0.38, 0.24), vec3(0.24, 0.2, 0.13), shore) * (0.88 + 0.24 * n1);
    float warp = gFbm(p * 0.07, fw * 0.07);
    float ph = dot(p, vec2(0.92, 0.39)) * 4.5 + warp * 14.0;
    float rip = mix(sin(ph) * 0.5 + 0.5, 0.5, smoothstep(0.05, 0.15, fw));
    rip = pow(rip, 1.7);
    // Trampled dry sand above the tide line: ripples only survive near the water.
    float trampled = gFbm(p * 0.6 + 2.0, fw * 0.6);
    rip = mix(rip, trampled, 0.55 * (1.0 - shore));
    c *= 0.92 + 0.12 * rip;
    c *= 0.85 + 0.3 * n4;
    // Shells and pebbles.
    vec2 sp = p * 6.0;
    float sh = step(gHash(floor(sp)), 0.03) * (1.0 - smoothstep(0.04, 0.09, length(fract(sp) - 0.5))) * (1.0 - smoothstep(0.01, 0.03, fw));
    c = mix(c, vec3(0.7, 0.66, 0.6), sh);
    s.h = rip * 0.012 * (1.0 - shore) + (n4 - 0.5) * 0.002;
    s.rough = mix(0.95, 0.5, shore);
  } else {
    // Gravel paths and dirt.
    c = baseMap * 0.55 * (0.8 + 0.4 * n1);
    vec2 gp = p * 18.0;
    vec2 cl = gCell(gp);
    float peb = smoothstep(0.0, 0.25, cl.x);
    float fa = 1.0 - smoothstep(0.015, 0.04, fw);
    c *= mix(1.0, (0.65 + 0.6 * cl.y) * (0.75 + 0.25 * peb), fa);
    s.h = peb * 0.006 * fa;
    s.rough = 0.92;
  }
  s.col = c * mix(1.0, 0.65, uWet);
  s.rough = mix(s.rough, 0.45, uWet * 0.7);
  return s;
}

GSurf gGround(vec3 baseMap, float fw) {
  vec2 wp = vGPos.xz;
  vec4 m = texture2D(uGMask, gUv(wp));
  int ix = gRoadIdx(wp.x, 0);
  int iz = gRoadIdx(wp.y, 1);
  vec4 RX = texelFetch(uGRoads, ivec2(ix, 0), 0);
  vec4 RZ = texelFetch(uGRoads, ivec2(iz, 1), 0);
  vec2 q = vec2(abs(wp.x - RX.x) - RX.y * 0.5, abs(wp.y - RZ.x) - RZ.y * 0.5);
  vec2 anchor = (q.x < 0.0 && q.y >= 0.0) ? vec2(RX.x, wp.y) : ((q.y < 0.0 && q.x >= 0.0) ? vec2(wp.x, RZ.x) : vec2(RX.x, RZ.x));
  float open = step(0.5, texture2D(uGMask, gUv(anchor)).r);
  bool inCity = wp.x > uGCity.x && wp.x < uGBeach.x && wp.y > uGCity.z && wp.y < uGCity.w;
  if (!inCity) open = 0.0;

  // Parallax kerb: where would the view ray meet a pavement raised by H?
  float H = 0.15 * open;
  float camH = cameraPosition.y - vGPos.y;
  float hk = camH > H + 0.25 ? H / camH : 0.0;
  if (hk == 0.0) H = 0.0;
  vec2 wpR = wp + (cameraPosition.xz - wp) * hk;
  float sd0 = gSd(wp, RX, RZ);
  float sdR = gSd(wpR, RX, RZ);
  float fwR = fw * (1.0 - hk);
  float wRaised = open > 0.5 ? smoothstep(-0.5 * fwR, 0.5 * fwR, sdR) : 1.0;
  float wRoad = open > 0.5 ? (1.0 - wRaised) * (1.0 - smoothstep(-0.5 * fw, 0.5 * fw, sd0)) : 0.0;
  float wFace = clamp(1.0 - wRaised - wRoad, 0.0, 1.0);

  GSurf s;
  s.col = vec3(0.0); s.rough = 0.0; s.metal = 0.0; s.h = 0.0; s.tilt = vec2(0.0); s.pud = 0.0;
  vec2 nIn = gSdDir(wp, RX, RZ);

  if (wRoad > 0.001) gAdd(s, gRoad(wp, RX, RZ, q, sd0, fw), wRoad);

  if (wFace > 0.001) {
    // Kerb face, ray-traced: y is the height where the view ray crosses the kerb line.
    float y = clamp(sd0 * H / max(sd0 - sdR, 1e-4), 0.0, H);
    vec2 qk = vec2(abs(wp.x - RX.x) - RX.y * 0.5, abs(wp.y - RZ.x) - RZ.y * 0.5);
    float along = qk.x < qk.y ? wp.y : wp.x;
    GSurf f;
    f.metal = 0.0; f.tilt = vec2(0.0); f.pud = 0.0; f.h = 0.0;
    vec3 c = gGranite(vec2(along, y * 3.0), fw) * 0.9;
    c *= mix(0.3, 1.0, smoothstep(0.0, 0.09, y));
    c = mix(c, c * 1.45, smoothstep(H - 0.025, H - 0.006, y));
    c *= 1.0 - 0.7 * gJoints(along, 1.0, 0.008, fw);
    f.col = c * mix(1.0, 0.6, uWet);
    f.rough = mix(0.72, 0.35, uWet);
    gAdd(s, f, wFace);
  }

  if (wRaised > 0.001) {
    vec2 p = wpR;
    vec2 qP = vec2(abs(p.x - RX.x) - RX.y * 0.5, abs(p.y - RZ.x) - RZ.y * 0.5);
    bool inBand = qP.x < 0.0 || qP.y < 0.0;
    float across = min(qP.x, qP.y);
    float along = qP.x < qP.y ? p.y : p.x;
    int bx = clamp(p.x > RX.x ? ix : ix - 1, 0, int(uGN.y) - 1);
    int bz = clamp(p.y > RZ.x ? iz : iz - 1, 0, int(uGN.y) - 1);
    vec4 blk = texelFetch(uGBlocks, ivec2(bx, bz), 0);
    int style = inBand ? 4 : int(blk.a * 255.0 + 0.5);
    vec3 tint = inBand ? baseMap * 0.62 : blk.rgb;
    if (!inCity) { style = 0; tint = vec3(0.3); }
    float nE = gNoise(wp * 1.1) * 0.65 + gNoise(wp * 4.3) * 0.35;
    float wG = smoothstep(0.42, 0.58, m.b + (nE - 0.5) * 0.4);
    float paved = m.r + m.g;
    float wP = (1.0 - wG) * smoothstep(0.3, 0.6, paved + (nE - 0.5) * 0.2);
    float kerbTop = 0.0;
    if (open > 0.5 && !inBand) {
      kerbTop = (1.0 - smoothstep(0.3 - 0.5 * fw, 0.3 + 0.5 * fw, sdR)) ;
      // Palm Crest: a lawn parkway between kerb and walk, lawns behind it.
      if (style == 3) {
        float e = (gNoise(p * 3.0) - 0.5) * 0.08;
        float lawn = gBand(across - 1.05 + e, 0.75, fw) + smoothstep(3.4 - 0.5 * fw, 3.4 + 0.5 * fw, across + e);
        lawn *= 1.0 - kerbTop;
        float moved = wP * clamp(lawn, 0.0, 1.0);
        wP -= moved;
        wG += moved;
      }
      kerbTop *= wP;
      wP -= kerbTop;
    }
    float wS = clamp(1.0 - wG - wP - kerbTop, 0.0, 1.0);
    if (wP > 0.001) {
      int st = style == 3 ? 0 : style;
      GSurf pv = gPave(p, inBand ? p.x : across, inBand ? p.y : along, vec2(float(bx), float(bz)), st, style == 3 ? tint * 1.05 : tint, fw);
      if (style == 3 && !inBand) pv.col = mix(pv.col, pv.col * 0.9, gJoints(along, 1.5, 0.006, fw));
      gAdd(s, pv, wP * wRaised);
    }
    if (kerbTop > 0.001) {
      GSurf k;
      k.metal = 0.0; k.pud = 0.0;
      vec3 c = gGranite(vec2(along, across * 2.0), fw);
      c *= 1.0 - 0.7 * gJoints(along, 1.0, 0.008, fw);
      c *= 1.0 - 0.5 * gBand(across - 0.3, 0.008, fw);
      k.col = c * mix(1.0, 0.6, uWet);
      k.rough = mix(0.7, 0.33, uWet);
      // Rounded arris on the road side.
      float bev = 1.0 - smoothstep(0.0, 0.035, sdR);
      k.tilt = gSdDir(p, RX, RZ) * bev * 2.5;
      k.h = -0.003 * gJoints(along, 1.0, 0.008, fw);
      gAdd(s, k, kerbTop * wRaised);
    }
    if (wG > 0.001) {
      float outside = max(max(uGCity.x - wp.x, wp.x - uGBeach.x), max(uGCity.z - wp.y, wp.y - uGCity.w));
      float dry = smoothstep(-10.0, 30.0, outside + (gFbm(wp * 0.02, fw * 0.02) - 0.5) * 60.0);
      gAdd(s, gGrass(wp, fw, dry), wG * wRaised);
    }
    if (wS > 0.001) gAdd(s, gSand(wp, baseMap, fw), wS * wRaised);
  }

  // Puddles in the dips once it has rained a while.
  float wet = uWet;
  if (wet > 0.01) {
    float field = gFbm(wp * 0.16 + 3.7, fw * 0.16) + s.pud;
    float pud = smoothstep(0.58, 0.65, field) * smoothstep(0.25, 0.75, wet) * (1.0 - wFace);
    s.col *= mix(1.0, 0.45, pud);
    s.rough = mix(s.rough, 0.16, pud);
    s.h *= 1.0 - pud;
    s.tilt *= 1.0 - pud;
    // Rain rings.
    vec2 rp = wp * 2.2;
    vec2 rc = floor(rp);
    vec2 rh = gHash2(rc);
    float rt = fract(uGTime * 0.9 + rh.x);
    float rd = length(fract(rp) - 0.25 - 0.5 * rh);
    float ringH = sin((rd - rt * 0.45) * 60.0) * (1.0 - rt) * smoothstep(0.45, 0.0, abs(rd - rt * 0.45)) * 0.0015;
    s.h += ringH * pud * (1.0 - smoothstep(0.01, 0.03, fw));
    s.pud = pud;
  } else s.pud = 0.0;
  s.metal = clamp(s.metal, 0.0, 1.0);
  s.rough = clamp(s.rough, 0.16, 1.0);
  // The kerb face is vertical: stash its weight and direction in tilt-free fields.
  gFaceW = wFace;
  gFaceN = normalize(vec3(-nIn.x, 0.12, -nIn.y));
  return s;
}
`;

/** Prepend globals that gGround writes (the face weight/normal) before the functions. */
const GLSL_HEAD = 'float gFaceW = 0.0;\nvec3 gFaceN = vec3(0.0, 1.0, 0.0);\n';

export function groundMaterialHD(
  city: City,
  map: THREE.Texture,
  mask: THREE.Texture,
  ext: { minX: number; maxX: number; minZ: number; maxZ: number },
  paving: Record<DistrictId, number>,
): { material: THREE.MeshStandardMaterial; uniforms: GroundUniforms; lamps: GroundLamps; lampUniforms: WaterLampUniforms } {
  const W = ext.maxX - ext.minX;
  const D = ext.maxZ - ext.minZ;
  // Road lookups: nearest road index per ~1 m along each axis; road params (centre, width, lane, avenue).
  const idx = new Uint8Array(IDX_N * 2 * 4);
  roadLookup(city.roadsX, ext.minX, ext.maxX, IDX_N, idx, 0);
  roadLookup(city.roadsZ, ext.minZ, ext.maxZ, IDX_N, idx, 1);
  const RN = 64;
  const roads = new Float32Array(RN * 2 * 4);
  city.roadsX.forEach((r, i) => roads.set([r.c, r.width, r.lane, r.avenue ? 1 : 0], i * 4));
  city.roadsZ.forEach((r, i) => roads.set([r.c, r.width, r.lane, r.avenue ? 1 : 0], (RN + i) * 4));
  // Blocks: pavement tint (linear) and style.
  const blocks = new Uint8Array(BLOCKS * BLOCKS * 4);
  const tmp = new THREE.Color();
  for (const k of city.blocks) {
    const style = paving[k.district];
    tmp.setHex(DISTRICTS[k.district].mapColor);
    const base = style === 2 ? new THREE.Color(0.3, 0.29, 0.265) : style === 5 ? new THREE.Color(0.26, 0.255, 0.245) : new THREE.Color(0.27, 0.265, 0.255);
    base.lerp(tmp.multiplyScalar(0.35), 0.06);
    const o = (k.bz * BLOCKS + k.bx) * 4;
    blocks[o] = Math.round(Math.min(1, base.r) * 255);
    blocks[o + 1] = Math.round(Math.min(1, base.g) * 255);
    blocks[o + 2] = Math.round(Math.min(1, base.b) * 255);
    blocks[o + 3] = style;
  }
  const cr = city.roadsX[CABLE_CAR_ROAD];
  // Street lamps: a grid of cells, each listing the nearest LAMP_K bulbs (x, y, z, intensity).
  const GX = Math.ceil(W / LAMP_CELL);
  const GZ = Math.ceil(D / LAMP_CELL);
  const lampData = new Float32Array(GX * LAMP_K * GZ * 4);
  const cells: { d: number; prop: number; x: number; y: number; z: number }[][] = Array.from({ length: GX * GZ }, () => []);
  const reach = LAMP_R + LAMP_CELL * 0.75;
  for (const { x, y, z, prop } of lampHeads(city)) {
    const c0 = Math.max(0, Math.floor((x - reach - ext.minX) / LAMP_CELL));
    const c1 = Math.min(GX - 1, Math.floor((x + reach - ext.minX) / LAMP_CELL));
    const r0 = Math.max(0, Math.floor((z - reach - ext.minZ) / LAMP_CELL));
    const r1 = Math.min(GZ - 1, Math.floor((z + reach - ext.minZ) / LAMP_CELL));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const cx = ext.minX + (c + 0.5) * LAMP_CELL;
        const cz = ext.minZ + (r + 0.5) * LAMP_CELL;
        const d = Math.hypot(x - cx, z - cz);
        if (d < reach) cells[r * GX + c].push({ d, prop, x, y, z });
      }
    }
  }
  const slots = new Map<number, number[]>();
  cells.forEach((list, ci) => {
    list.sort((a, b) => a.d - b.d);
    const r = Math.floor(ci / GX);
    const c = ci % GX;
    list.slice(0, LAMP_K).forEach((l, k) => {
      const o = (r * GX * LAMP_K + c * LAMP_K + k) * 4;
      lampData.set([l.x, l.y, l.z, LAMP_I], o);
      const s = slots.get(l.prop) ?? [];
      s.push(o);
      slots.set(l.prop, s);
    });
  });
  const lampTex = dataTex(lampData, GX * LAMP_K, GZ);
  const off = new Set<number>();
  const lamps: GroundLamps = {
    setLamp(prop: number, on: boolean) {
      const s = slots.get(prop);
      if (!s || on === !off.has(prop)) return;
      if (on) off.delete(prop);
      else off.add(prop);
      for (const o of s) lampData[o + 3] = on ? LAMP_I : 0;
      lampTex.needsUpdate = true;
    },
    isOff: (prop: number) => off.has(prop),
    offList: () => [...off],
  };
  const uniforms = {
    uWet: { value: 0 },
    uGTime: { value: 0 },
    uGNight: { value: 0 },
  };
  const all: Record<string, { value: unknown }> = {
    ...uniforms,
    uGMask: { value: mask },
    uGRoadIdx: { value: dataTex(idx, IDX_N, 2) },
    uGRoads: { value: dataTex(roads, RN, 2) },
    uGBlocks: { value: dataTex(blocks, BLOCKS, BLOCKS) },
    uGExt: { value: new THREE.Vector4(ext.minX, ext.minZ, 1 / W, 1 / D) },
    uGCity: { value: new THREE.Vector4(city.bounds.minX, city.bounds.maxX, city.bounds.minZ, city.bounds.maxZ) },
    uGBeach: { value: new THREE.Vector4(city.beach.minX, city.beach.maxX, 0, 0) },
    uGCable: { value: new THREE.Vector4(cr.c, cr.lane, city.roadsZ[CORE_Z].c, city.roadsZ[CORE_Z + CORE].c) },
    uGN: { value: new THREE.Vector2(IDX_N, BLOCKS) },
    uGLamps: { value: lampTex },
    uGLampGrid: { value: new THREE.Vector4(ext.minX, ext.minZ, 1 / LAMP_CELL, 0) },
    uGLampN: { value: new THREE.Vector2(GX, GZ) },
  };
  const material = new THREE.MeshStandardMaterial({ map, roughness: 0.9, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, all);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvGPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = withoutPointLights(shader.fragmentShader)
      .replace('#include <common>', `#include <common>\n${GLSL_HEAD}${GLSL_COMMON}`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float gFw = max(max(fwidth(vGPos.x), fwidth(vGPos.z)), 1e-4);
        GSurf gS = gGround(diffuseColor.rgb, gFw);
        diffuseColor.rgb = gS.col;`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = gS.rough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = gS.metal;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec2 gdH = vec2(dFdx(gS.h), dFdy(gS.h));
          vec3 gTv = (viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz;
          vec3 gBv = (viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz;
          normal = normalize(normal - gS.tilt.x * gTv - gS.tilt.y * gBv);
          normal = gPerturb(-vViewPosition, normal, gdH, faceDirection);
          vec3 gFv = normalize((viewMatrix * vec4(gFaceN, 0.0)).xyz);
          normal = normalize(mix(normal, gFv, gFaceW));
        }`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        if (uGNight > 0.01) {
          ivec2 gCellI = clamp(ivec2(floor((vGPos.xz - uGLampGrid.xy) * uGLampGrid.z)), ivec2(0), ivec2(uGLampN) - 1);
          for (int k = 0; k < ${LAMP_K}; k++) {
            vec4 L = texelFetch(uGLamps, ivec2(gCellI.x * ${LAMP_K} + k, gCellI.y), 0);
            if (L.w <= 0.0) continue;
            vec3 lw = L.xyz - vGPos;
            float d2 = dot(lw, lw);
            if (d2 > ${(LAMP_R * LAMP_R).toFixed(1)}) continue;
            vec3 ln = lw * inversesqrt(d2);
            // Street optics throw most light down and along the road: pools under each lamp, darker
            // stretches between (the falloff alone, with lamps both sides, lights the street evenly).
            float cone = smoothstep(0.12, 0.55, ln.y) * pow(ln.y, 2.2);
            float win = 1.0 - d2 / ${(LAMP_R * LAMP_R).toFixed(1)};
            win *= win;
            vec3 lv = normalize((viewMatrix * vec4(ln, 0.0)).xyz);
            float NoL = saturate(dot(normal, lv));
            vec3 irr = vec3(1.0, 0.68, 0.38) * (L.w * uGNight * cone * win * NoL / max(d2, 1.0));
            reflectedLight.directDiffuse += irr * BRDF_Lambert(material.diffuseContribution);
            reflectedLight.directSpecular += irr * BRDF_GGX(lv, geometryViewDir, normal, material);
          }
        }`,
      )
      .replace(
        '#include <lights_fragment_maps>',
        `#include <lights_fragment_maps>
        #ifdef USE_ENVMAP
          // Puddles mirror the sky, but in a street most of what they see is buildings: no boost.
          // Low reflected rays see the walls across the street, not open sky.
          vec3 gRW = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
          float gCanyon = mix(0.42, 1.0, smoothstep(0.12, 0.7, gRW.y));
          radiance *= (1.0 + gS.pud * 0.4 + uWet * 0.15) * mix(1.0, gCanyon, max(gS.pud, uWet * 0.7));
        #endif`,
      );
  };
  material.customProgramCacheKey = () => 'groundHD';
  return { material, uniforms, lamps, lampUniforms: { uGLamps: all.uGLamps as WaterLampUniforms['uGLamps'], uGLampGrid: all.uGLampGrid as WaterLampUniforms['uGLampGrid'], uGLampN: all.uGLampN as WaterLampUniforms['uGLampN'] } };
}
