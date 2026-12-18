/**
 * Ultra / desktop High: loose litter and fallen leaves on the streets (render-only, never touches the sim).
 *
 * Static: leaf drifts in the gutters and against kerbs and walls (more under and downwind of trees and in
 * the parks, autumn colours mixed with green), scattered leaves, rubbish (paper, receipts, a flattened cup,
 * a can, a crisp packet, the odd glove) in the gutters, by wall bases, round bins, benches and bus stops,
 * and cigarette ends by doors. Density by district (`LITTER_DENSITY`), placed by hashes (same every load),
 * never in the driving lanes' middle (gutter strip only). Every piece is in the streetHD hard material
 * (same program as the other clutter; it darkens and turns glossy on a wet street: `HARD_WET`).
 *
 * Drawn: one InstancedMesh per kind (6 draws, no shadow casting). The instances are kept sorted by 32 m
 * cell, and when the camera moves into another cell the cells within each kind's range are copied in
 * (a few typed-array copies, nothing per frame otherwise).
 */
import * as THREE from 'three';
import type { City } from '../world/city';
import { busStops } from '../world/transit';
import { densityOf, gutterWeight, litterHash, litterRoll, PREVAILING } from './litterRules';
import { Geo, M } from './streetHD';

const CELL = 32;

/** One leaf: a pointed oval with a raised midrib (curled), 6 triangles, lying flat (local +Y up). */
function addLeaf(g: Geo, x: number, y: number, z: number, rot: number, len: number, col: THREE.Color, tilt = 0): void {
  const w = len * 0.42;
  const lift = len * 0.08;
  // Outline points round the leaf (tip at +x), centre raised.
  const pts: [number, number, number][] = [
    [len / 2, 0, 0], [len * 0.15, lift * 0.4, w / 2], [-len * 0.3, lift * 0.3, w * 0.38], [-len / 2, 0, 0],
    [-len * 0.3, lift * 0.3, -w * 0.38], [len * 0.15, lift * 0.4, -w / 2],
  ];
  const c: [number, number, number] = [0, lift, 0];
  const pos: number[] = [];
  for (let k = 0; k < 6; k++) {
    const a = pts[k];
    const b = pts[(k + 1) % 6];
    // Counter-clockwise from above: centre, b, a.
    pos.push(...c, ...b, ...a);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  g.add(geo, M(x, y, z, tilt, rot, tilt * 0.5), col, 0.7, 0, 1);
}

const LEAF_COLS = [
  0x8a5a22, 0xa2672a, 0x6e4a1f, 0xb5822f, 0x7a3a1c, 0x9a4a22, // browns, ambers, rust
  0xc49a3a, 0x8c7a2e, // ochre, olive yellow
  0x5f6e2a, 0x4e6a2c, 0x6f7a34, // greens, still fresh
  0x5a3f24, // dark, rotting
];
function leafCol(r: () => number): THREE.Color {
  const c = new THREE.Color(LEAF_COLS[Math.floor(r() * LEAF_COLS.length)]);
  return c.multiplyScalar(0.8 + r() * 0.35);
}

/** A drift of leaves along local X (1.6 m), banked up against local -Z (the kerb / the wall). */
function driftGeo(seed: number): THREE.BufferGeometry {
  const g = new Geo();
  let s = seed;
  const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const n = 52;
  for (let i = 0; i < n; i++) {
    const x = (r() - 0.5) * 1.6;
    // Thick at the edge, thinning out, shorter towards the ends.
    const end = 1 - Math.abs(x) / 0.8;
    const z = -0.05 + Math.pow(r(), 1.8) * 0.55 * (0.4 + 0.6 * end);
    const y = 0.002 + (i / n) * 0.012 * (1 - z / 0.45);
    addLeaf(g, x, y, z, r() * 6.28, 0.06 + r() * 0.05, leafCol(r), (r() - 0.5) * 0.35);
  }
  return g.build();
}

/** A handful of leaves spread over a metre. */
function scatterGeo(seed: number): THREE.BufferGeometry {
  const g = new Geo();
  let s = seed;
  const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 9; i++) {
    const a = r() * 6.28;
    const d = Math.sqrt(r()) * 0.6;
    addLeaf(g, Math.cos(a) * d, 0.002 + i * 0.0008, Math.sin(a) * d, r() * 6.28, 0.06 + r() * 0.05, leafCol(r), (r() - 0.5) * 0.3);
  }
  return g.build();
}

