/**
 * Building surfaces: the material for every wall, lintel and roof of the hollow
 * buildings (instanced unit boxes, see BoxBatch in cityMesh.ts).
 *
 * High/Low: a cheap procedural window grid. Ultra: a per-building facade shader:
 *  - a material per style (brick bond with mortar, ashlar stone, stucco, clapboard
 *    siding, glass curtain wall, precast office panels, industrial brick, murals),
 *  - per-building window layouts (sash windows, casements, ribbon windows, steel
 *    factory windows, arched heads) laid out from the building's own corners,
 *  - recessed glass with parallax reveals, sills, lintels, casings, glazing bars,
 *  - interior mapping: a fake 3D room behind every window (walls, floor, ceiling,
 *    furniture, curtains and blinds), lit by daylight or its own lamps at night,
 *  - glass as a real dielectric (Fresnel), reflecting the sky and a fake street
 *    canyon (the buildings across the road, with their own lit windows at night),
 *  - weathering (grime at the pavement, streaks under sills and from the parapet,
 *    patchy tone) and roofs (tar, gravel, membrane, coping).
 * Fine detail is box-filtered with screen-space derivatives and fades with
 * distance, so nothing shimmers. Render-only: nothing here touches the simulation.
 */
import * as THREE from 'three';
import type { Building } from '../world/city';
import { CEILING } from '../world/interiors';

/** Facade material classes (aInfo.x). */
export const FACADE = { brick: 0, stone: 1, stucco: 2, siding: 3, curtain: 4, office: 5, industrial: 6, mural: 7 } as const;

const SIDES = { 'x-': 0, 'x+': 1, 'z-': 2, 'z+': 3 } as const;

