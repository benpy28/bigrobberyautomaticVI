import { describe, expect, it } from 'vitest';
import { Simulation, PARK_MAX } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { DISTRICT_LIFE, lifeTarget, PED_BASE, TRAFFIC_BASE } from '../src/world/streetLife';
import { crowdFactor, initialWeather } from '../src/world/weather';
import type { Rng } from '../src/core/rng';

const DT = 1 / 60;

/** A downtown pavement corner (Financial District) at late morning. */
function downtown(seed = 3): Simulation {
  const sim = new Simulation(seed);
  sim.clock = 0.45;
  const nodes = sim.city.peds.nodes;
  let best = -1;
  let bd = Infinity;
  nodes.forEach((n, i) => {
    if (!sim.city.peds.edges[i].length || sim.city.districtAt(n.x, n.z).id !== 'downtown') return;
    const d = Math.hypot(n.x, n.z);
    if (d < bd) (bd = d), (best = i);
  });
  const n = nodes[best];
  sim.player.x = n.x;
  sim.player.z = n.z;
  sim.player.y = sim.city.groundHeight(n.x, n.z);
  return sim;
}

function around(sim: Simulation) {
  let peds = 0;
  let parked = 0;
  let traffic = 0;
  for (const p of sim.peds) if (p.alive && p.role === 'civ' && !p.post && Math.hypot(p.x - sim.px, p.z - sim.pz) < 60) peds++;
  for (const v of sim.vehicles) {
    const d = Math.hypot(v.x - sim.px, v.z - sim.pz);
    if (sim.parked.has(v.id) && d < 60) parked++;
    if (sim.traffic.has(v.id) && d < 130) traffic++;
  }
  return { peds, parked, traffic };
}

describe('street life', () => {
  it('busy districts get more people than the quiet ones, and the hour still matters', () => {
    const w = initialWeather();
    const noon = crowdFactor(11, 'peds', w);
    expect(lifeTarget('peds', 'downtown', noon)).toBeGreaterThan(lifeTarget('peds', 'palmcrest', noon) * 2);
    expect(lifeTarget('peds', 'strip', noon)).toBeGreaterThan(PED_BASE * 0.95);
    expect(lifeTarget('peds', 'downtown', crowdFactor(3, 'peds', w))).toBeLessThan(lifeTarget('peds', 'downtown', noon) / 2);
    expect(lifeTarget('traffic', 'downtown', crowdFactor(11, 'traffic', w))).toBeGreaterThan(lifeTarget('traffic', 'palmcrest', crowdFactor(11, 'traffic', w)));
    expect(lifeTarget('traffic', 'downtown', crowdFactor(11, 'traffic', w))).toBeGreaterThanOrEqual(TRAFFIC_BASE * 0.9);
    for (const k of Object.values(DISTRICT_LIFE)) expect(k.peds).toBeGreaterThan(0);
  });

  it('fillAround puts people on the pavement, traffic on the roads and cars at the kerb at once', () => {
    const sim = downtown();
    sim.fillAround();
    const c = around(sim);
    expect(c.peds).toBeGreaterThanOrEqual(18);
    expect(c.parked).toBeGreaterThanOrEqual(8);
    expect(c.traffic).toBeGreaterThanOrEqual(8);
    expect(sim.parked.size).toBeLessThanOrEqual(PARK_MAX);
    // Traffic filled this way is under way, not parked in its lane.
    const moving = [...sim.traffic.keys()].map((id) => sim.vehicleById(id)!).filter((v) => Math.hypot(v.vx, v.vz) > 5);
    expect(moving.length).toBeGreaterThan(sim.traffic.size * 0.5);
  });

  it('after a jump the area tops itself up within a few seconds, only out of view', () => {
    const sim = downtown();
    for (let i = 0; i < 60; i++) sim.step({ ...emptyInput(), cameraYaw: 0 }, DT);
    // Jump across the city.
    const far = sim.city.peds.nodes.find((n, i) => sim.city.peds.edges[i].length && Math.hypot(n.x - sim.px, n.z - sim.pz) > 900 && sim.city.districtAt(n.x, n.z).id === 'canals')!;
    sim.player.x = far.x;
    sim.player.z = far.z;
    sim.player.y = sim.city.groundHeight(far.x, far.z);
    const seen = new Set(sim.peds.map((p) => p.id));
    const seenV = new Set(sim.vehicles.map((v) => v.id));
    const inSight: string[] = [];
    for (let i = 0; i < 60 * 3; i++) {
      sim.step({ ...emptyInput(), cameraYaw: 0.4 }, DT);
      for (const p of sim.peds) {
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        if (!p.post && sim.inView(p.x, p.z)) inSight.push(`person ${p.id}`);
      }
      for (const v of sim.vehicles) {
        if (seenV.has(v.id)) continue;
        seenV.add(v.id);
        if (sim.inView(v.x, v.z, v.y + 1)) inSight.push(`car ${v.id}`);
      }
    }
    expect(inSight).toEqual([]);
    const target = lifeTarget('peds', 'canals', crowdFactor(sim.hour, 'peds', sim.weather));
    expect(sim.streetCrowd()).toBeGreaterThan(target * 0.8);
    expect(around(sim).parked).toBeGreaterThanOrEqual(4);
  });

  it('shop customers do not use up the street crowd', () => {
    const sim = downtown();
    sim.fillAround();
    const before = sim.streetCrowd();
    for (const p of sim.peds.slice(0, 10)) if (p.role === 'civ') p.post = { x: p.x, z: p.z };
    expect(sim.streetCrowd()).toBeLessThan(before);
    sim.populate(true);
    expect(sim.streetCrowd()).toBeGreaterThanOrEqual(before - 1);
  });

  it('the crowd has its own random stream: filling never shifts the main one', () => {
    const a = downtown(5);
    const b = downtown(5);
    a.populate(true);
    a.populate(false);
    const ra = (a as unknown as { rng: Rng }).rng;
    const rb = (b as unknown as { rng: Rng }).rng;
    expect([ra.next(), ra.next(), ra.next()]).toEqual([rb.next(), rb.next(), rb.next()]);
    // Same seed, same fill.
    const c = downtown(5);
    const d = downtown(5);
    c.fillAround();
    d.fillAround();
    expect(c.peds.map((p) => [p.x, p.z])).toEqual(d.peds.map((p) => [p.x, p.z]));
    expect(c.vehicles.map((v) => [v.spec.kind, v.x, v.z])).toEqual(d.vehicles.map((v) => [v.spec.kind, v.x, v.z]));
  });
});
