/**
 * Points sorted along x, for "what is near here" over a list that changes every step (pure; tested in
 * tests/nearIndex.test.ts). Rebuilt with an insertion sort on the kept order (the list is nearly
 * sorted from one step to the next; fully sorted when its length changed), queried by binary search;
 * answers come back in the list's own order.
 * No allocation per query once the scratch arrays have grown.
 */
export interface XZ {
  x: number;
  z: number;
}

export class NearIndex<T extends XZ> {
  private items: readonly T[] = [];
  /** Indices into `items`, sorted by x. */
  private order: number[] = [];
  private xs: number[] = [];

  /** Index the list as it stands (positions are read now; call again after things move). */
  build(items: readonly T[]): void {
    this.items = items;
    const order = this.order;
    const n = items.length;
    // Keep the last order for the indices that still exist (the list only grows at the end and
    // loses entries anywhere: rebuild from scratch when the length changed).
    if (order.length !== n) {
      order.length = n;
      for (let i = 0; i < n; i++) order[i] = i;
      order.sort((a, b) => items[a].x - items[b].x || a - b);
    }
    const xs = this.xs;
    xs.length = n;
    for (let i = 0; i < n; i++) xs[i] = items[order[i]].x;
    for (let i = 1; i < n; i++) {
      const oi = order[i];
      const xi = xs[i];
      let j = i - 1;
      while (j >= 0 && xs[j] > xi) {
        order[j + 1] = order[j];
        xs[j + 1] = xs[j];
        j--;
      }
      order[j + 1] = oi;
      xs[j + 1] = xi;
    }
  }

  /** First sorted slot with x >= v. */
  private lower(v: number): number {
    const xs = this.xs;
    let lo = 0;
    let hi = xs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] < v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** Per list index: the query that last found it (so answers come out in the list's order without a sort). */
  private mark = new Int32Array(0);
  private stamp = 0;

  /**
   * Everything with |dx| <= r and |dz| <= r of (x, z), into `out` (cleared first), in the list's own
   * order: a loop over the answer meets things exactly as a loop over the whole list would, only fewer.
   */
  near(x: number, z: number, r: number, out: T[]): T[] {
    out.length = 0;
    const xs = this.xs;
    const order = this.order;
    const items = this.items;
    if (this.mark.length < items.length) this.mark = new Int32Array(Math.max(64, items.length * 2));
    const mark = this.mark;
    const stamp = ++this.stamp;
    let lo = items.length;
    let hi = -1;
    for (let k = this.lower(x - r); k < xs.length && xs[k] <= x + r; k++) {
      const i = order[k];
      if (Math.abs(items[i].z - z) > r) continue;
      mark[i] = stamp;
      if (i < lo) lo = i;
      if (i > hi) hi = i;
    }
    for (let i = lo; i <= hi; i++) if (mark[i] === stamp) out.push(items[i]);
    return out;
  }

  /**
   * Every pair (i < j, indices into the list) within `r` of each other on both axes, as i * PAIR + j,
   * sorted: the same pairs, in the same order, as the double loop `for i, for j > i` would meet them.
   */
  pairs(r: number, out: number[]): number[] {
    out.length = 0;
    const xs = this.xs;
    const order = this.order;
    const items = this.items;
    for (let a = 0; a < xs.length; a++) {
      const ia = order[a];
      const za = items[ia].z;
      for (let b = a + 1; b < xs.length && xs[b] - xs[a] <= r; b++) {
        const ib = order[b];
        if (Math.abs(items[ib].z - za) > r) continue;
        out.push(ia < ib ? ia * PAIR + ib : ib * PAIR + ia);
      }
    }
    out.sort(byNumber);
    return out;
  }
}

/** Pair encoding for `NearIndex.pairs` (lists shorter than this). */
export const PAIR = 65536;

function byNumber(a: number, b: number): number {
  return a - b;
}
