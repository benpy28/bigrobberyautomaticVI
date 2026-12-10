/**
 * Near cars in fewer draws (renderer-only): an untouched car within LOD_MID is drawn from merged copies of
 * its own parts instead of its ~50-100 meshes, at full detail.
 *
 * A car model is cut into rigid "pivots": the body, each spinning wheel (a wheel group's children), a
 * front wheel's steering group, the tank's turret and gun. Every part under a pivot that doesn't move or
 * change on its own is merged in that pivot's space, one mesh per material slot, and the merged mesh hangs
 * off the pivot, so pitch, roll, lean, wheel spin, steering and the turret all still move it:
 * - plain parts (trim, chrome, rubber, interior, lenses...) bake into the shared CAR_PLAIN material
 *   (carPlain.ts: colour, roughness, metalness, clear coat and glow per vertex), unlit glows into CAR_GLOW,
 * - the paint, glass and anything textured or with its own shader keep the car's own material (one mesh
 *   per material: the paint copy, dented or burnt, the window panes with this car's dirt and tint),
 * - the switched lamps (head, tail / brake, reversing; carLamps.ts) merge per lamp role, and each frame the
 *   merged lamp takes the look carLamps gave its lamps (all of a role look the same on an undamaged car).
 * Unlike the far copies (vehicleLod.ts) nothing is frozen or left out: same geometry, same materials (or
 * the same look per vertex), same shadow casting (parts that cast and parts that don't go in separate
 * meshes). Occupants, riders, light bars, underglow, indicator overlays, the per-car extras (roof bars,
 * clutter) and the tank's track links stay live meshes.
 *
 * Only an untouched car uses it (`nearWanted` in the renderer: no damage of any kind, no holes or dents,
 * not burnt, doors shut): damage moves and swaps parts (carDamage.ts), doors open (doorRig.ts) and lamps go
 * out one by one, so the moment anything happens the car is back to its own meshes (`nearOff`: they were
 * only hidden). A merge is keyed by what went into it (geometry, look, placement of every part, hashed),
 * so every car of a kind with the same parts (rim design, plastics, dust level...) shares it. One car's
 * merges are built at a time, a slice a frame (`nearBuild`, `mergeBudgetUsed`, shared with the far
 * templates); unused shared copies are dropped past a budget.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { VehicleModel } from './vehicleModel';
import { darkLampMaterial } from './carLamps';
import { bakePartIndexed, CAR_GLOW, CAR_PLAIN, glowColor, plainLook, type PlainLook } from './carPlain';
import { flipWinding, freeArray, gcarOf, mergeBudgetUsed } from './vehicleLod';
import { prof } from './frameProfiler';

/** A pivot's mergeable parts, as found on one car (traversal order). */
interface Member {
  mesh: THREE.Mesh;
  /** What it is in the merge: 'P'n paint role, 'O'n own material role, 'B' baked plain, 'G' glow, 'L' lamp. */
  kind: 'P' | 'O' | 'B' | 'G' | 'L';
  role: number;
  look: PlainLook | null;
  glow: THREE.Color | null;
  /** Lamp role: its dark look (carLamps.ts darkLampMaterial). */
  lampRole: THREE.Material | null;
  geo: THREE.BufferGeometry;
  /** Pivot-space matrix. */
  rel: THREE.Matrix4;
}

interface NearSlot {
  geo: THREE.BufferGeometry;
  count: number;
  /** Member index whose material it draws with (null: the shared material). */
  src: number;
  shared: THREE.Material | null;
  cast: boolean;
  receive: boolean;
  /** Window panes: this car's dirt and tint per vertex (`gcar`), copies sharing every other buffer. */
  gcar: boolean;
  variants?: Map<string, THREE.BufferGeometry>;
  /** Member indices merged into it. */
  idx: number[];
  lamp: boolean;
}

/** The merged copy of one pivot's parts (shared by every car whose pivot has the same parts). */
export interface PivotMerge {
  slots: NearSlot[];
  /** Members merged (hidden while the copy shows). */
  merged: number[];
  /** Draws before -> after (for the perf overlay and tests). */
  before: number;
  /** Its buffers (and pane variants) in bytes, for the cache budget. */
  bytes: number;
  /** Cars using it (a shared merge in use is never dropped from the cache). */
  refs: number;
  /** In the shared cache (not a car's own). */
  cached: boolean;
}

