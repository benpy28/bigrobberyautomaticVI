/**
 * The tank rampage measure (tests/helpers/tankBot.ts): `TANK=1 npx vitest run tests/tank.measure.test.ts`
 * (N=seeds, S=seconds, GAP=seconds between shells (default 2.6: every reload), TRACE=1 for the 10 s trace).
 */
import { describe, it } from 'vitest';
import { describeTankRun, runTankRampage } from './helpers/tankBot';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined>; stderr: { write(s: string): void } } }).process;
const on = !!env.env.TANK;
describe.skipIf(!on)('tank rampage measure', () => {
  it('logs', () => {
    const n = Number(env.env.N ?? 3);
    const s = Number(env.env.S ?? 150);
    for (let k = 0; k < n; k++) {
      const r = runTankRampage(41 + k * 17, s, { fireGap: Number(env.env.GAP ?? 2.6), trace: env.env.TRACE ? (l) => env.stderr.write(l + '\n') : undefined });
      env.stderr.write(describeTankRun(r) + '\n');
    }
  }, 3_600_000);
});
