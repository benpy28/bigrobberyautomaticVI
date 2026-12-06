import * as THREE from 'three';

/** Shared geometry & material caches so hundreds of meshes reuse GPU resources. */
export const BOX = new THREE.BoxGeometry(1, 1, 1);
export const WHEEL = new THREE.CylinderGeometry(1, 1, 1, 14).rotateZ(Math.PI / 2);
export const CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
export const SPHERE = new THREE.SphereGeometry(1, 12, 8);
export const CONE = new THREE.ConeGeometry(1, 1, 10);

const std = new Map<string, THREE.MeshStandardMaterial>();
export function mat(color: number, opts: { rough?: number; metal?: number; emissive?: number; ei?: number } = {}): THREE.MeshStandardMaterial {
  const key = `${color}|${opts.rough ?? 0.6}|${opts.metal ?? 0.1}|${opts.emissive ?? 0}|${opts.ei ?? 0}`;
  let m = std.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.rough ?? 0.6,
      metalness: opts.metal ?? 0.1,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.ei ?? 1,
    });
    std.set(key, m);
  }
  return m;
}

/**
 * Ultra: a self-lit material that is mostly off by day and on at night (neon, lit signs, lanterns'
 * glow): its colour is scaled by mix(day, night, uNight). Works with instance colours.
 */
export function nightGlow(uNight: { value: number }, day: number, night: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  // Day / night levels are a uniform: every nightGlow shares one program.
  const level = { value: new THREE.Vector2(day, night) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNGNight = uNight;
    sh.uniforms.uNGLevel = level;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNGNight;\nuniform vec2 uNGLevel;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(uNGLevel.x, uNGLevel.y, uNGNight);');
  };
  m.customProgramCacheKey = () => 'nightGlow';
  return m;
}

/**
 * Ultra: a projecting blade sign. The instance colour is the sign's colour; each broad face carries a column of
 * blocky, made-up letters (no real words) in a frame. By day it is painted metal; at dusk the letters light up.
 */
export function bladeSignMaterial(uNight: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.1 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBSNight = uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBSP;\nvarying vec3 vBSN;\nflat varying vec3 vBSS;\nflat varying float vBSSeed;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        {
          mat4 im = modelMatrix;
          #ifdef USE_INSTANCING
            im = modelMatrix * instanceMatrix;
          #endif
          vBSS = vec3(length(im[0].xyz), length(im[1].xyz), length(im[2].xyz));
          vBSP = position * vBSS;
          vBSN = normal;
          vBSSeed = fract(sin(dot(im[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
        }`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBSNight;\nvarying vec3 vBSP;\nvarying vec3 vBSN;\nflat varying vec3 vBSS;\nflat varying float vBSSeed;\nfloat bsH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 bsCol = diffuseColor.rgb;
        float bsLit = 0.0;
        diffuseColor.rgb = vec3(0.05, 0.05, 0.055);
        if (abs(vBSN.x) > 0.5) {
          // Face coordinates: across (z) and up (y), 0..1.
          vec2 q = vec2(vBSP.z / vBSS.z + 0.5, vBSP.y / vBSS.y + 0.5);
          vec2 fw = fwidth(q) + 1e-4;
          float inner = smoothstep(0.1 - fw.x, 0.1 + fw.x, q.x) * smoothstep(0.9 + fw.x, 0.9 - fw.x, q.x) * smoothstep(0.03 - fw.y, 0.03 + fw.y, q.y) * smoothstep(0.97 + fw.y, 0.97 - fw.y, q.y);
          // Letters: a column of 3x5 dot-matrix glyphs.
          float n = max(3.0, floor(vBSS.y / vBSS.z * 0.9));
          float yy = (q.y - 0.05) / 0.9 * n;
          float li = floor(yy);
          vec2 lc = vec2((q.x - 0.22) / 0.56, fract(yy) / 0.82);
          vec2 cell = floor(lc * vec2(3.0, 5.0));
          float on = step(0.0, lc.x) * step(lc.x, 1.0) * step(lc.y, 1.0) * step(0.0, li) * step(li, n - 1.0);
          float bit = step(0.42, bsH(cell + vec2(li * 7.0, vBSSeed * 91.0)));
          // Keep glyphs letter-like: often a solid stem on one side.
          bit = max(bit, step(cell.x, 0.5) * step(0.5, bsH(vec2(li, vBSSeed * 13.0))));
          float glyph = on * bit;
          diffuseColor.rgb = mix(vec3(0.06, 0.06, 0.065), mix(vec3(0.85, 0.83, 0.78), bsCol, 0.25), inner * 0.15);
          diffuseColor.rgb = mix(diffuseColor.rgb, bsCol * 0.8 + 0.05, glyph);
          bsLit = glyph;
        }`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += bsCol * bsLit * mix(0.0, 2.2, smoothstep(0.15, 0.6, uBSNight));');
  };
  m.customProgramCacheKey = () => 'bladeSign';
  return m;
}

/** Ultra: a lit-from-inside diffuse material (paper lanterns, lamp glass): lit by the sun by day, glowing at night. */
export function litFromInside(uNight: { value: number }, day: number, night: number, rough = 0.75): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: rough });
  // Levels as a uniform (roughness already is one): one program for all of them.
  const level = { value: new THREE.Vector2(day, night) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNGNight = uNight;
    sh.uniforms.uNGLevel = level;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNGNight;\nuniform vec2 uNGLevel;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * mix(uNGLevel.x, uNGLevel.y, uNGNight);');
  };
  m.customProgramCacheKey = () => 'litInside';
  return m;
}

