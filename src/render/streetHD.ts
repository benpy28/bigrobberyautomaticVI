/**
 * Ultra street furniture: modelled street trees (branching trunks, alpha-tested
 * leaf cards that sway in the wind, light coming through the leaves), palms with
 * ringed curved trunks and drooping fronds, tapered lamp posts with real
 * luminaires, mast-arm traffic signals with housings, visors, backplates and lit
 * lenses, and detailed hydrants, bins, benches, news boxes, mailboxes, bike racks,
 * café sets, market stalls and food carts. Plus non-colliding dressing: tree
 * grates, fallen leaves, street-name blades and parking signs.
 *
 * Render-only (reads the city, never changes it). Every model is one merged
 * geometry drawn instanced, in map chunks with distance levels, and every
 * instance is tagged with its prop so knocked-over furniture still tips over
 * (the renderer rotates the instance matrices about the prop's base).
 */
import * as THREE from 'three';
import { hdDetail } from './presetLook';
import { prof } from './frameProfiler';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { City, TravelAxis } from '../world/city';
import type { PropInstance } from './cityMesh';
import { NEAR_SHADOW_LAYER } from './cityShadow';
import { dressingTreeSpots } from './streetDressing';
import { buildStreetClutter } from './streetClutter';
import { buildStreetLitter } from './streetLitter';
import { WindLitter, type WindInput } from './windLitter';
import { BARK_DATE, BARK_LINDEN, BARK_MAPLE, BARK_PLANE, BARK_QUEEN, barkMaterial } from './bark';

type V3 = THREE.Vector3;
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const I = new THREE.Matrix4();

/** Small deterministic random stream (the look is the same every load). */
export function rng(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Cheap smooth 3D value noise in [0, 1] (bark mottling, paint wear). */
export function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const s = (t: number) => t * t * (3 - 2 * t);
  const h = (a: number, b: number, c: number) => hash(a * 157 + b * 113 + c * 31);
  const u = s(xf), v = s(yf), w = s(zf);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
/** Transform: translate, rotate (XYZ Euler), scale. */
export function M(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): THREE.Matrix4 {
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
}

interface AddOpts {
  /** Per-vertex colour (world-ish model space position, normal) instead of the flat colour. */
  colorFn?: (p: V3, n: V3) => THREE.Color;
  /** Replace the normal (leaf cards get rounded crown normals). */
  normalFn?: (p: V3, n: V3) => V3;
  /** Reverse winding and normals (inside faces). */
  flip?: boolean;
  /** Bark kind for the bark shader (BARK_*): a tube's metres along, angle and radius go with it. */
  bark?: number;
}

/**
 * Accumulates transformed pieces into one non-indexed geometry with per-vertex
 * colour, roughness/metalness (aRM) and how much the instance colour tints it (aTint).
 */
export class Geo {
  pos: number[] = [];
  nrm: number[] = [];
  col: number[] = [];
  rm: number[] = [];
  tint: number[] = [];
  uv: number[] = [];
  /** Bark (only built once a piece asked for it): metres along, angle 0..1, radius, kind (-1 = not bark). */
  tube: number[] = [];
  private barked = false;
  private nm = new THREE.Matrix3();
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, color: number | THREE.Color, rough = 0.6, metal = 0, tint = 0, o: AddOpts = {}): this {
    const geo = g.index ? g.toNonIndexed() : g;
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const P = geo.attributes.position;
    const N = geo.attributes.normal;
    const U = geo.attributes.uv;
    const TB = o.bark !== undefined ? geo.attributes.aTube : undefined;
    if (o.bark !== undefined && !this.barked) {
      // Pieces added before the first bark get the "not bark" defaults.
      this.barked = true;
      for (let k = 0; k < this.pos.length; k += 3) this.tube.push(this.pos[k + 1], 0, 0, -1);
    }
    const base = color instanceof THREE.Color ? color : new THREE.Color(color);
    this.nm.getNormalMatrix(m);
    const p = V();
    const n = V();
    const order = o.flip ? [0, 2, 1] : [0, 1, 2];
    for (let t = 0; t < P.count; t += 3) {
      for (const k of order) {
        const i = t + k;
        p.fromBufferAttribute(P, i).applyMatrix4(m);
        n.fromBufferAttribute(N, i).applyMatrix3(this.nm).normalize();
        if (o.flip) n.negate();
        const nn = o.normalFn ? o.normalFn(p, n) : n;
        const c = o.colorFn ? o.colorFn(p, nn) : base;
        this.pos.push(p.x, p.y, p.z);
        this.nrm.push(nn.x, nn.y, nn.z);
        this.col.push(c.r, c.g, c.b);
        this.rm.push(rough, metal);
        this.tint.push(tint);
        if (U) this.uv.push(U.getX(i), U.getY(i));
        else this.uv.push(0, 0);
        if (!this.barked) {
          // No bark in this model: nothing to store.
        } else if (TB) {
          this.tube.push(TB.getX(i), TB.getY(i), TB.getZ(i), o.bark!);
        } else {
          this.tube.push(p.y, 0, 0, -1);
        }
      }
    }
    return this;
  }
  /** Both faces (open shells: umbrellas, visors, canopies). The inside is a touch darker. */
  addDouble(g: THREE.BufferGeometry, m: THREE.Matrix4, color: number | THREE.Color, rough = 0.6, metal = 0, tint = 0): this {
    this.add(g, m, color, rough, metal, tint);
    const c = (color instanceof THREE.Color ? color : new THREE.Color(color)).clone().multiplyScalar(0.8);
    return this.add(g, m, c, rough, metal, tint, { flip: true });
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aRM', new THREE.Float32BufferAttribute(this.rm, 2));
    g.setAttribute('aTint', new THREE.Float32BufferAttribute(this.tint, 1));
    if (this.barked) g.setAttribute('aTube', new THREE.Float32BufferAttribute(this.tube, 4));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/**
 * A tube along points with a radius per (t along, angle around): branches, poles, arms, palm trunks.
 * Besides uv it carries `aTube` (metres along from `along0`, the angle round as 0..1, the radius
 * there), which the bark shader turns into a straightened cylinder so its pattern is to scale
 * and never stretches along tapering or bending branches.
 */
export function tube(pts: V3[], rad: (t: number, a: number) => number, radial = 6, capEnd = false, along0 = 0): THREE.BufferGeometry {
  const n = pts.length;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const tb: number[] = [];
  const idx: number[] = [];
  let s = along0;
  const tans = pts.map((_, i) => pts[Math.min(n - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize());
  const t0 = tans[0];
  const nrm = (Math.abs(t0.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0)).cross(t0).normalize();
  for (let i = 0; i < n; i++) {
    const t = tans[i];
    nrm.sub(t.clone().multiplyScalar(nrm.dot(t))).normalize();
    const bin = t.clone().cross(nrm);
    const tt = i / (n - 1);
    if (i > 0) s += pts[i].distanceTo(pts[i - 1]);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const d = nrm.clone().multiplyScalar(Math.cos(a)).addScaledVector(bin, Math.sin(a));
      const r = rad(tt, a);
      pos.push(pts[i].x + d.x * r, pts[i].y + d.y * r, pts[i].z + d.z * r);
      nor.push(d.x, d.y, d.z);
      uv.push(j / radial, tt);
      tb.push(s, j / radial, r);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = (i + 1) * (radial + 1) + j;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  if (capEnd) {
    const c = pos.length / 3;
    const e = pts[n - 1];
    const t = tans[n - 1];
    pos.push(e.x, e.y, e.z);
    nor.push(t.x, t.y, t.z);
    uv.push(0.5, 1);
    tb.push(s, 0.5, 0);
    for (let j = 0; j < radial; j++) {
      const a = (n - 1) * (radial + 1) + j;
      idx.push(a, a + 1, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aTube', new THREE.Float32BufferAttribute(tb, 3));
  g.setIndex(idx);
  return g;
}

/** Points along a quadratic Bézier. */
export function bez(a: V3, b: V3, c: V3, n: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push(V(u * u * a.x + 2 * u * t * b.x + t * t * c.x, u * u * a.y + 2 * u * t * b.y + t * t * c.y, u * u * a.z + 2 * u * t * b.z + t * t * c.z));
  }
  return out;
}

export const lathe = (pts: [number, number][], seg = 12) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
export const cyl = (rt: number, rb: number, h: number, seg = 10, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
export const rbox = (w: number, h: number, d: number, r = 0.02, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
export const BOXG = new THREE.BoxGeometry(1, 1, 1);
// ---------------------------------------------------------------------------
// Materials

/**
 * The renderer's wind, shared with the street trees' sway (windLitter.ts drives it): `amp` 1 = the old
 * fixed sway, `dir` the way it blows (XZ). `HARD_WET` = street wetness: the hard material's low parts
 * (litter, the foot of bins and boxes) darken and turn glossy in the wet.
 */
export const WIND_U = { amp: { value: 1 }, dir: { value: new THREE.Vector2(-0.857, 0.514) } };
export const HARD_WET = { value: 0 };

/** Hard-surface material: colour, roughness and metalness come from the vertices; instance colour only where aTint says. */
export function hardMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHardWet = HARD_WET;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aRM;\nattribute float aTint;\nvarying vec2 vRM;\nvarying vec3 vGrimePos;\nvarying float vLocalY;')
      .replace(
        '#include <color_vertex>',
        `vColor = vec4(1.0);
        vColor.rgb *= color;
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, aTint);
        #endif
        vRM = aRM;
        vLocalY = position.y;
        vec4 gp = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          gp = instanceMatrix * gp;
        #endif
        vGrimePos = (modelMatrix * gp).xyz;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vRM;
        varying vec3 vGrimePos;
        varying float vLocalY;
        uniform float uHardWet;
        float gHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float gNoise(vec3 p) {
          vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(gHash(i), gHash(i + vec3(1,0,0)), f.x), mix(gHash(i + vec3(0,1,0)), gHash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(gHash(i + vec3(0,0,1)), gHash(i + vec3(1,0,1)), f.x), mix(gHash(i + vec3(0,1,1)), gHash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Weathering: street grime splashed up the bottom, streaky dirt, and rust on bare or chipped metal.
        float gn = gNoise(vGrimePos * 2.3) * 0.6 + gNoise(vGrimePos * 9.0) * 0.4;
        float splash = (1.0 - smoothstep(0.0, 0.7, vLocalY)) * (0.55 + 0.45 * gn);
        float streak = gNoise(vec3(vGrimePos.x * 7.0, vGrimePos.y * 0.6, vGrimePos.z * 7.0));
        diffuseColor.rgb *= 1.0 - splash * 0.38 - (streak - 0.5) * 0.12;
        float rust = smoothstep(0.66, 0.86, gNoise(vGrimePos * 4.1 + 17.0) * 0.7 + gn * 0.3 + splash * 0.25) * smoothstep(0.15, 0.4, vRM.y);
        vec3 rustCol = mix(vec3(0.20, 0.09, 0.035), vec3(0.42, 0.20, 0.07), gNoise(vGrimePos * 23.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, rustCol, rust * 0.85);
        // Wet street: things lying in it (litter, leaves, the feet of bins) soak dark and glossy.
        float wetLow = uHardWet * (1.0 - smoothstep(0.03, 0.3, vLocalY));
        diffuseColor.rgb *= 1.0 - wetLow * 0.4;`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = max(mix(mix(vRM.x, 0.9, max(rust, splash * 0.5)), 0.16, wetLow * 0.85), 0.15);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRM.y * 0.55 * (1.0 - rust); // the city sky light is dim: full metals read black');
  };
  m.customProgramCacheKey = () => 'streetHD-hard';
  return m;
}

/**
 * Foliage: alpha-tested cards, both faces lit with the baked crown normals, wind
 * sway (more towards the crown's edge), leaf flutter, and sunlight shining through.
 */
function foliageMaterial(map: THREE.Texture, uTime: { value: number }, key: string): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.72, metalness: 0, alphaTest: 0.42, side: THREE.DoubleSide });
  // Ultra's ambient-occlusion pass draws the scene with a normal material that has no alpha test (the
  // leaf cards would come out as solid squares in its depth): keep our own material there and write
  // view normals instead (see FOLIAGE_PASS).
  m.allowOverride = false;
  const uPass = { value: 0 };
  m.userData.uPass = uPass;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.uniforms.uPass = uPass;
    sh.uniforms.uWindAmp = WIND_U.amp;
    sh.uniforms.uWindDir = WIND_U.dir;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWindAmp;\nuniform vec2 uWindDir;')
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = vec3(position);
        vec3 ip = vec3(0.0);
        #ifdef USE_INSTANCING
          ip = instanceMatrix[3].xyz;
        #endif
        float ph = ip.x * 0.13 + ip.z * 0.17;
        float wgt = length(position.xz) * 0.035 + max(position.y - 2.5, 0.0) * 0.012;
        float sway = sin(uTime * 1.1 + ph) * 0.6 + sin(uTime * 2.37 + ph * 1.7) * 0.25;
        // The renderer's wind (windLitter.ts): a lean downwind and the sway along it, scaled by its strength.
        vec2 wd = uWindDir;
        vec2 wc = vec2(-wd.y, wd.x);
        vec2 sw = wd * (sway + 0.35 * (uWindAmp - 0.6)) + wc * sin(uTime * 0.83 + ph * 1.3) * 0.6;
        transformed.xz += sw * wgt * uWindAmp;
        transformed += normal * sin(uTime * 6.5 + dot(position, vec3(3.1, 2.3, 1.7))) * 0.025 * min(wgt * 8.0, 1.0) * (0.5 + 0.5 * uWindAmp);`,
      );
    sh.fragmentShader = sh.fragmentShader
      // Leaf cards carry rounded crown normals: don't flip them for the back face.
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(vNormal);\n  nonPerturbedNormal = normal;')
      .replace('#include <common>', '#include <common>\nuniform float uPass;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  if (uPass > 0.5) gl_FragColor = vec4(normalize(normal) * 0.5 + 0.5, 1.0);')
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        {
          vec3 vdir = normalize(-vViewPosition);
          float thru = pow(max(dot(vdir, -directionalLights[0].direction), 0.0), 4.0);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * directionalLights[0].color * (thru * 0.55 + 0.1) * vec3(0.9, 1.0, 0.55);
        }
        #endif`,
      );
  };
  m.customProgramCacheKey = () => 'streetHD-foliage-' + key;
  return m;
}

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}
export function tex(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A spray of broad leaves on twigs, light and nearly neutral: the vertex colour gives the species its green. */
function leafTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  const r = rng(11);
  // Twigs from the middle.
  g.strokeStyle = 'rgb(95,80,60)';
  g.lineCap = 'round';
  const twigs: [number, number, number][] = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + r() * 0.5;
    const len = 60 + r() * 50;
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(128, 128);
    g.lineTo(128 + Math.cos(a) * len, 128 + Math.sin(a) * len);
    g.stroke();
    twigs.push([a, len, 0]);
  }
  for (let i = 0; i < 70; i++) {
    const tw = twigs[i % twigs.length];
    const d = 18 + r() * (tw[1] - 10);
    const x = 128 + Math.cos(tw[0]) * d;
    const y = 128 + Math.sin(tw[0]) * d;
    const ang = tw[0] + (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.8) + Math.PI / 2;
    const L = 16 + r() * 16;
    const W = L * (0.42 + r() * 0.18);
    g.save();
    g.translate(x, y);
    g.rotate(ang - Math.PI / 2);
    const l = 62 + r() * 30;
    g.fillStyle = `hsl(${78 + r() * 30}, ${18 + r() * 22}%, ${l}%)`;
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(W, L * 0.25, W * 0.8, L * 0.8, 0, L);
    g.bezierCurveTo(-W * 0.8, L * 0.8, -W, L * 0.25, 0, 0);
    g.fill();
    // Midrib and a darker half (the leaf folds a little).
    g.fillStyle = `hsla(90, 20%, ${l - 18}%, 0.35)`;
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(-W, L * 0.25, -W * 0.8, L * 0.8, 0, L);
    g.lineTo(0, 0);
    g.fill();
    g.strokeStyle = `hsla(70, 30%, ${l + 12}%, 0.7)`;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, 1);
    g.lineTo(0, L - 2);
    g.stroke();
    g.restore();
  }
  return tex(c);
}

