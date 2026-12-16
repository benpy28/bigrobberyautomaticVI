/**
 * Ultra: level of detail for the detailed car models (renderer-only).
 *
 * A detailed car is ~90 meshes (body panels, glass, lamps, mirrors, handles, plates, interior,
 * spoked wheels...): ~90 draw calls per car per pass, and dozens of cars are in view downtown, so
 * the cars alone were thousands of draw calls a frame — the main-thread cost on fast GPUs.
 *
 * Past `MID` metres a car is drawn from a merged copy of its own model instead (built once per vehicle
 * kind and shared): the paint, glass, lamps and anything with its own shader keep their material, one
 * mesh per material; every other plain part (trim, chrome, rubber, the interior...) is baked into two
 * meshes with its material's colour per vertex, one matt and one metallic (~8-12 draws a car). The
 * look is the same model (same geometry, same materials, this car's paint), just frozen: the wheels
 * stop turning and steering (invisible at that distance), dents and bullet holes aren't shown.
 * Brake lights, sirens, underglow and whatever the renderer animates per car stay the real meshes.
 * Past `FAR` the merged copy stops casting shadows (a few texels in the far cascade) and parts
 * smaller than ~20 cm are left out.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { VehicleModel } from './vehicleModel';
import { darkLampMaterial, isLampMesh } from './carLamps';
import { prof } from './frameProfiler';
import { NEAR_SHADOW_LAYER } from './cityShadow';
import { farGeometry } from './vehicleHD';
import { addPaintLook, hasPaintLook, instancedSignature, writePaintLook, type PaintLookMaterial, type SigMaterial } from './carBatch';
import { bakePart, CAR_GLOW, CAR_PLAIN, glowColor, plainLook, type PlainLook } from './carPlain';

export const LOD_MID = 38;
export const LOD_FAR = 95;
/**
 * Where an untouched parked car goes to the merged copy. It was 16 m, but side by side the merged copy
 * still shows at 16-20 m (the side glass reads lighter, the pillar edges dashed), so it's back at the
 * moving cars' distance; a parked car's copy still casts near shadows only and has its lamps merged.
 */
export const LOD_MID_PARKED = LOD_MID;

/**
 * The shared materials of the baked parts (carPlain.ts): every plain part in one (colour, roughness,
 * metalness, clear coat and glow per vertex), every lamp emitter in another. One program each.
 */
export const LOD_MATERIALS: THREE.Material[] = [CAR_PLAIN, CAR_GLOW];
/** Is there a near shadow cascade (Ultra's CityShadow)? Without one a parked car's copy casts like any other. */
let nearCascade = true;
export function setLodNearCascade(on: boolean): void {
  nearCascade = on;
}
/** Hysteresis (m) so a car on the boundary doesn't flip every frame. */
const HYST = 8;

interface Slot {
  geo: THREE.BufferGeometry;
  /** Vertices (kept: the arrays are freed on upload). */
  count: number;
  /**
   * Window panes: the glass shader reads each car's dirt and tint from a constant `gcar` attribute
   * (vehicleHD.ts glassFor), so each car gets a copy sharing every buffer but that one.
   */
  gcar: boolean;
  variants?: Map<string, THREE.BufferGeometry>;
  /** Index (in traversal order of the model's meshes) of a mesh that supplies this slot's material. */
  src: number;
  /** A shared material instead (baked plain parts). */
  shared?: THREE.Material;
  cast: boolean;
  /**
   * The far level's geometry: the same buffers drawn only up to the end of the big parts (small ones are
   * merged after them and left out far away). `geo` itself if the slot has no small parts; null if it
   * has nothing else (hidden far away).
   */
  far: THREE.BufferGeometry | null;
  /** The material of the model the template was merged from (stand-ins, `standIn`). */
  mat: THREE.Material;
  /** That material is the car's paint (a stand-in takes it in its own car's colour). */
  paint: boolean;
}
interface LampSlot {
  geo: THREE.BufferGeometry;
  /** The dark look (head, tail and reversing lamps of an empty car). */
  material: THREE.Material;
  /** Traversal indices of the live lamp meshes it stands in for. */
  idx: number[];
  /** As the live lamps (part of the program key: a mismatch would compile a variant in play). */
  receive: boolean;
}
interface Template {
  meshCount: number;
  /** Per traversal index: which slot the mesh went into (-1: kept as the live mesh). */
  slotOf: Int16Array;
  slots: Slot[];
  /** The lamps merged in their dark look: used instead of the live lamps on an untouched parked car. */
  lamps: LampSlot[];
}

