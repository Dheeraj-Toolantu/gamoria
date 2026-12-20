// Port of audio/Audio.kt. Every sound is still synthesised in code (no audio
// assets, fully offline), but instead of WAV files + SoundPool/MediaPlayer the
// samples become Web Audio AudioBuffers. Browsers only allow audio after a user
// gesture: the view calls Game.audio.unlock() on every pointer down; before that
// play() and the music calls are harmless no-ops (a requested track starts as
// soon as audio is unlocked).
import { defineEnum, clamp, toInt, KRandom } from '../kt.js';

export class Sfx {}
defineEnum(Sfx, {
  BUTTON: [], INVALID: [], THROW: [], CRACK: [], SHATTER: [], SHATTER_HEAVY: [], SHATTER_CRYSTAL: [], SHATTER_NEON: [], ARMOR_HIT: [], COIN: [], JUMP: [], LAND: [], SLIDE: [], LANE: [],
  NEAR_MISS: [], PERFECT: [], COMBO: [], SLOWMO: [], POWERUP: [], SHIELD_BREAK: [], CRASH: [], GAMEOVER: [], BEST: [], TIER: [], PURCHASE: [], MYSTERY: [], COUNT: [], GO: [],
});

export class Track {}
defineEnum(Track, { MENU: [], RUN: [], RUN_HIGH: [] });

/** Most voices playing at once (SoundPool's setMaxStreams). */
const MAX_STREAMS = 10;

/**
 * Central audio: every sound is synthesised (lazily, in small chunks, so the first frame is not
 * blocked) and played through the Web Audio API with a voice limit, so overlapping shatters never
 * clip. Music loops play through a looping buffer source.
 */
export class AudioManager {
  constructor() {
    /** Generated samples, Sfx/Track -> Float32Array. */
    this.samples = new Map();
    /** AudioBuffers made from [samples] once the AudioContext exists. */
    this.buffers = new Map();
    this.lastPlay = new Map();
    this.voices = [];
    this.ctx = null;
    this.out = null;
    this.player = null; // { src, gain, track, startedAt, offset }
    this.pausedAt = -1; // loop position (s) while the music is paused, else -1
    this.currentTrack = null;
    this.wantedTrack = null;
    this._ready = false;
    this.preparing = null;
    this._musicOn = true;
    this.sfxOn = true;
    this.hapticsOn = true;
    this.unlocked = false;
    // Some mobile browsers (iOS Safari) only count touchend / click as a gesture that may start
    // audio, so listen for those too, in addition to the view's pointerdown.
    if (typeof document !== 'undefined') {
      const u = () => this.unlock();
      for (const ev of ['touchend', 'click', 'keydown']) document.addEventListener(ev, u, { capture: true, passive: true });
    }
  }

  /** True once every sound has been synthesised. */
  get ready() { return this._ready; }

  get musicOn() { return this._musicOn; }
  set musicOn(v) {
    this._musicOn = v;
    if (v) { if (this.wantedTrack != null) this.startTrack(this.wantedTrack, true); } else this.stopMusic({ keepWanted: true });
  }

