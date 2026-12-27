// All audio is synthesised with Web Audio: impacts, whooshes, a gong, and a
// procedural drone + tabla/dhol score that intensifies during fights.
export class AudioEngine {
  constructor() { this.ctx = null; this.musicVol = 0.6; this.sfxVol = 0.85; this.mode = 'off'; this.step = 0; }

  init() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); return; }
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    const c = this.ctx;
    this.comp = c.createDynamicsCompressor(); this.comp.threshold.value = -14; this.comp.ratio.value = 4;
    this.comp.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.gain.value = this.sfxVol; this.sfx.connect(this.comp);
    this.mus = c.createGain(); this.mus.gain.value = this.musicVol * 0.55; this.mus.connect(this.comp);
    this.verb = c.createConvolver(); this.verb.buffer = this.impulse(2.6, 2.2);
    this.verbOut = c.createGain(); this.verbOut.gain.value = 0.32; this.verb.connect(this.verbOut); this.verbOut.connect(this.comp);
    const n = c.sampleRate * 2; this.noise = c.createBuffer(1, n, c.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.timer = setInterval(() => this.schedule(), 60);
    this.nextT = c.currentTime + 0.1;
    if (this.ambId) this.setAmbience(this.ambId);
  }
  setVolumes(m, s) {
    this.musicVol = m; this.sfxVol = s;
    if (this.ctx) { this.mus.gain.value = m * 0.55; this.sfx.gain.value = s; }
  }
  impulse(sec, decay) {
    const c = this.ctx, len = c.sampleRate * sec, b = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); }
    return b;
  }
  get t() { return this.ctx ? this.ctx.currentTime : 0; }
  ok() { return this.ctx && this.ctx.state === 'running'; }

  env(g, t, a, peak, dec) {
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }
  noiseHit(t, { freq = 1200, q = 0.8, type = 'bandpass', vol = 0.5, a = 0.002, dec = 0.12, out, rate = 1, sweep }) {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = rate;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + a + dec);
    const g = c.createGain(); this.env(g, t, a, vol, dec);
    s.connect(f); f.connect(g); g.connect(out || this.sfx);
    s.start(t, Math.random() * 1.5); s.stop(t + a + dec + 0.05);
    return g;
  }
  tone(t, { f = 220, f2, type = 'sine', vol = 0.4, a = 0.003, dec = 0.3, out, detune = 0 }) {
    const c = this.ctx, o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = detune;
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + a + dec);
    const g = c.createGain(); this.env(g, t, a, vol, dec);
    o.connect(g); g.connect(out || this.sfx); o.start(t); o.stop(t + a + dec + 0.05);
    return g;
  }

  // ---- SFX ----
  play(name, power = 1) {
    if (!this.ok()) return;
    const t = this.t, p = power;
    switch (name) {
      case 'swish': this.noiseHit(t, { freq: 900 + Math.random() * 600, sweep: 3500, q: 1.2, vol: 0.16, a: 0.02, dec: 0.12 }); break;
      case 'heavy': this.noiseHit(t, { freq: 400, sweep: 1800, q: 1, vol: 0.24, a: 0.05, dec: 0.2 }); break;
      case 'wind': this.noiseHit(t, { freq: 300, sweep: 2400, q: 2, vol: 0.3, a: 0.08, dec: 0.45 }); break;
      case 'bow': this.tone(t, { f: 180, f2: 90, type: 'triangle', vol: 0.25, dec: 0.12 }); this.noiseHit(t, { freq: 3000, q: 3, vol: 0.12, dec: 0.08 }); break;
      case 'charge': this.tone(t, { f: 120, f2: 520, type: 'sawtooth', vol: 0.08, a: 0.25, dec: 0.15 }); break;
      case 'zap': this.tone(t, { f: 1400, f2: 120, type: 'sawtooth', vol: 0.12, dec: 0.25 }); this.noiseHit(t, { freq: 5000, q: 1, vol: 0.12, dec: 0.15 }); break;
      case 'hit': {
        const v = 0.35 + p * 0.15;
        this.tone(t, { f: 150 - p * 20, f2: 40, vol: v, dec: 0.12 + p * 0.06 });
        this.noiseHit(t, { freq: 1800 - p * 300, q: 0.7, vol: v * 0.9, dec: 0.06 + p * 0.03 });
        if (p >= 2) { const g = this.noiseHit(t, { freq: 600, type: 'lowpass', q: 0.5, vol: 0.4, dec: 0.3 }); g.connect(this.verb); }
        break;
      }
      case 'clang': // steel on flesh and armour: a bright ring over the thump
        this.tone(t, { f: 2100 + Math.random() * 500, f2: 1500, type: 'triangle', vol: 0.07 * p, dec: 0.22 }).connect(this.verb);
        this.noiseHit(t, { freq: 3800, q: 1.4, vol: 0.14 * p, dec: 0.05 });
        break;
      case 'thud': // a gada or a heavy body blow
        this.tone(t, { f: 70, f2: 30, vol: 0.55 * p, dec: 0.28 });
        this.noiseHit(t, { freq: 420, type: 'lowpass', q: 0.6, vol: 0.4 * p, dec: 0.16 });
        break;
      case 'block':
        this.tone(t, { f: 1250 + Math.random() * 200, type: 'square', vol: 0.06, dec: 0.18 }).connect(this.verb);
        this.tone(t, { f: 2600, type: 'sine', vol: 0.08, dec: 0.25 });
        this.noiseHit(t, { freq: 4000, q: 2, vol: 0.18, dec: 0.05 });
        break;
      case 'parry':
        for (const f of [880, 1320, 1760]) this.tone(t, { f, vol: 0.12, dec: 0.8 }).connect(this.verb);
        this.noiseHit(t, { freq: 6000, q: 1, vol: 0.2, dec: 0.08 });
        break;
      case 'guardBreak':
        this.tone(t, { f: 300, f2: 60, type: 'sawtooth', vol: 0.2, dec: 0.4 }).connect(this.verb);
        this.noiseHit(t, { freq: 2000, q: 0.5, vol: 0.4, dec: 0.2 });
        break;
      case 'boom': {
        this.tone(t, { f: 90, f2: 28, vol: 0.7, dec: 0.9 });
        const g = this.noiseHit(t, { freq: 900, sweep: 80, type: 'lowpass', q: 0.4, vol: 0.6, a: 0.005, dec: 0.9 }); g.connect(this.verb);
        break;
      }
      case 'land': this.tone(t, { f: 90, f2: 45, vol: 0.2, dec: 0.1 }); this.noiseHit(t, { freq: 500, type: 'lowpass', vol: 0.15, dec: 0.08 }); break;
      case 'dodge': this.noiseHit(t, { freq: 1800, sweep: 600, q: 0.8, vol: 0.14, a: 0.01, dec: 0.16 }); break;
      case 'jump': this.noiseHit(t, { freq: 700, sweep: 1500, q: 1, vol: 0.08, a: 0.01, dec: 0.1 }); break;
      case 'teleport': this.tone(t, { f: 200, f2: 1600, type: 'sine', vol: 0.15, a: 0.01, dec: 0.18 }).connect(this.verb); break;
      case 'super':
        this.tone(t, { f: 55, f2: 110, type: 'sawtooth', vol: 0.25, a: 0.3, dec: 0.6 });
        for (const f of [440, 660, 880]) this.tone(t + 0.1, { f, vol: 0.06, a: 0.2, dec: 1.0 }).connect(this.verb);
        this.noiseHit(t, { freq: 200, sweep: 6000, q: 1, vol: 0.25, a: 0.6, dec: 0.2 });
        break;
      case 'gong': {
        const parts = [[110, 0.5], [229, 0.3], [347, 0.2], [512, 0.12], [690, 0.08]];
        for (const [f, v] of parts) this.tone(t, { f: f * (0.99 + Math.random() * 0.02), vol: v * 0.6, a: 0.005, dec: 3.2 }).connect(this.verb);
        this.noiseHit(t, { freq: 300, type: 'lowpass', vol: 0.3, dec: 0.2 });
        break;
      }
      case 'ko':
        this.play('boom');
        this.tone(t, { f: 220, f2: 55, type: 'sawtooth', vol: 0.18, dec: 1.4 }).connect(this.verb);
        break;
      case 'hoof': this.tone(t, { f: 210 + Math.random() * 60, f2: 80, type: 'triangle', vol: 0.09 * p, dec: 0.05 }); this.noiseHit(t, { freq: 900 + Math.random() * 300, q: 1.4, vol: 0.1 * p, dec: 0.04 }); break;
      case 'stomp': this.tone(t, { f: 62, f2: 32, vol: 0.3 * p, dec: 0.18 }); this.noiseHit(t, { freq: 260, type: 'lowpass', q: 0.6, vol: 0.14 * p, dec: 0.12 }); break;
      case 'neigh': // a whinny: a high note that shakes as it falls
        for (let i = 0; i < 9; i++) this.tone(t + i * 0.075, { f: (i < 2 ? 900 + i * 260 : 1420 - i * 85) * (i % 2 ? 1.1 : 0.94), f2: (1300 - i * 85) * (i % 2 ? 0.92 : 1.05), type: 'sawtooth', vol: 0.035 * (1 - i / 13), a: 0.012, dec: 0.085 });
        this.noiseHit(t + 0.02, { freq: 2400, sweep: 1100, q: 2.5, vol: 0.07, a: 0.05, dec: 0.6 }); break;
      case 'trumpet': // an elephant's call
        for (const [f, v] of [[310, 0.09], [623, 0.06], [941, 0.035]]) { this.tone(t, { f, f2: f * 1.75, type: 'sawtooth', vol: v, a: 0.06, dec: 0.4 }).connect(this.verb); this.tone(t + 0.34, { f: f * 1.7, f2: f * 1.15, type: 'sawtooth', vol: v, a: 0.03, dec: 0.55 }).connect(this.verb); }
        this.noiseHit(t, { freq: 1500, sweep: 2600, q: 1.8, vol: 0.09, a: 0.08, dec: 0.7 }); break;
      case 'crash': this.noiseHit(t, { freq: 600, sweep: 200, q: 0.6, vol: 0.35, dec: 0.3 }); this.tone(t, { f: 80, f2: 40, vol: 0.2, dec: 0.2 }); break;
      case 'ui': this.tone(t, { f: 660, type: 'triangle', vol: 0.08, dec: 0.08 }); break;
      case 'uiBig': this.tone(t, { f: 440, type: 'triangle', vol: 0.1, dec: 0.15 }); this.tone(t + 0.06, { f: 880, type: 'triangle', vol: 0.08, dec: 0.25 }); break;
    }
  }

  // ---- Arena sound: footsteps and weather ----
  footstep(surface, vol = 1) {
    if (!this.ok()) return;
    const t = this.t, v = 0.5 * vol;
    if (surface === 'rann') { // dry earth
      this.noiseHit(t, { freq: 380, type: 'lowpass', q: 0.6, vol: 0.13 * v, dec: 0.07 });
      this.noiseHit(t + 0.01, { freq: 2600, q: 1.5, vol: 0.03 * v, dec: 0.04 });
    } else if (surface === 'ghats') { // wet stone
      this.noiseHit(t, { freq: 900, q: 0.8, vol: 0.08 * v, dec: 0.05 });
      this.noiseHit(t + 0.015, { freq: 3800, sweep: 1600, q: 1.2, vol: 0.07 * v, a: 0.01, dec: 0.12 });
    } else if (surface === 'grass') { // soft earth and grass blades
      this.noiseHit(t, { freq: 300, type: 'lowpass', q: 0.5, vol: 0.1 * v, dec: 0.06 });
      this.noiseHit(t + 0.01, { freq: 4200, q: 0.9, vol: 0.035 * v, a: 0.01, dec: 0.08 });
    } else if (surface === 'sand') { // dry sand or snow crunch
      this.noiseHit(t, { freq: 1800, sweep: 900, q: 0.6, vol: 0.07 * v, a: 0.012, dec: 0.1 });
    } else if (surface === 'wood') { // a house floor
      this.tone(t, { f: 170, f2: 120, vol: 0.09 * v, dec: 0.06 }); this.noiseHit(t, { freq: 700, q: 1.6, vol: 0.06 * v, dec: 0.04 });
    } else if (surface === 'water') { // wading
      this.noiseHit(t, { freq: 1100, sweep: 2600, q: 0.7, vol: 0.12 * v, a: 0.02, dec: 0.18 }); this.tone(t + 0.03, { f: 400, f2: 900, vol: 0.03 * v, dec: 0.08 });
    } else { // temple stone, paved road
      this.noiseHit(t, { freq: 1500, q: 2.2, vol: 0.09 * v, dec: 0.035 });
      this.tone(t, { f: 95, f2: 60, vol: 0.06 * v, dec: 0.05 });
    }
  }
  thunder() {
    if (!this.ok()) return;
    const t = this.t;
    const g = this.noiseHit(t, { freq: 160, type: 'lowpass', q: 0.3, vol: 0.55, a: 0.05, dec: 2.6, rate: 0.5 }); g.connect(this.verb);
    this.noiseHit(t, { freq: 2200, sweep: 300, type: 'lowpass', q: 0.4, vol: 0.25, a: 0.004, dec: 0.4 });
    this.tone(t + 0.1, { f: 48, f2: 30, vol: 0.4, a: 0.1, dec: 1.8 });
  }
  // Continuous ambience for the arena: wind, fire, crickets, rain, river.
  setAmbience(id) {
    this.ambId = id;
    if (!this.ctx) return;
    const c = this.ctx;
    if (this.ambNodes) { const old = this.ambNodes; old.g.gain.setTargetAtTime(0.0001, c.currentTime, 0.4); setTimeout(() => old.src.forEach((n) => { try { n.stop(); } catch (e) {} }), 2000); }
    this.ambNodes = null;
    if (!id) return;
    const g = c.createGain(); g.gain.value = 0.0001; g.connect(this.sfx);
    const src = [];
    const bed = (freq, type, q, vol, lfoHz = 0, rate = 1) => {
      const n = c.createBufferSource(); n.buffer = this.noise; n.loop = true; n.playbackRate.value = rate;
      const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const v = c.createGain(); v.gain.value = vol;
      n.connect(f); f.connect(v); v.connect(g); n.start(c.currentTime + Math.random()); src.push(n);
      if (lfoHz) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = lfoHz; lg.gain.value = vol * 0.7; l.connect(lg); lg.connect(v.gain); l.start(); src.push(l); }
      return v;
    };
    const keys = {}, layer = (k, ...a) => { const m = c.createGain(); m.gain.value = 0; const v = bed(...a); v.disconnect(); v.connect(m); m.connect(g); keys[k] = m; };
    if (id === 'rann') { bed(420, 'lowpass', 0.7, 0.22, 0.09); bed(900, 'bandpass', 0.8, 0.05, 0.13, 0.7); }
    else if (id === 'temple') { bed(600, 'lowpass', 0.5, 0.09, 0.07); }
    else if (id === 'ghats') { bed(5200, 'highpass', 0.3, 0.07); bed(1800, 'bandpass', 0.5, 0.055, 0.05); bed(260, 'lowpass', 0.8, 0.13, 0.06, 0.6); }
    else if (id === 'br') { // open battlefield: each layer follows where you stand (see brMix)
      layer('wind', 450, 'lowpass', 0.7, 0.2, 0.08); layer('gust', 1100, 'bandpass', 0.6, 0.06, 0.05, 0.8);
      layer('leaves', 3200, 'bandpass', 0.7, 0.05, 0.3); layer('rain', 4800, 'highpass', 0.3, 0.09); layer('rain2', 1500, 'bandpass', 0.5, 0.06, 0.07);
      layer('river', 340, 'lowpass', 0.8, 0.16, 0.11, 0.6); layer('river2', 1400, 'bandpass', 0.9, 0.05, 0.4);
    }
    this.ambNodes = { g, src, keys };
    this.ambLevel();
  }
  // Battlefield ambience mix: wind (stronger high up), leaves near woods, rain, rivers close by.
  brMix(m) {
    this.brAmb = m; const K = this.ambNodes?.keys; if (!K || !this.ctx) return; const t = this.ctx.currentTime;
    const set = (k, v) => K[k]?.gain.setTargetAtTime(v, t, 0.8);
    set('wind', 0.5 + m.wind); set('gust', m.wind); set('leaves', m.forest); set('rain', m.rain); set('rain2', m.rain); set('river', m.water); set('river2', m.water);
  }
  ambLevel() {
    if (!this.ambNodes || !this.ctx) return;
    this.ambNodes.g.gain.setTargetAtTime(this.mode === 'fight' ? 0.9 : 0.5, this.ctx.currentTime, 0.6);
  }
  // Short random sounds layered on the ambience (called from the scheduler).
  ambEvents(dt) {
    const id = this.ambId; if (!id || !this.ok()) return;
    const t = this.t, r = Math.random;
    const out = this.ambNodes?.g; if (!out) return;
    if (id === 'rann') {
      if (r() < dt * 7) this.noiseHit(t + r() * 0.05, { freq: 2500 + r() * 3000, q: 4, vol: 0.05 + r() * 0.06, dec: 0.015, out }); // fire crackle
      if (r() < dt * 0.06) { // distant sword clash
        const f = 1900 + r() * 900; this.tone(t, { f, type: 'square', vol: 0.012, dec: 0.5, out }).connect(this.verb);
        this.tone(t, { f: f * 1.47, vol: 0.02, dec: 0.7, out }).connect(this.verb);
      }
      if (r() < dt * 0.025) { // distant war horn
        const o = this.ctx.createOscillator(), fl = this.ctx.createBiquadFilter(), gg = this.ctx.createGain();
        o.type = 'sawtooth'; o.frequency.setValueAtTime(98, t); o.frequency.linearRampToValueAtTime(110, t + 1.4);
        fl.type = 'lowpass'; fl.frequency.value = 700; gg.gain.setValueAtTime(0.0001, t); gg.gain.exponentialRampToValueAtTime(0.05, t + 0.6); gg.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
        o.connect(fl); fl.connect(gg); gg.connect(out); gg.connect(this.verb); o.start(t); o.stop(t + 2.7);
      }
    } else if (id === 'temple') {
      if (r() < dt * 0.9) { // crickets
        const f = 4300 + r() * 600, n = 3 + ((r() * 3) | 0);
        for (let k = 0; k < n; k++) this.tone(t + k * 0.055, { f, vol: 0.018, a: 0.004, dec: 0.03, out });
      }
      if (r() < dt * 0.05) { // far temple bell
        for (const [f, v] of [[523, 0.05], [1046, 0.025], [1569, 0.015], [2350, 0.008]]) this.tone(t, { f, vol: v, a: 0.004, dec: 4, out }).connect(this.verb);
      }
      if (r() < dt * 0.04) this.noiseHit(t, { freq: 500, sweep: 1400, q: 0.8, vol: 0.06, a: 0.8, dec: 1.2, out }); // gust through pillars
    } else if (id === 'br') {
      const m = this.brAmb || {}, day = 1 - (m.night || 0);
      if (r() < dt * 0.5 * day * (0.3 + (m.forest || 0))) { // songbird
        const f = 2600 + r() * 1800, n = 2 + ((r() * 4) | 0);
        for (let k = 0; k < n; k++) this.tone(t + k * 0.09, { f: f * (1 + (r() - 0.5) * 0.15), f2: f * 1.3, vol: 0.02, a: 0.006, dec: 0.06, out });
      }
      if (r() < dt * 0.05 * day) { // koel: a rising two-note call in the distance
        for (const [d, f] of [[0, 820], [0.32, 1180]]) this.tone(t + d, { f, f2: f * 1.12, vol: 0.022, a: 0.03, dec: 0.25, out }).connect(this.verb);
      }
      if (r() < dt * 1.1 * (m.night || 0)) { // crickets
        const f = 4300 + r() * 600, n = 3 + ((r() * 3) | 0);
        for (let k = 0; k < n; k++) this.tone(t + k * 0.055, { f, vol: 0.016, a: 0.004, dec: 0.03, out });
      }
      if (r() < dt * 0.6 * (m.night || 0) * (m.water || 0) * 4) this.tone(t, { f: 180 + r() * 60, f2: 120, type: 'triangle', vol: 0.03, a: 0.01, dec: 0.12, out }); // frogs by the water
      if (r() < dt * 0.04 * (m.wind || 0)) this.noiseHit(t, { freq: 500, sweep: 1400, q: 0.8, vol: 0.07, a: 0.8, dec: 1.2, out }); // gust
    } else if (id === 'ghats') {
      if (r() < dt * 10) this.noiseHit(t + r() * 0.05, { freq: 2500 + r() * 4000, q: 6, vol: 0.02 + r() * 0.03, dec: 0.02, out }); // drops
      if (r() < dt * 0.5) this.tone(t, { f: 500 + r() * 500, f2: 900 + r() * 700, vol: 0.02, a: 0.005, dec: 0.06, out }); // drip into water
    }
  }

  // ---- Music ----
  // Menu: the original score. In a fight each arena has its own theme:
  //  rann   – war drums, nagara rolls and shehnai over a Bhairav-flavoured scale, fast
  //  temple – soft tabla, manjira and bansuri flute over a Yaman-flavoured scale, calm
  //  ghats  – rolling pakhawaj and santoor arpeggios over a monsoon (Malhar-like) scale
  setMusic(mode, arena) {
    this.mode = mode;
    if (arena !== undefined) this.theme = THEMES[arena] || null;
    if (mode !== 'fight') this.theme = null;
    this.ambLevel();
  }
  schedule() {
    if (!this.ok()) return;
    const c = this.ctx;
    const th = this.theme;
    const bpm = th ? th.bpm : this.mode === 'fight' ? 112 : 84;
    const stepDur = 60 / bpm / 4;
    if (this.nextT < c.currentTime - 0.5) this.nextT = c.currentTime + 0.05;
    while (this.nextT < c.currentTime + 0.25) {
      if (th) this.themeStep(th, this.nextT, this.step, stepDur); else this.musicStep(this.nextT, this.step, stepDur);
      this.nextT += stepDur; this.step++;
    }
    const now = performance.now(); this.ambEvents(Math.min(0.2, (now - (this.lastAmb || now)) / 1000)); this.lastAmb = now;
  }
  // Instruments shared by the arena themes.
  lead(t, f, d, kind) {
    const c = this.ctx;
    if (kind === 'santoor') { // hammered strings: two quick strikes, bright and short
      for (const [dt, v] of [[0, 0.06], [0.06, 0.035]]) {
        this.tone(t + dt, { f, type: 'triangle', vol: v, a: 0.002, dec: 0.5, out: this.mus }).connect(this.verb);
        this.tone(t + dt, { f: f * 2.01, vol: v * 0.4, a: 0.002, dec: 0.25, out: this.mus });
      }
      return;
    }
    const o = c.createOscillator(), lfo = c.createOscillator(), lg = c.createGain(), fl = c.createBiquadFilter(), g = c.createGain();
    const flute = kind === 'flute';
    o.type = flute ? 'sine' : 'sawtooth'; o.frequency.value = f;
    lfo.frequency.value = flute ? 4.8 : 5.5; lg.gain.value = f * (flute ? 0.008 : 0.012);
    lfo.connect(lg); lg.connect(o.frequency);
    fl.type = flute ? 'lowpass' : 'bandpass'; fl.frequency.value = flute ? f * 4 : f * 2.5; fl.Q.value = flute ? 0.5 : 1.4;
    const peak = flute ? 0.075 : 0.05;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + (flute ? 0.09 : 0.04)); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(fl); fl.connect(g); g.connect(this.mus); g.connect(this.verb);
    o.start(t); lfo.start(t); o.stop(t + d + 0.05); lfo.stop(t + d + 0.05);
    if (flute) this.noiseHit(t, { freq: f * 3, q: 2, vol: 0.012, a: 0.05, dec: d * 0.6, out: this.mus }); // breath
  }
  themeStep(th, t, s, sd) {
    const sa = th.sa, bar = s % 16, phrase = (s >> 4) % 8;
    // Drone
    if (bar % 4 === 0) {
      const f = sa * [1.5, 2, 2, 1][(bar / 4) | 0];
      this.tone(t, { f, type: th.drone, vol: 0.032, a: 0.03, dec: sd * 7, out: this.mus }).connect(this.verb);
      this.tone(t, { f: f * 1.004, type: 'triangle', vol: 0.028, a: 0.03, dec: sd * 7, out: this.mus }).connect(this.verb);
    }
    // Percussion: one character per 16th note.
    const pat = th.perc[phrase % th.perc.length];
    const ch = pat[bar];
    const dayan = (v) => this.tone(t, { f: sa * 4 * (1 + Math.random() * 0.01), f2: sa * 3.9, vol: v, dec: 0.12, out: this.mus });
    const bayan = (v, f = 110) => this.tone(t, { f, f2: f * 0.56, vol: v, dec: 0.25, out: this.mus });
    switch (ch) {
      case 'D': dayan(0.11); bayan(0.2); break;
      case 'd': bayan(0.15); break;
      case 'N': dayan(0.09); break;
      case 'T': this.noiseHit(t, { freq: 3500, q: 3, vol: 0.08, dec: 0.04, out: this.mus }); break;
      case 'B': // big war drum
        this.tone(t, { f: 70, f2: 38, vol: 0.42, dec: 0.4, out: this.mus }).connect(this.verb);
        this.noiseHit(t, { freq: 300, type: 'lowpass', vol: 0.2, dec: 0.12, out: this.mus }); break;
      case 'b': this.tone(t, { f: 95, f2: 55, vol: 0.22, dec: 0.18, out: this.mus }); break;
      case 'r': // nagara roll stroke
        this.noiseHit(t, { freq: 700, q: 0.7, vol: 0.1, dec: 0.06, out: this.mus }); this.tone(t, { f: 160, f2: 110, vol: 0.08, dec: 0.06, out: this.mus }); break;
      case 'M': // manjira (small cymbals)
        this.tone(t, { f: 3150, vol: 0.03, a: 0.002, dec: 0.9, out: this.mus }).connect(this.verb);
        this.tone(t, { f: 4410, vol: 0.02, a: 0.002, dec: 0.7, out: this.mus }); break;
      case 'P': // pakhawaj open bass
        bayan(0.24, 82); this.noiseHit(t, { freq: 500, type: 'lowpass', vol: 0.08, dec: 0.1, out: this.mus }); break;
      case 'p': this.tone(t, { f: sa * 3, f2: sa * 2.8, vol: 0.08, dec: 0.08, out: this.mus }); break;
    }
    if (th.bell && bar === 0 && phrase % 4 === 0) for (const [f, v] of [[sa * 4, 0.05], [sa * 8.02, 0.025], [sa * 12.1, 0.012]]) this.tone(t, { f, vol: v, a: 0.004, dec: 3.5, out: this.mus }).connect(this.verb);
    if (th.horn && bar === 0 && phrase % 4 === 2) this.lead(t, sa, sd * 12, 'shehnai');
    // Melody: a random walk on the theme's scale.
    const sc = th.scale, every = th.every;
    if (s % every === 0 && Math.random() < th.density) {
      this.mel = Math.max(0, Math.min(sc.length - 1, (this.mel ?? 3) + Math.floor(Math.random() * 3) - 1));
      const f = sa * 2 * sc[this.mel];
      this.lead(t, f, sd * th.len, th.lead);
      if (th.lead === 'santoor' && Math.random() < 0.5) this.lead(t + sd, f * (sc[Math.min(sc.length - 1, this.mel + 2)] / sc[this.mel]), sd, 'santoor');
    }
  }
  musicStep(t, s, sd) {
    if (this.mode === 'off') return;
    const fight = this.mode === 'fight';
    const sa = 130.81; // C3 tonic
    const bar = s % 16;
    // Tanpura-like drone: Pa, Sa, Sa, Sa(low) plucked across each bar.
    if (bar % 4 === 0) {
      const seq = [sa * 1.5, sa * 2, sa * 2, sa];
      const f = seq[(bar / 4) | 0];
      const g = this.tone(t, { f, type: 'sawtooth', vol: 0.035, a: 0.02, dec: sd * 7, out: this.mus });
      const g2 = this.tone(t, { f: f * 1.003, type: 'triangle', vol: 0.03, a: 0.02, dec: sd * 7, out: this.mus });
      g.connect(this.verb); g2.connect(this.verb);
    }
    // Tabla theka (teentaal-inspired). dha = bass + treble, na = treble, ge = bass.
    const pat = fight ? 'D.dDN.D.D.dDN.TN' : 'D..NN.D.D..NT.N.';
    const ch = pat[bar];
    const dayan = (v) => this.tone(t, { f: sa * 4 * (1 + Math.random() * 0.01), f2: sa * 3.9, vol: v, dec: 0.12, out: this.mus });
    const bayan = (v) => this.tone(t, { f: 110, f2: 62, vol: v, dec: 0.25, out: this.mus });
    if (ch === 'D') { dayan(0.12); bayan(0.22); }
    else if (ch === 'd') bayan(0.16);
    else if (ch === 'N') dayan(0.1);
    else if (ch === 'T') this.noiseHit(t, { freq: 3500, q: 3, vol: 0.09, dec: 0.04, out: this.mus });
    if (fight) {
      // Dhol pulse and a low bass for drive.
      if (bar % 4 === 0) this.tone(t, { f: 65, f2: 40, vol: 0.32, dec: 0.22, out: this.mus });
      if (bar % 8 === 6) this.noiseHit(t, { freq: 1200, q: 0.6, vol: 0.12, dec: 0.08, out: this.mus });
      if (bar === 0 || bar === 10) this.tone(t, { f: sa / 2, type: 'sawtooth', vol: 0.05, a: 0.01, dec: sd * 5, out: this.mus });
    }
    // Shehnai-ish melody: random walk on a Bhairavi-flavoured scale, sparse.
    const scale = [1, 16 / 15, 6 / 5, 4 / 3, 3 / 2, 8 / 5, 9 / 5, 2];
    if ((fight ? s % 2 === 0 : s % 4 === 0) && Math.random() < (fight ? 0.45 : 0.35)) {
      this.mel = Math.max(0, Math.min(7, (this.mel ?? 4) + Math.floor(Math.random() * 3) - 1));
      const f = sa * 2 * scale[this.mel];
      const c = this.ctx, o = c.createOscillator(), lfo = c.createOscillator(), lg = c.createGain(), fl = c.createBiquadFilter(), g = c.createGain();
      o.type = 'sawtooth'; o.frequency.value = f; lfo.frequency.value = 5.5; lg.gain.value = f * 0.012;
      lfo.connect(lg); lg.connect(o.frequency);
      fl.type = 'bandpass'; fl.frequency.value = f * 2.5; fl.Q.value = 1.4;
      const d = sd * (fight ? 2 : 3.5);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(fl); fl.connect(g); g.connect(this.mus); g.connect(this.verb);
      o.start(t); lfo.start(t); o.stop(t + d + 0.05); lfo.stop(t + d + 0.05);
    }
  }
}

