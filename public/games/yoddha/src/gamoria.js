// Gamoria platform bridge for YODDHA.
// When the game runs inside the Gamoria site (in an iframe), this:
//  - reports each finished match's score to the site (postMessage 'score'),
//  - for a platform challenge, opens an online room automatically
//    (?gm=host) and passes its code to the site, or joins the room the
//    challenger opened (?gm=join&code=XXXXX),
//  - fills in the player's Gamoria name for online battles,
//  - reports each Rann Bhoomi (battle royale) result: placing, defeats and a win,
//  - opens a fight against a Gamoria AI rival (?ai=quick|br&rival=Name&diff=hard):
//    a Quick fight at their difficulty, or Rann Bhoomi with them among the bots.
//    They are computer players, and a badge says so.
// Outside an iframe it does nothing, so the game also runs on its own.
import { BattleRoyale } from './br_ui.js';

const embedded = window.parent !== window;
const Q = new URLSearchParams(location.search);
const post = (type, data) => window.parent.postMessage({ gamoria: type, ...data }, location.origin);

function score(game, res) {
  const m = game.match; if (!m) return null;
  const cfg = m.cfg;
  const L = cfg.online ? game.net.localIdx : 0;
  const me = m.fighters[L], foe = m.fighters[1 - L];
  if (!me || !foe) return null;
  const won = res.winner === L;
  const mult = { easy: 0.8, normal: 1, hard: 1.3, legend: 1.6 }[cfg.diff] || 1;
  const pts = (won ? 1000 : 250) + me.stats.maxCombo * 25 + me.stats.parries * 60 + Math.round(foe.stats.damageTaken * 2) + (me.stats.perfect && won ? 500 : 0);
  return { score: Math.min(19000, Math.round(pts * (cfg.online ? 1.2 : mult))), won, mode: cfg.online ? 'online' : cfg.mode === 'story' ? 'story' : cfg.mode === 'practice' ? 'practice' : 'solo' };
}

// Rann Bhoomi: points for placing (every warrior outlasted), defeats and the win.
// A battle you left early is not scored; online rooms count a little more.
function brScore(br, r) {
  if (!r || r.left) return null;
  const online = br.mode && br.mode !== 'offline';
  const pts = 300 + (r.kills || 0) * 350 + Math.max(0, (r.total || 0) - (r.place || r.total || 0)) * 60 + (r.win ? 2500 : 0);
  return { score: Math.min(19000, Math.round(pts * (online ? 1.2 : 1))), won: !!r.win, mode: online ? 'online' : 'solo' };
}
function attachBR() {
  const showEnd = BattleRoyale.prototype.showEnd;
  BattleRoyale.prototype.showEnd = function (r) {
    const first = !this.ended; // the game shows the end screen once per battle
    const out = showEnd.call(this, r);
    try { if (first) { const s = brScore(this, r); if (s) post('score', s); } } catch (e) { console.warn('gamoria br score', e); }
    return out;
  };
}

// ---- Gamoria AI rivals (computer players, always labelled as AI)
const RIVAL = (Q.get('rival') || '').replace(/[<>&"']/g, '').trim().slice(0, 18);
const AI_MODE = Q.get('ai');
const DIFFS = ['easy', 'normal', 'hard', 'legend'];
function rivalBadge(text) {
  const el = document.createElement('div');
  el.textContent = text;
  el.style.cssText = 'position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:9999;pointer-events:none;padding:6px 14px;border-radius:99px;background:rgba(10,8,30,.78);color:#fff;font:700 13px system-ui,sans-serif;border:1px solid rgba(255,210,63,.6);transition:opacity .8s';
  document.body.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; }, 9000);
  setTimeout(() => el.remove(), 10000);
}
function openRival(game) {
  if (!RIVAL || (AI_MODE !== 'quick' && AI_MODE !== 'br')) return;
  // Name the computer opponent after the rival on the fight HUD (instead of "CPU").
  window.__gamoriaRival = RIVAL.toUpperCase();
  const wait = setInterval(() => {
    if (game.screen !== 'title') return;
    clearInterval(wait);
    game.audio.init?.();
    if (AI_MODE === 'br') {
      // The rival joins the bots, with a sharper skill.
      const roster = BattleRoyale.prototype.rosterBots;
      BattleRoyale.prototype.rosterBots = function (n, R) {
        const out = roster.call(this, n, R);
        if (out[0]) { out[0].name = `${RIVAL} (AI)`; out[0].skill = 0.85; }
        return out;
      };
      game.brc ||= new BattleRoyale(game);
      game.brc.open();
      rivalBadge(`🤖 ${RIVAL} (AI rival) is in this Rann Bhoomi. Set up the battle and outlast them!`);
    } else {
      game.openSelect({ mode: 'quick' });
      const d = DIFFS.indexOf(Q.get('diff') || 'normal');
      if (game.sel && d >= 0) { game.sel.diff = d; game.renderSelect?.(); }
      rivalBadge(`🤖 Quick fight vs ${RIVAL} (AI rival). Pick your warrior!`);
    }
  }, 100);
}

function attach(game) {
  // The game has its own full screen buttons (menu and pause), so the site
  // can leave out its close button that would sit over the fight timer.
  post('fs-managed', {});
  // Scores: local two-player versus on one screen has no single owner, and
  // practice/tutorial fights aren't scored.
  const showResults = game.showResults.bind(game);
  game.showResults = (res) => {
    try {
      const cfg = game.match?.cfg;
      if (cfg && cfg.mode !== 'versus' && cfg.mode !== 'practice' && cfg.mode !== 'tutorial') {
        const s = score(game, res);
        if (s) post('score', s);
      }
    } catch (e) { console.warn('gamoria score', e); }
    return showResults(res);
  };

  const net = game.net;
  const name = (Q.get('name') || '').slice(0, 16);
  if (name && net) { net.name = name; }

  // Pass the room code to the site so it can send it to the invited player.
  const on = net.on.bind(net);
  net.on = (type, data, src) => {
    const r = on(type, data, src);
    if (type === 'hosting' && data?.code && Q.get('gm') === 'host') post('room', { code: data.code });
    if (type === 'connected') post('progress', { text: 'connected', score: 0 });
    return r;
  };

  openRival(game);
  const gm = Q.get('gm');
  if (gm === 'host' || gm === 'join') {
    const go = () => {
      game.audio.init?.();
      game.net.open();
      if (gm === 'host') game.net.hostOnline();
      else game.net.joinOnline(Q.get('code') || '');
    };
    // Wait until boot has finished and the title screen is up.
    const wait = setInterval(() => { if (game.screen === 'title') { clearInterval(wait); go(); } }, 100);
  }
}

if (embedded) {
  attachBR();
  const wait = setInterval(() => { if (window.__yoddha?.net) { clearInterval(wait); attach(window.__yoddha); } }, 50);
}
