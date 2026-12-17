/**
 * Ultra: room lighting for things that move (people, their hair and gear).
 *
 * The interiors bake their ceiling lights into their own materials (interiorsHD.ts `lampGLSL`), so a
 * person standing in a lit hospital lobby only got the sky light and a sun the roof shadows: they
 * read almost black against a bright room. This gives the people shaders the same lights: the few
 * rooms nearest the camera are uniforms (bounds, floor, door side, kind), and any fragment inside
 * one of them (below its ceiling) is lit by that room's lamp grid with the same formula, spacing,
 * colour and brightness, the same bounce, and the same fall-off of daylight from the front wall.
 *
 * One code path in the existing programs (no new programs); outside the rooms it costs a few
 * compares per fragment. The rooms are picked on the CPU when the camera moves (`update`).
 */
import * as THREE from 'three';
import type { City } from '../world/city';
import { CEILING } from '../world/interiors';
import { HOME_CEILING } from '../world/floorPlan';
import { LAMP_KINDS, roomZones } from './roomZones';
import { LAMP_K as STREET_K, LAMP_R as STREET_R } from './groundShader';
import { withoutPointLights } from './water';
import { LAMP_COLOR, LAMP_DAY, LAMP_LEVEL, LAMP_NIGHT, LAMP_PENDANT, LAMP_SPACING, LAMP_Y, LAMP_Y_LOW } from './interiorsHD';

/** Rooms handed to the shaders at once: the one the camera is in and the nearest others. */
export const ROOM_N = 4;
/** Rooms further than this from the camera (m, to the wall) aren't worth lighting people in. */
const ROOM_RANGE = 60;

export interface RoomLightUniforms {
  /** Per room: inner bounds minX, minZ, maxX, maxZ. */
  uRoomA: { value: THREE.Vector4[] };
  /** Per room: floor height (-1e4: none), code (door side, +4 low ceiling, +8 no window: roomZones.ts), lamp kind, seed. */
  uRoomB: { value: THREE.Vector4[] };
  /** 0 day .. 1 night (the interiors' own `uINight`, the ground's `uGNight`). */
  uRoomNight: { value: number };
  /** The ground shader's street-lamp grid (groundShader.ts): cells of the nearest lamps (x, y, z, intensity). */
  uSLamps: { value: THREE.Texture };
  uSLampGrid: { value: THREE.Vector4 };
  uSLampN: { value: THREE.Vector2 };
}

/** Shared by every material that takes room light. */
export const roomLightUniforms: RoomLightUniforms = {
  uRoomA: { value: Array.from({ length: ROOM_N }, () => new THREE.Vector4()) },
  uRoomB: { value: Array.from({ length: ROOM_N }, () => new THREE.Vector4(-1e4, 0, 0, 0)) },
  uRoomNight: { value: 0 },
  // no lamps until the renderer binds the ground's grid (bindStreetLamps)
  uSLamps: { value: new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType) },
  uSLampGrid: { value: new THREE.Vector4(0, 0, 1, 0) },
  uSLampN: { value: new THREE.Vector2(1, 1) },
};
roomLightUniforms.uSLamps.value.needsUpdate = true;

/** Light people with the same street-lamp grid as the ground (Ultra). */
export function bindStreetLamps(u: { uGLamps: { value: THREE.Texture }; uGLampGrid: { value: THREE.Vector4 }; uGLampN: { value: THREE.Vector2 } }): void {
  roomLightUniforms.uSLamps.value = u.uGLamps.value;
  roomLightUniforms.uSLampGrid.value = u.uGLampGrid.value;
  roomLightUniforms.uSLampN.value = u.uGLampN.value;
}

const arr = (a: number[]) => `float[${a.length}](${a.map((v) => v.toFixed(3)).join(',')})`;

