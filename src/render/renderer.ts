/**
 * Three.js view of the Simulation. Reads sim state every frame; never writes
 * gameplay state. Owns the scene, lighting/day cycle, entity models, effects
 * and the third-person / chase camera rig with a wall-collision spring arm.
 */
import * as THREE from 'three';
import type { Quality } from './quality';
import type { FallenProp } from '../world/knockdown';
import { SHIRTS } from '../ai/peds';
import type { Simulation } from '../game/simulation';
import { clamp, damp, forward, rayVsBox3, right, wrapAngle } from '../core/math';
import { speed, forwardSpeed } from '../vehicle/vehicle';
import { WEAPONS } from '../player/player';
import { buildCity, CityView } from './cityMesh';
import { PeopleRenderer, Pose } from './people';
import { PeopleRendererHD } from './peopleHD';
import { BRAKE_OFF, BRAKE_ON, buildVehicle, VehicleModel } from './vehicleModel';
import { Effects } from './effects';
import { Sky } from './sky';
import { PhysicalSky } from './skyPhysical';
import { CityShadow } from './cityShadow';
import { UltraPipeline } from './ultra';
import { setVehicleEnv } from './vehicleHD';
import { boostGlows, BOX, CYL, GLASS as GLASS_MAT, glow, mat, SPHERE } from './materials';

const SIREN_RED = glow(0xff1030);
const SIREN_BLUE = glow(0x2050ff);
const SIREN_OFF_R = mat(0x440000);
const SIREN_OFF_B = mat(0x000044);
const BURNT = mat(0x1c1a1a, { rough: 1 });
/** Ultra: how many street lamps near the camera are real lights. */
const LAMP_LIGHTS = 14;

