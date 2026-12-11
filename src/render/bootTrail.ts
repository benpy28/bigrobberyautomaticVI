/**
 * Boot breadcrumbs: where did the last start get to before the page died?
 *
 * iOS kills a tab (or its GPU process) with no error, no event and no console we can read from the
 * phone. So every step of startup (renderer, city, each shader batch, each post pass's first draw,
 * the reflection-map bake, the staged uploads, the warm-up frame, the first seconds of play) writes
 * a crumb to localStorage *synchronously* before it runs: stage, step i/n, a detail (material, pass,
 * vehicle kind), JS heap where the browser tells us, and our own tally of GPU allocations. A kill
 * leaves the crumb of the step it died in as the last one. localStorage writes are handed to WebKit's
 * storage process as they happen, so they outlive the web-content process.
 *
 * When the crash guard fires (mobilePreset.ts `bootGuard`, every preset), the last crumb is shown on the
 * start screen in one line, the whole trail is kept (`game.bootTrail`, F3), and if an Ultra start stopped
 * inside a post pass that can be left out, that pass is switched off for the next Ultra attempt on
 * this device (`crashSkip`, persisted). The trail starts before the simulation builds the city.
 *
 * Pure apart from the `Storage` it is given (tests pass a fake). No Three.js.
 */

export const TRAIL_KEY = 'bra6-boot-trail';
/** The trail of the start that crashed (kept until the next crash). */
export const CRASH_KEY = 'bra6-boot-crash';
/** Ultra passes switched off on this device after a crash inside them. */
export const SKIP_KEY = 'bra6-ultra-skip';

/** Startup stages in order (labels are what the start-screen line says). */
export const BOOT_STAGES = {
  start: 'start',
  sim: 'city (simulation)',
  gl: 'graphics context',
  world: 'building',
  pmrem: 'reflection map',
  post: 'post chain',
  compile: 'shaders',
  upload: 'upload',
  warm: 'warm-up frame',
  frames: 'first frames',
  settle: 'settling (interiors, lighting)',
  play: 'play',
  ok: 'running',
} as const;
export type BootStage = keyof typeof BOOT_STAGES;

/** Ultra's post passes in chain order (ultra.ts), plus the reflection-map bake. */
export const PASS_LABEL = {
  scene: 'HDR scene target',
  normals: 'normals pass',
  gtao: 'GTAO pass',
  meter: 'exposure meter',
  gi: 'SSGI pass',
  light: 'light pass',
  taa: 'TAA pass',
  film: 'film pass',
  bloom: 'bloom pass',
  camera: 'camera pass',
  pmrem: 'reflection map',
} as const;
export type PassId = keyof typeof PASS_LABEL;
export const POST_PASSES: readonly PassId[] = ['scene', 'normals', 'gtao', 'meter', 'gi', 'light', 'taa', 'film', 'bloom', 'camera'];
/**
 * Passes Ultra can run without (the look degrades, nothing breaks): AO, bounce light, TAA (no jitter
 * then), film, bloom, the reflection map. The scene target, normals, exposure, light and camera passes
 * carry the image itself.
 */
export const SKIPPABLE: readonly PassId[] = ['gtao', 'gi', 'taa', 'film', 'bloom', 'pmrem'];

export interface Crumb {
  /** ms since the trail started. */
  t: number;
  stage: BootStage;
  /** [i, n] within the stage. */
  step?: [number, number];
  detail?: string;
  pass?: PassId;
  /** JS heap (MB), where the browser reports it (not Safari). */
  heap?: number;
  /** Our tally of GPU allocations (MB): buffers, textures, renderbuffers (gpuTally.ts). */
  gpu?: number;
}

export interface Trail {
  preset: string;
  /** Wall-clock start (ms). */
  at: number;
  crumbs: Crumb[];
}

/** Crumbs kept per trail: the first few (context, caps) and the latest. */
export const TRAIL_MAX = 80;
const HEAD = 6;

export function addCrumb(trail: Trail, c: Crumb): void {
  trail.crumbs.push(c);
  if (trail.crumbs.length > TRAIL_MAX) trail.crumbs.splice(HEAD, trail.crumbs.length - TRAIL_MAX);
}

/** One short line: "warm-up frame", "post chain 5/10, SSGI pass", "shaders 40%, ground". */
export function crumbText(c: Crumb): string {
  let s = BOOT_STAGES[c.stage] ?? c.stage;
  if (c.step) s += ` ${c.step[0]}/${c.step[1]}`;
  const d = c.pass ? PASS_LABEL[c.pass] : c.detail;
  if (d) s += `, ${d}`;
  return s;
}

/** Where a start stopped, with the memory numbers: "upload 1/1, textures (GPU ~59 MB, JS 180 MB)". */
export function stoppedAt(c: Crumb | null | undefined): string {
  if (!c) return '';
  let s = crumbText(c);
  if (c.gpu !== undefined || c.heap !== undefined) {
    const m: string[] = [];
    if (c.gpu !== undefined) m.push(`GPU ~${Math.round(c.gpu)} MB`);
    if (c.heap !== undefined) m.push(`JS ${Math.round(c.heap)} MB`);
    s += ` (${m.join(', ')})`;
  }
  return s;
}

/** The start-screen line after a crash. */
export function stoppedAtLine(c: Crumb | null | undefined, skipped: PassId | null): string {
  if (!c) return '';
  return `Stopped at: ${stoppedAt(c)}${skipped ? '; next Ultra skips it.' : '.'}`;
}

/** The pass to switch off after a crash whose last crumb was `last` (null: not one we can leave out). */
export function crashSkip(last: Crumb | null | undefined, skips: readonly PassId[]): PassId | null {
  const p = last?.pass ?? (last?.stage === 'pmrem' ? 'pmrem' : undefined);
  if (!p || !SKIPPABLE.includes(p) || skips.includes(p)) return null;
  return p;
}

