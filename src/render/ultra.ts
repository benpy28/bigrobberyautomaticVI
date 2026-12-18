/**
 * Ultra graphics: a photographic post-processing chain for strong GPUs.
 * Renderer-only (reads nothing it writes back to the simulation).
 *
 *   scene (4x MSAA, half-float HDR, physical light units, sub-pixel jitter for TAA)
 *   -> GTAO ambient occlusion (contact shadows in corners, under cars, round furniture); its depth and
 *      view normals feed everything after
 *   -> metering: centre-weighted log-average luminance, eye adaptation in a 1x1 target (all on the GPU)
 *   -> indirect light (ssgi.ts): half-res screen-space bounce + directional occlusion, accumulated
 *   -> "light": AO on the indirect light only, bounce, wet-road reflections, aerial perspective
 *   -> TAA (taa.ts): settles shimmer on fine detail and the noise of the passes above
 *   -> "film": depth of field, camera motion blur, exposure
 *   -> HDR bloom (a little glare round lamps, sirens and the sun)
 *   -> "camera": light sharpening, white balance, AgX tone curve with a gentle look, night vision
 *      shift, vignette, grain, faint lateral fringing at the edges, letterbox for cinematic mode
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { SKY_AIR_GLSL, setSkyAir, skyAirUniforms } from './atmosphere_glsl';
import { GROUND_MARK_GLSL } from './groundMark';
import { BEAM_GLSL, beamUniforms, type BeamUniforms } from './heliBeam';
import { GIPass } from './ssgi';
import { newOwnCar, OWN_CAR_GLSL, ownCarUniforms, setOwnCar, TAAPass, type OwnCar } from './taa';
import { prof } from './frameProfiler';
import type { AtmosState } from './skyPhysical';
import { POST_PASSES, type PassId } from './bootTrail';
import { DAY_LOOK, dayMix, NIGHT_LOOK } from './dayLook';

/** Mid-grey the exposure aims for at L_REF, a daylight scene luminance. */
const KEY = 0.2;
const L_REF = 0.3;
/**
 * How much of a darker light level the exposure makes up for: 0.3 over the day/night cycle (night is
 * ~20x darker than noon but only shows ~2.5x darker: it stays night), 0.7 for what the meter sees on
 * screen at a given time (a shady street, a dark interior), up to a stop down or 1.3 stops up.
 */
const ADAPT_TIME = 0.3;
const ADAPT_VIEW = 0.7;

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** Centre-weighted log luminance of the HDR frame into a small target. */
const MeterShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null } },
  vertexShader: VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec2 px = vec2(1.0 / 64.0, 1.0 / 36.0);
      float acc = 0.0;
      for (int j = 0; j < 3; j++) for (int i = 0; i < 3; i++) {
        vec2 o = (vec2(float(i), float(j)) - 1.0) * px * 0.33;
        vec3 c = texture2D(tDiffuse, vUv + o).rgb;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        acc += log2(clamp(l, 1e-4, 64.0));
      }
      acc /= 9.0;
      vec2 d = (vUv - vec2(0.5, 0.45)) * vec2(1.6, 1.0);
      float w = exp(-dot(d, d) * 5.0) + 0.15;
      gl_FragColor = vec4(acc * w, w, 0.0, 1.0);
    }`,
};

/** Eye adaptation: average the meter, move the exposure towards its target at a human pace. */
const AdaptShader = {
  uniforms: {
    tMeter: { value: null as THREE.Texture | null },
    tPrev: { value: null as THREE.Texture | null },
    uDt: { value: 0.016 },
    uReset: { value: 1 },
    uAnchor: { value: 1 },
    uKeyLum: { value: 0.3 },
    uAdaptView: { value: ADAPT_VIEW },
  },
  vertexShader: VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tMeter;
    uniform sampler2D tPrev;
    uniform float uDt, uReset, uAnchor, uKeyLum, uAdaptView;
    varying vec2 vUv;
    void main() {
      float s = 0.0;
      float w = 0.0;
      // texelFetch, not texture2D: a sampled read in a loop makes the D3D compiler (ANGLE on Windows)
      // unroll all 2304 reads, which took seconds to compile.
      for (int y = 0; y < 36; y++) for (int x = 0; x < 64; x++) {
        vec2 m = texelFetch(tMeter, ivec2(x, y), 0).rg;
        s += m.r;
        w += m.g;
      }
      float avgLog = s / max(w, 1e-4);
      // The anchor is right for an average view at this light level; the meter opens up or stops down
      // from it for what is actually on screen (partially, and at most about a stop).
      float anchor = log2(uAnchor);
      float target = anchor - uAdaptView * (avgLog - log2(uKeyLum));
      target = clamp(target, anchor - 1.0, anchor + 1.3);
      float prev = texture2D(tPrev, vec2(0.5)).r;
      // Eyes open up slowly and stop down quickly.
      float rate = target > prev ? 1.1 : 2.6;
      float ev = uReset > 0.5 ? target : mix(prev, target, 1.0 - exp(-uDt * rate));
      gl_FragColor = vec4(ev, avgLog, 0.0, 1.0);
    }`,
};

class MeterPass extends Pass {
  readonly meterRT = new THREE.WebGLRenderTarget(64, 36, { type: THREE.HalfFloatType, depthBuffer: false });
  // The exposure (log2, about -16..16) is kept in a 1x1 float target. Phones get a half-float one:
  // rendering into RGBA32F needs EXT_color_buffer_float, the one 32-bit float colour attachment in the
  // whole chain, and WebKit on Metal has had trouble with 32-bit float targets; half float keeps the
  // exposure to ~0.01 stop, far below anything visible.
  private adapt: THREE.WebGLRenderTarget[];
  private cur = 0;
  private meterQuad = new FullScreenQuad(new THREE.ShaderMaterial(MeterShader));
  private adaptMat = new THREE.ShaderMaterial(AdaptShader);
  private adaptQuad = new FullScreenQuad(this.adaptMat);
  dt = 0.016;
  anchor = 1;
  keyLum = 0.3;
  adaptView = ADAPT_VIEW;
  reset = true;

  constructor(half = false) {
    super();
    this.needsSwap = false;
    const type = half ? THREE.HalfFloatType : THREE.FloatType;
    this.adapt = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
  }
  /** The current exposure, as log2 in the red channel of a 1x1 float target. */
  get exposure(): THREE.Texture {
    return this.adapt[this.cur].texture;
  }
  render(renderer: THREE.WebGLRenderer, _w: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    (this.meterQuad.material as THREE.ShaderMaterial).uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.meterRT);
    this.meterQuad.render(renderer);
    const prev = this.adapt[this.cur];
    this.cur = 1 - this.cur;
    const u = this.adaptMat.uniforms;
    u.tMeter.value = this.meterRT.texture;
    u.tPrev.value = prev.texture;
    u.uDt.value = Math.min(this.dt, 0.25);
    u.uReset.value = this.reset ? 1 : 0;
    u.uAnchor.value = this.anchor;
    u.uKeyLum.value = this.keyLum;
    u.uAdaptView.value = this.adaptView;
    renderer.setRenderTarget(this.adapt[this.cur]);
    this.adaptQuad.render(renderer);
    this.reset = false;
  }
  dispose(): void {
    this.meterRT.dispose();
    for (const a of this.adapt) a.dispose();
  }
}


/**
 * The scene, drawn into its own 4x multisampled HDR target and resolved into the chain: only this
 * pass pays for MSAA, every pass after it works on plain single-sample targets.
 */
