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
import { CEILING } from '../world/interiors';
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

/**
 * The station's vault and ribs: the upper part of the 10-sided cylinder (`CYL`) they used to be, laid on
 * its side (unit half-width and half-height across x / y, length 1 along z), cut flat at `y = cut`.
 * The whole cylinder reached down through the hall to below the floor, and from inside each rib was a
 * solid disc across the room (the view in the station was black). Cut, nothing is left below the roof's
 * underside: the part over the roof looks the same as before.
 */
export function vaultGeometry(cut = VAULT_CUT, n = 10): THREE.BufferGeometry {
  // Same corners as CylinderGeometry (x = sin t, z = cos t) turned over by +90 deg about x (z -> -y).
  const ring: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    ring.push([Math.sin(t), -Math.cos(t)]);
  }
  // Clip the polygon to y >= cut (Sutherland-Hodgman against one line), corners keep their radial normal.
  const prof: { x: number; y: number; nx: number; ny: number }[] = [];
  for (let i = 0; i < n; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[(i + 1) % n];
    if (ay >= cut) prof.push({ x: ax, y: ay, nx: ax, ny: ay });
    if ((ay >= cut) !== (by >= cut)) {
      const k = (cut - ay) / (by - ay);
      const x = ax + (bx - ax) * k;
      const nl = Math.hypot(x, cut) || 1;
      prof.push({ x, y: cut, nx: x / nl, ny: cut / nl });
    }
  }
  // Order round the arch from one cut end to the other (the clipped run wraps past index 0).
  const start = prof.findIndex((p, i) => p.y === cut && prof[(i + 1) % prof.length].y !== cut);
  const arch = start < 0 ? prof : [...prof.slice(start), ...prof.slice(0, start)];
  const pos: number[] = [];
  const nor: number[] = [];
  const v = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    pos.push(x, y, z);
    nor.push(nx, ny, nz);
  };
  // The curved skin, both ends of each facet at z = -0.5 and +0.5.
  for (let i = 0; i + 1 < arch.length; i++) {
    const a = arch[i];
    const b = arch[i + 1];
    const quad = [[a, -0.5], [b, -0.5], [b, 0.5], [a, -0.5], [b, 0.5], [a, 0.5]] as const;
    // (wound to face out: the arch runs one way round, check against the outward normal)
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const out = ey * (a.nx + b.nx) - ex * (a.ny + b.ny) > 0;
    for (const [p, z] of out ? quad : [quad[0], quad[2], quad[1], quad[3], quad[5], quad[4]]) v(p.x, p.y, z, p.nx, p.ny, 0);
  }
  // The two end faces (a fan: the clipped polygon is convex).
  for (const z of [-0.5, 0.5]) {
    const a = arch[0];
    for (let i = 1; i + 1 < arch.length; i++) {
      const b = arch[i];
      const c = arch[i + 1];
      const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      const fwd = (cross > 0) === (z > 0);
      const tri = fwd ? [a, b, c] : [a, c, b];
      for (const p of tri) v(p.x, p.y, z, 0, 0, z > 0 ? 1 : -1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
/** Where the vault is cut (unit height): the roof is at ~0.46 of it, so the cut stays inside the upper floors. */
export const VAULT_CUT = 0.3;

class Batch {
  private m: THREE.Matrix4[] = [];
  private c: THREE.Color[] = [];
  private tmp = new THREE.Object3D();
  get size(): number {
    return this.m.length;
  }
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, ry = 0, rx = 0, rz = 0): void {
    this.tmp.position.set(x, y, z);
    this.tmp.rotation.set(rx, ry, rz, 'YXZ');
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

/** Where a villa pool sits on the ground (not at the house's floor height, which left it floating over a
 *  lawn falling away down a hill): the water at the ground under its middle, and the lowest ground under
 *  its surround (`low`), so the stone plinth under it reaches the lawn on the downhill side. */
export function poolSeat(
  city: { groundHeight(x: number, z: number): number },
  x: number, z: number, w: number, d: number, facing: number,
): { water: number; low: number } {
  const c = Math.cos(facing), s = Math.sin(facing);
  const hw = w / 2 + 0.7, hd = d / 2 + 0.7;
  const mid = city.groundHeight(x, z);
  let low = mid;
  for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
    // Box-local (u along width, v along depth) turned by the facing like Batch.add's ry.
    const lx = u * hw, lz = v * hd;
    low = Math.min(low, city.groundHeight(x + lx * c + lz * s, z - lx * s + lz * c));
  }
  return { water: mid + 0.08, low: low - 0.25 };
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
  const cones = new Batch();
  const cyls = new Batch();
  const balls = new Batch();
  const vaults = new Batch();
  /** Night-only glow behind sign letters (a halo after dark; by day just the dark gap behind them). */
  const halos = new Batch();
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
        // (Ultra / High: the roof is built in roofsHD.ts: eaves, barge boards, shingles, a chimney)
        if (!fx) roofs.add(bx, top, bz, fw + 0.4, Math.min(5, fw * 0.5), fd + 0.4, shade(bcol, 0.55), d.facing);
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
        // The roof runs back from the gable (it was turned across the house and hung out over the side).
        if (!fx) roofs.add(bx, top, bz, fw * 0.9, 2.2, fd, shade(bcol, 0.5), d.facing);
        break;
      }
      case 'terrace': {
        // Brick terrace: chimney stacks, a stone cornice, black railings and steps to the door.
        boxes.add(d.x + f.x * 0.1, top - 0.3, d.z + f.z * 0.1, fw + 0.05, 0.5, 0.35, 0xe8e2d4, d.facing);
        for (const sgn of [-1, 1]) {
          const cx = bx + r.x * sgn * fw * 0.3;
          const cz2 = bz + r.z * sgn * fw * 0.3;
          boxes.add(cx, top + 1.0, cz2, 0.9, 2.0, 0.6, shade(bcol, 0.8));
          // chimney pots: round clay pots (Ultra / High), not little pyramids
          for (let k = -1; k <= 1; k++) (fx ? cyls : cones).add(cx + r.x * k * 0.25, top + 2.2, cz2 + r.z * k * 0.25, fx ? 0.1 : 0.18, 0.4, fx ? 0.1 : 0.18, 0xa0522d);
        }
        boxes.add(d.x + f.x * 0.8, b.base + 0.2, d.z + f.z * 0.8, 1.6, 0.4, 1.4, 0xd6cfc0, d.facing);
        // Area railings (Ultra / High: real iron railings, buildingDetail.ts).
        if (!fx) for (const sgn of [-1, 1]) boxes.add(d.x + f.x * 1.2 + r.x * sgn * 1.8, b.base + 0.5, d.z + f.z * 1.2 + r.z * sgn * 1.8, 1.8, 1.0, 0.05, 0x111111, d.facing);
        break;
      }
      case 'mansion': {
        // Villa: terracotta hip roof, columns at the door, a hedge round the lot and a pool out the back.
        const s = Math.max(fw, fd);
        if (!fx) cones.add(bx, top + 1.4, bz, s * 0.78, 2.8, s * 0.78, 0xc65d3b, Math.PI / 4);
        for (const sgn of [-1, 1]) boxes.add(d.x + f.x * 1.1 + r.x * sgn * 1.6, b.base + 2.2, d.z + f.z * 1.1 + r.z * sgn * 1.6, 0.4, 4.4, 0.4, 0xfffdf7, d.facing);
        boxes.add(d.x + f.x * 1.1, b.base + 4.5, d.z + f.z * 1.1, 4.0, 0.3, 1.0, 0xfffdf7, d.facing);
        const hx = bx - f.x * (fd / 2 + 2.5);
        const hz = bz - f.z * (fd / 2 + 2.5);
        const pw = Math.min(6, fw * 0.6);
        const ps = poolSeat(city, hx, hz, pw, 3, d.facing);
        (fx ? pools : glows).add(hx, ps.water, hz, pw, 0.1, 3, 0x48cae4, d.facing);
        // Stone surround: its top is the pool's coping, and down a slope it is the plinth the pool sits on.
        boxes.add(hx, (ps.low + ps.water - 0.07) / 2, hz, pw + 1.4, ps.water - 0.07 - ps.low, 3 + 1.4, 0xd9d2c3, d.facing);
        // (The hedge round the lot is foliage you can drive through: world/foliage.ts, foliageView.ts.)
        break;
      }
      case 'clocktower': {
        // The Westgate clock tower: a tall stone shaft, four lit clock faces and a spire.
        const s = Math.min(fw, fd) * 0.7;
        boxes.add(bx, top + 9, bz, s, 18, s, 0xd8ccb0);
        // (Ultra / High: quoins, courses, a cornice, louvred belfry openings and real dials on the faces)
        if (fx) towerDress(boxes, bx, bz, 0, s, top, top + 18, 0xe6dcc4, top + 6.2, 3.2, [top + 13 - s * 0.35, top + 13 + s * 0.35]);
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2;
          const c = { x: bx + Math.sin(a) * (s / 2 + 0.05), y: top + 13, z: bz + Math.cos(a) * (s / 2 + 0.05) };
          (fx ? faces : glows).add(c.x, c.y, c.z, s * 0.7, s * 0.7, 0.08, 0xfff4d6, a);
          if (fx) clockDial(boxes, c, a, s * 0.7);
        }
        if (!fx) cones.add(bx, top + 25, bz, s * 0.9, 14, s * 0.9, 0x3b4a5a, Math.PI / 4);
        break;
      }
      case 'pagoda': {
        // Flared tiled roof in two tiers, red columns and a lantern at the door.
        const s = Math.max(fw, fd) * 0.82;
        if (!fx) {
          cones.add(bx, top + 1.6, bz, s, 3.2, s, 0x2e7d32, Math.PI / 4);
          cones.add(bx, top + 4.4, bz, s * 0.55, 2.6, s * 0.55, 0xb22222, Math.PI / 4);
        }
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
        // The loading door. (Ultra / High: modelled in buildingDetail.ts: a roller door in its channels, housing, bollards.)
        if (!fx) boxes.add(d.x + f.x * 0.1 + r.x * fw * 0.25, b.base + 2.2, d.z + f.z * 0.1 + r.z * fw * 0.25, Math.min(5, fw * 0.35), 4.2, 0.15, 0x5a5f66, d.facing);
        // Ridge-and-furrow factory roof: three gables side by side across the depth, ridges along the street
        // front, each with a strip of roof glazing on its back slope. (The prism's ridge runs along its local
        // z, which ry = facing + 90 deg turns along the facade, so z is the facade's width and x one bay's
        // depth; swapped, each bay stuck out over the street and the back yard as a flat grey slab.)
        // Ultra / High: the same three bays built in detail in roofsHD.ts (sheet, eaves, gutters, glazing).
        const bay = (fd - 0.4) / 3;
        const rise = Math.min(2.2, bay * 0.6);
        const len = fw - 0.3;
        const slope = Math.atan2(rise, bay / 2);
        const run = Math.hypot(rise, bay / 2);
        for (let k = 0; k < 3 && !fx; k++) {
          const t = (k - 1) * bay;
          const cx = bx - f.x * t;
          const cz = bz - f.z * t;
          roofs.add(cx, top, cz, bay, rise, len, 0x7d8590, d.facing + Math.PI / 2, 0);
          // Glazing on the slope facing away from the street: a thin dark panel lying on it, in from the ends.
          const gx = cx - f.x * bay * 0.25;
          const gz = cz - f.z * bay * 0.25;
          boxes.add(gx, top + rise / 2 + 0.03, gz, len - 1.2, 0.05, run * 0.62, 0x2a323a, d.facing, -slope);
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
      case 'cityhall':
      case 'courthouse':
      case 'station':
      case 'arena':
      case 'mall':
      case 'hospital':
        // (Ultra / High: the pediments are roofsHD.ts's; the civic prisms go to a batch that is dropped)
        civic(b.style, { b, bcol, f, r, bx, bz, bw, bd, fw, fd, top, hd: !!fx }, { roofs: fx ? new Batch() : roofs, boxes, glows, cones, cyls, balls, vaults, faces: fx ? faces : glows, halos });
        break;
      default:
        break;
    }
  }
  // The roundabouts' monuments (their plinths are solids: City.planSolids).
  for (const rb of city.roundabouts) {
    const g = city.terrain(rb.x, rb.z);
    const stone = 0xcfc6b4;
    if (rb.monument === 'fountain') {
      cyls.add(rb.x, g + 0.4, rb.z, 3.4, 0.8, 3.4, stone);
      (fx ? pools : glows).add(rb.x, g + 0.72, rb.z, 4.6, 0.1, 4.6, 0x48cae4, Math.PI / 4);
      cyls.add(rb.x, g + 1.4, rb.z, 0.5, 2.2, 0.5, stone);
      cyls.add(rb.x, g + 2.5, rb.z, 1.8, 0.25, 1.8, stone);
      cyls.add(rb.x, g + 3.2, rb.z, 0.3, 1.2, 0.3, stone);
      balls.add(rb.x, g + 3.9, rb.z, 0.45, 0.45, 0.45, stone);
    } else if (rb.monument === 'statue') {
      boxes.add(rb.x, g + 1.3, rb.z, 3.2, 2.6, 3.2, stone);
      boxes.add(rb.x, g + 2.75, rb.z, 3.5, 0.3, 3.5, 0xd8d0be);
      // A bronze rider on a horse, looking north up the avenue.
      const bronze = 0x4f5a45;
      boxes.add(rb.x, g + 4.2, rb.z, 0.9, 1.1, 2.4, bronze);
      for (const sx of [-0.3, 0.3]) for (const sz of [-0.9, 0.9]) boxes.add(rb.x + sx, g + 3.4, rb.z + sz, 0.22, 1.1, 0.22, bronze);
      boxes.add(rb.x, g + 4.9, rb.z + 1.2, 0.5, 0.9, 0.9, bronze, 0, -0.5);
      cyls.add(rb.x, g + 5.3, rb.z - 0.2, 0.32, 1.3, 0.32, bronze);
      balls.add(rb.x, g + 6.15, rb.z - 0.2, 0.26, 0.3, 0.26, bronze);
    } else {
      boxes.add(rb.x, g + 1.5, rb.z, 2.6, 3, 2.6, stone);
      boxes.add(rb.x, g + 9, rb.z, 1.5, 12, 1.5, 0xe3dccb);
      cones.add(rb.x, g + 15.8, rb.z, 1.95, 1.6, 1.95, 0xd9b45a, Math.PI / 4);
    }
  }
  const std = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
  group.add(roofs.build(prismGeometry(), std));
  group.add(boxes.build(BOX, std));
  group.add(cyls.build(CYL, std));
  group.add(balls.build(SPHERE, std));
  if (vaults.size > 0) group.add(vaults.build(vaultGeometry(), std));
  group.add(cones.build(new THREE.ConeGeometry(0.72, 1, 4, 1).translate(0, 0, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 })));
  group.add(glows.build(BOX, fx ? nightGlow(fx.uNight, 0.05, 1) : new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), false));
  // (same program as the glows: the day / night levels are uniforms)
  if (fx && halos.size > 0) group.add(halos.build(BOX, nightGlow(fx.uNight, 0, 1.2), false));
  // Ultra: villa pools are real (rippled, reflective) water.
  if (fx) group.add(bays.build(BOX, bayWindowMaterial(fx.uNight), false));
  if (fx) group.add(faces.build(BOX, litFromInside(fx.uNight, 0.0, 1.5, 0.5), false));
  if (fx) group.add(pools.build(BOX, waterMaterial({ color: 0x0d4a55, bank: 0.8, chop: 0.35 }, fx.uTime, fx.uNight, null), false));
  return group;
}

