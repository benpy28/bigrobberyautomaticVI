/**
 * Ultra: photoreal procedural vehicles.
 *
 * Bodies are lofted surfaces (vehicleLoft.ts): rounded sections swept along the
 * car with real wheel arches, a sculpted bonnet and boot, flush glazing and a
 * tumblehome glasshouse split into window glass, pillars and black frames.
 * Lamps, grilles and trim are conformal slabs laid on the body surface. Paint is
 * a clear-coated physical material with shut-lines, fuel flap, road grime, an
 * orange-peel clear coat, liveries (police, taxi, fleet lettering) and the street
 * mirrored in its lower half. Wheels have tread and sidewall lettering (bump),
 * several rim designs, discs and calipers that don't spin. Every car gets a soft
 * contact shadow. Geometry is built once per kind and shared; small interior
 * parts switch off for distant cars.
 *
 * All shapes, liveries and lettering are original. Nothing here touches the simulation.
 */
import { PART_INDEX, partAnchor, type PartId } from '../vehicle/parts';
import type { VehicleState } from '../vehicle/vehicle';
import * as THREE from 'three';
import { placeHoleOnSurface } from './carHoles';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { VehicleSpec } from '../vehicle/specs';
import { CHROME, CYL, GLASS, glow, mat, RIM } from './materials';
import { buildGlasshouse, buildLower, Design, glassTop, Kit, Outline, patch, section, sectionX, sideCut } from './vehicleLoft';
import { appendSoup, doorBottom, doorOutline, doorStations, emptySoup, inDoor, soupCount, splitSoup, type DoorShape, type Field, type Soup } from './doorCut';
import { BodyCut, DoorRig, type DoorMaker } from './doorRig';
import { drawnSeat } from '../ai/drivers';
import { FIRE_CAB_SHARE, FIRE_PUMP_Y } from './emergencyLook';
import { contactShadow, fitText, liveryTexture, LiverySpec, plateAtlas, PLATE_COUNT, signTexture, tyreBumpMap } from './vehicleTex';

// ------------------------------------------------------------------ materials

/** Materials that should mirror the sky (paint clear-coat, chrome, rims, glass). */
const reflective = new Set<THREE.MeshStandardMaterial>([CHROME, RIM, GLASS]);
let envTex: THREE.Texture | null = null;

/** Ultra: hand every reflective vehicle material the baked sky map. */
export function setVehicleEnv(tex: THREE.Texture): void {
  const first = !envTex;
  envTex = tex;
  for (const m of reflective) {
    m.envMap = tex;
    if (first) m.needsUpdate = true;
  }
}

const track = <T extends THREE.MeshStandardMaterial>(m: T): T => {
  if (envTex) m.envMap = envTex;
  reflective.add(m);
  return m;
};

/** The street mirrored in the lower half of glossy surfaces: a horizon line on doors and glass. */
const GROUND_GLSL = /* glsl */ `
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
{
  vec3 upV = ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz;
  vec3 gcol = getIBLIrradiance( upV ) * uGround.rgb;
  vec3 rv = transformDirectionByInverseViewMatrix( reflect( -geometryViewDir, geometryNormal ), viewMatrix );
  radiance = mix( radiance, gcol, smoothstep( 0.03, -0.1, rv.y ) * uGround.w );
  #ifdef USE_CLEARCOAT
  vec3 rc = transformDirectionByInverseViewMatrix( reflect( -geometryViewDir, geometryClearcoatNormal ), viewMatrix );
  clearcoatRadiance = mix( clearcoatRadiance, gcol, smoothstep( 0.03, -0.1, rc.y ) * uGround.w );
  #endif
}
#endif
`;
const groundU = { value: new THREE.Vector4(0.035, 0.035, 0.038, 0.85) };

/**
 * The pane material is shared (the renderer swaps it for cracked glass by identity), so per-car
 * glass state rides on constant vertex attributes: `gcar` (dirt, tint) per car, `gwipe` (wiper
 * pivots and lengths) and `gscr` (windscreen base) per kind. Other users of the material read zeros.
 */
/** Road film on the glass: dust and spray, a clean fan where each wiper sweeps the windscreen. */
const GLASS_DIRT = /* glsl */ `
float gDirt = 0.0;
if ( vGC.x > 0.0 && dot( vGN, vGN ) > 0.25 ) {
  vec3 gp = vGP;
  float n = gnoise( gp * vec3( 8.0, 15.0, 8.0 ) );
  float n2 = gnoise( gp * 55.0 );
  if ( vGN.z > 0.3 && gp.z > 0.0 ) {
    float up = length( vec2( gp.y - vGS.x, gp.z - vGS.y ) );
    float wiped = 0.0;
    float rim = 0.0;
    for ( int i = 0; i < 2; i++ ) {
      float px = i == 0 ? vGW.x : vGW.z;
      float len = i == 0 ? vGW.y : vGW.w;
      vec2 q = vec2( px - gp.x, up );
      float r = length( q );
      float a = atan( q.y, q.x );
      float arc = smoothstep( 0.05, 0.09, r ) * ( 1.0 - smoothstep( len - 0.015, len + 0.015, r ) ) * ( 1.0 - smoothstep( 1.9, 2.0, a ) );
      wiped = max( wiped, arc );
      rim = max( rim, ( 1.0 - smoothstep( 0.0, 0.03, abs( r - len - 0.02 ) ) ) * step( a, 2.0 ) );
    }
    gDirt = vGC.x * ( ( 0.35 + 0.45 * n ) * ( 1.0 - wiped * 0.92 ) + rim * 0.35 );
  } else if ( vGN.z < -0.3 ) {
    gDirt = vGC.x * ( 0.3 + 0.45 * n );
  } else {
    gDirt = vGC.x * ( 0.12 + 0.4 * ( 1.0 - smoothstep( vGS.x, vGS.x + 0.3, gp.y ) ) ) * ( 0.5 + 0.5 * n );
  }
  gDirt = clamp( gDirt * ( 0.7 + 0.3 * n2 ), 0.0, 0.85 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.16, 0.145, 0.12 ), gDirt );
}
`;

/**
 * Car glass: tinted, with Fresnel opacity (see-through face on, a mirror at grazing angles) and
 * reflections that aren't faded by the transparency. Keeps roughness >= 0.12 (sun glints).
 * The car glass (`dirt`) also carries per-car road film and tint.
 */
function glassShader(m: THREE.MeshStandardMaterial, opacity: number, useWin = false, dirt = false): void {
  m.premultipliedAlpha = true;
  const u = { value: opacity };
  m.onBeforeCompile = (s) => {
    s.uniforms.uGround = groundU;
    s.uniforms.uGlassA = u;
    s.vertexShader = s.vertexShader
      .replace('void main() {', 'attribute float win;\nattribute float win2;\nattribute vec3 bodyPos;\nattribute vec3 bodyN;\nattribute vec2 gcar;\nattribute vec4 gwipe;\nattribute vec2 gscr;\nvarying float vWin;\nvarying float vTint;\nvarying vec3 vGP;\nvarying vec3 vGN;\nvarying vec2 vGC;\nvarying vec4 vGW;\nvarying vec2 vGS;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWin = win;\nvTint = win2;\nvGP = bodyPos;\nvGN = bodyN;\nvGC = gcar;\nvGW = gwipe;\nvGS = gscr;');
    s.fragmentShader = s.fragmentShader
      .replace(
        'void main() {',
        `uniform vec4 uGround;
uniform float uGlassA;
varying float vWin;
varying float vTint;
varying vec3 vGP;
varying vec3 vGN;
varying vec2 vGC;
varying vec4 vGW;
varying vec2 vGS;
float ghash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float gnoise( vec3 x ) {
  vec3 i = floor( x ); vec3 f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( ghash( i ), ghash( i + vec3( 1, 0, 0 ) ), f.x ), mix( ghash( i + vec3( 0, 1, 0 ) ), ghash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( ghash( i + vec3( 0, 0, 1 ) ), ghash( i + vec3( 1, 0, 1 ) ), f.x ), mix( ghash( i + vec3( 0, 1, 1 ) ), ghash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
void main() {` + (useWin ? '\nif ( vWin < 0.0 ) discard;' : ''),
      )
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + (dirt ? GLASS_DIRT : 'float gDirt = 0.0;'))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.7, gDirt );')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + GROUND_GLSL)
      .replace(
        '#include <opaque_fragment>',
        `float fres = pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 4.0 );
        float ga = mix( vTint > 0.5 || vGC.y > 0.5 ? max( uGlassA, 0.86 ) : uGlassA, 1.0, fres );
        ga = mix( ga, 1.0, gDirt * 0.85 );
        float gs = 1.0 - gDirt * 0.65;
        gl_FragColor = vec4( totalDiffuse * ga + ( reflectedLight.directSpecular * 0.45 + reflectedLight.indirectSpecular ) * gs + totalEmissiveRadiance, ga );`,
      );
  };
  m.customProgramCacheKey = () => 'carglass' + (useWin ? 'w' : '') + (dirt ? 'd' : '');
}

/**
 * Shattered safety glass for the HD panes: frosted and crazed into small cells (3D Voronoi on the
 * body-space position), still cut to the window shapes. The renderer uses it in place of its own
 * cracked material (VehicleModel.cracked).
 */
let crackedMat: THREE.MeshStandardMaterial | null = null;
export function crackedHD(): THREE.Material {
  if (crackedMat) return crackedMat;
  const m = new THREE.MeshStandardMaterial({ color: 0x9aa6b2, roughness: 0.5, metalness: 0.1, transparent: true, opacity: 0.9 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('void main() {', 'attribute float win;\nattribute vec3 bodyPos;\nvarying float vWin;\nvarying vec3 vBP;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWin = win;\nvBP = bodyPos;');
    s.fragmentShader = s.fragmentShader
      .replace(
        'void main() {',
        `varying float vWin;
varying vec3 vBP;
vec3 hash3( vec3 p ) {
  p = vec3( dot( p, vec3( 127.1, 311.7, 74.7 ) ), dot( p, vec3( 269.5, 183.3, 246.1 ) ), dot( p, vec3( 113.5, 271.9, 124.6 ) ) );
  return fract( sin( p ) * 43758.5453 );
}
void main() {
if ( vWin < 0.0 ) discard;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 q = vBP * 26.0;
  vec3 c = floor( q );
  float d1 = 9.0, d2 = 9.0;
  float id = 0.0;
  for ( int i = -1; i <= 1; i++ ) for ( int j = -1; j <= 1; j++ ) for ( int k = -1; k <= 1; k++ ) {
    vec3 g = c + vec3( float( i ), float( j ), float( k ) );
    vec3 h = hash3( g );
    float d = length( g + h - q );
    if ( d < d1 ) { d2 = d1; d1 = d; id = h.x; } else if ( d < d2 ) d2 = d;
  }
  float edge = 1.0 - smoothstep( 0.0, 0.06, d2 - d1 );
  diffuseColor.rgb *= 0.55 + 0.35 * id;
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.95 ), edge * 0.8 );
  diffuseColor.a = mix( 0.62, 0.95, edge );
}`,
      );
  };
  m.customProgramCacheKey = () => 'carcracked';
  crackedMat = m;
  return m;
}

let inited = false;
function initMaterials(): void {
  if (inited) return;
  inited = true;
  // The shared window glass (the renderer swaps it for cracked glass by identity, so tune it in place).
  GLASS.color.setHex(0x0b1014);
  GLASS.roughness = 0.12;
  GLASS.metalness = 0;
  GLASS.opacity = 1;
  glassShader(GLASS, 0.66, true, true);
  GLASS.needsUpdate = true;
  CHROME.roughness = 0.14;
}

const M = new Map<string, THREE.Material>();
function std(key: string, make: () => THREE.Material): THREE.Material {
  let m = M.get(key);
  if (!m) M.set(key, (m = make()));
  return m;
}

let seatTex: THREE.CanvasTexture | null = null;
/** Seat upholstery: fluted centre panels between stitched bolsters (UVs are per box face). */
function seatTexture(): THREE.CanvasTexture {
  if (seatTex) return seatTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#a0a0a0';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#8c8c8c';
  g.fillRect(28, 0, 72, 128);
  for (let y = 6; y < 128; y += 14) {
    g.fillStyle = '#6e6e6e';
    g.fillRect(28, y, 72, 3);
  }
  g.strokeStyle = '#c8c8c8';
  g.setLineDash([3, 3]);
  g.lineWidth = 1.2;
  for (const x of [26, 102]) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, 128);
    g.stroke();
  }
  g.fillStyle = '#5a5a5a';
  g.fillRect(24, 0, 2, 128);
  g.fillRect(102, 0, 2, 128);
  seatTex = new THREE.CanvasTexture(c);
  seatTex.colorSpace = THREE.SRGBColorSpace;
  return seatTex;
}

/** Shared non-paint materials by key. */
function material(key: string): THREE.Material {
  switch (key) {
    case 'glass': return GLASS;
    case 'chrome': return CHROME;
    case 'headlight': return glow(0xfff6d8);
    case 'drl': return glow(0xe6f2ff);
    case 'brake': return mat(0x5a0a10, { emissive: 0x400008, ei: 1 });
    case 'sirenR': return mat(0x550000);
    case 'sirenB': return mat(0x000055);
    case 'gloss': return std(key, () => track(new THREE.MeshPhysicalMaterial({ color: 0x050607, roughness: 0.22, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.13 })));
    case 'satin': return std(key, () => track(new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.5, metalness: 0.2 })));
    case 'plastic': return std(key, () => new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.78 }));
    case 'under': return std(key, () => new THREE.MeshStandardMaterial({ color: 0x131314, roughness: 0.95 }));
    case 'archLiner': return std(key, () => {
      // Wheel-arch liner: dark grey textured plastic that still shows its shape in the light.
      const m = new THREE.MeshStandardMaterial({ color: 0x2c2b2a, roughness: 0.9, side: THREE.DoubleSide });
      return m;
    });
    case 'plasticOld': return std(key, () => new THREE.MeshStandardMaterial({ color: 0x4a4a4b, roughness: 0.92 }));
    case 'gauge': return std(key, () => new THREE.MeshStandardMaterial({ color: 0x08090b, roughness: 0.3, emissive: 0x4a6a80, emissiveIntensity: 0.35 }));
    case 'screen': return std(key, () => new THREE.MeshStandardMaterial({ color: 0x050608, roughness: 0.15, metalness: 0.2, emissive: 0x1a2a3a, emissiveIntensity: 0.6 }));
    case 'liner': return std(key, () => {
      // Headliner: cut out where the windows are, like the paint it lines.
      const m = new THREE.MeshStandardMaterial({ color: 0x45433f, roughness: 0.92 });
      m.onBeforeCompile = (s) => {
        s.vertexShader = s.vertexShader
          .replace('void main() {', 'attribute float win;\nattribute float win2;\nvarying vec2 vWin;\nvoid main() {')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWin = vec2( win, win2 );');
        s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying vec2 vWin;\nvoid main() {\nif ( max( vWin.x, vWin.y ) > 0.0 ) discard;');
      };
      m.customProgramCacheKey = () => 'carliner';
      return m;
    });
    case 'cabin': return std(key, () => new THREE.MeshStandardMaterial({ color: 0x131315, roughness: 0.85 }));
    case 'seat': return std(key, () => new THREE.MeshStandardMaterial({ color: 0x3a3b40, roughness: 0.92, map: seatTexture(), bumpMap: seatTexture(), bumpScale: 1.5 }));
    case 'leather': return std(key, () => new THREE.MeshPhysicalMaterial({ color: 0x6a4630, roughness: 0.5, sheen: 0.3, map: seatTexture(), bumpMap: seatTexture(), bumpScale: 1.5 }));
    case 'paper': return std(key, () => new THREE.MeshStandardMaterial({ color: 0xe8e4d8, roughness: 0.9 }));
    case 'cup': return std(key, () => new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.6 }));
    case 'freshener': return std(key, () => new THREE.MeshStandardMaterial({ color: 0x2f9e44, roughness: 0.8, side: THREE.DoubleSide }));
    case 'bag': return std(key, () => new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.85 }));
    case 'rubber': return std(key, () => new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.85 }));
    case 'lampBlack': return std(key, () => track(new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 0.3, metalness: 0.4 })));
    case 'reflector': return std(key, () => track(new THREE.MeshStandardMaterial({ color: 0xc3c8cf, roughness: 0.16, metalness: 1 })));
    case 'lens': return std(key, () => {
      const m = track(new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.12, metalness: 0, transparent: true, depthWrite: false }));
      glassShader(m, 0.05);
      return m;
    });
    case 'redLens': return std(key, () => track(new THREE.MeshPhysicalMaterial({ color: 0x9a0610, roughness: 0.18, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.13, emissive: 0x2e0004 })));
    case 'amber': return std(key, () => track(new THREE.MeshPhysicalMaterial({ color: 0xb85a00, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.13, emissive: 0x1a0a00 })));
    case 'reverse': return std(key, () => track(new THREE.MeshPhysicalMaterial({ color: 0xcfd2d6, roughness: 0.15, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.13 })));
    case 'grille': return std(key, () => {
      // Grille / intake mesh: a diamond lattice in body space, open cells dark, the web catching light.
      const m = track(new THREE.MeshStandardMaterial({ color: 0x0a0b0d, roughness: 0.4, metalness: 0.3 }));
      m.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader
          .replace('void main() {', 'attribute vec3 bodyPos;\nvarying vec3 vMP;\nvoid main() {')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMP = bodyPos;');
        sh.fragmentShader = sh.fragmentShader
          .replace('void main() {', 'varying vec3 vMP;\nfloat pWeb = 0.0;\nvoid main() {')
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            {
              vec2 g = vec2( vMP.x + vMP.z * 0.5, vMP.y ) * 48.0;
              vec2 q = vec2( g.x + g.y, g.x - g.y );
              vec2 f = abs( fract( q ) - 0.5 );
              float k = 1.0 - smoothstep( 0.3, 0.7, length( fwidth( q ) ) );
              pWeb = mix( 0.35, smoothstep( 0.3, 0.4, max( f.x, f.y ) ), k );
              diffuseColor.rgb = mix( vec3( 0.002 ), diffuseColor.rgb * 2.2, pWeb );
            }`,
          )
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( 1.0, roughnessFactor, pWeb );');
      };
      m.customProgramCacheKey = () => 'cargrille';
      return m;
    });
    case 'mirror': return std(key, () => track(new THREE.MeshStandardMaterial({ color: 0x9aa1a9, roughness: 0.12, metalness: 1 })));
    case 'rack': return std(key, () => track(new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.4, metalness: 0.6 })));
    case 'alu': return std(key, () => track(new THREE.MeshStandardMaterial({ color: 0xa7abb1, roughness: 0.35, metalness: 1 })));
    case 'steel': return std(key, () => track(new THREE.MeshStandardMaterial({ color: 0x5d6166, roughness: 0.45, metalness: 0.8 })));
    case 'cargo': return std(key, () => track(new THREE.MeshPhysicalMaterial({ color: 0xe9e9e4, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.3 })));
    case 'armor': return std(key, () => track(new THREE.MeshPhysicalMaterial({ color: 0x7d8790, roughness: 0.38, metalness: 0.6, clearcoat: 0.6, clearcoatRoughness: 0.2 })));
    case 'fabric': return std(key, () => new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.95 }));
    case 'whiteLit': return glow(0xfff3d0);
    case 'amberLit': return glow(0xffa21a);
    case 'greenLit': return glow(0x2ef2a0);
    case 'taxiLit': return glow(0xfff3a0);
    case 'yellow': return std(key, () => new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.5 }));
    case 'olive': return std(key, () => new THREE.MeshStandardMaterial({ color: 0x3f4526, roughness: 0.8 }));
    case 'pole': return std(key, () => track(new THREE.MeshStandardMaterial({ color: 0xd9b310, roughness: 0.35, metalness: 0.6 })));
    case 'busSeat': return std(key, () => new THREE.MeshStandardMaterial({ color: 0x23395d, roughness: 0.9 }));
    case 'floor': return std(key, () => new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.9 }));
    case 'cone': return std(key, () => new THREE.MeshStandardMaterial({ color: 0xd99a55, roughness: 0.8 }));
    case 'scoop': return std(key, () => new THREE.MeshPhysicalMaterial({ color: 0xffc8dd, roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.2 }));
  }
  return mat(0xff00ff);
}

// ------------------------------------------------------------------ paint

interface PaintInfo {
  seams: number[];
  doorBottom: number;
  sideMin: number;
  sideMax: number;
  hood: [number, number, number, number];
  tail: [number, number, number, number];
  bump: [number, number, number, number];
  fuel: [number, number, number, number];
  arch: [number, number, number, number];
  body: [number, number, number, number];
  /** Surfacing: shoulder crease height at z = 0, its rise towards the rear (m per m), lower-door scoop height, on/off. */
  shape: [number, number, number, number];
  yMax: number;
}

const paintCache = new Map<string, THREE.MeshPhysicalMaterial>();

function hashf(n: number): number {
  let x = (Math.floor(n) | 0) * 2654435761;
  x = (x ^ (x >>> 15)) >>> 0;
  return (x % 10007) / 10007;
}

/** How far a door's edge keeps clear of a wheel opening (m beyond the arch radius). */
export const DOOR_ARCH_GAP = 0.07;

const PAINT_VERT = /* glsl */ `
attribute vec3 bodyPos;
attribute vec3 bodyN;
attribute float win;
attribute float win2;
varying vec3 vBP;
varying vec3 vBN;
varying float vWinA;
varying float vWinB;
varying vec3 vUpV;
varying vec3 vFwdV;
varying vec3 vSideV;
varying vec4 vPkA;
varying vec4 vPkB;
varying vec4 vPkC;
varying vec4 vPkD;
#ifdef USE_INSTANCING
// A far copy drawn instanced across cars (carBatch.ts): each car's paint look (PAINT_LOOK).
attribute vec4 iPaintA;
attribute vec4 iPaintB;
attribute vec4 iPaintC;
attribute vec4 iPaintD;
#endif
`;

const PAINT_FRAG_PARS = /* glsl */ `
varying vec4 vPkA;
varying vec4 vPkB;
varying vec4 vPkC;
varying vec4 vPkD;
varying vec3 vBP;
varying vec3 vBN;
varying float vWinA;
varying float vWinB;
uniform vec4 uSeam;
uniform vec3 uFrame;
uniform vec4 uSeam2;
uniform vec4 uHood;
uniform vec4 uTail;
uniform vec4 uBump;
uniform vec4 uFuel;
uniform vec4 uArch;
uniform vec4 uBody;
uniform vec4 uGround;
uniform vec3 uDirtCol;
uniform float uDirt;
uniform float uLivY;
uniform sampler2D uLivery;
uniform float uHasLivery;
uniform vec4 uWear;
uniform vec4 uWear2;
uniform vec4 uShape;
varying vec3 vUpV;
varying vec3 vFwdV;
varying vec3 vSideV;

float vhash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float vnoise( vec3 x ) {
  vec3 i = floor( x ); vec3 f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( vhash( i ), vhash( i + vec3( 1, 0, 0 ) ), f.x ), mix( vhash( i + vec3( 0, 1, 0 ) ), vhash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( vhash( i + vec3( 0, 0, 1 ) ), vhash( i + vec3( 1, 0, 1 ) ), f.x ), mix( vhash( i + vec3( 0, 1, 1 ) ), vhash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
// A shut line of half-width w at distance d, anti-aliased (fades to coverage when sub-pixel).
float gapLine( float d, float w ) {
  float fw = max( fwidth( d ), 1e-5 );
  return clamp( ( w + 0.5 * fw - abs( d ) ) / fw, 0.0, 1.0 ) * min( 1.0, 2.0 * w / fw + 0.25 );
}
`;

const PAINT_COLOR = /* glsl */ `
// Instanced (a batch of far cars): this car's look comes per instance, else from the uniforms.
bool pInst = vPkD.x >= 0.0;
if ( pInst ) diffuseColor.rgb = vPkA.rgb;
float kDirt = pInst ? vPkA.w : uDirt;
vec4 kWear = pInst ? vPkB : uWear;
float kFlake = pInst ? step( 1.5, vPkC.w ) : uWear2.w;
vec4 kWear2 = pInst ? vec4( vPkC.xyz, kFlake ) : uWear2;
float kChrome = pInst ? step( 0.5, vPkC.w - 2.0 * kFlake ) : uFrame.z;
float pGap = 0.0;
float pDirt = 0.0;
float pFrame = 0.0;
float pWear = 0.0;
float pFade = 0.0;
float vWin = max( vWinA, vWinB );
if ( vWin > 0.0 ) discard;
{
  vec3 bp = vBP;
  float ax = abs( bp.x );
  float side = smoothstep( 0.55, 0.8, abs( vBN.x ) );
  float top = smoothstep( 0.5, 0.75, vBN.y );
  float gw = uSeam2.w;
  // Doors: vertical shut lines and the bottom edge; near a wheel opening the door's edge follows
  // an arc round it (DOOR_ARCH_GAP: the same outline the door is cut along, doorCut.ts).
  if ( side > 0.0 && bp.y > uSeam2.y && bp.y < uSeam2.z ) {
    float ra = uArch.z + ${DOOR_ARCH_GAP.toFixed(3)};
    float dF = length( vec2( bp.z - uArch.x, bp.y - uArch.w ) ) - ra;
    float dR = length( vec2( bp.z - uArch.y, bp.y - uArch.w ) ) - ra;
    float clear = step( 0.0, min( dF, dR ) );
    float d = min( min( abs( bp.z - uSeam.x ), abs( bp.z - uSeam.y ) ), min( abs( bp.z - uSeam.z ), abs( bp.z - uSeam.w ) ) );
    pGap = max( pGap, gapLine( d, gw ) * side * clear );
    float zlo = min( uSeam.x, min( uSeam.y, min( uSeam.z, uSeam.w ) ) );
    float zhi = max( uSeam.x, uSeam.y );
    zhi = max( zhi, uSeam.z < 50.0 ? uSeam.z : zhi );
    if ( bp.z > zlo && bp.z < zhi ) {
      pGap = max( pGap, gapLine( bp.y - uSeam2.x, gw ) * side * clear );
      pGap = max( pGap, gapLine( min( abs( dF ), abs( dR ) ), gw ) * side * step( uSeam2.x, bp.y ) );
    }
  }
  // Bonnet: across the cowl and along the wings.
  if ( uHood.x < 50.0 && bp.z > uHood.x - 0.01 && bp.y > uSeam2.z - 0.25 ) {
    pGap = max( pGap, gapLine( bp.z - uHood.x, gw ) * step( ax, uHood.y + 0.004 ) * top );
    pGap = max( pGap, gapLine( ax - uHood.y, gw ) * step( uHood.x, bp.z ) * smoothstep( 0.2, 0.5, vBN.y ) );
  }
  // Boot lid.
  if ( uHood.z > -50.0 && bp.z < uHood.z + 0.01 && bp.y > uSeam2.z - 0.25 ) {
    pGap = max( pGap, gapLine( bp.z - uHood.z, gw ) * step( ax, uHood.w + 0.004 ) * top );
    pGap = max( pGap, gapLine( ax - uHood.w, gw ) * step( bp.z, uHood.z ) * smoothstep( 0.2, 0.5, vBN.y ) );
  }
  // Bumper covers: a split line round each end at bumper height.
  if ( bp.z > uBump.z ) pGap = max( pGap, gapLine( bp.y - uBump.x, gw ) );
  if ( bp.z < uBump.w ) pGap = max( pGap, gapLine( bp.y - uBump.y, gw ) );
  // Tailgate on the rear face.
  if ( uTail.x > 0.5 && vBN.z < -0.5 ) {
    if ( bp.y > uTail.z ) pGap = max( pGap, gapLine( ax - uTail.y, gw ) );
    if ( ax < uTail.y ) pGap = max( pGap, gapLine( bp.y - uTail.z, gw ) );
  }
  // Fuel flap (right rear quarter).
  if ( uFuel.w > 0.5 && bp.x < 0.0 && side > 0.0 ) {
    vec2 q = vec2( bp.z - uFuel.x, bp.y - uFuel.y );
    pGap = max( pGap, gapLine( length( q ) - uFuel.z, gw * 0.8 ) * side );
  }
  // Livery.
  if ( uHasLivery > 0.5 ) {
    float hl = uBody.w;
    float u = bp.x > 0.0 ? ( hl - bp.z ) / ( 2.0 * hl ) : ( bp.z + hl ) / ( 2.0 * hl );
    float row = bp.x > 0.0 ? 0.0 : 1.0;
    vec4 ls = texture2D( uLivery, vec2( u, 1.0 - ( row + 1.0 - clamp( bp.y / uLivY, 0.0, 1.0 ) ) / 3.0 ) );
    vec4 lt = texture2D( uLivery, vec2( ( bp.z + hl ) / ( 2.0 * hl ), 1.0 - ( 2.5 - bp.x / ( 2.0 * uBody.x ) ) / 3.0 ) );
    float ws = smoothstep( 0.3, 0.5, abs( vBN.x ) );
    float wt = smoothstep( 0.45, 0.65, vBN.y ) * ( 1.0 - ws );
    diffuseColor.rgb = mix( diffuseColor.rgb, ls.rgb, ls.a * ws );
    diffuseColor.rgb = mix( diffuseColor.rgb, lt.rgb, lt.a * wt );
  }
  // Road grime: low on the body, sprayed round the arches, on the tail; streaky.
  float n1 = vnoise( bp * vec3( 3.0, 9.0, 3.0 ) );
  float n2 = vnoise( bp * vec3( 22.0, 6.0, 22.0 ) );
  float low = 1.0 - smoothstep( uBody.y + 0.02, uBody.y + 0.3 + 0.18 * n1, bp.y );
  float arch = 0.0;
  float da = min( length( vec2( bp.z - uArch.x, bp.y - uArch.w ) ), length( vec2( bp.z - uArch.y, bp.y - uArch.w ) ) );
  arch = ( 1.0 - smoothstep( uArch.z, uArch.z + 0.22 + 0.1 * n2, da ) ) * smoothstep( 0.6, 0.9, abs( vBN.x ) );
  float tail = ( 1.0 - smoothstep( -0.4, -0.7, -vBN.z ) * 0.0 ) * smoothstep( -0.45, -0.8, vBN.z ) * ( 1.0 - smoothstep( uBody.y, uBody.z, bp.y ) );
  float streak = smoothstep( 0.35, 0.8, vnoise( bp * vec3( 30.0, 1.5, 30.0 ) ) ) * ( 1.0 - smoothstep( uBody.y, uBody.z + 0.2, bp.y ) );
  pDirt = clamp( kDirt * ( low * ( 0.55 + 0.45 * n2 ) + arch * 0.8 + tail * 0.6 + streak * 0.25 ), 0.0, 0.92 );
  // Sun-faded paint on old cars: chalky and flat, worst on the roof and bonnet.
  pFade = kWear.w * ( 0.5 + 0.5 * top ) * ( 0.7 + 0.6 * vnoise( bp * 2.3 ) );
  float lum = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( lum ), vec3( 0.32 ), 0.35 ), clamp( pFade * 0.75, 0.0, 0.8 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, uDirtCol, pDirt );
  // Dust: a pale film low down, on the tail and settled on the flat tops.
  float dn = vnoise( bp * vec3( 6.0, 13.0, 6.0 ) );
  float dLow = 1.0 - smoothstep( uBody.y + 0.05, uBody.z - 0.05 + 0.12 * dn, bp.y );
  float dTail = smoothstep( -0.3, -0.75, vBN.z );
  float dTop = top * ( 0.3 + 0.7 * vnoise( bp * vec3( 4.0, 4.0, 2.5 ) + 5.0 ) );
  float pDust = clamp( kWear.x * ( dLow * ( 0.45 + 0.55 * dn ) + dTail * ( 0.35 + 0.4 * n2 ) + dTop * 0.45 ), 0.0, 0.75 ) * ( 1.0 - pDirt );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.27, 0.24, 0.2 ), pDust );
  // Squashed insects on the nose.
  float fr = smoothstep( 0.4, 0.8, vBN.z ) * smoothstep( uBody.w - 0.7, uBody.w - 0.15, bp.z );
  float bug = smoothstep( 0.78, 0.88, vnoise( bp * 85.0 ) ) * smoothstep( 0.35, 0.65, vnoise( bp * 7.0 + 3.0 ) );
  float pBug = kWear.y * fr * bug;
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.03, 0.028, 0.012 ), pBug * 0.9 );
  // Scuffed bumper corners: scratched-through clear coat and rubber marks; door-edge hairlines.
  float corner = smoothstep( uBody.w - 0.5, uBody.w - 0.12, abs( bp.z ) ) * smoothstep( uBody.x - 0.4, uBody.x - 0.08, ax ) * ( 1.0 - smoothstep( uBump.x + 0.02, uBump.x + 0.22, bp.y ) );
  float hair = smoothstep( 0.8, 0.86, vnoise( vec3( bp.y * 320.0, bp.z * 9.0 + bp.x * 9.0, bp.x * 3.0 ) ) );
  float scr = hair * smoothstep( 0.4, 0.7, vnoise( bp * 11.0 + 1.7 ) );
  float scuff = smoothstep( 0.55, 0.72, vnoise( bp * vec3( 16.0, 30.0, 16.0 ) + 7.0 ) );
  float pScr = kWear.z * corner * max( scr, scuff * 0.7 );
  float pLine = kWear.z * 0.5 * side * hair * smoothstep( 0.62, 0.75, vnoise( bp * 4.0 + 11.0 ) ) * step( uSeam2.x + 0.1, bp.y ) * step( bp.y, uSeam2.z - 0.08 );
  diffuseColor.rgb = mix( diffuseColor.rgb, scuff > scr ? vec3( 0.04 ) : diffuseColor.rgb * 0.4 + vec3( 0.28 ), max( pScr, pLine ) );
  // A bird's visit on the roof or bonnet.
  float pBird = 0.0;
  if ( kWear2.z > 0.5 ) {
    vec2 q = vec2( bp.x - kWear2.x, bp.z - kWear2.y );
    float r = length( q * vec2( 1.0, 0.75 ) ) + 0.02 * vnoise( bp * 45.0 );
    float r2 = length( q - vec2( 0.09, -0.06 ) ) + 0.01 * vnoise( bp * 60.0 );
    pBird = max( 1.0 - smoothstep( 0.03, 0.04, r ), 1.0 - smoothstep( 0.012, 0.018, r2 ) ) * smoothstep( 0.4, 0.7, vBN.y );
    diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( 0.06, 0.06, 0.05 ), vec3( 0.62, 0.62, 0.58 ), smoothstep( 0.006, 0.016, min( r, r2 + 0.01 ) ) ), pBird );
  }
  pWear = max( max( pDust * 0.9, pBug ), max( max( pScr, pLine * 0.6 ), max( pBird, pFade * 0.6 ) ) );
  diffuseColor.rgb *= 1.0 - 0.94 * pGap;
  // Window surrounds: a black (or chrome) frame round every pane.
  float fw = max( fwidth( vWin ), 1e-5 );
  pFrame = clamp( ( vWin + uFrame.x ) / fw + 0.5, 0.0, 1.0 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( kChrome > 0.5 ? 0.8 : 0.012 ), pFrame );
  pDirt *= 1.0 - pFrame;
}
`;

/**
 * Surfacing the loft can't carry, as normal bends in the paint shader: a sharp shoulder crease rising
 * to the rear, a shallow scoop along the lower doors, rolled lips round the wheel openings, and
 * metallic flake up close. Fades out where it would be smaller than a pixel.
 */
const PAINT_SHAPE = /* glsl */ `
vec3 pShapeD = vec3( 0.0 );
{
  vec3 bp = vBP;
  float sideF = smoothstep( 0.55, 0.85, abs( vBN.x ) ) * ( 1.0 - pFrame );
  float k = 1.0 - smoothstep( 0.008, 0.025, fwidth( bp.y ) );
  if ( uShape.w > 0.5 && sideF * k > 0.0 ) {
    float ends = 1.0 - smoothstep( uBody.w - 0.45, uBody.w - 0.1, abs( bp.z ) );
    float t = bp.y - ( uShape.x - uShape.y * bp.z );
    float ridge = clamp( t / 0.009, -1.0, 1.0 ) * ( 1.0 - smoothstep( 0.009, 0.026, abs( t ) ) );
    float between = smoothstep( uArch.y + uArch.z + 0.05, uArch.y + uArch.z + 0.3, bp.z ) * ( 1.0 - smoothstep( uArch.x - uArch.z - 0.3, uArch.x - uArch.z - 0.05, bp.z ) );
    float t2 = ( bp.y - uShape.z ) / 0.09;
    float scoop = -sin( 3.14159 * clamp( t2, -1.0, 1.0 ) ) * between;
    float axz = abs( bp.z - uArch.x ) < abs( bp.z - uArch.y ) ? uArch.x : uArch.y;
    vec2 rv = vec2( bp.z - axz, bp.y - uArch.w );
    float da = length( rv );
    vec2 rd = rv / max( da, 1e-4 );
    float t3 = da - uArch.z - 0.028;
    float lip = clamp( t3 / 0.012, -1.0, 1.0 ) * ( 1.0 - smoothstep( 0.012, 0.03, abs( t3 ) ) ) * step( uArch.w - 0.08, bp.y );
    pShapeD = ( vUpV * ( 0.42 * ridge * ends + 0.13 * scoop ) + ( vFwdV * rd.x + vUpV * rd.y ) * 0.38 * lip ) * sideF * k;
  }
  if ( uShape.w > 0.5 && k > 0.0 ) {
    // Bonnet: two shallow power creases running back from the lamps.
    float topF = smoothstep( 0.45, 0.75, vBN.y ) * step( uHood.x, bp.z ) * ( 1.0 - pFrame );
    float tb = abs( bp.x ) - uBody.x * 0.42;
    float rb = clamp( tb / 0.012, -1.0, 1.0 ) * ( 1.0 - smoothstep( 0.012, 0.04, abs( tb ) ) );
    pShapeD += vSideV * sign( bp.x ) * 0.3 * rb * topF;
    // Bumper tops: a crisp ledge where the bumper cover meets the wings, front and rear.
    float endF = step( uBump.z, bp.z ) + step( bp.z, uBump.w );
    float tl = bp.y - ( bp.z > 0.0 ? uBump.x : uBump.y ) - 0.012;
    float rl = clamp( tl / 0.008, -1.0, 1.0 ) * ( 1.0 - smoothstep( 0.008, 0.022, abs( tl ) ) );
    pShapeD += vUpV * 0.35 * rl * endF * ( 1.0 - smoothstep( 0.5, 0.75, vBN.y ) );
    normal = normalize( normal + pShapeD );
  }
  if ( kWear2.w > 0.5 ) {
    // Metallic flake: tiny tilted mirrors in the base coat, under the clear coat.
    float fp = length( fwidth( vBP ) );
    float kf = 1.0 - smoothstep( 0.0004, 0.0018, fp );
    vec3 q = floor( vBP * 650.0 );
    vec3 h = vec3( vhash( q ), vhash( q + 13.1 ), vhash( q + 27.7 ) ) - 0.5;
    normal = normalize( normal + h * 0.35 * kf * ( 1.0 - pWear ) );
  }
}
`;

/** One number per kind template's paint layout (a kind rebuilt gets a new one: its paints never batch with the old). */
const infoIds = new WeakMap<PaintInfo, number>();
let infoNext = 1;
function infoSerial(info: PaintInfo): number {
  let n = infoIds.get(info);
  if (n === undefined) infoIds.set(info, (n = infoNext++));
  return n;
}

function paintMaterial(kind: string, color: number, info: PaintInfo, livery: THREE.Texture | null, finish: 'metal' | 'solid' | 'matte', look: Look): THREE.MeshPhysicalMaterial {
  const key = `${kind}|${color}|${finish}|${look.wear}|${look.chrome ? 1 : 0}`;
  let m = paintCache.get(key);
  if (m) return m;
  const metal = finish === 'metal';
  m = track(new THREE.MeshPhysicalMaterial({
    color,
    metalness: metal ? 0.55 : finish === 'matte' ? 0 : 0.02,
    roughness: metal ? 0.36 : finish === 'matte' ? 0.62 : 0.3,
    clearcoat: finish === 'matte' ? 0.15 : 1,
    clearcoatRoughness: finish === 'matte' ? 0.5 : 0.13,
    envMapIntensity: 1,
  }));
  const s = info.seams.concat([99, 99, 99, 99]).slice(0, 4);
  const dirt = finish === 'matte' ? Math.max(0.7, look.grime) : look.grime;
  const U = {
    uSeam: { value: new THREE.Vector4(s[0], s[1], s[2], s[3]) },
    uSeam2: { value: new THREE.Vector4(info.doorBottom, info.sideMin, info.sideMax, 0.0028) },
    uHood: { value: new THREE.Vector4(...info.hood) },
    uTail: { value: new THREE.Vector4(...info.tail) },
    uBump: { value: new THREE.Vector4(...info.bump) },
    uFuel: { value: new THREE.Vector4(...info.fuel) },
    uArch: { value: new THREE.Vector4(...info.arch) },
    uBody: { value: new THREE.Vector4(...info.body) },
    uGround: groundU,
    uFrame: { value: new THREE.Vector3(0.024, 0, look.chrome ? 1 : 0) },
    uWear: { value: new THREE.Vector4(look.dust, look.bugs, look.scratch, look.fade) },
    uWear2: { value: new THREE.Vector4(look.bird[0], look.bird[1], look.bird[2], finish === 'metal' ? 1 : 0) },
    uShape: { value: new THREE.Vector4(...info.shape) },
    uDirtCol: { value: new THREE.Color(0x5b5247) },
    uDirt: { value: dirt },
    uLivY: { value: info.yMax },
    uLivery: { value: livery },
    uHasLivery: { value: livery ? 1 : 0 },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', PAINT_VERT + 'void main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nmat3 pNM = normalMatrix;\n#ifdef USE_INSTANCING\npNM = normalMatrix * mat3( instanceMatrix );\n#endif\nvBP = bodyPos;\nvBN = bodyN;\nvWinA = win;\nvWinB = win2;\nvUpV = normalize( pNM * vec3( 0.0, 1.0, 0.0 ) );\nvFwdV = normalize( pNM * vec3( 0.0, 0.0, 1.0 ) );\nvSideV = normalize( pNM * vec3( 1.0, 0.0, 0.0 ) );\n#ifdef USE_INSTANCING\nvPkA = iPaintA;\nvPkB = iPaintB;\nvPkC = iPaintC;\nvPkD = iPaintD;\n#else\nvPkA = vec4( 0.0 );\nvPkB = vec4( 0.0 );\nvPkC = vec4( 0.0 );\nvPkD = vec4( -1.0 );\n#endif');
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', PAINT_FRAG_PARS + 'void main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + PAINT_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif ( pInst ) roughnessFactor = vPkD.y;\nroughnessFactor = mix( roughnessFactor, 0.9, max( pDirt, pGap ) );\nroughnessFactor = mix( roughnessFactor, 0.78, pWear );')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif ( pInst ) metalnessFactor = vPkD.x;\nmetalnessFactor *= 1.0 - max( max( pDirt, pGap ), pWear );\nmetalnessFactor = mix( metalnessFactor, kChrome, pFrame );\nroughnessFactor = mix( roughnessFactor, kChrome > 0.5 ? 0.14 : 0.25, pFrame );')
      .replace(
        '#include <clearcoat_normal_fragment_begin>',
        `#include <clearcoat_normal_fragment_begin>
        #ifdef USE_CLEARCOAT
        clearcoatNormal = normalize( clearcoatNormal + pShapeD );
        {
          // Orange peel: a faint ripple in the clear coat, only where it's big enough to see.
          float fp = length( fwidth( vBP ) );
          float k = 1.0 - smoothstep( 0.002, 0.012, fp );
          vec3 q = vBP * 140.0;
          vec3 o = vec3( vnoise( q ), vnoise( q + 17.3 ), vnoise( q + 41.7 ) ) - 0.5;
          clearcoatNormal = normalize( clearcoatNormal + o * 0.035 * k );
        }
        #endif`,
      )
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + PAINT_SHAPE)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nif ( pInst ) {\n  material.clearcoat = saturate( vPkD.z );\n  material.clearcoatRoughness = min( max( vPkD.w, 0.045 ) + geometryRoughness, 1.0 );\n}\n#endif\nmaterial.clearcoat *= 1.0 - max( max( pDirt * 0.85, pGap ), max( pWear * 0.9, pFade * 0.7 ) );\nmaterial.clearcoatRoughness = mix( material.clearcoatRoughness, 0.45, pFade );')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + GROUND_GLSL);
  };
  m.customProgramCacheKey = () => 'carpaint';
  // Far copies drawn instanced (carBatch.ts): what differs between this kind's paints (colour, finish,
  // wear, chrome) goes per instance (PAINT_LOOK), so all of them share one batch per kind. Plain numbers:
  // a clone (dentPaint) carries them.
  m.userData.paintLook = [dirt, look.dust, look.bugs, look.scratch, look.fade, look.bird[0], look.bird[1], look.bird[2], look.chrome ? 1 : 0, finish === 'metal' ? 1 : 0];
  m.userData.batchFamily = `carpaint|${kind}|${infoSerial(info)}`;
  paintCache.set(key, m);
  return m;
}

