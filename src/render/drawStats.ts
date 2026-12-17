/**
 * Dev helper: which objects produce the draw calls and triangles (renderer-only, reads nothing from
 * the simulation). It wraps `renderer.renderBufferDirect` for a few frames and files every draw under
 * a label: the names of the object's outermost named ancestors (e.g. "city/streetHD"), or its type and
 * material if nothing above it is named. Shadow-map draws (three passes no scene for those) are kept
 * apart from the main pass and from the post chain's full-screen quads.
 *
 * Browser console: `await game.view.drawStats(30)` prints a table (per-frame averages) and returns it.
 */
import * as THREE from 'three';

export interface DrawRow {
  label: string;
  draws: number;
  tris: number;
}
export interface DrawReport {
  frames: number;
  main: DrawRow[];
  shadow: DrawRow[];
  post: DrawRow[];
  totals: { main: number; mainTris: number; shadow: number; shadowTris: number; post: number };
}

type RBD = (camera: THREE.Camera, scene: THREE.Scene | null, geometry: THREE.BufferGeometry, material: THREE.Material, object: THREE.Object3D, group: { start: number; count: number } | null) => void;

/** "a/b" from the two outermost named ancestors (scene excluded), else type:material. */
export function drawLabel(o: THREE.Object3D, depth = 2): string {
  const names: string[] = [];
  for (let p: THREE.Object3D | null = o; p; p = p.parent) {
    if (p.name && !(p as THREE.Scene).isScene) names.push(p.name);
  }
  if (names.length > 0) return names.reverse().slice(0, depth).join('/');
  const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
  const mt = Array.isArray(m) ? m[0]?.type : m?.type;
  return `?${o.type}:${mt ?? ''}`;
}

