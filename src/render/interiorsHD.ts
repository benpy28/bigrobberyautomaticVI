/**
 * Ultra: detailed building interiors (render-only).
 *
 * Every furniture solid from interiors.ts is drawn as a real object that fills exactly the solid's box
 * (so what you bump into is what you see): shelving with stock, drinks coolers, counters with tills,
 * teller screens, desks with monitors, sofas, beds, kitchens, booths, bars, racking with pallets, rails
 * with clothes... plus per-type floors, lined walls with skirting, ceilings with light fittings, front
 * windows and the machines (ATMs, vending, coffee, fountains, jukeboxes, arcade cabinets).
 *
 * Lighting is cheap and baked into the materials: each room has a grid of ceiling lights (the same grid
 * the fittings are placed on) evaluated per pixel as small area-ish point lights through three's own
 * physical BRDF, plus a bounce term; sky light falls off with distance from the front wall (daylight
 * through the door and the shop windows), and street lamps don't shine through walls.
 *
 * Built lazily per map chunk around and ahead of the camera (`stream`, once a frame from the renderer,
 * a few ms a frame; see streamPlan.ts) and dropped
 * again far away; nothing here reads or writes simulation state beyond the static city layout.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Building, City } from '../world/city';
import { CEILING, DOOR_HEIGHT, DOOR_WIDTH, WALL, type Interactable, type Solid } from '../world/interiors';
import { buildVehicle } from './vehicleModel';
import { SPECS, type VehicleKind } from '../vehicle/specs';
import { prof } from './frameProfiler';
import { FrameBudget, planStream, type StreamChunk } from './streamPlan';
import { DESKTOP_ULTRA, type RenderBudget } from './budget';
import { faceYaw, type Piece } from '../world/dressing';
import { lookParts } from './decorLooks';
import { packDoors } from './interiorCull';
import { HOME_CEILING, PART, roomAt, type FloorPlan } from '../world/floorPlan';
import { KINDS, LAMP_KINDS, K_BACK, K_BATH, K_BEDROOM, K_HALL, K_KITCHEN, planned, roomZones, type RoomZone } from './roomZones';

export { interiorKindIndex } from './roomZones';
import { interiorKindIndex } from './roomZones';

/**
 * Ceiling light spacing (m), relative brightness, colour, and whether the fitting is a pendant (also lights
 * sideways), by lamp kind (roomZones.ts): the 12 interior kinds, then a home's kitchen (spots), bathroom / WC
 * (a tube over the mirror), bedroom (one pendant), hall / lobby, and the back of a shop (fluorescent).
 * Living rooms (apartment) get one pendant per ~6 m.
 */
export const LAMP_SPACING = [3.0, 2.6, 3.0, 3.2, 3.0, 3.0, 2.4, 3.0, 3.0, 6.0, 5.0, 2.0, 1.7, 20.0, 20.0, 3.2, 3.4];
export const LAMP_LEVEL = [1.15, 0.95, 0.9, 1.35, 1.15, 1.0, 0.95, 0.35, 1.05, 0.95, 0.95, 0.8, 0.5, 1.0, 0.85, 0.75, 1.0];
export const LAMP_COLOR: [number, number, number][] = [
  [1.0, 0.97, 0.93], [1.0, 0.88, 0.72], [1.0, 0.9, 0.8], [1.0, 0.98, 0.95], [0.97, 0.99, 1.0], [0.96, 0.98, 1.0],
  [1.0, 0.8, 0.58], [0.8, 0.4, 1.0], [1.0, 0.96, 0.9], [1.0, 0.78, 0.55], [1.0, 0.93, 0.82], [1.0, 0.86, 0.68],
  [1.0, 0.9, 0.78], [0.95, 0.98, 1.0], [1.0, 0.8, 0.6], [1.0, 0.86, 0.7], [0.94, 0.98, 1.0],
];
export const LAMP_PENDANT = [0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0, 0, 1, 0, 0];
/** Ceiling light intensity by day / by night (the exposure opens up at night, so lamps read brighter). */
export const LAMP_DAY = 3.6;
export const LAMP_NIGHT = 1.7;
export const LAMP_Y = CEILING - 0.08;
/** Lamp height in a home (floorPlan.ts HOME_CEILING): roomB.y carries CODE_LOW. */
export const LAMP_Y_LOW = HOME_CEILING - 0.08;

/** Lamp grid of a room: the same formula as the shader. */
function lampGrid(kind: number, minX: number, minZ: number, maxX: number, maxZ: number): { x: number; z: number }[] {
  const s = LAMP_SPACING[kind];
  const nx = Math.max(1, Math.floor((maxX - minX) / s + 0.5));
  const nz = Math.max(1, Math.floor((maxZ - minZ) / s + 0.5));
  const sx = (maxX - minX) / nx;
  const sz = (maxZ - minZ) / nz;
  const out: { x: number; z: number }[] = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) out.push({ x: minX + (i + 0.5) * sx, z: minZ + (j + 0.5) * sz });
  return out;
}

const glslArr = (a: number[]) => `float[${a.length}](${a.map((v) => v.toFixed(3)).join(',')})`;

// ---------------------------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------------------------

const VERT_PARS = /* glsl */ `
attribute vec4 aRoomA;
attribute vec4 aRoomB;
flat varying vec4 vRoomA;
flat varying vec4 vRoomB;
varying vec3 vIW;
varying vec3 vObj;
varying vec3 vObjN;
flat varying vec3 vSize;
flat varying vec3 vICol;`;

const VERT_BEGIN = /* glsl */ `
vSize = vec3(1.0);
#ifdef USE_INSTANCING
  vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
#endif
vObj = position * vSize;
vObjN = normal;
vRoomA = aRoomA;
vRoomB = aRoomB;
vICol = vec3(1.0);
#ifdef USE_INSTANCING_COLOR
  vICol = instanceColor;
#endif
{
  vec4 iwp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    iwp = instanceMatrix * iwp;
  #endif
  vIW = (modelMatrix * iwp).xyz;
}`;

const FRAG_PARS = /* glsl */ `
uniform float uINight;
uniform int uILoop0; // never set: 0 (keeps the lamp loop a loop, see lampGLSL)
uniform float uITime;
flat varying vec4 vRoomA;
flat varying vec4 vRoomB;
varying vec3 vIW;
varying vec3 vObj;
varying vec3 vObjN;
flat varying vec3 vSize;
flat varying vec3 vICol;
float iH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float iH3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float iN(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(iH(i), iH(i + vec2(1.0, 0.0)), f.x), mix(iH(i + vec2(0.0, 1.0)), iH(i + vec2(1.0, 1.0)), f.x), f.y);
}
float iF(vec2 p) { return iN(p) * 0.5 + iN(p * 2.03 + 7.1) * 0.25 + iN(p * 4.07 + 3.3) * 0.125 + iN(p * 8.1 + 1.7) * 0.0625; }
/** Thin line (0..1) every 'period' at 'w' width, box-filtered. */
float iLine(float x, float period, float w) {
  float fw = max(fwidth(x), 1e-4);
  float d = abs(fract(x / period + 0.5) - 0.5) * period;
  return 1.0 - smoothstep(w * 0.5 - fw, w * 0.5 + fw, d);
}
/** A generic product label (no real brands): split background, a logo roundel, lines of "text",
 *  sometimes a barcode panel and a promo flash. uv in 0..1 over the label, h a per-product hash. */
vec3 iLabel(vec2 uv, vec3 base, float h) {
  vec3 inv = vec3(1.0) - base * 0.75;
  vec3 c = base;
  float t = fract(h * 7.31);
  if (t < 0.33) c = mix(base, base * 0.5, step(0.64 + 0.12 * h, uv.y));
  else if (t < 0.66) c = mix(vec3(0.94, 0.93, 0.9), base, step(abs(uv.y - 0.55), 0.1 + 0.1 * h));
  else c = mix(base, inv, step(abs(uv.y - uv.x * 0.5 - 0.2 - 0.25 * h), 0.07));
  vec2 lc = vec2(0.5 + 0.3 * (fract(h * 13.1) - 0.5), 0.7);
  vec2 ld = (uv - lc) * vec2(1.0, 1.7 + fract(h * 2.9));
  float lb = 1.0 - smoothstep(0.14, 0.16, length(ld));
  vec3 logoC = fract(h * 3.7) < 0.5 ? vec3(0.96, 0.95, 0.9) : inv;
  c = mix(c, logoC, lb);
  c = mix(c, base * 0.55, (1.0 - smoothstep(0.07, 0.09, length(ld))) * step(0.5, fract(h * 5.3)));
  float row = floor(uv.y * 26.0);
  float txt = step(0.26, uv.y) * step(uv.y, 0.47) * step(0.12, uv.x) * step(uv.x, 0.88) * step(0.45, fract(uv.y * 26.0))
    * step(0.3, iH(vec2(floor(uv.x * (14.0 + 10.0 * h)), row) + h));
  vec3 ink = dot(c, vec3(0.3, 0.59, 0.11)) > 0.45 ? vec3(0.07) : vec3(0.95);
  c = mix(c, ink, txt * 0.85);
  // Name block.
  c = mix(c, ink, step(0.15, uv.x) * step(uv.x, 0.85) * step(abs(uv.y - 0.52), 0.025) * step(0.25, iH(vec2(floor(uv.x * 9.0), h))) * 0.9);
  if (fract(h * 11.3) > 0.55) {
    float bp = step(0.62, uv.x) * step(uv.x, 0.92) * step(0.04, uv.y) * step(uv.y, 0.17);
    c = mix(c, vec3(0.96), bp);
    float bars = bp * step(0.08, uv.y) * step(0.5, iH(vec2(floor(uv.x * 140.0), 1.0)));
    c = mix(c, vec3(0.05), bars);
  }
  if (fract(h * 17.7) < 0.2) {
    float fl = step(uv.x + (1.0 - uv.y) * 0.9, 0.28);
    c = mix(c, fract(h * 23.0) < 0.5 ? vec3(1.0, 0.82, 0.05) : vec3(0.85, 0.08, 0.06), fl);
  }
  return c;
}
/** Wrap-around coordinate on a lathe/cylinder part: 0.5 at the front (+z). */
float iWrap() { return atan(vObj.x, vObj.z) / 6.2832 + 0.5; }
/** The object's face as 2D coords (metres, centred) and which axis it faces along. */
vec2 iFace(out float ax) {
  vec3 n = abs(vObjN);
  if (n.z > 0.5) { ax = 2.0; return vObj.xy; }
  if (n.x > 0.5) { ax = 0.0; return vObj.zy; }
  ax = 1.0; return vObj.xz;
}`;

/** Per-kind floor: returns albedo and roughness. k = interior index, w = world xz, dep = along the room depth. */
const FLOOR_GLSL = /* glsl */ `
vec4 iFloor(int k, vec2 w, float seed, bool alongX) {
  vec2 q = alongX ? w.yx : w; // q.y runs along the room depth
  vec3 c; float r;
  if (k == 0) { // store: vinyl composite tiles
    vec2 t = floor(q / 0.6);
    c = mix(vec3(0.78, 0.77, 0.73), vec3(0.72, 0.72, 0.69), step(0.5, iH(t + seed)));
    c *= 0.94 + 0.12 * iN(q * 9.0 + t * 3.1);
    c = mix(c, vec3(0.45, 0.45, 0.43), max(iLine(q.x, 0.6, 0.006), iLine(q.y, 0.6, 0.006)) * 0.6);
    r = 0.34;
  } else if (k == 1) { // bank: marble slabs with veins
    vec2 t = floor(q / 0.9);
    vec2 p = q * 1.3 + t * 5.3;
    float v = abs(sin((p.x + p.y) * 2.0 + iF(p * 1.5) * 7.0));
    vec3 base = mix(vec3(0.86, 0.82, 0.74), vec3(0.8, 0.76, 0.7), iH(t));
    c = mix(base * 0.72, base, smoothstep(0.0, 0.18, v));
    c = mix(c, vec3(0.55, 0.5, 0.45), max(iLine(q.x, 0.9, 0.004), iLine(q.y, 0.9, 0.004)) * 0.5);
    r = 0.16;
  } else if (k == 2 || k == 7) { // gun store, club: sealed concrete
    float n = iF(q * 0.7 + seed * 9.0);
    c = (k == 7 ? vec3(0.12, 0.11, 0.13) : vec3(0.36, 0.35, 0.33)) * (0.8 + 0.4 * n);
    c *= 1.0 - 0.25 * iLine(q.x, 4.0, 0.008);
    r = k == 7 ? 0.26 : 0.42;
  } else if (k == 3) { // dealership: big porcelain tiles
    vec2 t = floor(q / 1.2);
    c = vec3(0.86, 0.86, 0.85) * (0.97 + 0.05 * iH(t)) * (0.97 + 0.04 * iN(q * 3.0));
    c = mix(c, vec3(0.6), max(iLine(q.x, 1.2, 0.004), iLine(q.y, 1.2, 0.004)) * 0.5);
    r = 0.15;
  } else if (k == 4) { // hospital: sheet vinyl with fleck
    c = vec3(0.74, 0.8, 0.78) * (0.95 + 0.06 * iN(q * 2.0));
    float fl = step(0.93, iH(floor(q * 60.0)));
    c = mix(c, vec3(0.5, 0.56, 0.55), fl * 0.6);
    c *= 1.0 - 0.15 * iLine(q.x, 2.0, 0.004);
    r = 0.3;
  } else if (k == 5) { // police: VCT tiles in two greys
    vec2 t = floor(q / 0.3);
    c = mix(vec3(0.52, 0.55, 0.58), vec3(0.42, 0.45, 0.5), step(0.6, iH(t)));
    c *= 0.93 + 0.1 * iN(q * 12.0);
    c = mix(c, vec3(0.3), max(iLine(q.x, 0.3, 0.003), iLine(q.y, 0.3, 0.003)) * 0.4);
    r = 0.36;
  } else if (k == 6) { // diner: checkerboard
    vec2 t = floor(q / 0.3);
    float ch = mod(t.x + t.y, 2.0);
    c = mix(vec3(0.84, 0.83, 0.8), vec3(0.07, 0.07, 0.08), ch);
    c *= 0.9 + 0.12 * iF(q * 2.0 + seed);
    r = 0.26 + 0.12 * iN(q * 0.8);
  } else if (k == 8) { // office: carpet tiles, quarter-turned
    vec2 t = floor(q / 0.5);
    bool turn = mod(t.x + t.y, 2.0) > 0.5;
    vec2 fq = turn ? q.yx : q;
    float fib = iN(vec2(fq.x * 90.0, fq.y * 14.0));
    c = vec3(0.3, 0.33, 0.37) * (0.85 + 0.25 * fib) * (0.95 + 0.08 * iH(t));
    r = 0.95;
  } else if (k == 9 || k == 11) { // apartment, boutique: wooden boards
    float bw = k == 9 ? 0.14 : 0.2;
    float row = floor(q.x / bw);
    float len = 1.2 + 1.2 * iH(vec2(row, 3.0));
    float along = q.y + iH(vec2(row, 7.0)) * 3.0;
    float plank = floor(along / len);
    float h = iH(vec2(row, plank));
    vec3 wood = k == 9 ? mix(vec3(0.42, 0.27, 0.15), vec3(0.55, 0.37, 0.21), h) : mix(vec3(0.72, 0.6, 0.45), vec3(0.8, 0.69, 0.54), h);
    // homes: the boards' tone by room (dark walnut .. pale oak)
    if (k == 9) wood = mix(wood, mix(vec3(0.7, 0.56, 0.4), vec3(0.3, 0.19, 0.12), step(0.5, seed)) * (0.9 + 0.2 * h), abs(seed - 0.5) * 1.2);
    float g = iN(vec2(q.x * 60.0, along * 2.0 + h * 10.0));
    wood *= 0.85 + 0.25 * g;
    wood *= 0.9 + 0.1 * sin(along * 14.0 + iN(vec2(q.x * 30.0, along)) * 6.0);
    float seam = max(iLine(q.x, bw, 0.003), iLine(along, len, 0.003));
    c = mix(wood, wood * 0.4, seam);
    r = k == 9 ? 0.4 : 0.34;
  } else if (k == 12) { // kitchen: ceramic tiles, colour and size by room (cream, grey, terracotta, a black and white check)
    float ts = seed < 0.5 ? 0.3 : 0.45;
    vec2 t = floor(q / ts);
    float sv = fract(seed * 7.0);
    vec3 a = sv < 0.25 ? vec3(0.86, 0.82, 0.74) : sv < 0.5 ? vec3(0.62, 0.62, 0.6) : sv < 0.75 ? vec3(0.66, 0.38, 0.26) : vec3(0.9, 0.9, 0.88);
    vec3 b2 = sv >= 0.75 ? vec3(0.08, 0.08, 0.09) : a * 0.93;
    c = mix(a, b2, sv >= 0.75 ? mod(t.x + t.y, 2.0) : step(0.6, iH(t + seed)));
    c *= 0.95 + 0.08 * iN(q * 7.0 + t);
    c = mix(c, vec3(0.42, 0.4, 0.38), max(iLine(q.x, ts, 0.005), iLine(q.y, ts, 0.005)) * 0.7);
    r = 0.28;
  } else if (k == 13) { // bathroom: small mosaic tiles (white, pale blue, sea green, slate)
    vec2 t = floor(q / 0.1);
    float sv = fract(seed * 5.0);
    vec3 a = sv < 0.3 ? vec3(0.92, 0.92, 0.9) : sv < 0.55 ? vec3(0.7, 0.8, 0.86) : sv < 0.8 ? vec3(0.62, 0.78, 0.72) : vec3(0.36, 0.38, 0.42);
    c = a * (0.9 + 0.12 * iH(t + seed));
    c = mix(c, vec3(0.75, 0.75, 0.72), max(iLine(q.x, 0.1, 0.004), iLine(q.y, 0.1, 0.004)) * 0.8 * (1.0 - smoothstep(0.008, 0.025, max(fwidth(q.x), fwidth(q.y)))));
    r = 0.22;
  } else if (k == 14) { // bedroom: carpet (oatmeal, grey-blue, sage, dusky rose)
    float sv = fract(seed * 3.0);
    vec3 a = sv < 0.3 ? vec3(0.7, 0.64, 0.55) : sv < 0.55 ? vec3(0.5, 0.55, 0.62) : sv < 0.8 ? vec3(0.55, 0.6, 0.5) : vec3(0.66, 0.52, 0.52);
    float fib = iN(q * 70.0) * 0.6 + iN(q * 23.0) * 0.4;
    c = a * (0.86 + 0.24 * fib) * (0.95 + 0.08 * iF(q * 0.6 + seed));
    r = 0.97;
  } else if (k == 15) { // hall / lobby: terrazzo, or a black and white hall check
    if (seed < 0.5) {
      vec3 a = vec3(0.78, 0.76, 0.72);
      float ch = step(0.86, iH(floor(q * 45.0)));
      c = mix(a * (0.94 + 0.08 * iN(q * 3.0)), mix(vec3(0.35, 0.32, 0.3), vec3(0.6, 0.45, 0.35), iH(floor(q * 45.0) + 3.0)), ch * 0.7);
      c = mix(c, vec3(0.55, 0.5, 0.42), max(iLine(q.x, 1.0, 0.004), iLine(q.y, 1.0, 0.004)) * 0.6);
      r = 0.2;
    } else {
      vec2 t = floor((q + q.yx * vec2(1.0, -1.0)) / 0.36);
      c = mix(vec3(0.88, 0.86, 0.82), vec3(0.1, 0.1, 0.11), mod(t.x + t.y, 2.0)) * (0.94 + 0.08 * iN(q * 5.0));
      r = 0.24;
    }
  } else if (k == 16) { // back of house: scuffed safety vinyl
    c = vec3(0.42, 0.46, 0.44) * (0.9 + 0.12 * iN(q * 1.5 + seed)) * (0.95 + 0.08 * step(0.9, iH(floor(q * 50.0))));
    c *= 1.0 - 0.15 * smoothstep(0.55, 0.8, iF(q * 0.4 + 5.0));
    r = 0.5;
  } else { // warehouse: power-floated concrete with saw cuts and stains, a yellow aisle line
    float n = iF(q * 0.5 + seed * 7.0);
    c = vec3(0.47, 0.46, 0.44) * (0.75 + 0.45 * n);
    c *= 1.0 - 0.3 * max(iLine(q.x, 5.0, 0.006), iLine(q.y, 5.0, 0.006));
    c *= 1.0 - 0.25 * smoothstep(0.6, 0.85, iF(q * 0.25 + 3.0));
    r = 0.7;
  }
  // Authored as display colours: to linear.
  return vec4(c * c, r);
}`;

/** Lined walls: paint colour from the instance; below the dado line a material per kind. y = height over the floor. */
const WALL_GLSL = /* glsl */ `
vec4 iWall(int k, vec3 base, float u, float y, float seed) {
  vec3 c = base * (0.96 + 0.05 * iN(vec2(u * 3.0, y * 3.0)));
  float r = 0.75;
  bool ov = false;
  if (k == 6 || (k == 4 && y < 1.2) || (k == 0 && seed < 0.3)) {
    // Subway tiles up to the dado (diner: whole height below 1.4 in white, then paint).
    float top = k == 6 ? 1.35 : 1.2;
    if (y < top) {
      float row = floor(y / 0.15);
      float uu = u + mod(row, 2.0) * 0.15;
      vec3 tile = (k == 6 ? vec3(0.9, 0.9, 0.86) : vec3(0.85, 0.9, 0.88)) * (0.95 + 0.05 * iH(vec2(floor(uu / 0.3), row)));
      float gr = max(iLine(uu, 0.3, 0.005), iLine(y, 0.15, 0.005));
      c = mix(tile, vec3(0.6, 0.6, 0.57), gr);
      r = 0.2 + 0.5 * gr;
      ov = true;
    }
    if (abs(y - top) < 0.04) { c = k == 6 ? vec3(0.55, 0.06, 0.08) : vec3(0.3, 0.5, 0.5); r = 0.3; ov = true; }
  } else if (k == 1 || (k == 8 && seed > 0.6)) {
    // Wood panelling below 1.1 m (bank, some offices).
    if (y < 1.1) {
      float st = iLine(u, 0.9, 0.06);
      float rail = max(1.0 - smoothstep(0.02, 0.05, abs(y - 1.07)), 1.0 - smoothstep(0.03, 0.06, abs(y - 0.12)));
      vec3 wd = vec3(0.3, 0.18, 0.1) * (0.85 + 0.25 * iN(vec2(u * 2.0, y * 40.0)));
      c = mix(wd, wd * 1.25, max(st, rail));
      c *= 1.0 - 0.3 * (iLine(u + 0.06, 0.9, 0.008) + iLine(u - 0.06, 0.9, 0.008));
      r = 0.4;
      ov = true;
    }
  } else if (k == 5) {
    if (y < 1.2) { c = vec3(0.24, 0.3, 0.4) * (0.95 + 0.05 * iN(vec2(u * 4.0, y * 4.0))); ov = true; }
    if (abs(y - 1.2) < 0.03) { c = vec3(0.12); ov = true; }
  } else if (k == 13) {
    // Bathroom: tiles to 1.2 m (or to the ceiling), colour by room.
    float top = seed > 0.55 ? 9.0 : 1.2;
    if (y < top) {
      float sv = fract(seed * 5.0);
      vec3 tc = sv < 0.4 ? vec3(0.93, 0.93, 0.91) : sv < 0.6 ? vec3(0.72, 0.82, 0.86) : sv < 0.8 ? vec3(0.66, 0.8, 0.74) : vec3(0.32, 0.34, 0.38);
      float row = floor(y / 0.15);
      float uu = u + mod(row, 2.0) * (seed > 0.3 ? 0.15 : 0.0);
      vec3 tile = tc * (0.95 + 0.05 * iH(vec2(floor(uu / 0.3), row)));
      // (grout fades out once a tile is a few pixels: it beat into broad stripes)
      float gr = max(iLine(uu, 0.3, 0.004), iLine(y, 0.15, 0.004)) * (1.0 - smoothstep(0.012, 0.04, fwidth(y)));
      c = mix(tile, vec3(0.7, 0.7, 0.68), gr);
      r = 0.18 + 0.5 * gr;
      ov = true;
    }
    if (top < 2.0 && abs(y - top) < 0.025) { c = vec3(0.85); r = 0.3; ov = true; }
  } else if (k == 12 && y > 0.9 && y < 1.5 && seed < 0.6) {
    // Kitchen: a tiled splashback band behind the worktops.
    float row = floor(y / 0.075);
    float uu = u + mod(row, 2.0) * 0.075;
    vec3 tile = mix(vec3(0.93, 0.93, 0.9), vec3(0.5, 0.62, 0.6), step(0.3, seed)) * (0.95 + 0.06 * iH(vec2(floor(uu / 0.15), row)));
    c = mix(tile, vec3(0.62), max(iLine(uu, 0.15, 0.004), iLine(y, 0.075, 0.004)) * (1.0 - smoothstep(0.006, 0.02, fwidth(y))));
    r = 0.2;
    ov = true;
  } else if (k == 14 && seed < 0.6) {
    // Bedroom wallpaper: a small floral repeat or broad stripes.
    if (seed < 0.3) {
      vec2 m = vec2(fract(u / 0.24 + 0.5 * step(0.5, fract(y / 0.48))) - 0.5, fract(y / 0.24) - 0.5);
      float fl = 1.0 - smoothstep(0.06, 0.1, length(m) + 0.03 * sin(atan(m.y, m.x) * 5.0));
      c = mix(c, c * vec3(0.78, 0.72, 0.8), fl * 0.6);
    } else {
      c *= 0.9 + 0.1 * step(0.5, fract(u / 0.5));
      c *= 1.0 - 0.08 * iLine(u, 0.5, 0.01);
    }
    r = 0.82;
  } else if (k == 15 && seed > 0.35) {
    // Hall: darker paint below a dado rail.
    if (y < 0.95) c *= 0.62;
    if (abs(y - 0.95) < 0.025) { c = vec3(0.92, 0.9, 0.86); r = 0.35; ov = true; }
  } else if (k == 10 || k == 2 || k == 16) {
    // Painted blockwork.
    float row = floor(y / 0.2);
    float uu = u + mod(row, 2.0) * 0.2;
    float j = max(iLine(uu, 0.4, 0.01), iLine(y, 0.2, 0.01));
    c *= (0.93 + 0.08 * iH(vec2(floor(uu / 0.4), row))) * (1.0 - 0.25 * j);
    r = 0.9;
  } else if (k == 7) {
    // Acoustic panels.
    float j = max(iLine(u, 1.2, 0.012), iLine(y, 0.6, 0.012));
    c *= (0.85 + 0.3 * iN(vec2(u * 30.0, y * 30.0))) * (1.0 - 0.6 * j);
    r = 0.95;
  } else if (k == 9 && seed < 0.2) {
    // Wallpaper: a damask-like lozenge repeat.
    vec2 m = vec2(fract(u / 0.36) - 0.5, fract(y / 0.5 + 0.5 * step(0.5, fract(u / 0.72))) - 0.5);
    float lz = 1.0 - smoothstep(0.18, 0.22, abs(m.x) * 1.4 + abs(m.y));
    c *= 0.9 + 0.1 * lz;
    r = 0.8;
  } else if (k == 9 && seed < 0.5) {
    // Wallpaper: soft stripes with a small repeat motif.
    float s = smoothstep(0.3, 0.5, abs(fract(u / 0.16) - 0.5) * 2.0);
    vec2 m = vec2(fract(u / 0.32) - 0.5, fract(y / 0.32) - 0.5);
    float dot1 = 1.0 - smoothstep(0.05, 0.08, length(m));
    c *= 0.92 + 0.08 * s;
    c = mix(c, c * 0.8, dot1 * 0.5);
    r = 0.8;
  }
  if (ov) c *= c;
  return vec4(c, r);
}`;

const CEIL_GLSL = /* glsl */ `
vec4 iCeil(int k, vec2 w) {
  vec3 c; float r = 0.9;
  if (k == 0 || k == 2 || k == 4 || k == 5 || k == 8 || k == 16) {
    // Suspended ceiling: mineral tiles on a T-bar grid.
    vec2 t = floor(w / 0.6);
    c = vec3(0.86, 0.86, 0.84) * (0.92 + 0.08 * iN(w * 40.0)) * (0.97 + 0.04 * iH(t));
    float g = max(iLine(w.x, 0.6, 0.024), iLine(w.y, 0.6, 0.024));
    c = mix(c, vec3(0.78, 0.78, 0.77), g);
  } else if (k == 7 || k == 10) {
    // Exposed: dark deck with joists.
    c = (k == 7 ? vec3(0.05, 0.05, 0.06) : vec3(0.36, 0.36, 0.35)) * (0.85 + 0.2 * iN(w * 2.0));
    c *= 1.0 - 0.4 * iLine(w.x, 1.2, 0.12);
  } else {
    c = vec3(0.9, 0.89, 0.86) * (0.97 + 0.03 * iN(w * 3.0));
  }
  return vec4(c * c, r);
}`;

