/**
 * The front of the Strip's club (world/stripClub.ts), every preset: the name in neon over the door and the
 * tagline under it (canvas text on plain glow planes, as the shop signs), a martini glass and a high heel
 * in neon tubes on blacked-out windows, a neon door frame, a red carpet out to the kerb and a velvet rope
 * on brass posts. The tubes go into the city's neon batch and the rest into its trim batch: no new draws or
 * programs beyond the two sign planes (the shop signs' program). Render-only.
 */
import * as THREE from 'three';
import type { City } from '../world/city';
import { forward, right } from '../core/math';
import { textTexture } from './materials';
import { rangeItem, type RangeItem } from './rangeCull';

/** What the city's BoxBatch offers (cityMesh.ts). */
interface Batch {
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, ry?: number, rx?: number, rz?: number): void;
}

const PINK = 0xff2fa8;
const CYAN = 0x18f0ff;
const GOLD = 0xffc94a;
const OLIVE = 0x9dff3a;
const BRASS = 0xc9a45c;
const VELVET = 0x8a1022;

export function addStripClub(city: City, group: THREE.Group, trim: Batch, neon: Batch, ranged: RangeItem[], hd: boolean): void {
  const c = city.club;
  if (!c) return;
  const b = city.buildings[c.building];
  const h = c.facing;
  const f = forward(h);
  const r = right(h);
  const base = b.base;
  const half = b.frame.width / 2 + 0.4;
  /** A point on the front: u along it (right), out from the wall, y above the floor. */
  const at = (u: number, out: number, y: number) => ({ x: c.doorX + r.x * u + f.x * out, y: base + y, z: c.doorZ + r.z * u + f.z * out });
  const tube = 0.07;
  /** One neon tube from (u0, y0) to (u1, y1) on the front, `out` from the wall. */
  const seg = (u0: number, y0: number, u1: number, y1: number, col: number, out = 0.34) => {
    const p = at((u0 + u1) / 2, out, (y0 + y1) / 2);
    const du = u1 - u0;
    const dy = y1 - y0;
    // A box's local +x is -right once turned to the heading: tilt it in its own plane.
    neon.add(p.x, p.y, p.z, Math.hypot(du, dy) + tube * 0.6, tube, tube, col, h, 0, Math.atan2(dy, -du));
  };
  const path = (pts: [number, number][], col: number, closed = false) => {
    for (let i = 0; i + 1 < pts.length; i++) seg(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], col);
    if (closed) seg(pts[pts.length - 1][0], pts[pts.length - 1][1], pts[0][0], pts[0][1], col);
  };

  // Blacked-out windows either side of the door, the neon art on them.
  const win0 = 1.45;
  const win1 = Math.max(win0 + 1.2, half - 0.5);
  const wu = (win0 + win1) / 2;
  for (const s of [-1, 1]) {
    const p = at(s * wu, 0.29, 1.75);
    trim.add(p.x, p.y, p.z, win1 - win0, 1.9, 0.03, 0x060508, h);
    // A thin gold edge round the black glass.
    for (const y of [0.8, 2.7]) {
      const q = at(s * wu, 0.3, y);
      trim.add(q.x, q.y, q.z, win1 - win0 + 0.06, 0.05, 0.03, BRASS, h);
    }
  }
  // The martini glass (one side) and the high heel (the other), scaled to the window.
  const k = Math.min(1.25, (win1 - win0) / 1.3);
  const gu = -wu;
  const G = (u: number, y: number): [number, number] => [gu + u * k, 1.0 + (y - 1.1) * k];
  path([G(-0.45, 2.35), G(0, 1.8), G(0.45, 2.35)], CYAN, true);
  path([G(0, 1.8), G(0, 1.15)], CYAN);
  path([G(-0.3, 1.12), G(0.3, 1.12)], CYAN);
  path([G(-0.12, 1.95), G(0.28, 2.55)], GOLD);
  const ol = at(G(-0.05, 2.02)[0], 0.35, G(-0.05, 2.02)[1]);
  neon.add(ol.x, ol.y, ol.z, 0.14 * k, 0.14 * k, 0.08, OLIVE, h);
  const hu = wu;
  const S = (u: number, y: number): [number, number] => [hu + u * k, 1.0 + (y - 1.1) * k];
  // A stiletto: the spike under the heel, then the shoe in one loop (heel cup, topline, vamp, toe, sole, arch).
  path([S(-0.43, 1.12), S(-0.41, 1.6)], PINK);
  path([S(-0.41, 1.6), S(-0.47, 1.64), S(-0.47, 1.96), S(-0.2, 1.9), S(0.05, 1.62), S(0.3, 1.42), S(0.55, 1.26), S(0.63, 1.17),
    S(0.45, 1.12), S(0.15, 1.18), S(-0.15, 1.42)], PINK, true);

  // The door: a neon frame (the plain presets already have the city's own door outline).
  if (hd) {
    path([[-0.98, 0.05], [-0.98, 2.84], [0.98, 2.84], [0.98, 0.05]], PINK);
  }

  // The signs: the name, and the tagline under it.
  const signW = Math.min(8, Math.max(4.5, half * 2 - 1.2));
  const mk = (text: string, col: string, w: number, hgt: number, y: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hgt), new THREE.MeshBasicMaterial({ map: textTexture(text, col, 'rgba(14,4,18,0.94)'), toneMapped: false }));
    const p = at(0, 0.5, y);
    m.position.set(p.x, p.y, p.z);
    m.rotation.y = h;
    m.name = 'stripClub';
    group.add(m);
    ranged.push(rangeItem(m, 320));
  };
  mk(c.name.toUpperCase(), '#ff4fd8', signW, signW / 4, 4.35 + signW / 8);
  const tagW = Math.min(5, signW * 0.75);
  mk("GENTLEMEN'S CLUB  -  OPEN LATE", '#5ff6ff', tagW, tagW / 4 * 0.6, 3.9);
  // Gold tubes along the top and bottom of the name sign.
  for (const y of [4.3, 4.4 + signW / 4]) seg(-signW / 2, y, signW / 2, y, GOLD, 0.51);

  // The red carpet from the door to the kerb, the velvet rope on brass posts either side of it.
  const carpetLen = 3.4;
  const mid = at(0, carpetLen / 2 + 0.05, 0);
  const gy = city.groundHeight(mid.x, mid.z);
  trim.add(mid.x, gy + 0.025, mid.z, 1.7, 0.02, carpetLen, 0x9b1020, h);
  for (const s of [-1, 1]) {
    const e = at(s * 0.88, carpetLen / 2 + 0.05, 0);
    trim.add(e.x, gy + 0.03, e.z, 0.06, 0.02, carpetLen, GOLD, h);
    const posts = [0.7, 1.9, 3.1];
    for (const o of posts) {
      const p = at(s * 1.2, o, 0);
      const y = city.groundHeight(p.x, p.z);
      trim.add(p.x, y + 0.02, p.z, 0.3, 0.04, 0.3, BRASS, h);
      trim.add(p.x, y + 0.5, p.z, 0.06, 0.95, 0.06, BRASS, h);
      trim.add(p.x, y + 1.0, p.z, 0.11, 0.11, 0.11, BRASS, h);
    }
    for (let i = 0; i + 1 < posts.length; i++) {
      // The rope dips between posts: two halves sloping to the middle.
      for (const half2 of [0, 1]) {
        const o0 = posts[i] + (posts[i + 1] - posts[i]) * half2 * 0.5;
        const o1 = o0 + (posts[i + 1] - posts[i]) * 0.5;
        const y0 = half2 === 0 ? 0.92 : 0.76;
        const y1 = half2 === 0 ? 0.76 : 0.92;
        const p = at(s * 1.2, (o0 + o1) / 2, 0);
        const y = city.groundHeight(p.x, p.z);
        // Turned a quarter, the box's +x runs back towards the wall: tilt it in its own plane.
        trim.add(p.x, y + (y0 + y1) / 2, p.z, Math.hypot(o1 - o0, y1 - y0), 0.05, 0.05, VELVET, h + Math.PI / 2, 0, Math.atan2(y1 - y0, -(o1 - o0)));
      }
    }
  }
}
