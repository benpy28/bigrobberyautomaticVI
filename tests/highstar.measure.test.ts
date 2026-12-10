import { it } from 'vitest';

/**
 * Flat-out getaways at high stars (not part of the normal run):
 *   HS=10 npx vitest run tests/highstar.measure.test.ts
 * HS = seeds per scenario; STARS='3,4,5', CARS='sedan,sports', T = seconds per chase (180), OFF = seed offset.
 * Prints per scenario: police vs. your top speed, time with a police car within 60 m, roadblocks /
 * barricades ordered, rejected (why) and set up, time to the first one, and escapes.
 */
import { blockSummary, ChaseResult, runChase } from './helpers/chaseBot';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined>; stderr: { write(s: string): void } } }).process;

it.skipIf(!env.env.HS)('high-star getaways', () => {
  const t0 = Date.now();
  const n = Number(env.env.HS ?? 4);
  const stars = (env.env.STARS ?? '3,4,5').split(',').map(Number);
  const cars = (env.env.CARS ?? 'sedan,sports').split(',');
  for (const s of stars) {
    for (const car of cars) {
      const rs: ChaseResult[] = [];
      for (let k = 1; k <= n; k++) rs.push(runChase(k + Number(env.env.OFF ?? 0), s, 'flat', Number(env.env.T ?? 180), { tail: env.env.TAIL !== '0', car: car as 'sedan' }));
      env.stderr.write(`\n${s}* flat ${car}: ${blockSummary(rs)}`);
    }
  }
  env.stderr.write(`\ntook ${(Date.now() - t0) / 1000}s\n`);
}, 7200000);