/** Crumpled paper: a low lumpy ball. */
function crumple(r: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 1);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const k = 0.75 + litterHash(Math.round(p.getX(i) * 1e4), Math.round(p.getZ(i) * 1e4), Math.round(p.getY(i) * 1e4)) * 0.5;
    p.setXYZ(i, p.getX(i) * k, Math.max(p.getY(i) * k * 0.7, -r * 0.35) + r * 0.35, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

/** A flat card (paper, receipt, packet), slightly bent, both faces. */
function card(g: Geo, w: number, d: number, m: THREE.Matrix4, col: number | THREE.Color, rough: number, tint = 0, bend = 0.012): void {
  const pg = new THREE.PlaneGeometry(w, d, 3, 2).rotateX(-Math.PI / 2);
  const p = pg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / (w / 2);
    p.setY(i, bend * u * u + 0.0015 + 0.003 * Math.sin(p.getZ(i) * 40));
  }
  pg.computeVertexNormals();
  g.add(pg, m, col, rough, 0, tint);
}

/** Rubbish, three looks (each instance one of them; the tinted parts take the instance colour). */
function rubbishGeo(v: number): THREE.BufferGeometry {
  const g = new Geo();
  if (v === 0) {
    // A crumpled sheet, a receipt, a sweet wrapper.
    g.add(crumple(0.045), M(0, 0, 0), 0xe9e6dc, 0.85, 0);
    card(g, 0.06, 0.16, M(0.18, 0, 0.06, 0, 0.7, 0), 0xf2efe6, 0.8, 0, 0.006);
    card(g, 0.07, 0.05, M(-0.15, 0, -0.1, 0, 0.3, 0), 0xffffff, 0.35, 1, 0.004);
  } else if (v === 1) {
    // A flattened takeaway cup with its lid, a straw, a bottle cap.
    const cup = new THREE.CylinderGeometry(0.042, 0.032, 0.11, 10, 1, true);
    cup.rotateZ(Math.PI / 2);
    cup.scale(1, 0.38, 1);
    g.add(cup, M(0, 0.016, 0, 0, 0.4, 0), 0xffffff, 0.55, 0, 1);
    g.add(cup, M(0, 0.016, 0, 0, 0.4 + Math.PI, 0), 0xe8e4da, 0.55, 0);
    g.add(new THREE.CylinderGeometry(0.044, 0.044, 0.008, 10), M(0.12, 0.004, -0.06), 0xf0f0f0, 0.4, 0);
    g.add(new THREE.CylinderGeometry(0.0035, 0.0035, 0.19, 5), M(-0.05, 0.004, 0.1, 0, 1.1, Math.PI / 2), 0xd8382f, 0.4, 0);
    g.add(new THREE.CylinderGeometry(0.014, 0.014, 0.006, 8), M(0.2, 0.003, 0.12), 0xb0b4b8, 0.3, 0.6);
  } else {
    // A crisp packet, a can on its side, a stray glove.
    card(g, 0.13, 0.17, M(0, 0, 0, 0, 0.5, 0), 0xffffff, 0.3, 1, 0.014);
    const can = new THREE.CylinderGeometry(0.033, 0.033, 0.115, 12);
    can.rotateZ(Math.PI / 2);
    g.add(can, M(0.2, 0.033, 0.08, 0, 1.0, 0), 0xffffff, 0.3, 0.6, 1);
    const glove = new THREE.SphereGeometry(0.05, 8, 5);
    glove.scale(1.5, 0.28, 1);
    glove.translate(0, 0.012, 0);
    g.add(glove, M(-0.2, 0, -0.08, 0, 0.6, 0), 0x2a2b30, 0.9, 0);
    for (let k = 0; k < 4; k++) g.add(new THREE.CylinderGeometry(0.008, 0.009, 0.05, 5), M(-0.25 - k * 0.012, 0.008, -0.02 + k * 0.018, Math.PI / 2, 0.6 - k * 0.15, 0), 0x2a2b30, 0.9, 0);
  }
  return g.build();
}

