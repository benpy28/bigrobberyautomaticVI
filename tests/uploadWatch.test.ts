import { describe, expect, it } from 'vitest';
import { UploadWatch, uploadBytes, uploadCause } from '../src/render/uploadWatch';

describe('F3 upload watch (uploadWatch.ts)', () => {
  it('sizes upload calls', () => {
    expect(uploadBytes('bufferData', [0x8892, new Float32Array(1000), 0x88e4])).toBe(4000);
    expect(uploadBytes('bufferData', [0x8892, 512, 0x88e4])).toBe(512);
    expect(uploadBytes('bufferSubData', [0x8892, 0, new Float32Array(100)])).toBe(400);
    expect(uploadBytes('bufferSubData', [0x8892, 0, new Float32Array(100), 0, 10])).toBe(40);
    expect(uploadBytes('texImage2D', [0x0de1, 0, 0x8058, 0x1908, 0x1401, { width: 256, height: 128 }])).toBe(256 * 128 * 4);
    expect(uploadBytes('texSubImage2D', [0x0de1, 0, 0, 0, 4, 4, 0x1908, 0x1401, new Uint8Array(64)])).toBe(64);
    expect(uploadBytes('texStorage2D', [0x0de1, 1, 0x8058, 4, 4])).toBe(0);
  });

  it('names a frame of uploads only when it matters', () => {
    expect(uploadCause(100000, 3, 0.4)).toBe('');
    expect(uploadCause(14 * 1048576, 9, 11.2)).toBe('uploads 14 MB in 9 calls, 11 ms');
    expect(uploadCause(512, 1, 3)).toBe('uploads 0.0 MB in 1 call, 3 ms');
  });

  it('wraps a context and gives it back', () => {
    const calls: number[] = [];
    const gl = { bufferData: (_t: number, d: Float32Array) => calls.push(d.length) } as unknown as WebGL2RenderingContext;
    const w = new UploadWatch();
    w.install(gl);
    expect(w.active).toBe(true);
    (gl as unknown as { bufferData: (t: number, d: Float32Array) => void }).bufferData(1, new Float32Array(8));
    const t = w.take();
    expect(t.calls).toBe(1);
    expect(t.bytes).toBe(32);
    expect(calls).toEqual([8]);
    w.stop();
    expect(w.active).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(gl, 'bufferData')).toBe(true); // its own method again
    (gl as unknown as { bufferData: (t: number, d: Float32Array) => void }).bufferData(1, new Float32Array(2));
    expect(w.take().calls).toBe(0);
  });
});