/** Interior lighting: replaces lights_fragment_end. */
function lampGLSL(): string {
  return /* glsl */ `
{
  int lk = int(vRoomB.z + 0.5);
  float LSP[${LAMP_KINDS}] = ${glslArr(LAMP_SPACING)};
  float LLV[${LAMP_KINDS}] = ${glslArr(LAMP_LEVEL)};
  float LPD[${LAMP_KINDS}] = ${glslArr(LAMP_PENDANT)};
  vec3 LCL[${LAMP_KINDS}] = vec3[${LAMP_KINDS}](${LAMP_COLOR.map((c) => `vec3(${c.map((v) => v.toFixed(3)).join(',')})`).join(',')});
  float spc = LSP[lk];
  vec3 lc = LCL[lk] * LLV[lk] * mix(${LAMP_DAY.toFixed(2)}, ${LAMP_NIGHT.toFixed(2)}, uINight);
  // Daylight and the sky reflection fade with distance from the front wall (the door and shop windows).
  // (roomB.y: the door side, +4 a low home ceiling, +8 a room with no window to the street: roomZones.ts)
  float sd = mod(vRoomB.y, 4.0);
  float dF = sd < 0.5 ? vIW.x - vRoomA.x : sd < 1.5 ? vRoomA.z - vIW.x : sd < 2.5 ? vIW.z - vRoomA.y : vRoomA.w - vIW.z;
  float indoor = vRoomB.y > 7.5 ? 0.12 : mix(0.14, 0.8, exp(-max(dF, 0.0) / 2.0));
  irradiance *= indoor;
  iblIrradiance *= indoor;
  radiance *= indoor;
  vec2 rmin = vRoomA.xy;
  vec2 rs = max(vRoomA.zw - vRoomA.xy, vec2(0.5));
  vec2 nn = max(vec2(1.0), floor(rs / spc + 0.5));
  vec2 sp = rs / nn;
  vec2 cell = clamp(floor((vIW.xz - rmin) / sp), vec2(0.0), nn - 1.0);
  float ly = vRoomB.x + (mod(vRoomB.y, 8.0) > 3.5 ? ${LAMP_Y_LOW.toFixed(3)} : ${LAMP_Y.toFixed(3)});
  // The 3 x 3 lamps round the fragment's cell, row by row, as ONE loop from a uniform nobody sets (0):
  // nested constant loops were unrolled into nine inlined copies of the lighting maths per program.
  for (int k = uILoop0; k < 9; k++) {
    {
      vec2 cc = cell + vec2(float(k - (k / 3) * 3 - 1), float(k / 3 - 1));
      if (cc.x < 0.0 || cc.y < 0.0 || cc.x > nn.x - 1.0 || cc.y > nn.y - 1.0) continue;
      vec2 lxz = rmin + (cc + 0.5) * sp;
      vec3 L = vec3(lxz.x, ly, lxz.y) - vIW;
      float r2 = dot(L, L);
      vec3 ld = L * inversesqrt(max(r2, 1e-4));
      float em = LPD[lk] > 0.5 ? 0.3 + 0.7 * max(ld.y, 0.0) : max(ld.y, 0.0);
      IncidentLight il;
      il.color = lc * em / (r2 + 0.45);
      il.direction = normalize((viewMatrix * vec4(ld, 0.0)).xyz);
      il.visible = true;
      RE_Direct(il, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
      // The fitting's own spill: diffusers and shades throw some light sideways across the ceiling round
      // them, a soft halo (without it every panel sat in a dark grey void).
      float hy = ly - vIW.y;
      if (hy < 0.6) {
        float hd2 = dot(L.xz, L.xz);
        irradiance += lc * (LPD[lk] > 0.5 ? 0.45 : 0.28) * exp(-hd2 / (0.35 * spc * spc)) * smoothstep(0.6, 0.0, hy);
      }
    }
  }
  // Bounce light off the floor and walls: brighter facing down/sideways than up at the ceiling... and vice versa.
  // (The ceiling still gets a fair share: the lit floor and walls light it, as in any room.)
  vec3 wn = inverseTransformDirection(geometryNormal, viewMatrix);
  irradiance += lc * (3.6 / max(sp.x * sp.y, 4.0)) * (0.56 + 0.24 * wn.y);
}
#include <lights_fragment_end>`;
}

type Pattern = 'none' | 'wood' | 'fabric' | 'floor' | 'wall' | 'ceil' | 'prodBox' | 'prodCan' | 'bottle' | 'art' | 'rug' | 'leaf' | 'book' | 'metalBrushed' | 'pouch' | 'tag' | 'peg' | 'cloth' | 'pbottle' | 'jar' | 'tub';

function patternGLSL(p: Pattern): string {
  switch (p) {
    case 'floor':
      return `{
        vec4 f = iFloor(int(vRoomB.z + 0.5), vIW.xz, vRoomB.w, mod(vRoomB.y, 4.0) < 1.5);
        diffuseColor.rgb = f.rgb; patRough = f.a;
      }`;
    case 'wall':
      return `{
        float u = abs(vObjN.x) > 0.5 ? vIW.z : vIW.x;
        vec4 f = iWall(int(vRoomB.z + 0.5), diffuseColor.rgb, u, vIW.y - vRoomB.x, vRoomB.w);
        diffuseColor.rgb = f.rgb; patRough = f.a;
      }`;
    case 'ceil':
      return `{
        vec4 f = iCeil(int(vRoomB.z + 0.5), vIW.xz);
        diffuseColor.rgb = f.rgb; patRough = f.a;
      }`;
    case 'wood':
      return `{
        // Grain runs along the longest side of the part.
        vec3 s = vSize;
        vec3 p = vObj;
        float along = s.x >= s.z && s.x >= s.y ? p.x : s.z >= s.y ? p.z : p.y;
        float across = s.x >= s.z && s.x >= s.y ? p.y + p.z : s.z >= s.y ? p.x + p.y : p.x + p.z;
        float g = iN(vec2(along * 1.5, across * 40.0 + vICol.r * 20.0));
        float ring = sin(across * 90.0 + iN(vec2(along * 3.0, across * 8.0)) * 8.0);
        diffuseColor.rgb *= 0.82 + 0.2 * g + 0.06 * ring;
      }`;
    case 'fabric':
      return `{
        float ax; vec2 f = iFace(ax);
        float weave = iN(f * 260.0) * 0.5 + iN(f * 31.0) * 0.5;
        diffuseColor.rgb *= 0.86 + 0.2 * weave;
        // Seams and piping darken the edges of cushions.
        vec3 e = abs(vObj) / max(vSize * 0.5, vec3(1e-3));
        float edge = smoothstep(0.86, 1.0, max(max(e.x * step(0.5, 1.0 - abs(vObjN.x)), e.y * step(0.5, 1.0 - abs(vObjN.y))), e.z * step(0.5, 1.0 - abs(vObjN.z))));
        diffuseColor.rgb *= 1.0 - 0.25 * edge;
      }`;
    case 'leaf':
      return `{
        float n = iN(vObj.xy * 23.0 + vObj.z * 11.0 + vICol.g * 9.0);
        diffuseColor.rgb *= 0.65 + 0.6 * n;
      }`;
    case 'prodBox':
      return `{
        // Card packaging: a label on the front, a printed side panel, plain top.
        float ax; vec2 f = iFace(ax);
        vec2 hs = ax > 1.5 ? vSize.xy : ax < 0.5 ? vSize.zy : vSize.xz;
        vec2 uv = f / max(hs, vec2(1e-3)) + 0.5;
        float h = iH(vICol.rg * 31.0 + vICol.b * 3.0);
        vec3 c = diffuseColor.rgb;
        if (ax > 1.5) c = iLabel(uv, c, h);
        else if (ax < 0.5) {
          c = mix(c, vec3(0.93), step(0.15, uv.x) * step(uv.x, 0.85) * step(0.1, uv.y) * step(uv.y, 0.5));
          c = mix(c, vec3(0.1), step(0.18, uv.x) * step(uv.x, 0.82) * step(0.13, uv.y) * step(uv.y, 0.47) * step(0.6, fract(uv.y * 30.0)) * 0.7);
        } else c *= 0.85;
        diffuseColor.rgb = c;
      }`;
    case 'pouch':
      return `{
        // Glossy printed film pack: label on both faces, crimped seals plain.
        float y = vObj.y / max(vSize.y, 1e-3) + 0.5;
        float x = vObj.x / max(vSize.x, 1e-3) + 0.5;
        float h = iH(vICol.rg * 29.0 + vICol.b * 5.0);
        vec3 c = diffuseColor.rgb;
        if (abs(vObjN.z) > 0.3) c = iLabel(vec2(x, (y - 0.06) / 0.82), c, h);
        c = mix(c, c * 0.75 + 0.15, step(0.9, y) + step(y, 0.04));
        diffuseColor.rgb = c;
      }`;
    case 'tag':
      return `{
        // Shelf-edge price strip: tickets every so often, a few yellow promos and red offers.
        float ax; vec2 f = iFace(ax);
        vec3 c = diffuseColor.rgb;
        if (ax > 1.5) {
          float cell = floor((f.x + 50.0) / 0.34);
          float lx = fract((f.x + 50.0) / 0.34);
          float hh = iH(vec2(cell, vICol.r * 10.0 + vIW.y));
          float tag = step(0.08, lx) * step(lx, 0.33);
          vec3 tc = hh < 0.18 ? vec3(1.0, 0.85, 0.1) : hh < 0.26 ? vec3(0.9, 0.12, 0.08) : vec3(0.97);
          c = mix(c, tc, tag);
          float tl = (lx - 0.08) / 0.25;
          float ty = f.y / max(vSize.y, 1e-3) + 0.5;
          vec3 ink = hh > 0.18 && hh < 0.26 ? vec3(1.0) : vec3(0.05);
          float dig = tag * step(0.45, tl) * step(tl, 0.92) * step(0.3, ty) * step(ty, 0.8) * step(0.25, iH(vec2(floor(tl * 7.0), cell)));
          float nm = tag * step(0.08, tl) * step(tl, 0.4) * step(0.55, ty) * step(ty, 0.75) * step(0.4, iH(vec2(floor(tl * 12.0), cell + 5.0)));
          float bc = tag * step(0.08, tl) * step(tl, 0.4) * step(0.12, ty) * step(ty, 0.4) * step(0.5, iH(vec2(floor(tl * 40.0), cell + 3.0)));
          c = mix(c, ink, max(max(dig, nm), bc) * 0.9);
        }
        diffuseColor.rgb = c;
      }`;
    case 'peg':
      return `{
        // Pegboard: a grid of holes.
        float ax; vec2 f = iFace(ax);
        vec2 g = fract(f / 0.025) - 0.5;
        float hole = 1.0 - smoothstep(0.16, 0.24, length(g));
        diffuseColor.rgb *= 1.0 - 0.75 * hole * step(1.5, ax);
      }`;
    case 'cloth':
      return `{
        // Hanging fabric: soft vertical folds and a fine weave.
        float fold = sin(vObj.z * 55.0 + iN(vObj.zy * 9.0) * 5.0) * 0.5 + 0.5;
        diffuseColor.rgb *= 0.78 + 0.22 * fold;
        diffuseColor.rgb *= 0.9 + 0.15 * iN(vObj.zy * 300.0);
        diffuseColor.rgb *= 0.85 + 0.15 * smoothstep(-0.5, 0.3, vObj.y / max(vSize.y, 1e-3));
      }`;
    case 'prodCan':
      return `{
        // Drinks can: printed wrap, bare aluminium rims and lid.
        float y = vObj.y / max(vSize.y, 1e-3) + 0.5;
        float h = iH(vICol.rg * 17.0 + vICol.b);
        vec3 c = diffuseColor.rgb;
        vec2 uv = vec2(fract((iWrap() - 0.5) * 2.0 + 0.5), (y - 0.1) / 0.78);
        c = iLabel(uv, c, h);
        float rim = step(y, 0.08) + step(0.9, y);
        c = mix(c, vec3(0.78, 0.79, 0.81), clamp(rim, 0.0, 1.0));
        if (vObjN.y > 0.5) c = vec3(0.72, 0.73, 0.75);
        diffuseColor.rgb = c;
        patMetal = mix(0.35, 0.95, clamp(rim + step(0.5, vObjN.y), 0.0, 1.0));
        patRough = mix(0.3, 0.22, clamp(rim, 0.0, 1.0));
      }`;
    case 'bottle':
      return `{
        // Glass bottle: dark liquid through the glass, a paper label, a coloured cap.
        float y = vObj.y / max(vSize.y, 1e-3) + 0.5;
        float h = iH(vICol.rg * 13.0 + vICol.b * 2.0);
        vec3 c = diffuseColor.rgb;
        float label = step(0.14, y) * step(y, 0.55);
        float neckL = step(0.72, y) * step(y, 0.84) * step(0.4, h);
        vec3 lab = iLabel(vec2(fract((iWrap() - 0.5) * 2.2 + 0.5), (y - 0.14) / 0.41), c, h);
        vec3 glass = c * 0.35 + vec3(0.02, 0.03, 0.02);
        c = mix(glass, lab, label);
        c = mix(c, mix(vec3(0.85, 0.8, 0.6), c, 0.3), neckL);
        float cap = step(0.93, y);
        c = mix(c, fract(h * 9.0) < 0.5 ? vec3(0.8, 0.78, 0.72) : vec3(0.75, 0.1, 0.08), cap);
        diffuseColor.rgb = c;
        patRough = mix(0.15, 0.55, max(label, neckL));
        patMetal = cap * 0.7;
      }`;
    case 'pbottle':
      return `{
        // PET bottle: clear tinted plastic with the drink showing, a wrap label, a screw cap.
        float y = vObj.y / max(vSize.y, 1e-3) + 0.5;
        float h = iH(vICol.rg * 19.0 + vICol.b * 2.0);
        vec3 c = diffuseColor.rgb;
        float label = step(0.3, y) * step(y, 0.6);
        vec3 lab = iLabel(vec2(fract((iWrap() - 0.5) * 2.0 + 0.5), (y - 0.3) / 0.3), c, h);
        vec3 drink = mix(c * 0.8, vec3(0.7, 0.8, 0.85), step(0.6, fract(h * 4.0)));
        c = mix(drink * (0.8 + 0.2 * step(0.75, y)), lab, label);
        c = mix(c, vec3(0.9, 0.92, 0.95), step(0.78, y) * step(y, 0.93) * 0.5);
        c = mix(c, c * 0.5 + 0.1, step(0.93, y));
        diffuseColor.rgb = c;
        patRough = mix(0.15, 0.4, label);
      }`;
    case 'jar':
      return `{
        // Glass jar: contents (jam, sauce, honey...) and a label band.
        float y = vObj.y / max(vSize.y, 1e-3) + 0.5;
        float h = iH(vICol.rg * 23.0 + vICol.b * 2.0);
        vec3 c = diffuseColor.rgb;
        float label = step(0.22, y) * step(y, 0.72);
        vec3 lab = iLabel(vec2(fract((iWrap() - 0.5) * 2.0 + 0.5), (y - 0.22) / 0.5), mix(vec3(0.92, 0.88, 0.78), c, step(0.5, h)), h);
        c = mix(c * 0.6, lab, label);
        diffuseColor.rgb = c;
        patRough = mix(0.15, 0.6, label);
      }`;
    case 'tub':
      return `{
        // Plastic tub: printed sides, a lid in the brand colour.
        float y = vObj.y / max(vSize.y, 1e-3) + 0.5;
        float h = iH(vICol.rg * 37.0 + vICol.b * 2.0);
        vec3 c = diffuseColor.rgb;
        c = iLabel(vec2(fract((iWrap() - 0.5) * 2.0 + 0.5), y * 0.9 + 0.05), mix(vec3(0.95), c, step(0.5, h)), h);
        if (vObjN.y > 0.5) c = diffuseColor.rgb;
        diffuseColor.rgb = c;
      }`;
    case 'book':
      return `{
        // Spines: a couple of bands and a title block.
        float ax; vec2 f = iFace(ax);
        vec2 hs = ax > 1.5 ? vSize.xy : ax < 0.5 ? vSize.zy : vSize.xz;
        vec2 uv = f / max(hs, vec2(1e-3)) + 0.5;
        vec3 c = diffuseColor.rgb;
        float b = step(0.1, uv.y) * step(uv.y, 0.13) + step(0.86, uv.y) * step(uv.y, 0.89);
        c = mix(c, vec3(0.85, 0.75, 0.4), b * step(0.5, iH(vICol.rg)));
        c = mix(c, vec3(0.9, 0.88, 0.8), step(0.45, uv.y) * step(uv.y, 0.65) * step(0.3, uv.x) * step(uv.x, 0.7) * 0.6);
        diffuseColor.rgb = c;
      }`;
    case 'art':
      return `{
        // Abstract prints: colour fields, a disc, bands. Original, per picture.
        float ax; vec2 f = iFace(ax);
        vec2 hs = ax > 1.5 ? vSize.xy : ax < 0.5 ? vSize.zy : vSize.xz;
        vec2 uv = f / max(hs, vec2(1e-3)) + 0.5;
        float h = iH(vICol.rg * 13.0 + vICol.b * 7.0);
        vec3 a = diffuseColor.rgb;
        vec3 b = vec3(0.93, 0.9, 0.84);
        vec3 c;
        // The style rides on the print's thickness (decorLooks.ts: 4 mm = the old abstract, 5 + v mm = style v + 1).
        float st = floor((min(vSize.x, min(vSize.y, vSize.z)) - 0.004) / 0.001 + 0.5);
        float asp = hs.x / max(hs.y, 1e-3);
        if (st < 0.5) {
          c = mix(b, a, step(0.5 + 0.3 * (h - 0.5), uv.y));
          float disc = 1.0 - smoothstep(0.18, 0.2, length((uv - vec2(0.35 + 0.3 * h, 0.55)) * vec2(asp, 1.0)));
          c = mix(c, vec3(1.0) - a * 0.8, disc);
          float bands = step(0.7, fract(uv.x * (3.0 + floor(h * 4.0)))) * step(uv.y, 0.3);
          c = mix(c, a * 0.4, bands * step(h, 0.6));
        } else if (st < 1.5) { // landscape: sky, a low sun, two lines of hills, a field
          c = mix(vec3(0.95, 0.8, 0.6), vec3(0.45, 0.62, 0.85), uv.y);
          c = mix(c, vec3(1.0, 0.92, 0.7), 1.0 - smoothstep(0.07, 0.09, length((uv - vec2(0.3 + 0.4 * h, 0.62)) * vec2(asp, 1.0))));
          float h1 = 0.45 + 0.08 * sin(uv.x * 6.0 + h * 9.0) + 0.04 * sin(uv.x * 17.0);
          c = mix(c, mix(vec3(0.35, 0.45, 0.5), a, 0.3), step(uv.y, h1));
          float h2 = 0.3 + 0.06 * sin(uv.x * 9.0 + h * 4.0);
          c = mix(c, mix(vec3(0.3, 0.45, 0.22), a, 0.25), step(uv.y, h2));
        } else if (st < 2.5) { // seascape: horizon, sea, a sail
          c = mix(vec3(0.85, 0.88, 0.9), vec3(0.5, 0.65, 0.82), uv.y);
          c = mix(c, mix(vec3(0.12, 0.3, 0.45), a, 0.2) * (0.85 + 0.3 * step(0.6, fract(uv.y * 30.0 + sin(uv.x * 20.0) * 0.3))), step(uv.y, 0.42));
          vec2 sp = uv - vec2(0.3 + 0.4 * h, 0.42);
          c = mix(c, vec3(0.97, 0.95, 0.9), step(0.0, sp.y) * step(sp.y, 0.22) * step(abs(sp.x), (0.22 - sp.y) * 0.4));
        } else if (st < 3.5) { // geometric: black lines and primary blocks
          vec2 g = floor(uv * vec2(3.0, 4.0) + h * 3.0);
          float k = iH(g + h);
          c = k < 0.18 ? vec3(0.8, 0.1, 0.1) : k < 0.3 ? vec3(0.1, 0.25, 0.6) : k < 0.4 ? vec3(0.95, 0.8, 0.15) : vec3(0.95, 0.93, 0.88);
          c = mix(c, vec3(0.05), max(iLine(uv.x + h * 0.33, 0.333, 0.025), iLine(uv.y + h * 0.25, 0.25, 0.025)));
        } else if (st < 4.5) { // portrait: a head and shoulders on a dark ground
          c = mix(vec3(0.12, 0.1, 0.09), a * 0.5, 0.4);
          vec2 q = (uv - vec2(0.5, 0.62)) * vec2(asp, 1.0);
          float head = 1.0 - smoothstep(0.15, 0.16, length(q * vec2(1.25, 1.0)));
          float sh = step(uv.y, 0.4) * step(abs(uv.x - 0.5) * asp, 0.33 - (0.4 - uv.y) * -0.3);
          c = mix(c, vec3(0.78, 0.6, 0.48), head);
          c = mix(c, a * 0.7, sh);
        } else if (st < 5.5) { // botanical: leaves on cream
          c = vec3(0.94, 0.91, 0.84);
          vec2 q = uv - vec2(0.5, 0.1);
          float stem = step(abs(q.x - 0.05 * sin(q.y * 8.0)), 0.006) * step(q.y, 0.75);
          float lf = 0.0;
          for (int i = 0; i < 5; i++) {
            float y = 0.12 + float(i) * 0.13;
            float sd = mod(float(i), 2.0) * 2.0 - 1.0;
            vec2 l = (q - vec2(sd * 0.1, y)) * vec2(1.0, 2.2);
            lf = max(lf, 1.0 - smoothstep(0.08, 0.09, length(l)));
          }
          c = mix(c, mix(vec3(0.25, 0.42, 0.25), a, 0.25), max(stem, lf));
        } else if (st < 6.5) { // colour field: two soft blocks
          c = a * 0.8;
          float t1 = smoothstep(0.02, 0.06, min(min(uv.x - 0.1, 0.9 - uv.x), min(uv.y - 0.52, 0.92 - uv.y)));
          float t2 = smoothstep(0.02, 0.06, min(min(uv.x - 0.1, 0.9 - uv.x), min(uv.y - 0.08, 0.46 - uv.y)));
          c = mix(c, vec3(1.0) - a * 0.6, t1 * 0.8);
          c = mix(c, a * 0.35 + vec3(0.1, 0.02, 0.0), t2 * 0.8);
        } else if (st < 7.5) { // skyline at night
          c = mix(vec3(0.05, 0.06, 0.15), vec3(0.3, 0.2, 0.35), 1.0 - uv.y);
          float bx = floor(uv.x * 9.0);
          float bh = 0.2 + 0.45 * iH(vec2(bx, h));
          float bld = step(uv.y, bh);
          c = mix(c, vec3(0.03), bld);
          c = mix(c, vec3(1.0, 0.85, 0.45), bld * step(0.7, iH(floor(uv * vec2(54.0, 40.0)))) * step(0.3, fract(uv.x * 9.0)) * 0.8);
        } else if (st < 8.5) { // rings
          vec2 q = (uv - 0.5) * vec2(asp, 1.0);
          float r = length(q);
          c = mix(vec3(0.93, 0.9, 0.84), a, step(0.5, fract(r * 9.0 + h)));
          c *= step(r, 0.45) * 0.3 + 0.7;
        } else { // a line drawing
          c = vec3(0.96, 0.95, 0.92);
          float ln = 0.0;
          for (int i = 0; i < 4; i++) {
            float y = 0.25 + 0.5 * iH(vec2(float(i), h)) + 0.1 * sin(uv.x * (5.0 + float(i) * 3.0) + h * 6.0);
            ln = max(ln, 1.0 - smoothstep(0.003, 0.008, abs(uv.y - y)));
          }
          c = mix(c, vec3(0.1), ln);
        }
        c = mix(c, c * (0.85 + 0.3 * iN(uv * 40.0)), 0.5);
        diffuseColor.rgb = c;
      }`;
    case 'rug':
      return `{
        vec2 hs = vSize.xz;
        vec2 uv = vObj.xz / max(hs, vec2(1e-3)) + 0.5;
        vec2 e = min(uv, 1.0 - uv) * hs;
        float border = step(min(e.x, e.y), 0.18) - step(min(e.x, e.y), 0.12);
        vec3 c = diffuseColor.rgb;
        // The style rides on the rug's thickness (decorLooks.ts: 12 mm = the old medallion, 13 + v mm = style v + 1).
        float st = floor((vSize.y - 0.012) / 0.001 + 0.5);
        vec2 m = (uv - 0.5) * hs;
        if (st < 0.5) {
          c = mix(c, vec3(0.9, 0.84, 0.7), border * 0.8);
          float med = 1.0 - smoothstep(0.3, 0.33, abs(m.x) + abs(m.y));
          c = mix(c, c * 0.5 + vec3(0.25, 0.2, 0.12), med * 0.6);
        } else if (st < 1.5) { // kilim bands
          float bnd = fract(m.y / 0.45);
          c = mix(c, vec3(0.92, 0.85, 0.7), step(0.42, bnd) * step(bnd, 0.58));
          c = mix(c, c * 0.45, step(0.75, bnd) * step(bnd, 0.82));
        } else if (st < 2.5) { // diamonds
          vec2 q = abs(fract(m / vec2(0.5, 0.7)) - 0.5);
          float dm = step(abs(q.x / 0.5 + q.y / 0.5 - 0.5), 0.12);
          c = mix(c, vec3(0.88, 0.8, 0.62), dm * 0.85);
          c = mix(c, c * 0.5, border);
        } else if (st < 3.5) { // plain with a tone-on-tone border
          c = mix(c, c * 0.7, step(min(e.x, e.y), 0.2));
        } else if (st < 4.5) { // a mat: ribbed
          c *= 0.85 + 0.15 * step(0.5, fract(m.x / 0.03));
        } else if (st < 5.5) { // checks
          vec2 g = floor(m / 0.4);
          c = mix(c, vec3(0.9, 0.88, 0.82), mod(g.x + g.y, 2.0) * 0.7);
        } else { // shag
          c *= 0.7 + 0.5 * iN(vObj.xz * 90.0);
        }
        c *= 0.85 + 0.25 * iN(vObj.xz * 220.0);
        diffuseColor.rgb = c;
      }`;
    case 'metalBrushed':
      return `{
        float ax; vec2 f = iFace(ax);
        diffuseColor.rgb *= 0.9 + 0.12 * iN(vec2(f.x * 3.0, f.y * 300.0));
      }`;
    default:
      return '';
  }
}

/** Patterns drawn by the shared prop program (see interiorMaterial). */
const PROP_PATTERNS: Pattern[] = ['wood', 'fabric', 'prodBox', 'prodCan', 'bottle', 'art', 'rug', 'leaf', 'book', 'metalBrushed', 'pouch', 'tag', 'peg', 'cloth', 'pbottle', 'jar', 'tub'];
const PROP_GLSL = PROP_PATTERNS.map((p, i) => `${i ? 'else ' : ''}if (uIPat < ${i}.5) ${patternGLSL(p)}`).join('\n');

interface Uniforms {
  uINight: { value: number };
  uITime: { value: number };
}

// Street lamps, headlights and the helicopter's spotlight cast no shadows: indoors they would shine
// straight through the walls, and every room fragment paid for all of them (14 + 3 point, 7 spot on Ultra).
const NO_POINT_LIGHTS = THREE.ShaderChunk.lights_fragment_begin
  .replace('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0')
  .replace('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0');