const THEMES = {
  rann: {
    bpm: 126, sa: 110, drone: 'sawtooth', lead: 'shehnai', every: 2, density: 0.5, len: 2.2, horn: true,
    scale: [1, 16 / 15, 5 / 4, 4 / 3, 3 / 2, 8 / 5, 15 / 8, 2],
    perc: ['B..bB.r.B..bBrrr', 'B.rbB.r.B.rbB.T.', 'B..bB.r.B..bBrrr', 'BrrrBrrrB.B.Brrr'],
  },
  temple: {
    bpm: 92, sa: 146.83, drone: 'triangle', lead: 'flute', every: 4, density: 0.55, len: 4.5, bell: true,
    scale: [1, 9 / 8, 5 / 4, 45 / 32, 3 / 2, 5 / 3, 15 / 8, 2],
    perc: ['D.M.N.D.d.M.N...', 'D.M.N.D.d.M.NTN.'],
  },
  ghats: {
    bpm: 104, sa: 123.47, drone: 'sawtooth', lead: 'santoor', every: 2, density: 0.42, len: 1,
    scale: [1, 9 / 8, 4 / 3, 3 / 2, 16 / 9, 2, 9 / 4],
    perc: ['P..pP.p.P.ppP.p.', 'P..pP.p.PpppPTpT'],
  },
};
