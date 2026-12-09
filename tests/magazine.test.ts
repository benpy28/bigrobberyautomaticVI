import { describe, expect, it } from 'vitest';
import { emptyInput, type InputFrame } from '../src/core/input';
import { createPlayer, selectWeapon, updateWeapon, weaponIndex, WEAPONS, type PlayerState, type WeaponId, ensureCarried, slotOf } from '../src/player/player';
import {
  MAGAZINES, magCapacity, npcGunFired, npcGunReady, npcGunTick, npcReloadTime, npcStartRounds, reloadProgress, type GunEvent, type NpcGunHolder,
} from '../src/player/magazine';
import { Simulation } from '../src/game/simulation';

const DT = 1 / 60;

function armed(id: WeaponId): PlayerState {
  const p = createPlayer(0, 0);
  const i = weaponIndex(id);
  ensureCarried(p, i);
  p.weapon = i;
  return p;
}

/** One step: cooldowns tick as stepPlayerOnFoot does, then the trigger. */
function step(p: PlayerState, inp: Partial<InputFrame>, log?: GunEvent[]): number {
  p.fireCooldown = Math.max(0, p.fireCooldown - DT);
  p.fireQueued = Math.max(0, (p.fireQueued ?? 0) - DT);
  return updateWeapon(p, { ...emptyInput(), ...inp }, () => 0.5, DT, (e) => log?.push(e)).length;
}

function run(p: PlayerState, inp: Partial<InputFrame>, seconds: number, log?: GunEvent[]): number {
  let shots = 0;
  for (let i = 0; i < Math.round(seconds / DT); i++) shots += step(p, inp, log) > 0 ? 1 : 0;
  return shots;
}

describe('magazine table', () => {
  it('melee has none; every gun has a realistic magazine and reload', () => {
    for (const w of WEAPONS) {
      const m = MAGAZINES[w.id];
      if (w.melee) expect(m.capacity).toBe(0);
      else {
        expect(m.capacity).toBeGreaterThan(0);
        expect(m.reload).toBeGreaterThan(0);
      }
    }
    expect(magCapacity('pistol')).toBeGreaterThanOrEqual(12);
    expect(magCapacity('pistol')).toBeLessThanOrEqual(17);
    expect(magCapacity('revolver')).toBe(6);
    expect(magCapacity('smg')).toBe(30);
    expect(magCapacity('rifle')).toBe(30);
    expect(magCapacity('lmg')).toBe(100);
    expect(magCapacity('launcher')).toBe(1);
    expect(MAGAZINES.shotgun.tube).toBe(true);
    expect(MAGAZINES.lmg.reload).toBeGreaterThan(MAGAZINES.rifle.reload);
    expect(MAGAZINES.pistol.reload).toBeLessThan(MAGAZINES.revolver.reload);
  });
  it('a new player starts with every gun full', () => {
    const p = createPlayer(0, 0);
    WEAPONS.forEach((w, i) => expect(p.mags[i]).toBe(magCapacity(w.id)));
    expect(p.reload).toBeNull();
  });
});