/** A pinnate palm frond: rachis up the middle, leaflets sweeping towards the tip (canvas top = tip). */
function frondTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 512);
  const r = rng(5);
  g.lineCap = 'round';
  for (let y = 508; y > 6; y -= 4.2) {
    for (const s of [-1, 1]) {
      if (r() < 0.06) continue;
      const len = 56 + r() * 8;
      const l = 58 + r() * 26;
      g.strokeStyle = `hsl(${70 + r() * 25}, ${20 + r() * 18}%, ${l}%)`;
      g.lineWidth = 2.6 + r() * 1.2;
      g.beginPath();
      g.moveTo(64, y);
      g.quadraticCurveTo(64 + s * len * 0.5, y - 10, 64 + s * len, y - 34 - r() * 8);
      g.stroke();
    }
  }
  g.strokeStyle = 'rgb(190,180,120)';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(64, 512);
  g.lineTo(64, 0);
  g.stroke();
  return tex(c);
}

/**
 * Ground atlas: left half a cast-iron tree grate (concentric slotted rings),
 * right half a scatter of fallen leaves and a bit of litter (alpha).
 */
function groundTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 256);
  const r = rng(3);
  // Grate.
  g.fillStyle = 'rgb(46,44,42)';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgb(70,67,62)';
  g.lineWidth = 6;
  g.strokeRect(4, 4, 248, 248);
  for (let ring = 0; ring < 5; ring++) {
    const rad = 44 + ring * 18;
    const slots = 12 + ring * 6;
    for (let k = 0; k < slots; k++) {
      const a0 = (k / slots) * Math.PI * 2 + 0.05;
      const a1 = ((k + 1) / slots) * Math.PI * 2 - 0.05;
      g.strokeStyle = 'rgb(18,14,11)';
      g.lineWidth = 7;
      g.beginPath();
      g.arc(128, 128, rad, a0, a1);
      g.stroke();
    }
  }
  // Corners: radial slots.
  for (let k = 0; k < 4; k++) {
    const cx = k % 2 ? 230 : 26;
    const cy = k > 1 ? 230 : 26;
    g.fillStyle = 'rgb(20,16,12)';
    for (let s = 0; s < 3; s++) g.fillRect(cx - 12 + s * 9, cy - 12, 4, 24);
  }
  // The trunk hole: soil.
  const grd = g.createRadialGradient(128, 128, 10, 128, 128, 36);
  grd.addColorStop(0, 'rgb(40,30,22)');
  grd.addColorStop(1, 'rgb(28,22,17)');
  g.fillStyle = grd;
  g.beginPath();
  g.arc(128, 128, 34, 0, Math.PI * 2);
  g.fill();
  // Rust bloom.
  for (let i = 0; i < 300; i++) {
    g.fillStyle = `rgba(${110 + r() * 40},${60 + r() * 20},${30},${0.05 + r() * 0.08})`;
    g.fillRect(r() * 256, r() * 256, 2 + r() * 6, 2 + r() * 6);
  }
  // Leaf litter on transparent.
  g.clearRect(256, 0, 256, 256);
  for (let i = 0; i < 46; i++) {
    const rr = Math.pow(r(), 0.7) * 120;
    const a = r() * Math.PI * 2;
    const x = 384 + Math.cos(a) * rr;
    const y = 128 + Math.sin(a) * rr;
    g.save();
    g.translate(x, y);
    g.rotate(r() * Math.PI * 2);
    const L = 9 + r() * 8;
    const W = L * 0.5;
    const hue = 25 + r() * 35;
    g.fillStyle = `hsl(${hue}, ${35 + r() * 30}%, ${28 + r() * 22}%)`;
    g.beginPath();
    g.moveTo(0, -L / 2);
    g.bezierCurveTo(W, -L / 4, W * 0.7, L / 3, 0, L / 2);
    g.bezierCurveTo(-W * 0.7, L / 3, -W, -L / 4, 0, -L / 2);
    g.fill();
    g.restore();
  }
  // A cigarette butt or two, a bottle cap.
  for (let i = 0; i < 3; i++) {
    g.fillStyle = 'rgb(225,215,190)';
    g.fillRect(300 + r() * 150, 40 + r() * 170, 7, 2.5);
  }
  return tex(c);
}

// (pure, shared with the voice lines' {street}: world/streetNames.ts)
export { streetName } from '../world/streetNames';
import { streetName } from '../world/streetNames';

/** Sign atlas cells: 4x14 street-name blades (256x64) and a bottom row of square signs (128x128). */
const ATLAS = 1024;
type Cell = [number, number, number, number];
const nameCell = (k: number): Cell => {
  const x = (k % 4) * 256;
  const y = Math.floor(k / 4) * 64;
  return [x / ATLAS, 1 - (y + 64) / ATLAS, 256 / ATLAS, 64 / ATLAS];
};
const squareCell = (k: number): Cell => [(k * 128) / ATLAS, 0, 128 / ATLAS, 128 / ATLAS];

