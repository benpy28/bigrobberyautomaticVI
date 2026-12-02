import { describe, expect, it } from 'vitest';
import {
  AWARENESS_DRAIN, CALL_DELAY_MAX, CALL_DELAY_MIN, CCTV_DELAY, DetectionSystem, initialAwareness, inViewCone, PerceptionQuery,
} from '../src/systems/detection';

const DT = 1 / 60;

function query(over: Partial<PerceptionQuery> = {}): PerceptionQuery {
  return {
    pedSeesPlayer: () => 5,
    pedAlive: () => true,
    pedIntimidated: () => false,
    cameraAlive: () => true,
    ...over,
  };
}

function run(d: DetectionSystem, seconds: number, q: PerceptionQuery) {
  const out = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) out.push(...d.update(DT, q));
  return out;
}

describe('DetectionSystem', () => {
  it('reports instantly when police see the crime', () => {
    const d = new DetectionSystem(() => 0.5);
    const r = d.register('carjack', 1, 2, 0, { policeSaw: true, cameras: [], peds: [] });
    expect(r?.source).toBe('police');
    expect(r?.incidents[0].crime).toBe('carjack');
  });

  it('an unwitnessed crime is never reported', () => {
    const d = new DetectionSystem(() => 0.5);
    expect(d.register('pedKilled', 0, 0, 0, { policeSaw: false, cameras: [], peds: [] })).toBeNull();
    expect(run(d, 30, query())).toEqual([]);
  });

  it('a witness identifies the player, then calls after the call delay', () => {
    const d = new DetectionSystem(() => 0); // shortest call
    d.register('assault', 3, 4, 0, { policeSaw: false, cameras: [], peds: [{ id: 7, dist: 5 }] });
    expect(d.witnesses.get(7)?.state).toBe('noticing');
    const early = run(d, 0.5, query());
    expect(early).toEqual([]);
    expect(d.witnesses.get(7)?.state).toBe('calling');
    expect(d.callers).toBe(1);
    const reports = run(d, CALL_DELAY_MIN + 0.1, query());
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ source: 'witness', x: 3, z: 4 });
    expect(d.callers).toBe(0);
  });

  it('killing the witness before the call lands prevents the report', () => {
    const d = new DetectionSystem(() => 1);
    d.register('assault', 0, 0, 0, { policeSaw: false, cameras: [], peds: [{ id: 1, dist: 3 }] });
    let alive = true;
    const q = query({ pedAlive: () => alive });
    run(d, 2, q);
    expect(d.callers).toBe(1);
    alive = false;
    expect(run(d, CALL_DELAY_MAX + 1, q)).toEqual([]);
    expect(d.witnesses.size).toBe(0);
  });

  it('intimidating a caller makes them drop the phone', () => {
    const d = new DetectionSystem(() => 1);
    d.register('carjack', 0, 0, 0, { policeSaw: false, cameras: [], peds: [{ id: 1, dist: 3 }] });
    let scared = false;
    const q = query({ pedIntimidated: () => scared });
    run(d, 2, q);
    scared = true;
    expect(run(d, 10, q)).toEqual([]);
  });

  it('a distant witness who loses sight of the player never identifies them', () => {
    const d = new DetectionSystem(() => 0.5);
    d.register('pedKilled', 0, 0, 0, { policeSaw: false, cameras: [], peds: [{ id: 9, dist: 36 }] });
    const start = d.witnesses.get(9)!.awareness;
    expect(start).toBeCloseTo(initialAwareness(36));
    const reports = run(d, start / AWARENESS_DRAIN + 1, query({ pedSeesPlayer: () => -1 }));
    expect(reports).toEqual([]);
    expect(d.witnesses.size).toBe(0);
  });

  it('far witnesses take longer to identify than close ones', () => {
    const near = new DetectionSystem(() => 0.5);
    const far = new DetectionSystem(() => 0.5);
    near.register('assault', 0, 0, 0, { policeSaw: false, cameras: [], peds: [{ id: 1, dist: 4 }] });
    far.register('assault', 0, 0, 0, { policeSaw: false, cameras: [], peds: [{ id: 1, dist: 30 }] });
    const tNear = timeToCall(near, 4);
    const tFar = timeToCall(far, 30);
    expect(tNear).toBeLessThan(tFar);
  });

  it('CCTV reports after a short delay unless the camera is shot first', () => {
    const d = new DetectionSystem(() => 0.5);
    d.register('storeRobbery', 0, 0, 0, { policeSaw: false, cameras: [0], peds: [] });
    expect(run(d, CCTV_DELAY - 0.2, query())).toEqual([]);
    const r = run(d, 0.4, query());
    expect(r).toHaveLength(1);
    expect(r[0].source).toBe('cctv');

    const d2 = new DetectionSystem(() => 0.5);
    d2.register('storeRobbery', 0, 0, 0, { policeSaw: false, cameras: [0], peds: [] });
    run(d2, 0.5, query());
    expect(run(d2, 5, query({ cameraAlive: () => false }))).toEqual([]);
  });

  it('each incident is reported only once even with many witnesses', () => {
    const d = new DetectionSystem(() => 0.3);
    d.register('pedKilled', 5, 5, 0, { policeSaw: false, cameras: [0], peds: [{ id: 1, dist: 3 }, { id: 2, dist: 4 }, { id: 3, dist: 6 }] });
    const reports = run(d, 15, query());
    const total = reports.reduce((n, r) => n + r.incidents.length, 0);
    expect(total).toBe(1);
  });

  it('a calling witness reports every crime they saw', () => {
    const d = new DetectionSystem(() => 0.5);
    d.register('assault', 0, 0, 0, { policeSaw: false, cameras: [], peds: [{ id: 1, dist: 3 }] });
    d.register('carjack', 1, 1, 1, { policeSaw: false, cameras: [], peds: [{ id: 1, dist: 3 }] });
    const reports = run(d, 12, query());
    expect(reports).toHaveLength(1);
    expect(reports[0].incidents.map((i) => i.crime)).toEqual(['assault', 'carjack']);
  });
});