export interface LodState {
  level: number;
  proxy: THREE.Group | null;
  proxyMeshes: THREE.Mesh[];
  /** Live meshes hidden while the proxy shows. */
  hidden: THREE.Object3D[];
  meshes: THREE.Mesh[];
  burnt: boolean;
  /** An untouched parked car: the proxy casts into the near shadow cascade only, its lamps are merged. */
  nearShadow: boolean;
  /** The merged dark lamps (shown with the proxy on a parked car). */
  lampMeshes: THREE.Mesh[];
  /** This model can't use a proxy: always full detail. */
  failed: boolean;
  /** Small per-car extras (cabin clutter): left out at the far level, like the template's small parts. */
  extras: THREE.Mesh[] | null;
}

const templates = new Map<string, Template | null>();
/** One template per kind for stand-ins (the first merged). */
const byKind = new Map<string, Template>();
/** At most one template is merged per frame (each is a few ms); others wait a frame at their level. */
let builtThisFrame = false;
/** Call once per frame before applyLod. */
export function lodFrame(): void {
  builtThisFrame = false;
}
/** Has a merge (far template or near copy, carNear.ts) already run this frame? Marks one if not and `claim`. */
export function mergeBudgetUsed(claim = false): boolean {
  if (builtThisFrame) return true;
  if (claim) builtThisFrame = true;
  return false;
}

function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    // Bullet holes come and go: not part of the model's structure.
    // (Indicator / reversing overlays from carLamps.ts are added later too.)
    // Per-car extras (roof bars, spoilers, cabin clutter) stay live meshes: the template must not depend
    // on them, or each combination built (and merged) a template of its own the first time it drove past.
    // A door's pieces and its opening (doorRig.ts) are made the first time it opens: never merged.
    if ((o as THREE.Mesh).isMesh && !o.userData.base?.hole && !o.userData.lampOverlay && !o.userData.perCar && !o.userData.door && o.name !== 'lod-part') out.push(o as THREE.Mesh);
  });
  return out;
}

/** Meshes the renderer changes per car per frame (or that must stay live): never merged. */
export function liveSet(m: VehicleModel): Set<THREE.Object3D> {
  const live = new Set<THREE.Object3D>([...m.brake, ...m.sirenRed, ...m.sirenBlue]);
  if (m.underglow) live.add(m.underglow);
  const addTree = (o: THREE.Object3D | null | undefined) => o?.traverse((c) => live.add(c));
  for (const oc of m.occupants) addTree(oc.group);
  addTree(m.rider);
  addTree(m.turret);
  // Head and reversing lamps switch on and off (carLamps.ts). Instanced parts (the tank's track links,
  // which creep round as it moves) stay live too: merged, a loop of ~90 links became one link.
  m.body.traverse((c) => {
    if (isLampMesh(c) || (c as THREE.InstancedMesh).isInstancedMesh) live.add(c);
  });
  return live;
}

function key(spec: { kind: string }, n: number): string {
  return `${spec.kind}:${n}`;
}

/** Build (once per kind) the merged geometry for a freshly built model. */
export function prepareTemplate(spec: { kind: string }, m: VehicleModel): Template | null {
  const meshes = meshesOf(m.root);
  const k = key(spec, meshes.length);
  if (templates.has(k)) return templates.get(k)!;
  let t: Template | null = null;
  const t0 = performance.now();
  try {
    t = buildTemplate(m, meshes);
  } catch (err) {
    console.warn('vehicle LOD', spec.kind, err);
  }
  templates.set(k, t);
  if (t && !byKind.has(spec.kind)) byKind.set(spec.kind, t);
  builtThisFrame = true;
  prof.note(`car LOD merge ${spec.kind} ${(performance.now() - t0).toFixed(0)} ms`);
  return t;
}