function signAtlas(names: string[]): THREE.CanvasTexture {
  const [c, g] = canvas(ATLAS, ATLAS);
  g.fillStyle = '#8f969c';
  g.fillRect(0, 0, ATLAS, ATLAS);
  names.slice(0, 56).forEach((name, k) => {
    const x = (k % 4) * 256;
    const y = Math.floor(k / 4) * 64;
    g.fillStyle = '#8f969c';
    g.fillRect(x, y, 256, 64);
    g.fillStyle = '#0d6b3c';
    g.beginPath();
    g.roundRect(x + 3, y + 3, 250, 58, 7);
    g.fill();
    g.strokeStyle = '#f2f2ee';
    g.lineWidth = 2.5;
    g.beginPath();
    g.roundRect(x + 7, y + 7, 242, 50, 5);
    g.stroke();
    g.fillStyle = '#f4f4f0';
    g.font = 'bold 36px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(name, x + 128, y + 34, 226);
  });
  const sq = (k: number, draw: (x: number, y: number) => void) => {
    const x = k * 128;
    const y = ATLAS - 128;
    g.fillStyle = '#8f969c';
    g.fillRect(x, y, 128, 128);
    draw(x, y);
  };
  // 0: parking (blue P).
  sq(0, (x, y) => {
    g.fillStyle = '#f2f2ee';
    g.beginPath();
    g.roundRect(x + 4, y + 4, 120, 120, 8);
    g.fill();
    g.fillStyle = '#1b4fa0';
    g.beginPath();
    g.roundRect(x + 10, y + 10, 108, 108, 6);
    g.fill();
    g.fillStyle = '#ffffff';
    g.font = 'bold 92px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('P', x + 64, y + 70);
  });
  // 1: no parking (red ring and slash over a P).
  sq(1, (x, y) => {
    g.fillStyle = '#f2f2ee';
    g.beginPath();
    g.roundRect(x + 4, y + 4, 120, 120, 8);
    g.fill();
    g.fillStyle = '#222';
    g.font = 'bold 70px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('P', x + 64, y + 68);
    g.strokeStyle = '#c8202a';
    g.lineWidth = 11;
    g.beginPath();
    g.arc(x + 64, y + 64, 44, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.moveTo(x + 33, y + 33);
    g.lineTo(x + 95, y + 95);
    g.stroke();
  });
  // 2: two-hour parking.
  sq(2, (x, y) => {
    g.fillStyle = '#f2f2ee';
    g.beginPath();
    g.roundRect(x + 4, y + 4, 120, 120, 8);
    g.fill();
    g.fillStyle = '#137a3a';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 54px Arial, sans-serif';
    g.fillText('2', x + 40, y + 44);
    g.font = 'bold 20px Arial, sans-serif';
    g.fillText('HOUR', x + 84, y + 44);
    g.fillText('PARKING', x + 64, y + 86);
    g.font = '15px Arial, sans-serif';
    g.fillText('8AM - 6PM', x + 64, y + 108);
  });
  // 3: one way (black with a white arrow).
  sq(3, (x, y) => {
    g.fillStyle = '#f2f2ee';
    g.fillRect(x + 4, y + 34, 120, 60);
    g.fillStyle = '#111';
    g.fillRect(x + 8, y + 38, 112, 52);
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(x + 14, y + 58);
    g.lineTo(x + 90, y + 58);
    g.lineTo(x + 90, y + 46);
    g.lineTo(x + 116, y + 64);
    g.lineTo(x + 90, y + 82);
    g.lineTo(x + 90, y + 70);
    g.lineTo(x + 14, y + 70);
    g.fill();
  });
  const t = tex(c);
  return t;
}

/** Sign material: one atlas, each instance picks its cell (aCell = offset.xy, scale.zw). */
/**
 * Sign material: one atlas, each instance picks its cell (aCell = offset.xy, scale.zw). With `lit`, the
 * face is backlit at night (illuminated street-name blades, light-box adverts): `lit.night` is its glow.
 */
export function signMaterial(map: THREE.Texture, lit?: { uNight: { value: number }; night: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.38, metalness: 0.15 });
  // The glow level is a uniform: every lit sign shares one program.
  const glow = { value: lit?.night ?? 0 };
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aCell;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n  vMapUv = uv * aCell.zw + aCell.xy;');
    if (lit) {
      sh.uniforms.uSignNight = lit.uNight;
      sh.uniforms.uSignGlow = glow;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uSignNight;\nuniform float uSignGlow;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          // Only the face (front-facing) is lit; the box behind it stays dark.
          totalEmissiveRadiance += diffuseColor.rgb * uSignGlow * smoothstep(0.15, 0.6, uSignNight) * (gl_FrontFacing ? 1.0 : 0.0);`,
        );
    }
  };
  m.customProgramCacheKey = () => (lit ? 'streetHD-sign-lit' : 'streetHD-sign');
  return m;
}

// ---------------------------------------------------------------------------
// Instanced, chunked, distance-levelled batches.

interface Item {
  m: THREE.Matrix4;
  c: THREE.Color;
  tag: number;
  extra?: number[];
}

/** One model (with its distance levels) drawn instanced, split into map chunks. */
export class Batch {
  items: Item[] = [];
  /**
   * @param levels geometry per level with the distance it starts at; null = hidden from there.
   */
  constructor(
    readonly levels: [THREE.BufferGeometry | null, number][],
    readonly material: THREE.Material,
    readonly cast: boolean,
    readonly extraName = '',
    readonly extraSize = 0,
  ) {}
  add(m: THREE.Matrix4, color: number | THREE.Color = 0xffffff, tag = -1, extra?: number[]): void {
    this.items.push({ m, c: color instanceof THREE.Color ? color : new THREE.Color(color), tag, extra });
  }
  build(registry: Map<number, PropInstance[]> | null, city: City, cell = 150, hideTagged = false, far: FarPacker | null = null): THREE.Group {
    const id = far ? far.nextBatch() : 0;
    const group = new THREE.Group();
    const buckets = new Map<string, Item[]>();
    const p = V();
    for (const it of this.items) {
      p.setFromMatrixPosition(it.m);
      const key = `${Math.floor(p.x / cell)},${Math.floor(p.z / cell)}`;
      let list = buckets.get(key);
      if (!list) buckets.set(key, (list = []));
      list.push(it);
    }
    for (const list of buckets.values()) {
      const c = V();
      for (const it of list) c.add(p.setFromMatrixPosition(it.m));
      c.divideScalar(list.length);
      c.y = city.terrain(c.x, c.z);
      const lod = new THREE.LOD();
      lod.position.copy(c);
      for (const [lvl, [geo, dist]] of this.levels.entries()) {
        if (!geo) {
          lod.addLevel(new THREE.Object3D(), dist);
          continue;
        }
        let g = geo;
        if (this.extraSize) {
          g = geo.clone();
          const arr = new Float32Array(list.length * this.extraSize);
          list.forEach((it, i) => arr.set(it.extra ?? new Array(this.extraSize).fill(0), i * this.extraSize));
          g.setAttribute(this.extraName, new THREE.InstancedBufferAttribute(arr, this.extraSize));
        }
        const mesh = new THREE.InstancedMesh(g, this.material, list.length);
        mesh.position.set(-c.x, -c.y, -c.z);
        list.forEach((it, i) => {
          mesh.setMatrixAt(i, it.m);
          mesh.setColorAt(i, it.c);
          if (registry && it.tag >= 0) {
            let l = registry.get(it.tag);
            if (!l) registry.set(it.tag, (l = []));
            l.push({ mesh, index: i, matrix: it.m, hide: hideTagged });
          }
        });
        // Only the full-detail level casts (the distant levels are 140 m+ away: their shadows are
        // specks in the far cascade). Small props cast into the near cascade only.
        mesh.castShadow = this.cast && lvl === 0;
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        if (mesh.castShadow && (geo.boundingSphere?.radius ?? 9) < 1.6) mesh.layers.set(NEAR_SHADOW_LAYER);
        mesh.receiveShadow = true;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        // Fallen props reach further than they stand.
        if (mesh.boundingSphere) mesh.boundingSphere.radius += 20;
        const uPass = (this.material.userData as { uPass?: { value: number } }).uPass;
        if (uPass) {
          mesh.onBeforeRender = (_r, scene) => {
            const v = scene.overrideMaterial ? 1 : 0;
            uPass.value = v;
          };
        }
        // Levels that cast no shadow are drawn from big shared chunks instead (FarPacker): the
        // cell's mesh only holds the instances (and takes the knockdown edits).
        if (far && !mesh.castShadow && !this.extraSize) {
          const stand = new THREE.Object3D();
          lod.addLevel(stand, dist);
          far.add(id, lvl, mesh, lod, c);
        } else lod.addLevel(mesh, dist);
      }
      if (far) far.own(lod, c);
      group.add(lod);
    }
    return group;
  }
}

/** Map chunk of the shared meshes: 4x4 street cells. */
export const FAR_CELL = 600;

interface FarMember {
  lod: THREE.LOD;
  level: number;
  src: THREE.InstancedMesh;
  ver: number;
  on: boolean;
}

/**
 * Draw calls: a batch split into 150 m cells is one draw per cell and level, and the far levels
 * (simple trees, lamps and signals out to 600 m, lamp glass, kerb decals) were most of the
 * street's draws. Levels that cast no shadow are drawn instead from one mesh per batch, level and
 * 600 m chunk, holding the instances of the cells that are at that level right now. The cells
 * keep their own meshes (out of the scene) as the source, so knocked-down props (renderer
 * drawFallenProps) still edit them: a changed source is copied again. The packer picks every
 * cell's level itself (the same rule as THREE.LOD) once per frame, so a cell never shows twice or
 * not at all while it switches.
 */
export class FarPacker {
  readonly group = new THREE.Group();
  private batches = 0;
  private lods: { lod: THREE.LOD; x: number; y: number; z: number; cur: number }[] = [];
  private pending = new Map<string, FarMember[]>();
  private chunks: { mesh: THREE.InstancedMesh; members: FarMember[]; fresh: boolean; bound: THREE.Sphere }[] = [];
  nextBatch(): number {
    return this.batches++;
  }
  /** A cell level drawn from the shared chunk. */
  add(batch: number, level: number, src: THREE.InstancedMesh, lod: THREE.LOD, c: THREE.Vector3): void {
    const key = `${batch}|${level}|${Math.floor(c.x / FAR_CELL)},${Math.floor(c.z / FAR_CELL)}`;
    let l = this.pending.get(key);
    if (!l) this.pending.set(key, (l = []));
    l.push({ lod, level, src, ver: -1, on: false });
  }
  /** The packer switches this cell's levels (not the renderer's LOD pass). */
  own(lod: THREE.LOD, c: THREE.Vector3): void {
    lod.autoUpdate = false;
    this.lods.push({ lod, x: c.x, y: c.y, z: c.z, cur: -1 });
  }
  /** Make the chunk meshes (after every batch is built). */
  finish(): void {
    for (const members of this.pending.values()) {
      const src = members[0].src;
      let cap = 0;
      for (const m of members) cap += m.src.count;
      const mesh = new THREE.InstancedMesh(src.geometry, src.material, cap);
      if (src.instanceColor) mesh.setColorAt(0, new THREE.Color());
      mesh.count = 0;
      mesh.castShadow = false;
      mesh.receiveShadow = src.receiveShadow;
      mesh.layers.mask = src.layers.mask;
      mesh.onBeforeRender = src.onBeforeRender;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      // One bounding sphere for whatever the chunk holds (every member's own, joined; fallen props reach
      // further than they stand): a refill no longer walks every instance to recompute it (a driving hitch).
      const bound = new THREE.Sphere();
      for (const m of members) {
        if (!m.src.boundingSphere) m.src.computeBoundingSphere();
        if (m.src.boundingSphere && m.src.count > 0) bound.isEmpty() ? bound.copy(m.src.boundingSphere) : bound.union(m.src.boundingSphere);
      }
      bound.radius += 20;
      // Left visible (and empty) until the first update, so the shader precompile meets it.
      this.chunks.push({ mesh, members, fresh: true, bound });
    }
    this.pending.clear();
  }
  /**
   * Once per frame, before rendering: pick every cell's level and refill the chunks that changed.
   * Squared distances, and a cell's levels are only touched when its level changes (this ran over
   * every cell of the map each frame).
   */
  update(camera: THREE.Camera): void {
    const p = camera.position;
    // (desktop High switches to the cheaper levels sooner: presetLook.ts hdDetail)
    const zoom = ((camera as THREE.PerspectiveCamera).zoom ?? 1) * hdDetail.range;
    const z2 = zoom * zoom;
    let changed = false;
    for (const e of this.lods) {
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      const dz = e.z - p.z;
      const d2 = (dx * dx + dy * dy + dz * dz) / z2;
      const lv = e.lod.levels;
      let i = 1;
      while (i < lv.length && d2 >= lv[i].distance * lv[i].distance) i++;
      if (i - 1 === e.cur) continue;
      e.cur = i - 1;
      changed = true;
      for (let k = 0; k < lv.length; k++) lv[k].object.visible = k === i - 1;
      (e.lod as unknown as { _currentLevel: number })._currentLevel = i - 1;
    }
    const t0 = performance.now();
    let n = 0;
    for (const ch of this.chunks) {
      let dirty = ch.fresh;
      ch.fresh = false;
      for (const m of ch.members) {
        const on = changed ? m.lod.getCurrentLevel() === m.level : m.on;
        if (on !== m.on || (on && m.src.instanceMatrix.version !== m.ver)) dirty = true;
        m.on = on;
      }
      if (dirty) {
        FarPacker.fill(ch.mesh, ch.members, ch.bound);
        n++;
      }
    }
    const ms = performance.now() - t0;
    if (n && ms > 2) prof.note(`far refill ${n} ${ms.toFixed(0)} ms`);
  }
  private static fill(mesh: THREE.InstancedMesh, members: FarMember[], bound: THREE.Sphere): void {
    const mat = mesh.instanceMatrix.array as Float32Array;
    const col = mesh.instanceColor?.array as Float32Array | undefined;
    let n = 0;
    for (const m of members) {
      m.ver = m.src.instanceMatrix.version;
      if (!m.on) continue;
      const k = m.src.count;
      mat.set((m.src.instanceMatrix.array as Float32Array).subarray(0, k * 16), n * 16);
      if (col && m.src.instanceColor) col.set((m.src.instanceColor.array as Float32Array).subarray(0, k * 3), n * 3);
      n += k;
    }
    mesh.count = n;
    mesh.visible = n > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    if (n > 0) (mesh.boundingSphere ??= new THREE.Sphere()).copy(bound);
  }
}

// ---------------------------------------------------------------------------
// Trees.

interface Species {
  trunkH: number;
  trunkR: number;
  limbs: [number, number];
  /** Angle out from the parent branch. */
  spread: number;
  limbLen: number;
  decay: number;
  /** Pull towards the sky. */
  rise: number;
  depth: number;
  leafSize: number;
  cardsPerTip: number;
  clusterR: number;
  /** Bark kind for the bark shader (bark.ts). */
  bark: number;
  leaf: number[];
}

const SPECIES: Species[] = [
  // London plane: tall clear trunk, bark shedding in plates, broad dome.
  {
    trunkH: 3.6, trunkR: 0.2, limbs: [3, 4], spread: 0.62, limbLen: 3.3, decay: 0.68, rise: 0.07, depth: 3, leafSize: 1.3, cardsPerTip: 8, clusterR: 1.25,
    bark: BARK_PLANE,
    leaf: [0x6f9440, 0x628a38, 0x7d9e48],
  },
  // Linden / elm: upright oval crown, dark furrowed bark.
  {
    trunkH: 2.9, trunkR: 0.17, limbs: [4, 5], spread: 0.42, limbLen: 3.6, decay: 0.66, rise: 0.15, depth: 3, leafSize: 1.2, cardsPerTip: 8, clusterR: 1.15,
    bark: BARK_LINDEN,
    leaf: [0x5b8034, 0x6a8f3c, 0x557a32],
  },
  // Maple: low spreading crown, lighter leaves.
  {
    trunkH: 2.3, trunkR: 0.16, limbs: [3, 4], spread: 0.78, limbLen: 2.9, decay: 0.7, rise: 0.1, depth: 3, leafSize: 1.15, cardsPerTip: 7, clusterR: 1.1,
    bark: BARK_MAPLE,
    leaf: [0x7fa242, 0x8cac48, 0x72983c],
  },
];

interface TreeModel {
  wood: THREE.BufferGeometry;
  woodLo: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
  leavesLo: THREE.BufferGeometry;
}

function perp(d: V3): [V3, V3] {
  const a = (Math.abs(d.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0)).cross(d).normalize();
  return [a, d.clone().cross(a).normalize()];
}

function makeTree(sp: Species, seed: number): TreeModel {
  const r = rng(seed);
  const wood = new Geo();
  const woodLo = new Geo();
  const tips: { p: V3; d: V3; s: number }[] = [];
  const grow = (p0: V3, dir: V3, len: number, r0: number, depth: number, s0 = 0) => {
    const segs = depth === 0 ? 6 : depth === 1 ? 5 : 3;
    const pts = [p0.clone()];
    const p = p0.clone();
    const d = dir.clone();
    for (let s = 1; s <= segs; s++) {
      const [a, b] = perp(d);
      d.addScaledVector(a, (r() - 0.5) * 0.25 * (depth + 0.6)).addScaledVector(b, (r() - 0.5) * 0.25 * (depth + 0.6));
      d.addScaledVector(UP, sp.rise).normalize();
      p.addScaledVector(d, len / segs);
      pts.push(p.clone());
    }
    const r1 = r0 * (depth === 0 ? 0.68 : 0.52);
    // Root flare at the foot of the trunk.
    const rad = (t: number, a: number) => {
      const base = r0 + (r1 - r0) * t;
      if (depth > 0) return base;
      const flare = Math.max(0, 1 - t * 7);
      return base * (1 + flare * flare * (0.6 + 0.25 * Math.sin(a * 5)));
    };
    const radial = depth === 0 ? 10 : depth === 1 ? 7 : 5;
    wood.add(tube(pts, rad, radial, depth >= 2, s0), I, 0xffffff, 0.9, 0, 0, { bark: sp.bark });
    if (depth <= 1) woodLo.add(tube([pts[0], pts[Math.floor(pts.length / 2)], pts[pts.length - 1]], (t) => r0 + (r1 - r0) * t, 5, false, s0), I, 0xffffff, 0.9, 0, 0, { bark: sp.bark });
    const end = pts[pts.length - 1];
    if (depth < sp.depth) {
      const k = depth === 0 ? sp.limbs[0] + Math.floor(r() * (sp.limbs[1] - sp.limbs[0] + 1)) : 2 + (r() < 0.45 ? 1 : 0);
      const [a, b] = perp(d);
      const az0 = r() * Math.PI * 2;
      for (let i = 0; i < k; i++) {
        const az = az0 + (i / k) * Math.PI * 2 + (r() - 0.5) * 0.6;
        const side = a.clone().multiplyScalar(Math.cos(az)).addScaledVector(b, Math.sin(az));
        const tilt = sp.spread * (0.75 + r() * 0.5) + (depth > 0 ? 0.15 : 0);
        const nd = d.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(side, Math.sin(tilt)).normalize();
        const L = (depth === 0 ? sp.limbLen : len * sp.decay) * (0.8 + r() * 0.4);
        grow(end, nd, L, r1 * (0.75 + r() * 0.15), depth + 1, s0 + len);
      }
      // A side shoot half way along the limbs.
      if (depth >= 1) {
        const mid = pts[Math.floor(pts.length / 2)];
        const az = r() * Math.PI * 2;
        const side = a.clone().multiplyScalar(Math.cos(az)).addScaledVector(b, Math.sin(az));
        const nd = d.clone().multiplyScalar(0.5).addScaledVector(side, 0.85).normalize();
        grow(mid, nd, len * sp.decay * 0.7, r1 * 0.6, depth + 1, s0 + len * 0.5);
      }
    } else {
      // Clumps of different sizes: some twigs carry a big spray, some a small one.
      tips.push({ p: end.clone(), d: d.clone(), s: 0.65 + r() * 0.75 });
      tips.push({ p: pts[1].clone().lerp(end, 0.4), d: d.clone(), s: 0.5 + r() * 0.5 });
    }
  };
  grow(V(0, 0, 0), V((r() - 0.5) * 0.08, 1, (r() - 0.5) * 0.08).normalize(), sp.trunkH, sp.trunkR, 0);

  // Crown shape for the rounded leaf normals and the ambient darkening inside.
  const ctr = V();
  for (const t of tips) ctr.add(t.p);
  ctr.divideScalar(tips.length);
  let crownR = 0;
  for (const t of tips) crownR = Math.max(crownR, t.p.distanceTo(ctr));
  crownR += sp.clusterR;
  const ctrLow = ctr.clone().add(V(0, -crownR * 0.25, 0));
  const leafCol = (base: THREE.Color) => (p: V3) => {
    const d = p.distanceTo(ctr) / crownR;
    const hgt = THREE.MathUtils.clamp((p.y - ctrLow.y) / (crownR * 1.4) + 0.5, 0, 1);
    // Deep inside the crown the leaves are in each other's shade; the outer shell catches the light.
    const ao = 0.28 + 0.72 * Math.pow(THREE.MathUtils.smoothstep(d, 0.15, 0.95), 1.4);
    const rim = THREE.MathUtils.smoothstep(d, 0.8, 1.0) * 0.18;
    return base.clone().multiplyScalar(ao * (0.72 + 0.4 * hgt) + rim);
  };
  const leafNrm = (p: V3, n: V3) => {
    const out = p.clone().sub(ctrLow).normalize();
    if (n.dot(out) < 0) n = n.clone().negate();
    return out.multiplyScalar(0.78).addScaledVector(n, 0.22).add(V(0, 0.12, 0)).normalize();
  };
  const card = new THREE.PlaneGeometry(1, 1);
  const leaves = new Geo();
  const leavesLo = new Geo();
  const q = new THREE.Quaternion();
  const addCards = (g: Geo, t: { p: V3; d: V3; s: number }, count: number, size: number, spread: number) => {
    for (let k = 0; k < count; k++) {
      const off = V(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(Math.cbrt(r()) * spread * t.s);
      off.y *= 0.7;
      const pos = t.p.clone().add(off).addScaledVector(t.d, spread * 0.3);
      q.setFromEuler(_e.set(r() * Math.PI * 2, r() * Math.PI * 2, r() * Math.PI * 2));
      const s = size * (0.75 + r() * 0.5) * (0.8 + 0.2 * t.s);
      const col = new THREE.Color(sp.leaf[Math.floor(r() * sp.leaf.length)]).multiplyScalar(0.9 + r() * 0.2);
      g.add(card, new THREE.Matrix4().compose(pos, q, _s.set(s, s, s)), 0xffffff, 0.7, 0, 1, { colorFn: leafCol(col), normalFn: leafNrm });
    }
  };
  for (const t of tips) {
    addCards(leaves, t, Math.max(3, Math.round(sp.cardsPerTip * t.s * (0.8 + r() * 0.4))), sp.leafSize, sp.clusterR);
    addCards(leavesLo, t, 2, sp.leafSize * 1.9, sp.clusterR * 0.8);
  }
  return { wood: wood.build(), woodLo: woodLo.build(), leaves: leaves.build(), leavesLo: leavesLo.build() };
}

// ---------------------------------------------------------------------------
// Palms.

interface PalmModel {
  trunk: THREE.BufferGeometry;
  trunkLo: THREE.BufferGeometry;
  fronds: THREE.BufferGeometry;
  frondsLo: THREE.BufferGeometry;
}

/** One frond: a V-folded strip along a drooping arch, leaflets in the texture. */
function frond(base: V3, az: number, elev: number, L: number, W: number, droop: number, segs: number): THREE.BufferGeometry {
  const dh = V(Math.sin(az), 0, Math.cos(az));
  const side = V(Math.cos(az), 0, -Math.sin(az));
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const p = base.clone().addScaledVector(dh, L * t * Math.cos(elev)).addScaledVector(UP, L * t * Math.sin(elev) - droop * L * t * t);
    const w = t < 0.08 ? 0.05 : W * Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow((t - 0.08) / 0.92, 0.75))), 0.7) + 0.03;
    const fold = w * 0.42;
    for (const k of [-1, 0, 1]) {
      const q = p.clone().addScaledVector(side, w * k).addScaledVector(UP, -fold * Math.abs(k));
      pos.push(q.x, q.y, q.z);
      uv.push((k + 1) / 2, t);
    }
  }
  for (let s = 0; s < segs; s++) {
    for (let k = 0; k < 2; k++) {
      const a = s * 3 + k;
      const b = (s + 1) * 3 + k;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function makePalm(kind: 'queen' | 'date', seed: number): PalmModel {
  const r = rng(seed);
  const date = kind === 'date';
  const H = date ? 6.2 : 9.5;
  const lean = date ? 0.15 : 0.55;
  const pts: V3[] = [];
  const N = date ? 40 : 64;
  const ptsLo: V3[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const p = V(lean * Math.pow(t, 1.7) + Math.sin(t * 3.1) * 0.08, H * t, Math.sin(t * 2.2) * 0.1);
    pts.push(p);
    if (i % 8 === 0) ptsLo.push(p);
  }
  const top = pts[N];
  const trunkRad = (t: number, a: number) => {
    if (date) {
      // Thick, with the old leaf bases in a diamond pattern.
      const y = t * H;
      const knob = Math.abs(Math.sin(a * 6 + y * 5.5) * Math.sin(a * 6 - y * 5.5));
      return 0.36 + 0.06 * Math.max(0, 1 - t * 6) + knob * 0.05 + t * 0.04;
    }
    const y = t * H;
    const ring = Math.pow(Math.abs(Math.sin((y / 0.32) * Math.PI)), 6) * 0.012;
    return 0.2 + 0.11 * Math.max(0, 1 - t * 5) ** 2 - t * 0.04 + ring;
  };
  const trunk = new Geo();
  const bark = date ? BARK_DATE : BARK_QUEEN;
  trunk.add(tube(pts, trunkRad, date ? 14 : 11, true), I, 0xffffff, 0.92, 0, 0, { bark });
  const trunkLo = new Geo();
  trunkLo.add(tube(ptsLo, (t) => trunkRad(t, 0), 6, true), I, 0xffffff, 0.92, 0, 0, { bark });
  if (!date) {
    // Smooth green crownshaft.
    trunk.add(tube([top.clone().add(V(0, -1.1, 0)), top.clone().add(V(0, -0.4, 0)), top.clone().add(V(0, 0.25, 0))], (t) => 0.2 + Math.sin(t * Math.PI) * 0.04, 10, true), I, 0x6f7f4a, 0.55);
  } else {
    // Clusters of dates under the crown.
    const ball = new THREE.SphereGeometry(1, 6, 4);
    for (let k = 0; k < 5; k++) {
      const a = r() * Math.PI * 2;
      for (let j = 0; j < 9; j++) {
        const p = top.clone().add(V(Math.sin(a) * 0.55, -0.55 - j * 0.07 - r() * 0.1, Math.cos(a) * 0.55)).add(V((r() - 0.5) * 0.25, 0, (r() - 0.5) * 0.25));
        trunk.add(ball, M(p.x, p.y, p.z, 0, 0, 0, 0.06), 0xd08a2c, 0.5);
      }
    }
  }
  const fr = new Geo();
  const frLo = new Geo();
  const count = date ? 30 : 18;
  const crown = top.clone().add(V(0, date ? 0.05 : 0.15, 0));
  const green = date ? [0x6b8a4a, 0x5f7f43, 0x76924f] : [0x5d8a3a, 0x52803a, 0x689443];
  const frNrm = (_p: V3, n: V3) => (n.y < 0 ? n.clone().negate() : n.clone()).add(V(0, 0.7, 0)).normalize();
  for (let k = 0; k < count; k++) {
    const az = k * 2.39996 + r() * 0.3;
    const tier = k / count;
    const elev = date ? 0.95 - tier * 1.25 + (r() - 0.5) * 0.2 : 1.0 - tier * 1.35 + (r() - 0.5) * 0.2;
    const L = (date ? 3.4 : 3.8) * (0.85 + r() * 0.3);
    const droop = date ? 0.28 : 0.55 + r() * 0.2;
    const col = new THREE.Color(green[k % green.length]).multiplyScalar(0.88 + r() * 0.24);
    fr.add(frond(crown, az, elev, L, date ? 0.55 : 0.7, droop, 9), I, col, 0.7, 0, 1, { normalFn: frNrm });
    if (k % 2 === 0) frLo.add(frond(crown, az, elev, L, date ? 0.75 : 0.9, droop, 4), I, col, 0.7, 0, 1, { normalFn: frNrm });
  }
  // Dead fronds hanging against the trunk.
  for (let k = 0; k < (date ? 3 : 5); k++) {
    const az = r() * Math.PI * 2;
    const col = new THREE.Color(0x8c7a52).multiplyScalar(0.8 + r() * 0.3);
    fr.add(frond(crown.clone().add(V(0, -0.35, 0)), az, -1.25 - r() * 0.2, 2.6 + r() * 0.6, 0.45, 0.05, 5), I, col, 0.85, 0, 0, { normalFn: frNrm });
  }
  return { trunk: trunk.build(), trunkLo: trunkLo.build(), fronds: fr.build(), frondsLo: frLo.build() };
}

// ---------------------------------------------------------------------------
// Street lamps. Local frame: base at the origin, +Z towards the road.

const GALV = 0xb4b8b8;
const IRON = 0x1d2022;

interface LampModel {
  hi: THREE.BufferGeometry;
  lo: THREE.BufferGeometry;
  lens: THREE.BufferGeometry;
  /** Where the light falls (forward offset from the base). */
  reach: number;
}

/** Modern: tapered octagonal galvanised pole, swept arm, flat LED head (or a cobra head). */
function modernLamp(cobra: boolean): LampModel {
  const g = new Geo();
  const lo = new Geo();
  const H = 7.6;
  // Anchor plate, bolts and the base shroud.
  g.add(cyl(0.2, 0.2, 0.05, 8), M(0, 0.025, 0), 0x6d7174, 0.5, 0.7);
  for (let k = 0; k < 4; k++) g.add(cyl(0.025, 0.025, 0.06, 6), M(Math.sin(k * 1.571 + 0.785) * 0.15, 0.06, Math.cos(k * 1.571 + 0.785) * 0.15), 0x55595c, 0.4, 0.8);
  g.add(lathe([[0.15, 0], [0.15, 0.32], [0.12, 0.42], [0.095, 0.46]], 8), M(0, 0.05, 0), GALV, 0.5, 0.55);
  // Pole: octagonal taper with a weathered foot.
  const poleCol = (p: V3) => new THREE.Color(GALV).multiplyScalar(0.72 + 0.28 * Math.min(1, p.y / 1.2) + (noise3(p.x * 20, p.y * 3, p.z * 20) - 0.5) * 0.12);
  g.add(cyl(0.06, 0.095, H, 8), M(0, H / 2, 0), GALV, 0.5, 0.55, 0, { colorFn: poleCol });
  lo.add(cyl(0.06, 0.095, H, 6), M(0, H / 2, 0), GALV, 0.5, 0.55);
  // Access hatch.
  g.add(rbox(0.1, 0.24, 0.04, 0.01), M(0, 0.75, -0.09), 0x8e9497, 0.45, 0.8);
  // Arm: a sweep up and out over the kerb.
  const arm = bez(V(0, H - 0.6, 0), V(0, H + 0.25, 0.55), V(0, H + 0.32, 2.15), 10);
  g.add(tube(arm, (t) => 0.055 - t * 0.017, 7), I, GALV, 0.5, 0.55);
  lo.add(tube([arm[0], arm[5], arm[10]], () => 0.045, 4), I, GALV, 0.5, 0.55);
  g.add(lathe([[0, 0], [0.065, 0], [0.065, 0.05], [0.0, 0.11]], 8), M(0, H, 0), GALV, 0.5, 0.55);
  const hy = H + 0.28;
  const hz = 2.45;
  const lens = new Geo();
  if (cobra) {
    // Cobra head: a long rounded aluminium shell, frosted bowl under it.
    const shell = new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    g.add(shell, M(0, hy, hz, 0, 0, 0, 0.27, 0.15, 0.5), 0xb9bdc0, 0.35, 0.75);
    g.add(cyl(0.27, 0.27, 0.04, 16), M(0, hy - 0.02, hz, 0, 0, 0, 1, 1, 1.85), 0x8f9396, 0.4, 0.7);
    lo.add(shell, M(0, hy, hz, 0, 0, 0, 0.27, 0.15, 0.5), 0xb9bdc0, 0.35, 0.75);
    lens.add(new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M(0, hy - 0.035, hz + 0.03, 0, 0, 0, 0.22, 0.09, 0.4), 0xffffff);
  } else {
    // Flat LED luminaire: slim dark housing with cooling fins.
    g.add(rbox(0.34, 0.07, 0.72, 0.025), M(0, hy, hz, 0.05, 0, 0), 0x3b3f43, 0.45, 0.6);
    for (let k = 0; k < 7; k++) g.add(BOXG, M(0, hy + 0.045, hz - 0.24 + k * 0.08, 0.05, 0, 0, 0.28, 0.025, 0.012), 0x2f3236, 0.5, 0.6);
    g.add(rbox(0.1, 0.08, 0.16, 0.02), M(0, hy + 0.01, hz - 0.42), 0x3b3f43, 0.45, 0.6);
    lo.add(BOXG, M(0, hy, hz, 0.05, 0, 0, 0.34, 0.07, 0.72), 0x3b3f43, 0.45, 0.6);
    lens.add(new THREE.PlaneGeometry(0.28, 0.6), M(0, hy - 0.037, hz, Math.PI / 2 + 0.05, 0, 0), 0xffffff);
  }
  return { hi: g.build(), lo: lo.build(), lens: lens.build(), reach: hz };
}

/** Heritage: fluted cast-iron column on a moulded base, ladder bar, four-pane lantern. */
function heritageLamp(): LampModel {
  const g = new Geo();
  const lo = new Geo();
  const paint = IRON;
  g.add(lathe([[0.25, 0], [0.25, 0.1], [0.22, 0.14], [0.2, 0.42], [0.23, 0.48], [0.17, 0.56], [0.13, 0.9], [0.15, 0.96], [0.1, 1.08], [0.085, 1.2]], 16), I, paint, 0.5, 0.35);
  // Fluted column: a 16-sided tube with alternating radius.
  const col = tube([V(0, 1.15, 0), V(0, 2.6, 0), V(0, 4.1, 0)], (t, a) => (0.078 - t * 0.016) * (1 + 0.07 * Math.cos(a * 8)), 16);
  g.add(col, I, paint, 0.45, 0.35);
  lo.add(cyl(0.06, 0.085, 4.4, 6), M(0, 2.2, 0), paint, 0.5, 0.35);
  for (const y of [1.2, 2.7, 4.05]) g.add(new THREE.TorusGeometry(0.085, 0.022, 6, 16), M(0, y, 0, Math.PI / 2), paint, 0.45, 0.35);
  // Ladder bar with ball ends.
  g.add(cyl(0.02, 0.02, 0.8, 6), M(0, 3.75, 0, 0, 0, Math.PI / 2), paint, 0.45, 0.35);
  for (const s of [-1, 1]) g.add(new THREE.SphereGeometry(0.04, 8, 6), M(s * 0.42, 3.75, 0), paint, 0.45, 0.35);
  // Scroll brackets under the lantern.
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + Math.PI / 4;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    g.add(tube(bez(V(dx * 0.05, 4.05, dz * 0.05), V(dx * 0.22, 4.12, dz * 0.22), V(dx * 0.17, 4.38, dz * 0.17), 6), () => 0.014, 5), I, paint, 0.45, 0.35);
  }
  // Lantern: cup, four glass panes in frames, a pyramid roof and finial.
  g.add(lathe([[0.04, 0], [0.12, 0.1], [0.2, 0.18], [0.2, 0.22]], 4), M(0, 4.2, 0, 0, Math.PI / 4, 0), paint, 0.45, 0.35);
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + Math.PI / 4;
    g.add(cyl(0.012, 0.012, 0.58, 4), M(Math.sin(a) * 0.235, 4.71, Math.cos(a) * 0.235, 0, 0, 0, 1, 1, 1), paint, 0.45, 0.35);
  }
  const roof = new THREE.ConeGeometry(0.34, 0.3, 4, 1);
  g.add(roof, M(0, 5.16, 0, 0, Math.PI / 4, 0), paint, 0.45, 0.35);
  g.add(cyl(0.2, 0.2, 0.04, 4), M(0, 5.0, 0, 0, Math.PI / 4, 0, 1.15, 1, 1.15), paint, 0.45, 0.35);
  g.add(new THREE.SphereGeometry(0.045, 8, 6), M(0, 5.35, 0), paint, 0.45, 0.35);
  g.add(cyl(0.01, 0.02, 0.18, 6), M(0, 5.45, 0), paint, 0.45, 0.35);
  lo.add(cyl(0.2, 0.18, 0.7, 4), M(0, 4.7, 0, 0, Math.PI / 4, 0), paint, 0.5, 0.35);
  lo.add(roof, M(0, 5.16, 0, 0, Math.PI / 4, 0), paint, 0.45, 0.35);
  const lens = new Geo();
  lens.add(cyl(0.22, 0.17, 0.58, 4, true), M(0, 4.71, 0, 0, Math.PI / 4, 0), 0xffffff);
  lens.add(cyl(0.22, 0.17, 0.58, 4, true), M(0, 4.71, 0, 0, Math.PI / 4, 0), 0xffffff, 0.5, 0, 0, { flip: true });
  return { hi: g.build(), lo: lo.build(), lens: lens.build(), reach: 0 };
}

// ---------------------------------------------------------------------------
// Traffic signals. Local frame: pole base at the origin, +Z = the direction of
// travel (the lights face -Z, towards oncoming drivers), +X = out over the road.

interface SignalModel {
  hi: THREE.BufferGeometry;
  /** Lens centres (red, amber, green; then the pole-mounted head if any). */
  lenses: V3[];
}

function signalHead(g: Geo, x: number, y: number, z: number, lenses: V3[], backplate: boolean): void {
  const HOUSING = 0x22261f;
  g.add(rbox(0.36, 1.02, 0.27, 0.035), M(x, y, z), HOUSING, 0.5, 0.25, 1);
  if (backplate) {
    g.add(rbox(0.64, 1.3, 0.025, 0.03), M(x, y, z + 0.15), 0x141515, 0.6, 0.1);
    // Retroreflective border.
    g.add(rbox(0.68, 1.34, 0.02, 0.03), M(x, y, z + 0.165), 0xd9b322, 0.35, 0.1);
  }
  const visor = new THREE.CylinderGeometry(0.15, 0.15, 0.27, 14, 1, true, Math.PI / 2, Math.PI);
  for (let i = 0; i < 3; i++) {
    const ly = y + 0.33 - i * 0.33;
    g.add(new THREE.TorusGeometry(0.135, 0.018, 5, 18), M(x, ly, z - 0.137), 0x15171a, 0.5, 0.2);
    g.addDouble(visor, M(x, ly, z - 0.27, Math.PI / 2, 0, 0), 0x1b1e1a, 0.55, 0.2);
    lenses.push(V(x, ly, z - 0.14));
  }
  // Mounting bracket.
  g.add(cyl(0.03, 0.03, 0.12, 6), M(x, y + 0.57, z), 0x2a2d2a, 0.5, 0.4);
}

function makeSignal(armLen: number, nearHead: boolean, hi: boolean): SignalModel {
  const g = new Geo();
  const lenses: V3[] = [];
  const POLE = 0xffffff; // tinted per instance (galvanised or painted)
  const seg = hi ? 12 : 6;
  g.add(cyl(0.34, 0.38, 0.14, seg), M(0, 0.03, 0), 0xa29d93, 0.9, 0);
  if (hi) {
    g.add(lathe([[0.23, 0], [0.23, 0.08], [0.19, 0.12], [0.17, 0.36], [0.14, 0.42]], 12), M(0, 0.08, 0), POLE, 0.45, 0.6, 1);
    for (let k = 0; k < 4; k++) g.add(new THREE.SphereGeometry(0.03, 6, 4), M(Math.sin(k * 1.571 + 0.785) * 0.2, 0.15, Math.cos(k * 1.571 + 0.785) * 0.2), 0x6a6d70, 0.4, 0.8);
  }
  const H = 6.3;
  g.add(cyl(0.11, 0.15, H, seg), M(0, H / 2, 0), POLE, 0.45, 0.6, 1);
  g.add(lathe([[0, 0], [0.12, 0], [0.12, 0.05], [0, 0.14]], seg), M(0, H, 0), POLE, 0.45, 0.6, 1);
  // Mast arm: tapering out over the road, with a slight rise.
  const armY = 5.75;
  const arm = bez(V(0, armY, 0), V(armLen * 0.5, armY + 0.18, 0), V(armLen + 0.3, armY + 0.25, 0), hi ? 10 : 3);
  g.add(tube(arm, (t) => 0.11 - t * 0.06, hi ? 9 : 5, true), I, POLE, 0.45, 0.6, 1);
  if (hi) {
    // Clamp plate and a tie rod.
    g.add(rbox(0.06, 0.4, 0.3, 0.02), M(0.13, armY, 0), POLE, 0.45, 0.6, 1);
    g.add(tube([V(0, H - 0.1, 0), V(armLen * 0.45, armY + 0.12, 0)], () => 0.018, 5), I, POLE, 0.45, 0.6, 1);
    // Brackets for the street-name blade.
    for (const bx of [0.85, 1.85]) g.add(cyl(0.015, 0.015, 0.26, 5), M(bx, 6.0, 0), POLE, 0.45, 0.6, 1);
    // Pedestrian push button and a control box on the pole.
    g.add(rbox(0.1, 0.16, 0.08, 0.02), M(0, 1.1, -0.15), 0xe0b61e, 0.5, 0.2);
    g.add(cyl(0.025, 0.025, 0.02, 10), M(0, 1.12, -0.195, Math.PI / 2, 0, 0), 0x9aa0a4, 0.3, 0.9);
  }
  // The head hangs under the arm near its end.
  const hx = armLen - 0.5;
  const ay = armY + 0.18 + 0.22 * ((hx / armLen) - 0.5);
  if (hi) {
    g.add(cyl(0.03, 0.03, ay - 5.35, 6), M(hx, (ay + 5.35) / 2, 0), 0x2a2d2a, 0.5, 0.4);
    signalHead(g, hx, 4.77, 0, lenses, true);
  } else {
    g.add(BOXG, M(hx, 4.77, 0, 0, 0, 0, 0.36, 1.02, 0.27), 0x22261f, 0.5, 0.25, 1);
    g.add(BOXG, M(hx, 4.77, 0.15, 0, 0, 0, 0.64, 1.3, 0.03), 0x141515, 0.6, 0.1);
    for (let i = 0; i < 3; i++) lenses.push(V(hx, 4.77 + 0.33 - i * 0.33, -0.14));
  }
  if (nearHead) {
    if (hi) {
      signalHead(g, 0.33, 3.35, -0.05, lenses, false);
      g.add(BOXG, M(0.17, 3.35, -0.05, 0, 0, 0, 0.2, 0.08, 0.08), 0x2a2d2a, 0.5, 0.4);
    } else {
      g.add(BOXG, M(0.33, 3.35, -0.05, 0, 0, 0, 0.36, 1.02, 0.27), 0x22261f, 0.5, 0.25, 1);
      for (let i = 0; i < 3; i++) lenses.push(V(0.33, 3.35 + 0.33 - i * 0.33, -0.19));
    }
  }
  return { hi: g.build(), lenses };
}

/** Traffic-light lens: emits its colour when on; when off, dark tinted glass with a little sheen. */
function trafficLensMaterial(): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aHue;\nvarying vec3 vHue;\nvarying vec2 vLensUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHue = aHue;\nvLensUv = position.xy / 0.12;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHue;\nvarying vec2 vLensUv;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float on = step(0.3, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
        float rr = length(vLensUv);
        // Fresnel-lens rings and a hot centre when lit.
        float rings = 0.85 + 0.15 * sin(rr * 40.0);
        vec3 lit = diffuseColor.rgb * (0.85 + 0.45 * (1.0 - smoothstep(0.0, 0.8, rr))) * rings;
        vec3 dark = vHue * (0.05 + 0.03 * rings) + vec3(0.02) * (1.0 - smoothstep(0.2, 0.5, length(vLensUv - vec2(-0.35, 0.4))));
        diffuseColor.rgb = mix(dark, lit, on);`,
      );
  };
  m.customProgramCacheKey = () => 'streetHD-tlens';
  return m;
}

