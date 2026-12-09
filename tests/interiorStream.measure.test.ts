import { it } from 'vitest';
import * as THREE from 'three';
import { City } from '../src/world/city';
import { buildInteriorsHD } from '../src/render/interiorsHD';

/**
 * Ultra interior streaming cost in Node (not part of the normal run): the camera jumps to the
 * hospital (a respawn) and then drives across the city at 50 m/s; every `stream` call is timed.
 *   BENCH=1 npx vitest run tests/interiorStream.measure.test.ts
 */
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined>; stderr: { write(s: string): void } } }).process;

it.skipIf(!env.env.BENCH)('measure interior streaming', () => {
  const city = new City(Number(env.env.SEED ?? 1));
  const view = buildInteriorsHD(city, { value: 0 });
  const cam = new THREE.PerspectiveCamera();
  const times: number[] = [];
  const run = (label: string, frames: number, move: (f: number) => void) => {
    times.length = 0;
    for (let f = 0; f < frames; f++) {
      move(f);
      const t0 = performance.now();
      view.stream(cam, 1 / 60);
      times.push(performance.now() - t0);
    }
    const s = [...times].sort((a, b) => a - b);
    const over = times.filter((t) => t > 10).length;
    env.stderr.write(`${label}: ${frames} frames, p50 ${s[frames >> 1].toFixed(2)} p99 ${s[Math.floor(frames * 0.99)].toFixed(2)} max ${s[frames - 1].toFixed(1)} ms, >10 ms: ${over}, first 10: ${times.slice(0, 10).map((t) => t.toFixed(1)).join(' ')}\n`);
  };
  // settle at the origin
  cam.position.set(0, 2, 0);
  run('settle', 600, () => {});
  const h = city.buildings.find((b) => b.interior === 'hospital')!;
  run('jump to hospital', 300, () => cam.position.set(h.door.x, 2, h.door.z));
  const z = city.roadsZ[Math.floor(city.roadsZ.length / 2)].c;
  run('drive 50 m/s', 60 * 40, (f) => cam.position.set(city.bounds.minX + 100 + f * (50 / 60), 2, z));
}, 3600000);
