/**
 * Step-time harness: moves the player fast across the city (a car driven kinematically along the road
 * graph, a runner, or teleport jumps between districts) in a full Simulation and records how long
 * every `step` takes, split by the sim's own profiler sections.
 */
import { Simulation, type SimSection } from '../../src/game/simulation';
import { emptyInput } from '../../src/core/input';
import { Rng } from '../../src/core/rng';

export const DT = 1 / 60;
export type BenchMode = 'drive' | 'run' | 'teleport';

export interface BenchResult {
  mode: BenchMode;
  seed: number;
  steps: number[];
  /** Per section, the worst single-step time. */
  worst: Record<string, number>;
  /** The slowest steps with their section split. */
  slow: { t: number; ms: number; parts: Record<string, number> }[];
}

/**
 * Process CPU time in ms (user + system), not wall time: on a loaded machine wall time is mostly
 * other processes. (CPU=0 in the environment switches to wall time.)
 */
const proc = (globalThis as unknown as { process: { hrtime(): [number, number]; cpuUsage(): { user: number; system: number }; env: Record<string, string | undefined> } }).process;
export const clock = proc.env.CPU === '0'
  ? (): number => {
    const [s, ns] = proc.hrtime();
    return s * 1000 + ns / 1e6;
  }
  : (): number => {
    const c = proc.cpuUsage();
    return (c.user + c.system) / 1000;
  };

/**
 * Move the player fast through `sim` for `seconds`, calling `each` after every step with its time.
 * drive: a supercar slid along the road graph at `speed` (preferring straight on, so it crosses the map);
 * run: the player on foot along the same roads; teleport: a jump to a random junction every 10 s.
 */
export function drivePlayer(sim: Simulation, seed: number, mode: BenchMode, seconds: number, speed: number, each: (i: number, ms: number) => void, before?: () => void): void {
  const rng = new Rng(seed * 13 + 5);
  const g = sim.city.traffic;
  const input = emptyInput();
  let car = null as ReturnType<Simulation['spawnVehicle']> | null;
  let a = g.nearest(sim.px, sim.pz);
  let b = g.neighbours(a)[0];
  let s = 0;
  if (mode === 'drive') {
    const n = g.nodes[a];
    car = sim.spawnVehicle('supercar', n.x, n.z, 0);
    car.driver = 'player';
    sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
    sim.lastVehicleId = car.id;
  }
  const total = Math.round(seconds / DT);
  for (let i = 0; i < total; i++) {
    if (mode === 'teleport') {
      if (i % 600 === 0) {
        const n = g.nodes[rng.int(0, g.nodes.length - 1)];
        sim.player.x = n.x + 6;
        sim.player.z = n.z + 6;
      }
    } else {
      s += speed * DT;
      for (;;) {
        const A = g.nodes[a];
        const B = g.nodes[b];
        const len = Math.hypot(B.x - A.x, B.z - A.z) || 1;
        if (s < len) break;
        s -= len;
        const prev = a;
        a = b;
        const nb = g.neighbours(a).filter((k) => k !== prev);
        const dx = g.nodes[a].x - g.nodes[prev].x;
        const dz = g.nodes[a].z - g.nodes[prev].z;
        const straight = nb.find((k) => {
          const ex = g.nodes[k].x - g.nodes[a].x;
          const ez = g.nodes[k].z - g.nodes[a].z;
          return (ex * dx + ez * dz) / ((Math.hypot(ex, ez) || 1) * (Math.hypot(dx, dz) || 1)) > 0.9;
        });
        b = straight !== undefined && rng.chance(0.85) ? straight : nb.length ? nb[rng.int(0, nb.length - 1)] : prev;
      }
      const A2 = g.nodes[a];
      const B2 = g.nodes[b];
      const l2 = Math.hypot(B2.x - A2.x, B2.z - A2.z) || 1;
      const f = Math.min(1, s / l2);
      const x = A2.x + (B2.x - A2.x) * f;
      const z = A2.z + (B2.z - A2.z) * f;
      const h = Math.atan2(B2.x - A2.x, B2.z - A2.z);
      if (car) {
        car.x = x;
        car.z = z;
        car.heading = h;
        car.vx = Math.sin(h) * speed;
        car.vz = Math.cos(h) * speed;
        car.health = car.spec.maxHealth;
      } else {
        sim.player.x = x;
        sim.player.z = z;
      }
    }
    sim.player.health = 100;
    sim.death = null;
    before?.();
    const t0 = clock();
    sim.step(input, DT);
    each(i, clock() - t0);
  }
}

export function runBench(seed: number, mode: BenchMode, seconds: number, speed = mode === 'run' ? 8 : 50): BenchResult {
  const sim = new Simulation(seed);
  let parts: Record<string, number> = {};
  sim.profiler = { now: clock, add: (sec: SimSection, ms: number) => { parts[sec] = (parts[sec] ?? 0) + ms; } };
  const res: BenchResult = { mode, seed, steps: [], worst: {}, slow: [] };
  drivePlayer(sim, seed, mode, seconds, speed, (i, ms) => {
    res.steps.push(ms);
    for (const k in parts) res.worst[k] = Math.max(res.worst[k] ?? 0, parts[k]);
    if (ms > 4) res.slow.push({ t: i * DT, ms, parts });
  }, () => { parts = {}; });
  res.slow.sort((p, q) => q.ms - p.ms);
  res.slow.length = Math.min(res.slow.length, 12);
  return res;
}

export function pct(xs: number[], p: number): number {
  const s = [...xs].sort((u, v) => u - v);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
}

export function summarise(r: BenchResult): string {
  const st = r.steps;
  const over = (ms: number) => st.filter((x) => x > ms).length;
  const fmt = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => `${k}=${v.toFixed(1)}`).join(' ');
  const mean = st.reduce((u, v) => u + v, 0) / st.length;
  return `${r.mode} seed ${r.seed}: mean ${mean.toFixed(2)} p50 ${pct(st, 0.5).toFixed(2)} p99 ${pct(st, 0.99).toFixed(2)} p999 ${pct(st, 0.999).toFixed(2)} max ${Math.max(...st).toFixed(1)} ms; >4ms ${over(4)} >8ms ${over(8)} >16ms ${over(16)}\n  worst by section: ${fmt(r.worst)}\n  slowest: ${r.slow.slice(0, 5).map((q) => `t=${q.t.toFixed(1)} ${q.ms.toFixed(1)}ms [${fmt(q.parts)}]`).join('\n           ')}`;
}
