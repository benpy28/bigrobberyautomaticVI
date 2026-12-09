/**
 * Ultra: the lived-in layer of the streets. Rubbish bags and wheelie bins by the doors, cardboard,
 * dumpsters, pallets and crates in the working districts, green utility cabinets covered in
 * fly-posters, bicycles chained to lamp posts and leant on walls, a few buildings in scaffolding or
 * behind poster-covered hoardings, pavement road works behind barriers, pigeons, street-name plates on
 * the corner buildings of the old quarters, and the paper lanterns strung across Lantern Row.
 *
 * Render-only (reads the city, never changes it) and collision-free by construction: everything stands
 * flat against a building wall, sits overhead, or is flat on the pavement; nothing is put in a road.
 * Everything is instanced (one merged model per kind, map chunks, distance cut-offs) and placed by
 * deterministic hashes, so a city looks the same on every load.
 */
import * as THREE from 'three';
import { SIDEWALK } from '../world/city';
import type { Building, City } from '../world/city';
import { busStops } from '../world/transit';
import { metroStations } from '../world/metro';
import type { PropInstance } from './cityMesh';
import { addBicycle, Batch, type FarPacker, BOXG, canvas, cyl, Geo, M, noise3, rbox, rng, signMaterial, streetName, tex, tube, V } from './streetHD';

type V3 = THREE.Vector3;

/** Hash of two numbers in [0, 1). */
function h2(a: number, b: number): number {
  let x = Math.imul((a * 73856093) ^ (b * 19349663), 0x27d4eb2d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
}

/** Lumpy deformed sphere (rubbish bags, spoil heaps). */
function lump(seed: number, r: number, squash: number, neck: boolean): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = V();
  const o = seed * 7.13;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = noise3(v.x * 1.7 + o, v.y * 1.7, v.z * 1.7) * 0.6 + noise3(v.x * 4.1, v.y * 4.1 + o, v.z * 4.1) * 0.4;
    let k = r * (0.82 + 0.36 * n);
    // Bags sag: wide at the bottom, gathered at the top into a tied neck.
    let y = v.y * squash;
    if (neck && v.y > 0.55) {
      const t = (v.y - 0.55) / 0.45;
      k *= 1 - 0.8 * t;
      y += t * t * 0.25 * r;
    }
    if (v.y < -0.35) y = -0.35 * squash + (v.y + 0.35) * 0.25 * squash;
    v.set(v.x * k, y * r + r * 0.35 * squash, v.z * k);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

function bagGeo(seed: number): THREE.BufferGeometry {
  const g = new Geo();
  // Plastic: glossy creases come from the lumpy normals; the tie is a little knot on top.
  g.add(lump(seed, 0.3, 1.05, true), M(), 0xffffff, 0.3, 0, 1);
  g.add(new THREE.SphereGeometry(0.035, 6, 4), M(0.01, 0.64, 0), 0xffffff, 0.35, 0, 1);
  return g.build();
}

/** Two-wheeled kerbside bin (local +Z = handle side away from the wall... the lid hinges at the back). */
function wheelieGeo(open: boolean): THREE.BufferGeometry {
  const g = new Geo();
  const P = 0xffffff;
  const shell = rbox(0.58, 0.9, 0.7, 0.04, 2);
  // Tapered body: narrower at the bottom.
  const pos = shell.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const k = 0.88 + 0.12 * (y + 0.45) / 0.9;
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k);
  }
  shell.computeVertexNormals();
  g.add(shell, M(0, 0.5, 0), P, 0.55, 0, 1);
  // Lid (ajar on some), rim, handle bar, wheels and axle at the back.
  if (open) g.add(rbox(0.62, 0.04, 0.74, 0.015), M(0, 1.0, -0.12, -0.45, 0, 0), P, 0.5, 0, 1);
  else g.add(rbox(0.62, 0.04, 0.74, 0.015), M(0, 0.97, 0.01), P, 0.5, 0, 1);
  if (open) g.add(lump(5, 0.26, 0.7, false), M(0, 0.82, 0.03), 0x15171a, 0.3, 0);
  g.add(cyl(0.018, 0.018, 0.5, 6), M(0, 0.93, -0.38, 0, 0, Math.PI / 2), 0x222426, 0.5, 0.2);
  for (const s of [-1, 1]) {
    g.add(cyl(0.1, 0.1, 0.05, 12), M(s * 0.27, 0.1, -0.3, 0, 0, Math.PI / 2), 0x151515, 0.85, 0);
    g.add(cyl(0.04, 0.04, 0.055, 8), M(s * 0.27, 0.1, -0.3, 0, 0, Math.PI / 2), 0x3a3a3a, 0.6, 0);
  }
  // A printed number / council badge.
  g.add(BOXG, M(0, 0.7, 0.355, 0, 0, 0, 0.16, 0.1, 0.004), 0xe8e6df, 0.5, 0);
  return g.build();
}

/** Cardboard: a stack of two boxes and a flattened one leant against the wall. */
function cardboardGeo(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new Geo();
  const kraft = (k: number) => (p: V3) => new THREE.Color(0x8a6a42).multiplyScalar(k * (0.85 + 0.25 * noise3(p.x * 9, p.y * 9, p.z * 9)));
  const n = 1 + Math.floor(r() * 3);
  let y = 0;
  for (let i = 0; i < n; i++) {
    const w = 0.35 + r() * 0.3;
    const h = 0.22 + r() * 0.3;
    const d = 0.3 + r() * 0.25;
    const k = 0.85 + r() * 0.3;
    g.add(rbox(w, h, d, 0.012), M((r() - 0.5) * 0.15, y + h / 2, (r() - 0.5) * 0.1, 0, (r() - 0.5) * 0.5, 0), 0xffffff, 0.92, 0, 0, { colorFn: kraft(k) });
    g.add(BOXG, M(0, y + h + 0.001, 0, 0, (r() - 0.5) * 0.5, 0, 0.05, 0.004, d * 1.01), 0xb69a6a, 0.5, 0);
    y += h;
  }
  // Flattened boxes against the wall behind.
  const fw = 0.6 + r() * 0.4;
  g.add(rbox(fw, 0.9 + r() * 0.3, 0.02, 0.005), M(0.35, 0.48, -0.22, -0.12, 0.1, 0), 0xffffff, 0.92, 0, 0, { colorFn: kraft(0.9) });
  return g.build();
}

/** Steel dumpster with two plastic lids and fork pockets. */
function dumpsterGeo(): THREE.BufferGeometry {
  const g = new Geo();
  const P = 0xffffff;
  const W = 1.85;
  const D = 1.05;
  const shape = new THREE.Shape();
  // Side profile (z, y): sloped front.
  shape.moveTo(-D / 2, 0.15);
  shape.lineTo(D / 2 - 0.2, 0.15);
  shape.lineTo(D / 2, 1.2);
  shape.lineTo(-D / 2, 1.2);
  shape.lineTo(-D / 2, 0.15);
  const body = new THREE.ExtrudeGeometry(shape, { depth: W, bevelEnabled: false });
  body.translate(0, 0, -W / 2);
  body.rotateY(-Math.PI / 2);
  g.add(body, M(), P, 0.6, 0.35, 1);
  for (const s of [-1, 1]) g.add(BOXG, M(s * 0.55, 0.8, 0.12, 0, 0, 0, 0.3, 0.14, D * 0.98), P, 0.55, 0.35, 1);
  // Lids: black plastic, one propped open.
  g.add(rbox(W / 2 - 0.02, 0.04, D + 0.08, 0.015), M(-W / 4, 1.23, 0), 0x16181a, 0.45, 0);
  g.add(rbox(W / 2 - 0.02, 0.04, D + 0.08, 0.015), M(W / 4, 1.42, -0.32, -0.6, 0, 0), 0x16181a, 0.45, 0);
  g.add(lump(9, 0.32, 0.6, false), M(W / 4, 1.05, 0.05), 0x1c1e20, 0.3, 0);
  for (const sx of [-0.8, 0.8]) for (const sz of [-0.4, 0.4]) g.add(cyl(0.07, 0.07, 0.05, 10), M(sx, 0.08, sz, 0, 0, Math.PI / 2), 0x151515, 0.8, 0);
  return g.build();
}

