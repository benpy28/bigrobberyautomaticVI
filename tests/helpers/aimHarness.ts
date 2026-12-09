/**
 * Hit-registration harness: the over-the-shoulder camera puts its crosshair exactly on a point of
 * someone's body (head or torso), and you fire one steady, aimed pistol round through the real
 * Simulation.step path. Counts how many connect, and with which part.
 *
 * `mode: 'legacy'` sends what the renderer used to send: aimYaw / aimPitch from the hand towards the
 * point where the camera ray meets a wall or the ground (people ignored), so the round from the
 * hand passes beside a near person the crosshair is on (parallax). `mode: 'camera'` sends the
 * camera ray (InputFrame.camX.. / lookX..) and lets the sim find what is under the crosshair.
 */
import { Simulation } from '../../src/game/simulation';
import { emptyInput, type InputFrame } from '../../src/core/input';
import { ensureCarried, weaponIndex } from '../../src/player/player';
import { rayVsBox3 } from '../../src/core/math';
import { Rng } from '../../src/core/rng';
import type { PedState } from '../../src/ai/peds';

export type AimMode = 'legacy' | 'camera';
export type Target = 'head' | 'torso';
export interface AimCase {
  dist: number;
  bearing: number;
  /** Height of the crosshair point above the person's feet. */
  y: number;
  target: Target;
  pose: 'stand' | 'cower';
}
export interface AimResult {
  trials: number;
  hits: number;
  rightPart: number;
  misses: AimCase[];
  /** Cases skipped: the crosshair point isn't visible from the camera. */
  hidden: number;
  /** Shots that met something solid between the hand and the person (with an impact puff). */
  blocked: number;
}

/** Renderer camera rig while aiming (renderer.ts): pivot right of you at 1.6 m, boom 2.2 m back. */
const SHOULDER = 0.7;
const BOOM = 2.2;

function cameraFor(px: number, py: number, pz: number, tx: number, ty: number, tz: number) {
  let yaw = Math.atan2(tx - px, tz - pz);
  let cx = px, cy = py + 1.6, cz = pz;
  for (let k = 0; k < 20; k++) {
    // right(h) = (-cos h, sin h)
    const pvx = px - Math.cos(yaw) * SHOULDER;
    const pvz = pz + Math.sin(yaw) * SHOULDER;
    const pvy = py + 1.6;
    const dx = tx - pvx, dy = ty - pvy, dz = tz - pvz;
    const l = Math.hypot(dx, dy, dz);
    cx = pvx - (dx / l) * BOOM;
    cy = pvy - (dy / l) * BOOM;
    cz = pvz - (dz / l) * BOOM;
    yaw = Math.atan2(tx - cx, tz - cz);
  }
  const lx = tx - cx, ly = ty - cy, lz = tz - cz;
  const l = Math.hypot(lx, ly, lz);
  return { cx, cy, cz, lx: lx / l, ly: ly / l, lz: lz / l, yaw };
}

/** The renderer's old aim solution: the camera ray against buildings and the ground only. */
function legacyAim(sim: Simulation, c: ReturnType<typeof cameraFor>, px: number, py: number, pz: number) {
  let t = 120;
  sim.city.grid.forEachIn(Math.min(c.cx, c.cx + c.lx * t), Math.min(c.cz, c.cz + c.lz * t), Math.max(c.cx, c.cx + c.lx * t), Math.max(c.cz, c.cz + c.lz * t), (s) => {
    if (!s.collide || s.kind === 'doorway') return;
    const h = rayVsBox3(c.cx, c.cy, c.cz, c.lx, c.ly, c.lz, s.box.minX, s.minY, s.box.minZ, s.box.maxX, s.maxY, s.box.maxZ, t);
    if (h >= 0 && h < t) t = h;
  });
  for (let k = 2; k < t; k += 2) {
    if (c.cy + c.ly * k < sim.city.groundHeight(c.cx + c.lx * k, c.cz + c.lz * k)) {
      t = k;
      break;
    }
  }
  t = Math.max(t, 3);
  const ax = c.cx + c.lx * t, ay = c.cy + c.ly * t, az = c.cz + c.lz * t;
  return { aimYaw: Math.atan2(ax - px, az - pz), aimPitch: Math.atan2(ay - (py + 1.45), Math.hypot(ax - px, az - pz)) };
}

