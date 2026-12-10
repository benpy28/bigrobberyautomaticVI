/**
 * F3 debug screen (any graphics setting; hidden by default, F3 toggles it and the choice is kept in
 * localStorage; `?perf` opens it too). Renderer/DOM only: it reads the simulation, never changes it.
 *
 * Top: where the frame goes. CPU ms per section averaged over the last second (and the worst frame
 * with its split): sim steps (and the sim's own breakdown via `Simulation.profiler`), renderer JS,
 * shadow pass, main scene, post chain, HUD/minimap, and the rest of the frame (waiting for the
 * browser / GPU / vsync). GPU ms per pass with EXT_disjoint_timer_query_webgl2 where the browser
 * has it. A verdict says whether the main thread or the GPU is the limit. Draw calls, triangles,
 * programs, memory, live counts, shadow updates, resolution, and a 5 s frame-time sparkline.
 * Below: the player's position, district, time, weather, wanted state and car damage.
 * While it's open, hurting someone shows a floating damage number (from the `pedHit` event).
 * Hitch log: the last few frames over 50 ms stay on screen (so they can be screenshotted after a
 * freeze) with their section split and the cause where it is known: shaders compiled that frame, a
 * heap drop (a major GC, probably), or one-off work the renderer noted (`prof.note`: interior chunk
 * builds, car LOD merges, new car models, reflection-map bakes...).
 *
 * `window.perf` holds the last numbers for scripts.
 */
import * as THREE from 'three';
import type { Simulation, SimSection } from '../game/simulation';
import type { GameRenderer } from './renderer';
import { FRAME_SECTIONS, prof, type FrameSection } from './frameProfiler';
import { shaderWatch } from './shaderWatch';
import { categoryTotals, type CategoryRow } from './drawStats';
import { boot, crumbText } from './bootTrail';
import { gpuTally } from './gpuTally';
import { UploadWatch, uploadCause } from './uploadWatch';

const SIM_SECTIONS: SimSection[] = ['traffic', 'peds', 'police', 'vehicles', 'detection', 'player', 'spawning', 'other'];
const STORE = 'debugScreen';
const SPARK_SECS = 5;

interface Floater {
  el: HTMLDivElement;
  x: number;
  y: number;
  z: number;
  t: number;
}

export class DebugScreen {
  readonly el: HTMLDivElement;
  private text: HTMLDivElement;
  private world: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private shown = false;
  /** Sim steps this frame (main counts them). */
  steps = 0;
  // One-second window.
  private winT = 0;
  private frames = 0;
  private cpu: Record<FrameSection, number> = { other: 0, sim: 0, view: 0, shadow: 0, scene: 0, post: 0, hud: 0 };
  private simAcc: Record<SimSection, number> = { player: 0, traffic: 0, police: 0, peds: 0, vehicles: 0, detection: 0, spawning: 0, other: 0 };
  private stepsAcc = 0;
  private maxSteps = 0;
  private calls = 0;
  private tris = 0;
  private worst = { ms: 0, split: '' };
  private shadowAt = 0;
  private farAt = 0;
  private last = 0;
  // Sparkline ring buffer: frame ms and when.
  private ring = new Float32Array(1024);
  private ringT = new Float64Array(1024);
  private ringN = 0;
  private sparkCd = 0;
  private floaters: Floater[] = [];
  private v = new THREE.Vector3();
  private hitchEl: HTMLDivElement;
  private hitches: string[] = [];
  private compiles = 0;
  private lastCompile = 0;
  private heapLast = 0;
  /** GPU uploads per frame (installed while F3 is open, once the boot tally has let go of the context). */
  private uploads = new UploadWatch();
  private size = new THREE.Vector2();
  readonly stats: Record<string, number | string> = {};
  /** Draws and triangles by group (buildings, street, cars and people by level...), one frame a second. */
  private census: CategoryRow[] = [];
  private censusBusy = false;
  /** Given to the simulation while the screen is open (null otherwise: no cost). */
  private readonly hook = {
    now: () => performance.now(),
    add: (s: SimSection, ms: number) => {
      this.simAcc[s] += ms;
    },
  };