/** Declarations (after `#include <common>` in the fragment shader). */
export const ROOM_LIGHT_PARS = /* glsl */ `
uniform vec4 uRoomA[${ROOM_N}];
uniform vec4 uRoomB[${ROOM_N}];
uniform float uRoomNight;
uniform sampler2D uSLamps;
uniform vec4 uSLampGrid;
uniform vec2 uSLampN;
uniform int uRoomLoop0; // never set: 0 (keeps the light loop a loop, see ROOM_LIGHT_FRAG)`;

/**
 * The lighting (inserted before `#include <lights_fragment_end>` of a physical/standard shader):
 * scales the outdoor light the way the room's own surfaces do and adds the room's lamps.
 *
 * Every lamp goes through ONE call of the lighting maths (`RE_Direct`, inlined whole by the shader
 * compiler): the room is looked up first, then one loop runs over its 3 x 3 nearest ceiling lamps, or
 * outside over the street lamps of the fragment's grid cell. Written as a loop per room with a nested
 * 3 x 3 (and a second loop for the street), the compilers unrolled it to 4 x 9 + 8 copies of the
 * maths: the people's programs took seconds each to compile on Windows. The loop starts at a uniform
 * nobody sets (0), so it can't be unrolled again. Same lamps, same order, same light.
 */