export function makeCases(n: number, seed: number, pose: 'stand' | 'cower', minD = 0.5, maxD = 40): AimCase[] {
  const r = new Rng(seed);
  const out: AimCase[] = [];
  for (let i = 0; i < n; i++) {
    const target: Target = r.next() < 0.6 ? 'head' : 'torso';
    // Points well inside the sim's head / torso volume (bodyPart): standing head 1.5-1.98, cowering head 0.85-1.65.
    const y = pose === 'stand' ? (target === 'head' ? r.range(1.6, 1.88) : r.range(1.0, 1.4)) : target === 'head' ? r.range(0.95, 1.55) : r.range(0.5, 0.75);
    out.push({ dist: minD + (maxD - minD) * Math.pow(r.next(), 1.6), bearing: r.range(-Math.PI, Math.PI), y, target, pose });
  }
  return out;
}

export function runAim(sim: Simulation, cases: AimCase[], mode: AimMode): AimResult {
  const res: AimResult = { trials: 0, hits: 0, rightPart: 0, misses: [], hidden: 0, blocked: 0 };
  const pl = sim.player;
  const x0 = pl.x, z0 = pl.z;
  let hitPart: string | null = null;
  // Only hits on the person the crosshair is on count (ambient people spawned during the step don't).
  sim.bus.on('pedHit', (e) => {
    if (ped && e.pedId === ped.id && !hitPart) hitPart = e.part;
  });
  let ped: PedState | null = null;
  for (const c of cases) {
    sim.peds = [];
    sim.vehicles = sim.vehicles.filter((v) => Math.hypot(v.x - x0, v.z - z0) > 60);
    pl.x = x0;
    pl.z = z0;
    pl.y = sim.city.groundHeight(x0, z0);
    pl.vx = 0;
    pl.vz = 0;
    const tx0 = x0 + Math.sin(c.bearing) * c.dist;
    const tz0 = z0 + Math.cos(c.bearing) * c.dist;
    ped = sim.spawnPed(tx0, tz0, 'civ');
    ped.x = tx0;
    ped.z = tz0;
    ped.y = sim.city.groundHeight(tx0, tz0);
    ped.health = 5000;
    ped.maxHealth = 5000;
    ped.vx = 0;
    ped.vz = 0;
    ped.mode = c.pose === 'cower' ? 'cower' : 'idle';
    // Keep cowering through the step (a spent timer stands them up before the shot is judged).
    ped.timer = 30;
    ped.heading = c.bearing + Math.PI;
    const tx = ped.x, ty = ped.y + c.y, tz = ped.z;
    const cam = cameraFor(pl.x, pl.y, pl.z, tx, ty, tz);
    // Visible? Nothing else on the camera ray before the point (judged without the person, so a
    // point the sim's body volume doesn't cover still counts as on them: that's a miss to find).
    const seen = sim.traceRound(cam.cx, cam.cy, cam.cz, tx - cam.cx, ty - cam.cy, tz - cam.cz, 1, ped.id);
    if (seen.kind !== 'none') {
      res.hidden++;
      continue;
    }
    // The camera itself in a wall or behind one: skip.
    const back = sim.traceRound(pl.x, pl.y + 1.6, pl.z, cam.cx - pl.x, cam.cy - pl.y - 1.6, cam.cz - pl.z, 1);
    if (back.kind === 'wall' || back.kind === 'prop' || back.kind === 'ground') {
      res.hidden++;
      continue;
    }
    res.trials++;
    pl.weapon = weaponIndex('pistol');
    ensureCarried(pl, pl.weapon);
    pl.weapon = weaponIndex('pistol');
    pl.fireCooldown = 0;
    pl.sinceShot = 9;
    pl.mags[pl.weapon] = 15;
    pl.reload = null;
    pl.heading = cam.yaw;
    const input: InputFrame = { ...emptyInput(), firePressed: true, fire: true, aim: true, cameraYaw: cam.yaw, cameraPitch: Math.asin(-cam.ly) };
    if (mode === 'legacy') {
      const a = legacyAim(sim, cam, pl.x, pl.y, pl.z);
      input.aimYaw = a.aimYaw;
      input.aimPitch = a.aimPitch;
    } else {
      const a = legacyAim(sim, cam, pl.x, pl.y, pl.z);
      input.aimYaw = a.aimYaw;
      input.aimPitch = a.aimPitch;
      input.camX = cam.cx;
      input.camY = cam.cy;
      input.camZ = cam.cz;
      input.lookX = cam.lx;
      input.lookY = cam.ly;
      input.lookZ = cam.lz;
    }
    hitPart = null;
    const sparks = sim.sparks.length;
    sim.step(input, 1 / 60);
    if (hitPart) {
      res.hits++;
      if (hitPart === c.target) res.rightPart++;
    } else {
      res.misses.push(c);
      if (sim.sparks.length > sparks) res.blocked++;
    }
  }
  return res;
}
