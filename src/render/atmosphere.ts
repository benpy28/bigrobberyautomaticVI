/**
 * Ultra: a physically based daylight sky (renderer-only).
 *
 * Single scattering through a spherical atmosphere (Rayleigh + Mie haze + ozone absorption) with a cheap
 * multiple-scattering term, ray-marched into a small "sky-view" table every frame: azimuth relative to
 * the light x elevation (dense at the horizon). The top half of the table is lit by the sun, the bottom
 * half by the moon. The sky dome, the sky reflection map and the aerial perspective (distance haze) in
 * the post chain all read the same table, so far buildings fade into exactly the sky behind them.
 *
 * Units: the table holds radiance per unit of light illuminance outside the atmosphere. The renderer
 * multiplies by SUN_E (sun) or MOON_E (moon); the sun light that falls on the city is SUN_E times the
 * transmittance down to the ground (`sunTransmittance`), so the sky and the sunlight always balance.
 */
import * as THREE from 'three';

/** Sun illuminance above the atmosphere, in scene light units. */
export const SUN_E = 4.4;
/** Moonlight above the atmosphere (artistic: ~1/20 of the sun, so the night is dark but readable). */
export const MOON_E = 0.2;
/** Camera height above sea level used by the sky model (m). */
const CAM_H = 60;

const RG = 6360e3;
const RT = 6460e3;
const BR = [5.802e-6, 13.558e-6, 33.1e-6];
const BM = 3.996e-6;
const BMA = 0.444e-6;
const BO = [0.65e-6, 1.881e-6, 0.085e-6];

export const LUT_W = 128;
export const LUT_H = 128; // two halves of 64: sun, moon

/** GLSL: the atmosphere model shared by the table pass. */
const ATMOS_GLSL = /* glsl */ `
  const float PI_A = 3.14159265;
  const float RG = 6360.0e3;
  const float RT = 6460.0e3;
  const vec3 BR = vec3(5.802e-6, 13.558e-6, 33.1e-6);
  const float BM = 3.996e-6;
  const float BMA = 0.444e-6;
  const vec3 BO = vec3(0.650e-6, 1.881e-6, 0.085e-6);
  uniform float uMie;
  uniform float uMS;

  vec2 raySphere(vec3 ro, vec3 rd, float r) {
    float b = dot(ro, rd);
    float c = dot(ro, ro) - r * r;
    float d = b * b - c;
    if (d < 0.0) return vec2(-1.0);
    d = sqrt(d);
    return vec2(-b - d, -b + d);
  }
  vec3 extinctionAt(float h, out vec3 scR, out float scM) {
    float dR = exp(-h / 8000.0);
    float dM = exp(-h / 1200.0);
    float dO = max(0.0, 1.0 - abs(h - 25000.0) / 15000.0);
    scR = BR * dR;
    scM = BM * uMie * dM;
    return scR + (BM + BMA) * uMie * dM + BO * dO;
  }
  vec3 transmittanceToLight(vec3 p, vec3 l) {
    // Soft planet shadow: the light fades over a fraction of a degree below the horizon.
    float r = length(p);
    float muHor = -sqrt(max(0.0, 1.0 - (RG * RG) / (r * r)));
    float mu = dot(p / r, l);
    float vis = smoothstep(muHor - 0.004, muHor + 0.002, mu);
    if (vis <= 0.0) return vec3(0.0);
    vec2 a = raySphere(p, l, RT);
    float len = max(a.y, 0.0);
    float ds = len / 10.0;
    vec3 od = vec3(0.0);
    vec3 r0; float m0;
    for (int i = 0; i < 10; i++) {
      vec3 q = p + l * (float(i) + 0.5) * ds;
      od += extinctionAt(length(q) - RG, r0, m0) * ds;
    }
    return exp(-od) * vis;
  }
  float phaseR(float mu) { return 3.0 / (16.0 * PI_A) * (1.0 + mu * mu); }
  float phaseM(float mu) {
    const float g = 0.78;
    float g2 = g * g;
    return 3.0 / (8.0 * PI_A) * ((1.0 - g2) * (1.0 + mu * mu)) / ((2.0 + g2) * pow(max(1.0 + g2 - 2.0 * g * mu, 1e-4), 1.5));
  }
  // Radiance towards the camera along v, per unit light illuminance from direction l.
  vec3 scatter(vec3 v, vec3 l, float camH) {
    vec3 ro = vec3(0.0, RG + camH, 0.0);
    vec2 a = raySphere(ro, v, RT);
    float tMax = a.y;
    vec2 g = raySphere(ro, v, RG);
    if (g.x > 0.0) tMax = g.x;
    tMax = min(tMax, 220e3);
    float mu = dot(v, l);
    float pR = phaseR(mu);
    float pM = phaseM(mu);
    vec3 L = vec3(0.0);
    vec3 T = vec3(1.0);
    float tPrev = 0.0;
    const int N = 28;
    for (int i = 0; i < N; i++) {
      float f = (float(i) + 1.0) / float(N);
      float t = tMax * f * f;
      float dt = t - tPrev;
      float tm = (t + tPrev) * 0.5;
      tPrev = t;
      vec3 p = ro + v * tm;
      float h = length(p) - RG;
      vec3 scR; float scM;
      vec3 ext = extinctionAt(h, scR, scM);
      vec3 Tl = transmittanceToLight(p, l);
      // Single scattering plus an isotropic multiple-scattering lift (bluer, brighter shade).
      // (Light scattered many times, and off the ground, comes back much whiter than the first bounce.)
      vec3 msR = mix(vec3(dot(scR, vec3(0.3333))), scR, 0.65);
      vec3 S = (scR * pR + scM * pM) * Tl + (msR + vec3(scM)) * Tl * uMS / (4.0 * PI_A);
      vec3 Ts = exp(-ext * dt);
      // Energy-conserving integration over the step.
      L += T * (S - S * Ts) / max(ext, vec3(1e-9));
      T *= Ts;
    }
    return L;
  }
`;

