/**
 * Phone budget (budget.ts `freeCanvases`): a canvas texture that is drawn once and uploaded keeps its
 * canvas, and the canvas keeps its pixels in page memory (WebKit counts them against the tab): 4-64
 * MB each for the ground, sign / poster / livery atlases. Once the texture is on the GPU nothing draws
 * into those canvases again, so their pixels can go. Off on desktop.
 */
import * as THREE from 'three';

export const canvasFreeing = { enabled: false };

/** `texture.onUpdate`: shrink the canvas once uploaded. Module-level: a closure would keep its scope alive. */
export function shrinkCanvasOnUpload(t: THREE.Texture): void {
  const c = t.image as { width?: number; height?: number; getContext?: unknown } | null;
  if (!c || typeof c.getContext !== 'function' || !c.width || c.width <= 1) return;
  c.width = 1;
  c.height = 1;
}

/** Free this texture's canvas after its upload (when the budget asks for it). */
export function freeAfterUpload<T extends THREE.Texture>(t: T): T {
  if (canvasFreeing.enabled) t.onUpdate = shrinkCanvasOnUpload;
  return t;
}

/**
 * Shrink the canvases of every canvas texture under `root` that is already on the GPU (checked through
 * the renderer's texture properties) and never redrawn. Returns the bytes freed.
 */
export function freeUploadedCanvases(renderer: THREE.WebGLRenderer, root: THREE.Object3D): number {
  const seen = new Set<THREE.Texture>();
  let bytes = 0;
  const visit = (v: unknown) => {
    const t = v as THREE.Texture | null;
    if (!t || !t.isTexture || seen.has(t)) return;
    seen.add(t);
    const c = t.image as { width?: number; height?: number; getContext?: unknown } | null;
    if (!c || typeof c.getContext !== 'function' || !c.width || c.width <= 1) return;
    const p = renderer.properties.get(t) as { __version?: number };
    if (p.__version !== t.version) return; // not uploaded yet (or due again): leave it
    bytes += c.width * (c.height ?? 0) * 4;
    c.width = 1;
    c.height = 1;
  };
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!m) return;
    for (const mt of Array.isArray(m) ? m : [m]) {
      for (const v of Object.values(mt)) visit(v);
      const u = (mt as THREE.ShaderMaterial).uniforms;
      if (u) for (const k in u) visit(u[k]?.value);
    }
  });
  return bytes;
}

/**
 * Every canvas texture under `root` that has no upload hook yet frees its canvas whenever it is first
 * uploaded (a shop sign across town only goes up when it comes into view: freeUploadedCanvases, after
 * the loading screen, only catches what was drawn by then). For the static city only: nothing redraws
 * those canvases. Returns how many textures were hooked.
 */
export function freeCanvasesOnUpload(root: THREE.Object3D): number {
  const seen = new Set<THREE.Texture>();
  const visit = (v: unknown) => {
    const t = v as THREE.Texture | null;
    if (!t || !t.isTexture || seen.has(t) || t.onUpdate) return;
    seen.add(t);
    const c = t.image as { getContext?: unknown } | null;
    if (c && typeof c.getContext === 'function') t.onUpdate = shrinkCanvasOnUpload;
  };
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!m) return;
    for (const mt of Array.isArray(m) ? m : [m]) {
      for (const v of Object.values(mt)) visit(v);
      const u = (mt as THREE.ShaderMaterial).uniforms;
      if (u) for (const k in u) visit(u[k]?.value);
    }
  });
  return seen.size;
}
