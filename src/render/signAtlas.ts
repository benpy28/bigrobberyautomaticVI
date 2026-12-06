/**
 * Ultra: canvas-drawn lettering for shop fascias and rooftop billboards. Every name and slogan is made up
 * from generic words (no real shops or brands); the canvas is drawn once at load from a fixed seed, so the
 * city reads the same every time. Render-only.
 */
import * as THREE from 'three';

/** Fascia lettering: 2 columns x 32 rows of 512 x 96 cells, white text on transparent (tinted in the shader). */
export const SIGN_COLS = 2;
export const SIGN_ROWS = 32;
export const SIGN_CELLS = SIGN_COLS * SIGN_ROWS;
/** Width / height of one lettering cell. */
export const SIGN_ASPECT = 512 / 96;
/** The last cell is a letting agent's board. */
export const SIGN_TO_LET = SIGN_CELLS - 1;
/** Billboards: 4 x 4 posters of 512 x 256, drawn in full colour. */
export const AD_COLS = 4;
export const AD_ROWS = 4;
export const AD_CELLS = AD_COLS * AD_ROWS;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ['Golden', 'Corner', 'Blue Door', 'Harbour', 'Lucky', 'Little', 'Grand', 'Old Town', 'Northside', 'Sunny', 'Union', 'Silver',
  'Maple', 'Kestrel', 'Morrow', 'Hilltop', 'Canal', 'Rosa\'s', 'Dino\'s', 'Kim\'s', 'Abbey', 'Bridge St', 'Station', 'Green Lane', 'Ivy',
  'Fennel', 'Marigold', 'Tidewater', 'Linden', 'Pearl', 'Copper', 'Elm Street', 'Bayview', 'Mercer', 'Ola\'s', 'Bruno\'s', 'Westgate'];
/** Trades by kind of shop: cells 0-19 food, 20-39 stores, 40-55 boutiques and services, 56-62 bars and clubs. */
const TRADES: string[][] = [
  ['Deli', 'Bakery', 'Noodle Bar', 'Kebab House', 'Cafe', 'Fish & Chips', 'Pizza', 'Bagels', 'Takeaway', 'Diner', 'Dumplings', 'Grill'],
  ['Mini Market', 'Food & Wine', 'News', 'Grocers', 'Hardware', 'Pharmacy', 'Electricals', 'Phone Repairs', 'Launderette', 'Locksmiths', 'Butchers', 'Off Licence'],
  ['Tailors', 'Thrift', 'Hair & Beauty', 'Barbers', 'Nails', 'Florist', 'Books', 'Records', 'Opticians', 'Shoe Repairs', 'Tattoo', 'Cycles', 'Dry Cleaning'],
  ['Lounge', 'Social Club', 'Bar', 'Tavern', 'Cocktails', 'Ballroom'],
];
/** First sign cell of each kind of shop and how many cells it has. */
export const SIGN_KIND: Record<string, [number, number]> = { food: [0, 20], store: [20, 20], boutique: [40, 16], club: [56, 7] };
function tradeOf(cell: number): string[] {
  return cell < 20 ? TRADES[0] : cell < 40 ? TRADES[1] : cell < 56 ? TRADES[2] : TRADES[3];
}
const SUB = ['EST. 1962', 'SINCE 1987', 'OPEN 7 DAYS', 'FAMILY RUN', 'TEL 0461 2290', 'EST. 1931', 'FRESH DAILY', 'KEYS CUT', 'ALTERATIONS',
  'LATE OPENING', 'SINCE 1974', 'TEL 0208 551 7032'];
const FONTS = ['bold {s}px Georgia, serif', 'bold {s}px Helvetica, Arial, sans-serif', 'italic bold {s}px Georgia, serif', '{s}px Impact, "Arial Narrow", sans-serif',
  'bold {s}px "Courier New", monospace', '600 {s}px "Trebuchet MS", sans-serif', 'bold {s}px "Times New Roman", serif', 'small-caps bold {s}px Georgia, serif'];