function buildTemplate(m: VehicleModel, meshes: THREE.Mesh[]): Template | null {
  const live = liveSet(m);
  m.root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(m.root.matrixWorld).invert();
  const rel = new THREE.Matrix4();
  // Group by material (+ attribute layout); small parts go after the big ones (the far level draws less of it).
  const groups = new Map<string, { geos: THREE.BufferGeometry[]; small: THREE.BufferGeometry[]; src: number; cast: boolean; shared?: THREE.Material; mat: THREE.Material; paint: boolean }>();
  const paint = new Set<THREE.Object3D>(m.paint);
  // The car's own colour (its paint, and on High anything else made in it, like the buggy's roll cage)
  // is per car: never baked with the template car's colour.
  const paintMats = new Set<THREE.Material>(m.paint.map((p) => p.material as THREE.Material));
  const perCar = (mesh: THREE.Object3D, mt: THREE.Material) =>
    paint.has(mesh) || paintMats.has(mt) || ((mt as THREE.MeshStandardMaterial).color?.getHex() === m.color && (mt as THREE.MeshStandardMaterial).isMeshStandardMaterial === true);
  const slotOf = new Int16Array(meshes.length).fill(-1);
  const groupIdx = new Map<string, number>();
  const order: string[] = [];
  meshes.forEach((mesh, i) => {
    if (live.has(mesh) || !mesh.visible || Array.isArray(mesh.material)) return;
    let p: THREE.Object3D | null = mesh;
    while (p && p !== m.root) {
      if (!p.visible) return;
      p = p.parent;
    }
    // Wheels have a coarser stand-in for the merged copy (vehicleHD.ts: same outline, far fewer triangles).
    // (a body mesh a door is cut from: its whole geometry, doors shut)
    const g = farGeometry(mesh.geometry) ?? (mesh.userData.doorFull as THREE.BufferGeometry | undefined) ?? mesh.geometry;
    if (!g.attributes.position || g.morphAttributes.position) return;
    const mt = mesh.material as THREE.Material;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const s = mesh.getWorldScale(new THREE.Vector3());
    const small = (g.boundingSphere?.radius ?? 1) * Math.max(s.x, s.y, s.z) < 0.2;
    // Plain parts (any stock opaque look) bake into the shared plain material, lamp emitters into the glow.
    const look = plainLook(mt, perCar(mesh, mt));
    const glowC = look ? null : glowColor(mt);
    const shared = look ? CAR_PLAIN : glowC ? CAR_GLOW : null;
    const layout = shared ? 'baked' : Object.keys(g.attributes).sort().map((n) => `${n}${g.attributes[n].itemSize}`).join(',') + (g.index ? 'i' : 'n');
    const gk = `${shared ? shared.uuid : mt.uuid}|${layout}`;
    let grp = groups.get(gk);
    if (!grp) {
      grp = { geos: [], small: [], src: i, cast: false, shared: shared ?? undefined, mat: mt, paint: perCar(mesh, mt) };
      groups.set(gk, grp);
      groupIdx.set(gk, order.length);
      order.push(gk);
    }
    rel.multiplyMatrices(rootInv, mesh.matrixWorld);
    const c = look ? bakePart(g, look.color, look) : glowC ? bakePart(g, glowC, null) : g.clone();
    c.applyMatrix4(rel);
    // A mirrored transform flips the winding: keep faces facing out.
    if (rel.determinant() < 0) flipWinding(c);
    (small ? grp.small : grp.geos).push(c);
    grp.cast ||= mesh.castShadow;
    slotOf[i] = groupIdx.get(gk)!;
  });
  if (!order.length) return null;
  // The switched lamps, merged per dark look: an empty parked car's lamps never change.
  const lampGroups = new Map<string, { material: THREE.Material; receive: boolean; geos: THREE.BufferGeometry[]; idx: number[] }>();
  meshes.forEach((mesh, i) => {
    if (!live.has(mesh) || !mesh.visible || Array.isArray(mesh.material)) return;
    for (let p = mesh.parent; p && p !== m.root; p = p.parent) if (!p.visible) return;
    const dm = darkLampMaterial(m, mesh);
    const g = mesh.geometry;
    if (!dm || !g.attributes.position || g.morphAttributes.position) return;
    // Every dark look that is a plain material goes into one mesh (the plain material, look per vertex).
    const look: PlainLook | null = plainLook(dm);
    const lk = `${look ? 'plain' : dm.uuid}|${mesh.receiveShadow}`;
    let grp = lampGroups.get(lk);
    if (!grp) lampGroups.set(lk, (grp = { material: look ? CAR_PLAIN : dm, receive: mesh.receiveShadow, geos: [], idx: [] }));
    rel.multiplyMatrices(rootInv, mesh.matrixWorld);
    // Unindexed, the look baked per vertex (or position and normal only): lamps of different shapes merge.
    const c = bakePart(g, look ? look.color : WHITE, look);
    if (!look) c.deleteAttribute('color');
    c.applyMatrix4(rel);
    if (rel.determinant() < 0) flipWinding(c);
    grp.geos.push(c);
    grp.idx.push(i);
  });
  const lamps: LampSlot[] = [];
  for (const grp of lampGroups.values()) {
    const geo = grp.geos.length === 1 ? grp.geos[0] : mergeGeometries(grp.geos, false);
    if (!geo) continue;
    if (geo !== grp.geos[0]) for (const g of grp.geos) g.dispose();
    geo.computeBoundingSphere();
    lamps.push({ geo, material: grp.material, idx: grp.idx, receive: grp.receive });
  }
  const slots: Slot[] = [];
  for (const gk of order) {
    const grp = groups.get(gk)!;
    const parts = [...grp.geos, ...grp.small];
    // Where the big parts end (indices if indexed, else vertices): the far level draws that much.
    let bigEnd = 0;
    for (const g of grp.geos) bigEnd += g.index ? g.index.count : g.attributes.position.count;
    const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
    if (!merged) return null;
    if (merged !== parts[0]) for (const g of parts) g.dispose();
    merged.computeBoundingSphere();
    let far: THREE.BufferGeometry | null = merged;
    if (!grp.geos.length) far = null;
    else if (grp.small.length) far = prefixOf(merged, bigEnd);
    // Nothing reads the merged arrays again once they're on the GPU: free the JS copy.
    for (const a of [...Object.values(merged.attributes), merged.index]) {
      if (!a || (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) continue;
      (a as THREE.BufferAttribute).onUpload(freeArray);
    }
    slots.push({ geo: merged, far, count: merged.attributes.position.count, gcar: !!merged.attributes.gcar, src: grp.src, cast: grp.cast, shared: grp.shared, mat: grp.mat, paint: grp.paint });
  }
  return { meshCount: meshes.length, slotOf, slots, lamps };
}

/** The same buffers as `g`, drawn up to `end` (indices or vertices). */
function prefixOf(g: THREE.BufferGeometry, end: number): THREE.BufferGeometry {
  const p = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) p.setAttribute(name, a);
  if (g.index) p.setIndex(g.index);
  p.setDrawRange(0, end);
  p.boundingSphere = g.boundingSphere;
  return p;
}

