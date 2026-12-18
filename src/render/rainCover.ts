/**
 * Where rain may be drawn round the camera (pure: no Three.js, no DOM; tested in Node,
 * `tests/rainCover.test.ts`). A grid of roof heights over the rain box: a streak whose point is inside a
 * building's footprint (walls included) and below its roof deck is not drawn, so there is never rain in a
 * room, whatever the camera does (in a doorway, just walked in, looking in from the street), while the
 * rain outside still shows through the door. The camera's own building (when it is inside one) is
 * covered to the sky: nothing falls over the room you're in.
 *
 * Ultra uploads `data` as a small float texture the rain streak shader reads (fxHD.ts); Low / High test
 * their CPU streaks against `coverAt` (rain.ts). Rebuilt only when the camera moves a step
 * (`COVER_STEP`) or goes into or out of a building: one pass over the buildings' boxes.
 */

/** Cells per side. */
export const COVER_N = 128;
/** Cell size (m): the window is `COVER_N * COVER_CELL` = 64 m, the rain box is 44 m (Ultra) / 70 m (Low/High, edges unchecked past it). */
export const COVER_CELL = 0.5;
/** The window's origin snaps to this (m), so it is rebuilt every few metres, not every frame. */
export const COVER_STEP = 8;
/** No roof: a drop here is drawn at any height. */
export const OPEN = -1e4;
/** The camera's building: covered all the way up. */
export const SEALED = 1e4;

export interface CoverBuilding {
  box: { minX: number; maxX: number; minZ: number; maxZ: number };
  base: number;
  height: number;
}

export class RainCover {
  /** Roof height per cell (row-major, z rows of x), `OPEN` where there's no building. */
  readonly data = new Float32Array(COVER_N * COVER_N).fill(OPEN);
  /** World position of cell (0, 0)'s corner. */
  originX = Number.NaN;
  originZ = Number.NaN;
  private inside = -2;
  /** Bumped on every rebuild (the texture re-uploads when it changes). */
  version = 0;

  constructor(
    private readonly buildings: readonly CoverBuilding[],
    /** Added to base + height: the roof deck (`ROOF_DECK`). */
    private readonly deck: number,
  ) {}

  /** Follow the camera; `insideBuilding` = index of the building the camera is in, or -1. True if rebuilt. */
  update(camX: number, camZ: number, insideBuilding: number): boolean {
    const half = (COVER_N * COVER_CELL) / 2;
    const ox = Math.round(camX / COVER_STEP) * COVER_STEP - half;
    const oz = Math.round(camZ / COVER_STEP) * COVER_STEP - half;
    if (ox === this.originX && oz === this.originZ && insideBuilding === this.inside) return false;
    this.originX = ox;
    this.originZ = oz;
    this.inside = insideBuilding;
    this.fill();
    this.version++;
    return true;
  }

  private fill(): void {
    const d = this.data;
    d.fill(OPEN);
    const ox = this.originX;
    const oz = this.originZ;
    const span = COVER_N * COVER_CELL;
    const bs = this.buildings;
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i].box;
      if (b.maxX < ox || b.minX > ox + span || b.maxZ < oz || b.minZ > oz + span) continue;
      const roof = i === this.inside ? SEALED : bs[i].base + bs[i].height + this.deck;
      // Cells whose centre is in the footprint (walls included).
      const i0 = Math.max(0, Math.ceil((b.minX - ox) / COVER_CELL - 0.5));
      const i1 = Math.min(COVER_N - 1, Math.floor((b.maxX - ox) / COVER_CELL - 0.5));
      const j0 = Math.max(0, Math.ceil((b.minZ - oz) / COVER_CELL - 0.5));
      const j1 = Math.min(COVER_N - 1, Math.floor((b.maxZ - oz) / COVER_CELL - 0.5));
      for (let j = j0; j <= j1; j++) {
        const row = j * COVER_N;
        for (let k = i0; k <= i1; k++) if (roof > d[row + k]) d[row + k] = roof;
      }
    }
  }

  /** Roof height over (x, z): `OPEN` outside every footprint or off the window, `SEALED` over the camera's building. */
  coverAt(x: number, z: number): number {
    const i = Math.floor((x - this.originX) / COVER_CELL);
    const j = Math.floor((z - this.originZ) / COVER_CELL);
    if (!(i >= 0 && i < COVER_N && j >= 0 && j < COVER_N)) return OPEN;
    return this.data[j * COVER_N + i];
  }

  /** May a rain streak at (x, y, z) be drawn? Not inside a building under its roof. */
  open(x: number, y: number, z: number): boolean {
    return y >= this.coverAt(x, z);
  }
}
