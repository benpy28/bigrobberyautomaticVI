/**
 * Three.js view of the Simulation. Reads sim state every frame; never writes
 * gameplay state. Owns the scene, lighting/day cycle, entity models, effects
 * and the third-person / chase camera rig with a wall-collision spring arm.
 */
import { outfitById } from '../systems/outfits';
import { hasItem } from '../systems/inventory';
import * as THREE from 'three';
import { driverFace, pedFace } from '../core/personTraits';
import type { Quality } from './quality';
import type { FallenProp } from '../world/knockdown';
import { KnockTracker } from './knockPose';
import { HOLE_BODY, HOLE_GLASS, holeTargets, placeHoleOnSurface } from './carHoles';
import { kickHurt, newHurtKick, stepHurtKick } from './hurtKick';
import { sinkPose } from './boatSink';
import type { SinkPose } from './boatSink';
import { PANTS, SHIRTS, SKINS } from '../ai/peds';
import type { Simulation } from '../game/simulation';
import { POSE_POLE, POSE_PRIVATE, POSE_SEAT } from '../game/clubRun';
import { danceYaw, poleOrbit } from './clubDance';
import { tipsySway } from '../systems/club';
import { clamp, damp, rayVsBox3, right, wrapAngle } from '../core/math';
import { easeLift, gridHeight, groundLiftNeeded } from '../core/cameraGround';
import { bodyTooClose, cameraClearDistance, easePull, nearPlaneRadius, withCameraExtras, type SolidQuery } from '../core/cameraClear';
import { ENTER_DURATION, JACK_DURATION } from '../core/stateMachine';
import { doorShown, newDoor, stepDoor } from './carDoor';
import type { DoorState } from './carDoor';
import { speed, forwardSpeed } from '../vehicle/vehicle';
import { AIM_PITCH_LIMIT, WEAPONS, type WeaponId } from '../player/player';
import { magCapacity, npcReloadTime } from '../player/magazine';
import { SPECS, type VehicleKind } from '../vehicle/specs';
import { buildCity, CityView } from './cityMesh';
import { lampHeads } from './streetHD';
import type { WindInput } from './windLitter';
import { PeopleRenderer, Pose, setWoundDarkLow, type PersonDraw } from './people';
import { PeopleRendererHD, setWoundDarkHD } from './peopleHD';
import { bindStreetLamps, RoomPicker } from './roomLight';
import { bloodLook, DEFAULT_SETTINGS, viewDistanceScale, type Settings, type ShadowSetting } from '../systems/settings';
import { gunWallDisplay, npcWeapon } from './weaponsHD';
import { BRAKE_OFF, BRAKE_ON, buildVehicle, VehicleModel } from './vehicleModel';
import { beamOrigin, HeadlightPool, LAMP_LOOKS, updateLamps } from './carLamps';
import { RainFx } from './rain';
import { BloodFx } from './bloodFx';
import { addWound, newWoundSet, type WoundSet } from './woundFx';
import { Effects } from './effects';
import { ThrowView } from './throwView';
import { FoliageView } from './foliageView';
import { PART_INDEX, partState } from '../vehicle/parts';
import { rollPose } from '../vehicle/rollover';
import { DebrisView, lampBroken, updateDangling } from './carDamage';
import { dentPaint, releaseKindHD, updateDents } from './vehicleHD';
import { HIGH_CAR_LOD, HIGH_DAY, HIGH_DETAIL_RANGE, HIGH_ENV, HIGH_HEMI, HIGH_SHADOW_RADIUS, hdDetail } from './presetLook';
import { DESKTOP_ULTRA, KindRefs, ultraShadowSize, uploadStages, type RenderBudget } from './budget';
import { SAFE_MODE } from './mobilePreset';
import { canvasFreeing, freeCanvasesOnUpload, freeUploadedCanvases } from './canvasFree';
import { Sky } from './sky';
import { sunElevation } from './skyKeys';
import { PhysicalSky } from './skyPhysical';
import { DAY_LOOK, dayFactor, dayMix } from './dayLook';
import { CityShadow, NEAR_SHADOW_LAYER, nearShadowOnly } from './cityShadow';
import { ROOM_SLOTS, UltraPipeline } from './ultra';
import { CEILING, DOOR_HEIGHT, DOOR_WIDTH, WALL } from '../world/interiors';
import { boot, crumb } from './bootTrail';
import { gpuTally } from './gpuTally';
import { LAMP_LIGHT_RANGE } from './water';
import { setVehicleEnv } from './vehicleHD';
import { buildHeliHD, setHdRiders } from './vehicleSpecialHD';
import { cableCarRiders, type Rider } from './seatedPeople';
import { beamMesh, beamUniforms } from './heliBeam';
import { BEAM_COLOR, BEAM_LOCKED, beamDensity, beamFacing, beamFlicker, beamTan, insideBeam } from './heliBeamLook';
import { HELI_LIGHT_RADIUS, skyLineClear, type Helicopter } from '../ai/heli';
import { prof } from './frameProfiler';
import { objectProgramKey, programReport, shaderWatch, type ProgramObjectLike } from './shaderWatch';
import { FOCUS_AIM, FOCUS_CALM, newFocusPull, resetFocus, stepFocus } from './focusPull';
import { cullByRange } from './rangeCull';
import { captureDraws, type DrawReport } from './drawStats';
import type { OutlandRing } from './outlands';
import { interiorSeen, OccluderGrid, type InteriorDoors } from './interiorCull';
import { CarBatcher, noteInstancedProgram } from './carBatch';
import { NEAR_FULL, NEAR_LAMPS, NEAR_OFF, nearBuild, newNearState, nearOff, nearOn, nearRelease, nearProbeMeshes, nearSync, type NearState } from './carNear';
import { DOOR_CLEAR, PortalCull, SHADOW_ONLY_LAYER, SHADOW_ONLY_NEAR_LAYER, doorDistance, doorRect } from './portalCull';
import { CATCH_UP_CARS_MS, CATCH_UP_STREAM_MS, catchingUp, COVER_LEAD, CUT_DIST, newCover, stepCover } from './respawnCover';
import { chaseYawTarget, followStep } from './chaseFollow';
import { LAMP_PICK_R, lampScore, lampView, stepLampSlots, type LampView } from './lampPick';
import { newOwnCar, type OwnCar } from './taa';
import { admitBuild, applyLod, BUILD_NOW_DIST, buildOrder, buildStandIn, hasStandIn, LOD_MATERIALS, releaseStandIn, lodFrame, lodLevel, lodInstancedProbes, lodTemplateMeshes, newLodState, prepareTemplate, releaseLodKind, setLodNearCascade, type LodState } from './vehicleLod';
import { boostGlows, BOX, CYL, GLASS as GLASS_MAT, glow, mat, SPHERE } from './materials';
import { EmergencyFx, SirenLights } from './emergencyFx';
import { recoilOffset, sirenFlash, sirenKind } from './emergencyLook';

const SIREN_RED = glow(0xff1030);
const SIREN_BLUE = glow(0x2050ff);
const SIREN_OFF_R = mat(0x440000);
const SIREN_OFF_B = mat(0x000044);
/** The fire engine's and the ambulance's other side flashes white. */
const SIREN_WHITE = glow(0xf2f6ff);
const SIREN_OFF_W = mat(0x4a4a4a);
const BURNT = mat(0x1c1a1a, { rough: 1 });
const FOG_RAIN = new THREE.Color(0x7d838c);
const FOG_GREY = new THREE.Color(0xc9ced6);
/** Ultra: how many street lamps near the camera are real lights. */
const LAMP_LIGHTS = 14;
// Loading screen, after the shaders (GameRenderer.settle): interiors around the spawn are built with
// SETTLE_STREAM_MS a frame (at most SETTLE_STREAM_MAX_MS in all), then SETTLE_FRAMES real frames are
// drawn; at SETTLE_RESET the exposure and the TAA / GI histories restart from the finished scene.
const SETTLE_STREAM_MS = 40;
const SETTLE_STREAM_FRAMES = 300;
const SETTLE_STREAM_MAX_MS = 8000;
const SETTLE_FRAMES = 36;
const SETTLE_RESET = 8;
/** Near cars merged during the settle frames: one car a frame, this many ms (carNear.ts `nearBuild`). */
const SETTLE_NEAR_MS = 60;

/** Length of a full in-game day in real seconds. */
export { DAY_LENGTH } from '../game/simulation';

