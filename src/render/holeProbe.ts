/**
 * Where to look for the drawn surface a bullet hole sits on (pure, no Three.js; tested in
 * tests/holeProbe.test.ts).
 *
 * The sim records a hole on its simple box (vehicle/bullets.ts: x = +-width/2 on a side, z =
 * +-length/2 at an end, y in a band of the spec height). The drawn bodies are other shapes: a van's
 * cab is narrower and set back behind its nose, a sedan's glasshouse sits inboard of the doors, a bus
 * has a flat front. So the renderer casts rays inward from outside the box at that spot and puts the
 * hole on the first surface it meets; if nothing is there (a window band over the cargo box, the air
 * over a bonnet), nearby spots are tried, nearest first. Nothing hit at all: the hole isn't drawn
 * (never one floating in the air).
 */

export type HoleSide = 'front' | 'rear' | 'left' | 'right';

export interface HoleProbe {
  /** Ray origin (body-local) and direction (unit, pointing into the body). */
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
}

/** Height offsets (m) tried after the first, then offsets along the side. */
const DY = [0, -0.15, 0.15, -0.3, 0.3, -0.5];
const DT = [0, 0.25, -0.25, 0.5, -0.5];

/**
 * Probes for a hole at body-local (x, y, z) on `side` of a vehicle `width` x `length` x `height`:
 * rays start a full width / length outside the box and point straight in. Ordered nearest first;
 * heights stay between 0.1 m and the roof.
 */
export function holeProbes(side: HoleSide, x: number, y: number, z: number, width: number, length: number, height: number): HoleProbe[] {
  const out: HoleProbe[] = [];
  const end = side === 'front' || side === 'rear';
  const s = side === 'left' || side === 'front' ? 1 : -1;
  const lim = end ? width / 2 - 0.1 : length / 2 - 0.1;
  const seen = new Set<string>();
  for (const dt of DT) {
    for (const dy of DY) {
      const py = Math.min(height - 0.05, Math.max(0.1, y + dy));
      const t = Math.max(-lim, Math.min(lim, (end ? x : z) + dt));
      const key = `${py.toFixed(3)}|${t.toFixed(3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (end) out.push({ ox: t, oy: py, oz: s * length, dx: 0, dy: 0, dz: -s });
      else out.push({ ox: s * width, oy: py, oz: t, dx: -s, dy: 0, dz: 0 });
    }
  }
  // nearest first: by how far the probe moved from the recorded spot
  const d = (p: HoleProbe) => Math.abs(p.oy - Math.min(height - 0.05, Math.max(0.1, y))) + Math.abs((end ? p.ox - x : p.oz - z));
  out.sort((a, b) => d(a) - d(b));
  return out;
}

/**
 * How deep (m) past the sim box's face a ray may find the surface: a windscreen sits well back from
 * the nose (up to ~0.6 of the length), a side surface is never past the middle. Deeper: the ray went
 * through a gap (a bike, between a cab and its trailer) and the spot is skipped.
 */
export function holeMaxDepth(side: HoleSide, width: number, length: number): number {
  return side === 'front' || side === 'rear' ? length * 0.6 : width * 0.6;
}
