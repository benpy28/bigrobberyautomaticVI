import { describe, expect, it } from 'vitest';
import { LANDING_REACH, Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { dist } from '../src/core/math';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function onCanalJetski() {
  const sim = new Simulation(41);
  for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
  sim.police.clear();
  const canal = sim.city.water.find((w) => w.kind === 'canal' && w.moor)!;
  const ski = sim.vehicles.find((v) => v.spec.kind === 'jetski' && sim.city.waterAt(v.x, v.z) === canal)!;
  // Walk up to it on the quay and climb on.
  const quay = sim.landingFor(ski)!;
  sim.player.x = quay.x;
  sim.player.z = quay.z;
  sim.player.y = sim.city.groundHeight(sim.player.x, sim.player.z);
  sim.step(emptyInput(), DT);
  sim.step({ ...emptyInput(), interact: true }, DT);
  run(sim, 1.5);
  return { sim, canal, ski };
}

describe('waterways', () => {
  it('every canal, the river and each lake has boats moored at the quay', () => {
    const sim = new Simulation(41);
    // Canals and the river are split into stretches (one per block); count boats per body of water.
    for (const name of new Set(sim.city.water.map((w) => w.name))) {
      const boats = sim.vehicles.filter((v) => v.spec.body === 'boat' && sim.city.waterAt(v.x, v.z)?.name === name);
      expect(boats.length, name).toBeGreaterThanOrEqual(2);
      for (const b of boats) expect(Math.abs(b.y - sim.city.waterAt(b.x, b.z)!.level)).toBeLessThan(0.2);
    }
  });

  it('a jet ski runs the length of a canal, under the bridges, and never leaves the water', () => {
    const { sim, canal, ski } = onCanalJetski();
    expect(sim.playerVehicle).toBe(ski);
    const x0 = ski.x;
    // The canal bends: steer along its centre line (stretch by stretch).
    const c = sim.city;
    const shapeAt = (x: number) => {
      let i = 0;
      while (i + 1 < c.roadsX.length - 1 && c.roadsX[i + 1].c <= x) i++;
      const bz = c.blocks.find((b) => b.band && c.waterAt(b.box.minX + 1, (b.box.minZ + b.box.maxZ) / 2)?.name === canal.name)!.bz;
      return c.bandShape(Math.min(i, c.roadsX.length - 2), bz)!;
    };
    for (let i = 0; i < 60 * 12; i++) {
      const sh = shapeAt(ski.x);
      const ahead = shapeAt(ski.x + 6).zc(ski.x + 6);
      ski.heading = Math.atan2(6, ahead - ski.z);
      ski.z = Math.min(Math.max(ski.z, sh.zc(ski.x) - sh.half(ski.x) + 1), sh.zc(ski.x) + sh.half(ski.x) - 1);
      sim.step({ ...emptyInput(), moveZ: 1 }, DT);
      expect(sim.city.waterAt(ski.x, ski.z)?.name).toBe(canal.name);
      // Riding on the water of whichever stretch it's in (levels step under the bridges).
      expect(Math.abs(ski.y - sim.city.waterAt(ski.x, ski.z)!.level)).toBeLessThan(0.6);
    }
    expect(ski.x - x0).toBeGreaterThan(150); // through several bridges
  });

  it('you step off onto the quay, not into the canal', () => {
    const { sim, ski } = onCanalJetski();
    run(sim, 0.5);
    const at = { x: ski.x, z: ski.z };
    sim.step({ ...emptyInput(), interact: true }, DT);
    run(sim, 1.5);
    expect(sim.mode.mode).toBe('onFoot');
    expect(sim.city.waterLevelAt(sim.player.x, sim.player.z)).toBeNull();
    // Right beside where the boat was: on the quay, not across the canal.
    expect(dist(sim.player.x, sim.player.z, at.x, at.z)).toBeLessThan(LANDING_REACH + 1.5);
  });

  it('wanted on a canal: the water police launch on that canal', () => {
    const { sim, canal, ski } = onCanalJetski();
    sim.wanted.setMinimum(3);
    run(sim, 1);
    const pb = sim.vehicles.find((v) => v.spec.kind === 'policeboat');
    expect(pb).toBeTruthy();
    expect(sim.city.waterAt(pb!.x, pb!.z)?.name).toBe(canal.name);
    expect(dist(pb!.x, pb!.z, ski.x, ski.z)).toBeLessThan(120);
  });
});