const flareMat = new THREE.Matrix4();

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
  private vehicles = new Map<number, VehicleModel & { burnt: boolean; kind?: string; lod?: LodState; near?: NearState; doorS?: DoorState; doorSR?: DoorState; crewOut?: boolean; geos?: THREE.BufferGeometry[]; frozen?: Float64Array }>();
  /** Front doors held open until this time (a driver dragged out, a crew getting out), by vehicle id * 2 + side (0 left, 1 right). */
  private doorOpenUntil = new Map<number, number>();
  private frameDt = 0;
  /** Gunshot wounds per person (render-only: where they were hit, for marks and flinches). */
  private woundSets = new Map<number, WoundSet>();
  private blood = new BloodFx();
  private woundSweep = 0;
  private effects = new Effects();
  /** Hoses and their water, sinking cars' bubbles and rings, the tank's muzzle blast (emergencyFx.ts). */
  private emergencyFx!: EmergencyFx;
  /** Ultra: the two pooled light-bar lights. */
  private sirenLights: SirenLights | null = null;
  private sirenO = { a: 0, b: 0 };
  /** Tanks that fired (vehicle id -> this.elapsed at the shot), for the barrel's recoil. */
  private tankShots = new Map<number, number>();
  private seenShells = new WeakSet<object>();
  /** Grenades, bombs, smoke, flames, spike strips and the throw arc (throwView.ts). */
  private throwView = new ThrowView();
  private foliageView: FoliageView;
  private debrisView = new DebrisView();
  /** What the blowing litter reads each frame (windLitter.ts), filled in place. */
  private windInput: WindInput = { weather: 'clear', intensity: 0, wetness: 0, vehicles: [], peds: [], player: { x: 0, z: 0, vx: 0, vz: 0 } };
  private heli: THREE.Group;
  private heliRotor: THREE.Mesh;
  private heliTail: THREE.Mesh;
  /** Army helicopters (simple olive airframes, one per sim.milHelis entry). */
  private milHeliViews: { root: THREE.Group; rotor: THREE.Mesh }[] = [];
  private spot: THREE.SpotLight;
  private spotCone: THREE.Mesh;
  /** The searchlight shaft's uniforms (heliBeam.ts; Ultra's light pass shares them). */
  private beamU = beamUniforms();
  private beamLamp = new THREE.Vector3();
  private beamTo = new THREE.Vector3();
  private beamUp = new THREE.Vector3();
  private beamDir = new THREE.Vector3();
  /** The lamp's glare, eased (0..1). */
  private beamGlare = 0;
  /** Dev (console): scale the searchlight's pool, shaft and glare (`game.view.beamTune.shaft = 2`). */
  beamTune = { pool: 1, shaft: 1, glare: 1 };
  private pickups = new Map<number, THREE.Object3D>();
  /** CCTV: `broke` is when it was broken (renderer time; -1 working, -100 broken before we saw it). */
  private cams: { group: THREE.Group; led: THREE.Mesh; cone: THREE.Mesh; cable: THREE.Mesh; y: number; broke: number }[] = [];
  private searchRing: THREE.Mesh;
  private jobBeam: THREE.Mesh;
  /** Road flares at a street race's next checkpoints (sim.races.flarePts). */
  private flares: THREE.InstancedMesh;
  private elapsed = 0;
  /** Time of day comes from the simulation clock (sleeping skips it forward). */
  get timeOfDay(): number {
    return this.sim.clock;
  }

  // Camera rig state.
  yaw = 0;
  pitch = 0.28;
  /** Ultra: the outlands' skyline round the camera (outlands.ts). */
  private outlandRing: OutlandRing | null = null;
  private camPos = new THREE.Vector3();
  private lastMouse = 0;
  private recoil = 0;
  /** Taking a hit (sim playerHurt, by part and cause): a short camera nudge, view-only (hurtKick.ts). */
  private hurtKick = newHurtKick();
  private aimBlend = 0;
  aimYaw = 0;
  aimPitch = 0;
  /** Camera position and unit look direction through the crosshair (set with aimYaw; NaN until the first frame). */
  readonly camRay = new Float64Array([NaN, NaN, NaN, 0, 0, -1]);
  private lastShotCooldown = 0;

  /** Low detail: no shadows or antialiasing, lower resolution, shorter view distance. */
  readonly low: boolean;
  /** Ultra: cinematic post-processing chain, 4K shadows, longer view (strong GPUs). */
  readonly ultra: boolean;
  /**
   * Desktop High (presetLook.ts, budget DESKTOP_HIGH): Ultra's detailed models and materials and the sky
   * reflection map, drawn straight to the canvas (no post chain, plain sky, one sun map).
   */
  readonly highHD: boolean;
  private cine: UltraPipeline | null = null;
  /** Ultra's clear-day look (dayLook.ts), editable live from the console: `game.view.dayLook`. */
  readonly dayLook = DAY_LOOK;
  /** Desktop High's clear-day scales (presetLook.ts), editable live: `game.view.highDay`. */
  readonly highDay = HIGH_DAY;
  private highTint = new THREE.Color();
  /** Ultra: the sun's cascaded shadow (the far cascade is redrawn every few frames). */
  readonly cityShadow: CityShadow | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envScene: THREE.Scene | null = null;
  private pmrem: THREE.PMREMGenerator | null = null;
  private envClock = -1;
  private envWet = -1;
  private envAt = 0;
  /** Ultra: real lights in the street lamps nearest the camera (the rest glow only). */
  private lampLights: THREE.PointLight[] = [];
  private lamps: { x: number; y: number; z: number; prop: number; warm: boolean }[] = [];
  private lampPick = 0;
  private lastCamPos = new THREE.Vector3();
  /** Respawn cut (respawnCover.ts): the black over the jump and the catch-up builds behind it. */
  private coverState = newCover();
  /** 0 clear .. 1 black: main.ts lays it over the canvas. */
  get cover(): number {
    return this.coverState.cover;
  }
  private prevCam = new THREE.Vector3(NaN, 0, 0);
  /** Nothing near the camera was left to build last frame (interior chunks, car models). */
  private nearReady = true;
  /** New cars within BUILD_NOW_DIST still without a model (catch-up after a cut). */
  private nearCarsPending = 0;
  private roll = 0;
  /** Ultra "cinematic mode" (C): letterbox, no HUD, longer lens, shallower focus. */
  cinematic = false;
  private bars = 0;
  /** The depth of field's focus (focusPull.ts: held, racked only on a lasting change). */
  private focus = newFocusPull(6);
  private subjV = new THREE.Vector3();
  private pivotV = new THREE.Vector3();
  private dirV = new THREE.Vector3();
  private desiredV = new THREE.Vector3();
  private lookV = new THREE.Vector3();
  private aimV = new THREE.Vector3();
  private indoor = 0;
  private aimDist = 20;
  private lastHeading = 0;
  /** Cars and interiors past these distances aren't drawn. */
  private carDraw: number;
  /** The player's settings (systems/settings.ts): read here, never written to the sim. */
  prefs: Settings = { ...DEFAULT_SETTINGS };
  /** The preset's own pixel ratio, far plane, car draw distance and sky size (view distance / render scale scale these). */
  private baseRatio = 1;
  private baseFar = 1150;
  private baseCarDraw = 420;
  private baseDome = 1;
  private viewK = 1;
  /** A frame-rate governor owns the pixel ratio (phone presets): render scale is left to it. */
  dynamicRes = false;
  private interiorDraw: number;

  /** Ultra's memory budget (budget.ts): desktop keeps everything resident, phones stream car models. */
  readonly budget: RenderBudget;
  /** Phone budget: live car models per kind, so a kind's models are freed when its last car goes. */
  private kindRefs: KindRefs | null = null;
  /** Detailed car models (vehicleHD.ts) with their merged far copies (vehicleLod.ts). */
  private readonly carsHD: boolean;
  /**
   * Distant cars drawn from their kind's merged copy (vehicleLod.ts) and, on the desktop, instanced
   * (carBatch.ts): Ultra's detailed models, and High's (a High car is ~20 meshes; a busy street ~100 cars).
   */
  private readonly carLod: boolean;
  /** Ultra: the instanced far copies of distant cars (null: every car draws its own meshes). */
  readonly carBatch: CarBatcher | null = null;
  /** Dev (console: `game.view.batchCars = false`): draw every car's own meshes, to compare. */
  batchCars = true;
  /**
   * Desktop Ultra and High: untouched near cars drawn from merged copies of their own parts (carNear.ts).
   * Dev switch: `game.view.mergeNear = false` (every near car on its own meshes again, to compare).
   */
  private readonly nearMerge: boolean;
  mergeNear = true;
  /** Rooms seen only through their doors (interiorCull.ts); dev switch: `game.view.cullRoomsOn = false`. */
  cullRoomsOn = true;
  /** Interior chunks in range skipped last frame (no door of theirs in view). */
  roomsCulled = 0;
  private roomFrustum = new THREE.Frustum();
  private roomPS = new THREE.Matrix4();
  private occGrid: OccluderGrid | null = null;
  /** The camera is inside a building this frame (no line-of-sight test for rooms from there). */
  private eyeInside = false;
  /** Indoor culling (portalCull.ts); dev switch: `game.view.cullIndoorsOn = false`. */
  readonly portal = new PortalCull();
  cullIndoorsOn = true;
  private batchSphere = new THREE.Sphere();
  private batchFrustum = new THREE.Frustum();

  constructor(private readonly sim: Simulation, canvas: HTMLCanvasElement, quality: Quality = 'high', budget: RenderBudget = DESKTOP_ULTRA, opts: { antialias?: boolean; shadows?: ShadowSetting; safe?: boolean } = {}) {
    this.low = quality === 'low';
    this.ultra = quality === 'ultra';
    this.highHD = quality === 'high' && budget.name === 'high';
    // Ultra's models: Ultra (unless the phone budget says otherwise) and desktop High.
    const hdOK = this.ultra || this.highHD;
    this.budget = budget;
    // Phone budget: High's car models (and no streaming of the detailed ones).
    this.carsHD = hdOK && budget.carsHD;
    this.carLod = this.carsHD || quality === 'high';
    // (High has one plain sun shadow map, no near cascade: a parked car's merged copy casts into it)
    setLodNearCascade(this.ultra);
    if (this.carsHD && budget.streamVehicles) this.kindRefs = new KindRefs(budget.idleKinds);
    // Desktop Ultra and High: distant cars' merged copies drawn instanced (carBatch.ts). Not with the
    // phone budget, which frees a kind's templates when its last car goes.
    if (this.carLod && !this.kindRefs) {
      this.carBatch = new CarBatcher();
      this.scene.add(this.carBatch.group);
    }
    this.nearMerge = this.carLod && !this.kindRefs;
    this.effects.ultra = this.ultra;
    // Phones and tablets (the phone budget, any preset): a canvas texture's pixels go once it's uploaded.
    canvasFreeing.enabled = budget.freeCanvases;
    this.carDraw = this.low ? 180 : this.ultra ? budget.carDraw : 420;
    // (Ultra: past ~150 m a shop window is a few pixels tall; the rooms behind it are ~150 draw calls.)
    this.interiorDraw = this.low ? 70 : this.ultra ? 150 : 160;
    // Desktop: building footprints for the rooms' line-of-sight test (interiorCull.ts; ~2 MB, not on Low / phones).
    if (!this.low) {
      const bd = sim.city.bounds;
      this.occGrid = new OccluderGrid(sim.city.buildings, bd.minX - 50, bd.minZ - 50, bd.maxX + 50, bd.maxZ + 50);
    }
    // Ultra antialiases in its own (multisampled) render target, so the canvas doesn't need to.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 'high' && opts.antialias !== false, powerPreference: 'high-performance', stencil: false });
    // Names every shader compile (F3 hitch log): see shaderWatch.ts.
    shaderWatch.install(this.renderer);
    // Boot breadcrumbs (bootTrail.ts): count what goes to the GPU while starting, and note the context's caps.
    gpuTally.install(this.renderer.getContext());
    crumb('gl', { detail: this.capsText() });
    this.renderer.setPixelRatio(this.low ? Math.min(window.devicePixelRatio, 1) * 0.8 : Math.min(window.devicePixelRatio, this.ultra ? 1.4 : 1.75));
    this.baseRatio = this.renderer.getPixelRatio();
    this.renderer.shadowMap.enabled = !this.low;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.fog = new THREE.Fog(0x7a4a7a, 140, 620);
    // The scene itself never moves: without this, its own matrix update flags every object in the
    // world for a full world-matrix recompute on every render call.
    this.scene.matrixAutoUpdate = false;
    // Small casters live on their own layer (near shadow cascade only): the view still draws them.
    this.camera.layers.enable(NEAR_SHADOW_LAYER);
    crumb('world', { detail: 'sky' });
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
      this.cityShadow = sh;
      sun.shadow.dispose();
      sun.shadow = sh;
      const soft = /swiftshader|llvmpipe|software/i.test(this.gpuName());
      // Settings: Low halves the map, High is the full 4096 on desktop (a phone stays on its budget).
      const size = ultraShadowSize(budget, opts.shadows ?? 'auto', soft);
      sh.mapSize.set(size, size);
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
      // (Unless the last start on this device died baking it: the crash kill switch, bootTrail.ts.)
      if (!boot?.skips.includes('pmrem')) this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envScene = new THREE.Scene();
      this.envScene.add(new THREE.Mesh(this.sky.dome.geometry, this.sky.dome.material));
      this.scene.environmentIntensity = 1;
      boostGlows(3);
    }
    if (this.highHD) {
      // Desktop High: the sky (the plain dome) baked into a reflection map for paint, chrome, glass and
      // window glass, and a little sky colour on rough surfaces; the hemisphere light gives up as much.
      if (!boot?.skips.includes('pmrem')) this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envScene = new THREE.Scene();
      this.envScene.add(new THREE.Mesh(this.sky.dome.geometry, this.sky.dome.material));
      this.scene.environmentIntensity = HIGH_ENV;
      // One 2048 map over +-90 m (no cascades): the small casters Ultra keeps for its near cascade
      // (car models, street detail) cast into it too, and its edges are softened (PCF radius).
      const sh = this.sky.sun.shadow;
      sh.mapSize.set(budget.shadowMap, budget.shadowMap);
      sh.camera.layers.enable(NEAR_SHADOW_LAYER);
      sh.radius = HIGH_SHADOW_RADIUS;
    }
    if (this.carBatch && !this.ultra) {
      // The far cars' shadow-only batches (carBatch.ts) sit on the shadow-only layers (Ultra's cascades
      // enable them). With any layer past 0 set three draws the map with these layers, not the view's:
      // the view's near-shadow layer goes with them.
      const ly = this.sky.sun.shadow.camera.layers;
      ly.enable(NEAR_SHADOW_LAYER);
      ly.enable(SHADOW_ONLY_LAYER);
      ly.enable(SHADOW_ONLY_NEAR_LAYER);
    }
    if (!this.low && opts.shadows && opts.shadows !== 'auto') {
      // Settings (applied at start: switching shadows off changes every lit shader). High's sun map is 2048.
      if (opts.shadows === 'off') {
        this.renderer.shadowMap.enabled = false;
        this.sky.sun.castShadow = false;
      } else if (!this.ultra) {
        const n = opts.shadows === 'low' ? 1024 : 4096;
        this.sky.sun.shadow.mapSize.set(n, n);
      }
    }
    if (opts.safe) {
      // Safe mode (mobilePreset.ts SAFE_MODE: a start on this device crashed): a shorter view.
      this.camera.far *= SAFE_MODE.view;
      this.carDraw *= SAFE_MODE.view;
      this.interiorDraw *= SAFE_MODE.view;
      this.sky.dome.scale.multiplyScalar(SAFE_MODE.view);
    }
    this.baseFar = this.camera.far;
    this.baseCarDraw = this.carDraw;
    this.baseDome = this.sky.dome.scale.x;
    crumb('world', { detail: 'people' });
    this.people = hdOK && budget.peopleHD ? new PeopleRendererHD(this.camera) : new PeopleRenderer();
    // the detailed rig draws the cable car's crew and riders (not baked into the car's model)
    setHdRiders(this.people instanceof PeopleRendererHD);
    if (this.people instanceof PeopleRendererHD) {
      // Ultra animation reads the ground under each foot and hears about hits, talk and carjackings
      const hd = this.people;
      hd.ground = (x, z, y) => sim.city.surfaceAt(x, z, y);
      // (hits reach it through the wound handler below)
      sim.bus.on('speech', (e) => {
        const sp = sim.peds.find((pp) => pp.id === e.pedId);
        hd.noteSpeech(sp ? pedFace(sp) : e.pedId * 31 + 7);
      });
      sim.bus.on('driverEjected', (e) => hd.noteEjected(e.x, e.z));
    }
    // you're hit: the view jolts (by where it landed, which side it came from; a fall bumps it down)
    sim.bus.on('playerHurt', (e) => {
      const p = sim.player;
      const r = right(this.yaw);
      const side = e.x === undefined || e.z === undefined ? 0 : Math.sign((e.x - p.x) * r.x + (e.z - p.z) * r.z);
      kickHurt(this.hurtKick, e.cause, e.part, e.amount, side);
    });
    // every quality: each hit leaves a wound (marks + a flinch) and a puff of blood along the shot
    sim.bus.on('pedHit', (e) => {
      // which way the hit travelled: the round's own tracer (NPC rounds too), a blast, a car, else from you
      const src = this.hitSource(e.x, e.y, e.z, e.kind);
      const dx = src ? src[0] : e.x - sim.player.x, dz = src ? src[1] : e.z - sim.player.z;
      const wpn = WEAPONS[sim.player.weapon];
      // someone seated in a car (pedId -1): blood at the seat, no wound set (they aren't drawn as a person)
      if (e.pedId < 0) {
        if (!wpn.melee) this.blood.hit(e.x, e.y, e.z, dx, dz, Math.min(2, 0.7 + e.amount / 40));
        return;
      }
      let ws = this.woundSets.get(e.pedId);
      if (!ws) this.woundSets.set(e.pedId, (ws = newWoundSet(e.pedId)));
      const q = sim.peds.find((pp) => pp.id === e.pedId);
      const hd = this.people instanceof PeopleRendererHD ? this.people : null;
      if (this.hitCar > 0) {
        // run down: a stumble or, if it kills, thrown along by the car (harder the faster it was going)
        ws.lastT = this.elapsed;
        ws.lastPart = 'torso';
        hd?.noteHit(q ? pedFace(q) : e.pedId * 31 + 7, 'car', dx, dz, Math.min(1, this.hitCar / 20));
        return;
      }
      if (!src && wpn.melee && wpn.id !== 'knife') {
        // a punch or a bat: a flinch, no wound
        ws.lastT = this.elapsed;
        ws.lastPart = e.part;
        const l = Math.sqrt(dx * dx + dz * dz) || 1;
        ws.lastDX = dx / l;
        ws.lastDZ = dz / l;
        hd?.noteHit(q ? pedFace(q) : e.pedId * 31 + 7, e.part, dx, dz, ws.sev);
        return;
      }
      addWound(ws, e.part, dx, dz, q ? q.heading : 0, e.health, e.maxHealth, this.elapsed);
      const strength = Math.min(2, 0.7 + e.amount / 40);
      hd?.noteHit(q ? pedFace(q) : e.pedId * 31 + 7, e.part, dx, dz, ws.sev);
      this.blood.hit(e.x, e.y, e.z, dx, dz, strength);
    });
    // the driver's door swings open while a driver is dragged out (and a moment after)
    sim.bus.on('driverEjected', (e) => {
      this.doorOpenUntil.set(e.vehicleId * 2, this.elapsed + 0.9);
      // A passenger (renderer.ts draws one in every third car) gets out the other side and runs.
      if (e.vehicleId % 3 === 0 && !sim.police.has(e.vehicleId)) this.doorOpenUntil.set(e.vehicleId * 2 + 1, this.elapsed + 0.9);
    });
    // Phone budget: High's city (no facade relief, street dressing or modelled interiors), Ultra-lit.
    const cityHD = hdOK && budget.cityHD;
    // Desktop High: the detailed city's small pieces are drawn over a shorter range (presetLook.ts).
    hdDetail.range = this.highHD ? HIGH_DETAIL_RANGE : 1;
    if (cityHD) {
      this.gunWall = Object.assign(gunWallDisplay(sim.city), { name: 'gunWall' });
      this.scene.add(this.gunWall);
    }
    crumb('world', { detail: 'city meshes' });
    // (High: the cheap procedural bark on the box-city trunks; Low keeps them plain)
    // Rooms' dressing: a box per big piece on Low / Phone (and Ultra on a phone), a few boxes each on High.
    // (safe mode: none, the counters, shelves and machines stay)
    const dress = opts.safe && !SAFE_MODE.dressing ? 'none' : this.low || budget.name === 'phone' ? 'block' : 'parts';
    this.cityView = buildCity(sim.city, cityHD, budget, !this.low && !cityHD, dress);
    this.camWorld = withCameraExtras(sim.city.grid, this.cityView.camRelief);
    // Ultra sees past the outlands' far edge: a ring just inside the far plane carries their skyline.
    if (this.ultra && this.cityView.outlands) {
      this.outlandRing = this.cityView.outlands.ring();
      this.cityView.group.add(this.outlandRing.mesh);
    }
    if (this.people instanceof PeopleRendererHD && this.cityView.streamInteriors) this.roomPicker = new RoomPicker(sim.city);
    if (this.people instanceof PeopleRendererHD && this.cityView.terrain.lampUniforms) bindStreetLamps(this.cityView.terrain.lampUniforms);
    crumb('world', { detail: 'lights, effects' });
    if (this.ultra) {
      this.setupLampLights();
      this.sirenLights = new SirenLights(this.lampLights.slice(-2));
    }
    this.emergencyFx = new EmergencyFx(this.ultra, this.carsHD);
    this.emergencyFx.group.name = 'emergencyFx';
    this.scene.add(this.emergencyFx.group);
    // Real headlight beams for the nearest cars (a fixed set of lights; none on Low).
    this.headPool = this.low ? null : new HeadlightPool(this.scene, this.ultra ? 6 : 4);
    this.rainFx = new RainFx(sim.city);
    this.scene.add(this.rainFx.group);
    this.blood.group.name = 'blood';
    this.scene.add(this.blood.group);
    this.people.group.name ||= 'people';
    this.effects.group.name ||= 'effects';
    this.foliageView = new FoliageView(sim.foliage, sim.city, this.ultra, cityHD);
    this.foliageView.group.name ||= 'foliage';
    this.debrisView.group.name ||= 'debris';
    this.scene.add(this.cityView.group, this.people.group, this.effects.group, this.foliageView.group, this.debrisView.group, this.throwView.group);
    this.cpuArraysFreed = releaseStaticArrays(this.cityView.group);
    // Phones: the city's canvas textures (shop signs, posters: 98 of them at 512 x 128, ~22 MB on Phone)
    // let their canvases go as each is uploaded, however late that is.
    if (canvasFreeing.enabled) freeCanvasesOnUpload(this.cityView.group);
    for (const g of [this.people.group, this.effects.group, ...(this.gunWall ? [this.gunWall] : [])]) keepGeometries(g);
    freezeStatic(this.cityView.group);
    if (this.ultra) this.effects.enableHD(this.camera);

    // Police helicopter.
    this.heli = new THREE.Group();
    const hb = new THREE.Mesh(SPHERE, mat(0x1f2937, { metal: 0.5, rough: 0.4 }));
    hb.scale.set(1.6, 1.4, 2.6);
    this.heli.add(hb);
    const glassH = new THREE.Mesh(SPHERE, new THREE.MeshStandardMaterial({ color: 0x223344, roughness: 0.14, metalness: 0.7 }));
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
    // The searchlight: a real spot light for the pool (on whatever it hits) and the shaft of lit air
    // (heliBeam.ts: Ultra sums it in the post chain's light pass, cut at the scene depth; High / Low
    // draw it on a cone mesh). The light stays in the scene at intensity 0 when there is no helicopter.
    this.spot = new THREE.SpotLight(0xfff2dc, 0, 400, 0.22, 0.65, 1.2);
    this.scene.add(this.spot, this.spot.target);
    this.spotCone = beamMesh(this.beamU);
    this.spotCone.visible = false;
    // (Ultra has no mesh: the light pass draws the shaft)
    if (!this.ultra) this.scene.add(this.spotCone);
    if (this.ultra || this.highHD) {
      // Ultra and desktop High: a detailed helicopter (its tail fan follows the rotor, the searchlight follows the beam).
      this.scene.remove(this.heli);
      const hd = buildHeliHD(this.spot.target);
      this.heli = hd.root;
      this.heliRotor = hd.rotor;
      this.heliTail = hd.tail;
      this.heli.visible = false;
      this.heli.name = 'heli';
      this.scene.add(this.heli);
    }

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
      // Broken (shot, a bat, a blast): it hangs off its bracket by the cable (lens material: no new program).
      const cable = new THREE.Mesh(BOX, lens.material);
      cable.scale.set(0.02, 0.3, 0.02);
      cable.position.set(0, 0.06, -0.3);
      cable.visible = false;
      g.add(cable);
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
      g.name = 'cctv';
      this.scene.add(g);
      this.cams.push({ group: g, led, cone, cable, y: c.y, broke: c.alive ? -1 : -100 });
    }

    // Police search-area ring (visible in-world when searching).
    this.searchRing = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff4060, transparent: true, opacity: 0.35, toneMapped: false, depthWrite: false }));
    this.searchRing.visible = false;
    this.scene.add(this.searchRing);
    this.jobBeam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 30, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.jobBeam.visible = false;
    this.scene.add(this.jobBeam);
    this.flares = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a10, toneMapped: false }), 8);
    this.flares.count = 0;
    this.flares.frustumCulled = false;
    this.scene.add(this.flares);

    this.yaw = sim.player.heading;
    if (this.ultra) {
      crumb('world', { detail: 'post chain objects' });
      this.cine = new UltraPipeline(this.renderer, this.scene, this.camera, budget.msaa, () => [
        this.sky.dome, this.spotCone, this.searchRing, this.jobBeam, this.flares, this.effects.group, this.rainFx.group, ...this.cams.map((c) => c.cone),
      ], { safeFormats: budget.safeFormats, skip: boot?.skips ?? [] });
      this.cine.shareBeam(this.beamU);
    }
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  // ---- Render interpolation. The sim steps at a fixed 60 Hz; frames land between steps (at 40 fps
  // they alternate 1 and 2 steps), so drawing the raw state moves things unevenly. Before every step
  // main.ts calls capturePrev(); the frame is drawn at lerp(previous step, current step, alpha).
  // Render-side copies only: sim state is never written.
  private alpha = 1;
  private prevV = new Map<number, Float64Array>();
  private prevP = new Map<number, Float64Array>();
  private prevPlayer = new Float64Array(4);
  private hasPrevPlayer = false;
  private stepNo = 0;
  /** Scratch for interpolated poses: x, y, z, heading. */
  private ip = new Float64Array(4);
  private static grab(map: Map<number, Float64Array>, id: number, x: number, y: number, z: number, h: number, stamp: number): void {
    let a = map.get(id);
    if (!a) map.set(id, (a = new Float64Array(5)));
    a[0] = x;
    a[1] = y;
    a[2] = z;
    a[3] = h;
    a[4] = stamp;
  }
  /** Remember where everything is before the next simulation step (called by main.ts). */
  capturePrev(): void {
    const sim = this.sim;
    const n = ++this.stepNo;
    const p = sim.player;
    this.prevPlayer[0] = p.x;
    this.prevPlayer[1] = p.y;
    this.prevPlayer[2] = p.z;
    this.prevPlayer[3] = p.heading;
    this.hasPrevPlayer = true;
    for (const v of sim.vehicles) GameRenderer.grab(this.prevV, v.id, v.x, v.y, v.z, v.heading, n);
    for (const q of sim.peds) GameRenderer.grab(this.prevP, q.id, q.x, q.y, q.z, q.heading, n);
    // Forget the despawned now and then.
    if ((n & 255) === 0) {
      for (const [id, a] of this.prevV) if (a[4] !== n) this.prevV.delete(id);
      for (const [id, a] of this.prevP) if (a[4] !== n) this.prevP.delete(id);
    }
  }
  /** Interpolated pose into this.ip (falls back to the current pose: new, teleported, or no step yet). */
  private lerpPose(prev: Float64Array | undefined, fresh: boolean, x: number, y: number, z: number, h: number): Float64Array {
    const o = this.ip;
    const a = this.alpha;
    if (!prev || !fresh || a >= 1 || Math.abs(x - prev[0]) + Math.abs(z - prev[2]) > 8) {
      o[0] = x;
      o[1] = y;
      o[2] = z;
      o[3] = h;
      return o;
    }
    o[0] = prev[0] + (x - prev[0]) * a;
    o[1] = prev[1] + (y - prev[1]) * a;
    o[2] = prev[2] + (z - prev[2]) * a;
    o[3] = prev[3] + wrapAngle(h - prev[3]) * a;
    return o;
  }
  private vPose(v: { id: number; x: number; y: number; z: number; heading: number }): Float64Array {
    const pr = this.prevV.get(v.id);
    return this.lerpPose(pr, !!pr && pr[4] === this.stepNo, v.x, v.y, v.z, v.heading);
  }
  private pedPose(q: { id: number; x: number; y: number; z: number; heading: number }): Float64Array {
    const pr = this.prevP.get(q.id);
    return this.lerpPose(pr, !!pr && pr[4] === this.stepNo, q.x, q.y, q.z, q.heading);
  }
  private playerPose(): Float64Array {
    const p = this.sim.player;
    return this.lerpPose(this.hasPrevPlayer ? this.prevPlayer : undefined, true, p.x, p.y, p.z, p.heading);
  }

  /**
   * Compile every shader the game can use, behind the loading screen, then draw the first frames.
   * ANGLE on Windows turns each new GLSL program into HLSL on first use and the D3D compiler is slow
   * (0.2-1.5 s for one big lit program), so a program first met in play froze the game.
   * 1. The reflection map is baked first (materials compile with it in place).
   * 2. One hidden model of every vehicle kind (and each look a car can take on: burnt, bullet holes,
   *    cracked glass, dead lamps, sirens, far-detail LOD) is built as a stand-in.
   * 3. One object per program (`objectProgramKey`: materials x object type x instancing / skinning /
   *    shadow / attribute flags) from the whole scene, hidden or not, plus the stand-ins and the far
   *    cars' instanced probes. Every program is ISSUED first and only then waited on (`programsReady`
   *    polls `isReady`), so with KHR_parallel_shader_compile the driver compiles them all side by side:
   *    the city's programs are issued before the stand-ins are even built, and on Ultra the post chain's
   *    (`issuePostPrograms`: one dry run of the composer that compiles instead of drawing). Under the
   *    phone budget (`streamVehicles`) the old path stays: one kind at a time, each slice waited on.
   *    Ultra draws the scene into its own linear HDR target, and three makes a different program for
   *    that than for the screen (no sRGB output, no tone mapping), so it compiles with that target bound.
   *    The programs themselves are smaller: point / spot lights loop instead of being unrolled
   *    (`lightLoops.ts`), as do the room / street lamp, interior, ground and water lamp loops.
   * 4. A warm-up frame draws a stand-in of each of those objects through the real pipeline, shadow
   *    pass included (both cascades), which builds the shadow-depth programs (custom depth materials,
   *    instanced / skinned variants) and anything the passes above missed.
   * 5. Two real frames at the player's spawn: camera placed, interiors streamed, textures uploaded.
   * Low (phones) skips it all: it compiles its few small programs in one frame drawn behind the loader.
   */
  /** Low: the smoke / fire sprites' programs (nothing draws one until something burns), compiled now. */
  private compileEffectSprites(): void {
    try {
      const g = new THREE.Group();
      for (const sp of effectSprites()) g.add(sp);
      // Kept, never disposed: disposing the materials would free the programs again.
      this.renderer.compile(g, this.camera, this.scene);
      // the searchlight's shaft (hidden until a helicopter is up)
      this.renderer.compile(objectList([this.spotCone]), this.camera, this.scene);
    } catch (err) {
      console.warn('precompile (low sprites)', err);
    }
  }

  async precompile(onProgress?: (text: string) => void): Promise<void> {
    if (this.low) {
      // Low compiles in its first frame. On a phone (the phone budget) the city still goes to the GPU in
      // stages first, with a breather for the garbage collector after each (the city's JS copies are
      // dropped as they go up), not all ~60 MB in that one frame; then the canvases' pixels go.
      if (this.budget.uploadStageMB > 0) {
        try {
          onProgress?.('Warming up…');
          // Rooms past their draw distance from the spawn are hidden first (as the first frame would).
          const cam = this.camera.position.clone();
          const p = this.sim.player;
          this.camera.position.set(p.x, p.y + 2, p.z);
          this.cullInteriors(false);
          this.camera.position.copy(cam);
          const up = await this.uploadInStages(this.budget.uploadStageMB, onProgress, { x: p.x, z: p.z, r: this.camera.far });
          console.info(`[mem] staged upload: ${(up / 1048576).toFixed(0)} MB before the first frame`);
          crumb('frames', { step: [1, 1] });
          this.render(1 / 60, false, 1);
          if (canvasFreeing.enabled) {
            const freed = freeUploadedCanvases(this.renderer, this.scene);
            console.info(`[mem] canvases freed after upload: ${(freed / 1048576).toFixed(1)} MB`);
          }
        } catch (err) {
          console.warn('precompile (low)', err);
        }
      } else {
        // Its first frame still behind the loader: its few small programs compile here, not in play.
        try {
          onProgress?.('Warming up…');
          crumb('frames', { step: [1, 1] });
          this.render(1 / 60, false, 1);
        } catch (err) {
          console.warn('precompile (low)', err);
        }
      }
      this.compileEffectSprites();
      shaderWatch.phase = 'play';
      return;
    }
    const t0 = performance.now();
    const programs = () => this.renderer.info.programs?.length ?? 0;
    const yieldUi = () => new Promise((r) => setTimeout(r, 0));
    const hd = this.ultra && !!this.cine;
    onProgress?.('Preparing shaders…');
    await yieldUi();
    // Phones: the post chain first, one pass at a time (see warmPostChain).
    if (hd && this.budget.progressivePost) {
      onProgress?.('Preparing the lighting…');
      await this.warmPostChain();
    }
    // The reflection map first: materials compile with it in place (no recompile when it appears).
    if (this.pmrem && (hd || this.highHD)) {
      crumb('pmrem');
      this.updateEnvironment(0);
      this.gpuSync();
    }
    const extra = new THREE.Group();
    extra.name = 'precompile';
    const kinds = Object.keys(SPECS) as VehicleKind[];
    // Compile, in the render target the scene is really drawn into.
    const target = this.cine?.sceneTarget ?? null;
    // Hand objects' programs to the driver without waiting for them (KHR_parallel_shader_compile: the
    // driver compiles them on its own threads; ANGLE on Windows runs several D3D compiles at once).
    const issue = (objs: THREE.Object3D[]) => {
      const prev = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(target);
      try {
        this.renderer.compile(objectList(objs), this.camera, this.scene);
      } catch (err) {
        console.warn('precompile', err);
      } finally {
        this.renderer.setRenderTarget(prev);
      }
    };
    const compile = async (objs: THREE.Object3D[]) => {
      issue(objs);
      await this.programsReady();
    };
    // One object per program: thousands of meshes share a few hundred materials.
    const list: THREE.Object3D[] = [];
    const seen = new Set<string>();
    const take = (o: THREE.Object3D) => {
      if (!((o as THREE.Mesh).isMesh || (o as THREE.Sprite).isSprite || (o as THREE.Points).isPoints || (o as THREE.Line).isLine)) return;
      if (!(o as THREE.Mesh).material) return;
      const k = programKey(o);
      if (seen.has(k)) return;
      seen.add(k);
      list.push(o);
    };
    // Every compile is issued without waiting (in slices, so the crumbs name the batches), and all are
    // waited for together at the end: the driver works through them in parallel, where waiting slice by
    // slice left its threads idle at the end of each slice. The city's programs go first, so the driver
    // compiles them while the vehicle models below are built.
    const SLICE = 24;
    const before = programs();
    const issueFrom = async (start: number, what: string) => {
      const slices = Math.ceil((list.length - start) / SLICE);
      for (let k = start, n = 1; k < list.length; k += SLICE, n++) {
        const batch = list.slice(k, k + SLICE);
        crumb('compile', { step: [n, slices], detail: `${what}: ${batchName(batch)}` });
        issue(batch);
      }
      await yieldUi();
    };
    // Phone budget (budget.ts): the models are built one kind at a time and compiled straight away; a
    // kind that brought no program of its own is freed at once, so the detailed models and far copies of
    // all ~50 kinds (~700 MB of geometry) are never in memory together. The rest stay as stand-ins for
    // the warm-up frame (shadow-depth variants) and are freed after it.
    const carHD = (hd || this.highHD) && this.carsHD;
    const stream = carHD && this.budget.streamVehicles;
    if (!stream) {
      this.scene.traverse(take);
      onProgress?.('Compiling shaders…');
      await issueFrom(0, 'city');
      // Ultra's post chain too (phones build it pass by pass above instead).
      if (hd && !this.budget.progressivePost) this.issuePostPrograms();
    }
    const lods = new THREE.Group();
    const cracked = new Set<THREE.Material>();
    let paint: THREE.MeshPhysicalMaterial | null = null;
    let i = 0;
    let kept = 0;
    for (const k of kinds) {
      const spec = SPECS[k];
      const m = buildVehicle(spec, spec.colors[0] ?? 0x888888, carHD);
      // The far-detail merged copy of each kind is built now, not on the road.
      if (this.carLod) prepareTemplate(spec, m);
      if (m.cracked) cracked.add(m.cracked);
      if (carHD && !paint) {
        m.root.traverse((o) => {
          const mt = (o as THREE.Mesh).material as THREE.Material | undefined;
          if (!paint && mt && (mt as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial && mt.customProgramCacheKey() === 'carpaint') paint = mt as THREE.MeshPhysicalMaterial;
        });
      }
      i++;
      if (stream) {
        const own: THREE.Object3D[] = [];
        const keys = new Set<string>();
        const lodMeshes = lodTemplateMeshes(k);
        m.root.updateMatrixWorld(true);
        for (const root of [m.root, ...lodMeshes]) {
          root.traverse((o) => {
            if (!(o as THREE.Mesh).isMesh || !(o as THREE.Mesh).material) return;
            const key = programKey(o);
            if (!keys.has(key)) {
              keys.add(key);
              own.push(o);
            }
          });
        }
        const before = programs();
        crumb('compile', { step: [i, kinds.length], detail: `vehicle ${k}` });
        onProgress?.(`Compiling shaders… (vehicles ${i}/${kinds.length})`);
        await compile(own);
        if (programs() > before) {
          extra.add(m.root);
          for (const lm of lodMeshes) lods.add(lm);
          kept++;
        } else GameRenderer.freeKind(k);
        await yieldUi();
        continue;
      }
      extra.add(m.root);
      // Keep the page responsive while the models are built.
      if (i % 6 === 0) {
        crumb('world', { step: [i, kinds.length], detail: 'vehicle models' });
        onProgress?.(`Preparing shaders… (vehicles ${i}/${kinds.length})`);
        await yieldUi();
      }
    }
    if (!stream) for (const lm of lodTemplateMeshes()) lods.add(lm);
    // Looks a car can take on later (materials swapped in at runtime).
    const looks: THREE.Material[] = [BURNT, LIGHT_DEAD, CRACKED, HOLE_BODY, HOLE_GLASS, SIREN_RED, SIREN_BLUE, SIREN_OFF_R, SIREN_OFF_B, SIREN_WHITE, SIREN_OFF_W, BRAKE_ON, BRAKE_OFF, ...LAMP_LOOKS, ...LOD_MATERIALS];
    for (const c of cracked) looks.push(c);
    // A dented car gets its own copy of the paint material with the dent field (same program for all).
    const dented = paint ? dentPaint(paint) : null;
    if (dented) looks.push(dented);
    // The far copies drawn instanced (carBatch.ts): one probe per program they can use, so batching
    // never brings a new program into play; the signatures compiled here are the ones it may batch.
    // Boats, the tank and the cable car are left out: rare far away, materials of their own (a dozen lit
    // programs); drawn the old way (carBatch.canBatch says no).
    const unbatched = (kind: string) => UNBATCHED_BODIES.has(SPECS[kind as VehicleKind]?.body);
    const probes = this.carBatch ? lodInstancedProbes([BURNT, ...(dented ? [dented] : []), ...cracked], unbatched) : [];
    probes.forEach((p, j) => {
      p.position.set((j % 20) * 1.2, 3, -8 - Math.floor(j / 20) * 1.2);
      extra.add(p);
    });
    // Near cars' merged copies (carNear.ts): the shared materials as they draw them.
    if (this.nearMerge) {
      nearProbeMeshes().forEach((p, j) => {
        p.position.set(j * 1.2, 3, -6);
        extra.add(p);
      });
    }
    looks.forEach((mt, j) => {
      const b = new THREE.Mesh(BOX, mt);
      b.position.set(j * 1.2, 1, -4);
      extra.add(b);
    });
    extra.add(makePickup('cash'));
    // Interiors stream in during play: one stand-in per interior material.
    for (const o of this.cityView.interiorStandIns?.() ?? []) extra.add(o);
    // Effects that only exist while something burns or blows up: sprites (smoke, fire) compile to
    // the same programs as these stand-ins.
    for (const sp of effectSprites()) extra.add(sp);
    extra.updateMatrixWorld(true);

    // The vehicles' and stand-ins' programs (the city's went first, unless streaming).
    const fromExtra = list.length;
    if (stream) this.scene.traverse(take);
    extra.traverse(take);
    // (streamed: the far copies kept as stand-ins compile with the rest, and draw in the warm-up frame)
    if (stream) lods.traverse(take);

    if (stream) {
      // Phones (the phone budget) wait slice by slice: fewer programs in flight at once, less memory.
      const slices = Math.ceil(list.length / SLICE);
      for (let k = 0; k < list.length; k += SLICE) {
        const batch = list.slice(k, k + SLICE);
        onProgress?.(`Compiling shaders ${Math.round((k / list.length) * 100)}%`);
        await yieldUi();
        crumb('compile', { step: [k / SLICE + 1, slices], detail: batchName(batch) });
        await compile(batch);
      }
    } else {
      await issueFrom(fromExtra, 'vehicles');
      crumb('compile', { detail: `waiting for ${programs() - before} programs` });
      await this.programsReady((ready, total) => onProgress?.(`Compiling shaders ${Math.round((ready / Math.max(1, total)) * 100)}%`));
    }
    const tCompiled = performance.now();
    const compiled = programs();
    for (const p of probes) noteInstancedProgram(p.userData.instSig as string);
    const objects = list.length;

    // Phone budget: the precompile's stand-in vehicles are done with (the warm-up only needs one object
    // per program, in `list`); the scene's geometry goes up in stages first.
    if (stream) {
      extra.clear();
      lods.clear();
    }
    if (this.budget.uploadStageMB > 0) {
      const up = await this.uploadInStages(this.budget.uploadStageMB, onProgress);
      console.info(`[mem] staged upload: ${(up / 1048576).toFixed(0)} MB before the warm-up frame`);
    }
    // Warm-up frame: shadow-depth and post programs, first texture uploads.
    onProgress?.('Warming up…');
    await yieldUi();
    crumb('warm', { detail: `${list.length} objects, shadows + post` });
    try {
      // Drawn whole (not one per program): the stand-in models upload every vehicle kind's geometry
      // now rather than when the first one drives up, and the far-detail templates' upload frees
      // their JS arrays (hundreds of MB on Ultra).
      this.warmFrame(list, stream ? [] : [extra, lods]);
    } catch (err) {
      console.warn('precompile warm frame', err);
    }
    if (stream) {
      // The stand-in kinds go too: the cars in play build their own kinds as they appear.
      list.length = 0;
      for (const k of kinds) GameRenderer.freeKind(k);
    }
    const tWarm = performance.now();
    // The bake above ran before the sky had ever been set up (its sun, its light table): bake again in
    // the first real frame, from the sky at the spawn. Left alone it waited for the clock to move (~5 s
    // of play) and the whole city's ambient light and reflections then snapped to the right sky.
    this.envClock = -1;
    // Two real frames where play starts: camera placed, its textures up.
    try {
      for (let f = 0; f < 2; f++) {
        crumb('frames', { step: [f + 1, 2] });
        this.render(1 / 60, false, 1);
        await yieldUi();
      }
    } catch (err) {
      console.warn('precompile first frames', err);
    }
    try {
      await this.settle(onProgress);
    } catch (err) {
      console.warn('precompile settle', err);
    }
    // Notes from the loading work (template merges, bakes) aren't a hitch in play.
    prof.takeNotes();
    // Phone budget: every canvas texture is on the GPU now; their canvases' pixels can go.
    if (canvasFreeing.enabled) {
      const freed = freeUploadedCanvases(this.renderer, this.scene);
      console.info(`[mem] canvases freed after upload: ${(freed / 1048576).toFixed(0)} MB`);
    }
    shaderWatch.phase = 'play';
    console.info(
      `precompile: ${programs()} programs (${compiled} compiled from ${objects} objects in ${(tCompiled - t0).toFixed(0)} ms` +
        (stream ? `, vehicles streamed: ${kept}/${kinds.length} kinds kept as stand-ins` : '') +
        ', ' +
        `+${programs() - compiled} in the warm-up frames: ${(tWarm - tCompiled).toFixed(0)} + ${(performance.now() - tWarm).toFixed(0)} ms)`,
    );
  }

  /**
   * Resolves once the driver has finished every program three has (KHR_parallel_shader_compile's
   * COMPLETION_STATUS, polled; without the extension a program counts as ready at once and its compile
   * lands on its first draw, the warm-up frame). `progress(ready, total)` is told as they finish.
   */
  private async programsReady(progress?: (ready: number, total: number) => void): Promise<void> {
    type Prog = { isReady(): boolean };
    const all = (this.renderer.info.programs ?? []) as unknown as Prog[];
    const pending = all.filter((p) => !p.isReady());
    const total = all.length;
    let last = -1;
    while (pending.length) {
      for (let i = pending.length - 1; i >= 0; i--) if (pending[i].isReady()) pending.splice(i, 1);
      const ready = total - pending.length;
      if (ready !== last) {
        last = ready;
        progress?.(ready, total);
      }
      if (pending.length) await new Promise((r) => setTimeout(r, 16));
    }
  }

  /**
   * Behind the loading screen, after the first frames: draw real frames at the spawn until what the
   * player first sees is the finished look, not something that fills in over the first seconds.
   * 1. Interiors: every chunk the stream wants around the spawn is built now (big budget per frame),
   *    not 3-8 ms a frame in play (rooms appearing behind the windows for seconds).
   * 2. Cars near the spawn get their models (the per-frame build budget), shadows both cascades.
   * 3. Ultra: the exposure is snapped to a metered frame of the finished scene, then TAA and the
   *    screen-space GI accumulate their histories over SETTLE_FRAMES frames (each blends ~8-12% of a
   *    new frame: from a reset they visibly settle for ~15 frames).
   * Each frame waits for the next animation frame, so the progress text moves.
   */
  private async settle(onProgress?: (text: string) => void): Promise<void> {
    const nextFrame = () => new Promise<void>((r) => {
      const t = setTimeout(r, 100);
      requestAnimationFrame(() => {
        clearTimeout(t);
        r();
      });
    });
    const stream = this.cityView.streamInteriors;
    const t0 = performance.now();
    let streamed = '';
    if (stream) {
      let most = 1;
      for (let f = 0; f < SETTLE_STREAM_FRAMES; f++) {
        // A large budget a frame: the build is the same work as in play, just not spread thin.
        const left = stream(this.camera, 1 / 60, SETTLE_STREAM_MS);
        most = Math.max(most, left);
        crumb('settle', { step: [most - left, most], detail: 'interiors' });
        onProgress?.(`Warming up… (interiors ${Math.round(((most - left) / most) * 100)}%)`);
        if (left === 0 || performance.now() - t0 > SETTLE_STREAM_MAX_MS) {
          streamed = `, interiors: ${left} chunks left after ${f + 1} frames, ${(performance.now() - t0).toFixed(0)} ms`;
          break;
        }
        await nextFrame();
      }
    }
    // Real frames: the interiors' and cars' first uploads, both shadow cascades, the far detail.
    // (phones: fewer, each Ultra frame costs them far more)
    const n = this.cine ? (this.budget.progressivePost ? SETTLE_FRAMES / 2 : SETTLE_FRAMES) : 3;
    // The near cars round the spawn get their merged copies now (carNear.ts), a car a frame in one go,
    // rather than a slice a frame in the first seconds of play.
    const slice = nearBuild.sliceMs;
    nearBuild.sliceMs = SETTLE_NEAR_MS;
    for (let f = 0; f < n; f++) {
      if (f === SETTLE_RESET) {
        // The scene is complete now: meter it from here and start the temporal histories afresh.
        this.cine?.resetExposure();
      }
      crumb('settle', { step: [f + 1, n], detail: f < SETTLE_RESET ? 'frames' : 'lighting' });
      if (f % 4 === 0) onProgress?.(`Warming up… (lighting ${Math.round((f / n) * 100)}%)`);
      // The temporal histories have settled (and the GI with them): meter the exposure once more,
      // straight to its target (only the meter: TAA and GI keep their histories).
      if (f === n - 3) this.cine?.snapExposure();
      this.render(1 / 60, false, 1);
      await nextFrame();
    }
    nearBuild.sliceMs = slice;
    console.info(`[load] settled in ${(performance.now() - t0).toFixed(0)} ms (${n} frames${streamed})`);
  }

  /**
   * Phones (`budget.progressivePost`): build the post chain one pass at a time before anything else
   * is drawn. Step i runs the chain up to pass i only, with the camera on an empty layer (the scene pass
   * draws nothing, so this is the chain's own targets and programs, not the city), then waits for
   * the GPU to finish and for the next frame. Each step leaves a breadcrumb first (bootTrail.ts), so a
   * pass that kills WebKit's GPU process is named on the next start, and the kill switch can leave it
   * out. Desktop builds the chain in its first frame as before.
   */
  private async warmPostChain(): Promise<void> {
    const cine = this.cine;
    if (!cine) return;
    const ids = cine.passIds;
    const mask = this.camera.layers.mask;
    const shadowsDue = this.renderer.shadowMap.needsUpdate;
    const nextFrame = () => new Promise<void>((r) => {
      const t = setTimeout(r, 120);
      requestAnimationFrame(() => {
        clearTimeout(t);
        r();
      });
    });
    try {
      for (let i = 0; i < ids.length; i++) {
        if (cine.skipped.has(ids[i])) continue;
        crumb('post', { step: [i + 1, ids.length], pass: ids[i] });
        cine.limit(i);
        this.camera.layers.set(30);
        this.renderer.shadowMap.needsUpdate = false;
        try {
          cine.render(1 / 60, { speed: 0, night: this.sky.night, wet: 0, focus: 6, dof: 1, motion: 0, bars: 0, atmos: this.psky!.atmos, indoor: 0 });
        } finally {
          this.camera.layers.mask = mask;
        }
        this.gpuSync();
        await nextFrame();
      }
    } catch (err) {
      console.warn('post chain warm-up', err);
    } finally {
      cine.limit(null);
      this.camera.layers.mask = mask;
      this.renderer.shadowMap.needsUpdate = shadowsDue;
      cine.resetExposure();
    }
  }

  /**
   * Ultra: hand the post chain's programs to the driver without drawing anything, so they compile in
   * parallel with the rest instead of one by one when the warm-up frame first draws each pass. One
   * pass through the chain with the renderer's draw swapped for `compile` (which builds exactly the
   * program a draw into the bound target would: linear and untouched into a render target, tone-mapped
   * to the screen). The scene pass is skipped (its programs were issued already); nothing is drawn, so
   * no history or exposure state moves (and the settle frames restart those anyway).
   */
  private issuePostPrograms(): void {
    const cine = this.cine;
    if (!cine || !this.psky) return;
    crumb('compile', { detail: 'post chain' });
    const r = this.renderer as unknown as { render: (s: THREE.Object3D, c: THREE.Camera) => void };
    const real = r.render;
    const scene = this.scene;
    const shadowsDue = this.renderer.shadowMap.needsUpdate;
    r.render = (s: THREE.Object3D, c: THREE.Camera) => {
      if (s !== scene) this.renderer.compile(s, c);
    };
    try {
      cine.render(1 / 60, { speed: 0, night: this.sky.night, wet: 0, focus: 6, dof: 1, motion: 0, bars: 0, atmos: this.psky.atmos, indoor: 0 });
    } catch (err) {
      console.warn('post chain precompile', err);
    } finally {
      r.render = real;
      this.renderer.shadowMap.needsUpdate = shadowsDue;
    }
  }

  /** Phones while starting: wait for the GPU, so a crash in the step just done is blamed on it, not the next. */
  private gpuSync(): void {
    if (this.budget.progressivePost) this.renderer.getContext().finish();
  }

  /** One line about the context for the breadcrumbs: GPU, max texture size, float target support. */
  private capsText(): string {
    try {
      const gl = this.renderer.getContext();
      const has = (e: string) => (gl.getExtension(e) ? 'y' : 'n');
      const gpu = this.gpuName().replace(/ANGLE \(|\)$/g, '').slice(0, 28);
      return `${gpu} tex${gl.getParameter(gl.MAX_TEXTURE_SIZE)} rb${gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)} cbf${has('EXT_color_buffer_float')} cbh${has('EXT_color_buffer_half_float')} fl${has('OES_texture_float_linear')} par${has('KHR_parallel_shader_compile')}`;
    } catch {
      return '';
    }
  }

  /**
   * Draw one frame with a stand-in of every object in `list` (sharing its geometry and material, never
   * culled, out of sight) so that every program the frame can need is built now: the shadow-depth
   * variants of each caster in both cascades and the post passes. The stand-ins are prototype copies
   * (they read everything from the original, including instanced-skinning fields) with their own
   * transform, so nothing in the scene is touched; they are removed again straight after.
   */
  private warmFrame(list: THREE.Object3D[], whole: THREE.Object3D[] = []): void {
    const group = new THREE.Group();
    group.name = 'warmup';
    const below = this.camera.position.y - 500;
    // Throwaway roots drawn in full: never culled, out of sight, no lights of their own (a light more
    // or less would change every lit program).
    for (const root of whole) {
      const lights: THREE.Object3D[] = [];
      root.traverse((o) => {
        o.frustumCulled = false;
        if ((o as THREE.Light).isLight) lights.push(o);
      });
      for (const l of lights) l.removeFromParent();
      root.position.y = below;
      root.updateMatrixWorld(true);
    }
    for (const o of list) group.children.push(standIn(o, group, below));
    group.matrixAutoUpdate = false;
    group.matrixWorldAutoUpdate = false;
    this.scene.add(group, ...whole);
    try {
      this.renderer.shadowMap.needsUpdate = true;
      this.cityShadow?.invalidate();
      this.cityShadow?.planFrame(this.camera);
      if (this.cine) {
        this.cine.render(1 / 60, { speed: 0, night: this.sky.night, wet: 0, focus: 6, dof: 1, motion: 0, bars: 0, atmos: this.psky!.atmos, indoor: 0 });
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    } finally {
      if (this.cityShadow) this.cityShadow.inShadowRender = false;
      this.scene.remove(group, ...whole);
      group.children.length = 0;
      this.cityShadow?.invalidate();
    }
  }

  /**
   * Phone budget (`uploadStageMB`): hand the scene's geometry to the GPU a stage at a time before the
   * warm-up frame. Each stage draws stand-ins of a few objects (never culled, out of sight, on a layer of
   * their own so nothing else is drawn; the lights join that layer so every program stays the same),
   * then waits a moment, so the JS copies the uploads free (city geometry drops its arrays once on the
   * GPU) can be collected before the next stage, and the warm-up frame is left with little to upload.
   */
  private async uploadInStages(stageMB: number, onProgress?: (msg: string) => void, around?: { x: number; z: number; r: number }): Promise<number> {
    const objs: THREE.Object3D[] = [];
    const sizes: number[] = [];
    const seen = new Set<THREE.BufferGeometry>();
    // `around`: only what can be drawn from there (Low: the rest uploads if and when it comes into view,
    // as before; uploaded up front it would sit on the GPU for the whole session).
    const sphere = new THREE.Sphere();
    const outOfReach = (o: THREE.Object3D): boolean => {
      if (!around) return false;
      const m = o as THREE.InstancedMesh;
      const bs = m.isInstancedMesh ? m.boundingSphere : m.geometry?.boundingSphere;
      if (!bs) return false;
      sphere.copy(bs);
      if (!m.isInstancedMesh) sphere.applyMatrix4(o.matrixWorld);
      return Math.hypot(sphere.center.x - around.x, sphere.center.z - around.z) - sphere.radius > around.r;
    };
    const bytesOf = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null | undefined) =>
      a && !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.BufferAttribute).array.byteLength : 0;
    this.scene.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!(m.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine) || !m.material || !m.geometry) return;
      if (outOfReach(o)) return;
      let b = 0;
      const g = m.geometry;
      if (!seen.has(g)) {
        seen.add(g);
        for (const k in g.attributes) b += bytesOf(g.attributes[k]);
        b += bytesOf(g.index);
      }
      const im = o as THREE.InstancedMesh;
      if (im.isInstancedMesh) b += bytesOf(im.instanceMatrix) + bytesOf(im.instanceColor);
      if (b < 4096) return;
      objs.push(o);
      sizes.push(b);
    });
    const stages = uploadStages(sizes, stageMB * 1048576);
    const LAYER = 31;
    const lights: [THREE.Object3D, number][] = [];
    this.scene.traverse((o) => {
      if ((o as THREE.Light).isLight) lights.push([o, o.layers.mask]);
    });
    const camMask = this.camera.layers.mask;
    const shadowsDue = this.renderer.shadowMap.needsUpdate;
    const target = this.cine?.sceneTarget ?? null;
    const below = this.camera.position.y - 500;
    const group = new THREE.Group();
    group.name = 'upload';
    group.matrixAutoUpdate = false;
    group.matrixWorldAutoUpdate = false;
    let total = 0;
    for (let i = 0; i < stages.length; i++) {
      onProgress?.(`Warming up… (uploading ${i + 1}/${stages.length})`);
      crumb('upload', { step: [i + 1, stages.length], detail: 'geometry' });
      group.children.length = 0;
      for (const j of stages[i]) {
        const p = standIn(objs[j], group, below);
        Object.defineProperty(p, 'layers', { value: new THREE.Layers(), writable: true, configurable: true, enumerable: true });
        p.layers.set(LAYER);
        group.children.push(p);
        total += sizes[j];
      }
      this.scene.add(group);
      for (const [l] of lights) l.layers.enable(LAYER);
      this.camera.layers.set(LAYER);
      this.renderer.shadowMap.needsUpdate = false;
      const prev = this.renderer.getRenderTarget();
      try {
        this.renderer.setRenderTarget(target);
        this.renderer.render(this.scene, this.camera);
      } catch (err) {
        console.warn('staged upload', err);
      } finally {
        this.renderer.setRenderTarget(prev);
        this.camera.layers.mask = camMask;
        for (const [l, mask] of lights) l.layers.mask = mask;
        this.scene.remove(group);
      }
      group.children.length = 0;
      // A breather for the garbage collector (the uploaded arrays were dropped).
      await new Promise((r) => setTimeout(r, 30));
    }
    this.renderer.shadowMap.needsUpdate = shadowsDue;
    // Then the textures, the same way (a canvas texture frees its canvas once up: canvasFree.ts).
    const texs: THREE.Texture[] = [];
    const tsizes: number[] = [];
    const tseen = new Set<THREE.Texture>();
    const visit = (v: unknown) => {
      const t = v as THREE.Texture | null;
      if (!t || !t.isTexture || tseen.has(t) || (t as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture) return;
      tseen.add(t);
      const img = t.image as { width?: number; height?: number; data?: ArrayBufferView } | null;
      if (!img || !img.width || !img.height || (t as THREE.CubeTexture).isCubeTexture) return;
      texs.push(t);
      tsizes.push(img.data ? img.data.byteLength : img.width * img.height * 4);
    };
    this.scene.traverseVisible((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      for (const mt of Array.isArray(m) ? m : [m]) {
        for (const v of Object.values(mt)) visit(v);
        const u = (mt as THREE.ShaderMaterial).uniforms;
        if (u) for (const k in u) visit(u[k]?.value);
      }
    });
    const tst = uploadStages(tsizes, stageMB * 1048576);
    for (let si = 0; si < tst.length; si++) {
      const st = tst[si];
      crumb('upload', { step: [si + 1, tst.length], detail: 'textures' });
      for (const j of st) {
        try {
          this.renderer.initTexture(texs[j]);
        } catch (err) {
          console.warn('staged texture upload', err);
        }
        total += tsizes[j];
      }
      await new Promise((r) => setTimeout(r, 30));
    }
    return total;
  }

  /** Dev: every program and the materials using it (console: `game.view.programReport()`). */
  programReport(): { program: string; users: string[] }[] {
    return programReport(this.renderer, [this.scene]);
  }

  /** Dev: draw calls and triangles per object group over the next frames (console: `await game.view.drawStats(30)`). */
  async drawStats(frames = 30, depth = 2, quiet = false): Promise<DrawReport> {
    const r = await captureDraws(this.renderer, this.scene, frames, depth);
    if (quiet) return r; // the F3 screen's breakdown
    console.table(r.main.slice(0, 40));
    console.table(r.shadow.slice(0, 30));
    console.info('totals', r.totals);
    return r;
  }

  /**
   * Apply the player's settings (systems/settings.ts) that can change while playing: render scale,
   * view distance, Ultra's post effects, blood. Everything else is read from `prefs` each frame.
   * Never compiles a shader: only uniforms, sizes, pass switches and material colours change.
   */
  applySettings(s: Settings): void {
    const old = this.prefs;
    this.prefs = { ...s };
    if (!this.dynamicRes && (s.renderScale !== old.renderScale || this.renderer.getPixelRatio() !== this.baseRatio * s.renderScale)) {
      this.renderer.setPixelRatio(this.baseRatio * s.renderScale);
      this.resize();
    }
    const k = viewDistanceScale(s.viewDistance);
    if (k !== this.viewK) {
      this.viewK = k;
      this.camera.far = this.baseFar * k;
      this.camera.updateProjectionMatrix();
      this.carDraw = this.baseCarDraw * k;
      this.sky.dome.scale.setScalar(this.baseDome * k);
    }
    if (this.cine) this.cine.set({ bloom: s.bloom, grain: s.grain, ...(s.antialias !== old.antialias ? { taa: s.antialias } : null) });
    const look = bloodLook(s.blood);
    this.blood.setLook(look);
    setWoundDarkLow(look.dark);
    setWoundDarkHD(look.dark);
  }

  /** How far cars are drawn (m): the sim's no-pop-in distance must match it (main.ts). */
  get drawDistance(): number {
    return this.carDraw;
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
    const aimed = this.aimBlend > 0.5;
    const sens = 0.0023 / (aimed ? Math.max(1, this.zoom()) * 0.8 : 1);
    // settings: sensitivity on foot / aiming / driving, invert Y
    const pf = this.prefs;
    const k = this.sim.playerVehicle ? pf.sensDrive : aimed ? pf.sensAim : pf.sensFoot;
    this.yaw = wrapAngle(this.yaw - dx * sens * k);
    this.pitch = clamp(this.pitch + dy * sens * k * (pf.invertY ? -1 : 1), -AIM_PITCH_LIMIT, AIM_PITCH_LIMIT);
    if (dx !== 0 || dy !== 0) this.lastMouse = this.elapsed;
  }

  private zoom(): number {
    return WEAPONS[this.sim.player.weapon].zoom;
  }

  /**
   * Spring arm: how far the camera can sit from the pivot along dir before a wall gets in
   * the way. A sphere the size of the near plane's corners is swept along the boom
   * (cameraClear.ts), so the frame never shows through a wall, even in a tight alley.
   */
  private boom(px: number, py: number, pz: number, dx: number, dy: number, dz: number, len: number): number {
    const r = this.probeRadius();
    const clear = cameraClearDistance(this.camWorld, { x: px, y: py, z: pz }, { x: px + dx * len, y: py + dy * len, z: pz + dz * len }, r);
    return Math.max(0.2, clear);
  }

  /** What the camera keeps clear of: the simulation's solids plus the modelled relief (cityView.camRelief). */
  private camWorld!: SolidQuery;

  /** Camera collision probe radius: the near plane's corners at the widest the fov gets, plus a margin. */
  private probeRadius(): number {
    const fov = Math.max(this.camera.fov, this.prefs.fov) + 20; // the fov eases towards higher values with speed
    return nearPlaneRadius(this.camera.near, fov, Math.max(this.camera.aspect, 16 / 9));
  }

  /** How much the collision has shortened the boom (m), eased so it lets out gently. */
  private armPull = 0;
  /** How far the camera is raised to keep its near plane above the drawn ground (eased). */
  private groundLift = 0;
  private readonly groundFn = (x: number, z: number): number => {
    const city = this.sim.city;
    if (city.buildingAt(x, z) >= 0) return NaN; // the ground is cut away under floors
    const h = gridHeight(this.cityView.terrain.grid, x, z);
    return Number.isNaN(h) ? city.terrain(x, z) : h;
  };

  /**
   * The near plane's corners hang below and beside the camera, and between its 4 m vertices the drawn
   * ground can sit above the analytic terrain: check the drawn triangles under all of them and raise
   * the camera (eased) so the frame never shows the hillside from underneath.
   */
  private liftOffGround(dt: number): void {
    const cam = this.camera;
    cam.updateMatrixWorld();
    const e = cam.matrixWorld.elements;
    const need = groundLiftNeeded(
      {
        pos: { x: cam.position.x, y: cam.position.y, z: cam.position.z },
        right: { x: e[0], y: e[1], z: e[2] },
        up: { x: e[4], y: e[5], z: e[6] },
        forward: { x: -e[8], y: -e[9], z: -e[10] },
        near: cam.near,
        fovY: THREE.MathUtils.degToRad(cam.fov),
        aspect: cam.aspect,
      },
      this.groundFn,
    );
    this.groundLift = easeLift(this.groundLift, need, dt);
    if (this.groundLift > 0) {
      cam.position.y += this.groundLift;
      cam.updateMatrixWorld();
    }
  }

  private ownCarState = newOwnCar();
  private ownCarId = -1;
  private ownCarM = new THREE.Matrix4();
  private ownCarT = new THREE.Matrix4();
  /**
   * Ultra: the player's car box for TAA and the motion blur (taa.ts `OWN_CAR_GLSL`): it moves with
   * the camera, so it is re-projected with its own motion, not as part of the street rushing past.
   */
  private ownCar(jump: boolean): OwnCar | null {
    const v = this.sim.playerVehicle;
    const m = v ? this.vehicles.get(v.id) : undefined;
    const c = this.ownCarState;
    if (!v || !m || !m.root.visible) {
      this.ownCarId = -1;
      return null;
    }
    const h = v.spec.height;
    const M = this.ownCarM.compose(m.root.position, m.root.quaternion, m.root.scale).multiply(this.ownCarT.makeTranslation(0, h * 0.5, 0));
    if (this.ownCarId !== v.id || jump) c.prev.copy(M);
    this.ownCarId = v.id;
    c.inv.copy(M).invert();
    c.box.set(v.spec.width * 0.5 + 0.2, h * 0.5 + 0.3, v.spec.length * 0.5 + 0.25, 1);
    this.ownCarFrame.copy(M);
    return c;
  }
  /** After the frame: this frame's box becomes 'last frame' for the next. */
  private ownCarFrame = new THREE.Matrix4();

  /** The club's booth view (clubRun.ts private dance): how far eased in, where it looks from / at. */
  private boothK = 0;
  private boothEye = new THREE.Vector3();
  private boothLook = new THREE.Vector3();
  private boothUp = new THREE.Vector3(0, 1, 0);
  private boothM = new THREE.Matrix4();
  private boothQ = new THREE.Quaternion();
  /** The chase cam's target last frame (chaseFollow.ts), and whether it was following one. */
  private followPrev = new THREE.Vector3();
  private followOn = false;
  private updateCamera(dt: number, aiming: boolean): void {
    const sim = this.sim;
    const v = sim.playerVehicle;
    const p = sim.player;
    this.aimBlend = damp(this.aimBlend, aiming && !v ? 1 : 0, 12, dt);
    let pivot: THREE.Vector3;
    let dist: number;
    // settings: the base field of view (70 by default); speed and aiming work from it
    const fov0 = this.prefs.fov;
    let fov = fov0;
    if (v) {
      const sp = speed(v);
      // Chase cam: drift back behind the car when the mouse is idle.
      if (this.elapsed - this.lastMouse > 1.0 && sp > 2) {
        const fs = forwardSpeed(v);
        // Mostly behind the car, leaning a little into a slide. Blend as an offset from the heading:
        // mixing raw angles goes badly wrong across +-180 degrees (and heading isn't wrapped).
        // The slide lean fades in with speed (it used to switch on at 5 m/s: a small snap).
        // It also leads a little into a turn (chaseFollow.ts chaseYawTarget).
        const slip = sp > 3 ? wrapAngle(Math.atan2(v.vx, v.vz) - v.heading) : 0;
        const target = chaseYawTarget(this.vPose(v)[3], slip, v.yawRate, sp, fs);
        this.yaw = wrapAngle(this.yaw + wrapAngle(target - this.yaw) * (1 - Math.exp(-dt * 3.2)));
        this.pitch = damp(this.pitch, 0.2, 2, dt);
      }
      const vp = this.vPose(v);
      pivot = this.pivotV.set(vp[0], vp[1] + v.spec.height * 0.75 + 0.6, vp[2]);
      dist = v.spec.length * 0.9 + 4 + Math.min(4, sp * 0.06);
      fov = fov0 - 2 + Math.min(18, sp * 0.3) + (v.boosting ? 8 : 0);
    } else {
      const r = right(this.yaw);
      let shoulder = 0.45 + this.aimBlend * 0.25;
      const pp = this.playerPose();
      // Over the shoulder, but not into the wall you're standing against.
      const head = { x: pp[0], y: pp[1] + 1.6, z: pp[2] };
      shoulder = Math.min(shoulder, cameraClearDistance(this.camWorld, head, { x: pp[0] + r.x * shoulder, y: head.y, z: pp[2] + r.z * shoulder }, this.probeRadius()));
      pivot = this.pivotV.set(pp[0] + r.x * shoulder, pp[1] + 1.6, pp[2] + r.z * shoulder);
      dist = 4.4 - this.aimBlend * (this.zoom() > 2 ? 3.6 : 2.2);
      fov = fov0 / (1 + this.aimBlend * (this.zoom() - 1));
    }
    // Looking up past ~30 degrees the boom stays low behind you and only the view tilts (aiming at a helicopter).
    const boomPitch = Math.max(this.pitch, -0.55);
    const cp = Math.cos(boomPitch);
    const dir = this.dirV.set(-Math.sin(this.yaw) * cp, Math.sin(boomPitch), -Math.cos(this.yaw) * cp);
    if (this.cinematic) {
      // A longer lens from further back: flatter perspective, like a camera car.
      dist *= 1.35;
      fov *= 0.8;
    }
    // Collision: pull in at once when something comes between, ease back out once clear.
    const clear = this.boom(pivot.x, pivot.y, pivot.z, dir.x, dir.y, dir.z, dist);
    this.armPull = easePull(Math.min(this.armPull, dist), dist - clear, dt);
    const len = Math.max(0.2, Math.min(clear, dist - this.armPull));
    const desired = this.desiredV.copy(pivot).addScaledVector(dir, len);
    desired.y = Math.max(desired.y, this.sim.city.groundHeight(desired.x, desired.z) + 0.4);
    if (v) {
      // The lag behind the car is the same at any frame rate (chaseFollow.ts): a plain exponential
      // ease settled at a lag that changed with the frame time, so the car rocked back and forth on
      // screen at speed whenever the frame rate wobbled.
      const k = this.cinematic ? 6 : 14;
      const pd = this.followPrev;
      if (!this.followOn) pd.copy(desired);
      this.camPos.set(
        followStep(this.camPos.x, desired.x, pd.x, dt, k),
        followStep(this.camPos.y, desired.y, pd.y, dt, k),
        followStep(this.camPos.z, desired.z, pd.z, dt, k),
      );
      if (dt > 0) pd.copy(desired);
      this.followOn = true;
      // The chase cam trails its target: never let the lag drag it through a wall.
      const off = this.camPos.clone().sub(pivot);
      const d = off.length();
      if (d > 0.2) {
        const ok = this.boom(pivot.x, pivot.y, pivot.z, off.x / d, off.y / d, off.z / d, d);
        if (ok < d - 1e-3) this.camPos.copy(pivot).addScaledVector(off, ok / d);
      }
    } else {
      this.camPos.copy(desired);
      this.followOn = false;
    }
    // Recoil & shake.
    const shake = this.effects.shake * this.prefs.shake;
    const sx = (Math.random() - 0.5) * shake * 0.5;
    const sy = (Math.random() - 0.5) * shake * 0.5;
    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw + Math.PI;
    this.camera.rotation.x = -this.pitch + this.recoil;
    // Ultra: the chase cam leans into corners like a camera car.
    if (this.ultra && v && dt > 0) {
      // Turn rate from the interpolated heading (the raw one moves in uneven 1- or 2-step jumps).
      const hd = this.vPose(v)[3];
      const turn = wrapAngle(hd - this.lastHeading) / Math.max(dt, 1e-3);
      this.roll = damp(this.roll, clamp(turn * Math.min(1, speed(v) / 25) * 0.035, -0.06, 0.06), 4, dt);
      this.lastHeading = hd;
    } else {
      this.roll = damp(this.roll, 0, 6, dt);
      if (v) this.lastHeading = this.vPose(v)[3];
    }
    this.camera.rotation.z = this.roll;
    const hk = stepHurtKick(this.hurtKick, dt);
    if (hk.active) {
      const k = Math.min(1, this.prefs.shake);
      this.camera.rotation.x += hk.pitch * k;
      this.camera.rotation.z += hk.roll * k;
      this.camera.position.y -= hk.dip * k;
    }
    this.recoil = damp(this.recoil, 0, 10, dt);
    // Tipsy (drinks at the club's bar, clubRun.ts): a slow sway on the view, and so on the crosshair.
    const ts = tipsySway(sim.club.tipsy, this.elapsed);
    if (ts.yaw || ts.pitch || ts.roll) {
      this.camera.rotation.y += ts.yaw;
      this.camera.rotation.x += ts.pitch;
      this.camera.rotation.z += ts.roll;
    }
    // The club's private dance: the view eases over to the booth (beside your shoulder, on the dance) and back.
    const cv = sim.club.view;
    if (cv) {
      this.boothEye.set(cv.x, cv.y, cv.z);
      this.boothLook.set(cv.lx, cv.ly, cv.lz);
    }
    this.boothK = damp(this.boothK, cv ? 1 : 0, 2.4, dt);
    if (this.boothK > 0.002) {
      const k = this.boothK * this.boothK * (3 - 2 * this.boothK);
      this.boothM.lookAt(this.boothEye, this.boothLook, this.boothUp);
      this.boothQ.setFromRotationMatrix(this.boothM);
      this.camera.position.lerp(this.boothEye, k);
      this.camera.quaternion.slerp(this.boothQ, k);
      fov = fov + (70 - fov) * k;
    }
    this.camera.fov = damp(this.camera.fov, fov, 8, dt);
    this.camera.updateProjectionMatrix();
    this.liftOffGround(dt);
    this.guardCamera();

    // Aim solution: what is under the crosshair? Fire from the player's hand towards it.
    const look = this.lookV.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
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
    // The crosshair ray itself goes to the sim (InputFrame.camX.. / lookX..): it finds what's under it.
    this.camRay[0] = o.x;
    this.camRay[1] = o.y;
    this.camRay[2] = o.z;
    this.camRay[3] = look.x;
    this.camRay[4] = look.y;
    this.camRay[5] = look.z;
    const aim = this.aimV.copy(o).addScaledVector(look, t);
    const hx = aim.x - p.x;
    const hz = aim.z - p.z;
    this.aimYaw = Math.atan2(hx, hz);
    this.aimPitch = Math.atan2(aim.y - (p.y + 1.45), Math.hypot(hx, hz));
  }

  /**
   * Never let a NaN reach the camera: it sticks (the chase cam lerps from its last position, the lift
   * and pull ease from theirs), blanks the frame, poisons the audio listener (non-finite
   * setTargetAtTime) and the aim sent to the simulation. Restore the last good camera and reset the
   * eased state instead.
   */
  private lastGoodCam = new THREE.Vector3(0, 10, 0);
  private guardCamera(): void {
    const c = this.camera;
    const pos = c.position;
    const ok = Number.isFinite(pos.x + pos.y + pos.z) && Number.isFinite(c.rotation.x + c.rotation.y + c.rotation.z) && Number.isFinite(c.fov);
    if (ok) {
      this.lastGoodCam.copy(pos);
      return;
    }
    console.warn('camera went non-finite: restored');
    if (!Number.isFinite(this.yaw)) this.yaw = 0;
    if (!Number.isFinite(this.pitch)) this.pitch = 0.28;
    if (!Number.isFinite(this.armPull)) this.armPull = 0;
    if (!Number.isFinite(this.groundLift)) this.groundLift = 0;
    if (!Number.isFinite(this.recoil)) this.recoil = 0;
    if (!Number.isFinite(this.roll)) this.roll = 0;
    if (!Number.isFinite(this.aimBlend)) this.aimBlend = 0;
    if (!Number.isFinite(c.fov)) c.fov = 70;
    this.camPos.copy(this.lastGoodCam);
    pos.copy(this.lastGoodCam);
    c.rotation.set(-this.pitch, this.yaw + Math.PI, 0, 'YXZ');
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }

  render(frameDt: number, aiming: boolean, alpha = 1): void {
    const sim = this.sim;
    // Last frame's indoor culling is undone before anything looks at visibility (portalCull.ts).
    this.portal.restore();
    this.alpha = Math.min(1, Math.max(0, alpha));
    this.elapsed += frameDt;
    this.frameDt = frameDt;
    const p = sim.player;
    // Recoil kick when a new shot fires.
    if (p.fireCooldown > this.lastShotCooldown + 0.01 && !WEAPONS[p.weapon].melee) this.recoil += WEAPONS[p.weapon].recoil;
    this.lastShotCooldown = p.fireCooldown;

    this.effects.shake = Math.max(this.effects.shake, sim.effectsShake);
    this.updateCamera(frameDt, aiming);
    {
      // A cut (respawn, teleport, metro): build the new surroundings over a few frames, behind black
      // if the death screen faded out to it (respawnCover.ts).
      const cp = this.camera.position;
      const cut = Number.isFinite(this.prevCam.x) && cp.distanceToSquared(this.prevCam) > CUT_DIST * CUT_DIST;
      this.prevCam.copy(cp);
      stepCover(this.coverState, frameDt, !!sim.death && sim.death.timer < COVER_LEAD, cut, this.nearReady);
      if (this.coverState.readyNow) this.cine?.resetExposure();
    }
    const catching = catchingUp(this.coverState);
    const focus = this.focusV.set(p.x, p.y, p.z);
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
    const haze = Math.max(morning * 0.35, evening * 0.5, w.kind === 'fog' ? w.intensity : 0, w.kind === 'rain' ? w.intensity * 0.35 : 0);
    // Desktop High's clear-day look (dayLook.ts): 0 from dusk to dawn and under cloud, fog or rain.
    let highDay = 0;
    if (this.psky) {
      this.psky.update(t, focus, overcast, haze, w.kind === 'rain' ? w.intensity : 0, this.elapsed);
    } else {
      (this.sky as Sky).update(t, focus, this.scene, overcast);
      if (this.pmrem) {
        // Desktop High: the reflection map carries part of the sky light (see the constructor); on a
        // clear day the sun is stronger against a weaker fill, and the haze starts further out.
        highDay = dayFactor(sunElevation(t), Math.max(overcast, haze));
        this.sky.hemi.intensity *= HIGH_HEMI * dayMix(1, HIGH_DAY.hemi, highDay);
        this.sky.sun.intensity *= dayMix(1, HIGH_DAY.sun, highDay);
        if (highDay > 0) {
          // A photo's sky: a deeper, less electric blue overhead, a paler horizon, a less blue fill (the
          // reflection map is baked from this dome, so paint and glass follow).
          const su = (this.sky as Sky).uniforms;
          const c = this.highTint;
          su.uTop.value.lerp(c.setHex(HIGH_DAY.top), highDay);
          su.uHorizon.value.lerp(c.setHex(HIGH_DAY.horizon), highDay);
          this.sky.hemi.color.lerp(c.setHex(HIGH_DAY.hemiColor), highDay);
          (this.scene.fog as THREE.Fog).color.copy(su.uHorizon.value).lerp(su.uTop.value, 0.25);
        }
        // The reflection map's share of the fill (its sky is all blue: a strong share tinted the shade).
        if (this.envRT) this.scene.environmentIntensity = HIGH_ENV * dayMix(1, HIGH_DAY.env, highDay);
      }
    }
    fog.near = (150 - thick * 125) * dayMix(1, HIGH_DAY.fog, highDay);
    fog.far = (760 - thick * 520) * dayMix(1, HIGH_DAY.fog, highDay);
    if (this.low) {
      fog.near = Math.min(fog.near, 110);
      fog.far = Math.min(fog.far, 430);
    }
    // settings: view distance pushes the fog (and the far plane) out or in
    fog.near *= this.viewK;
    fog.far *= this.viewK;
    fog.color.lerp(w.kind === 'rain' ? FOG_RAIN : FOG_GREY, thick * 0.7);
    if (this.ultra) {
      // Ultra: the haze is drawn in the post chain from the sky itself.
      fog.near = 1e6;
      fog.far = 2e6;
    }
    // Is the camera inside a building (below its roof)? Rain stops; on Ultra no haze and tighter bloom.
    {
      const cp = this.camera.position;
      const bi = sim.city.buildingAt(cp.x, cp.z);
      const inside = bi >= 0 && cp.y < sim.city.groundHeight(cp.x, cp.z) + sim.city.buildings[bi].height - 0.3;
      this.indoor = damp(this.indoor, inside ? 1 : 0, 6, frameDt);
      this.eyeInside = inside;
      if (inside) this.setupPortal(bi);
      this.roomPicker?.update(cp.x, cp.z, this.sky.night);
      const gust = w.kind === 'rain' ? w.intensity : 0;
      const windX = (2.5 + Math.sin(this.elapsed * 0.05) * 2) * gust;
      const windZ = Math.cos(this.elapsed * 0.037) * 2.5 * gust;
      // Ultra draws its own GPU rain (fxHD); these streaks are for Low/High. Indoors they stay on, cut at
      // the walls and roofs (rainCover.ts): the street rains through the door, the room doesn't.
      this.rainFx.update(frameDt, cp, w.kind === 'rain' && !this.ultra ? w.intensity : 0, !!sim.metro, windX, windZ, inside ? bi : -1);
    }
    this.cityView.update(this.elapsed, sim.time, this.sky.night);
    this.cityView.terrain.update(sim.weather.wetness, this.elapsed, this.sky.night, sim.streetProps.fallen);
    this.outlandRing?.update(this.camera.position.x, this.camera.position.y, this.camera.position.z, this.camera.near, this.camera.far);
    this.renderer.toneMappingExposure = (1.05 + this.sky.night * 0.35) * Math.pow(2, HIGH_DAY.ev * highDay);

    // Ultra: interiors stream in a few ms a frame, ahead of the camera (once per frame, not per pass).
    this.cityView.streamInteriors?.(this.camera, frameDt, catching ? CATCH_UP_STREAM_MS : undefined);
    // (after the stream: it sets its small parts' visibility, which a chunk out of sight overrides)
    this.cullInteriors();
    this.cityView.updateFar?.(this.camera);
    if (this.cityView.updateWind) {
      const pl = sim.playerVehicle ?? sim.player;
      this.windInput.weather = w.kind;
      this.windInput.intensity = w.intensity;
      this.windInput.wetness = sim.weather.wetness;
      this.windInput.vehicles = sim.vehicles;
      this.windInput.peds = sim.peds;
      this.windInput.player.x = pl.x;
      this.windInput.player.z = pl.z;
      this.windInput.player.vx = pl.vx;
      this.windInput.player.vz = pl.vz;
      this.cityView.updateWind(frameDt, this.elapsed, this.windInput);
    }
    this.drawFallenProps();
    this.foliageView.update(sim.time);
    this.foliageView.cull(this.camera.position.x, this.camera.position.z);
    this.debrisView.update(sim);
    this.drawVehicles(frameDt);
    this.nearReady = (this.cityView.interiorsNearMissing?.() ?? 0) === 0 && this.nearCarsPending === 0;
    this.drawPeople();
    this.drawHeli();
    this.drawMilHelis();
    this.pickBeam();
    this.drawPickups();
    this.drawCameras();
    this.effects.update(sim, frameDt, this.camera.position, this.sky.night);
    this.emergencyFx.update(sim, frameDt, this.camera.position, this.sky.night, this.elapsed);
    this.throwView.update(sim, this.elapsed);

    // Job beam: a soft column of light where the job wants you.
    const jm = sim.jobMarker();
    this.jobBeam.visible = !!jm && !jm.subtle; // (a subtle marker: the minimap only)
    if (jm) {
      this.jobBeam.position.set(jm.x, sim.city.groundHeight(jm.x, jm.z) + 15, jm.z);
      (this.jobBeam.material as THREE.MeshBasicMaterial).opacity = 0.22 + Math.sin(this.elapsed * 3) * 0.06;
    }
    // Race flares: a flickering red point either side of the road at the next checkpoints.
    const fp = sim.races.flarePts;
    this.flares.count = Math.min(8, fp.length);
    for (let i = 0; i < this.flares.count; i++) {
      const f = fp[i];
      const k = 0.8 + 0.35 * Math.abs(Math.sin(this.elapsed * 17 + i * 2.3));
      flareMat.makeScale(k, k, k).setPosition(f.x, sim.city.groundHeight(f.x, f.z) + 0.15, f.z);
      this.flares.setMatrixAt(i, flareMat);
    }
    if (this.flares.count) this.flares.instanceMatrix.needsUpdate = true;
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
      // The subject's real depth along the view (the chase cam lags, the arm pulls in), not the boom
      // length; held and racked like a focus puller so a passing car or post never makes it hunt.
      const aimFocus = aiming && !sim.playerVehicle;
      let wantFocus = this.aimDist;
      if (!aimFocus) {
        const sv = sim.playerVehicle;
        const sp = sv ? this.vPose(sv) : this.playerPose();
        const subj = this.subjV.set(sp[0], sp[1] + (sv ? sv.spec.height * 0.5 : 1.3), sp[2]).sub(this.camera.position);
        wantFocus = Math.max(0.5, subj.dot(this.lookV.set(0, 0, -1).applyQuaternion(this.camera.quaternion)));
      }
      const jump = this.camera.position.distanceToSquared(this.lastCamPos) > 60 * 60;
      if (jump) resetFocus(this.focus, wantFocus);
      stepFocus(this.focus, wantFocus, frameDt, aimFocus ? FOCUS_AIM : FOCUS_CALM);
      this.bars = damp(this.bars, this.cinematic ? 1 : 0, 3, frameDt);
      this.psky!.prepare(this.renderer);
      this.updateLampLights(this.sky.night, frameDt);
      // After the lamps: the light bars near take two of their lights.
      this.sirenLights?.commit(this.elapsed);
      this.updateEnvironment(w.kind === 'rain' ? w.intensity : 0);
      if (w.kind === 'rain' || sim.weather.wetness > 0.01) this.nearRooms();
      const pv = sim.playerVehicle;
      // A jump cut (respawn, teleport, metro): the eye doesn't slowly adapt across it.
      if (jump) this.cine.resetExposure();
      this.lastCamPos.copy(this.camera.position);
      if (this.portal.active && this.cullIndoorsOn) this.cullIndoors();
      this.renderer.shadowMap.needsUpdate = true;
      this.cityShadow?.planFrame(this.camera);
      prof.mark('scene');
      this.cine.render(frameDt, {
        speed: pv ? clamp((speed(pv) - 12) / 40, 0, 1) : 0,
        night: this.sky.night,
        wet: sim.weather.wetness,
        rain: w.kind === 'rain' ? w.intensity : 0,
        focus: this.focus.dist,
        dof: this.cinematic && this.prefs.dof ? 2.4 : 1,
        motion: !this.prefs.motionBlur || (aiming && !pv) ? 0 : pv ? 0.6 : 0.25,
        bars: this.bars,
        atmos: this.psky!.atmos,
        indoor: this.indoor,
        car: this.ownCar(jump),
      });
      if (this.ownCarId >= 0) this.ownCarState.prev.copy(this.ownCarFrame);
      if (this.cityShadow) this.cityShadow.inShadowRender = false;
    } else {
      // Desktop High: the reflection map follows the sky (a bake every few seconds at dusk, else ~45 s).
      if (this.pmrem) this.updateEnvironment(w.kind === 'rain' ? w.intensity : 0);
      prof.mark('scene');
      this.renderer.render(this.scene, this.camera);
    }
    prof.mark('view');
  }

  /**
   * Ultra: street lamps light the street. The nearest LAMP_LIGHTS lamps get a real point light (a fixed
   * count, so shaders never recompile at dusk); the flat additive "pools" painted under every lamp for
   * High are hidden, since they read as orange discs once the light is physical.
   */
  private setupLampLights(): void {
    const city = this.sim.city;
    for (const { x, y, z, prop: i } of lampHeads(city)) {
      // Older streets keep sodium lamps; about a third are newer, whiter LEDs.
      const warm = ((Math.imul(i + 1, 2654435761) >>> 0) % 100) < 64;
      this.lamps.push({ x, y, z, prop: i, warm });
    }
    for (let i = 0; i < LAMP_LIGHTS; i++) {
      const l = new THREE.PointLight(0xffffff, 0, LAMP_LIGHT_RANGE, 2);
      l.castShadow = false;
      this.lampLights.push(l);
      this.scene.add(l);
    }
    this.buildLampGrid();
    this.cityView.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
      if (m && g && m.blending === THREE.AdditiveBlending && g.type === 'CircleGeometry') o.visible = false;
    });
  }

  /**
   * Which lamps get the real lights (lampPick.ts): the nearest to where the camera will be in ~1.6 s
   * (so lamps ahead are already lit when you drive at them), weighted to what's in front; a lamp whose
   * light can't reach anything in view gets none. Lamps are bucketed in a grid, so a re-pick only
   * scores the few cells around that point (no allocation), and it runs every other frame. Each light
   * slot keeps its lamp until that lamp drops out of the wanted set, then fades out (0.3 s) before
   * moving; a new lamp fades in (0.15 s). The number of lights never changes, so no shader ever
   * recompiles for it.
   */
  private updateLampLights(night: number, dt: number): void {
    const n = this.lampLights.length;
    if (!n) return;
    const on = THREE.MathUtils.smoothstep(night, 0.3, 0.6);
    const cam = this.camera.position;
    // Camera velocity (smoothed), for the look-ahead.
    if (dt > 0) {
      const k = 1 - Math.exp(-dt * 4);
      const vx = (cam.x - this.lampPrev.x) / dt;
      const vz = (cam.z - this.lampPrev.z) / dt;
      if (Math.abs(vx) < 120 && Math.abs(vz) < 120) {
        this.lampVel.x += (vx - this.lampVel.x) * k;
        this.lampVel.y += (vz - this.lampVel.y) * k;
      }
    }
    this.lampPrev.copy(cam);
    const fallen = this.sim.streetProps.fallen;
    this.lampPick -= 1;
    if (on > 0 && this.lampPick <= 0) {
      this.lampPick = 2;
      this.camera.getWorldDirection(this.lampLook);
      const lv = lampView(this.lampV, cam.x, cam.z, this.lampLook.x, this.lampLook.z, this.lampVel.x, this.lampVel.y);
      const px = lv.px;
      const pz = lv.pz;
      // Top-n by score into fixed arrays (insertion: n is 14).
      const best = this.lampBest;
      const bestS = this.lampBestS;
      let cnt = 0;
      const R = LAMP_PICK_R;
      const g = this.lampGrid;
      const c0 = Math.max(0, Math.floor((px - R - g.x0) / g.cell));
      const c1 = Math.min(g.nx - 1, Math.floor((px + R - g.x0) / g.cell));
      const r0 = Math.max(0, Math.floor((pz - R - g.z0) / g.cell));
      const r1 = Math.min(g.nz - 1, Math.floor((pz + R - g.z0) / g.cell));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const cellIdx = r * g.nx + c;
          for (let q = g.start[cellIdx], qe = g.start[cellIdx + 1]; q < qe; q++) {
            const li = g.items[q];
            const l = this.lamps[li];
            if (fallen.has(l.prop)) continue;
            if (Math.hypot(l.x - px, l.z - pz) > R) continue;
            const s = lampScore(l.x, l.z, lv);
            if (s === Infinity || (cnt === n && s >= bestS[n - 1])) continue;
            let j = cnt < n ? cnt++ : n - 1;
            while (j > 0 && bestS[j - 1] > s) {
              bestS[j] = bestS[j - 1];
              best[j] = best[j - 1];
              j--;
            }
            bestS[j] = s;
            best[j] = li;
          }
        }
      }
      this.lampWantN = cnt;
    }
    // Slots: keep the lamp while it's still wanted; otherwise fade out, then take a wanted lamp nobody has.
    stepLampSlots(this.lampSlot, this.lampFade, this.lampBest, on > 0 ? this.lampWantN : 0, dt, this.lampGone, this.lampPicked);
    for (let i = 0; i < n; i++) {
      const f = this.lampFade[i];
      this.lampLights[i].intensity = this.lampSlot[i] >= 0 ? 60 * on * f * f * (3 - 2 * f) : 0;
    }
    // The last two are lent to the light bars (SirenLights) while one is near: put them back each frame.
    for (let i = n - 2; i < n; i++) {
      this.lampLights[i].distance = LAMP_LIGHT_RANGE;
      if (this.lampSlot[i] >= 0) this.lampPicked(i, this.lampSlot[i]);
    }
  }
  private lampV: LampView = { cx: 0, cz: 0, lx: 0, lz: 1, px: 0, pz: 0 };
  /** (bound once: no closure per frame) */
  private lampGone = (lamp: number): boolean => this.sim.streetProps.fallen.has(this.lamps[lamp].prop);
  private lampPicked = (light: number, lamp: number): void => {
    const l = this.lamps[lamp];
    const L = this.lampLights[light];
    L.position.set(l.x, l.y, l.z);
    if (l.warm) L.color.setRGB(1.0, 0.56, 0.22);
    else L.color.setRGB(1.0, 0.86, 0.68);
  };
  private lampPrev = new THREE.Vector3();
  private lampVel = new THREE.Vector2();
  private lampLook = new THREE.Vector3();
  private lampBest = new Int32Array(LAMP_LIGHTS);
  private lampBestS = new Float64Array(LAMP_LIGHTS);
  private lampWantN = 0;
  private lampSlot = new Int32Array(LAMP_LIGHTS).fill(-1);
  private lampFade = new Float32Array(LAMP_LIGHTS);
  private lampGrid = { x0: 0, z0: 0, cell: 40, nx: 1, nz: 1, start: new Int32Array(2), items: new Int32Array(0) };

  /** Bucket the lamps in a uniform grid (counting sort: one flat array). */
  private buildLampGrid(): void {
    const g = this.lampGrid;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const l of this.lamps) {
      x0 = Math.min(x0, l.x); z0 = Math.min(z0, l.z);
      x1 = Math.max(x1, l.x); z1 = Math.max(z1, l.z);
    }
    if (!this.lamps.length) return;
    g.x0 = x0; g.z0 = z0;
    g.nx = Math.max(1, Math.floor((x1 - x0) / g.cell) + 1);
    g.nz = Math.max(1, Math.floor((z1 - z0) / g.cell) + 1);
    const cellOf = (l: { x: number; z: number }) => Math.floor((l.z - z0) / g.cell) * g.nx + Math.floor((l.x - x0) / g.cell);
    const count = new Int32Array(g.nx * g.nz + 1);
    for (const l of this.lamps) count[cellOf(l) + 1]++;
    for (let i = 1; i < count.length; i++) count[i] += count[i - 1];
    g.start = count.slice();
    g.items = new Int32Array(this.lamps.length);
    const fill = count.slice();
    this.lamps.forEach((l, i) => (g.items[fill[cellOf(l)]++] = i));
  }

  /** True when the browser draws WebGL without the graphics card (SwiftShader / llvmpipe / Microsoft Basic Render). */
  softwareGpu(): boolean {
    try {
      return /swiftshader|llvmpipe|software|basic render/i.test(this.gpuName());
    } catch {
      return false;
    }
  }

  private gpuName(): string {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  }

  /** Re-bake the sky reflection map when the light has changed enough to notice. */
  private updateEnvironment(wet: number): void {
    if (!this.pmrem || !this.envScene) return;
    const t = this.timeOfDay;
    const dt = Math.abs(t - this.envClock);
    // The sky changes slowly: re-bake every ~0.005 of a day (~5 s of play at dusk), on a weather
    // change, or every 45 s for clouds drifting. Was every 0.002 day (~2 s) with a fresh render
    // target each time (allocate + free a cube map with all its mips: a hitch every bake).
    if (this.envClock >= 0 && Math.min(dt, 1 - dt) < 0.005 && Math.abs(wet - this.envWet) < 0.1 && this.elapsed - this.envAt < 45) return;
    this.envClock = t;
    this.envWet = wet;
    this.envAt = this.elapsed;
    const first = !this.envRT;
    const bake = (this.sky.dome.material as THREE.ShaderMaterial).uniforms.uBake;
    if (bake) bake.value = 1;
    // Bake into the same target every time (same size, same texture object): no allocation, and no
    // material ever sees its envMap change, so nothing recompiles or re-binds.
    const gen = this.pmrem as unknown as { _allocateTarget: () => THREE.WebGLRenderTarget };
    const keep = this.envRT;
    if (keep) {
      const alloc = gen._allocateTarget;
      gen._allocateTarget = () => keep;
      try {
        this.pmrem.fromScene(this.envScene, 0.02, 0.1, 3000);
      } finally {
        gen._allocateTarget = alloc;
      }
    } else {
      this.envRT = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 3000);
    }
    this.envBakes++;
    prof.note('reflection map bake');
    if (bake) bake.value = 0;
    if (!first) return;
    const tex = this.envRT!.texture;
    this.scene.environment = tex;
    setVehicleEnv(tex);
    // The facade shader needs its own envMap reference so window glass can mirror the sky.
    this.cityView.facade.envMap = tex;
    this.cityView.facade.needsUpdate = true;
    // The sky light is physical on Ultra: the reflection map is the ambient light, at full strength.
    // (Desktop High: a share of it, beside the hemisphere light.)
    this.scene.environmentIntensity = this.highHD ? HIGH_ENV : 1;
  }
  /** Bytes of static city geometry handed to the GPU and dropped from JS memory once uploaded. */
  readonly cpuArraysFreed: number;
  /** Reflection-map bakes so far (perf overlay). */
  envBakes = 0;

  private headPool: HeadlightPool | null = null;
  /** Ultra: the rooms whose ceiling lights reach people (roomLight.ts). */
  private roomPicker: RoomPicker | null = null;
  private rainFx: RainFx;
  /** The camera is inside / right by the player's body: the player isn't drawn (bodyTooClose). */
  private playerTooClose = false;
  private footV = new THREE.Vector3();

  /** Props currently drawn knocked over (index → the fall it's showing). */
  private shownFallen = new Map<number, FallenProp>();
  private tmpM = new THREE.Matrix4();
  // Per-frame scratch (no garbage in the render loop).
  private touchedSet = new Set<THREE.InstancedMesh>();
  private seenV = new Set<number>();
  private seenP = new Set<number>();
  private focusV = new THREE.Vector3();
  private projV = new THREE.Vector3();
  private tmpR = new THREE.Matrix4();
  private tmpT = new THREE.Matrix4();
  private axis = new THREE.Vector3();

  /**
   * Knocked-down street furniture (knockdown.ts). Poles and trees pivot on their base
   * and topple the way the car was going (gravity-like, with a little bounce); a thin
   * lamp post that was bent stays leaning; a tank lays things flat at once. Bins,
   * hydrants, benches and the like are thrown: they fly along the impact to where the
   * simulation says they come to rest, tumbling, with a hop.
   */
  private drawFallenProps(): void {
    const sim = this.sim;
    const fallen = sim.streetProps.fallen;
    const touched = this.touchedSet;
    touched.clear();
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
      const p = sim.streetProps.items[i];
      const travel = Math.hypot(f.rx - p.x, f.rz - p.z);
      const flight = f.how === 'thrown' ? Math.min(1.6, Math.max(0.3, (2 * travel) / Math.max(f.speed, 1))) : 0;
      const settled = this.shownFallen.get(i) === f && age > Math.max(1.6, flight + 0.2);
      if (settled) continue;
      this.shownFallen.set(i, f);
      const tall = p.kind === 'lamp' || p.kind === 'palm' || p.kind === 'signal';
      let a: number;
      let ox = p.x;
      let oz = p.z;
      let hop = 0;
      if (f.how === 'thrown') {
        // Along the impact, easing out as it skids to a stop, tumbling over and over.
        const u = Math.min(1, age / flight);
        const ease = 1 - (1 - u) * (1 - u);
        ox = p.x + (f.rx - p.x) * ease;
        oz = p.z + (f.rz - p.z) * ease;
        hop = 4 * Math.min(1.4, (f.speed * f.speed) / 400) * u * (1 - u);
        const turns = Math.min(3, Math.round(f.speed / 9));
        a = 1.57 * Math.min(1, u * 1.5) + Math.PI * 2 * turns * ease;
      } else {
        // Angle over time: accelerate like a falling pole, overshoot, settle.
        const T = f.how === 'flat' ? 0.3 : tall ? 0.95 : 0.4;
        const lie = f.how === 'bend' ? 0.95 : f.how === 'flat' ? 1.57 : p.kind === 'palm' ? 1.45 : tall ? 1.52 : 1.57;
        if (age < T) a = lie * (age / T) * (age / T);
        else {
          const k = age - T;
          a = lie - Math.abs(Math.sin(k * 14)) * 0.12 * Math.exp(-k * 6);
        }
      }
      const gy = sim.city.groundHeight(p.x, p.z);
      const ry = sim.city.groundHeight(ox, oz) + hop;
      // Rotate about the horizontal axis at right angles to the fall, through the base.
      this.axis.set(f.dz, 0, -f.dx).normalize();
      this.tmpR.makeRotationAxis(this.axis, a);
      for (const inst of this.cityView.propInstances.get(i) ?? []) {
        if (inst.hide) {
          this.tmpM.makeScale(0, 0, 0);
        } else {
          this.tmpT.makeTranslation(-p.x, -gy, -p.z);
          this.tmpM.copy(this.tmpT).premultiply(this.tmpR);
          this.tmpT.makeTranslation(ox, ry, oz);
          this.tmpM.premultiply(this.tmpT);
          this.tmpM.multiply(inst.matrix);
        }
        inst.mesh.setMatrixAt(inst.index, this.tmpM);
        touched.add(inst.mesh);
      }
    }
    for (const m of touched) m.instanceMatrix.needsUpdate = true;
  }

  /** Ultra: the gun wall displays, one group per gun store. */
  private gunWall: THREE.Group | null = null;

  /**
   * Furniture chunks far from the camera are behind walls anyway: skip them. Nearer ones are drawn only if
   * the camera is in one of their buildings or one of their doors is in view from its street side
   * (interiorCull.ts); `doors` false (the staged upload at load) uses the distance alone.
   */
  private cullInteriors(doors = true): void {
    const c = this.camera.position;
    // Guns on a store's wall: only from close by (through the door or the window).
    if (this.gunWall) for (const g of this.gunWall.children) g.visible = (g.userData.center as THREE.Vector3).distanceTo(c) < 70;
    const useDoors = doors && this.cullRoomsOn;
    const fr = this.roomFrustum;
    if (useDoors) {
      this.camera.updateMatrixWorld();
      fr.setFromProjectionMatrix(this.roomPS.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    }
    let culled = 0;
    for (const o of this.cityView.interiors) {
      const bs = (o as THREE.InstancedMesh).boundingSphere;
      if (!bs) continue;
      let on = bs.center.distanceTo(c) - bs.radius < this.interiorDraw;
      const d = o.userData.doors as InteriorDoors | undefined;
      if (on && useDoors && d && !interiorSeen(d, c.x, c.y, c.z, this.interiorDraw, fr, this.eyeInside ? null : this.occGrid)) {
        on = false;
        culled++;
        // A streamed chunk (Ultra) keeps any mesh never drawn yet in the scene until three has drawn it once
        // (uploaded its buffers), so a door coming into view doesn't upload a whole chunk in one frame.
        if (o.userData.streamed && keepUndrawn(o)) continue;
      }
      if (o.userData.hidKids && on) showKids(o);
      o.visible = on;
    }
    this.roomsCulled = culled;
    // Small street and building detail: hidden past its range (rangeCull.ts).
    cullByRange(this.cityView.ranged, c.x, c.z);
  }

  private pendingV: { v: import('../vehicle/vehicle').VehicleState; d: number; seen: boolean }[] = [];
  private pendPool: { v: import('../vehicle/vehicle').VehicleState; d: number; seen: boolean }[] = [];
  private buildFrustum = new THREE.Frustum();
  private buildPS = new THREE.Matrix4();
  private buildSphere = new THREE.Sphere();
  private buildC = new THREE.Vector3();
  /** Ultra: cars in view still waiting for their model, drawn as their kind's merged copy (vehicleLod.ts `buildStandIn`). */
  private standIns = new Map<number, { g: THREE.Group; frame: number }>();
  private standInFrame = 0;
  /**
   * Models for cars that just appeared (or were resprayed), within a time budget per frame
   * (vehicleLod.ts `admitBuild`): the player's car at once, then cars in view nearest first, then the
   * rest, at least one a frame. A car in view that has to wait shows a stand-in (its kind's merged
   * copy in its colour) until its turn, so nothing pops in; with no stand-in to show (High's models,
   * a kind not merged yet) a near car in view is still built at once.
   * A new area spawns a dozen cars in one step; building them all in one frame was a hitch.
   */
  private buildNewVehicles(): void {
    const cam = this.camera.position;
    const pend = this.pendingV;
    pend.length = 0;
    let np = 0;
    const frameNo = ++this.standInFrame;
    for (const v of this.sim.vehicles) {
      const m = this.vehicles.get(v.id);
      if (m && m.color === v.color) continue;
      if (m) {
        // Resprayed: rebuild the model in the new colour.
        this.scene.remove(m.root);
        releaseModel(m);
        this.vehicles.delete(v.id);
        this.releaseKind(v.spec.kind);
      }
      // (pooled entries: cars past the draw distance are listed every frame)
      const e = (this.pendPool[np++] ??= { v, d: 0, seen: false });
      e.v = v;
      e.d = Math.hypot(v.x - cam.x, v.z - cam.z);
      e.seen = false;
      pend.push(e);
    }
    this.nearCarsPending = 0;
    if (!pend.length) {
      this.dropStandIns(frameNo);
      return;
    }
    const t0 = performance.now();
    let built = 0;
    let waiting = 0;
    // After a cut nothing is forced into one frame: nearest first within a bigger budget (behind the cover).
    const catching = catchingUp(this.coverState);
    // In view (with a margin, so a car just off the edge is there when the camera swings round).
    const fr = this.buildFrustum;
    if (!catching) {
      this.camera.updateMatrixWorld();
      fr.setFromProjectionMatrix(this.buildPS.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
      for (const e of pend) e.seen = e.d <= this.carDraw && fr.intersectsSphere(this.buildSphere.set(this.buildC.set(e.v.x, e.v.y + 1, e.v.z), 9));
      pend.sort(buildOrder);
    } else pend.sort((a, b) => a.d - b.d);
    // Stand-ins: Ultra's detailed cars only (not with the phone budget, which frees a kind's merged copy).
    const standIns = this.carsHD && !this.kindRefs;
    for (const e of pend) {
      const { v, d, seen } = e;
      const must = v === this.sim.playerVehicle;
      const canStand = standIns && v.alive && hasStandIn(v.spec.kind);
      let ok: boolean;
      if (catching) ok = must || (d <= this.carDraw && performance.now() - t0 < CATCH_UP_CARS_MS);
      else ok = admitBuild(performance.now() - t0, d, this.carDraw, must, seen, built, canStand);
      if (!ok) {
        if (d < BUILD_NOW_DIST) this.nearCarsPending++;
        if (d <= this.carDraw) waiting++;
        if (seen && canStand) this.standIn(v, frameNo);
        continue;
      }
      const m: VehicleModel & { burnt: boolean; color: number; kind: string; geos?: THREE.BufferGeometry[] } = { ...buildVehicle(v.spec, v.color, this.carsHD), burnt: false, color: v.color, kind: v.spec.kind };
      m.root.name = 'car';
      m.geos = claimModel(m.root);
      this.kindRefs?.add(v.spec.kind);
      // Ultra: the full-detail model is only drawn within ~46 m (the merged copy takes over past
      // LOD_MID), all of it inside the near cascade (~60 m): it never needs to cast into the far one.
      if (this.carsHD) nearShadowOnly(m.root);
      this.vehicles.set(v.id, m);
      this.scene.add(m.root);
      built++;
    }
    const shown = this.dropStandIns(frameNo);
    if (built) prof.note(`${built} car model${built > 1 ? 's' : ''} ${(performance.now() - t0).toFixed(0)} ms${waiting ? ` (${waiting} waiting${shown ? `, ${shown} as stand-ins` : ''})` : ''}`);
    pend.length = 0;
  }

  /**
   * Ultra: draw a car's merged copy (levels 1-2) through the instanced batches (carBatch.ts) instead of
   * its own ~25 meshes: its proxy group is hidden and its visible parts are added with the root's
   * matrix, if it is in view (a sphere with room for a shadow falling into view) and every material it
   * shows has a precompiled instanced program (else it draws its own meshes, as before).
   */
  private batchCar(cb: CarBatcher, m: VehicleModel & { lod?: LodState }, v: import('../vehicle/vehicle').VehicleState): void {
    const st = m.lod;
    if (!st || st.level === 0 || !st.proxy || st.failed) return;
    if (!cb.canBatch(st.proxyMeshes, st.lampMeshes)) {
      st.proxy.visible = true;
      return;
    }
    st.proxy.visible = false;
    m.root.updateMatrix();
    const r = Math.max(v.spec.length, v.spec.height) * 0.5 + 12;
    const sph = this.batchSphere.set(m.root.position, r);
    if (this.batchFrustum.intersectsSphere(sph) && (!this.portal.active || !this.cullIndoorsOn || this.portal.sees(sph))) cb.addCar(st.proxyMeshes, m.root.matrix.elements, st.lampMeshes);
  }

  /**
   * Ultra: the camera is inside building `bi`. Indoor culling (portalCull.ts) is set up for the frame
   * if the rooms here are built (else the walls aren't there to hide the city) and the camera is well
   * back from the door (no pop on the way out).
   */
  private setupPortal(bi: number): void {
    if (!this.cityShadow || !this.cityView.interiorsNearMissing || this.cityView.interiorsNearMissing() !== 0) return;
    const b = this.sim.city.buildings[bi];
    const door = doorRect(b.door, b.base, DOOR_WIDTH, DOOR_HEIGHT);
    const cp = this.camera.position;
    if (doorDistance(door, cp.x, cp.z) < DOOR_CLEAR + WALL) return;
    this.portal.begin(cp, door, b.box, Math.min(b.base, b.groundMin) - 1, b.base + b.height + 1);
  }

  /**
   * Indoors: everything outside that can't be seen through the door is left out of the main pass
   * (casters stay in the shadow maps). Cars by their root, the batched far cars in `batchCar`, the
   * rest of the scene mesh by mesh.
   */
  private cullIndoors(): void {
    const pc = this.portal;
    const batch = this.carBatch?.group;
    for (const ch of this.scene.children) {
      if (ch === batch || CAR_ROOT.test(ch.name)) continue;
      pc.walk(ch);
    }
    const s = this.batchSphere;
    for (const m of this.vehicles.values()) {
      if (!m.root.visible) continue;
      s.set(m.root.position, 7);
      if (!pc.sees(s)) pc.cullTree(m.root);
    }
  }

  /** Show (or keep) a stand-in for a car in view whose model has to wait. */
  private standIn(v: import('../vehicle/vehicle').VehicleState, frameNo: number): void {
    let e = this.standIns.get(v.id);
    if (!e) {
      const g = buildStandIn(v.spec.kind, v.color);
      if (!g) return;
      this.scene.add(g);
      e = { g, frame: frameNo };
      this.standIns.set(v.id, e);
    }
    e.frame = frameNo;
  }

  /** Free the stand-ins not wanted this frame (built, gone, out of view). Returns how many are left. */
  private dropStandIns(frameNo: number): number {
    for (const [id, e] of this.standIns) {
      if (e.frame === frameNo && !this.vehicles.has(id)) continue;
      releaseStandIn(e.g);
      this.standIns.delete(id);
    }
    return this.standIns.size;
  }

  private drawVehicles(dt: number): void {
    const sim = this.sim;
    const seen = this.seenV;
    seen.clear();
    lodFrame();
    const wx = sim.weather;
    const lampEnv = { dark: this.sky.night > 0.35 || (wx.kind === 'fog' && wx.intensity > 0.45) || (wx.kind === 'rain' && wx.intensity > 0.6), elapsed: this.elapsed };
    const cam = this.camera.position;
    const cf = this.dirV;
    this.headPool?.begin();
    this.sirenLights?.begin();
    this.noteTankShots();
    this.buildNewVehicles();
    const cb = this.batchCars ? this.carBatch : null;
    if (this.carBatch && !cb) {
      // (dev switch off: every car draws its own proxy again, the batches empty)
      this.carBatch.begin();
      this.carBatch.commit();
    }
    if (cb) {
      cb.begin();
      this.camera.updateMatrixWorld();
      this.batchFrustum.setFromProjectionMatrix(this.buildPS.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    }
    // (before the burnt look is decided: a boat that sank keeps its paint)
    this.effects.sinks.update(sim.vehicles, sim.explosions, sim.time);
    holePlaceLeft = HOLE_PLACE_BUDGET;
    holePlaceUntil = performance.now() + HOLE_PLACE_MS;
    for (const v of sim.vehicles) {
      seen.add(v.id);
      const m = this.vehicles.get(v.id);
      // Not built yet (out of range, or waiting for its turn in the build budget): its stand-in, if in view.
      if (!m) {
        const si = this.standIns.get(v.id);
        if (si) {
          const vp = this.vPose(v);
          si.g.position.set(vp[0], vp[1], vp[2]);
          si.g.rotation.set(-Math.atan(v.slopeF), vp[3], -Math.atan(v.slopeR), 'YXZ');
        }
        continue;
      }
      const vp = this.vPose(v);
      m.root.position.set(vp[0], vp[1], vp[2]);
      const camD = Math.hypot(vp[0] - this.camera.position.x, vp[2] - this.camera.position.z);
      m.root.visible = camD < this.carDraw;
      // Out of range: not drawn, so its ~150 nodes needn't have their matrices walked either.
      m.root.matrixWorldAutoUpdate = m.root.visible;
      if (!m.root.visible) continue;
      const parked = this.untouchedParked(v, m);
      // Ultra and High: past LOD_MID a car is drawn from a merged copy of its model (vehicleLod.ts).
      // (High: a damaged car keeps its own model: its panels are moved about in applyDamage)
      if (this.carLod) {
        const st = (m.lod ??= newLodState());
        if (st.failed && !m.root.userData.farCast) {
          // No merged copy for this model: it stays in full detail at any distance, so it casts far too.
          m.root.userData.farCast = true;
          bigCastersFar(m.root);
        }
        // Nearer: an untouched car's own parts merged (carNear.ts), off before the level changes and on after.
        const ns = this.nearMerge ? (m.near ??= newNearState()) : null;
        let lv = st.level;
        if (!st.failed) {
          // An untouched parked car is the same picture merged: from closer, and shadows near only.
          // (full detail while a door swings, or near one torn off: the merged copy has its doors shut)
          const doorLive = m.door?.shown || m.doorR?.shown || ((m.door?.open || m.doorR?.open) && camD < 120);
          // (desktop High: the levels switch nearer, HIGH_CAR_LOD)
          lv = lodLevel(st.level, doorLive || (!this.carsHD && (!pristine(v) || (m.body.userData.holes as unknown[] | undefined)?.length)) ? 0 : this.highHD ? camD / HIGH_CAR_LOD : camD, parked);
        }
        // Near: all of it; past LOD_MID a moving car's lamps (live there, unless parked: its copy has them).
        let mode = NEAR_OFF;
        if (ns && this.mergeNear) {
          if (lv === 0 || st.failed) mode = this.nearUntouched(v, m) ? NEAR_FULL : NEAR_OFF;
          else if (!parked && lampsWhole(v)) mode = NEAR_LAMPS;
        }
        const lodChange = !st.failed && (lv !== st.level || m.burnt !== st.burnt || parked !== st.nearShadow);
        if (ns && (ns.mode !== mode || lodChange)) nearOff(ns);
        if (lodChange) applyLod(v.spec, m, st, lv, m.burnt, parked);
        // (dev: the draw census files each car under its level)
        if (!st.failed) m.root.name = st.level === 0 ? 'car0' : st.level === 1 ? 'car1' : 'car2';
        if (ns && mode !== NEAR_OFF && (mode === NEAR_LAMPS ? st.level > 0 : st.failed || st.level === 0)) nearOn(m, ns, mode);
      }
      // Sit on the hill: pitch with the slope ahead, roll with the slope across.
      m.root.rotation.order = 'YXZ';
      m.root.rotation.y = vp[3];
      m.root.rotation.x = -Math.atan(v.slopeF);
      m.root.rotation.z = -Math.atan(v.slopeR);
      if (v.tip !== 0) {
        // Rolled over (rollover.ts): turn the whole car about the edge it's resting on.
        const rp = rollPose(v.spec, v.tip);
        m.root.rotation.z += v.tip;
        m.root.position.x += Math.cos(vp[3]) * rp.dx;
        m.root.position.z -= Math.sin(vp[3]) * rp.dx;
        m.root.position.y += rp.dy;
      }
      m.body.rotation.x = v.pitch;
      const sink = v.alive ? null : this.effects.sinks.sinking(v.id);
      if (sink) {
        // Holed / smashed on a quay (boatSink.ts): stern down, a list, under it goes; hidden once well under.
        const sp = sinkPose(sim.time - sink.t0, v.spec.height, v.spec.length, sink.side, this.sinkP);
        const level = sim.city.waterLevelAt(v.x, v.z);
        if (level !== null) m.root.position.y = level - sp.depth;
        m.root.rotation.x = -sp.pitch;
        m.root.rotation.z = sp.roll;
        if (sp.gone) {
          m.root.visible = false;
          m.root.matrixWorldAutoUpdate = false;
          continue;
        }
      }
      // Rough ground (cobbles, gravel, sand): a little ride jitter from the sim.
      m.body.position.y = v.bump;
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
      // The player's car shows the real wheel angle (its counter-steer help included), a little
      // exaggerated so it reads at speed, where the lock is only a few degrees.
      const wa = v.driver === 'player' ? clamp(v.wheelAngle * 1.6, -v.spec.steerMax, v.spec.steerMax) : -v.steer * v.spec.steerMax;
      for (const w of m.frontWheels) w.rotation.y = wa;
      // Light bars (emergencyLook.ts): a double flash a side, each car on its own beat; the fire engine
      // and the ambulance flash red and white. Ultra: the nearest two throw real light (SirenLights).
      if (m.sirenRed.length || m.sirenBlue.length) {
        const sk = sirenKind(v.spec.kind);
        const fl = this.sirenO;
        fl.a = fl.b = 0;
        if (v.siren && v.alive) {
          sirenFlash(this.elapsed, v.id, sk, fl);
          this.sirenLights?.offer(v.id, sk, camD, vp[0], vp[1] + v.spec.height + 0.5, vp[2]);
        }
        const white = sk !== 'police';
        for (const s of m.sirenRed) s.material = fl.a ? SIREN_RED : SIREN_OFF_R;
        for (const s of m.sirenBlue) s.material = fl.b ? (white ? SIREN_WHITE : SIREN_BLUE) : white ? SIREN_OFF_W : SIREN_OFF_B;
      }
      if (m.rider) m.rider.visible = v.driver !== 'none';
      if (m.turret) {
        const aim = v.driver === 'player' ? this.yaw : Math.atan2(sim.px - v.x, sim.pz - v.z);
        m.turret.rotation.y = v.driver === 'none' ? 0 : aim - v.heading;
        if (m.gun) {
          // The barrel follows your aim up and down, and slams back when it fires (emergencyLook.ts).
          const g = m.gun;
          g.userData.restZ ??= g.position.z;
          const shot = this.tankShots.get(v.id);
          g.position.z = g.userData.restZ - (shot === undefined ? 0 : recoilOffset(this.elapsed - shot));
          g.rotation.x = v.driver === 'player' ? -Math.max(-0.12, Math.min(0.3, this.aimPitch)) : 0;
        }
      }
      // Who's in the front seats: police crews in uniform, civilians in their own clothes.
      if (m.occupants.length) {
        const unit = sim.police.get(v.id);
        const npc = v.alive && (v.driver === 'npc' || v.driver === 'police');
        const uniform = v.spec.kind === 'swat' ? 0x1f2937 : v.spec.kind === 'guard' ? 0x4b5320 : 0x1e3a8a;
        const dead = !!v.deadDriver;
        const d0 = m.occupants[0].group;
        // the player sits at the wheel too (seen through the glass and the open door)
        const me = v.driver === 'player' && v.alive;
        d0.visible = (npc || dead || me) && !sim.cableCars.has(v.id);
        // Slumped over the wheel.
        d0.rotation.set(dead ? 0.55 : 0, 0, dead ? 0.35 : 0);
        m.occupants[0].shirt.color.setHex(me ? outfitById(sim.outfit).shirt : v.driver === 'police' || v.deadDriver === 'cop' ? uniform : SHIRTS[v.id % SHIRTS.length]);
        if (m.occupants[1]) {
          m.occupants[1].group.visible = npc && (unit ? !unit.crewOut : v.id % 3 === 0);
          m.occupants[1].shirt.color.setHex(v.driver === 'police' ? uniform : SHIRTS[(v.id * 7 + 3) % SHIRTS.length]);
        }
        // The detailed people rig draws them instead (drawSeated): the figure is only hidden. A driver
        // slumped dead over the wheel keeps the figure.
        if (this.people instanceof PeopleRendererHD && camD < 160 && m.root.visible) {
          const cop = v.driver === 'police';
          for (let s = 0; s < m.occupants.length && s < 2; s++) {
            const oc = m.occupants[s];
            if (!oc.group.visible || (s === 0 && dead)) continue;
            oc.group.visible = false;
            const r = (this.seated[this.seatedN] ??= { g: oc.group, seat: 4, drop: 0, knee: 0, shirt: 0, pants: 0, skin: 0, face: 0, hat: null });
            this.seatedN++;
            r.g = oc.group;
            r.seat = s === 0 ? 4 : 5;
            // the figure was sized to the cabin (k): an adult's head sits ~0.9 m over the cushion
            const k = (oc.group.children[0]?.scale.y ?? 0.52) / 0.52;
            r.drop = Math.max(0, 0.9 - 0.83 * k);
            // knees opened out so the feet stay over a floor ~0.32 m up (low cars: legs out straight)
            const legRoom = oc.group.position.y - r.drop + 0.1 - 0.32 - 0.1;
            r.knee = Math.asin(Math.max(0.1, Math.min(0.85, legRoom / 0.42)));
            r.shirt = oc.shirt.color.getHex();
            const fc = s === 0 ? driverFace(v.id) : driverFace(v.id) + 17;
            r.face = s === 0 && me ? 424242 : fc;
            r.pants = me && s === 0 ? outfitById(sim.outfit).pants : cop ? 0x111827 : PANTS[(fc >>> 3) % PANTS.length];
            r.skin = me && s === 0 ? 0xe0ac69 : SKINS[(fc >>> 5) % SKINS.length];
            r.hat = cop && v.spec.kind !== 'swat' && v.spec.kind !== 'guard' ? 0x0b1640 : null;
          }
        }
      }
      // The front doors (doorRig.ts): the driver's swings open while the player gets in or out or a
      // driver is dragged out, both while a police crew gets out or back in, the passenger's when a
      // jacked car's passenger flees. One hanging loose or torn off (parts.ts) is carDamage.ts's.
      if (m.door || m.doorR) {
        const unit = sim.police.get(v.id);
        if (unit && unit.crewOut !== !!m.crewOut) {
          m.crewOut = unit.crewOut;
          this.doorOpenUntil.set(v.id * 2, this.elapsed + 0.9);
          this.doorOpenUntil.set(v.id * 2 + 1, this.elapsed + 0.9);
        }
        const md = sim.mode;
        const me = md.vehicleId === v.id && (md.mode === 'entering' || md.mode === 'exiting');
        for (let s = 0; s < 2; s++) {
          const rig = s ? m.doorR : m.door;
          if (!rig) continue;
          const ds = s ? (m.doorSR ??= newDoor()) : (m.doorS ??= newDoor());
          const ps = partState(v, s ? 'doorFR' : 'doorFL');
          if (ps === 'loose' || ps === 'detached') {
            ds.a = ds.hold = 0;
            ds.shut = -1;
            continue;
          }
          let want = s === 0 && me;
          const until = this.doorOpenUntil.get(v.id * 2 + s);
          if (until !== undefined) {
            if (until > this.elapsed) want = true;
            else this.doorOpenUntil.delete(v.id * 2 + s);
          }
          if (want || doorShown(ds) || rig.shown || rig.open) {
            const ang = stepDoor(ds, want, this.frameDt);
            const show = doorShown(ds);
            rig.pose(ang, show, show);
          }
        }
      }
      applyDamage(m, v, camD);
      // Lamps follow use (carLamps.ts); the nearest lit cars get a real beam.
      // (a bus pulled over by the police with you on board sits there with its hazards on)
      const lit = updateLamps(m, v, lampEnv, sim.traffic.get(v.id)?.turnSignal ?? 0, sim.pulledOver === v.id);
      if (lit && this.headPool && camD < 90) {
        const o = beamOrigin(m);
        const fz = o ? o.z : v.spec.length / 2;
        const fx = Math.sin(vp[3]);
        const fzz = Math.cos(vp[3]);
        const behind = (vp[0] - cam.x) * cf.x + (vp[2] - cam.z) * cf.z > 8 ? 60 : 0; // (dirV points back from the pivot)
        this.headPool.offer(v.id, vp[0] + fx * fz, vp[1] + (o ? o.y : 0.7), vp[2] + fzz * fz, vp[3], camD + behind - (v.driver === 'player' ? 1000 : 0));
      }
      // Hanging doors, bonnets and bumpers (carDamage.ts); Ultra: dents pressed into the panels.
      updateDangling(m, v, this.frameDt, this.elapsed, this.effects.ground);
      if (this.carsHD && m.placeHole && v.alive) {
        let dk = 0;
        for (let i = 0; i < v.parts.length; i++) dk += v.parts[i];
        if (dk > 0.15 && m.body.userData.dentSum !== dk) {
          m.body.userData.dentSum = dk;
          if (!m.body.userData.dents) {
            m.body.userData.dentFrom = m.paint[0].material;
            m.body.userData.dents = dentPaint(m.paint[0].material as THREE.MeshPhysicalMaterial);
          }
          updateDents(m.body.userData.dents, v);
        }
        const dm = m.body.userData.dents as THREE.Material | undefined;
        if (dm) for (const pm of m.paint) if (pm.material === m.body.userData.dentFrom) pm.material = dm;
      }
      if (!v.alive && !m.burnt && !sink) {
        m.burnt = true;
        for (const pm of m.paint) pm.material = BURNT;
        if (m.underglow) m.underglow.visible = false;
      }
      // (after the lamps, the paint's look and the burnt look are set: the merged copies take them on)
      if (m.near?.on) nearSync(m.near);
      if (cb) this.batchCar(cb, m, v);
      else if (m.lod?.proxy && m.lod.level > 0) m.lod.proxy.visible = true;
      // A parked car that hasn't changed since last frame keeps last frame's matrices: three skips its
      // whole subtree (the kerbs are lined with them). Anything that moves a part changes the key first.
      const fk = (m.frozen ??= new Float64Array(8));
      // (the level key counts the near copies too: they hang off pivots whose child count the last key misses)
      const lvKey = (m.lod?.level ?? 0) + (m.near?.on ? 8 : 0);
      const same = parked && fk[0] === vp[0] && fk[1] === vp[1] && fk[2] === vp[2] && fk[3] === vp[3] && fk[4] === lvKey && fk[5] === (lit ? 1 : 0) + (lampEnv.dark ? 2 : 0) + (v.alarm > 0 ? 4 : 0) && fk[6] === v.wheelSpin && fk[7] === m.root.children.length + m.body.children.length * 1000;
      fk[0] = vp[0];
      fk[1] = vp[1];
      fk[2] = vp[2];
      fk[3] = vp[3];
      fk[4] = lvKey;
      fk[5] = (lit ? 1 : 0) + (lampEnv.dark ? 2 : 0) + (v.alarm > 0 ? 4 : 0);
      fk[6] = v.wheelSpin;
      fk[7] = m.root.children.length + m.body.children.length * 1000;
      if (!parked) fk[0] = NaN;
      m.root.matrixWorldAutoUpdate = !same;
    }
    this.headPool?.commit(dt);
    cb?.commit();
    for (const [id, m] of this.vehicles) {
      if (seen.has(id)) continue;
      this.scene.remove(m.root);
      releaseModel(m);
      this.vehicles.delete(id);
      if (m.kind) this.releaseKind(m.kind);
    }
  }

  private shotV = new THREE.Vector3();
  private shotD = new THREE.Vector3();
  /**
   * A tank's main gun went off (a new shell tracer starting beside a crewed tank: yours or the army's):
   * the barrel recoils (drawVehicles) and the muzzle blasts flame and smoke (emergencyFx.ts).
   */
  private noteTankShots(): void {
    const sim = this.sim;
    const tr = sim.tracers;
    for (let i = 0; i < tr.length; i++) {
      const t = tr[i];
      if (t.ttl < 0.15 || this.seenShells.has(t)) continue;
      this.seenShells.add(t);
      for (let j = 0; j < sim.vehicles.length; j++) {
        const v = sim.vehicles[j];
        if (v.spec.kind !== 'tank' || v.driver === 'none' || !v.alive) continue;
        if ((t.ax - v.x) ** 2 + (t.az - v.z) ** 2 > 64) continue;
        this.tankShots.set(v.id, this.elapsed);
        const d = this.shotD.set(t.bx - t.ax, t.by - t.ay, t.bz - t.az).normalize();
        const p = this.shotV.set(t.ax, t.ay, t.az);
        const m = this.vehicles.get(v.id);
        if (m?.gun && m.root.visible) {
          // From the drawn muzzle, along the drawn barrel.
          m.gun.updateWorldMatrix(true, false);
          p.set(0, 0, (m.gun.userData.muzzle as number | undefined) ?? 3).applyMatrix4(m.gun.matrixWorld);
          d.set(0, 0, 1).transformDirection(m.gun.matrixWorld);
        }
        this.emergencyFx.muzzle(p.x, p.y, p.z, d.x, d.y, d.z);
        break;
      }
    }
  }

  /** Phone budget: a model of `kind` is gone; free the kinds no car uses (beyond a few recent ones). */
  private releaseKind(kind: string): void {
    if (!this.kindRefs) return;
    for (const k of this.kindRefs.remove(kind)) GameRenderer.freeKind(k);
  }

  private static freeKind(kind: string): void {
    releaseKindHD(kind);
    releaseLodKind(kind);
  }

  /**
   * Near cars (carNear.ts): nothing about it shows damage or is about to change shape (holes, dents,
   * burnt, rolled, a door open or about to open: the merged copy has its doors shut).
   */
  private nearUntouched(v: import('../vehicle/vehicle').VehicleState, m: VehicleModel & { burnt: boolean; crewOut?: boolean }): boolean {
    if (!v.alive || m.burnt || !pristine(v)) return false;
    const ud = m.body.userData;
    if ((ud.holes as unknown[] | undefined)?.length || ud.dents) return false;
    if (m.door?.shown || m.doorR?.shown || m.door?.open || m.doorR?.open) return false;
    if (this.doorOpenUntil.has(v.id * 2) || this.doorOpenUntil.has(v.id * 2 + 1)) return false;
    // the doors start to swing further down this frame: you getting in or out, a police crew
    const md = this.sim.mode;
    if (md.vehicleId === v.id && (md.mode === 'entering' || md.mode === 'exiting')) return false;
    const unit = this.sim.police.get(v.id);
    return !unit || unit.crewOut === !!m.crewOut;
  }

  /**
   * A parked car nobody has touched: not moving, no damage of any kind, doors shut. Its merged copy
   * (vehicleLod.ts) looks the same, so it can be used from much closer.
   */
  private untouchedParked(v: import('../vehicle/vehicle').VehicleState, m: VehicleModel & { burnt: boolean }): boolean {
    if (!this.sim.parked.has(v.id) || v.driver !== 'none' || !v.alive || m.burnt || v.alarm > 0) return false;
    if (v.vx !== 0 || v.vz !== 0 || v.tip !== 0 || v.flats !== 0 || v.glass !== 0) return false;
    const d = v.damage;
    if (d.front !== 0 || d.rear !== 0 || d.left !== 0 || d.right !== 0) return false;
    for (let i = 0; i < v.parts.length; i++) if (v.parts[i] !== 0) return false;
    const ud = m.body.userData;
    if ((ud.holes as unknown[] | undefined)?.length || ud.dents) return false;
    if (m.door?.open || m.doorR?.open) return false;
    return !this.doorOpenUntil.has(v.id * 2) && !this.doorOpenUntil.has(v.id * 2 + 1);
  }

  private npcRl: { reload?: number; reloadKind?: 'mag' | 'shell' | 'cyl' } = {};
  /** An armed NPC's reload (magazine.ts npcGunTick: reloadT counts down), as a pose (one shared object). */
  private npcReload(q: { id: number; alive: boolean; reloadT?: number; gun?: WeaponId }, shown: string): { reload?: number; reloadKind?: 'mag' | 'shell' | 'cyl' } {
    const o = this.npcRl;
    o.reload = o.reloadKind = undefined;
    if (!q.alive || !(q.reloadT && q.reloadT > 0)) return o;
    const gun = q.gun ?? 'pistol';
    const u = 1 - q.reloadT / npcReloadTime(q.id, gun);
    const cap = magCapacity(gun);
    const tube = gun === 'shotgun';
    o.reload = Math.max(0, Math.min(1, tube ? (u * cap) % 1 : u));
    // (the pose follows the gun drawn in their hand: weaponsHD.ts npcWeapon)
    o.reloadKind = tube ? 'shell' : shown === 'revolver' ? 'cyl' : 'mag';
    return o;
  }

  /**
   * Where blood lands: the surface the sim knows, lifted to what is drawn there: the terrain mesh's own
   * triangles outside (between its 4 m vertices it can sit a few cm above the analytic ground, and a
   * stain under it came and went with the view), the modelled floor indoors (Ultra's room floor
   * is 3 cm up, High/Low's flat floor 10 cm).
   */
  private readonly bloodGround = (x: number, z: number, y: number): number => {
    const city = this.sim.city;
    const s = city.surfaceAt(x, z, y);
    const bi = city.buildingAt(x, z);
    if (bi >= 0) {
      const b = city.buildings[bi];
      return Math.abs(s - b.base) < 0.05 ? b.base + (this.cityView.interiorStandIns ? 0.035 : 0.105) : s;
    }
    const g = gridHeight(this.cityView.terrain.grid, x, z);
    return Number.isFinite(g) && g > s && g - s < 0.4 ? g : s;
  };

  private sinkP: SinkPose = { pitch: 0, roll: 0, depth: 0, churn: 0, gone: false };
  /** Who is knocked off their feet or getting up (pose blend per person). */
  private knocks = new KnockTracker();
  /**
   * Where a hit on someone came from (the sim's pedHit has no source): the newest tracer ending at the
   * hit point (yours or an NPC's), a blast that just went off, or a car moving into them. Null: assume
   * it was you. Returns the direction of travel (not normalised). A car is only the source of a hit the
   * sim says a car did (`kind` 'car'): a round, a punch, a burn or debris that hit someone by a passing
   * car was read as a run-down and the body was thrown up and over a car that never touched it.
   */
  private hitSrc = [0, 0];
  /** Set by hitSource: the speed (m/s) of the car that did it, 0 if it wasn't a car. */
  private hitCar = 0;
  private hitSource(x: number, y: number, z: number, kind: string): number[] | null {
    const sim = this.sim;
    this.hitCar = 0;
    const tr = sim.tracers;
    for (let i = tr.length - 1; i >= 0; i--) {
      const t = tr[i];
      if (Math.abs(t.bx - x) + Math.abs(t.bz - z) < 1.2 && Math.abs(t.by - y) < 1.6) {
        this.hitSrc[0] = t.bx - t.ax;
        this.hitSrc[1] = t.bz - t.az;
        return this.hitSrc;
      }
    }
    for (const e of sim.explosions) {
      if (e.t > 0.1) continue;
      const d = Math.hypot(x - e.x, z - e.z);
      if (d < 14) {
        this.hitSrc[0] = d > 0.05 ? x - e.x : 1;
        this.hitSrc[1] = d > 0.05 ? z - e.z : 0;
        return this.hitSrc;
      }
    }
    if (kind !== 'car') return null;
    for (const v of sim.vehicles) {
      if (Math.abs(v.x - x) > 6 || Math.abs(v.z - z) > 6) continue;
      if (Math.hypot(v.vx, v.vz) > 3 && Math.hypot(v.x - x, v.z - z) < v.spec.length / 2 + 2) {
        this.hitSrc[0] = v.vx;
        this.hitSrc[1] = v.vz;
        this.hitCar = Math.hypot(v.vx, v.vz);
        return this.hitSrc;
      }
    }
    return null;
  }

  private seenRounds = new WeakSet<object>();
  private seenBlasts = new WeakSet<object>();
  /**
   * Rounds and blasts that reach a body already on the ground. The sim's rays and blasts skip the
   * dead, so the renderer finds them itself: a tracer passing through where a body lies (a round shot
   * into it) or a blast close by. Ultra shoves the ragdoll at the spot (a blast more), every quality
   * gets the twitch (people.ts) and a round leaves a wound and a little blood.
   */
  private corpseHits(): void {
    const sim = this.sim;
    const cam = this.camera.position;
    const hd = this.people instanceof PeopleRendererHD ? this.people : null;
    let rounds = 0, blasts = 0;
    for (const t of sim.tracers) if (!this.seenRounds.has(t)) {
      this.seenRounds.add(t);
      rounds++;
    }
    for (const e of sim.explosions) if (!this.seenBlasts.has(e)) {
      this.seenBlasts.add(e);
      blasts++;
    }
    if (!rounds && !blasts) return;
    for (const q of sim.peds) {
      if (q.alive || q.swimming) continue;
      if ((q.x - cam.x) ** 2 + (q.z - cam.z) ** 2 > 80 * 80) continue;
      const face = pedFace(q);
      if (rounds) for (let i = sim.tracers.length - rounds; i < sim.tracers.length; i++) {
        const t = sim.tracers[i];
        // the point of the round's path nearest the body (lying: within ~0.9 m of its middle, low down)
        const dx = t.bx - t.ax, dy = t.by - t.ay, dz = t.bz - t.az;
        const L2 = dx * dx + dy * dy + dz * dz || 1;
        const u = Math.max(0, Math.min(1, ((q.x - t.ax) * dx + (q.y + 0.2 - t.ay) * dy + (q.z - t.az) * dz) / L2));
        const px = t.ax + dx * u, py = t.ay + dy * u, pz = t.az + dz * u;
        if (py - q.y > 0.5 || Math.hypot(px - q.x, pz - q.z) > (hd ? 0.95 : 0.6)) continue;
        if (hd && !hd.noteCorpseHit(face, px, py, pz, dx, dy, dz, 1.6, 0.4)) continue;
        let ws = this.woundSets.get(q.id);
        if (!ws) this.woundSets.set(q.id, (ws = newWoundSet(q.id)));
        addWound(ws, 'torso', dx, dz, q.heading, 0, q.maxHealth ?? 100, this.elapsed);
        this.blood.hit(px, py, pz, dx, dz, 0.5);
      }
      if (blasts) for (let i = sim.explosions.length - blasts; i < sim.explosions.length; i++) {
        const e = sim.explosions[i];
        const d = Math.hypot(q.x - e.x, q.y - e.y, q.z - e.z);
        if (d > 9) continue;
        const k = 1 - d / 9;
        const ox = q.x - e.x, oz = q.z - e.z;
        hd?.noteCorpseHit(face, q.x, q.y + 0.2, q.z, ox, Math.max(0.6, d) * 0.8, oz, 2 + 7 * k, 2.5);
        let ws = this.woundSets.get(q.id);
        if (!ws) this.woundSets.set(q.id, (ws = newWoundSet(q.id)));
        ws.lastT = this.elapsed;
        const l = Math.hypot(ox, oz) || 1;
        ws.lastDX = ox / l;
        ws.lastDZ = oz / l;
        ws.lastPart = 'torso';
      }
    }
  }

  /** The player's hands-up pose, 0..1 (eased). */
  private handsUpT = 0;

  /** Car drivers and front passengers the detailed people rig draws this frame (filled by drawVehicles). */
  private seated: { g: THREE.Group; seat: number; drop: number; knee: number; shirt: number; pants: number; skin: number; face: number; hat: number | null }[] = [];
  private seatedN = 0;
  private drawSeated(pr: PeopleRendererHD): void {
    const d = this.riderDraw;
    for (let i = 0; i < this.seatedN; i++) {
      const r = this.seated[i];
      r.g.updateWorldMatrix(true, false);
      const e = r.g.matrixWorld.elements;
      d.x = e[12];
      d.y = e[13] - r.drop;
      d.z = e[14];
      d.heading = Math.atan2(e[8], e[10]);
      d.shirt = r.shirt;
      d.pants = r.pants;
      d.skin = r.skin;
      d.hat = r.hat;
      d.face = r.face;
      d.seat = r.seat;
      d.seatKnee = r.knee;
      d.seatHand = undefined;
      pr.add(d);
    }
    this.seatedN = 0;
  }
  private riderDraw: PersonDraw = { x: 0, y: 0, z: 0, heading: 0, phase: 0, speed: 0, pose: 'walk', shirt: 0, pants: 0, skin: 0, hat: null, gun: false, gunSize: 1, deadTime: 0 };
  /** Each cable car's riders (fixed by its id: worked out once). */
  private riderSets = new Map<number, Rider[]>();
  private riderPt = new THREE.Vector3();
  /** The cable car's gripman, conductor and riders (seatedPeople.ts), posed in the car's body frame. */
  private drawCableRiders(pr: PeopleRendererHD): void {
    const sim = this.sim;
    const p = sim.player;
    const d = this.riderDraw;
    for (const id of sim.cableCars.keys()) {
      const m = this.vehicles.get(id);
      if (!m || !m.root.visible) continue;
      m.body.updateWorldMatrix(true, false);
      const e = m.body.matrixWorld.elements;
      if (Math.abs(e[12] - p.x) > 160 || Math.abs(e[14] - p.z) > 160) continue;
      // the body's yaw (its pitch and roll are small: the people sit upright)
      const yaw = Math.atan2(e[8], e[10]);
      let list = this.riderSets.get(id);
      if (!list) this.riderSets.set(id, (list = cableCarRiders(id)));
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        const w = this.riderPt.set(r.x, r.y, r.z).applyMatrix4(m.body.matrixWorld);
        d.x = w.x;
        d.y = w.y;
        d.z = w.z;
        d.heading = yaw + r.heading;
        d.shirt = r.shirt;
        d.pants = r.pants;
        d.skin = r.skin;
        d.face = r.face;
        d.seat = r.seat;
        d.seatKnee = r.knee;
        d.seatHand = r.hand;
        d.hat = null;
        pr.add(d);
      }
    }
  }
  private orbitOut = { x: 0, z: 0, heading: 0 };
  private pedDraw: PersonDraw = { x: 0, y: 0, z: 0, heading: 0, phase: 0, speed: 0, pose: 'walk', shirt: 0, pants: 0, skin: 0, hat: null, gun: false, gunSize: 1, deadTime: 0 };
  private drawPeople(): void {
    const sim = this.sim;
    const pr = this.people;
    pr.begin();
    this.knocks.beginFrame();
    this.blood.beginPools();
    const p = sim.player;
    const w = WEAPONS[p.weapon];
    // The camera pulled in to the player's head (a wall, a small room): the model is left out so the view
    // isn't the back of their neck (cameraClear.ts bodyTooClose; never at the normal arm length).
    const onFoot = (sim.mode.mode === 'onFoot' || sim.mode.mode === 'entering' || (!!sim.death && !sim.playerVehicle)) && !sim.metro;
    {
      const pp = this.playerPose();
      this.footV.set(pp[0], pp[1], pp[2]);
      this.playerTooClose = onFoot && !sim.death && p.down <= 0 && bodyTooClose(this.camera.position, this.footV, this.playerTooClose);
      if (this.playerTooClose && pr instanceof PeopleRendererHD) pr.notePlayerOnly(pp[0], pp[1], pp[2], w.id !== 'fists', p.muzzleFlash);
    }
    if (onFoot && !this.playerTooClose) {
      let pose: Pose = 'walk';
      const kn = sim.death ? null : this.knocks.update(-1, p.down > 0, p.heading, p.vx, p.vz, this.frameDt);
      if (sim.death?.kind === 'flatlined' || p.down > 0) pose = 'dead';
      else if (sim.death?.kind === 'cuffed') pose = 'cower';
      else if (p.punchAnim > 0) pose = 'punch';
      else if (p.aimTimer > 0 && !w.melee) pose = 'aim';
      const pp = this.playerPose();
      // Hands up (sim.handsUp: surrendering, H on foot with no gun): eased in and out.
      const up = sim.handsUp && pose === 'walk' ? 1 : 0;
      this.handsUpT += (up - this.handsUpT) * (1 - Math.exp(-this.frameDt / 0.1));
      // On the club's VIP sofa (clubRun.ts): sat on it, facing the dance.
      const vip = sim.club.seated && sim.club.layout && pose === 'walk' ? sim.club.layout.vipSeat : null;
      pr.add({
        x: vip ? vip.x : pp[0], y: vip ? vip.y : pp[1], z: vip ? vip.z : pp[2], heading: vip ? vip.facing : kn ? kn.heading : pp[3], phase: p.walkPhase, speed: vip ? 0 : Math.hypot(p.vx, p.vz), pose,
        ...(vip ? { seat: 1, seatKnee: 1.45 } : null),
        shirt: outfitById(sim.outfit).shirt, pants: outfitById(sim.outfit).pants, skin: 0xe0ac69, hat: p.buffs.disguise > 0 ? 0x111111 : null,
        gun: w.id !== 'fists' && p.down <= 0, gunSize: w.id === 'bat' ? 1.6 : w.id === 'knife' ? 0.4 : w.zoom > 2 || w.mobility < 0.9 ? 2.2 : w.automatic ? 1.5 : 1, deadTime: 2,
        face: 424242, weapon: w.id, fire: p.muzzleFlash, aimPitch: this.aimPitch,
        health: p.health, mugged: up, handsUp: this.handsUpT, limp: Math.min(0.6, (p.limp ?? 0) * 1.5),
        reload: p.reload && p.down <= 0 ? Math.min(1, p.reload.t / p.reload.time) : undefined,
        reloadKind: p.reload ? (p.reload.tube ? 'shell' : p.reload.id === 'revolver' ? 'cyl' : 'mag') : undefined,
        act: sim.mode.mode === 'entering' ? (sim.mode.jacking ? 'jack' : 'enter') : p.vault ? 'vault' : undefined,
        actT: sim.mode.mode === 'entering' ? 1 - sim.mode.timer / (sim.mode.jacking ? JACK_DURATION : ENTER_DURATION) : p.vault ? p.vault.t / p.vault.dur : undefined,
        ...(kn ? { knock: kn.lie * kn.dir, kneel: kn.kneel, slideX: kn.slideX, slideZ: kn.slideZ, deadTime: 0 } : null),
      });
    }
    this.corpseHits();
    for (const q of sim.peds) {
      // A pool spreads slowly under a body that was shot: listed near or far (a pool dropped past the
      // draw box came back from nothing), its size from how long they've been dead.
      if (!q.alive) {
        const wq = this.woundSets.get(q.id);
        if (wq && wq.n > 0) this.blood.pool(q.id, q.x, this.bloodGround(q.x, q.z, q.y + 0.5), q.z, q.deadTime);
      }
      if (Math.abs(q.x - p.x) > 160 || Math.abs(q.z - p.z) > 160) continue;
      let pose: Pose = 'walk';
      const down = q.alive && (q.down ?? 0) > 0;
      // knocked off their feet: lying ('dead' with `knock` set = down but alive), then getting up
      const kq = q.alive ? this.knocks.update(q.id, down, q.heading, q.vx, q.vz, this.frameDt) : null;
      if (!q.alive || down) pose = 'dead';
      else if (q.mode === 'cower') pose = 'cower';
      else if (q.mode === 'call') pose = 'phone';
      else if (q.mode === 'watch') pose = 'watch';
      else if (q.mode === 'fight') pose = q.armed ? 'aim' : q.attackCd > 0.6 ? 'punch' : 'watch';
      else if (q.role === 'cop' && q.muzzle > 0) pose = 'aim';
      else if (q.role === 'cop' && sim.wanted.stars >= 2) pose = 'aim';
      const qp = this.pedPose(q);
      const ws = this.woundSets.get(q.id);
      // One reused record (no object per person per frame: that garbage set off the GC pauses that
      // showed as drawPeople spikes; the people renderers read it during add() and keep nothing).
      const d = this.pedDraw;
      const gun = npcWeapon(q.role, q.shirt, q.id, q.gang !== undefined);
      const rl = this.npcReload(q, gun);
      d.x = qp[0];
      d.y = qp[1];
      d.z = qp[2];
      d.heading = kq ? kq.heading : qp[3];
      d.phase = q.phase;
      d.speed = Math.hypot(q.vx, q.vz);
      d.pose = pose;
      d.shirt = q.shirt;
      d.pants = q.pants;
      d.skin = q.skin;
      d.hat = q.role === 'cop' ? 0x0b1640 : null;
      d.gun = !down && (q.role === 'cop' || (q.armed && q.mode === 'fight'));
      d.gunSize = 1;
      d.deadTime = kq ? 0 : q.deadTime;
      d.face = pedFace(q);
      d.weapon = gun;
      d.fire = q.muzzle;
      d.mode = q.mode;
      d.health = q.health;
      d.limp = q.limp;
      d.mugged = q.mugged;
      d.hurtLeg = q.hurtLeg;
      d.hurtArm = q.hurtArm;
      d.hurtTorso = q.hurtTorso;
      d.hurtHead = q.hurtHead;
      d.reload = rl.reload;
      d.reloadKind = rl.reloadKind;
      d.wounds = this.prefs.blood === 'off' ? undefined : ws;
      d.hitAge = ws ? this.elapsed - ws.lastT : undefined;
      d.knock = kq ? kq.lie * kq.dir : undefined;
      d.kneel = kq ? kq.kneel : undefined;
      d.slideX = kq ? kq.slideX : !q.alive ? q.vx : undefined;
      d.slideZ = kq ? kq.slideZ : !q.alive ? q.vz : undefined;
      // The club's people (clubRun.ts): dancing, sat on a stool or sofa, the dancers in clubwear.
      d.seat = undefined;
      d.seatKnee = undefined;
      d.dance = undefined;
      d.danceT = undefined;
      d.wear = undefined;
      const ca = q.alive && !down ? sim.club.actor(q.id) : undefined;
      if (ca) {
        // (the private dance in a plain two-piece swimsuit, PersonDraw.wear)
        if (ca.role === 'dancer') d.wear = ca.pose === POSE_PRIVATE ? 'bikini' : 'club';
        if (ca.calm && ca.arrived && pose === 'walk') {
          if (ca.pose === POSE_SEAT) {
            d.seat = 1;
            d.seatKnee = ca.knee;
            d.y = ca.spot.y;
          } else if (ca.pose >= POSE_POLE) {
            d.dance = ca.pose;
            d.danceT = Math.max(0, ca.t - (1 - this.alpha) / 60);
            d.speed = 0;
            if (ca.pose === POSE_POLE && ca.pole >= 0 && sim.club.layout) {
              const pole = sim.club.layout.poles[ca.pole];
              poleOrbit(d.danceT, pole.x, pole.z, this.orbitOut);
              d.x = this.orbitOut.x;
              d.z = this.orbitOut.z;
              d.heading = this.orbitOut.heading;
            } else d.heading += danceYaw(ca.pose, d.danceT);
          }
        }
      }
      pr.add(d);
    }
    if (pr instanceof PeopleRendererHD) {
      this.drawCableRiders(pr);
      this.drawSeated(pr);
    }
    pr.end();
    this.blood.update(this.frameDt, this.bloodGround);
    // forget the wounds of people who are gone
    if ((this.woundSweep += this.frameDt) > 5 && this.woundSets.size) {
      this.woundSweep = 0;
      const live = new Set<number>();
      for (const q of sim.peds) live.add(q.id);
      for (const id of this.woundSets.keys()) if (!live.has(id)) this.woundSets.delete(id);
    }
  }

  private roomBox = new Float32Array(ROOM_SLOTS * 4);
  private roomY = new Float32Array(ROOM_SLOTS * 2);
  private roomD = new Float32Array(ROOM_SLOTS);
  private roomAt = new THREE.Vector3(Infinity, 0, 0);
  /**
   * Ultra in the rain: tell the light pass which ground-floor rooms are nearest the camera, so their
   * floors get no wet-street reflections (ultra.ts setRooms). Redone after the camera moves 3 m.
   */
  private nearRooms(): void {
    const c = this.camera.position;
    if (c.distanceToSquared(this.roomAt) < 9) return;
    this.roomAt.copy(c);
    const D = this.roomD;
    let n = 0;
    for (const b of this.sim.city.buildings) {
      const dx = Math.max(b.box.minX - c.x, 0, c.x - b.box.maxX);
      const dz = Math.max(b.box.minZ - c.z, 0, c.z - b.box.maxZ);
      const d = dx * dx + dz * dz;
      if (d > 90 * 90) continue;
      if (n === ROOM_SLOTS && d >= D[n - 1]) continue;
      // insertion into the sorted list (nearest first)
      let i = n < ROOM_SLOTS ? n++ : n - 1;
      while (i > 0 && D[i - 1] > d) {
        D[i] = D[i - 1];
        this.roomBox.copyWithin(i * 4, (i - 1) * 4, i * 4);
        this.roomY.copyWithin(i * 2, (i - 1) * 2, i * 2);
        i--;
      }
      D[i] = d;
      this.roomBox[i * 4] = b.box.minX;
      this.roomBox[i * 4 + 1] = b.box.minZ;
      this.roomBox[i * 4 + 2] = b.box.maxX;
      this.roomBox[i * 4 + 3] = b.box.maxZ;
      this.roomY[i * 2] = b.base - 0.5;
      this.roomY[i * 2 + 1] = b.base + Math.min(b.height, CEILING) - 0.05;
    }
    this.cine?.setRooms(this.roomBox, this.roomY, n);
  }

  private heliBurnt = false;
  /** The helicopter's bounds (local, at rest), measured once for seating the wreck on the ground. */
  private heliFoot: THREE.Box3 | null = null;
  /** Charred copies of the helicopter's materials (same programs: clones), made at its first crash. */
  private heliChar = new Map<THREE.Material, THREE.Material>();
  private heliOrig = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();

  /** Swap the helicopter's paint for burnt copies (a wreck), or put it back (a new one is up). */
  private burnHeli(on: boolean): void {
    this.heliBurnt = on;
    const char = (m: THREE.Material): THREE.Material => {
      let c = this.heliChar.get(m);
      if (!c) {
        c = m.clone();
        const sm = c as THREE.MeshStandardMaterial;
        sm.color?.multiplyScalar(0.12).offsetHSL(0, -0.3, 0);
        if ('roughness' in sm) sm.roughness = 0.95;
        if ('metalness' in sm) sm.metalness = Math.min(sm.metalness, 0.2);
        sm.emissive?.setScalar(0);
        this.heliChar.set(m, c);
      }
      return c;
    };
    this.heli.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || mesh === this.heliRotor) return;
      if (on) {
        if (!this.heliOrig.has(mesh)) this.heliOrig.set(mesh, mesh.material);
        const orig = this.heliOrig.get(mesh)!;
        mesh.material = Array.isArray(orig) ? orig.map(char) : char(orig);
      } else {
        const orig = this.heliOrig.get(mesh);
        if (orig) mesh.material = orig;
      }
    });
  }

  private drawHeli(): void {
    const h = this.sim.heli;
    this.heli.visible = !!h;
    if (!h) return;
    // Shot down: nose-down and spinning as it falls (the sim's heading spins), then the wreck where
    // the sim put it (sim.heli.y: the roof or street it hit), settled on its belly with a list, the
    // rotor gone, the paint burnt; it burns and smoulders while it's there (effects.ts / fxHD.ts).
    const wreck = !h.alive && !!h.crashed;
    if (wreck !== this.heliBurnt) this.burnHeli(wreck);
    if (wreck && !this.heliFoot) {
      this.heli.position.set(0, 0, 0);
      this.heli.rotation.set(0, 0, 0);
      this.heli.updateMatrixWorld(true);
      this.heliFoot = new THREE.Box3().setFromObject(this.heli);
    }
    // (on its belly: the skids crushed under it)
    const sink = wreck ? Math.max(0, -this.heliFoot!.min.y * 0.92 - 0.35) : 0;
    this.heli.position.set(h.x, h.y + (wreck ? sink : 0), h.z);
    this.heli.rotation.set(h.alive ? 0.1 : wreck ? 0.12 : 0.45, h.heading, wreck ? 0.32 : 0);
    if (!wreck) this.heliRotor.rotation.y = h.rotor;
    this.heliRotor.visible = !wreck;
  }

  /** The one searchlight in the sky: the police helicopter's, else an army one's that is up. */
  private pickBeam(): void {
    const h = this.sim.heli;
    if (h && h.alive) return this.drawBeam(h, this.heli, this.ultra || this.highHD);
    const list = this.sim.milHelis;
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (m && m.alive && !m.parked) return this.drawBeam(m, this.milHeliViews[i]?.root ?? null, false);
    }
    this.drawBeam(null, null, false);
  }

  /**
   * The searchlight of the helicopter that has one on (the police one, else an army one up in the air):
   * the lamp's gimbal, the spot light's pool and the shaft (heliBeam.ts).
   */
  private drawBeam(h: Helicopter | null, body: THREE.Object3D | null, hd: boolean): void {
    const u = this.beamU;
    if (!h) {
      this.spot.intensity = 0;
      this.spotCone.visible = false;
      u.uBmOn.value = 0;
      this.beamGlare = 0;
      return;
    }
    const city = this.sim.city;
    // The lamp: under the nose of the detailed airframe (its gimbal), else under the belly.
    const lamp = this.beamLamp;
    if (body) {
      body.updateMatrixWorld();
      if (hd) lamp.set(-0.42, -0.9, 1.45);
      else lamp.set(0, -1.6, 0.4);
      body.localToWorld(lamp);
    } else lamp.set(h.x, h.y - 1.5, h.z);
    // The pool: on the roof the light is on, else the ground.
    const roof = city.roofAt(h.lightX, h.lightZ);
    const floorY = roof > -Infinity && roof < lamp.y - 2 ? roof : city.groundHeight(h.lightX, h.lightZ);
    const to = this.beamTo.set(h.lightX, floorY, h.lightZ);
    const len = Math.max(1, lamp.distanceTo(to));
    const tan = beamTan(HELI_LIGHT_RADIUS, len);
    const t = this.elapsed;
    const flick = beamFlicker(t);
    // Spot light: the cone's edge, soft over most of its width; brighter in thick air (it scatters
    // more of itself back off the haze as well), a slow breath as the airframe sways.
    this.spot.position.copy(lamp);
    this.spot.target.position.copy(to);
    this.spot.angle = Math.atan(tan);
    this.spot.penumbra = 0.7;
    this.spot.intensity = 2600 * flick * this.beamTune.pool;
    // The shaft.
    const ax = to.x - lamp.x, ay = to.y - lamp.y, az = to.z - lamp.z;
    const il = 1 / len;
    u.uBmOn.value = 1;
    u.uBmApex.value.copy(lamp);
    u.uBmAxis.value.set(ax * il, ay * il, az * il);
    u.uBmTan.value = tan;
    // (a little past the pool: a slanted beam's far edge reaches the ground further on; the floor ends it)
    u.uBmLen.value = len * 1.6;
    u.uBmFloor.value = this.ultra ? -1e4 : floorY - 0.2;
    u.uBmTime.value = t % 1000;
    const wx = this.sim.weather;
    u.uBmRain.value = wx.kind === 'rain' ? Math.min(1, wx.intensity) : 0;
    const c = h.seesPlayer ? BEAM_LOCKED : BEAM_COLOR;
    u.uBmColor.value.setRGB(c[0], c[1], c[2]);
    u.uBmGain.value = beamDensity(this.sky.night, wx.kind, wx.intensity) * flick * (this.ultra ? 0.1 : 0.12) * this.beamTune.shaft;
    // The lamp's glare: while it points at the camera and nothing hides it (a sight line from the sky).
    const cam = this.camera.position;
    const dx = cam.x - lamp.x, dy = cam.y - lamp.y, dz = cam.z - lamp.z;
    const dl = Math.hypot(dx, dy, dz) || 1;
    let glare = beamFacing((dx * ax + dy * ay + dz * az) * il / dl, tan);
    if (glare > 0 && !skyLineClear(city, lamp.x, lamp.y, lamp.z, cam.x, cam.y, cam.z)) glare = 0;
    this.beamGlare += (glare - this.beamGlare) * Math.min(1, this.frameDt * 8);
    u.uBmFlare.value = this.beamGlare * (0.35 + 0.65 * this.sky.night) * flick * (this.ultra ? 1 : 0.6) * this.beamTune.glare;
    // High / Low: the cone mesh covers the shaft (and is drawn from inside when the camera is in it).
    if (!this.ultra) {
      const m = this.spotCone;
      m.visible = true;
      const reach = len * 1.6;
      m.position.copy(lamp);
      m.scale.set(reach * tan, reach, reach * tan);
      m.quaternion.setFromUnitVectors(this.beamUp.set(0, -1, 0), this.beamDir.set(ax * il, ay * il, az * il));
      const inside = insideBeam(cam.x, cam.y, cam.z, lamp.x, lamp.y, lamp.z, ax * il, ay * il, az * il, tan * 0.995, reach) && cam.y > floorY - 0.2;
      const mt = m.material as THREE.ShaderMaterial;
      mt.uniforms.uBmInside.value = inside ? 1 : 0;
      mt.depthTest = !inside;
    }
  }

  /** Army helicopters: on the pad (rotor still) or flying; a wreck lies dark where it fell. */
  private drawMilHelis(): void {
    const list = this.sim.milHelis;
    while (this.milHeliViews.length < list.length) {
      const root = new THREE.Group();
      const olive = mat(0x4b5320, { metal: 0.3, rough: 0.6 });
      const body = new THREE.Mesh(SPHERE, olive);
      body.scale.set(1.6, 1.4, 2.6);
      root.add(body);
      const glass = new THREE.Mesh(SPHERE, mat(0x1c2620, { metal: 0.6, rough: 0.15 }));
      glass.scale.set(1.3, 1.0, 1.4);
      glass.position.set(0, 0.2, 1.4);
      root.add(glass);
      const tail = new THREE.Mesh(BOX, olive);
      tail.scale.set(0.35, 0.35, 5);
      tail.position.set(0, 0.3, -4);
      root.add(tail);
      const rotor = new THREE.Mesh(BOX, mat(0x111111));
      rotor.scale.set(11, 0.06, 0.4);
      rotor.position.y = 1.6;
      root.add(rotor);
      for (const s of [-1, 1]) {
        const skid = new THREE.Mesh(BOX, mat(0x111111));
        skid.scale.set(0.12, 0.12, 3.4);
        skid.position.set(s * 1.1, -1.5, 0);
        root.add(skid);
      }
      this.scene.add(root);
      this.milHeliViews.push({ root, rotor });
    }
    for (let i = 0; i < this.milHeliViews.length; i++) {
      const view = this.milHeliViews[i];
      const h = list[i];
      view.root.visible = !!h;
      if (!h) continue;
      const wreck = !h.alive && !!h.crashed;
      view.root.position.set(h.x, h.y - (wreck ? 0.9 : 0), h.z);
      view.root.rotation.set(h.alive && !h.parked ? 0.1 : wreck ? 0.12 : h.alive ? 0 : 0.45, h.heading, wreck ? 0.32 : 0);
      view.rotor.visible = !wreck;
      if (!h.parked) view.rotor.rotation.y = h.rotor;
    }
  }

  private drawPickups(): void {
    const seen = this.seenP;
    seen.clear();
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
    const scanner = hasItem(this.sim.player, 'scanner');
    const cams = this.sim.cameras;
    for (let i = 0; i < cams.length; i++) {
      const c = cams[i];
      const v = this.cams[i];
      // A 45 cm box on a wall indoors: not worth its draws past 80 m (the scanner cone shows further).
      const cp = this.camera.position;
      const dx = c.x - cp.x;
      const dz = c.z - cp.z;
      v.group.visible = (scanner && c.alive) || dx * dx + dz * dz < 80 * 80;
      v.led.visible = c.alive && Math.floor(this.elapsed * 2) % 2 === 0;
      v.cone.visible = scanner && c.alive;
      if (c.alive) {
        if (v.broke !== -1) {
          // (repaired: a new day, a reset)
          v.broke = -1;
          v.cable.visible = false;
          v.group.position.y = v.y;
          v.group.rotation.set(0.35, c.heading, 0, 'YXZ');
        }
        continue;
      }
      if (v.broke === -1) {
        // Just broken: a shower of sparks from the housing, then it drops and swings on its cable.
        v.broke = this.elapsed;
        if (dx * dx + dz * dz < 120 * 120) {
          const gfx = this.effects.ground;
          gfx.sparks(c.x, c.y, c.z, 0, 0, 22);
          gfx.spawn({ x: c.x, y: c.y, z: c.z, vy: 0.3, color: 0x77726c, life: 1.2, size: 0.25, grow: 1.5, a: 0.5, drag: 2 });
        }
      }
      const t = v.broke < 0 ? 30 : this.elapsed - v.broke;
      const swing = Math.exp(-t / 1.4) * Math.cos(t * 6.5);
      v.cable.visible = true;
      v.group.position.y = v.y - 0.16 * Math.min(1, t * 8);
      v.group.rotation.x = 1.25 + swing * 0.35;
      v.group.rotation.z = 0.55 + swing * 0.2;
    }
  }

  /** Project a world point to screen pixels (null if behind the camera). */
  project(x: number, y: number, z: number): { x: number; y: number } | null {
    const v = this.projV.set(x, y, z).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }

  get night(): number {
    return this.sky.night;
  }
}