type Batches = { roofs: Batch; boxes: Batch; glows: Batch; cones: Batch; cyls: Batch; balls: Batch; vaults: Batch; faces: Batch; halos: Batch };
interface CivicSite {
  b: City['buildings'][number];
  bcol: number;
  /** Out of the door, and to its right. */
  f: { x: number; z: number };
  r: { x: number; z: number };
  bx: number;
  bz: number;
  bw: number;
  bd: number;
  /** Facade width and depth. */
  fw: number;
  fd: number;
  top: number;
  /** Ultra / desktop High: name boards are built as signs (panel, frame, standing letters), not a flat glow. */
  hd: boolean;
}

/**
 * Ultra / High: a clock's dial over its lit face (centre `c`, facing `a`, `size` square): a gilt bezel, twelve
 * hour marks (the quarters longer) and two hands at ten past ten. Boxes in the plain batch: no new program.
 */
function clockDial(boxes: Batch, c: { x: number; y: number; z: number }, a: number, size: number): void {
  const ax = Math.cos(a);
  const az = -Math.sin(a);
  const nx = Math.sin(a);
  const nz = Math.cos(a);
  const at = (u: number, o: number) => ({ x: c.x + ax * u + nx * o, z: c.z + az * u + nz * o });
  const R = size / 2;
  const gilt = 0xb3924a;
  const ink = 0x1d1f22;
  for (const sg of [-1, 1]) {
    const p = at(0, 0.05);
    boxes.add(p.x, c.y + sg * (R + 0.07), p.z, size + 0.28, 0.14, 0.12, gilt, a);
    const q = at(sg * (R + 0.07), 0.05);
    boxes.add(q.x, c.y, q.z, 0.14, size + 0.28, 0.12, gilt, a);
  }
  for (let k = 0; k < 12; k++) {
    const ang = (k * Math.PI) / 6;
    const len = k % 3 === 0 ? R * 0.18 : R * 0.1;
    const rr = R * 0.84 - len / 2;
    const p = at(Math.sin(ang) * rr, 0.06);
    boxes.add(p.x, c.y + Math.cos(ang) * rr, p.z, R * (k % 3 === 0 ? 0.06 : 0.035), len, 0.03, ink, a, 0, -ang);
  }
  const hands: [number, number, number][] = [[((10 + 10 / 60) / 12) * Math.PI * 2, R * 0.5, R * 0.075], [(10 / 60) * Math.PI * 2, R * 0.74, R * 0.045]];
  hands.forEach(([ang, len, th], i) => {
    const p = at(Math.sin(ang) * len * 0.4, 0.08 + i * 0.02);
    boxes.add(p.x, c.y + Math.cos(ang) * len * 0.4, p.z, th, len * 1.2, 0.02, ink, a, 0, -ang);
  });
  const hub = at(0, 0.11);
  boxes.add(hub.x, c.y, hub.z, R * 0.1, R * 0.1, 0.03, gilt, a);
}

