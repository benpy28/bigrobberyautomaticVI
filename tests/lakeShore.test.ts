/**
 * Natural lake and pond shores (lakeShore.ts): no quay wall round a lake or a pond (canals and the river
 * keep theirs); the lawn falls to the water as a bank (the terrain itself: walking, cars, the drawn
 * ground all follow it), the bed shelves away under the water, you wade the shallows, swim where it is
 * deep and walk out anywhere round the shore.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { City } from '../src/world/city';
import { BANK_MAX_SLOPE, shoreContours, WADE_DEPTH } from '../src/world/lakeShore';
import { CLIMB_REACH, landingNear, LOW_BANK, swimSurfaceAt } from '../src/player/swim';
import { corridorClear } from '../src/ai/navigation';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { distToPoly, distToSeg, type Pt } from '../src/world/shapes';
import { LAKE_PATH_HALF, LAKE_SPUR_HALF } from '../src/world/city';

/** Points every `step` m round a ring, with the unit normal pointing onto the land. */
function shorePoints(city: City, ring: readonly Pt[], step: number): { x: number; z: number; nx: number; nz: number }[] {
  const out: { x: number; z: number; nx: number; nz: number }[] = [];
  let carry = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1e-3) continue;
    const tx = (b.x - a.x) / len;
    const tz = (b.z - a.z) / len;
    for (let u = carry; u < len; u += step) {
      const x = a.x + tx * u;
      const z = a.z + tz * u;
      let nx = -tz;
      let nz = tx;
      if (city.waterAt(x + nx * 0.5, z + nz * 0.5)) {
        nx = -nx;
        nz = -nz;
      }
      out.push({ x, z, nx, nz });
    }
    carry = (carry + Math.ceil((len - carry) / step) * step) - len;
  }
  return out;
}

