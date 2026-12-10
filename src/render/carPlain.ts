/**
 * One material for every plain part of a car's merged copy (vehicleLod.ts, drawn instanced by carBatch.ts).
 *
 * A merged copy keeps one mesh per material slot, and every slot is a draw per kind and paint colour (and
 * one per car for whatever can't be batched). A sedan's copy had ~30 slots: the plain parts baked into
 * five vertex-coloured materials (three roughness steps, two metal ones), and a dozen more opaque, untextured
 * stock materials kept apart only because they were MeshPhysical (piano-black trim and lamp lenses with a
 * clear coat), self-lit (lenses, screens) or double-sided (cabin trim). Here all of those share ONE
 * material: base colour as the vertex colour, and roughness, metalness, clear coat, clear-coat roughness and
 * emissive per vertex (`carPbr`, `carEmi`), so each car is the same picture in a third of the draws. A
 * double-sided part is baked with its back faces as a second, flipped copy (same lighting as DoubleSide).
 * The unlit lamp emitters (opaque MeshBasic glows) likewise share one vertex-coloured glow material.
 *
 * Both are fixed programs (one each, compiled behind the loading screen with the rest of LOD_MATERIALS):
 * nothing here depends on the colours or levels baked into a template.
 */
import * as THREE from 'three';

/** What a plain part's material looks like, as baked per vertex. */
export interface PlainLook {
  color: THREE.Color;
  rough: number;
  metal: number;
  coat: number;
  coatRough: number;
  /** Emissive colour times its intensity. */
  emissive: THREE.Color;
  /** Drawn from both sides (baked with a flipped copy of every triangle). */
  twoSided: boolean;
}

/** Emissive is stored as bytes, divided by this (lens and screen glows stay well under it). */
export const EMI_RANGE = 2;

const PROTO_OBC = THREE.Material.prototype.onBeforeCompile;
const PROTO_KEY = THREE.Material.prototype.customProgramCacheKey;

/** Any texture slot set? */
function textured(m: THREE.MeshPhysicalMaterial): boolean {
  return !!(
    m.map || m.lightMap || m.aoMap || m.emissiveMap || m.bumpMap || m.normalMap || m.displacementMap || m.roughnessMap ||
    m.metalnessMap || m.alphaMap || (m.isMeshPhysicalMaterial && (m.clearcoatMap || m.clearcoatRoughnessMap || m.clearcoatNormalMap ||
      m.sheenColorMap || m.sheenRoughnessMap || m.transmissionMap || m.thicknessMap || m.specularIntensityMap || m.specularColorMap ||
      m.iridescenceMap || m.iridescenceThicknessMap || m.anisotropyMap))
  );
}

/** Drawn the stock way (no shader hooks, ordinary blending and depth, nothing unusual)? */
function stock(m: THREE.Material): boolean {
  if (m.onBeforeCompile !== PROTO_OBC || m.customProgramCacheKey !== PROTO_KEY) return false;
  if (m.transparent || m.opacity < 1 || m.alphaTest > 0 || m.alphaHash || m.alphaToCoverage) return false;
  if (m.blending !== THREE.NormalBlending || !m.depthTest || !m.depthWrite || !m.colorWrite || m.polygonOffset) return false;
  if (m.vertexColors || m.side === THREE.BackSide || m.clippingPlanes?.length || m.premultipliedAlpha || m.dithering) return false;
  if ((m as { wireframe?: boolean }).wireframe || (m as { flatShading?: boolean }).flatShading) return false;
  if ((m as { fog?: boolean }).fog === false) return false;
  // (Standard / Physical carry their own STANDARD / PHYSICAL defines: anything else is a variant)
  for (const k of Object.keys(m.defines ?? {})) if (k !== 'STANDARD' && k !== 'PHYSICAL') return false;
  return true;
}

/**
 * The look of a material that can be baked into the shared plain material, or null (the paint, glass,
 * anything textured, see-through, with its own shader or physical extras beyond a clear coat).
 */
export function plainLook(mt: THREE.Material, isPaint = false): PlainLook | null {
  const m = mt as THREE.MeshPhysicalMaterial;
  if (isPaint || !m.isMeshStandardMaterial || !stock(mt) || textured(m) || !m.toneMapped) return null;
  // (the reflection map: the shared material lights with the scene's, the same texture at strength 1)
  if (m.envMap && m.envMapIntensity !== 1) return null;
  if (m.envMapRotation && (m.envMapRotation.x !== 0 || m.envMapRotation.y !== 0 || m.envMapRotation.z !== 0)) return null;
  let coat = 0;
  let coatRough = 0;
  if (m.isMeshPhysicalMaterial) {
    if (m.transmission > 0 || m.sheen > 0 || m.iridescence > 0 || m.anisotropy > 0 || m.dispersion > 0) return null;
    if (Math.abs(m.ior - 1.5) > 1e-6 || m.specularIntensity !== 1 || m.specularColor.getHex() !== 0xffffff) return null;
    if (m.clearcoat > 0 && (m.clearcoatNormalScale.x !== 1 || m.clearcoatNormalScale.y !== 1)) return null;
    coat = m.clearcoat;
    coatRough = m.clearcoatRoughness;
  }
  return {
    color: m.color.clone(),
    rough: m.roughness,
    metal: m.metalness,
    coat,
    coatRough,
    emissive: m.emissive.clone().multiplyScalar(m.emissiveIntensity),
    twoSided: m.side === THREE.DoubleSide,
  };
}