function interiorMaterial(
  U: Uniforms,
  key: string,
  opts: { rough: number; metal?: number; pattern?: Pattern; transparent?: boolean; opacity?: number; side?: THREE.Side; envI?: number },
): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: Math.max(0.15, opts.rough),
    metalness: opts.metal ?? 0,
    transparent: !!opts.transparent,
    opacity: opts.opacity ?? 1,
    depthWrite: !opts.transparent,
    side: opts.side ?? THREE.FrontSide,
    envMapIntensity: opts.envI ?? 1,
  });
  const pat = opts.pattern ?? 'none';
  // Props (everything but the plain parts and the room shell) share one program, the pattern picked
  // by a uniform: a uniform branch costs next to nothing, a program per pattern was 18 more compiles.
  const prop = PROP_PATTERNS.indexOf(pat);
  const uIPat = { value: prop };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uINight = U.uINight;
    sh.uniforms.uITime = U.uITime;
    sh.uniforms.uIPat = uIPat;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_BEGIN}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}\n${prop >= 0 ? 'uniform float uIPat;\n' : ''}${pat === 'floor' ? FLOOR_GLSL : ''}${pat === 'wall' ? WALL_GLSL : ''}${pat === 'ceil' ? CEIL_GLSL : ''}`)
      .replace('#include <lights_fragment_begin>', NO_POINT_LIGHTS)
      .replace('#include <color_fragment>', `#include <color_fragment>\nfloat patRough = -1.0;\nfloat patMetal = -1.0;\n${prop >= 0 ? PROP_GLSL : patternGLSL(pat)}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (patRough >= 0.0) roughnessFactor = max(patRough, 0.15);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (patMetal >= 0.0) metalnessFactor = patMetal;')
      .replace('#include <lights_fragment_end>', lampGLSL());
  };
  // One program per pattern: materials that differ only in roughness / metalness / opacity (uniforms)
  // share it (was one per material key: a dozen identical programs to compile).
  void key;
  const programKey = `interiorHD-${prop >= 0 ? 'prop' : pat}`;
  m.customProgramCacheKey = () => programKey;
  return m;
}

type Glow = 'emit' | 'lamp' | 'screen' | 'tv' | 'game' | 'window' | 'dance' | 'neon' | 'vend';

/** The pattern a glow kind draws ('' for none). */
function glowBody(kind: Glow): string {
  let body = '';
  switch (kind) {
    case 'screen':
      body = `{
        // A desktop / till / cash machine UI: header bar, panels, rows of text.
        float ax; vec2 f = iFace(ax);
        vec2 hs = ax > 1.5 ? vSize.xy : ax < 0.5 ? vSize.zy : vSize.xz;
        vec2 uv = f / max(hs, vec2(1e-3)) + 0.5;
        vec3 c = diffuseColor.rgb * 0.55;
        c = mix(c, diffuseColor.rgb * 1.2, step(0.86, uv.y));
        float row = floor(uv.y * 14.0);
        float txt = step(0.5, iH(vec2(floor(uv.x * 22.0), row) + vICol.rg)) * step(0.08, uv.x) * step(uv.x, 0.6 + 0.3 * iH(vec2(row, 3.0))) * step(0.3, fract(uv.y * 14.0)) * step(uv.y, 0.8);
        c = mix(c, vec3(0.95), txt * 0.6);
        float panel = step(0.62, uv.x) * step(uv.x, 0.94) * step(0.15, uv.y) * step(uv.y, 0.55);
        c = mix(c, vec3(0.9, 0.92, 0.95) - diffuseColor.rgb * 0.2, panel * 0.7);
        diffuseColor.rgb = c;
      }`;
      break;
    case 'tv':
      body = `{
        float ax; vec2 f = iFace(ax);
        vec2 hs = ax > 1.5 ? vSize.xy : ax < 0.5 ? vSize.zy : vSize.xz;
        vec2 uv = f / max(hs, vec2(1e-3)) + 0.5;
        float t = floor(uITime / 6.0);
        vec3 a = vec3(iH(vec2(t, 1.0)), iH(vec2(t, 2.0)), iH(vec2(t, 3.0)));
        vec3 sky = mix(vec3(0.5, 0.65, 0.9), a, 0.4);
        vec3 c = mix(mix(vec3(0.2, 0.25, 0.15), a * 0.6, 0.5), sky, smoothstep(0.35, 0.55, uv.y + 0.1 * iN(vec2(uv.x * 4.0 + t, t))));
        c *= 0.7 + 0.5 * iN(uv * 6.0 + t);
        diffuseColor.rgb = c;
      }`;
      break;
    case 'game':
      body = `{
        float ax; vec2 f = iFace(ax);
        vec2 hs = ax > 1.5 ? vSize.xy : ax < 0.5 ? vSize.zy : vSize.xz;
        vec2 uv = f / max(hs, vec2(1e-3)) + 0.5;
        vec2 g = floor(uv * vec2(16.0, 12.0));
        float t = floor(uITime * 4.0);
        vec3 c = vec3(0.02, 0.02, 0.08);
        float blk = step(0.82, iH(g + vec2(0.0, floor(t * 0.5))));
        c = mix(c, vec3(iH(g), iH(g + 3.0), 1.0 - iH(g)), blk);
        float player = step(abs(g.x - 8.0 - floor(4.0 * sin(t * 0.3))), 0.5) * step(g.y, 1.0);
        c = mix(c, vec3(1.0, 0.9, 0.2), player);
        c *= 0.85 + 0.15 * step(0.5, fract(uv.y * 120.0));
        diffuseColor.rgb = c;
      }`;
      break;
    case 'window':
      body = `{
        // Daylight from outside through a shop / room window: sky above, a soft blur of the street below;
        // at night a dark street with lamp glows.
        float ax; vec2 f = iFace(ax);
        vec2 hs = ax > 1.5 ? vSize.xy : ax < 0.5 ? vSize.zy : vSize.xz;
        vec2 uv = f / max(hs, vec2(1e-3)) + 0.5;
        float y = vIW.y - vRoomB.x;
        float u = vIW.x + vIW.z;
        float bld = smoothstep(0.0, 0.25, 3.8 + 1.2 * iN(vec2(u * 0.4, 1.0)) - y);
        vec3 sky = mix(vec3(1.8, 1.95, 2.2), vec3(1.4, 1.6, 2.0), smoothstep(2.0, 4.0, y));
        vec3 street = mix(vec3(0.5, 0.48, 0.45), vec3(0.75, 0.72, 0.68), iN(vec2(u * 1.5, y * 2.0)));
        vec3 day = mix(sky, street * (0.8 + 0.4 * iN(vec2(u * 0.7, 3.0))), bld * smoothstep(1.4, 0.6, y) + bld * 0.6);
        vec3 nite = vec3(0.01, 0.015, 0.03);
        nite += vec3(1.0, 0.55, 0.2) * 0.25 * smoothstep(0.6, 0.0, abs(fract(u / 9.0) - 0.5) * 9.0 * 0.2 + abs(y - 2.6) * 0.4);
        nite += vec3(1.0, 0.85, 0.6) * 0.06 * step(0.75, iH(floor(vec2(u / 1.2, y / 0.8)))) * bld;
        vec3 c = mix(day, nite, smoothstep(0.2, 0.7, uINight));
        // Frosted manifestation band at eye level, like most shop glass.
        c *= 1.0 - 0.15 * step(1.35, y) * step(y, 1.45);
        diffuseColor.rgb = c;
      }`;
      break;
    case 'dance':
      body = `{
        vec2 g = floor(vIW.xz / 0.5);
        vec2 l = fract(vIW.xz / 0.5);
        float t = uITime * 1.5;
        float h = iH(g + floor(t));
        float h2 = iH(g + floor(t) + 1.0);
        float k = mix(h, h2, smoothstep(0.7, 1.0, fract(t)));
        vec3 c = k < 0.33 ? vec3(1.0, 0.1, 0.6) : k < 0.66 ? vec3(0.1, 0.8, 1.0) : vec3(0.6, 0.2, 1.0);
        c *= 0.15 + 0.85 * step(0.5, fract(k * 7.0));
        float edge = smoothstep(0.0, 0.06, min(min(l.x, 1.0 - l.x), min(l.y, 1.0 - l.y)));
        diffuseColor.rgb = c * edge + vec3(0.02) * (1.0 - edge);
      }`;
      break;
    case 'vend':
      body = `{
        // Lit product grid behind a vending machine's glass.
        float ax; vec2 f = iFace(ax);
        vec2 hs = ax > 1.5 ? vSize.xy : ax < 0.5 ? vSize.zy : vSize.xz;
        vec2 uv = f / max(hs, vec2(1e-3)) + 0.5;
        vec2 g = floor(uv * vec2(6.0, 6.0));
        vec2 l = fract(uv * vec2(6.0, 6.0));
        vec3 pc = vec3(iH(g), iH(g + 7.0), iH(g + 13.0));
        pc = mix(pc, vec3(dot(pc, vec3(0.33))), 0.2);
        float item = step(0.15, l.x) * step(l.x, 0.85) * step(0.25, l.y) * step(l.y, 0.9);
        vec3 c = mix(vec3(0.85, 0.88, 0.9), pc * 0.9, item);
        c *= 1.0 - 0.6 * step(l.y, 0.12);
        diffuseColor.rgb = c;
      }`;
      break;
    default:
      body = '';
  }
  return body;
}

const GLOW_KINDS: Glow[] = ['screen', 'tv', 'game', 'window', 'dance', 'vend'];
/** The patterned glows share one program, the kind picked by a uniform. */
const GLOW_GLSL = GLOW_KINDS.map((k, i) => `${i ? 'else ' : ''}if (uIGlowKind < ${i}.5) ${glowBody(k)}`).join('\n');

/** Self-lit surfaces (light diffusers, screens, signs, the shop windows' daylight, the LED dance floor). */
function glowMaterial(U: Uniforms, kind: Glow): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const level: Record<Glow, [number, number]> = {
    emit: [1.6, 0.9], lamp: [2.6, 1.5], screen: [1.3, 0.75], tv: [1.2, 0.7], game: [1.4, 0.8], window: [1, 1], dance: [1.6, 1.0], neon: [3.0, 1.8], vend: [1.6, 0.9],
  };
  const [day, night] = level[kind];
  const gi = GLOW_KINDS.indexOf(kind);
  const uIGlowKind = { value: gi };
  // Day / night level as a uniform so the glows without a pattern of their own share one program.
  const uIGlow = { value: new THREE.Vector2(day, night) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uINight = U.uINight;
    sh.uniforms.uITime = U.uITime;
    sh.uniforms.uIGlow = uIGlow;
    sh.uniforms.uIGlowKind = uIGlowKind;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_BEGIN}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}\nuniform vec2 uIGlow;\nuniform float uIGlowKind;`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${gi >= 0 ? GLOW_GLSL : ''}\ndiffuseColor.rgb *= mix(uIGlow.x, uIGlow.y, uINight);`);
  };
  const programKey = `interiorGlow-${gi >= 0 ? 'pat' : 'plain'}`;
  m.customProgramCacheKey = () => programKey;
  return m;
}

// ---------------------------------------------------------------------------------------------
// Geometry and material sets
// ---------------------------------------------------------------------------------------------

type GK = 'box' | 'cyl' | 'cyl6' | 'sph' | 'rbox' | 'bottle' | 'shade' | 'halfcyl' | 'cone' | 'can' | 'pet' | 'jar' | 'tub' | 'pouch' | 'garment' | 'box2';

function makeGeos(): Record<GK, THREE.BufferGeometry> {
  const bottle = new THREE.LatheGeometry(
    [
      [0, -0.5], [0.46, -0.5], [0.5, -0.46], [0.5, 0.12], [0.44, 0.2], [0.2, 0.32], [0.16, 0.42], [0.18, 0.46], [0.18, 0.5], [0, 0.5],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
    10,
  );
  const lathe = (pts: number[][], seg = 12) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
  // Drinks can: necked-in top and a domed base ring.
  const can = lathe([[0, -0.5], [0.38, -0.5], [0.46, -0.45], [0.5, -0.38], [0.5, 0.38], [0.44, 0.47], [0.4, 0.5], [0, 0.5]], 14);
  // PET bottle: waisted body, shoulders, neck ring, cap.
  const pet = lathe([[0, -0.5], [0.42, -0.5], [0.5, -0.44], [0.5, -0.1], [0.44, 0.0], [0.5, 0.1], [0.5, 0.25], [0.38, 0.4], [0.2, 0.5 - 0.09], [0.2, 0.42], [0.24, 0.42], [0.22, 0.44], [0.22, 0.5], [0, 0.5]], 12);
  const jar = lathe([[0, -0.5], [0.46, -0.5], [0.5, -0.42], [0.5, 0.3], [0.42, 0.38], [0.4, 0.5], [0, 0.5]], 14);
  const tub = new THREE.CylinderGeometry(0.5, 0.42, 1, 16);
  // Snack pouch: a pillow that pinches to a crimped seal at the top and bottom.
  const pouch = new THREE.BoxGeometry(1, 1, 1, 8, 10, 2);
  {
    const a = pouch.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) {
      const x = a.getX(i), y = a.getY(i), z = a.getZ(i);
      const ey = Math.abs(y) > 0.4 ? 0.12 : Math.cos((y / 0.4) * Math.PI * 0.5) * 0.6 + 0.4;
      const ex = 1 - 0.35 * Math.pow(Math.abs(x) * 2, 4);
      const crimp = y > 0.42 ? Math.sin(x * 80) * 0.012 : 0;
      a.setXYZ(i, x * (y > 0.4 ? 1.02 : 1), y + crimp, z * ey * ex);
    }
    pouch.computeVertexNormals();
  }
  // Garment on a hanger: sloped shoulders, a slight flare to the hem (x: thickness, z: width).
  const garment = new THREE.BoxGeometry(1, 1, 1, 1, 8, 6);
  {
    const a = garment.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) {
      const x = a.getX(i), y = a.getY(i), z = a.getZ(i);
      const t = y + 0.5; // 0 hem .. 1 neck
      const w = t > 0.85 ? 1 - (t - 0.85) * 3.2 * (Math.abs(z) * 2) : 1 + (0.85 - t) * 0.12;
      const drop = t > 0.85 ? -Math.abs(z) * 0.1 : 0;
      a.setXYZ(i, x * (0.6 + 0.4 * Math.cos(z * 3)), y + drop, z * w);
    }
    garment.computeVertexNormals();
  }
  return {
    can, pet, jar, tub, pouch, garment,
    box2: new THREE.BoxGeometry(1, 1, 1),
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 16),
    cyl6: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
    sph: new THREE.SphereGeometry(0.5, 12, 8),
    rbox: new RoundedBoxGeometry(1, 1, 1, 2, 0.12),
    bottle,
    shade: new THREE.CylinderGeometry(0.22, 0.5, 1, 18, 1, true),
    halfcyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 18, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2),
    cone: new THREE.ConeGeometry(0.5, 1, 12),
  };
}

type MK =
  | 'paint' | 'satin' | 'gloss' | 'matte' | 'metal' | 'chrome' | 'brushed' | 'wood' | 'fabric' | 'leather' | 'rubber'
  | 'floor' | 'wall' | 'ceil' | 'prodBox' | 'prodCan' | 'bottle' | 'art' | 'rug' | 'leaf' | 'book' | 'glass' | 'liquid'
  | 'pouch' | 'tag' | 'peg' | 'cloth' | 'pbottle' | 'jar' | 'tub' | 'wrap' | 'card'
  | Glow;

function makeMats(U: Uniforms): Record<MK, THREE.Material> {
  const S = (key: string, o: Parameters<typeof interiorMaterial>[2]) => interiorMaterial(U, key, o);
  return {
    paint: S('paint', { rough: 0.62 }),
    satin: S('satin', { rough: 0.4 }),
    gloss: S('gloss', { rough: 0.2 }),
    matte: S('matte', { rough: 0.88 }),
    metal: S('metal', { rough: 0.38, metal: 0.85 }),
    chrome: S('chrome', { rough: 0.16, metal: 1 }),
    brushed: S('brushed', { rough: 0.32, metal: 0.9, pattern: 'metalBrushed' }),
    wood: S('wood', { rough: 0.5, pattern: 'wood' }),
    fabric: S('fabric', { rough: 0.95, pattern: 'fabric' }),
    leather: S('leather', { rough: 0.42 }),
    rubber: S('rubber', { rough: 0.9 }),
    floor: S('floor', { rough: 0.5, pattern: 'floor' }),
    wall: S('wall', { rough: 0.75, pattern: 'wall' }),
    ceil: S('ceil', { rough: 0.9, pattern: 'ceil' }),
    prodBox: S('prodBox', { rough: 0.45, pattern: 'prodBox' }),
    card: S('card', { rough: 0.62, pattern: 'prodBox' }),
    pouch: S('pouch', { rough: 0.22, pattern: 'pouch' }),
    tag: S('tag', { rough: 0.35, pattern: 'tag' }),
    peg: S('peg', { rough: 0.5, pattern: 'peg' }),
    cloth: S('cloth', { rough: 0.92, pattern: 'cloth', side: THREE.DoubleSide }),
    pbottle: S('pbottle', { rough: 0.15, pattern: 'pbottle' }),
    jar: S('jar', { rough: 0.15, pattern: 'jar' }),
    tub: S('tub', { rough: 0.4, pattern: 'tub' }),
    wrap: S('wrap', { rough: 0.15, transparent: true, opacity: 0.22, envI: 1.4 }),
    prodCan: S('prodCan', { rough: 0.3, metal: 0.5, pattern: 'prodCan' }),
    bottle: S('bottle', { rough: 0.15, pattern: 'bottle' }),
    art: S('art', { rough: 0.7, pattern: 'art' }),
    rug: S('rug', { rough: 0.95, pattern: 'rug' }),
    leaf: S('leaf', { rough: 0.6, pattern: 'leaf', side: THREE.DoubleSide }),
    book: S('book', { rough: 0.6, pattern: 'book' }),
    glass: S('glass', { rough: 0.15, transparent: true, opacity: 0.16, envI: 1.2 }),
    liquid: S('liquid', { rough: 0.15, transparent: true, opacity: 0.7 }),
    emit: glowMaterial(U, 'emit'),
    lamp: glowMaterial(U, 'lamp'),
    screen: glowMaterial(U, 'screen'),
    tv: glowMaterial(U, 'tv'),
    game: glowMaterial(U, 'game'),
    window: glowMaterial(U, 'window'),
    dance: glowMaterial(U, 'dance'),
    neon: glowMaterial(U, 'neon'),
    vend: glowMaterial(U, 'vend'),
  };
}

// ---------------------------------------------------------------------------------------------
// Instanced part collector (one per chunk)
// ---------------------------------------------------------------------------------------------

/** Materials of small things (stock, labels, clothes): only drawn near the camera. */
const SMALL = new Set<MK>(['card', 'pouch', 'tag', 'pbottle', 'jar', 'tub', 'wrap', 'prodCan', 'bottle', 'prodBox', 'book', 'cloth']);
const SMALL_R = 45;

/** Per-instance data for one material + shape: grows in place (no boxed number arrays to collect). */
class PartList {
  n = 0;
  m: Float32Array = new Float32Array(16 * 16);
  c: Float32Array = new Float32Array(16 * 3);
  a: Float32Array = new Float32Array(16 * 4);
  b: Float32Array = new Float32Array(16 * 4);
  constructor(
    readonly mk: MK,
    readonly gk: GK,
  ) {}
  push(e: ArrayLike<number>, r: number, g: number, bl: number, ra: readonly number[], rb: readonly number[]): void {
    if (this.n * 16 >= this.m.length) {
      const grow = (x: Float32Array): Float32Array => {
        const y = new Float32Array(x.length * 2);
        y.set(x);
        return y;
      };
      this.m = grow(this.m);
      this.c = grow(this.c);
      this.a = grow(this.a);
      this.b = grow(this.b);
    }
    const i = this.n++;
    this.m.set(e, i * 16);
    this.c[i * 3] = r;
    this.c[i * 3 + 1] = g;
    this.c[i * 3 + 2] = bl;
    for (let k = 0; k < 4; k++) {
      this.a[i * 4 + k] = ra[k];
      this.b[i * 4 + k] = rb[k];
    }
  }
}

class Parts {
  private lists = new Map<string, PartList>();
  roomA: [number, number, number, number] = [0, 0, 0, 0];
  roomB: [number, number, number, number] = [0, 0, 0, 0];
  private col = new THREE.Color();
  add(mk: MK, gk: GK, m: THREE.Matrix4, color: number): void {
    const key = `${mk}|${gk}`;
    let l = this.lists.get(key);
    if (!l) this.lists.set(key, (l = new PartList(mk, gk)));
    this.col.setHex(color);
    l.push(m.elements, this.col.r, this.col.g, this.col.b, this.roomA, this.roomB);
  }
  /** The next list of collected parts, trimmed to size (kept so a dropped chunk can come back cheaply); null when
   * all are done. One at a time, so the chunk builder can stop between them. */
  bakeNext(): Baked | null {
    const it = this.lists.entries().next();
    if (it.done) return null;
    const [key, l] = it.value;
    this.lists.delete(key);
    return { mk: l.mk, gk: l.gk, m: l.m.slice(0, l.n * 16), c: l.c.slice(0, l.n * 3), a: l.a.slice(0, l.n * 4), b: l.b.slice(0, l.n * 4) };
  }
}

/** A chunk's parts as typed arrays: one instanced mesh each. */
interface Baked {
  mk: MK;
  gk: GK;
  m: Float32Array;
  c: Float32Array;
  a: Float32Array;
  b: Float32Array;
}

/** One instanced mesh from baked parts. The base geometry's attributes are shared, not copied. */
function bakedMesh(l: Baked, geos: Record<GK, THREE.BufferGeometry>, mats: Record<MK, THREE.Material>): THREE.InstancedMesh {
  const n = l.m.length / 16;
  const base = geos[l.gk];
  const geo = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(base.attributes)) geo.setAttribute(name, attr);
  geo.setIndex(base.index);
  for (const g of base.groups) geo.addGroup(g.start, g.count, g.materialIndex);
  geo.setAttribute('aRoomA', new THREE.InstancedBufferAttribute(l.a, 4));
  geo.setAttribute('aRoomB', new THREE.InstancedBufferAttribute(l.b, 4));
  const mesh = new THREE.InstancedMesh(geo, mats[l.mk], 0);
  mesh.instanceMatrix = new THREE.InstancedBufferAttribute(l.m, 16);
  mesh.count = n;
  mesh.instanceColor = new THREE.InstancedBufferAttribute(l.c, 3);
  mesh.castShadow = false;
  mesh.receiveShadow = !(mats[l.mk] instanceof THREE.MeshBasicMaterial);
  instanceBounds(mesh, base, l.m);
  if ((mats[l.mk] as THREE.Material).transparent) mesh.renderOrder = 2;
  mesh.userData.small = SMALL.has(l.mk) || l.gk === 'garment';
  return mesh;
}

/**
 * The mesh's bounds from its instances (the base shape's bounding sphere moved by each instance and scaled by
 * its largest axis): linear and allocation-free. three's own computeBoundingBox / Sphere transform the shape's
 * box per instance (8 corners each, both): ~25 ms in one frame for a 12,000-part chunk list.
 */
function instanceBounds(mesh: THREE.InstancedMesh, base: THREE.BufferGeometry, m: Float32Array): void {
  if (!base.boundingSphere) base.computeBoundingSphere();
  const { center: c0, radius: r0 } = base.boundingSphere!;
  const box = (mesh.boundingBox ??= new THREE.Box3());
  const sphere = (mesh.boundingSphere ??= new THREE.Sphere());
  box.makeEmpty();
  sphere.makeEmpty();
  if (!m.length) return;
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  // Pass 1: the box. Pass 2: the sphere about its centre.
  for (let pass = 0; pass < 2; pass++) {
    const mx = (minX + maxX) / 2, my = (minY + maxY) / 2, mz = (minZ + maxZ) / 2;
    let rr = 0;
    for (let o = 0; o < m.length; o += 16) {
      const sx = m[o] * m[o] + m[o + 1] * m[o + 1] + m[o + 2] * m[o + 2];
      const sy = m[o + 4] * m[o + 4] + m[o + 5] * m[o + 5] + m[o + 6] * m[o + 6];
      const sz = m[o + 8] * m[o + 8] + m[o + 9] * m[o + 9] + m[o + 10] * m[o + 10];
      const r = r0 * Math.sqrt(Math.max(sx, sy, sz));
      const cx = m[o] * c0.x + m[o + 4] * c0.y + m[o + 8] * c0.z + m[o + 12];
      const cy = m[o + 1] * c0.x + m[o + 5] * c0.y + m[o + 9] * c0.z + m[o + 13];
      const cz = m[o + 2] * c0.x + m[o + 6] * c0.y + m[o + 10] * c0.z + m[o + 14];
      if (pass === 0) {
        if (cx - r < minX) minX = cx - r;
        if (cy - r < minY) minY = cy - r;
        if (cz - r < minZ) minZ = cz - r;
        if (cx + r > maxX) maxX = cx + r;
        if (cy + r > maxY) maxY = cy + r;
        if (cz + r > maxZ) maxZ = cz + r;
      } else {
        const d = Math.sqrt((cx - mx) ** 2 + (cy - my) ** 2 + (cz - mz) ** 2) + r;
        if (d > rr) rr = d;
      }
    }
    if (pass === 1) {
      sphere.center.set(mx, my, mz);
      sphere.radius = rr;
    }
  }
  box.min.set(minX, minY, minZ);
  box.max.set(maxX, maxY, maxZ);
}

/**
 * Free a chunk mesh's own GPU buffers (instance matrix, colour, room attributes). The base shape's
 * attributes are shared with every other chunk: they are taken off the geometry first, because
 * BufferGeometry.dispose() frees every attribute the geometry holds.
 */
function freeBakedMesh(im: THREE.InstancedMesh): void {
  const g = im.geometry;
  for (const name of Object.keys(g.attributes)) if (name !== 'aRoomA' && name !== 'aRoomB') g.deleteAttribute(name);
  g.setIndex(null);
  // The instance buffers are freed with the geometry (three.js frees every attribute a disposed geometry
  // holds, and its vertex-array states with it). Not im.dispose(): three.js's InstancedMesh dispose walks
  // every geometry it has ever drawn (thousands on Ultra) to find this mesh's states: up to ~200 KB of
  // garbage and several ms per mesh (the "interior drop 32 ms (1 freed)" hitches).
  g.setAttribute('instanceMatrix', im.instanceMatrix);
  if (im.instanceColor) g.setAttribute('instanceColor', im.instanceColor);
  g.dispose();
}

// ---------------------------------------------------------------------------------------------
// Placement helpers: a room frame and objects placed in it
// ---------------------------------------------------------------------------------------------

/** Tiny deterministic RNG (render-only, but stable between rebuilds). */
function rngFor(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const _m = new THREE.Matrix4();
const _p = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();

/** An object in a room: origin on the floor at (u, d), turned by ry (0: facing the door), size W x D x H. */
class Obj {
  readonly M = new THREE.Matrix4();
  constructor(
    readonly parts: Parts,
    room: THREE.Matrix4,
    u: number,
    d: number,
    ry: number,
    readonly W: number,
    readonly D: number,
    readonly H: number,
    readonly y0 = 0,
  ) {
    _e.set(0, ry, 0);
    _q.setFromEuler(_e);
    _m.compose(_v.set(u, 0, -d), _q, _s.set(1, 1, 1));
    this.M.multiplyMatrices(room, _m);
  }
  /** A part centred at (x, y, z) in object space (y measured from the room floor). */
  p(mk: MK, gk: GK, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, rx = 0, ry = 0, rz = 0): void {
    if (sx <= 0 || sy <= 0 || sz <= 0) return;
    _e.set(rx, ry, rz);
    _q.setFromEuler(_e);
    _p.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz));
    _m.multiplyMatrices(this.M, _p);
    this.parts.add(mk, gk, _m, color);
  }
  /** Box from min/max corners (object space). */
  bx(mk: MK, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number): void {
    this.p(mk, 'box', (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), color);
  }
}

interface Room {
  b: Building;
  bi: number;
  kind: number;
  W: number; // interior width (along u)
  D: number; // interior depth
  base: number;
  M: THREE.Matrix4;
  /** u, d of a world point. */
  local(x: number, z: number): { u: number; d: number };
  rnd: () => number;
  /** Lighting zones (roomZones.ts): one per plan room, or the whole interior. */
  zones: RoomZone[];
  /** The floor plan when the building is drawn room by room (it has partition walls). */
  plan: FloorPlan | null;
}

/** Light what comes next with the zone of the plan room holding (u, d). */
function zoneAt(r: Room, P: Parts, u: number, d: number): void {
  const i = r.plan ? roomAt(r.plan, u, d) : 0;
  const z = r.zones[i >= 0 ? i : 0];
  P.roomA = z.a;
  P.roomB = z.b;
}