  /**
   * Creates / resumes the AudioContext. Must be called from a user gesture (the view calls it on
   * every pointer down). Also starts synthesising the sounds if that has not begun yet.
   */
  unlock() {
    try {
      if (this.ctx == null) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.out = this.ctx.createGain();
        this.out.gain.value = 1;
        this.out.connect(this.ctx.destination);
        this.ctx.onstatechange = () => { if (this.ctx.state === 'running') this.onUnlocked(); };
      }
      if (this.ctx.state !== 'running') {
        const p = this.ctx.resume();
        if (p && p.then) p.then(() => this.onUnlocked(), () => {});
        // iOS: playing a silent buffer inside the gesture really unlocks output.
        const b = this.ctx.createBuffer(1, 1, 22050);
        const s = this.ctx.createBufferSource();
        s.buffer = b; s.connect(this.ctx.destination); s.start(0);
      } else if (!this.unlocked) this.onUnlocked();
    } catch (e) { /* audio unavailable: stay silent */ }
    if (this.preparing == null) this.prepare(() => {});
  }

  onUnlocked() {
    if (this.ctx == null || this.ctx.state !== 'running') return;
    const first = !this.unlocked;
    this.unlocked = true;
    if (first && this.wantedTrack != null && this.player == null) this.startTrack(this.wantedTrack, true);
  }

  /** True when sounds can actually be heard right now. */
  get live() { return this.ctx != null && this.unlocked && this.ctx.state === 'running'; }

  /**
   * Synthesises everything, one sound per chunk so the page stays responsive. [progress] reports
   * 0..1. Returns a Promise that resolves when all sounds are ready; calling it again returns the
   * same Promise.
   */
  prepare(progress = () => {}) {
    if (this.preparing != null) {
      this.preparing.then(() => progress(1));
      return this.preparing;
    }
    const yieldFrame = () => new Promise((res) => setTimeout(res, 0));
    this.preparing = (async () => {
      const all = Sfx.values();
      for (let i = 0; i < all.length; i++) {
        const s = all[i];
        if (!this.samples.has(s)) this.samples.set(s, Synth.sfx(s));
        try { progress(0.05 + (0.45 * (i + 1)) / all.length); } catch (e) {}
        await yieldFrame();
      }
      const tracks = Track.values();
      // The wanted track first, so music can start as early as possible.
      const order = this.wantedTrack != null ? [this.wantedTrack, ...tracks.filter((t) => t !== this.wantedTrack)] : tracks;
      for (let i = 0; i < order.length; i++) {
        const t = order[i];
        if (!this.samples.has(t)) this.samples.set(t, Synth.music(t));
        try { progress(0.5 + (0.5 * (i + 1)) / tracks.length); } catch (e) {}
        if (this.wantedTrack === t && this.player == null) this.startTrack(t, true);
        await yieldFrame();
      }
      this._ready = true;
      if (this.wantedTrack != null && this.player == null) this.startTrack(this.wantedTrack, true);
    })();
    return this.preparing;
  }

  /** AudioBuffer for a sound or track, made on first use; null if not synthesised yet. */
  buffer(key) {
    let b = this.buffers.get(key);
    if (b) return b;
    const data = this.samples.get(key);
    if (!data || this.ctx == null) return null;
    b = this.ctx.createBuffer(1, Math.max(1, data.length), Synth.RATE);
    const ch = b.getChannelData(0);
    // Same clamp and level as the 16-bit WAV the Android version wrote.
    const k = 32000 / 32768;
    for (let i = 0; i < data.length; i++) ch[i] = clamp(data[i], -1, 1) * k;
    this.buffers.set(key, b);
    return b;
  }

  /** Plays a one-shot; rapid repeats of the same sound are rate-limited (voice limiting). */
  play(s, { volume = 1, rate = 1 } = {}) {
    if (!this.sfxOn || !this.live) return;
    const buf = this.buffer(s);
    if (buf == null) return;
    const now = performance.now();
    const last = this.lastPlay.get(s) ?? -Infinity;
    if (now - last < 35) return;
    this.lastPlay.set(s, now);
    try {
      // voice limit: steal the oldest voice
      while (this.voices.length >= MAX_STREAMS) { const v = this.voices.shift(); try { v.stop(); } catch (e) {} }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = clamp(rate, 0.5, 2);
      const g = this.ctx.createGain();
      g.gain.value = clamp(volume, 0, 1);
      src.connect(g); g.connect(this.out);
      src.onended = () => { const i = this.voices.indexOf(src); if (i >= 0) this.voices.splice(i, 1); try { g.disconnect(); } catch (e) {} };
      this.voices.push(src);
      src.start();
    } catch (e) {}
  }

  haptic(ms, { strong = false } = {}) {
    if (!this.hapticsOn) return;
    try { if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(ms) /* the web has no amplitude: [strong] only changes intensity on Android */; } catch (e) {}
  }

  /** Android waveform timings (off, on, off, …) — the web pattern starts with "on", hence the leading 0. */
  hapticPattern(...timings) {
    if (!this.hapticsOn) return;
    try { if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate([0, 0, ...timings]); } catch (e) {}
  }

  music(t) {
    this.wantedTrack = t;
    if (this.currentTrack === t && this.player != null) return;
    this.startTrack(t, false);
  }

  startTrack(t, force) {
    if (!this._musicOn || !this.live) return;
    if (!force && this.currentTrack === t && this.player != null) return;
    const buf = this.buffer(t);
    if (buf == null) return; // not synthesised yet: prepare() starts it when it is
    this.stopMusic({ keepWanted: true });
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.5;
      src.connect(gain); gain.connect(this.out);
      src.start();
      this.player = { src, gain, track: t, startedAt: this.ctx.currentTime, offset: 0, vol: 0.5 };
      this.pausedAt = -1;
      this.currentTrack = t;
    } catch (e) { this.player = null; }
  }

  stopMusic({ keepWanted }) {
    const p = this.player;
    if (p) { try { p.src.stop(); } catch (e) {} try { p.src.disconnect(); p.gain.disconnect(); } catch (e) {} }
    this.player = null;
    this.pausedAt = -1;
    this.currentTrack = null;
    if (!keepWanted) this.wantedTrack = null;
  }

  duck(v) {
    const p = this.player;
    if (!p) return;
    p.vol = 0.5 * v;
    try { p.gain.gain.value = p.vol; } catch (e) {}
  }

  /** Pauses the music (sound effects keep working, e.g. for the pause menu's buttons). */
  pause() {
    const p = this.player;
    if (!p || this.pausedAt >= 0 || this.ctx == null) return;
    const dur = p.src.buffer.duration;
    this.pausedAt = (p.offset + this.ctx.currentTime - p.startedAt) % dur;
    try { p.src.stop(); p.src.disconnect(); } catch (e) {}
  }

  resume() {
    if (this.ctx != null && this.ctx.state !== 'running' && this.ctx.state !== 'closed') { try { this.ctx.resume(); } catch (e) {} }
    if (!this._musicOn) return;
    try {
      const p = this.player;
      if (p != null) {
        if (this.pausedAt < 0 || !this.live) return;
        const src = this.ctx.createBufferSource();
        src.buffer = p.src.buffer;
        src.loop = true;
        src.connect(p.gain);
        src.start(0, this.pausedAt);
        p.src = src; p.offset = this.pausedAt; p.startedAt = this.ctx.currentTime;
        this.pausedAt = -1;
      } else if (this.wantedTrack != null) this.startTrack(this.wantedTrack, true);
    } catch (e) {}
  }
}

