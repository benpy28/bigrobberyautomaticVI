/**
 * Ultra: screen-space indirect light (renderer-only).
 *
 * Half resolution. Each pixel casts two cosine-weighted rays a few metres into the depth buffer. A ray
 * that hits something brings back that surface's lit colour (sunlit tarmac bounces warm light up into
 * a shaded facade, a lit shopfront onto the pavement, lamp pools onto walls at night). A ray that hits
 * something further than GTAO's reach also takes away the sky light the reflection map assumed from
 * that direction, so street canyons, arcades and the undersides of awnings darken where they should
 * ("directional occlusion"). Missed rays change nothing: the sky light is already in the shading.
 *
 * The result is accumulated over frames (re-projected with last frame's camera, rejected where the
 * depth doesn't match: disocclusions, moving things) and smoothed with a depth/normal-aware a-trous
 * filter. The composite (ultra.ts) multiplies it by an albedo estimate.
 */
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { SKY_AIR_GLSL, setSkyAir, skyAirUniforms } from './atmosphere_glsl';
import type { AtmosState } from './skyPhysical';

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const COMMON = /* glsl */ `
  #include <packing>
  uniform sampler2D tDepth;
  uniform sampler2D tNormal;
  uniform mat4 uProj, uProjInv, uCamWorld;
  uniform float uNear, uFar;
  float rawDepth(vec2 uv) { return texture2D(tDepth, uv).x; }
  float viewZ(float d) { return perspectiveDepthToViewZ(d, uNear, uFar); }
  vec3 viewPos(vec2 uv, float d) {
    vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    return v.xyz / v.w;
  }
  vec3 viewNormal(vec2 uv) { return normalize(texture2D(tNormal, uv).xyz * 2.0 - 1.0); }
`;

const TRACE_FRAG = /* glsl */ `
  ${COMMON}
  ${SKY_AIR_GLSL}
  uniform sampler2D tColor;
  uniform sampler2D tExposure;
  uniform vec2 uSize;
  uniform float uFrame, uRadius;
  uniform vec3 uGround;
  varying vec2 vUv;

  // What the reflection map holds in a direction: the sky above the horizon, the lit ground below.
  vec3 envAir(vec3 dir) {
    vec3 s = skyAir(dir);
    return mix(s, uGround + s * 0.3, smoothstep(0.0, -0.06, dir.y));
  }

  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

  void main() {
    float d = rawDepth(vUv);
    if (d >= 0.99999) { gl_FragColor = vec4(0.0); return; }
    vec3 P = viewPos(vUv, d);
    vec3 N = viewNormal(vUv);
    if (dot(N, -P) < 0.0) N = -N;
    float zc = -P.z;
    // Frisvad basis round the normal.
    float s = N.z >= 0.0 ? 1.0 : -1.0;
    float a = -1.0 / (s + N.z);
    float b = N.x * N.y * a;
    vec3 T = vec3(1.0 + s * N.x * N.x * a, s * b, -s * N.x);
    vec3 B = vec3(b, s + N.y * N.y * a, -N.y);
    vec2 px = gl_FragCoord.xy;
    float fr = mod(uFrame, 64.0);
    float j0 = ign(px + 5.588238 * fr);
    float j1 = ign(px.yx + 7.1234 * fr + 13.0);
    float j2 = ign(px + 3.1337 * fr + 41.0);
    float maxL = 12.0 / exp2(texture2D(tExposure, vec2(0.5)).r);
    // Reach: a street's width up close, shorter far away (fewer pixels to march through).
    float R = uRadius * mix(1.0, 0.5, smoothstep(40.0, 250.0, zc));
    vec3 O = P + N * (0.04 + zc * 0.002);
    vec3 acc = vec3(0.0);
    const int RAYS = 2;
    const int STEPS = 10;
    for (int r = 0; r < RAYS; r++) {
      float u1 = fract(j0 + float(r) * 0.5);
      float u2 = fract(j1 + float(r) * 0.618034);
      float rr = sqrt(u1);
      float ph = 6.2831853 * u2;
      vec3 dir = normalize(T * (rr * cos(ph)) + B * (rr * sin(ph)) + N * sqrt(max(0.0, 1.0 - u1)));
      for (int i = 0; i < STEPS; i++) {
        float f = (float(i) + j2) / float(STEPS);
        float t = max(0.06, R * f * f);
        vec3 Q = O + dir * t;
        vec4 c = uProj * vec4(Q, 1.0);
        if (c.w <= 0.0) break;
        vec2 suv = c.xy / c.w * 0.5 + 0.5;
        if (any(lessThan(suv, vec2(0.0))) || any(greaterThan(suv, vec2(1.0)))) break;
        float sd = rawDepth(suv);
        if (sd >= 0.99999) continue;
        float dz = viewZ(sd) - Q.z;
        if (dz > 0.0 && dz < 0.6 + t * 0.35) {
          vec3 L = texture2D(tColor, suv).rgb;
          // Half-float glows can overflow: keep only finite, bounded light.
          if (any(isnan(L)) || any(isinf(L))) L = vec3(0.0);
          L = clamp(L, 0.0, maxL);
          float l = skyLuma(L);
          L *= min(1.0, maxL / max(l, 1e-5));
          // GTAO covers the first metre or so of occlusion; past it the hit hides that part of the sky.
          vec3 dirW = mat3(uCamWorld) * dir;
          L -= envAir(dirW) * (0.7 * smoothstep(0.8, 2.0, t));
          acc += L;
          break;
        }
      }
    }
    vec3 res = acc / float(RAYS);
    if (any(isnan(res)) || any(isinf(res))) res = vec3(0.0);
    gl_FragColor = vec4(res, 1.0);
  }
`;