// ------------------------------------------------------------------ per-car look

/**
 * How one car has been treated: wear (a few shared paint variants per colour), trim and
 * wheels. Picked from a build counter, so the street isn't a row of identical showroom cars.
 */
export interface Look {
  /** Paint variant index (shared materials: one per kind, colour and wear). */
  wear: number;
  dust: number;
  grime: number;
  bugs: number;
  scratch: number;
  fade: number;
  /** Bird mess on top: x, z, on. */
  bird: [number, number, number];
  chrome: boolean;
  rim: RimDesign;
  rimDust: number;
  oldPlastic: boolean;
  glassDirt: number;
  tint: boolean;
  rack: boolean;
  spoiler: boolean;
  /** Bits: 1 air freshener, 2 papers on the dash, 4 coffee cup, 8 bag on the back seat. */
  clutter: number;
  /** Ultra: a second hash for things that need not share a material. */
  h: number;
}

const PREMIUM = new Set(['luxury', 'limo', 'supercar', 'gt', 'sports', 'electric', 'convertible', 'roadster', 'lowrider', 'classic', 'hotrod']);
const FLEET = new Set(['taxi', 'cruiser', 'interceptor', 'ambulance', 'bus', 'truck', 'garbage', 'boxtruck', 'van', 'towtruck', 'icecream', 'armored', 'guard', 'swat']);
const CHEAP = new Set(['compact', 'microcar', 'sedan', 'wagon', 'minivan', 'hatch', 'pickup']);

let buildSerial = 0;

function lookFor(spec: VehicleSpec, st: Style): Look {
  const k = spec.kind;
  const n = buildSerial++;
  const r = (i: number) => hashf(n * 131 + i * 7919 + 17);
  const premium = PREMIUM.has(k);
  const fleet = FLEET.has(k);
  const mud = k === 'offroad' || k === 'rally' || k === 'guard';
  // Six wear variants per kind and colour: clean, light, used, dirty, old and faded, used with a bird.
  let wear = Math.floor(r(1) * 6);
  if (premium && wear >= 3) wear = wear === 5 ? 5 : wear - 2;
  if (!CHEAP.has(k) && wear === 4) wear = 3;
  const wr = (i: number) => hashf(wear * 977 + k.length * 31 + i * 7);
  const lvl = [0.04, 0.2, 0.42, 0.7, 0.55, 0.35][wear] * (fleet ? 1.15 : premium ? 0.6 : 1);
  const L = spec.length;
  const d = st.d;
  const birdTop = wr(5) < 0.5 && !d.open ? [(wr(6) - 0.5) * spec.width * 0.4, (d.zft + d.zrt) / 2 + (wr(7) - 0.5) * 0.5] : [(wr(6) - 0.5) * spec.width * 0.5, d.zfb + (L / 2 - d.zfb) * (0.3 + wr(7) * 0.4)];
  const plain = k === 'cruiser' || k === 'taxi' || k === 'interceptor' || k === 'swat' || k === 'guard' || k === 'ambulance';
  const pool: Record<string, RimDesign[]> = {
    sedan: ['split5', 'cap', 'six', 'multi', 'cap'],
    compact: ['cap', 'steel', 'split5', 'cap'],
    microcar: ['cap', 'steel'],
    taxi: ['cap', 'steel', 'steel'],
    wagon: ['cap', 'split5', 'six'],
    minivan: ['cap', 'split5', 'six'],
    hatch: ['split5', 'multi', 'six', 'cap'],
    suv: ['six', 'split5', 'multi'],
    crossover: ['six', 'split5', 'aero'],
    muscle: ['split5', 'six', 'multi'],
    luxury: ['multi', 'split5', 'aero'],
    electric: ['aero', 'multi'],
    pickup: ['six', 'steel', 'split5'],
  };
  const choices = pool[k];
  const rim = choices ? choices[Math.floor(r(2) * choices.length)] : st.rim;
  return {
    wear,
    dust: Math.min(0.95, lvl * (0.8 + wr(1) * 0.5) * (mud ? 1.3 : 1)),
    grime: Math.min(1, (mud ? 0.75 : 0.12) + lvl * (0.6 + wr(2) * 0.4)),
    bugs: Math.min(1, lvl * 1.2 + wr(3) * 0.2),
    scratch: premium ? lvl * 0.25 : Math.min(1, lvl * (fleet ? 1.2 : 0.9)),
    fade: wear === 4 ? 0.55 + wr(4) * 0.35 : 0,
    bird: [birdTop[0], birdTop[1], wear === 5 || (wear === 4 && wr(8) < 0.5) ? 1 : 0],
    chrome: k === 'luxury' || k === 'classic' || k === 'limo' || k === 'lowrider' || (!plain && !premium && CARLIKE.has(spec.body) && r(3) < 0.25),
    rim,
    rimDust: premium ? r(4) * 0.4 : 0.25 + r(4) * 0.75,
    oldPlastic: wear === 4 || (fleet && r(5) < 0.4),
    glassDirt: Math.min(1, lvl * (0.7 + r(6) * 0.6)),
    tint: k === 'swat' || k === 'limo' || k === 'interceptor' || k === 'guard' || (spec.body !== 'bus' && !plain && r(7) < (premium ? 0.5 : 0.2)),
    rack: (k === 'sedan' || k === 'wagon' || k === 'hatch' || k === 'compact' || k === 'minivan') && r(8) < 0.15,
    spoiler: (k === 'sedan' || k === 'hatch' || k === 'compact') && r(9) < 0.12,
    clutter: premium ? (r(10) < 0.3 ? 1 : 0) : Math.floor(r(10) * 16) & Math.floor(r(11) * 16),
    h: r(12),
  };
}

/** Clear-coated paint for parts without body-space data (bikes, boats, tanks...). */
export function paintHD(color: number): THREE.MeshPhysicalMaterial {
  const key = `plain|${color}`;
  let m = paintCache.get(key);
  if (!m) {
    m = track(new THREE.MeshPhysicalMaterial({ color, metalness: 0.4, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.14, envMap: envTex, envMapIntensity: 0.9 }));
    paintCache.set(key, m);
  }
  return m;
}

// ------------------------------------------------------------------ shared small geometry

const roundCache = new Map<string, THREE.BufferGeometry>();

/** A unit box with rounded edges that look right once scaled to (w, h, l). */
export function roundedUnit(w: number, h: number, l: number): THREE.BufferGeometry {
  const k = `${w.toFixed(2)}|${h.toFixed(2)}|${l.toFixed(2)}`;
  let g = roundCache.get(k);
  if (!g) {
    const r = Math.max(0.004, Math.min(0.07, Math.min(w, h, l) * 0.3));
    g = new RoundedBoxGeometry(Math.max(w, 0.01), Math.max(h, 0.01), Math.max(l, 0.01), 2, r);
    g.scale(1 / Math.max(w, 0.01), 1 / Math.max(h, 0.01), 1 / Math.max(l, 0.01));
    roundCache.set(k, g);
  }
  return g;
}

/** Drop-in for materials.box() with rounded edges (same position/scale convention). */
export function roundBox(parent: THREE.Object3D, m: THREE.Material, x: number, y: number, z: number, w: number, h: number, l: number, cast = true): THREE.Mesh {
  const mesh = new THREE.Mesh(roundedUnit(w, h, l), m);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, l);
  mesh.castShadow = cast;
  parent.add(mesh);
  return mesh;
}

const SPH = new THREE.SphereGeometry(1, 20, 14);
const CYL16 = new THREE.CylinderGeometry(1, 1, 1, 20);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();

function xf(x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  return _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz)).clone();
}

// ------------------------------------------------------------------ design per kind

type Lamp = 'wrap' | 'round' | 'slim' | 'square';

interface Style {
  d: Design;
  seat: { x: number; y: number; z: number; scale: number };
  info: PaintInfo;
  finish: 'metal' | 'solid' | 'matte';
  lamp: Lamp;
  rim: RimDesign;
  doors: number[];
}

export type RimDesign = 'split5' | 'multi' | 'six' | 'steel' | 'wire' | 'aero' | 'truck' | 'cap';

const CARLIKE = new Set(['car', 'limo', 'hatch', 'coupe', 'super', 'suv']);
/** Bodies the HD builder handles (the rest keep the rounded-box models). */
export function hasBodyHD(spec: VehicleSpec): boolean {
  return CARLIKE.has(spec.body) || spec.body === 'pickup' || spec.body === 'van' || spec.body === 'bus' || spec.body === 'truck';
}

/** Where the muscle coupe's cabin sits: well back, behind a long bonnet. */
const cabOffM = (L: number) => -L * 0.12;

const WHITE_ISH = (c: number) => ((c >> 16) & 255) > 225 && ((c >> 8) & 255) > 225 && (c & 255) > 215;

function finishFor(spec: VehicleSpec, color: number): 'metal' | 'solid' | 'matte' {
  const k = spec.kind;
  if (k === 'guard' || k === 'swat') return 'matte';
  if (k === 'taxi' || k === 'cruiser' || k === 'ambulance' || k === 'bus' || spec.body === 'truck' || k === 'icecream') return 'solid';
  return WHITE_ISH(color) || color === 0x111111 || color === 0x111827 || hashf(color) < 0.35 ? 'solid' : 'metal';
}

