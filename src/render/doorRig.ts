/**
 * Front doors on their hinges (renderer only; nothing here touches the simulation).
 *
 * A door is the body's own panel cut out of it (Ultra: vehicleHD.ts cuts it from the lofted shell;
 * High: vehicleModel.ts cuts it from the box body). While it's shut nothing extra is drawn: the
 * body's full geometry shows. While it's open, the body meshes that held it switch to geometry
 * without it (`BodyCut`, a draw range over the same buffers: no copies), the door swings on its
 * hinge with its inner card, and the opening shows its jambs and the cabin behind.
 *
 * Everything is built the first time the door opens (no extra nodes on cars nobody gets into).
 * The door's pieces copy their material from the body mesh they were cut from every frame they
 * show, so paint, dents, burnt paint and cracked glass match; bullet holes in the door ride on it.
 */
import * as THREE from 'three';

/** One body mesh that changes while a door is open: its geometry per open-door mask (bit 1 left, 2 right). */
export interface CutMesh {
  mesh: THREE.Mesh;
  /** Geometry per mask 0..3 (0 = shut); null hides the mesh. */
  geo: (THREE.BufferGeometry | null)[];
}

/** The body meshes a car's doors are cut from, shared by its two doors. */
export class BodyCut {
  mask = 0;
  readonly meshes: CutMesh[] = [];

  set(mask: number): void {
    if (mask === this.mask) return;
    this.mask = mask;
    for (const c of this.meshes) {
      const g = c.geo[mask];
      if (g) {
        c.mesh.geometry = g;
        if (c.mesh.userData.doorHidden) (c.mesh.visible = true), (c.mesh.userData.doorHidden = false);
      } else if (c.mesh.visible) (c.mesh.visible = false), (c.mesh.userData.doorHidden = true);
    }
  }
}

/** Builds a door's meshes into its rig (called once, the first time it opens). */
export interface DoorMaker {
  make(rig: DoorRig): void;
}

/** Body-space box a bullet hole must be in to ride on the door. */
export interface DoorBounds {
  z0: number;
  z1: number;
  y0: number;
  y1: number;
}

const _m = new THREE.Matrix4();

export class DoorRig {
  /** At the hinge, tilted with the body side. */
  hinge: THREE.Group | null = null;
  /** Swings about the hinge (rotation.y). */
  swing: THREE.Group | null = null;
  /** Undoes the hinge's transform: the door's pieces are in body space. */
  inner: THREE.Group | null = null;
  /** The opening in the body (jambs, cabin): shown while the door is open or gone. */
  aperture: THREE.Group | null = null;
  /** Door meshes and the body meshes they copy their material from. */
  readonly follow: [THREE.Mesh, THREE.Mesh][] = [];
  /** The door is drawn / the opening is drawn. */
  shown = false;
  open = false;

  constructor(
    readonly body: THREE.Group,
    readonly cut: BodyCut,
    /** +1 left (+x, the driver's), -1 right. */
    readonly side: 1 | -1,
    /** Hinge point (body space) and its inward lean (rad). */
    readonly pivot: THREE.Vector3,
    readonly lean: number,
    readonly bounds: DoorBounds,
    private readonly maker: DoorMaker,
  ) {}

  private build(): void {
    const hinge = new THREE.Group();
    hinge.position.copy(this.pivot);
    // Top leaning in, like the body side the hinges are bolted to.
    hinge.rotation.z = this.side * this.lean;
    const swing = new THREE.Group();
    const inner = new THREE.Group();
    hinge.updateMatrix();
    _m.copy(hinge.matrix).invert();
    _m.decompose(inner.position, inner.quaternion, inner.scale);
    hinge.add(swing);
    swing.add(inner);
    const aperture = new THREE.Group();
    hinge.visible = false;
    aperture.visible = false;
    this.hinge = hinge;
    this.swing = swing;
    this.inner = inner;
    this.aperture = aperture;
    this.maker.make(this);
    // The merged far copy (vehicleLod.ts) must never pick these up.
    hinge.traverse((o) => (o.userData.door = true));
    aperture.traverse((o) => (o.userData.door = true));
    this.body.add(hinge, aperture);
  }

  /** Add a door piece (body space) that copies its material from `src`. */
  addPiece(mesh: THREE.Mesh, src?: THREE.Mesh): void {
    this.inner!.add(mesh);
    if (src) this.follow.push([mesh, src]);
  }

  /** Add a piece of the opening (body space) that copies its material from `src`. */
  addOpening(mesh: THREE.Mesh, src?: THREE.Mesh): void {
    this.aperture!.add(mesh);
    if (src) this.follow.push([mesh, src]);
  }

  /**
   * Pose the door: `angle` (rad, 0 = shut) when `door` is drawn; `open` shows the opening and takes
   * the door out of the body. A door hanging loose is drawn open; one torn off is open, not drawn.
   */
  pose(angle: number, door: boolean, open: boolean): void {
    if (!door && !open && !this.shown && !this.open) return;
    if (!this.hinge) this.build();
    this.shown = door;
    this.open = open;
    this.hinge!.visible = door;
    this.aperture!.visible = open;
    this.swing!.rotation.y = -this.side * angle;
    const bit = this.side > 0 ? 1 : 2;
    this.cut.set(open ? this.cut.mask | bit : this.cut.mask & ~bit);
    for (const [d, s] of this.follow) if (d.material !== s.material) d.material = s.material;
    this.syncHoles(door);
  }

  /** Bullet holes in the door's panel ride on it while it's drawn (renderer.ts keeps them on the body). */
  private syncHoles(door: boolean): void {
    const inner = this.inner!;
    const holes = (this.body.userData.holes as THREE.Mesh[] | undefined) ?? [];
    for (let i = inner.children.length - 1; i >= 0; i--) {
      const h = inner.children[i];
      if (!h.userData.base?.hole) continue;
      if (!holes.includes(h as THREE.Mesh)) inner.remove(h);
      else if (!door) this.body.add(h);
    }
    if (!door) return;
    const b = this.bounds;
    for (const h of holes) {
      if (h.parent !== this.body) continue;
      const p = h.position;
      if (p.x * this.side > 0 && p.z < b.z0 && p.z > b.z1 && p.y > b.y0 && p.y < b.y1) inner.add(h);
    }
  }
}
