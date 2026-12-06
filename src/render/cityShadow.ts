/**
 * Ultra: the sun's two shadow cascades, fitted for a street-level camera in a city.
 *
 * three's SunLightShadow splits the view range half-uniformly, which puts the near cascade out past
 * 150 m. Here the split is a fixed distance (`split`, ~60 m), so shadows at your feet and on the cars
 * around you are crisp (a few cm per texel) and the far cascade still covers the skyline out to
 * `camera.far` (buildings 600 m away keep their shadows). Same fitting as three's: bounding spheres
 * of the frustum slices, snapped to the texel grid so nothing shimmers as the camera moves.
 */
import { Matrix4, OrthographicCamera, PerspectiveCamera, Vector3, Light } from 'three';
import { SunLightShadow } from 'three/examples/jsm/lights/SunLightShadow.js';

const orient = new Matrix4();
const viewToLight = new Matrix4();
const lightDir = new Vector3();
const up = new Vector3();
const center = new Vector3();
const nearC = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
const farC = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
const corners = Array.from({ length: 8 }, () => new Vector3());

interface Internals {
  _cameras: OrthographicCamera[];
  _matrices: Matrix4[];
  _frustums: unknown[];
  _viewports: { set(x: number, y: number, z: number, w: number): void }[];
  _cascadeData: { set(x: number, y: number, z: number, w: number): void; z: number }[];
  _updateMatrix(cam: OrthographicCamera, m: Matrix4, f: unknown, v: unknown): void;
}

export class CityShadow extends SunLightShadow {
  /** View distance (m) where the near cascade hands over to the far one. */
  split = 60;
  /** Fraction of each cascade's depth range that blends into the next. */
  fade = 0.15;

  override updateMatrices(light: Light, viewCamera?: PerspectiveCamera): void {
    if (viewCamera === undefined) return;
    const self = this as unknown as Internals;
    const n = 2;
    const insetX = Math.min(0.25, (Math.ceil(this.radius) + 1) / this.mapSize.x);
    const insetY = Math.min(0.25, (Math.ceil(this.radius) + 1) / this.mapSize.y);
    for (let i = 0; i < n; i++) self._viewports[i].set(i + insetX, insetY, 1 - 2 * insetX, 1 - 2 * insetY);
    const resX = this.mapSize.x * (1 - 2 * insetX);
    const resY = this.mapSize.y * (1 - 2 * insetY);
    const res = Math.min(resX, resY);

    const camNear = viewCamera.near;
    const camFar = Math.max(camNear + 1e-6, Math.min(this.camera.far, viewCamera.far));
    const splits = [camNear, Math.min(this.split, camFar * 0.5), camFar];

    lightDir.setFromMatrixPosition(light.matrixWorld).negate().normalize();
    up.set(0, 1, 0);
    if (Math.abs(up.dot(lightDir)) > 0.99) up.set(0, 0, 1);
    orient.lookAt(center.set(0, 0, 0), lightDir, up);
    viewToLight.copy(orient).transpose().multiply(viewCamera.matrixWorld);

    const inv = viewCamera.projectionMatrixInverse;
    let maxZ = -Infinity;
    for (let i = 0; i < 4; i++) {
      const x = i === 0 || i === 1 ? 1 : -1;
      const y = i === 0 || i === 3 ? 1 : -1;
      const nc = nearC[i].set(x, y, -1).applyMatrix4(inv);
      farC[i].copy(nc).multiplyScalar(camFar / camNear);
      nc.applyMatrix4(viewToLight);
      farC[i].applyMatrix4(viewToLight);
      maxZ = Math.max(maxZ, nc.z, farC[i].z);
    }
    // Raise the ceiling towards the light so tall casters outside the view still cast into it.
    maxZ += Math.min(camFar, 400);
    const shadowNear = this.camera.near;

    for (let i = 0; i < n; i++) {
      const cNear = i === 0 ? splits[0] : self._cascadeData[i - 1].z;
      const cFar = splits[i + 1];
      const fadeStart = cFar - this.fade * (cFar - splits[i]);
      self._cascadeData[i].set(i === 0 ? -1e10 : cNear, i === n - 1 ? cFar : cFar, fadeStart, 0);
      const a0 = (cNear - camNear) / (camFar - camNear);
      const a1 = (cFar - camNear) / (camFar - camNear);
      center.set(0, 0, 0);
      for (let j = 0; j < 4; j++) {
        corners[j * 2].lerpVectors(nearC[j], farC[j], a0);
        corners[j * 2 + 1].lerpVectors(nearC[j], farC[j], a1);
        center.add(corners[j * 2]).add(corners[j * 2 + 1]);
      }
      center.multiplyScalar(1 / 8);
      let r2 = 0;
      let minZ = Infinity;
      for (let j = 0; j < 8; j++) {
        r2 = Math.max(r2, corners[j].distanceToSquared(center));
        minZ = Math.min(minZ, corners[j].z);
      }
      let radius = Math.sqrt(r2);
      if (res > 1) {
        radius /= 1 - 1 / res;
        const tx = (2 * radius) / resX;
        const ty = (2 * radius) / resY;
        center.x = Math.round(center.x / tx) * tx;
        center.y = Math.round(center.y / ty) * ty;
      }
      center.z = maxZ + shadowNear;
      center.applyMatrix4(orient);
      const cam = self._cameras[i];
      cam.position.copy(center);
      cam.quaternion.setFromRotationMatrix(orient);
      cam.left = -radius;
      cam.right = radius;
      cam.top = radius;
      cam.bottom = -radius;
      cam.near = shadowNear;
      cam.far = maxZ - minZ + 2 * shadowNear;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      self._updateMatrix(cam, self._matrices[i], self._frustums[i], self._viewports[i]);
    }
  }
}
