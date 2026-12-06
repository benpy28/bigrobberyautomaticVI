/**
 * Ultra: temporal anti-aliasing (renderer-only).
 *
 * The projection is jittered by a sub-pixel Halton(2,3) offset every frame; this pass blends the new
 * frame into a history re-projected with last frame's camera (from the depth buffer), sampled with a
 * Catmull-Rom filter so it stays sharp. The history is clipped to the colour range of the new frame's
 * 3x3 neighbourhood (variance clipping in YCoCg), which stops ghosting behind moving cars and people
 * (there are no per-object motion vectors), and blended in a tone-mapped space so bright lamps and
 * sun glints don't flicker. It runs on the HDR frame before depth of field, motion blur and bloom, so
 * shading shimmer on fine facade and pavement detail, the AO and the indirect light all settle.
 */
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const TAA_FRAG = /* glsl */ `
  uniform sampler2D tCur;
  uniform sampler2D tHist;
  uniform sampler2D tDepth;
  uniform sampler2D tExposure;
  uniform mat4 uProjInv, uCamWorld, uPrevViewProj;
  uniform vec2 uTexel;
  uniform float uReset;
  varying vec2 vUv;

  vec3 toYCoCg(vec3 c) { return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0.0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25))); }
  vec3 fromYCoCg(vec3 c) { return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }

  // Catmull-Rom with 5 bilinear taps.
  vec3 histSample(vec2 uv) {
    vec2 res = 1.0 / uTexel;
    vec2 sp = uv * res;
    vec2 tc = floor(sp - 0.5) + 0.5;
    vec2 f = sp - tc;
    vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
    vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
    vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
    vec2 w3 = f * f * (-0.5 + 0.5 * f);
    vec2 w12 = w1 + w2;
    vec2 tc0 = (tc - 1.0) * uTexel;
    vec2 tc3 = (tc + 2.0) * uTexel;
    vec2 tc12 = (tc + w2 / w12) * uTexel;
    vec3 c = texture2D(tHist, vec2(tc12.x, tc0.y)).rgb * (w12.x * w0.y)
      + texture2D(tHist, vec2(tc0.x, tc12.y)).rgb * (w0.x * w12.y)
      + texture2D(tHist, tc12).rgb * (w12.x * w12.y)
      + texture2D(tHist, vec2(tc3.x, tc12.y)).rgb * (w3.x * w12.y)
      + texture2D(tHist, vec2(tc12.x, tc3.y)).rgb * (w12.x * w3.y);
    float wsum = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
    return max(c / wsum, 0.0);
  }

  void main() {
    float ex = exp2(texture2D(tExposure, vec2(0.5)).r);
    vec3 cur = texture2D(tCur, vUv).rgb;
    // Neighbourhood statistics, in a tone-mapped YCoCg space.
    vec3 m1 = vec3(0.0);
    vec3 m2 = vec3(0.0);
    vec3 mn = vec3(1e9);
    vec3 mx = vec3(-1e9);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec3 c = texture2D(tCur, vUv + vec2(float(x), float(y)) * uTexel).rgb * ex;
      c = toYCoCg(c / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))));
      m1 += c;
      m2 += c * c;
      mn = min(mn, c);
      mx = max(mx, c);
    }
    m1 /= 9.0;
    m2 /= 9.0;
    vec3 sigma = sqrt(max(m2 - m1 * m1, 0.0));

    float d = texture2D(tDepth, vUv).x;
    vec4 v = uProjInv * vec4(vUv * 2.0 - 1.0, min(d, 0.999999) * 2.0 - 1.0, 1.0);
    vec3 W = (uCamWorld * vec4(v.xyz / v.w, 1.0)).xyz;
    vec4 pc = uPrevViewProj * vec4(W, 1.0);
    vec2 puv = pc.xy / pc.w * 0.5 + 0.5;
    bool inside = pc.w > 0.0 && all(greaterThan(puv, vec2(0.0))) && all(lessThan(puv, vec2(1.0)));

    vec3 cT = cur * ex;
    float lc = dot(cT, vec3(0.2126, 0.7152, 0.0722));
    vec3 cY = toYCoCg(cT / (1.0 + lc));
    vec3 outY = cY;
    if (inside && uReset < 0.5) {
      vec3 h = histSample(puv) * ex;
      vec3 hY = toYCoCg(h / (1.0 + dot(h, vec3(0.2126, 0.7152, 0.0722))));
      // Variance clip (gamma 1.25), intersected with the min/max box.
      vec3 bmin = max(mn, m1 - 1.25 * sigma);
      vec3 bmax = min(mx, m1 + 1.25 * sigma);
      vec3 cen = 0.5 * (bmax + bmin);
      vec3 ext = max(0.5 * (bmax - bmin), 1e-5);
      vec3 off = hY - cen;
      vec3 ts = abs(off / ext);
      float tm = max(ts.x, max(ts.y, ts.z));
      vec3 hc = tm > 1.0 ? cen + off / tm : hY;
      // Faster blend while the camera moves a lot (less smearing), slower when still (cleaner).
      float vel = length((vUv - puv) / uTexel);
      float alpha = mix(0.08, 0.2, smoothstep(2.0, 30.0, vel));
      // Less of the history where it had to be clipped hard (a disocclusion).
      alpha = mix(alpha, 0.35, smoothstep(1.5, 4.0, tm));
      outY = mix(hc, cY, alpha);
    }
    vec3 o = fromYCoCg(outY);
    // Undo the tone-mapped weighting.
    o = o / max(1.0 - dot(o, vec3(0.2126, 0.7152, 0.0722)), 1e-3) / ex;
    o = clamp(o, 0.0, 6e4);
    if (any(isnan(o)) || any(isinf(o))) o = cur;
    gl_FragColor = vec4(o, 1.0);
  }
`;

