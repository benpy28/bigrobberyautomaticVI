/**
 * Frame profiler for the F3 debug screen (renderer-side; reads nothing from the simulation).
 *
 * The frame is cut into sections with `mark(section)`: the time since the previous mark is charged
 * to the section that was running. While inactive every call returns at once, so the marks left in
 * the render code cost nothing in normal play.
 *
 * GPU time: with EXT_disjoint_timer_query_webgl2, the shadow, scene and post sections each get a
 * GPU timer query too (one at a time, as the extension requires). Results arrive a frame or two
 * later and are added to the current averaging window.
 */
import type * as THREE from 'three';

export type FrameSection = 'other' | 'sim' | 'view' | 'shadow' | 'scene' | 'post' | 'hud';
export const FRAME_SECTIONS: FrameSection[] = ['sim', 'view', 'shadow', 'scene', 'post', 'hud', 'other'];
const GPU_SECTIONS = new Set<FrameSection>(['shadow', 'scene', 'post']);

interface TimerExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

export class FrameProfiler {
  active = false;
  /** CPU ms per section, this frame. */
  readonly cpu: Record<FrameSection, number> = { other: 0, sim: 0, view: 0, shadow: 0, scene: 0, post: 0, hud: 0 };
  /** GPU ms per section, summed as results come in (the screen drains it). */
  readonly gpu: Record<FrameSection, number> = { other: 0, sim: 0, view: 0, shadow: 0, scene: 0, post: 0, hud: 0 };
  /** GPU results that came in since the screen last drained `gpu`. */
  gpuFrames = 0;
  /** Shadow map renders that actually drew something (cumulative). */
  shadowRenders = 0;
  section: FrameSection = 'other';
  private t = 0;
  private gl: WebGL2RenderingContext | null = null;
  private ext: TimerExt | null = null;
  private open: WebGLQuery | null = null;
  private openSection: FrameSection = 'other';
  private pending: { q: WebGLQuery; s: FrameSection; end: boolean }[] = [];
  private pool: WebGLQuery[] = [];
  private hooked = false;
  /** Known one-off work this frame (chunk builds, template merges, env bakes...), for the hitch log. */
  private notes: string[] = [];

  /** Record a piece of one-off work done this frame (shown if the frame turns out to be a hitch). */
  note(text: string): void {
    if (this.active && this.notes.length < 12) this.notes.push(text);
  }
  /** This frame's notes (and forget them). */
  takeNotes(): string[] {
    const n = this.notes;
    this.notes = [];
    return n;
  }

  get hasGpuTimer(): boolean {
    return !!this.ext;
  }

  /** Hook the shadow pass and look for the GPU timer extension (once). */
  attach(renderer: THREE.WebGLRenderer): void {
    if (this.hooked) return;
    this.hooked = true;
    const gl = renderer.getContext();
    if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
      this.gl = gl;
      this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null;
    }
    // three draws the shadow maps inside renderer.render: wrap it to give it its own section.
    const sm = renderer.shadowMap as unknown as { render: (lights: unknown[], scene: unknown, camera: unknown) => void; enabled: boolean; autoUpdate: boolean; needsUpdate: boolean };
    const orig = sm.render;
    sm.render = (lights, scene, camera) => {
      if (!this.active || !sm.enabled || !lights.length || (!sm.autoUpdate && !sm.needsUpdate)) return orig.call(sm, lights, scene, camera);
      const back = this.section;
      this.mark('shadow');
      this.shadowRenders++;
      orig.call(sm, lights, scene, camera);
      this.mark(back);
    };
  }

  beginFrame(): void {
    if (!this.active) return;
    const c = this.cpu;
    c.other = c.sim = c.view = c.shadow = c.scene = c.post = c.hud = 0;
    this.section = 'other';
    this.t = performance.now();
  }

  mark(section: FrameSection): void {
    if (!this.active) return;
    const now = performance.now();
    this.cpu[this.section] += now - this.t;
    this.t = now;
    this.section = section;
    this.gpuMark(section);
  }

  endFrame(): void {
    if (!this.active) return;
    this.mark('other');
    this.gpuMark('other', true);
    this.collect();
  }

  private gpuMark(section: FrameSection, frameEnd = false): void {
    const gl = this.gl;
    const ext = this.ext;
    if (!gl || !ext) return;
    if (this.open && this.openSection === section && !frameEnd) return;
    if (this.open) {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      this.pending.push({ q: this.open, s: this.openSection, end: false });
      this.open = null;
    }
    if (frameEnd && this.pending.length) this.pending[this.pending.length - 1].end = true;
    if (!GPU_SECTIONS.has(section) || frameEnd) return;
    // Don't pile up queries if results stop coming (lost context, throttled tab).
    if (this.pending.length > 90) return;
    const q = this.pool.pop() ?? gl.createQuery();
    if (!q) return;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    this.open = q;
    this.openSection = section;
  }

  private collect(): void {
    const gl = this.gl;
    const ext = this.ext;
    if (!gl || !ext) return;
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean;
    let n = 0;
    while (n < this.pending.length) {
      const p = this.pending[n];
      if (!gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE)) break;
      if (!disjoint) this.gpu[p.s] += (gl.getQueryParameter(p.q, gl.QUERY_RESULT) as number) / 1e6;
      if (p.end) this.gpuFrames++;
      this.pool.push(p.q);
      n++;
    }
    if (n) this.pending.splice(0, n);
  }

  /** Stop: close an open query and drop the pending ones. */
  stop(): void {
    if (this.open && this.gl && this.ext) this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    if (this.open) this.pool.push(this.open);
    this.open = null;
    for (const p of this.pending) this.pool.push(p.q);
    this.pending.length = 0;
    this.active = false;
  }
}

/** The one profiler (renderer-only). */
export const prof = new FrameProfiler();
