import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { distanceText, fishingSpots, GUIDE, GUIDE_GROUPS, guideList, nearestPlaces } from '../src/systems/guide';
import { CAST_REACH } from '../src/systems/fishing';
import { gpsRoute, GpsRoute, REROUTE } from '../src/systems/gps';
import { GuideHints, HINT_GAP, HINT_RANGE, HINT_TEXT, hintSpots, pickHint } from '../src/systems/guideHints';
import { ICON_COLOR, ICON_KINDS, ICON_LABEL, legendColumns, pickPlace } from '../src/systems/mapIcons';
import { mapPlaces } from '../src/systems/minimap';

const sims = [1, 7].map((seed) => new Simulation(seed));

describe('Guide table', () => {
  it('covers everything the player asked about, every group has entries, ids are unique', () => {
    const ids = GUIDE.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const need of ['jobs', 'storeRobbery', 'bankJob', 'mugging', 'pickpocket', 'fishing', 'contracts', 'carOrders', 'heists', 'races', 'streetEvents',
      'stores', 'gunstores', 'dealers', 'inventory', 'homes', 'bank', 'bus', 'metro', 'boats', 'swimming', 'roofs', 'surrender', 'disguise', 'stars', 'escape',
      'fence', 'pawn', 'fishmarket', 'hospital', 'fort', 'gangs', 'map']) {
      expect(ids, need).toContain(need);
    }
    for (const [g] of GUIDE_GROUPS) expect(GUIDE.some((e) => e.group === g), g).toBe(true);
    expect(guideList()).toHaveLength(GUIDE.length);
  });

  it('every entry has 1-4 short lines and either places or a "where instead"', () => {
    for (const e of GUIDE) {
      expect(e.how.length, e.id).toBeGreaterThanOrEqual(1);
      expect(e.how.length, e.id).toBeLessThanOrEqual(4);
      for (const l of e.how) expect(l.length, `${e.id}: ${l}`).toBeLessThan(170);
      expect(!!e.where !== !!e.noPlace, e.id).toBe(true);
    }
  });

  it('never mentions a removed feature', () => {
    // Collectibles, stunt cash, nitro in real cars, speeding tickets and the old phone hit job are gone.
    const banned = [/collectible/i, /flamingo/i, /stunt/i, /nitro/i, /speeding/i, /ticket/i, /reward for escap/i, /cash for/i, /hit job/i, /closed at night/i, /opening hours/i];
    for (const e of GUIDE) {
      const text = [e.title, ...e.how, e.noPlace ?? ''].join(' ');
      for (const b of banned) expect(text, `${e.id} mentions ${b}`).not.toMatch(b);
    }
  });

  it('every entry with places resolves at least one, from anywhere in the city, in two cities', () => {
    for (const sim of sims) {
      const b = sim.city.bounds;
      for (const [fx, fz] of [[0.5, 0.5], [0.15, 0.2], [0.85, 0.8]]) {
        const px = b.minX + (b.maxX - b.minX) * fx;
        const pz = b.minZ + (b.maxZ - b.minZ) * fz;
        for (const e of GUIDE) {
          if (!e.where) continue;
          const near = nearestPlaces(e, sim, px, pz);
          expect(near.length, `${e.id} seed ${sim.city.seed}`).toBeGreaterThan(0);
          for (let i = 1; i < near.length; i++) expect(near[i].dist).toBeGreaterThanOrEqual(near[i - 1].dist);
          for (const p of near) {
            expect(Number.isFinite(p.x) && Number.isFinite(p.z), e.id).toBe(true);
            expect(p.label.length, e.id).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('the activity entries point at the activities\' own places', () => {
    const sim = sims[0];
    const at = (id: string) => GUIDE.find((e) => e.id === id)!.where!(sim);
    expect(at('contracts').map((p) => p.x)).toEqual(sim.contracts.dens.map((d) => d.x));
    expect(at('carOrders')).toHaveLength(sim.chop.shops.length);
    expect(at('heists')).toHaveLength(sim.heists.targets.length);
    expect(at('races')).toHaveLength(sim.races.meets.length);
    expect(at('fishing').some((p) => /tackle/.test(p.label))).toBe(true);
  });

  it('race meets say whether they are on now', () => {
    const sim = new Simulation(3);
    const races = GUIDE.find((e) => e.id === 'races')!;
    sim.clock = 23 / 24;
    expect(races.where!(sim).every((p) => p.note === 'open now')).toBe(true);
    sim.clock = 12 / 24;
    expect(races.where!(sim).every((p) => p.note === 'opens 22:00')).toBe(true);
  });

  it('fishing spots are on dry land with water within casting reach', () => {
    for (const sim of sims) {
      const c = sim.city;
      const b = c.bounds;
      for (const [px, pz] of [[0, 0], [b.minX + 100, b.minZ + 100], [b.maxX - 50, b.maxZ - 100]]) {
        const spots = fishingSpots(sim, px, pz);
        expect(spots.length).toBeGreaterThan(0);
        for (const s of spots) {
          expect(c.waterLevelAt(s.x, s.z), `${s.label} is on land`).toBeNull();
          let wet = false;
          for (let a = 0; a < 32 && !wet; a++) {
            const ang = (a / 32) * Math.PI * 2;
            for (const r of [CAST_REACH, CAST_REACH + 2]) if (c.waterLevelAt(s.x + Math.sin(ang) * r, s.z + Math.cos(ang) * r) !== null) wet = true;
          }
          expect(wet, `${s.label} (${s.note}) has water within a cast`).toBe(true);
        }
      }
    }
  });

  it('distances read naturally', () => {
    expect(distanceText(43)).toBe('40 m');
    expect(distanceText(1440)).toBe('1.4 km');
  });
});

describe('waypoint', () => {
  it('is set and cleared, cleared on arrival, and saved', () => {
    const sim = new Simulation(2);
    sim.setWaypoint(sim.px + 200, sim.pz, 'Somewhere');
    expect(sim.objectiveLine()).toMatch(/Somewhere \(200 m\)/);
    expect(sim.jobMarker()).toMatchObject({ label: expect.stringContaining('Somewhere') });
    const save = sim.exportSave();
    expect(save.waypoint).toEqual({ x: sim.px + 200, z: sim.pz, label: 'Somewhere' });
    const other = new Simulation(2);
    other.importSave(JSON.parse(JSON.stringify(save)));
    expect(other.waypoint?.label).toBe('Somewhere');
    sim.clearWaypoint();
    expect(sim.waypoint).toBeNull();
    sim.setWaypoint(sim.px + 3, sim.pz, 'Here');
    sim.step(emptyInput(), 1 / 60);
    expect(sim.waypoint).toBeNull();
    sim.setWaypoint(NaN, 0, 'bad');
    expect(sim.waypoint).toBeNull();
  });
});


describe('GPS route', () => {
  it('runs along the roads from you to the waypoint', () => {
    const sim = sims[0];
    const g = sim.city.traffic;
    const a = g.nodes[g.nearest(0, 0)];
    const b = g.nodes[g.nearest(400, 300)];
    const r = gpsRoute(g, a.x + 5, a.z, b.x, b.z + 5);
    expect(r.length).toBeGreaterThan(2);
    expect(r[0]).toEqual({ x: a.x + 5, z: a.z });
    expect(r[r.length - 1]).toEqual({ x: b.x, z: b.z + 5 });
    // Every leg between junctions is a road edge (one hop).
    let len = 0;
    for (let i = 1; i < r.length; i++) len += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z);
    expect(len).toBeLessThan(Math.hypot(b.x - a.x, b.z - a.z) * 2);
  });

  it('recomputes at most every REROUTE seconds, at once for a new waypoint', () => {
    const sim = sims[0];
    const gps = new GpsRoute();
    const w = { x: 300, z: 200 };
    const first = gps.update(sim.city.traffic, 0, 0, 0, w);
    expect(first.length).toBeGreaterThan(1);
    const again = gps.update(sim.city.traffic, REROUTE / 2, 400, 400, w);
    expect(again.slice(1)).toEqual(first.slice(1));
    const moved = gps.update(sim.city.traffic, REROUTE / 2 + 0.1, 0, 0, { x: -300, z: -200 });
    expect(moved[moved.length - 1]).toEqual({ x: -300, z: -200 });
    expect(gps.update(sim.city.traffic, 10, 0, 0, null)).toEqual([]);
  });
});

describe('map symbols', () => {
  it('every kind has a colour and a label, and every activity place is on the map', () => {
    for (const k of ICON_KINDS) {
      expect(ICON_COLOR[k], k).toBeTruthy();
      expect(ICON_LABEL[k], k).toBeTruthy();
    }
    const sim = sims[0];
    const kinds = new Set(mapPlaces(sim).map((p) => p.kind));
    for (const k of ['tackle', 'pawn', 'fishmarket', 'den', 'chop', 'race', 'heist', 'gunstore', 'store', 'dealership', 'metro', 'military'] as const) expect(kinds.has(k), k).toBe(true);
    for (const p of mapPlaces(sim)) expect(ICON_KINDS).toContain(p.kind);
  });

  it('a click picks the nearest symbol within reach', () => {
    const items = [{ x: 10, y: 10, n: 'a' }, { x: 30, y: 10, n: 'b' }];
    expect(pickPlace(items, 12, 11, 16)?.n).toBe('a');
    expect(pickPlace(items, 26, 10, 16)?.n).toBe('b');
    expect(pickPlace(items, 100, 100, 16)).toBeNull();
  });

  it('the legend wraps into columns to fit the screen', () => {
    expect(legendColumns(16, 1000, 22)).toEqual({ perCol: 16, cols: 1 });
    expect(legendColumns(16, 240, 22)).toEqual({ perCol: 10, cols: 2 });
    expect(legendColumns(16, 10, 22)).toEqual({ perCol: 1, cols: 16 });
  });
});

describe('first-time hints', () => {
  it('one per kind, only nearby, at most one a minute, remembered', () => {
    const spots = [{ kind: 'tackle' as const, x: 10, z: 0 }, { kind: 'den' as const, x: 0, z: 15 }, { kind: 'race' as const, x: 500, z: 0 }];
    expect(pickHint(spots, 0, 0, new Set(), 100, -Infinity)?.kind).toBe('tackle');
    expect(pickHint(spots, 0, 0, new Set(['tackle']), 100, -Infinity)?.kind).toBe('den');
    expect(pickHint(spots, 0, 0, new Set(['tackle']), 100, 100 - HINT_GAP / 2)).toBeNull();
    expect(pickHint(spots, 0, 0, new Set(['tackle', 'den']), 100, -Infinity)).toBeNull();
    expect(pickHint(spots, 500 - HINT_RANGE - 1, 0, new Set(), 100, -Infinity)).toBeNull();

    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const sim = new Simulation(4);
    const den = sim.contracts.dens[0];
    sim.time = 100;
    sim.player.x = den.x + 2;
    sim.player.z = den.z;
    const h = new GuideHints(store);
    const line = h.update(sim, 1000, false);
    expect(line).toMatch(/Guide on your phone \(P\)/);
    expect(h.update(sim, 1001, false)).toBeNull();
    expect(new GuideHints(store).seen.size).toBe(1);
    const off = new GuideHints(null);
    off.enabled = false;
    expect(off.update(sim, 5000, false)).toBeNull();
  });

  it('every hint spot kind has a line', () => {
    for (const s of hintSpots(sims[0])) expect(HINT_TEXT[s.kind], s.kind).toBeTruthy();
  });
});
