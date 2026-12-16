/**
 * Memory budgets for the Ultra renderer (render-only: the simulation is the same on every setting).
 *
 * Desktop Ultra keeps everything resident: every vehicle kind's detailed model and its merged far copy
 * are built behind the loading screen and stay on the GPU, two 4096 shadow cascades, 4096 / 3072
 * ground canvases, 24 dropped interior chunks kept as arrays. That is ~1.5 GB of GPU memory and a JS
 * heap that peaks well past 1 GB while loading, which is fine on a desktop GPU and fatal on a phone:
 * iOS kills a tab (and WebKit counts GPU memory in the tab's process) somewhere far below that.
 *
 * "Ultra (phone)" is High's geometry with Ultra's lighting: the city, cars and people High builds, drawn
 * through the full Ultra chain (physical sky, reflection map, two shadow cascades a size down, GTAO,
 * SSGI, TAA, bloom, grade, film; no MSAA, TAA antialiases). Even trimmed (models streamed per kind,
 * fewer interior chunks), the Ultra-only city, detailed cars and detailed people came to ~1.1-1.4 GB
 * and iOS still killed the tab while warming up; this way it is ~0.5 GB at the load peak and in play.
 * The scene goes to the GPU in stages before the warm-up frame (`uploadStageMB`). The streaming knobs
 * stay for budgets that keep the detailed cars. No Three.js here, so the table is tested in Node.
 */
export interface RenderBudget {
  readonly name: 'desktop' | 'phone' | 'high';
  /** Samples of the multisampled HDR scene target (0: a plain target, TAA antialiases). */
  readonly msaa: number;
  /**
   * Phones: build the post chain one pass at a time behind the loading screen (each pass's targets
   * created, its programs compiled and drawn once, a frame between, a breadcrumb before each) and use
   * formats that are safe on WebKit / Metal (no 32-bit float colour target).
   */
  readonly progressivePost: boolean;
  readonly safeFormats: boolean;
  /** Size of each sun shadow cascade (two side by side). */
  readonly shadowMap: number;
  /** The ground's surface mask and painted colour canvases (px square). */
  readonly groundMask: number;
  readonly groundPaint: number;
  /** Cars past this are not drawn (and their models not built). */
  readonly carDraw: number;
  /** Interiors: chunks built within / dropped past (m), and dropped chunks kept as arrays. */
  readonly interiorBuildR: number;
  readonly interiorDropR: number;
  readonly interiorKeep: number;
  /**
   * Vehicle models: false = every kind is built (with its far-detail copy) behind the loading screen
   * and stays; true = built when needed, released when no car of the kind is left.
   */
  readonly streamVehicles: boolean;
  /** Kinds with no car left that stay cached anyway (the most recently used), when streaming. */
  readonly idleKinds: number;
  /** Free a canvas's pixels once its texture is on the GPU (nothing draws into them again). */
  readonly freeCanvases: boolean;
  /**
   * The Ultra-only city (facade relief and building detail, street dressing, modelled interiors, HD
   * terrain paint, water and quay shaders). false = the city High builds, lit and post-processed by
   * the Ultra chain ("High geometry, Ultra lighting").
   */
  readonly cityHD: boolean;
  /** Detailed people (jointed rig) and detailed car models; false = High's. */
  readonly peopleHD: boolean;
  readonly carsHD: boolean;
  /**
   * Behind the loading screen, hand the scene's geometry to the GPU in stages of about this many MB
   * (one off-screen draw each, a pause between for the garbage collector to take the JS copies the
   * uploads free) before the warm-up frame, so the warm-up isn't one all-at-once spike. 0 = off (the
   * warm-up frame and play upload as things come into view).
   */
  readonly uploadStageMB: number;
}

export const DESKTOP_ULTRA: RenderBudget = {
  name: 'desktop',
  msaa: 4,
  progressivePost: false,
  safeFormats: false,
  shadowMap: 4096,
  groundMask: 4096,
  groundPaint: 3072,
  carDraw: 700,
  interiorBuildR: 170,
  interiorDropR: 240,
  interiorKeep: 24,
  streamVehicles: false,
  idleKinds: Infinity,
  freeCanvases: false,
  cityHD: true,
  peopleHD: true,
  carsHD: true,
  uploadStageMB: 0,
};

/** Ultra on a phone or tablet: a conservative iOS budget (under ~700 MB of JS heap + GPU + canvases, load included). */
export const PHONE_ULTRA: RenderBudget = {
  name: 'phone',
  // No MSAA on phones. A multisampled half-float colour renderbuffer plus a multisampled depth buffer
  // resolved (blitFramebuffer) into a depth texture is the most unusual thing the chain asks of
  // WebKit's Metal backend, costs ~25 MB at 1.75x, and TAA (always on) already smooths edges.
  msaa: 0,
  progressivePost: true,
  safeFormats: true,
  shadowMap: 2048,
  groundMask: 2048,
  groundPaint: 2048,
  carDraw: 320,
  interiorBuildR: 140,
  interiorDropR: 200,
  interiorKeep: 4,
  streamVehicles: true,
  idleKinds: 3,
  freeCanvases: true,
  cityHD: false,
  peopleHD: false,
  carsHD: false,
  uploadStageMB: 24,
};

