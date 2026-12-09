import { describe, expect, it } from 'vitest';
import { SHOT_KICK_CAP, SHOTGUN_KICK_CAP, Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { ensureCarried, WEAPONS, weaponIndex, type WeaponId } from '../src/player/player';
import type { PedState } from '../src/ai/peds';
import type { GameEvents } from '../src/core/events';

const DT = 1 / 60;

/** You and one person `dist` m east of you; you fire `id` at their chest through the full step path. */
function scene(dist: number, health = 60) {
  const sim = new Simulation(21);
  sim.peds = [];
  sim.vehicles = sim.vehicles.filter((v) => Math.hypot(v.x - sim.player.x, v.z - sim.player.z) > 40);
  const p = sim.spawnPed(sim.player.x + dist, sim.player.z, 'civ');
  p.x = sim.player.x + dist;
  p.z = sim.player.z;
  p.y = sim.player.y;
  p.health = health;
  p.mode = 'idle';
  return { sim, p };
}

function fire(sim: Simulation, id: WeaponId, target: { x: number; y: number; z: number }) {
  const pl = sim.player;
  pl.weapon = weaponIndex(id);
  ensureCarried(pl, pl.weapon);
  pl.weapon = weaponIndex(id);
  pl.fireCooldown = 0;
  pl.sinceShot = 9;
  pl.reload = null;
  pl.mags[pl.weapon] = 30;
  const dx = target.x - pl.x;
  const dz = target.z - pl.z;
  const yaw = Math.atan2(dx, dz);
  const pitch = Math.atan2(target.y - (pl.y + 1.45), Math.hypot(dx, dz));
  pl.heading = yaw;
  sim.step({ ...emptyInput(), firePressed: true, fire: true, aim: true, cameraYaw: yaw, aimYaw: yaw, aimPitch: pitch }, DT);
}

describe('knockback per shot', () => {
  it('a point-blank shotgun kill shoves the body at most a little; it no longer slides metres', () => {
    for (let k = 0; k < 6; k++) {
      const { sim, p } = scene(2.5, 60);
      const x0 = p.x;
      const z0 = p.z;
      fire(sim, 'shotgun', { x: p.x, y: p.y + 1.2, z: p.z });
      expect(p.alive).toBe(false);
      expect(Math.hypot(p.vx, p.vz)).toBeLessThanOrEqual(SHOTGUN_KICK_CAP + 1e-6);
      for (let i = 0; i < 180; i++) sim.step(emptyInput(), DT);
      expect(Math.hypot(p.x - x0, p.z - z0)).toBeLessThan(2);
    }
  });

  /** The shove each hit of one trigger pull gave (summed per person), read off hitPed's arguments. */
  function shoves(sim: Simulation): Map<number, number> {
    const m = new Map<number, number>();
    const o = sim as unknown as { hitPed: (p: PedState, a: number, kx: number, kz: number, ...rest: unknown[]) => void };
    const orig = o.hitPed.bind(sim);
    o.hitPed = (p, a, kx, kz, ...rest) => {
      m.set(p.id, (m.get(p.id) ?? 0) + Math.hypot(kx, kz));
      orig(p, a, kx, kz, ...rest);
    };
    return m;
  }

  it('a shotgun further off and every other gun stay within the small-arms cap', () => {
    const { sim, p } = scene(9, 5000);
    const m = shoves(sim);
    fire(sim, 'shotgun', { x: p.x, y: p.y + 1.2, z: p.z });
    expect(m.get(p.id)).toBeGreaterThan(0);
    expect(m.get(p.id)).toBeLessThanOrEqual(SHOT_KICK_CAP + 1e-6);
    for (const id of ['pistol', 'rifle', 'sniper', 'smg'] as WeaponId[]) {
      const s = scene(6, 5000);
      const ms = shoves(s.sim);
      fire(s.sim, id, { x: s.p.x, y: s.p.y + 1.2, z: s.p.z });
      expect(ms.get(s.p.id), id).toBeLessThanOrEqual(SHOT_KICK_CAP + 1e-6);
      expect(ms.get(s.p.id), id).toBeGreaterThan(0);
    }
  });

  it('a hand cannon round still knocks someone off their feet (its own blow, not the capped shove)', () => {
    const { sim, p } = scene(6, 5000);
    fire(sim, 'revolver', { x: p.x, y: p.y + 1.2, z: p.z });
    expect(p.down ?? 0).toBeGreaterThan(0);
  });
});

describe('hit events', () => {
  it('pedHit says where the shot came from and with what', () => {
    const { sim, p } = scene(6, 5000);
    const hits: GameEvents['pedHit'][] = [];
    sim.bus.on('pedHit', (e) => hits.push(e));
    fire(sim, 'pistol', { x: p.x, y: p.y + 1.2, z: p.z });
    expect(hits.length).toBe(1);
    expect(hits[0].kind).toBe('pistol');
    expect(hits[0].sx).toBeCloseTo(sim.player.x, 1);
    expect(hits[0].sz).toBeCloseTo(sim.player.z, 1);
    // A blast: its centre and the cause.
    hits.length = 0;
    sim.explode(p.x + 2, p.y + 0.5, p.z, 7, 30, false);
    expect(hits.length).toBe(1);
    expect(hits[0].kind).toBe('blast');
    expect(hits[0].sx).toBeCloseTo(p.x + 2, 1);
  });

  function body(_sim: Simulation, p: PedState) {
    p.alive = false;
    p.health = 0;
    p.mode = 'dead';
    p.deadTime = 2;
    p.vx = 0;
    p.vz = 0;
  }

  it('a round into a body on the ground: corpseHit, no pedHit', () => {
    const { sim, p } = scene(5, 60);
    body(sim, p);
    const corpse: GameEvents['corpseHit'][] = [];
    let ped = 0;
    sim.bus.on('corpseHit', (e) => corpse.push(e));
    sim.bus.on('pedHit', () => ped++);
    fire(sim, 'pistol', { x: p.x, y: p.y + 0.2, z: p.z });
    expect(corpse.length).toBe(1);
    expect(ped).toBe(0);
    expect(corpse[0].pedId).toBe(p.id);
    expect(corpse[0].kind).toBe('pistol');
    expect(corpse[0].dx).toBeGreaterThan(0.9); // travelling east, away from you
    expect(Math.abs(corpse[0].x - p.x)).toBeLessThan(0.7);
  });

  it('a body lying between you and someone standing does not stop a round at the standing person', () => {
    const { sim, p } = scene(4, 60);
    body(sim, p);
    const q = sim.spawnPed(p.x + 4, p.z, 'civ');
    q.x = p.x + 4;
    q.z = p.z;
    q.y = p.y;
    q.health = 5000;
    q.mode = 'idle';
    const hit: number[] = [];
    let corpses = 0;
    sim.bus.on('pedHit', (e) => hit.push(e.pedId));
    sim.bus.on('corpseHit', () => corpses++);
    fire(sim, 'pistol', { x: q.x, y: q.y + 1.3, z: q.z });
    expect(hit).toEqual([q.id]);
    expect(corpses).toBe(0);
  });

  it('a blast near a body jolts it (corpseHit away from the blast)', () => {
    const { sim, p } = scene(6, 60);
    body(sim, p);
    const corpse: GameEvents['corpseHit'][] = [];
    sim.bus.on('corpseHit', (e) => corpse.push(e));
    sim.explode(p.x - 2, p.y + 0.5, p.z, 7, 60, false);
    expect(corpse.length).toBe(1);
    expect(corpse[0].kind).toBe('blast');
    expect(corpse[0].dx).toBeGreaterThan(0.5);
  });

  it('melee still reports the weapon', () => {
    const { sim, p } = scene(1.2, 5000);
    const kinds: string[] = [];
    sim.bus.on('pedHit', (e) => kinds.push(e.kind));
    void WEAPONS;
    fire(sim, 'bat', { x: p.x, y: p.y + 1.2, z: p.z });
    expect(kinds).toEqual(['bat']);
  });
});
