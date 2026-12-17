/**
 * Ultra / desktop High hedges and shrubs (foliageView.ts draws them; Low / Phone keep the plain shells).
 *
 * A clipped hedge (privet, box, laurel) is not a box with a noisy skin:
 *  - The shell is swept along the run from a rounded profile (narrower woody base, fuller middle,
 *    rounded shoulders, a superellipse top). Its ends are rounded only where a run ends: every
 *    segment carries per-instance `folEnd` flags, and a joined end stays a full cross-section pushed
 *    3 cm into its neighbour, so a run of 2.4 m segments reads as one hedge (the gentle bulges come
 *    from world-space noise along the normal across the run, the same at both sides of a joint).
 *  - Leaves: ~4-7 cm diamonds scattered over the shell (more on the top and the shoulders, a few new
 *    shoots standing proud), anchored on the shell (so they ride its lumps, its rounded ends and the
 *    flattening) with their shape in metres (`folLeaf.xyz`, divided by the instance's scale in the
 *    shader, so a long segment doesn't stretch them). They break the silhouette against the sky.
 *    Lying leaves face out (one winding), the proud shoots get both; shaded with the shell's normal leaned towards their own
 *    facet, so the volume lights as one with every leaf a little different.
 *  - The shell between the leaves is a 3D cellular leaf mosaic (one cell per ~4 cm leaf: its own
 *    shade and tilt, dark gaps), faded to the old coarse noise once a leaf is under a pixel.
 *  - Colour: per-run tone, patches, lighter yellow-green new growth on top, darker in the hollows
 *    and towards the root, bare woody stems at the base, and light through the leaves with the sun
 *    behind them (the shadowed sun term, so nothing glows in the shade).
 * Same single program as before (a define switches it; precompiled at load with the scene).
 * Renderer only.
 */
import * as THREE from 'three';

/** Leaf scatter's seeded stream (renderer-only, but the same leaves every load). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Typical hedge size (m): across, up, along (foliage.ts: hw 0.4, h 1.4 + the sunk root, a 2.4 m segment). */
const HEDGE_S = new THREE.Vector3(0.8, 1.52, 2.4);

