/**
 * A running tally of what we have asked the GPU to hold (buffers, textures, renderbuffers), for the
 * boot breadcrumbs (bootTrail.ts) and the F3 screen. It wraps the allocation calls on the renderer's
 * own WebGL2 context object (not the prototype) and keeps a size per GL object, so frees count too.
 * It is "our estimate": the driver (ANGLE on Metal, WebKit's GPU process) keeps its own copies and
 * padding on top, which is exactly what the breadcrumbs compare against on a real phone.
 *
 * Only while starting: `stop()` (called once play has run fine) puts the original methods back, so
 * play pays nothing. No Three.js.
 */

// WebGL2 sized internal formats -> bytes per texel.
const BPP: Record<number, number> = {
  0x8058: 4, // RGBA8
  0x8c43: 4, // SRGB8_ALPHA8
  0x8051: 4, // RGB8 (padded)
  0x881a: 8, // RGBA16F
  0x881b: 8, // RGB16F (padded)
  0x8814: 16, // RGBA32F
  0x8815: 16, // RGB32F
  0x8229: 1, // R8
  0x822b: 2, // RG8
  0x822d: 2, // R16F
  0x822f: 4, // RG16F
  0x822e: 4, // R32F
  0x8230: 8, // RG32F
  0x8c3a: 4, // R11F_G11F_B10F
  0x81a5: 2, // DEPTH_COMPONENT16
  0x81a6: 4, // DEPTH_COMPONENT24
  0x8cac: 4, // DEPTH_COMPONENT32F
  0x88f0: 4, // DEPTH24_STENCIL8
  0x8059: 4, // RGB10_A2
};
const FLOAT = 0x1406;
const HALF_FLOAT = 0x140b;

/** Bytes per texel of a (possibly unsized) format / type pair. */
export function texelBytes(internal: number, format: number, type: number): number {
  const b = BPP[internal];
  if (b) return b;
  const ch = format === 0x1908 || format === 0x1907 ? 4 : format === 0x8227 || format === 0x190a ? 2 : 1; // RGBA / RGB, RG / LA
  const per = type === FLOAT ? 4 : type === HALF_FLOAT ? 2 : type === 0x1403 || type === 0x1405 ? (format === 0x1902 ? 4 : 2) : 1;
  return ch * per;
}

/** Bytes of a texStorage2D allocation (all levels, 6 faces for a cube map). */
export function storageBytes(levels: number, internal: number, w: number, h: number, faces = 1): number {
  let t = 0;
  for (let l = 0; l < levels; l++) {
    t += w * h * (BPP[internal] ?? 4) * faces;
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
  }
  return t;
}

type GL = WebGL2RenderingContext;

export class GpuTally {
  bytes = 0;
  peak = 0;
  private sizes = new Map<object, number | Map<string, number>>();
  private restore: (() => void)[] = [];

  get mb(): number {
    return this.bytes / 1048576;
  }

  private add(obj: object | null | undefined, key: string | null, n: number): void {
    if (!obj) return;
    if (key === null) {
      this.bytes += n - ((this.sizes.get(obj) as number | undefined) ?? 0);
      this.sizes.set(obj, n);
    } else {
      let m = this.sizes.get(obj) as Map<string, number> | undefined;
      if (!(m instanceof Map)) this.sizes.set(obj, (m = new Map()));
      this.bytes += n - (m.get(key) ?? 0);
      m.set(key, n);
    }
    if (this.bytes > this.peak) this.peak = this.bytes;
  }

  private drop(obj: object | null | undefined): void {
    if (!obj) return;
    const s = this.sizes.get(obj);
    if (s === undefined) return;
    if (s instanceof Map) for (const v of s.values()) this.bytes -= v;
    else this.bytes -= s;
    this.sizes.delete(obj);
  }

