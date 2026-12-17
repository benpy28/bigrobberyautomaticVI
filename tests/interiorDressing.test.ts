import { beforeAll, describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import type { InteriorKind, Solid } from '../src/world/interiors';
import { planSpots } from '../src/world/floorPlan';
import { dressRoom, roomSpots } from '../src/world/dressing';
import type { Frame } from '../src/world/interiors';
import { circleVsAABB } from '../src/core/math';

// The dressing pass (src/world/dressing.ts) fills every room with furniture and clutter. Whatever it
// adds must stay in the room, clear of the walls, the door, the counters, machines, safes and the spots
// the game uses (customers, raids), and everything reachable from the door before must still be.

const KINDS: InteriorKind[] = ['store', 'bank', 'gunstore', 'dealership', 'hospital', 'police', 'diner', 'club', 'office', 'apartment', 'warehouse', 'boutique'];

interface LRect { u0: number; u1: number; d0: number; d1: number; y0: number; y1: number }

function toLocal(f: Frame, base: number, s: Solid): LRect {
  let u0 = Infinity, u1 = -Infinity, d0 = Infinity, d1 = -Infinity;
  for (const [x, z] of [[s.box.minX, s.box.minZ], [s.box.maxX, s.box.minZ], [s.box.minX, s.box.maxZ], [s.box.maxX, s.box.maxZ]]) {
    const dx = x - f.ox, dz = z - f.oz;
    const u = dx * f.ux + dz * f.uz, d = dx * f.ix + dz * f.iz;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); d0 = Math.min(d0, d); d1 = Math.max(d1, d);
  }
  return { u0, u1, d0, d1, y0: s.minY - base, y1: s.maxY - base };
}

const overlap = (a: LRect, b: LRect, pad = 0) =>
  a.u0 < b.u1 - pad && a.u1 > b.u0 + pad && a.d0 < b.d1 - pad && a.d1 > b.d0 + pad && a.y0 < b.y1 - 0.001 && a.y1 > b.y0 + 0.001;

const STEP = 0.25;
const BODY = 0.3;

/** Floor cells a person (radius BODY) can stand on and reach from the door, given the blocking rectangles. */
function reach(f: Frame, blocks: LRect[]): { nu: number; nd: number; ok: Uint8Array } {
  const nu = Math.max(1, Math.floor(f.width / STEP));
  const nd = Math.max(1, Math.floor(f.depth / STEP));
  const free = new Uint8Array(nu * nd);
  for (let j = 0; j < nd; j++) {
    const d = (j + 0.5) * STEP;
    for (let i = 0; i < nu; i++) {
      const u = -f.width / 2 + (i + 0.5) * STEP;
      if (u < -f.width / 2 + BODY || u > f.width / 2 - BODY || d > f.depth - BODY) continue;
      let hit = false;
      for (const b of blocks) {
        if (u > b.u0 - BODY && u < b.u1 + BODY && d > b.d0 - BODY && d < b.d1 + BODY) { hit = true; break; }
      }
      if (!hit) free[j * nu + i] = 1;
    }
  }
  const ok = new Uint8Array(nu * nd);
  const q: number[] = [];
  const i0 = Math.floor(nu / 2);
  for (let j = 0; j < Math.min(nd, 3); j++) if (free[j * nu + i0]) { ok[j * nu + i0] = 1; q.push(j * nu + i0); }
  while (q.length) {
    const c = q.pop()!;
    const i = c % nu, j = (c - i) / nu;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= nu || b >= nd) continue;
      const k = b * nu + a;
      if (free[k] && !ok[k]) { ok[k] = 1; q.push(k); }
    }
  }
  return { nu, nd, ok };
}

/** Is any reached cell within r of (u, d)? */
function near(f: Frame, g: { nu: number; nd: number; ok: Uint8Array }, u: number, d: number, r: number): boolean {
  for (let j = Math.max(0, Math.floor((d - r) / STEP)); j <= Math.min(g.nd - 1, Math.floor((d + r) / STEP)); j++) {
    for (let i = 0; i < g.nu; i++) {
      if (!g.ok[j * g.nu + i]) continue;
      const cu = -f.width / 2 + (i + 0.5) * STEP, cd = (j + 0.5) * STEP;
      if ((cu - u) ** 2 + (cd - d) ** 2 <= r * r) return true;
    }
  }
  return false;
}

