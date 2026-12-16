import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, type InputFrame } from '../src/core/input';
import { activityObjective, CONTRACT_AREA, mapTarget, ORDER_AREA, refOfAction, trackedStep, waypointDone } from '../src/systems/tracking';
import { routeWanted, GPS_DONE } from '../src/systems/gps';
import { makeContract } from '../src/systems/contracts';
import { Rng } from '../src/core/rng';

const act = (sim: Simulation, id: string) => {
  const f: InputFrame = { ...emptyInput(), action: { type: 'service', id: `act:${id}` } };
  sim.step(f, 1 / 60);
};

/** A chop-shop order in hand (as if it came by text). */
function giveOrder(sim: Simulation) {
  sim.chop.order = { kind: 'sports', colour: 'black', x: sim.px + 400, z: sim.pz, heading: 0, paint: 0x111111, district: 'Somewhere' };
}

describe('tracking: what you picked last wins', () => {
  it('a heist picked in Plans beats an older car order, and reads as its next step', () => {
    const sim = new Simulation(3);
    giveOrder(sim);
    expect(sim.objectiveLine()).toMatch(/^Order:/);
    const club = sim.heists.targets.findIndex((t) => t.kind === 'club');
    const t = sim.heists.targets[club];
    act(sim, `mark:heist:${club}`);
    expect(sim.waypoint?.ref).toBe(`heist:${club}`);
    const district = sim.city.districtAt(t.doorX, t.doorZ).name;
    expect(sim.objectiveLine()).toContain(`Case the ${t.name} (${district}): hang by the door, gun away`);
    // The marker / route point at the door, with the casing zone.
    const m = mapTarget(sim)!;
    expect(m).toMatchObject({ x: t.doorX, z: t.doorZ });
    expect(m.area).toBeGreaterThan(0);
    expect(sim.jobMarker()).toMatchObject({ x: t.doorX, z: t.doorZ });
    // The phone row's action is this ref (TRACKING ✓); again: stop tracking, and the order is back.
    expect(refOfAction(`mark:heist:${club}`)).toBe(`heist:${club}`);
    act(sim, `mark:heist:${club}`);
    expect(sim.waypoint).toBeNull();
    expect(sim.objectiveLine()).toMatch(/^Order:/);
  });

  it('a tracked heist moves on with its steps: cased -> prep -> the safe; cooling down', () => {
    const sim = new Simulation(3);
    const i = 0;
    const t = sim.heists.targets[i];
    act(sim, `mark:heist:${i}`);
    sim.heists.cased.add(t.kind);
    // No tool: the phone, named (no place to go: a small pin on the safe, no beam, no distance).
    const prep = trackedStep(sim, `heist:${i}`)!;
    expect(prep.label).toMatch(/cased\. Next: phone \(P\) > Work > Plans > buy a safe drill or a thermal charge$/);
    expect(prep).toMatchObject({ x: t.safeX, z: t.safeZ, marker: false, subtle: true });
    sim.receiveItem('drill', 1);
    const step = trackedStep(sim, `heist:${i}`)!;
    // Outside: the safe itself, the distance to the safe.
    expect(step.label).toBe(`Go to the safe in the ${t.name} (${Math.round(Math.hypot(t.safeX - sim.px, t.safeZ - sim.pz))} m)`);
    expect(step).toMatchObject({ x: t.safeX, z: t.safeZ, marker: true, subtle: false });
    sim.step(emptyInput(), 1 / 60);
    expect(sim.waypoint).toMatchObject({ x: t.safeX, z: t.safeZ }); // the pin follows
    expect(sim.jobMarker()).toMatchObject({ x: t.safeX, z: t.safeZ });
    expect(mapTarget(sim)).toMatchObject({ x: t.safeX, z: t.safeZ });
    // Inside, a few metres off: where it is; at it: what to press.
    const b = sim.city.buildings[t.building];
    sim.player.x = t.safeX + (b.door.x - t.safeX) * 0.4;
    sim.player.z = t.safeZ + (b.door.z - t.safeZ) * 0.4;
    if (sim.city.buildingAt(sim.player.x, sim.player.z) === t.building) expect(trackedStep(sim, `heist:${i}`)!.label).toMatch(/^Safe: in the back office, hold E at it to drill it \(\d+ m\)$/);
    sim.player.x = t.safeX;
    sim.player.z = t.safeZ;
    sim.player.y = b.base;
    expect(trackedStep(sim, `heist:${i}`)!.label).toBe('At the safe: hold E to drill it');
    sim.heists.again.set(t.kind, sim.time + 600);
    expect(trackedStep(sim, `heist:${i}`)!.label).toMatch(/laying low/);
  });

  it('casing done: the heist is tracked by itself, and each step pins its own place', () => {
    const sim = new Simulation(3);
    const i = sim.heists.targets.findIndex((t) => t.kind === 'club');
    const t = sim.heists.targets[i];
    expect(sim.waypoint).toBeNull();
    // Hang by the door until it's cased (nobody chosen it in the phone).
    sim.player.x = t.doorX;
    sim.player.z = t.doorZ;
    sim.player.y = sim.city.groundHeight(t.doorX, t.doorZ);
    for (let k = 0; k < 60 * 120 && !sim.heists.cased.has(t.kind); k++) sim.step(emptyInput(), 1 / 60);
    expect(sim.heists.cased.has(t.kind)).toBe(true);
    expect(sim.waypoint?.ref).toBe(`heist:${i}`);
    expect(sim.objectiveLine()).toMatch(/Next: phone \(P\) > Work > Plans/);
    expect(mapTarget(sim)).toMatchObject({ x: t.safeX, z: t.safeZ });
    // Buying the drill in Plans: the next line is the safe, with its distance.
    sim.cash = 10000;
    act(sim, 'buy:drill');
    expect(sim.objectiveLine()).toMatch(new RegExp(`^Go to the safe in the .* \\((\\d+) m\\)$`));
    const d = Number(/\((\d+) m\)$/.exec(sim.objectiveLine())![1]);
    expect(Math.abs(d - Math.hypot(t.safeX - sim.px, t.safeZ - sim.pz))).toBeLessThan(1);
    expect(sim.jobMarker()).toMatchObject({ x: t.safeX, z: t.safeZ });
  }, 120000);

  it('a den: ask for work; taking a contract tracks it; done: back to the den', () => {
    const sim = new Simulation(5);
    act(sim, 'mark:den:0');
    const den = sim.contracts.dens[0];
    expect(sim.objectiveLine()).toContain(`Ask ${den.handler} for work: T at ${den.name}`);
    sim.contracts.contract = makeContract(1, den, 0, sim.city, new Rng(9), { x: sim.px, z: sim.pz });
    sim.step(emptyInput(), 1 / 60);
    // Taking it switches what you track to the contract; its unseen target is a zone to search.
    expect(sim.waypoint?.ref).toBe('contract');
    expect(sim.objectiveLine()).toMatch(/^Contract:/);
    expect(mapTarget(sim)!.area).toBe(CONTRACT_AREA);
    sim.contracts.contract.done = true;
    sim.step(emptyInput(), 1 / 60);
    expect(sim.objectiveLine()).toMatch(/Collect from/);
    expect(mapTarget(sim)).toMatchObject({ x: den.x, z: den.z });
  });

  it('an order tracked from the text; a race meet out of hours says when', () => {
    const sim = new Simulation(6);
    giveOrder(sim);
    act(sim, 'mark:order');
    expect(sim.waypoint?.ref).toBe('order');
    expect(mapTarget(sim)!.area).toBe(ORDER_AREA);
    sim.chop.order = null;
    sim.step(emptyInput(), 1 / 60);
    expect(sim.waypoint).toBeNull();
    sim.clock = 12 / 24;
    act(sim, 'mark:race:0');
    expect(sim.objectiveLine()).toMatch(/racers meet 22:00-04:00/);
    sim.clock = 23 / 24;
    expect(sim.objectiveLine()).toMatch(/pull up in a car, hold E to pay in/);
  });

  it('a ping or a place lets go on arrival; an activity only when it moves on', () => {
    const sim = new Simulation(2);
    sim.setWaypoint(sim.px + 300, sim.pz, 'Your ping');
    expect(waypointDone(sim)).toBe(false);
    sim.player.x += 295;
    expect(waypointDone(sim)).toBe(true);
    sim.setWaypoint(sim.px, sim.pz, sim.heists.targets[0].name, 'heist:0');
    expect(waypointDone(sim)).toBe(false);
  });

  it('nothing to do: no objective, no target, no route', () => {
    const sim = new Simulation(8);
    expect(activityObjective(sim)).toBeNull();
    expect(mapTarget(sim)).toBeNull();
    expect(routeWanted(0, 0, null)).toBe(false);
    expect(routeWanted(0, 0, { x: GPS_DONE - 1, z: 0 })).toBe(false);
    expect(routeWanted(0, 0, { x: 200, z: 0 })).toBe(true);
    expect(routeWanted(0, 0, { x: 40, z: 0, area: 90 })).toBe(false);
  });
});