// ---------------------------------------------------------------------------
// Small furniture. Local frame: base at the origin, +Z towards the road.

function hydrant(): THREE.BufferGeometry {
  const g = new Geo();
  const RED = 0xffffff; // tinted per instance
  g.add(lathe([[0.001, 0], [0.17, 0], [0.17, 0.04], [0.13, 0.07], [0.13, 0.1], [0.155, 0.12], [0.155, 0.16], [0.115, 0.18], [0.112, 0.56], [0.14, 0.58], [0.14, 0.63], [0.105, 0.65], [0.1, 0.69], [0.07, 0.76], [0.035, 0.79], [0.001, 0.8]], 18), I, RED, 0.5, 0.15, 1);
  // Flange bolts.
  for (let k = 0; k < 8; k++) g.add(cyl(0.012, 0.012, 0.03, 6), M(Math.sin(k * 0.785) * 0.145, 0.175, Math.cos(k * 0.785) * 0.145), 0x7b7e80, 0.4, 0.8);
  // Operating nut on top.
  g.add(cyl(0.032, 0.032, 0.06, 5), M(0, 0.82, 0), 0xb8bcbf, 0.4, 0.8);
  // Hose outlets left and right, pumper outlet to the road, with chained caps.
  for (const s of [-1, 1]) {
    g.add(cyl(0.048, 0.055, 0.11, 12), M(s * 0.155, 0.46, 0, 0, 0, Math.PI / 2), RED, 0.5, 0.15, 1);
    g.add(cyl(0.06, 0.06, 0.05, 6), M(s * 0.23, 0.46, 0, 0, 0, Math.PI / 2), 0xc8ccce, 0.38, 0.85);
  }
  g.add(cyl(0.068, 0.075, 0.12, 14), M(0, 0.42, 0.155, Math.PI / 2, 0, 0), RED, 0.5, 0.15, 1);
  g.add(cyl(0.08, 0.08, 0.06, 6), M(0, 0.42, 0.24, Math.PI / 2, 0, 0), 0xc8ccce, 0.38, 0.85);
  g.add(new THREE.TorusGeometry(0.06, 0.006, 4, 10, Math.PI), M(0.11, 0.38, 0.14, 0, 0.9, Math.PI), 0x8d9092, 0.4, 0.85);
  return g.build();
}