describe('natural lake shores', () => {
  let city: City;
  beforeAll(() => {
    city = new City(1337);
  });

  it('every lake and pond has a bank, and none has a quay wall; canals and the river keep theirs', () => {
    const lakes = city.water.filter((w) => w.kind === 'lake');
    expect(lakes.map((w) => w.name).sort()).toEqual(['Crest Lake', 'Crest Reservoir', 'Founders Pond', 'Mirror Lake']);
    expect(city.shoreFields.length).toBe(lakes.length);
    const walls = city.solids.filter((s) => s.kind === 'wall' && s.building < 0);
    for (const w of lakes) {
      const b = w.box;
      const near = walls.filter((s) => {
        if (s.box.maxX < b.minX - 3 || s.box.minX > b.maxX + 3 || s.box.maxZ < b.minZ - 3 || s.box.minZ > b.maxZ + 3) return false;
        const cx = (s.box.minX + s.box.maxX) / 2;
        const cz = (s.box.minZ + s.box.maxZ) / 2;
        return [w.shape.outer, ...(w.shape.holes ?? [])].some((r) => distToPoly(r, cx, cz) < 1.5);
      });
      expect(near.length, w.name).toBe(0);
    }
    for (const w of city.water.filter((q) => q.kind !== 'lake')) {
      const b = w.box;
      const quays = walls.filter((s) => s.box.maxX > b.minX - 1 && s.box.minX < b.maxX + 1 && s.box.maxZ > b.minZ - 1 && s.box.minZ < b.maxZ + 1);
      expect(quays.length, w.name).toBeGreaterThan(4);
    }
  });

  it('no stepped stone wall round any lake on other seeds either', () => {
    for (const seed of [1, 7]) {
      const c = new City(seed);
      const walls = c.solids.filter((s) => s.kind === 'wall' && s.building < 0);
      for (const w of c.water.filter((q) => q.kind === 'lake')) {
        const near = walls.filter((s) => {
          const cx = (s.box.minX + s.box.maxX) / 2;
          const cz = (s.box.minZ + s.box.maxZ) / 2;
          return [w.shape.outer, ...(w.shape.holes ?? [])].some((r) => distToPoly(r, cx, cz) < 1.5);
        });
        expect(near.length, `${seed} ${w.name}`).toBe(0);
      }
    }
  });

  it("a lake's park is one lawn: gravel only on the shore path and the paths in, no paving or corner paths down the bank", () => {
    const parks = city.shoreFields.filter((f) => !f.lawn);
    expect(parks.length).toBe(2);
    expect(city.lakeSpurs.length).toBeGreaterThan(8);
    let lawn = 0;
    let path = 0;
    const bad: string[] = [];
    for (const f of parks) {
      const q = f.inner;
      for (let x = q.minX + 0.7; x < q.maxX; x += 2.3) {
        for (let z = q.minZ + 0.7; z < q.maxZ; z += 2.3) {
          const k = city.groundKind(x, z);
          if (k === 'water' || k === 'sand' || k === 'mud' || (k === 'dirt' && Math.abs(city.shoreDistance(x, z)) < 4)) continue;
          const onPath = city.lakePaths.some((r) => distToPoly(r, x, z) < LAKE_PATH_HALF) || city.lakeSpurs.some(([a, b]) => distToSeg(x, z, a, b) < LAKE_SPUR_HALF);
          if (k === 'grass' && !onPath) lawn++;
          else if (k === 'dirt' && onPath) path++;
          else bad.push(`${x.toFixed(0)},${z.toFixed(0)} ${k} path=${onPath}`);
        }
      }
    }
    expect(bad.slice(0, 10)).toEqual([]);
    expect(lawn).toBeGreaterThan(path * 10);
    expect(path).toBeGreaterThan(100);
  });

  it('the ground meets the water at the waterline and climbs the bank without a step or a cliff', () => {
    const bad: string[] = [];
    let n = 0;
    for (const w of city.water.filter((q) => q.kind === 'lake')) {
      for (const ring of [w.shape.outer, ...(w.shape.holes ?? [])]) {
        for (const p of shorePoints(city, ring, 6)) {
          n++;
          const at = city.terrain(p.x, p.z);
          if (Math.abs(at - w.level) > 0.2) bad.push(`${w.name} waterline ${(at - w.level).toFixed(2)} at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
          // Under the water just off the shore, the bed.
          if (city.terrain(p.x - p.nx * 0.6, p.z - p.nz * 0.6) > w.level) bad.push(`${w.name} shelf above the surface at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
          // Up the bank in quarter metres: never down below the water, never a cliff.
          let prev = at;
          for (let d = 0.25; d <= 45; d += 0.25) {
            const x = p.x + p.nx * d;
            const z = p.z + p.nz * d;
            if (city.waterAt(x, z) || !city.shoreFieldAt(x, z)) break;
            const h = city.terrain(x, z);
            if (h < w.level - 0.05) bad.push(`${w.name} dry ground under the water level at ${x.toFixed(1)},${z.toFixed(1)}`);
            if ((h - prev) / 0.25 > BANK_MAX_SLOPE + 0.45) bad.push(`${w.name} cliff ${((h - prev) / 0.25).toFixed(2)} at ${x.toFixed(1)},${z.toFixed(1)}`);
            prev = h;
          }
        }
      }
    }
    expect(n).toBeGreaterThan(300);
    expect(bad.slice(0, 10)).toEqual([]);
  });

  it('keeps the elevation: the reservoir still lies far below its uphill lawn', () => {
    const r = city.water.find((w) => w.name === 'Crest Reservoir')!;
    const f = city.shoreFieldAt((r.box.minX + r.box.maxX) / 2, (r.box.minZ + r.box.maxZ) / 2)!;
    let top = -Infinity;
    const q = f.inner;
    for (let x = q.minX + 1; x < q.maxX; x += 4) for (const z of [q.minZ + 0.5, q.maxZ - 0.5]) top = Math.max(top, city.terrain(x, z));
    expect(top - r.level).toBeGreaterThan(15);
  });

  it('you wade in by the bank, swim where it is deep, and can get out anywhere round the shore', () => {
    const bad: string[] = [];
    let n = 0;
    for (const w of city.water.filter((q) => q.kind === 'lake')) {
      for (const ring of [w.shape.outer, ...(w.shape.holes ?? [])]) {
        for (const p of shorePoints(city, ring, 8)) {
          n++;
          // Just in: wading depth (standing on the bed), not swimming.
          const ix = p.x - p.nx * 0.3;
          const iz = p.z - p.nz * 0.3;
          if (city.waterAt(ix, iz) === w && swimSurfaceAt(city, ix, iz, city.terrain(ix, iz)) !== null) bad.push(`${w.name} no shallows at ${ix.toFixed(1)},${iz.toFixed(1)}`);
          // A swimmer a metre and a half out climbs out (E / Space) onto the bank, which is low.
          const sx = p.x - p.nx * 1.5;
          const sz = p.z - p.nz * 1.5;
          if (city.waterAt(sx, sz) !== w) continue;
          const l = landingNear(city, sx, sz, CLIMB_REACH + 0.5);
          if (!l) bad.push(`${w.name} no way out at ${sx.toFixed(1)},${sz.toFixed(1)}`);
          else if (city.groundHeight(l.x, l.z) - w.level > LOW_BANK + 0.5) bad.push(`${w.name} high landing at ${l.x.toFixed(1)},${l.z.toFixed(1)}`);
          // And swimming into the bank walks out: the ground at the waterline is low.
          if (city.groundHeight(p.x + p.nx * 0.3, p.z + p.nz * 0.3) - w.level > LOW_BANK) bad.push(`${w.name} bank too high to walk out at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
        }
      }
      // Out in the middle it is deep: swimming.
      const deep = { x: 0, z: 0, d: 0 };
      for (let x = w.box.minX; x < w.box.maxX; x += 3) for (let z = w.box.minZ; z < w.box.maxZ; z += 3) {
        if (city.waterAt(x, z) !== w) continue;
        const d = w.level - city.terrain(x, z);
        if (d > deep.d) Object.assign(deep, { x, z, d });
      }
      expect(deep.d, w.name).toBeGreaterThan(WADE_DEPTH + 0.5);
      expect(swimSurfaceAt(city, deep.x, deep.z, w.level), w.name).toBe(w.level);
    }
    expect(n).toBeGreaterThan(250);
    expect(bad.slice(0, 10)).toEqual([]);
  });

  it('police cars do not cut straight across a lake', () => {
    const w = city.water.find((q) => q.name === 'Mirror Lake')!;
    const f = city.shoreFieldAt((w.box.minX + w.box.maxX) / 2, w.box.minZ + 1)!;
    const cz = (w.box.minZ + w.box.maxZ) / 2;
    expect(corridorClear(city, f.inner.minX + 1, cz, f.inner.maxX - 1, cz, 1.2)).toBe(false);
  });

  it('the lines the ground is split along run up the bank on the land side and out over the shelf on the water side', () => {
    for (const f of city.shoreFields) {
      const lines = shoreContours(f);
      expect(lines.length).toBeGreaterThan(5);
      // The first ring's lines: the bank ones on land, the shelf ones in the water.
      let land = 0;
      let wet = 0;
      for (const p of lines[2]) if (!city.waterAt(p.x, p.z)) land++;
      for (const p of lines[7]) if (city.waterAt(p.x, p.z)) wet++;
      expect(land / lines[2].length).toBeGreaterThan(0.95);
      expect(wet / lines[7].length).toBeGreaterThan(0.95);
    }
  });
});

describe('walking into a lake and back out', () => {
  it('down the bank, through the shallows, swimming, then out up the bank again', () => {
    const sim = new Simulation(1337);
    sim.peds = [];
    const w = sim.city.water.find((q) => q.name === 'Mirror Lake')!;
    // A spot on the south shore, on the lawn above the bank.
    const p = shorePoints(sim.city, w.shape.outer, 6).find((q) => q.nz < -0.9)!;
    const f = sim.city.shoreFieldAt(p.x, p.z)!;
    expect(f).toBeTruthy();
    sim.vehicles = sim.vehicles.filter((v) => Math.hypot(v.x - p.x, v.z - p.z) > 40);
    sim.player.x = p.x + p.nx * 14;
    sim.player.z = p.z + p.nz * 14;
    sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
    // Face the water and walk in.
    const toWater = Math.atan2(-p.nx, -p.nz);
    let waded = false;
    for (let i = 0; i < 60 * 25 && !sim.player.swimming; i++) {
      sim.step({ ...emptyInput(), moveZ: 1, cameraYaw: toWater, aimYaw: toWater }, 1 / 60);
      if (!sim.player.swimming && sim.city.waterAt(sim.player.x, sim.player.z)) waded = true;
    }
    expect(waded).toBe(true);
    expect(sim.player.swimming).toBe(true);
    // Turn round and swim / walk back out.
    const toLand = toWater + Math.PI;
    for (let i = 0; i < 60 * 25 && (sim.player.swimming || sim.city.waterAt(sim.player.x, sim.player.z)); i++) {
      sim.step({ ...emptyInput(), moveZ: 1, cameraYaw: toLand, aimYaw: toLand }, 1 / 60);
    }
    expect(sim.player.swimming).toBe(false);
    expect(sim.city.waterAt(sim.player.x, sim.player.z)).toBeNull();
    expect(Math.abs(sim.player.y - sim.city.groundHeight(sim.player.x, sim.player.z))).toBeLessThan(0.3);
  }, 120_000);
});
