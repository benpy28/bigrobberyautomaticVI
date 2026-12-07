/**
 * Ultra vehicles: procedural canvas textures (no image assets). Number plates,
 * tyre sidewall/tread bump, side liveries (police, taxi, fleet lettering),
 * the soft contact shadow under every car, and LED destination signs.
 * All designs and lettering are original. Renderer-only.
 */
import * as THREE from 'three';
import { freeAfterUpload } from './canvasFree';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/** Deterministic little hash so plates don't change between rebuilds. */
function hash(n: number): number {
  let x = (n | 0) * 374761393 + 668265263;
  x = (x ^ (x >>> 13)) * 1274126177;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export const PLATE_COUNT = 16;
let plateTex: THREE.CanvasTexture | null = null;

/** A 4x4 atlas of number plates: white reflective, a blue city strip, original "BV" style codes. */
export function plateAtlas(): THREE.CanvasTexture {
  if (plateTex) return plateTex;
  const W = 256;
  const H = 64;
  const [c, g] = canvas(W * 4, H * 4);
  const L = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  for (let i = 0; i < PLATE_COUNT; i++) {
    const x = (i % 4) * W;
    const y = Math.floor(i / 4) * H;
    g.fillStyle = '#eceae2';
    g.fillRect(x, y, W, H);
    // Embossed border.
    g.strokeStyle = '#2b3445';
    g.lineWidth = 3;
    g.strokeRect(x + 4, y + 4, W - 8, H - 8);
    // City strip on the left.
    g.fillStyle = '#1f4fa3';
    g.fillRect(x + 6, y + 6, 26, H - 12);
    g.fillStyle = '#f5d33a';
    g.beginPath();
    g.arc(x + 19, y + 22, 6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.font = 'bold 13px Arial, sans-serif';
    g.textAlign = 'center';
    g.fillText('BV', x + 19, y + 50);
    // The code: two letters, three digits, a letter.
    const r = (k: number) => hash(i * 17 + k);
    const code = `${L[Math.floor(r(1) * L.length)]}${L[Math.floor(r(2) * L.length)]} ${Math.floor(r(3) * 900 + 100)} ${L[Math.floor(r(4) * L.length)]}`;
    g.fillStyle = '#1b2233';
    g.font = 'bold 40px "Arial Narrow", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(code, x + 40 + (W - 44) / 2, y + H / 2 + 2);
  }
  plateTex = new THREE.CanvasTexture(c);
  plateTex.colorSpace = THREE.SRGBColorSpace;
  plateTex.anisotropy = 8;
  return plateTex;
}

let tyreBump: THREE.CanvasTexture | null = null;

/**
 * Tyre bump map in lathe UVs (u round the tyre, v across the profile: inner sidewall ->
 * tread -> outer sidewall). Tread blocks and grooves on the crown, raised lettering-like
 * blocks and a rim-protector rib on each sidewall.
 */
export function tyreBumpMap(): THREE.CanvasTexture {
  if (tyreBump) return tyreBump;
  const W = 2048;
  const H = 128;
  const [c, g] = canvas(W, H);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, W, H);
  // Profile bands (v measured from the top of the canvas = v 1 -> flipY): see TYRE_PROFILE in vehicleHD.
  const band = (v0: number, v1: number) => [H * (1 - v1), H * (v1 - v0)];
  // Tread crown v 0.36..0.64: four circumferential grooves and angled sipes / blocks.
  const [ty, th] = band(0.34, 0.66);
  g.fillStyle = '#9a9a9a';
  g.fillRect(0, ty, W, th);
  g.fillStyle = '#303030';
  for (const f of [0.18, 0.4, 0.6, 0.82]) g.fillRect(0, ty + th * f - 2, W, 4);
  const blocks = 72;
  for (let k = 0; k < blocks; k++) {
    const x = (k / blocks) * W;
    g.save();
    g.translate(x, ty);
    g.fillStyle = '#4a4a4a';
    for (const [a, b, s] of [[0, 0.18, 1], [0.18, 0.4, -1], [0.6, 0.82, 1], [0.82, 1, -1]] as const) {
      g.beginPath();
      g.moveTo(0, th * a);
      g.lineTo(5, th * a);
      g.lineTo(5 + s * 7, th * b);
      g.lineTo(s * 7, th * b);
      g.fill();
    }
    g.fillRect(W / blocks / 2 - 1, th * 0.4, 2, th * 0.2);
    g.restore();
  }
  // Sidewalls: v 0.05..0.3 and 0.7..0.95. A rib near the rim and lettering blocks mid-wall.
  for (const [v0, v1, flip] of [[0.04, 0.3, false], [0.7, 0.96, true]] as const) {
    const [sy, sh] = band(v0, v1);
    g.fillStyle = '#868686';
    g.fillRect(0, sy, W, sh);
    // Rim protector rib.
    g.fillStyle = '#b4b4b4';
    g.fillRect(0, flip ? sy + sh * 0.82 : sy + sh * 0.06, W, sh * 0.1);
    // Lettering: two arcs of glyph-ish blocks plus a short size code.
    const ly = sy + sh * (flip ? 0.38 : 0.42);
    const lh = sh * 0.24;
    for (const [s0, len] of [[0.04, 0.24], [0.54, 0.24], [0.33, 0.1], [0.83, 0.1]]) {
      let x = s0 * W;
      const end = (s0 + len) * W;
      let k = 0;
      while (x < end) {
        const r = hash(Math.floor(x) * 7 + (flip ? 3 : 0));
        const w = 7 + r * 7;
        g.fillStyle = '#d0d0d0';
        if (r < 0.25) g.fillRect(x, ly, 3, lh);
        else if (r < 0.5) {
          g.fillRect(x, ly, w, 3);
          g.fillRect(x, ly + lh - 3, w, 3);
          g.fillRect(x, ly, 3, lh);
        } else if (r < 0.75) {
          g.fillRect(x, ly, 3, lh);
          g.fillRect(x + w - 3, ly, 3, lh);
          g.fillRect(x, ly + lh / 2 - 1, w, 3);
        } else {
          g.fillRect(x, ly, w, 3);
          g.fillRect(x + w / 2 - 1, ly, 3, lh);
        }
        x += w + 5;
        if (++k % 6 === 0) x += 12;
      }
    }
  }
  tyreBump = new THREE.CanvasTexture(c);
  tyreBump.wrapS = THREE.RepeatWrapping;
  tyreBump.anisotropy = 8;
  return tyreBump;
}

let shadowTex: THREE.CanvasTexture | null = null;

/** Soft contact shadow: a blurred rounded rectangle with darker pads under the four tyres. */
export function contactShadow(): THREE.CanvasTexture {
  if (shadowTex) return shadowTex;
  const [c, g] = canvas(128, 256);
  const img = g.createImageData(128, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 128; x++) {
      const u = (x + 0.5) / 128 * 2 - 1;
      const v = (y + 0.5) / 256 * 2 - 1;
      // Rounded-box distance.
      const qx = Math.max(Math.abs(u) - 0.62, 0);
      const qy = Math.max(Math.abs(v) - 0.78, 0);
      const d = Math.hypot(qx / 0.38, qy / 0.22);
      let a = Math.max(0, 1 - d);
      a = a * a * (3 - 2 * a) * 0.75;
      // Tyre pads.
      for (const sx of [-0.78, 0.78]) for (const sy of [-0.6, 0.6]) {
        const t = Math.hypot((u - sx) / 0.2, (v - sy) / 0.16);
        a = Math.max(a, Math.max(0, 1 - t) * 0.95);
      }
      const i = (y * 128 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 0;
      img.data[i + 3] = Math.round(Math.min(1, a) * 255);
    }
  }
  g.putImageData(img, 0, 0);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}

// ------------------------------------------------------------------ liveries

/**
 * Livery canvas, projected in the paint shader. Three bands: rows 0..1/3 the left
 * side (+x), 1/3..2/3 the right side (-x), 2/3..1 the top. Side bands map car z to
 * canvas x so that lettering reads left-to-right on both sides; height is
 * 0..yMax. RGB = livery colour, A = coverage.
 */
export interface LiverySpec {
  L: number;
  yMax: number;
  W: number;
  draw: (g: CanvasRenderingContext2D, side: 'left' | 'right' | 'top', px: (z: number) => number, py: (y: number) => number, scale: number) => void;
}

const TW = 1024;
const TH = 256;

export function liveryTexture(spec: LiverySpec): THREE.CanvasTexture {
  const [c, g] = canvas(TW, TH * 3);
  g.clearRect(0, 0, TW, TH * 3);
  const sideBand = (row: number, side: 'left' | 'right') => {
    g.save();
    g.beginPath();
    g.rect(0, row * TH, TW, TH);
    g.clip();
    // Left side: the viewer's right is the car's rear, so canvas x runs front -> rear.
    const px = (z: number) => (side === 'left' ? (spec.L / 2 - z) / spec.L : (z + spec.L / 2) / spec.L) * TW;
    const py = (y: number) => row * TH + (1 - y / spec.yMax) * TH;
    spec.draw(g, side, px, py, TW / spec.L);
    g.restore();
  };
  sideBand(0, 'left');
  sideBand(1, 'right');
  g.save();
  g.beginPath();
  g.rect(0, 2 * TH, TW, TH);
  g.clip();
  // Top: canvas x = car z (front at the right), canvas y = car x.
  spec.draw(g, 'top', (z) => ((z + spec.L / 2) / spec.L) * TW, (x) => 2 * TH + (0.5 - x / spec.W) * TH, TW / spec.L);
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  // Phone budget: drop the 3 MB canvas once it's uploaded (canvasFree.ts).
  return freeAfterUpload(t);
}

/** Fit text into a box (car units -> canvas), drawn upright. */
export function fitText(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, maxW: number, h: number, color: string, weight = 'bold', family = 'Arial, Helvetica, sans-serif'): void {
  g.save();
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let size = h;
  g.font = `${weight} ${size}px ${family}`;
  const w = g.measureText(text).width;
  if (w > maxW) {
    // Condense rather than shrink: keeps the cap height.
    g.translate(cx, cy);
    g.scale(maxW / w, 1);
    g.fillText(text, 0, 0);
  } else g.fillText(text, cx, cy);
  g.restore();
  void size;
}

const signCache = new Map<string, THREE.CanvasTexture>();

/** Amber LED destination sign. */
export function signTexture(text: string): THREE.CanvasTexture {
  let t = signCache.get(text);
  if (t) return t;
  const [c, g] = canvas(512, 64);
  g.fillStyle = '#050505';
  g.fillRect(0, 0, 512, 64);
  g.fillStyle = '#ffb21e';
  g.font = 'bold 44px "Courier New", monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 34);
  // LED dot mask.
  const img = g.getImageData(0, 0, 512, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 512; x++) if (x % 4 === 3 || y % 4 === 3) {
    const i = (y * 512 + x) * 4;
    img.data[i] *= 0.25;
    img.data[i + 1] *= 0.25;
    img.data[i + 2] *= 0.25;
  }
  g.putImageData(img, 0, 0);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  signCache.set(text, t);
  return t;
}

let glowTex: THREE.CanvasTexture | null = null;

/** A soft rounded pool (underglow). */
export function softGlow(): THREE.CanvasTexture {
  if (glowTex) return glowTex;
  const [c, g] = canvas(64, 128);
  const img = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) {
    const u = ((x + 0.5) / 64) * 2 - 1;
    const v = ((y + 0.5) / 128) * 2 - 1;
    const d = Math.hypot(Math.max(Math.abs(u) - 0.35, 0) / 0.65, Math.max(Math.abs(v) - 0.55, 0) / 0.45);
    const a = Math.pow(Math.max(0, 1 - d), 2);
    const i = (y * 64 + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(a * 255);
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}
