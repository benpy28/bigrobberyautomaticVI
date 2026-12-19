/**
 * Ultra: realistic people. Same interface as PeopleRenderer (begin / add / end).
 *
 * Every person is a skinned, sculpted body (peopleMesh.ts) drawn with instanced skinning: one draw
 * per body type and level of detail, the 23 bone matrices of each instance in a float texture (and
 * the outfit after them, for the shader in peopleShader.ts). Hair, hats, glasses, held weapons,
 * phones and holsters are rigid instanced meshes riding on the head / hand / hip bones.
 *
 * Animation is procedural and render-only: a walk/run gait (hip, knee, ankle and toe curves, pelvis
 * sway and roll, counter-rotating shoulders, arm swing, head stabilised), feet kept on the ground,
 * idle weight shifts and breathing, and two-bone IK for poses (aiming a pistol two-handed or a rifle
 * at the shoulder, punching, phoning, crossing arms, cowering with hands over the head, crouching).
 * Nothing here touches simulation state.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PersonDraw } from './people';
import { B, bodySpec, buildBody, buildHair, buildHat, buildSkirt, eyeCentres, makeBodyType, NBONES, PARENT, STRIDE, unpack } from './peopleMesh';
import type { BodySpec, BodyType, HairStyle, HatKind, Lod, PackedGeometry, PeopleJob } from './peopleMesh';
import { makeBodyMaterial, makeGearMaterial, makeHairMaterial } from './peopleShader';
import { FIST_L, gunToHand, heldGuns, phoneGeo, weaponMaterial, weaponModels } from './weaponsHD';
import type { HeldId, WeaponModel } from './weaponsHD';
import { GEAR, refineLook } from './peopleLook';
import { hairCover } from './peopleHair';
import { packFace } from './anthropometry';
import { OUTFITS } from '../systems/outfits';
import { eyeLook, packEyes, type EyeLook } from './peopleEyes';
import { ageCodeOfFace, sexOfFace } from '../core/personTraits';
import type { FaceShape, Person } from './anthropometry';
import type { Look } from './peopleLook';
import { PeopleGear } from './peopleGear';
import { applyProportions, PeopleAnim, proportionScale } from './peopleAnim';
import type { AnimState } from './peopleAnim';
import { stepGait, wrapAngle as wrap } from './peopleGait';
import type { GaitBody, GaitInput, GaitOut } from './peopleGait';
import { newLimb, solveLimb } from './peopleIK';
import { collapse, jolt, pushAll, RP, shiftRagdoll, startRagdoll, stepRagdoll } from './peopleRagdoll';
import { Fidget, stepFidget } from './peopleMotion';
import { stainRadius, WOUND_SLOTS, woundSpot } from './woundFx';
import type { WoundSet } from './woundFx';
import { uploadPrefix } from './instanceUpload';
import { Hand, hurtPose, hurtStance, limpDip, newHurtOut, ownSide } from './hurtPose';
import { DANCE_SWAY, clearArms, danceBones } from './clubDance';
import type { HurtIn, HurtOut } from './hurtPose';

/** sqrt(a² + b²) (Math.hypot is slow and boxes its arguments). */
function len2(a: number, b: number): number {
  return Math.sqrt(a * a + b * b);
}
/** sqrt(a² + b² + c²). */
function len3(a: number, b: number, c: number): number {
  return Math.sqrt(a * a + b * b + c * c);
}

function bits(seed: number): number {
  let h = (seed * 2654435761) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}
/** Settling bodies first seen dead: at most this many 0.1 s ragdoll steps, SETTLE_MS a frame for all of them. */
const SETTLE_CALLS = 60;
const SETTLE_MS = 1.5;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- instanced skinned crowd

/** Instances per texture row (each takes STRIDE * 4 texels). */
const PER_ROW = 4;

class Crowd {
  readonly mesh: THREE.InstancedMesh;
  readonly data: Float32Array;
  readonly tex: THREE.DataTexture;
  count = 0;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, readonly cap: number) {
    const w = PER_ROW * STRIDE * 4;
    const rows = Math.ceil(cap / PER_ROW);
    this.data = new Float32Array(w * rows * 4);
    this.tex = new THREE.DataTexture(this.data, w, rows, THREE.RGBAFormat, THREE.FloatType);
    this.tex.needsUpdate = true;
    const mesh = new THREE.InstancedMesh(geo, mat, cap);
    // Instanced skinning (see peopleShader.patchInstancedSkinning): three binds `boneTexture`,
    // `bindMatrix` and `bindMatrixInverse` for skinned meshes; the patched chunk offsets by instance.
    const m = mesh as unknown as Record<string, unknown>;
    m.isSkinnedMesh = true;
    m.bindMatrix = new THREE.Matrix4();
    m.bindMatrixInverse = new THREE.Matrix4();
    m.skeleton = { boneTexture: this.tex, bones: [], update() {}, computeBoneTexture() {}, dispose() {} };
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.count = 0;
    this.mesh = mesh;
  }
  begin(): void {
    this.count = 0;
  }
  /** Copy a person's bone + outfit block (STRIDE * 16 floats) into the next slot. */
  push(block: Float32Array): boolean {
    if (this.count >= this.cap) return false;
    this.data.set(block, this.count * STRIDE * 16);
    this.count++;
    return true;
  }
  end(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    this.tex.clearUpdateRanges();
    if (!this.count) return;
    const rowFloats = PER_ROW * STRIDE * 16;
    const rows = Math.ceil(this.count / PER_ROW);
    for (let r = 0; r < rows; r++) this.tex.addUpdateRange(r * rowFloats, rowFloats);
    this.tex.needsUpdate = true;
  }
}

/** Rigid instanced attachment (hair, hat, gun...). */
class Rigid {
  readonly mesh: THREE.InstancedMesh;
  count = 0;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, shadow = true) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
  }
  push(m: THREE.Matrix4, col?: THREE.Color): void {
    if (this.count >= this.mesh.instanceMatrix.count) return;
    this.mesh.setMatrixAt(this.count, m);
    if (col) this.mesh.setColorAt(this.count, col);
    this.count++;
  }
  end(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    uploadPrefix(this.mesh.instanceMatrix, this.count);
    uploadPrefix(this.mesh.instanceColor, this.count);
    this.count = 0;
  }
}

// ---------------------------------------------------------------- looks

const hairEnc = new THREE.Color();
const HAIR_COLS = [0x0d0a08, 0x1e140d, 0x2f1e12, 0x4a2f1c, 0x6e4a2c, 0x6e2e17, 0xa98352, 0xc9b48a, 0x8a8580];
const ACCENTS = [0xf2f2ef, 0x111111, 0x8a8f96, 0x9b2335, 0x1f3a6a, 0xd9b26f, 0x2e5e3a, 0xc85a2a];
const LIPSTICK = [0x8a1c2c, 0xb03a5a, 0x7a3a3a, 0xa8484f];

const enum Top { Tee, Long, Shirt, Polo, Hoodie, Jacket, Tank, Police, Swat, Army, Dress, Blouse, Sweater, Puffer, Suit, HiVis, Swim = 18 }
const enum Bot { Jeans, Chinos, Shorts, Skirt, Joggers, Uniform, Cargo, DressBot, Leggings, Suit, Swim = 11 }
const enum Shoe { Sneaker, Leather, Boot, Flats, Runner }

interface Traits {
  sex: 0 | 1;
  height: number;
  build: number;
  belly: number;
  headS: number;
  /** Face shape: width and height on top of the overall head size. */
  headW: number;
  headH: number;
  hair: HairStyle | null;
  hairCol: THREE.Color;
  hat: HatKind | null;
  hatCol: THREE.Color;
  glasses: boolean;
  skirt: boolean;
  seed: number;
  idle: number; // 0 hang, 1 pockets, 2 hand on hip
  watch: number; // 0 crossed, 1 hands on hips
  outfit: Float32Array; // 32 floats
  key: string;
  /** shirt, pants, hat (-1 none), skin: what the traits were made from. */
  cols: [number, number, number, number];
  /** The costume it was made for (PersonDraw.wear: the club's dancers). */
  wear?: PersonDraw['wear'];
  /** Proportions, walk, gear... (peopleLook). */
  look?: Look;
  /** Measured body and face (peopleLook / anthropometry). */
  person?: Person;
  face?: FaceShape;
  thigh?: number;
  /** The outfit as the GPU gets it: face morphs packed into spare precision (anthropometry.packFace). */
  gpu?: Float32Array;
}

const col = new THREE.Color();
/** sRGB hex -> linear, kept inside the range real fabrics reflect. */
function fabric(hex: number, out: number[], o: number, maxA = 0.62): void {
  col.setHex(hex);
  const m = Math.max(col.r, col.g, col.b);
  const s = m > maxA ? maxA / m : 1;
  // neon game colours become dyed cloth: a touch less saturated
  const l = col.r * 0.2126 + col.g * 0.7152 + col.b * 0.0722;
  // (and real dyes on cotton never reach the brightest, purest game colours: a vinyl look)
  out[o] = lerp(col.r, l, 0.18) * s;
  out[o + 1] = lerp(col.g, l, 0.18) * s;
  out[o + 2] = lerp(col.b, l, 0.18) * s;
}

/** The player's outfit (systems/outfits.ts: by its colours) as garments. */
function playerWear(shirt: number, pants: number): { top: Top; bot: Bot; shoe: Shoe; shoeHex: number; sleeve: number; under: number; topHex: number; botHex: number; cloth: number } {
  const id = OUTFITS.find((o) => o.shirt === shirt && o.pants === pants)?.id ?? 'signature';
  switch (id) {
    // a suit: charcoal jacket and trousers, a pale shirt, black shoes
    case 'charcoal': return { top: Top.Suit, bot: Bot.Suit, shoe: Shoe.Leather, shoeHex: 0x141210, sleeve: 1, under: 0xd8d8d4, topHex: shirt, botHex: pants, cloth: 0.3 };
    // a hi-vis vest over a dark tee, work trousers, boots
    case 'workwear': return { top: Top.HiVis, bot: Bot.Chinos, shoe: Shoe.Boot, shoeHex: 0x3a2616, sleeve: 0.28, under: shirt, topHex: 0x33363b, botHex: pants, cloth: 0.3 };
    // a denim jacket over a white tee, jeans
    case 'denim': return { top: Top.Jacket, bot: Bot.Jeans, shoe: Shoe.Sneaker, shoeHex: 0xe8e6e0, sleeve: 1, under: 0xe8e6e0, topHex: shirt, botHex: pants, cloth: 0.2 };
    // a track top (hood down) and track trousers, runners
    case 'tracksuit': return { top: Top.Hoodie, bot: Bot.Joggers, shoe: Shoe.Runner, shoeHex: 0xe0e0e0, sleeve: 1, under: 0xe8e6e0, topHex: shirt, botHex: pants, cloth: 0.3 };
    // a linen shirt, sleeves rolled, pale chinos, loafers
    case 'linen': return { top: Top.Shirt, bot: Bot.Chinos, shoe: Shoe.Leather, shoeHex: 0x5a3a22, sleeve: 0.62, under: 0xe8e6e0, topHex: shirt, botHex: pants, cloth: 0.3 };
    // a black leather jacket over a black tee, dark jeans, boots
    case 'leather': return { top: Top.Jacket, bot: Bot.Jeans, shoe: Shoe.Boot, shoeHex: 0x141210, sleeve: 1, under: 0x1c1c1e, topHex: shirt, botHex: pants, cloth: 0.85 };
    // a camel wool coat over a dark jumper, dark trousers
    case 'camel': return { top: Top.Jacket, bot: Bot.Chinos, shoe: Shoe.Leather, shoeHex: 0x2a1a10, sleeve: 1, under: 0x2a2a2e, topHex: shirt, botHex: pants, cloth: 0.3 };
    // the one you came in: a magenta nylon bomber over a charcoal tee, dark jeans, white trainers
    default: return { top: Top.Jacket, bot: Bot.Jeans, shoe: Shoe.Sneaker, shoeHex: 0xe8e6e0, sleeve: 1, under: 0x2c2d31, topHex: 0x9a2763, botHex: 0x1f2a3c, cloth: 0.55 };
  }
}

