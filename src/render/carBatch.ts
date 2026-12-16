/**
 * Ultra: the merged copies of distant cars (vehicleLod.ts levels 1 and 2), drawn instanced.
 *
 * A merged copy is still ~20-30 meshes (one per material: paint, glass, chrome, the baked plain
 * parts, lamps, textured trim...), so 60-70 cars past `LOD_MID` were 1,200+ draw calls a frame, the
 * main-thread cost on a fast GPU. The kerbs are lined with parked cars of a handful of kinds, and
 * every car of a kind shares its template's geometry and (but for the paint) its materials: here each
 * (geometry, material, shadow flags) pair is ONE InstancedMesh holding every car that shows it, so the
 * cost is per kind and paint colour, not per car. Same geometry, same materials, same matrices: the
 * picture is the same.
 *
 * - The renderer hides a batched car's own proxy group and hands its visible proxy meshes here each
 *   frame (`add`), with the car root's matrix. A car outside the view (sphere + margin, so a shadow cast
 *   into view from just off screen stays) isn't added at all: an InstancedMesh is never culled.
 * - Window panes read each car's dirt and tint from a constant `gcar` attribute; batched, `gcar` is an
 *   instanced attribute (same name, same shader) on a geometry sharing the template's buffers.
 * - Only materials whose instanced program was compiled behind the loading screen are batched
 *   (`instancedSignature`, recorded from the precompile's probes): a car with any other material
 *   (a look first seen in play) is drawn the old way, so instancing never compiles a shader in play.
 * - Paint: a kind's paints differ only in values (colour, finish, wear, chrome: `userData.paintLook`), so
 *   they share one batch per kind and slot (`userData.batchFamily`), each car's look in instanced
 *   attributes (`PAINT_LOOK`, read by the paint shader when instanced). It was one batch per kind, colour
 *   and wear variant: on a street of parked cars most of the batches were paint.
 * - The main pass and the shadow maps are batched apart: every car showing a part is in ONE main batch
 *   (no shadow, layer 0), and the ones casting it also in a shadow-only batch per cascade set
 *   (`SHADOW_ONLY_LAYER`: both cascades, `SHADOW_ONLY_NEAR_LAYER`: the near one: a parked car's copy).
 *   Keyed by casting and layer as well, one part was up to three main draws (moving at the middle
 *   level, parked, far); the shadow maps draw what they drew before.
 * - Instance buffers are only re-sent when something in them changed (parked cars never do).
 */
import * as THREE from 'three';
import { SHADOW_ONLY_LAYER, SHADOW_ONLY_NEAR_LAYER } from './portalCull';

/** What decides a material's program apart from its uniforms (structural, for tests). */
export interface SigMaterial {
  type: string;
  customProgramCacheKey?: () => string;
  transparent?: boolean;
  vertexColors?: boolean;
  side?: number;
  map?: unknown;
  bumpMap?: unknown;
  normalMap?: unknown;
  alphaMap?: unknown;
  emissiveMap?: unknown;
  roughnessMap?: unknown;
  metalnessMap?: unknown;
  aoMap?: unknown;
  envMap?: unknown;
  clearcoat?: number;
  sheen?: number;
  transmission?: number;
  iridescence?: number;
  anisotropy?: number;
  alphaTest?: number;
  alphaToCoverage?: boolean;
  flatShading?: boolean;
  premultipliedAlpha?: boolean;
  dithering?: boolean;
  fog?: boolean;
  toneMapped?: boolean;
  defines?: Record<string, unknown>;
}

/**
 * A key for "the program three builds for this material on an instanced mesh with these geometry
 * flags". Two materials with the same key share an instanced program (a paint copy in another colour,
 * the same trim on another kind). Conservative: anything that can change the program is in it.
 */