function litterBin(): THREE.BufferGeometry {
  const g = new Geo();
  const P = 0xffffff; // painted, tinted per instance
  g.add(cyl(0.3, 0.32, 0.06, 18), M(0, 0.03, 0), P, 0.5, 0.5, 1);
  g.add(cyl(0.255, 0.255, 0.86, 16, true), M(0, 0.49, 0), 0x202326, 0.7, 0.2);
  const slat = rbox(0.065, 0.84, 0.025, 0.008);
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * Math.PI * 2;
    g.add(slat, M(Math.sin(a) * 0.285, 0.5, Math.cos(a) * 0.285, 0, a, 0), P, 0.48, 0.55, 1);
  }
  for (const y of [0.12, 0.86]) g.add(new THREE.TorusGeometry(0.29, 0.018, 6, 24), M(0, y, 0, Math.PI / 2), P, 0.48, 0.55, 1);
  // Dome lid with a dark opening at the front.
  g.add(new THREE.SphereGeometry(0.31, 18, 6, 0, Math.PI * 2, 0, Math.PI / 2), M(0, 0.9, 0, 0, 0, 0, 1, 0.45, 1), P, 0.45, 0.55, 1);
  g.add(rbox(0.24, 0.08, 0.05, 0.02), M(0, 0.95, 0.24, -0.5, 0, 0), 0x0c0d0e, 0.8, 0);
  g.add(rbox(0.12, 0.05, 0.01, 0.01), M(0, 0.62, 0.3), 0xd7d2c4, 0.5, 0.2);
  return g.build();
}

function newsBox(): THREE.BufferGeometry {
  const g = new Geo();
  const P = 0xffffff;
  // Pedestal.
  g.add(rbox(0.36, 0.04, 0.36, 0.01), M(0, 0.02, 0), 0x3a3d40, 0.6, 0.5);
  g.add(rbox(0.08, 0.3, 0.08, 0.01), M(0, 0.18, 0), 0x3a3d40, 0.6, 0.5);
  // Body with a domed top.
  g.add(rbox(0.5, 0.66, 0.44, 0.03), M(0, 0.66, 0), P, 0.42, 0.35, 1);
  g.add(cyl(0.22, 0.22, 0.5, 14, false), M(0, 0.99, 0, 0, 0, Math.PI / 2, 0.5, 1, 1), P, 0.42, 0.35, 1);
  // Window with today's paper behind it.
  g.add(rbox(0.4, 0.3, 0.02, 0.01), M(0, 0.78, 0.215), 0x1d1f22, 0.4, 0.3);
  g.add(BOXG, M(0, 0.77, 0.222, 0, 0, 0, 0.34, 0.24, 0.01), 0xe5e1d6, 0.15, 0.1);
  g.add(BOXG, M(0, 0.85, 0.228, 0, 0, 0, 0.3, 0.05, 0.004), 0x2a2a2a, 0.3, 0);
  for (let k = 0; k < 3; k++) g.add(BOXG, M(-0.06 + k * 0.01, 0.76 - k * 0.035, 0.228, 0, 0, 0, 0.18, 0.012, 0.004), 0x7a7a7a, 0.3, 0);
  g.add(BOXG, M(0.1, 0.75, 0.228, 0, 0, 0, 0.1, 0.09, 0.004), 0x5a6a78, 0.3, 0);
  // Handle and coin box.
  g.add(rbox(0.16, 0.035, 0.04, 0.012), M(0, 0.6, 0.24), 0xbfc4c7, 0.3, 0.9);
  g.add(rbox(0.14, 0.16, 0.1, 0.02), M(0.12, 1.1, 0.06), 0xa9aeb2, 0.35, 0.85);
  g.add(BOXG, M(0.12, 1.14, 0.111, 0, 0, 0, 0.03, 0.006, 0.004), 0x111111, 0.4, 0);
  return g.build();
}

