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
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { VehicleSpec } from '../vehicle/specs';
import { CHROME, CYL, GLASS, glow, mat, RIM } from './materials';
import { buildGlasshouse, buildLower, Design, glassTop, Kit, Outline, patch, section, sectionX } from './vehicleLoft';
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
 * Car glass: tinted, with Fresnel opacity (see-through face on, a mirror at grazing angles) and
 * reflections that aren't faded by the transparency. Keeps roughness >= 0.12 (sun glints).
 */
function glassShader(m: THREE.MeshStandardMaterial, opacity: number, useWin = false): void {
  m.premultipliedAlpha = true;
  const u = { value: opacity };
  m.onBeforeCompile = (s) => {
    s.uniforms.uGround = groundU;
    s.uniforms.uGlassA = u;
    s.vertexShader = s.vertexShader
      .replace('void main() {', 'attribute float win;\nattribute float win2;\nvarying float vWin;\nvarying float vTint;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWin = win;\nvTint = win2;');
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', 'uniform vec4 uGround;\nuniform float uGlassA;\nvarying float vWin;\nvarying float vTint;\nvoid main() {' + (useWin ? '\nif ( vWin < 0.0 ) discard;' : ''))
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + GROUND_GLSL)
      .replace(
        '#include <opaque_fragment>',
        `float fres = pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 4.0 );
        float ga = mix( vTint > 0.5 ? max( uGlassA, 0.86 ) : uGlassA, 1.0, fres );
        gl_FragColor = vec4( totalDiffuse * ga + reflectedLight.directSpecular * 0.45 + reflectedLight.indirectSpecular + totalEmissiveRadiance, ga );`,
      );
  };
  m.customProgramCacheKey = () => 'carglass' + (useWin ? 'w' : '');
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
  glassShader(GLASS, 0.66, true);
  GLASS.needsUpdate = true;
  CHROME.roughness = 0.14;
}

const M = new Map<string, THREE.Material>();
function std(key: string, make: () => THREE.Material): THREE.Material {
  let m = M.get(key);
  if (!m) M.set(key, (m = make()));
  return m;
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
    case 'under': return std(key, () => new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.95 }));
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
    case 'seat': return std(key, () => new THREE.MeshStandardMaterial({ color: 0x26272b, roughness: 0.92 }));
    case 'leather': return std(key, () => new THREE.MeshPhysicalMaterial({ color: 0x4a2f1f, roughness: 0.5, sheen: 0.3 }));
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
    case 'grille': return std(key, () => track(new THREE.MeshStandardMaterial({ color: 0x0a0b0d, roughness: 0.4, metalness: 0.3 })));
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
  yMax: number;
}

const paintCache = new Map<string, THREE.MeshPhysicalMaterial>();

function hashf(n: number): number {
  let x = (Math.floor(n) | 0) * 2654435761;
  x = (x ^ (x >>> 15)) >>> 0;
  return (x % 10007) / 10007;
}

const PAINT_VERT = /* glsl */ `
attribute vec3 bodyPos;
attribute vec3 bodyN;
attribute float win;
attribute float win2;
varying vec3 vBP;
varying vec3 vBN;
varying float vWinA;
varying float vWinB;
`;