/**
 * Ultra / High: a plain square tower shaft (side `s`, from `y0` to `y1`, turned `h`) dressed in stone: quoins up the
 * corners in alternating long and short blocks, string courses, a cornice, and a louvred belfry opening on each
 * face from `ly` up `lh` m (none if lh is 0). The courses stop short of the clock faces (`clock`: their bottom and top).
 */
function towerDress(boxes: Batch, cx: number, cz: number, h: number, s: number, y0: number, y1: number, stone: number, ly: number, lh: number, clock: [number, number]): void {
  const ax = Math.cos(h);
  const az = -Math.sin(h);
  const nx = Math.sin(h);
  const nz = Math.cos(h);
  const at = (u: number, o: number) => ({ x: cx + ax * u + nx * o, z: cz + az * u + nz * o });
  const course = 0.62;
  for (let k = 0; y0 + (k + 1) * course <= y1 - 0.6; k++) {
    const y = y0 + (k + 0.5) * course;
    const long = k % 2 === 0;
    for (const su of [-1, 1]) {
      for (const so of [-1, 1]) {
        // The corner at (su, so): a block along u on the so face and one along o on the su face, swapped each course.
        // (kept clear of the clock faces, 0.7 of the side, on a slim tower)
        const big = Math.min(0.95, Math.max(0.45, s * 0.15 - 0.06));
        const lu = long ? big : 0.55 * (big / 0.95);
        const lo = long ? 0.55 * (big / 0.95) : big;
        const p = at(su * (s / 2 - lu / 2 + 0.06), so * (s / 2 + 0.03));
        boxes.add(p.x, y, p.z, lu, course - 0.07, 0.1, stone, h);
        const q = at(su * (s / 2 + 0.03), so * (s / 2 - lo / 2 + 0.06));
        boxes.add(q.x, y, q.z, 0.1, course - 0.07, lo, stone, h);
      }
    }
  }
  const c = at(0, 0);
  for (let y = y0 + 4.5; y < y1 - 3; y += 5.2) {
    if (y > clock[0] - 0.4 && y < clock[1] + 0.4) continue;
    if (lh > 0 && y > ly - 0.4 && y < ly + lh + 0.6) continue;
    boxes.add(c.x, y, c.z, s + 0.24, 0.26, s + 0.24, stone, h);
  }
  boxes.add(c.x, y0 + 0.4, c.z, s + 0.3, 0.8, s + 0.3, stone, h);
  boxes.add(c.x, y1 - 0.35, c.z, s + 0.5, 0.45, s + 0.5, stone, h);
  boxes.add(c.x, y1 - 0.7, c.z, s + 0.3, 0.25, s + 0.3, stone, h);
  if (lh <= 0) return;
  const lw = Math.min(1.6, s * 0.32);
  for (let k = 0; k < 4; k++) {
    const a = h + (k * Math.PI) / 2;
    const fx = Math.sin(a);
    const fz = Math.cos(a);
    const ox = cx + fx * (s / 2);
    const oz = cz + fz * (s / 2);
    // A dark opening, timber louvres across it, a stone surround and a sill.
    boxes.add(ox + fx * 0.01, ly + lh / 2, oz + fz * 0.01, lw, lh, 0.04, 0x17191b, a);
    for (let y = ly + 0.25; y < ly + lh - 0.1; y += 0.3) boxes.add(ox + fx * 0.06, y, oz + fz * 0.06, lw - 0.04, 0.05, 0.22, 0x5b5246, a, -0.6);
    const ex = Math.cos(a);
    const ez = -Math.sin(a);
    for (const sg of [-1, 1]) boxes.add(ox + fx * 0.07 + ex * sg * (lw / 2 + 0.12), ly + lh / 2, oz + fz * 0.07 + ez * sg * (lw / 2 + 0.12), 0.24, lh + 0.2, 0.14, stone, a);
    boxes.add(ox + fx * 0.08, ly + lh + 0.16, oz + fz * 0.08, lw + 0.6, 0.3, 0.18, stone, a);
    boxes.add(ox + fx * 0.1, ly - 0.08, oz + fz * 0.1, lw + 0.5, 0.14, 0.24, stone, a);
  }
}

