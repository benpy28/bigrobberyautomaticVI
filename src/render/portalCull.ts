/**
 * Ultra: indoor culling. Inside a building the only way out is the front door (1.7 x 2.7 m: the
 * windows inside are lit panels, not glass), so everything outside the building that can't be seen
 * through that doorway is skipped in the main pass: the whole city behind the walls was still being
 * drawn (2,600 draws in a hospital reception).
 *
 * The test is a pyramid from the camera through the door's outer rectangle (a superset of what the
 * thick doorway lets through), plus the building's own box (its rooms are always drawn). A culled
 * mesh that casts shadows is moved for the frame to a shadow-only layer (the sun's cascades still draw
 * it, so a shadow falling in through the door is unchanged); one that doesn't is just hidden. Every
 * change is undone at the start of the next frame (`restore`), before anything else looks at it.
 * Near the door (`DOOR_CLEAR`) it is off, so walking out never pops.
 *
 * The geometry is pure (planes, the door rectangle, the inside test) and tested (tests/portalCull.test.ts).
 */
import * as THREE from 'three';

/** Shadow-only layers (CityShadow enables them: 3 in both cascades, 4 in the near one only). */
export const SHADOW_ONLY_LAYER = 3;
export const SHADOW_ONLY_NEAR_LAYER = 4;
/** Within this distance (m) of the door's inner face the culling is off (no pop walking out). */
export const DOOR_CLEAR = 2.2;
/** Slack (m) round the door opening. */
const SLACK = 0.3;

export interface DoorRect {
  /** Door centre on the outer face. */
  x: number;
  z: number;
  /** Outward unit normal. */
  nx: number;
  nz: number;
  /** Floor and top of the opening. */
  y0: number;
  y1: number;
  /** Half the opening's width. */
  half: number;
}

/** The door rectangle from a building's door (heading out), floor height and opening size. */
export function doorRect(door: { x: number; z: number; facing: number }, base: number, width: number, height: number): DoorRect {
  return { x: door.x, z: door.z, nx: Math.sin(door.facing), nz: Math.cos(door.facing), y0: base - SLACK, y1: base + height + SLACK, half: width / 2 + SLACK };
}

/** Distance (m) from a point inside to the door's plane (the outer face; the wall is `wall` thick). */
export function doorDistance(r: DoorRect, x: number, z: number): number {
  return (r.x - x) * r.nx + (r.z - z) * r.nz;
}

/**
 * The four side planes of the pyramid from `eye` through the door rectangle, normals pointing in.
 * Returns false when the eye is not behind the door (on or outside its plane): no pyramid then.
 */
export function portalPlanes(eye: THREE.Vector3, r: DoorRect, out: THREE.Plane[]): boolean {
  if (doorDistance(r, eye.x, eye.z) <= 0.05) return false;
  const ux = -r.nz;
  const uz = r.nx;
  const c = [
    new THREE.Vector3(r.x - ux * r.half, r.y0, r.z - uz * r.half),
    new THREE.Vector3(r.x + ux * r.half, r.y0, r.z + uz * r.half),
    new THREE.Vector3(r.x + ux * r.half, r.y1, r.z + uz * r.half),
    new THREE.Vector3(r.x - ux * r.half, r.y1, r.z - uz * r.half),
  ];
  const mid = new THREE.Vector3(r.x + r.nx * 5, (r.y0 + r.y1) / 2, r.z + r.nz * 5);
  for (let i = 0; i < 4; i++) {
    const p = out[i];
    p.setFromCoplanarPoints(eye, c[i], c[(i + 1) % 4]);
    // Inward: a point just through the middle of the door is on the positive side.
    if (p.distanceToPoint(mid) < 0) p.negate();
  }
  return true;
}

/** Is a sphere entirely outside the pyramid (some side plane has it wholly behind)? */
export function outsidePortal(planes: readonly THREE.Plane[], s: THREE.Sphere): boolean {
  for (let i = 0; i < 4; i++) if (planes[i].distanceToPoint(s.center) < -s.radius) return true;
  return false;
}

