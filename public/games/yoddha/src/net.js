import * as THREE from 'three';
import { ROSTER, ARENAS, byId } from './data.js';

// Multiplayer: Wi-Fi (Android app) and internet battles (any browser or the app).
//
// Internet: WebRTC data channel between the two players, set up through the public
// PeerJS signalling server. The host gets a short room code; the rival types it in.
// Override the signalling server with ?peerhost=&peerport=&peersecure=0&peerpath=,
// and add a TURN relay with ?turn=turn:host:port&turnuser=&turnpass= if needed.
//
// Wi-Fi transport: on Android the app exposes window.YoddhaNet (Java): a TCP socket between
// two phones on the same network plus UDP broadcast so phones find each other. For
// development on the web, ?lan=test uses a BroadcastChannel between two browser tabs.
//
// Netcode: deterministic lockstep with a small input delay. Both phones run the same
// fixed-step simulation; each frame needs both players' inputs, which are sent a few
// frames ahead so a LAN round trip never stalls the game. Every second both sides
// compare a checksum of the fight; if they ever disagree the host sends a full state
// snapshot that both apply on an agreed frame.

const PROTO = 2;
export const EMOJI = ['😀', '😂', '😎', '😡', '😱', '👍', '🔥', '🙏', '💪', '🤝'];
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ------------------------------------------------------------------ transports
class AndroidTransport {
  constructor() { this.api = window.YoddhaNet; this.kind = 'android'; }
  get available() { return !!this.api; }
  host() { return this.api.host(); }
  discover(on) { this.api.discover(!!on); }
  join(ip) { this.api.join(String(ip)); }
  send(obj) { this.api.send(JSON.stringify(obj)); }
  close() { this.api.close(); }
  localIp() { return this.api.localIp(); }
}

// Two tabs of the same browser talk over a BroadcastChannel (testing only).
class LoopTransport {
  constructor() {
    this.kind = 'loop'; this.id = Math.random().toString(36).slice(2, 8);
    this.ch = new BroadcastChannel('yoddha-lan'); this.peer = null; this.role = null;
    this.ch.onmessage = (e) => this.recv(e.data);
  }
  get available() { return true; }
  emit(type, data) { window.__net?.on(type, data); }
  recv(d) {
    if (d.to && d.to !== this.id) return;
    if (d.k === 'beacon' && this.scanning && !this.peer) this.emit('found', { ip: d.from, name: d.name });
    else if (d.k === 'join' && this.role === 'host' && !this.peer) { this.peer = d.from; this.ch.postMessage({ k: 'accept', from: this.id, to: d.from }); this.emit('connected', { ip: d.from }); }
    else if (d.k === 'accept' && this.role === 'client') { this.peer = d.from; this.emit('connected', { ip: d.from }); }
    else if (d.k === 'msg' && d.from === this.peer) this.emit('msg', d.m);
    else if (d.k === 'close' && d.from === this.peer) { this.peer = null; this.emit('closed', {}); }
  }
  host() {
    this.role = 'host';
    clearInterval(this.bt);
    this.bt = setInterval(() => { if (!this.peer) this.ch.postMessage({ k: 'beacon', from: this.id, name: window.__net?.name || 'Host' }); }, 500);
    return this.id;
  }
  discover(on) { this.scanning = on; }
  join(ip) { this.role = 'client'; this.ch.postMessage({ k: 'join', from: this.id, to: ip }); }
  send(obj) { if (this.peer) this.ch.postMessage({ k: 'msg', from: this.id, to: this.peer, m: JSON.stringify(obj) }); }
  close() { if (this.peer) this.ch.postMessage({ k: 'close', from: this.id, to: this.peer }); this.peer = null; this.role = null; clearInterval(this.bt); }
  localIp() { return this.id; }
}

