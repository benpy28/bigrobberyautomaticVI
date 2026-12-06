/** Sky dome + sun/moon lighting with a full day/night cycle. */
import * as THREE from 'three';

interface Key { t: number; top: number; horizon: number; sun: number; sunI: number; hemi: number; hemiI: number }

// t: 0 = midnight, 0.25 = sunrise, 0.5 = noon, 0.75 = sunset.
const KEYS: Key[] = [
  { t: 0.0, top: 0x060418, horizon: 0x24124a, sun: 0x8fa8ff, sunI: 0.45, hemi: 0x6a5aaa, hemiI: 0.9 },
  { t: 0.21, top: 0x0d0b2a, horizon: 0x4a2a6a, sun: 0x8fa8ff, sunI: 0.4, hemi: 0x7a6aba, hemiI: 0.9 },
  { t: 0.27, top: 0x5b78c9, horizon: 0xff9a6a, sun: 0xffb27a, sunI: 1.4, hemi: 0xffc0a0, hemiI: 0.8 },
  { t: 0.4, top: 0x4aa3ff, horizon: 0xbfe6ff, sun: 0xfff3dc, sunI: 2.6, hemi: 0xcfe8ff, hemiI: 1.0 },
  { t: 0.6, top: 0x4aa3ff, horizon: 0xbfe6ff, sun: 0xfff3dc, sunI: 2.6, hemi: 0xcfe8ff, hemiI: 1.0 },
  { t: 0.72, top: 0x40307a, horizon: 0xff7a59, sun: 0xffa66a, sunI: 2.2, hemi: 0xffc0d8, hemiI: 1.25 },
  { t: 0.79, top: 0x1a1240, horizon: 0xb4407a, sun: 0xff6a8a, sunI: 0.9, hemi: 0xa07ad0, hemiI: 1.0 },
  { t: 1.0, top: 0x060418, horizon: 0x24124a, sun: 0x8fa8ff, sunI: 0.45, hemi: 0x6a5aaa, hemiI: 0.9 },
];

function sample(t: number): { top: THREE.Color; horizon: THREE.Color; sun: THREE.Color; sunI: number; hemi: THREE.Color; hemiI: number } {
  let a = KEYS[0];
  let b = KEYS[KEYS.length - 1];
  for (let i = 0; i < KEYS.length - 1; i++) {
    if (t >= KEYS[i].t && t <= KEYS[i + 1].t) {
      a = KEYS[i];
      b = KEYS[i + 1];
      break;
    }
  }
  const k = (t - a.t) / Math.max(1e-6, b.t - a.t);
  const c = (x: number, y: number) => new THREE.Color(x).lerp(new THREE.Color(y), k);
  return { top: c(a.top, b.top), horizon: c(a.horizon, b.horizon), sun: c(a.sun, b.sun), sunI: a.sunI + (b.sunI - a.sunI) * k, hemi: c(a.hemi, b.hemi), hemiI: a.hemiI + (b.hemiI - a.hemiI) * k };
}