/** GLSL: reading the table (dome, post haze). Needs uSkyLUT, uSunDirW, uMoonDirW. */
export const SKY_SAMPLE_GLSL = /* glsl */ `
  uniform sampler2D uSkyLUT;
  uniform vec3 uSunDirW;
  uniform vec3 uMoonDirW;
  vec3 skyLUT(vec3 dir, vec3 l, float half0) {
    float e = asin(clamp(dir.y, -1.0, 1.0));
    float y = 0.5 + 0.5 * sign(e) * sqrt(abs(e) / 1.5707963);
    vec2 dh = dir.xz;
    vec2 lh = l.xz;
    float c = (dot(dh, dh) > 1e-8 && dot(lh, lh) > 1e-8) ? dot(normalize(dh), normalize(lh)) : 1.0;
    float x = acos(clamp(c, -1.0, 1.0)) / 3.14159265;
    // Each half is 64 rows: keep half a texel off the seam.
    y = clamp(y, 0.5 / 64.0, 1.0 - 0.5 / 64.0);
    return texture2D(uSkyLUT, vec2(x, (y + half0) * 0.5)).rgb;
  }
`;

const LUT_VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const LUT_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform vec3 uSun;
  uniform vec3 uMoon;
  ${ATMOS_GLSL}
  void main() {
    float half0 = step(0.5, vUv.y);
    float yl = vUv.y * 2.0 - half0;
    float s = yl * 2.0 - 1.0;
    float e = sign(s) * s * s * 1.5707963;
    float phi = vUv.x * 3.14159265;
    vec3 v = vec3(sin(phi) * cos(e), sin(e), cos(phi) * cos(e));
    vec3 ld = half0 > 0.5 ? uMoon : uSun;
    float el = asin(clamp(ld.y, -1.0, 1.0));
    vec3 l = vec3(0.0, sin(el), cos(el));
    // Twilight: single scattering misses most of the light that keeps the sky blue for half an hour
    // after sunset (ozone-filtered, scattered many times high up), so add it back with the sun just down.
    float tw = smoothstep(-0.21, -0.01, l.y) * (1.0 - smoothstep(-0.01, 0.08, l.y));
    float toward = max(v.z, 0.0);
    vec3 twi = vec3(0.32, 0.5, 1.0) * 0.006 * (1.0 - 0.4 * max(v.y, 0.0));
    twi += vec3(1.0, 0.42, 0.16) * 0.03 * pow(toward, 4.0) * exp(-max(v.y, 0.0) * 9.0) * smoothstep(-0.16, -0.02, l.y);
    vec3 sky = scatter(v, l, ${CAM_H.toFixed(1)}) + twi * tw;
    // x1.1: calibrates the single-scattering model up to the brightness of real clear skies.
    gl_FragColor = vec4(sky * 1.1, 1.0);
  }