// Internet: PeerJS (WebRTC). Loaded on demand.
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const ID_PREFIX = 'yoddha2-';
let peerLib = null;
function loadScript(src) {
  return new Promise((ok, fail) => { const e = document.createElement('script'); e.src = src; e.onload = ok; e.onerror = fail; document.head.appendChild(e); });
}
export function loadPeer() {
  if (window.Peer) return Promise.resolve(window.Peer);
  return (peerLib ||= loadScript('./vendor/peerjs/peerjs.min.js')
    .catch(() => loadScript('https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js'))
    .then(() => { if (!window.Peer) throw new Error('no Peer'); return window.Peer; })
    .catch((e) => { peerLib = null; throw e; }));
}
export function normCode(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').slice(0, 5); }
export function newCode() { let c = ''; for (let i = 0; i < 5; i++) c += CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0]; return c; }

class InternetTransport {
  constructor() { this.kind = 'internet'; this.peer = null; this.conn = null; this.gen = 0; }
  get available() { return typeof RTCPeerConnection !== 'undefined'; }
  emit(type, data) { window.__net?.on(type, data, this); }
  options() {
    const q = new URLSearchParams(location.search);
    const ice = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
    if (q.get('turn')) ice.push({ urls: q.get('turn'), username: q.get('turnuser') || '', credential: q.get('turnpass') || '' });
    const o = { debug: 0, config: { iceServers: ice } };
    if (q.get('peerhost')) {
      o.host = q.get('peerhost'); o.port = +(q.get('peerport') || 443); o.secure = q.get('peersecure') !== '0'; o.path = q.get('peerpath') || '/';
    }
    return o;
  }
  friendly(e) {
    const t = e?.type;
    if (t === 'peer-unavailable') return 'No room with that code. Check the code and try again.';
    if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed') return 'Could not reach the battle server. Check your internet connection.';
    if (t === 'browser-incompatible') return 'This browser does not support internet battles.';
    return 'Connection failed' + (t ? ` (${t})` : '') + '.';
  }
  async start(id) {
    const gen = ++this.gen;
    const Peer = await loadPeer().catch(() => null);
    if (gen !== this.gen) return null;
    if (!Peer) { this.emit('error', { message: 'Could not load the online module. Check your internet connection.' }); return null; }
    try { this.peer?.destroy(); } catch (e) {}
    const p = id ? new Peer(id, this.options()) : new Peer(this.options());
    this.peer = p;
    p.on('error', (e) => { if (gen === this.gen) this.onPeerError(e, gen); });
    p.on('disconnected', () => { if (gen === this.gen && !p.destroyed && this.role === 'host' && !this.conn) setTimeout(() => gen === this.gen && !p.destroyed && p.reconnect(), 1500); });
    return p;
  }
  onPeerError(e, gen) {
    if (e.type === 'unavailable-id' && this.role === 'host') { this.host(); return; } // code taken: pick another
    if (this.conn?.open && e.type !== 'peer-unavailable') return; // signalling hiccup after we're connected
    this.emit('error', { message: this.friendly(e) });
    this.shutdown();
  }
  bind(conn, gen) {
    this.conn = conn;
    let opened = false;
    const failT = setTimeout(() => { if (!opened && gen === this.gen) { this.emit('error', { message: 'Could not connect to your rival. One of your networks may block direct connections – try another Wi-Fi or mobile data.' }); this.shutdown(); } }, 20000);
    conn.on('open', () => { if (gen !== this.gen) return; opened = true; clearTimeout(failT); this.emit('connected', { ip: this.code }); });
    conn.on('data', (d) => { if (gen === this.gen) this.emit('msg', d); });
    conn.on('close', () => { clearTimeout(failT); if (gen === this.gen && opened) { this.conn = null; this.emit('closed', {}); } });
    conn.on('error', () => {});
  }
  async host() {
    this.role = 'host'; this.code = newCode();
    const p = await this.start(ID_PREFIX + this.code); if (!p) return;
    const gen = this.gen;
    p.on('open', () => { if (gen === this.gen) this.emit('hosting', { code: this.code }); });
    p.on('connection', (c) => {
      if (gen !== this.gen) return;
      if (this.conn) { c.on('open', () => c.close()); return; } // room is full
      this.bind(c, gen);
    });
  }
  async join(code) {
    this.role = 'client'; this.code = normCode(code);
    const p = await this.start(null); if (!p) return;
    const gen = this.gen;
    p.on('open', () => { if (gen === this.gen) this.bind(p.connect(ID_PREFIX + this.code, { reliable: true, serialization: 'raw' }), gen); });
  }
  discover() {}
  send(obj) { if (this.conn?.open) try { this.conn.send(JSON.stringify(obj)); } catch (e) { console.warn(e); } }
  shutdown() { this.gen++; const c = this.conn, p = this.peer; this.conn = this.peer = null; try { c?.close(); } catch (e) {} try { p?.destroy(); } catch (e) {} }
  close() { this.role = null; this.shutdown(); }
  localIp() { return this.code; }
}

