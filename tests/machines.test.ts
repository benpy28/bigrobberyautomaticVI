import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/game/simulation';
import { emptyInput, InputFrame } from '../src/core/input';
import { Interactable } from '../src/world/interiors';

const DT = 1 / 60;
const run = (sim: Simulation, s: number, f: Partial<InputFrame> = {}) => {
  for (let i = 0; i < Math.round(s / DT); i++) sim.step({ ...emptyInput(), ...f }, DT);
};

function at(sim: Simulation, m: Interactable) {
  sim.player.x = m.x;
  sim.player.z = m.z;
  sim.player.y = m.y;
  sim.step(emptyInput(), DT);
}

describe('machines inside buildings', () => {
  it('rooms have machines: ATMs, vending and coffee machines, jukeboxes, arcade cabinets', () => {
    const sim = new Simulation(41);
    const kinds = new Set(sim.city.machines.map((m) => m.kind));
    for (const k of ['atm', 'vending', 'coffee', 'jukebox', 'arcade', 'fountain']) expect(kinds.has(k as never)).toBe(true);
    // You can stand in front of every one (not inside a wall or furniture).
    for (const m of sim.city.machines.slice(0, 200)) expect(sim.city.buildingAt(m.x, m.z)).toBe(m.building);
  });

  it('a vending machine sells a snack; the ATM banks your cash', () => {
    const sim = new Simulation(41);
    sim.cash = 50;
    sim.player.hunger = 20;
    const vend = sim.city.machines.find((m) => m.kind === 'vending')!;
    at(sim, vend);
    expect(sim.nearMachine).toBe(vend);
    run(sim, 1, { rob: true });
    expect(sim.cash).toBe(47);
    expect(sim.player.hunger).toBeGreaterThan(35);
    const atm = sim.city.machines.find((m) => m.kind === 'atm')!;
    at(sim, atm);
    run(sim, 1, { rob: true });
    expect(sim.cash).toBe(0);
    expect(sim.bank).toBe(47);
  });

  it('the arcade cabinet starts a game; the jukebox plays', () => {
    const sim = new Simulation(41);
    sim.cash = 10;
    let played = 0;
    sim.bus.on('arcade', () => played++);
    at(sim, sim.city.machines.find((m) => m.kind === 'arcade')!);
    run(sim, 1, { rob: true });
    expect(played).toBe(1);
    run(sim, 0.2); // let go
    at(sim, sim.city.machines.find((m) => m.kind === 'jukebox')!);
    run(sim, 1, { rob: true });
    expect(sim.jukebox).not.toBeNull();
  });
});

describe('customers', () => {
  it('stores and diners near you have people inside', () => {
    const sim = new Simulation(41);
    const store = sim.locations.find((l) => l.kind === 'store')!;
    const d = store.building.door;
    const f = { x: Math.sin(d.facing), z: Math.cos(d.facing) };
    sim.player.x = d.x + f.x * 25;
    sim.player.z = d.z + f.z * 25;
    for (let i = 0; i < 60 * 8; i++) sim.step(emptyInput(), 1 / 60);
    const bi = sim.city.buildings.indexOf(store.building);
    const shoppers = sim.peds.filter((p) => p.alive && !p.fixed && sim.city.buildingAt(p.x, p.z) === bi);
    expect(shoppers.length).toBeGreaterThanOrEqual(1);
  });
});
