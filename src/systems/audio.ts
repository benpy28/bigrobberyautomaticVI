/**
 * Procedural WebAudio: guns, explosions, engines, horns, tyres, footsteps, doors,
 * sirens, alarms, the city soundscape (traffic hum, wind and waves, gulls, rain,
 * cable car bells) and a car radio with three generative stations. No audio files.
 * Purely cosmetic (reads sim state; Math.random is fine here).
 *
 * Sounds out in the world are placed (distance falloff, stereo pan relative to the
 * camera, a low-pass for distance, slap-back off tall buildings downtown) and go
 * through an "outdoor" bus that is muffled when the camera is inside a building or
 * in the metro. The maths lives in audioMix.ts (pure, tested).
 */
import type { Simulation } from '../game/simulation';
import type { Explosion, Tracer } from '../game/simulation';
import { speed, type VehicleState } from '../vehicle/vehicle';
import { sirenKind, sirenTone } from '../render/emergencyLook';
import { PLAYER_MAX_HEALTH, WEAPONS, type WeaponId } from '../player/player';
import { doppler, engineVoice, firingHz, footfall, hornVoice, type EngineVoice, type HornVoice, type Listener, place } from './audioMix';

/** A stereo panner, or a plain pass-through where the browser has none. */
interface Pan {
  node: AudioNode;
  set(p: number, t: number): void;
}

interface EngineSlot {
  osc: OscillatorNode;
  oscG: GainNode;
  sub: OscillatorNode;
  subG: GainNode;
  whine: OscillatorNode;
  whineG: GainNode;
  noiseF: BiquadFilterNode;
  noiseG: GainNode;
  lfo: OscillatorNode;
  lfoG: GainNode;
  lp: BiquadFilterNode;
  amp: GainNode;
  pan: Pan;
  id: number;
  voice: EngineVoice | null;
}

interface HornSlot {
  oscs: OscillatorNode[];
  bp: BiquadFilterNode;
  amp: GainNode;
  pan: Pan;
  id: number;
  until: number;
  voice: HornVoice | null;
  x: number;
  z: number;
}

/** Surfaces the footsteps and tyres know (city.surfaceKind, if the world offers it, may name others). */
type Ground = 'hard' | 'soft' | 'sand' | 'floor';

