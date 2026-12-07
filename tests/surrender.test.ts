import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { City } from '../src/world/city';
import { PoliceIntel, stepCopOnFoot } from '../src/ai/police';
import type { AiContext } from '../src/ai/context';
import type { PedState } from '../src/ai/peds';
import { Rng } from '../src/core/rng';
import { personaOf, provoke, talkTo, TalkContext } from '../src/systems/dialogue';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function quiet(seed = 8) {
  const sim = new Simulation(seed);
  sim.peds = [];
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  return sim;
}

describe('surrender', () => {
  it('officers hold fire at a suspect with their hands up, even at 3 stars', () => {
    const city = new City(1337);
    const n = city.traffic.nodes[100];
    const p: PedState = {
      id: 1, role: 'cop', x: n.x, z: n.z, y: 0, vx: 0, vz: 0, heading: 0, from: 0, to: 0, mode: 'cop', timer: 0,
      threatX: 0, threatZ: 0, health: 90, alive: true, deadTime: 0, shirt: 0, pants: 0, skin: 0, phase: 0, walkSpeed: 1.4,
      fireCooldown: 0, muzzle: 0, wallet: 0, fixed: null, mugged: 0, brave: false, attackCd: 0, armed: false, fightTarget: -1,
    };
    const ctx: AiContext = {
      city, time: 0, rng: new Rng(1), vehicles: [], peds: [p],
      player: { x: n.x, z: n.z + 12, vx: 0, vz: 0, heading: 0, vehicleId: null, onFoot: true, alive: true },
    };
    const intel = (surrendered: boolean): PoliceIntel => ({
      stars: 3, liveFix: true, knownX: n.x, knownZ: n.z + 12, playerSpeed: 0, playerVx: 0, playerVz: 0, playerHeading: 0, dangerous: true, surrendered,
    });
    let shots = 0;
    for (let i = 0; i < 60 * 3; i++) if (stepCopOnFoot(p, ctx, intel(true), true, DT).shoot > 0) shots++;
    expect(shots).toBe(0);
    for (let i = 0; i < 60 * 3; i++) if (stepCopOnFoot(p, ctx, intel(false), true, DT).shoot > 0) shots++;
    expect(shots).toBeGreaterThan(0);
  });

  it('hands up at 1-2 stars: they walk up and cuff you quickly, and the bail is halved', () => {
    const sim = quiet();
    sim.cash = 1000;
    sim.wanted.setMinimum(2);
    const cop = sim.spawnPed(sim.player.x + Math.sin(sim.player.heading) * 8, sim.player.z + Math.cos(sim.player.heading) * 8, 'cop');
    cop.heading = sim.player.heading + Math.PI;
    let cuffedAt = -1;
    const hp = sim.player.health;
    for (let i = 0; i < 60 * 15 && cuffedAt < 0; i++) {
      sim.step({ ...emptyInput(), horn: true, moveZ: 1 }, DT);
      if (sim.death?.kind === 'cuffed') cuffedAt = sim.time;
    }
    expect(sim.handsUp || cuffedAt > 0).toBe(true);
    expect(cuffedAt).toBeGreaterThan(0);
    expect(sim.player.health).toBe(hp);
    run(sim, 5);
    expect(sim.death).toBeNull();
    // 15% of $1000 is under the $250 minimum: half of that.
    expect(sim.cash).toBe(1000 - 125);
  });

  it("you can't walk while your hands are up", () => {
    const sim = quiet();
    const x = sim.player.x;
    const z = sim.player.z;
    run(sim, 1, { horn: true, moveZ: 1, sprint: true });
    expect(Math.hypot(sim.player.x - x, sim.player.z - z)).toBeLessThan(0.3);
    expect(sim.handsUp).toBe(true);
  });
});

describe('officers and a wanted suspect', () => {
  const base: TalkContext = {
    hour: 12, district: 'downtown' as TalkContext['district'], talks: 0, provokes: 0, wanted: 0, notorious: false, gunOut: false,
    hurt: false, tired: false, hungry: false, role: 'cop', armed: true, brave: true,
  };
  it('no small talk: they order you down', () => {
    const per = personaOf(3, 1);
    const calm = talkTo(per, base, new Rng(2));
    expect(calm.reaction === 'chat' || calm.reaction === 'leave').toBe(true);
    const w = talkTo(per, { ...base, wanted: 2 }, new Rng(2));
    expect(w.reaction).toBe('warn');
    expect(w.them).toMatch(/ground|arrest|knees|Hands|coming with me/);
    const pv = provoke(per, { ...base, wanted: 1, provokes: 3 }, new Rng(2));
    expect(pv.reaction).toBe('warn');
  });
});
