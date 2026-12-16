/**
 * People's lines spoken aloud with the browser's speechSynthesis (renderer / audio side only: it reads
 * `sim.speech` and never touches the simulation). The game has no voice recordings.
 *
 * - A voice by sex (from the voice's name: "Samantha", "Google UK English Male"...; unknown names are
 *   split by a hash), English first (en-US / en-GB; Westgate people prefer en-GB), a stable voice per
 *   person (their face seed hashed onto the voices of that sex).
 * - Pitch and rate by age band and temper (old: slower, lower; young: a little quicker; scared or
 *   shouting: faster, higher; a police radio: clipped), a small per-person offset.
 * - Volume by distance from the listener, the master and Voices settings; the game mute (N) and the
 *   Voices switch silence it. A new line cancels the one being spoken (no backlog); nothing is spoken
 *   while the game is paused or a pausing screen is open.
 * - Feature-detected: no speechSynthesis or no voices (yet: iOS loads them late, `voiceschanged`) is
 *   simply silence.
 */
import type { Speech, Voice } from '../game/talkRun';

/** The parts of a SpeechSynthesisVoice we read. */
export interface VoiceInfo {
  name: string;
  lang: string;
}

const FEMALE = /female|woman|samantha|victoria|karen|moira|tessa|fiona|serena|susan|zira|hazel|libby|sonia|jenny|aria|emma|olivia|ava\b|allison|kate|joanna|salli|kimberly|ivy|kendra|amy|nicky|catherine|veena|martha|shelley|sandy|flo\b|grandma|kathy|vicki|princess|monica|paulina|anna|amelie|alice|ellen|laura|sara|michelle|natasha|clara|heather|linda|lisa|nora|joanna|ruth/i;
const MALE = /\bmale\b|\bman\b|daniel|alex\b|fred|david|mark|george|ryan|guy\b|tom\b|arthur|oliver|james|aaron|rishi|thomas|gordon|lee\b|reed|rocko|eddy|grandpa|ralph|bruce|junior|albert|matthew|justin|joey|brian|eric|christopher|roger|steffan|william|liam|noah|andrew|brandon|davis|jacob|tony|jason/i;

function hash(n: number): number {
  let h = (n * 2654435761) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}
function strHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** 'f', 'm' or (by a hash of the name, so it's stable) a guess. */
export function voiceSex(v: VoiceInfo): 'm' | 'f' {
  if (/female|woman/i.test(v.name)) return 'f';
  if (/\bmale\b|\bman\b/i.test(v.name)) return 'm';
  if (FEMALE.test(v.name)) return 'f';
  if (MALE.test(v.name)) return 'm';
  return strHash(v.name) & 1 ? 'f' : 'm';
}

/** The voices to use for a sex and accent, best first: en-GB / en-US, then any English, then anything. */
export function voicesFor<T extends VoiceInfo>(all: readonly T[], sex: 'm' | 'f', accent: 'us' | 'gb'): T[] {
  const mine = all.filter((v) => voiceSex(v) === sex);
  const lang = (v: T) => v.lang.toLowerCase().replace('_', '-');
  const want = accent === 'gb' ? 'en-gb' : 'en-us';
  const exact = mine.filter((v) => lang(v) === want);
  if (exact.length) return exact;
  const en = mine.filter((v) => lang(v) === 'en-us' || lang(v) === 'en-gb');
  if (en.length) return en;
  const anyEn = mine.filter((v) => lang(v).startsWith('en'));
  if (anyEn.length) return anyEn;
  const allEn = all.filter((v) => lang(v).startsWith('en'));
  return allEn.length ? allEn : [...all];
}

/** This person's voice: always the same one (their id hashed onto the list). */
export function voiceFor<T extends VoiceInfo>(all: readonly T[], v: Voice): T | null {
  const list = voicesFor(all, v.sex ? 'f' : 'm', v.accent);
  return list.length ? list[hash(v.id) % list.length] : null;
}

/** Pitch (0..2) and rate (0.1..10) for how they talk. */
export function voiceTone(v: Voice): { pitch: number; rate: number } {
  const j = ((hash(v.id ^ 0x9e37) % 1000) / 1000 - 0.5) * 0.16; // a little their own
  let pitch = 1 + j;
  let rate = 1;
  if (v.years >= 60) {
    pitch -= 0.12;
    rate -= 0.12 + Math.min(0.08, (v.years - 60) * 0.004);
  } else if (v.years < 30) {
    pitch += 0.06;
    rate += 0.07;
  }
  rate += (v.temper - 0.5) * 0.12;
  if (v.panic) {
    pitch += 0.14;
    rate += 0.2;
  }
  if (v.radio) {
    pitch -= 0.05;
    rate += 0.12;
  }
  return { pitch: Math.min(2, Math.max(0.1, pitch)), rate: Math.min(2, Math.max(0.5, rate)) };
}

/** How loud a line is at this distance (m): full within 4 m, fading to nothing by 40 m. */
export function voiceGain(d: number): number {
  if (d <= 4) return 1;
  if (d >= 40) return 0;
  const k = (d - 4) / 36;
  return (1 - k) * (1 - k);
}

/** The player's own voice (provoking). */
const PLAYER_VOICE: Voice = { id: 424242, sex: 0, years: 32, temper: 0.6, panic: false, accent: 'us', radio: false };

export class Voices {
  private synth: SpeechSynthesis | null = null;
  private list: SpeechSynthesisVoice[] = [];
  private lastSerial = 0;
  /** Settings. */
  enabled = true;
  muted = false;
  master = 1;
  volume = 1;

  constructor() {
    const w = typeof window !== 'undefined' ? (window as Window & { speechSynthesis?: SpeechSynthesis }) : null;
    if (!w || !w.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') return;
    this.synth = w.speechSynthesis;
    const load = () => {
      try {
        this.list = this.synth!.getVoices();
      } catch {
        this.list = [];
      }
    };
    load();
    // (Chrome and iOS hand the voices over later)
    this.synth.addEventListener?.('voiceschanged', load);
  }

  get available(): boolean {
    return !!this.synth && this.list.length > 0;
  }

  setVolumes(s: { master: number; muted: boolean; voices: number; voicesOn: boolean }): void {
    this.master = s.master;
    this.muted = s.muted;
    this.volume = s.voices;
    this.enabled = s.voicesOn;
    if (!this.audible()) this.stop();
  }

  private audible(): boolean {
    return this.enabled && !this.muted && this.master * this.volume > 0.01;
  }

  stop(): void {
    try {
      this.synth?.cancel();
    } catch {
      /* ignore */
    }
  }

  /**
   * Once a frame: a new line on screen is spoken (the one before it cut off). `paused`: the game is
   * paused (a pausing screen): nothing new, and what's playing stops.
   */
  update(speech: Speech | null, listenerX: number, listenerZ: number, paused: boolean): void {
    if (!this.synth) return;
    if (paused) {
      if (this.synth.speaking) this.stop();
      if (speech) this.lastSerial = speech.serial;
      return;
    }
    if (!speech || speech.serial === this.lastSerial) return;
    this.lastSerial = speech.serial;
    if (!this.audible() || !this.list.length) return;
    const d = Math.hypot(speech.x - listenerX, speech.z - listenerZ);
    const gain = voiceGain(d) * this.master * this.volume;
    // Never a backlog: the new line replaces whatever is being said.
    this.stop();
    if (gain < 0.02 && !speech.you) return;
    if (speech.you) this.say(speech.you, PLAYER_VOICE, this.master * this.volume);
    if (gain >= 0.02) this.say(speech.text, speech.voice ?? { id: strHash(speech.name), sex: strHash(speech.name) & 1 ? 1 : 0, years: 40, temper: 0.5, panic: false, accent: 'us', radio: false }, gain);
  }

  private say(text: string, v: Voice, gain: number): void {
    const voice = voiceFor(this.list, v);
    const u = new SpeechSynthesisUtterance(text);
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    }
    const t = voiceTone(v);
    u.pitch = t.pitch;
    u.rate = t.rate;
    u.volume = Math.min(1, Math.max(0, gain));
    try {
      this.synth!.speak(u);
    } catch {
      /* ignore */
    }
  }
}