interface ProfilePt {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

/**
 * The hedge's cross-section in unit space (x -0.5..0.5, y 0..1), left foot over the top to the
 * right foot, with unit-space normals. `side` / `cap` = samples up the side and round each shoulder.
 */
export function hedgeProfile(side: number[], cap: number): ProfilePt[] {
  const yc = 0.56;
  const half = (y: number) => 0.385 + 0.115 * smooth(0, 0.32, y) - 0.012 * smooth(0.32, yc, y);
  const left: { x: number; y: number }[] = side.map((y) => ({ x: -half(y), y }));
  const a = half(yc);
  const b = 1 - yc;
  for (let k = 0; k <= cap; k++) {
    const phi = Math.PI - (k / cap) * (Math.PI / 2);
    const c = Math.cos(phi);
    const s = Math.sin(phi);
    // Superellipse (n = 3): clipped flat-ish top, rounded shoulders.
    left.push({ x: -a * Math.abs(c) ** (2 / 3), y: yc + b * Math.abs(s) ** (2 / 3) });
  }
  // left ends at the top centre (x = 0); mirror for the right side.
  const pts = [...left, ...left.slice(0, -1).reverse().map((p) => ({ x: -p.x, y: p.y }))];
  return pts.map((p, i) => {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;
    // Outward: the tangent turned clockwise (walking left foot -> top -> right foot).
    return { x: p.x, y: p.y, nx: -ty, ny: tx };
  });
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Geometry under construction: shell + leaves in one indexed buffer with the HD attributes. */
class Builder {
  pos: number[] = [];
  nrm: number[] = [];
  leaf: number[] = [];
  idx: number[] = [];
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, ox = 0, oy = 0, oz = 0, w = 0): number {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.leaf.push(ox, oy, oz, w);
    return this.pos.length / 3 - 1;
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('folLeaf', new THREE.Float32BufferAttribute(this.leaf, 4));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/**
 * One leaf at `anchor` (unit space, on the shell, with the shell's unit normal `n`), pushed out
 * `out` m along the surface, `len` x `wid` m, its plane leaned off the surface by up to `lean`.
 * Lying leaves face out only (2 triangles); `both` adds the back (shoots, which make the silhouette).
 */
function addLeaf(b: Builder, rnd: () => number, ax: number, ay: number, az: number, n: THREE.Vector3, s: THREE.Vector3, out: number, len: number, wid: number, lean: number, shade: number, both: boolean, at?: THREE.Vector3, orient?: THREE.Vector3): void {
  // Surface normal in metres (or the given facing: a sprig's leaves face round its stem).
  const nm = orient ? orient.clone().normalize() : new THREE.Vector3(n.x / s.x, n.y / s.y, n.z / s.z).normalize();
  // A random leaf axis in the tangent plane, tipped outwards a little (leaves point out and up).
  const t1 = new THREE.Vector3(0, 1, 0).cross(nm);
  if (t1.lengthSq() < 1e-4) t1.set(1, 0, 0);
  t1.normalize();
  const t2 = nm.clone().cross(t1).normalize();
  const ang = rnd() * Math.PI * 2;
  const axis = t1.clone().multiplyScalar(Math.cos(ang)).addScaledVector(t2, Math.sin(ang)).addScaledVector(nm, 0.25 + rnd() * lean).normalize();
  // Leaf plane normal: the surface normal leaned by a random amount about the axis.
  const side = nm.clone().cross(axis).normalize();
  const tilt = (rnd() - 0.5) * 2 * lean;
  const across = side.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(nm, Math.sin(tilt));
  const c = at ? at.clone() : nm.clone().multiplyScalar(out);
  const base = c.clone().addScaledVector(axis, -len * 0.45);
  const tip = c.clone().addScaledVector(axis, len * 0.55);
  const mid = c.clone().addScaledVector(axis, len * 0.05);
  const l = mid.clone().addScaledVector(across, wid / 2);
  const r = mid.clone().addScaledVector(across, -wid / 2);
  const v = [base, l, tip, r].map((p) => b.vert(ax, ay, az, n.x, n.y, n.z, p.x, p.y, p.z, shade));
  // The side facing out along the surface; `both`: the back as well (shoots standing proud, seen from anywhere).
  const f = new THREE.Vector3().subVectors(l, base).cross(new THREE.Vector3().subVectors(tip, base));
  const front = [v[0], v[1], v[2], v[0], v[2], v[3]];
  const back = [v[0], v[2], v[1], v[0], v[3], v[2]];
  b.idx.push(...(f.dot(nm) >= 0 ? front : back));
  if (both) b.idx.push(...(f.dot(nm) >= 0 ? back : front));
}

/**
 * A sprig standing out of the clipped surface (new growth the shears missed): a stem 8-20 cm out
 * (leaning up and sideways) with leaves along it, both sides of each. These make the silhouette.
 */
function addSprig(b: Builder, rnd: () => number, ax: number, ay: number, az: number, n: THREE.Vector3, s: THREE.Vector3, reach: number): void {
  const nm = new THREE.Vector3(n.x / s.x, n.y / s.y, n.z / s.z).normalize();
  const d = nm
    .clone()
    .add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.3, rnd() - 0.5).multiplyScalar(1.1))
    .normalize();
  const stem = (0.08 + rnd() * 0.12) * reach;
  const shade = 0.86 + rnd() * 0.14;
  const leaves = 3 + Math.floor(rnd() * 3);
  for (let j = 0; j < leaves; j++) {
    const t = (0.3 + (0.75 * j) / Math.max(1, leaves - 1)) * stem;
    const at = d.clone().multiplyScalar(t).add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(0.03));
    const face = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(d);
    if (face.lengthSq() < 1e-4) face.copy(nm);
    face.normalize();
    if (face.dot(nm) < 0) face.negate();
    const len = 0.045 + rnd() * 0.035;
    addLeaf(b, rnd, ax, ay, az, n, s, 0, len, len * (0.45 + rnd() * 0.15), 0.7, shade, true, at, face);
  }
}

