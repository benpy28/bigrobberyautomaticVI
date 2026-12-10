/**
 * Seeded chase scenarios for tuning the police: a bot getaway driver in a full
 * Simulation, with measurements of how the police behave.
 */
import { Simulation } from '../../src/game/simulation';
import { emptyInput, type InputFrame } from '../../src/core/input';
import { driveRoute, planRoute, Route } from '../../src/ai/navigation';
import { spawnPose } from '../../src/ai/traffic';
import { Rng } from '../../src/core/rng';
import { createPoliceUnit } from '../../src/ai/police';
import type { VehicleKind } from '../../src/vehicle/specs';
import { collisionCircles, speed } from '../../src/vehicle/vehicle';
import { PED_RADIUS } from '../../src/ai/peds';

export const DT = 1 / 60;

/** flat = flat out (the car's top speed), long straight-ish runs away from where you started. */
export type DriveStyle = 'flee' | 'evade' | 'slow' | 'park' | 'flat';

export interface ChaseResult {
  seed: number;
  stars: number;
  style: DriveStyle;
  /** Seconds until a police car first had eyes on the player (-1 = never). */
  firstSight: number;
  /** Seconds until stars hit 0 (-1 = never). */
  escapedAt: number;
  busted: boolean;
  /** The car caught fire (a person would bail out here). */
  wrecked: boolean;
  wasted: boolean;
  /** Most police cars active at once, and in the first 20 s. */
  maxUnits: number;
  unitsAt20: number;
  /** Seconds a pursuing car spent on the player's tail with a fix (within 60 m). */
  tailTime: number;
  /** Seconds with a live fix. */
  fixTime: number;
  /** Longest time a pursuing car sat still (< 1 m/s) while away from the player. */
  maxStuck: number;
  /** Police wall hits (impact > 6 m/s with no other car near). */
  wallCrashes: number;
  /** Cars that appeared within 60 m of the player and in line of sight. */
  visibleSpawns: number;
  /** Player health lost. */
  hurt: number;
  /** Mean distance to the nearest police car while they had a fix. */
  meanGap: number;
  seconds: number;
  maxStars: number;
  /** Longest time the getaway car sat still. */
  playerStuck: number;
  /** Health lost by cause (the function that hurt you). */
  causes: Record<string, number>;
  /** Pedestrians hit by a police car, by the star level at the time (needs civilians). */
  pedsHitByPolice: Record<number, number>;
  /** Police cars bumping other police cars (impact > 3 m/s) and police cars bumping civilian cars. */
  copCopHits: number;
  copCivHits: number;
  /** Seconds the helicopter was up, saw you, and saw you with no clear 3D line of sight from it (should be ~0). */
  heliUp: number;
  heliSees: number;
  heliSeesBlocked: number;
  /** Most pursuing cars within 40 m behind you in your lane at once (piling up). */
  maxPile: number;
  /** Distinct roles seen among pursuing units. */
  roles: string[];
  /** Fastest any police car went (m/s), and the getaway car. */
  copTop: number;
  playerTop: number;
  /** Seconds (whole run, fix or not) with a police car within 60 m. */
  near60: number;
  /** sim.blockStats / blockFirst at the end (roadblocks and barricades ordered, rejected, set up). */
  blocks: Record<string, number>;
  blockFirst: Record<string, number>;
  /** Seconds until the first roadblock or barricade was parked across a road (-1 = never). */
  firstBlockSet: number;
}