function mailBox(): THREE.BufferGeometry {
  const g = new Geo();
  const P = 0xffffff;
  const W = 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-W / 2, 0);
  shape.lineTo(W / 2, 0);
  shape.lineTo(W / 2, 0.72);
  shape.absarc(0, 0.72, W / 2, 0, Math.PI, false);
  shape.lineTo(-W / 2, 0);
  const body = new THREE.ExtrudeGeometry(shape, { depth: 0.48, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2, curveSegments: 14 });
  body.translate(0, 0, -0.24);
  g.add(body, M(0, 0.3, 0), P, 0.45, 0.35, 1);
  // Legs.
  for (const [x, z] of [[-0.2, -0.19], [0.2, -0.19], [-0.2, 0.19], [0.2, 0.19]]) g.add(rbox(0.06, 0.32, 0.06, 0.01), M(x, 0.16, z), P, 0.5, 0.35, 1);
  // Pull-down chute and its handle, a pickup-times plate.
  g.add(rbox(0.4, 0.2, 0.05, 0.02), M(0, 1.02, 0.25, -0.35, 0, 0), P, 0.42, 0.35, 1);
  g.add(rbox(0.22, 0.03, 0.04, 0.012), M(0, 0.94, 0.29), 0xc0c4c7, 0.3, 0.9);
  g.add(BOXG, M(0, 0.68, 0.258, 0, 0, 0, 0.22, 0.14, 0.004), 0xdedbd2, 0.4, 0);
  g.add(BOXG, M(0, 0.48, 0.258, 0, 0, 0, 0.3, 0.025, 0.004), 0xd8d8d8, 0.4, 0.2);
  return g.build();
}

/** Concrete planter with soil; its shrub is foliage (see shrub()). */
function planter(): THREE.BufferGeometry {
  const g = new Geo();
  const conc = (p: V3) => new THREE.Color(0xb3aea4).multiplyScalar(0.85 + noise3(p.x * 12, p.y * 12, p.z * 12) * 0.2 - (p.y < 0.08 ? 0.12 : 0));
  g.add(rbox(1.25, 0.56, 0.62, 0.04, 3), M(0, 0.28, 0), 0xb3aea4, 0.85, 0, 0, { colorFn: conc });
  g.add(BOXG, M(0, 0.53, 0, 0, 0, 0, 1.13, 0.04, 0.5), 0x3a2a1d, 0.95, 0);
  return g.build();
}

function shrub(seed: number, sx: number, sz: number, h: number, leaf: number): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new Geo();
  const card = new THREE.PlaneGeometry(1, 1);
  const ctr = V(0, 0.5, 0);
  const n = Math.round(14 * sx * sz + 8);
  for (let k = 0; k < n; k++) {
    const p = V((r() - 0.5) * sx, 0.5 + h * (0.15 + r() * 0.6), (r() - 0.5) * sz);
    const s = 0.45 + r() * 0.3;
    const q = new THREE.Quaternion().setFromEuler(_e.set(r() * 6.28, r() * 6.28, r() * 6.28));
    const c = new THREE.Color(leaf).multiplyScalar(0.85 + r() * 0.3);
    g.add(card, new THREE.Matrix4().compose(p, q, _s.set(s, s, s)), c, 0.7, 0, 1, {
      normalFn: (pp) => pp.clone().sub(ctr).normalize().add(V(0, 0.4, 0)).normalize(),
      colorFn: (pp) => c.clone().multiplyScalar(0.55 + 0.45 * THREE.MathUtils.clamp((pp.y - 0.5) / (h * 0.6), 0, 1)),
    });
  }
  return g.build();
}

function bikeRack(withBike: boolean, seed: number): THREE.BufferGeometry {
  const g = new Geo();
  for (const x of [-0.6, 0, 0.6]) {
    const pts = [V(x, 0, -0.33), V(x, 0.55, -0.33), ...bez(V(x, 0.55, -0.33), V(x, 0.92, -0.33), V(x, 0.92, 0), 5).slice(1), ...bez(V(x, 0.92, 0), V(x, 0.92, 0.33), V(x, 0.55, 0.33), 5).slice(1), V(x, 0, 0.33)];
    g.add(tube(pts, () => 0.026, 8), I, 0xa9afb3, 0.4, 0.5);
    for (const z of [-0.33, 0.33]) g.add(cyl(0.06, 0.06, 0.012, 10), M(x, 0.006, z), 0x7d8286, 0.45, 0.8);
  }
  if (withBike) {
    const r = rng(seed);
    const col = new THREE.Color().setHSL(r(), 0.5, 0.35);
    addBicycle(g, 0.13 + 0.6 * Math.floor(r() * 2), col);
  }
  return g.build();
}

/** A bicycle standing upright along Z at x (wheels on the ground, front wheel towards +Z). */
export function addBicycle(g: Geo, x: number, col: THREE.Color): void {
  const wheel = new THREE.TorusGeometry(0.33, 0.022, 6, 28);
  const rim = new THREE.TorusGeometry(0.3, 0.008, 4, 28);
  const fz = 0.52;
  const bz = -0.52;
  for (const z of [fz, bz]) {
    g.add(wheel, M(x, 0.34, z, 0, Math.PI / 2, 0), 0x161616, 0.8, 0);
    g.add(rim, M(x, 0.34, z, 0, Math.PI / 2, 0), 0xb9bec2, 0.3, 0.9);
    for (let k = 0; k < 6; k++) g.add(cyl(0.003, 0.003, 0.6, 3), M(x, 0.34, z, k * 0.5236, 0, 0), 0xb0b4b8, 0.3, 0.9);
  }
  // Diamond frame.
  const BB = V(x, 0.3, -0.05);
  const seat = V(x, 0.82, -0.2);
  const head = V(x, 0.8, 0.38);
  const frame = (a: V3, b: V3, rr = 0.016) => g.add(tube([a, b], () => rr, 6), I, col, 0.35, 0.5);
  frame(BB, seat);
  frame(BB, head, 0.018);
  frame(seat.clone().add(V(0, -0.04, 0)), head.clone().add(V(0, -0.05, 0)));
  frame(V(x, 0.34, bz), BB, 0.012);
  frame(V(x, 0.34, bz), seat, 0.012);
  frame(head, V(x, 0.34, fz), 0.014);
  g.add(rbox(0.1, 0.04, 0.24, 0.015), M(x, 0.86, -0.22), 0x1a1a1a, 0.6, 0);
  frame(head, V(x, 0.95, 0.34), 0.012);
  g.add(cyl(0.012, 0.012, 0.52, 6), M(x, 0.95, 0.34, Math.PI / 2, 0, Math.PI / 2), 0x222222, 0.5, 0.4);
}

function bench(): THREE.BufferGeometry {
  const g = new Geo();
  const IR = 0x1e2224;
  const WOOD = 0xffffff; // tinted per instance
  for (const x of [-0.92, 0.92]) {
    // Cast end frame: front leg, rear leg sweeping up into the back support, an arm rest.
    g.add(tube(bez(V(x, 0, 0.26), V(x, 0.2, 0.3), V(x, 0.43, 0.24), 5), () => 0.028, 6), I, IR, 0.5, 0.4);
    g.add(tube([V(x, 0, -0.26), ...bez(V(x, 0.2, -0.2), V(x, 0.45, -0.14), V(x, 0.85, -0.3), 6)], () => 0.028, 6), I, IR, 0.5, 0.4);
    g.add(tube([V(x, 0.43, 0.26), V(x, 0.43, -0.18)], () => 0.025, 6), I, IR, 0.5, 0.4);
    g.add(tube(bez(V(x, 0.43, 0.24), V(x, 0.66, 0.3), V(x, 0.64, -0.17), 6), () => 0.024, 6), I, IR, 0.5, 0.4);
    for (const z of [-0.26, 0.26]) g.add(cyl(0.045, 0.05, 0.03, 8), M(x, 0.015, z), IR, 0.5, 0.4);
  }
  const wood = (p: V3) => new THREE.Color(0xffffff).multiplyScalar(0.85 + noise3(p.x * 30, p.y * 3, p.z * 3) * 0.25);
  const slat = rbox(2.1, 0.035, 0.085, 0.012);
  for (let k = 0; k < 4; k++) g.add(slat, M(0, 0.45, 0.2 - k * 0.105), WOOD, 0.72, 0, 1, { colorFn: wood });
  for (let k = 0; k < 3; k++) {
    const t = k / 2;
    g.add(slat, M(0, 0.56 + t * 0.26, -0.19 - t * 0.075, -0.3, 0, 0), WOOD, 0.72, 0, 1, { colorFn: wood });
  }
  return g.build();
}

function umbrella(g: Geo, x: number, z: number, h: number, R: number, gores: number, stripe: boolean): void {
  g.add(cyl(0.022, 0.022, h, 8), M(x, h / 2, z), 0xd8d6d0, 0.35, 0.8);
  for (let k = 0; k < gores; k++) {
    const cone = new THREE.ConeGeometry(R, R * 0.32, 1, 1, true, (k / gores) * Math.PI * 2, (Math.PI * 2) / gores);
    const tint = !stripe || k % 2 === 0 ? 1 : 0;
    g.addDouble(cone, M(x, h - 0.05, z), tint ? 0xffffff : 0xf2efe6, 0.85, 0, tint);
    // Scalloped valance.
    const val = new THREE.CylinderGeometry(R, R, 0.16, 1, 1, true, (k / gores) * Math.PI * 2, (Math.PI * 2) / gores);
    g.addDouble(val, M(x, h - 0.05 - R * 0.16 - 0.07, z), tint ? 0xffffff : 0xf2efe6, 0.85, 0, tint);
  }
  for (let k = 0; k < gores; k++) {
    const a = (k / gores) * Math.PI * 2;
    g.add(tube([V(x, h - 0.07 + R * 0.16, z), V(x + Math.sin(a) * R * 0.97, h - 0.07 - R * 0.16, z + Math.cos(a) * R * 0.97)], () => 0.007, 3), I, 0xcfcfcf, 0.4, 0.7);
  }
  g.add(new THREE.SphereGeometry(0.04, 8, 6), M(x, h + R * 0.16, z), 0xdddddd, 0.4, 0.6);
}

function bistroChair(g: Geo, x: number, z: number, face: number): void {
  const FR = 0x2a2b2c;
  const RATTAN = 0xa7814f;
  const m = new THREE.Matrix4().makeTranslation(x, 0, z).multiply(new THREE.Matrix4().makeRotationY(face));
  const at = (mm: THREE.Matrix4) => m.clone().multiply(mm);
  g.add(cyl(0.2, 0.2, 0.04, 16), at(M(0, 0.46, 0)), RATTAN, 0.8, 0);
  for (const [lx, lz] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]]) {
    g.add(tube([V(lx * 1.25, 0, lz * 1.25), V(lx, 0.45, lz)], () => 0.013, 5), m, FR, 0.45, 0.6);
  }
  // Hooped back.
  g.add(new THREE.TorusGeometry(0.18, 0.014, 5, 16, Math.PI), at(M(0, 0.78, -0.17, 0.12, 0, 0)), FR, 0.45, 0.6);
  for (const s of [-1, 1]) g.add(tube([V(s * 0.18, 0.46, -0.17), V(s * 0.18, 0.78, -0.2)], () => 0.013, 5), m, FR, 0.45, 0.6);
  g.add(BOXG, at(M(0, 0.7, -0.19, 0.12, 0, 0, 0.34, 0.12, 0.015)), RATTAN, 0.8, 0);
}

function cafeSet(): THREE.BufferGeometry {
  const g = new Geo();
  g.add(lathe([[0.001, 0], [0.24, 0], [0.24, 0.02], [0.05, 0.06], [0.03, 0.12]], 16), I, 0x252627, 0.45, 0.6);
  g.add(cyl(0.028, 0.028, 0.6, 8), M(0, 0.4, 0), 0x252627, 0.45, 0.6);
  g.add(cyl(0.36, 0.36, 0.03, 24), M(0, 0.73, 0), 0xe9e5dd, 0.3, 0.05);
  g.add(new THREE.TorusGeometry(0.36, 0.012, 4, 32), M(0, 0.73, 0, Math.PI / 2), 0x9fa3a5, 0.3, 0.9);
  // A cup and saucer, a sugar pot.
  g.add(cyl(0.06, 0.06, 0.008, 12), M(0.12, 0.75, 0.05), 0xffffff, 0.25, 0);
  g.add(cyl(0.035, 0.03, 0.06, 12), M(0.12, 0.783, 0.05), 0xffffff, 0.25, 0);
  g.add(cyl(0.025, 0.025, 0.06, 8), M(-0.1, 0.775, -0.08), 0xc0c4c6, 0.25, 0.9);
  bistroChair(g, -0.72, 0, Math.PI / 2);
  bistroChair(g, 0.72, 0, -Math.PI / 2);
  // Parasol on its own weighted base, with the coloured canopy tinted per instance.
  umbrella(g, 0, 0, 2.45, 1.3, 8, false);
  return g.build();
}

