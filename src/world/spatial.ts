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
}