/**
 * The city's big static meshes keep a copy of every vertex in JS memory after it's on the GPU
 * (hundreds of MB on Ultra). Nothing reads those arrays again (bounds are computed here first; the
 * game's collision is its own), so once a buffer is uploaded its array is swapped for an empty one.
 * Instance matrices and colours (knocked-over props move), dynamic buffers, interleaved data and
 * anything with `geometry.userData.keepArrays` are left alone. Returns the bytes that will be freed.
 */
/** Parts of 0.5 m and up cast into both cascades again (smaller ones stay near only). */
/** No lamp smashed (carLamps.ts puts them out one by one: a merged lamp copy can't show that). */
function lampsWhole(v: import('../vehicle/vehicle').VehicleState): boolean {
  for (let i = PART_INDEX.lightFL; i <= PART_INDEX.lightRR; i++) if (v.parts[i] !== 0) return false;
  return true;
}

/**
 * High: nothing about the car shows damage (applyDamage moves and squashes High's panels, which the
 * merged copy can't show): it may be drawn from its kind's merged copy.
 */
function pristine(v: import('../vehicle/vehicle').VehicleState): boolean {
  const d = v.damage;
  if (d.front !== 0 || d.rear !== 0 || d.left !== 0 || d.right !== 0 || v.glass !== 0 || v.flats !== 0 || v.tip !== 0) return false;
  for (let i = 0; i < v.parts.length; i++) if (v.parts[i] !== 0) return false;
  return true;
}