describe('player reloading', () => {
  it('fires a magazine, clicks dry, auto-reloads in the reload time, then fires again', () => {
    const p = armed('pistol');
    const log: GunEvent[] = [];
    let shots = 0;
    for (let k = 0; k < 15; k++) {
      p.fireCooldown = 0;
      shots += step(p, { firePressed: true }, log) ? 1 : 0;
    }
    expect(shots).toBe(15);
    expect(p.mags[p.weapon]).toBe(0);
    p.fireCooldown = 0;
    expect(step(p, { firePressed: true }, log)).toBe(0);
    expect(log).toEqual(['dryFire', 'reloadStart']);
    expect(p.reload).not.toBeNull();
    // No firing while reloading.
    expect(run(p, { fire: true, firePressed: true }, 1.3)).toBe(0);
    expect(reloadProgress(p)).toBeGreaterThan(0.85);
    run(p, {}, 0.12, log);
    expect(p.reload).toBeNull();
    expect(log[log.length - 1]).toBe('reloadEnd');
    expect(p.mags[p.weapon]).toBe(15);
    expect(step(p, { firePressed: true })).toBe(1);
  });

  it('R reloads a part-empty magazine; a full one does nothing', () => {
    const p = armed('rifle');
    step(p, { reload: true });
    expect(p.reload).toBeNull();
    p.mags[p.weapon] = 11;
    step(p, { reload: true });
    expect(p.reload).not.toBeNull();
    run(p, {}, MAGAZINES.rifle.reload - 0.1);
    expect(p.mags[p.weapon]).toBe(11);
    run(p, {}, 0.15);
    expect(p.mags[p.weapon]).toBe(30);
    // Melee: nothing to reload.
    const f = armed('bat');
    step(f, { reload: true });
    expect(f.reload).toBeNull();
  });

  it('a pump shotgun loads shell by shell; firing stops it after the shell in hand', () => {
    const p = armed('shotgun');
    const log: GunEvent[] = [];
    p.mags[p.weapon] = 2;
    step(p, { reload: true }, log);
    run(p, {}, 1.05, log); // two shells in (0.5 s each)
    expect(p.mags[p.weapon]).toBe(4);
    expect(log.filter((e) => e === 'shellIn').length).toBe(2);
    // Pull the trigger half way into the next shell: it finishes that shell, then fires.
    expect(step(p, { firePressed: true }, log)).toBe(0);
    let fired = 0;
    let at = 0;
    for (let i = 1; i <= 40 && !fired; i++) {
      fired = step(p, {}, log);
      at = i;
    }
    expect(fired).toBeGreaterThan(0);
    expect(at * DT).toBeLessThan(0.5);
    expect(p.mags[p.weapon]).toBe(4); // 5 loaded, one fired
    expect(p.reload).toBeNull();
    // Left alone, it fills the tube to 7.
    p.fireCooldown = 0;
    step(p, { reload: true });
    run(p, {}, 1.6);
    expect(p.mags[p.weapon]).toBe(7);
    expect(p.reload).toBeNull();
  });

  it('switching guns cancels a reload: a magazine keeps its old count, a tube its loaded shells', () => {
    const p = armed('smg');
    const sg = weaponIndex('shotgun');
    ensureCarried(p, sg);
    const smg = weaponIndex('smg');
    p.mags[smg] = 4;
    step(p, { reload: true });
    run(p, {}, 1.5);
    expect(selectWeapon(p, sg)).toBe(true);
    expect(p.reload).toBeNull();
    expect(p.mags[smg]).toBe(4);
    p.mags[sg] = 0;
    step(p, { reload: true });
    run(p, {}, 1.2); // two shells
    expect(selectWeapon(p, smg)).toBe(true);
    expect(p.mags[sg]).toBe(2);
    // Each gun kept its own count.
    expect(selectWeapon(p, sg)).toBe(true);
    expect(p.mags[sg]).toBe(2);
  });

  it('knocked down or swimming stops a reload', () => {
    const p = armed('rifle');
    p.mags[p.weapon] = 3;
    step(p, { reload: true });
    p.down = 1;
    step(p, {});
    expect(p.reload).toBeNull();
    expect(p.mags[p.weapon]).toBe(3);
    p.down = 0;
    step(p, { reload: true });
    p.swimming = true;
    step(p, {});
    expect(p.reload).toBeNull();
  });

  it('a gun put in the locker comes back full', () => {
    const p = armed('lmg');
    const i = p.weapon;
    p.mags[i] = 7;
    const k = slotOf(p, i);
    p.slots[k] = -1;
    p.weapon = weaponIndex('fists');
    step(p, {});
    p.slots[k] = i;
    p.weapon = i;
    expect(p.mags[i]).toBe(100);
  });

  it('sprinting is allowed while reloading', () => {
    const p = armed('pistol');
    p.mags[p.weapon] = 0;
    step(p, { reload: true, sprint: true });
    expect(p.reload).not.toBeNull();
    run(p, { sprint: true }, 1.5);
    expect(p.mags[p.weapon]).toBe(15);
  });
});

