/**
 * "When someone dies or takes damage they sometimes get launched straight up for a second, the
 * player too." Nothing that hurts or kills someone may throw them more than ~0.5 m up unless it
 * should (a blast, a car): checked on both sides.
 *
 * 1. The drawn body (Ultra / High ragdoll, `peopleRagdoll.ts`): the fall a death or a knockdown
 *    starts, every part / power / direction / person seed the renderer uses, on flat ground and at
 *    real spots of the city: beside a building whose floor is a step above or below the street (the
 *    ragdoll's ground is `city.surfaceAt`, filtered as peopleHD's `groundFn`), on slopes, indoors.
 *    Before the fix the body's centre of mass went up to ~5 m into the air after it had landed (a
 *    joint limit fighting the ground pumped the solve), and ~8 m beside a step.
 * 2. The simulation: people shot (pistol, shotgun point blank), punched down, blown up, run down,
 *    against a parked car, behind a counter, on a slope, indoors; the player shot dead, burnt, run
 *    down and blasted. A person's y never leaves their floor; the player's only rises for a car or a
 *    blast that throws them.
 */
import { describe, expect, it } from 'vitest';
import { collapse, NRP, pushAll, RP, startRagdoll, stepRagdoll } from '../src/render/peopleRagdoll';
import type { RagGround } from '../src/render/peopleRagdoll';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { ensureCarried, weaponIndex, type WeaponId } from '../src/player/player';
import { knockDownPed, type PedState } from '../src/ai/peds';
import type { City } from '../src/world/city';

const DT = 1 / 60;
/** DEATHLAUNCH=1 prints the numbers. */
const env = (globalThis as { process?: { env: Record<string, string | undefined>; stderr: { write(s: string): void } } }).process;
const REPORT = env?.env.DEATHLAUNCH ? (s: string) => env.stderr.write(s + '\n') : null;

// ---------------------------------------------------------------------------------------------
// 1. the drawn fall

/** A standing body's joints (m, feet at y = 0), facing +Z (as tests/deathfall.test.ts). */
function standing(x: number, y: number, z: number, heading: number): Float64Array {
  const p = new Float64Array(NRP * 3);
  const c = Math.cos(heading), s = Math.sin(heading);
  const set = (i: number, lx: number, ly: number, lz: number) => p.set([x + lx * c + lz * s, y + ly, z - lx * s + lz * c], i * 3);
  set(RP.pelvis, 0, 0.97, 0); set(RP.chest, 0, 1.27, -0.015); set(RP.neck, 0, 1.47, -0.03); set(RP.head, 0, 1.68, 0);
  for (const k of [1, -1]) {
    const a = k > 0 ? 0 : 3, l = k > 0 ? 0 : 4;
    set(RP.shL + a, k * 0.18, 1.43, -0.035); set(RP.elL + a, k * 0.19, 1.13, -0.045); set(RP.wrL + a, k * 0.19, 0.88, -0.03);
    set(RP.hipL + l, k * 0.09, 0.92, 0); set(RP.kneeL + l, k * 0.09, 0.5, 0.005); set(RP.ankL + l, k * 0.09, 0.08, -0.02); set(RP.toeL + l, k * 0.09, 0.03, 0.13);
  }
  return p;
}

const MASS = [12, 14, 3, 5, 2, 1.6, 0.6, 2, 1.6, 0.6, 8, 4, 1.2, 0.4, 8, 4, 1.2, 0.4];
const MASS_SUM = MASS.reduce((a, b) => a + b, 0);

/** peopleHD's groundFn: the city's surface where it agrees with the floor the body is on (flatY). */
function bodyGround(city: City | null, flatY: number, x0: number, z0: number): RagGround {
  if (!city) return () => flatY;
  const off = Math.abs(city.surfaceAt(x0, z0, flatY + 0.3) - flatY) > 0.12;
  return (x, z, y) => {
    if (off) return flatY;
    const g = city.surfaceAt(x, z, y);
    return g > flatY + 0.4 || g < flatY - 0.6 ? flatY : g;
  };
}

