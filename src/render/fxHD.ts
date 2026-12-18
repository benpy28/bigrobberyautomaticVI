/**
 * Ultra effects (render-only; reads the simulation, never writes it; Math.random is fine here).
 *
 * Everything is procedural: one tileable noise texture baked at start-up drives every particle.
 *  - Three instanced particle layers, each one draw call, simulated on the CPU:
 *      smoke  lit soft volumes (sun with wrap + forward scattering, sky from above, ground bounce from
 *             below, nearby point lights), eroded by noise, self-shadowed by thickness, fading softly
 *             into the ground and in front of the camera, sorted back to front. A "heat" value makes a
 *             particle glow with a black-body colour (white-hot -> orange -> dull red -> soot), so the
 *             fireball is the same particles as the soot it turns into.
 *      fire   additive flame tongues (noise scrolling up through a tapering body) and velocity-stretched
 *             sparks and embers.
 *      drops  lit water: rain splashes, droplets bouncing off car roofs, tyre spray.
 *  - Explosions: white-hot core, licking flames, fireball cooling to soot, a condensation shell and a
 *    ground shock ring, a dust ring along the ground, debris chunks (some burning) and sparks with
 *    gravity that bounce, a flash light, a lingering smoke column drifting with the wind, a scorch mark.
 *  - Burning cars: flames from the engine bay spreading over the car, embers, thick smoke and a flickering
 *    light; wrecks burn out and smoulder. Damaged engines smoke, white steam turning black with damage.
 *  - Skid marks as soft-edged trails that fade; tyre smoke on drifts and burnouts.
 *  - Rain: GPU-animated streaks (lit by the street lamps and the sky), splashes on the ground and on cars,
 *    mist in heavy rain, low fog banks, spray behind cars on wet roads.
 */
import { rainFloor } from './rainFloor';
import { COVER_CELL, COVER_N, RainCover } from './rainCover';
import { ROOF_DECK } from '../world/roofs';
import * as THREE from 'three';
import { sinkPose } from './boatSink';
import type { SinkPose, SinkTracker } from './boatSink';
import { forward, right } from '../core/math';
import type { Simulation } from '../game/simulation';
import type { VehicleState } from '../vehicle/vehicle';

const MAX_LIGHTS = 8;
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

/** A tileable fbm value-noise texture: four channels at different scales. */
function noiseTexture(): THREE.DataTexture {
  const N = 128;
  const data = new Uint8Array(N * N * 4);
  const chan = new Float32Array(N * N);
  const bases = [4, 8, 2, 16];
  for (let c = 0; c < 4; c++) {
    chan.fill(0);
    let amp = 1;
    for (let o = 0; o < 4; o++) {
      const P = bases[c] << o;
      const g = new Float32Array(P * P);
      for (let i = 0; i < g.length; i++) g[i] = Math.random();
      for (let y = 0; y < N; y++) {
        const fy = (y / N) * P;
        const y0 = Math.floor(fy);
        const ty = fy - y0;
        const v = ty * ty * (3 - 2 * ty);
        for (let x = 0; x < N; x++) {
          const fx = (x / N) * P;
          const x0 = Math.floor(fx);
          const tx = fx - x0;
          const u = tx * tx * (3 - 2 * tx);
          const a = g[(y0 % P) * P + (x0 % P)];
          const b = g[(y0 % P) * P + ((x0 + 1) % P)];
          const cc = g[((y0 + 1) % P) * P + (x0 % P)];
          const d = g[((y0 + 1) % P) * P + ((x0 + 1) % P)];
          chan[y * N + x] += amp * (a + (b - a) * u + (cc - a) * v + (a - b - cc + d) * u * v);
        }
      }
      amp *= 0.5;
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of chan) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    for (let i = 0; i < N * N; i++) data[i * 4 + c] = Math.round(((chan[i] - lo) / (hi - lo)) * 255);
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Lighting and time shared by every effect shader (the same value objects in each material). */
const U = {
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Color() },
  uSkyCol: { value: new THREE.Color() },
  uGndCol: { value: new THREE.Color() },
  uLightPos: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4()) },
  uLightCol: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Color()) },
  uTime: { value: 0 },
  uNoise: { value: null as THREE.Texture | null },
  /** Emission of white-hot fire (scene radiance units, before exposure). */
  uFireK: { value: 4 },
  /** Size of a pixel at 1 m (radians): streaks never get thinner than a pixel. */
  uPix: { value: 0.002 },
};

const COMMON = /* glsl */ `
uniform vec3 uSunDir, uSunCol, uSkyCol, uGndCol;
uniform vec4 uLightPos[${MAX_LIGHTS}];
uniform vec3 uLightCol[${MAX_LIGHTS}];
uniform float uTime, uFireK, uPix;
uniform sampler2D uNoise;
// Glowing soot / flame colour by temperature t (0 cold .. 1 white-hot), unit brightness at t = 1.
vec3 blackbody(float t) {
  t = clamp(t, 0.0, 1.2);
  return vec3(1.0, pow(t, 1.6) * 0.9, pow(t, 4.0) * 0.75) * (t * t);
}
// Point lights near the camera (street lamps, the explosion flash, fires) on a soft sphere of normal n.
vec3 pointLights(vec3 p, vec3 n, float wrapK) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    float range = uLightPos[i].w;
    if (range <= 0.0) continue;
    vec3 L = uLightPos[i].xyz - p;
    float d2 = dot(L, L);
    float win = clamp(1.0 - d2 / (range * range), 0.0, 1.0);
    float l = mix(1.0, clamp(dot(n, L * inversesqrt(d2 + 1e-4)) * 0.5 + 0.5, 0.0, 1.0), wrapK);
    acc += uLightCol[i] * (l * win * win / (d2 + 4.0));
  }
  return acc;
}
`;

const PARTICLE_VERT = /* glsl */ `
attribute vec4 iA; // position, size
attribute vec4 iB; // rotation, age 0..1, alpha, seed
attribute vec4 iC; // albedo rgb, heat
attribute vec4 iD; // velocity, ground height (smoke) or streak time (stretched)
varying vec2 vUv;
varying vec4 vB;
varying vec4 vC;
varying vec3 vWorld;
varying float vGround;
varying float vSize;
varying float vViewZ;
varying float vCov;
uniform float uPix;
void main() {
  vUv = position.xy * 2.0;
  vCov = 1.0;
  vB = iB;
  vC = iC;
  vSize = iA.w;
  vGround = iD.w;
  vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec2 off;
#ifdef STRETCH
  // A streak from where the particle was a moment ago to where it is now (motion blur).
  vec3 vv = (viewMatrix * vec4(iD.xyz, 0.0)).xyz;
  float L = length(vv.xy);
  vec2 dir = L > 1e-4 ? vv.xy / L : vec2(0.0, 1.0);
  float w0 = iA.w * 2.0;
  float w = max(w0, -(viewMatrix * vec4(iA.xyz, 1.0)).z * uPix * 1.2);
  vCov = w0 / w;
  float len = max(w, L * iD.w);
  off = vec2(-dir.y, dir.x) * position.x * w + dir * (position.y - 0.5) * len;
#else
  float c = cos(iB.x), s = sin(iB.x);
  off = mat2(c, s, -s, c) * position.xy * iA.w;
#endif
  vec3 wp = iA.xyz + camR * off.x + camU * off.y;
  vWorld = wp;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const SMOKE_FRAG = /* glsl */ `
${COMMON}
varying vec2 vUv;
varying vec4 vB;
varying vec4 vC;
varying vec3 vWorld;
varying float vGround;
varying float vSize;
varying float vViewZ;
varying float vCov;
void main() {
  vec2 uv = vUv;
  float r2 = dot(uv, uv);
  if (r2 > 1.0) discard;
  float age = vB.y;
  float seed = vB.w;
  vec4 n1 = texture2D(uNoise, uv * 0.3 + vec2(seed * 7.13, seed * 3.71) + vec2(0.0, -age * 0.12));
  vec4 n2 = texture2D(uNoise, uv * 0.62 + vec2(seed * 1.9, seed * 5.3) + age * vec2(0.05, 0.09));
  vec4 n3 = texture2D(uNoise, uv * 1.3 + vec2(seed * 3.3, seed * 9.1) - age * vec2(0.04, 0.11));
  float n = n1.r * 0.55 + n2.g * 0.3 + n3.a * 0.15;
  // Billows: a round body eaten away by noise, wispier as it ages.
  float shape = 1.0 - r2;
  float erode = mix(0.8, 1.5, age);
  float dens = clamp(shape * 2.2 - (1.0 - n) * erode - 0.1, 0.0, 1.0);
  dens = dens * dens * (3.0 - 2.0 * dens);
  float fade = smoothstep(0.0, 0.05, age) * (1.0 - smoothstep(0.4, 1.0, age));
  float a = dens * vB.z * fade;
  // Soft against the ground (and its own billows) and in front of the camera.
  a *= clamp((vWorld.y - vGround) / max(0.3 * vSize, 0.15), 0.0, 1.0);
  a *= smoothstep(0.4, 2.5, vViewZ);
  if (a < 0.002) discard;
  // A soft sphere normal, bent by the noise so the billows catch the light.
  vec2 bump = vec2(n2.g - n1.r, n1.a - n2.b) * 0.9;
  vec3 nV = normalize(vec3(uv * 0.85 + bump, sqrt(max(1.0 - r2, 0.0)) + 0.3));
  vec3 N = normalize((vec4(nV, 0.0) * viewMatrix).xyz);
  vec3 V = normalize(vWorld - cameraPosition);
  float thick = clamp(dens * vSize * 0.22, 0.0, 1.0);
  float wrap = clamp((dot(N, uSunDir) + 0.45) / 1.45, 0.0, 1.0);
  float shadow = mix(1.0, 0.28, thick);
  // Thin edges glow when you look towards the sun through them (forward scattering).
  float cosT = dot(V, uSunDir);
  float hg = 0.75 * 0.0796 * (1.0 - 0.36) / pow(1.36 - 1.2 * cosT, 1.5);
  float fwd = hg * (1.0 - dens) * 2.0;
  vec3 alb = vC.rgb;
  vec3 amb = mix(uGndCol, uSkyCol, clamp(N.y * 0.6 + 0.5, 0.0, 1.0)) * mix(1.0, 0.55, thick);
  // Lights inside a thick cloud only reach its skin.
  vec3 col = alb * (uSunCol * (wrap * shadow + fwd) * 0.3183 + amb + pointLights(vWorld, N, 0.8) * (0.3183 * mix(1.0, 0.3, thick)));
  // Heat: the hot core glows; soot round it stays dark.
  // Hot tongues and cooler patches: the noise sets the temperature, soot on the rim hides the glow.
  float h = vC.a * (0.4 + 0.6 * (1.0 - r2)) * mix(0.35, 1.3, pow(n, 1.6));
  col += blackbody(h) * uFireK * (0.35 + 0.65 * dens);
  gl_FragColor = vec4(min(col, vec3(40.0)), a);
}
`;

const FIRE_FRAG = /* glsl */ `
${COMMON}
varying vec2 vUv;
varying vec4 vB;
varying vec4 vC;
varying vec3 vWorld;
varying float vGround;
varying float vSize;
varying float vViewZ;
varying float vCov;
void main() {
  vec2 uv = vUv;
  float age = vB.y;
  float seed = vB.w;
  float fade = smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(0.55, 1.0, age));