function makeRoom(b: Building, bi: number): Room {
  const f = b.frame;
  const M = new THREE.Matrix4();
  const th = Math.atan2(-f.uz, f.ux);
  _e.set(0, th, 0);
  _q.setFromEuler(_e);
  M.compose(_v.set(f.ox, b.base, f.oz), _q, _s.set(1, 1, 1));
  const plan = planned(b) ? b.plan : null;
  const r0 = b.plan.rooms[0];
  return {
    b, bi, kind: interiorKindIndex(b.interior), W: plan && r0 ? r0.u1 - r0.u0 : f.width, D: plan && r0 ? r0.d1 - r0.d0 : f.depth, base: b.base, M,
    zones: roomZones(b, bi), plan,
    local: (x, z) => ({ u: (x - f.ox) * f.ux + (z - f.oz) * f.uz, d: (x - f.ox) * f.ix + (z - f.oz) * f.iz }),
    rnd: rngFor(bi * 7 + 3),
  };
}

/** A solid in room coordinates. */
interface LS { u: number; d: number; hu: number; hd: number; y0: number; y1: number; s: Solid }

function toLocal(r: Room, s: Solid): LS {
  const f = r.b.frame;
  const cx = (s.box.minX + s.box.maxX) / 2;
  const cz = (s.box.minZ + s.box.maxZ) / 2;
  const hx = (s.box.maxX - s.box.minX) / 2;
  const hz = (s.box.maxZ - s.box.minZ) / 2;
  const { u, d } = r.local(cx, cz);
  return { u, d, hu: Math.abs(f.ux) * hx + Math.abs(f.uz) * hz, hd: Math.abs(f.ix) * hx + Math.abs(f.iz) * hz, y0: s.minY - r.base, y1: s.maxY - r.base, s };
}

type Face = 'door' | 'back' | 'left' | 'right' | 'auto';

/** Place an object filling a local solid box, facing the door / away from the nearest wall / a given way. */
function place(r: Room, ls: LS, face: Face, parts: Parts): Obj {
  let f = face;
  if (f === 'auto') {
    const gaps: [Face, number][] = [
      ['right', ls.u - ls.hu + r.W / 2], // against the left wall: faces right (+u)
      ['left', r.W / 2 - ls.u - ls.hu],
      ['door', r.D - ls.d - ls.hd], // against the back wall: faces the door
      ['back', ls.d - ls.hd],
    ];
    gaps.sort((a, b) => a[1] - b[1]);
    f = gaps[0][1] < 0.7 ? gaps[0][0] : 'door';
  }
  const ry = f === 'door' ? 0 : f === 'back' ? Math.PI : f === 'right' ? Math.PI / 2 : -Math.PI / 2;
  const side = f === 'left' || f === 'right';
  const W = side ? ls.hd * 2 : ls.hu * 2;
  const D = side ? ls.hu * 2 : ls.hd * 2;
  return new Obj(parts, r.M, ls.u, ls.d, ry, W, D, ls.y1 - ls.y0, ls.y0);
}

// ---------------------------------------------------------------------------------------------
// Palettes
// ---------------------------------------------------------------------------------------------

const PACK = [0xc8102e, 0xf08a24, 0xf5c518, 0x2a9d8f, 0x264653, 0x6a4c93, 0x1d6fb8, 0x6aa84f, 0xf1efe8, 0x3d405b, 0x9b2226, 0xe76f51];
const DRINK = [0x8b0d12, 0x1f7a3a, 0xe8a33d, 0x5ab4d6, 0xf2d024, 0x6b2fa0, 0xd94f2b, 0x2b2d42];
const BOOKS = [0x7a2e2e, 0x2e4a7a, 0x2f5d3a, 0xc9a227, 0x5a3e2b, 0x1f1f24, 0x8c6d9e, 0xd8cfc0, 0x3d6b6b];
const CLOTH = [0x1d3557, 0xe63946, 0xf1faee, 0x2b2d42, 0x8d99ae, 0xb5838d, 0x6d6875, 0xe5989b, 0x3a5a40, 0xc9ada7, 0x264653, 0xd4a373];
const WALL_PAINT: number[][] = [
  [0xe8e5de], [0xe7dcc4], [0x6e6a5c], [0xf1f1ef], [0xdcebe4], [0xdadfdc],
  [0xf3dca8, 0xbfe2d3, 0xf0b9ab], [0x1d1b24], [0xdfe0dc, 0xd8dde2], [0xe9e0d1, 0xd6dccf, 0xcfd8dc, 0xead8c6, 0xf0ebe3, 0xc9d3c3, 0x9fb3a8, 0x4a5a6a, 0xc98f6b, 0x2f3e46],
  [0xc4c1b6], [0xf2ece4, 0xe9e2dc],
  // kitchen, bathroom, bedroom, hall, back of house
  [0xf3efe4, 0xe4ecdf, 0xf6e7c8, 0xdfe6ea, 0xb9cbb4], [0xf4f4f2, 0xe6eef0, 0xf1ebe4], [0xe8dccd, 0xd9dee6, 0xd7c9d6, 0x8ea18f, 0xf0e6da, 0x5c6b7a],
  [0xeae2d2, 0xc7b9a2, 0xd8d2c8, 0x7c8b74], [0xd8dad4, 0xcfd3cc, 0xe1ded2],
];
const SKIRT: number[] = [0x9a9a96, 0x3b2616, 0x2a2a28, 0xd9d9d6, 0x7aa39b, 0x2b3440, 0x8a1c22, 0x0a0a0c, 0x4a4d52, 0xf2efe8, 0x5a5a55, 0xf2efe8, 0xf2efe8, 0xe8e8e4, 0xf2efe8, 0x3b2a1e, 0x45484a];

const pick = <T,>(r: () => number, a: T[]): T => a[Math.floor(r() * a.length) % a.length];

// ---------------------------------------------------------------------------------------------
// Room shell: floor, ceiling, lined walls, skirting, door frame, front windows, light fittings
// ---------------------------------------------------------------------------------------------

function shell(r: Room, P: Parts): void {
  if (r.plan) {
    planShell(r, r.plan, P);
    return;
  }
  const { W, D, kind } = r;
  const o = new Obj(P, r.M, 0, 0, 0, W, D, CEILING);
  // Object space here = room space with z = -d.
  const Z = (d: number) => -d;
  o.p('floor', 'box', 0, 0.01, Z(D / 2), W, 0.04, D, 0xffffff);
  o.p('ceil', 'box', 0, CEILING - 0.01, Z(D / 2), W, 0.03, D, 0xffffff);
  const paint = pick(r.rnd, WALL_PAINT[kind]);
  const T = 0.02;
  // Side and back walls.
  o.p('wall', 'box', -W / 2 + T / 2, CEILING / 2, Z(D / 2), T, CEILING, D, paint);
  o.p('wall', 'box', W / 2 - T / 2, CEILING / 2, Z(D / 2), T, CEILING, D, paint);
  o.p('wall', 'box', 0, CEILING / 2, Z(D - T / 2), W, CEILING, T, paint);
  // Front wall around the door.
  const dh = DOOR_WIDTH / 2;
  const segW = W / 2 - dh;
  for (const s of [-1, 1]) o.p('wall', 'box', s * (dh + segW / 2), CEILING / 2, Z(T / 2), segW, CEILING, T, paint);
  o.p('wall', 'box', 0, (DOOR_HEIGHT + CEILING) / 2, Z(T / 2), DOOR_WIDTH, CEILING - DOOR_HEIGHT, T, paint);
  // Skirting and a slim cornice.
  const sk = SKIRT[kind];
  const skMat: MK = kind === 1 ? 'wood' : 'satin';
  o.p(skMat, 'box', -W / 2 + 0.03, 0.06, Z(D / 2), 0.02, 0.12, D, sk);
  o.p(skMat, 'box', W / 2 - 0.03, 0.06, Z(D / 2), 0.02, 0.12, D, sk);
  o.p(skMat, 'box', 0, 0.06, Z(D - 0.03), W, 0.12, 0.02, sk);
  for (const s of [-1, 1]) o.p(skMat, 'box', s * (dh + 0.08 + segW / 2), 0.06, Z(0.03), segW - 0.16, 0.12, 0.02, sk);
  if (kind !== 7 && kind !== 10) {
    const cc = 0xf4f2ec;
    o.p('satin', 'box', -W / 2 + 0.035, CEILING - 0.06, Z(D / 2), 0.03, 0.08, D, cc);
    o.p('satin', 'box', W / 2 - 0.035, CEILING - 0.06, Z(D / 2), 0.03, 0.08, D, cc);
    o.p('satin', 'box', 0, CEILING - 0.06, Z(D - 0.035), W, 0.08, 0.03, cc);
    o.p('satin', 'box', 0, CEILING - 0.06, Z(0.035), W, 0.08, 0.03, cc);
  }
  // Door case on the inside, and a mat.
  const fc = kind === 1 || kind === 9 ? 0x4a3020 : 0x3a3d42;
  for (const s of [-1, 1]) o.p('satin', 'box', s * (dh + 0.04), DOOR_HEIGHT / 2, Z(0.04), 0.08, DOOR_HEIGHT, 0.05, fc);
  o.p('satin', 'box', 0, DOOR_HEIGHT + 0.04, Z(0.04), DOOR_WIDTH + 0.16, 0.08, 0.05, fc);
  if (kind !== 10) o.p('rug', 'box', 0, 0.035, Z(0.75), Math.min(1.5, DOOR_WIDTH), 0.012, 0.9, 0x2a2a2c);
  // Front windows either side of the door (daylight panels behind glazing bars).
  const shop = kind !== 9 && kind !== 10 && kind !== 8;
  const wy0 = shop ? 0.45 : 0.95;
  const wy1 = shop ? 2.7 : 2.55;
  for (const s of [-1, 1]) {
    const free = segW - 0.6;
    if (free < 0.9) continue;
    const ww = Math.min(free, shop ? 3.6 : 1.6);
    const cu = s * (dh + 0.3 + free / 2);
    const wz = Z(0.025);
    o.p('window', 'box', cu, (wy0 + wy1) / 2, wz, ww, wy1 - wy0, 0.01, 0xffffff);
    const fr = shop ? 0x2d3035 : 0xf2f0ea;
    const fm: MK = shop ? 'metal' : 'satin';
    o.p(fm, 'box', cu, wy0 - 0.03, wz - 0.02, ww + 0.12, 0.06, 0.05, fr);
    o.p(fm, 'box', cu, wy1 + 0.03, wz - 0.02, ww + 0.12, 0.06, 0.05, fr);
    for (const e of [-1, 1]) o.p(fm, 'box', cu + e * (ww / 2 + 0.03), (wy0 + wy1) / 2, wz - 0.02, 0.06, wy1 - wy0 + 0.12, 0.05, fr);
    const bars = shop ? Math.max(1, Math.round(ww / 1.2)) : 2;
    for (let i = 1; i < bars; i++) o.p(fm, 'box', cu - ww / 2 + (i * ww) / bars, (wy0 + wy1) / 2, wz - 0.015, 0.035, wy1 - wy0, 0.03, fr);
    if (!shop) {
      o.p(fm, 'box', cu, (wy0 + wy1) / 2 + 0.25, wz - 0.015, ww, 0.035, 0.03, fr);
      o.p('satin', 'box', cu, wy0 - 0.08, wz - 0.07, ww + 0.2, 0.03, 0.14, 0xf2f0ea); // sill
      // Blinds half down in homes and offices.
      const bd = 0.3 + 0.4 * r.rnd();
      o.p('fabric', 'box', cu, wy1 - bd / 2, wz - 0.06, ww, bd, 0.01, pick(r.rnd, [0xe8e2d4, 0xd9d2c3, 0xc7c1b5]));
    }
  }
  // Light fittings on the shared grid.
  const f = r.b.frame;
  const ix0 = r.b.box.minX + WALL;
  const iz0 = r.b.box.minZ + WALL;
  const ix1 = r.b.box.maxX - WALL;
  const iz1 = r.b.box.maxZ - WALL;
  const lamps = lampGrid(kind, ix0, iz0, ix1, iz1);
  for (const l of lamps) {
    const { u, d } = r.local(l.x, l.z);
    lampFitting(r, P, u, d, f, kind, CEILING);
  }
  // Ceiling services: a smoke detector and a vent or two; an exit sign over the door in public places.
  o.p('satin', 'cyl', W * 0.18, CEILING - 0.04, Z(D * 0.4), 0.12, 0.04, 0.12, 0xf2f2ee);
  if (kind !== 9) {
    o.p('metal', 'box', -W * 0.25, CEILING - 0.025, Z(D * 0.7), 0.6, 0.02, 0.6, 0xd8d8d4);
    for (let i = -2; i <= 2; i++) o.p('matte', 'box', -W * 0.25 + i * 0.1, CEILING - 0.035, Z(D * 0.7), 0.05, 0.01, 0.5, 0x5a5a58);
  }
  if (kind !== 9 && kind !== 10) {
    o.p('satin', 'box', 0, DOOR_HEIGHT + 0.3, Z(0.08), 0.36, 0.16, 0.05, 0xf4f4f0);
    o.p('emit', 'box', 0, DOOR_HEIGHT + 0.3, Z(0.11), 0.3, 0.1, 0.01, 0x1fd65f);
  }
  // A wall clock above the back wall in shops, offices and diners.
  if (kind !== 7 && kind !== 10 && W > 5) {
    const cu = W * 0.3;
    o.p('satin', 'cyl', cu, 2.85, Z(D - 0.04), 0.36, 0.04, 0.36, 0x222222, Math.PI / 2);
    o.p('matte', 'cyl', cu, 2.85, Z(D - 0.065), 0.32, 0.01, 0.32, 0xf4f2ea, Math.PI / 2);
    o.p('matte', 'box', cu, 2.88, Z(D - 0.075), 0.012, 0.1, 0.004, 0x111111, 0, 0, 0.4);
    o.p('matte', 'box', cu + 0.03, 2.85, Z(D - 0.077), 0.13, 0.008, 0.004, 0x111111, 0, 0, 0.3);
  }
}

/** One wall face to line: along u (front / back) or along d (sides), at `at`, facing +1 / -1, from a to b. */
interface Face2 { alongU: boolean; at: number; dir: number; a: number; b: number; wall: number }
type Span = { a: number; b: number; h: number };

/** Interval [a, b] less the spans (sorted, merged): the pieces left. */
function subtract(a: number, b: number, cuts: Span[]): { a: number; b: number }[] {
  const out: { a: number; b: number }[] = [];
  let at = a;
  for (const c of [...cuts].sort((p, q) => p.a - q.a)) {
    if (c.b <= at) continue;
    if (c.a >= b) break;
    if (c.a > at) out.push({ a: at, b: Math.min(c.a, b) });
    at = Math.max(at, c.b);
  }
  if (at < b) out.push({ a: at, b });
  return out.filter((s) => s.b - s.a > 0.02);
}

/** Wood of interior doors and their cases, by building. */
const DOOR_WOOD = [0xf2efe8, 0x6b4a32, 0xe8e2d6, 0x3e2a1e, 0x9c7a56];

/**
 * A building drawn room by room from its floor plan (world/floorPlan.ts): per room a floor, a ceiling at the
 * plan's height, lined walls in the room's own paint (the faces of the partitions too, and the outside of the
 * rooms carved out of it), skirting and cornice, cased openings with a threshold, the closed doors of the
 * other flats, the front windows, one light fitting per room (by role), a smoke detector.
 */
function planShell(r: Room, plan: FloorPlan, P: Parts): void {
  const C = plan.ceiling;
  const o = new Obj(P, r.M, 0, 0, 0, r.W, r.D, C);
  const Z = (d: number) => -d;
  const T = 0.02;
  const dh = DOOR_WIDTH / 2;
  const home = r.b.interior === 'apartment';
  const wood = DOOR_WOOD[r.bi % DOOR_WOOD.length];
  const inside = (k: number, i: number): boolean => {
    const a = plan.rooms[k], b = plan.rooms[i];
    return k !== i && (a.u1 - a.u0) * (a.d1 - a.d0) < (b.u1 - b.u0) * (b.d1 - b.d0) && a.u0 >= b.u0 - 0.01 && a.u1 <= b.u1 + 0.01 && a.d0 >= b.d0 - 0.01 && a.d1 <= b.d1 + 0.01;
  };
  /** Openings (open doors) in the wall whose centre line is at `wall`. */
  const gapsOn = (alongU: boolean, wall: number): Span[] => {
    const out: Span[] = [];
    for (const dr of plan.doors) {
      if (dr.closed || dr.alongU !== alongU) continue;
      if (Math.abs((alongU ? dr.d : dr.u) - wall) > 0.1) continue;
      const c = alongU ? dr.u : dr.d;
      out.push({ a: c - dr.w / 2, b: c + dr.w / 2, h: dr.h });
    }
    return out;
  };
  const line = (f: Face2, a: number, b: number, y0: number, y1: number, mk: MK, inset: number, th: number, col: number): void => {
    if (b - a < 0.01 || y1 - y0 < 0.005) return;
    const pos = f.at + f.dir * (inset + th / 2);
    const m = (a + b) / 2;
    if (f.alongU) o.p(mk, 'box', m, (y0 + y1) / 2, Z(pos), b - a, y1 - y0, th, col);
    else o.p(mk, 'box', pos, (y0 + y1) / 2, Z(m), th, y1 - y0, b - a, col);
  };
  plan.rooms.forEach((rm, i) => {
    const z = r.zones[i];
    P.roomA = z.a;
    P.roomB = z.b;
    const kind = z.b[2];
    const rnd = rngFor(rm.seed);
    const nest = plan.rooms.reduce((n, _, k) => n + (inside(i, k) ? 1 : 0), 0);
    const lift = 0.003 * nest;
    const w = rm.u1 - rm.u0;
    const dp = rm.d1 - rm.d0;
    const cu = (rm.u0 + rm.u1) / 2;
    const cd = (rm.d0 + rm.d1) / 2;
    o.p('floor', 'box', cu, 0.01 + lift, Z(cd), w, 0.04, dp, 0xffffff);
    o.p('ceil', 'box', cu, C - 0.01 - lift, Z(cd), w, 0.03, dp, 0xffffff);
    const paint = pick(rnd, WALL_PAINT[kind] ?? WALL_PAINT[9]);
    const sk = home ? (kind === K_BATH ? 0xe8e8e4 : wood === 0x6b4a32 || wood === 0x3e2a1e ? wood : 0xf2efe8) : SKIRT[kind];
    const skMat: MK = sk === 0x6b4a32 || sk === 0x3e2a1e ? 'wood' : 'satin';
    const inner = plan.rooms.map((_, k) => k).filter((k) => inside(k, i));
    // The room's own four faces, then the outside of the rooms carved out of it.
    const faces: { f: Face2; cuts: Span[]; front: boolean }[] = [];
    const own: Face2[] = [
      { alongU: false, at: rm.u0, dir: 1, a: rm.d0, b: rm.d1, wall: rm.u0 - PART / 2 },
      { alongU: false, at: rm.u1, dir: -1, a: rm.d0, b: rm.d1, wall: rm.u1 + PART / 2 },
      { alongU: true, at: rm.d0, dir: 1, a: rm.u0, b: rm.u1, wall: rm.d0 - PART / 2 },
      { alongU: true, at: rm.d1, dir: -1, a: rm.u0, b: rm.u1, wall: rm.d1 + PART / 2 },
    ];
    for (const f of own) {
      const cuts: Span[] = [];
      for (const k of inner) {
        const q = plan.rooms[k];
        const touch = f.alongU ? Math.abs((f.dir > 0 ? q.d0 : q.d1) - f.at) < 0.06 : Math.abs((f.dir > 0 ? q.u0 : q.u1) - f.at) < 0.06;
        if (touch) cuts.push(f.alongU ? { a: q.u0 - PART, b: q.u1 + PART, h: C } : { a: q.d0 - PART, b: q.d1 + PART, h: C });
      }
      faces.push({ f, cuts, front: f.alongU && f.dir > 0 && rm.d0 < 0.05 });
    }
    for (const k of inner) {
      const q = plan.rooms[k];
      const out: Face2[] = [
        { alongU: false, at: q.u0 - PART, dir: -1, a: q.d0 - PART, b: q.d1 + PART, wall: q.u0 - PART / 2 },
        { alongU: false, at: q.u1 + PART, dir: 1, a: q.d0 - PART, b: q.d1 + PART, wall: q.u1 + PART / 2 },
        { alongU: true, at: q.d0 - PART, dir: -1, a: q.u0 - PART, b: q.u1 + PART, wall: q.d0 - PART / 2 },
        { alongU: true, at: q.d1 + PART, dir: 1, a: q.u0 - PART, b: q.u1 + PART, wall: q.d1 + PART / 2 },
      ];
      for (const f of out) {
        // only faces standing in this room (not against its own walls)
        if (f.alongU ? f.at <= rm.d0 + 0.05 || f.at >= rm.d1 - 0.05 : f.at <= rm.u0 + 0.05 || f.at >= rm.u1 - 0.05) continue;
        f.a = Math.max(f.a, f.alongU ? rm.u0 : rm.d0);
        f.b = Math.min(f.b, f.alongU ? rm.u1 : rm.d1);
        faces.push({ f, cuts: [], front: false });
      }
    }
    for (const { f, cuts, front } of faces) {
      const gaps = front ? (rm.u0 < 0 && rm.u1 > 0 ? [{ a: -dh, b: dh, h: DOOR_HEIGHT }] : []) : gapsOn(f.alongU, f.wall);
      const solid = subtract(f.a, f.b, [...cuts, ...gaps]);
      for (const sgm of solid) {
        line(f, sgm.a, sgm.b, 0, C, 'wall', 0, T, paint);
        line(f, sgm.a + 0.01, sgm.b - 0.01, 0, 0.12, skMat, T, 0.015, sk);
        if (kind !== K_BACK) line(f, sgm.a, sgm.b, C - 0.08, C, 'satin', T, 0.025, 0xf4f2ec);
      }
      for (const g of gaps) {
        const a = Math.max(g.a, f.a), b = Math.min(g.b, f.b);
        if (b - a < 0.05) continue;
        line(f, a, b, g.h, C, 'wall', 0, T, paint);
        if (front) continue;
        // the case round the opening (both sides get one: this room's here)
        line(f, a - 0.07, a, 0, g.h + 0.07, 'satin', T, 0.02, wood);
        line(f, b, b + 0.07, 0, g.h + 0.07, 'satin', T, 0.02, wood);
        line(f, a, b, g.h, g.h + 0.07, 'satin', T, 0.02, wood);
      }
    }
    // One light per room (a grid in the big ones), its fitting by role.
    for (const l of lampGrid(kind, z.a[0], z.a[1], z.a[2], z.a[3])) {
      const { u, d } = r.local(l.x, l.z);
      lampFitting(r, P, u, d, r.b.frame, kind, C);
    }
    const sx = cu + w * 0.22;
    const sz = rm.d0 + dp * 0.3;
    if (kind !== K_BATH && w > 1.6) o.p('satin', 'cyl', sx, C - 0.04, Z(sz), 0.12, 0.04, 0.12, 0xf2f2ee);
    // Front windows (daylight panels behind glazing bars), either side of the front door.
    if (rm.d0 < 0.05) {
      const shop = !home && r.kind !== 10 && r.kind !== 8;
      const wy0 = shop ? 0.45 : kind === K_BATH ? 1.4 : 0.95;
      const wy1 = shop ? 2.7 : Math.min(2.55, C - 0.4);
      const holes = rm.u0 < 0 && rm.u1 > 0 ? [{ a: -dh - 0.3, b: dh + 0.3, h: C }] : [];
      for (const seg of subtract(rm.u0 + 0.3, rm.u1 - 0.3, holes)) {
        const free = seg.b - seg.a;
        if (free < 0.9) continue;
        const n = shop ? 1 : Math.max(1, Math.min(3, Math.floor(free / 2.4)));
        const ww = Math.min(free / n - 0.3, shop ? 3.6 : 1.4);
        for (let j = 0; j < n; j++) {
          const wu = seg.a + ((j + 0.5) * free) / n;
          const wz = Z(rm.d0 + 0.025);
          o.p('window', 'box', wu, (wy0 + wy1) / 2, wz, ww, wy1 - wy0, 0.01, 0xffffff);
          const fr = shop ? 0x2d3035 : 0xf2f0ea;
          const fm: MK = shop ? 'metal' : 'satin';
          o.p(fm, 'box', wu, wy0 - 0.03, wz - 0.02, ww + 0.12, 0.06, 0.05, fr);
          o.p(fm, 'box', wu, wy1 + 0.03, wz - 0.02, ww + 0.12, 0.06, 0.05, fr);
          for (const e of [-1, 1]) o.p(fm, 'box', wu + e * (ww / 2 + 0.03), (wy0 + wy1) / 2, wz - 0.02, 0.06, wy1 - wy0 + 0.12, 0.05, fr);
          if (shop) {
            const bars = Math.max(1, Math.round(ww / 1.2));
            for (let b2 = 1; b2 < bars; b2++) o.p(fm, 'box', wu - ww / 2 + (b2 * ww) / bars, (wy0 + wy1) / 2, wz - 0.015, 0.035, wy1 - wy0, 0.03, fr);
            continue;
          }
          o.p(fm, 'box', wu, wy0 + (wy1 - wy0) * 0.62, wz - 0.015, ww, 0.035, 0.03, fr);
          o.p(fm, 'box', wu, (wy0 + wy1) / 2, wz - 0.015, 0.035, wy1 - wy0, 0.03, fr);
          o.p('satin', 'box', wu, wy0 - 0.08, wz - 0.07, ww + 0.2, 0.03, 0.14, 0xf2f0ea); // sill
          if (kind === K_BATH) o.p('glass', 'box', wu, (wy0 + wy1) / 2, wz - 0.03, ww, wy1 - wy0, 0.005, 0xffffff);
          else {
            // blinds or curtains, part drawn
            const bd = 0.25 + 0.45 * rnd();
            if (rnd() < 0.5) o.p('fabric', 'box', wu, wy1 - bd / 2, wz - 0.06, ww, bd, 0.01, pick(rnd, [0xe8e2d4, 0xd9d2c3, 0xc7c1b5]));
            else {
              const cc = pick(rnd, [0x7a2e2e, 0x2e4a7a, 0xc9b79c, 0x5f6b55, 0xe8e2d4, 0x8c6d9e]);
              for (const e of [-1, 1]) o.p('fabric', 'box', wu + e * (ww / 2 + 0.05), (wy0 - 0.15 + wy1 + 0.2) / 2, wz - 0.09, 0.32, wy1 - wy0 + 0.35, 0.06, cc);
              o.p('chrome', 'cyl6', wu, wy1 + 0.2, wz - 0.09, 0.025, ww + 0.9, 0.025, 0x9a8a70, 0, 0, Math.PI / 2);
            }
          }
        }
      }
    }
  });
  // The partitions themselves (their ends and the jambs of the openings show), and the floor across each opening.
  for (const wl of plan.walls) {
    const cu = (wl.u0 + wl.u1) / 2, cd = (wl.d0 + wl.d1) / 2;
    zoneAt(r, P, cu, cd);
    o.p('paint', 'box', cu, (wl.y0 + wl.y1) / 2, Z(cd), wl.u1 - wl.u0 - 0.002, wl.y1 - wl.y0 - 0.002, wl.d1 - wl.d0 - 0.002, 0xe9e4da);
  }
  for (const dr of plan.doors) {
    const side = (s: number) => {
      const off = PART / 2 + 0.3;
      zoneAt(r, P, dr.alongU ? dr.u : dr.u + s * off, dr.alongU ? dr.d + s * off : dr.d);
    };
    if (!dr.closed) {
      side(-1);
      const tw = dr.alongU ? dr.w : PART + 0.04;
      const td = dr.alongU ? PART + 0.04 : dr.w;
      o.p('wood', 'box', dr.u, 0.015, Z(dr.d), tw, 0.03, td, 0x8a6a4a);
      continue;
    }
    // A closed door (another flat, a riser): leaf, case, handle and a number on the faces that are rooms.
    for (const s of [-1, 1]) {
      const rk = s < 0 ? dr.a : dr.b;
      if (rk < 0) continue;
      side(s);
      const off = s * (PART / 2 + 0.02);
      const pu = dr.alongU ? dr.u : dr.u + off;
      const pd = dr.alongU ? dr.d + off : dr.d;
      const W2 = dr.w, H2 = dr.h;
      const sx2 = dr.alongU ? W2 : 0.04, sz2 = dr.alongU ? 0.04 : W2;
      o.p('satin', 'box', pu, H2 / 2, Z(pd), sx2, H2, sz2, pick(r.rnd, [0x2f3e46, 0x6b4a32, 0x7a2e2e, 0xe8e2d6, 0x3d5a45]));
      const ex = dr.alongU ? 1 : 0, ez = dr.alongU ? 0 : 1;
      for (const e of [-1, 1]) {
        const cu2 = pu + ex * e * (W2 / 2 + 0.04);
        const cd2 = pd + ez * e * (W2 / 2 + 0.04);
        o.p('satin', 'box', cu2, (H2 + 0.07) / 2, Z(cd2), dr.alongU ? 0.07 : 0.05, H2 + 0.07, dr.alongU ? 0.05 : 0.07, 0xf2efe8);
      }
      o.p('satin', 'box', pu, H2 + 0.035, Z(pd), dr.alongU ? W2 + 0.15 : 0.05, 0.07, dr.alongU ? 0.05 : W2 + 0.15, 0xf2efe8);
      const hu = pu + ex * (W2 / 2 - 0.1) + (dr.alongU ? 0 : s * 0.04);
      const hd = pd + ez * (W2 / 2 - 0.1) + (dr.alongU ? s * 0.04 : 0);
      o.p('chrome', 'sph', hu, 1.0, Z(hd), 0.06, 0.06, 0.06, 0xc8b070);
      const nu = pu + (dr.alongU ? 0 : s * 0.03), nd = pd + (dr.alongU ? s * 0.03 : 0);
      o.p('chrome', 'box', nu, 1.6, Z(nd), dr.alongU ? 0.12 : 0.01, 0.08, dr.alongU ? 0.01 : 0.12, 0xc8b070);
    }
  }
  // The street door: its case, a mat; an exit sign and a clock in shops.
  zoneAt(r, P, 0, 0.5);
  const fc = home ? wood : 0x3a3d42;
  for (const s2 of [-1, 1]) o.p('satin', 'box', s2 * (dh + 0.04), DOOR_HEIGHT / 2, Z(0.04), 0.08, DOOR_HEIGHT, 0.05, fc);
  o.p('satin', 'box', 0, DOOR_HEIGHT + 0.04, Z(0.04), DOOR_WIDTH + 0.16, 0.08, 0.05, fc);
  if (r.kind !== 10) o.p('rug', 'box', 0, 0.035, Z(0.75), Math.min(1.5, DOOR_WIDTH), 0.012, 0.9, 0x2a2a2c);
  if (!home && r.kind !== 10) {
    o.p('satin', 'box', 0, DOOR_HEIGHT + 0.3, Z(0.08), 0.36, 0.16, 0.05, 0xf4f4f0);
    o.p('emit', 'box', 0, DOOR_HEIGHT + 0.3, Z(0.11), 0.3, 0.1, 0.01, 0x1fd65f);
  }
}