/**
 * Desktop High (presetLook.ts): Ultra's detailed city, cars and people for a mid-range GPU, drawn
 * straight to the canvas with no post chain. Smaller than desktop Ultra on every knob: one 2048 sun
 * map (no cascades), 2048 ground canvases, a shorter car view, interiors built nearer and fewer kept.
 * (msaa / progressivePost / safeFormats belong to Ultra's chain and are unused here.)
 */
export const DESKTOP_HIGH: RenderBudget = {
  name: 'high',
  msaa: 0,
  progressivePost: false,
  safeFormats: false,
  shadowMap: 2048,
  groundMask: 2048,
  groundPaint: 2048,
  carDraw: 420,
  interiorBuildR: 120,
  interiorDropR: 170,
  interiorKeep: 8,
  streamVehicles: false,
  idleKinds: Infinity,
  freeCanvases: false,
  cityHD: true,
  peopleHD: true,
  carsHD: true,
  uploadStageMB: 0,
};

/** The Ultra budget for this device: touch devices get the phone budget. */
export function ultraBudget(touch: boolean): RenderBudget {
  return touch ? PHONE_ULTRA : DESKTOP_ULTRA;
}

/**
 * Which cached vehicle kinds to release: kinds with no live model, beyond the `keep` most recently
 * used. `idle` is in order of when each kind's last car went (oldest first); returns the kinds to drop
 * and leaves the rest in `idle`.
 */
export function kindsToRelease(idle: string[], keep: number): string[] {
  if (idle.length <= keep) return [];
  return idle.splice(0, idle.length - keep);
}

/**
 * Counts live car models per kind, and keeps the order kinds fell idle in. The renderer reports each
 * model built and released; the kinds it gets back are the ones to free.
 */
export class KindRefs {
  private live = new Map<string, number>();
  private idle: string[] = [];
  constructor(private readonly keep: number) {}

  /** A model of `kind` was built. */
  add(kind: string): void {
    this.live.set(kind, (this.live.get(kind) ?? 0) + 1);
    const i = this.idle.indexOf(kind);
    if (i >= 0) this.idle.splice(i, 1);
  }

  /** A model of `kind` was released; returns the kinds to free now (none while it's still in use). */
  remove(kind: string): string[] {
    const n = (this.live.get(kind) ?? 0) - 1;
    if (n > 0) {
      this.live.set(kind, n);
      return [];
    }
    this.live.delete(kind);
    if (!this.idle.includes(kind)) this.idle.push(kind);
    return kindsToRelease(this.idle, this.keep);
  }

  /** Kinds cached with no live model, e.g. after the loading screen; returns those beyond `keep` too. */
  noteIdle(kinds: Iterable<string>, keep = this.keep): string[] {
    for (const k of kinds) if (!this.live.has(k) && !this.idle.includes(k)) this.idle.push(k);
    return kindsToRelease(this.idle, keep);
  }

  liveCount(kind: string): number {
    return this.live.get(kind) ?? 0;
  }

  get idleKinds(): readonly string[] {
    return this.idle;
  }
}

/**
 * Ultra's sun shadow map size for the Shadows setting. Low halves it (at most 2048); High is the full
 * 4096 on desktop but never more than the budget on a phone: two 4096 cascades are 256 MB, a quarter
 * of what iOS gives a tab, and the High setting used to force them there. A software GPU gets 1536.
 */
export function ultraShadowSize(b: RenderBudget, setting: 'auto' | 'off' | 'low' | 'high', soft: boolean): number {
  const size = soft ? Math.min(1536, b.shadowMap) : b.shadowMap;
  if (setting === 'low') return Math.min(2048, size);
  if (setting === 'high' && !soft) return b.name === 'phone' ? b.shadowMap : 4096;
  return size;
}

/**
 * The fixed GPU allocations a budget implies at a canvas size (MB): the sun's two shadow cascades
 * (depth + the colour attachment three gives the shadow target), the two ground canvases (mipmapped
 * RGBA8) and the post chain's full-size half-float targets (the multisampled scene target and its
 * depth, the composer's two buffers, normals, GTAO, light, TAA history x2) plus SSGI at half size.
 * An estimate for tests and the debug screen: geometry and the streamed models come on top.
 */
export function fixedGpuMB(b: RenderBudget, cssW: number, cssH: number, pixelRatio: number): number {
  const MB = 1048576;
  const shadow = 2 * b.shadowMap * b.shadowMap * (4 + 4);
  const ground = (b.groundMask ** 2 + b.groundPaint ** 2) * 4 * (4 / 3);
  const px = Math.floor(cssW * pixelRatio) * Math.floor(cssH * pixelRatio);
  const scene = b.msaa > 0 ? px * b.msaa * (8 + 4) + px * 4 : px * (8 + 4);
  const chain = px * 8 * 7 + (px / 4) * 8 * 5;
  return (shadow + ground + scene + chain) / MB;
}

/**
 * Split uploads into stages of at most `stageBytes` each (in the given order; one item bigger than a
 * stage gets a stage of its own). Returns the item indices of each stage.
 */
export function uploadStages(sizes: readonly number[], stageBytes: number): number[][] {
  const out: number[][] = [];
  let cur: number[] = [];
  let sum = 0;
  sizes.forEach((b, i) => {
    if (cur.length && sum + b > stageBytes) {
      out.push(cur);
      cur = [];
      sum = 0;
    }
    cur.push(i);
    sum += b;
  });
  if (cur.length) out.push(cur);
  return out;
}