export function styleFor(spec: VehicleSpec, color: number, wheelR: number): Style {
  const L = spec.length;
  const W = spec.width;
  const H = spec.height;
  const k = spec.kind;
  const b = spec.body;
  const base = wheelR * 0.75;
  const roof = base + H - 0.035;
  const wb = spec.wheelBase;
  let axles = [wb / 2, -wb / 2];
  if (b === 'bus' || b === 'truck') axles = k === 'armored' ? [wb / 2, -wb / 2] : [wb / 2, -wb / 2 + 0.2, -wb / 2 - 1.1];
  if (b === 'bus') axles = [wb / 2, -wb / 2];
  const d: Design = {
    L, W, wheelR, sill: base - 0.05, belt: 0, roof, axles, ar: wheelR + 0.06,
    zMin: -L / 2, zMax: L / 2, zfb: 0, zrb: 0, zft: 0, zrt: 0,
    noseY: 0, tailY: 0, bonnetPow: 1.8,
    rPlanF: 0.38, rPlanR: 0.3, rTopF: 0.16, rTopR: 0.12, rBotF: 0.14, rBotR: 0.12,
    nTop: 4.5, nBot: 3, bulge: 0.55, flare: 0.012,
    nGlass: 4, tumble: 0.16, roofSag: 0.02,
    dloRear: 0, dloLean: 0.4, dloFront: 0, pillars: [], pillarW: 0.08,
    open: k === 'convertible', cabinHump: 0.05,
  };
  const finish = finishFor(spec, color);
  let lamp: Lamp = 'wrap';
  let rim: RimDesign = 'split5';
  let seat = { x: W * 0.2, y: 0, z: 0, scale: 1 };
  let doors: number[] = [];

  if (CARLIKE.has(b)) {
    // Real cars are lower than the gameplay box: trim the roof a little (holes are snapped to the shell).
    d.roof = base + H * (b === 'suv' ? 0.96 : b === 'super' ? 0.94 : 0.9) - 0.035;
    const roof = d.roof;
    const low = b === 'super' ? 0.44 : b === 'coupe' ? 0.52 : b === 'suv' ? 0.6 : 0.54;
    // Short overhangs: the wheels sit out at the corners.
    const ov = Math.min(0.14, Math.max(0, ((L - wb) / 2 - 0.78) * 0.8));
    d.axles = [wb / 2 + ov, -wb / 2 - ov];
    d.ar = wheelR + 0.035;
    const bh = H * low;
    const cabLen = b === 'limo' ? L * 0.66 : b === 'hatch' ? L * 0.55 : b === 'super' ? L * 0.36 : b === 'coupe' ? L * 0.44 : b === 'suv' ? L * 0.62 : L * 0.5;
    const cabOff = b === 'hatch' ? -L * 0.14 : b === 'super' ? -L * 0.03 : b === 'suv' ? -L * 0.1 : -L * 0.06;
    d.belt = base + bh;
    const rise = roof - d.belt;
    const [rf, rr] = b === 'super' ? [2.0, 2.2] : b === 'coupe' ? [1.55, 1.9] : b === 'hatch' ? [1.25, 0.4] : b === 'suv' ? [0.95, 0.25] : b === 'limo' ? [1.3, 1.1] : [1.4, 1.15];
    d.zfb = Math.min(L / 2 - 0.65, cabOff + cabLen / 2 + (b === 'hatch' || b === 'suv' ? 0.35 : 0.45));
    d.zrb = Math.max(-L / 2 + 0.14, cabOff - cabLen / 2 - (b === 'hatch' || b === 'suv' ? 0.3 : 0));
    if (k === 'wagon') d.zrb = -L / 2 + 0.16;
    const rrr = k === 'wagon' ? 0.3 : rr;
    d.zft = d.zfb - rise * rf;
    d.zrt = d.zrb + rise * rrr;
    if (d.zft - d.zrt < 0.6) {
      const m = (d.zft + d.zrt) / 2;
      d.zft = m + 0.3;
      d.zrt = m - 0.3;
    }
    d.noseY = b === 'super' ? base + bh * 0.62 : b === 'suv' ? d.belt - 0.1 : d.belt - 0.14;
    d.tailY = b === 'super' ? d.belt + 0.01 : b === 'hatch' || b === 'suv' || k === 'wagon' ? d.belt : d.belt + 0.03;
    d.bonnetPow = b === 'super' ? 1.4 : b === 'suv' ? 2.4 : 1.8;
    d.rPlanF = b === 'super' ? 0.55 : b === 'suv' ? 0.32 : k === 'classic' ? 0.25 : 0.42;
    d.rPlanR = b === 'super' ? 0.35 : b === 'suv' ? 0.2 : 0.24;
    d.rTopF = b === 'suv' ? 0.12 : 0.16;
    d.rTopR = b === 'suv' || b === 'hatch' ? 0.08 : 0.09;
    d.rBotR = 0.1;
    d.nTop = b === 'super' ? 4.2 : b === 'suv' ? 9 : k === 'classic' ? 4 : 8;
    d.nBot = k === 'classic' ? 3 : 4.2;
    d.glassInset = b === 'super' ? 0.075 : b === 'suv' ? 0.04 : 0.055;
    d.nGlass = b === 'super' ? 3 : b === 'suv' ? 5 : 3.8;
    d.tumble = b === 'super' ? 0.26 : b === 'suv' ? 0.1 : b === 'coupe' ? 0.2 : 0.17;
    d.flare = b === 'super' ? 0.05 : k === 'sports' || k === 'muscle' || k === 'offroad' || k === 'rally' ? 0.04 : 0.028;
    d.bulge = b === 'super' ? 0.6 : 0.78;
    if (k === 'offroad' || k === 'guard' || k === 'swat') {
      d.sill = base + 0.05;
      d.rPlanF = 0.18;
      d.rPlanR = 0.15;
      d.nTop = 7;
      d.nGlass = 7;
      d.tumble = 0.05;
    }
    if (k === 'muscle') {
      d.zfb = cabOffM(L) + L * 0.19 + 0.4;
      d.zrb = cabOffM(L) - L * 0.19;
      d.zft = d.zfb - rise * 1.75;
      d.zrt = d.zrb + rise * 2.3;
      if (d.zft - d.zrt < 0.55) d.zrt = d.zft - 0.55;
      d.noseY = d.belt - 0.06;
      d.tailY = d.belt + 0.045;
      d.bonnetPow = 2.8;
      d.rPlanF = 0.26;
      d.rPlanR = 0.2;
      d.rTopF = 0.1;
      d.rTopR = 0.07;
      d.nTop = 9;
      d.hips = 0.075;
      d.flare = 0.03;
      d.tumble = 0.24;
      d.glassInset = 0.07;
    }
    const mid = (d.zft + d.zrt) / 2;
    if (b === 'coupe' || b === 'super') {
      d.dloRear = d.zrb + (b === 'super' ? 0.55 : 0.32);
      d.dloLean = rr * 0.85;
      doors = [d.zfb - 0.06, d.zrb + (b === 'super' ? 0.45 : 0.3)];
    } else if (b === 'hatch' || b === 'suv' || k === 'wagon') {
      d.dloRear = d.zrb + (b === 'suv' ? 0.14 : 0.24);
      d.dloLean = b === 'suv' ? 0.08 : 0.3;
      const bz = mid + (b === 'suv' ? 0.35 : 0.22);
      d.pillars = k === 'microcar' ? [] : [bz];
      if (b === 'suv' || k === 'wagon') d.pillars.push(d.zrb + (b === 'suv' ? 0.75 : 0.85));
      doors = k === 'microcar' ? [d.zfb - 0.06, d.zrb + 0.35] : [d.zfb - 0.06, bz - 0.04, d.zrb + 0.5];
      if (b === 'suv' || k === 'wagon') doors[2] = d.pillars[1] + 0.02;
    } else {
      d.dloRear = d.zrb + 0.42;
      d.dloLean = rr * 0.72;
      const bz = mid + 0.16;
      d.pillars = [bz];
      if (b === 'limo') d.pillars = [d.zft - 0.25, bz + 0.35, bz - 0.55];
      doors = [d.zfb - 0.06, bz - 0.04, d.zrt + 0.1];
      if (b === 'limo') doors = [d.zfb - 0.06, d.pillars[1] - 0.04, d.pillars[2] - 0.04, d.zrt + 0.1];
    }
    d.pillarW = 0.075;
    const ch = roof - d.belt;
    const sk = Math.min(1, ch / 0.62);
    seat = { x: W * 0.2, y: roof - 0.07 - 0.84 * sk, z: d.zft - 0.45, scale: sk };
    lamp = k === 'classic' || k === 'hotrod' || k === 'microcar' ? 'round' : k === 'offroad' || k === 'guard' || k === 'swat' ? 'square' : b === 'super' || k === 'sports' || k === 'muscle' || k === 'electric' || k === 'luxury' || k === 'gt' ? 'slim' : 'wrap';
    rim = b === 'super' || k === 'sports' || k === 'interceptor' || k === 'gt' || k === 'rally' ? 'multi' : k === 'lowrider' || k === 'classic' || k === 'hotrod' ? 'wire' : k === 'offroad' || k === 'guard' || k === 'swat' || k === 'crossover' || b === 'suv' ? 'six' : k === 'taxi' || k === 'cruiser' || k === 'compact' || k === 'microcar' ? 'steel' : k === 'electric' ? 'aero' : 'split5';
  } else if (b === 'pickup') {
    d.belt = base + H * 0.5;
    const cabLen = L * 0.32;
    const cabZ = L * 0.1;
    d.zfb = cabZ + cabLen / 2 + 0.35;
    d.zrb = cabZ - cabLen / 2 - 0.05;
    d.zft = d.zfb - (roof - d.belt) * 0.9;
    d.zrt = d.zrb + (roof - d.belt) * 0.12;
    d.noseY = d.belt - 0.06;
    d.tailY = d.belt;
    d.bonnetPow = 2.6;
    d.rPlanF = 0.2;
    d.rPlanR = 0.08;
    d.rTopR = 0.04;
    d.rBotR = 0.06;
    d.nTop = 6;
    d.nGlass = 6;
    d.tumble = 0.07;
    d.flare = 0.03;
    d.dloRear = d.zrb + 0.1;
    d.dloLean = 0;
    d.pillars = [cabZ + 0.05];
    d.bedFrom = d.zrb - 0.04;
    d.bedFloor = d.belt - 0.4;
    d.sill = base;
    d.glassInset = 0.03;
    d.nBot = 5;
    d.bulge = 0.8;
    doors = [d.zfb - 0.06, cabZ + 0.03, d.zrb + 0.04];
    seat = { x: W * 0.2, y: roof - 0.92, z: d.zft - 0.5, scale: 1 };
    lamp = 'square';
    rim = 'six';
  } else if (b === 'van') {
    d.belt = base + H * (k === 'minivan' ? 0.42 : 0.4);
    d.zfb = L / 2 - (k === 'minivan' ? 0.95 : 0.9);
    d.zrb = -L / 2 + 0.07;
    d.zft = d.zfb - (d.roof - d.belt) * (k === 'minivan' ? 0.95 : 0.55);
    d.zrt = d.zrb + (d.roof - d.belt) * (k === 'minivan' ? 0.12 : 0.03);
    d.noseY = d.belt - (k === 'minivan' ? 0.1 : 0.07);
    d.tailY = d.belt;
    d.bonnetPow = 2.2;
    d.rPlanF = k === 'minivan' ? 0.26 : 0.17;
    d.rPlanR = k === 'minivan' ? 0.1 : 0.045;
    d.rTopF = k === 'minivan' ? 0.1 : 0.07;
    d.rTopR = 0.03;
    d.rBotF = 0.1;
    d.rBotR = 0.06;
    d.nTop = 10;
    d.nBot = 6;
    d.bulge = 0.82;
    d.nGlass = k === 'minivan' ? 6 : 14;
    d.tumble = k === 'minivan' ? 0.08 : 0.035;
    d.glassInset = k === 'minivan' ? 0.03 : 0.012;
    d.roofSag = 0.006;
    d.flare = 0.018;
    d.sill = base;
    d.pillars = [d.zft - 0.55];
    if (k === 'minivan') {
      d.dloRear = d.zrb + 0.2;
      d.dloLean = 0.05;
      d.pillars.push(d.zft - 1.6, d.zrb + 0.8);
      doors = [d.zfb - 0.05, d.pillars[0] - 0.03, d.pillars[1] - 0.06];
    } else {
      d.dloRear = d.pillars[0] - 0.6;
      d.dloLean = 0;
      d.pillars = [d.zft - 0.5];
      d.dloRear = d.zft - 0.5 - 0.62;
      d.zrt = d.zrb; // solid rear doors (no rear screen) on the panel van
      doors = [d.zfb - 0.05, d.zft - 0.5, d.zft - 1.55, d.zft - 2.75];
    }
    seat = { x: W * 0.22, y: d.roof - 0.98, z: d.zft - 0.35, scale: 1 };
    lamp = k === 'minivan' ? 'wrap' : 'square';
    rim = k === 'minivan' ? 'split5' : 'steel';
  } else if (b === 'bus') {
    d.sill = base + 0.02;
    d.belt = base + 0.78;
    d.zfb = L / 2 - 0.04;
    d.zrb = -L / 2 + 0.04;
    d.zft = d.zfb - (roof - d.belt) * 0.07;
    d.zrt = d.zrb + (roof - d.belt) * 0.04;
    d.noseY = d.belt;
    d.tailY = d.belt;
    d.rPlanF = 0.22;
    d.rPlanR = 0.18;
    d.rTopF = 0.04;
    d.rTopR = 0.04;
    d.rBotF = 0.08;
    d.rBotR = 0.08;
    d.nTop = 12;
    d.nBot = 6;
    d.nGlass = 14;
    d.tumble = 0.015;
    d.roofSag = 0.005;
    d.flare = 0;
    d.cabinHump = 0.02;
    d.dloRear = d.zrb + 0.5;
    d.dloLean = 0;
    d.pillarW = 0.11;
    for (let z = d.zfb - 1.95; z > d.dloRear + 0.6; z -= 1.28) d.pillars.push(z);
    seat = { x: W * 0.28, y: base + 0.62, z: L / 2 - 1.0, scale: 1 };
    lamp = 'square';
    rim = 'truck';
  } else {
    // Lorry cab (cab-over-engine: a flat, near-upright face, the screen right at the front, the
    // front wheel under the door); the body behind it is built separately. The fire engine has a
    // crew cab: a second row of doors and windows behind the front wheel.
    const crew = k === 'firetruck';
    const cabL = crew ? L * FIRE_CAB_SHARE : k === 'armored' ? L * 0.3 : L * 0.27;
    d.zMin = L / 2 - cabL;
    d.sill = base + 0.15;
    d.belt = base + H * 0.4; // (= bodyBox.ts glassLine: rounds above it go through glass)
    d.roof = base + H * 0.84;
    d.zfb = L / 2 - 0.1;
    d.zrb = d.zMin + 0.06;
    d.zft = d.zfb - (d.roof - d.belt) * 0.1;
    d.zrt = d.zrb + 0.02;
    d.noseY = d.belt - 0.03;
    d.tailY = d.belt;
    d.bonnetPow = 4;
    d.rPlanF = 0.12;
    d.rPlanR = 0.05;
    d.rTopF = 0.06;
    d.rTopR = 0.04;
    d.rBotF = 0.06;
    d.rBotR = 0.02;
    d.nTop = 14;
    d.nBot = 10;
    d.bulge = 0.7;
    d.nGlass = 14;
    d.tumble = 0.02;
    d.roofSag = 0.004;
    d.flare = 0;
    d.axles = [wb / 2];
    d.glassInset = 0.015;
    d.pillarW = 0.1;
    if (crew) {
      // Crew cab: the B-pillar behind the front door, the crew door's window behind it.
      d.pillars = [wb / 2 - 0.15];
      d.dloRear = d.zMin + 0.25;
    } else d.dloRear = d.zMin + 0.45;
    d.dloLean = 0;
    // Where the sim seats the driver (drivers.ts DRAWN_SEAT: what you aim at is what the rounds hit).
    seat = drawnSeat(k) ?? { x: W * 0.24, y: d.roof - 1.0, z: d.zft - 0.5, scale: 1 };
    doors = crew ? [d.zfb - 0.12, wb / 2 - 0.15 + d.pillarW / 2 + 0.002, d.zMin + 0.12] : [d.zfb - 0.12, d.zMin + 0.2];
    lamp = 'square';
    rim = 'truck';
  }
  if (b === 'truck' || b === 'bus' || b === 'van' || b === 'pickup') d.ar = wheelR + 0.07;
  // The front door's rear shut line runs along the B-pillar's front edge: the pillar stays on the
  // body when the door opens (doorRig.ts), the door takes its window frame with it.
  if (doors.length >= 2) {
    const p = d.pillars.find((pz) => Math.abs(pz - doors[1]) < 0.12);
    if (p !== undefined) doors[1] = p + d.pillarW / 2 + 0.002;
  }

  const s0 = section(d, (d.zfb + d.zrb) / 2);
  const hwH = sectionX(d, d.zfb + 0.3, d.belt - 0.05) * 0.8;
  const info: PaintInfo = {
    seams: doors,
    doorBottom: d.sill + 0.11,
    sideMin: d.sill + 0.06,
    sideMax: d.belt + 0.02,
    hood: [b === 'bus' ? 99 : d.zfb + 0.1, Math.max(0.3, hwH), CARLIKE.has(b) && b !== 'hatch' && b !== 'suv' && k !== 'wagon' ? d.zrb - 0.07 : -99, Math.max(0.3, sectionX(d, d.zrb - 0.3, d.belt - 0.05) * 0.8)],
    tail: [b === 'hatch' || b === 'suv' || k === 'wagon' || b === 'van' ? 1 : 0, s0.hw * 0.72, d.sill + (d.belt - d.sill) * 0.45, 0],
    bump: CARLIKE.has(b) || b === 'van' || b === 'pickup' ? [d.sill + 0.3, d.sill + 0.27, d.axles[0] + d.ar + 0.05, d.axles[d.axles.length - 1] - d.ar - 0.05] : [-9, -9, 99, -99],
    fuel: [d.zrb + (CARLIKE.has(b) ? 0.32 : 0.6), d.belt - 0.13, 0.065, b === 'bus' || b === 'truck' ? 0 : 1],
    arch: [d.axles[0], d.axles[d.axles.length - 1], d.ar, wheelR],
    body: [W / 2, d.sill, d.belt, L / 2],
    shape: b === 'bus' || b === 'truck' || k === 'classic' || k === 'hotrod' ? [0, 0, 0, 0]
      : [d.sill + (d.belt - d.sill) * (b === 'van' ? 0.86 : 0.76), b === 'van' || b === 'pickup' || b === 'suv' ? 0.004 : 0.02, d.sill + (d.belt - d.sill) * 0.3, 1],
    yMax: d.roof + 0.05,
  };
  return { d, seat, info, finish, lamp, rim, doors };
}

// ------------------------------------------------------------------ liveries (original designs)

function liveryFor(spec: VehicleSpec, st: Style): LiverySpec | null {
  const k = spec.kind;
  const d = st.d;
  const L = spec.length;
  const base: Omit<LiverySpec, 'draw'> = { L, yMax: st.info.yMax, W: spec.width };
  const midDoor = (st.doors[0] + (st.doors[1] ?? d.zrb)) / 2;
  const unit = 10 + Math.floor(hashf(spec.length * 100) * 80);
  switch (k) {
    case 'cruiser':
      return {
        ...base,
        draw: (g, side, px, py, sc) => {
          if (side === 'top') {
            fitText(g, String(unit), px((d.zft + d.zrt) / 2), py(0), sc * 0.7, sc * 0.75, '#111111');
            return;
          }
          // Black lower half, a blue reflective pinstripe, white upper with lettering.
          const yb = d.sill + (d.belt - d.sill) * 0.42;
          g.fillStyle = '#0d0f14';
          g.fillRect(0, py(yb), 2000, 2000);
          g.fillStyle = '#1d4ed8';
          g.fillRect(0, py(yb + 0.07), 2000, sc * 0.035);
          const z0 = st.doors[0] - 0.05;
          const z1 = st.doors[2] ?? d.zrb;
          const cx = (px(z0) + px(z1)) / 2;
          fitText(g, 'POLICE', cx, py(yb + 0.2), Math.abs(px(z1) - px(z0)) * 0.9, sc * 0.2, '#0d0f14', '900');
          fitText(g, `BAYVIEW · UNIT ${unit}`, px(d.zrb - 0.15), py(yb + 0.2), sc * 0.55, sc * 0.06, '#0d0f14');
        },
      };
    case 'interceptor':
      return {
        ...base,
        draw: (g, side, px, py, sc) => {
          if (side === 'top') return;
          const yb = d.sill + (d.belt - d.sill) * 0.5;
          g.fillStyle = 'rgba(120,128,140,0.85)';
          g.fillRect(0, py(yb + 0.02), 2000, sc * 0.02);
          fitText(g, 'POLICE', px(midDoor + 0.3), py(yb + 0.14), sc * 1.5, sc * 0.17, 'rgba(105,112,124,0.9)', '900');
        },
      };
    case 'swat':
      return {
        ...base,
        draw: (g, side, px, py, sc) => {
          if (side === 'top') {
            fitText(g, 'TACTICAL', px(0), py(0), sc * 1.4, sc * 0.3, '#e5e7eb', '900');
            return;
          }
          fitText(g, 'TACTICAL UNIT', px(midDoor), py(d.sill + (d.belt - d.sill) * 0.55), sc * 1.6, sc * 0.16, '#e5e7eb', '900');
          g.fillStyle = '#e5e7eb';
          g.fillRect(0, py(d.sill + 0.16), 2000, sc * 0.03);
        },
      };
    case 'guard':
      return {
        ...base,
        draw: (g, side, px, py, sc) => {
          if (side === 'top') {
            g.fillStyle = 'rgba(230,230,220,0.8)';
            g.beginPath();
            const cx = px(0), cy = py(0), r = sc * 0.3;
            for (let i = 0; i < 10; i++) {
              const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
              const rr = i % 2 ? r * 0.42 : r;
              g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
            }
            g.fill();
            return;
          }
          fitText(g, `G-${unit}`, px(midDoor), py(d.sill + (d.belt - d.sill) * 0.6), sc * 0.6, sc * 0.12, 'rgba(225,225,210,0.85)', 'bold', '"Courier New", monospace');
        },
      };
    case 'taxi':
      return {
        ...base,
        draw: (g, side, px, py, sc) => {
          if (side === 'top') return;
          const y0 = d.sill + (d.belt - d.sill) * 0.52;
          const sq = sc * 0.055;
          const z0 = px(d.zfb), z1 = px(d.zrb);
          const xa = Math.min(z0, z1), xb = Math.max(z0, z1);
          for (let r = 0; r < 2; r++) for (let x = xa, i = 0; x < xb; x += sq, i++) {
            g.fillStyle = (i + r) % 2 ? '#111111' : '#f2f2f2';
            g.fillRect(x, py(y0) - (r + 1) * sq, sq, sq);
          }
          fitText(g, 'TAXI', px(midDoor + 0.15), py(y0 + 0.2), sc * 0.8, sc * 0.14, '#111111', '900');
          fitText(g, `CABBY ${unit}`, px(d.zrb + 0.25), py(y0 + 0.2), sc * 0.5, sc * 0.07, '#111111');
        },
      };
    case 'rally':
      return {
        ...base,
        draw: (g, side, px, py, sc) => {
          if (side === 'top') {
            for (const [x, c] of [[-0.18, '#e11d48'], [0.18, '#1d4ed8']] as const) {
              g.fillStyle = c;
              g.fillRect(0, py(x) - sc * 0.06, 2000, sc * 0.12);
            }
            return;
          }
          g.save();
          g.fillStyle = '#e11d48';
          g.beginPath();
          const a = px(d.zfb + 0.4), b2 = px(d.zrb);
          g.moveTo(a, py(d.sill + 0.1));
          g.lineTo(a + (b2 - a) * 0.45, py(d.belt));
          g.lineTo(a + (b2 - a) * 0.6, py(d.belt));
          g.lineTo(a + (b2 - a) * 0.15, py(d.sill + 0.1));
          g.fill();
          g.fillStyle = '#1d4ed8';
          g.beginPath();
          g.moveTo(a + (b2 - a) * 0.2, py(d.sill + 0.1));
          g.lineTo(a + (b2 - a) * 0.65, py(d.belt));
          g.lineTo(a + (b2 - a) * 0.75, py(d.belt));
          g.lineTo(a + (b2 - a) * 0.3, py(d.sill + 0.1));
          g.fill();
          g.restore();
          const cx = px(midDoor), cy = py(d.sill + (d.belt - d.sill) * 0.55);
          g.fillStyle = '#ffffff';
          g.beginPath();
          g.arc(cx, cy, sc * 0.16, 0, Math.PI * 2);
          g.fill();
          fitText(g, '27', cx, cy + sc * 0.01, sc * 0.26, sc * 0.2, '#111111', '900');
        },
      };
    case 'ambulance':
      return {
        ...base,
        draw: (g, side, px, py, sc) => {
          if (side === 'top') {
            g.fillStyle = '#d62828';
            const cx = px(-0.3), cy = py(0);
            g.fillRect(cx - sc * 0.5, cy - sc * 0.16, sc, sc * 0.32);
            g.fillRect(cx - sc * 0.16, cy - sc * 0.5, sc * 0.32, sc);
            return;
          }
          const y0 = d.belt + 0.1;
          g.fillStyle = '#d62828';
          g.fillRect(0, py(y0 + 0.16), 2000, sc * 0.16);
          const sq = sc * 0.08;
          for (let x = 0, i = 0; x < 2000; x += sq, i++) {
            g.fillStyle = i % 2 ? '#1e40af' : '#facc15';
            g.fillRect(x, py(d.sill + 0.3), sq, sq);
          }
          fitText(g, 'BAYVIEW RESCUE', px(-0.6), py(y0 + 0.55), sc * 2.6, sc * 0.2, '#d62828', '900');
        },
      };
    case 'firetruck':
      return {
        ...base,
        draw: (g, side, px, py, sc) => {
          // A white cab roof (the classic two-tone), its number on top for the helicopter.
          const za = Math.min(px(d.zMax), px(d.zMin));
          const zw = Math.abs(px(d.zMax) - px(d.zMin));
          if (side === 'top') {
            g.fillStyle = '#f2f2ee';
            g.fillRect(za, 0, zw, 4096);
            fitText(g, '7', px(d.zft - 0.9), py(0), sc * 0.8, sc * 0.8, '#b3121d', '900');
            return;
          }
          g.fillStyle = '#f2f2ee';
          g.fillRect(za, py(d.roof + 0.1), zw, py(d.roof - 0.16) - py(d.roof + 0.1));
          // Gold pinstripes either side of a white band low down (cab and skirt), and along the body's upper band.
          g.fillStyle = '#f2f2ee';
          g.fillRect(0, py(d.sill + 0.395), 2000, sc * 0.13);
          g.fillStyle = '#e8c21c';
          g.fillRect(0, py(d.sill + 0.25), 2000, sc * 0.035);
          g.fillRect(0, py(d.sill + 0.445), 2000, sc * 0.02);
          const y1 = d.sill - 0.15 + spec.height * 0.76;
          g.fillRect(0, py(y1 - 0.06), 2000, sc * 0.02);
          g.fillRect(0, py(y1 - 0.5), 2000, sc * 0.02);
          // The front door: the engine number; the crew door: the city's own badge (a gold ring, the number in it).
          fitText(g, 'ENGINE 7', px(midDoor), py(d.belt - 0.26), sc * 1.1, sc * 0.16, '#f7d046', '900');
          fitText(g, 'BAYVIEW FIRE', px(midDoor), py(d.belt - 0.47), sc * 1.1, sc * 0.08, '#f2f2ee', '700');
          if (st.doors.length > 2) {
            const cx = px((st.doors[1] + st.doors[2]) / 2);
            const cy = py(d.belt - 0.42);
            g.strokeStyle = '#e8c21c';
            g.lineWidth = sc * 0.035;
            g.beginPath();
            g.arc(cx, cy, sc * 0.2, 0, Math.PI * 2);
            g.stroke();
            g.fillStyle = '#7a0b12';
            g.beginPath();
            g.arc(cx, cy, sc * 0.18, 0, Math.PI * 2);
            g.fill();
            fitText(g, '7', cx, cy + sc * 0.01, sc * 0.3, sc * 0.24, '#f7d046', '900');
            fitText(g, 'B F D', cx, cy - sc * 0.12, sc * 0.2, sc * 0.05, '#f2f2ee', '700');
          }
        },
      };
    case 'icecream':
      return {
        ...base,
        draw: (g, side, px, py, sc) => {
          if (side === 'top') return;
          g.fillStyle = '#f9a8d4';
          g.beginPath();
          g.moveTo(0, py(d.sill));
          for (let x = 0; x <= 1024; x += 8) g.lineTo(x, py(d.belt + 0.1 + Math.sin(x / 40) * 0.05));
          g.lineTo(1024, py(d.sill));
          g.fill();
          fitText(g, 'MISTER SWIRL', px(-0.5), py(d.belt + 0.62), sc * 2.6, sc * 0.26, '#db2777', '900', 'Georgia, serif');
        },
      };
    case 'bus':
      return {
        ...base,
        draw: (g, side, px, py, sc) => {
          if (side === 'top') return;
          g.fillStyle = '#f5f5f0';
          g.fillRect(0, py(d.belt + 0.02), 2000, sc * (d.belt - d.sill));
          g.fillStyle = 'rgba(15,23,42,0.9)';
          g.fillRect(0, py(d.sill + 0.35), 2000, sc * 0.12);
          fitText(g, 'METRO LINER', px(-0.5), py(d.belt - 0.28), sc * 3.2, sc * 0.22, '#0f172a', '900');
          fitText(g, String(400 + unit), px(-L / 2 + 0.9), py(d.belt - 0.28), sc * 0.8, sc * 0.18, '#0f172a', '900');
        },
      };
    default:
      return null;
  }
}

// ------------------------------------------------------------------ templates

interface Part {
  geo: THREE.BufferGeometry;
  mat: string;
  role: string;
  pos: THREE.Vector3;
  lower: boolean;
  /** Vertices of the left door, the rest of the body, the right door, in that order (doorCut.ts). */
  split?: [number, number, number];
}

interface Template {
  parts: Part[];
  st: Style;
  livery: THREE.Texture | null;
  axles: number[];
  plateF: THREE.Vector3 | null;
  plateR: THREE.Vector3 | null;
  extras: (body: THREE.Group, root: THREE.Group, color: number) => { sirenRed: THREE.Mesh[]; sirenBlue: THREE.Mesh[] };
  anchors: Anchors;
  /** The front doors' shapes (left, right), when the body has them. */
  doors: (DoorCutSpec | null)[];
  /** Their extra pieces (edges, inner card, opening), built the first time one opens. */
  doorKits: (DoorKit | null | undefined)[];
}

const templates = new Map<string, Template>();

/** Turn the kit's buckets into centred geometries (bodyPos keeps the absolute body-space copy). */
function bake(kit: Kit, L: number, splits?: Map<string, [number, number, number]>): Part[] {
  const parts: Part[] = [];
  for (const [key, t] of kit.buckets) {
    if (!t.pos.length) continue;
    const [m, role] = key.split('|');
    const lower = role === 'lower';
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(t.pos);
    const nrm = new Float32Array(t.nrm);
    g.setAttribute('bodyPos', new THREE.BufferAttribute(new Float32Array(t.pos), 3));
    g.setAttribute('bodyN', new THREE.BufferAttribute(new Float32Array(t.nrm), 3));
    const bb = new THREE.Box3();
    for (let i = 0; i < pos.length; i += 3) bb.expandByPoint(_p.set(pos[i], pos[i + 1], pos[i + 2]));
    const c = bb.getCenter(new THREE.Vector3());
    if (lower) c.set(0, 0, 0);
    // Glass and the glasshouse paint sit at mid-length so crash deformation moves them together
    // (glassSide in the renderer still tells the windscreen from the rear screen by the sign of z).
    if (m === 'glass' || role === 'gh' || m === 'liner') {
      c.z = Math.sign(c.z) * 0.02;
      if (Math.abs(c.x) > kit.halfW * 0.35) c.x = Math.sign(c.x) * kit.halfW * 0.4;
    }
    for (let i = 0; i < pos.length; i += 3) {
      pos[i] -= c.x;
      pos[i + 1] -= c.y;
      pos[i + 2] -= c.z;
      if (lower) {
        // Unit length (the mesh is scaled to L so crash damage can shorten it); normals follow.
        pos[i + 2] /= L;
        const n = _s.set(nrm[i], nrm[i + 1], nrm[i + 2] * L).normalize();
        nrm[i] = n.x;
        nrm[i + 1] = n.y;
        nrm[i + 2] = n.z;
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(t.uv), 2));
    g.setAttribute('win', new THREE.BufferAttribute(new Float32Array(t.win), 1));
    g.setAttribute('win2', new THREE.BufferAttribute(new Float32Array(t.win2), 1));
    g.computeBoundingSphere();
    parts.push({ geo: g, mat: m, role, pos: c, lower, split: splits?.get(key) });
  }
  return parts;
}

/**
 * Free a kind's detailed body (geometry, livery, its pane copies) when no car of the kind is left
 * (phone budget, budget.ts). The next car of the kind builds it again.
 */
export function releaseKindHD(kind: string): void {
  const t = templates.get(kind);
  if (!t) return;
  templates.delete(kind);
  for (const p of t.parts) {
    const prefix = p.geo.uuid + '|';
    for (const [k, g] of glassGeos) {
      if (!k.startsWith(prefix)) continue;
      glassGeos.delete(k);
      dropRanges(g.uuid);
      g.dispose();
    }
    dropRanges(p.geo.uuid);
    p.geo.dispose();
  }
  for (const k of t.doorKits) for (const p of [...(k?.door ?? []), ...(k?.hole ?? [])]) p.geo.dispose();
  if (t.livery) {
    // The kind's paints map this livery: they go with it (not disposed: their program stays shared).
    for (const k of [...paintCache.keys()]) if (k.startsWith(kind + '|')) paintCache.delete(k);
    t.livery.dispose();
  }
}

function template(spec: VehicleSpec, color: number, wheelR: number): Template {
  const key = spec.kind;
  let t = templates.get(key);
  if (t) return t;
  const st = styleFor(spec, color, wheelR);
  const kit = new Kit(spec.length / 2, spec.width / 2);
  const res = buildBody(kit, spec, st);
  const lv = liveryFor(spec, st);
  const doors = spec.body === 'bus' ? [null, null] : [doorCutSpec(st, 1), doorCutSpec(st, -1)];
  const parts = bake(kit, spec.length, carveDoors(kit, doors));
  // The buckets (plain number arrays, several MB a kind) are copied into the parts: let them go even
  // though closures made while building (the per-car extras) keep the builder's scope alive.
  kit.buckets.clear();
  for (const p of parts) if (p.mat === 'glass') {
    const n = p.geo.attributes.position.count;
    const w = new Float32Array(n * 4);
    const sc = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      w.set(res.anchors.wipe, i * 4);
      sc.set(res.anchors.screen, i * 2);
    }
    p.geo.setAttribute('gwipe', new THREE.BufferAttribute(w, 4));
    p.geo.setAttribute('gscr', new THREE.BufferAttribute(sc, 2));
  }
  t = { parts, st, livery: lv ? liveryTexture(lv) : null, axles: st.d.axles, plateF: res.plateF, plateR: res.plateR, extras: res.extras, anchors: res.anchors, doors, doorKits: [undefined, undefined] };
  if (spec.body === 'truck' && spec.kind !== 'armored') t.axles = [spec.wheelBase / 2, -spec.wheelBase / 2 + 0.2, -spec.wheelBase / 2 - 1.1];
  templates.set(key, t);
  return t;
}

// ------------------------------------------------------------------ the body

/** Where per-car extras go (clutter, racks, spoilers). */
interface Anchors {
  mirror?: THREE.Vector3;
  dash?: THREE.Vector3;
  cup?: THREE.Vector3;
  rear?: THREE.Vector3;
  /** Roof bars: two stations [z, y, half-width]. */
  roof?: [number, number, number][];
  /** Aftermarket spoiler: [y, z, width, roof?]. */
  spoiler?: [number, number, number, boolean];
  /** Windscreen: wiper pivots and lengths, the screen base [belt, z]. */
  wipe: [number, number, number, number];
  screen: [number, number];
}

interface BodyResult {
  plateF: THREE.Vector3 | null;
  plateR: THREE.Vector3 | null;
  extras: Template['extras'];
  anchors: Anchors;
}

const noExtras: Template['extras'] = () => ({ sirenRed: [], sirenBlue: [] });