function bigCastersFar(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const s = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.castShadow) return;
    const g = mesh.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    mesh.getWorldScale(s);
    if ((g.boundingSphere?.radius ?? 9) * Math.max(s.x, s.y, s.z) >= 0.5) mesh.layers.set(0);
  });
}

/**
 * Car models build some geometry of their own (underglow pools, signs, decals, special bodies...).
 * three keeps every geometry it has drawn (GL buffers + a reference in its geometry/binding-state
 * tables) until dispose() is called, so a removed car that isn't disposed leaks all of it, and with
 * traffic despawning constantly that grew by thousands of geometries over a few minutes of driving.
 * A geometry only ever used by one model is that car's own and is disposed with it; shared ones (per-
 * kind templates, wheel and rim caches, LOD proxies, anything in the city) are kept. Disposing is
 * always safe for drawing (three re-uploads a disposed geometry if it is drawn again), except for
 * geometry whose CPU arrays were freed after upload (the city): that is marked `noDispose`.
 */
const geoModels = new WeakMap<THREE.BufferGeometry, number>();

function modelGeometries(root: THREE.Object3D): THREE.BufferGeometry[] {
  const set = new Set<THREE.BufferGeometry>();
  root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (g && (g as { isBufferGeometry?: boolean }).isBufferGeometry) set.add(g);
  });
  return [...set];
}

