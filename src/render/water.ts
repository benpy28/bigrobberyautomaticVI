/**
 * Ultra water: canals, the river, lakes and the bay, and the quay walls round them.
 *
 * Render-only. One shader for every body of water:
 *  - wind ripples as an analytic sum of travelling waves plus two scrolling noise octaves, faded out
 *    by pixel footprint so the far water doesn't shimmer;
 *  - reflections: Fresnel (from the standard BRDF) of the baked sky, darkened where a low reflected ray
 *    would really hit the buildings, trees or quay across the water rather than the sky;
 *  - body colour: dark, a little green in the canals and the river, bluer in the lakes and the bay,
 *    lighter where it is shallow (the beach);
 *  - street lamps glitter on it at night, from the same lamp grid the ground shader uses;
 *  - foam where the bay's swell runs up the beach.
 * Quay walls get stone courses, a dark wet band and green weed at the waterline.
 */
import * as THREE from 'three';
import { coastGLSL } from '../world/coast';
import { WATER_A0, WATER_FOAM_SPAN } from './groundMark';

export interface WaterLampUniforms {
  uGLamps: { value: THREE.Texture };
  uGLampGrid: { value: THREE.Vector4 };
  uGLampN: { value: THREE.Vector2 };
}

export interface WaterOptions {
  /** Body colour (linear-ish albedo of the scattered light). */
  color: number;
  /** How dark low reflections get (0 = buildings all round, 1 = open horizon). */
  bank: number;
  /** Ripple strength. */
  chop: number;
  /** Bay only: the coast's base x (the city's beach.maxX). The sea bed slopes down from 6 m inland of coastX(z) at 0.4. */
  coast?: number;
}

/** Range of the street-lamp point lights near the camera (Ultra); marks them apart from flashes. */
export const LAMP_LIGHT_RANGE = 34;

/**
 * The street-lamp point lights are left out of the ground and the water: those take every lamp from
 * the lamp grid instead, so near the camera the street isn't lit twice. Other point lights (muzzle
 * flashes, explosions) still count.
 */
export function withoutPointLights(fs: string): string {
  // (every copy: lightLoops.ts keeps three's unrolled loop beside its own)
  const begin = THREE.ShaderChunk.lights_fragment_begin.replaceAll(
    'getPointLightInfo( pointLight, geometryPosition, directLight );',
    `getPointLightInfo( pointLight, geometryPosition, directLight );
		if ( abs( pointLight.distance - ${LAMP_LIGHT_RANGE.toFixed(1)} ) < 0.01 ) directLight.color = vec3( 0.0 );`,
  );
  return fs.replace('#include <lights_fragment_begin>', begin);
}

const RIPPLES = /* glsl */ `
float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Value noise with its gradient.
vec3 wNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 du = 6.0 * f * (1.0 - f);
  float a = wHash(i), b = wHash(i + vec2(1.0, 0.0)), c = wHash(i + vec2(0.0, 1.0)), d = wHash(i + vec2(1.0, 1.0));
  float v = a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y;
  vec2 g = du * vec2(b - a + (a - b - c + d) * u.y, c - a + (a - b - c + d) * u.x);
  return vec3(v, g);
}
// Slope (d height / dx, dz) of the water surface at p; fp is the pixel footprint in metres.
vec2 wSlope(vec2 p, float t, float fp, float chop) {
  vec2 g = vec2(0.0);
  // Travelling wind waves, short and long, from a few directions.
  const int N = 6;
  vec2 dirs[N];
  dirs[0] = vec2(0.94, 0.34); dirs[1] = vec2(0.6, -0.8); dirs[2] = vec2(-0.3, 0.95);
  dirs[3] = vec2(0.99, -0.12); dirs[4] = vec2(-0.75, -0.66); dirs[5] = vec2(0.2, 0.98);
  float freq[N];
  freq[0] = 0.55; freq[1] = 0.9; freq[2] = 1.5; freq[3] = 2.6; freq[4] = 4.1; freq[5] = 6.3;
  for (int i = 0; i < N; i++) {
    float f = freq[i];
    float amp = 0.028 / f;
    float sp = sqrt(9.8 / f) * 0.55;
    float ph = dot(dirs[i], p) * f - t * sp * f + float(i) * 1.7;
    float fade = 1.0 - smoothstep(0.35, 1.2, fp * f);
    g += dirs[i] * (f * amp * cos(ph)) * fade;
  }
  // Cat's-paws: patchy ripples drifting with the wind.
  vec3 n1 = wNoise(p * 0.9 + vec2(t * 0.35, t * 0.12));
  vec3 n2 = wNoise(p * 2.3 - vec2(t * 0.22, -t * 0.4));
  float gust = 0.55 + 0.9 * wNoise(p * 0.05 + t * 0.02).x;
  g += n1.yz * 0.05 * (1.0 - smoothstep(0.3, 1.0, fp * 0.9)) * gust;
  g += n2.yz * 0.025 * (1.0 - smoothstep(0.3, 1.0, fp * 2.3)) * gust;
  return g * chop;
}
`;