function lampFitting(r: Room, P: Parts, u: number, d: number, _f: Building['frame'], lk: number, C: number): void {
  const o = new Obj(P, r.M, u, d, 0, 1, 1, 1);
  const k = KINDS[lk];
  switch (lk) {
    case K_KITCHEN:
      // Recessed spots.
      o.p('chrome', 'cyl', 0, C - 0.015, 0, 0.11, 0.02, 0.11, 0xd0d0d0);
      o.p('lamp', 'cyl', 0, C - 0.03, 0, 0.075, 0.01, 0.075, 0xfff0d8);
      return;
    case K_BATH:
      // A sealed tube fitting.
      o.p('satin', 'box', 0, C - 0.03, 0, 0.66, 0.05, 0.1, 0xf2f2ee);
      o.p('lamp', 'box', 0, C - 0.06, 0, 0.6, 0.02, 0.07, 0xf4f8ff);
      return;
    case K_BEDROOM: {
      // Ceiling rose, flex and a fabric drum shade.
      const y = C - 0.55;
      o.p('satin', 'cyl', 0, C - 0.02, 0, 0.16, 0.04, 0.16, 0xf4f2ec);
      o.p('rubber', 'cyl6', 0, (C + y) / 2, 0, 0.01, C - y, 0.01, 0xeeeeee);
      o.p('fabric', 'cyl', 0, y - 0.11, 0, 0.42, 0.22, 0.42, pick(r.rnd, [0xe8dcc4, 0xc9b79c, 0x8e9aa5, 0xd9c2c2]));
      o.p('lamp', 'sph', 0, y - 0.15, 0, 0.09, 0.09, 0.09, 0xffe2b0);
      return;
    }
    case K_HALL:
      // A flush glass dome.
      o.p('chrome', 'cyl', 0, C - 0.015, 0, 0.3, 0.03, 0.3, 0xc8c2b4);
      o.p('lamp', 'sph', 0, C - 0.03, 0, 0.26, 0.1, 0.26, 0xfff0d8);
      return;
    case K_BACK:
      // Fluorescent batten.
      o.p('metal', 'box', 0, C - 0.04, 0, 1.26, 0.06, 0.12, 0xe8e8e6);
      o.p('lamp', 'box', 0, C - 0.08, 0, 1.2, 0.03, 0.07, 0xf4f8ff);
      return;
  }
  switch (k) {
    case 'store': case 'office': case 'hospital': case 'police': case 'gunstore':
      // Recessed LED troffer: a metal frame and an opal diffuser.
      o.p('metal', 'box', 0, C - 0.02, 0, 1.22, 0.03, 0.62, 0xe8e8e6);
      o.p('lamp', 'box', 0, C - 0.04, 0, 1.12, 0.01, 0.52, 0xfff8ee);
      break;
    case 'dealership':
      o.p('metal', 'box', 0, C - 0.02, 0, 1.24, 0.03, 1.24, 0xe8e8e6);
      o.p('lamp', 'box', 0, C - 0.04, 0, 1.14, 0.01, 1.14, 0xffffff);
      break;
    case 'bank': case 'boutique':
      // Round downlights.
      o.p('chrome', 'cyl', 0, C - 0.02, 0, 0.22, 0.03, 0.22, 0xd0d0d0);
      o.p('lamp', 'cyl', 0, C - 0.04, 0, 0.16, 0.01, 0.16, 0xfff0d8);
      break;
    case 'diner': case 'apartment': {
      // Pendant: cord, shade, glowing bulb (a ceiling rose in homes).
      const drop = k === 'diner' ? 1.2 : 0.7;
      if (k === 'apartment') o.p('satin', 'cyl', 0, C - 0.02, 0, 0.16, 0.04, 0.16, 0xf4f2ec);
      const y = C - drop;
      o.p('rubber', 'cyl6', 0, (C + y) / 2, 0, 0.012, drop, 0.012, 0x111111);
      const sc = k === 'diner' ? 0xb0121f : pick(r.rnd, [0x2d3a3a, 0xd8cfb8, 0x1f1f1f, 0x7a6a4f]);
      o.p(k === 'diner' ? 'gloss' : 'matte', 'shade', 0, y - 0.12, 0, 0.42, 0.24, 0.42, sc);
      o.p('lamp', 'sph', 0, y - 0.2, 0, 0.12, 0.12, 0.12, 0xffe2b0);
      break;
    }
    case 'club':
      // Small coloured spots on a truss bar.
      o.p('metal', 'box', 0, C - 0.25, 0, 1.6, 0.06, 0.06, 0x222222);
      for (const x of [-0.6, 0, 0.6]) {
        o.p('metal', 'cyl', x, C - 0.38, 0, 0.14, 0.22, 0.14, 0x111111, 0.4);
        o.p('neon', 'cyl', x, C - 0.5, 0.05, 0.1, 0.01, 0.1, pick(r.rnd, [0xff2fa8, 0x18f0ff, 0xb44dff]), 0.4);
      }
      break;
    case 'warehouse':
      // High-bay: a chain-hung aluminium dome.
      o.p('metal', 'cyl6', 0, C - 0.25, 0, 0.02, 0.5, 0.02, 0x777777);
      o.p('brushed', 'shade', 0, C - 0.65, 0, 0.6, 0.3, 0.6, 0xc0c4c8);
      o.p('lamp', 'cyl', 0, C - 0.79, 0, 0.5, 0.01, 0.5, 0xfff4e6);
      break;
  }
}

// ---------------------------------------------------------------------------------------------
// Furniture builders (object space: width W along x, front at +z, depth D, height H; y from the floor)
// ---------------------------------------------------------------------------------------------

type Prod = 'can' | 'bottle' | 'pet' | 'cereal' | 'packet' | 'pouch' | 'jar' | 'tub' | 'multipack' | 'ammo' | 'carton';

/**
 * Fill a shelf run with stock at real sizes: facings of one product side by side, rows going back,
 * a few gaps and pulled-forward items, the odd one fallen over. zFront: the shelf's front edge;
 * flip: the shelf faces -z.
 */
/** A shelf row of goods. A generator: it yields after each product's facings (a long cooler row is ~2,500 parts). */
function* stock(o: Obj, x0: number, x1: number, y: number, zFront: number, depth: number, maxH: number, rnd: () => number, flip = false, mix: 'grocery' | 'drinks' | 'ammo' | 'boxes' = 'grocery'): Generator<void> {
  const back = flip ? 1 : -1; // into the shelf
  const ry0 = flip ? Math.PI : 0;
  const choose = (): Prod => {
    const t = rnd();
    if (mix === 'drinks') return t < 0.35 ? 'pet' : t < 0.6 ? 'bottle' : t < 0.85 ? 'can' : t < 0.93 ? 'multipack' : 'carton';
    if (mix === 'ammo' || mix === 'boxes') return 'ammo';
    return t < 0.2 ? 'cereal' : t < 0.36 ? 'packet' : t < 0.5 ? 'pouch' : t < 0.62 ? 'can' : t < 0.72 ? 'jar' : t < 0.8 ? 'tub' : t < 0.9 ? 'bottle' : t < 0.95 ? 'pet' : 'multipack';
  };
  // Real sizes (width, height, depth) and which geometry/material draw them.
  const size = (p: Prod): [number, number, number] => {
    switch (p) {
      case 'can': return [0.066, 0.122, 0.066];
      case 'bottle': return [0.072, 0.25 + rnd() * 0.06, 0.072];
      case 'pet': return [0.082, 0.28 + rnd() * 0.04, 0.082];
      case 'cereal': return [0.19 + rnd() * 0.03, 0.27 + rnd() * 0.05, 0.07];
      case 'packet': return [0.1 + rnd() * 0.05, 0.15 + rnd() * 0.08, 0.05 + rnd() * 0.03];
      case 'pouch': return [0.18 + rnd() * 0.06, 0.24 + rnd() * 0.06, 0.09];
      case 'jar': return [0.08, 0.11 + rnd() * 0.04, 0.08];
      case 'tub': return [0.11, 0.08 + rnd() * 0.03, 0.11];
      case 'multipack': return [0.2, 0.125, 0.135];
      case 'carton': return [0.07, 0.2, 0.07];
      case 'ammo': return [0.11 + rnd() * 0.05, 0.065 + rnd() * 0.04, 0.08];
    }
  };
  let x = x0 + 0.015;
  while (x < x1 - 0.05) {
    yield;
    if (rnd() < 0.05) { x += 0.05 + rnd() * 0.12; continue; } // a sold-out gap
    let p = choose();
    let [w, h, d] = size(p);
    if (h > maxH - 0.01) { p = 'can'; [w, h, d] = size(p); if (h > maxH) { x += 0.1; continue; } }
    const col = mix === 'drinks' ? pick(rnd, DRINK) : mix === 'ammo' || mix === 'boxes' ? pick(rnd, [0x6b7f3a, 0xb08d57, 0x8d1c1c, 0x2b3a55, 0x3a3a3a, 0xc9a227]) : pick(rnd, PACK);
    const facings = 2 + Math.floor(rnd() * (w < 0.1 ? 6 : 3));
    const rows = Math.max(1, Math.min(4, Math.floor(depth / (d + 0.005))));
    for (let i = 0; i < facings && x + w < x1; i++) {
      const cx = x + w / 2;
      const pulled = rnd() < 0.12 ? rnd() * 0.035 : 0;
      const wob = (rnd() - 0.5) * 0.08;
      const missing = rnd() < 0.08 ? 1 : 0; // the front one has been bought
      if (rnd() < 0.012 && (p === 'can' || p === 'bottle' || p === 'pet' || p === 'jar')) {
        // Fallen over on the shelf.
        item(o, p, cx, y + w / 2, zFront + back * (h / 2 + 0.01), w, h, d, col, ry0 + Math.PI / 2, Math.PI / 2);
        x += Math.max(w, 0.05) + 0.004;
        continue;
      }
      for (let k = missing; k < rows; k++) {
        const z = zFront + back * (d / 2 + 0.006 + k * (d + 0.004)) - back * (k === missing ? pulled : 0);
        item(o, p, cx, y, z, w, h, d, col, ry0 + (k === missing ? wob : 0), 0);
        // Cans and tubs stack two high where there's room.
        if ((p === 'can' || p === 'tub' || p === 'ammo') && h * 2 + 0.02 < maxH && k === rows - 1 - (rows > 1 ? 1 : 0)) item(o, p, cx, y + h + 0.002, z, w, h, d, col, ry0, 0);
      }
      x += w + (p === 'can' || p === 'bottle' || p === 'pet' ? 0.004 : 0.006);
    }
    x += 0.01;
  }
}

/** One product standing on y (base), centred at (x, z). rx: lying down. */
function item(o: Obj, p: Prod, x: number, y: number, z: number, w: number, h: number, d: number, col: number, ry: number, rx: number): void {
  const yc = rx ? y : y + h / 2;
  const ry2 = rx ? 0 : ry;
  const rz = rx ? Math.PI / 2 : 0;
  switch (p) {
    case 'can': o.p('prodCan', 'can', x, yc, z, w, h, d, col, 0, ry2, rz); break;
    case 'bottle': o.p('bottle', 'bottle', x, yc, z, w, h, d, col, 0, ry2, rz); break;
    case 'pet': o.p('pbottle', 'pet', x, yc, z, w, h, d, col, 0, ry2, rz); break;
    case 'jar':
      o.p('jar', 'jar', x, yc, z, w, h * 0.86, d, pick(() => (col % 97) / 97, [0x8a1c22, 0xc46a1a, 0xd9a21b, 0x4a2a1a, 0x6b8e23]), 0, ry2, rz);
      if (!rx) o.p('metal', 'cyl', x, y + h * 0.93, z, w * 0.98, h * 0.14, d * 0.98, col);
      break;
    case 'tub':
      o.p('tub', 'tub', x, yc, z, w, h * 0.9, d, col, 0, ry2);
      o.p('gloss', 'cyl', x, y + h * 0.95, z, w * 1.02, h * 0.1, d * 1.02, col);
      break;
    case 'pouch': o.p('pouch', 'pouch', x, yc, z, w, h, d, col, -0.06, ry2); break;
    case 'multipack': {
      for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) o.p('prodCan', 'can', x - 0.066 + i * 0.066, y + 0.061, z - 0.033 + k * 0.066, 0.064, 0.12, 0.064, col);
      o.p('wrap', 'rbox', x, y + 0.063, z, w + 0.006, h + 0.006, d + 0.006, 0xffffff, 0, ry2);
      o.p('card', 'box', x, y + h - 0.012, z, w * 0.9, 0.02, d * 0.9, col, 0, ry2);
      break;
    }
    default: o.p('card', 'box', x, yc, z, w - 0.004, h, d, col, 0, ry2);
  }
}

/** Store gondola (double-sided shelving) running along x. */
function* gondola(o: Obj, rnd: () => number): Generator<void> {
  const { W, D, H } = o;
  const metal = 0xe4e4e0;
  o.bx('satin', -W / 2, 0, -D / 2 + 0.03, W / 2, 0.12, D / 2 - 0.03, 0x34373c);
  o.bx('peg', -W / 2 + 0.02, 0.12, -0.02, W / 2 - 0.02, H - 0.02, 0.02, 0xd8d8d2);
  for (const e of [-1, 1]) {
    o.bx('satin', e * W / 2 - (e > 0 ? 0.03 : 0), 0, -D / 2, e * W / 2 + (e < 0 ? 0.03 : 0), H, D / 2, 0xd0d0cc);
    // End cap promo panel.
    o.p('art', 'box', e * (W / 2 + 0.005), H - 0.3, 0, 0.01, 0.4, D * 0.8, pick(rnd, PACK));
  }
  const levels = [0.12, 0.52, 0.92, 1.3];
  for (const side of [1, -1]) {
    for (let i = 0; i < levels.length; i++) {
      const y = levels[i];
      const sd = D / 2 - 0.05;
      if (i > 0) o.p('metal', 'box', 0, y - 0.012, side * (sd / 2 + 0.03), W - 0.08, 0.024, sd, metal);
      o.p('tag', 'box', 0, y - 0.005, side * (D / 2 - 0.01), W - 0.08, 0.04, 0.008, 0xdadcdc, 0, side < 0 ? Math.PI : 0); // price strip
      // A hanging promo wobbler now and then.
      if (i > 0 && rnd() < 0.25) o.p('card', 'box', -W / 2 + 0.3 + rnd() * (W - 0.6), y - 0.07, side * (D / 2 + 0.03), 0.1, 0.1, 0.004, pick(rnd, [0xffd21f, 0xe63946]), 0.2, side < 0 ? Math.PI : 0);
      const top = i + 1 < levels.length ? levels[i + 1] - 0.04 : H - 0.03;
      yield* stock(o, -W / 2 + 0.04, W / 2 - 0.04, y + 0.002, side * (D / 2 - 0.02), sd - 0.02, top - y - 0.02, rnd, side < 0);
    }
  }
}

/** Multi-door drinks cooler against a wall. */
function* cooler(o: Obj, rnd: () => number): Generator<void> {
  const { W, D, H } = o;
  const z0 = -D / 2;
  const z1 = D / 2;
  o.bx('satin', -W / 2, 0, z0, W / 2, 0.22, z1 - 0.02, 0x1d1f23); // kick
  o.bx('satin', -W / 2, H - 0.28, z0, W / 2, H, z1, 0xeeeeec); // header
  o.p('neon', 'box', 0, H - 0.14, z1 + 0.004, W - 0.2, 0.14, 0.006, 0xff2b3b);
  o.bx('satin', -W / 2, 0.22, z0, W / 2, H - 0.28, z0 + 0.04, 0x2a2d31); // back
  o.p('emit', 'box', 0, (0.22 + H - 0.28) / 2, z0 + 0.05, W - 0.06, H - 0.55, 0.01, 0xdfeaf5);
  for (const e of [-1, 1]) o.bx('satin', e * W / 2 - (e > 0 ? 0.04 : 0), 0.22, z0, e * W / 2 + (e < 0 ? 0.04 : 0), H - 0.28, z1, 0xeeeeec);
  const levels = [0.26, 0.6, 0.94, 1.28, 1.62];
  for (const y of levels) {
    o.p('metal', 'box', 0, y - 0.01, (z0 + z1) / 2 - 0.02, W - 0.1, 0.015, D - 0.16, 0xb8bcc0);
    o.p('tag', 'box', 0, y - 0.005, z1 - 0.09, W - 0.12, 0.03, 0.006, 0xdadcdc);
    yield* stock(o, -W / 2 + 0.06, W / 2 - 0.06, y, z1 - 0.1, D - 0.2, 0.31, rnd, false, 'drinks');
  }
  const doors = Math.max(1, Math.round(W / 0.78));
  const dw = W / doors;
  for (let i = 0; i <= doors; i++) o.p('metal', 'box', -W / 2 + i * dw, (0.22 + H - 0.28) / 2, z1 - 0.025, 0.05, H - 0.5, 0.05, 0x1a1a1c);
  for (let i = 0; i < doors; i++) {
    const cx = -W / 2 + (i + 0.5) * dw;
    o.p('glass', 'box', cx, (0.22 + H - 0.28) / 2, z1 - 0.02, dw - 0.05, H - 0.52, 0.01, 0xdfefff);
    o.p('chrome', 'box', cx + (i % 2 ? -1 : 1) * (dw / 2 - 0.08), 1.1, z1 + 0.02, 0.025, 0.7, 0.03, 0xcccccc);
  }
}

/** A shop / reception / bank counter. Clerk works behind (-z); customers in front (+z). */
function counter(o: Obj, style: 'store' | 'bank' | 'gun' | 'white' | 'hospital' | 'police' | 'office' | 'boutique', rnd: () => number): void {
  const { W, D, H } = o;
  const body = { store: 0xd9d4c7, bank: 0x5b3c26, gun: 0x2e2f33, white: 0xf3f3f1, hospital: 0xf4f6f6, police: 0x1e2f5a, office: 0xf2f2f0, boutique: 0xf3e9d2 }[style];
  const topC = { store: 0x34373c, bank: 0xe3ddd2, gun: 0x1a1a1c, white: 0x9a7b5a, hospital: 0xd8e4e2, police: 0x6b7480, office: 0x8a6a4a, boutique: 0x2a2a2a }[style];
  const topM: MK = style === 'bank' || style === 'boutique' ? 'gloss' : style === 'white' || style === 'office' ? 'wood' : 'satin';
  o.bx('satin', -W / 2 + 0.04, 0, -D / 2 + 0.06, W / 2 - 0.04, 0.1, D / 2 - 0.08, 0x18191b); // recessed kick
  o.bx(style === 'bank' ? 'wood' : 'satin', -W / 2, 0.1, -D / 2, W / 2, H - 0.04, D / 2, body);
  o.bx(topM, -W / 2 - 0.02, H - 0.04, -D / 2 - 0.02, W / 2 + 0.02, H, D / 2 + 0.04, topC);
  if (style === 'bank') {
    // Panelled front with pilasters.
    for (let x = -W / 2 + 0.45; x < W / 2 - 0.2; x += 0.9) o.p('wood', 'box', x, (H + 0.1) / 2, D / 2 + 0.01, 0.08, H - 0.2, 0.02, 0x6e4a30);
    // Glass screen with a brushed frame and teller openings.
    const sh = 1.1;
    o.p('glass', 'box', 0, H + sh / 2, 0, W - 0.04, sh, 0.012, 0xffffff);
    o.p('brushed', 'box', 0, H + sh, 0, W, 0.04, 0.05, 0xc9b27c);
    for (let x = -W / 2; x <= W / 2 + 0.01; x += W / Math.max(1, Math.round(W / 1.6))) o.p('brushed', 'box', x, H + sh / 2, 0, 0.04, sh, 0.05, 0xc9b27c);
    for (let x = -W / 2 + 0.8; x < W / 2 - 0.4; x += 1.6) {
      o.p('screen', 'box', x, H + 0.2, -0.25, 0.4, 0.26, 0.02, 0x2d6cdf, -0.1);
      o.p('satin', 'box', x, H + 0.04, -0.2, 0.12, 0.06, 0.08, 0x222222);
      o.p('brushed', 'box', x + 0.3, H + 0.03, 0.2, 0.3, 0.02, 0.08, 0xc9b27c); // name plate
    }
    return;
  }
  if (style === 'police') {
    o.p('glass', 'box', 0, H + 0.6, 0.1, W - 0.04, 1.2, 0.015, 0xffffff);
    o.p('metal', 'box', 0, H + 1.2, 0.1, W, 0.05, 0.06, 0x2a2d31);
    for (const e of [-1, 1]) o.p('metal', 'box', e * W / 2, H + 0.6, 0.1, 0.05, 1.2, 0.06, 0x2a2d31);
    o.p('satin', 'box', 0, H * 0.6, D / 2 + 0.01, W * 0.6, 0.18, 0.01, 0xf2d24b); // crest band
    o.p('screen', 'box', -W * 0.25, H + 0.22, -0.2, 0.5, 0.3, 0.02, 0x2a6fbf);
    o.p('satin', 'box', -W * 0.25, H + 0.04, -0.2, 0.14, 0.06, 0.1, 0x222222);
    o.p('metal', 'box', W * 0.15, H + 0.03, 0.3, 0.2, 0.05, 0.15, 0x444444); // intercom
    return;
  }
  if (style === 'gun') {
    // Glass showcase front: pistols on dark felt inside.
    o.p('matte', 'box', 0, H - 0.3, 0, W - 0.1, 0.02, D - 0.12, 0x232a24);
    o.p('glass', 'box', 0, H - 0.17, D / 2 + 0.005, W - 0.04, 0.24, 0.01, 0xffffff);
    for (let x = -W / 2 + 0.3; x < W / 2 - 0.2; x += 0.42) pistol(o, x, H - 0.27, 0.05 + (rnd() - 0.5) * 0.1, rnd() < 0.5 ? 0x1b1b1f : 0x5a5d62, true);
    o.p('emit', 'box', 0, H - 0.07, 0, W - 0.1, 0.01, 0.04, 0xf0f4ff);
  }
  if (style === 'hospital') o.p('satin', 'box', 0, H * 0.55, D / 2 + 0.008, W, 0.14, 0.01, 0x2a9d8f);
  if (style === 'white' || style === 'office') for (let x = -W / 2 + 0.06; x < W / 2; x += 0.12) o.p('wood', 'box', x, H * 0.5, D / 2 + 0.012, 0.07, H - 0.25, 0.02, 0x8a6a4a);
  if (style === 'boutique') o.p('brushed', 'box', 0, H - 0.08, D / 2 + 0.012, W, 0.03, 0.01, 0xc9a45c);
  // Till / monitor on the top, facing the clerk; a card reader for customers.
  const tx = W * 0.22;
  if (style === 'store' || style === 'gun' || style === 'boutique') {
    o.p('satin', 'box', tx, H + 0.05, -0.12, 0.34, 0.09, 0.3, 0x2a2b2e); // cash drawer / base
    o.p('metal', 'box', tx, H + 0.19, -0.1, 0.04, 0.2, 0.04, 0x333333);
    o.p('satin', 'box', tx, H + 0.33, -0.1, 0.34, 0.24, 0.03, 0x1b1c1e, -0.25);
    o.p('screen', 'box', tx, H + 0.33, -0.12, 0.3, 0.2, 0.01, 0x2c8f5a, -0.25 + Math.PI, 0, 0);
    o.p('satin', 'box', tx - 0.35, H + 0.03, 0.18, 0.08, 0.05, 0.16, 0x1d1d1f, -0.3);
    o.p('screen', 'box', tx - 0.35, H + 0.06, 0.16, 0.06, 0.04, 0.005, 0x3fa7ff, -1.2);
  } else {
    o.p('satin', 'box', tx, H + 0.03, -0.18, 0.2, 0.02, 0.15, 0x222222);
    o.p('metal', 'box', tx, H + 0.15, -0.18, 0.04, 0.22, 0.03, 0x333333);
    o.p('satin', 'box', tx, H + 0.34, -0.18, 0.56, 0.34, 0.03, 0x1b1c1e);
    o.p('screen', 'box', tx, H + 0.34, -0.2, 0.52, 0.3, 0.005, 0x3a72c8);
    o.p('satin', 'box', tx, H + 0.012, -0.0, 0.42, 0.015, 0.14, 0x2a2a2a); // keyboard
  }
  if (style === 'store') {
    // Impulse rack of sweets on the customer side.
    const rx = -W * 0.25;
    o.p('metal', 'box', rx, H + 0.02, D / 2 - 0.15, 0.6, 0.03, 0.26, 0xcfcfcf);
    for (let i = 0; i < 6; i++) o.p('prodBox', 'box', rx - 0.25 + i * 0.1, H + 0.09, D / 2 - 0.15, 0.08, 0.12, 0.22, pick(rnd, PACK), -0.25);
  }
  if (style === 'boutique') {
    o.p('matte', 'box', -W * 0.2, H + 0.15, 0, 0.28, 0.3, 0.12, 0xe9dcc4); // paper bags
    o.p('matte', 'box', -W * 0.2 + 0.32, H + 0.12, 0, 0.24, 0.24, 0.1, 0x222222);
  }
}

/** A pistol, side-on on a board or lying flat in a case: slide, frame, angled grip, trigger guard. */
function pistol(o: Obj, x: number, y: number, z: number, col: number, flat: boolean): void {
  const rx = flat ? -Math.PI / 2 : 0;
  const P = (mk: MK, gk: GK, dx: number, dy: number, sx: number, sy: number, sz: number, c: number, rz = 0) => {
    // Lying flat, the gun's "up" becomes +z.
    if (flat) o.p(mk, gk, x + dx, y + 0.015, z - dy, sx, sz, sy, c, 0, 0, rz ? 0 : 0);
    else o.p(mk, gk, x + dx, y + dy, z, sx, sy, sz, c, 0, 0, rz);
  };
  void rx;
  P('metal', 'box', 0, 0.02, 0.19, 0.032, 0.028, col); // slide
  for (let i = 0; i < 6; i++) P('matte', 'box', -0.07 + i * 0.008, 0.022, 0.003, 0.026, 0.03, 0x111111); // serrations
  P('metal', 'box', 0.01, -0.006, 0.16, 0.02, 0.024, 0x1e1e20); // frame
  P('rubber', 'box', -0.06, -0.055, 0.036, 0.1, 0.03, 0x161616, 0.28); // grip
  P('metal', 'box', -0.01, -0.03, 0.045, 0.006, 0.02, 0x1e1e20); // trigger guard
  P('metal', 'cyl6', 0.098, 0.022, 0.012, 0.004, 0.012, 0x050505); // muzzle
  P('metal', 'box', 0.085, 0.04, 0.008, 0.006, 0.006, 0x111111); // front sight
}