/** Does a sphere touch the box (x/z footprint, y range)? */
export function sphereTouchesBox(s: THREE.Sphere, minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number): boolean {
  const c = s.center;
  const dx = Math.max(minX - c.x, 0, c.x - maxX);
  const dy = Math.max(minY - c.y, 0, c.y - maxY);
  const dz = Math.max(minZ - c.z, 0, c.z - maxZ);
  return dx * dx + dy * dy + dz * dz <= s.radius * s.radius;
}

export class PortalCull {
  active = false;
  /** Meshes culled this frame (main pass) and moved to a shadow layer / hidden, for the overlay. */
  culled = 0;
  private planes = [new THREE.Plane(), new THREE.Plane(), new THREE.Plane(), new THREE.Plane()];
  private box = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
  /** Undo list: object, then its layer mask and visibility before. */
  private undo: THREE.Object3D[] = [];
  private undoMask: number[] = [];
  private undoVis: boolean[] = [];
  private s = new THREE.Sphere();

  /** Put everything back as it was (start of each frame). */
  restore(): void {
    const u = this.undo;
    for (let i = 0; i < u.length; i++) {
      u[i].layers.mask = this.undoMask[i];
      u[i].visible = this.undoVis[i];
    }
    u.length = 0;
    this.undoMask.length = 0;
    this.undoVis.length = 0;
    this.active = false;
    this.culled = 0;
  }

  /** Set up for this frame: eye inside the building box, looking out through `door`. */
  begin(eye: THREE.Vector3, door: DoorRect, box: { minX: number; maxX: number; minZ: number; maxZ: number }, y0: number, y1: number): boolean {
    this.active = portalPlanes(eye, door, this.planes);
    const b = this.box;
    b.minX = box.minX;
    b.maxX = box.maxX;
    b.minZ = box.minZ;
    b.maxZ = box.maxZ;
    b.minY = y0;
    b.maxY = y1;
    return this.active;
  }

  /** Can this world-space sphere be seen (inside the building, or through the door)? */
  sees(s: THREE.Sphere): boolean {
    const b = this.box;
    if (sphereTouchesBox(s, b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ)) return true;
    return !outsidePortal(this.planes, s);
  }

  /** Test one renderable by its bounding sphere; cull it if it can't be seen. Returns true if culled. */
  test(o: THREE.Object3D): boolean {
    const mesh = o as THREE.Mesh;
    let bs: THREE.Sphere | null = null;
    if ((o as THREE.InstancedMesh).isInstancedMesh) bs = (o as THREE.InstancedMesh).boundingSphere;
    else if (mesh.geometry) bs = mesh.geometry.boundingSphere;
    if (!bs || !o.frustumCulled) return false;
    const s = this.s.copy(bs).applyMatrix4(o.matrixWorld);
    if (this.sees(s)) return false;
    this.cull(o);
    return true;
  }

  /** Cull a renderable for this frame: casters go to the shadow-only layers, the rest are hidden. */
  cull(o: THREE.Object3D): void {
    const m = o.layers.mask;
    this.undo.push(o);
    this.undoMask.push(m);
    this.undoVis.push(o.visible);
    this.culled++;
    if (o.castShadow && m & 5) {
      o.layers.mask = (m & 1 ? 1 << SHADOW_ONLY_LAYER : 0) | (m & 4 ? 1 << SHADOW_ONLY_NEAR_LAYER : 0);
    } else o.visible = false;
  }

  /** Walk a subtree (visible parts only) and test every renderable in it. */
  walk(o: THREE.Object3D): void {
    if (!o.visible) return;
    if ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine) {
      // (a hidden mesh takes its subtree with it; one moved to a shadow layer doesn't)
      if (this.test(o) && !o.visible) return;
    }
    const ch = o.children;
    for (let i = 0; i < ch.length; i++) this.walk(ch[i]);
  }

  /** Cull every renderable under `root` (a car outside the view through the door). */
  cullTree(root: THREE.Object3D): void {
    if (!root.visible) return;
    if ((root as THREE.Mesh).isMesh) this.cull(root);
    const ch = root.children;
    for (let i = 0; i < ch.length; i++) this.cullTree(ch[i]);
  }
}
