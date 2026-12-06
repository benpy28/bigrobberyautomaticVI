/**
 * District architecture and city landmarks (original designs in the spirit of
 * a hilly bay city): Victorian gables and bay windows, flared lantern-district
 * roofs, the pyramid tower, murals, warehouse roll-up doors, waterfront
 * canopies, a red suspension bridge, a pier, harbour cranes, lantern strings
 * and a district gate.
 */
import { wallColor } from './wallColor';
import * as THREE from 'three';
import type { City } from '../world/city';
import { SIDEWALK } from '../world/city';
import { forward, right } from '../core/math';
import { BOX, CYL, glow, litFromInside, mat, nightGlow, SPHERE, textTexture } from './materials';
import { waterMaterial } from './water';

/** Ultra-only inputs: the night factor and a clock (lit things switch on at dusk, pools ripple). */
export interface LandmarkFx {
  uNight: { value: number };
  uTime: { value: number };
}

/** Triangular prism, base 1x1 on the XZ plane, apex ridge along Z at y = 1. */
function prismGeometry(): THREE.BufferGeometry {
  const v = [
    [-0.5, 0, -0.5], [0.5, 0, -0.5], [0, 1, -0.5],
    [-0.5, 0, 0.5], [0.5, 0, 0.5], [0, 1, 0.5],
  ];
  const tri = (a: number, b: number, c: number) => [...v[a], ...v[b], ...v[c]];
  const pos = [
    ...tri(0, 2, 1), ...tri(3, 4, 5), // gable ends
    ...tri(0, 3, 5), ...tri(0, 5, 2), // left slope
    ...tri(1, 2, 5), ...tri(1, 5, 4), // right slope
    ...tri(0, 1, 4), ...tri(0, 4, 3), // bottom
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

class Batch {
  private m: THREE.Matrix4[] = [];
  private c: THREE.Color[] = [];
  private tmp = new THREE.Object3D();
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, ry = 0, rx = 0): void {
    this.tmp.position.set(x, y, z);
    this.tmp.rotation.set(rx, ry, 0, 'YXZ');
    this.tmp.scale.set(sx, sy, sz);
    this.tmp.updateMatrix();
    this.m.push(this.tmp.matrix.clone());
    this.c.push(new THREE.Color(color));
  }
  build(geo: THREE.BufferGeometry, material: THREE.Material, cast = true): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, material, Math.max(1, this.m.length));
    this.m.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, this.c[i]);
    });
    mesh.count = this.m.length;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    return mesh;
  }
}

const shade = (c: number, k: number) => new THREE.Color(c).multiplyScalar(k).getHex();

/**
 * Ultra: the front of a Victorian bay window. Painted panels (the instance colour) with a tall sash
 * window per storey on the facade's 3.4 m grid: white frames, glazing bars, glass that mirrors the
 * sky, rooms behind lit at random at night.
 */