/** A long gun hung horizontally (muzzle to +x): stock, receiver, grip, magazine, handguard, barrel, optic. */
function longGun(o: Obj, x: number, y: number, z: number, len: number, col: number, wood: boolean): void {
  const L = len;
  const sh = wood; // wooden furniture = shotgun / hunting rifle, no magazine well
  const furn = wood ? 0x6b4423 : 0x1c1c1e;
  const fm: MK = wood ? 'wood' : 'rubber';
  o.p(fm, 'box', x - L * 0.36, y - 0.015, z, L * 0.26, 0.07, 0.035, furn, 0, 0, -0.06); // stock
  o.p('rubber', 'box', x - L * 0.495, y - 0.022, z, 0.02, 0.1, 0.038, 0x0c0c0c, 0, 0, -0.06); // butt pad
  o.p('metal', 'box', x - L * 0.1, y + 0.005, z, L * 0.26, 0.055, 0.038, col); // receiver
  o.p('metal', 'box', x - L * 0.14, y - 0.05, z, 0.03, 0.08, 0.03, 0x111111, 0, 0, 0.35); // pistol grip
  o.p('metal', 'box', x - L * 0.07, y - 0.035, z, 0.05, 0.012, 0.012, 0x111111); // trigger guard
  if (!sh) {
    o.p('metal', 'box', x - L * 0.02, y - 0.06, z, 0.03, 0.08, 0.024, 0x151515, 0, 0, 0.12); // magazine
    o.p('metal', 'box', x + 0.006, y - 0.11, z, 0.03, 0.05, 0.024, 0x151515, 0, 0, 0.3);
  }
  o.p(sh ? 'wood' : 'metal', 'cyl6', x + L * 0.14, y, z, 0.045, L * 0.22, 0.045, sh ? furn : 0x232325, 0, 0, Math.PI / 2); // handguard / forend
  o.p('metal', 'cyl6', x + L * 0.36, y + 0.008, z, 0.018, L * 0.26, 0.018, 0x101012, 0, 0, Math.PI / 2); // barrel
  if (sh) o.p('metal', 'cyl6', x + L * 0.3, y - 0.022, z, 0.016, L * 0.3, 0.016, 0x101012, 0, 0, Math.PI / 2); // tube magazine
  if (!sh && col !== 0x4b5320) {
    // Optic on a rail.
    o.p('metal', 'box', x - L * 0.1, y + 0.04, z, L * 0.2, 0.01, 0.02, 0x111111);
    o.p('metal', 'cyl', x - L * 0.1, y + 0.07, z, 0.034, 0.24, 0.034, 0x18181a, 0, 0, Math.PI / 2);
    o.p('metal', 'cyl', x - L * 0.1 + 0.13, y + 0.07, z, 0.046, 0.05, 0.046, 0x18181a, 0, 0, Math.PI / 2);
    o.p('glass', 'cyl', x - L * 0.1 + 0.156, y + 0.07, z, 0.04, 0.004, 0.04, 0x88aaff, 0, 0, Math.PI / 2);
  } else o.p('metal', 'box', x + L * 0.48, y + 0.025, z, 0.008, 0.012, 0.008, 0x111111); // bead sight
  o.p('metal', 'box', x - L * 0.25, y - 0.04, z, 0.008, 0.008, 0.045, 0x777777); // sling swivel
}

function plant(o: Obj, rnd: () => number): void {
  const { W, D, H } = o;
  const s = Math.min(W, D);
  const potH = Math.min(0.45, H * 0.35);
  const pc = pick(rnd, [0xe9e6df, 0x2b2b2d, 0xb5643c, 0x7d8b7a]);
  o.p('gloss', 'cyl', 0, potH / 2, 0, s * 0.8, potH, s * 0.8, pc);
  o.p('matte', 'cyl', 0, potH - 0.02, 0, s * 0.72, 0.02, s * 0.72, 0x3b2a1e);
  const green = [0x2f5d34, 0x3a6b35, 0x25502d, 0x4d7a3a];
  if (rnd() < 0.45) {
    // Snake plant / grass: tall blades.
    const n = 14;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd();
      const r = s * 0.18 * rnd();
      const h = (H - potH) * (0.6 + 0.4 * rnd());
      o.p('leaf', 'box', Math.cos(a) * r, potH + h / 2, Math.sin(a) * r, 0.05, h, 0.008, pick(rnd, green), Math.sin(a) * 0.25, a, Math.cos(a) * 0.25);
    }
  } else {
    // Bushy ficus: a stem and leaf clumps.
    o.p('wood', 'cyl6', 0, (potH + H * 0.7) / 2, 0, 0.035, H * 0.7 - potH, 0.035, 0x5a4030);
    for (let i = 0; i < 9; i++) {
      const a = rnd() * Math.PI * 2;
      const y = potH + (H - potH) * (0.35 + 0.6 * rnd());
      const r = s * 0.28 * rnd();
      const cs = s * (0.35 + 0.25 * rnd());
      o.p('leaf', 'sph', Math.cos(a) * r, Math.min(H - cs * 0.4, y), Math.sin(a) * r, cs, cs * 0.75, cs, pick(rnd, green), rnd(), rnd(), rnd());
    }
  }
}

function sofa(o: Obj, col: number, rnd: () => number): void {
  const { W, D, H } = o;
  const arm = Math.min(0.2, W * 0.12);
  const seatH = Math.min(0.45, H * 0.55);
  for (const e of [-1, 1]) o.p('wood', 'box', e * (W / 2 - 0.06), 0.04, D / 2 - 0.08, 0.04, 0.08, 0.04, 0x2a1d14);
  for (const e of [-1, 1]) o.p('wood', 'box', e * (W / 2 - 0.06), 0.04, -D / 2 + 0.08, 0.04, 0.08, 0.04, 0x2a1d14);
  o.p('fabric', 'rbox', 0, 0.08 + (seatH - 0.2) / 2, 0, W, seatH - 0.2, D, col); // base
  const n = W > 1.6 ? 3 : 2;
  const cw = (W - arm * 2) / n;
  for (let i = 0; i < n; i++) {
    const x = -W / 2 + arm + (i + 0.5) * cw;
    o.p('fabric', 'rbox', x, seatH - 0.07, 0.06, cw - 0.01, 0.15, D - 0.3, col);
    o.p('fabric', 'rbox', x, seatH + (H - seatH) / 2, -D / 2 + 0.14, cw - 0.02, H - seatH, 0.2, col, -0.12);
  }
  for (const e of [-1, 1]) o.p('fabric', 'rbox', e * (W / 2 - arm / 2), (seatH + 0.12) / 2 + 0.04, 0, arm, seatH + 0.04, D, col);
  if (rnd() < 0.7) o.p('fabric', 'rbox', -W / 2 + arm + 0.22, seatH + 0.18, -D / 2 + 0.3, 0.38, 0.36, 0.12, pick(rnd, [0xe9c46a, 0xf1faee, 0x264653, 0xe76f51]), -0.3, 0.3);
}

function desk(o: Obj, rnd: () => number): void {
  const { W, D, H } = o;
  const top = H;
  o.p('wood', 'box', 0, top - 0.015, 0, W, 0.03, D, 0xd8cbb2);
  for (const e of [-1, 1]) o.p('metal', 'box', e * (W / 2 - 0.04), (top - 0.03) / 2, 0, 0.04, top - 0.03, D - 0.06, 0x2c2e31);
  o.p('satin', 'box', W / 2 - 0.3, 0.32, -0.02, 0.4, 0.6, D - 0.1, 0xb9bcbf); // drawer pedestal
  for (const y of [0.15, 0.35, 0.55]) o.p('metal', 'box', W / 2 - 0.3, y, D / 2 - 0.06, 0.12, 0.015, 0.01, 0x444444);
  o.p('satin', 'box', 0, top - 0.25, -D / 2 + 0.02, W - 0.1, 0.4, 0.015, 0x4a4d52); // modesty panel (back)
  // Keyboard, mouse, papers, mug.
  o.p('satin', 'box', 0, top + 0.012, D / 2 - 0.2, 0.44, 0.015, 0.14, 0x2a2a2c);
  o.p('satin', 'box', 0.32, top + 0.01, D / 2 - 0.2, 0.06, 0.02, 0.1, 0x2a2a2c);
  if (rnd() < 0.7) o.p('matte', 'box', -W / 2 + 0.25, top + 0.006, D / 2 - 0.2, 0.21, 0.008, 0.3, 0xf6f5f0, 0, rnd() - 0.5);
  if (rnd() < 0.6) o.p('gloss', 'cyl', W / 2 - 0.2, top + 0.05, D / 2 - 0.15, 0.08, 0.1, 0.08, pick(rnd, [0xffffff, 0x1d3557, 0xe63946]));
  // Office chair tucked in at the front.
  const cz = D / 2 - 0.12;
  o.p('metal', 'cyl6', 0, 0.06, cz, 0.5, 0.03, 0.5, 0x222222);
  o.p('metal', 'cyl6', 0, 0.25, cz, 0.05, 0.36, 0.05, 0x333333);
  o.p('fabric', 'rbox', 0, 0.47, cz, 0.46, 0.08, 0.44, 0x1f2328);
  o.p('fabric', 'rbox', 0, 0.82, cz + 0.22, 0.44, 0.55, 0.07, 0x1f2328, 0.1);
}

function monitor(o: Obj): void {
  const { W, H } = o;
  const y0 = o.y0;
  o.p('satin', 'box', 0, y0 + 0.01, 0, 0.22, 0.02, 0.16, 0x1d1e20);
  o.p('metal', 'box', 0, y0 + 0.12, 0, 0.04, 0.2, 0.03, 0x2a2b2d);
  const sh = Math.max(0.2, H - 0.12);
  o.p('satin', 'box', 0, y0 + 0.12 + sh / 2, 0.02, W, sh, 0.025, 0x16171a);
  o.p('screen', 'box', 0, y0 + 0.12 + sh / 2, 0.036, W - 0.03, sh - 0.03, 0.004, 0x3a72c8);
}

function bed(o: Obj, rnd: () => number): void {
  const { W, D, H } = o;
  // Headboard at the back (-z), the foot towards +z.
  const wd = pick(rnd, [0x6b4a32, 0xa47c55, 0x2f2a26, 0xd9cbb5]);
  o.p('wood', 'box', 0, 0.18, 0.05, W, 0.2, D - 0.1, wd);
  for (const e of [-1, 1]) o.p('wood', 'box', e * (W / 2 - 0.05), 0.04, D / 2 - 0.08, 0.06, 0.08, 0.06, wd);
  o.p('fabric', 'rbox', 0, H + 0.25, -D / 2 + 0.05, W, 0.95, 0.1, pick(rnd, [0x5c6670, 0x8a7a68, 0x384050, 0xb9ab95]));
  o.p('fabric', 'rbox', 0, 0.36, 0.05, W - 0.06, 0.2, D - 0.16, 0xf1efe9); // mattress
  const duv = pick(rnd, [0xe7e2d6, 0xc9d6df, 0x6e7f8d, 0xd8c3a5, 0xa9b5a0]);
  o.p('fabric', 'rbox', 0, Math.min(H, 0.52) - 0.04, 0.22, W + 0.04, 0.12, D - 0.5, duv); // duvet
  o.p('fabric', 'rbox', 0, Math.min(H, 0.52) - 0.02, D / 2 - 0.35, W + 0.06, 0.12, 0.45, duv, 0.05); // folded back edge
  for (const e of [-1, 1]) o.p('fabric', 'rbox', e * W * 0.24, Math.min(H, 0.52) + 0.02, -D / 2 + 0.32, W * 0.42, 0.14, 0.36, 0xfaf8f2, -0.25);
  o.p('fabric', 'rbox', W * 0.25, Math.min(H, 0.52) + 0.0, D / 2 - 0.25, 0.7, 0.06, 0.5, pick(rnd, [0x9c6644, 0x3d5a80, 0x7f5539]), 0, 0.2); // throw
}

function bookshelf(o: Obj, rnd: () => number): void {
  const { W, D, H } = o;
  const wd = pick(rnd, [0x6b4a32, 0xe9e4da, 0x2f2a26]);
  o.bx('wood', -W / 2, 0, -D / 2, W / 2, H, -D / 2 + 0.02, wd);
  for (const e of [-1, 1]) o.bx('wood', e * W / 2 - (e > 0 ? 0.025 : 0), 0, -D / 2, e * W / 2 + (e < 0 ? 0.025 : 0), H, D / 2, wd);
  const n = Math.max(3, Math.round(H / 0.38));
  for (let i = 0; i <= n; i++) {
    const y = (i * (H - 0.02)) / n;
    o.p('wood', 'box', 0, y + 0.01, 0, W - 0.05, 0.022, D, wd);
    if (i === n) break;
    let x = -W / 2 + 0.04;
    const sh = (H - 0.02) / n - 0.04;
    while (x < W / 2 - 0.08) {
      if (rnd() < 0.1) { x += 0.1 + rnd() * 0.15; continue; }
      const bw = 0.025 + rnd() * 0.035;
      const bh = sh * (0.6 + 0.35 * rnd());
      o.p('book', 'box', x + bw / 2, y + 0.022 + bh / 2, 0.02, bw, bh, D * (0.65 + 0.25 * rnd()), pick(rnd, BOOKS));
      x += bw + 0.002;
    }
  }
}

function kitchenBase(o: Obj, rnd: () => number): void {
  const { W, D, H } = o;
  const door = pick(rnd, [0xf2f0ea, 0x34495e, 0x5d6d4e, 0xd6cfc4, 0x2b2b2b]);
  o.bx('satin', -W / 2, 0, -D / 2, W / 2, 0.1, D / 2 - 0.06, 0x2a2a2a);
  o.bx('satin', -W / 2, 0.1, -D / 2, W / 2, H - 0.04, D / 2, door);
  const n = Math.max(1, Math.round(W / 0.6));
  const dw = W / n;
  for (let i = 0; i < n; i++) {
    const x = -W / 2 + (i + 0.5) * dw;
    o.p('satin', 'box', x, (H + 0.06) / 2, D / 2 + 0.006, dw - 0.006, H - 0.18, 0.012, door);
    o.p('chrome', 'box', x, H - 0.16, D / 2 + 0.025, Math.min(0.3, dw * 0.5), 0.015, 0.015, 0xcccccc);
  }
  o.bx('gloss', -W / 2, H - 0.04, -D / 2, W / 2, H, D / 2 + 0.02, pick(rnd, [0x2b2b2d, 0xe8e4da, 0x8a7a6a]));
  // Sink + tap, hob, kettle.
  o.p('brushed', 'box', -W * 0.2, H + 0.002, 0, 0.5, 0.004, D * 0.6, 0xc0c4c8);
  o.p('matte', 'box', -W * 0.2, H + 0.004, 0, 0.42, 0.002, D * 0.5, 0x4a4e52);
  o.p('chrome', 'cyl6', -W * 0.2, H + 0.15, -D / 2 + 0.08, 0.03, 0.3, 0.03, 0xcccccc);
  o.p('chrome', 'box', -W * 0.2, H + 0.29, -D / 2 + 0.16, 0.025, 0.025, 0.18, 0xcccccc);
  o.p('gloss', 'box', W * 0.22, H + 0.006, 0, 0.6, 0.012, D * 0.8, 0x111214);
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) o.p('matte', 'cyl', W * 0.22 + a * 0.14, H + 0.013, b * D * 0.18, 0.18, 0.002, 0.18, 0x2a2a2c);
  if (rnd() < 0.8) o.p('gloss', 'cyl', W * 0.42 > W / 2 - 0.12 ? W / 2 - 0.15 : W * 0.42, H + 0.11, -0.05, 0.16, 0.22, 0.16, pick(rnd, [0xd62828, 0xf1faee, 0x222222]));
}

function wallCabinets(o: Obj, rnd: () => number): void {
  const { W, D, H } = o;
  const door = pick(rnd, [0xf2f0ea, 0xd6cfc4, 0x34495e]);
  o.bx('satin', -W / 2, o.y0, -D / 2, W / 2, o.y0 + H, D / 2 - 0.015, door);
  const n = Math.max(1, Math.round(W / 0.6));
  const dw = W / n;
  for (let i = 0; i < n; i++) {
    const x = -W / 2 + (i + 0.5) * dw;
    o.p('satin', 'box', x, o.y0 + H / 2, D / 2 - 0.007, dw - 0.006, H - 0.01, 0.012, door);
    o.p('chrome', 'box', x + (i % 2 ? -1 : 1) * (dw / 2 - 0.06), o.y0 + 0.08, D / 2 + 0.01, 0.015, 0.12, 0.015, 0xcccccc);
  }
  o.p('emit', 'box', 0, o.y0 - 0.006, 0, W - 0.1, 0.008, 0.04, 0xfff0d0); // under-cabinet light
}

function* shelfUnitMetal(o: Obj, rnd: () => number, mix: 'ammo' | 'boxes'): Generator<void> {
  const { W, D, H } = o;
  for (const ex of [-1, 1]) for (const ez of [-1, 1]) o.p('metal', 'box', ex * (W / 2 - 0.02), H / 2, ez * (D / 2 - 0.02), 0.035, H, 0.035, 0x3a3d40);
  const n = Math.max(2, Math.round(H / 0.45));
  for (let i = 0; i < n; i++) {
    const y = 0.08 + (i * (H - 0.12)) / (n - 1);
    o.p('metal', 'box', 0, y, 0, W - 0.02, 0.025, D - 0.02, 0x5a5e62);
    if (i < n - 1) yield* stock(o, -W / 2 + 0.03, W / 2 - 0.03, y + 0.013, D / 2 - 0.02, D - 0.06, (H - 0.12) / (n - 1) - 0.06, rnd, false, mix);
  }
}

function gunWall(o: Obj, rnd: () => number): void {
  const { W, D, H } = o;
  const y0 = o.y0;
  // Slatwall board in a wooden frame, guns hung across it.
  o.bx('wood', -W / 2, y0, -D / 2, W / 2, y0 + H, D / 2 - 0.02, 0x4a3828);
  for (let y = y0 + 0.08; y < y0 + H - 0.04; y += 0.15) o.p('satin', 'box', 0, y, D / 2 - 0.015, W - 0.1, 0.012, 0.01, 0x2a2018);
  o.p('wood', 'box', 0, y0 + H + 0.03, 0, W + 0.06, 0.06, D + 0.04, 0x3a2a1c);
  const cols = Math.max(3, Math.floor((W - 0.4) / 1.25));
  for (let i = 0; i < cols; i++) {
    const x = -W / 2 + 0.75 + i * ((W - 1.5) / Math.max(1, cols - 1));
    const z = D / 2 + 0.03;
    for (const hy of [1.27, 0.92]) for (const hx of [-0.3, 0.3]) o.p('chrome', 'cyl6', x + hx, y0 + hy - 0.045, z - 0.025, 0.008, 0.06, 0.008, 0xbbbbbb, Math.PI / 2);
    longGun(o, x, y0 + 1.25, z, 1.05, 0x1b1b1f, rnd() < 0.5);
    longGun(o, x, y0 + 0.9, z, 0.95, i % 3 === 0 ? 0x4b5320 : 0x232326, false);
    pistol(o, x - 0.2, y0 + 0.42, z, rnd() < 0.5 ? 0x2b2b30 : 0x8a8e94, false);
    pistol(o, x + 0.2, y0 + 0.42, z, 0x2b2b30, false);
    o.p('satin', 'box', x, y0 + 0.2, z - 0.01, 0.1, 0.05, 0.005, 0xffffff); // price tag
  }
}

function lockerSteel(o: Obj, col: number, n: number): void {
  const { W, D, H } = o;
  o.bx('satin', -W / 2, 0, -D / 2, W / 2, 0.08, D / 2 - 0.03, 0x1a1a1a);
  o.bx('metal', -W / 2, 0.08, -D / 2, W / 2, H, D / 2 - 0.01, col);
  const dw = W / n;
  for (let i = 0; i < n; i++) {
    const x = -W / 2 + (i + 0.5) * dw;
    o.p('metal', 'box', x, (H + 0.08) / 2, D / 2, dw - 0.012, H - 0.12, 0.012, col);
    for (let k = 0; k < 4; k++) o.p('matte', 'box', x, H - 0.18 - k * 0.04, D / 2 + 0.007, dw * 0.5, 0.012, 0.003, 0x222222);
    o.p('chrome', 'box', x + dw / 2 - 0.07, H * 0.55, D / 2 + 0.015, 0.025, 0.12, 0.02, 0xbbbbbb);
  }
}

function gunSafe(o: Obj, glow: boolean): void {
  const { W, D, H } = o;
  o.bx('metal', -W / 2, 0, -D / 2, W / 2, H, D / 2 - 0.02, 0x1f2a36);
  o.p('metal', 'box', 0, H / 2, D / 2 - 0.01, W - 0.08, H - 0.08, 0.02, 0x22303e);
  if (glow) {
    o.p('glass', 'box', 0, H * 0.55, D / 2 + 0.002, W - 0.24, H * 0.65, 0.01, 0xffffff);
    o.p('emit', 'box', 0, H * 0.55, -D / 2 + 0.06, W - 0.3, H * 0.6, 0.01, 0x7fdcff);
    // Long guns stood upright in the rack.
    for (let i = -1; i <= 1; i++) {
      const x = i * Math.min(0.18, W * 0.22);
      o.p('metal', 'box', x, H * 0.5, 0, 0.035, 0.42, 0.06, 0x1b1b1f);
      o.p('metal', 'cyl6', x, H * 0.5 + 0.42, 0, 0.022, 0.45, 0.022, 0x18181a);
      o.p(i === 0 ? 'wood' : 'rubber', 'box', x, H * 0.5 - 0.35, 0, 0.03, 0.3, 0.08, i === 0 ? 0x6b4423 : 0x1c1c1e);
    }
  }
  o.p('screen', 'box', W / 2 - 0.12, H * 0.5, D / 2 + 0.005, 0.07, 0.1, 0.004, 0x1fd65f);
  o.p('chrome', 'cyl', -W / 2 + 0.14, H * 0.5, D / 2 + 0.03, 0.08, 0.03, 0.08, 0xcccccc, Math.PI / 2);
}

function vaultDoor(o: Obj): void {
  const { W, D, H } = o;
  o.bx('brushed', -W / 2, 0, -D / 2, W / 2, H, D / 2, 0x8d949b);
  const dia = Math.min(W, H) * 0.92;
  o.p('brushed', 'cyl', 0, H / 2, D / 2 + 0.06, dia, 0.12, dia, 0xb5bcc2, Math.PI / 2);
  o.p('chrome', 'cyl', 0, H / 2, D / 2 + 0.13, dia * 0.86, 0.02, dia * 0.86, 0xd6dade, Math.PI / 2);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    o.p('chrome', 'cyl6', Math.cos(a) * dia * 0.4, H / 2 + Math.sin(a) * dia * 0.4, D / 2 + 0.15, 0.05, 0.04, 0.05, 0xe0e0e0, Math.PI / 2);
  }
  o.p('chrome', 'cyl', 0, H / 2, D / 2 + 0.2, 0.16, 0.12, 0.16, 0xd0b060, Math.PI / 2);
  for (let i = 0; i < 3; i++) o.p('chrome', 'cyl6', 0, H / 2, D / 2 + 0.24, 0.04, 0.8, 0.04, 0xd0b060, 0, 0, (i * Math.PI) / 3);
  o.p('metal', 'box', W / 2 - 0.05, H / 2, D / 2 + 0.06, 0.12, H * 0.6, 0.12, 0x5a6066); // hinge
}

function depositBoxes(o: Obj): void {
  const { W, D, H } = o;
  o.bx('brushed', -W / 2, 0, -D / 2, W / 2, H, D / 2 - 0.01, 0x9a8a60);
  const cols = Math.max(2, Math.round(W / 0.2));
  const rows = Math.max(3, Math.round((H - 0.2) / 0.16));
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const x = -W / 2 + (i + 0.5) * (W / cols);
      const y = 0.15 + (j + 0.5) * ((H - 0.2) / rows);
      o.p('brushed', 'box', x, y, D / 2, W / cols - 0.012, (H - 0.2) / rows - 0.012, 0.012, 0xb9a46e);
      o.p('chrome', 'cyl6', x, y, D / 2 + 0.01, 0.02, 0.01, 0.02, 0x333333, Math.PI / 2);
    }
  }
}

function pillar(o: Obj): void {
  const { W, H } = o;
  const s = W;
  o.p('gloss', 'box', 0, 0.12, 0, s + 0.12, 0.24, s + 0.12, 0xd8d0c0);
  o.p('gloss', 'cyl', 0, H / 2, 0, s * 0.85, H, s * 0.85, 0xebe5d6);
  o.p('gloss', 'box', 0, H - 0.12, 0, s + 0.1, 0.24, s + 0.1, 0xd8d0c0);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    o.p('matte', 'box', Math.cos(a) * s * 0.425, H / 2, Math.sin(a) * s * 0.425, 0.02, H - 0.5, 0.02, 0xd4ccbb, 0, -a);
  }
}

function waitingChairs(o: Obj, col: number): void {
  const { W, D } = o;
  o.p('brushed', 'box', 0, 0.3, 0, W, 0.05, 0.08, 0x9aa0a6); // beam
  for (const e of [-1, 1]) o.p('brushed', 'box', e * (W / 2 - 0.15), 0.15, 0, 0.06, 0.3, D * 0.8, 0x9aa0a6);
  const n = Math.max(1, Math.floor(W / 0.55));
  const cw = W / n;
  for (let i = 0; i < n; i++) {
    const x = -W / 2 + (i + 0.5) * cw;
    o.p('gloss', 'rbox', x, 0.42, 0.05, cw - 0.06, 0.06, D * 0.75, col);
    o.p('gloss', 'rbox', x, 0.68, -D / 2 + 0.06, cw - 0.06, 0.45, 0.05, col, -0.15);
  }
}

function boothTable(o: Obj, rnd: () => number): void {
  const { W, D, H } = o;
  // A diner booth squeezed into the table's box: the table, and a bench each side with a tall back.
  const seat = pick(rnd, [0xb0121f, 0x1f6f78, 0xd9a21b]);
  o.p('metal', 'cyl', 0, 0.02, 0, 0.4, 0.04, 0.4, 0x2a2a2a);
  o.p('chrome', 'cyl', 0, H / 2, 0, 0.08, H, 0.08, 0xcccccc);
  o.p('gloss', 'box', 0, H - 0.02, 0, W - 0.1, 0.04, D * 0.5, 0xe9e2d2);
  o.p('chrome', 'box', 0, H - 0.02, 0, W - 0.08, 0.035, D * 0.5 + 0.02, 0xd0d0d0);
  for (const e of [-1, 1]) {
    const z = e * (D / 2 - 0.1);
    o.p('satin', 'box', 0, 0.2, z, W, 0.4, 0.2, 0x3a2a24);
    o.p('leather', 'rbox', 0, 0.44, z, W, 0.1, 0.2, seat);
    o.p('leather', 'rbox', 0, 0.85, z + e * 0.06, W, 0.75, 0.08, seat);
  }
  // Ketchup, mustard, napkins.
  o.p('gloss', 'cyl', W * 0.3, H + 0.08, 0, 0.05, 0.16, 0.05, 0xc1121f);
  o.p('gloss', 'cyl', W * 0.3 + 0.07, H + 0.08, 0, 0.05, 0.16, 0.05, 0xf2c12e);
  o.p('chrome', 'box', W * 0.3 - 0.1, H + 0.06, 0, 0.06, 0.12, 0.1, 0xcccccc);
}

function stool(o: Obj, col: number): void {
  const { H } = o;
  o.p('chrome', 'cyl', 0, 0.015, 0, 0.36, 0.03, 0.36, 0xcccccc);
  o.p('chrome', 'cyl', 0, H / 2, 0, 0.06, H, 0.06, 0xcccccc);
  o.p('chrome', 'cyl', 0, 0.25, 0, 0.3, 0.02, 0.3, 0xcccccc);
  o.p('leather', 'cyl', 0, H - 0.04, 0, 0.36, 0.08, 0.36, col);
}