describe('interior dressing', () => {
  let city: City;
  const legacy: Solid[][] = [];
  const dressed: Solid[][] = [];
  const parts: Solid[][] = [];
  beforeAll(() => {
    city = new City(1);
    for (let i = 0; i < city.buildings.length; i++) { legacy.push([]); dressed.push([]); parts.push([]); }
    for (const s of city.solids) {
      if (s.kind === 'partition' && s.building >= 0) parts[s.building].push(s);
      if (s.kind !== 'furniture' || s.building < 0) continue;
      (city.dressed.has(s) ? dressed : legacy)[s.building].push(s);
    }
  });

  it('every kind of room, landmark hall and special shop gets dressed', () => {
    const per = new Map<string, number[]>();
    const add = (k: string, n: number) => (per.get(k) ?? per.set(k, []).get(k)!).push(n);
    city.buildings.forEach((b, i) => {
      const n = city.dressing(i).pieces.length;
      add(b.interior, n);
      if (b.landmark !== undefined) add('hall:' + city.landmarks[b.landmark].kind, n);
      const loc = city.locations.find((l) => l.building === b);
      if (loc) add('loc:' + loc.kind, n);
    });
    const mean = (k: string) => { const a = per.get(k) ?? []; return a.reduce((s, x) => s + x, 0) / Math.max(1, a.length); };
    for (const k of KINDS) expect(mean(k), k).toBeGreaterThanOrEqual(6);
    for (const k of ['cityhall', 'courthouse', 'station', 'arena', 'mall', 'hospital']) expect(mean('hall:' + k), k).toBeGreaterThanOrEqual(12);
    for (const k of ['tackle', 'pawn', 'fishmarket']) if (per.has('loc:' + k)) expect(mean('loc:' + k), k).toBeGreaterThanOrEqual(6);
  });

  it('big pieces stay inside the room, off the walls, the door and the furniture already there', () => {
    let checked = 0;
    let nBad = 0;
    const fails: string[] = [];
    city.buildings.forEach((b, i) => {
      const f = b.frame;
      // rugs and floor markings take no room (a table can stand on a rug)
      const old = legacy[i].map((s) => toLocal(f, b.base, s)).filter((o) => o.y1 - o.y0 > 0.05 || o.y0 >= 0.06);
      const mine = dressed[i].map((s) => toLocal(f, b.base, s));
      const walls = parts[i].map((s) => toLocal(f, b.base, s));
      const way = b.interior === 'apartment' ? 2.2 : 2.6;
      // The way in from the street door, in the room it opens into.
      const r0 = b.plan.rooms[0];
      const wu = Math.min(1.2, (r0.u1 - r0.u0) / 2);
      mine.forEach((r, k) => {
        const tag = `${b.interior} #${i} piece ${k} (${dressed[i][k].color.toString(16)})`;
        const bad = (why: string) => { nBad++; if (fails.length < 12) fails.push(`${tag}: ${why} u ${r.u0.toFixed(2)}..${r.u1.toFixed(2)} d ${r.d0.toFixed(2)}..${r.d1.toFixed(2)} y ${r.y0.toFixed(2)}..${r.y1.toFixed(2)} W ${f.width.toFixed(1)} D ${f.depth.toFixed(1)}`); };
        if (r.u0 < -f.width / 2 - 0.02 || r.u1 > f.width / 2 + 0.02 || r.d0 < -0.02 || r.d1 > f.depth + 0.02) bad('outside the room');
        if (r.y0 < -0.01 || r.y1 > b.plan.ceiling + 0.01) bad('through the floor / ceiling');
        if (r.d0 < way && r.u0 < wu && r.u1 > -wu) bad('in the way in');
        walls.forEach((o) => { if (overlap(r, o, 0.005)) bad('in a partition wall'); });
        old.forEach((o) => { if (overlap(r, o, 0.01)) bad(`overlaps old furniture u ${o.u0.toFixed(2)}..${o.u1.toFixed(2)} d ${o.d0.toFixed(2)}..${o.d1.toFixed(2)} y ${o.y0.toFixed(2)}..${o.y1.toFixed(2)}`); });
        for (let m = k + 1; m < mine.length; m++) if (overlap(r, mine[m], 0.01)) bad('overlaps piece ' + m);
        checked++;
      });
    });
    expect(fails).toEqual([]);
    expect(nBad).toBe(0);
    expect(checked).toBeGreaterThan(5000);
  });

  it('raid / customer room points, machines, counters, safes and beds stay clear and reachable', () => {
    const lootBy = new Map<number, { x: number; z: number }[]>();
    for (const l of city.loot) (lootBy.get(l.building) ?? lootBy.set(l.building, []).get(l.building)!).push(l);
    const machBy = new Map<number, { x: number; z: number }[]>();
    for (const m of city.machines) (machBy.get(m.building) ?? machBy.set(m.building, []).get(m.building)!).push(m);
    let lostRoom = 0;
    let lostReach = 0;
    const fails: string[] = [];
    city.buildings.forEach((b, i) => {
      const f = b.frame;
      const loc = (x: number, z: number) => ({ u: (x - f.ox) * f.ux + (z - f.oz) * f.uz, d: (x - f.ox) * f.ix + (z - f.oz) * f.iz });
      // room points: the spots are free with and without the dressing (search.ts roomPoints: the first room's
      // nine, a spot or more in every other room)
      const spots = [...(b.interior === 'apartment' ? [] : roomSpots(b.room)), ...planSpots(b.plan).filter((p) => p.room > 0 || b.interior === 'apartment')];
      for (const p of spots) {
        const x = f.ox + f.ix * p.d + f.ux * p.u, z = f.oz + f.iz * p.d + f.uz * p.u;
        const blocked = (list: Solid[]) => list.some((s) => s.collide && s.maxY > b.base + 0.2 && s.minY < b.base + 1.8 && circleVsAABB(x, z, 0.6, s.box).hit);
        if (!blocked(legacy[i]) && blocked(dressed[i])) {
          lostRoom++;
          if (fails.length < 10) fails.push(`${b.interior} #${i} spot ${p.u.toFixed(2)},${p.d.toFixed(2)} blocked`);
        }
      }
      // reachability of every place the game sends you or someone to
      const band = (list: Solid[]) => list.filter((s) => s.collide && s.maxY > b.base + 0.2 && s.minY < b.base + 1.8).map((s) => toLocal(f, b.base, s));
      // The bed stands where the floor plan put it (floorPlan.ts picks a spot that keeps every room reachable).
      const bedR: LRect[] = [];
      const pb = b.plan.bed;
      if (pb) {
        const side = pb.face === 'left' || pb.face === 'right';
        const hu = (side ? pb.len : pb.w) / 2, hd = (side ? pb.w : pb.len) / 2;
        bedR.push({ u0: pb.u - hu, u1: pb.u + hu, d0: pb.d - hd, d1: pb.d + hd, y0: 0, y1: 0.55 });
      }
      const before = reach(f, [...band(legacy[i]), ...band(parts[i]), ...bedR]);
      const after = reach(f, [...band(legacy[i]), ...band(parts[i]), ...band(dressed[i])]);
      const keys: { u: number; d: number; what: string; r?: number }[] = [];
      keys.push({ ...loc(b.marker.x, b.marker.z), what: 'marker' });
      if (b.clerk) keys.push({ ...loc(b.clerk.x, b.clerk.z), what: 'clerk' });
      spots.forEach((p) => keys.push({ u: p.u, d: p.d, what: 'room point', r: 'room' in p ? 0.9 : 1.3 }));
      for (const m of machBy.get(i) ?? []) { const l = loc(m.x, m.z); keys.push({ u: l.u, d: l.d + 1.0, what: 'machine' }); }
      for (const l of lootBy.get(i) ?? []) keys.push({ ...loc(l.x, l.z), what: 'loot' });
      if (b.plan.bedSide) keys.push({ ...b.plan.bedSide, what: 'bed', r: 0.9 });
      if (b.plan.home) keys.push({ ...b.plan.home, what: 'home', r: 0.9 });
      for (const k of keys) {
        const r = k.r ?? 1.3;
        if (near(f, before, k.u, k.d, r) && !near(f, after, k.u, k.d, r)) {
          lostReach++;
          if (fails.length < 10) fails.push(`${b.interior} #${i} ${k.what}`);
        }
      }
    });
    expect(fails).toEqual([]);
    expect(lostRoom).toBe(0);
    expect(lostReach).toBe(0);
  });

  it('is deterministic: the lazy rebuild matches, and the same seed gives the same dressing', () => {
    for (let i = 0; i < city.buildings.length; i += 7) {
      const again = city.dressing(i).solids.map((s) => [s.box.minX, s.box.minZ, s.box.maxX, s.box.maxZ, s.minY, s.maxY]);
      expect(again, `#${i}`).toEqual(dressed[i].map((s) => [s.box.minX, s.box.minZ, s.box.maxX, s.box.maxZ, s.minY, s.maxY]));
    }
    const b = city.buildings[100];
    const inp = { kind: b.interior, frame: b.room, whole: b.frame, plan: b.plan, base: b.base, building: 100, seed: 1, existing: legacy[100] };
    expect(dressRoom(inp).pieces).toEqual(dressRoom(inp).pieces);
  });
});