  constructor(
    parent: HTMLElement,
    private readonly view: GameRenderer,
    private readonly sim: Simulation,
  ) {
    this.el = document.createElement('div');
    this.el.id = 'debug';
    this.el.style.cssText =
      'position:absolute;top:calc(env(safe-area-inset-top,0px) + 28px);left:8px;padding:5px 8px;border-radius:6px;' +
      'background:rgba(8,6,20,.72);color:#d8eef0;font:10px/1.3 ui-monospace,Menlo,Consolas,monospace;' +
      'white-space:pre;pointer-events:none;z-index:7;display:none;max-width:calc(100vw - 16px);overflow:hidden';
    this.canvas = document.createElement('canvas');
    this.canvas.width = 300;
    this.canvas.height = 36;
    this.canvas.style.cssText = 'display:block;width:300px;height:36px;margin:2px 0 3px';
    this.ctx = this.canvas.getContext('2d');
    this.text = document.createElement('div');
    this.world = document.createElement('div');
    this.world.style.cssText = 'margin-top:4px;color:#bcd';
    this.hitchEl = document.createElement('div');
    this.hitchEl.style.cssText = 'margin-top:4px;color:#ffcf8a';
    this.el.append(this.text, this.canvas, this.world, this.hitchEl);
    parent.appendChild(this.el);
    prof.attach(view.renderer);
    sim.bus.on('pedHit', (e) => {
      if (!this.shown) return;
      const tag = e.health <= 0 ? ' KILLED' : '';
      this.float(`-${e.amount.toFixed(0)} ${e.part}  ${Math.max(0, e.health).toFixed(0)}/${e.maxHealth.toFixed(0)}${tag}`, e.x, e.y, e.z, e.part === 'head' ? '#ff8080' : '#ffe08a');
    });
    sim.bus.on('vehicleHit', (e) => {
      if (!this.shown) return;
      const label = e.part === 'tyre' ? 'tyre burst' : `-${e.amount.toFixed(0)} body`;
      this.float(`${label}  ${e.health.toFixed(0)}/${e.maxHealth.toFixed(0)}`, e.x, e.y, e.z, '#9fd4ff');
    });
    let saved = false;
    try {
      saved = localStorage.getItem(STORE) === '1';
    } catch {
      /* storage blocked */
    }
    if (saved || new URLSearchParams(location.search).has('perf')) this.setShown(true, false);
  }

  get visible(): boolean {
    return this.shown;
  }

  toggle(): void {
    this.setShown(!this.shown, true);
  }

  private setShown(on: boolean, save: boolean): void {
    this.shown = on;
    this.el.style.display = on ? 'block' : 'none';
    const info = this.view.renderer.info;
    if (on) {
      prof.active = true;
      this.sim.profiler = this.hook;
      info.autoReset = false;
      this.resetWindow();
      this.last = performance.now();
      this.shadowAt = prof.shadowRenders;
      this.farAt = this.view.cityShadow?.farRenders ?? 0;
    } else {
      this.uploads.stop();
      prof.stop();
      this.sim.profiler = null;
      info.autoReset = true;
      for (const f of this.floaters) f.el.remove();
      this.floaters.length = 0;
    }
    if (save) {
      try {
        localStorage.setItem(STORE, on ? '1' : '0');
      } catch {
        /* storage blocked */
      }
    }
  }

  /** Start of a frame (before anything is timed). */
  begin(): void {
    if (!this.shown) return;
    this.view.renderer.info.reset();
    this.steps = 0;
    prof.beginFrame();
  }