/** Length of a full in-game day in real seconds. */
export { DAY_LENGTH } from '../game/simulation';

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  /** Far plane just past the fog: in a city this size, drawing beyond it is wasted work. */
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1150);
  private sky: Sky | PhysicalSky;
  /** Ultra only: the physically based sky (same object as `sky`). */
  private psky: PhysicalSky | null = null;
  private cityView: CityView;
  private people: PeopleRenderer | PeopleRendererHD;
  private vehicles = new Map<number, VehicleModel & { burnt: boolean }>();
  private effects = new Effects();
  private heli: THREE.Group;
  private heliRotor: THREE.Mesh;
  private heliTail: THREE.Mesh;
  private spot: THREE.SpotLight;
  private spotCone: THREE.Mesh;
  private pickups = new Map<number, THREE.Object3D>();
  private cams: { group: THREE.Group; led: THREE.Mesh; cone: THREE.Mesh }[] = [];
  private searchRing: THREE.Mesh;
  private jobBeam: THREE.Mesh;
  private elapsed = 0;
  /** Time of day comes from the simulation clock (sleeping skips it forward). */
  get timeOfDay(): number {
    return this.sim.clock;
  }

  // Camera rig state.
  yaw = 0;
  pitch = 0.28;
  private camPos = new THREE.Vector3();
  private lastMouse = 0;
  private recoil = 0;
  private aimBlend = 0;
  aimYaw = 0;
  aimPitch = 0;
  private lastShotCooldown = 0;

  /** Low detail: no shadows or antialiasing, lower resolution, shorter view distance. */
  readonly low: boolean;
  /** Ultra: cinematic post-processing chain, 4K shadows, longer view (strong GPUs). */
  readonly ultra: boolean;
  private cine: UltraPipeline | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envScene: THREE.Scene | null = null;
  private pmrem: THREE.PMREMGenerator | null = null;
  private envClock = -1;
  private envWet = -1;
  private envAt = 0;
  /** Ultra: real lights in the street lamps nearest the camera (the rest glow only). */
  private lampLights: THREE.PointLight[] = [];
  private lamps: { x: number; y: number; z: number; prop: number; warm: boolean }[] = [];
  private lampPick = -1;
  private lampAt = new THREE.Vector3(1e9, 0, 0);
  private lastCamPos = new THREE.Vector3();
  private roll = 0;
  /** Ultra "cinematic mode" (C): letterbox, no HUD, longer lens, shallower focus. */
  cinematic = false;
  private bars = 0;
  private focusDist = 6;
  private boomLen = 4.4;
  private aimDist = 20;
  private lastHeading = 0;
  /** Cars and interiors past these distances aren't drawn. */
  private carDraw: number;
  private interiorDraw: number;

  constructor(private readonly sim: Simulation, canvas: HTMLCanvasElement, quality: Quality = 'high') {
    this.low = quality === 'low';
    this.ultra = quality === 'ultra';
    this.carDraw = this.low ? 180 : this.ultra ? 700 : 420;
    this.interiorDraw = this.low ? 70 : this.ultra ? 260 : 160;
    // Ultra antialiases in its own (multisampled) render target, so the canvas doesn't need to.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 'high', powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(this.low ? Math.min(window.devicePixelRatio, 1) * 0.8 : Math.min(window.devicePixelRatio, this.ultra ? 2 : 1.75));
    this.renderer.shadowMap.enabled = !this.low;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.fog = new THREE.Fog(0x7a4a7a, 140, 620);
    if (this.ultra) {
      // Physical sky and light; the post chain draws the haze (aerial perspective), so the plain
      // distance fog is pushed out of reach.
      this.psky = new PhysicalSky(this.scene);
      this.sky = this.psky;
    } else {
      this.sky = new Sky(this.scene);
    }
    if (this.low) {
      this.camera.far = 470;
      this.sky.sun.castShadow = false;
      this.sky.dome.scale.setScalar(0.42); // stays inside the shorter far plane
    }
    if (this.ultra && this.psky) {
      // See further, with two shadow cascades: crisp at your feet, still there on the skyline.
      this.camera.far = 1700;
      this.sky.dome.scale.setScalar(1.5);
      const sun = this.psky.sun;
      const sh = new CityShadow();
      sun.shadow.dispose();
      sun.shadow = sh;
      const soft = /swiftshader|llvmpipe|software/i.test(this.gpuName());
      sh.mapSize.set(soft ? 1536 : 4096, soft ? 1536 : 4096);
      sh.camera.near = 0.5;
      sh.camera.far = 650;
      sh.split = 58;
      sh.radius = 2.2;
      sh.bias = -0.00004;
      sh.normalBias = 0.05;
      // Shadows are drawn once per frame (not again for the AO pass's own render).
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.shadowMap.needsUpdate = true;
      // Sky reflections and sky light: cars, glass, wet paint and every rough surface take the real
      // sky's colour and brightness from a reflection map baked from the dome (no sun disc in it).
      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envScene = new THREE.Scene();
      this.envScene.add(new THREE.Mesh(this.sky.dome.geometry, this.sky.dome.material));
      this.scene.environmentIntensity = 1;
      boostGlows(3);
    }
    this.people = this.ultra ? new PeopleRendererHD() : new PeopleRenderer();
    this.cityView = buildCity(sim.city, this.ultra);
    if (this.ultra) {
      this.lightFacadesFromSky();
      this.setupLampLights();
    }
    this.scene.add(this.cityView.group, this.people.group, this.effects.group);

    // Police helicopter.
    this.heli = new THREE.Group();
    const hb = new THREE.Mesh(SPHERE, mat(0x1f2937, { metal: 0.5, rough: 0.4 }));
    hb.scale.set(1.6, 1.4, 2.6);
    this.heli.add(hb);
    const glassH = new THREE.Mesh(SPHERE, new THREE.MeshStandardMaterial({ color: 0x223344, roughness: 0.1, metalness: 0.7 }));
    glassH.scale.set(1.3, 1.0, 1.4);
    glassH.position.set(0, 0.2, 1.4);
    this.heli.add(glassH);
    this.heliTail = new THREE.Mesh(BOX, mat(0x1f2937));
    this.heliTail.scale.set(0.35, 0.35, 5);
    this.heliTail.position.set(0, 0.3, -4);
    this.heli.add(this.heliTail);
    this.heliRotor = new THREE.Mesh(BOX, mat(0x111111));
    this.heliRotor.scale.set(11, 0.06, 0.4);
    this.heliRotor.position.y = 1.6;
    this.heli.add(this.heliRotor);
    for (const s of [-1, 1]) {
      const skid = new THREE.Mesh(BOX, mat(0x111111));
      skid.scale.set(0.12, 0.12, 3.4);
      skid.position.set(s * 1.1, -1.5, 0);
      this.heli.add(skid);
    }
    const beacon = new THREE.Mesh(BOX, SIREN_RED);
    beacon.scale.setScalar(0.3);
    beacon.position.set(0, 1.4, -1);
    this.heli.add(beacon);
    this.heli.visible = false;
    this.scene.add(this.heli);
    this.spot = new THREE.SpotLight(0xe8f4ff, 0, 160, 0.22, 0.4, 1.2);
    this.scene.add(this.spot, this.spot.target);
    this.spotCone = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 24, 1, true).translate(0, -0.5, 0), new THREE.MeshBasicMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.scene.add(this.spotCone);

    // CCTV cameras.
    for (const c of sim.cameras) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(BOX, mat(0xe5e7eb));
      body.scale.set(0.22, 0.2, 0.45);
      g.add(body);
      const lens = new THREE.Mesh(CYL, mat(0x111111));
      lens.rotation.x = Math.PI / 2;
      lens.scale.set(0.08, 0.1, 0.08);
      lens.position.z = 0.26;
      g.add(lens);
      const led = new THREE.Mesh(BOX, glow(0xff2030));
      led.scale.setScalar(0.05);
      led.position.set(0.08, 0.1, 0.18);
      g.add(led);
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(Math.tan(c.fov / 2) * c.range, c.range, 24, 1, true).translate(0, -c.range / 2, 0).rotateX(-Math.PI / 2 + 0.0),
        new THREE.MeshBasicMaterial({ color: 0xff3050, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
      );
      cone.rotation.x = Math.PI;
      cone.visible = false;
      g.add(cone);
      g.position.set(c.x, c.y, c.z);
      g.rotation.order = 'YXZ';
      g.rotation.y = c.heading;
      g.rotation.x = 0.35;
      this.scene.add(g);
      this.cams.push({ group: g, led, cone });
    }

    // Police search-area ring (visible in-world when searching).
    this.searchRing = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff4060, transparent: true, opacity: 0.35, toneMapped: false, depthWrite: false }));
    this.searchRing.visible = false;
    this.scene.add(this.searchRing);
    this.jobBeam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 30, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.jobBeam.visible = false;
    this.scene.add(this.jobBeam);

    this.yaw = sim.player.heading;
    if (this.ultra) {
      this.cine = new UltraPipeline(this.renderer, this.scene, this.camera, () => [
        this.sky.dome, this.spotCone, this.searchRing, this.jobBeam, this.effects.group, ...(this.rain ? [this.rain] : []), ...this.cams.map((c) => c.cone),
      ]);
    }
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.cine?.setSize(w, h, this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Mouse look input (pixels). */
  look(dx: number, dy: number): void {
    const sens = 0.0023 / (this.aimBlend > 0.5 ? Math.max(1, this.zoom()) * 0.8 : 1);
    this.yaw = wrapAngle(this.yaw - dx * sens);
    this.pitch = clamp(this.pitch + dy * sens, -0.5, 1.25);
    if (dx !== 0 || dy !== 0) this.lastMouse = this.elapsed;
  }

  private zoom(): number {
    return WEAPONS[this.sim.player.weapon].zoom;
  }

  /** Spring arm: shorten the boom if a wall is between pivot and camera. */
  private boom(px: number, py: number, pz: number, dx: number, dy: number, dz: number, len: number): number {
    let best = len;
    const ex = px + dx * len;
    const ez = pz + dz * len;
    this.sim.city.grid.forEachIn(Math.min(px, ex) - 0.5, Math.min(pz, ez) - 0.5, Math.max(px, ex) + 0.5, Math.max(pz, ez) + 0.5, (s) => {
      if (!s.collide || s.kind === 'doorway' || s.kind === 'furniture') return;
      const t = rayVsBox3(px, py, pz, dx, dy, dz, s.box.minX - 0.25, s.minY - 0.25, s.box.minZ - 0.25, s.box.maxX + 0.25, s.maxY + 0.25, s.box.maxZ + 0.25, best);
      if (t >= 0 && t < best) best = t;
    });
    return Math.max(0.35, best - 0.15);
  }

  private updateCamera(dt: number, aiming: boolean): void {
    const sim = this.sim;
    const v = sim.playerVehicle;
    const p = sim.player;
    this.aimBlend = damp(this.aimBlend, aiming && !v ? 1 : 0, 12, dt);
    let pivot: THREE.Vector3;
    let dist: number;
    let fov = 70;
    if (v) {
      const sp = speed(v);
      // Chase cam: drift back behind the car when the mouse is idle.
      if (this.elapsed - this.lastMouse > 1.0 && sp > 2) {
        const fs = forwardSpeed(v);
        // Mostly behind the car, leaning a little into a slide. Blend as an offset from the heading:
        // mixing raw angles goes badly wrong across +-180 degrees (and heading isn't wrapped).
        const slip = sp > 5 ? wrapAngle(Math.atan2(v.vx, v.vz) - v.heading) : 0;
        const target = fs < -2 ? v.heading + Math.PI : v.heading + Math.max(-0.6, Math.min(0.6, slip)) * 0.35;
        this.yaw = wrapAngle(this.yaw + wrapAngle(target - this.yaw) * Math.min(1, dt * 3.2));
        this.pitch = damp(this.pitch, 0.2, 2, dt);
      }
      pivot = new THREE.Vector3(v.x, v.y + v.spec.height * 0.75 + 0.6, v.z);
      dist = v.spec.length * 0.9 + 4 + Math.min(4, sp * 0.06);
      fov = 68 + Math.min(18, sp * 0.3) + (v.boosting ? 8 : 0);
    } else {
      const r = right(this.yaw);
      const shoulder = 0.45 + this.aimBlend * 0.25;
      pivot = new THREE.Vector3(p.x + r.x * shoulder, p.y + 1.6, p.z + r.z * shoulder);
      dist = 4.4 - this.aimBlend * (this.zoom() > 2 ? 3.6 : 2.2);
      fov = 70 / (1 + this.aimBlend * (this.zoom() - 1));
    }
    const cp = Math.cos(this.pitch);
    const dir = new THREE.Vector3(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    if (this.cinematic) {
      // A longer lens from further back: flatter perspective, like a camera car.
      dist *= 1.35;
      fov *= 0.8;
    }
    const len = this.boom(pivot.x, pivot.y, pivot.z, dir.x, dir.y, dir.z, dist);
    this.boomLen = len;
    const desired = pivot.clone().addScaledVector(dir, len);
    desired.y = Math.max(desired.y, this.sim.city.groundHeight(desired.x, desired.z) + 0.4);
    if (v) this.camPos.lerp(desired, 1 - Math.exp(-dt * (this.cinematic ? 6 : 14)));
    else this.camPos.copy(desired);
    // Recoil & shake.
    const shake = this.effects.shake;
    const sx = (Math.random() - 0.5) * shake * 0.5;
    const sy = (Math.random() - 0.5) * shake * 0.5;
    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw + Math.PI;
    this.camera.rotation.x = -this.pitch + this.recoil;
    // Ultra: the chase cam leans into corners like a camera car.
    if (this.ultra && v) {
      const turn = wrapAngle(v.heading - this.lastHeading) / Math.max(dt, 1e-3);
      this.roll = damp(this.roll, clamp(turn * Math.min(1, speed(v) / 25) * 0.035, -0.06, 0.06), 4, dt);
      this.lastHeading = v.heading;
    } else {
      this.roll = damp(this.roll, 0, 6, dt);
      if (v) this.lastHeading = v.heading;
    }
    this.camera.rotation.z = this.roll;
    this.recoil = damp(this.recoil, 0, 10, dt);
    this.camera.fov = damp(this.camera.fov, fov, 8, dt);
    this.camera.updateProjectionMatrix();

    // Aim solution: what is under the crosshair? Fire from the player's hand towards it.
    const look = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const o = this.camera.position;
    let t = 120;
    this.sim.city.grid.forEachIn(Math.min(o.x, o.x + look.x * t), Math.min(o.z, o.z + look.z * t), Math.max(o.x, o.x + look.x * t), Math.max(o.z, o.z + look.z * t), (s) => {
      if (!s.collide || s.kind === 'doorway') return;
      const h = rayVsBox3(o.x, o.y, o.z, look.x, look.y, look.z, s.box.minX, s.minY, s.box.minZ, s.box.maxX, s.maxY, s.box.maxZ, t);
      if (h >= 0 && h < t) t = h;
    });
    // The crosshair ray hits the hillside.
    for (let k = 2; k < t; k += 2) {
      if (o.y + look.y * k < this.sim.city.groundHeight(o.x + look.x * k, o.z + look.z * k)) {
        t = k;
        break;
      }
    }
    t = Math.max(t, 3);
    this.aimDist = t;
    const aim = o.clone().addScaledVector(look, t);
    const hx = aim.x - p.x;
    const hz = aim.z - p.z;
    this.aimYaw = Math.atan2(hx, hz);
    this.aimPitch = Math.atan2(aim.y - (p.y + 1.45), Math.hypot(hx, hz));
  }

  render(frameDt: number, aiming: boolean): void {
    const sim = this.sim;
    this.elapsed += frameDt;
    const p = sim.player;
    // Recoil kick when a new shot fires.
    if (p.fireCooldown > this.lastShotCooldown + 0.01 && !WEAPONS[p.weapon].melee) this.recoil += WEAPONS[p.weapon].recoil;
    this.lastShotCooldown = p.fireCooldown;

    this.effects.shake = Math.max(this.effects.shake, sim.effectsShake);
    this.updateCamera(frameDt, aiming);
    const focus = new THREE.Vector3(p.x, p.y, p.z);
    const wx = sim.weather;
    const overcast = wx.kind === 'clear' ? 0 : wx.intensity * (wx.kind === 'rain' ? 1 : 0.6);
    // Fog rolls in off the bay in the mornings and thins out by afternoon.
    const fog = this.scene.fog as THREE.Fog;
    const t = this.timeOfDay;
    const morning = Math.max(0, 1 - Math.abs(t - 0.32) / 0.12);
    const evening = Math.max(0, 1 - Math.abs(t - 0.8) / 0.1) * 0.4;
    // Weather: fog banks and rain thicken the air and grey the light.
    const w = sim.weather;
    const thick = Math.max(morning, evening, w.kind === 'fog' ? w.intensity * 0.95 : 0, w.kind === 'rain' ? w.intensity * 0.55 : 0);
    if (this.psky) {
      const haze = Math.max(morning * 0.35, evening * 0.5, w.kind === 'fog' ? w.intensity : 0, w.kind === 'rain' ? w.intensity * 0.35 : 0);
      this.psky.update(t, focus, overcast, haze, w.kind === 'rain' ? w.intensity : 0, this.elapsed);
    } else {
      (this.sky as Sky).update(t, focus, this.scene, overcast);
    }
    fog.near = 150 - thick * 125;
    fog.far = 760 - thick * 520;
    if (this.low) {
      fog.near = Math.min(fog.near, 110);
      fog.far = Math.min(fog.far, 430);
    }
    fog.color.lerp(new THREE.Color(w.kind === 'rain' ? 0x7d838c : 0xc9ced6), thick * 0.7);
    if (this.ultra) {
      // Ultra: the haze is drawn in the post chain from the sky itself.
      fog.near = 1e6;
      fog.far = 2e6;
    }
    this.updateRain(frameDt, focus);
    this.cityView.update(this.elapsed, sim.time, this.sky.night);
    this.renderer.toneMappingExposure = 1.05 + this.sky.night * 0.35;

    this.cullInteriors();
    this.drawFallenProps();
    this.drawVehicles();
    this.drawPeople();
    this.drawHeli();
    this.drawPickups();
    this.drawCameras();
    this.effects.update(sim, frameDt, this.camera.position);

    // Job beam: a soft column of light where the job wants you.
    const jm = sim.jobMarker();
    this.jobBeam.visible = !!jm;
    if (jm) {
      this.jobBeam.position.set(jm.x, sim.city.groundHeight(jm.x, jm.z) + 15, jm.z);
      (this.jobBeam.material as THREE.MeshBasicMaterial).opacity = 0.22 + Math.sin(this.elapsed * 3) * 0.06;
    }
    // Search area ring.
    // No ring at five stars and up: there's no area, it's the whole city.
    const searching = sim.wanted.stars > 0 && sim.wanted.stars < 5 && !sim.liveFix;
    this.searchRing.visible = searching;
    if (searching) {
      const r = sim.searchRadius();
      const sc = sim.searchCentre();
      this.searchRing.position.set(sc.x, this.sim.city.terrain(sc.x, sc.z) + 0.5, sc.z);
      this.searchRing.scale.set(r, 1, r);
      (this.searchRing.material as THREE.MeshBasicMaterial).opacity = 0.25 + Math.sin(this.elapsed * 3) * 0.1;
    }
    if (this.cine) {
      // Focus: the crosshair target when aiming, otherwise the player or their car.
      const wantFocus = aiming && !sim.playerVehicle ? this.aimDist : this.boomLen + (sim.playerVehicle ? 0.5 : 0);
      this.focusDist = damp(this.focusDist, wantFocus, 6, frameDt);
      this.bars = damp(this.bars, this.cinematic ? 1 : 0, 3, frameDt);
      this.psky!.prepare(this.renderer);
      this.updateLampLights(this.sky.night);
      this.updateEnvironment(w.kind === 'rain' ? w.intensity : 0);
      const pv = sim.playerVehicle;
      // A jump cut (respawn, teleport, metro): the eye doesn't slowly adapt across it.
      if (this.camera.position.distanceToSquared(this.lastCamPos) > 60 * 60) this.cine.resetExposure();
      this.lastCamPos.copy(this.camera.position);
      this.renderer.shadowMap.needsUpdate = true;
      this.cine.render(frameDt, {
        speed: pv ? clamp((speed(pv) - 12) / 40, 0, 1) : 0,
        night: this.sky.night,
        wet: w.kind === 'rain' ? w.intensity : 0,
        focus: this.focusDist,
        dof: this.cinematic ? 2.4 : 1,
        motion: aiming && !pv ? 0 : pv ? 0.6 : 0.25,
        bars: this.bars,
        atmos: this.psky!.atmos,
      });
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  /**
   * Ultra: street lamps light the street. The nearest LAMP_LIGHTS lamps get a real point light (a fixed
   * count, so shaders never recompile at dusk); the flat additive "pools" painted under every lamp for
   * High are hidden, since they read as orange discs once the light is physical.
   */
  private setupLampLights(): void {
    const city = this.sim.city;
    city.props.forEach((p, i) => {
      if (p.kind !== 'lamp') return;
      const f = forward(p.rot);
      const x = p.x - f.x * 1.75;
      const z = p.z - f.z * 1.75;
      // Older streets keep sodium lamps; about a third are newer, whiter LEDs.
      const warm = ((Math.imul(i + 1, 2654435761) >>> 0) % 100) < 64;
      this.lamps.push({ x, y: city.groundHeight(p.x, p.z) + 6.8, z, prop: i, warm });
    });
    for (let i = 0; i < LAMP_LIGHTS; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 34, 2);
      l.castShadow = false;
      this.lampLights.push(l);
      this.scene.add(l);
    }
    this.cityView.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
      if (m && g && m.blending === THREE.AdditiveBlending && g.type === 'CircleGeometry') o.visible = false;
    });
  }

  private updateLampLights(night: number): void {
    if (!this.lampLights.length) return;
    // Lamps switch on at dusk; a little flicker of warm-up isn't worth the noise.
    const on = THREE.MathUtils.smoothstep(night, 0.3, 0.6);
    const cam = this.camera.position;
    this.lampPick--;
    if (on > 0 && (this.lampPick < 0 || cam.distanceToSquared(this.lampAt) > 16)) {
      this.lampPick = 20;
      this.lampAt.copy(cam);
      // Nearest lamps, weighted towards what's in front of the camera.
      const look = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      const fallen = this.sim.streetProps.fallen;
      const scored = this.lamps
        .filter((l) => !fallen.has(l.prop))
        .map((l) => {
          const dx = l.x - cam.x;
          const dz = l.z - cam.z;
          const d = Math.hypot(dx, dz);
          const ahead = (dx * look.x + dz * look.z) / Math.max(d, 1);
          return { l, s: d * (ahead > 0 ? 1 : 1.8) };
        })
        .sort((a, b) => a.s - b.s);
      for (let i = 0; i < this.lampLights.length; i++) {
        const pick = scored[i]?.l;
        const light = this.lampLights[i];
        light.userData.lamp = pick ?? null;
        if (!pick) continue;
        light.position.set(pick.x, pick.y, pick.z);
        light.color.setRGB(...((pick.warm ? [1.0, 0.56, 0.22] : [1.0, 0.86, 0.68]) as [number, number, number]));
      }
    }
    for (const light of this.lampLights) {
      const lamp = light.userData.lamp as { prop: number } | null;
      const alive = lamp && !this.sim.streetProps.fallen.has(lamp.prop);
      light.intensity = alive ? 60 * on : 0;
    }
  }

  private gpuName(): string {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  }

  /**
   * Ultra: the sky reflection map is the ambient light now (physical units), so facade walls must take
   * it at full strength like every other surface. The facade shader was written for a near-black
   * reflection map and scales its sky light right down; undo that here (no-op if it changes).
   */
  private lightFacadesFromSky(): void {
    const m = this.cityView.facade;
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (shader, r) => {
      prev.call(m, shader, r);
      shader.fragmentShader = shader.fragmentShader
        .replace('iblIrradiance *= 0.04;', 'iblIrradiance *= 1.0;')
        .replace('radiance *= mix(0.04, 0.9, winMask);', 'radiance *= mix(0.35, 1.0, winMask);');
    };
    m.customProgramCacheKey = () => 'facade-physical-sky';
    m.needsUpdate = true;
  }

  /** Re-bake the sky reflection map when the light has changed enough to notice. */
  private updateEnvironment(wet: number): void {
    if (!this.pmrem || !this.envScene) return;
    const t = this.timeOfDay;
    const dt = Math.abs(t - this.envClock);
    if (this.envClock >= 0 && Math.min(dt, 1 - dt) < 0.002 && Math.abs(wet - this.envWet) < 0.1 && this.elapsed - this.envAt < 20) return;
    this.envClock = t;
    this.envWet = wet;
    this.envAt = this.elapsed;
    const old = this.envRT;
    const bake = (this.sky.dome.material as THREE.ShaderMaterial).uniforms.uBake;
    if (bake) bake.value = 1;
    this.envRT = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 3000);
    if (bake) bake.value = 0;
    this.scene.environment = this.envRT.texture;
    setVehicleEnv(this.envRT.texture);
    // The facade shader needs its own envMap reference so window glass can mirror the sky.
    if (this.cityView.facade.envMap !== this.envRT.texture) {
      this.cityView.facade.envMap = this.envRT.texture;
      this.cityView.facade.needsUpdate = !old;
    }
    // The sky light is physical on Ultra: the reflection map is the ambient light, at full strength.
    this.scene.environmentIntensity = 1;
    old?.dispose();
  }

  private rain: THREE.LineSegments | null = null;

  /** Rain streaks in a box around the player (purely visual; Math.random is fine here). */
  private updateRain(dt: number, focus: THREE.Vector3): void {
    const w = this.sim.weather;
    const amount = w.kind === 'rain' ? w.intensity : 0;
    if (!this.rain) {
      const n = 2200;
      const pos = new Float32Array(n * 6);
      for (let i = 0; i < n; i++) {
        const x = (Math.random() - 0.5) * 70;
        const y = Math.random() * 40;
        const z = (Math.random() - 0.5) * 70;
        pos.set([x, y, z, x + 0.05, y - 0.7, z + 0.05], i * 6);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.rain = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xaab4c4, transparent: true, opacity: 0, depthWrite: false }));
      this.rain.frustumCulled = false;
      this.scene.add(this.rain);
    }
    const r = this.rain;
    r.visible = amount > 0.02;
    if (!r.visible) return;
    (r.material as THREE.LineBasicMaterial).opacity = 0.35 * amount;
    const pos = r.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const fall = 26 * dt;
    for (let i = 0; i < arr.length; i += 6) {
      arr[i + 1] -= fall;
      arr[i + 4] -= fall;
      if (arr[i + 4] < -2) {
        const y = 38 + Math.random() * 4;
        arr[i + 1] = y;
        arr[i + 4] = y - 0.7;
      }
    }
    pos.needsUpdate = true;
    r.position.set(focus.x, focus.y - 4, focus.z);
  }

  /** Props currently drawn knocked over (index → the fall it's showing). */
  private shownFallen = new Map<number, FallenProp>();
  private tmpM = new THREE.Matrix4();
  private tmpR = new THREE.Matrix4();
  private tmpT = new THREE.Matrix4();
  private axis = new THREE.Vector3();

  /**
   * Knocked-over street furniture: it pivots on its base and topples the way the
   * car was going (gravity-like, with a little bounce), then lies there.
   */
  private drawFallenProps(): void {
    const sim = this.sim;
    const fallen = sim.streetProps.fallen;
    const touched = new Set<THREE.InstancedMesh>();
    // Put back anything that's been tidied away.
    for (const [i] of this.shownFallen) {
      if (fallen.has(i)) continue;
      for (const inst of this.cityView.propInstances.get(i) ?? []) {
        inst.mesh.setMatrixAt(inst.index, inst.matrix);
        touched.add(inst.mesh);
      }
      this.shownFallen.delete(i);
    }
    for (const [i, f] of fallen) {
      const age = sim.time - f.t;
      const settled = this.shownFallen.get(i) === f && age > 1.6;
      if (settled) continue;
      this.shownFallen.set(i, f);
      const p = sim.city.props[i];
      const tall = p.kind === 'lamp' || p.kind === 'palm';
      // Angle over time: accelerate like a falling pole, overshoot, settle.
      const T = tall ? 0.95 : 0.4;
      const lie = p.kind === 'palm' ? 1.45 : tall ? 1.52 : 1.57;
      let a: number;
      if (age < T) a = lie * (age / T) * (age / T);
      else {
        const k = age - T;
        a = lie - Math.abs(Math.sin(k * 14)) * 0.12 * Math.exp(-k * 6);
      }
      // Small things also skid along the ground a bit.
      const slide = tall ? 0 : Math.min(1, age / 0.5) * (p.kind === 'bin' || p.kind === 'newsbox' || p.kind === 'cafe' ? 2.2 : 1.0);
      const gy = sim.city.groundHeight(p.x, p.z);
      // Rotate about the horizontal axis at right angles to the fall, through the base.
      this.axis.set(f.dz, 0, -f.dx).normalize();
      this.tmpR.makeRotationAxis(this.axis, a);
      for (const inst of this.cityView.propInstances.get(i) ?? []) {
        if (inst.hide) {
          this.tmpM.makeScale(0, 0, 0);
        } else {
          this.tmpT.makeTranslation(-p.x, -gy, -p.z);
          this.tmpM.copy(this.tmpT).premultiply(this.tmpR);
          this.tmpT.makeTranslation(p.x + f.dx * slide, gy, p.z + f.dz * slide);
          this.tmpM.premultiply(this.tmpT);
          this.tmpM.multiply(inst.matrix);
        }
        inst.mesh.setMatrixAt(inst.index, this.tmpM);
        touched.add(inst.mesh);
      }
    }
    for (const m of touched) m.instanceMatrix.needsUpdate = true;
  }

  /** Furniture chunks far from the camera are behind walls anyway: skip them. */
  private cullInteriors(): void {
    const c = this.camera.position;
    for (const o of this.cityView.interiors) {
      const bs = (o as THREE.InstancedMesh).boundingSphere;
      if (!bs) continue;
      o.visible = bs.center.distanceTo(c) - bs.radius < this.interiorDraw;
    }
  }

  private drawVehicles(): void {
    const sim = this.sim;
    const seen = new Set<number>();
    const flash = Math.floor(this.elapsed * 6) % 2 === 0;
    for (const v of sim.vehicles) {
      seen.add(v.id);
      let m = this.vehicles.get(v.id);
      if (m && m.color !== v.color) {
        // Resprayed: rebuild the model in the new colour.
        this.scene.remove(m.root);
        this.vehicles.delete(v.id);
        m = undefined;
      }
      if (!m) {
        m = { ...buildVehicle(v.spec, v.color, this.ultra), burnt: false, color: v.color };
        this.vehicles.set(v.id, m);
        this.scene.add(m.root);
      }
      m.root.position.set(v.x, v.y, v.z);
      m.root.visible = Math.hypot(v.x - this.camera.position.x, v.z - this.camera.position.z) < this.carDraw;
      if (!m.root.visible) continue;
      // Sit on the hill: pitch with the slope ahead, roll with the slope across.
      m.root.rotation.order = 'YXZ';
      m.root.rotation.y = v.heading;
      m.root.rotation.x = -Math.atan(v.slopeF);
      m.root.rotation.z = -Math.atan(v.slopeR);
      m.body.rotation.x = v.pitch;
      m.body.rotation.z = v.spec.body === 'bike' ? -v.steer * Math.min(1, speed(v) / 20) * 0.45 : v.roll;
      for (const w of m.wheels) for (const c of w.children) c.rotation.x = v.wheelSpin;
      // Burst tyres sag (wheels are built front then rear, right side (-x) then left).
      if (v.flats && m.wheels.length >= 4) {
        const bits = [2, 1, 8, 4];
        for (let i = 0; i < 4; i++) {
          const flat = (v.flats & bits[i]) !== 0;
          m.wheels[i].scale.y = flat ? 0.7 : 1;
          m.wheels[i].position.y = m.wheelRadius * (flat ? 0.7 : 1);
        }
      }
      for (const w of m.frontWheels) w.rotation.y = -v.steer * v.spec.steerMax;
      const braking = (v.throttle < -0.1 && forwardSpeed(v) > 0.5) || v.handbrake;
      const alarmFlash = v.alarm > 0 && Math.floor(this.elapsed * 3) % 2 === 0;
      for (const b of m.brake) b.material = v.damage.rear > 0.4 ? LIGHT_DEAD : braking || alarmFlash ? BRAKE_ON : BRAKE_OFF;
      const sirenOn = v.siren && v.alive;
      for (const s of m.sirenRed) s.material = sirenOn && flash ? SIREN_RED : SIREN_OFF_R;
      for (const s of m.sirenBlue) s.material = sirenOn && !flash ? SIREN_BLUE : SIREN_OFF_B;
      if (m.rider) m.rider.visible = v.driver !== 'none';
      if (m.turret) {
        const aim = v.driver === 'player' ? this.yaw : Math.atan2(sim.px - v.x, sim.pz - v.z);
        m.turret.rotation.y = v.driver === 'none' ? 0 : aim - v.heading;
      }
      // Who's in the front seats: police crews in uniform, civilians in their own clothes.
      if (m.occupants.length) {
        const unit = sim.police.get(v.id);
        const npc = v.alive && (v.driver === 'npc' || v.driver === 'police');
        const uniform = v.spec.kind === 'swat' ? 0x1f2937 : v.spec.kind === 'guard' ? 0x4b5320 : 0x1e3a8a;
        const dead = !!v.deadDriver;
        const d0 = m.occupants[0].group;
        d0.visible = (npc || dead) && !sim.cableCarIds().includes(v.id);
        // Slumped over the wheel.
        d0.rotation.set(dead ? 0.55 : 0, 0, dead ? 0.35 : 0);
        m.occupants[0].shirt.color.setHex(v.driver === 'police' || v.deadDriver === 'cop' ? uniform : SHIRTS[v.id % SHIRTS.length]);
        if (m.occupants[1]) {
          m.occupants[1].group.visible = npc && (unit ? !unit.crewOut : v.id % 3 === 0);
          m.occupants[1].shirt.color.setHex(v.driver === 'police' ? uniform : SHIRTS[(v.id * 7 + 3) % SHIRTS.length]);
        }
      }
      applyDamage(m, v);
      if (!v.alive && !m.burnt) {
        m.burnt = true;
        for (const pm of m.paint) pm.material = BURNT;
        if (m.underglow) m.underglow.visible = false;
      }
    }
    for (const [id, m] of this.vehicles) {
      if (seen.has(id)) continue;
      this.scene.remove(m.root);
      this.vehicles.delete(id);
    }
  }

  private drawPeople(): void {
    const sim = this.sim;
    const pr = this.people;
    pr.begin();
    const p = sim.player;
    const w = WEAPONS[p.weapon];
    if ((sim.mode.mode === 'onFoot' || sim.mode.mode === 'entering' || (sim.death && !sim.playerVehicle)) && !sim.metro) {
      let pose: Pose = 'walk';
      if (sim.death?.kind === 'flatlined' || p.down > 0) pose = 'dead';
      else if (sim.death?.kind === 'cuffed') pose = 'cower';
      else if (p.punchAnim > 0) pose = 'punch';
      else if (p.aimTimer > 0 && !w.melee) pose = 'aim';
      pr.add({
        x: p.x, y: p.y, z: p.z, heading: p.heading, phase: p.walkPhase, speed: Math.hypot(p.vx, p.vz), pose,
        shirt: 0xff2fa8, pants: 0x1e293b, skin: 0xe0ac69, hat: p.buffs.disguise > 0 ? 0x111111 : null,
        gun: w.id !== 'fists' && p.down <= 0, gunSize: w.id === 'bat' ? 1.6 : w.id === 'knife' ? 0.4 : w.zoom > 2 || w.mobility < 0.9 ? 2.2 : w.automatic ? 1.5 : 1, deadTime: 2,
        face: 424242,
      });
    }
    for (const q of sim.peds) {
      if (Math.abs(q.x - p.x) > 160 || Math.abs(q.z - p.z) > 160) continue;
      let pose: Pose = 'walk';
      if (!q.alive) pose = 'dead';
      else if (q.mode === 'cower') pose = 'cower';
      else if (q.mode === 'call') pose = 'phone';
      else if (q.mode === 'watch') pose = 'watch';
      else if (q.mode === 'fight') pose = q.armed ? 'aim' : q.attackCd > 0.6 ? 'punch' : 'watch';
      else if (q.role === 'cop' && q.muzzle > 0) pose = 'aim';
      else if (q.role === 'cop' && sim.wanted.stars >= 2) pose = 'aim';
      pr.add({
        x: q.x, y: q.y, z: q.z, heading: q.heading, phase: q.phase, speed: Math.hypot(q.vx, q.vz), pose,
        shirt: q.shirt, pants: q.pants, skin: q.skin, hat: q.role === 'cop' ? 0x0b1640 : null, gun: q.role === 'cop' || (q.armed && q.mode === 'fight'), gunSize: 1, deadTime: q.deadTime,
        face: q.id * 31 + 7,
      });
    }
    pr.end();
  }

  private drawHeli(): void {
    const h = this.sim.heli;
    this.heli.visible = !!h;
    if (!h) {
      this.spot.intensity = 0;
      this.spotCone.visible = false;
      return;
    }
    this.heli.position.set(h.x, h.y, h.z);
    this.heli.rotation.y = h.heading;
    this.heli.rotation.x = h.alive ? 0.1 : 0.6;
    this.heliRotor.rotation.y = h.rotor;
    const on = h.alive;
    this.spot.intensity = on ? 3000 : 0;
    this.spot.position.set(h.x, h.y - 1.5, h.z);
    this.spot.target.position.set(h.lightX, 0, h.lightZ);
    this.spotCone.visible = on;
    if (on) {
      const from = new THREE.Vector3(h.x, h.y - 1.5, h.z);
      const to = new THREE.Vector3(h.lightX, 0, h.lightZ);
      const len = from.distanceTo(to);
      this.spotCone.position.copy(from);
      this.spotCone.scale.set(15, len, 15);
      this.spotCone.lookAt(to);
      this.spotCone.rotateX(-Math.PI / 2);
      (this.spotCone.material as THREE.MeshBasicMaterial).color.setHex(h.seesPlayer ? 0xff8090 : 0xcfe8ff);
    }
  }

  private drawPickups(): void {
    const seen = new Set<number>();
    for (const pk of this.sim.pickups) {
      seen.add(pk.id);
      let o = this.pickups.get(pk.id);
      if (!o) {
        o = makePickup(pk.kind);
        this.pickups.set(pk.id, o);
        this.scene.add(o);
      }
      o.visible = pk.taken <= 0;
      o.position.set(pk.x, this.sim.city.groundHeight(pk.x, pk.z) + 0.7 + Math.sin(this.elapsed * 2 + pk.id) * 0.15, pk.z);
      o.rotation.y = this.elapsed * 1.5 + pk.id;
    }
    for (const [id, o] of this.pickups) if (!seen.has(id)) {
      this.scene.remove(o);
      this.pickups.delete(id);
    }
  }

  private drawCameras(): void {
    const scanner = this.sim.player.scanner;
    this.sim.cameras.forEach((c, i) => {
      const v = this.cams[i];
      v.led.visible = c.alive && Math.floor(this.elapsed * 2) % 2 === 0;
      v.group.rotation.x = c.alive ? 0.35 : 1.2;
      v.group.rotation.z = c.alive ? 0 : 0.6;
      v.cone.visible = scanner && c.alive;
    });
  }

  /** Project a world point to screen pixels (null if behind the camera). */
  project(x: number, y: number, z: number): { x: number; y: number } | null {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }

  get night(): number {
    return this.sky.night;
  }
}