interface Fall { lift: number; peak: number }
/**
 * Fall from standing at (x, y, z): `lift` = how far the centre of mass rose (above the ground under
 * it) after it first came down to lying height; `peak` = its highest point above the ground over the
 * whole fall (standing it is ~1.0 m).
 */
function fall(ground: RagGround, x: number, y: number, z: number, heading: number, hx: number, hz: number, part: string, power: number, seed: number, slide: number): Fall {
  const pose = standing(x, y, z, heading);
  const r = startRagdoll(pose, pose, 1 / 60);
  collapse(r, Math.sin(heading), Math.cos(heading), hx, hz, part, power, seed);
  if (slide > 0) pushAll(r, hx * slide, 0, hz * slide);
  let low = Infinity, lift = 0, peak = 0;
  for (let i = 0; i < 60 * 5 && stepRagdoll(r, 1 / 60, ground); i++) {
    let cy = 0;
    for (let k = 0; k < NRP; k++) cy += MASS[k] * (r.p[k * 3 + 1] - ground(r.p[k * 3], r.p[k * 3 + 2], r.p[k * 3 + 1]));
    cy /= MASS_SUM;
    peak = Math.max(peak, cy);
    if (cy < 0.3) low = Math.min(low, cy);
    else if (low < Infinity) lift = Math.max(lift, cy - low);
  }
  return { lift, peak };
}

/** The falls the renderer starts (poseDead): part, power and the slide it hands over. */
const KINDS: [string, number, number][] = [
  ['torso', 0.6, 0], ['torso', 1, 1.5], ['head', 1, 1.5], ['arm', 1, 0], ['leg', 1, 0],
  ['shove', 0.8, 1], ['shove', 2.2, 3], ['car', 1.5, 3], ['car', 4, 3],
];

function worstFalls(ground: (x: number, z: number) => RagGround, spots: { x: number; y: number; z: number; face?: number }[], dirs = 8, seeds = [0.08, 0.42, 0.75, 0.95], facings = [Math.PI, 0, Math.PI / 2, -Math.PI / 2]) {
  let lift = 0, peak = 0, where = '';
  for (const s of spots) {
    const g = ground(s.x, s.z);
    for (const [part, power, slide] of KINDS) {
      for (let a = 0; a < dirs; a++) {
        // beside a wall: mostly towards it (over the step's face), else all round
        const ang = s.face !== undefined && a < 4 ? s.face + (a - 1.5) * 0.35 : (a / dirs) * Math.PI * 2;
        // hit from in front, behind or the side
        for (const fo of facings) for (const seed of seeds) {
          const f = fall(g, s.x, s.y, s.z, ang + fo, Math.sin(ang), Math.cos(ang), part, power, seed, slide);
          if (f.lift > lift) {
            lift = f.lift;
            where = `${part} x${power} at ${s.x.toFixed(1)},${s.z.toFixed(1)} dir ${ang.toFixed(2)} facing +${fo.toFixed(2)} seed ${seed}`;
          }
          peak = Math.max(peak, f.peak);
        }
      }
    }
  }
  return { lift, peak, where };
}

