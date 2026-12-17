/**
 * What each piece of room dressing (world/dressing.ts) looks like, as a short list of primitive parts in
 * the piece's own space: x across its front (width W), z front (+) to back (depth D), y up from the room
 * floor (a wall-mounted piece starts at its `y0`). Pure (no Three.js): High / Low draw the parts as
 * instanced boxes in the furniture batches (no new draw calls), Ultra (interiorsHD.ts) draws them with its
 * interior materials, or with its own detailed builder where it has one (sofas, desks, beds, racking...).
 *
 * `lite` (Low / Phone) leaves out the fine bits (legs, handles, small goods on shelves).
 */
import type { Piece } from '../world/dressing';

/** Materials: the Ultra interior material names (High uses the colour; glass is left out there). */
export type DMat =
  | 'wood' | 'fabric' | 'metal' | 'chrome' | 'brushed' | 'satin' | 'gloss' | 'matte' | 'leather' | 'rubber' | 'leaf'
  | 'glass' | 'book' | 'art' | 'rug' | 'prodBox' | 'emit' | 'screen' | 'neon' | 'lamp' | 'tv';
export type DShape = 'box' | 'cyl' | 'sph' | 'rbox' | 'cone';

export interface DPart {
  m: DMat;
  g: DShape;
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  c: number;
  rx: number;
  rz: number;
}

/** Lit materials (High draws them in the glow batch). */
export const GLOW_MATS = new Set<DMat>(['emit', 'screen', 'neon', 'lamp', 'tv']);