/** A stack of wooden pallets, or slatted crates. */
function palletGeo(n: number, seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new Geo();
  const wood = (k: number) => (p: V3) => new THREE.Color(0x9a7a52).multiplyScalar(k * (0.8 + 0.3 * noise3(p.x * 12, p.y * 30, p.z * 3)));
  for (let i = 0; i < n; i++) {
    const y = i * 0.145;
    const off = (r() - 0.5) * 0.08;
    const k = 0.75 + r() * 0.35;
    const ry = (r() - 0.5) * 0.08;
    for (let s = 0; s < 7; s++) g.add(BOXG, M(off, y + 0.135, -0.5 + s * 0.1667, 0, ry, 0, 1.2, 0.02, 0.1), 0xffffff, 0.9, 0, 0, { colorFn: wood(k) });
    for (const x of [-0.55, 0, 0.55]) g.add(BOXG, M(off + x, y + 0.065, 0, 0, ry, 0, 0.1, 0.09, 1.0), 0xffffff, 0.9, 0, 0, { colorFn: wood(k * 0.9) });
    for (const z of [-0.45, 0.45]) g.add(BOXG, M(off, y + 0.011, z, 0, ry, 0, 1.2, 0.022, 0.1), 0xffffff, 0.9, 0, 0, { colorFn: wood(k) });
  }
  return g.build();
}

function crateGeo(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new Geo();
  let y = 0;
  const n = 1 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const s = 0.5 + r() * 0.15;
    const k = 0.7 + r() * 0.4;
    const ry = (r() - 0.5) * 0.3;
    const plastic = r() < 0.5;
    if (plastic) {
      // Stackable plastic crates: tinted per instance, with hand holes.
      for (let j = 0; j < 3; j++) {
        g.add(rbox(0.6, 0.28, 0.4, 0.02), M(0, y + 0.14 + j * 0.28, 0, 0, ry, 0), 0xffffff, 0.55, 0, 1);
        for (const sx of [-1, 1]) g.add(BOXG, M(sx * 0.301, y + 0.22 + j * 0.28, 0, 0, ry, 0, 0.004, 0.05, 0.13), 0x111111, 0.6, 0);
      }
      y += 0.84;
      break;
    }
    for (let j = 0; j < 4; j++) g.add(BOXG, M(0, y + 0.06 + j * 0.13 * s / 0.55, 0, 0, ry, 0, s, 0.09, s), 0xa08055, 0.9, 0, 0, { colorFn: (p) => new THREE.Color(0xa08055).multiplyScalar(k * (0.8 + 0.3 * noise3(p.x * 14, p.y * 20, p.z * 14))) });
    for (const cx of [-1, 1]) for (const cz of [-1, 1]) g.add(BOXG, M(cx * s * 0.46, y + s * 0.5, cz * s * 0.46, 0, ry, 0, 0.05, s, 0.05), 0x7a5e3c, 0.9, 0);
    y += s;
  }
  return g.build();
}

/** Street-side utility cabinet (signals / telecoms), its door seams and vents. */
function cabinetGeo(): THREE.BufferGeometry {
  const g = new Geo();
  const P = 0xffffff;
  g.add(rbox(0.9, 0.08, 0.42, 0.01), M(0, 0.04, 0), 0x6e6c66, 0.85, 0);
  g.add(rbox(0.86, 1.18, 0.38, 0.025, 2), M(0, 0.67, 0), P, 0.5, 0.25, 1);
  g.add(rbox(0.92, 0.05, 0.44, 0.015), M(0, 1.28, 0), P, 0.5, 0.25, 1);
  g.add(BOXG, M(0, 0.67, 0.191, 0, 0, 0, 0.006, 1.08, 0.004), 0x111111, 0.6, 0);
  for (let k = 0; k < 5; k++) g.add(BOXG, M(0.22, 1.08 - k * 0.035, 0.191, 0, 0, 0, 0.26, 0.012, 0.004), 0x1a1a1a, 0.6, 0);
  g.add(rbox(0.04, 0.08, 0.03, 0.01), M(-0.05, 0.75, 0.2), 0x9a9c9e, 0.35, 0.8);
  return g.build();
}

/** Racing pigeon / feral pigeon, about 30 cm. Two poses: standing and pecking. */
function pigeonGeo(peck: boolean): THREE.BufferGeometry {
  const g = new Geo();
  const grey = (p: V3) => {
    const c = new THREE.Color(0x7b8088);
    if (p.y > 0.17 && !peck) c.lerp(new THREE.Color(0x4f6a5f), 0.5);
    if (p.z < -0.08) c.multiplyScalar(0.6);
    return c;
  };
  g.add(new THREE.SphereGeometry(0.075, 10, 8), M(0, 0.12, 0, peck ? 0.5 : 0.15, 0, 0, 1, 0.85, 1.55), 0xffffff, 0.75, 0, 1, { colorFn: grey });
  const hx = peck ? [0, 0.06, 0.15] : [0, 0.22, 0.09];
  g.add(new THREE.SphereGeometry(0.042, 8, 6), M(hx[0], hx[1], hx[2]), 0x5d6168, 0.7, 0, 1);
  g.add(new THREE.ConeGeometry(0.01, 0.035, 5), M(hx[0], hx[1] - 0.005, hx[2] + 0.05, Math.PI / 2 + (peck ? 0.6 : 0), 0, 0), 0x2a2522, 0.6, 0);
  g.add(rbox(0.06, 0.015, 0.11, 0.006), M(0, peck ? 0.2 : 0.14, -0.13, peck ? 0.5 : -0.2, 0, 0), 0x3b3f45, 0.7, 0, 1);
  for (const s of [-1, 1]) g.add(cyl(0.005, 0.005, 0.07, 4), M(s * 0.025, 0.035, 0), 0xa0524a, 0.6, 0);
  return g.build();
}

/** Plastic barrier unit (red and white) on two feet, 1.2 m long. Local X is its length. */
function barrierGeo(): THREE.BufferGeometry {
  const g = new Geo();
  for (const y of [0.55, 0.9]) {
    g.add(rbox(1.2, 0.18, 0.05, 0.02), M(0, y, 0), 0xc62a1f, 0.5, 0);
    for (let k = 0; k < 3; k++) g.add(BOXG, M(-0.4 + k * 0.4, y, 0.027, 0, 0, 0, 0.18, 0.17, 0.004), 0xf0eeea, 0.5, 0);
  }
  for (const x of [-0.55, 0.55]) {
    g.add(rbox(0.05, 1.0, 0.05, 0.015), M(x, 0.5, 0), 0xc62a1f, 0.5, 0);
    g.add(rbox(0.12, 0.08, 0.55, 0.03), M(x, 0.04, 0), 0x1d1d1d, 0.7, 0);
  }
  return g.build();
}