/** Triangles one draw of this object sends (instances included). */
function trisOf(geometry: THREE.BufferGeometry, object: THREE.Object3D, group: { start: number; count: number } | null): number {
  const idx = geometry.index;
  let n = idx ? idx.count : (geometry.attributes.position?.count ?? 0);
  if (group) n = Math.min(n, group.count);
  n = Math.min(n, geometry.drawRange.count);
  const inst = (object as THREE.InstancedMesh).isInstancedMesh
    ? (object as THREE.InstancedMesh).count
    : (geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry
      ? (geometry as THREE.InstancedBufferGeometry).instanceCount
      : 1;
  const isLine = (object as THREE.Line).isLine || (object as THREE.Points).isPoints;
  return isLine ? 0 : Math.floor(n / 3) * (Number.isFinite(inst) ? inst : 1);
}

/** The F3 breakdown's groups, in display order. */
export const DRAW_CATEGORIES = [
  'buildings',
  'interiors',
  'street',
  'ground+water',
  'cars L0',
  'cars L1',
  'cars L2',
  'cars batched',
  'people L0',
  'people L1',
  'people L2',
  'people hair+gear',
  'foliage',
  'effects',
  'sky+other',
] as const;
export type DrawCategory = (typeof DRAW_CATEGORIES)[number];

const BUILDINGS = new Set(['facade', 'roofs', 'roofsHD', 'buildingDetail', 'trim', 'fireEscapes', 'dressBuildings', 'shopSigns', 'neon', 'blades', 'landmarks', 'fort']);
const STREET = new Set(['streetHD', 'streetDressing', 'busShelters', 'metro', 'props', 'cctv', 'signals', 'transit']);
const GROUND = new Set(['terrain', 'water', 'beach', 'roads', 'ground']);

/** Which F3 group a draw label (`drawLabel`, depth 2) belongs to. */
export function drawCategory(label: string): DrawCategory {
  const [top, sub = ''] = label.split('/');
  if (top === 'car0' || top === 'car1' || top === 'car2') return `cars L${top[3]}` as DrawCategory;
  // Distant cars' merged copies, instanced across cars (carBatch.ts).
  if (top === 'carB') return 'cars batched';
  if (top === 'people') {
    const m = /^body(\d)$/.exec(sub);
    return m ? (`people L${m[1]}` as DrawCategory) : 'people hair+gear';
  }
  if (top === 'foliage') return 'foliage';
  if (top === 'effects' || top === 'blood' || top === 'debris') return 'effects';
  if (top === 'city') {
    if (sub === 'interiorsHD' || sub === 'interiors' || sub === 'furniture') return 'interiors';
    if (BUILDINGS.has(sub)) return 'buildings';
    if (STREET.has(sub)) return 'street';
    if (GROUND.has(sub)) return 'ground+water';
  }
  return 'sky+other';
}

export interface CategoryRow {
  cat: DrawCategory;
  draws: number;
  tris: number;
  shadowDraws: number;
  shadowTris: number;
}

/** A census summed into the F3 groups (main pass and shadow maps), in display order, empty groups left out. */
export function categoryTotals(r: Pick<DrawReport, 'main' | 'shadow'>): CategoryRow[] {
  const by = new Map<DrawCategory, CategoryRow>(DRAW_CATEGORIES.map((cat) => [cat, { cat, draws: 0, tris: 0, shadowDraws: 0, shadowTris: 0 }]));
  for (const row of r.main) {
    const c = by.get(drawCategory(row.label))!;
    c.draws += row.draws;
    c.tris += row.tris;
  }
  for (const row of r.shadow) {
    const c = by.get(drawCategory(row.label))!;
    c.shadowDraws += row.draws;
    c.shadowTris += row.tris;
  }
  return [...by.values()].filter((c) => c.draws + c.shadowDraws > 0);
}

function rows(map: Map<string, DrawRow>, frames: number): DrawRow[] {
  return [...map.values()]
    .map((r) => ({ label: r.label, draws: Math.round((r.draws / frames) * 10) / 10, tris: Math.round(r.tris / frames) }))
    .sort((a, b) => b.draws - a.draws);
}

/** Record `frames` frames of draw calls (call it, then let the game keep rendering). */
export function captureDraws(renderer: THREE.WebGLRenderer, scene: THREE.Scene, frames: number, depth = 2): Promise<DrawReport> {
  const r = renderer as unknown as { renderBufferDirect: RBD };
  const orig = r.renderBufferDirect;
  const main = new Map<string, DrawRow>();
  const shadow = new Map<string, DrawRow>();
  const post = new Map<string, DrawRow>();
  const add = (m: Map<string, DrawRow>, label: string, tris: number) => {
    let row = m.get(label);
    if (!row) m.set(label, (row = { label, draws: 0, tris: 0 }));
    row.draws++;
    row.tris += tris;
  };
  r.renderBufferDirect = function (camera, sc, geometry, material, object, group) {
    const tris = trisOf(geometry, object, group);
    if (sc === null) add(shadow, drawLabel(object, depth), tris);
    else if (sc === scene) add(main, drawLabel(object, depth), tris);
    else add(post, drawLabel(object, depth), tris);
    orig.call(this, camera, sc, geometry, material, object, group);
  };
  return new Promise((resolve) => {
    let n = 0;
    const tick = () => {
      if (++n <= frames) {
        requestAnimationFrame(tick);
        return;
      }
      r.renderBufferDirect = orig;
      const f = frames;
      const sum = (m: Map<string, DrawRow>, k: 'draws' | 'tris') => Math.round([...m.values()].reduce((a, b) => a + b[k], 0) / f);
      resolve({
        frames: f,
        main: rows(main, f),
        shadow: rows(shadow, f),
        post: rows(post, f),
        totals: { main: sum(main, 'draws'), mainTris: sum(main, 'tris'), shadow: sum(shadow, 'draws'), shadowTris: sum(shadow, 'tris'), post: sum(post, 'draws') },
      });
    };
    requestAnimationFrame(tick);
  });
}