/** An opaque, unlit, untextured glow (MeshBasic, not tone-mapped): its colour, else null. */
export function glowColor(mt: THREE.Material): THREE.Color | null {
  const m = mt as THREE.MeshBasicMaterial;
  if (!m.isMeshBasicMaterial || !stock(mt) || m.toneMapped || m.side !== THREE.FrontSide) return null;
  if (m.map || m.alphaMap || m.aoMap || m.lightMap || m.specularMap || m.envMap) return null;
  return m.color.clone();
}

/**
 * Position + normal + colour (and, for a plain part, `carPbr` / `carEmi`) per vertex, unindexed, with a
 * flipped copy of every triangle for a two-sided part. The input geometry is untouched.
 */
export function bakePart(g: THREE.BufferGeometry, color: THREE.Color, look: PlainLook | null): THREE.BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g;
  const pos = src.attributes.position as THREE.BufferAttribute;
  let nor = src.attributes.normal as THREE.BufferAttribute | undefined;
  let tmp: THREE.BufferGeometry | null = null;
  if (!nor) {
    tmp = new THREE.BufferGeometry();
    tmp.setAttribute('position', pos);
    tmp.computeVertexNormals();
    nor = tmp.attributes.normal as THREE.BufferAttribute;
  }
  const n = pos.count;
  const sides = look?.twoSided ? 2 : 1;
  const total = n * sides;
  const P = new Float32Array(total * 3);
  const N = new Float32Array(total * 3);
  const C = new Float32Array(total * 3);
  for (let i = 0; i < n; i++) {
    P[i * 3] = pos.getX(i);
    P[i * 3 + 1] = pos.getY(i);
    P[i * 3 + 2] = pos.getZ(i);
    N[i * 3] = nor.getX(i);
    N[i * 3 + 1] = nor.getY(i);
    N[i * 3 + 2] = nor.getZ(i);
  }
  if (sides === 2) {
    // The back faces: each triangle again, wound the other way, normals reversed.
    const tri = n - (n % 3);
    for (let t = 0; t < tri; t += 3) {
      for (let k = 0; k < 3; k++) {
        const from = t + (k === 0 ? 0 : k === 1 ? 2 : 1);
        const to = n + t + k;
        for (let c = 0; c < 3; c++) {
          P[to * 3 + c] = P[from * 3 + c];
          N[to * 3 + c] = -N[from * 3 + c];
        }
      }
    }
  }
  for (let i = 0; i < total; i++) {
    C[i * 3] = color.r;
    C[i * 3 + 1] = color.g;
    C[i * 3 + 2] = color.b;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('color', new THREE.BufferAttribute(C, 3));
  if (look) {
    const pbr = new Uint8Array(total * 4);
    const emi = new Uint8Array(total * 3);
    const b = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 255);
    const r = b(look.rough);
    const mt = b(look.metal);
    const cc = b(look.coat);
    const cr = b(look.coatRough);
    const er = b(look.emissive.r / EMI_RANGE);
    const eg = b(look.emissive.g / EMI_RANGE);
    const eb = b(look.emissive.b / EMI_RANGE);
    for (let i = 0; i < total; i++) {
      pbr[i * 4] = r;
      pbr[i * 4 + 1] = mt;
      pbr[i * 4 + 2] = cc;
      pbr[i * 4 + 3] = cr;
      emi[i * 3] = er;
      emi[i * 3 + 1] = eg;
      emi[i * 3 + 2] = eb;
    }
    out.setAttribute('carPbr', new THREE.BufferAttribute(pbr, 4, true));
    out.setAttribute('carEmi', new THREE.BufferAttribute(emi, 3, true));
  }
  if (src !== g) src.dispose();
  tmp?.dispose();
  return out;
}

/**
 * As `bakePart`, but indexed (the near copies, carNear.ts, keep a whole car at full detail: unindexed it
 * was ~3x the vertices). A two-sided part gets its vertices again with the normals reversed and every
 * triangle again wound the other way. The input geometry is untouched.
 */