`;

/** Renders the sky-view table on the GPU (cheap: 128x128 texels). */
export class SkyLUT {
  readonly target: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat: THREE.ShaderMaterial;
  private last = new THREE.Vector4(9, 9, 9, 9);

  constructor() {
    this.target = new THREE.WebGLRenderTarget(LUT_W, LUT_H, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });
    this.target.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.target.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uSun: { value: new THREE.Vector3(0, 1, 0) },
        uMoon: { value: new THREE.Vector3(0, -1, 0) },
        uMie: { value: 2.5 },
        uMS: { value: 2.2 },
      },
      vertexShader: LUT_VERT,
      fragmentShader: LUT_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** Re-render when the light or the haze changed noticeably. */
  update(renderer: THREE.WebGLRenderer, sun: THREE.Vector3, moon: THREE.Vector3, mie: number, ms = 2.2): void {
    const key = new THREE.Vector4(sun.y, moon.y, mie, ms);
    if (Math.abs(key.x - this.last.x) + Math.abs(key.y - this.last.y) + Math.abs(key.z - this.last.z) + Math.abs(key.w - this.last.w) < 0.0015) return;
    this.last.copy(key);
    this.mat.uniforms.uSun.value.copy(sun);
    this.mat.uniforms.uMoon.value.copy(moon);
    this.mat.uniforms.uMie.value = mie;
    this.mat.uniforms.uMS.value = ms;
    const prevTarget = renderer.getRenderTarget();
    const prevAuto = renderer.autoClear;
    const prevXR = renderer.xr.enabled;
    renderer.xr.enabled = false;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.cam);
    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = prevAuto;
    renderer.xr.enabled = prevXR;
  }
}

// ---- The same model on the CPU, for the colour of the sunlight that reaches the street.

function extinction(h: number, mie: number, out: number[]): void {
  const dR = Math.exp(-h / 8000);
  const dM = Math.exp(-h / 1200);
  const dO = Math.max(0, 1 - Math.abs(h - 25000) / 15000);
  for (let c = 0; c < 3; c++) out[c] = BR[c] * dR + (BM + BMA) * mie * dM + BO[c] * dO;
}

/**
 * Fraction of each colour channel of a light at elevation `sinElev` (sine) that reaches the ground
 * (linear sRGB-ish primaries). Zero when the light is below the horizon.
 */
export function sunTransmittance(sinElev: number, mie: number, out = new THREE.Color(), height = CAM_H): THREE.Color {
  const r0 = RG + height;
  const muHor = -Math.sqrt(Math.max(0, 1 - (RG * RG) / (r0 * r0)));
  const vis = THREE.MathUtils.smoothstep(sinElev, muHor - 0.004, muHor + 0.002);
  if (vis <= 0) return out.setRGB(0, 0, 0);
  const cosE = Math.sqrt(Math.max(0, 1 - sinElev * sinElev));
  // Ray from (0, r0, 0) along (cosE, sinE, 0) to the top of the atmosphere.
  const b = r0 * sinElev;
  const c = r0 * r0 - RT * RT;
  const len = -b + Math.sqrt(b * b - c);
  const n = 48;
  const od = [0, 0, 0];
  const e = [0, 0, 0];
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const f = (i + 1) / n;
    const t = len * f * f;
    const dt = t - prev;
    const tm = (t + prev) / 2;
    prev = t;
    const x = cosE * tm;
    const y = r0 + sinElev * tm;
    extinction(Math.hypot(x, y) - RG, mie, e);
    for (let k = 0; k < 3; k++) od[k] += e[k] * dt;
  }
  return out.setRGB(Math.exp(-od[0]) * vis, Math.exp(-od[1]) * vis, Math.exp(-od[2]) * vis);
}
