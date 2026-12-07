import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { City } from '../src/world/city';
import { PoliceIntel, stepCopOnFoot } from '../src/ai/police';
import type { AiContext } from '../src/ai/context';
import type { PedState } from '../src/ai/peds';
import { Rng } from '../src/core/rng';
import { SearchCoordinator } from '../src/ai/search';
import { fireEscapes } from '../src/world/roofs';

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

describe('arrest needs the officer right beside you', () => {
  const city = new City(1337);
  const node = city.traffic.nodes[100];
  const cop = (): PedState => ({
    id: 1, role: 'cop', x: node.x, z: node.z, y: city.groundHeight(node.x, node.z), vx: 0, vz: 0, heading: 0, from: 0, to: 0, mode: 'cop', timer: 0,
    threatX: 0, threatZ: 0, health: 90, alive: true, deadTime: 0, shirt: 0, pants: 0, skin: 0, phase: 0, walkSpeed: 1.4,
    fireCooldown: 0, muzzle: 0, wallet: 0, fixed: null, mugged: 0, brave: false, attackCd: 0, armed: false, fightTarget: -1,
  });
  const ctx = (px: number, pz: number, p: PedState): AiContext => ({
    city, time: 0, rng: new Rng(1), vehicles: [], peds: [p],
    player: { x: px, z: pz, vx: 0, vz: 0, heading: 0, vehicleId: null, onFoot: true, alive: true },
  });
  const intel = (o: Partial<PoliceIntel> = {}): PoliceIntel => ({
    stars: 1, liveFix: false, knownX: node.x, knownZ: node.z, playerSpeed: 0, playerVx: 0, playerVz: 0, playerHeading: 0, dangerous: false, ...o,
  });

  it('standing on the last known position is not standing next to the suspect', () => {
    const p = cop();
    // The suspect is 60 m away; the officer is right on the search point.
    const a = stepCopOnFoot(p, ctx(node.x + 60, node.z, p), intel(), false, DT);
    expect(a.arresting).toBe(false);
  });

  it('beside you and seeing you: cuffs; the same spot below a roof you stand on: no', () => {
    const p = cop();
    const ground = p.y;
    expect(stepCopOnFoot(p, ctx(p.x + 1, p.z, p), intel({ liveFix: true, playerY: ground }), true, DT).arresting).toBe(true);
    const q = cop();
    expect(stepCopOnFoot(q, ctx(q.x + 1, q.z, q), intel({ liveFix: true, playerY: ground + 8 }), true, DT).arresting).toBe(false);
    // Without sight (round a corner, through a wall) they can't cuff you either.
    const r = cop();
    expect(stepCopOnFoot(r, ctx(r.x + 1, r.z, r), intel({ liveFix: true, playerY: ground }), false, DT).arresting).toBe(false);
  });

  it('in the sim: an officer at the search point far from you never starts an arrest', () => {
    const sim = quiet();
    sim.wanted.setMinimum(1);
    sim.knownX = sim.player.x + 70;
    sim.knownZ = sim.player.z;
    const c = sim.spawnPed(sim.knownX, sim.knownZ, 'cop');
    c.heading = Math.PI;
    run(sim, 4);
    expect(sim.death).toBeNull();
  });

  it('underground on the metro nobody can cuff you at the entrance', () => {
    const sim = quiet();
    const st = sim.metroStations[0];
    sim.player.x = st.x;
    sim.player.z = st.z;
    sim.player.y = sim.city.groundHeight(st.x, st.z);
    sim.cash = 100;
    sim.wanted.setMinimum(1);
    sim.metro = { from: st.id, to: (st.id + 1) % sim.metroStations.length, t: 30 };
    const c = sim.spawnPed(st.x + 0.8, st.z, 'cop');
    c.heading = -Math.PI / 2;
    run(sim, 4);
    expect(sim.death).toBeNull();
  });

  it('up on a roof: the officers wait at the foot of the ladder and the search watches the ladders', () => {
    const sim = quiet();
    const e = sim.fireEscapes[0];
    sim.player.x = e.topX;
    sim.player.z = e.topZ;
    sim.player.y = e.y1;
    expect(sim.playerUpHigh()).toBe(true);
    sim.wanted.setMinimum(2);
    sim.liveFix = true;
    // A cop on the pavement who can see you up there.
    const c = sim.spawnPed(e.x + Math.sin(e.facing) * 12, e.z + Math.cos(e.facing) * 12, 'cop');
    c.heading = e.facing + Math.PI;
    sim.lastFixAt = sim.time;
    (sim as unknown as { stepRoofWatch(): void }).stepRoofWatch();
    expect(sim.roofSeen?.building).toBe(e.building);
    expect(sim.ladderFor(e.topX, e.topZ)).toBe(e);
    // The search coordinator puts the ladder foot first for a suspect lost on that roof.
    const search = new SearchCoordinator(sim.city);
    search.setLadders(fireEscapes(sim.city));
    const pt = search.assign(1, e.x + 30, e.z, { lastX: e.topX, lastZ: e.topZ, lastVx: 0, lastVz: 0, lostFor: 2, roof: e.building }, 2, true, 0);
    expect(pt).not.toBeNull();
    expect(Math.hypot(pt!.x - e.x, pt!.z - e.z)).toBeLessThan(0.01);
    run(sim, 3);
    expect(sim.death).toBeNull();
  });
});