/**
 * The swept hedge segment (unit space: x -0.5..0.5 across, y 0..1, z -0.5..0.5 along), no end faces:
 * the shader rounds the ends that close a run and keeps joined ones open into the neighbour.
 * The far shell has no leaves and fewer rings.
 */
export function hedgeGeometryHD(far: boolean): THREE.BufferGeometry {
  const prof = far ? hedgeProfile([0, 0.25, 0.5], 3) : hedgeProfile([0, 0.06, 0.16, 0.3, 0.45], 5);
  const zs = new Set<number>();
  const step = far ? 0.25 : 0.1;
  for (let z = -0.5; z <= 0.5 + 1e-9; z += step) zs.add(Math.round(z * 1e4) / 1e4);
  // Extra rings where a run's end is rounded (the shader's cap spans ~0.34 m).
  for (const d of far ? [0.07] : [0.018, 0.04, 0.07, 0.1]) {
    zs.add(-0.5 + d);
    zs.add(0.5 - d);
  }
  const rings = [...zs].sort((a, b) => a - b);
  const b = new Builder();
  const np = prof.length;
  for (const z of rings) for (const p of prof) b.vert(p.x, p.y, z, p.nx, p.ny, 0);
  for (let r = 0; r < rings.length - 1; r++) {
    for (let k = 0; k < np - 1; k++) {
      const a0 = r * np + k;
      const a1 = a0 + 1;
      const b0 = a0 + np;
      const b1 = b0 + 1;
      b.idx.push(a0, b0, a1, a1, b0, b1);
    }
  }
  if (!far) {
    // Leaves over the shell, by area in metres; thinner near the root, thicker on top and the shoulders.
    const rnd = lcg(0x5eed1);
    const segLen: number[] = [];
    let total = 0;
    for (let k = 0; k < np - 1; k++) {
      const l = Math.hypot((prof[k + 1].x - prof[k].x) * HEDGE_S.x, (prof[k + 1].y - prof[k].y) * HEDGE_S.y);
      segLen.push(l);
      total += l;
    }
    const n = new THREE.Vector3();
    let placed = 0;
    let sprigs = 0;
    const want = 300;
    const wantSprigs = 64;
    while (placed < want) {
      let u = rnd() * total;
      let k = 0;
      while (k < np - 2 && u > segLen[k]) u -= segLen[k++];
      const f = Math.min(1, u / segLen[k]);
      const p0 = prof[k];
      const p1 = prof[k + 1];
      const y = p0.y + (p1.y - p0.y) * f;
      if (rnd() > 0.2 + 0.8 * smooth(0.05, 0.55, y)) continue;
      const x = p0.x + (p1.x - p0.x) * f;
      n.set(p0.nx + (p1.nx - p0.nx) * f, p0.ny + (p1.ny - p0.ny) * f, 0).normalize();
      const z = (rnd() - 0.5) * 0.995;
      const top = smooth(0.6, 0.95, y);
      // Sprigs standing out on the top and the shoulders (a few lower down); the rest lie close.
      if (sprigs < wantSprigs && rnd() < 0.04 + 0.3 * top) {
        addSprig(b, rnd, x, y, z, n, HEDGE_S, 0.7 + 0.5 * top);
        sprigs++;
        continue;
      }
      const len = 0.04 + rnd() * 0.035;
      addLeaf(b, rnd, x, y, z, n, HEDGE_S, -0.005 + rnd() * 0.035, len, len * (0.45 + rnd() * 0.15), 0.6, 0.02 + rnd() * 0.8, false);
      placed++;
    }
  }
  return b.build();
}

