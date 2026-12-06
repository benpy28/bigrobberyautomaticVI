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
import { refineLook } from './peopleLook';
import type { Look } from './peopleLook';
import { PeopleGear } from './peopleGear';
import { applyProportions, PeopleAnim, proportionScale, strideOf } from './peopleAnim';

function bits(seed: number): number {
  let h = (seed * 2654435761) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}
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
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.count = 0;
  }
}

// ---------------------------------------------------------------- looks

const HAIR_COLS = [0x0d0a08, 0x1e140d, 0x2f1e12, 0x4a2f1c, 0x6e4a2c, 0x6e2e17, 0xa98352, 0xc9b48a, 0x8a8580];
const ACCENTS = [0xf2f2ef, 0x111111, 0x8a8f96, 0x9b2335, 0x1f3a6a, 0xd9b26f, 0x2e5e3a, 0xc85a2a];
const LIPSTICK = [0x8a1c2c, 0xb03a5a, 0x7a3a3a, 0xa8484f];

const enum Top { Tee, Long, Shirt, Polo, Hoodie, Jacket, Tank, Police, Swat, Army, Dress, Blouse, Sweater }
const enum Bot { Jeans, Chinos, Shorts, Skirt, Joggers, Uniform, Cargo, DressBot, Leggings }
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
  /** Proportions, walk, gear... (peopleLook). */
  look?: Look;
}

const col = new THREE.Color();
/** sRGB hex -> linear, kept inside the range real fabrics reflect. */
function fabric(hex: number, out: number[], o: number, maxA = 0.72): void {
  col.setHex(hex);
  const m = Math.max(col.r, col.g, col.b);
  const s = m > maxA ? maxA / m : 1;
  // neon game colours become dyed cloth: a touch less saturated
  const l = col.r * 0.2126 + col.g * 0.7152 + col.b * 0.0722;
  out[o] = lerp(col.r, l, 0.12) * s;
  out[o + 1] = lerp(col.g, l, 0.12) * s;
  out[o + 2] = lerp(col.b, l, 0.12) * s;
}

function makeTraits(p: PersonDraw): Traits {
  const face = p.face ?? 7;
  const b = bits(face);
  const b2 = bits(face ^ 0x5bd1e995);
  const b3 = bits(face * 7 + 13);
  const r = (k: number, n: number) => ((b2 >>> k) % n) / n; // 0..1
  const player = face === 424242;
  const law = p.hat === 0x0b1640;
  const uni = law ? (p.shirt === 0x1f2937 ? 2 : p.shirt === 0x4b5320 ? 3 : 1) : 0;
  const sex: 0 | 1 = player ? 0 : law ? (r(3, 4) < 0.25 ? 1 : 0) : ((b >>> 4) & 1) as 0 | 1;
  const age = ((b3 >>> 3) % 100) / 100;
  const seed = ((b3 >>> 11) % 1000) / 1000;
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
  }
  fabric(topHex, o, 0, uni ? 0.5 : 0.72);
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
  o[8] = k * lerp(1.42, 1.52, warm) + col.r * 0.04;
  o[9] = k * lerp(0.93, 0.9, warm);
  o[10] = k * lerp(0.78, 0.66, warm);
  o[11] = sex;
  fabric(shoeHex, o, 12, 0.75);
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

/** Planar leg IK (sagittal): hip-to-ankle offset (dy < 0, dz), returns [hipRx, kneeRx]. */
function ikLeg(dy: number, dz: number, a: number, b: number): [number, number] {
  let d = Math.hypot(dy, dz);
  d = clamp(d, 0.05, a + b - 0.001);
  const g = Math.atan2(dz, -dy);
  const al = Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
  const be = Math.acos(clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1));
  return [-(g + al), Math.PI - be];
}

/** Pelvis roll (the swing-side hip drops; standing, the weight sits on one leg). */
function pelRollOf(ph: number, amt: number, run: number, fem: number, idle: number, t: number, seed: number): number {
  const ws = Math.tanh(Math.sin(t * 0.7 + seed * 10) * 3);
  return 0.05 * Math.sin(TAU * ph) * amt * lerp(1, 1.7, fem) * (1 - run * 0.5) + idle * ws * 0.04;
}

/** Circular gaussian bump on the gait phase. */
function bump(ph: number, c: number, s: number): number {
  let d = ph - c;
  d -= Math.round(d);
  return Math.exp(-(d * d) / (2 * s * s));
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
}