/**
 * Upload callback: drop the JS copy of an attribute (a module-level function on purpose: a closure made
 * inside buildTemplate kept its whole scope alive, every per-part clone included: ~280 MB on Ultra).
 */
export function freeArray(this: THREE.BufferAttribute): void {
  const Ctor = this.array.constructor as new (n: number) => THREE.TypedArray;
  (this as { array: THREE.TypedArray }).array = new Ctor(0);
}

const WHITE = new THREE.Color(1, 1, 1);

/** Reverse every triangle (indexed: swap two indices; otherwise swap two vertices' data). */
export function flipWinding(g: THREE.BufferGeometry): void {
  if (g.index) {
    const ix = g.index.array;
    for (let j = 0; j + 2 < ix.length; j += 3) {
      const tmp = ix[j + 1];
      ix[j + 1] = ix[j + 2];
      ix[j + 2] = tmp;
    }
    return;
  }
  for (const name of Object.keys(g.attributes)) {
    const a = g.attributes[name] as THREE.BufferAttribute;
    const n = a.itemSize;
    const arr = a.array;
    for (let v = 0; v + 2 < a.count; v += 3) {
      for (let c = 0; c < n; c++) {
        const i1 = (v + 1) * n + c;
        const i2 = (v + 2) * n + c;
        const tmp = arr[i1];
        arr[i1] = arr[i2];
        arr[i2] = tmp;
      }
    }
  }
}