interface PivotState {
  pivot: THREE.Object3D;
  members: Member[];
  hash: string;
  merge: PivotMerge | null;
  group: THREE.Group | null;
  meshes: THREE.Mesh[];
  /** This car's own merge (its extras: nearly every car has a different set), not shared; freed with it. */
  own: boolean;
  /** The switched lamps (also shown on their own on a car past LOD_MID: `NEAR_LAMPS`). */
  lamps: boolean;
}

/** What a car shows of its merged copies: nothing, only the lamps (far, moving: vehicleLod.ts leaves its lamps live), all. */
export const NEAR_OFF = 0;
export const NEAR_LAMPS = 1;
export const NEAR_FULL = 2;

export interface NearState {
  /** Showing anything (NEAR_LAMPS or NEAR_FULL). */
  on: boolean;
  mode: number;
  /** Pivots found (once per car); null until first wanted. */
  pivots: PivotState[] | null;
  /** Members hidden while on. */
  hidden: THREE.Object3D[];
  /** This car's model can't be merged (nothing to gain, or a lamp role split): stays live. */
  failed: boolean;
  /** Its own merges (the extras) are built. */
  built: boolean;
  /** No lamp copy worth showing on its own. */
  noLamps: boolean;
  /** Merges being built for it, a slice a frame (`nearBuild.sliceMs`). */
  job: Generator<void, void, void> | null;
}

export function newNearState(): NearState {
  return { on: false, mode: NEAR_OFF, pivots: null, hidden: [], failed: false, built: false, noLamps: false, job: null };
}

/**
 * Build pacing and limits. A sedan's copies are ~170k corners (~50-90 ms to bake and merge): they are built
 * a slice a frame (the car stays on its own meshes meanwhile), never in one hitch. Parts over `bigPart`
 * corners (a bus's body shell, a sedan's paint) are a draw each anyway: they stay live, not copied. Shared
 * copies past `cacheBytes` that no car is using are dropped, oldest first.
 */
export const nearBuild = { sliceMs: 3, bigPart: 16000, cacheBytes: 128e6 };

/** The car is gone: free its own merge (the shared ones stay for the next car, within the cache budget). */
export function nearRelease(st: NearState): void {
  nearOff(st);
  st.job = null;
  for (const p of st.pivots ?? []) {
    if (!p.merge) continue;
    if (p.own) disposeMerge(p.merge);
    else p.merge.refs--;
    p.merge = null;
  }
  trimCache();
}

function disposeMerge(mg: PivotMerge): void {
  for (const s of mg.slots) {
    for (const g of s.variants?.values() ?? []) g.dispose();
    s.geo.dispose();
  }
}

/** Shared merges by hash, least recently used first (null: nothing to gain from that pivot). */
const merges = new Map<string, PivotMerge | null>();
let cacheBytes = 0;

/** A freshly built shared merge into the cache, taken by the car that built it (so a trim can't drop it). */
function cachePut(hash: string, mg: PivotMerge | null): PivotMerge | null {
  if (merges.has(hash)) {
    // (another car built the same copy meanwhile)
    if (mg) disposeMerge(mg);
  } else {
    merges.set(hash, mg);
    if (mg) {
      mg.cached = true;
      cacheBytes += mg.bytes;
    }
  }
  const taken = cacheTake(hash);
  trimCache();
  return taken;
}

/** A car takes a shared merge: it moves to the back of the drop order. */
function cacheTake(hash: string): PivotMerge | null {
  const mg = merges.get(hash) ?? null;
  merges.delete(hash);
  merges.set(hash, mg);
  if (mg) mg.refs++;
  return mg;
}

function trimCache(): void {
  if (cacheBytes <= nearBuild.cacheBytes) return;
  for (const [h, mg] of merges) {
    if (cacheBytes <= nearBuild.cacheBytes) break;
    if (!mg || mg.refs > 0) continue;
    merges.delete(h);
    cacheBytes -= mg.bytes;
    disposeMerge(mg);
  }
}

// ------------------------------------------------------------------ finding the parts

/** Ids for buffers and materials (a geometry made per car can share another's buffers: glassFor). */
const ids = new WeakMap<object, number>();
let nextId = 1;
function idOf(o: object): number {
  let i = ids.get(o);
  if (i === undefined) ids.set(o, (i = nextId++));
  return i;
}