const TEMPORAL_FRAG = /* glsl */ `
  ${COMMON}
  uniform sampler2D tCur;
  uniform sampler2D tHist;
  uniform mat4 uPrevViewProj;
  uniform float uReset;
  varying vec2 vUv;
  void main() {
    float d = rawDepth(vUv);
    if (d >= 0.99999) { gl_FragColor = vec4(0.0, 0.0, 0.0, uFar); return; }
    vec3 P = viewPos(vUv, d);
    vec3 W = (uCamWorld * vec4(P, 1.0)).xyz;
    vec4 pc = uPrevViewProj * vec4(W, 1.0);
    vec2 puv = pc.xy / pc.w * 0.5 + 0.5;
    vec3 cur = texture2D(tCur, vUv).rgb;
    vec4 hist = texture2D(tHist, puv);
    if (any(isnan(hist)) || any(isinf(hist))) hist = vec4(cur, 0.0);
    bool inside = all(greaterThan(puv, vec2(0.002))) && all(lessThan(puv, vec2(0.998))) && pc.w > 0.0;
    float match = abs(hist.a - pc.w) / max(pc.w, 0.1);
    float valid = (inside && uReset < 0.5) ? 1.0 - smoothstep(0.03, 0.08, match) : 0.0;
    // ~12 frames of memory when the history is good.
    float alpha = mix(1.0, 0.08, valid);
    vec3 outc = mix(hist.rgb, cur, alpha);
    if (any(isnan(outc)) || any(isinf(outc))) outc = vec3(0.0);
    gl_FragColor = vec4(outc, -P.z);
  }
`;

const ATROUS_FRAG = /* glsl */ `
  ${COMMON}
  uniform sampler2D tIn;
  uniform vec2 uTexel;
  uniform float uStep;
  varying vec2 vUv;
  void main() {
    float d0 = rawDepth(vUv);
    vec4 c0 = texture2D(tIn, vUv);
    if (d0 >= 0.99999) { gl_FragColor = c0; return; }
    float z0 = -viewZ(d0);
    vec3 n0 = viewNormal(vUv);
    vec3 acc = vec3(0.0);
    float wsum = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 uv = vUv + o * uTexel * uStep;
      float k = (x == 0 ? 0.5 : 0.25) * (y == 0 ? 0.5 : 0.25);
      float dz = rawDepth(uv);
      float z = dz >= 0.99999 ? uFar : -viewZ(dz);
      float wz = exp(-abs(z - z0) / (z0 * 0.03 + 0.05));
      float wn = pow(max(dot(viewNormal(uv), n0), 0.0), 12.0);
      float w = k * wz * wn;
      acc += texture2D(tIn, uv).rgb * w;
      wsum += w;
    }
    vec3 res = acc / max(wsum, 1e-4);
    if (any(isnan(res)) || any(isinf(res))) res = vec3(0.0);
    gl_FragColor = vec4(res, c0.a);
  }
`;

function rt(w: number, h: number): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
}