/** Count a new model's geometries; returns them for releaseModel. */
function claimModel(root: THREE.Object3D): THREE.BufferGeometry[] {
  const geos = modelGeometries(root);
  for (const g of geos) geoModels.set(g, (geoModels.get(g) ?? 0) + 1);
  return geos;
}

/** Dispose the geometry a removed car model never shared with any other model. */
function releaseModel(m: { geos?: THREE.BufferGeometry[]; occupants?: { shirt: THREE.Material }[]; body?: THREE.Object3D; underglow?: THREE.Mesh | null; near?: NearState }): void {
  // (a near car's own merged extras, carNear.ts; the shared merges stay)
  if (m.near) nearRelease(m.near);
  for (const g of m.geos ?? []) {
    if (geoModels.get(g) === 1 && !g.userData.noDispose) {
      geoModels.delete(g);
      g.dispose();
    }
  }
  m.geos = undefined;
  // The materials each model makes for itself (shirts, its dented paint copy, the underglow pool):
  // three keeps state for every material it has drawn until it is disposed, so these piled up with
  // traffic (about 2.5 per car built). Their programs stay alive (shared, and the precompile
  // stand-ins hold a reference), so disposing never makes the next car recompile.
  for (const o of m.occupants ?? []) o.shirt.dispose();
  const dents = m.body?.userData.dents as THREE.Material | undefined;
  if (dents) {
    dents.dispose();
    m.body!.userData.dents = undefined;
  }
  const ug = m.underglow?.material as THREE.Material | undefined;
  if (ug) ug.dispose();
}