function hash1(n: number): number {
  const s = Math.sin(n * 12.9898 + 4.1414) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Per-instance facade info for a building: [class, seed, height, front side (+4: homes and offices get
 * ground-floor windows on the street side; shops keep that wall for their shopfront)].
 */
export function facadeInfo(b: Building, index: number): [number, number, number, number] {
  const seed = hash1(index + 0.5);
  const c = new THREE.Color(b.color);
  const lum = c.r * 0.3 + c.g * 0.59 + c.b * 0.11; // linear
  let cls: number;
  switch (b.style) {
    case 'terrace': cls = lum > 0.3 ? FACADE.stone : FACADE.brick; break;
    case 'canalhouse': cls = FACADE.brick; break;
    case 'warehouse': cls = FACADE.industrial; break;
    case 'victorian': cls = FACADE.siding; break;
    case 'tower': cls = seed < 0.55 ? FACADE.curtain : FACADE.office; break;
    case 'mural': cls = FACADE.mural; break;
    case 'clocktower':
    case 'cityhall':
    case 'courthouse':
    case 'pyramid': cls = FACADE.stone; break;
    case 'station': cls = FACADE.brick; break;
    case 'mall':
    case 'hospital': cls = FACADE.office; break;
    default: cls = FACADE.stucco;
  }
  const homeFront = b.interior === 'apartment' || b.interior === 'office';
  return [cls, seed, b.height, SIDES[b.door.side] + (homeFront ? 4 : 0) + gritOf(b) * 8];
}

/**
 * How worn and lived-in a district looks, 0..3: Palm Crest is spotless (no tags, no fly-posters), the
 * Financial District and the smart neighbourhoods are kept up, the docks and Mission Flats are rough.
 */
export function gritOf(b: Building): number {
  switch (b.district) {
    case 'palmcrest': return 0;
    case 'downtown':
    case 'heights':
    case 'canals': return 1;
    case 'harbor':
    case 'coral': return 3;
    default: return 2;
  }
}

/** Time in seconds for the facade shader (TV flicker); advanced by the building-detail culler each frame. */
export const facadeTime = { value: 0 };

// ---------------------------------------------------------------------------
// The shader's window layout, mirrored in float32 JS so building-detail geometry (flower boxes, window AC units,
// laundry lines, dishes) can sit exactly on the sills and beside the frames the shader draws.

const f32 = Math.fround;
const frc = (v: number): number => f32(v - Math.floor(v));
/** Port of the shader's fH (float32 arithmetic). */
export function gH(x: number, y: number): number {
  const px = f32(f32(f32(x) * f32(17.37)) + f32(3.71));
  const py = f32(f32(f32(y) * f32(17.37)) + f32(9.13));
  const k = f32(0.1031);
  let a = frc(f32(px * k));
  let b = frc(f32(py * k));
  let c = a;
  const d = f32(f32(f32(a * f32(b + f32(33.33))) + f32(b * f32(c + f32(33.33)))) + f32(c * f32(a + f32(33.33))));
  a = f32(a + d);
  b = f32(b + d);
  c = f32(c + d);
  return frc(f32(f32(a + b) * c));
}

export interface WinLayout {
  cls: number;
  sd: number;
  winW: number;
  winH: number;
  sill: number;
  /** 0..1, as the shader's `age`. */
  age: number;
  grit: number;
  oldFront: boolean;
}

/** The window size and sill of a building's upper floors (as fLayout), plus its age and grit. */
export function windowLayout(b: Building, index: number): WinLayout {
  const [cls, seed] = facadeInfo(b, index);
  const sd = f32(seed);
  const j2 = gH(f32(sd * f32(37.1)), 8.9);
  let winW = 1.2;
  let winH = 2.0;
  if (cls === 0) { winW = 1.1 + 0.25 * j2; winH = 1.95 + 0.3 * j2; }
  else if (cls === 1) { winW = 1.25 + 0.2 * j2; winH = 2.35; }
  else if (cls === 2) { winW = 1.35 + 0.35 * j2; winH = 1.75; }
  else if (cls === 3) { winW = 0.95; winH = 2.05; }
  else if (cls === 4) { winW = 3.04; winH = 3.34; }
  else if (cls === 5) {
    winW = 2.9; winH = 1.8;
    const tv = gH(f32(sd * f32(13.3)), 77);
    if (tv < 0.33) { winW = 1.55; winH = 2.15; } else if (tv > 0.66) { winW = 3.06; winH = 1.6; }
  } else if (cls === 6) { winW = 2.1 + 0.3 * j2; winH = 2.3; }
  else { winW = 1.3 + 0.2 * j2; winH = 1.7; }
  winW = Math.min(winW, cls === 2 ? 1.5 : 3.04);
  winH = Math.min(winH, 3.34);
  const grit = gritOf(b);
  const tower = cls === 4 || cls === 5;
  const age = Math.max(0, Math.min(1, (tower ? 0.1 : 0.5) + 0.4 * gH(sd, 301) + 0.3 * (grit / 3) - 0.2));
  return { cls, sd, winW, winH, sill: 1.7 - winH * 0.5, age, grit, oldFront: !tower && cls !== 6 && cls !== 3 };
}

/**
 * Where the shader puts one upper-floor window: bay `ci` (world bay index along the face's axis), storey `row`,
 * face 0..3 (x-, x+, z-, z+). Returns the window centre along the axis (world) and its sill height above the
 * first-floor line of that storey.
 */
export function windowAt(L: WinLayout, ci: number, row: number, face: number): { c: number; sill: number; id: number } {
  const sd = L.sd;
  const wid = gH(f32(f32(ci * f32(1.37)) + f32(face * 57)) + f32(sd * 19), f32(f32(row * f32(3.1)) + 1) + f32(sd * 19));
  let jx = 0;
  let js = 0;
  if (L.oldFront) {
    jx = (gH(f32(f32(ci * f32(0.71)) + face), f32(sd * 7)) - 0.5) * 0.17 + (wid - 0.5) * 0.06;
    js = (gH(ci + 3 * face, f32(row + f32(sd * 5))) - 0.5) * 0.09;
  }
  return { c: (ci + 0.5) * 3.1 + jx, sill: L.sill + js, id: wid };
}

const VERT_PARS = `#include <common>
varying vec3 vWPos;
varying vec3 vONormal;
attribute float aBase;
flat varying float vBase;
attribute vec4 aInfo;
flat varying vec4 vInfo;
attribute vec4 aBox;
flat varying vec4 vBox;`;

const VERT_MAIN = `#include <worldpos_vertex>
vBase = aBase;
vInfo = aInfo;
vBox = aBox;
vec4 fwp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  fwp = instanceMatrix * fwp;
#endif
vWPos = (modelMatrix * fwp).xyz;
vONormal = normal;`;

/** Helpers: hashing, value noise, box-filtered pulses, the interior-mapped room. */
// Per-building values are flat: interpolating a constant can wobble in the last bits, and hashing
// that (room lit or not, curtains...) scattered lit windows into salt-and-pepper speckle.
const FRAG_PARS = /* glsl */ `#include <common>
varying vec3 vWPos;
varying vec3 vONormal;
flat varying float vBase;
flat varying vec4 vInfo;
flat varying vec4 vBox;
uniform float uNight;
uniform float uFTime;

float fH(vec2 p) {
  p = p * 17.37 + vec2(3.71, 9.13); // spread small inputs (seeds in 0..1) over many hash cells
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float fN(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fH(i), fH(i + vec2(1.0, 0.0)), f.x), mix(fH(i + vec2(0.0, 1.0)), fH(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fFbm(vec2 p) { return fN(p) * 0.5 + fN(p * 2.07 + 13.7) * 0.3 + fN(p * 4.3 + 7.1) * 0.2; }
// Integral of a periodic pulse that is 1 on [a, b] of each unit period.
float fPI(float x, float a, float b) { return floor(x) * (b - a) + clamp(fract(x), a, b) - a; }
// Box-filtered periodic pulse over a pixel footprint w (no shimmer at any distance).
float fPulse(float x, float a, float b, float w) { w = max(w, 1e-4); return (fPI(x + 0.5 * w, a, b) - fPI(x - 0.5 * w, a, b)) / w; }
// Box-filtered single band [a, b].
float fBand(float x, float a, float b, float w) { w = max(w, 1e-4); return clamp((x - a) / w + 0.5, 0.0, 1.0) - clamp((x - b) / w + 0.5, 0.0, 1.0); }

vec3 fPal(float i) {
  i = mod(floor(i), 7.0);
  if (i < 0.5) return vec3(0.75, 0.16, 0.08);
  if (i < 1.5) return vec3(0.9, 0.55, 0.06);
  if (i < 2.5) return vec3(0.02, 0.32, 0.33);
  if (i < 3.5) return vec3(0.05, 0.1, 0.38);
  if (i < 4.5) return vec3(0.65, 0.18, 0.35);
  if (i < 5.5) return vec3(0.1, 0.38, 0.12);
  return vec3(0.85, 0.8, 0.7);
}

// The colour of a room's lights: warm bulbs mostly, some neutral or cool LED, offices fluorescent.
vec3 fLamp(float kind, float rs) {
  if (kind > 0.5 && kind < 1.5) return vec3(0.9, 0.97, 1.05);
  float r = fH(vec2(rs, 41.0));
  float w = fH(vec2(rs, 43.0));
  return r < 0.5 ? mix(vec3(1.0, 0.52, 0.22), vec3(1.0, 0.7, 0.42), w) : r < 0.78 ? mix(vec3(1.0, 0.78, 0.55), vec3(0.98, 0.88, 0.74), w) : mix(vec3(0.82, 0.9, 1.0), vec3(0.78, 1.0, 0.92), w * 0.5);
}

// How many rooms are lit (0..1). Each building has its own occupancy (some busy, some half empty);
// at night homes are mostly lit, offices go by floor (a cleaner's floor, a late team, a dark floor).
float fOcc(float sd) { return fH(vec2(sd * 3.7, 77.0)); }
float fPLit(float kind, float sd, float row, float night) {
  float occ = fOcc(sd);
  if (kind > 0.5 && kind < 1.5) {
    float floorOn = step(fH(vec2(row + sd * 31.0, 79.0)), mix(0.3, 0.8, occ));
    return mix(0.8, 0.12 + 0.78 * floorOn, night);
  }
  return mix(0.04, mix(0.42, 0.82, occ), night);
}
// The same on average over a facade (far away).
float fPLitAvg(float kind, float sd, float night) {
  float occ = fOcc(sd);
  if (kind > 0.5 && kind < 1.5) return mix(0.8, 0.12 + 0.78 * mix(0.3, 0.8, occ), night);
  return mix(0.04, mix(0.42, 0.82, occ), night);
}

// Interior mapping: a room behind the glass. p = entry point (x across, y up from the floor, z = 0 at the
// glass), d = view ray (z into the room), sz = room size. kind: 0 home, 1 office, 2 industrial.
// Returns the lamp-lit radiance; dayPart = albedo x daylight falloff (scaled by the sky light later).
vec3 fRoom(vec3 p, vec3 d, vec3 sz, float rs, float lit, float kind, float rdet, out vec3 dayPart) {
  vec3 ad = max(abs(d), vec3(1e-4));
  float tx = (d.x > 0.0 ? sz.x - p.x : p.x) / ad.x;
  float ty = (d.y > 0.0 ? sz.y - p.y : p.y) / ad.y;
  float tz = sz.z / ad.z;
  float t = min(min(tx, ty), tz);
  vec3 h = p + d * t;
  float r1 = fH(vec2(rs, 3.1));
  float r2 = fH(vec2(rs, 7.7));
  float r3 = fH(vec2(rs, 11.3));
  vec3 wallC;
  vec3 floorC;
  vec3 ceilC = vec3(0.7, 0.69, 0.66);
  if (kind < 0.5) {
    wallC = r1 < 0.35 ? vec3(0.7, 0.64, 0.54) : r1 < 0.5 ? vec3(0.5, 0.56, 0.58) : r1 < 0.65 ? vec3(0.5, 0.54, 0.4) : r1 < 0.8 ? vec3(0.66, 0.46, 0.34) : r1 < 0.9 ? vec3(0.2, 0.24, 0.3) : vec3(0.74, 0.73, 0.7);
    floorC = r2 < 0.6 ? vec3(0.36, 0.2, 0.1) : r2 < 0.8 ? vec3(0.5, 0.36, 0.22) : vec3(0.28, 0.27, 0.26);
  } else if (kind < 1.5) {
    wallC = r1 < 0.6 ? vec3(0.62, 0.62, 0.6) : vec3(0.42, 0.48, 0.52);
    floorC = vec3(0.14, 0.15, 0.18);
    ceilC = vec3(0.75);
  } else {
    wallC = vec3(0.32, 0.29, 0.26);
    floorC = vec3(0.3, 0.29, 0.27);
    ceilC = vec3(0.16);
  }
  vec3 alb;
  float surf = 0.0; // 0 back, 1 side, 2 floor, 3 ceiling
  if (tz <= tx && tz <= ty) {
    alb = wallC;
    if (kind < 0.5) {
      float px0 = sz.x * (0.15 + 0.4 * r2);
      vec2 pq = h.xy - vec2(px0, 1.35);
      if (pq.x > 0.0 && pq.x < 0.75 && pq.y > 0.0 && pq.y < 0.55) {
        float inner = step(0.05, min(min(pq.x, 0.75 - pq.x), min(pq.y, 0.55 - pq.y)));
        alb = mix(vec3(0.06), vec3(fH(vec2(rs, 1.0)), fH(vec2(rs, 2.0)), fH(vec2(rs, 4.0))) * 0.55, inner);
      }
      float dx0 = r3 < 0.5 ? 0.3 : sz.x - 1.2;
      if (r3 < 0.7 && h.x > dx0 && h.x < dx0 + 0.9 && h.y < 2.05) alb = r3 < 0.35 ? vec3(0.16, 0.09, 0.05) : vec3(0.72, 0.7, 0.66);
      if (r1 > 0.55 && h.x < 1.1 && h.y < 2.1) alb = mix(vec3(0.2, 0.12, 0.06), vec3(0.3, 0.22, 0.16) + 0.2 * fH(floor(h.xy * vec2(25.0, 2.8))), step(0.1, fract(h.y / 0.36))); // bookcase
    } else if (kind < 1.5) {
      if (fract(h.x / 4.5) < 0.22 && h.y < 2.2) alb = vec3(0.22, 0.24, 0.27);
    } else {
      float shelf = max(step(0.88, fract(h.y / 1.3)), step(0.94, fract(h.x / 2.6))) * step(h.y, 3.2);
      alb = mix(alb, vec3(0.3, 0.17, 0.06), shelf);
      alb = mix(alb, vec3(0.38, 0.3, 0.2), step(h.y, 3.0) * step(fract(h.y / 1.3), 0.88) * step(0.5, fH(floor(vec2(h.x / 0.6, h.y / 1.3)) + rs)) * 0.8);
    }
    alb *= h.y < 0.1 ? 0.6 : 1.0;
  } else if (tx <= ty) {
    alb = wallC * 0.82;
    surf = 1.0;
  } else if (d.y < 0.0) {
    alb = floorC;
    surf = 2.0;
    if (kind < 0.5 && r2 < 0.6) alb *= mix(0.97, 0.8 + 0.35 * fH(vec2(floor(h.x / 0.17), floor(h.z / 1.4 + floor(h.x / 0.17) * 0.37))), rdet);
    if (kind < 0.5 && r3 > 0.4 && abs(h.x - sz.x * 0.5) < sz.x * 0.3 && abs(h.z - sz.z * 0.5) < sz.z * 0.25) alb = mix(vec3(0.45, 0.12, 0.08), vec3(0.12, 0.2, 0.35), r3);
  } else {
    alb = ceilC;
    surf = 3.0;
  }
  // Furniture standing in the room, seen as a silhouette card parallel to the glass.
  vec3 P = h;
  float glowF = 0.0;
  float zc = sz.z * (0.42 + 0.22 * r3);
  float tc = zc / ad.z;
  if (tc < t && rdet > 0.0) {
    vec3 q = p + d * tc;
    vec3 fc = vec3(-1.0);
    if (kind < 0.5) {
      float x0 = sz.x * (0.08 + 0.3 * r1);
      float sx = q.x - x0;
      if (sx > 0.0 && sx < 2.1 && q.y < (abs(sx - 1.05) > 0.88 ? 0.62 : 0.86)) fc = mix(fPal(r2 * 7.0 + 2.0), vec3(0.3, 0.28, 0.25), 0.55) * (q.y < 0.45 ? 1.0 : 0.8);
      float lx = q.x - (x0 + 2.5);
      if (abs(lx) < 0.025 && q.y < 1.5) fc = vec3(0.05);
      if (abs(lx) < 0.22 - (q.y - 1.45) * 0.3 && q.y > 1.45 && q.y < 1.78) { fc = vec3(0.85, 0.78, 0.62); glowF = 1.0; }
      vec2 pl = (q.xy - vec2(sz.x - 0.55, 1.05)) * vec2(1.0, 0.75);
      if (r2 > 0.3 && dot(pl, pl) < 0.16 + 0.04 * sin(atan(pl.y, pl.x) * 7.0)) fc = vec3(0.06, 0.14, 0.05);
      if (r2 > 0.3 && abs(q.x - sz.x + 0.55) < 0.2 && q.y < 0.45) fc = vec3(0.35, 0.18, 0.1);
    } else if (kind < 1.5) {
      float dxm = fract(q.x / 1.6);
      if (q.y < 0.74 && q.y > 0.7) fc = vec3(0.5, 0.48, 0.44);
      if (q.y < 0.7 && (dxm < 0.04 || dxm > 0.96)) fc = vec3(0.12);
      if (r2 < 0.5 && q.y < 1.15 && dxm > 0.9) fc = vec3(0.3, 0.32, 0.35);
      if (q.y > 0.8 && q.y < 1.2 && dxm > 0.3 && dxm < 0.6) { fc = vec3(0.03); glowF = 0.4; }
      if (q.y < 0.55 && abs(dxm - 0.45) < 0.12) fc = vec3(0.05);
    } else {
      float cx = floor(q.x / 1.4);
      if (fract(q.x / 1.4) < 0.9 && q.y < 0.9 + 0.9 * fH(vec2(cx, rs))) fc = vec3(0.42, 0.3, 0.17) * (0.7 + 0.5 * fH(vec2(cx, 3.0)));
    }
    // Far away (or at a glancing angle) the furniture blurs into the room.
    if (fc.x >= 0.0) { alb = mix(mix(alb, fc, 0.35), fc, rdet); P = mix(P, q, rdet); surf = rdet > 0.5 ? 4.0 : surf; }
  }
  // Light: daylight from the window falling off into the room, or the room's own lamps.
  bool office = kind > 0.5 && kind < 1.5;
  vec3 lampC = fLamp(kind, rs);
  dayPart = alb * mix(1.3, 0.25, clamp(P.z / sz.z, 0.0, 1.0));
  vec3 L = vec3(sz.x * 0.5, sz.y - 0.25, sz.z * 0.45);
  vec3 dl = P - L;
  float nightI = office ? 0.55 : 0.75 / (1.0 + dot(dl, dl) * 0.35) + 0.08;
  vec3 c = alb * (lampC * nightI * lit + 0.004);
  if (surf > 2.5 && surf < 3.5) {
    if (office) {
      vec2 pq = vec2(fract(h.x / 1.2), fract(h.z / 1.8));
      float panel = step(0.2, pq.x) * step(pq.x, 0.8) * step(0.35, pq.y) * step(pq.y, 0.65);
      c += lit * vec3(0.9, 0.97, 1.05) * 2.2 * mix(0.18, panel, rdet);
    } else {
      vec2 lq = h.xz - L.xz;
      c += lit * lampC * (3.0 * exp(-dot(lq, lq) * 18.0) + 0.35 * exp(-dot(lq, lq) * 0.8));
    }
  }
  if (surf > 3.5 && glowF > 0.0) c += lit * lampC * glowF * (office ? vec3(0.25, 0.4, 0.7) : vec3(1.6));
  return c;
}

struct FLay {
  float cell; float winW; float flH; float sill; float winH; float arch; vec2 panes;
  float rev; float roomK; float depth; vec3 frame; float casing; float kind;
};
FLay fLayout(float cls, float sd) {
  FLay L;
  float j = fH(vec2(sd * 91.7, 2.3));
  float j2 = fH(vec2(sd * 37.1, 8.9));
  L.cell = 2.6; L.winW = 1.2; L.flH = 3.4; L.sill = 0.8; L.winH = 2.0; L.arch = 0.0; L.panes = vec2(2.0, 4.0);
  L.rev = 0.24; L.roomK = 2.0; L.depth = 4.5; L.frame = vec3(0.72, 0.71, 0.68); L.casing = 0.0; L.kind = 0.0;
  if (cls < 0.5) {
    L.cell = 2.2 + j * 0.7; L.winW = 1.1 + 0.25 * j2; L.winH = 1.95 + 0.3 * j2; L.panes = j < 0.5 ? vec2(2.0, 4.0) : vec2(3.0, 4.0);
    L.arch = j2 > 0.75 ? 0.12 : 0.0;
    if (fract(j * 13.0) > 0.75) L.frame = vec3(0.025, 0.04, 0.03);
  } else if (cls < 1.5) {
    L.cell = 2.6 + 0.5 * j; L.winW = 1.25 + 0.2 * j2; L.flH = 3.7; L.sill = 0.65; L.winH = 2.35; L.casing = 0.13; L.rev = 0.3;
  } else if (cls < 2.5) {
    L.cell = 3.0 + 0.9 * j; L.winW = 1.35 + 0.35 * j2; L.flH = 3.3; L.sill = 0.85; L.winH = 1.75; L.panes = vec2(2.0, 2.0);
    L.rev = 0.32; L.casing = j > 0.4 ? 0.1 : 0.0; L.arch = j2 > 0.72 ? 0.45 : 0.0;
    if (fract(j * 7.0) > 0.6) L.frame = vec3(0.07, 0.06, 0.05);
  } else if (cls < 3.5) {
    L.cell = 2.1 + 0.4 * j; L.winW = 0.95; L.flH = 3.3; L.sill = 0.75; L.winH = 2.05; L.panes = vec2(1.0, 2.0); L.casing = 0.15; L.rev = 0.12;
    L.frame = vec3(0.78, 0.77, 0.73);
  } else if (cls < 4.5) {
    L.cell = 3.1; L.winW = 3.04; L.winH = 3.34; L.panes = vec2(j < 0.5 ? 2.0 : 3.0, 1.0);
    L.rev = 0.05; L.roomK = 4.0; L.depth = 9.0; L.frame = vec3(0.2, 0.21, 0.22); L.kind = 1.0;
  } else if (cls < 5.5) {
    L.cell = 3.1; L.winW = 2.9; L.winH = 1.8; L.panes = vec2(2.0, 1.0);
    L.rev = 0.22; L.roomK = 4.0; L.depth = 8.0; L.frame = vec3(0.06, 0.065, 0.07); L.kind = 1.0;
    // Office towers come in three cladding types, so a street of them is not one box repeated.
    float tv = fH(vec2(sd * 13.3, 77.0));
    if (tv < 0.33) {
      // Stone-clad: punched windows in deep reveals.
      L.winW = 1.55; L.winH = 2.15; L.panes = vec2(1.0, 1.0); L.rev = 0.34; L.frame = vec3(0.09, 0.09, 0.095);
    } else if (tv > 0.66) {
      // Ribbon windows between precast spandrel bands.
      L.winW = 3.06; L.winH = 1.6; L.panes = vec2(3.0, 1.0); L.rev = 0.1; L.frame = vec3(0.13, 0.14, 0.15);
    }
  } else if (cls < 6.5) {
    L.cell = 3.1; L.winW = 2.1 + 0.3 * j2; L.winH = 2.3; L.arch = 0.28; L.panes = vec2(4.0, 6.0);
    L.rev = 0.38; L.roomK = 3.0; L.depth = 9.0; L.frame = vec3(0.04, 0.045, 0.05); L.kind = 2.0;
    // Steel sashes: black, factory green, battleship grey or red-oxide primer.
    float fs = fract(j * 5.3);
    if (fs > 0.45) L.frame = fs < 0.68 ? vec3(0.06, 0.1, 0.075) : fs < 0.86 ? vec3(0.16, 0.17, 0.18) : vec3(0.2, 0.08, 0.05);
  } else {
    L.cell = 3.2 + 0.6 * j; L.winW = 1.3 + 0.2 * j2; L.flH = 3.3; L.sill = 0.9; L.winH = 1.7; L.panes = vec2(2.0, 1.0); L.rev = 0.28;
  }
  // Old fronts: every building has its own joinery colour (white, cream, black, green, stained wood, grey, oxblood).
  if (cls < 3.5 || cls > 6.5) {
    float fc = fH(vec2(sd * 7.3, 320.0));
    if (fc < 0.6) L.frame = fc < 0.12 ? vec3(0.6, 0.56, 0.46) : fc < 0.22 ? vec3(0.03, 0.035, 0.035) : fc < 0.31 ? vec3(0.05, 0.11, 0.07)
      : fc < 0.4 ? vec3(0.2, 0.11, 0.05) : fc < 0.47 ? vec3(0.3, 0.31, 0.32) : fc < 0.53 ? vec3(0.22, 0.05, 0.04) : vec3(0.12, 0.17, 0.24);
  }
  // Shared grid: 3.4 m storeys; every window is centred in its storey.
  L.flH = 3.4;
  L.winW = min(L.winW, cls > 1.5 && cls < 2.5 ? 1.5 : 3.04);
  L.winH = min(L.winH, 3.34);
  L.sill = 1.7 - L.winH * 0.5;
  return L;
}

// A hand-style tag in a unit box (t), seeded by th / tc.
float fTag(vec2 t, float th, float tc) {
  float inT = step(0.0, t.x) * step(t.x, 1.0) * step(0.0, t.y) * step(t.y, 1.0);
  float ph = th * 40.0;
  float y1 = 0.5 + 0.22 * sin(t.x * 21.0 + ph) * sin(t.x * 4.7 + ph * 0.3) + 0.12 * sin(t.x * 47.0 + ph);
  float lw = 0.07 + 0.04 * fH(vec2(tc, 83.0));
  float stroke = 1.0 - smoothstep(lw * 0.6, lw, abs(t.y - y1));
  float loops = (1.0 - smoothstep(0.05, 0.1, abs(length(vec2(fract(t.x * 4.0 + ph) - 0.5, (t.y - 0.5) * 1.3)) - 0.32))) * step(0.5, fH(vec2(floor(t.x * 4.0 + ph), 84.0)));
  return clamp(stroke + loops, 0.0, 1.0) * inT * smoothstep(0.0, 0.03, t.x) * smoothstep(1.0, 0.9, t.x);
}
// A throw-up: four fat rounded letters (t in a 2.6 x 1.2 m box); returns the fill, edge = the outline.
float fBubble(vec2 t, float s, out float edge) {
  float d = 1e3;
  for (int k = 0; k < 4; k++) {
    float fk = float(k);
    vec2 c = vec2(0.15 + fk * 0.233, 0.5 + 0.12 * (fH(vec2(s, fk)) - 0.5));
    vec2 q = (t - c) * vec2(2.6, 1.2);
    vec2 hs = vec2(0.17 + 0.07 * fH(vec2(s, fk + 9.0)), 0.3 + 0.06 * fH(vec2(s, fk + 4.0)));
    vec2 dq = abs(q) - hs;
    d = min(d, length(max(dq, 0.0)) + min(max(dq.x, dq.y), 0.0) - 0.08);
  }
  edge = 1.0 - smoothstep(0.035, 0.06, abs(d));
  return 1.0 - smoothstep(-0.01, 0.01, d);
}
// Blocky capital letters for faded painted signs: lf in 0..1 of the letter cell, gs picks the strokes.
float fGlyph(vec2 lf, float gs) {
  if (lf.x < 0.12 || lf.x > 0.88 || lf.y < 0.1 || lf.y > 0.9) return 0.0;
  float g = 0.0;
  if (fract(gs * 3.1) < 0.75) g = max(g, step(lf.x, 0.3));
  if (fract(gs * 5.7) < 0.6) g = max(g, step(0.7, lf.x));
  if (fract(gs * 7.3) < 0.6) g = max(g, step(0.72, lf.y));
  if (fract(gs * 11.9) < 0.45) g = max(g, step(abs(lf.y - 0.5), 0.09));
  if (fract(gs * 13.7) < 0.55) g = max(g, step(lf.y, 0.28));
  if (fract(gs * 17.1) < 0.2) g = max(g, step(abs(lf.x - lf.y), 0.12));
  return g;
}

vec3 fBump(vec3 pos, vec3 n, float h, float fd) {
  vec3 dpx = dFdx(pos);
  vec3 dpy = dFdy(pos);
  float lx = length(dpx);
  float ly = length(dpy);
  vec2 dh = vec2(dFdx(h), dFdy(h));
  if (lx < 1e-6 || ly < 1e-6) return n;
  dh = clamp(dh / vec2(lx, ly), -1.2, 1.2);
  vec3 sx = dpx / lx;
  vec3 sy = dpy / ly;
  vec3 r1 = cross(sy, n);
  vec3 r2 = cross(n, sx);
  float det = dot(sx, r1) * fd;
  vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
  vec3 nn = abs(det) * n - grad;
  return dot(nn, nn) > 1e-12 ? normalize(nn) : n;
}`;

/** The per-pixel facade: material, weathering, windows with reveals and rooms, roofs. */
const FRAG_MAIN = /* glsl */ `#include <emissivemap_fragment>
float winMask = 0.0;
vec3 glassF0 = vec3(0.045);
// Sun visibility from the facade's own relief (window reveals shading the glass): scales direct light only.
float fSunVis = 1.0;
// Faked global illumination: sky visible from this point of wall (street canyon, contact AO at the pavement),
// warm light bounced off the street onto the lower storeys, and a per-pane value so reflections differ.
float fSky = 1.0;
float fBounce = 0.0;
float fPane = 0.5;
// Glass roughness (dirty panes are duller); never below 0.15 or sun glints blow out the half-float buffer.
float glassRough = 0.15;
// Daylit room colour seen through the glass; scaled by the sky light reaching the facade (lights pass).
vec3 dayEmis = vec3(0.0);
{
  float relY = vWPos.y - vBase;
  float cls = vInfo.x;
  float sd = vInfo.y;
  float topY = vInfo.z;
  vec2 bmin = vBox.xy;
  vec2 bmax = vBox.zw;
  // Derivatives up front (uniform control flow).
  vec3 fwp = fwidth(vWPos);
  float wy = fwp.y;
  bool az = abs(vONormal.x) > 0.5;
  float wu = az ? fwp.z : fwp.x;
  float px = length(fwp);
  vec3 sunW = vec3(0.0, 1.0, 0.0);
  #if NUM_DIR_LIGHTS > 0
    sunW = normalize((vec4(directionalLights[0].direction, 0.0) * viewMatrix).xyz);
  #endif
  float hgt = 0.0;
  vec3 nOver = vec3(0.0);
  float nOverK = 0.0;
  vec3 emis = vec3(0.0);
  float rough = 0.88;
  vec3 col = diffuseColor.rgb;
  float tone = 0.9 + 0.2 * fH(vec2(sd * 53.1, 1.7));
  if (vONormal.y > 0.5) {
    // ---- Roof: tar, gravel, pale membrane or green-grey felt; the wall tops are coping.
    vec2 q = vWPos.xz;
    float edge = min(min(q.x - bmin.x, bmax.x - q.x), min(q.y - bmin.y, bmax.y - q.y));
    float rt = fH(vec2(sd * 17.3, 5.1));
    float det = 1.0 - smoothstep(0.02, 0.08, px);
    vec2 rq = q - bmin;
    vec3 rc;
    if (rt < 0.25) {
      // Tar and felt, patched over the years.
      rc = vec3(0.045, 0.045, 0.05);
      vec2 pc = floor(rq / vec2(3.1, 2.3) + fN(rq * 0.2) * 0.8);
      rc *= 0.75 + 0.6 * fH(pc + sd * 13.0);
    } else if (rt < 0.5) {
      // Gravel ballast.
      rc = mix(vec3(0.16, 0.15, 0.14), vec3(0.24, 0.22, 0.2), fH(vec2(sd, 6.0)));
      rc *= mix(1.0, 0.7 + 0.6 * fH(floor(q * 30.0)), det);
    } else if (rt < 0.78) {
      // Pale single-ply membrane in welded strips.
      rc = mix(vec3(0.5, 0.5, 0.48), vec3(0.62, 0.62, 0.6), fH(vec2(sd, 7.0)));
      float sw2 = (bmax.x - bmin.x) > (bmax.y - bmin.y) ? rq.y : rq.x;
      float swd = (bmax.x - bmin.x) > (bmax.y - bmin.y) ? fwp.z : fwp.x;
      rc *= 1.0 - 0.18 * fPulse(sw2 / 1.85, 0.0, 0.03, swd / 1.85);
      rc *= 0.92 + 0.08 * fH(vec2(floor(sw2 / 1.85), sd));
    } else {
      // Concrete pavers on pedestals.
      rc = vec3(0.34, 0.33, 0.31);
      vec2 tc = rq / 0.6;
      float tj = max(fPulse(tc.x, 0.0, 0.03, fwp.x / 0.6), fPulse(tc.y, 0.0, 0.03, fwp.z / 0.6));
      rc *= (0.9 + 0.2 * fH(floor(tc) + sd) * det) * (1.0 - 0.45 * tj);
    }
    rc *= 0.75 + 0.5 * fFbm(q * 0.22 + sd * 40.0);
    // Ponding stains, dirt along the parapet.
    rc *= mix(1.0, 0.62, smoothstep(0.58, 0.75, fN(q * 0.1 + 3.0)));
    rc *= mix(0.7, 1.0, smoothstep(0.6, 2.2, edge));
    vec3 coping = cls > 3.5 && cls < 5.5 ? vec3(0.3, 0.31, 0.32) : mix(col, vec3(0.5, 0.48, 0.44), 0.6);
    col = mix(rc, coping, 1.0 - smoothstep(0.55, 0.62, edge));
    rough = 0.92;
  } else if (abs(vONormal.y) < 0.5) {
    float sgn = az ? sign(vONormal.x) : sign(vONormal.z);
    float plane = az ? (sgn > 0.0 ? bmax.x : bmin.x) : (sgn > 0.0 ? bmax.y : bmin.y);
    if (relY > topY - 0.02) {
      // The parapet cap above the wall top: coping stones (or a metal flashing on towers), dirty underneath.
      float ct2 = fH(vec2(sd, 51.0));
      vec3 copC = cls > 3.5 && cls < 5.5 ? vec3(0.3, 0.31, 0.33) : (cls < 1.5 || (cls > 5.5 && cls < 6.5)) ? vec3(0.5, 0.48, 0.44) : col * 1.25;
      float u2 = az ? vWPos.z : vWPos.x;
      copC *= (0.9 + 0.15 * fN(vec2(u2 * 1.3, sd * 9.0))) * (1.0 - 0.3 * fPulse(u2 / (0.9 + 0.3 * ct2), 0.0, 0.015, (az ? fwp.z : fwp.x) / 0.9));
      col = copC * mix(0.6, 1.0, smoothstep(topY, topY + 0.25, relY));
      rough = 0.85;
    } else if (abs((az ? vWPos.x : vWPos.z) - plane) > 0.06) {
      // Inside walls and the door reveals: painted plaster.
      col = mix(col, vec3(0.7, 0.68, 0.64), 0.7) * (0.95 + 0.05 * fN(vWPos.xz * 2.0 + vWPos.y));
    } else {
      vec3 Tw = az ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
      vec3 Nw = az ? vec3(sgn, 0.0, 0.0) : vec3(0.0, 0.0, sgn);
      float u = az ? vWPos.z - bmin.y : vWPos.x - bmin.x;
      float fw = az ? bmax.y - bmin.y : bmax.x - bmin.x;
      float bdep = az ? bmax.x - bmin.x : bmax.y - bmin.y;
      float face = az ? (sgn > 0.0 ? 1.0 : 0.0) : (sgn > 0.0 ? 3.0 : 2.0);
      float frontSide = mod(vInfo.w, 4.0);
      // District grit (0 Palm Crest .. 3 docks / Mission Flats) and this building's age.
      float grit = floor(vInfo.w / 8.0 + 0.01);
      float gk = grit / 3.0;
      bool frontGF = mod(vInfo.w, 8.0) > 3.5;
      bool isFront = abs(face - frontSide) < 0.5;
      bool isSide = floor(face * 0.5 + 0.01) != floor(frontSide * 0.5 + 0.01);
      vec3 Vw = normalize(vWPos - cameraPosition);
      vec3 rd = vec3(dot(Vw, Tw), Vw.y, -dot(Vw, Nw));
      rd.z = max(rd.z, 0.07);
      rd = normalize(rd);
      float det = 1.0 - smoothstep(0.012, 0.05, max(wu, wy));
      FLay L = fLayout(cls, sd);
      bool brickish = cls < 0.5 || (cls > 5.5 && cls < 6.5);
      bool tower = cls > 3.5 && cls < 5.5;
      bool mural = cls > 6.5 && isSide;
      bool blank = mural || (isSide && cls < 1.5 && fH(vec2(sd, 9.0)) < 0.45);
      vec3 base = col * tone;
      float gfTop = ${CEILING.toFixed(2)};
      bool stuccoGF = cls < 0.5 && fH(vec2(sd, 19.0)) < 0.4;
      float age = clamp((tower ? 0.1 : 0.5) + 0.4 * fH(vec2(sd, 301.0)) + 0.3 * gk - 0.2, 0.0, 1.0);

      // ---- Wall material.
      if (brickish && !(stuccoGF && relY < gfTop)) {
        float cy = relY / 0.075;
        float row = floor(cy);
        float bx = u / 0.225 + mod(row, 2.0) * 0.5;
        float wcy = wy / 0.075;
        float brick = fPulse(cy, 0.13, 1.0, wcy) * fPulse(bx, 0.045, 1.0, wu / 0.225);
        float hb = fH(vec2(floor(bx), row) + sd * 31.0);
        float dB = 1.0 - smoothstep(0.35, 0.9, wcy);
        vec3 bc = base * mix(1.0, 0.76 + 0.45 * hb, dB);
        bc = mix(bc, bc * vec3(0.55, 0.52, 0.56), dB * step(0.92, hb));
        bc *= 0.88 + 0.24 * fN(vec2(u, relY) * 0.7 + sd * 10.0);
        vec3 mortar = mix(vec3(0.34, 0.32, 0.29), base, 0.3);
        // Recessed joints: darker (shadowed) mortar, bricks standing proud with slightly uneven faces.
        mortar *= mix(1.0, 0.7, det);
        col = mix(mortar, bc, brick);
        hgt += brick * (0.014 + 0.004 * hb);
        rough = 0.9;
      } else if (cls < 1.5 || (stuccoGF && relY < gfTop)) {
        float ch = relY < gfTop ? 0.5 : 0.38;
        float cy = relY / ch;
        float row = floor(cy);
        float bx = u / 0.95 + fH(vec2(row, sd));
        float jw = relY < gfTop ? 0.06 : 0.02;
        float blk = fPulse(cy, jw, 1.0, wy / ch) * fPulse(bx, relY < gfTop ? 0.025 : 0.01, 1.0, wu / 0.95);
        float hb = fH(vec2(floor(bx), row) + sd);
        vec3 sb = stuccoGF ? vec3(0.62, 0.58, 0.5) : base;
        col = sb * (0.92 + 0.12 * hb * det) * mix(0.6, 1.0, blk);
        hgt += blk * (relY < gfTop ? 0.025 : 0.01);
        rough = 0.85;
      } else if (cls < 2.5 || cls > 6.5) {
        vec2 sp = vec2(u, relY);
        col = base * (0.88 + 0.2 * fFbm(sp * 0.3 + sd * 7.0));
        float fine = fN(sp * 9.0);
        col *= mix(1.0, 0.94 + 0.12 * fine, det);
        hgt += fine * 0.0025 * det;
        float cr = abs(fN(sp * 0.8 + 41.0) - 0.5);
        float crack = (1.0 - smoothstep(0.0, 0.01, cr)) * step(0.66, fN(sp * 0.2 + 7.0)) * det;
        col *= 1.0 - 0.4 * crack;
        rough = 0.9;
        if (mural) {
          // A painted mural on the blank side wall.
          vec2 m = vec2(u / fw, relY / topY);
          float s1 = fH(vec2(sd, 61.0));
          float s2 = fH(vec2(sd, 62.0));
          float wave = m.y * (3.0 + 3.0 * s1) + 0.6 * sin(m.x * 6.283 * (1.0 + 1.5 * s2) + s1 * 9.0) + 0.3 * sin(m.x * 17.0 + s2 * 4.0);
          vec3 mc = fPal(floor(wave) + s2 * 7.0);
          vec2 cc = (m - vec2(0.3 + 0.4 * s1, 0.55 + 0.25 * s2)) * vec2(fw, topY);
          float rr = length(cc);
          float rad = min(fw, topY) * 0.22;
          mc = mix(mc, fPal(s1 * 7.0 + 3.0), smoothstep(rad + 0.1, rad - 0.1, rr));
          mc = mix(mc, vec3(0.9, 0.85, 0.75), smoothstep(rad * 0.62 + 0.1, rad * 0.62 - 0.1, rr) * step(0.5, s2));
          float stripes = step(0.5, fract((u + relY) / 1.2)) * step(fract(wave), 0.35) * step(0.4, s1);
          mc = mix(mc, mc * 0.55, stripes);
          float paint = fBand(u, 0.7, fw - 0.7, wu) * fBand(relY, 0.9, topY - 1.0, wy);
          paint *= 0.75 + 0.25 * smoothstep(0.3, 0.6, fFbm(vec2(u, relY) * 0.6));
          col = mix(col, mc * (0.9 + 0.1 * fine), paint);
        }
      } else if (cls < 3.5) {
        float by = relY / 0.19;
        float fb = fract(by);
        col = base * mix(0.93, mix(0.8, 1.03, smoothstep(0.0, 0.35, fb)), det);
        col *= 1.0 - 0.35 * (1.0 - fPulse(by, 0.07, 1.0, wy / 0.19));
        hgt += fb * 0.012 * det;
        float cb = 1.0 - fBand(u, 0.17, fw - 0.17, wu);
        col = mix(col, L.frame, cb);
        rough = 0.75;
      } else {
        // Towers: precast or stone panels with fine joints; a dark granite podium.
        vec2 pc = vec2(u / 3.0, relY / 1.9);
        float pj = max(fPulse(pc.x, 0.0, 0.006, wu / 3.0), fPulse(pc.y, 0.0, 0.008, wy / 1.9));
        col = base * (0.9 + 0.14 * fH(floor(pc) + sd) * det) * (1.0 - 0.45 * pj);
        if (cls < 4.5 && relY > gfTop) col = vec3(0.16, 0.17, 0.18);
        if (cls > 4.5 && relY > gfTop) {
          float tv = fH(vec2(sd * 13.3, 77.0));
          float pv = 0.9 + 0.14 * fH(floor(pc) + sd) * det;
          if (tv < 0.33) {
            // Limestone or sandstone panels.
            vec3 st = mix(vec3(0.42, 0.39, 0.34), vec3(0.5, 0.47, 0.42), fH(vec2(sd, 79.0)));
            col = st * pv * (1.0 - 0.4 * pj) * (0.94 + 0.1 * fN(vec2(u, relY) * 1.7 + sd));
          } else if (tv > 0.66) {
            // Precast bands, light or charcoal, with a crisp slab edge at each floor.
            vec3 pcC = step(0.5, fH(vec2(sd, 78.0))) > 0.5 ? vec3(0.4, 0.39, 0.37) : vec3(0.1, 0.105, 0.11);
            col = pcC * pv * (1.0 - 0.3 * fPulse(u / 6.2, 0.0, 0.004, wu / 6.2));
          }
          // Floor-slab edge line on every office tower.
          float slabY = (relY - gfTop - 0.6) / 3.4;
          col *= 1.0 - 0.35 * fPulse(slabY, 0.0, 0.025, wy / 3.4);
          hgt += fPulse(slabY, 0.0, 0.025, wy / 3.4) * 0.02;
        }
        if (relY < gfTop) {
          vec2 gc = vec2(u / 1.2, relY / 0.6);
          float gj = max(fPulse(gc.x, 0.0, 0.01, wu / 1.2), fPulse(gc.y, 0.0, 0.015, wy / 0.6));
          col = mix(vec3(0.035, 0.035, 0.04), vec3(0.2, 0.18, 0.16), fH(vec2(sd, 4.0))) * (0.85 + 0.3 * fN(vec2(u, relY) * 2.5)) * (1.0 - 0.5 * gj);
          rough = 0.32;
        } else rough = 0.8;
      }

      // ---- Weathering: patchy tone, grime at the pavement, streaks from the parapet.
      col *= 0.92 + 0.16 * fFbm(vec2(u, relY) * 0.13 + sd * 3.0);
      float grime = 1.0 - smoothstep(0.0, 1.1 + 0.8 * fN(vec2(u * 0.6, sd * 9.0)), relY);
      col *= 1.0 - 0.35 * grime;
      float topStreak = fN(vec2(u * 2.2, relY * 0.07 + sd * 5.0)) * fN(vec2(u * 0.5, 7.0 + sd)) * smoothstep(topY - 9.0, topY - 0.6, relY);
      col *= 1.0 - 0.35 * topStreak;
      col *= mix(0.85, 1.0, smoothstep(0.0, 1.5, min(u, fw - u)) * 0.5 + 0.5);
      // Sun bleaching: upper storeys fade toward a chalky grey.
      float lumC = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float bleach = smoothstep(2.0, max(topY, 6.0), relY) * 0.2 + 0.08 * fN(vec2(u, relY) * 0.05 + sd * 17.0);
      col = mix(col, vec3(lumC) * vec3(1.03, 1.0, 0.95), bleach) * (1.0 + 0.1 * bleach);
      if (!brickish && !tower) {
        // Patch repairs and repaints in a slightly different paint: crisp-edged rectangles.
        float pcw = 2.6 + 3.0 * fH(vec2(sd, 71.0));
        vec2 pc = vec2(u / pcw, relY / 2.3);
        vec2 pci = floor(pc);
        float pm = step(0.7, fH(pci + sd * 23.0))
          * fBand(fract(pc.x), 0.08 + 0.25 * fH(pci + 3.0), 0.92 - 0.25 * fH(pci + 5.0), wu / pcw)
          * fBand(fract(pc.y), 0.05 + 0.3 * fH(pci + 9.0), 0.8 + 0.2 * fH(pci + 7.0), wy / 2.3);
        col *= 1.0 + (fH(pci + 11.0) - 0.4) * 0.14 * pm;
      }
      // Dirt runs down from the parapet in long irregular streaks.
      float runN = fN(vec2(u * 1.3 + sd * 40.0, 3.0));
      float runLen = 3.0 + 14.0 * fN(vec2(u * 0.4 + sd * 7.0, 9.0));
      float run = smoothstep(0.55, 0.8, runN) * smoothstep(topY - runLen, topY - 0.4, relY) * (tower ? 0.4 : 1.0);
      col *= 1.0 - 0.22 * run * (0.7 + 0.3 * fN(vec2(u * 9.0, relY * 0.3)));
      // Worn corners: the arris is rounded and scuffed lighter, so it catches the light.
      float edgeD = min(u, fw - u);
      float wear = (1.0 - smoothstep(0.0, 0.07, edgeD)) * det;
      col = mix(col, col * 1.18 + 0.015, wear * (0.4 + 0.4 * fN(vec2(relY * 3.0, sd))) * (tower ? 0.3 : 1.0));
      hgt += smoothstep(0.0, 0.07, edgeD) * 0.012 * det;
      // Lower wall: scuffs, splash-back dirt, tags and pasted posters (not on towers or the front of homes).
      if (!tower && relY < 3.2) {
        float splash = (1.0 - smoothstep(0.0, 0.6 + 0.4 * fN(vec2(u * 2.0, sd)), relY)) * (0.6 + 0.4 * fN(vec2(u * 6.0, relY * 6.0)));
        col *= 1.0 - 0.18 * splash;
        float tagP = (cls > 5.5 ? 0.5 : (isFront && !isSide ? 0.12 : 0.3)) * (grit < 0.5 ? 0.0 : grit < 1.5 ? 0.3 : grit < 2.5 ? 0.85 : 1.4);
        // Rough streets: big throw-ups under the tags (tags then go over them).
        float bc0 = floor((u + 2.1) / 6.7);
        if (grit > 1.5 && fH(vec2(bc0, sd * 7.0 + face + 91.0)) < (grit > 2.5 ? 0.4 : 0.16)) {
          vec2 bt = vec2((u + 2.1 - bc0 * 6.7 - 0.5 - 3.2 * fH(vec2(bc0, 92.0) + sd)) / 2.6, (relY - 0.35 - 0.5 * fH(vec2(bc0, 93.0) + sd)) / 1.2);
          float edgeB;
          float inB = step(0.0, bt.x) * step(bt.x, 1.0) * step(0.0, bt.y) * step(bt.y, 1.0);
          float fillB = fBubble(bt, fH(vec2(bc0, 94.0) + sd), edgeB) * inB;
          edgeB *= inB;
          float bs = fH(vec2(bc0, 95.0) + sd);
          vec3 fillC = bs < 0.4 ? vec3(0.62, 0.63, 0.64) : bs < 0.55 ? vec3(0.75, 0.74, 0.7) : bs < 0.7 ? vec3(0.6, 0.18, 0.4) : bs < 0.85 ? vec3(0.3, 0.55, 0.12) : vec3(0.75, 0.55, 0.1);
          float fadeB = (1.0 - smoothstep(0.02, 0.07, wu)) * (0.75 + 0.25 * fN(vec2(u, relY) * 3.0));
          col = mix(col, fillC * (0.9 + 0.15 * fN(vec2(u, relY) * 11.0)), fillB * 0.9 * fadeB);
          col = mix(col, vec3(0.02), edgeB * 0.9 * fadeB);
        }
        float tc = floor(u / 5.5);
        float th = fH(vec2(tc, sd * 13.0 + face));
        if (th < tagP) {
          vec2 t = vec2((u - tc * 5.5 - 0.6 - 2.0 * fH(vec2(tc, 81.0) + sd)) / (1.2 + 1.2 * th), (relY - 0.5 - 0.6 * fH(vec2(tc, 82.0))) / 0.7);
          float tag = fTag(t, th, tc);
          // A second, older tag half buffed out under it.
          if (grit > 1.5) {
            vec2 t2 = vec2(t.x * 1.3 - 0.25, t.y * 1.1 + 0.3);
            col = mix(col, vec3(0.08, 0.1, 0.2) + 0.2 * fH(vec2(tc, 96.0)), fTag(t2, fract(th * 7.0), tc + 3.0) * 0.45 * (1.0 - smoothstep(0.02, 0.06, wu)));
          }
          float tcs = fH(vec2(tc, 85.0) + sd);
          vec3 tagC = tcs < 0.45 ? vec3(0.025) : tcs < 0.7 ? vec3(0.45, 0.46, 0.48) : tcs < 0.85 ? vec3(0.32, 0.05, 0.04) : vec3(0.05, 0.1, 0.28);
          col = mix(col, tagC, tag * 0.85 * (1.0 - smoothstep(0.02, 0.06, wu)));
        } else if (th > 1.0 - tagP * 0.5) {
          // A cluster of paste-up posters, layered and peeling.
          float pu = u - tc * 5.5 - 1.0 - 2.5 * fH(vec2(tc, 86.0) + sd);
          float pi = floor(pu / 0.62);
          vec2 pl = vec2(pu - pi * 0.62, relY - 0.95 - 0.08 * fH(vec2(pi, 87.0)));
          float on = step(0.0, pu) * step(pi, 1.0 + 2.0 * th) * fBand(pl.x, 0.02, 0.6, wu) * fBand(pl.y, 0.0, 0.85, wy);
          float ps = fH(vec2(pi + tc * 7.0, 88.0) + sd);
          vec3 pcol = mix(vec3(0.62, 0.6, 0.55), fPal(ps * 7.0) * 0.6 + 0.05, step(0.3, ps));
          float blockP = fBand(pl.y, 0.45 + 0.1 * ps, 0.75, wy) * fBand(pl.x, 0.08, 0.54, wu);
          pcol = mix(pcol, vec3(0.06), blockP * step(0.5, fract(ps * 13.0)));
          float torn = step(0.72, fN(pl * 9.0 + ps * 20.0)) * step(pl.y, 0.3 + 0.4 * ps);
          col = mix(col, pcol * (0.85 + 0.15 * fN(pl * 30.0)), on * (1.0 - torn) * 0.92);
        }
      }
      // ---- Age: decades of repainting, patching, rain, damp and things fixed to the wall.
      {
        vec2 wp = vec2(u, relY);
        float fadeK = 1.0 - smoothstep(0.015, 0.06, max(wu, wy));
        // Big soft blotches of tone and hue: re-paints of different ages, sun and rain exposure.
        float bigN = fFbm(wp * 0.045 + sd * 21.0);
        float hueN = fN(wp * 0.07 + sd * 33.0 + 5.0);
        vec3 shift = mix(vec3(1.05, 1.0, 0.92), vec3(0.94, 0.99, 1.05), hueN) * (0.86 + 0.28 * bigN);
        col *= mix(vec3(1.0), shift, (tower ? 0.25 : 0.4) + 0.5 * age);
        // Mid-scale patches a few metres across: touched-up paint, cleaner and dirtier stretches.
        float midN = fFbm(wp * 0.26 + sd * 17.0 + face * 3.0);
        col *= mix(1.0, 0.78 + 0.42 * midN, (tower ? 0.15 : 0.35) + 0.45 * age);
        // Old paint flaking off render in the rough districts, the grey coat (or brick) showing through.
        if ((cls > 1.5 && cls < 2.5 || cls > 6.5) && grit > 1.5) {
          float pn2 = fFbm(wp * vec2(1.1, 1.5) + sd * 29.0 + face);
          float pk = smoothstep(0.72 - 0.08 * age, 0.725 - 0.08 * age, pn2) * age;
          float pe = (smoothstep(0.69 - 0.08 * age, 0.72 - 0.08 * age, pn2) - smoothstep(0.72 - 0.08 * age, 0.735 - 0.08 * age, pn2)) * age;
          vec3 under = fH(vec2(sd, 311.0)) < 0.5 ? vec3(0.42, 0.4, 0.37) : vec3(0.36, 0.2, 0.14);
          col = mix(col, under * (0.85 + 0.3 * fN(wp * 5.0)), pk * fadeK);
          col *= 1.0 - 0.35 * pe * fadeK;
        }
        // A ground floor painted at another time (or another colour) by whoever has it.
        if (!tower && !brickish && fH(vec2(sd, 302.0)) < 0.45) {
          float gs = fH(vec2(sd, 303.0));
          vec3 gcol = gs < 0.3 ? base * vec3(1.1, 1.05, 0.96) : gs < 0.6 ? vec3(0.56, 0.53, 0.48) : gs < 0.8 ? base * 0.78 : vec3(0.3, 0.32, 0.31);
          col = mix(col, gcol * (0.9 + 0.2 * bigN), 0.85 * fBand(relY, -5.0, gfTop - 0.02, wy));
        }
        // Rising damp and green algae at the foot of the wall, up to a ragged tide mark.
        float tide = 0.45 + 0.75 * fN(vec2(u * 0.6, sd * 5.0 + face)) * (0.4 + age);
        float damp = (1.0 - smoothstep(tide - 0.3, tide, relY)) * (0.35 + 0.65 * age);
        col *= mix(vec3(1.0), vec3(0.78, 0.85, 0.72) * (0.85 + 0.15 * fN(wp * 4.0)), damp * 0.8);
        col *= 1.0 - 0.15 * damp * (1.0 - smoothstep(0.0, 0.06, abs(relY - tide + 0.12)));
        if (brickish) {
          // Efflorescence: white salt blooms near the ground and under the coping.
          float eff = smoothstep(0.6, 0.78, fFbm(wp * vec2(0.9, 1.4) + sd * 9.0)) * (1.0 - smoothstep(0.3, 2.8, relY))
            + smoothstep(0.66, 0.84, fN(wp * 0.6 + 17.0)) * smoothstep(topY - 3.5, topY - 1.0, relY);
          col = mix(col, vec3(0.68, 0.67, 0.63), clamp(eff, 0.0, 1.0) * 0.5 * (0.4 + age) * (0.6 + 0.4 * fadeK));
          // Rebuilt patches in a newer, redder brick, with toothed edges along the courses.
          vec2 pc = vec2(u / 4.3, relY / 3.1) + sd * 13.0;
          vec2 pci = floor(pc);
          vec2 pf = fract(pc);
          float tooth = 0.08 * step(0.5, fract(relY / 0.15));
          float rp = step(fH(pci + 41.0), 0.1 + 0.08 * age) * step(0.15 + tooth, pf.x) * step(pf.x, 0.85 - tooth) * step(0.2, pf.y) * step(pf.y, 0.8);
          col *= mix(vec3(1.0), vec3(1.12, 0.94, 0.88), rp);
        }
        // Water stains from the downpipes at the wall ends and from leaking gutters further along.
        float pipeU = min(abs(u - 0.22), abs(u - fw + 0.22));
        float pipeS = (1.0 - smoothstep(0.06, 0.45 + 0.4 * fN(vec2(relY * 0.3, sd)), pipeU)) * step(0.45, fH(vec2(sd, 304.0 + face)));
        float lc0 = floor(u / 7.0);
        float leakU = abs(u - (lc0 + 0.2 + 0.6 * fH(vec2(lc0, sd * 3.0 + face))) * 7.0);
        float leakLen = topY * (0.25 + 0.65 * fH(vec2(lc0, 305.0 + sd)));
        float leak = (1.0 - smoothstep(0.05, 0.35 + 0.6 * fN(vec2(relY * 0.35, lc0)) * smoothstep(topY, topY - leakLen, relY), leakU))
          * step(fH(vec2(lc0 + 7.0, sd + face)), 0.15 + 0.3 * gk + 0.2 * age) * smoothstep(topY - leakLen, topY - leakLen + 2.5, relY);
        float wet = clamp(pipeS * 0.65 + leak * 0.7, 0.0, 1.0) * (0.45 + 0.55 * age) * (0.7 + 0.3 * fN(wp * vec2(3.0, 0.3)));
        col *= mix(vec3(1.0), vec3(0.62, 0.66, 0.58), wet * (tower ? 0.3 : 1.0));
        // The ghost of an old painted advert on a blank side wall.
        if (blank && !mural && (brickish || cls < 2.5) && fH(vec2(sd, 306.0)) < 0.6 && topY > 7.0) {
          float gw = min(fw * 0.7, 16.0);
          float gh = min(topY * 0.4, 6.0);
          vec2 gp = vec2((u - (fw - gw) * (0.2 + 0.6 * fH(vec2(sd, 307.0)))) / gw, (relY - max(topY - gh - 2.5, gfTop)) / gh);
          float inS = fBand(gp.x, 0.0, 1.0, wu / gw) * fBand(gp.y, 0.0, 1.0, wy / gh);
          float border = inS * (1.0 - fBand(gp.x, 0.025, 0.975, wu / gw) * fBand(gp.y, 0.05, 0.95, wy / gh));
          float nl = 5.0 + floor(5.0 * fH(vec2(sd, 308.0)));
          float big = gp.y < 0.55 ? 1.0 : 0.0;
          float nlr = big > 0.5 ? nl : floor(nl * 1.6);
          vec2 lc = vec2((gp.x - 0.06) / 0.88 * nlr, big > 0.5 ? (gp.y - 0.12) / 0.38 : (gp.y - 0.6) / 0.3);
          float letters = (lc.x > 0.0 && lc.x < nlr && lc.y > 0.0 && lc.y < 1.0) ? fGlyph(vec2(fract(lc.x), lc.y), fH(vec2(floor(lc.x) + big * 31.0, sd * 9.0))) : 0.0;
          float erode = smoothstep(0.3, 0.62, fFbm(wp * 1.1 + sd * 3.0)) * (0.55 + 0.45 * fN(wp * 7.0));
          float gc = fH(vec2(sd, 309.0));
          vec3 bgC = gc < 0.4 ? vec3(0.3, 0.1, 0.07) : gc < 0.7 ? vec3(0.1, 0.13, 0.22) : vec3(0.12, 0.16, 0.1);
          vec3 ltC = gc < 0.5 ? vec3(0.82, 0.78, 0.64) : vec3(0.85, 0.7, 0.35);
          col = mix(col, bgC, inS * erode * 0.22);
          col = mix(col, ltC, max(letters * inS, border) * erode * 0.4 * (0.5 + 0.5 * fadeK));
        }
        // Telecom and power cables clipped along the wall above the ground floor, dropping to junction boxes.
        if (!tower && grit > 0.5 && fH(vec2(sd + face, 340.0)) < 0.25 + 0.17 * grit) {
          float yC = gfTop + 0.34 + 0.3 * fH(vec2(sd, 341.0 + face)) - 0.012 * (1.0 - pow(2.0 * fract(u / 0.45) - 1.0, 2.0));
          float cab = fBand(relY, yC - 0.009, yC + 0.009, wy) + (fH(vec2(sd, 342.0)) < 0.5 ? fBand(relY, yC - 0.052, yC - 0.036, wy) : 0.0);
          float shd = fBand(relY, yC - 0.035, yC - 0.01, wy);
          float dc = floor(u / 9.0);
          float du = (dc + 0.15 + 0.7 * fH(vec2(dc, sd * 3.0 + face))) * 9.0;
          float hasDrop = step(fH(vec2(dc + 5.0, sd + face)), 0.55);
          float jbY = 1.35 + 0.5 * fH(vec2(dc, 343.0));
          float drop = hasDrop * fBand(u, du - 0.009, du + 0.009, wu) * fBand(relY, jbY + 0.2, yC, wy);
          float jb = hasDrop * fBand(u, du - 0.17, du + 0.17, wu) * fBand(relY, jbY - 0.22, jbY + 0.22, wy);
          float cabM = clamp(cab + drop, 0.0, 1.0) * fadeK;
          col *= 1.0 - 0.35 * shd * fadeK;
          col = mix(col, vec3(0.03), cabM);
          vec3 jbC = fH(vec2(dc, 344.0)) < 0.5 ? vec3(0.55, 0.56, 0.54) : vec3(0.2, 0.28, 0.22);
          col = mix(col, jbC * (0.75 + 0.3 * smoothstep(jbY - 0.22, jbY + 0.22, relY)) * (1.0 - 0.4 * fBand(relY, jbY - 0.005, jbY + 0.005, wy)), jb);
          hgt += jb * 0.12 + cabM * 0.012;
        }
      }
      // Faked GI: the sky a point of wall can see shrinks toward the street; bounce from the street warms it.
      fSky = mix(0.5, 1.0, smoothstep(0.0, 22.0, relY)) * mix(0.55, 1.0, smoothstep(0.0, 0.5, relY));
      fBounce = 1.0 - smoothstep(0.0, 12.0, relY);

      // ---- Base course, string course over the ground floor, quoins, parapet coping.
      if (!tower) {
        float plinth = fBand(relY, -20.0, 0.45, wy);
        col = mix(col, vec3(0.16, 0.155, 0.15) * (0.9 + 0.2 * fN(vec2(u, relY) * 3.0)), plinth * (cls < 1.5 ? 0.8 : 0.6));
        hgt += plinth * 0.03;
        if (cls != 3.0) {
          float sc = fBand(relY, gfTop, gfTop + 0.24, wy);
          col = mix(col, vec3(0.5, 0.48, 0.44) * tone, sc);
          col *= 1.0 - 0.4 * smoothstep(gfTop - 0.3, gfTop, relY) * step(relY, gfTop);
          hgt += sc * 0.05;
        }
        if (cls < 2.5 && fH(vec2(sd, 27.0)) < 0.6) {
          float qrow = floor(relY / 0.3);
          float qw = mod(qrow, 2.0) < 0.5 ? 0.5 : 0.28;
          float quoin = 1.0 - fBand(u, qw, fw - qw, wu);
          quoin *= step(gfTop + 0.24, relY) * fPulse(relY / 0.3, 0.06, 1.0, wy / 0.3);
          col = mix(col, (cls < 0.5 ? vec3(0.55, 0.52, 0.47) : base * 1.12), quoin);
          hgt += quoin * 0.02;
        }
        float cop = fBand(relY, topY - 0.45, topY + 1.0, wy);
        col = mix(col, (brickish || cls < 1.5) ? vec3(0.5, 0.48, 0.44) : base * 1.08, cop);
        col *= 1.0 - 0.3 * smoothstep(topY - 0.85, topY - 0.45, relY) * step(relY, topY - 0.45);
      } else {
        float cop = fBand(relY, topY - 0.6, topY + 1.0, wy);
        col = mix(col, vec3(0.3, 0.31, 0.33), cop);
      }

      // ---- Windows. The grid is shared with the building-detail geometry (pilasters, balconies, AC units,
      // fins): 3.1 m bays along the world axis, 3.4 m storeys from CEILING + 0.6, window centres mid-cell.
      float cw = 3.1;
      float uw = az ? vWPos.z : vWPos.x;
      float fy = relY - gfTop - 0.6;
      float ci = floor(uw / cw);
      float lx = uw - ci * cw;
      bool gf = relY < gfTop;
      float row = gf ? -1.0 : floor(fy / L.flH);
      float ly = gf ? relY : fy - row * L.flH;
      float nR = floor((topY - gfTop - 0.6 - 0.75 - L.sill - L.winH) / L.flH) + 1.0;
      float uc = u - lx + cw * 0.5; // the window centre along this facade
      // ---- Each window's own story: its own joinery (some replaced in white plastic), set a little off the grid
      // on old fronts (no two openings of a hand-built terrace line up exactly).
      float wid = fH(vec2(ci * 1.37 + face * 57.0, row * 3.1 + 1.0) + sd * 19.0);
      bool oldFront = !tower && !(cls > 5.5 && cls < 6.5) && !(cls > 2.5 && cls < 3.5);
      float upvcP = oldFront ? (0.08 + 0.35 * fH(vec2(sd, 322.0))) * step(0.3, fH(vec2(sd, 323.0))) * (0.5 + age) : 0.0;
      bool upvc = fH(vec2(wid, 321.0)) < upvcP;
      if (upvc) { L.frame = vec3(0.8, 0.8, 0.78); L.panes = vec2(1.0, 1.0); }
      float irreg = oldFront && !gf ? 1.0 : 0.0;
      float sillY = gf ? 1.0 : L.sill + irreg * (fH(vec2(ci + 3.0 * face, row + sd * 5.0)) - 0.5) * 0.09;
      float oh = gf ? min(L.winH, gfTop - 1.5) : L.winH;
      bool fits = uc - L.winW * 0.5 > 0.3 && uc + L.winW * 0.5 < fw - 0.3;
      bool hasWin = !blank && fits && (gf ? ((!isFront || (frontGF && abs(uc - fw * 0.5) > L.winW * 0.5 + 1.25)) && !tower && relY > -0.5) : (row >= 0.0 && row < nR));
      float ow = L.winW;
      float x0 = (cw - ow) * 0.5 + irreg * ((fH(vec2(ci * 0.71 + face, sd * 7.0)) - 0.5) * 0.17 + (wid - 0.5) * 0.06);
      vec2 o = vec2(lx - x0, ly - sillY);
      float xn = clamp(o.x / ow * 2.0 - 1.0, -1.0, 1.0);
      float ohx = oh + L.arch * sqrt(max(0.0, 1.0 - xn * xn));
      // How many window cells one pixel spans: far away the whole grid is box-filtered instead.
      float far = smoothstep(0.18, 0.5, max(wu / cw, wy / L.flH));
      float covNear = fBand(o.x, 0.0, ow, wu) * fBand(o.y, 0.0, ohx, wy);
      float covFar = fPulse(uw / cw, x0 / cw, (x0 + ow) / cw, wu / cw) * fPulse(fy / L.flH, L.sill / L.flH, (L.sill + L.winH) / L.flH, wy / L.flH)
        * step(gfTop + 0.6, relY) * step(relY, topY - 0.75) * step(0.3, u) * step(u, fw - 0.3) * (blank ? 0.0 : 1.0);
      float cov = hasWin ? mix(covNear, covFar, far) : covFar * far;
      if (hasWin) {
        // Surrounds on the wall: casing, sill (with its shadow and rain streaks), lintel or arch.
        float nearK = 1.0 - far;
        if (L.casing > 0.0) {
          float outer = fBand(o.x, -L.casing, ow + L.casing, wu) * fBand(o.y, -0.02, ohx + L.casing, wy);
          vec3 casC = cls < 1.5 ? vec3(0.66, 0.63, 0.58) * tone : cls < 2.5 ? base * 1.15 : L.frame;
          col = mix(col, casC, outer * nearK);
          hgt += outer * 0.025;
          if (cls < 1.5 && !gf) {
            float hood = fBand(o.x, -L.casing - 0.12, ow + L.casing + 0.12, wu) * fBand(o.y, ohx + L.casing, ohx + L.casing + 0.16, wy);
            col = mix(col, vec3(0.62, 0.6, 0.55), hood * nearK);
            col *= 1.0 - 0.3 * nearK * fBand(o.x, -L.casing, ow + L.casing, wu) * smoothstep(ohx + L.casing - 0.12, ohx + L.casing, o.y) * step(o.y, ohx + L.casing);
            hgt += hood * 0.06;
          }
        }
        // Louvred shutters folded back beside the windows of some villas and seafront houses.
        if (cls > 1.5 && cls < 2.5 && L.arch < 0.01 && fH(vec2(sd, 45.0)) < 0.55) {
          float sh = max(fBand(o.x, -ow * 0.5 - 0.05, -0.05, wu), fBand(o.x, ow + 0.05, ow * 1.5 + 0.05, wu)) * fBand(o.y, 0.0, oh, wy);
          float sc = fH(vec2(sd, 46.0));
          vec3 shC = sc < 0.3 ? vec3(0.12, 0.25, 0.14) : sc < 0.55 ? vec3(0.1, 0.2, 0.35) : sc < 0.8 ? vec3(0.3, 0.38, 0.3) : vec3(0.25, 0.14, 0.07);
          float louv = fPulse(o.y / 0.07, 0.0, 0.35, wy / 0.07);
          float edgeS = 1.0 - fBand(o.y, 0.05, oh - 0.05, wy) * max(fBand(o.x, -ow * 0.5 + 0.0, -0.1, wu), fBand(o.x, ow + 0.1, ow * 1.5, wu));
          col = mix(col, shC * mix(1.0, 0.65, max(louv * det, edgeS)), sh * nearK);
          hgt += sh * (0.03 + louv * 0.01 * det);
        }
        float sw = tower ? 0.0 : 0.1;
        float sl = fBand(o.x, -sw, ow + sw, wu) * fBand(o.y, -0.09, 0.0, wy) * (tower ? 0.0 : 1.0);
        vec3 sillC = (brickish || cls < 1.5) ? vec3(0.55, 0.53, 0.49) : (L.casing > 0.0 ? vec3(0.72, 0.71, 0.68) : base * 1.1);
        col = mix(col, sillC, sl * nearK);
        hgt += sl * 0.05;
        float under = fBand(o.x, -sw, ow + sw, wu) * smoothstep(-0.32, -0.09, o.y) * step(o.y, -0.09);
        col *= 1.0 - 0.4 * under * nearK * (tower ? 0.0 : 1.0);
        float streak = fBand(o.x, 0.05, ow - 0.05, wu) * step(o.y, -0.09) * smoothstep(-2.4 - 1.5 * age, -0.1, o.y) * fN(vec2(lx * 5.0 + ci * 13.0, o.y * 0.5 + row * 7.0 + sd * 50.0));
        col *= mix(vec3(1.0), vec3(0.55, 0.6, 0.52), clamp(streak * 1.4, 0.0, 1.0) * nearK * (0.4 + 0.7 * age));
        // Soot and grime washed onto the wall above the window heads of old buildings.
        if (!tower) {
          float hd0 = ohx + (L.casing > 0.0 && cls < 1.5 ? L.casing + 0.16 : 0.0);
          float soot = fBand(o.x, -0.12, ow + 0.12, wu) * step(hd0, o.y) * (1.0 - smoothstep(hd0, hd0 + 0.7 + 0.6 * fN(vec2(lx * 3.0, row + sd)), o.y));
          col *= 1.0 - soot * nearK * age * (brickish || cls < 1.5 ? 0.6 : 0.32) * (0.5 + 0.5 * fN(vec2(lx * 6.0, o.y * 2.0 + row)));
        }
        if (brickish && !(stuccoGF && gf)) {
          float ring = fBand(o.x, -0.13, ow + 0.13, wu) * fBand(o.y, ohx, ohx + 0.23, wy);
          float sj = fPulse((lx - x0) / 0.075, 0.0, 0.13, wu / 0.075);
          col = mix(col, mix(base * 0.85, vec3(0.32, 0.3, 0.28), sj * det), ring * nearK);
          hgt += ring * 0.01;
        }
        hgt *= 1.0 - cov; // the wall's relief stops at the opening
        // Inside the opening: the glass sits back by L.rev; what the eye sees there is reveal, frame or glass.
        vec2 g = o + rd.xy * (L.rev / rd.z);
        float gxn = clamp(g.x / ow * 2.0 - 1.0, -1.0, 1.0);
        float gTop = oh + L.arch * sqrt(max(0.0, 1.0 - gxn * gxn));
        float inG = fBand(g.x, 0.0, ow, wu) * fBand(g.y, 0.0, gTop, wy);
        // Reveal (jamb, head or sill), lit by its own normal.
        vec2 ard = max(abs(rd.xy), vec2(1e-4));
        float tX = (rd.x > 0.0 ? ow - o.x : o.x) / ard.x;
        float tY = (rd.y > 0.0 ? ohx - o.y : o.y) / ard.y;
        vec3 rn = tX < tY ? (rd.x > 0.0 ? -Tw : Tw) : (rd.y > 0.0 ? vec3(0.0, -1.0, 0.0) : vec3(0.0, 1.0, 0.0));
        float rdep = clamp(min(tX, tY) * rd.z / max(L.rev, 1e-3), 0.0, 1.0);
        vec3 revC = (brickish ? base * 0.8 : (L.casing > 0.0 ? vec3(0.68, 0.67, 0.64) : base)) * mix(1.0, 0.6, rdep);
        if (rd.y < 0.0 && tY < tX) revC = mix(revC, vec3(0.5, 0.48, 0.45), 0.6);
        // Sun shadow inside the recess: trace from the visible point (glass or reveal) back out toward the sun.
        vec3 sL = vec3(dot(sunW, Tw), sunW.y, dot(sunW, Nw));
        float trv = min(tX, tY);
        vec2 vp = inG > 0.5 ? g : o + rd.xy * trv;
        float vdep = inG > 0.5 ? L.rev : min(trv * rd.z, L.rev);
        vec2 sp2 = vp + sL.xy * (vdep / max(sL.z, 0.05));
        float spx = clamp(sp2.x / ow * 2.0 - 1.0, -1.0, 1.0);
        float lit2 = fBand(sp2.x, 0.0, ow, wu * 2.0) * fBand(sp2.y, 0.0, oh + L.arch * sqrt(max(0.0, 1.0 - spx * spx)), wy * 2.0);
        float recessSh = (1.0 - lit2) * step(0.0, sL.z) * (1.0 - far);
        fSunVis = mix(1.0, 1.0 - recessSh, cov);
        // Ambient occlusion deep in the recess.
        revC *= mix(1.0, 0.75, rdep);
        // Frame and glazing bars.
        float fwid = tower ? 0.03 : upvc ? 0.075 : 0.055;
        float frameM = 1.0 - fBand(g.x, fwid, ow - fwid, wu) * fBand(g.y, fwid, gTop - fwid, wy);
        vec2 pn = vec2(g.x / ow * L.panes.x, g.y / oh * L.panes.y);
        // Steel factory sash: rolled T-section glazing bars ~4 cm wide, drawn at every distance (box-filtered).
        bool ind = cls > 5.5 && cls < 6.5;
        float hwx = (tower ? 0.03 : ind ? 0.021 : 0.011) * L.panes.x / ow;
        float hwy = (ind ? 0.019 : 0.011) * L.panes.y / oh;
        float bars = max(fPulse(pn.x + hwx, 0.0, 2.0 * hwx, wu * L.panes.x / ow), fPulse(pn.y + hwy, 0.0, 2.0 * hwy, wy * L.panes.y / oh));
        // A centre-pivot vent in some factory windows: a heavier frame round a block of panes, tilted open.
        vec2 pc = floor(pn);
        float ventW = ind && fH(vec2(wid, 50.0)) < 0.4 ? 1.0 : 0.0;
        float vr0 = floor(L.panes.y * 0.5) - 1.0 + step(0.5, fH(vec2(wid, 51.0)));
        float vc0 = floor(L.panes.x * 0.5) - 1.0;
        vec2 vLo = vec2(vc0, vr0) * vec2(ow / L.panes.x, oh / L.panes.y);
        vec2 vHi = (vec2(vc0, vr0) + 2.0) * vec2(ow / L.panes.x, oh / L.panes.y);
        float vent = ventW * fBand(g.x, vLo.x, vHi.x, wu) * fBand(g.y, vLo.y, vHi.y, wy);
        float ventOpen = vent * step(0.45, fH(vec2(wid, 52.0)));
        float ventFrame = ventW * (fBand(g.x, vLo.x - 0.035, vHi.x + 0.035, wu) * fBand(g.y, vLo.y - 0.035, vHi.y + 0.035, wy)) * (1.0 - fBand(g.x, vLo.x + 0.02, vHi.x - 0.02, wu) * fBand(g.y, vLo.y + 0.02, vHi.y - 0.02, wy));
        bars = max(bars, ventFrame);
        float rail = fBand(g.y, oh * 0.5 - 0.028, oh * 0.5 + 0.028, wy) * step(1.5, L.panes.y) * (cls > 5.5 && cls < 6.5 ? 0.0 : 1.0);
        if (upvc) rail = fBand(g.y, oh * 0.74 - 0.04, oh * 0.74 + 0.04, wy) * step(1.2, oh);
        float fm = clamp(max(max(frameM, bars * (tower || ind ? 1.0 : det)), rail), 0.0, 1.0) * inG;
        float gl = inG * (1.0 - fm);
        // Spandrel bands of a curtain wall: the same glass with an opaque back pan.
        float spandrel = cls > 3.5 && cls < 4.5 ? 1.0 - fBand(g.y, 0.85, L.flH - 0.45, wy) : 0.0;

        // The room behind.
        float k = L.roomK;
        float roomI = floor(ci / k);
        float rx0 = roomI * k * cw;
        float rw = k * cw;
        float rdp = min(L.depth, bdep * 0.45);
        float rh = gf ? gfTop - 0.3 : L.flH - 0.3;
        vec3 rp = vec3(ci * cw + x0 + g.x - rx0, sillY + g.y, 0.0);
        rp.y = clamp(rp.y, 0.01, rh - 0.01);
        float rs = fH(vec2(roomI + face * 101.0, row + 3.0) + sd * 57.0);
        float pLit = fPLit(L.kind, sd, row, uNight);
        float lit = step(fH(vec2(rs * 13.1, 2.0)), pLit) * (0.5 + 0.75 * fH(vec2(rs, 5.0))) * mix(0.3, 1.0, uNight);
        vec3 roomDay;
        float rdet = 1.0 - smoothstep(0.03, 0.12, max(wu, wy) / max(rd.z, 0.2));
        vec3 room = fRoom(rp, rd, vec3(rw, rh, rdp), rs, lit, L.kind, rdet, roomDay);
        // What hangs behind each pane, chosen per window (colours per room), so no two windows match.
        float ct = fH(vec2(wid * 7.3, rs * 3.1 + 21.0));
        vec2 wn = vec2(g.x / ow, g.y / gTop);
        vec3 lampC = fLamp(L.kind, rs);
        float slatDet = 1.0 - smoothstep(0.05, 0.15, wy / 0.05);
        float paneOut = 0.0;
        // A few living rooms are lit only by a flickering blue screen.
        if (L.kind < 0.5 && lit > 0.0 && fH(vec2(rs, 40.0)) < 0.12) {
          float fl = 0.5 + 0.5 * fN(vec2(uFTime * 2.7 + rs * 40.0, rs * 13.0)) * (0.85 + 0.15 * sin(uFTime * 23.0 + rs * 9.0));
          room = vec3(dot(room, vec3(0.3, 0.5, 0.2))) * vec3(0.45, 0.62, 1.25) * 1.2 * fl;
          lampC = vec3(0.45, 0.62, 1.1) * fl;
        }
        float cp = fH(vec2(rs, 22.0));
        vec3 curtC = cp < 0.3 ? vec3(0.75, 0.7, 0.6) : cp < 0.42 ? vec3(0.55, 0.12, 0.1) : cp < 0.52 ? vec3(0.15, 0.22, 0.4) : cp < 0.62 ? vec3(0.62, 0.5, 0.22)
          : cp < 0.7 ? vec3(0.2, 0.32, 0.2) : cp < 0.8 ? vec3(0.4, 0.36, 0.33) : cp < 0.88 ? vec3(0.62, 0.4, 0.45) : vec3(0.08);
        vec3 curtLit = curtC * lit * lampC * 0.55;
        // Coverings hang right behind the glass in the daylight: they read much brighter than the room.
        vec3 curtDay = curtC * 1.6;
        if (L.kind < 0.5) {
          if (ct < 0.24) {
            // Curtains: drawn back both sides, one side, or closed with a gap; folds catch the light.
            float cm0 = fH(vec2(wid, 24.0));
            float cA = cm0 < 0.2 ? 0.0 : cm0 < 0.35 ? 0.47 + 0.03 * cp : 0.08 + 0.25 * fH(vec2(rs, 24.0));
            float cB = cm0 < 0.2 ? 0.1 + 0.3 * fH(vec2(wid, 25.0)) : cm0 < 0.35 ? 0.47 : 0.08 + 0.25 * fH(vec2(rs, 25.0));
            float cm = max(1.0 - smoothstep(cA - 0.02, cA, wn.x), smoothstep(1.0 - cB, 1.0 - cB + 0.02, wn.x));
            float folds = mix(1.0, 0.7 + 0.3 * sin(g.x * (38.0 + 24.0 * cp) + rs * 10.0), det);
            room = mix(room, curtLit * folds, cm);
            roomDay = mix(roomDay, curtDay * folds, cm);
          } else if (ct < 0.4) {
            // Venetian blinds: let down to any height, some crooked, slats open or shut.
            float dr = fH(vec2(wid, 26.0));
            float drop = dr < 0.3 ? 1.02 : 0.15 + 0.8 * dr;
            float skew = (fH(vec2(wid, 27.0)) - 0.5) * step(0.7, fH(vec2(wid, 28.0))) * 0.35;
            float edgeY = 1.0 - drop + skew * (wn.x - 0.5);
            float bm = smoothstep(edgeY - 0.01, edgeY, wn.y);
            float sf = fract(g.y / 0.05);
            float gap = step(sf, fH(vec2(rs, 29.0)) * 0.6) * slatDet;
            float bp = fH(vec2(rs, 30.0));
            vec3 blC = bp < 0.45 ? vec3(0.82, 0.8, 0.76) : bp < 0.65 ? vec3(0.72, 0.66, 0.54) : bp < 0.82 ? vec3(0.42, 0.3, 0.18) : vec3(0.55, 0.56, 0.57);
            vec3 cover = blC * mix(0.85, 0.62 + 0.5 * sf, slatDet);
            room = mix(room, mix(cover * lit * lampC * 0.5, room, gap), bm);
            roomDay = mix(roomDay, mix(cover * 1.7, roomDay, gap), bm);
          } else if (ct < 0.52) {
            // Roller blind: one sheet, glowing with the lamp behind it at night.
            float drop = 0.25 + 0.75 * fH(vec2(wid, 26.0));
            float bm = smoothstep(1.0 - drop - 0.005, 1.0 - drop, wn.y);
            float bar = fBand(wn.y, 1.0 - drop, 1.0 - drop + 0.025, wy / gTop);
            float rp = fH(vec2(rs, 31.0));
            vec3 rC = rp < 0.5 ? vec3(0.86, 0.82, 0.72) : rp < 0.65 ? vec3(0.62, 0.2, 0.14) : rp < 0.8 ? vec3(0.25, 0.35, 0.5) : vec3(0.75, 0.62, 0.3);
            room = mix(room, rC * lit * lampC * 0.75 * (1.0 - 0.6 * bar), bm);
            roomDay = mix(roomDay, rC * (1.7 - 0.9 * bar), bm);
          } else if (ct < 0.68) {
            // Net curtains over the whole window or just the lower half, a fine lace pattern.
            float nm = fH(vec2(wid, 32.0)) > 0.6 ? 1.0 - smoothstep(0.48, 0.5, wn.y) : 1.0;
            float lace = mix(0.75, 0.6 + 0.4 * fN(g * vec2(60.0, 45.0)), det);
            vec3 netC = mix(vec3(0.85, 0.84, 0.8), vec3(0.8, 0.76, 0.66), fH(vec2(rs, 37.0)));
            float k2 = 0.62 * lace * nm;
            room = mix(room, netC * lit * lampC * 0.6 + room * 0.3, k2);
            roomDay = mix(roomDay, netC * 1.75, k2);
            if (fH(vec2(rs, 38.0)) < 0.5) {
              float cm = max(1.0 - smoothstep(0.1, 0.12, wn.x), smoothstep(0.88, 0.9, wn.x));
              room = mix(room, curtLit, cm);
              roomDay = mix(roomDay, curtDay, cm);
            }
          }
          // Things against the glass: a pot plant, a cardboard box, a desk fan, a sticker.
          float ob = fH(vec2(wid, 33.0));
          if (ob < 0.12) {
            float px0 = 0.1 + 0.55 * fH(vec2(wid, 34.0));
            float pot = fBand(wn.x, px0, px0 + 0.2, wu / ow);
            float leaf = step(wn.y, 0.1 + 0.22 * fN(vec2(wn.x * 14.0, wid * 9.0)) * pot + 0.05 * pot);
            room = mix(room, vec3(0.01, 0.02, 0.008) * (0.3 + lit), leaf * pot);
            roomDay = mix(roomDay, vec3(0.04, 0.07, 0.03), leaf * pot);
          } else if (ob < 0.17) {
            float bx0 = 0.05 + 0.4 * fH(vec2(wid, 34.0));
            float bh = 0.12 + 0.2 * fH(vec2(wid, 36.0));
            float boxM = fBand(wn.x, bx0, bx0 + 0.25 + 0.3 * fH(vec2(wid, 35.0)), wu / ow) * step(wn.y, bh);
            vec3 bxC = vec3(0.42, 0.3, 0.17) * (1.0 + 0.4 * fBand(wn.y, bh - 0.04, bh - 0.025, wy / gTop));
            room = mix(room, bxC * (0.05 + lit * 0.3), boxM);
            roomDay = mix(roomDay, bxC, boxM);
          } else if (ob < 0.2) {
            vec2 fc = vec2(wn.x * ow, wn.y * gTop) - vec2(ow * (0.25 + 0.5 * fH(vec2(wid, 34.0))), 0.32);
            float fr = length(fc);
            float fan = clamp((1.0 - smoothstep(0.17, 0.18, fr)) * mix(1.0, 0.6 + 0.4 * step(0.5, fract(fr * 40.0)), det) + fBand(fc.x, -0.015, 0.015, wu) * step(fc.y, 0.0) * step(-0.3, fc.y), 0.0, 1.0);
            room = mix(room, vec3(0.03), fan);
            roomDay = mix(roomDay, vec3(0.12, 0.12, 0.13), fan);
          } else if (ob < 0.25) {
            vec2 sc2 = vec2(wn.x * ow, wn.y * gTop) - vec2(ow * (0.1 + 0.6 * fH(vec2(wid, 34.0))), gTop * (0.05 + 0.2 * fH(vec2(wid, 35.0))));
            float st = fBand(sc2.x, 0.0, 0.12, wu) * fBand(sc2.y, 0.0, 0.09, wy);
            vec3 stC = fPal(fH(vec2(wid, 36.0)) * 7.0) * 1.2 + 0.1;
            room = mix(room, stC * 0.12, st);
            roomDay = mix(roomDay, stC * 1.5, st);
          }
        } else if (L.kind < 1.5) {
          // Offices: blinds at every height, some vertical louvres.
          if (ct < 0.5) {
            float drop = fH(vec2(wid, 26.0)) < 0.25 ? 1.02 : 0.1 + 0.85 * fH(vec2(wid, 27.0));
            float bm = smoothstep(1.0 - drop - 0.01, 1.0 - drop, wn.y);
            float sf = fH(vec2(rs, 28.0)) > 0.8 ? fract(g.x / 0.09) : fract(g.y / 0.04);
            float slat = mix(1.0, 0.85 + 0.15 * step(0.4, sf), slatDet);
            room = mix(room, vec3(0.6, 0.6, 0.58) * lit * 0.45 * slat, bm);
            roomDay = mix(roomDay, vec3(0.6) * slat, bm);
          }
        } else {
          // Factory glazing, window by window: most clear with the odd pane painted over or gone milky (wired
          // glass), some with the lower rows whitewashed for privacy, a few weathered milky all over with
          // replacement panes in clear; one paint colour per building. A few panes are broken.
          vec2 pid2 = pc + vec2(ci * 7.0, row * 5.0) + sd * 31.0;
          float ph2 = fH(pid2 + 3.0);
          float wk = fH(vec2(wid, 53.0));
          float lowRows = wk > 0.62 && wk < 0.86 ? 1.0 + step(0.74, wk) : 0.0;
          float paintP = step(ph2, 0.025) + step(pc.y + 0.5, lowRows);
          float milky = wk >= 0.86 ? 0.55 * step(0.12, ph2) : 0.45 * step(0.955, ph2);
          paintP = min(paintP, 1.0) * (1.0 - ventOpen);
          float bp2 = fH(vec2(sd, 54.0));
          vec3 pc2 = bp2 < 0.45 ? vec3(0.62, 0.62, 0.57) : bp2 < 0.75 ? vec3(0.34, 0.42, 0.38) : vec3(0.36, 0.42, 0.48);
          pc2 *= 0.9 + 0.15 * fH(pid2 + 5.0);
          room = mix(room, pc2 * lit * 0.25, paintP);
          roomDay = mix(roomDay, pc2 * 1.5, paintP);
          room = mix(room, vec3(0.7, 0.68, 0.6) * lit * 0.4, milky);
          roomDay = mix(roomDay, vec3(0.75, 0.74, 0.7) * 1.3, milky);
          // An open vent shows the dark room round its tilted sash.
          room *= 1.0 - 0.5 * ventOpen;
          roomDay *= 1.0 - 0.5 * ventOpen;
          paneOut = ph2 > 0.985 - 0.025 * gk ? (1.0 - ventOpen) * (1.0 - paintP) : 0.0;
        }
        room = mix(room, vec3(0.0), spandrel);
        roomDay = mix(roomDay, vec3(0.03), spandrel);
        // Some lower sashes are pushed up: an open gap with no glass in it.
        float openW = (L.kind < 0.5 && !gf && L.panes.y > 1.5) ? step(fH(vec2(wid, 35.0)), 0.07) * step(g.y, oh * (0.2 + 0.25 * fH(vec2(wid, 36.0)))) * inG : 0.0;
        openW = max(openW, paneOut * inG * (1.0 - fm));
        // Grime on the glass: thicker toward the bottom and the corners, worse on old fronts and rough streets.
        float dirt = (0.1 + 0.45 * age) * (0.4 + 0.9 * fH(vec2(wid, 40.0))) * (1.0 - far)
          * (0.35 + 0.8 * (1.0 - smoothstep(0.0, 0.55, wn.y)) + 0.6 * (1.0 - smoothstep(0.0, 0.2, min(wn.x, 1.0 - wn.x)))) * (0.6 + 0.6 * fN(g * 3.0 + wid * 20.0));
        if (ind) dirt *= 0.75 + 0.5 * fH(pc + vec2(ci * 7.0, row * 5.0) + sd * 17.0);
        dirt = clamp(dirt, 0.0, 0.8) * gl * (tower ? 0.3 : 1.0) * (1.0 - openW);

        // Glass: tinted reflective coating on towers, plain float glass elsewhere.
        vec3 tint = vec3(0.9, 0.96, 0.94);
        float trans = 0.92;
        if (cls > 3.5 && cls < 4.5) {
          float gt = fH(vec2(sd, 31.0));
          tint = gt < 0.3 ? vec3(0.45, 0.65, 0.8) : gt < 0.55 ? vec3(0.5, 0.75, 0.66) : gt < 0.8 ? vec3(0.75, 0.6, 0.45) : vec3(0.6, 0.64, 0.68);
          glassF0 = mix(vec3(0.06), tint * 0.32, 0.8);
          trans = 0.5;
        } else if (cls > 4.5 && cls < 5.5) {
          tint = vec3(0.6, 0.72, 0.72);
          glassF0 = vec3(0.07, 0.08, 0.085);
          trans = 0.7;
        }
        float Fv = glassF0.g + (1.0 - glassF0.g) * pow(1.0 - rd.z, 5.0);
        // Far away: the average room instead of one room per pixel.
        vec3 avgRoom = lampC * 0.36 * fPLitAvg(L.kind, sd, uNight) * mix(0.3, 1.0, uNight);
        room = mix(room, avgRoom, far);
        roomDay = mix(roomDay, vec3(0.45), far);
        float glassAmt = mix(gl, 0.82, far);
        float through = cov * glassAmt * mix(trans * (1.0 - Fv), 1.0, openW) * (1.0 - 0.5 * dirt);
        emis += through * room * tint;
        dayEmis += through * roomDay * tint;
        vec3 opqN = (revC * (1.0 - inG) + L.frame * fm) / max(1.0 - gl, 1e-3);
        vec3 opq = mix(opqN, L.frame * 0.6 + base * 0.4, far);
        col = mix(col, opq, cov);
        winMask = cov * glassAmt * (1.0 - openW);
        col = mix(col, vec3(0.0), cov * openW);
        rough = mix(rough, 0.45, cov * fm);
        winMask *= 1.0 - 0.55 * dirt * cov;
        col = mix(col, vec3(0.3, 0.29, 0.26) * (0.8 + 0.3 * fN(g * 9.0)), dirt * cov);
        glassRough = 0.15 + 0.35 * dirt;
        // A few cracked panes (more on rough streets): a star of fractures round the impact.
        if (fH(vec2(wid, 41.0)) < 0.006 + 0.03 * gk * gk && !tower) {
          vec2 dv = g - vec2(ow * (0.2 + 0.6 * fH(vec2(wid, 42.0))), oh * (0.2 + 0.6 * fH(vec2(wid, 43.0))));
          float r = length(dv);
          float a = atan(dv.y, dv.x) / 6.2832 * 9.0 + fN(vec2(r * 6.0, wid * 30.0)) * 0.6;
          float lw2 = 0.004 + max(wu, wy);
          float crack = (1.0 - smoothstep(0.004, lw2, abs(fract(a) - 0.5) * r * 0.7)) * step(r, 0.25 + 0.6 * fH(vec2(floor(a), wid)))
            + (1.0 - smoothstep(0.004, lw2, abs(r - 0.12 - 0.03 * fN(vec2(a * 3.0, 1.0))))) * step(r, 0.2);
          crack = clamp(crack, 0.0, 1.0) * gl * cov * det;
          winMask *= 1.0 - 0.8 * crack;
          col = mix(col, vec3(0.7), crack);
        }
        // Normals: the reveal faces its own way; each pane bows a little (warped reflections).
        float revK = cov * (1.0 - inG) * (1.0 - far);
        nOver = rn;
        nOverK = revK;
        vec2 pid = floor(pn) + vec2(ci * 7.0 + roomI, row * 13.0) + sd * 91.0;
        vec2 pf = fract(pn) - 0.5;
        // Small steel-framed panes lie flat in one sash: little tilt, and the reflection only shifts a
        // little from pane to pane (a strong per-pane jump turned a 24-pane window into a mosaic).
        float wob = cls > 3.5 && cls < 5.5 ? 0.012 : ind ? 0.005 : 0.022;
        vec2 tilt = (vec2(fH(pid), fH(pid + 17.0)) - 0.5) * wob + pf * vec2(1.0, -1.0) * wob * 0.6;
        // An open vent's sash pivots out at the bottom: its glass looks down at the street.
        tilt.y -= 0.22 * ventOpen;
        vec3 gn = normalize(Nw + Tw * tilt.x + vec3(0.0, tilt.y, 0.0));
        fPane = ind ? 0.5 + (fH(pid + 3.0) - 0.5) * 0.3 - 0.25 * ventOpen : fH(pid + 3.0);
        if (gl * cov > 0.5 && revK < 0.5) { nOver = gn; nOverK = 1.0 - far; }
        // Boarded up: plywood over the opening (a few anywhere, more on the ground floor of rough streets).
        float boardP = tower || (L.kind > 0.5 && L.kind < 1.5) ? 0.0 : gf ? 0.004 + 0.08 * gk * gk : 0.012 * gk * gk * gk;
        if (fH(vec2(wid, 44.0)) < boardP) {
          float bk = covNear * (1.0 - far);
          float grain = fN(vec2(o.x * 3.0 + wid * 10.0, o.y * 40.0));
          vec3 ply = mix(vec3(0.46, 0.36, 0.22), vec3(0.34, 0.33, 0.3), fH(vec2(wid, 45.0))) * (0.85 + 0.25 * grain);
          ply *= 1.0 - 0.5 * fBand(o.y, 1.2, 1.225, wy);
          ply *= 1.0 - 0.3 * fN(o * vec2(2.0, 0.5) + wid) * smoothstep(0.6, 0.0, o.y);
          if (grit > 1.5 && gf) ply = mix(ply, vec3(0.03), fTag(vec2(o.x / ow, (o.y - oh * 0.3) / 0.5), wid, wid * 3.0) * 0.85);
          col = mix(col, ply, bk);
          emis *= 1.0 - bk;
          dayEmis *= 1.0 - bk;
          winMask *= 1.0 - bk;
          nOverK *= 1.0 - bk;
          fSunVis = mix(fSunVis, 1.0, bk);
          rough = mix(rough, 0.9, bk);
        }
      } else {
        // Distant facades: the grid as an average (no shimmer).
        float fGlass = covFar * far;
        vec3 lampC2 = fLamp(L.kind, 0.5);
        emis += fGlass * 0.82 * lampC2 * 0.36 * fPLitAvg(L.kind, sd, uNight) * mix(0.3, 1.0, uNight);
        dayEmis += fGlass * 0.82 * vec3(0.4);
        col = mix(col, L.frame * 0.6 + base * 0.4, fGlass * 0.18);
        winMask = fGlass * 0.82;
        if (cls > 3.5 && cls < 4.5) glassF0 = mix(vec3(0.06), vec3(0.16, 0.2, 0.22), 0.8);
      }
    }
  }
  diffuseColor.rgb = col;
  totalEmissiveRadiance += emis * mix(0.6, 1.0, uNight);
  roughnessFactor = mix(rough, glassRough, winMask);
  metalnessFactor = 0.0;
  if (nOverK > 0.0) normal = normalize(mix(normal, normalize((viewMatrix * vec4(nOver, 0.0)).xyz), nOverK));
  normal = fBump(-vViewPosition, normal, hgt, faceDirection);
}`;

/** Glass is a pure reflector + the room seen through it (emissive). */
const FRAG_PHYS = `#include <lights_physical_fragment>
material.diffuseContribution *= 1.0 - winMask;
material.specularColorBlended = mix(material.specularColorBlended, glassF0, winMask);`;

/** The reflection in the glass: sky above the rooftops across the street, their facades below it. */
const FRAG_ENV = /* glsl */ `#include <lights_fragment_maps>
#if defined( RE_IndirectDiffuse )
totalEmissiveRadiance += dayEmis * (irradiance + iblIrradiance) * 0.1;
{
  // Sky light is cut by the street canyon; the sunlit street throws warm light back up the lower storeys.
  irradiance *= fSky;
  iblIrradiance *= fSky;
  #if NUM_DIR_LIGHTS > 0
    vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    float sunUp = max(dot(directionalLights[0].direction, upV), 0.0);
    irradiance += directionalLights[0].color * sunUp * 0.1 * mix(0.3, 1.0, fBounce) * vec3(1.0, 0.85, 0.68) * (1.0 - winMask);
  #endif
}
#endif
#ifdef USE_ENVMAP
{
  vec3 skyIrr = iblIrradiance;
  // (Computed for every pixel so the screen-space filter widths below are well defined.)
  vec3 wN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  vec3 wV = normalize(vWPos - cameraPosition);
  vec3 wR = reflect(wV, wN);
  float hz = max(length(wR.xz), 0.05);
  float dst = 22.0 + 16.0 * fH(vec2(vInfo.y * 97.0, 3.0)) + 6.0 * (fPane - 0.5);
  float yAt = vWPos.y + clamp(wR.y / hz, -6.0, 6.0) * dst;
  vec2 hitP = vWPos.xz + wR.xz / hz * dst;
  float along = dot(hitP, vec2(-wR.z, wR.x) / hz);
  vec2 oc = vec2(along / 3.0, (yAt - vBase) / 3.4);
  vec2 ocw = fwidth(oc);
  float yw = max(fwidth(yAt), 0.6);
  float oppH = vBase + clamp(vInfo.z, 10.0, 70.0) * (0.7 + 1.0 * fN(vec2(along / 16.0, vInfo.y * 31.0)));
  float inC = 1.0 - smoothstep(oppH - yw, oppH + yw, yAt);
  float ow = fPulse(oc.x, 0.25, 0.8, ocw.x) * fPulse(oc.y, 0.3, 0.85, ocw.y) * smoothstep(3.6, 4.4, yAt - vBase);
  // Single reflected windows only up close: further out the bowed panes scatter them into speckle.
  float cellK = (1.0 - smoothstep(0.12, 0.35, max(ocw.x, ocw.y))) * (1.0 - smoothstep(35.0, 80.0, length(vWPos - cameraPosition)));
  vec3 skyAvg = skyIrr / PI;
  float ob = fH(vec2(floor(along / 14.0), 1.0));
  vec3 oppC = ob < 0.3 ? vec3(0.45, 0.22, 0.16) : ob < 0.6 ? vec3(0.62, 0.58, 0.5) : ob < 0.8 ? vec3(0.4, 0.42, 0.45) : vec3(0.7, 0.66, 0.6);
  oppC = mix(vec3(0.52, 0.47, 0.42), oppC, cellK);
  vec3 opp = dot(skyAvg, vec3(0.3, 0.55, 0.15)) * 0.45 * oppC * mix(1.0, 0.35, ow);
  float oppLit = mix(0.45 * uNight * 0.6, step(fH(floor(oc) + 7.0), 0.45 * uNight), cellK);
  opp += ow * oppLit * vec3(1.0, 0.68, 0.38) * 0.7 * uNight;
  float ground = 1.0 - smoothstep(vBase - yw, vBase + yw, yAt);
  opp = mix(opp, skyAvg * 0.12, ground);
  // Real glass is never a clean mirror: dust, double glazing and a green edge tint grey the sky down.
  vec3 glassRad = mix(radiance, vec3(dot(radiance, vec3(0.3, 0.55, 0.15))), 0.4) * vec3(0.8, 0.88, 0.86);
  glassRad = mix(glassRad, opp, inC);
  // Panes are never quite coplanar or equally clean.
  glassRad *= 0.88 + 0.24 * fPane;
  radiance = mix(radiance, glassRad, step(0.001, winMask));
  radiance *= mix(0.35 * mix(0.6, 1.0, fSky), 1.0, winMask);
}
#endif`;

/**
 * Point lights (street lamps, the fire light, muzzle flashes) cast no shadows: from outside a building
 * they lit the inside of its far walls and the underside of its upper floor straight through the near
 * wall. A wall fragment inside the building's footprint (`vBox`: its inner faces) gets nothing from a
 * point light outside it. The number of lights is unchanged (no recompiles), and walls lit from
 * outside are unaffected (Lambert already keeps a lamp off the back of the face it lights).
 */
function gatePointLights(chunk: string): string {
  return chunk
    .replace(
      'PointLight pointLight;',
      `PointLight pointLight;
      bool fIn = all(greaterThan(vWPos.xz, vBox.xy + 0.25)) && all(lessThan(vWPos.xz, vBox.zw - 0.25));
      mat3 fViewT = transpose(mat3(viewMatrix));`,
    )
    .replace(
      'getPointLightInfo( pointLight, geometryPosition, directLight );',
      `getPointLightInfo( pointLight, geometryPosition, directLight );
      if (fIn) {
        vec2 fl = (fViewT * (pointLight.position - viewMatrix[3].xyz)).xz;
        if (any(lessThan(fl, vBox.xy)) || any(greaterThan(fl, vBox.zw))) directLight.color = vec3(0.0);
      }`,
    );
}

/** Building wall material: procedural windows (and on Ultra the full photoreal facade). */
export function facadeMaterial(uNight: { value: number }, hd = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.05 });
  if (hd) {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = uNight;
      shader.uniforms.uFTime = facadeTime;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', VERT_PARS).replace('#include <worldpos_vertex>', VERT_MAIN);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', FRAG_PARS)
        .replace('#include <emissivemap_fragment>', FRAG_MAIN)
        .replace('#include <lights_physical_fragment>', FRAG_PHYS)
        // Sun glints off thousands of slightly bowed panes: keep them bright but bounded, or single pixels
        // blow up the half-float buffer and smear the lens streaks across the frame.
        .replace('#include <opaque_fragment>', 'outgoingLight = min(outgoingLight, vec3(4.0));\n#include <opaque_fragment>')
        .replace('#include <lights_fragment_begin>', gatePointLights(THREE.ShaderChunk.lights_fragment_begin.replace(
          'getDirectionalLightInfo( directionalLight, directLight );',
          'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= fSunVis;',
        )))
        .replace('#include <lights_fragment_maps>', FRAG_ENV);
    };
    m.customProgramCacheKey = () => 'facade-hd-4';
    return m;
  }
  const start = (CEILING + 0.6).toFixed(1);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = uNight;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', VERT_PARS).replace('#include <worldpos_vertex>', VERT_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vONormal;\nflat varying float vBase;\nflat varying vec4 vInfo;\nflat varying vec4 vBox;\nuniform float uNight;')
      .replace('#include <lights_fragment_begin>', gatePointLights(THREE.ShaderChunk.lights_fragment_begin))
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float relY = vWPos.y - vBase;
        if (abs(vONormal.y) < 0.5 && relY > ${start} && relY < vInfo.z - 0.2) {
          float u = abs(vONormal.x) > 0.5 ? vWPos.z : vWPos.x;
          vec2 cell = vec2(u / 3.1, (relY - ${start}) / 3.4);
          vec2 f = fract(cell);
          float win = step(0.16, f.x) * step(f.x, 0.84) * step(0.2, f.y) * step(f.y, 0.8);
          float h = fract(sin(dot(floor(cell) + floor(vWPos.xz / 40.0), vec2(12.9898, 78.233))) * 43758.5453);
          vec3 lit = mix(vec3(1.0, 0.72, 0.42), vec3(0.55, 0.85, 1.0), step(0.62, fract(h * 7.3)));
          lit = mix(lit, vec3(1.0, 0.45, 0.85), step(0.93, fract(h * 13.1)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.08, 0.14), win * 0.88);
          float on = step(0.42 - uNight * 0.15, h);
          totalEmissiveRadiance += win * on * lit * (0.25 + uNight * 1.1);
          // Floor slab lines.
          float slab = 1.0 - step(0.04, f.y);
          diffuseColor.rgb *= 1.0 - slab * 0.25;
        }`,
      );
  };
  return m;
}