/** Put the player in a sedan on a street near the middle of the map. */
export function setupChase(seed: number, kind: VehicleKind = 'sedan'): { sim: Simulation; rng: Rng } {
  const sim = new Simulation(seed);
  const rng = new Rng(seed * 7 + 1);
  const g = sim.city.traffic;
  const near = g.nodes.map((n, i) => ({ i, d: Math.hypot(n.x - sim.px, n.z - sim.pz) })).filter((q) => q.d > 30 && q.d < 260);
  const a = near[rng.int(0, near.length - 1)].i;
  const b = g.neighbours(a)[rng.int(0, g.neighbours(a).length - 1)];
  const pose = spawnPose(sim.city, a, b, 0.5);
  // Clear the spot.
  sim.vehicles = sim.vehicles.filter((v) => Math.hypot(v.x - pose.x, v.z - pose.z) > 10);
  for (const id of [...sim.traffic.keys()]) if (!sim.vehicles.some((v) => v.id === id)) sim.traffic.delete(id);
  for (const id of [...sim.police.keys()]) if (!sim.vehicles.some((v) => v.id === id)) sim.police.delete(id);
  const car = sim.spawnVehicle(kind, pose.x, pose.z, pose.heading);
  car.driver = 'player';
  sim.mode = { mode: 'driving', vehicleId: car.id, timer: 0, jacking: false };
  sim.player.x = car.x;
  sim.player.z = car.z;
  sim.lastVehicleId = car.id;
  return { sim, rng };
}

/** Pick a road junction 250-600 m away, in the city (flat out: 500-1000 m, nearly straight ahead). */
function farGoal(sim: Simulation, rng: Rng, fromX: number, fromZ: number, heading?: number, far = false): { x: number; z: number } {
  const nodes = sim.city.traffic.nodes;
  for (let k = 0; k < 200; k++) {
    const n = nodes[rng.int(0, nodes.length - 1)];
    const d = Math.hypot(n.x - fromX, n.z - fromZ);
    // Ahead of us (no U-turns), well off to one side so the route has turns in it.
    if (heading !== undefined && k < 150 && ((n.x - fromX) * Math.sin(heading) + (n.z - fromZ) * Math.cos(heading)) / d < (far ? 0.7 : 0.2)) continue;
    // Flat out: down the street we're on if it goes far enough (a long straight run).
    if (far && heading !== undefined && k < 120 && Math.abs((n.x - fromX) * Math.cos(heading) - (n.z - fromZ) * Math.sin(heading)) > 15) continue;
    if (far ? d > 500 && d < 1000 && !sim.city.waterAt(n.x, n.z) : d > 250 && d < 600) return { x: n.x, z: n.z };
  }
  return { x: nodes[0].x, z: nodes[0].z };
}