function makePickup(kind: string): THREE.Object3D {
  const g = new THREE.Group();
  if (kind === 'cash') {
    for (let i = 0; i < 3; i++) {
      const bill = new THREE.Mesh(BOX, glow(0x5dff8a));
      bill.scale.set(0.6, 0.08, 0.3);
      bill.position.y = i * 0.09;
      bill.rotation.y = i * 0.4;
      g.add(bill);
    }
  }
  return g;
}

const CRACKED = new THREE.MeshStandardMaterial({ color: 0x9aa7b8, roughness: 0.6, metalness: 0.2, transparent: true, opacity: 0.85 });
const LIGHT_DEAD = mat(0x222222);

/**
 * Crumple the procedural body according to the damage zones: the front or
 * rear end is pushed in and drops slightly, side hits dent panels inward,
 * smashed lights go dark and the glass cracks.
 */
/** Which window a glass pane is (GLASS_BIT): by where it sits on the body. Right is -x. */
function glassSide(p: THREE.Vector3, _halfL: number, halfW: number): number {
  if (Math.abs(p.x) > halfW * 0.35) return p.x < 0 ? 8 : 4;
  return p.z >= 0 ? 1 : 2;
}

const HOLE_BODY = new THREE.MeshBasicMaterial({ color: 0x0d0d0d });
const HOLE_GLASS = new THREE.MeshBasicMaterial({ color: 0xe8eef2, transparent: true, opacity: 0.85 });