/**
 * Block capitals as strokes on a 4 x 6 grid (x right, y up): [x0, y0, x1, y1] per stroke. An original, plain
 * sign-maker's alphabet for the civic name boards; built from boxes, so it costs no texture and no program.
 */
const GLYPHS: Record<string, number[][]> = {
  A: [[0, 0, 0, 4.5], [4, 0, 4, 4.5], [0, 4.5, 1.5, 6], [4, 4.5, 2.5, 6], [1.5, 6, 2.5, 6], [0, 2.8, 4, 2.8]],
  B: [[0, 0, 0, 6], [0, 6, 3, 6], [0, 3, 3, 3], [0, 0, 3, 0], [3, 6, 4, 5], [4, 5, 4, 4], [4, 4, 3, 3], [3, 3, 4, 2], [4, 2, 4, 1], [4, 1, 3, 0]],
  C: [[4, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 1], [0, 1, 1, 0], [1, 0, 4, 0]],
  D: [[0, 0, 0, 6], [0, 6, 2.5, 6], [2.5, 6, 4, 4.5], [4, 4.5, 4, 1.5], [4, 1.5, 2.5, 0], [2.5, 0, 0, 0]],
  E: [[0, 0, 0, 6], [0, 6, 4, 6], [0, 3, 3, 3], [0, 0, 4, 0]],
  F: [[0, 0, 0, 6], [0, 6, 4, 6], [0, 3, 3, 3]],
  G: [[4, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 1], [0, 1, 1, 0], [1, 0, 4, 0], [4, 0, 4, 3], [4, 3, 2, 3]],
  H: [[0, 0, 0, 6], [4, 0, 4, 6], [0, 3, 4, 3]],
  I: [[2, 0, 2, 6], [1, 6, 3, 6], [1, 0, 3, 0]],
  J: [[4, 6, 4, 1], [4, 1, 3, 0], [3, 0, 1, 0], [1, 0, 0, 1]],
  K: [[0, 0, 0, 6], [0, 2.5, 4, 6], [1.4, 3.7, 4, 0]],
  L: [[0, 6, 0, 0], [0, 0, 4, 0]],
  M: [[0, 0, 0, 6], [4, 0, 4, 6], [0, 6, 2, 3], [4, 6, 2, 3]],
  N: [[0, 0, 0, 6], [4, 0, 4, 6], [0, 6, 4, 0]],
  O: [[1, 0, 3, 0], [3, 0, 4, 1], [4, 1, 4, 5], [4, 5, 3, 6], [3, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 1], [0, 1, 1, 0]],
  P: [[0, 0, 0, 6], [0, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 4], [4, 4, 3, 3], [3, 3, 0, 3]],
  R: [[0, 0, 0, 6], [0, 6, 3, 6], [3, 6, 4, 5], [4, 5, 4, 4], [4, 4, 3, 3], [3, 3, 0, 3], [2, 3, 4, 0]],
  S: [[4, 6, 1, 6], [1, 6, 0, 5], [0, 5, 0, 4], [0, 4, 1, 3], [1, 3, 3, 3], [3, 3, 4, 2], [4, 2, 4, 1], [4, 1, 3, 0], [3, 0, 0, 0]],
  T: [[0, 6, 4, 6], [2, 6, 2, 0]],
  U: [[0, 6, 0, 1], [0, 1, 1, 0], [1, 0, 3, 0], [3, 0, 4, 1], [4, 1, 4, 6]],
  V: [[0, 6, 2, 0], [4, 6, 2, 0]],
  W: [[0, 6, 1, 0], [1, 0, 2, 3.5], [2, 3.5, 3, 0], [3, 0, 4, 6]],
  X: [[0, 6, 4, 0], [0, 0, 4, 6]],
  Y: [[0, 6, 2, 3], [4, 6, 2, 3], [2, 3, 2, 0]],
  Z: [[0, 6, 4, 6], [4, 6, 0, 0], [0, 0, 4, 0]],
};

