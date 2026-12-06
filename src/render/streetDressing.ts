import * as THREE from 'three';
import type { City } from '../world/city';
import { busStops } from '../world/transit';
import { metroStations } from '../world/metro';
import { CYL } from './materials';

/**
 * Ultra: the pavements of the built-up districts get what real city pavements have between the lamp posts
 * and the bins: street trees (spots only: streetHD.ts draws them with its modelled species) and bollards
 * at the corners. Render-only: none of it is a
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

/** Street-tree spots between the lamps and the bins (the HD tree models are placed by streetHD.ts). */
export function dressingTreeSpots(city: City): { x: number; z: number; k: number }[] {
  const doors = city.buildings.map((b) => b.door);
  const stops = busStops(city);
  const metro = metroStations(city);
  const blocked = (x: number, z: number): boolean =>
    doors.some((d) => Math.hypot(d.x - x, d.z - z) < 4.5) ||
    stops.some((s) => Math.hypot(s.sx - x, s.sz - z) < 6) ||
    metro.some((m) => Math.hypot(m.x - x, m.z - z) < 5) ||
    city.props.some((p) => Math.hypot(p.x - x, p.z - z) < 2.6) ||
    !!city.waterAt(x, z);
  const out: { x: number; z: number; k: number }[] = [];
  const tree = (x: number, z: number): void => {
    if (!blocked(x, z)) out.push({ x, z, k: out.length });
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
  }
  return out;
}

export function buildStreetDressing(city: City): THREE.Group {
  const group = new THREE.Group();
  const bollards = new Batch();
  const doors = city.buildings.map((b) => b.door);
  const bollard = (x: number, z: number, k: number): void => {
    if (doors.some((d) => Math.hypot(d.x - x, d.z - z) < 3) || city.props.some((p) => Math.hypot(p.x - x, p.z - z) < 1.2)) return;
    const g = city.groundHeight(x, z);
    // Not all quite plumb, a few repainted, one in a while knocked crooked.
    const lean = hash(k, 7) < 0.12 ? (hash(k, 8) - 0.5) * 0.25 : (hash(k, 8) - 0.5) * 0.03;
    const shade = hash(k, 9) < 0.25 ? 0x3a3c3f : 0x26282a;
    bollards.add(x, g + 0.45, z, 0.09, 0.9, 0.09, shade, 0, lean, (hash(k, 10) - 0.5) * 0.03);
    bollards.add(x, g + 0.82, z + lean * 0.37, 0.1, 0.06, 0.1, hash(k, 11) < 0.3 ? 0x9a8f6a : 0x8d8f91, 0, lean);
  };
  let n = 0;
  for (const b of city.blocks) {
    if (b.park || !DISTRICTS.has(b.district)) continue;
    const { box } = b;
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
          bollard(cx + sx * t, cz + sz * 0.45, n++);
          bollard(cx + sx * 0.45, cz + sz * t, n++);
        }
      }
    }
  }
  const metalMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.6 });
  group.add(bollards.build(CYL, metalMat, true));
  return group;
}
