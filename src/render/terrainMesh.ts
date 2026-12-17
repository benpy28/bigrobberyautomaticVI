/**
 * The ground: one sculpted terrain mesh following the hills, with the whole
 * street plan painted onto a single canvas texture (asphalt, sidewalks, parks,
 * lane lines, crosswalks, cable-car tracks, sand). This replaces hundreds of
 * flat boxes and lets roads climb the hills naturally.
 */
import * as THREE from 'three';
import { City, CORE, CORE_Z, DISTRICTS, DistrictId, SIDEWALK, LAKE_PATH_HALF, LAKE_SPUR_HALF } from '../world/city';
import { GroundLamps, groundMaterialHD, GroundUniforms } from './groundShader';
import { SAND_GLSL, SAND_WATERLINE } from './sandGLSL';
import { coastGLSL } from '../world/coast';
import type { WaterLampUniforms } from './water';

import { CABLE_CAR_ROAD } from '../world/terrainConstants';
import { SHORE_BAND, shoreContours } from '../world/lakeShore';
import { WALL } from '../world/interiors';
import { cutGround, type WaterCut } from './terrainCut';
import { shelfHeight } from './rainFloor';
import { metroStations } from '../world/metro';
import { HOLE_DEPTH, HOLE_X, HOLE_Z } from './metroStairs';
import { DESKTOP_ULTRA, type RenderBudget } from './budget';
import { shrinkCanvasOnUpload } from './canvasFree';
import { paintPlanBase, paintPlanMarks, paintPlanMask } from './planPaint';
import type { GroundGrid } from '../core/cameraGround';

export interface TerrainView {
  mesh: THREE.Mesh;
  /** World extent covered by the mesh/texture. */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** The drawn ground's vertex heights (before rooms are cut out), for the camera's ground check. */
  grid: GroundGrid;
  /** Ultra only: the ground shader's live inputs (wetness 0..1 and a clock for rain ripples). */
  uniforms?: GroundUniforms;
  /** Ultra only: street-lamp light baked into the ground shader. */
  lamps?: GroundLamps;
  /** Ultra only: the lamp grid, shared with the water so lamps glitter on it. */
  lampUniforms?: WaterLampUniforms;
  /**
   * Feed the ground shader each frame (no-op below Ultra): road wetness 0..1, a clock in
   * seconds, the sky's night factor 0..1, and the knocked-over props (their lamps go dark).
   * Only reads its arguments; never touches the simulation.
   */
  update(wet: number, time: number, night?: number, fallen?: ReadonlyMap<number, unknown>): void;
}

/**
 * `hd`: the Ultra ground shader (groundShader.ts). `sand` (High): the painted map with procedural beach
 * sand on top (sandGLSL.ts); Low keeps the plain painted map.
 */
export function buildTerrain(city: City, hd = false, budget: RenderBudget = DESKTOP_ULTRA, sand = false): TerrainView {
  const { geo, grid, minX, maxX, minZ, maxZ } = groundMesh(city);
  const tex = paintGround(city, minX, maxX, minZ, maxZ, hd, hd ? budget.groundPaint : Math.min(3072, budget.groundPaint), budget.freeCanvases);
  if (hd) {
    const { material, uniforms, lamps, lampUniforms } = groundMaterialHD(city, tex, paintMask(city, minX, maxX, minZ, maxZ, budget.groundMask, budget.freeCanvases), { minX, maxX, minZ, maxZ }, PAVING);
    const mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    return {
      mesh, minX, maxX, minZ, maxZ, grid, uniforms, lamps, lampUniforms,
      update(wet: number, time: number, night = 0, fallen?: ReadonlyMap<number, unknown>) {
        uniforms.uWet.value = wet;
        uniforms.uGTime.value = time;
        uniforms.uGNight.value = night;
        if (fallen) {
          for (const p of lamps.offList()) if (!fallen.has(p)) lamps.setLamp(p, true);
          for (const p of fallen.keys()) if (!lamps.isOff(p)) lamps.setLamp(p, false);
        }
      },
    };
  }
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0 });
  const wetU = { value: 0 };
  if (sand) sandLite(mat, city, wetU);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return {
    mesh, minX, maxX, minZ, maxZ, grid,
    update(wet: number) {
      wetU.value = wet;
    },
  };
}

/**
 * The ground mesh's rectangle and its 4 m grid: 170 m past the city on the west, north and south, 40 m
 * past the furthest land into the bay. The outlands (outlands.ts) start at its edge.
 */
export function groundRect(city: Pick<City, 'bounds'>): { minX: number; maxX: number; minZ: number; maxZ: number; nx: number; nz: number } {
  const b = city.bounds;
  const margin = 170;
  const minX = b.minX - margin;
  const maxX = b.maxX + 40;
  const minZ = b.minZ - margin;
  const maxZ = b.maxZ + margin;
  const step = 4;
  return { minX, maxX, minZ, maxZ, nx: Math.round((maxX - minX) / step), nz: Math.round((maxZ - minZ) / step) };
}