const COPY_FRAG = /* glsl */ `
  uniform sampler2D tIn;
  varying vec2 vUv;
  void main() { gl_FragColor = texture2D(tIn, vUv); }
`;

/** Halton sequence (base b), for sub-pixel jitter. */
function halton(i: number, b: number): number {
  let f = 1;
  let r = 0;
  while (i > 0) {
    f /= b;
    r += f * (i % b);
    i = Math.floor(i / b);
  }
  return r;
}

export class TAAPass extends Pass {
  private hist = [0, 1].map(
    () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }),
  );
  private cur = 0;
  private reset = true;
  private mat = new THREE.ShaderMaterial({
    uniforms: {
      tCur: { value: null },
      tHist: { value: null },
      tDepth: { value: null },
      tExposure: { value: null },
      uProjInv: { value: new THREE.Matrix4() },
      uCamWorld: { value: new THREE.Matrix4() },
      uPrevViewProj: { value: new THREE.Matrix4() },
      uTexel: { value: new THREE.Vector2(1, 1) },
      uReset: { value: 1 },
    },
    vertexShader: VERT,
    fragmentShader: TAA_FRAG,
    depthTest: false,
    depthWrite: false,
  });
  private copyMat = new THREE.ShaderMaterial({ uniforms: { tIn: { value: null } }, vertexShader: VERT, fragmentShader: COPY_FRAG, depthTest: false, depthWrite: false });
  private quad = new FullScreenQuad(this.mat);
  private copyQuad = new FullScreenQuad(this.copyMat);
  private index = 0;

  depth: THREE.Texture | null = null;
  exposure: THREE.Texture | null = null;
  readonly projInv = new THREE.Matrix4();
  readonly camWorld = new THREE.Matrix4();
  readonly prevViewProj = new THREE.Matrix4();

  /** The jitter for this frame in pixels (-0.5..0.5). */
  readonly jitter = new THREE.Vector2();

  constructor() {
    super();
  }

  /** Advance the jitter sequence (call once per frame, before rendering). */
  nextJitter(): THREE.Vector2 {
    this.index = (this.index % 8) + 1;
    return this.jitter.set(halton(this.index, 2) - 0.5, halton(this.index, 3) - 0.5);
  }

  resetHistory(): void {
    this.reset = true;
  }

  setSize(width: number, height: number): void {
    for (const h of this.hist) h.setSize(width, height);
    (this.mat.uniforms.uTexel.value as THREE.Vector2).set(1 / width, 1 / height);
    this.reset = true;
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const u = this.mat.uniforms;
    const prev = this.hist[this.cur];
    this.cur = 1 - this.cur;
    u.tCur.value = readBuffer.texture;
    u.tHist.value = prev.texture;
    u.tDepth.value = this.depth;
    u.tExposure.value = this.exposure;
    (u.uProjInv.value as THREE.Matrix4).copy(this.projInv);
    (u.uCamWorld.value as THREE.Matrix4).copy(this.camWorld);
    (u.uPrevViewProj.value as THREE.Matrix4).copy(this.prevViewProj);
    u.uReset.value = this.reset ? 1 : 0;
    this.reset = false;
    renderer.setRenderTarget(this.hist[this.cur]);
    this.quad.render(renderer);
    this.copyMat.uniforms.tIn.value = this.hist[this.cur].texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.copyQuad.render(renderer);
  }

  dispose(): void {
    for (const h of this.hist) h.dispose();
    this.mat.dispose();
    this.copyMat.dispose();
    this.quad.dispose();
    this.copyQuad.dispose();
  }
}