function timeToCall(d: DetectionSystem, dist: number): number {
  let t = 0;
  while (d.witnesses.get(1)?.state === 'noticing' && t < 20) {
    d.update(DT, query({ pedSeesPlayer: () => dist }));
    t += DT;
  }
  return t;
}

describe('inViewCone', () => {
  it('respects heading, angle and range', () => {
    // Facing +Z with a 90 degree cone.
    expect(inViewCone(0, 0, 0, Math.PI / 2, 10, 0, 5)).toBe(true);
    expect(inViewCone(0, 0, 0, Math.PI / 2, 10, 0, -5)).toBe(false);
    expect(inViewCone(0, 0, 0, Math.PI / 2, 10, 4, 5)).toBe(true); // ~39 deg
    expect(inViewCone(0, 0, 0, Math.PI / 2, 10, 6, 5)).toBe(false); // ~50 deg
    expect(inViewCone(0, 0, 0, Math.PI / 2, 10, 0, 11)).toBe(false);
    // Facing +X.
    expect(inViewCone(0, 0, Math.PI / 2, Math.PI / 2, 10, 5, 0)).toBe(true);
  });
});

describe('DetectionSystem regressions', () => {
  it('several witnesses with different call delays do not crash after the first report lands', () => {
    // Regression: the first caller reported the incident, it was forgotten, and the
    // second caller then dereferenced the deleted incident (game froze).
    let r = 0;
    const d = new DetectionSystem(() => (r = (r + 0.37) % 1));
    d.register('assault', 0, 0, 0, { policeSaw: false, cameras: [], peds: [{ id: 1, dist: 3 }, { id: 2, dist: 5 }, { id: 3, dist: 7 }] });
    let total = 0;
    expect(() => {
      for (let i = 0; i < 60 * 20; i++) total += d.update(DT, query()).reduce((n, rep) => n + rep.incidents.length, 0);
    }).not.toThrow();
    expect(total).toBe(1);
    expect(d.witnesses.size).toBe(0);
  });

  it('a witness who saw two crimes still reports the second after another caller reported the first', () => {
    const d = new DetectionSystem(() => 0.9);
    d.register('assault', 0, 0, 0, { policeSaw: false, cameras: [0], peds: [{ id: 1, dist: 3 }] });
    d.register('carjack', 1, 1, 0, { policeSaw: false, cameras: [], peds: [{ id: 1, dist: 3 }] });
    const reports = run(d, 15, query());
    const crimes = reports.flatMap((rep) => rep.incidents.map((i) => i.crime)).sort();
    expect(crimes).toEqual(['assault', 'carjack']);
  });
});