/** A rounded shrub (radius ~1 on y = 0.3, flattened under), a few lobes, leaves on the upper part. */
export function bushGeometryHD(far: boolean): THREE.BufferGeometry {
  const src = new THREE.IcosahedronGeometry(1, far ? 2 : 3);
  // IcosahedronGeometry is non-indexed: weld by position.
  const map = new Map<string, number>();
  const b = new Builder();
  const pos = src.getAttribute('position');
  const lobes = [
    [0.6, 0.6, 0.2],
    [-0.5, 0.5, 0.6],
    [0.1, 0.5, -0.8],
    [-0.7, 0.3, -0.4],
    [0.8, 0.2, -0.5],
    [0, 1, 0],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z).normalize());
  const v = new THREE.Vector3();
  const shape = (d: THREE.Vector3, o: THREE.Vector3) => {
    let r = 0.9;
    for (const l of lobes) r += 0.13 * Math.max(0, d.dot(l)) ** 6;
    o.copy(d).multiplyScalar(r);
    if (o.y < 0) o.y *= 0.3;
    // narrower at the foot
    const foot = 1 - 0.25 * smooth(0.1, -0.3, o.y);
    o.x *= foot;
    o.z *= foot;
    o.y += 0.3;
    return o;
  };
  const verts: THREE.Vector3[] = [];
  const dirs: THREE.Vector3[] = [];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const key = `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
    let k = map.get(key);
    if (k === undefined) {
      k = verts.length;
      map.set(key, k);
      dirs.push(v.clone());
      verts.push(shape(v, new THREE.Vector3()));
    }
    b.idx.push(k);
  }
  // Smooth normals from the faces.
  const nrm = verts.map(() => new THREE.Vector3());
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  for (let i = 0; i < b.idx.length; i += 3) {
    const [a, c, d] = [b.idx[i], b.idx[i + 1], b.idx[i + 2]];
    e1.subVectors(verts[c], verts[a]);
    e2.subVectors(verts[d], verts[a]);
    const fn = e1.cross(e2);
    nrm[a].add(fn);
    nrm[c].add(fn);
    nrm[d].add(fn);
  }
  verts.forEach((p, i) => {
    const n = nrm[i].normalize();
    b.vert(p.x, p.y, p.z, n.x, n.y, n.z);
  });
  if (!far) {
    const rnd = lcg(0xb05c);
    const s = new THREE.Vector3(1, 1, 1);
    const n = new THREE.Vector3();
    const o = new THREE.Vector3();
    let placed = 0;
    while (placed < 280) {
      // A random direction, more of them up top.
      v.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1);
      if (v.lengthSq() > 1 || v.lengthSq() < 1e-3) continue;
      v.normalize();
      if (v.y < -0.25 || rnd() > 0.35 + 0.65 * smooth(-0.25, 0.6, v.y)) continue;
      shape(v, o);
      // normal from the shape: nearby points
      const d1 = new THREE.Vector3(v.z, 0, -v.x);
      if (d1.lengthSq() < 1e-4) d1.set(1, 0, 0);
      d1.normalize();
      const d2 = v.clone().cross(d1).normalize();
      const pa = shape(v.clone().addScaledVector(d1, 0.02).normalize(), new THREE.Vector3());
      const pb = shape(v.clone().addScaledVector(d2, 0.02).normalize(), new THREE.Vector3());
      n.subVectors(pa, o).cross(new THREE.Vector3().subVectors(pb, o)).normalize();
      if (n.dot(v) < 0) n.negate();
      if (rnd() < 0.13) {
        addSprig(b, rnd, o.x, o.y, o.z, n, s, 1.1);
        placed += 3;
        continue;
      }
      const len = 0.045 + rnd() * 0.035;
      addLeaf(b, rnd, o.x, o.y, o.z, n, s, -0.01 + rnd() * 0.035, len, len * (0.45 + rnd() * 0.15), 0.65, 0.02 + rnd() * 0.8, false);
      placed++;
    }
  }
  src.dispose();
  return b.build();
}

const VOR = /* glsl */ `
vec3 folHash3(vec3 p) {
  p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
  return fract(sin(p) * 43758.5453);
}
// Overlapping leaves: every cell holds one leaf, an ellipsoid stretched along its own random axis
// (the surface slices it into a leaf shape). x = how far inside the nearest leaf (<= 0: a gap between
// leaves), y = where along it (-1 base .. 1 tip); cellHash / cellAxis = that leaf's hash and axis.
vec2 folCells(vec3 p, vec3 sn, out vec3 cellHash, out vec3 cellAxis) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float best = 9.0;
  float along = 0.0;
  cellHash = vec3(0.5);
  cellAxis = vec3(0.0, 1.0, 0.0);
  for (int z = -1; z <= 1; z++)
  for (int y = -1; y <= 1; y++)
  for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 h = folHash3(i + g);
    vec3 r = f - (g + 0.1 + h * 0.8);
    // The leaf lies in the surface (its axis in the tangent plane), pointing up-ish.
    vec3 a = folHash3(i + g + 17.31) - 0.5 + vec3(0.0, 0.3, 0.0);
    a = normalize(a - sn * dot(a, sn) + 1e-4);
    float sz = 0.75 + 0.4 * h.z;
    float t = dot(r, a) / sz;
    vec3 q = (r - a * dot(r, a)) / sz;
    // Narrow, pointed at both ends.
    float d = t * t + dot(q, q) * 7.0 / max(0.08, 1.0 - 0.55 * t * t);
    if (d < best) { best = d; cellHash = h; cellAxis = a; along = t; }
  }
  return vec2(1.0 - sqrt(best), along);
}
`;

/** Patch the leaf material's shaders for the HD look (`noise` = the shared value-noise GLSL). */
export function patchLeafHD(sh: THREE.WebGLProgramParametersWithUniforms, noise: string, hedge: boolean): void {
  sh.uniforms.uHedge = { value: hedge ? 1 : 0 };
  sh.vertexShader = sh.vertexShader
    .replace(
      'void main() {',
      `uniform float uLump;