class ScenePass extends Pass {
  readonly target: THREE.WebGLRenderTarget;
  private copy = new FullScreenQuad(
    new THREE.ShaderMaterial({
      uniforms: { tIn: { value: null } },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `uniform sampler2D tIn; varying vec2 vUv; void main() { gl_FragColor = texture2D(tIn, vUv); }`,
      depthTest: false,
      depthWrite: false,
    }),
  );
  constructor(private readonly scene: THREE.Scene, private readonly camera: THREE.Camera, samples: number) {
    super();
    // Its depth is resolved into a texture too: the AO, bounce light, reflections, haze, TAA and
    // depth of field all read it (there is no second scene render for a depth/normal buffer).
    const depthTexture = new THREE.DepthTexture(1, 1);
    depthTexture.type = THREE.UnsignedIntType;
    depthTexture.minFilter = depthTexture.magFilter = THREE.NearestFilter;
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, depthTexture });
  }
  get depthTexture(): THREE.DepthTexture {
    return this.target.depthTexture!;
  }
  setSize(w: number, h: number): void {
    this.target.setSize(w, h);
  }
  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget): void {
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    // F3 debug screen: everything after the scene render is the post chain.
    prof.mark('post');
    (this.copy.material as THREE.ShaderMaterial).uniforms.tIn.value = this.target.texture;
    renderer.setRenderTarget(writeBuffer);
    this.copy.render(renderer);
  }
  dispose(): void {
    this.target.dispose();
  }
}


/**
 * View-space normals rebuilt from the scene depth (replaces GTAO's own normal pass, which drew the
 * whole city a second time with an override material: every draw call twice per frame on the CPU,
 * and it got skinned people and cut-out leaves wrong). Per pixel, the neighbour on each axis whose
 * depth is closer is used, so edges don't smear. Encoded like MeshNormalMaterial (n * 0.5 + 0.5).
 */
