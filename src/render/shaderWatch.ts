/**
 * Which shader programs get compiled, when, and for what (renderer-only, never touches the sim).
 *
 * three names a program after its material's `name`, which almost nothing here sets, so the hitch log
 * used to say "compiled 1 shader (?)". This watch wraps `gl.linkProgram` (every new three program links
 * exactly once) and remembers the object and material three was about to draw when it happened (from
 * `onBeforeRender` / `onBeforeShadow`, which three calls just before it picks the program). Each compile
 * is logged with a label like `MeshPhysicalMaterial[carpaint] @ vehicles/car12/body (shadow)` and the
 * phase it happened in (loading, background precompile, play), so the debug screen can count only the
 * compiles that really happened in play and name them.
 *
 * The label helpers are pure (tested in tests/shaderWatch.test.ts).
 */
import * as THREE from 'three';

export type CompilePhase = 'load' | 'background' | 'play';

export interface CompileEvent {
  /** What compiled: material type, name and custom key. */
  what: string;
  /** The object being drawn (parent path), or the precompile phase. */
  where: string;
  phase: CompilePhase;
  /** ms spent in linkProgram itself (the rest lands on first use, in the same frame). */
  ms: number;
  /** performance.now() */
  t: number;
}

/** Shape of what the labels read (structural, so tests can pass plain objects). */
export interface MaterialLike {
  type: string;
  name?: string;
  customProgramCacheKey?: () => string;
  defines?: Record<string, unknown>;
}
export interface ObjectLike {
  name?: string;
  type?: string;
  parent?: ObjectLike | null;
}

const DEFAULT_KEY = THREE.Material.prototype.customProgramCacheKey;

/** `MeshStandardMaterial[carpaint]`, `ShaderMaterial:sky`... */
export function materialLabel(m: MaterialLike | null | undefined): string {
  if (!m) return '?';
  let s = m.type || 'Material';
  if (m.name) s += ':' + m.name;
  const ck = m.customProgramCacheKey;
  if (ck && ck !== DEFAULT_KEY) {
    try {
      const k = ck.call(m);
      // three's default is the onBeforeCompile source text: only show short keys.
      if (k && k.length <= 48) s += `[${k}]`;
      else if (k) s += '[obc]';
    } catch {
      /* ignore */
    }
  }
  return s;
}

/** `people/bodyHD`: the object's name (or type) with up to `depth` named ancestors. */
export function objectPath(o: ObjectLike | null | undefined, depth = 3): string {
  if (!o) return '?';
  const parts: string[] = [];
  let cur: ObjectLike | null | undefined = o;
  let named = 0;
  for (let i = 0; cur && i < 12 && named < depth; i++) {
    if (cur.name) {
      parts.unshift(cur.name);
      named++;
    } else if (cur === o) {
      parts.unshift(cur.type || 'Object3D');
    }
    cur = cur.parent;
  }
  return parts.join('/');
}

/**
 * A short readable label for a three program cache key (as in `renderer.info.programs[i].cacheKey`):
 * the shader id (or "custom"), the custom key at the end, and "tone-mapped" for a program built to draw
 * straight to the screen (three makes a separate program for a render target: linear output, no tone
 * mapping). Ultra draws the scene into its own HDR target, so a tone-mapped scene program there is a
 * wasted compile. Key layout (three r187, non-raw materials): ..., toneMapping, numClippingPlanes,
 * numClipIntersection, depthPacking, two flag masks, renderer.outputColorSpace, customProgramCacheKey.
 */
export function describeProgramKey(key: string): string {
  const parts = key.split(',');
  const head = parts[0] || '?';
  const custom = parts[parts.length - 1] || '';
  const toneMapped = parts.length > 12 && parts[parts.length - 8] !== '0';
  return `${/^\d+$/.test(head) ? 'custom' : head}${custom && custom.length <= 48 ? `[${custom}]` : ''}${toneMapped ? ' tone-mapped' : ''}`;
}

/**
 * Group programs into families: same material kind and custom key, any flags. A family with many
 * members is where near-duplicate programs come from.
 */
export function programFamilies(keys: string[]): { family: string; count: number }[] {
  const m = new Map<string, number>();
  for (const k of keys) {
    const f = describeProgramKey(k);
    m.set(f, (m.get(f) ?? 0) + 1);
  }
  return [...m.entries()].map(([family, count]) => ({ family, count })).sort((a, b) => b.count - a.count);
}

/** What `objectProgramKey` reads (structural, so tests can pass plain objects). */
export interface ProgramObjectLike {
  type?: string;
  material?: { uuid: string } | ({ uuid: string } | null | undefined)[] | null;
  geometry?: { attributes: Record<string, { itemSize?: number }>; morphAttributes?: Record<string, unknown> } | null;
  isInstancedMesh?: boolean;
  isSkinnedMesh?: boolean;
  isBatchedMesh?: boolean;
  instanceColor?: unknown;
  morphTexture?: unknown;
  receiveShadow?: boolean;
}

/**
 * Two objects with the same key get the same programs from three (for the precompile: one object per
 * key is compiled and drawn in the warm-up frame). Everything three reads off the OBJECT for a program:
 * its type, its materials, instancing (an InstancedMesh's `type` is plain 'Mesh': keyed on type alone,
 * an instanced draw of a material was taken for the plain one, never precompiled, and compiled
 * synchronously when the warm-up frame drew it, 30 lit programs on High), instance colours / morphs,
 * skinning, batching, receiving shadows, and the geometry's attributes (colour width, morph targets).
 */
