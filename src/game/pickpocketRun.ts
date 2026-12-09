/**
 * Pickpocketing in the running game (pickpocket.ts has the pure rules). Finds the mark you're behind,
 * runs the hold-E attempt, and settles it: clean, clean but watched (an onlooker can report a theft),
 * or felt (the mark shouts, the brave swing at you, and it's a theft they report).
 */
import { Rng } from '../core/rng';
import { dist } from '../core/math';
import type { InputFrame } from '../core/input';
import { scare, type PedState } from '../ai/peds';
import { behind, CROWD_RANGE, feelChance, PICK_AGAIN, PICK_REACH, PICK_TIME, rollLoot } from '../systems/pickpocket';
import { itemSpec } from '../systems/inventory';
import type { Simulation } from './simulation';

/** Holding E within this of someone's back, you creep (a slow walk) to keep with them. */
const SNEAK_REACH = 3.2;
const SHOUTS = ['Hey! Thief!', 'Get your hand out of my pocket!', 'Pickpocket! Somebody stop him!', 'Oi! That\'s mine!'];

export class PickpocketRun {
  /** The person you could dip right now (the HUD prompt). */
  mark: PedState | null = null;
  /** The attempt under way: who, and how far along (0..1). */
  target: PedState | null = null;
  progress = 0;
  private picked = new Map<number, number>();
  private rng: Rng;

  constructor(private readonly sim: Simulation) {
    this.rng = new Rng((sim.city.seed ^ 0x9c3d) >>> 0);
  }

  prompt(): string | null {
    if (this.target) return `Lifting… ${Math.round(this.progress * 100)}% (stay behind them)`;
    if (this.mark) return 'Hold [E]: pick their pocket';
    return null;
  }

  /** Can this person be dipped (and you, now)? */
  private eligible(p: PedState): boolean {
    if (!p.alive || p.role !== 'civ' || p.fixed || p.down || p.swimming || p.soldier) return false;
    if (p.mode !== 'walk' && p.mode !== 'idle' && p.mode !== 'watch') return false;
    const at = this.picked.get(p.id);
    return at === undefined || this.sim.time - at > PICK_AGAIN;
  }

  step(input: InputFrame, dt: number): void {
    const s = this.sim;
    const pl = s.player;
    this.mark = null;
    const busy = s.mode.mode !== 'onFoot' || s.death || s.riding || pl.swimming || s.gunDrawn() || pl.sprinting
      || s.nearLoot !== null || s.nearMachine !== null || s.nearLocation !== null || s.nearLadder !== null || s.fishing !== null || s.nearService !== null || s.muggingTarget !== null;
    if (busy) {
      pl.sneaking = false;
      this.abort();
      return;
    }
    // The nearest person whose back you're at (and anyone close enough to creep up on, holding E).
    let best = SNEAK_REACH;
    let near: PedState | null = null;
    for (const p of s.peds) {
      if (!this.eligible(p)) continue;
      const d = dist(p.x, p.z, pl.x, pl.z);
      if (d >= best || Math.abs(p.y - pl.y) > 1) continue;
      best = d;
      near = p;
    }
    pl.sneaking = input.rob && near !== null;
    if (near && behind(pl.x, pl.z, near.x, near.z, near.heading)) this.mark = near;
    if (!input.rob) {
      this.abort();
      return;
    }
    if (!this.target) {
      if (!this.mark) return;
      this.target = this.mark;
      this.progress = 0;
    }
    const t = this.target;
    if (!t.alive || !this.eligible(t) || dist(t.x, t.z, pl.x, pl.z) > PICK_REACH + 0.5) {
      this.abort();
      return;
    }
    // Their own eyes on you: caught.
    if (s.seenBy(t)) {
      this.caught(t);
      return;
    }
    this.progress = Math.min(1, this.progress + dt / PICK_TIME);
    if (this.progress < 1) return;
    // Done: did they feel it?
    const onlookers = this.onlookers(t);
    const edge = t.mode === 'watch' || s.detection.witnesses.has(t.id);
    if (this.rng.next() < feelChance(s.persona(t).archetype.id, edge, onlookers)) {
      this.caught(t);
      return;
    }
    this.picked.set(t.id, s.time);
    const loot = rollLoot(s.persona(t).archetype.id, t.wallet, this.rng);
    if (loot.item) {
      if (s.receiveItem(loot.item, 1)) {
        s.markHotGoods(loot.item);
        s.notify(`Lifted: ${itemSpec(loot.item)?.label ?? loot.item}`);
      } else s.notify('Your backpack is full: you let it go');
    } else if (loot.cash > 0) {
      t.wallet = Math.max(0, t.wallet - loot.cash);
      s.addCash(loot.cash, 'Lifted a wallet');
    } else s.notify('Nothing worth taking');
    s.stats.pickpockets = (s.stats.pickpockets ?? 0) + 1;
    // Somebody watching saw your hand go in: a theft they can report (the usual witness rules).
    if (onlookers > 0) s.crime('theft', pl.x, pl.z);
    this.target = null;
    this.progress = 0;
  }

  /** Other people who can see you right now (within CROWD_RANGE). */
  private onlookers(t: PedState): number {
    const s = this.sim;
    let n = 0;
    for (const p of s.peds) {
      if (p === t || !p.alive || p.role !== 'civ' || p.gang !== undefined) continue;
      if (dist(p.x, p.z, s.px, s.pz) > CROWD_RANGE) continue;
      if (s.seenBy(p)) n++;
    }
    return n;
  }

  private caught(t: PedState): void {
    const s = this.sim;
    this.picked.set(t.id, s.time);
    this.target = null;
    this.progress = 0;
    t.heading = Math.atan2(s.px - t.x, s.pz - t.z);
    s.speech = { name: s.speakerName(t), text: this.rng.pick(SHOUTS), t: 2.5 };
    s.notify('Caught with your hand in their pocket!');
    // They report it (the victim is a witness whatever the cone); the brave swing at you first.
    s.crime('theft', s.px, s.pz, { victims: [t.id] });
    if (t.brave && t.gang === undefined) {
      s.startFight(t, -1);
      t.fists = true;
    } else if (t.gang !== undefined) s.startFight(t, -1);
    else if (t.mode !== 'flee' && t.mode !== 'call') scare(t, s.px, s.pz, 1, 10);
  }

  private abort(): void {
    this.target = null;
    this.progress = 0;
  }
}
