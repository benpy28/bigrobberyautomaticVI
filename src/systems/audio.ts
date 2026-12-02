/**
 * Tiny procedural WebAudio sound set: guns, explosions, engine, sirens,
 * cash ding. No audio files needed. Purely cosmetic (reads sim state).
 */
import type { Simulation } from '../game/simulation';
import { speed } from '../vehicle/vehicle';
import { WEAPONS } from '../player/player';

export class AudioFx {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private engine?: { osc: OscillatorNode; osc2: OscillatorNode; gain: GainNode; filter: BiquadFilterNode };
  private siren?: { osc: OscillatorNode; gain: GainNode };
  private lastShots = 0;
  private lastCopShots = 0;
  private lastExplosions = 0;
  private lastBeat = 0;
  muted = false;

  constructor(private readonly sim: Simulation) {
    sim.bus.on('cash', ({ amount }) => this.ding(amount));
    sim.bus.on('wantedChanged', ({ stars, previous }) => {
      if (stars > previous) this.blip(220, 0.25, 'square');
    });
    sim.bus.on('notify', () => this.blip(880, 0.05, 'sine'));
  }

  /** Must be called from a user gesture. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const osc2 = ctx.createOscillator();
    osc2.type = 'square';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 600;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    osc.start();
    osc2.start();
    this.engine = { osc, osc2, gain, filter };
    const so = ctx.createOscillator();
    so.type = 'triangle';
    const sg = ctx.createGain();
    sg.gain.value = 0;
    so.connect(sg);
    sg.connect(this.master);
    so.start();
    this.siren = { osc: so, gain: sg };
  }

  toggleMute(): void {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.value = this.muted ? 0 : 0.5;
  }

  private burst(freq: number, q: number, dur: number, vol: number, type: BiquadFilterType = 'bandpass'): void {
    if (!this.ctx || this.muted) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    const t = this.ctx.currentTime;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  private blip(freq: number, dur: number, type: OscillatorType, vol = 0.12, delay = 0): void {
    if (!this.ctx || this.muted) return;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = this.ctx.createGain();
    const t = this.ctx.currentTime + delay;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private ding(amount: number): void {
    if (amount <= 0) return;
    this.blip(1318, 0.15, 'sine', 0.08);
    this.blip(1760, 0.25, 'sine', 0.08, 0.08);
  }

  update(): void {
    if (!this.ctx || !this.engine || !this.siren) return;
    const sim = this.sim;
    const c = sim.counters;
    if (c.shots > this.lastShots) {
      const w = WEAPONS[sim.player.weapon];
      if (w.id === 'shotgun' || w.id === 'autoshotgun') this.burst(500, 0.6, 0.35, 0.9, 'lowpass');
      else if (w.id === 'sniper' || w.id === 'revolver') this.burst(700, 0.5, 0.5, 1.0, 'lowpass');
      else if (w.id === 'launcher') this.burst(300, 0.5, 0.6, 0.6, 'lowpass');
      else this.burst(1400, 0.8, 0.12, 0.6);
    }
    if (c.copShots > this.lastCopShots) this.burst(1000, 1, 0.1, 0.25);
    if (c.explosions > this.lastExplosions) this.burst(120, 0.4, 1.6, 1.2, 'lowpass');
    this.lastShots = c.shots;
    this.lastCopShots = c.copShots;
    this.lastExplosions = c.explosions;

    const v = sim.playerVehicle;
    const t = this.ctx.currentTime;
    if (v && v.alive) {
      const sp = speed(v) / v.spec.maxSpeed;
      // Firing frequency follows the simulated RPM (gear changes are audible).
      const f = 25 + v.rpm / 55 + (v.boosting ? 25 : 0);
      this.engine.osc.frequency.setTargetAtTime(f, t, 0.05);
      this.engine.osc2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
      this.engine.filter.frequency.setTargetAtTime(400 + sp * 1600, t, 0.1);
      this.engine.gain.gain.setTargetAtTime(this.muted ? 0 : 0.06 + Math.abs(v.throttle) * 0.05, t, 0.1);
    } else this.engine.gain.gain.setTargetAtTime(0, t, 0.1);
    // Car alarms: a nagging two-tone beep from the nearest one.
    let alarmD = Infinity;
    for (const av of sim.vehicles) if (av.alarm > 0) alarmD = Math.min(alarmD, Math.hypot(av.x - sim.px, av.z - sim.pz));
    const beat = Math.floor(performance.now() / 350);
    if (alarmD < 80 && beat !== this.lastBeat) this.blip(beat % 2 ? 1250 : 950, 0.25, 'square', 0.05 * (1 - alarmD / 80));
    this.lastBeat = beat;
    let nearest = Infinity;
    for (const [id] of sim.police) {
      const pv = sim.vehicleById(id);
      if (pv?.siren) nearest = Math.min(nearest, Math.hypot(pv.x - sim.px, pv.z - sim.pz));
    }
    const wail = 650 + Math.sin((performance.now() / 1000) * Math.PI * 1.4) * 250;
    this.siren.osc.frequency.setTargetAtTime(wail, t, 0.02);
    this.siren.gain.gain.setTargetAtTime(this.muted || nearest > 160 ? 0 : 0.07 * (1 - nearest / 160), t, 0.1);
  }
}