export function instancedSignature(m: SigMaterial, hasColor: boolean, receiveShadow: boolean): string {
  let ck = '';
  try {
    ck = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
  } catch {
    ck = '?';
  }
  const f = (x: unknown) => (x ? 1 : 0);
  return [
    m.type,
    ck,
    f(m.transparent),
    f(m.vertexColors && hasColor),
    m.side ?? 0,
    f(m.map), f(m.bumpMap), f(m.normalMap), f(m.alphaMap), f(m.emissiveMap), f(m.roughnessMap), f(m.metalnessMap), f(m.aoMap), f(m.envMap),
    f((m.clearcoat ?? 0) > 0), f((m.sheen ?? 0) > 0), f((m.transmission ?? 0) > 0), f((m.iridescence ?? 0) > 0), f((m.anisotropy ?? 0) > 0),
    f((m.alphaTest ?? 0) > 0), f(m.alphaToCoverage), f(m.flatShading), f(m.premultipliedAlpha), f(m.dithering), f(m.fog !== false), f(m.toneMapped !== false),
    JSON.stringify(m.defines ?? {}),
    f(receiveShadow),
  ].join('|');
}

/**
 * Per-instance paint look, 16 floats as four vec4 attributes (the paint shader in vehicleHD.ts reads them
 * when instanced): iPaintA = colour (linear rgb), dirt; iPaintB = dust, bugs, scratches, fade; iPaintC =
 * bird mess x, z, on, chrome + 2 x metal flake; iPaintD = metalness, roughness, clear coat, its roughness.
 */
export const PAINT_LOOK = ['iPaintA', 'iPaintB', 'iPaintC', 'iPaintD'] as const;
export const PAINT_LOOK_SIZE = 16;

/** The look values of a paint material (structural, for tests). */
export interface PaintLookMaterial {
  color: { r: number; g: number; b: number };
  metalness: number;
  roughness: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  userData: { paintLook?: number[] };
}

/** Does this material take its look per instance when batched? */
export function hasPaintLook(m: { userData: Record<string, unknown> }): boolean {
  return Array.isArray(m.userData.paintLook);
}

/** Write `m`'s look at `out[o..o+16)` (as stored: float32). Returns whether anything changed. Allocation-free. */
export function writePaintLook(m: PaintLookMaterial, out: Float32Array, o: number): boolean {
  const l = m.userData.paintLook!;
  const t = lookScratch;
  t[0] = m.color.r;
  t[1] = m.color.g;
  t[2] = m.color.b;
  t[3] = l[0];
  t[4] = l[1];
  t[5] = l[2];
  t[6] = l[3];
  t[7] = l[4];
  t[8] = l[5];
  t[9] = l[6];
  t[10] = l[7];
  t[11] = l[8] + 2 * l[9];
  t[12] = m.metalness;
  t[13] = m.roughness;
  t[14] = m.clearcoat ?? 0;
  t[15] = m.clearcoatRoughness ?? 0;
  let ch = false;
  for (let k = 0; k < PAINT_LOOK_SIZE; k++) {
    if (out[o + k] !== t[k]) {
      out[o + k] = t[k];
      ch = true;
    }
  }
  return ch;
}
/** (float32, as the buffer stores them: compared as stored) */
const lookScratch = new Float32Array(PAINT_LOOK_SIZE);