function makeTraits(p: PersonDraw): Traits {
  const face = p.face ?? 7;
  const b2 = bits(face ^ 0x5bd1e995);
  const b3 = bits(face * 7 + 13);
  const r = (k: number, n: number) => ((b2 >>> k) % n) / n; // 0..1
  const player = face === 424242;
  const law = p.hat === 0x0b1640;
  const uni = law ? (p.shirt === 0x1f2937 ? 2 : p.shirt === 0x4b5320 ? 3 : 1) : 0;
  // sex and age are shared with the simulation (their voice, name and lines): core/personTraits.ts
  const sex: 0 | 1 = sexOfFace(face, law);
  // adults out in public (AGE_BANDS: median ~38), as the 0..1 age code
  const age = ageCodeOfFace(face);
  let seed = ((b3 >>> 11) % 1000) / 1000;
  const o = new Array<number>(32).fill(0);
  let top: Top;
  let bot: Bot;
  let shoe: Shoe;
  let sleeve = 1;
  let leg = 0.97;
  let pat = 0;
  let accent = ACCENTS[(b2 >>> 9) % ACCENTS.length];
  let shoeHex = 0xf0f0ec;
  let topHex = p.shirt;
  let botHex = p.pants;
  if (uni === 1) {
    top = Top.Police;
    bot = Bot.Uniform;
    shoe = r(5, 3) < 0.34 ? Shoe.Boot : Shoe.Leather;
    shoeHex = 0x0c0c0e;
    sleeve = r(7, 2) < 0.5 ? 0.3 : 1;
    botHex = 0x10172a;
  } else if (uni === 2) {
    top = Top.Swat;
    bot = Bot.Uniform;
    shoe = Shoe.Boot;
    shoeHex = 0x101010;
  } else if (uni === 3) {
    top = Top.Army;
    bot = Bot.Cargo;
    shoe = Shoe.Boot;
    shoeHex = 0x6b5236;
    sleeve = r(7, 2) < 0.5 ? 0.62 : 1;
  } else if (p.wear === 'bikini' && sex === 1) {
    // The private dance: a plain two-piece swimsuit in her clubwear colour (peopleShader paints it: cups
    // and halter straps, briefs; nothing more than beachwear), flat sandals.
    top = Top.Swim;
    bot = Bot.Swim;
    shoe = Shoe.Flats;
    shoeHex = [0x111111, 0xd4af37, 0xc8c8d4][(b3 >>> 5) % 3];
    sleeve = -0.06;
    leg = -0.06;
    botHex = topHex;
  } else if (p.wear === 'club' || p.wear === 'bikini') {
    // Clubwear (the club's dancers): a sleeveless (sequinned) top, shorts or a short skirt, heeled boots.
    top = r(0, 100) < 0.7 ? Top.Tank : Top.Dress;
    bot = top === Top.Dress ? Bot.DressBot : r(13, 100) < 0.6 ? Bot.Shorts : Bot.Skirt;
    shoe = Shoe.Boot;
    shoeHex = [0x111111, 0xd4af37, 0xc8c8d4][(b3 >>> 5) % 3];
    sleeve = -0.06;
    if (bot === Bot.Shorts) leg = 0.4;
    if (top === Top.Dress) botHex = topHex;
  } else if (p.shirt === 0x222222) {
    top = Top.Hoodie;
    bot = Bot.Joggers;
    shoe = Shoe.Sneaker;
    shoeHex = 0x1a1a1a;
  } else {
    const t = r(0, 100);
    if (player) top = Top.Tee;
    else if (sex === 0) top = t < 0.3 ? Top.Tee : t < 0.4 ? Top.Long : t < 0.55 ? Top.Shirt : t < 0.64 ? Top.Polo : t < 0.76 ? Top.Hoodie : t < 0.92 ? Top.Jacket : Top.Sweater;
    else top = t < 0.18 ? Top.Tee : t < 0.33 ? Top.Blouse : t < 0.42 ? Top.Tank : t < 0.58 ? Top.Dress : t < 0.68 ? Top.Sweater : t < 0.84 ? Top.Jacket : t < 0.94 ? Top.Hoodie : Top.Long;
    const blueish = p.pants === 0x3a5a8c || p.pants === 0x334155 || p.pants === 0x1f2937 || p.pants === 0x1e293b;
    const u = r(13, 100);
    if (top === Top.Dress) bot = Bot.DressBot;
    else if (sex === 1 && u < 0.22) bot = Bot.Skirt;
    else if (sex === 1 && u < 0.32) bot = Bot.Leggings;
    else if (blueish && u < 0.85) bot = Bot.Jeans;
    else if (u < 0.12 && !player) bot = Bot.Shorts;
    else if (u < 0.25 && !player) bot = Bot.Joggers;
    else bot = player ? Bot.Jeans : Bot.Chinos;
    if (bot === Bot.Jeans) botHex = [0x2b3e5c, 0x34507a, 0x1c2638, 0x4a6488, 0x23232a][(b2 >>> 17) % 5];
    if (bot === Bot.Shorts && r(19, 2) < 0.5) botHex = 0x4a6488;
    const v = r(21, 100);
    const smart = top === Top.Shirt || (top === Top.Jacket && seed < 0.3);
    if (bot === Bot.Skirt || bot === Bot.DressBot) shoe = v < 0.55 ? Shoe.Flats : v < 0.85 ? Shoe.Sneaker : Shoe.Boot;
    else if (smart && v < 0.6) shoe = Shoe.Leather;
    else shoe = v < 0.12 ? Shoe.Boot : v < 0.3 ? Shoe.Runner : Shoe.Sneaker;
    shoeHex =
      shoe === Shoe.Leather ? [0x1a120c, 0x3a2416, 0x0c0c0e][(b3 >>> 5) % 3]
      : shoe === Shoe.Boot ? [0x3a2616, 0x6b5236, 0x111111][(b3 >>> 5) % 3]
      : shoe === Shoe.Flats ? [0x111111, 0x6b4a3a, 0x8a1c2c, 0xd8c8b0][(b3 >>> 5) % 4]
      : shoe === Shoe.Runner ? [0x2a2f45, 0xd0d0d0, 0x333333][(b3 >>> 5) % 3]
      : [0xf0f0ec, 0xf0f0ec, 0x111111, 0x2a2f45, 0x8a8f96][(b3 >>> 5) % 5];
    if (shoe === Shoe.Runner) accent = [0xff5a2a, 0x2ad0ff, 0xd8ff3a, 0xff3a8a][(b3 >>> 9) % 4];
    switch (top) {
      case Top.Tee: sleeve = 0.27; pat = seed < 0.12 ? 1 : 0; break;
      case Top.Polo: sleeve = 0.3; break;
      case Top.Tank: sleeve = -0.06; break;
      case Top.Blouse: sleeve = 0.24; break;
      case Top.Dress: sleeve = seed < 0.5 ? -0.06 : 0.22; break;
      case Top.Shirt: sleeve = seed < 0.4 ? 0.62 : 1; pat = seed > 0.65 ? 2 : 0; break;
      case Top.Long: case Top.Sweater: sleeve = 1; pat = seed < 0.15 ? 1 : 0; break;
      default: sleeve = 1;
    }
    if (bot === Bot.Shorts) leg = 0.4;
    if (bot === Bot.Joggers) { leg = 0.95; pat = pat || (seed > 0.7 ? 1 : 0); }
    if (top === Top.Jacket) accent = [0xf2f2ef, 0x111111, 0x8a8f96, 0xd9d4c8][(b2 >>> 9) % 4];
    if (top === Top.Dress) botHex = topHex;
    if (player) {
      // the player wears the outfit they bought (systems/outfits.ts), as the garments it names
      const w = playerWear(p.shirt, p.pants);
      top = w.top;
      bot = w.bot;
      shoe = w.shoe;
      shoeHex = w.shoeHex;
      sleeve = w.sleeve;
      leg = 0.97;
      pat = 0;
      accent = w.under;
      topHex = w.topHex;
      botHex = w.botHex;
    }
  }
  fabric(topHex, o, 0, uni ? 0.5 : 0.62);
  o[3] = top;
  fabric(botHex, o, 4);
  o[7] = bot;
  // skin: the sim's tone, a little individual variation, as a believable albedo
  // (the sim's tones are orange; real skin keeps a similar luminance with more red and blue in it)
  col.setHex(p.skin);
  const j = 0.94 + ((b3 >>> 15) % 100) / 100 * 0.12;
  const lum = col.r * 0.2126 + col.g * 0.7152 + col.b * 0.0722;
  const warm = ((b3 >>> 19) % 100) / 100;
  const k = lum * 0.82 * j;
  // (measured skin albedos keep red / green near 1.35-1.45: any redder and lamp light turns arms orange)
  o[8] = k * lerp(1.34, 1.43, warm) + col.r * 0.04;
  o[9] = k * lerp(0.94, 0.92, warm);
  o[10] = k * lerp(0.82, 0.72, warm);
  o[11] = sex;
  fabric(shoeHex, o, 12, 0.5); // (white trainers: worn white, never paper white)
  o[15] = shoe;
  const dark = col.r * 0.2126 + col.g * 0.7152 < 0.25;
  // hair
  let hair: HairStyle | null;
  let paint = 2;
  const hs = r(23, 100);
  if (sex === 0) {
    const ms: (HairStyle | 'buzz' | 'bald')[] = ['crop', 'crop', 'side', 'side', 'buzz', 'buzz', 'curly', dark ? 'afro' : 'side', age > 0.6 ? 'bald' : 'crop', 'waves'];
    const m = ms[Math.floor(hs * ms.length)];
    hair = m === 'buzz' || m === 'bald' ? null : (m as HairStyle);
    if (m === 'waves') hair = 'curly';
    paint = m === 'bald' ? 0 : m === 'buzz' ? 1 : 2;
    if (player) { hair = 'side'; paint = 2; }
  } else {
    const fs: HairStyle[] = ['long', 'long', 'bob', 'bun', 'pony', 'waves', dark ? 'afro' : 'long', dark ? 'curly' : 'bob'];
    hair = fs[Math.floor(hs * fs.length)];
  }
  let hairHex = dark ? HAIR_COLS[(b3 >>> 20) % 3] : HAIR_COLS[(b3 >>> 20) % 8];
  if (age > 0.82) hairHex = age > 0.92 ? 0xb8b4ae : 0x8a8580;
  const hairCol = new THREE.Color(hairHex);
  o[16] = hairCol.r; o[17] = hairCol.g; o[18] = hairCol.b;
  // hats
  let hat: HatKind | null = null;
  let hatHex = 0x111111;
  if (uni === 1) { hat = 'police'; hatHex = 0x0b1640; }
  else if (uni === 2) { hat = 'helmet'; hatHex = 0x151515; }
  else if (uni === 3) { hat = 'helmet'; hatHex = 0x4b5030; }
  else if (p.hat !== null) { hat = 'beanie'; hatHex = p.hat; }
  else if (r(25, 100) < 0.1 && hair !== 'afro' && hair !== 'bun') { hat = 'cap'; hatHex = ACCENTS[(b3 >>> 23) % ACCENTS.length]; }
  if (hat && (hair === 'afro' || hair === 'curly' || hair === 'side' || hair === 'waves' || hair === 'bun')) hair = hat === 'police' || hat === 'helmet' || hat === 'beanie' ? (sex === 1 ? 'pony' : 'crop') : hair;
  if (hat === 'helmet' && hair !== 'crop') hair = sex === 1 ? 'bun' : 'crop';
  if (hat === 'helmet' && sex === 1) hair = 'crop';
  o[19] = hat ? 3 : hair ? 2 : paint;
  fabric(accent, o, 20);
  if (sex === 1 && r(27, 100) < 0.4) fabric(LIPSTICK[(b3 >>> 26) % 4], o, 20);
  o[23] = uni;
  o[24] = sleeve;
  o[25] = leg;
  o[26] = sex === 0 ? (player ? 0.25 : r(29, 10) < 0.25 ? 0.25 + r(2, 10) * 0.15 : r(29, 10) < 0.45 ? 0.55 + r(6, 10) * 0.45 : 0) : 0;
  o[27] = dark ? ((b3 >>> 4) & 1 ? 0 : 3) : (b3 >>> 4) % 5;
  o[28] = sex === 1 && r(27, 100) < 0.4 ? 1 : 0.3;
  o[29] = age;
  // (a jacket's cloth goes by the seed, peopleShader: wool / cotton, nylon, leather)
  if (player && top === Top.Jacket) seed = playerWear(p.shirt, p.pants).cloth;
  o[30] = seed;
  o[31] = pat;
  return {
    sex,
    height: sex === 0 ? 0.96 + r(8, 100) * 0.09 : 0.92 + r(8, 100) * 0.08,
    build: (sex === 0 ? 0.95 : 0.93) + r(10, 100) * 0.15,
    belly: 1 + Math.max(0, age - 0.3) * r(12, 100) * 0.5,
    headS: 0.97 + r(14, 100) * 0.06,
    headW: 0.98 + (bits(face * 31 + 5) % 100) / 100 * 0.07,
    headH: 0.95 + (bits(face * 17 + 3) % 100) / 100 * 0.05,
    hair,
    hairCol,
    hat,
    hatCol: new THREE.Color(hatHex),
    glasses: r(15, 100) < 0.13 && uni !== 2 && uni !== 3,
    skirt: bot === Bot.Skirt || bot === Bot.DressBot,
    seed,
    idle: (b3 >>> 27) % 3,
    watch: (b3 >>> 29) & 1,
    outfit: Float32Array.from(o),
    key: `${p.shirt}|${p.pants}|${p.hat}|${p.skin}`,
    wear: p.wear,
    cols: [p.shirt, p.pants, p.hat ?? -1, p.skin],
  };
}

// ---------------------------------------------------------------- held things

function box(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, r = 0.004): THREE.BufferGeometry {
  const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.2, h / 2.2, d / 2.2));
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return g;
}
function merge(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const ok = gs.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    return n;
  });
  return mergeGeometries(ok)!;
}

// ---------------------------------------------------------------- IK helpers

const _x = new THREE.Vector3(1, 0, 0);
/** Per weapon: how far the gun comes back (m) and how far the muzzle rises (rad) on a shot. */
const RECOIL: Partial<Record<HeldId, [number, number]>> = {
  pistol: [0.022, 0.13], revolver: [0.035, 0.32], smg: [0.01, 0.035], shotgun: [0.035, 0.13], autoshotgun: [0.025, 0.08],
  rifle: [0.012, 0.035], lmg: [0.012, 0.03], sniper: [0.045, 0.1], launcher: [0.03, 0.05], minigun: [0.005, 0.012],
};
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _m = new THREE.Matrix4();

/** Rotation whose local -Y points along `dir` and local +Z towards `zHint` (orthogonalised). */
function basis(dir: THREE.Vector3, zHint: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const y = _a.copy(dir).normalize().negate();
  const z = _b.copy(zHint).addScaledVector(y, -zHint.dot(y)).normalize();
  const x = _c.crossVectors(y, z);
  _m.makeBasis(x, y, z);
  return out.setFromRotationMatrix(_m);
}

/**
 * Two-bone IK in the parent's frame: shoulder at S, wrist target T, elbow pointing towards `pole`.
 * Writes the upper bone's rotation (relative to the parent) and the elbow flexion (radians, >= 0).
 */
function ikArm(S: THREE.Vector3, T: THREE.Vector3, pole: THREE.Vector3, a: number, b: number, upper: THREE.Quaternion): number {
  const t = _a.subVectors(T, S);
  let d = t.length();
  d = clamp(d, Math.abs(a - b) + 0.01, a + b - 0.002);
  t.normalize();
  const pe = _b.copy(pole).addScaledVector(t, -pole.dot(t));
  if (pe.lengthSq() < 1e-8) pe.set(0, -1, 0);
  pe.normalize();
  const cosA = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const al = Math.acos(cosA);
  const u = _c.copy(t).multiplyScalar(Math.cos(al)).addScaledVector(pe, Math.sin(al)).normalize(); // upper arm direction
  const f = _d.copy(t).addScaledVector(u, -t.dot(u)).normalize(); // bend direction
  // columns (n, -u, f), n = f x u
  const n = new THREE.Vector3().crossVectors(f, u);
  _m.makeBasis(n, u.clone().negate(), f);
  upper.setFromRotationMatrix(_m);
  const cosB = clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1);
  return Math.PI - Math.acos(cosB);
}




// ---------------------------------------------------------------- the renderer

interface Live {
  ph: number;
  seen: number;
  /** Last muzzle timer seen, time of the last shot, shots so far (render-side bookkeeping). */
  fire: number;
  shotT: number;
  shots: number;
  /** Minigun barrel angle and spin rate. */
  spin: number;
  spinV: number;
  /** The gun is in the left hand (the right arm is hurt: hurtPose.ts). */
  mir: boolean;
}

/** A weapon's meshes: the body and (optionally) its moving part. */
interface HeldMesh {
  model: WeaponModel;
  body: Rigid;
  moving: Rigid | null;
  /** Gun frame -> right hand bone frame, and the inverse. */
  toHand: THREE.Matrix4;
  fromHand: THREE.Matrix4;
  /** The same for the left hand (mirrored across the body: S * m * S, still a proper rotation). */
  toHandL: THREE.Matrix4;
  fromHandL: THREE.Matrix4;
}

/** Reflection across the body's mid-plane (x -> -x). */
const MIRROR_X = new THREE.Matrix4().makeScale(-1, 1, 1);
function mirrored(m: THREE.Matrix4): THREE.Matrix4 {
  return m.clone().premultiply(MIRROR_X).multiply(MIRROR_X);
}

/** Legacy size code -> weapon (for callers that don't say which weapon). */
function legacyWeapon(size: number): HeldId {
  return size <= 0.5 ? 'knife' : size >= 2 ? 'rifle' : size >= 1.55 ? 'bat' : size >= 1.3 ? 'smg' : 'pistol';
}

/** Wounds are drawn within this distance (m). */
const WOUND_DRAW = 45;
/** Blood soaked into clothes (a dark wine stain) and the hole itself. */
const STAIN = new THREE.Color(0x3a0508);
/** Blood set to Reduced (settings.ts): stains a dark brown-grey, not red (a uniform colour: no new shader). */
export function setWoundDarkHD(k: number): void {
  STAIN.setHex(0x3a0508).lerp(new THREE.Color(0x1c1a18), k * 0.85);
}
const HOLE = new THREE.Color(0x0e0102);
/** How far (m) a body's drawn pelvis may stray from the sim's corpse before it's pulled along. */
const TETHER = 0.35;

/** How far a foot's ground may rise above / drop below the floor the body stands on (a step, a kerb). */
const GROUND_UP = 0.4;
const GROUND_DOWN = 0.6;
/** Animation level of detail: posed every frame within LOD_FULL m, every 3rd frame past LOD_THIRD m. */
const LOD_FULL = 30;
const LOD_THIRD = 65;
/**
 * Body level of detail by distance (m): the detailed sculpt (~80k triangles) only for the player and
 * anyone within `near`; the 1.6 cm mesh (~20k) out to `mid`; past it the 3.5 cm one (~4k), which is
 * still finer than a pixel there at 1440p. Exported (and mutable) for A/B checks in the console.
 */
export const PEOPLE_LOD = { near: 6, mid: 30 };
/** The body level for a person `dist` metres from the camera (the player always gets the best one). */
export function bodyLod(dist: number, player: boolean): Lod {
  if (player && dist < 25) return 0;
  return dist < PEOPLE_LOD.near ? 0 : dist < PEOPLE_LOD.mid ? 1 : 2;
}

/**
 * View cull for one person (render only). Anyone close is always drawn (their shadow can fall into
 * view and the camera can swing onto them); further out the test sphere is padded by the length of
 * a low sun's shadow, so a person just off screen still casts onto the street you can see.
 */
export const CULL_ALWAYS = 14;
export const CULL_PAD = 5;
export function personInView(fr: THREE.Frustum, s: THREE.Sphere, x: number, y: number, z: number, dist: number): boolean {
  if (dist < CULL_ALWAYS) return true;
  s.center.set(x, y + 0.9, z);
  s.radius = 1.1 + CULL_PAD;
  return fr.intersectsSphere(s);
}

export class PeopleRendererHD {
  readonly group = new THREE.Group();
  private types: BodyType[] = [];
  /** [sex][lod] */
  private crowds: Crowd[][] = [];
  private skirts: Crowd[][] = [];
  private hairs = new Map<string, Rigid[]>(); // `${sex}:${style}` -> [near, mid]
  private hats = new Map<HatKind, Rigid>();
  private glasses: Rigid;
  private weapons = new Map<HeldId, HeldMesh>();
  private phone: Rigid;
  private holster: Rigid;
  private wounds: Rigid;
  private wSpot = new Float64Array(7);
  private wN = new THREE.Vector3();
  private wX = new THREE.Vector3();
  private wY = new THREE.Vector3();
  private wM = new THREE.Matrix4();
  private wB = new THREE.Matrix4();
  private wS = new THREE.Matrix4();
  private wT = new THREE.Matrix4();
  private holsterGun: THREE.Matrix4;
  private traits = new Map<number, Traits>();
  private gear = new PeopleGear();
  private anim = new PeopleAnim();
  private live = new Map<number, Live>();
  private time = 0;
  private last = 0;
  private dt = 0;
  private frame = 0;
  private camPos = new THREE.Vector3();
  private haveCam = false;

  // scratch
  private block = new Float32Array(STRIDE * 16);
  private W: THREE.Matrix4[] = Array.from({ length: NBONES }, () => new THREE.Matrix4());
  private Rq: THREE.Quaternion[] = Array.from({ length: NBONES }, () => new THREE.Quaternion());
  private rot = new Float32Array(NBONES * 3);
  private ikSet = new Uint8Array(NBONES);
  private off = new Float32Array(NBONES * 3);
  private e = new THREE.Euler();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private M = new THREE.Matrix4();
  private M2 = new THREE.Matrix4();

  private frustum = new THREE.Frustum();
  private projView = new THREE.Matrix4();
  private cullSphere = new THREE.Sphere();
  private cullOn = false;
  /** People skipped by the view cull this frame (perf overlay). */
  culled = 0;