const PI = Math.PI;
const exp = Math.exp;
const sin = Math.sin;

/** Small additive / subtractive synthesiser for SFX and synthwave loops. */
export const Synth = {
  RATE: 22050,
  rnd: new KRandom(7),

  buf(sec) { return new Float32Array(toInt(sec * Synth.RATE)); },
  freq(midi) { return 440 * Math.pow(2, (midi - 69) / 12); },

  tone(out, start, midi, dur, vol, { decay = 6, harmonics = [1, 0.35, 0.12], attack = 0.004, bend = 0, hz = 0 } = {}) {
    const RATE = Synth.RATE;
    const s0 = toInt(start * RATE);
    const n = toInt(dur * RATE);
    const f0 = hz > 0 ? hz : Synth.freq(midi);
    const phase = new Float64Array(harmonics.length);
    for (let i = 0; i < n; i++) {
      const idx = s0 + i;
      if (idx >= out.length) break;
      if (idx < 0) continue;
      const t = i / RATE;
      const env = (t < attack ? t / attack : 1) * exp(-decay * t);
      const f = f0 * (1 + bend * t);
      let v = 0;
      for (let h = 0; h < harmonics.length; h++) {
        phase[h] += (2 * PI * f * (h + 1)) / RATE;
        v += harmonics[h] * sin(phase[h]);
      }
      out[idx] += v * env * vol;
    }
  },

  /** Inharmonic partials (metal). */
  metal(out, start, hz, dur, vol, decay) {
    const ratios = [1, 2.76, 5.40, 8.93];
    const amps = [1, 0.6, 0.35, 0.2];
    for (let k = 0; k < ratios.length; k++) Synth.tone(out, start, 0, dur, vol * amps[k], { decay: decay * (1 + k * 0.5), harmonics: [1], hz: hz * ratios[k] });
  },

  noise(out, start, dur, vol, decay, { lowpass = 0.2, attack = 0.001, highpass = false } = {}) {
    const RATE = Synth.RATE, rnd = Synth.rnd;
    const s0 = toInt(start * RATE);
    const n = toInt(dur * RATE);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const idx = s0 + i;
      if (idx >= out.length) break;
      if (idx < 0) continue;
      const t = i / RATE;
      const env = (t < attack ? t / attack : 1) * exp(-decay * t);
      const w = rnd.nextFloat() * 2 - 1;
      lp += (w - lp) * lowpass;
      out[idx] += (highpass ? w - lp : lp) * env * vol;
    }
  },

  sweep(out, start, dur, vol, from, to, { highpass = false } = {}) {
    const RATE = Synth.RATE, rnd = Synth.rnd;
    let lp = 0;
    const s0 = toInt(start * RATE);
    const n = toInt(dur * RATE);
    for (let i = 0; i < n; i++) {
      const idx = s0 + i;
      if (idx >= out.length) break;
      const t = i / n;
      const env = sin(PI * t);
      const k = from + (to - from) * t;
      const w = rnd.nextFloat() * 2 - 1;
      lp += (w - lp) * k;
      out[idx] += (highpass ? w - lp : lp) * env * vol;
    }
  },

  /** Glass: sharp transient, crack, a cloud of high tinkles and falling shards. */
  shatter(out, vol, low, tinkles, musical, spread) {
    const rnd = Synth.rnd;
    Synth.noise(out, 0, 0.08, 0.9 * vol, 55, { lowpass: 0.5, highpass: true });
    Synth.noise(out, 0, 0.25, 0.35 * vol, 14, { lowpass: 0.25 });
    Synth.tone(out, 0, 0, 0.18, 0.45 * vol * low, { decay: 24, harmonics: [1, 0.4], hz: 95, bend: -1.5 });
    const scale = [84, 86, 88, 91, 93, 96, 98, 100, 103];
    for (let k = 0; k < tinkles; k++) {
      const st = 0.01 + rnd.nextFloat() * spread * (0.3 + 0.7 * (k / tinkles));
      if (musical) Synth.tone(out, st, scale[rnd.nextInt(scale.length)], 0.35, 0.07 * vol, { decay: 14, harmonics: [1, 0.15] });
      else Synth.tone(out, st, 0, 0.12, 0.06 * vol, { decay: 30 + rnd.nextFloat() * 30, harmonics: [1, 0.3], hz: 2400 + rnd.nextFloat() * 4200 });
    }
    // falling shards hitting the road
    for (let k = 0; k < Math.trunc(tinkles / 3); k++) Synth.noise(out, spread * 0.6 + rnd.nextFloat() * 0.35, 0.03, 0.18 * vol, 120, { lowpass: 0.7, highpass: true });
  },

  sfx(s) {
    const { tone, noise, sweep, metal, shatter, buf } = Synth;
    let it;
    switch (s) {
      case Sfx.BUTTON: it = buf(0.12); tone(it, 0, 86, 0.1, 0.3, { decay: 40, harmonics: [1, 0.2] }); noise(it, 0, 0.02, 0.1, 200, { lowpass: 0.8, highpass: true }); break;
      case Sfx.INVALID: it = buf(0.3); tone(it, 0, 48, 0.14, 0.3, { decay: 14, harmonics: [1, 0.5, 0.3] }); tone(it, 0.12, 45, 0.18, 0.3, { decay: 14, harmonics: [1, 0.5, 0.3] }); break;
      case Sfx.THROW: it = buf(0.3); sweep(it, 0, 0.22, 0.5, 0.05, 0.6, { highpass: true }); tone(it, 0, 0, 0.08, 0.2, { decay: 40, harmonics: [1], hz: 300, bend: 3 }); break;
      case Sfx.CRACK:
        it = buf(0.45);
        noise(it, 0, 0.05, 0.8, 70, { lowpass: 0.6, highpass: true });
        metal(it, 0, 620, 0.3, 0.12, 18);
        for (let k = 0; k < 6; k++) noise(it, 0.02 + k * 0.03, 0.02, 0.25, 160, { lowpass: 0.8, highpass: true });
        break;
      case Sfx.SHATTER: it = buf(1.0); shatter(it, 1, 1, 18, false, 0.35); break;
      case Sfx.SHATTER_HEAVY: it = buf(1.2); shatter(it, 1.1, 1.8, 24, false, 0.45); tone(it, 0, 0, 0.3, 0.4, { decay: 10, harmonics: [1, 0.5], hz: 70, bend: -0.8 }); break;
      case Sfx.SHATTER_CRYSTAL: it = buf(1.3); shatter(it, 0.8, 0.6, 22, true, 0.6); break;
      case Sfx.SHATTER_NEON:
        it = buf(1.1);
        shatter(it, 0.9, 1, 14, false, 0.3);
        tone(it, 0, 0, 0.4, 0.22, { decay: 7, harmonics: [1, 0.5, 0.33, 0.25, 0.2], hz: 880, bend: -1.8 });
        break;
      case Sfx.ARMOR_HIT: it = buf(0.8); metal(it, 0, 210, 0.7, 0.35, 6); noise(it, 0, 0.05, 0.6, 60, { lowpass: 0.6, highpass: true }); break;
      case Sfx.COIN: it = buf(0.35); tone(it, 0, 88, 0.1, 0.2, { decay: 22, harmonics: [1, 0.3] }); tone(it, 0.06, 95, 0.28, 0.2, { decay: 10, harmonics: [1, 0.3] }); break;
      case Sfx.JUMP: it = buf(0.3); tone(it, 0, 60, 0.25, 0.25, { decay: 10, harmonics: [1, 0.3], bend: 1.6 }); sweep(it, 0, 0.2, 0.18, 0.05, 0.4, { highpass: true }); break;
      case Sfx.LAND: it = buf(0.2); noise(it, 0, 0.15, 0.5, 30, { lowpass: 0.08 }); tone(it, 0, 0, 0.12, 0.3, { decay: 30, harmonics: [1], hz: 80 }); break;
      case Sfx.SLIDE: it = buf(0.5); sweep(it, 0, 0.45, 0.35, 0.3, 0.08); break;
      case Sfx.LANE: it = buf(0.2); sweep(it, 0, 0.16, 0.3, 0.1, 0.5, { highpass: true }); break;
      case Sfx.NEAR_MISS: it = buf(0.55); sweep(it, 0, 0.35, 0.4, 0.02, 0.7, { highpass: true }); tone(it, 0.05, 79, 0.4, 0.12, { decay: 8, bend: 0.5 }); break;
      case Sfx.PERFECT: it = buf(0.6); tone(it, 0, 84, 0.4, 0.18, { decay: 8 }); tone(it, 0.07, 91, 0.45, 0.18, { decay: 8 }); tone(it, 0.14, 96, 0.4, 0.14, { decay: 8 }); break;
      case Sfx.COMBO: it = buf(0.7); [76, 83, 88, 95].forEach((m, i) => tone(it, i * 0.05, m, 0.45, 0.16, { decay: 7, harmonics: [1, 0.4, 0.2] })); break;
      case Sfx.SLOWMO:
        it = buf(1.4);
        tone(it, 0, 0, 1.3, 0.3, { decay: 2.2, harmonics: [1, 0.5, 0.25], hz: 220, bend: -0.45 });
        sweep(it, 0, 1.2, 0.25, 0.4, 0.02);
        noise(it, 0, 0.4, 0.3, 6, { lowpass: 0.03 });
        break;
      case Sfx.POWERUP: it = buf(0.8); [72, 76, 79, 84, 88].forEach((m, i) => tone(it, i * 0.06, m, 0.5, 0.15, { decay: 6, harmonics: [1, 0.5, 0.2] })); break;
      case Sfx.SHIELD_BREAK: it = buf(0.9); metal(it, 0, 520, 0.8, 0.2, 5); shatter(it, 0.6, 0.8, 10, true, 0.3); break;
      case Sfx.CRASH:
        it = buf(1.3);
        noise(it, 0, 0.9, 0.9, 5, { lowpass: 0.08 });
        noise(it, 0, 0.1, 0.8, 40, { lowpass: 0.6, highpass: true });
        tone(it, 0, 0, 0.6, 0.6, { decay: 6, harmonics: [1, 0.5, 0.3], hz: 70, bend: -0.7 });
        metal(it, 0.02, 160, 0.9, 0.18, 5);
        break;
      case Sfx.GAMEOVER: it = buf(1.6); [67, 63, 60, 55].forEach((m, i) => tone(it, i * 0.18, m, 0.7, 0.17, { decay: 4, harmonics: [1, 0.5, 0.3] })); break;
      case Sfx.BEST:
        it = buf(2.0);
        [72, 76, 79, 84].forEach((m, i) => tone(it, i * 0.1, m, 0.5, 0.18, { decay: 5, harmonics: [1, 0.5, 0.25] }));
        for (const m of [72, 76, 79, 84, 88]) tone(it, 0.45, m, 1.4, 0.1, { decay: 2.2, harmonics: [1, 0.4, 0.1] });
        sweep(it, 0.3, 1.4, 0.06, 0.2, 0.8, { highpass: true });
        break;
      case Sfx.TIER: it = buf(1.0); sweep(it, 0, 0.7, 0.35, 0.02, 0.8, { highpass: true }); tone(it, 0.3, 79, 0.6, 0.15, { decay: 5, harmonics: [1, 0.6, 0.3] }); tone(it, 0.3, 86, 0.6, 0.12, { decay: 5 }); break;
      case Sfx.PURCHASE: it = buf(0.7); tone(it, 0, 84, 0.15, 0.2, { decay: 14 }); tone(it, 0.08, 91, 0.5, 0.2, { decay: 6 }); noise(it, 0, 0.3, 0.06, 10, { lowpass: 0.9, highpass: true }); break;
      case Sfx.MYSTERY: it = buf(0.9); for (let k = 0; k < 6; k++) tone(it, k * 0.05, 84 + k * 2, 0.4, 0.1, { decay: 8 }); tone(it, 0.35, 96, 0.5, 0.18, { decay: 5, harmonics: [1, 0.5] }); break;
      case Sfx.COUNT: it = buf(0.25); tone(it, 0, 76, 0.22, 0.25, { decay: 12, harmonics: [1, 0.4] }); break;
      case Sfx.GO: it = buf(0.5); tone(it, 0, 88, 0.45, 0.25, { decay: 6, harmonics: [1, 0.5, 0.25] }); sweep(it, 0, 0.3, 0.12, 0.1, 0.7, { highpass: true }); break;
      default: it = buf(0.01);
    }
    return it;
  },

  // ------------------------------------------------------------------ music
  kick(out, at, vol) {
    const RATE = Synth.RATE;
    const s0 = toInt(at * RATE);
    const n = toInt(0.32 * RATE);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const idx = (s0 + i) % out.length;
      const t = i / RATE;
      const f = 45 + 110 * exp(-t * 28);
      ph += (2 * PI * f) / RATE;
      out[idx] += sin(ph) * exp(-t * 9) * vol;
    }
  },

  hat(out, at, vol, len) {
    const RATE = Synth.RATE, rnd = Synth.rnd;
    const s0 = toInt(at * RATE);
    const n = toInt(len * RATE);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const idx = (s0 + i) % out.length;
      const w = rnd.nextFloat() * 2 - 1;
      lp += (w - lp) * 0.6;
      out[idx] += (w - lp) * exp((-i / RATE) * (6 / len)) * vol;
    }
  },

  snare(out, at, vol) {
    const RATE = Synth.RATE, rnd = Synth.rnd;
    const s0 = toInt(at * RATE);
    const n = toInt(0.22 * RATE);
    let lp = 0;
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const idx = (s0 + i) % out.length;
      const t = i / RATE;
      const w = rnd.nextFloat() * 2 - 1;
      lp += (w - lp) * 0.45;
      ph += (2 * PI * 190) / RATE;
      out[idx] += (lp * 0.9 + sin(ph) * 0.4 * exp(-t * 30)) * exp(-t * 16) * vol;
    }
  },

  /** Detuned saw-like voice with a simple low-pass, wrapping around the loop end. */
  saw(out, at, midi, dur, vol, cutoff, { decay = 0, detune = 0.006 } = {}) {
    const RATE = Synth.RATE, rnd = Synth.rnd;
    const s0 = toInt(at * RATE);
    const n = toInt(dur * RATE);
    const f = Synth.freq(midi);
    let p1 = rnd.nextFloat();
    let p2 = rnd.nextFloat();
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const idx = (s0 + i) % out.length;
      const t = i / RATE;
      p1 += f / RATE; if (p1 >= 1) p1 -= 1;
      p2 += (f * (1 + detune)) / RATE; if (p2 >= 1) p2 -= 1;
      const raw = (p1 * 2 - 1) + (p2 * 2 - 1);
      lp += (raw - lp) * cutoff;
      const rel = Math.min(1, (n - i) / (RATE * 0.01));
      const env = Math.min(1, t / 0.006) * rel * (decay > 0 ? exp(-decay * t) : 1);
      out[idx] += lp * env * vol * 0.5;
    }
  },

  music(t) {
    const { saw, kick, snare, hat } = Synth;
    const bpm = t === Track.MENU ? 104 : t === Track.RUN ? 124 : 132;
    const beat = 60 / bpm;
    const bars = 8;
    const len = beat * 4 * bars;
    const out = Synth.buf(len);
    const r = new KRandom(t === Track.MENU ? 3 : t === Track.RUN ? 5 : 9);
    // A minor synthwave progression: Am F C G
    const roots = [45, 41, 48, 43];
    const chords = [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]];
    const high = t === Track.RUN_HIGH;
    const run = t !== Track.MENU;
    for (let bar = 0; bar < bars; bar++) {
      const ci = Math.trunc(bar / 2) % 4;
      const b0 = bar * 4 * beat;
      // pads
      if (bar % 2 === 0) for (const m of chords[ci]) saw(out, b0, m, beat * 8, run ? 0.05 : 0.07, 0.05, { detune: 0.008 });
      for (let q = 0; q < 4; q++) {
        const at = b0 + q * beat;
        // drums
        if (run || q % 2 === 0) kick(out, at, run ? 0.75 : 0.45);
        if (run && (q === 1 || q === 3)) snare(out, at, 0.35);
        if (run) {
          hat(out, at + beat / 2, 0.16, 0.05);
          if (high) { hat(out, at + beat / 4, 0.08, 0.03); hat(out, at + (beat * 3) / 4, 0.08, 0.03); }
        } else hat(out, at + beat / 2, 0.07, 0.04);
        // bass: driving 8ths (run) or quarters (menu)
        const steps = run ? 2 : 1;
        for (let e = 0; e < steps; e++) {
          const oct = run && e === 1 && q % 2 === 1 ? 12 : 0;
          saw(out, at + (e * beat) / steps, roots[ci] + oct, (beat / steps) * 0.85, run ? 0.22 : 0.18, 0.12, { decay: 3 });
        }
      }
      // arpeggio
      const arpSteps = high ? 16 : 8;
      for (let k = 0; k < arpSteps; k++) {
        if (!run && r.nextFloat() < 0.35) continue;
        const notes = chords[ci];
        const m = notes[k % notes.length] + 12 + (high && k % 4 === 3 ? 12 : 0);
        const at = b0 + k * ((4 * beat) / arpSteps);
        saw(out, at, m, ((4 * beat) / arpSteps) * 0.8, run ? 0.07 : 0.06, 0.3, { decay: 9 });
      }
    }
    // gentle lead hook on the second half of the run tracks
    if (run) {
      const hook = [76, 74, 72, 69, 72, 74, 76, 79];
      for (let k = 0; k < hook.length; k++) saw(out, len / 2 + k * beat * 2, hook[k], beat * 1.6, 0.06, 0.15, { decay: 1.2, detune: 0.004 });
    }
    let peak = 0.001;
    for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
    const g = 0.9 / peak;
    for (let i = 0; i < out.length; i++) out[i] *= g;
    return out;
  },
};
