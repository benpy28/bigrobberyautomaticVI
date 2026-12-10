import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { doorDistance, doorRect, outsidePortal, PortalCull, portalPlanes, SHADOW_ONLY_LAYER, SHADOW_ONLY_NEAR_LAYER, sphereTouchesBox } from '../src/render/portalCull';

// A 20 x 20 m building on x 0..20, z 0..20, its door on the z+ face at x = 10 (facing +z: heading 0).
const box = { minX: 0, maxX: 20, minZ: 0, maxZ: 20 };
const door = doorRect({ x: 10, z: 20, facing: 0 }, 0, 1.7, 2.7);
const eye = new THREE.Vector3(10, 1.6, 8);
const sph = (x: number, y: number, z: number, r: number) => new THREE.Sphere(new THREE.Vector3(x, y, z), r);

describe('indoor culling (portalCull.ts)', () => {
  it('door rectangle and distance', () => {
    expect(door.nx).toBeCloseTo(0);
    expect(door.nz).toBeCloseTo(1);
    expect(doorDistance(door, 10, 8)).toBeCloseTo(12);
    expect(doorDistance(door, 10, 21)).toBeLessThan(0);
  });

  it('the pyramid through the door: straight out is seen, off to the side and behind the walls is not', () => {
    const planes = [new THREE.Plane(), new THREE.Plane(), new THREE.Plane(), new THREE.Plane()];
    expect(portalPlanes(eye, door, planes)).toBe(true);
    // straight out through the door, across the street
    expect(outsidePortal(planes, sph(10, 1.6, 40, 1))).toBe(false);
    // the line from the eye through the door's edge, far away: just inside
    expect(outsidePortal(planes, sph(10 + (0.85 / 12) * 60, 1.6, 68, 0.5))).toBe(false);
    // well to the side of the door's view, out in the street
    expect(outsidePortal(planes, sph(40, 1.6, 30, 2))).toBe(true);
    // behind the building
    expect(outsidePortal(planes, sph(10, 1.6, -30, 3))).toBe(true);
    // high above the door's view (a roof across the street)
    expect(outsidePortal(planes, sph(10, 40, 30, 3))).toBe(true);
    // a big object that overlaps the view cone is kept
    expect(outsidePortal(planes, sph(30, 1.6, 40, 25))).toBe(false);
    // no pyramid from outside the door plane
    expect(portalPlanes(new THREE.Vector3(10, 1.6, 25), door, planes)).toBe(false);
  });

  it('sphere against the building box', () => {
    expect(sphereTouchesBox(sph(10, 2, 10, 1), 0, 20, 0, 10, 0, 20)).toBe(true);
    expect(sphereTouchesBox(sph(-3, 2, 10, 2), 0, 20, 0, 10, 0, 20)).toBe(false);
    expect(sphereTouchesBox(sph(-3, 2, 10, 4), 0, 20, 0, 10, 0, 20)).toBe(true);
  });

  it('culls by layers for casters (shadows stay), hides the rest, and restores everything', () => {
    const pc = new PortalCull();
    expect(pc.begin(eye, door, box, -1, 12)).toBe(true);
    const geo = new THREE.BoxGeometry(2, 2, 2);
    geo.computeBoundingSphere();
    const mk = (x: number, z: number, cast: boolean, layer = 0) => {
      const m = new THREE.Mesh(geo);
      m.position.set(x, 1, z);
      m.castShadow = cast;
      m.layers.set(layer);
      m.updateMatrixWorld();
      return m;
    };
    const room = mk(5, 5, true); // inside the building
    const street = mk(10, 35, true); // through the door
    const sideCaster = mk(45, 30, true); // off to the side, casts
    const sideNear = mk(45, 32, true, 2); // off to the side, near-cascade caster
    const sideFlat = mk(45, 34, false); // off to the side, no shadow
    const root = new THREE.Group();
    root.add(room, street, sideCaster, sideNear, sideFlat);
    pc.walk(root);
    expect(room.layers.mask).toBe(1);
    expect(street.layers.mask).toBe(1);
    expect(sideCaster.layers.mask).toBe(1 << SHADOW_ONLY_LAYER);
    expect(sideNear.layers.mask).toBe(1 << SHADOW_ONLY_NEAR_LAYER);
    expect(sideFlat.visible).toBe(false);
    expect(pc.culled).toBe(3);
    pc.restore();
    expect(sideCaster.layers.mask).toBe(1);
    expect(sideNear.layers.mask).toBe(4);
    expect(sideFlat.visible).toBe(true);
    expect(pc.active).toBe(false);
  });
});
