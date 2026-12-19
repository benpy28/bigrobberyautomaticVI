/**
 * Ultra people: individual looks on top of the outfit the renderer derives from the sim's colours.
 *
 * Everything here is a pure function of the person's face seed (render-only, never touches the sim):
 * body proportions and posture, a walk style, a realistic skin tone from a continuous range, dyed
 * (not neon) fabric, hair style and greying, jobs you can read from the clothes (hi-vis workers,
 * scrubs, aprons, suits, puffer jackets, hoods up) and accessories (bags, headphones, sunglasses,
 * watches, earrings, make-up, prints, wear and dirt). Colours keep the sim's hue so a witness's
 * "pink shirt" is still a pink shirt.
 */
import * as THREE from 'three';
import type { HairStyle, HatKind } from './peopleMesh';
import { coilyChance, faceShape, hairColourFor, samplePerson, skinFromSim, yearsOf } from './anthropometry';
import type { FaceShape, Person } from './anthropometry';

/** Outfit codes shared with peopleShader (`top` / `bot` in the outfit block). */
export const TOP = { tee: 0, long: 1, shirt: 2, polo: 3, hoodie: 4, jacket: 5, tank: 6, police: 7, swat: 8, army: 9, dress: 10, blouse: 11, sweater: 12, puffer: 13, suit: 14, hivis: 15, scrubs: 16, apron: 17, swim: 18 } as const;
export const BOT = { jeans: 0, chinos: 1, shorts: 2, skirt: 3, joggers: 4, uniform: 5, cargo: 6, dressBot: 7, leggings: 8, suit: 9, scrubs: 10, swim: 11 } as const;

/** Things worn on top of the body (PeopleGear draws them). */
export const GEAR = { backpack: 1, shoulderBag: 2, phones: 4, shades: 8, hood: 16, hardhat: 32 } as const;

export interface WalkStyle {
  /** Stride length (phase rate is matched to it, so the feet don't slide). */
  stride: number;
  /** Arm swing, hip sway, forward lean (rad), bounce, shoulder roll (swagger). */
  arms: number;
  sway: number;
  lean: number;
  bounce: number;
  roll: number;
  /** Elbows held bent (elderly, brisk walkers). */
  elbow: number;
}

export interface Look {
  walk: WalkStyle;
  /** Posture: + slouches (shoulders and head forward). */
  slouch: number;
  /** Proportions (1 = the base body): shoulder and hip width, leg, arm, torso and neck length. */
  shW: number;
  hipW: number;
  legK: number;
  armK: number;
  torsoK: number;
  neckK: number;
  /** Relaxed finger curl. */
  curl: number;
  /** How readily they look at you (0..1). */
  curious: number;
  /** Idles looking at their phone. */
  texting: boolean;
  gear: number;
  gearCol: THREE.Color;
  bagCol: THREE.Color;
}

/** The parts of the renderer's traits a look reads and refines. */
export interface LookHost {
  sex: 0 | 1;
  height: number;
  build: number;
  belly: number;
  hair: HairStyle | null;
  hairCol: THREE.Color;
  hat: HatKind | null;
  hatCol: THREE.Color;
  glasses: boolean;
  seed: number;
  outfit: Float32Array;
  /** A costume (the club's dancers): no job outfit or bag rolled over it. */
  wear?: string;
  look?: Look;
  /** Wears the skirt shell (skirt or dress); kept in step with the bottom chosen here. */
  skirt?: boolean;
  /** Measured body and face (anthropometry.ts) and what the renderer makes of the face. */
  person?: Person;
  face?: FaceShape;
  /** Extra thigh girth (body fat carried on the hips and thighs). */
  thigh?: number;
}

