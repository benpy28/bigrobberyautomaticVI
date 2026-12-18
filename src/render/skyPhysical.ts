/**
 * Ultra: physically based sky, sun and moon (renderer-only).
 *
 * The dome reads the atmosphere table (`atmosphere.ts`) for the sky lit by the sun and by the moon, then
 * adds the sodium glow of the city on the haze, stars, a moon disc, a limb-darkened sun disc, overcast
 * and a drifting fbm cumulus layer lit through itself towards the sun. The sunlight is a cascaded-shadow
 * SunLight whose colour and strength follow the same atmosphere, so sky and light always agree.
 */
import * as THREE from 'three';
import { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import { MOON_E, SKY_SAMPLE_GLSL, SkyLUT, SUN_E, sunTransmittance } from './atmosphere';
import { DAY_LOOK, dayFactor, dayMix, NIGHT_LOOK } from './dayLook';

const DOME_FRAG = /* glsl */ `
  ${SKY_SAMPLE_GLSL}
  uniform float uSunE, uMoonE, uNight, uOvercast, uCover, uTime, uBake;
  uniform vec3 uSunT, uSunCloud, uMoonCloud, uCityGlow, uGround, uCityLit, uCityShade;
  varying vec3 vDir;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float hash13(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float a = 0.5;
    float s = 0.0;
    mat2 r = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 6; i++) {
      s += a * vnoise(p);
      p = r * p + 3.7;
      a *= 0.5;
    }
    return s;
  }
  float fbm3(vec2 p) {
    float a = 0.5;
    float s = 0.0;
    mat2 r = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 3; i++) {
      s += a * vnoise(p);
      p = r * p + 3.7;
      a *= 0.5;
    }
    return s / 0.875;
  }
  // Cumulus-like shapes: a billowy field warped by a slower one.
  float cloudDensity(vec2 p) {
    vec2 w = vec2(fbm3(p * 0.3 + 11.0), fbm3(p * 0.3 - 7.0)) - 0.5;
    float n = fbm(p + w * 1.3);
    float base = 1.0 - uCover;
    return smoothstep(base, base + 0.22, n) * (0.5 + 0.5 * smoothstep(base, base + 0.45, n));
  }
  float hg(float mu, float g) {
    float g2 = g * g;
    return (1.0 - g2) / pow(max(1.0 + g2 - 2.0 * g * mu, 1e-4), 1.5);
  }

  void main() {
    vec3 dir = normalize(vDir);
    vec3 L = skyLUT(dir, uSunDirW, 0.0) * uSunE + skyLUT(dir, uMoonDirW, 1.0) * uMoonE;
    float up = max(dir.y, 0.0);
    // Light pollution: the city's sodium glow scattered in the low haze.
    L += uCityGlow * (exp(-up * 7.0) * 0.85 + 0.15);

    // Stars (hidden by haze near the horizon, by moonlight and the city glow).
    if (uBake < 0.5 && uNight > 0.01 && dir.y > 0.0) {
      vec3 sd = dir * 300.0;
      vec3 cell = floor(sd);
      float h = hash13(cell);
      if (h > 0.9965) {
        vec3 c = cell + 0.5 + (vec3(hash13(cell + 1.7), hash13(cell + 4.1), hash13(cell + 9.3)) - 0.5) * 0.6;
        float d = length(sd - c);
        float mag = pow(hash13(cell + 2.3), 6.0);
        float tw = 0.75 + 0.25 * sin(uTime * (2.0 + h * 40.0) + h * 100.0);
        vec3 tint = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.85, 0.7), hash13(cell + 5.5));
        L += tint * smoothstep(0.55, 0.0, d) * (0.004 + mag * 0.12) * tw * uNight * smoothstep(0.02, 0.3, dir.y);
      }
    }
    // The moon: a lit disc with darker seas.
    float md = dot(dir, uMoonDirW);
    if (uBake < 0.5 && uNight > 0.01 && md > 0.9997) {
      vec3 mx = normalize(cross(uMoonDirW, vec3(0.0, 1.0, 0.0)));
      vec3 my = cross(mx, uMoonDirW);
      vec2 q = vec2(dot(dir, mx), dot(dir, my)) / 0.0105;
      float r = length(q);
      float seas = fbm(q * 2.2 + 4.0);
      float disc = smoothstep(1.0, 0.94, r);
      vec3 moonL = vec3(0.95, 0.93, 0.88) * (0.6 + 0.4 * smoothstep(0.42, 0.6, seas)) * (1.0 - 0.25 * r * r);
      L = mix(L, L * 0.3 + moonL * 0.5, disc * uNight * (1.0 - uOvercast));
    }
    // The sun disc, limb-darkened (not in the reflection map: the sun light does that).
    float sd2 = dot(dir, uSunDirW);
    if (uBake < 0.5 && sd2 > 0.9997) {
      float r = sqrt(max(0.0, 2.0 * (1.0 - sd2))) / 0.0075;
      float rr = min(r, 1.0);
      float limb = 1.0 - 0.55 * (1.0 - sqrt(1.0 - rr * rr));
      L += uSunT * uSunE * 1500.0 * smoothstep(1.0, 0.85, r) * limb * (1.0 - uOvercast * 0.985);
    }

    // Grey overcast: the cloud deck flattens the sky towards one luminance.
    vec3 hd = normalize(vec3(dir.x, 0.35, dir.z));
    vec3 hor = skyLUT(hd, uSunDirW, 0.0) * uSunE + skyLUT(hd, uMoonDirW, 1.0) * uMoonE;
    float lum = dot(hor, vec3(0.2126, 0.7152, 0.0722));
    L = mix(L, vec3(lum) * vec3(0.93, 0.97, 1.03) * (0.5 + 0.3 * up) + uCityGlow * 1.5, uOvercast * 0.9);

    // Cloud layer at ~1.8 km.
    if (dir.y > 0.004) {
      float t = 1750.0 / dir.y;
      vec2 p = dir.xz * t / 2600.0 + vec2(uTime * 0.0035, uTime * 0.0012);
      float d = cloudDensity(p);
      if (d > 0.002) {
        vec2 sdir = uSunDirW.xz;
        sdir = dot(sdir, sdir) > 1e-6 ? normalize(sdir) : vec2(1.0, 0.0);
        float s1 = cloudDensity(p + sdir * 0.05);
        float s2 = cloudDensity(p + sdir * 0.16);
        float od = d * 1.2 + s1 * 1.0 + s2 * 0.8 + uOvercast * 2.2;
        // Beer's law with a multiple-scattering floor: thick cloud stays bright white, not black.
        float beer = max(exp(-od * 0.9), 0.55 * exp(-od * 0.15));
        float powder = 1.0 - exp(-d * 5.0);
        float mu = dot(dir, uSunDirW);
        float phase = mix(mix(hg(mu, 0.6), hg(mu, -0.15), 0.4), 1.0, 0.45);
        vec3 zen = skyLUT(vec3(0.0, 1.0, 0.0), uSunDirW, 0.0) * uSunE + skyLUT(vec3(0.0, 1.0, 0.0), uMoonDirW, 1.0) * uMoonE;
        vec3 amb = zen * 3.14159 * (1.1 - d * 0.4) * (1.0 - uOvercast * 0.4) + uCityGlow * 8.0;
        vec3 sunLit = uSunCloud * beer * (0.4 + 0.6 * powder) * phase;
        float mmu = dot(dir, uMoonDirW);
        vec3 moonLit = uMoonCloud * beer * (0.4 + 0.6 * powder) * mix(hg(mmu, 0.6), 1.0, 0.4);
        vec3 cl = (sunLit * 1.5 + moonLit * 1.5 + amb) * 0.9 / 3.14159;
        // Far clouds sink into the haze along the horizon.
        float far = 1.0 - exp(-t / 14000.0);
        cl = mix(cl, L, far * 0.85);
        float a = d * smoothstep(0.004, 0.07, dir.y);
        L = mix(L, cl, clamp(a, 0.0, 1.0));
      }
    }

    // Below the horizon. In view: past the edge of the world there is only haze, so it stays the colour
    // of the horizon. In the reflection map: the ground and sea, lit, giving a little bounce light.
    float below = smoothstep(0.0, -0.06, dir.y);
    if (uBake > 0.5) {
      // In the reflection map only: the city round the horizon. Seen from a street, the low band of
      // the sky is buildings; the faces turned to the sun glow warm (more so higher up, where low sun
      // clears the rooftops), the others sit in shade. This gives shaded streets a directional, warm
      // bounce from the sunlit side and keeps the cool sky fill from overhead, and windows and paint
      // reflect a lit city rather than open sky.
      vec2 dh = length(dir.xz) > 1e-4 ? normalize(dir.xz) : vec2(1.0, 0.0);
      float lambert = max(0.0, -dot(dh, uSunDirW.xz));
      float e = max(dir.y, 0.0);
      float litFrac = mix(0.15, 0.85, smoothstep(0.0, 0.3, e));
      vec3 city = uCityShade + uCityLit * lambert * litFrac;
      float cover = 0.6 * (1.0 - smoothstep(0.0, 0.45, e)) * smoothstep(-0.08, 0.0, dir.y);
      L = mix(L, city, cover);
      L = mix(L, uGround + L * 0.3, below);
    }
    else {
      vec3 hz = normalize(vec3(dir.x, 0.012, dir.z));
      vec3 Lh = skyLUT(hz, uSunDirW, 0.0) * uSunE + skyLUT(hz, uMoonDirW, 1.0) * uMoonE + uCityGlow;
      Lh = mix(Lh, vec3(dot(Lh, vec3(0.2126, 0.7152, 0.0722))) * 0.6 + uCityGlow * 1.5, uOvercast * 0.9);
      L = mix(L, Lh, smoothstep(0.0, -0.02, dir.y));
    }
    gl_FragColor = vec4(max(L, 0.0), 1.0);
  }
`;

/** What the post chain needs to draw aerial perspective that matches the sky. */
export interface AtmosState {
  lut: THREE.Texture;
  sunDir: THREE.Vector3;
  moonDir: THREE.Vector3;
  sunE: number;
  moonE: number;
  cityGlow: THREE.Color;
  overcast: number;
  /** Haze extinction at street level (1/m) and its scale height (m). */
  density: number;
  height: number;
  /** Rough scene luminance from the light alone: the auto-exposure stays near it. */
  keyLum: number;
  /** 0..1 extra murk in the air (mist, fog, rain). */
  haze: number;
  /** Radiance of the lit ground below the horizon in the reflection map (bounce from below). */
  ground: THREE.Color;
  /** 0..1 how much of the clear-day look applies (dayLook.ts). */
  day: number;
}

export class PhysicalSky {
  readonly dome: THREE.Mesh;
  readonly sun = new SunLight(0xffffff, 1);
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x303030, 0);
  readonly lut = new SkyLUT();
  readonly uniforms = {
    uSkyLUT: { value: this.lut.target.texture as THREE.Texture },
    uSunDirW: { value: new THREE.Vector3(0, 1, 0) },
    uMoonDirW: { value: new THREE.Vector3(0, -1, 0) },
    uSunE: { value: SUN_E },
    uMoonE: { value: 0 },
    uNight: { value: 0 },
    uOvercast: { value: 0 },
    uCover: { value: 0.4 },
    uTime: { value: 0 },
    uBake: { value: 0 },
    uSunT: { value: new THREE.Color() },
    uSunCloud: { value: new THREE.Color() },
    uMoonCloud: { value: new THREE.Color() },
    uCityGlow: { value: new THREE.Color() },
    uGround: { value: new THREE.Color() },
    uCityLit: { value: new THREE.Color() },
    uCityShade: { value: new THREE.Color() },
    /** Same as uSunDirW (the renderer reads this name on both skies). */
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  };
  night = 0;
  readonly atmos: AtmosState;
  private mie = 2.5;
  private ms = 2.2;
  private tmpC = new THREE.Color();
  private cloudC = new THREE.Color();
  private moonC = new THREE.Color();

  constructor(scene: THREE.Scene) {
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: DOME_FRAG,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1050, 48, 24), mat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1000;
    scene.add(this.dome);
    this.sun.castShadow = true;
    scene.add(this.sun);
    scene.add(this.hemi);
    this.atmos = {
      lut: this.lut.target.texture,
      sunDir: this.uniforms.uSunDirW.value,
      moonDir: this.uniforms.uMoonDirW.value,
      sunE: SUN_E,
      moonE: 0,
      cityGlow: this.uniforms.uCityGlow.value,
      overcast: 0,
      density: 1 / 2600,
      height: 160,
      keyLum: 0.3,
      haze: 0,
      ground: this.uniforms.uGround.value,
      day: 0,
    };
  }

  /** Re-render the sky table if the light moved (call before drawing the frame). */
  prepare(renderer: THREE.WebGLRenderer): void {
    this.lut.update(renderer, this.uniforms.uSunDirW.value, this.uniforms.uMoonDirW.value, this.mie, this.ms);
  }

  /**
   * t in [0,1): time of day. overcast 0..1 (cloud deck). haze 0..1: extra murk in the air (morning
   * mist, fog banks, rain). rain 0..1. elapsed: seconds, for drifting clouds and twinkling stars.
   */
  update(t: number, focus: THREE.Vector3, overcast: number, haze: number, rain: number, elapsed: number): void {
    const u = this.uniforms;
    const ang = (t - 0.25) * Math.PI * 2; // 0 at sunrise
    const elev = Math.sin(ang);
    const dir = new THREE.Vector3(Math.cos(ang) * 0.8, elev, 0.45).normalize();
    this.night = Math.min(1, Math.max(0, -elev * 3 + 0.35));
    const moon = dir.clone().negate().setY(Math.max(0.35, -dir.y)).normalize();
    u.uSunDirW.value.copy(dir);
    u.uSunDir.value.copy(dir);
    u.uMoonDirW.value.copy(moon);
    // The clear-day look (dayLook.ts): 0 from dusk to dawn and under cloud, fog or rain.
    const day = dayFactor(dir.y, Math.max(overcast, haze));
    const L = DAY_LOOK;
    // Hazier air in the morning, in fog and in the rain.
    this.mie = dayMix(NIGHT_LOOK.mieDay, L.mieDay, day) + haze * 4;
    this.ms = dayMix(L.msNight, L.msDay, day);
    const night = this.night;
    const moonE = MOON_E * THREE.MathUtils.smoothstep(night, 0.3, 0.9);
    u.uMoonE.value = moonE;
    u.uNight.value = night;
    u.uOvercast.value = overcast;
    u.uCover.value = Math.min(0.98, 0.47 + overcast * 0.55 + haze * 0.05);
    u.uTime.value = elapsed % 20000;

    const sunT = sunTransmittance(dir.y, this.mie, this.tmpC);
    u.uSunT.value.copy(sunT);
    // Clouds 1.8 km up still catch the sun for a while after it has set in the street.
    u.uSunCloud.value.copy(sunTransmittance(dir.y, this.mie, this.cloudC, 1800)).multiplyScalar(SUN_E);
    const moonT = sunTransmittance(moon.y, this.mie, this.moonC);
    u.uMoonCloud.value.copy(moonT).multiplyScalar(moonE);
    // Sodium-orange city glow on the haze and under the clouds; much stronger when overcast.
    u.uCityGlow.value.setRGB(1.0, 0.58, 0.3).multiplyScalar(0.0011 * night * (1 + overcast * 2.2 + haze));

    const cloudDim = 1 - overcast * 0.88;
    const sunCol = sunT.clone().multiplyScalar(SUN_E * cloudDim * dayMix(1, L.sunDay, day));
    const warm = dayMix(0, L.sunWarmDay, day);
    sunCol.r *= 1 + warm;
    sunCol.b *= 1 - warm;
    // Moonlight reads cool to the eye.
    const moonCol = moonT.clone().multiply(new THREE.Color(0.62, 0.76, 1.0)).multiplyScalar(moonE * 1.3 * (1 - overcast * 0.8));
    const sunUp = dir.y > -0.03;
    this.sun.position.copy(sunUp ? dir : moon);
    this.sun.color.copy(sunUp ? sunCol : moonCol);
    this.sun.intensity = 1;

    // Rough sky irradiance (how the table behaves) for the fill light and the exposure anchor.
    const s = Math.max(0, dir.y);
    const skyIrr =
      SUN_E * (0.2 * Math.pow(s, 0.85) + 0.022 * THREE.MathUtils.smoothstep(dir.y, -0.18, 0.06)) * (1 - overcast * 0.55) * dayMix(1, L.skyDay, day) +
      moonE * 0.25;
    const direct = sunUp ? Math.max(0, dir.y) * (sunCol.r + sunCol.g * 2 + sunCol.b) / 4 : moonCol.g * moon.y;
    // A small, neutral fill only: the sky reflection map does the real sky light.
    this.hemi.color.setRGB(0.55, 0.68, 1.0);
    this.hemi.groundColor.setRGB(0.35, 0.32, 0.28);
    this.hemi.intensity = skyIrr * 0.03 + 0.002;
    // The ground and sea below the horizon in the reflection map: a little bounce light from below.
    u.uGround.value.setRGB(0.42, 0.34, 0.26).multiplyScalar(((direct * 0.7 + skyIrr) * 0.55) / Math.PI);
    u.uGround.value.add(this.tmpC.copy(u.uCityGlow.value).multiplyScalar(0.5));
    // Facades in the reflection map's horizon band: lit by the sun (Lambert in the shader) or by the sky.
    u.uCityLit.value.copy(sunUp ? sunCol : moonCol).multiply(this.tmpC.setRGB(0.46, 0.38, 0.3)).multiplyScalar(1 / Math.PI);
    u.uCityShade.value.setRGB(0.3, 0.29, 0.28).multiplyScalar((skyIrr * 0.5) / Math.PI);
    u.uCityShade.value.add(this.tmpC.copy(u.uCityGlow.value).multiplyScalar(1.5));

    const a = this.atmos;
    a.moonE = moonE;
    a.overcast = overcast;
    a.haze = haze;
    a.day = day;
    a.density = (1 / 2600) * (dayMix(1, L.hazeDay, day) + haze * 10 + rain * 4);
    a.height = 140 + haze * 80;
    a.keyLum = Math.max(0.004, (0.2 / Math.PI) * (direct * 0.75 + skyIrr));
    this.dome.position.copy(focus);
  }
}