function buildBody(kit: Kit, spec: VehicleSpec, st: Style): BodyResult {
  const d = st.d;
  const k = spec.kind;
  const b = spec.body;
  const W = spec.width;
  const L = spec.length;
  const ol = new Outline(d);
  const add = (m: string, role: string, geo: THREE.BufferGeometry, mx: THREE.Matrix4, region?: string) => kit.add(m, role, geo, mx, region);
  const anchors: Anchors = { wipe: [-W * 0.05 + 0.1, W * 0.42, W * 0.3 + 0.1, W * 0.36], screen: [d.belt, d.zfb] };
  const box = (m: string, role: string, x: number, y: number, z: number, w: number, h: number, l: number, rx = 0, ry = 0, rz = 0) => add(m, role, roundedUnit(w, h, l), xf(x, y, z, w, h, l, rx, ry, rz));
  const sph = (m: string, role: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0) => add(m, role, SPH, xf(x, y, z, sx, sy, sz, rx, ry));
  const cyl = (m: string, role: string, x: number, y: number, z: number, r: number, len: number, rx = 0, ry = 0, rz = 0) => add(m, role, CYL16, xf(x, y, z, r, len, r, rx, ry, rz));

  // ---- lower body: SUVs and work trucks get black plastic cladding over the arches and sills.
  const clad = k === 'offroad' || k === 'crossover' || k === 'guard' || k === 'swat' || b === 'pickup' || b === 'truck';
  buildLower(kit, d, 'paint|lower|M', 'under||MC', 'cabin|detail|MC', {
    pick: (c, n) => {
      // Inside the wheel openings: the liner (the arch ceiling and the ends of the cut-out).
      for (const ax of d.axles) {
        if (Math.abs(c.z - ax) < d.ar + 0.02 && c.y < d.wheelR + d.ar + 0.12 && c.y > d.wheelR - 0.12 && (n.y < -0.3 || Math.abs(n.z) > 0.6)) {
          // The turned-in lip of the opening stays body colour; everything further in is liner.
          if (Math.abs(n.x) > 0.4 && Math.abs(c.x) > section(d, c.z).hw - 0.12) return 'paint|lower|M';
          return 'archLiner||' + (ax > 0 ? 'F' : 'B') + 'C';
        }
      }
      if (d.bedFrom !== undefined && d.bedFloor !== undefined && c.z < d.bedFrom && n.y > 0.6 && c.y > d.bedFloor - 0.03) {
        return Math.abs(c.x) > sectionX(d, c.z, d.bedFloor - 0.02) - 0.07 ? null : 'fabric||BC';
      }
      if (clad && n.y > -0.55) {
        for (const ax of d.axles) {
          const r = Math.hypot(c.z - ax, c.y - d.wheelR);
          if (r < d.ar + 0.09 && Math.abs(n.x) > 0.3) return 'plastic||' + (ax > 0 ? 'F' : 'B') + (c.x > 0 ? 'L' : 'R');
        }
        if (c.y < d.sill + 0.12 && Math.abs(n.x) > 0.3) return 'plastic||M' + (c.x > 0 ? 'L' : 'R');
      }
      return null;
    },
  });

  // ---- wheel wells: a back wall behind each tyre so the opening shows the liner, not daylight under the car.
  {
    const tw0 = b === 'bus' || b === 'truck' ? 0.32 : 0.3;
    for (const ax of d.axles) {
      // (a bus's rear axle runs twin tyres: its well's back wall sits inboard of both)
      const tw = b === 'bus' && ax < 0 ? 0.68 : tw0;
      const r = d.ar - 0.01;
      const sh = new THREE.Shape();
      const y0 = Math.max(d.sill + 0.03, d.wheelR - r + 0.04);
      const a0 = Math.asin(Math.min(1, (d.wheelR - y0) / r));
      sh.moveTo(r * Math.cos(-a0), y0);
      for (let i = 0; i <= 24; i++) {
        const a = -a0 + ((Math.PI + 2 * a0) * i) / 24;
        sh.lineTo(r * Math.cos(a), d.wheelR + r * Math.sin(a));
      }
      sh.lineTo(r * Math.cos(Math.PI + a0), y0);
      sh.closePath();
      const geo = new THREE.ShapeGeometry(sh, 1);
      for (const sx of [1, -1]) {
        const x = sx * (W / 2 - tw - 0.07);
        const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(sx, 0, 0)).setPosition(x, 0, ax);
        add('archLiner', '', geo, m, (ax > 0 ? 'F' : 'B') + (sx > 0 ? 'L' : 'R'));
      }
    }
  }

  // ---- glasshouse.
  const tint = k === 'swat' || k === 'limo' || k === 'interceptor' || k === 'guard';
  buildGlasshouse(kit, d, {
    paint: 'paint|gh|MC',
    trim: 'gloss||MC',
    front: 'glass|glass|WF',
    rear: 'glass|glass|WB',
    left: 'glass|glass|WL',
    right: 'glass|glass|WR',
    lining: 'liner||MC',
    tint: b === 'bus' ? 'sides' : k === 'swat' || k === 'limo' || k === 'interceptor' || k === 'guard' ? 'all' : undefined,
  });
  void tint;
  if (d.open) {
    // Folded hood behind the seats.
    box('fabric', '', 0, d.belt + 0.05, d.zrb + 0.25, W * 0.78, 0.14, 0.42);
  }

  // ---- pickup bed: side walls with a capped rail, a tailgate, wheel tubs.
  if (b === 'pickup' && d.bedFrom !== undefined && d.bedFloor !== undefined) {
    const z0 = d.zMin + 0.02;
    const z1 = d.bedFrom + 0.01;
    const fl = d.bedFloor;
    const h = d.belt - fl + 0.02;
    const segs = 6;
    for (let i = 0; i < segs; i++) {
      const za = z0 + 0.06 + ((z1 - z0 - 0.06) * i) / segs;
      const zb = z0 + 0.06 + ((z1 - z0 - 0.06) * (i + 1)) / segs;
      const zc = (za + zb) / 2;
      // Over the rear arch the body's bottom is above the bed floor: measure the side above it.
      const x = sectionX(d, zc, Math.max(fl - 0.04, section(d, zc).yMax));
      const y0 = Math.max(fl - 0.02, ...[za, zc, zb].map((z) => section(d, z).yBot + 0.004));
      const wh = fl - 0.02 + h - y0;
      const region = zc > 0 ? 'M' : 'B';
      for (const sx of [1, -1]) {
        add('paint', '', roundedUnit(0.06, wh, zb - za + 0.004), xf(sx * (x - 0.03), y0 + wh / 2, zc, 0.06, wh, zb - za + 0.004), region + (sx > 0 ? 'L' : 'R'));
        box('plastic', '', sx * (x - 0.035), d.belt + 0.012, zc, 0.085, 0.02, zb - za + 0.004);
        box('fabric', 'detail', sx * (x - 0.065), fl + h / 2, zc, 0.01, h - 0.04, zb - za);
      }
    }
    const xt = sectionX(d, z0 + 0.05, fl - 0.04) - 0.06;
    add('paint', '', roundedUnit(xt * 2, h, 0.06), xf(0, fl - 0.02 + h / 2, z0 + 0.03, xt * 2, h, 0.06), 'BC');
    box('fabric', 'detail', 0, fl + h / 2, z0 + 0.065, xt * 2 - 0.02, h - 0.04, 0.01);
    box('satin', 'detail', 0, d.belt - 0.08, z0 - 0.002, 0.22, 0.035, 0.02);
    // Cab back panel (bed side) and wheel tubs.
    const xc = sectionX(d, d.bedFrom - 0.05, fl - 0.04) - 0.06;
    box('fabric', 'detail', 0, fl + h / 2, d.bedFrom - 0.012, xc * 2, h, 0.02);
    const ra = d.axles[d.axles.length - 1];
    for (const sx of [1, -1]) box('fabric', 'detail', sx * (xc - 0.12), fl + 0.1, ra, 0.24, 0.2, d.ar * 1.8);
  }

  // ---- body detail
  const frontY = section(d, d.zMax - 0.2).yTop;
  const tailTop = section(d, d.zMin + 0.15).yTop;
  const zF = d.zMax;
  const zR = d.zMin;
  const carlike = CARLIKE.has(b);
  const truckCab = b === 'truck';

  // Headlamps.
  // A lorry's lamps sit low in the corners of the face, under the grille panel.
  const lampY1 = truckCab ? d.sill + (d.belt - d.sill) * 0.36 : Math.min(frontY - 0.035, d.noseY - d.rTopF * 0.35);
  const lampH = b === 'bus' ? 0.2 : st.lamp === 'slim' ? 0.075 : st.lamp === 'round' ? 0.17 : st.lamp === 'square' ? 0.16 : 0.12;
  const lampY0 = b === 'bus' ? d.sill + 0.35 : lampY1 - lampH;
  const yMid = (lampY0 + lampY1) / 2;
  const [faceEnd] = ol.faceEnds(yMid);
  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  if (st.lamp === 'round') {
    // Round sealed-beam lamps on the nose: chrome bezel, reflector, lens.
    const u = Math.max(0.2, faceEnd - 0.22);
    ol.at(u, yMid, 0, P, N);
    for (const sx of [1, -1]) {
      const r = lampH * 0.5;
      add('chrome', '', new THREE.TorusGeometry(1, 0.12, 8, 28), xf(P.x * sx, P.y, P.z + 0.005, r, r, r * 0.8));
      sph('reflector', '', P.x * sx, P.y, P.z - 0.01, r * 0.9, r * 0.9, r * 0.25);
      sph('headlight', '', P.x * sx, P.y, P.z + 0.0, r * 0.3, r * 0.3, r * 0.12);
      sph('lens', '', P.x * sx, P.y, P.z + 0.005, r * 0.92, r * 0.92, r * 0.35);
    }
  } else {
    const wrap = st.lamp === 'square' ? 0.05 : b === 'super' ? 0.28 : 0.17;
    const inner = b === 'bus' ? 0.32 : st.lamp === 'square' ? 0.3 : st.lamp === 'slim' ? 0.46 : 0.4;
    const sweep = st.lamp === 'square' ? 0 : 0.06;
    const shape = (v: number): [number, number] => [faceEnd - inner + sweep * v * 1.5, faceEnd + wrap + sweep * v];
    patch(kit, 'lampBlack||F', ol, lampY0, lampY1, shape, 0.003, 0.003, true, 14, 3);
    // Projector / reflector units along the lamp, each a chrome bowl with a lit lens in it.
    const units = st.lamp === 'slim' ? 3 : 2;
    for (let i = 0; i < units; i++) {
      const u = faceEnd - inner + 0.07 + ((inner + wrap * 0.4 - 0.12) * (i + 0.5)) / units;
      ol.at(u, yMid, 0.004, P, N);
      const r = Math.min(lampH * 0.42, 0.055);
      for (const sx of [1, -1]) {
        const ry = Math.atan2(N.x * sx, N.z);
        sph('reflector', '', P.x * sx, P.y, P.z, r, r, r * 0.45, 0, ry);
        sph('headlight', '', P.x * sx + N.x * sx * r * 0.25, P.y, P.z + N.z * r * 0.25, r * 0.48, r * 0.48, r * 0.3, 0, ry);
      }
    }
    // Daytime running light: a thin LED guide along the lamp's lower (or upper) edge.
    const drlY = st.lamp === 'slim' ? lampY1 - 0.012 : lampY0 + 0.012;
    patch(kit, 'drl||F', ol, drlY - 0.007, drlY + 0.007, (v) => [shape(v)[0] + 0.03, shape(v)[1] - 0.02], 0.008, 0.004, true, 18, 1);
    // Indicator: an amber section at the outer end, behind its own chrome divider.
    if (b !== 'bus') {
      patch(kit, 'amber||F', ol, lampY0 + 0.012, lampY1 - 0.012, (v) => [shape(v)[1] - Math.max(0.05, wrap * 0.55), shape(v)[1] - 0.012], 0.006, 0.003, true, 6, 2);
      patch(kit, 'reflector||F', ol, lampY0 + 0.008, lampY1 - 0.008, (v) => [shape(v)[1] - Math.max(0.05, wrap * 0.55) - 0.012, shape(v)[1] - Math.max(0.05, wrap * 0.55) - 0.004], 0.008, 0.004, true, 1, 2);
    }
    // Clear outer lens over the lot.
    patch(kit, 'lens||F', ol, lampY0 - 0.004, lampY1 + 0.004, shape, 0.016, 0.014, true, 16, 4);
  }

  // Grille, lower intake, badge.
  const gY1 = b === 'super' ? d.sill + 0.25 : truckCab ? d.belt - 0.14 : lampY1 - 0.02;
  const gY0 = b === 'super' ? d.sill + 0.12 : truckCab ? lampY1 + 0.08 : Math.max(d.sill + 0.22, lampY0 - (b === 'bus' ? 0.35 : 0.12));
  const gHalf = b === 'super' ? Math.max(0.3, faceEnd - 0.25) : truckCab ? Math.max(0.3, ol.faceEnds((gY0 + gY1) / 2)[0] - 0.2) : st.lamp === 'round' ? Math.max(0.15, faceEnd - 0.36) : Math.max(0.12, faceEnd - (st.lamp === 'square' ? 0.33 : 0.45));
  const grilleChrome = k === 'luxury' || k === 'classic' || k === 'limo' || k === 'lowrider' || truckCab;
  if (b !== 'bus' && k !== 'electric') {
    patch(kit, (grilleChrome ? 'chrome' : 'gloss') + '||F', ol, gY0 - 0.012, gY1 + 0.012, () => [0, gHalf + 0.012], 0.003, 0.003, true, 6, 2);
    patch(kit, 'grille||F', ol, gY0, gY1, () => [0, gHalf], 0.006, 0.003, true, 6, 2);
    const slats = Math.max(2, Math.round((gY1 - gY0) / 0.035));
    for (let i = 1; i < slats; i++) {
      const y = gY0 + ((gY1 - gY0) * i) / slats;
      patch(kit, (grilleChrome ? 'chrome' : 'satin') + '||F', ol, y - 0.004, y + 0.004, () => [0, gHalf - 0.01], 0.011, 0.005, true, 4, 1);
    }
    if (k === 'luxury' || k === 'limo') for (let i = 0; i < 9; i++) {
      const u = (gHalf * (i + 0.5)) / 9;
      patch(kit, 'chrome||F', ol, gY0, gY1, () => [u - 0.004, u + 0.004], 0.012, 0.006, true, 1, 2);
    }
  }
  // Lower intake and splitter.
  if (b !== 'bus') {
    const iy1 = d.sill + (carlike ? 0.2 : 0.28);
    const iy0 = d.sill + (b === 'super' ? 0.03 : 0.08);
    const ih = Math.max(0.2, ol.faceEnds(iy1)[0] - 0.2);
    if (iy1 < gY0 - 0.03) patch(kit, 'grille||F', ol, iy0, iy1, () => [0, ih], 0.004, 0.004, true, 6, 2);
    if (k === 'muscle') {
      // Aggressive corner intakes with a vertical blade, under the slim lamps.
      const y0 = d.sill + 0.1;
      const y1 = d.sill + 0.3;
      const fe = ol.faceEnds((y0 + y1) / 2)[0];
      patch(kit, 'gloss||F', ol, y0 - 0.012, y1 + 0.012, () => [fe - 0.42, fe - 0.02], 0.003, 0.003, true, 6, 2);
      patch(kit, 'grille||F', ol, y0, y1, () => [fe - 0.4, fe - 0.04], 0.008, 0.004, true, 6, 2);
      patch(kit, 'satin||F', ol, y0, y1, () => [fe - 0.2, fe - 0.17], 0.012, 0.006, true, 1, 2);
    }
    if (b === 'super' || k === 'sports' || k === 'gt' || k === 'rally' || k === 'muscle') patch(kit, 'gloss||F', ol, d.sill + 0.012, d.sill + 0.03, () => [0, ol.faceEnds(d.sill + 0.02)[0] + 0.05], 0.02, 0.02, true, 8, 1);
    // Fog lamps in the bumper corners: a gloss bezel, a reflector bowl and a clear lens.
    const fogs = (carlike && b !== 'super' && k !== 'classic' && k !== 'hotrod' && k !== 'microcar' && k !== 'lowrider' && k !== 'muscle') || b === 'pickup';
    if (fogs) {
      const fy = d.sill + (b === 'suv' || b === 'pickup' ? 0.2 : 0.15);
      const fe = ol.faceEnds(fy)[0];
      ol.at(Math.max(0.3, fe - 0.12), fy, 0, P, N);
      for (const sx of [1, -1]) {
        const ry = Math.atan2(N.x * sx, N.z);
        const ox = sx * P.x;
        sph('gloss', '', ox, P.y, P.z, 0.07, 0.05, 0.02, 0, ry);
        sph('reflector', '', ox + Math.sin(ry) * 0.006, P.y, P.z + Math.cos(ry) * 0.006, 0.048, 0.034, 0.016, 0, ry);
        sph('lens', '', ox + Math.sin(ry) * 0.01, P.y, P.z + Math.cos(ry) * 0.01, 0.05, 0.036, 0.016, 0, ry);
      }
    }
  }
  // Badge.
  if (b !== 'bus') {
    ol.at(0, (gY0 + gY1) / 2, 0.012, P, N);
    add('chrome', 'detail', new THREE.TorusGeometry(1, 0.22, 6, 20), xf(0, P.y, P.z, 0.035, 0.028, 0.03));
  }

  // Tail lamps.
  let tY1 = b === 'bus' ? d.sill + 0.75 : Math.min(tailTop - 0.035, d.belt - 0.03);
  const tH = b === 'bus' ? 0.45 : b === 'van' || truckCab || b === 'pickup' ? 0.3 : st.lamp === 'slim' ? 0.1 : 0.13;
  // A sloping deck: at the lamp height the outline must reach the real tail, not end on the
  // boot lid (the lamps would land on top of the deck and meet in the middle). Drop them until it does.
  if (st.lamp === 'slim') tY1 = Math.min(tY1, d.sill + (tailTop - d.sill) * 0.66);
  for (let i = 0; i < 14 && b !== 'bus' && !truckCab; i++) {
    const y = tY1 - tH / 2;
    ol.at(ol.length(y), y, 0, P, N);
    if (P.z < d.zMin + 0.1) break;
    tY1 -= 0.02;
  }
  const tY0 = tY1 - tH;
  const tMid = (tY0 + tY1) / 2;
  const [, tailStart] = ol.faceEnds(tMid);
  const tTot = ol.length(tMid);
  if (b === 'pickup' && d.bedFloor !== undefined) {
    // Tall lamps on the back of the bed walls.
    const z = d.zMin + 0.035;
    const y0 = d.bedFloor + 0.02;
    const y1 = d.belt - 0.04;
    for (const sx of [1, -1]) {
      const x = sx * (sectionX(d, z + 0.05, d.bedFloor - 0.04) - 0.03);
      box('redLens', '', x, (y0 + y1) / 2, z - 0.032, 0.05, y1 - y0, 0.012);
      box('brake', 'brake', x, y1 - 0.1, z - 0.04, 0.035, 0.12, 0.006);
      box('reverse', '', x, y0 + 0.08, z - 0.04, 0.035, 0.07, 0.006);
    }
  }
  if (!truckCab && b !== 'pickup') {
    const wrapT = b === 'van' || b === 'bus' ? 0.04 : 0.16;
    const innerT = b === 'van' || b === 'bus' ? 0.16 : st.lamp === 'slim' ? 0.3 : 0.36;
    const tShape = (v: number): [number, number] => [tailStart - wrapT - (st.lamp === 'wrap' ? 0.05 * v : 0), Math.min(tTot - 0.02, tailStart + Math.min(innerT, Math.max(0.1, (tTot - tailStart) * 0.55)))];
    patch(kit, 'redLens||B', ol, tY0, tY1, tShape, 0.004, 0.006, true, 12, 3);
    // LED brake lights: two light guides inside the lens.
    for (const f of b === 'bus' || b === 'van' ? [0.7] : [0.3, 0.72]) {
      const y = tY0 + tH * f;
      patch(kit, 'brake|brake|B', ol, y - 0.008, y + 0.008, (v) => [tShape(v)[0] + 0.03, tShape(v)[1] - 0.03], 0.009, 0.004, true, 12, 1);
    }
    // Reversing lamp and indicator.
    const ru = tShape(0)[1] - 0.06;
    patch(kit, 'reverse||B', ol, tY0 + 0.012, tY0 + tH * 0.42, () => [ru - 0.06, ru + 0.03], 0.008, 0.004, true, 3, 1);
    patch(kit, 'amber||B', ol, tY0 + tH * 0.52, tY1 - 0.012, () => [ru - 0.06, ru + 0.03], 0.008, 0.004, true, 3, 1);
    // A full-width light bar across the tail on modern cars.
    if (k === 'electric' || k === 'luxury' || k === 'gt' || k === 'supercar' || k === 'crossover' || k === 'muscle') {
      // The coupe's lamps sit in a gloss-black tail panel across the whole back.
      if (k === 'muscle') {
        // A deep tail-light panel: gloss black set back inside a body-coloured frame, a full-width
        // bar split into cells either side of a centre badge, reversing lamps below.
        const y = tMid;
        ol.at(tTot, y, 0, P, N);
        const zt = P.z;
        const hw = sectionX(d, d.zMin + 0.012, y) - 0.03;
        const ph = tH + 0.05;
        box('gloss', '', 0, y, zt - 0.004, hw * 2, ph, 0.012);
        // Frame: top brow and lower sill stand proud of the panel, side returns close it.
        box('paint', '', 0, y + ph / 2 + 0.012, zt - 0.02, hw * 2 + 0.04, 0.03, 0.07);
        box('paint', '', 0, y - ph / 2 - 0.012, zt - 0.015, hw * 2 + 0.03, 0.026, 0.06);
        for (const sx of [1, -1]) box('paint', '', sx * (hw + 0.008), y, zt - 0.015, 0.03, ph + 0.04, 0.06);
        const cells = 4;
        for (const sx of [1, -1]) for (let i = 0; i < cells; i++) {
          const x0 = 0.13 + (i * (hw - 0.16)) / cells;
          const cw = (hw - 0.16) / cells - 0.014;
          const cx = sx * (x0 + cw / 2);
          box('redLens', '', cx, y + 0.008, zt - 0.012, cw, 0.05, 0.008);
          box('brake', 'brake', cx, y + 0.008, zt - 0.017, cw - 0.02, 0.018, 0.004);
          box('reflector', '', cx, y - 0.026, zt - 0.012, cw, 0.008, 0.006);
        }
        box('chrome', '', 0, y + 0.006, zt - 0.014, 0.16, 0.035, 0.012);
        for (const sx of [1, -1]) box('reverse', '', sx * 0.32, y - 0.042, zt - 0.012, 0.16, 0.018, 0.006);
        // Ducktail lip on the boot lid.
        const zd = d.zMin + 0.16;
        const yd = section(d, zd).yTop;
        box('paint', '', 0, yd + 0.012, zd, sectionX(d, zd, yd - 0.03) * 2 - 0.12, 0.03, 0.2, -0.2);
      }
      const y = tY0 + tH * 0.72;
      if (k !== 'muscle') {
        patch(kit, 'redLens||B', ol, y - 0.012, y + 0.012, () => [tShape(0)[1] - 0.02, tTot], 0.005, 0.005, true, 12, 1);
        patch(kit, 'brake|brake|B', ol, y - 0.005, y + 0.005, () => [tShape(0)[1] - 0.02, tTot], 0.009, 0.004, true, 12, 1);
      }
    }
    // Retro-reflectors low on the bumper corners.
    if (b !== 'bus') {
      const yr = d.sill + 0.2;
      const [, ts] = ol.faceEnds(yr);
      patch(kit, 'redLens||B', ol, yr - 0.018, yr + 0.018, () => [ts - 0.12, ts - 0.02], 0.004, 0.004, true, 4, 1);
    }
    // Rear diffuser / bumper insert.
    const ry1 = d.sill + 0.16;
    patch(kit, (b === 'super' || k === 'sports' ? 'gloss' : 'plastic') + '||B', ol, d.sill + 0.02, ry1, () => [ol.faceEnds(ry1)[1] - 0.02, ol.length(ry1)], 0.003, 0.003, true, 6, 2);
    // Performance cars: vertical diffuser fins under the tail (what the chase camera sees most).
    if (b === 'super' || k === 'sports' || k === 'gt' || k === 'muscle') {
      const fy = d.sill + 0.06;
      ol.at(ol.length(fy), fy, 0, P, N);
      const span = sectionX(d, P.z + 0.15, fy) * 0.62;
      // Strakes hang from the bumper's underside; a dark panel joins them.
      const yb = Math.max(d.sill, section(d, P.z + 0.14).yBot);
      for (let i = 0; i < 5; i++) {
        const x = -span + (i * 2 * span) / 4;
        box('gloss', 'detail', x, yb - 0.025, P.z + 0.14, 0.014, 0.07, 0.24);
      }
      box('plastic', 'detail', 0, yb - 0.004, P.z + 0.17, span * 2 + 0.06, 0.012, 0.3);
    }
  }
  // Side repeaters on the front wings, door handles, sill strips.
  const handleY = d.belt - 0.09;
  for (let i = 0; i < st.doors.length - 1 && b !== 'bus'; i++) {
    const z = Math.max(st.doors[i + 1] + 0.14, st.doors[i + 1] + (st.doors[i] - st.doors[i + 1]) * 0.15);
    const x = sectionX(d, z, handleY);
    for (const sx of [1, -1]) box(grilleChrome ? 'chrome' : 'satin', 'detail', sx * (x + 0.004), handleY, z, 0.018, 0.025, 0.15);
  }
  if (carlike) {
    const z = d.axles[0] - d.ar - 0.1;
    const y = d.belt - 0.12;
    const x = sectionX(d, z, y);
    for (const sx of [1, -1]) sph('amber', 'detail', sx * (x + 0.002), y, z, 0.006, 0.012, 0.035);
  }
  if (k === 'lowrider' || k === 'classic') {
    // Chrome side spear.
    const y = d.sill + (d.belt - d.sill) * 0.55;
    const u0 = ol.faceEnds(y)[0] + 0.25;
    patch(kit, 'chrome||M', ol, y - 0.012, y + 0.012, () => [u0, ol.faceEnds(y)[1] - 0.2], 0.006, 0.006, true, 30, 1);
  }

  // Mirrors: body-coloured housing on a black arm, mirror glass facing back (lorries: lorryCabHD).
  if (b !== 'bus' && !truckCab) {
    const mz = d.zfb - (truckCab ? 0.05 : 0.16);
    const my = d.belt + (truckCab || b === 'van' ? 0.25 : 0.07);
    const mx = sectionX(d, Math.min(mz, d.zMax - 0.05), d.belt - 0.02);
    const tall = truckCab || b === 'van';
    const mw = tall ? 0.2 : 0.17;
    const mh = tall ? 0.3 : 0.1;
    for (const sx of [1, -1]) {
      box('satin', '', sx * (mx + 0.04), my - mh * 0.3, mz, 0.09, 0.03, 0.06);
      const cx = sx * (mx + 0.06 + mw / 2);
      box(tall ? 'plastic' : 'paint', '', cx, my, mz - 0.01, mw, mh, 0.075, 0, sx * -0.12);
      box('mirror', '', cx - sx * 0.003, my, mz - 0.05, mw - 0.025, mh - 0.025, 0.008, 0, sx * -0.12);
    }
  }
  // Wipers, resting on the base of the windscreen.
  if (b !== 'bus' && !d.open) {
    const wz = d.zfb - 0.06;
    const wy = glassTop(d, wz) + 0.012;
    for (const [x0, len] of [[-W * 0.05, W * 0.42], [W * 0.3, W * 0.36]]) box('satin', 'detail', x0 - len / 2 + 0.1, wy, wz, len, 0.014, 0.02, 0, 0, 0.06);
  }
  // Shark-fin aerial.
  if (carlike && !d.open) {
    const fz = d.zrt + 0.18;
    const fy = glassTop(d, fz);
    const fin = new THREE.Shape();
    fin.moveTo(0, 0);
    fin.lineTo(0.17, 0);
    fin.quadraticCurveTo(0.03, 0.02, 0.0, 0.065);
    fin.lineTo(-0.01, 0.06);
    fin.closePath();
    const fg = new THREE.ExtrudeGeometry(fin, { depth: 0.04, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 6 });
    fg.translate(0, 0, -0.02);
    add('gloss', 'detail', fg, xf(0, fy - 0.005, fz, 1, 1, 1, 0, -Math.PI / 2));
  }
  // Exhaust tips.
  if (k !== 'electric' && !truckCab && b !== 'bus') {
    const twin = k === 'sports' || k === 'muscle' || k === 'supercar' || k === 'gt' || k === 'luxury' || k === 'interceptor';
    // Tucked up under the rear bumper, the tips just showing past its lower edge.
    const ey = Math.max(d.sill + 0.04, section(d, zR + 0.16).yBot - 0.045);
    for (const ex of k === 'muscle' ? [-W * 0.33, -W * 0.27, W * 0.27, W * 0.33] : twin ? [-W * 0.3, W * 0.3] : [-W * 0.3]) {
      const ez = zR + 0.14;
      cyl('chrome', '', ex, ey, ez, 0.038, 0.18, Math.PI / 2);
      cyl('under', '', ex, ey, ez - 0.002, 0.03, 0.182, Math.PI / 2);
    }
  }
  // Number plate positions (meshes are per vehicle, with their own codes).
  let plateF: THREE.Vector3 | null = null;
  let plateR: THREE.Vector3 | null = null;
  {
    const py = b === 'super' ? d.sill + 0.17 : d.sill + 0.25;
    ol.at(0, py, 0.008, P, N);
    plateF = P.clone();
    const ry = truckCab ? d.sill + 0.2 : b === 'bus' ? d.sill + 0.3 : Math.min(tY0 - 0.08, d.sill + (d.belt - d.sill) * 0.45);
    ol.at(ol.length(ry), ry, 0.008, P, N);
    plateR = truckCab ? null : P.clone();
    // Recessed plate mounts: a dark surround behind each plate.
    if (b !== 'bus') {
      box('under', '', plateF.x, plateF.y, plateF.z - 0.012, 0.58, 0.18, 0.016);
      if (plateR) {
        box('under', '', plateR.x, plateR.y, plateR.z + 0.012, 0.58, 0.18, 0.016);
        // Plate lamps.
        for (const sx of [-0.12, 0.12]) box('whiteLit', 'detail', sx, plateR.y + 0.1, plateR.z + 0.004, 0.04, 0.008, 0.012);
      }
    }
  }

  // ---- interior, seen through the glass.
  if (b !== 'bus' && b !== 'truck') {
    const s = st.seat;
    const dz = Math.min(d.zfb - 0.25, s.z + 0.75);
    const iw = sectionX(d, dz, d.belt) * 2 - 0.06;
    box('cabin', 'detail', 0, d.belt + 0.03, dz, iw, 0.16, 0.38, -0.15);
    box('cabin', 'detail', s.x, d.belt + 0.1, dz - 0.12, 0.34, 0.06, 0.14); // binnacle
    box('cabin', 'detail', 0, d.belt - 0.1, s.z + 0.25, 0.22, 0.2, 0.5); // console
    const wheel = new THREE.TorusGeometry(0.165, 0.02, 8, 28);
    add('rubber', 'detail', wheel, xf(s.x, d.belt + 0.08, dz - 0.3, 1, 1, 1, -0.4));
    box('cabin', 'detail', s.x, d.belt + 0.04, dz - 0.25, 0.05, 0.05, 0.25, -0.4);
    // Wheel spokes and hub.
    for (const a of [0, Math.PI, -Math.PI / 2]) box('rubber', 'detail', s.x + Math.cos(a) * 0.08, d.belt + 0.08 + Math.sin(a) * 0.08 * Math.cos(0.4), dz - 0.3 - Math.sin(a) * 0.08 * Math.sin(0.4), 0.16, 0.025, 0.02, -0.4, 0, a);
    // Instruments: two dials in the binnacle, a centre screen.
    for (const gx of [-0.075, 0.075]) cyl('gauge', 'detail', s.x + gx, d.belt + 0.1, dz - 0.19, 0.05, 0.006, Math.PI / 2 - 0.25);
    box('screen', 'detail', 0, d.belt + 0.13, dz - 0.07, 0.2, 0.12, 0.012, -0.25);
    // Rear-view mirror on the windscreen.
    if (!d.open) {
      const mz = d.zft - 0.12;
      const my = glassTop(d, mz) - 0.09;
      box('cabin', 'detail', 0, my, mz, 0.25, 0.065, 0.03);
      box('mirror', 'detail', 0, my, mz - 0.016, 0.23, 0.05, 0.004);
      box('cabin', 'detail', 0, my + 0.05, mz + 0.02, 0.025, 0.06, 0.025);
      anchors.mirror = new THREE.Vector3(0, my - 0.04, mz - 0.01);
    }
    anchors.dash = new THREE.Vector3(0, d.belt + 0.115, dz + 0.1);
    anchors.cup = new THREE.Vector3(0.06, d.belt - 0.0, s.z + 0.42);
    const seatMat = k === 'luxury' || k === 'limo' || k === 'classic' ? 'leather' : 'seat';
    // Headrests stay well under the headliner (they must never show above the roofline).
    const under = (z: number, x: number, top: number) => Math.min(top, glassTop(d, z) - 0.1 - Math.max(0, Math.abs(x) - sectionX(d, z, d.belt) * 0.55) * 0.5);
    for (const sx of [s.x, -s.x]) {
      box(seatMat, 'detail', sx, s.y + 0.08, s.z + 0.05, 0.46, 0.14, 0.5);
      const backTop = under(s.z - 0.25, sx, s.y + 0.71);
      box(seatMat, 'detail', sx, backTop - 0.31, s.z - 0.22, 0.48, 0.62, 0.13, -0.18);
      const hTop = under(s.z - 0.3, sx, s.y + 0.64 * s.scale + 0.085);
      box(seatMat, 'detail', sx, Math.min(hTop - 0.085, backTop + 0.04), s.z - 0.3, 0.26, 0.17, 0.1, -0.18);
    }
    if (d.zrt < s.z - 0.75 && b !== 'van') {
      const rz = Math.max(d.zrb + 0.25, s.z - 0.95);
      anchors.rear = new THREE.Vector3(-W * 0.22, s.y + 0.2, rz + 0.22);
      const backTop = under(rz - 0.05, W * 0.3, s.y + 0.65);
      box(seatMat, 'detail', 0, backTop - 0.29, rz - 0.05, W * 0.74, 0.58, 0.14, -0.2);
      for (const sx of [-0.35, 0, 0.35]) {
        const hTop = under(rz - 0.1, sx * W, s.y + 0.6 * s.scale + 0.075);
        box(seatMat, 'detail', sx * W, Math.min(hTop - 0.075, backTop + 0.03), rz - 0.1, 0.24, 0.15, 0.09, -0.2);
      }
    }
  }

  // ---- kind-specific dressing.
  const xr = (z: number, y: number) => sectionX(d, z, y);
  const roofY = (z: number) => glassTop(d, z);
  const sirensR: [number, number, number, number, number, number][] = [];
  const sirensB: [number, number, number, number, number, number][] = [];
  const lightbar = (z: number, w: number) => {
    // A slim low-profile LED bar on two feet: dark base, clear lens, LED modules inside.
    const y = roofY(z);
    for (const sx of [-1, 1]) box('satin', '', sx * w * 0.38, y + 0.012, z, 0.05, 0.025, 0.12);
    box('satin', '', 0, y + 0.032, z, w, 0.022, 0.24);
    box('lens', '', 0, y + 0.07, z, w + 0.01, 0.06, 0.25);
    const n = 6;
    for (let i = 0; i < n; i++) {
      const x = w / 2 - 0.07 - (i * (w / 2 - 0.12)) / (n - 1);
      for (const zz of [z + 0.075, z - 0.075]) {
        sirensR.push([x, y + 0.068, zz, 0.07, 0.035, 0.04]);
        sirensB.push([-x, y + 0.068, zz, 0.07, 0.035, 0.04]);
      }
    }
  };
  const pushBar = (wide: number) => {
    // A low bumper guard: two slim uprights and one rubber-faced bar under the grille (not a cage).
    const y0 = d.sill + 0.1;
    const y1 = Math.min(lampY1 - 0.06, d.sill + 0.42);
    ol.at(0, (y0 + y1) / 2, 0.07, P, N);
    const z = P.z;
    for (const x of [-wide * 0.2, wide * 0.2]) box('plastic', '', x, (y0 + y1) / 2, z - 0.02, 0.045, y1 - y0, 0.07);
    box('plastic', '', 0, y1 - 0.04, z, wide * 0.5, 0.05, 0.05);
    box('rubber', '', 0, y1 - 0.04, z + 0.028, wide * 0.46, 0.035, 0.012);
  };
  const rails = (h: number) => {
    const z0 = d.zrt + 0.05;
    const z1 = d.zft - 0.12;
    const zc = (z0 + z1) / 2;
    const y = roofY(zc);
    const x = sectionX(d, zc, d.belt) * (1 - d.tumble) - 0.12;
    for (const sx of [-1, 1]) {
      box('rack', '', sx * x, y + h, zc, 0.04, 0.03, z1 - z0);
      for (const z of [z0 + 0.06, z1 - 0.06]) box('rack', '', sx * x, y + h / 2, z, 0.05, h, 0.08);
    }
  };

  if (b === 'van' && k !== 'minivan') {
    // Panel van: roof gutters, the sliding-door track, split rear doors with hinges and handles.
    const gx = (z: number, y: number) => (sectionX(d, z, d.belt) - (d.glassInset ?? 0)) * (1 - (d.tumble * (y - d.belt)) / Math.max(0.1, d.roof - d.belt));
    const zg0 = d.zrb + 0.06;
    const zg1 = d.zft - 0.15;
    const zgc = (zg0 + zg1) / 2;
    const gy = d.roof - 0.07;
    for (const sx of [1, -1]) box('plastic', '', sx * (gx(zgc, gy) + 0.008), gy, zgc, 0.02, 0.018, zg1 - zg0);
    const ty = d.belt + (d.roof - d.belt) * 0.5;
    const tz0 = d.zrb + 0.15;
    const tz1 = st.doors[2] ?? d.zrb + 1.2;
    box('satin', '', -(gx((tz0 + tz1) / 2, ty) + 0.008), ty, (tz0 + tz1) / 2, 0.016, 0.03, tz1 - tz0);
    // Rear doors: centre split, hinges at the outer edges, a handle on the right-hand door.
    const zb = d.zrb - 0.004;
    box('under', '', 0, (d.belt + d.roof) / 2 - 0.02, zb, 0.008, d.roof - d.belt - 0.12, 0.01);
    ol.at(ol.length(d.belt - 0.2), d.belt - 0.2, 0, P, N);
    box('under', '', 0, (d.sill + d.belt) / 2 + 0.06, P.z - 0.004, 0.008, d.belt - d.sill - 0.18, 0.01);
    for (const sx of [1, -1]) for (const y of [d.belt - 0.2, d.belt + 0.25, d.roof - 0.3]) box('satin', 'detail', sx * (W / 2 - 0.06), y, (y > d.belt ? zb : P.z) - 0.01, 0.03, 0.08, 0.03);
    box('satin', 'detail', -0.12, d.belt + 0.05, zb - 0.012, 0.14, 0.03, 0.03);
  }
  if (k === 'cruiser') {
    lightbar((d.zft + d.zrt) / 2 + 0.1, W * 0.78);
    pushBar(W);
    // Spotlight on the driver's A-pillar.
    const z = d.zfb - 0.25;
    cyl('chrome', '', xr(z, d.belt) + 0.06, d.belt + 0.25, z, 0.05, 0.12, Math.PI / 2);
    // Grille lights.
    sirensR.push([gHalf * 0.5, (gY0 + gY1) / 2, ol.faceEnds((gY0 + gY1) / 2)[0] * 0 + section(d, zF - 0.01).hw * 0 + zF + 0.01, 0.12, 0.03, 0.02]);
    sirensB.push([-gHalf * 0.5, (gY0 + gY1) / 2, zF + 0.01, 0.12, 0.03, 0.02]);
  }
  if (k === 'swat') {
    lightbar(d.zft - 0.25, W * 0.7);
    pushBar(W);
    rails(0.08);
  }
  if (k === 'interceptor') {
    // Hidden lights: grille strips, a bar along the top of the windscreen and rear deck.
    sirensR.push([gHalf * 0.55, (gY0 + gY1) / 2, zF + 0.012, 0.16, 0.025, 0.02]);
    sirensB.push([-gHalf * 0.55, (gY0 + gY1) / 2, zF + 0.012, 0.16, 0.025, 0.02]);
    const zt = d.zft - 0.12;
    sirensR.push([0.25, roofY(zt) - 0.05, zt, 0.4, 0.035, 0.04]);
    sirensB.push([-0.25, roofY(zt) - 0.05, zt, 0.4, 0.035, 0.04]);
    const zb = d.zrt + 0.1;
    sirensR.push([0.25, roofY(zb) - 0.05, zb, 0.4, 0.035, 0.04]);
    sirensB.push([-0.25, roofY(zb) - 0.05, zb, 0.4, 0.035, 0.04]);
  }
  if (k === 'guard') {
    rails(0.1);
    const zc = (d.zft + d.zrt) / 2;
    const y = roofY(zc) + 0.12;
    for (let i = 0; i < 5; i++) box('rack', '', 0, y, d.zrt + 0.1 + (i * (d.zft - d.zrt - 0.3)) / 4, W * 0.74, 0.03, 0.03);
    sirensR.push([0.35, (gY0 + gY1) / 2, zF + 0.012, 0.18, 0.04, 0.02]);
    sirensB.push([-0.35, (gY0 + gY1) / 2, zF + 0.012, 0.18, 0.04, 0.02]);
    pushBar(W);
  }
  if (k === 'offroad') {
    rails(0.09);
    const zc = d.zft - 0.15;
    for (const x of [-0.45, -0.15, 0.15, 0.45]) {
      cyl('satin', '', x, roofY(zc) + 0.15, zc, 0.06, 0.07, Math.PI / 2);
      cyl('headlight', '', x, roofY(zc) + 0.15, zc + 0.036, 0.045, 0.005, Math.PI / 2);
    }
    pushBar(W * 0.95);
  }
  if (k === 'suv' || k === 'crossover' || k === 'wagon') rails(0.05);
  if (k === 'taxi') {
    const z = (d.zft + d.zrt) / 2;
    const y = roofY(z);
    box('satin', '', 0, y + 0.02, z, 0.62, 0.04, 0.26);
    box('taxiLit', '', 0, y + 0.13, z, 0.6, 0.18, 0.24);
  }
  if (k === 'muscle') {
    // A raised power bulge down the bonnet with a cowl lip and slatted heat extractors.
    const z = (d.zfb + zF) / 2 - 0.05;
    const y = section(d, z).yTop;
    const bl = (zF - d.zfb) * 0.75;
    box('paint', '', 0, y - 0.002, z, W * 0.38, 0.055, bl, -0.045);
    box('paint', '', 0, y + 0.03, z - bl / 2 + 0.06, W * 0.36, 0.03, 0.1, 0.25);
    for (const sx of [-1, 1]) {
      box('gloss', '', sx * W * 0.1, y + 0.026, z + 0.1, W * 0.1, 0.008, 0.2, -0.045);
      for (let i = 0; i < 4; i++) box('satin', 'detail', sx * W * 0.1, y + 0.031, z + 0.02 + i * 0.05, W * 0.095, 0.006, 0.012, -0.045);
      // Vents behind the front wheels in the bonnet sides.
      const vz = z - 0.15;
      box('gloss', '', sx * W * 0.31, section(d, vz).yTop - 0.01, vz, 0.12, 0.012, 0.18, 0, 0, sx * 0.2);
    }
    // Side scoops ahead of the rear wheels: a gloss intake under a sharp body-coloured lip.
    const ra = d.axles[d.axles.length - 1];
    const sy = d.sill + (d.belt - d.sill) * 0.55;
    for (const sx of [1, -1]) {
      for (let i = 0; i < 6; i++) {
        const zz = ra + d.ar + 0.06 + i * 0.05;
        const xx = sectionX(d, zz, sy);
        const h = 0.1 - i * 0.012;
        box('gloss', '', sx * (xx - 0.004), sy - 0.005, zz, 0.02, h, 0.052);
      }
      const zz = ra + d.ar + 0.18;
      box('paint', '', sx * (sectionX(d, zz, sy + 0.06) + 0.004), sy + 0.055, zz, 0.025, 0.02, 0.34, 0, sx * 0.04, sx * -0.4);
    }
  }
  if (k === 'hotrod') {
    const z = (d.zfb + zF) / 2;
    const y = section(d, z).yTop;
    box('chrome', '', 0, y + 0.12, z, 0.46, 0.22, 0.6);
    for (const x of [-0.12, 0.12]) for (const zz of [z - 0.15, z + 0.15]) cyl('chrome', '', x, y + 0.3, zz, 0.05, 0.14);
  }
  if (k === 'classic') {
    // Chrome bumpers and tail fins.
    for (const end of [1, -1]) {
      const y = d.sill + 0.17;
      ol.at(end > 0 ? 0 : ol.length(y), y, 0.04, P, N);
      box('chrome', '', 0, y, P.z, W * 0.98, 0.1, 0.1);
      for (const sx of [1, -1]) box('chrome', '', sx * W * 0.45, y, P.z - end * 0.12, 0.1, 0.1, 0.28);
    }
    for (const sx of [1, -1]) {
      const fin = new THREE.Shape();
      fin.moveTo(0, 0);
      fin.lineTo(0.95, 0);
      fin.lineTo(0.05, 0.16);
      fin.lineTo(-0.05, 0.1);
      fin.closePath();
      const g = new THREE.ExtrudeGeometry(fin, { depth: 0.04, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2 });
      add('paint', '', g, xf(sx * (xr(zR + 0.6, d.belt) - 0.04), d.belt - 0.02, zR + 0.04, 1, 1, 1, 0, -Math.PI / 2));
    }
  }
  if (k === 'rally') {
    const z = (d.zft + d.zrt) / 2;
    box('gloss', '', 0, roofY(z) + 0.04, z + 0.1, 0.36, 0.07, 0.4);
    for (const x of [-0.42, -0.15, 0.15, 0.42]) {
      const zz = zF - 0.25;
      const y = section(d, zz).yTop + 0.06;
      cyl('satin', '', x, y, zz, 0.07, 0.06, Math.PI / 2);
      cyl('headlight', '', x, y, zz + 0.031, 0.055, 0.004, Math.PI / 2);
    }
  }
  // Rear wing / lip spoiler.
  if (k === 'sports' || k === 'supercar' || k === 'gt' || k === 'rally' || k === 'interceptor') {
    const z = zR + 0.22;
    const y = section(d, z).yTop;
    if (k === 'interceptor' || k === 'gt') {
      box('gloss', '', 0, y + 0.02, z - 0.05, W * 0.8, 0.03, 0.12, 0.12);
    } else {
      const foil = new THREE.Shape();
      foil.moveTo(0, 0);
      foil.quadraticCurveTo(0.12, 0.045, 0.3, 0.01);
      foil.lineTo(0.3, -0.005);
      foil.quadraticCurveTo(0.12, 0.015, 0, -0.01);
      foil.closePath();
      const g = new THREE.ExtrudeGeometry(foil, { depth: W * 0.9, bevelEnabled: false, curveSegments: 8 });
      g.translate(-0.15, 0, -W * 0.45);
      const hy = k === 'rally' ? 0.2 : 0.16;
      add('gloss', '', g, xf(0, y + hy, z, 1, 1, 1, 0, Math.PI / 2, 0));
      for (const sx of [-1, 1]) box('gloss', '', sx * W * 0.3, y + hy / 2, z, 0.025, hy, 0.12);
    }
  }
  // Big plain-panel bodies: lorries, the bus.
  let extraFn: Template['extras'] = noExtras;
  if (truckCab) {
    const cabRear = d.zMin;
    const H = spec.height;
    const base = d.sill - 0.15;
    plateF = lorryCabHD(box, cyl, sph, add, ol, spec, d, roofY, plateF);
    const boxL = L - (L / 2 - cabRear) - 0.12;
    const bz = cabRear - 0.1 - boxL / 2;
    const bw = W;
    const by0 = base + 0.55;
    const by1 = base + H + 0.05;
    const cm = k === 'armored' ? 'armor' : k === 'garbage' ? 'paint' : 'cargo';
    const fire = k === 'firetruck';
    if (fire) fireEngineHD(add, sirensR, sirensB, spec, d, base, cabRear);
    else if (k === 'garbage') {
      box(cm, '', 0, (by0 + by1) / 2 - 0.1, bz + 0.3, bw, by1 - by0 - 0.2, boxL - 0.6);
      box('steel', '', 0, (by0 + by1) / 2 - 0.05, -L / 2 + 0.35, bw * 0.96, by1 - by0 - 0.1, 0.7);
      box('under', '', 0, by0 + 0.45, -L / 2 + 0.02, bw * 0.8, 0.5, 0.06);
    } else box(cm, '', 0, (by0 + by1) / 2, bz, bw, by1 - by0, boxL);
    // Ribs, rub rail, rear doors.
    const ribs = Math.floor(boxL / 0.6);
    if (k !== 'armored' && !fire) for (let i = 0; i <= ribs; i++) {
      const z = bz - boxL / 2 + 0.05 + (i * (boxL - 0.1)) / ribs;
      for (const sx of [-1, 1]) box('alu', '', sx * (bw / 2 + 0.008), (by0 + by1) / 2, z, 0.02, by1 - by0 - 0.04, 0.05);
    }
    if (!fire) for (const sx of [-1, 1]) box('alu', '', sx * (bw / 2 + 0.01), by0 + 0.06, bz, 0.03, 0.1, boxL);
    if (k !== 'garbage' && !fire) {
      const rz = bz - boxL / 2 - 0.01;
      box('alu', '', 0, (by0 + by1) / 2, rz, bw - 0.02, by1 - by0 - 0.04, 0.02);
      box('satin', '', 0, (by0 + by1) / 2, rz - 0.012, 0.015, by1 - by0 - 0.1, 0.01);
      for (const sx of [-0.15, 0.15]) box('chrome', '', sx, (by0 + by1) / 2, rz - 0.03, 0.03, by1 - by0 - 0.3, 0.03);
    }
    if (k === 'armored') {
      for (const sx of [-1, 1]) for (const z of [bz - 0.6, bz + 0.4]) box('under', '', sx * (bw / 2 + 0.005), by0 + 1.15, z, 0.02, 0.05, 0.18); // gun ports
      box('greenLit', '', 0, by1 + 0.03, bz, 0.25, 0.06, 0.12);
      // Plate seams, a slit window, the crew door on the kerb side, roof edge rails and a hatch.
      for (const sx of [-1, 1]) {
        const x = sx * (bw / 2 + 0.004);
        for (const y of [by0 + 0.45, by1 - 0.4]) box('under', '', x, y, bz, 0.008, 0.012, boxL - 0.1);
        for (let z = bz - boxL / 2 + 0.9; z < bz + boxL / 2 - 0.3; z += 0.9) box('under', '', x, (by0 + by1) / 2, z, 0.008, by1 - by0 - 0.1, 0.012);
        box('gloss', '', x + sx * 0.004, by1 - 0.65, bz + boxL / 2 - 0.55, 0.01, 0.12, 0.5);
        box('steel', '', sx * (bw / 2 - 0.04), by1 + 0.03, bz, 0.06, 0.06, boxL - 0.1);
      }
      const dz0 = bz + boxL / 2 - 0.25;
      for (const y of [by0 + 0.1, by1 - 0.2]) box('under', '', -(bw / 2 + 0.006), y, dz0 - 0.4, 0.008, 0.012, 0.8);
      for (const z of [dz0, dz0 - 0.8]) box('under', '', -(bw / 2 + 0.006), (by0 + by1) / 2 - 0.05, z, 0.008, by1 - by0 - 0.3, 0.012);
      box('chrome', '', -(bw / 2 + 0.02), (by0 + by1) / 2 - 0.1, dz0 - 0.7, 0.03, 0.18, 0.05);
      box('steel', '', 0, by1 + 0.04, bz - 0.5, 0.8, 0.06, 0.8);
      // The back doors' heavy hinges and lock bar.
      const rz = bz - boxL / 2 - 0.03;
      for (const sx of [-1, 1]) for (const y of [by0 + 0.4, by1 - 0.4]) box('steel', '', sx * (bw / 2 - 0.08), y, rz, 0.1, 0.16, 0.05);
      box('steel', '', 0, (by0 + by1) / 2, rz - 0.02, 0.5, 0.08, 0.05);
    }
    if (k === 'garbage') {
      // The rear loader: a hinged tailgate whose top slopes back, the hopper mouth, lift rams up its
      // sides, riding steps with grab rails, amber beacons on the corners.
      const tz = -L / 2 + 0.35;
      const ty = (by0 + by1) / 2 - 0.05;
      const th = by1 - by0 - 0.1;
      box('steel', '', 0, by1 - 0.12, tz - 0.15, bw * 0.94, 0.12, 0.5, -0.35);
      box('under', '', 0, by0 + 0.5, -L / 2 - 0.005, bw * 0.84, 0.62, 0.04);
      box('steel', '', 0, by0 + 0.2, -L / 2 - 0.02, bw * 0.9, 0.08, 0.06);
      for (const sx of [-1, 1]) {
        cyl('chrome', '', sx * (bw / 2 - 0.02), ty, tz + 0.2, 0.04, th * 0.8, -0.35);
        cyl('steel', '', sx * (bw / 2 - 0.02), ty - th * 0.25, tz + 0.05, 0.055, th * 0.4, -0.35);
        box('alu', '', sx * (bw / 2 - 0.3), base + 0.28, -L / 2 - 0.2, 0.5, 0.04, 0.32);
        cyl('chrome', '', sx * (bw / 2 - 0.1), ty, -L / 2 - 0.05, 0.018, th * 0.6);
        box('satin', '', sx * (bw / 2 - 0.12), by1 + 0.02, -L / 2 + 0.25, 0.16, 0.04, 0.16);
        cyl('amberLit', '', sx * (bw / 2 - 0.12), by1 + 0.1, -L / 2 + 0.25, 0.06, 0.12);
      }
    }
    // Chassis rails, fuel tank, side guards, mud flaps, rear lamps.
    for (const sx of [-0.45, 0.45]) box('under', '', sx, base + 0.4, bz, 0.12, 0.2, boxL);
    cyl('alu', '', W / 2 - 0.3, base + 0.42, cabRear - 0.6, 0.24, 0.9, Math.PI / 2);
    for (const sx of [-1, 1]) {
      box('steel', '', sx * (W / 2 - 0.05), base + 0.35, (cabRear + spec.wheelBase / -2 + 0.2 + d.ar) / 2 - 0.3, 0.04, 0.12, 1.6);
      box('rubber', '', sx * (W / 2 - 0.18), base + 0.3, -spec.wheelBase / 2 - 1.1 - 0.62, 0.36, 0.42, 0.015);
    }
    const tz = -L / 2 + 0.02;
    const lampY = fire ? base + 0.55 : by0 - 0.05;
    for (const sx of [-1, 1]) {
      if (fire) break; // (its own lamp stacks: fireEngineHD)
      box('redLens', '', sx * (W / 2 - 0.25), lampY, tz, 0.3, 0.12, 0.05);
      add('brake', 'brake', roundedUnit(0.24, 0.05, 0.02), xf(sx * (W / 2 - 0.25), lampY + 0.01, tz - 0.026, 0.24, 0.05, 0.02));
      box('amber', '', sx * (W / 2 - 0.45), lampY, tz, 0.1, 0.1, 0.05);
    }
    plateR = new THREE.Vector3(0, lampY - 0.1, tz - (fire ? 0.05 : 0.015));
    // Roof marker lamps on the cab, sun visor.
    const zc = d.zft - 0.05;
    for (const x of [-0.5, -0.25, 0, 0.25, 0.5]) sph('amberLit', '', x, roofY(zc) + 0.015, zc + 0.02, 0.035, 0.02, 0.025);
    box('gloss', '', 0, roofY(d.zft) - 0.02, d.zft + 0.12, W * 0.9, 0.025, 0.22, 0.15);
    // Fleet lettering.
    const word = k === 'armored' ? 'VAULTLINE SECURE' : k === 'garbage' ? 'CIVIC SANITATION' : k === 'boxtruck' ? 'MOVEMASTER' : fire ? 'BAYVIEW FIRE' : 'BOXER FREIGHT';
    const decal = textDecal(word, k === 'armored' ? '#11331f' : k === 'garbage' ? '#e8f5e9' : k === 'boxtruck' ? '#ea580c' : fire ? '#f7d046' : '#1e3a8a');
    const dw = fire ? 2.5 : Math.min(boxL * 0.85, 4.2);
    const dh = dw / 5;
    // Both sides in one mesh (one draw a car).
    const dy = fire ? base + H * 0.76 - 0.25 : (by0 + by1) / 2 + 0.15;
    const dzc = fire ? (cabRear - L / 2) / 2 - 0.1 : bz;
    const dx = fire ? W / 2 + 0.016 : bw / 2 + 0.022;
    const decalGeo = mergeGeometries([1, -1].map((sx) => new THREE.PlaneGeometry(dw, dh).rotateY((sx * Math.PI) / 2).translate(sx * dx, dy, dzc)), false)!;
    extraFn = (body) => {
      body.add(new THREE.Mesh(decalGeo, decal));
      return { sirenRed: [], sirenBlue: [] };
    };
  }
  if (b === 'bus') {
    // Destination sign, door glass, interior rows and grab poles, roof pod.
    const sz = d.zfb + 0.01;
    const sy = d.roof - 0.25;
    const sign = new THREE.MeshBasicMaterial({ map: signTexture('42  HARBOR LOOP'), toneMapped: false });
    sign.color.setScalar(2.2);
    extraFn = (body) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.75, 0.22), sign);
      m.position.set(0, sy, sz + 0.02);
      body.add(m);
      return { sirenRed: [], sirenBlue: [] };
    };
    const dz0 = d.zfb - 1.15;
    patch(kit, 'gloss||FR', ol, d.sill + 0.1, d.belt + 0.05, () => [ol.faceEnds(d.belt)[0] + 0.55, ol.faceEnds(d.belt)[0] + 1.6], 0.004, 0.004, false, 6, 3);
    void dz0;
    const rows = Math.floor((d.zfb - 2.2 - (d.zrb + 0.8)) / 0.85);
    for (let i = 0; i < rows; i++) {
      const z = d.zfb - 2.2 - i * 0.85;
      for (const sx of [-1, 1]) {
        box('busSeat', 'detail', sx * (W / 2 - 0.5), d.belt - 0.1, z, 0.8, 0.12, 0.42);
        box('busSeat', 'detail', sx * (W / 2 - 0.5), d.belt + 0.25, z - 0.2, 0.8, 0.6, 0.08, -0.12);
      }
      if (i % 2 === 0) cyl('pole', 'detail', 0.4, (d.belt + d.roof) / 2, z, 0.02, d.roof - d.belt);
    }
    box('floor', 'detail', 0, d.roof - 0.02, 0, W - 0.2, 0.02, L - 0.4);
    box('cargo', '', 0, d.roof + 0.12, -L * 0.15, W * 0.6, 0.24, 2.2);
    // Mirrors on long arms.
    for (const sx of [1, -1]) {
      box('satin', '', sx * (W / 2 + 0.15), d.roof - 0.35, d.zfb - 0.05, 0.3, 0.03, 0.03);
      box('satin', '', sx * (W / 2 + 0.3), d.roof - 0.6, d.zfb - 0.03, 0.06, 0.4, 0.12);
    }
  }
  if (b === 'pickup' && k === 'towtruck') {
    const z = -L * 0.3;
    box('yellow', '', 0, d.belt + 0.7, z, 0.18, 1.4, 0.18, 0.35);
    box('yellow', '', 0, d.belt + 1.25, z - 0.45, 0.14, 0.14, 1.0, -0.4);
    cyl('steel', '', 0, d.belt + 0.7, -L / 2 + 0.1, 0.012, 1.2);
    box('steel', '', 0, d.belt + 0.08, -L / 2 + 0.2, W * 0.6, 0.12, 0.35);
    const zc = (d.zft + d.zrt) / 2;
    box('satin', '', 0, roofY(zc) + 0.03, zc, W * 0.7, 0.05, 0.25);
    box('amberLit', '', 0, roofY(zc) + 0.09, zc, W * 0.66, 0.08, 0.2);
  }
  if (k === 'ambulance') ambulanceModuleHD(add, sirensR, sirensB, spec, d, st);
  if (k === 'icecream') {
    const y = d.roof;
    add('cone', '', new THREE.ConeGeometry(0.22, 0.55, 18), xf(0, y + 0.3, -0.2, 1, 1, 1, Math.PI));
    sph('scoop', '', 0, y + 0.62, -0.2, 0.26, 0.24, 0.26);
    // Serving hatch on the kerb side with an awning.
    const z0 = -0.9;
    const z1 = 0.4;
    patch(kit, 'gloss||MR', ol, d.belt + 0.1, d.belt + 0.75, () => [ol.faceEnds(d.belt + 0.4)[0] + (d.zMax - z1), ol.faceEnds(d.belt + 0.4)[0] + (d.zMax - z0)], 0.004, 0.004, false, 6, 2);
    box('scoop', '', -(W / 2 + 0.15), d.belt + 0.85, (z0 + z1) / 2, 0.35, 0.03, z1 - z0 + 0.1, 0, 0, -0.35);
  }
  void frontY;

  // Siren modules (merged per colour).
  for (const [list, keyS] of [[sirensR, 'sirenR'], [sirensB, 'sirenB']] as const) {
    for (const [x, y, z, w, h, l] of list) add(keyS, keyS, roundedUnit(w, h, l), xf(x, y, z, w, h, l), 'SI');
  }
  // Per-car extras: roof bars and an aftermarket spoiler where the shape allows.
  if (carlike && !d.open) {
    const z0 = d.zrt + 0.3;
    const z1 = d.zft - 0.3;
    anchors.roof = [z0, z1].map((z) => [z, roofY(z), sectionX(d, z, d.belt) * (1 - d.tumble) - 0.12] as [number, number, number]);
    if (b === 'hatch' || k === 'wagon') anchors.spoiler = [roofY(d.zrt) + 0.01, d.zrt - 0.06, sectionX(d, d.zrt, d.belt) * 2 * (1 - d.tumble) - 0.15, true];
    else {
      const zs = d.zMin + 0.12;
      const ys = section(d, zs).yTop;
      anchors.spoiler = [ys + 0.03, zs, sectionX(d, zs, ys - 0.02) * 2 - 0.2, false];
    }
  }
  // Third brake light at the top of the rear screen.
  if (carlike && !d.open && b !== 'super') add('brake', 'brake', roundedUnit(0.32, 0.022, 0.03), xf(0, roofY(d.zrt) - 0.03, d.zrt + 0.005, 0.32, 0.022, 0.03));
  // Mud flaps behind the rear wheels of work vehicles.
  if (b === 'pickup' || (b === 'van' && k !== 'minivan')) {
    const ra = d.axles[d.axles.length - 1];
    for (const sx of [1, -1]) box('rubber', '', sx * (W / 2 - 0.16), d.wheelR * 0.72, ra - d.ar - 0.04, 0.26, d.wheelR * 0.72, 0.012);
  }
  return { plateF, plateR, extras: extraFn, anchors };
}