function dinerCounter(o: Obj, rnd: () => number): void {
  const { W, D, H } = o;
  o.bx('satin', -W / 2 + 0.05, 0, -D / 2, W / 2 - 0.05, 0.12, D / 2 - 0.05, 0x1a1a1a);
  o.bx('gloss', -W / 2, 0.12, -D / 2, W / 2, H - 0.05, D / 2, 0xb0121f);
  for (const y of [0.3, 0.6, 0.9]) o.p('chrome', 'box', 0, y, D / 2 + 0.006, W, 0.025, 0.01, 0xdddddd);
  o.bx('gloss', -W / 2 - 0.03, H - 0.05, -D / 2 - 0.03, W / 2 + 0.03, H, D / 2 + 0.08, 0xeae4d6);
  o.p('chrome', 'box', 0, H - 0.025, D / 2 + 0.08, W + 0.06, 0.05, 0.01, 0xdddddd);
  for (let x = -W / 2 + 0.5; x < W / 2 - 0.3; x += 1.2) {
    o.p('chrome', 'box', x, H + 0.06, 0.05, 0.08, 0.12, 0.1, 0xcccccc);
    o.p('gloss', 'cyl', x + 0.12, H + 0.08, 0.05, 0.05, 0.16, 0.05, 0xc1121f);
    o.p('glass', 'cyl', x + 0.22, H + 0.06, 0.05, 0.07, 0.12, 0.07, 0xffffff);
  }
  // Cake stand under a glass dome, a milkshake mixer.
  o.p('chrome', 'cyl', -W * 0.3, H + 0.06, 0, 0.3, 0.12, 0.3, 0xcccccc);
  o.p('satin', 'cyl', -W * 0.3, H + 0.16, 0, 0.24, 0.08, 0.24, 0xf0d9a8);
  o.p('glass', 'sph', -W * 0.3, H + 0.2, 0, 0.32, 0.36, 0.32, 0xffffff);
  o.p('gloss', 'box', W * 0.3, H + 0.2, -0.1, 0.16, 0.4, 0.14, 0x7fd6c9);
  o.p('chrome', 'cyl', W * 0.3, H + 0.1, 0.0, 0.08, 0.16, 0.08, 0xdddddd);
  void rnd;
}

function clubBar(o: Obj, rnd: () => number): void {
  const { W, D, H } = o;
  // Room side (+z) is the bar counter; against the wall (-z) a lit back-bar of bottles.
  const cz = D / 2 - 0.28;
  o.bx('satin', -W / 2, 0, cz - 0.27, W / 2, H - 0.05, D / 2, 0x141418);
  o.p('neon', 'box', 0, 0.08, D / 2 + 0.005, W - 0.04, 0.03, 0.006, 0xff2fa8);
  o.p('neon', 'box', 0, H - 0.12, D / 2 + 0.005, W - 0.04, 0.02, 0.006, 0xff2fa8);
  o.bx('gloss', -W / 2, H - 0.05, cz - 0.3, W / 2, H, D / 2 + 0.06, 0x2a2018);
  const bz = -D / 2 + 0.06;
  o.bx('satin', -W / 2, 0, -D / 2, W / 2, 2.4, -D / 2 + 0.02, 0x0c0c0e);
  o.p('emit', 'box', 0, 1.65, -D / 2 + 0.025, W - 0.1, 1.2, 0.005, 0xb07a40);
  for (const y of [1.1, 1.5, 1.9]) {
    o.p('glass', 'box', 0, y, bz, W - 0.06, 0.02, 0.12, 0xffffff);
    for (let x = -W / 2 + 0.06; x < W / 2 - 0.06; x += 0.09) {
      const h = 0.24 + rnd() * 0.1;
      o.p('bottle', 'bottle', x, y + 0.01 + h / 2, bz, 0.07, h, 0.07, pick(rnd, [0x6b3a1a, 0x2f6b3a, 0xd8d0c0, 0x8a1c22, 0x1c2c6b, 0xc08a20]));
    }
  }
  for (let x = -W / 2 + 0.3; x < W / 2; x += 0.8) o.p('glass', 'cyl', x, H + 0.06, D / 2 - 0.1, 0.07, 0.12, 0.07, 0xffffff);
}

function djBooth(o: Obj): void {
  const { W, D, H } = o;
  o.bx('satin', -W / 2, 0, -D / 2, W / 2, H, D / 2, 0x111114);
  o.p('neon', 'box', 0, H * 0.5, D / 2 + 0.005, W - 0.1, 0.04, 0.006, 0x18f0ff);
  o.p('art', 'box', 0, H * 0.25, D / 2 + 0.006, W * 0.5, H * 0.3, 0.004, 0x5a189a);
}

function djDecks(o: Obj): void {
  const { W } = o;
  const y = o.y0;
  for (const e of [-1, 1]) {
    o.p('satin', 'box', e * W * 0.32, y + 0.04, 0, W * 0.3, 0.08, 0.5, 0x1a1a1c);
    o.p('matte', 'cyl', e * W * 0.32, y + 0.085, 0, 0.3, 0.01, 0.3, 0x0a0a0a);
    o.p('chrome', 'cyl6', e * W * 0.32, y + 0.095, 0, 0.04, 0.01, 0.04, 0xcccccc);
  }
  o.p('satin', 'box', 0, y + 0.05, 0, W * 0.2, 0.1, 0.4, 0x222226);
  for (let i = 0; i < 8; i++) o.p('neon', 'box', -W * 0.08 + (i % 4) * W * 0.05, y + 0.105, -0.1 + Math.floor(i / 4) * 0.15, 0.03, 0.005, 0.03, i % 3 ? 0x18f0ff : 0xff2fa8);
}

function warehouseRack(o: Obj, rnd: () => number): void {
  const { W, D, H } = o;
  const up = 0x2a5ea8;
  const beam = 0xe8701a;
  for (const ex of [-1, 1]) for (const ez of [-1, 1]) o.p('metal', 'box', ex * (W / 2 - 0.04), H / 2, ez * (D / 2 - 0.04), 0.08, H, 0.06, up);
  for (const ex of [-1, 1]) for (let y = 0.3; y < H; y += 0.6) o.p('metal', 'box', ex * (W / 2 - 0.04), y, 0, 0.03, 0.03, D - 0.1, up, 0.5);
  const levels = [0.0, H * 0.36, H * 0.7];
  for (const y of levels) {
    if (y > 0) for (const ez of [-1, 1]) o.p('metal', 'box', 0, y, ez * (D / 2 - 0.05), W - 0.1, 0.1, 0.05, beam);
    const top = y + 0.06;
    const room = (y === levels[2] ? H : levels[levels.indexOf(y) + 1]) - top - 0.08;
    if (room < 0.3 || rnd() < 0.15) continue;
    pallet(o, 0, top, 0, W - 0.2, Math.min(D - 0.15, 1.2), Math.min(room, 0.4 + rnd() * 0.6), rnd);
  }
}

function pallet(o: Obj, x: number, y: number, z: number, w: number, d: number, h: number, rnd: () => number): void {
  const pw = 0xb08d5a;
  for (const zz of [-1, 0, 1]) o.p('wood', 'box', x, y + 0.05, z + zz * (d / 2 - 0.05), w, 0.1, 0.1, pw);
  for (let i = 0; i < 6; i++) o.p('wood', 'box', x - w / 2 + (i + 0.5) * (w / 6), y + 0.13, z, w / 6 - 0.03, 0.025, d, pw);
  const load = h - 0.15;
  if (load < 0.1) return;
  const t = rnd();
  if (t < 0.55) {
    // Cartons, stacked in a grid.
    const nx = Math.max(1, Math.round(w / 0.4));
    const ny = Math.max(1, Math.round(load / 0.3));
    const nz = Math.max(1, Math.round(d / 0.4));
    const c = pick(rnd, [0xb08d5a, 0xa47c48, 0xc4a070]);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      // Only the outer shell is visible; fill the core with one box.
      for (const k of [0, nz - 1]) {
        o.p('matte', 'box', x - w / 2 + (i + 0.5) * (w / nx), y + 0.15 + (j + 0.5) * (load / ny), z - d / 2 + (k + 0.5) * (d / nz), w / nx - 0.01, load / ny - 0.01, d / nz - 0.01, c);
        if (nz === 1) break;
      }
    }
    if (nz > 2) o.p('matte', 'box', x, y + 0.15 + load / 2, z, w - 0.05, load - 0.02, d - 0.6, c);
    o.p('satin', 'box', x, y + 0.15 + load * 0.6, z + d / 2 + 0.002, 0.12, 0.08, 0.002, 0xffffff); // label
  } else if (t < 0.8) {
    // Stretch-wrapped load.
    o.p('gloss', 'rbox', x, y + 0.15 + load / 2, z, w - 0.02, load, d - 0.02, pick(rnd, [0xd7d9d6, 0x2b5d8a, 0x4a6b3a, 0xc9c2b2]));
  } else {
    // Drums.
    const n = Math.max(1, Math.floor(w / 0.6));
    for (let i = 0; i < n; i++) for (const zz of [-1, 1]) o.p('gloss', 'cyl', x - w / 2 + (i + 0.5) * (w / n), y + 0.15 + Math.min(load, 0.88) / 2, z + zz * d * 0.25, 0.56, Math.min(load, 0.88), 0.56, pick(rnd, [0x2b5d8a, 0xb0121f, 0x2f6b3a, 0x3a3a3a]));
  }
}

function crateStack(o: Obj, rnd: () => number): void {
  const { W, D, H } = o;
  const levels = Math.max(1, Math.round(H / 1.2));
  const lh = H / levels;
  for (let i = 0; i < levels; i++) pallet(o, 0, i * lh, 0, W - 0.02, D - 0.02, lh, rnd);
}

function rail(o: Obj, rnd: () => number): void {
  const { W } = o;
  const y = o.y0 + 0.05;
  // Chrome rail on two uprights, garments on hangers.
  for (const e of [-1, 1]) {
    o.p('chrome', 'cyl', e * (W / 2 - 0.03), y / 2, 0, 0.03, y, 0.03, 0xd0d0d0);
    o.p('chrome', 'box', e * (W / 2 - 0.03), 0.02, 0, 0.06, 0.03, 0.4, 0xd0d0d0);
  }
  o.p('chrome', 'cyl', 0, y, 0, 0.025, W, 0.025, 0xd0d0d0, 0, 0, Math.PI / 2);
  const n = Math.max(3, Math.floor((W - 0.1) / 0.075));
  let style = 0;
  let col = pick(rnd, CLOTH);
  for (let i = 0; i < n; i++) {
    const x = -W / 2 + 0.08 + i * ((W - 0.16) / Math.max(1, n - 1));
    // Runs of the same line in a few sizes, then the next.
    if (i % 4 === 0) { style = Math.floor(rnd() * 3); col = pick(rnd, CLOTH); }
    const tilt = (rnd() - 0.5) * 0.12;
    // Hanger: hook and shoulder bar.
    o.p('chrome', 'cyl6', x, y + 0.03, 0, 0.006, 0.06, 0.006, 0xbbbbbb);
    o.p('satin', 'box', x, y - 0.05, 0, 0.012, 0.025, 0.4, style === 1 ? 0x6b4a32 : 0x1a1a1a, tilt);
    if (style === 0) {
      // Shirt / blouse: body and sleeves.
      const len = 0.7 + rnd() * 0.08;
      o.p('cloth', 'garment', x, y - 0.06 - len / 2, 0, 0.04, len, 0.46, col, tilt);
      for (const e of [-1, 1]) o.p('cloth', 'garment', x, y - 0.06 - len * 0.32, e * 0.2, 0.03, len * 0.6, 0.09, col, tilt, 0, 0);
    } else if (style === 1) {
      // Dress / coat: long.
      const len = 0.95 + rnd() * 0.15;
      o.p('cloth', 'garment', x, y - 0.06 - len / 2, 0, 0.05, len, 0.44, col, tilt);
    } else {
      // Trousers folded over a bar hanger.
      o.p('cloth', 'garment', x, y - 0.32, 0, 0.035, 0.5, 0.36, col, tilt);
      o.p('cloth', 'box', x, y - 0.08, 0, 0.04, 0.03, 0.36, col);
    }
    if (rnd() < 0.35) o.p('card', 'box', x + 0.025, y - 0.2, 0.12, 0.004, 0.06, 0.035, 0xf2eee4); // swing tag
  }
}

function displayTable(o: Obj, rnd: () => number): void {
  const { W, D, H } = o;
  o.p('wood', 'box', 0, H - 0.03, 0, W, 0.06, D, 0xe8dcc8);
  for (const ex of [-1, 1]) for (const ez of [-1, 1]) o.p('wood', 'box', ex * (W / 2 - 0.05), (H - 0.06) / 2, ez * (D / 2 - 0.05), 0.05, H - 0.06, 0.05, 0xc8b89c);
  for (let i = 0; i < 4; i++) {
    const c = pick(rnd, CLOTH);
    const n = 3 + Math.floor(rnd() * 4);
    for (let k = 0; k < n; k++) o.p('fabric', 'rbox', (i % 2 - 0.5) * W * 0.45, H + 0.025 + k * 0.04, (Math.floor(i / 2) - 0.5) * D * 0.45, 0.32, 0.04, 0.26, c, 0, (rnd() - 0.5) * 0.08);
  }
}

function mannequin(o: Obj, col: number, rnd: () => number): void {
  const { H } = o;
  o.p('chrome', 'cyl', 0, 0.015, 0, 0.32, 0.03, 0.32, 0xd0d0d0);
  o.p('chrome', 'cyl', 0, 0.45, 0, 0.025, 0.9, 0.025, 0xd0d0d0);
  const skin = 0xf3efe8;
  o.p('gloss', 'sph', 0, H - 0.12, 0, 0.2, 0.24, 0.2, skin);
  o.p('gloss', 'cyl', 0, H - 0.27, 0, 0.08, 0.1, 0.08, skin);
  const dress = pick(rnd, CLOTH);
  o.p('fabric', 'cyl', 0, H - 0.52, 0, 0.32, 0.45, 0.2, dress);
  o.p('fabric', 'cone', 0, H - 1.0, 0, 0.5, 0.6, 0.36, dress);
  for (const e of [-1, 1]) o.p('gloss', 'cyl', e * 0.2, H - 0.62, 0, 0.055, 0.55, 0.055, skin, 0, 0, e * 0.12);
  void col;
}

function tv(o: Obj): void {
  const { W, D, H } = o;
  const y0 = o.y0;
  // TV on a low media unit (the unit fits under the screen inside the same box).
  o.p('wood', 'box', 0, y0 - 0.3, 0, W * 0.9, 0.5, D, 0x3a2e26);
  o.p('satin', 'box', 0, y0 + 0.03, 0, 0.3, 0.02, 0.18, 0x111111);
  o.p('satin', 'box', 0, y0 + H * 0.55, 0, W, H * 0.85, 0.04, 0x0c0c0d);
  o.p('tv', 'box', 0, y0 + H * 0.55, 0.021, W - 0.04, H * 0.85 - 0.04, 0.004, 0xffffff);
}

function coffeeTable(o: Obj, rnd: () => number): void {
  const { W, D, H } = o;
  const wd = pick(rnd, [0x7c5a3a, 0x3a2e26, 0xc8a878]);
  o.p('wood', 'box', 0, H - 0.025, 0, W, 0.05, D, wd);
  for (const ex of [-1, 1]) for (const ez of [-1, 1]) o.p('wood', 'box', ex * (W / 2 - 0.06), (H - 0.05) / 2, ez * (D / 2 - 0.06), 0.045, H - 0.05, 0.045, wd);
  o.p('wood', 'box', 0, 0.12, 0, W - 0.12, 0.02, D - 0.12, wd);
  o.p('matte', 'box', -W * 0.2, H + 0.01, 0, 0.3, 0.02, 0.22, pick(rnd, PACK), 0, 0.2);
  o.p('gloss', 'cyl', W * 0.25, H + 0.05, 0.05, 0.09, 0.1, 0.09, 0xf1efe8);
}

function floorLamp(o: Obj): void {
  const { H } = o;
  o.p('metal', 'cyl', 0, 0.015, 0, 0.26, 0.03, 0.26, 0x222222);
  o.p('metal', 'cyl6', 0, H / 2, 0, 0.025, H - 0.25, 0.025, 0x222222);
  o.p('emit', 'shade', 0, H - 0.15, 0, 0.42, 0.32, 0.42, 0xfff0d0);
}

function magazineRack(o: Obj, rnd: () => number): void {
  const { W, D, H } = o;
  o.bx('metal', -W / 2, 0, -D / 2, W / 2, H, -D / 2 + 0.03, 0x2a2a2c);
  const n = Math.max(3, Math.round(H / 0.3));
  for (let i = 0; i < n; i++) {
    const y = 0.15 + i * ((H - 0.2) / n);
    o.p('metal', 'box', 0, y, 0, W - 0.04, 0.02, D - 0.05, 0x3a3a3c, -0.35);
    for (let x = -W / 2 + 0.12; x < W / 2 - 0.1; x += 0.24) o.p('prodBox', 'box', x, y + 0.13, -0.02, 0.21, 0.28, 0.01, pick(rnd, PACK), -0.35);
  }
}

function sign(o: Obj, col: number, rnd: () => number, shape: 'bar' | 'cross' = 'bar'): void {
  const { W, H, D } = o;
  const y0 = o.y0;
  if (shape === 'cross') {
    o.p('satin', 'box', 0, y0 + H / 2, -D / 2 + 0.02, Math.min(W, H) + 0.1, H, 0.04, 0xf4f4f2);
    const s = Math.min(W, H) * 0.8;
    o.p('neon', 'box', 0, y0 + H / 2, -D / 2 + 0.045, s, s * 0.3, 0.01, col);
    o.p('neon', 'box', 0, y0 + H / 2, -D / 2 + 0.045, s * 0.3, s, 0.01, col);
    return;
  }
  // A slim lightbox: lit face in the brand colour, a white logo roundel and a white name band.
  const z = -D / 2 + 0.02;
  o.p('satin', 'box', 0, y0 + H / 2, z, W, H, 0.06, 0x1a1a1e);
  o.p('neon', 'box', 0, y0 + H / 2, z + 0.031, W - 0.06, H - 0.06, 0.004, col);
  const lw = Math.min(H * 0.7, W * 0.2);
  o.p('emit', 'cyl', -W / 2 + 0.1 + lw / 2, y0 + H / 2, z + 0.035, lw, 0.004, lw, 0xffffff, Math.PI / 2);
  o.p('emit', 'box', lw / 2 + 0.05, y0 + H / 2, z + 0.035, W - lw - 0.4, H * 0.32, 0.004, 0xffffff);
  void rnd;
}

function picture(o: Obj, col: number): void {
  const { W, H } = o;
  const y0 = o.y0;
  const fr = 0x2a2420;
  const z = -o.D / 2 + 0.02;
  o.p('satin', 'box', 0, y0 + H / 2, z, W, H, 0.03, fr);
  o.p('matte', 'box', 0, y0 + H / 2, z + 0.016, W - 0.06, H - 0.06, 0.004, 0xf3f0e8);
  o.p('art', 'box', 0, y0 + H / 2, z + 0.02, W - 0.14, H - 0.14, 0.004, col);
}

function safe(o: Obj): void {
  const { W, D, H } = o;
  o.bx('metal', -W / 2, 0.04, -D / 2, W / 2, H, D / 2 - 0.03, 0x3b4148);
  o.p('metal', 'box', 0, (H + 0.04) / 2, D / 2 - 0.02, W - 0.1, H - 0.14, 0.03, 0x444b53);
  o.p('chrome', 'cyl', -0.08, H * 0.6, D / 2 + 0.01, 0.12, 0.03, 0.12, 0xcfcfcf, Math.PI / 2);
  o.p('chrome', 'cyl6', 0.12, H * 0.5, D / 2 + 0.03, 0.02, 0.16, 0.02, 0xcfcfcf, 0, 0, Math.PI / 2);
  for (const e of [-1, 1]) o.p('rubber', 'box', e * (W / 2 - 0.08), 0.02, 0, 0.08, 0.04, D - 0.1, 0x111111);
}

function elevator(o: Obj): void {
  const { W, D, H } = o;
  o.bx('brushed', -W / 2, 0, -D / 2, W / 2, H + 0.1, D / 2, 0x9aa2aa);
  for (const e of [-1, 1]) o.p('brushed', 'box', e * W * 0.25, H / 2, D / 2 + 0.005, W / 2 - 0.02, H - 0.05, 0.01, 0xb8c0c8);
  o.p('screen', 'box', 0, H + 0.2, D / 2, 0.3, 0.12, 0.01, 0xff7a1a);
  o.p('brushed', 'box', W / 2 + 0.25, 1.2, D / 2 - 0.02, 0.12, 0.25, 0.02, 0xb8c0c8);
  o.p('emit', 'cyl', W / 2 + 0.25, 1.24, D / 2, 0.04, 0.01, 0.04, 0xffffff, Math.PI / 2);
}

function podiumCar(o: Obj, r: Room, idx: number, group: THREE.Group, cars: Map<string, THREE.Object3D>): void {
  const { W, D, H } = o;
  // A low round turntable with a lit edge, the car on it.
  const dia = Math.min(W, D);
  o.p('gloss', 'cyl', 0, H / 2, 0, dia, H, dia, 0xe9e9e7);
  o.p('emit', 'cyl', 0, H * 0.3, 0, dia + 0.02, 0.03, dia + 0.02, 0xdde8ff);
  if (typeof document === 'undefined') return; // (headless: no car textures)
  const key = `${r.bi}:${idx}`;
  let car = cars.get(key);
  if (!car) {
    const kinds: VehicleKind[] = ['sports', 'supercar', 'muscle', 'suv', 'sedan', 'hatch'];
    const kk = kinds[(r.bi * 3 + idx * 5) % kinds.length];
    const spec = SPECS[kk];
    const model = buildVehicle(spec, spec.colors[(r.bi + idx) % spec.colors.length], true);
    for (const occ of model.occupants) occ.group.visible = false;
    if (model.rider) model.rider.visible = false;
    model.root.traverse((ch) => {
      ch.castShadow = false;
      ch.receiveShadow = true;
    });
    car = model.root;
    // Fit the car inside the podium's turntable footprint.
    const len = spec.length;
    const s = Math.min(1, (Math.max(W, D) - 0.1) / len);
    car.scale.setScalar(s);
    cars.set(key, car);
  }
  // Position: the podium centre, turned at an angle to show it off.
  const m = new THREE.Matrix4().multiplyMatrices(o.M, new THREE.Matrix4().makeTranslation(0, H, 0));
  const pos = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  m.decompose(pos, q, sc);
  car.position.copy(pos);
  car.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), W > D ? Math.PI / 2 + 0.5 : 0.5));
  group.add(car);
}

// ---------------------------------------------------------------------------------------------
// Machines
// ---------------------------------------------------------------------------------------------

