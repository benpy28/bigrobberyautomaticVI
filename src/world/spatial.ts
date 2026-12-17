import type { AABB } from '../core/math';

/** Uniform grid over static AABBs for fast broad-phase queries. */
export class StaticGrid<T extends { box: AABB }> {
  private cells = new Map<number, number[]>();
  private stamp: Uint32Array;
  private query = 1;

  constructor(readonly items: readonly T[], readonly cellSize = 32) {
    this.stamp = new Uint32Array(items.length);
    items.forEach((it, i) => {
      const b = it.box;
      for (let cx = this.cell(b.minX); cx <= this.cell(b.maxX); cx++)
        for (let cz = this.cell(b.minZ); cz <= this.cell(b.maxZ); cz++) {
          const k = this.key(cx, cz);
          let list = this.cells.get(k);
          if (!list) this.cells.set(k, (list = []));
          list.push(i);
        }
    });
  }

  private cell(v: number): number {
    return Math.floor(v / this.cellSize);
  }

  private key(cx: number, cz: number): number {
    return (cx + 4096) * 8192 + (cz + 4096);
  }

  /** Visit each item overlapping the box exactly once. */
  forEachIn(minX: number, minZ: number, maxX: number, maxZ: number, fn: (item: T, index: number) => void): void {
    const q = ++this.query;
    for (let cx = this.cell(minX); cx <= this.cell(maxX); cx++)
      for (let cz = this.cell(minZ); cz <= this.cell(maxZ); cz++) {
        const list = this.cells.get(this.key(cx, cz));
        if (!list) continue;
        for (const i of list) {
          if (this.stamp[i] === q) continue;
          this.stamp[i] = q;
          fn(this.items[i], i);
        }
      }
  }

  /**
   * Visit each item in a cell the segment (ax,az)-(bx,bz) passes through, once; `fn` returning true stops
   * the walk. Every item a segment test can hit is visited (an item is in every cell its box overlaps),
   * but a long diagonal skips the cells of its bounding box it never crosses (`forEachIn` visits them all:
   * a street-long sight line went through every room on both sides).
   */
  forEachAlong(ax: number, az: number, bx: number, bz: number, fn: (item: T, index: number) => boolean | void): void {
    const q = ++this.query;
    const cs = this.cellSize;
    const x0 = Math.min(ax, bx);
    const x1 = Math.max(ax, bx);
    const dx = bx - ax;
    const c0 = this.cell(x0);
    const c1 = this.cell(x1);
    for (let cx = c0; cx <= c1; cx++) {
      // The segment's z span inside this column (all of it for a vertical segment).
      let za = az;
      let zb = bz;
      if (Math.abs(dx) > 1e-9) {
        const xa = Math.max(x0, cx * cs);
        const xb = Math.min(x1, (cx + 1) * cs);
        za = az + ((xa - ax) / dx) * (bz - az);
        zb = az + ((xb - ax) / dx) * (bz - az);
      }
      const zLo = this.cell(Math.min(za, zb) - 1e-6);
      const zHi = this.cell(Math.max(za, zb) + 1e-6);
      for (let cz = zLo; cz <= zHi; cz++) {
        const list = this.cells.get(this.key(cx, cz));
        if (!list) continue;
        for (const i of list) {
          if (this.stamp[i] === q) continue;
          this.stamp[i] = q;
          if (fn(this.items[i], i) === true) return;
        }
      }
    }
  }
}