export function runChase(seed: number, stars: number, style: DriveStyle, seconds: number, opts: { described?: boolean; tail?: boolean; car?: VehicleKind; civilians?: boolean; trace?: (s: string) => void; setup?: (sim: Simulation) => void; act?: (sim: Simulation, frame: InputFrame, t: number) => InputFrame; traceEvery?: number; onStep?: (sim: Simulation, t: number) => void } = {}): ChaseResult {
  const { sim, rng } = setupChase(seed, opts.car);
  if (opts.tail) {
    // Caught in the act: a patrol car right behind you.
    const car = sim.playerVehicle!;
    const bx = car.x - Math.sin(car.heading) * 30;
    const bz = car.z - Math.cos(car.heading) * 30;
    sim.vehicles = sim.vehicles.filter((v) => v === car || Math.hypot(v.x - bx, v.z - bz) > 8);
    const cop = sim.spawnVehicle(stars >= 3 ? 'interceptor' : 'cruiser', bx, bz, car.heading);
    cop.driver = 'police';
    const u = createPoliceUnit(cop.id, 'pursue', 0, 1, 1);
    const st = sim.nearestStation(bx, bz);
    if (st) u.home = sim.stationKerb(st);
    sim.police.set(cop.id, u);
  }
  sim.wanted.setMinimum(stars);
  sim.liveFix = opts.described !== false;
  sim.anonymous = opts.described === false;
  sim.knownX = sim.px;
  sim.knownZ = sim.pz;
  const r: ChaseResult = {
    seed, stars, style, firstSight: -1, escapedAt: -1, busted: false, wrecked: false, wasted: false, maxUnits: 0, unitsAt20: 0, tailTime: 0, fixTime: 0,
    maxStuck: 0, wallCrashes: 0, visibleSpawns: 0, hurt: 0, meanGap: 0, seconds: 0, causes: {}, maxStars: 0, playerStuck: 0,
    pedsHitByPolice: {}, copCopHits: 0, copCivHits: 0, heliUp: 0, heliSees: 0, heliSeesBlocked: 0, maxPile: 0, roles: [],
    copTop: 0, playerTop: 0, near60: 0, blocks: {}, blockFirst: {}, firstBlockSet: -1,
  };
  opts.setup?.(sim);
  const roles = new Set<string>();
  const pedHp = new Map<number, number>();
  const pedsHit = new Set<number>();
  const health0 = sim.player.health;
  const orig = sim.hurtPlayer.bind(sim);
  sim.hurtPlayer = (amount: number) => {
    const line = (new Error().stack ?? '').split('\n')[2] ?? '';
    const m = /at (?:Simulation\.)?(\w+)/.exec(line);
    const k = `${m ? m[1] : '?'}@${sim.wanted.stars}`;
    r.causes[k] = (r.causes[k] ?? 0) + amount;
    orig(amount);
  };
  let route: Route | null = null;
  const flat = style === 'flat';
  let goal = farGoal(sim, rng, sim.px, sim.pz, flat ? sim.playerVehicle!.heading : undefined, flat);
  let changeAt = 0;
  const stuck = new Map<number, number>();
  const seen = new Set<number>(sim.police.keys());
  const crashCd = new Map<number, number>();
  let pStuck = 0;
  let backUntil = -1;
  let gapSum = 0;
  let gapN = 0;
  sim.bus.on('playerBusted', () => (r.busted = true));
  sim.bus.on('playerWasted', () => (r.wasted = true));
  for (let i = 0; i < seconds * 60; i++) {
    const t = i * DT;
    const car = sim.playerVehicle;
    if (!car || sim.death || r.busted || r.wasted) break;
    // Flat-out runs measure the police, not the bot's driving: its car doesn't wear out.
    if (flat) {
      car.health = car.spec.maxHealth;
      car.burning = 0;
    }
    if (car.burning > 0) {
      r.wrecked = true;
      break;
    }
    let frame = emptyInput();
    let why = "";
    if (style !== 'park') {
      // Evading drivers change direction whenever they've lost sight of the police.
      const replan = !route || Math.hypot(car.x - goal.x, car.z - goal.z) < 30 || (style === 'evade' && t > changeAt);
      if (replan) {
        if (!route || Math.hypot(car.x - goal.x, car.z - goal.z) < 30 || style === 'evade') goal = farGoal(sim, rng, car.x, car.z, Math.hypot(car.vx, car.vz) > 3 ? car.heading : undefined, flat);
        route = planRoute(sim.city, car, goal.x, goal.z, 3.5);
        changeAt = t + (style === 'evade' ? 10 : 12);
      }
      const cruise = style === 'slow' ? 11 : flat ? car.spec.maxSpeed : car.spec.maxSpeed * 0.8;
      let vi = driveRoute(car, route!, { city: sim.city, cruise, overtake: true, others: sim.vehicles });
      if (flat) {
        // Flat out like a player would: ignore traffic that isn't right in the way (weave past at speed),
        // brake / pass carefully only for a car in our lane within braking distance.
        const sp0 = Math.hypot(car.vx, car.vz);
        const fx0 = Math.sin(car.heading);
        const fz0 = Math.cos(car.heading);
        const blocked = sim.vehicles.some((o) => {
          if (o === car) return false;
          const ax = (o.x - car.x) * fx0 + (o.z - car.z) * fz0;
          const lat = Math.abs((o.x - car.x) * fz0 - (o.z - car.z) * fx0);
          return ax > 0 && lat < 2.4 && ax < 10 + (sp0 * sp0) / 30 && (o.vx * fx0 + o.vz * fz0) < sp0 - 3;
        });
        why = blocked ? "blk" : route!.kturn ? "kt" : "";
        if (!blocked && !route!.kturn) {
          vi = driveRoute(car, route!, { city: sim.city, cruise, overtake: true, others: [] });
        }
      }
      frame = { ...frame, moveZ: vi.throttle, moveX: vi.steer, handbrake: vi.handbrake };
      // Like a person would: brake for anyone standing in the road ahead.
      const fx = Math.sin(car.heading);
      const fz = Math.cos(car.heading);
      const sp = Math.hypot(car.vx, car.vz);
      for (const p of sim.peds) {
        if (!p.alive) continue;
        const ax = (p.x - car.x) * fx + (p.z - car.z) * fz;
        const lat = Math.abs((p.x - car.x) * fz - (p.z - car.z) * fx);
        if (ax > 0 && ax < 4 + sp * 0.9 && lat < 2.2) {
          frame = { ...frame, moveZ: sp > 2 ? -1 : 0 };
          break;
        }
      }
      // Unstick: wedged, or officers walking up to the car - back out and go round.
      const copClose = sim.peds.some((p) => p.role === 'cop' && p.alive && Math.hypot(p.x - car.x, p.z - car.z) < 7);
      const bx = car.x - Math.sin(car.heading) * 6;
      const bz = car.z - Math.cos(car.heading) * 6;
      const clearBehind = !sim.vehicles.some((o) => o !== car && Math.hypot(o.x - bx, o.z - bz) < 4);
      if (Math.hypot(car.vx, car.vz) < 1.2 && (copClose || pStuck > 1) && clearBehind && t > backUntil + 1) backUntil = t + 1.2;
      if (t < backUntil) {
        frame = { ...frame, moveZ: -1, moveX: -frame.moveX };
        route = null;
      }
    }
    if (!opts.civilians) sim.peds = sim.peds.filter((p) => p.role === 'cop');
    pedHp.clear();
    for (const p of sim.peds) if (p.alive) pedHp.set(p.id, p.health);
    if (opts.act) frame = opts.act(sim, frame, t);
    const starsBefore = sim.wanted.stars;
    sim.step(frame, DT);
    // Pedestrians run down by a police car this step.
    for (const p of sim.peds) {
      const h0 = pedHp.get(p.id);
      if (h0 === undefined || p.health >= h0 || p.role === 'cop' || pedsHit.has(p.id)) continue;
      // The simulation's run-over test, against police cars only.
      const cop = [...sim.police.keys()].map((id) => sim.vehicleById(id)).find((v) => v && Math.hypot(v.vx, v.vz) >= 2.3 && collisionCircles(v).some((c) => Math.hypot(p.x - c.x, p.z - c.z) < c.r + PED_RADIUS + 0.3));
      // Not when another car ran them down right beside it (a limo nudging a walker as a unit swept past).
      const other = cop && sim.vehicles.some((v) => !sim.police.has(v.id) && Math.hypot(v.vx, v.vz) >= 2.5 && collisionCircles(v).some((c) => Math.hypot(p.x - c.x, p.z - c.z) < c.r + PED_RADIUS));
      if (cop && !other) {
        pedsHit.add(p.id);
        r.pedsHitByPolice[starsBefore] = (r.pedsHitByPolice[starsBefore] ?? 0) + 1;
        const u = sim.police.get(cop.id)!;
        opts.trace?.(`PEDHIT ${t.toFixed(1)}s ★${starsBefore} unit ${cop.id} ${u.mode}/${u.role ?? '-'} rev=${u.reverse.toFixed(1)} crewOut=${u.crewOut} v=${Math.hypot(cop.vx, cop.vz).toFixed(1)} fwd=${(cop.vx * Math.sin(cop.heading) + cop.vz * Math.cos(cop.heading)).toFixed(1)} ped ${p.mode} ${p.role} ax=${((p.x - cop.x) * Math.sin(cop.heading) + (p.z - cop.z) * Math.cos(cop.heading)).toFixed(1)} lat=${((p.x - cop.x) * -Math.cos(cop.heading) + (p.z - cop.z) * Math.sin(cop.heading)).toFixed(1)} pv=${Math.hypot(p.vx, p.vz).toFixed(1)} hp0=${h0.toFixed(0)} d=${Math.hypot(cop.x - sim.px, cop.z - sim.pz).toFixed(0)}`);
      }
    }
    const heli = sim.heli;
    if (heli?.alive && heli.y > 30) {
      r.heliUp += DT;
      if (heli.seesPlayer) {
        r.heliSees += DT;
        if (!sim.clearShot(heli.x, heli.y - 1.5, heli.z, sim.px, sim.player.y + 1.2, sim.pz)) r.heliSeesBlocked += DT;
      }
    }
    opts.onStep?.(sim, t);
    if (opts.trace && i % (opts.traceEvery ?? 300) === 0) {
      const near = [...sim.police].map(([id, u]) => ({ u, v: sim.vehicleById(id)! })).filter((q) => q.v && q.v.alive).sort((a, b) => Math.hypot(a.v.x - sim.px, a.v.z - sim.pz) - Math.hypot(b.v.x - sim.px, b.v.z - sim.pz))[0];
      opts.trace(`${t.toFixed(0)}s ★${sim.wanted.stars} fix=${sim.liveFix} me=${Math.hypot(car.vx, car.vz).toFixed(0)}m/s at ${car.x.toFixed(0)},${car.z.toFixed(0)} goal ${Math.hypot(goal.x - car.x, goal.z - car.z).toFixed(0)} in=${frame.moveZ.toFixed(2)}${why} hp=${car.health.toFixed(0)} ` + (near ? `cop ${Math.hypot(near.v.x - sim.px, near.v.z - sim.pz).toFixed(0)}m ${Math.hypot(near.v.vx, near.v.vz).toFixed(0)}m/s ${near.u.mode} sees=${near.u.seesPlayer} role=${(near.u as { role?: string }).role ?? '-'} crew=${near.u.crewOut}/${near.u.recall ?? false} rev=${near.u.reverse.toFixed(1)} thr=${(sim as unknown as { inputs: Map<number, { throttle: number }> }).inputs.get(near.v.id)?.throttle.toFixed(2)} kind=${near.v.spec.kind}` : '')
        + ` units=${[...sim.police.values()].map((u) => u.mode[0] + (u.roadblockAt ? '*' : '')).join('')} heli=${sim.heli ? `${Math.hypot(sim.heli.x - sim.px, sim.heli.z - sim.pz).toFixed(0)}m ${sim.heli.seesPlayer ? "SEES" : sim.heli.track}` : '-'}`
        + ` sc=${Math.hypot(sim.searchCentre().x - sim.px, sim.searchCentre().z - sim.pz).toFixed(0)} unseen=${sim.wanted.unseenTime.toFixed(0)}`);
    }
    r.maxStars = Math.max(r.maxStars, sim.wanted.stars);
    pStuck = Math.hypot(car.vx, car.vz) < 1 && style !== 'park' ? pStuck + DT : 0;
    r.playerStuck = Math.max(r.playerStuck, pStuck);

    let active = 0;
    let nearest = Infinity;
    for (const [id, u] of sim.police) {
      const v = sim.vehicleById(id);
      if (!v || !v.alive) continue;
      if (u.mode === 'pursue' || u.mode === 'search') active++;
      const d = Math.hypot(v.x - sim.px, v.z - sim.pz);
      nearest = Math.min(nearest, d);
      if (!seen.has(id)) {
        seen.add(id);
        if (d < 60 && sim.city.lineOfSight(v.x, v.z, sim.px, sim.pz)) r.visibleSpawns++;
      }
      if (u.seesPlayer && r.firstSight < 0) r.firstSight = t;
      // Stuck: pursuing, far from the player, not moving, and not because it's holding a point.
      if (u.mode === 'pursue' && d > 25 && Math.hypot(v.vx, v.vz) < 1 && !u.crewOut) {
        const s = (stuck.get(id) ?? 0) + DT;
        stuck.set(id, s);
        r.maxStuck = Math.max(r.maxStuck, s);
        if (s > 3 && Math.abs(s % 1) < DT) opts.trace?.(`STUCK ${t.toFixed(1)}s unit ${id} ${u.role ?? '-'} ${s.toFixed(1)}s at ${v.x.toFixed(0)},${v.z.toFixed(0)} h=${v.heading.toFixed(2)} d=${d.toFixed(0)} rev=${u.reverse.toFixed(1)} stuckT=${u.stuck.toFixed(1)} impact=${v.impact.toFixed(1)} route=${u.route ? u.route.idx + '/' + u.route.pts.length + ' k' + (u.route.kturn ?? 0) : 'none'} sees=${u.seesPlayer} player ${sim.px.toFixed(0)},${sim.pz.toFixed(0)} v=${Math.hypot(car.vx, car.vz).toFixed(0)}`);
      } else stuck.set(id, 0);
      const cd = (crashCd.get(id) ?? 0) - DT;
      crashCd.set(id, cd);
      if (v.impact > 3 && cd <= 0) {
        const other = sim.vehicles.find((o) => o !== v && o !== car && Math.hypot(o.x - v.x, o.z - v.z) < 1.5 + (o.spec.length + v.spec.length) / 2);
        if (other) {
          if (sim.police.has(other.id)) r.copCopHits += 0.5; // each side of the bump counts half
          else r.copCivHits++;
          crashCd.set(id, 1);
        }
      }
      const role = (u as { role?: string }).role;
      if (u.mode === 'pursue' && role) roles.add(role);
      if (v.impact > 6 && (crashCd.get(id) ?? 0) <= 0 && !sim.vehicles.some((o) => o !== v && Math.hypot(o.x - v.x, o.z - v.z) < 4 + (o.spec.length + v.spec.length) / 2)) {
        r.wallCrashes++;
        crashCd.set(id, 2);
        opts.trace?.(`WALL ${t.toFixed(1)}s unit ${id} at ${v.x.toFixed(0)},${v.z.toFixed(0)} ${u.mode} impact ${v.impact.toFixed(1)} water=${sim.city.waterAt(v.x, v.z)?.name ?? '-'} road=${sim.city.isOnRoad(v.x, v.z)} player ${sim.px.toFixed(0)},${sim.pz.toFixed(0)}`);
      }
    }
    r.maxUnits = Math.max(r.maxUnits, active);
    if (nearest < 60) r.near60 += DT;
    r.playerTop = Math.max(r.playerTop, speed(car));
    for (const [id, u] of sim.police) {
      const v = sim.vehicleById(id);
      if (!v || !v.alive) continue;
      if (u.mode === 'pursue' || u.mode === 'search') r.copTop = Math.max(r.copTop, speed(v));
      if (u.mode === 'roadblock' && r.firstBlockSet < 0) r.firstBlockSet = t;
    }
    {
      const fx = Math.sin(car.heading);
      const fz = Math.cos(car.heading);
      let pile = 0;
      for (const [id, u] of sim.police) {
        const v = sim.vehicleById(id);
        if (!v || !v.alive || u.mode !== 'pursue') continue;
        const ax = (v.x - car.x) * fx + (v.z - car.z) * fz;
        const lat = Math.abs((v.x - car.x) * fz - (v.z - car.z) * fx);
        if (ax < -3 && ax > -45 && lat < 4) pile++;
      }
      if (pile > 2) opts.trace?.(`PILE ${t.toFixed(1)}s ${pile} behind you at ${car.x.toFixed(0)},${car.z.toFixed(0)} speed ${speed(car).toFixed(1)}`);
      r.maxPile = Math.max(r.maxPile, pile);
    }
    if (Math.abs(t - 20) < DT / 2) r.unitsAt20 = active;
    if (sim.liveFix) {
      r.fixTime += DT;
      if (nearest < 60) r.tailTime += DT;
      if (nearest < Infinity) {
        gapSum += nearest;
        gapN++;
      }
    }
    if (sim.wanted.stars === 0 && r.escapedAt < 0) {
      r.escapedAt = t;
      break;
    }
    r.seconds = t;
  }
  r.hurt = health0 - sim.player.health;
  r.roles = [...roles].sort();
  r.blocks = { ...sim.blockStats };
  r.blockFirst = { ...sim.blockFirst };
  r.meanGap = gapN ? gapSum / gapN : -1;
  return r;
}

