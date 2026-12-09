/**
 * A seeded tank rampage for tuning the wanted level and the police response to it: a bot steals
 * a tank from Fort Bayview, drives out of the gate and round the city on the road graph, shelling
 * the nearest vehicle it can see every reload (police first) and running down whoever is in the
 * way. It logs every crime raised, how (and whether) it reached the police, where the heat came
 * from and where it was clipped, plus how closely the police engaged.
 */
import { Simulation } from '../../src/game/simulation';
import { emptyInput, InputFrame } from '../../src/core/input';
import { planRoute, Route } from '../../src/ai/navigation';
import { Rng } from '../../src/core/rng';
import { CHASE_CRIMES, CRIME_HEAT, Crime, STAR_THRESHOLDS } from '../../src/systems/wanted';
import { wrapAngle } from '../../src/core/math';
import type { Report } from '../../src/systems/detection';

export const DT = 1 / 60;

export interface TankRunResult {
  seed: number;
  seconds: number;
  /** Seconds after taking the tank that the stars first reached 5 and 6 (-1: never). */
  at5: number;
  at6: number;
  maxStars: number;
  /** Stars every 10 s after taking the tank. */
  starTrace: number[];
  /** Heat every 10 s. */
  heatTrace: number[];
  /** Crimes raised (sim.crime) by type. */
  raised: Partial<Record<Crime, number>>;
  /** Of those, how many reached the police, by type, and how (police / cctv / witness, heard-only). */
  reported: Partial<Record<Crime, number>>;
  sources: Record<string, number>;
  /** Heat added by reported crimes, by type, and heat lost to the chase-crime cap. */
  heatBy: Partial<Record<Crime, number>>;
  clippedByChaseCap: number;
  /** Heat from being watched (the pursuit creep). */
  pursuitHeat: number;
  /** Crimes raised but never reported by the end. */
  unreported: number;
  /** Seconds anonymous while wanted. */
  anonymousTime: number;
  /** Shells fired, vehicles destroyed (all / police), people killed. */
  shells: number;
  destroyed: number;
  policeDestroyed: number;
  kills: number;
  /** Seconds with a police vehicle or officer within 60 m, and with a live fix. */
  policeNear: number;
  fixTime: number;
  /** Roadblocks / barricades the tank came within 25 m of. */
  roadblocksMet: number;
  roadblocksSet: number;
  /** Explosive rounds fired at the tank by police / soldiers on foot, and those that hit it. */
  launcherShots: number;
  launcherHits: number;
  /** Most helicopters up at once (police + army). */
  maxHelis: number;
  /** Seconds spent at exactly 4 stars. */
  at4For: number;
  /** Mean distance to the nearest police vehicle (any mode) while wanted. */
  meanGap: number;
  died: boolean;
  /** Damage the tank took (god mode tops it up). */
  tankDamage: number;
  /** Longest time the bot sat still. */
  stuck: number;
}

/** Simple pure-pursuit steering towards (x, z). */
function steerTo(sim: Simulation, x: number, z: number): Partial<InputFrame> {
  const v = sim.playerVehicle!;
  const want = Math.atan2(x - v.x, z - v.z);
  const err = wrapAngle(want - v.heading);
  return { moveX: -Math.max(-1, Math.min(1, err * 2)), moveZ: Math.abs(err) > 1.2 ? 0.4 : 1 };
}