export function bakePartIndexed(g: THREE.BufferGeometry, color: THREE.Color, look: PlainLook | null): THREE.BufferGeometry {
  const pos = g.attributes.position as THREE.BufferAttribute;
  let nor = g.attributes.normal as THREE.BufferAttribute | undefined;
  let tmp: THREE.BufferGeometry | null = null;
  if (!nor) {
    tmp = new THREE.BufferGeometry();
    tmp.setAttribute('position', pos);
    if (g.index) tmp.setIndex(g.index);
    tmp.computeVertexNormals();
    nor = tmp.attributes.normal as THREE.BufferAttribute;
  }
  const n = pos.count;
  const sides = look?.twoSided ? 2 : 1;
  const total = n * sides;
  const P = new Float32Array(total * 3);
  const N = new Float32Array(total * 3);
  const C = new Float32Array(total * 3);
  for (let i = 0; i < n; i++) {
    for (let s = 0; s < sides; s++) {
      const o = (i + s * n) * 3;
      const f = s ? -1 : 1;
      P[o] = pos.getX(i);
      P[o + 1] = pos.getY(i);
      P[o + 2] = pos.getZ(i);
      N[o] = nor.getX(i) * f;
      N[o + 1] = nor.getY(i) * f;
      N[o + 2] = nor.getZ(i) * f;
    }
  }
  for (let i = 0; i < total; i++) {
    C[i * 3] = color.r;
    C[i * 3 + 1] = color.g;
    C[i * 3 + 2] = color.b;
  }
  const ic = g.index ? g.index.count : n - (n % 3);
  const I = total > 65535 ? new Uint32Array(ic * sides) : new Uint16Array(ic * sides);
  for (let k = 0; k < ic; k++) I[k] = g.index ? g.index.getX(k) : k;
  if (sides === 2) {
    // The back faces: each triangle again on the reversed-normal vertices, wound the other way.
    for (let t = 0; t + 2 < ic; t += 3) {
      I[ic + t] = I[t] + n;
      I[ic + t + 1] = I[t + 2] + n;
      I[ic + t + 2] = I[t + 1] + n;
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('color', new THREE.BufferAttribute(C, 3));
  out.setIndex(new THREE.BufferAttribute(I, 1));
  if (look) {
    const pbr = new Uint8Array(total * 4);
    const emi = new Uint8Array(total * 3);
    const b = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 255);
    const r = b(look.rough);
    const mt = b(look.metal);
    const cc = b(look.coat);
    const cr = b(look.coatRough);
    const er = b(look.emissive.r / EMI_RANGE);
    const eg = b(look.emissive.g / EMI_RANGE);
    const eb = b(look.emissive.b / EMI_RANGE);
    for (let i = 0; i < total; i++) {
      pbr[i * 4] = r;
      pbr[i * 4 + 1] = mt;
      pbr[i * 4 + 2] = cc;
      pbr[i * 4 + 3] = cr;
      emi[i * 3] = er;
      emi[i * 3 + 1] = eg;
      emi[i * 3 + 2] = eb;
    }
    out.setAttribute('carPbr', new THREE.BufferAttribute(pbr, 4, true));
    out.setAttribute('carEmi', new THREE.BufferAttribute(emi, 3, true));
  }
  tmp?.dispose();
  return out;
}

function makePlain(): THREE.MeshPhysicalMaterial {
  // clearcoat > 0 so the program has the clear-coat path (each vertex says how much: 0 on most parts)
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0, emissive: 0xffffff });
  m.name = 'carPlain';
  const lights = THREE.ShaderChunk.lights_physical_fragment
    .replace('material.clearcoat = clearcoat;', 'material.clearcoat = vCarPbr.z;')
    .replace('material.clearcoatRoughness = clearcoatRoughness;', 'material.clearcoatRoughness = vCarPbr.w;');
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 carPbr;\nattribute vec3 carEmi;\nvarying vec4 vCarPbr;\nvarying vec3 vCarEmi;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCarPbr = carPbr;\nvCarEmi = carEmi;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vCarPbr;\nvarying vec3 vCarEmi;')
      .replace('vec3 totalEmissiveRadiance = emissive;', `vec3 totalEmissiveRadiance = vCarEmi * ${EMI_RANGE.toFixed(1)};`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vCarPbr.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vCarPbr.y;')
      .replace('#include <lights_physical_fragment>', lights);
  };
  m.customProgramCacheKey = () => 'carPlain';
  return m;
}

/** The shared plain-part material (vertex colour + per-vertex roughness, metalness, clear coat, glow). */
export const CAR_PLAIN = makePlain();
/** The shared lamp-emitter material (opaque unlit glows, colour per vertex). */
export const CAR_GLOW = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
CAR_GLOW.name = 'carGlow';

/** The shader edits found their targets (tests: a three.js update that renames a chunk line fails loudly). */
export function plainShaderHooksOk(): boolean {
  const lp = THREE.ShaderChunk.lights_physical_fragment;
  const frag = THREE.ShaderLib.physical.fragmentShader;
  return (
    lp.includes('material.clearcoat = clearcoat;') &&
    lp.includes('material.clearcoatRoughness = clearcoatRoughness;') &&
    frag.includes('vec3 totalEmissiveRadiance = emissive;') &&
    frag.includes('#include <roughnessmap_fragment>') &&
    frag.includes('#include <metalnessmap_fragment>') &&
    frag.includes('#include <lights_physical_fragment>') &&
    THREE.ShaderLib.physical.vertexShader.includes('#include <begin_vertex>')
  );
}
