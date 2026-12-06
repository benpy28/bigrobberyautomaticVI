/**
 * Ultra graphics: a cinematic post-processing chain for strong GPUs.
 * Renderer-only (reads nothing it writes back to the simulation).
 *
 *   scene (4x MSAA, half-float HDR)
 *   -> GTAO ambient occlusion (contact shadows in corners, under cars, round furniture)
 *   -> HDR bloom (neon, headlights, sirens, the sun)
 *   -> tone map + sRGB
 *   -> "lens": speed blur, chromatic fringing, anamorphic streaks off bright lights,
 *      sun shafts, teal/orange grade, film curve, vignette, grain.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * HDR "film" pass, before bloom, using the AO pass's depth buffer:
 *  - camera motion blur: each pixel is re-projected with last frame's camera, blurred along the motion;
 *  - depth of field: focus on the player / car / crosshair, scatter-as-gather so sharp things don't halo;
 *  - sun haze: aerial perspective that glows towards a low sun.
 */
const FilmShader = {
  name: 'CinematicFilm',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uNear: { value: 0.1 },
    uFar: { value: 1000 },
    uProjInv: { value: new THREE.Matrix4() },
    uCamWorld: { value: new THREE.Matrix4() },
    uPrevViewProj: { value: new THREE.Matrix4() },
    uCamPos: { value: new THREE.Vector3() },
    uMotion: { value: 0 },
    uFocus: { value: 6 },
    uAperture: { value: 0 },
    uMaxCoc: { value: 6 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color(1, 0.8, 0.6) },
    uHaze: { value: 0 },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    #include <packing>
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 uRes;
    uniform float uNear, uFar, uMotion, uFocus, uAperture, uMaxCoc, uHaze, uTime;
    uniform mat4 uProjInv, uCamWorld, uPrevViewProj;
    uniform vec3 uCamPos, uSunDir, uSunColor;
    varying vec2 vUv;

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
    // Blur radius in pixels for a depth.
    float coc(float z) {
      return min(uMaxCoc, uAperture * abs(1.0 - uFocus / max(z, 0.05)) * uRes.y / 1080.0 * 14.0);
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
          // A tap counts if its own blur reaches this pixel, and never pull a sharper, nearer
          // object's colour into a blurred background.
          float w = smoothstep(r - 1.0, r + 0.5, ct);
          w *= zt < z ? 1.0 : smoothstep(r - 1.0, r + 0.5, c0);
          acc += texture2D(tDiffuse, su).rgb * w;
          wsum += w;
        }
        col = acc / wsum;
      }

      // Camera motion blur (180-degree shutter).
      if (uMotion > 0.0) {
        vec4 prev = uPrevViewProj * vec4(world, 1.0);
        vec2 puv = prev.xy / prev.w * 0.5 + 0.5;
        vec2 vel = (uv - puv) * uMotion;
        float len = length(vel * uRes);
        if (len > 1.0) {
          vel *= min(1.0, 40.0 / len); // cap at 40 px
          vec3 acc = col;
          for (int i = 1; i < 12; i++) {
            float t = (float(i) + jitter) / 12.0 - 0.5;
            acc += texture2D(tDiffuse, uv - vel * t).rgb;
          }
          col = acc / 12.0;
        }
      }

      // Sun haze: light scattering in the air between you and distant things.
      if (uHaze > 0.0) {
        vec3 dir = normalize(world - uCamPos);
        float dist = d >= 0.99999 ? 900.0 : length(world - uCamPos);
        float air = 1.0 - exp(-dist / 520.0);
        float mu = max(dot(dir, uSunDir), 0.0);
        float phase = pow(mu, 8.0) * 0.55 + pow(mu, 60.0) * 0.4 + 0.04;
        // The sky already has its own sun glow: only a little extra there.
        col += uSunColor * air * phase * uHaze * (d >= 0.99999 ? 0.08 : 0.3);
      }
      // Never pass a NaN or a runaway value on to the bloom.
      col = clamp(col, 0.0, 24.0);
      if (any(isnan(col))) col = vec3(0.0);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

