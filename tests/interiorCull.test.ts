import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { eyeInRoom, interiorSeen, OccluderGrid, packDoors } from '../src/render/interiorCull';

/** A 10 x 10 m shop from (0,0) to (10,10), door in the middle of the south wall (z = 0) facing -z. */
const shop = { box: { minX: 0, minZ: 0, maxX: 10, maxZ: 10 }, base: 0, height: 8, door: { x: 5, z: 0, facing: Math.PI } };
const doors = packDoors([shop]);

/** A camera at `eye` looking at `at`. */
function frustumFrom(eye: [number, number, number], at: [number, number, number]): THREE.Frustum {
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
  cam.position.set(...eye);
  cam.lookAt(...at);
  cam.updateMatrixWorld();
  return new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
}

describe('interior culling by doors', () => {
  it('sees the rooms through a door in view from the street side', () => {
    const f = frustumFrom([5, 1.7, -20], [5, 1.5, 0]);
    expect(interiorSeen(doors, 5, 1.7, -20, 150, f)).toBe(true);
    // at 45 degrees
    const g = frustumFrom([-5, 1.7, -10], [5, 1.5, 0]);
    expect(interiorSeen(doors, -5, 1.7, -10, 150, g)).toBe(true);
  });
  it('skips them when the door is seen so far from the side that its jambs close it', () => {
    // 85 degrees off straight on, along the street: a 1.7 m gap in a 0.6 m wall shows nothing
    const g = frustumFrom([-30, 1.7, -3], [5, 1.5, 0]);
    expect(interiorSeen(doors, -30, 1.7, -3, 150, g)).toBe(false);
    // the exact limit for a 1.7 m door in a 0.6 m wall: b = 0.85 + 2.83 a; just inside it is seen
    const h = frustumFrom([5 - (0.85 + 2.83 * 3) + 0.05, 1.7, -3], [5, 1.5, 0]);
    expect(interiorSeen(doors, 5 - (0.85 + 2.83 * 3) + 0.05, 1.7, -3, 150, h)).toBe(true);
  });
  it('skips them with the door out of view', () => {
    const f = frustumFrom([5, 1.7, -20], [5, 1.5, -60]);
    expect(interiorSeen(doors, 5, 1.7, -20, 150, f)).toBe(false);
  });
  it('skips them from behind the building (door faces away)', () => {
    const f = frustumFrom([5, 1.7, 30], [5, 1.5, 0]);
    expect(interiorSeen(doors, 5, 1.7, 30, 150, f)).toBe(false);
  });
  it('skips them from beside the wall, behind the door plane', () => {
    const f = frustumFrom([20, 1.7, 3], [5, 1.5, 0]);
    expect(interiorSeen(doors, 20, 1.7, 3, 150, f)).toBe(false);
  });
  it('skips them past the draw distance', () => {
    const f = frustumFrom([5, 1.7, -200], [5, 1.5, 0]);
    expect(interiorSeen(doors, 5, 1.7, -200, 150, f)).toBe(false);
  });
  it('always draws them with the camera inside or right by the building', () => {
    expect(eyeInRoom(doors, 5, 1.7, 5)).toBe(true);
    expect(eyeInRoom(doors, 5, 1.7, -1)).toBe(true); // in the doorway, the camera just outside
    expect(eyeInRoom(doors, 5, 9.9, 5)).toBe(false); // well above the roof
    const away = frustumFrom([5, 1.7, 5], [5, 1.5, 60]);
    expect(interiorSeen(doors, 5, 1.7, 5, 150, away)).toBe(true);
  });
  it('a chunk is seen if any one of its doors is', () => {
    const back = { ...shop, box: { minX: 0, minZ: 20, maxX: 10, maxZ: 30 }, door: { x: 5, z: 30, facing: 0 } };
    const two = packDoors([shop, back]);
    const f = frustumFrom([5, 1.7, 60], [5, 1.5, 30]);
    expect(interiorSeen(two, 5, 1.7, 60, 150, f)).toBe(true);
    expect(interiorSeen(packDoors([shop]), 5, 1.7, 60, 150, f)).toBe(false);
  });

  it('a door hidden behind another building is skipped; one seen past it or down an alley is not', () => {
    // A block in the way: 20 m wide, from z = -20 to -10, between the camera and the shop's door.
    const block = { box: { minX: -5, minZ: -20, maxX: 15, maxZ: -10 }, base: 0, height: 12, door: { x: 5, z: -20, facing: Math.PI } };
    const occ = new OccluderGrid([shop, block], -100, -100, 100, 100);
    const f = frustumFrom([5, 1.7, -40], [5, 1.5, 0]);
    expect(interiorSeen(doors, 5, 1.7, -40, 150, f)).toBe(true);
    expect(interiorSeen(doors, 5, 1.7, -40, 150, f, occ)).toBe(false);
    // from up high (over the block's roof) the door is seen again
    const up = frustumFrom([5, 60, -40], [5, 1.5, 0]);
    expect(interiorSeen(doors, 5, 60, -40, 150, up, occ)).toBe(true);
    // two blocks with a 1.5 m alley between them: the alley never blocks
    const left = { ...block, box: { minX: -5, minZ: -20, maxX: 4.25, maxZ: -10 } };
    const right = { ...block, box: { minX: 5.75, minZ: -20, maxX: 15, maxZ: -10 } };
    const alley = new OccluderGrid([shop, left, right], -100, -100, 100, 100);
    expect(interiorSeen(doors, 5, 1.7, -40, 150, f, alley)).toBe(true);
    // the door's edge still in sight past the corner of the block counts
    const corner = { ...block, box: { minX: -30, minZ: -20, maxX: 5, maxZ: -10 } };
    const g = new OccluderGrid([shop, corner], -100, -100, 100, 100);
    const h = frustumFrom([6.5, 1.7, -40], [6.5, 1.5, 0]);
    expect(interiorSeen(doors, 6.5, 1.7, -40, 150, h, g)).toBe(true);
    // the occluder grid itself: cells wholly inside a footprint only
    expect(occ.roofAt(5, -15)).toBe(12);
    expect(occ.roofAt(5, -25)).toBe(-Infinity);
    expect(occ.clear(5, 1.7, -40, 5, 1.5, -1)).toBe(false);
    expect(occ.clear(30, 1.7, -40, 30, 1.5, -1)).toBe(true);
  });
});