function layoutOf(g: THREE.BufferGeometry): string {
  return Object.keys(g.attributes).sort().map((n) => `${n}${g.attributes[n].itemSize}`).join(',') + (g.index ? 'i' : 'n');
}

const _m = new THREE.Matrix4();

/** The pivots of a model and, for each, the meshes under it that aren't under another pivot or live. */
export function findPivots(m: VehicleModel): PivotState[] {
  // Never merged: whatever the renderer animates or swaps per car, and the extras that differ per car.
  const live = new Set<THREE.Object3D>([...m.sirenRed, ...m.sirenBlue]);
  if (m.underglow) live.add(m.underglow);
  for (const oc of m.occupants) live.add(oc.group);
  if (m.rider) live.add(m.rider);
  const brake = new Set<THREE.Object3D>(m.brake);
  // Pivots: things the renderer moves (their subtree moves rigidly with them).
  const pivots: THREE.Object3D[] = [m.body];
  const stop = new Set<THREE.Object3D>();
  for (const w of m.frontWheels) stop.add(w);
  for (const w of m.wheels) {
    stop.add(w);
    // every child of a wheel group spins (renderer: c.rotation.x = wheelSpin); a mesh child stays live
    for (const c of w.children) if (!(c as THREE.Mesh).isMesh) pivots.push(c);
  }
  // a front wheel's steering group that isn't itself a wheel (a fork): its own pivot
  for (const w of m.frontWheels) if (!m.wheels.includes(w) && !(w as THREE.Object3D as THREE.Mesh).isMesh) pivots.push(w);
  for (const t of [m.turret, m.gun]) {
    if (!t) continue;
    stop.add(t);
    if (!(t as THREE.Object3D as THREE.Mesh).isMesh) pivots.push(t);
  }
  const pivotSet = new Set(pivots);
  const out: PivotState[] = [];
  for (const pv of pivots) {
    const members: Member[] = [];
    // The body's per-car extras (roof bars, spoiler, cabin clutter, the plates): a copy of their own.
    const extras: Member[] = [];
    // The switched lamps: a copy of their own too (a moving car past LOD_MID shows just that one).
    const lamps: Member[] = [];
    const paintRoles = new Map<THREE.Material, number>();
    const ownRoles = new Map<THREE.Material, number>();
    const paintMats = new Set<THREE.Material>(m.paint.map((p) => p.material as THREE.Material));
    const paintMeshes = new Set<THREE.Object3D>(m.paint);
    const walk = (o: THREE.Object3D, rel: THREE.Matrix4) => {
      if (!o.visible) return;
      if (o !== pv && (pivotSet.has(o) || stop.has(o) || live.has(o))) return;
      if (o.userData.base?.hole || o.userData.lampOverlay || o.userData.door || o.name === 'lod-part') return;
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !(mesh as THREE.InstancedMesh).isInstancedMesh && !Array.isArray(mesh.material) && !(mesh as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh) {
        const g = (mesh.userData.doorFull as THREE.BufferGeometry | undefined) ?? mesh.geometry;
        if (g.attributes.position && !g.morphAttributes.position && !mesh.children.length && g.attributes.position.count <= nearBuild.bigPart) {
          const mt = mesh.material as THREE.Material;
          const lampRole = darkLampMaterial(m, mesh);
          const isLamp = brake.has(mesh) || lampRole !== null;
          let kind: Member['kind'];
          let role = 0;
          let look: PlainLook | null = null;
          let glow: THREE.Color | null = null;
          const paint = paintMeshes.has(mesh) || paintMats.has(mt) || ((mt as THREE.MeshStandardMaterial).isMeshStandardMaterial === true && (mt as THREE.MeshStandardMaterial).color?.getHex() === m.color);
          if (isLamp) kind = 'L';
          else if (paint) {
            kind = 'P';
            if (!paintRoles.has(mt)) paintRoles.set(mt, paintRoles.size);
            role = paintRoles.get(mt)!;
          } else if ((look = plainLook(mt))) kind = 'B';
          else if ((glow = glowColor(mt))) kind = 'G';
          else {
            kind = 'O';
            if (!ownRoles.has(mt)) ownRoles.set(mt, ownRoles.size);
            role = ownRoles.get(mt)!;
          }
          const into = o.userData.perCar || o.userData.plate ? extras : kind === 'L' ? lamps : members;
          into.push({ mesh, kind, role, look, glow, lampRole: isLamp ? (lampRole ?? mt) : null, geo: g, rel: rel.clone() });
        }
        // (a mesh's children are carried by it: a mesh with children is left live with them)
        if (mesh.children.length) return;
      }
      for (const c of o.children) {
        c.updateMatrix();
        walk(c, _m.multiplyMatrices(rel, c.matrix).clone());
      }
    };
    walk(pv, new THREE.Matrix4());
    if (members.length >= 2) out.push({ pivot: pv, members, hash: hashOf(members), merge: null, group: null, meshes: [], own: false, lamps: false });
    if (extras.length >= 2) out.push({ pivot: pv, members: extras, hash: '', merge: null, group: null, meshes: [], own: true, lamps: false });
    if (lamps.length >= 2) out.push({ pivot: pv, members: lamps, hash: 'L' + hashOf(lamps), merge: null, group: null, meshes: [], own: false, lamps: true });
  }
  return out;
}