export class AudioFx {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  /** Effects heard close up (your engine, your shots and steps) -> master; the outdoor bus is effects too. */
  private fx!: GainNode;
  /** The ambience beds -> the muffle (indoors) -> master. */
  private amb!: GainNode;
  /** Volumes from the settings (systems/settings.ts), 0..1. */
  private vol = { master: 1, effects: 1, music: 1, ambience: 1 };
  /** Everything out in the world goes through here; muffled indoors / underground. */
  private outdoor!: GainNode;
  private muffle!: BiquadFilterNode;
  private echoSend!: GainNode;
  private noise!: AudioBuffer;
  private engines: EngineSlot[] = [];
  private horns: HornSlot[] = [];
  private squeal?: { osc: OscillatorNode; band: BiquadFilterNode; toneG: GainNode; hissG: GainNode; scrubG: GainNode; amp: GainNode; pan: Pan };
  private siren?: { osc: OscillatorNode; gain: GainNode; pan: Pan };
  private lastShots = 0;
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
  /** Where the camera is (set each frame by main.ts); `indoor` 0..1. */
  private listener: Listener & { y: number } = { x: 0, z: 0, y: 0, yaw: 0 };
  private lvx = 0;
  private lvz = 0;
  private indoor = 0;
  private echoAmt = 0;
  private seenTracers = new WeakSet<Tracer>();
  private seenBlasts = new WeakSet<Explosion>();
  private lastCrash = new Map<number, number>();
  private prevGlass = new Map<number, number>();
  private pedPhase = new Map<number, number>();
  private playerPhase = 0;
  private heartT = 0;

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
      const d = this.spot(x, z, 8, 70);
      if (!d) return;
      if (kind === 'lamp' || kind === 'signal' || kind === 'hydrant' || kind === 'mailbox' || kind === 'newsbox' || kind === 'bikerack') {
        this.blip(520 + Math.random() * 180, 0.35, 'triangle', 0.09, 0, d);
        this.blip(1240 + Math.random() * 200, 0.18, 'sine', 0.04, 0, d);
      } else this.blip(90 + Math.random() * 40, 0.16, 'square', 0.07, 0, d);
    });
    // Doors: the latch, then the door shutting.
    sim.bus.on('vehicleEntered', ({ vehicleId }) => this.door(vehicleId, 0.55));
    sim.bus.on('vehicleExited', ({ vehicleId }) => this.door(vehicleId, 0.45));
    // Your gun: a dry click on empty, the magazine coming out, shells going in, the new one seated.
    sim.bus.on('dryFire', () => this.dryClick());
    sim.bus.on('reloadStart', ({ weapon }) => this.reloadOut(weapon));
    sim.bus.on('reloadShell', () => this.shellIn());
    sim.bus.on('reloadEnd', ({ weapon, complete }) => {
      if (complete) this.reloadIn(weapon);
    });
  }

  // ------------------------------------------------------------------ reloading (the player's own gun, no position)

  /** The trigger on an empty chamber: a small dry metal click. */
  private dryClick(): void {
    this.blip(2600, 0.018, 'square', 0.05);
    this.burst(4200, 3, 0.03, 0.12, 'bandpass');
  }

  /** Start of a reload: the magazine released and pulled (revolver: the cylinder swung out; tube: nothing yet). */
  private reloadOut(w: WeaponId): void {
    if (w === 'shotgun') return;
    if (w === 'revolver') {
      this.blip(1800, 0.02, 'square', 0.04);
      this.burst(3000, 2, 0.05, 0.12, 'bandpass', 0.05);
      for (let i = 0; i < 6; i++) this.blip(3200 + Math.random() * 900, 0.03, 'sine', 0.025, 0.25 + i * 0.025); // brass falling
      return;
    }
    const heavy = w === 'lmg' || w === 'minigun' || w === 'launcher' || w === 'autoshotgun';
    this.blip(heavy ? 1100 : 1600, 0.02, 'square', 0.05); // release
    this.burst(heavy ? 900 : 1500, 1.4, 0.08, 0.18, 'bandpass', 0.04); // the mag sliding out
  }

  /** One shell thumbed into a tube. */
  private shellIn(): void {
    this.burst(1900, 1.8, 0.05, 0.16, 'bandpass');
    this.blip(900, 0.03, 'triangle', 0.05, 0.03);
  }

  /** End of a reload: the new magazine seated and the action worked (tube: the pump racked). */
  private reloadIn(w: WeaponId): void {
    if (w === 'shotgun') {
      this.burst(700, 1.2, 0.09, 0.3, 'bandpass', 0.05);
      this.burst(1100, 1.2, 0.08, 0.3, 'bandpass', 0.18);
      return;
    }
    const heavy = w === 'lmg' || w === 'minigun' || w === 'launcher' || w === 'autoshotgun';
    this.burst(heavy ? 500 : 800, 1, 0.06, 0.32, 'bandpass'); // seated
    this.blip(heavy ? 900 : 1400, 0.025, 'square', 0.05, 0.01);
    if (w !== 'revolver' && w !== 'launcher') {
      // The slide / charging handle.
      this.burst(1300, 1.4, 0.06, 0.25, 'bandpass', 0.14);
      this.blip(1900, 0.02, 'square', 0.05, 0.2);
    }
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
    this.master.gain.value = this.muted ? 0 : 0.5 * this.vol.master;
    this.master.connect(ctx.destination);
    this.fx = ctx.createGain();
    this.fx.gain.value = this.vol.effects;
    this.fx.connect(this.master);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // Outdoor bus -> muffle (low-pass, opened right up outdoors) -> master.
    this.outdoor = ctx.createGain();
    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 20000;
    this.muffle.Q.value = 0.5;
    this.outdoor.connect(this.muffle);
    this.muffle.connect(this.master);
    this.amb = ctx.createGain();
    this.amb.connect(this.muffle);
    // Slap-back: a short single echo off the walls of tall streets.
    this.echoSend = ctx.createGain();
    this.echoSend.gain.value = 0;
    const delay = ctx.createDelay(0.5);
    delay.delayTime.value = 0.13;
    const fb = ctx.createGain();
    fb.gain.value = 0.22;
    const echoLp = ctx.createBiquadFilter();
    echoLp.type = 'lowpass';
    echoLp.frequency.value = 2600;
    this.echoSend.connect(delay);
    delay.connect(echoLp);
    echoLp.connect(fb);
    fb.connect(delay);
    echoLp.connect(this.outdoor);

    // The player's engine (slot 0, straight to master: you're sitting in it) and three nearby cars.
    for (let i = 0; i < 4; i++) this.engines.push(this.makeEngine(i === 0 ? this.fx : this.outdoor));
    for (let i = 0; i < 4; i++) this.horns.push(this.makeHorn());
    this.squeal = this.makeSqueal();
    const so = ctx.createOscillator();
    so.type = 'triangle';
    const sg = ctx.createGain();
    sg.gain.value = 0;
    const sp = this.makePan();
    so.connect(sg);
    sg.connect(sp.node);
    sp.node.connect(this.outdoor);
    so.start();
    this.siren = { osc: so, gain: sg, pan: sp };
    // Ambience beds: looping noise through filters.
    const bed = (type: BiquadFilterType, freq: number, q: number) => {
      const src = this.loopNoise();
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f);
      f.connect(g);
      g.connect(this.amb);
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

  // ------------------------------------------------------------------ building blocks

  private loopNoise(): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.loopStart = Math.random() * 0.5;
    src.start(0, Math.random() * 0.9);
    return src;
  }

  private makePan(): Pan {
    const ctx = this.ctx!;
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      return { node: p, set: (v, t) => p.pan.setTargetAtTime(v, t, 0.03) };
    }
    const g = ctx.createGain();
    return { node: g, set: () => {} };
  }

  private makeEngine(dest: AudioNode): EngineSlot {
    const ctx = this.ctx!;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 600;
    const amp = ctx.createGain();
    amp.gain.value = 0;
    const pan = this.makePan();
    lp.connect(amp);
    amp.connect(pan.node);
    pan.node.connect(dest);
    const tone = (type: OscillatorType) => {
      const o = ctx.createOscillator();
      o.type = type;
      const g = ctx.createGain();
      g.gain.value = 0;
      o.connect(g);
      g.connect(lp);
      o.start();
      return [o, g] as const;
    };
    const [osc, oscG] = tone('sawtooth');
    const [sub, subG] = tone('triangle');
    const [whine, whineG] = tone('sine');
    const n = this.loopNoise();
    const noiseF = ctx.createBiquadFilter();
    noiseF.type = 'bandpass';
    noiseF.Q.value = 1.2;
    const noiseG = ctx.createGain();
    noiseG.gain.value = 0;
    n.connect(noiseF);
    noiseF.connect(noiseG);
    noiseG.connect(lp);
    // Burble: an LFO at half the firing rate wobbling the level.
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    const lfoG = ctx.createGain();
    lfoG.gain.value = 0;
    lfo.connect(lfoG);
    lfoG.connect(amp.gain);
    lfo.start();
    return { osc, oscG, sub, subG, whine, whineG, noiseF, noiseG, lfo, lfoG, lp, amp, pan, id: -1, voice: null };
  }

  private makeHorn(): HornSlot {
    const ctx = this.ctx!;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.9;
    const amp = ctx.createGain();
    amp.gain.value = 0;
    const pan = this.makePan();
    bp.connect(amp);
    amp.connect(pan.node);
    pan.node.connect(this.outdoor);
    const oscs: OscillatorNode[] = [];
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator();
      o.connect(bp);
      o.start();
      oscs.push(o);
    }
    return { oscs, bp, amp, pan, id: -1, until: 0, voice: null, x: 0, z: 0 };
  }

  private makeSqueal(): NonNullable<AudioFx['squeal']> {
    const ctx = this.ctx!;
    const amp = ctx.createGain();
    amp.gain.value = 0;
    const pan = this.makePan();
    amp.connect(pan.node);
    pan.node.connect(this.outdoor);
    // The squeal: a wavering tone and a narrow band of noise; the scrub (dirt, grass) is low noise.
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const vib = ctx.createOscillator();
    vib.frequency.value = 7;
    const vibG = ctx.createGain();
    vibG.gain.value = 18;
    vib.connect(vibG);
    vibG.connect(osc.frequency);
    vib.start();
    const toneG = ctx.createGain();
    toneG.gain.value = 0;
    osc.connect(toneG);
    toneG.connect(amp);
    osc.start();
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 6;
    band.frequency.value = 1500;
    const hissG = ctx.createGain();
    hissG.gain.value = 0;
    this.loopNoise().connect(band);
    band.connect(hissG);
    hissG.connect(amp);
    const scrubF = ctx.createBiquadFilter();
    scrubF.type = 'lowpass';
    scrubF.frequency.value = 420;
    const scrubG = ctx.createGain();
    scrubG.gain.value = 0;
    this.loopNoise().connect(scrubF);
    scrubF.connect(scrubG);
    scrubG.connect(amp);
    return { osc, band, toneG, hissG, scrubG, amp, pan };
  }

  /**
   * A one-shot placed in the world: returns the node to play into (low-passed for distance,
   * panned, at the right level, with a slap-back send downtown), or null if out of earshot.
   */
  private spot(x: number, z: number, ref: number, range: number): AudioNode | null {
    if (!this.ctx || this.muted) return null;
    const pl = place(this.listener, x, z, ref, range);
    if (pl.gain < 0.004) return null;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(pl.cutoff, t);
    const pan = this.makePan();
    const sp = pan.node as StereoPannerNode;
    if (sp.pan) sp.pan.setValueAtTime(pl.pan, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(pl.gain, t);
    lp.connect(pan.node);
    pan.node.connect(g);
    g.connect(this.outdoor);
    if (this.echoAmt > 0.01 && pl.dist > 6) g.connect(this.echoSend);
    return lp;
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
  private scheduleRadio(track: number): void {
    const ctx = this.ctx!;
    const st = AudioFx.STATIONS[track];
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

  /** Settings volumes (0..1 each): master, effects, radio / music, city ambience. */
  setVolumes(v: { master: number; effects: number; music: number; ambience: number; muted?: boolean }): void {
    if (v.muted !== undefined) this.muted = v.muted;
    this.vol = { master: v.master, effects: v.effects, music: v.music, ambience: v.ambience };
    if (!this.ctx) return;
    this.master.gain.value = this.muted ? 0 : 0.5 * v.master;
    this.fx.gain.value = v.effects;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.value = this.muted ? 0 : 0.5 * this.vol.master;
  }

  toggleMute(): void {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.value = this.muted ? 0 : 0.5 * this.vol.master;
  }

  private burst(freq: number, q: number, dur: number, vol: number, type: BiquadFilterType = 'bandpass', delay = 0, dest?: AudioNode): void {
    if (!this.ctx || this.muted) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    const t = this.ctx.currentTime + delay;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(dest ?? this.fx);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  private blip(freq: number, dur: number, type: OscillatorType, vol = 0.12, delay = 0, dest?: AudioNode, sweepTo = 0): void {
    if (!this.ctx || this.muted) return;
    const o = this.ctx.createOscillator();
    o.type = type;
    const g = this.ctx.createGain();
    const t = this.ctx.currentTime + delay;
    o.frequency.setValueAtTime(freq, t);
    if (sweepTo > 0) o.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(dest ?? this.fx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private ding(amount: number): void {
    if (amount <= 0) return;
    this.blip(1318, 0.15, 'sine', 0.08);
    this.blip(1760, 0.25, 'sine', 0.08, 0.08);
  }

  // ------------------------------------------------------------------ one-shots in the world

  /** A car door: the latch now, the door shutting a moment later. */
  private door(vehicleId: number, shutAfter: number): void {
    const v = this.sim.vehicleById(vehicleId);
    if (!v || v.spec.body === 'bike' || v.spec.body === 'boat' || v.spec.body === 'cablecar') return;
    const d = this.spot(v.x, v.z, 4, 40);
    if (!d) return;
    const heavy = v.spec.body === 'truck' || v.spec.body === 'bus' || v.spec.kind === 'armored' || v.spec.kind === 'tank';
    this.blip(1900 + Math.random() * 300, 0.03, 'square', 0.04, 0, d);
    this.burst(2600, 2, 0.04, 0.12, 'bandpass', 0.01, d);
    // The shut: a dull thump of the panel and the latch catching.
    this.burst(heavy ? 120 : 170, 0.9, heavy ? 0.22 : 0.16, 0.7, 'lowpass', shutAfter, d);
    this.blip(heavy ? 70 : 95, 0.12, 'sine', 0.22, shutAfter, d);
    this.blip(1500, 0.025, 'square', 0.03, shutAfter + 0.015, d);
  }

  /** A crash: a thump, crumpling metal (inharmonic clangs + scrape), and glass if it broke. */
  private crunch(x: number, z: number, mag: number, glass: boolean): void {
    const d = this.spot(x, z, 6, 160);
    if (!d) return;
    const k = Math.min(1, (mag - 3) / 18);
    this.burst(90 + Math.random() * 60, 0.7, 0.25 + k * 0.4, 0.5 + k * 0.9, 'lowpass', 0, d);
    for (let i = 0; i < 2 + Math.round(k * 4); i++) {
      const f = 260 + Math.random() * 900;
      this.blip(f, 0.08 + Math.random() * 0.25 * (0.5 + k), Math.random() < 0.5 ? 'square' : 'triangle', 0.03 + k * 0.05, Math.random() * 0.06, d, f * (0.7 + Math.random() * 0.2));
    }
    this.burst(2200 + Math.random() * 1500, 1.5, 0.12 + k * 0.3, 0.15 + k * 0.3, 'bandpass', 0.02, d);
    if (glass) {
      this.burst(5200, 0.7, 0.35, 0.35, 'highpass', 0.015, d);
      for (let i = 0; i < 7; i++) this.blip(3000 + Math.random() * 4000, 0.04 + Math.random() * 0.1, 'sine', 0.03, 0.02 + Math.random() * 0.3, d);
    }
  }

  private gunshot(x: number, z: number, loud: number): void {
    const d = this.spot(x, z, 8, 450);
    if (!d) return;
    this.burst(1100, 0.8, 0.12, 0.5 * loud, 'bandpass', 0, d);
    this.burst(300, 0.6, 0.25, 0.4 * loud, 'lowpass', 0, d);
  }

  private blast(x: number, z: number): void {
    const d = this.spot(x, z, 18, 1000);
    if (!d) return;
    this.burst(120, 0.4, 1.6, 1.2, 'lowpass', 0, d);
    this.burst(60, 0.5, 2.4, 0.8, 'lowpass', 0.05, d);
    this.burst(2500, 0.6, 0.3, 0.3, 'bandpass', 0, d);
  }

  /** A footstep on the given ground; `vol` already includes distance. */
  private footstep(ground: Ground, wet: boolean, vol: number, dest: AudioNode): void {
    if (vol < 0.005) return;
    if (ground === 'soft') {
      this.burst(500 + Math.random() * 200, 0.8, 0.08, 0.12 * vol, 'lowpass', 0, dest);
    } else if (ground === 'sand') {
      this.burst(1600 + Math.random() * 600, 0.6, 0.09, 0.07 * vol, 'bandpass', 0, dest);
      this.burst(300, 0.7, 0.07, 0.06 * vol, 'lowpass', 0, dest);
    } else {
      // Hard shoes: a heel click and a little body.
      this.burst(2800 + Math.random() * 900, 2.2, 0.035, 0.16 * vol, 'bandpass', 0, dest);
      this.burst(160 + Math.random() * 40, 1, 0.06, (ground === 'floor' ? 0.2 : 0.13) * vol, 'lowpass', 0.005, dest);
    }
    if (wet && ground !== 'floor') this.burst(1200 + Math.random() * 500, 1.1, 0.12, 0.1 * vol, 'bandpass', 0.01, dest);
  }

  private groundAt(x: number, z: number): Ground {
    const city = this.sim.city;
    if (city.buildingAt(x, z) >= 0) return 'floor';
    // The world's own surface map (world/surface.ts): the same ground the tyres grip on.
    const kind = city.surfaceKind(x, z);
    if (kind === 'grass' || kind === 'dirt' || kind === 'mud' || kind === 'water') return 'soft';
    if (kind === 'sand') return 'sand';
    return 'hard';
  }

  // ------------------------------------------------------------------ per frame / per step

  /** Where the camera is and which way it looks (main.ts, every frame). */
  setListener(x: number, y: number, z: number, yaw: number, dt: number): void {
    // A non-finite position would reach setTargetAtTime (which throws): keep the last good one.
    if (!Number.isFinite(x + y + z + yaw)) return;
    if (dt > 0) {
      const k = Math.min(1, dt * 4);
      this.lvx += ((x - this.listener.x) / dt - this.lvx) * k;
      this.lvz += ((z - this.listener.z) / dt - this.lvz) * k;
      if (Math.hypot(this.lvx, this.lvz) > 80) this.lvx = this.lvz = 0; // a jump cut
    }
    this.listener.x = x;
    this.listener.y = y;
    this.listener.z = z;
    this.listener.yaw = yaw;
  }

  /**
   * After every simulation step: things that only last one step (horns sounding,
   * crash impacts, glass breaking), so nothing is missed when a frame runs two steps.
   */
  afterStep(): void {
    if (!this.ctx || this.muted) return;
    const sim = this.sim;
    const now = this.ctx.currentTime;
    const pv = sim.playerVehicle;
    for (const h of sim.honks) {
      const v = sim.vehicleById(h.vehicleId);
      if (!v) continue;
      const mine = v === pv;
      if (!mine && Math.hypot(h.x - this.listener.x, h.z - this.listener.z) > 60) continue;
      let slot = this.horns.find((s) => s.id === h.vehicleId);
      if (!slot) {
        slot = this.horns.find((s) => s.until < now) ?? this.horns.reduce((a, b) => (a.until < b.until ? a : b));
        slot.id = h.vehicleId;
        const voice = hornVoice(v.spec);
        slot.voice = voice;
        slot.bp.frequency.setValueAtTime(voice.bandHz, now);
        for (let i = 0; i < slot.oscs.length; i++) {
          slot.oscs[i].type = voice.wave;
          slot.oscs[i].frequency.setValueAtTime(voice.tones[i] ?? voice.tones[0] * 1.004, now);
        }
        slot.until = 0;
      }
      slot.x = h.x;
      slot.z = h.z;
      slot.until = Math.max(slot.until, now + (mine ? 0.1 : 0.4 + Math.random() * 0.25));
    }
    // Crashes near you.
    for (const v of sim.vehicles) {
      const mag = Math.max(v.impact, v.jolt);
      const was = this.prevGlass.get(v.id) ?? 0;
      if (v.glass !== was) {
        if (v.glass) this.prevGlass.set(v.id, v.glass);
        else this.prevGlass.delete(v.id);
      }
      if (mag < 3.5) continue;
      if (Math.abs(v.x - this.listener.x) > 160 || Math.abs(v.z - this.listener.z) > 160) continue;
      const last = this.lastCrash.get(v.id) ?? -9;
      if (now - last < 0.3) continue;
      this.lastCrash.set(v.id, now);
      this.crunch(v.x, v.z, mag, (v.glass & ~was) !== 0);
    }
    if (this.lastCrash.size > 200) this.lastCrash.clear();
    if (this.prevGlass.size > 400) this.prevGlass.clear();
  }

  update(dt: number): void {
    if (!this.ctx || !this.siren || !this.squeal) return;
    const sim = this.sim;
    const t = this.ctx.currentTime;
    const L = this.listener;
    // Indoors (camera inside a building, below its roof) or in the metro: the outside is muffled.
    const bi = sim.city.buildingAt(L.x, L.z);
    const inside = !!sim.metro || (bi >= 0 && L.y < sim.city.groundHeight(L.x, L.z) + sim.city.buildings[bi].height - 0.3);
    this.indoor += ((inside ? 1 : 0) - this.indoor) * Math.min(1, dt * 5);
    this.muffle.frequency.setTargetAtTime(20000 * Math.pow(600 / 20000, this.indoor), t, 0.08);
    this.outdoor.gain.setTargetAtTime((1 - this.indoor * 0.45) * this.vol.effects, t, 0.1);
    this.amb.gain.setTargetAtTime((1 - this.indoor * 0.45) * this.vol.ambience, t, 0.1);
    // Slap-back among tall buildings.
    const dist = sim.city.districtAt(L.x, L.z).id;
    const echo = (dist === 'downtown' ? 1 : dist === 'strip' || dist === 'heights' ? 0.45 : 0) * (1 - this.indoor);
    this.echoAmt += (echo - this.echoAmt) * Math.min(1, dt * 2);
    this.echoSend.gain.setTargetAtTime(this.muted ? 0 : this.echoAmt * 0.32, t, 0.2);

    // The player's own shots (close, no placement); everyone else's from where they fired.
    const c = sim.counters;
    if (c.shots > this.lastShots) {
      const w = WEAPONS[sim.player.weapon];
      if (w.id === 'shotgun' || w.id === 'autoshotgun') this.burst(500, 0.6, 0.35, 0.9, 'lowpass');
      else if (w.id === 'sniper' || w.id === 'revolver') this.burst(700, 0.5, 0.5, 1.0, 'lowpass');
      else if (w.id === 'launcher') this.burst(300, 0.5, 0.6, 0.6, 'lowpass');
      else this.burst(1400, 0.8, 0.12, 0.6);
      if (this.echoAmt > 0.05 && this.ctx) this.burst(900, 0.6, 0.2, 0.25 * this.echoAmt, 'bandpass', 0, this.echoSend);
    }
    this.lastShots = c.shots;
    for (const tr of sim.tracers) {
      if (this.seenTracers.has(tr)) continue;
      this.seenTracers.add(tr);
      if (Math.hypot(tr.ax - sim.px, tr.az - sim.pz) < 2.5 && !tr.police) continue; // yours: heard above
      this.gunshot(tr.ax, tr.az, tr.police ? 0.6 : 0.5);
    }
    for (const e of sim.explosions) {
      if (e.t < 0 || this.seenBlasts.has(e)) continue;
      this.seenBlasts.add(e);
      this.blast(e.x, e.z);
    }

    this.updateEngines(t);
    this.updateHorns(t);
    this.updateSqueal(t);
    this.updateFootsteps();
    this.updateKerbs();

    // Car alarms: a nagging two-tone beep from the nearest one.
    let alarm: VehicleState | null = null;
    let alarmD = 80;
    for (const av of sim.vehicles) {
      if (av.alarm <= 0) continue;
      const d = Math.hypot(av.x - L.x, av.z - L.z);
      if (d < alarmD) {
        alarmD = d;
        alarm = av;
      }
    }
    const beat = Math.floor(performance.now() / 350);
    if (alarm && beat !== this.lastBeat) {
      const d = this.spot(alarm.x, alarm.z, 10, 80);
      if (d) this.blip(beat % 2 ? 1250 : 950, 0.25, 'square', 0.05, 0, d);
    }
    this.lastBeat = beat;
    // Sirens: the nearest one, from where it is (police, the fire engine and the ambulance, and yours:
    // any vehicle with its siren going), each kind with its own tone (emergencyLook.ts).
    let siren: VehicleState | null = null;
    let sirenD = 160;
    for (let i = 0; i < sim.vehicles.length; i++) {
      const pv = sim.vehicles[i];
      if (!pv.siren || !pv.alive) continue;
      const d = Math.hypot(pv.x - L.x, pv.z - L.z);
      if (d < sirenD) {
        sirenD = d;
        siren = pv;
      }
    }
    this.updateCity(t, dt);
    this.updateHeart(dt);
    // Radio in a car; or a jukebox playing nearby.
    const v = sim.playerVehicle;
    const jb = sim.jukebox;
    const jbd = jb ? Math.hypot(jb.x - sim.px, jb.z - sim.pz) : Infinity;
    const radioOn = !!v && v.alive && this.station >= 0 && !this.muted;
    const jukeOn = !radioOn && jbd < 25 && !this.muted;
    // The jukebox plays its own song and leaves your car radio's station (or "off") as you set it.
    this.radioGain.gain.setTargetAtTime((radioOn ? (sim.mode.mode === 'driving' ? 0.55 : 0.2) : jukeOn ? 0.5 * (1 - jbd / 25) : 0) * this.vol.music, t, 0.15);
    if (radioOn || (jukeOn && jb)) this.scheduleRadio(radioOn ? this.station : jb!.track);
    let wail = sirenTone(siren ? sirenKind(siren.spec.kind) : 'police', performance.now() / 1000);
    let sirenG = 0;
    if (siren) {
      const pl = place(L, siren.x, siren.z, 15, 160);
      wail *= doppler(L, siren.x, siren.z, siren.vx, siren.vz, this.lvx, this.lvz);
      sirenG = 0.08 * pl.gain;
      this.siren.pan.set(pl.pan, t);
    }
    this.siren.osc.frequency.setTargetAtTime(wail, t, 0.02);
    this.siren.gain.gain.setTargetAtTime(this.muted ? 0 : sirenG, t, 0.1);
  }

  private kerbSeq = -1;
  private kerbCar = -1;

  /** Your car going up or down a kerb (kerbs.ts): a thump through the suspension, duller in a truck. */
  private updateKerbs(): void {
    const v = this.sim.playerVehicle;
    if (!v || (v.kerbSeq === this.kerbSeq && v.id === this.kerbCar)) return;
    if (v.id === this.kerbCar && v.kerbSeq > this.kerbSeq) {
      const heavy = v.spec.mass >= 4500;
      this.blip(heavy ? 55 : 85, heavy ? 0.22 : 0.12, 'sine', Math.min(0.25, 0.08 * v.kerbHit));
    }
    this.kerbSeq = v.kerbSeq;
    this.kerbCar = v.id;
  }

  /** Below a quarter health: a heartbeat, quicker the worse it gets. */
  private updateHeart(dt: number): void {
    const hp = this.sim.player.health / PLAYER_MAX_HEALTH;
    if (this.sim.death || hp >= 0.25 || this.muted) {
      this.heartT = 0;
      return;
    }
    this.heartT -= dt;
    if (this.heartT > 0) return;
    this.heartT = 0.55 + (hp / 0.25) * 0.4;
    this.blip(58, 0.13, 'sine', 0.32);
    this.burst(90, 0.8, 0.08, 0.25, 'lowpass');
    this.blip(50, 0.15, 'sine', 0.22, 0.17);
  }

  /** Engines: yours, and the three nearest running vehicles, each with its own voice. */
  private updateEngines(t: number): void {
    const sim = this.sim;
    const L = this.listener;
    const pv = sim.playerVehicle;
    const mine = pv && pv.alive && !this.muted ? pv : null;
    this.setEngine(this.engines[0], mine, 1, 1, 0, t);
    // The three nearest other running engines.
    const pick: (VehicleState | null)[] = [null, null, null];
    const pd = [70, 70, 70];
    for (const v of sim.vehicles) {
      if (v === pv || !v.alive || v.driver === 'none') continue;
      const dx = v.x - L.x;
      const dz = v.z - L.z;
      if (Math.abs(dx) > 70 || Math.abs(dz) > 70) continue;
      const d = Math.hypot(dx, dz);
      for (let i = 0; i < 3; i++) {
        if (d < pd[i]) {
          for (let j = 2; j > i; j--) {
            pd[j] = pd[j - 1];
            pick[j] = pick[j - 1];
          }
          pd[i] = d;
          pick[i] = v;
          break;
        }
      }
    }
    // Keep a car in the slot it already has (no clicks); fill the free slots with the rest.
    const slots = this.engines.slice(1);
    const free: EngineSlot[] = [];
    for (const s of slots) if (!pick.some((v) => v && v.id === s.id)) free.push(s);
    for (const v of pick) {
      if (!v || slots.some((s) => s.id === v.id)) continue;
      const s = free.shift();
      if (s) s.id = v.id;
    }
    for (const s of slots) {
      const v = pick.find((p) => p && p.id === s.id) ?? null;
      if (!v || this.muted) {
        this.setEngine(s, null, 0, 1, 0, t);
        if (!v) s.id = -1;
        continue;
      }
      const pl = place(L, v.x, v.z, 6, 70);
      this.setEngine(s, v, 0.55 * pl.gain, doppler(L, v.x, v.z, v.vx, v.vz, this.lvx, this.lvz), pl.pan, t, pl.cutoff);
    }
  }

  private setEngine(s: EngineSlot, v: VehicleState | null, level: number, pitch: number, pan: number, t: number, cutoff = 20000): void {
    if (!v || level <= 0.001) {
      s.amp.gain.setTargetAtTime(0, t, 0.08);
      s.lfoG.gain.setTargetAtTime(0, t, 0.08);
      return;
    }
    const voice = engineVoice(v.spec.kind);
    if (s.voice !== voice) {
      s.voice = voice;
      s.osc.type = voice.wave;
      s.noiseF.frequency.setValueAtTime(voice.noiseHz, t);
      s.oscG.gain.setValueAtTime(0.5 * voice.tone, t);
      s.subG.gain.setValueAtTime(0.5 * voice.sub, t);
      s.whineG.gain.setValueAtTime(voice.whine > 0 ? 0.35 : 0, t);
    }
    const load = Math.min(1, Math.abs(v.throttle));
    const sp = Math.min(1, speed(v) / v.spec.maxSpeed);
    const f = firingHz(voice, v.rpm) * pitch * (v.boosting ? 1.08 : 1);
    s.osc.frequency.setTargetAtTime(f, t, 0.05);
    s.sub.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    if (voice.whine > 0) s.whine.frequency.setTargetAtTime(f * voice.whine, t, 0.08);
    s.lfo.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    s.lp.frequency.setTargetAtTime(Math.min(cutoff, voice.lp + voice.lpOpen * (0.25 * sp + 0.75 * load)), t, 0.1);
    s.noiseG.gain.setTargetAtTime(voice.noise * (0.25 + load * 0.9), t, 0.1);
    const g = (0.06 + load * 0.05) * voice.gain * level;
    s.amp.gain.setTargetAtTime(g, t, 0.1);
    s.lfoG.gain.setTargetAtTime(g * voice.burble * 0.8, t, 0.1);
    s.pan.set(pan, t);
  }

  private updateHorns(t: number): void {
    for (const s of this.horns) {
      const on = s.until > t && !this.muted && s.voice;
      if (!on || !s.voice) {
        s.amp.gain.setTargetAtTime(0, t, 0.025);
        continue;
      }
      const pl = place(this.listener, s.x, s.z, 6, 60);
      if (s.voice.yelp) {
        // Police: a siren yelp instead of a horn.
        const f = 700 + 900 * ((t * 3.2) % 1);
        s.oscs[0].frequency.setTargetAtTime(f, t, 0.01);
        s.oscs[1].frequency.setTargetAtTime(f * 2.01, t, 0.01);
        s.oscs[2].frequency.setTargetAtTime(f * 0.5, t, 0.01);
      }
      s.amp.gain.setTargetAtTime(0.09 * s.voice.gain * pl.gain, t, 0.015);
      s.pan.set(pl.pan, t);
    }
  }

  /** Tyre squeal from the loudest skidding car near you (or yours). */
  private updateSqueal(t: number): void {
    const sq = this.squeal!;
    const sim = this.sim;
    const L = this.listener;
    let best: VehicleState | null = null;
    let bestS = 0;
    let bestG = 0;
    let bestPan = 0;
    for (const v of sim.vehicles) {
      if (!v.skidding || v.airborne || v.spec.body === 'boat' || v.spec.body === 'cablecar' || v.spec.kind === 'tank') continue;
      if (Math.abs(v.x - L.x) > 60 || Math.abs(v.z - L.z) > 60) continue;
      const sp = speed(v);
      if (sp < 3) continue;
      let s = Math.min(1, Math.max(0, (Math.abs(v.slip) - 1.2) / 6));
      if (v.handbrake) s = Math.max(s, 0.5);
      if (v.wheelspin) s = Math.max(s, 0.55);
      s *= Math.min(1, sp / 8);
      const pl = place(L, v.x, v.z, 6, 60);
      if (s * pl.gain > bestS * bestG) {
        best = v;
        bestS = s;
        bestG = pl.gain;
        bestPan = pl.pan;
      }
    }
    if (!best || this.muted) {
      sq.amp.gain.setTargetAtTime(0, t, 0.06);
      return;
    }
    const ground = this.groundAt(best.x, best.z);
    const wet = sim.weather.wetness > 0.3;
    const hard = ground === 'hard' || ground === 'floor';
    const f = 650 + Math.min(14, Math.abs(best.slip)) * 32;
    sq.osc.frequency.setTargetAtTime(f, t, 0.05);
    sq.band.frequency.setTargetAtTime(f * 2.1, t, 0.05);
    // Asphalt squeals (less when wet: more of a hiss); dirt, grass and sand just scrub.
    sq.toneG.gain.setTargetAtTime(hard ? (wet ? 0.25 : 0.6) : 0, t, 0.05);
    sq.hissG.gain.setTargetAtTime(hard ? (wet ? 0.9 : 0.6) : 0.1, t, 0.05);
    sq.scrubG.gain.setTargetAtTime(hard ? 0.1 : 1.2, t, 0.05);
    sq.amp.gain.setTargetAtTime(0.07 * bestS * bestG, t, 0.05);
    sq.pan.set(bestPan, t);
  }

  /** Your footsteps from the walk cycle, and a few people's nearby, quietly. */
  private updateFootsteps(): void {
    const sim = this.sim;
    const p = sim.player;
    const wet = sim.weather.wetness > 0.3;
    const sp = Math.hypot(p.vx, p.vz);
    if (sim.mode.mode === 'onFoot' && p.onGround && !sim.metro && !sim.death && sp > 0.6 && footfall(this.playerPhase, p.walkPhase)) {
      const ground = this.groundAt(p.x, p.z);
      this.footstep(ground, wet && ground !== 'floor', Math.min(1.2, 0.45 + sp / 7), this.fx);
    }
    this.playerPhase = p.walkPhase;
    const L = this.listener;
    let n = 0;
    for (const q of sim.peds) {
      if (!q.alive) continue;
      const dx = q.x - L.x;
      const dz = q.z - L.z;
      if (Math.abs(dx) > 16 || Math.abs(dz) > 16) {
        this.pedPhase.delete(q.id);
        continue;
      }
      const prev = this.pedPhase.get(q.id);
      this.pedPhase.set(q.id, q.phase);
      const qs = Math.hypot(q.vx, q.vz);
      if (prev === undefined || qs < 0.6 || n >= 6 || !footfall(prev, q.phase)) continue;
      const d = this.spot(q.x, q.z, 2, 16);
      if (!d) continue;
      n++;
      this.footstep(this.groundAt(q.x, q.z), wet, 0.3 * Math.min(1, 0.4 + qs / 6), d);
    }
    if (this.pedPhase.size > 300) this.pedPhase.clear();
  }

  /** The city around you: traffic hum, the sea, gulls, rain and cable car bells. */
  private updateCity(t: number, dt: number): void {
    if (!this.beds) return;
    const sim = this.sim;
    const L = this.listener;
    const m = this.muted ? 0 : 1;
    // Traffic hum: how many moving cars are close, louder by day.
    let cars = 0;
    for (const v of sim.vehicles) if (v.alive && Math.hypot(v.x - L.x, v.z - L.z) < 90 && Math.hypot(v.vx, v.vz) > 2) cars++;
    const day = sim.hour > 6 && sim.hour < 22 ? 1 : 0.5;
    this.beds.hum.gain.setTargetAtTime(m * Math.min(0.12, 0.02 + cars * 0.008) * day, t, 0.5);
    // Wind and waves near the water (east edge of the map).
    const toShore = Math.abs(L.x - sim.city.shoreX);
    const sea = Math.max(0, 1 - toShore / 120);
    this.beds.sea.gain.setTargetAtTime(m * (0.015 + sea * 0.08), t, 0.5);
    this.beds.seaFilter.frequency.setTargetAtTime(300 + Math.sin(performance.now() / 2500) * 120, t, 0.5);
    // Rain (on the roof, not on you, when you're inside).
    const w = sim.weather;
    this.beds.rain.gain.setTargetAtTime(m * (w.kind === 'rain' ? 0.14 * w.intensity : 0), t, 0.5);
    // Gulls by the water in the daytime.
    this.gullT -= dt;
    if (this.gullT <= 0) {
      this.gullT = 3 + Math.random() * 7;
      if (sea > 0.2 && day === 1 && !this.muted) {
        const f = 1400 + Math.random() * 500;
        this.blip(f, 0.12, 'sine', 0.025 * sea, 0, this.outdoor);
        this.blip(f * 0.85, 0.18, 'sine', 0.02 * sea, 0.13, this.outdoor);
      }
    }
    // Cable car bell when one is close.
    this.bellT -= dt;
    if (this.bellT <= 0) {
      for (const id of sim.cableCarIds()) {
        const cc = sim.vehicleById(id);
        const d = cc ? Math.hypot(cc.x - L.x, cc.z - L.z) : Infinity;
        if (cc && d < 60 && !this.muted) {
          this.bellT = 6 + Math.random() * 6;
          const dest = this.spot(cc.x, cc.z, 8, 60);
          if (dest) {
            this.blip(1568, 0.3, 'triangle', 0.05, 0, dest);
            this.blip(1568, 0.3, 'triangle', 0.05, 0.18, dest);
          }
          break;
        }
      }
      if (this.bellT <= 0) this.bellT = 1;
    }
  }
}