const NormalShader = {
  uniforms: {
    tDepth: { value: null as THREE.Texture | null },
    uProjInv: { value: new THREE.Matrix4() },
    uTexel: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDepth;
    uniform mat4 uProjInv;
    uniform vec2 uTexel;
    varying vec2 vUv;
    vec3 vpos(vec2 uv, float d) {
      vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      return v.xyz / v.w;
    }
    void main() {
      float d = texture2D(tDepth, vUv).x;
      if (d >= 0.99999) { gl_FragColor = vec4(0.5, 0.5, 1.0, 1.0); return; }
      vec3 P = vpos(vUv, d);
      vec2 ux = vec2(uTexel.x, 0.0);
      vec2 uy = vec2(0.0, uTexel.y);
      float dl = texture2D(tDepth, vUv - ux).x;
      float dr = texture2D(tDepth, vUv + ux).x;
      float dd = texture2D(tDepth, vUv - uy).x;
      float du = texture2D(tDepth, vUv + uy).x;
      // Pick the side that continues this surface (smaller depth step).
      vec3 dx = abs(dr - d) < abs(d - dl) ? vpos(vUv + ux, dr) - P : P - vpos(vUv - ux, dl);
      vec3 dy = abs(du - d) < abs(d - dd) ? vpos(vUv + uy, du) - P : P - vpos(vUv - uy, dd);
      vec3 n = normalize(cross(dx, dy));
      if (dot(n, -P) < 0.0) n = -n;
      gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
    }`,
};

class NormalPass extends Pass {
  readonly target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  private mat = new THREE.ShaderMaterial(NormalShader);
  private quad = new FullScreenQuad(this.mat);
  constructor(private readonly depth: THREE.Texture) {
    super();
    this.needsSwap = false;
  }
  setProjInv(m: THREE.Matrix4): void {
    (this.mat.uniforms.uProjInv.value as THREE.Matrix4).copy(m);
  }
  setSize(w: number, h: number): void {
    this.target.setSize(w, h);
    (this.mat.uniforms.uTexel.value as THREE.Vector2).set(1 / Math.max(1, w), 1 / Math.max(1, h));
  }
  render(renderer: THREE.WebGLRenderer): void {
    this.mat.uniforms.tDepth.value = this.depth;
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
  }
  dispose(): void {
    this.target.dispose();
    this.mat.dispose();
  }
}

/**
 * HDR "light" pass, straight after the scene (still jittered; the TAA after it settles all of this):
 *  - ambient occlusion on the indirect light only. The colour is split into an albedo estimate times
 *    the sky light this surface gets (from the atmosphere); GTAO, with a multi-bounce tint, takes away
 *    only that part, so corners deepen in shade without greying sunlit walls;
 *  - screen-space indirect light (ssgi.ts) times the same albedo: bounce and large-scale occlusion;
 *  - screen-space reflections on wet ground: the sky the road was reflecting is swapped for what is
 *    really there (buildings, lamps, cars), fading back to the sky where the ray leaves the screen;
 *  - aerial perspective: height haze whose colour is the sky behind it, read from the sky table.
 */
/** Wet-street reflections are held to this many times the brighter of the sky and the street. */
export const SSR_CAP = 4;

/** How many nearby rooms the light pass keeps the wet reflections out of. */
export const ROOM_SLOTS = 12;

const LightShader = {
  name: 'PhotoLight',
  uniforms: {
    ...skyAirUniforms(),
    ...beamUniforms(),
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    tNormal: { value: null as THREE.Texture | null },
    tAO: { value: null as THREE.Texture | null },
    tGI: { value: null as THREE.Texture | null },
    uGround: { value: new THREE.Color() },
    uDensity: { value: 1 / 2600 },
    uHeight: { value: 150 },
    uClear: { value: 45 },
    uAO: { value: 1 },
    uGI: { value: 1 },
    uWet: { value: 0 },
    uRain: { value: 0 },
    uWater: { value: 1 },
    uTime: { value: 0 },
    uNear: { value: 0.1 },
    uFar: { value: 1000 },
    uProj: { value: new THREE.Matrix4() },
    uProjInv: { value: new THREE.Matrix4() },
    uCamWorld: { value: new THREE.Matrix4() },
    uCamPos: { value: new THREE.Vector3() },
    uFrame: { value: 0 },
    uDebug: { value: 0 },
    uNight: { value: 0 },
    // The ground-floor rooms nearest the camera (minX, minZ, maxX, maxZ; floor and ceiling height):
    // no wet-road reflections in there (setRooms).
    uRooms: { value: Array.from({ length: ROOM_SLOTS }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uRoomY: { value: Array.from({ length: ROOM_SLOTS }, () => new THREE.Vector2(0, -1)) },
  },
  vertexShader: VERT,
  fragmentShader: /* glsl */ `
    #include <packing>
    ${SKY_AIR_GLSL}
    ${GROUND_MARK_GLSL}
    ${BEAM_GLSL}
    uniform float uDebug, uNight;
    uniform vec4 uRooms[${ROOM_SLOTS}];
    uniform vec2 uRoomY[${ROOM_SLOTS}];
    bool inRoom(vec3 w) {
      for (int i = 0; i < ${ROOM_SLOTS}; i++) {
        vec4 r = uRooms[i];
        if (w.x > r.x && w.x < r.z && w.z > r.y && w.z < r.w && w.y > uRoomY[i].x && w.y < uRoomY[i].y) return true;
      }
      return false;
    }
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform sampler2D tNormal;
    uniform sampler2D tAO;
    uniform sampler2D tGI;
    uniform vec3 uGround;
    uniform float uNear, uFar, uDensity, uHeight, uClear, uAO, uGI, uWet, uRain, uWater, uTime, uFrame;
    uniform mat4 uProj, uProjInv, uCamWorld;
    uniform vec3 uCamPos;
    varying vec2 vUv;

    vec3 viewPos(vec2 uv, float d) {
      vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, min(d, 0.99999) * 2.0 - 1.0, 1.0);
      return v.xyz / v.w;
    }
    float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
    // Screen-space reflection march from O along R (view space): steps from t0, growing by 'grow' each
    // step (at most 'steps', up to 32), then a short bisection. Returns the screen uv of the hit (x < 0:
    // none) and its distance; 'dq' is how deep behind the surface the ray ended up there, as a fraction
    // of the thickness allowed (0: right on it, 1: at the limit: a less certain hit).
    // occ: where the ray first went behind something deeper than the thickness (x < 0: never), the
    // surface hiding it (a facade's balcony or cornice the steps jumped over).
    vec2 ssrMarch(vec3 O, vec3 R, float t0, float grow, int steps, vec2 thick, out float ht, out vec2 occ, out float dq) {
      float t = t0;
      ht = 0.0;
      dq = 1.0;
      occ = vec2(-1.0);
      bool sky = false;
      for (int i = 0; i < 32; i++) {
        if (i >= steps) break;
        vec3 Q = O + R * t;
        vec4 c = uProj * vec4(Q, 1.0);
        if (c.w <= 0.0) break;
        vec2 suv = c.xy / c.w * 0.5 + 0.5;
        if (any(lessThan(suv, vec2(0.0))) || any(greaterThan(suv, vec2(1.0)))) break;
        float sd = texture2D(tDepth, suv).x;
        sky = sd >= 0.99999;
        float dz = perspectiveDepthToViewZ(sd, uNear, uFar) - Q.z;
        float th = thick.x + t * thick.y;
        if (dz >= th && occ.x < 0.0 && sd < 0.99999) { occ = suv; ht = t; }
        if (dz > 0.0 && dz < th && sd < 0.99999) {
          float a = t / grow;
          float b = t;
          for (int k = 0; k < 5; k++) {
            float m = 0.5 * (a + b);
            vec3 Qm = O + R * m;
            vec4 cm = uProj * vec4(Qm, 1.0);
            vec2 um = cm.xy / cm.w * 0.5 + 0.5;
            float dm = perspectiveDepthToViewZ(texture2D(tDepth, um).x, uNear, uFar) - Qm.z;
            if (dm > 0.0) b = m; else a = m;
          }
          vec3 Qb = O + R * b;
          vec4 cb = uProj * vec4(Qb, 1.0);
          vec2 ub = cb.xy / cb.w * 0.5 + 0.5;
          dq = clamp((perspectiveDepthToViewZ(texture2D(tDepth, ub).x, uNear, uFar) - Qb.z) / (thick.x + b * thick.y), 0.0, 1.0);
          ht = b;
          return ub;
        }
        t *= grow;
      }
      // No hit and nothing in the way: ht < 0 says the ray was last over open sky (it left the screen
      // or ran out there), so the sky is what it sees.
      if (occ.x < 0.0 && sky) ht = -1.0;
      return vec2(-1.0);
    }
    // A hit only counts on a surface facing the ray: a ray that slipped behind a pole, a person or a
    // kerb within the march's thickness 'hit' its back and smeared it down the road in streaks.
    float frontHit(vec2 hit, vec3 R) {
      vec3 nH = normalize(texture2D(tNormal, hit).xyz * 2.0 - 1.0);
      return smoothstep(0.02, 0.2, -dot(nH, R));
    }
    float skyAmbDebug(vec3 a) { return skyLuma(a); }
    // The split-sum environment BRDF (Karis' fit; what three's EnvironmentBRDF uses): the share of the
    // reflected light a surface of this roughness sends back at this angle.
    float envBRDF(float f0, float r, float NoV) {
      vec4 r4 = r * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
      float a004 = min(r4.x * r4.x, exp2(-9.28 * NoV)) * r4.x + r4.y;
      vec2 ab = vec2(-1.04, 1.04) * a004 + r4.zw;
      return f0 * ab.x + ab.y;
    }
    // Rain on a puddle: rings spreading from drops (two staggered layers of cells), as the slope of
    // the water surface (world xz).
    vec2 rainRings(vec2 p, float t) {
      vec2 g = vec2(0.0);
      for (int l = 0; l < 2; l++) {
        vec2 q = p * 2.3 + float(l) * vec2(0.37, 0.71);
        vec2 c = floor(q);
        vec2 h = fract(sin(vec2(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3))) + float(l) * 3.7) * 43758.5453);
        float ph = fract(t * 1.3 + h.x + h.y * 0.37);
        vec2 d = fract(q) - 0.3 - 0.4 * h;
        float r = length(d);
        float rr = ph * 0.28;
        float env = (1.0 - ph) * (1.0 - ph) * (1.0 - smoothstep(0.0, 0.09, abs(r - rr)));
        g += d / max(r, 1e-3) * cos((r - rr) * 55.0) * env;
      }
      return g;
    }
    // The helicopter's searchlight (heliBeam.ts): the lit air along this pixel's ray, cut at the scene.
    vec3 beamHere(vec2 uv, float tMax) {
      if (uBmOn < 0.5) return vec3(0.0);
      vec3 rd = normalize(mat3(uCamWorld) * normalize(viewPos(uv, 0.5)));
      return heliBeam(uCamPos, rd, tMax, ign(gl_FragCoord.xy + mod(uFrame, 64.0) * vec2(5.588238, 3.1)));
    }

    void main() {
      vec2 uv = vUv;
      float d = texture2D(tDepth, uv).x;
      vec4 col4 = texture2D(tDiffuse, uv);
      vec3 col = col4.rgb;
      if (d >= 0.99999) { gl_FragColor = vec4(clamp(col + beamHere(uv, 1e5), 0.0, 6e4), 1.0); return; }
      vec3 P = viewPos(uv, d);
      vec3 world = (uCamWorld * vec4(P, 1.0)).xyz;
      vec3 nV = normalize(texture2D(tNormal, uv).xyz * 2.0 - 1.0);
      vec3 nW = normalize(mat3(uCamWorld) * nV);

      // Sky light this surface gets (what the reflection map gives a diffuse surface facing nW).
      vec2 sh = length(uSunDirW.xz) > 1e-3 ? normalize(uSunDirW.xz) : vec2(1.0, 0.0);
      vec3 skyUp = 0.5 * (skyAir(normalize(vec3(sh.x, 1.3, sh.y))) + skyAir(normalize(vec3(-sh.x, 1.3, -sh.y))));
      vec3 amb = mix(uGround + skyUp * 0.3, skyUp, 0.5 + 0.5 * nW.y);
      // Albedo estimate: the colour over that light, capped (sunlit or lamp-lit surfaces read as
      // bright, not as white).
      vec3 alb = col / max(amb, vec3(1e-7));
      float am = max(alb.r, max(alb.g, alb.b));
      alb *= min(1.0, 0.55 / max(am, 1e-6));
      // Lit by more than the sky (sun, lamps): the hue is the surface's own, not col / sky.
      vec3 own = col / max(max(col.r, max(col.g, col.b)), 1e-7) * 0.55;
      alb = mix(alb, own, smoothstep(0.55, 1.4, am));
      vec3 indirect = alb * amb;

      // Ambient occlusion on the indirect light only, with the multi-bounce tint (Jimenez 2016).
      float ao = texture2D(tAO, uv).r;
      ao = clamp(mix(1.0, ao * ao * (3.0 - 2.0 * ao), uAO), 0.0, 1.0);
      vec3 ma = 2.0404 * alb - 0.3324;
      vec3 mb = -4.7951 * alb + 0.6417;
      vec3 mc = 2.7552 * alb + 0.6903;
      vec3 aoc = max(vec3(ao), ((ao * ma + mb) * ao + mc) * ao);
      vec3 lit = col - indirect * (1.0 - aoc);

      // Indirect bounce and large-scale occlusion.
      vec3 gi = texture2D(tGI, uv).rgb;
      lit += alb * gi * uGI * mix(1.0, aoc.g, 0.5);
      col = max(lit, col * 0.2);
      if (uDebug > 0.5) {
        gl_FragColor = vec4(uDebug < 1.5 ? max(amb * 0.5 + gi, 0.0) : uDebug < 2.5 ? alb * skyAmbDebug(amb) : vec3(aoc.g) * skyAmbDebug(amb), 1.0);
        return;
      }

      // Inland water, the bay: the water shader marks its pixels with alpha 0.5 (foam towards 1; every
      // other opaque surface writes 1). Its own reflection is the baked sky; swap in what is really
      // across the water (the far bank, boats, bridges, lit windows) where the ray stays on screen.
      float water = waterMark(col4.a) * step(0.9, nW.y) * uWater;
      if (water > 0.01) {
        vec3 V = normalize(P);
        float NoV = max(dot(nV, -V), 0.0);
        float F = 0.02 + 0.98 * pow(1.0 - NoV, 5.0);
        float fr = mod(uFrame, 64.0);
        // Ripples (world space, calmer with distance): the far bank wavers in the water.
        vec2 wp = world.xz;
        // (faded out well before the waves get finer than a pixel: far off they only made speckle)
        float wd = length(world - uCamPos);
        vec2 g = vec2(sin(dot(wp, vec2(0.9, 0.4)) * 1.3 - uTime * 1.7), sin(dot(wp, vec2(-0.3, 1.0)) * 1.9 - uTime * 2.1)) * 0.012 * (1.0 - smoothstep(15.0, 60.0, wd))
          + vec2(sin(dot(wp, vec2(2.7, -1.6)) - uTime * 3.1), sin(dot(wp, vec2(1.1, 3.3)) - uTime * 2.7)) * 0.006 * (1.0 - smoothstep(8.0, 30.0, wd));
        vec3 nWr = normalize(vec3(-g.x, 1.0, -g.y));
        mat3 cw = mat3(uCamWorld);
        vec3 nVr = normalize(vec3(dot(cw[0], nWr), dot(cw[1], nWr), dot(cw[2], nWr)));
        vec3 R = reflect(V, nVr);
        vec3 rW = cw * R;
        float ht;
        vec2 occ;
        float dq;
        vec2 hit = vec2(-1.0);
        occ = vec2(-1.0);
        // (32 steps reach ~800 m: the far bank of the big lake; it was ~300 m, and the water nearer the
        // camera, whose rays to the bank are longer, all missed at once along a hard horizontal line)
        if (rW.y > 0.0) hit = ssrMarch(P + nV * 0.05, R, 0.4 * (1.0 + fract(fr * 0.618034) * 0.28), 1.28, 32, vec2(0.4, 0.12), ht, occ, dq);
        // Far off the steps are long and the trees on the bank thin: a ray that went behind them is
        // hidden by them (else the bank's reflection was a speckle of hits and sky).
        float conf = 0.0;
        vec3 Lr = vec3(0.0);
        if (hit.x < 0.0 && occ.x >= 0.0) { hit = occ; dq = 0.4; }
        if (hit.x >= 0.0) {
          // How far to trust the hit: well inside the screen, well short of the march's reach, close to
          // the surface it hit, and on its front (leaf normals are noisy: only half the back-face test,
          // or the trees came out in holes). The rest is the sky, so it blends in with no band.
          vec2 e = smoothstep(0.0, 0.12, hit) * smoothstep(1.0, 0.88, hit);
          conf = e.x * e.y * (1.0 - smoothstep(360.0, 800.0, ht)) * (1.0 - 0.6 * smoothstep(0.5, 1.0, dq)) * (0.5 + 0.5 * frontHit(hit, R));
          float sm = clamp(ht * 0.00005, 0.001, 0.004);
          Lr = texture2D(tDiffuse, hit).rgb * 0.5
            + (texture2D(tDiffuse, hit + vec2(0.0, sm)).rgb + texture2D(tDiffuse, hit - vec2(0.0, sm)).rgb) * 0.25;
        }
        // What the water shader put there: the sky, darkened for a low ray (it guesses at the bank).
        vec3 skyW = skyAir(rW);
        vec3 skyR = skyW * mix(0.45, 1.0, smoothstep(0.02, 0.32, rW.y));
        // A ray that found nothing (or one not trusted) sees the sky, not the darkened guess: the
        // reflection map's colour for that direction.
        vec3 refl = mix(rW.y > 0.0 ? skyW : skyR, Lr, conf);
        // Past the march (~800 m, trusted to ~360): the far skyline, its lit towers a kilometre off, on
        // calm water. A long secant instead of steps: aim at a guess 1.2 km out, read what is there, aim
        // at its distance, twice more; kept only if that point really lies on the ray (within a few
        // pixels' angle) and is far, so the march's near bank keeps its own hits. Smeared a little
        // down the water (the ripples still stretch a far reflection into streaks).
        if (rW.y > 0.0 && conf < 0.99) {
          float D = 1200.0;
          float fk = 0.0;
          vec2 fuv = vec2(-1.0);
          for (int it = 0; it < 3; it++) {
            vec4 cf = uProj * vec4(P + R * D, 1.0);
            if (cf.w <= 0.0) { fk = 0.0; break; }
            fuv = cf.xy / cf.w * 0.5 + 0.5;
            if (any(lessThan(fuv, vec2(0.0))) || any(greaterThan(fuv, vec2(1.0)))) { fk = 0.0; break; }
            float fd = texture2D(tDepth, fuv).x;
            if (fd >= 0.99999) { fk = 0.0; break; }
            vec3 S = viewPos(fuv, fd);
            vec3 PS = S - P;
            float dS = length(PS);
            D = max(dot(PS, R), 1.0);
            float off = length(cross(PS / max(dS, 1e-3), R));
            vec2 fe = smoothstep(0.0, 0.08, fuv) * smoothstep(1.0, 0.92, fuv);
            fk = fe.x * fe.y * (1.0 - smoothstep(0.003, 0.01, off)) * smoothstep(300.0, 500.0, dS);
          }
          if (fk > 0.0) {
            float fs = 0.006;
            vec3 Lf = texture2D(tDiffuse, fuv).rgb * 0.4
              + (texture2D(tDiffuse, fuv - vec2(0.0, fs)).rgb + texture2D(tDiffuse, fuv + vec2(0.0, fs * 0.5)).rgb) * 0.3;
            refl = mix(refl, Lf, fk * (1.0 - conf));
          }
        }
        float k = min(1.0, F * 1.15) * water;
        col = max(col + k * (refl - skyR), col * 0.3);
      }

      // Wet ground: screen-space reflections. Only on the ground (its shader marks it in the alpha, with
      // how glossy it is wet and its puddles: groundMark.ts): every surface facing up used to get them,
      // with puddles guessed from brightness, and in the rain the beach and the lawns mirrored the whole
      // street, car roofs and hedge tops like puddles. Not on floors indoors: the sky-swap is for the
      // rained-on street, and on a room's boards it came and went with the view.
      //
      // Wet asphalt is a rough mirror: a dark sheen with what's above it smeared into long vertical
      // streaks (the lobe of a ~0.3 roughness surface, stretched at a grazing angle); a puddle is a
      // sharp one, broken up by the rain's rings. The reflected light is the ground shader's own sky
      // term (EnvironmentBRDF x the reflection map, darkened in the canyon) swapped for what the ray
      // finds, by how far the hit can be trusted: a miss, the screen edge, the end of the march keep the
      // reflection map's sky and city ring, never a hole.
      vec3 gm = groundMark(col4.a);
      float gWet = uWet * gm.x * smoothstep(0.0, 0.3, gm.y);
      if (gWet > 0.01 && nW.y > 0.7 && water < 0.5 && !inRoom(world)) {
        float pud = gm.z;
        // Roughness from the gloss the ground marked (asphalt ~0.33, paving ~0.47; a puddle ~0.05).
        float rough = mix(mix(0.55, 0.3, gm.y), 0.05, pud);
        vec3 V = normalize(P);
        float wd = length(world - uCamPos);
        // Rain rings on the puddles (world space; gone before they're finer than a pixel).
        vec3 nWr = vec3(0.0, 1.0, 0.0);
        if (pud > 0.02 && uRain > 0.01) {
          vec2 g = rainRings(world.xz, uTime) * (0.22 * uRain * pud * (1.0 - smoothstep(10.0, 28.0, wd)));
          nWr = normalize(vec3(-g.x, 1.0, -g.y));
        }
        // The ground's own slope (a hill), never its bumps: they're in the blur.
        nWr = normalize(nWr + vec3(nW.x, 0.0, nW.z));
        mat3 cw = mat3(uCamWorld);
        vec3 nVr = normalize(vec3(dot(cw[0], nWr), dot(cw[1], nWr), dot(cw[2], nWr)));
        float NoV = max(dot(nVr, -V), 1e-3);
        vec3 R = reflect(V, nVr);
        vec3 rW = cw * R;
        // Per pixel and frame (interleaved gradient noise): the march start and the blur taps are
        // stratified, so the TAA averages them into a smooth lobe instead of chasing a frame-wide shift.
        float n0 = ign(gl_FragCoord.xy + 5.588238 * mod(uFrame, 64.0));
        float ht;
        vec2 occ;
        float dq;
        // 28 steps growing 1.25x reach ~100 m; thinner than the water's (a person or a post a metre in
        // front of the ray's path is not "hit"): copies of the player and of posts stood in the puddles.
        vec2 hit = vec2(-1.0);
        occ = vec2(-1.0);
        if (rW.y > 0.0) hit = ssrMarch(P + nV * 0.05, R, 0.2 * (1.0 + n0 * 0.25), 1.25, 28, vec2(0.25, 0.08), ht, occ, dq);
        // A ray that slipped behind a facade's balcony or cornice: use what hides the sky there.
        float conf = 0.0;
        vec3 Lr = vec3(0.0);
        if (hit.x < 0.0 && occ.x >= 0.0) { hit = occ; dq = 0.6; conf = 0.8; } else if (hit.x >= 0.0) conf = 1.0;
        // Out over open sky: the sky itself, not the ground shader's darkened guess at the street's walls
        // (a puddle in an open street showed the sky dark).
        else if (rW.y > 0.0 && ht < -0.5) { Lr = skyAir(rW); conf = 0.8; }
        if (hit.x >= 0.0) {
          vec3 hV = viewPos(hit, texture2D(tDepth, hit).x);
          vec3 hW = (uCamWorld * vec4(hV, 1.0)).xyz;
          // Only what stands beyond this point and above it can be in its reflection: what is nearer the
          // camera (the player, a post, a car in front) or the ground itself was mirrored as smeared copies.
          conf *= smoothstep(0.2, 0.8, length(hW.xz - uCamPos.xz) - length(world.xz - uCamPos.xz))
            * smoothstep(0.03, 0.25, hW.y - world.y);
          vec2 e = smoothstep(0.0, 0.1, hit) * smoothstep(1.0, 0.9, hit);
          conf *= e.x * e.y * (1.0 - smoothstep(55.0, 95.0, ht)) * frontHit(hit, R) * (1.0 - 0.5 * smoothstep(0.5, 1.0, dq))
            * smoothstep(0.0, 0.04, rW.y);
          // The lobe's footprint at the hit (cone of a GGX lobe ~ roughness^2), in screen units: wider the
          // longer the ray; stretched along the screen's vertical at a grazing angle, narrow across.
          float zh = max(-hV.z, 0.5);
          float cone = rough * rough * 1.1;
          float sy = min(0.5 * ht * cone * uProj[1][1] / zh * clamp(0.5 / NoV, 1.0, 4.0), 0.22);
          float sx = min(0.5 * ht * cone * uProj[0][0] / zh * 0.25, 0.012);
          // What may show: held to a few times the sky and the street round it by day (a sun glint
          // copied at full strength whited the frame out in the bloom); lamps and lit windows by night.
          float cap = ${SSR_CAP.toFixed(1)} * max(skyLuma(skyAir(rW)), skyLuma(col)) + uNight * 12.0 + 1e-4;
          float wsum = 0.0;
          for (int i = 0; i < 8; i++) {
            float u = (float(i) + fract(n0 + float(i) * 0.618034)) / 8.0 * 2.0 - 1.0;
            vec2 o = vec2(sx * (fract(n0 * 7.31 + float(i) * 0.381966) * 2.0 - 1.0), sy * u * abs(u));
            vec2 tu = clamp(hit + o, vec2(0.001), vec2(0.999));
            // Taps that land on something much nearer than the hit (a pole, a person in front) are skipped.
            float tz = -perspectiveDepthToViewZ(texture2D(tDepth, tu).x, uNear, uFar);
            float w = (1.0 - 0.6 * u * u) * mix(0.03, 1.0, smoothstep(-max(1.5, 0.25 * zh), 0.0, tz - zh));
            vec3 c = texture2D(tDiffuse, tu).rgb;
            c *= cap / max(cap, skyLuma(c));
            Lr += c * w;
            wsum += w;
          }
          Lr /= max(wsum, 1e-4);
        }
        // What the ground shader put there: the reflection map's sky for this ray (darkened low down,
        // where it guesses at the walls across the street) through the same environment BRDF.
        float F0 = mix(0.04, 0.02, pud);
        float kS = envBRDF(F0, rough, NoV);
        float canyon = mix(1.0, mix(0.42, 1.0, smoothstep(0.12, 0.7, rW.y)), max(pud, uWet * 0.7));
        vec3 envR = skyAir(rW) * canyon * kS;
        // Take that out (no more than is there, keeping the hue: per channel it left red blotches where
        // a grey sky came off a brick-red pavement), put in what is really there.
        float take = min(1.0, 0.8 * skyLuma(col) / max(skyLuma(envR), 1e-5));
        float sw = conf * gWet;
        col += sw * (kS * Lr - envR * take);
        col = max(col, vec3(0.0));
      }

      // Aerial perspective: thicker air low down, coloured like the sky behind it.
      vec3 ray = world - uCamPos;
      float dist0 = length(ray);
      vec3 dir = ray / max(dist0, 1e-3);
      // The first stretch of air stays clear (no milky veil up close), less so in fog.
      float dist = max(dist0 - uClear, 0.0) * 1.15;
      float h0 = max(uCamPos.y, 0.0);
      float h1 = max(world.y, 0.0);
      float dh = h1 - h0;
      float k0 = exp(-h0 / uHeight);
      float od = abs(dh) > 0.5 ? uDensity * dist * uHeight * (k0 - exp(-h1 / uHeight)) / dh : uDensity * dist * k0;
      float T = exp(-max(od, 0.0));
      col = col * T + skyAir(dir) * (1.0 - T);
      col += beamHere(uv, dist0);

      col = clamp(col, 0.0, 6e4);
      if (any(isnan(col))) col = vec3(0.0);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

/**
 * HDR "film" pass, after TAA and before bloom:
 *  - depth of field: focus on the player / car / crosshair, scatter-as-gather so sharp things don't halo;
 *  - camera motion blur: each pixel re-projected with last frame's camera, blurred along the motion;
 *  - exposure from the eye adaptation.
 */
const FilmShader = {
  name: 'PhotoFilm',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    tExposure: { value: null as THREE.Texture | null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uNear: { value: 0.1 },
    uFar: { value: 1000 },
    uProjInv: { value: new THREE.Matrix4() },
    uCamWorld: { value: new THREE.Matrix4() },
    uPrevViewProj: { value: new THREE.Matrix4() },
    ...ownCarUniforms(),
    uMotion: { value: 0 },
    uFocus: { value: 6 },
    uAperture: { value: 0 },
    uMaxCoc: { value: 6 },
    uNearBlur: { value: 0 },
    uTime: { value: 0 },
  },
  vertexShader: VERT,
  fragmentShader: /* glsl */ `
    #include <packing>
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform sampler2D tExposure;
    uniform vec2 uRes;
    uniform float uNear, uFar, uMotion, uFocus, uAperture, uMaxCoc, uTime, uNearBlur;
    uniform mat4 uProjInv, uCamWorld, uPrevViewProj;
    varying vec2 vUv;
    ${OWN_CAR_GLSL}

    float rawDepth(vec2 uv) { return texture2D(tDepth, uv).x; }
    float linDepth(vec2 uv) {
      float d = rawDepth(uv);
      if (d >= 0.99999) return uFar;
      return -perspectiveDepthToViewZ(d, uNear, uFar);
    }
    vec3 worldAt(vec2 uv, float d) {
      vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, min(d, 0.99999) * 2.0 - 1.0, 1.0);
      v /= v.w;
      return (uCamWorld * v).xyz;
    }
    // Blur radius in pixels. In front of the focus only in cinematic mode (uNearBlur): a game camera
    // that turns nearby lamps and kerbs into big bokeh discs reads fake.
    float coc(float z) {
      float k = 1.0 - uFocus / max(z, 0.05);
      if (k < 0.0) k *= uNearBlur;
      return min(uMaxCoc, uAperture * abs(k) * uRes.y / 1080.0 * 14.0);
    }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    void main() {
      vec2 uv = vUv;
      float d = rawDepth(uv);
      float z = linDepth(uv);
      vec3 world = worldAt(uv, d);
      vec3 col = texture2D(tDiffuse, uv).rgb;
      float jitter = hash(uv * uRes + uTime);

      // Depth of field.
      float c0 = coc(z);
      if (uAperture > 0.0 && c0 > 0.6) {
        vec3 acc = col;
        float wsum = 1.0;
        float ga = 2.39996323;
        for (int i = 1; i < 32; i++) {
          float fi = float(i);
          float r = sqrt(fi / 31.0) * c0;
          float a = fi * ga + jitter * 6.283;
          vec2 o = vec2(cos(a), sin(a)) * r / uRes;
          vec2 su = uv + o;
          float zt = linDepth(su);
          float ct = coc(zt);
          float w = smoothstep(r - 1.0, r + 0.5, ct);
          w *= zt < z ? 1.0 : smoothstep(r - 1.0, r + 0.5, c0);
          acc += texture2D(tDiffuse, su).rgb * w;
          wsum += w;
        }
        col = acc / wsum;
      }

      // Camera motion blur (180-degree shutter).
      if (uMotion > 0.0) {
        vec4 prev = uPrevViewProj * vec4(ownCarPrev(world), 1.0);
        vec2 puv = prev.xy / prev.w * 0.5 + 0.5;
        vec2 vel = (uv - puv) * uMotion;
        float len = length(vel * uRes);
        if (len > 1.0) {
          vel *= min(1.0, 40.0 / len);
          vec3 acc = col;
          for (int i = 1; i < 12; i++) {
            float t = (float(i) + jitter) / 12.0 - 0.5;
            acc += texture2D(tDiffuse, uv - vel * t).rgb;
          }
          col = acc / 12.0;
        }
      }

      col *= exp2(texture2D(tExposure, vec2(0.5)).r);
      // Never pass a NaN or a runaway value on to the bloom.
      col = clamp(col, 0.0, 40.0);
      if (any(isnan(col))) col = vec3(0.0);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

/** The camera: white balance, AgX, look, vignette, grain, letterbox. Writes display-referred sRGB. */
const CameraShader = {
  name: 'PhotoCamera',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uNight: { value: 0 },
    uWB: { value: new THREE.Vector3(1, 1, 1) },
    uBars: { value: 0 },
    uSpeed: { value: 0 },
    uSharp: { value: 0 },
    /** Settings: film grain and lens fringing on (1) / off (0). */
    uGrain: { value: 1 },
    uLens: { value: 1 },
    /** The AgX look's contrast power and saturation (dayLook.ts). */
    uLook: { value: new THREE.Vector2(1.22, 1.24) },
  },
  vertexShader: VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uRes;
    uniform float uTime, uNight, uBars, uSpeed, uSharp, uGrain, uLens;
    uniform vec3 uWB;
    uniform vec2 uLook;
    varying vec2 vUv;

    float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

    // AgX (Sobotka), as in three.js / Filament, with a mild "look" in its log-encoded space.
    vec3 agxCurve(vec3 x) {
      vec3 x2 = x * x;
      vec3 x4 = x2 * x2;
      return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
    }
    vec3 agx(vec3 color) {
      const mat3 toRec2020 = mat3(vec3(0.6274, 0.0691, 0.0164), vec3(0.3293, 0.9195, 0.0880), vec3(0.0433, 0.0113, 0.8956));
      const mat3 fromRec2020 = mat3(vec3(1.6605, -0.1246, -0.0182), vec3(-0.5876, 1.1329, -0.1006), vec3(-0.0728, -0.0083, 1.1187));
      const mat3 inset = mat3(vec3(0.856627153315983, 0.137318972929847, 0.11189821299995), vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903), vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859));
      const mat3 outset = mat3(vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826), vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294), vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405));
      const float minEv = -12.47393;
      const float maxEv = 4.026069;
      color = inset * (toRec2020 * color);
      color = clamp((log2(max(color, 1e-10)) - minEv) / (maxEv - minEv), 0.0, 1.0);
      color = agxCurve(color);
      // Look: a touch more contrast and colour than base AgX (which is deliberately flat).
      color = pow(max(color, 0.0), vec3(uLook.x));
      float l = luma(color);
      color = l + (color - l) * uLook.y;
      color = outset * color;
      color = pow(max(color, 0.0), vec3(2.2));
      return clamp(fromRec2020 * color, 0.0, 1.0);
    }
    vec3 srgb(vec3 c) {
      return mix(pow(c, vec3(1.0 / 2.4)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
    }

    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float aspect = uRes.x / uRes.y;
      float r = length(c * vec2(aspect, 1.0)) / length(vec2(aspect, 1.0) * 0.5);
      // Faint lateral colour fringing towards the corners, as real lenses have.
      float ca = (0.0006 + uSpeed * 0.0012) * r * r * uLens;
      vec3 col = vec3(texture2D(tDiffuse, uv - c * ca).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv + c * ca).b);
      // Light sharpening to restore what the TAA softens, limited to the local range (no halos).
      if (uSharp > 0.0) {
        vec2 tx = 1.0 / uRes;
        vec3 c0 = texture2D(tDiffuse, uv).rgb;
        vec3 a = texture2D(tDiffuse, uv + vec2(tx.x, 0.0)).rgb;
        vec3 b = texture2D(tDiffuse, uv - vec2(tx.x, 0.0)).rgb;
        vec3 d = texture2D(tDiffuse, uv + vec2(0.0, tx.y)).rgb;
        vec3 e = texture2D(tDiffuse, uv - vec2(0.0, tx.y)).rgb;
        vec3 lo = min(c0, min(min(a, b), min(d, e)));
        vec3 hi = max(c0, max(max(a, b), max(d, e)));
        vec3 sharp = c0 + (c0 - 0.25 * (a + b + d + e)) * uSharp * 2.0;
        col += clamp(sharp, lo, hi) - c0;
        col = max(col, 0.0);
      }

      col *= uWB;
      // Night vision: in very dim light colour fades and shifts blue (the eye's rods take over).
      float L = luma(col);
      float scot = uNight * (1.0 - smoothstep(0.004, 0.09, L));
      col = mix(col, vec3(L) * vec3(0.78, 0.92, 1.25), scot * 0.55);

      col = agx(col);

      // Natural lens fall-off.
      col *= mix(1.0, 1.0 - 0.32 * r * r, 0.9);
      // Fine grain (stronger in the dark, like a sensor at high ISO), plus dither against banding.
      // (Added in display space: linear-space grain of a fixed size turns dark windows and night
      // skies into salt-and-pepper speckle once encoded.)
      float g = hash(uv * uRes + fract(uTime * 7.31) * 157.0) - 0.5;
      float lg = luma(col);
      col = srgb(clamp(col, 0.0, 1.0));
      col += g * uGrain * (0.012 + 0.014 * (1.0 - lg) * (0.4 + uNight * 0.6)) * smoothstep(0.0, 0.08, sqrt(lg) + 0.02);
      col += (hash(uv * uRes + 0.37) - 0.5) / 255.0;

      if (uBars > 0.0) {
        float bar = max(0.0, (1.0 - aspect / 2.39) * 0.5) * uBars;
        col *= step(bar, uv.y) * step(uv.y, 1.0 - bar);
      }
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export interface CineFrame {
  /** 0..1 how fast the player is going (a little more fringing at speed). */
  speed: number;
  night: number;
  /** 0..1 how wet the streets are (they stay wet a while after the rain). */
  wet: number;
  /** 0..1 how hard it is raining now (rings on the puddles). */
  rain?: number;
  /** Distance from the camera to what it's looking at (m). */
  focus: number;
  /** 0 off .. 1 normal .. higher for cinematic mode. */
  dof: number;
  /** Motion blur strength (0 while aiming). */
  motion: number;
  /** 0..1 letterbox. */
  bars: number;
  atmos: AtmosState;
  /** 0..1 the camera is inside a building (no aerial haze, tighter bloom). */
  indoor?: number;
  /** The player's car: re-projected with its own motion by TAA and the motion blur (taa.ts `OwnCar`). */
  car?: OwnCar | null;
}

export interface UltraOptions {
  /** Phones: formats that are safe on WebKit / Metal (no 32-bit float colour targets). */
  safeFormats?: boolean;
  /** Passes left out (the crash kill switch). */
  skip?: readonly PassId[];
}

const NO_CAR = newOwnCar();

export class UltraPipeline {
  readonly composer: EffectComposer;
  private scenePass: ScenePass;
  private normals: NormalPass;
  private gtao: GTAOPass;
  private meter: MeterPass;
  private gi: GIPass;
  private light: ShaderPass;
  private taa: TAAPass;
  private bloom: UnrealBloomPass;
  private cam: ShaderPass;
  private film: ShaderPass;
  private prevVP = new THREE.Matrix4();
  private curVP = new THREE.Matrix4();
  private proj0 = new THREE.Matrix4();
  private proj0Inv = new THREE.Matrix4();
  private projJ = new THREE.Matrix4();
  private projJInv = new THREE.Matrix4();
  private px = new THREE.Vector2(1, 1);
  private hasPrev = false;
  private time = 0;
  private frame = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    /** Scene-target samples: 4 on desktop, none on phones (budget.ts; TAA smooths the edges). */
    msaa = 4,
    _noAO?: () => THREE.Object3D[],
    opts: UltraOptions = {},
  ) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.px.copy(size);
    // The chain itself is single-sampled: only the scene pass is multisampled.
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, depthBuffer: false });
    this.composer = new EffectComposer(renderer, target);
    this.scenePass = new ScenePass(scene, camera, msaa);
    this.composer.addPass(this.scenePass);
    this.normals = new NormalPass(this.scenePass.depthTexture);
    this.composer.addPass(this.normals);
    this.gtao = new GTAOPass(scene, camera, size.x, size.y, { depthTexture: this.scenePass.depthTexture, normalTexture: this.normals.target.texture });
    // The light pass applies the AO itself, so this pass only renders it.
    this.gtao.output = GTAOPass.OUTPUT.Off;
    this.gtao.needsSwap = false;
    this.gtao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.5, thickness: 2.5, scale: 1.35, samples: 16, distanceFallOff: 0.9 });
    // The 1.6 m radius is right outdoors, but a metre from a wall (indoors, in a corner) it spans most of
    // the screen: the samples scatter across the depth buffer and the pass costs several times more.
    // Cap it at ~18% of the screen height (AO a metre away from a wall barely changes).
    const gm = this.gtao.gtaoMaterial;
    const capped = gm.fragmentShader.replace('float radiusToUse = radius;', 'float radiusToUse = min(radius, 0.36 * -viewPos.z / cameraProjectionMatrix[1][1]);');
    if (capped !== gm.fragmentShader) {
      gm.fragmentShader = capped;
      gm.needsUpdate = true;
    }
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    this.composer.addPass(this.gtao);
    this.meter = new MeterPass(!!opts.safeFormats);
    this.composer.addPass(this.meter);
    this.gi = new GIPass();
    this.composer.addPass(this.gi);
    this.light = new ShaderPass(LightShader);
    this.composer.addPass(this.light);
    this.taa = new TAAPass();
    this.composer.addPass(this.taa);
    this.film = new ShaderPass(FilmShader);
    this.composer.addPass(this.film);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.2, 0.6, 0.9);
    this.composer.addPass(this.bloom);
    this.cam = new ShaderPass(CameraShader);
    this.composer.addPass(this.cam);
    this.passes = { scene: this.scenePass, normals: this.normals, gtao: this.gtao, meter: this.meter, gi: this.gi, light: this.light, taa: this.taa, film: this.film, bloom: this.bloom, camera: this.cam };
    // Kill switch (bootTrail.ts): a pass the last crash on this device stopped inside stays off.
    // Without AO the light pass skips its AO term; without SSGI its bounce; without TAA there is no
    // jitter (and no sharpening); film and bloom just drop out of the chain.
    for (const id of opts.skip ?? []) {
      const p = this.passes[id as keyof typeof this.passes];
      if (!p) continue;
      p.enabled = false;
      this.skipped.add(id);
      if (id === 'gtao') this.ao = false;
    }
  }

  private readonly passes: Record<Exclude<PassId, 'pmrem'>, Pass>;
  /** Passes switched off for good on this device (the crash kill switch). */
  readonly skipped = new Set<PassId>();
  private want: boolean[] | null = null;

  /** The chain's passes in order, by id (breadcrumbs: bootTrail.ts). */
  get passIds(): readonly PassId[] {
    return POST_PASSES;
  }

  /**
   * Progressive build (phones): only the passes up to and including `last` (an index into `passIds`)
   * run; the rest are off until `limit(null)` puts the chain back as it was. Drawing the chain once per
   * step creates each pass's targets and compiles its programs one at a time, with a breadcrumb before
   * each, instead of all in the first frame.
   */
  limit(last: number | null): void {
    const list = POST_PASSES.map((id) => this.passes[id as keyof typeof this.passes]);
    if (!this.want) this.want = list.map((p) => p.enabled);
    if (last === null) {
      list.forEach((p, i) => (p.enabled = this.want![i]));
      this.want = null;
      return;
    }
    list.forEach((p, i) => (p.enabled = i <= last && this.want![i]));
  }

  /** The multisampled HDR target the scene is drawn into (programs are compiled for it: see precompile). */
  get sceneTarget(): THREE.WebGLRenderTarget {
    return this.scenePass.target;
  }

  /** Debug switches (browser console: `game.view.cine.set({ gi: false })`). Skipped passes stay off. */
  /**
   * The ground-floor rooms nearest the camera, as flat arrays: box[i*4..] = minX, minZ, maxX, maxZ and
   * y[i*2..] = floor, ceiling (n of them, at most ROOM_SLOTS). Fragments inside get no wet reflection.
   */
  /** The helicopter searchlight's uniforms (heliBeam.ts), shared with the renderer that sets them. */
  shareBeam(u: BeamUniforms): void {
    Object.assign(this.light.uniforms, u);
  }
  setRooms(box: Float32Array, y: Float32Array, n: number): void {
    const R = this.light.uniforms.uRooms.value as THREE.Vector4[];
    const Y = this.light.uniforms.uRoomY.value as THREE.Vector2[];
    for (let i = 0; i < ROOM_SLOTS; i++) {
      if (i < n) {
        R[i].set(box[i * 4], box[i * 4 + 1], box[i * 4 + 2], box[i * 4 + 3]);
        Y[i].set(y[i * 2], y[i * 2 + 1]);
      } else Y[i].set(0, -1);
    }
  }

  set(o: { gi?: boolean; taa?: boolean; ssr?: boolean; ao?: boolean; debug?: number; bloom?: boolean; grain?: boolean }): void {
    if (o.debug !== undefined) this.light.uniforms.uDebug.value = o.debug;
    // Settings: bloom and the lens's colour fringing go together; grain on its own. (Skipped passes stay off.)
    if (o.bloom !== undefined) {
      this.bloom.enabled = o.bloom && !this.skipped.has('bloom');
      this.cam.uniforms.uLens.value = o.bloom ? 1 : 0;
    }
    if (o.grain !== undefined) this.cam.uniforms.uGrain.value = o.grain ? 1 : 0;
    if (o.gi !== undefined) this.gi.enabled = o.gi && !this.skipped.has('gi');
    if (o.taa !== undefined) {
      this.taa.enabled = o.taa && !this.skipped.has('taa');
      this.taa.resetHistory();
    }
    if (o.ssr !== undefined) this.ssr = o.ssr;
    if (o.ao !== undefined) this.ao = o.ao && !this.skipped.has('gtao');
  }
  private ssr = true;
  private ao = true;

  setSize(w: number, h: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    this.px.set(Math.floor(w * pixelRatio), Math.floor(h * pixelRatio));
    (this.cam.uniforms.uRes.value as THREE.Vector2).copy(this.px);
    (this.film.uniforms.uRes.value as THREE.Vector2).copy(this.px);
  }

  /** Snap the exposure to the next frame's meter, keeping the temporal histories (end of loading). */
  snapExposure(): void {
    this.meter.reset = true;
  }

  /** Snap the exposure and drop the temporal history (teleports, the first frame). */
  resetExposure(): void {
    this.meter.reset = true;
    this.taa.resetHistory();
    this.gi.resetHistory();
  }

  render(dt: number, f: CineFrame): void {
    this.time += dt;
    this.frame++;
    const a = f.atmos;

    // Exposure: the GPU meter adapts, anchored to what the light alone predicts.
    this.meter.dt = dt;
    // A camera (and the eye) exposes the low sun of morning and golden hour almost like midday: up to
    // 0.75 stop more than the day/night slope alone, fading out again through dusk so night stays night.
    const lr = Math.log2(a.keyLum / L_REF);
    const twilight = THREE.MathUtils.smoothstep(-lr, 0, 2.5) * (1 - THREE.MathUtils.smoothstep(-lr, 3.6, 4.8));
    this.meter.anchor = (KEY / L_REF) * Math.pow(a.keyLum / L_REF, -ADAPT_TIME) * Math.pow(2, 0.75 * twilight);
    this.meter.keyLum = a.keyLum;
    // The clear-day look (dayLook.ts): 0 from dusk to dawn and under cloud, so those keep the old values.
    const dk = a.day;
    const L = DAY_LOOK;
    const N = NIGHT_LOOK;
    this.meter.anchor *= Math.pow(2, dayMix(N.evDay, L.evDay, dk));
    this.meter.adaptView = dayMix(N.adaptViewDay, L.adaptViewDay, dk);

    const u = this.cam.uniforms;
    u.uTime.value = this.time % 1000;
    u.uNight.value = f.night;
    u.uBars.value = f.bars;
    u.uSpeed.value = f.speed;
    u.uSharp.value = this.taa.enabled ? 0.4 : 0;
    (u.uLook.value as THREE.Vector2).set(dayMix(N.lookPowDay, L.lookPowDay, dk), dayMix(N.lookSatDay, L.lookSatDay, dk));
    // White balance: daylight-neutral by day; at night partly balanced for the warm street lamps, so
    // sodium still reads orange and moonlight reads cool.
    (u.uWB.value as THREE.Vector3).set(1 - f.night * 0.03, 1 - f.night * 0.01, 1 + f.night * 0.05);

    // Bloom: a faint veil by day; lamps and neon glow at night and in the rain.
    // Indoors (the eye has opened up for the dim room) bright ceiling panels would bloom into big
    // glows: higher threshold, tighter and fainter.
    const ind = f.indoor ?? 0;
    this.bloom.strength = (dayMix(N.bloomDay, L.bloomDay, dk) + f.night * 0.16 + f.wet * 0.08) * (1 - 0.45 * ind);
    this.bloom.threshold = 1.0 + 0.9 * ind;
    this.bloom.radius = (0.55 + f.night * 0.15) * (1 - 0.45 * ind);

    // Camera matrices: the unjittered ones for re-projection, and this frame's sub-pixel jitter.
    const cam = this.camera;
    cam.updateMatrixWorld();
    this.proj0.copy(cam.projectionMatrix);
    this.proj0Inv.copy(cam.projectionMatrixInverse);
    this.curVP.multiplyMatrices(this.proj0, cam.matrixWorldInverse);
    if (!this.hasPrev) this.prevVP.copy(this.curVP);
    this.projJ.copy(this.proj0);
    if (this.taa.enabled) {
      const j = this.taa.nextJitter();
      this.projJ.elements[8] += (j.x * 2) / this.px.x;
      this.projJ.elements[9] += (j.y * 2) / this.px.y;
    }
    this.projJInv.copy(this.projJ).invert();

    const depth = this.scenePass.depthTexture;
    const normal = this.normals.target.texture;
    this.normals.setProjInv(this.projJInv);
    const exposure = this.meter.exposure;

    const g = this.gi;
    g.depth = depth;
    g.normal = normal;
    g.exposure = exposure;
    g.proj.copy(this.projJ);
    g.projInv.copy(this.projJInv);
    g.camWorld.copy(cam.matrixWorld);
    g.prevViewProj.copy(this.prevVP);
    g.near = cam.near;
    g.far = cam.far;
    g.atmos = a;

    const lu = this.light.uniforms;
    setSkyAir(lu, a);
    lu.tDepth.value = depth;
    lu.tNormal.value = normal;
    lu.tAO.value = this.gtao.pdRenderTarget.texture;
    lu.tGI.value = g.texture;
    (lu.uGround.value as THREE.Color).copy(a.ground);
    // No haze indoors at all; outdoors the first ~70 m stay clear (less in a fog bank).
    lu.uDensity.value = a.density * (1 - ind);
    lu.uHeight.value = a.height;
    lu.uClear.value = dayMix(N.clearDay, L.clearDay, dk) * (1 - a.haze * 0.7);
    lu.uAO.value = this.ao ? dayMix(N.aoDay, L.aoDay, dk) : 0;
    lu.uGI.value = g.enabled ? 1 : 0;
    lu.uWet.value = this.ssr ? f.wet : 0;
    lu.uRain.value = f.rain ?? 0;
    lu.uWater.value = this.ssr ? 1 : 0;
    lu.uTime.value = this.time % 1000;
    lu.uNear.value = cam.near;
    lu.uFar.value = cam.far;
    (lu.uProj.value as THREE.Matrix4).copy(this.projJ);
    (lu.uProjInv.value as THREE.Matrix4).copy(this.projJInv);
    (lu.uCamWorld.value as THREE.Matrix4).copy(cam.matrixWorld);
    (lu.uCamPos.value as THREE.Vector3).copy(cam.position);
    lu.uFrame.value = this.frame;
    lu.uNight.value = f.night;

    const t = this.taa;
    t.depth = depth;
    t.exposure = exposure;
    t.projInv.copy(this.projJInv);
    t.camWorld.copy(cam.matrixWorld);
    t.prevViewProj.copy(this.prevVP);

    const fu = this.film.uniforms;
    fu.tDepth.value = depth;
    fu.tExposure.value = exposure;
    fu.uNear.value = cam.near;
    fu.uFar.value = cam.far;
    // The depth buffer was drawn with the jittered projection: un-project it with that one.
    (fu.uProjInv.value as THREE.Matrix4).copy(this.projJInv);
    (fu.uCamWorld.value as THREE.Matrix4).copy(cam.matrixWorld);
    (fu.uPrevViewProj.value as THREE.Matrix4).copy(this.prevVP);
    const car = f.car && this.hasPrev ? f.car : NO_CAR;
    setOwnCar(fu, car);
    t.car.inv.copy(car.inv);
    t.car.prev.copy(car.prev);
    t.car.box.copy(car.box);
    fu.uMotion.value = this.hasPrev ? f.motion * Math.min(2, 1 / 60 / Math.max(dt, 1e-3)) * 0.5 : 0;
    fu.uFocus.value = f.focus;
    // Normal play: a faint softening of the far background only. Cinematic mode: a real shallow focus.
    // Depth of field only in cinematic mode: in normal play it read as a soft haze (worst indoors).
    const cine = f.dof > 1;
    fu.uAperture.value = cine ? f.dof * 0.2 : 0;
    fu.uMaxCoc.value = cine ? 9 : 2.5;
    fu.uNearBlur.value = cine ? 1 : 0;
    fu.uTime.value = this.time % 100;

    // Draw with the jittered projection, then put the camera back as it was.
    cam.projectionMatrix.copy(this.projJ);
    cam.projectionMatrixInverse.copy(this.projJInv);
    this.composer.render(dt);
    cam.projectionMatrix.copy(this.proj0);
    cam.projectionMatrixInverse.copy(this.proj0Inv);
    this.prevVP.copy(this.curVP);
    this.hasPrev = true;
  }
}