export function summarise(rs: ChaseResult[]): string {
  const pct = (f: (r: ChaseResult) => boolean) => `${Math.round((100 * rs.filter(f).length) / rs.length)}%`;
  const avg = (f: (r: ChaseResult) => number) => (rs.reduce((s, r) => s + f(r), 0) / rs.length).toFixed(1);
  return [
    `n=${rs.length}`,
    `escaped ${pct((r) => r.escapedAt >= 0)} (avg ${avg((r) => (r.escapedAt >= 0 ? r.escapedAt : 0))}s)`,
    `busted ${pct((r) => r.busted)} wasted ${pct((r) => r.wasted)} wrecked ${pct((r) => r.wrecked)}`,
    `sighted ${pct((r) => r.firstSight >= 0)} first@${avg((r) => r.firstSight)}`,
    `tail ${avg((r) => r.tailTime)}/${avg((r) => r.fixTime)}s gap ${avg((r) => r.meanGap)}m`,
    `units max ${Math.max(...rs.map((r) => r.maxUnits))} @20s ${avg((r) => r.unitsAt20)}`,
    `stuck max ${Math.max(...rs.map((r) => r.maxStuck)).toFixed(1)}s`,
    `crashes ${rs.reduce((s, r) => s + r.wallCrashes, 0)}`,
    `visibleSpawns ${rs.reduce((s, r) => s + r.visibleSpawns, 0)}`,
    `hurt ${avg((r) => r.hurt)}`,
    `maxStars ${rs.map((r) => r.maxStars).join('')} pStuck ${rs.map((r) => r.playerStuck.toFixed(0)).join(',')} end ${rs.map((r) => (r.busted ? 'B' : r.wasted ? 'W' : r.wrecked ? 'X' : r.escapedAt >= 0 ? 'E' : '-')).join('')}`,
    `pedsHitByPolice ${JSON.stringify(rs.reduce((acc, r) => { for (const [k, v] of Object.entries(r.pedsHitByPolice)) acc[k] = (acc[k] ?? 0) + v; return acc; }, {} as Record<string, number>))}`,
    `copCop ${rs.reduce((s, r) => s + r.copCopHits, 0)} copCiv ${rs.reduce((s, r) => s + r.copCivHits, 0)} pile max ${Math.max(...rs.map((r) => r.maxPile))} avg ${avg((r) => r.maxPile)}`,
    `heli up ${avg((r) => r.heliUp)}s sees ${avg((r) => r.heliSees)}s blocked ${avg((r) => r.heliSeesBlocked)}s`,
    `causes ${JSON.stringify(rs.reduce((acc, r) => { for (const [k, v] of Object.entries(r.causes)) acc[k] = Math.round((acc[k] ?? 0) + v); return acc; }, {} as Record<string, number>))}`,
  ].join(' | ');
}