/** Cigarette ends and a bottle cap or two, ground-in chewing gum. */
function buttsGeo(): THREE.BufferGeometry {
  const g = new Geo();
  let s = 77;
  const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const filt = new THREE.CylinderGeometry(0.0042, 0.0042, 0.016, 5, 1, true).rotateZ(Math.PI / 2).translate(0.008, 0.004, 0);
  const paper = new THREE.CylinderGeometry(0.004, 0.004, 0.014, 5, 1, true).rotateZ(Math.PI / 2).translate(-0.007, 0.004, 0);
  for (let i = 0; i < 11; i++) {
    const a = r() * 6.28;
    const d = Math.sqrt(r()) * 0.5;
    const m = M(Math.cos(a) * d, 0, Math.sin(a) * d, 0, r() * 6.28, 0);
    g.add(filt, m, r() < 0.7 ? 0xc98a4a : 0xe8e4da, 0.8, 0);
    g.add(paper, m, 0xd8d4cc, 0.85, 0);
  }
  for (let i = 0; i < 6; i++) {
    const a = r() * 6.28;
    const d = Math.sqrt(r()) * 0.6;
    g.add(new THREE.CircleGeometry(0.008 + r() * 0.008, 7).rotateX(-Math.PI / 2), M(Math.cos(a) * d, 0.0015, Math.sin(a) * d), 0x3a3a38, 0.5, 0);
  }
  g.add(new THREE.CylinderGeometry(0.0135, 0.0135, 0.006, 8), M(0.3, 0.003, -0.2), 0x9a8a40, 0.35, 0.6);
  return g.build();
}

interface Kind {
  geo: THREE.BufferGeometry;
  range: number;
  mats: number[];
  cols: number[];
  cells: number[];
}

export interface StreetLitter {
  group: THREE.Group;
  update(camera: THREE.Camera): void;
  /** Instances placed per kind (dev). */
  counts: Record<string, number>;
}