export function newLodState(): LodState {
  return { level: 0, proxy: null, proxyMeshes: [], lampMeshes: [], hidden: [], meshes: [], burnt: false, nearShadow: false, failed: false, extras: null };
}

/** Which level a car at `dist` metres should be drawn at (`parked`: an untouched parked car). */
export function lodLevel(cur: number, dist: number, parked = false): number {
  const m0 = parked ? LOD_MID_PARKED : LOD_MID;
  const mid = cur >= 1 ? m0 - (parked ? 3 : HYST) : m0;
  const far = cur >= 2 ? LOD_FAR - HYST : LOD_FAR;
  return dist > far ? 2 : dist > mid ? 1 : 0;
}

/**
 * Switch a car's level. Returns false (and stays at full detail) if this model can't use a proxy
 * (its structure differs from its kind's template).
 */
export function applyLod(spec: { kind: string }, m: VehicleModel, st: LodState, level: number, burnt: boolean, nearShadow = false): boolean {
  if (level === st.level && burnt === st.burnt && nearShadow === st.nearShadow) return true;
  if (!st.meshes.length) st.meshes = meshesOf(m.root);
  const k = key(spec, st.meshes.length);
  // A model variant not seen before: merge it now unless another merge already ran this frame.
  if (!templates.has(k) && builtThisFrame) return true;
  const t = templates.get(k) ?? prepareTemplate(spec, m);
  if (!t || t.meshCount !== st.meshes.length) {
    st.level = 0;
    st.failed = true;
    return false;
  }
  // Back to full detail.
  for (const o of st.hidden) o.visible = true;
  st.hidden.length = 0;
  if (st.proxy) st.proxy.visible = false;
  st.level = level;
  st.burnt = burnt;
  st.nearShadow = nearShadow;
  if (level === 0) return true;
  if (!st.proxy) {
    st.proxy = new THREE.Group();
    st.proxy.name = 'lod';
    for (const s of t.slots) {
      const pm = new THREE.Mesh(slotGeometry(s, st.meshes[s.src], false), s.shared ?? st.meshes[s.src].material);
      pm.name = 'lod-part';
      // (carBatch.ts: the shared geometry these instances draw, and this car's pane dirt / tint)
      pm.userData.lodBase = s.geo;
      if (s.gcar) pm.userData.gcar = gcarOf(st.meshes[s.src]);
      pm.receiveShadow = true;
      pm.matrixAutoUpdate = false;
      st.proxy.add(pm);
      st.proxyMeshes.push(pm);
    }
    for (const l of t.lamps) {
      const lm = new THREE.Mesh(l.geo, l.material);
      lm.name = 'lod-part';
      lm.userData.lodBase = l.geo;
      lm.receiveShadow = l.receive;
      lm.matrixAutoUpdate = false;
      st.proxy.add(lm);
      st.lampMeshes.push(lm);
    }
    m.root.add(st.proxy);
  }
  // This car's own materials (its paint, burnt or not, cracked glass...).
  t.slots.forEach((s, i) => {
    const pm = st.proxyMeshes[i];
    pm.material = s.shared ?? st.meshes[s.src].material;
    pm.castShadow = s.cast && level === 1;
    // A parked car's copy casts into the near cascade only (past ~60 m its shadow is a few texels under it).
    pm.layers.set(nearShadow && nearCascade ? NEAR_SHADOW_LAYER : 0);
    // Far away: the big parts only (the same buffers, a shorter draw).
    const far = level === 2 && s.far !== s.geo;
    pm.visible = !(level === 2 && !s.far);
    if (pm.visible) {
      const base = far ? s.far! : s.geo;
      if (pm.userData.lodBase !== base) {
        pm.geometry = slotGeometry(s, st.meshes[s.src], far);
        pm.userData.lodBase = base;
      }
    }
  });
  st.proxy.visible = true;
  // Hide the merged parts of the live model (a mesh with a slot is in the proxy).
  st.meshes.forEach((mesh, i) => {
    if (t.slotOf[i] >= 0 && mesh.visible) {
      mesh.visible = false;
      st.hidden.push(mesh);
    }
  });
  // An untouched parked car: its lamps (dark) are merged too, one mesh per look instead of one per lamp.
  t.lamps.forEach((l, j) => {
    const lm = st.lampMeshes[j];
    lm.visible = nearShadow;
    if (!nearShadow) return;
    for (const i of l.idx) {
      const mesh = st.meshes[i];
      if (mesh.visible) (mesh.visible = false), st.hidden.push(mesh);
    }
  });
  // Far: the people in the seats can't be seen through the glass any more.
  if (level === 2) {
    for (const oc of m.occupants) {
      for (const c of oc.group.children) if (c.visible) (c.visible = false), st.hidden.push(c);
    }
    if (!st.extras) {
      st.extras = [];
      m.body.traverse((o) => {
        const g = (o as THREE.Mesh).geometry;
        if (!(o as THREE.Mesh).isMesh || !o.userData.perCar) return;
        if (!g.boundingSphere) g.computeBoundingSphere();
        const s = o.getWorldScale(new THREE.Vector3());
        if ((g.boundingSphere?.radius ?? 1) * Math.max(s.x, s.y, s.z) < 0.2) st.extras!.push(o as THREE.Mesh);
      });
    }
    for (const c of st.extras) if (c.visible) (c.visible = false), st.hidden.push(c);
  }
  // Bullet holes (added later, not in the template) go with the detail.
  const holes = (m.body.userData.holes as THREE.Mesh[] | undefined) ?? [];
  for (const h of holes) if (h.visible) (h.visible = false), st.hidden.push(h);
  return true;
}

