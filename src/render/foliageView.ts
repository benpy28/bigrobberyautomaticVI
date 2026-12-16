/**
 * Bushes and hedges (world/foliage.ts) as instanced meshes, one per kind per map chunk (chunks out
 * of view are culled whole; past FOLIAGE_FAR a chunk draws coarse shells of the same instances).
 * Each is seated on the ground along its whole length (foliage.ts `footing`: the base follows
 * the slope and sinks in a little, so it never floats), and drawn organic by one shader:
 * the shell is lumped by world-space noise (rounded top, irregular ends, no
 * two segments alike and no seams between them), leaf-scale bump and colour variation come
 * from the same noise (no texture, so nothing tiles), with a dark soil skirt at the root.
 * Anything a car has driven through is squashed and tipped over the way the car went, with a
 * shake that dies away; it pops back when the sim grows it back (only once you're far away).
 * Renderer only: reads `sim.foliage`, never writes it.
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { City } from '../world/city';
import { footing, type Foliage, type FoliageItem } from '../world/foliage';

/** Unit hedge block (x -0.5..0.5, y 0..1, z -0.5..0.5), rounded over the top, welded so it can be lumped. */
function hedgeGeometry(): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.BoxGeometry(1, 1, 1, 4, 6, 10).translate(0, 0.5, 0);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    const z = pos.getZ(i);
    // Clipped privet: a little fuller in the middle, rounded over the top.
    x *= 1 + 0.06 * Math.sin(Math.PI * y);
    if (y > 0.6) {
      const t = (y - 0.6) / 0.4;
      x *= Math.sqrt(Math.max(0.05, 1 - 0.55 * t * t));
    }
    if (y > 0.99) y -= 0.08 * (2 * Math.abs(x)) ** 2;
    pos.setXYZ(i, x, y, z * (1 - 0.04 * Math.max(0, y - 0.7)));
  }
  g.computeVertexNormals();
  return g;
}

/** A lumpy unit shrub (radius ~1, sits on y = 0), welded. */
function bushGeometry(): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 3);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (v.y < 0) v.y *= 0.3; // flat-ish underneath
    pos.setXYZ(i, v.x, v.y + 0.3, v.z);
  }
  g.computeVertexNormals();
  return g;
}

const NOISE = /* glsl */ `
float folHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float folNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(folHash(i), folHash(i + vec3(1, 0, 0)), f.x), mix(folHash(i + vec3(0, 1, 0)), folHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(folHash(i + vec3(0, 0, 1)), folHash(i + vec3(1, 0, 1)), f.x), mix(folHash(i + vec3(0, 1, 1)), folHash(i + vec3(1, 1, 1)), f.x), f.y), f.z) * 2.0 - 1.0;
}
`;

/** One leafy material for hedges and shrubs (one program; instance colours tint it). */
function leafMaterial(lump: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLump = { value: lump };
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', `uniform float uLump;\nvarying vec3 vFolW;\nvarying float vFolH;\n${NOISE}\nvoid main() {`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec3 folS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vec4 folW = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
#else
  vec3 folS = vec3(1.0);
  vec4 folW = modelMatrix * vec4(transformed, 1.0);
#endif
  // Lumps from world-space noise: every segment differs, neighbours meet without a seam; the root stays put.
  float folN = folNoise(folW.xyz * 1.3) * 0.65 + folNoise(folW.xyz * 3.1) * 0.35;
  float folRoot = smoothstep(0.0, 0.3, position.y * folS.y);
  transformed += objectNormal * (folN * uLump * folRoot) / max(folS, vec3(0.05));
  vFolW = folW.xyz;
  vFolH = position.y * folS.y;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', `varying vec3 vFolW;\nvarying float vFolH;\n${NOISE}\nvoid main() {`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  float folLeaf = folNoise(vFolW * 9.0) * 0.6 + folNoise(vFolW * 21.0) * 0.4;
  float folPatch = folNoise(vFolW * 0.45);
  // Patches of fresher and older growth, darker gaps between the leaves, a soil-dark root.
  diffuseColor.rgb *= mix(vec3(0.82, 0.86, 0.78), vec3(1.16, 1.12, 0.86), 0.5 + 0.5 * folPatch);
  diffuseColor.rgb *= 0.78 + 0.32 * smoothstep(-0.6, 0.7, folLeaf);
  diffuseColor.rgb = mix(diffuseColor.rgb * 0.5, diffuseColor.rgb, smoothstep(0.02, 0.45, vFolH));
  diffuseColor.rgb = mix(vec3(0.16, 0.12, 0.08), diffuseColor.rgb, smoothstep(0.03, 0.14, vFolH));`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
  {
    // Leafy surface: lean the smooth normal towards the faceted one, then bump it with the leaf noise.
    vec3 fdx = dFdx(vViewPosition);
    vec3 fdy = dFdy(vViewPosition);
    vec3 facet = normalize(cross(fdx, fdy));
    if (dot(facet, normal) < 0.0) facet = -facet;
    normal = normalize(mix(normal, facet, 0.45));
    float h = folNoise(vFolW * 9.0) * 0.6 + folNoise(vFolW * 21.0) * 0.4;
    vec3 sx = dFdx(-vViewPosition);
    vec3 sy = dFdy(-vViewPosition);
    vec3 r1 = cross(sy, normal);
    vec3 r2 = cross(normal, sx);
    float det = dot(sx, r1);
    vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    normal = normalize(abs(det) * normal - grad * 0.06);
  }`,
      );
  };
  m.customProgramCacheKey = () => 'foliage-leaf';
  return m;
}