function keepGeometries(root: THREE.Object3D): void {
  root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (g) g.userData.noDispose = true;
  });
}

/** Module-level (no closure): an interior chunk mesh has been drawn once (its buffers are on the GPU). */
function markDrawn(this: THREE.Object3D): void {
  this.userData.drawn = true;
}

/**
 * An interior chunk out of sight: hide the meshes three has drawn, keep the rest (never drawn: buffers not
 * uploaded) in the scene for now. Returns true if any was kept (the chunk stays visible, its drawn ones hidden).
 */
function keepUndrawn(chunk: THREE.Object3D): boolean {
  let kept = false;
  for (const ch of chunk.children) {
    if (!(ch as THREE.InstancedMesh).isInstancedMesh || ch.userData.drawn) continue;
    if (ch.onAfterRender !== markDrawn) ch.onAfterRender = markDrawn;
    kept = true;
  }
  if (!kept) return false;
  for (const ch of chunk.children) if (!(ch as THREE.InstancedMesh).isInstancedMesh || ch.userData.drawn) ch.visible = false;
  chunk.userData.hidKids = true;
  chunk.visible = true;
  return true;
}

/** Undo keepUndrawn: the chunk is in sight again (small parts get their own range test from the stream each frame). */
function showKids(chunk: THREE.Object3D): void {
  chunk.userData.hidKids = false;
  for (const ch of chunk.children) if (!ch.userData.small) ch.visible = true;
}

