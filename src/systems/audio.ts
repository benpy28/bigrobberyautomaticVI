/**
 * Procedural WebAudio: guns, explosions, engine, sirens, alarms, the city
 * soundscape (traffic hum, wind and waves, gulls, rain, cable car bells) and
 * a car radio with three generative stations. No audio files. Purely cosmetic
 * (reads sim state; Math.random is fine here).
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
  /** City ambience: hum (low noise), wind/sea (band noise), rain (high noise). */
  private beds?: { hum: GainNode; sea: GainNode; seaFilter: BiquadFilterNode; rain: GainNode };
  private gullT = 3;
  private bellT = 0;
  /** Car radio: -1 = off. */
  station = 0;
  private radioGain!: GainNode;
  private nextBeat = 0;
  private step16 = 0;
  private bar = 0;

  constructor(private readonly sim: Simulation) {
    sim.bus.on('cash', ({ amount }) => this.ding(amount));
    sim.bus.on('wantedChanged', ({ stars, previous }) => {
      if (stars > previous) this.blip(220, 0.25, 'square');
    });
    sim.bus.on('notify', () => this.blip(880, 0.05, 'sine'));
    // Rounds hitting your car: a sharp tick on metal, a crunch for glass.
    sim.bus.on('carHit', ({ part, x, z }) => {
      if (Math.hypot(x - sim.px, z - sim.pz) > 5) return;
      if (part === 'glass') {
        this.blip(2400 + Math.random() * 800, 0.12, 'square', 0.05);
        this.blip(1700 + Math.random() * 500, 0.2, 'sawtooth', 0.04, 0.02);
      } else this.blip(900 + Math.random() * 400, 0.05, 'square', 0.06);
    });
    // Knocking over street furniture: a metal clang for posts, a thump for the rest.
    sim.bus.on('propHit', ({ kind, x, z }) => {
      if (Math.hypot(x - sim.px, z - sim.pz) > 60) return;
      if (kind === 'lamp' || kind === 'signal' || kind === 'hydrant' || kind === 'mailbox' || kind === 'newsbox' || kind === 'bikerack') {
        this.blip(520 + Math.random() * 180, 0.35, 'triangle', 0.09);
        this.blip(1240 + Math.random() * 200, 0.18, 'sine', 0.04);
      } else this.blip(90 + Math.random() * 40, 0.16, 'square', 0.07);
    });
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
    // Ambience beds: looping noise through filters.
    const bed = (type: BiquadFilterType, freq: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f);
      f.connect(g);
      g.connect(this.master);
      src.start();
      return { g, f };
    };
    const hum = bed('lowpass', 180, 0.7);
    const sea = bed('bandpass', 400, 0.4);
    const rain = bed('highpass', 3500, 0.5);
    this.beds = { hum: hum.g, sea: sea.g, seaFilter: sea.f, rain: rain.g };
    this.radioGain = ctx.createGain();
    this.radioGain.gain.value = 0;
    this.radioGain.connect(this.master);
  }

  /** Radio stations (all original, all generated). */
  static readonly STATIONS = [
    { name: 'FOG 88.1 · lo-fi beats', bpm: 78, root: 220, scale: [0, 3, 5, 7, 10], wave: 'triangle' as OscillatorType, chords: [0, 5, 3, 7], swing: 0.12, drums: 'soft' },
    { name: 'NEON 101.7 · night drive', bpm: 108, root: 196, scale: [0, 2, 3, 7, 8], wave: 'sawtooth' as OscillatorType, chords: [0, 8, 3, 10], swing: 0, drums: 'four' },
    { name: 'WHARF 93.3 · harbour jazz', bpm: 92, root: 246.9, scale: [0, 2, 4, 7, 9, 11], wave: 'sine' as OscillatorType, chords: [0, 9, 2, 7], swing: 0.22, drums: 'brush' },
  ];

  /** Next station (or off). Returns its name for a toast. */
  cycleStation(): string {
    this.station = this.station >= AudioFx.STATIONS.length - 1 ? -1 : this.station + 1;
    return this.station < 0 ? 'Radio off' : AudioFx.STATIONS[this.station].name;
  }

  private note(freq: number, at: number, dur: number, type: OscillatorType, vol: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g);
    g.connect(this.radioGain);
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  private hit(at: number, freq: number, dur: number, vol: number, type: BiquadFilterType): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.radioGain);
    src.start(at, Math.random() * 0.5, dur + 0.05);
  }

  /** Schedule the next bit of music ahead of time (generative: chords, bass, a wandering melody, drums). */
  private scheduleRadio(): void {
    const ctx = this.ctx!;
    const st = AudioFx.STATIONS[this.station];
    const sixteenth = 60 / st.bpm / 4;
    if (this.nextBeat < ctx.currentTime) this.nextBeat = ctx.currentTime + 0.05;
    while (this.nextBeat < ctx.currentTime + 0.25) {
      const s = this.step16 % 16;
      const at = this.nextBeat + (s % 2 === 1 ? st.swing * sixteenth : 0);
      const chordRoot = st.root * Math.pow(2, st.chords[this.bar % st.chords.length] / 12);
      if (s === 0) {
        for (const iv of [0, st.scale[2] ?? 4, st.scale[3] ?? 7]) this.note(chordRoot * Math.pow(2, iv / 12), at, sixteenth * 15, st.wave, 0.025);
      }
      if (s % 4 === 0) this.note(chordRoot / 2, at, sixteenth * 3, 'sine', 0.06);
      if (Math.random() < (st.drums === 'four' ? 0.35 : 0.25) && s % 2 === 0) {
        const deg = st.scale[Math.floor(Math.random() * st.scale.length)];
        this.note(chordRoot * 2 * Math.pow(2, deg / 12), at, sixteenth * (1 + Math.floor(Math.random() * 3)), st.wave === 'sawtooth' ? 'square' : 'triangle', 0.02);
      }
      if (st.drums === 'four') {
        if (s % 4 === 0) this.hit(at, 120, 0.12, 0.25, 'lowpass');
        if (s % 4 === 2) this.hit(at, 7000, 0.04, 0.05, 'highpass');
        if (s === 4 || s === 12) this.hit(at, 1800, 0.12, 0.12, 'bandpass');
      } else if (st.drums === 'soft') {
        if (s === 0 || s === 10) this.hit(at, 100, 0.15, 0.22, 'lowpass');
        if (s === 4 || s === 12) this.hit(at, 2200, 0.1, 0.08, 'bandpass');
        if (s % 2 === 0) this.hit(at, 8000, 0.03, 0.025, 'highpass');
      } else {
        if (s % 4 === 0) this.hit(at, 5000, 0.12, 0.03, 'highpass');
        if (s === 0) this.hit(at, 90, 0.2, 0.15, 'lowpass');
      }
      this.nextBeat += sixteenth;
      this.step16++;
      if (this.step16 % 16 === 0) this.bar++;
    }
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
    this.updateCity(t);
    // Radio in a car; or a jukebox playing nearby.
    const jb = sim.jukebox;
    const jbd = jb ? Math.hypot(jb.x - sim.px, jb.z - sim.pz) : Infinity;
    const radioOn = !!v && v.alive && this.station >= 0 && !this.muted;
    const jukeOn = !radioOn && jbd < 25 && !this.muted;
    if (jukeOn && jb && this.station !== jb.track) this.station = jb.track;
    this.radioGain.gain.setTargetAtTime(radioOn ? (sim.mode.mode === 'driving' ? 0.55 : 0.2) : jukeOn ? 0.5 * (1 - jbd / 25) : 0, t, 0.15);
    if (radioOn || jukeOn) this.scheduleRadio();
    const wail = 650 + Math.sin((performance.now() / 1000) * Math.PI * 1.4) * 250;
    this.siren.osc.frequency.setTargetAtTime(wail, t, 0.02);
    this.siren.gain.gain.setTargetAtTime(this.muted || nearest > 160 ? 0 : 0.07 * (1 - nearest / 160), t, 0.1);
  }

  /** The city around you: traffic hum, the sea, gulls, rain and cable car bells. */
  private updateCity(t: number): void {
    if (!this.beds) return;
    const sim = this.sim;
    const m = this.muted ? 0 : 1;
    // Traffic hum: how many moving cars are close, louder by day.
    let cars = 0;
    for (const v of sim.vehicles) if (v.alive && Math.hypot(v.x - sim.px, v.z - sim.pz) < 90 && Math.hypot(v.vx, v.vz) > 2) cars++;
    const day = sim.hour > 6 && sim.hour < 22 ? 1 : 0.5;
    this.beds.hum.gain.setTargetAtTime(m * Math.min(0.12, 0.02 + cars * 0.008) * day, t, 0.5);
    // Wind and waves near the water (east edge of the map).
    const toShore = Math.abs(sim.px - sim.city.shoreX);
    const sea = Math.max(0, 1 - toShore / 120);
    this.beds.sea.gain.setTargetAtTime(m * (0.015 + sea * 0.08), t, 0.5);
    this.beds.seaFilter.frequency.setTargetAtTime(300 + Math.sin(performance.now() / 2500) * 120, t, 0.5);
    // Rain.
    const w = sim.weather;
    this.beds.rain.gain.setTargetAtTime(m * (w.kind === 'rain' ? 0.14 * w.intensity : 0), t, 0.5);
    // Gulls by the water in the daytime.
    this.gullT -= 1 / 60;
    if (this.gullT <= 0) {
      this.gullT = 3 + Math.random() * 7;
      if (sea > 0.2 && day === 1 && !this.muted) {
        const f = 1400 + Math.random() * 500;
        this.blip(f, 0.12, 'sine', 0.025 * sea);
        this.blip(f * 0.85, 0.18, 'sine', 0.02 * sea, 0.13);
      }
    }
    // Cable car bell when one is close.
    this.bellT -= 1 / 60;
    if (this.bellT <= 0) {
      for (const id of sim.cableCarIds()) {
        const cc = sim.vehicleById(id);
        const d = cc ? Math.hypot(cc.x - sim.px, cc.z - sim.pz) : Infinity;
        if (d < 60 && !this.muted) {
          this.bellT = 6 + Math.random() * 6;
          const vol = 0.05 * (1 - d / 60);
          this.blip(1568, 0.3, 'triangle', vol);
          this.blip(1568, 0.3, 'triangle', vol, 0.18);
          break;
        }
      }
      if (this.bellT <= 0) this.bellT = 1;
    }
  }
}