const q = (x: number) => Math.round(x * 1e4);

/** What a pivot's merge is made of (same string: the same merged copy). */
function hashOf(members: Member[]): string {
  const parts: string[] = [];
  for (const mb of members) {
    const g = mb.geo;
    let what: string;
    if (mb.kind === 'B') {
      const l = mb.look!;
      what = `B${l.color.getHexString()}.${q(l.rough)}.${q(l.metal)}.${q(l.coat)}.${q(l.coatRough)}.${l.emissive.getHexString()}.${q(l.emissive.r)}.${l.twoSided ? 2 : 1}`;
    } else if (mb.kind === 'G') what = `G${mb.glow!.getHexString()}`;
    else if (mb.kind === 'L') what = `L${idOf(mb.lampRole!)}`;
    else what = `${mb.kind}${mb.role}`;
    const e = mb.rel.elements;
    let mx = '';
    for (let i = 0; i < 16; i++) mx += q(e[i]) + ',';
    parts.push(`${idOf(g.attributes.position)}.${g.index ? idOf(g.index) : 0}.${what}.${mb.mesh.castShadow ? 1 : 0}${mb.mesh.receiveShadow ? 1 : 0}.${layoutOf(g)}.${mx}`);
  }
  return parts.join('|');
}

// ------------------------------------------------------------------ merging