/** Give `geo` the per-instance look attributes (room for `cap` instances); returns their shared buffer. */
export function addPaintLook(geo: THREE.BufferGeometry, cap: number, old?: THREE.InstancedInterleavedBuffer): THREE.InstancedInterleavedBuffer {
  const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * PAINT_LOOK_SIZE), PAINT_LOOK_SIZE, 1);
  buf.setUsage(THREE.DynamicDrawUsage);
  if (old) (buf.array as Float32Array).set(old.array as Float32Array);
  PAINT_LOOK.forEach((name, i) => geo.setAttribute(name, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
  return buf;
}

/** Signatures whose instanced program (and shadow-depth program) the precompile built. */
const compiled = new Set<string>();
export function noteInstancedProgram(sig: string): void {
  compiled.add(sig);
}
export function instancedProgramReady(sig: string): boolean {
  return compiled.has(sig);
}
/** Tests. */
export function clearInstancedPrograms(): void {
  compiled.clear();
}

/**
 * The material a batch draws with: a view of the car's own material (Object.create: every setting and
 * uniform is read through from it, so a change to the original shows at once) that three.js keeps its
 * own program state for. Drawing the same material object both instanced (batches) and not (near cars)
 * made three.js re-derive the program parameters and cache key at every switch, several dozen times a
 * frame (CPU time and ~200 KB of garbage a frame). Same program key: the program compiled at load is
 * reused, nothing compiles.
 */
const views = new WeakMap<THREE.Material, THREE.Material>();
let viewId = 1 << 30;
export function instancedView(mt: THREE.Material): THREE.Material {
  let v = views.get(mt);
  if (!v) {
    v = Object.create(mt) as THREE.Material;
    // Own identity for three.js (material id for its caches, own dispose listeners).
    Object.defineProperty(v, 'id', { value: viewId++ });
    (v as unknown as { _listeners: unknown })._listeners = {};
    views.set(mt, v);
  }
  return v;
}

function dropInstancedView(view: THREE.Material): void {
  const mt = Object.getPrototypeOf(view) as THREE.Material;
  if (views.get(mt) === view) views.delete(mt);
  view.dispose();
}

interface Batch {
  mesh: THREE.InstancedMesh;
  cap: number;
  n: number;
  dirty: boolean;
  /** Per-instance dirt / tint for window panes (null: the slot has none). */
  gcar: THREE.InstancedBufferAttribute | null;
  /** Per-instance paint look (`PAINT_LOOK`; null: not paint). */
  look: THREE.InstancedInterleavedBuffer | null;
  geo: THREE.BufferGeometry;
  /** The template geometry it draws (`geo` itself, or what `geo` shares buffers with). */
  base: THREE.BufferGeometry;
  /** Frames since it last held an instance (empty batches are dropped after a while). */
  idle: number;
  key: string;
  /** Drawn into the shadow maps only (its instances are the casting ones of a main batch). */
  shadowOnly: boolean;
}

interface Memo {
  mt: THREE.Material;
  base: THREE.BufferGeometry;
  mask: number;
  flags: number;
  /** The main-pass batch. */
  b: Batch;
  /** The shadow-only batch (null: the part casts no shadow). */
  s: Batch | null;
}

/**
 * Frames a batch may sit empty before it goes. Most keys come back (a kind's parts, a paint colour),
 * but a dented car's paint is its own material: without this its batch would stay for good.
 */
const IDLE_DROP = 1800;

const START_CAP = 8;

/** The batch family of a material with a per-instance look (`userData.batchFamily`), else its own uuid. */
function batchFamily(mt: THREE.Material): string {
  const f = mt.userData.batchFamily;
  return typeof f === 'string' ? f : mt.uuid;
}

/** Attributes a batch geometry owns (the rest are its template's, still drawn by other meshes). */
const OWN = new Set<string>(['gcar', ...PAINT_LOOK]);

/**
 * Dispose a batch geometry that shares its template's buffers: only its own attributes go with it.
 * (Disposing it whole would delete the template's GPU buffers, whose arrays were freed on upload.)
 */
export function releaseOwnGeometry(geo: THREE.BufferGeometry): void {
  for (const name of Object.keys(geo.attributes)) if (!OWN.has(name)) geo.deleteAttribute(name);
  geo.setIndex(null);
  geo.dispose();
}
const NONE: readonly THREE.Mesh[] = [];

export class CarBatcher {
  readonly group = new THREE.Group();
  private batches = new Map<string, Batch>();
  private list: Batch[] = [];
  /** Per material: may it be batched (instanced program compiled)? Keyed with the geometry flags. */
  private ok = new WeakMap<THREE.Material, Map<number, boolean>>();
  private keyParts: string[] = ['', '', ''];
  /** Per proxy mesh: the batches it went into last time and what that depended on (no key string per frame). */
  private last = new WeakMap<THREE.Mesh, Memo>();
  /** Batched cars / meshes this frame (perf overlay). */
  cars = 0;
  meshes = 0;

  constructor() {
    // (the draw census files these under "cars batched")
    this.group.name = 'carB';
    this.group.matrixAutoUpdate = false;
    this.group.matrixWorldAutoUpdate = false;
  }

  begin(): void {
    for (const b of this.list) {
      b.n = 0;
      b.dirty = false;
    }
    this.cars = 0;
    this.meshes = 0;
  }

  /** Can every visible mesh in `meshes` (and `more`) be batched? (One car is batched whole or not at all.) */
  canBatch(meshes: readonly THREE.Mesh[], more: readonly THREE.Mesh[] = NONE): boolean {
    for (let i = 0; i < meshes.length; i++) if (meshes[i].visible && !this.materialOk(meshes[i])) return false;
    for (let i = 0; i < more.length; i++) if (more[i].visible && !this.materialOk(more[i])) return false;
    return true;
  }

  private materialOk(pm: THREE.Mesh): boolean {
    const mt = pm.material as THREE.Material;
    if (Array.isArray(pm.material)) return false;
    const hasColor = !!pm.geometry.attributes.color;
    const flags = (hasColor ? 1 : 0) + (pm.receiveShadow ? 2 : 0);
    let per = this.ok.get(mt);
    if (!per) this.ok.set(mt, (per = new Map()));
    let r = per.get(flags);
    if (r === undefined) {
      r = instancedProgramReady(instancedSignature(mt as unknown as SigMaterial, hasColor, pm.receiveShadow));
      per.set(flags, r);
    }
    return r;
  }

  /** Add one car's visible proxy meshes (`meshes`, then `more`), drawn with the car root's matrix (`elements`, column-major). */
  addCar(meshes: readonly THREE.Mesh[], elements: ArrayLike<number>, more: readonly THREE.Mesh[] = NONE): void {
    this.cars++;
    for (let i = 0; i < meshes.length; i++) this.addMesh(meshes[i], elements);
    for (let i = 0; i < more.length; i++) this.addMesh(more[i], elements);
  }

  private addMesh(pm: THREE.Mesh, elements: ArrayLike<number>): void {
    if (!pm.visible) return;
    const base = (pm.userData.lodBase as THREE.BufferGeometry | undefined) ?? pm.geometry;
    const gc = pm.userData.gcar as [number, number] | undefined;
    const mt = pm.material as THREE.Material;
    const m = this.batchFor(pm, base, !!gc, hasPaintLook(mt));
    this.put(m.b, elements, gc, mt);
    if (m.s) this.put(m.s, elements, undefined, mt);
    this.meshes++;
  }

  private put(b: Batch, elements: ArrayLike<number>, gc: [number, number] | undefined, mt: THREE.Material): void {
    const i = b.n;
    if (i >= b.cap) this.grow(b);
    const arr = b.mesh.instanceMatrix.array as Float32Array;
    const o = i * 16;
    for (let k = 0; k < 16; k++) {
      // (compared as stored: a float64 that isn't a float32 would count as a change every frame)
      const x = Math.fround(elements[k]);
      if (arr[o + k] !== x) {
        arr[o + k] = x;
        b.dirty = true;
      }
    }
    if (b.gcar && gc) {
      const ga = b.gcar.array as Float32Array;
      if (ga[i * 2] !== Math.fround(gc[0]) || ga[i * 2 + 1] !== Math.fround(gc[1])) {
        ga[i * 2] = gc[0];
        ga[i * 2 + 1] = gc[1];
        b.dirty = true;
      }
    }
    if (b.look && writePaintLook(mt as unknown as PaintLookMaterial, b.look.array as Float32Array, i * PAINT_LOOK_SIZE)) b.dirty = true;
    b.n++;
  }


  /** Set the counts and send what changed. */
  commit(): void {
    for (let j = this.list.length - 1; j >= 0; j--) {
      const b = this.list[j];
      const mesh = b.mesh;
      if (mesh.count !== b.n) {
        mesh.count = b.n;
        b.dirty = true;
      }
      mesh.visible = b.n > 0;
      if (b.dirty && b.n > 0) {
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, b.n * 16);
        mesh.instanceMatrix.needsUpdate = true;
        if (b.gcar) {
          b.gcar.clearUpdateRanges();
          b.gcar.addUpdateRange(0, b.n * 2);
          b.gcar.needsUpdate = true;
        }
        if (b.look) {
          b.look.clearUpdateRanges();
          b.look.addUpdateRange(0, b.n * PAINT_LOOK_SIZE);
          b.look.needsUpdate = true;
        }
      }
      b.idle = b.n > 0 ? 0 : b.idle + 1;
      if (b.idle > IDLE_DROP) {
        this.group.remove(mesh);
        mesh.dispose();
        if (b.geo !== b.base) releaseOwnGeometry(b.geo);
        this.batches.delete(b.key);
        this.list.splice(j, 1);
        const view = mesh.material as THREE.Material;
        if (!this.list.some((o) => o.mesh.material === view)) dropInstancedView(view);
      }
    }
  }

  /** Main-pass batches (draw calls at most) in use, for the perf overlay. */
  get size(): number {
    let n = 0;
    for (const b of this.list) if (b.n > 0 && !b.shadowOnly) n++;
    return n;
  }

  /** Shadow-only batches in use (shadow-map draw calls per cascade at most). */
  get shadowSize(): number {
    let n = 0;
    for (const b of this.list) if (b.n > 0 && b.shadowOnly) n++;
    return n;
  }

  private batchFor(pm: THREE.Mesh, base: THREE.BufferGeometry, gcar: boolean, look: boolean): Memo {
    const mt = pm.material as THREE.Material;
    const flags = (pm.castShadow ? 1 : 0) + (pm.receiveShadow ? 2 : 0) + (gcar ? 4 : 0) + (look ? 8 : 0);
    const mask = pm.layers.mask;
    const memo = this.last.get(pm);
    if (memo && memo.mt === mt && memo.base === base && memo.mask === mask && memo.flags === flags && this.batches.get(memo.b.key) === memo.b && (!memo.s || this.batches.get(memo.s.key) === memo.s)) return memo;
    const b = this.batchForKey(pm, mt, base, gcar, look);
    const s = pm.castShadow ? this.shadowBatchFor(pm, mt, base, look) : null;
    if (memo) {
      memo.mt = mt;
      memo.base = base;
      memo.mask = mask;
      memo.flags = flags;
      memo.b = b;
      memo.s = s;
      return memo;
    }
    const m: Memo = { mt, base, mask, flags, b, s };
    this.last.set(pm, m);
    return m;
  }

  /** The shadow-only batch for a casting part: same geometry and material, the cascades its layer casts into. */
  private shadowBatchFor(pm: THREE.Mesh, mt: THREE.Material, base: THREE.BufferGeometry, look: boolean): Batch {
    const m = pm.layers.mask;
    const mask = (m & 1 ? 1 << SHADOW_ONLY_LAYER : 0) | (m & ~1 ? 1 << SHADOW_ONLY_NEAR_LAYER : 0);
    const kp = this.keyParts;
    kp[0] = base.uuid;
    kp[1] = look ? batchFamily(mt) : mt.uuid;
    kp[2] = `s${mask}`;
    const key = kp.join('|');
    let b = this.batches.get(key);
    if (b) return b;
    const mesh = this.newMesh(base, instancedView(mt), START_CAP);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.layers.mask = mask;
    b = { mesh, cap: START_CAP, n: 0, dirty: true, gcar: null, look: null, geo: base, base, idle: 0, key, shadowOnly: true };
    this.batches.set(key, b);
    this.list.push(b);
    return b;
  }

  private newMesh(geo: THREE.BufferGeometry, mt: THREE.Material, cap: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mt, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.matrixWorldAutoUpdate = false;
    mesh.name = 'batch';
    this.group.add(mesh);
    return mesh;
  }

  private batchForKey(pm: THREE.Mesh, mt: THREE.Material, base: THREE.BufferGeometry, gcar: boolean, look: boolean): Batch {
    const kp = this.keyParts;
    kp[0] = base.uuid;
    // A family (a kind's paints: same program and uniforms but for what goes per instance) shares a batch.
    kp[1] = look ? batchFamily(mt) : mt.uuid;
    // (main pass only: casting and the shadow layer are the shadow batches' business)
    kp[2] = `m${pm.receiveShadow ? 1 : 0}${gcar ? 1 : 0}${look ? 1 : 0}`;
    const key = kp.join('|');
    let b = this.batches.get(key);
    if (b) return b;
    let geo = base;
    let gattr: THREE.InstancedBufferAttribute | null = null;
    let lattr: THREE.InstancedInterleavedBuffer | null = null;
    if (gcar || look) {
      // The template's buffers (already on the GPU) plus this batch's own per-instance ones.
      geo = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(base.attributes)) if (name !== 'gcar') geo.setAttribute(name, a);
      if (base.index) geo.setIndex(base.index);
      geo.boundingSphere = base.boundingSphere;
      // (a far copy draws only its big parts: a prefix of the same buffers)
      geo.setDrawRange(base.drawRange.start, base.drawRange.count);
    }
    if (gcar) {
      // An instanced gcar in place of the constant one.
      gattr = new THREE.InstancedBufferAttribute(new Float32Array(START_CAP * 2), 2);
      gattr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('gcar', gattr);
    }
    if (look) lattr = addPaintLook(geo, START_CAP);
    const mesh = this.newMesh(geo, instancedView(mt), START_CAP);
    mesh.castShadow = false;
    mesh.receiveShadow = pm.receiveShadow;
    // (layer 0: the main camera's; the near-shadow layer only says which cascades a part casts into)
    mesh.layers.mask = 1;
    b = { mesh, cap: START_CAP, n: 0, dirty: true, gcar: gattr, look: lattr, geo, base, idle: 0, key, shadowOnly: false };
    this.batches.set(key, b);
    this.list.push(b);
    return b;
  }

  /** Double a batch's room: a new instance buffer (the old one is released with its mesh). */
  private grow(b: Batch): void {
    const cap = b.cap * 2;
    const old = b.mesh;
    const im = new THREE.InstancedBufferAttribute(new Float32Array(cap * 16), 16);
    (im.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
    im.setUsage(THREE.DynamicDrawUsage);
    if (b.gcar) {
      const g = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2);
      (g.array as Float32Array).set(b.gcar.array as Float32Array);
      g.setUsage(THREE.DynamicDrawUsage);
      b.geo.setAttribute('gcar', g);
      b.gcar = g;
    }
    if (b.look) b.look = addPaintLook(b.geo, cap, b.look);
    // A fresh InstancedMesh (its old instance buffer goes with the dispose event); same geometry and material.
    const mesh = new THREE.InstancedMesh(b.geo, old.material, cap);
    mesh.instanceMatrix = im;
    mesh.count = b.n;
    mesh.frustumCulled = false;
    mesh.castShadow = old.castShadow;
    mesh.receiveShadow = old.receiveShadow;
    mesh.layers.mask = old.layers.mask;
    mesh.matrixAutoUpdate = false;
    mesh.matrixWorldAutoUpdate = false;
    mesh.name = 'batch';
    this.group.remove(old);
    old.dispose();
    this.group.add(mesh);
    b.mesh = mesh;
    b.cap = cap;
    b.dirty = true;
  }
}