// ------------------------------------------------------------------ helpers
export function makeRng(seed) {
  let s = seed >>> 0;
  const rng = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.get = () => s; rng.set = (v) => { s = v >>> 0; };
  return rng;
}

const BTNS = ['light', 'heavy', 'block', 'dodge', 'jump', 'special', 'ult'];
export function packInput(I) {
  let b = 0; BTNS.forEach((k, i) => { if (I[k]) b |= 1 << i; });
  return [Math.round(THREE.MathUtils.clamp(I.mx || 0, -1, 1) * 127), Math.round(THREE.MathUtils.clamp(I.mz || 0, -1, 1) * 127), b];
}
export function unpackInput(q, I) {
  I.mx = q[0] / 127; I.mz = q[1] / 127;
  BTNS.forEach((k, i) => { I[k] = !!(q[2] & (1 << i)); });
  return I;
}

// --- state snapshot (for resync) and checksum
const F_SKIP = new Set(['g', 'def', 'opts', 'model', 'poses', 'cur', 'tmp', 'moves', 'trail', 'clones', 'move', 'idx', 'accent', 'boss', 'maxHp', 'radius', 'time', 'gait', 'flash', 'comboShow', 'ultPose', 'marker', 'blob', 'pcol', 'flashC', 'vic', 'stepPh', 'ex', 'relFx']);
function ser(v, fighters) {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'object') return v;
  if (v.isVector3) return { v3: [v.x, v.y, v.z] };
  const fi = fighters.indexOf(v); if (fi >= 0) return { fref: fi };
  if (Array.isArray(v)) return undefined;
  const o = {};
  for (const k in v) { const x = v[k]; if (x === null || typeof x !== 'object') o[k] = x; else if (x.isVector3) o[k] = { v3: [x.x, x.y, x.z] }; }
  return { obj: o };
}
function deser(v, fighters, cur) {
  if (v === null || typeof v !== 'object') return v;
  if (v.v3) return cur && cur.isVector3 ? cur.set(...v.v3) : new THREE.Vector3(...v.v3);
  if ('fref' in v) return fighters[v.fref];
  if (v.obj) { const o = cur && typeof cur === 'object' && !cur.isVector3 ? cur : {}; for (const k in v.obj) { const x = v.obj[k]; o[k] = x && x.v3 ? new THREE.Vector3(...x.v3) : x; } return o; }
  return v;
}
export function snapshot(m) {
  const fs = m.fighters;
  const fighters = fs.map((f) => {
    const o = {};
    for (const k of Object.keys(f)) { if (F_SKIP.has(k)) continue; const s = ser(f[k], fs); if (s !== undefined) o[k] = s; }
    o.moveId = f.move ? f.moveId : null;
    return o;
  });
  const projectiles = m.projectiles.filter((p) => !p.dead).map((p) => {
    const o = { owner: p.owner.idx, spec: p.spec, pos: [p.pos.x, p.pos.y, p.pos.z], vel: [p.vel.x, p.vel.y, p.vel.z], prim: {} };
    for (const k of Object.keys(p)) { const x = p[k]; if (x === null || ['number', 'boolean', 'string'].includes(typeof x)) o.prim[k] = x; }
    return o;
  });
  return {
    fighters, projectiles, rng: m.rng.get(),
    match: { frame: m.frame, state: m.state, stateT: m.stateT, timer: m.timer, round: m.round, freeze: m.freeze, freezeOwner: m.freezeOwner ? m.freezeOwner.idx : -1 },
  };
}
export function applySnapshot(m, s) {
  const fs = m.fighters;
  s.fighters.forEach((o, i) => {
    const f = fs[i];
    for (const k in o) { if (k === 'moveId') continue; f[k] = deser(o[k], fs, f[k]); }
    f.move = o.moveId ? f.moves[o.moveId] : null; f.moveId = o.moveId;
  });
  m.projectiles.forEach((p) => p.kill(false)); m.projectiles.length = 0;
  for (const o of s.projectiles) {
    m.addProjectile(fs[o.owner], o.spec, new THREE.Vector3(...o.pos), new THREE.Vector3(...o.vel));
    const p = m.projectiles[m.projectiles.length - 1];
    if (p) Object.assign(p, o.prim);
  }
  Object.assign(m, { frame: s.match.frame, state: s.match.state, stateT: s.match.stateT, timer: s.match.timer, round: s.match.round, freeze: s.match.freeze });
  m.freezeOwner = s.match.freezeOwner >= 0 ? fs[s.match.freezeOwner] : null;
  m.rng.set(s.rng);
}
export function checksum(m) {
  let h = 2166136261 >>> 0;
  const mix = (n) => { h ^= (n | 0); h = Math.imul(h, 16777619) >>> 0; };
  const str = (t) => { for (let i = 0; i < t.length; i++) mix(t.charCodeAt(i)); };
  for (const f of m.fighters) {
    mix(Math.round(f.pos.x * 1000)); mix(Math.round(f.pos.y * 1000)); mix(Math.round(f.pos.z * 1000));
    mix(Math.round(f.hp * 100)); mix(Math.round(f.energy * 10)); mix(Math.round(f.ult * 10)); mix(Math.round(f.guard * 10));
    str(f.state); mix(f.mf || 0); mix(f.wins);
  }
  mix(m.projectiles.length); mix(m.timer); mix(m.round); mix(m.rng.get());
  return h;
}

