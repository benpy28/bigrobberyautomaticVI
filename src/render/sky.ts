/** Sky dome + sun/moon lighting with a full day/night cycle. */
import * as THREE from 'three';
import { LIGHT_SWITCH_ELEV, skyColours, sunElevation } from './skyKeys';

function sample(t: number): { top: THREE.Color; horizon: THREE.Color; sun: THREE.Color; sunI: number; hemi: THREE.Color; hemiI: number } {
  const k = skyColours(t);
  const c = (v: number[]) => new THREE.Color().setRGB(v[0], v[1], v[2], THREE.SRGBColorSpace);
  return { top: c(k.top), horizon: c(k.horizon), sun: c(k.sun), sunI: k.sunI, hemi: c(k.hemi), hemiI: k.hemiI };
}

export class Sky {
  readonly dome: THREE.Mesh;
  readonly sun = new THREE.DirectionalLight(0xffffff, 2);
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x2a3040, 0.8);
  readonly uniforms = {
    uTop: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uNight: { value: 0 },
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
        uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform float uNight; varying vec3 vDir;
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
    const elev = sunElevation(t);
    const dir = new THREE.Vector3(Math.cos(ang) * 0.8, elev, 0.45).normalize();
    this.night = Math.min(1, Math.max(0, -elev * 3 + 0.35));
    this.uniforms.uTop.value.copy(k.top);
    this.uniforms.uHorizon.value.copy(k.horizon);
    this.uniforms.uSunDir.value.copy(dir);
    this.uniforms.uNight.value = this.night;
    // At night the "sun" light becomes the moon from the opposite side.
    const lightDir = elev > LIGHT_SWITCH_ELEV ? dir : dir.clone().negate().setY(Math.max(0.35, -dir.y));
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