export function runTankRampage(seed: number, seconds: number, opts: { trace?: (s: string) => void; godMode?: boolean; fireGap?: number } = {}): TankRunResult {
  const sim = new Simulation(seed);
  const rng = new Rng(seed * 13 + 5);
  const base = sim.city.base!;
  const tank = sim.vehicles.find((v) => v.spec.kind === 'tank')!;
  const r: TankRunResult = {
    seed, seconds: 0, at5: -1, at6: -1, maxStars: 0, starTrace: [], heatTrace: [], raised: {}, reported: {}, sources: {}, heatBy: {},
    clippedByChaseCap: 0, pursuitHeat: 0, unreported: 0, anonymousTime: 0, shells: 0, destroyed: 0, policeDestroyed: 0, kills: 0,
    policeNear: 0, fixTime: 0, roadblocksMet: 0, roadblocksSet: 0, launcherShots: 0, launcherHits: 0, maxHelis: 0, meanGap: -1, died: false, tankDamage: 0, stuck: 0, at4For: 0,
  };
  // Instrumentation: what was raised, what reached the police, where the heat went.
  const crime0 = sim.crime.bind(sim);
  sim.crime = ((c: Crime, ...rest: unknown[]) => {
    r.raised[c] = (r.raised[c] ?? 0) + 1;
    (crime0 as (c: Crime, ...a: unknown[]) => void)(c, ...rest);
  }) as typeof sim.crime;
  const w = sim.wanted;
  const commit0 = w.commit.bind(w);
  w.commit = (c: Crime, ...rest: unknown[]) => {
    const h0 = w.heat;
    (commit0 as (c: Crime, ...a: unknown[]) => void)(c, ...rest);
    const got = w.heat - h0;
    r.reported[c] = (r.reported[c] ?? 0) + 1;
    r.heatBy[c] = (r.heatBy[c] ?? 0) + got;
    if (CHASE_CRIMES.has(c)) r.clippedByChaseCap += Math.max(0, CRIME_HEAT[c] * w.heatMult - got);
  };
  const update0 = w.update.bind(w);
  w.update = (...a: Parameters<typeof w.update>) => {
    const h0 = w.heat;
    update0(...a);
    if (w.heat > h0) r.pursuitHeat += w.heat - h0;
  };
  const apply0 = (sim as unknown as { applyReport: (rep: Report) => void }).applyReport.bind(sim);
  (sim as unknown as { applyReport: (rep: Report) => void }).applyReport = (rep: Report) => {
    const k = `${rep.source}${rep.described ? '' : '(heard)'}`;
    r.sources[k] = (r.sources[k] ?? 0) + rep.incidents.length;
    apply0(rep);
  };
  sim.bus.on('vehicleDestroyed', (e) => {
    r.destroyed++;
    if (sim.police.has(e.vehicleId)) r.policeDestroyed++;
  });
  sim.bus.on('pedKilled', () => r.kills++);
  sim.bus.on('playerWasted', () => (r.died = true));
  // Launcher rounds at the tank.
  sim.bus.on('policeLauncher', (e) => {
    r.launcherShots++;
    if (e.hit) r.launcherHits++;
  });

  // Get in: the garrison's alarm is three stars, the tank four.
  sim.player.x = tank.x + 3;
  sim.player.z = tank.z;
  for (let i = 0; i < 30; i++) sim.step(emptyInput(), DT);
  sim.step({ ...emptyInput(), interact: true }, DT);
  for (let i = 0; i < 120 && sim.playerVehicle !== tank; i++) {
    sim.player.health = 100;
    sim.step(emptyInput(), DT);
  }
  if (sim.playerVehicle !== tank) throw new Error('could not get in the tank');
  const t0 = sim.time;
  opts.trace?.(`in the tank at ${t0.toFixed(1)}s ★${w.stars} heat ${w.heat.toFixed(0)}`);

  let route: Route | null = null;
  let wp = 0;
  let goal = { x: 0, z: 0 };
  let leftBase = false;
  let atSpine = false;
  let gunCd = 0;
  let gapSum = 0;
  let gapN = 0;
  const met = new Set<number>();
  const setRb = new Set<number>();
  let stuckT = 0;
  let backUntil = -1;
  for (let i = 0; i < seconds * 60; i++) {
    const t = sim.time - t0;
    const v = sim.playerVehicle;
    if (!v || sim.death) {
      r.died = r.died || !!sim.death;
      break;
    }
    if (opts.godMode !== false) {
      // The bot never dies: we're measuring the police, not its driving.
      sim.player.health = 100;
      r.tankDamage += v.spec.maxHealth - v.health;
      v.health = v.spec.maxHealth;
    }
    let f: InputFrame = { ...emptyInput(), cameraYaw: v.heading };
    // Out of the gate first, then from junction to junction across the city.
    if (!leftBase) {
      // Onto the yard's spine road inside the gate first (the motor pool's sandbags sit between the
      // tanks and a straight line to the gate), then out.
      const gx = base.gate.x;
      const inside = Math.abs(v.x - gx) < 3 || atSpine;
      if (!inside) f = { ...f, ...steerTo(sim, gx, base.gate.z + 12) };
      else {
        atSpine = true;
        f = { ...f, ...steerTo(sim, gx, base.gate.z - 14) };
      }
      if (Math.hypot(v.x - gx, v.z - (base.gate.z - 14)) < 6) leftBase = true;
    } else {
      if (!route || Math.hypot(v.x - goal.x, v.z - goal.z) < 25) {
        const nodes = sim.city.traffic.nodes;
        for (let k = 0; k < 200; k++) {
          const n = nodes[rng.int(0, nodes.length - 1)];
          const d = Math.hypot(n.x - v.x, n.z - v.z);
          if (d > 200 && d < 500) {
            goal = { x: n.x, z: n.z };
            break;
          }
        }
        route = planRoute(sim.city, v, goal.x, goal.z, 3.5);
        wp = 0;
      }
      // A tank turns on the spot: just aim at the next point of the route (it flattens what's in the way).
      const pts = route.pts;
      while (wp < pts.length - 1 && Math.hypot(pts[wp].x - v.x, pts[wp].z - v.z) < 9) wp++;
      f = { ...f, ...steerTo(sim, pts[wp].x, pts[wp].z) };
    }
    stuckT = Math.hypot(v.vx, v.vz) < 0.8 ? stuckT + DT : 0;
    r.stuck = Math.max(r.stuck, stuckT);
    if (stuckT > 2 && t > backUntil + 1) backUntil = t + 1.5;
    if (t < backUntil) {
      f = { ...f, moveZ: -1, moveX: -f.moveX };
      route = null;
    }
    // The gun: the nearest vehicle in sight (police first), else a group of people.
    gunCd = Math.max(0, gunCd - DT);
    if (gunCd === 0 && leftBase) {
      let best: { x: number; y: number; z: number } | null = null;
      let bestD = Infinity;
      for (const o of sim.vehicles) {
        if (o === v || !o.alive || o.spec.body === 'boat') continue;
        const d = Math.hypot(o.x - v.x, o.z - v.z);
        if (d < 14 || d > 110) continue;
        const score = d * (sim.police.has(o.id) ? 0.5 : 1);
        if (score >= bestD || !sim.city.lineOfSight(v.x, v.z, o.x, o.z)) continue;
        bestD = score;
        best = { x: o.x, y: o.y + 0.8, z: o.z };
      }
      if (!best) {
        for (const p of sim.peds) {
          if (!p.alive) continue;
          const d = Math.hypot(p.x - v.x, p.z - v.z);
          if (d < 14 || d > 60 || d >= bestD || !sim.city.lineOfSight(v.x, v.z, p.x, p.z)) continue;
          bestD = d;
          best = { x: p.x, y: p.y + 0.3, z: p.z };
        }
      }
      if (best) {
        const yaw = Math.atan2(best.x - v.x, best.z - v.z);
        const ox = v.x + Math.sin(yaw) * 4.5;
        const oz = v.z + Math.cos(yaw) * 4.5;
        const pitch = Math.atan2(best.y - (v.y + 2.1), Math.hypot(best.x - ox, best.z - oz));
        f = { ...f, firePressed: true, fire: true, aimYaw: yaw, aimPitch: pitch };
        gunCd = Math.max(2.6, opts.fireGap ?? 2.6);
        r.shells++;
      }
    }
    sim.step(f, DT);
    // Engagement.
    let nearest = Infinity;
    for (const [id, u] of sim.police) {
      const pv = sim.vehicleById(id);
      if (!pv || !pv.alive) continue;
      nearest = Math.min(nearest, Math.hypot(pv.x - sim.px, pv.z - sim.pz));
      if (u.mode === 'roadblock') setRb.add(id);
      if (setRb.has(id) && !met.has(id) && Math.hypot(pv.x - sim.px, pv.z - sim.pz) < 25) met.add(id);
    }
    let footNear = Infinity;
    for (const p of sim.peds) if (p.alive && p.role === 'cop') footNear = Math.min(footNear, Math.hypot(p.x - sim.px, p.z - sim.pz));
    if (Math.min(nearest, footNear) < 60) r.policeNear += DT;
    if (sim.liveFix) r.fixTime += DT;
    if (nearest < Infinity && w.stars > 0) {
      gapSum += nearest;
      gapN++;
    }
    if (w.stars > 0 && sim.anonymous) r.anonymousTime += DT;
    let helis = sim.heli?.alive && sim.heli.y > 20 ? 1 : 0;
    for (const h of sim.milHelis) if (h.alive && !h.parked) helis++;
    r.maxHelis = Math.max(r.maxHelis, helis);
    r.maxStars = Math.max(r.maxStars, w.stars);
    if (w.stars === 4) r.at4For += DT;
    if (w.stars >= 5 && r.at5 < 0) r.at5 = t;
    if (w.stars >= 6 && r.at6 < 0) r.at6 = t;
    if (i % 600 === 0) {
      r.starTrace.push(w.stars);
      r.heatTrace.push(Math.round(w.heat));
      if (opts.trace) {
        const modes: Record<string, number> = {};
        for (const [id, u] of sim.police) {
          const pv = sim.vehicleById(id);
          if (!pv || !pv.alive) continue;
          const k = `${u.mode}${u.role ? '/' + u.role : ''}${u.crewOut ? '/out' : ''}`;
          modes[k] = (modes[k] ?? 0) + 1;
        }
        opts.trace(`   units ${JSON.stringify(modes)} cops on foot ${sim.peds.filter((p) => p.alive && p.role === 'cop').length}`);
      }
      opts.trace?.(`${t.toFixed(0)}s ★${w.stars} heat ${w.heat.toFixed(0)} (5★ at ${STAR_THRESHOLDS[5]}) fix=${sim.liveFix} anon=${sim.anonymous} units=${sim.police.size} near=${nearest.toFixed(0)}m v=${Math.hypot(v.vx, v.vz).toFixed(1)}m/s at ${v.x.toFixed(0)},${v.z.toFixed(0)}`);
    }
    r.seconds = t;
  }
  r.roadblocksSet = setRb.size;
  r.roadblocksMet = met.size;
  r.meanGap = gapN ? gapSum / gapN : -1;
  for (const inc of sim.detection.incidents.values()) if (!inc.reported) r.unreported++;
  return r;
}

