/**
 * Static city geometry, almost entirely instanced so the whole map is a few
 * dozen draw calls: facades with procedural lit windows (shader), hollow
 * walls and furnished interiors, road markings, traffic lights, lamps, palms,
 * beach and an animated ocean.
 */
import { metroStations } from '../world/metro';
import { buildStairwell, HOLE_X, HOLE_Z, metroStairMaterial, stairFade, StairKind } from './metroStairs';
import { barkLiteMaterial } from './bark';
import { roofLayouts } from '../world/roofProps';
import { buildFireEscapes, buildRoofsLite } from './roofView';
import { buildRoofsHD } from './roofsHD';
import { busStops } from '../world/transit';
import * as THREE from 'three';
import type { CamSolid } from '../core/cameraClear';
import { rangeItem, rangeItems, type RangeItem } from './rangeCull';
import { mergeByCell, mergeStatic } from './staticMerge';
import { Building, City, LIGHT_CYCLE, SIDEWALK, type TravelAxis } from '../world/city';
import { shelfHeight } from './rainFloor';
import { buildTerrain, groundRect, TerrainView } from './terrainMesh';
import { buildOutlands, OUT_REACH, OutlandField, OutlandHeights, OutlandRing, outlandMaterial } from './outlands';
import { buildLandmarks, dressBuildings } from './landmarks';
import { buildingDetail } from './buildingDetail';
import { buildStreetDressing } from './streetDressing';
import { CEILING, InteriorKind } from '../world/interiors';
import { packDoors } from './interiorCull';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { facadeInfo, facadeMaterial } from './facade';
import { wallColor } from './wallColor';
import { forward, right } from '../core/math';
import { BOX, bladeSignMaterial, chainLinkMaterial, CONE, CYL, glow, mat, nightGlow, posterMaterial, textTexture } from './materials';
import { buildStreetHD } from './streetHD';
import type { WindInput, WindLitter } from './windLitter';
import { quayMaterial, waterMaterial } from './water';
import { buildInteriorsHD } from './interiorsHD';
import { planned, worldRect } from './roomZones';
import type { RoomRole } from '../world/floorPlan';
import { GLOW_MATS, lookParts } from './decorLooks';
import { faceYaw } from '../world/dressing';
import { DESKTOP_ULTRA, type RenderBudget } from './budget';
import { fencePieces } from '../world/military';
import { addStripClub } from './stripClubView';

export interface CityView {
  group: THREE.Group;
  /** Update animated bits (traffic lights, ocean, neon flicker). */
  update(time: number, simTime: number, night: number): void;
  /** Chunked interior meshes (furniture, floors): hidden past a distance, you can't see them anyway. */
  interiors: THREE.Object3D[];
  /** Every instance belonging to each street prop (by index in city.props), to tip it over. */
  propInstances: Map<number, PropInstance[]>;
  windowUniforms: { uNight: { value: number } };
  /** Building walls (Ultra gives it the sky reflection map for the window glass). */
  facade: THREE.MeshStandardMaterial;
  /** The ground (Ultra: its shader takes wetness, time, night and knocked-down lamps each frame). */
  terrain: TerrainView;
  /**
   * Ultra: stream modelled interiors around and ahead of the camera (call once per frame). `budgetMs`
   * overrides the frame budget (loading screen); returns the chunks in range still to build.
   */
  streamInteriors?: (camera: THREE.Camera, dt: number, budgetMs?: number) => number;
  /** Ultra: interior chunks close to the camera still to build (the respawn cover waits for them). */
  interiorsNearMissing?: () => number;
  /** Ultra: stand-ins of every interior material for the shader precompile (interiorsHD.ts). */
  interiorStandIns?: () => THREE.Object3D[];
  /** Small static detail hidden past a range from the camera (rangeCull.ts; the renderer culls it). */
  ranged: RangeItem[];
  /** Ultra / High: modelled relief standing off the walls that the camera keeps clear of (buildingDetail.ts). */
  camRelief: CamSolid[];
  /** Ultra: pick the street detail levels and refill the shared far chunks (once per frame, before rendering). */
  updateFar?: (camera: THREE.Camera) => void;
  /** Ultra / desktop High: the wind, loose litter blowing about (windLitter.ts), once per frame. */
  updateWind?: (dt: number, elapsed: number, input: WindInput) => void;
  /** Ultra / desktop High: litter counts and the blowing pool (dev). */
  litter?: { counts: Record<string, number>; wind: WindLitter };
  /**
   * Ultra / desktop High: the land past the city edge (outlands.ts). `ring()` makes Ultra's skyline ring
   * (the renderer adds it and calls `update` once a frame).
   */
  outlands?: { mesh: THREE.Mesh; ring(): OutlandRing };
}

const LOC_COLORS: Record<string, string> = {
  store: '#ff5fb8', bank: '#ffd166', gunstore: '#ff4b2b', dealership: '#ffa200', hospital: '#ff3355', police: '#37b6ff',
};

const FLOOR_COLORS: Record<InteriorKind, number> = {
  store: 0xe8e4da, bank: 0xd9cfb8, gunstore: 0x5a524a, dealership: 0xf4f4f4, hospital: 0xeaf6f6, police: 0x9aa3ad,
  diner: 0xf2d0d8, club: 0x1a1024, office: 0xc8ccd2, apartment: 0xb08a64, warehouse: 0x6b6b66, boutique: 0xf6eadf,
};
/**
 * The civic halls' floors (High / Low). They borrow a furnishing kind (roadPlan.ts LANDMARK_INTERIOR), but
 * not its floor: the arena is furnished like a club and its hall was a near-black club floor.
 */
const LANDMARK_FLOORS: Record<string, number> = {
  cityhall: 0xd8d2c4, courthouse: 0xcfc6b2, station: 0xc9c3b6, arena: 0x8e9196, mall: 0xeae4d8, hospital: 0xeaf6f6,
};
/** Top of the High / Low ground-floor slab above the building's base. */
const FLOOR_TOP = 0.1;
/** The floor colour of a building's ground-floor room. */
function floorColor(city: City, b: Building): number {
  if (b.landmark !== undefined) return LANDMARK_FLOORS[city.landmarks[b.landmark].kind] ?? FLOOR_COLORS[b.interior];
  return FLOOR_COLORS[b.interior];
}

/** High / Low floors of the rooms of a floor plan, by role (a few tones per role, by the room's seed). */
const ROLE_FLOORS: Partial<Record<RoomRole, number[]>> = {
  living: [0xb08a64, 0x8a6446, 0xc9a77c, 0x6e4c34], study: [0xb08a64, 0x8a6446], kitchen: [0xd8d2c4, 0xa9a49a, 0xb86f50, 0xe6e4de],
  bath: [0xeef2f2, 0xc9dde4, 0xbcd6cb], wc: [0xeef2f2, 0xd8dcdc], bedroom: [0xb5a896, 0x8f99a6, 0x9aa38e, 0xb59a9a],
  hall: [0xc8bfae, 0x9a7a5a], lobby: [0xc9c3b6, 0xb8b0a0], stock: [0x8f9690], staff: [0x9aa09a], galley: [0xb8b8b2], office: [0xc8ccd2],
};
function roleFloor(role: RoomRole, seed: number): number {
  const l = ROLE_FLOORS[role] ?? [0xb08a64];
  return l[seed % l.length];
}

/** One instance of a street prop inside an instanced batch. */
export interface PropInstance {
  mesh: THREE.InstancedMesh;
  index: number;
  /** Its standing transform. */
  matrix: THREE.Matrix4;
  /** Light pools vanish rather than fall. */
  hide: boolean;
}

/** The HD ground's colour just past the city (groundShader.ts dry grass), where the outlands start (sRGB). */
const OUTLAND_SEAM = 0x7d8a55;

/** Quay walls stand this far over the bank (a coping stone: never flush with the ground, no gap to it). */
export const QUAY_LIP = 0.06;

/**
 * The quay wall along one edge (a to b) of a body of water at `level`: from under the bed up to a stone
 * lip just over the bank (the ground is cut down along the outline: terrainCut.ts), turned (`ry`, about
 * y) to run along the edge. The turn used to go in as a tilt about x: on every bending canal, the river
 * and the lakes the walls leant out of the water like floating slabs and left the cut bank open.
 */
export function quayBox(city: Pick<City, 'terrain'>, level: number, a: { x: number; z: number }, b: { x: number; z: number }): { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number } {
  const top = Math.max(city.terrain(a.x, a.z), city.terrain((a.x + b.x) / 2, (a.z + b.z) / 2), city.terrain(b.x, b.z)) + QUAY_LIP;
  const bottom = level - 1.8;
  return {
    x: (a.x + b.x) / 2,
    y: (top + bottom) / 2,
    z: (a.z + b.z) / 2,
    sx: Math.hypot(b.x - a.x, b.z - a.z) + 0.3,
    sy: top - bottom,
    sz: 0.5,
    ry: Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2,
  };
}

