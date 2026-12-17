/**
 * Before / after the lean towards the better lines (quality.ts) and the session-start boost (talkRun.ts):
 * N seeded walks with the real banks, each once rigged and once plain, counted over the first 2 min, 2-5
 * min and (with SECS) after. Slow: `TALK_START=6 npx vitest run tests/talkstart.measure.test.ts --silent=false`.
 */
import { describe, expect, it } from 'vitest';
import { talkSummary, talkWalk } from './helpers/talkWalk';
import { Rng } from '../src/core/rng';
import { LinePicker, type Moment, type Speaker } from '../src/systems/lines/pick';
import { BANKS, EXCHANGES } from '../src/systems/lines';
import { GOLD, GOOD, QUALITY_BIAS, QUALITY_BIAS_START } from '../src/systems/lines/quality';
import { JOBS } from '../src/systems/lines/types';
import { TOPICS } from '../src/systems/lines/keys';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
const N = Number(env.TALK_START ?? 0);
const SECS = Number(env.SECS ?? 300);

describe('session start: the better lines early', () => {
  it.runIf(N > 0)('rigged vs plain walks', () => {
    const spans: [number, number][] = [[0, 120], [120, 300], ...(SECS > 300 ? [[300, SECS] as [number, number]] : [])];
    type S = ReturnType<typeof talkSummary>;
    const tot = () => spans.map(() => ({ lines: 0, mean: 0, good: 0, gold: 0, exchangeTurns: 0, exchanges: 0, n: 0 }));
    const sum = { on: tot(), off: tot() };
    const add = (into: ReturnType<typeof tot>[number], s: S) => {
      into.lines += s.lines; into.good += s.good; into.gold += s.gold; into.exchangeTurns += s.exchangeTurns; into.exchanges += s.exchanges;
      if (s.mean) { into.mean += s.mean; into.n++; }
    };
    for (let seed = 1; seed <= N; seed++) {
      for (const rig of [false, true]) {
        const { log, exStarts } = talkWalk(seed * 7 + 3, SECS, rig);
        spans.forEach(([a, b], i) => add(sum[rig ? 'on' : 'off'][i], talkSummary(log, exStarts, a, b)));
      }
    }
    const row = (k: 'on' | 'off') => sum[k].map((s, i) => `${spans[i][0]}-${spans[i][1]}s: lines ${s.lines}, good+ ${s.good}, gold ${s.gold}, mean ${(s.mean / Math.max(1, s.n)).toFixed(2)}, exchanges ${s.exchanges} (${s.exchangeTurns} turns)`).join('\n  ');
    console.log(`${N} walks of ${SECS} s\nplain:\n  ${row('off')}\nrigged:\n  ${row('on')}`);
    expect(sum.on[0].lines).toBeGreaterThan(0);
  }, 3_600_000);

  // The picker alone, real banks, every key: random speakers and moments, a line every 5 s for 10 min
  // (inside the no-repeat window), so the first picks and the drift as the best get used both show.
  it.runIf(!!env.PICK_MEASURE)('picker lean by bias, real banks', () => {
    const roles = ['civ', 'cop', 'clerk', 'gang', 'soldier', 'medic', 'firefighter', 'driver'] as const;
    const out: string[] = [];
    for (const bias of [0, QUALITY_BIAS, QUALITY_BIAS_START]) {
      const r = new Rng(9);
      const p = new LinePicker(BANKS, EXCHANGES, new Rng(4), undefined);
      p.bias = bias;
      const keys = [...new Set(BANKS.flatMap((b) => Object.keys(b)))];
      const acc = [0, 0, 0, 0].map(() => ({ n: 0, q: 0, good: 0, gold: 0 }));
      for (const key of keys) for (let i = 0; i < 120; i++) {
        const sp: Speaker = { name: 'A', sex: r.chance(0.5) ? 'm' : 'f', age: r.pick(['young', 'adult', 'old'] as const), job: r.chance(0.05) ? 'wildcard' : r.pick(JOBS), role: r.chance(0.7) ? 'civ' : r.pick(roles), temper: r.next(), warmth: r.next(), crew: r.chance(0.5) ? 'rust' : 'verde', shop: r.pick(['store', 'bank', 'gunstore', 'diner', 'club'] as const) };
        const m: Moment = { time: r.pick(['morning', 'day', 'evening', 'night'] as const), weather: r.pick(['clear', 'clear', 'fog', 'rain'] as const), district: 'downtown', districtName: 'Downtown', stars: r.chance(0.7) ? 0 : 1 + Math.floor(r.next() * 5), crime: r.pick(['shooting', 'robbery', 'mugging', 'other'] as const) };
        const t = p.pick(key, sp, m, i * 5);
        if (t === null) continue;
        const a = acc[i < 24 ? 0 : 1];
        a.n++; a.q += p.lastScore; if (p.lastScore >= GOOD - 1e-6) a.good++; if (p.lastScore >= GOLD - 1e-6) a.gold++;
      }
      for (const topic of Object.keys(TOPICS)) for (let i = 0; i < 120; i++) {
        const sp = (): Speaker => ({ name: 'A', sex: r.chance(0.5) ? 'm' : 'f', age: r.pick(['young', 'adult', 'old'] as const), job: r.chance(0.1) ? 'wildcard' : r.pick(JOBS), role: topic === 'cops' ? 'cop' : topic === 'gang' ? 'gang' : 'civ', temper: r.next(), warmth: r.next(), crew: 'rust' });
        const m: Moment = { time: 'day', weather: 'clear', district: 'downtown', districtName: 'Downtown', stars: 0, crime: 'shooting' };
        const ex = p.pickExchange(topic, sp(), sp(), m, i * 5);
        if (!ex) continue;
        const a = acc[i < 24 ? 2 : 3];
        a.n++; a.q += p.lastScore; if (p.lastScore >= GOOD - 1e-6) a.good++; if (p.lastScore >= GOLD - 1e-6) a.gold++;
      }
      const f = (a: (typeof acc)[number]) => `n ${a.n}, mean ${(a.q / a.n).toFixed(3)}, good+ ${(100 * a.good / a.n).toFixed(1)}%, gold ${(100 * a.gold / a.n).toFixed(1)}%`;
      out.push(`bias ${bias}: lines first 2 min ${f(acc[0])} | next 8 min ${f(acc[1])}\n          talk  first 2 min ${f(acc[2])} | next 8 min ${f(acc[3])}`);
    }
    console.log(out.join('\n'));
  });
});