describe('a body that falls is never thrown up (drawn ragdoll)', () => {
  it('on flat ground, every kind of fall lands and stays down', () => {
    const w = worstFalls(() => () => 0, [{ x: 0, y: 0, z: 0 }]);
    if (REPORT) REPORT(`flat: lift ${w.lift.toFixed(2)} peak ${w.peak.toFixed(2)} (${w.where})`);
    // before: the centre of mass went back up 4.7 m after a pistol death (5 m after a car)
    expect(w.lift, w.where).toBeLessThan(0.5);
    // a car throws the body up a little; a standing body's centre of mass is ~1.0 m
    expect(w.peak, w.where).toBeLessThan(1.7);
  });

  it('beside a step (a building floor above or below the street), slopes and indoors', () => {
    const sim = new Simulation(7);
    const city = sim.city;
    // spots 0.5 m outside a building wall whose floor is 8-40 cm above / below the street there,
    // falling towards the wall: the limbs land on the step or over its face
    const steps: { x: number; y: number; z: number; face: number; d: number }[] = [];
    for (const b of city.buildings) {
      const bx = b.box;
      const cx = (bx.minX + bx.maxX) / 2, cz = (bx.minZ + bx.maxZ) / 2;
      for (const [x, z, face] of [[bx.minX - 0.5, cz, Math.PI / 2], [bx.maxX + 0.5, cz, -Math.PI / 2], [cx, bx.minZ - 0.5, 0], [cx, bx.maxZ + 0.5, Math.PI]] as const) {
        if (city.buildingAt(x, z) >= 0 || city.waterAt(x, z)) continue;
        const y = city.surfaceAt(x, z, -1e3);
        const d = Math.abs(b.base - y);
        if (d > 0.08 && d < 0.4) steps.push({ x, y, z, face, d });
      }
    }
    steps.sort((a, b) => b.d - a.d);
    expect(steps.length).toBeGreaterThan(6);
    const ground = (x: number, z: number) => bodyGround(city, city.surfaceAt(x, z, -1e3), x, z);
    const ws = worstFalls(ground, steps.slice(0, 6), 6, [0.08, 0.75], [Math.PI, Math.PI / 2]);
    if (REPORT) REPORT(`steps: lift ${ws.lift.toFixed(2)} peak ${ws.peak.toFixed(2)} (${ws.where})`);
    // before: up to ~8 m beside a 30 cm step
    expect(ws.lift, ws.where).toBeLessThan(0.6);
    expect(ws.peak, ws.where).toBeLessThan(1.7);
    // the steepest streets and inside buildings (a floor; walls are not the ragdoll's business)
    const slopes: { x: number; y: number; z: number }[] = [];
    for (let k = 0; k < 4000 && slopes.length < 6; k++) {
      const x = city.bounds.minX + ((k * 7919) % 1000) / 1000 * (city.bounds.maxX - city.bounds.minX);
      const z = city.bounds.minZ + ((k * 104729) % 997) / 997 * (city.bounds.maxZ - city.bounds.minZ);
      if (city.buildingAt(x, z) >= 0 || city.waterAt(x, z)) continue;
      const gr = city.gradient(x, z);
      if (Math.hypot(gr.gx, gr.gz) > 0.12) slopes.push({ x, y: city.surfaceAt(x, z, -1e3), z });
    }
    const rooms = city.buildings.slice(0, 40).filter((_, i) => i % 7 === 0).map((b) => ({ x: b.marker.x, y: b.base, z: b.marker.z }));
    const wo = worstFalls(ground, [...slopes, ...rooms], 4, [0.42, 0.95], [0, -Math.PI / 2]);
    if (REPORT) REPORT(`slopes / rooms: lift ${wo.lift.toFixed(2)} peak ${wo.peak.toFixed(2)} (${wo.where})`);
    expect(wo.lift, wo.where).toBeLessThan(0.6);
    expect(wo.peak, wo.where).toBeLessThan(1.7);
  }, 120_000);
});

// ---------------------------------------------------------------------------------------------
// 2. the simulation

/** Highest a person gets above the floor under them over `secs` (stepping the full sim). */
function watchPed(sim: Simulation, p: PedState, secs: number): number {
  let up = 0;
  for (let i = 0; i < secs * 60; i++) {
    sim.step(emptyInput(), DT);
    up = Math.max(up, p.y - sim.city.surfaceAt(p.x, p.z, p.y - 0.5));
  }
  return up;
}

function watchPlayer(sim: Simulation, secs: number): number {
  let up = 0;
  const pl = sim.player;
  for (let i = 0; i < secs * 60; i++) {
    sim.step(emptyInput(), DT);
    up = Math.max(up, pl.y - sim.city.surfaceAt(pl.x, pl.z, pl.y - 0.5));
  }
  return up;
}