// ------------------------------------------------------------------ session
export class Net {
  constructor(game) {
    this.g = game;
    const test = /[?&]lan=test/.test(location.search);
    this.lan = window.YoddhaNet ? new AndroidTransport() : test ? new LoopTransport() : null;
    this.inet = new InternetTransport();
    this.t = this.lan || this.inet;
    this.name = (game.save.settings.netName || (window.YoddhaNet?.deviceName?.() || 'Warrior')).slice(0, 16);
    this.state = 'idle'; // idle | hosting | joining | room | match
    this.role = null; this.found = new Map();
    this.pick = { id: game.save.settings.netPick || 'dhanurdhar', skin: 0 };
    this.rival = null; this.ready = false; this.rivalReady = false; this.arena = 'temple';
    this.delay = 3;
    window.__net = this;
  }
  get supported() { return !!this.lan; }
  get online() { return this.t === this.inet; }
  get active() { return this.state === 'match'; }

  // Events from the transport.
  on(type, data, src) {
    try {
      if ((src || this.lan) !== this.t && type !== 'found') return; // event from the transport we're not using
      if (type === 'found') { if (this.found.get(data.ip) !== data.name) { this.found.set(data.ip, data.name); this.renderList(); } }
      else if (type === 'connected') this.connected(data);
      else if (type === 'msg') { const arr = Array.isArray(data) ? data : [data]; for (const s of arr) this.msg(typeof s === 'string' ? JSON.parse(s) : s); }
      else if (type === 'closed') this.peerLost('Your rival left the battle.');
      else if (type === 'error') this.failed(data.message || 'Connection failed');
      else if (type === 'hosting') {
        if (data.code) { this.code = data.code; this.renderRoom(); this.status('Room ready! Send the code to your rival.'); }
        else this.status(`Waiting for a rival… Your address: ${data.ip}`);
      }
    } catch (e) { console.error(e); }
  }
  send(o) { this.t?.send(o); }

