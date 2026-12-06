import * as THREE from 'three';
import type { Building } from '../world/city';

/**
 * Ultra: the city's building colours are bold design colours (pure red, mint, bright orange). Real walls are
 * paint, render, brick and stone that have weathered for years: much less saturated, never pure white or
 * black, and no two buildings of "the same" colour quite alike. This maps a building's colour to a believable
 * wall albedo, keeping its hue so each district keeps its character. Render-only: the sim colour is untouched.
 */
const cache = new WeakMap<Building, number>();
const hsl = { h: 0, s: 0, l: 0 };
const tmp = new THREE.Color();

function hash(n: number, k: number): number {
  const s = Math.sin(n * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** How much colour a wall material keeps, by building style. */
function satKeep(style: Building['style']): number {
  switch (style) {
    case 'terrace':
    case 'canalhouse':
    case 'warehouse':
      return 0.62; // brick keeps more of its colour
    case 'tower':
      return 0.4;
    case 'victorian':
      return 0.48; // painted timber
    case 'mansion':
      return 0.5;
    default:
      return 0.46; // render / paint
  }
}

export function weatheredHex(hex: number, style: Building['style'], seed: number): number {
  tmp.setHex(hex).getHSL(hsl, THREE.SRGBColorSpace);
  const keep = satKeep(style) * (0.8 + 0.4 * hash(seed, 1));
  let s = hsl.s * keep;
  // Strong saturation is squeezed hardest: no wall is a poster colour.
  // Light pastels read far more saturated than HSL says: cap them harder.
  s = Math.min(s, 0.36 - 0.16 * Math.max(0, Math.min(1, (hsl.l - 0.5) / 0.35)));
  // Lightness: never paper white or coal black; per-building tonal spread.
  let l = 0.1 + 0.76 * hsl.l;
  l *= 0.86 + 0.26 * hash(seed, 2);
  // Neighbours in a row were never painted together: some got a paler or a dirtier coat than the rest.
  const coat = hash(seed, 4);
  if (coat < 0.12) {
    l = l + (0.8 - l) * 0.3;
    s *= 0.75;
  } else if (coat > 0.9) {
    l *= 0.82;
    s *= 0.85;
  }
  l = Math.min(l, 0.82);
  // Weathering pulls hues a touch toward a warm grime ochre.
  let h = hsl.h;
  const warm = 0.08;
  let dh = warm - h;
  if (dh > 0.5) dh -= 1;
  if (dh < -0.5) dh += 1;
  h = (h + dh * 0.08 * s + (hash(seed, 3) - 0.5) * 0.045 + 1) % 1;
  tmp.setHSL(h, s, l, THREE.SRGBColorSpace);
  return tmp.getHex();
}

/** The weathered wall colour of a building (cached). */
export function wallColor(b: Building, index: number): number {
  let c = cache.get(b);
  if (c === undefined) {
    c = weatheredHex(b.color, b.style, index + 0.5);
    cache.set(b, c);
  }
  return c;
}