/** Bakes and merges a pivot's parts, yielding after each part and each slot (the caller slices it by time). */
function* buildMerge(members: Member[]): Generator<void, PivotMerge | null, void> {
  const groups = new Map<string, { geos: THREE.BufferGeometry[]; idx: number[]; src: number; shared: THREE.Material | null; cast: boolean; receive: boolean; lamp: boolean }>();
  const order: string[] = [];
  for (let i = 0; i < members.length; i++) {
    const mb = members[i];
    const g = mb.geo;
    const cast = mb.mesh.castShadow;
    const receive = mb.mesh.receiveShadow;
    let gk: string;
    let shared: THREE.Material | null = null;
    if (mb.kind === 'B') (gk = `B|${cast}`), (shared = CAR_PLAIN);
    else if (mb.kind === 'G') (gk = `G|${cast}`), (shared = CAR_GLOW);
    else if (mb.kind === 'L') gk = `L${idOf(mb.lampRole!)}|${layoutOf(g)}|${cast}|${receive}`;
    else gk = `${mb.kind}${mb.role}|${layoutOf(g)}|${cast}|${receive}`;
    let grp = groups.get(gk);
    if (!grp) {
      groups.set(gk, (grp = { geos: [], idx: [], src: i, shared, cast, receive: shared ? true : receive, lamp: mb.kind === 'L' }));
      order.push(gk);
    }
    const c = mb.kind === 'B' ? bakePartIndexed(g, mb.look!.color, mb.look) : mb.kind === 'G' ? bakePartIndexed(g, mb.glow!, null) : g.clone();
    c.applyMatrix4(mb.rel);
    if (mb.rel.determinant() < 0) flipWinding(c);
    grp.geos.push(c);
    grp.idx.push(i);
    yield;
  }
  const slots: NearSlot[] = [];
  const merged: number[] = [];
  let bytes = 0;
  for (const gk of order) {
    const grp = groups.get(gk)!;
    yield;
    const geo = grp.geos.length === 1 ? grp.geos[0] : mergeGeometries(grp.geos, false);
    if (!geo) {
      // (attributes that don't line up: these parts stay live)
      for (const g of grp.geos) g.dispose();
      continue;
    }
    if (geo !== grp.geos[0]) for (const g of grp.geos) g.dispose();
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    for (const a of [...Object.values(geo.attributes), geo.index]) {
      if (!a || (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) continue;
      bytes += (a as THREE.BufferAttribute).array.byteLength;
      (a as THREE.BufferAttribute).onUpload(freeArray);
    }
    slots.push({ geo, count: geo.attributes.position.count, src: grp.src, shared: grp.shared, cast: grp.cast, receive: grp.receive, gcar: !!geo.attributes.gcar, idx: grp.idx, lamp: grp.lamp });
    merged.push(...grp.idx);
  }
  if (!slots.length || slots.length >= merged.length) {
    for (const s of slots) s.geo.dispose();
    return null;
  }
  return { slots, merged, before: merged.length, bytes, refs: 0, cached: false };
}

/** The slot's geometry for this car: window panes with the car's own dirt and tint (`gcar`). */
function slotGeometry(s: NearSlot, src: THREE.Mesh, mg: PivotMerge): THREE.BufferGeometry {
  if (!s.gcar) return s.geo;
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
    mg.bytes += arr.byteLength;
    if (mg.cached) cacheBytes += arr.byteLength;
    g.boundingSphere = s.geo.boundingSphere;
    g.boundingBox = s.geo.boundingBox;
    s.variants.set(key, g);
  }
  return g;
}

// ------------------------------------------------------------------ switching

/**
 * Show a car's merged copies (hiding the parts they hold): all of them (NEAR_FULL), or only the lamps
 * (NEAR_LAMPS). False if it can't now: a merge still to be built and another merge already ran this frame
 * (it stays live and tries next frame), or nothing to merge. Switching between modes goes through off.
 */
export function nearOn(m: VehicleModel, st: NearState, mode = NEAR_FULL): boolean {
  if (st.on && st.mode === mode) return true;
  if (st.on) nearOff(st);
  if (st.failed || (mode === NEAR_LAMPS && st.noLamps)) return false;
  if (!st.pivots) {
    m.root.updateMatrixWorld(true);
    st.pivots = findPivots(m);
    if (!st.pivots.length) {
      st.failed = true;
      return false;
    }
  }
  const full = mode === NEAR_FULL;
  // Merges this car still needs: built a slice a frame (one car's build a frame: the frame budget).
  if (needsBuild(st, full)) {
    if (mergeBudgetUsed(true)) return false;
    st.job ??= buildJob(st, full);
    const t0 = performance.now();
    const end = t0 + nearBuild.sliceMs;
    let r: IteratorResult<void, void>;
    do r = st.job.next();
    while (!r.done && performance.now() < end);
    prof.note(`near car merge ${(performance.now() - t0).toFixed(1)} ms`);
    if (!r.done) return false;
    st.job = null;
    // (a lamps-only build done and now wanted in full: the rest next frame)
    if (needsBuild(st, full)) return false;
  }
  let any = false;
  for (const p of st.pivots) {
    if (!(full || p.lamps)) continue;
    if (!p.own && !p.merge) p.merge = cacheTake(p.hash);
    const mg = p.merge;
    if (!mg) continue;
    any = true;
    if (!p.group) {
      p.group = new THREE.Group();
      p.group.name = 'near';
      p.group.matrixAutoUpdate = false;
      for (const s of mg.slots) {
        const src = p.members[s.src].mesh;
        const pm = new THREE.Mesh(slotGeometry(s, src, mg), s.shared ?? (src.material as THREE.Material));
        pm.name = 'lod-part';
        pm.castShadow = s.cast;
        pm.receiveShadow = s.receive;
        pm.layers.mask = src.layers.mask;
        pm.matrixAutoUpdate = false;
        p.group.add(pm);
        p.meshes.push(pm);
      }
      p.pivot.add(p.group);
    }
    p.group.visible = true;
    for (const i of mg.merged) {
      const mesh = p.members[i].mesh;
      if (mesh.visible) (mesh.visible = false), st.hidden.push(mesh);
    }
  }
  if (!any) {
    // (nothing to gain: a full copy never will; lamps alone may still be worth it)
    if (full) st.failed = true;
    else st.noLamps = true;
    return false;
  }
  st.on = true;
  st.mode = mode;
  return nearSync(st);
}