/** The made-up shop name for a sign cell (also used for tests/debugging). */
export function signName(cell: number): string {
  if (cell === SIGN_TO_LET) return 'TO LET';
  const r = rng(9001 + cell * 7919);
  const a = FIRST[Math.floor(r() * FIRST.length)];
  const t = tradeOf(cell);
  const b = t[Math.floor(r() * t.length)];
  return r() < 0.25 ? b : `${a} ${b}`;
}

let signTex: THREE.CanvasTexture | null = null;
let adTex: THREE.CanvasTexture | null = null;

function fitText(ctx: CanvasRenderingContext2D, text: string, font: string, size: number, maxW: number): void {
  let s = size;
  ctx.font = font.replace('{s}', String(s));
  while (ctx.measureText(text).width > maxW && s > 10) {
    s -= 2;
    ctx.font = font.replace('{s}', String(s));
  }
}

/** Shop-sign lettering atlas (alpha = letters). Null outside a browser. */
export function signAtlas(): THREE.CanvasTexture | null {
  if (signTex) return signTex;
  if (typeof document === 'undefined') return null;
  const W = 512;
  const Hc = 96;
  const cv = document.createElement('canvas');
  cv.width = W * SIGN_COLS;
  cv.height = Hc * SIGN_ROWS;
  const ctx = cv.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let c = 0; c < SIGN_CELLS; c++) {
    const x0 = (c % SIGN_COLS) * W;
    const y0 = Math.floor(c / SIGN_COLS) * Hc;
    const r = rng(9001 + c * 7919);
    r(); r(); r();
    const name = signName(c);
    const font = c === SIGN_TO_LET ? 'bold {s}px Helvetica, Arial, sans-serif' : FONTS[Math.floor(r() * FONTS.length)];
    const upper = r() < 0.55 || c === SIGN_TO_LET;
    const text = upper ? name.toUpperCase() : name;
    const sub = r() < 0.35 && c !== SIGN_TO_LET;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, W, Hc);
    ctx.clip();
    if (sub) {
      fitText(ctx, text, font, 58, W * 0.92);
      ctx.fillText(text, x0 + W / 2, y0 + Hc * 0.4);
      ctx.font = 'bold 19px Helvetica, Arial, sans-serif';
      ctx.fillText(SUB[Math.floor(r() * SUB.length)], x0 + W / 2, y0 + Hc * 0.82);
    } else if (c === SIGN_TO_LET) {
      fitText(ctx, 'TO LET', font, 54, W * 0.6);
      ctx.fillText('TO LET', x0 + W / 2, y0 + Hc * 0.36);
      ctx.font = 'bold 20px Helvetica, Arial, sans-serif';
      ctx.fillText('RETAIL UNIT  -  0461 7730 118', x0 + W / 2, y0 + Hc * 0.78);
    } else {
      fitText(ctx, text, font, 76, W * 0.94);
      ctx.fillText(text, x0 + W / 2, y0 + Hc * 0.53);
    }
    // A thin rule under some names.
    if (r() < 0.2 && !sub && c !== SIGN_TO_LET) ctx.fillRect(x0 + W * 0.3, y0 + Hc - 8, W * 0.4, 3);
    ctx.restore();
  }
  signTex = new THREE.CanvasTexture(cv);
  signTex.colorSpace = THREE.NoColorSpace;
  signTex.anisotropy = 8;
  signTex.generateMipmaps = true;
  signTex.minFilter = THREE.LinearMipmapLinearFilter;
  return signTex;
}