function coneGeo(): THREE.BufferGeometry {
  const g = new Geo();
  g.add(rbox(0.36, 0.035, 0.36, 0.015), M(0, 0.018, 0), 0x1a1a1a, 0.7, 0);
  g.add(cyl(0.028, 0.13, 0.68, 14), M(0, 0.37, 0), 0xe0541a, 0.45, 0);
  for (const y of [0.42, 0.58]) g.add(cyl(0.06 + (0.68 - y) * 0.15, 0.065 + (0.68 - y) * 0.15, 0.07, 14), M(0, y, 0), 0xe8e8e4, 0.35, 0.2);
  return g.build();
}

/**
 * Paper lantern: an oval of vertical bamboo gores (the ribs are darker), lacquered caps top and bottom,
 * a ring to hang it by and a silk tassel. Local origin at the hanging point.
 */
function lanternGeo(): THREE.BufferGeometry {
  const g = new Geo();
  const ribs = 14;
  const body = new THREE.SphereGeometry(1, ribs * 3, 14);
  const p = body.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const a = Math.atan2(z, x);
    const rib = Math.abs(Math.cos((a * ribs) / 2));
    // Gores bulge between the ribs; the poles are pinched into the caps.
    const k = 0.95 + 0.05 * (1 - Math.pow(rib, 6));
    const flat = Math.max(Math.abs(y), 0.0);
    p.setXYZ(i, x * k * 0.37, y * 0.4 * (1 - 0.05 * flat), z * k * 0.37);
  }
  body.computeVertexNormals();
  g.add(body, M(0, -0.42, 0), 0xffffff, 0.8, 0, 1, {
    colorFn: (pp) => {
      const a = Math.atan2(pp.z, pp.x);
      const rib = Math.pow(Math.abs(Math.cos((a * ribs) / 2)), 18);
      const band = Math.abs(pp.y + 0.42) > 0.3 ? 0.75 : 1;
      return new THREE.Color(1, 1, 1).multiplyScalar((1 - 0.6 * rib) * band);
    },
  });
  // Caps (dark lacquer with a gold rim), hanging ring, tassel.
  for (const [y, s] of [[-0.04, 1], [-0.8, -1]] as const) {
    g.add(cyl(0.13, 0.155, 0.07, 16), M(0, y, 0, s < 0 ? Math.PI : 0, 0, 0), 0x1b1512, 0.45, 0.1);
    g.add(new THREE.TorusGeometry(0.145, 0.008, 4, 18), M(0, y - s * 0.03, 0, Math.PI / 2, 0, 0), 0xb08a3a, 0.35, 0.7);
  }
  g.add(new THREE.TorusGeometry(0.03, 0.006, 4, 10), M(0, 0.03, 0), 0x2a2420, 0.5, 0.3);
  g.add(new THREE.SphereGeometry(0.03, 8, 6), M(0, -0.86, 0), 0xb08a3a, 0.4, 0.5);
  const strand = cyl(0.004, 0.006, 0.28, 4);
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    g.add(strand, M(Math.cos(a) * 0.018, -1.0, Math.sin(a) * 0.018, Math.sin(a) * 0.08, 0, Math.cos(a) * 0.08), 0xffffff, 0.7, 0, 1);
  }
  return g.build();
}

/** Lantern paper: diffuse by day with light coming through, glowing from a bulb inside at night. */
function lanternMaterial(uNight: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLNight = uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aRM;\nattribute float aTint;\nvarying float vLTint;\nvarying vec3 vLLocal;')
      .replace(
        '#include <color_vertex>',
        `vColor = vec4(1.0);
        vColor.rgb *= color;
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, aTint);
        #endif
        vLTint = aTint;
        vLLocal = position;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uLNight;\nvarying float vLTint;\nvarying vec3 vLLocal;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          // Paper (tinted parts) glows; brightest round the bulb in the middle, ribs and caps stay dark.
          float paper = step(0.5, vLTint) * step(-0.8, vLLocal.y) * step(vLLocal.y, -0.04);
          vec3 vd = normalize(vViewPosition);
          float thru = 0.55 + 0.45 * abs(dot(normalize(vNormal), vd));
          float core = 1.0 - smoothstep(0.0, 0.4, abs(vLLocal.y + 0.42));
          float glow = mix(0.06, 2.4, smoothstep(0.15, 0.6, uLNight)) * thru * (0.55 + 0.6 * core);
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.82, 0.6) * glow * paper;
        }`,
      );
  };
  m.customProgramCacheKey = () => 'clutter-lantern';
  return m;
}