/**
 * A stand-in for `o` drawn under `parent` at height `below`: shares its geometry and material (never
 * culled, out of sight), with own (writable) copies of everything three writes per draw; the rest is
 * read from `o`. (Object3D defines id, position, modelViewMatrix... as read-only own properties: an
 * inherited read-only property can't be assigned, so they are defined on the copy.)
 */
function standIn(o: THREE.Object3D, parent: THREE.Object3D, below: number): THREE.Object3D {
  const p = Object.create(o) as THREE.Object3D;
  const own = (k: string, value: unknown) => Object.defineProperty(p, k, { value, writable: true, configurable: true, enumerable: true });
  own('id', -o.id - 1);
  own('parent', parent);
  own('children', []);
  own('visible', true);
  own('frustumCulled', false);
  own('_listeners', undefined);
  own('matrixAutoUpdate', false);
  own('matrixWorldAutoUpdate', false);
  own('matrix', new THREE.Matrix4());
  const mw = o.matrixWorld.clone();
  mw.elements[13] = below;
  own('matrixWorld', mw);
  own('modelViewMatrix', new THREE.Matrix4());
  own('normalMatrix', new THREE.Matrix3());
  own('onBeforeRender', THREE.Object3D.prototype.onBeforeRender);
  own('onBeforeShadow', THREE.Object3D.prototype.onBeforeShadow);
  own('onAfterRender', THREE.Object3D.prototype.onAfterRender);
  return p;
}

