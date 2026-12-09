/**
 * The road plan (roadPlan.ts: roundabouts, the boulevard, cul-de-sacs, landmark squares) painted
 * onto the ground canvases: the colour map (Low / High draw everything from it, Ultra uses it as
 * the base tone) and the surface mask the Ultra ground shader reads (road / paved / grass).
 * Canvas 2D only, run once while the city is built; reads the city, never changes it.
 */
import type { City } from '../world/city';
import { BOULEVARD_WALK } from '../world/roadPlan';

/** World -> canvas transform and the 2D context to paint with. */
export interface PlanCanvas {
  g: CanvasRenderingContext2D;
  X: (x: number) => number;
  Z: (z: number) => number;
  /** Pixels per metre. */
  s: number;
}

function disc(c: PlanCanvas, x: number, z: number, r: number, color: string): void {
  c.g.fillStyle = color;
  c.g.beginPath();
  c.g.ellipse(c.X(x), c.Z(z), r * c.s, r * c.s, 0, 0, Math.PI * 2);
  c.g.fill();
}

function box(c: PlanCanvas, b: { minX: number; maxX: number; minZ: number; maxZ: number }, color: string): void {
  c.g.fillStyle = color;
  c.g.fillRect(c.X(b.minX), c.Z(b.minZ), (b.maxX - b.minX) * c.s, (b.maxZ - b.minZ) * c.s);
}

/** A band of width w along the polyline pts. */
function band(c: PlanCanvas, pts: { x: number; z: number }[], w: number, color: string, dash: number[] = []): void {
  const g = c.g;
  g.strokeStyle = color;
  g.lineWidth = Math.max(1, w * c.s);
  g.lineCap = 'butt';
  g.lineJoin = 'round';
  g.setLineDash(dash.map((d) => d * c.s));
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(c.X(p.x), c.Z(p.z)) : g.moveTo(c.X(p.x), c.Z(p.z))));
  g.stroke();
  g.setLineDash([]);
}

/** A rotated rectangle centred at (x, z): half sizes `hu` along (ux, uz) and `hv` across it. */
function quad(c: PlanCanvas, x: number, z: number, ux: number, uz: number, hu: number, hv: number, color: string): void {
  const g = c.g;
  const vx = -uz;
  const vz = ux;
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(c.X(x + ux * hu + vx * hv), c.Z(z + uz * hu + vz * hv));
  g.lineTo(c.X(x - ux * hu + vx * hv), c.Z(z - uz * hu + vz * hv));
  g.lineTo(c.X(x - ux * hu - vx * hv), c.Z(z - uz * hu - vz * hv));
  g.lineTo(c.X(x + ux * hu - vx * hv), c.Z(z + uz * hu - vz * hv));
  g.closePath();
  g.fill();
}

/** The outline of a box, 0.3 m wide. */
function g0(c: PlanCanvas, b: { minX: number; maxX: number; minZ: number; maxZ: number }, color: string): void {
  c.g.strokeStyle = color;
  c.g.lineWidth = Math.max(1, 0.3 * c.s);
  c.g.strokeRect(c.X(b.minX + 1), c.Z(b.minZ + 1), (b.maxX - b.minX - 2) * c.s, (b.maxZ - b.minZ - 2) * c.s);
}

