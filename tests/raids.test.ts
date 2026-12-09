import { describe, expect, it } from 'vitest';
import { emptyInput } from '../src/core/input';
import { dist } from '../src/core/math';
import { Simulation } from '../src/game/simulation';
import { RAID_RECHECK, raidReach, raidTeams, SearchCoordinator, SearchState } from '../src/ai/search';
import { City } from '../src/world/city';

const DT = 1 / 60;

describe('raid planning (pure)', () => {
  const city = new City(5);
  const sc = new SearchCoordinator(city);
  const b0 = city.buildings[city.buildings.length >> 1];
  const lost = (lostFor: number): SearchState => ({ lastX: b0.door.x + 20, lastZ: b0.door.z, lastVx: 0, lastVz: 0, lostFor, building: -1 });

  it('no raids below 3 stars; more teams as the stars climb', () => {
    expect(raidTeams(2)).toBe(0);
    expect(raidTeams(3)).toBe(1);
    expect(raidTeams(4)).toBe(2);
    expect(raidTeams(6)).toBe(3);
    sc.reset();
    expect(sc.updateRaids(lost(10), 2, 0)).toEqual([]);
  });

  it('candidates are only buildings in walking reach, nearest the last sighting first, and the ring grows', () => {
    sc.reset();
    const early = sc.raidCandidates(lost(5), 4, 0);
    const later = sc.raidCandidates(lost(60), 4, 0);
    expect(early.length).toBeGreaterThan(0);
    expect(later.length).toBeGreaterThan(early.length);
    const s = lost(60);
    const reach = raidReach(4, 60);
    let prev = -1;
    for (const b of later) {
      const d = city.buildings[b].door;
      const dd = Math.min(dist(d.x, d.z, s.lastX, s.lastZ), dist(d.x, d.z, s.lastX, s.lastZ) + 10);
      expect(dd).toBeLessThanOrEqual(reach + 1e-6);
      expect(dd).toBeGreaterThanOrEqual(prev - 1e-6);
      prev = dd;
    }
  });

  it('the building they were seen going into comes first', () => {
    sc.reset();
    const bi = city.buildings.length >> 1;
    const s = { ...lost(5), building: bi, lastX: b0.door.x + 25 };
    expect(sc.raidCandidates(s, 4, 0)[0]).toBe(bi);
  });

  it('a raid ends once every room is checked; the building is skipped until RAID_RECHECK has passed', () => {
    sc.reset();
    const s = lost(20);
    const [b] = sc.updateRaids(s, 3, 100);
    expect(b).toBeGreaterThanOrEqual(0);
    expect(sc.raids.map((r) => r.building)).toEqual([b]);
    // Officers on foot get the raid's rooms first.
    const t = sc.assign(1, s.lastX, s.lastZ, s, 3, true, 101);
    expect(t?.key.startsWith(`b${b}:`)).toBe(true);
    for (const p of sc.roomPoints(b)) sc.markChecked(p.key, 110);
    const next = sc.updateRaids(s, 3, 111);
    expect(next).not.toContain(b);
    expect(sc.raids.some((r) => r.building === b)).toBe(false);
    expect(sc.raidCandidates(s, 3, 111)).not.toContain(b);
    expect(sc.raidCandidates(s, 3, 111 + RAID_RECHECK + 1)).toContain(b);
  });
});

/** A roomy building 150-400 m from the start; the suspect was last seen on the street a few doors away. */
function hideScene(seed: number, stars: number) {
  const sim = new Simulation(seed);
  const bi = sim.city.buildings.findIndex((b, i) => i > 20 && b.frame.depth > 14 && b.frame.width > 10 && sim.search.roomPoints(i).length > 3
    && dist(b.door.x, b.door.z, sim.player.x, sim.player.z) > 150 && dist(b.door.x, b.door.z, sim.player.x, sim.player.z) < 400);
  const b = sim.city.buildings[bi];
  const room = sim.search.roomPoints(bi);
  const hide = room[room.length - 1];
  sim.wanted.setMinimum(stars);
  sim.liveFix = false;
  // Seen out front, 30 m along the street: not seen going in.
  const along = b.door.facing + Math.PI / 2;
  const lx = b.door.x + Math.sin(b.door.facing) * 6 + Math.sin(along) * 30;
  const lz = b.door.z + Math.cos(b.door.facing) * 6 + Math.cos(along) * 30;
  sim.searchState = { lastX: lx, lastZ: lz, lastVx: 0, lastVz: 0, lostFor: 0, building: -1 };
  sim.knownX = lx;
  sim.knownZ = lz;
  return { sim, bi, b, hide, lx, lz };
}

describe('SWAT building raids (full simulation)', () => {
  it('hiding in a building near where you were lost at 4-6 stars: found within a few minutes in most seeds', () => {
    const SEEDS = [21, 22, 23, 24, 25, 26];
    const found: number[] = [];
    for (const [k, seed] of SEEDS.entries()) {
      const stars = 4 + (k % 3);
      const { sim, hide } = hideScene(seed, stars);
      let t = -1;
      for (let i = 0; i < 60 * 240 && t < 0; i++) {
        sim.player.x = hide.x;
        sim.player.z = hide.z;
        sim.player.health = 100;
        sim.step(emptyInput(), DT);
        if (sim.liveFix) t = i / 60;
      }
      found.push(t);
    }
    console.log('raid: found at', found.map((t) => t.toFixed(0)).join(' '));
    expect(found.filter((t) => t >= 0).length).toBeGreaterThanOrEqual(4);
  }, 600000);

  it('slipping out the back unseen and walking away still gets you clear sometimes (4 stars)', () => {
    const SEEDS = [21, 22, 23, 24, 25, 26];
    const outcomes: string[] = [];
    for (const seed of SEEDS) {
      const { sim, hide, lx, lz } = hideScene(seed, 4);
      let x = hide.x;
      let z = hide.z;
      const ax = x - lx;
      const az = z - lz;
      const al = Math.hypot(ax, az) || 1;
      let result = 'held';
      for (let i = 0; i < 60 * 300; i++) {
        // Out the back and away at a jog, keeping off the street where they last saw you.
        x += (ax / al) * 4 * DT;
        z += (az / al) * 4 * DT;
        sim.player.x = x;
        sim.player.z = z;
        sim.player.y = sim.city.groundHeight(x, z);
        sim.player.health = 100;
        sim.step(emptyInput(), DT);
        if (sim.wanted.stars === 0) {
          result = `escaped ${(i / 60).toFixed(0)}s`;
          break;
        }
        if (sim.liveFix) {
          result = `seen ${(i / 60).toFixed(0)}s`;
          break;
        }
      }
      outcomes.push(result);
    }
    console.log('slip out:', outcomes.join(', '));
    expect(outcomes.some((o) => o.startsWith('escaped'))).toBe(true);
  }, 600000);
});