const PAINT_FRAG_PARS = /* glsl */ `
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
float pGap = 0.0;
float pDirt = 0.0;
float pFrame = 0.0;
float vWin = max( vWinA, vWinB );
if ( vWin > 0.0 ) discard;
{
  vec3 bp = vBP;
  float ax = abs( bp.x );
  float side = smoothstep( 0.55, 0.8, abs( vBN.x ) );
  float top = smoothstep( 0.5, 0.75, vBN.y );
  float gw = uSeam2.w;
  // Doors: vertical shut lines and the bottom edge.
  if ( side > 0.0 && bp.y > uSeam2.y && bp.y < uSeam2.z ) {
    float d = min( min( abs( bp.z - uSeam.x ), abs( bp.z - uSeam.y ) ), min( abs( bp.z - uSeam.z ), abs( bp.z - uSeam.w ) ) );
    pGap = max( pGap, gapLine( d, gw ) * side );
    float zlo = min( uSeam.x, min( uSeam.y, min( uSeam.z, uSeam.w ) ) );
    float zhi = max( uSeam.x, uSeam.y );
    zhi = max( zhi, uSeam.z < 50.0 ? uSeam.z : zhi );
    if ( bp.z > zlo && bp.z < zhi ) pGap = max( pGap, gapLine( bp.y - uSeam2.x, gw ) * side );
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
  pDirt = clamp( uDirt * ( low * ( 0.55 + 0.45 * n2 ) + arch * 0.8 + tail * 0.6 + streak * 0.25 ), 0.0, 0.92 );
  diffuseColor.rgb = mix( diffuseColor.rgb, uDirtCol, pDirt );
  diffuseColor.rgb *= 1.0 - 0.94 * pGap;
  // Window surrounds: a black (or chrome) frame round every pane.
  float fw = max( fwidth( vWin ), 1e-5 );
  pFrame = clamp( ( vWin + uFrame.x ) / fw + 0.5, 0.0, 1.0 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( uFrame.z > 0.5 ? 0.8 : 0.012 ), pFrame );
  pDirt *= 1.0 - pFrame;
}
`;

