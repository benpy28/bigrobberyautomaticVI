import { it } from 'vitest';
import { PeopleRendererHD } from '../src/render/peopleHD';
import type { PersonDraw, Pose } from '../src/render/people';

/**
 * Ultra people: CPU cost of animating and packing a crowd (not part of the normal run):
 *   PERF=1 npx vitest run tests/peopleanim.measure.test.ts
 * 100 people (walkers at several speeds, runners, idlers, talkers, cowering, dead) spread from 2 to
 * 150 m from the camera, the way a busy Ultra street looks; prints ms per frame for the whole
 * begin/add/end (animation, IK, ragdolls, instance packing).
 */
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined>; stdout: { write(s: string): void } } }).process;

it.skipIf(!env.env.PERF)('people animation cost', async () => {
  const N = Number(env.env.PERF_N ?? 100);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = new PeopleRendererHD(undefined, N + 20) as any;
  const people: (PersonDraw & { vx: number; vz: number })[] = [];
  for (let i = 0; i < N; i++) {
    const d = i === 0 ? 0 : 2 + Math.pow(i / N, 1.6) * 148;
    const a = i * 2.399;
    const kind = i % 20;
    let pose: Pose = 'walk', speed = 1.1 + (i % 5) * 0.15, mode: string | undefined;
    if (kind === 1 || kind === 2) speed = 3.2 + (i % 3) * 1.6; // running
    else if (kind >= 3 && kind <= 5) speed = 0; // idling / fidgeting
    else if (kind === 6) (speed = 0), (pose = 'cower'), (mode = 'cower');
    else if (kind === 7) (speed = 0), (pose = 'dead');
    else if (kind === 8) (speed = 0), (pose = 'phone');
    const h = a + 1.3;
    people.push({
      x: Math.sin(a) * d, y: 0, z: 5 + Math.cos(a) * d - 5, heading: h, phase: 0, speed, pose, mode,
      shirt: 0x4a6a8a + i * 97, pants: 0x2b3e5c, skin: 0xe0ac69, hat: null, gun: false, gunSize: 1, deadTime: 0,
      face: 1000 + i * 7, vx: Math.sin(h) * speed, vz: Math.cos(h) * speed,
    } as PersonDraw & { vx: number; vz: number });
  }
  const dt = 1 / 60;
  const frame = () => {
    r.dt = dt;
    r.time += dt;
    r.frame = (r.frame ?? 0) + 1;
    for (const c of r.crowds.flat()) c.begin();
    for (const p of people) {
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      if (p.pose === 'dead') p.deadTime += dt;
      r.add(p);
    }
    r.end();
  };
  // time spent in pose() (animation proper) vs the rest (instance packing, attachments)
  let poseT = 0;
  const pose0 = r.pose.bind(r);
  r.pose = (...a: unknown[]) => {
    const t0 = performance.now();
    pose0(...a);
    poseT += performance.now() - t0;
  };
  for (let i = 0; i < 240; i++) frame();
  poseT = 0;
  const n = 600;
  const ts: number[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    frame();
    ts.push(performance.now() - t0);
  }
  ts.sort((a, b) => a - b);
  if (env.env.HEAP) {
    // where the garbage comes from (V8 sampling heap profiler)
    const name = 'node:inspector';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const insp: any = await import(/* @vite-ignore */ name);
    const ses = new insp.Session();
    ses.connect();
    const post = (m: string, a?: object) => new Promise<any>((res, rej) => ses.post(m, a ?? {}, (e: unknown, r: unknown) => (e ? rej(e) : res(r)))); // eslint-disable-line @typescript-eslint/no-explicit-any
    await post('HeapProfiler.startSampling', { samplingInterval: 256, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    for (let i = 0; i < 120; i++) frame();
    const { profile } = await post('HeapProfiler.stopSampling');
    const self = new Map<string, number>();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const walk = (n: any) => {
      const sz = n.selfSize as number;
      if (sz) {
        const k = `${n.callFrame.functionName || '(anon)'} ${String(n.callFrame.url).split('/').pop()}:${n.callFrame.lineNumber + 1}`;
        self.set(k, (self.get(k) ?? 0) + sz);
      }
      for (const c of n.children) walk(c);
    };
    walk(profile.head);
    const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, 25);
    for (const [k, v] of top) env.stdout.write(`  ${(v / 120 / 1024).toFixed(1)} KB/frame  ${k}\n`);
  }
  // garbage made per frame (rough: heap growth over a short run without a collection in it)
  const mem = (globalThis as unknown as { process: { memoryUsage(): { heapUsed: number } } }).process;
  let best = Infinity;
  for (let k = 0; k < 5; k++) {
    const h0 = mem.memoryUsage().heapUsed;
    for (let i = 0; i < 10; i++) frame();
    const d = mem.memoryUsage().heapUsed - h0;
    if (d > 0) best = Math.min(best, d / 10);
  }
  env.stdout.write(`\npeople anim: ~${(best / 1024).toFixed(1)} KB garbage per frame\n`);
  const mean = ts.reduce((a, b) => a + b, 0) / n;
  env.stdout.write(`\npeople anim: ${N} people, mean ${mean.toFixed(3)} ms/frame, median ${ts[n >> 1].toFixed(3)}, p95 ${ts[Math.floor(n * 0.95)].toFixed(3)}, per person ${(mean / N * 1000).toFixed(1)} us; pose() ${(poseT / n).toFixed(3)} ms/frame\n`);
}, 300000);