  /** Start counting on this context (WebGL2 only; anything else is left alone). */
  install(ctx: WebGLRenderingContext | GL): void {
    if (typeof WebGL2RenderingContext === 'undefined' || !(ctx instanceof WebGL2RenderingContext) || this.active) return;
    const gl = ctx;
    const buf = new Map<number, WebGLBuffer | null>();
    const tex = new Map<string, WebGLTexture | null>();
    let unit = 0;
    let rb: WebGLRenderbuffer | null = null;
    const wrap = <K extends keyof GL>(name: K, after: (a: unknown[]) => void) => {
      const orig = gl[name] as unknown as (...a: unknown[]) => unknown;
      if (typeof orig !== 'function') return;
      (gl as unknown as Record<string, unknown>)[name] = function (this: GL, ...a: unknown[]) {
        const r = orig.apply(gl, a);
        try {
          after(a);
        } catch {
          /* never break a GL call */
        }
        return r;
      };
      this.restore.push(() => delete (gl as unknown as Record<string, unknown>)[name]);
    };
    const cube = (t: number) => (t >= 0x8515 && t <= 0x851a ? 0x8513 : t);
    const bound = (t: number) => tex.get(`${unit}:${cube(t)}`);
    wrap('bindBuffer', (a) => buf.set(a[0] as number, a[1] as WebGLBuffer | null));
    wrap('bufferData', (a) => {
      const d = a[1] as number | ArrayBufferView | null;
      this.add(buf.get(a[0] as number), null, typeof d === 'number' ? d : d ? d.byteLength : 0);
    });
    wrap('deleteBuffer', (a) => this.drop(a[0] as object));
    wrap('activeTexture', (a) => (unit = a[0] as number));
    wrap('bindTexture', (a) => tex.set(`${unit}:${a[0] as number}`, a[1] as WebGLTexture | null));
    wrap('texImage2D', (a) => {
      let w = 0;
      let h = 0;
      let b = 4;
      if (a.length >= 8 && typeof a[3] === 'number' && typeof a[4] === 'number') {
        w = a[3] as number;
        h = a[4] as number;
        b = texelBytes(a[2] as number, a[6] as number, a[7] as number);
      } else {
        const s = a[5] as { width?: number; height?: number } | null;
        w = s?.width ?? 0;
        h = s?.height ?? 0;
        b = texelBytes(a[2] as number, a[3] as number, a[4] as number);
      }
      this.add(bound(a[0] as number), `${a[0]}:${a[1]}`, w * h * b);
    });
    wrap('texImage3D', (a) => this.add(bound(a[0] as number), `${a[1]}`, (a[3] as number) * (a[4] as number) * (a[5] as number) * texelBytes(a[2] as number, a[7] as number, a[8] as number)));
    wrap('texStorage2D', (a) =>
      this.add(bound(a[0] as number), 's', storageBytes(a[1] as number, a[2] as number, a[3] as number, a[4] as number, a[0] === 0x8513 ? 6 : 1)),
    );
    wrap('texStorage3D', (a) => this.add(bound(a[0] as number), 's', storageBytes(a[1] as number, a[2] as number, a[3] as number, a[4] as number, a[5] as number)));
    wrap('generateMipmap', (a) => {
      const t = bound(a[0] as number);
      const m = t && this.sizes.get(t);
      if (!(m instanceof Map) || m.has('mips') || m.has('s')) return;
      let base = 0;
      for (const v of m.values()) base += v;
      this.add(t, 'mips', Math.round(base / 3));
    });
    wrap('deleteTexture', (a) => this.drop(a[0] as object));
    wrap('bindRenderbuffer', (a) => (rb = a[1] as WebGLRenderbuffer | null));
    wrap('renderbufferStorage', (a) => this.add(rb, null, (a[2] as number) * (a[3] as number) * (BPP[a[1] as number] ?? 4)));
    wrap('renderbufferStorageMultisample', (a) => this.add(rb, null, (a[3] as number) * (a[4] as number) * (BPP[a[2] as number] ?? 4) * Math.max(1, a[1] as number)));
    wrap('deleteRenderbuffer', (a) => this.drop(a[0] as object));
  }

  /** Put the context's own methods back (the tally stops where it is). */
  stop(): void {
    for (const r of this.restore) r();
    this.restore.length = 0;
  }

  get active(): boolean {
    return this.restore.length > 0;
  }
}

export const gpuTally = new GpuTally();