#ifdef STRETCH
  float a = pow(max(1.0 - abs(uv.x), 0.0), 2.0) * (1.0 - smoothstep(0.4, 1.0, abs(uv.y)));
  vec3 col = blackbody(vC.a * (1.0 - age * 0.5)) * uFireK * 1.4 * a * vB.z * fade * vCov;
#else
  float r2 = dot(uv, uv);
  if (r2 > 1.0) discard;
  // A flame tongue: wide at the base, tapering up, torn by noise rising through it.
  vec4 n1 = texture2D(uNoise, vec2(uv.x * 0.32 + seed * 5.1, uv.y * 0.22 - uTime * 0.85 - seed * 3.0));
  vec4 n2 = texture2D(uNoise, vec2(uv.x * 0.7 - seed * 2.3, uv.y * 0.5 - uTime * 1.9 + seed));
  float n = n1.r * 0.6 + n2.a * 0.4;
  float up = uv.y * 0.5 + 0.5;
  float width = mix(1.0, 0.25, up);
  float w = abs(uv.x + (n2.g - 0.5) * 0.5 * up) / width;
  float body = (1.0 - smoothstep(0.35, 1.0, w)) * (1.0 - smoothstep(0.55, 1.0, r2));
  float flame = clamp(body * 1.6 - (1.0 - n) * (0.55 + up * 0.9), 0.0, 1.0);
  float t = vC.a * (0.55 + 0.55 * flame) * (1.0 - age * 0.35);
  vec3 col = blackbody(t) * uFireK * flame * vB.z * fade;
#endif
  col *= smoothstep(0.2, 1.5, vViewZ);
  gl_FragColor = vec4(min(col, vec3(40.0)), 1.0);
}
`;

const DROP_FRAG = /* glsl */ `
${COMMON}
varying vec2 vUv;
varying vec4 vB;
varying vec4 vC;
varying vec3 vWorld;
varying float vGround;
varying float vSize;
varying float vViewZ;
varying float vCov;
void main() {
  vec2 uv = vUv;
  float age = vB.y;
  float a = (1.0 - smoothstep(0.2, 1.0, abs(uv.x))) * (1.0 - smoothstep(0.5, 1.0, abs(uv.y)));
  a *= vB.z * vCov * (1.0 - smoothstep(0.6, 1.0, age)) * smoothstep(0.2, 1.0, vViewZ);
  if (a < 0.003) discard;
  vec3 V = normalize(vWorld - cameraPosition);
  vec3 col = vC.rgb * (uSkyCol * 1.5 + uSunCol * 0.03 * (1.0 + 6.0 * pow(max(dot(V, uSunDir), 0.0), 8.0)));
  col += vC.rgb * pointLights(vWorld, -V, 0.0) * 0.5;
  gl_FragColor = vec4(min(col, vec3(20.0)), a);
}
`;

interface Spawn {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  life: number;
  s0: number;
  s1?: number;
  alpha?: number;
  heat?: number;
  cool?: number;
  /** Velocity relaxes towards the wind at this rate (1/s). */
  drag?: number;
  /** Upward acceleration (m/s^2); negative for things that fall. */
  buoy?: number;
  gy?: number;
  r?: number;
  g?: number;
  b?: number;
  /** Streak length in seconds of motion (stretched layers). */
  stretch?: number;
  /** How much the wind carries it (0..1). */
  wind?: number;
  /** Seconds before it appears. */
  delay?: number;
  spin?: number;
  rot?: number;
}

/** Per-particle floats. */
const F = 24;

/** One instanced draw of CPU-simulated particles. */
class Layer {
  readonly mesh: THREE.Mesh;
  private d: Float32Array;
  n = 0;
  private iA: THREE.InstancedBufferAttribute;
  private iB: THREE.InstancedBufferAttribute;
  private iC: THREE.InstancedBufferAttribute;
  private iD: THREE.InstancedBufferAttribute;
  private geo: THREE.InstancedBufferGeometry;
  private depth: Float32Array;
  private order: number[] = [];

  constructor(readonly cap: number, frag: string, opts: { additive?: boolean; stretch?: boolean; sorted?: boolean; order: number }) {
    this.d = new Float32Array(cap * F);
    this.depth = new Float32Array(cap);
    this.sorted = !!opts.sorted;
    this.streaks = !!opts.stretch;
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geo.index = quad.index;
    geo.setAttribute('position', quad.getAttribute('position'));
    const mk = (): THREE.InstancedBufferAttribute => new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.iA = mk();
    this.iB = mk();
    this.iC = mk();
    this.iD = mk();
    geo.setAttribute('iA', this.iA);
    geo.setAttribute('iB', this.iB);
    geo.setAttribute('iC', this.iC);
    geo.setAttribute('iD', this.iD);
    geo.instanceCount = 0;
    this.geo = geo;
    const mat = new THREE.ShaderMaterial({
      uniforms: U,
      vertexShader: PARTICLE_VERT,
      fragmentShader: frag,
      defines: opts.stretch ? { STRETCH: '' } : {},
      transparent: true,
      depthWrite: false,
      blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      fog: false,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = opts.order;
  }
  private readonly sorted: boolean;
  private readonly streaks: boolean;

  get free(): number {
    return this.cap - this.n;
  }

  add(s: Spawn): void {
    if (this.n >= this.cap) return;
    const d = this.d;
    const o = this.n++ * F;
    d[o] = s.x;
    d[o + 1] = s.y;
    d[o + 2] = s.z;
    d[o + 3] = s.vx ?? 0;
    d[o + 4] = s.vy ?? 0;
    d[o + 5] = s.vz ?? 0;
    d[o + 6] = -(s.delay ?? 0);
    d[o + 7] = s.life;
    d[o + 8] = s.s0;
    d[o + 9] = s.s1 ?? s.s0;
    d[o + 10] = s.rot ?? Math.random() * 6.283;
    d[o + 11] = s.spin ?? rnd(-0.5, 0.5);
    d[o + 12] = Math.random();
    d[o + 13] = s.heat ?? 0;
    d[o + 14] = s.cool ?? 0;
    d[o + 15] = s.alpha ?? 1;
    d[o + 16] = s.drag ?? 1;
    d[o + 17] = s.buoy ?? 0;
    d[o + 18] = s.gy ?? -1e4;
    d[o + 19] = s.r ?? 0.5;
    d[o + 20] = s.g ?? s.r ?? 0.5;
    d[o + 21] = s.b ?? s.r ?? 0.5;
    d[o + 22] = s.stretch ?? 0.03;
    d[o + 23] = s.wind ?? 1;
  }

  step(dt: number, wind: THREE.Vector3): void {
    const d = this.d;
    for (let i = 0; i < this.n; i++) {
      const o = i * F;
      d[o + 6] += dt;
      if (d[o + 6] >= d[o + 7]) {
        // Swap-remove.
        this.n--;
        if (i !== this.n) d.copyWithin(o, this.n * F, this.n * F + F);
        i--;
        continue;
      }
      if (d[o + 6] < 0) continue;
      const drag = d[o + 16];
      const wk = d[o + 23];
      const k = Math.min(1, drag * dt);
      d[o + 3] += (wind.x * wk - d[o + 3]) * k;
      d[o + 5] += (wind.z * wk - d[o + 5]) * k;
      d[o + 4] += d[o + 17] * dt - d[o + 4] * k;
      d[o] += d[o + 3] * dt;
      d[o + 1] += d[o + 4] * dt;
      d[o + 2] += d[o + 5] * dt;
      const gy = d[o + 18];
      if (d[o + 17] < 0 && d[o + 1] < gy) {
        // Falling things bounce off the ground and skid to a stop.
        d[o + 1] = gy;
        d[o + 4] = Math.abs(d[o + 4]) * 0.3;
        d[o + 3] *= 0.5;
        d[o + 5] *= 0.5;
      } else if (d[o + 1] < gy + 0.05) d[o + 1] = gy + 0.05;
      d[o + 13] = Math.max(0, d[o + 13] - d[o + 14] * dt);
      d[o + 10] += d[o + 11] * dt;
    }
  }

  pack(cam: THREE.Vector3, fwd: THREE.Vector3): void {
    const d = this.d;
    const order = this.order;
    order.length = 0;
    for (let i = 0; i < this.n; i++) {
      const o = i * F;
      if (d[o + 6] < 0) continue;
      order.push(i);
      if (this.sorted) this.depth[i] = (d[o] - cam.x) * fwd.x + (d[o + 1] - cam.y) * fwd.y + (d[o + 2] - cam.z) * fwd.z;
    }
    if (this.sorted) {
      const depth = this.depth;
      order.sort((a, b) => depth[b] - depth[a]);
    }
    const A = this.iA.array as Float32Array;
    const B = this.iB.array as Float32Array;
    const C = this.iC.array as Float32Array;
    const D = this.iD.array as Float32Array;
    for (let j = 0; j < order.length; j++) {
      const o = order[j] * F;
      const q = j * 4;
      const f = d[o + 6] / d[o + 7];
      const grow = 1 - Math.pow(1 - f, 2.6);
      A[q] = d[o];
      A[q + 1] = d[o + 1];
      A[q + 2] = d[o + 2];
      A[q + 3] = d[o + 8] + (d[o + 9] - d[o + 8]) * grow;
      B[q] = d[o + 10];
      B[q + 1] = f;
      B[q + 2] = d[o + 15];
      B[q + 3] = d[o + 12];
      C[q] = d[o + 19];
      C[q + 1] = d[o + 20];
      C[q + 2] = d[o + 21];
      C[q + 3] = d[o + 13];
      D[q] = d[o + 3];
      D[q + 1] = d[o + 4];
      D[q + 2] = d[o + 5];
      D[q + 3] = this.streaks ? d[o + 22] : d[o + 18];
    }
    this.geo.instanceCount = order.length;
    for (const a of [this.iA, this.iB, this.iC, this.iD]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, order.length * 4);
      a.needsUpdate = true;
    }
  }
}

/** Rain streaks: positions and fall are animated on the GPU in a box that follows the camera. */
const RAIN_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uCam, uBox, uVel;
uniform float uTime, uShutter, uPix;
// Roof heights round the camera (rainCover.ts): no streak inside a building under its roof.
uniform sampler2D uCover;
uniform vec3 uCoverO;
varying vec2 vUv;
varying vec3 vWorld;
varying float vA;
float rainCover(vec3 q) {
  vec2 uv = (q.xz - uCoverO.xy) * uCoverO.z;
  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return -1e4;
  return texture2D(uCover, uv).r;
}
void main() {
  vec3 vel = uVel * (0.85 + 0.3 * aSeed.w);
  vec3 origin = uCam - uBox * 0.5;
  vec3 p = mod(aSeed.xyz * uBox + vel * uTime - origin, uBox) + origin;
  vec3 axis = normalize(vel);
  float len = length(vel) * uShutter;
  vec3 e = axis * (0.5 * len);
  if (p.y + e.y < rainCover(p + e) || p.y - e.y < rainCover(p - e)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec3 toCam = cameraPosition - p;
  float dist = length(toCam);
  vec3 side = normalize(cross(axis, toCam));
  // Never thinner than about a pixel: wider far streaks get fainter instead (no shimmer).
  float w0 = 0.0035 + 0.003 * aSeed.w;
  float w = max(w0, dist * uPix * 0.75);
  vA = w0 / w;
  vec3 rel = (p - uCam) / (uBox * 0.5);
  float edge = 1.0 - smoothstep(0.65, 1.0, max(abs(rel.x), max(abs(rel.y), abs(rel.z))));
  vA *= edge * smoothstep(0.6, 2.5, dist);
  vec3 wp = p + side * position.x * w * 2.0 + axis * position.y * len;
  vWorld = wp;
  vUv = position.xy * 2.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const RAIN_FRAG = /* glsl */ `