export function objectProgramKey(o: ProgramObjectLike): string {
  const mm = o.material;
  const mats = Array.isArray(mm) ? mm : [mm];
  const g = o.geometry;
  let attrs = '';
  if (g) {
    for (const k of Object.keys(g.attributes)) attrs += k === 'color' ? `color${g.attributes[k].itemSize ?? 3},` : k + ',';
    const ma = g.morphAttributes ?? {};
    for (const k of ['position', 'normal', 'color']) if (ma[k]) attrs += 'm' + k[0];
  }
  const flags =
    (o.isInstancedMesh ? 'i' : '') +
    (o.isInstancedMesh && o.instanceColor ? 'c' : '') +
    (o.isInstancedMesh && o.morphTexture ? 'm' : '') +
    (o.isSkinnedMesh ? 's' : '') +
    (o.isBatchedMesh ? 'b' : '') +
    (o.receiveShadow ? 'r' : '');
  return `${o.type}|${mats.map((x) => x?.uuid).join(',')}|${flags}|${attrs}`;
}

class ShaderWatch {
  phase: CompilePhase = 'load';
  readonly events: CompileEvent[] = [];
  /** Compiles not yet taken by the debug screen. */
  private fresh: CompileEvent[] = [];
  private lastObj: THREE.Object3D | null = null;
  private lastMat: THREE.Material | null = null;
  private shadow = false;
  private installed = false;
  readonly counts: Record<CompilePhase, number> = { load: 0, background: 0, play: 0 };

  install(renderer: THREE.WebGLRenderer): void {
    if (this.installed) return;
    this.installed = true;
    // Remember what three is about to draw (the empty defaults are called for every draw anyway).
    const proto = THREE.Object3D.prototype as unknown as {
      onBeforeRender: (...a: unknown[]) => void;
      onBeforeShadow: (...a: unknown[]) => void;
    };
    const baseRender = proto.onBeforeRender;
    const baseShadow = proto.onBeforeShadow;
    const self = this;
    proto.onBeforeRender = function (this: THREE.Object3D, ...a: unknown[]) {
      self.lastObj = this;
      self.lastMat = (a[4] as THREE.Material) ?? null;
      self.shadow = false;
      baseRender.apply(this, a);
    };
    proto.onBeforeShadow = function (this: THREE.Object3D, ...a: unknown[]) {
      self.lastObj = this;
      self.lastMat = (a[5] as THREE.Material) ?? null;
      self.shadow = true;
      baseShadow.apply(this, a);
    };
    // Objects with their own onBeforeRender skip the one above; the material's hook catches them.
    const mproto = THREE.Material.prototype as unknown as { onBeforeRender: (...a: unknown[]) => void };
    const baseMat = mproto.onBeforeRender;
    mproto.onBeforeRender = function (this: THREE.Material, ...a: unknown[]) {
      self.lastObj = (a[4] as THREE.Object3D) ?? null;
      self.lastMat = this;
      self.shadow = false;
      baseMat.apply(this, a);
    };
    const gl = renderer.getContext();
    const link = gl.linkProgram.bind(gl);
    gl.linkProgram = (p: WebGLProgram) => {
      const t = performance.now();
      link(p);
      const ms = performance.now() - t;
      this.record(ms, t);
    };
  }

  /** Precompile (renderer.compile) doesn't call onBeforeRender: it names the material itself. */
  compiling(o: THREE.Object3D | null, m: THREE.Material | null): void {
    this.lastObj = o;
    this.lastMat = m;
    this.shadow = false;
  }

  private record(ms: number, t: number): void {
    const what = materialLabel(this.lastMat) + (this.shadow ? ' (shadow)' : '');
    const where = this.phase === 'play' ? objectPath(this.lastObj) : this.phase;
    const e: CompileEvent = { what, where, phase: this.phase, ms, t };
    this.counts[this.phase]++;
    if (this.events.length < 2000) this.events.push(e);
    if (this.phase === 'play') {
      this.fresh.push(e);
      if (this.fresh.length > 64) this.fresh.shift();
    }
    // Clear so a compile outside a draw (post passes, PMREM) doesn't borrow the last draw's name.
    this.lastObj = null;
    this.lastMat = null;
  }

  /** Compiles in play since the last call. */
  take(): CompileEvent[] {
    const f = this.fresh;
    this.fresh = [];
    return f;
  }
}

export const shaderWatch = new ShaderWatch();

/**
 * Dev: every live program with the materials that use it (console: `game.view.programReport()`).
 * Reads three's per-material program table (`renderer.properties`), so it names programs the precompile
 * built too, where no draw was in flight to name them.
 */
export function programReport(renderer: THREE.WebGLRenderer, roots: THREE.Object3D[]): { program: string; users: string[] }[] {
  const props = (renderer as unknown as { properties: { get(m: THREE.Material): { programs?: Map<string, { cacheKey: string }> } } }).properties;
  const users = new Map<string, Set<string>>();
  const seen = new Set<THREE.Material>();
  for (const root of roots) {
    root.traverse((o) => {
      const mm = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!mm) return;
      for (const m of Array.isArray(mm) ? mm : [mm]) {
        if (seen.has(m)) continue;
        seen.add(m);
        const progs = props.get(m).programs;
        if (!progs) continue;
        for (const p of progs.values()) {
          let s = users.get(p.cacheKey);
          if (!s) users.set(p.cacheKey, (s = new Set()));
          if (s.size < 4) s.add(`${materialLabel(m)} @ ${objectPath(o, 2)}`);
        }
      }
    });
  }
  return (renderer.info.programs ?? []).map((p) => {
    const key = (p as unknown as { cacheKey: string }).cacheKey;
    return { program: describeProgramKey(key) + ((p as unknown as { name?: string }).name ? ` "${(p as unknown as { name: string }).name}"` : ''), users: [...(users.get(key) ?? [])] };
  }).sort((a, b) => a.program.localeCompare(b.program));
}