const _m = new THREE.Matrix4();
const _t = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _c = new THREE.Color();

/** Map chunk size (m) for the foliage batches: chunks off screen are culled whole. */
export const FOLIAGE_CELL = 110;
/** Past this distance (m, to the chunk's centre) a chunk is drawn from the coarse shells. */
export const FOLIAGE_FAR = 75;
/**
 * Chunks are drawn out to this distance (m, camera to the chunk's edge): past it a hedge is a line a
 * few pixels tall in the haze (they were drawn to the far plane, 1.7 km on Ultra: ~100 draw calls).
 */
export const FOLIAGE_DRAW = 700;
/**
 * ...and cast shadows out to this: further out a bush's shadow is a texel or two of the far cascade
 * (half a metre, softened), and the far cascade drew every chunk in the view.
 */
export const FOLIAGE_SHADOW = 200;

/** Which map chunk an item at (x, z) goes in. */
export function foliageCell(x: number, z: number, cell = FOLIAGE_CELL): string {
  return `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
}

/**
 * The same bush / hedge with far fewer triangles, for the far level (the lumps come from world-space
 * noise in the shader, so the coarse shell still reads as the same plant from a distance).
 */
function hedgeGeometryFar(): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.BoxGeometry(1, 1, 1, 2, 4, 6).translate(0, 0.5, 0);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    if (y > 0.6) x *= Math.sqrt(Math.max(0.05, 1 - 0.55 * ((y - 0.6) / 0.4) ** 2));
    pos.setX(i, x * (1 + 0.06 * Math.sin(Math.PI * y)));
  }
  g.computeVertexNormals();
  return g;
}
function bushGeometryFar(): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 2);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    pos.setY(i, (y < 0 ? y * 0.3 : y) + 0.3);
  }
  g.computeVertexNormals();
  return g;
}

export class FoliageView {
  readonly group = new THREE.Group();
  /** item index → [mesh, instance] (the detailed mesh of its chunk; the far mesh shares its buffers). */
  private slot: { mesh: THREE.InstancedMesh; k: number }[] = [];
  private foot: { y0: number; y1: number }[] = [];
  private shown = new Set<number>();
  private dirty = new Set<THREE.InstancedMesh>();
  /** Each chunk's LOD, its two meshes and its ground circle, for the range culling (`cull`). */
  private chunks: { lod: THREE.LOD; near: THREE.InstancedMesh; far: THREE.InstancedMesh; x: number; z: number; r: number }[] = [];

  constructor(private readonly foliage: Foliage, city: City, ultra: boolean) {
    const items = foliage.items;
    const ground = (x: number, z: number) => city.terrain(x, z);
    // One material per kind (one program), shared by every chunk and both levels.
    const mats = { hedge: leafMaterial(0.11), bush: leafMaterial(0.14) };
    const geos = { hedge: [hedgeGeometry(), hedgeGeometryFar()], bush: [bushGeometry(), bushGeometryFar()] };
    const buckets = new Map<string, number[]>();
    items.forEach((it, i) => {
      const key = (it.kind === 'hedge' ? 'h:' : 'b:') + foliageCell(it.x, it.z);
      let l = buckets.get(key);
      if (!l) buckets.set(key, (l = []));
      l.push(i);
    });
    for (const [key, list] of buckets) {
      const kind = key[0] === 'h' ? 'hedge' : 'bush';
      let cx = 0;
      let cz = 0;
      for (const i of list) {
        cx += items[i].x;
        cz += items[i].z;
      }
      cx /= list.length;
      cz /= list.length;
      const cy = ground(cx, cz);
      const near = new THREE.InstancedMesh(geos[kind][0], mats[kind], list.length);
      const far = new THREE.InstancedMesh(geos[kind][1], mats[kind], list.length);
      near.count = 0;
      for (const i of list) {
        const it = items[i];
        const k = near.count++;
        this.slot[i] = { mesh: near, k };
        this.foot[i] = footing(it, ground);
        this.place(i, it, 0, 0, 0);
        const col = it.kind === 'hedge' ? (ultra ? 0x37552b : 0x356b3e) : [0x3d6b2c, 0x4f7a34, 0x355e2a, 0x5d8c3a][Math.floor(it.seed * 4)];
        near.setColorAt(k, _c.setHex(col).multiplyScalar(0.9 + it.seed * 0.2));
      }
      // The far shell draws the same instances (same buffers, uploaded once).
      far.instanceMatrix = near.instanceMatrix;
      far.instanceColor = near.instanceColor;
      far.count = near.count;
      const lod = new THREE.LOD();
      lod.position.set(cx, cy, cz);
      for (const m of [near, far]) {
        m.castShadow = true;
        m.receiveShadow = true;
        // World-space instances under a LOD placed at the chunk's centre.
        m.position.set(-cx, -cy, -cz);
        m.computeBoundingSphere();
        // A bush tipped over by a car reaches a little further than it stands.
        if (m.boundingSphere) m.boundingSphere.radius += 3;
      }
      lod.addLevel(near, 0);
      lod.addLevel(far, FOLIAGE_FAR);
      this.chunks.push({ lod, near, far, x: cx, z: cz, r: near.boundingSphere?.radius ?? 0 });
      near.instanceMatrix.needsUpdate = true;
      if (near.instanceColor) near.instanceColor.needsUpdate = true;
      this.group.add(lod);
    }
    this.dirty.clear();
  }

  /**
   * Put an item's instance: its base sheared to follow the ground from one end to the other,
   * `flat` 0..1 squashed, tipped by `tilt` (rad) towards (dx, dz).
   */
  private place(i: number, it: FoliageItem, flat: number, tilt: number, shake: number, dx = 0, dz = 1): void {
    const { mesh, k } = this.slot[i];
    const { y0, y1 } = this.foot[i];
    const sq = 1 - flat * (it.kind === 'hedge' ? 0.7 : 0.62);
    const spread = 1 + flat * 0.25;
    const len = it.hl * 2;
    // Local x across, y up, z along the axis; the rise from end to end goes into the z column.
    const cx = it.az;
    const cz = -it.ax;
    const sx = it.kind === 'hedge' ? it.hw * 2 * spread : it.hw * spread;
    const sy = (it.kind === 'hedge' ? it.h : it.h * 0.75) * sq + FOOT_SINK;
    const sz = it.kind === 'hedge' ? len : it.hl * spread;
    const rise = it.kind === 'hedge' ? y1 - y0 : 0;
    const by = (y0 + y1) / 2 - FOOT_SINK;
    _m.set(
      cx * sx, 0, it.ax * sz, it.x,
      0, sy, rise, by,
      cz * sx, 0, it.az * sz, it.z,
      0, 0, 0, 1,
    );
    if (tilt !== 0 || shake !== 0) {
      // Tip over about the horizontal axis across the push (at the root), plus a wobble.
      _axis.set(dz, 0, -dx).normalize();
      _q.setFromAxisAngle(_axis, tilt + shake);
      _t.makeTranslation(-it.x, -by, -it.z);
      _m.premultiply(_t);
      _m.premultiply(_t.makeRotationFromQuaternion(_q));
      _m.premultiply(_t.makeTranslation(it.x, by, it.z));
    }
    mesh.setMatrixAt(k, _m);
    this.dirty.add(mesh);
  }

  /** Range culling from the camera at (x, z): chunks past FOLIAGE_DRAW are hidden, past FOLIAGE_SHADOW cast no shadow. */
  cull(x: number, z: number): void {
    for (const c of this.chunks) {
      const d = Math.hypot(c.x - x, c.z - z) - c.r;
      c.lod.visible = d < FOLIAGE_DRAW;
      const cast = d < FOLIAGE_SHADOW;
      c.near.castShadow = cast;
      c.far.castShadow = cast;
    }
  }

  update(time: number): void {
    const fol = this.foliage;
    let dirty = false;
    for (const i of this.shown) {
      if (fol.flat.has(i)) continue;
      // Grown back.
      this.place(i, fol.items[i], 0, 0, 0);
      this.shown.delete(i);
      dirty = true;
    }
    for (const [i, f] of fol.flat) {
      const age = time - f.t;
      const since = time - f.touched;
      const settled = age > 3 && since > 3;
      if (settled && this.shown.has(i)) continue;
      const it = fol.items[i];
      const k = Math.min(1, age / 0.18);
      const hard = Math.min(1, 0.45 + f.speed / 20);
      const shake = Math.sin(time * 26 + i) * 0.16 * Math.exp(-Math.min(age, since) * 2.5);
      this.place(i, it, k * hard, k * hard * (it.kind === 'hedge' ? 0.75 : 0.55), shake, f.dx, f.dz);
      this.shown.add(i);
      dirty = true;
    }
    if (dirty) {
      for (const m of this.dirty) m.instanceMatrix.needsUpdate = true;
      this.dirty.clear();
    }
  }
}

/** How far the root is sunk into the ground (m); the height grows by as much so the top stays put. */
const FOOT_SINK = 0.12;