  // ---------- emoji chat (not part of the simulation)
  sendEmoji(i) {
    const now = performance.now();
    if (!this.rival || now - (this.lastEmo || 0) < 900 || !EMOJI[i]) return false;
    this.lastEmo = now;
    this.send({ t: 'emo', i });
    this.showEmoji(this.state === 'match' ? this.localIdx : null, i, true);
    return true;
  }
  showEmoji(idx, i, mine) {
    const e = EMOJI[i]; if (!e) return;
    if (this.state === 'match' && this.g.match) this.g.showEmoji(idx, e, mine ? 'YOU' : (this.rival?.name || 'RIVAL'));
    else this.g.toast(`${mine ? 'You' : this.rival?.name || 'Rival'}: ${e}`);
  }

  // ---------- lobby
  open() {
    this.g.show('online');
    this.t = this.lan || this.inet;
    $('#olNo').hidden = this.supported; $('#olLan').hidden = !this.supported; $('#olStart').hidden = false; $('#olRoom').hidden = true;
    $('#olName').value = this.name;
    $('#olCodeIn').value = '';
    if (!this.inet.available) { $('#olInet').hidden = true; }
    this.status(this.supported ? 'Play anyone over the internet with a room code, or a phone on your Wi-Fi.' : 'Create a room and send the code to a friend, or join theirs.');
    if (!this.supported) return;
    this.found.clear(); this.renderList();
    this.lan.discover(true);
    if (this.lan.kind === 'android') $('#olMyIp').textContent = 'This phone: ' + (this.lan.localIp() || 'no Wi-Fi');
  }
  use(t) { this.t = t; if (t !== this.lan) this.lan?.discover(false); }
  failed(text) {
    // A connection attempt failed: go back to the start of the lobby.
    if (this.state === 'match') return this.peerLost(text);
    this.t?.close(); this.state = 'idle'; this.role = null; this.rival = null; this.code = null;
    $('#olStart').hidden = false; $('#olRoom').hidden = true;
    this.status(text, true);
    if (this.supported) this.lan.discover(true);
  }
  copyCode() {
    if (!this.code) return;
    const done = () => this.g.toast('Room code copied');
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(this.code).then(done, () => this.g.toast('Code: ' + this.code));
    else this.g.toast('Code: ' + this.code);
  }
  shareCode() {
    if (!this.code || !navigator.share) return;
    const url = location.protocol.startsWith('http') && !location.host.includes('androidplatform') ? location.origin + location.pathname : 'https://yoddha.expo.app/';
    navigator.share({ title: 'YODDHA battle', text: `Fight me in YODDHA! Open Online battle → Join with code ${this.code}`, url }).catch(() => {});
  }
  hostOnline() {
    this.leave(true); this.use(this.inet);
    this.role = 'host'; this.state = 'hosting'; this.code = null;
    this.status('Creating a room…');
    this.inet.host();
    this.showRoom();
  }
  joinOnline(code) {
    code = normCode(code);
    if (code.length !== 5) { this.status('Room codes have 5 letters and numbers.', true); return; }
    this.leave(true); this.use(this.inet);
    this.role = 'client'; this.state = 'joining'; this.code = code;
    this.status(`Joining room ${code}…`);
    this.inet.join(code);
  }
  setName(v) { this.name = (v || 'Warrior').slice(0, 16); this.g.save.settings.netName = this.name; this.g.persist(); }
  hostGame() {
    this.leave(true); this.use(this.lan);
    this.role = 'host'; this.state = 'hosting';
    const ip = this.t.host();
    this.status(`Waiting for a rival to join… Your address: ${ip}`);
    this.showRoom();
  }
  joinGame(ip) {
    if (!ip) return;
    this.leave(true); this.use(this.lan);
    this.role = 'client'; this.state = 'joining';
    this.status('Connecting…');
    this.t.discover(false);
    this.t.join(ip);
  }
  connected() {
    this.state = 'room'; this.lan?.discover(false);
    this.rival = null; this.ready = false; this.rivalReady = false; this.rtts = [];
    this.send({ t: 'hello', v: PROTO, name: this.name, pick: this.pick });
    this.ping();
    clearInterval(this.pingT); this.pingT = setInterval(() => { if (this.state === 'room') this.ping(); else if (this.state === 'idle') clearInterval(this.pingT); }, 1500);
    this.showRoom();
    this.status('Connected! Choose your warrior and press Ready.');
    this.g.audio.play('uiBig');
  }
  ping() { this.send({ t: 'ping', at: performance.now() }); }
  get rtt() { return this.rtts?.length ? Math.max(...this.rtts) : null; }
  leave(silent) {
    if (this.t && this.state !== 'idle') { this.send({ t: 'leave' }); this.t.close(); }
    clearInterval(this.pingT); this.code = null;
    this.state = 'idle'; this.role = null; this.rival = null; this.ready = this.rivalReady = false;
    if (!silent) this.g.toMenu();
  }
  peerLost(text) {
    const wasMatch = this.state === 'match';
    this.state = 'idle'; this.t?.close(); this.rival = null; this.code = null; clearInterval(this.pingT);
    if (wasMatch || this.g.match?.cfg.online) { this.g.endMatchCleanup(); }
    this.g.toast(text);
    this.open();
  }
  status(t, err) { const s = $('#olStatus'); if (s) { s.textContent = t; s.style.color = err ? '#ff8a7a' : ''; } }
  renderList() {
    const el = $('#olList'); if (!el) return;
    if (!this.found.size) { el.innerHTML = '<p class="note">Looking for battles on this Wi-Fi…</p>'; return; }
    el.innerHTML = [...this.found].map(([ip, name]) => `<button class="btn olJoin" data-ip="${esc(ip)}">Join ${esc(name)}</button>`).join('');
    el.querySelectorAll('.olJoin').forEach((b) => (b.onclick = () => this.joinGame(b.dataset.ip)));
  }
  showRoom() {
    $('#olStart').hidden = true; $('#olRoom').hidden = false;
    const picks = $('#olPicks');
    picks.innerHTML = ROSTER.map((d) => `<button class="olPick" data-id="${d.id}" style="--c:#${d.colors.accent.toString(16).padStart(6, '0')}">${esc(d.name)}<small>${esc(d.archetype.split(' ')[0])}</small></button>`).join('');
    picks.querySelectorAll('.olPick').forEach((b) => (b.onclick = () => { if (this.ready) return; this.pick = { id: b.dataset.id, skin: 0 }; this.g.save.settings.netPick = b.dataset.id; this.g.persist(); this.send({ t: 'pick', pick: this.pick }); this.g.audio.play('ui'); this.renderRoom(); }));
    $('#olArena').innerHTML = ARENAS.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('');
    $('#olArena').value = this.arena;
    this.renderRoom();
  }
  renderRoom() {
    const host = this.role === 'host';
    const cb = $('#olCodeBox');
    cb.hidden = !(this.online && host && !this.rival);
    $('#olCode').textContent = this.code || '·····';
    $('#olCopy').disabled = !this.code;
    document.querySelectorAll('.olPick').forEach((b) => b.classList.toggle('on', b.dataset.id === this.pick.id));
    const def = byId(this.pick.id);
    $('#olSkin').textContent = 'Colours: ' + (def.skins[this.pick.skin]?.label || 'Classic');
    $('#olArena').disabled = !host || this.ready;
    $('#olRival').innerHTML = this.rival ? `<b>${esc(this.rival.name)}</b> picked <b>${esc(byId(this.rival.pick.id)?.name || '?')}</b> ${this.rivalReady ? '<span class="olOk">READY</span>' : '<span class="note">choosing…</span>'}${this.rtt != null ? ` <span class="note">· ping ${Math.round(this.rtt)} ms</span>` : ''}` : '<span class="note">No rival yet</span>';
    $('#olEmo').hidden = !this.rival;
    const rb = $('#olReady');
    rb.disabled = !this.rival; rb.textContent = this.ready ? 'Cancel ready' : 'Ready!';
    rb.classList.toggle('main', !this.ready);
  }
  cycleSkin() {
    if (this.ready) return;
    const def = byId(this.pick.id); const m = this.g.masteryOf ? this.g.masteryOf(def.id) : 99;
    const ok = def.skins.map((s, i) => i).filter((i) => !def.skins[i].unlock || def.skins[i].unlock <= m);
    this.pick.skin = ok[(ok.indexOf(this.pick.skin) + 1) % ok.length];
    this.send({ t: 'pick', pick: this.pick }); this.renderRoom();
  }
  toggleReady() {
    if (!this.rival) return;
    this.ready = !this.ready; this.send({ t: 'ready', on: this.ready, pick: this.pick });
    this.g.audio.play(this.ready ? 'uiBig' : 'ui');
    this.renderRoom(); this.maybeStart();
  }
  setArena(id) { this.arena = id; this.send({ t: 'arena', id }); }
  maybeStart() {
    if (this.role !== 'host' || !this.ready || !this.rivalReady || this.state !== 'room') return;
    const rtt = this.rtt || (this.online ? 120 : 30);
    // Inputs are sent this many frames ahead, enough to cover one-way latency plus jitter.
    const delay = Math.max(2, Math.min(this.online ? 12 : 8, Math.ceil(rtt / 2 / 16.7) + (this.online ? 3 : 2)));
    const s = this.g.save.settings;
    const cfg = { t: 'start', seed: (Math.random() * 2 ** 31) | 0, arena: this.arena, rounds: s.rounds || 2, time: s.time || 60, delay, picks: [this.pick, this.rival.pick], names: [this.name, this.rival.name] };
    this.send(cfg); this.begin(cfg);
  }

