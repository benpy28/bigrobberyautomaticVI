import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { insideBase, TOWER_TOP } from '../src/world/military';
import { darkAt, floodlit, NIGHT_SIGHT, SOLDIER_SIGHT, soldierCanSee, type SoldierState } from '../src/ai/army';
import type { PedState } from '../src/ai/peds';

const DT = 1 / 60;

/** Walk you (on foot) to (x, z) at `speed` m/s, a step at a time. Returns the seconds it took. */
function walk(sim: Simulation, x: number, z: number, speed = 1.4, until?: () => boolean): number {
  let t = 0;
  for (let i = 0; i < 60 * 120; i++) {
    const p = sim.player;
    const dx = x - p.x;
    const dz = z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05 || until?.()) break;
    const s = Math.min(d, speed * DT);
    p.x += (dx / d) * s;
    p.z += (dz / d) * s;
    p.y = sim.city.groundHeight(p.x, p.z);
    p.heading = Math.atan2(dx, dz);
    sim.step({ ...emptyInput(), cameraYaw: p.heading }, DT);
    t += DT;
  }
  return t;
}

function hold(sim: Simulation, s: number, until?: () => boolean): number {
  let t = 0;
  for (let i = 0; i < Math.round(s / DT); i++) {
    if (until?.()) break;
    sim.step(emptyInput(), DT);
    t += DT;
  }
  return t;
}

const soldiers = (sim: Simulation, role?: string): PedState[] => sim.peds.filter((p) => p.alive && p.soldier && (!role || p.soldier.role === role));

/** You, outside the base and close enough for the garrison to be posted (noon, clear). */
function scene(seed = 41) {
  const sim = new Simulation(seed);
  sim.clock = 0.5;
  const base = sim.city.base!;
  return { sim, base };
}

