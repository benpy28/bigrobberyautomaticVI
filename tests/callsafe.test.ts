/**
 * Nobody phones the police while you're hitting or shooting at them, and only people who could
 * see it report it (detection rules in CLAUDE.md):
 *  - a victim, or someone it happened right in front of, gets away first (detection 'fleeing')
 *    and dials once out of your sight (or SAFE_RANGE off), with the usual 4-7.5 s call;
 *  - being hit, or a round cracking past within NEAR_MISS, drops a call in progress; it starts
 *    over once they're safe (the crime doesn't vanish);
 *  - people inside a club two buildings away can't see a punch out in the street.
 */
import { describe, expect, it } from 'vitest';
import { CALL_DELAY_MIN, DetectionSystem, SAFE_HOLD, SAFE_RANGE, type Report } from '../src/systems/detection';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { weaponIndex, ensureCarried } from '../src/player/player';
import type { PedState } from '../src/ai/peds';

const DT = 1 / 60;
const q = (sees: number, intimidated = false) => ({ pedSeesPlayer: () => sees, pedAlive: () => true, pedIntimidated: () => intimidated, cameraAlive: () => true });

describe('detection: get away first, then call', () => {
  it('a victim in plain sight close by never calls; once out of sight they do, after the usual delay', () => {
    const d = new DetectionSystem(() => 0.5);
    d.register('assault', 0, 0, 0, { policeSaw: false, cameras: [], peds: [{ id: 1, dist: 3, instant: true }] });
    expect(d.witnesses.get(1)?.state).toBe('fleeing');
    for (let i = 0; i < 60 * 30; i++) expect(d.update(DT, q(5))).toHaveLength(0);
    expect(d.witnesses.get(1)?.state).toBe('fleeing');
    // Out of sight: SAFE_HOLD to settle, then a whole call.
    let t = 0;
    let reports: Report[] = [];
    while (!reports.length && t < 20) {
      reports = d.update(DT, q(-1));
      t += DT;
    }
    expect(reports).toHaveLength(1);
    expect(reports[0].described).toBe(true);
    expect(t).toBeGreaterThan(SAFE_HOLD + CALL_DELAY_MIN - 0.05);
  });

  it(`far enough off (${SAFE_RANGE} m) counts as safe even in sight`, () => {
    const d = new DetectionSystem(() => 0.5);
    d.register('assault', 0, 0, 0, { policeSaw: false, cameras: [], peds: [{ id: 1, dist: 3, instant: true }] });
    let reports: Report[] = [];
    for (let i = 0; i < 60 * 12 && !reports.length; i++) reports = d.update(DT, q(SAFE_RANGE + 2));
    expect(reports).toHaveLength(1);
  });

  it('hit or shot at on the phone: the call is dropped and starts over once safe', () => {
    const d = new DetectionSystem(() => 0.5);
    d.register('assault', 0, 0, 0, { policeSaw: false, cameras: [], peds: [{ id: 1, dist: 3, instant: true }] });
    for (let i = 0; i < 90; i++) d.update(DT, q(-1));
    expect(d.witnesses.get(1)?.state).toBe('calling');
    d.interrupt(1);
    expect(d.witnesses.get(1)?.state).toBe('fleeing');
    // While you're still on them: no report, however long.
    for (let i = 0; i < 60 * 20; i++) expect(d.update(DT, q(4))).toHaveLength(0);
    // Away: they phone it in after all.
    let reports: Report[] = [];
    for (let i = 0; i < 60 * 12 && !reports.length; i++) reports = d.update(DT, q(-1));
    expect(reports).toHaveLength(1);
  });

  it('someone staring to identify you is not changed by a near miss', () => {
    const d = new DetectionSystem(() => 0.5);
    d.register('brandishing', 0, 0, 0, { policeSaw: false, cameras: [], peds: [{ id: 1, dist: 30 }] });
    d.interrupt(1);
    expect(d.witnesses.get(1)?.state).toBe('noticing');
  });
});

function quiet(seed = 12): Simulation {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  (sim as unknown as { populate: () => void }).populate = () => {};
  return sim;
}

const sees = (sim: Simulation, p: PedState) => (sim as unknown as { civSees(p: PedState, ignoreCone: boolean): number }).civSees(p, true);

