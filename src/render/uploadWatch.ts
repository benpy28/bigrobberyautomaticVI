/**
 * F3 only: what each frame sent to the GPU (buffer and texture uploads), and how long the main thread
 * spent inside those calls, so a scene spike with no other cause can be named ("uploads 14 MB in 9
 * calls, 11 ms"). three uploads lazily: a new model, a streamed interior room or a new texture goes
 * up inside the scene render the first time it is drawn, which the frame split can only file under
 * "scene". Wraps the upload calls on the renderer's own context object while the debug screen is
 * open (`install` / `stop`); play with F3 shut pays nothing. No Three.js.
 */

type GL = WebGL2RenderingContext;

const UPLOADS = ['bufferData', 'bufferSubData', 'texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'compressedTexImage2D', 'compressedTexSubImage2D', 'texStorage2D', 'texStorage3D', 'generateMipmap'] as const;

/** Rough byte size of an upload call's data (0 when it can't be told). */
export function uploadBytes(name: string, a: readonly unknown[]): number {
  const view = (x: unknown) => (x && typeof x === 'object' && 'byteLength' in (x as object) ? (x as ArrayBufferView).byteLength : 0);
  const img = (x: unknown) => {
    const s = x as { width?: number; height?: number } | null;
    return s && typeof s === 'object' && typeof s.width === 'number' && typeof s.height === 'number' ? s.width * s.height * 4 : 0;
  };
  switch (name) {
    case 'bufferData':
      return typeof a[1] === 'number' ? (a[1] as number) : view(a[1]);
    case 'bufferSubData':
      // (offset, data[, srcOffset, length])
      return typeof a[4] === 'number' ? (a[4] as number) * ((a[2] as { BYTES_PER_ELEMENT?: number } | undefined)?.BYTES_PER_ELEMENT ?? 1) : view(a[2]);
    case 'texImage2D':
    case 'texSubImage2D': {
      // the last argument is the pixels (an array, an image / canvas / bitmap, or an offset)
      const last = a[a.length - 1];
      return view(last) || img(last) || (a.length >= 8 && typeof a[3] === 'number' && typeof a[4] === 'number' ? (a[3] as number) * (a[4] as number) * 4 : 0);
    }
    case 'texImage3D':
    case 'texSubImage3D':
    case 'compressedTexImage2D':
    case 'compressedTexSubImage2D':
      return view(a[a.length - 1]);
    default:
      return 0;
  }
}

/** One frame's uploads in a line for the hitch log, or '' when they were too small to matter. */
export function uploadCause(bytes: number, calls: number, ms: number): string {
  if (ms < 2 && bytes < 4 * 1048576) return '';
  const mb = bytes / 1048576;
  return `uploads ${mb >= 10 ? mb.toFixed(0) : mb.toFixed(1)} MB in ${calls} call${calls === 1 ? '' : 's'}, ${ms.toFixed(0)} ms`;
}

export class UploadWatch {
  bytes = 0;
  calls = 0;
  ms = 0;
  private restore: (() => void)[] = [];

  get active(): boolean {
    return this.restore.length > 0;
  }

  install(ctx: WebGLRenderingContext | GL): void {
    if (this.active) return;
    const gl = ctx as unknown as Record<string, unknown>;
    for (const name of UPLOADS) {
      const orig = gl[name] as ((...a: unknown[]) => unknown) | undefined;
      if (typeof orig !== 'function') continue;
      // (wraps whatever is there now: gpuTally's wrapper, while it is still installed, stays inside)
      const had = Object.prototype.hasOwnProperty.call(gl, name);
      const watch = this;
      gl[name] = function (...a: unknown[]) {
        const t = performance.now();
        try {
          return orig.apply(ctx, a);
        } finally {
          watch.ms += performance.now() - t;
          watch.calls++;
          watch.bytes += uploadBytes(name, a);
        }
      };
      this.restore.push(() => {
        if (had) gl[name] = orig;
        else delete gl[name];
      });
    }
  }

  stop(): void {
    for (let i = this.restore.length - 1; i >= 0; i--) this.restore[i]();
    this.restore.length = 0;
  }

  /** This frame's tally, then start the next. */
  take(): { bytes: number; calls: number; ms: number } {
    const r = { bytes: this.bytes, calls: this.calls, ms: this.ms };
    this.bytes = this.calls = this.ms = 0;
    return r;
  }
}
