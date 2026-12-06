import { it } from 'vitest';

/**
 * Step-time measurement (not part of the normal run): the player crosses the city fast and every
 * `Simulation.step` is timed.
 *   BENCH=1 npx vitest run tests/step.measure.test.ts
 * SEEDS='1,2,3', MODES='drive,run,teleport', T = seconds per run.
 */
import { runBench, summarise, type BenchMode } from './helpers/stepBench';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined>; stderr: { write(s: string): void } } }).process;

it.skipIf(!env.env.BENCH)('measure step times', () => {
  const seeds = (env.env.SEEDS ?? '1,2').split(',').map(Number);
  const modes = (env.env.MODES ?? 'drive,run,teleport').split(',') as BenchMode[];
  for (const mode of modes) for (const seed of seeds) env.stderr.write(`\n${summarise(runBench(seed, mode, Number(env.env.T ?? 120)))}\n`);
}, 3600000);