  // ---------- messages
  msg(o) {
    switch (o.t) {
      case 'hello':
        if (o.v !== PROTO) { this.status('Your rival has a different game version. Update both phones.', true); return; }
        this.rival = { name: o.name, pick: o.pick }; this.renderRoom();
        if (this.online) this.status('Connected! Choose your warrior and press Ready.');
        break;
      case 'ping': this.send({ t: 'pong', at: o.at }); break;
      case 'pong': (this.rtts ||= []).push(performance.now() - o.at); if (this.rtts.length > 5) this.rtts.shift(); if (this.state === 'room') this.renderRoom(); break;
      case 'pick': if (this.rival) { this.rival.pick = o.pick; this.renderRoom(); } break;
      case 'ready': if (this.rival) { this.rivalReady = o.on; if (o.pick) this.rival.pick = o.pick; this.renderRoom(); this.maybeStart(); } break;
      case 'arena': this.arena = o.id; if ($('#olArena')) $('#olArena').value = o.id; break;
      case 'start': if (this.role === 'client') this.begin(o); break;
      case 'i': this.inputs[this.remoteIdx].set(o.f, o.q); break;
      case 'ck': this.onChecksum(o); break;
      case 'rs': this.resyncAt = o.f; break;
      case 'snap': this.pendingSnap = o; break;
      case 'emo': {
        const now = performance.now();
        if (now - (this.lastRivalEmo || 0) < 500) break; // ignore floods
        this.lastRivalEmo = now;
        this.showEmoji(this.state === 'match' ? this.remoteIdx : null, o.i | 0, false);
        break;
      }
      case 'rematch': this.rivalRematch = true; this.maybeRematch(); break;
      case 'room': this.backToRoom(true); break;
      case 'leave': this.peerLost('Your rival left the battle.'); break;
    }
  }

