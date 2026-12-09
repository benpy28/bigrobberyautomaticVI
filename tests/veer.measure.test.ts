import { it } from 'vitest';
import { emptyInput } from '../src/core/input';
import { Simulation } from '../src/game/simulation';
import { forwardSpeed } from '../src/vehicle/vehicle';
import type { VehicleKind } from '../src/vehicle/specs';

/**
 * "The car drifts to one side when driving straight at speed": the sim side of it. The player's car on a
 * straight avenue, zero steering input, speed held at 30-50 m/s for 4 s through the full Simulation (traffic
 * and people cleared off the road). Logs the sideways drift from the starting line, the heading change, the
 * largest yaw rate and the cross slope / surface under the car. Not part of the normal run:
 *   BENCH=1 npx vitest run tests/veer.measure.test.ts
 */
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined>; stderr: { write(s: string): void } } }).process;
const DT = 1 / 60;

it.skipIf(!env.env.BENCH)('straight-line veer at speed, zero steer', () => {
  const out: string[] = [];
  const runs: { kind: VehicleKind; target: number; dir: number; side: number }[] = [];
  for (const kind of ['sports', 'sedan', 'supercar', 'muscle'] as VehicleKind[]) for (const target of [30, 40, 50]) for (const dir of [1, -1]) runs.push({ kind, target, dir, side: 0 });
  // A car with one side bent in a crash (v.damage.right / left): `pull` in tyreStep.
  for (const side of [0.1, 0.3, 1]) for (const target of [30, 50]) runs.push({ kind: 'sports', target, dir: 1, side });
  {
    for (const { kind, target, dir, side } of runs) {
      {
        const sim = new Simulation(1);
        const city = sim.city;
        // The avenues (the wide z roads), a straight run along x on the right-hand lane.
        const aves = city.roadsZ.filter((r) => r.width >= 14);
        const road = aves[Math.floor(aves.length / 2)];
        const heading = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        const z = road.c - dir * 3.5;
        const x0 = dir > 0 ? -350 : 250;
        sim.peds = [];
        for (const v of [...sim.vehicles]) v.x += 1e5;
        const v = sim.spawnVehicle(kind, x0, z, heading);
        v.driver = 'player';
        sim.mode = { mode: 'driving', vehicleId: v.id, timer: 0, jacking: false };
        sim.player.x = v.x;
        sim.player.z = v.z;
        v.damage.right = side;
        v.vx = Math.sin(heading) * target;
        v.vz = Math.cos(heading) * target;
        let maxYaw = 0;
        let maxSlope = 0;
        const surf = new Set<string>();
        let lat = 0;
        const at: string[] = [];
        let steps = 0;
        const t0 = sim.time;
        for (let i = 0; i < 240; i++) {
          // Clear anything that wandered onto the road ahead.
          for (const o of sim.vehicles) if (o !== v && Math.abs(o.z - z) < 12 && Math.abs(o.x - v.x) < 120) o.x += 1e5;
          sim.peds = [];
          const inp = emptyInput();
          const fs = forwardSpeed(v);
          inp.moveZ = fs < target - 0.3 ? 1 : fs > target + 0.3 ? -0.3 : 0.2;
          inp.moveX = 0;
          inp.cameraYaw = heading;
          sim.step(inp, DT);
          if (sim.mode.mode !== 'driving') break;
          maxYaw = Math.max(maxYaw, Math.abs(v.yawRate));
          maxSlope = Math.max(maxSlope, Math.abs(v.slopeR));
          surf.add(v.surface);
          lat = (v.z - z) * dir; // + = drifted right of the travel direction (right(h) = (-cos h, sin h))
          steps++;
          if (steps === 60 || steps === 120) at.push(`${steps / 60} s: ${lat.toFixed(2)} m / ${(((((v.heading - heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * 180) / Math.PI).toFixed(2)} deg`);
        }
        const dh = ((v.heading - heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        out.push(
          `${kind.padEnd(9)}${side ? ` right side damage ${side}` : ''} ${String(target).padStart(2)} m/s dir ${dir > 0 ? '+x' : '-x'}: ${steps} steps (${(sim.time - t0).toFixed(1)} s), ` +
            `travelled ${Math.abs(v.x - x0).toFixed(0)} m, lateral drift ${lat.toFixed(3)} m (+ = right) [${at.join(', ')}], heading change ${((dh * 180) / Math.PI).toFixed(3)} deg, ` +
            `max |yawRate| ${maxYaw.toFixed(4)} rad/s, max |slopeR| ${maxSlope.toFixed(3)}, surfaces ${[...surf].join('/')}, steer ${v.steer.toFixed(3)}, damage pull ${(v.damage.right - v.damage.left).toFixed(2)}`,
        );
      }
    }
  }
  env.stderr.write(out.join('\n') + '\n');
}, 600000);
