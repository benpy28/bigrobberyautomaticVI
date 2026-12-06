import { it } from 'vitest';

/**
 * The big tuning batch (not part of the normal run). Hundreds of seeded chases:
 *   N=25 npx vitest run tests/chase.measure.test.ts
 * CIV=1 keeps the pedestrians (to count people hit by the police). SC='[[stars,"evade"|"flee"|"slow"|"park",tail,car?],...]' picks scenarios, T the seconds per chase.
 */
import { runChase, summarise } from './helpers/chaseBot';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined>; stderr: { write(s: string): void } } }).process;

it.skipIf(!env.env.N)('measure', () => {
  const t0 = Date.now();
  const n = Number(env.env.N ?? 4);
  const sc: [number, 'flee' | 'evade' | 'slow' | 'park', boolean, string?][] = env.env.SC
    ? JSON.parse(env.env.SC)
    : [[1, 'evade', true], [2, 'evade', true], [3, 'evade', true], [4, 'evade', true], [2, 'park', true], [1, 'flee', false], [3, 'flee', false]];
  for (const [stars, style, tail, car] of sc) {
    const rs = [];
    for (let s = 1; s <= n; s++) rs.push(runChase(s + Number(env.env.OFF ?? 0), stars, style, Number(env.env.T ?? 180), { tail, car: (car ?? 'sedan') as 'sedan', civilians: !!env.env.CIV }));
    env.stderr.write(`\n${stars}* ${style}${tail ? ' tail' : ''} ${car ?? 'sedan'}: ${summarise(rs)}`);
  }
  env.stderr.write(`\ntook ${(Date.now() - t0) / 1000}s\n`);
}, 3600000);
