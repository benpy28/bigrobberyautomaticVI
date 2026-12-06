/**
 * Shared GLSL for the Ultra post passes: the sky radiance in a direction (no sun disc, stars or
 * clouds), read from the atmosphere table, and its uniforms. Renderer-only.
 */
import * as THREE from 'three';
import { SKY_SAMPLE_GLSL } from './atmosphere';
import type { AtmosState } from './skyPhysical';

export const SKY_AIR_GLSL = /* glsl */ `
  ${SKY_SAMPLE_GLSL}
  uniform float uSunE, uMoonE, uOvercast;
  uniform vec3 uCityGlow;
  float skyLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  // The sky in a direction without sun, moon, stars or clouds: what haze and open sky send towards you.
  vec3 skyAir(vec3 dir) {
    vec3 d = normalize(vec3(dir.x, max(dir.y, 0.015), dir.z));
    vec3 L = skyLUT(d, uSunDirW, 0.0) * uSunE + skyLUT(d, uMoonDirW, 1.0) * uMoonE;
    L += uCityGlow * (exp(-d.y * 7.0) * 0.85 + 0.15);
    vec3 hd = normalize(vec3(dir.x, 0.35, dir.z));
    vec3 hor = skyLUT(hd, uSunDirW, 0.0) * uSunE + skyLUT(hd, uMoonDirW, 1.0) * uMoonE;
    L = mix(L, vec3(skyLuma(hor)) * vec3(0.93, 0.97, 1.03) * 0.55 + uCityGlow * 1.5, uOvercast * 0.9);
    return L;
  }
`;

export function skyAirUniforms(): Record<string, THREE.IUniform> {
  return {
    uSkyLUT: { value: null },
    uSunDirW: { value: new THREE.Vector3(0, 1, 0) },
    uMoonDirW: { value: new THREE.Vector3(0, -1, 0) },
    uSunE: { value: 1 },
    uMoonE: { value: 0 },
    uOvercast: { value: 0 },
    uCityGlow: { value: new THREE.Color() },
  };
}

export function setSkyAir(u: Record<string, THREE.IUniform>, a: AtmosState): void {
  u.uSkyLUT.value = a.lut;
  (u.uSunDirW.value as THREE.Vector3).copy(a.sunDir);
  (u.uMoonDirW.value as THREE.Vector3).copy(a.moonDir);
  u.uSunE.value = a.sunE;
  u.uMoonE.value = a.moonE;
  u.uOvercast.value = a.overcast;
  (u.uCityGlow.value as THREE.Color).copy(a.cityGlow);
}