/** High-star getaway summary: speeds, time with a pursuer close, roadblocks / barricades, escapes. */
export function blockSummary(rs: ChaseResult[]): string {
  const avg = (f: (r: ChaseResult) => number) => rs.reduce((s, r) => s + f(r), 0) / rs.length;
  const sum: Record<string, number> = {};
  for (const r of rs) for (const [k, v] of Object.entries(r.blocks)) sum[k] = (sum[k] ?? 0) + v;
  const firsts = rs.map((r) => r.firstBlockSet).filter((t) => t >= 0);
  const esc = rs.filter((r) => r.escapedAt >= 0);
  const kmh = (ms: number) => (ms * 3.6).toFixed(0);
  return [
    `n=${rs.length}`,
    `you ${kmh(avg((r) => r.playerTop))} km/h cops ${kmh(avg((r) => r.copTop))} km/h`,
    `cop<60m ${((100 * avg((r) => r.near60)) / Math.max(1, avg((r) => r.seconds))).toFixed(0)}%`,
    `block set in ${firsts.length}/${rs.length} runs, first@${firsts.length ? (firsts.reduce((a, b) => a + b, 0) / firsts.length).toFixed(0) : '-'}s`,
    `escaped ${esc.length}/${rs.length} avg ${esc.length ? (esc.reduce((a, r) => a + r.escapedAt, 0) / esc.length).toFixed(0) : '-'}s`,
    `busted ${rs.filter((r) => r.busted).length} wrecked ${rs.filter((r) => r.wrecked || r.wasted).length}`,
    `walls ${rs.reduce((s, r) => s + r.wallCrashes, 0)} visibleSpawns ${rs.reduce((s, r) => s + r.visibleSpawns, 0)} stars ${rs.map((r) => r.maxStars).join('')}`,
    `blocks ${JSON.stringify(sum)}`,
  ].join(' | ');
}