/** Tiny deterministic hash RNG for per-piece variation (render-only). */
function rngOf(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PACK = [0xc8102e, 0xf08a24, 0xf5c518, 0x2a9d8f, 0x264653, 0x6a4c93, 0x1d6fb8, 0x6aa84f, 0xf1efe8, 0x3d405b];
const BOOKS = [0x7a2e2e, 0x2e4a7a, 0x2f5d3a, 0xc9a227, 0x5a3e2b, 0x1f1f24, 0x8c6d9e, 0xd8cfc0];
const COATS = [0x2b2d42, 0x6b4a32, 0x8d99ae, 0x1d3557, 0x7a2e2e];
const GREEN = [0x2f5d34, 0x3a6b35, 0x25502d, 0x4d7a3a];

export function lookParts(p: Piece, lite: boolean): DPart[] {
  const out: DPart[] = [];
  const W = p.w;
  const D = p.dep;
  const H = p.h;
  const Y = p.y0;
  const c = p.color;
  const rnd = rngOf(p.seed);
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length) % a.length];
  /** A part centred at (x, y, z); `fine` parts are left out on Low. */
  const P = (m: DMat, g: DShape, x: number, y: number, z: number, sx: number, sy: number, sz: number, col: number, fine = false, rx = 0, rz = 0): void => {
    if (lite && fine) return;
    if (sx <= 0 || sy <= 0 || sz <= 0) return;
    out.push({ m, g, x, y, z, sx, sy, sz, c: col, rx, rz });
  };
  /** Box from corners. */
  const B = (m: DMat, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, col: number, fine = false): void =>
    P(m, 'box', (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), col, fine);
  const legs = (w: number, d: number, h: number, col: number, t = 0.04, m: DMat = 'metal', x = 0, z = 0) => {
    for (const ex of [-1, 1]) for (const ez of [-1, 1]) P(m, 'box', x + ex * (w / 2 - t), h / 2, z + ez * (d / 2 - t), t, h, t, col, true);
  };
  /** A chair at (x, z) facing +z (ry turns it), seat colour col. */
  const chair = (x: number, z: number, face: 1 | -1, col: number, wood = false) => {
    const sm: DMat = wood ? 'wood' : 'fabric';
    P(sm, 'box', x, 0.46, z, 0.44, 0.05, 0.42, col);
    P(sm, 'box', x, 0.72, z - face * 0.2, 0.42, 0.5, 0.04, col);
    legs(0.42, 0.4, 0.44, wood ? col : 0x2a2a2c, 0.03, wood ? 'wood' : 'metal', x, z);
  };
  const shelfGoods = (x0: number, x1: number, y: number, z: number, d: number, h: number, mix: number[]) => {
    if (lite) {
      P('prodBox', 'box', (x0 + x1) / 2, y + h * 0.35, z, x1 - x0 - 0.04, h * 0.7, d, pick(mix));
      return;
    }
    let x = x0 + 0.02;
    while (x < x1 - 0.12) {
      const bw = 0.12 + rnd() * 0.25;
      if (rnd() < 0.15) { x += bw; continue; }
      const bh = h * (0.45 + 0.5 * rnd());
      P('prodBox', 'box', x + bw / 2, y + bh / 2, z, bw - 0.01, bh, d * (0.7 + 0.3 * rnd()), pick(mix));
      x += bw;
    }
  };

  switch (p.look) {
    case 'plant':
    case 'tree': {
      const s = Math.min(W, D);
      const potH = Math.min(p.look === 'tree' ? 0.6 : 0.42, H * 0.3);
      if (p.look === 'tree') B('satin', -W / 2, 0, -D / 2, W / 2, potH, D / 2, 0x8a8f99);
      else P('gloss', 'cyl', 0, potH / 2, 0, s * 0.8, potH, s * 0.8, pick([0xe9e6df, 0x2b2b2d, 0xb5643c, 0x7d8b7a]));
      P('matte', 'box', 0, potH + 0.01, 0, s * 0.7, 0.02, s * 0.7, 0x3b2a1e);
      P('wood', 'cyl', 0, (potH + H * 0.75) / 2, 0, 0.05 * s, H * 0.75 - potH, 0.05 * s, 0x5a4030, true);
      const n = lite ? 1 : p.look === 'tree' ? 5 : 3;
      for (let i = 0; i < n; i++) {
        const a = rnd() * Math.PI * 2;
        const r = n === 1 ? 0 : s * 0.22;
        const cs = s * (n === 1 ? 0.9 : 0.6 + 0.25 * rnd());
        const y = potH + (H - potH) * (n === 1 ? 0.6 : 0.45 + 0.4 * rnd());
        P('leaf', 'sph', Math.cos(a) * r, Math.min(H - cs * 0.35, y), Math.sin(a) * r, cs, cs * 0.8, cs, pick(GREEN));
      }
      break;
    }
    case 'sofa':
    case 'armchair': {
      const arm = Math.min(0.2, W * 0.14);
      const seatH = 0.45;
      P('fabric', 'rbox', 0, 0.25, 0.04, W, 0.34, D - 0.08, c);
      P('fabric', 'rbox', 0, seatH + (H - seatH) / 2, -D / 2 + 0.12, W - arm * 2, H - seatH, 0.22, c);
      for (const e of [-1, 1]) P('fabric', 'rbox', e * (W / 2 - arm / 2), 0.33, 0, arm, 0.6, D, c);
      P('fabric', 'rbox', 0, seatH - 0.03, 0.08, W - arm * 2 - 0.02, 0.12, D - 0.3, c, true);
      legs(W - 0.1, D - 0.1, 0.08, 0x2a1d14, 0.04, 'wood');
      if (rnd() < 0.6) P('fabric', 'rbox', -W / 2 + arm + 0.22, seatH + 0.2, -D / 2 + 0.3, 0.36, 0.34, 0.12, pick([0xe9c46a, 0xf1faee, 0x264653, 0xe76f51]), true, -0.3);
      break;
    }
    case 'chair':
      chair(0, 0, 1, c);
      break;
    case 'chairRow': {
      P('brushed', 'box', 0, 0.3, 0, W, 0.05, 0.08, 0x9aa0a6);
      for (const e of [-1, 1]) P('brushed', 'box', e * (W / 2 - 0.15), 0.15, 0, 0.06, 0.3, D * 0.8, 0x9aa0a6, true);
      const n = Math.max(1, Math.floor(W / 0.55));
      const cw = W / n;
      for (let i = 0; i < n; i++) {
        const x = -W / 2 + (i + 0.5) * cw;
        P('gloss', 'rbox', x, 0.43, 0.05, cw - 0.06, 0.06, D * 0.75, c);
        P('gloss', 'rbox', x, 0.68, -D / 2 + 0.07, cw - 0.06, 0.45, 0.05, c);
      }
      break;
    }
    case 'table2':
    case 'table4':
    case 'diningSet': {
      const wood = p.look === 'diningSet';
      const tw = p.look === 'table2' ? Math.min(W, 0.75) : W - 0.3;
      const td = Math.min(0.85, D - 0.8);
      P(wood ? 'wood' : 'gloss', 'box', 0, H - 0.02, 0, tw, 0.04, td, c);
      if (wood) legs(tw, td, H - 0.04, c, 0.05, 'wood');
      else {
        P('chrome', 'cyl', 0, H / 2, 0, 0.08, H, 0.08, 0xcccccc, true);
        P('metal', 'cyl', 0, 0.02, 0, 0.45, 0.04, 0.45, 0x2a2a2a);
      }
      const seat = wood ? pick([0x6b4a32, 0x3a2e26, 0xd9cbb5]) : pick([0xb0121f, 0x2a2a2c, 0x1f6f78]);
      const xs = p.look === 'table2' ? [0] : [-tw / 4, tw / 4];
      for (const x of xs) for (const e of [-1, 1] as const) chair(x, e * (D / 2 - 0.22), e === 1 ? -1 : 1, seat, wood);
      if (!lite) {
        P('gloss', 'cyl', tw * 0.2, H + 0.05, 0.05, 0.06, 0.1, 0.06, 0xf1efe8);
        if (rnd() < 0.6) P('matte', 'box', -tw * 0.15, H + 0.01, -0.08, 0.26, 0.015, 0.32, 0xf6f5f0);
      }
      break;
    }
    case 'coffeeTable': {
      P('wood', 'box', 0, H - 0.025, 0, W, 0.05, D, c);
      legs(W, D, H - 0.05, c, 0.045, 'wood');
      P('matte', 'box', -W * 0.2, H + 0.012, 0, 0.3, 0.02, 0.22, pick(PACK), true);
      P('gloss', 'cyl', W * 0.25, H + 0.05, 0.05, 0.09, 0.1, 0.09, 0xf1efe8, true);
      break;
    }
    case 'workstation':
    case 'laptopDesk': {
      P('wood', 'box', 0, H - 0.015, 0, W, 0.03, D, c);
      for (const e of [-1, 1]) P('metal', 'box', e * (W / 2 - 0.04), (H - 0.03) / 2, 0, 0.04, H - 0.03, D - 0.06, 0x2c2e31);
      P('satin', 'box', W / 2 - 0.3, 0.32, -0.02, 0.4, 0.6, D - 0.1, 0xb9bcbf, true);
      if (p.look === 'workstation') {
        P('satin', 'box', 0, H + 0.12, -D / 2 + 0.2, 0.04, 0.22, 0.03, 0x2a2b2d, true);
        P('satin', 'box', 0, H + 0.4, -D / 2 + 0.22, 0.6, 0.36, 0.03, 0x16171a);
        P('screen', 'box', 0, H + 0.4, -D / 2 + 0.24, 0.56, 0.32, 0.005, 0x3a72c8);
        P('satin', 'box', 0, H + 0.012, D / 2 - 0.22, 0.44, 0.015, 0.14, 0x2a2a2c, true);
        // Chair pulled up at the front.
        P('metal', 'cyl', 0, 0.06, D / 2 + 0.05, 0.5, 0.03, 0.5, 0x222222, true);
        P('fabric', 'rbox', 0, 0.47, D / 2 + 0.05, 0.46, 0.08, 0.44, 0x1f2328);
        P('fabric', 'rbox', 0, 0.82, D / 2 + 0.27, 0.44, 0.55, 0.07, 0x1f2328);
      } else {
        P('satin', 'box', 0, H + 0.01, 0.02, 0.34, 0.02, 0.24, 0x3a3d42);
        P('satin', 'box', 0, H + 0.13, -0.1, 0.34, 0.23, 0.01, 0x3a3d42, false, -0.25);
        P('screen', 'box', 0, H + 0.13, -0.094, 0.31, 0.2, 0.004, 0x5a8ad8, false, -0.25);
        P('metal', 'cyl', -W / 2 + 0.18, H + 0.2, -0.1, 0.03, 0.4, 0.03, 0x222222, true);
        P('emit', 'cone', -W / 2 + 0.18, H + 0.42, -0.1, 0.2, 0.14, 0.2, 0xfff0d0, true);
      }
      if (!lite && rnd() < 0.7) P('gloss', 'cyl', W / 2 - 0.2, H + 0.05, 0.1, 0.08, 0.1, 0.08, pick([0xffffff, 0x1d3557, 0xe63946]));
      break;
    }
    case 'reception': {
      B('satin', -W / 2, 0, -D / 2 + 0.2, W / 2, 0.75, D / 2, c);
      B('wood', -W / 2, 0.75, -D / 2 + 0.2, W / 2, 0.79, D / 2, 0x8a6a4a);
      B('satin', -W / 2, 0.79, D / 2 - 0.2, W / 2, H, D / 2, c); // raised front
      B('wood', -W / 2 - 0.02, H, D / 2 - 0.28, W / 2 + 0.02, H + 0.03, D / 2 + 0.03, 0x8a6a4a);
      P('satin', 'box', 0, H * 0.5, D / 2 + 0.01, W, 0.12, 0.01, 0x2a9d8f);
      for (let x = -W / 2 + 0.8; x < W / 2 - 0.4; x += 1.6) {
        P('satin', 'box', x, 1.05, -0.05, 0.5, 0.3, 0.03, 0x16171a);
        P('screen', 'box', x, 1.05, -0.07, 0.46, 0.26, 0.005, 0x3a72c8);
        chair(x, -D / 2 + 0.1, 1, 0x1f2328);
      }
      break;
    }
    case 'cabinet':
    case 'filing': {
      B('metal', -W / 2, 0, -D / 2, W / 2, H, D / 2, c);
      const n = p.look === 'filing' ? 4 : 2;
      for (let i = 0; i < n; i++) {
        const y = (i + 0.5) * (H / n);
        P('metal', 'box', 0, y, D / 2 + 0.006, W - 0.04, H / n - 0.025, 0.012, c, true);
        P('chrome', 'box', 0, y + H / n * 0.2, D / 2 + 0.02, 0.14, 0.02, 0.02, 0xbbbbbb, true);
      }
      if (!lite && rnd() < 0.5) P('matte', 'box', 0, H + 0.04, 0, W * 0.6, 0.08, D * 0.6, 0xf6f5f0);
      break;
    }
    case 'bookshelf': {
      B('wood', -W / 2, 0, -D / 2, W / 2, H, -D / 2 + 0.02, c);
      for (const e of [-1, 1]) P('wood', 'box', e * (W / 2 - 0.012), H / 2, 0, 0.025, H, D, c);
      const n = Math.max(3, Math.round(H / 0.38));
      for (let i = 0; i <= n; i++) {
        const y = (i * (H - 0.02)) / n;
        P('wood', 'box', 0, y + 0.01, 0, W - 0.05, 0.022, D, c);
        if (i < n) {
          const sh = (H - 0.02) / n - 0.05;
          if (lite) P('book', 'box', 0, y + 0.02 + sh * 0.4, 0.02, W - 0.1, sh * 0.8, D * 0.8, pick(BOOKS));
          else {
            let x = -W / 2 + 0.04;
            while (x < W / 2 - 0.1) {
              const bw = 0.08 + rnd() * 0.16;
              if (rnd() < 0.15) { x += bw; continue; }
              const bh = sh * (0.6 + 0.35 * rnd());
              P('book', 'box', x + bw / 2, y + 0.022 + bh / 2, 0.02, bw - 0.005, bh, D * (0.65 + 0.25 * rnd()), pick(BOOKS));
              x += bw;
            }
          }
        }
      }
      break;
    }
    case 'shelving': {
      for (const ex of [-1, 1]) for (const ez of [-1, 1]) P('metal', 'box', ex * (W / 2 - 0.02), H / 2, ez * (D / 2 - 0.02), 0.035, H, 0.035, 0x3a3d40, true);
      const n = Math.max(3, Math.round(H / 0.45));
      for (let i = 0; i < n; i++) {
        const y = 0.08 + (i * (H - 0.12)) / (n - 1);
        P('metal', 'box', 0, y, 0, W - 0.02, 0.025, D - 0.02, c);
        if (i < n - 1) shelfGoods(-W / 2 + 0.03, W / 2 - 0.03, y + 0.013, 0, D - 0.08, (H - 0.12) / (n - 1) - 0.08, [...PACK, 0xb08d5a, 0xb08d5a]);
      }
      if (lite) P('metal', 'box', 0, H / 2, -D / 2 + 0.01, W, H, 0.02, 0x3a3d40);
      break;
    }
    case 'wardrobe': {
      B('wood', -W / 2, 0, -D / 2, W / 2, H, D / 2 - 0.02, c);
      for (const e of [-1, 1]) {
        P('wood', 'box', e * W / 4, H / 2 + 0.03, D / 2 - 0.01, W / 2 - 0.01, H - 0.1, 0.02, c);
        P('chrome', 'box', e * 0.06, H * 0.52, D / 2 + 0.01, 0.02, 0.25, 0.02, 0xcccccc, true);
      }
      break;
    }
    case 'nightstand': {
      B('wood', -W / 2, 0.06, -D / 2, W / 2, H, D / 2, c);
      P('wood', 'box', 0, H * 0.7, D / 2 + 0.006, W - 0.04, H * 0.3, 0.012, c, true);
      legs(W, D, 0.06, c, 0.03, 'wood');
      P('gloss', 'cyl', 0, H + 0.12, -0.05, 0.12, 0.24, 0.12, 0xd8cfb8, true);
      P('emit', 'cyl', 0, H + 0.32, -0.05, 0.26, 0.18, 0.26, 0xfff0d0);
      break;
    }
    case 'bed': {
      P('wood', 'box', 0, 0.18, 0, W, 0.2, D, c);
      P('fabric', 'rbox', 0, 0.36, 0, W - 0.06, 0.2, D - 0.1, 0xf1efe9);
      P('fabric', 'rbox', 0, 0.48, 0.15, W + 0.04, 0.1, D - 0.5, pick([0xe7e2d6, 0xc9d6df, 0x6e7f8d]));
      P('fabric', 'rbox', 0, 0.75, -D / 2 + 0.05, W, 0.9, 0.1, 0x5c6670);
      for (const e of [-1, 1]) P('fabric', 'rbox', e * W * 0.24, 0.54, -D / 2 + 0.32, W * 0.42, 0.13, 0.34, 0xfaf8f2, true);
      break;
    }
    case 'hospitalBed': {
      P('metal', 'box', 0, 0.42, 0, W - 0.04, 0.08, D - 0.1, 0xc8ccd2);
      for (const ez of [-1, 1]) for (const ex of [-1, 1]) {
        P('metal', 'box', ex * (W / 2 - 0.08), 0.22, ez * (D / 2 - 0.12), 0.04, 0.36, 0.04, 0x9aa0a6, true);
        P('rubber', 'cyl', ex * (W / 2 - 0.08), 0.05, ez * (D / 2 - 0.12), 0.1, 0.1, 0.1, 0x222222, true);
      }
      P('fabric', 'rbox', 0, 0.55, 0.02, W - 0.1, 0.16, D - 0.2, 0xf1efe9);
      P('fabric', 'rbox', 0, 0.62, 0.2, W - 0.06, 0.06, D * 0.6, pick([0x9fd3c7, 0xc9d6df, 0xe7e2d6]));
      P('fabric', 'rbox', 0, 0.68, -D / 2 + 0.3, W * 0.6, 0.12, 0.32, 0xfaf8f2, true);
      P('metal', 'box', 0, 0.75, -D / 2 + 0.03, W, 0.75, 0.04, 0xd9dde3); // head end
      P('metal', 'box', 0, 0.62, D / 2 - 0.03, W, 0.45, 0.04, 0xd9dde3); // foot end
      for (const e of [-1, 1]) P('chrome', 'box', e * (W / 2 - 0.02), 0.72, -D * 0.15, 0.02, 0.18, D * 0.45, 0xcccccc, true);
      break;
    }
    case 'curtain': {
      P('chrome', 'box', 0, H - 0.02, 0, W, 0.03, 0.04, 0xcccccc);
      const n = lite ? 1 : 5;
      for (let i = 0; i < n; i++) {
        const fw = W / n;
        P('fabric', 'box', -W / 2 + (i + 0.5) * fw, H / 2 + 0.15, (i % 2) * 0.04, fw + 0.02, H - 0.35, 0.02, c);
      }
      break;
    }
    case 'ivStand': {
      P('metal', 'cyl', 0, 0.04, 0, 0.4, 0.04, 0.4, 0x6b7280);
      P('chrome', 'cyl', 0, H / 2, 0, 0.025, H, 0.025, 0xcccccc);
      P('chrome', 'box', 0, H - 0.05, 0, 0.3, 0.02, 0.02, 0xcccccc, true);
      P('gloss', 'box', 0.1, H - 0.22, 0, 0.1, 0.2, 0.04, 0xe8f4f8, true);
      break;
    }
    case 'wheelchair': {
      P('fabric', 'box', 0, 0.5, 0.05, W - 0.15, 0.06, 0.45, c);
      P('fabric', 'box', 0, 0.75, -0.2, W - 0.15, 0.45, 0.04, c);
      for (const e of [-1, 1]) {
        P('rubber', 'cyl', e * (W / 2 - 0.02), 0.3, -0.05, 0.6, 0.03, 0.6, 0x1a1a1a, false, 0, Math.PI / 2);
        P('rubber', 'cyl', e * (W / 2 - 0.12), 0.08, 0.35, 0.16, 0.04, 0.16, 0x1a1a1a, true, 0, Math.PI / 2);
        P('chrome', 'box', e * (W / 2 - 0.1), 0.62, 0.05, 0.03, 0.03, 0.4, 0xcccccc, true);
      }
      break;
    }
    case 'trolley': {
      for (const y of [0.25, 0.85]) P('brushed', 'box', 0, y, 0, W, 0.03, D, c);
      legs(W, D, 0.85, 0xc0c4c8, 0.025);
      if (!lite) for (let i = 0; i < 3; i++) P('gloss', 'box', -W / 4 + i * W / 4, 0.92, 0, 0.12, 0.1, 0.18, pick([0xf2f2f0, 0x9fd3c7, 0xe8f4f8]));
      break;
    }
    case 'kitchen': {
      B('satin', -W / 2, 0, -D / 2, W / 2, 0.1, D / 2 - 0.06, 0x2a2a2a);
      B('satin', -W / 2, 0.1, -D / 2, W / 2, H - 0.04, D / 2, c);
      const n = Math.max(1, Math.round(W / 0.6));
      for (let i = 0; i < n; i++) P('chrome', 'box', -W / 2 + (i + 0.5) * (W / n), H - 0.16, D / 2 + 0.015, 0.2, 0.015, 0.015, 0xcccccc, true);
      B('gloss', -W / 2, H - 0.04, -D / 2, W / 2, H, D / 2 + 0.02, 0x2b2b2d);
      P('brushed', 'box', -W * 0.2, H + 0.003, 0, 0.5, 0.006, D * 0.6, 0xc0c4c8);
      P('gloss', 'box', W * 0.22, H + 0.006, 0, 0.6, 0.012, D * 0.8, 0x111214);
      P('chrome', 'cyl', -W * 0.2, H + 0.15, -D / 2 + 0.08, 0.03, 0.3, 0.03, 0xcccccc, true);
      break;
    }
    case 'wallCab': {
      B('satin', -W / 2, Y, -D / 2, W / 2, Y + H, D / 2, c);
      const n = Math.max(1, Math.round(W / 0.6));
      for (let i = 0; i < n; i++) P('chrome', 'box', -W / 2 + (i + 0.5) * (W / n), Y + 0.08, D / 2 + 0.01, 0.015, 0.12, 0.015, 0xcccccc, true);
      P('emit', 'box', 0, Y - 0.006, 0, W - 0.1, 0.008, 0.04, 0xfff0d0);
      break;
    }
    case 'fridge': {
      B('gloss', -W / 2, 0, -D / 2, W / 2, H, D / 2, c);
      if (p.glow > 0) {
        // A lit glass front (bait / drinks) or a chest freezer's glass lid.
        if (H > 1.2) P('emit', 'box', 0, H * 0.52, D / 2 + 0.005, W - 0.12, H * 0.82, 0.01, 0xdff7ff);
        else P('emit', 'box', 0, H + 0.005, 0, W - 0.1, 0.01, D - 0.1, 0xdff7ff);
      } else {
        P('satin', 'box', 0, H * 0.62, D / 2 + 0.004, W, 0.012, 0.01, 0x333333, true);
        P('chrome', 'box', W / 2 - 0.08, H * 0.78, D / 2 + 0.03, 0.03, 0.35, 0.03, 0xcccccc, true);
        P('chrome', 'box', W / 2 - 0.08, H * 0.4, D / 2 + 0.03, 0.03, 0.3, 0.03, 0xcccccc, true);
      }
      break;
    }
    case 'tv': {
      B('wood', -W / 2, 0, -D / 2, W / 2, 0.55, D / 2, 0x3a2e26);
      P('satin', 'box', 0, 0.57, -0.05, 0.3, 0.02, 0.18, 0x111111, true);
      const sh = H - 0.62;
      P('satin', 'box', 0, 0.6 + sh / 2, -0.05, W, sh, 0.05, 0x0c0c0d);
      P('tv', 'box', 0, 0.6 + sh / 2, -0.02, W - 0.05, sh - 0.05, 0.005, 0xffffff);
      break;
    }
    case 'screen': {
      P('satin', 'box', 0, Y + H / 2, -D / 2 + D * 0.4, W, H, D * 0.8, 0x111214);
      P('screen', 'box', 0, Y + H / 2, D / 2 - 0.005, W - 0.06, H - 0.06, 0.005, pick([0x3a72c8, 0x2a9d8f, 0x5a8ad8, 0x8a5ad8]));
      break;
    }
    case 'departures': {
      // Hung on two rods from the ceiling; rows of times on a dark board.
      for (const e of [-1, 1]) P('metal', 'cyl', e * W * 0.35, (Y + H + 4.2) / 2, 0, 0.03, 4.2 - Y - H, 0.03, 0x444444, true);
      P('satin', 'box', 0, Y + H / 2, 0, W, H, D, 0x111214);
      for (const s of [-1, 1]) {
        P('screen', 'box', 0, Y + H / 2, s * (D / 2 + 0.003), W - 0.12, H - 0.12, 0.005, 0x1a2a44);
        const rows = lite ? 0 : 5;
        for (let i = 0; i < rows; i++) P('neon', 'box', 0, Y + H - 0.2 - i * ((H - 0.3) / rows), s * (D / 2 + 0.006), W - 0.4, 0.05, 0.004, i % 2 ? 0xffc94a : 0xf2f2f0);
      }
      break;
    }
    case 'board': {
      P('wood', 'box', 0, Y + H / 2, 0, W, H, D, 0x6b4a32);
      P('matte', 'box', 0, Y + H / 2, D / 2 + 0.003, W - 0.06, H - 0.06, 0.006, c);
      if (!lite) for (let i = 0; i < 6; i++) {
        const pw = 0.18 + rnd() * 0.1;
        P('matte', 'box', -W / 2 + 0.15 + rnd() * (W - 0.3), Y + 0.15 + rnd() * (H - 0.3), D / 2 + 0.008, pw, pw * 1.3, 0.004, pick([0xf6f5f0, 0xf2e6a0, 0xffffff, 0xd8e8f0]));
      }
      break;
    }
    case 'whiteboard': {
      P('brushed', 'box', 0, Y + H / 2, 0, W, H, D, 0xc0c4c8);
      P('gloss', 'box', 0, Y + H / 2, D / 2 + 0.003, W - 0.05, H - 0.05, 0.006, 0xf8f8f6);
      if (!lite) for (let i = 0; i < 5; i++) P('matte', 'box', -W / 2 + 0.3 + rnd() * (W - 0.6), Y + 0.25 + rnd() * (H - 0.4), D / 2 + 0.008, 0.2 + rnd() * 0.4, 0.02, 0.003, pick([0x1d3557, 0xc1121f, 0x2f6b3a]));
      P('brushed', 'box', 0, Y + 0.02, D / 2 + 0.04, W * 0.6, 0.03, 0.06, 0xc0c4c8, true);
      break;
    }
    case 'menu': {
      P('satin', 'box', 0, Y + H / 2, 0, W, H, D, c);
      P('emit', 'box', 0, Y + H / 2, D / 2 + 0.003, W - 0.06, H - 0.06, 0.004, 0xfff2d6);
      if (!lite) for (let i = 0; i < 4; i++) P('satin', 'box', -W * 0.08, Y + H - 0.15 - i * 0.12, D / 2 + 0.006, W * 0.6, 0.03, 0.003, 0x3a2a24);
      if (!lite) for (let i = 0; i < 4; i++) P('satin', 'box', W * 0.38, Y + H - 0.15 - i * 0.12, D / 2 + 0.006, W * 0.12, 0.03, 0.003, 0xb0121f);
      break;
    }
    case 'picture': {
      P('satin', 'box', 0, Y + H / 2, 0, W, H, D, 0x2a2420);
      P('matte', 'box', 0, Y + H / 2, D / 2 + 0.002, W - 0.06, H - 0.06, 0.004, 0xf3f0e8);
      // (the print's thickness carries its style to Ultra's art shader: 4 mm the old abstract, 5 + v mm style v + 1)
      P('art', 'box', 0, Y + H / 2, D / 2 + 0.005, W - 0.14, H - 0.14, p.variant === undefined ? 0.004 : 0.005 + 0.001 * p.variant, c);
      break;
    }
    case 'mirror': {
      P('satin', 'box', 0, Y + H / 2, 0, W, H, D, 0x2a2420);
      P('chrome', 'box', 0, Y + H / 2, D / 2 + 0.003, W - 0.06, H - 0.06, 0.005, 0xd8dde2);
      break;
    }
    case 'sign': {
      P('satin', 'box', 0, Y + H / 2, 0, W, H, D, 0x1a1a1e);
      P('neon', 'box', 0, Y + H / 2, D / 2 + 0.003, W - 0.05, H - 0.05, 0.004, c);
      P('emit', 'box', 0, Y + H / 2, D / 2 + 0.006, W * 0.6, H * 0.3, 0.004, 0xffffff);
      if (Y > 2.5) for (const e of [-1, 1]) P('metal', 'cyl', e * W * 0.4, (Y + H + 4.2) / 2, 0, 0.02, Math.max(0.02, 4.2 - Y - H), 0.02, 0x444444, true);
      break;
    }
    case 'stretch': {
      P('fabric', 'box', 0, Y + H / 2, 0, W, H, 0.02, c);
      P('fabric', 'box', 0, Y + H * 0.3, 0.012, W, H * 0.15, 0.005, 0xf2f2f0);
      break;
    }
    case 'clock': {
      P('satin', 'cyl', 0, Y + H / 2, 0, W, 0.04, H, 0x222222, false, Math.PI / 2);
      P('matte', 'cyl', 0, Y + H / 2, 0.022, W * 0.88, 0.01, H * 0.88, 0xf4f2ea, false, Math.PI / 2);
      P('matte', 'box', 0, Y + H / 2 + H * 0.12, 0.03, 0.012, H * 0.28, 0.004, 0x111111, true);
      P('matte', 'box', W * 0.14, Y + H / 2, 0.03, W * 0.32, 0.01, 0.004, 0x111111, true);
      break;
    }
    case 'sconce':
      P('brushed', 'box', 0, Y + H / 2, -D / 2 + 0.02, W * 0.3, H * 0.5, 0.04, 0xc0c4c8);
      P('emit', 'cyl', 0, Y + H / 2, 0, W, H, D * 0.8, 0xfff0d0);
      break;
    case 'rug':
      // (the thickness carries the pattern to Ultra's rug shader: 12 mm the old medallion, 13 + v mm style v + 1)
      P('rug', 'box', 0, 0.035, 0, W, p.variant === undefined ? 0.012 : 0.013 + 0.001 * p.variant, D, c);
      break;
    case 'toilet': {
      // Pan, seat and lid, the cistern against the wall.
      P('gloss', 'box', 0, 0.2, 0.08, W * 0.85, 0.4, D * 0.55, c);
      P('gloss', 'rbox', 0, 0.41, 0.1, W, 0.04, D * 0.62, 0xf8f8f6);
      P('gloss', 'box', 0, 0.62, -D / 2 + 0.1, W, 0.38, 0.18, c);
      P('chrome', 'box', 0, 0.83, -D / 2 + 0.1, 0.06, 0.02, 0.04, 0xcccccc, true);
      break;
    }
    case 'basin': {
      if (H > 0.75 && W >= 0.55) {
        // A vanity unit with the basin on top.
        B('satin', -W / 2, 0.08, -D / 2, W / 2, H - 0.06, D / 2, pick([0xf2efe8, 0x8a6b4a, 0x5a6b7a, 0xdedede]));
        B('gloss', -W / 2 - 0.01, H - 0.06, -D / 2, W / 2 + 0.01, H, D / 2 + 0.01, 0xf6f6f4);
      } else {
        P('gloss', 'box', 0, H * 0.5, -D / 2 + 0.06, 0.12, H, 0.12, c); // pedestal
        B('gloss', -W / 2, H - 0.16, -D / 2, W / 2, H, D / 2, c);
      }
      P('matte', 'box', 0, H + 0.002, 0.03, W * 0.7, 0.004, D * 0.55, 0xd8dde2);
      P('chrome', 'cyl', 0, H + 0.1, -D / 2 + 0.06, 0.03, 0.2, 0.03, 0xcccccc, true);
      P('chrome', 'box', 0, H + 0.19, -D / 2 + 0.12, 0.03, 0.02, 0.12, 0xcccccc, true);
      break;
    }
    case 'bathtub': {
      B('gloss', -W / 2, 0, -D / 2, W / 2, H, D / 2, c);
      P('gloss', 'rbox', 0, H - 0.03, 0, W - 0.12, 0.06, D - 0.12, 0xf8f8f6);
      P('matte', 'box', 0, H - 0.05, 0, W - 0.2, 0.02, D - 0.2, 0xdfe7ea);
      P('chrome', 'cyl', -W / 2 + 0.12, H + 0.12, 0, 0.03, 0.24, 0.03, 0xcccccc, true);
      if (!lite) P('fabric', 'box', 0, 1.2, D / 2 + 0.02, W, 1.6, 0.01, pick([0xe8f0f4, 0xf1efe9, 0x9fc5d4, 0xd8cfc0]));
      break;
    }
    case 'shower': {
      B('gloss', -W / 2, 0, -D / 2, W / 2, 0.08, D / 2, 0xf6f6f4);
      for (const e of [-1, 1]) P('glass', 'box', e * (W / 2 - 0.005), 1.0, 0, 0.01, 1.9, D, 0xffffff);
      P('glass', 'box', -W * 0.15, 1.0, D / 2 - 0.005, W * 0.7, 1.9, 0.01, 0xffffff);
      for (const e of [-1, 1]) P('chrome', 'box', e * (W / 2 - 0.005), 1.0, D / 2 - 0.01, 0.025, 1.92, 0.025, 0xcccccc, true);
      P('chrome', 'cyl', 0, H - 0.15, -D / 2 + 0.12, 0.2, 0.02, 0.2, 0xcccccc);
      P('chrome', 'box', 0, H - 0.35, -D / 2 + 0.03, 0.03, 0.5, 0.03, 0xcccccc, true);
      break;
    }
    case 'towelRail': {
      P('chrome', 'box', 0, Y + H * 0.8, 0, W, 0.025, 0.025, c);
      for (const e of [-1, 1]) P('chrome', 'box', e * (W / 2 - 0.02), Y + H * 0.8, -D / 4, 0.02, 0.02, D / 2, c, true);
      P('fabric', 'box', -W * 0.1, Y + H * 0.55, 0.02, W * 0.6, H * 0.5, 0.03, pick([0xf1faee, 0x8ecae6, 0xe5989b, 0xd8cfc0, 0x2a9d8f]));
      break;
    }
    case 'stairs': {
      // A straight flight up along the wall (x along the flight), a handrail on the open side (+z).
      const n = Math.max(6, Math.round(H / 0.18));
      const run = W / n;
      for (let i = 0; i < n; i++) {
        const sh = (i + 1) * (H / n);
        P('satin', 'box', -W / 2 + (i + 0.5) * run, sh / 2, 0, run + 0.002, sh, D, c);
        P('wood', 'box', -W / 2 + (i + 0.5) * run, sh + 0.01, 0, run, 0.02, D + 0.02, 0x6b4a32, true);
      }
      const rz = D / 2 - 0.03;
      P('wood', 'box', 0, H / 2 + 0.9, rz, Math.hypot(W, H), 0.05, 0.05, 0x4a3020, false, 0, Math.atan2(H, W));
      if (!lite) for (let i = 1; i < n; i += 2) P('metal', 'box', -W / 2 + (i + 0.5) * run, (i + 0.5) * (H / n) + 0.45, rz, 0.02, 0.9, 0.02, 0x333333);
      break;
    }
    case 'lift': {
      // Brushed steel doors in a frame, call buttons, a floor indicator.
      P('brushed', 'box', 0, H / 2, 0, W + 0.2, H + 0.1, D, 0x8e959c);
      for (const e of [-1, 1]) P('brushed', 'box', e * W / 4, H / 2, D / 2 + 0.005, W / 2 - 0.01, H - 0.05, 0.01, c);
      P('satin', 'box', W / 2 + 0.22, 1.1, D / 2 - 0.02, 0.1, 0.22, 0.03, 0x2a2b2d);
      P('neon', 'cyl', W / 2 + 0.22, 1.15, D / 2, 0.035, 0.01, 0.035, 0xffb000, true, Math.PI / 2);
      P('screen', 'box', 0, H + 0.2, D / 2, 0.3, 0.1, 0.01, 0x1a2a44);
      break;
    }
    case 'mailboxes': {
      B('metal', -W / 2, Y, -D / 2, W / 2, Y + H, D / 2, c);
      const cols = Math.max(2, Math.round(W / 0.3));
      const rows = Math.max(2, Math.round(H / 0.22));
      if (!lite) for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        const x = -W / 2 + (i + 0.5) * (W / cols);
        const y = Y + (j + 0.5) * (H / rows);
        P('brushed', 'box', x, y, D / 2 + 0.005, W / cols - 0.02, H / rows - 0.02, 0.01, 0xb8bcc0);
        P('matte', 'box', x, y + 0.05, D / 2 + 0.012, W / cols * 0.5, 0.012, 0.004, 0x1a1a1a);
      }
      break;
    }
    case 'column':
      P('satin', 'box', 0, H / 2, 0, W, H, D, c);
      P('satin', 'box', 0, 0.06, 0, W + 0.04, 0.12, D + 0.04, 0x3a3d42, true);
      break;
    case 'wallShelf': {
      P('wood', 'box', 0, Y + 0.02, 0, W, 0.03, D, c);
      if (!lite) for (let i = 0; i < 4; i++) {
        const bh = 0.12 + rnd() * 0.12;
        P(rnd() < 0.5 ? 'gloss' : 'book', 'box', -W / 2 + 0.12 + i * (W - 0.24) / 3, Y + 0.035 + bh / 2, 0, 0.08 + rnd() * 0.06, bh, D * 0.6, pick([0xe9e6df, 0x2b2b2d, 0xb5643c, 0x7d8b7a, ...BOOKS]));
      }
      break;
    }
    case 'plaque':
      P('brushed', 'box', 0, Y + H / 2, 0, W, H, D, c);
      if (!lite) for (let i = 0; i < 3; i++) P('matte', 'box', 0, Y + H * (0.75 - i * 0.25), D / 2 + 0.002, W * (0.8 - i * 0.15), 0.02, 0.003, 0x2a2420);
      break;
    case 'shoeRack': {
      for (const y of [0.05, 0.25]) P('wood', 'box', 0, y, 0, W, 0.025, D, c);
      for (const e of [-1, 1]) P('wood', 'box', e * (W / 2 - 0.015), H / 2, 0, 0.03, H, D, c);
      if (!lite) for (let i = 0; i < 3; i++) for (const y of [0.07, 0.27]) {
        if (rnd() < 0.3) continue;
        P('leather', 'rbox', -W / 2 + 0.15 + i * (W - 0.3) / 2, y + 0.05, 0.02, 0.1, 0.09, 0.26, pick([0x2a1d14, 0x1a1a1a, 0x8a1c22, 0xe8e2d0, 0x3a6ea5]));
      }
      break;
    }
    case 'dresser': {
      B('wood', -W / 2, 0.08, -D / 2, W / 2, H, D / 2 - 0.02, c);
      for (let i = 0; i < 3; i++) {
        const y = 0.14 + i * ((H - 0.14) / 3);
        P('wood', 'box', 0, y + (H - 0.14) / 6, D / 2 - 0.01, W - 0.04, (H - 0.14) / 3 - 0.02, 0.02, c);
        P('chrome', 'box', 0, y + (H - 0.14) / 6, D / 2 + 0.01, 0.16, 0.02, 0.02, 0xc8b070, true);
      }
      legs(W - 0.04, D - 0.04, 0.08, c, 0.04, 'wood');
      if (!lite) P('gloss', 'cyl', W * 0.3, H + 0.08, 0, 0.12, 0.16, 0.12, pick([0xe9e6df, 0x2b2b2d, 0xb5643c]));
      break;
    }
    case 'console':
    case 'sideTable': {
      P('wood', 'box', 0, H - 0.02, 0, W, 0.04, D, c);
      legs(W, D, H - 0.04, c, 0.035, 'wood');
      if (!lite) {
        if (p.look === 'sideTable') P('emit', 'cone', W * 0.3, H + 0.3, 0, 0.3, 0.26, 0.3, 0xfff0d0);
        if (p.look === 'sideTable') P('gloss', 'cyl', W * 0.3, H + 0.08, 0, 0.1, 0.16, 0.1, 0x2b2b2d);
        P('gloss', 'cyl', -W * 0.25, H + 0.1, 0, 0.12, 0.2, 0.12, pick([0xe9e6df, 0xb5643c, 0x7d8b7a]));
        P('book', 'box', 0, H + 0.03, 0.02, 0.22, 0.03, 0.16, pick(BOOKS));
      }
      break;
    }
    case 'radiator': {
      const n = Math.max(3, Math.round(W / 0.08));
      if (lite) P('satin', 'box', 0, Y + H / 2, 0, W, H, D, c);
      else for (let i = 0; i < n; i++) P('satin', 'box', -W / 2 + (i + 0.5) * (W / n), Y + H / 2, 0, W / n - 0.015, H, D, c);
      P('chrome', 'cyl', -W / 2 - 0.04, Y + 0.05, 0, 0.04, 0.1, 0.04, 0xcccccc, true);
      break;
    }
    case 'single': {
      P('wood', 'box', 0, 0.18, 0, W, 0.2, D, c);
      P('fabric', 'rbox', 0, 0.36, 0, W - 0.04, 0.18, D - 0.08, 0xf1efe9);
      P('fabric', 'rbox', 0, 0.46, 0.15, W + 0.02, 0.08, D - 0.5, pick([0x8ecae6, 0xe76f51, 0x2a9d8f, 0xe9c46a]));
      P('wood', 'box', 0, 0.5, -D / 2 + 0.03, W, 0.65, 0.05, c);
      P('fabric', 'rbox', 0, 0.52, -D / 2 + 0.3, W * 0.7, 0.12, 0.32, 0xfaf8f2, true);
      break;
    }
    case 'deskLamp':
      P('metal', 'cyl', 0, 0.015, 0, 0.14, 0.03, 0.14, 0x222222);
      P('metal', 'box', 0, 0.2, 0, 0.02, 0.36, 0.02, 0x222222, false, 0.3);
      P('emit', 'cone', 0, 0.38, 0.06, 0.14, 0.1, 0.14, 0xfff0d0);
      break;
    case 'decal':
      P('matte', 'box', 0, 0.03, 0, W, 0.008, D, c);
      if (W > 6 && D > 6) {
        // A court: lines and a centre circle.
        for (const e of [-1, 1]) P('matte', 'box', e * (W / 2 - 0.05), 0.036, 0, 0.08, 0.004, D, 0xf2f2f0);
        for (const e of [-1, 1]) P('matte', 'box', 0, 0.036, e * (D / 2 - 0.05), W, 0.004, 0.08, 0xf2f2f0);
        P('matte', 'box', 0, 0.036, 0, 0.08, 0.004, D, 0xf2f2f0);
        P('matte', 'cyl', 0, 0.037, 0, 3.6, 0.004, 3.6, 0x9a5a2a);
        for (const e of [-1, 1]) P('matte', 'box', e * (W / 2 - 2.9), 0.037, 0, 5.8, 0.004, 4.9, 0x9a5a2a);
      }
      break;
    case 'floorLamp':
      P('metal', 'cyl', 0, 0.015, 0, 0.26, 0.03, 0.26, 0x222222);
      P('metal', 'cyl', 0, H / 2, 0, 0.025, H - 0.25, 0.025, 0x222222);
      P('emit', 'cone', 0, H - 0.15, 0, 0.42, 0.32, 0.42, 0xfff0d0);
      break;
    case 'bin':
      P('satin', 'cyl', 0, H / 2, 0, W, H, D, c);
      P('matte', 'cyl', 0, H - 0.01, 0, W * 0.9, 0.02, D * 0.9, 0x111111, true);
      break;
    case 'boxes': {
      if (H < 0.3) {
        // Shoes by the door.
        for (let i = 0; i < 3; i++) P('leather', 'rbox', -W / 2 + 0.12 + i * 0.2, 0.05, 0, 0.1, 0.1, 0.28, pick([0x2a2a2a, 0x6b4a32, 0xe8e8e6]));
        break;
      }
      const n = H > 1 ? 3 : 2;
      let y = 0;
      for (let i = 0; i < n; i++) {
        const bh = H / n;
        const s = 1 - i * 0.12;
        P('matte', 'box', (rnd() - 0.5) * 0.06, y + bh / 2, (rnd() - 0.5) * 0.06, W * s, bh - 0.01, D * s, i ? pick([0xb08d5a, 0xa47c48, 0xc4a070, c]) : c);
        y += bh;
      }
      break;
    }
    case 'printer': {
      B('satin', -W / 2, 0, -D / 2, W / 2, H * 0.65, D / 2, 0x6b7280);
      B('satin', -W / 2, H * 0.65, -D / 2, W / 2, H, D / 2, c);
      P('screen', 'box', W * 0.3, H + 0.01, D / 2 - 0.1, 0.16, 0.01, 0.1, 0x7dff9a, true);
      P('matte', 'box', -W * 0.1, H + 0.02, 0, W * 0.5, 0.03, D * 0.6, 0xf6f5f0, true);
      break;
    }
    case 'cooler': {
      B('satin', -W / 2, 0, -D / 2, W / 2, H * 0.72, D / 2, c);
      P('gloss', 'cyl', 0, H * 0.72 + (H * 0.28) / 2, 0, W * 0.8, H * 0.28, W * 0.8, 0x8ecae6);
      P('satin', 'box', 0, H * 0.5, D / 2 + 0.01, 0.1, 0.05, 0.04, 0x1d6fb8, true);
      break;
    }
    case 'coatRack': {
      P('metal', 'cyl', 0, 0.02, 0, W * 0.8, 0.04, D * 0.8, 0x222222);
      P('wood', 'cyl', 0, H / 2, 0, 0.04, H, 0.04, c);
      for (let i = 0; i < 2; i++) P('fabric', 'rbox', (i - 0.5) * 0.16, H - 0.45, (i - 0.5) * 0.1, 0.32, 0.7, 0.16, pick(COATS));
      break;
    }
    case 'bench': {
      for (let i = 0; i < 3; i++) P('wood', 'box', 0, H - 0.02, -D / 2 + (i + 0.5) * (D / 3), W, 0.04, D / 3 - 0.02, c);
      for (const e of [-1, 1]) P('metal', 'box', e * (W / 2 - 0.15), (H - 0.04) / 2, 0, 0.05, H - 0.04, D - 0.06, 0x2a2a2c);
      break;
    }
    case 'stool': {
      P('chrome', 'cyl', 0, 0.015, 0, Math.min(W, 0.38), 0.03, Math.min(D, 0.38), 0xcccccc);
      if (W > 0.6) {
        // An ottoman.
        P('fabric', 'rbox', 0, H / 2, 0, W, H, D, c);
        break;
      }
      P('chrome', 'cyl', 0, H / 2, 0, 0.05, H, 0.05, 0xcccccc);
      P('chrome', 'cyl', 0, 0.25, 0, 0.3, 0.02, 0.3, 0xcccccc, true);
      P('leather', 'cyl', 0, H - 0.04, 0, 0.36, 0.08, 0.36, c);
      break;
    }
    case 'highTable': {
      P('metal', 'cyl', 0, 0.02, 0, 0.5, 0.04, 0.5, 0x222222);
      P('chrome', 'cyl', 0, H / 2, 0, 0.07, H, 0.07, 0xcccccc);
      P('gloss', 'cyl', 0, H - 0.02, 0, W, 0.04, D, c);
      if (!lite) P('glass', 'cyl', 0.1, H + 0.08, 0, 0.07, 0.14, 0.07, 0xffffff);
      break;
    }
    case 'speaker': {
      B('satin', -W / 2, 0, -D / 2, W / 2, H, D / 2, c);
      for (const [y, s] of [[H * 0.72, 0.38], [H * 0.35, 0.5]] as const) {
        P('matte', 'cyl', 0, y, D / 2 + 0.01, s, 0.02, s, 0x222226, false, Math.PI / 2);
        P('rubber', 'cyl', 0, y, D / 2 + 0.02, s * 0.35, 0.02, s * 0.35, 0x0a0a0a, true, Math.PI / 2);
      }
      break;
    }
    case 'poolTable': {
      B('wood', -W / 2, 0.7, -D / 2, W / 2, H, D / 2, 0x4a2e1c);
      P('fabric', 'box', 0, H + 0.005, 0, W - 0.2, 0.01, D - 0.2, 0x1f6b3a);
      legs(W - 0.2, D - 0.3, 0.7, 0x3a2416, 0.1, 'wood');
      break;
    }
    case 'booth': {
      const seat = c;
      P('metal', 'cyl', 0, 0.02, 0, 0.4, 0.04, 0.4, 0x2a2a2a);
      P('chrome', 'cyl', 0, 0.38, 0, 0.08, 0.76, 0.08, 0xcccccc, true);
      P('gloss', 'box', 0, 0.76, 0, W - 0.1, 0.04, D * 0.5, 0xe9e2d2);
      for (const e of [-1, 1]) {
        const z = e * (D / 2 - 0.1);
        P('satin', 'box', 0, 0.2, z, W, 0.4, 0.2, 0x3a2a24);
        P('leather', 'rbox', 0, 0.44, z, W, 0.1, 0.2, seat);
        P('leather', 'rbox', 0, (H + 0.48) / 2, z + e * 0.06, W, H - 0.48, 0.08, seat);
      }
      break;
    }
    case 'grill': {
      // Steel cabinets, a griddle, a fryer, a range; splashback tiles and a shelf of plates above.
      B('brushed', -W / 2, 0, -D / 2, W / 2, H - 0.05, D / 2, c);
      B('satin', -W / 2, H - 0.05, -D / 2, W / 2, H, D / 2, 0x3a3d42);
      P('matte', 'box', -W * 0.25, H + 0.01, 0, Math.min(1.2, W * 0.3), 0.02, D * 0.8, 0x1a1a1a);
      P('brushed', 'box', W * 0.05, H + 0.01, 0, 0.5, 0.02, D * 0.7, 0x8a8f94);
      for (const e of [-1, 1]) P('matte', 'cyl', W * 0.3 + e * 0.2, H + 0.01, 0, 0.22, 0.02, 0.22, 0x222222, true);
      if (!lite) {
        P('chrome', 'box', W * 0.05, H + 0.15, 0, 0.18, 0.12, 0.25, 0xcccccc);
        for (let x = -W / 2 + 0.4; x < W / 2 - 0.3; x += 0.6) P('gloss', 'cyl', x, 1.62, -D / 2 + 0.12, 0.22, 0.03, 0.22, 0xf4f2ea);
        P('brushed', 'box', 0, 1.6, -D / 2 + 0.12, W, 0.02, 0.24, 0xc0c4c8);
      }
      P('gloss', 'box', 0, 1.35, -D / 2 + 0.01, W, 0.75, 0.01, 0xe8ecea);
      break;
    }
    case 'hood': {
      B('brushed', -W / 2, Y + H * 0.3, -D / 2, W / 2, Y + H, D / 2, c);
      P('metal', 'box', 0, Y + H * 0.3 - 0.01, 0, W - 0.06, 0.02, D - 0.06, 0x6b7280);
      P('emit', 'box', 0, Y + H * 0.3 - 0.025, D / 2 - 0.12, W - 0.3, 0.01, 0.05, 0xfff0d0);
      break;
    }
    case 'backBar':
      B('wood', -W / 2, 0, -D / 2, W / 2, H, D / 2, c);
      break;
    case 'glassCase': {
      B('satin', -W / 2, 0, -D / 2, W / 2, 0.7, D / 2, c);
      P('matte', 'box', 0, 0.71, 0, W - 0.08, 0.02, D - 0.08, 0x2a2420);
      P('glass', 'box', 0, (0.72 + H) / 2, 0, W, H - 0.72, D, 0xffffff);
      P('chrome', 'box', 0, H, 0, W + 0.01, 0.02, D + 0.01, 0xcccccc, true);
      P('emit', 'box', 0, H - 0.03, 0, W - 0.1, 0.01, 0.04, 0xf0f4ff);
      if (!lite) for (let i = 0; i < 6; i++) P(rnd() < 0.5 ? 'chrome' : 'brushed', 'box', -W / 2 + 0.15 + i * ((W - 0.3) / 5), 0.75, (rnd() - 0.5) * D * 0.4, 0.14, 0.04, 0.1, pick([0xd4af37, 0xcccccc, 0x1b1b1f, 0xb87333]));
      break;
    }
    case 'iceBed': {
      B('brushed', -W / 2, 0, -D / 2, W / 2, H - 0.15, D / 2, 0xc0c4c8);
      P('matte', 'box', 0, H - 0.1, 0, W - 0.1, 0.1, D - 0.1, c, false, -0.15);
      if (!lite) for (let i = 0; i < 10; i++) P('gloss', 'sph', -W / 2 + 0.2 + (i % 5) * ((W - 0.4) / 4), H - 0.02 + Math.floor(i / 5) * 0.05, (Math.floor(i / 5) - 0.5) * 0.35, 0.4, 0.07, 0.12, pick([0x9aa8b4, 0xd88a6a, 0xb8c4cc, 0x6a7a88]));
      break;
    }
    case 'rail': {
      const top = Math.min(H, 1.5);
      for (const e of [-1, 1]) {
        P('chrome', 'cyl', e * (W / 2 - 0.03), top / 2, 0, 0.03, top, 0.03, c);
        P('chrome', 'box', e * (W / 2 - 0.03), 0.02, 0, 0.06, 0.03, 0.4, c, true);
      }
      P('chrome', 'cyl', 0, top, 0, 0.025, W, 0.025, c, false, 0, Math.PI / 2);
      const n = lite ? 2 : Math.max(3, Math.floor(W / 0.12));
      for (let i = 0; i < n; i++) {
        const x = -W / 2 + 0.12 + i * ((W - 0.24) / Math.max(1, n - 1));
        const len = 0.6 + rnd() * 0.35;
        P('fabric', 'box', x, top - 0.06 - len / 2, 0, lite ? (W - 0.3) / 2 : 0.05, len, 0.42, pick(COATS.concat([0xe63946, 0xf1faee, 0x2a9d8f, 0xe9c46a])));
      }
      break;
    }
    case 'mannequin': {
      P('chrome', 'cyl', 0, 0.015, 0, 0.32, 0.03, 0.32, 0xd0d0d0);
      P('chrome', 'cyl', 0, 0.45, 0, 0.025, 0.9, 0.025, 0xd0d0d0);
      P('gloss', 'sph', 0, H - 0.12, 0, 0.2, 0.24, 0.2, 0xf3efe8);
      P('fabric', 'cyl', 0, H - 0.52, 0, 0.32, 0.45, 0.2, c);
      break;
    }
    case 'changing': {
      // Two panels and a lintel, a curtain across the front.
      for (const e of [-1, 1]) P('satin', 'box', e * (W / 2 - 0.02), H / 2, 0, 0.04, H, D, 0xf3e9d2);
      P('satin', 'box', 0, H - 0.05, 0, W, 0.1, D, 0xf3e9d2);
      P('satin', 'box', 0, H / 2, -D / 2 + 0.02, W, H, 0.04, 0xf3e9d2);
      P('fabric', 'box', 0, H / 2 - 0.05, D / 2 - 0.03, W - 0.08, H - 0.3, 0.03, c);
      P('matte', 'box', 0, 0.45, -D / 2 + 0.25, W - 0.2, 0.05, 0.35, 0x6b4a32, true);
      break;
    }
    case 'rack': {
      const up = c;
      for (const ex of [-1, 1]) for (const ez of [-1, 1]) P('metal', 'box', ex * (W / 2 - 0.04), H / 2, ez * (D / 2 - 0.04), 0.08, H, 0.06, up);
      const levels = [0, H * 0.36, H * 0.7];
      for (let i = 0; i < 3; i++) {
        const y = levels[i];
        if (y > 0) for (const ez of [-1, 1]) P('metal', 'box', 0, y, ez * (D / 2 - 0.05), W - 0.1, 0.1, 0.05, 0xe8701a);
        const room = (i === 2 ? H : levels[i + 1]) - y - 0.2;
        if (room < 0.3 || rnd() < 0.15) continue;
        const lh = Math.min(room, 0.5 + rnd() * 0.6);
        P('wood', 'box', 0, y + 0.1, 0, W - 0.25, 0.12, Math.min(D - 0.15, 1.0), 0xb08d5a, true);
        if (rnd() < 0.6) P('matte', 'box', 0, y + 0.16 + lh / 2, 0, W - 0.3, lh, Math.min(D - 0.2, 0.95), pick([0xb08d5a, 0xa47c48, 0xc4a070]));
        else P('gloss', 'rbox', 0, y + 0.16 + lh / 2, 0, W - 0.3, lh, Math.min(D - 0.2, 0.95), pick([0xd7d9d6, 0x2b5d8a, 0x4a6b3a]));
      }
      break;
    }
    case 'pallets': {
      P('wood', 'box', 0, 0.07, 0, W, 0.14, D, 0xb08d5a);
      const load = H - 0.15;
      if (rnd() < 0.6) {
        const n = lite ? 1 : Math.max(1, Math.round(load / 0.35));
        for (let i = 0; i < n; i++) P('matte', 'box', 0, 0.15 + (i + 0.5) * (load / n), 0, W - 0.04, load / n - 0.01, D - 0.04, c);
      } else P('gloss', 'rbox', 0, 0.15 + load / 2, 0, W - 0.02, load, D - 0.02, pick([0xd7d9d6, 0x2b5d8a, 0x4a6b3a, 0xc9c2b2]));
      break;
    }
    case 'drums':
      for (const e of [-1, 1]) {
        P('gloss', 'cyl', e * W / 4, H / 2, 0, Math.min(W / 2, D) - 0.02, H, Math.min(W / 2, D) - 0.02, c);
        P('metal', 'cyl', e * W / 4, H * 0.66, 0, Math.min(W / 2, D), 0.03, Math.min(W / 2, D), 0x333333, true);
      }
      break;
    case 'tyres': {
      const n = Math.max(2, Math.round(H / 0.24));
      for (let i = 0; i < n; i++) P('rubber', 'cyl', (rnd() - 0.5) * 0.04, (i + 0.5) * (H / n), 0, Math.min(W, D), H / n - 0.01, Math.min(W, D), c);
      break;
    }
    case 'workbench': {
      B('wood', -W / 2, H - 0.06, -D / 2, W / 2, H, D / 2, 0x8a6a4a);
      legs(W, D, H - 0.06, 0x3a3d40, 0.06);
      P('metal', 'box', 0, 0.2, 0, W - 0.1, 0.03, D - 0.1, 0x5a5e62);
      P('matte', 'box', 0, H + 0.45, -D / 2 + 0.02, W, 0.8, 0.02, 0xc9a66b); // pegboard
      if (!lite) for (let i = 0; i < 7; i++) P('metal', 'box', -W / 2 + 0.2 + i * ((W - 0.4) / 6), H + 0.35 + rnd() * 0.3, -D / 2 + 0.05, 0.04, 0.2 + rnd() * 0.15, 0.03, pick([0xc1121f, 0x333333, 0xe0a400, 0x6b7280]));
      if (!lite) P('satin', 'box', W * 0.25, H + 0.08, 0.05, 0.4, 0.16, 0.22, 0xc1121f);
      break;
    }
    case 'forklift': {
      // Body and counterweight, the overhead guard, the mast and forks at the front.
      B('gloss', -W / 2, 0.2, -D / 2, W / 2, 1.1, D / 2 - 0.7, c);
      B('satin', -W / 2 + 0.05, 0.2, -D / 2, W / 2 - 0.05, 1.2, -D / 2 + 0.45, 0x3a3a3a);
      P('fabric', 'box', 0, 1.2, -0.2, 0.5, 0.15, 0.5, 0x222222);
      for (const ex of [-1, 1]) for (const ez of [-0.6, 0.2]) P('metal', 'box', ex * (W / 2 - 0.05), 1.6, ez, 0.05, 1.0, 0.05, 0x222222, true);
      P('metal', 'box', 0, 2.08, -0.2, W, 0.04, 0.9, 0x222222);
      for (const e of [-1, 1]) P('metal', 'box', e * 0.3, 1.0, D / 2 - 0.62, 0.08, 2.0, 0.08, 0x333333);
      for (const e of [-1, 1]) P('metal', 'box', e * 0.25, 0.08, D / 2 - 0.3, 0.1, 0.05, 0.6, 0x333333);
      for (const ex of [-1, 1]) for (const ez of [-0.7, 0.5]) P('rubber', 'cyl', ex * (W / 2 - 0.1), 0.25, ez, 0.5, 0.2, 0.5, 0x1a1a1a, false, 0, Math.PI / 2);
      break;
    }
    case 'lockers': {
      B('metal', -W / 2, 0.08, -D / 2, W / 2, H, D / 2 - 0.01, c);
      const n = Math.max(2, Math.round(W / 0.4));
      for (let i = 0; i < n; i++) {
        const x = -W / 2 + (i + 0.5) * (W / n);
        P('metal', 'box', x, (H + 0.08) / 2, D / 2, W / n - 0.012, H - 0.12, 0.012, c, true);
        P('chrome', 'box', x + W / n / 2 - 0.06, H * 0.55, D / 2 + 0.015, 0.02, 0.1, 0.02, 0xbbbbbb, true);
      }
      break;
    }
    case 'flag': {
      P('metal', 'cyl', 0, 0.04, 0, 0.35, 0.08, 0.35, 0x2a2a2a);
      P('chrome', 'cyl', 0, H / 2, 0, 0.035, H, 0.035, 0xd4af37);
      P('chrome', 'sph', 0, H + 0.04, 0, 0.08, 0.08, 0.08, 0xd4af37, true);
      P('fabric', 'box', 0.02, H - 0.65, 0.35, 0.02, 0.85, 0.65, c, false, 0, 0);
      P('fabric', 'box', 0.03, H - 0.65, 0.35, 0.02, 0.2, 0.62, 0xf2f2f0, true);
      break;
    }
    case 'judgeBench': {
      B('wood', -W / 2, 0, -D / 2 + 0.4, W / 2, H, D / 2, c); // the bench front
      B('wood', -W / 2 - 0.05, H, -D / 2 + 0.3, W / 2 + 0.05, H + 0.05, D / 2 + 0.05, 0x3a2416);
      for (let x = -W / 2 + 0.5; x < W / 2; x += 1.0) P('wood', 'box', x, H / 2, D / 2 + 0.01, 0.08, H - 0.2, 0.02, 0x3a2416, true);
      P('leather', 'rbox', 0, 1.1, -D / 2 + 0.2, 0.7, 2.0, 0.15, 0x3a1414); // the high chair back
      P('emit', 'cyl', -W * 0.3, H + 0.3, 0, 0.18, 0.12, 0.18, 0xfff0d0, true);
      P('book', 'box', W * 0.25, H + 0.06, 0, 0.3, 0.06, 0.22, 0x7a2e2e, true);
      break;
    }
    case 'witnessBox':
    case 'cell': {
      const cell = p.look === 'cell';
      if (cell) {
        // Bars on three sides, a bench inside.
        for (let x = -W / 2 + 0.05; x <= W / 2; x += 0.14) P('metal', 'cyl', x, H / 2, D / 2 - 0.03, 0.025, H, 0.025, c, x > -W / 2 + 0.1 && x < W / 2 - 0.1 && lite);
        for (const e of [-1, 1]) for (let z = -D / 2 + 0.1; z < D / 2; z += 0.14) P('metal', 'cyl', e * (W / 2 - 0.03), H / 2, z, 0.025, H, 0.025, c, true);
        for (const e of [-1, 1]) P('metal', 'box', e * (W / 2 - 0.03), H / 2, 0, 0.04, H, D, c, false);
        P('metal', 'box', 0, H - 0.03, 0, W, 0.06, D, c);
        P('metal', 'box', 0, H * 0.5, D / 2 - 0.03, W, 0.05, 0.05, c);
        P('metal', 'box', 0, 0.45, -D / 2 + 0.25, W - 0.2, 0.05, 0.45, 0x5a5e62);
      } else {
        for (const e of [-1, 1]) B('wood', e * W / 2 - (e > 0 ? 0.06 : 0), 0, -D / 2, e * W / 2 + (e < 0 ? 0.06 : 0), H, D / 2, c);
        B('wood', -W / 2, 0, D / 2 - 0.06, W / 2, H, D / 2, c);
        B('wood', -W / 2 - 0.03, H, -D / 2, W / 2 + 0.03, H + 0.04, D / 2 + 0.03, 0x3a2416);
        chair(0, -D / 2 + 0.35, 1, 0x3a1414, true);
      }
      break;
    }
    case 'lectern': {
      B('wood', -W / 2, 0, -D / 2, W / 2, H - 0.1, D / 2, c);
      P('wood', 'box', 0, H - 0.05, 0, W + 0.04, 0.04, D + 0.06, 0x3a2416, false, -0.25);
      break;
    }
    case 'railing': {
      P('wood', 'box', 0, H - 0.04, 0, W, 0.08, D, c);
      P('wood', 'box', 0, 0.06, 0, W, 0.12, D, c);
      for (let x = -W / 2 + 0.06; x <= W / 2; x += lite ? W / 3 : 0.16) P('wood', 'box', x, H / 2, 0, 0.05, H - 0.1, 0.05, c, false);
      break;
    }
    case 'kiosk': {
      B('satin', -W / 2, 0, -D / 2, W / 2, 1.1, D / 2, c);
      B('wood', -W / 2 - 0.05, 1.1, -D / 2 - 0.05, W / 2 + 0.05, 1.14, D / 2 + 0.1, 0x8a6a4a);
      for (const ex of [-1, 1]) P('metal', 'box', ex * (W / 2 - 0.04), (1.14 + H) / 2, -D / 2 + 0.04, 0.06, H - 1.14, 0.06, 0x3a3a3a);
      B('satin', -W / 2 - 0.1, H - 0.35, -D / 2 - 0.1, W / 2 + 0.1, H, D / 2 + 0.15, c);
      P('neon', 'box', 0, H - 0.18, D / 2 + 0.16, W * 0.8, 0.22, 0.01, 0xfff2d6);
      if (!lite) shelfGoods(-W / 2 + 0.1, W / 2 - 0.1, 1.14, 0.1, 0.3, 0.3, PACK);
      B('wood', -W / 2 + 0.05, 1.3, -D / 2 + 0.02, W / 2 - 0.05, 2.0, -D / 2 + 0.3, 0x6b4a32);
      if (!lite) shelfGoods(-W / 2 + 0.1, W / 2 - 0.1, 1.5, -D / 2 + 0.18, 0.25, 0.4, PACK);
      break;
    }
    case 'ticketMachine': {
      B('satin', -W / 2, 0, -D / 2, W / 2, H, D / 2, c);
      P('satin', 'box', 0, H * 0.68, D / 2 + 0.01, W - 0.12, H * 0.32, 0.02, 0x111214);
      P('screen', 'box', 0, H * 0.68, D / 2 + 0.022, W - 0.18, H * 0.26, 0.004, 0x5a8ad8);
      P('metal', 'box', 0, H * 0.4, D / 2 + 0.02, W * 0.4, 0.05, 0.04, 0x222222, true);
      P('emit', 'box', 0, H - 0.08, D / 2 + 0.01, W - 0.1, 0.08, 0.01, 0xf2f2f0);
      break;
    }
    case 'directory': {
      B('satin', -W / 2, 0, -D / 2, W / 2, H, D / 2, c);
      P('screen', 'box', 0, H * 0.58, D / 2 + 0.005, W - 0.12, H * 0.6, 0.005, 0x2a9d8f);
      P('screen', 'box', 0, H * 0.58, -D / 2 - 0.005, W - 0.12, H * 0.6, 0.005, 0x2a9d8f);
      break;
    }
    case 'hoop': {
      P('metal', 'box', 0, 0.3, -D / 2 + 0.35, W, 0.6, 0.7, 0x2a2a2c);
      P('metal', 'cyl', 0, H / 2, -D / 2 + 0.3, 0.14, H, 0.14, 0x2a2a2c);
      P('metal', 'box', 0, H - 0.25, 0, 0.12, 0.12, D, 0x2a2a2c);
      P('gloss', 'box', 0, H - 0.2, D / 2 - 0.02, 1.8, 1.05, 0.04, c);
      P('neon', 'box', 0, H - 0.3, D / 2, 0.6, 0.45, 0.005, 0xb0121f);
      P('metal', 'cyl', 0, H - 0.62, D / 2 + 0.25, 0.46, 0.02, 0.46, 0xe8701a);
      break;
    }
    case 'concession': {
      B('satin', -W / 2, 0, -D / 2, W / 2, H - 0.04, D / 2, c);
      B('gloss', -W / 2, H - 0.04, -D / 2, W / 2, H, D / 2 + 0.05, 0xe8e2d0);
      P('emit', 'box', 0, 2.5, -D / 2 - 0.4, W - 0.2, 0.8, 0.02, 0xfff2d6);
      P('neon', 'box', 0, 3.05, -D / 2 - 0.4, W - 0.2, 0.22, 0.02, c);
      if (!lite) for (let x = -W / 2 + 0.4; x < W / 2 - 0.3; x += 0.7) P('gloss', 'cyl', x, H + 0.1, 0, 0.12, 0.2, 0.12, pick([0xb0121f, 0xf2c12e, 0xf2f2f0]));
      break;
    }
    case 'shopfront': {
      // A lit shop window either side of a doorway, in a frame, with a sign band over it.
      const z = D / 2 - 0.04;
      B('satin', -W / 2, 0, -D / 2, W / 2, 0.4, D / 2 - 0.05, 0x2a2a2c);
      for (const e of [-1, 1]) {
        P('emit', 'box', e * (W / 4 + 0.35), 1.6, z, W / 2 - 1.1, 2.4, 0.01, 0xf6efe2);
        if (!lite) for (let i = 0; i < 3; i++) P('fabric', 'box', e * (W / 4 + 0.35) + (i - 1) * 0.7, 1.15, z - 0.12, 0.35, 1.1, 0.15, pick(COATS.concat([0xe63946, 0x2a9d8f, 0xe9c46a])));
      }
      P('matte', 'box', 0, 1.4, z - 0.02, 1.6, 2.8, 0.01, 0x1a1a1a);
      for (const x of [-W / 2 + 0.06, -0.86, 0.86, W / 2 - 0.06]) P('brushed', 'box', x, 1.6, z + 0.01, 0.1, 3.2, 0.08, 0x8a8f94);
      B('satin', -W / 2, 3.0, -D / 2, W / 2, H, D / 2, 0x1a1a1e);
      P('neon', 'box', 0, (3.0 + H) / 2, D / 2 + 0.004, W * 0.55, (H - 3.0) * 0.55, 0.004, c);
      break;
    }
    case 'rods': {
      P('wood', 'box', 0, 0.25, 0, W, 0.06, D, c);
      P('wood', 'box', 0, 1.6, -D / 2 + 0.03, W, 0.06, 0.06, c);
      const n = lite ? 3 : 9;
      for (let i = 0; i < n; i++) {
        const x = -W / 2 + 0.1 + i * ((W - 0.2) / (n - 1));
        P('metal', 'cyl', x, H / 2 + 0.2, 0, 0.018, H - 0.2, 0.018, pick([0x1a1a1a, 0x2b5d8a, 0x6b4a32, 0xb0121f]));
        P('chrome', 'cyl', x, 0.55, 0.04, 0.07, 0.07, 0.07, 0xcccccc, true);
      }
      break;
    }
    case 'guitars': {
      const n = Math.max(2, Math.floor(W / 0.55));
      for (let i = 0; i < n; i++) {
        const x = -W / 2 + 0.3 + i * ((W - 0.6) / Math.max(1, n - 1));
        const col = pick([0x8a3a1a, 0x1a1a1a, 0xc8873a, 0xb0121f, 0xe8e2d0]);
        P('gloss', 'sph', x, Y + 0.25, 0, 0.36, 0.48, 0.08, col);
        P('wood', 'box', x, Y + 0.8, 0, 0.06, 0.7, 0.03, 0x3a2416);
        P('wood', 'box', x, Y + 1.2, 0, 0.09, 0.14, 0.03, 0x1a1a1a, true);
      }
      break;
    }
    case 'ballot': {
      for (let i = 0; i < 3; i++) {
        const x = -W / 2 + (i + 0.5) * (W / 3);
        for (const e of [-1, 1]) P('satin', 'box', x + e * (W / 6 - 0.02), H / 2 + 0.2, 0, 0.03, H - 0.4, D, 0xe8e2d0);
        P('wood', 'box', x, 0.95, -0.05, W / 3 - 0.06, 0.03, D - 0.1, c);
        legs(W / 3 - 0.1, D - 0.1, 0.95, 0x3a3a3a, 0.025, 'metal', x);
      }
      break;
    }
    case 'ropePosts': {
      const n = Math.max(2, Math.round(W / 1.2) + 1);
      for (let i = 0; i < n; i++) {
        const x = -W / 2 + 0.1 + i * ((W - 0.2) / (n - 1));
        P('chrome', 'cyl', x, 0.02, 0, 0.28, 0.04, 0.28, c);
        P('chrome', 'cyl', x, H / 2, 0, 0.05, H, 0.05, c);
      }
      P('fabric', 'cyl', 0, H - 0.1, 0, 0.04, W - 0.2, 0.04, 0x8a1c22, true, 0, Math.PI / 2);
      break;
    }
    case 'sanitizer':
      P('satin', 'box', 0, Y + H / 2, 0, W, H, D, c);
      P('gloss', 'box', 0, Y + H * 0.35, D / 2 + 0.005, W * 0.6, H * 0.4, 0.01, 0x8ecae6, true);
      break;
    case 'extinguisher':
      P('gloss', 'cyl', 0, Y + H / 2, 0, W * 0.8, H, W * 0.8, c);
      P('satin', 'box', 0, Y + H + 0.04, 0, 0.06, 0.08, 0.1, 0x222222, true);
      break;
    case 'stage': {
      // A low black stage, a chrome kick rail and a lit edge, two chrome poles up to the ceiling.
      B('satin', -W / 2, 0, -D / 2, W / 2, H, D / 2, c);
      P('gloss', 'box', 0, H + 0.005, 0, W - 0.04, 0.01, D - 0.04, 0x0d0a10);
      P('chrome', 'box', 0, H - 0.03, D / 2 + 0.01, W, 0.04, 0.02, 0xcccccc);
      P('neon', 'box', 0, 0.06, D / 2 + 0.012, W - 0.1, 0.03, 0.01, 0xff2fa8);
      for (const e of [-1, 1]) P('neon', 'box', e * (W / 2 + 0.012), 0.06, 0, 0.01, 0.03, D - 0.1, 0xff2fa8, true);
      const top = 4.2;
      for (const e of [-1, 1]) {
        const x = e * W * 0.22;
        P('chrome', 'cyl', x, (H + top) / 2, 0, 0.05, top - H, 0.05, 0xd8d8d8);
        P('chrome', 'cyl', x, H + 0.02, 0, 0.16, 0.04, 0.16, 0xd8d8d8, true);
      }
      break;
    }
    case 'bottles': {
      // Three glass shelves of bottles on a mirrored back panel.
      B('wood', -W / 2, Y, -D / 2, W / 2, Y + H, -D / 2 + 0.03, c);
      P('chrome', 'box', 0, Y + H / 2, -D / 2 + 0.035, W - 0.1, H - 0.1, 0.005, 0x9aa0a6);
      for (let k = 0; k < 3; k++) {
        const y = Y + 0.05 + k * (H / 3);
        P('glass', 'box', 0, y, 0, W, 0.02, D, 0xffffff);
        if (lite) {
          P('prodBox', 'box', 0, y + 0.13, 0, W - 0.1, 0.24, D * 0.6, pick([0x7a4a1a, 0x2f5d3a, 0xd9b45a]));
          continue;
        }
        for (let x = -W / 2 + 0.08; x < W / 2 - 0.06; x += 0.11 + rnd() * 0.05) {
          const bh = 0.2 + rnd() * 0.12;
          P('gloss', 'cyl', x, y + 0.01 + bh / 2, (rnd() - 0.5) * D * 0.3, 0.07, bh, 0.07, pick([0x7a4a1a, 0x2f5d3a, 0xd9b45a, 0x8a1c22, 0xe8e2d0, 0x3a6ea5]));
        }
      }
      P('neon', 'box', 0, Y + H + 0.02, -D / 2 + 0.06, W - 0.1, 0.03, 0.02, 0xb44dff);
      break;
    }
    case 'mirrorBall':
      P('metal', 'cyl', 0, (Y + 0.5 + 4.2) / 2, 0, 0.01, 4.2 - Y - 0.5, 0.01, 0x333333, true);
      P('chrome', 'sph', 0, Y + 0.25, 0, 0.5, 0.5, 0.5, c);
      break;
  }
  return out;
}
