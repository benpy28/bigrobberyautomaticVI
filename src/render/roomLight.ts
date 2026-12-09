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
import { CEILING, WALL } from '../world/interiors';
import { LAMP_K as STREET_K, LAMP_R as STREET_R } from './groundShader';
import { withoutPointLights } from './water';
import { LAMP_COLOR, LAMP_DAY, LAMP_LEVEL, LAMP_NIGHT, LAMP_PENDANT, LAMP_SPACING, LAMP_Y, interiorKindIndex } from './interiorsHD';

/** Rooms handed to the shaders at once: the one the camera is in and the nearest others. */
export const ROOM_N = 4;
/** Rooms further than this from the camera (m, to the wall) aren't worth lighting people in. */
const ROOM_RANGE = 60;

const SIDE_INDEX = { 'x-': 0, 'x+': 1, 'z-': 2, 'z+': 3 } as const;

export interface RoomLightUniforms {
  /** Per room: inner bounds minX, minZ, maxX, maxZ. */
  uRoomA: { value: THREE.Vector4[] };
  /** Per room: floor height (-1e4: none), door side, interior kind, unused. */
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

const arr = (a: number[]) => `float[12](${a.map((v) => v.toFixed(3)).join(',')})`;

/** Declarations (after `#include <common>` in the fragment shader). */
export const ROOM_LIGHT_PARS = /* glsl */ `
uniform vec4 uRoomA[${ROOM_N}];
uniform vec4 uRoomB[${ROOM_N}];
uniform float uRoomNight;
uniform sampler2D uSLamps;
uniform vec4 uSLampGrid;
uniform vec2 uSLampN;`;

/**
 * The lighting (inserted before `#include <lights_fragment_end>` of a physical/standard shader):
 * scales the outdoor light the way the room's own surfaces do and adds the room's lamps.
 */
export const ROOM_LIGHT_FRAG = /* glsl */ `
{
  vec3 rwp = cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz;
  bool rInside = false;
  for (int ri = 0; ri < ${ROOM_N}; ri++) {
    vec4 rA = uRoomA[ri];
    vec4 rB = uRoomB[ri];
    if (rwp.x < rA.x || rwp.x > rA.z || rwp.z < rA.y || rwp.z > rA.w || rwp.y < rB.x - 0.3 || rwp.y > rB.x + ${CEILING.toFixed(2)}) continue;
    rInside = true;
    int lk = int(rB.z + 0.5);
    float LSP[12] = ${arr(LAMP_SPACING)};
    float LLV[12] = ${arr(LAMP_LEVEL)};
    float LPD[12] = ${arr(LAMP_PENDANT)};
    vec3 LCL[12] = vec3[12](${LAMP_COLOR.map((c) => `vec3(${c.map((v) => v.toFixed(3)).join(',')})`).join(',')});
    float spc = LSP[lk];
    vec3 lc = LCL[lk] * LLV[lk] * mix(${LAMP_DAY.toFixed(2)}, ${LAMP_NIGHT.toFixed(2)}, uRoomNight);
    float sd = rB.y;
    float dF = sd < 0.5 ? rwp.x - rA.x : sd < 1.5 ? rA.z - rwp.x : sd < 2.5 ? rwp.z - rA.y : rA.w - rwp.z;
    float rIn = mix(0.14, 0.8, exp(-max(dF, 0.0) / 2.0));
    irradiance *= rIn;
    #if defined( RE_IndirectSpecular )
    iblIrradiance *= rIn;
    radiance *= rIn;
    #endif
    vec2 rmin = rA.xy;
    vec2 rs = max(rA.zw - rA.xy, vec2(0.5));
    vec2 nn = max(vec2(1.0), floor(rs / spc + 0.5));
    vec2 sp = rs / nn;
    vec2 cell = clamp(floor((rwp.xz - rmin) / sp), vec2(0.0), nn - 1.0);
    float ly = rB.x + ${LAMP_Y.toFixed(3)};
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 cc = cell + vec2(float(i), float(j));
        if (cc.x < 0.0 || cc.y < 0.0 || cc.x > nn.x - 1.0 || cc.y > nn.y - 1.0) continue;
        vec2 lxz = rmin + (cc + 0.5) * sp;
        vec3 L = vec3(lxz.x, ly, lxz.y) - rwp;
        float r2 = dot(L, L);
        vec3 ld = L * inversesqrt(max(r2, 1e-4));
        float em = LPD[lk] > 0.5 ? 0.3 + 0.7 * max(ld.y, 0.0) : max(ld.y, 0.0);
        IncidentLight il;
        il.color = lc * em / (r2 + 0.45);
        il.direction = normalize((viewMatrix * vec4(ld, 0.0)).xyz);
        il.visible = true;
        RE_Direct(il, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
      }
    }
    // Bounce off the floor, walls and ceiling (the room's own surfaces use the same term).
    vec3 rwn = (vec4(geometryNormal, 0.0) * viewMatrix).xyz;
    irradiance += lc * (3.6 / (spc * spc)) * (0.56 + 0.24 * rwn.y);
    break;
  }
  // Street lamps at night: the same grid, optics and falloff as the ground under your feet, so a person
  // in a pool of lamplight is lit like the pavement round them (the pooled point lights near the camera
  // are left out of these shaders, as they are of the ground's).
  if (!rInside && uRoomNight > 0.01) {
    ivec2 sCell = clamp(ivec2(floor((rwp.xz - uSLampGrid.xy) * uSLampGrid.z)), ivec2(0), ivec2(uSLampN) - 1);
    for (int k = 0; k < ${STREET_K}; k++) {
      vec4 L = texelFetch(uSLamps, ivec2(sCell.x * ${STREET_K} + k, sCell.y), 0);
      if (L.w <= 0.0) continue;
      vec3 lw = L.xyz - rwp;
      float d2 = dot(lw, lw);
      if (d2 > ${(STREET_R * STREET_R).toFixed(1)}) continue;
      vec3 ln = lw * inversesqrt(d2);
      float cone = smoothstep(0.12, 0.55, ln.y) * pow(ln.y, 2.2);
      float win = 1.0 - d2 / ${(STREET_R * STREET_R).toFixed(1)};
      win *= win;
      IncidentLight il;
      il.color = vec3(1.0, 0.68, 0.38) * (L.w * uRoomNight * cone * win / max(d2, 1.0));
      il.direction = normalize((viewMatrix * vec4(ln, 0.0)).xyz);
      il.visible = true;
      RE_Direct(il, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    }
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
 * Picks the rooms for the shaders: the building the camera is in first, then the nearest others within
 * `ROOM_RANGE`. Re-scans only when the camera has moved a couple of metres.
 */
export class RoomPicker {
  private lastX = 1e9;
  private lastZ = 1e9;
  private readonly cx: Float32Array;
  private readonly cz: Float32Array;
  private readonly hx: Float32Array;
  private readonly hz: Float32Array;
  private readonly ok: Uint8Array;
  private readonly best: number[] = [];
  private readonly bestD: number[] = [];

  constructor(private readonly city: City) {
    const n = city.buildings.length;
    this.cx = new Float32Array(n);
    this.cz = new Float32Array(n);
    this.hx = new Float32Array(n);
    this.hz = new Float32Array(n);
    this.ok = new Uint8Array(n);
    city.buildings.forEach((b, i) => {
      this.cx[i] = (b.box.minX + b.box.maxX) / 2;
      this.cz[i] = (b.box.minZ + b.box.maxZ) / 2;
      this.hx[i] = (b.box.maxX - b.box.minX) / 2;
      this.hz[i] = (b.box.maxZ - b.box.minZ) / 2;
      // interiorsHD skips buildings this thin: no room, no lamps
      this.ok[i] = b.frame.width >= 1.5 && b.frame.depth >= 1.5 ? 1 : 0;
    });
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
    for (let i = 0; i < n; i++) {
      if (!this.ok[i]) continue;
      const dx = Math.max(0, Math.abs(camX - this.cx[i]) - this.hx[i]);
      const dz = Math.max(0, Math.abs(camZ - this.cz[i]) - this.hz[i]);
      const d = dx * dx + dz * dz;
      if (d > ROOM_RANGE * ROOM_RANGE) continue;
      // insertion into the short sorted list
      let k = best.length;
      if (k === ROOM_N && d >= bestD[k - 1]) continue;
      if (k === ROOM_N) k--;
      while (k > 0 && bestD[k - 1] > d) {
        best[k] = best[k - 1];
        bestD[k] = bestD[k - 1];
        k--;
      }
      best[k] = i;
      bestD[k] = d;
    }
    const A = roomLightUniforms.uRoomA.value;
    const B = roomLightUniforms.uRoomB.value;
    for (let r = 0; r < ROOM_N; r++) {
      if (r >= best.length) {
        B[r].set(-1e4, 0, 0, 0);
        continue;
      }
      const b = this.city.buildings[best[r]];
      A[r].set(b.box.minX + WALL, b.box.minZ + WALL, b.box.maxX - WALL, b.box.maxZ - WALL);
      B[r].set(b.base, SIDE_INDEX[b.door.side], interiorKindIndex(b.interior), 0);
    }
  }
}
