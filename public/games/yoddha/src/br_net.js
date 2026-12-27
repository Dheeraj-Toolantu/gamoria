// Online battle royale rooms (up to 8 people, CPU warriors fill the rest) over WebRTC data
// channels set up through PeerJS. Star topology: the host is the match authority. It rolls loot,
// resolves every hit and runs bots and the barrier; players' devices move their own warrior,
// send intents (attacks, pickups, interactions) and draw the host's snapshots.
import { loadPeer, newCode, normCode } from './net.js';
import { ITEM } from './br_rules.js';

const PREFIX = 'yoddha2-br-';
const MAX_PEERS = 7;
const CHUNK = 48000;
const VIS_EVENTS = new Set(['hit', 'block', 'parry', 'guardBreak', 'dodged', 'atk', 'shoot', 'impact', 'quake', 'relic', 'bolt', 'flame', 'tide', 'healStart', 'sfx', 'jump', 'land', 'pick', 'msg', 'swap', 'zone', 'tunnel', 'forged', 'lore', 'tradeMenu', 'kill', 'win', 'lootAdd', 'lootDel', 'throw', 'ride', 'crash', 'wallBlock']);
const LOCAL_EVENTS = new Set(['atk', 'healStart', 'jump', 'sfx', 'swap', 'land', 'special', 'astra']);
const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;

function iceOptions() {
  const q = new URLSearchParams(location.search);
  const ice = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
  if (q.get('turn')) ice.push({ urls: q.get('turn'), username: q.get('turnuser') || '', credential: q.get('turnpass') || '' });
  const o = { debug: 0, config: { iceServers: ice } };
  if (q.get('peerhost')) { o.host = q.get('peerhost'); o.port = +(q.get('peerport') || 443); o.secure = q.get('peersecure') !== '0'; o.path = q.get('peerpath') || '/'; }
  return o;
}

export class BRNet {
  constructor(hooks) { this.h = hooks; this.conns = new Map(); this.role = null; this.peer = null; this.chunks = new Map(); this.nextId = 1; this.lobby = []; }
  get isHost() { return this.role === 'host'; }
  async open() {
    const Peer = await loadPeer().catch(() => null);
    if (!Peer) throw new Error('Could not load the online module. Check your internet connection.');
    return Peer;
  }
  async host(me) {
    const Peer = await this.open(); this.role = 'host'; this.me = { id: 'h', ...me };
    this.lobby = [this.me];
    return new Promise((ok, fail) => {
      const tryCode = () => {
        this.code = newCode(); const p = this.peer = new Peer(PREFIX + this.code, iceOptions());
        p.on('open', () => ok(this.code));
        p.on('error', (e) => { if (e.type === 'unavailable-id') { p.destroy(); tryCode(); } else if (!this.code || !this.conns.size) fail(new Error(e.type === 'network' || e.type === 'server-error' ? 'Could not reach the battle server.' : 'Connection failed (' + e.type + ')')); });
        p.on('connection', (c) => {
          if (this.conns.size >= MAX_PEERS || this.started) { c.on('open', () => { c.send(JSON.stringify({ k: 'full' })); setTimeout(() => c.close(), 300); }); return; }
          c.on('open', () => { c.pid = 'c' + this.nextId++; this.conns.set(c.pid, c); });
          c.on('data', (d) => this.recv(c, d));
          c.on('close', () => { this.conns.delete(c.pid); this.lobby = this.lobby.filter((q) => q.id !== c.pid); this.h.left?.(c.pid); this.sendLobby(); });
          c.on('error', () => {});
        });
      };
      tryCode();
    });
  }
  async join(code, me) {
    const Peer = await this.open(); this.role = 'client'; this.code = normCode(code); this.me = me;
    return new Promise((ok, fail) => {
      const p = this.peer = new Peer(iceOptions());
      const to = setTimeout(() => fail(new Error('Could not connect to that room. Check the code, or try another network.')), 20000);
      p.on('error', (e) => { clearTimeout(to); fail(new Error(e.type === 'peer-unavailable' ? 'No room with that code.' : 'Connection failed (' + e.type + ')')); });
      p.on('open', () => {
        const c = p.connect(PREFIX + this.code, { reliable: true, serialization: 'raw' });
        c.on('open', () => { clearTimeout(to); this.hostConn = c; this.send(c, { k: 'hello', ...me }); ok(); });
        c.on('data', (d) => this.recv(c, d));
        c.on('close', () => this.h.closed?.());
        c.on('error', () => {});
      });
    });
  }
  close() { this.started = false; try { for (const c of this.conns.values()) c.close(); this.hostConn?.close(); this.peer?.destroy(); } catch (e) {} this.conns.clear(); this.peer = null; this.role = null; }