${COMMON}
uniform float uAmount;
varying vec2 vUv;
varying vec3 vWorld;
varying float vA;
void main() {
  float a = (1.0 - abs(vUv.x)) * (1.0 - smoothstep(0.4, 1.0, abs(vUv.y))) * vA * uAmount;
  if (a < 0.002) discard;
  vec3 V = normalize(vWorld - cameraPosition);
  // Drops refract the sky and glint when a light is behind them (strong forward scattering).
  vec3 col = uSkyCol * 2.5 + uGndCol * 1.5 + uSunCol * 0.04 * (0.3 + 4.0 * pow(max(dot(V, uSunDir), 0.0), 6.0));
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    float range = uLightPos[i].w;
    if (range <= 0.0) continue;
    vec3 L = vWorld - uLightPos[i].xyz;
    float d2 = dot(L, L);
    float win = clamp(1.0 - d2 / (range * range), 0.0, 1.0);
    float fs = pow(max(dot(L * inversesqrt(d2 + 1e-4), -V), 0.0), 5.0);
    col += uLightCol[i] * win * (0.5 + 4.0 * fs) / (d2 + 1.0);
  }
  gl_FragColor = vec4(min(col, vec3(20.0)), a * 0.8);
}
`;

/** Soft skid trails, darker when fresh, fading over a couple of minutes. */
const SKID_VERT = /* glsl */ `
attribute vec2 iSkid;
varying vec2 vUv;
varying vec2 vSkid;
void main() {
  vUv = uv;
  vSkid = iSkid;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
}
`;
const SKID_FRAG = /* glsl */ `
uniform float uTime;
uniform sampler2D uNoise;
varying vec2 vUv;
varying vec2 vSkid;
void main() {
  float across = abs(vUv.x - 0.5) * 2.0;
  float edge = 1.0 - smoothstep(0.35, 1.0, across);
  float tread = 0.8 + 0.2 * smoothstep(0.3, 0.7, fract(vUv.x * 4.0 + 0.25));
  float age = uTime - vSkid.x;
  float fade = (1.0 - smoothstep(70.0, 160.0, age)) * (0.6 + 0.4 * exp(-age / 25.0));
  float a = edge * tread * vSkid.y * fade * 0.8;
  if (a < 0.003) discard;
  gl_FragColor = vec4(0.012, 0.011, 0.01, a);
}
`;

/** Scorch marks: a blackened blotch with glowing bits for the first few seconds. */
const SCORCH_VERT = /* glsl */ `
attribute vec2 iScorch;
varying vec2 vUv;
varying vec2 vS;
void main() {
  vUv = uv * 2.0 - 1.0;
  vS = iScorch;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
}
`;
const SCORCH_FRAG = /* glsl */ `
uniform float uTime, uFireK;
uniform sampler2D uNoise;
varying vec2 vUv;
varying vec2 vS;
void main() {
  float r = length(vUv);
  vec4 n = texture2D(uNoise, vUv * 0.45 + vS.x * 13.7);
  float m = 1.0 - smoothstep(0.25, 0.95, r + (n.r - 0.5) * 0.7);
  float age = uTime - vS.y;
  float fade = 1.0 - smoothstep(150.0, 200.0, age);
  float a = m * fade * 0.9;
  if (a < 0.003) discard;
  float glow = smoothstep(0.62, 0.85, n.b) * m * exp(-age / 3.5);
  vec3 col = vec3(0.012, 0.010, 0.009) + vec3(1.0, 0.3, 0.06) * glow * uFireK * 0.25;
  gl_FragColor = vec4(col, a);
}
`;

/** Wake foam: grows as it ages (the wake spreading), frays into streaks and fades over ~9 s. */
const FOAM_VERT = /* glsl */ `
attribute vec3 iFoam;
uniform float uTime;
varying vec2 vUv;
varying vec3 vF;
varying float vAge;
void main() {
  vUv = uv * 2.0 - 1.0;
  vF = iFoam;
  vAge = uTime - iFoam.x;
  float grow = 1.0 + min(vAge, 9.0) * 0.35;
  vec3 p = position * vec3(grow, 1.0, grow);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.0);
}
`;
const FOAM_FRAG = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uSkyCol, uSunCol, uSunDir;
varying vec2 vUv;
varying vec3 vF;
varying float vAge;
void main() {
  float r = length(vUv);
  vec4 n = texture2D(uNoise, vUv * 0.35 + vF.z * 17.0 + vAge * 0.01);
  float m = 1.0 - smoothstep(0.3, 1.0, r + (n.r - 0.5) * 0.6);
  // Bubbles burst: the patch thins to a lace of streaks.
  float lace = smoothstep(0.35 + vAge * 0.045, 0.55 + vAge * 0.045, n.g * 0.7 + n.a * 0.3 + (1.0 - r) * 0.25);
  float a = m * lace * vF.y * (1.0 - smoothstep(4.0, 9.0, vAge)) * 0.85;
  if (a < 0.004) discard;
  vec3 col = vec3(0.85, 0.88, 0.9) * (uSkyCol * 1.2 + uSunCol * max(uSunDir.y, 0.0) * 0.3183);
  gl_FragColor = vec4(col, a);
}
`;

interface Chunk {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  rx: number; ry: number; rz: number;
  wx: number; wy: number; wz: number;
  sx: number; sy: number; sz: number;
  gy: number;
  age: number;
  life: number;
  burn: number;
}

interface Shock {
  ring: THREE.Mesh;
  shell: THREE.Mesh;
  t: number;
}

interface Column {
  x: number; y: number; z: number; gy: number;
  t: number;
  dur: number;
  acc: number;
}

export class EffectsHD {
  readonly group = new THREE.Group();
  private smoke = new Layer(2600, SMOKE_FRAG, { sorted: true, order: 10 });
  private fire = new Layer(2200, FIRE_FRAG, { additive: true, order: 11 });
  private sparks = new Layer(1600, FIRE_FRAG, { additive: true, stretch: true, order: 12 });
  private drops = new Layer(2600, DROP_FRAG, { stretch: true, order: 12 });
  private rain: THREE.Mesh;
  private rainU = {
    uCam: { value: new THREE.Vector3() },
    uBox: { value: new THREE.Vector3(44, 26, 44) },
    uVel: { value: new THREE.Vector3(0, -9.5, 0) },
    uShutter: { value: 0.045 },
    uAmount: { value: 0 },
    uCover: { value: null as THREE.DataTexture | null },
    uCoverO: { value: new THREE.Vector3(0, 0, 1 / (COVER_N * COVER_CELL)) },
  };
  /** Roof heights over the rain box (rainCover.ts), built on the first update. */
  private cover: RainCover | null = null;
  private coverTex: THREE.DataTexture;
  private rainN = 24000;
  private rainShown = 0;
  private skids: THREE.InstancedMesh;
  private skidBorn: THREE.InstancedBufferAttribute;
  private skidI = 0;
  private lastSkid = new Map<number, { x: number; z: number }>();
  private scorch: THREE.InstancedMesh;
  private scorchA: THREE.InstancedBufferAttribute;
  private scorchI = 0;
  private debris: THREE.InstancedMesh;
  private foam: THREE.InstancedMesh;
  private foamA: THREE.InstancedBufferAttribute;
  private foamI = 0;
  private lastWake = new Map<number, { x: number; z: number }>();
  private chunks: Chunk[] = [];
  private shocks: Shock[] = [];
  private columns: Column[] = [];
  private wrecks = new Map<number, number>();
  private seen = new WeakSet<object>();
  private fireLight = new THREE.PointLight(0xff8a3a, 0, 28, 2);
  private time = 0;
  private wind = new THREE.Vector3();
  private sceneLights: THREE.PointLight[] | null = null;
  private sun: THREE.Light | null = null;
  private hemi: THREE.HemisphereLight | null = null;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  private v3b = new THREE.Vector3();
  /** Windows each car had intact last frame (to throw glass when they go). */
  private glassSeen = new Map<number, number>();
  private e = new THREE.Euler();
  private v3 = new THREE.Vector3();
  private s3 = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private indoor = 0;

