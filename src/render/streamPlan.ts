/**
 * Pure helpers for render-side streaming (no Three.js, no DOM; tested in tests/streamPlan.test.ts).
 *
 * Streamed content (Ultra interiors) is built a few milliseconds a frame. At driving speed the camera
 * outruns a ring of chunks built around where it IS, and the chunk it reaches has to be built in one
 * go (a long frame). So chunks are ranked by distance to where the camera will be a couple of seconds
 * from now as well as where it is, and the per-frame budget only grows a little when something close
 * by is still missing.
 */

export interface StreamChunk {
  x: number;
  z: number;
}

export interface StreamOpts {
  /** Build chunks whose rank distance is under this (m). */
  buildR: number;
  /** Drop built chunks farther than this from both the camera and the look-ahead point (m). */
  dropR: number;
  /** Seconds of travel to look ahead. */
  lookahead: number;
  /** Cap on the look-ahead distance (m): a teleport-sized velocity spike doesn't throw it across the map. */
  maxAhead: number;
}

/** Where the camera will be: `lookahead` seconds of its current velocity, capped. */
export function aheadPoint(x: number, z: number, vx: number, vz: number, o: StreamOpts): { x: number; z: number } {
  let dx = vx * o.lookahead;
  let dz = vz * o.lookahead;
  const d = Math.hypot(dx, dz);
  if (d > o.maxAhead) {
    dx *= o.maxAhead / d;
    dz *= o.maxAhead / d;
  }
  return { x: x + dx, z: z + dz };
}

/** Distance from p to the segment a-b (the camera's path over the look-ahead). */
export function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const ex = bx - ax;
  const ez = bz - az;
  const l2 = ex * ex + ez * ez;
  const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * ex + (pz - az) * ez) / l2)) : 0;
  return Math.hypot(px - (ax + ex * t), pz - (az + ez * t));
}

export interface StreamPlan {
  /** Chunk indices to have built, nearest-to-the-path first. */
  build: number[];
  /** Chunk indices that may be dropped. */
  drop: number[];
  /** Rank distance per chunk (distance to the camera's path over the look-ahead). */
  rank: Float64Array;
}

/**
 * Rank every chunk by its distance to the camera's path over the next `lookahead` seconds: chunks
 * ahead get built before the camera reaches them, chunks behind are dropped once out of range.
 */
export function planStream(chunks: readonly StreamChunk[], cx: number, cz: number, vx: number, vz: number, o: StreamOpts): StreamPlan {
  const a = aheadPoint(cx, cz, vx, vz, o);
  const rank = new Float64Array(chunks.length);
  const build: number[] = [];
  const drop: number[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    const d = segDist(c.x, c.z, cx, cz, a.x, a.z);
    rank[i] = d;
    if (d < o.buildR) build.push(i);
    else if (d > o.dropR) drop.push(i);
  }
  build.sort((i, j) => rank[i] - rank[j]);
  return { build, drop, rank };
}

/**
 * A per-frame time budget that runs small jobs until it is spent. `now` is injected so tests can
 * drive it with a fake clock. A job reports whether it finished; unfinished jobs are resumed next
 * frame (the job itself checks `left()` between its own steps).
 */
export class FrameBudget {
  private end = 0;
  constructor(private readonly now: () => number) {}
  start(ms: number): void {
    this.end = this.now() + ms;
  }
  left(): number {
    return this.end - this.now();
  }
  spent(): boolean {
    return this.now() >= this.end;
  }
}
