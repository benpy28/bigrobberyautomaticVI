import { describe, expect, it } from 'vitest';
import { addCrime, emptyRecord, markKnown, recordRows, threatEffects, threatLevel } from '../src/systems/record';
import { Simulation } from '../src/game/simulation';
import { emptyInput } from '../src/core/input';
import { createPoliceUnit } from '../src/ai/police';

describe('criminal record', () => {
  it('counts crimes, moving them from unsolved to known when reported', () => {
    const r = emptyRecord();
    addCrime(r, 'pedKilled', false);
    addCrime(r, 'pedKilled', false);
    markKnown(r, 'pedKilled');
    const rows = recordRows(r);
    expect(rows[0]).toEqual({ charge: 'Murder', known: 1, unsolved: 1 });
  });

  it('threat level rises with serious known crimes and changes police behaviour', () => {
    const r = emptyRecord();
    expect(threatLevel(r)).toBe(0);
    for (let i = 0; i < 12; i++) markKnown(r, 'pedKilled');
    expect(threatLevel(r)).toBeGreaterThanOrEqual(3);
    const fx = threatEffects(threatLevel(r));
    expect(fx.lethalFrom).toBe(1);
    expect(fx.heatMult).toBeGreaterThan(1);
    for (let i = 0; i < 40; i++) markKnown(r, 'policeKilled');
    expect(threatLevel(r)).toBe(5);
    expect(threatEffects(5).recognised).toBe(true);
  });

  it('a crime seen by police lands on the record as known; an unwitnessed one as unsolved', () => {
    const sim = new Simulation(3);
    sim.peds = [];
    for (const id of [...sim.police.keys()]) sim.vehicles = sim.vehicles.filter((v) => v.id !== id);
    sim.police.clear();
    sim.crime('theft');
    expect(sim.record.unsolved.theft).toBe(1);
    const v = sim.spawnVehicle('cruiser', sim.player.x, sim.player.z + 12, Math.PI);
    v.driver = 'police';
    sim.police.set(v.id, createPoliceUnit(v.id, 'patrol', 0, 1, 1));
    sim.crime('assault');
    expect(sim.record.known.assault).toBe(1);
    expect(sim.record.unsolved.assault ?? 0).toBe(0);
  });

  it('saves and restores progress and the record', () => {
    const a = new Simulation(3);
    a.cash = 12345;
    a.player.locker.push(5);
    a.record.known.bankRobbery = 2;
    a.record.arrests = 3;
    a.step(emptyInput(), 1 / 60);
    const data = JSON.parse(JSON.stringify(a.exportSave()));
    const b = new Simulation(3);
    b.importSave(data);
    expect(b.cash).toBe(12345);
    expect(b.player.locker).toEqual([5]);
    expect(b.player.slots).toEqual(a.player.slots);
    expect(b.record.known.bankRobbery).toBe(2);
    expect(b.record.arrests).toBe(3);
  });
});