/** Water surface material (Ultra). `time` is a shared clock uniform. */
export function waterMaterial(opts: WaterOptions, time: { value: number }, night: { value: number }, lamps: WaterLampUniforms | null): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: opts.color, roughness: 0.14, metalness: 0 });
  const bay = opts.coast !== undefined;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWTime = time;
    shader.uniforms.uWNight = night;
    shader.uniforms.uWBank = { value: opts.bank };
    shader.uniforms.uWChop = { value: opts.chop };
    if (lamps) Object.assign(shader.uniforms, lamps);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = withoutPointLights(shader.fragmentShader)
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWPos;
        uniform float uWTime, uWNight, uWBank, uWChop;
        ${bay ? coastGLSL(opts.coast!) : ''}
        ${lamps ? 'uniform sampler2D uGLamps;\nuniform vec4 uGLampGrid;\nuniform vec2 uGLampN;\nuniform int uWLoop0; // never set: 0 (keeps the lamp loop a loop)' : ''}
        ${RIPPLES}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float wFoam = 0.0;
        float wShallow = 0.0;
        ${bay ? `{
          // Depth over the beach slope; the swell runs up it and leaves a band of foam.
          float bed = -(vWPos.x - (coastX(vWPos.z) - 6.0)) * 0.4;
          float depth = vWPos.y - bed;
          vec3 fn = wNoise(vWPos.xz * vec2(0.6, 0.25) + vec2(uWTime * 0.3, 0.0));
          float fpF = max(length(fwidth(vWPos.xz)), 1e-3);
          // Foam is lace, not paint: two drifting noise octaves, cut into strands and holes (the fine
          // octave fades out with distance so far foam doesn't shimmer).
          float l1 = wNoise(vWPos.xz * vec2(1.1, 0.7) + vec2(uWTime * 0.21, -uWTime * 0.05)).x;
          float l2 = mix(0.5, wNoise(vWPos.xz * 3.9 - vec2(uWTime * 0.33, uWTime * 0.12)).x, 1.0 - smoothstep(0.15, 0.6, fpF));
          float laceN = l1 * 0.62 + l2 * 0.38;
          float dOff = max(depth, 0.0) / 0.4; // metres out from the waterline
          // The edge: a thin wandering line where the wash stops.
          float edge = 1.0 - smoothstep(0.0, 0.03 + 0.09 * fn.x, depth);
          edge *= 0.65 + 0.35 * smoothstep(0.3, 0.6, l2);
          // The wash: a sheet of broken foam over the first metre or so, thinning as it drains back.
          float wash = (1.0 - smoothstep(0.0, 0.25 + 0.3 * fn.x, depth)) * smoothstep(0.42, 0.68, laceN);
          // Small breakers: a white line forms a few metres out and rolls in, every ~7 s, out of step along the shore.
          float ph = fract(uWTime * 0.14 + vWPos.z * 0.0045 + (fn.x - 0.5) * 0.25);
          float lineD = mix(4.2, 0.4, ph);
          float br = exp(-pow((dOff - lineD) / (0.25 + 0.5 * ph), 2.0)) * smoothstep(0.05, 0.3, ph) * (1.0 - smoothstep(0.8, 1.0, ph));
          br *= smoothstep(0.3, 0.62, laceN + 0.12 * fn.x);
          // (no foam where the bed is above the water: that is sand, and the sand is drawn there)
          wFoam = clamp(max(edge, max(wash * 0.75, br * 0.85)), 0.0, 1.0) * smoothstep(-0.12, -0.02, depth);
          wShallow = 1.0 - smoothstep(0.0, 1.6, depth);
          // Clear shallows over sand: the bed shows through the first few tens of centimetres.
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.18, 0.12), (1.0 - smoothstep(0.0, 0.5, depth)) * 0.6);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.26, 0.2), wShallow * 0.35);
        }` : ''}
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.82, 0.8), wFoam);`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.14, 0.7, wFoam);')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec3 wN;
        {
          float fp = max(length(fwidth(vWPos.xz)), 1e-3);
          vec2 g = wSlope(vWPos.xz, uWTime, fp, uWChop);
          wN = normalize(vec3(-g.x, 1.0, -g.y));
          normal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);
        }`,
      )
      .replace(
        '#include <lights_fragment_maps>',
        `#include <lights_fragment_maps>
        #ifdef USE_ENVMAP
        {
          // A low reflected ray hits the far bank (buildings, trees, the quay), not the sky.
          vec3 vw = normalize(vWPos - cameraPosition);
          vec3 rW = reflect(vw, wN);
          float open = smoothstep(0.02, 0.32, rW.y);
          radiance *= mix(uWBank, 1.0, open);
        }
        #endif`,
      )
      // Marks water for the Ultra light pass's reflections (ultra.ts, groundMark.ts): alpha 0.5, foam towards
      // 0.7. Every other opaque surface writes 1 (the ground its own band); the screen never sees it.
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\ngl_FragColor.a = ${WATER_A0.toFixed(2)} + ${WATER_FOAM_SPAN.toFixed(2)} * wFoam;`)
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        ${lamps ? `if (uWNight > 0.01) {
          // Street lamps glitter on the ripples.
          vec2 wc = (vWPos.xz - uGLampGrid.xy) * uGLampGrid.z;
          ivec2 gCellI = clamp(ivec2(floor(wc)), ivec2(0), ivec2(uGLampN) - 1);
          for (int k = uWLoop0; k < 8; k++) {
            vec4 L = texelFetch(uGLamps, ivec2(gCellI.x * 8 + k, gCellI.y), 0);
            if (L.w <= 0.0) continue;
            vec3 lw = L.xyz - vWPos;
            float d2 = dot(lw, lw);
            vec3 lv = normalize((viewMatrix * vec4(lw * inversesqrt(d2), 0.0)).xyz);
            float NoL = saturate(dot(normal, lv));
            vec3 irr = vec3(1.0, 0.7, 0.42) * (L.w * uWNight * NoL / max(d2, 1.0));
            reflectedLight.directSpecular += irr * BRDF_GGX(lv, geometryViewDir, normal, material);
          }
        }` : ''}`,
      );
  };
  m.customProgramCacheKey = () => `water-${bay ? 'bay' : 'inland'}-${lamps ? 1 : 0}`;
  return m;
}