export function buildStreetLitter(city: City, hard: THREE.Material): StreetLitter {
  const kinds: Record<string, Kind> = {
    drift: { geo: driftGeo(11), range: 65, mats: [], cols: [], cells: [] },
    scatter: { geo: scatterGeo(23), range: 50, mats: [], cols: [], cells: [] },
    rub0: { geo: rubbishGeo(0), range: 50, mats: [], cols: [], cells: [] },
    rub1: { geo: rubbishGeo(1), range: 50, mats: [], cols: [], cells: [] },
    rub2: { geo: rubbishGeo(2), range: 50, mats: [], cols: [], cells: [] },
    butts: { geo: buttsGeo(), range: 30, mats: [], cols: [], cells: [] },
  };
  const bd = city.bounds;
  const ncx = Math.ceil((bd.maxX - bd.minX) / CELL) + 2;
  const nzc = Math.ceil((bd.maxZ - bd.minZ) / CELL) + 2;
  const cellOf = (x: number, z: number) => {
    const i = Math.max(0, Math.min(ncx - 1, Math.floor((x - bd.minX) / CELL)));
    const j = Math.max(0, Math.min(nzc - 1, Math.floor((z - bd.minZ) / CELL)));
    return j * ncx + i;
  };
  const HEX = new THREE.Color();
  /** x, y, z, yaw, scale and the colour per instance (the matrices are written at the end). */
  const put = (k: Kind, x: number, z: number, rot: number, s: number, col: number, g = 1, b = 1) => {
    k.mats.push(x, city.groundHeight(x, z) + 0.012, z, rot, s);
    if (col >= 0) {
      HEX.setHex(col);
      k.cols.push(HEX.r, HEX.g, HEX.b);
    }
    else k.cols.push(-col, g, b);
    k.cells.push(cellOf(x, z));
  };
  /** Somewhere litter can lie: dry, outdoors, not in a wall. */
  const free = (x: number, z: number) => (x < city.beach.minX || x < city.coastX(z) - 3) && city.roofAt(x, z) === -Infinity && !city.waterAt(x, z);

  // Trees (for leaf fall): the street and park trees; palms on the Wharf / Mission Flats drop few leaves.
  const trees: { x: number; z: number }[] = [];
  city.props.forEach((pr) => {
    if (pr.kind !== 'palm') return;
    const id = city.districtAt(pr.x, pr.z).id;
    if (id === 'strip' || id === 'coral') return;
    trees.push({ x: pr.x, z: pr.z });
  });
  /** Leaf fall at a point: 0 (no tree near) .. 2.5 (under a tree, downwind). Trees splatted on a 3 m grid. */
  const LG = 3;
  const lgx = Math.ceil((bd.maxX - bd.minX + 80) / LG);
  const lgz = Math.ceil((bd.maxZ - bd.minZ + 80) / LG);
  const leafField = new Float32Array(lgx * lgz);
  for (const t of trees) {
    const ti = Math.floor((t.x - bd.minX + 40) / LG);
    const tj = Math.floor((t.z - bd.minZ + 40) / LG);
    for (let j = Math.max(0, tj - 6); j <= Math.min(lgz - 1, tj + 6); j++)
      for (let i = Math.max(0, ti - 6); i <= Math.min(lgx - 1, ti + 6); i++) {
        const dx = bd.minX - 40 + (i + 0.5) * LG - t.x;
        const dz = bd.minZ - 40 + (j + 0.5) * LG - t.z;
        const d = Math.hypot(dx, dz);
        if (d > 16) continue;
        const down = d > 0.1 ? (dx * PREVAILING.x + dz * PREVAILING.z) / d : 0;
        leafField[j * lgx + i] += (1 - d / 16) * (1 + 0.6 * down);
      }
  }
  const treeLeaves = (x: number, z: number) => {
    const i = Math.floor((x - bd.minX + 40) / LG);
    const j = Math.floor((z - bd.minZ + 40) / LG);
    if (i < 0 || j < 0 || i >= lgx || j >= lgz) return 0;
    return Math.min(2.5, leafField[j * lgx + i]);
  };
  const RUB_COLS = [0xd23b2f, 0x2a5fb0, 0xe0b020, 0x2f8a3e, 0xe8e8e8, 0xf2f0ea, 0xc0c4c8, 0xe06a1a, 0xf4f4f0, 0x3a3c40];
  const rubCol = (r: () => number) => RUB_COLS[Math.floor(r() * RUB_COLS.length)];
  const putRubbish = (x: number, z: number, r: () => number) => {
    const v = Math.floor(r() * 3);
    put([kinds.rub0, kinds.rub1, kinds.rub2][v], x, z, r() * 6.28, 1.05 + r() * 0.35, rubCol(r));
  };
  /** A leaf tint as put()'s (-r, g, b) colour arguments. */
  const TINT: [number, number, number] = [0, 0, 0];
  const leafTint = (r: () => number): number => {
    TINT[1] = 0.92 + r() * 0.12;
    TINT[2] = 0.85 + r() * 0.15;
    return -(0.95 + r() * 0.15);
  };

  // ---- Gutters and kerb lines: walk every block edge.
  city.blocks.forEach((blk, bi) => {
    if (blk.lake) return;
    const dens = densityOf(blk.district);
    const park = blk.park || blk.sb !== undefined;
    const b = blk.box;
    const edges: [number, number, number, number, number][] = [
      // start x, z, along dx, dz, length; outward normal = (dz, -dx) rotated: computed below
      [b.minX, b.minZ, 1, 0, b.maxX - b.minX],
      [b.maxX, b.minZ, 0, 1, b.maxZ - b.minZ],
      [b.maxX, b.maxZ, -1, 0, b.maxX - b.minX],
      [b.minX, b.maxZ, 0, -1, b.maxZ - b.minZ],
    ];
    edges.forEach(([sx, sz, dx, dz, len], ei) => {
      // Outward (towards the road): the edge runs anticlockwise, so out is (dz, -dx).
      const ox = dz;
      const oz = -dx;
      const r = litterRoll(bi, ei, 1);
      for (let t = 0.8; t < len - 0.8; t += 1.8) {
        const corner = Math.min(t, len - t) < 4 ? 1.8 : 1;
        const bx = sx + dx * t;
        const bz = sz + dz * t;
        // Gutter: on the road, against the kerb. (Rolls first: the city queries only for what lands.)
        const off = 0.12 + r() * 0.45;
        const gx = bx + ox * off;
        const gz = bz + oz * off;
        const gw = gutterWeight(off - 0.1);
        const leaves = dens.leaves * (0.6 + treeLeaves(gx, gz)) * corner;
        const a1 = r();
        const a2 = r();
        const a3 = r();
        const drift = a1 < 0.36 * leaves * gw;
        const scat = !drift && a2 < 0.2 * leaves * gw;
        const rub = !park && a3 < 0.15 * dens.rubbish * corner * gw;
        if ((drift || scat || rub) && free(gx, gz)) {
          // The drift's dense edge (-Z local) against the kerb: local Z = outward.
          if (drift) put(kinds.drift, bx + ox * 0.12, bz + oz * 0.12, Math.atan2(ox, oz), 0.8 + r() * 0.5, leafTint(r), TINT[1], TINT[2]);
          if (scat) put(kinds.scatter, gx + ox * 0.2, gz + oz * 0.2, r() * 6.28, 0.7 + r() * 0.4, leafTint(r), TINT[1], TINT[2]);
          if (rub) putRubbish(gx, gz, r);
        }
        // Pavement side of the kerb: the odd leaf scatter and bit of rubbish.
        const px = bx - ox * (0.5 + r() * 0.8);
        const pz = bz - oz * (0.5 + r() * 0.8);
        const b1 = r() < 0.08 * dens.leaves * (0.4 + treeLeaves(px, pz));
        const b2 = !park && r() < 0.09 * dens.rubbish;
        if ((b1 || b2) && free(px, pz)) {
          if (b1) put(kinds.scatter, px, pz, r() * 6.28, 0.6 + r() * 0.4, leafTint(r), TINT[1], TINT[2]);
          if (b2) putRubbish(px, pz, r);
        }
      }
    });
    // Park lawns and paths: leaves, not rubbish.
    if (park) {
      const r = litterRoll(bi, 7777, 2);
      for (let x = b.minX + 3; x < b.maxX - 3; x += 5)
        for (let z = b.minZ + 3; z < b.maxZ - 3; z += 5) {
          const lx = x + (r() - 0.5) * 4;
          const lz = z + (r() - 0.5) * 4;
          if (r() >= (0.15 + 0.2 * treeLeaves(lx, lz)) * dens.leaves || !free(lx, lz)) continue;
          put(kinds.scatter, lx, lz, r() * 6.28, 0.8 + r() * 0.6, leafTint(r), TINT[1], TINT[2]);
        }
    }
  });

  // ---- Wall bases and doorways.
  const BUSY = new Set(['store', 'diner', 'club', 'boutique', 'gunstore', 'office', 'bank']);
  city.buildings.forEach((bld, bi) => {
    const dens = densityOf(bld.district);
    const b = bld.box;
    const sides: [number, number, number, number, number, number][] = [
      [b.minX, b.minZ, 1, 0, b.maxX - b.minX, 0], // south wall, out = -z
      [b.maxX, b.minZ, 0, 1, b.maxZ - b.minZ, 1],
      [b.maxX, b.maxZ, -1, 0, b.maxX - b.minX, 2],
      [b.minX, b.maxZ, 0, -1, b.maxZ - b.minZ, 3],
    ];
    for (const [sx, sz, dx, dz, len, si] of sides) {
      const ox = dz;
      const oz = -dx;
      const r = litterRoll(bi + 100000, si, 1);
      for (let t = 0.6; t < len - 0.6; t += 2.6) {
        const x = sx + dx * t + ox * (0.18 + r() * 0.2);
        const z = sz + dz * t + oz * (0.18 + r() * 0.2);
        // Wind leaves it in the corners where walls meet.
        const corner = Math.min(t, len - t) < 2.5 ? 2 : 1;
        const drift = r() < 0.13 * dens.leaves * (0.5 + treeLeaves(x, z)) * corner;
        const rub = !drift && r() < 0.12 * dens.rubbish * corner;
        if (!(drift || rub) || !free(x, z) || city.isOnRoad(x, z)) continue;
        if (drift) put(kinds.drift, x - ox * 0.12, z - oz * 0.12, Math.atan2(ox, oz), 0.6 + r() * 0.4, leafTint(r), TINT[1], TINT[2]);
        else putRubbish(x + ox * 0.1, z + oz * 0.1, r);
      }
    }
    // Cigarette ends either side of a busy door.
    const d = bld.door;
    const r = litterRoll(bi + 200000, 1, 2);
    const busy = BUSY.has(bld.interior) ? 1 : 0.35;
    const fx = Math.sin(d.facing);
    const fz = Math.cos(d.facing);
    if (r() < 0.6 * busy * dens.butts) {
      const side = r() < 0.5 ? -1 : 1;
      const s = side * (1.1 + r() * 0.8);
      const off = 0.5 + r() * 0.8;
      const x = d.x + fz * s + fx * off;
      const z = d.z - fx * s + fz * off;
      if (free(x, z) && !city.isOnRoad(x, z)) put(kinds.butts, x, z, r() * 6.28, 0.9 + r() * 0.3, 0xffffff);
    }
  });

  // ---- Round bins, benches and bus stops.
  city.props.forEach((pr, pi) => {
    if (pr.kind !== 'bin' && pr.kind !== 'bench') return;
    const dens = densityOf(city.districtAt(pr.x, pr.z).id);
    const r = litterRoll(pi + 300000, 3, 4);
    const n = (pr.kind === 'bin' ? 0.9 : 0.5) * dens.rubbish;
    for (let k = 0; k < 2; k++) {
      if (r() > n * (k ? 0.35 : 1)) break;
      const a = r() * 6.28;
      const dd = 0.5 + r() * 0.6;
      const x = pr.x + Math.cos(a) * dd;
      const z = pr.z + Math.sin(a) * dd;
      if (free(x, z) && !city.isOnRoad(x, z)) putRubbish(x, z, r);
    }
    if (pr.kind === 'bench' && r() < 0.35 * dens.butts) put(kinds.butts, pr.x - Math.sin(pr.rot) * 0.4, pr.z - Math.cos(pr.rot) * 0.4, r() * 6.28, 0.8, 0xffffff);
  });
  busStops(city).forEach((st, si) => {
    const dens = densityOf(city.districtAt(st.sx, st.sz).id);
    const r = litterRoll(si + 400000, 5, 6);
    if (r() < 0.8 * dens.butts && free(st.sx, st.sz)) put(kinds.butts, st.sx + (r() - 0.5) * 1.5, st.sz + (r() - 0.5) * 1.5, r() * 6.28, 1, 0xffffff);
    if (r() < 0.6 * dens.rubbish) {
      const x = st.sx + (r() - 0.5) * 2.5;
      const z = st.sz + (r() - 0.5) * 2.5;
      if (free(x, z) && !city.isOnRoad(x, z)) putRubbish(x, z, r);
    }
  });

  // ---- Under the trees: scattered leaves, more of them downwind.
  trees.forEach((t, ti) => {
    const dens = densityOf(city.districtAt(t.x, t.z).id);
    const r = litterRoll(ti + 500000, 7, 8);
    const n = Math.round((1 + r() * 3) * dens.leaves);
    for (let k = 0; k < n; k++) {
      const d = 0.6 + r() * 3.5;
      const a = r() * 6.28;
      const x = t.x + Math.cos(a) * d + PREVAILING.x * d * 0.5;
      const z = t.z + Math.sin(a) * d + PREVAILING.z * d * 0.5;
      if (!free(x, z)) continue;
      // Not out in the traffic lanes (a gutter's fine).
      if (city.isOnRoad(x, z)) continue;
      put(kinds.scatter, x, z, r() * 6.28, 0.7 + r() * 0.5, leafTint(r), TINT[1], TINT[2]);
    }
  });

  // ---- Sort by cell and make the meshes.
  const group = new THREE.Group();
  group.name = 'streetLitter';
  const nCells = ncx * nzc;
  const counts: Record<string, number> = {};
  const live: {
    mesh: THREE.InstancedMesh;
    mats: Float32Array;
    cols: Float32Array;
    start: Int32Array;
    range: number;
  }[] = [];
  for (const [name, k] of Object.entries(kinds)) {
    const n = k.cells.length;
    counts[name] = n;
    if (!n) continue;
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => k.cells[a] - k.cells[b]);
    const mats = new Float32Array(n * 16);
    const cols = new Float32Array(n * 3);
    const start = new Int32Array(nCells + 1);
    order.forEach((src, i) => {
      // Yaw about Y and a uniform scale, column-major.
      const o = src * 5;
      const c = Math.cos(k.mats[o + 3]) * k.mats[o + 4];
      const sn = Math.sin(k.mats[o + 3]) * k.mats[o + 4];
      mats.set([c, 0, -sn, 0, 0, k.mats[o + 4], 0, 0, sn, 0, c, 0, k.mats[o], k.mats[o + 1], k.mats[o + 2], 1], i * 16);
      for (let j = 0; j < 3; j++) cols[i * 3 + j] = k.cols[src * 3 + j];
      start[k.cells[src] + 1]++;
    });
    for (let c = 0; c < nCells; c++) start[c + 1] += start[c];
    // Capacity: the most any camera cell can gather.
    const reach = Math.ceil(k.range / CELL) + 1;
    let cap = 0;
    const nz = nCells / ncx;
    for (let cz = 0; cz < nz; cz++)
      for (let cx = 0; cx < ncx; cx++) {
        let s = 0;
        for (let j = Math.max(0, cz - reach); j <= Math.min(nz - 1, cz + reach); j++) {
          const i0 = Math.max(0, cx - reach);
          const i1 = Math.min(ncx - 1, cx + reach);
          s += start[j * ncx + i1 + 1] - start[j * ncx + i0];
        }
        cap = Math.max(cap, s);
      }
    const mesh = new THREE.InstancedMesh(k.geo, hard, Math.max(1, cap));
    mesh.name = `litter-${name}`;
    mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    mesh.count = 0;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    live.push({ mesh, mats, cols, start, range: k.range });
  }

  let lastCell = -1;
  const update = (camera: THREE.Camera) => {
    const cp = camera.position;
    const cx = Math.floor((cp.x - bd.minX) / CELL);
    const cz = Math.floor((cp.z - bd.minZ) / CELL);
    const key = cz * 100000 + cx;
    if (key === lastCell) return;
    lastCell = key;
    const nz = nCells / ncx;
    for (const L of live) {
      const reach = Math.ceil(L.range / CELL) + 1;
      const im = L.mesh.instanceMatrix.array as Float32Array;
      const ic = L.mesh.instanceColor!.array as Float32Array;
      const cap = L.mesh.instanceMatrix.count;
      let n = 0;
      for (let j = Math.max(0, cz - reach); j <= Math.min(nz - 1, cz + reach); j++) {
        // Cells whose nearest point is within range (a rough disc of cells).
        const dzc = Math.max(0, Math.abs(j - cz) - 1) * CELL;
        if (dzc > L.range) continue;
        const span = Math.min(reach, Math.floor(Math.sqrt(Math.max(0, L.range * L.range - dzc * dzc)) / CELL) + 1);
        const i0 = Math.max(0, cx - span);
        const i1 = Math.min(ncx - 1, cx + span);
        if (i1 < i0) continue;
        const a = L.start[j * ncx + i0];
        const b = Math.min(L.start[j * ncx + i1 + 1], a + cap - n);
        if (b <= a) continue;
        im.set(L.mats.subarray(a * 16, b * 16), n * 16);
        ic.set(L.cols.subarray(a * 3, b * 3), n * 3);
        n += b - a;
      }
      L.mesh.count = n;
      L.mesh.instanceMatrix.clearUpdateRanges();
      L.mesh.instanceMatrix.addUpdateRange(0, n * 16);
      L.mesh.instanceMatrix.needsUpdate = true;
      L.mesh.instanceColor!.clearUpdateRanges();
      L.mesh.instanceColor!.addUpdateRange(0, n * 3);
      L.mesh.instanceColor!.needsUpdate = true;
    }
  };
  return { group, update, counts };
}