export class Sky {
  readonly dome: THREE.Mesh;
  readonly sun = new THREE.DirectionalLight(0xffffff, 2);
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x302040, 0.8);
  readonly uniforms = {
    uTop: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uNight: { value: 0 },
    /** Renderer exposure (Ultra undoes the tone curve so the sky looks the same as on High). */
    uExposure: { value: 1.05 },
  };
  night = 0;

  constructor(scene: THREE.Scene) {
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform float uNight; uniform float uExposure; varying vec3 vDir;
        #ifdef LINEAR_OUT
        // Exact inverse of three's ACES fit + sRGB encode: on Ultra the post chain tone-maps
        // everything, so the sky is written as the linear light that maps back to its colour.
        float invFit(float y) {
          float a = 0.983729 * y - 1.0;
          float b = 0.4329510 * y - 0.0245786;
          float c = 0.238081 * y + 0.000090537;
          return (-b - sqrt(max(b * b - 4.0 * a * c, 0.0))) / (2.0 * a);
        }
        vec3 toLinearScene(vec3 col) {
          vec3 d = clamp(col, 0.0, 0.97);
          vec3 lin = mix(pow((d + 0.055) / 1.055, vec3(2.4)), d / 12.92, step(d, vec3(0.04045)));
          mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
          mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
          vec3 v = inverse(outM) * lin;
          v = clamp(v, 0.0, 0.9); // the fit can only be inverted below ~1.0
          v = vec3(invFit(v.r), invFit(v.g), invFit(v.b));
          vec3 c = inverse(inM) * v;
          return max(c, 0.0) / (uExposure / 0.6) + min(max(col - 0.97, 0.0) * 1.5, vec3(2.0));
        }
        #endif
        float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164))) * 43758.5453); }
        void main(){
          float h = clamp(vDir.y, -0.2, 1.0);
          vec3 col = mix(uHorizon, uTop, pow(max(h, 0.0), 0.55));
          float s = max(dot(vDir, uSunDir), 0.0);
          col += vec3(1.0, 0.8, 0.55) * pow(s, 600.0) * 6.0 * (1.0 - uNight);
          col += vec3(1.0, 0.6, 0.4) * pow(s, 8.0) * 0.35 * (1.0 - uNight);
          vec3 m = -uSunDir;
          float ms = max(dot(vDir, m), 0.0);
          col += vec3(0.85, 0.9, 1.0) * pow(ms, 900.0) * 3.0 * uNight;
          vec3 cell = floor(vDir * 260.0);
          float star = step(0.9975, hash(cell)) * uNight * smoothstep(0.05, 0.4, h);
          col += vec3(star);
          #ifdef LINEAR_OUT
          col = toLinearScene(col);
          #endif
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1050, 32, 16), mat);
    this.dome.frustumCulled = false;
    scene.add(this.dome);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -90;
    sc.right = 90;
    sc.top = 90;
    sc.bottom = -90;
    sc.near = 1;
    sc.far = 500;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.6;
    scene.add(this.sun);
    scene.add(this.sun.target);
    scene.add(this.hemi);
  }

  /** t in [0,1): time of day. focus: point the shadow camera follows. */
  update(t: number, focus: THREE.Vector3, scene: THREE.Scene, overcast = 0): void {
    const k = sample(t);
    if (overcast > 0) {
      // Cloud cover: grey sky, soft sun, flatter light.
      const grey = new THREE.Color(0x8d939c).multiplyScalar(1 - this.night * 0.8);
      k.top.lerp(grey, overcast * 0.85);
      k.horizon.lerp(grey, overcast * 0.8);
      k.sunI *= 1 - overcast * 0.75;
      k.hemiI *= 1 + overcast * 0.15;
    }
    const ang = (t - 0.25) * Math.PI * 2; // 0 at sunrise
    const elev = Math.sin(ang);
    const dir = new THREE.Vector3(Math.cos(ang) * 0.8, elev, 0.45).normalize();
    this.night = Math.min(1, Math.max(0, -elev * 3 + 0.35));
    this.uniforms.uTop.value.copy(k.top);
    this.uniforms.uHorizon.value.copy(k.horizon);
    this.uniforms.uSunDir.value.copy(dir);
    this.uniforms.uNight.value = this.night;
    // At night the "sun" light becomes the moon from the opposite side.
    const lightDir = elev > -0.05 ? dir : dir.clone().negate().setY(Math.max(0.35, -dir.y));
    this.sun.position.copy(focus).addScaledVector(lightDir, 200);
    this.sun.target.position.copy(focus);
    this.sun.color.copy(k.sun);
    this.sun.intensity = k.sunI;
    this.hemi.color.copy(k.hemi);
    this.hemi.groundColor.copy(k.horizon).multiplyScalar(0.35);
    this.hemi.intensity = k.hemiI;
    this.dome.position.copy(focus);
    if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(k.horizon).lerp(k.top, 0.25);
  }
}
