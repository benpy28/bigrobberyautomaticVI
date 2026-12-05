import * as THREE from 'three';

/** Shared geometry & material caches so hundreds of meshes reuse GPU resources. */
export const BOX = new THREE.BoxGeometry(1, 1, 1);
export const WHEEL = new THREE.CylinderGeometry(1, 1, 1, 14).rotateZ(Math.PI / 2);
export const CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
export const SPHERE = new THREE.SphereGeometry(1, 12, 8);
export const CONE = new THREE.ConeGeometry(1, 1, 10);

const std = new Map<string, THREE.MeshStandardMaterial>();
export function mat(color: number, opts: { rough?: number; metal?: number; emissive?: number; ei?: number } = {}): THREE.MeshStandardMaterial {
  const key = `${color}|${opts.rough ?? 0.6}|${opts.metal ?? 0.1}|${opts.emissive ?? 0}|${opts.ei ?? 0}`;
  let m = std.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.rough ?? 0.6,
      metalness: opts.metal ?? 0.1,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.ei ?? 1,
    });
    std.set(key, m);
  }
  return m;
}

const basic = new Map<number, THREE.MeshBasicMaterial>();
let glowBoost = 1;

export function glow(color: number): THREE.MeshBasicMaterial {
  let m = basic.get(color);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    m.color.multiplyScalar(glowBoost);
    basic.set(color, m);
  }
  return m;
}

/**
 * Ultra: lights (sirens, lamps, neon, LEDs) become HDR-bright so the bloom pass
 * catches them. Applies to every glow material, made now or later.
 */
export function boostGlows(k: number): void {
  for (const m of basic.values()) m.color.multiplyScalar(k / glowBoost);
  glowBoost = k;
}

/** Tinted, see-through: you can see who's driving. */
export const GLASS = new THREE.MeshStandardMaterial({ color: 0x1a2436, roughness: 0.08, metalness: 0.6, transparent: true, opacity: 0.55, depthWrite: false });
export const TIRE = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });
export const RIM = new THREE.MeshStandardMaterial({ color: 0xcfd6de, roughness: 0.3, metalness: 0.8 });
export const DARK = new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.7 });
export const CHROME = new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.15, metalness: 1 });

/** Add a box mesh to a parent: centre (x,y,z), size (w,h,l). */
export function box(parent: THREE.Object3D, m: THREE.Material, x: number, y: number, z: number, w: number, h: number, l: number, cast = true): THREE.Mesh {
  const mesh = new THREE.Mesh(BOX, m);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, l);
  mesh.castShadow = cast;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}

/** A canvas texture with centred neon text (shop signs). */
export function textTexture(text: string, color: string, bg = 'rgba(10,6,24,0.92)', w = 512, h = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.font = `bold ${Math.floor(h * 0.48)}px "Trebuchet MS", "Arial Black", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = color;
  g.shadowBlur = 18;
  g.fillStyle = color;
  g.fillText(text, w / 2, h / 2 + 2, w - 24);
  g.shadowBlur = 0;
  g.strokeStyle = color;
  g.lineWidth = 4;
  g.strokeRect(6, 6, w - 12, h - 12);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
