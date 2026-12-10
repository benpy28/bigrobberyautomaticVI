import { it } from 'vitest';

/**
 * Do smoke and spike strips help a getaway? The same seeded chases with and without them (not part of the
 * normal run):
 *   THROWS=12 npx vitest run tests/throwchase.measure.test.ts
 * STARS='[3,4]' picks the star levels, T the seconds per chase, OFF a seed offset.
 */
import { runChase, summarise } from './helpers/chaseBot';
import { gearAct, gearUp, type GearUse } from './helpers/throwBot';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined>; stderr: { write(s: string): void } } }).process;

it.skipIf(!env.env.THROWS)('measure: smoke + spikes vs none', () => {
  const n = Number(env.env.THROWS ?? 4);
  const stars: number[] = JSON.parse(env.env.STARS ?? '[3,4]');
  const T = Number(env.env.T ?? 180);
  for (const st of stars) {
    const plain = [];
    const geared = [];
    const use: GearUse = { smoke: 0, spikes: 0, copTyres: 0 };
    for (let s = 1; s <= n; s++) {
      const seed = s + Number(env.env.OFF ?? 0);
      plain.push(runChase(seed, st, 'evade', T, { tail: true }));
      geared.push(runChase(seed, st, 'evade', T, { tail: true, setup: (sim) => gearUp(sim), act: gearAct(use) }));
    }
    env.stderr.write(`\n${st}* evade tail, no kit:   ${summarise(plain)}`);
    env.stderr.write(`\n${st}* evade tail, smoke+spikes: ${summarise(geared)}`);
    env.stderr.write(`\n   used: smoke ${use.smoke} spikes ${use.spikes}, police cars with burst tyres ${use.copTyres}\n`);
  }
}, 7200000);