describe('reloading in the game', () => {
  it('holding fire with an SMG empties the magazine, pauses for the reload, then carries on', () => {
    const sim = new Simulation(41);
    sim.peds = [];
    const p = sim.player;
    const smg = weaponIndex('smg');
    ensureCarried(p, smg);
    expect(sim.mode.mode).toBe('onFoot');
    sim.step({ ...emptyInput(), digit: slotOf(p, smg) }, DT);
    expect(p.weapon).toBe(smg);
    const starts: number[] = [];
    const ends: number[] = [];
    sim.bus.on('reloadStart', ({ weapon, time }) => {
      expect(weapon).toBe('smg');
      expect(time).toBeCloseTo(2.0);
      starts.push(sim.time);
    });
    sim.bus.on('reloadEnd', ({ complete }) => complete && ends.push(sim.time));
    const shotTimes: number[] = [];
    for (let i = 0; i < 60 * 5; i++) {
      const before = sim.player.mags[smg];
      sim.step({ ...emptyInput(), fire: true, cameraYaw: -Math.PI / 2, aimPitch: 0.6 }, DT);
      if (sim.player.mags[smg] === before - 1) shotTimes.push(sim.time);
    }
    // The first magazine, the pause, then firing again.
    expect(shotTimes.length).toBeGreaterThan(30);
    const gaps = shotTimes.slice(1).map((t, i) => t - shotTimes[i]);
    const long = gaps.map((g, i) => [g, i] as const).filter(([g]) => g > 0.5);
    expect(long.length).toBeGreaterThanOrEqual(1);
    expect(long[0][1]).toBe(29); // after exactly 30 rounds
    expect(long[0][0]).toBeGreaterThan(2.0);
    expect(long[0][0]).toBeLessThan(2.0 + 0.2);
    expect(starts.length).toBeGreaterThanOrEqual(1);
    expect(ends.length).toBeGreaterThanOrEqual(1);
    expect(ends[0] - starts[0]).toBeCloseTo(2.0, 1);
  }, 60000);

  it('respawning (or an arrest) resets every magazine to full', () => {
    const sim = new Simulation(41);
    const pi = weaponIndex('pistol');
    sim.player.mags[pi] = 2;
    (sim as unknown as { respawn(): void }).respawn();
    expect(sim.player.mags[pi]).toBe(15);
    expect(sim.player.reload).toBeNull();
  }, 60000);
});

describe('NPC magazines', () => {
  const cycle = (id: number, gun: WeaponId) => {
    const h: NpcGunHolder = { id };
    const out: string[] = [];
    for (let i = 0; i < 60 * 40; i++) {
      npcGunTick(h, gun, DT);
      if (i % 30 === 0 && npcGunReady(h)) {
        npcGunFired(h, gun);
        out.push(`f${i}`);
      } else if (!npcGunReady(h)) out.push('r');
    }
    return out.join(',');
  };
  it('is deterministic per person and staggered between people', () => {
    expect(cycle(5, 'pistol')).toBe(cycle(5, 'pistol'));
    const starts = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((id) => npcStartRounds(id, 'pistol')));
    expect(starts.size).toBeGreaterThan(2);
    for (const id of [1, 2, 3, 40, 999]) {
      const n = npcStartRounds(id, 'rifle');
      expect(n).toBeGreaterThanOrEqual(15);
      expect(n).toBeLessThanOrEqual(30);
      const t = npcReloadTime(id, 'pistol');
      expect(t).toBeGreaterThanOrEqual(MAGAZINES.pistol.reload * 0.9 - 1e-9);
      expect(t).toBeLessThanOrEqual(MAGAZINES.pistol.reload * 1.3 + 1e-9);
    }
  });
  it('an NPC fires its magazine dry, pauses for its reload, then fires a full one', () => {
    const h: NpcGunHolder = { id: 12 };
    npcGunTick(h, 'pistol', DT);
    const first = h.mag!;
    for (let k = 0; k < first; k++) {
      expect(npcGunReady(h)).toBe(true);
      npcGunFired(h, 'pistol');
    }
    expect(npcGunReady(h)).toBe(false);
    let t = 0;
    while (!npcGunReady(h)) {
      npcGunTick(h, 'pistol', DT);
      t += DT;
    }
    expect(t).toBeCloseTo(npcReloadTime(12, 'pistol'), 1);
    expect(h.mag).toBe(15);
  });
});