export function describeTankRun(r: TankRunResult): string {
  const fmt = (o: object) => JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v as number)])));
  return [
    `seed ${r.seed} ${r.seconds.toFixed(0)}s max★${r.maxStars} 4★ for ${r.at4For.toFixed(0)}s at5=${r.at5.toFixed(0)} at6=${r.at6.toFixed(0)} died=${r.died}`,
    `  stars ${r.starTrace.join('')} heat ${r.heatTrace.join(',')}`,
    `  raised ${fmt(r.raised)}`,
    `  reported ${fmt(r.reported)} via ${fmt(r.sources)} unreported ${r.unreported}`,
    `  heat ${fmt(r.heatBy)} pursuit ${r.pursuitHeat.toFixed(0)} clipped(chase cap) ${r.clippedByChaseCap.toFixed(0)} anon ${r.anonymousTime.toFixed(0)}s`,
    `  shells ${r.shells} destroyed ${r.destroyed} (police ${r.policeDestroyed}) kills ${r.kills}`,
    `  police<60m ${r.policeNear.toFixed(0)}s fix ${r.fixTime.toFixed(0)}s gap ${r.meanGap.toFixed(0)}m roadblocks set ${r.roadblocksSet} met ${r.roadblocksMet} launcher ${r.launcherHits}/${r.launcherShots} helis max ${r.maxHelis}`,
    `  tank damage ${r.tankDamage.toFixed(0)} bot stuck max ${r.stuck.toFixed(1)}s`,
  ].join('\n');
}