/**
 * Ultra: a back-lit advertising poster (bus shelters): an original abstract print (a colour field,
 * a big shape, a band of type-like blocks), lit a little by day and more at night.
 */
export function posterMaterial(uNight: { value: number }, variant: number): THREE.MeshBasicMaterial {
  const palettes = [
    [0x1f3b5a, 0xe9c46a, 0xf4f1e8], [0x6b2737, 0xf2d0a4, 0xfaf6ef], [0x2a5d4a, 0xe76f51, 0xf1efe6], [0x2b2b33, 0x7fb7be, 0xf5f2ea],
  ][variant % 4].map((c) => new THREE.Color(c));
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNGNight = uNight;
    sh.uniforms.uPA = { value: palettes[0] };
    sh.uniforms.uPB = { value: palettes[1] };
    sh.uniforms.uPC = { value: palettes[2] };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPP;\nvarying vec3 vPN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPP = position;\nvPN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNGNight;\nuniform vec3 uPA, uPB, uPC;\nvarying vec3 vPP;\nvarying vec3 vPN;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 p = vec2(vPP.x * sign(vPN.z + 0.001), vPP.y) + 0.5;
          vec3 c = uPA;
          float shape = 1.0 - smoothstep(0.2, 0.21, length((p - vec2(0.55, 0.62)) * vec2(1.0, 0.75)));
          c = mix(c, uPB, shape);
          float band = step(0.12, p.y) * step(p.y, 0.3);
          float type = step(0.5, fract(p.x * 7.0 + floor(p.y * 30.0) * 0.37)) * step(0.15, fract(p.y * 30.0));
          c = mix(c, uPC, band * mix(0.25, 1.0, type) * step(0.1, p.x) * step(p.x, 0.9));
          c = mix(c, vec3(0.04), step(0.5, abs(vPN.x) + abs(vPN.y)));
          diffuseColor.rgb = c * mix(0.32, 0.55, uNGNight);
        }`,
      );
  };
  m.customProgramCacheKey = () => 'poster';
  return m;
}

/**
 * Ultra: galvanised chain-link mesh (diamond weave) cut out with alpha-to-coverage; where the weave is
 * finer than a pixel it fades to an even, faint veil instead of shimmering. Axis-aligned panels only.
 */
export function chainLinkMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0x8a8f8d, roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide, alphaToCoverage: true, transparent: false });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvCW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCW;')
      .replace(
        '#include <alphatest_fragment>',
        `{
          vec2 q = vec2(vCW.x + vCW.z, vCW.y) / 0.06;
          vec2 d = vec2(q.x + q.y, q.x - q.y) * 0.5;
          vec2 f = abs(fract(d) - 0.5);
          float fw = length(fwidth(d));
          // Wires run where either diagonal coordinate is near a whole number.
          float wire = smoothstep(0.43 - fw, 0.47 + fw, max(f.x, f.y));
          diffuseColor.a = mix(wire, 0.15, smoothstep(0.25, 0.6, fw));
        }`,
      );
  };
  m.customProgramCacheKey = () => 'chainlink';
  return m;
}

const basic = new Map<number, THREE.MeshBasicMaterial>();
let glowBoost = 1;

export function glow(color: number): THREE.MeshBasicMaterial {
  let m = basic.get(color);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    m.color.multiplyScalar(glowBoost);
    basic.set(color, m);
  }
  return m;
}

/**
 * Ultra: lights (sirens, lamps, neon, LEDs) become HDR-bright so the bloom pass
 * catches them. Applies to every glow material, made now or later.
 */
export function boostGlows(k: number): void {
  for (const m of basic.values()) m.color.multiplyScalar(k / glowBoost);
  glowBoost = k;
}

/** Tinted, see-through: you can see who's driving. */
export const GLASS = new THREE.MeshStandardMaterial({ color: 0x1a2436, roughness: 0.08, metalness: 0.6, transparent: true, opacity: 0.55, depthWrite: false });
export const TIRE = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });
export const RIM = new THREE.MeshStandardMaterial({ color: 0xcfd6de, roughness: 0.3, metalness: 0.8 });
export const DARK = new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.7 });
export const CHROME = new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.15, metalness: 1 });

/** Add a box mesh to a parent: centre (x,y,z), size (w,h,l). */
export function box(parent: THREE.Object3D, m: THREE.Material, x: number, y: number, z: number, w: number, h: number, l: number, cast = true): THREE.Mesh {
  const mesh = new THREE.Mesh(BOX, m);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, l);
  mesh.castShadow = cast;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}

/** A canvas texture with centred neon text (shop signs). */
export function textTexture(text: string, color: string, bg = 'rgba(10,6,24,0.92)', w = 512, h = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.font = `bold ${Math.floor(h * 0.48)}px "Trebuchet MS", "Arial Black", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = color;
  g.shadowBlur = 18;
  g.fillStyle = color;
  g.fillText(text, w / 2, h / 2 + 2, w - 24);
  g.shadowBlur = 0;
  g.strokeStyle = color;
  g.lineWidth = 4;
  g.strokeRect(6, 6, w - 12, h - 12);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
