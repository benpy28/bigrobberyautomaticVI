/**
 * Memory budgets for the Ultra renderer (render-only: the simulation is the same on every setting).
 *
 * Desktop Ultra keeps everything resident: every vehicle kind's detailed model and its merged far copy
 * are built behind the loading screen and stay on the GPU, two 4096 shadow cascades, 4096 / 3072
 * ground canvases, 24 dropped interior chunks kept as arrays. That is ~1.5 GB of GPU memory and a JS
 * heap that peaks well past 1 GB while loading, which is fine on a desktop GPU and fatal on a phone:
 * iOS kills a tab (and WebKit counts GPU memory in the tab's process) somewhere far below that.
 *
 * "Ultra (phone)" keeps the look (the same shaders, GTAO, SSGI, TAA, bloom, grade, HD people and cars)
 * but only keeps what is in use: vehicle models are built per kind when a car of that kind appears and
 * released again when none is left, the shader precompile builds one kind at a time, the shadow map
 * and ground canvases are a size down, the scene target uses 2x MSAA (TAA does the rest), and fewer
 * interior chunks are kept. No Three.js here, so the table is tested in Node.
 */
export interface RenderBudget {
  readonly name: 'desktop' | 'phone';
  /** Samples of the multisampled HDR scene target. */
  readonly msaa: number;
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
}

export const DESKTOP_ULTRA: RenderBudget = {
  name: 'desktop',
  msaa: 4,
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
};

/** Ultra on a phone or tablet: a conservative iOS budget (~600 MB for JS heap + GPU, load included). */
export const PHONE_ULTRA: RenderBudget = {
  name: 'phone',
  msaa: 2,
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
  const scene = px * b.msaa * (8 + 4) + px * 4;
  const chain = px * 8 * 7 + (px / 4) * 8 * 5;
  return (shadow + ground + scene + chain) / MB;
}