const LensShader = {
  name: 'CinematicLens',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uSpeed: { value: 0 },
    uNight: { value: 0 },
    uSunPos: { value: new THREE.Vector2(0.5, 0.5) },
    uSunVis: { value: 0 },
    uSunColor: { value: new THREE.Color(1, 0.85, 0.6) },
    uWet: { value: 0 },
    uBars: { value: 0 },
    uFlare: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uRes;
    uniform float uTime, uSpeed, uNight, uSunVis, uWet, uBars, uFlare;
    uniform vec2 uSunPos;
    uniform vec3 uSunColor;
    varying vec2 vUv;

    float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    // One tap with chromatic fringing that grows towards the frame edge.
    vec3 tapCA(vec2 uv, vec2 c, float ca) {
      return vec3(texture2D(tDiffuse, uv - c * ca).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv + c * ca).b);
    }

    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r = length(c * vec2(uRes.x / uRes.y, 1.0)) / length(vec2(uRes.x / uRes.y, 1.0) * 0.5);
      float ca = (0.0012 + uSpeed * 0.0045) * r * r;

      vec3 col = tapCA(uv, c, ca);
      // Light sharpening, so the image stays crisp after AA, DOF and blur.
      vec2 px2 = 1.0 / uRes;
      vec3 nb = texture2D(tDiffuse, uv + vec2(px2.x, 0.0)).rgb + texture2D(tDiffuse, uv - vec2(px2.x, 0.0)).rgb
              + texture2D(tDiffuse, uv + vec2(0.0, px2.y)).rgb + texture2D(tDiffuse, uv - vec2(0.0, px2.y)).rgb;
      col = max(col + (col * 4.0 - nb) * 0.12, 0.0);

      // Lens flare: ghosts of bright spots mirrored through the centre, plus a thin halo ring.
      if (uFlare > 0.0) {
        vec2 tuv = 1.0 - uv;
        vec2 gv = (0.5 - tuv) * 0.42;
        vec3 fl = vec3(0.0);
        for (int i = 0; i < 5; i++) {
          vec2 suv = fract(tuv + gv * float(i));
          float w = pow(1.0 - min(1.0, length(0.5 - suv) / 0.7071), 6.0);
          vec3 tint = mix(vec3(1.0, 0.6, 0.35), vec3(0.4, 0.7, 1.0), float(i) / 4.0);
          fl += max(texture2D(tDiffuse, suv).rgb - 0.85, 0.0) * w * tint;
        }
        vec2 hv = normalize(gv + 1e-5) * 0.46;
        float hw = pow(1.0 - min(1.0, length(0.5 - fract(tuv + hv)) / 0.7071), 5.0);
        fl += max(texture2D(tDiffuse, fract(tuv + hv)).rgb - 0.85, 0.0) * hw * vec3(0.7, 0.85, 1.0);
        col += fl * uFlare;
      }

      // Anamorphic streaks: bright points smear sideways into thin blue lines.
      vec3 streak = vec3(0.0);
      float px = 1.0 / uRes.x;
      for (int i = 1; i <= 14; i++) {
        float o = float(i) * float(i) * 0.9 * px + float(i) * 2.0 * px;
        float w = exp(-float(i) * 0.32);
        vec3 a = texture2D(tDiffuse, uv + vec2(o, 0.0)).rgb;
        vec3 b = texture2D(tDiffuse, uv - vec2(o, 0.0)).rgb;
        streak += (max(a - 0.86, 0.0) + max(b - 0.86, 0.0)) * w;
      }
      col += streak * vec3(0.45, 0.65, 1.25) * (0.2 + uNight * 0.25 + uWet * 0.2);

      // Sun shafts: bright sky around the sun pours past the buildings in front of it.
      if (uSunVis > 0.01) {
        vec2 d = (uv - uSunPos) / 36.0 * 0.9;
        vec2 p = uv;
        float illum = 1.0;
        float shaft = 0.0;
        float jitter = hash(uv * uRes + uTime);
        p -= d * jitter;
        for (int i = 0; i < 36; i++) {
          p -= d;
          float l = luma(texture2D(tDiffuse, clamp(p, 0.001, 0.999)).rgb);
          shaft += max(l - 0.78, 0.0) * illum;
          illum *= 0.955;
        }
        float near = 1.0 - smoothstep(0.0, 0.9, length((uv - uSunPos) * vec2(uRes.x / uRes.y, 1.0)));
        col += uSunColor * shaft * 0.11 * uSunVis * (0.35 + near);
      }

      // Grade: cool shadows, warm highlights (cooler, more contrasty at night).
      float l = luma(col);
      vec3 shadowTint = mix(vec3(0.0, 0.006, 0.012), vec3(-0.015, 0.005, 0.045), uNight);
      vec3 highTint = mix(vec3(0.045, 0.018, -0.03), vec3(0.03, 0.0, 0.02), uNight);
      col += shadowTint * (1.0 - l) * (1.0 - l) + highTint * l * l;
      // Film S-curve and a touch more saturation.
      col = clamp(col, 0.0, 1.0);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.32 + uNight * 0.1);
      col = mix(vec3(luma(col)), col, 1.16 - uWet * 0.15);
      // Lifted blacks, like print film.
      col = col * 0.985 + vec3(0.004, 0.005, 0.009);

      // Vignette.
      col *= mix(1.0, smoothstep(1.25, 0.35, r), 0.5 + uNight * 0.15);

      // Grain, mostly in the darks.
      float g = hash(uv * uRes + fract(uTime * 7.31) * 100.0) - 0.5;
      col += g * (0.022 + 0.03 * (1.0 - l)) ;

      // Letterbox for cinematic mode (2.39:1), sliding in.
      if (uBars > 0.0) {
        float bar = max(0.0, (1.0 - (uRes.x / uRes.y) / 2.39) * 0.5) * uBars;
        col *= step(bar, uv.y) * step(uv.y, 1.0 - bar);
      }
      gl_FragColor = vec4(col, 1.0);
    }`,
};

/** Hides see-through helpers (light cones, rain, smoke) while the AO pass draws depth and normals. */
class Toggle extends Pass {
  constructor(private readonly objects: () => THREE.Object3D[], private readonly show: boolean, private readonly saved: Map<THREE.Object3D, boolean>) {
    super();
    this.needsSwap = false;
  }
  render(): void {
    for (const o of this.objects()) {
      if (this.show) {
        if (this.saved.has(o)) o.visible = this.saved.get(o)!;
      } else {
        this.saved.set(o, o.visible);
        o.visible = false;
      }
    }
    if (this.show) this.saved.clear();
  }
}

export interface CineFrame {
  /** 0..1 how fast the player is going (drives speed blur). */
  speed: number;
  night: number;
  wet: number;
  /** World-space direction to the sun (y < 0 when it's down). */
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  /** Distance from the camera to what it's looking at (m). */
  focus: number;
  /** 0 off .. 1 normal .. higher for cinematic mode. */
  dof: number;
  /** Motion blur strength (0 while aiming). */
  motion: number;
  /** 0..1 letterbox. */
  bars: number;
}

export class UltraPipeline {
  readonly composer: EffectComposer;
  private gtao: GTAOPass;
  private bloom: UnrealBloomPass;
  private lens: ShaderPass;
  private film: ShaderPass;
  private prevVP = new THREE.Matrix4();
  private hasPrev = false;
  private time = 0;
  private tmp = new THREE.Vector3();

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    noAO: () => THREE.Object3D[],
  ) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    const saved = new Map<THREE.Object3D, boolean>();
    this.composer.addPass(new Toggle(noAO, false, saved));
    this.gtao = new GTAOPass(scene, camera, size.x, size.y);
    this.gtao.output = GTAOPass.OUTPUT.Default;
    this.gtao.blendIntensity = 0.85;
    this.gtao.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.4, thickness: 1.5, scale: 1.1, samples: 16, distanceFallOff: 0.6 });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    this.composer.addPass(this.gtao);
    this.composer.addPass(new Toggle(noAO, true, saved));
    this.film = new ShaderPass(FilmShader);
    this.film.uniforms.tDepth.value = this.gtao.depthTexture;
    this.composer.addPass(this.film);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.5, 0.55, 0.85);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.lens = new ShaderPass(LensShader);
    this.composer.addPass(this.lens);
  }

  setSize(w: number, h: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    (this.lens.uniforms.uRes.value as THREE.Vector2).set(w * pixelRatio, h * pixelRatio);
    (this.film.uniforms.uRes.value as THREE.Vector2).set(w * pixelRatio, h * pixelRatio);
    this.film.uniforms.tDepth.value = this.gtao.depthTexture;
  }

  render(dt: number, f: CineFrame): void {
    this.time += dt;
    const u = this.lens.uniforms;
    u.uTime.value = this.time % 1000;
    u.uSpeed.value = f.speed;
    u.uNight.value = f.night;
    u.uWet.value = f.wet;
    // Bloom: gentle by day, lush at night and in the rain (wet streets, haloed lamps).
    this.bloom.strength = 0.35 + f.night * 0.2 + f.wet * 0.1;
    this.bloom.threshold = 1.2 - f.night * 0.15;
    this.bloom.radius = 0.35 + f.night * 0.15;
    // Sun shafts: only when the sun is up, in front of the camera and on (or just off) screen.
    let vis = 0;
    if (f.sunDir.y > -0.02) {
      const cam = this.camera;
      this.tmp.copy(cam.position).addScaledVector(f.sunDir, 1000).project(cam);
      const inFront = this.tmp.z < 1;
      const sx = this.tmp.x * 0.5 + 0.5;
      const sy = this.tmp.y * 0.5 + 0.5;
      const off = Math.max(Math.abs(sx - 0.5), Math.abs(sy - 0.5));
      vis = inFront ? Math.max(0, 1 - Math.max(0, off - 0.5) / 0.35) : 0;
      // Strongest when the sun is low (golden hour), and gone in thick weather.
      vis *= (0.45 + 0.55 * (1 - Math.min(1, f.sunDir.y / 0.6))) * (1 - f.night) * (1 - f.wet * 0.8);
      (u.uSunPos.value as THREE.Vector2).set(sx, sy);
    }
    u.uSunVis.value = vis;
    (u.uSunColor.value as THREE.Color).copy(f.sunColor);
    u.uBars.value = f.bars;
    u.uFlare.value = vis * 0.25 + f.night * 0.2;

    // Film pass: camera matrices for depth reconstruction and last frame's for motion blur.
    const cam = this.camera;
    cam.updateMatrixWorld();
    const fu = this.film.uniforms;
    fu.uNear.value = cam.near;
    fu.uFar.value = cam.far;
    (fu.uProjInv.value as THREE.Matrix4).copy(cam.projectionMatrixInverse);
    (fu.uCamWorld.value as THREE.Matrix4).copy(cam.matrixWorld);
    (fu.uCamPos.value as THREE.Vector3).copy(cam.position);
    (fu.uPrevViewProj.value as THREE.Matrix4).copy(this.hasPrev ? this.prevVP : this.prevVP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    // Blur per frame scales with frame time: a 180-degree shutter at 60 fps feel, whatever the refresh rate.
    fu.uMotion.value = this.hasPrev ? f.motion * Math.min(2, (1 / 60) / Math.max(dt, 1e-3)) * 0.5 : 0;
    fu.uFocus.value = f.focus;
    fu.uAperture.value = f.dof * 0.35;
    fu.uMaxCoc.value = 5 + f.dof * 5;
    fu.uSunDir.value.copy(f.sunDir);
    (fu.uSunColor.value as THREE.Color).copy(f.sunColor);
    // Haze glow: strongest at golden hour, none at night or in heavy rain.
    const low = 1 - Math.min(1, Math.max(0, f.sunDir.y) / 0.5);
    fu.uHaze.value = f.sunDir.y > -0.05 ? (0.12 + low * 0.35) * (1 - f.night) * (1 - f.wet * 0.6) : 0;
    fu.uTime.value = this.time % 100;
    this.composer.render(dt);
    this.prevVP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.hasPrev = true;
  }
}