export function parseTrail(raw: string | null): Trail | null {
  if (!raw) return null;
  try {
    const t = JSON.parse(raw) as Trail;
    return t && Array.isArray(t.crumbs) ? t : null;
  } catch {
    return null;
  }
}

export function parseSkips(raw: string | null): PassId[] {
  if (!raw) return [];
  try {
    const a = JSON.parse(raw) as unknown;
    return Array.isArray(a) ? (a.filter((p) => typeof p === 'string' && p in PASS_LABEL) as PassId[]) : [];
  } catch {
    return [];
  }
}

/** The whole trail as text (console / F3). */
export function trailText(t: Trail | null): string {
  if (!t) return '(none)';
  const lines = [`${t.preset} start ${new Date(t.at).toISOString()}`];
  for (const c of t.crumbs) {
    const m = [c.gpu !== undefined ? `gpu ${c.gpu.toFixed(0)}` : '', c.heap !== undefined ? `js ${c.heap.toFixed(0)}` : ''].filter(Boolean).join(' ');
    lines.push(`${(c.t / 1000).toFixed(1).padStart(6)}s ${crumbText(c)}${m ? `  [${m} MB]` : ''}`);
  }
  return lines.join('\n');
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * The live trail of this start. `mark()` writes it straight away (that is the point: the write has to
 * be out before the step that may kill the page). `gauge` adds memory numbers to each crumb.
 */
export class BootTrail {
  readonly trail: Trail;
  /** The previous start's trail (whatever happened to it). */
  readonly previous: Trail | null;
  /** The trail of the last start the crash guard caught (kept until the next one). */
  crash: Trail | null;
  skips: PassId[];
  gauge: (() => { heap?: number; gpu?: number }) | null = null;
  private t0: number;
  private finished = false;

  constructor(private readonly store: Store | null, preset: string, private readonly now: () => number = () => Date.now()) {
    this.t0 = now();
    this.previous = parseTrail(this.read(TRAIL_KEY));
    this.crash = parseTrail(this.read(CRASH_KEY));
    this.skips = parseSkips(this.read(SKIP_KEY));
    this.trail = { preset, at: this.t0, crumbs: [] };
  }

  private read(k: string): string | null {
    try {
      return this.store?.getItem(k) ?? null;
    } catch {
      return null;
    }
  }

  private write(k: string, v: string | null): void {
    try {
      if (v === null) this.store?.removeItem(k);
      else this.store?.setItem(k, v);
    } catch {
      /* storage full or blocked: no crumbs */
    }
  }

  /**
   * The crash guard fired: keep the previous trail as the crash trail and, if an Ultra start stopped
   * inside a pass that can go, switch that pass off for the next Ultra start. Returns the start-screen line.
   */
  noteCrash(): { line: string; skipped: PassId | null; last: Crumb | null } {
    const prev = this.previous;
    const last = prev?.crumbs[prev.crumbs.length - 1] ?? null;
    // (only an Ultra start has post passes to leave out)
    const skipped = prev?.preset === 'ultra' ? crashSkip(last, this.skips) : null;
    if (skipped) {
      this.skips = [...this.skips, skipped];
      this.write(SKIP_KEY, JSON.stringify(this.skips));
    }
    if (prev) {
      this.crash = prev;
      this.write(CRASH_KEY, JSON.stringify(prev));
    }
    return { line: stoppedAtLine(last, skipped), skipped, last };
  }

  /** Forget the switched-off passes (the player picked Ultra again from scratch: not used yet). */
  clearSkips(): void {
    this.skips = [];
    this.write(SKIP_KEY, null);
  }

  mark(stage: BootStage, o: { step?: [number, number]; detail?: string; pass?: PassId } = {}): void {
    // After "running", only something out of the ordinary (a lost context) is still worth a write.
    if (this.finished && stage === 'play' && !o.detail?.includes('lost')) return;
    const c: Crumb = { t: Math.round(this.now() - this.t0), stage };
    if (o.step) c.step = o.step;
    if (o.detail) c.detail = o.detail.slice(0, 100);
    if (o.pass) c.pass = o.pass;
    try {
      const g = this.gauge?.();
      if (g?.heap !== undefined) c.heap = Math.round(g.heap);
      if (g?.gpu !== undefined) c.gpu = Math.round(g.gpu);
    } catch {
      /* no numbers */
    }
    addCrumb(this.trail, c);
    this.write(TRAIL_KEY, JSON.stringify(this.trail));
    if (stage === 'ok') this.finished = true;
  }

  get last(): Crumb | null {
    return this.trail.crumbs[this.trail.crumbs.length - 1] ?? null;
  }

  /** Console: `game.bootTrail.text()`. */
  text(): string {
    return [`this start:\n${trailText(this.trail)}`, `previous:\n${trailText(this.previous)}`, `last crash:\n${trailText(this.crash)}`, `skipped passes: ${this.skips.join(', ') || 'none'}`].join('\n\n');
  }
}

/** The page's trail (made in main.ts before anything is built; null in Node). */
export let boot: BootTrail | null = null;

export function startBootTrail(preset: string): BootTrail {
  let store: Store | null = null;
  try {
    store = typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    store = null;
  }
  boot = new BootTrail(store, preset, () => (typeof performance !== 'undefined' ? performance.now() + performance.timeOrigin : Date.now()));
  return boot;
}

/** Shorthand for the renderer: a crumb if there is a trail. */
export function crumb(stage: BootStage, o?: { step?: [number, number]; detail?: string; pass?: PassId }): void {
  boot?.mark(stage, o);
}