type BoxFn = (m: string, role: string, x: number, y: number, z: number, w: number, h: number, l: number, rx?: number, ry?: number, rz?: number) => void;
type CylFn = (m: string, role: string, x: number, y: number, z: number, r: number, len: number, rx?: number, ry?: number, rz?: number) => void;
type SirenList = [number, number, number, number, number, number][];

/**
 * A builder's box / cylinder / add that file everything under four coarse regions (front or back half,
 * left or right) instead of the kit's nine: a lorry's equipment is a lot of small parts in many
 * materials, and every material x region is a mesh of its own until the near copy merges them.
 */
function coarse(addK: AddFn): { box: BoxFn; cyl: CylFn; add: AddFn } {
  const R = (x: number, z: number) => (z > 0 ? 'F' : 'B') + (x >= 0 ? 'L' : 'R');
  return {
    box: (m, role, x, y, z, w, h, l, rx = 0, ry = 0, rz = 0) => addK(m, role, roundedUnit(w, h, l), xf(x, y, z, w, h, l, rx, ry, rz), R(x, z)),
    cyl: (m, role, x, y, z, r, len, rx = 0, ry = 0, rz = 0) => addK(m, role, CYL16, xf(x, y, z, r, len, r, rx, ry, rz), R(x, z)),
    add: (m, role, geo, mx, region) => addK(m, role, geo, mx, region ?? R(mx.elements[12], mx.elements[14])),
  };
}