/** A repeatable 0..1 hash of two numbers (render-only dressing: the same every load). */
function hash2(a: number, b: number): number {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

const REED_COLORS = [0x6f7a3a, 0x7d8a44, 0x8f8f52, 0x5f6b33, 0xa89c66];
const ROCK_COLORS = [0x8a8478, 0x6f6a60, 0x9a9182, 0x5e5850, 0x7a7266];

/**
 * Natural lake shores (lakeShore.ts), render-only: clumps of reeds standing in the shallows along the
 * gentler banks and rocks half sunk at the waterline (more of them on the steep banks), as boxes in an
 * existing batch.
 */
function lakeShoreDressing(city: City, out: Pick<BoxBatch, 'add'>): void {
  for (const f of city.shoreFields) {
    const L = f.level;
    for (const [ri, r] of f.rings.entries()) {
      const P = r.pts;
      const n = P.length;
      let carry = 0;
      for (let i = 0; i < n; i++) {
        const a = P[i];
        const b = P[(i + 1) % n];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 1e-3) continue;
        const tx = (b.x - a.x) / len;
        const tz = (b.z - a.z) / len;
        // Normal pointing into the water.
        let nx = -tz;
        let nz = tx;
        const mx = (a.x + b.x) / 2;
        const mz = (a.z + b.z) / 2;
        if (!city.waterAt(mx + nx * 0.8, mz + nz * 0.8)) {
          nx = -nx;
          nz = -nz;
        }
        for (let u = carry; u < len; u += 2.5) {
          const x0 = a.x + tx * u;
          const z0 = a.z + tz * u;
          const st = r.steep[i] + (r.steep[(i + 1) % n] - r.steep[i]) * (u / len);
          const h = hash2(x0 * 0.37 + ri, z0 * 0.41);
          // Reeds: the gentler the shore, the more of them.
          if (st < 0.6 && h < 0.42 * (1 - st / 0.6) + 0.05) {
            const off = 0.2 + hash2(z0, x0) * 1.4;
            const cx = x0 + nx * off;
            const cz = z0 + nz * off;
            const stems = 8 + Math.floor(hash2(cx, cz) * 12);
            for (let k = 0; k < stems; k++) {
              const ang = hash2(cx + k, cz) * Math.PI * 2;
              const rad = Math.sqrt(hash2(cz, cx + k)) * 1.1;
              const sx = cx + Math.sin(ang) * rad + tx * (hash2(k, cx) - 0.5) * 1.6;
              const sz = cz + Math.cos(ang) * rad + tz * (hash2(k, cz) - 0.5) * 1.6;
              const base = city.terrain(sx, sz) - 0.1;
              if (L - base > 1.2 || base > L + 0.6) continue;
              const top = Math.max(base, L) + 0.8 + hash2(sx, sz) * 1.1;
              out.add(sx, (top + base) / 2, sz, 0.04, top - base, 0.04, REED_COLORS[Math.floor(hash2(sz, k) * REED_COLORS.length)], ang, (hash2(sx, k) - 0.5) * 0.3, (hash2(k, sz) - 0.5) * 0.3);
            }
          }
          // Rocks at the waterline: a few on the beaches, more along the steep banks.
          const hr = hash2(z0 * 0.53 + ri, x0 * 0.29);
          if (hr < 0.04 + 0.3 * st * st) {
            const count = 1 + Math.floor(hash2(x0, z0 + 3) * 3);
            for (let k = 0; k < count; k++) {
              const along = (hash2(k, x0) - 0.5) * 2.4;
              const off = -0.8 + hash2(z0, k) * 1.8;
              const rx = x0 + tx * along - nx * off;
              const rz = z0 + tz * along - nz * off;
              const size = 0.35 + hash2(rx, rz) * (0.4 + 0.8 * st);
              const sy = size * (0.5 + 0.35 * hash2(rz, rx));
              const g = city.terrain(rx, rz);
              out.add(rx, g + sy * 0.18, rz, size * (0.8 + 0.5 * hash2(k, rz)), sy, size * (0.7 + 0.4 * hash2(rx, k)), ROCK_COLORS[Math.floor(hash2(rx + k, rz) * ROCK_COLORS.length)], hash2(rz, rx + k) * Math.PI, (hash2(rx, rz + k) - 0.5) * 0.45, (hash2(rz + k, rx) - 0.5) * 0.45);
            }
            // A stone or two up the steepest banks.
            if (st > 0.7 && hash2(x0 + 9, z0) < 0.5) {
              const up = (0.3 + 0.4 * hash2(x0, z0 + 9)) * (r.width[i] || 4);
              const rx = x0 - nx * up;
              const rz = z0 - nz * up;
              const size = 0.4 + hash2(rx, rz) * 0.7;
              out.add(rx, city.terrain(rx, rz) + size * 0.12, rz, size, size * 0.55, size * 0.8, ROCK_COLORS[Math.floor(hash2(rz, rx) * ROCK_COLORS.length)], hash2(rx, rz) * Math.PI, (hash2(rx, 1) - 0.5) * 0.5, (hash2(1, rz) - 0.5) * 0.5);
            }
          }
        }
        carry = Math.max(0, (Math.ceil((len - carry) / 2.5) * 2.5 + carry) - len);
      }
    }
  }
}

/**
 * Instanced helper: collects box transforms + colours, then builds one InstancedMesh.
 * Kept as flat arrays (16 floats and a hex colour an instance), not a Matrix4 and a Color object each:
 * the city has a few hundred thousand of these, ~55 MB of small objects alive at once while it was built
 * (the instance matrices end up as 32-bit floats either way).
 */
class BoxBatch {
  private mats = new Float32Array(16 * 64);
  private cols = new Uint32Array(64);
  private n = 0;
  /** Which street prop each instance belongs to (-1: none). */
  private tags: number[] = [];
  /** The prop being added right now (set around a prop's add() calls). */
  tag = -1;
  /** Where tagged instances are recorded when built. */
  registry: Map<number, PropInstance[]> | null = null;
  hideTagged = false;
  /** Optional per-instance shader attributes (the facade: floor height, style info, footprint). */
  private attrs: { name: string; size: number; data: number[] }[] = [];
  /** Declare a per-instance attribute; push `size` values per instance, in add() order. */
  attr(name: string, size: number): number[] {
    const a = { name, size, data: [] as number[] };
    this.attrs.push(a);
    return a.data;
  }
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, ry = 0, rx = 0, rz = 0): void {
    this.e.set(rx, ry, rz);
    this.q.setFromEuler(this.e);
    this.m.compose(this.p.set(x, y, z), this.q, this.s.set(sx, sy, sz));
    this.push(this.m.elements, 0, color, this.tag);
  }
  /** An instance from a full transform (the rooms' dressing). */
  addMatrix(m: THREE.Matrix4, color: number): void {
    this.push(m.elements, 0, color, this.tag);
  }
  private push(el: ArrayLike<number>, off: number, color: number, tag: number): void {
    if (this.n >= this.cols.length) {
      const m = new Float32Array(this.mats.length * 2);
      m.set(this.mats);
      this.mats = m;
      const c = new Uint32Array(this.cols.length * 2);
      c.set(this.cols);
      this.cols = c;
    }
    const o = this.n * 16;
    for (let k = 0; k < 16; k++) this.mats[o + k] = el[off + k];
    this.cols[this.n] = color;
    this.tags.push(tag);
    this.n++;
  }
  get count(): number {
    return this.n;
  }

  /**
   * Like build(), but split into square map chunks so whole chunks off-screen are
   * culled (a big city has far too many instances for one always-drawn mesh).
   */
  buildChunked(geo: THREE.BufferGeometry, material: THREE.Material, shadows: { cast: boolean; receive: boolean }, cell = 180): THREE.Group {
    const group = new THREE.Group();
    const buckets = new Map<number, number[]>();
    for (let i = 0; i < this.n; i++) {
      const key = (Math.floor(this.mats[i * 16 + 12] / cell) + 4096) * 8192 + (Math.floor(this.mats[i * 16 + 14] / cell) + 4096);
      let list = buckets.get(key);
      if (!list) buckets.set(key, (list = []));
      list.push(i);
    }
    for (const idx of buckets.values()) {
      const sub = new BoxBatch();
      sub.registry = this.registry;
      sub.hideTagged = this.hideTagged;
      const subAttrs = this.attrs.filter((a) => a.data.length === a.size * this.n).map((a) => ({ src: a, dst: sub.attr(a.name, a.size) }));
      for (const i of idx) {
        sub.push(this.mats, i * 16, this.cols[i], this.tags[i]);
        for (const { src, dst } of subAttrs) for (let k = 0; k < src.size; k++) dst.push(src.data[i * src.size + k]);
      }
      const mesh = sub.build(geo, material, shadows);
      mesh.frustumCulled = true;
      // Nothing moves or recolours these instances after the build (props that can be knocked over carry a
      // registry): the renderer may drop the JS copies of the instance data once it's on the GPU.
      if (!this.registry) mesh.userData.staticInstances = true;
      group.add(mesh);
    }
    return group;
  }
  build(geoIn: THREE.BufferGeometry, material: THREE.Material, shadows: { cast: boolean; receive: boolean }): THREE.InstancedMesh {
    let geo = geoIn;
    const n = this.n;
    const mesh = new THREE.InstancedMesh(geo, material, Math.max(1, n));
    (mesh.instanceMatrix.array as Float32Array).set(this.mats.subarray(0, n * 16));
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) mesh.setColorAt(i, c.setHex(this.cols[i]));
    mesh.count = n;
    if (this.registry) {
      this.tags.forEach((t, i) => {
        if (t < 0) return;
        let list = this.registry!.get(t);
        if (!list) this.registry!.set(t, (list = []));
        list.push({ mesh, index: i, matrix: new THREE.Matrix4().fromArray(this.mats, i * 16), hide: this.hideTagged });
      });
      // Fallen props reach further than they stand: pad the culling sphere.
    }
    const attrs = this.attrs.filter((a) => a.data.length > 0 && a.data.length === a.size * n);
    if (attrs.length > 0) {
      geo = geo.clone();
      mesh.geometry = geo;
      for (const a of attrs) geo.setAttribute(a.name, new THREE.InstancedBufferAttribute(new Float32Array(a.data), a.size));
    }
    mesh.castShadow = shadows.cast;
    mesh.receiveShadow = shadows.receive;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    if (this.registry && mesh.boundingSphere) mesh.boundingSphere.radius += 20;
    // (the batch's arrays aren't needed past this point)
    this.mats = new Float32Array(0);
    this.cols = new Uint32Array(0);
    this.n = 0;
    return mesh;
  }
}

/**
 * How much of the rooms' dressing (world/dressing.ts) High / Low draws: 'full' every piece with its
 * detail, 'lite' (Low, Phone, Ultra on a phone) the big pieces only, plainer.
 */
/**
 * How the room dressing is drawn on High / Low (Ultra has its own models in interiorsHD): 'parts' = each
 * piece from a few boxes (its plain parts; one box where that would take more than PARTS_MAX), 'block' =
 * one box per piece and no clutter (Low / Phone: ~50k instances instead of ~550k at full detail), 'none' =
 * only the solid pieces, one plain box each (safe mode after a crashed start on a phone: mobilePreset.ts SAFE_MODE).
 */
export type DressDetail = 'parts' | 'block' | 'none';
const PARTS_MAX = 6;

/**
 * High / Low: every room's dressing as boxes in the furniture batches (the same chunk meshes, so no new
 * draw calls). Glass is left out; lit parts go in the glow batch; cylinders and spheres are boxes a
 * little smaller than their bounds.
 */