function stall(): THREE.BufferGeometry {
  const g = new Geo();
  const r = rng(77);
  const WOOD = 0x8a6440;
  const wood = (p: V3) => new THREE.Color(WOOD).multiplyScalar(0.8 + noise3(p.x * 2, p.y * 20, p.z * 20) * 0.35);
  g.add(rbox(2.0, 0.9, 0.95, 0.02), M(0, 0.45, 0), WOOD, 0.8, 0, 0, { colorFn: wood });
  for (let k = 0; k < 6; k++) g.add(BOXG, M(-0.85 + k * 0.34, 0.45, 0.48, 0, 0, 0, 0.3, 0.86, 0.012), 0x6f4f30, 0.8, 0, 0, { colorFn: wood });
  // Sloped display: crates of fruit and veg.
  const produce = [0xf28c28, 0xd7262b, 0x7fb935, 0xf5d238, 0x6b2a6b, 0x3e8a3a];
  const ball = new THREE.SphereGeometry(1, 7, 5);
  for (let c = 0; c < 4; c++) {
    const x = -0.72 + c * 0.48;
    g.add(BOXG, M(x, 0.98, 0.08, 0.25, 0, 0, 0.44, 0.14, 0.7), 0xb48a5a, 0.85, 0);
    const col = produce[(c * 2 + 1) % produce.length];
    for (let k = 0; k < 18; k++) {
      const px = x + (r() - 0.5) * 0.36;
      const pz = 0.08 + (r() - 0.5) * 0.6;
      g.add(ball, M(px, 1.07 - (pz - 0.08) * 0.25 + r() * 0.03, pz, 0, 0, 0, 0.05 + r() * 0.015), new THREE.Color(col).multiplyScalar(0.85 + r() * 0.3), 0.45, 0);
    }
  }
  // Posts and a striped canopy.
  for (const [x, z] of [[-1.0, 0.45], [1.0, 0.45], [-1.0, -0.45], [1.0, -0.45]]) g.add(cyl(0.025, 0.025, 2.4, 6), M(x, 1.2, z), 0x2b2b2b, 0.5, 0.5);
  for (let k = 0; k < 10; k++) {
    const x = -1.1 + (k + 0.5) * 0.22;
    g.add(BOXG, M(x, 2.38, 0.05, 0.22, 0, 0, 0.22, 0.012, 1.5), k % 2 ? 0xf4f1e8 : 0xffffff, 0.85, 0, k % 2 ? 0 : 1);
    g.add(BOXG, M(x, 2.2, 0.79, 0, 0, 0, 0.22, 0.2, 0.01), k % 2 ? 0xf4f1e8 : 0xffffff, 0.85, 0, k % 2 ? 0 : 1);
  }
  // Scales and a price board.
  g.add(rbox(0.25, 0.12, 0.2, 0.02), M(0.75, 0.96, -0.25), 0xd9d9d9, 0.3, 0.6);
  g.add(BOXG, M(-0.6, 1.3, 0.43, -0.2, 0, 0, 0.4, 0.28, 0.02), 0x1b2420, 0.9, 0);
  return g.build();
}

function foodCart(): THREE.BufferGeometry {
  const g = new Geo();
  const STEEL = 0xc9ced2;
  g.add(rbox(1.5, 0.62, 0.78, 0.05, 3), M(0, 0.68, 0), STEEL, 0.28, 0.9);
  g.add(rbox(1.52, 0.04, 0.8, 0.015), M(0, 1.0, 0), 0xdde1e4, 0.25, 0.9);
  // Coloured side panel (tinted per instance).
  g.add(BOXG, M(0, 0.68, 0.395, 0, 0, 0, 1.3, 0.4, 0.01), 0xffffff, 0.5, 0.1, 1);
  // Lids, condiments, a sneeze guard frame.
  for (let k = 0; k < 3; k++) g.add(rbox(0.3, 0.05, 0.28, 0.02), M(-0.45 + k * 0.4, 1.04, -0.1), 0xb5bbbf, 0.25, 0.9);
  for (const [c, x] of [[0xd8262b, 0.45], [0xf2c21b, 0.52]] as [number, number][]) g.add(cyl(0.03, 0.03, 0.18, 8), M(x, 1.11, 0.2), c, 0.4, 0);
  // Wheels at one end, a leg and a handle at the other.
  for (const s of [-1, 1]) {
    g.add(new THREE.TorusGeometry(0.2, 0.045, 6, 18), M(0.5, 0.24, s * 0.43), 0x151515, 0.85, 0);
    g.add(cyl(0.16, 0.16, 0.04, 14), M(0.5, 0.24, s * 0.43, Math.PI / 2, 0, 0), 0xa0a5a9, 0.35, 0.85);
  }
  g.add(cyl(0.035, 0.035, 0.4, 8), M(-0.6, 0.2, 0), 0x333333, 0.5, 0.5);
  g.add(tube([V(-0.75, 0.9, -0.3), V(-1.0, 0.95, -0.3), V(-1.0, 0.95, 0.3), V(-0.75, 0.9, 0.3)], () => 0.02, 6), I, 0x333333, 0.5, 0.5);
  umbrella(g, 0.1, 0, 2.3, 1.05, 8, true);
  return g.build();
}

// ---------------------------------------------------------------------------

export interface StreetHD {
  group: THREE.Group;
  /** Traffic-light lenses, one instance per slot (same order as `slots`). */
  trafficLens: THREE.InstancedMesh;
  slots: { node: number; axis: TravelAxis; color: 'red' | 'amber' | 'green' }[];
  /** Light pools under the lamps (the city view drives the opacity). */
  poolMat: THREE.MeshBasicMaterial;
  /** Once per frame before rendering: street cell levels and the shared far chunks (FarPacker). */
  updateFar(camera: THREE.Camera): void;
  /** Once per frame: the wind, the loose leaves and paper blowing about, the shared wind / wet uniforms. */
  updateWind(dt: number, elapsed: number, input: WindInput): void;
  /** Static litter and the pool blowing about (dev: `game.view.cityView.litter`). */
  litter: { counts: Record<string, number>; wind: WindLitter };
}

const LENS_HUE = { red: [1, 0.1, 0.06], amber: [1, 0.55, 0.06], green: [0.1, 1, 0.55] } as const;