/** A pane mesh's constant dirt and tint (`gcar`, the same on every vertex). */
export function gcarOf(src: THREE.Mesh): [number, number] {
  const own = src.geometry.attributes.gcar as THREE.BufferAttribute | undefined;
  return own && own.array.length ? [own.array[0], own.array[1]] : [0, 0];
}

/** The slot's merged geometry for this car (`far`: its far level): window panes with the car's own dirt and tint (`gcar`). */
function slotGeometry(s: Slot, src: THREE.Mesh, far: boolean): THREE.BufferGeometry {
  const prefix = far && s.far && s.far !== s.geo ? s.far : null;
  if (!s.gcar) return prefix ?? s.geo;
  const [dirt, tint] = gcarOf(src);
  const key = `${dirt}|${tint}`;
  s.variants ??= new Map();
  let g = s.variants.get(key);
  if (!g) {
    g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(s.geo.attributes)) if (name !== 'gcar') g.setAttribute(name, a);
    if (s.geo.index) g.setIndex(s.geo.index);
    const arr = new Float32Array(s.count * 2);
    for (let i = 0; i < s.count; i++) {
      arr[i * 2] = dirt;
      arr[i * 2 + 1] = tint;
    }
    g.setAttribute('gcar', new THREE.BufferAttribute(arr, 2));
    g.boundingSphere = s.geo.boundingSphere;
    s.variants.set(key, g);
  }
  if (!prefix) return g;
  // the far level: the same buffers (this car's panes included), a shorter draw
  const fk = `${key}|far`;
  let f = s.variants.get(fk);
  if (!f) {
    f = prefixOf(g, prefix.drawRange.count);
    s.variants.set(fk, f);
  }
  return f;
}

/** Time (ms) per frame for building the models of cars that just appeared. */
export const BUILD_BUDGET_MS = 3;
/**
 * Within this distance (m) a new car in view with nothing to show in its place (no stand-in: High's
 * models, or a kind not merged yet) is built at once, budget or not.
 */