function machine(r: Room, P: Parts, m: Interactable): void {
  const { u, d } = r.local(m.x, m.z);
  // The machine stands 1 m in front of its use point (towards the front wall), facing into the room.
  const o = new Obj(P, r.M, u, d - 1.0, Math.PI, 1, 1, 1);
  switch (m.kind) {
    case 'atm': {
      const W = 0.76, D = 0.6, H = 1.65;
      o.bx('brushed', -W / 2, 0, -D / 2, W / 2, H, D / 2, 0x8e959c);
      o.bx('satin', -W / 2 + 0.03, 0.9, D / 2 - 0.02, W / 2 - 0.03, H - 0.25, D / 2 + 0.01, 0x1b2a3a);
      o.p('screen', 'box', 0, 1.3, D / 2 + 0.015, 0.36, 0.28, 0.005, 0x1d63c9, -0.15);
      for (let i = 0; i < 12; i++) o.p('chrome', 'box', -0.08 + (i % 3) * 0.07, 1.02 + Math.floor(i / 3) * 0.045, D / 2 + 0.1, 0.05, 0.03, 0.012, i === 9 ? 0xd62828 : i === 11 ? 0x2a9d8f : 0xc8c8c8, -1.0);
      o.p('satin', 'box', 0, 0.98, D / 2 + 0.06, 0.4, 0.02, 0.2, 0x111111, -0.3);
      o.p('neon', 'box', 0.22, 1.12, D / 2 + 0.03, 0.08, 0.01, 0.01, 0x1fd65f); // card slot light
      o.p('satin', 'box', 0, 0.75, D / 2 + 0.005, 0.32, 0.04, 0.01, 0x0a0a0a); // cash slot
      o.p('neon', 'box', 0, H - 0.12, D / 2 + 0.006, W - 0.1, 0.14, 0.005, 0x2a9d8f);
      break;
    }
    case 'vending': {
      const W = 0.84, D = 0.64, H = 1.9;
      o.bx('gloss', -W / 2, 0, -D / 2, W / 2, H, D / 2, 0xa4161a);
      o.p('vend', 'box', -0.1, 1.1, D / 2 + 0.002, 0.56, 1.3, 0.005, 0xffffff);
      o.p('glass', 'box', -0.1, 1.1, D / 2 + 0.012, 0.6, 1.34, 0.01, 0xffffff);
      o.p('satin', 'box', 0.31, 1.15, D / 2 + 0.01, 0.16, 0.6, 0.02, 0x1d1d1f);
      o.p('screen', 'box', 0.31, 1.35, D / 2 + 0.021, 0.1, 0.06, 0.004, 0x1fd65f);
      for (let i = 0; i < 9; i++) o.p('chrome', 'box', 0.28 + (i % 3) * 0.03, 1.2 - Math.floor(i / 3) * 0.035, D / 2 + 0.022, 0.022, 0.022, 0.006, 0xcccccc);
      o.p('satin', 'box', -0.1, 0.25, D / 2 + 0.01, 0.56, 0.18, 0.02, 0x111111); // flap
      break;
    }
    case 'coffee': {
      const W = 0.7, D = 0.6;
      o.bx('wood', -W / 2, 0, -D / 2, W / 2, 0.9, D / 2, 0x3a2e26);
      o.bx('gloss', -W / 2 - 0.01, 0.9, -D / 2, W / 2 + 0.01, 0.93, D / 2 + 0.01, 0x222222);
      o.bx('brushed', -0.25, 0.93, -0.22, 0.25, 1.5, 0.2, 0x8e959c);
      o.p('gloss', 'box', 0, 1.25, 0.21, 0.46, 0.5, 0.01, 0x18181a);
      o.p('screen', 'box', 0, 1.38, 0.22, 0.2, 0.1, 0.004, 0x7dff9a);
      o.p('chrome', 'box', 0, 0.96, 0.15, 0.3, 0.02, 0.12, 0xcccccc); // drip tray
      o.p('matte', 'cyl', 0.05, 1.0, 0.13, 0.08, 0.1, 0.08, 0xf4f1ea); // cup
      for (let i = 0; i < 4; i++) o.p('matte', 'cyl', -0.3, 0.98 + i * 0.03, 0.1, 0.085, 0.1, 0.085, 0xf4f1ea);
      break;
    }
    case 'fountain': {
      o.bx('brushed', -0.25, 0, -0.2, 0.25, 0.85, 0.18, 0xc0c4c8);
      o.bx('brushed', -0.25, 0.85, -0.2, 0.25, 0.97, 0.2, 0xd0d4d8);
      o.p('matte', 'box', 0, 0.975, 0.02, 0.36, 0.005, 0.26, 0x8a9096);
      o.p('chrome', 'cyl6', 0.08, 1.0, 0.0, 0.03, 0.06, 0.03, 0xdddddd);
      o.p('chrome', 'box', 0.22, 0.92, 0.2, 0.04, 0.04, 0.03, 0xdddddd);
      break;
    }
    case 'jukebox': {
      const W = 0.9, D = 0.6;
      o.bx('wood', -W / 2, 0, -D / 2, W / 2, 1.15, D / 2, 0x5a2a14);
      o.p('wood', 'halfcyl', 0, 1.15, 0, W, D, W * 0.9, 0x5a2a14, 0, 0, 0);
      o.p('neon', 'halfcyl', 0, 1.15, 0.0, W * 0.92, D + 0.02, W * 0.8, 0xff9f1c);
      for (const e of [-1, 1]) o.p('neon', 'box', e * (W / 2 - 0.05), 0.6, D / 2 + 0.01, 0.06, 1.0, 0.01, e < 0 ? 0xff2fa8 : 0x18f0ff);
      o.p('chrome', 'box', 0, 0.45, D / 2 + 0.01, W - 0.25, 0.55, 0.01, 0xd0d0d0);
      for (let y = 0.22; y < 0.7; y += 0.05) o.p('satin', 'box', 0, y, D / 2 + 0.017, W - 0.3, 0.015, 0.004, 0x3a2a20);
      o.p('screen', 'box', 0, 0.95, D / 2 + 0.01, W - 0.3, 0.25, 0.005, 0xffcf70);
      break;
    }
    case 'arcade': {
      const W = 0.76, D = 0.76, H = 1.8;
      const side = pick(r.rnd, [0x14213d, 0x5a189a, 0x9d0208, 0x1b4332]);
      for (const e of [-1, 1]) o.bx('gloss', e * W / 2 - (e > 0 ? 0.03 : 0), 0, -D / 2, e * W / 2 + (e < 0 ? 0.03 : 0), H, D / 2, side);
      o.bx('satin', -W / 2 + 0.03, 0, -D / 2, W / 2 - 0.03, H, -D / 2 + 0.03, 0x111111);
      o.bx('satin', -W / 2 + 0.03, 0, D / 2 - 0.1, W / 2 - 0.03, 0.9, D / 2, 0x111111);
      o.p('satin', 'box', 0, 0.95, D / 2 - 0.02, W - 0.06, 0.06, 0.3, 0x1a1a1a, 0.2);
      o.p('chrome', 'cyl6', -0.15, 1.02, D / 2 - 0.02, 0.025, 0.1, 0.025, 0xcccccc);
      o.p('gloss', 'sph', -0.15, 1.08, D / 2 - 0.02, 0.05, 0.05, 0.05, 0xe63946);
      for (let i = 0; i < 4; i++) o.p('gloss', 'cyl', 0.02 + i * 0.07, 1.0, D / 2 - 0.02 + (i % 2) * 0.02, 0.045, 0.02, 0.045, [0xe63946, 0xffd166, 0x06d6a0, 0x118ab2][i]);
      o.p('satin', 'box', 0, 1.3, 0.05, W - 0.06, 0.5, 0.04, 0x050505, -0.25);
      o.p('game', 'box', 0, 1.3, 0.075, W - 0.14, 0.42, 0.005, 0xffffff, -0.25);
      o.p('neon', 'box', 0, H - 0.12, D / 2 - 0.08, W - 0.06, 0.18, 0.01, 0xffd166);
      break;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Classification: what each furniture solid is (interiors.ts places them by kind and colour)
// ---------------------------------------------------------------------------------------------

const PLANT = new Set([0x2d6a4f, 0x40916c, 0x52b788, 0x2e8b57]);

/** What the piece being furnished is (the frame profiler's notes on slow pieces). */
const piece = { kind: 0, color: 0 };

/**
 * Furnish a room, a piece at a time: the chunk builder resumes it until the frame budget is spent (a whole room
 * in one go cost up to ~30 ms in one frame; a long drinks cooler alone ~20). Yields between pieces and between
 * the shelf rows of coolers and gondolas. The random draws come in the same order, so the room is the same
 * however it's split.
 */
function* furnishRoom(r: Room, solids: Solid[], machines: Interactable[], P: Parts, group: THREE.Group, cars: Map<string, THREE.Object3D>, dressing: () => Piece[]): Generator<void> {
  const kind = KINDS[r.kind];
  const rnd = r.rnd;
  // Footprints of the machines (drawn from city.machines, not from their boxes).
  const mach = machines.map((m) => {
    const { u, d } = r.local(m.x, m.z);
    return { u, d: d - 1.0 };
  });
  let podium = 0;
  for (const s of solids) {
    yield;
    piece.kind = r.kind;
    piece.color = s.color;
    const ls = toLocal(r, s);
    zoneAt(r, P, ls.u, ls.d);
    const h = ls.y1 - ls.y0;
    const c = s.color;
    if (mach.some((m) => Math.abs(m.u - ls.u) < 0.75 && Math.abs(m.d - ls.d) < 0.75 && ls.y0 < 2.2)) continue;
    const thin = Math.min(ls.hu, ls.hd) < 0.05;
    // Ceiling panels: replaced by the light grid.
    if (s.glow >= 1.2 && c === 0xfff6e0 && ls.y0 > CEILING - 0.2) continue;
    const isRug = !s.collide && h <= 0.05 && ls.y0 < 0.05;
    const isPicture = !s.collide && s.glow === 0 && ls.y0 > 1.3 && thin;
    const isSign = !s.collide && s.glow >= 1.0 && ls.y0 > 2.0;
    if (isRug) {
      if (kind === 'club' && s.glow > 0) place(r, ls, 'door', P).p('dance', 'box', 0, 0.035, 0, ls.hu * 2, 0.02, ls.hd * 2, 0xffffff);
      else place(r, ls, 'door', P).p('rug', 'box', 0, 0.035, 0, ls.hu * 2, 0.012, ls.hd * 2, c);
      continue;
    }
    if (isPicture) {
      picture(place(r, ls, 'auto', P), c);
      continue;
    }
    // Signs on the back wall (and the club's light strips on the side walls).
    if (isSign) {
      const o = place(r, ls, 'auto', P);
      if (kind === 'club' && thin) {
        o.p('metal', 'box', 0, o.y0 + o.H / 2, -o.D / 2 + 0.02, o.W, o.H + 0.04, 0.03, 0x111111);
        o.p('neon', 'box', 0, o.y0 + o.H / 2, -o.D / 2 + 0.04, o.W - 0.02, o.H * 0.5, 0.01, c);
      } else sign(o, c, rnd, kind === 'hospital' ? 'cross' : 'bar');
      continue;
    }
    if (!s.collide) {
      // Non-blocking bits: office monitors, the DJ's decks and the safe are modelled; small goods, bottles,
      // clothes, hung guns and ammo boxes are regenerated on their shelves; glass and wheels are part of
      // their parent.
      if (kind === 'office' && s.glow > 0) monitor(place(r, ls, 'door', P));
      else if (kind === 'club' && c === 0x18f0ff) djDecks(place(r, ls, 'door', P));
      else if (c === 0x4b5563) safe(place(r, ls, 'auto', P));
      continue;
    }
    if (s.collide && PLANT.has(c)) {
      plant(place(r, ls, 'door', P), rnd);
      continue;
    }
    switch (kind) {
      case 'store':
        if (c === 0xd9d4c7) counter(place(r, ls, 'door', P), 'store', rnd);
        else if (c === 0xdff7ff) yield* cooler(place(r, ls, 'auto', P), rnd);
        else if (c === 0xd6d0c4) yield* gondola(place(r, ls, 'right', P), rnd);
        else if (c === 0xffbe0b) magazineRack(place(r, ls, 'auto', P), rnd);
        else generic(place(r, ls, 'auto', P), c);
        break;
      case 'bank':
        if (c === 0x6b4f3a) counter(place(r, ls, 'door', P), 'bank', rnd);
        else if (c === 0xe8e2d0) pillar(place(r, ls, 'door', P));
        else if (c === 0x9aa3ad) vaultDoor(place(r, ls, 'door', P));
        else if (c === 0xffd166) { /* vault wheel: part of the door */ }
        else if (c === 0x2c3e66) depositBoxes(place(r, ls, 'door', P));
        else generic(place(r, ls, 'auto', P), c);
        break;
      case 'gunstore':
        if (c === 0x3a3a3a) counter(place(r, ls, 'door', P), 'gun', rnd);
        else if (c === 0x5b4636) gunWall(place(r, ls, 'door', P), rnd);
        else if (c === 0x6b7f3a && s.collide) yield* shelfUnitMetal(place(r, ls, 'right', P), rnd, 'ammo');
        else if (c === 0x24496b) gunSafe(place(r, ls, 'left', P), true);
        else if (c === 0x18f0ff || c === 0x9fe8ff) { /* locker glass, showcase: part of the locker / counter */ }
        else generic(place(r, ls, 'auto', P), c);
        break;
      case 'dealership':
        if (c === 0xffffff) counter(place(r, ls, 'door', P), 'white', rnd);
        else if (c === 0xcccccc) podiumCar(place(r, ls, 'door', P), r, podium++, group, cars);
        else generic(place(r, ls, 'auto', P), c);
        break;
      case 'hospital':
        if (c === 0xffffff) counter(place(r, ls, 'door', P), 'hospital', rnd);
        else if (c === 0x7fe0d3) waitingChairs(place(r, ls, 'door', P), 0x2a9d8f);
        else generic(place(r, ls, 'auto', P), c);
        break;
      case 'police':
        if (c === 0x1e3a8a) counter(place(r, ls, 'door', P), 'police', rnd);
        else if (c === 0x6f7b85) lockerSteel(place(r, ls, 'left', P), 0x6f7b85, 3);
        else generic(place(r, ls, 'auto', P), c);
        break;
      case 'diner':
        if (c === 0xff5fb8) dinerCounter(place(r, ls, 'door', P), rnd);
        else if (c === 0xeeeeee) stool(place(r, ls, 'door', P), 0xb0121f);
        else if (c === 0x7fe0d3) boothTable(place(r, ls, 'door', P), rnd);
        else generic(place(r, ls, 'auto', P), c);
        break;
      case 'club':
        if (c === 0x111111) djBooth(place(r, ls, 'door', P));
        else if (c === 0xff2fa8) clubBar(place(r, ls, 'right', P), rnd);
        else generic(place(r, ls, 'auto', P), c);
        break;
      case 'office':
        if (c === 0xdedede) counter(place(r, ls, 'door', P), 'office', rnd);
        else if (c === 0xb8c2cc) elevator(place(r, ls, 'door', P));
        else if (c === 0x24324f) sofa(place(r, ls, 'door', P), 0x2b3a55, rnd);
        else if (c === 0xc9ada7) desk(place(r, ls, 'door', P), rnd);
        else generic(place(r, ls, 'auto', P), c);
        break;
      case 'apartment':
        if (c === 0x7c5a3a && h < 0.5) coffeeTable(place(r, ls, 'door', P), rnd);
        else if (c === 0x7c5a3a) bookshelf(place(r, ls, 'auto', P), rnd);
        else if (c === 0x111111) tv(place(r, ls, 'door', P));
        else if (c === 0xf9f0dc) bed(place(r, ls, 'door', P), rnd);
        else if (c === 0xdedede) kitchenBase(place(r, ls, 'right', P), rnd);
        else if (c === 0xbfb7a8) wallCabinets(place(r, ls, 'right', P), rnd);
        else if (c === 0xfff2cc) floorLamp(place(r, ls, 'door', P));
        else if (h > 0.6 && h < 1.0 && ls.hu > 0.6) sofa(place(r, ls, 'back', P), sofaColor(c), rnd);
        else generic(place(r, ls, 'auto', P), c);
        break;
      case 'warehouse':
        if (c === 0x5c677d) warehouseRack(place(r, ls, 'left', P), rnd);
        else crateStack(place(r, ls, 'door', P), rnd);
        break;
      case 'boutique':
        if (c === 0xfff1c9) counter(place(r, ls, 'door', P), 'boutique', rnd);
        else if (c === 0xc9a7f5) rail(place(r, ls, 'right', P), rnd);
        else if (c === 0xffffff) displayTable(place(r, ls, 'door', P), rnd);
        else if (h > 1.5 && ls.hu < 0.25) mannequin(place(r, ls, 'door', P), c, rnd);
        else generic(place(r, ls, 'auto', P), c);
        break;
    }
  }
  for (const m of machines) {
    yield;
    piece.color = -1;
    const ml = r.local(m.x, m.z);
    zoneAt(r, P, ml.u, ml.d - 1);
    machine(r, P, m);
  }
  // The lived-in dressing (world/dressing.ts): worked out when the room is built, one piece a step.
  yield;
  for (const pc of dressing()) {
    yield;
    piece.color = pc.color;
    zoneAt(r, P, pc.u, pc.d);
    dressPiece(r, P, pc);
  }
}

/**
 * One piece of room dressing: the detailed builders above where there is one, else its parts from
 * decorLooks.ts (the same shapes High draws as boxes) in the interior materials.
 */
function dressPiece(r: Room, P: Parts, p: Piece): void {
  const ry = faceYaw(p.face);
  const o = new Obj(P, r.M, p.u, p.d, ry, p.w, p.dep, p.h, p.y0);
  const rnd = r.rnd;
  switch (p.look) {
    case 'plant':
    case 'tree':
      plant(o, rnd);
      return;
    case 'sofa':
    case 'armchair':
      sofa(o, p.color, rnd);
      return;
    case 'workstation': {
      desk(o, rnd);
      // The monitor at the back of the desk.
      const z = -p.dep / 2 + 0.2;
      o.p('satin', 'box', 0, p.h + 0.01, z, 0.22, 0.02, 0.16, 0x1d1e20);
      o.p('metal', 'box', 0, p.h + 0.12, z, 0.04, 0.2, 0.03, 0x2a2b2d);
      o.p('satin', 'box', 0, p.h + 0.4, z + 0.02, 0.6, 0.36, 0.025, 0x16171a);
      o.p('screen', 'box', 0, p.h + 0.4, z + 0.036, 0.56, 0.32, 0.004, 0x3a72c8);
      return;
    }
    case 'bed':
      bed(o, rnd);
      return;
    case 'bookshelf':
      bookshelf(o, rnd);
      return;
    case 'kitchen':
      kitchenBase(o, rnd);
      return;
    case 'wallCab':
      wallCabinets(o, rnd);
      return;
    case 'chairRow':
      waitingChairs(o, p.color);
      return;
    case 'booth':
      boothTable(o, rnd);
      return;
    case 'coffeeTable':
      coffeeTable(o, rnd);
      return;
    case 'floorLamp':
      floorLamp(o);
      return;
    case 'tv':
      tv(new Obj(P, r.M, p.u, p.d, ry, p.w, p.dep, p.h - 0.6, p.y0 + 0.6));
      return;
    case 'picture':
      picture(o, p.color);
      return;
    case 'rack':
      warehouseRack(o, rnd);
      return;
    case 'pallets':
      crateStack(o, rnd);
      return;
    case 'lockers':
      lockerSteel(o, p.color, Math.max(2, Math.round(p.w / 0.4)));
      return;
    case 'rail':
      rail(new Obj(P, r.M, p.u, p.d, ry, p.w, p.dep, 0.1, Math.min(p.h, 1.5) - 0.05), rnd);
      return;
    case 'sign':
      if (p.y0 < 2.5) {
        sign(o, p.color, rnd);
        return;
      }
      break;
    case 'stool':
      if (p.w < 0.6) {
        stool(o, p.color);
        return;
      }
      break;
    default:
      break;
  }
  for (const d of lookParts(p, false)) o.p(d.m, d.g, d.x, d.y, d.z, d.sx, d.sy, d.sz, d.c, d.rx, 0, d.rz);
}

/** Muted, believable upholstery instead of the bright design colours. */
function sofaColor(c: number): number {
  return c === 0xff7a6b ? 0x9c4a3c : c === 0x5a8cff ? 0x3c5068 : c === 0x2ef2a0 ? 0x4f6b58 : 0x6b6b6b;
}

/** Anything unrecognised: a neat cabinet of the right size and colour. */
function generic(o: Obj, c: number): void {
  const { W, D, H } = o;
  o.bx('satin', -W / 2, 0, -D / 2, W / 2, Math.min(0.08, H), D / 2 - 0.02, 0x222222);
  o.bx('satin', -W / 2, Math.min(0.08, H), -D / 2, W / 2, H, D / 2, c);
}

// ---------------------------------------------------------------------------------------------
// Chunks
// ---------------------------------------------------------------------------------------------

const CELL = 96;
// Build radius, drop radius and how many dropped chunks keep their parts: the Ultra budget (budget.ts:
// 170 / 240 m and 24 on desktop, less on phones).
/** Seconds of camera travel to build ahead for (capped at LOOKAHEAD_MAX m). */
const LOOKAHEAD = 3;
const LOOKAHEAD_MAX = 150;
/** Streaming time per frame (ms), freeing dropped chunks included; a little more while a chunk close by is
 * still missing. The work is split into pieces of well under a millisecond or two (a room's shell, one piece
 * of furniture, a shelf's next product, one parts list), so a frame stays within ~2 ms of this. */
const BUDGET = 3;
const BUDGET_URGENT = 6;
/** A chunk this close to the camera that isn't built is urgent (and the respawn cover waits for it). */
const NEAR_R = 70;
/** Time per frame for freeing the GPU buffers of dropped chunks (ms). */
const FREE_MS = 1.5;

interface Chunk {
  group: THREE.Group;
  buildings: number[];
  cx: number;
  cz: number;
  built: boolean;
  /** A build in progress (spread over frames): parts so far and the next building. */
  parts: Parts | null;
  next: number;
  /** Parts lists baked so far (the last step of laying out, also split over frames). */
  bakedSoFar: Baked[] | null;
  /** The room being furnished (resumed piece by piece: a room is split over frames too). */
  room: Generator<void> | null;
  /** The finished parts (kept after a drop while the cache has room). */
  baked: Baked[] | null;
  /** Non-instanced objects the rooms added (dealership cars), re-added on a rebuild. */
  extras: THREE.Object3D[];
  /** Next baked list to turn into a mesh. */
  mi: number;
  /** When the chunk was last wanted (for the bake cache). */
  used: number;
}

export interface InteriorsHDView {
  group: THREE.Group;
  /** One object per map chunk with a `boundingSphere` (the renderer hides far interiors with it). */
  chunks: THREE.Object3D[];
  /** Once per frame (the renderer): stream chunks in and out around and ahead of the camera. `budgetMs` overrides
   * the frame budget (the loading screen). Returns how many chunks in range are still to build. */
  stream(camera: THREE.Camera, dt: number, budgetMs?: number): number;
  /** Chunks within NEAR_R of the camera (at the last `stream`) that still aren't built. */
  nearMissing(): number;
  /** Chunks built / being built / with kept parts (perf overlay). */
  stats(): { built: number; pending: number; baked: number };
  /**
   * One empty chunk mesh per interior material, built exactly like a chunk's (instanced, instance
   * colour, room attributes), for the renderer's shader precompile: chunks stream in during play, and a
   * material first met in a new kind of room compiled its program there.
   */
  standIns(): THREE.Object3D[];
}

export function buildInteriorsHD(city: City, uNight: { value: number }, limits: RenderBudget = DESKTOP_ULTRA): InteriorsHDView {
  const root = new THREE.Group();
  root.name = 'interiorsHD';
  const U: Uniforms = { uINight: uNight, uITime: { value: 0 } };
  const geos = makeGeos();
  const mats = makeMats(U);
  const cars = new Map<string, THREE.Object3D>();

  const furn = new Map<number, Solid[]>();
  for (const s of city.solids) {
    if (s.kind !== 'furniture' || s.building < 0 || city.dressed.has(s)) continue;
    let l = furn.get(s.building);
    if (!l) furn.set(s.building, (l = []));
    l.push(s);
  }
  const mach = new Map<number, Interactable[]>();
  for (const m of city.machines) {
    let l = mach.get(m.building);
    if (!l) mach.set(m.building, (l = []));
    l.push(m);
  }

  const cells = new Map<string, Chunk>();
  city.buildings.forEach((b, i) => {
    const x = (b.box.minX + b.box.maxX) / 2;
    const z = (b.box.minZ + b.box.maxZ) / 2;
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    let c = cells.get(key);
    if (!c) {
      c = { group: new THREE.Group(), buildings: [], cx: 0, cz: 0, built: false, parts: null, next: 0, room: null, bakedSoFar: null, baked: null, extras: [], mi: 0, used: 0 };
      cells.set(key, c);
    }
    c.buildings.push(i);
  });
  const chunks = [...cells.values()];
  for (const c of chunks) {
    const box = new THREE.Box3();
    for (const i of c.buildings) {
      const b = city.buildings[i];
      box.expandByPoint(new THREE.Vector3(b.box.minX, b.base, b.box.minZ));
      box.expandByPoint(new THREE.Vector3(b.box.maxX, b.base + CEILING, b.box.maxZ));
    }
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    c.cx = sphere.center.x;
    c.cz = sphere.center.z;
    // The renderer's distance culling reads this.
    (c.group as unknown as { boundingSphere: THREE.Sphere }).boundingSphere = sphere;
    // ...and its doors: the rooms are only seen through them from outside (interiorCull.ts).
    c.group.userData.doors = packDoors(c.buildings.map((i) => city.buildings[i]));
    c.group.userData.streamed = true;
    root.add(c.group);
  }
  const centres: StreamChunk[] = chunks.map((c) => ({ x: c.cx, z: c.cz }));

  /**
   * Build some of a chunk until the budget is spent; true once it is finished. Two steps, both
   * resumable: lay out the rooms (one building at a time) into typed arrays, then make the instanced
   * meshes (one at a time). A chunk that was dropped with its parts kept skips the first step.
   */
  const buildChunk = (c: Chunk, budget: FrameBudget): boolean => {
    if (!c.baked) {
      const P = (c.parts ??= new Parts());
      for (;;) {
        if (budget.spent()) return false;
        if (c.room) {
          // The room under way: its next piece (P.roomA / roomB still hold this room's).
          const tp = performance.now();
          if (c.room.next().done) c.room = null;
          const tpp = performance.now() - tp;
          if (tpp > 2.5) prof.note(`interior piece ${KINDS[piece.kind] ?? piece.kind} ${piece.color.toString(16)} ${tpp.toFixed(1)} ms`);
          continue;
        }
        if (c.next >= c.buildings.length) break;
        const bi = c.buildings[c.next++];
        const b = city.buildings[bi];
        if (b.frame.width < 1.5 || b.frame.depth < 1.5) continue;
        const tb = performance.now();
        const r = makeRoom(b, bi);
        zoneAt(r, P, 0, 0.5);
        shell(r, P);
        c.room = furnishRoom(r, furn.get(bi) ?? [], mach.get(bi) ?? [], P, c.group, cars, () => city.dressing(bi).pieces);
        const tr = performance.now() - tb;
        if (tr > 2.5) prof.note(`interior shell ${KINDS[r.kind]} ${tr.toFixed(1)} ms`);
      }
      const out = (c.bakedSoFar ??= []);
      for (let tk = performance.now(), l = P.bakeNext(); l; tk = performance.now(), l = P.bakeNext()) {
        out.push(l);
        const tkk = performance.now() - tk;
        if (tkk > 2.5) prof.note(`interior bake ${l.m.length / 16} parts ${tkk.toFixed(1)} ms`);
        if (budget.spent()) return false;
      }
      c.baked = out;
      c.bakedSoFar = null;
      c.extras = [...c.group.children];
      c.parts = null;
      c.next = 0;
      c.mi = 0;
    } else if (c.mi === 0) {
      for (const e of c.extras) if (e.parent !== c.group) c.group.add(e);
    }
    while (c.mi < c.baked.length) {
      if (budget.spent()) return false;
      const tm = performance.now();
      c.group.add(bakedMesh(c.baked[c.mi++], geos, mats));
      const tmm = performance.now() - tm;
      if (tmm > 2.5) prof.note(`interior mesh ${c.baked[c.mi - 1].m.length / 16} parts ${tmm.toFixed(1)} ms`);
    }
    c.built = true;
    return true;
  };
  // Meshes of dropped chunks wait here for their GPU buffers to be freed, a little each frame: freeing a
  // whole chunk's at once (a respawn or a teleport drops several) took ~100 ms in one frame.
  const toFree: THREE.InstancedMesh[] = [];
  const dropChunk = (c: Chunk): void => {
    for (let i = c.group.children.length - 1; i >= 0; i--) {
      const ch = c.group.children[i];
      c.group.remove(ch);
      if ((ch as THREE.InstancedMesh).isInstancedMesh) toFree.push(ch as THREE.InstancedMesh);
    }
    c.built = false;
    c.parts = null;
    c.room = null;
    c.bakedSoFar = null;
    c.next = 0;
    c.mi = 0;
  };
  /** Keep the parts of at most `keep` chunks that aren't built (least recently wanted go first). */
  const trimBaked = (): void => {
    const kept = chunks.filter((c) => c.baked && !c.built && c.mi === 0);
    if (kept.length <= keep) return;
    kept.sort((a, b) => a.used - b.used);
    for (let i = 0; i < kept.length - keep; i++) {
      kept[i].baked = null;
      kept[i].extras = [];
    }
  };

  const budget = new FrameBudget(() => performance.now());
  const opts = { buildR: limits.interiorBuildR, dropR: limits.interiorDropR, lookahead: LOOKAHEAD, maxAhead: LOOKAHEAD_MAX };
  // Dropped chunks whose parts are kept (typed arrays) so coming back only re-creates the meshes.
  const keep = limits.interiorKeep;
  const t0 = performance.now();
  let lastX = NaN;
  let lastZ = NaN;
  let vx = 0;
  let vz = 0;
  let clock = 0;
  let near = 0;
  /**
   * Once a frame. `budgetMs` overrides the frame budget (the loading screen builds the chunks around
   * the spawn in one go, see GameRenderer.precompile). Returns how many chunks the plan wants built
   * that still aren't.
   */
  const stream = (camera: THREE.Camera, dt: number, budgetMs?: number): number => {
    clock += dt;
    U.uITime.value = ((performance.now() - t0) / 1000) % 3600;
    const cx = camera.position.x;
    const cz = camera.position.z;
    // Camera velocity, smoothed; a jump (teleport, respawn, metro) is not a velocity.
    if (dt > 0 && Number.isFinite(lastX)) {
      const ivx = (cx - lastX) / dt;
      const ivz = (cz - lastZ) / dt;
      if (Math.hypot(ivx, ivz) < 120) {
        const k = 1 - Math.exp(-dt * 4);
        vx += (ivx - vx) * k;
        vz += (ivz - vz) * k;
      } else vx = vz = 0;
    }
    lastX = cx;
    lastZ = cz;
    const plan = planStream(centres, cx, cz, vx, vz, opts);
    let urgent = false;
    for (const i of plan.build) {
      const c = chunks[i];
      c.used = clock;
      if (!c.built && Math.hypot(c.cx - cx, c.cz - cz) < NEAR_R) urgent = true;
    }
    budget.start(budgetMs ?? (urgent ? BUDGET_URGENT : BUDGET));
    // Drop first (it frees room in the bake cache), then build with what's left of the budget.
    let dropped = false;
    const tPlan = performance.now();
    for (const i of plan.drop) {
      const c = chunks[i];
      if (c.built || c.parts || c.mi > 0) {
        dropChunk(c);
        dropped = true;
      }
    }
    if (dropped) trimBaked();
    // Free dropped meshes' buffers within FREE_MS (at least one a frame), out of the frame's budget.
    let nFreed = 0;
    for (; toFree.length && (nFreed === 0 || performance.now() - tPlan < FREE_MS); nFreed++) freeBakedMesh(toFree.pop()!);
    const tDrop = performance.now() - tPlan;
    if (tDrop > 2.5) prof.note(`interior drop ${tDrop.toFixed(1)} ms (${nFreed} freed)`);
    for (const i of plan.build) {
      const c = chunks[i];
      if (c.built) continue;
      if (budget.spent()) break;
      const t = performance.now();
      const doneNow = buildChunk(c, budget);
      prof.note(`interior chunk ${doneNow ? 'done' : 'part'} ${(performance.now() - t).toFixed(0)} ms`);
      if (!doneNow) break;
    }
    let missing = 0;
    near = 0;
    for (const i of plan.build) {
      const c = chunks[i];
      if (c.built) continue;
      missing++;
      if (Math.hypot(c.cx - cx, c.cz - cz) < NEAR_R) near++;
    }
    for (const c of chunks) {
      if (!c.built) continue;
      for (const ch of c.group.children) {
        if (!ch.userData.small) continue;
        const bs = (ch as THREE.InstancedMesh).boundingSphere;
        ch.visible = !bs || Math.hypot(bs.center.x - cx, bs.center.z - cz) - bs.radius < SMALL_R;
      }
    }
    return missing;
  };
  const stats = () => ({
    built: chunks.filter((c) => c.built).length,
    pending: chunks.filter((c) => !c.built && (c.parts || c.mi > 0)).length,
    baked: chunks.filter((c) => c.baked && !c.built).length,
  });
  const standIns = (): THREE.Object3D[] =>
    (Object.keys(mats) as MK[]).map((mk) => bakedMesh({ mk, gk: 'box', m: new Float32Array(16), c: new Float32Array(3), a: new Float32Array(4), b: new Float32Array(4) }, geos, mats));
  return { group: root, chunks: chunks.map((c) => c.group), stream, nearMissing: () => near, stats, standIns };
}