/**
 * The ambulance's patient module (Bayview Rescue, an original design): a rounded box, wider and taller
 * than the van cab it sits behind, with the rear wheel's opening cut out of it, the kerb-side entry door
 * (window, grab handle, step), equipment lockers on both sides, tinted windows, the back doors with
 * their windows, hinges and handles over a step, lamp stacks, grab rails, the roof's air-conditioning
 * pod, scene lights and the warning lights: a bar across the module's brow and flashers on every corner
 * (red one side, white the other). The livery's stripes and lettering run on across its sides (the
 * paint shader maps them by body position). Existing materials only.
 */
function ambulanceModuleHD(addK: AddFn, sirensR: SirenList, sirensB: SirenList, spec: VehicleSpec, d: Design, st: Style): void {
  const { box, cyl } = coarse(addK);
  const W = spec.width;
  const H = spec.height;
  const base = d.wheelR * 0.75;
  const Wm = W + 0.06;
  const xm = Wm / 2;
  const top = base + H + 0.03;
  const yb = d.sill + 0.06;
  const zm0 = (st.doors[1] ?? d.zft - 0.5) - 0.06;
  const zm1 = d.zMin - 0.04;
  const zmc = (zm0 + zm1) / 2;
  const ax = d.axles[d.axles.length - 1];
  const aF = ax + d.ar + 0.04;
  const aB = ax - d.ar - 0.04;
  const yA = d.wheelR + d.ar + 0.04;
  // ---- the shell.
  box('paint', '', 0, (yA + top) / 2, zmc, Wm, top - yA, zm0 - zm1);
  box('paint', '', 0, (yb + yA) / 2 + 0.01, (zm0 + aF) / 2, Wm, yA - yb + 0.02, zm0 - aF);
  box('paint', '', 0, (yb + yA) / 2 + 0.01, (aB + zm1) / 2, Wm, yA - yb + 0.02, aB - zm1);
  for (const sx of [1, -1]) {
    // The wheel opening: black trim round it, a dark wall inside.
    box('plastic', '', sx * (xm + 0.01), yA + 0.03, ax, 0.04, 0.07, aF - aB + 0.12);
    for (const z of [aF + 0.02, aB - 0.02]) box('plastic', '', sx * (xm + 0.01), (yb + yA) / 2 + 0.02, z, 0.04, yA - yb, 0.06);
    box('under', '', sx * (W / 2 - 0.42), (0.2 + yA) / 2, ax, 0.02, yA - 0.2, aF - aB);
    // Rub strip along the bottom, drip rail along the top.
    box('rubber', '', sx * (xm + 0.012), yb + 0.08, zmc, 0.025, 0.05, zm0 - zm1 - 0.1);
    box('satin', '', sx * (xm + 0.01), top - 0.1, zmc, 0.02, 0.025, zm0 - zm1 - 0.1);
  }
  // A panel outline (four thin dark strips) with a handle: lockers and the side door.
  const outline = (sx: number, z0: number, z1: number, y0: number, y1: number, handleY: number) => {
    const x = sx * (xm + 0.004);
    for (const y of [y0, y1]) box('under', '', x, y, (z0 + z1) / 2, 0.008, 0.012, z0 - z1);
    for (const z of [z0, z1]) box('under', '', x, (y0 + y1) / 2, z, 0.008, y1 - y0, 0.012);
    box('chrome', '', x + sx * 0.012, handleY, z1 + 0.12, 0.02, 0.05, 0.12);
  };
  const midY = base + H * 0.55;
  // Kerb side (-x, the right): the entry door just behind the cab, a locker over the wheel.
  {
    const z0 = zm0 - 0.12;
    const z1 = z0 - 0.82;
    outline(-1, z0, z1, yb + 0.06, top - 0.28, midY - 0.1);
    box('gloss', '', -(xm + 0.006), midY + 0.55, (z0 + z1) / 2, 0.01, 0.5, z0 - z1 - 0.24);
    cyl('chrome', '', -(xm + 0.05), midY - 0.05, z0 + 0.08, 0.016, 0.7);
    box('alu', '', -(xm - 0.12), yb - 0.06, (z0 + z1) / 2, 0.3, 0.035, z0 - z1 - 0.1);
    box('satin', '', -(xm - 0.02), yb - 0.01, (z0 + z1) / 2, 0.04, 0.1, z0 - z1 - 0.1);
    outline(-1, aF - 0.06, zm1 + 0.15, yA + 0.12, midY + 0.25, midY);
  }
  // Driver's side (+x): a tall locker behind the cab, a window, a locker behind the wheel.
  {
    outline(1, zm0 - 0.12, zm0 - 0.82, yb + 0.06, top - 0.28, midY);
    box('gloss', '', xm + 0.006, midY + 0.55, (aF + aB) / 2 - 0.2, 0.01, 0.5, 0.9);
    outline(1, aB - 0.1, zm1 + 0.15, yb + 0.06, midY + 0.25, midY);
  }
  // ---- the front of the module (over the cab roof): the brow's light bar and its corner flashers.
  // (the module's top is the sim's body top, only a hand over the cab's roof: the bar sits on its brow)
  box('satin', '', 0, top + 0.03, zm0 - 0.12, Wm - 0.36, 0.06, 0.26);
  box('lens', '', 0, top + 0.1, zm0 - 0.12, Wm - 0.4, 0.09, 0.27);
  for (let i = 0; i < 4; i++) {
    const x = Wm / 2 - 0.34 - i * 0.2;
    for (const zz of [zm0 - 0.03, zm0 - 0.21]) {
      sirensR.push([x, top + 0.1, zz, 0.14, 0.07, 0.04]);
      sirensB.push([-x, top + 0.1, zz, 0.14, 0.07, 0.04]);
    }
  }
  for (const sx of [1, -1]) for (const z of [zm0 + 0.02, zm1 + 0.06]) {
    (sx > 0 ? sirensR : sirensB).push([sx * (xm - 0.04), top - 0.16, z, 0.12, 0.2, 0.12]);
  }
  for (const sx of [1, -1]) {
    (sx > 0 ? sirensR : sirensB).push([sx * (xm + 0.01), midY + 0.1, (zm0 + aF) / 2 + 0.25, 0.03, 0.12, 0.22]);
    // Scene lights high on the sides.
    for (const z of [zm0 - 0.35, zm1 + 0.5]) {
      box('satin', '', sx * (xm + 0.025), top - 0.35, z, 0.05, 0.14, 0.3);
      box('lens', '', sx * (xm + 0.052), top - 0.35, z, 0.008, 0.1, 0.26);
    }
  }
  // ---- roof: the air-conditioning pod and a vent.
  box('cargo', '', 0, top + 0.1, zm1 + 1.0, Wm * 0.55, 0.2, 0.9);
  box('grille', '', 0, top + 0.1, zm1 + 1.0 - 0.452, Wm * 0.5, 0.14, 0.01);
  box('satin', '', 0.5, top + 0.03, zm0 - 0.6, 0.35, 0.05, 0.35);
  // ---- the back: split doors with windows, hinges, handles; a step, lamp stacks, grab rails.
  const zr = zm1 - 0.004;
  const dy0 = yA + 0.02;
  const dy1 = top - 0.3;
  box('under', '', 0, (dy0 + dy1) / 2, zr, 0.012, dy1 - dy0, 0.008);
  for (const y of [dy0, dy1]) box('under', '', 0, y, zr, Wm - 0.6, 0.012, 0.008);
  for (const sx of [1, -1]) {
    box('under', '', sx * (Wm / 2 - 0.3), (dy0 + dy1) / 2, zr, 0.012, dy1 - dy0, 0.008);
    box('gloss', '', sx * (Wm / 4 - 0.07), dy1 - 0.45, zr - 0.004, Wm / 2 - 0.5, 0.55, 0.01);
    for (const y of [dy0 + 0.25, dy1 - 0.25]) box('satin', '', sx * (Wm / 2 - 0.32), y, zr - 0.012, 0.05, 0.1, 0.03);
    box('chrome', '', sx * 0.12, (dy0 + dy1) / 2 - 0.1, zr - 0.012, 0.025, 0.14, 0.03);
    // Lamp stack low on the corner: tail / brake, indicator, reversing lamp.
    const lx = sx * (xm - 0.14);
    box('satin', '', lx, yA - 0.05, zr - 0.006, 0.2, 0.62, 0.012);
    box('redLens', '', lx, yA + 0.1, zr - 0.02, 0.16, 0.16, 0.025);
    box('brake', 'brake', lx, yA + 0.1, zr - 0.034, 0.12, 0.12, 0.006);
    box('amber', '', lx, yA - 0.08, zr - 0.02, 0.16, 0.13, 0.025);
    box('reverse', '', lx, yA - 0.25, zr - 0.02, 0.16, 0.1, 0.025);
    // Grab rail up the corner.
    cyl('chrome', '', sx * (xm - 0.06), (dy0 + dy1) / 2, zr - 0.07, 0.018, dy1 - dy0 - 0.3);
    for (const y of [dy0 + 0.2, dy1 - 0.2]) box('satin', '', sx * (xm - 0.06), y, zr - 0.035, 0.03, 0.03, 0.07);
    // Rear-facing flashers half way up, a flood light over the doors.
    (sx > 0 ? sirensR : sirensB).push([sx * (xm - 0.14), midY + 0.2, zr - 0.01, 0.14, 0.12, 0.02]);
  }
  box('satin', '', 0, top - 0.17, zr - 0.02, 0.4, 0.1, 0.05);
  box('lens', '', 0, top - 0.17, zr - 0.046, 0.36, 0.07, 0.01);
  // The step: diamond plate on a dark bumper.
  box('gloss', '', 0, yb - 0.02, zr - 0.15, Wm - 0.2, 0.14, 0.3);
  box('alu', '', 0, yb + 0.06, zr - 0.15, Wm - 0.3, 0.025, 0.28);
}

/**
 * The fire engine's pumper body behind the crew cab (Bayview Fire, Engine 7, an original design): the
 * pump panel right behind the cab (gauges, valve pulls, two discharges each side and the big intake:
 * `firePump` in emergencyLook.ts is where the hoses leave it), roller-shutter lockers (alu, slatted,
 * drip rail, lift bar) ahead of and over the tandem's wheel opening, a painted upper band with the
 * lettering and scene lights, the cross-lay hose bed and the deck gun on top, the hose bed at the back
 * under the ladder rack (a two-section ladder with rungs, pike poles), and the back: lamp stacks,
 * grab rails, a centre locker, chevrons over the tailboard step. Flashers on the cab's light bar, in
 * the face, on the body's corners (red one side, white the other: the renderer flashes them). All of
 * it into the kit's per-material buckets: no new programs, and draws only for the materials it adds.
 */
function fireEngineHD(addK: AddFn, sirensR: SirenList, sirensB: SirenList, spec: VehicleSpec, d: Design, base: number, cabRear: number): void {
  const { box, cyl, add } = coarse(addK);
  const L = spec.length;
  const W = spec.width;
  const H = spec.height;
  const slab = (m: string, role: string, x: number, y: number, z: number, w: number, h: number, l: number, rz = 0) => add(m, role, PLAIN_BOX, xf(x, y, z, w, h, l, 0, 0, rz));
  const zb0 = cabRear - 0.06;
  const zb1 = -L / 2 + 0.05;
  const y0 = base + 0.3;
  const y1 = base + H * 0.76;
  const yArch = d.wheelR + d.ar + 0.06;
  const rearArch = -spec.wheelBase / 2 + 0.2 + d.ar + 0.06;
  const lockTop = y1 - 0.55;
  // ---- the body shell: full height ahead of the tandem's opening, above it over the wheels.
  box('paint', '', 0, (yArch + y1) / 2, (zb0 + zb1) / 2, W, y1 - yArch, zb0 - zb1);
  box('paint', '', 0, (y0 + yArch) / 2, (zb0 + rearArch) / 2, W, yArch - y0 + 0.02, zb0 - rearArch);
  box('under', '', 0, yArch - 0.02, (rearArch + zb1) / 2, W - 0.1, 0.04, rearArch - zb1);
  box('under', '', 0, (y0 + y1) / 2, cabRear - 0.03, W - 0.2, y1 - y0, 0.06);
  for (const sx of [1, -1]) {
    // Inside the wheel opening: a dark wall; a polished edge round the opening.
    box('under', '', sx * 0.5, (0.35 + yArch) / 2, (rearArch + zb1) / 2, 0.02, yArch - 0.35, rearArch - zb1);
    box('chrome', '', sx * (W / 2 + 0.006), yArch + 0.025, (rearArch + zb1) / 2, 0.02, 0.05, rearArch - zb1);
    box('chrome', '', sx * (W / 2 + 0.006), (y0 + yArch) / 2 + 0.01, rearArch - 0.02, 0.02, yArch - y0 + 0.02, 0.05);
  }
  for (const sx of [1, -1]) {
    const x = sx * (W / 2 + 0.006);
    // ---- pump panel: brushed panel under a lamp hood, gauges, valve pulls, discharges, the intake.
    const pz0 = zb0 - 0.04;
    const pz1 = zb0 - 0.94;
    const pzc = (pz0 + pz1) / 2;
    const plz = pz0 - pz1;
    const pY0 = y0 + 0.06;
    const pY1 = y1 - 0.06;
    box('satin', '', x, (pY0 + pY1) / 2, pzc, 0.02, pY1 - pY0 + 0.04, plz + 0.04);
    box('alu', '', x + sx * 0.008, (pY0 + pY1) / 2, pzc, 0.014, pY1 - pY0, plz);
    box('satin', '', x + sx * 0.07, pY1 - 0.03, pzc, 0.14, 0.05, plz - 0.02);
    slab('whiteLit', 'detail', x + sx * 0.1, pY1 - 0.06, pzc, 0.05, 0.01, plz - 0.1);
    for (const dz of [-0.2, 0.2]) {
      cyl('chrome', '', x + sx * 0.03, pY1 - 0.32, pzc + dz, 0.1, 0.04, 0, 0, Math.PI / 2);
      cyl('gauge', 'detail', x + sx * 0.052, pY1 - 0.32, pzc + dz, 0.084, 0.004, 0, 0, Math.PI / 2);
    }
    for (let i = 0; i < 4; i++) {
      const z = pzc - 0.3 + i * 0.2;
      cyl('chrome', '', x + sx * 0.022, pY1 - 0.58, z, 0.05, 0.03, 0, 0, Math.PI / 2);
      cyl('gauge', 'detail', x + sx * 0.038, pY1 - 0.58, z, 0.04, 0.004, 0, 0, Math.PI / 2);
    }
    slab('gloss', 'detail', x + sx * 0.018, pY1 - 0.7, pzc, 0.006, 0.035, plz - 0.12);
    for (let i = 0; i < 5; i++) {
      const z = pzc - 0.32 + i * 0.16;
      cyl('satin', '', x + sx * 0.06, pY1 - 0.82, z, 0.012, 0.1, 0, 0, Math.PI / 2);
      box(i % 2 ? 'yellow' : 'redLens', '', x + sx * 0.11, pY1 - 0.82, z, 0.025, 0.03, 0.09);
    }
    // Discharges either side of the intake (the hose lines come off these), the intake in the middle.
    const oy = FIRE_PUMP_Y;
    for (const [dz, cap] of [[-0.27, 'redLens'], [0.27, 'yellow']] as const) {
      cyl('chrome', '', x + sx * 0.07, oy, pzc + dz, 0.055, 0.14, 0, 0, Math.PI / 2);
      cyl(cap, '', x + sx * 0.15, oy, pzc + dz, 0.068, 0.035, 0, 0, Math.PI / 2);
      box('satin', '', x + sx * 0.16, oy, pzc + dz, 0.02, 0.15, 0.025);
    }
    cyl('chrome', '', x + sx * 0.06, oy, pzc, 0.12, 0.12, 0, 0, Math.PI / 2);
    cyl('chrome', '', x + sx * 0.13, oy, pzc, 0.14, 0.05, 0, 0, Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      box('satin', '', x + sx * 0.16, oy + Math.sin(a) * 0.11, pzc + Math.cos(a) * 0.11, 0.03, 0.04, 0.04);
    }
    // ---- roller-shutter lockers: [front z, back z, bottom y].
    const lockers: [number, number, number][] = [[pz1 - 0.06, rearArch + 0.05, y0 + 0.1], [rearArch - 0.05, zb1 + 0.1, yArch + 0.08]];
    for (const [za, zbb, ya] of lockers) {
      const n = Math.max(1, Math.round((za - zbb) / 0.8));
      const step = (za - zbb) / n;
      for (let kk = 0; kk < n; kk++) {
        const z0 = za - kk * step - 0.025;
        const z1 = za - (kk + 1) * step + 0.025;
        const zc = (z0 + z1) / 2;
        const lz = z0 - z1;
        box('satin', '', x, (ya + lockTop) / 2, zc, 0.02, lockTop - ya + 0.05, lz + 0.05);
        box('alu', '', x + sx * 0.006, (ya + lockTop) / 2, zc, 0.016, lockTop - ya, lz);
        for (let y = ya + 0.1; y < lockTop - 0.03; y += 0.07) slab('steel', 'detail', x + sx * 0.015, y, zc, 0.004, 0.01, lz - 0.02);
        box('satin', '', x + sx * 0.03, ya + 0.07, zc, 0.035, 0.04, lz * 0.82);
        box('chrome', '', x + sx * 0.03, lockTop + 0.02, zc, 0.05, 0.015, lz + 0.04);
      }
    }
    // Diamond-plate kick strip under the front lockers.
    box('alu', '', x + sx * 0.004, y0 + 0.04, (pz1 + rearArch) / 2, 0.012, 0.08, pz1 - rearArch);
    // ---- the upper band: polished rails, scene lights at both ends, a warning flasher at the front.
    box('chrome', '', x + sx * 0.006, lockTop + 0.045, (zb0 + zb1) / 2, 0.02, 0.035, zb0 - zb1);
    box('chrome', '', x + sx * 0.004, y1 - 0.015, (zb0 + zb1) / 2, 0.016, 0.03, zb0 - zb1);
    for (const z of [pz1 - 0.35, zb1 + 0.45]) {
      box('satin', '', x + sx * 0.03, y1 - 0.24, z, 0.06, 0.16, 0.36);
      box('lens', '', x + sx * 0.062, y1 - 0.24, z, 0.01, 0.12, 0.32);
    }
    (sx > 0 ? sirensR : sirensB).push([x + sx * 0.03, lockTop + 0.25, pz1 - 0.08, 0.05, 0.14, 0.2]);
    (sx > 0 ? sirensR : sirensB).push([x + sx * 0.03, y0 + 0.2, zb1 + 0.25, 0.05, 0.12, 0.18]);
  }
  // ---- top: diamond-plate deck, the cross-lay hose bed over the pump, the deck gun.
  box('alu', '', 0, y1 + 0.01, (zb0 + zb1) / 2, W - 0.06, 0.02, zb0 - zb1);
  {
    const z0 = zb0 - 0.08;
    const z1 = zb0 - 0.92;
    box('satin', '', 0, y1 + 0.03, (z0 + z1) / 2, W - 0.04, 0.04, z0 - z1);
    const loads = ['yellow', 'cargo', 'busSeat'];
    for (let i = 0; i < 3; i++) {
      const z = z0 - 0.14 - i * 0.28;
      box(loads[i], '', 0, y1 + 0.16, z, W - 0.08, 0.22, 0.24);
      box('satin', '', 0, y1 + 0.17, z - 0.14, W - 0.06, 0.26, 0.02);
    }
    box('satin', '', 0, y1 + 0.17, z0 + 0.01, W - 0.06, 0.26, 0.02);
    const gz = z1 - 0.45;
    cyl('satin', '', 0.45, y1 + 0.06, gz, 0.15, 0.08);
    cyl('chrome', '', 0.45, y1 + 0.3, gz, 0.065, 0.45);
    add('chrome', '', new THREE.TorusGeometry(0.12, 0.06, 8, 12, Math.PI / 2), xf(0.45, y1 + 0.52, gz + 0.12, 1, 1, 1, 0, Math.PI / 2));
    cyl('chrome', '', 0.45, y1 + 0.7, gz + 0.36, 0.055, 0.5, 0.95);
    add('chrome', '', new THREE.CylinderGeometry(0.035, 0.06, 0.22, 14), xf(0.45, y1 + 0.86, gz + 0.56, 1, 1, 1, 0.95));
  }
  // ---- hose bed at the back (under the ladders), its walls, folded hose loads.
  {
    const z0 = zb1 + 2.1;
    const z1 = zb1 + 0.04;
    const zc = (z0 + z1) / 2;
    for (const sx of [1, -1]) box('alu', '', sx * (W / 2 - 0.03), y1 + 0.17, zc, 0.04, 0.32, z0 - z1);
    box('alu', '', 0, y1 + 0.17, z0, W - 0.04, 0.32, 0.04);
    const loads = ['yellow', 'cargo', 'busSeat', 'yellow'];
    for (let i = 0; i < 4; i++) {
      const x = -W / 2 + 0.08 + (i + 0.5) * ((W - 0.16) / 4);
      box(loads[i], '', x, y1 + 0.14, zc, (W - 0.16) / 4 - 0.03, 0.24, z0 - z1 - 0.06);
      for (let j = 0; j < 3; j++) slab('under', 'detail', x, y1 + 0.06 + j * 0.08, z1 + 0.005, (W - 0.16) / 4 - 0.04, 0.006, 0.01);
    }
  }
  // ---- ladder rack: posts, a two-section extension ladder with rungs, pike poles beside it.
  {
    const ry = y1 + 0.5;
    const lz0 = zb0 - 1.25;
    const lz1 = -L / 2 - 0.3;
    const lx = -0.42;
    for (const z of [lz0 - 0.25, (lz0 + lz1) / 2, lz1 + 0.6]) {
      for (const sx of [-1, 1]) box('satin', '', lx + sx * 0.36, (y1 + ry) / 2, z, 0.05, ry - y1, 0.05);
      box('satin', '', lx, ry - 0.06, z, 0.8, 0.04, 0.06);
    }
    for (const [hw, yy, za, zz] of [[0.3, ry, lz0, lz1], [0.25, ry + 0.11, lz0 - 0.4, lz1 + 0.1]] as const) {
      for (const sx of [-1, 1]) box('alu', '', lx + sx * hw, yy, (za + zz) / 2, 0.035, 0.1, za - zz);
      for (let z = za - 0.15; z > zz + 0.05; z -= 0.3) cyl('alu', '', lx, yy, z, 0.016, hw * 2, 0, 0, Math.PI / 2);
    }
    for (const x of [0.4, 0.55]) {
      cyl('cargo', '', x, ry - 0.02, (lz0 + lz1) / 2, 0.02, lz0 - lz1 - 0.4, Math.PI / 2);
      cyl('steel', '', x, ry - 0.02, lz1 + 0.12, 0.024, 0.18, Math.PI / 2);
    }
  }
  // ---- the back: tailboard step, lamp stacks, grab rails, centre locker, chevrons, a rear light bar.
  const zr = zb1;
  box('alu', '', 0, base + 0.2, zr - 0.2, W - 0.12, 0.05, 0.4);
  box('chrome', '', 0, base + 0.2, zr - 0.4, W - 0.1, 0.07, 0.025);
  box('satin', '', 0, base + 0.08, zr - 0.18, W - 0.5, 0.2, 0.3);
  {
    const ya = yArch + 0.1;
    const zc = zr - 0.006;
    box('satin', '', 0, (ya + lockTop) / 2, zc, 1.16, lockTop - ya + 0.05, 0.02);
    box('alu', '', 0, (ya + lockTop) / 2, zc - 0.006, 1.1, lockTop - ya, 0.016);
    for (let y = ya + 0.1; y < lockTop - 0.03; y += 0.07) slab('steel', 'detail', 0, y, zc - 0.015, 1.08, 0.01, 0.004);
    box('satin', '', 0, ya + 0.07, zc - 0.03, 0.9, 0.04, 0.035);
    for (let i = 0; i < 6; i++) {
      const xx = -0.75 + i * 0.3;
      slab('yellow', '', xx, (y0 + yArch) / 2 + 0.02, zr - 0.004, 0.09, 0.5, 0.006, xx < 0 ? -0.75 : 0.75);
    }
  }
  for (const sx of [1, -1]) {
    const x = sx * (W / 2 - 0.2);
    // Lamp stack: tail / brake, indicator, reversing lamp, each in its own housing.
    box('satin', '', x, (y0 + lockTop) / 2 + 0.05, zr - 0.012, 0.26, lockTop - y0 + 0.1, 0.02);
    box('redLens', '', x, lockTop - 0.12, zr - 0.03, 0.2, 0.2, 0.03);
    add('brake', 'brake', roundedUnit(0.16, 0.16, 0.02), xf(x, lockTop - 0.12, zr - 0.046, 0.16, 0.16, 0.02));
    box('amber', '', x, lockTop - 0.36, zr - 0.03, 0.2, 0.18, 0.03);
    box('reverse', '', x, lockTop - 0.58, zr - 0.03, 0.2, 0.14, 0.03);
    box('redLens', '', x, y0 + 0.1, zr - 0.03, 0.14, 0.06, 0.02);
    // Grab rail on stand-offs.
    const gx = sx * 0.72;
    cyl('chrome', '', gx, (y0 + lockTop) / 2 + 0.2, zr - 0.08, 0.02, lockTop - y0 - 0.2);
    for (const y of [y0 + 0.4, lockTop - 0.05]) box('satin', '', gx, y, zr - 0.04, 0.03, 0.03, 0.08);
  }
  cyl('chrome', '', 0, y1 - 0.15, zr - 0.08, 0.02, 1.2, 0, 0, Math.PI / 2);
  box('satin', '', 0, y1 + 0.03, zr + 0.06, W * 0.75, 0.05, 0.14);
  box('lens', '', 0, y1 + 0.08, zr + 0.06, W * 0.75, 0.06, 0.15);
  for (let i = 0; i < 4; i++) {
    const xx = W * 0.32 - i * W * 0.09;
    sirensR.push([xx, y1 + 0.08, zr - 0.01, 0.12, 0.04, 0.04]);
    sirensB.push([-xx, y1 + 0.08, zr - 0.01, 0.12, 0.04, 0.04]);
  }
  sirensR.push([W / 2 - 0.1, y1 + 0.12, zr + 0.08, 0.16, 0.18, 0.16]);
  sirensB.push([-(W / 2 - 0.1), y1 + 0.12, zr + 0.08, 0.16, 0.18, 0.16]);
  // ---- the cab: a full-width light bar, flashers in the face and on the front corners.
  {
    // A full-width light bar on the cab's brow: taller than a patrol car's, on two feet, a clear lens
    // over a row of modules facing forward and out, a pair of flood lamps on the ends.
    const z = d.zft - 0.36;
    const y = d.roof;
    const w = W * 0.9;
    for (const sx of [-1, 1]) box('satin', '', sx * w * 0.36, y + 0.03, z, 0.08, 0.06, 0.16);
    box('satin', '', 0, y + 0.075, z, w, 0.04, 0.3);
    box('lens', '', 0, y + 0.15, z, w + 0.01, 0.12, 0.31);
    box('satin', '', 0, y + 0.22, z, w - 0.02, 0.02, 0.29);
    for (let i = 0; i < 7; i++) {
      const x = w / 2 - 0.08 - (i * (w / 2 - 0.14)) / 6;
      for (const zz of [z + 0.1, z - 0.1]) {
        sirensR.push([x, y + 0.15, zz, 0.1, 0.09, 0.05]);
        sirensB.push([-x, y + 0.15, zz, 0.1, 0.09, 0.05]);
      }
    }
    for (const sx of [-1, 1]) {
      box('satin', '', sx * (w / 2 + 0.06), y + 0.15, z, 0.1, 0.12, 0.16);
      box('lens', '', sx * (w / 2 + 0.06), y + 0.15, z + 0.085, 0.08, 0.09, 0.01);
    }
  }
  const zF = L / 2 + 0.015;
  const gy = d.belt - 0.32;
  sirensR.push([0.82, gy, zF, 0.2, 0.08, 0.03]);
  sirensB.push([-0.82, gy, zF, 0.2, 0.08, 0.03]);
  sirensR.push([W / 2 - 0.04, d.sill + 0.5, L / 2 - 0.25, 0.04, 0.1, 0.22]);
  sirensB.push([-(W / 2 - 0.04), d.sill + 0.5, L / 2 - 0.25, 0.04, 0.1, 0.22]);
}