function bayWindowMaterial(uNight: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBNight = uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBP;\nflat varying vec3 vBS;\nvarying vec3 vBN;\nflat varying float vBSeed;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        {
          mat4 im = modelMatrix;
          #ifdef USE_INSTANCING
            im = modelMatrix * instanceMatrix;
          #endif
          vBS = vec3(length(im[0].xyz), length(im[1].xyz), length(im[2].xyz));
          vBP = position * vBS;
          vBN = normal;
          vBSeed = fract(sin(dot(im[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
        }`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBNight;\nvarying vec3 vBP;\nflat varying vec3 vBS;\nvarying vec3 vBN;\nflat varying float vBSeed;\nfloat bBand(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float bGlass = 0.0;
        vec3 bRoom = vec3(0.0);
        if (vBN.z > 0.5) {
          vec2 p = vBP.xy + vBS.xy * 0.5;
          float y = p.y + 0.4;
          float row = floor(y / 3.4);
          float fy = y - row * 3.4;
          vec2 fw = fwidth(p) + 1e-4;
          float win = bBand(p.x, 0.2, vBS.x - 0.2, fw.x) * bBand(fy, 0.75, 2.95, fw.y);
          float inner = bBand(p.x, 0.29, vBS.x - 0.29, fw.x) * bBand(fy, 0.84, 2.86, fw.y);
          float bars = max(1.0 - smoothstep(0.03, 0.03 + fw.x, abs(p.x - vBS.x * 0.5)), 1.0 - smoothstep(0.035, 0.035 + fw.y, abs(fy - 1.85)));
          float casing = bBand(p.x, 0.12, vBS.x - 0.12, fw.x) * bBand(fy, 0.67, 3.05, fw.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.84, 0.8), casing);
          diffuseColor.rgb *= mix(1.0, 0.75, casing * (1.0 - win));
          bGlass = inner * (1.0 - bars);
          float h = fract(sin(row * 17.3 + vBSeed * 91.1) * 4375.85);
          float lit = step(h, mix(0.05, 0.55, uBNight));
          // Curtains pulled half across, a warm lamp behind, a dim room by day.
          float curt = 1.0 - smoothstep(0.25, 0.27, abs(p.x / vBS.x - 0.5) * 2.0 - 0.45 * fract(h * 7.0));
          vec3 roomC = mix(vec3(1.0, 0.72, 0.42) * (0.25 + 0.3 * smoothstep(1.0, 2.6, fy)), vec3(0.7, 0.42, 0.3) * 0.35, curt);
          bRoom = roomC * lit * mix(0.25, 1.4, uBNight) + mix(vec3(0.05, 0.045, 0.04) * (0.6 + 0.6 * smoothstep(0.9, 2.8, fy)), vec3(0.16, 0.13, 0.11), curt) * (1.0 - uBNight);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.015), bGlass);
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.12, bGlass);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += bRoom * bGlass;');
  };
  m.customProgramCacheKey = () => 'bayWindow';
  return m;
}

/** Ultra: clipped hedges: leafy colour variation and bumpy leaves instead of a flat green box. */
export function hedgeMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n{ vec4 hp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nhp = instanceMatrix * hp;\n#endif\nvHW = (modelMatrix * hp).xyz; }');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vHW;
        float hH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float hN(vec3 p) {
          vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hH(i), hH(i + vec3(1, 0, 0)), f.x), mix(hH(i + vec3(0, 1, 0)), hH(i + vec3(1, 1, 0)), f.x), f.y),
                     mix(mix(hH(i + vec3(0, 0, 1)), hH(i + vec3(1, 0, 1)), f.x), mix(hH(i + vec3(0, 1, 1)), hH(i + vec3(1, 1, 1)), f.x), f.y), f.z);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float hLeaf = hN(vHW * 9.0) * 0.6 + hN(vHW * 2.3) * 0.4;
        float hDet = 1.0 - smoothstep(0.02, 0.08, length(fwidth(vHW)));
        diffuseColor.rgb *= mix(0.85, 0.55 + 0.75 * hLeaf, hDet);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.15, 1.1, 0.7), smoothstep(0.65, 0.9, hN(vHW * 0.9)) * 0.5);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          float bh = hN(vHW * 9.0) * hDet;
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          float bx = dFdx(bh), by = dFdy(bh);
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
          float det = dot(dpx, r1);
          vec3 grad = sign(det) * (bx * r1 + by * r2);
          normal = normalize(abs(det) * normal - grad * 0.35);
        }`,
      );
  };
  m.customProgramCacheKey = () => 'hedge';
  return m;
}

/** Per-district building dressing. */
export function dressBuildings(city: City, fx?: LandmarkFx): THREE.Group {
  const group = new THREE.Group();
  const roofs = new Batch();
  const boxes = new Batch();
  const glows = new Batch();
  const pools = new Batch();
  const faces = new Batch();
  const bays = new Batch();
  const hedges = new Batch();
  const cones = new Batch();
  for (const [bi, b] of city.buildings.entries()) {
    const bcol = fx ? wallColor(b, bi) : b.color;
    const d = b.door;
    const f = forward(d.facing);
    const r = right(d.facing);
    const bx = (b.box.minX + b.box.maxX) / 2;
    const bz = (b.box.minZ + b.box.maxZ) / 2;
    const bw = b.box.maxX - b.box.minX;
    const bd = b.box.maxZ - b.box.minZ;
    // Facade width (along the street) and depth.
    const fw = d.side === 'x-' || d.side === 'x+' ? bd : bw;
    const fd = d.side === 'x-' || d.side === 'x+' ? bw : bd;
    const top = b.base + b.height;
    switch (b.style) {
      case 'victorian': {
        // Steep gable roof running back from the street, painted trim, a two-storey bay window.
        roofs.add(bx, top, bz, fw + 0.4, Math.min(5, fw * 0.5), fd + 0.4, fx ? [0x3a3836, 0x4a4038, 0x33373a, 0x5a4a3e][bi % 4] : shade(bcol, 0.55), d.facing + Math.PI / 2 * 0 + (d.side === 'x-' || d.side === 'x+' ? 0 : 0));
        for (const y of [b.base + 4.3, top - 0.25]) boxes.add(d.x + f.x * 0.12, y, d.z + f.z * 0.12, fw, 0.25, 0.2, 0xffffff, d.facing);
        const bwx = d.x + f.x * 0.55 - r.x * fw * 0.22;
        const bwz = d.z + f.z * 0.55 - r.z * fw * 0.22;
        boxes.add(bwx, b.base + 4.4 + (b.height - 4.4) / 2, bwz, Math.min(2.6, fw * 0.4), b.height - 5, 1.0, shade(bcol, 1.08), d.facing);
        if (fx) bays.add(bwx + f.x * 0.51, b.base + 4.4 + (b.height - 4.4) / 2, bwz + f.z * 0.51, Math.min(2.2, fw * 0.34), b.height - 6, 0.04, shade(bcol, 1.08), d.facing);
        else glows.add(bwx + f.x * 0.51, b.base + 4.4 + (b.height - 4.4) / 2, bwz + f.z * 0.51, Math.min(2.2, fw * 0.34), b.height - 6, 0.04, 0xffe2a8, d.facing);
        break;
      }
      case 'canalhouse': {
        // Narrow brick house: a stepped gable to the street, white cornice and window frames, a hoisting beam.
        const gx = d.x - f.x * 0.02;
        const gz = d.z - f.z * 0.02;
        for (let k = 0; k < 3; k++) {
          const w = fw * (0.92 - k * 0.28);
          boxes.add(gx - f.x * fd * 0.0, top + 0.9 + k * 1.6, gz, w, 1.6, 0.5, bcol, d.facing);
        }
        boxes.add(gx, top + 0.05, gz, fw + 0.1, 0.25, 0.6, 0xf3efe6, d.facing);
        for (let y = b.base + 4.6; y < top - 1; y += 3.4) boxes.add(d.x + f.x * 0.05, y, d.z + f.z * 0.05, fw * 0.8, 0.12, 0.12, 0xf3efe6, d.facing);
        boxes.add(d.x + f.x * 0.6, top + 4.4, d.z + f.z * 0.6, 0.18, 0.18, 1.2, 0x3b2a1a, d.facing);
        roofs.add(bx, top, bz, fw * 0.9, 2.2, fd, fx ? [0x3b3a3c, 0x4b3a32, 0x2f3134][bi % 3] : shade(bcol, 0.5), d.facing + Math.PI / 2);
        break;
      }
      case 'terrace': {
        // Brick terrace: chimney stacks, a stone cornice, black railings and steps to the door.
        boxes.add(d.x + f.x * 0.1, top - 0.3, d.z + f.z * 0.1, fw + 0.05, 0.5, 0.35, 0xe8e2d4, d.facing);
        for (const sgn of [-1, 1]) {
          const cx = bx + r.x * sgn * fw * 0.3;
          const cz2 = bz + r.z * sgn * fw * 0.3;
          boxes.add(cx, top + 1.0, cz2, 0.9, 2.0, 0.6, shade(bcol, 0.8));
          for (let k = -1; k <= 1; k++) cones.add(cx + r.x * k * 0.25, top + 2.2, cz2 + r.z * k * 0.25, 0.18, 0.4, 0.18, 0xa0522d);
        }
        boxes.add(d.x + f.x * 0.8, b.base + 0.2, d.z + f.z * 0.8, 1.6, 0.4, 1.4, 0xd6cfc0, d.facing);
        for (const sgn of [-1, 1]) boxes.add(d.x + f.x * 1.2 + r.x * sgn * 1.8, b.base + 0.5, d.z + f.z * 1.2 + r.z * sgn * 1.8, 1.8, 1.0, 0.05, 0x111111, d.facing);
        break;
      }
      case 'mansion': {
        // Villa: terracotta hip roof, columns at the door, a hedge round the lot and a pool out the back.
        const s = Math.max(fw, fd);
        cones.add(bx, top + 1.4, bz, s * 0.78, 2.8, s * 0.78, 0xc65d3b, Math.PI / 4);
        for (const sgn of [-1, 1]) boxes.add(d.x + f.x * 1.1 + r.x * sgn * 1.6, b.base + 2.2, d.z + f.z * 1.1 + r.z * sgn * 1.6, 0.4, 4.4, 0.4, 0xfffdf7, d.facing);
        boxes.add(d.x + f.x * 1.1, b.base + 4.5, d.z + f.z * 1.1, 4.0, 0.3, 1.0, 0xfffdf7, d.facing);
        const hx = bx - f.x * (fd / 2 + 2.5);
        const hz = bz - f.z * (fd / 2 + 2.5);
        (fx ? pools : glows).add(hx, b.base + 0.06, hz, Math.min(6, fw * 0.6), 0.1, 3, 0x48cae4, d.facing);
        for (const sgn of [-1, 1]) (fx ? hedges : boxes).add(bx + r.x * sgn * (fw / 2 + 3), b.base + 0.7, bz + r.z * sgn * (fw / 2 + 3), 0.8, 1.4, fd + 6, fx ? 0x2f4a26 : 0x2d6a4f, d.facing);
        break;
      }
      case 'clocktower': {
        // The Westgate clock tower: a tall stone shaft, four lit clock faces and a spire.
        const s = Math.min(fw, fd) * 0.7;
        boxes.add(bx, top + 9, bz, s, 18, s, 0xd8ccb0);
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2;
          (fx ? faces : glows).add(bx + Math.sin(a) * (s / 2 + 0.05), top + 13, bz + Math.cos(a) * (s / 2 + 0.05), s * 0.7, s * 0.7, 0.08, 0xfff4d6, a);
        }
        cones.add(bx, top + 25, bz, s * 0.9, 14, s * 0.9, 0x3b4a5a, Math.PI / 4);
        break;
      }
      case 'pagoda': {
        // Flared tiled roof in two tiers, red columns and a lantern at the door.
        const s = Math.max(fw, fd) * 0.82;
        cones.add(bx, top + 1.6, bz, s, 3.2, s, 0x2e7d32, Math.PI / 4);
        cones.add(bx, top + 4.4, bz, s * 0.55, 2.6, s * 0.55, 0xb22222, Math.PI / 4);
        for (const sgn of [-1, 1]) boxes.add(d.x + f.x * 0.9 + r.x * sgn * 1.4, b.base + 1.8, d.z + f.z * 0.9 + r.z * sgn * 1.4, 0.35, 3.6, 0.35, 0xb22222, d.facing);
        glows.add(d.x + f.x * 1.2, b.base + 3.1, d.z + f.z * 1.2, 0.6, 0.8, 0.6, 0xff3020, d.facing);
        break;
      }
      case 'pyramid': {
        // The landmark: a tall white pyramid spire.
        const s = Math.min(bw, bd) * 0.95;
        cones.add(bx, top + b.height * 0.25, bz, s * 0.72, b.height * 0.5, s * 0.72, 0xf0efe9, Math.PI / 4);
        glows.add(bx, top + b.height * 0.5 + 1.5, bz, 0.8, 3, 0.8, 0xff2a2a);
        break;
      }
      case 'mural': {
        // Big painted murals on the blank side walls.
        const palette = [0xe63946, 0xffb703, 0x219ebc, 0x8338ec, 0x06d6a0, 0xfb5607];
        const sideW = fd * 0.8;
        for (const sgn of [-1, 1]) {
          const sx = bx + r.x * sgn * (fw / 2 + 0.03);
          const sz = bz + r.z * sgn * (fw / 2 + 0.03);
          const h = Math.min(b.height - 1, 7);
          for (let k = 0; k < 3 && !fx; k++) {
            boxes.add(sx, b.base + 1 + h * (0.2 + k * 0.28), sz, sideW * (0.9 - k * 0.2), h * 0.26, 0.04, palette[(Math.floor(b.pick * 97) + k + sgn) % palette.length], d.facing + Math.PI / 2);
          }
        }
        break;
      }
      case 'warehouse': {
        boxes.add(d.x + f.x * 0.1 + r.x * fw * 0.25, b.base + 2.2, d.z + f.z * 0.1 + r.z * fw * 0.25, Math.min(5, fw * 0.35), 4.2, 0.15, 0x5a5f66, d.facing);
        for (let k = 0; k < 3; k++) {
          const t = (k - 1) / 3;
          roofs.add(bx - f.x * fd * t, top, bz - f.z * fd * t, fw, 2.2, fd / 3.2, 0x7d8590, d.facing + Math.PI / 2, 0);
        }
        break;
      }
      case 'waterfront': {
        // Striped canopy over the door and a nautical flag.
        for (let k = 0; k < 5; k++) {
          const off = (k - 2) * 0.7;
          boxes.add(d.x + f.x * 1.1 + r.x * off, b.base + 3.1, d.z + f.z * 1.1 + r.z * off, 0.7, 0.08, 2.2, k % 2 ? 0xffffff : 0xc0392b, d.facing, -0.25);
        }
        boxes.add(bx, top + 3, bz, 0.12, 6, 0.12, 0xdddddd);
        boxes.add(bx + 0.9, top + 5.4, bz, 1.6, 0.9, 0.05, 0x1d4e89);
        break;
      }
      default:
        break;
    }
  }
  const std = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
  group.add(roofs.build(prismGeometry(), std));
  group.add(boxes.build(BOX, std));
  group.add(cones.build(new THREE.ConeGeometry(0.72, 1, 4, 1).translate(0, 0, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 })));
  group.add(glows.build(BOX, fx ? nightGlow(fx.uNight, 0.05, 1) : new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), false));
  // Ultra: villa pools are real (rippled, reflective) water.
  if (fx) group.add(bays.build(BOX, bayWindowMaterial(fx.uNight), false));
  if (fx) group.add(hedges.build(BOX, hedgeMaterial(), true));
  if (fx) group.add(faces.build(BOX, litFromInside(fx.uNight, 0.0, 1.5, 0.5), false));
  if (fx) group.add(pools.build(BOX, waterMaterial({ color: 0x0d4a55, bank: 0.8, chop: 0.35 }, fx.uTime, fx.uNight, null), false));
  return group;
}