export const ROOM_LIGHT_FRAG = /* glsl */ `
{
  vec3 rwp = cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz;
  // The room this fragment is in (the first that holds it).
  int rIdx = -1;
  vec4 rA = vec4(0.0);
  vec4 rB = vec4(0.0);
  for (int ri = 0; ri < ${ROOM_N}; ri++) {
    vec4 a = uRoomA[ri];
    vec4 b = uRoomB[ri];
    if (rwp.x < a.x || rwp.x > a.z || rwp.z < a.y || rwp.z > a.w || rwp.y < b.x - 0.3 || rwp.y > b.x + (mod(b.y, 8.0) > 3.5 ? ${HOME_CEILING.toFixed(2)} : ${CEILING.toFixed(2)})) continue;
    rIdx = ri;
    rA = a;
    rB = b;
    break;
  }
  bool rInside = rIdx >= 0;
  vec3 lc = vec3(0.0);
  float spc = 1.0;
  float lPend = 0.0;
  vec2 rmin = vec2(0.0);
  vec2 nn = vec2(1.0);
  vec2 sp = vec2(1.0);
  vec2 cell = vec2(0.0);
  float ly = 0.0;
  ivec2 sCell = ivec2(0);
  int nLamps = 0;
  if (rInside) {
    int lk = int(rB.z + 0.5);
    float LSP[${LAMP_KINDS}] = ${arr(LAMP_SPACING)};
    float LLV[${LAMP_KINDS}] = ${arr(LAMP_LEVEL)};
    float LPD[${LAMP_KINDS}] = ${arr(LAMP_PENDANT)};
    vec3 LCL[${LAMP_KINDS}] = vec3[${LAMP_KINDS}](${LAMP_COLOR.map((c) => `vec3(${c.map((v) => v.toFixed(3)).join(',')})`).join(',')});
    spc = LSP[lk];
    lPend = LPD[lk];
    lc = LCL[lk] * LLV[lk] * mix(${LAMP_DAY.toFixed(2)}, ${LAMP_NIGHT.toFixed(2)}, uRoomNight);
    float sd = mod(rB.y, 4.0);
    float dF = sd < 0.5 ? rwp.x - rA.x : sd < 1.5 ? rA.z - rwp.x : sd < 2.5 ? rwp.z - rA.y : rA.w - rwp.z;
    float rIn = rB.y > 7.5 ? 0.12 : mix(0.14, 0.8, exp(-max(dF, 0.0) / 2.0));
    irradiance *= rIn;
    #if defined( RE_IndirectSpecular )
    iblIrradiance *= rIn;
    radiance *= rIn;
    #endif
    rmin = rA.xy;
    vec2 rs = max(rA.zw - rA.xy, vec2(0.5));
    nn = max(vec2(1.0), floor(rs / spc + 0.5));
    sp = rs / nn;
    cell = clamp(floor((rwp.xz - rmin) / sp), vec2(0.0), nn - 1.0);
    ly = rB.x + (mod(rB.y, 8.0) > 3.5 ? ${LAMP_Y_LOW.toFixed(3)} : ${LAMP_Y.toFixed(3)});
    // Bounce off the floor, walls and ceiling (the room's own surfaces use the same term).
    vec3 rwn = (vec4(geometryNormal, 0.0) * viewMatrix).xyz;
    irradiance += lc * (3.6 / max(sp.x * sp.y, 4.0)) * (0.56 + 0.24 * rwn.y);
    nLamps = 9;
  } else if (uRoomNight > 0.01) {
    // Street lamps at night: the same grid, optics and falloff as the ground under your feet, so a
    // person in a pool of lamplight is lit like the pavement round them (the pooled point lights near
    // the camera are left out of these shaders, as they are of the ground's).
    sCell = clamp(ivec2(floor((rwp.xz - uSLampGrid.xy) * uSLampGrid.z)), ivec2(0), ivec2(uSLampN) - 1);
    nLamps = ${STREET_K};
  }
  for (int k = uRoomLoop0; k < nLamps; k++) {
    IncidentLight il;
    vec3 ldir;
    if (rInside) {
      // the 3 x 3 ceiling lamps round the fragment's cell, row by row
      vec2 cc = cell + vec2(float(k - (k / 3) * 3 - 1), float(k / 3 - 1));
      if (cc.x < 0.0 || cc.y < 0.0 || cc.x > nn.x - 1.0 || cc.y > nn.y - 1.0) continue;
      vec2 lxz = rmin + (cc + 0.5) * sp;
      vec3 L = vec3(lxz.x, ly, lxz.y) - rwp;
      float r2 = dot(L, L);
      ldir = L * inversesqrt(max(r2, 1e-4));
      float em = lPend > 0.5 ? 0.3 + 0.7 * max(ldir.y, 0.0) : max(ldir.y, 0.0);
      il.color = lc * em / (r2 + 0.45);
    } else {
      vec4 L = texelFetch(uSLamps, ivec2(sCell.x * ${STREET_K} + k, sCell.y), 0);
      if (L.w <= 0.0) continue;
      vec3 lw = L.xyz - rwp;
      float d2 = dot(lw, lw);
      if (d2 > ${(STREET_R * STREET_R).toFixed(1)}) continue;
      ldir = lw * inversesqrt(d2);
      float cone = smoothstep(0.12, 0.55, ldir.y) * pow(ldir.y, 2.2);
      float win = 1.0 - d2 / ${(STREET_R * STREET_R).toFixed(1)};
      win *= win;
      il.color = vec3(1.0, 0.68, 0.38) * (L.w * uRoomNight * cone * win / max(d2, 1.0));
    }
    il.direction = normalize((viewMatrix * vec4(ldir, 0.0)).xyz);
    il.visible = true;
    RE_Direct(il, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  }
}
#include <lights_fragment_end>`;

/** Patch a physical/standard fragment shader (in onBeforeCompile) and bind the shared uniforms. */
export function addRoomLight(s: { fragmentShader: string; uniforms: Record<string, THREE.IUniform> }): void {
  if (!s.fragmentShader.includes('#include <lights_fragment_end>')) throw new Error('roomLight: no lights_fragment_end');
  Object.assign(s.uniforms, roomLightUniforms);
  s.fragmentShader = withoutPointLights(s.fragmentShader)
    .replace('#include <common>', `#include <common>\n${ROOM_LIGHT_PARS}`)
    .replace('#include <lights_fragment_end>', ROOM_LIGHT_FRAG);
}

/**
 * Picks the rooms for the shaders: the rooms (roomZones.ts: each room of a planned building, else the
 * whole interior) nearest the camera within `ROOM_RANGE`, the one it is in first. Re-scans only when the
 * camera has moved a couple of metres.
 */