export function buildStreetHD(city: City, registry: Map<number, PropInstance[]>, uNight: { value: number }): StreetHD {
  const group = new THREE.Group();
  const uTime = { value: 0 };
  const hard = hardMaterial();
  const barkMat = barkMaterial();
  const far = new FarPacker();
  const leafMat = foliageMaterial(leafTexture(), uTime, 'leaf');
  const frondMat = foliageMaterial(frondTexture(), uTime, 'frond');
  const groundMat = new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 0.85, metalness: 0.2, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const lampLensMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, side: THREE.DoubleSide });

  // Street names: every road along X then along Z (56 atlas cells is plenty).
  const names: string[] = [];
  const nameIdx = { x: [] as number[], z: [] as number[] };
  city.roadsX.forEach((_, i) => {
    nameIdx.x[i] = names.length;
    names.push(streetName(city, 'x', i));
  });
  city.roadsZ.forEach((_, i) => {
    nameIdx.z[i] = names.length;
    names.push(streetName(city, 'z', i));
  });
  const signMat = signMaterial(signAtlas(names), { uNight, night: 0.9 });
  const cellOf = (k: number): number[] => (k < 56 ? nameCell(k) : nameCell(0));

  const trsY = (x: number, y: number, z: number, rot: number, s = 1, sy = s) => M(x, y, z, 0, rot, 0, s, sy, s);

  // ---- Traffic signals.
  const slots: StreetHD['slots'] = [];
  const lensMats: THREE.Matrix4[] = [];
  const hues: number[] = [];
  const signalModels = new Map<string, SignalModel & { batch: Batch }>();
  const blade = new Geo();
  blade.add(new THREE.PlaneGeometry(1.5, 0.375), M(0, 0, -0.012), 0xffffff);
  blade.add(new THREE.PlaneGeometry(1.5, 0.375), M(0, 0, 0.012, 0, Math.PI, 0), 0xffffff);
  const bladeGeo = blade.build();
  const blades = new Batch([[bladeGeo, 0], [null, 260]], signMat, true, 'aCell', 4);
  const lensDisc = new THREE.CircleGeometry(0.12, 14).rotateY(Math.PI);
  const poleTints = [new THREE.Color(0x9da3a6), new THREE.Color(0x2c302c), new THREE.Color(0x3a3d40)];
  // Signal poles are tagged after the props (knockdown.ts), so a tank can lay them flat.
  let signalTag = city.props.length;
  const lensTags: number[] = [];
  // (City.signals: every approach to every junction with lights, in the order knockdown.ts tags them.)
  for (const s of city.signals()) {
    {
      const tag = signalTag++;
      const n = city.traffic.nodes[s.node];
      const { ux, uz, axis } = s;
      const h = Math.atan2(ux, uz);
      const px = s.x;
      const pz = s.z;
      const gy = city.terrain(px, pz);
      const armLen = Math.round(s.half * 2) / 2;
      const near = s.avenue;
      const key = `${armLen}|${near}`;
      let sm = signalModels.get(key);
      if (!sm) {
        const hiM = makeSignal(armLen, near, true);
        const loM = makeSignal(armLen, near, false);
        sm = { ...hiM, batch: new Batch([[hiM.hi, 0], [loM.hi, 170], [null, 600]], hard, true) };
        signalModels.set(key, sm);
      }
      const world = trsY(px, gy, pz, h);
      const district = city.districtAt(px, pz).id;
      const tint = district === 'westgate' || district === 'canals' ? poleTints[1] : district === 'downtown' || district === 'lantern' ? poleTints[2] : poleTints[0];
      sm.batch.add(world, tint, tag);
      sm.lenses.forEach((lp, i) => {
        const color = (['red', 'amber', 'green'] as const)[i % 3];
        slots.push({ node: n.id, axis, color });
        lensMats.push(world.clone().multiply(new THREE.Matrix4().makeTranslation(lp.x, lp.y, lp.z)));
        lensTags.push(tag);
        hues.push(...LENS_HUE[color]);
      });
      // Name of the cross street on a blade on top of the arm, readable from both sides.
      const crossIdx = axis === 'x' ? nameIdx.x[n.gx] : nameIdx.z[n.gz];
      blades.add(world.clone().multiply(M(1.35, 6.25, 0)), 0xffffff, tag, cellOf(crossIdx));
    }
  }
  for (const sm of signalModels.values()) group.add(sm.batch.build(registry, city, 200, false, far));
  group.add(blades.build(registry, city, 200, true));
  const trafficLens = new THREE.InstancedMesh(lensDisc, trafficLensMaterial(), Math.max(1, lensMats.length));
  const offCol = new THREE.Color(0x221d1d);
  lensMats.forEach((mm, i) => {
    trafficLens.setMatrixAt(i, mm);
    trafficLens.setColorAt(i, offCol);
  });
  trafficLens.geometry = lensDisc.clone();
  trafficLens.geometry.setAttribute('aHue', new THREE.InstancedBufferAttribute(new Float32Array(hues), 3));
  trafficLens.count = lensMats.length;
  lensTags.forEach((t, i) => {
    let l = registry.get(t);
    if (!l) registry.set(t, (l = []));
    l.push({ mesh: trafficLens, index: i, matrix: lensMats[i], hide: true });
  });
  trafficLens.instanceMatrix.needsUpdate = true;
  trafficLens.computeBoundingSphere();
  trafficLens.frustumCulled = false;
  group.add(trafficLens);

  // ---- Props.
  const palmy = (x: number, z: number) => {
    const id = city.districtAt(x, z).id;
    return id === 'strip' || id === 'coral';
  };
  const heritage = (x: number, z: number) => {
    const id = city.districtAt(x, z).id;
    return id === 'westgate' || id === 'canals';
  };
  const cobraDistrict = (x: number, z: number) => {
    const id = city.districtAt(x, z).id;
    return id === 'strip' || id === 'coral' || id === 'heights' || id === 'palmcrest' || id === 'harbor';
  };
  const lampModels = [modernLamp(false), modernLamp(true), heritageLamp()];
  const lampBatches = lampModels.map((lm) => new Batch([[lm.hi, 0], [lm.lo, 150], [null, 600]], hard, true));
  const lampLens = lampModels.map((lm) => new Batch([[lm.lens, 0], [null, 600]], lampLensMat, false));
  const signs = new Batch([[(() => {
    const s = new Geo();
    s.add(new THREE.PlaneGeometry(0.46, 0.46), M(0, 0, 0.012), 0xffffff);
    s.add(new THREE.PlaneGeometry(0.46, 0.46), M(0, 0, -0.012, 0, Math.PI, 0), 0xffffff, 0.6, 0, 0, {});
    // The back is the plain metal margin of the cell.
    const g = s.build();
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 6; i < 12; i++) uv.setXY(i, 0.01, 0.01);
    return g;
  })(), 0], [null, 200]], signMat, true, 'aCell', 4);
  const pools: { x: number; y: number; z: number; tag: number; s: number }[] = [];

  // Two growth forms per species, so a row of street trees is never a row of clones.
  const trees = SPECIES.flatMap((sp, i) => [makeTree(sp, 101 + i * 37), makeTree(sp, 977 + i * 53)]);
  const treeWood = trees.map((t) => new Batch([[t.wood, 0], [t.woodLo, 140], [null, 650]], barkMat, true));
  const treeLeaves = trees.map((t) => new Batch([[t.leaves, 0], [t.leavesLo, 140], [null, 650]], leafMat, true));
  const palms = [makePalm('queen', 9), makePalm('date', 21)];
  const palmTrunk = palms.map((p) => new Batch([[p.trunk, 0], [p.trunkLo, 150]], barkMat, true));
  const palmFronds = palms.map((p) => new Batch([[p.fronds, 0], [p.frondsLo, 150]], frondMat, true));
  const grate = new Batch([[new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2).setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 0.5, 1, 0, 0, 0.5, 0], 2)), 0], [null, 140]], groundMat, false);
  const litter = new Batch([[new THREE.PlaneGeometry(3.6, 3.6).rotateX(-Math.PI / 2).setAttribute('uv', new THREE.Float32BufferAttribute([0.5, 1, 1, 1, 0.5, 0, 1, 0], 2)), 0], [null, 110]], groundMat, false);
  const SMALL = 160;
  const small = {
    hydrant: new Batch([[hydrant(), 0], [null, SMALL]], hard, true),
    bin: new Batch([[litterBin(), 0], [null, SMALL]], hard, true),
    newsbox: new Batch([[newsBox(), 0], [null, SMALL]], hard, true),
    mailbox: new Batch([[mailBox(), 0], [null, SMALL]], hard, true),
    planter: new Batch([[planter(), 0], [null, SMALL]], hard, true),
    rack: new Batch([[bikeRack(false, 1), 0], [null, SMALL]], hard, true),
    rackBike: new Batch([[bikeRack(true, 4), 0], [null, SMALL]], hard, true),
    bench: new Batch([[bench(), 0], [null, SMALL]], hard, true),
    cafe: new Batch([[cafeSet(), 0], [null, SMALL]], hard, true),
    stall: new Batch([[stall(), 0], [null, SMALL]], hard, true),
    cart: new Batch([[foodCart(), 0], [null, SMALL]], hard, true),
  };
  const shrubs = [shrub(3, 1.0, 0.42, 0.75, 0x4f7a34), shrub(8, 1.0, 0.42, 0.6, 0x5d8c3a), shrub(13, 1.0, 0.42, 0.9, 0x3f6a2e)].map((g) => new Batch([[g, 0], [null, SMALL]], leafMat, true));
  const flowers = new Batch([[(() => {
    const g = new Geo();
    const r = rng(17);
    const ball = new THREE.SphereGeometry(1, 6, 4);
    for (let k = 0; k < 22; k++) g.add(ball, M((r() - 0.5) * 1.0, 0.85 + r() * 0.25, (r() - 0.5) * 0.4, 0, 0, 0, 0.045), 0xffffff, 0.6, 0, 1);
    return g.build();
  })(), 0], [null, 150]], hard, true);

  // Where a street tree stands on paving (grate) rather than lawn.
  const plazas = city.closedAreas().filter((a) => a.kind === 'plaza').map((a) => a.box);
  const onPaving = (x: number, z: number) => {
    if (plazas.some((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ)) return true;
    for (const b of city.blocks) {
      const bx = b.box;
      if (x < bx.minX - 0.5 || x > bx.maxX + 0.5 || z < bx.minZ - 0.5 || z > bx.maxZ + 0.5) continue;
      if (b.park) return false;
      const edge = Math.min(x - bx.minX, bx.maxX - x, z - bx.minZ, bx.maxZ - z);
      return edge < 3.5;
    }
    return false;
  };

  /** A street tree: random turn, a slight lean, crowns a little wider or narrower than the model. */
  const treeMatrix = (x: number, y: number, z: number, k: number, s: number) => {
    const lean = 0.012 + hash(k * 1.31) * 0.05;
    const dir = hash(k * 2.17) * Math.PI * 2;
    const wide = 0.86 + hash(k * 3.9) * 0.3;
    return M(x, y, z, Math.cos(dir) * lean, hash(k * 4.3) * Math.PI * 2, Math.sin(dir) * lean, s * wide, s * (0.88 + hash(k * 6.1) * 0.24), s * wide * (0.92 + hash(k * 7.7) * 0.16));
  };
  // The extra street trees of the built-up districts (spots from streetDressing.ts), in grates.
  for (const t of dressingTreeSpots(city)) {
    const gy = city.groundHeight(t.x, t.z);
    const k = 5000 + t.k;
    const id = city.districtAt(t.x, t.z).id;
    const sp = (id === 'heights' ? (hash(k) < 0.6 ? 2 : 0) : id === 'harbor' ? 1 : Math.floor(hash(k) * 3) % 3) * 2 + (hash(k * 5.3) < 0.5 ? 0 : 1);
    const s = 0.62 + hash(k * 1.9) * 0.4;
    const m = treeMatrix(t.x, gy, t.z, k, s);
    treeWood[sp].add(m);
    const turn = hash(k * 0.37) < 0.08;
    treeLeaves[sp].add(m, turn ? new THREE.Color(1.25, 0.95, 0.45) : new THREE.Color(0.88 + hash(k * 2.1) * 0.24, 0.9 + hash(k * 2.9) * 0.18, 0.85 + hash(k * 2.3) * 0.2));
    grate.add(trsY(t.x, gy + 0.025, t.z, 0));
    if (hash(k * 8.3) < 0.6) litter.add(trsY(t.x + (hash(k * 3.3) - 0.5) * 1.6, gy + 0.03, t.z + (hash(k * 4.4) - 0.5) * 1.6, hash(k) * 6.28, 0.7 + hash(k * 5.5) * 0.5));
  }
  const BIN_COLS = [0x2d3b33, 0x1f2326, 0x30353a, 0x3b4a3e];
  const NEWS_COLS = [0x1d4ed8, 0xc62828, 0xe8a317, 0x2e7d32, 0x37474f];
  const CANOPY = [0x8c1d24, 0x1f3f5c, 0x2f5d43, 0xd9cdb0, 0x5a2a3c, 0xc4581d];
  const WOOD_COLS = [0x8d5f3a, 0x7a5233, 0x6b6f4e, 0x9a6a3e];
  city.props.forEach((p, pi) => {
    const gy = city.groundHeight(p.x, p.z);
    const h1 = hash(pi * 1.7 + 0.3);
    const h2 = hash(pi * 3.1 + 1.9);
    const at = trsY(p.x, gy, p.z, p.rot);
    if (p.kind === 'lamp') {
      const style = heritage(p.x, p.z) ? 2 : cobraDistrict(p.x, p.z) ? 1 : 0;
      // Posts are never quite plumb.
      const lt = M(p.x, gy, p.z, (h1 - 0.5) * 0.016, p.rot, (h2 - 0.5) * 0.016);
      lampBatches[style].add(lt, 0xffffff, pi);
      lampLens[style].add(lt, 0xffffff, pi);
      const reach = lampModels[style].reach;
      const fx = Math.sin(p.rot);
      const fz = Math.cos(p.rot);
      pools.push({ x: p.x + fx * reach, y: city.groundHeight(p.x + fx * reach, p.z + fz * reach), z: p.z + fz * reach, tag: pi, s: style === 2 ? 7 : 11 });
      // Parking signs on some modern posts, facing along the kerb.
      if (style !== 2 && h1 < 0.3) {
        const cell = squareCell(h2 < 0.45 ? 0 : h2 < 0.75 ? 2 : 1);
        const sd = h2 < 0.5 ? 1 : -1;
        signs.add(at.clone().multiply(M(sd * 0.085, 2.55, 0, 0, (sd * Math.PI) / 2, 0)), 0xffffff, pi, cell);
      }
    } else if (p.kind === 'palm' && !palmy(p.x, p.z)) {
      const id = city.districtAt(p.x, p.z).id;
      const sp = (id === 'westgate' ? (h1 < 0.75 ? 0 : 1) : id === 'canals' ? (h1 < 0.7 ? 1 : 0) : id === 'heights' ? (h1 < 0.6 ? 2 : 0) : Math.floor(h1 * 3) % 3) * 2 + (hash(pi * 5.3) < 0.5 ? 0 : 1);
      const s = 0.78 + h2 * 0.5;
      const m = treeMatrix(p.x, gy, p.z, pi, s);
      treeWood[sp].add(m, 0xffffff, pi);
      // Leaf colour drifts a little tree to tree (one in twelve already turning).
      const turn = hash(pi * 0.37) < 0.08;
      const lc = turn ? new THREE.Color(1.25, 0.95, 0.45) : new THREE.Color(0.9 + h1 * 0.2, 0.92 + h2 * 0.16, 0.85 + hash(pi * 2.3) * 0.2);
      treeLeaves[sp].add(m, lc, pi);
      if (onPaving(p.x, p.z)) grate.add(trsY(p.x, gy + 0.025, p.z, Math.round(p.rot / (Math.PI / 2)) * (Math.PI / 2)));
      litter.add(trsY(p.x + (h1 - 0.5) * 1.5, gy + 0.03, p.z + (h2 - 0.5) * 1.5, h1 * 6.28, 0.8 + h2 * 0.6));
      if (hash(pi * 9.1) < 0.5) litter.add(trsY(p.x + (h2 - 0.5) * 3, gy + 0.031, p.z + (h1 - 0.5) * 3, h2 * 6.28, 0.6 + h1 * 0.5));
    } else if (p.kind === 'palm') {
      const k = h1 < 0.7 ? 0 : 1;
      const s = (k === 0 ? 0.8 : 0.85) + h2 * 0.4;
      const m = trsY(p.x, gy, p.z, p.rot, s);
      palmTrunk[k].add(m, 0xffffff, pi);
      palmFronds[k].add(m, new THREE.Color(0.92 + h1 * 0.16, 0.95 + h2 * 0.1, 0.9 + hash(pi * 2.3) * 0.15), pi);
    } else if (p.kind === 'hydrant') {
      const yellow = city.districtAt(p.x, p.z).id === 'harbor' || h1 < 0.15;
      small.hydrant.add(trsY(p.x, gy, p.z, p.rot + (h2 - 0.5) * 0.6), yellow ? 0xd9a514 : 0xb5161b, pi);
    } else if (p.kind === 'bin') {
      small.bin.add(trsY(p.x, gy, p.z, p.rot + (h2 - 0.5) * 0.5), new THREE.Color(BIN_COLS[Math.floor(h1 * BIN_COLS.length)]).multiplyScalar(0.75 + hash(pi * 3.7) * 0.45), pi);
    } else if (p.kind === 'newsbox') {
      small.newsbox.add(trsY(p.x, gy, p.z, p.rot + (h2 - 0.5) * 0.3), NEWS_COLS[Math.floor(h1 * NEWS_COLS.length)], pi);
    } else if (p.kind === 'mailbox') {
      small.mailbox.add(trsY(p.x, gy, p.z, p.rot), 0x1d3f8f, pi);
    } else if (p.kind === 'planter') {
      const m = trsY(p.x, gy, p.z, p.rot);
      small.planter.add(m, 0xffffff, pi);
      shrubs[Math.floor(h1 * 3)].add(m, new THREE.Color(0.9 + h2 * 0.2, 0.95, 0.9), pi);
      if (h2 < 0.45) flowers.add(m, [0xd23b5a, 0xf2c230, 0xa05bc8, 0xf5f0f0][Math.floor(hash(pi * 7.7) * 4)], pi);
    } else if (p.kind === 'bikerack') {
      (h1 < 0.45 ? small.rackBike : small.rack).add(at, 0xffffff, pi);
    } else if (p.kind === 'cafe') {
      small.cafe.add(trsY(p.x, gy, p.z, p.rot + h2 * 0.5), CANOPY[Math.floor(h1 * CANOPY.length)], pi);
    } else if (p.kind === 'stall') {
      small.stall.add(at, CANOPY[Math.floor(h1 * CANOPY.length)], pi);
    } else if (p.kind === 'cart') {
      small.cart.add(at, [0xc62828, 0x1565c0, 0x2e7d32, 0xf9a825][Math.floor(h1 * 4)], pi);
    } else {
      // Benches weather differently: fresh varnish, sun-bleached grey, darkened with grime.
      const wood = new THREE.Color(WOOD_COLS[Math.floor(h1 * WOOD_COLS.length)]);
      if (h2 < 0.3) wood.lerp(new THREE.Color(0x8a8780), 0.55);
      wood.multiplyScalar(0.7 + hash(pi * 4.7) * 0.4);
      small.bench.add(at, wood, pi);
    }
  });
  const all: Batch[] = [...lampBatches, ...lampLens, ...treeWood, ...treeLeaves, ...palmTrunk, ...palmFronds, ...Object.values(small), ...shrubs, flowers, signs];
  for (const b of all) if (b.items.length) group.add(b.build(registry, city, 150, false, far));
  group.add(grate.build(null, city, 150, false, far), litter.build(null, city, 150, false, far));

  // Warm pools of light under the lamps: a soft radial falloff, stretched along the kerb.
  const [pc, pg] = canvas(128, 128);
  const grd = pg.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grd.addColorStop(0.7, 'rgba(255,255,255,0.15)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  pg.fillStyle = grd;
  pg.fillRect(0, 0, 128, 128);
  const poolMat = new THREE.MeshBasicMaterial({ map: tex(pc), color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const poolBatch = new Batch([[new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), 0], [null, 600]], poolMat, false);
  for (const pl of pools) poolBatch.add(M(pl.x, pl.y + 0.06, pl.z, 0, 0, 0, pl.s, 1, pl.s), 0xffc27a, pl.tag);
  group.add(poolBatch.build(registry, city, 150, true, far));

  // The lived-in layer: rubbish, bins, bikes, posters, scaffolding, road works, pigeons, lanterns.
  group.add(buildStreetClutter(city, { hard, uNight, registry, far }));
  // Loose litter and leaves (static, gathered round the camera) and the ones blowing about.
  const looseLitter = buildStreetLitter(city, hard);
  group.add(looseLitter.group);
  const windLitter = new WindLitter(city, hard);
  group.add(windLitter.mesh);
  far.finish();
  group.add(far.group);

  // Per frame: wind time, and the lamp glass lights up at dusk.
  const dayLens = new THREE.Color(0.36, 0.37, 0.36);
  const nightLens = new THREE.Color(4.2, 3.1, 1.9);
  trafficLens.onBeforeRender = () => {
    uTime.value = performance.now() / 1000;
    const k = THREE.MathUtils.smoothstep(uNight.value, 0.15, 0.6);
    lampLensMat.color.copy(dayLens).lerp(nightLens, k);
  };
  return {
    group,
    trafficLens,
    slots,
    poolMat,
    updateFar: (camera) => {
      far.update(camera);
      looseLitter.update(camera);
    },
    updateWind: (dt, elapsed, input) => windLitter.update(dt, elapsed, input),
    litter: { counts: looseLitter.counts, wind: windLitter },
  };
}


/** Ultra: where each street lamp's light actually is (modern arms reach out over the road; heritage lanterns sit on the post). */
export function lampHeads(city: City): { x: number; y: number; z: number; prop: number }[] {
  const out: { x: number; y: number; z: number; prop: number }[] = [];
  city.props.forEach((p, prop) => {
    if (p.kind !== 'lamp') return;
    const id = city.districtAt(p.x, p.z).id;
    const gy = city.groundHeight(p.x, p.z);
    if (id === 'westgate' || id === 'canals') out.push({ x: p.x, y: gy + 4.6, z: p.z, prop });
    else out.push({ x: p.x + Math.sin(p.rot) * 2.45, y: gy + 7.8, z: p.z + Math.cos(p.rot) * 2.45, prop });
  });
  // Fort Bayview's floodlights (negative ids: no street prop), over the pool each one lights in the
  // sim (military.ts), so the yard is lit where the guards can see you at night.
  city.base?.floodlights.forEach((f, k) => out.push({ x: f.lx, y: city.groundHeight(f.lx, f.lz) + f.h, z: f.lz, prop: -1 - k }));
  return out;
}
