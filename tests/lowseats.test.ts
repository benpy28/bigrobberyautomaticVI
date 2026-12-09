import { beforeAll, describe, expect, it } from 'vitest';
import { SPECS, type VehicleKind } from '../src/vehicle/specs';
import { drawnSeat, frontSeats } from '../src/ai/drivers';
import { cabinSpan, glassLine } from '../src/vehicle/bodyBox';

// The models paint a few canvas textures: a do-nothing 2D canvas is enough in Node.
function stubCanvas(): void {
  const g = globalThis as unknown as { document?: unknown };
  if (g.document) return;
  const noop: ProxyHandler<object> = {
    get: (_t, k) => (k === 'data' ? new Uint8ClampedArray(4) : k === 'width' ? 1 : () => new Proxy({}, noop)),
    set: () => true,
  };
  g.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => new Proxy({}, noop) }) };
}

let buildVehicle: typeof import('../src/render/vehicleModel').buildVehicle;
let GLASS: typeof import('../src/render/materials').GLASS;
beforeAll(async () => {
  stubCanvas();
  buildVehicle = (await import('../src/render/vehicleModel')).buildVehicle;
  GLASS = (await import('../src/render/materials')).GLASS;
});

// High / Low seat people where the sim has them (drivers.ts DRAWN_SEAT): what you aim at is what
// the rounds hit, and their heads are behind glass where the sim's glass is.
describe('High / Low seated people agree with the sim', () => {
  const kinds = (Object.keys(SPECS) as VehicleKind[]).filter((k) => drawnSeat(k));
  it('every kind with a drawn seat puts the driver and passenger on it', () => {
    for (const kind of kinds) {
      const spec = SPECS[kind];
      const m = buildVehicle(spec, 0xffffff, false);
      const d = drawnSeat(kind)!;
      const [drv] = frontSeats(spec);
      expect(m.occupants.length, kind).toBe(2);
      const g = m.occupants[0].group;
      expect(g.position.x, kind).toBeCloseTo(d.x, 3);
      expect(g.position.y, kind).toBeCloseTo(d.y, 3);
      expect(g.position.z, kind).toBeCloseTo(d.z, 3);
      expect(m.occupants[1].group.position.x, kind).toBeCloseTo(-d.x, 3);
      // The head box is at the sim's head height, the torso round its chest.
      const meshes = g.children as import('three').Mesh[];
      const head = meshes[1];
      expect(g.position.y + head.position.y, kind).toBeCloseTo(drv.head, 2);
      const torso = meshes[0];
      const t0 = g.position.y + torso.position.y - torso.scale.y / 2;
      const t1 = g.position.y + torso.position.y + torso.scale.y / 2;
      expect(drv.y > t0 && drv.y < t1, kind).toBe(true);
    }
  });

  it('bus, van and lorry glass starts at the sim glass line', () => {
    for (const kind of ['bus', 'van', 'ambulance', 'icecream', 'minivan', 'truck', 'armored', 'boxtruck', 'garbage'] as VehicleKind[]) {
      const spec = SPECS[kind];
      const m = buildVehicle(spec, 0xffffff, false);
      const glass = (m.body.children as import('three').Mesh[]).filter((c) => c.material === GLASS);
      expect(glass.length, kind).toBeGreaterThan(0);
      const gl = glassLine(spec);
      // The windscreen (the frontmost pane) and every side pane start at the glass line.
      for (const p of glass) expect(p.position.y - p.scale.y / 2, kind).toBeCloseTo(gl, 2);
      // The driver's head is behind glass.
      const [drv] = frontSeats(spec);
      expect(drv.head, kind).toBeGreaterThan(gl);
      expect(glass.some((p) => p.position.y + p.scale.y / 2 > drv.head + 0.1), kind).toBe(true);
    }
  });

  it('a van driver sits just behind the windscreen, not two metres back', () => {
    for (const kind of ['van', 'ambulance', 'icecream', 'minivan'] as VehicleKind[]) {
      const spec = SPECS[kind];
      const m = buildVehicle(spec, 0xffffff, false);
      const glass = (m.body.children as import('three').Mesh[]).filter((c) => c.material === GLASS);
      // The windscreen is the glass reaching furthest forward; raked, its top edge is at its back.
      const ws = glass.reduce((a, b) => (b.position.z + b.scale.z / 2 > a.position.z + a.scale.z / 2 ? b : a));
      const head = drawnSeat(kind)!.z;
      const top = ws.position.z - ws.scale.z / 2;
      const foot = ws.position.z + ws.scale.z / 2;
      expect(top - head, kind).toBeGreaterThan(0.2);
      expect(top - head, kind).toBeLessThan(0.8);
      expect(foot - head, kind).toBeLessThan(1.4);
    }
  });

  it('a pickup cab is where the sim has it and its roof clears the driver', () => {
    for (const kind of ['pickup', 'towtruck'] as VehicleKind[]) {
      const spec = SPECS[kind];
      const m = buildVehicle(spec, 0xffffff, false);
      const span = cabinSpan(spec)!;
      const cab = (m.body.children as import('three').Mesh[]).filter((c) => c.material === GLASS)[0];
      expect(cab.position.z - cab.scale.z / 2, kind).toBeCloseTo(span[0], 2);
      expect(cab.position.z + cab.scale.z / 2, kind).toBeCloseTo(span[1], 2);
      const g = m.occupants[0].group;
      const head = g.children[1] as import('three').Mesh;
      const headTop = g.position.y + head.position.y + head.scale.y / 2;
      expect(cab.position.y + cab.scale.y / 2 - headTop, kind).toBeGreaterThan(0.05);
    }
  });
});
