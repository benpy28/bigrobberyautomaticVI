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
    expect(trackedStep(sim, `heist:${i}`)!.label).toMatch(/cased: buy a drill or a charge in Plans/);
    sim.receiveItem('drill', 1);
    const step = trackedStep(sim, `heist:${i}`)!;
    expect(step.label).toMatch(/^Hit the .*hold E at the safe/);
    expect(step).toMatchObject({ x: t.safeX, z: t.safeZ });
    sim.step(emptyInput(), 1 / 60);
    expect(sim.waypoint).toMatchObject({ x: t.safeX, z: t.safeZ }); // the pin follows
    sim.heists.again.set(t.kind, sim.time + 600);
    expect(trackedStep(sim, `heist:${i}`)!.label).toMatch(/laying low/);
  });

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
