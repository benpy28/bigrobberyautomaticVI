import * as THREE from 'three';
import type { City } from '../world/city';
import { busStops } from '../world/transit';
import { metroStations } from '../world/metro';
import { BOX, CYL, SPHERE } from './materials';
import { hedgeMaterial } from './landmarks';

/**
 * Ultra: the pavements of the built-up districts get what real city pavements have between the lamp posts
 * and the bins: street trees in iron grates and bollards at the corners. Render-only: none of it is a
 * Solid or a Prop, so the simulation is the same on every setting. Trees stand at the kerb line with the
 * lamps (the walking line stays clear); nothing goes in front of doors, bus stops or metro entrances.
 */
const DISTRICTS = new Set(['downtown', 'heights', 'coral', 'harbor', 'strip']);

class Batch {
  private m: THREE.Matrix4[] = [];
  private c: THREE.Color[] = [];
  private o = new THREE.Object3D();
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, ry = 0, rx = 0, rz = 0): void {
    this.o.position.set(x, y, z);
    this.o.rotation.set(rx, ry, rz, 'YXZ');
    this.o.scale.set(sx, sy, sz);
    this.o.updateMatrix();
    this.m.push(this.o.matrix.clone());
    this.c.push(new THREE.Color(color));
  }
  build(geo: THREE.BufferGeometry, mat: THREE.Material, cast: boolean): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, this.m.length));
    this.m.forEach((mm, i) => {
      mesh.setMatrixAt(i, mm);
      mesh.setColorAt(i, this.c[i]);
    });
    mesh.count = this.m.length;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    return mesh;
  }
}

function hash(i: number, k: number): number {
  const s = Math.sin(i * 127.1 + k * 311.7 + 5.3) * 43758.5453;
  return s - Math.floor(s);
}

export function buildStreetDressing(city: City): THREE.Group {
  const group = new THREE.Group();
  const trunks = new Batch();
  const crowns = new Batch();
  const iron = new Batch();
  const bollards = new Batch();
  const doors = city.buildings.map((b) => b.door);
  const stops = busStops(city);
  const metro = metroStations(city);
  const blocked = (x: number, z: number): boolean =>
    doors.some((d) => Math.hypot(d.x - x, d.z - z) < 4.5) ||
    stops.some((s) => Math.hypot(s.sx - x, s.sz - z) < 6) ||
    metro.some((m) => Math.hypot(m.x - x, m.z - z) < 5) ||
    city.props.some((p) => Math.hypot(p.x - x, p.z - z) < 2.6) ||
    !!city.waterAt(x, z);
  let n = 0;
  const tree = (x: number, z: number): void => {
    if (blocked(x, z)) return;
    const k = n++;
    const g = city.groundHeight(x, z);
    const h = 4.2 + hash(k, 1) * 2.2;
    const r = 1.6 + hash(k, 2) * 0.9;
    // Grate: a square iron frame flush with the paving, dark soil inside.
    iron.add(x, g + 0.012, z, 1.3, 0.024, 1.3, 0x1d1e1f);
    iron.add(x, g + 0.016, z, 1.0, 0.024, 1.0, 0x2a2420);
    // A slim trunk with a slight lean, staked young trees get a guard.
    const lean = (hash(k, 3) - 0.5) * 0.08;
    trunks.add(x, g + h * 0.32, z, 0.11, h * 0.64, 0.11, 0x4a3f36, 0, lean, lean * 0.5);
    if (hash(k, 4) < 0.35) for (const s of [-1, 1]) iron.add(x + s * 0.32, g + 0.7, z, 0.025, 1.4, 0.025, 0x2b2d2f);
    // Crown: three overlapping leafy masses, lifted clear of people's heads.
    const leaf = [0x3c5a2c, 0x46632f, 0x334f2a, 0x55683a][Math.floor(hash(k, 5) * 4)];
    for (let j = 0; j < 6; j++) {
      const a = hash(k, 10 + j) * Math.PI * 2;
      const d = j === 0 ? 0 : r * (0.45 + 0.25 * hash(k, 20 + j));
      const cr = r * (j === 0 ? 0.8 : 0.5 + 0.2 * hash(k, 30 + j));
      crowns.add(x + Math.cos(a) * d, g + h * 0.7 + (j === 0 ? 0.5 : hash(k, 40 + j) * 1.4), z + Math.sin(a) * d, cr, cr * 0.85, cr, leaf, a);
    }
  };
  const bollard = (x: number, z: number): void => {
    if (doors.some((d) => Math.hypot(d.x - x, d.z - z) < 3) || city.props.some((p) => Math.hypot(p.x - x, p.z - z) < 1.2)) return;
    const g = city.groundHeight(x, z);
    bollards.add(x, g + 0.45, z, 0.09, 0.9, 0.09, 0x26282a);
    bollards.add(x, g + 0.82, z, 0.1, 0.06, 0.1, 0x8d8f91);
  };
  for (const b of city.blocks) {
    if (b.park || !DISTRICTS.has(b.district)) continue;
    const { box } = b;
    const inset = 1.25;
    // Between the lamps (every 22 m from +8) and the bins (every 22 m from +14).
    for (let x = box.minX + 22; x < box.maxX - 7; x += 22) {
      tree(x, box.minZ + inset);
      tree(x, box.maxZ - inset);
    }
    for (let z = box.minZ + 22; z < box.maxZ - 7; z += 22) {
      tree(box.minX + inset, z);
      tree(box.maxX - inset, z);
    }
    // Corner bollards keep cars off the corner where the crossings start.
    if (b.district === 'downtown' || b.district === 'strip') {
      const cs: [number, number, number, number][] = [
        [box.minX, box.minZ, 1, 1],
        [box.maxX, box.minZ, -1, 1],
        [box.minX, box.maxZ, 1, -1],
        [box.maxX, box.maxZ, -1, -1],
      ];
      for (const [cx, cz, sx, sz] of cs) {
        for (const t of [3.2, 4.6]) {
          bollard(cx + sx * t, cz + sz * 0.45);
          bollard(cx + sx * 0.45, cz + sz * t);
        }
      }
    }
  }
  const metalMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.6 });
  group.add(trunks.build(CYL, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), true));
  group.add(crowns.build(SPHERE, leafMaterial(), true));
  group.add(iron.build(BOX, metalMat, false));
  group.add(bollards.build(CYL, metalMat, true));
  return group;
}

/** Leafy crowns: the hedge shader with a ragged, see-through silhouette (alpha to coverage under MSAA). */
function leafMaterial(): THREE.MeshStandardMaterial {
  const m = hedgeMaterial();
  m.alphaToCoverage = true;
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    base.call(m, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <alphatest_fragment>',
      `#include <alphatest_fragment>
      {
        float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
        float holes = hN(vHW * 3.1) * 0.55 + hN(vHW * 7.3) * 0.45;
        diffuseColor.a = smoothstep(rim * 0.9 - 0.05, rim * 0.9 + 0.08, holes + 0.12);
        // Deeper inside the crown is darker.
        diffuseColor.rgb *= mix(1.0, 0.7, rim * 0.0 + (1.0 - holes) * 0.4);
      }`,
    );
  };
  m.customProgramCacheKey = () => 'treeLeaf';
  return m;
}