function aimFire(sim: Simulation, id: WeaponId, x: number, y: number, z: number): void {
  const pl = sim.player;
  pl.weapon = weaponIndex(id);
  ensureCarried(pl, pl.weapon);
  pl.weapon = weaponIndex(id);
  pl.fireCooldown = 0;
  pl.sinceShot = 9;
  pl.reload = null;
  pl.mags[pl.weapon] = 30;
  const dx = x - pl.x, dz = z - pl.z;
  const yaw = Math.atan2(dx, dz);
  const pitch = Math.atan2(y - (pl.y + 1.45), Math.hypot(dx, dz));
  pl.heading = yaw;
  sim.step({ ...emptyInput(), firePressed: true, fire: true, aim: true, cameraYaw: yaw, aimYaw: yaw, aimPitch: pitch }, DT);
}

/** A quiet scene: you, one person `dist` m east of you (on your floor), nobody else near. */
const shared = new Map<number, Simulation>();
function oneOnOne(seed: number, dist: number, health = 60) {
  let sim = shared.get(seed);
  if (!sim) shared.set(seed, (sim = new Simulation(seed)));
  sim.peds = [];
  sim.vehicles = sim.vehicles.filter((v) => Math.hypot(v.x - sim.player.x, v.z - sim.player.z) > 60);
  const p = sim.spawnPed(sim.player.x + dist, sim.player.z, 'civ');
  p.y = sim.city.surfaceAt(p.x, p.z, sim.player.y);
  p.health = health;
  p.mode = 'idle';
  return { sim, p };
}