function mix32(x: number): number {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}
/** A stream of independent 0..1 numbers for one person. */
function stream(face: number): () => number {
  let s = mix32(face * 0x9e3779b1 + 0x632be5ab);
  return () => {
    s = mix32(s + 0x6d2b79f5);
    return s / 4294967296;
  };
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * Skin albedo ramp (linear RGB), very fair to deep. Real skin keeps far more red than green or
 * blue at every depth; the sim's six tones pick a place on it and each person moves along it.
 */
const SKIN_RAMP: [number, number, number][] = [
  // (measured skin: green ~0.55-0.62 of red, blue ~0.33-0.47; greyer than that reads as wax or a
  // mannequin, the old ramp's 0.69 / 0.56)
  [0.63, 0.395, 0.295],
  [0.565, 0.34, 0.245],
  [0.485, 0.28, 0.19],
  [0.395, 0.222, 0.143],
  [0.3, 0.164, 0.1],
  [0.198, 0.104, 0.064],
  [0.118, 0.061, 0.039],
  [0.07, 0.037, 0.026],
];

function skinAt(u: number, out: number[]): void {
  const x = clamp01(u) * (SKIN_RAMP.length - 1);
  const i = Math.min(SKIN_RAMP.length - 2, Math.floor(x));
  const t = x - i;
  for (let k = 0; k < 3; k++) out[k] = lerp(SKIN_RAMP[i][k], SKIN_RAMP[i + 1][k], t);
}

const hsl = { h: 0, s: 0, l: 0 };
const c0 = new THREE.Color();
/** A dyed-fabric version of a sim colour: same hue, real-world saturation and value, per person. */
const hsl2 = { h: 0, s: 0, l: 0 };
/**
 * Would cloth of this colour read as bare skin on this person? (A hue near the skin's, similar
 * saturation and lightness: a tan suit on tan skin looks naked at any distance.)
 */
export function nearSkin(o: ArrayLike<number>, at: number, skinAt = 8): boolean {
  c0.setRGB(o[at], o[at + 1], o[at + 2]).getHSL(hsl);
  c0.setRGB(o[skinAt], o[skinAt + 1], o[skinAt + 2]).getHSL(hsl2);
  const dh = Math.min(Math.abs(hsl.h - hsl2.h), 1 - Math.abs(hsl.h - hsl2.h));
  return (dh < 0.09 || hsl.s < 0.2) && Math.abs(hsl.s - hsl2.s) < 0.4 && Math.abs(hsl.l - hsl2.l) < 0.17;
}
/**
 * Is this a flesh colour (peach, tan, beige, nude...)? Any of those on a torso can read as bare skin
 * at a distance, or on someone lying on the ground, whoever wears it.
 */
export function fleshy(o: ArrayLike<number>, at: number): boolean {
  // judged as seen (sRGB): skin runs from pale peach to deep brown with moderate chroma; a red or an
  // orange shirt is far more chromatic, a grey or a khaki-grey far less
  c0.setRGB(o[at], o[at + 1], o[at + 2]).convertLinearToSRGB();
  const { r, g, b } = c0;
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  c0.getHSL(hsl);
  return r >= g && g >= b && hsl.h > 0.012 && hsl.h < 0.125 && chroma > 0.1 && chroma < 0.5 && hsl.l > 0.12 && hsl.l < 0.9;
}
/**
 * Keep a garment from reading as skin: flesh tones go greige (beige stays beige, brown stays brown, just
 * clearly cloth), and the lightness moves well away from the wearer's own skin.
 */
function awayFromSkin(o: Float32Array, at: number): void {
  for (let i = 0; i < 3 && (fleshy(o, at) || nearSkin(o, at)); i++) towardCloth(o, at);
}
function towardCloth(o: Float32Array, at: number): void {
  if (fleshy(o, at)) {
    // chroma down to well under any skin's (in sRGB), hue and lightness kept
    c0.setRGB(o[at], o[at + 1], o[at + 2]).convertLinearToSRGB();
    const m = (c0.r + c0.g + c0.b) / 3;
    const k = 0.07 / Math.max(0.07, Math.max(c0.r, c0.g, c0.b) - Math.min(c0.r, c0.g, c0.b));
    c0.setRGB(m + (c0.r - m) * k, m + (c0.g - m) * k, m + (c0.b - m) * k).convertSRGBToLinear();
    o[at] = c0.r;
    o[at + 1] = c0.g;
    o[at + 2] = c0.b;
  }
  if (!nearSkin(o, at)) return;
  c0.setRGB(o[8], o[9], o[10]).getHSL(hsl2);
  c0.setRGB(o[at], o[at + 1], o[at + 2]).getHSL(hsl);
  const sl = hsl2.l;
  // darker reads as cloth best; only on very dark skin does it go lighter (HSL lightness, linear)
  const l = sl - 0.24 >= 0.03 ? sl - 0.24 : sl + 0.24;
  c0.setHSL(hsl.h, hsl.s, l);
  o[at] = c0.r;
  o[at + 1] = c0.g;
  o[at + 2] = c0.b;
}

function dye(o: Float32Array, at: number, rnd: () => number, bottom = false): void {
  c0.setRGB(o[at], o[at + 1], o[at + 2]);
  c0.getHSL(hsl);
  const grey = hsl.s < 0.12;
  // Each person their own shade of the sim's colour (only nine shirt hues: neighbours often share one):
  // deep to mid, dusty to fairly rich, the hue drifting a little; the colour's name (what witnesses
  // report) stays the same. Real clothes are dyed cloth, washed and worn: never the sim's pure colours.
  // Trousers are mostly the dark, dull end (denim, charcoal, navy, olive, brown, stone).
  const s = grey ? hsl.s : hsl.s * (bottom ? lerp(0.1, 0.42, rnd()) : lerp(0.22, 0.62, rnd()));
  let l = hsl.l * lerp(0.62, 1.0, rnd());
  if (!grey) l = bottom ? lerp(0.03, 0.2, Math.pow(rnd(), 1.1)) : lerp(0.07, 0.4, Math.pow(rnd(), 0.85));
  else if (l > 0.5) l = lerp(bottom ? 0.3 : 0.46, bottom ? 0.5 : 0.64, rnd()); // whites are off-white
  c0.setHSL((hsl.h + (rnd() - 0.5) * 0.08 + 1) % 1, s, l);
  o[at] = c0.r;
  o[at + 1] = c0.g;
  o[at + 2] = c0.b;
}
function setHex(o: Float32Array, at: number, hex: number): void {
  c0.setHex(hex);
  o[at] = c0.r;
  o[at + 1] = c0.g;
  o[at + 2] = c0.b;
}

const PLAYER = 424242;

/**
 * How loose a person's clothes are cut: 0 slim, 1 regular, 2 loose, 3 oversized. Uniforms and suits are
 * tailored; hoodies and older men's clothes run loose; on a heavy body the same clothes sit closer.
 */
export function fitOf(face: number, top: number, bot: number, sex: 0 | 1, age: number, bmi: number, uni: number, player: boolean): number {
  if (player) return 1;
  if (uni > 0 || top === TOP.suit) return 1;
  const h = mix32(face * 13 + 5) / 4294967296;
  let f = h < 0.22 ? 0 : h < 0.68 ? 1 : h < 0.92 ? 2 : 3;
  if (sex === 1 && (top === TOP.blouse || top === TOP.tank || top === TOP.dress) && f > 1) f = 1;
  if (top === TOP.hoodie || top === TOP.puffer) f++;
  if (sex === 0 && age > 0.6) f++;
  if (bmi > 29) f--;
  if (bot === BOT.leggings) f = Math.min(f, 1);
  return f < 0 ? 0 : f > 3 ? 3 : f;
}

/**
 * Refine a person's traits in place (called once per person, when their traits are made).
 * `face` is the person's stable seed.
 */
export function refineLook(tr: LookHost, face: number): Look {
  const r = stream(face);
  const o = tr.outfit;
  const fem = tr.sex === 1;
  const uni = o[23];
  const age = o[29];
  const player = face === PLAYER;
  const civ = uni === 0 && !player;
  let top = o[3];
  let bot = o[7];
  let gear = 0;
  let skinU = 0;

  // ---- skin: a continuous range of real tones and undertones
  {
    // recover the sim tone from the renderer's albedo (darker skins have a lower red), then place the
    // person in the population's range of tones (anthropometry.SKIN_MIX): each of the sim's six tones
    // owns a sixth of the quantiles, so lighter stays lighter
    const red = o[8];
    const rank = red > 0.83 ? 0 : red > 0.66 ? 1 : red > 0.47 ? 2 : red > 0.25 ? 3 : red > 0.12 ? 4 : 5;
    const u = skinFromSim(rank, r());
    skinU = u;
    const sk = [0, 0, 0];
    skinAt(u, sk);
    // undertone: pink, golden or olive
    const ut = r();
    if (ut < 0.33) (sk[0] *= 1.04), (sk[2] *= 1.05), (sk[1] *= 0.98);
    else if (ut < 0.66) (sk[1] *= 1.03), (sk[2] *= 0.9);
    else (sk[0] *= 0.96), (sk[1] *= 1.02);
    // older people a touch sallower
    const sallow = Math.max(0, age - 0.6) * 0.12;
    o[8] = sk[0] * (1 - sallow);
    o[9] = sk[1];
    o[10] = sk[2] * (1 - sallow * 0.5);
  }

  // ---- jobs and garments you can read
  const roll = r();
  if (civ && top !== TOP.swim && !tr.wear) { // (a costume stays as it is: the club's private dance)
    if (roll < 0.05) {
      top = TOP.hivis;
      bot = r() < 0.6 ? BOT.cargo : BOT.jeans;
      o[15] = 2; // boots
      setHex(o, 12, r() < 0.5 ? 0x4a3420 : 0x161412);
      o[24] = r() < 0.5 ? 0.28 : 1;
      if (r() < 0.55) gear |= GEAR.hardhat;
    } else if (roll < 0.08) {
      top = TOP.scrubs;
      bot = BOT.scrubs;
      o[24] = 0.26;
      o[25] = 0.97;
      o[15] = r() < 0.6 ? 4 : 0;
    } else if (roll < 0.11) {
      top = TOP.apron;
      if (bot === BOT.skirt || bot === BOT.dressBot || bot === BOT.shorts) bot = BOT.chinos;
      o[24] = r() < 0.5 ? 0.62 : 0.27;
    } else if (roll < (fem ? 0.16 : 0.23) && top !== TOP.dress) {
      top = TOP.suit;
      bot = fem && (bot === BOT.skirt) ? BOT.skirt : BOT.suit;
      o[24] = 1;
      o[25] = 0.97;
      if (!fem) o[15] = 1;
    } else if (roll < (fem ? 0.24 : 0.3) && (top === TOP.jacket || top === TOP.hoodie || top === TOP.long || top === TOP.sweater)) {
      top = TOP.puffer;
      o[24] = 1;
    }
  }
  if (civ) {
    dye(o, 0, r);
    dye(o, 4, r, true);
  }
  if (top === TOP.swim) {
    // a swimsuit's two pieces are one colour
    o[4] = o[0];
    o[5] = o[1];
    o[6] = o[2];
  }
  if (top === TOP.suit && !player) {
    // suit cloth: charcoal, navy, grey, black, a brown or a beige; the shirt shows at the front
    const suits = [0x26282d, 0x1f2638, 0x4a4d52, 0x141416, 0x5b4636, 0x8a7d68, 0x2e3440];
    const shirt = [o[0], o[1], o[2]];
    setHex(o, 0, suits[Math.floor(r() * suits.length)]);
    o[4] = o[0];
    o[5] = o[1];
    o[6] = o[2];
    // the shirt (accent) keeps the sim hue, pale
    o[20] = lerp(shirt[0], 0.62, 0.55);
    o[21] = lerp(shirt[1], 0.62, 0.55);
    o[22] = lerp(shirt[2], 0.62, 0.55);
  }
  if (top === TOP.hivis && !player) {
    // vest colour lives in the accent: fluorescent yellow or orange
    setHex(o, 20, r() < 0.65 ? 0xd8f020 : 0xff6a10);
  }
  if (top === TOP.apron) setHex(o, 20, [0x141414, 0x2b4a32, 0x5a3a24, 0xd8d4cc, 0x1d2a44][Math.floor(r() * 5)]);
  if (bot === BOT.scrubs) {
    o[4] = o[0];
    o[5] = o[1];
    o[6] = o[2];
  }
  // clothes never read as bare skin (a matching suit, scrubs or dress stays one colour)
  const matched = o[4] === o[0] && o[5] === o[1] && o[6] === o[2];
  awayFromSkin(o, 0);
  if (matched) {
    o[4] = o[0];
    o[5] = o[1];
    o[6] = o[2];
  } else awayFromSkin(o, 4);
  o[3] = top;
  o[7] = bot;
  // the skirt shell is only drawn for skirts and dresses, and only women have one
  tr.skirt = tr.sex === 1 && (bot === BOT.skirt || bot === BOT.dressBot);

  // ---- hair: natural colour and texture over the whole range of tones (never one per group),
  // more styles, greying with age
  if (!player) {
    const HAIR = [0x0d0a08, 0x1e140d, 0x2f1e12, 0x4a2f1c, 0x6e4a2c, 0x8a6a40, 0xb89a68, 0x7a3418];
    tr.hairCol.setHex(HAIR[hairColourFor(skinU, r())]);
    o[16] = tr.hairCol.r;
    o[17] = tr.hairCol.g;
    o[18] = tr.hairCol.b;
  }
  const coily = r() < coilyChance(skinU);
  if (civ && !tr.hat) {
    const h = r();
    if (coily) tr.hair = fem ? (['afro', 'braids', 'rows', 'curly', 'bun'] as const)[Math.floor(h * 5)] : (['afro', 'rows', 'curly', 'crop', 'crop'] as const)[Math.floor(h * 5)];
    else if (tr.hair === 'afro' || tr.hair === 'rows' || tr.hair === 'braids') tr.hair = fem ? (h < 0.5 ? 'long' : 'bob') : h < 0.5 ? 'crop' : 'curly';
    if (!fem && !coily) {
      if (age > 0.62 && h < 0.3) tr.hair = 'fringe';
      else if (h < 0.08) tr.hair = 'slick';
      else if (h < 0.13) tr.hair = 'long';
      else if (h < 0.17) tr.hair = 'bun';
    }
  }
  if (tr.hair === 'fringe') o[19] = 4;
  if (!player) {
    const grey = clamp01((age - 0.55) / 0.4) * lerp(0.6, 1, r());
    if (grey > 0) {
      const g = lerp(0.42, 0.62, r());
      tr.hairCol.lerp(c0.setRGB(g, g * 0.97, g * 0.93), grey);
      o[16] = tr.hairCol.r;
      o[17] = tr.hairCol.g;
      o[18] = tr.hairCol.b;
    }
  }

  // ---- hoods, hard hats and accessories
  if (civ && top === TOP.hoodie && !tr.hat && r() < 0.28) gear |= GEAR.hood;
  if (gear & (GEAR.hood | GEAR.hardhat)) {
    // hair that fits under it
    if (tr.hair && tr.hair !== 'crop' && tr.hair !== 'rows') tr.hair = fem ? 'crop' : 'crop';
    // under a hood even a crop poked out through the crown: the hair is painted on the scalp instead
    if (gear & GEAR.hood) tr.hair = null;
    o[19] = 3;
  }
  const young = age < 0.55;
  if (civ && top !== TOP.swim && !tr.wear) {
    const a = r();
    if (young && a < 0.16) gear |= GEAR.backpack;
    else if (a < (fem ? 0.36 : 0.2)) gear |= GEAR.shoulderBag;
    if (young && !(gear & (GEAR.hood | GEAR.hardhat)) && !tr.hat && r() < 0.1) gear |= GEAR.phones;
    if (!tr.glasses && r() < 0.12) gear |= GEAR.shades;
  } else if (uni === 1 && r() < 0.25) gear |= GEAR.shades;

  // ---- shader-only details (packed into spare bits of the outfit)
  const watch = r() < (top === TOP.suit ? 0.7 : 0.35) ? 1 : 0;
  const earring = fem ? (r() < 0.5 ? 1 + Math.floor(r() * 2) : 0) : r() < 0.07 ? 1 : 0;
  o[27] = (o[27] % 8) + 8 * watch + 16 * earring;
  let print = 0;
  if (civ && (top === TOP.tee || top === TOP.hoodie || top === TOP.sweater || top === TOP.tank) && o[31] % 4 === 0 && r() < 0.25) print = 1 + Math.floor(r() * 5);
  const makeup = fem && civ ? (r() < 0.6 ? 1 + Math.floor(r() * 3) : 0) : 0;
  let dirt = Math.floor(r() * r() * 3);
  if (top === TOP.hivis) dirt = 2 + Math.floor(r() * 2);
  if (top === TOP.suit || uni > 0) dirt = 0;
  // most clothes are plain: keep stripes / checks on only some of the people the sim gave them to
  const pat = civ && o[31] % 4 > 0 && (mix32(face * 7 + 3) & 1023) < 512 ? 0 : o[31] % 4;
  o[31] = pat + 4 * print + 32 * makeup + 128 * dirt;

  // ---- body, from the measured person (anthropometry.ts): stature, shoulders, hips, arm and leg
  // length; body fat (BMI) as girth, a belly on men, hips and thighs on women (and a belly with age)
  const years = yearsOf(age);
  const per = samplePerson(face, tr.sex, years);
  if (player) {
    // the player: an ordinary build (the sample came out at BMI 33 with very broad shoulders and a
    // thick neck: a bulky mannequin in every shot of the game)
    per.bmi = 24.5;
    per.muscular = false;
    per.meas.biacromial = 402;
    per.meas.neck = 388;
    per.meas.hip = 372;
  }
  const M = per.meas;
  const sx = tr.sex;
  const bmi = per.bmi;
  // the rig: head-top height, shoulder joint x, hip width, arm (acromion to fingertip) and the
  // part of it the arm bones scale (upper arm + forearm), at height scale 1
  const RIG = { top: [1.783, 1.774], shX: [0.178, 0.158], hip: [0.36, 0.39], arm: [0.75, 0.707], upFore: [0.555, 0.525] };
  const legK = 1 + (M.legRatio / (sx ? 466 : 471) - 1) * 1.09;
  const torsoK = 1;
  // overall scale: the stature over the rig's (legs share 0.845 m of it), the head never above 1.97 m
  let height = M.stature / 1000 / (RIG.top[sx] + 0.845 * (legK - 1));
  height = Math.min(height, 1.955 / (RIG.top[sx] + 0.845 * (legK - 1)));
  tr.height = height;
  const girth = Math.pow(Math.sqrt(Math.max(17, bmi) / 22.5), 0.75);
  tr.build = per.muscular ? Math.max(girth, 1.06) : girth;
  tr.belly = per.muscular ? 1 : sx ? 1 + Math.max(0, bmi - 25) * 0.014 + Math.max(0, years - 45) * Math.max(0, bmi - 23) * 0.0004 : 1 + Math.max(0, bmi - 24) * 0.03;
  tr.thigh = sx ? 1 + Math.max(0, bmi - 23) * 0.011 : 1;
  const sh = (M.biacromial / 2000 / height - 0.02) / RIG.shX[sx] + (per.muscular ? 0.03 : 0);
  const pelvisW = 1 + (tr.build - 1) * 0.7;
  const hip = 1 + (M.hip / 1000 / height / (RIG.hip[sx] * pelvisW) - 1) / 0.8;
  const armK = 1 + (M.arm / 1000 / height - RIG.arm[sx]) / RIG.upFore[sx];
  tr.person = per;
  tr.face = faceShape(per);
  const slouch = lerp(-0.03, 0.08, r()) + Math.max(0, age - 0.7) * 0.35;
  const w = r();
  let walk: WalkStyle;
  if (age > 0.88 && !player && uni === 0) walk = { stride: 0.78, arms: 0.45, sway: 0.6, lean: 0.12, bounce: 0.5, roll: 0, elbow: 0.25 };
  else if (w < 0.28) walk = { stride: 1.08, arms: 1.25, sway: 0.85, lean: 0.05, bounce: 1.1, roll: 0, elbow: 0.2 };
  else if (w < 0.55) walk = { stride: 0.92, arms: 0.75, sway: 1.15, lean: -0.01, bounce: 0.9, roll: 0, elbow: 0 };
  else if (w < 0.68 && !fem && young) walk = { stride: 1.0, arms: 1.1, sway: 0.9, lean: -0.02, bounce: 1.2, roll: 1, elbow: 0.05 };
  else walk = { stride: 1, arms: 1, sway: 1, lean: 0.02, bounce: 1, roll: 0, elbow: 0.05 };
  if (uni > 0) walk = { stride: 1.04, arms: 0.9, sway: 0.7, lean: 0.02, bounce: 1, roll: 0.3, elbow: 0.12 };
  const bagC = new THREE.Color().setHex([0x111111, 0x2a2a2e, 0x4a2e1c, 0x6b4a2e, 0x1d2a44, 0x8a1c2c, 0x3b4a3a, 0xb8a890][Math.floor(r() * 8)]);
  const look: Look = {
    walk,
    slouch,
    shW: sh,
    hipW: hip,
    legK,
    armK,
    torsoK,
    neckK: 1,
    curl: lerp(0.38, 0.62, r()),
    curious: civ ? lerp(0.2, 1, r()) : 0.6,
    texting: civ && young && r() < 0.14,
    gear,
    gearCol: new THREE.Color(o[0], o[1], o[2]),
    bagCol: bagC,
  };
  if (gear & GEAR.hardhat) look.gearCol.setHex(r() < 0.5 ? 0xe8e4d8 : r() < 0.5 ? 0xf2c020 : 0xe85a10);
  // ---- the cut of the clothes (peopleCloth): how loose they hang, and whether a hoodie's hood is down;
  // packed above the shoe code (from a hash of its own, so nothing above shifts)
  o[15] = (Math.round(o[15]) % 8) + 8 * fitOf(face, top, bot, tr.sex, age, bmi, uni, player) + 32 * (gear & GEAR.hood ? 1 : 0);
  tr.look = look;
  return look;
}