  send(c, obj) { if (c?.open) try { c.send(JSON.stringify(obj)); } catch (e) {} }
  broadcast(obj) { const s = JSON.stringify(obj); for (const c of this.conns.values()) if (c.open) try { c.send(s); } catch (e) {} }
  sendBig(c, k, obj) { // split large payloads (map features, loot) into chunks
    const s = JSON.stringify(obj), n = Math.ceil(s.length / CHUNK), id = Math.random().toString(36).slice(2, 8);
    const targets = c ? [c] : [...this.conns.values()];
    for (let i = 0; i < n; i++) { const m = JSON.stringify({ k: 'chunk', id, kind: k, i, n, d: s.slice(i * CHUNK, (i + 1) * CHUNK) }); for (const t of targets) if (t.open) try { t.send(m); } catch (e) {} }
  }
  toHost(obj) { this.send(this.hostConn, obj); }
  recv(c, raw) {
    let m; try { m = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return; }
    if (m.k === 'chunk') {
      let b = this.chunks.get(m.id); if (!b) this.chunks.set(m.id, (b = { parts: [], got: 0 }));
      if (!b.parts[m.i]) { b.parts[m.i] = m.d; b.got++; }
      if (b.got === m.n) { this.chunks.delete(m.id); let o; try { o = JSON.parse(b.parts.join('')); } catch (e) { return; } this.recv(c, { k: m.kind, ...o }); }
      return;
    }
    if (this.isHost) {
      if (m.k === 'hello') { this.lobby = this.lobby.filter((q) => q.id !== c.pid); this.lobby.push({ id: c.pid, name: String(m.name || 'Warrior').slice(0, 16), defId: m.defId, skin: m.skin | 0 }); this.send(c, { k: 'welcome', id: c.pid }); this.sendLobby(); }
      else this.h.fromClient?.(c.pid, m);
    } else {
      if (m.k === 'welcome') this.myId = m.id;
      else if (m.k === 'lobby') { this.lobby = m.players; this.h.lobby?.(m.players); }
      else if (m.k === 'full') this.h.error?.('That room is full or the battle already started.');
      else this.h.fromHost?.(m);
    }
  }
  sendLobby() { this.broadcast({ k: 'lobby', players: this.lobby }); this.h.lobby?.(this.lobby); }
}