/**
 * The ground's geometry (no textures, no DOM: tested in Node): the 4 m terrain grid over the map, the
 * shore shelving under the bay, the water cut out along its outlines and the rooms and metro stairwells
 * cut out under their floors. `grid` is the camera's ground check.
 */
export function groundMesh(city: City): { geo: THREE.BufferGeometry; grid: GroundGrid; minX: number; maxX: number; minZ: number; maxZ: number } {
  const { minX, maxX, minZ, maxZ, nx, nz } = groundRect(city);
  const W = maxX - minX;
  const D = maxZ - minZ;
  const geo = groundPlane(minX, minZ, W, D, nx, nz);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    // The terrain; the shore slopes down under the bay (rocks on the headland drop away just as steeply).
    pos.setY(i, shelfHeight(city, x, z));
  }
  // The camera's ground check (rows run along +z: vertex ix + iz * (nx + 1)): the terrain, lowered to
  // the bed only where the vertex and all eight round it are in the water (the water is cut out along
  // its exact outline below, so near the edge the drawn bank is the terrain).
  const heights = new Float32Array(pos.count);
  {
    const wet = new Uint8Array(pos.count);
    const bed = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const w = city.waterAt(pos.getX(i), pos.getZ(i));
      if (w) {
        wet[i] = 1;
        bed[i] = w.kind === 'lake' ? Infinity : w.level - WATER_BED; // (a lake's bed is the terrain already)
      }
    }
    const row = nx + 1;
    for (let iz = 0, i = 0; iz <= nz; iz++) {
      for (let ix = 0; ix <= nx; ix++, i++) {
        let all = wet[i] === 1;
        for (let dz = -1; dz <= 1 && all; dz++) for (let dx = -1; dx <= 1 && all; dx++) {
          const jx = ix + dx;
          const jz = iz + dz;
          if (jx >= 0 && jz >= 0 && jx <= nx && jz <= nz && !wet[jx + jz * row]) all = false;
        }
        heights[i] = all ? Math.min(pos.getY(i), bed[i]) : pos.getY(i);
      }
    }
  }
  const grid: GroundGrid = { minX, minZ, cellX: W / nx, cellZ: D / nz, nx, nz, heights };
  geo.computeVertexNormals();
  // A lake's grid vertex just off the shore is drawn no deeper than keeps every grid edge from it to the
  // bank above the water on the dry side of the shoreline (the drawn bank never dips under the water's
  // edge: the water would hang in the air there), and a hand under the surface (no flicker against it).
  // The cut then pins the outline to the waterline and lays the bank and the shelf on the terrain
  // between the grid lines (terrainCut.ts WaterCut.shore / contours).
  if (city.shoreFields.length) {
    const row = nx + 1;
    const raise: number[] = [];
    for (let iz = 0, i = 0; iz <= nz; iz++) {
      for (let ix = 0; ix <= nx; ix++, i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        if (!city.shoreFieldAt(x, z)) continue;
        const w = city.waterAt(x, z);
        if (!w || w.kind !== 'lake') continue;
        let h = pos.getY(i);
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          const jx = ix + dx;
          const jz = iz + dz;
          if ((!dx && !dz) || jx < 0 || jz < 0 || jx > nx || jz > nz) continue;
          const j = jx + jz * row;
          const ax = pos.getX(j);
          const az = pos.getZ(j);
          if (city.waterAt(ax, az)) continue;
          // Where the edge leaves the water.
          let lo = 0;
          let hi = 1;
          for (let k = 0; k < 12; k++) {
            const m = (lo + hi) / 2;
            if (city.waterAt(x + (ax - x) * m, z + (az - z) * m) === w) lo = m;
            else hi = m;
          }
          const t = (lo + hi) / 2;
          if (t > 0.999) continue;
          h = Math.max(h, w.level - (pos.getY(j) - w.level) * (t / (1 - t)));
        }
        raise.push(i, Math.min(h, w.level - 0.12));
      }
    }
    for (let k = 0; k < raise.length; k += 2) pos.setY(raise[k], raise[k + 1]);
  }
  // Canals, the river and lakes: a channel under the water, cut along each one's exact outline (bridges
  // are drawn as decks). Then keep the ground under building floors: triangles reaching into a room are
  // split along its walls and the inside lowered (lowering only the grid vertices left slopes rising
  // through the floor, and round the water sank the bank under the water's edge).
  {
    const cut = cutGround(
      {
        position: pos.array as Float32Array,
        normal: geo.attributes.normal.array as Float32Array,
        uv: geo.attributes.uv.array as Float32Array,
        // (a plane this size is indexed with 32-bit indices already: no copy)
        index: geo.index!.array instanceof Uint32Array ? geo.index!.array : Uint32Array.from(geo.index!.array),
      },
      [
        ...city.buildings.map((bd) => ({ minX: bd.box.minX + WALL, maxX: bd.box.maxX - WALL, minZ: bd.box.minZ + WALL, maxZ: bd.box.maxZ - WALL, below: bd.base - 0.2 })),
        // Metro entrances: the stairwell's opening (metroStairs.ts draws the stairs below it).
        ...metroStations(city).map((st) => ({ minX: st.x - HOLE_X, maxX: st.x + HOLE_X, minZ: st.z - HOLE_Z, maxZ: st.z + HOLE_Z, below: city.groundHeight(st.x, st.z) - HOLE_DEPTH })),
      ],
      waterCuts(city),
    );
    // The lakes' banks: normals from the terrain's own slope (the grid's were smoothed over the bank,
    // and the points split in along it took the flat triangle's).
    if (city.shoreFields.length) {
      const P = cut.position;
      const Nn = cut.normal;
      for (let i = 0; i < P.length; i += 3) {
        const x = P[i];
        const z = P[i + 2];
        if (!city.shoreFieldAt(x, z) || city.buildingAt(x, z) >= 0) continue;
        const g = city.gradient(x, z);
        const l = Math.hypot(g.gx, 1, g.gz);
        Nn[i] = -g.gx / l;
        Nn[i + 1] = 1 / l;
        Nn[i + 2] = -g.gz / l;
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(cut.position, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(cut.normal, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(cut.uv, 2));
    geo.setIndex(new THREE.BufferAttribute(cut.index, 1));
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
  }
  return { geo, grid, minX, maxX, minZ, maxZ };
}

/** How far under the water's surface the ground is cut (the channel / lake bed, m). */
export const WATER_BED = 1.4;

/**
 * Every body of water as the ground cut takes it: its exact outline and its bed. Canals and the river
 * are a channel cut WATER_BED down behind their quay walls; the lakes and ponds keep the terrain, whose
 * banks already fall to the water and whose bed shelves away under it (lakeShore.ts), pinned to the
 * waterline along the outline.
 */
export function waterCuts(city: City): WaterCut[] {
  const height = (x: number, z: number) => city.terrain(x, z);
  return city.water.map((w) => {
    const f = city.shoreFields.find((q) => q.rings[0]?.pts === w.shape.outer);
    return w.kind === 'lake'
      ? { rings: [w.shape.outer, ...(w.shape.holes ?? [])], below: w.level, shore: w.level, contours: f ? shoreContours(f) : undefined, height }
      : { rings: [w.shape.outer, ...(w.shape.holes ?? [])], below: w.level - WATER_BED };
  });
}

/**
 * The flat ground grid, laid out like `new PlaneGeometry(W, D, nx, nz)` turned to lie on the ground and
 * moved to (minX, minZ) (rows along +x from minZ, the same uvs and winding), written straight into typed
 * arrays: PlaneGeometry builds plain JS arrays first (~330k vertices here: ~90 MB of garbage and a
 * short spike while the city is built, on phones too).
 */
export function groundPlane(minX: number, minZ: number, W: number, D: number, nx: number, nz: number): THREE.BufferGeometry {
  const nv = (nx + 1) * (nz + 1);
  const position = new Float32Array(nv * 3);
  const normal = new Float32Array(nv * 3);
  const uv = new Float32Array(nv * 2);
  for (let iz = 0, v = 0; iz <= nz; iz++) {
    for (let ix = 0; ix <= nx; ix++, v++) {
      position[v * 3] = minX + (ix * W) / nx;
      position[v * 3 + 2] = minZ + (iz * D) / nz;
      normal[v * 3 + 1] = 1;
      uv[v * 2] = ix / nx;
      uv[v * 2 + 1] = 1 - iz / nz;
    }
  }
  const index = new Uint32Array(nx * nz * 6);
  for (let iz = 0, k = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const a = ix + (nx + 1) * iz;
      const b = ix + (nx + 1) * (iz + 1);
      const c = ix + 1 + (nx + 1) * (iz + 1);
      const d = ix + 1 + (nx + 1) * iz;
      index[k++] = a;
      index[k++] = b;
      index[k++] = d;
      index[k++] = b;
      index[k++] = c;
      index[k++] = d;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  return geo;
}

/**
 * High: the beach drawn by the procedural sand (sandGLSL.ts) over the painted map, wherever the map
 * shows sand (by its colour: the warm, desaturated beiges of the dry and wet sand, not the asphalt,
 * paving, scrub or grass painted on the beach). Everything else keeps the painted map untouched, and
 * the city's fragments skip it on one uniform compare.
 */
function sandLite(mat: THREE.MeshStandardMaterial, city: City, wet: { value: number }): void {
  const uSBeach = { value: city.beach.minX - 2 };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSBeach = uSBeach;
    shader.uniforms.uSWet = wet;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vSPos;
        uniform float uSBeach;
        uniform float uSWet;
        ${coastGLSL(city.beach.maxX)}
        ${SAND_GLSL}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float sFw = max(max(fwidth(vSPos.x), fwidth(vSPos.z)), 1e-4);
        SandOut sS;
        sS.col = vec3(0.0); sS.rough = 0.0; sS.h = 0.0; sS.tilt = vec2(0.0);
        float sW = 0.0;
        if (vSPos.x > uSBeach) {
          vec3 m = diffuseColor.rgb;
          float lum = dot(m, vec3(0.3, 0.55, 0.15));
          // sand: r > g > b, warm but not green, and light enough (asphalt and paving are grey)
          sW = (1.0 - smoothstep(0.5, 0.62, m.b / max(m.r, 1e-3))) * (1.0 - smoothstep(0.94, 1.02, m.g / max(m.r, 1e-3))) * smoothstep(0.12, 0.2, lum);
          if (sW > 0.001) {
            sS = sandSurface(vSPos.xz, coastX(vSPos.z) - vSPos.x - ${SAND_WATERLINE.toFixed(2)}, sFw, uSWet);
            diffuseColor.rgb = mix(diffuseColor.rgb, sS.col, sW);
          }
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, sS.rough, sW);')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          // (derivatives out here, in uniform control flow)
          vec2 sdH = vec2(dFdx(sS.h), dFdy(sS.h)) * sW;
          vec3 sTv = (viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz;
          vec3 sBv = (viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz;
          normal = normalize(normal - (sS.tilt.x * sTv + sS.tilt.y * sBv) * sW);
          vec3 sX = dFdx(-vViewPosition), sY = dFdy(-vViewPosition);
          vec3 sR1 = cross(sY, normal), sR2 = cross(normal, sX);
          float sDet = dot(sX, sR1) * faceDirection;
          if (abs(sDet) > 1e-14) normal = normalize(abs(sDet) * normal - sign(sDet) * (sdH.x * sR1 + sdH.y * sR2));
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'groundSand';
}

/**
 * Pavement style per district for the Ultra ground shader:
 * 0 concrete slabs, 1 clinker bricks, 2 flagstones, 3 lawn parkway + scored concrete,
 * 5 big concrete dock panels (4 = plaza pavers, used on pedestrianised streets).
 */
const PAVING: Record<DistrictId, number> = {
  downtown: 0, heights: 2, harbor: 5, coral: 0, lantern: 1, canals: 1, westgate: 2, palmcrest: 3, strip: 5,
};

/**
 * Ultra: a surface-class mask on the same mapping as the colour canvas.
 * R = open road asphalt, G = paved (pavements, plazas), B = grass; black = sand / dirt / gravel.
 */
/** A closed street inside a superblock lake's park (its old line runs into the water): no straight path painted. */
function lakeParkTest(city: City): (b: { minX: number; maxX: number; minZ: number; maxZ: number }) => boolean {
  const lakes = city.superblocks.filter((q) => q.kind === 'lake').map((q) => city.superblockInner(q));
  return (b) => lakes.some((l) => b.maxX > l.minX - 6 && b.minX < l.maxX + 6 && b.maxZ > l.minZ - 6 && b.minZ < l.maxZ + 6);
}

function paintMask(city: City, minX: number, maxX: number, minZ: number, maxZ: number, S = 4096, free = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const sx = S / (maxX - minX);
  const sz = S / (maxZ - minZ);
  const rect = (x0: number, z0: number, x1: number, z1: number, color: string) => {
    g.fillStyle = color;
    g.fillRect((x0 - minX) * sx, (z0 - minZ) * sz, (x1 - x0) * sx, (z1 - z0) * sz);
  };
  const underLake = lakeParkTest(city);
  const ROAD = '#ff0000';
  const PAVED = '#00ff00';
  const GRASS = '#0000ff';
  const DIRT = '#000000';
  rect(minX, minZ, maxX, maxZ, GRASS);
  const bd = city.bounds;
  rect(bd.minX, bd.minZ, city.beach.minX, bd.maxZ, ROAD);
  rect(city.beach.minX, bd.minZ - 200, maxX, bd.maxZ + 200, DIRT);
  for (const k of city.blocks) {
    const b = k.box;
    rect(b.minX, b.minZ, b.maxX, b.maxZ, PAVED);
    if (k.park) rect(b.minX + 3, b.minZ + 3, b.maxX - 3, b.maxZ - 3, GRASS);
    else if (k.district === 'palmcrest' && !k.lake) rect(b.minX + SIDEWALK, b.minZ + SIDEWALK, b.maxX - SIDEWALK, b.maxZ - SIDEWALK, GRASS);
    if (k.park) {
      // Gravel paths corner to corner.
      g.strokeStyle = DIRT;
      g.lineWidth = 2.2 * sx;
      g.beginPath();
      g.moveTo((b.minX + 3 - minX) * sx, (b.minZ + 3 - minZ) * sz);
      g.lineTo((b.maxX - 3 - minX) * sx, (b.maxZ - 3 - minZ) * sz);
      g.moveTo((b.maxX - 3 - minX) * sx, (b.minZ + 3 - minZ) * sz);
      g.lineTo((b.minX + 3 - minX) * sx, (b.maxZ - 3 - minZ) * sz);
      g.stroke();
    }
  }
  // A lake's or pond's park is one lawn down to the water (no block pavements or corner paths down the bank).
  for (const f of city.shoreFields) {
    const q = f.inner;
    rect(q.minX, q.minZ, q.maxX, q.maxZ, GRASS);
  }
  for (const a of city.closedAreas()) {
    const b = a.box;
    if (a.kind === 'plaza') rect(b.minX, b.minZ, b.maxX, b.maxZ, PAVED);
    else {
      rect(b.minX, b.minZ, b.maxX, b.maxZ, GRASS);
      if (underLake(b)) continue;
      const alongZ = b.maxZ - b.minZ >= b.maxX - b.minX;
      const cx = (b.minX + b.maxX) / 2;
      const cz = (b.minZ + b.maxZ) / 2;
      if (alongZ) rect(cx - 1.4, b.minZ, cx + 1.4, b.maxZ, DIRT);
      else rect(b.minX, cz - 1.4, b.maxX, cz + 1.4, DIRT);
    }
  }
  // Roundabouts, the boulevard, cul-de-sacs, the landmark squares.
  paintPlanMask({ g, X: (x) => (x - minX) * sx, Z: (z) => (z - minZ) * sz, s: sx }, city, { road: ROAD, paved: PAVED, grass: GRASS });
  const poly = (pts: { x: number; z: number }[], holes: { x: number; z: number }[][] = []) => {
    g.beginPath();
    for (const ring of [pts, ...holes]) {
      ring.forEach((p, i) => (i ? g.lineTo((p.x - minX) * sx, (p.z - minZ) * sz) : g.moveTo((p.x - minX) * sx, (p.z - minZ) * sz)));
      g.closePath();
    }
  };
  for (const w of city.water) {
    g.fillStyle = DIRT;
    poly(w.shape.outer, w.shape.holes);
    g.fill('evenodd');
  }
  // Islands are grass; the lakes' waterline mud / sand / pebbles; shore paths gravel.
  g.fillStyle = GRASS;
  for (const w of city.water) for (const h of w.shape.holes ?? []) {
    poly(h);
    g.fill();
  }
  paintShores(g, city, (x) => (x - minX) * sx, (z) => (z - minZ) * sz, sx, true);
  g.strokeStyle = DIRT;
  g.lineWidth = 2 * LAKE_PATH_HALF * sx;
  for (const ring of city.lakePaths) {
    poly(ring);
    g.stroke();
  }
  lakeSpurs(g, city, (x) => (x - minX) * sx, (z) => (z - minZ) * sz, sx);
  // Coastal hills: scrub over rock.
  for (let z = minZ; z < maxZ; z += 4) {
    const cxs = city.coastX(z);
    for (let x = city.beach.maxX - 6; x < cxs; x += 4) if (city.terrain(x, z) > 1.2) rect(x, z, x + 4, z + 4, GRASS);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 8;
  // Phone budget: the canvas's pixels go once it's on the GPU (canvasFree.ts).
  if (free) t.onUpdate = shrinkCanvasOnUpload;
  return t;
}

function paintGround(city: City, minX: number, maxX: number, minZ: number, maxZ: number, hd = false, S = 3072, free = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const sx = S / (maxX - minX);
  const sz = S / (maxZ - minZ);
  const X = (x: number) => (x - minX) * sx;
  const Z = (z: number) => (z - minZ) * sz;
  const rect = (x0: number, z0: number, x1: number, z1: number, color: string) => {
    g.fillStyle = color;
    g.fillRect(X(x0), Z(z0), (x1 - x0) * sx, (z1 - z0) * sz);
  };

  // Hillsides beyond the city: dry golden grass with scrub.
  g.fillStyle = '#9c9a62';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = i % 3 ? 'rgba(80,100,50,0.25)' : 'rgba(180,160,90,0.25)';
    const r = 2 + (i % 7);
    g.beginPath();
    g.arc((i * 997) % S, (i * 571) % S, r, 0, Math.PI * 2);
    g.fill();
  }
  const bd = city.bounds;
  // Asphalt everywhere inside the city; blocks painted on top.
  rect(bd.minX, bd.minZ, city.beach.minX, bd.maxZ, '#34343b');
  // Sand + wet sand along the bay.
  const underLake = lakeParkTest(city);
  rect(city.beach.minX, bd.minZ - 200, maxX, bd.maxZ + 200, '#e8d4a6');
  // Wet sand from just above the waterline out, following the curve of the coast; scrub on the rocky hills.
  for (let z = minZ; z < maxZ; z += 2) {
    const cxs = city.coastX(z);
    rect(cxs - 10, z, maxX, z + 2, '#c9b17f');
    for (let x = city.beach.maxX - 6; x < cxs - 4; x += 3) {
      const h = city.terrain(x, z);
      if (h > 1.2) rect(x, z, x + 3, z + 2, h > 6 ? '#7d8a52' : '#a79a6a');
    }
  }

  for (const k of city.blocks) {
    const tint = new THREE.Color(0xbdb8b0).lerp(new THREE.Color(DISTRICTS[k.district].mapColor), 0.1);
    rect(k.box.minX, k.box.minZ, k.box.maxX, k.box.maxZ, `#${tint.getHexString()}`);
    if (hd && k.district === 'palmcrest' && !k.park && !k.lake) rect(k.box.minX + SIDEWALK, k.box.minZ + SIDEWALK, k.box.maxX - SIDEWALK, k.box.maxZ - SIDEWALK, '#5a9a4a');
    // Curb line.
    if (!hd) g.strokeStyle = '#8f8a84';
    g.lineWidth = Math.max(1, 0.3 * sx);
    if (!hd) g.strokeRect(X(k.box.minX), Z(k.box.minZ), (k.box.maxX - k.box.minX) * sx, (k.box.maxZ - k.box.minZ) * sz);
    if (k.park) {
      rect(k.box.minX + 3, k.box.minZ + 3, k.box.maxX - 3, k.box.maxZ - 3, '#5a9a4a');
      g.strokeStyle = '#cbbf9a';
      g.lineWidth = 2.2 * sx;
      g.beginPath();
      g.moveTo(X(k.box.minX + 3), Z(k.box.minZ + 3));
      g.lineTo(X(k.box.maxX - 3), Z(k.box.maxZ - 3));
      g.moveTo(X(k.box.maxX - 3), Z(k.box.minZ + 3));
      g.lineTo(X(k.box.minX + 3), Z(k.box.maxZ - 3));
      g.stroke();
    }
  }

  // Closed streets: lawn in the parks and round the lakes, paving on pedestrian streets.
  for (const a of city.closedAreas()) {
    const b = a.box;
    if (a.kind === 'plaza') {
      rect(b.minX, b.minZ, b.maxX, b.maxZ, '#b9ad98');
      // Paving slabs.
      g.strokeStyle = 'rgba(90,80,70,0.25)';
      g.lineWidth = Math.max(1, 0.06 * sx);
      for (let x = b.minX; x < b.maxX; x += 1.5) {
        g.beginPath();
        g.moveTo(X(x), Z(b.minZ));
        g.lineTo(X(x), Z(b.maxZ));
        g.stroke();
      }
      for (let z = b.minZ; z < b.maxZ; z += 1.5) {
        g.beginPath();
        g.moveTo(X(b.minX), Z(z));
        g.lineTo(X(b.maxX), Z(z));
        g.stroke();
      }
    } else {
      rect(b.minX, b.minZ, b.maxX, b.maxZ, '#5a9a4a');
      if (underLake(b)) continue;
      // A gravel path down the middle.
      const alongZ = b.maxZ - b.minZ >= b.maxX - b.minX;
      const cx = (b.minX + b.maxX) / 2;
      const cz = (b.minZ + b.maxZ) / 2;
      if (alongZ) rect(cx - 1.4, b.minZ, cx + 1.4, b.maxZ, '#cbbf9a');
      else rect(b.minX, cz - 1.4, b.maxX, cz + 1.4, '#cbbf9a');
    }
  }

  // Roundabouts, the boulevard, cul-de-sacs, the landmark squares.
  const pc = { g, X, Z, s: sx };
  paintPlanBase(pc, city, '#34343b', '#c4b9a4', '#5a9a4a');

  // Water beds (mud), grassy islands and the gravel shore paths round the lakes.
  const poly = (pts: { x: number; z: number }[], holes: { x: number; z: number }[][] = []) => {
    g.beginPath();
    for (const ring of [pts, ...holes]) {
      ring.forEach((p, i) => (i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z))));
      g.closePath();
    }
  };
  // A pond's block is lawn down to the water inside its pavement; a lake's park is one lawn (its blocks'
  // pavements and corner-to-corner paths ran straight down the bank: city.lakeParkKind).
  for (const f of city.shoreFields) {
    const q = f.inner;
    rect(q.minX, q.minZ, q.maxX, q.maxZ, '#5a9a4a');
  }
  for (const w of city.water) {
    g.fillStyle = '#4d4a3c';
    poly(w.shape.outer, w.shape.holes);
    g.fill('evenodd');
    g.fillStyle = '#4f8f42';
    for (const h of w.shape.holes ?? []) {
      poly(h);
      g.fill();
    }
  }
  paintShores(g, city, X, Z, sx, false);
  g.strokeStyle = '#cbbf9a';
  g.lineWidth = 2 * LAKE_PATH_HALF * sx;
  for (const ring of city.lakePaths) {
    poly(ring);
    g.stroke();
  }
  lakeSpurs(g, city, X, Z, sx);

  // Ultra draws markings, kerbs and grime procedurally in the ground shader.
  if (hd) return canvasTexture(c, free);

  // Lane markings.
  const line = (x0: number, z0: number, x1: number, z1: number, color: string, w: number, dash: number[] = []) => {
    g.strokeStyle = color;
    g.lineWidth = Math.max(1, w * sx);
    g.setLineDash(dash.map((d) => d * sx));
    g.beginPath();
    g.moveTo(X(x0), Z(z0));
    g.lineTo(X(x1), Z(z1));
    g.stroke();
    g.setLineDash([]);
  };
  const lastRoadEdge = city.roadsX[city.roadsX.length - 1].c + city.roadsX[city.roadsX.length - 1].width / 2;
  const paintRoads = (roads: typeof city.roadsX, cross: typeof city.roadsZ, alongZ: boolean) => {
    for (let ri = 0; ri < roads.length; ri++) {
      const r = roads[ri];
      for (let j = 0; j < cross.length - 1; j++) {
        if (!city.segmentOpen(alongZ ? 'x' : 'z', ri, j)) continue;
        const a = cross[j].c + cross[j].width / 2;
        const b = cross[j + 1].c - cross[j + 1].width / 2;
        const L = (off: number, color: string, w: number, dash: number[] = []) =>
          alongZ ? line(r.c + off, a, r.c + off, b, color, w, dash) : line(a, r.c + off, b, r.c + off, color, w, dash);
        if (r.avenue) {
          L(-0.2, '#f2c230', 0.15);
          L(0.2, '#f2c230', 0.15);
          L(-r.width / 4, '#eeeeee', 0.15, [3, 3]);
          L(r.width / 4, '#eeeeee', 0.15, [3, 3]);
        } else L(0, '#eeeeee', 0.15, [3, 3]);
        L(-r.width / 2 + 0.6, '#dddddd', 0.12);
        L(r.width / 2 - 0.6, '#dddddd', 0.12);
        // Zebra crossings and stop lines at both ends.
        for (const [end, dir] of [[a, 1], [b, -1]] as const) {
          for (let k = -r.width / 2 + 1; k < r.width / 2 - 0.5; k += 1.3) {
            if (alongZ) rect(r.c + k, end + dir * 0.5 - (dir < 0 ? 2.6 : 0), r.c + k + 0.65, end + dir * 0.5 + (dir > 0 ? 2.6 : 0), '#e8e8e8');
            else rect(end + dir * 0.5 - (dir < 0 ? 2.6 : 0), r.c + k, end + dir * 0.5 + (dir > 0 ? 2.6 : 0), r.c + k + 0.65, '#e8e8e8');
          }
          const sl = end + dir * 3.6;
          if (alongZ) line(r.c - r.width / 2 + 0.5, sl, r.c + r.width / 2 - 0.5, sl, '#f4f4f4', 0.35);
          else line(sl, r.c - r.width / 2 + 0.5, sl, r.c + r.width / 2 - 0.5, '#f4f4f4', 0.35);
        }
      }
    }
  };
  paintRoads(city.roadsX, city.roadsZ, true);
  paintRoads(city.roadsZ, city.roadsX, false);
  void lastRoadEdge;
  paintPlanMarks(pc, city, '#34343b');

  // Cable-car tracks up the hill avenue: two pairs of rails with the cable slot between.
  const cr = city.roadsX[CABLE_CAR_ROAD];
  for (const lane of [-cr.lane, cr.lane]) {
    for (const off of [-0.75, 0, 0.75]) {
      line(cr.c + lane + off, city.roadsZ[CORE_Z].c, cr.c + lane + off, city.roadsZ[CORE_Z + CORE].c, off === 0 ? '#1a1a1a' : '#8b8f96', off === 0 ? 0.08 : 0.12);
    }
  }

  // Grime: oil spots and patched asphalt.
  for (let i = 0; i < 1800; i++) {
    const x = bd.minX + ((i * 7919) % 1000) / 1000 * (city.beach.minX - bd.minX);
    const z = bd.minZ + ((i * 104729) % 1000) / 1000 * (bd.maxZ - bd.minZ);
    if (!city.isOnRoad(x, z)) continue;
    g.fillStyle = i % 5 ? 'rgba(20,20,24,0.35)' : 'rgba(70,70,76,0.4)';
    g.beginPath();
    g.ellipse(X(x), Z(z), (0.5 + (i % 4) * 0.4) * sx, (0.4 + (i % 3) * 0.3) * sz, 0, 0, Math.PI * 2);
    g.fill();
  }
  // Glass from smashed car windows near curbs (it's that kind of city).
  for (let i = 0; i < 160; i++) {
    const k = city.blocks[(i * 31) % city.blocks.length];
    const x = k.box.minX - 1 - (i % 3);
    const z = k.box.minZ + ((i * 37) % 100) / 100 * (k.box.maxZ - k.box.minZ);
    g.fillStyle = 'rgba(200,235,255,0.7)';
    for (let j = 0; j < 6; j++) g.fillRect(X(x + Math.sin(i * 3 + j) * 0.6), Z(z + Math.cos(i * 5 + j) * 0.6), 1.2, 1.2);
  }

  return canvasTexture(c, free);
}

function canvasTexture(c: HTMLCanvasElement, free: boolean): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (free) t.onUpdate = shrinkCanvasOnUpload;
  return t;
}

/** The gravel paths in from the corners round a lake's park to its shore path (city.lakeSpurs), in the current stroke style. */
function lakeSpurs(g: CanvasRenderingContext2D, city: City, X: (x: number) => number, Z: (z: number) => number, s: number): void {
  // Only inside the parks (a link may run on across the pavement and the street to the far kerb).
  g.save();
  g.beginPath();
  for (const f of city.shoreFields) {
    if (f.lawn) continue;
    const q = f.inner;
    g.rect(X(q.minX), Z(q.minZ), X(q.maxX) - X(q.minX), Z(q.maxZ) - Z(q.minZ));
  }
  g.clip();
  g.lineWidth = 2 * LAKE_SPUR_HALF * s;
  g.lineCap = 'round';
  g.beginPath();
  for (const [a, b] of city.lakeSpurs) {
    g.moveTo(X(a.x), Z(a.z));
    g.lineTo(X(b.x), Z(b.z));
  }
  g.stroke();
  g.restore();
}

/**
 * The lakes' and ponds' waterline (lakeShore.ts): a band of sand on the beaches, pebbles and mud on the
 * banks, half on the bank and half under the shallows, and bare earth showing on the steepest banks.
 * `mask`: the Ultra surface mask (all of it dirt), else the colour canvas.
 */
function paintShores(g: CanvasRenderingContext2D, city: City, X: (x: number) => number, Z: (z: number) => number, s: number, mask: boolean): void {
  g.lineCap = 'round';
  for (const f of city.shoreFields) {
    for (const r of f.rings) {
      const P = r.pts;
      // Bare earth down the steep banks (wide, faint).
      for (let i = 0; i < P.length; i++) {
        const st = (r.steep[i] + r.steep[(i + 1) % P.length]) / 2;
        if (st < 0.62) continue;
        const a = P[i];
        const b = P[(i + 1) % P.length];
        g.strokeStyle = mask ? '#000000' : `rgba(104,88,62,${(0.2 + 0.4 * (st - 0.62)).toFixed(3)})`;
        g.lineWidth = Math.max(1, (mask ? 0.5 : 0.9) * r.width[i] * s);
        if (mask && st < 0.8) continue;
        g.beginPath();
        g.moveTo(X(a.x), Z(a.z));
        g.lineTo(X(b.x), Z(b.z));
        g.stroke();
      }
      // The waterline band.
      for (let i = 0; i < P.length; i++) {
        const a = P[i];
        const b = P[(i + 1) % P.length];
        const st = (r.steep[i] + r.steep[(i + 1) % P.length]) / 2;
        g.strokeStyle = mask ? '#000000' : st < 0.35 ? '#cdbb8e' : st < 0.6 ? '#8c8068' : '#5f5140';
        g.lineWidth = Math.max(1, 2 * SHORE_BAND * s);
        g.beginPath();
        g.moveTo(X(a.x), Z(a.z));
        g.lineTo(X(b.x), Z(b.z));
        g.stroke();
      }
    }
  }
  g.lineCap = 'butt';
}