/**
 * Quay walls: dressed stone courses; at the waterline a dark wet band with green weed and a lighter
 * dried tide line above it. Per instance `aWater` is the water level (-1e4: no water, plain stone).
 */
export function quayMaterial(time: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uQTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aWater;\nvarying float vWater;\nvarying vec3 vQPos;\nvarying vec3 vQN;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        {
          vec4 qp = vec4(transformed, 1.0);
          vec3 qn = objectNormal;
          #ifdef USE_INSTANCING
            qp = instanceMatrix * qp;
            qn = mat3(instanceMatrix) * qn;
          #endif
          vQPos = (modelMatrix * qp).xyz;
          vQN = normalize(qn);
          vWater = aWater;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uQTime;\nvarying float vWater;\nvarying vec3 vQPos;\nvarying vec3 vQN;\nfloat qHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float qWet = 0.0;
        {
          float u = abs(vQN.x) > 0.5 ? vQPos.z : vQPos.x;
          float side = 1.0 - step(0.5, abs(vQN.y));
          // Stone courses (0.45 m) with staggered joints.
          float cy = vQPos.y / 0.45;
          float row = floor(cy);
          float bx = u / 0.9 + mod(row, 2.0) * 0.5;
          float fw = fwidth(cy) + fwidth(bx);
          float joint = max(1.0 - smoothstep(0.0, 0.04 + fw, fract(cy)), 1.0 - smoothstep(0.0, 0.025 + fw, fract(bx)));
          float hb = qHash(vec2(floor(bx), row));
          diffuseColor.rgb *= mix(1.0, (0.86 + 0.24 * hb) * (1.0 - 0.35 * joint), side);
          if (vWater > -1000.0) {
            float h = vQPos.y - vWater;
            // Wet band just above the water, weed right at it, a dried tide mark above.
            float wave = 0.06 * sin(u * 0.7 + uQTime * 0.8) + 0.04 * sin(u * 2.3 - uQTime * 1.3);
            qWet = (1.0 - smoothstep(0.05, 0.45 + 0.15 * qHash(vec2(floor(u * 0.5), 3.0)), h - wave)) * side;
            float weed = (1.0 - smoothstep(-0.05, 0.18, h - wave)) * side;
            float tide = smoothstep(0.42, 0.55, h) * (1.0 - smoothstep(0.55, 0.75, h)) * side;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.42, qWet);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.12, 0.06), weed * 0.85);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.12 + 0.02, tide * 0.6);
          }
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.3, qWet);');
  };
  m.customProgramCacheKey = () => 'quayHD';
  return m;
}