  /** End of a frame. `dt`: this frame's real seconds. */
  end(dt: number): void {
    if (!this.shown) return;
    prof.endFrame();
    const now = performance.now();
    const ms = now - this.last;
    this.last = now;
    const c = prof.cpu;
    for (const k of FRAME_SECTIONS) this.cpu[k] += c[k];
    this.stepsAcc += this.steps;
    this.maxSteps = Math.max(this.maxSteps, this.steps);
    const info = this.view.renderer.info;
    this.calls += info.render.calls;
    this.tris += info.render.triangles;
    this.frames++;
    this.winT += ms;
    if (ms > this.worst.ms) {
      const busy = FRAME_SECTIONS.reduce((a, k) => a + (k === 'other' ? 0 : c[k]), 0);
      this.worst = {
        ms,
        split: FRAME_SECTIONS.filter((k) => k !== 'other' && c[k] >= 0.5).map((k) => `${k} ${c[k].toFixed(0)}`).join(' ') + ` idle ${Math.max(0, ms - busy).toFixed(0)} x${this.steps}`,
      };
    }
    this.watchHitch(ms, c, now);
    const i = this.ringN++ & 1023;
    this.ring[i] = ms;
    this.ringT[i] = now;
    this.updateFloaters(dt);
    if ((this.sparkCd -= 1) <= 0) {
      this.sparkCd = 3;
      this.drawSpark(now);
    }
    if (this.winT >= 1000) this.report();
  }