type SphFn = (m: string, role: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx?: number, ry?: number) => void;
type AddFn = (m: string, role: string, geo: THREE.BufferGeometry, mx: THREE.Matrix4, region?: string) => void;
/** A plain box (12 triangles) for the many small slats and treads where a rounded one would only add triangles. */
const PLAIN_BOX = new THREE.BoxGeometry(1, 1, 1);

/**
 * Cab dressing shared by every lorry (fire engine, box lorries, the armoured van, the refuse truck): a
 * heavy bumper with fog lamps and tow eyes, the entry steps ahead of (and on a crew cab behind) the
 * front wheel, grab handles, mirrors on tubular arms (a tall main glass and a wide-angle one under it),
 * a mud flap behind the front wheel and the roof's air horns. Returns where the front plate goes (on
 * the bumper). All of it into the kit's buckets (existing materials: no new programs or draws).
 */
function lorryCabHD(box: BoxFn, cyl: CylFn, sph: SphFn, add: AddFn, ol: Outline, spec: VehicleSpec, d: Design, roofY: (z: number) => number, plateF: THREE.Vector3 | null): THREE.Vector3 | null {
  const k = spec.kind;
  const W = spec.width;
  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const fire = k === 'firetruck';
  const crew = d.pillars.length > 0;
  const fa = d.axles[0];
  // ---- bumper: a deep beam across the face, its top just under the headlamps.
  const by0 = d.sill - 0.12;
  const by1 = d.sill + 0.28;
  ol.at(0, (by0 + by1) / 2, 0, P, N);
  const bz = P.z + (fire ? 0.2 : 0.1);
  const bd = fire ? 0.5 : 0.3;
  const bm = fire ? 'chrome' : k === 'armored' || k === 'garbage' ? 'steel' : 'gloss';
  box(bm, '', 0, (by0 + by1) / 2, bz - bd / 2 + 0.03, W - 0.04, by1 - by0, bd);
  // A rubbing strip and the lower step lip.
  box('rubber', '', 0, by1 - 0.09, bz + 0.035, W - 0.3, 0.05, 0.02);
  box('plastic', '', 0, by0 + 0.03, bz - 0.02, W - 0.2, 0.06, bd * 0.7);
  for (const sx of [1, -1]) {
    // Fog lamp in a dark pocket, a tow eye nearer the middle.
    box('under', '', sx * (W / 2 - 0.32), by0 + 0.17, bz + 0.024, 0.3, 0.14, 0.02);
    sph('reflector', '', sx * (W / 2 - 0.32), by0 + 0.17, bz + 0.03, 0.1, 0.05, 0.015);
    sph('lens', '', sx * (W / 2 - 0.32), by0 + 0.17, bz + 0.036, 0.11, 0.055, 0.015);
    box('under', '', sx * 0.55, by0 + 0.12, bz + 0.024, 0.12, 0.1, 0.02);
    cyl('satin', '', sx * 0.55, by0 + 0.12, bz + 0.03, 0.035, 0.03, Math.PI / 2);
    // Corner indicator, wrapping round the bumper end.
    box('amber', '', sx * (W / 2 - 0.06), by1 - 0.06, bz - 0.02, 0.06, 0.06, 0.14);
  }
  if (fire) {
    // The extended front bumper: a hose well with a coiled pre-connect, twin air horns, the siren speaker.
    box('satin', '', 0, by1 + 0.005, bz - 0.24, W * 0.5, 0.012, 0.34);
    add('yellow', '', new THREE.TorusGeometry(0.13, 0.04, 8, 22), xf(-0.05, by1 + 0.05, bz - 0.24, 1, 1, 1, Math.PI / 2));
    add('yellow', '', new THREE.TorusGeometry(0.13, 0.04, 8, 22), xf(0.06, by1 + 0.1, bz - 0.22, 1, 1, 1, Math.PI / 2));
    for (const sx of [1, -1]) {
      add('chrome', '', new THREE.CylinderGeometry(0.07, 0.025, 0.42, 16, 1, true), xf(sx * 0.82, by1 + 0.08, bz - 0.12, 1, 1, 1, Math.PI / 2));
      cyl('chrome', '', sx * 0.82, by1 + 0.03, bz - 0.25, 0.02, 0.1);
    }
    box('satin', '', -0.5, by1 + 0.11, bz - 0.12, 0.24, 0.2, 0.12);
    box('grille', '', -0.5, by1 + 0.11, bz - 0.055, 0.2, 0.16, 0.01);
  }
  const plate = plateF ? new THREE.Vector3(0, (by0 + by1) / 2 + 0.01, bz + 0.035) : null;
  if (plate) box('under', '', 0, plate.y, bz + 0.026, 0.58, 0.18, 0.016);
  // ---- entry steps: two treads under each door, ahead of the front wheel (and behind it on a crew cab).
  const stepRuns: [number, number][] = [[Math.min(d.zMax - 0.25, fa + d.ar + 0.7), fa + d.ar + 0.08]];
  if (crew) stepRuns.push([fa - d.ar - 0.08, Math.max(d.zMin + 0.08, fa - d.ar - 0.75)]);
  for (const [z0, z1] of stepRuns) {
    if (z0 - z1 < 0.25) continue;
    const zc = (z0 + z1) / 2;
    const lz = z0 - z1;
    const x = sectionX(d, zc, d.sill + 0.2);
    for (const sx of [1, -1]) {
      // A dark pocket in the cab corner with a tread in it, the lower tread hung under the sill.
      box('under', '', sx * (x - 0.03), d.sill + 0.24, zc, 0.06, 0.32, lz - 0.04);
      box('alu', '', sx * (x - 0.14), d.sill + 0.12, zc, 0.24, 0.035, lz - 0.08);
      box('satin', '', sx * (x - 0.02), d.sill - 0.08, zc, 0.04, 0.28, lz);
      box('alu', '', sx * (x - 0.1), d.sill - 0.2, zc, 0.24, 0.035, lz);
      // Grab handle beside the door.
      const gz = z1 + 0.05;
      const gx = sectionX(d, gz, d.belt - 0.2) + 0.04;
      cyl('chrome', '', sx * gx, d.belt - 0.15, gz, 0.016, 0.75);
      for (const y of [d.belt - 0.5, d.belt + 0.2]) box('satin', '', sx * (gx - 0.02), y, gz, 0.05, 0.03, 0.03);
    }
  }
  // Mud flap behind the front wheel.
  for (const sx of [1, -1]) box('rubber', '', sx * (W / 2 - 0.2), d.wheelR * 0.75, fa - d.ar - 0.02, 0.34, d.wheelR * 0.8, 0.012);
  // ---- mirrors: a tall main glass and a convex one under it, on two tubular arms off the A-pillar.
  {
    const mz = d.zfb - 0.06;
    const ya = d.belt + 0.12;
    const xa = sectionX(d, mz, d.belt) + 0.02;
    const reach = 0.3;
    for (const sx of [1, -1]) {
      for (const y of [ya, ya + 0.48]) box('satin', '', sx * (xa + reach / 2), y, mz, reach, 0.025, 0.025);
      const cx = sx * (xa + reach + 0.04);
      box('plastic', '', cx, ya + 0.3, mz - 0.02, 0.07, 0.56, 0.2, 0, sx * -0.18);
      box('mirror', '', cx - sx * 0.002, ya + 0.3, mz - 0.07, 0.05, 0.52, 0.004, 0, sx * -0.18);
      sph('plastic', '', cx, ya - 0.1, mz - 0.02, 0.07, 0.09, 0.05, 0, sx * -0.3);
      sph('mirror', '', cx, ya - 0.1, mz - 0.052, 0.058, 0.076, 0.02, 0, sx * -0.3);
      // Kerb mirror over the passenger door's top corner.
      if (sx < 0) {
        box('satin', '', sx * (xa + 0.05), d.roof - 0.12, d.zft + 0.05, 0.1, 0.025, 0.025);
        sph('plastic', '', sx * (xa + 0.08), d.roof - 0.22, d.zft + 0.08, 0.08, 0.07, 0.05, 0.6);
      }
    }
  }
  // ---- roof: air horns (the fire engine's are on the bumper), a cab-top beacon on the work lorries.
  if (!fire) {
    const z = d.zrt + 0.35;
    for (const [x, len] of [[0.35, 0.5], [0.55, 0.38]] as const) {
      add('chrome', '', new THREE.CylinderGeometry(0.05, 0.018, len, 14, 1, true), xf(x, roofY(z) + 0.07, z + len / 2 - 0.1, 1, 1, 1, Math.PI / 2));
    }
    box('satin', '', 0.45, roofY(z) + 0.03, z, 0.26, 0.04, 0.08);
    if (k === 'garbage') {
      box('satin', '', 0, roofY(z) + 0.02, z, 0.18, 0.04, 0.18);
      cyl('amberLit', '', 0, roofY(z) + 0.1, z, 0.07, 0.12);
    }
  }
  return plate;
}

const decalCache = new Map<string, THREE.MeshStandardMaterial>();
function textDecal(text: string, color: string): THREE.MeshStandardMaterial {
  const key = text + color;
  let m = decalCache.get(key);
  if (m) return m;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 205;
  const g = c.getContext('2d')!;
  fitText(g, text, 512, 104, 980, 130, color, '900');
  g.fillStyle = color;
  g.fillRect(40, 180, 944, 10);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  m = new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
  decalCache.set(key, m);
  return m;
}

// ------------------------------------------------------------------ instancing a body

let plateSerial = 0;
const plateGeos: THREE.BufferGeometry[] = [];
function plateGeo(i: number): THREE.BufferGeometry {
  if (!plateGeos[i]) {
    const g = new RoundedBoxGeometry(0.52, 0.12, 0.012, 2, 0.006);
    // Map the front face onto atlas cell i; the rest samples the white border.
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    const cx = (i % 4) / 4;
    const cy = 1 - (Math.floor(i / 4) + 1) / 4;
    for (let k = 0; k < uv.count; k++) {
      const front = n.getZ(k) > 0.9;
      uv.setXY(k, front ? cx + uv.getX(k) / 4 : cx + 0.01, front ? cy + uv.getY(k) / 4 : cy + 0.02);
    }
    plateGeos[i] = g;
  }
  return plateGeos[i];
}

const SHADOW_GEO = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
let shadowMat: THREE.MeshBasicMaterial | null = null;

export interface BodyHD {
  /** Moves a bullet-hole decal onto the real shell (the sim places holes on its box). */
  placeHole: NonNullable<import('./vehicleModel').VehicleModel['placeHole']>;
  paint: THREE.Mesh[];
  brake: THREE.Mesh[];
  sirenRed: THREE.Mesh[];
  sirenBlue: THREE.Mesh[];
  seat: { x: number; y: number; z: number; scale: number };
  axles: number[];
  rim: RimDesign;
  /** Brake dust on the wheels, 0..1. */
  rimDust: number;
  /** The front doors on their hinges (left = the driver's, right), cut from this body (doorRig.ts). */
  doors: (DoorRig | undefined)[];
}

// ------------------------------------------------------------------ doors

/** How far the door's window frame reaches past the side glass towards the roof (its black surround). */
const FRAME_MARGIN = 0.03;
/** Depth of the painted jambs round the opening. */
const JAMB = 0.11;

/** Where a front door is cut from the body: its side-view shape and the fields that bound it (doorCut.ts). */
interface DoorCutSpec {
  side: 1 | -1;
  shape: DoorShape;
  fields: Field[];
  hinge: THREE.Vector3;
  lean: number;
  /** Highest point of the window frame. */
  yTop: number;
}

/** A front door's region, from the body's shut lines (the same ones the paint shader draws). */
function doorCutSpec(st: Style, sx: 1 | -1): DoorCutSpec | null {
  const d = st.d;
  if (st.doors.length < 2) return null;
  const z0 = st.doors[0];
  const z1 = st.doors[1];
  if (z0 - z1 < 0.5) return null;
  const shape: DoorShape = { z0, z1, yb: st.info.doorBottom, belt: d.belt, arches: d.axles.map((a) => [a, d.wheelR, d.ar + DOOR_ARCH_GAP] as [number, number, number]) };
  // Top of the window frame along the door (a table: the glasshouse curve is costly to evaluate).
  const zA = z1 - 0.05;
  const n = Math.ceil((z0 - zA + 0.05) / 0.01) + 1;
  const top = new Float64Array(n);
  let yTop = d.belt;
  for (let i = 0; i < n; i++) {
    const z = Math.min(d.zfb - 0.001, Math.max(d.zrb + 0.001, zA + i * 0.01));
    top[i] = d.open ? d.belt + 0.07 : sideCut(d, z, FRAME_MARGIN)[0];
    yTop = Math.max(yTop, top[i]);
  }
  const topAt = (z: number) => {
    const f = Math.min(n - 1.001, Math.max(0, (z - zA) / 0.01));
    const i = Math.floor(f);
    return top[i] + (top[i + 1] - top[i]) * (f - i);
  };
  const hw = d.W / 2;
  const fields: Field[] = [
    (_x, _y, z) => z0 - z,
    (_x, _y, z) => z - z1,
    (_x, y) => y - shape.yb,
    (x) => sx * x - 0.3 * hw,
    (_x, y, z) => topAt(z) - y,
  ];
  for (const [az, ay, r] of shape.arches) fields.push((_x, y, z) => Math.hypot(z - az, y - ay) - r);
  if (d.dloLean > 0.2 && !d.open) {
    // A coupe's window leans forward at the back: the frame follows it, the C-pillar stays.
    const k = Math.sqrt(1 + d.dloLean * d.dloLean);
    fields.push((_x, y, z) => (y <= d.belt ? 1 : (z - (d.dloRear + (y - d.belt) * d.dloLean)) / k + FRAME_MARGIN));
  }
  // The hinge line: just inside the skin at the door's front edge, leaning in with the body side.
  const yLo = doorBottom(shape, z0);
  let xh = 0;
  for (let i = 0; i <= 6; i++) xh = Math.max(xh, sectionX(d, z0, yLo + ((d.belt - yLo) * i) / 6));
  const lean = Math.min(0.12, Math.max(0, Math.atan2(sectionX(d, z0, yLo) - sectionX(d, z0, d.belt), d.belt - yLo) * 0.5));
  return { side: sx, shape, fields, hinge: new THREE.Vector3(sx * (xh - 0.035), (yLo + d.belt) / 2, z0), lean, yTop };
}

/** Bodywork buckets a door can take triangles from (besides those on its own side). */
const DOOR_SHARED = new Set(['paint|lower|M', 'paint|gh|MC', 'liner||MC', 'gloss||MC', 'chrome||M']);

/**
 * Cut the front doors out of the kit's buckets: each bucket's triangles are reordered as
 * [left door | the rest | right door] (clipped along the doors' outlines), so one draw range shows
 * the body without either door. Returns the vertex counts per bucket that has a door in it.
 */
function carveDoors(kit: Kit, doors: (DoorCutSpec | null)[]): Map<string, [number, number, number]> {
  const out = new Map<string, [number, number, number]>();
  for (const [key, t] of kit.buckets) {
    const region = key.split('|')[2] ?? '';
    const parts: [Soup, Soup, Soup] = [emptySoup(), t, emptySoup()];
    for (let s = 0; s < 2; s++) {
      const dc = doors[s];
      if (!dc || !(region.endsWith(s ? 'R' : 'L') || DOOR_SHARED.has(key))) continue;
      const r = splitSoup(parts[1], dc.fields);
      parts[s * 2] = r.inside;
      parts[1] = r.outside;
    }
    const nL = soupCount(parts[0]);
    const nR = soupCount(parts[2]);
    if (!nL && !nR) continue;
    const all = parts[0];
    appendSoup(all, parts[1]);
    appendSoup(all, parts[2]);
    t.pos = all.pos;
    t.nrm = all.nrm;
    t.uv = all.uv;
    t.win = all.win;
    t.win2 = all.win2;
    out.set(key, [nL, soupCount(all) - nL - nR, nR]);
  }
  return out;
}

/** A door's own pieces and its opening (per kind and side): edges, inner card, jambs, the cabin behind. */
interface DoorKit {
  door: Part[];
  hole: Part[];
}

/** Quads between two polylines A and B (same length), facing `face(i)`, into `kit` under `key(i)`. */
function strip(kit: Kit, key: (i: number) => string, A: THREE.Vector3[], B: THREE.Vector3[], face: (i: number) => THREE.Vector3): void {
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  for (let i = 0; i + 1 < A.length; i++) {
    const n = face(i);
    const a = A[i], b = A[i + 1], c = B[i + 1], e = B[i];
    e1.subVectors(b, a);
    e2.subVectors(e, a);
    const k = key(i);
    if (e1.cross(e2).dot(n) >= 0) {
      kit.tri(k, a, b, c, n, n, n);
      kit.tri(k, a, c, e, n, n, n);
    } else {
      kit.tri(k, a, c, b, n, n, n);
      kit.tri(k, a, e, c, n, n, n);
    }
  }
}

/** Build the parts of a door the body doesn't have: its edges and inner card, the opening's jambs and cabin. */
function buildDoorKit(st: Style, dc: DoorCutSpec, L: number): DoorKit {
  const d = st.d;
  const s = dc.shape;
  const sx = dc.side;
  const outer = (z: number, y: number) => sectionX(d, z, Math.min(y, d.belt));
  const gwAt = (z: number) => sectionX(d, z, d.belt) - (d.glassInset ?? 0.002);
  // The door's thickness, skin to inner card: deep at the bottom, at the glass line at the top.
  const thick = (z: number, y: number) => {
    const tb = Math.max(0.03, outer(z, d.belt) - (gwAt(z) - 0.012));
    const t0 = Math.max(tb + 0.035, 0.1);
    const f = Math.min(1, Math.max(0, (y - s.yb) / Math.max(0.05, s.belt - s.yb)));
    return t0 + (tb - t0) * f;
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const dk = new Kit(L / 2, d.W / 2);
  const hk = new Kit(L / 2, d.W / 2);
  // The outline (rear edge down, along the bottom and the arcs, front edge up) and its inward normals.
  const ol = doorOutline(s);
  const inward: THREE.Vector3[] = [];
  for (let i = 0; i + 1 < ol.length; i++) {
    const tz = ol[i + 1][0] - ol[i][0];
    const ty = ol[i + 1][1] - ol[i][1];
    const l = Math.hypot(tz, ty) || 1;
    inward.push(V(0, tz / l, -ty / l));
  }
  const at = (f: (z: number, y: number) => number) => ol.map(([z, y]) => V(sx * f(z, y), y, z));
  const skin = at((z, y) => outer(z, y));
  const card = at((z, y) => outer(z, y) - thick(z, y));
  const jamb = at((z, y) => outer(z, y) - JAMB);
  const far = ol.map(([z, y]) => V(-sx * (outer(z, y) - 0.07), y, z));

  // ---- the door: shut faces round its edge (painted), the inner card, the waist seal, the trim.
  strip(dk, () => 'paint||D', skin, card, (i) => inward[i].clone().negate());
  const zs = doorStations(s, 0.03);
  const R = 10;
  const into = V(-sx, 0, 0);
  const grid: THREE.Vector3[][] = zs.map((z) => {
    const y0 = doorBottom(s, z);
    const row: THREE.Vector3[] = [];
    for (let j = 0; j <= R; j++) {
      const y = y0 + ((s.belt - y0) * j) / R;
      row.push(V(sx * (outer(z, y) - thick(z, y)), y, z));
    }
    return row;
  });
  const band = s.belt - Math.min(0.14, (s.belt - s.yb) * 0.3);
  for (let i = 0; i + 1 < grid.length; i++) {
    const A = grid[i];
    const B = grid[i + 1];
    // Moulded plastic below, a cloth band under the window.
    strip(dk, (j) => ((A[j].y + A[j + 1].y) / 2 > band ? 'liner||D' : 'plasticOld||D'), A, B, () => into);
  }
  // Waist seal: from the card's top edge up to the shell's inner edge, under the glass.
  {
    const A: THREE.Vector3[] = [];
    const B: THREE.Vector3[] = [];
    for (const z of zs) {
      const xc = outer(z, s.belt) - thick(z, s.belt);
      // Height of the shell where it comes in to the card's line (the shoulder curves in above the belt).
      let lo = s.belt;
      let hi = section(d, z).yTop;
      for (let k = 0; k < 20; k++) {
        const m = (lo + hi) / 2;
        if (sectionX(d, z, m) > xc) lo = m;
        else hi = m;
      }
      A.push(V(sx * xc, s.belt, z));
      B.push(V(sx * xc, lo + 0.004, z));
    }
    strip(dk, () => 'rubber||D', A, B, () => into);
  }
  // Trim on the card: armrest with a pull, the release handle, a speaker, a map pocket, window switches.
  const len = s.z0 - s.z1;
  const hgt = s.belt - s.yb;
  const cardX = (z: number, y: number) => outer(z, y) - thick(z, y);
  const fits = (z: number, y: number, rz: number, ry: number) => inDoor(s, z - rz, y - ry) && inDoor(s, z + rz, y - ry) && inDoor(s, z - rz, y + ry) && inDoor(s, z + rz, y + ry);
  const trim = (m: string, z: number, y: number, w: number, h: number, l: number, out: number, geo?: THREE.BufferGeometry, rz = 0) => {
    dk.add(m, '', geo ?? roundedUnit(w, h, l), xf(sx * (cardX(z, y) - out), y, z, w, h, l, 0, 0, rz), 'D');
  };
  const ya = s.belt - Math.min(0.22, hgt * 0.38);
  const za0 = s.z1 + Math.min(0.12, len * 0.1);
  const za1 = s.z0 - Math.min(0.32, len * 0.28);
  if (za1 - za0 > 0.2 && fits((za0 + za1) / 2, ya, (za1 - za0) / 2, 0.03)) {
    const zc = (za0 + za1) / 2;
    trim('plasticOld', zc, ya - 0.01, 0.1, 0.06, za1 - za0, 0.04);
    trim('liner', zc - 0.03, ya + 0.025, 0.08, 0.02, za1 - za0 - 0.1, 0.045);
    trim('satin', za1 - 0.12, ya + 0.08, 0.03, 0.03, 0.2, 0.045);
    trim('satin', za1 - 0.06, ya + 0.034, 0.05, 0.012, 0.1, 0.05);
  }
  {
    const zh = s.z0 - 0.2;
    const yh = s.belt - 0.08;
    if (fits(zh, yh, 0.07, 0.02)) {
      trim('satin', zh, yh, 0.03, 0.06, 0.17, 0.01);
      trim('chrome', zh, yh, 0.025, 0.025, 0.12, 0.02);
    }
  }
  const ysp = s.yb + Math.min(0.17, hgt * 0.3);
  const mid = (s.z0 + s.z1) / 2;
  for (const zsp of [s.z0 - 0.22, s.z1 + 0.25, mid]) {
    if (!fits(zsp, ysp, 0.09, 0.09)) continue;
    // A speaker in the lower card (a grille over a dark cone), a map pocket along from it.
    trim('satin', zsp, ysp, 0.17, 0.03, 0.17, 0.012, CYL16, Math.PI / 2);
    trim('satin', zsp, ysp, 0.14, 0.03, 0.14, 0.02, CYL16, Math.PI / 2);
    const front = zsp > mid;
    const zp0 = front ? s.z1 + 0.08 : zsp + 0.14;
    const zp1 = front ? zsp - 0.14 : s.z0 - 0.15;
    const lp = zp1 - zp0;
    if (lp > 0.2 && fits((zp0 + zp1) / 2, ysp - 0.02, lp / 2, 0.06)) trim('plasticOld', (zp0 + zp1) / 2, ysp - 0.02, 0.05, 0.12, lp, 0.025);
    break;
  }
  // Hinges at the front edge.
  const yf = doorBottom(s, s.z0);
  for (const f of [0.22, 0.72]) {
    const y = yf + (s.belt - yf) * f;
    dk.add('satin', '', roundedUnit(0.05, 0.07, 0.05), xf(sx * (outer(s.z0, y) - 0.05), y, s.z0 - 0.012, 0.05, 0.07, 0.05), 'D');
  }

  // ---- the opening: painted jambs, a scuff plate on the sill, the cabin behind (floor, walls, far door).
  strip(hk, () => 'paint||D', skin, jamb, (i) => inward[i]);
  strip(hk, (i) => (inward[i].y > 0.6 ? 'floor||D' : 'cabin||D'), jamb, far, (i) => inward[i]);
  {
    const A: THREE.Vector3[] = [];
    const B: THREE.Vector3[] = [];
    for (const [z, y] of ol) {
      if (Math.abs(y - s.yb) > 1e-6 || z < s.z1 + 0.01 || z > s.z0 - 0.01) continue;
      A.push(V(sx * (outer(z, y) - 0.012), y + 0.003, z));
      B.push(V(sx * (outer(z, y) - JAMB + 0.015), y + 0.003, z));
    }
    if (A.length > 1) strip(hk, () => 'steel||D', A, B, () => V(0, 1, 0));
  }
  {
    const back = V(sx, 0, 0);
    const fg = zs.map((z) => {
      const y0 = doorBottom(s, z);
      return [0, 1, 2, 3, 4].map((j) => {
        const y = y0 + ((s.belt - y0) * j) / 4;
        return V(-sx * (outer(z, y) - 0.07), y, z);
      });
    });
    for (let i = 0; i + 1 < fg.length; i++) {
      const A = fg[i];
      const B = fg[i + 1];
      strip(hk, () => 'plasticOld||D', A, B, () => back);
    }
  }
  return { door: bake(dk, L), hole: bake(hk, L) };
}

const doorRanges = new Map<string, THREE.BufferGeometry>();
/** `src` drawing only [start, start + count): the same buffers (no copy), a different draw range. */
function rangeGeo(src: THREE.BufferGeometry, start: number, count: number): THREE.BufferGeometry {
  if (start === 0 && count >= src.attributes.position.count) return src;
  const key = `${src.uuid}|${start}|${count}`;
  let g = doorRanges.get(key);
  if (g) return g;
  g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(src.attributes)) g.setAttribute(name, a);
  g.setDrawRange(start, count);
  g.boundingSphere = src.boundingSphere;
  g.boundingBox = src.boundingBox;
  doorRanges.set(key, g);
  return g;
}

/**
 * The inside face of `src`'s triangles [start, start + count): a copy with the winding and normals
 * turned round (the shell's glass is one-sided; an open door shows its window from inside).
 */
function backGeo(src: THREE.BufferGeometry, start: number, count: number): THREE.BufferGeometry {
  const key = `${src.uuid}|back|${start}|${count}`;
  let g = doorRanges.get(key);
  if (g) return g;
  g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(src.attributes)) {
    const k = a.itemSize;
    const arr = new Float32Array(count * k);
    for (let v = 0; v < count; v++) {
      // Swap each triangle's 2nd and 3rd corners.
      const r = v % 3;
      const from = start + v + (r === 1 ? 1 : r === 2 ? -1 : 0);
      for (let c = 0; c < k; c++) arr[v * k + c] = a.getComponent(from, c) * (name === 'normal' ? -1 : 1);
    }
    g.setAttribute(name, new THREE.BufferAttribute(arr, k));
  }
  g.computeBoundingSphere();
  doorRanges.set(key, g);
  return g;
}

/** Forget (and free) the draw-range views of a geometry that is going away. */
function dropRanges(uuid: string): void {
  for (const [k, g] of doorRanges) {
    if (!k.startsWith(uuid + '|')) continue;
    doorRanges.delete(k);
    g.dispose();
  }
}

/** Ultra: builds a front door from its kind's cut (once per car, the first time it opens). */
class DoorMakerHD implements DoorMaker {
  constructor(
    private readonly t: Template,
    private readonly s: number,
    private readonly paint: THREE.Material,
    /** Body meshes with a cut: the mesh, its part, its full geometry. */
    private readonly cuts: [THREE.Mesh, Part, THREE.BufferGeometry][],
    /** The lower body's paint mesh (dents and burns show on the door's edges too). */
    private readonly lower: THREE.Mesh | null,
  ) {}

  make(rig: DoorRig): void {
    const t = this.t;
    const dc = t.doors[this.s]!;
    let kit = t.doorKits[this.s];
    if (!kit) kit = t.doorKits[this.s] = buildDoorKit(t.st, dc, t.st.d.L);
    // The door's share of the body: the same buffers, its own draw range, the body mesh's material.
    for (const [mesh, p, full] of this.cuts) {
      const [nL, nRest, nR] = p.split!;
      const n = this.s ? nR : nL;
      if (!n) continue;
      const piece = new THREE.Mesh(rangeGeo(full, this.s ? nL + nRest : 0, n), mesh.material);
      const base = mesh.userData.base as { p: THREE.Vector3; s: THREE.Vector3 } | undefined;
      piece.position.copy(base?.p ?? p.pos);
      piece.scale.copy(base?.s ?? mesh.scale);
      piece.castShadow = mesh.castShadow;
      piece.receiveShadow = mesh.receiveShadow;
      rig.addPiece(piece, mesh);
      if (p.mat === 'glass') {
        const back = new THREE.Mesh(backGeo(full, this.s ? nL + nRest : 0, n), mesh.material);
        back.position.copy(piece.position);
        back.scale.copy(piece.scale);
        rig.addPiece(back, mesh);
      }
    }
    const mk = (p: Part) => {
      const m = new THREE.Mesh(p.geo, p.mat === 'paint' ? this.paint : material(p.mat));
      m.position.copy(p.pos);
      m.receiveShadow = true;
      return m;
    };
    const src = (p: Part) => (p.mat === 'paint' && this.lower ? this.lower : undefined);
    for (const p of kit.door) {
      const m = mk(p);
      m.castShadow = p.mat === 'paint' || p.mat === 'plasticOld';
      rig.addPiece(m, src(p));
    }
    for (const p of kit.hole) rig.addOpening(mk(p), src(p));
  }
}