describe('in the city', () => {
  it('shot in the arm with an SMG: they run, never on the phone while you are shooting at them', () => {
    const sim = quiet();
    sim.player.weapon = weaponIndex('smg');
    ensureCarried(sim.player, weaponIndex('smg'));
    const p = sim.spawnPed(sim.player.x, sim.player.z + 8);
    p.heading = Math.PI;
    p.armed = false;
    p.brave = false;
    p.health = 5000; // a body that soaks it up, so the burst goes on
    let hits = 0;
    sim.bus.on('pedHit', (e) => { if (e.pedId === p.id) hits++; });
    for (let i = 0; i < 60 * 4; i++) {
      // Keep the SMG on them (aim at the arm height) while they're in range and in sight.
      const yaw = Math.atan2(p.x - sim.player.x, p.z - sim.player.z);
      const d = Math.hypot(p.x - sim.player.x, p.z - sim.player.z);
      const pitch = Math.atan2(p.y + 1.2 - (sim.player.y + 1.45), d);
      sim.step({ ...emptyInput(), cameraYaw: yaw, aimYaw: yaw, aimPitch: pitch, aim: true, fire: true }, DT);
      const w = sim.detection.witnesses.get(p.id);
      const near = sees(sim, p);
      if (near >= 0 && near < SAFE_RANGE) {
        expect(w?.state, `t=${i}`).not.toBe('calling');
        expect(p.mode).not.toBe('call');
      }
    }
    expect(hits).toBeGreaterThan(0);
    expect(sim.wanted.stars).toBe(0);
  });

  it('a caller already on the phone who is shot at drops the call and runs; the crime is still reported later', () => {
    const sim = quiet();
    sim.player.weapon = weaponIndex('pistol');
    ensureCarried(sim.player, weaponIndex('pistol'));
    const p = sim.spawnPed(sim.player.x + 2, sim.player.z + 14);
    p.heading = Math.PI;
    p.armed = false;
    p.brave = false;
    sim.crime('assault', sim.player.x, sim.player.z, { victims: [p.id] });
    // Pretend they got away and dialled.
    sim.detection.witnesses.get(p.id)!.state = 'calling';
    sim.detection.witnesses.get(p.id)!.callTimer = 5;
    p.mode = 'call';
    // A round past their head (1 m to the side).
    const yaw = Math.atan2(p.x + 1 - sim.player.x, p.z - sim.player.z);
    sim.step({ ...emptyInput(), cameraYaw: yaw, aimYaw: yaw, aimPitch: 0.03, aim: true, fire: true, firePressed: true }, DT);
    expect(sim.detection.witnesses.get(p.id)?.state).toBe('fleeing');
    expect(['flee', 'cower']).toContain(p.mode);
    // You walk off; they phone it in after all.
    sim.player.x += 300;
    for (let i = 0; i < 60 * 12 && sim.wanted.stars === 0; i++) sim.step(emptyInput(), DT);
    expect(sim.wanted.stars).toBeGreaterThan(0);
  });
});

describe('a punch in the street and a club two buildings away', () => {
  /** A club with a pavement spot `along` m along its front, outside every building. */
  function setup(along: number, seed = 1337) {
    const sim = quiet(seed);
    const S = sim as unknown as { stepCustomers(dt: number): void };
    const clubs = sim.city.buildings.map((b, i) => ({ b, i })).filter((c) => c.b.interior === 'club');
    for (const { b, i } of clubs) {
      const fx = Math.sin(b.door.facing);
      const fz = Math.cos(b.door.facing);
      const px = b.door.x + fx * 4 + fz * along;
      const pz = b.door.z + fz * 4 - fx * along;
      if (sim.city.buildingAt(px, pz) >= 0 || sim.city.waterAt(px, pz)) continue;
      sim.player.x = px;
      sim.player.z = pz;
      sim.player.y = sim.city.groundHeight(px, pz);
      sim.peds = [];
      for (let k = 0; k < 12; k++) S.stepCustomers(2);
      const inside = sim.peds.filter((p) => p.post && sim.city.buildingAt(p.post.x, p.post.z) === i);
      if (inside.length < 4) continue;
      sim.peds = [...inside];
      return { sim, club: i, inside, px, pz };
    }
    throw new Error('no club');
  }

  function punch(sim: Simulation, victim: PedState): void {
    sim.player.weapon = weaponIndex('fists');
    const yaw = Math.atan2(victim.x - sim.player.x, victim.z - sim.player.z);
    sim.player.heading = yaw;
    for (let k = 0; k < 4; k++) sim.step({ ...emptyInput(), cameraYaw: yaw, aimYaw: yaw, fire: k === 1, firePressed: k === 1 }, DT);
  }

  for (const along of [-30, 30]) {
    it(`outside, ${along} m along from the door: nobody in the club reports it; the victim does once away`, () => {
      const { sim, inside } = setup(along);
      const victim = sim.spawnPed(sim.player.x + 0.9, sim.player.z);
      victim.armed = false;
      victim.brave = false;
      victim.mode = 'idle';
      victim.timer = 1e9;
      punch(sim, victim);
      expect(victim.health).toBeLessThan(victim.maxHealth ?? 100);
      let reportAt = -1;
      const t0 = sim.time;
      let calledInSight = false;
      for (let k = 0; k < 60 * 30 && reportAt < 0; k++) {
        // (Someone who froze where they stood calls once you've gone.)
        if (k === 60 * 12) sim.player.x += 250;
        sim.step(emptyInput(), DT);
        for (const p of inside) expect(sim.detection.witnesses.has(p.id), `customer ${p.id}`).toBe(false);
        const w = sim.detection.witnesses.get(victim.id);
        if (w?.state === 'calling') {
          const d = sees(sim, victim);
          if (d >= 0 && d < SAFE_RANGE && w.callTimer > w.callDuration - 0.05) calledInSight = true;
        }
        if (sim.wanted.stars > 0) reportAt = sim.time - t0;
      }
      expect(calledInSight).toBe(false);
      // The victim got away and phoned: never within a couple of seconds.
      expect(reportAt).toBeGreaterThan(SAFE_HOLD + CALL_DELAY_MIN);
    });
  }

  it('inside the club, the people there see it and can report it', () => {
    const { sim, inside } = setup(30);
    // Walk in: stand next to a customer at their post.
    const victim = inside[0];
    victim.armed = false;
    victim.brave = false;
    sim.player.x = victim.x + 0.9;
    sim.player.z = victim.z;
    sim.player.y = victim.y;
    punch(sim, victim);
    const others = inside.filter((p) => p !== victim && sim.detection.witnesses.has(p.id));
    expect(others.length).toBeGreaterThan(0);
  });
});