describe('nobody hurt or killed rises off their floor (simulation)', () => {
  it('people: pistol, point-blank shotgun, a punch down, a blast, a car, by a parked car, behind a counter, on a slope, indoors', () => {
    const rises: [string, number][] = [];
    for (const seed of [21]) {
      // shot dead with a pistol; with a shotgun at 2 m
      for (const [gun, dist] of [['pistol', 8], ['shotgun', 2]] as const) {
        const { sim, p } = oneOnOne(seed, dist, 30);
        aimFire(sim, gun, p.x, p.y + 1.2, p.z);
        rises.push([`${gun} kill`, watchPed(sim, p, 3)]);
      }
      // knocked down (a hard punch) then shot on the ground
      {
        const { sim, p } = oneOnOne(seed, 6, 100);
        knockDownPed(p, 3, 3, 0);
        rises.push(['knocked down', watchPed(sim, p, 1)]);
        aimFire(sim, 'pistol', p.x, p.y + 0.3, p.z);
        rises.push(['shot while down', watchPed(sim, p, 2)]);
      }
      // a blast 2 m away (kills) and 5 m away (knocks down)
      for (const d of [2, 5]) {
        const { sim, p } = oneOnOne(seed, 30, 100);
        sim.explode(p.x + d, p.y + 0.5, p.z, 9, 120, false);
        rises.push([`blast ${d} m`, watchPed(sim, p, 3)]);
      }
      // run down by a driverless car at 18 m/s
      {
        const { sim, p } = oneOnOne(seed, 30, 100);
        const v = sim.spawnVehicle('sedan', p.x - 14, p.z, Math.PI / 2);
        v.vx = 18;
        v.vz = 0;
        v.driver = 'none';
        rises.push(['run down', watchPed(sim, p, 3)]);
      }
      // pressed against a parked car, shot dead
      {
        const { sim, p } = oneOnOne(seed, 8, 30);
        const v = sim.spawnVehicle('sedan', p.x + 1.3, p.z, 0);
        v.driver = 'none';
        aimFire(sim, 'shotgun', p.x, p.y + 1.2, p.z);
        rises.push(['against a car', watchPed(sim, p, 3)]);
      }
    }
    // a clerk behind a counter, shot from the shop floor; someone indoors; someone on a slope
    {
      const sim = oneOnOne(21, 30).sim;
      const city = sim.city;
      const b = city.locations.find((l) => l.kind === 'store' && l.building.clerk)?.building;
      expect(b).toBeTruthy();
      sim.peds = [];
      sim.player.x = b!.marker.x;
      sim.player.z = b!.marker.z;
      sim.player.y = b!.base;
      const p = sim.spawnPed(b!.clerk!.x, b!.clerk!.z, 'civ');
      p.y = b!.base;
      p.health = 30;
      p.mode = 'idle';
      aimFire(sim, 'shotgun', p.x, p.y + 1.2, p.z);
      rises.push(['clerk behind the counter', watchPed(sim, p, 3)]);
    }
    {
      const sim = oneOnOne(21, 30).sim;
      const city = sim.city;
      let spot: { x: number; z: number } | null = null;
      for (let k = 0; k < 4000 && !spot; k++) {
        const x = sim.player.x + ((k * 37) % 400) - 200, z = sim.player.z + ((k * 91) % 400) - 200;
        if (city.buildingAt(x, z) >= 0 || city.waterAt(x, z)) continue;
        const g = city.gradient(x, z);
        if (Math.hypot(g.gx, g.gz) > 0.08) spot = { x, z };
      }
      expect(spot).toBeTruthy();
      sim.peds = [];
      sim.player.x = spot!.x - 6;
      sim.player.z = spot!.z;
      sim.player.y = city.surfaceAt(sim.player.x, sim.player.z, -1e3);
      const p = sim.spawnPed(spot!.x, spot!.z, 'civ');
      p.health = 30;
      p.mode = 'idle';
      sim.explode(p.x + 3, p.y + 0.5, p.z, 9, 120, false);
      rises.push(['blast on a slope', watchPed(sim, p, 3)]);
    }
    if (REPORT) REPORT(rises.map(([w, u]) => `${w} ${u.toFixed(2)}`).join(', '));
    for (const [what, up] of rises) expect(up, what).toBeLessThan(0.5);
  }, 120_000);

  it('the player: shot dead or hurt stays on the ground; a car or a blast throws, and not into the sky', () => {
    const shot = new Simulation(21);
    shot.hurtPlayer(500, { cause: 'shot', x: shot.player.x + 5, z: shot.player.z, part: 'torso' });
    const ups: number[] = [watchPlayer(shot, 3)];
    expect(ups[0]).toBeLessThan(0.5);
    const hurt = new Simulation(21);
    hurt.hurtPlayer(30, { cause: 'shot', x: hurt.player.x + 5, z: hurt.player.z, part: 'leg' });
    ups.push(watchPlayer(hurt, 2));
    expect(ups[1]).toBeLessThan(0.5);
    // a blast close by throws you (KNOCK: 5 m/s up at most, about 1.3 m), never further
    const blast = new Simulation(21);
    blast.peds = [];
    blast.explode(blast.player.x + 2, blast.player.y + 0.5, blast.player.z, 9, 40, false);
    ups.push(watchPlayer(blast, 3));
    expect(ups[2]).toBeLessThan(1.4);
    // a car at 15 m/s
    const car = new Simulation(21);
    car.peds = [];
    car.vehicles = car.vehicles.filter((v) => Math.hypot(v.x - car.player.x, v.z - car.player.z) > 60);
    const v = car.spawnVehicle('sedan', car.player.x - 12, car.player.z, Math.PI / 2);
    v.vx = 15;
    v.driver = 'none';
    ups.push(watchPlayer(car, 3));
    if (REPORT) REPORT(`player: shot dead ${ups[0].toFixed(2)}, shot in the leg ${ups[1].toFixed(2)}, blast 2 m ${ups[2].toFixed(2)}, car 15 m/s ${ups[3].toFixed(2)}`);
    expect(ups[3]).toBeLessThan(2);
  }, 120_000);
});