export class GIPass extends Pass {
  private w = 1;
  private h = 1;
  private raw = rt(1, 1);
  private hist = [rt(1, 1), rt(1, 1)];
  private tmp = rt(1, 1);
  private out = rt(1, 1);
  private cur = 0;
  private frame = 0;
  private reset = true;
  private common = () => ({
    tDepth: { value: null as THREE.Texture | null },
    tNormal: { value: null as THREE.Texture | null },
    uProj: { value: new THREE.Matrix4() },
    uProjInv: { value: new THREE.Matrix4() },
    uCamWorld: { value: new THREE.Matrix4() },
    uNear: { value: 0.1 },
    uFar: { value: 1000 },
  });
  private traceMat = new THREE.ShaderMaterial({
    uniforms: {
      ...this.common(),
      ...skyAirUniforms(),
      tColor: { value: null },
      tExposure: { value: null },
      uSize: { value: new THREE.Vector2() },
      uFrame: { value: 0 },
      uRadius: { value: 14 },
      uGround: { value: new THREE.Color() },
    },
    vertexShader: VERT,
    fragmentShader: TRACE_FRAG,
    depthTest: false,
    depthWrite: false,
  });
  private temporalMat = new THREE.ShaderMaterial({
    uniforms: { ...this.common(), tCur: { value: null }, tHist: { value: null }, uPrevViewProj: { value: new THREE.Matrix4() }, uReset: { value: 1 } },
    vertexShader: VERT,
    fragmentShader: TEMPORAL_FRAG,
    depthTest: false,
    depthWrite: false,
  });
  private atrousMat = new THREE.ShaderMaterial({
    uniforms: { ...this.common(), tIn: { value: null }, uTexel: { value: new THREE.Vector2() }, uStep: { value: 1 } },
    vertexShader: VERT,
    fragmentShader: ATROUS_FRAG,
    depthTest: false,
    depthWrite: false,
  });
  private quad = new FullScreenQuad(this.traceMat);

  // Set by the pipeline each frame.
  depth: THREE.Texture | null = null;
  normal: THREE.Texture | null = null;
  exposure: THREE.Texture | null = null;
  readonly proj = new THREE.Matrix4();
  readonly projInv = new THREE.Matrix4();
  readonly camWorld = new THREE.Matrix4();
  readonly prevViewProj = new THREE.Matrix4();
  near = 0.1;
  far = 1000;
  atmos: AtmosState | null = null;

  constructor() {
    super();
    this.needsSwap = false;
  }

  /** The smoothed indirect light (half resolution, linear-filtered). */
  get texture(): THREE.Texture {
    return this.out.texture;
  }

  resetHistory(): void {
    this.reset = true;
  }

  setSize(width: number, height: number): void {
    this.w = Math.max(1, Math.floor(width / 2));
    this.h = Math.max(1, Math.floor(height / 2));
    for (const t of [this.raw, this.tmp, this.out, ...this.hist]) t.setSize(this.w, this.h);
    this.reset = true;
  }

  private setCommon(m: THREE.ShaderMaterial): void {
    const u = m.uniforms;
    u.tDepth.value = this.depth;
    u.tNormal.value = this.normal;
    (u.uProj.value as THREE.Matrix4).copy(this.proj);
    (u.uProjInv.value as THREE.Matrix4).copy(this.projInv);
    (u.uCamWorld.value as THREE.Matrix4).copy(this.camWorld);
    u.uNear.value = this.near;
    u.uFar.value = this.far;
  }

  private draw(renderer: THREE.WebGLRenderer, m: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget): void {
    this.quad.material = m;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }

  render(renderer: THREE.WebGLRenderer, _w: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    if (!this.depth || !this.normal || !this.atmos) return;
    this.frame++;
    // Trace.
    const tm = this.traceMat;
    this.setCommon(tm);
    setSkyAir(tm.uniforms, this.atmos);
    (tm.uniforms.uGround.value as THREE.Color).copy(this.atmos.ground);
    tm.uniforms.tColor.value = readBuffer.texture;
    tm.uniforms.tExposure.value = this.exposure;
    (tm.uniforms.uSize.value as THREE.Vector2).set(this.w, this.h);
    tm.uniforms.uFrame.value = this.frame;
    this.draw(renderer, tm, this.raw);
    // Accumulate.
    const prev = this.hist[this.cur];
    this.cur = 1 - this.cur;
    const te = this.temporalMat;
    this.setCommon(te);
    te.uniforms.tCur.value = this.raw.texture;
    te.uniforms.tHist.value = prev.texture;
    (te.uniforms.uPrevViewProj.value as THREE.Matrix4).copy(this.prevViewProj);
    te.uniforms.uReset.value = this.reset ? 1 : 0;
    this.draw(renderer, te, this.hist[this.cur]);
    this.reset = false;
    // Smooth (two a-trous passes; the history keeps the unsmoothed signal).
    const at = this.atrousMat;
    this.setCommon(at);
    (at.uniforms.uTexel.value as THREE.Vector2).set(1 / this.w, 1 / this.h);
    at.uniforms.tIn.value = this.hist[this.cur].texture;
    at.uniforms.uStep.value = 1;
    this.draw(renderer, at, this.tmp);
    at.uniforms.tIn.value = this.tmp.texture;
    at.uniforms.uStep.value = 2;
    this.draw(renderer, at, this.out);
  }

  dispose(): void {
    for (const t of [this.raw, this.tmp, this.out, ...this.hist]) t.dispose();
    this.traceMat.dispose();
    this.temporalMat.dispose();
    this.atrousMat.dispose();
    this.quad.dispose();
  }
}