/** Upload callback that frees the JS copy. Module-level: a closure would keep its scope (and all it saw) alive. */
function dropArray(this: THREE.BufferAttribute): void {
  const Ctor = this.array.constructor as new (n: number) => THREE.TypedArray;
  (this as { array: THREE.TypedArray }).array = new Ctor(0);
}

function releaseStaticArrays(root: THREE.Object3D): number {
  const MIN = 128 * 1024;
  let bytes = 0;
  const done = new Set<THREE.BufferGeometry>();
  const release = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null | undefined, any = false) => {
    if (!attr || (attr as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return;
    const a = attr as THREE.BufferAttribute;
    if (a.usage !== THREE.StaticDrawUsage || (!any && a.array.byteLength < MIN)) return;
    bytes += a.array.byteLength;
    // `count` is kept (it's a field, not derived from the array), so draws still know their size.
    a.onUpload(dropArray);
  };
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh) return;
    const g = mesh.geometry;
    if (g) g.userData.noDispose = true;
    if ((mesh as THREE.InstancedMesh).isInstancedMesh && g && !g.morphAttributes.position) {
      const im = mesh as THREE.InstancedMesh;
      if (!im.boundingSphere) im.computeBoundingSphere();
      // Chunked static batches (cityMesh.ts BoxBatch.buildChunked: furniture, floors, facades, quay
      // walls...: ~15-20 MB of matrices and colours on Low / Phone) never change after the build: their
      // JS copies go once uploaded (each mesh has its own; the box geometry they share is handled below).
      if (im.userData.staticInstances) {
        if (!im.boundingBox) im.computeBoundingBox();
        im.instanceMatrix.setUsage(THREE.StaticDrawUsage);
        release(im.instanceMatrix, true);
        if (im.instanceColor) {
          im.instanceColor.setUsage(THREE.StaticDrawUsage);
          release(im.instanceColor, true);
        }
      }
    }
    if (!g || done.has(g) || g.userData.keepArrays || g.morphAttributes.position) return;
    done.add(g);
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingBox) g.computeBoundingBox();
    for (const name of Object.keys(g.attributes)) release(g.attributes[name]);
    release(g.index);
  });
  return bytes;
}

/**
 * The city never moves (knocked-over props move through instance matrices, not objects), but three
 * walks every object in it and recomposes its matrix on every render call. Compute the matrices
 * once, then skip the whole subtree in scene.updateMatrixWorld. Code that moves something inside it
 * later must set `group.matrixWorldNeedsUpdate = true` (the next frame refreshes the subtree).
 */
function freezeStatic(group: THREE.Object3D): void {
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    if (o !== group) o.matrixAutoUpdate = false;
  });
  const update = group.updateMatrixWorld.bind(group);
  group.updateMatrixWorld = (force?: boolean) => {
    if (!force && !group.matrixWorldNeedsUpdate) return;
    group.traverse((o) => o.updateMatrix());
    update(true);
  };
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
  } else if (kind === 'weapon') {
    // A dropped gun: a dark receiver and grip lying on the ground.
    const gun = mat(0x2b2f36);
    const body = new THREE.Mesh(BOX, gun);
    body.scale.set(0.12, 0.12, 0.55);
    const grip = new THREE.Mesh(BOX, gun);
    grip.scale.set(0.1, 0.22, 0.1);
    grip.position.set(0, -0.12, -0.12);
    grip.rotation.x = 0.3;
    g.add(body, grip);
    g.scale.setScalar(1.4);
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

/**
 * Bullet holes on the drawn body (carHoles.ts): each sim hole is cast onto the model's own surface (a
 * dark puncture in a chipped-paint ring, or in a frosted star in glass); with no surface there it
 * isn't drawn. Ultra's lofted bodies map the sim's height bands onto their own belt and roof first.
 *
 * Hole placements (surface ray casts) allowed per frame, across all cars. Placing is a ray cast into
 * the whole drawn body, and a 5-star shoot-out hits dozens of cars a second: re-casting every hole on
 * a car each time it took one more (48 kept) cost ~150 ms a frame. Holes are placed one by one, only
 * new or moved ones, a few a frame, and only on cars near the camera (3 cm holes don't show past that).
 */
const HOLE_PLACE_BUDGET = 6;
/** ...and at most this much time (ms): one cast into a lofted Ultra body can take a few ms. */
const HOLE_PLACE_MS = 1.5;
const HOLE_PLACE_RANGE = 70;
let holePlaceLeft = HOLE_PLACE_BUDGET;
let holePlaceUntil = 0;

function addBulletHoles(m: VehicleModel, v: import('../vehicle/vehicle').VehicleState, camD: number): void {
  const shown: THREE.Mesh[] = (m.body.userData.holes ??= []);
  const map: Map<object, THREE.Mesh> = (m.body.userData.holeMap ??= new Map());
  const stale: Set<THREE.Mesh> = (m.body.userData.holeStale ??= new Set());
  const miss: Set<object> = (m.body.userData.holeMiss ??= new Set());
  // The sim only pushes new holes and shifts the oldest off, so same count + same first and last =
  // same holes. Nothing new, nothing gone, nothing to re-cast after a dent: the usual case, no work.
  const n = v.holes.length;
  if (n === 0 && map.size === 0) return;
  const first = n ? v.holes[0] : null;
  const lastH = n ? v.holes[n - 1] : null;
  const firstKnown = first !== null && (map.has(first) || miss.has(first));
  if (stale.size === 0 && map.size + miss.size === n && (n === 0 || (firstKnown && (map.has(lastH!) || miss.has(lastH!))))) return;
  // Far off (3 cm holes don't show) or out of budget this frame: leave it for later.
  if (camD > HOLE_PLACE_RANGE || holePlaceLeft <= 0) return;
  // Drop holes the sim no longer keeps (oldest shifted off).
  if (map.size + miss.size > n || (n && !firstKnown)) {
    const keep = new Set<object>(v.holes);
    for (const [h, mesh] of map) {
      if (keep.has(h)) continue;
      mesh.parent?.remove(mesh);
      map.delete(h);
      stale.delete(mesh);
    }
    for (const h of miss) if (!keep.has(h)) miss.delete(h);
  }
  const sp = v.spec;
  const targets: THREE.Mesh[] = (m.body.userData.holeTargets ??= holeTargets(m.body));
  for (const h of v.holes) {
    if (holePlaceLeft <= 0 || performance.now() > holePlaceUntil) {
      holePlaceLeft = 0;
      break;
    }
    let hole = map.get(h);
    if (hole && !stale.has(hole)) continue;
    if (!hole && miss.has(h)) continue;
    holePlaceLeft--;
    const fresh = !hole;
    if (!hole) {
      hole = new THREE.Mesh(BOX, HOLE_BODY);
      hole.userData.hole = true;
      m.body.add(hole);
    }
    stale.delete(hole);
    const ok = m.placeHole ? m.placeHole(hole, h, targets) : placeHoleOnSurface(m.body, targets, hole, h.side, h.x, h.y, h.z, sp.width, sp.length, sp.height);
    if (!ok) {
      m.body.remove(hole);
      map.delete(h);
      miss.add(h);
      continue;
    }
    if (fresh) map.set(h, hole);
    hole.userData.base = { p: hole.position.clone(), s: hole.scale.clone(), m: hole.material, hole: true };
  }
  rebuildShown(shown, map);
}

/** userData.holes (read by doorRig / vehicleLod) mirrors the placed holes, oldest first. */
function rebuildShown(shown: THREE.Mesh[], map: Map<object, THREE.Mesh>): void {
  if (shown.length === map.size) {
    let i = 0;
    let same = true;
    for (const mesh of map.values()) if (shown[i++] !== mesh) (same = false);
    if (same) return;
  }
  shown.length = 0;
  for (const mesh of map.values()) shown.push(mesh);
}

function applyDamage(m: VehicleModel, v: import('../vehicle/vehicle').VehicleState, camD: number): void {
  const d = v.damage;
  let lamps = 0;
  for (let i = 14; i < 18; i++) if (v.parts[i] >= 0.4) lamps |= 1 << i;
  const key = `${d.front.toFixed(2)}|${d.rear.toFixed(2)}|${d.left.toFixed(2)}|${d.right.toFixed(2)}|${v.glass}|${lamps}`;
  if (m.body.userData.dmgKey === key) {
    addBulletHoles(m, v, camD);
    return;
  }
  m.body.userData.dmgKey = key;
  // the panels move: the holes are cast onto them again (a few a frame, see HOLE_PLACE_BUDGET)
  const map = m.body.userData.holeMap as Map<object, THREE.Mesh> | undefined;
  if (map?.size) {
    const stale: Set<THREE.Mesh> = (m.body.userData.holeStale ??= new Set());
    for (const mesh of map.values()) stale.add(mesh);
  }
  (m.body.userData.holeMiss as Set<object> | undefined)?.clear();
  const halfL = v.spec.length / 2;
  const halfW = v.spec.width / 2;
  for (const child of m.body.children) {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData.hole) continue;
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
    // Each lamp breaks on its own (parts.ts): no light from a smashed one.
    if (isLight && (front || rear) && lampBroken(v, base.p.x, base.p.z)) mesh.material = LIGHT_DEAD;
    else if (base.m === GLASS_MAT && (Math.max(d.front, d.rear, d.left, d.right) > 0.5 || (v.glass & glassSide(base.p, halfL, halfW)) !== 0)) mesh.material = m.cracked ?? CRACKED;
    else if (!m.brake.includes(mesh)) mesh.material = base.m;
  }
  addBulletHoles(m, v, camD);
}

/** A stand-in root for renderer.compile(): exactly these objects (compile walks its root with traverse). */
/** What decides which program an object gets: its materials, its type and its geometry's attributes. */
/** Vehicle bodies whose far copies are not drawn instanced (no instanced programs compiled for them). */
/** Stand-ins for the effect sprites (smoke, fire): the same programs, toned and not. */
function effectSprites(): THREE.Sprite[] {
  const dot = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  dot.needsUpdate = true;
  return [true, false].map((tm) => new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, transparent: true, depthWrite: false, toneMapped: tm })));
}

const UNBATCHED_BODIES = new Set<string | undefined>(['boat', 'tank', 'cablecar']);

/** A car model's root (High: 'car'; Ultra: 'car0'..'car2' by level). */
const CAR_ROOT = /^car[012]?$/;

function programKey(o: THREE.Object3D): string {
  return objectProgramKey(o as unknown as ProgramObjectLike);
}

function objectList(list: THREE.Object3D[]): THREE.Object3D {
  return {
    traverse: (cb: (o: THREE.Object3D) => void) => {
      for (const o of list) cb(o);
    },
    traverseVisible: () => {},
  } as unknown as THREE.Object3D;
}

/** A short name for a compile batch's breadcrumb: its first material (name or type) and object. */
function batchName(batch: THREE.Object3D[]): string {
  const o = batch[0] as THREE.Mesh | undefined;
  if (!o) return '';
  const m = Array.isArray(o.material) ? o.material[0] : o.material;
  return `${m?.name || m?.type || '?'} on ${o.name || o.type}`;
}