/** Fly-posters: an atlas of original, generic event bills, aged (faded, torn corners, stains). */
const POSTER_COLS = 4;
const POSTER_ROWS = 3;
function posterAtlas(): THREE.CanvasTexture {
  const W = 1024;
  const H = 1023;
  const [c, g] = canvas(W, H);
  const r = rng(41);
  const words = ['LIVE', 'SALE', 'OPEN MIC', 'BASS', 'NIGHT', 'RAVE', 'CIRCUS', 'ROOMS', 'JAZZ', 'LOST CAT', 'FLEA MKT', 'DRUMS'];
  const pal = [['#e63946', '#f1faee', '#1d3557'], ['#ffb703', '#023047', '#fb8500'], ['#2a9d8f', '#e9c46a', '#264653'], ['#f4f1de', '#e07a5f', '#3d405b'], ['#111111', '#f2e94e', '#ff4d6d'], ['#8ecae6', '#219ebc', '#fefae0']];
  const cw = W / POSTER_COLS;
  const ch = H / POSTER_ROWS;
  for (let k = 0; k < POSTER_COLS * POSTER_ROWS; k++) {
    const x = (k % POSTER_COLS) * cw;
    const y = Math.floor(k / POSTER_COLS) * ch;
    const p = pal[k % pal.length];
    g.save();
    g.beginPath();
    g.rect(x + 2, y + 2, cw - 4, ch - 4);
    g.clip();
    g.fillStyle = p[1];
    g.fillRect(x, y, cw, ch);
    // A big shape and blocky type.
    g.fillStyle = p[0];
    if (k % 3 === 0) {
      g.beginPath();
      g.arc(x + cw * (0.3 + r() * 0.4), y + ch * 0.4, cw * (0.25 + r() * 0.15), 0, Math.PI * 2);
      g.fill();
    } else if (k % 3 === 1) {
      g.fillRect(x, y + ch * 0.15, cw, ch * 0.35);
    } else {
      for (let s = 0; s < 6; s++) g.fillRect(x + r() * cw, y + r() * ch * 0.6, cw * 0.15, ch * 0.4);
    }
    g.fillStyle = p[2];
    g.textAlign = 'center';
    g.font = `bold ${k % 2 ? 54 : 44}px Impact, "Arial Black", Arial, sans-serif`;
    g.fillText(words[k], x + cw / 2, y + ch * 0.72, cw - 20);
    g.font = '16px Arial, sans-serif';
    for (let l = 0; l < 3; l++) g.fillRect(x + 30, y + ch * 0.8 + l * 14, (cw - 60) * (0.5 + r() * 0.5), 6);
    // Age: faded, stained, a torn corner (shows the wall: dark grey).
    g.fillStyle = `rgba(230,220,190,${0.15 + r() * 0.25})`;
    g.fillRect(x, y, cw, ch);
    for (let s = 0; s < 6; s++) {
      g.fillStyle = `rgba(90,70,40,${0.05 + r() * 0.1})`;
      g.beginPath();
      g.ellipse(x + r() * cw, y + r() * ch, 10 + r() * 40, 8 + r() * 30, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#3a3a38';
    g.beginPath();
    const tx = x + (r() < 0.5 ? 0 : cw);
    const ty = y + (r() < 0.5 ? 0 : ch);
    g.moveTo(tx, ty);
    g.lineTo(tx + (tx > x ? -1 : 1) * (20 + r() * 50), ty);
    g.lineTo(tx, ty + (ty > y ? -1 : 1) * (20 + r() * 60));
    g.fill();
    g.restore();
  }
  return tex(c);
}
const posterCell = (k: number): number[] => {
  const i = k % (POSTER_COLS * POSTER_ROWS);
  return [(i % POSTER_COLS) / POSTER_COLS, 1 - (Math.floor(i / POSTER_COLS) + 1) / POSTER_ROWS, 1 / POSTER_COLS, 1 / POSTER_ROWS];
};

/** Billboard art: 2 x 4 landscape cells of original, generic adverts. */
function billboardAtlas(): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 1024);
  const r = rng(77);
  const ads: [string, string, string, string][] = [
    ['SUMMER SALE', 'everything must go', '#f4a261', '#1d3557'], ['NEW MENU', 'now serving all night', '#e63946', '#f1faee'],
    ['LIVE TONIGHT', 'the harbour sessions', '#2b2d42', '#ffd166'], ['OPEN 24H', 'pharmacy & grocery', '#06d6a0', '#073b4c'],
    ['FLY WEST', 'daily flights from the bay', '#118ab2', '#ffffff'], ['RADIO 98', 'more music, less talk', '#ef476f', '#ffffff'],
    ['GRAND OPENING', 'fourth street market', '#ffbe0b', '#3a0ca3'], ['CALL NOW', 'injured? we fight for you', '#264653', '#e9c46a'],
  ];
  ads.forEach(([big, small, bg, fg], k) => {
    const x = (k % 2) * 512;
    const y = Math.floor(k / 2) * 256;
    g.fillStyle = bg;
    g.fillRect(x, y, 512, 256);
    g.fillStyle = fg;
    g.globalAlpha = 0.25;
    g.beginPath();
    g.arc(x + 380 + r() * 80, y + 128, 90 + r() * 60, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
    g.font = 'bold 64px Impact, "Arial Black", Arial, sans-serif';
    g.textBaseline = 'middle';
    g.fillText(big, x + 28, y + 110, 456);
    g.font = '28px Arial, sans-serif';
    g.fillText(small, x + 32, y + 180, 440);
    // Sun-faded with streaks of grime from the top edge.
    g.fillStyle = 'rgba(240,230,210,0.12)';
    g.fillRect(x, y, 512, 256);
    for (let i = 0; i < 12; i++) {
      g.fillStyle = `rgba(40,35,30,${0.04 + r() * 0.08})`;
      g.fillRect(x + r() * 512, y, 4 + r() * 10, 40 + r() * 140);
    }
    g.strokeStyle = '#1a1a1a';
    g.lineWidth = 6;
    g.strokeRect(x + 3, y + 3, 506, 250);
  });
  return tex(c);
}
const billboardCell = (k: number): number[] => [(k % 2) / 2, 1 - (Math.floor(k / 2) + 1) / 4, 0.5, 0.25];

/** Street-name plates for the old quarters: white enamel with black letters (Westgate), blue with white (Canal Ring). */
function plateAtlas(names: string[]): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 1024);
  g.fillStyle = '#555';
  g.fillRect(0, 0, 1024, 1024);
  names.slice(0, 64).forEach((name, k) => {
    const x = (k % 4) * 256;
    const y = Math.floor(k / 4) * 64;
    const blue = k >= 32;
    g.fillStyle = blue ? '#f2f2ee' : '#1a1a1a';
    g.fillRect(x + 2, y + 2, 252, 60);
    g.fillStyle = blue ? '#1e4b8f' : '#f4f2ea';
    g.fillRect(x + 6, y + 6, 244, 52);
    g.fillStyle = blue ? '#f4f4f0' : '#141414';
    g.font = `bold 30px ${blue ? 'Arial' : 'Georgia, "Times New Roman", serif'}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(name.toUpperCase(), x + 128, y + 33, 228);
    // Rust weeping from the screws.
    g.fillStyle = 'rgba(120,60,20,0.35)';
    for (const sx of [14, 242]) g.fillRect(x + sx - 2, y + 32, 4, 22);
  });
  return tex(c);
}
const plateCell = (k: number): number[] => [((k % 4) * 256) / 1024, 1 - ((Math.floor(k / 4) + 1) * 64) / 1024, 256 / 1024, 64 / 1024];

export interface ClutterOptions {
  hard: THREE.Material;
  uNight: { value: number };
  registry: Map<number, PropInstance[]>;
  /** Shared chunks for the levels that cast no shadow (streetHD FarPacker). */
  far?: FarPacker;
}

export function buildStreetClutter(city: City, o: ClutterOptions): THREE.Group {
  const group = new THREE.Group();
  const { hard } = o;
  const NEAR = 130;
  const bags = [1, 2, 3].map((s) => new Batch([[bagGeo(s), 0], [null, NEAR]], hard, true));
  const wheelie = [false, true].map((op) => new Batch([[wheelieGeo(op), 0], [null, NEAR + 30]], hard, true));
  const cardboard = [5, 8, 13].map((s) => new Batch([[cardboardGeo(s), 0], [null, NEAR]], hard, true));
  const dumpster = new Batch([[dumpsterGeo(), 0], [null, 220]], hard, true);
  const pallets = [[3, 1], [5, 2], [1, 3]].map(([n, s]) => new Batch([[palletGeo(n, s), 0], [null, 180]], hard, true));
  const crates = [4, 7].map((s) => new Batch([[crateGeo(s), 0], [null, 180]], hard, true));
  const cabinet = new Batch([[cabinetGeo(), 0], [null, 200]], hard, true);
  const pigeons = [false, true].map((pk) => new Batch([[pigeonGeo(pk), 0], [null, 55]], hard, false));
  const barrier = new Batch([[barrierGeo(), 0], [null, 200]], hard, true);
  const cones = new Batch([[coneGeo(), 0], [null, 200]], hard, true);
  const bikes = new Batch([[(() => {
    const g = new Geo();
    addBicycle(g, 0, new THREE.Color(0xffffff));
    // Tint the frame only: the bicycle's frame was added with the instance colour slot.
    const gg = g.build();
    const tint = gg.attributes.aTint as THREE.BufferAttribute;
    const col = gg.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < tint.count; i++) if (col.getX(i) > 0.99 && col.getY(i) > 0.99 && col.getZ(i) > 0.99) tint.setX(i, 1);
    return gg;
  })(), 0], [null, 150]], hard, true);
  const posterMat = signMaterial(posterAtlas());
  // Rooftop billboards: their faces glow at night.
  const billboards = new Batch([[new THREE.PlaneGeometry(1, 1), 0], [null, 900]], signMaterial(billboardAtlas(), { uNight: o.uNight, night: 1.3 }), false, 'aCell', 4);
  const posterGeo = new THREE.PlaneGeometry(0.6, 0.84);
  const posters = new Batch([[posterGeo, 0], [null, 160]], posterMat, false, 'aCell', 4);
  const plateNames: string[] = [];
  const plateIdx = new Map<string, number>();
  const plateMat = signMaterial(plateAtlas(plateNames));
  const plates = new Batch([[new THREE.PlaneGeometry(0.75, 0.19), 0], [null, 120]], plateMat, false, 'aCell', 4);
  const soil = new Batch([[(() => {
    const g = new Geo();
    g.add(new THREE.PlaneGeometry(1, 1, 6, 12).rotateX(-Math.PI / 2), M(), 0xffffff, 0.95, 0, 1, { colorFn: (p) => new THREE.Color(1, 1, 1).multiplyScalar(0.7 + 0.5 * noise3(p.x * 9, 0, p.z * 9)) });
    return g.build();
  })(), 0], [null, 200]], hard, false);
  const heaps = new Batch([[(() => {
    const g = new Geo();
    g.add(lump(3, 0.6, 0.45, false), M(), 0x5a4733, 0.95, 0);
    return g.build();
  })(), 0], [null, 200]], hard, true);

  const doors = city.buildings.map((b) => b.door);
  const stops = busStops(city);
  const metro = metroStations(city);
  // Coarse 8 m grids so the proximity tests stay cheap.
  const grid = (pts: { x: number; z: number }[]) => {
    const m = new Map<string, { x: number; z: number }[]>();
    for (const p of pts) {
      const k = `${Math.floor(p.x / 8)},${Math.floor(p.z / 8)}`;
      let l = m.get(k);
      if (!l) m.set(k, (l = []));
      l.push(p);
    }
    return (x: number, z: number, r: number) => {
      for (let i = Math.floor((x - r) / 8); i <= Math.floor((x + r) / 8); i++)
        for (let j = Math.floor((z - r) / 8); j <= Math.floor((z + r) / 8); j++)
          for (const p of m.get(`${i},${j}`) ?? []) if (Math.hypot(p.x - x, p.z - z) < r) return true;
      return false;
    };
  };
  const nearProp = grid(city.props);
  const nearDoor = grid(doors);
  const clearSpot = (x: number, z: number) =>
    !city.isOnRoad(x, z) && !city.waterAt(x, z) && !nearProp(x, z, 1.1) &&
    !stops.some((s) => Math.hypot(s.sx - x, s.sz - z) < 3.5) && !metro.some((m) => Math.hypot(m.x - x, m.z - z) < 4);

  /** Frame along a building's door wall: s along the wall from the door, off out from the wall. */
  interface WallFrame { b: Building; fx: number; fz: number; tx: number; tz: number; s0: number; s1: number; at(s: number, off: number): [number, number] }
  const frameOf = (b: Building): WallFrame => {
    const d = b.door;
    const fx = Math.sin(d.facing);
    const fz = Math.cos(d.facing);
    const tx = fz;
    const tz = -fx;
    const span = (a: number, c: number, t: number) => [(a) * t, (c) * t].sort((u, v) => u - v);
    const [s0, s1] = Math.abs(tx) > Math.abs(tz) ? span(b.box.minX - d.x, b.box.maxX - d.x, Math.sign(tx)) : span(b.box.minZ - d.z, b.box.maxZ - d.z, Math.sign(tz));
    return { b, fx, fz, tx, tz, s0, s1, at: (s, off) => [d.x + tx * s + fx * off, d.z + tz * s + fz * off] };
  };
  /** A spot against the wall: there is wall behind it, it is on the pavement and clear of doors and props. */
  const wallSpot = (w: WallFrame, s: number, off: number, doorClear = 1.4): [number, number] | null => {
    if (s < w.s0 + 0.5 || s > w.s1 - 0.5) return null;
    const [x, z] = w.at(s, off);
    const [bx, bz] = w.at(s, -1.2);
    if (city.buildingAt(bx, bz) < 0) return null;
    if (nearDoor(x, z, doorClear) || !clearSpot(x, z)) return null;
    return [x, z];
  };
  const place = (batch: Batch, w: WallFrame, x: number, z: number, rot: number, color: number | THREE.Color, s = 1, extra?: number[]) => {
    const y = city.groundHeight(x, z);
    batch.add(M(x, y, z, 0, w.b.door.facing + rot, 0, s), color, -1, extra);
  };

  const BAG_COLS = [0x15171a, 0x15171a, 0x1d2a20, 0x4a4f55, 0x9da3a8, 0x23324f];
  const BIN_COLS = [0x2f5d36, 0x274a80, 0x1e2022, 0x55595c, 0x5b3d24, 0x6b2a2a];
  const CRATE_COLS = [0x1f4f9a, 0xb3261e, 0x2f7a3a, 0x3a3d40];
  const CAB_COLS = [0x2c4a35, 0x3d5242, 0x8b8d84, 0x5d6a6e];
  const LOUD = new Set(['store', 'diner', 'club', 'boutique', 'gunstore']);
  const OLD = new Set(['westgate', 'canals', 'lantern', 'harbor', 'coral', 'heights']);

  city.buildings.forEach((b, bi) => {
    if (b.height < 3) return;
    const w = frameOf(b);
    const r = rng(bi * 2654435761 + 17);
    const district = b.district;
    const kind = b.interior;
    const side = r() < 0.5 ? -1 : 1;
    // Rubbish out for collection: bags piled by commercial doors, bins by homes.
    const roll = r();
    if (LOUD.has(kind) ? roll < 0.75 : roll < 0.45) {
      const s = side * (1.6 + r() * 1.6);
      const spot = wallSpot(w, s, 0.45);
      if (spot) {
        if (LOUD.has(kind) || kind === 'warehouse' || r() < 0.4) {
          const n = 2 + Math.floor(r() * 5);
          for (let k = 0; k < n; k++) {
            const ds = (r() - 0.5) * 1.1;
            const off = 0.32 + r() * 0.45;
            const sp = wallSpot(w, s + ds, off, 1.2);
            if (!sp) continue;
            const y = city.groundHeight(sp[0], sp[1]) + (k > 3 ? 0.25 : 0);
            const sc = 0.75 + r() * 0.45;
            bags[k % 3].add(M(sp[0], y, sp[1], (r() - 0.5) * 0.4, r() * 6.28, (r() - 0.5) * 0.4, sc, sc * (0.85 + r() * 0.3), sc), BAG_COLS[Math.floor(r() * BAG_COLS.length)]);
          }
          if (r() < 0.5) {
            const sp = wallSpot(w, s + side * 1.2, 0.35);
            if (sp) place(cardboard[Math.floor(r() * 3)], w, sp[0], sp[1], (r() - 0.5) * 0.3, 0xffffff);
          }
        } else {
          const n = 1 + Math.floor(r() * 3);
          for (let k = 0; k < n; k++) {
            const sp = wallSpot(w, s + side * k * 0.68, 0.42);
            if (!sp) break;
            place(wheelie[r() < 0.25 ? 1 : 0], w, sp[0], sp[1], (r() - 0.5) * 0.15, BIN_COLS[Math.floor(r() * BIN_COLS.length)]);
          }
        }
      }
    }
    // Dumpsters behind diners, clubs and warehouses, and in the working districts.
    if ((kind === 'diner' || kind === 'club' || kind === 'warehouse' || district === 'harbor' || district === 'strip') && r() < 0.35) {
      const s = -side * (3.2 + r() * 2.5);
      const sp = wallSpot(w, s, 0.6, 2.4);
      if (sp && wallSpot(w, s - 0.9, 0.6, 2.4) && wallSpot(w, s + 0.9, 0.6, 2.4)) place(dumpster, w, sp[0], sp[1], 0, [0x2f5a3a, 0x24468a, 0x3a3c3e, 0x7a2e22][Math.floor(r() * 4)]);
    }
    // Pallets and crates at the warehouses and the docks.
    if (kind === 'warehouse' || district === 'harbor') {
      const n = 1 + Math.floor(r() * 3);
      for (let k = 0; k < n; k++) {
        const s = (r() < 0.5 ? -1 : 1) * (2.2 + r() * 4);
        const sp = wallSpot(w, s, 0.65, 1.8);
        if (!sp) continue;
        if (r() < 0.55) place(pallets[Math.floor(r() * 3)], w, sp[0], sp[1], Math.PI / 2 + (r() - 0.5) * 0.2, 0xffffff);
        else place(crates[Math.floor(r() * 2)], w, sp[0], sp[1], (r() - 0.5) * 0.4, CRATE_COLS[Math.floor(r() * 4)]);
      }
    }
    // A utility cabinet with posters on it, a bicycle leant against the wall.
    if (r() < (OLD.has(district) ? 0.18 : 0.1)) {
      const s = (r() < 0.5 ? -1 : 1) * (2.5 + r() * 3);
      const sp = wallSpot(w, s, 0.24);
      if (sp) {
        place(cabinet, w, sp[0], sp[1], 0, CAB_COLS[Math.floor(r() * 4)]);
        const y = city.groundHeight(sp[0], sp[1]);
        const n = 1 + Math.floor(r() * 2);
        for (let k = 0; k < n; k++) {
          const lx = (k - (n - 1) / 2) * 0.32 + (r() - 0.5) * 0.1;
          posters.add(M(sp[0] + w.tx * lx + w.fx * 0.197, y + 0.78 + r() * 0.15, sp[1] + w.tz * lx + w.fz * 0.197, 0, b.door.facing, (r() - 0.5) * 0.12, 0.55 + r() * 0.2), 0xffffff, -1, posterCell(Math.floor(r() * 12)));
        }
      }
    }
    if (r() < (district === 'canals' ? 0.5 : OLD.has(district) ? 0.16 : 0.07)) {
      const n = district === 'canals' ? 1 + Math.floor(r() * 3) : 1;
      const s0 = (r() < 0.5 ? -1 : 1) * (1.8 + r() * 3);
      for (let k = 0; k < n; k++) {
        const s = s0 + k * 0.55 * Math.sign(s0);
        const sp = wallSpot(w, s, 0.3, 1.1);
        if (!sp) break;
        const y = city.groundHeight(sp[0], sp[1]);
        bikes.add(M(sp[0], y, sp[1], 0, b.door.facing + Math.PI / 2 + (r() - 0.5) * 0.1, -0.2 - r() * 0.08), new THREE.Color().setHSL(r(), 0.35 + r() * 0.3, 0.18 + r() * 0.3));
      }
    }
  });

  // Hoardings and scaffolding on a few buildings (only where the door wall is long enough).
  const scaffold = new Geo();
  const boards = new Geo();
  const hoard = new Geo();
  let nScaf = 0;
  let nHoard = 0;
  city.buildings.forEach((b, bi) => {
    const hv = h2(bi, 911);
    const w = frameOf(b);
    if (w.s1 - w.s0 < 7 || b.height < 6) return;
    const old = OLD.has(b.district);
    if (hv < (old ? 0.045 : 0.02) && nScaf < 40) {
      nScaf++;
      const top = Math.min(b.height - 0.5, 14);
      const lifts = Math.max(2, Math.floor(top / 2));
      const pipe = cyl(0.024, 0.024, 1, 6);
      const steel = 0x8e9296;
      const y0 = city.groundHeight(b.door.x, b.door.z);
      const pt = (s: number, off: number, y: number) => {
        const [x, z] = w.at(s, off);
        return V(x, y0 + y, z);
      };
      const bar = (a: V3, c: V3) => {
        const d = c.clone().sub(a);
        const L = d.length();
        const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize());
        scaffold.add(pipe, new THREE.Matrix4().compose(a.clone().add(c).multiplyScalar(0.5), q, V(1, L, 1)), steel, 0.45, 0.7);
      };
      const sA = w.s0 + 0.3;
      const sB = w.s1 - 0.3;
      const bays = Math.max(2, Math.round((sB - sA) / 2.2));
      for (let i = 0; i <= bays; i++) {
        const s = sA + ((sB - sA) * i) / bays;
        for (const off of [0.3, 1.3]) {
          bar(pt(s, off, 0), pt(s, off, top + 1));
          scaffold.add(BOXG, M(...pt(s, off, 0.01).toArray(), 0, 0, 0, 0.15, 0.02, 0.15), 0x6a6d70, 0.6, 0.5);
        }
      }
      for (let l = 1; l <= lifts; l++) {
        const y = l * 2 + 0.2;
        for (const off of [0.3, 1.3]) bar(pt(sA, off, y), pt(sB, off, y));
        bar(pt(sA, 1.3, y + 1), pt(sB, 1.3, y + 1));
        // Boards on each lift and a toe board.
        const [cx, cz] = w.at((sA + sB) / 2, 0.8);
        boards.add(BOXG, M(cx, y0 + y + 0.05, cz, 0, b.door.facing, 0, sB - sA, 0.05, 1.0), 0x9b8a6a, 0.9, 0);
        const [tx2, tz2] = w.at((sA + sB) / 2, 1.33);
        boards.add(BOXG, M(tx2, y0 + y + 0.15, tz2, 0, b.door.facing, 0, sB - sA, 0.15, 0.03), 0x8a7a5c, 0.9, 0);
      }
      for (let i = 0; i < bays; i++) {
        const s = sA + ((sB - sA) * i) / bays;
        const s2 = sA + ((sB - sA) * (i + 1)) / bays;
        if (i % 2 === 0) bar(pt(s, 1.3, 2.2), pt(s2, 1.3, Math.min(top, 2.2 + 2 * Math.ceil(lifts / 2))));
        for (let l = 1; l <= lifts; l++) bar(pt(s, 0.3, l * 2 + 0.2), pt(s, 1.3, l * 2 + 0.2));
      }
    } else if (hv > 1 - (old ? 0.04 : 0.025) && nHoard < 40) {
      // Plywood hoarding flat against the ground floor either side of the door, plastered in posters.
      nHoard++;
      const paint = [0x2b3a2e, 0x1b1c1e, 0xc9c3b5, 0xa98c63][Math.floor(h2(bi, 3) * 4)];
      const y0 = city.groundHeight(b.door.x, b.door.z);
      for (const [a, c] of [[w.s0 + 0.2, -1.1], [1.1, w.s1 - 0.2]] as const) {
        if (c - a < 1) continue;
        const [cx, cz] = w.at((a + c) / 2, 0.1);
        hoard.add(BOXG, M(cx, y0 + 1.2, cz, 0, b.door.facing, 0, c - a, 2.4, 0.04), paint, 0.85, 0);
        for (let s = a + 0.4; s < c - 0.4; s += 0.62) {
          if (h2(bi * 31 + Math.round(s * 10), 7) < 0.25) continue;
          const [px, pz] = w.at(s, 0.125);
          posters.add(M(px, y0 + 1.15 + (h2(bi, Math.round(s * 10)) - 0.5) * 0.2, pz, 0, b.door.facing, (h2(bi, Math.round(s * 7)) - 0.5) * 0.05, 1), 0xffffff, -1, posterCell(Math.floor(h2(bi, Math.round(s * 13)) * 12)));
        }
      }
    }
  });
  if (scaffold.pos.length) {
    const m = new THREE.Mesh(scaffold.build(), hard);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  if (boards.pos.length) {
    const m = new THREE.Mesh(boards.build(), hard);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  if (hoard.pos.length) {
    const m = new THREE.Mesh(hoard.build(), hard);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }

  // Road works on the pavement: a dug-up strip by the kerb behind barriers, cones in the gutter.
  city.blocks.forEach((k, ki) => {
    if (k.park || k.lake || h2(ki, 555) > 0.1) return;
    const faces: [number, number, number, number][] = [
      [k.box.maxX, (k.box.minZ + k.box.maxZ) / 2, 1, 0],
      [k.box.minX, (k.box.minZ + k.box.maxZ) / 2, -1, 0],
      [(k.box.minX + k.box.maxX) / 2, k.box.maxZ, 0, 1],
      [(k.box.minX + k.box.maxX) / 2, k.box.minZ, 0, -1],
    ];
    const [ex, ez, nx, nz] = faces[Math.floor(h2(ki, 9) * 4)];
    const ax = -nz;
    const az = nx;
    const sh = (h2(ki, 12) - 0.5) * 20;
    const cx = ex + ax * sh - nx * 1.0;
    const cz = ez + az * sh - nz * 1.0;
    if (!city.isOnRoad(ex + ax * sh + nx * 1.5, ez + az * sh + nz * 1.5)) return;
    for (let t = -2.2; t <= 2.2; t += 1.1) if (!clearSpot(cx + ax * t, cz + az * t) || nearProp(cx + ax * t, cz + az * t, 2)) return;
    const y = city.groundHeight(cx, cz);
    const rot = Math.atan2(ax, az);
    soil.add(M(cx, y + 0.02, cz, 0, rot, 0, 1.1, 1, 3.2), 0x2e251c);
    heaps.add(M(cx - nx * 0.9 + ax * 2.2, y, cz - nz * 0.9 + az * 2.2, 0, h2(ki, 4) * 6, 0, 1, 1, 1), 0xffffff);
    // Barriers: along the inner side and across both ends.
    for (const t of [-1.2, 0, 1.2]) barrier.add(M(cx - nx * 0.75 + ax * t, y, cz - nz * 0.75 + az * t, 0, rot + Math.PI / 2, 0), 0xffffff);
    for (const t of [-1.9, 1.9]) barrier.add(M(cx + ax * t, y, cz + az * t, 0, rot, 0), 0xffffff);
    for (const t of [-2.4, -0.8, 0.8, 2.4]) {
      const gx = ex + ax * sh + nx * 0.3 + ax * t;
      const gz = ez + az * sh + nz * 0.3 + az * t;
      cones.add(M(gx, city.groundHeight(gx, gz), gz, 0, t, 0), 0xffffff);
    }
  });

  // Pigeons: round benches and in the pedestrian streets.
  const flock = (x: number, z: number, n: number, seed: number) => {
    const r = rng(seed);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * 1.6;
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      if (city.isOnRoad(px, pz) || city.buildingAt(px, pz) >= 0 || city.waterAt(px, pz)) continue;
      const sc = 0.9 + r() * 0.25;
      pigeons[r() < 0.4 ? 1 : 0].add(M(px, city.groundHeight(px, pz), pz, 0, r() * 6.28, 0, sc), new THREE.Color().setHSL(0.6, 0.05, 0.35 + r() * 0.35));
    }
  };
  city.props.forEach((p, pi) => {
    if (p.kind === 'bench' && h2(pi, 77) < 0.35) flock(p.x + Math.sin(p.rot) * 1.4, p.z + Math.cos(p.rot) * 1.4, 3 + Math.floor(h2(pi, 3) * 6), pi);
  });
  city.closedAreas().forEach((a, ai) => {
    if (a.kind !== 'plaza') return;
    for (let k = 0; k < 2; k++) flock(a.box.minX + (a.box.maxX - a.box.minX) * h2(ai, k), a.box.minZ + (a.box.maxZ - a.box.minZ) * h2(ai, k + 9), 5 + Math.floor(h2(ai, k + 3) * 6), ai * 7 + k);
  });

  // Litter bins: some overflowing (a bag stuffed in the top), some with a bag dumped beside them.
  city.props.forEach((p, pi) => {
    if (p.kind !== 'bin') return;
    const gy = city.groundHeight(p.x, p.z);
    const hv = h2(pi, 61);
    if (hv < 0.35) bags[pi % 3].add(M(p.x, gy + 0.72, p.z, (h2(pi, 2) - 0.5) * 0.5, h2(pi, 3) * 6.28, (h2(pi, 4) - 0.5) * 0.5, 0.62, 0.55, 0.62), BAG_COLS[pi % BAG_COLS.length], pi);
    if (hv > 0.85) {
      const a = p.rot + Math.PI + (h2(pi, 6) - 0.5) * 1.2;
      const bx = p.x + Math.sin(a) * 0.55;
      const bz = p.z + Math.cos(a) * 0.55;
      if (!city.isOnRoad(bx, bz)) bags[(pi + 1) % 3].add(M(bx, city.groundHeight(bx, bz), bz, 0, h2(pi, 7) * 6.28, 0, 0.8), BAG_COLS[(pi + 2) % BAG_COLS.length], pi);
    }
  });

  // Bicycles chained to lamp posts (they fall with the post when it is knocked down).
  city.props.forEach((p, pi) => {
    if (p.kind !== 'lamp' || h2(pi, 31) > 0.12) return;
    const d = city.districtAt(p.x, p.z).id;
    if (d === 'palmcrest' || d === 'strip') return;
    const ax = Math.cos(p.rot);
    const az = -Math.sin(p.rot);
    const s = h2(pi, 5) < 0.5 ? -1 : 1;
    // Parallel to the kerb on the pavement side of the post, leant against it.
    const bx = p.x + ax * s * 0.15 - Math.sin(p.rot) * 0.3;
    const bz = p.z + az * s * 0.15 - Math.cos(p.rot) * 0.3;
    if (city.isOnRoad(bx, bz)) return;
    bikes.add(M(bx, city.groundHeight(bx, bz), bz, 0, p.rot + Math.PI / 2 + (s > 0 ? 0 : Math.PI), 0.14 * s), new THREE.Color().setHSL(h2(pi, 8), 0.4, 0.2 + h2(pi, 9) * 0.3), pi);
  });

  // Street-name plates on the corner buildings of Westgate and the Canal Ring.
  const cornerPlate = (axis: 'x' | 'z', ri: number, blue: boolean) => {
    const name = streetName(city, axis, ri);
    const key = `${blue ? 'b' : 'w'}|${name}`;
    let idx = plateIdx.get(key);
    if (idx === undefined) {
      const base = blue ? 32 : 0;
      const used = [...plateIdx.values()].filter((v) => (v >= 32) === blue).length;
      if (used >= 32) return null;
      idx = base + used;
      plateIdx.set(key, idx);
      while (plateNames.length <= idx) plateNames.push('');
      plateNames[idx] = name;
    }
    return idx;
  };
  for (const k of city.blocks) {
    if (k.park || (k.district !== 'westgate' && k.district !== 'canals')) continue;
    const blue = k.district === 'canals';
    const roadE = city.roadsX.findIndex((r) => Math.abs(r.c - r.width / 2 - k.box.maxX) < 1);
    const roadN = city.roadsZ.findIndex((r) => Math.abs(r.c - r.width / 2 - k.box.maxZ) < 1);
    const roadW = city.roadsX.findIndex((r) => Math.abs(r.c + r.width / 2 - k.box.minX) < 1);
    const roadS = city.roadsZ.findIndex((r) => Math.abs(r.c + r.width / 2 - k.box.minZ) < 1);
    const corners: [number, number, number, number, number, number][] = [
      [k.box.maxX, k.box.maxZ, -1, -1, roadE, roadN],
      [k.box.minX, k.box.minZ, 1, 1, roadW, roadS],
    ];
    for (const [cx, cz, sx, sz, rx, rz] of corners) {
      // The building at this corner: its wall facing the X road and the one facing the Z road.
      const ix = cx + sx * (SIDEWALK + 1.5);
      const iz = cz + sz * (SIDEWALK + 1.5);
      const bi = city.buildingAt(ix, iz);
      if (bi < 0) continue;
      const bb = city.buildings[bi].box;
      const wallX = sx < 0 ? bb.maxX : bb.minX;
      const wallZ = sz < 0 ? bb.maxZ : bb.minZ;
      const y = city.groundHeight(ix, iz) + 2.7;
      if (rx >= 0 && Math.abs(wallX - (cx + sx * SIDEWALK)) < 1.5) {
        const idx = cornerPlate('x', rx, blue);
        if (idx !== null) plates.add(M(wallX - sx * 0.02, y, wallZ + sz * 1.2, 0, sx < 0 ? Math.PI / 2 : -Math.PI / 2, 0), 0xffffff, -1, plateCell(idx));
      }
      if (rz >= 0 && Math.abs(wallZ - (cz + sz * SIDEWALK)) < 1.5) {
        const idx = cornerPlate('z', rz, blue);
        if (idx !== null) plates.add(M(wallX + sx * 1.2, y, wallZ - sz * 0.02, 0, sz < 0 ? 0 : Math.PI, 0), 0xffffff, -1, plateCell(idx));
      }
    }
  }
  // The atlas was drawn before the names were known: redraw it now.
  (plateMat.map as THREE.CanvasTexture).image = plateAtlas(plateNames).image;
  (plateMat.map as THREE.CanvasTexture).needsUpdate = true;

  // Billboards on a few low roofs facing the street, floodlit from below at night.
  // Struts and lamps pitch about their own (turned) axis: with M's XYZ order the pitch was about the world
  // x axis, so on east / west facing roofs the struts leaned along the wall instead of back.
  const MYX = (x: number, y: number, z: number, rx: number, ry: number, sx: number, sy: number, sz: number) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')), new THREE.Vector3(sx, sy, sz));
  const boardFrame = new Geo();
  const flood = new Geo();
  let nBoards = 0;
  const BB_DISTRICTS = new Set(['strip', 'downtown', 'coral', 'harbor', 'lantern']);
  city.buildings.forEach((b, bi) => {
    if (!BB_DISTRICTS.has(b.district) || b.height < 7 || b.height > 22 || h2(bi, 1234) > 0.07 || nBoards > 60) return;
    const w = frameOf(b);
    if (w.s1 - w.s0 < 8) return;
    nBoards++;
    const top = b.base + b.height;
    const sMid = (w.s0 + w.s1) / 2 + (h2(bi, 5) - 0.5) * (w.s1 - w.s0 - 8);
    const W = 6.5;
    const H = 3.2;
    const [cx, cz] = w.at(sMid, -2.2);
    const face = b.door.facing;
    const y0 = top + 1.6;
    billboards.add(M(cx + w.fx * 0.16, y0 + H / 2, cz + w.fz * 0.16, 0, face, 0, W, H, 1), 0xffffff, -1, billboardCell(Math.floor(h2(bi, 9) * 8)));
    boardFrame.add(BOXG, M(cx, y0 + H / 2, cz, 0, face, 0, W + 0.3, H + 0.3, 0.3), 0x6c7178, 0.6, 0.5);
    for (const s of [-W / 3, W / 3]) {
      const [lx, lz] = w.at(sMid + s, -2.5);
      boardFrame.add(BOXG, M(lx, top + 0.9, lz, 0, face, 0, 0.25, 1.8, 0.25), 0x3a3c3e, 0.6, 0.5);
      boardFrame.add(BOXG, MYX(lx - w.fx * 0.5, top + 0.9, lz - w.fz * 0.5, -0.6, face, 0.12, 2.0, 0.12), 0x3a3c3e, 0.6, 0.5);
    }
    // Catwalk and three flood lights on arms reaching out over it.
    const [kx, kz] = w.at(sMid, -1.6);
    boardFrame.add(BOXG, M(kx, y0 - 0.05, kz, 0, face, 0, W, 0.06, 0.8), 0x4a4c4e, 0.7, 0.4);
    for (const s of [-W / 3, 0, W / 3]) {
      const [lx, lz] = w.at(sMid + s, -1.0);
      boardFrame.add(BOXG, M(lx, y0 - 0.1, lz, 0, face, 0, 0.05, 0.05, 1.2), 0x222222, 0.6, 0.5);
      flood.add(BOXG, MYX(lx + w.fx * 0.55, y0 - 0.05, lz + w.fz * 0.55, 0.9, face, 0.35, 0.05, 0.2), 0xffffff, 0.5, 0);
    }
  });
  if (nBoards > 0) {
    const m = new THREE.Mesh(boardFrame.build(), hard);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    const lens = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const fm = new THREE.Mesh(flood.build(), lens);
    const day = new THREE.Color(0.3, 0.3, 0.3);
    const night = new THREE.Color(5, 4.4, 3.6);
    fm.onBeforeRender = () => lens.color.copy(day).lerp(night, THREE.MathUtils.smoothstep(o.uNight.value, 0.15, 0.6));
    group.add(fm);
  }

  // Paper lanterns across the streets of Lantern Row, on a sagging wire.
  const lanterns = new Batch([[lanternGeo(), 0], [null, 600]], lanternMaterial(o.uNight), true);
  const wire = new Geo();
  const LANT = [0xb8261b, 0xc23a1c, 0xd08a2a, 0xa31f2a, 0xe0b040];
  for (const blk of city.blocks.filter((k) => k.district === 'lantern')) {
    const road = city.roadsX.find((r) => Math.abs(r.c - r.width / 2 - blk.box.maxX) < 1);
    if (!road) continue;
    let row = 0;
    for (let z = blk.box.minZ + 8; z < blk.box.maxZ - 4; z += 11) {
      const xa = blk.box.maxX - 1;
      const xb = road.c + road.width / 2 + 1;
      // Same stations as the base lantern strings (landmarks.ts), hung 0.3 m under the wire, so on a
      // build where those are still drawn they sit hidden inside these.
      const yAt = (t: number) => city.terrain(xa + (xb - xa) * t, z) + 7 - 1.6 * 4 * t * (1 - t);
      const pts: V3[] = [];
      for (let i = 0; i <= 8; i++) pts.push(V(xa + ((xb - xa) * i) / 8, yAt(i / 8) + 0.3, z));
      wire.add(tube(pts, () => 0.009, 4), new THREE.Matrix4(), 0x141210, 0.6, 0);
      row++;
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const x = xa + (xb - xa) * t;
        const hv = h2(Math.round(blk.box.minX) + i, Math.round(z) + row);
        lanterns.add(M(x, yAt(t) + 0.27, z, (hv - 0.5) * 0.06, hv * 6.28, (h2(i, row) - 0.5) * 0.06), LANT[(i + row) % LANT.length]);
      }
    }
  }
  if (wire.pos.length) group.add(new THREE.Mesh(wire.build(), hard));

  const all: Batch[] = [billboards, ...bags, ...wheelie, ...cardboard, dumpster, ...pallets, ...crates, cabinet, ...pigeons, barrier, cones, bikes, posters, plates, soil, heaps, lanterns];
  for (const b of all) if (b.items.length) group.add(b.build(o.registry, city, 150, false, o.far ?? null));
  return group;
}