  /** Compiles and heap drops every frame; frames over 50 ms go into the hitch log with their causes. */
  private watchHitch(ms: number, c: Record<FrameSection, number>, now: number): void {
    const causes = prof.takeNotes();
    // Programs compiled in play this frame, named (material, custom key, object): see shaderWatch.ts.
    const fresh = shaderWatch.take();
    if (fresh.length) {
      this.compiles += fresh.length;
      this.lastCompile = now;
      const names = fresh.map((e) => `${e.what} @ ${e.where}`);
      console.info('[perf] shader compiled in play:', names.join(' | '));
      causes.unshift(`compiled ${fresh.length} shader${fresh.length > 1 ? 's' : ''} (${names.slice(0, 3).join(', ')}${fresh.length > 3 ? ', ...' : ''})`);
    }
    // GPU uploads this frame (three uploads a new model, room or texture the first time it is drawn,
    // inside the scene render). Not while the boot tally still wraps the same calls.
    if (!this.uploads.active && !gpuTally.active) this.uploads.install(this.view.renderer.getContext());
    const up = this.uploads.take();
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    let freed = 0;
    if (mem) {
      const h = mem.usedJSHeapSize;
      freed = this.heapLast - h;
      if (freed > 24 * 1048576) causes.push(`heap -${(freed / 1048576).toFixed(0)}M (GC?)`);
      this.heapLast = h;
    }
    if (ms < 50) return;
    // A slow frame: name what else was out of the ordinary in it.
    const upText = uploadCause(up.bytes, up.calls, up.ms);
    if (upText) causes.push(upText);
    if (freed > 4 * 1048576 && freed <= 24 * 1048576) causes.push(`heap -${(freed / 1048576).toFixed(0)}M (GC)`);
    const draws = this.view.renderer.info.render.calls;
    const avg = this.frames > 1 ? this.calls / this.frames : 0;
    if (avg > 0 && draws > avg * 1.3 + 100) causes.push(`draws ${draws} (avg ${avg.toFixed(0)})`);
    const busy = FRAME_SECTIONS.reduce((a, k) => a + (k === 'other' ? 0 : c[k]), 0);
    const split = FRAME_SECTIONS.filter((k) => k !== 'other' && c[k] >= 1).map((k) => `${k} ${c[k].toFixed(0)}`).join(' ');
    const t = new Date();
    const hhmmss = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}:${String(t.getSeconds()).padStart(2, '0')}`;
    this.hitches.unshift(`${hhmmss} ${ms.toFixed(0).padStart(4)} ms  ${split} idle ${Math.max(0, ms - busy).toFixed(0)} x${this.steps}` + (causes.length ? `\n         ${causes.join(', ')}` : '  (cause unknown)'));
    if (this.hitches.length > 5) this.hitches.length = 5;
    this.hitchEl.textContent = 'hitches (>50 ms):\n' + this.hitches.join('\n');
  }

  private resetWindow(): void {
    for (const k of FRAME_SECTIONS) this.cpu[k] = 0;
    for (const k of SIM_SECTIONS) this.simAcc[k] = 0;
    this.stepsAcc = this.maxSteps = this.calls = this.tris = this.frames = this.winT = 0;
    this.worst = { ms: 0, split: '' };
    prof.gpu.shadow = prof.gpu.scene = prof.gpu.post = 0;
    prof.gpuFrames = 0;
  }

  private report(): void {
    const n = Math.max(1, this.frames);
    const secs = this.winT / 1000;
    const frameMs = this.winT / n;
    const a = (k: FrameSection) => this.cpu[k] / n;
    const busy = a('sim') + a('view') + a('shadow') + a('scene') + a('post') + a('hud') + a('other');
    const wait = Math.max(0, frameMs - busy);
    const gpuN = prof.gpuFrames;
    const g = gpuN ? { shadow: prof.gpu.shadow / gpuN, scene: prof.gpu.scene / gpuN, post: prof.gpu.post / gpuN } : null;
    const gpuMs = g ? g.shadow + g.scene + g.post : 0;
    // Verdict: the main thread busy for most of the frame = CPU bound; otherwise the GPU (or vsync).
    let bound: string;
    if (frameMs < 17.5 && wait > 2) bound = 'vsync-limited (fine)';
    else if (busy > frameMs * 0.8) bound = 'CPU-bound (main thread)';
    else if (g && gpuMs > frameMs * 0.75) bound = 'GPU-bound';
    else if (g) bound = `idle ${wait.toFixed(0)} ms, GPU ${gpuMs.toFixed(0)} ms`;
    else bound = `GPU-bound? idle ${wait.toFixed(0)} ms`;
    const info = this.view.renderer.info;
    const r = this.view.renderer;
    r.getDrawingBufferSize(this.size);
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
    const sim = this.sim;
    let peds = 0;
    let cops = 0;
    for (const p of sim.peds) {
      if (!p.alive) continue;
      peds++;
      if (p.role === 'cop') cops++;
    }
    const shadows = prof.shadowRenders - this.shadowAt;
    this.shadowAt = prof.shadowRenders;
    const farNow = this.view.cityShadow?.farRenders ?? 0;
    const far = farNow - this.farAt;
    this.farAt = farNow;
    const f = (x: number) => x.toFixed(1).padStart(5);
    const gs = (k: 'shadow' | 'scene' | 'post') => (g ? ` g${g[k].toFixed(1)}` : '').padEnd(7);
    const short: Record<SimSection, string> = { traffic: 'traf', peds: 'peds', police: 'cops', vehicles: 'cars', detection: 'seen', player: 'you', spawning: 'spawn', other: 'misc' };
    const simLine = SIM_SECTIONS.map((k) => [k, this.simAcc[k] / n] as const)
      .filter(([, v]) => v >= 0.05)
      .sort((x, y) => y[1] - x[1])
      .map(([k, v]) => `${short[k]} ${v.toFixed(1)}`)
      .join(' ');
    const col = (l: string, r: string) => l.padEnd(26) + r;
    const lines = [
      `${(1000 / frameMs).toFixed(0)} fps ${frameMs.toFixed(1)} ms (worst ${this.worst.ms.toFixed(0)})  ${bound}`,
      col(`sim   ${f(a('sim'))} x${(this.stepsAcc / n).toFixed(2)} (max ${this.maxSteps})`, `scene ${f(a('scene'))}${gs('scene')}`),
      col(`view  ${f(a('view'))}`, `post  ${f(a('post'))}${gs('post')}`),
      col(`shad  ${f(a('shadow'))}${gs('shadow')}`, `hud   ${f(a('hud'))}`),
      col(`other ${f(a('other'))}`, `idle  ${f(wait)}` + (g ? ` gpu ${gpuMs.toFixed(1)}` : prof.hasGpuTimer ? ' gpu ...' : ' gpu n/a')),
      ` sim: ${simLine || '-'}`,
      `worst: ${this.worst.split}`,
      `compiles in play ${shaderWatch.counts.play}` + (this.compiles ? ` (last ${((performance.now() - this.lastCompile) / 1000).toFixed(0)} s ago)` : '') + ` (load ${shaderWatch.counts.load}, bg ${shaderWatch.counts.background})  shadow maps ${(shadows / secs).toFixed(0)}/s`,
      `draws ${(this.calls / n).toFixed(0)} tris ${(this.tris / n / 1e6).toFixed(2)}M prog ${info.programs?.length ?? 0} geo ${info.memory.geometries} tex ${info.memory.textures}` + (mem ? ` heap ${(mem.usedJSHeapSize / 1048576).toFixed(0)}M` : ''),
      bootLine(),
      `peds ${peds} cars ${sim.vehicles.length} cops ${sim.police.size}+${cops}${sim.heli ? '+heli' : ''} fx ${sim.sparks.length + sim.tracers.length + sim.explosions.length}` +
        (this.view.cityShadow ? ` far ${(far / secs).toFixed(0)}/s` : '') + `  ${this.size.x}x${this.size.y}@${r.getPixelRatio().toFixed(2)}`,
    ];
    if (this.census.length) {
      const m = (t: number) => `${(t / 1e6).toFixed(2)}M`.padStart(6);
      lines.push(`${'by group'.padEnd(17)} main draws/tris   shadow`);
      for (const c of this.census) lines.push(`${c.cat.padEnd(17)}${String(Math.round(c.draws)).padStart(5)} ${m(c.tris)}  ${String(Math.round(c.shadowDraws)).padStart(5)} ${m(c.shadowTris)}`);
    }
    // One frame's census per report (it labels every draw, so not every frame).
    if (!this.censusBusy) {
      this.censusBusy = true;
      this.view
        .drawStats(1, 2, true)
        .then((r) => (this.census = categoryTotals(r)))
        .catch(() => undefined)
        .finally(() => (this.censusBusy = false));
    }
    this.text.textContent = lines.join('\n');
    // (a throw here used to skip resetWindow: the world lines froze at their last good values
    // while the top lines averaged over an ever-growing window)
    try {
      this.world.textContent = this.worldLines().join('\n');
    } catch (e) {
      this.world.textContent = `world lines failed: ${e instanceof Error ? e.message : String(e)}`;
    }
    Object.assign(this.stats, {
      fps: 1000 / frameMs, frameMs, worstMs: this.worst.ms, bound, sim: a('sim'), view: a('view'), shadow: a('shadow'), scene: a('scene'), post: a('post'), hud: a('hud'), other: a('other'), wait,
      steps: this.stepsAcc / n, calls: this.calls / n, tris: this.tris / n, programs: info.programs?.length ?? 0, gpu: gpuMs,
    });
    this.resetWindow();
  }

  private worldLines(): string[] {
    const sim = this.sim;
    const p = sim.player;
    const pv = sim.playerVehicle;
    const x = sim.px;
    const z = sim.pz;
    const city = sim.city;
    let bx = 0;
    let bz = 0;
    for (let i = 0; i < city.roadsX.length; i++) if (x > city.roadsX[i].c) bx = i;
    for (let j = 0; j < city.roadsZ.length; j++) if (z > city.roadsZ[j].c) bz = j;
    const heading = pv ? pv.heading : p.heading;
    const sp = pv ? Math.hypot(pv.vx, pv.vz) : Math.hypot(p.vx, p.vz);
    const hrs = (sim.clock * 24 + 24) % 24;
    const hh = Math.floor(hrs);
    const mm = Math.floor((hrs - hh) * 60);
    const w = sim.weather;
    const wt = sim.wanted;
    const deg = ((((heading * 180) / Math.PI) % 360) + 360) % 360;
    const out = [
      `pos ${x.toFixed(1)} ${(pv ? pv.y : p.y).toFixed(1)} ${z.toFixed(1)} hdg ${deg.toFixed(0)}° ${(sp * 3.6).toFixed(0)} km/h`,
      `block ${bx},${bz} ${city.districtAt(x, z).name}  ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}  ${w.kind}${w.kind !== 'clear' ? ` ${(w.intensity * 100).toFixed(0)}%` : ''}`,
      `stars ${wt.stars} heat ${wt.heat.toFixed(0)}` +
        (wt.stars > 0 ? ` ${wt.seen ? 'seen' : 'searching'}${sim.liveFix ? ' fix' : ''}${sim.anonymous ? ' anon' : ''} escape ${(wt.escapeProgress * 100).toFixed(0)}%` : ''),
    ];
    if (pv) {
      const d = pv.damage;
      const flats = ['FL', 'FR', 'RL', 'RR'].filter((_, i) => pv.flats & (1 << i)).join(' ');
      out.push(
        `${pv.spec.kind} ${pv.health.toFixed(0)}/${pv.spec.maxHealth} front ${d.front.toFixed(0)} rear ${d.rear.toFixed(0)} L ${d.left.toFixed(0)} R ${d.right.toFixed(0)}` +
          `${flats ? ` flat ${flats}` : ''}${pv.glass ? ` glass ${pv.glass.toString(2).padStart(4, '0')}` : ''} fuel ${(pv.fuel * 100).toFixed(0)}%${pv.leak ? ' leak' : ''}${pv.burning > 0 ? ' FIRE' : ''}`,
      );
    }
    return out;
  }

  private drawSpark(now: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.clearRect(0, 0, W, H);
    // 0..50 ms scale; guides at 16.7 (60 fps) and 33.3 (30 fps).
    const yOf = (ms: number) => H - Math.min(ms, 50) * (H / 50);
    ctx.fillStyle = 'rgba(255,255,255,.06)';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(120,255,160,.45)';
    ctx.beginPath();
    ctx.moveTo(0, yOf(16.7));
    ctx.lineTo(W, yOf(16.7));
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,200,90,.4)';
    ctx.beginPath();
    ctx.moveTo(0, yOf(33.3));
    ctx.lineTo(W, yOf(33.3));
    ctx.stroke();
    const n = Math.min(this.ringN, 1024);
    ctx.strokeStyle = '#cfe';
    ctx.beginPath();
    let first = true;
    for (let k = n - 1; k >= 0; k--) {
      const i = (this.ringN - 1 - k) & 1023;
      const age = now - this.ringT[i];
      if (age > SPARK_SECS * 1000) continue;
      const x = W - (age / (SPARK_SECS * 1000)) * W;
      const y = yOf(this.ring[i]);
      if (first) ctx.moveTo(x, y), (first = false);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  private float(text: string, x: number, y: number, z: number, color: string): void {
    if (this.floaters.length >= 16) this.floaters.shift()!.el.remove();
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText = `position:absolute;left:0;top:0;pointer-events:none;z-index:7;font:bold 12px ui-monospace,Menlo,Consolas,monospace;color:${color};text-shadow:0 1px 2px #000,0 0 3px #000;white-space:nowrap;will-change:transform`;
    this.el.parentElement?.appendChild(el);
    this.floaters.push({ el, x, y, z, t: 0 });
  }

  private updateFloaters(dt: number): void {
    if (!this.floaters.length) return;
    const cam = this.view.camera;
    const W = window.innerWidth;
    const H = window.innerHeight;
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.t += dt;
      if (f.t > 1.6) {
        f.el.remove();
        this.floaters.splice(i, 1);
        continue;
      }
      this.v.set(f.x, f.y + f.t * 0.6, f.z).project(cam);
      const off = this.v.z > 1 || Math.abs(this.v.x) > 1.1 || Math.abs(this.v.y) > 1.1;
      f.el.style.opacity = off ? '0' : String(Math.min(1, 2.2 - f.t * 1.4));
      f.el.style.transform = `translate(${((this.v.x + 1) / 2) * W}px, ${((1 - this.v.y) / 2) * H}px) translate(-50%, -100%)`;
    }
  }
}

/** Boot breadcrumbs (bootTrail.ts): where this start got to, and where the last crash stopped. */
function bootLine(): string {
  if (!boot) return 'boot: -';
  const last = boot.last;
  const crash = boot.crash?.crumbs[boot.crash.crumbs.length - 1];
  return `boot: ${last ? crumbText(last) : '-'}` + (crash ? ` | last crash: ${crumbText(crash)}` : '') + (boot.skips.length ? ` | off: ${boot.skips.join(',')}` : '');
}
