import { describe, expect, it } from 'vitest';
import { SinkTracker, sinkPose } from '../src/render/boatSink';
import type { SinkPose } from '../src/render/boatSink';

const boat = (id: number, alive: boolean) => ({ id, x: 0, z: 0, alive, spec: { body: 'boat', length: 6 } });

describe('sinking boats (render-only)', () => {
  it('a boat that dies with no blast near it sinks; one blown up does not', () => {
    const t = new SinkTracker();
    t.update([boat(1, true)], [], 0);
    expect(t.sinking(1)).toBeNull();
    t.update([boat(1, false)], [], 1);
    expect(t.sinking(1)?.t0).toBe(1);
    t.update([boat(2, false)], [{ x: 3, z: 0, t: 0.1 }], 2);
    expect(t.sinking(2)).toBeNull();
    // cars never "sink"
    t.update([{ id: 3, x: 0, z: 0, alive: false, spec: { body: 'sedan', length: 4.5 } }], [], 2);
    expect(t.sinking(3)).toBeNull();
  });

  it('settles stern first with a list, then goes under and is hidden', () => {
    const o: SinkPose = { pitch: 0, roll: 0, depth: 0, churn: 0, gone: false };
    sinkPose(0.2, 1.2, 6, 1, o);
    expect(o.gone).toBe(false);
    expect(o.depth).toBeLessThan(0.1);
    sinkPose(3, 1.2, 6, 1, o);
    expect(o.pitch).toBeGreaterThan(0.12);
    expect(o.roll).toBeGreaterThan(0.08);
    let t = 0;
    while (!sinkPose(t, 1.2, 6, 1, o).gone) t += 0.1;
    expect(t).toBeGreaterThan(3);
    expect(t).toBeLessThan(8);
    expect(o.churn).toBeGreaterThan(0);
    sinkPose(t + 20, 1.2, 6, 1, o);
    expect(o.churn).toBe(0);
  });
});
