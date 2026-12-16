/**
 * The fence in the running game (fence.ts has the prices). Call from the phone (Work > Contacts) and
 * they name a spot a short walk away; they're there (out of your sight when they arrive) for a few
 * minutes. T sells everything they buy at once. Not while you're wanted: they won't come, and if the
 * heat turns up while they wait they're gone.
 */
import { Rng } from '../core/rng';
import { dist } from '../core/math';
import type { PedState } from '../ai/peds';
import { CALL_AGAIN, fenceOffer, MEET_WAIT } from '../systems/fence';
import { countOf, itemSpec, takeFromPack } from '../systems/inventory';
import type { Simulation } from './simulation';

const NAME = 'Silk';

export class FenceRun {
  /** Where and until when the fence waits. */
  meeting: { x: number; z: number; until: number } | null = null;
  fence: PedState | null = null;
  private rng: Rng;
  private callAt = -999;

  constructor(private readonly sim: Simulation) {
    this.rng = new Rng((sim.city.seed ^ 0xfe9c) >>> 0);
  }

  get name(): string {
    return NAME;
  }

  keepsPed(id: number): boolean {
    return !!this.fence && this.fence.id === id;
  }

  /** Phone: ask for a meet. */
  call(): void {
    const s = this.sim;
    if (s.wanted.stars > 0) {
      s.notify(`${NAME}: "You're hot. Call me when it's quiet."`);
      return;
    }
    if (this.meeting) {
      s.notify(`${NAME}: "I'm already waiting. Where are you?"`);
      return;
    }
    if (s.time - this.callAt < CALL_AGAIN) {
      s.notify(`${NAME} isn't picking up. Try again in a minute.`);
      return;
    }
    this.callAt = s.time;
    // A quiet bit of pavement 100-250 m away (never in the middle of a road).
    const g = s.city.peds;
    const ring = s.nodesNear('peds', s.px, s.pz, 100, 250);
    for (let i = 0; i < 40 && ring.length; i++) {
      const n = g.nodes[ring[this.rng.int(0, ring.length - 1)]];
      if (s.city.isOnRoad(n.x, n.z) || s.city.waterAt(n.x, n.z)) continue;
      this.meeting = { x: n.x, z: n.z, until: s.time + MEET_WAIT };
      s.notify(`${NAME}: "${s.city.districtAt(n.x, n.z).name}. Come alone. I'll wait a few minutes."`);
      return;
    }
    s.notify(`${NAME}: "Not around your way. Call me from somewhere else."`);
  }

  objective(): { label: string; x: number; z: number; marker: boolean; subtle: boolean } | null {
    const m = this.meeting;
    if (!m) return null;
    const s = this.sim;
    const left = Math.max(0, Math.ceil((m.until - s.time) / 60));
    return { label: `Meet ${NAME} the fence (${Math.round(dist(m.x, m.z, s.px, s.pz))} m, ${left} min)`, x: m.x, z: m.z, marker: true, subtle: false };
  }

  prompt(): string | null {
    const t = this.sim.talkTarget;
    if (!t || t !== this.fence) return null;
    const goods = fenceOffer(this.sim.player.pack);
    return goods.length ? `[T] Sell ${NAME} your goods (~$${goods.reduce((a, g) => a + g.each * g.n, 0).toLocaleString()})` : `[T] Talk to ${NAME}`;
  }

  /** T at the fence: sell everything they buy. */
  talk(p: PedState): boolean {
    if (p !== this.fence) return false;
    const s = this.sim;
    const say = (text: string) => {
      s.say(text, { name: `${NAME}, fence`, ped: p, t: 3 + text.length * 0.04, prio: 3 });
    };
    if (s.wanted.stars > 0) {
      say('Cops? No. We never met.');
      this.leave();
      return true;
    }
    const goods = fenceOffer(s.player.pack);
    if (!goods.length) {
      say('You called me out here for nothing? Bring me something.');
      return true;
    }
    let total = 0;
    for (const g of goods) {
      const n = takeFromPack(s.player, g.id, countOf(s.player.pack, g.id));
      total += n * g.each;
    }
    const what = goods.map((g) => `${itemSpec(g.id)?.label ?? g.id} x${g.n}`).join(', ');
    s.addCash(total, `${NAME} bought ${what}`);
    const done = this.rng.pick(['Pleasure doing business.', 'Nice. Don\'t call me for a while.', 'Clean enough. Here.']);
    say(s.talk.line('fenceTalk', s.talk.speakerOf(p), p.x, p.z) ?? done);
    this.leave();
    return true;
  }

  step(): void {
    const s = this.sim;
    const m = this.meeting;
    if (!m) return;
    if (s.time > m.until || s.wanted.stars > 0) {
      if (s.wanted.stars > 0) s.notify(`${NAME} saw the police about and left.`);
      else s.notify(`${NAME} got tired of waiting.`);
      this.leave();
      return;
    }
    if (!this.fence && dist(m.x, m.z, s.px, s.pz) < 70 && !s.inView(m.x, m.z)) {
      const p = s.spawnPedFrom(this.rng, m.x, m.z);
      p.fixed = { x: m.x, z: m.z, facing: Math.atan2(s.px - m.x, s.pz - m.z) };
      p.mode = 'idle';
      p.armed = true;
      p.brave = true;
      p.shirt = 0x2b2d42;
      p.wallet = 1500;
      this.fence = p;
    }
  }

  /** Off they go (the population pass takes them once they're out of your sight). */
  private leave(): void {
    const f = this.fence;
    if (f && f.alive) {
      f.fixed = null;
      f.mode = 'walk';
    }
    this.fence = null;
    this.meeting = null;
  }
}
