import { it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';

/**
 * How lively the streets look (not part of the normal run):
 *   LIFE=1 npx vitest run tests/streetlife.measure.test.ts --silent=false
 * Counts people within 60 m, moving cars within 120 m and parked cars within 60 m around the player,
 * (a) right after teleports to the survey spots (seed 9393's picks), (b) after walking / driving a minute.
 */
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined>; stderr: { write(s: string): void } } }).process;
const DT = 1 / 60;

function counts(sim: Simulation) {
  let peds = 0, moving = 0, parked = 0, anyCar = 0;
  for (const p of sim.peds) if (p.alive && p.role === 'civ' && !p.post && Math.hypot(p.x - sim.px, p.z - sim.pz) < 60) peds++;
  for (const v of sim.vehicles) {
    const d = Math.hypot(v.x - sim.px, v.z - sim.pz);
    const sp = Math.hypot(v.vx, v.vz);
    if (d < 120 && sp > 1 && v.driver === 'npc') moving++;
    if (d < 60 && sim.parked.has(v.id)) parked++;
    if (d < 120 && v.driver === 'npc') anyCar++;
  }
  return { peds, moving, cars120: anyCar, parked, totalPeds: sim.peds.filter((p) => p.role === 'civ' && !p.post).length, posted: sim.peds.filter((p) => !!p.post).length, traffic: sim.traffic.size, parkedAll: sim.parked.size };
}

it.skipIf(!env.env.LIFE)('street life', () => {
  const seed = Number(env.env.SEED ?? 1);
  const sim = new Simulation(seed);
  sim.clock = 0.45;
  const step = (s: number, yaw = 0) => { for (let i = 0; i < s * 60; i++) sim.step({ ...emptyInput(), cameraYaw: yaw }, DT); };
  step(5);
  env.stderr.write(`\nstart (5 s): ${JSON.stringify(counts(sim))}\n`);
  // Survey: same picks as survey2.cjs (rng 9393).
  let r = 9393;
  const rnd = () => { r = (r * 1103515245 + 12345) % 2147483648; return r / 2147483648; };
  const ns = sim.city.peds.nodes;
  for (let k = 0; k < 8; k++) {
    const pick = rnd(), yaw = rnd() * Math.PI * 2; rnd();
    const n = ns[Math.floor(pick * ns.length)];
    const a = pick * 977 % 6.283;
    const x = n.x + Math.sin(a) * 6, z = n.z + Math.cos(a) * 6;
    sim.player.x = x; sim.player.z = z; sim.player.y = sim.city.groundHeight(x, z); sim.player.vx = 0; sim.player.vz = 0;
    if (env.env.FILL) sim.fillAround();
    const out: string[] = [];
    for (const t of [0.5, 3, 10, 30]) {
      step(t - (out.length ? [0.5, 3, 10, 30][out.length - 1] : 0), yaw);
      out.push(`${t}s ${JSON.stringify(counts(sim))}`);
    }
    env.stderr.write(`spot ${k} ${sim.city.districtAt(x, z).name}:\n  ${out.join('\n  ')}\n`);
  }
  // Normal play: walk / drive along the graph for a minute (no teleport).
  for (const [graph, speed] of [['peds', 1.6], ['traffic', 12]] as const) {
    const s2 = new Simulation(seed);
    s2.clock = 0.45;
    s2.fillAround();
    const g = graph === 'peds' ? s2.city.peds : s2.city.traffic;
    let from = g.nearest(s2.px, s2.pz);
    let to = g.neighbours(from)[0];
    let prevDir = 0;
    for (let i = 0; i < 60 * 60; i++) {
      const n = g.nodes[to];
      const dx = n.x - s2.player.x, dz = n.z - s2.player.z;
      const d = Math.hypot(dx, dz);
      if (d < 1) {
        const nb = g.neighbours(to).filter((k) => k !== from);
        from = to;
        to = nb.length ? nb[(i >> 4) % nb.length] : g.neighbours(to)[0];
        continue;
      }
      prevDir = Math.atan2(dx, dz);
      s2.player.x += (dx / d) * speed * DT;
      s2.player.z += (dz / d) * speed * DT;
      s2.player.y = s2.city.groundHeight(s2.player.x, s2.player.z);
      s2.step({ ...emptyInput(), cameraYaw: prevDir }, DT);
      if (i % 600 === 599) env.stderr.write(`${graph} ${(i + 1) / 60}s ${s2.city.districtAt(s2.px, s2.pz).name} ${JSON.stringify(counts(s2))}\n`);
    }
  }
}, 900000);