/** Mask colours (terrainMesh.paintMask): R road, G paved, B grass. */
export function paintPlanMask(c: PlanCanvas, city: City, colors: { road: string; paved: string; grass: string }): void {
  const fort = city.base;
  if (fort) {
    // Fort Bayview: pavement round the wire, mown grass inside, its roads, aprons and pads.
    box(c, fort.area, colors.paved);
    box(c, fort.yard, colors.grass);
    for (const q of fort.ground) {
      if (q.kind === 'pad') disc(c, fort.helipad.x, fort.helipad.z, fort.helipad.r, colors.paved);
      else box(c, q.box, q.kind === 'road' || q.kind === 'parade' ? colors.road : q.kind === 'range' ? '#000000' : colors.paved);
    }
  }
  for (const l of city.landmarks) {
    // The closed street between the two blocks is part of the square; the car park is paved too.
    box(c, l.site, colors.paved);
  }
  for (const bv of city.boulevards) {
    band(c, bv.pts, bv.width + BOULEVARD_WALK * 2, colors.paved);
    band(c, bv.pts, bv.width, colors.road);
  }
  for (const cd of city.culdesacs) {
    box(c, cd.stub, colors.road);
    disc(c, cd.bulb.x, cd.bulb.z, cd.bulb.r, colors.road);
  }
  for (const r of city.roundabouts) {
    disc(c, r.x, r.z, r.outer, colors.road);
    disc(c, r.x, r.z, r.island, colors.grass);
  }
}

/** The plan's surfaces on the colour map (both modes), over the blocks and closed streets. */
export function paintPlanBase(c: PlanCanvas, city: City, asphalt: string, paving: string, grass: string): void {
  const fort = city.base;
  if (fort) {
    box(c, fort.area, '#a9a497');
    box(c, fort.yard, '#7f8c58');
    for (const q of fort.ground) {
      if (q.kind === 'pad') disc(c, fort.helipad.x, fort.helipad.z, fort.helipad.r, '#8f8c82');
      else box(c, q.box, q.kind === 'road' ? '#3a3b3d' : q.kind === 'parade' ? '#4a4b4e' : q.kind === 'range' ? '#8a7656' : '#9a978c');
    }
  }
  for (const l of city.landmarks) {
    // The civic square: pale stone paving over the site (the building covers its part).
    box(c, l.site, paving);
    if (l.lot) box(c, l.lot, asphalt);
  }
  for (const bv of city.boulevards) band(c, bv.pts, bv.width, asphalt);
  for (const cd of city.culdesacs) {
    box(c, cd.stub, asphalt);
    disc(c, cd.bulb.x, cd.bulb.z, cd.bulb.r, asphalt);
  }
  for (const r of city.roundabouts) {
    disc(c, r.x, r.z, r.outer, asphalt);
    island(c, r, grass);
  }
}

/** A roundabout's island: the kerb, the lawn, flower beds round the monument and its base. */
function island(c: PlanCanvas, r: City['roundabouts'][number], grass: string): void {
  disc(c, r.x, r.z, r.island + 0.35, '#b8b4aa'); // the kerb
  disc(c, r.x, r.z, r.island, grass);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    disc(c, r.x + Math.sin(a) * (r.island - 1.6), r.z + Math.cos(a) * (r.island - 1.6), 0.9, k % 2 ? '#c84a5a' : '#e6c040');
  }
  disc(c, r.x, r.z, r.monument === 'fountain' ? 3.6 : 2.2, '#c9c2b2');
}

/**
 * Road paint for the plan (Low / High: Ultra paints it in the ground shader): over the grid's own
 * markings, which don't know about the plan. Roundabouts get a clean ring with an edge line and
 * give-way dashes across each arm; the boulevard its lanes; every pedestrian crossing round a plan
 * junction its zebra; every signalled approach there its stop line.
 */