export const BUILD_NOW_DIST = 45;

/**
 * Build a new car's model this frame? Candidates come in `buildOrder` (in view first, nearest first).
 * The player's car always; ones beyond the draw distance wait until they come into range; a near car
 * in view with no stand-in at once (it would be missing from the picture); the rest while the frame's
 * budget lasts, and always at least one a frame (`built`: models built so far this frame) so the
 * queue keeps moving. A car in view that has to wait is drawn as its stand-in meanwhile (`standIn`):
 * the merged far copy of its kind in its own colour, which costs a fraction of a model. Forcing every
 * near car into one frame was the hitch driving into a new area (a dozen parked cars at once).
 */
export function admitBuild(spentMs: number, dist: number, drawDist: number, must: boolean, seen = true, built = 1, standIn = false): boolean {
  if (must) return true;
  if (dist > drawDist) return false;
  if (dist < BUILD_NOW_DIST && seen && !standIn) return true;
  if (built === 0) return true;
  return spentMs < BUILD_BUDGET_MS;
}

/** Build queue order: cars in view first, then nearest first. */
export function buildOrder(a: { seen: boolean; d: number }, b: { seen: boolean; d: number }): number {
  if (a.seen !== b.seen) return a.seen ? -1 : 1;
  return a.d - b.d;
}

/** Paint copies in another car's colour, shared by the stand-ins showing it (same program: a clone). */
const standInPaint = new Map<string, { m: THREE.Material; n: number }>();

/** Can a car of this kind be shown as a stand-in (its merged template is ready)? */
export function hasStandIn(kind: string): boolean {
  return byKind.has(kind);
}

/**
 * A stand-in for a car whose model isn't built yet: the merged copy of its kind (the far-detail
 * level, ~10 meshes sharing the template's geometry) with the paint in this car's colour, the rest
 * in the materials of the car it was merged from, lamps dark. Null if the kind has no template.
 * Free it with `releaseStandIn`.
 */
export function buildStandIn(kind: string, color: number): THREE.Group | null {
  const t = byKind.get(kind);
  if (!t) return null;
  const g = new THREE.Group();
  g.name = 'car-standin';
  for (const s of t.slots) {
    const pm = new THREE.Mesh(s.geo, s.shared ?? (s.paint ? paintIn(s.mat, color) : s.mat));
    pm.castShadow = s.cast;
    pm.receiveShadow = true;
    pm.matrixAutoUpdate = false;
    g.add(pm);
  }
  for (const l of t.lamps) {
    const lm = new THREE.Mesh(l.geo, l.material);
    lm.receiveShadow = l.receive;
    lm.matrixAutoUpdate = false;
    g.add(lm);
  }
  return g;
}

function paintIn(base: THREE.Material, color: number): THREE.Material {
  const bm = base as THREE.MeshStandardMaterial;
  if (!bm.color || bm.color.getHex() === color) return base;
  const key = `${base.uuid}|${color}`;
  let e = standInPaint.get(key);
  if (!e) {
    const m = base.clone() as THREE.MeshStandardMaterial;
    // (clone() leaves the shader hooks behind: the same ones keep the same program)
    m.onBeforeCompile = base.onBeforeCompile;
    m.customProgramCacheKey = base.customProgramCacheKey;
    m.color.setHex(color);
    m.userData.standIn = key;
    e = { m, n: 0 };
    standInPaint.set(key, e);
  }
  e.n++;
  return e.m;
}

/** Done with a stand-in: its paint copy goes once no other stand-in shows it. */
export function releaseStandIn(g: THREE.Group): void {
  for (const c of g.children) {
    const key = ((c as THREE.Mesh).material as THREE.Material).userData.standIn as string | undefined;
    if (!key) continue;
    const e = standInPaint.get(key);
    if (e && --e.n <= 0) {
      standInPaint.delete(key);
      e.m.dispose();
    }
  }
  g.removeFromParent();
}

/** Paint copies held by stand-ins (tests). */
export function standInPaints(): number {
  return standInPaint.size;
}