export class RoomPicker {
  private lastX = 1e9;
  private lastZ = 1e9;
  private readonly cx: Float32Array;
  private readonly cz: Float32Array;
  private readonly hx: Float32Array;
  private readonly hz: Float32Array;
  /** Per building: its first zone and how many. */
  private readonly z0: Int32Array;
  private readonly zn: Int32Array;
  private readonly zA: Float32Array;
  private readonly zB: Float32Array;
  private readonly best: number[] = [];
  private readonly bestD: number[] = [];

  constructor(city: City) {
    const n = city.buildings.length;
    this.cx = new Float32Array(n);
    this.cz = new Float32Array(n);
    this.hx = new Float32Array(n);
    this.hz = new Float32Array(n);
    this.z0 = new Int32Array(n);
    this.zn = new Int32Array(n);
    const A: number[] = [];
    const B: number[] = [];
    city.buildings.forEach((b, i) => {
      this.cx[i] = (b.box.minX + b.box.maxX) / 2;
      this.cz[i] = (b.box.minZ + b.box.maxZ) / 2;
      this.hx[i] = (b.box.maxX - b.box.minX) / 2;
      this.hz[i] = (b.box.maxZ - b.box.minZ) / 2;
      this.z0[i] = A.length / 4;
      // interiorsHD skips buildings this thin: no room, no lamps
      if (b.frame.width < 1.5 || b.frame.depth < 1.5) return;
      const zs = roomZones(b, i);
      for (const z of zs) {
        A.push(...z.a);
        B.push(...z.b);
      }
      this.zn[i] = zs.length;
    });
    this.zA = new Float32Array(A);
    this.zB = new Float32Array(B);
  }

  update(camX: number, camZ: number, night: number): void {
    roomLightUniforms.uRoomNight.value = night;
    if (Math.abs(camX - this.lastX) < 2 && Math.abs(camZ - this.lastZ) < 2) return;
    this.lastX = camX;
    this.lastZ = camZ;
    const best = this.best;
    const bestD = this.bestD;
    best.length = 0;
    bestD.length = 0;
    const n = this.cx.length;
    const zA = this.zA;
    for (let i = 0; i < n; i++) {
      if (!this.zn[i]) continue;
      const bx = Math.max(0, Math.abs(camX - this.cx[i]) - this.hx[i]);
      const bz = Math.max(0, Math.abs(camZ - this.cz[i]) - this.hz[i]);
      if (bx * bx + bz * bz > ROOM_RANGE * ROOM_RANGE) continue;
      for (let z = this.z0[i], e = z + this.zn[i]; z < e; z++) {
        const dx = Math.max(0, zA[z * 4] - camX, camX - zA[z * 4 + 2]);
        const dz = Math.max(0, zA[z * 4 + 1] - camZ, camZ - zA[z * 4 + 3]);
        const d = dx * dx + dz * dz;
        // insertion into the short sorted list
        let k = best.length;
        if (k === ROOM_N && d >= bestD[k - 1]) continue;
        if (k === ROOM_N) k--;
        while (k > 0 && bestD[k - 1] > d) {
          best[k] = best[k - 1];
          bestD[k] = bestD[k - 1];
          k--;
        }
        best[k] = z;
        bestD[k] = d;
      }
    }
    const A = roomLightUniforms.uRoomA.value;
    const B = roomLightUniforms.uRoomB.value;
    const zB = this.zB;
    for (let r = 0; r < ROOM_N; r++) {
      if (r >= best.length) {
        B[r].set(-1e4, 0, 0, 0);
        continue;
      }
      const z = best[r] * 4;
      A[r].set(zA[z], zA[z + 1], zA[z + 2], zA[z + 3]);
      B[r].set(zB[z], zB[z + 1], zB[z + 2], zB[z + 3]);
    }
  }
}