// ------------------------------------------------------------------ snapshots
// Public state of every warrior, the barrier, projectiles, the kill feed and recent events.
// With up to 100 warriors, those near a player go out every time and the far ones take turns (each about
// twice a second); events far from every player are left out unless they matter to everyone.
const FAR = 170, TURNS = 6;
const ALWAYS = new Set(['kill', 'win', 'zone', 'lootAdd', 'lootDel']);
export function packSnapshot(sim, events) {
  const turn = sim.snapN = (sim.snapN || 0) + 1, people = sim.players.filter((p) => p.kind === 'human');
  const nearAny = (x, z) => people.some((h) => Math.abs(h.x - x) < FAR && Math.abs(h.z - z) < FAR), hot = new Set();
  const list = sim.players.filter((p, i) => {
    const near = p.kind === 'human' || (p.alive && nearAny(p.x, p.z)); if (near) hot.add(p.id);
    const died = !p.alive && !p.deathSent; if (died) p.deathSent = true;
    return near || died || turn === 1 || (turn + i) % TURNS === 0;
  });
  events = events.filter((e) => ALWAYS.has(e.type) || (e.type === 'msg' ? people.some((h) => h.id === e.pid) : e.pid ? hot.has(e.pid) || people.some((h) => h.id === e.by) : e.x === undefined || nearAny(e.x, e.z)));
  const P = list.map((p) => [p.id, r1(p.x), r2(p.y), r1(p.z), r2(p.yaw), r1(p.vx), r1(p.vz), Math.ceil(p.hp), Math.round(p.st), p.state, p.alive ? 1 : 0,
    p.act ? [p.act.type, r2(p.act.t), r2(p.act.wind || 0), r2(p.act.dur), p.act.heavy ? 1 : 0, p.act.fam || p.act.el || p.act.kind || '', p.act.pose || ''] : 0,
    p.blocking ? 1 : 0, r2(p.stun), p.swim ? 1 : 0, p.glide ? 1 : 0, p.kills, p.place, p.cur, p.weapons.map((w) => w?.id || 0), p.shield?.id || 0, p.maxHp, p.channel ? [p.channel.type, r2(p.channel.t), p.channel.dur] : 0, r2(p.downT || 0)]);
  const pr = sim.proj.map((q) => [q.id, q.type, r1(q.x), r2(q.y), r1(q.z), r1(q.vx), r1(q.vy), r1(q.vz), q.el || 0]);
  // vehicles that are ridden or moved in the last few seconds (the rest stay where the map put them)
  const vh = (sim.vehicles || []).filter((v) => v.rider != null || sim.t - v.moveT < 4).map((v) => [v.id, r1(v.x), r1(v.z), r2(v.yaw), v.rider ?? 0, r1(v.speed)]);
  const Zn = sim.zone;
  return { k: 's', vh, t: r2(sim.t), ph: sim.phase, ft: r2(sim.flight.t), z: [r1(Zn.x), r1(Zn.z), r1(Zn.r), Zn.stage, Zn.phase, r1(Zn.t), Zn.dps], P, pr, ev: events.filter((e) => VIS_EVENTS.has(e.type)), feed: sim.feed, over: sim.over ? 1 : 0 };
}
export function applySnapshot(sim, s, localId, onEvent) {
  sim.t = s.t; sim.phase = s.ph; sim.flight.t = s.ft;
  const Zn = sim.zone; [Zn.x, Zn.z, Zn.r, Zn.stage, Zn.phase, Zn.t, Zn.dps] = s.z;
  Zn.to = sim.map.zones[Zn.stage + 1] || sim.map.zones[Zn.stage];
  for (const a of s.P) {
    const p = sim.players.find((q) => q.id === a[0]); if (!p) continue;
    const local = p.id === localId;
    if (!local) {
      p.tx = a[1]; p.ty = a[2]; p.tz = a[3]; p.yaw = a[4]; p.vx = a[5]; p.vz = a[6]; p.state = a[9];
      if (Math.hypot(p.x - a[1], p.z - a[3]) > 20 || !p.seenSnap) { p.x = a[1]; p.y = a[2]; p.z = a[3]; p.seenSnap = true; }
      const A = a[11]; p.act = A ? { type: A[0], t: A[1], wind: A[2], dur: A[3], heavy: !!A[4], fam: A[5], el: A[5], kind: A[5], pose: A[6] || undefined } : null;
      p.downT = a[23] || 0;
      p.blocking = !!a[12]; p.stun = a[13]; p.swim = !!a[14]; p.glide = !!a[15]; p.cur = a[18];
      p.weapons = a[19].map((id) => (id ? { id } : null)); p.shield = a[20] ? { id: a[20] } : null;
      p.channel = a[22] ? { type: a[22][0], t: a[22][1], dur: a[22][2] } : null;
    } else { p.stun = Math.max(p.stun, a[13]); if (!p.channel && a[22]) p.channel = { type: a[22][0], t: a[22][1], dur: a[22][2] }; }
    p.hp = a[7]; p.st = local ? Math.min(p.st, a[8] + 5) : a[8]; p.alive = !!a[10]; p.kills = a[16]; p.place = a[17]; p.maxHp = a[21];
    if (!p.alive) p.state = 'dead';
  }
  sim.proj = s.pr.map((q) => ({ id: q[0], type: q[1], x: q[2], y: q[3], z: q[4], vx: q[5], vy: q[6], vz: q[7], el: q[8] || null }));
  // vehicles: positions from the host, except the one this device is riding (it steers that itself)
  const listed = new Set(), me = sim.players.find((q) => q.id === localId);
  for (const [id, x, z, yaw, rider, speed] of s.vh || []) {
    const v = sim.vehicles?.[id]; if (!v) continue; listed.add(id);
    const riderId = rider || null;
    if (me && riderId === localId) { if (me.ride == null && (me.unrideT || 0) < sim.t && me.alive) { me.ride = id; v.rider = localId; v.x = x; v.z = z; v.yaw = yaw; v.speed = 0; me.x = x; me.z = z; } continue; }
    if (me && me.ride === id && riderId !== localId) { me.ride = null; } // the host says you are off
    for (const q of sim.players) if (q.id !== localId && (q.ride === id) && q.id !== riderId) q.ride = null;
    v.rider = riderId; v.x = x; v.z = z; v.yaw = yaw; v.speed = speed;
    const r = riderId && sim.players.find((q) => q.id === riderId); if (r) r.ride = id;
  }
  for (const v of sim.vehicles || []) if (!listed.has(v.id) && v.rider != null && v.rider !== localId) { const r = sim.players.find((q) => q.id === v.rider); if (r) r.ride = null; v.rider = null; }
  sim.feed = s.feed || [];
  sim.over = !!s.over;
  for (const e of s.ev) {
    if (e.type === 'lootAdd') sim.loot.set(e.l.lid, e.l);
    else if (e.type === 'lootDel') sim.loot.delete(e.lid);
    if (e.pid === localId && LOCAL_EVENTS.has(e.type)) continue; // already shown locally
    onEvent(e);
  }
}
// Smooth remote warriors between snapshots.
export function interpolate(sim, localId, dt) {
  const k = 1 - Math.exp(-12 * dt);
  for (const p of sim.players) {
    if (p.id === localId || p.tx === undefined) continue;
    p.tx += p.vx * dt; p.tz += p.vz * dt;
    p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; p.z += (p.tz - p.z) * k;
    if (p.act) p.act.t += dt;
  }
}
// Private inventory of one player (only sent to that player).
export function packInventory(p) {
  return { k: 'me', w: p.weapons, cur: p.cur, sh: p.shield, re: p.relic, rc: p.relicCd, ar: p.armour, a: p.arrows, ae: p.arrowsEl, herb: p.herb, vial: p.vial, tonic: p.tonic, wards: p.wards, mudra: p.mudra, ore: p.ore, cloth: p.cloth, frag: p.frag, perks: p.perks, reveal: p.reveal, maxSt: p.maxSt, hp: p.hp, buffs: p.buffs, astra: Math.floor(p.astra), spCd: Math.round(p.spCd * 10) / 10 };
}
export function applyInventory(p, m) {
  const keep = p.cur;
  p.weapons = m.w; p.cur = m.cur ?? keep; p.shield = m.sh; p.relic = m.re; p.relicCd = m.rc; p.armour = m.ar; p.arrows = m.a; p.arrowsEl = m.ae;
  p.herb = m.herb; p.vial = m.vial; p.tonic = m.tonic; p.wards = m.wards; p.mudra = m.mudra; p.ore = m.ore; p.cloth = m.cloth; p.frag = m.frag; p.perks = m.perks; p.reveal = m.reveal; p.maxSt = m.maxSt; p.buffs = m.buffs; p.astra = m.astra ?? p.astra; if (m.spCd != null && Math.abs(m.spCd - p.spCd) > 0.6) p.spCd = m.spCd;
}
export function packLoot(sim) { return { list: [...sim.loot.values()].map((l) => [l.lid, l.item.id, l.item.qty || 1, r1(l.x), r1(l.z), r2(l.y), l.item.dur ?? -1, l.item.charges ?? -1]) }; }
export function applyLoot(sim, m) {
  sim.loot.clear();
  for (const a of m.list) { const item = { id: a[1], qty: a[2] }; if (a[6] >= 0) item.dur = a[6]; if (a[7] >= 0) item.charges = a[7]; if (ITEM[a[1]]) sim.loot.set(a[0], { lid: a[0], item, x: a[3], z: a[4], y: a[5] }); }
}
