/**
 * A walk through the city along the pavement graph with the real voice-line banks, logging every line
 * heard and its quality score (quality.ts): the picker is wrapped so each line it hands out (and each
 * turn of a conversation) remembers its score. Used by the real-banks walk in talk.test.ts and by
 * talkstart.measure.test.ts (before / after the lean towards the better lines).
 */
import { Rng } from '../../src/core/rng';
import { emptyInput } from '../../src/core/input';
import { Simulation } from '../../src/game/simulation';
import { TalkRun } from '../../src/game/talkRun';
import { GOLD, GOOD } from '../../src/systems/lines/quality';

export interface Heard { t: number; key: string; prio: number; name: string; text: string; score: number; exchange: boolean }

/** `rig` false: no lean and no session-start boost (the old behaviour). */
export function talkWalk(seed: number, secs: number, rig = true): { sim: Simulation; log: Heard[]; exStarts: number[] } {
  const was = TalkRun.rig;
  TalkRun.rig = rig;
  const sim = new Simulation(seed);
  TalkRun.rig = was;
  const scores = new Map<string, number>();
  const exTexts = new Set<string>();
  const exStarts: number[] = [];
  const pk = sim.talk.picker;
  // (scores by the filled text: the picker keeps the score of what it last handed out)
  const pick = pk.pick.bind(pk);
  pk.pick = (key, s, m, now, other, key2) => {
    const t = pick(key, s, m, now, other, key2);
    if (t !== null) scores.set(t, pk.lastScore);
    return t;
  };
  const pickEx = pk.pickExchange.bind(pk);
  pk.pickExchange = (topic, a, b, m, now) => {
    const ex = pickEx(topic, a, b, m, now);
    if (ex) exStarts.push(now);
    if (ex) for (const turn of ex.turns) {
      scores.set(turn.text, pk.lastScore);
      exTexts.add(turn.text);
    }
    return ex;
  };
  const g = sim.city.peds;
  let node = g.nearest(sim.player.x, sim.player.z);
  let prev = node;
  const r = new Rng(seed);
  const log: Heard[] = [];
  let last = -1;
  for (let i = 0; i < secs * 60; i++) {
    const n = g.nodes[node];
    const dx = n.x - sim.player.x, dz = n.z - sim.player.z;
    if (Math.hypot(dx, dz) < 0.8) {
      const nb = g.neighbours(node).filter((k) => k !== prev);
      prev = node;
      node = nb.length ? nb[Math.floor(r.next() * nb.length)] : prev;
      sim.step({ ...emptyInput(), moveZ: 1, cameraYaw: sim.player.heading }, 1 / 60);
    } else sim.step({ ...emptyInput(), moveZ: 1, cameraYaw: Math.atan2(dx, dz) }, 1 / 60);
    if (sim.speech && sim.speech.serial !== last) {
      last = sim.speech.serial;
      const text = sim.speech.text;
      log.push({ t: sim.time, key: sim.speech.key ?? '', prio: sim.speech.prio, name: sim.speech.name, text, score: scores.get(text) ?? 0, exchange: exTexts.has(text) });
    }
  }
  return { sim, log, exStarts };
}

/** Counts over a stretch of a walk: lines, mean score of the scored ones, good / gold lines, exchanges. */
export function talkSummary(log: Heard[], exStarts: number[], from: number, to: number) {
  const part = log.filter((l) => l.t >= from && l.t < to);
  const scored = part.filter((l) => l.score > 0);
  return {
    lines: part.length,
    mean: scored.length ? scored.reduce((a, l) => a + l.score, 0) / scored.length : 0,
    good: scored.filter((l) => l.score >= GOOD - 1e-6).length,
    gold: scored.filter((l) => l.score >= GOLD - 1e-6).length,
    exchangeTurns: part.filter((l) => l.exchange).length,
    /** Conversations started (the first turn may be cut short if you walk off). */
    exchanges: exStarts.filter((t) => t >= from && t < to).length,
  };
}