  constructor(private readonly camera?: THREE.Camera, max = 160) {
    const t0 = performance.now();
    const body = makeBodyMaterial(false);
    const bodyFar = makeBodyMaterial(false, true);
    const skirtMat = makeBodyMaterial(true);
    const hairMat = makeHairMaterial();
    const jobs: PeopleJob[] = [];
    const specs: BodySpec[] = [];
    for (const sex of [0, 1] as const) {
      const bt = makeBodyType(sex);
      this.types.push(bt);
      const spec = bodySpec(bt);
      specs.push(spec);
      const caps = [24, max, max];
      // The coarse body now; the detailed ones are sculpted in a worker and swapped in when ready.
      const far = buildBody(spec, 2);
      this.crowds.push(([0, 1, 2] as Lod[]).map((l) => new Crowd(far, l === 2 ? bodyFar : body, caps[l])));
      this.ready.push([false, false, true]);
      if (sex === 1) this.skirts.push([new Crowd(buildSkirt(bt, 0), skirtMat, 24), new Crowd(buildSkirt(bt, 1), skirtMat, max), new Crowd(buildSkirt(bt, 1), skirtMat, max)]);
      jobs.push({ kind: 'body', sex, lod: 1 });
      const styles: HairStyle[] = sex === 0 ? ['crop', 'side', 'curly', 'afro', 'slick', 'fringe', 'long', 'bun', 'rows'] : ['long', 'bob', 'bun', 'pony', 'waves', 'afro', 'curly', 'crop', 'braids', 'rows'];
      for (const st of styles) {
        this.hairs.set(`${sex}:${st}`, [new Rigid(new THREE.BufferGeometry(), hairMat, 32), new Rigid(new THREE.BufferGeometry(), hairMat, max)]);
        jobs.push({ kind: 'hair', sex, style: st, detail: 0.009, slot: 1 });
      }
    }
    for (const sex of [0, 1] as const) jobs.push({ kind: 'body', sex, lod: 0 });
    for (const [k] of this.hairs) {
      const [sex, style] = k.split(':');
      jobs.push({ kind: 'hair', sex: Number(sex) as 0 | 1, style: style as HairStyle, detail: 0.0045, slot: 0 });
    }
    this.startWorker(jobs, specs);
    // Named by level for the F3 draw breakdown (drawStats.ts).
    for (const row of [...this.crowds, ...this.skirts]) row.forEach((c, l) => (c.mesh.name = `body${l}`));
    for (const c of [...this.crowds.flat(), ...this.skirts.flat()]) this.group.add(c.mesh);
    for (const r of this.hairs.values()) for (const x of r) this.group.add(x.mesh);
    const hatMats: Record<HatKind, THREE.Material> = {
      police: makeGearMaterial(0, 0.7),
      beanie: makeGearMaterial(1, 0.9),
      helmet: makeGearMaterial(2, 0.6),
      cap: makeGearMaterial(3, 0.8),
    };
    for (const k of ['police', 'beanie', 'helmet', 'cap'] as HatKind[]) {
      const r = new Rigid(buildHat(k), hatMats[k], max);
      this.hats.set(k, r);
      this.group.add(r.mesh);
    }
    this.glasses = new Rigid(glassesGeo(this.types[0]), new THREE.MeshPhysicalMaterial({ color: 0x0c0c0e, roughness: 0.25, metalness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.2 }), max, false);
    this.group.add(this.glasses.mesh);
    const wm = weaponMaterial();
    for (const [id, model] of weaponModels()) {
      const body = new Rigid(model.body, wm, max);
      const moving = model.moving ? new Rigid(model.moving.geo, wm, max) : null;
      const toHand = gunToHand(model);
      const fromHand = toHand.clone().invert();
      this.weapons.set(id, { model, body, moving, toHand, fromHand, toHandL: mirrored(toHand), fromHandL: mirrored(fromHand) });
      this.group.add(body.mesh);
      if (moving) this.group.add(moving.mesh);
    }
    this.phone = new Rigid(phoneGeo(), wm, max);
    this.group.add(this.phone.mesh);
    // A sidearm in the hip holster: muzzle down, the grip out of the top towards the back.
    this.holsterGun = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0.013, 0, 1, 0, -0.058, 0, 0, 0, 1);
    this.holster = new Rigid(merge([box(0.045, 0.15, 0.07, 0, -0.06, 0, 0, 0.01), box(0.03, 0.05, 0.09, 0, 0.03, -0.01, -0.3, 0.008)]), makeGearMaterial(2, 0.45), max);
    this.group.add(this.holster.mesh);
    // gunshot wounds: flattened blobs on the body (a stain, a hole in it), up to 6 per person
    this.wounds = new Rigid(new THREE.SphereGeometry(1, 10, 6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42 }), Math.min(900, max * 6), false);
    this.wounds.mesh.renderOrder = 1;
    this.group.add(this.wounds.mesh);
    this.group.add(this.gear.group);
    // eslint-disable-next-line no-console
    console.info(`peopleHD: coarse bodies built in ${Math.round(performance.now() - t0)} ms`);
  }

  /** Per sex, per LOD: is the detailed geometry in? */
  private ready: boolean[][] = [];
  private hairReady = new Set<Rigid>();
  /** True once every detailed mesh has arrived (for tests / screenshots). */
  done = false;

  private receive(job: PeopleJob, geo: THREE.BufferGeometry): void {
    if (job.kind === 'body') {
      const c = this.crowds[job.sex][job.lod];
      if (c.mesh.geometry !== this.crowds[job.sex][2].mesh.geometry) c.mesh.geometry.dispose();
      c.mesh.geometry = geo;
      this.ready[job.sex][job.lod] = true;
    } else {
      const r = this.hairs.get(`${job.sex}:${job.style}`)![job.slot];
      r.mesh.geometry.dispose();
      r.mesh.geometry = geo;
      this.hairReady.add(r);
    }
  }

  private startWorker(jobs: PeopleJob[], specs: BodySpec[]): void {
    let left = jobs.length;
    const finish = () => {
      if (--left === 0) {
        this.done = true;
        // eslint-disable-next-line no-console
        console.info('peopleHD: detailed bodies ready');
      }
    };
    try {
      const w = new Worker(new URL('./peopleWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent) => {
        const { job, geo } = e.data as { job: PeopleJob; geo: PackedGeometry };
        this.receive(job, unpack(geo));
        finish();
        if (left === 0) w.terminate();
      };
      w.onerror = () => {
        w.terminate();
        this.buildHere(jobs.slice(jobs.length - left), specs, finish);
      };
      w.postMessage(jobs);
    } catch {
      this.buildHere(jobs, specs, finish);
    }
  }

  /** No worker: build one mesh per frame on the main thread. */
  private buildHere(jobs: PeopleJob[], specs: BodySpec[], finish: () => void): void {
    const next = () => {
      const job = jobs.shift();
      if (!job) return;
      this.receive(job, job.kind === 'body' ? buildBody(specs[job.sex], job.lod) : buildHair(specs[job.sex], job.style, job.detail, job.slot));
      finish();
      setTimeout(next, 0);
    };
    setTimeout(next, 0);
  }

  /** poseDead: this body is still settling, don't draw it this frame. */
  private hideBody = false;
  /** Shared time limit this frame for settling bodies first seen dead (performance.now() ms). */
  private settleUntil = 0;
  begin(): void {
    this.settleUntil = performance.now() + SETTLE_MS;
    const now = performance.now() / 1000;
    this.dt = this.last ? clamp(now - this.last, 0, 0.1) : 0;
    this.last = now;
    this.time += this.dt;
    this.frame++;
    this.culled = 0;
    for (const c of this.crowds.flat()) c.begin();
    for (const c of this.skirts.flat()) c.begin();
    heldGuns.length = 0;
    this.anim.frame(this.dt);
    if (this.camera) {
      this.camera.getWorldPosition(this.camPos);
      this.haveCam = true;
      // View cull (render only): people well outside the view are neither posed nor drawn.
      this.camera.updateMatrixWorld();
      this.frustum.setFromProjectionMatrix(this.projView.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
      this.cullOn = true;
    }
    // forget people not drawn for a while
    if (this.frame % 300 === 0) for (const [k, l] of this.live) if (this.time - l.seen > 10) this.live.delete(k);
  }

  /** The player isn't drawn this frame (the camera is at their head): the crowd still knows where they are. */
  notePlayerOnly(x: number, y: number, z: number, gun: boolean, fire: number): void {
    this.anim.notePlayer(x, y, z, gun, fire);
  }

  add(p: PersonDraw): void {
    const face = p.face ?? 7;
    let tr = this.traits.get(face);
    // the colours this person was built with (compared as numbers: no string per person per frame)
    const hat = p.hat ?? -1;
    if (!tr || tr.cols[0] !== p.shirt || tr.cols[1] !== p.pants || tr.cols[2] !== hat || tr.cols[3] !== p.skin || tr.wear !== p.wear) {
      tr = makeTraits(p);
      refineLook(tr, face);
      tr.gpu = Float32Array.from(tr.outfit);
      if (tr.face) packFace(tr.gpu, tr.face.morph);
      this.traits.set(face, tr);
      if (this.traits.size > 4000) this.traits.clear();
    }
    if (!this.haveCam) {
      this.camPos.set(p.x, p.y + 1.6, p.z + 5);
      this.haveCam = true;
    }
    const dist = this.camPos.distanceTo(this.v.set(p.x, p.y + 1, p.z));
    if (this.cullOn && face !== 424242 && !personInView(this.frustum, this.cullSphere, p.x, p.y, p.z, dist)) {
      this.culled++;
      // (still part of the crowd the people on screen glance at)
      if (p.pose !== 'dead') this.anim.noteCrowd(p.x, p.y, p.z);
      return;
    }
    let lod: Lod = bodyLod(dist, face === 424242);
    const crowd = this.crowds[tr.sex];
    if (lod === 0 && crowd[0].count >= crowd[0].cap) lod = 1;
    const ready = this.ready[tr.sex];
    if (lod === 0 && !ready[0]) lod = 1;
    if (lod === 1 && !ready[1]) lod = 2;
    if (crowd[lod].count >= crowd[lod].cap) return;

    // gait phase: our own, with a stride that lengthens with speed
    let lv = this.live.get(face);
    if (!lv) {
      lv = { ph: tr.seed, seen: this.time, fire: 0, shotT: -9, shots: 0, spin: tr.seed * 6, spinV: 0, mir: false };
      this.live.set(face, lv);
    }
    lv.seen = this.time;
    if (face === 424242) this.anim.notePlayer(p.x, p.y, p.z, p.gun && p.weapon !== 'fists', p.fire ?? 0);
    else if (p.pose !== 'dead') this.anim.noteCrowd(p.x, p.y, p.z);
    // shots: the muzzle timer jumps up on every shot
    const fire = p.fire ?? 0;
    if (fire > lv.fire + 1e-4) {
      lv.shotT = this.time;
      lv.shots++;
    }
    lv.fire = fire;
    const firing = this.time - lv.shotT < 0.12;
    lv.spinV = firing ? Math.min(42, lv.spinV + this.dt * 160) : Math.max(0, lv.spinV - this.dt * 30);
    lv.spin = (lv.spin + lv.spinV * this.dt) % TAU;
    this.lv = lv;

    this.anim.eyeYaw = this.anim.eyePitch = 0;
    if (p.dance) this.poseDance(p, tr);
    else if (p.seat) this.poseSeat(p, tr);
    else this.poseLod(p, tr, dist, face);
    if (this.hideBody) {
      // still settling (poseDead): not drawn yet, and fully posed next frame
      this.hideBody = false;
      lv.seen = this.time;
      const sx = this.anim.peek(face);
      if (sx) sx.skip = 0;
      return;
    }
    // outfit after the bones
    this.block.set(tr.gpu ?? tr.outfit, NBONES * 16);
    // the eyes' turn and blinks in the head bone's spare row (near bodies: the eyeball's paint reads it)
    if (lod === 0) packEyes(eyeLook(this.anim.eyeYaw, this.anim.eyePitch, this.time, tr.seed, p.pose === 'dead', this.eyes), this.block, B.head);
    crowd[lod].push(this.block);
    if (tr.sex === 1 && tr.skirt) this.skirts[0][lod].push(this.block);
    this.attachments(p, tr, lod, dist);
  }

  end(): void {
    for (const c of this.crowds.flat()) c.end();
    for (const c of this.skirts.flat()) c.end();
    for (const r of this.hairs.values()) for (const x of r) x.end();
    for (const r of this.hats.values()) r.end();
    for (const r of this.weapons.values()) {
      r.body.end();
      r.moving?.end();
    }
    this.glasses.end();
    this.phone.end();
    this.holster.end();
    this.wounds.end();
    this.gear.end();
  }

  /** The sim's hit event: a round hit this person (part), travelling (dx, dz). */
  noteHit(face: number, part: string, dx: number, dz: number, sev = 0): void {
    this.anim.hit(face, part, dx, dz, sev);
  }
  /**
   * Something hit a body that's already down (renderer-detected: a tracer through it, a blast near
   * it; the sim doesn't report hits on the dead): it shifts and twitches where it was hit. Returns
   * false if this body has no ragdoll yet (not drawn).
   */
  noteCorpseHit(face: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, speed: number, reach: number): boolean {
    const st = this.anim.peek(face);
    if (!st || !st.rag) return false;
    return jolt(st.rag, x, y, z, dx, dy, dz, speed, reach) > 0;
  }
  /** Someone spoke (T / G dialogue): gestures for the length of the line. */
  noteSpeech(face: number, provoke = false): void {
    this.anim.speech(face, provoke);
  }
  /** A driver was pulled out here: whoever appears at this spot stumbles out. */
  noteEjected(x: number, z: number): void {
    this.ejX = x;
    this.ejZ = z;
    this.ejT = this.anim.time;
  }
  private ejX = 0;
  private ejZ = 0;
  private ejT = -9;

  // ------------------------------------------------------------ attachments

  private attachments(p: PersonDraw, tr: Traits, lod: Lod, dist: number): void {
    const head = this.skin(B.head, tr);
    // (hair out to 48 m whatever the body level: the coarse body has none of its own)
    if (tr.hair && (lod < 2 || dist < 48)) {
      const set = this.hairs.get(`${tr.sex}:${tr.hair}`);
      if (set) {
        const near = lod === 0 && set[0].count < 32 && this.hairReady.has(set[0]);
        const r = near ? set[0] : set[1];
        // (what covers the hair rides in the colour: the locks under a hat are left out)
        const g = tr.look ? tr.look.gear : 0;
        const cover = hairCover(tr.hat, (g & GEAR.hood) !== 0, (g & GEAR.hardhat) !== 0);
        hairEnc.copy(tr.hairCol);
        hairEnc.r += 2 * cover;
        if (this.hairReady.has(r)) r.push(head, hairEnc);
      }
    }
    if (tr.hat) this.hats.get(tr.hat)!.push(head, tr.hatCol);
    if (tr.glasses && dist < 25 && !(p.pose === 'dead' && p.deadTime > 0.5)) this.glasses.push(head);
    const hand = this.W[B.wrR];
    const law = tr.outfit[23] > 0;
    const held = this.inHand(p, tr);
    if (held) this.drawHeld(held, this.lv.mir ? this.W[B.wrL] : hand, dist, this.lv.mir);
    if (p.pose === 'phone' || (this.anim.texting && !p.seat)) this.phone.push(hand);
    if (law && tr.outfit[23] !== 3) {
      // holster on the right hip, with the sidearm in it unless it's in the hand
      this.M.copy(this.W[B.pelvis]).multiply(this.M2.makeTranslation(-0.175 * tr.build, -0.07, 0.0));
      this.holster.push(this.M, col.setHex(0x0e0e0e));
      if (held?.model.cls !== 'pistol' && dist < 30) {
        const pg = this.weapons.get('pistol')!;
        this.M.multiply(this.holsterGun);
        pg.body.push(this.M);
        pg.moving?.push(this.M);
      }
    }
    if (tr.look && !(p.pose === 'dead' && tr.look.gear & 0x18)) this.gear.push(tr.look, (b) => this.skin(b, tr), lod, dist);
    if (p.wounds && p.wounds.n > 0 && dist < WOUND_DRAW) this.drawWounds(p.wounds, tr, p.wounds.lastT + (p.hitAge ?? 60));
  }

  /** Gunshot wounds: a dark hole in a stain that soaks outwards, stuck to the body part that was hit. */
  private drawWounds(ws: WoundSet, tr: Traits, now: number): void {
    const n = Math.min(ws.n, WOUND_SLOTS);
    for (let i = 0; i < n; i++) {
      const w = ws.w[i];
      const sp = woundSpot(w, this.wSpot);
      const b = sp[0];
      const age = now - w.t;
      // bone frame (with this person's build) -> the spot on the surface, facing out
      this.wN.set(sp[4], sp[5], sp[6]);
      this.wX.set(0, 1, 0).cross(this.wN);
      if (this.wX.lengthSq() < 1e-6) this.wX.set(1, 0, 0);
      this.wX.normalize();
      this.wY.crossVectors(this.wN, this.wX);
      this.wM.makeBasis(this.wX, this.wY, this.wN).setPosition(sp[1], sp[2], sp[3]);
      this.wB.copy(this.W[b]).multiply(this.boneScale(b, tr)).multiply(this.wM);
      const r = stainRadius(w, age);
      this.wS.makeScale(r, r * 0.85, 0.012).setPosition(0, 0, -0.003);
      this.wounds.push(this.wT.multiplyMatrices(this.wB, this.wS), STAIN);
      this.wS.makeScale(0.013, 0.013, 0.012).setPosition(0, 0, 0.004);
      this.wounds.push(this.wT.multiplyMatrices(this.wB, this.wS), HOLE);
    }
  }

  /** Which weapon this person holds (null: none / fists). */
  private heldId(p: PersonDraw): HeldId | null {
    if (!p.gun || p.weapon === 'fists') return null;
    return p.weapon ?? legacyWeapon(p.gunSize);
  }

  /** The weapon in the hand, if it's out (officers keep a pistol holstered until they aim). */
  private inHand(p: PersonDraw, tr: Traits): HeldMesh | null {
    const id = this.heldId(p);
    if (!id) return null;
    const hm = this.weapons.get(id)!;
    const law = tr.outfit[23] > 0;
    if (law && (p.pose === 'dead' || (p.pose !== 'aim' && hm.model.cls === 'pistol'))) return null;
    return hm;
  }

  /** Offset of a weapon's moving part along the bore (slide, pump) for the current person. */
  private travel(m: WeaponModel): number {
    const t = this.time - this.lv.shotT;
    if (!m.moving || t < 0 || t > 0.7) return 0;
    if (m.moving.kind === 'slide') return -0.027 * smooth(0, 0.008, t) * (1 - smooth(0.02, 0.075, t));
    if (m.moving.kind === 'pump') return -0.085 * (smooth(0.18, 0.3, t) - smooth(0.34, 0.48, t));
    return 0;
  }

  private G = new THREE.Matrix4();
  private L = new THREE.Matrix4();
  private drawHeld(hm: HeldMesh, hand: THREE.Matrix4, dist: number, left = false): void {
    const G = this.G.copy(hand).multiply(left ? hm.toHandL : hm.toHand);
    const m = hm.model;
    hm.body.push(G);
    if (hm.moving && m.moving) {
      const mv = m.moving;
      const L = this.L;
      if (mv.kind === 'slide' || mv.kind === 'pump') L.makeTranslation(0, 0, this.travel(m));
      else {
        const t = this.time - this.lv.shotT;
        const a = mv.kind === 'barrels' ? this.lv.spin : (this.lv.shots + smooth(0.0, 0.09, t) - 1) * (TAU / 6);
        const ax = mv.axis ?? [0, 0, 0];
        L.makeRotationZ(a).setPosition(ax[0], ax[1], ax[2]);
      }
      this.M.copy(G).multiply(L);
      hm.moving.push(this.M);
    }
    if (m.cls === 'bat' || m.cls === 'knife' || dist > 150) return;
    const e = G.elements;
    const mz = this.v.set(m.muzzle[0], m.muzzle[1], m.muzzle[2]).applyMatrix4(G);
    const ej = m.eject ? this.s.set(m.eject[0], m.eject[1], m.eject[2]).applyMatrix4(G) : mz;
    const sc = 1 / len3(e[8], e[9], e[10]);
    heldGuns.push({
      id: m.id, mx: mz.x, my: mz.y, mz: mz.z,
      fx: e[8] * sc, fy: e[9] * sc, fz: e[10] * sc,
      ux: e[4] * sc, uy: e[5] * sc, uz: e[6] * sc,
      lx: e[0] * sc, ly: e[1] * sc, lz: e[2] * sc,
      ex: ej.x, ey: ej.y, ez: ej.z,
    });
  }

  /** Skin matrix of a bone for the current person (W * scale * bindInverse). */
  private skinM = new THREE.Matrix4();
  private skin(b: number, tr: Traits): THREE.Matrix4 {
    return this.skinM.copy(this.W[b]).multiply(this.boneScale(b, tr)).multiply(this.types[tr.sex].bindInv[b]);
  }
  private scaleM = new THREE.Matrix4();
  private boneScale(b: number, tr: Traits): THREE.Matrix4 {
    return proportionScale(b, tr.look, this.boneScale0(b, tr));
  }
  private boneScale0(b: number, tr: Traits): THREE.Matrix4 {
    const w = tr.build;
    switch (b) {
      case B.pelvis: return this.scaleM.makeScale(lerp(1, w, 0.7), 1, lerp(1, tr.belly, 0.4));
      case B.spine: return this.scaleM.makeScale(lerp(1, w, 0.85) * lerp(1, tr.belly, 0.3), 1, tr.belly);
      case B.chest: return this.scaleM.makeScale(w, 1, lerp(1, w, 0.6) * lerp(1, tr.belly, 0.25));
      // the measured head: breadth, face height and length over the base sculpt's (absolute sizes: the
      // whole person is scaled by their height at the root, and heads hardly grow with stature)
      case B.head: return tr.face ? this.scaleM.makeScale(tr.face.head[0] / tr.height, tr.face.head[1] / tr.height, tr.face.head[2] / tr.height) : this.scaleM.makeScale(tr.headS * tr.headW, tr.headS * tr.headH, tr.headS);
      case B.neck: return tr.face ? this.scaleM.makeScale(tr.face.neck / tr.height, 1, tr.face.neck / tr.height) : this.scaleM.identity();
      case B.shL: case B.shR: case B.elL: case B.elR: return this.scaleM.makeScale(lerp(1, w, 0.8), 1, lerp(1, w, 0.8));
      case B.hipL: case B.hipR: return this.scaleM.makeScale(lerp(1, w, 0.6) * (tr.thigh ?? 1), 1, lerp(1, w, 0.6) * (tr.thigh ?? 1));
      default: return this.scaleM.identity();
    }
  }

  // ------------------------------------------------------------ posing

  private setR(b: number, x: number, y: number, z: number): void {
    this.rot[b * 3] = x;
    this.rot[b * 3 + 1] = y;
    this.rot[b * 3 + 2] = z;
  }
  private addR(b: number, x: number, y: number, z: number): void {
    this.rot[b * 3] += x;
    this.rot[b * 3 + 1] += y;
    this.rot[b * 3 + 2] += z;
  }

  private lv!: Live;
  private gP = new THREE.Vector3();
  private gF = new THREE.Vector3();
  private gU = new THREE.Vector3();
  private gL = new THREE.Vector3();
  private chestM = new THREE.Matrix4();
  private tmpM = new THREE.Matrix4();

  /** Root (person) frame -> chest frame, from the current pelvis / spine / chest rotations. */
  private chestInverse(pelX: number): THREE.Matrix4 {
    const m = this.chestM.identity();
    for (const b of [B.pelvis, B.spine, B.chest]) {
      this.q.setFromEuler(this.e.set(this.rot[b * 3], this.rot[b * 3 + 1], this.rot[b * 3 + 2], 'XYZ'));
      this.tmpM.compose(this.v.set(this.off[b * 3] + (b === B.pelvis ? pelX : 0), this.off[b * 3 + 1], this.off[b * 3 + 2]), this.q, this.s.set(1, 1, 1));
      m.multiply(this.tmpM);
    }
    return m.invert();
  }

  /**
   * Level of detail for the animation: within LOD_FULL m everyone is posed every frame; further out
   * every 2nd frame (every 3rd past LOD_THIRD m), staggered across people. In between, the last
   * pose's world bone matrices are carried along rigidly with the body (moved and turned with it),
   * which at that distance can't be told apart from a fresh pose.
   */
  private poseLod(p: PersonDraw, tr: Traits, dist: number, face: number): void {
    const every = face === 424242 || dist < LOD_FULL ? 1 : dist < LOD_THIRD ? 2 : 3;
    const st = this.anim.peek(face);
    const lodKey = p.pose + (p.gun ? 'g' : '') + ((p.mugged ?? 0) > 0 ? 'H' : '') + (p.act ?? '') + (p.mode ?? '');
    const W = this.W;
    if (st && st.local && every > 1 && st.skip > 0 && st.lodKey === lodKey && this.anim.time - st.seen < 0.2) {
      st.skip--;
      st.skipDt += this.dt;
      const R = st.lodRoot;
      const dh = p.heading - R[3];
      const c = Math.cos(dh), sn = Math.sin(dh);
      const D = this.lodD.makeRotationY(dh);
      D.setPosition(p.x - (c * R[0] + sn * R[2]), p.y - R[1], p.z - (-sn * R[0] + c * R[2]));
      for (let b = 0; b < NBONES; b++) W[b].fromArray(st.local, b * 16).premultiply(D);
      this.writeBlock(this.types[tr.sex], tr);
      return;
    }
    // a full update covers the frames skipped since the last one
    const extra = st ? st.skipDt : 0;
    this.dt += extra;
    this.pose(p, tr, dist);
    this.dt -= extra;
    const s2 = st ?? this.anim.peek(face);
    if (!s2) return;
    s2.skipDt = 0;
    s2.lodKey = lodKey;
    if (every === 1) {
      s2.skip = 0;
      return;
    }
    // first time out here: stagger people so their full updates fall on different frames
    s2.skip = s2.local ? every - 1 : face % every;
    const loc = (s2.local ??= new Float32Array(NBONES * 16));
    for (let b = 0; b < NBONES; b++) W[b].toArray(loc, b * 16);
    s2.lodRoot[0] = p.x;
    s2.lodRoot[1] = p.y;
    s2.lodRoot[2] = p.z;
    s2.lodRoot[3] = p.heading;
  }
  private lodD = new THREE.Matrix4();

  private pose(p: PersonDraw, tr: Traits, dist: number): void {
    const bt = this.types[tr.sex];
    const J = bt.joints;
    const t = this.time + tr.seed * 100;
    this.rot.fill(0);
    this.ikSet.fill(0);
    const off = this.off;
    for (let b = 0; b < NBONES; b++) {
      const pa = PARENT[b];
      for (let k = 0; k < 3; k++) off[b * 3 + k] = J[b * 3 + k] - (pa >= 0 ? J[pa * 3 + k] : 0);
    }
    // broader people: shoulders and hips a little wider
    off[B.shL * 3] *= lerp(1, tr.build, 0.8);
    off[B.shR * 3] *= lerp(1, tr.build, 0.8);
    off[B.hipL * 3] *= lerp(1, tr.build, 0.5);
    off[B.hipR * 3] *= lerp(1, tr.build, 0.5);
    applyProportions(off, tr.look);

    const fem = tr.sex;
    const pose = p.pose;
    const face = p.face ?? 7;
    const player = face === 424242;
    const dt = this.dt;
    const look = tr.look;
    const age = tr.outfit[29];
    const mode = p.mode ?? '';
    const guard = mode === 'fight' && (pose === 'watch' || pose === 'punch') && !p.gun;
    const hands = (p.mugged ?? 0) > 0 && pose !== 'dead' && pose !== 'cower';
    const act = p.act && pose !== 'dead' ? p.act : '';
    // idle fidgets (people standing about with nothing in their hands)
    const st0 = this.anim.get(face, tr.seed);
    // wounds (hurtPose.ts): how the hurt move; their hands only when no other pose has the arms
    const hin = this.hin;
    hin.leg = ownSide(p.hurtLeg);
    hin.limp = p.limp ?? 0;
    hin.arm = ownSide(p.hurtArm);
    hin.torso = p.hurtTorso ?? 0;
    hin.head = !!p.hurtHead;
    hin.run = st0.go.run;
    hin.t = t;
    hin.seed = tr.seed;
    hin.gun = p.gun ? this.inHand(p, tr) !== null : false;
    hin.gunSide = -1;
    hin.armsBusy = (pose !== 'walk' && pose !== 'watch') || hands || act !== '' || guard || (p.reload ?? -1) >= 0;
    const ho = hurtPose(hin, this.ho);
    this.lv.mir = hin.gun && ho.gunSide > 0;
    const idleNow = pose === 'walk' && !p.gun && !hands && !act && st0.go.amt < 0.25 && !player && mode !== 'flee' && mode !== 'call' && this.anim.time - st0.hitT > 8 && !ho.on;
    stepFidget(st0.fidget, dt, idleNow, !!look && (look.gear & 0x6) !== 0, 1 - (look?.curious ?? 0.5), tr.outfit[23] === 0);
    const fk = st0.fidget.kind;
    const talking = this.anim.time - st0.speechT < 3.6;
    const key = pose + (p.gun ? 'g' : '') + (guard ? 'G' : '') + (hands ? 'H' : '') + act + (idleNow ? 'f' + fk : '') + (talking ? 'T' : '') + ((p.reload ?? -1) >= 0 ? 'R' : '') + (ho.sig ? 'W' + ho.sig : '');
    const st = this.anim.begin(face, tr.seed, key, dt, player);
    const dead = pose === 'dead';
    if (dead) {
      this.poseDead(p, tr, st, dist);
      return;
    }
    if (st.rag) {
      // getting up from a fall: blend everything (legs too) out of the lying pose
      st.gait.hy = st.rag.p[1];
      st.rag = null;
      st.gait.init = false;
      // knocked down and alive: a slower get-up through a crouch (dead-and-revived keeps the quick blend)
      const knocked = p.knock !== undefined;
      this.anim.kick(knocked ? 1.0 : 0.7, true);
      if (knocked) {
        st.upT = 0;
        st.crouch = 1;
      }
    }
    if (st.upT < 9) st.upT += dt;
    // a driver dragged out of a car: stumbles out, arms flung out, catching their balance
    if (!st.has && this.anim.time - this.ejT < 1 && len2(p.x - this.ejX, p.z - this.ejZ) < 2.5) st.ejectT = this.anim.time;
    // reactions: a health drop the sim didn't announce is a hit from the player's side (or unseen)
    if (p.health !== undefined) {
      if (st.health >= 0 && p.health < st.health - 0.5 && this.anim.time - st.hitT > 0.25) {
        const pl = this.anim.player;
        const dx = p.x - pl.x, dz = p.z - pl.z;
        this.anim.hit(face, 'torso', this.anim.havePlayer && len2(dx, dz) < 60 ? dx : -Math.sin(p.heading), this.anim.havePlayer && len2(dx, dz) < 60 ? dz : -Math.cos(p.heading));
      }
      st.health = p.health;
    }
    // ---- gait: feet planted in the world, legs solved to them after the pelvis is placed
    const h = tr.height;
    const bd = this.bd;
    const thigh = len3(off[B.kneeL * 3], off[B.kneeL * 3 + 1], off[B.kneeL * 3 + 2]);
    const shin = len3(off[B.ankL * 3], off[B.ankL * 3 + 1], off[B.ankL * 3 + 2]);
    const old = clamp((age - 0.7) / 0.3, 0, 1);
    bd.thigh = thigh * h;
    bd.shin = shin * h;
    bd.ankleH = (J[B.ankL * 3 + 1] + 0.005) * h;
    bd.hipDrop = -off[B.hipL * 3 + 1] * h;
    bd.hipHalfW = off[B.hipL * 3] * h;
    bd.heelY = -(J[B.ankL * 3 + 1] - 0.007) * h;
    bd.heelZ = -0.05 * h;
    bd.ballY = (off[B.toeL * 3 + 1] - 0.012) * h;
    bd.ballZ = off[B.toeL * 3 + 2] * h;
    bd.stanceW = (off[B.hipL * 3] + 0.012 + tr.seed * 0.035 - fem * 0.012) * h * (1 + st.crouch * 0.6);
    bd.toeOut = (0.07 + ((tr.seed * 7.31) % 1) * 0.12 - fem * 0.03) * (1 + st.crouch);
    bd.strideK = (look?.walk.stride ?? 1) * (1 - old * 0.22) * ho.stride;
    bd.sway = (look?.walk.sway ?? 1) * lerp(1, 1.45, fem);
    bd.stagger = (((tr.seed * 3.7) % 1) - 0.5) * 0.14 + st.crouch * 0.12;
    // getting up: still crouched as the body comes off the ground, then up
    const rising = st.upT < 1.3 ? 1 - smooth(0.45, 1.3, st.upT) : 0;
    const crouchT = Math.max(pose === 'cower' ? 1 : guard ? 0.18 : act === 'vault' ? 0.75 : 0, rising);
    st.crouch += (crouchT - st.crouch) * (1 - Math.exp(-dt / (player ? 0.1 : 0.2)));
    const gin = this.gin;
    gin.x = p.x;
    gin.y = p.y;
    gin.z = p.z;
    gin.dt = dt;
    gin.crouch = st.crouch;
    gin.limp = p.limp ?? 0;
    gin.limpSide = tr.seed < 0.5 ? 1 : -1;
    if (ho.limp > 0) {
      gin.limp = ho.limp;
      gin.limpSide = ho.limpSide;
    }
    gin.quick = player;
    gin.turnRate = mode === 'flee' ? 16 : guard ? 14 : 0;
    // getting into a car: turn to the door, then back to face the way the car faces as you sit
    let actU = 0;
    gin.heading = p.heading;
    if (act === 'enter' || act === 'jack') {
      actU = clamp(p.actT ?? 0, 0, 1);
      const face2 = actU < (act === 'jack' ? 0.75 : 0.45) ? 1 : 1 - smooth(act === 'jack' ? 0.75 : 0.45, 1, actU);
      gin.heading = p.heading - (Math.PI / 2) * face2 * 0.8;
      gin.quick = false;
      gin.turnRate = 14;
    }
    this.setFloor(p.x, p.y, p.z);
    const go = st.go;
    stepGait(st.gait, bd, gin, this.groundFn, go);
    // ---- upper body over the gait
    const flee = mode === 'flee' ? 1 : 0;
    this.anim.upper(this.rot, go, look, age, fem, tr.build, t, flee);
    this.anim.style(this.rot, look, go.amt);
    // posture: slouch keeps the eyes level
    if (look) {
      this.addR(B.spine, look.slouch * 0.35, 0, 0);
      this.addR(B.chest, look.slouch * 0.6, 0, 0);
      this.addR(B.neck, look.slouch * 0.45, 0, 0);
      this.addR(B.head, -look.slouch * 1.25, 0, 0);
    }
    const amt = go.amt;
    const run = go.run;
    const idle = 1 - amt;
    let pelX = go.sway / h;
    let pelY = 0;
    let pelZ = 0;
    if (ho.on) {
      // hunched over a wound, leaning off it, the head hanging / tilted; a hurt leg dips the hips as it
      // takes the weight (a hop-skip off the good one running); arms that don't swing
      const hk = ho.hunch, ln = ho.lean;
      this.addR(B.spine, hk * 0.5, 0, -ln * 0.6);
      this.addR(B.chest, hk * 0.45, 0, -ln * 0.4);
      this.addR(B.neck, -hk * 0.3 + ho.headDrop * 0.4, 0, ln * 0.3 - ho.headRoll * 0.4);
      this.addR(B.head, -hk * 0.3 + ho.headDrop * 0.6, 0, ln * 0.4 - ho.headRoll * 0.6);
      pelX += ho.stagger / h;
      if (ho.limp > 0 && amt > 0.01) pelY += (limpDip(hurtStance(go.ph, go.duty, ho.limpSide), hurtStance(go.ph, go.duty, -ho.limpSide), ho.limp, run) * amt) / h;
      for (let k = 0; k < 2; k++) {
        const sw = ho.swing[k];
        if (sw >= 1) continue;
        const sb = k === 0 ? B.shL : B.shR, eb = k === 0 ? B.elL : B.elR;
        this.rot[sb * 3] *= sw;
        this.rot[sb * 3 + 1] *= sw;
        this.rot[eb * 3] = lerp(-0.12, this.rot[eb * 3], sw);
      }
    }
    // fleeing: glance back over the shoulder now and then
    let extraYaw = clamp(wrap(p.heading - go.heading), -1, 1) * 0.6;
    if (flee) {
      st.lookBackT -= dt;
      if (st.lookBackT < 0) {
        st.lookBack = st.lookBack ? 0 : tr.seed < 0.5 ? 1 : -1;
        st.lookBackT = st.lookBack ? 0.55 : 1.2 + ((this.anim.time * 0.37 + tr.seed) % 1) * 2;
      }
    } else st.lookBack = 0;
    st.acc += ((st.lookBack ? 1 : 0) - st.acc) * (1 - Math.exp(-dt / 0.12));
    if (st.acc > 0.01) {
      const lb = (tr.seed < 0.5 ? 1 : -1) * st.acc;
      extraYaw += lb * 1.1;
      this.addR(B.chest, 0, lb * 0.35, 0);
      this.addR(B.spine, 0, lb * 0.15, 0);
    }
    const aimingHead = pose === 'aim' || pose === 'punch' || guard || hands;
    if (!aimingHead) {
      const wander = fk === Fidget.LookAround ? 1.8 : pose === 'phone' ? 0.5 : 1 - amt * 0.6;
      const aware = mode === 'watch' || mode === 'call' ? 0.6 : 0;
      this.anim.gazeAt(this.rot, look, p.x, p.y, p.z, go.heading, amt, dt, player ? 0 : wander, aware, extraYaw);
    } else this.addR(B.neck, 0, extraYaw * 0.5, 0);
    this.lv.ph = go.ph;
    // ---- poses
    const chestLocal = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const sh = (s: number) => new THREE.Vector3(off[(s > 0 ? B.shL : B.shR) * 3], off[(s > 0 ? B.shL : B.shR) * 3 + 1], off[(s > 0 ? B.shL : B.shR) * 3 + 2]);
    const upLen = off[B.elL * 3 + 1] * -1;
    const foLen = off[B.wrL * 3 + 1] * -1;
    const armIK = (s: number, target: THREE.Vector3, pole: THREE.Vector3, fingers?: THREE.Vector3, thumb?: THREE.Vector3) => {
      const o = s > 0 ? 0 : 5;
      const qU = this.Rq[B.shL + o];
      const flex = ikArm(sh(s), target, pole, upLen, foLen, qU);
      this.ikSet[B.shL + o] = 1;
      this.setR(B.elL + o, -flex, 0, 0);
      if (fingers && thumb) {
        // wrist: hand world (chest-frame) orientation = basis(fingers, thumb)
        const qHand = basis(fingers, thumb, new THREE.Quaternion());
        const qFore = qU.clone().multiply(this.q.setFromAxisAngle(this.v.set(1, 0, 0), -flex));
        this.Rq[B.wrL + o].copy(qFore.invert().multiply(qHand));
        this.ikSet[B.wrL + o] = 1;
      }
    };
    const fist = (s: number, k: number) => {
      const o = s > 0 ? 0 : 5;
      this.setR(B.knL + o, 0, 0, -s * 1.45 * k);
      this.setR(B.fiL + o, 0, 0, -s * 1.6 * k);
    };
    // reload (sim player.reload / NPC reloadT): progress 0..1 (a shotgun: the shell in hand), kind
    const rl = p.reload ?? -1;
    const rlKind = p.reloadKind ?? 'mag';
    /**
     * The off hand through a reload: off the gun to the old magazine, down to the pouch on the belt,
     * back up to seat a new one, then to the slide / charging handle to rack it. A pump gun: shell
     * by shell from the belt into the loading port; a revolver: thumb the cylinder out, to the
     * pouch for a speed loader and back. Writes the hand's target (chest frame) into c / fl / tl.
     */
    const reloadHand = (m: WeaponModel, Gc: THREE.Matrix4, c: THREE.Vector3, fl: THREE.Vector3, tl: THREE.Vector3) => {
      const well = RELOAD_WELL[m.id] ?? RELOAD_WELL.pistol!;
      const mx = this.lv.mir ? -1 : 1; // the gun in the left hand: the right hand reloads
      const W = chestLocal(well[0] * mx, well[1], well[2]).applyMatrix4(Gc);
      const Wb = chestLocal(well[0] * mx, well[1] - 0.09, well[2] - 0.02).applyMatrix4(Gc);
      const rack = RELOAD_RACK[m.id];
      const K = rack ? chestLocal(rack[0] * mx, rack[1], rack[2]).applyMatrix4(Gc) : W;
      const Kb = rack ? chestLocal(rack[0] * mx, rack[1], rack[2] - 0.07).applyMatrix4(Gc) : W;
      // the pouch: left front of the belt (person frame), into the chest frame
      const Ci = this.chestInverse(pelX);
      const pouch = chestLocal(0.13 * mx, J[B.pelvis * 3 + 1] + 0.04, 0.1).applyMatrix4(Ci);
      const fPouch = chestLocal(0, -1, 0.25).transformDirection(Ci);
      const tPouch = chestLocal(-0.3 * mx, 0, 1).transformDirection(Ci);
      const fGun = chestLocal(0, 0.2, 1).transformDirection(Gc);
      const tGun = chestLocal(0, 1, 0).transformDirection(Gc);
      // keyframes: [u, point, at the gun (1) or the pouch (0)]
      const keys: [number, THREE.Vector3, number][] =
        rlKind === 'shell'
          ? [[0, pouch, 0], [0.42, Wb, 1], [0.6, W, 1], [0.72, W, 1], [1, pouch, 0]]
          : rlKind === 'cyl'
            ? [[0, c, 1], [0.1, W, 1], [0.3, W, 1], [0.45, pouch, 0], [0.52, pouch, 0], [0.68, Wb, 1], [0.8, W, 1], [0.9, W, 1], [1, c, 1]]
            : [[0, c, 1], [0.08, W, 1], [0.13, Wb, 1], [0.3, pouch, 0], [0.37, pouch, 0], [0.56, Wb, 1], [0.66, W, 1], [0.72, W, 1], [0.82, K, 1], [0.88, Kb, 1], [0.94, K, 1], [1, c, 1]];
      let i = 0;
      while (i < keys.length - 2 && rl > keys[i + 1][0]) i++;
      const [u0, a, ga] = keys[i];
      const [u1, b, gb] = keys[i + 1];
      const k = smooth(u0, u1, clamp(rl, 0, 1));
      const g = lerp(ga, gb, k);
      c.copy(a).lerp(b, k);
      fl.copy(fPouch).lerp(fGun, g).normalize();
      tl.copy(tPouch).lerp(tGun, g).normalize();
    };
    /**
     * Hold a weapon: place the gun in the person's frame (aimed, shouldered, at the low ready, on
     * the hip or over the shoulder), then solve both arms so the shooting hand wraps the grip and
     * the support hand sits on the handguard / pump / foregrip / the other hand.
     */
    const holdGun = (hm: HeldMesh, mode: 'aim' | 'carry' | 'reload') => {
      const m = hm.model;
      const cls = m.cls;
      // the right arm hurt (hurtPose.ts): the same hold mirrored into the left hand
      const mx = this.lv.mir ? -1 : 1;
      const shoot = -mx;
      const addRm = (b: number, x: number, y: number, z: number) => this.addR(b, x, y * mx, z * mx);
      const eyeY = J[B.head * 3 + 1] + 0.07;
      const shY = J[B.shR * 3 + 1];
      const P = this.gP, Fw = this.gF, U = this.gU, L = this.gL;
      Fw.set(0, 0, 1);
      U.set(0, 1, 0);
      let poleR = chestLocal(-1, -1, 0);
      let poleL = chestLocal(1, -1, 0);
      let support = !!m.support;
      if (cls === 'pistol' && mode === 'aim') {
        // isosceles: both arms forward from the shoulders, the sights on the eye line
        P.set(-0.025, eyeY - 0.07 - m.sightY, 0.5);
        addRm(B.chest, 0.04, 0.03, 0);
        addRm(B.head, 0.06, 0, 0);
        poleR = chestLocal(-1, -0.8, -0.2);
        poleL = chestLocal(1, -0.8, -0.2);
      } else if (cls === 'pistol') {
        // low ready: two hands on the gun, muzzle down in front
        Fw.set(0.08, -0.7, 0.71).normalize();
        P.set(-0.04, shY - 0.33, 0.3);
        poleR = chestLocal(-1, -1, -0.3);
        poleL = chestLocal(1, -1, -0.3);
      } else if (cls === 'long' && mode === 'aim') {
        // cheek on the stock, the butt in the shoulder pocket, left side bladed forward
        addRm(B.chest, 0.03, -0.3, 0);
        addRm(B.neck, 0.05, 0.13, 0.05);
        addRm(B.head, 0.12, 0.15, 0.17);
        off[(mx > 0 ? B.shL : B.shR) * 3 + 2] += 0.05;
        P.set(-0.08, eyeY - 0.075 - m.sightY, 0.03 - m.butt);
        poleR = chestLocal(-1, -0.45, -0.2);
        poleL = chestLocal(0.25, -1, 0);
      } else if (cls === 'long') {
        // low ready: butt under the shoulder, muzzle down and in
        addRm(B.chest, 0.04, -0.18, 0);
        addRm(B.neck, 0, 0.09, 0);
        addRm(B.head, 0, 0.08, 0);
        Fw.set(0.25, -0.62, 0.75).normalize();
        P.set(-0.1, shY - 0.13, 0.05).addScaledVector(Fw, -m.butt);
        poleR = chestLocal(-1, -0.7, -0.3);
        poleL = chestLocal(0.4, -1, 0);
      } else if (cls === 'heavy') {
        // on the hip, leaning back against the weight
        addRm(B.spine, -0.07, 0, 0);
        addRm(B.chest, -0.03, -0.12, 0);
        addRm(B.neck, 0.08, 0.08, 0);
        Fw.set(0, mode === 'aim' ? 0.03 : -0.1, 1).normalize();
        P.set(-0.15, J[B.pelvis * 3 + 1] + 0.05, 0.27);
        poleR = chestLocal(-1, -0.6, -0.4);
        poleL = chestLocal(0.8, -0.6, 0.2);
      } else if (cls === 'launcher') {
        // the tube on the right shoulder, eye to the sight on its left
        addRm(B.chest, 0.02, -0.22, 0);
        addRm(B.neck, 0.1, 0.1, 0.08);
        addRm(B.head, 0.12, 0.12, 0.2);
        off[(mx > 0 ? B.shL : B.shR) * 3 + 2] += 0.04;
        if (mode !== 'aim') Fw.set(0, -0.06, 1).normalize();
        P.set(-0.16, shY + 0.075 - 0.115, 0.17);
        poleR = chestLocal(-0.7, -1, 0);
        poleL = chestLocal(0.4, -1, 0);
      } else {
        // a bat resting on the shoulder
        U.set(0.06, 0.62, -0.78).normalize();
        Fw.set(0, 0.78, 0.62);
        P.set(-0.13, shY - 0.2, 0.2);
        poleR = chestLocal(-1, -1, -0.2);
        support = false;
      }
      // the player aims up and down; NPCs aim level
      if (mode === 'aim' && p.aimPitch && cls !== 'bat') {
        const a = -clamp(p.aimPitch, -0.7, 0.7);
        const piv = this.s.set(J[B.shR * 3] * mx, shY, J[B.shR * 3 + 2]);
        P.sub(piv).applyAxisAngle(_x, a).add(piv);
        Fw.applyAxisAngle(_x, a);
        U.applyAxisAngle(_x, a);
      }
      // reloading: the gun comes up in front of the chest, mag well / loading port turned to the
      // off hand (a revolver points up to dump the empties, then down to load)
      const ru = rl;
      if (mode === 'reload' && (cls === 'pistol' || cls === 'long')) {
        const inK = smooth(0, 0.1, ru) * (1 - smooth(0.92, 1, ru));
        if (cls === 'pistol') {
          P.lerp(this.v.set(-0.02, shY - 0.2, 0.3), inK);
          let f = this.s.set(0.18, 0.42, 0.89);
          if (rlKind === 'cyl') {
            const up = smooth(0.05, 0.15, ru) * (1 - smooth(0.28, 0.38, ru));
            const down = smooth(0.32, 0.42, ru) * (1 - smooth(0.84, 0.94, ru));
            f = f.lerp(this.v.set(0.12, 0.95, 0.28), up).lerp(this.v.set(0.12, -0.7, 0.7), down);
          }
          Fw.lerp(f.normalize(), inK).normalize();
        } else {
          P.lerp(this.v.copy(P).add(this.s.set(0.02, 0.13, 0.08)), inK);
          Fw.lerp(this.s.set(0.18, 0.12, 1).normalize(), inK).normalize();
          // a pump gun rolls over to show its loading port
          if (rlKind === 'shell') U.applyAxisAngle(Fw, -0.75 * inK);
        }
        U.addScaledVector(Fw, -U.dot(Fw)).normalize();
      }
      // recoil: back and muzzle up, settling within a few frames
      const st = this.time - this.lv.shotT;
      if (st >= 0 && st < 0.5 && cls !== 'bat') {
        const k = Math.exp(-st / 0.07) * smooth(0, 0.012, st);
        const [kick, rise] = RECOIL[m.id] ?? [0.01, 0.03];
        P.addScaledVector(Fw, -kick * k);
        const ra = rise * k;
        const f0 = Fw.clone();
        Fw.multiplyScalar(Math.cos(ra)).addScaledVector(U, Math.sin(ra));
        U.multiplyScalar(Math.cos(ra)).addScaledVector(f0, -Math.sin(ra));
      }
      U.addScaledVector(Fw, -U.dot(Fw)).normalize();
      L.crossVectors(U, Fw);
      const Gc = this.G.makeBasis(L, U, Fw).setPosition(P);
      if (mx < 0) Gc.premultiply(MIRROR_X).multiply(MIRROR_X);
      Gc.premultiply(this.chestInverse(pelX));
      if (mx < 0) {
        poleR.x = -poleR.x;
        poleL.x = -poleL.x;
      }
      // a hurt support arm: a pistol one-handed, a long gun carried in the good hand
      if (hin.arm === -shoot && (cls === 'pistol' || mode !== 'aim')) support = false;
      // shooting hand
      const Hw = this.L.copy(Gc).multiply(mx < 0 ? hm.fromHandL : hm.fromHand);
      const he = Hw.elements;
      armIK(shoot, chestLocal(he[12], he[13], he[14]), poleR, chestLocal(-he[4], -he[5], -he[6]), chestLocal(he[8], he[9], he[10]));
      fist(shoot, cls === 'bat' ? 1 : 0.85);
      // support hand
      if (support && m.support) {
        const sp = m.support;
        const c = chestLocal(sp.c[0] * mx, sp.c[1], sp.c[2] + (m.moving?.kind === 'pump' ? this.travel(m) : 0)).applyMatrix4(Gc);
        const fl = chestLocal(sp.f[0] * mx, sp.f[1], sp.f[2]).transformDirection(Gc);
        const tl = chestLocal(sp.t[0] * mx, sp.t[1], sp.t[2]).transformDirection(Gc);
        if (mode === 'reload') reloadHand(m, Gc, c, fl, tl);
        const qL = basis(fl, tl, new THREE.Quaternion());
        c.sub(FIST_L.clone().setX(FIST_L.x * mx).applyQuaternion(qL));
        armIK(-shoot, c, poleL, fl, tl);
        fist(-shoot, 0.75);
      }
    };
    const hm = p.gun ? this.inHand(p, tr) : null;
    // the chest-frame origin is the chest joint; shoulders sit ~0.16 above it
    const fists = guard || (pose === 'punch' && !hm);
    if (fists && pose === 'punch' && st.t === 0) st.punchSide = -st.punchSide;
    const fid = idleNow && st.go.amt < 0.25 ? fk : Fidget.None;
    if (act === 'vault') {
      // vaulting (sim player.vault): hands planted on the top in front, leaning across it; the
      // knees tuck through the crouch (crouchT above)
      const plant = Math.sin(Math.PI * clamp(p.actT ?? 0, 0, 1));
      for (const s of SIDES) armIK(s, chestLocal(s * 0.2, -0.3 - plant * 0.18, 0.22 + plant * 0.12), chestLocal(s, -1, -0.2), chestLocal(0, -0.2, 1), chestLocal(-s * 0.2, 1, 0));
      fist(1, 0.1);
      fist(-1, 0.1);
      this.addR(B.spine, 0.3 * plant, 0, 0);
      this.addR(B.chest, 0.12 * plant, 0, 0);
    } else if (rl >= 0 && hm && hm.model.support && hm.model.cls !== 'bat' && hm.model.cls !== 'knife') {
      holdGun(hm, 'reload');
    } else if (hands && pose !== 'aim') {
      // held up at gunpoint: hands up by the head, open, palms to the gunman, elbows only half bent;
      // shoulders hunched, chin down, the face turned a little away; fast shallow breathing, a tremble
      const tw = Math.sin(t * 29) * 0.008 + Math.sin(t * 17.3) * 0.006;
      const br = Math.sin(t * 2 * Math.PI * 0.55);
      const away = tr.seed < 0.5 ? 1 : -1;
      // now and then the hands jerk a little higher ("don't shoot")
      const jerk = Math.pow(Math.max(0, Math.sin(t * 1.3 + tr.seed * 9)), 12);
      for (const s of SIDES) armIK(s, chestLocal(s * 0.36, 0.34 + tw * s + br * 0.008 + jerk * 0.06, 0.2 + jerk * 0.03), chestLocal(s, -0.9, -0.25), chestLocal(s * 0.12, 1, 0.08), chestLocal(-s, 0, 0.15));
      fist(1, 0.05);
      fist(-1, 0.05);
      this.addR(B.spine, -0.04 + br * 0.015, 0, 0);
      this.addR(B.chest, 0.08 + br * 0.012, 0, 0);
      this.addR(B.neck, 0.2, away * 0.12, 0);
      this.addR(B.head, 0.1 + tw * 2, away * 0.22, away * 0.05);
      pelY -= 0.025;
      pelZ -= 0.03;
    } else if (pose === 'aim' && hm) {
      holdGun(hm, 'aim');
    } else if (pose === 'aim') {
      const rifle = p.gunSize > 1.4;
      this.addR(B.chest, 0.02, rifle ? 0.18 : 0.08, 0);
      this.addR(B.neck, 0.05, rifle ? -0.12 : -0.05, 0);
      this.addR(B.head, 0.04, rifle ? -0.06 : -0.02, rifle ? 0.12 : 0);
      if (rifle) {
        armIK(-1, chestLocal(-0.09, 0.08, 0.24), chestLocal(-1, -0.6, -0.2), chestLocal(0.02, 0.02, 1), chestLocal(0, 1, 0));
        armIK(1, chestLocal(-0.02, 0.06, 0.5), chestLocal(1, -1, 0), chestLocal(-0.5, 0.35, 0.5), chestLocal(-0.3, 0.3, 1));
      } else {
        armIK(-1, chestLocal(-0.05, 0.14, 0.47), chestLocal(-1, -0.8, 0), chestLocal(0.05, 0.02, 1), chestLocal(0, 1, 0));
        armIK(1, chestLocal(-0.035, 0.115, 0.44), chestLocal(1, -1, 0), chestLocal(-0.55, -0.1, 0.8), chestLocal(-0.2, 1, 0.3));
      }
      fist(-1, 0.85);
      fist(1, 0.7);
    } else if (fists) {
      // a fighting guard: fists up by the chin, elbows in, bladed (left side forward), bouncing;
      // punches drive from the back foot through the hips and shoulders and snap back to the guard
      const pt = pose === 'punch' ? st.t : 9;
      const e = pt < 0.06 ? -0.2 * smooth(0, 0.06, pt) : pt < 0.15 ? lerp(-0.2, 1, smooth(0.06, 0.15, pt)) : pt < 0.2 ? 1 : 1 - smooth(0.2, 0.42, pt);
      const ps = st.punchSide; // +1 left jab, -1 right cross
      const bounce = Math.sin(t * 9) * 0.012;
      const turn = -0.28 + (ps < 0 ? 0.55 : 0.12) * Math.max(0, e);
      this.addR(B.pelvis, 0, turn * 0.4, 0);
      this.addR(B.spine, 0.12 + 0.06 * Math.max(0, e), turn * 0.3, 0);
      this.addR(B.chest, 0.08, turn * 0.5, 0);
      this.addR(B.neck, 0.1, -turn * 0.6, 0);
      this.addR(B.head, 0.05, -turn * 0.4, 0);
      for (const s of SIDES) {
        const ext = s === ps ? Math.max(0, e) : 0;
        const back = s === ps ? Math.min(0, e) : 0;
        const gx = s > 0 ? 0.12 : -0.07, gz = s > 0 ? 0.3 : 0.22;
        armIK(s, chestLocal(lerp(gx, -s * 0.02, ext), 0.27 + bounce - ext * 0.03, gz + ext * 0.33 + back * 0.08), chestLocal(s, -1, -0.2), chestLocal(-s * 0.15, 0.3 + ext * -0.3, 1), chestLocal(-s * 0.2, 1, 0));
        fist(s, 1);
      }
      pelY -= 0.01 + bounce * 0.5;
      pelZ += Math.max(0, e) * 0.045 / h;
    } else if (act === 'enter' || act === 'jack') {
      // the door: reach for the handle, pull it open (or reach in and drag the driver out), then
      // duck in, the car's sill at the knees
      const jack = act === 'jack';
      const u = actU;
      if (jack) {
        const reach = smooth(0, 0.22, u) * (1 - smooth(0.32, 0.62, u));
        const pull = smooth(0.3, 0.55, u) * (1 - smooth(0.66, 0.8, u));
        for (const s of SIDES) armIK(s, chestLocal(s * 0.12 - 0.08, 0.05 + reach * 0.12 - pull * 0.1, 0.22 + reach * 0.32 - pull * 0.05), chestLocal(s, -1, -0.3), chestLocal(0, 0.1, 1), chestLocal(-s, 0.3, 0));
        fist(1, 0.4 + pull * 0.6);
        fist(-1, 0.4 + pull * 0.6);
        this.addR(B.spine, 0.18 * reach - 0.28 * pull, 0, 0);
        this.addR(B.chest, 0.1 * reach - 0.1 * pull, 0.2 * pull, 0);
        pelZ -= pull * 0.12 / h;
      } else {
        const reach = smooth(0, 0.2, u) * (1 - smooth(0.36, 0.5, u));
        const pull = smooth(0.18, 0.36, u) * (1 - smooth(0.4, 0.55, u));
        armIK(-1, chestLocal(-0.06 + pull * 0.18, -0.12 + reach * 0.08, 0.25 + reach * 0.22 - pull * 0.2), chestLocal(-1, -1, -0.2), chestLocal(0.1, -0.2, 1), chestLocal(0.3, 1, 0));
        fist(-1, 0.5 + pull * 0.5);
        this.addR(B.spine, 0.1 * reach, 0, 0);
      }
      // ducking in: lower, lean forward, slide sideways into the seat (the car hides the rest)
      const duck = smooth(jack ? 0.78 : 0.5, 1, u);
      pelY -= duck * 0.32;
      pelX -= duck * 0.3 / h;
      this.addR(B.spine, duck * 0.35, 0, 0);
      this.addR(B.neck, duck * 0.3, 0, 0);
      if (duck > 0) armIK(1, chestLocal(0.2, 0.3, 0.28), chestLocal(1, -1, 0), chestLocal(-0.3, 0.6, 0.6), chestLocal(0, 1, 0));
    } else if (pose === 'phone') {
      // hand to the ear; the other hand talks (or holds the elbow); weight shifts and wandering eyes
      this.addR(B.head, 0.12, 0.05, -0.12);
      armIK(-1, chestLocal(-0.085, 0.31, 0.055), chestLocal(-1, -1, -0.2), chestLocal(0.25, 1, -0.15), chestLocal(0, 0, -1));
      fist(-1, 0.45);
      const g = Math.max(0, Math.sin(t * 1.7 + tr.seed * 9)) ** 2;
      if (tr.seed > 0.4) armIK(1, chestLocal(0.1 + 0.04 * Math.sin(t * 3.1), -0.12 + g * 0.12, 0.2 + g * 0.08), chestLocal(1, -1, -0.2), chestLocal(-0.2, 0.2, 1), chestLocal(0, 1, 0.2));
      else armIK(1, chestLocal(-0.06, -0.02, 0.16), chestLocal(1, -1, 0.1), chestLocal(-1, 0.1, 0.1), chestLocal(0, 0, 1));
    } else if (pose === 'watch' || fid === Fidget.CrossArms || fid === Fidget.HandsHips) {
      if (fid === Fidget.CrossArms || (fid !== Fidget.HandsHips && tr.watch === 0)) {
        // arms crossed
        armIK(1, chestLocal(-0.09, 0.04, 0.16), chestLocal(1, -1, 0.2), chestLocal(-1, 0.1, 0), chestLocal(0, 0, 1));
        armIK(-1, chestLocal(0.1, 0.07, 0.17), chestLocal(-1, -1, 0.2), chestLocal(1, -0.1, 0.1), chestLocal(0, 0, 1));
      } else {
        // hands on hips
        armIK(1, chestLocal(0.17 * tr.build, -0.3, 0.03), chestLocal(1, 0, -0.6), chestLocal(-0.3, -1, 0.4), chestLocal(0, -0.4, 1));
        armIK(-1, chestLocal(-0.17 * tr.build, -0.3, 0.03), chestLocal(-1, 0, -0.6), chestLocal(0.3, -1, 0.4), chestLocal(0, -0.4, 1));
      }
      this.addR(B.head, 0.03, 0, 0);
    } else if (fid === Fidget.Scratch || fid === Fidget.RubNeck) {
      const s = st.fidget.side;
      const w = Math.sin(t * 14) * 0.012;
      if (fid === Fidget.Scratch) armIK(s, chestLocal(s * 0.06 + w, 0.47, -0.04), chestLocal(s, 0.3, -0.2), chestLocal(-s * 0.4, 0.3, 0.5), chestLocal(0, 1, 0));
      else armIK(s, chestLocal(s * 0.03, 0.34 + w, -0.07), chestLocal(s, -0.2, -0.3), chestLocal(-s * 0.8, 0.2, 0), chestLocal(0, 1, 0));
      this.addR(B.neck, 0.12, 0, -s * 0.08);
      this.addR(B.head, 0.08, 0, -s * 0.06);
    } else if (fid === Fidget.Bag) {
      const s = st.fidget.side;
      armIK(s, chestLocal(s * 0.11, 0.19 + Math.sin(st.fidget.t * 3) * 0.02, 0.09), chestLocal(s, -1, -0.2), chestLocal(-s * 0.2, 1, 0.3), chestLocal(-s, 0, 0.2));
      fist(s, 0.8);
      this.addR(B.chest, 0, s * 0.1, s * 0.04);
    } else if (fid === Fidget.Watch) {
      armIK(1, chestLocal(0.03, 0.04, 0.3), chestLocal(1, -1, 0), chestLocal(-1, 0.15, 0.15), chestLocal(0, 1, 0));
      this.addR(B.neck, 0.18, 0.1, 0);
      this.addR(B.head, 0.25, 0.1, 0);
    } else if (fid === Fidget.Stretch) {
      for (const s of SIDES) armIK(s, chestLocal(s * 0.07, 0.5, -0.1), chestLocal(s, 0.3, -0.1), chestLocal(-s, 0.2, 0), chestLocal(0, 0, 1));
      this.addR(B.chest, -0.12, 0, 0);
      this.addR(B.head, -0.15, 0, 0);
    } else if (talking && !p.gun && pose === 'walk' && idle > 0.5) {
      // talking: beat gestures from the elbow, bigger and two-handed when provoked; nods
      const prov = st.provoke ? 1 : 0;
      const beat = Math.pow(Math.abs(Math.sin(t * 4.3)), 3) * (0.6 + 0.4 * Math.sin(t * 1.3));
      for (const s of SIDES) {
        if (s > 0 && !prov && tr.seed < 0.5) continue;
        armIK(s, chestLocal(s * 0.14 - (s > 0 ? 0 : 0.03), -0.1 + beat * (0.1 + prov * 0.08) + 0.03 * s, 0.24 + beat * 0.08 + prov * 0.06), chestLocal(s, -1, -0.2), chestLocal(-s * 0.4, 0.3 + beat * 0.3, 1), chestLocal(-s * 0.3, 1, 0.2));
        fist(s, prov ? 0.5 : 0.15);
      }
      this.addR(B.head, 0.04 * Math.sin(t * 5.1) - prov * 0.05, 0, 0);
      this.addR(B.spine, prov * 0.06, 0, 0);
    } else if (pose === 'walk' && hm && hm.model.cls !== 'knife') {
      // long guns at the low ready, heavy ones on the hip, the launcher on the shoulder, a bat over it
      holdGun(hm, 'carry');
    } else if (pose === 'walk' && hm) {
      // a pistol / knife / bat held down at the side (the left hand if the right arm is hurt)
      const mir = this.lv.mir;
      this.addR(mir ? B.shL : B.shR, -0.08, 0, 0);
      this.setR(mir ? B.elL : B.elR, -0.35 - run * 0.8, 0, 0);
      this.setR(mir ? B.wrL : B.wrR, 0.25, mir ? -0.3 : 0.3, 0);
      fist(mir ? 1 : -1, 0.8);
    } else if (pose === 'walk' && !hm && !hands && !act && !guard && !talking && !player && mode !== 'flee' && mode !== 'call' && mode !== 'fight' && !ho.on && rl < 0) {
      // rest habits (a hash per person, kept): what the hands do standing about or strolling: hang,
      // both in the pockets (a hoodie's pouch), one in a pocket, clasped in front, behind the back
      // (older men), or on the phone (looking down at it, the other hand cupping it)
      const hh = ((Math.imul(face, 2654435761) >>> 0) % 10007) / 10007;
      const topC = Math.round(tr.outfit[3]);
      const botC = Math.round(tr.outfit[7]);
      const pockets = !tr.skirt && botC !== 8;
      let habit = 0;
      if (look?.texting && hh > 0.45) habit = 5;
      else if (hh < 0.2) habit = topC === 4 || pockets ? 1 : 3;
      else if (hh < 0.32) habit = pockets ? 2 : 0;
      else if (hh < 0.32 + (fem ? 0.07 : 0.03) + age * 0.06) habit = 3;
      else if (!fem && age > 0.5 && hh > 0.86) habit = 4;
      if (fid === Fidget.Pockets) habit = topC === 4 || pockets ? 1 : 3;
      else if (fid === Fidget.Phone) habit = 5;
      const walkK = smooth(0.15, 0.55, go.amt);
      const w = (1 - smooth(0.1, 0.5, run)) * (habit === 3 ? 1 - walkK : 1);
      if (habit > 0 && w > 0.01) {
        const one = habit === 2 ? (hh * 7) % 1 < 0.5 ? 1 : -1 : 0;
        const b = tr.build;
        for (const s of SIDES) {
          if (habit === 2 && s !== one) continue;
          if (habit === 1 && topC === 4) {
            // the hoodie's front pouch
            this.blendArm(s, w, armIK, chestLocal(s * 0.075 * b, -0.235, 0.115 * b + 0.02), chestLocal(s, -1, -0.35), chestLocal(-s, -0.3, 0.05), chestLocal(0, 1, 0.1));
            fist(s, 0.3);
          } else if (habit === 1 || habit === 2) {
            // front trouser pockets: the hand in to the knuckles, the elbow out and back
            this.blendArm(s, w, armIK, chestLocal(s * 0.148 * b, -0.335, 0.07 * b), chestLocal(s, -0.35, -0.7), chestLocal(-s * 0.25, -1, 0.12), chestLocal(0, 0.1, 1));
            fist(s, 0.35);
          } else if (habit === 3) {
            // clasped in front, low
            this.blendArm(s, w, armIK, chestLocal(s * 0.035, -0.37, 0.125 * b + 0.01), chestLocal(s, -1, -0.15), chestLocal(-s, -0.55, 0.3), chestLocal(0, 0.4, 1));
            fist(s, 0.35);
          } else if (habit === 4) {
            // behind the back, one hand holding the other wrist
            this.blendArm(s, w, armIK, chestLocal(s * 0.045, -0.33, -0.16 * b), chestLocal(s, -0.6, -0.4), chestLocal(-s, -0.3, -0.2), chestLocal(0, 0.3, -1));
            fist(s, 0.4);
          } else if (habit === 5) {
            // the phone in the right hand at the chest, the left cupping it (or hanging, half the people)
            if (s > 0 && hh > 0.6) continue;
            if (s < 0) this.blendArm(s, w, armIK, chestLocal(-0.035, -0.12, 0.27), chestLocal(-1, -1, -0.2), chestLocal(0.35, 0.45, 1), chestLocal(0.2, 1, -0.4));
            else this.blendArm(s, w, armIK, chestLocal(0.03, -0.15, 0.25), chestLocal(1, -1, -0.2), chestLocal(-0.6, 0.35, 1), chestLocal(0, 1, -0.2));
            fist(s, s < 0 ? 0.45 : 0.3);
          }
        }
        if (habit === 5) {
          this.anim.texting = w > 0.5;
          this.addR(B.neck, 0.22 * w, 0, 0);
          this.addR(B.head, 0.2 * w * (1 - walkK * 0.4), 0, 0);
        } else if (habit === 4) this.addR(B.chest, -0.04 * w, 0, 0);
      }
    }
    if (hm && pose !== 'aim') fist(this.lv.mir ? 1 : -1, 0.8);
    if (ho.on && !hin.armsBusy) this.woundHands(ho, armIK, fist, pelX, upLen + foLen, go.ph, run, J[B.pelvis * 3 + 1]);

    if (pose === 'cower') {
      // crouched (the gait bends the knees over planted feet), curled over, hands over the head;
      // shaking hard, breathing fast, weight rocking; every few seconds the head comes up to peek
      // (the hands open off the head) and ducks back down
      const sh = Math.sin(t * 23) * 0.02 + Math.sin(t * 13.7) * 0.014 + Math.sin(t * 31.3) * 0.008;
      const br = Math.sin(t * 2 * Math.PI * 0.7);
      const c = st.crouch;
      const pk = Math.pow(Math.max(0, Math.sin(t * 1.45 + tr.seed * 7)), 6);
      const rock = Math.sin(t * 0.9 + tr.seed * 4);
      this.setR(B.pelvis, 0.25 * c, go.yaw * (1 - c), go.roll * (1 - c) + rock * 0.05 * c);
      this.setR(B.spine, 0.35 * c + sh + br * 0.04 - pk * 0.15, 0, 0);
      this.setR(B.chest, 0.3 * c + br * 0.03, 0, sh - rock * 0.04);
      this.setR(B.neck, 0.25 * c - pk * 0.35, pk * 0.25 * (tr.seed < 0.5 ? 1 : -1), 0);
      this.setR(B.head, 0.25 * c + sh * 1.5 - pk * 0.4, pk * 0.2 * (tr.seed < 0.5 ? 1 : -1), 0);
      armIK(1, chestLocal(0.06 + pk * 0.08, 0.44 - pk * 0.05, 0.14 + sh + pk * 0.12), chestLocal(1, 0.2, 0.8), chestLocal(-0.6, 0.4, -0.2), chestLocal(0, 1, 0));
      armIK(-1, chestLocal(-0.06 - pk * 0.08, 0.44 - pk * 0.05, 0.14 - sh + pk * 0.12), chestLocal(-1, 0.2, 0.8), chestLocal(0.6, 0.4, -0.2), chestLocal(0, 1, 0));
      pelZ = -0.06 * c;
      pelX += rock * 0.03 * c;
      pelY += br * 0.006;
    }
    const te = this.anim.time - st.ejectT;
    if (te >= 0 && te < 1.4) {
      const k = 1 - smooth(0.2, 1.4, te);
      const wob = Math.sin(te * 11) * k;
      this.addR(B.spine, 0.35 * k, 0, 0.1 * wob);
      this.addR(B.chest, 0.15 * k, 0.2 * wob, 0);
      this.addR(B.shL, -0.6 * k, 0, 0.7 * k);
      this.addR(B.shR, -0.4 * k, 0, -0.8 * k);
      this.addR(B.elL, -0.5 * k, 0, 0);
      this.addR(B.elR, -0.6 * k, 0, 0);
      this.addR(B.head, -0.2 * k, 0.2 * wob, 0);
      pelY -= 0.12 * k;
    }
    // ---- reactions: hits by body part, startles at gunfire
    // (flinches go on top of the blended pose, below)
    this.hitRot.fill(0);
    this.anim.react(this.hitRot, go.heading, this.camDist(p), this.reactOut);
    pelY -= this.reactOut.drop / h;
    pelX += this.reactOut.sx / h;
    pelZ += this.reactOut.sz / h;

    // ---- forward kinematics (legs solved to the planted feet once the pelvis is placed)
    const W = this.W;
    const root = this.M;
    this.e.set(0, go.heading, 0, 'YXZ');
    this.q.setFromEuler(this.e);
    root.compose(this.v.set(p.x, p.y, p.z), this.q, this.s.set(h, h, h));
    pelY += (go.pelvisY - p.y) / h - off[B.pelvis * 3 + 1];
    for (let b = 0; b < NBONES; b++) {
      const pa = PARENT[b];
      const R = this.anim.blend(b, this.ikSet[b] ? this.Rq[b] : this.q.setFromEuler(this.e.set(this.rot[b * 3], this.rot[b * 3 + 1], this.rot[b * 3 + 2], 'XYZ')));
      const hr = this.hitRot;
      if (hr[b * 3] !== 0 || hr[b * 3 + 1] !== 0 || hr[b * 3 + 2] !== 0) R.multiply(this.qh.setFromEuler(this.eh.set(hr[b * 3], hr[b * 3 + 1], hr[b * 3 + 2], 'XYZ')));
      let ox = off[b * 3], oy = off[b * 3 + 1], oz = off[b * 3 + 2];
      if (b === B.pelvis) {
        ox += pelX;
        oy += pelY;
        oz += pelZ;
      }
      this.M2.compose(this.v.set(ox, oy, oz), R, this.s.set(1, 1, 1));
      W[b].multiplyMatrices(pa >= 0 ? W[pa] : root, this.M2);
      if (b === B.pelvis) this.legIK(go, off, h);
    }
    this.snapshot(st, dist);
    this.writeBlock(bt, tr);
  }

  /**
   * Someone riding in a vehicle (cable car benches, running boards, the gripman, drivers): a held
   * pose with a little life in the head and chest, no gait, no feet planted on the ground.
   */
  private poseSeat(p: PersonDraw, tr: Traits): void {
    const bt = this.types[tr.sex];
    const J = bt.joints;
    const off = this.off;
    this.rot.fill(0);
    for (let b = 0; b < NBONES; b++) {
      const pa = PARENT[b];
      for (let k = 0; k < 3; k++) off[b * 3 + k] = J[b * 3 + k] - (pa >= 0 ? J[pa * 3 + k] : 0);
    }
    off[B.shL * 3] *= lerp(1, tr.build, 0.8);
    off[B.shR * 3] *= lerp(1, tr.build, 0.8);
    off[B.hipL * 3] *= lerp(1, tr.build, 0.5);
    off[B.hipR * 3] *= lerp(1, tr.build, 0.5);
    applyProportions(off, tr.look);
    const h = tr.height;
    const t = this.time + tr.seed * 100;
    const kind = p.seat ?? 1;
    const sitting = kind === 1 || kind === 4 || kind === 5;
    // a car seat leans back: the pelvis tips back, the thighs and the head come forward again
    const rec = kind >= 4 ? 0.26 : 0;
    const breath = Math.sin(t * 1.7) * 0.012;
    // where they look: now and then somewhere else (a slow turn of the head)
    const look = Math.sin(t * 0.13 + tr.seed * 9) * 0.55 + Math.sin(t * 0.31) * 0.15;
    if (sitting) {
      // (a car's seat is low: legs stretched out to the pedals / the footwell)
      const knee = p.seatKnee ?? (rec ? 0.55 : 1.45);
      // thighs forward, a slight lean back into the seat and a softer chest
      this.setR(B.pelvis, -0.12 - rec, 0, 0);
      this.setR(B.spine, 0.1 - rec * 0.3 + breath, 0, 0);
      this.setR(B.chest, 0.06 + breath, 0, 0);
      for (let k = 0; k < 2; k++) {
        const s = k === 0 ? 1 : -1;
        const sp = (tr.seed * 7 + k) % 1;
        this.setR(k === 0 ? B.hipL : B.hipR, -1.45 + 0.12 + rec * 0.8, 0, s * (0.06 + sp * 0.06));
        this.setR(k === 0 ? B.kneeL : B.kneeR, knee - (sp - 0.5) * 0.25, 0, 0);
        this.setR(k === 0 ? B.ankL : B.ankR, rec ? 0.35 : -0.15, 0, 0);
      }
      if (kind === 4) {
        // hands on the wheel
        for (const o of [0, 5]) {
          const s = o === 0 ? 1 : -1;
          this.setR(B.shL + o, -1.05 + rec * 0.7, 0, -s * 0.18);
          this.setR(B.elL + o, -0.75, 0, 0);
          this.setR(B.wrL + o, 0, 0, s * 0.3);
        }
      } else {
        // hands in the lap, one on a thigh
        const on = tr.seed < 0.5 ? 0 : 5;
        for (const o of [0, 5]) {
          const s = o === 0 ? 1 : -1;
          this.setR(B.shL + o, -0.35 + (o === on ? 0.12 : 0), 0, -s * 0.12);
          this.setR(B.elL + o, o === on ? -0.95 : -1.25, 0, 0);
          this.setR(B.wrL + o, 0.15, 0, 0);
        }
      }
    } else {
      this.setR(B.spine, breath + (kind === 3 ? 0.18 : 0), 0, 0);
      this.setR(B.chest, breath + (kind === 3 ? 0.1 : 0), 0, 0);
      this.setR(B.hipL, 0, 0, 0.05);
      this.setR(B.hipR, 0, 0, -0.05);
      if (kind === 3) {
        // both hands on the lever in front, braced
        for (const o of [0, 5]) {
          const s = o === 0 ? 1 : -1;
          this.setR(B.shL + o, -0.95, 0, -s * 0.15);
          this.setR(B.elL + o, -0.55, 0, 0);
        }
        this.setR(B.hipL, -0.12, 0, 0.05);
        this.setR(B.kneeL, 0.2, 0, 0);
      } else {
        // one hand up on the pole in front, the other hanging (or in a pocket)
        const o = (p.seatHand ?? 1) > 0 ? 0 : 5;
        const s = o === 0 ? 1 : -1;
        this.setR(B.shL + o, -1.9, 0, -s * 0.12);
        this.setR(B.elL + o, -0.9, 0, 0);
        this.setR(B.wrL + o, 0, 0, s * 0.4);
        this.setR(B.knL + o, 0, 0, -s * 1.4);
        this.setR(B.fiL + o, 0, 0, -s * 1.5);
        const f = 5 - o;
        this.setR(B.shL + f, 0.05, 0, -s * 0.06);
        this.setR(B.elL + f, -0.25, 0, 0);
      }
    }
    // (at the wheel: eyes on the road, a glance now and then)
    const lk = kind === 4 ? look * 0.3 : look;
    this.setR(B.neck, -0.04 + rec * 0.6, lk * 0.35, 0);
    this.setR(B.head, 0.04 + rec * 0.3, lk * 0.65, 0);
    // forward kinematics from a root under the seat (sitting) or on the floor (standing)
    const W = this.W;
    const root = this.M;
    this.e.set(0, p.heading, 0, 'YXZ');
    this.q.setFromEuler(this.e);
    root.compose(this.v.set(p.x, sitting ? p.y - 0.84 * h : p.y, p.z), this.q, this.s.set(h, h, h));
    for (let b = 0; b < NBONES; b++) {
      const pa = PARENT[b];
      this.q.setFromEuler(this.e.set(this.rot[b * 3], this.rot[b * 3 + 1], this.rot[b * 3 + 2], 'XYZ'));
      this.M2.compose(this.v.set(off[b * 3], off[b * 3 + 1], off[b * 3 + 2]), this.q, this.s.set(1, 1, 1));
      W[b].multiplyMatrices(pa >= 0 ? W[pa] : root, this.M2);
    }
    this.writeBlock(bt, tr);
  }

  /**
   * Dancing in the club (clubDance.ts: the pole routine, a sway, the private dance, the DJ): the rest
   * pose's joints, the dance's rotations, forward kinematics from the floor. No gait, no IK: the moves
   * keep the feet under the body.
   */
  private poseDance(p: PersonDraw, tr: Traits): void {
    const bt = this.types[tr.sex];
    const J = bt.joints;
    const off = this.off;
    this.rot.fill(0);
    for (let b = 0; b < NBONES; b++) {
      const pa = PARENT[b];
      for (let k = 0; k < 3; k++) off[b * 3 + k] = J[b * 3 + k] - (pa >= 0 ? J[pa * 3 + k] : 0);
    }
    off[B.shL * 3] *= lerp(1, tr.build, 0.8);
    off[B.shR * 3] *= lerp(1, tr.build, 0.8);
    off[B.hipL * 3] *= lerp(1, tr.build, 0.5);
    off[B.hipR * 3] *= lerp(1, tr.build, 0.5);
    applyProportions(off, tr.look);
    const h = tr.height;
    const t = p.danceT ?? this.time;
    danceBones(p.dance ?? DANCE_SWAY, t, tr.seed, this.rot);
    // (an arm the sway or a twist brings into the body is opened out from the shoulder just enough)
    clearArms(this.rot, off, tr.sex, Math.max(1, tr.build) * (tr.look ? Math.max(1, 1 + (tr.look.hipW - 1) * 0.8) : 1));
    // (heels: up on the toes a little, the body with them)
    const heel = tr.sex === 1 && p.wear === 'club' ? 0.05 : 0;
    if (heel) {
      this.addR(B.ankL, -0.35, 0, 0);
      this.addR(B.ankR, -0.35, 0, 0);
    }
    const W = this.W;
    const root = this.M;
    this.e.set(0, p.heading, 0, 'YXZ');
    this.q.setFromEuler(this.e);
    root.compose(this.v.set(p.x, p.y + heel, p.z), this.q, this.s.set(h, h, h));
    for (let b = 0; b < NBONES; b++) {
      const pa = PARENT[b];
      this.q.setFromEuler(this.e.set(this.rot[b * 3], this.rot[b * 3 + 1], this.rot[b * 3 + 2], 'XYZ'));
      this.M2.compose(this.v.set(off[b * 3], off[b * 3 + 1], off[b * 3 + 2]), this.q, this.s.set(1, 1, 1));
      W[b].multiplyMatrices(pa >= 0 ? W[pa] : root, this.M2);
    }
    this.writeBlock(bt, tr);
  }

  private reactOut = { drop: 0, sx: 0, sz: 0 };
  private hitRot = new Float32Array(NBONES * 3);
  private eyes: EyeLook = { yaw: 0, pitch: 0, blink: 0 };
  private qh = new THREE.Quaternion();
  private eh = new THREE.Euler();
  private camDist(p: PersonDraw): number {
    return this.anim.havePlayer ? len2(p.x - this.anim.player.x, p.z - this.anim.player.z) : 99;
  }

  private writeBlock(bt: BodyType, tr: Traits): void {
    const blk = this.block;
    const bindInv = bt.bindInv;
    const W = this.W;
    for (let b = 0; b < NBONES; b++) {
      this.M2.copy(W[b]).multiply(this.boneScale(b, tr)).multiply(bindInv[b]);
      blk.set(this.M2.elements, b * 16);
    }
  }

  // ------------------------------------------------------------ legs

  private bd: GaitBody = { thigh: 0.425, shin: 0.42, ankleH: 0.08, hipDrop: 0.05, hipHalfW: 0.09, heelY: -0.068, heelZ: -0.05, ballY: -0.07, ballZ: 0.14, stanceW: 0.1, toeOut: 0.1, strideK: 1, sway: 1, stagger: 0 };
  private gin: GaitInput = { x: 0, y: 0, z: 0, heading: 0, dt: 0, crouch: 0, limp: 0, limpSide: 1, quick: false };
  private hin: HurtIn = { leg: 0, limp: 0, arm: 0, torso: 0, head: false, run: 0, t: 0, seed: 0, gun: false, gunSide: -1, armsBusy: false };
  private ho = newHurtOut();
  private hT = new THREE.Vector3();
  private hP = new THREE.Vector3();
  private hF = new THREE.Vector3();
  private hTh = new THREE.Vector3();
  private hT2 = new THREE.Vector3();
  private hqa = new THREE.Quaternion();
  private hqw = new THREE.Quaternion();
  private hqb = new THREE.Quaternion();

  /**
   * The hands of the wounded (hurtPose.ts), over whatever the arms were doing (targets in the chest
   * frame: +x the person's left, +z forward, in body heights): the hurt arm hanging or held across the
   * belly, a hand pressed on a thigh or the side, the good hand holding the hurt arm, a hand up to the
   * head now and then.
   */
  private woundHands(ho: HurtOut, armIK: ArmIK, fist: (s: number, k: number) => void, pelX: number, reach: number, ph: number, run: number, pelvY: number): void {
    let Ci: THREE.Matrix4 | null = null;
    const T = this.hT, P = this.hP, F = this.hF, Th = this.hTh, T2 = this.hT2;
    for (let k = 0; k < 2; k++) {
      const s = k === 0 ? 1 : -1;
      const job = ho.hand[k];
      const w = ho.handW[k];
      const hw = ho.headSide === s ? ho.headW : 0;
      let wt = 0;
      if (job === Hand.Hurt) {
        // hanging straight (w 0) .. held bent across the belly (w 1); a hanging arm flops with the stride
        const flop = Math.sin(ph * TAU) * 0.05 * run;
        T.set(s * 0.19, 0.16 - reach * 0.97, 0.03 + flop).lerp(T2.set(-s * 0.03, -0.19, 0.16), w);
        P.set(s * 0.3, 0, -1).lerp(T2.set(s, -1, -0.2), w);
        F.set(0, -1, 0.05).lerp(T2.set(-s, -0.1, 0.15), w);
        Th.set(0, 0, 1).lerp(T2.set(0, 1, 0.2), w);
        wt = 1;
      } else if (job === Hand.Thigh) {
        // pressed on the front of the hurt thigh (person frame, into the chest frame)
        Ci ??= this.chestInverse(pelX);
        T.set(s * 0.1, pelvY - 0.07, 0.1).applyMatrix4(Ci);
        P.set(s, -0.3, -0.7);
        F.set(-s * 0.15, -1, 0.3);
        Th.set(-s * 0.3, 0, 1);
        wt = w;
      } else if (job === Hand.Side) {
        // flat on the side of the belly
        T.set(s * 0.12, -0.2, 0.1);
        P.set(s, -0.6, -0.5);
        F.set(-s, -0.5, 0.15);
        Th.set(0, 0.3, 1);
        wt = w;
      } else if (job === Hand.Clutch) {
        // holding the hurt arm: by the elbow while it hangs, the forearm once it's cradled
        const c = ho.handW[1 - k];
        T.set(-s * 0.2, -0.1, 0.07).lerp(T2.set(-s * 0.07, -0.17, 0.19), c);
        P.set(s, -1, -0.1);
        F.set(-s * 0.7, -0.6, 0.1);
        Th.set(0, 0.4, 1);
        wt = w;
      }
      if (hw > 0.001) {
        // a hand up to the side of the head, the head bowed into it
        if (wt < 0.001) {
          T.set(s * 0.06, 0.37, 0.1);
          P.set(s, -0.2, 0);
          F.set(-s * 0.4, 0.6, 0.3);
          Th.set(0, 0, 1);
        } else {
          T.lerp(T2.set(s * 0.06, 0.37, 0.1), hw);
          P.lerp(T2.set(s, -0.2, 0), hw);
          F.lerp(T2.set(-s * 0.4, 0.6, 0.3), hw);
          Th.lerp(T2.set(0, 0, 1), hw);
        }
        wt += (1 - wt) * hw;
        this.addR(B.neck, 0.1 * hw, 0, -s * 0.06 * hw);
        this.addR(B.head, 0.14 * hw, 0, -s * 0.1 * hw);
      }
      if (wt < 0.001) continue;
      this.blendArm(s, wt, armIK, T, P, F, Th);
      fist(s, job === Hand.Clutch ? 0.6 : job === Hand.Hurt ? 0.35 : 0.15);
    }
  }

  /** Solve an arm to a target, blended (by wt) from the pose it already had. */
  private blendArm(s: number, wt: number, armIK: ArmIK, T: THREE.Vector3, P: THREE.Vector3, F: THREE.Vector3, Th: THREE.Vector3): void {
    const o = s > 0 ? 0 : 5;
    const sb = B.shL + o, eb = B.elL + o, wb = B.wrL + o;
    const r = this.rot;
    const part = wt < 0.999;
    if (part) {
      if (this.ikSet[sb]) this.hqa.copy(this.Rq[sb]);
      else this.hqa.setFromEuler(this.e.set(r[sb * 3], r[sb * 3 + 1], r[sb * 3 + 2], 'XYZ'));
      if (this.ikSet[wb]) this.hqw.copy(this.Rq[wb]);
      else this.hqw.setFromEuler(this.e.set(r[wb * 3], r[wb * 3 + 1], r[wb * 3 + 2], 'XYZ'));
    }
    const el0 = r[eb * 3];
    armIK(s, T, P, F, Th);
    if (part) {
      this.hqb.copy(this.Rq[sb]);
      this.Rq[sb].copy(this.hqa).slerp(this.hqb, wt);
      r[eb * 3] = lerp(el0, r[eb * 3], wt);
      this.hqb.copy(this.Rq[wb]);
      this.Rq[wb].copy(this.hqw).slerp(this.hqb, wt);
    }
  }
  /** Ground height for feet (the renderer sets it from the city; flat at the body's height otherwise). */
  ground: ((x: number, z: number, y: number) => number) | null = null;
  private flatY = 0;
  /** The body isn't standing on the city's surface here (a floor indoors over a hill, a deck, a seat). */
  private offSurface = false;
  /**
   * Ground for the feet and the ragdoll. The sim stands the body on its floor at y = flatY; the feet
   * follow the city's surface only where that agrees with it (slopes, kerbs, steps), never a surface
   * well above or below the floor the body is on (terrain under a building's floor, the street under a
   * bridge or a boat, a roof's edge).
   */
  private groundFn = (x: number, z: number, y: number): number => {
    if (!this.ground || this.offSurface) return this.flatY;
    const g = this.ground(x, z, y);
    return g > this.flatY + GROUND_UP || g < this.flatY - GROUND_DOWN ? this.flatY : g;
  };
  /** Set the floor the body stands on this frame (and whether the city's surface agrees with it). */
  private setFloor(x: number, y: number, z: number): void {
    this.flatY = y;
    this.offSurface = !!this.ground && Math.abs(this.ground(x, z, y + 0.3) - y) > 0.12;
  }
  private limb = newLimb();
  private hipP = new Float64Array(6);
  private hipV = [this.hipP.subarray(0, 3), this.hipP.subarray(3, 6)];
  private tgt = new Float64Array(3);
  private pole = new Float64Array(3);
  private restU = new Float64Array(3);
  private restL = new Float64Array(3);
  private qa = new THREE.Quaternion();
  private qb = new THREE.Quaternion();
  private qp = new THREE.Quaternion();
  private m3 = new THREE.Matrix4();

  /** Two-bone IK of both legs to the gait's ankle targets (after the pelvis is in place). */
  private legIK(go: GaitOut, off: Float32Array, h: number): void {
    const Wp = this.W[B.pelvis];
    const e = Wp.elements;
    let lower = 0;
    for (let k = 0; k < 2; k++) {
      const hb = k === 0 ? B.hipL : B.hipR;
      const kb = hb + 1, ab = hb + 2;
      this.v.set(off[hb * 3], off[hb * 3 + 1], off[hb * 3 + 2]).applyMatrix4(Wp);
      this.hipP[k * 3] = this.v.x;
      this.hipP[k * 3 + 1] = this.v.y;
      this.hipP[k * 3 + 2] = this.v.z;
      const L = (len3(off[kb * 3], off[kb * 3 + 1], off[kb * 3 + 2]) + len3(off[ab * 3], off[ab * 3 + 1], off[ab * 3 + 2])) * h * 0.9995;
      const dx = go.ankle[k * 3] - this.v.x, dz = go.ankle[k * 3 + 2] - this.v.z;
      const maxY = go.ankle[k * 3 + 1] + Math.sqrt(Math.max(0, L * L - dx * dx - dz * dz));
      // only a foot on the ground holds the pelvis down; a swinging leg just straightens
      if (go.stance[k] > 0) lower = Math.max(lower, this.v.y - maxY);
    }
    // a leg that can't reach: the pelvis comes down to it (never over-stretched, never floating)
    if (lower > 0) {
      e[13] -= lower;
      this.hipP[1] -= lower;
      this.hipP[4] -= lower;
    }
    this.qp.setFromRotationMatrix(this.m3.extractRotation(Wp));
    for (let k = 0; k < 2; k++) {
      const hb = k === 0 ? B.hipL : B.hipR;
      const kb = hb + 1, ab = hb + 2, tb = hb + 3;
      const a = len3(off[kb * 3], off[kb * 3 + 1], off[kb * 3 + 2]);
      const b = len3(off[ab * 3], off[ab * 3 + 1], off[ab * 3 + 2]);
      this.restU[0] = off[kb * 3] / a;
      this.restU[1] = off[kb * 3 + 1] / a;
      this.restU[2] = off[kb * 3 + 2] / a;
      this.restL[0] = off[ab * 3] / b;
      this.restL[1] = off[ab * 3 + 1] / b;
      this.restL[2] = off[ab * 3 + 2] / b;
      this.tgt[0] = go.ankle[k * 3];
      this.tgt[1] = go.ankle[k * 3 + 1];
      this.tgt[2] = go.ankle[k * 3 + 2];
      // the knee points over the foot, a little out
      const fy = go.footYaw[k];
      const s = k === 0 ? 1 : -1;
      const hd = go.heading;
      this.pole[0] = Math.sin(fy) + Math.cos(hd) * s * 0.12;
      this.pole[1] = 0.05;
      this.pole[2] = Math.cos(fy) - Math.sin(hd) * s * 0.12;
      const hip = this.hipV[k];
      const sol = solveLimb(hip, this.tgt, this.pole, a * h, b * h, this.restU, this.restL, this.limb);
      // world rotations -> local: hip = pelvis^-1 * U, knee = U^-1 * L, ankle = L^-1 * foot
      const U = sol.upper, Lw = sol.lower;
      this.m3.set(U[0], U[3], U[6], 0, U[1], U[4], U[7], 0, U[2], U[5], U[8], 0, 0, 0, 0, 1);
      this.qa.setFromRotationMatrix(this.m3);
      this.Rq[hb].copy(this.qp).invert().multiply(this.qa);
      this.m3.set(Lw[0], Lw[3], Lw[6], 0, Lw[1], Lw[4], Lw[7], 0, Lw[2], Lw[5], Lw[8], 0, 0, 0, 0, 1);
      this.qb.setFromRotationMatrix(this.m3);
      this.Rq[kb].copy(this.qa).invert().multiply(this.qb);
      this.q.setFromEuler(this.e.set(go.footPitch[k], fy, go.footRoll[k], 'YXZ'));
      this.Rq[ab].copy(this.qb).invert().multiply(this.q);
      this.ikSet[hb] = this.ikSet[kb] = this.ikSet[ab] = 1;
      this.setR(tb, go.toe[k], 0, 0);
      this.ikSet[tb] = 0;
    }
  }

  // ------------------------------------------------------------ deaths

  /** Joint positions as ragdoll points (from this frame's bones), kept for the next frames. */
  private snapshot(st: AnimState, dist: number): void {
    if (dist > 70) {
      st.jpOk = false;
      return;
    }
    const tmp = st.jpPrev;
    st.jpPrev = st.jp;
    st.jp = tmp;
    st.jpPrevT = st.jpT;
    st.jpT = this.anim.time;
    jointsOf(this.W, st.jp, this.v);
    if (!st.jpOk) {
      st.jpPrev.set(st.jp);
      st.jpPrevT = st.jpT - 1 / 60;
    }
    st.jpOk = true;
  }

  private restPos = new Float32Array(NBONES * 3);
  private fr = new Float64Array(9);
  private Rw: THREE.Quaternion[] = Array.from({ length: NBONES }, () => new THREE.Quaternion());

  /** Dead: a ragdoll-lite falls from the last pose (or lies where the body was found). */
  private poseDead(p: PersonDraw, tr: Traits, st: AnimState, dist: number): void {
    const bt = this.types[tr.sex];
    const off = this.off;
    const h = tr.height;
    const W = this.W;
    if (!st.rag) {
      const fresh = st.jpOk && this.anim.time - st.jpT < 0.4;
      if (!fresh) {
        // first seen dead: a standing body here, dropped and settled before anyone sees it
        this.e.set(0, p.heading, 0, 'YXZ');
        this.q.setFromEuler(this.e);
        this.M.compose(this.v.set(p.x, p.y, p.z), this.q, this.s.set(h, h, h));
        for (let b = 0; b < NBONES; b++) {
          const pa = PARENT[b];
          this.M2.makeTranslation(off[b * 3], off[b * 3 + 1], off[b * 3 + 2]);
          W[b].multiplyMatrices(pa >= 0 ? W[pa] : this.M, this.M2);
        }
        jointsOf(W, st.jp, this.v);
        st.jpPrev.set(st.jp);
        st.jpT = this.anim.time;
        st.jpPrevT = st.jpT - 1 / 60;
      }
      const rag = startRagdoll(st.jp, st.jpPrev, Math.max(1 / 240, st.jpT - st.jpPrevT));
      // which way: the round's direction if hit just now, else backwards (or forwards when running)
      const hd = st.gait.init ? st.go.heading : p.heading;
      const fx = Math.sin(hd), fz = Math.cos(hd);
      const recent = this.anim.time - st.hitT < 0.8;
      let dx = recent ? st.hitX : -fx, dz = recent ? st.hitZ : -fz;
      let part = recent ? st.hitPart : 'torso';
      const sp = st.go.speed;
      const sl = p.knock !== undefined ? len2(p.slideX ?? 0, p.slideZ ?? 0) : 0;
      if (p.knock !== undefined && !recent) {
        // knocked off their feet (alive): swept along the shove, or toppled backwards by a weak one
        if (sl > 1.2) {
          part = 'shove';
          dx = (p.slideX ?? 0) / sl;
          dz = (p.slideZ ?? 0) / sl;
        } else {
          part = 'torso';
          dx = -fx;
          dz = -fz;
        }
      } else if (!recent && p.face === 424242 && fresh) {
        // the player knocked down (a car): thrown along
        part = 'car';
        dx = sp > 0.5 ? st.gait.vx / sp : -fx;
        dz = sp > 0.5 ? st.gait.vz / sp : -fz;
      } else if (!recent && sp > 2.5) {
        dx = fx;
        dz = fz;
      }
      // a little sideways variety per person
      const j = (tr.seed - 0.5) * 0.8;
      const rx = dx * Math.cos(j) - dz * Math.sin(j), rz = dx * Math.sin(j) + dz * Math.cos(j);
      const power = p.knock !== undefined ? (part === 'shove' ? clamp(sl * 0.3, 0.8, 2.2) : 0.8) : part === 'car' ? (recent ? 1.5 + 2.5 * st.hitSev : 4) : recent ? 1 : 0.6;
      collapse(rag, fx, fz, rx, rz, part, power, tr.seed);
      // momentum the sim gave the body (its slide: a shove, a round's knock, a car): part of it as the
      // ragdoll's own, flat along the ground and capped (a pistol round doesn't throw anyone; the rest
      // of a sim slide is carried by the tether below)
      const vx = p.slideX ?? 0, vz = p.slideZ ?? 0;
      const vl = len2(vx, vz);
      if (fresh && vl > 0.3) {
        const cap = part === 'car' || p.knock !== undefined ? 5 : 2.5;
        const k = (Math.min(vl, cap) / vl) * 0.6;
        pushAll(rag, vx * k, 0, vz * k);
      }
      st.rag = rag;
      st.ragX = p.x;
      st.ragY = p.y;
      st.ragZ = p.z;
      st.pelX = rag.p[0];
      st.pelZ = rag.p[2];
      this.setFloor(p.x, p.y, p.z);
      // A body first seen dead (not watched falling) is settled before it is shown: up to 60 x 0.1 s of
      // fall, which took 20-70 ms in one frame (a death at the wheel, a body coming into view in a
      // fight). Now SETTLE_MS a frame over every such body; it isn't drawn until it lies still.
      if (!fresh && p.deadTime > 1 && p.knock === undefined) st.settle = SETTLE_CALLS;
    }
    const rag = st.rag;
    if (st.settle > 0) {
      this.setFloor(p.x, p.y, p.z);
      let first = true;
      while (st.settle > 0 && (first || performance.now() < this.settleUntil)) {
        first = false;
        st.settle--;
        if (!stepRagdoll(rag, 0.1, this.groundFn)) st.settle = 0;
      }
      if (st.settle > 0) {
        this.hideBody = true;
        return;
      }
    }
    // The sim moves the corpse (its slide, a car pushing it, dragged out of a seat): the body is
    // tethered to it. Its own tumble covers what it can; only what's left past TETHER is a shift (a
    // rigid shift every frame made bodies glide along the road like a sled).
    const ex = p.x - st.ragX - (rag.p[0] - st.pelX), ez = p.z - st.ragZ - (rag.p[2] - st.pelZ);
    const el = len2(ex, ez);
    const dy = p.y - st.ragY;
    if (el > TETHER || Math.abs(dy) > 1e-5) {
      const k = el > TETHER ? 1 - TETHER / el : 0;
      shiftRagdoll(rag, ex * k, dy, ez * k);
      st.ragY = p.y;
      if (k > 0 || Math.abs(dy) > 0.02) {
        rag.asleep = false;
        rag.still = 0;
      }
    }
    this.setFloor(p.x, p.y, p.z);
    stepRagdoll(rag, this.dt, this.groundFn);
    this.bonesFromRagdoll(rag.p, off, h);
    void dist;
    this.writeBlock(bt, tr);
  }

  private V = Array.from({ length: 12 }, () => [0, 0, 0]);
  /** Pose the skeleton on the ragdoll's points: each bone aligned to its segment, twist from the body. */
  private bonesFromRagdoll(P: Float64Array, off: Float32Array, h: number): void {
    const W = this.W;
    const R = this.restPos;
    for (let b = 0; b < NBONES; b++) {
      const pa = PARENT[b];
      for (let k = 0; k < 3; k++) R[b * 3 + k] = off[b * 3 + k] + (pa >= 0 ? R[pa * 3 + k] : 0);
    }
    const V = this.V;
    // world rotation of a bone from (primary, secondary) vectors now and at rest
    const align = (b: number, py: number[], sx: number[], ry: number[], rx: number[]) => {
      frame2(ry, rx, this.fr);
      this.m3.set(this.fr[0], this.fr[3], this.fr[6], 0, this.fr[1], this.fr[4], this.fr[7], 0, this.fr[2], this.fr[5], this.fr[8], 0, 0, 0, 0, 1);
      this.qa.setFromRotationMatrix(this.m3);
      frame2(py, sx, this.fr);
      this.m3.set(this.fr[0], this.fr[3], this.fr[6], 0, this.fr[1], this.fr[4], this.fr[7], 0, this.fr[2], this.fr[5], this.fr[8], 0, 0, 0, 0, 1);
      this.qb.setFromRotationMatrix(this.m3);
      this.Rw[b].copy(this.qb).multiply(this.qa.invert());
    };
    const d = (o: number[], a: number, b: number) => {
      o[0] = P[b * 3] - P[a * 3];
      o[1] = P[b * 3 + 1] - P[a * 3 + 1];
      o[2] = P[b * 3 + 2] - P[a * 3 + 2];
      return o;
    };
    const rd = (o: number[], a: number, b: number) => {
      o[0] = R[b * 3] - R[a * 3];
      o[1] = R[b * 3 + 1] - R[a * 3 + 1];
      o[2] = R[b * 3 + 2] - R[a * 3 + 2];
      return o;
    };
    const hipX = d(V[0], RP.hipR, RP.hipL), shX = d(V[1], RP.shR, RP.shL);
    const restHipX = rd(V[2], B.hipR, B.hipL), restShX = rd(V[3], B.shR, B.shL);
    align(B.pelvis, d(V[4], RP.pelvis, RP.chest), hipX, rd(V[5], B.pelvis, B.chest), restHipX);
    const mx = V[6], rmx = V[7];
    for (let k = 0; k < 3; k++) {
      mx[k] = hipX[k] + shX[k];
      rmx[k] = restHipX[k] + restShX[k];
    }
    align(B.spine, d(V[4], RP.pelvis, RP.chest), mx, rd(V[5], B.pelvis, B.chest), rmx);
    align(B.chest, d(V[4], RP.chest, RP.neck), shX, rd(V[5], B.chest, B.neck), restShX);
    const hr = V[5];
    hr[0] = R[B.head * 3] - R[B.neck * 3];
    hr[1] = R[B.head * 3 + 1] + 0.1 - R[B.neck * 3 + 1];
    hr[2] = R[B.head * 3 + 2] + 0.02 - R[B.neck * 3 + 2];
    align(B.neck, d(V[4], RP.neck, RP.head), shX, hr, restShX);
    this.Rw[B.head].copy(this.Rw[B.neck]);
    // limbs: along the segment, twist from the body's lateral axis; the lower bone keeps the hinge plane
    for (let i = 0; i < 4; i++) {
      const sb = LIMB_B[i * 3], eb = LIMB_B[i * 3 + 1], wb = LIMB_B[i * 3 + 2];
      const ps = LIMB_P[i * 3], pe = LIMB_P[i * 3 + 1], pw = LIMB_P[i * 3 + 2];
      const lat = i < 2 ? shX : hipX, rlat = i < 2 ? restShX : restHipX;
      align(sb, d(V[4], pe, ps), lat, rd(V[5], eb, sb), rlat);
      const u = d(V[8], ps, pe), w = d(V[9], pe, pw);
      const n = V[10];
      n[0] = u[1] * w[2] - u[2] * w[1];
      n[1] = u[2] * w[0] - u[0] * w[2];
      n[2] = u[0] * w[1] - u[1] * w[0];
      const nl = len3(n[0], n[1], n[2]);
      const side = n[0] * lat[0] + n[1] * lat[1] + n[2] * lat[2] < 0 ? -1 : 1;
      for (let k = 0; k < 3; k++) n[k] *= side;
      align(eb, d(V[4], pw, pe), nl > 1e-3 ? n : lat, rd(V[5], wb, eb), rlat);
      if (i >= 2) {
        // the foot: along ankle -> toe
        const tb = wb + 1, pt = pw + 1;
        align(wb, d(V[4], pw, pt), hipX, rd(V[5], wb, tb), restHipX);
      }
    }
    for (let b = 0; b < NBONES; b++) if (b === B.wrL || b === B.wrR || b === B.knL || b === B.knR || b === B.fiL || b === B.fiR || b === B.toeL || b === B.toeR) this.Rw[b].copy(this.Rw[PARENT[b]]);
    // local rotations and FK; the root (unrotated) sits so the pelvis lands on its point
    this.M.compose(this.v.set(P[0] - off[B.pelvis * 3] * h, P[1] - off[B.pelvis * 3 + 1] * h, P[2] - off[B.pelvis * 3 + 2] * h), this.q.identity(), this.s.set(h, h, h));
    for (let b = 0; b < NBONES; b++) {
      const pa = PARENT[b];
      const q = this.qp.copy(pa >= 0 ? this.Rw[pa] : this.q.identity()).invert().multiply(this.Rw[b]);
      // relaxed fingers
      if (b === B.knL || b === B.knR) q.multiply(this.qa.setFromEuler(this.e.set(0, 0, (b === B.knL ? -1 : 1) * 0.5, 'XYZ')));
      if (b === B.fiL || b === B.fiR) q.multiply(this.qa.setFromEuler(this.e.set(0, 0, (b === B.fiL ? -1 : 1) * 0.6, 'XYZ')));
      this.anim.blend(b, q);
      this.M2.compose(this.v.set(off[b * 3], off[b * 3 + 1], off[b * 3 + 2]), q, this.s.set(1, 1, 1));
      W[b].multiplyMatrices(pa >= 0 ? W[pa] : this.M, this.M2);
    }
  }
}

const LIMB_B = [B.shL, B.elL, B.wrL, B.shR, B.elR, B.wrR, B.hipL, B.kneeL, B.ankL, B.hipR, B.kneeR, B.ankR];
const LIMB_P = [RP.shL, RP.elL, RP.wrL, RP.shR, RP.elR, RP.wrR, RP.hipL, RP.kneeL, RP.ankL, RP.hipR, RP.kneeR, RP.ankR];

/** Ragdoll points from posed bones (world). */
function jointsOf(W: THREE.Matrix4[], out: Float64Array, v: THREE.Vector3): void {
  for (let i = 0; i < JOINT_B.length; i++) {
    const b = JOINT_B[i];
    if (b === B.head) v.set(0, 0.1, 0.02);
    else v.set(0, 0, 0);
    v.applyMatrix4(W[b]);
    out[i * 3] = v.x;
    out[i * 3 + 1] = v.y;
    out[i * 3 + 2] = v.z;
  }
}
/** Bone at each ragdoll point (RP order). */
const JOINT_B = [B.pelvis, B.chest, B.neck, B.head, B.shL, B.elL, B.wrL, B.shR, B.elR, B.wrR, B.hipL, B.kneeL, B.ankL, B.toeL, B.hipR, B.kneeR, B.ankR, B.toeR];

/** Orthonormal frame from a primary (Y) and a secondary (X) direction: columns X, Y, Z. */
function frame2(y: number[], x: number[], o: Float64Array): void {
  let l = len3(y[0], y[1], y[2]) || 1;
  const y0 = y[0] / l, y1 = y[1] / l, y2 = y[2] / l;
  const dd = x[0] * y0 + x[1] * y1 + x[2] * y2;
  let x0 = x[0] - y0 * dd, x1 = x[1] - y1 * dd, x2 = x[2] - y2 * dd;
  l = len3(x0, x1, x2);
  if (l < 1e-6) {
    x0 = Math.abs(y0) < 0.9 ? 1 : 0;
    x1 = 0;
    x2 = Math.abs(y0) < 0.9 ? 0 : 1;
    const d2 = x0 * y0 + x2 * y2;
    x0 -= y0 * d2;
    x1 -= y1 * d2;
    x2 -= y2 * d2;
    l = len3(x0, x1, x2) || 1;
  }
  x0 /= l;
  x1 /= l;
  x2 /= l;
  o[0] = x0; o[1] = x1; o[2] = x2;
  o[3] = y0; o[4] = y1; o[5] = y2;
  o[6] = x1 * y2 - x2 * y1;
  o[7] = x2 * y0 - x0 * y2;
  o[8] = x0 * y1 - x1 * y0;
}

const SIDES = [1, -1] as const;

type ArmIK = (s: number, target: THREE.Vector3, pole: THREE.Vector3, fingers?: THREE.Vector3, thumb?: THREE.Vector3) => void;

/** Reloads (gun frame: the grip at the origin, y up, z along the bore): the mag well / loading port / cylinder. */
const RELOAD_WELL: Partial<Record<HeldId, readonly [number, number, number]>> = {
  pistol: [0, -0.075, -0.01], revolver: [0.012, 0.045, 0.035], smg: [0, -0.05, 0.1], shotgun: [0, -0.02, 0.13],
  autoshotgun: [0, -0.07, 0.12], rifle: [0, -0.06, 0.12], lmg: [0, 0.11, 0.1], sniper: [0, -0.04, 0.1],
  launcher: [0, 0.06, -0.5], minigun: [0.12, 0.02, 0.05],
};
/** The slide / charging handle / bolt the off hand racks at the end (none: no rack). */
const RELOAD_RACK: Partial<Record<HeldId, readonly [number, number, number]>> = {
  pistol: [0, 0.06, -0.02], smg: [0.02, 0.06, 0.16], autoshotgun: [0.02, 0.07, 0.05], rifle: [0, 0.075, -0.06],
  lmg: [0.03, 0.08, 0.05], sniper: [-0.03, 0.07, -0.02],
};

/** Glasses: two rims, a bridge and the arms (head bind space). */
function glassesGeo(bt: BodyType): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const [[ex, ey, ez]] = eyeCentres(bt);
  const z = ez + 0.0225;
  for (const s of [1, -1]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const c = Math.cos(a), sn = Math.sin(a);
      const rx = 0.0225, ry = 0.0165;
      const k = 4;
      const x = Math.sign(c) * Math.pow(Math.abs(c), 2 / k) * rx;
      const y = Math.sign(sn) * Math.pow(Math.abs(sn), 2 / k) * ry;
      pts.push(new THREE.Vector3(s * ex + x, ey - 0.002 + y, z - Math.abs(x) * 0.15 * (s * x > 0 ? 1 : 0.3)));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    parts.push(new THREE.TubeGeometry(curve, 40, 0.0017, 5, true));
    const arm = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * (ex + 0.022), ey + 0.004, z - 0.006),
      new THREE.Vector3(s * 0.074, ey + 0.006, z - 0.03),
      new THREE.Vector3(s * 0.08, ey + 0.004, -0.0),
      new THREE.Vector3(s * 0.078, ey - 0.012, -0.022),
    ]);
    parts.push(new THREE.TubeGeometry(arm, 16, 0.0015, 4, false));
  }
  const bridge = new THREE.CatmullRomCurve3([new THREE.Vector3(-ex + 0.0225, ey + 0.004, z), new THREE.Vector3(0, ey + 0.008, z + 0.004), new THREE.Vector3(ex - 0.0225, ey + 0.004, z)]);
  parts.push(new THREE.TubeGeometry(bridge, 8, 0.0016, 4, false));
  return merge(parts);
}