function addDressing(city: City, furniture: BoxBatch, glowFurn: BoxBatch, dress: DressDetail): void {
  const block = dress === 'block';
  const room = new THREE.Matrix4();
  const obj = new THREE.Matrix4();
  const part = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const sc = new THREE.Vector3();
  const col = new THREE.Color();
  city.buildings.forEach((b, i) => {
    const pieces = city.dressing(i).pieces;
    if (!pieces.length) return;
    const f = b.frame;
    e.set(0, Math.atan2(-f.uz, f.ux), 0);
    room.compose(v.set(f.ox, b.base, f.oz), q.setFromEuler(e), one);
    for (const p of pieces) {
      if (block && p.small) continue;
      e.set(0, faceYaw(p.face), 0);
      obj.multiplyMatrices(room, part.compose(v.set(p.u, 0, -p.d), q.setFromEuler(e), one));
      const parts = block ? null : lookParts(p, true).filter((d) => d.m !== 'glass');
      if (!parts || parts.length > PARTS_MAX) {
        // the piece as one box
        // (a floor decal or rug lies on the High / Low floor slab, not under it)
        const cy = p.y0 < FLOOR_TOP && p.h < 0.02 ? FLOOR_TOP + 0.004 + p.h / 2 : p.y0 + p.h / 2;
        part.compose(v.set(0, cy, 0), q.identity(), sc.set(p.w, p.h, p.dep)).premultiply(obj);
        const glow = p.glow > 0;
        col.setHex(p.color);
        if (glow) col.multiplyScalar(Math.min(1.4, Math.max(0.8, p.glow)));
        (glow ? glowFurn : furniture).addMatrix(part, col.getHex());
        continue;
      }
      for (const d of parts) {
        const k = d.g === 'box' || d.g === 'rbox' ? 1 : 0.85;
        e.set(d.rx, 0, d.rz);
        // (rugs and floor decals lie on top of the High / Low floor slab, not buried under it)
        const lift = d.y < FLOOR_TOP && d.sy < 0.02 ? FLOOR_TOP - 0.02 : 0;
        part.compose(v.set(d.x, d.y + lift, d.z), q.setFromEuler(e), sc.set(d.sx * k, d.sy, d.sz * k));
        part.premultiply(obj);
        const glow = GLOW_MATS.has(d.m);
        col.setHex(d.c);
        if (glow) col.multiplyScalar(Math.min(1.4, Math.max(0.8, p.glow || 1)));
        (glow ? glowFurn : furniture).addMatrix(part, col.getHex());
      }
    }
  });
}

/** Map chunk (m) of the facade and roof batches on desktop (hd); Low / phones keep 180 m. */
export const FACADE_CELL_HD = 360;