const AD_TEXT: [string, string][] = [
  ['FIZZWELL', 'The coast in a can'], ['HARBOR MUTUAL', 'Savings that stay put'], ['NIGHTJAR', 'New album out now'], ['KOVA COFFEE', 'Wake up the city'],
  ['SPEEDLINE', 'Home broadband. Fast.'], ['PALOMA', 'Summer collection'], ['ORBIT 9', 'The phone that lasts'], ['DR. MOLLER\'S', 'Tooth paste. Since 1951'],
  ['BAYSIDE MOTORS', 'Low miles. Low prices.'], ['CITY OPERA', 'Tosca - from 12 May'], ['QUICKCASH', 'Loans in 10 minutes'], ['GREENLEAF', 'Organic. Local. Fresh.'],
  ['RUSH HOUR', 'Energy drink'], ['TIDEMARK GIN', 'Distilled by the sea'], ['VOLTA', 'Electric. Effortless.'], ['MAYOR VANCE', 'Re-elect - Vote 4 June'],
];

/** Billboard poster atlas (full colour). Null outside a browser. */
export function adAtlas(): THREE.CanvasTexture | null {
  if (adTex) return adTex;
  if (typeof document === 'undefined') return null;
  const W = 512;
  const Hc = 256;
  const cv = document.createElement('canvas');
  cv.width = W * AD_COLS;
  cv.height = Hc * AD_ROWS;
  const ctx = cv.getContext('2d');
  if (!ctx) return null;
  const pal = ['#c8352b', '#1f4e8c', '#f2c230', '#2a7a4b', '#111317', '#e9e2d0', '#7b2d6e', '#e07a1f', '#2aa3b8', '#5a3b22'];
  for (let c = 0; c < AD_CELLS; c++) {
    const r = rng(4242 + c * 977);
    const x0 = (c % AD_COLS) * W;
    const y0 = Math.floor(c / AD_COLS) * Hc;
    const bg = pal[Math.floor(r() * pal.length)];
    let fg = pal[Math.floor(r() * pal.length)];
    if (fg === bg) fg = '#ffffff';
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, W, Hc);
    ctx.clip();
    const grd = ctx.createLinearGradient(x0, y0, x0 + W, y0 + Hc);
    grd.addColorStop(0, bg);
    grd.addColorStop(1, pal[Math.floor(r() * pal.length)]);
    ctx.fillStyle = grd;
    ctx.fillRect(x0, y0, W, Hc);
    // A big simple graphic: a disc, a bottle, a band or a face-like oval.
    ctx.fillStyle = fg;
    ctx.globalAlpha = 0.9;
    const g = Math.floor(r() * 4);
    const gx = x0 + W * (r() < 0.5 ? 0.78 : 0.22);
    if (g === 0) {
      ctx.beginPath();
      ctx.arc(gx, y0 + Hc * 0.5, Hc * 0.38, 0, Math.PI * 2);
      ctx.fill();
    } else if (g === 1) {
      ctx.fillRect(gx - 22, y0 + Hc * 0.35, 44, Hc * 0.58);
      ctx.fillRect(gx - 10, y0 + Hc * 0.12, 20, Hc * 0.25);
    } else if (g === 2) {
      ctx.fillRect(x0, y0 + Hc * 0.68, W, Hc * 0.12);
    } else {
      ctx.beginPath();
      ctx.ellipse(gx, y0 + Hc * 0.55, Hc * 0.25, Hc * 0.36, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    const [head, line] = AD_TEXT[c % AD_TEXT.length];
    const left = gx > x0 + W / 2;
    ctx.textAlign = left ? 'left' : 'right';
    ctx.textBaseline = 'middle';
    const tx = left ? x0 + 26 : x0 + W - 26;
    ctx.fillStyle = bg === '#e9e2d0' || bg === '#f2c230' ? '#111317' : '#ffffff';
    fitText(ctx, head, FONTS[Math.floor(r() * FONTS.length)], 62, W * 0.62);
    ctx.fillText(head, tx, y0 + Hc * 0.38);
    ctx.font = '600 24px Helvetica, Arial, sans-serif';
    ctx.fillText(line, tx, y0 + Hc * 0.62);
    ctx.restore();
  }
  adTex = new THREE.CanvasTexture(cv);
  adTex.colorSpace = THREE.SRGBColorSpace;
  adTex.anisotropy = 8;
  return adTex;
}