/** A weapon's meshes: the body and (optionally) its moving part. */
interface HeldMesh {
  model: WeaponModel;
  body: Rigid;
  moving: Rigid | null;
  /** Gun frame -> right hand bone frame, and the inverse. */
  toHand: THREE.Matrix4;
  fromHand: THREE.Matrix4;
}

/** Legacy size code -> weapon (for callers that don't say which weapon). */
function legacyWeapon(size: number): HeldId {
  return size <= 0.5 ? 'knife' : size >= 2 ? 'rifle' : size >= 1.55 ? 'bat' : size >= 1.3 ? 'smg' : 'pistol';
}

const NEAR = 10;
const MID = 48;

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
      this.weapons.set(id, { model, body, moving, toHand, fromHand: toHand.clone().invert() });
      this.group.add(body.mesh);
      if (moving) this.group.add(moving.mesh);
    }
    this.phone = new Rigid(phoneGeo(), wm, max);
    this.group.add(this.phone.mesh);
    // A sidearm in the hip holster: muzzle down, the grip out of the top towards the back.
    this.holsterGun = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0.013, 0, 1, 0, -0.058, 0, 0, 0, 1);
    this.holster = new Rigid(merge([box(0.045, 0.15, 0.07, 0, -0.06, 0, 0, 0.01), box(0.03, 0.05, 0.09, 0, 0.03, -0.01, -0.3, 0.008)]), makeGearMaterial(2, 0.45), max);
    this.group.add(this.holster.mesh);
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
      this.receive(job, job.kind === 'body' ? buildBody(specs[job.sex], job.lod) : buildHair(specs[job.sex], job.style, job.detail));
      finish();
      setTimeout(next, 0);
    };
    setTimeout(next, 0);
  }

  begin(): void {
    const now = performance.now() / 1000;
    this.dt = this.last ? clamp(now - this.last, 0, 0.1) : 0;
    this.last = now;
    this.time += this.dt;
    this.frame++;
    for (const c of this.crowds.flat()) c.begin();
    for (const c of this.skirts.flat()) c.begin();
    heldGuns.length = 0;
    this.anim.frame(this.dt);
    if (this.camera) {
      this.camera.getWorldPosition(this.camPos);
      this.haveCam = true;
    }
    // forget people not drawn for a while
    if (this.frame % 300 === 0) for (const [k, l] of this.live) if (this.time - l.seen > 10) this.live.delete(k);
  }

  add(p: PersonDraw): void {
    const face = p.face ?? 7;
    let tr = this.traits.get(face);
    const key = `${p.shirt}|${p.pants}|${p.hat}|${p.skin}`;
    if (!tr || tr.key !== key) {
      tr = makeTraits(p);
      refineLook(tr, face);
      this.traits.set(face, tr);
      if (this.traits.size > 4000) this.traits.clear();
    }
    if (!this.haveCam) {
      this.camPos.set(p.x, p.y + 1.6, p.z + 5);
      this.haveCam = true;
    }
    const dist = this.camPos.distanceTo(this.v.set(p.x, p.y + 1, p.z));
    let lod: Lod = dist < NEAR ? 0 : dist < MID ? 1 : 2;
    const crowd = this.crowds[tr.sex];
    if (lod === 0 && crowd[0].count >= crowd[0].cap) lod = 1;
    const ready = this.ready[tr.sex];
    if (lod === 0 && !ready[0]) lod = 1;
    if (lod === 1 && !ready[1]) lod = 2;
    if (crowd[lod].count >= crowd[lod].cap) return;

    // gait phase: our own, with a stride that lengthens with speed
    let lv = this.live.get(face);
    if (!lv) {
      lv = { ph: tr.seed, seen: this.time, fire: 0, shotT: -9, shots: 0, spin: tr.seed * 6, spinV: 0 };
      this.live.set(face, lv);
    }
    lv.seen = this.time;
    const sp = p.pose === 'dead' ? 0 : p.speed;
    const stride = strideOf(sp, tr.look, tr.height);
    if (face === 424242) this.anim.notePlayer(p.x, p.y, p.z, p.gun);
    lv.ph = (lv.ph + (sp * this.dt) / stride) % 1;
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

    this.pose(p, tr, lv.ph, dist);
    // outfit after the bones
    this.block.set(tr.outfit, NBONES * 16);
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
    this.gear.end();
  }

  // ------------------------------------------------------------ attachments

  private attachments(p: PersonDraw, tr: Traits, lod: Lod, dist: number): void {
    const head = this.skin(B.head, tr);
    if (tr.hair && lod < 2) {
      const set = this.hairs.get(`${tr.sex}:${tr.hair}`);
      if (set) {
        const near = lod === 0 && set[0].count < 32 && this.hairReady.has(set[0]);
        const r = near ? set[0] : set[1];
        if (this.hairReady.has(r)) r.push(head, tr.hairCol);
      }
    }
    if (tr.hat) this.hats.get(tr.hat)!.push(head, tr.hatCol);
    if (tr.glasses && dist < 25 && !(p.pose === 'dead' && p.deadTime > 0.5)) this.glasses.push(head);
    const hand = this.W[B.wrR];
    const law = tr.outfit[23] > 0;
    const held = this.inHand(p, tr);
    if (held) this.drawHeld(held, hand, dist);
    if (p.pose === 'phone' || this.anim.texting) this.phone.push(hand);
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
  private drawHeld(hm: HeldMesh, hand: THREE.Matrix4, dist: number): void {
    const G = this.G.copy(hand).multiply(hm.toHand);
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
    const sc = 1 / Math.hypot(e[8], e[9], e[10]);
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
      case B.head: return this.scaleM.makeScale(tr.headS * tr.headW, tr.headS * tr.headH, tr.headS);
      case B.shL: case B.shR: case B.elL: case B.elR: return this.scaleM.makeScale(lerp(1, w, 0.8), 1, lerp(1, w, 0.8));
      case B.hipL: case B.hipR: return this.scaleM.makeScale(lerp(1, w, 0.6), 1, lerp(1, w, 0.6));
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

  private pose(p: PersonDraw, tr: Traits, ph: number, dist: number): void {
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
    this.anim.begin(p.face ?? 7, pose + (p.gun ? 'g' : '') + (p.speed < 0.3 ? 's' : 'm'), this.dt);
    const dead = pose === 'dead';
    const moving = pose === 'walk' || pose === 'aim' || pose === 'phone' || pose === 'punch';
    const sp = moving ? p.speed : 0;
    const amt = smooth(0.05, 1.0, sp);
    const run = smooth(2.4, 4.6, sp);
    const size = clamp(sp / 1.4, 0.35, 1.15);
    const idle = 1 - amt;
    let pelX = 0;
    let pelY = 0;
    let pelZ = 0;

    // ---- legs: walk/run gait
    for (const s of [1, -1]) {
      const pp = s > 0 ? ph : (ph + 0.5) % 1;
      const hipW = 0.17 + 0.33 * Math.cos(TAU * (pp - 0.9));
      const hipR = 0.3 + 0.62 * Math.cos(TAU * (pp - 0.86));
      const kneeW = 0.08 + 0.22 * bump(pp, 0.15, 0.07) + 0.95 * bump(pp, 0.73, 0.11);
      const kneeR = 0.3 + 0.4 * bump(pp, 0.16, 0.06) + 1.85 * bump(pp, 0.68, 0.13);
      const footW = pp < 0.08 ? lerp(-0.25, 0, smooth(0, 0.08, pp)) : pp < 0.4 ? 0 : pp < 0.62 ? 0.78 * smooth(0.4, 0.62, pp) : pp < 0.76 ? 0.78 * (1 - smooth(0.62, 0.76, pp)) : -0.25 * smooth(0.76, 1, pp);
      const footR = pp < 0.36 ? 0.85 * smooth(0.1, 0.36, pp) : pp < 0.55 ? 0.85 * (1 - smooth(0.36, 0.55, pp)) + 0.1 : 0.1 - 0.15 * smooth(0.55, 1, pp);
      const hip = lerp(hipW * size, hipR, run) * amt;
      const knee = lerp(kneeW * lerp(0.6, 1, size), kneeR, run) * amt;
      const foot = lerp(footW * size, footR, run) * amt;
      const toe = pp > 0.38 && pp < 0.64 && run < 0.5 ? -Math.max(0, foot) * 0.9 : 0;
      const o = s > 0 ? 0 : 4;
      const hx = -hip;
      // idle stance: weight on one leg (contrapposto), the other knee relaxed
      const ws = Math.tanh(Math.sin(t * 0.7 + tr.seed * 10) * 3);
      const relaxed = idle * Math.max(0, -s * ws) * 0.2;
      this.setR(B.hipL + o, hx - relaxed * 0.3, s * 0.07, s * relaxed * 0.25 + s * 0.035 - pelRollOf(ph, amt, run, fem, idle, t, tr.seed));
      this.setR(B.kneeL + o, knee + relaxed, 0, 0);
      this.setR(B.ankL + o, foot - (hx - relaxed * 0.3) - (knee + relaxed), 0, 0);
      this.setR(B.toeL + o, toe, 0, 0);
    }
    // ---- pelvis: sway, roll, yaw; idle weight shift
    const ws = Math.tanh(Math.sin(t * 0.7 + tr.seed * 10) * 3);
    const sway = lerp(1, 1.7, fem);
    const pelYaw = -0.08 * Math.cos(TAU * (ph - 0.9)) * amt * (1 - run * 0.4);
    const pelRoll = pelRollOf(ph, amt, run, fem, idle, t, tr.seed);
    pelX = 0.014 * Math.sin(TAU * ph) * amt * sway * (1 - run) + idle * ws * 0.025;
    this.setR(B.pelvis, 0, pelYaw, pelRoll);
    // ---- spine and chest: lean, counter-rotation, breathing
    const breath = Math.sin(t * lerp(1.6, 2.6, run)) * lerp(0.012, 0.02, run);
    this.setR(B.spine, 0.03 + run * 0.16 + amt * 0.04, -pelYaw * 0.4, -pelRoll * 0.6);
    this.setR(B.chest, 0.02 + breath, -pelYaw * 1.2, -pelRoll * 0.4 - idle * ws * 0.015);
    // ---- head: stabilised gaze, idle glances
    const look = idle * (0.32 * Math.sin(t * 0.37 + tr.seed * 7) * Math.sin(t * 0.13 + tr.seed * 3));
    this.setR(B.neck, -0.06 - run * 0.08, -(pelYaw * -0.2) * 0.5 + look * 0.4, pelRoll * 0.3);
    this.setR(B.head, 0.04 - run * 0.04 + idle * 0.03 * Math.sin(t * 0.23), look * 0.6, -pelRoll * 0.3);
    // ---- arms: swing opposite the legs
    for (const s of [1, -1]) {
      const pp = s > 0 ? ph : (ph + 0.5) % 1;
      const hipFlex = Math.cos(TAU * (pp - 0.9));
      const swingW = 0.3 * hipFlex * size;
      const swingR = 0.75 * Math.cos(TAU * (pp - 0.86));
      const sw = lerp(swingW, swingR, run) * amt;
      const o = s > 0 ? 0 : 5;
      const elb = lerp(0.14 + 0.32 * Math.max(0, -sw), 1.45 + 0.25 * Math.sin(TAU * pp), run) * Math.max(amt, 0) + idle * 0.14;
      this.setR(B.shL + o, sw - 0.03 * amt, 0, s * (0.1 + run * 0.1 + (tr.build - 1) * 0.4) + idle * s * 0.02 * Math.sin(t * 1.6));
      this.setR(B.elL + o, -elb, 0, 0);
      this.setR(B.wrL + o, run * 0.1, -s * lerp(0.45, 0.9, run), 0);
      const curl = lerp(tr.look?.curl ?? 0.22, 1.25, run);
      this.setR(B.knL + o, 0, 0, -s * curl);
      this.setR(B.fiL + o, 0, 0, -s * curl * 1.2);
    }

    if (!dead && pose !== 'cower') this.anim.legs(this.rot, off, ph, amt, run, strideOf(sp, tr.look, tr.height), tr.height);
    this.anim.style(this.rot, tr.look, amt, run);
    if (pose === 'walk' || pose === 'watch' || pose === 'phone') this.anim.lookAt(this.rot, tr.look, p.x, p.y, p.z, p.heading, amt, this.dt);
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
    /**
     * Hold a weapon: place the gun in the person's frame (aimed, shouldered, at the low ready, on
     * the hip or over the shoulder), then solve both arms so the shooting hand wraps the grip and
     * the support hand sits on the handguard / pump / foregrip / the other hand.
     */
    const holdGun = (hm: HeldMesh, mode: 'aim' | 'carry') => {
      const m = hm.model;
      const cls = m.cls;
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
        this.addR(B.chest, 0.04, 0.03, 0);
        this.addR(B.head, 0.06, 0, 0);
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
        this.addR(B.chest, 0.03, -0.3, 0);
        this.addR(B.neck, 0.05, 0.13, 0.05);
        this.addR(B.head, 0.12, 0.15, 0.17);
        off[B.shL * 3 + 2] += 0.05;
        P.set(-0.08, eyeY - 0.075 - m.sightY, 0.03 - m.butt);
        poleR = chestLocal(-1, -0.45, -0.2);
        poleL = chestLocal(0.25, -1, 0);
      } else if (cls === 'long') {
        // low ready: butt under the shoulder, muzzle down and in
        this.addR(B.chest, 0.04, -0.18, 0);
        this.addR(B.neck, 0, 0.09, 0);
        this.addR(B.head, 0, 0.08, 0);
        Fw.set(0.25, -0.62, 0.75).normalize();
        P.set(-0.1, shY - 0.13, 0.05).addScaledVector(Fw, -m.butt);
        poleR = chestLocal(-1, -0.7, -0.3);
        poleL = chestLocal(0.4, -1, 0);
      } else if (cls === 'heavy') {
        // on the hip, leaning back against the weight
        this.addR(B.spine, -0.07, 0, 0);
        this.addR(B.chest, -0.03, -0.12, 0);
        this.addR(B.neck, 0.08, 0.08, 0);
        Fw.set(0, mode === 'aim' ? 0.03 : -0.1, 1).normalize();
        P.set(-0.15, J[B.pelvis * 3 + 1] + 0.05, 0.27);
        poleR = chestLocal(-1, -0.6, -0.4);
        poleL = chestLocal(0.8, -0.6, 0.2);
      } else if (cls === 'launcher') {
        // the tube on the right shoulder, eye to the sight on its left
        this.addR(B.chest, 0.02, -0.22, 0);
        this.addR(B.neck, 0.1, 0.1, 0.08);
        this.addR(B.head, 0.12, 0.12, 0.2);
        off[B.shL * 3 + 2] += 0.04;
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
        const piv = this.s.set(J[B.shR * 3], shY, J[B.shR * 3 + 2]);
        P.sub(piv).applyAxisAngle(_x, a).add(piv);
        Fw.applyAxisAngle(_x, a);
        U.applyAxisAngle(_x, a);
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
      const Gc = this.G.makeBasis(L, U, Fw).setPosition(P).premultiply(this.chestInverse(pelX));
      // shooting hand
      const Hw = this.L.copy(Gc).multiply(hm.fromHand);
      const he = Hw.elements;
      armIK(-1, chestLocal(he[12], he[13], he[14]), poleR, chestLocal(-he[4], -he[5], -he[6]), chestLocal(he[8], he[9], he[10]));
      fist(-1, cls === 'bat' ? 1 : 0.85);
      // support hand
      if (support && m.support) {
        const sp = m.support;
        const c = chestLocal(sp.c[0], sp.c[1], sp.c[2] + (m.moving?.kind === 'pump' ? this.travel(m) : 0)).applyMatrix4(Gc);
        const fl = chestLocal(sp.f[0], sp.f[1], sp.f[2]).transformDirection(Gc);
        const tl = chestLocal(sp.t[0], sp.t[1], sp.t[2]).transformDirection(Gc);
        const qL = basis(fl, tl, new THREE.Quaternion());
        c.sub(FIST_L.clone().applyQuaternion(qL));
        armIK(1, c, poleL, fl, tl);
        fist(1, 0.75);
      }
    };
    const hm = p.gun ? this.inHand(p, tr) : null;
    // the chest-frame origin is the chest joint; shoulders sit ~0.16 above it
    if (pose === 'aim' && hm) {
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
    } else if (pose === 'punch') {
      this.addR(B.chest, 0.05, 0.3, 0);
      this.addR(B.neck, 0, -0.2, 0);
      armIK(-1, chestLocal(-0.04, 0.15, 0.56), chestLocal(-1, -0.3, -0.5), chestLocal(0, 0, 1), chestLocal(0, 1, 0));
      armIK(1, chestLocal(0.07, 0.22, 0.24), chestLocal(1, -1, -0.3), chestLocal(-0.3, 0.6, 0.7), chestLocal(0, 0.5, -1));
      fist(-1, 1);
      fist(1, 1);
    } else if (pose === 'phone') {
      this.addR(B.head, 0.12, 0.05, -0.12);
      armIK(-1, chestLocal(-0.085, 0.31, 0.055), chestLocal(-1, -1, -0.2), chestLocal(0.25, 1, -0.15), chestLocal(0, 0, -1));
      fist(-1, 0.45);
    } else if (pose === 'watch') {
      if (tr.watch === 0) {
        // arms crossed
        armIK(1, chestLocal(-0.09, 0.04, 0.16), chestLocal(1, -1, 0.2), chestLocal(-1, 0.1, 0), chestLocal(0, 0, 1));
        armIK(-1, chestLocal(0.1, 0.07, 0.17), chestLocal(-1, -1, 0.2), chestLocal(1, -0.1, 0.1), chestLocal(0, 0, 1));
      } else {
        // hands on hips
        armIK(1, chestLocal(0.17 * tr.build, -0.3, 0.03), chestLocal(1, 0, -0.6), chestLocal(-0.3, -1, 0.4), chestLocal(0, -0.4, 1));
        armIK(-1, chestLocal(-0.17 * tr.build, -0.3, 0.03), chestLocal(-1, 0, -0.6), chestLocal(0.3, -1, 0.4), chestLocal(0, -0.4, 1));
      }
      this.addR(B.head, 0.03, 0, 0);
    } else if (pose === 'walk' && idle > 0.6 && !p.gun && tr.look?.texting) {
      // looking at a phone held in both hands
      armIK(-1, chestLocal(-0.05, -0.06, 0.27), chestLocal(-1, -1, -0.3), chestLocal(0.1, 0.3, 1), chestLocal(-1, 0, 0));
      armIK(1, chestLocal(0.02, -0.09, 0.25), chestLocal(1, -1, -0.3), chestLocal(-0.3, 0.2, 1), chestLocal(1, 0, 0));
      this.addR(B.neck, 0.22, 0, 0);
      this.addR(B.head, 0.32, 0, 0);
      this.anim.texting = true;
    } else if (pose === 'walk' && idle > 0.6 && !p.gun && tr.idle === 1 && tr.outfit[7] !== 3 && tr.outfit[7] !== 7) {
      // hands in the front pockets
      for (const s of [1, -1]) armIK(s, chestLocal(s * 0.135 * tr.build, -0.37, 0.07), chestLocal(s, -0.2, -0.8), chestLocal(-s * 0.15, -1, 0.3), chestLocal(0, 0, 1));
    } else if (pose === 'walk' && hm && hm.model.cls !== 'knife') {
      // long guns at the low ready, heavy ones on the hip, the launcher on the shoulder, a bat over it
      holdGun(hm, 'carry');
    } else if (pose === 'walk' && hm) {
      // a pistol / knife / bat held down at the side
      this.addR(B.shR, -0.08, 0, 0);
      this.setR(B.elR, -0.35 - run * 0.8, 0, 0);
      this.setR(B.wrR, 0.25, 0.3, 0);
      fist(-1, 0.8);
    }
    if (hm && pose !== 'aim') fist(-1, 0.8);

    if (pose === 'cower') {
      this.setR(B.spine, 0.35, 0, 0);
      this.setR(B.chest, 0.3, 0, 0);
      this.setR(B.neck, 0.25, 0, 0);
      this.setR(B.head, 0.25, 0, 0);
      this.setR(B.pelvis, 0.25, 0, 0);
      armIK(1, chestLocal(0.06, 0.44, 0.14), chestLocal(1, 0.2, 0.8), chestLocal(-0.6, 0.4, -0.2), chestLocal(0, 1, 0));
      armIK(-1, chestLocal(-0.06, 0.44, 0.14), chestLocal(-1, 0.2, 0.8), chestLocal(0.6, 0.4, -0.2), chestLocal(0, 1, 0));
      const thigh = -off[B.kneeL * 3 + 1];
      const shin = -off[B.ankL * 3 + 1];
      for (const s of [1, -1]) {
        const o = s > 0 ? 0 : 4;
        // pelvis tilted 0.25: the hip-to-ankle vector in the pelvis frame rotates with it
        const [hx, kx] = ikLeg(-0.47, 0.16 + 0.12, thigh, shin);
        this.setR(B.hipL + o, hx - 0.25, 0, s * 0.18);
        this.setR(B.kneeL + o, kx, 0, 0);
        this.setR(B.ankL + o, -(hx - 0.25) - kx - 0.25 + 0.2, 0, 0);
        this.setR(B.toeL + o, -0.3, 0, 0);
      }
      pelY = -0.38;
      pelZ = -0.06;
    }
    // ---- dead: fall back, then lie loose
    let fall = 0;
    if (dead) {
      fall = Math.min(1, p.deadTime * 2.6);
      const lie = smooth(0.6, 1, fall);
      const buckle = Math.sin(fall * Math.PI) * 0.9;
      const v2 = tr.seed;
      for (const s of [1, -1]) {
        const o = s > 0 ? 0 : 5;
        const l = s > 0 ? 0 : 4;
        this.setR(B.shL + o, lerp(-0.3, -0.2 - v2 * 0.6 * (s > 0 ? 1 : 0), lie), 0, s * lerp(0.4, 0.9 + v2 * 0.6, lie));
        this.setR(B.elL + o, -lerp(0.3, 0.25 + (s > 0 ? v2 : 1 - v2) * 0.9, lie), 0, 0);
        this.setR(B.wrL + o, 0, -s * 0.6, 0);
        this.setR(B.knL + o, 0, 0, -s * 0.5);
        this.setR(B.fiL + o, 0, 0, -s * 0.6);
        this.setR(B.hipL + l, -buckle * 0.6 - lie * (s > 0 ? v2 * 0.4 : 0.05), 0, s * lerp(0.03, 0.12, lie));
        this.setR(B.kneeL + l, buckle * 1.2 + lie * (s > 0 ? v2 * 0.7 : 0.1), 0, 0);
        this.setR(B.ankL + l, 0.5 * lie, 0, 0);
        this.setR(B.toeL + l, 0, 0, 0);
      }
      this.setR(B.pelvis, 0, 0, 0);
      this.setR(B.spine, -0.05 * lie, 0, 0);
      this.setR(B.chest, -0.05 * lie, 0, 0);
      this.setR(B.neck, 0, (v2 - 0.5) * 1.2 * lie, 0);
      this.setR(B.head, -0.15 * lie, (v2 - 0.5) * 0.6 * lie, 0);
      pelX = 0;
    }

    // ---- forward kinematics
    const W = this.W;
    const root = this.M;
    this.e.set(-fall * Math.PI / 2, p.heading, 0, 'YXZ');
    this.q.setFromEuler(this.e);
    const hscale = tr.height;
    root.compose(this.v.set(p.x, p.y + 0.01 + fall * 0.13, p.z), this.q, this.s.set(hscale, hscale, hscale));
    for (let b = 0; b < NBONES; b++) {
      const pa = PARENT[b];
      const R = this.anim.blend(b, this.ikSet[b] ? this.Rq[b] : this.q.setFromEuler(this.e.set(this.rot[b * 3], this.rot[b * 3 + 1], this.rot[b * 3 + 2], 'XYZ')));
      let ox = off[b * 3], oy = off[b * 3 + 1], oz = off[b * 3 + 2];
      if (b === B.pelvis) {
        ox += pelX;
        oy += pelY;
        oz += pelZ;
      }
      this.M2.compose(this.v.set(ox, oy, oz), R, this.s.set(1, 1, 1));
      W[b].multiplyMatrices(pa >= 0 ? W[pa] : root, this.M2);
    }
    // ---- keep the feet on the ground (walk bob falls out of this)
    if (!dead) {
      let low = Infinity;
      for (const [ank, toe] of [[B.ankL, B.toeL], [B.ankR, B.toeR]]) {
        // heel and toe tip, from the ankle and toe frames
        const heel = this.v.set(0, -0.068, -0.05).applyMatrix4(W[ank]).y;
        const ball = this.v.set(0, -0.01, 0).applyMatrix4(W[toe]).y;
        const tip = this.v.set(0, -0.012, 0.07).applyMatrix4(W[toe]).y;
        low = Math.min(low, heel, ball, tip);
      }
      const flight = run * 0.04 * Math.max(0, Math.sin(TAU * ph * 2 - 1.2));
      const dy = p.y + 0.012 + flight - low;
      if (Math.abs(dy) < 0.6) for (const m of W) m.elements[13] += dy;
    }
    // ---- write skin matrices
    const blk = this.block;
    const bindInv = bt.bindInv;
    for (let b = 0; b < NBONES; b++) {
      this.M2.copy(W[b]).multiply(this.boneScale(b, tr)).multiply(bindInv[b]);
      blk.set(this.M2.elements, b * 16);
    }
    void dist;
  }
}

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