// Whole-sim scenes (up to ~200 s of play stepped): room to finish when the suite runs in parallel.
describe('Fort Bayview garrison', { timeout: 180000 }, () => {
  it('towers at the corners, guards at the gate, tanks and helipad, two patrols; structures are solid', () => {
    const { sim, base } = scene();
    expect(base.guards.filter((g) => g.role === 'tower').length).toBe(4);
    expect(base.guards.filter((g) => g.role === 'patrol').length).toBe(2);
    expect(base.structures.some((s) => s.kind === 'barracks')).toBe(true);
    expect(base.structures.filter((s) => s.kind === 'container' || s.kind === 'sandbags').length).toBeGreaterThanOrEqual(4);
    // The wire is down at the breach: you can see (and walk) through.
    const b = base.breach;
    expect(sim.city.lineOfSight(b.x - 4, b.z, b.x + 2, b.z)).toBe(true);
    expect(sim.city.lineOfSight(b.x - 4, b.z + 3, b.x + 2, b.z + 3)).toBe(false);
    sim.player.x = base.gate.x;
    sim.player.z = base.gate.z - 60;
    hold(sim, 1.5);
    expect(soldiers(sim).length).toBe(base.guards.length);
    // Tower guards stand on their towers.
    for (const p of soldiers(sim, 'tower')) expect(p.y).toBeCloseTo(sim.city.groundHeight(p.x, p.z) + TOWER_TOP, 1);
  });

  it('walking in through the gate in the open is seen within a few seconds: the alarm, three stars', () => {
    const { sim, base } = scene();
    sim.player.x = base.gate.x;
    sim.player.z = base.gate.z - 25;
    hold(sim, 1.5);
    expect(sim.baseAlarm).toBe(false);
    walk(sim, base.gate.x, base.gate.z - 1);
    expect(sim.baseAlarm).toBe(false); // seen outside: nothing yet
    let inside = 0;
    walk(sim, base.gate.x, base.gate.z + 20, 1.4, () => {
      if (insideBase(base, sim.px, sim.pz)) inside += DT;
      return sim.baseAlarm;
    });
    expect(sim.baseAlarm).toBe(true);
    expect(inside).toBeLessThan(4);
    expect(sim.wanted.stars).toBeGreaterThanOrEqual(3);
  });

  it('an unseen approach through the breach behind the barracks is possible', () => {
    const { sim, base } = scene();
    const b = base.breach;
    sim.player.x = b.x - 40;
    sim.player.z = b.z;
    // Wait for both patrols to be over on the east side.
    const east = () => soldiers(sim, 'patrol').length === 2 && soldiers(sim, 'patrol').every((p) => p.x > base.yard.minX + 32);
    hold(sim, 1.5);
    hold(sim, 200, east);
    expect(east()).toBe(true);
    walk(sim, b.x - 2, b.z);
    walk(sim, b.x + 2, b.z);
    expect(insideBase(base, sim.px, sim.pz)).toBe(true);
    hold(sim, 6);
    expect(sim.baseAlarm).toBe(false);
    expect(sim.wanted.stars).toBe(0);
    // Nobody is even suspicious.
    for (const p of soldiers(sim)) expect(p.soldier!.aware).toBeLessThan(0.3);
  });

  it('the alarm brings reinforcements out of the barracks', () => {
    const { sim, base } = scene();
    sim.player.x = base.gate.x;
    sim.player.z = base.gate.z - 25;
    hold(sim, 1.5);
    const before = soldiers(sim).length;
    sim.raiseBaseAlarm(true, sim.px, sim.pz);
    hold(sim, 2.5);
    const reserves = soldiers(sim, 'reserve');
    expect(reserves.length).toBeGreaterThanOrEqual(4);
    expect(soldiers(sim).length).toBeGreaterThanOrEqual(before + 4);
    const d = base.barracksDoor;
    // They came out of the barracks door.
    expect(reserves.some((p) => Math.hypot(p.x - d.x, p.z - d.z) < 12)).toBe(true);
    expect(sim.wanted.stars).toBeGreaterThanOrEqual(3);
  });

  it('a guard who sees a body in the yard raises the alarm', () => {
    const { sim, base } = scene();
    sim.player.x = base.gate.x;
    sim.player.z = base.gate.z - 60;
    hold(sim, 1.5);
    // The helipad guard looks east along the back of the yard: a body lies in front of them.
    const guard = soldiers(sim, 'helipad')[0];
    const body = sim.spawnPed(guard.x + 5, guard.z, 'civ');
    body.alive = false;
    body.health = 0;
    body.deadTime = 1;
    hold(sim, 1.5);
    expect(sim.baseAlarm).toBe(true);
  });

  it('a shot they hear sends guards to look, without the alarm', () => {
    const { sim, base } = scene();
    sim.player.x = base.breach.x - 30;
    sim.player.z = base.breach.z;
    hold(sim, 1.5);
    (sim as unknown as { soldiersHear(x: number, z: number): void }).soldiersHear(base.breach.x - 30, base.breach.z);
    const heard = soldiers(sim).filter((p) => p.soldier!.noiseT > 0);
    expect(heard.length).toBeGreaterThan(0);
    expect(sim.baseAlarm).toBe(false);
  });

  it('at night they see a little over half as far, except in a floodlight', () => {
    const { base } = scene();
    const s: SoldierState = { role: 'tower', slot: 0, facing: 0, postX: 0, postZ: 0, up: TOWER_TOP, route: -1, leg: 0, aware: 0, noiseX: 0, noiseZ: 0, noiseT: 0 };
    const far = SOLDIER_SIGHT.tower.range * 0.8;
    expect(soldierCanSee(s, 0, 0, 0, 0, far, false, false, 1)).toBeCloseTo(far);
    expect(soldierCanSee(s, 0, 0, 0, 0, far, true, false, 1)).toBe(-1);
    expect(soldierCanSee(s, 0, 0, 0, 0, far, true, true, 1)).toBeCloseTo(far);
    expect(soldierCanSee(s, 0, 0, 0, 0, SOLDIER_SIGHT.tower.range * NIGHT_SIGHT * 0.9, true, false, 1)).toBeGreaterThan(0);
    expect(darkAt(0.05)).toBe(true);
    expect(darkAt(0.5)).toBe(false);
    // The yard round the gate and the tanks is floodlit; out in the street isn't.
    expect(floodlit(base, base.gate.x, base.gate.z + 3)).toBe(true);
    expect(floodlit(base, base.gate.x, base.gate.z - 40)).toBe(false);
  });

  it('a well-aimed rifle round can clear a tower; the guard stays up there', () => {
    const { sim, base } = scene();
    sim.player.x = base.gate.x;
    sim.player.z = base.gate.z - 60;
    hold(sim, 1.5);
    const t = soldiers(sim, 'tower')[0];
    const rifle = { id: 'sniper', damage: 95, knockback: 1, range: 400, explosive: 0, tracer: 0xffffff };
    const ox = t.x - 30;
    const oz = t.z - 40;
    const oy = sim.city.groundHeight(ox, oz) + 1.45;
    const dx = t.x - ox;
    const dy = t.y + 1.75 - oy;
    const dz = t.z - oz;
    const l = Math.hypot(dx, dy, dz);
    (sim as unknown as { hitscan(s: object): void }).hitscan({ weapon: rifle, ox, oy, oz, dx: dx / l, dy: dy / l, dz: dz / l });
    expect(t.alive).toBe(false);
    hold(sim, 1);
    expect(t.y).toBeCloseTo(sim.city.groundHeight(t.x, t.z) + TOWER_TOP, 1);
  });
  it('a crime a gate guard sees down the street is for the police; at the fence it is the alarm', () => {
    const { sim, base } = scene();
    const cx = (base.yard.minX + base.yard.maxX) / 2;
    const place = (x: number, z: number) => {
      sim.player.x = x;
      sim.player.z = z;
      sim.player.y = sim.city.groundHeight(x, z);
    };
    const sees = () => {
      const s = sim as unknown as { soldierSees(p: PedState): number };
      return soldiers(sim, 'gate').some((g) => {
        g.heading = Math.atan2(sim.px - g.x, sim.pz - g.z);
        return s.soldierSees(g) >= 0;
      });
    };
    // Down the street, seen through the open gate (the west gate guard looks out past the gatepost).
    place(cx + 30, base.yard.minZ - 25);
    hold(sim, 1.5);
    expect(sees()).toBe(true);
    sim.crime('assault');
    expect(sim.baseAlarm).toBe(false);
    // At the fence.
    place(cx + 6, base.yard.minZ - 4);
    expect(sees()).toBe(true);
    sim.crime('assault');
    expect(sim.baseAlarm).toBe(true);
  });

  it('the garrison stands down once you are well away, and is posted again when you come back', () => {
    const { sim, base } = scene();
    sim.player.x = base.gate.x;
    sim.player.z = base.gate.z - 60;
    hold(sim, 1.5);
    expect(soldiers(sim).length).toBe(base.guards.length);
    sim.player.x = base.gate.x + 520;
    sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
    hold(sim, 3);
    expect(sim.peds.filter((p) => p.soldier).length).toBe(0);
    sim.player.x = base.gate.x;
    sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
    hold(sim, 1.5);
    expect(soldiers(sim).length).toBe(base.guards.length);
  });
});