/** Letter strokes laid out along a line, in letter units (cap height 6): [cx, cy, length, angle] per stroke, and the width. */
export function letterStrokes(text: string): { strokes: [number, number, number, number][]; width: number } {
  const strokes: [number, number, number, number][] = [];
  let x = 0;
  for (const ch of text.toUpperCase()) {
    const g = GLYPHS[ch];
    if (g) for (const [x0, y0, x1, y1] of g) strokes.push([x + (x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0), Math.atan2(y1 - y0, x1 - x0)]);
    x += ch === ' ' ? 3.2 : 5.6;
  }
  return { strokes, width: Math.max(0, x - 1.6) };
}

/**
 * A building's name board, the way a real one is put up: a dark powder-coated tray on stand-off brackets with an
 * aluminium cap and sill, and the name in built-up letters standing proud of it, painted (lit by the sun by day).
 * Behind each stroke a slightly bigger strip of the board colour glows at night, so the letters stand out as a halo
 * (the old board was one flat glowing slab). `o` is the wall point under the board's centre, `h` the facing.
 */
function nameBoard(B: Batches, o: { x: number; z: number }, h: number, y: number, w: number, ht: number, text: string, glowCol: number, letterCol: number): void {
  const f = forward(h);
  // Local +x of a part turned by h: reads left to right for someone facing the wall.
  const ax = Math.cos(h);
  const az = -Math.sin(h);
  const at = (u: number, out: number) => ({ x: o.x + ax * u + f.x * out, z: o.z + az * u + f.z * out });
  const tray = at(0, 0.2);
  B.boxes.add(tray.x, y, tray.z, w + 0.5, ht + 0.3, 0.22, 0x23262b, h);
  for (const s of [-1, 1]) {
    const c = at(0, 0.24);
    B.boxes.add(c.x, y + s * (ht / 2 + 0.17), c.z, w + 0.62, 0.07, 0.32, 0xa9aeb3, h);
    const e = at(s * (w / 2 + 0.28), 0.24);
    B.boxes.add(e.x, y, e.z, 0.07, ht + 0.4, 0.32, 0xa9aeb3, h);
  }
  // Stand-off brackets to the wall, in pairs every few metres.
  const nb = Math.max(2, Math.round(w / 4));
  for (let k = 0; k < nb; k++) {
    const u = -w / 2 + (w * (k + 0.5)) / nb;
    for (const s of [-1, 1]) {
      const p = at(u, 0.05);
      B.boxes.add(p.x, y + s * ht * 0.32, p.z, 0.12, 0.12, 0.12, 0x3a3d42, h);
    }
  }
  const { strokes, width } = letterStrokes(text);
  const capH = ht * 0.62;
  const unit = Math.min(capH / 6, (w * 0.9) / Math.max(1, width));
  const th = unit * 0.9;
  for (const [cx, cy, len, ang] of strokes) {
    const u = (cx - width / 2) * unit;
    const v = y + (cy - 3) * unit;
    const l = at(u, 0.36);
    B.boxes.add(l.x, v, l.z, len * unit + th, th, 0.12, letterCol, h, 0, ang);
    const g = at(u, 0.315);
    B.halos.add(g.x, v, g.z, len * unit + th * 1.6, th * 1.6, 0.02, glowCol, h, 0, ang);
  }
}