export function paintPlanMarks(c: PlanCanvas, city: City, asphalt: string): void {
  const white = '#ececec';
  const fort = city.base;
  if (fort) {
    for (const q of fort.ground) {
      const b = q.box;
      const cx = (b.minX + b.maxX) / 2;
      const cz = (b.minZ + b.maxZ) / 2;
      const alongZ = b.maxZ - b.minZ > b.maxX - b.minX;
      if (q.kind === 'road') {
        // A dashed centre line.
        band(c, alongZ ? [{ x: cx, z: b.minZ + 3 }, { x: cx, z: b.maxZ - 3 }] : [{ x: b.minX + 3, z: cz }, { x: b.maxX - 3, z: cz }], 0.15, '#e2c548', [3, 3]);
      } else if (q.kind === 'parade') {
        // The parade square: a white border and marker lines for the ranks.
        g0(c, b, white);
        for (let x = b.minX + 8; x < b.maxX - 4; x += 8) band(c, [{ x, z: b.minZ + 4 }, { x, z: b.minZ + 6 }], 0.2, white);
      } else if (q.kind === 'range') {
        // Firing lanes.
        for (let z = b.minZ + 4; z < b.maxZ - 2; z += 5) band(c, [{ x: b.minX + 6, z }, { x: b.maxX - 8, z }], 0.12, '#d8cfb0');
      } else if (q.kind === 'pad') {
        const h = fort.helipad;
        c.g.strokeStyle = white;
        c.g.lineWidth = Math.max(1, 0.4 * c.s);
        c.g.beginPath();
        c.g.ellipse(c.X(h.x), c.Z(h.z), (h.r - 1.5) * c.s, (h.r - 1.5) * c.s, 0, 0, Math.PI * 2);
        c.g.stroke();
        for (const dx of [-7.5, 7.5]) {
          // An H under each helicopter's spot.
          box(c, { minX: h.x + dx - 2, maxX: h.x + dx - 1.4, minZ: h.z - 2.5, maxZ: h.z + 2.5 }, white);
          box(c, { minX: h.x + dx + 1.4, maxX: h.x + dx + 2, minZ: h.z - 2.5, maxZ: h.z + 2.5 }, white);
          box(c, { minX: h.x + dx - 1.4, maxX: h.x + dx + 1.4, minZ: h.z - 0.3, maxZ: h.z + 0.3 }, white);
        }
      }
    }
    // Parking bays in the motor pool.
    for (const t of [...fort.tankSpots, ...fort.truckSpots]) {
      for (const dx of [-3.5, 3.5]) band(c, [{ x: t.x + dx, z: t.z - 6 }, { x: t.x + dx, z: t.z + 6 }], 0.15, white);
    }
  }
  const junctions: { x: number; z: number; r: number }[] = [];
  for (const r of city.roundabouts) junctions.push({ x: r.x, z: r.z, r: r.outer + 12 });
  for (const bv of city.boulevards) for (const n of bv.nodes) junctions.push({ x: city.traffic.nodes[n].x, z: city.traffic.nodes[n].z, r: 60 });
  const near = (x: number, z: number) => junctions.some((j) => Math.hypot(x - j.x, z - j.z) < j.r);
  // Clear the grid's zebras and stop lines round the boulevard's junctions (they move out).
  for (const bv of city.boulevards) {
    for (const n of bv.nodes) {
      const nd = city.traffic.nodes[n];
      const X = city.roadsX[nd.gx];
      const Z = city.roadsZ[nd.gz];
      for (const s of [-1, 1]) {
        box(c, { minX: X.c - X.width / 2, maxX: X.c + X.width / 2, minZ: Math.min(nd.z + s * Z.width / 2, nd.z + s * (Z.width / 2 + 4.2)), maxZ: Math.max(nd.z + s * Z.width / 2, nd.z + s * (Z.width / 2 + 4.2)) }, asphalt);
        box(c, { minX: Math.min(nd.x + s * X.width / 2, nd.x + s * (X.width / 2 + 4.2)), maxX: Math.max(nd.x + s * X.width / 2, nd.x + s * (X.width / 2 + 4.2)), minZ: Z.c - Z.width / 2, maxZ: Z.c + Z.width / 2 }, asphalt);
      }
    }
    band(c, bv.pts, bv.width, asphalt);
  }
  // The boulevard: double yellow down the middle, dashed lane lines, edge lines (not across the junctions).
  for (const bv of city.boulevards) {
    for (let k = 0; k + 1 < bv.pts.length; k++) {
      const a = bv.pts[k];
      const b = bv.pts[k + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const ux = (b.x - a.x) / len;
      const uz = (b.z - a.z) / len;
      const t0 = 30;
      const t1 = len - 30;
      const seg = (off: number) => [
        { x: a.x + ux * t0 + uz * off, z: a.z + uz * t0 - ux * off },
        { x: a.x + ux * t1 + uz * off, z: a.z + uz * t1 - ux * off },
      ];
      band(c, seg(-0.2), 0.15, '#f2c230');
      band(c, seg(0.2), 0.15, '#f2c230');
      band(c, seg(-bv.width / 4), 0.15, white, [3, 3]);
      band(c, seg(bv.width / 4), 0.15, white, [3, 3]);
      band(c, seg(-bv.width / 2 + 0.6), 0.12, '#dddddd');
      band(c, seg(bv.width / 2 - 0.6), 0.12, '#dddddd');
    }
  }
  // Roundabouts: the grid's zebras under the ring go; an edge line round the outside, a line round the
  // island, give-way dashes where each arm comes in.
  for (const r of city.roundabouts) {
    disc(c, r.x, r.z, r.outer, asphalt);
    island(c, r, '#5a9a4a');
    c.g.strokeStyle = white;
    c.g.lineWidth = Math.max(1, 0.15 * c.s);
    c.g.beginPath();
    c.g.ellipse(c.X(r.x), c.Z(r.z), (r.island + 0.9) * c.s, (r.island + 0.9) * c.s, 0, 0, Math.PI * 2);
    c.g.stroke();
    // Give-way: a dashed line across the incoming lane of each arm, just outside the ring.
    for (let m = 0; m < 4; m++) {
      if (r.arms[m] < 0) continue;
      const a = (m * Math.PI) / 2;
      const ox = Math.sin(a);
      const oz = Math.cos(a);
      // Incoming lane is on the right of the heading in (-o): right(-o) = (oz, -ox).
      const L = r.armLane[m];
      const half = L + 3;
      for (let t = 0.3; t < half; t += 1) {
        const x = r.x + ox * (r.outer + 0.6) + oz * t;
        const z = r.z + oz * (r.outer + 0.6) - ox * t;
        quad(c, x, z, oz, -ox, 0.3, 0.2, white);
      }
      // Lane divider on the arm (in / out), solid near the ring.
      band(c, [{ x: r.x + ox * r.outer, z: r.z + oz * r.outer }, { x: r.x + ox * (r.outer + 14), z: r.z + oz * (r.outer + 14) }], 0.15, '#f2c230');
    }
  }
  // Zebras where the pedestrian graph crosses a road round the plan's junctions.
  const pg = city.peds;
  for (const n of pg.nodes) {
    if (!near(n.x, n.z)) continue;
    for (const m of pg.neighbours(n.id)) {
      if (m < n.id) continue;
      const o = pg.nodes[m];
      const mx = (n.x + o.x) / 2;
      const mz = (n.z + o.z) / 2;
      if (!city.isOnRoad(mx, mz)) continue;
      const len = Math.hypot(o.x - n.x, o.z - n.z);
      const ux = (o.x - n.x) / len;
      const uz = (o.z - n.z) / len;
      for (let t = 0.6; t < len - 0.3; t += 1.3) {
        const x = n.x + ux * t;
        const z = n.z + uz * t;
        if (city.isOnRoad(x, z)) quad(c, x, z, ux, uz, 0.32, 1.3, '#e8e8e8');
      }
    }
  }
  // Stop lines at the boulevard's junctions (where each approach's signal stands).
  for (const s of city.signals()) {
    if (!city.boulevards.some((bv) => bv.nodes.includes(s.node))) continue;
    const spec = city.laneSpec(s.from, s.node);
    if (!spec) continue;
    const nd = city.traffic.nodes[s.node];
    const d = spec.crossHalf + 2;
    // Across the incoming half of the road: from the centre line to the kerb on the right.
    const rx = -s.uz;
    const rz = s.ux;
    const cx = nd.x - s.ux * d + rx * (s.half / 2);
    const cz = nd.z - s.uz * d + rz * (s.half / 2);
    quad(c, cx, cz, rx, rz, s.half / 2 - 0.4, 0.18, '#f4f4f4');
  }
}