  // ---------- match
  begin(cfg) {
    this.state = 'match'; this.ready = this.rivalReady = false; this.rivalRematch = this.wantRematch = false;
    this.localIdx = this.role === 'host' ? 0 : 1; this.remoteIdx = 1 - this.localIdx;
    this.delay = cfg.delay || 3;
    this.inputs = [new Map(), new Map()];
    for (let f = 1; f <= this.delay; f++) { this.inputs[0].set(f, [0, 0, 0]); this.inputs[1].set(f, [0, 0, 0]); }
    this.nextLocal = this.delay + 1;
    this.checks = new Map(); this.remoteChecks = new Map(); this.acc = 0; this.resyncAt = null; this.pendingSnap = null; this.stallT = 0; this.desyncs = 0;
    const [a, b] = cfg.picks;
    this.g.startMatch({
      mode: 'online', online: true, seed: cfg.seed, arena: cfg.arena, rounds: cfg.rounds, time: cfg.time, names: cfg.names,
      p1: { def: byId(a.id), skin: a.skin || 0, ctrl: { type: 'net', idx: 0 } },
      p2: { def: byId(b.id), skin: b.skin || 0, ctrl: { type: 'net', idx: 1 } },
    });
  }
  // Called by the game loop instead of stepping the match directly.
  pump(sdt) {
    const m = this.g.match; if (!m) return 0;
    this.acc = Math.min((this.acc || 0) + sdt, 6 / 60);
    let n = 0;
    while (this.acc >= 1 / 60 && n < 5) {
      const F = m.frame + 1;
      // Sample and send our own input for frame F + delay.
      while (this.nextLocal <= F + this.delay) {
        const q = packInput(this.g.sampleLocal(m.fighters[this.localIdx]));
        this.inputs[this.localIdx].set(this.nextLocal, q);
        this.send({ t: 'i', f: this.nextLocal, q });
        this.nextLocal++;
      }
      if (this.resyncAt != null && m.frame === this.resyncAt && this.role === 'client') {
        if (!this.pendingSnap) break; // wait for the host's snapshot
        applySnapshot(m, this.pendingSnap.s); this.pendingSnap = null; this.resyncAt = null;
      }
      if (!this.inputs[this.remoteIdx].has(F)) break; // waiting for rival's input
      m.step();
      this.inputs[0].delete(F - 240); this.inputs[1].delete(F - 240);
      this.afterStep(m);
      this.acc -= 1 / 60; n++;
    }
    if (n === 0 && this.acc >= 1 / 60) this.stallT += sdt; else this.stallT = 0;
    $('#netWait').classList.toggle('show', this.stallT > 0.6);
    if (this.stallT > 12) this.peerLost('Connection to your rival was lost.');
    return n;
  }
  afterStep(m) {
    const F = m.frame;
    if (this.resyncAt === F) {
      if (this.role === 'host') { this.send({ t: 'snap', f: F, s: snapshot(m) }); this.resyncAt = null; }
    }
    if (F % 60 === 0) {
      const h = checksum(m);
      if (this.role === 'client') this.send({ t: 'ck', f: F, h });
      else { this.checks.set(F, h); this.checkPending(); for (const k of this.checks.keys()) if (k < F - 600) this.checks.delete(k); }
    }
  }
  onChecksum(o) {
    if (this.role !== 'host') return;
    (this.remoteChecks ||= new Map()).set(o.f, o.h);
    this.checkPending();
  }
  checkPending() {
    if (!this.remoteChecks) return;
    for (const [f, h] of this.remoteChecks) {
      if (!this.checks.has(f)) continue;
      this.remoteChecks.delete(f);
      if (this.checks.get(f) !== h && this.resyncAt == null) {
        // Agree on a frame a little ahead and send the host's state at that frame.
        this.desyncs++;
        this.resyncAt = this.g.match.frame + this.delay + 20;
        this.send({ t: 'rs', f: this.resyncAt });
        console.warn('Desync at frame', f, '- resyncing at', this.resyncAt);
      }
    }
  }
  requestRematch() {
    this.wantRematch = true; this.send({ t: 'rematch' });
    this.maybeRematch();
  }
  maybeRematch() {
    if (this.wantRematch && this.rivalRematch) {
      this.state = 'room'; this.ready = true; this.rivalReady = true;
      if (this.role === 'host') this.maybeStart();
    } else if (this.wantRematch) $('#rStatus') && ($('#rStatus').textContent = 'Waiting for your rival…');
    else if (this.rivalRematch) $('#rStatus') && ($('#rStatus').textContent = 'Your rival wants a rematch!');
  }
  backToRoom(fromPeer) {
    if (!fromPeer) this.send({ t: 'room' });
    this.g.overlay('results', false);
    this.g.endMatchCleanup();
    this.state = 'room'; this.ready = this.rivalReady = false;
    this.g.show('online'); $('#olNo').hidden = true; $('#olStart').hidden = true; this.showRoom();
    this.status('Choose your warrior and press Ready.');
  }
}