function needsBuild(st: NearState, full: boolean): boolean {
  for (const p of st.pivots!) if ((full || p.lamps) && (p.own ? !st.built : !p.merge && !merges.has(p.hash))) return true;
  return false;
}

function* buildJob(st: NearState, full: boolean): Generator<void, void, void> {
  for (const p of st.pivots!) {
    if (!(full || p.lamps) || (p.own ? st.built : p.merge || merges.has(p.hash))) continue;
    let mg: PivotMerge | null = null;
    try {
      mg = yield* buildMerge(p.members);
    } catch (err) {
      console.warn('near car merge', err);
    }
    p.merge = p.own ? mg : cachePut(p.hash, mg);
  }
  if (full) st.built = true;
}

/** Back to the car's own meshes. */
export function nearOff(st: NearState): void {
  if (!st.on) return;
  for (const o of st.hidden) o.visible = true;
  st.hidden.length = 0;
  for (const p of st.pivots ?? []) if (p.group) p.group.visible = false;
  st.on = false;
  st.mode = NEAR_OFF;
}

/**
 * Each frame while on (after the lamps are set): every merged mesh takes its parts' current material (the
 * paint copy, the lamps' look). False (and back to the own meshes) if a lamp role's lamps disagree.
 */
export function nearSync(st: NearState): boolean {
  if (!st.on) return false;
  for (const p of st.pivots!) {
    const mg = p.merge;
    if (!mg || !p.group || !p.group.visible) continue;
    for (let k = 0; k < mg.slots.length; k++) {
      const s = mg.slots[k];
      if (s.shared) continue;
      const mt = p.members[s.src].mesh.material as THREE.Material;
      if (s.lamp) {
        for (let j = 0; j < s.idx.length; j++) {
          if (p.members[s.idx[j]].mesh.material !== mt) {
            nearOff(st);
            return false;
          }
        }
      }
      const pm = p.meshes[k];
      if (pm.material !== mt) pm.material = mt;
    }
  }
  return true;
}

/**
 * Loading screen: meshes drawing the shared materials the way a merged copy does (not instanced, casting
 * and receiving shadows), for the precompile. Every other merged mesh draws with a car's own material on
 * geometry laid out like its parts', so its programs are the ones the cars already compiled. No merges are
 * built at load: the cars met on the road are (a slice a frame).
 */
export function nearProbeMeshes(): THREE.Mesh[] {
  const box = new THREE.BoxGeometry(0.2, 0.2, 0.2);
  const look = plainLook(new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 0.5 }))!;
  const out: THREE.Mesh[] = [];
  for (const [geo, mt] of [
    [bakePartIndexed(box, look.color, look), CAR_PLAIN],
    [bakePartIndexed(box, new THREE.Color(0xffffff), null), CAR_GLOW],
  ] as const) {
    const pm = new THREE.Mesh(geo, mt);
    pm.castShadow = true;
    pm.receiveShadow = true;
    pm.name = 'near-warm';
    out.push(pm);
  }
  box.dispose();
  return out;
}

/** Number of distinct merged copies built (perf overlay, tests). */
export function nearMerges(): number {
  return merges.size;
}

/** Draws a car shows while merged vs. its own meshes (tests). */
export function nearDraws(st: NearState): { merged: number; parts: number } {
  let merged = 0;
  let parts = 0;
  for (const p of st.pivots ?? []) {
    if (!p.merge) continue;
    merged += p.merge.slots.length;
    parts += p.merge.merged.length;
  }
  return { merged, parts };
}

/** Bytes held by the shared cache (tests, perf overlay). */
export function nearCacheBytes(): number {
  return cacheBytes;
}

/** Drop the cache (tests). */
export function clearNearMerges(): void {
  for (const mg of merges.values()) if (mg) disposeMerge(mg);
  merges.clear();
  cacheBytes = 0;
}