  constructor(private readonly camera: THREE.PerspectiveCamera, private readonly flash: THREE.PointLight) {
    U.uNoise.value = noiseTexture();
    this.group.add(this.smoke.mesh, this.fire.mesh, this.sparks.mesh, this.drops.mesh);
    flash.decay = 2;
    flash.distance = 80;
    this.group.add(this.fireLight);

    // Rain.
    const rg = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    rg.index = quad.index;
    rg.setAttribute('position', quad.getAttribute('position'));
    const seeds = new Float32Array(this.rainN * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    rg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    rg.instanceCount = 0;
    // Until the city is known: no cover anywhere.
    this.coverTex = new THREE.DataTexture(new Float32Array(COVER_N * COVER_N).fill(-1e4), COVER_N, COVER_N, THREE.RedFormat, THREE.FloatType);
    this.coverTex.minFilter = this.coverTex.magFilter = THREE.NearestFilter;
    this.coverTex.generateMipmaps = false;
    this.coverTex.needsUpdate = true;
    this.rainU.uCover.value = this.coverTex;
    this.rain = new THREE.Mesh(
      rg,
      new THREE.ShaderMaterial({ uniforms: { ...U, ...this.rainU }, vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false, fog: false }),
    );
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 13;
    this.rain.visible = false;
    this.group.add(this.rain);

    // Skid marks.
    const SK = 4096;
    const sg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.skidBorn = new THREE.InstancedBufferAttribute(new Float32Array(SK * 2), 2).setUsage(THREE.DynamicDrawUsage);
    sg.setAttribute('iSkid', this.skidBorn);
    this.skids = new THREE.InstancedMesh(
      sg,
      new THREE.ShaderMaterial({
        uniforms: { uTime: U.uTime, uNoise: U.uNoise }, vertexShader: SKID_VERT, fragmentShader: SKID_FRAG,
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      }),
      SK,
    );
    const hide = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < SK; i++) this.skids.setMatrixAt(i, hide);
    this.skids.frustumCulled = false;
    this.skids.renderOrder = 1;
    this.group.add(this.skids);

    // Scorch marks.
    const SC = 24;
    const scg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.scorchA = new THREE.InstancedBufferAttribute(new Float32Array(SC * 2).fill(-1e4), 2);
    scg.setAttribute('iScorch', this.scorchA);
    this.scorch = new THREE.InstancedMesh(
      scg,
      new THREE.ShaderMaterial({
        uniforms: { uTime: U.uTime, uNoise: U.uNoise, uFireK: U.uFireK }, vertexShader: SCORCH_VERT, fragmentShader: SCORCH_FRAG,
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
      }),
      SC,
    );
    for (let i = 0; i < SC; i++) this.scorch.setMatrixAt(i, hide);
    this.scorch.frustumCulled = false;
    this.scorch.renderOrder = 2;
    this.group.add(this.scorch);

    // Boat wakes: foam patches on the water that spread out and break up as they fade.
    const FO = 1200;
    const fg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.foamA = new THREE.InstancedBufferAttribute(new Float32Array(FO * 3).fill(-1e4), 3).setUsage(THREE.DynamicDrawUsage);
    fg.setAttribute('iFoam', this.foamA);
    this.foam = new THREE.InstancedMesh(
      fg,
      new THREE.ShaderMaterial({
        uniforms: { uTime: U.uTime, uNoise: U.uNoise, uSkyCol: U.uSkyCol, uSunCol: U.uSunCol, uSunDir: U.uSunDir },
        vertexShader: FOAM_VERT, fragmentShader: FOAM_FRAG,
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      }),
      FO,
    );
    for (let i = 0; i < FO; i++) this.foam.setMatrixAt(i, hide);
    this.foam.frustumCulled = false;
    this.foam.renderOrder = 3;
    this.group.add(this.foam);

    // Debris: charred, twisted bits.
    this.debris = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, metalness: 0.35 }), 160);
    this.debris.count = 0;
    this.debris.frustumCulled = false;
    this.debris.castShadow = false;
    const col = new THREE.Color();
    for (let i = 0; i < 160; i++) this.debris.setColorAt(i, col.setScalar(Math.random() < 0.25 ? rnd(0.25, 0.45) : rnd(0.03, 0.09)));
    this.group.add(this.debris);

    // Shock waves: a condensation shell and a ground ring per explosion.
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.75, 1, 96, 1).rotateX(-Math.PI / 2),
        new THREE.ShaderMaterial({
          uniforms: { uA: { value: 0 }, uCol: { value: new THREE.Color() } },
          vertexShader: `varying float vR; void main(){ vR = length(position.xz); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
          fragmentShader: `uniform float uA; uniform vec3 uCol; varying float vR;
            void main(){ float a = smoothstep(0.75, 0.95, vR) * (1.0 - smoothstep(0.95, 1.0, vR)) * uA; gl_FragColor = vec4(uCol, a); }`,
          transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
        }),
      );
      const shell = new THREE.Mesh(
        new THREE.SphereGeometry(1, 32, 16),
        new THREE.ShaderMaterial({
          uniforms: { uA: { value: 0 }, uCol: { value: new THREE.Color() } },
          vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }`,
          fragmentShader: `uniform float uA; uniform vec3 uCol; varying vec3 vN; varying vec3 vV;
            void main(){ float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); float a = pow(f, 4.0) * uA; gl_FragColor = vec4(uCol, a); }`,
          transparent: true, depthWrite: false,
        }),
      );
      ring.visible = shell.visible = false;
      ring.frustumCulled = shell.frustumCulled = false;
      this.group.add(ring, shell);
      this.shocks.push({ ring, shell, t: 99 });
    }
  }

  /** Finds the sun, the sky fill and the point lights once the group is in the scene. */
  private findLights(): void {
    let root: THREE.Object3D = this.group;
    while (root.parent) root = root.parent;
    if (root === this.group) return;
    this.sceneLights = [];
    root.traverse((o) => {
      if ((o as THREE.PointLight).isPointLight) this.sceneLights!.push(o as THREE.PointLight);
      else if ((o as THREE.HemisphereLight).isHemisphereLight) this.hemi = o as THREE.HemisphereLight;
      else if ((o as THREE.Light & { isSunLight?: boolean }).isSunLight || (o as THREE.DirectionalLight).isDirectionalLight) this.sun = o as THREE.Light;
    });
  }

  private updateLighting(cam: THREE.Vector3): void {
    if (!this.sceneLights) this.findLights();
    if (this.sun) {
      const sp = this.sun.position;
      const tgt = (this.sun as THREE.DirectionalLight).target?.position ?? new THREE.Vector3();
      U.uSunDir.value.copy(sp).sub(tgt).normalize();
      U.uSunCol.value.copy(this.sun.color).multiplyScalar(this.sun.intensity);
    }
    if (this.hemi) {
      const skyIrr = Math.max(0, (this.hemi.intensity - 0.002) / 0.03) + 0.004;
      const sunUp = Math.max(0, U.uSunDir.value.y);
      U.uSkyCol.value.copy(this.hemi.color).multiplyScalar(skyIrr * 0.3183 * 0.9);
      const lum = (U.uSunCol.value.r + U.uSunCol.value.g * 2 + U.uSunCol.value.b) / 4;
      U.uGndCol.value.copy(this.hemi.groundColor).multiplyScalar(((lum * sunUp * 0.5 + skyIrr) * 0.3183) * 0.5);
    }
    // The nearest bright point lights.
    const lights = (this.sceneLights ?? [])
      .filter((l) => l.intensity > 0 && l.visible)
      .map((l) => {
        l.getWorldPosition(this.v3);
        return { l, s: l.intensity / (this.v3.distanceToSquared(cam) + 100), p: this.v3.clone() };
      })
      .sort((a, b) => b.s - a.s);
    for (let i = 0; i < MAX_LIGHTS; i++) {
      const it = lights[i];
      const pos = U.uLightPos.value[i];
      if (!it) {
        pos.w = 0;
        continue;
      }
      pos.set(it.p.x, it.p.y, it.p.z, it.l.distance > 0 ? it.l.distance : 60);
      U.uLightCol.value[i].copy(it.l.color).multiplyScalar(it.l.intensity);
    }
  }

  update(sim: Simulation, dt: number, camPos: THREE.Vector3): void {
    this.time += dt;
    U.uTime.value = this.time;
    const live = dt > 0;
    const w = sim.weather;
    const rain = w.kind === 'rain' ? w.intensity : 0;
    // A slowly veering breeze, stronger in the rain.
    const wa = 0.7 + Math.sin(this.time * 0.013) * 0.5;
    const ws = 1.4 + rain * 2.5 + Math.sin(this.time * 0.07) * 0.4;
    this.wind.set(Math.cos(wa) * ws, 0, Math.sin(wa) * ws);
    this.camera.getWorldDirection(this.fwd);
    const h = window.innerHeight * Math.min(window.devicePixelRatio, 2);
    U.uPix.value = (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)) / Math.max(h, 1);

    const city = sim.city;
    const b = city.buildingAt(camPos.x, camPos.z);
    const inside = b >= 0 && camPos.y < city.roofAt(camPos.x, camPos.z) - 0.3 ? 1 : 0;
    this.indoor += (inside - this.indoor) * Math.min(1, dt * 4);
    // Rain is cut at the walls and roofs round the camera (not faded out indoors): none in any room at
    // once, and the street still rains through the door.
    if (!this.cover) {
      this.cover = new RainCover(city.buildings, ROOF_DECK);
      (this.coverTex.image as { data: Float32Array }).data = this.cover.data;
    }
    if (this.cover.update(camPos.x, camPos.z, inside ? b : -1)) {
      this.coverTex.needsUpdate = true;
      this.rainU.uCoverO.value.x = this.cover.originX;
      this.rainU.uCoverO.value.y = this.cover.originZ;
    }

    if (live) {
      this.explosions(sim);
      this.vehicles(sim, dt, camPos);
      this.weather(sim, dt, camPos);
      this.stepColumns(dt);
      this.stepDebris(dt);
      this.stepShocks(dt);
      this.smoke.step(dt, this.wind);
      this.fire.step(dt, this.wind);
      this.sparks.step(dt, this.wind);
      this.drops.step(dt, this.wind);
    }
    this.flashLight(sim);
    this.updateLighting(camPos);
    this.smoke.pack(camPos, this.fwd);
    this.fire.pack(camPos, this.fwd);
    this.sparks.pack(camPos, this.fwd);
    this.drops.pack(camPos, this.fwd);
    this.drawRain(rain, camPos);
  }

  // ---------------------------------------------------------------- explosions

  private explosions(sim: Simulation): void {
    for (const e of sim.explosions) {
      if (e.t < 0 || this.seen.has(e)) continue;
      this.seen.add(e);
      let gy = sim.city.groundHeight(e.x, e.z);
      if (gy > e.y + 0.5) gy = e.y - 1;
      const air = e.y - gy > 6;
      this.blast(e.x, e.y, e.z, gy, air);
      if (!air) this.wallScorch(sim, e.x, e.z, gy, Math.min(e.y, gy + 2));
    }
  }

  private blast(x: number, y: number, z: number, gy: number, air: boolean): void {
    const cy = air ? y : Math.max(y, gy + 1.2);
    // White-hot core and flames licking out.
    for (let i = 0; i < 12; i++) {
      this.fire.add({ x: x + rnd(-0.8, 0.8), y: cy + rnd(-0.3, 0.8), z: z + rnd(-0.8, 0.8), vy: rnd(0, 3), life: rnd(0.25, 0.45), s0: rnd(2.5, 3.5), s1: rnd(4, 6), heat: 1.15, cool: 0.4, drag: 2, wind: 0, spin: rnd(-2, 2) });
    }
    for (let i = 0; i < 28; i++) {
      const [dx, dy, dz] = dir3(air ? -1 : -0.1);
      const sp = rnd(7, 16);
      this.fire.add({ x, y: cy, z, vx: dx * sp, vy: dy * sp + 2, vz: dz * sp, life: rnd(0.45, 0.9), s0: rnd(1.2, 2), s1: rnd(2.5, 4), heat: rnd(0.9, 1.05), cool: 0.6, drag: 3.5, buoy: 4, gy, wind: 0.2, rot: Math.atan2(-dx, dy + 0.5) * 0.6 });
    }
    // The fireball: hot billows that cool to soot as they rise.
    for (let i = 0; i < 40; i++) {
      const [dx, dy, dz] = dir3(air ? -1 : 0);
      const sp = rnd(4, 12);
      const dark = rnd(0.07, 0.12);
      this.smoke.add({
        x: x + dx, y: cy + dy * 0.6 + 0.3, z: z + dz, vx: dx * sp, vy: dy * sp * 0.7 + rnd(1, 4), vz: dz * sp,
        life: rnd(2.6, 4.2), s0: rnd(1.4, 2.4), s1: rnd(4.5, 7.5), alpha: 1, heat: rnd(0.9, 1.05), cool: rnd(0.9, 1.5),
        drag: 2.6, buoy: 4.5, gy, r: dark, g: dark * 0.95, b: dark * 0.9, wind: 0.3, spin: rnd(-0.6, 0.6),
      });
    }
    // Black soot rolling up after it.
    for (let i = 0; i < 22; i++) {
      const dark = rnd(0.08, 0.14);
      this.smoke.add({
        x: x + rnd(-1.5, 1.5), y: cy + rnd(0.5, 2.5), z: z + rnd(-1.5, 1.5), vx: rnd(-2, 2), vy: rnd(3, 7), vz: rnd(-2, 2),
        life: rnd(6, 9), s0: rnd(2.5, 3.5), s1: rnd(8, 12), alpha: 0.85, heat: 0.25, cool: 0.6, drag: 0.9, buoy: 2.2, gy,
        r: dark, g: dark * 0.95, b: dark * 0.9, delay: rnd(0.15, 0.7), wind: 0.8,
      });
    }
    if (!air) {
      // Dust kicked up along the ground.
      for (let i = 0; i < 30; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = rnd(11, 20);
        const t = rnd(0.3, 0.4);
        this.smoke.add({
          x: x + Math.cos(a) * 1.5, y: gy + rnd(0.3, 0.9), z: z + Math.sin(a) * 1.5, vx: Math.cos(a) * sp, vy: rnd(0.5, 2), vz: Math.sin(a) * sp,
          life: rnd(2.8, 4.5), s0: rnd(1, 1.6), s1: rnd(4, 6), alpha: 0.4, drag: 2.4, buoy: 0.4, gy, r: t, g: t * 0.92, b: t * 0.8, wind: 0.8,
        });
      }
      this.addScorch(x, gy, z, rnd(5.5, 7.5));
    }
    // Sparks and burning bits.
    for (let i = 0; i < 80; i++) {
      const [dx, dy, dz] = dir3(air ? -1 : 0.05);
      const sp = rnd(10, 32);
      this.sparks.add({ x, y: cy, z, vx: dx * sp, vy: dy * sp + 3, vz: dz * sp, life: rnd(0.5, 1.6), s0: rnd(0.025, 0.05), heat: rnd(0.85, 1.05), cool: 0.35, drag: 0.35, buoy: -9.8, gy, stretch: 0.05, wind: 0 });
    }
    // Debris.
    for (let i = 0; i < 18; i++) {
      const [dx, dy, dz] = dir3(0.15);
      const sp = rnd(4, 13);
      const s = rnd(0.08, 0.35);
      this.chunks.push({
        x: x + dx * 0.5, y: cy, z: z + dz * 0.5, vx: dx * sp, vy: dy * sp + rnd(3, 9), vz: dz * sp,
        rx: rnd(0, 6), ry: rnd(0, 6), rz: rnd(0, 6), wx: rnd(-12, 12), wy: rnd(-12, 12), wz: rnd(-12, 12),
        sx: s * rnd(0.6, 1.8), sy: s * rnd(0.15, 0.6), sz: s * rnd(0.6, 1.6), gy, age: 0, life: rnd(20, 35), burn: Math.random() < 0.4 ? rnd(2, 6) : 0,
      });
    }
    if (this.chunks.length > 160) this.chunks.splice(0, this.chunks.length - 160);
    // Shock wave.
    const sh = this.shocks.find((s) => s.t > 1) ?? this.shocks[0];
    sh.t = 0;
    sh.ring.position.set(x, gy + 0.08, z);
    sh.ring.visible = !air;
    sh.shell.position.set(x, cy, z);
    sh.shell.visible = true;
    // The smoke keeps pouring off the site for a while.
    this.columns.push({ x, y: cy, z, gy, t: 0, dur: air ? 4 : 16, acc: 0 });
    if (this.columns.length > 8) this.columns.shift();
  }

  /** Blackened walls: the faces of buildings close to a blast get a vertical scorch mark. */
  private wallScorch(sim: Simulation, x: number, z: number, gy: number, cy: number): void {
    const hits: { d: number; px: number; pz: number; nx: number; nz: number }[] = [];
    sim.city.forEachSolidNear(x, z, 7, gy, gy + 3, (sol) => {
      if (sol.kind !== 'wall' && sol.kind !== 'core' && sol.kind !== 'partition') return;
      const b = sol.box;
      const px = Math.max(b.minX, Math.min(b.maxX, x));
      const pz = Math.max(b.minZ, Math.min(b.maxZ, z));
      const d = Math.hypot(px - x, pz - z);
      if (d < 0.05 || d > 6.5) return;
      // The face we're looking at: whichever axis the nearest point was clamped on.
      const nx = px === b.minX && x < b.minX ? -1 : px === b.maxX && x > b.maxX ? 1 : 0;
      const nz = nx === 0 ? (pz === b.minZ && z < b.minZ ? -1 : 1) : 0;
      hits.push({ d, px, pz, nx, nz });
    });
    hits.sort((a, b) => a.d - b.d);
    let n = 0;
    for (const h of hits) {
      if (n >= 2) break;
      if (n === 1 && h.nx === hits[0].nx && h.nz === hits[0].nz && Math.hypot(h.px - hits[0].px, h.pz - hits[0].pz) < 3) continue;
      const size = Math.max(2.5, 8 - h.d);
      this.addScorch(h.px + h.nx * 0.04, Math.max(gy + size * 0.35, cy), h.pz + h.nz * 0.04, size, this.v3b.set(h.nx, 0, h.nz));
      n++;
    }
  }

  private addScorch(x: number, y: number, z: number, size: number, normal?: THREE.Vector3): void {
    const i = this.scorchI;
    this.scorchI = (i + 1) % this.scorch.count;
    if (normal) this.q.setFromUnitVectors(this.up, normal).multiply(this.q2.setFromAxisAngle(this.up, Math.random() * 6.28));
    else this.q.setFromEuler(this.e.set(0, Math.random() * 6.28, 0, 'XYZ'));
    this.m.compose(this.v3.set(x, normal ? y : y + 0.03, z), this.q, this.s3.set(size, 1, size));
    this.scorch.setMatrixAt(i, this.m);
    this.scorch.instanceMatrix.needsUpdate = true;
    const a = this.scorchA.array as Float32Array;
    a[i * 2] = Math.random();
    a[i * 2 + 1] = this.time;
    this.scorchA.needsUpdate = true;
  }

  private stepColumns(dt: number): void {
    for (const c of this.columns) {
      c.t += dt;
      const k = 1 - c.t / c.dur;
      c.acc += dt * 9 * k * k;
      while (c.acc > 1) {
        c.acc--;
        const dark = rnd(0.08, 0.15);
        this.smoke.add({
          x: c.x + rnd(-1.2, 1.2), y: c.gy + rnd(0.8, 2), z: c.z + rnd(-1.2, 1.2), vy: rnd(2, 4), life: rnd(7, 11), s0: rnd(1.8, 2.8), s1: rnd(8, 13),
          alpha: 0.75 * k + 0.15, heat: 0.1 * k, cool: 0.3, drag: 0.8, buoy: 2.4, gy: c.gy, r: dark, g: dark, b: dark * 0.95, wind: 1,
        });
      }
    }
    this.columns = this.columns.filter((c) => c.t < c.dur);
  }

  private stepDebris(dt: number): void {
    const d = this.debris;
    let n = 0;
    this.chunks = this.chunks.filter((c) => (c.age += dt) < c.life);
    for (const c of this.chunks) {
      const rest = c.vy === 0 && c.y <= c.gy + c.sy + 0.01;
      if (!rest) {
        c.vy -= 9.8 * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.z += c.vz * dt;
        c.rx += c.wx * dt;
        c.ry += c.wy * dt;
        c.rz += c.wz * dt;
        if (c.y < c.gy + c.sy) {
          c.y = c.gy + c.sy;
          c.vy = -c.vy * 0.3;
          c.vx *= 0.55;
          c.vz *= 0.55;
          c.wx *= 0.5;
          c.wy *= 0.5;
          c.wz *= 0.5;
          if (Math.abs(c.vy) < 0.8) {
            c.vy = 0;
            c.rx = Math.round(c.rx / Math.PI) * Math.PI;
            c.rz = Math.round(c.rz / Math.PI) * Math.PI;
          }
        }
      }
      if (c.burn > 0 && c.age < c.burn) {
        // Burning bits trail flame and smoke.
        if (Math.random() < dt * 40) this.sparks.add({ x: c.x, y: c.y + 0.05, z: c.z, vx: c.vx * 0.3, vy: c.vy * 0.3 + 0.5, vz: c.vz * 0.3, life: rnd(0.2, 0.4), s0: 0.04, heat: 0.85, cool: 1.2, drag: 2, buoy: 1, stretch: 0.12, wind: 0.3 });
        if (rest && Math.random() < dt * 12) this.fire.add({ x: c.x, y: c.y, z: c.z, vy: 1, life: rnd(0.3, 0.5), s0: 0.18, s1: 0.3, heat: 0.8, cool: 1, drag: 1, buoy: 2, rot: 0, spin: 0, alpha: 0.6 });
        if (Math.random() < dt * 10) this.smoke.add({ x: c.x, y: c.y + 0.3, z: c.z, vy: 1.2, life: rnd(2, 3.5), s0: 0.4, s1: 2, alpha: 0.45, drag: 1, buoy: 1.5, gy: c.gy, r: 0.06, wind: 1 });
      }
      const shrink = Math.min(1, (c.life - c.age) / 2);
      this.m.compose(this.v3.set(c.x, c.y, c.z), this.q.setFromEuler(this.e.set(c.rx, c.ry, c.rz, 'XYZ')), this.s3.set(c.sx * shrink, c.sy * shrink, c.sz * shrink));
      d.setMatrixAt(n++, this.m);
    }
    d.count = n;
    d.instanceMatrix.needsUpdate = true;
  }

  private stepShocks(dt: number): void {
    const dust = new THREE.Color(0.5, 0.47, 0.42).multiply(new THREE.Color().copy(U.uSkyCol.value).add(new THREE.Color().copy(U.uSunCol.value).multiplyScalar(0.25 * Math.max(0.1, U.uSunDir.value.y))));
    for (const s of this.shocks) {
      if (s.t > 1) continue;
      s.t += dt;
      const f = Math.min(1, s.t / 0.55);
      const r = 26 * (1 - Math.pow(1 - f, 3));
      s.ring.scale.setScalar(Math.max(0.01, r));
      const rm = s.ring.material as THREE.ShaderMaterial;
      rm.uniforms.uA.value = Math.pow(1 - f, 1.5) * 0.45;
      rm.uniforms.uCol.value.copy(dust);
      const g = Math.min(1, s.t / 0.22);
      s.shell.scale.setScalar(Math.max(0.01, 18 * (1 - Math.pow(1 - g, 2))));
      const shm = s.shell.material as THREE.ShaderMaterial;
      shm.uniforms.uA.value = (1 - g) * 0.35;
      shm.uniforms.uCol.value.copy(dust).multiplyScalar(2.2);
      if (s.t > 1) s.ring.visible = s.shell.visible = false;
      else if (g >= 1) s.shell.visible = false;
    }
  }

  /** The blast flash and the fire glow on the surroundings. */
  private flashLight(sim: Simulation): void {
    let best = 0;
    for (const e of sim.explosions) {
      if (e.t < 0) continue;
      const k = 900 * Math.exp(-e.t * 9) + 140 * Math.max(0, 1 - e.t / 1.6) * (0.75 + 0.25 * Math.sin(this.time * 37 + e.x));
      if (k > best) {
        best = k;
        this.flash.position.set(e.x, e.y + 1.5 + e.t * 2.5, e.z);
      }
    }
    this.flash.intensity = best;
    this.flash.color.setRGB(1, 0.62, 0.32);
  }

  // ---------------------------------------------------------------- vehicles

  private vehicles(sim: Simulation, dt: number, cam: THREE.Vector3): void {
    const wet = sim.weather.wetness;
    let fireBest = 0;
    const seen = new Set<number>();
    for (const v of sim.vehicles) {
      const dx = v.x - cam.x;
      const dz = v.z - cam.z;
      const d2 = dx * dx + dz * dz;
      if (!v.alive) {
        seen.add(v.id);
        if (!this.wrecks.has(v.id)) this.wrecks.set(v.id, this.time);
      }
      if (d2 > 170 * 170) {
        this.glassSeen.set(v.id, v.glass);
        this.lastSkid.delete(v.id * 4);
        this.lastSkid.delete(v.id * 4 + 1);
        continue;
      }
      const f = forward(v.heading);
      const r = right(v.heading);
      const sp = v.spec;
      const len = sp.length;
      const hp = v.health / sp.maxHealth;
      const boat = sp.body === 'boat';
      // Engine bay (front; the bonnet top).
      const ex = v.x + f.x * len * 0.33;
      const ez = v.z + f.z * len * 0.33;
      const ey = v.y + sp.height * 0.72;
      const gy = v.y;

      if (v.alive && v.burning > 0) {
        const k = Math.min(1, v.burning / 7);
        fireBest = Math.max(fireBest, this.burnCar(v, f, r, dt, 0.35 + k * 0.65, k, d2, fireBest));
      } else if (v.alive && hp < 0.45) {
        // Damaged engine: white steam turning into black oil smoke.
        const k = Math.min(1, (0.45 - hp) / 0.3);
        const n = poisson(dt * (5 + 16 * k));
        for (let i = 0; i < n; i++) {
          const g = 0.62 - 0.55 * k + rnd(-0.03, 0.03);
          this.smoke.add({
            x: ex + r.x * rnd(-0.4, 0.4), y: ey, z: ez + r.z * rnd(-0.4, 0.4), vx: v.vx * 0.7, vy: rnd(1, 2), vz: v.vz * 0.7,
            life: rnd(1.6, 2.6) + k * 1.5, s0: rnd(0.3, 0.5), s1: rnd(1.6, 2.4) + k * 2.5, alpha: 0.3 + 0.4 * k, drag: 1.3, buoy: 1.4, gy,
            r: g, g: g, b: g * 1.02, wind: 1,
          });
        }
      }
      const sink = v.alive ? null : this.sinks?.sinking(v.id);
      if (sink) {
        if (d2 < 160 * 160) this.sinkingBoat(sim, v, f, sim.time - sink.t0, sink.side, dt);
        continue;
      }
      if (!v.alive) {
        const age = this.time - (this.wrecks.get(v.id) ?? this.time);
        const flames = Math.max(0, 1 - age / 28);
        const smoke = Math.max(0, 1 - age / 90);
        if (flames > 0) fireBest = Math.max(fireBest, this.burnCar(v, f, r, dt, flames, 1, d2, fireBest));
        else if (smoke > 0 && Math.random() < dt * 6 * smoke) {
          const g = rnd(0.07, 0.14);
          this.smoke.add({ x: v.x + rnd(-1, 1), y: v.y + sp.height * 0.6, z: v.z + rnd(-1, 1), vy: 1, life: rnd(4, 7), s0: 0.6, s1: rnd(3, 5), alpha: 0.35 * smoke, drag: 0.8, buoy: 1.5, gy, r: g, wind: 1 });
        }
      }
      const g0 = this.glassSeen.get(v.id);
      if (g0 !== undefined && (v.glass & ~g0) && d2 < 80 * 80) this.glassBurst(v, v.glass & ~g0);
      this.glassSeen.set(v.id, v.glass);
      if (boat) {
        this.boatWake(sim, v, f, r, dt, d2);
        continue;
      }
      if (sp.body === 'cablecar') continue;

      // Skids, tyre smoke and spray at the wheels.
      const speed = Math.hypot(v.vx, v.vz);
      const back = -sp.wheelBase / 2;
      const half = sp.width / 2 - 0.15;
      const sides = sp.body === 'bike' ? [0] : [-1, 1];
      const sliding = (v.skidding || v.wheelspin) && !v.airborne && v.alive;
      for (let si = 0; si < sides.length; si++) {
        const s = sides[si];
        const wx = v.x + f.x * back + r.x * s * half;
        const wz = v.z + f.z * back + r.z * s * half;
        const key = v.id * 4 + si;
        if (sliding) {
          const slipK = Math.min(1, Math.abs(v.slip) / 5 + (v.wheelspin ? 0.6 : 0) + (v.handbrake ? 0.3 : 0));
          const last = this.lastSkid.get(key);
          if (!last) this.lastSkid.set(key, { x: wx, z: wz });
          else {
            const seg = Math.hypot(wx - last.x, wz - last.z);
            if (seg > 0.4) {
              if (seg < 4) {
                // On the road surface under each end (2 cm up), not at the car's height.
                let ya = sim.city.groundHeight(last.x, last.z);
                let yb = sim.city.groundHeight(wx, wz);
                if (Math.abs(ya - v.y) > 0.6 || Math.abs(yb - v.y) > 0.6) ya = yb = v.y;
                this.addSkid(last.x, last.z, ya, wx, wz, yb, sp.body === 'bike' ? 0.12 : 0.26, (0.45 + 0.55 * slipK) * (1 - wet * 0.6));
              }
              last.x = wx;
              last.z = wz;
            }
          }
          if (wet < 0.3) {
            // Tyre smoke.
            const n = poisson(dt * 26 * slipK * Math.min(1, 0.3 + speed / 12));
            for (let i = 0; i < n; i++) {
              const g = rnd(0.72, 0.85);
              this.smoke.add({
                x: wx + rnd(-0.2, 0.2), y: gy + 0.3, z: wz + rnd(-0.2, 0.2), vx: v.vx * 0.25 + rnd(-1, 1), vy: rnd(0.3, 1), vz: v.vz * 0.25 + rnd(-1, 1),
                life: rnd(1.8, 3.2), s0: rnd(0.5, 0.8), s1: rnd(3, 4.5), alpha: 0.35, drag: 1.4, buoy: 0.5, gy, r: g, g, b: g, wind: 0.9,
              });
            }
          }
        } else this.lastSkid.delete(key);

        // Spray off wet roads.
        if (wet > 0.15 && speed > 5 && d2 < 110 * 110) {
          const k = wet * Math.min(1, (speed - 5) / 20);
          const n = poisson(dt * 30 * k);
          for (let i = 0; i < n; i++) {
            const g = rnd(0.68, 0.78);
            this.smoke.add({
              x: wx - f.x * 0.4, y: gy + 0.25, z: wz - f.z * 0.4, vx: v.vx * 0.45 + r.x * s * 1.2, vy: rnd(0.5, 1.5), vz: v.vz * 0.45 + r.z * s * 1.2,
              life: rnd(0.6, 1.1), s0: 0.35, s1: rnd(1.8, 2.8), alpha: 0.2 * k + 0.05, drag: 2.5, buoy: 0.1, gy, r: g, g, b: g * 1.04, wind: 0.6,
            });
          }
          const m = poisson(dt * 70 * k);
          for (let i = 0; i < m; i++) {
            this.drops.add({
              x: wx - f.x * 0.3, y: gy + 0.2, z: wz - f.z * 0.3, vx: v.vx * 0.5 + r.x * s * rnd(0.5, 2.5) + rnd(-0.5, 0.5), vy: rnd(1, 3.5), vz: v.vz * 0.5 + r.z * s * rnd(0.5, 2.5) + rnd(-0.5, 0.5),
              life: rnd(0.3, 0.6), s0: 0.008, alpha: 0.6, drag: 0.6, buoy: -9.8, gy, r: 1, stretch: 0.03, wind: 0,
            });
          }
        }
      }
    }
    for (const id of this.wrecks.keys()) if (!seen.has(id)) this.wrecks.delete(id);
    // A shot-down helicopter: black smoke from the engine as it falls, then the wreck burns (as a car
    // wreck does) and smoulders while it's there.
    const h = sim.heli;
    if (h && !h.alive) {
      if (this.heliDownAt < 0) this.heliDownAt = this.time;
      const hv = this.heliBurn;
      hv.x = h.x; hv.y = h.y - 0.4; hv.z = h.z; hv.vx = h.vx; hv.vz = h.vz; hv.heading = h.heading;
      const d2 = (h.x - cam.x) ** 2 + (h.z - cam.z) ** 2;
      const f = forward(h.heading);
      const r = right(h.heading);
      if (!h.crashed) {
        if (Math.random() < dt * 30) {
          const g = rnd(0.05, 0.1);
          this.smoke.add({ x: h.x + rnd(-0.5, 0.5), y: h.y + 1, z: h.z + rnd(-0.5, 0.5), vy: 1, life: rnd(2.5, 4), s0: 0.8, s1: rnd(3, 5), alpha: 0.8, drag: 1, buoy: 1.5, gy: h.y - 30, r: g, g, b: g, wind: 1 });
        }
      } else {
        if (this.heliCrashAt < 0) this.heliCrashAt = this.time;
        const age = this.time - this.heliCrashAt;
        const flames = Math.max(0, 1 - age / 35);
        const smoke = Math.max(0, 1 - age / 100);
        if (flames > 0 && d2 < 260 * 260) fireBest = Math.max(fireBest, this.burnCar(hv as unknown as VehicleState, f, r, dt, 0.4 + flames * 0.6, 1, d2, fireBest));
        else if (smoke > 0 && Math.random() < dt * 6 * smoke) {
          const g = rnd(0.07, 0.14);
          this.smoke.add({ x: h.x + rnd(-1.5, 1.5), y: h.y + 1.2, z: h.z + rnd(-1.5, 1.5), vy: 1, life: rnd(4, 7), s0: 0.7, s1: rnd(3.5, 6), alpha: 0.35 * smoke, drag: 0.8, buoy: 1.5, gy: h.y, r: g, wind: 1 });
        }
      }
    } else this.heliDownAt = this.heliCrashAt = -1;
    if (this.glassSeen.size > sim.vehicles.length + 64) {
      const live = new Set(sim.vehicles.map((v) => v.id));
      for (const id of this.glassSeen.keys()) if (!live.has(id)) this.glassSeen.delete(id);
    }
    // The fire's own light (the most visible fire).
    this.fireLight.intensity = fireBest > 0 ? fireBest * (0.75 + 0.15 * Math.sin(this.time * 23) + 0.1 * Math.sin(this.time * 41.7)) : 0;
  }

  /** Glass bursting out of the windows that just broke (bits: 1 front, 2 rear, 4 left, 8 right). */
  private glassBurst(v: VehicleState, bits: number): void {
    const f = forward(v.heading);
    const r = right(v.heading);
    const sp = v.spec;
    const sides: [number, number, number][] = [];
    if (bits & 1) sides.push([0.25, 0, 1]);
    if (bits & 2) sides.push([-0.35, 0, -1]);
    if (bits & 4) sides.push([0, -0.5, 0]);
    if (bits & 8) sides.push([0, 0.5, 0]);
    for (const [al, ac, out] of sides) {
      const nx = ac !== 0 ? r.x * Math.sign(ac) : f.x * out;
      const nz = ac !== 0 ? r.z * Math.sign(ac) : f.z * out;
      for (let i = 0; i < 26; i++) {
        const a = rnd(-0.35, 0.35) * sp.length;
        const s = rnd(1, 4);
        this.drops.add({
          x: v.x + f.x * (al * sp.length + (ac !== 0 ? a : 0)) + r.x * (ac * sp.width + (ac === 0 ? rnd(-0.4, 0.4) * sp.width : 0)),
          y: v.y + sp.height * rnd(0.6, 0.9),
          z: v.z + f.z * (al * sp.length + (ac !== 0 ? a : 0)) + r.z * (ac * sp.width + (ac === 0 ? rnd(-0.4, 0.4) * sp.width : 0)),
          vx: nx * s + rnd(-1, 1) + v.vx, vy: rnd(0.5, 3), vz: nz * s + rnd(-1, 1) + v.vz,
          life: rnd(0.5, 1.1), s0: 0.012, alpha: 0.9, drag: 0.3, buoy: -9.8, gy: v.y, r: 1.6, g: 1.7, b: 1.8, stretch: 0.02, wind: 0,
        });
      }
    }
  }

  private heliDownAt = -1;
  private heliCrashAt = -1;
  /** The helicopter wreck as burnCar sees a car (reused). */
  private heliBurn = { x: 0, y: 0, z: 0, vx: 0, vz: 0, heading: 0, spec: { length: 7, width: 2.2, height: 1.6 } };

  /** Flames, embers and smoke on a burning car; returns the light it gives (and places the fire light). */
  private burnCar(v: VehicleState, f: { x: number; z: number }, r: { x: number; z: number }, dt: number, strength: number, spread: number, d2: number, best: number): number {
    const sp = v.spec;
    const len = sp.length;
    const gy = v.y;
    // The engine bay goes first; the fire spreads back over the car.
    const reach = 0.15 + spread * 0.75;
    const nf = poisson(dt * (30 + 60 * strength) * (0.5 + spread));
    for (let i = 0; i < nf; i++) {
      const along = 0.4 - Math.random() * reach;
      const top = along > 0.15 ? 0.75 : 0.95;
      const x = v.x + f.x * len * along + r.x * rnd(-0.4, 0.4) * sp.width;
      const z = v.z + f.z * len * along + r.z * rnd(-0.4, 0.4) * sp.width;
      this.fire.add({
        x, y: v.y + sp.height * top + rnd(0, 0.2), z, vx: v.vx + rnd(-0.3, 0.3), vy: rnd(1.5, 3), vz: v.vz + rnd(-0.3, 0.3),
        life: rnd(0.35, 0.75), s0: rnd(0.45, 0.7) * (0.6 + strength * 0.5), s1: rnd(0.8, 1.3) * (0.6 + strength * 0.6), heat: rnd(0.72, 0.92), cool: 0.5, drag: 1.5, buoy: 3, gy,
        rot: rnd(-0.15, 0.15), spin: 0, wind: 0.5, alpha: 0.55,
      });
    }
    const ns = poisson(dt * (8 + 16 * strength));
    for (let i = 0; i < ns; i++) {
      const along = 0.35 - Math.random() * reach;
      const dark = rnd(0.06, 0.11);
      this.smoke.add({
        x: v.x + f.x * len * along + rnd(-0.5, 0.5), y: v.y + sp.height + rnd(0.6, 1.2), z: v.z + f.z * len * along + rnd(-0.5, 0.5), vx: v.vx * 0.5, vy: rnd(2, 3.5), vz: v.vz * 0.5,
        life: rnd(3, 5.5), s0: rnd(0.8, 1.2), s1: rnd(3.5, 6) * (0.6 + strength * 0.5), alpha: 0.85, heat: 0.14, cool: 0.4, drag: 1, buoy: 2.2, gy,
        r: dark, g: dark, b: dark, wind: 1,
      });
    }
    const ne = poisson(dt * 10 * strength);
    for (let i = 0; i < ne; i++) {
      this.sparks.add({
        x: v.x + f.x * len * rnd(-0.3, 0.4) + rnd(-0.4, 0.4), y: v.y + sp.height, z: v.z + f.z * len * rnd(-0.3, 0.4) + rnd(-0.4, 0.4),
        vx: rnd(-1, 1), vy: rnd(2, 5), vz: rnd(-1, 1), life: rnd(1.2, 2.6), s0: 0.018, heat: rnd(0.7, 0.9), cool: 0.25, drag: 0.6, buoy: 0.6, stretch: 0.06, wind: 1,
      });
    }
    const glow = (30 + 70 * strength) * Math.min(1, 3600 / (d2 + 400));
    if (glow > best) this.fireLight.position.set(v.x + f.x * len * 0.2, v.y + sp.height + 0.8, v.z + f.z * len * 0.2);
    return glow > best ? 30 + 70 * strength : best;
  }

  private addSkid(ax: number, az: number, ya: number, bx: number, bz: number, yb: number, width: number, strength: number): void {
    const i = this.skidI;
    this.skidI = (i + 1) % this.skids.count;
    const flat = Math.hypot(bx - ax, bz - az);
    const len = Math.hypot(flat, yb - ya) + 0.06;
    this.q.setFromEuler(this.e.set(-Math.atan2(yb - ya, flat), Math.atan2(bx - ax, bz - az), 0, 'YXZ'));
    this.m.compose(this.v3.set((ax + bx) / 2, (ya + yb) / 2 + 0.02, (az + bz) / 2), this.q, this.s3.set(width, 1, len));
    this.skids.setMatrixAt(i, this.m);
    this.skids.instanceMatrix.needsUpdate = true;
    const a = this.skidBorn.array as Float32Array;
    a[i * 2] = this.time;
    a[i * 2 + 1] = strength;
    this.skidBorn.needsUpdate = true;
  }

  /** A boat under way: a widening foam trail from the stern and spray off the bow. */
  private boatWake(sim: Simulation, v: VehicleState, f: { x: number; z: number }, r: { x: number; z: number }, dt: number, d2: number): void {
    const speed = Math.hypot(v.vx, v.vz);
    if (speed < 1.5 || d2 > 200 * 200 || v.airborne) {
      this.lastWake.delete(v.id);
      return;
    }
    const level = sim.city.waterLevelAt(v.x, v.z);
    if (level === null) return;
    const len = v.spec.length;
    const k = Math.min(1, speed / 16);
    const sx = v.x - f.x * len * 0.5;
    const sz = v.z - f.z * len * 0.5;
    const last = this.lastWake.get(v.id);
    if (!last || Math.hypot(sx - last.x, sz - last.z) > 0.7) {
      // Churned water behind the stern, and the two arms of the V spreading out from the hull.
      this.addFoam(sx, level, sz, v.spec.width * (0.8 + k * 0.6), 0.5 + 0.5 * k);
      for (const side of [-1, 1]) this.addFoam(v.x + r.x * side * v.spec.width * 0.55, level, v.z + r.z * side * v.spec.width * 0.55, 0.6 + k * 0.6, 0.35 * k);
      this.lastWake.set(v.id, { x: sx, z: sz });
    }
    if (speed > 5 && d2 < 120 * 120) {
      // Bow spray: sheets of droplets thrown up and out on both sides, and a little mist.
      const n = poisson(dt * 120 * k);
      for (let i = 0; i < n; i++) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const bx = v.x + f.x * len * 0.3 + r.x * side * v.spec.width * 0.45;
        const bz = v.z + f.z * len * 0.3 + r.z * side * v.spec.width * 0.45;
        const out = rnd(1.5, 4) * k;
        this.drops.add({
          x: bx, y: level + 0.15, z: bz, vx: v.vx * 0.6 + r.x * side * out, vy: rnd(1.5, 4) * k + 0.5, vz: v.vz * 0.6 + r.z * side * out,
          life: rnd(0.4, 0.8), s0: 0.01, alpha: 0.7, drag: 0.4, buoy: -9.8, gy: level, r: 1.2, stretch: 0.035, wind: 0.2,
        });
      }
      if (Math.random() < dt * 14 * k) {
        const g = rnd(0.8, 0.9);
        this.smoke.add({ x: sx, y: level + 0.4, z: sz, vx: v.vx * 0.3, vy: 0.3, vz: v.vz * 0.3, life: rnd(1, 1.8), s0: 0.6, s1: rnd(2.5, 3.5), alpha: 0.18 * k, drag: 1.5, gy: level, r: g, g, b: g * 1.02, wind: 0.8 });
      }
    }
  }

  /** Boats that sank (no blast; effects.ts decides): set by Effects each frame. */
  sinks: SinkTracker | null = null;
  private sinkP: SinkPose = { pitch: 0, roll: 0, depth: 0, churn: 0, gone: false };
  private lastSinkFoam = new Map<number, number>();

  /** A holed boat going under: foam spreading over the hull, air bubbling up, a little spray as it goes. */
  private sinkingBoat(sim: Simulation, v: VehicleState, f: { x: number; z: number }, t: number, side: number, dt: number): void {
    const sp = sinkPose(t, v.spec.height, v.spec.length, side, this.sinkP);
    const level = sim.city.waterLevelAt(v.x, v.z);
    if (level === null || sp.churn <= 0) {
      this.lastSinkFoam.delete(v.id);
      return;
    }
    const len = v.spec.length;
    const wid = v.spec.width;
    // foam: patches round the hull where the water comes over the sides, a ring as it goes under
    const last = this.lastSinkFoam.get(v.id) ?? -1;
    if (this.time - last > 0.35) {
      this.lastSinkFoam.set(v.id, this.time);
      const u = rnd(-0.5, 0.35) * len;
      this.addFoam(v.x + f.x * u + f.z * rnd(-0.6, 0.6) * wid, level, v.z + f.z * u - f.x * rnd(-0.6, 0.6) * wid, wid * rnd(0.9, 1.6) * (sp.gone ? 1.6 : 1), 0.45 + 0.4 * sp.churn);
    }
    // bubbles breaking the surface: short hops of droplets
    const n = poisson(dt * 70 * sp.churn);
    for (let i = 0; i < n; i++) {
      const u = rnd(-0.5, 0.3) * len;
      const w = rnd(-0.5, 0.5) * wid;
      this.drops.add({
        x: v.x + f.x * u + f.z * w, y: level + 0.03, z: v.z + f.z * u - f.x * w, vx: rnd(-0.4, 0.4), vy: rnd(0.8, 2.2), vz: rnd(-0.4, 0.4),
        life: rnd(0.25, 0.5), s0: 0.012, alpha: 0.6, drag: 0.5, buoy: -9.8, gy: level, r: 1.1, stretch: 0.02, wind: 0.1,
      });
    }
  }

  private addFoam(x: number, y: number, z: number, size: number, strength: number): void {
    const i = this.foamI;
    this.foamI = (i + 1) % this.foam.count;
    this.m.compose(this.v3.set(x, y + 0.03, z), this.q.setFromEuler(this.e.set(0, Math.random() * 6.28, 0, 'XYZ')), this.s3.set(size, 1, size));
    this.foam.setMatrixAt(i, this.m);
    this.foam.instanceMatrix.needsUpdate = true;
    const a = this.foamA.array as Float32Array;
    a[i * 3] = this.time;
    a[i * 3 + 1] = strength;
    a[i * 3 + 2] = Math.random();
    this.foamA.needsUpdate = true;
  }

  // ---------------------------------------------------------------- weather

  private weather(sim: Simulation, dt: number, cam: THREE.Vector3): void {
    const w = sim.weather;
    const city = sim.city;
    // (Splashes keep off roofs and so out of every building: rainFloor without roofs. Mist doesn't.)
    const rain = w.kind === 'rain' ? w.intensity : 0;
    if (rain > 0.05) {
      // Splashes on the ground round the camera.
      const n = poisson(dt * 1100 * rain);
      for (let i = 0; i < n && this.drops.free > 50; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = Math.sqrt(Math.random()) * 24;
        const x = cam.x + Math.cos(a) * d;
        const z = cam.z + Math.sin(a) * d;
        // On the ground, the water or a bridge deck as drawn (not the street-level terrain over a canal).
        const fy = rainFloor(city, x, z, false);
        if (fy === -Infinity || (this.cover && !this.cover.open(x, fy, z))) continue;
        this.splash(x, fy, z, 1);
      }
      // Drops bouncing off cars.
      for (const v of sim.vehicles) {
        const dx = v.x - cam.x;
        const dz = v.z - cam.z;
        if (dx * dx + dz * dz > 30 * 30 || v.spec.body === 'boat' || v.spec.body === 'bike') continue;
        const m = poisson(dt * 90 * rain * (v.spec.length * v.spec.width) / 8);
        const f = forward(v.heading);
        const r = right(v.heading);
        for (let i = 0; i < m; i++) {
          const along = rnd(-0.45, 0.45);
          const side = rnd(-0.42, 0.42);
          // Roof in the middle, bonnet and boot lower.
          const h = Math.abs(along) < 0.22 ? 1 : 0.72;
          this.splash(v.x + f.x * along * v.spec.length + r.x * side * v.spec.width, v.y + v.spec.height * h, v.z + f.z * along * v.spec.length + r.z * side * v.spec.width, 1.3);
        }
      }
      // Mist hanging in heavy rain.
      if (rain * (1 - this.indoor) > 0.4 && Math.random() < dt * 5 * rain) {
        const a = Math.random() * Math.PI * 2;
        const d = rnd(10, 70);
        const x = cam.x + Math.cos(a) * d;
        const z = cam.z + Math.sin(a) * d;
        const g = rnd(0.75, 0.85);
        this.smoke.add({ x, y: city.terrain(x, z) + rnd(1, 5), z, life: rnd(8, 12), s0: rnd(8, 12), s1: rnd(16, 24), alpha: 0.07 * rain, drag: 0.4, gy: city.terrain(x, z), r: g, g, b: g * 1.03, wind: 1 });
      }
    }
    // Fog banks: big low drifts of mist.
    const fog = w.kind === 'fog' ? w.intensity : 0;
    if (fog > 0.1 && Math.random() < dt * 5 * fog) {
      const a = Math.random() * Math.PI * 2;
      const d = rnd(20, 150);
      const x = cam.x + Math.cos(a) * d;
      const z = cam.z + Math.sin(a) * d;
      const gy = city.terrain(x, z);
      const g = rnd(0.82, 0.9);
      this.smoke.add({ x, y: gy + rnd(1, 7), z, life: rnd(14, 22), s0: rnd(18, 26), s1: rnd(30, 45), alpha: 0.13 * fog, drag: 0.3, gy, r: g, g, b: g * 1.02, wind: 0.7 });
    }
  }

  private splash(x: number, y: number, z: number, k: number): void {
    const n = 2 + Math.floor(Math.random() * 3);
    for (let j = 0; j < n; j++) {
      const a = Math.random() * Math.PI * 2;
      const s = rnd(0.3, 0.9) * k;
      this.drops.add({ x, y: y + 0.01, z, vx: Math.cos(a) * s, vy: rnd(1, 2.2) * k, vz: Math.sin(a) * s, life: rnd(0.16, 0.32), s0: 0.007, alpha: 0.7, drag: 0.2, buoy: -9.8, gy: y - 0.1, r: 1, stretch: 0.035, wind: 0 });
    }
  }

  private drawRain(rain: number, cam: THREE.Vector3): void {
    // (Indoors too: the streaks are cut at walls and roofs, rainCover.ts.)
    const amount = rain;
    // Ease the streak count so it doesn't pop.
    this.rainShown += (amount - this.rainShown) * 0.05;
    const n = Math.floor(this.rainN * Math.min(1, this.rainShown * 1.2));
    this.rain.visible = n > 50;
    if (!this.rain.visible) return;
    (this.rain.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
    const u = this.rainU;
    u.uCam.value.set(cam.x, cam.y + 2, cam.z);
    u.uVel.value.set(this.wind.x * 0.6, -9.5, this.wind.z * 0.6);
    u.uAmount.value = 0.6 + 0.4 * this.rainShown;
  }
}

/** A random unit vector, biased up when minY > -1 (y >= minY). */
function dir3(minY: number): [number, number, number] {
  for (;;) {
    const x = rnd(-1, 1);
    const y = rnd(-1, 1);
    const z = rnd(-1, 1);
    const l = Math.hypot(x, y, z);
    if (l > 1 || l < 0.05) continue;
    if (y / l < minY) continue;
    return [x / l, y / l, z / l];
  }
}

/** How many events happen this frame at an average count of `mean`. */
function poisson(mean: number): number {
  let n = Math.floor(mean);
  if (Math.random() < mean - n) n++;
  return n;
}