function paintMaterial(kind: string, color: number, info: PaintInfo, livery: THREE.Texture | null, finish: 'metal' | 'solid' | 'matte'): THREE.MeshPhysicalMaterial {
  const key = `${kind}|${color}|${finish}`;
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
  const dirt = finish === 'matte' ? 0.8 : 0.22 + hashf(color * 7 + kind.length) * 0.45;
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
    uFrame: { value: new THREE.Vector3(0.024, 0, kind === 'luxury' || kind === 'classic' || kind === 'limo' || kind === 'lowrider' ? 1 : 0) },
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
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBP = bodyPos;\nvBN = bodyN;\nvWinA = win;\nvWinB = win2;');
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', PAINT_FRAG_PARS + 'void main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + PAINT_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.9, max( pDirt, pGap ) );')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - max( pDirt, pGap );\nmetalnessFactor = mix( metalnessFactor, uFrame.z, pFrame );\nroughnessFactor = mix( roughnessFactor, uFrame.z > 0.5 ? 0.14 : 0.25, pFrame );')
      .replace(
        '#include <clearcoat_normal_fragment_begin>',
        `#include <clearcoat_normal_fragment_begin>
        #ifdef USE_CLEARCOAT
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
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= 1.0 - max( pDirt * 0.85, pGap );')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + GROUND_GLSL);
  };
  m.customProgramCacheKey = () => 'carpaint';
  paintCache.set(key, m);
  return m;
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

export type RimDesign = 'split5' | 'multi' | 'six' | 'steel' | 'wire' | 'aero' | 'truck';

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

function styleFor(spec: VehicleSpec, color: number, wheelR: number): Style {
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
      d.hips = 0.05;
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
    d.zft = d.zfb - (roof - d.belt) * (k === 'minivan' ? 0.95 : 0.55);
    d.zrt = d.zrb + (roof - d.belt) * (k === 'minivan' ? 0.12 : 0.03);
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
    seat = { x: W * 0.22, y: roof - 0.98, z: d.zft - 0.35, scale: 1 };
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
    // Lorry cab; the body behind it is built separately.
    const cabL = k === 'armored' ? L * 0.3 : L * 0.27;
    d.zMin = L / 2 - cabL;
    d.sill = base + 0.15;
    d.belt = base + H * 0.4;
    d.roof = base + H * 0.86;
    d.zfb = L / 2 - 0.3;
    d.zrb = d.zMin + 0.06;
    d.zft = d.zfb - (d.roof - d.belt) * 0.22;
    d.zrt = d.zrb + 0.02;
    d.noseY = d.belt - 0.04;
    d.tailY = d.belt;
    d.rPlanF = 0.2;
    d.rPlanR = 0.06;
    d.rTopF = 0.1;
    d.rTopR = 0.04;
    d.rBotR = 0.02;
    d.nTop = 9;
    d.nBot = 6;
    d.nGlass = 10;
    d.tumble = 0.03;
    d.roofSag = 0.01;
    d.flare = 0;
    d.axles = [wb / 2];
    d.dloRear = d.zMin + 0.45;
    d.dloLean = 0;
    seat = { x: W * 0.24, y: d.roof - 1.0, z: d.zft - 0.45, scale: 1 };
    doors = [d.zfb - 0.15, d.zMin + 0.2];
    lamp = 'square';
    rim = 'truck';
  }
  if (b === 'truck' || b === 'bus' || b === 'van' || b === 'pickup') d.ar = wheelR + 0.07;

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
}

interface Template {
  parts: Part[];
  st: Style;
  livery: THREE.Texture | null;
  axles: number[];
  plateF: THREE.Vector3 | null;
  plateR: THREE.Vector3 | null;
  extras: (body: THREE.Group, root: THREE.Group, color: number) => { sirenRed: THREE.Mesh[]; sirenBlue: THREE.Mesh[] };
}

const templates = new Map<string, Template>();

/** Turn the kit's buckets into centred geometries (bodyPos keeps the absolute body-space copy). */
function bake(kit: Kit, L: number): Part[] {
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
    parts.push({ geo: g, mat: m, role, pos: c, lower });
  }
  return parts;
}

function template(spec: VehicleSpec, color: number, wheelR: number): Template {
  const key = spec.kind;
  let t = templates.get(key);
  if (t) return t;
  const st = styleFor(spec, color, wheelR);
  const kit = new Kit(spec.length / 2, spec.width / 2);
  const res = buildBody(kit, spec, st);
  const lv = liveryFor(spec, st);
  t = { parts: bake(kit, spec.length), st, livery: lv ? liveryTexture(lv) : null, axles: st.d.axles, plateF: res.plateF, plateR: res.plateR, extras: res.extras };
  if (spec.body === 'truck' && spec.kind !== 'armored') t.axles = [spec.wheelBase / 2, -spec.wheelBase / 2 + 0.2, -spec.wheelBase / 2 - 1.1];
  templates.set(key, t);
  return t;
}

// ------------------------------------------------------------------ the body

interface BodyResult {
  plateF: THREE.Vector3 | null;
  plateR: THREE.Vector3 | null;
  extras: Template['extras'];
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
  const box = (m: string, role: string, x: number, y: number, z: number, w: number, h: number, l: number, rx = 0, ry = 0, rz = 0) => add(m, role, roundedUnit(w, h, l), xf(x, y, z, w, h, l, rx, ry, rz));
  const sph = (m: string, role: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0) => add(m, role, SPH, xf(x, y, z, sx, sy, sz, rx, ry));
  const cyl = (m: string, role: string, x: number, y: number, z: number, r: number, len: number, rx = 0, ry = 0, rz = 0) => add(m, role, CYL16, xf(x, y, z, r, len, r, rx, ry, rz));

  // ---- lower body: SUVs and work trucks get black plastic cladding over the arches and sills.
  const clad = k === 'offroad' || k === 'crossover' || k === 'guard' || k === 'swat' || b === 'pickup';
  buildLower(kit, d, 'paint|lower|M', 'under||MC', 'cabin|detail|MC', {
    pick: (c, n) => {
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
      const x = sectionX(d, zc, fl - 0.04);
      const region = zc > 0 ? 'M' : 'B';
      for (const sx of [1, -1]) {
        add('paint', '', roundedUnit(0.06, h, zb - za + 0.004), xf(sx * (x - 0.03), fl - 0.02 + h / 2, zc, 0.06, h, zb - za + 0.004), region + (sx > 0 ? 'L' : 'R'));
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
  const lampY1 = Math.min(frontY - 0.035, d.noseY - d.rTopF * 0.35);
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
    // Clear outer lens over the lot.
    patch(kit, 'lens||F', ol, lampY0 - 0.004, lampY1 + 0.004, shape, 0.016, 0.014, true, 16, 4);
  }

  // Grille, lower intake, badge.
  const gY1 = b === 'super' ? d.sill + 0.25 : lampY1 - 0.02;
  const gY0 = b === 'super' ? d.sill + 0.12 : Math.max(d.sill + 0.22, lampY0 - (truckCab || b === 'bus' ? 0.35 : 0.12));
  const gHalf = b === 'super' ? Math.max(0.3, faceEnd - 0.25) : st.lamp === 'round' ? Math.max(0.15, faceEnd - 0.36) : Math.max(0.12, faceEnd - (st.lamp === 'square' ? 0.33 : 0.45));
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
        const y = tMid;
        ol.at(tTot, y, 0, P, N);
        const hw = sectionX(d, d.zMin + 0.012, y) - 0.02;
        box('gloss', '', 0, y, P.z - 0.004, hw * 2, tH + 0.04, 0.012);
        box('redLens', '', 0, y + 0.012, P.z - 0.011, hw * 2 - 0.04, 0.045, 0.008);
        box('brake', 'brake', 0, y + 0.012, P.z - 0.016, hw * 2 - 0.1, 0.014, 0.004);
        box('reverse', '', 0, y - 0.035, P.z - 0.011, 0.3, 0.022, 0.006);
      }
      const y = tY0 + tH * 0.72;
      patch(kit, 'redLens||B', ol, y - 0.012, y + 0.012, () => [tShape(0)[1] - 0.02, tTot], 0.005, 0.005, true, 12, 1);
      patch(kit, 'brake|brake|B', ol, y - 0.005, y + 0.005, () => [tShape(0)[1] - 0.02, tTot], 0.009, 0.004, true, 12, 1);
    }
    // Rear diffuser / bumper insert.
    const ry1 = d.sill + 0.16;
    patch(kit, (b === 'super' || k === 'sports' ? 'gloss' : 'plastic') + '||B', ol, d.sill + 0.02, ry1, () => [ol.faceEnds(ry1)[1] - 0.02, ol.length(ry1)], 0.003, 0.003, true, 6, 2);
    // Performance cars: vertical diffuser fins under the tail (what the chase camera sees most).
    if (b === 'super' || k === 'sports' || k === 'gt') {
      const fy = d.sill + 0.06;
      ol.at(ol.length(fy), fy, 0, P, N);
      const span = sectionX(d, P.z + 0.15, fy) * 0.62;
      for (let i = 0; i < 5; i++) {
        const x = -span + (i * 2 * span) / 4;
        box('gloss', 'detail', x, fy - 0.02, P.z - 0.06, 0.014, 0.1, 0.3);
      }
      box('plastic', 'detail', 0, d.sill + 0.005, P.z - 0.12, span * 2 + 0.06, 0.02, 0.36);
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

  // Mirrors: body-coloured housing on a black arm, mirror glass facing back.
  if (b !== 'bus') {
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
    const ey = d.sill + 0.04;
    for (const ex of k === 'muscle' ? [-W * 0.33, -W * 0.27, W * 0.27, W * 0.33] : twin ? [-W * 0.3, W * 0.3] : [-W * 0.3]) {
      const ez = section(d, zR + 0.05).yBot > ey ? zR + 0.12 : zR + 0.02;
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
    // A low power bulge down the bonnet with two heat vents.
    const z = (d.zfb + zF) / 2 - 0.05;
    const y = section(d, z).yTop;
    box('paint', '', 0, y - 0.005, z, W * 0.36, 0.045, (zF - d.zfb) * 0.75, -0.04);
    for (const sx of [-1, 1]) box('gloss', '', sx * W * 0.1, y + 0.018, z + 0.12, W * 0.08, 0.006, 0.16, -0.04);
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
    const boxL = L - (L / 2 - cabRear) - 0.12;
    const bz = cabRear - 0.1 - boxL / 2;
    const bw = W;
    const by0 = base + 0.55;
    const by1 = base + H + 0.05;
    const cm = k === 'armored' ? 'armor' : k === 'garbage' ? 'paint' : 'cargo';
    if (k === 'garbage') {
      box(cm, '', 0, (by0 + by1) / 2 - 0.1, bz + 0.3, bw, by1 - by0 - 0.2, boxL - 0.6);
      box('steel', '', 0, (by0 + by1) / 2 - 0.05, -L / 2 + 0.35, bw * 0.96, by1 - by0 - 0.1, 0.7);
      box('under', '', 0, by0 + 0.45, -L / 2 + 0.02, bw * 0.8, 0.5, 0.06);
    } else box(cm, '', 0, (by0 + by1) / 2, bz, bw, by1 - by0, boxL);
    // Ribs, rub rail, rear doors.
    const ribs = Math.floor(boxL / 0.6);
    if (k !== 'armored') for (let i = 0; i <= ribs; i++) {
      const z = bz - boxL / 2 + 0.05 + (i * (boxL - 0.1)) / ribs;
      for (const sx of [-1, 1]) box('alu', '', sx * (bw / 2 + 0.008), (by0 + by1) / 2, z, 0.02, by1 - by0 - 0.04, 0.05);
    }
    for (const sx of [-1, 1]) box('alu', '', sx * (bw / 2 + 0.01), by0 + 0.06, bz, 0.03, 0.1, boxL);
    if (k !== 'garbage') {
      const rz = bz - boxL / 2 - 0.01;
      box('alu', '', 0, (by0 + by1) / 2, rz, bw - 0.02, by1 - by0 - 0.04, 0.02);
      box('satin', '', 0, (by0 + by1) / 2, rz - 0.012, 0.015, by1 - by0 - 0.1, 0.01);
      for (const sx of [-0.15, 0.15]) box('chrome', '', sx, (by0 + by1) / 2, rz - 0.03, 0.03, by1 - by0 - 0.3, 0.03);
    }
    if (k === 'armored') {
      for (const sx of [-1, 1]) for (const z of [bz - 0.6, bz + 0.4]) box('under', '', sx * (bw / 2 + 0.005), by0 + 1.15, z, 0.02, 0.05, 0.18); // gun ports
      box('greenLit', '', 0, by1 + 0.03, bz, 0.25, 0.06, 0.12);
    }
    // Chassis rails, fuel tank, side guards, mud flaps, rear lamps.
    for (const sx of [-0.45, 0.45]) box('under', '', sx, base + 0.4, bz, 0.12, 0.2, boxL);
    cyl('alu', '', W / 2 - 0.3, base + 0.42, cabRear - 0.6, 0.24, 0.9, Math.PI / 2);
    for (const sx of [-1, 1]) {
      box('steel', '', sx * (W / 2 - 0.05), base + 0.35, (cabRear + spec.wheelBase / -2 + 0.2 + d.ar) / 2 - 0.3, 0.04, 0.12, 1.6);
      box('rubber', '', sx * (W / 2 - 0.18), base + 0.3, -spec.wheelBase / 2 - 1.1 - 0.62, 0.36, 0.42, 0.015);
    }
    const tz = -L / 2 + 0.02;
    for (const sx of [-1, 1]) {
      box('redLens', '', sx * (W / 2 - 0.25), by0 - 0.05, tz, 0.3, 0.12, 0.05);
      add('brake', 'brake', roundedUnit(0.24, 0.05, 0.02), xf(sx * (W / 2 - 0.25), by0 - 0.04, tz - 0.026, 0.24, 0.05, 0.02));
      box('amber', '', sx * (W / 2 - 0.45), by0 - 0.05, tz, 0.1, 0.1, 0.05);
    }
    plateR = new THREE.Vector3(0, by0 - 0.15, tz - 0.015);
    // Roof marker lamps on the cab, sun visor.
    const zc = d.zft - 0.05;
    for (const x of [-0.5, -0.25, 0, 0.25, 0.5]) sph('amberLit', '', x, roofY(zc) + 0.015, zc + 0.02, 0.035, 0.02, 0.025);
    box('gloss', '', 0, roofY(d.zft) - 0.02, d.zft + 0.12, W * 0.9, 0.025, 0.22, 0.15);
    // Fleet lettering.
    const word = k === 'armored' ? 'VAULTLINE SECURE' : k === 'garbage' ? 'CIVIC SANITATION' : k === 'boxtruck' ? 'MOVEMASTER' : 'BOXER FREIGHT';
    const decal = textDecal(word, k === 'armored' ? '#11331f' : k === 'garbage' ? '#e8f5e9' : k === 'boxtruck' ? '#ea580c' : '#1e3a8a');
    const dw = Math.min(boxL * 0.85, 4.2);
    const dh = dw / 5;
    extraFn = (body) => {
      for (const sx of [-1, 1]) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(dw, dh), decal);
        m.position.set(sx * (bw / 2 + 0.022), (by0 + by1) / 2 + 0.15, bz);
        m.rotation.y = sx * Math.PI / 2;
        body.add(m);
      }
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
  if (k === 'ambulance') {
    lightbar(d.zft - 0.2, W * 0.72);
    for (const x of [-W / 2 + 0.12, W / 2 - 0.12]) for (const z of [d.zrb + 0.12]) {
      sirensR.push([x, d.roof - 0.08, z, 0.06, 0.12, 0.04]);
    }
  }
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
  return { plateF, plateR, extras: extraFn };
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
  placeHole: (hole: THREE.Mesh, h: { x: number; y: number; z: number; side: string; glass: boolean }) => void;
  paint: THREE.Mesh[];
  brake: THREE.Mesh[];
  sirenRed: THREE.Mesh[];
  sirenBlue: THREE.Mesh[];
  seat: { x: number; y: number; z: number; scale: number };
  axles: number[];
  rim: RimDesign;
}

/** Build the detailed body for `spec` into `body` (and its contact shadow into `root`). */
export function bodyHD(body: THREE.Group, root: THREE.Group, spec: VehicleSpec, color: number, wheelR: number): BodyHD {
  initMaterials();
  const t = template(spec, color, wheelR);
  const st = t.st;
  const pm = paintMaterial(spec.kind, color, st.info, t.livery, finishFor(spec, color));
  const paint: THREE.Mesh[] = [];
  const brake: THREE.Mesh[] = [];
  const sirenRed: THREE.Mesh[] = [];
  const sirenBlue: THREE.Mesh[] = [];
  const detail: THREE.Mesh[] = [];
  let lowerMesh: THREE.Mesh | null = null;
  for (const p of t.parts) {
    const m = new THREE.Mesh(p.geo, p.mat === 'paint' ? pm : material(p.mat));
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
    body.add(m);
  }
  // Plates.
  const pi = plateSerial++ % PLATE_COUNT;
  const plateM = std('plate', () => new THREE.MeshStandardMaterial({ map: plateAtlas(), roughness: 0.42, metalness: 0.1 }));
  for (const [pos, rear] of [[t.plateF, false], [t.plateR, true]] as const) {
    if (!pos) continue;
    const m = new THREE.Mesh(plateGeo(pi), plateM);
    m.position.copy(pos);
    if (rear) m.rotation.y = Math.PI;
    body.add(m);
  }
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
  const targets = body.children.filter((c): c is THREE.Mesh => (c as THREE.Mesh).isMesh && ((c as THREE.Mesh).material === pm || (c as THREE.Mesh).material === GLASS));
  const placeHole: BodyHD['placeHole'] = (hole, h) => {
    const d = st.d;
    // Map the sim's box height bands onto this shell: glass between belt and roof, body below.
    const H = spec.height;
    const f = h.glass ? Math.min(1, Math.max(0, (h.y / H - 0.62) / 0.25)) : Math.min(1, Math.max(0, (h.y / H - 0.25) / 0.3));
    const y = h.glass ? d.belt + 0.06 + f * (d.roof - d.belt - 0.14) : d.sill + 0.12 + f * (d.belt - d.sill - 0.2);
    const dir = h.side === 'front' ? _hd.set(0, 0, -1) : h.side === 'rear' ? _hd.set(0, 0, 1) : h.side === 'left' ? _hd.set(-1, 0, 0) : _hd.set(1, 0, 0);
    const from = _ho.set(h.side === 'left' ? spec.width : h.side === 'right' ? -spec.width : h.x, y, h.side === 'front' ? spec.length : h.side === 'rear' ? -spec.length : h.z);
    body.updateMatrixWorld(true);
    _ray.ray.origin.copy(from).applyMatrix4(body.matrixWorld);
    _ray.ray.direction.copy(dir).transformDirection(body.matrixWorld);
    const hits = _ray.intersectObjects(targets, false).filter((i) => !(h.glass && (i.object as THREE.Mesh).material !== GLASS));
    const hit = hits[0];
    if (!hit || !hit.face) return;
    const inv = _hm.copy(body.matrixWorld).invert();
    const p = hit.point.clone().applyMatrix4(inv);
    const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).transformDirection(inv);
    hole.position.copy(p).addScaledVector(n, 0.004);
    const thin = h.side === 'front' || h.side === 'rear' ? _ht.set(0, 0, 1) : _ht.set(1, 0, 0);
    hole.quaternion.setFromUnitVectors(thin, n).multiply(_hq.setFromAxisAngle(thin, Math.random() * Math.PI));
    // Round holes: a dark puncture in a ring of bare metal (body), a bigger frosted star (glass).
    const zAxis = thin.z > 0.5;
    hole.geometry = zAxis ? holeDiscZ() : holeDiscX();
    if (!h.glass) {
      hole.scale.multiplyScalar(0.6).setComponent(zAxis ? 2 : 0, 0.01);
      const ring = new THREE.Mesh(hole.geometry, material('steel'));
      ring.scale.setScalar(1.9).setComponent(zAxis ? 2 : 0, 0.5);
      ring.position.setComponent(zAxis ? 2 : 0, -0.3);
      hole.add(ring);
    }
  };
  return { placeHole, paint, brake, sirenRed, sirenBlue, seat: { ...st.seat }, axles: t.axles, rim: st.rim };
}
let discZ: THREE.BufferGeometry | null = null;
let discX: THREE.BufferGeometry | null = null;
function holeDiscZ(): THREE.BufferGeometry {
  return (discZ ??= new THREE.CylinderGeometry(0.5, 0.5, 1, 14).rotateX(Math.PI / 2));
}
function holeDiscX(): THREE.BufferGeometry {
  return (discX ??= new THREE.CylinderGeometry(0.5, 0.5, 1, 14).rotateZ(Math.PI / 2));
}
const _ray = new THREE.Raycaster();
const _hd = new THREE.Vector3();
const _ho = new THREE.Vector3();
const _ht = new THREE.Vector3();
const _hm = new THREE.Matrix4();
const _hq = new THREE.Quaternion();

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
let tireMat: THREE.MeshStandardMaterial | null = null;
function tyreMaterial(): THREE.MeshStandardMaterial {
  tireMat ??= new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.82, bumpMap: tyreBumpMap(), bumpScale: 3 });
  return tireMat;
}
const DISC = new THREE.CylinderGeometry(1, 1, 1, 32).rotateZ(Math.PI / 2);
const BARREL = new THREE.CylinderGeometry(1, 1, 1, 32, 1, true).rotateZ(Math.PI / 2);
const RIM_DARK = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.6, metalness: 0.5, side: THREE.DoubleSide });
const BRAKE_DISC = new THREE.MeshStandardMaterial({ color: 0x6d6f73, roughness: 0.42, metalness: 0.85 });
const CALIPER = new THREE.MeshStandardMaterial({ color: 0xb3202a, roughness: 0.35, metalness: 0.3 });
const CALIPER_DARK = new THREE.MeshStandardMaterial({ color: 0x2a2b2e, roughness: 0.5, metalness: 0.4 });
const RIM_GUN = new THREE.MeshStandardMaterial({ color: 0x3b3e44, roughness: 0.32, metalness: 0.9 });
const RIM_STEEL = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.55, metalness: 0.5 });

const rimCache = new Map<string, THREE.BufferGeometry>();

/** One merged rim face per design (unit wheel: radius 1, width 1, outer face towards +x). */
function rimGeometry(design: RimDesign): THREE.BufferGeometry {
  let g = rimCache.get(design);
  if (g) return g;
  const parts: THREE.BufferGeometry[] = [];
  const put = (geo: THREE.BufferGeometry, m: THREE.Matrix4) => {
    const c = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(m);
    c.deleteAttribute('uv');
    if (!c.attributes.normal) c.computeVertexNormals();
    parts.push(c);
  };
  const R = 0.64; // rim radius (tyre bead)
  // Lip.
  put(new THREE.TorusGeometry(R - 0.01, 0.035, 8, 48), xf(0.34, 0, 0, 1, 1, 1, 0, Math.PI / 2));
  const spoke = (a: number, w0: number, w1: number, thick: number, dish: number, r0 = 0.15, r1 = R - 0.02) => {
    // A tapered spoke from the hub out to the lip, set back (dished) towards the rim.
    const s = new THREE.Shape();
    s.moveTo(r0, -w0 / 2);
    s.lineTo(r1, -w1 / 2);
    s.lineTo(r1, w1 / 2);
    s.lineTo(r0, w0 / 2);
    s.closePath();
    const eg = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelSize: Math.min(w1, thick) * 0.3, bevelThickness: Math.min(w1, thick) * 0.3, bevelSegments: 2 });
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
    put(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), xf(0.37, 0, 0, r * 0.55, r * 0.6, r * 0.6, 0, 0, -Math.PI / 2));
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
      const eg = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2, curveSegments: 24 });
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
      const eg = new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 32 });
      put(eg, xf(design === 'truck' ? 0.1 : 0.27, 0, 0, 1, 1, 1, 0, Math.PI / 2));
      hub(design === 'truck' ? 0.3 : 0.22, design === 'truck' ? 10 : 5);
      break;
    }
    case 'wire':
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        const tilt = i % 2 ? 0.35 : -0.35;
        put(new THREE.CylinderGeometry(1, 1, 1, 4), xf(0.3 - (i % 2) * 0.06, Math.cos(a + tilt * 0.3) * 0.38, Math.sin(a + tilt * 0.3) * 0.38, 0.008, 0.48, 0.008, a - Math.PI / 2 + tilt, 0, 0));
      }
      put(new THREE.CylinderGeometry(1, 0.8, 1, 24).rotateZ(-Math.PI / 2), xf(0.36, 0, 0, 0.12, 0.2, 0.2));
      put(new THREE.CylinderGeometry(1, 1, 1, 6).rotateZ(Math.PI / 2), xf(0.44, 0, 0, 0.06, 0.12, 0.12));
      break;
  }
  // Normalise attributes so they merge.
  for (const p of parts) for (const n of Object.keys(p.attributes)) if (n !== 'position' && n !== 'normal') p.deleteAttribute(n);
  g = mergeGeoms(parts);
  rimCache.set(design, g);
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
export function wheelHD(spec: VehicleSpec, chrome: boolean, design?: RimDesign): THREE.Group {
  const g = new THREE.Group();
  const big = spec.body === 'truck' || spec.body === 'bus';
  const d: RimDesign = design ?? (big ? 'truck' : spec.kind === 'sports' || spec.kind === 'supercar' || spec.kind === 'interceptor' ? 'multi' : 'split5');
  const tire = new THREE.Mesh(TIRE_GEO, tyreMaterial());
  tire.castShadow = true;
  g.add(tire);
  const face = chrome || d === 'wire' ? CHROME : d === 'steel' || d === 'truck' ? (spec.kind === 'taxi' || spec.kind === 'cruiser' || spec.kind === 'compact' || spec.kind === 'microcar' || spec.kind === 'van' ? RIM_STEEL : RIM) : spec.kind === 'interceptor' || spec.kind === 'swat' || spec.kind === 'guard' || spec.kind === 'offroad' ? RIM_GUN : RIM;
  reflective.add(RIM_GUN);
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
