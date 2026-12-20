// GLASSBREAKER – an arcade brick-breaker made of glass. Canvas 2D, no assets:
// all art and sound are generated in code.
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const cv = $('#c'), ctx = cv.getContext('2d');
  const Q = new URLSearchParams(location.search);
  const embedded = window.parent !== window;
  const VERSUS = Q.get('mode') === 'versus';
  const SEED = (+Q.get('seed') || Math.floor(Math.random() * 2 ** 31)) >>> 0;
  const OPP = (Q.get('opp') || 'Rival').slice(0, 24);
  const VS_TIME = 90;
  const post = (msg) => { if (embedded) window.parent.postMessage({ gamoria: msg.type, ...msg }, location.origin); };

  // ------------------------------------------------------------ helpers
  function rngFrom(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };

  // ------------------------------------------------------------ audio
  const AU = {
    ctx: null, muted: store.get('gb_muted', false), noise: null,
    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      this.ctx = new C();
      this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.5; this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 0.5, b = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = b;
    },
    setMuted(m) { this.muted = m; store.set('gb_muted', m); if (this.master) this.master.gain.value = m ? 0 : 0.5; },
    tone(f, dur, type = 'sine', vol = 0.2, slide = 0, delay = 0) {
      if (!this.ctx || this.muted) return;
      const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
    },
    hiss(dur, vol, hp = 3000) {
      if (!this.ctx || this.muted) return;
      const t = this.ctx.currentTime, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      s.buffer = this.noise; f.type = 'highpass'; f.frequency.value = hp;
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + dur);
    },
    shatter(big) { this.hiss(big ? 0.45 : 0.28, big ? 0.5 : 0.32); for (let i = 0; i < (big ? 6 : 4); i++) this.tone(rnd(2200, 5200), rnd(0.08, 0.3), 'sine', 0.06, 1, i * 0.018); },
    crack() { this.tone(rnd(1800, 2600), 0.09, 'triangle', 0.12); this.hiss(0.06, 0.12, 5000); },
    steel() { this.tone(420, 0.16, 'square', 0.06, 0.8); this.tone(840, 0.1, 'sine', 0.05); },
    paddle() { this.tone(190, 0.12, 'triangle', 0.25, 0.6); },
    wall() { this.tone(620, 0.04, 'sine', 0.06); },
    power() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.14, 'square', 0.06, 1, i * 0.06)); },
    lose() { this.tone(330, 0.5, 'sawtooth', 0.1, 0.25); },
    clear() { [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.14, 1, i * 0.08)); },
    beep(hi) { this.tone(hi ? 1046 : 660, 0.18, 'square', 0.08); },
  };

  // ------------------------------------------------------------ layout
  let W = 960, H = 640, portrait = false, scale = 1, ox = 0, oy = 0, dpr = 1, bgCanvas = null;
  const TOP = 64; // HUD height in field units
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = innerWidth, ch = innerHeight;
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    const wantPortrait = ch / cw > 1.1;
    if (wantPortrait !== portrait || !bgCanvas) {
      portrait = wantPortrait; W = portrait ? 640 : 960; H = portrait ? 1000 : 640;
      if (G.bricks.length) relayout();
    }
    scale = Math.min(cw / W, ch / H); ox = (cw - W * scale) / 2; oy = (ch - H * scale) / 2;
    buildBackground(cw, ch);
  }
  const COLS = 10, GAP = 6, SIDE = 22;
  const brickW = () => (W - SIDE * 2 - GAP * (COLS - 1)) / COLS;
  const brickH = () => (portrait ? 34 : 24);
  const brickTop = () => TOP + (portrait ? 70 : 34);
  const paddleY = () => H - (portrait ? 90 : 46);
  function relayout() {
    const bw = brickW(), bh = brickH(), top = brickTop();
    for (const b of G.bricks) { b.x = SIDE + b.c * (bw + GAP); b.y = top + b.r * (bh + GAP); b.w = bw; b.h = bh; }
    G.paddle.y = paddleY(); G.paddle.x = clamp(G.paddle.x, 0, W);
    for (const ball of G.balls) { ball.x = clamp(ball.x, ball.r, W - ball.r); ball.y = Math.min(ball.y, G.paddle.y - 20); }
  }

  function buildBackground(cw, ch) {
    bgCanvas = document.createElement('canvas'); bgCanvas.width = cv.width; bgCanvas.height = cv.height;
    const b = bgCanvas.getContext('2d'); b.scale(dpr, dpr);
    const g = b.createLinearGradient(0, 0, 0, ch); g.addColorStop(0, '#0b0824'); g.addColorStop(0.6, '#140a30'); g.addColorStop(1, '#22093a');
    b.fillStyle = g; b.fillRect(0, 0, cw, ch);
    const r = rngFrom(7);
    for (let i = 0; i < 160; i++) { b.fillStyle = `rgba(200,220,255,${r() * 0.6})`; const s = r() * 1.6 + 0.3; b.fillRect(r() * cw, r() * ch * 0.75, s, s); }
    // horizon glow + perspective grid
    const hy = ch * 0.72;
    const hg = b.createRadialGradient(cw / 2, hy, 0, cw / 2, hy, cw * 0.6); hg.addColorStop(0, 'rgba(255,61,127,0.35)'); hg.addColorStop(1, 'rgba(255,61,127,0)');
    b.fillStyle = hg; b.fillRect(0, 0, cw, ch);
    b.strokeStyle = 'rgba(122,60,255,0.35)'; b.lineWidth = 1;
    for (let i = 0; i < 14; i++) { const k = i / 14, y = hy + (ch - hy) * k * k; b.beginPath(); b.moveTo(0, y); b.lineTo(cw, y); b.stroke(); }
    for (let i = -16; i <= 16; i++) { b.beginPath(); b.moveTo(cw / 2 + i * 12, hy); b.lineTo(cw / 2 + i * cw * 0.12, ch); b.stroke(); }
  }

  // ------------------------------------------------------------ game state
  const G = {
    state: 'title', score: 0, lives: 3, level: 1, chain: 0, mult: 1, best: store.get('gb_best', 0),
    bricks: [], balls: [], drops: [], shards: [], floaters: [], trail: [],
    paddle: { x: 480, y: 600, w: 130, h: 16, target: null },
    fx: { wide: 0, fire: 0, slow: 0 }, shake: 0, timeLeft: VS_TIME, banner: null, levelRng: null,
    opp: { score: 0, done: false, left: false }, finalSent: false, progressT: 0, stats: { broken: 0, bestMult: 1, levels: 0 },
  };
  const BRICK = {
    clear: { hp: 1, pts: 50 }, tint: { hp: 2, pts: 80 }, rein: { hp: 3, pts: 120 }, gold: { hp: 1, pts: 300 }, steel: { hp: Infinity, pts: 0 },
  };
  const DROPS = {
    multi: { c: '#4fd8ff', t: 'M' }, wide: { c: '#2fe37b', t: 'W' }, fire: { c: '#ff8a1f', t: 'F' }, slow: { c: '#b98bff', t: 'S' }, life: { c: '#ff3d7f', t: '♥' },
  };

  const PATTERNS = [
    (c, r) => true,
    (c, r, R) => Math.abs(c - 4.5) <= r * 0.75 + 0.5,
    (c, r) => (c + r) % 2 === 0,
    (c, r, R) => { const cy = (R - 1) / 2; return Math.abs(c - 4.5) / 5 + Math.abs(r - cy) / (cy + 1) <= 1.05; },
    (c, r) => c % 3 !== 2,
    (c, r, R) => r === 0 || r === R - 1 || c === 0 || c === 9 || (r % 2 === 0 && c > 1 && c < 8),
    (c, r) => [0b0011001100, 0b0111111110, 0b1101111011, 0b1111111111, 0b1011111101, 0b1010000101, 0b0001001000][r % 7] & (1 << c),
    (c, r) => r % 2 === 0 || c === 0 || c === 9 || c === 4 || c === 5,
  ];
  function genLevel(n) {
    const rng = rngFrom(SEED ^ Math.imul(n, 2654435761));
    G.levelRng = rng;
    const rows = Math.min(4 + Math.floor((n + 1) / 2), 9);
    const pat = n <= PATTERNS.length ? PATTERNS[n - 1] : PATTERNS[Math.floor(rng() * PATTERNS.length)];
    const pTint = Math.min(0.08 + n * 0.06, 0.45), pRein = clamp((n - 2) * 0.05, 0, 0.3), pSteel = n >= 3 ? 0.06 : 0;
    const hueBase = (n * 47) % 360;
    const bricks = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < 5; c++) {
      if (!pat(c, r, rows)) continue;
      const x = rng();
      let type = x < 0.04 ? 'gold' : x < 0.04 + pRein ? 'rein' : x < 0.04 + pRein + pTint ? 'tint' : 'clear';
      if (pSteel && r > 0 && r < rows - 1 && rng() < pSteel) type = 'steel';
      const hue = (hueBase + r * 18 + rng() * 10) % 360;
      for (const cc of [c, 9 - c]) {
        const t = BRICK[type];
        bricks.push({ c: cc, r, type, hp: t.hp, max: t.hp, hue, cracks: [], flash: 0, x: 0, y: 0, w: 0, h: 0 });
      }
    }
    if (!bricks.some((b) => b.type !== 'steel')) bricks.forEach((b) => { b.type = 'clear'; b.hp = b.max = 1; });
    G.bricks = bricks; relayout();
  }

  const speed = () => Math.min(500 + (G.level - 1) * 26, 820) * (portrait ? 1.08 : 1) * (G.fx.slow > 0 ? 0.68 : 1);
  function newBall(stuck = true) {
    const p = G.paddle;
    return { x: p.x, y: p.y - 11, vx: 0, vy: 0, r: 9, stuck, off: rnd(-0.25, 0.25) * p.w };
  }
  function launch(ball) {
    if (!ball.stuck) return;
    ball.stuck = false;
    const a = clamp(ball.off / (G.paddle.w / 2), -1, 1) * 0.6 || rnd(-0.3, 0.3);
    const s = speed(); ball.vx = Math.sin(a) * s; ball.vy = -Math.cos(a) * s;
  }

  function startGame() {
    AU.init();
    Object.assign(G, { score: 0, lives: 3, level: 1, chain: 0, mult: 1, drops: [], shards: [], floaters: [], trail: [], shake: 0, timeLeft: VS_TIME, finalSent: false, banner: null });
    G.stats = { broken: 0, bestMult: 1, levels: 0 };
    G.fx = { wide: 0, fire: 0, slow: 0 };
    G.paddle.x = W / 2; G.paddle.target = null;
    genLevel(1);
    G.balls = [newBall()];
    hideUI();
    if (VERSUS) countdown(); else { G.state = 'play'; G.banner = { text: 'LEVEL 1', t: 1.6 }; }
    $('#pauseBtn').hidden = false;
  }
  function countdown() {
    G.state = 'countdown'; showUI('countdown');
    $('#vsLine').textContent = `90-second race vs ${OPP} · same glass, highest score wins`;
    let n = 3; $('#countN').textContent = n; AU.beep();
    const iv = setInterval(() => {
      n--;
      if (n > 0) { $('#countN').textContent = n; AU.beep(); return; }
      clearInterval(iv); AU.beep(true); hideUI(); G.state = 'play'; launch(G.balls[0]);
    }, 900);
  }

  // ------------------------------------------------------------ effects
  function addCracks(b, ix, iy) {
    const n = 3 + Math.floor(Math.random() * 3);
    const lx = clamp(ix - b.x, 2, b.w - 2), ly = clamp(iy - b.y, 2, b.h - 2);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, len = rnd(b.h * 0.6, b.w * 0.45);
      const mx = lx + Math.cos(a) * len * 0.5 + rnd(-4, 4), my = ly + Math.sin(a) * len * 0.5 + rnd(-3, 3);
      b.cracks.push([lx, ly, mx, my, lx + Math.cos(a) * len, ly + Math.sin(a) * len]);
    }
  }
  function shatter(b, vx, vy) {
    const col = colorOf(b);
    const n = b.type === 'gold' ? 22 : 14;
    for (let i = 0; i < n; i++) {
      const s = rnd(4, b.h * 0.8);
      G.shards.push({
        x: b.x + rnd(0, b.w), y: b.y + rnd(0, b.h), vx: vx * rnd(0.05, 0.25) + rnd(-160, 160), vy: vy * rnd(0.05, 0.25) + rnd(-200, 60),
        rot: rnd(0, 6.28), vr: rnd(-12, 12), s, life: rnd(0.6, 1.3), max: 1.3, col,
        pts: [[rnd(-1, 0), rnd(-1, 0)], [rnd(0.4, 1), rnd(-0.6, 0.2)], [rnd(-0.4, 0.5), rnd(0.4, 1)]],
      });
    }
    G.shake = Math.min(G.shake + (b.type === 'gold' ? 6 : 2.5), 10);
  }
  function floater(x, y, text, color = '#fff', size = 18) { G.floaters.push({ x, y, text, color, size, life: 1 }); }
  const colorOf = (b) => b.type === 'gold' ? [45, 100, 60] : b.type === 'steel' ? [220, 10, 70] : [b.hue, b.type === 'clear' ? 85 : 95, b.type === 'rein' ? 55 : b.type === 'tint' ? 58 : 70];

  function hitBrick(b, ball, ix, iy) {
    if (b.type === 'steel') { AU.steel(); b.flash = 1; return; }
    b.hp -= ball.fire ? b.hp : 1; b.flash = 1;
    if (b.hp > 0) { addCracks(b, ix, iy); AU.crack(); G.score += 10 * G.mult; return; }
    G.chain++; G.mult = Math.min(5, 1 + Math.floor(G.chain / 3)); G.stats.bestMult = Math.max(G.stats.bestMult, G.mult);
    const pts = BRICK[b.type].pts * G.mult;
    G.score += pts; G.stats.broken++;
    floater(b.x + b.w / 2, b.y + b.h / 2, `+${pts}`, G.mult > 1 ? '#ffd23f' : '#ffffff', G.mult > 1 ? 20 : 16);
    shatter(b, ball.vx, ball.vy); AU.shatter(b.type !== 'clear');
    G.bricks.splice(G.bricks.indexOf(b), 1);
    if (b.type === 'gold' || Math.random() < 0.11) {
      const keys = ['multi', 'multi', 'wide', 'wide', 'fire', 'slow', 'slow', 'life'];
      let k = keys[Math.floor(Math.random() * keys.length)];
      if (k === 'life' && (VERSUS || G.lives >= 5)) k = 'multi';
      G.drops.push({ x: b.x + b.w / 2, y: b.y + b.h / 2, k, vy: 150 });
    }
    if (!G.bricks.some((x) => x.type !== 'steel')) levelClear();
  }
  function applyDrop(k) {
    AU.power();
    const p = G.paddle;
    if (k === 'multi') { const src = G.balls.find((b) => !b.stuck) || G.balls[0]; if (!src) return; for (const a of [-0.5, 0.5]) { if (G.balls.length >= 12) break; const s = speed(); const ang = Math.atan2(src.vx, -src.vy) + a; G.balls.push({ x: src.x, y: src.y, r: src.r, vx: Math.sin(ang) * s, vy: -Math.abs(Math.cos(ang) * s), stuck: false }); } floater(p.x, p.y - 30, 'MULTI-BALL', DROPS.multi.c); }
    if (k === 'wide') { G.fx.wide = 15; floater(p.x, p.y - 30, 'WIDE PADDLE', DROPS.wide.c); }
    if (k === 'fire') { G.fx.fire = 8; floater(p.x, p.y - 30, 'FIREBALL!', DROPS.fire.c); }
    if (k === 'slow') { G.fx.slow = 10; for (const b of G.balls) { const s = Math.hypot(b.vx, b.vy); if (s) { b.vx *= 0.68; b.vy *= 0.68; } } floater(p.x, p.y - 30, 'SLOW-MO', DROPS.slow.c); }
    if (k === 'life') { G.lives++; floater(p.x, p.y - 30, '+1 LIFE', DROPS.life.c); }
    G.score += 25;
  }
  function levelClear() {
    const bonus = 500 * G.level + (VERSUS ? 0 : 250 * G.lives);
    G.score += bonus; G.stats.levels++;
    AU.clear();
    G.banner = { text: `LEVEL ${G.level} CLEAR`, sub: `+${fmt(bonus)} bonus`, t: 2 };
    G.level++;
    genLevel(G.level);
    G.balls = [newBall()]; G.drops = []; G.chain = 0; G.mult = 1;
    setTimeout(() => { if (G.state === 'play' && G.balls[0]?.stuck && VERSUS) launch(G.balls[0]); }, 900);
  }
  function loseBall() {
    AU.lose(); G.shake = 10; G.chain = 0; G.mult = 1; G.fx = { wide: 0, fire: 0, slow: 0 };
    if (VERSUS) {
      const pen = Math.min(G.score, 300); G.score -= pen;
      floater(G.paddle.x, G.paddle.y - 40, pen ? `-${pen}` : 'MISS', '#ff5a5a', 22);
      G.balls = [newBall()];
      setTimeout(() => { if (G.state === 'play' && G.balls[0]?.stuck) launch(G.balls[0]); }, 700);
      return;
    }
    G.lives--;
    if (G.lives <= 0) return gameOver();
    floater(W / 2, H / 2, `${G.lives} ${G.lives === 1 ? 'LIFE' : 'LIVES'} LEFT`, '#ff5a5a', 28);
    G.balls = [newBall()];
  }

  // ------------------------------------------------------------ end of game
  function gameOver() {
    G.state = 'over'; $('#pauseBtn').hidden = true;
    const pb = G.score > G.best; if (pb) { G.best = G.score; store.set('gb_best', G.best); }
    $('#overScore').textContent = fmt(G.score);
    $('#overStats').innerHTML = `<div><b>${G.level}</b><span>Level</span></div><div><b>${fmt(G.stats.broken)}</b><span>Panes</span></div><div><b>×${G.stats.bestMult}</b><span>Top combo</span></div><div><b>${fmt(G.best)}</b><span>Best</span></div>`;
    if (VERSUS) {
      $('#againBtn').hidden = true; $('#overMenu').hidden = true;
      post({ type: 'progress', score: G.score, done: true });
      versusResult();
      setTimeout(() => finishVersus(true), 20000);
    } else {
      $('#overTitle').textContent = pb ? 'New best!' : 'Game over';
      $('#overNote').textContent = embedded ? 'Your score has been sent to the Gamoria leaderboard.' : '';
      post({ type: 'score', score: G.score, mode: 'solo' });
    }
    showUI('over');
  }
  function versusResult() {
    if (G.state !== 'over') return;
    if (G.opp.left) return finishVersus(true);
    if (!G.opp.done) { $('#overTitle').textContent = 'Time!'; $('#overNote').textContent = `Waiting for ${OPP} to finish… (${OPP}: ${fmt(G.opp.score)})`; return; }
    finishVersus(false);
  }
  function finishVersus(timeout) {
    if (G.finalSent || G.state !== 'over') return;
    G.finalSent = true;
    const won = G.opp.left || G.score > G.opp.score;
    const tie = !G.opp.left && G.score === G.opp.score;
    $('#overTitle').textContent = tie ? "It's a tie!" : won ? 'You win! 🏆' : `${OPP} wins`;
    $('#overNote').textContent = G.opp.left ? `${OPP} left the match.` : timeout && !G.opp.done ? `${OPP} did not finish in time.` : `You ${fmt(G.score)} · ${OPP} ${fmt(G.opp.score)}`;
    if (won && !tie) AU.clear();
    post({ type: 'score', score: G.score, mode: 'versus', won: tie ? undefined : won });
    $('#overMenu').hidden = false; $('#overMenu').textContent = 'Practice solo';
  }

  // ------------------------------------------------------------ input
  let keys = {};
  addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'Space' || e.code === 'ArrowUp') { e.preventDefault(); if (G.state === 'play') G.balls.forEach(launch); else if (G.state === 'title') startGame(); }
    if ((e.code === 'KeyP' || e.code === 'Escape') && (G.state === 'play' || G.state === 'pause')) togglePause();
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'KeyA' || e.code === 'KeyD') G.paddle.target = null;
  });
  addEventListener('keyup', (e) => { keys[e.code] = false; });
  const toField = (e) => (e.clientX - ox) / scale;
  cv.addEventListener('pointermove', (e) => { G.paddle.target = toField(e); });
  cv.addEventListener('pointerdown', (e) => { AU.init(); G.paddle.target = toField(e); if (G.state === 'play') G.balls.forEach(launch); });
  addEventListener('blur', () => { keys = {}; if (G.state === 'play' && !VERSUS) togglePause(true); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && G.state === 'play' && !VERSUS) togglePause(true); });
  function togglePause(force) {
    if (VERSUS) return; // the race clock never stops
    if (G.state === 'play' || force === true) { if (G.state !== 'play') return; G.state = 'pause'; showUI('pause'); }
    else if (G.state === 'pause') { G.state = 'play'; hideUI(); last = performance.now(); }
  }

  // ------------------------------------------------------------ ui
  function showUI(id) { document.querySelectorAll('.ui').forEach((u) => u.classList.toggle('show', u.id === id)); cv.style.cursor = 'default'; }
  function hideUI() { document.querySelectorAll('.ui').forEach((u) => u.classList.remove('show')); cv.style.cursor = 'none'; }
  function toTitle() {
    G.state = 'title'; $('#pauseBtn').hidden = true;
    $('#bestLine').textContent = G.best ? `Your best: ${fmt(G.best)}` : 'Steer the paddle, keep the ball alive, break every pane.';
    showUI('title');
    G.bricks = []; genLevel(1 + Math.floor(Math.random() * 4)); G.balls = []; G.drops = [];
  }
  $('#playBtn').onclick = startGame;
  $('#helpBtn').onclick = () => showUI('help');
  $('#helpBack').onclick = () => showUI(G.state === 'pause' ? 'pause' : 'title');
  $('#resumeBtn').onclick = () => togglePause();
  $('#quitBtn').onclick = toTitle;
  $('#againBtn').onclick = startGame;
  $('#overMenu').onclick = () => { if (VERSUS) location.href = location.pathname + '?embed=1'; else toTitle(); };
  $('#pauseBtn').onclick = () => togglePause();
  $('#pauseBtn').hidden = true;
  const muteBtn = $('#muteBtn');
  const syncMute = () => { muteBtn.textContent = AU.muted ? '🔇' : '🔊'; };
  muteBtn.onclick = () => { AU.init(); AU.setMuted(!AU.muted); syncMute(); }; syncMute();
  if (VERSUS) $('#pauseBtn').style.display = 'none';

  addEventListener('message', (e) => {
    if (e.source !== window.parent || e.origin !== location.origin) return;
    const d = e.data; if (!d || !d.gamoria) return;
    if (d.gamoria === 'opponent') { G.opp.score = +d.score || 0; G.opp.done = !!d.done; if (G.opp.done) versusResult(); }
    if (d.gamoria === 'opponent-left') { G.opp.left = true; versusResult(); }
  });

  // ------------------------------------------------------------ simulation
  function update(dt) {
    const p = G.paddle;
    for (const k of ['wide', 'fire', 'slow']) G.fx[k] = Math.max(0, G.fx[k] - dt);
    const targetW = (portrait ? 120 : 130) * (G.fx.wide > 0 ? 1.6 : 1);
    p.w += (targetW - p.w) * Math.min(1, dt * 10);
    const kdir = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0);
    if (kdir) p.x += kdir * 980 * dt;
    else if (p.target != null) p.x += (p.target - p.x) * Math.min(1, dt * 22);
    p.x = clamp(p.x, p.w / 2, W - p.w / 2);

    if (VERSUS && G.state === 'play') {
      G.timeLeft -= dt;
      G.progressT -= dt; if (G.progressT <= 0) { G.progressT = 0.5; post({ type: 'progress', score: G.score }); }
      if (G.timeLeft <= 0) { G.timeLeft = 0; gameOver(); return; }
    }

    const sub = 4, h = dt / sub, lvl = G.level;
    for (let s = 0; s < sub && G.level === lvl; s++) {
      for (let i = G.balls.length - 1; i >= 0; i--) {
        const b = G.balls[i];
        b.fire = G.fx.fire > 0;
        if (b.stuck) { b.x = p.x + b.off; b.y = p.y - b.r - 2; continue; }
        b.x += b.vx * h; b.y += b.vy * h;
        if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx); AU.wall(); }
        if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx); AU.wall(); }
        if (b.y < TOP + b.r) { b.y = TOP + b.r; b.vy = Math.abs(b.vy); AU.wall(); }
        if (b.y > H + 30) { G.balls.splice(i, 1); continue; }
        // paddle
        if (b.vy > 0 && b.y + b.r >= p.y && b.y - b.r <= p.y + p.h && b.x >= p.x - p.w / 2 - b.r && b.x <= p.x + p.w / 2 + b.r) {
          const off = clamp((b.x - p.x) / (p.w / 2), -1, 1), a = off * 1.05, sp = speed();
          b.vx = Math.sin(a) * sp; b.vy = -Math.cos(a) * sp; b.y = p.y - b.r;
          G.chain = 0; G.mult = 1; AU.paddle();
        }
        // bricks
        for (const br of G.bricks) {
          const nx = clamp(b.x, br.x, br.x + br.w), ny = clamp(b.y, br.y, br.y + br.h);
          const dx = b.x - nx, dy = b.y - ny;
          if (dx * dx + dy * dy > b.r * b.r) continue;
          const through = b.fire && br.type !== 'steel';
          if (!through) {
            const ovX = b.r - Math.abs(dx), ovY = b.r - Math.abs(dy);
            if (dx === 0 && dy === 0) { b.vy = -b.vy; b.y += b.vy > 0 ? b.r : -b.r; }
            else if (Math.abs(dx) > Math.abs(dy)) { b.vx = Math.sign(dx) * Math.abs(b.vx); b.x += Math.sign(dx) * ovX; }
            else { b.vy = Math.sign(dy) * Math.abs(b.vy); b.y += Math.sign(dy) * ovY; }
          }
          hitBrick(br, b, nx, ny);
          break;
        }
        if (G.level !== lvl) break; // level cleared: the ball list was replaced
        // never let the ball travel almost flat
        const sp = Math.hypot(b.vx, b.vy) || speed();
        if (Math.abs(b.vy) < sp * 0.28) { b.vy = Math.sign(b.vy || -1) * sp * 0.28; b.vx = Math.sign(b.vx) * Math.sqrt(sp * sp - b.vy * b.vy); }
      }
      if (G.state !== 'play') return;
    }
    if (!G.balls.length) loseBall();

    for (let i = G.drops.length - 1; i >= 0; i--) {
      const d = G.drops[i]; d.y += d.vy * dt; d.vy += 60 * dt;
      if (d.y > p.y - 10 && d.y < p.y + p.h + 10 && Math.abs(d.x - p.x) < p.w / 2 + 14) { G.drops.splice(i, 1); applyDrop(d.k); }
      else if (d.y > H + 20) G.drops.splice(i, 1);
    }
    // trail
    for (const b of G.balls) if (!b.stuck) G.trail.push({ x: b.x, y: b.y, life: 1, fire: b.fire });
    if (G.trail.length > 120) G.trail.splice(0, G.trail.length - 120);
  }
  function updateFx(dt) {
    for (let i = G.shards.length - 1; i >= 0; i--) { const s = G.shards[i]; s.vy += 900 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.rot += s.vr * dt; s.life -= dt; if (s.life <= 0 || s.y > H + 40) G.shards.splice(i, 1); }
    for (let i = G.floaters.length - 1; i >= 0; i--) { const f = G.floaters[i]; f.y -= 50 * dt; f.life -= dt * 0.9; if (f.life <= 0) G.floaters.splice(i, 1); }
    for (let i = G.trail.length - 1; i >= 0; i--) { G.trail[i].life -= dt * 5; if (G.trail[i].life <= 0) G.trail.splice(i, 1); }
    for (const b of G.bricks) b.flash = Math.max(0, b.flash - dt * 4);
    G.shake = Math.max(0, G.shake - dt * 30);
    if (G.banner) { G.banner.t -= dt; if (G.banner.t <= 0) G.banner = null; }
  }

  // ------------------------------------------------------------ rendering
  function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function drawBrick(b) {
    const [hh, ss, ll] = colorOf(b);
    const { x, y, w, h } = b;
    if (b.type === 'steel') {
      const g = ctx.createLinearGradient(x, y, x, y + h); g.addColorStop(0, '#c9d2e3'); g.addColorStop(0.5, '#6b7488'); g.addColorStop(1, '#3a4152');
      ctx.fillStyle = g; rr(x, y, w, h, 4); ctx.fill();
      ctx.strokeStyle = b.flash ? '#fff' : 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = 'rgba(20,24,34,0.8)'; for (const px of [x + 6, x + w - 6]) { ctx.beginPath(); ctx.arc(px, y + h / 2, 2.2, 0, 6.28); ctx.fill(); }
      return;
    }
    const alpha = b.type === 'clear' ? 0.28 : b.type === 'tint' ? 0.5 : 0.62;
    const g = ctx.createLinearGradient(x, y, x + w * 0.6, y + h);
    g.addColorStop(0, `hsla(${hh},${ss}%,${Math.min(92, ll + 18)}%,${alpha + 0.2})`);
    g.addColorStop(1, `hsla(${hh},${ss}%,${ll - 12}%,${alpha})`);
    ctx.fillStyle = g; rr(x, y, w, h, 3); ctx.fill();
    if (b.type === 'gold') { ctx.fillStyle = `rgba(255,255,255,${0.25 + 0.25 * Math.sin(perfNow * 6 + b.c)})`; ctx.fill(); }
    ctx.strokeStyle = b.flash ? '#ffffff' : `hsla(${hh},100%,85%,0.9)`; ctx.lineWidth = b.flash ? 2.5 : 1.4; ctx.stroke();
    // reinforced wire mesh
    if (b.type === 'rein') {
      ctx.save(); rr(x, y, w, h, 3); ctx.clip(); ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1;
      for (let k = -h; k < w; k += 9) { ctx.beginPath(); ctx.moveTo(x + k, y); ctx.lineTo(x + k + h, y + h); ctx.moveTo(x + k + h, y); ctx.lineTo(x + k, y + h); ctx.stroke(); }
      ctx.restore();
    }
    // highlight streak
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.moveTo(x + w * 0.12, y + 2); ctx.lineTo(x + w * 0.24, y + 2); ctx.lineTo(x + w * 0.16, y + h - 2); ctx.lineTo(x + w * 0.04, y + h - 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x + 3, y + 2, w - 6, 2);
    if (b.cracks.length) {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1;
      ctx.beginPath(); for (const c of b.cracks) { ctx.moveTo(x + c[0], y + c[1]); ctx.lineTo(x + clamp(c[2], 0, w), y + clamp(c[3], 0, h)); ctx.lineTo(x + clamp(c[4], 0, w), y + clamp(c[5], 0, h)); } ctx.stroke();
    }
  }
  function drawPaddle() {
    const p = G.paddle, x = p.x - p.w / 2;
    ctx.save();
    ctx.shadowColor = G.fx.wide ? '#2fe37b' : '#4fd8ff'; ctx.shadowBlur = 18;
    const g = ctx.createLinearGradient(x, 0, x + p.w, 0); g.addColorStop(0, '#4fd8ff'); g.addColorStop(0.5, '#7a3cff'); g.addColorStop(1, '#ff3d7f');
    ctx.fillStyle = g; rr(x, p.y, p.w, p.h, p.h / 2); ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; rr(x + 8, p.y + 3, p.w - 16, 3, 1.5); ctx.fill();
  }
  function drawBall(b) {
    ctx.save();
    ctx.shadowColor = b.fire ? '#ff8a1f' : '#bfefff'; ctx.shadowBlur = b.fire ? 24 : 14;
    const g = ctx.createRadialGradient(b.x - 3, b.y - 3, 1, b.x, b.y, b.r);
    if (b.fire) { g.addColorStop(0, '#fff6c2'); g.addColorStop(0.5, '#ffb03f'); g.addColorStop(1, '#ff3d1f'); }
    else { g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#cfd8ea'); g.addColorStop(1, '#6a7790'); }
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.28); ctx.fill();
    ctx.restore();
  }
  function drawHUD() {
    ctx.fillStyle = 'rgba(6,5,18,0.55)'; ctx.fillRect(0, 0, W, TOP - 8);
    ctx.strokeStyle = 'rgba(79,216,255,0.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, TOP - 8); ctx.lineTo(W, TOP - 8); ctx.stroke();
    ctx.textBaseline = 'middle';
    ctx.font = '600 12px "Exo 2", sans-serif'; ctx.fillStyle = '#9fb3d9'; ctx.textAlign = 'left';
    ctx.fillText(VERSUS ? 'YOU' : 'SCORE', 18, 16);
    ctx.font = '900 24px Orbitron, sans-serif'; ctx.fillStyle = '#fff'; ctx.fillText(fmt(G.score), 18, 38);
    if (G.mult > 1) { const sw = ctx.measureText(fmt(G.score)).width; ctx.font = '900 16px Orbitron, sans-serif'; ctx.fillStyle = '#ffd23f'; ctx.fillText(`×${G.mult}`, 28 + sw, 39); }
    ctx.textAlign = 'center';
    if (VERSUS) {
      const t = Math.ceil(G.timeLeft);
      ctx.font = '600 12px "Exo 2", sans-serif'; ctx.fillStyle = '#9fb3d9'; ctx.fillText(`LEVEL ${G.level}`, W / 2, 16);
      ctx.font = '900 26px Orbitron, sans-serif'; ctx.fillStyle = t <= 10 ? '#ff5a5a' : '#fff'; ctx.fillText(`${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, W / 2, 39);
      ctx.textAlign = 'right';
      ctx.font = '600 12px "Exo 2", sans-serif'; ctx.fillStyle = '#ff8fb3'; ctx.fillText(OPP.toUpperCase() + (G.opp.left ? ' (LEFT)' : ''), W - 18, 16);
      ctx.font = '900 24px Orbitron, sans-serif'; ctx.fillStyle = G.opp.score > G.score ? '#ff3d7f' : '#fff'; ctx.fillText(fmt(G.opp.score), W - 18, 38);
    } else {
      ctx.font = '600 12px "Exo 2", sans-serif'; ctx.fillStyle = '#9fb3d9'; ctx.fillText('LEVEL', W / 2, 16);
      ctx.font = '900 24px Orbitron, sans-serif'; ctx.fillStyle = '#fff'; ctx.fillText(G.level, W / 2, 38);
      ctx.textAlign = 'right'; ctx.font = '20px sans-serif'; ctx.fillStyle = '#ff3d7f';
      ctx.fillText('♥'.repeat(Math.max(0, Math.min(G.lives, 6))), W - (portrait ? 18 : 120), 36);
    }
    // active effect bars
    let ex = 18; const ey = TOP + 4;
    for (const k of ['wide', 'fire', 'slow']) {
      if (G.fx[k] <= 0) continue;
      const max = { wide: 15, fire: 8, slow: 10 }[k];
      ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(ex, ey, 70, 5);
      ctx.fillStyle = DROPS[k].c; ctx.fillRect(ex, ey, 70 * G.fx[k] / max, 5);
      ex += 80;
    }
  }
  let perfNow = 0;
  function render() {
    const cw = cv.width / dpr, ch = cv.height / dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(bgCanvas, 0, 0);
    const sx = G.shake ? rnd(-G.shake, G.shake) : 0, sy = G.shake ? rnd(-G.shake, G.shake) : 0;
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (ox + sx * scale), dpr * (oy + sy * scale));
    // field frame
    ctx.fillStyle = 'rgba(8,6,24,0.45)'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(122,60,255,0.45)'; ctx.lineWidth = 2; ctx.strokeRect(0, 0, W, H);

    for (const b of G.bricks) drawBrick(b);
    // trail
    for (const t of G.trail) { ctx.fillStyle = t.fire ? `rgba(255,140,40,${t.life * 0.35})` : `rgba(180,230,255,${t.life * 0.22})`; ctx.beginPath(); ctx.arc(t.x, t.y, 7 * t.life, 0, 6.28); ctx.fill(); }
    // shards
    for (const s of G.shards) {
      const a = Math.max(0, s.life / s.max);
      ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.rot); ctx.scale(s.s, s.s);
      ctx.fillStyle = `hsla(${s.col[0]},${s.col[1]}%,${Math.min(95, s.col[2] + 15)}%,${a * 0.75})`;
      ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = 1 / s.s;
      ctx.beginPath(); ctx.moveTo(s.pts[0][0], s.pts[0][1]); ctx.lineTo(s.pts[1][0], s.pts[1][1]); ctx.lineTo(s.pts[2][0], s.pts[2][1]); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    // drops
    for (const d of G.drops) {
      const def = DROPS[d.k];
      ctx.save(); ctx.shadowColor = def.c; ctx.shadowBlur = 14; ctx.fillStyle = def.c; rr(d.x - 16, d.y - 10, 32, 20, 10); ctx.fill(); ctx.restore();
      ctx.fillStyle = '#071018'; ctx.font = '900 13px Orbitron, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(def.t, d.x, d.y + 1);
    }
    if (G.state !== 'title') { drawPaddle(); for (const b of G.balls) drawBall(b); }
    // floaters
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const f of G.floaters) { ctx.globalAlpha = Math.min(1, f.life * 1.5); ctx.font = `900 ${f.size}px Orbitron, sans-serif`; ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y); }
    ctx.globalAlpha = 1;
    if (G.banner) {
      const a = Math.min(1, G.banner.t * 2);
      ctx.globalAlpha = a; ctx.font = `900 ${portrait ? 40 : 46}px Orbitron, sans-serif`; ctx.fillStyle = '#fff'; ctx.shadowColor = '#4fd8ff'; ctx.shadowBlur = 24;
      ctx.fillText(G.banner.text, W / 2, H * 0.55); ctx.shadowBlur = 0;
      if (G.banner.sub) { ctx.font = '700 20px "Exo 2", sans-serif'; ctx.fillStyle = '#ffd23f'; ctx.fillText(G.banner.sub, W / 2, H * 0.55 + 42); }
      ctx.globalAlpha = 1;
    }
    if (G.state === 'play' && G.balls.some((b) => b.stuck) && !VERSUS) {
      ctx.font = '700 16px "Exo 2", sans-serif'; ctx.fillStyle = `rgba(255,255,255,${0.55 + 0.35 * Math.sin(perfNow * 5)})`;
      ctx.fillText(matchMedia('(pointer: coarse)').matches ? 'Tap to launch' : 'Click or press Space to launch', W / 2, G.paddle.y - 60);
    }
    if (G.state !== 'title') drawHUD();
  }

  // ------------------------------------------------------------ loop
  let last = performance.now();
  function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000); last = t; perfNow = t / 1000;
    if (G.state === 'play') update(dt);
    if (G.state !== 'pause') updateFx(dt);
    render();
    requestAnimationFrame(frame);
  }

  addEventListener('resize', resize);
  resize();
  if (VERSUS) { genLevel(1); startGame(); } else toTitle();
  post({ type: 'ready' });
  requestAnimationFrame(frame);
})();