/** Bullet holes: small dark dents in the panels, white starbursts in the glass. */
function addBulletHoles(m: VehicleModel, v: import('../vehicle/vehicle').VehicleState): void {
  const shown: THREE.Mesh[] = (m.body.userData.holes ??= []);
  if (shown.length === v.holes.length && (shown.length === 0 || m.body.userData.holeHead === v.holes[0])) return;
  for (const h of shown) m.body.remove(h);
  shown.length = 0;
  m.body.userData.holeHead = v.holes[0];
  for (const h of v.holes) {
    const s = h.glass ? 0.14 : 0.07;
    const hole = new THREE.Mesh(BOX, h.glass ? HOLE_GLASS : HOLE_BODY);
    const out = 0.02;
    if (h.side === 'front' || h.side === 'rear') {
      hole.scale.set(s, s, 0.01);
      hole.position.set(h.x, h.y, h.z + (h.side === 'front' ? out : -out));
    } else {
      hole.scale.set(0.01, s, s);
      hole.position.set(h.x + (h.side === 'left' ? out : -out), h.y, h.z);
    }
    hole.rotation.set(0, 0, Math.random() * Math.PI);
    hole.userData.base = { p: hole.position.clone(), s: hole.scale.clone(), m: hole.material, hole: true };
    m.body.add(hole);
    shown.push(hole);
  }
}