export function buildCity(city: City, hd = false, budget: RenderBudget = DESKTOP_ULTRA, barkLite = false, dress: DressDetail = 'parts'): CityView {
  const group = new THREE.Group();
  group.name = 'city';
  // Dev labels (drawStats.ts): everything added to the city is named after the section that made it.
  let section = 'terrain';
  const addRaw = group.add.bind(group);
  group.add = (...objs: THREE.Object3D[]) => {
    for (const o of objs) if (!o.name) o.name = section;
    return addRaw(...objs);
  };
  const uNight = { value: 0 };
  const ranged: RangeItem[] = [];
  const bounds = city.bounds;
  const D = bounds.maxZ - bounds.minZ;
  const cz = (bounds.minZ + bounds.maxZ) / 2;

  section = 'terrain';
  // ---- Ground: sculpted hills with the street plan painted on.
  const terrain = buildTerrain(city, hd, budget, barkLite);
  group.add(terrain.mesh);
  // Ultra / desktop High: rolling country, woods and ridges past the edge instead of a flat plane.
  let outlands: CityView['outlands'];
  if (hd) {
    const rect = groundRect(city);
    const mat = outlandMaterial();
    const mesh = buildOutlands(city, rect, new THREE.Color(OUTLAND_SEAM), mat);
    group.add(mesh);
    outlands = { mesh, ring: () => new OutlandRing(new OutlandHeights(new OutlandField(city, rect)), (x, z) => shelfHeight(city, x, z), mat) };
  }

  section = 'facade';
  // ---- Buildings: walls, lintels and upper floors with the window shader.
  const facade = new BoxBatch();
  const aBase = facade.attr('aBase', 1);
  const aInfo = facade.attr('aInfo', 4);
  const aBox = facade.attr('aBox', 4);
  const infos = city.buildings.map((b, i) => facadeInfo(b, i));
  const furniture = new BoxBatch();
  const glowFurn = new BoxBatch();
  for (const s of city.solids) {
    const w = s.box.maxX - s.box.minX;
    const d = s.box.maxZ - s.box.minZ;
    const h = s.maxY - s.minY;
    const x = (s.box.minX + s.box.maxX) / 2;
    const z = (s.box.minZ + s.box.maxZ) / 2;
    const y = (s.minY + s.maxY) / 2;
    if (s.kind === 'doorway' || s.building < 0) continue;
    // Partitions between rooms: plain painted walls in the furniture batches (Ultra / desktop High: interiorsHD
    // draws them with the rooms' own paint).
    if (s.kind === 'partition') { if (!hd) furniture.add(x, y, z, w, h, d, s.color); continue; }
    // (a dressed piece's solid is drawn by the dressing; with the dressing left out, as a plain box)
    if (s.kind === 'furniture') { if (!hd && (dress === 'none' || !city.dressed.has(s))) (s.glow > 0 ? glowFurn : furniture).add(x, y, z, w, Math.max(0.02, h), d, s.glow > 0 ? new THREE.Color(s.color).multiplyScalar(Math.min(1.4, s.glow)).getHex() : s.color); }
    else {
      const b = city.buildings[s.building];
      // Ultra: weathered, believable wall colours instead of the bold design palette.
      const sc = hd && s.color === b.color ? wallColor(b, s.building) : s.color;
      facade.add(x, y, z, w, h, d, s.kind === 'core' ? new THREE.Color(sc).multiplyScalar(0.97).getHex() : sc);
      aBase.push(b.base);
      aInfo.push(...infos[s.building]);
      aBox.push(b.box.minX, b.box.minZ, b.box.maxX, b.box.maxZ);
    }
  }
  const facadeMat = facadeMaterial(uNight, hd);
  // Facade boxes are 12 triangles each (the cost is in the fragment shader), so the chunks can be big:
  // desktop (hd) draws the whole city out to 1.7 km, where 180 m chunks were ~50-90 draws a frame.
  const facadeCell = hd ? FACADE_CELL_HD : 180;
  group.add(facade.buildChunked(BOX, facadeMat, { cast: true, receive: true }, facadeCell));
  // Parapet caps and roof decks share the facade shader (coping stones; tar, gravel, membrane or pavers).
  const roofs = new BoxBatch();
  const rBase = roofs.attr('aBase', 1);
  const rInfo = roofs.attr('aInfo', 4);
  const rBox = roofs.attr('aBox', 4);
  const buildingIndex = new Map(city.buildings.map((b, i) => [b, i]));
  const roofCap = (b: Building, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number): void => {
    const i = buildingIndex.get(b) ?? 0;
    roofs.add(x, y, z, sx, sy, sz, color);
    rBase.push(b.base);
    rInfo.push(...infos[i]);
    rBox.push(b.box.minX, b.box.minZ, b.box.maxX, b.box.maxZ);
  };
  section = 'furniture';
  if (!hd && dress !== 'none') addDressing(city, furniture, glowFurn, dress);
  const furnGroup = furniture.buildChunked(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }), { cast: false, receive: true }, 120);
  const glowGroup = glowFurn.buildChunked(BOX, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), { cast: false, receive: false }, 120);
  group.add(furnGroup, glowGroup);
  // Rooms are seen only through their doors: each chunk keeps the doors of the buildings it reaches (interiorCull.ts).
  for (const m of [...furnGroup.children, ...glowGroup.children]) {
    const bs = (m as THREE.InstancedMesh).boundingSphere;
    if (!bs) continue;
    const near = city.buildings.filter((b) => {
      const dx = Math.max(b.box.minX - bs.center.x, 0, bs.center.x - b.box.maxX);
      const dz = Math.max(b.box.minZ - bs.center.z, 0, bs.center.z - b.box.maxZ);
      return dx * dx + dz * dz <= bs.radius * bs.radius;
    });
    m.userData.doors = packDoors(near);
  }

  section = 'water';
  // ---- Water in the city: canals, the river and lakes, with stone quays and bridge decks.
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x2f6f85, roughness: 0.12, metalness: 0.35, transparent: true, opacity: 0.9 });
  // Ultra: rippled, reflective water (water.ts): murky green canals and river, bluer lakes.
  const uTime = { value: 0 };
  const lampU = terrain.lampUniforms ?? null;
  const waterHD = hd
    ? {
      canal: waterMaterial({ color: 0x0b1712, bank: 0.3, chop: 0.8 }, uTime, uNight, lampU),
      river: waterMaterial({ color: 0x0c1814, bank: 0.42, chop: 1.0 }, uTime, uNight, lampU),
      lake: waterMaterial({ color: 0x0a1a1e, bank: 0.62, chop: 1.1 }, uTime, uNight, lampU),
    }
    : null;
  const quay = new BoxBatch();
  const quayLevel = hd ? quay.attr('aWater', 1) : [];
  const deck = new BoxBatch();
  const sheets: THREE.Mesh[] = [];
  for (const w of city.water) {
    // The water surface: exactly the region's outline (islands cut out).
    const shape = new THREE.Shape(w.shape.outer.map((p) => new THREE.Vector2(p.x, -p.z)));
    for (const h of w.shape.holes ?? []) shape.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p.x, -p.z))));
    const sheet = new THREE.Mesh(new THREE.ShapeGeometry(shape, 1).rotateX(-Math.PI / 2), waterHD ? waterHD[w.kind] : waterMat);
    sheet.position.y = w.level;
    sheet.receiveShadow = true;
    sheets.push(sheet);
    // Lakes and ponds have natural banks (the terrain runs into the water: lakeShore.ts), no wall.
    if (w.kind === 'lake') continue;
    // Channel walls below the street, following the banks (not where the water carries on under a bridge).
    const qc = hd ? 0x8a7d6c : 0x9c8a72;
    const o = w.open ?? {};
    const rings = [w.shape.outer, ...(w.shape.holes ?? [])];
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        // River and canal stretches: skip the straight ends where they run on (vertical edges at minX / maxX).
        if (Math.abs(a.x - b.x) < 0.01 && ((o.minX && Math.abs(a.x - w.box.minX) < 0.01) || (o.maxX && Math.abs(a.x - w.box.maxX) < 0.01))) continue;
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 0.05) continue;
        const q = quayBox(city, w.level, a, b);
        quay.add(q.x, q.y, q.z, q.sx, q.sy, q.sz, qc, q.ry);
        if (hd) quayLevel.push(w.level);
      }
    }
  }
  // Reeds in the shallows and rocks at the waterline round the lakes (in the decks' batch: no new draw or program).
  lakeShoreDressing(city, deck);
  // One region per block made ~70 sheets: merge them per material in 600 m cells (same shader, world positions).
  group.add(...mergeByCell(sheets, 600));
  // Bridges: a deck wherever a road (with its pavements) crosses a canal or the river.
  for (const w of city.water) {
    if (w.kind === 'lake' || !w.channel) continue;
    const dz = w.channel.maxZ - w.channel.minZ;
    const cz = (w.channel.minZ + w.channel.maxZ) / 2;
    for (const r of city.roadsX) {
      const x0 = Math.max(w.box.minX, r.c - r.width / 2 - SIDEWALK);
      const x1 = Math.min(w.box.maxX, r.c + r.width / 2 + SIDEWALK);
      if (x1 - x0 < 1) continue;
      const top = city.terrain(r.c, cz);
      deck.add((x0 + x1) / 2, top - 0.2, cz, x1 - x0, 0.4, dz, 0x4a4a50);
    }
  }
  // Quay walls and bridge railings (the solids with no building) in stone.
  for (const s of city.solids) {
    if (s.building >= 0 || s.kind !== 'wall' || s.color !== 0x8d7b68) continue;
    const top = s.maxY;
    quay.add((s.box.minX + s.box.maxX) / 2, top - 0.3, (s.box.minZ + s.box.maxZ) / 2, s.box.maxX - s.box.minX, 0.6, s.box.maxZ - s.box.minZ, 0xd2c4ad);
    if (hd) quayLevel.push(-1e4);
  }
  // Quay walls are a few thousand plain boxes along the water: big chunks (a 180 m grid made ~55 draws).
  group.add(quay.buildChunked(BOX, hd ? quayMaterial(uTime) : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), { cast: true, receive: true }, 540));
  group.add(deck.build(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), { cast: true, receive: true }));

  // Interior floors, ceilings, roofs, door frames, awnings, neon, rooftop clutter.
  const floors = new BoxBatch();
  const trim = new BoxBatch();
  const neon = new BoxBatch();
  const blades = new BoxBatch();
  for (const b of city.buildings) {
    const bx = (b.box.minX + b.box.maxX) / 2;
    const bz = (b.box.minZ + b.box.maxZ) / 2;
    const bw = b.box.maxX - b.box.minX;
    const bd = b.box.maxZ - b.box.minZ;
    const by = b.base;
    if (!hd) {
      if (planned(b)) {
        // Room by room: each room's own floor (tiles, carpet, boards), the ceiling at the plan's height.
        b.plan.rooms.forEach((rm, i) => {
          const [x0, z0, x1, z1] = worldRect(b, rm);
          const area = (q: { u0: number; u1: number; d0: number; d1: number }) => (q.u1 - q.u0) * (q.d1 - q.d0);
          const nest = 0.0015 * Math.min(4, b.plan.rooms.filter((o, k) => k !== i && area(o) > area(rm)).length);
          floors.add((x0 + x1) / 2, by + FLOOR_TOP - 0.01 + nest, (z0 + z1) / 2, x1 - x0 + 0.12, 0.02, z1 - z0 + 0.12, rm.role === 'shop' ? floorColor(city, b) : roleFloor(rm.role, rm.seed));
        });
        floors.add(bx, by + b.plan.ceiling - 0.01, bz, bw - 1.2, 0.02, bd - 1.2, 0xeeeae2);
      } else {
        floors.add(bx, by + FLOOR_TOP - 0.01, bz, bw - 1.2, 0.02, bd - 1.2, floorColor(city, b));
        floors.add(bx, by + CEILING - 0.01, bz, bw - 1.2, 0.02, bd - 1.2, 0xeeeae2); // ceiling underside
      }
    }
    if (b.height <= CEILING) floors.add(bx, by + b.height + 0.05, bz, bw, 0.1, bd, 0x555060);
    // Roof parapet + clutter.
    // (Ultra / High: villas and canal houses get their pitched roofs from roofsHD.ts, on eaves, no parapet)
    if (b.style !== 'victorian' && b.style !== 'pagoda' && b.style !== 'pyramid' && !(hd && (b.style === 'mansion' || b.style === 'canalhouse'))) {
      roofCap(b, bx, by + b.height + 0.3, bz, bw + 0.3, 0.6, bd + 0.3, new THREE.Color(b.color).multiplyScalar(0.8).getHex());
      roofCap(b, bx, by + b.height + 0.35, bz, bw - 0.6, 0.62, bd - 0.6, 0x3b3946);
    }
    if (b.roof === 3 && b.height > 30 && b.style !== 'pyramid') {
      trim.add(bx, by + b.height + 6, bz, 0.25, 12, 0.25, 0x999999);
      neon.add(bx, by + b.height + 12.2, bz, 0.5, 0.5, 0.5, 0xff2030);
    }
    // Door frame + awning + neon band on the street face.
    const d = b.door;
    const f = forward(d.facing);
    const r = right(d.facing);
    const ry = d.facing;
    const fx = d.x + f.x * 0.05;
    const fz = d.z + f.z * 0.05;
    const doorGlow = b.neon ?? 0xfff1c9;
    // (Ultra: door cases, shopfronts and lobbies are modelled; no neon outlines or flat awnings.)
    if (!hd) {
      neon.add(fx, by + 2.78, fz, 2.1, 0.08, 0.1, doorGlow, ry);
      neon.add(fx + r.x * 1.0, by + 1.4, fz + r.z * 1.0, 0.08, 2.8, 0.1, doorGlow, ry);
      neon.add(fx - r.x * 1.0, by + 1.4, fz - r.z * 1.0, 0.08, 2.8, 0.1, doorGlow, ry);
    }
    // Steps down to the street where the hill falls away from the door.
    const stepDrop = by - city.terrain(d.x + f.x * 2, d.z + f.z * 2);
    if (stepDrop > 0.15) trim.add(d.x + f.x * 1.2, by - stepDrop / 2, d.z + f.z * 1.2, 2.4, stepDrop, 2.2, 0x9a958c, ry);
    if (!hd && b.interior !== 'apartment' && b.interior !== 'warehouse' && b.interior !== 'office') {
      trim.add(d.x + f.x * 1.0, by + 3.3, d.z + f.z * 1.0, 3.6, 0.12, 2.0, b.neon ?? 0xff5fb8, ry, -0.18);
    }
    if (b.neon !== null) {
      const facadeW = d.side === 'x-' || d.side === 'x+' ? bd : bw;
      for (const y of [CEILING + 0.3, b.height - 0.8]) {
        if (y < CEILING || y > b.height || hd) continue;
        neon.add(d.x + f.x * 0.08, by + y, d.z + f.z * 0.08, facadeW * 0.96, 0.18, 0.08, b.neon, ry);
      }
      if (b.height > 14) {
        // Vertical blade sign at one end of the facade.
        const ox = r.x * (facadeW / 2 - 1.2);
        const oz = r.z * (facadeW / 2 - 1.2);
        const bh = Math.min(b.height - 6, 9);
        if (hd) {
          // A sign cabinet: dark metal box, lit faces on both sides.
          // A slim sign cabinet on two brackets; its faces carry the lettering (lit only after dark).
          const sh2 = Math.min(bh, 6.5);
          const sy2 = by + Math.min(b.height - 2, 11) - (bh - sh2) / 2;
          trim.add(d.x + f.x * 0.75 + ox, sy2, d.z + f.z * 0.75 + oz, 0.24, sh2 + 0.16, 1.06, 0x1c1d20, ry);
          blades.add(d.x + f.x * 0.75 + ox, sy2, d.z + f.z * 0.75 + oz, 0.26, sh2, 0.96, b.neon, ry);
          for (const k of [-1, 1]) trim.add(d.x + f.x * 0.12 + ox, sy2 + k * sh2 * 0.38, d.z + f.z * 0.12 + oz, 0.06, 0.06, 1.2, 0x2a2b2e, ry);
        } else neon.add(d.x + f.x * 0.8 + ox, by + Math.min(b.height - 2, 11), d.z + f.z * 0.8 + oz, 0.25, bh, 1.2, b.neon, ry);
      }
    }
  }
  section = 'stripClub';
  addStripClub(city, group, trim, neon, ranged, hd);
  section = 'dressBuildings';
  group.add(dressBuildings(city, hd ? { uNight, uTime } : undefined));
  section = 'roofsHD';
  if (hd) group.add(buildRoofsHD(city));
  section = 'buildingDetail';
  const detail = hd ? buildingDetail(city, uNight) : null;
  if (detail) group.add(detail);
  section = 'streetDressing';
  if (hd) group.add(buildStreetDressing(city));
  section = 'floors';
  const floorGroup = floors.buildChunked(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.05 }), { cast: false, receive: true }, 120);
  group.add(floorGroup);
  section = 'interiorsHD';
  // Ultra: modelled interiors (interiorsHD.ts) instead of the furniture boxes and flat floors.
  const interiorsHD = hd ? buildInteriorsHD(city, uNight, budget) : null;
  if (interiorsHD) group.add(interiorsHD.group);
  section = 'roofs';
  group.add(roofs.buildChunked(BOX, facadeMat, { cast: true, receive: true }, facadeCell));
  section = 'trim';
  const trimGroup = trim.buildChunked(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 }), { cast: true, receive: true });
  group.add(trimGroup);
  // Door steps, roof masts and clutter: specks past half a kilometre.
  ranged.push(...rangeItems(trimGroup, 500));
  section = 'neon';
  const neonMesh = neon.build(BOX, hd ? nightGlow(uNight, 0.22, 1) : new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), { cast: false, receive: false });
  group.add(neonMesh);
  section = 'blades';
  if (hd) group.add(blades.build(BOX, bladeSignMaterial(uNight), { cast: true, receive: true }));

  const rings: THREE.Mesh[] = [];
  const ringItems: THREE.Object3D[] = [];
  section = 'shopSigns';
  // ---- Shop signs (canvas text) above location doors.
  for (const l of city.locations) {
    const d = l.building.door;
    const f = forward(d.facing);
    const tex = textTexture(l.name.toUpperCase(), LOC_COLORS[l.kind] ?? '#ffffff');
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    sign.position.set(d.x + f.x * 0.35, l.building.base + 3.9, d.z + f.z * 0.35);
    sign.rotation.y = d.facing;
    group.add(sign);
    ranged.push(rangeItem(sign, 260));
    // Floor marker ring at the counter.
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(LOC_COLORS[l.kind] ?? '#ffffff'), transparent: true, opacity: 0.8, toneMapped: false }));
    ring.position.set(l.x, l.building.base + 0.12, l.z);
    rings.push(ring);
    group.add(ring);
    // (inside: seen only through the shop's door, culled like the rooms: renderer cullInteriors)
    (ring as unknown as { boundingSphere: THREE.Sphere }).boundingSphere = new THREE.Sphere(ring.position.clone(), 1.2);
    ring.userData.doors = packDoors([l.building]);
    ringItems.push(ring);
    // Gas pump at the kerb outside every store.
    if (l.kind === 'store') {
      const side = { x: -Math.cos(d.facing), z: Math.sin(d.facing) };
      const px = d.x + f.x * (SIDEWALK - 0.7) + side.x * 2.6;
      const pz = d.z + f.z * (SIDEWALK - 0.7) + side.z * 2.6;
      const gy = city.groundHeight(px, pz);
      const pump = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.7, 0.45), new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.5 }));
      pump.position.set(px, gy + 0.85, pz);
      pump.rotation.y = d.facing;
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.35), new THREE.MeshBasicMaterial({ color: 0xffd166, toneMapped: false }));
      screen.position.set(0, 0.35, 0.23);
      pump.add(screen);
      const hose = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 0.08), new THREE.MeshStandardMaterial({ color: 0x111111 }));
      hose.position.set(0.4, -0.1, 0);
      pump.add(hose);
      group.add(pump);
      // A 1.7 m box: a few pixels past 400 m (it was drawn to the far plane, three draws a pump).
      ranged.push(rangeItem(pump, 400));
    }
  }

  section = 'fireEscapes';
  // ---- Fire escapes: ladder, landings / stair flights / a cage, the gooseneck over the parapet and the arrival on the roof (roofView.ts).
  const roofLayoutList = roofLayouts(city);
  const escGroup = buildFireEscapes(city, !hd && !barkLite, roofLayoutList, {
    glow: hd ? nightGlow(uNight, 0.12, 1.4) : new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
  });
  escGroup.name = 'fireEscapes';
  group.add(escGroup);
  // (the small parts carry their own, shorter range)
  for (const c of escGroup.children) ranged.push(rangeItem(c, (c.userData.range as number | undefined) ?? 450));
  // Low / High: the roof dressing as plain boxes (Ultra's buildingDetail draws the same layout in detail).
  if (!hd) group.add(buildRoofsLite(city, roofLayoutList));

  section = 'metro';
  // ---- Metro entrances: a stairwell with railings and a lit sign.
  const metroHD = hd
    ? { stone: new THREE.MeshStandardMaterial({ color: 0x55575a, roughness: 0.7 }), steel: new THREE.MeshStandardMaterial({ color: 0x8d9296, roughness: 0.35, metalness: 0.8 }) }
    : null;
  const metroLite = { stone: new THREE.MeshStandardMaterial({ color: 0x6a6c70, roughness: 0.8 }) };
  // The stairwell below (metroStairs.ts; the terrain cuts the opening): one instanced batch for every
  // entrance. Ultra: one material (tiles, steel, lamp, fade into the dark); High / Low: plain boxes
  // with the fade baked in, the lamps in a second batch.
  const stairs = new BoxBatch();
  const stairLamps = new BoxBatch();
  const aStair = hd ? stairs.attr('aStair', 4) : null;
  for (const st of metroStations(city)) {
    // On a slope the stairwell sits at the opening's lowest corner, so its walls never break the pavement.
    let gy = city.groundHeight(st.x, st.z);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) gy = Math.min(gy, city.groundHeight(st.x + sx * (HOLE_X + 0.2), st.z + sz * (HOLE_Z + 0.2)));
    buildStairwell((x, y, z, sx, sy, sz, color, kind, rx = 0) => {
      if (!hd && kind === StairKind.Lamp) {
        stairLamps.add(st.x + x, gy + y, st.z + z, sx, sy, sz, color, 0, rx);
        return;
      }
      const f = hd ? 1 : stairFade(y, z, x);
      const c = hd ? color : new THREE.Color(color).multiplyScalar(f).getHex();
      stairs.add(st.x + x, gy + y, st.z + z, sx, sy, sz, c, 0, rx);
      aStair?.push(kind, st.x, st.z, gy);
    }, hd);
  }
  group.add(stairs.build(BOX, hd ? metroStairMaterial(uNight) : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 }), { cast: true, receive: true }));
  if (stairLamps.count) group.add(stairLamps.build(BOX, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), { cast: false, receive: false }));
  for (const st of metroStations(city)) {
    const gy = city.groundHeight(st.x, st.z);
    const g = new THREE.Group();
    const rail = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.5, metalness: 0.6 });
    const put = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(BOX, m);
      o.scale.set(w, h, d);
      o.position.set(x, y, z);
      g.add(o);
    };
    if (hd) {
      // Ultra: a granite upstand round the stairwell, steel posts and a tube handrail.
      const kerb = metroHD!.stone;
      for (const sx of [-1, 1]) put(kerb, 0.22, 0.3, 3.1, sx * 1.0, 0.15, 0);
      put(kerb, 2.22, 0.3, 0.22, 0, 0.15, -1.5);
      for (const sx of [-1, 1]) {
        for (const z of [-1.45, -0.5, 0.5, 1.45]) put(metroHD!.steel, 0.05, 0.9, 0.05, sx * 1.0, 0.75, z);
        put(metroHD!.steel, 0.06, 0.06, 2.96, sx * 1.0, 1.2, 0);
      }
      for (const x of [-0.5, 0.5]) put(metroHD!.steel, 0.05, 0.9, 0.05, x, 0.75, -1.5);
      put(metroHD!.steel, 2.0, 0.06, 0.06, 0, 1.2, -1.5);
    } else {
      // High / Low: the same railing as Ultra in plain boxes (it was three solid black panels a metre
      // high that hid the stairwell): a stone upstand, posts and a top rail you see the steps through.
      const kerb = metroLite.stone;
      for (const sx of [-1, 1]) put(kerb, 0.22, 0.3, 3.1, sx * 1.0, 0.15, 0);
      put(kerb, 2.22, 0.3, 0.22, 0, 0.15, -1.5);
      for (const sx of [-1, 1]) {
        for (const z of [-1.45, 0, 1.45]) put(rail, 0.06, 0.9, 0.06, sx * 1.0, 0.75, z);
        put(rail, 0.07, 0.07, 2.96, sx * 1.0, 1.2, 0);
        put(rail, 0.035, 0.035, 2.9, sx * 1.0, 0.75, 0);
      }
      put(rail, 2.0, 0.07, 0.07, 0, 1.2, -1.5);
      put(rail, 2.0, 0.035, 0.035, 0, 0.75, -1.5);
    }
    // Two single-sided signs back to back, so the text reads correctly from both sides.
    const signTex = textTexture('M ' + st.name.toUpperCase(), hd ? '#e8f4ff' : '#18f0ff', hd ? 'rgba(18,44,88,1)' : undefined);
    const signMat = hd ? nightGlow(uNight, 0.55, 0.9) : new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false });
    if (hd) signMat.map = signTex;
    if (hd) put(metroHD!.steel, 2.75, 0.8, 0.1, 0, 2.4, -1.5);
    for (const flip of [0, Math.PI]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), signMat);
      sign.scale.set(2.6, 0.65, 1);
      sign.position.set(0, 2.4, -1.5 + (flip ? -1 : 1) * (hd ? 0.056 : 0.01));
      sign.rotation.y = flip;
      g.add(sign);
    }
    const post = new THREE.Mesh(BOX, rail);
    post.scale.set(0.08, 2.1, 0.08);
    post.position.set(0, 1.05, -1.5);
    g.add(post);
    g.position.set(st.x, gy, st.z);
    // One mesh per material (it was ~25 boxes), and only drawn within 250 m.
    mergeStatic(g);
    group.add(g);
    ranged.push(rangeItem(g, 250));
  }

  section = 'fort';
  // ---- Fort Bayview: chain-link fence, posts, a guard booth and a sign at the gate.
  if (city.base) {
    const fenceMat = hd ? chainLinkMaterial() : new THREE.MeshStandardMaterial({ color: 0x9aa39a, roughness: 0.6, metalness: 0.5, transparent: true, opacity: 0.55 });
    const postMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
    const posts = new BoxBatch();
    for (const f of city.base.fences.flatMap((q) => fencePieces(q))) {
      const cx = (f.minX + f.maxX) / 2;
      const cz = (f.minZ + f.maxZ) / 2;
      const gy = city.terrain(cx, cz);
      const mesh = new THREE.Mesh(BOX, fenceMat);
      // (Ultra: the mesh is a single sheet; a thick box would draw the weave twice, offset.)
      mesh.scale.set(hd ? Math.max(0.01, f.maxX - f.minX) * (f.maxX - f.minX > f.maxZ - f.minZ ? 1 : 0.02) : f.maxX - f.minX, 3, hd ? Math.max(0.01, f.maxZ - f.minZ) * (f.maxZ - f.minZ > f.maxX - f.minX ? 1 : 0.02) : f.maxZ - f.minZ);
      mesh.position.set(cx, gy + 1.5, cz);
      group.add(mesh);
      const len = Math.max(f.maxX - f.minX, f.maxZ - f.minZ);
      const alongX = f.maxX - f.minX > f.maxZ - f.minZ;
      for (let t = 0; t <= len; t += 4) {
        const px = alongX ? f.minX + t : cx;
        const pz = alongX ? cz : f.minZ + t;
        if (hd) posts.add(px, city.terrain(px, pz) + 1.7, pz, 0.07, 3.4, 0.07, 0x8b908e);
        else posts.add(px, city.terrain(px, pz) + 1.65, pz, 0.15, 3.3, 0.15, 0x4b5320);
      }
      if (hd) {
        // Galvanised top and bottom rails, and three strands of barbed wire on top.
        const ex = alongX ? len : 0.05;
        const ez = alongX ? 0.05 : len;
        posts.add(cx, gy + 3.0, cz, ex, 0.05, ez, 0x8b908e);
        posts.add(cx, gy + 0.08, cz, ex, 0.04, ez, 0x6f7472);
        for (const h of [3.2, 3.3, 3.4]) posts.add(cx, gy + h, cz, alongX ? len : 0.015, 0.015, alongX ? 0.015 : len, 0x55595a);
      }
    }
    group.add(posts.build(BOX, postMat, { cast: true, receive: false }));
    const bt = city.base.booth;
    const booth = new THREE.Mesh(BOX, new THREE.MeshStandardMaterial({ color: 0x6b705c, roughness: 0.8 }));
    booth.scale.set(2.2, 2.6, 2.2);
    booth.position.set(bt.x, city.terrain(bt.x, bt.z) + 1.3, bt.z);
    group.add(booth);
    if (hd) {
      // Guard booth: a window band all round under an overhanging flat roof.
      const by = city.terrain(bt.x, bt.z);
      const glassM = new THREE.MeshStandardMaterial({ color: 0x1c2428, roughness: 0.15, metalness: 0.1 });
      const roofM = new THREE.MeshStandardMaterial({ color: 0x3d4036, roughness: 0.7 });
      const win = new THREE.Mesh(BOX, glassM);
      win.scale.set(2.24, 1.0, 2.24);
      win.position.set(bt.x, by + 1.75, bt.z);
      group.add(win);
      const roof = new THREE.Mesh(BOX, roofM);
      roof.scale.set(2.9, 0.18, 2.9);
      roof.position.set(bt.x, by + 2.69, bt.z);
      roof.castShadow = true;
      group.add(roof);
    }
    const g = city.base.gate;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: textTexture('FORT BAYVIEW - RESTRICTED', '#e9edc9'), toneMapped: false }));
    sign.scale.set(7, 1.2, 1);
    sign.position.set(g.x, city.terrain(g.x, g.z) + 4, g.z - 0.4);
    sign.rotation.y = Math.PI;
    group.add(sign);
    // (The yard's ground, roads and aprons are painted on the terrain: planPaint.ts.)
    const rg = city.base.rearGate;
    const rear = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sign.material);
    rear.scale.set(7, 1.2, 1);
    rear.position.set(rg.x + 0.4, city.terrain(rg.x, rg.z) + 4, rg.z);
    rear.rotation.y = Math.PI / 2;
    group.add(rear);
    // Guard towers, the barracks, containers and sandbag walls (military.ts structures: the sim's
    // solids, drawn at exactly their boxes), and floodlight masts.
    const fort = new BoxBatch();
    for (const s of city.base.structures) {
      const w = s.box.maxX - s.box.minX;
      const d = s.box.maxZ - s.box.minZ;
      const x = (s.box.minX + s.box.maxX) / 2;
      const z = (s.box.minZ + s.box.maxZ) / 2;
      const gy = city.terrain(x, z);
      if (s.kind === 'fueltank') {
        // A round tank: an octagon (two boxes, one turned 45 degrees), a domed cap and a ladder.
        const r = Math.min(w, d) / 2;
        for (const a of [0, Math.PI / 4]) fort.add(x, gy + s.h / 2 - 0.5, z, r * 1.68, s.h + 1, r * 1.68, s.color, a);
        fort.add(x, gy + s.h + 0.25, z, r * 1.2, 0.5, r * 1.2, 0xa9a896, Math.PI / 8);
        fort.add(x, gy + s.h / 2, z - r * 0.86, 0.5, s.h, 0.08, 0x55595a);
        continue;
      }
      fort.add(x, gy + s.h / 2 - 0.5, z, w, s.h + 1, d, s.color);
      // Doors (and the hangar's big sliding doors) on the side they face.
      if (s.facing !== undefined) {
        const fx = Math.sin(s.facing);
        const fz = Math.cos(s.facing);
        const across = Math.abs(fz) > 0.5 ? w : d;
        const out = (Math.abs(fz) > 0.5 ? d : w) / 2 + 0.04;
        const dw = s.kind === 'hangar' ? across * 0.8 : s.kind === 'workshop' ? 5 : s.kind === 'hq' ? 3.2 : 1.4;
        const dh = s.kind === 'hangar' ? s.h * 0.8 : s.kind === 'workshop' ? 4.2 : 2.4;
        const n = s.kind === 'barracks' ? 3 : s.kind === 'workshop' ? 3 : 1;
        for (let k = 0; k < n; k++) {
          const off = n === 1 ? 0 : (k - (n - 1) / 2) * (across / n);
          const px = x + fx * out + (Math.abs(fz) > 0.5 ? off : 0);
          const pz = z + fz * out + (Math.abs(fz) > 0.5 ? 0 : off);
          fort.add(px, gy + dh / 2, pz, Math.abs(fz) > 0.5 ? dw : 0.08, dh, Math.abs(fz) > 0.5 ? 0.08 : dw, s.kind === 'hangar' || s.kind === 'workshop' ? 0x4a4d40 : 0x2f3128);
        }
      }
      if (s.kind === 'hangar') {
        // A curved roof: three stepped slabs along its length (Ultra / High: a barrel vault, roofsHD.ts).
        if (!hd) for (const [k, f] of [[0, 0.85], [1, 0.55], [2, 0.22]] as const) fort.add(x, gy + s.h + 0.45 + k * 0.9, z, w * f + 0.4, 0.9, d + 0.4, 0x5a5e4c);
      } else if (s.kind === 'hq') {
        // A roof slab, a dark window band round each floor and a porch over the door.
        fort.add(x, gy + s.h + 0.15, z, w + 0.6, 0.3, d + 0.6, 0x4a4d40);
        for (const y of [2.2, 5.6]) fort.add(x, gy + y, z, w + 0.06, 1.1, d + 0.06, 0x2b3236);
        const fx = Math.sin(s.facing ?? 0);
        const fz = Math.cos(s.facing ?? 0);
        fort.add(x + fx * (w / 2 + 1.5), gy + 3, z + fz * (d / 2 + 1.5), Math.abs(fx) > 0.5 ? 3 : 5, 0.25, Math.abs(fx) > 0.5 ? 5 : 3, 0x4a4d40);
      } else if (s.kind === 'shelter' || s.kind === 'workshop') fort.add(x, gy + s.h + 0.1, z, w + 1.2, 0.2, d + 1.2, 0x4a4d40);
      if (s.kind === 'tower') {
        // A rail round the top and a roof on four posts over the guard.
        for (const [ox, oz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) fort.add(x + ox * (w / 2 - 0.1), gy + s.h + 1.2, z + oz * (d / 2 - 0.1), 0.12, 2.4, 0.12, 0x3d4036);
        fort.add(x, gy + s.h + 2.45, z, w + 0.5, 0.15, d + 0.5, 0x3d4036);
        fort.add(x, gy + s.h + 0.5, z - d / 2 + 0.05, w, 0.08, 0.08, 0x3d4036);
        fort.add(x, gy + s.h + 0.5, z + d / 2 - 0.05, w, 0.08, 0.08, 0x3d4036);
        fort.add(x - w / 2 + 0.05, gy + s.h + 0.5, z, 0.08, 0.08, d, 0x3d4036);
        fort.add(x + w / 2 - 0.05, gy + s.h + 0.5, z, 0.08, 0.08, d, 0x3d4036);
      } else if (s.kind === 'barracks' && !hd) fort.add(x, gy + s.h + 0.1, z, w + 0.6, 0.2, d + 0.6, 0x4a4d40);
      else if (s.kind === 'container') for (let k = -2; k <= 2; k++) fort.add(x + (w > d ? k * w * 0.2 : 0), gy + s.h / 2, z + (w > d ? 0 : k * d * 0.2), w > d ? 0.06 : w + 0.04, s.h - 0.1, w > d ? d + 0.04 : 0.06, 0x2a2a2a);
    }
    // The flag in front of the HQ.
    const fl = city.base.flag;
    const fy = city.terrain(fl.x, fl.z);
    fort.add(fl.x, fy + 5, fl.z, 0.14, 10, 0.14, 0xc9ccc4);
    fort.add(fl.x + 1.1, fy + 9.2, fl.z, 2.1, 1.3, 0.04, 0x2e5e3a);
    const door = city.base.barracksDoor;
    fort.add(door.x - 0.75, city.terrain(door.x, door.z) + 1.05, door.z, 0.08, 2.1, 1.2, 0x2f3128);
    const lamps = new BoxBatch();
    for (const f of city.base.floodlights) {
      const gy = city.terrain(f.x, f.z);
      if (f.h < 7.5) fort.add(f.x, gy + f.h / 2, f.z, 0.18, f.h, 0.18, 0x55595a);
      const a = Math.atan2(f.lx - f.x, f.lz - f.z);
      lamps.add(f.x + Math.sin(a) * 0.3, gy + f.h + 0.2, f.z + Math.cos(a) * 0.3, 0.9, 0.5, 0.35, 0xfff2c4, a);
    }
    group.add(fort.build(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), { cast: true, receive: true }));
    // Lamp heads glow at night (Ultra: dim by day); their light is the ground pools below (High) or
    // a lamp in lampHeads (Ultra), over the pools the guards see in (military.ts floodlights).
    group.add(lamps.build(BOX, hd ? nightGlow(uNight, 0.35, 1.6) : new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), { cast: false, receive: false }));
  }

  section = 'busShelters';
  // ---- Bus stop shelters.
  // Ultra: a modern shelter: slim dark frame, clear glass, a lit advertising panel at one end.
  const shelterHD = hd
    ? {
      frame: new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.45, metalness: 0.6 }),
      glass: new THREE.MeshStandardMaterial({ color: 0xd6e0e4, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.2, depthWrite: false }),
      ads: [0, 1, 2, 3].map((k) => posterMaterial(uNight, k)),
      flag: new THREE.MeshStandardMaterial({ color: 0x1d3f6e, roughness: 0.5 }),
    }
    : null;
  const shelterLo = {
    frame: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.4 }),
    back: new THREE.MeshStandardMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.35, roughness: 0.1 }),
    sign: glow(0x18f0ff),
  };
  let shelterN = 0;
  // Ultra: every shelter's parts go into one instanced batch per material (built from separate
  // meshes they were ~200 draw calls in view and ~750 in the shadow map).
  const shelterBatches = new Map<THREE.Material, BoxBatch>();
  for (const st of busStops(city)) {
    const gy = city.groundHeight(st.sx, st.sz);
    if (shelterHD) {
      const ry = Math.atan2(st.x - st.sx, st.z - st.sz);
      const c = Math.cos(ry);
      const s = Math.sin(ry);
      const part = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) => {
        let b = shelterBatches.get(m);
        if (!b) shelterBatches.set(m, (b = new BoxBatch()));
        b.add(st.sx + x * c + z * s, gy + y, st.sz - x * s + z * c, w, h, d, 0xffffff, ry);
      };
      part(shelterHD.frame, 3.4, 0.08, 1.5, 0, 2.48, -0.05);
      part(shelterHD.glass, 3.3, 0.03, 1.4, 0, 2.43, -0.05);
      for (const x of [-1.65, 0, 1.65]) part(shelterHD.frame, 0.07, 2.45, 0.07, x, 1.22, -0.68);
      for (const x of [-1.65, 1.65]) part(shelterHD.frame, 0.07, 2.45, 0.07, x, 1.22, 0.55);
      part(shelterHD.glass, 1.6, 2.1, 0.02, -0.82, 1.2, -0.68);
      // Ad panel: a lit box at one end, glass on the other side.
      part(shelterHD.frame, 1.62, 2.2, 0.16, 0.82, 1.22, -0.68);
      part(shelterHD.ads[shelterN++ % 4], 1.42, 1.95, 0.17, 0.82, 1.22, -0.68);
      part(shelterHD.glass, 0.02, 2.1, 1.2, -1.65, 1.2, -0.06);
      part(shelterHD.frame, 1.8, 0.06, 0.38, -0.6, 0.48, -0.45);
      for (const x of [-1.3, 0.1]) part(shelterHD.frame, 0.05, 0.45, 0.05, x, 0.24, -0.45);
      // Stop flag on a pole at the kerb end.
      part(shelterHD.frame, 0.06, 2.8, 0.06, 2.1, 1.4, 0.5);
      part(shelterHD.flag, 0.04, 0.5, 0.42, 2.1, 2.55, 0.5);
      continue;
    }
    // Low / High: the simple shelter, batched the same way (it was a group of 4 meshes, each shelter
    // with its own materials: ~250-700 draws in view).
    const ry = Math.atan2(st.x - st.sx, st.z - st.sz);
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    const part = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) => {
      let b = shelterBatches.get(m);
      if (!b) shelterBatches.set(m, (b = new BoxBatch()));
      b.add(st.sx + x * c + z * s, gy + y, st.sz - x * s + z * c, w, h, d, 0xffffff, ry);
    };
    part(shelterLo.frame, 3.2, 0.12, 1.4, 0, 2.5, 0);
    part(shelterLo.back, 3.2, 2.2, 0.06, 0, 1.25, -0.65);
    part(shelterLo.frame, 2.4, 0.1, 0.45, 0, 0.5, -0.35);
    part(shelterLo.sign, 0.5, 0.5, 0.06, 1.8, 2.3, 0.4);
  }
  for (const [m, b] of shelterBatches) {
    const glass = shelterHD && m === shelterHD.glass;
    // (The simple shelters never cast or received shadows.)
    const chunks = b.buildChunked(BOX, m, shelterHD ? { cast: !glass, receive: true } : { cast: false, receive: false });
    group.add(chunks);
    // A shelter is a few pixels past ~300 m: each chunk was a draw per material out to the far plane.
    ranged.push(...rangeItems(chunks, 300));
  }

  section = 'streetHD';
  // ---- Traffic lights: a head on the near-right corner of every approach.
  // Ultra: modelled street furniture, trees and signals (streetHD.ts) replace the boxes below.
  const propInstances = new Map<number, PropInstance[]>();
  const street = hd ? buildStreetHD(city, propInstances, uNight) : null;
  if (street) group.add(street.group);
  const poles = new BoxBatch();
  const lampSlots: { node: number; axis: TravelAxis; color: 'red' | 'amber' | 'green' }[] = street ? street.slots : [];
  const lamps = new BoxBatch();
  // Signal poles can be knocked down (by a tank): tagged after the props, as in knockdown.ts.
  poles.registry = propInstances;
  lamps.registry = propInstances;
  lamps.hideTagged = true;
  let signalTag = city.props.length;
  // (City.signals: every approach to every junction with lights, in the order knockdown.ts tags them.)
  if (!street) for (const s of city.signals()) {
    {
      poles.tag = lamps.tag = signalTag++;
      const n = { id: s.node };
      const { ux, uz, axis } = s;
      const h = Math.atan2(ux, uz);
      const rr = right(h);
      const px = s.x;
      const pz = s.z;
      const gy = city.terrain(px, pz);
      poles.add(px, gy + 2.6, pz, 0.18, 5.2, 0.18, 0x2a2a30);
      // Arm reaching over the road.
      const armLen = s.half;
      poles.add(px - rr.x * armLen / 2, gy + 5.1, pz - rr.z * armLen / 2, Math.abs(rr.x) * armLen + 0.15, 0.14, Math.abs(rr.z) * armLen + 0.15, 0x2a2a30);
      const hx = px - rr.x * (armLen - 0.5);
      const hz = pz - rr.z * (armLen - 0.5);
      poles.add(hx, gy + 4.4, hz, 0.45, 1.4, 0.45, 0x16161a);
      (['red', 'amber', 'green'] as const).forEach((c, i) => {
        lamps.add(hx - ux * 0.24, gy + 4.85 - i * 0.43, hz - uz * 0.24, 0.3, 0.3, 0.06, 0x222222, h);
        lampSlots.push({ node: n.id, axis, color: c });
      });
    }
  }
  if (!street) group.add(poles.build(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.4 }), { cast: true, receive: false }));
  const lampMesh = street ? street.trafficLens : lamps.build(BOX, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), { cast: false, receive: false });
  if (!street) group.add(lampMesh);

  section = 'props';
  // ---- Props: street lamps, palms, hydrants, benches.
  const lampPole = new BoxBatch();
  const bulbs = new BoxBatch();
  const trunks = new BoxBatch();
  // High: a cheap procedural bark on the trunks (bark.ts barkLiteMaterial: 0 street tree, 1 palm).
  const aBarkK = barkLite ? trunks.attr('aBarkK', 1) : null;
  const fronds = new BoxBatch();
  const small = new BoxBatch();
  const crowns = new BoxBatch();
  // Palms only along the waterfront and in Mission Flats; elsewhere, street trees.
  const palmy = (x: number, z: number) => {
    const id = city.districtAt(x, z).id;
    return id === 'strip' || id === 'coral';
  };
  for (const b of [lampPole, bulbs, trunks, fronds, small, crowns]) b.registry = propInstances;
  if (!street) city.props.forEach((p, pi) => {
    for (const b of [lampPole, bulbs, trunks, fronds, small, crowns]) b.tag = pi;
    const gy = city.groundHeight(p.x, p.z);
    if (p.kind === 'lamp') {
      lampPole.add(p.x, gy + 3.5, p.z, 0.16, 7, 0.16, 0x3a3a44);
      const f = forward(p.rot);
      lampPole.add(p.x - f.x * 0.9, gy + 6.95, p.z - f.z * 0.9, Math.abs(f.x) * 1.8 + 0.12, 0.12, Math.abs(f.z) * 1.8 + 0.12, 0x3a3a44);
      bulbs.add(p.x - f.x * 1.7, gy + 6.8, p.z - f.z * 1.7, 0.5, 0.18, 0.5, 0xffd9a0);
    } else if (p.kind === 'palm' && !palmy(p.x, p.z)) {
      // Street tree (plane / ficus): trunk + leafy crown.
      const h = 5 + Math.abs(Math.sin(p.rot * 5)) * 2.5;
      trunks.add(p.x, gy + h / 2, p.z, 0.25, h, 0.25, barkLite ? 0x8a8170 : 0x6b5440);
      aBarkK?.push(0);
      crowns.add(p.x, gy + h + 0.6, p.z, 2.4 + Math.abs(Math.sin(p.rot * 3)), 2 + Math.abs(Math.cos(p.rot * 2)), 2.4 + Math.abs(Math.sin(p.rot * 7)), [0x3d6b35, 0x4a7d3a, 0x56853f][Math.floor(Math.abs(p.rot * 10)) % 3]);
    } else if (p.kind === 'palm') {
      const lean = 0.12 + (Math.abs(Math.sin(p.rot * 3)) * 0.12);
      const lx = Math.sin(p.rot) * lean;
      const lz = Math.cos(p.rot) * lean;
      const h = 7 + Math.abs(Math.sin(p.rot * 7)) * 4;
      for (let i = 0; i < 4; i++) {
        const t = (i + 0.5) / 4;
        trunks.add(p.x + lx * h * t * t, gy + h * t, p.z + lz * h * t * t, 0.42 - i * 0.05, h / 4 + 0.1, 0.42 - i * 0.05, barkLite ? 0x8f8a80 : i % 2 ? 0x8b6a45 : 0x7a5c3c, 0, lz * 1.5 * t, -lx * 1.5 * t);
        aBarkK?.push(1);
      }
      const tx = p.x + lx * h;
      const tz = p.z + lz * h;
      for (let k = 0; k < 7; k++) {
        const a = p.rot + (k / 7) * Math.PI * 2;
        fronds.add(tx + Math.sin(a) * 1.4, gy + h - 0.2, tz + Math.cos(a) * 1.4, 0.9, 0.08, 3.2, k % 2 ? 0x2f9e44 : 0x3cb554, a, 0.45);
      }
      fronds.add(tx, gy + h + 0.1, tz, 0.6, 0.5, 0.6, 0x6b4f2a);
    } else if (p.kind === 'hydrant') {
      small.add(p.x, gy + 0.4, p.z, 0.3, 0.8, 0.3, 0xe63946);
    } else if (p.kind === 'bin') {
      small.add(p.x, gy + 0.5, p.z, 0.55, 1.0, 0.55, 0x2f3e46, p.rot);
      small.add(p.x, gy + 1.03, p.z, 0.6, 0.06, 0.6, 0x52796f, p.rot);
    } else if (p.kind === 'newsbox') {
      small.add(p.x, gy + 0.55, p.z, 0.5, 1.1, 0.45, [0x1d4ed8, 0xdc2626, 0xf59e0b][Math.floor(Math.abs(p.x)) % 3], p.rot);
      small.add(p.x, gy + 0.8, p.z, 0.4, 0.3, 0.47, 0xe0f2fe, p.rot);
    } else if (p.kind === 'mailbox') {
      small.add(p.x, gy + 0.6, p.z, 0.5, 1.2, 0.5, 0x1e3a8a, p.rot);
      small.add(p.x, gy + 1.25, p.z, 0.5, 0.12, 0.5, 0x1e40af, p.rot);
    } else if (p.kind === 'planter') {
      small.add(p.x, gy + 0.3, p.z, 1.2, 0.6, 0.6, 0x9c6644, p.rot);
      small.add(p.x, gy + 0.75, p.z, 1.0, 0.5, 0.5, 0x52b788, p.rot);
    } else if (p.kind === 'bikerack') {
      for (let k = -1; k <= 1; k++) small.add(p.x + Math.cos(p.rot) * k * 0.6, gy + 0.45, p.z - Math.sin(p.rot) * k * 0.6, 0.06, 0.9, 0.6, 0x9ca3af, p.rot);
    } else if (p.kind === 'cafe') {
      small.add(p.x, gy + 0.72, p.z, 0.8, 0.05, 0.8, 0xf1faee, p.rot);
      small.add(p.x, gy + 0.36, p.z, 0.08, 0.72, 0.08, 0x333333, p.rot);
      small.add(p.x, gy + 2.2, p.z, 2.0, 0.08, 2.0, [0xe63946, 0x2a9d8f, 0xf4a261][Math.floor(Math.abs(p.z)) % 3], p.rot);
      small.add(p.x, gy + 1.4, p.z, 0.05, 1.6, 0.05, 0xdddddd, p.rot);
      for (const s of [-1, 1]) small.add(p.x + Math.cos(p.rot) * s * 0.7, gy + 0.45, p.z - Math.sin(p.rot) * s * 0.7, 0.4, 0.06, 0.4, 0x6b4f3a, p.rot);
    } else if (p.kind === 'stall') {
      small.add(p.x, gy + 0.5, p.z, 2.0, 1.0, 1.0, 0x8b5e3c, p.rot);
      small.add(p.x, gy + 1.05, p.z, 1.9, 0.1, 0.9, [0xffd166, 0xef476f, 0x06d6a0, 0xf78c6b][Math.floor(Math.abs(p.x + p.z)) % 4], p.rot);
      small.add(p.x, gy + 2.3, p.z, 2.3, 0.08, 1.4, 0xd62828, p.rot);
      for (const s of [-1, 1]) small.add(p.x + Math.cos(p.rot) * s * 1.05, gy + 1.15, p.z - Math.sin(p.rot) * s * 1.05, 0.06, 2.3, 0.06, 0x333333, p.rot);
    } else if (p.kind === 'cart') {
      small.add(p.x, gy + 0.6, p.z, 1.6, 0.9, 0.8, 0xf1faee, p.rot);
      small.add(p.x, gy + 2.0, p.z, 1.9, 0.06, 1.2, 0x219ebc, p.rot);
      small.add(p.x, gy + 1.4, p.z, 0.05, 1.3, 0.05, 0xdddddd, p.rot);
      small.add(p.x, gy + 0.25, p.z, 0.15, 0.5, 0.15, 0x222222, p.rot);
    } else {
      small.add(p.x, gy + 0.45, p.z, 2.2, 0.12, 0.6, 0x8b5e3c, p.rot);
      small.add(p.x, gy + 0.22, p.z, 2.0, 0.44, 0.1, 0x333333, p.rot);
    }
  });
  const metal = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.5 });
  // Props are in view everywhere: big chunks (180 m made ~200-400 draws in view on High).
  const PROP_CELL = 540;
  if (!street) {
  group.add(lampPole.buildChunked(BOX, metal, { cast: true, receive: false }, PROP_CELL));
  group.add(bulbs.buildChunked(BOX, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), { cast: false, receive: false }, PROP_CELL));
  group.add(trunks.buildChunked(CYL, barkLite ? barkLiteMaterial() : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), { cast: true, receive: false }, PROP_CELL));
  group.add(fronds.buildChunked(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide }), { cast: true, receive: false }, PROP_CELL));
  group.add(small.buildChunked(BOX, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), { cast: true, receive: false }, PROP_CELL));
  group.add(crowns.buildChunked(new THREE.IcosahedronGeometry(0.5, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), { cast: true, receive: false }, PROP_CELL));
  }
  section = 'landmarks';
  group.add(buildLandmarks(city, hd ? { uNight, uTime } : undefined));
  section = 'pools';
  // Warm pools of light under lamps (cheap fake: additive discs).
  const pool = new BoxBatch();
  pool.registry = propInstances;
  pool.hideTagged = true;
  if (!street) city.props.forEach((p, pi) => {
    if (p.kind !== 'lamp') return;
    pool.tag = pi;
    const f = forward(p.rot);
    pool.add(p.x - f.x * 1.7, city.groundHeight(p.x - f.x * 1.7, p.z - f.z * 1.7) + 0.1, p.z - f.z * 1.7, 9, 1, 9, 0xffb860);
  });
  // Fort Bayview's floodlights: their pools are where a guard sees as far at night as by day.
  pool.tag = -1;
  if (!street && city.base) for (const f of city.base.floodlights) pool.add(f.lx, city.groundHeight(f.lx, f.lz) + 0.12, f.lz, f.r * 2, 1, f.r * 2, 0xfff0c8);
  const poolGeo = new THREE.CircleGeometry(0.5, 20).rotateX(-Math.PI / 2);
  const poolMat = street ? street.poolMat : new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  if (!street) group.add(pool.build(poolGeo, poolMat, { cast: false, receive: false }));
  // Ultra: the ground shader lights the street under every lamp, so the painted pools go.
  if (street) street.poolMat.visible = false;


  section = 'beach';
  // ---- Beach, lifeguard towers, ocean.
  const beach = city.beach;

  // (the white legs and roofs of all four towers are one mesh: they were 20 draws whenever the beach was in view)
  const whites: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const z = beach.minZ + 60 + i * ((beach.maxZ - beach.minZ - 120) / 3);
    const x = Math.max(beach.minX + 8, city.coastX(z) - 14);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      whites.push(BOX.clone().scale(0.15, 2.6, 0.15).translate(x + sx * 0.9, 1.3, z + sz * 0.9));
    }
    const hut = new THREE.Mesh(BOX, mat([0xff5fb8, 0x18f0ff, 0xfff04f, 0x2ef2a0][i]));
    hut.scale.set(2.4, 1.8, 2.4);
    hut.position.set(x, 3.4, z);
    hut.castShadow = true;
    group.add(hut);
    whites.push(CONE.clone().scale(2, 1, 2).translate(x, 4.8, z));
  }
  group.add(new THREE.Mesh(mergeGeometries(whites), mat(0xffffff)));
  for (const g of whites) g.dispose();
  // The bay: a sheet whose west edge follows the curve of the coast (10 m inland, under the sand).
  // (with the outlands it runs on past their coast to the north and south: same vertex spacing)
  const seaD = hd ? D + 900 + 2 * OUT_REACH : D + 900;
  const oceanGeo = new THREE.PlaneGeometry(900, seaD, 90, Math.round((180 * seaD) / (D + 900))).rotateX(-Math.PI / 2);
  {
    const op = oceanGeo.attributes.position as THREE.BufferAttribute;
    // Metres out from the sheet's inland edge (10 m inland of the coast): the swell dies away in the shallows.
    const shore = new Float32Array(op.count);
    for (let i = 0; i < op.count; i++) {
      const wz = op.getZ(i) + cz;
      const u = op.getX(i) + 450; // 0..900 from the shore out
      op.setX(i, city.coastX(wz) - 10 + u - (beach.maxX + 450 - 10));
      shore[i] = u;
    }
    oceanGeo.setAttribute('aShore', new THREE.BufferAttribute(shore, 1));
  }
  const oceanMat = hd
    ? waterMaterial({ color: 0x0b2630, bank: 1, chop: 1.3, coast: beach.maxX }, uTime, uNight, lampU)
    : new THREE.MeshStandardMaterial({ color: 0x1aa6b7, roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.92 });
  const oceanBase = oceanMat.onBeforeCompile;
  oceanMat.onBeforeCompile = (shader, r) => {
    if (hd) oceanBase.call(oceanMat, shader, r);
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute float aShore;\nvarying float vWave;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float wv = sin(position.x * 0.08 + uTime * 1.3) * 0.35 + sin(position.z * 0.11 + uTime * 0.9) * 0.25 + sin((position.x + position.z) * 0.21 + uTime * 2.1) * 0.08;
        // The swell shoals out over the beach slope: none at the waterline (a crest stood up to 0.4 m over the
        // flat sand and flooded it), only a slow surge running up and back down the slope (crest still under the sand).
        wv = wv * smoothstep(9.0, 45.0, aShore) + (sin(uTime * 0.7 + position.z * 0.013) * 0.6 + sin(uTime * 1.13 + position.z * 0.031) * 0.4) * 0.1 * (1.0 - smoothstep(9.0, 30.0, aShore));
        transformed.y += wv;
        vWave = wv;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vWave;')
      .replace('#include <emissivemap_fragment>', hd ? '#include <emissivemap_fragment>' : '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.6, 0.95, 1.0) * smoothstep(0.35, 0.6, vWave) * 0.35;');
  };
  if (hd) oceanMat.customProgramCacheKey = () => 'water-bay-ocean';
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.position.set(beach.maxX + 450 - 10, -0.25, cz);
  group.add(ocean);



  // ---- Animation.
  const red = new THREE.Color(0xff2a2a);
  const amber = new THREE.Color(0xffb020);
  const green = new THREE.Color(0x30ff7a);
  const off = new THREE.Color(0x221d1d);
  let lightTick = 0;
  const update = (time: number, simTime: number, night: number) => {
    uNight.value = night;
    uTime.value = time;
    poolMat.opacity = 0.05 + night * 0.28;
    lightTick -= 1;
    if (lightTick <= 0) {
      lightTick = 6;
      lampSlots.forEach((s, i) => {
        const st = city.lightState(s.node, s.axis, simTime);
        const on = st === s.color;
        lampMesh.setColorAt(i, on ? (s.color === 'red' ? red : s.color === 'amber' ? amber : green) : off);
      });
      if (lampMesh.instanceColor) lampMesh.instanceColor.needsUpdate = true;
    }
    for (const r of rings) (r.material as THREE.MeshBasicMaterial).opacity = 0.5 + Math.sin(time * 4) * 0.3;
  };
  void LIGHT_CYCLE;
  group.add = addRaw;
  return { group, update, terrain, facade: facadeMat, windowUniforms: { uNight }, propInstances, interiors: [...furnGroup.children, ...glowGroup.children, ...floorGroup.children, ...(interiorsHD?.chunks ?? []), ...ringItems], streamInteriors: interiorsHD?.stream, interiorsNearMissing: interiorsHD?.nearMissing, interiorStandIns: interiorsHD?.standIns, ranged, updateFar: street?.updateFar, updateWind: street?.updateWind, litter: street?.litter, outlands, camRelief: (detail?.userData.camRelief as CamSolid[] | undefined) ?? [] };
}