/**
 * The civic landmarks' silhouettes (roadPlan.ts LANDMARKS): City Hall's portico and dome, the law
 * courts' colonnade, the station's vaulted shed and clock tower, the arena's crown and floodlights,
 * the mall's glass atrium and the hospital's helipad. Original designs.
 */
function civic(kind: string, s: CivicSite, B: Batches): void {
  const { b, bcol, f, r, bx, bz, fw, fd, top } = s;
  const d = b.door;
  const h = d.facing;
  const at = (out: number, side: number) => ({ x: d.x + f.x * out + r.x * side, z: d.z + f.z * out + r.z * side });
  const stone = 0xf1ead8;
  const steps = (w: number, n: number, depth: number) => {
    for (let k = 0; k < n; k++) {
      const p = at((depth * (n - k)) / n / 2, 0);
      B.boxes.add(p.x, b.base + 0.08 * (k + 1), p.z, w - k * 0.6, 0.16 * (k + 1), (depth * (n - k)) / n, 0xddd6c6, h);
    }
  };
  switch (kind) {
    case 'cityhall': {
      // A portico of eight columns under a pediment, steps up to it, a drum and dome on the roof.
      const ph = Math.min(13, b.height - 3);
      const pw = Math.min(30, fw * 0.4);
      steps(pw + 4, 4, 6);
      for (let k = 0; k < 8; k++) {
        const p = at(3.2, -pw / 2 + (k + 0.5) * (pw / 8));
        B.cyls.add(p.x, b.base + 0.6 + ph / 2, p.z, 0.55, ph, 0.55, stone);
      }
      const e = at(3.2, 0);
      B.boxes.add(e.x, b.base + 0.6 + ph + 0.5, e.z, pw + 1, 1, 4.6, stone, h);
      // (the pediment's ridge runs back from the front: turned across, it stuck out sideways as a slab)
      B.roofs.add(e.x, b.base + 0.6 + ph + 1, e.z, pw + 1, 3.2, 4.6, stone, h);
      B.boxes.add(bx, top + 0.4, bz, fw + 0.6, 0.8, fd + 0.6, stone, h);
      const dr = Math.min(fw, fd) * 0.22;
      B.cyls.add(bx, top + 3.5, bz, dr, 6, dr, stone);
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        B.cyls.add(bx + Math.sin(a) * (dr + 0.4), top + 3.5, bz + Math.cos(a) * (dr + 0.4), 0.3, 5.6, 0.3, 0xffffff);
      }
      B.balls.add(bx, top + 6.5, bz, dr * 0.98, dr * 0.85, dr * 0.98, 0x6f8f86);
      B.cyls.add(bx, top + 6.5 + dr * 0.85 + 1, bz, 0.9, 2, 0.9, stone);
      B.boxes.add(bx, top + 6.5 + dr * 0.85 + 4, bz, 0.1, 4, 0.1, 0x222222);
      B.boxes.add(bx + 0.7, top + 6.5 + dr * 0.85 + 5.4, bz, 1.4, 0.9, 0.04, 0x2a6f97);
      break;
    }
    case 'courthouse': {
      // A colonnade the length of the front, an entablature, a low pediment, steps the whole width.
      const ph = Math.min(11, b.height - 3);
      steps(fw - 2, 5, 7);
      const n = Math.max(6, Math.floor(fw / 4.2));
      for (let k = 0; k < n; k++) {
        const p = at(3.4, -fw / 2 + 2 + (k + 0.5) * ((fw - 4) / n));
        B.cyls.add(p.x, b.base + 0.8 + ph / 2, p.z, 0.6, ph, 0.6, stone);
      }
      const e = at(3.4, 0);
      B.boxes.add(e.x, b.base + 0.8 + ph + 0.7, e.z, fw - 2, 1.4, 5, stone, h);
      B.roofs.add(e.x, b.base + 0.8 + ph + 1.4, e.z, fw * 0.45, 3, 5, stone, h);
      B.boxes.add(bx, top + 0.45, bz, s.bw + 0.8, 0.9, s.bd + 0.8, stone);
      // Scales of justice in gold on the pediment.
      B.glows.add(e.x + f.x * 2.6, b.base + ph + 3.3, e.z + f.z * 2.6, 1.6, 0.25, 0.1, 0xd9b45a, h);
      break;
    }
    case 'station': {
      // A long vaulted train shed behind a brick front, a glazed lunette, a clock tower at one end.
      const vr = Math.min(fw * 0.42, 22);
      // The vault runs back from the street (along -f): a half-buried cylinder on its side, only the
      // part over the roof built (vaultGeometry: nothing hangs down into the hall).
      B.vaults.add(bx, top - vr * 0.35, bz, vr, vr * 0.75, fd - 1, 0x8d9aa3, h);
      for (let k = 0; k < 7; k++) {
        const t = -fd / 2 + 2 + (k * (fd - 4)) / 6;
        B.vaults.add(bx - f.x * t, top - vr * 0.35, bz - f.z * t, vr + 0.25, vr * 0.75 + 0.25, 0.5, 0x3b4148, h);
      }
      const g = at(0.06, 0);
      B.faces.add(g.x, top - 3, g.z, vr * 1.2, 6, 0.1, 0xfff1cc, h);
      if (s.hd) {
        // The great window: a stone surround, iron glazing bars on a grid, a fan of bars over the middle.
        const W = vr * 1.2;
        const y0 = top - 6;
        for (const sg of [-1, 1]) {
          const e = at(0.2, sg * (W / 2 + 0.25));
          B.boxes.add(e.x, top - 3, e.z, 0.5, 6.4, 0.4, 0xd6ccb8, h);
          const t = at(0.2, 0);
          B.boxes.add(t.x, top - 3 + sg * 3.15, t.z, W + 1, 0.4, 0.42, 0xd6ccb8, h);
        }
        const nV = Math.max(4, Math.round(W / 1.5));
        for (let k = 1; k < nV; k++) {
          const p = at(0.14, -W / 2 + (k * W) / nV);
          B.boxes.add(p.x, top - 3, p.z, 0.1, 6, 0.1, 0x2c3135, h);
        }
        for (const yy of [y0 + 1.5, y0 + 3, y0 + 4.5]) {
          const p = at(0.15, 0);
          B.boxes.add(p.x, yy, p.z, W, 0.1, 0.1, 0x2c3135, h);
        }
        for (let k = 0; k < 7; k++) {
          const ang = -Math.PI / 2 + ((k + 0.5) * Math.PI) / 7;
          const len = 2.9;
          const p = at(0.17, Math.sin(ang) * len * 0.5);
          B.boxes.add(p.x, y0 + 3 + Math.cos(ang) * len * 0.5, p.z, 0.08, len, 0.08, 0x2c3135, h, 0, -ang);
        }
        const kc = at(0.35, 0);
        B.boxes.add(kc.x, top - 0.1, kc.z, 1.1, 0.9, 0.5, 0xd6ccb8, h);
      }
      // Clock tower at the right-hand end of the front.
      // (it starts at the hall's ceiling: below that it would be a box standing in the concourse you can walk through)
      const t = at(-3, fw / 2 - 4);
      B.boxes.add(t.x, b.base + CEILING + (b.height + 16 - CEILING) / 2, t.z, 6, b.height + 16 - CEILING, 6, bcol, h);
      if (s.hd) towerDress(B.boxes, t.x, t.z, h, 6, top, top + 16, 0xdcd2bd, top + 5.2, 3, [top + 9.2, top + 12.8]);
      for (let k = 0; k < 4; k++) {
        const a = h + (k * Math.PI) / 2;
        const c = { x: t.x + Math.sin(a) * 3.05, y: top + 11, z: t.z + Math.cos(a) * 3.05 };
        B.faces.add(c.x, c.y, c.z, 3.6, 3.6, 0.08, 0xfff4d6, a);
        if (s.hd) clockDial(B.boxes, c, a, 3.6);
      }
      B.cones.add(t.x, top + 18.5, t.z, 6.2, 5, 6.2, 0x2f4f4f, h + Math.PI / 4);
      // A canopy over the forecourt, where the taxis pull in.
      for (let k = -3; k <= 3; k++) {
        const p = at(5, k * (fw / 9));
        B.boxes.add(p.x, b.base + 2.4, p.z, 0.2, 4.8, 0.2, 0x2b2f33);
      }
      const cp = at(5, 0);
      B.boxes.add(cp.x, b.base + 4.9, cp.z, fw * 0.75, 0.25, 7, 0x4a5560, h);
      break;
    }
    case 'arena': {
      // The bowl's crown over the roof, a white canopy ring, the pitch showing through, four floodlight masts.
      B.cyls.add(bx, top + 4, bz, s.bw / 2 - 1, 8, s.bd / 2 - 1, 0xd5d9de);
      B.cyls.add(bx, top + 8.3, bz, s.bw / 2 + 1, 0.6, s.bd / 2 + 1, 0xffffff);
      B.cyls.add(bx, top + 8.4, bz, s.bw / 2 - 9, 0.6, s.bd / 2 - 9, 0x2f7d3a);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const mx = bx + sx * (s.bw / 2 - 3);
          const mz = bz + sz * (s.bd / 2 - 3);
          B.boxes.add(mx, top + 14, mz, 0.6, 28, 0.6, 0x9aa1a8);
          B.glows.add(mx, top + 28, mz, 3.2, 1.6, 0.4, 0xfffbe6, Math.atan2(bx - mx, bz - mz));
        }
      }
      // The name board over the entrance.
      const e = at(0.3, 0);
      if (s.hd) nameBoard(B, at(0, 0), h, b.base + 6, Math.min(30, fw * 0.4), 2.2, 'Dogpatch Arena', 0xff6a3d, 0xf1ece0);
      else B.glows.add(e.x, b.base + 6, e.z, Math.min(30, fw * 0.4), 2.2, 0.12, 0xff6a3d, h);
      break;
    }
    case 'mall': {
      // Glass pyramids down the middle of the roof, a deep canopy over the doors, a sign.
      for (let k = 0; k < 4; k++) {
        const t = -fd / 2 + (fd * (k + 0.5)) / 4;
        const w = Math.min(fw * 0.5, fd / 4) * 0.9;
        B.cones.add(bx - f.x * t, top + 2.2, bz - f.z * t, w, 4.4, w, 0x9fd3e0, h + Math.PI / 4);
      }
      const c = at(3, 0);
      B.boxes.add(c.x, b.base + 4.6, c.z, Math.min(24, fw * 0.5), 0.5, 6, 0xe9e4da, h);
      for (const sd of [-1, 1]) {
        const p = at(5.6, sd * Math.min(11, fw * 0.24));
        B.boxes.add(p.x, b.base + 2.3, p.z, 0.4, 4.6, 0.4, 0xbfc5ca);
      }
      if (s.hd) nameBoard(B, at(0, 0), h, b.base + 7.2, Math.min(20, fw * 0.4), 2, 'Crest Galleria', 0x3fb7e6, 0xf4f6f6);
      else B.glows.add(c.x - f.x * 2.9, b.base + 7.2, c.z - f.z * 2.9, Math.min(20, fw * 0.4), 2, 0.12, 0x3fb7e6, h);
      break;
    }
    case 'hospital': {
      // A helipad on the roof, a red cross on the front, the ambulance bay's canopy.
      B.cyls.add(bx, top + 0.15, bz, 9, 0.3, 9, 0x5d6166);
      for (const sd of [-1, 1]) B.boxes.add(bx + r.x * sd * 2, top + 0.34, bz + r.z * sd * 2, 0.8, 0.05, 6, 0xffffff, h);
      B.boxes.add(bx, top + 0.34, bz, 4, 0.05, 0.8, 0xffffff, h);
      const x = at(0.12, fw / 2 - 8);
      if (s.hd) {
        // A cross on a white enamel panel in an aluminium frame, on brackets off the wall; the cross is painted
        // and a red strip behind its edges lights up at night.
        const p = at(0.18, fw / 2 - 8);
        B.boxes.add(p.x, top - 4, p.z, 5.4, 5.4, 0.16, 0xe9ebe8, h);
        const fr = at(0.2, fw / 2 - 8);
        for (const sg of [-1, 1]) {
          B.boxes.add(fr.x, top - 4 + sg * 2.72, fr.z, 5.6, 0.1, 0.22, 0xa9aeb3, h);
          const e = at(0.2, fw / 2 - 8 + sg * 2.72);
          B.boxes.add(e.x, top - 4, e.z, 0.1, 5.6, 0.22, 0xa9aeb3, h);
        }
        const c = at(0.33, fw / 2 - 8);
        B.boxes.add(c.x, top - 4, c.z, 4.2, 1.3, 0.1, 0xc8202c, h);
        B.boxes.add(c.x, top - 4, c.z, 1.3, 4.2, 0.1, 0xc8202c, h);
        const g = at(0.275, fw / 2 - 8);
        B.halos.add(g.x, top - 4, g.z, 4.45, 1.55, 0.02, 0xe63946, h);
        B.halos.add(g.x, top - 4, g.z, 1.55, 4.45, 0.02, 0xe63946, h);
      } else {
        B.glows.add(x.x, top - 4, x.z, 4.5, 1.4, 0.1, 0xe63946, h);
        B.glows.add(x.x, top - 4, x.z, 1.4, 4.5, 0.1, 0xe63946, h);
      }
      const c = at(4, -fw / 4);
      B.boxes.add(c.x, b.base + 4, c.z, 14, 0.4, 8, 0xeef0ee, h);
      for (const sd of [-1, 1]) {
        const p = at(7.6, -fw / 4 + sd * 6.5);
        B.boxes.add(p.x, b.base + 2, p.z, 0.35, 4, 0.35, 0xbfc5ca);
      }
      break;
    }
  }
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