function applyDamage(m: VehicleModel, v: import('../vehicle/vehicle').VehicleState): void {
  const d = v.damage;
  addBulletHoles(m, v);
  const key = `${d.front.toFixed(2)}|${d.rear.toFixed(2)}|${d.left.toFixed(2)}|${d.right.toFixed(2)}|${v.glass}`;
  if (m.body.userData.dmgKey === key) return;
  m.body.userData.dmgKey = key;
  const halfL = v.spec.length / 2;
  const halfW = v.spec.width / 2;
  for (const child of m.body.children) {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) continue;
    const base = (mesh.userData.base ??= { p: mesh.position.clone(), s: mesh.scale.clone(), m: mesh.material });
    const zf = base.p.z / halfL; // -1 rear .. +1 front
    const xf = base.p.x / halfW;
    let dz = 0;
    let dy = 0;
    let dx = 0;
    let sz = 1;
    // Long body panels shorten; parts at the ends get pushed in and sag.
    if (base.s.z > v.spec.length * 0.6) {
      sz = 1 - (d.front + d.rear) * 0.09;
      dz = (d.rear - d.front) * v.spec.length * 0.045;
    } else {
      if (zf > 0.3) (dz = -d.front * 0.45 * zf), (dy = -d.front * 0.12);
      if (zf < -0.3) (dz = d.rear * 0.45 * -zf), (dy = -d.rear * 0.1);
    }
    if (xf > 0.5) dx = -d.right * 0.22;
    if (xf < -0.5) dx = d.left * 0.22;
    mesh.position.set(base.p.x + dx, base.p.y + dy, base.p.z + dz);
    mesh.scale.set(base.s.x * (1 - (d.left + d.right) * 0.05), base.s.y, base.s.z * sz);
    // Lights at a smashed end go dark; glass cracks in a bad crash.
    const front = base.p.z > halfL * 0.85;
    const rear = base.p.z < -halfL * 0.85;
    const isLight = base.m === glow(0xfff6d8) || m.brake.includes(mesh);
    if (isLight && ((front && d.front > 0.4) || (rear && d.rear > 0.4))) mesh.material = LIGHT_DEAD;
    else if (base.m === GLASS_MAT && (Math.max(d.front, d.rear, d.left, d.right) > 0.5 || (v.glass & glassSide(base.p, halfL, halfW)) !== 0)) mesh.material = CRACKED;
    else if (!m.brake.includes(mesh)) mesh.material = base.m;
  }
}