const kindOf = (key: string): string => key.slice(0, key.lastIndexOf(':'));

/**
 * Free the merged templates of a kind no car uses any more (phone budget, budget.ts: rebuilt if one
 * comes back). Their arrays were dropped on upload, so the geometry can't be drawn again: the entries
 * go, and the next car of the kind merges a new template.
 */
export function releaseLodKind(kind: string): void {
  byKind.delete(kind);
  for (const [k, t] of templates) {
    if (kindOf(k) !== kind) continue;
    templates.delete(k);
    if (!t) continue;
    for (const s of t.slots) {
      for (const g of s.variants?.values() ?? []) g.dispose();
      if (s.far && s.far !== s.geo) s.far.dispose();
      s.geo.dispose();
    }
    for (const l of t.lamps) l.geo.dispose();
  }
}

/** Number of kinds with a merged template (for the perf overlay). */
export function lodTemplates(): number {
  return templates.size;
}

/**
 * Ultra (carBatch.ts): one instanced probe per program the batched far copies can use — every
 * template slot's and merged lamp's material, and the looks a slot can take on later (`looks`: burnt
 * and dented paint, cracked glass) — for the precompile, which compiles them (shadow depth included)
 * and records their signatures so only those are batched in play.
 * `unbatched(kind)`: kinds left out (their own materials get no instanced program; far away they are
 * drawn the old way, a merged copy of their own): rare sights whose materials no other kind shares
 * (boats, the tank, the cable car), not worth a lit program each to compile behind the loading screen.
 */
export function lodInstancedProbes(looks: THREE.Material[], unbatched: (kind: string) => boolean = () => false): THREE.InstancedMesh[] {
  const out: THREE.InstancedMesh[] = [];
  const seen = new Set<string>();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, receive: boolean, gcar: boolean) => {
    const sig = instancedSignature(mat as unknown as SigMaterial, !!geo.attributes.color, receive);
    if (seen.has(sig)) return;
    seen.add(sig);
    let g = geo;
    const look = hasPaintLook(mat);
    if (gcar || look) {
      // (laid out as the batch draws it: carBatch.ts)
      g = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(geo.attributes)) if (name !== 'gcar') g.setAttribute(name, a);
      if (geo.index) g.setIndex(geo.index);
      if (gcar) g.setAttribute('gcar', new THREE.InstancedBufferAttribute(new Float32Array(2), 2));
      if (look) writePaintLook(mat as unknown as PaintLookMaterial, addPaintLook(g, 1).array as Float32Array, 0);
      g.boundingSphere = geo.boundingSphere;
    }
    const im = new THREE.InstancedMesh(g, mat, 1);
    im.castShadow = true;
    im.receiveShadow = receive;
    im.userData.instSig = sig;
    im.name = 'batch-probe';
    out.push(im);
  };
  for (const [k, t] of templates) {
    // (a car is batched whole or not at all: carBatch.canBatch)
    if (!t || unbatched(kindOf(k))) continue;
    for (const s of t.slots) {
      add(s.geo, s.shared ?? s.mat, true, s.gcar);
      if (s.paint || s.gcar) for (const l of looks) add(s.geo, l, true, s.gcar);
    }
    for (const l of t.lamps) add(l.geo, l.material, l.receive, false);
  }
  return out;
}

/**
 * One mesh per merged template slot, for the renderer's warm-up frame: drawing them once uploads the
 * merged geometry, and the upload frees its JS arrays (see buildTemplate). Templates prepared ahead
 * of time for every kind would otherwise keep several hundred MB of arrays on the JS heap until a car
 * of that kind first drove past at a distance (and for most kinds, never).
 */
export function lodTemplateMeshes(kind?: string): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (const [k, t] of templates) {
    if (!t || (kind !== undefined && kindOf(k) !== kind)) continue;
    for (const s of t.slots) {
      const mesh = new THREE.Mesh(s.geo, s.shared ?? CAR_PLAIN);
      mesh.castShadow = s.cast;
      out.push(mesh);
    }
  }
  return out;
}