uniform float uHedge;
attribute vec4 folLeaf;
attribute vec2 folEnd;
varying vec3 vFolW;
varying float vFolH;
varying float vFolLeaf;
varying float vFolAO;
varying float vFolTop;
${noise}
void main() {`,
    )
    .replace(
      '#include <beginnormal_vertex>',
      `#include <beginnormal_vertex>
#ifdef USE_INSTANCING
  vec3 folS = max(vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)), vec3(0.05));
#else
  vec3 folS = vec3(1.0);
#endif
  // The shell's normal in metres (the instance scale isn't uniform).
  vec3 folN = normalize(objectNormal / folS);
  float folC = 0.0;
  float folSq = 1.0;
  float folOpen = 0.0;
  if (uHedge > 0.5) {
    // A run's end is rounded over its last ~0.34 m; a joined end stays open (full section) into the next one.
    float folEndOn = position.z < 0.0 ? folEnd.x : folEnd.y;
    float folDE = (0.5 - abs(position.z)) * folS.z;
    folC = folEndOn * (1.0 - clamp(folDE / 0.34, 0.0, 1.0));
    folSq = pow(max(0.0, 1.0 - pow(folC, 2.5)), 0.4);
    folN = normalize(vec3(folN.xy * max(folSq, 0.05), sign(position.z) * folC * 1.3));
    folOpen = (1.0 - folEndOn) * step(0.499, abs(position.z));
  }
  objectNormal = folN * folS;`,
    )
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
  if (uHedge > 0.5) {
    transformed.x *= folSq;
    transformed.y *= 1.0 - 0.24 * folC * folC;
    transformed.z += sign(position.z) * folOpen * 0.03 / folS.z;
  }
#ifdef USE_INSTANCING
  mat4 folM = modelMatrix * instanceMatrix;
#else
  mat4 folM = modelMatrix;
#endif
  vec3 folP = (folM * vec4(transformed, 1.0)).xyz;
  // Gentle bulges along the run (long, low), a clipped hedge's irregular face (short); the root stays put.
  float folBig = folNoise(folP * vec3(0.55, 0.4, 0.55));
  float folMid = folNoise(folP * 1.7) * 0.6 + folNoise(folP * 3.9) * 0.4;
  float folRoot = smoothstep(0.0, 0.35, position.y * folS.y);
  float folD = (folBig * 0.055 + folMid * uLump) * folRoot;
  // Past ~50 m a leaf is under a pixel: fold it into the shell (the shading's leaf mosaic carries on).
  float folFar = 1.0 - smoothstep(42.0, 60.0, length((viewMatrix * vec4(folP, 1.0)).xyz));
  transformed += (folN * folD + folLeaf.xyz * folFar) / folS;
  vFolW = (folM * vec4(transformed, 1.0)).xyz;
  vFolH = transformed.y * folS.y;
  vFolLeaf = folLeaf.w;
  vFolAO = folMid + (folLeaf.w > 0.0 ? length(folLeaf.xyz) * 6.0 : 0.0);
  vFolTop = folN.y;`,
    );
  const lights = THREE.ShaderChunk.lights_fragment_begin;
  const dirAt = lights.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  const re = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const reAt = dirAt < 0 ? -1 : lights.indexOf(re, dirAt);
  // Light through the leaves: the (shadowed) sun from behind them, towards the camera.
  const litBegin =
    reAt < 0
      ? lights
      : `${lights.slice(0, reAt + re.length)}
		folBack += directLight.color * pow(max(0.0, dot(-geometryViewDir, directLight.direction)), 3.0);
${lights.slice(reAt + re.length)}`;
  sh.fragmentShader = sh.fragmentShader
    .replace(
      'void main() {',
      `varying vec3 vFolW;
varying float vFolH;
varying float vFolLeaf;
varying float vFolAO;
varying float vFolTop;
${noise}
${VOR}
void main() {
  vec3 folBack = vec3(0.0);
  vec3 folCellH = vec3(0.5);
  vec3 folCellA = vec3(0.0, 1.0, 0.0);
  float folAlong = 0.0;
  float folFade = 0.0;`,
    )
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
  {
    vec3 c = diffuseColor.rgb;
    float patchN = folNoise(vFolW * 0.42) * 0.65 + folNoise(vFolW * 1.3) * 0.35;
    c *= mix(vec3(0.84, 0.9, 0.82), vec3(1.14, 1.1, 0.84), 0.5 + 0.5 * patchN);
    // Fresh growth: lighter and yellower on the top and the shoulders.
    float top = smoothstep(0.15, 0.85, vFolTop) * smoothstep(0.5, 1.1, vFolH);
    c = mix(c, c * vec3(1.32, 1.36, 0.92), top * (0.45 + 0.35 * (0.5 + 0.5 * folNoise(vFolW * 2.3))));
    float fw = length(fwidth(vFolW));
    if (vFolLeaf > 0.0) {
      // Each leaf its own shade; the new shoots fresher.
      c *= 0.78 + 0.42 * fract(vFolLeaf * 37.13);
      c = mix(c, c * vec3(1.18, 1.28, 0.8), smoothstep(0.85, 0.9, vFolLeaf));
    } else {
      // Leaf mosaic (~4 cm leaves) between the cards: each leaf a shade, dark gaps; it fades out
      // once a leaf is under a pixel or two, to the coarse leafy noise.
      folFade = 1.0 - smoothstep(0.012, 0.035, fw);
      vec3 folSN = normalize(cross(dFdx(vFolW), dFdy(vFolW)));
      vec2 cells = folCells(vFolW * 24.0, folSN, folCellH, folCellA);
      folAlong = cells.y;
      float coarse = folNoise(vFolW * 9.0) * 0.6 + folNoise(vFolW * 21.0) * 0.4;
      // Each leaf its own shade, a little lighter to the tip; the gaps between leaves are the dark inside.
      float leafShade = (0.72 + 0.45 * folCellH.x) * (0.9 + 0.12 * cells.y) * mix(0.34, 1.0, smoothstep(-0.02, 0.14, cells.x));
      c *= mix(0.8 + 0.28 * smoothstep(-0.6, 0.7, coarse), leafShade, folFade);
      c *= 0.92;
    }
    // Hollows and the inside of the bush, then the shade under it.
    c *= mix(0.6, 1.05, smoothstep(-0.55, 0.45, vFolAO));
    c *= mix(0.62, 1.0, smoothstep(0.04, 0.55, vFolH));
    // Bare woody stems at the foot, then soil.
    float stem = smoothstep(0.2, 0.7, folNoise(vec3(vFolW.x * 19.0, vFolW.y * 2.0, vFolW.z * 19.0)));
    vec3 wood = mix(vec3(0.05, 0.045, 0.035), vec3(0.19, 0.15, 0.1), stem);
    c = mix(wood, c, smoothstep(0.05, 0.24, vFolH + 0.05 * folNoise(vFolW * 6.0)));
    diffuseColor.rgb = c;
  }`,
    )
    .replace(
      '#include <normal_fragment_begin>',
      `#include <normal_fragment_begin>
  {
    vec3 fdx = dFdx(vViewPosition);
    vec3 fdy = dFdy(vViewPosition);
    vec3 facet = normalize(cross(fdx, fdy));
    if (dot(facet, normal) < 0.0) facet = -facet;
    if (vFolLeaf > 0.0) {
      // A leaf: the bush's normal leaned towards its own plane.
      normal = normalize(mix(normal, facet, 0.5));
    } else {
      normal = normalize(mix(normal, facet, 0.3));
      // Each mosaic leaf tilted its own way and curled along its length, then the fine bump.
      vec3 folAx = normalize((viewMatrix * vec4(folCellA, 0.0)).xyz);
      normal = normalize(normal + ((folCellH - 0.5) * 0.8 + folAx * folAlong * 0.35) * folFade);
      float h = folNoise(vFolW * 9.0) * 0.6 + folNoise(vFolW * 21.0) * 0.4;
      vec3 sx = dFdx(-vViewPosition);
      vec3 sy = dFdy(-vViewPosition);
      vec3 r1 = cross(sy, normal);
      vec3 r2 = cross(normal, sx);
      float det = dot(sx, r1);
      vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
      normal = normalize(abs(det) * normal - grad * 0.04);
    }
  }`,
    )
    .replace('#include <lights_fragment_begin>', litBegin)
    .replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
  reflectedLight.directDiffuse += folBack * diffuseColor.rgb * vec3(0.8, 1.05, 0.35) * (vFolLeaf > 0.0 ? 0.9 : 0.35) * smoothstep(0.2, 0.6, vFolH);`,
    );
}

/** Per-instance end flags for a chunk (1 = this end closes the run: rounded). */
export function endsAttribute(n: number): THREE.InstancedBufferAttribute {
  return new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
}

/** The shared geometry with this chunk's end flags added (same GPU buffers: only `folEnd` is new). */
export function withEnds(base: THREE.BufferGeometry, ends: THREE.InstancedBufferAttribute): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setIndex(base.index);
  for (const [k, a] of Object.entries(base.attributes)) g.setAttribute(k, a);
  g.setAttribute('folEnd', ends);
  g.boundingSphere = base.boundingSphere?.clone() ?? null;
  return g;
}
