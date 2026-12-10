/**
 * A getaway driver who uses throwables (chaseBot's `act` hook): smoke grenades and spike strips out of the
 * window when a pursuer is on its tail. Measured in tests/throwchase.measure.test.ts.
 */
import type { InputFrame } from '../../src/core/input';
import type { Simulation } from '../../src/game/simulation';
import { addToPack, bindFromPack } from '../../src/systems/inventory';

/** Keys (digit index) the bot uses: smoke on 6, spikes on 7. */
const SMOKE_KEY = 5;
const SPIKE_KEY = 6;

export interface GearUse {
  smoke: number;
  spikes: number;
  /** Police cars whose tyres burst on a strip. */
  copTyres: number;
}

/** Give the bot its kit. */
export function gearUp(sim: Simulation, smoke = 4, spikes = 3): void {
  const p = sim.player;
  if (smoke > 0) {
    addToPack(p, 'smoke', smoke);
    bindFromPack(p, p.pack.findIndex((s) => s.id === 'smoke'), SMOKE_KEY);
  }
  if (spikes > 0) {
    addToPack(p, 'spikes', spikes);
    bindFromPack(p, p.pack.findIndex((s) => s.id === 'spikes'), SPIKE_KEY);
  }
}

/**
 * The decision each step: a pursuer seeing you within 70 m behind -> drop a spike strip (every 8 s) and
 * a smoke grenade (every 10 s, once it's well behind). Three steps per use: ready, press, let go.
 */
export function gearAct(use: GearUse): (sim: Simulation, frame: InputFrame, t: number) => InputFrame {
  let phase = 0;
  let key = -1;
  let smokeAt = -99;
  let spikeAt = -99;
  const flatSeen = new Set<number>();
  return (sim, frame, t) => {
    for (const id of sim.police.keys()) {
      const v = sim.vehicleById(id);
      if (v && v.flats && !flatSeen.has(id)) {
        flatSeen.add(id);
        use.copTyres++;
      }
    }
    if (phase === 1) {
      phase = 2;
      return { ...frame, fire: true, firePressed: true };
    }
    if (phase === 2) {
      phase = 0;
      if (key === SMOKE_KEY) use.smoke++;
      else use.spikes++;
      return { ...frame, fire: false };
    }
    const car = sim.playerVehicle;
    if (!car || !sim.liveFix) return frame;
    // The nearest pursuer behind us that can see us.
    const fx = Math.sin(car.heading);
    const fz = Math.cos(car.heading);
    let behind = Infinity;
    for (const [id, u] of sim.police) {
      if (!u.seesPlayer) continue;
      const v = sim.vehicleById(id);
      if (!v || !v.alive) continue;
      const ax = (v.x - car.x) * fx + (v.z - car.z) * fz;
      const lat = Math.abs((v.x - car.x) * fz - (v.z - car.z) * fx);
      if (ax < -4 && ax > -70 && lat < 8) behind = Math.min(behind, -ax);
    }
    if (behind === Infinity) return frame;
    const sp = Math.hypot(car.vx, car.vz);
    if (t - spikeAt > 8 && behind < 45 && sp > 6 && sim.player.keyItems[SPIKE_KEY]) {
      spikeAt = t;
      key = SPIKE_KEY;
      phase = 1;
      return { ...frame, digit: key };
    }
    if (t - smokeAt > 10 && behind > 12 && sim.player.keyItems[SMOKE_KEY]) {
      smokeAt = t;
      key = SMOKE_KEY;
      phase = 1;
      return { ...frame, digit: key };
    }
    return frame;
  };
}