/** Build the detailed body for `spec` into `body` (and its contact shadow into `root`). */
export function bodyHD(body: THREE.Group, root: THREE.Group, spec: VehicleSpec, color: number, wheelR: number): BodyHD {
  initMaterials();
  const t = template(spec, color, wheelR);
  const st = t.st;
  const look = lookFor(spec, st);
  const pm = paintMaterial(spec.kind, color, st.info, t.livery, finishFor(spec, color), look);
  const an = t.anchors;
  const paint: THREE.Mesh[] = [];
  const brake: THREE.Mesh[] = [];
  const sirenRed: THREE.Mesh[] = [];
  const sirenBlue: THREE.Mesh[] = [];
  const detail: THREE.Mesh[] = [];
  let lowerMesh: THREE.Mesh | null = null;
  const cuts: [THREE.Mesh, Part, THREE.BufferGeometry][] = [];
  for (const p of t.parts) {
    const m = new THREE.Mesh(p.mat === 'glass' ? glassFor(p.geo, look) : p.geo, p.mat === 'paint' ? pm : material(look.oldPlastic && p.mat === 'plastic' ? 'plasticOld' : p.mat));
    m.position.copy(p.pos);
    if (p.lower) {
      m.scale.z = spec.length;
      lowerMesh = m;
    }
    const big = p.mat === 'paint' || p.mat === 'cargo' || p.mat === 'armor' || p.mat === 'plastic' || p.mat === 'steel';
    m.castShadow = big || p.mat === 'gloss';
    m.receiveShadow = p.mat !== 'glass' && p.mat !== 'lens';
    if (p.mat === 'paint') paint.push(m);
    if (p.role === 'brake') brake.push(m);
    if (p.role === 'sirenR') sirenRed.push(m);
    if (p.role === 'sirenB') sirenBlue.push(m);
    if (p.role === 'detail') detail.push(m);
    if (p.split) cuts.push([m, p, m.geometry]);
    body.add(m);
  }
  // Plates.
  const pi = plateSerial++ % PLATE_COUNT;
  const plateM = std('plate', () => new THREE.MeshStandardMaterial({ map: plateAtlas(), roughness: 0.42, metalness: 0.1 }));
  for (const [pos, rear] of [[t.plateF, false], [t.plateR, true]] as const) {
    if (!pos) continue;
    const m = new THREE.Mesh(plateGeo(pi), plateM);
    // (one of a few dozen numbers: near copies merge it with the car's other extras, carNear.ts)
    m.userData.plate = true;
    m.position.copy(pos);
    if (rear) m.rotation.y = Math.PI;
    body.add(m);
  }
  // Per-car extras from shared geometry: roof bars, an aftermarket spoiler, cabin clutter.
  const piece = (mat: string, x: number, y: number, z: number, w: number, h: number, l: number, rx = 0, ry = 0, rz = 0, geo?: THREE.BufferGeometry) => {
    const m = new THREE.Mesh(geo ?? roundedUnit(w, h, l), material(mat));
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz, 'YXZ');
    m.scale.set(w, h, l);
    // Per-car: not part of the kind's merged far-detail copy (vehicleLod.ts), so every car of a kind
    // shares one copy whatever extras it has.
    m.userData.perCar = true;
    body.add(m);
    return m;
  };
  if (look.rack && an.roof) {
    for (const [z, y, hw] of an.roof) {
      piece('rack', 0, y + 0.075, z, hw * 2 + 0.06, 0.03, 0.05).castShadow = true;
      for (const sx of [1, -1]) piece('plastic', sx * hw, y + 0.035, z, 0.06, 0.07, 0.09);
    }
  }
  if (look.spoiler && an.spoiler) {
    const [y, z, w, roof] = an.spoiler;
    if (roof) piece('gloss', 0, y, z, w, 0.025, 0.2, 0.18).castShadow = true;
    else {
      piece('gloss', 0, y + 0.06, z, w, 0.022, 0.16, 0.1).castShadow = true;
      for (const sx of [1, -1]) piece('gloss', sx * w * 0.36, y + 0.025, z, 0.03, 0.07, 0.08);
    }
  }
  const clutter: THREE.Mesh[] = [];
  if (look.clutter & 1 && an.mirror) {
    const a = an.mirror;
    clutter.push(piece('freshener', a.x + 0.03, a.y - 0.06, a.z, 0.05, 0.07, 0.004, 0, 0.6, 0.05, freshenerGeo()));
  }
  if (look.clutter & 2 && an.dash) {
    const a = an.dash;
    clutter.push(piece('paper', a.x - 0.25, a.y, a.z, 0.2, 0.004, 0.14, 0, 0.3));
    clutter.push(piece('paper', a.x - 0.2, a.y + 0.004, a.z - 0.03, 0.18, 0.004, 0.12, 0, -0.2));
  }
  if (look.clutter & 4 && an.cup) {
    const a = an.cup;
    clutter.push(piece('cup', a.x, a.y + 0.06, a.z, 0.04, 0.12, 0.04, 0, 0, 0, CUP_GEO));
  }
  if (look.clutter & 8 && an.rear) {
    const a = an.rear;
    clutter.push(piece('bag', a.x, a.y, a.z, 0.36, 0.22, 0.26, 0.1, 0.4));
  }
  detail.push(...clutter);
  const ex = t.extras(body, root, color);
  sirenRed.push(...ex.sirenRed);
  sirenBlue.push(...ex.sirenBlue);
  // Contact shadow (in root so it stays on the ground as the body pitches and rolls).
  shadowMat ??= new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: contactShadow(), transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  const sh = new THREE.Mesh(SHADOW_GEO, shadowMat);
  sh.scale.set(spec.width + 0.35, 1, spec.length + 0.4);
  sh.position.y = 0.02;
  sh.renderOrder = -1;
  root.add(sh);
  // Far away, the cabin and small trim aren't worth drawing.
  if (lowerMesh && detail.length) {
    const wp = new THREE.Vector3();
    let near = true;
    lowerMesh.onBeforeRender = (_r, _s, cam) => {
      wp.setFromMatrixPosition(lowerMesh!.matrixWorld);
      const n = wp.distanceToSquared(cam.position) < 55 * 55;
      if (n !== near) {
        near = n;
        for (const m of detail) m.visible = n;
      }
    };
  }
  const placeHole: BodyHD['placeHole'] = (hole, h, targets) => {
    const d = st.d;
    // Map the sim's box height bands onto this shell: glass between belt and roof, body below; then
    // onto the drawn surface (carHoles.ts: nothing there, no hole).
    const H = spec.height;
    const f = h.glass ? Math.min(1, Math.max(0, (h.y / H - 0.62) / 0.25)) : Math.min(1, Math.max(0, (h.y / H - 0.25) / 0.3));
    const y = h.glass ? d.belt + 0.06 + f * (d.roof - d.belt - 0.14) : d.sill + 0.12 + f * (d.belt - d.sill - 0.2);
    return placeHoleOnSurface(body, targets, hole, h.side, h.x, y, h.z, spec.width, spec.length, Math.max(spec.height, d.roof + 0.1));
  };
  // The front doors: cut from this body (the shared geometry is already split, carveDoors), built
  // the first time one opens. Shut, the body draws exactly as before.
  const doors: (DoorRig | undefined)[] = [undefined, undefined];
  if (cuts.length) {
    const bodyCut = new BodyCut();
    for (const [m, p, full] of cuts) {
      const [nL, nRest, nR] = p.split!;
      m.userData.doorFull = full;
      bodyCut.meshes.push({ mesh: m, geo: [full, rangeGeo(full, nL, nRest + nR), rangeGeo(full, 0, nL + nRest), rangeGeo(full, nL, nRest)] });
    }
    for (let s = 0; s < 2; s++) {
      const dc = t.doors[s];
      if (!dc) continue;
      const sh = dc.shape;
      doors[s] = new DoorRig(body, bodyCut, dc.side, dc.hinge, dc.lean, { z0: sh.z0, z1: sh.z1, y0: sh.yb, y1: dc.yTop }, new DoorMakerHD(t, s, pm, cuts, lowerMesh));
    }
  }
  return { placeHole, paint, brake, sirenRed, sirenBlue, seat: { ...st.seat }, axles: t.axles, rim: look.rim, rimDust: look.rimDust, doors };
}

const glassGeos = new Map<string, THREE.BufferGeometry>();
const gcarAttrs = new Map<string, THREE.BufferAttribute>();
/** The kind's pane geometry with this car's (quantised) dirt and tint: attributes shared, not copied. */
function glassFor(geo: THREE.BufferGeometry, look: Look): THREE.BufferGeometry {
  const q = Math.round(look.glassDirt * 6);
  const key = `${geo.uuid}|${q}|${look.tint ? 1 : 0}`;
  let g = glassGeos.get(key);
  if (g) return g;
  g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(geo.attributes)) g.setAttribute(name, a);
  const n = geo.attributes.position.count;
  const ak = `${n}|${q}|${look.tint ? 1 : 0}`;
  let a = gcarAttrs.get(ak);
  if (!a) {
    const arr = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      arr[i * 2] = q / 6;
      arr[i * 2 + 1] = look.tint ? 1 : 0;
    }
    gcarAttrs.set(ak, (a = new THREE.BufferAttribute(arr, 2)));
  }
  g.setAttribute('gcar', a);
  g.boundingSphere = geo.boundingSphere;
  g.boundingBox = geo.boundingBox;
  glassGeos.set(key, g);
  return g;
}

const CUP_GEO = new THREE.CylinderGeometry(0.5, 0.4, 1, 12);
let freshGeo: THREE.BufferGeometry | null = null;
/** A little cardboard tree on a string. */
function freshenerGeo(): THREE.BufferGeometry {
  if (freshGeo) return freshGeo;
  const s = new THREE.Shape();
  s.moveTo(0, 0.5);
  for (const [x, y] of [[0.22, 0.2], [0.12, 0.2], [0.35, -0.15], [0.18, -0.15], [0.45, -0.45], [0.06, -0.45], [0.06, -0.5], [-0.06, -0.5], [-0.06, -0.45], [-0.45, -0.45], [-0.18, -0.15], [-0.35, -0.15], [-0.12, 0.2], [-0.22, 0.2]]) s.lineTo(x, y);
  s.closePath();
  freshGeo = new THREE.ShapeGeometry(s);
  return freshGeo;
}

// ---------------------------------------------------------------- wheels

/** Tyre cross-section (radius, axial) from the inner bead to the outer bead; v runs along it. */
const TYRE_PROFILE: [number, number][] = [
  [0.64, -0.44], [0.7, -0.49], [0.8, -0.5], [0.9, -0.48], [0.965, -0.42], [0.995, -0.32], [1.0, -0.16], [1.0, 0.16], [0.995, 0.32], [0.965, 0.42], [0.9, 0.48], [0.8, 0.5], [0.7, 0.49], [0.64, 0.44],
];
const TIRE_GEO = (() => {
  const g = new THREE.LatheGeometry(TYRE_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 56).rotateZ(Math.PI / 2);
  // Lathe v runs evenly by point index; remap to the bump map's bands (sidewall / tread).
  return g;
})();

/**
 * Coarser stand-ins for the wheel parts, used only by the merged far copy of a car (vehicleLod.ts:
 * from ~38 m, where a wheel is a few dozen pixels). The full rims are ~17k triangles each for the
 * pressed-steel and trim designs (curved holes at 32 segments): four of them were most of a far car.
 */
const farGeos = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
/** The coarse stand-in of a wheel geometry (same shape and size), if it has one. */
export function farGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry | undefined {
  return farGeos.get(g);
}
farGeos.set(TIRE_GEO, new THREE.LatheGeometry(TYRE_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 28).rotateZ(Math.PI / 2));
let tireMat: THREE.MeshStandardMaterial | null = null;
function tyreMaterial(): THREE.MeshStandardMaterial {
  tireMat ??= new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.82, bumpMap: tyreBumpMap(), bumpScale: 3 });
  return tireMat;
}
const DISC = new THREE.CylinderGeometry(1, 1, 1, 32).rotateZ(Math.PI / 2);
const BARREL = new THREE.CylinderGeometry(1, 1, 1, 32, 1, true).rotateZ(Math.PI / 2);
farGeos.set(DISC, new THREE.CylinderGeometry(1, 1, 1, 16).rotateZ(Math.PI / 2));
farGeos.set(BARREL, new THREE.CylinderGeometry(1, 1, 1, 16, 1, true).rotateZ(Math.PI / 2));
const RIM_DARK = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.6, metalness: 0.5, side: THREE.DoubleSide });
const BRAKE_DISC = new THREE.MeshStandardMaterial({ color: 0x6d6f73, roughness: 0.42, metalness: 0.85 });
const CALIPER = new THREE.MeshStandardMaterial({ color: 0xb3202a, roughness: 0.35, metalness: 0.3 });
const CALIPER_DARK = new THREE.MeshStandardMaterial({ color: 0x2a2b2e, roughness: 0.5, metalness: 0.4 });
const RIM_GUN = new THREE.MeshStandardMaterial({ color: 0x3b3e44, roughness: 0.32, metalness: 0.9 });
const RIM_STEEL = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.55, metalness: 0.5 });

const rimCache = new Map<string, THREE.BufferGeometry>();

/**
 * One merged rim face per design (unit wheel: radius 1, width 1, outer face towards +x). `coarse`: the
 * far copy's version (fewer curve and bevel segments; same outline).
 */
function rimGeometry(design: RimDesign, coarse = false): THREE.BufferGeometry {
  const ck = coarse ? design + '~' : design;
  let g = rimCache.get(ck);
  if (g) return g;
  const curve = (n: number) => (coarse ? Math.max(4, Math.round(n / 4)) : n);
  const bevelSegments = coarse ? 1 : 2;
  const parts: THREE.BufferGeometry[] = [];
  const put = (geo: THREE.BufferGeometry, m: THREE.Matrix4) => {
    const c = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(m);
    c.deleteAttribute('uv');
    if (!c.attributes.normal) c.computeVertexNormals();
    parts.push(c);
  };
  const R = 0.64; // rim radius (tyre bead)
  // Lip.
  put(new THREE.TorusGeometry(R - 0.01, 0.035, coarse ? 4 : 8, curve(48)), xf(0.34, 0, 0, 1, 1, 1, 0, Math.PI / 2));
  // Valve stem near the lip.
  put(new THREE.CylinderGeometry(1, 1, 1, 8).rotateZ(Math.PI / 2), xf(0.34, R - 0.08, 0.05, 0.09, 0.016, 0.016));
  put(new THREE.CylinderGeometry(1, 1, 1, 8).rotateZ(Math.PI / 2), xf(0.39, R - 0.08, 0.05, 0.03, 0.024, 0.024));
  const spoke = (a: number, w0: number, w1: number, thick: number, dish: number, r0 = 0.15, r1 = R - 0.02) => {
    // A tapered spoke from the hub out to the lip, set back (dished) towards the rim.
    const s = new THREE.Shape();
    s.moveTo(r0, -w0 / 2);
    s.lineTo(r1, -w1 / 2);
    s.lineTo(r1, w1 / 2);
    s.lineTo(r0, w0 / 2);
    s.closePath();
    const eg = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelSize: Math.min(w1, thick) * 0.3, bevelThickness: Math.min(w1, thick) * 0.3, bevelSegments });
    // Shape xy -> wheel (radial, tangential); extrusion -> x (axial).
    const pos = eg.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const r = pos.getX(i);
      const t = pos.getY(i);
      const ax = pos.getZ(i);
      const dd = dish * ((r - r0) / (r1 - r0));
      pos.setXYZ(i, 0.36 - thick + ax - dd, Math.cos(a) * r - Math.sin(a) * t, Math.sin(a) * r + Math.cos(a) * t);
    }
    eg.computeVertexNormals();
    put(eg, new THREE.Matrix4());
  };
  const hub = (r: number, lugs: number) => {
    put(DISC, xf(0.33, 0, 0, 0.08, r, r));
    put(new THREE.SphereGeometry(1, curve(16), coarse ? 3 : 8, 0, Math.PI * 2, 0, Math.PI / 2), xf(0.37, 0, 0, r * 0.55, r * 0.6, r * 0.6, 0, 0, -Math.PI / 2));
    for (let i = 0; i < lugs; i++) {
      const a = (i / lugs) * Math.PI * 2;
      put(new THREE.CylinderGeometry(1, 1, 1, 6).rotateZ(Math.PI / 2), xf(0.37, Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72, 0.05, 0.035, 0.035));
    }
  };
  switch (design) {
    case 'split5':
      for (let i = 0; i < 5; i++) for (const o of [-0.09, 0.09]) spoke((i / 5) * Math.PI * 2 + o, 0.08, 0.05, 0.07, 0.06);
      hub(0.2, 5);
      break;
    case 'multi':
      for (let i = 0; i < 10; i++) spoke((i / 10) * Math.PI * 2, 0.07, 0.045, 0.06, 0.1, 0.17);
      hub(0.2, 5);
      break;
    case 'six':
      for (let i = 0; i < 6; i++) spoke((i / 6) * Math.PI * 2, 0.16, 0.12, 0.08, 0.04);
      hub(0.22, 6);
      break;
    case 'aero': {
      // A flush aero disc with five slots.
      const s = new THREE.Shape();
      s.absarc(0, 0, R - 0.02, 0, Math.PI * 2, false);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const h = new THREE.Path();
        h.absarc(0, 0, 0.5, a, a + 0.6, false);
        h.absarc(0, 0, 0.3, a + 0.6, a, true);
        s.holes.push(h);
      }
      const eg = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments, curveSegments: curve(24) });
      put(eg, xf(0.3, 0, 0, 1, 1, 1, 0, Math.PI / 2));
      hub(0.16, 5);
      break;
    }
    case 'steel':
    case 'truck': {
      // Pressed steel disc with ventilation holes and a centre cap.
      const s = new THREE.Shape();
      s.absarc(0, 0, R - 0.02, 0, Math.PI * 2, false);
      const holes = design === 'truck' ? 10 : 8;
      for (let i = 0; i < holes; i++) {
        const a = (i / holes) * Math.PI * 2;
        const h = new THREE.Path();
        h.absellipse(Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0.07, 0.07, 0, Math.PI * 2, true, 0);
        s.holes.push(h);
      }
      const eg = new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments, curveSegments: curve(32) });
      put(eg, xf(design === 'truck' ? 0.1 : 0.27, 0, 0, 1, 1, 1, 0, Math.PI / 2));
      hub(design === 'truck' ? 0.3 : 0.22, design === 'truck' ? 10 : 5);
      break;
    }
    case 'cap': {
      // A plastic wheel trim over a steel wheel: a domed disc with ten slots and a centre badge.
      const s = new THREE.Shape();
      s.absarc(0, 0, R - 0.015, 0, Math.PI * 2, false);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const h = new THREE.Path();
        h.absarc(0, 0, 0.53, a - 0.17, a + 0.17, false);
        h.absarc(0, 0, 0.3, a + 0.12, a - 0.12, true);
        s.holes.push(h);
      }
      const eg = new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.03, bevelSegments, curveSegments: curve(32) });
      // Dome it: the centre sits further out than the rim.
      const pos = eg.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const r = Math.hypot(pos.getX(i), pos.getY(i));
        pos.setZ(i, pos.getZ(i) + 0.07 * (1 - (r / R) * (r / R)));
      }
      eg.computeVertexNormals();
      put(eg, xf(0.3, 0, 0, 1, 1, 1, 0, Math.PI / 2));
      put(DISC, xf(0.4, 0, 0, 0.02, 0.13, 0.13));
      break;
    }
    case 'wire':
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        const tilt = i % 2 ? 0.35 : -0.35;
        put(new THREE.CylinderGeometry(1, 1, 1, 4), xf(0.3 - (i % 2) * 0.06, Math.cos(a + tilt * 0.3) * 0.38, Math.sin(a + tilt * 0.3) * 0.38, 0.008, 0.48, 0.008, a - Math.PI / 2 + tilt, 0, 0));
      }
      put(new THREE.CylinderGeometry(1, 0.8, 1, curve(24)).rotateZ(-Math.PI / 2), xf(0.36, 0, 0, 0.12, 0.2, 0.2));
      put(new THREE.CylinderGeometry(1, 1, 1, 6).rotateZ(Math.PI / 2), xf(0.44, 0, 0, 0.06, 0.12, 0.12));
      break;
  }
  // Normalise attributes so they merge.
  for (const p of parts) for (const n of Object.keys(p.attributes)) if (n !== 'position' && n !== 'normal') p.deleteAttribute(n);
  g = mergeGeoms(parts);
  rimCache.set(ck, g);
  if (!coarse) farGeos.set(g, rimGeometry(design, true));
  return g;
}

function mergeGeoms(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const p of parts) n += p.attributes.position.count;
  const pos = new Float32Array(n * 3);
  const nrm = new Float32Array(n * 3);
  let o = 0;
  for (const p of parts) {
    pos.set(p.attributes.position.array as Float32Array, o * 3);
    nrm.set(p.attributes.normal.array as Float32Array, o * 3);
    o += p.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.computeBoundingSphere();
  return g;
}

const _w = new THREE.Matrix4();
/** Calipers hang off the hub carrier: keep them still while the wheel turns. */
function noSpin(this: THREE.Object3D): void {
  const w = this.parent;
  const g = w?.parent;
  if (!w || !g) return;
  _w.makeScale(w.scale.x, w.scale.y, w.scale.z).premultiply(g.matrixWorld).multiply(this.matrix);
  this.matrixWorld.copy(_w);
}

/**
 * A wheel in unit size (radius 1, width 1) facing +x; the caller scales it to
 * (width * side, radius, radius).
 */
const dustCache = new Map<string, THREE.MeshStandardMaterial>();
/** A rim finish with brake dust baked in (two levels, shared). */
function dusty(m: THREE.MeshStandardMaterial, dust: number): THREE.MeshStandardMaterial {
  const lvl = dust > 0.75 ? 2 : dust > 0.4 ? 1 : 0;
  if (!lvl) return m;
  const key = m.uuid + lvl;
  let d = dustCache.get(key);
  if (!d) {
    d = m.clone();
    d.color.lerp(new THREE.Color(0x3d342c), lvl === 2 ? 0.45 : 0.22);
    d.roughness = Math.min(0.9, m.roughness + (lvl === 2 ? 0.3 : 0.15));
    d.metalness = m.metalness * (lvl === 2 ? 0.7 : 0.85);
    track(d);
    dustCache.set(key, d);
  }
  return d;
}
const RIM_CAP = new THREE.MeshStandardMaterial({ color: 0xaeb3b9, roughness: 0.38, metalness: 0.55 });

/**
 * One HD wheel (unit size: radius 1, width 1, outer face towards +x; the model scales it). `dual`: a
 * heavy's rear axle, with a second tyre inboard of this one (its dark inner rim and the spacer between
 * them), in the same group so it spins and merges with it.
 */
export function wheelHD(spec: VehicleSpec, chrome: boolean, design?: RimDesign, dust = 0, dual = false): THREE.Group {
  const g = new THREE.Group();
  const big = spec.body === 'truck' || spec.body === 'bus';
  const d: RimDesign = design ?? (big ? 'truck' : spec.kind === 'sports' || spec.kind === 'supercar' || spec.kind === 'interceptor' ? 'multi' : 'split5');
  const tire = new THREE.Mesh(TIRE_GEO, tyreMaterial());
  tire.castShadow = true;
  g.add(tire);
  const face0 = chrome || d === 'wire' ? CHROME : d === 'cap' ? RIM_CAP : d === 'steel' || d === 'truck' ? (spec.kind === 'taxi' || spec.kind === 'cruiser' || spec.kind === 'compact' || spec.kind === 'microcar' || spec.kind === 'van' || spec.kind === 'pickup' ? RIM_STEEL : RIM) : spec.kind === 'interceptor' || spec.kind === 'swat' || spec.kind === 'guard' || spec.kind === 'offroad' || spec.kind === 'cruiser' ? RIM_GUN : RIM;
  reflective.add(RIM_GUN);
  reflective.add(RIM_CAP);
  const face = face0 === CHROME ? face0 : dusty(face0, dust);
  const barrel = new THREE.Mesh(BARREL, RIM_DARK);
  barrel.scale.set(0.78, 0.63, 0.63);
  barrel.position.x = -0.02;
  g.add(barrel);
  const back = new THREE.Mesh(DISC, RIM_DARK);
  back.scale.set(0.02, 0.62, 0.62);
  back.position.x = -0.38;
  g.add(back);
  const rimM = new THREE.Mesh(rimGeometry(d), face);
  g.add(rimM);
  if (dual) {
    const inner = new THREE.Mesh(TIRE_GEO, tyreMaterial());
    inner.castShadow = true;
    inner.position.x = -1.1;
    g.add(inner);
    const ib = new THREE.Mesh(BARREL, RIM_DARK);
    ib.scale.set(1.9, 0.63, 0.63);
    ib.position.x = -0.6;
    g.add(ib);
    const iface = new THREE.Mesh(DISC, RIM_DARK);
    iface.scale.set(0.02, 0.62, 0.62);
    iface.position.x = -1.5;
    g.add(iface);
  }
  if (!big) {
    const disc = new THREE.Mesh(DISC, BRAKE_DISC);
    disc.scale.set(0.09, 0.52, 0.52);
    disc.position.x = 0.08;
    g.add(disc);
    const hat = new THREE.Mesh(DISC, RIM_DARK);
    hat.scale.set(0.1, 0.24, 0.24);
    hat.position.x = 0.12;
    g.add(hat);
    const sporty = spec.kind === 'sports' || spec.kind === 'supercar' || spec.kind === 'gt' || spec.kind === 'rally';
    const cal = new THREE.Mesh(roundedUnit(0.22, 0.2, 0.36), sporty ? CALIPER : CALIPER_DARK);
    cal.scale.set(0.22, 0.2, 0.36);
    cal.position.set(0.1, 0.4, 0.16);
    cal.rotation.x = -0.35;
    cal.onBeforeRender = noSpin;
    g.add(cal);
  }
  return g;
}

// ---------------------------------------------------------------- seated people

const BALL = new THREE.SphereGeometry(0.5, 16, 12);
const CAP = new THREE.CapsuleGeometry(0.25, 0.5, 4, 10).scale(2, 1, 2);
const HAIR_CAP = new THREE.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);

/** A seated person: rounded torso, oval head with hair, arms out to the wheel. */
export function seatedHD(shirt: THREE.MeshStandardMaterial, skin: THREE.Material, hair: THREE.Material, k: number): THREE.Group {
  const g = new THREE.Group();
  const torso = new THREE.Mesh(roundedUnit(0.42, 0.52, 0.26), shirt);
  torso.scale.set(0.42 * k, 0.52 * k, 0.26 * k);
  torso.position.set(0, 0.26 * k, 0);
  g.add(torso);
  const neck = new THREE.Mesh(CYL, skin);
  neck.scale.set(0.055 * k, 0.1 * k, 0.055 * k);
  neck.position.set(0, 0.55 * k, 0.01);
  g.add(neck);
  const head = new THREE.Mesh(BALL, skin);
  head.scale.set(0.22 * k, 0.27 * k, 0.24 * k);
  head.position.set(0, 0.7 * k, 0.02);
  g.add(head);
  const hairM = new THREE.Mesh(HAIR_CAP, hair);
  hairM.scale.set(0.235 * k, 0.26 * k, 0.255 * k);
  hairM.position.set(0, 0.73 * k, 0.0);
  g.add(hairM);
  for (const ax of [-1, 1]) {
    const up = new THREE.Mesh(CAP, shirt);
    up.scale.set(0.11 * k, 0.3 * k, 0.11 * k);
    up.position.set(ax * 0.24 * k, 0.36 * k, 0.08 * k);
    up.rotation.x = -0.6;
    g.add(up);
    const fo = new THREE.Mesh(CAP, skin);
    fo.scale.set(0.09 * k, 0.3 * k, 0.09 * k);
    fo.position.set(ax * 0.2 * k, 0.34 * k, 0.32 * k);
    fo.rotation.x = -1.35;
    g.add(fo);
  }
  return g;
}

/** The shared material of an HD lamp part, once a car has used it (the renderer finds reversing lamps by it). */
export function hdLampMaterial(key: 'reverse' | 'amber'): THREE.Material | undefined {
  return M.get(key);
}

// ------------------------------------------------------------------ crash dents (Ultra)

const DENT_VERT = /* glsl */ `
{
  // Crash dents: push the shell in around each damaged panel (parts.ts), a little uneven.
  float dd = 0.0;
  for ( int i = 0; i < 6; i++ ) {
    vec4 D = uDent[ i ];
    float r = length( bodyPos - D.xyz );
    float k = 1.0 - smoothstep( 0.0, 0.85, r );
    dd += D.w * k * k * ( 0.7 + 0.3 * sin( bodyPos.x * 23.0 + bodyPos.z * 17.0 + bodyPos.y * 11.0 + float( i ) ) );
  }
  transformed -= normalize( objectNormal ) * dd;
}
`;

/**
 * A per-car copy of a paint material with a dent field in the vertex shader (one program
 * for every dented car). Only made once a car is actually damaged.
 */
export function dentPaint(base: THREE.MeshPhysicalMaterial): THREE.MeshPhysicalMaterial {
  const m = base.clone();
  const dents = Array.from({ length: 6 }, () => new THREE.Vector4(0, -10, 0, 0));
  m.userData.dents = dents;
  const prev = base.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev.call(base, sh, r);
    sh.uniforms.uDent = { value: dents };
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'uniform vec4 uDent[ 6 ];\nvoid main() {')
      .replace('#include <project_vertex>', DENT_VERT + '#include <project_vertex>');
  };
  m.customProgramCacheKey = () => 'carpaint-dent';
  // (its dents are its own uniforms: never batched with the kind's other paints; its look still goes per instance)
  delete m.userData.batchFamily;
  return m;
}

const DENT_PANELS: PartId[] = ['bumperF', 'bumperR', 'bonnet', 'boot', 'doorFL', 'doorFR', 'doorRL', 'doorRR'];

/** Point the dent field at the six worst-hit panels (body space: left is +x, front +z). */
export function updateDents(m: THREE.MeshPhysicalMaterial, v: VehicleState): void {
  const dents = m.userData.dents as THREE.Vector4[];
  const list = DENT_PANELS.map((p) => ({ p, d: v.parts[PART_INDEX[p]] })).filter((e) => e.d > 0.1).sort((a, b) => b.d - a.d).slice(0, 6);
  for (let i = 0; i < 6; i++) {
    const e = list[i];
    if (!e) {
      dents[i].set(0, -10, 0, 0);
      continue;
    }
    const a = partAnchor(v, e.p);
    const deep = (e.p.startsWith('bumper') ? 0.13 : 0.09) * Math.min(1, e.d);
    // Bumper and end dents sit a little inside the very end of the car.
    const f = e.p === 'bumperF' ? a.f - 0.15 : e.p === 'bumperR' ? a.f + 0.15 : a.f;
    dents[i].set(-a.r, a.y, f, deep);
  }
}