/** Landmarks around the city. */
export function buildLandmarks(city: City, fx?: LandmarkFx): THREE.Group {
  const group = new THREE.Group();
  const b = city.bounds;
  const cz = (b.minZ + b.maxZ) / 2;
  const orange = mat(0xc0362c, { rough: 0.5, metal: 0.3 });

  // ---- Red suspension bridge across the bay (runs off into the fog).
  const bridgeX = city.beach.maxX + 240;
  const deckY = 42;
  const z0 = b.minZ - 250;
  const z1 = b.maxZ + 950;
  const deck = new THREE.Mesh(BOX, mat(0x6b2a24, { rough: 0.6 }));
  deck.scale.set(26, 3, z1 - z0);
  deck.position.set(bridgeX, deckY, (z0 + z1) / 2);
  deck.castShadow = true;
  group.add(deck);
  const towerZ = [cz - 160, cz + 420];
  const towerTop = deckY + 140;
  for (const tz of towerZ) {
    for (const sx of [-11, 11]) {
      const leg = new THREE.Mesh(BOX, orange);
      leg.scale.set(5, towerTop + 20, 6);
      leg.position.set(bridgeX + sx, (towerTop - 20) / 2, tz);
      leg.castShadow = true;
      group.add(leg);
    }
    for (const y of [deckY + 30, deckY + 75, towerTop - 8]) {
      const bar = new THREE.Mesh(BOX, orange);
      bar.scale.set(22, 6, 4);
      bar.position.set(bridgeX, y, tz);
      group.add(bar);
    }
  }
  // Main cables (catenaries) and suspenders.
  const cableMat = mat(0xc0362c, { rough: 0.4, metal: 0.4 });
  const spans: [number, number, number, number][] = [
    [z0, deckY + 8, towerZ[0], towerTop],
    [towerZ[0], towerTop, towerZ[1], towerTop],
    [towerZ[1], towerTop, z1, deckY + 8],
  ];
  const susp = new Batch();
  for (const sx of [-11, 11]) {
    for (const [za, ya, zb, yb] of spans) {
      const pts: THREE.Vector3[] = [];
      const sag = za === towerZ[0] && zb === towerZ[1] ? 120 : 40;
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        const y = ya + (yb - ya) * t - sag * 4 * t * (1 - t);
        pts.push(new THREE.Vector3(bridgeX + sx, Math.max(deckY + 3, y), za + (zb - za) * t));
      }
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.9, 6), cableMat);
      group.add(tube);
      for (let i = 1; i < 40; i++) {
        const p = pts[i];
        if (p.y - deckY > 4) susp.add(p.x, (p.y + deckY) / 2, p.z, 0.25, p.y - deckY, 0.25, 0xc0362c);
      }
    }
  }
  group.add(susp.build(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }), false));
  // Aircraft warning lights on the towers.
  for (const tz of towerZ) {
    const l = new THREE.Mesh(SPHERE, glow(0xff2020));
    l.scale.setScalar(1.2);
    l.position.set(bridgeX, towerTop + 11, tz);
    group.add(l);
  }

  // ---- Pier at the wharf, with a neon arch.
  const pierZ = (city.roadsZ[12].c + city.roadsZ[13].c) / 2;
  const pierX0 = city.beach.maxX - 20;
  const pierLen = 130;
  const pier = new THREE.Mesh(BOX, mat(0x8b6b4a, { rough: 0.95 }));
  pier.scale.set(pierLen, 0.6, 18);
  pier.position.set(pierX0 + pierLen / 2, 1.6, pierZ);
  pier.receiveShadow = true;
  group.add(pier);
  const piles = new Batch();
  for (let x = pierX0 + 4; x < pierX0 + pierLen; x += 8) for (const s of [-8, 8]) piles.add(x, -1, pierZ + s, 0.5, 5, 0.5, 0x4a3b2a);
  group.add(piles.build(CYL, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 })));
  const shed = new THREE.Mesh(BOX, mat(0xe9e4d8));
  shed.scale.set(40, 9, 14);
  shed.position.set(pierX0 + pierLen - 30, 6.4, pierZ);
  shed.castShadow = true;
  group.add(shed);
  const archTex = textTexture('PIER 7', '#ff3b30', 'rgba(20,10,30,0.95)');
  const arch = new THREE.Mesh(new THREE.PlaneGeometry(12, 3), new THREE.MeshBasicMaterial({ map: archTex, toneMapped: false, side: THREE.DoubleSide }));
  arch.position.set(pierX0 + 8, 8.5, pierZ);
  arch.rotation.y = Math.PI / 2;
  group.add(arch);
  for (const s of [-6.5, 6.5]) {
    const post = new THREE.Mesh(BOX, mat(0x222222));
    post.scale.set(0.5, 8, 0.5);
    post.position.set(pierX0 + 8, 5.6, pierZ + s);
    group.add(post);
  }

  // ---- Harbour cranes and container stacks at the south end of the waterfront.
  const craneZ = [b.minZ + 40, b.minZ + 85];
  const stacks = new Batch();
  for (const z of craneZ) {
    const x = city.beach.maxX - 12;
    for (const [dx, dz] of [[-6, -5], [6, -5], [-6, 5], [6, 5]]) stacks.add(x + dx, 15, z + dz, 1.2, 30, 1.2, 0xd63031);
    stacks.add(x, 30, z, 14, 2.5, 12, 0xd63031);
    stacks.add(x + 18, 29, z, 50, 2, 2.5, 0xf5f6fa);
  }
  const containerColors = [0x1e6091, 0xd62828, 0x2a9d8f, 0xf77f00, 0x6c757d];
  for (let i = 0; i < 40; i++) {
    const x = city.beach.minX + 8 + (i % 5) * 7;
    const z = b.minZ + 20 + Math.floor(i / 5) * 3.2;
    const tier = (i * 7) % 3;
    stacks.add(x, 1.3 + tier * 2.6, z, 6, 2.5, 2.8, containerColors[i % containerColors.length]);
  }
  group.add(stacks.build(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.2 })));

  // ---- Lantern strings across the streets of Lantern Row, and its gate.
  const lanterns = new Batch();
  const strings = new Batch();
  const caps = new Batch();
  for (const blk of city.blocks.filter((k) => k.district === 'lantern')) {
    for (let z = blk.box.minZ + 8; z < blk.box.maxZ - 4; z += 11) {
      // Strings across the N-S street on the block's east side.
      const road = city.roadsX.find((r) => Math.abs(r.c - r.width / 2 - blk.box.maxX) < 1);
      if (!road) continue;
      const xa = blk.box.maxX - 1;
      const xb = road.c + road.width / 2 + 1;
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const x = xa + (xb - xa) * t;
        const y = city.terrain(x, z) + 7 - 1.6 * 4 * t * (1 - t);
        if (fx) {
          // A paper lantern: a squat ribbed ball with dark caps, hanging a little under the wire.
          lanterns.add(x, y - 0.15, z, 0.3, 0.34, 0.3, i % 3 === 1 ? 0xc98f3a : 0xa3241b);
          caps.add(x, y + 0.2, z, 0.13, 0.08, 0.13, 0x161412);
          caps.add(x, y - 0.5, z, 0.13, 0.06, 0.13, 0x161412);
          caps.add(x, y + 0.13, z, 0.01, 0.2, 0.01, 0x161412);
        } else lanterns.add(x, y, z, 0.45, 0.55, 0.45, i % 3 === 1 ? 0xffd166 : 0xff2a1a);
        if (fx && i < 8) {
          // The string between this lantern and the next.
          const x2 = xa + (xb - xa) * ((i + 1) / 8);
          const y2 = city.terrain(x2, z) + 7 - 1.6 * 4 * ((i + 1) / 8) * (1 - (i + 1) / 8);
          const len = Math.hypot(x2 - x, y2 - y);
          strings.add((x + x2) / 2, (y + y2) / 2 + 0.3, z, 0.02, 0.02, len, 0x1a1a1a, Math.PI / 2, -Math.atan2(y2 - y, x2 - x));
        }
      }
    }
  }
  // Ultra: overhead wires slung across the streets of the older working districts (phone, power, trolley
  // feeders), wall to wall between buildings that face each other. Render-only, nothing to collide with.
  if (fx) {
    const wired = new Set(['coral', 'harbor', 'heights', 'lantern']);
    const near = (x: number, z: number) => city.buildings.find((b) => x > b.box.minX - 2.5 && x < b.box.maxX + 2.5 && z > b.box.minZ + 0.5 && z < b.box.maxZ - 0.5);
    const nearZ = (x: number, z: number) => city.buildings.find((b) => z > b.box.minZ - 2.5 && z < b.box.maxZ + 2.5 && x > b.box.minX + 0.5 && x < b.box.maxX - 0.5);
    // Drawn as hairlines: a real 2 cm wire is under a pixel wide from the street, and a mesh that thin vanishes.
    const pts: number[] = [];
    const wire = (ax: number, az: number, bx2: number, bz2: number, y0: number, sag: number): void => {
      const n = 12;
      for (let i = 0; i < n; i++) {
        const t0 = i / n;
        const t1 = (i + 1) / n;
        pts.push(ax + (bx2 - ax) * t0, y0 - sag * 4 * t0 * (1 - t0), az + (bz2 - az) * t0);
        pts.push(ax + (bx2 - ax) * t1, y0 - sag * 4 * t1 * (1 - t1), az + (bz2 - az) * t1);
      }
    };
    let k = 0;
    for (const blk of city.blocks) {
      if (!wired.has(blk.district) || blk.park) continue;
      const roadX = city.roadsX.find((r) => Math.abs(r.c - r.width / 2 - blk.box.maxX) < 1);
      const roadZ = city.roadsZ.find((r) => Math.abs(r.c - r.width / 2 - blk.box.maxZ) < 1);
      for (let z = blk.box.minZ + 12; roadX && z < blk.box.maxZ - 8; z += 17) {
        if (((k++ * 2654435761) >>> 0) % 5 < 2) continue;
        const ba = near(blk.box.maxX - SIDEWALK - 1, z);
        const bb = near(roadX.c + roadX.width / 2 + SIDEWALK + 1, z);
        if (!ba || !bb) continue;
        const xa = ba.box.maxX + 0.05;
        const xb = bb.box.minX - 0.05;
        const y = Math.min(ba.base + ba.height, bb.base + bb.height, city.terrain(xa, z) + 8.5) - 1.2;
        if (y < city.terrain(xa, z) + 5.5) continue;
        for (let w = 0; w < 1 + (k % 3); w++) wire(xa, z + w * 0.35, xb, z + w * 0.35 + (w - 1) * 0.6, y - w * 0.3, 0.7 + 0.25 * w);
      }
      for (let x = blk.box.minX + 12; roadZ && x < blk.box.maxX - 8; x += 19) {
        if (((k++ * 2654435761) >>> 0) % 5 < 2) continue;
        const ba = nearZ(x, blk.box.maxZ - SIDEWALK - 1);
        const bb = nearZ(x, roadZ.c + roadZ.width / 2 + SIDEWALK + 1);
        if (!ba || !bb) continue;
        const za = ba.box.maxZ + 0.05;
        const zb = bb.box.minZ - 0.05;
        const y = Math.min(ba.base + ba.height, bb.base + bb.height, city.terrain(x, za) + 8.5) - 1.2;
        if (y < city.terrain(x, za) + 5.5) continue;
        for (let w = 0; w < 1 + (k % 3); w++) wire(x + w * 0.35, za, x + w * 0.35 + (w - 1) * 0.6, zb, y - w * 0.3, 0.7 + 0.25 * w);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x0c0c0c, transparent: true, opacity: 0.85 }));
    lines.frustumCulled = false;
    group.add(lines);
  }
  // Ultra: paper lanterns (lit by the sun by day, glowing at night) on a wire, not flat glowing balls.
  group.add(lanterns.build(SPHERE, fx ? litFromInside(fx.uNight, 0.03, 1.6, 0.8) : new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), !!fx));
  if (fx) group.add(strings.build(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), false));
  if (fx) group.add(caps.build(CYL, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), false));
  const lantBlocks = city.blocks.filter((k) => k.district === 'lantern');
  if (lantBlocks.length) {
    const k = lantBlocks[Math.floor(lantBlocks.length / 2)];
    const road = city.roadsX.find((r) => Math.abs(r.c + r.width / 2 - k.box.minX) < 1);
    if (road) {
      const gz = (k.box.minZ + k.box.maxZ) / 2;
      const gy = city.terrain(road.c, gz);
      const gate = new Batch();
      for (const s of [-1, 1]) gate.add(road.c + s * (road.width / 2 + 0.8), gy + 4.5, gz, 0.9, 9, 0.9, 0xb22222);
      gate.add(road.c, gy + 8.4, gz, road.width + 4, 1.2, 1.6, 0xb22222);
      gate.add(road.c, gy + 9.6, gz, road.width + 6, 0.5, 3, 0x2e7d32);
      group.add(gate.build(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 })));
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.4), new THREE.MeshBasicMaterial({ map: textTexture('LANTERN ROW', '#ffd166', 'rgba(120,10,10,0.95)'), toneMapped: false, side: THREE.DoubleSide }));
      sign.position.set(road.c, gy + 7.2, gz);
      sign.rotation.y = Math.PI / 2;
      group.add(sign);
    }
  }
  return group;
}
