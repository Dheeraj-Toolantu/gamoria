// Battle royale simulation: the drop from the vimana, movement and collision, weapon families,
// blocking/parrying/dodging, elemental relics, loot and inventory, place objectives, CPU warriors,
// and the shrinking Maya barrier.
//
// Authority: only the match authority (this device offline, or the host online) rolls loot,
// resolves damage, runs bots and the zone. Other players' devices run their own movement for
// responsiveness, send intents (attacks, pickups, interactions) and apply the host's snapshots.
import { makeRng } from './net.js';
import { Z, RD } from './br_mapgen.js';
import { HomeIndex, navThrough } from './br_house.js';
import { VEHICLES, MAX_RIDE_SPEED } from './br_vehicles.js';
import { FAMILIES, ELEMENTS, TIER, ITEM, LOOT_TABLES, LOOT_RULES, TRADES, weaponStats, BOTS, CHAINS, COMBO_MULT, SIGNATURES, ASTRA_MAX, PLAYER_GUARD } from './br_rules.js';

const TAU = Math.PI * 2;
const wrap = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// Thrown weapons: speed (m/s), gravity, reach, damage multiplier of the weapon's own blow.
const THROWN = { bhala: { speed: 30, grav: 9, range: 34, mult: 1.9, wind: 0.28, down: false }, gada: { speed: 19, grav: 16, range: 16, mult: 1.6, wind: 0.36, down: true } };
export const BODY_R = 0.6; // body radius between warriors
export const RUN = 6.8, SWIM = 3.0, PLANE_Y = 170, PLANE_SPEED = 42;
// The angle that makes something launched at `sp` fall on a point `d` away and `dy` higher (the low
// arc). Out of reach: the angle that flies furthest.
export function lobPitch(d, dy, sp, g) {
  d = Math.max(0.5, d); if (!(g > 0)) return Math.atan2(dy, d);
  const v2 = sp * sp; let a = 0;
  for (let i = 0; i < 3; i++) { // the simulation moves in 1/30 s steps, which drop a touch more than a true curve
    const y = dy + g / 60 * d / (sp * Math.cos(a)), disc = v2 * v2 - g * (g * d * d + 2 * y * v2);
    if (disc < 0) return 0.75; a = Math.atan((v2 - Math.sqrt(disc)) / (g * d));
  }
  return a;
}
const ZONE_PLAN = [ // wait, shrink seconds, damage per second outside
  [70, 40, 1.5], [50, 35, 2.5], [45, 30, 4], [40, 25, 6], [30, 20, 9], [25, 15, 14],
];

export class BRSim {
  constructor(map, cfg, hooks = {}) {
    this.map = map; this.cfg = cfg; this.hooks = hooks; this.authority = cfg.authority !== false;
    this.R = makeRng((cfg.seed ^ 0x2468ace) >>> 0);
    this.t = 0; this.phase = 'plane'; this.events = []; this.feed = [];
    this.players = []; this.loot = new Map(); this.lootId = 1; this.proj = []; this.projId = 1; this.marks = [];
    this.uniques = new Set(); this.objState = {}; this.lootVersion = LOOT_TABLES.version;
    this.buildColliders();
    this.planFlight();
    this.zone = { stage: 0, phase: 'wait', t: 0, x: map.zones[0].x, z: map.zones[0].z, r: map.zones[0].r, from: map.zones[0], to: map.zones[1], dps: 0 };
    for (const p of cfg.players) this.addPlayer(p);
    if (this.authority) this.spawnLoot();
    this.spawnBoss(); // every device knows the guardian; only the authority runs it
  }
  ev(type, d) { const e = { type, ...d }; this.events.push(e); this.hooks.event?.(e); }
  rnd() { return this.R(); }

  // ---------------------------------------------------------------- world queries
  buildColliders() {
    const G = 16, map = this.map, H = map.W / 2, n = Math.ceil(map.W / G);
    this.cg = { G, n, cells: new Map() };
    const boxes = []; for (const s of map.structures) { if (s.solid) boxes.push(s); if (s.walls) for (const w of s.walls) boxes.push({ ...w, k: w.furn ? 'furn' : 'wall', home: s }); }
    this.homes = new HomeIndex(map.structures.filter((s) => s.walk), map.W);
    this.vehicles = (map.vehicles || []).map((v) => ({ ...v, yaw: v.rot, speed: 0, rider: null, moveT: -9 }));
    for (const s of boxes) {
      const c = Math.cos(s.rot), sn = Math.sin(s.rot), box = { x: s.x, z: s.z, hw: s.w / 2, hd: s.d / 2, c, s: sn, h: s.h, k: s.k, poi: s.poi, home: s.home };
      const r = Math.hypot(box.hw, box.hd);
      for (let gx = Math.floor((s.x - r + H) / G); gx <= Math.floor((s.x + r + H) / G); gx++) for (let gz = Math.floor((s.z - r + H) / G); gz <= Math.floor((s.z + r + H) / G); gz++) {
        const key = gx * 1000 + gz; let L = this.cg.cells.get(key); if (!L) this.cg.cells.set(key, (L = [])); L.push(box);
      }
    }
  }
  boxesNear(x, z) { const H = this.map.W / 2, G = this.cg.G; return this.cg.cells.get(Math.floor((x + H) / G) * 1000 + Math.floor((z + H) / G)) || []; }
  // Push a circle out of solid structures; returns true if it touched something.
  collide(pos, r) {
    let hit = false;
    for (const b of this.boxesNear(pos.x, pos.z)) {
      const dx = pos.x - b.x, dz = pos.z - b.z, lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
      const cx = clamp(lx, -b.hw, b.hw), cz = clamp(lz, -b.hd, b.hd), ex = lx - cx, ez = lz - cz, d2 = ex * ex + ez * ez;
      if (d2 >= r * r) continue;
      hit = true;
      let nx, nz, pen;
      if (d2 > 1e-6) { const d = Math.sqrt(d2); nx = ex / d; nz = ez / d; pen = r - d; }
      else { const px = b.hw - Math.abs(lx), pz = b.hd - Math.abs(lz); if (px < pz) { nx = Math.sign(lx) || 1; nz = 0; pen = px + r; } else { nx = 0; nz = Math.sign(lz) || 1; pen = pz + r; } }
      const wx = nx * b.c + nz * b.s, wz = -nx * b.s + nz * b.c;
      pos.x += wx * pen; pos.z += wz * pen;
    }
    const h = this.map.W / 2 - 3; pos.x = clamp(pos.x, -h, h); pos.z = clamp(pos.z, -h, h);
    return hit;
  }
  solidAt(x, z, y) { for (const b of this.boxesNear(x, z)) { const dx = x - b.x, dz = z - b.z, lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c; if (Math.abs(lx) <= b.hw && Math.abs(lz) <= b.hd && (y === undefined || y < this.map.terrain(b.x, b.z) + b.h)) return b; } return null; }
  // A house wall between two points (melee does not pass through walls).
  wallBetween(ax, az, bx, bz) { const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 0.4); for (let i = 1; i < n; i++) { const t = i / n, b = this.solidAt(ax + (bx - ax) * t, az + (bz - az) * t); if (b && b.k === 'wall') return true; } return false; }
  // Can a warrior at `a` see the one at `b`? Buildings and hills hide them.
  canSee(a, b) {
    const ay = a.y + 2, by = b.y + 1.5, d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(d / 0.9);
    for (let i = 1; i < n; i++) { const t = i / n, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = ay + (by - ay) * t; if (y < this.map.terrain(x, z) || this.solidAt(x, z, y)) return false; }
    return true;
  }
  // How the held weapon flies when aimed: speed, gravity, reach and the height it leaves from.
  flight4(p, heavy) {
    const T = this.canThrow(p); if (T) return { sp: T.speed, g: T.grav, reach: T.range * 1.6, y: 1.6, off: 0.7, thrown: true };
    const w = this.weapon(p), s = this.stats(p); if (!w || s.kind !== 'ranged') return null;
    return ITEM[w.id].fam === 'bow' ? { sp: s.proj * (heavy ? 1.25 : 1), g: 9, reach: s.range * (heavy ? 1.2 : 1), y: 1.4, off: 0.8 } : { sp: s.proj, g: 0, reach: s.range, y: 1.4, off: 0.8 };
  }
  // CPU warriors now going for `o`, apart from `p`.
  hunters(o, p) { let n = 0; for (const q of this.players) if (q !== p && q.alive && !q.boss && q.ai?.foe === o) n++; return n; }
  crampedAt(x, z) { let n = 0; for (const b of this.boxesNear(x, z)) { const dx = x - b.x, dz = z - b.z, lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c; if (Math.abs(lx) < b.hw + 2.6 && Math.abs(lz) < b.hd + 2.6) n++; } return n >= 2; }
  poiAt(x, z, pad = 0) { for (const p of this.map.pois) if (Math.hypot(p.x - x, p.z - z) < p.r + pad) return p; return null; }
  inSanct(x, z) { return this.map.zoneAt(x, z) === Z.SANCT; }
  inZone(x, z) { return Math.hypot(x - this.zone.x, z - this.zone.z) <= this.zone.r; }

  // ---------------------------------------------------------------- setup
  planFlight() {
    const W = this.map.W, a = this.rnd() * TAU, off = (this.rnd() - 0.5) * W * 0.3;
    const dx = Math.cos(a), dz = Math.sin(a), px = -dz * off, pz = dx * off, L = W * 0.62;
    this.flight = { ax: px - dx * L, az: pz - dz * L, bx: px + dx * L, bz: pz + dz * L, dx, dz, len: L * 2, t: 0 };
  }
  planePos(t = this.flight.t) { const f = this.flight, d = Math.min(f.len, t * PLANE_SPEED); return { x: f.ax + f.dx * d, z: f.az + f.dz * d, y: PLANE_Y, done: d >= f.len }; }
  addPlayer(c) {
    const p = {
      id: c.id, name: c.name, defId: c.defId, skin: c.skin || 0, kind: c.kind || 'bot', local: !!c.local, remote: !!c.remote,
      x: 0, y: PLANE_Y, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, aimYaw: 0, aimPitch: 0, ground: 0,
      hp: 100, maxHp: 100, st: 100, maxSt: 100, alive: true, state: 'plane', act: null, stun: 0, iframes: 0, blockT: 0, blocking: false, parryT: 0,
      weapons: [null, null], cur: 0, shield: null, relic: null, relicCd: 0, armour: null, arrows: 0, arrowsEl: 0,
      herb: 0, vial: 0, tonic: 0, wards: { fire: 0, thunder: 0 }, mudra: 0, ore: 0, cloth: 0, frag: 0, perks: {}, buffs: { heal: 0, swim: 0 },
      kills: 0, dmg: 0, place: 0, reveal: 0, channel: null, combo: 0, comboT: 0, input: blankInput(), lastHitBy: null, swim: false, inForest: false, sanct: false,
      boss: c.kind === 'boss', astra: 0, spCd: 2, downT: 0, glide: false, landed: false, seen: {}, lootSeq: 0,
    };
    if (p.boss) { p.maxHp = p.hp = 420; p.state = 'ground'; p.weapons[0] = this.makeItem('gada_e'); p.armour = this.makeItem('kavach_e'); }
    if (p.kind === 'bot' || p.boss) p.ai = new BotBrain(this, p, c.skill ?? (0.35 + this.rnd() * 0.55));
    this.players.push(p);
    return p;
  }
  makeItem(id, extra = {}) { const it = ITEM[id]; const o = { id, qty: it.qty || 1, ...extra }; const st = weaponStats(it); if (st.durability) o.dur = st.durability; if (it.charges) o.charges = it.charges; return o; }
  spawnBoss() {
    for (const o of this.map.objectives) if (o.type === 'boss' && !o.disabled) {
      const p = this.addPlayer({ id: 'boss' + o.id, name: 'Colosseum Guardian', defId: 'vajra', skin: 2, kind: 'boss' });
      p.x = o.x; p.z = o.z; p.home = { x: o.x, z: o.z, r: (this.map.pois[o.poi]?.r || 30) - 3, obj: o.id }; p.ground = this.map.ground(o.x, o.z); p.y = p.ground;
    }
  }

  // ---------------------------------------------------------------- loot (authority only)
  rollTier(risk) {
    const w = LOOT_TABLES.tierWeights[clamp(Math.round(risk), 0, 5)]; let sum = 0; for (const k in w) sum += w[k];
    let r = this.rnd() * sum; for (const k in w) { r -= w[k]; if (r <= 0) return k; } return 'common';
  }
  pickFrom(list) { return list[Math.floor(this.rnd() * list.length)]; }
  rollItem(pool, risk) {
    const P = LOOT_TABLES.pools[pool] || LOOT_TABLES.pools.field; let sum = 0; for (const k in P) sum += P[k];
    let r = this.rnd() * sum, kind = 'weapons'; for (const k in P) { r -= P[k]; if (r <= 0) { kind = k; break; } }
    const byTier = (filter) => {
      let tier = this.rollTier(risk);
      for (let t = TIER[tier].rank; t >= 0; t--) {
        const tid = Object.keys(TIER).find((k) => TIER[k].rank === t);
        const c = Object.values(ITEM).filter((i) => filter(i) && i.tier === tid && !(i.unique && LOOT_RULES.uniquePerMatch && this.uniques.has(i.id)));
        if (c.length) { const it = this.pickFrom(c); if (it.unique) this.uniques.add(it.id); return it.id; }
      }
      return null;
    };
    switch (kind) {
      case 'weapons': return byTier((i) => i.fam && i.fam !== 'relic');
      case 'armour': return byTier((i) => i.kind === 'armour');
      case 'heal': return this.rnd() < 0.7 ? 'herb' : 'vial';
      case 'stam': return 'tonic';
      case 'ammo': return 'arrows';
      case 'ammoFire': return 'arrows_el';
      case 'mat': return this.rnd() < 0.6 ? 'ore' : 'cloth';
      case 'coin': return 'mudra';
      case 'scroll': return byTier((i) => i.kind === 'scroll');
      case 'relic': return this.pickFrom(['relic_fire', 'relic_water', 'relic_wind', 'relic_thunder']);
      case 'relicFire': return 'relic_fire';
      case 'relicWater': return 'relic_water';
      case 'ward': return this.pickFrom(['ward_fire', 'ward_storm']);
      case 'wardFire': return 'ward_fire';
      case 'wardStorm': return 'ward_storm';
    }
    return 'herb';
  }
  spawnLoot() {
    for (const s of this.map.loot) { const id = this.rollItem(s.pool, s.risk); if (id) this.dropItem(this.makeItem(id), s.x, s.z, true); }
  }
  dropItem(item, x, z, quiet) {
    const l = { lid: this.lootId++, item, x, z, y: this.map.ground(x, z) };
    this.loot.set(l.lid, l); if (!quiet) this.ev('lootAdd', { l }); return l;
  }
  removeLoot(lid) { if (this.loot.delete(lid)) this.ev('lootDel', { lid }); }

  // Take an item; returns a short message for the HUD. Duplicates become fragments.
  give(p, item) {
    const it = ITEM[item.id];
    const fragFor = (x) => { p.frag += LOOT_RULES.fragmentsPerDuplicate[ITEM[x.id].tier] || 1; return `Duplicate → ${LOOT_RULES.fragmentsPerDuplicate[ITEM[x.id].tier] || 1} fragments`; };
    if (it.fam && it.fam !== 'relic' && it.fam !== 'dhal') {
      if (p.weapons.some((w) => w && w.id === item.id)) { const msg = fragFor(item); return { msg }; }
      const slot = p.weapons[p.cur] == null ? p.cur : p.weapons[1 - p.cur] == null ? 1 - p.cur : p.cur;
      const old = p.weapons[slot]; p.weapons[slot] = item; p.cur = slot;
      if (it.fam === 'bow' && p.arrows < 10) p.arrows += 10;
      return { msg: `${it.name}`, drop: old };
    }
    if (it.fam === 'dhal') { if (p.shield?.id === item.id) return { msg: fragFor(item) }; const old = p.shield; p.shield = item; return { msg: it.name, drop: old }; }
    if (it.fam === 'relic') { if (p.relic?.id === item.id) return { msg: fragFor(item) }; const old = p.relic; p.relic = item; p.relicCd = 0; return { msg: it.name, drop: old }; }
    switch (it.kind) {
      case 'armour': { if (p.armour && ITEM[p.armour.id].armour >= it.armour) return { msg: fragFor(item) }; const old = p.armour; p.armour = item; return { msg: it.name, drop: old }; }
      case 'ammo': if (it.el) p.arrowsEl += it.qty; else p.arrows += it.qty; return { msg: `+${it.qty} ${it.name.toLowerCase()}` };
      case 'heal': p[item.id] += 1; return { msg: it.name };
      case 'stam': p.tonic += 1; return { msg: it.name };
      case 'ward': p.wards[it.el] = 90; return { msg: `${it.name} (90 s)` };
      case 'scroll': if (p.perks[it.perk]) return { msg: fragFor(item) }; p.perks[it.perk] = 1; if (it.perk === 'stamina') p.maxSt = 125; return { msg: `${it.name}: ${it.desc}` };
      case 'coin': p.mudra += it.qty; return { msg: `+${it.qty} mudras` };
      case 'mat': p[item.id] += it.qty; return { msg: `+${it.qty} ${it.name.toLowerCase()}` };
    }
    return { msg: it.name };
  }
  autoPick(i) { const k = ITEM[i.id].kind; return k === 'ammo' || k === 'heal' || k === 'stam' || k === 'coin' || k === 'mat' || k === 'ward'; }
  pickup(p, lid) {
    const l = this.loot.get(lid); if (!l || !p.alive || p.state !== 'ground') return false;
    if (Math.hypot(l.x - p.x, l.z - p.z) > 3.2) return false; // server-side distance check
    this.removeLoot(lid);
    const r = this.give(p, l.item);
    if (r.drop) this.dropItem(r.drop, p.x + (this.rnd() - 0.5) * 1.5, p.z + (this.rnd() - 0.5) * 1.5);
    this.ev('pick', { pid: p.id, item: l.item.id, msg: r.msg });
    return true;
  }

  // ---------------------------------------------------------------- main step
  step(dt) {
    this.t += dt; this.events.length = 0;
    if (this.phase === 'plane') { this.flight.t += dt; if (this.planePos().done) this.phase = 'battle'; }
    if (this.authority) this.stepZone(dt);
    for (const p of this.players) {
      if (!p.alive) continue;
      if (this.authority && p.ai) p.ai.think(dt);
      if (this.authority || p.local) this.stepPlayer(p, dt);
    }
    this.stepVehicles();
    if (this.authority) {
      this.stepProj(dt); this.stepMarks(dt); this.stepTrials();
      // walking over ammunition, coins, materials and consumables picks them up
      if ((this.autoT = (this.autoT || 0) + dt) > 0.2) { this.autoT = 0; for (const l of this.loot.values()) { if (!this.autoPick(l.item)) continue; for (const p of this.players) if (p.alive && p.state === 'ground' && !p.boss && Math.abs(p.x - l.x) < 1.6 && Math.abs(p.z - l.z) < 1.6) { this.pickup(p, l.lid); break; } } }
      this.checkWin();
    }
  }
  stepZone(dt) {
    const Zn = this.zone; if (this.phase === 'plane' && Zn.stage === 0) return;
    Zn.t += dt;
    const plan = ZONE_PLAN[Math.min(Zn.stage, ZONE_PLAN.length - 1)];
    if (Zn.stage >= this.map.zones.length - 1) { // last stand: the barrier closes completely
      if (Zn.phase !== 'final') { Zn.phase = 'final'; Zn.t = 0; Zn.r0 = Zn.r; this.ev('zone', { msg: 'Last stand: the barrier closes completely!' }); }
      Zn.r = Math.max(0, Zn.r0 * (1 - Zn.t / 50)); Zn.dps = 16; return;
    }
    if (Zn.phase === 'wait' && Zn.t >= plan[0]) { Zn.phase = 'shrink'; Zn.t = 0; this.ev('zone', { msg: 'The Maya barrier is closing in!' }); }
    if (Zn.phase === 'shrink') {
      const k = Math.min(1, Zn.t / plan[1]), a = this.map.zones[Zn.stage], b = this.map.zones[Zn.stage + 1];
      Zn.x = a.x + (b.x - a.x) * k; Zn.z = a.z + (b.z - a.z) * k; Zn.r = a.r + (b.r - a.r) * k; Zn.dps = plan[2];
      if (k >= 1) { Zn.stage++; Zn.phase = 'wait'; Zn.t = 0; Zn.from = b; Zn.to = this.map.zones[Zn.stage + 1] || b; }
    } else if (Zn.stage === 0) Zn.dps = 1;
    Zn.to = this.map.zones[Zn.stage + 1] || this.map.zones[Zn.stage];
  }
  zoneTimer() { const Zn = this.zone, plan = ZONE_PLAN[Math.min(Zn.stage, ZONE_PLAN.length - 1)]; return Zn.phase === 'final' ? 0 : Math.max(0, (Zn.phase === 'wait' ? plan[0] : plan[1]) - Zn.t); }

  // ---------------------------------------------------------------- players
  stepPlayer(p, dt) {
    const I = p.input, map = this.map;
    if (p.state === 'plane') {
      const pp = this.planePos(); p.x = pp.x; p.z = pp.z; p.y = pp.y;
      if (I.jump || pp.done) this.jumpOut(p);
      I.jump = false; return;
    }
    p.stun = Math.max(0, p.stun - dt); p.iframes = Math.max(0, p.iframes - dt); p.relicCd = Math.max(0, p.relicCd - dt);
    p.reveal = Math.max(0, p.reveal - dt); p.spCd = Math.max(0, p.spCd - dt); p.downT = Math.max(0, p.downT - dt); p.comboT -= dt; if (p.comboT <= 0) p.combo = 0;
    for (const k in p.wards) p.wards[k] = Math.max(0, p.wards[k] - dt);
    p.buffs.swim = Math.max(0, p.buffs.swim - dt);
    if (p.buffs.heal > 0) { const h = Math.min(p.buffs.heal, 10 * dt); p.buffs.heal -= h; p.hp = Math.min(p.maxHp, p.hp + h); }
    if (p.remote && this.authority) return this.stepRemote(p, dt); // an online player's own device moves them
    if (p.state === 'fall') return this.stepFall(p, dt);
    if (p.ride != null) return this.stepRide(p, dt);
    // ground movement
    const speedMul = (p.perks.speed ? 1.1 : 1) * (p.blocking ? 0.42 : 1) * (p.channel ? 0.35 : 1) * (I.aim ? 0.6 : 1) * (p.act?.slow ?? 1);
    let mx = I.mx, mz = I.mz; const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
    if (p.stun > 0 || (p.act && p.act.root)) { mx = mz = 0; }
    const swim = map.deep(p.x, p.z); p.swim = swim;
    const sp = swim ? (p.buffs.swim > 0 ? 6.2 : SWIM) : RUN * speedMul;
    if (p.act?.type === 'dodge') { const k = p.act.t < p.act.dur ? 1 : 0; p.vx = p.act.dx * 13 * k; p.vz = p.act.dz * 13 * k; }
    else if (p.act?.type === 'dash' || (p.act?.dash && p.act.t < p.act.dash.t)) { const d = p.act.dash || { dx: p.act.dx, dz: p.act.dz, sp: 34 }; p.vx = d.dx * (d.sp || 34); p.vz = d.dz * (d.sp || 34); }
    else if (p.act?.lunge && p.act.t < p.act.wind) { p.vx = Math.sin(p.aimYaw) * p.act.lunge; p.vz = Math.cos(p.aimYaw) * p.act.lunge; }
    else { const acc = 1 - Math.exp(-14 * dt); p.vx += (mx * sp - p.vx) * acc; p.vz += (mz * sp - p.vz) * acc; }
    const nx = p.x + p.vx * dt, nz = p.z + p.vz * dt;
    const zc = map.zoneAt(nx, nz);
    if (zc !== Z.EXCLUDED) { p.x = nx; p.z = nz; } else { p.vx = p.vz = 0; }
    // Warriors have bodies: a soft push apart so they never stand inside each other (a dash or a
    // dodge still slips past; the push is gentle so nobody gets pinned against a wall).
    if (p.state === 'ground' && !(p.act && (p.act.type === 'dodge' || p.act.type === 'dash'))) for (const o of this.players) {
      if (o === p || !o.alive || o.state !== 'ground') continue;
      const dx = p.x - o.x, dz = p.z - o.z, d2 = dx * dx + dz * dz, R = BODY_R * 2; if (d2 >= R * R || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), push = (R - d) * (o.boss ? 1 : 0.5); p.x += dx / d * push; p.z += dz / d * push; // each side takes half
    }
    const pos = { x: p.x, z: p.z }; this.collide(pos, 0.5); p.x = pos.x; p.z = pos.z;
    p.ground = map.ground(p.x, p.z);
    // little hop
    if (I.jump && p.y <= p.ground + 0.01 && !swim && !p.act) { p.vy = 7; p.st = Math.max(0, p.st - 4); this.ev('sfx', { pid: p.id, s: 'jump' }); }
    I.jump = false;
    p.vy -= 24 * dt; p.y += p.vy * dt;
    const floor = swim ? -0.95 : p.ground;
    if (p.y < floor) { p.y = floor; p.vy = 0; }
    // facing: aim when acting, else move direction
    if (p.act || p.blocking || I.aim) p.yaw = p.yaw + wrap(p.aimYaw - p.yaw) * Math.min(1, dt * 18);
    else if (ml > 0.1) p.yaw = p.yaw + wrap(Math.atan2(mx, mz) - p.yaw) * Math.min(1, dt * 12);
    // surroundings
    const zone = map.zoneAt(p.x, p.z); p.inForest = zone === Z.FOREST; p.sanct = zone === Z.SANCT;
    // stamina: regenerate, drain while swimming; exhausted swimmers start to drown
    const busy = p.act || p.blocking;
    if (swim) { p.st -= 5 * dt; if (p.st <= 0) { p.st = 0; if (this.authority && !p.boss) this.damage(null, p, 6 * dt, 'drown'); } }
    else if (!busy) p.st = Math.min(p.maxSt, p.st + 22 * dt);
    if (!this.authority && !p.local) return;
    this.stepActions(p, dt, swim);
    // healing cave aura, zone damage
    if (this.authority) {
      for (const o of this.map.objectives) if (o.type === 'heal' && Math.hypot(o.x - p.x, o.z - p.z) < o.r) p.hp = Math.min(p.maxHp, p.hp + 4 * dt);
      if (!p.boss && !this.inZone(p.x, p.z) && this.zone.dps) this.damage(null, p, this.zone.dps * dt, 'zone');
    }
  }
  stepRemote(p, dt) {
    if (p.state !== 'ground') return;
    p.ground = this.map.ground(p.x, p.z); p.swim = this.map.deep(p.x, p.z);
    const zone = this.map.zoneAt(p.x, p.z); p.inForest = zone === Z.FOREST; p.sanct = zone === Z.SANCT;
    if (p.swim) { p.st -= 5 * dt; if (p.st <= 0) { p.st = 0; this.damage(null, p, 6 * dt, 'drown'); } }
    else if (!p.act && !p.blocking) p.st = Math.min(p.maxSt, p.st + 22 * dt);
    this.stepActions(p, dt, p.swim);
    for (const o of this.map.objectives) if (o.type === 'heal' && Math.hypot(o.x - p.x, o.z - p.z) < o.r) p.hp = Math.min(p.maxHp, p.hp + 4 * dt);
    if (!this.inZone(p.x, p.z) && this.zone.dps) this.damage(null, p, this.zone.dps * dt, 'zone');
  }
  jumpOut(p) {
    if (p.state !== 'plane') return;
    p.state = 'fall'; p.glide = false; const f = this.flight; p.vx = f.dx * PLANE_SPEED * 0.6; p.vz = f.dz * PLANE_SPEED * 0.6; p.vy = 0;
    this.ev('jump', { pid: p.id });
  }
  stepFall(p, dt) {
    const I = p.input, g = this.map.ground(p.x, p.z), above = p.y - g;
    if (!p.glide && above < 55) { p.glide = true; this.ev('sfx', { pid: p.id, s: 'wind' }); }
    const hs = p.glide ? 13 : 20, vs = p.glide ? -8 : -32, acc = 1 - Math.exp(-2.5 * dt);
    p.vx += (I.mx * hs - p.vx) * acc; p.vz += (I.mz * hs - p.vz) * acc; p.vy += (vs - p.vy) * (1 - Math.exp(-3 * dt));
    p.x += p.vx * dt; p.z += p.vz * dt; p.y += p.vy * dt;
    if (Math.hypot(I.mx, I.mz) > 0.1) p.yaw = p.yaw + wrap(Math.atan2(I.mx, I.mz) - p.yaw) * Math.min(1, dt * 4);
    const h = this.map.W / 2 - 3; p.x = clamp(p.x, -h, h); p.z = clamp(p.z, -h, h);
    if (this.map.zoneAt(p.x, p.z) === Z.EXCLUDED && above < 10) { p.vx += Math.sign(p.x) * 4; p.vz += Math.sign(p.z) * 4; }
    if (p.y <= Math.max(g, this.map.deep(p.x, p.z) ? -0.95 : g)) {
      p.y = Math.max(g, -0.95); p.state = 'ground'; p.vy = 0; p.landed = true; p.vx *= 0.3; p.vz *= 0.3;
      const pos = { x: p.x, z: p.z }; this.collide(pos, 0.6); p.x = pos.x; p.z = pos.z;
      this.ev('land', { pid: p.id });
    }
  }

  // ---------------------------------------------------------------- actions
  weapon(p) { return p.weapons[p.cur]; }
  stats(p) { const w = this.weapon(p); return weaponStats(w ? ITEM[w.id] : null); }
  stepActions(p, dt, swim) {
    const I = p.input, A = p.act;
    if (p.ride != null) { I.light = I.heavy = I.dodge = I.special = I.astra = I.relic = I.heal = I.throw = I.block = false; p.blocking = false; if (I.swap) { I.swap = false; if (p.weapons[1 - p.cur]) { p.cur = 1 - p.cur; this.ev('swap', { pid: p.id }); } } return; }
    if (I.swap) { I.swap = false; if (!A && p.weapons[1 - p.cur]) { p.cur = 1 - p.cur; this.ev('swap', { pid: p.id }); } }
    // block (hold) and parry window
    const canBlock = !swim && !A && p.stun <= 0 && p.st > 2;
    if (I.block && canBlock) { if (!p.blocking) { p.blocking = true; p.parryT = p.shield ? FAMILIES.dhal.parry : 0.12; } p.st -= (p.shield ? 1.5 : 3) * dt; }
    else p.blocking = false;
    p.parryT = Math.max(0, p.parryT - dt);
    if (A) this.runAction(p, A, dt);
    if (p.channel) this.runChannel(p, dt);
    // Special and Astra presses are buffered briefly so they come out when the current move ends.
    if (I.special) { I.special = false; p.bufSp = this.t + 0.4; }
    if (I.astra) { I.astra = false; p.bufAs = this.t + 0.9; }
    // Quick fight style cancels: after a swing connects (or finishes its active part) the next light
    // continues the chain and heavy turns it into a launcher.
    const cancel = A && A.type === 'attack' && A.done && !A.finisher && A.t >= A.wind + 0.07 && A.t < A.dur && p.stun <= 0;
    if (cancel && (I.light || I.heavy) && p.st > 4) { p.act = null; }
    else if (p.stun > 0 || p.downT > 0 || p.act || swim && !(I.relic && p.relic)) { I.light = I.heavy = I.dodge = I.special = I.astra = false; if (swim) { I.heal = false; } }
    if (I.dodge) { I.dodge = false; if (p.st >= 18 && !p.act) { let dx = I.mx, dz = I.mz; const l = Math.hypot(dx, dz); if (l < 0.1) { dx = -Math.sin(p.yaw); dz = -Math.cos(p.yaw); } else { dx /= l; dz /= l; } p.st -= 18; p.act = { type: 'dodge', t: 0, dur: 0.42, dx, dz, slow: 1 }; p.iframes = 0.32; p.blocking = false; this.cancelChannel(p); this.ev('sfx', { pid: p.id, s: 'dodge' }); } }
    if (I.light || I.heavy) { const heavy = I.heavy; I.light = I.heavy = false; if (!p.act && !p.blocking) this.startAttack(p, heavy); }
    if (p.bufSp > this.t && !p.act && p.stun <= 0 && !(p.downT > 0)) { p.bufSp = 0; this.useSpecial(p); }
    if (p.bufAs > this.t && !p.act && p.stun <= 0 && !(p.downT > 0)) { p.bufAs = 0; this.useAstra(p); }
    if (I.relic) { I.relic = false; this.useRelic(p); }
    if (I.heal) { I.heal = false; this.useHeal(p); }
    if (I.throw) { I.throw = false; this.startThrow(p); }
  }
  // ---------------------------------------------------------------- throwing a bhala or a gada
  // The weapon leaves your hand: a spear flies flat and far, a gada is heavy and short but knocks
  // down. Where it lands it lies as loot, so you (or anyone) can pick it up again.
  canThrow(p) { const w = this.weapon(p); return w && THROWN[ITEM[w.id]?.fam] ? THROWN[ITEM[w.id].fam] : null; }
  startThrow(p) {
    const T = this.canThrow(p);
    if (!T || p.act || p.stun > 0 || p.downT > 0 || p.swim || p.blocking) return;
    if (p.sanct) { this.ev('msg', { pid: p.id, msg: 'Sanctuary: no fighting here', quiet: true }); return; }
    if (p.st < 14) { this.ev('msg', { pid: p.id, msg: 'Too tired to throw', quiet: true }); return; }
    p.st -= 14;
    p.act = { type: 'throw', t: 0, wind: T.wind, dur: T.wind + 0.38, fam: ITEM[this.weapon(p).id].fam, pose: 'throwR', done: false, slow: 0.35 };
    this.ev('sfx', { pid: p.id, s: 'whoosh' });
  }
  releaseThrow(p, A) {
    const w = this.weapon(p); if (!w) return; const it = ITEM[w.id], T = THROWN[it.fam]; if (!T) return;
    const st = weaponStats(it), yaw = p.aimYaw ?? p.yaw, scoped = p.input.aim, pitch = scoped ? clamp(p.aimPitch, -1.2, 1) : clamp(p.aimPitch ?? 0, -0.3, 0.5);
    const sp = T.speed, d = p.input.aimDist || 18, lift = scoped ? 0 : T.grav * Math.min(d, T.range) / (2 * sp * sp); // aim so it arrives at the target's height (the scope already did)
    this.proj.push({ id: this.projId++, type: 'throw:' + w.id, owner: p.id, x: p.x + Math.sin(yaw) * 0.7, y: p.y + 1.6, z: p.z + Math.cos(yaw) * 0.7,
      vx: Math.sin(yaw) * sp * Math.cos(pitch), vy: Math.sin(pitch) * sp + lift * sp, vz: Math.cos(yaw) * sp * Math.cos(pitch), grav: T.grav,
      dmg: st.dmg * T.mult, range: T.range * 1.6, dist: 0, hitSet: new Set(), down: T.down, el: w.el || null, item: { ...w }, thrown: true });
    p.weapons[p.cur] = null; if (p.weapons[1 - p.cur]) p.cur = 1 - p.cur;
    this.ev('throw', { pid: p.id, fam: it.fam, x: p.x, z: p.z });
  }
  // A thrown weapon comes to rest: it becomes loot where it fell (never inside a wall or in deep water).
  landThrown(pr) {
    let x = pr.x - pr.vx * 0.02, z = pr.z - pr.vz * 0.02; const pos = { x, z }; this.collide(pos, 0.4); x = pos.x; z = pos.z;
    if (this.map.deep(x, z)) { const o = this.players.find((q) => q.id === pr.owner); if (o) this.ev('msg', { pid: o.id, msg: 'Your weapon sank in the water', quiet: true }); return; }
    this.dropItem(pr.item, x, z, true);
  }
  // ---------------------------------------------------------------- riding
  vehicleNear(p, r = 2.6) { let best = null, bd = r; for (const v of this.vehicles) { if (v.rider) continue; const d = this.rideDist(v, p); if (d < bd) { bd = d; best = v; } } return best; }
  // How far a warrior is from a chariot, counting the animals in front of it.
  rideDist(v, p) { const sn = Math.sin(v.yaw), c = Math.cos(v.yaw), dx = p.x - v.x, dz = p.z - v.z, t = clamp(dx * sn + dz * c, 0, VEHICLES[v.kind].front); return Math.hypot(dx - sn * t, dz - c * t); }
  mount(p, vid) {
    const v = this.vehicles[vid]; if (!v || v.rider || !p.alive || p.state !== 'ground' || p.ride != null || p.act || p.swim) return false;
    if (this.rideDist(v, p) > 3.2) return false;
    v.rider = p.id; p.ride = v.id; p.blocking = false; p.x = v.x; p.z = v.z; p.yaw = v.yaw; p.vx = p.vz = 0; v.speed = 0; v.moveT = this.t;
    this.ev('ride', { pid: p.id, vid: v.id, kind: v.kind, on: 1 }); return true;
  }
  dismount(p, thrown = false) {
    const v = this.vehicles[p.ride]; p.ride = null; if (!v) return;
    v.rider = null; v.moveT = this.t; const K = VEHICLES[v.kind];
    // step off to the side, or behind if that side is blocked
    const c = Math.cos(v.yaw), sn = Math.sin(v.yaw);
    for (const [ox, oz] of [[c * (K.r + 0.8), -sn * (K.r + 0.8)], [-c * (K.r + 0.8), sn * (K.r + 0.8)], [-sn * (K.r + 1), -c * (K.r + 1)]]) { const x = v.x + ox, z = v.z + oz; if (!this.solidAt(x, z) && !this.map.deep(x, z)) { p.x = x; p.z = z; break; } }
    const pos = { x: p.x, z: p.z }; this.collide(pos, 0.5); p.x = pos.x; p.z = pos.z;
    p.vx = Math.sin(v.yaw) * v.speed * (thrown ? 0.5 : 0.15); p.vz = Math.cos(v.yaw) * v.speed * (thrown ? 0.5 : 0.15); v.speed = 0;
    if (thrown) { p.downT = 0.9; p.stun = 0.4; }
    this.ev('ride', { pid: p.id, vid: v.id, kind: v.kind, on: 0, thrown: thrown ? 1 : 0 });
  }
  // Steering: the stick points where you want to go; the vehicle turns toward it at its own rate,
  // full speed on roads, slower off them; water and walls stop it.
  stepRide(p, dt) {
    const v = this.vehicles[p.ride], I = p.input, map = this.map;
    if (!v || v.rider !== p.id || p.state !== 'ground') { p.ride = null; if (v && v.rider === p.id) v.rider = null; return; }
    const K = VEHICLES[v.kind]; let mx = I.mx, mz = I.mz; const ml = Math.min(1, Math.hypot(mx, mz));
    const k0 = map.idx(v.x, v.z), onRoad = k0 >= 0 && map.road[k0] > 0, surf = onRoad ? 1 : K.off;
    let target = 0;
    if (ml > 0.15 && p.stun <= 0) {
      const want = Math.atan2(mx, mz), d = wrap(want - v.yaw), turnK = Math.min(1, 0.4 + Math.abs(v.speed) / 5);
      v.yaw = wrap(v.yaw + clamp(d, -K.turn * dt * turnK, K.turn * dt * turnK));
      target = K.max * surf * ml * (Math.abs(d) > 1.6 ? 0.25 : 1 - Math.abs(d) * 0.25);
    }
    const a = target > v.speed ? K.acc : K.brake * (target === 0 ? 0.6 : 1);
    v.speed += clamp(target - v.speed, -a * dt, a * dt);
    const nx = v.x + Math.sin(v.yaw) * v.speed * dt, nz = v.z + Math.cos(v.yaw) * v.speed * dt;
    const sn = Math.sin(v.yaw), cs = Math.cos(v.yaw), hx = nx + sn * K.front, hz = nz + cs * K.front; // where the animals are
    const shut = (x, z) => map.deep(x, z) || map.zoneAt(x, z) === Z.EXCLUDED || !!this.homes?.at(x, z, 0.6);
    if (shut(nx, nz) || (shut(hx, hz) && !shut(v.x + sn * K.front, v.z + cs * K.front))) { v.speed = 0; }
    else {
      const pos = { x: nx, z: nz }, head = { x: hx, z: hz }; this.collide(head, K.fr); pos.x += head.x - hx; pos.z += head.z - hz; this.collide(pos, K.r);
      const pushed = Math.hypot(pos.x - nx, pos.z - nz); if (pushed > 0.02) { if (v.speed > 9) this.ev('crash', { x: pos.x, z: pos.z, pid: p.id }); v.speed *= pushed > 0.15 ? 0.3 : 0.85; }
      v.x = pos.x; v.z = pos.z;
    }
    if (Math.abs(v.speed) > 0.05) v.moveT = this.t;
    p.x = v.x; p.z = v.z; p.yaw = v.yaw; p.vx = Math.sin(v.yaw) * v.speed; p.vz = Math.cos(v.yaw) * v.speed;
    p.ground = map.ground(p.x, p.z); p.y = p.ground; p.vy = 0; p.swim = false;
    const zone = map.zoneAt(p.x, p.z); p.inForest = zone === Z.FOREST; p.sanct = zone === Z.SANCT;
    if (!p.act) p.st = Math.min(p.maxSt, p.st + 18 * dt);
    if (I.jump) { I.jump = false; }
    if (!this.authority && !p.local) return;
    this.stepActions(p, dt, false);
    if (this.authority) {
      if (!p.boss && !this.inZone(p.x, p.z) && this.zone.dps) this.damage(null, p, this.zone.dps * dt, 'zone');
      this.ram(p, v, K);
    }
  }
  // A chariot at speed knocks warriors down.
  ram(p, v, K) {
    if (!K.ram || v.speed < (K.ramAt || 7)) return;
    const hx = v.x + Math.sin(v.yaw) * K.front, hz = v.z + Math.cos(v.yaw) * K.front;
    for (const o of this.players) {
      if (o === p || !o.alive || o.state !== 'ground' || o.ride != null) continue;
      if (Math.hypot(o.x - v.x, o.z - v.z) > K.r + 0.7 && Math.hypot(o.x - hx, o.z - hz) > K.fr + 0.9) continue;
      if ((o.ramT || 0) > this.t) continue; o.ramT = this.t + 1.2;
      this.hit(p, o, v.speed * K.ram, { knock: 8, down: true, big: true, unblockable: true, fam: 'ram' });
      v.speed *= K.armour ? 0.75 : 0.5;
    }
  }
  // Vehicles ridden by online players follow them (their own device steers).
  stepVehicles() {
    for (const v of this.vehicles) {
      if (v.rider == null) continue;
      const r = this.players.find((q) => q.id === v.rider);
      if (!r || !r.alive || r.ride !== v.id || r.state === 'dead') { v.rider = null; v.speed = 0; if (r) r.ride = null; continue; }
      if (r.remote && this.authority) { const d = Math.hypot(r.x - v.x, r.z - v.z); v.speed = Math.hypot(r.vx, r.vz); v.x = r.x; v.z = r.z; v.yaw = r.yaw; if (d > 0.01) v.moveT = this.t; this.ram(r, v, VEHICLES[v.kind]); }
    }
  }
  startAttack(p, heavy) {
    const s = this.stats(p), fam = s, w = this.weapon(p);
    if (fam.kind === 'ranged') {
      if (fam.ammo && p.arrows + p.arrowsEl <= 0) { this.ev('msg', { pid: p.id, msg: 'No arrows' }); return; }
      if (fam.cd && (p.chakraCd || 0) > this.t) return;
    }
    const stam = fam.stam * (heavy ? 1.8 : 1); if (p.st < stam * 0.5) { this.ev('msg', { pid: p.id, msg: 'Too tired' }); return; }
    p.st = Math.max(0, p.st - stam); this.cancelChannel(p);
    const period = 1 / fam.rate;
    let wind = fam.kind === 'ranged' ? (fam.draw || 0.3) * (heavy ? 1.8 : 1) : period * (fam.guardBreak ? 0.62 : 0.34) * (heavy ? 1.6 : 1);
    const rec = period * (heavy ? 0.95 : 0.6);
    if (fam === FAMILIES.fists || !w) wind *= 0.8;
    const famId = w ? ITEM[w.id].fam : 'fists', chain = CHAINS[famId] || CHAINS.fists, melee = fam.kind !== 'ranged';
    const launcher = heavy && melee && p.comboT > 0 && p.lastLight; // light, then heavy
    p.combo = p.comboT > 0 ? p.combo + 1 : 1; p.comboT = period + 0.55;
    const step = heavy ? -1 : (p.chainStep = p.comboT > 0 && p.lastLight && p.chainStep < 2 && p.combo > 1 ? p.chainStep + 1 : 0);
    p.lastLight = !heavy;
    if (launcher) wind *= 0.85;
    const finisher = melee && step === 2;
    const pose = launcher ? 'uppercut' : heavy ? fam.heavyPose || chain[0] : chain[Math.max(0, step) % chain.length];
    const mult = launcher ? 1.45 : heavy ? 1 : COMBO_MULT[Math.max(0, step)] ?? 1;
    p.act = { type: 'attack', heavy, t: 0, wind, dur: wind + rec * (finisher ? 1.25 : 1), fam: famId, done: false, slow: fam.kind === 'ranged' ? 0.5 : 0.25, combo: p.combo, pose, mult, finisher, launcher, lunge: melee ? (heavy ? 7 : finisher ? 6 : 4) : 0 };
    if (launcher || finisher) p.chainStep = -1;
    this.ev('atk', { pid: p.id, heavy, fam: famId, wind, dur: p.act.dur, pose });
  }
  runAction(p, A, dt) {
    A.t += dt;
    if (A.type === 'attack' && !A.done && A.t >= A.wind) { A.done = true; if (this.authority) this.resolveAttack(p, A); }
    if (A.type === 'relic' && !A.done && A.t >= A.wind) { A.done = true; if (this.authority) this.resolveRelic(p, A); }
    if (A.type === 'throw' && !A.done && A.t >= A.wind) { A.done = true; if (this.authority) this.releaseThrow(p, A); }
    if ((A.type === 'special' || A.type === 'astra') && this.authority) this.runSignature(p, A, dt);
    if (A.type === 'heal' && A.t >= A.dur) { if (this.authority) { const it = ITEM[A.item]; if (it.kind === 'stam') p.st = p.maxSt; else p.buffs.heal += it.heal; } this.ev('sfx', { pid: p.id, s: 'heal' }); }
    if (A.t >= A.dur) p.act = null;
  }
  // Melee arc / projectile release at the end of the wind-up (authority).
  resolveAttack(p, A) {
    const s = this.stats(p), w = this.weapon(p), it = w ? ITEM[w.id] : null;
    const fx = Math.sin(p.aimYaw), fz = Math.cos(p.aimYaw);
    let dmg = s.dmg * (A.heavy && !A.launcher ? 1.7 : 1) * (A.mult || 1);
    if (s.kind === 'ranged') {
      const fam = A.fam;
      if (fam === 'bow') {
        const el = A.heavy && p.arrowsEl > 0; if (el) p.arrowsEl--; else if (p.arrows > 0) p.arrows--; else if (p.arrowsEl > 0) p.arrowsEl--;
        const sp = s.proj * (A.heavy ? 1.25 : 1), cp = Math.cos(p.aimPitch);
        this.shoot(p, { type: el ? 'fireArrow' : 'arrow', dmg: dmg * (el ? 1.15 : 1), el: el ? 'fire' : null, vx: fx * cp * sp, vy: Math.sin(p.aimPitch) * sp + (p.input.aim ? 0 : 1.2), vz: fz * cp * sp, range: s.range * (A.heavy ? 1.2 : 1), grav: 9, pierce: it?.id === 'bow_l' ? 1 : 0, sig: it?.sig });
      } else if (fam === 'chakra') {
        p.chakraCd = this.t + s.cd;
        const cp = p.input.aim ? Math.cos(p.aimPitch) : 1, vy = p.input.aim ? Math.sin(p.aimPitch) * s.proj : 0; // flat, unless aimed through the scope
        this.shoot(p, { type: 'chakra', dmg, el: it?.id === 'chakra_l' ? 'fire' : null, vx: fx * cp * s.proj, vy, vz: fz * cp * s.proj, range: s.range, returns: true, grav: 0 });
      }
      this.wear(p);
      return;
    }
    // melee
    if (s.cramped && this.crampedAt(p.x, p.z)) { dmg *= s.cramped; this.ev('msg', { pid: p.id, msg: 'Cramped: spear weakened', quiet: true }); }
    const range = s.range + (A.heavy ? 0.4 : 0), area = s.area ? s.area * (A.heavy ? 1.6 : 1) : 0;
    const cx = p.x + fx * range * 0.6, cz = p.z + fz * range * 0.6;
    let hits = 0;
    for (const o of this.players) {
      if (o === p || !o.alive || o.state !== 'ground') continue;
      const dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz); if (Math.abs(o.y - p.y) > 2.6) continue;
      let inside = false;
      if (area) inside = Math.hypot(o.x - cx, o.z - cz) < area + 0.5 || (d < range + 0.5 && Math.abs(wrap(Math.atan2(dx, dz) - p.aimYaw)) < 1.1);
      else inside = d < range + 0.5 && Math.abs(wrap(Math.atan2(dx, dz) - p.aimYaw)) < 1.05;
      if (!inside || this.wallBetween(p.x, p.z, o.x, o.z)) continue;
      hits++;
      this.hit(p, o, dmg, { guardBreak: s.guardBreak && (A.heavy || true), knock: A.launcher || A.finisher ? 9 : A.heavy ? 7 : 3.4, down: A.launcher || A.finisher || (A.heavy && A.fam === 'gada'), fam: A.fam, melee: true, combo: A.combo, heavyHit: A.heavy, fin: A.finisher });
    }
    // gurukul trial dummies
    for (const o of this.map.objectives) if (o.type === 'trial') { const tr = this.objState['trial' + o.id]; if (tr && tr.pid === p.id && this.t < tr.until) for (const d of tr.dummies) if (!d.hit && Math.hypot(d.x - cx, d.z - cz) < range + 1) { d.hit = true; this.ev('spark', { x: d.x, z: d.z, y: this.map.ground(d.x, d.z) + 1.4, c: 0xffe0a0 }); } }
    if (it?.id === 'sword_l' && A.finisher) this.shoot(p, { type: 'crescent', dmg: 14, vx: fx * 40, vy: 0, vz: fz * 40, range: 22, grav: 0, pierce: 3 });
    if (it?.id === 'gada_l' && A.heavy) this.shock(p, cx, cz, 6, 16);
    if (it?.id === 'bhala_l' && A.heavy) { p.vx += fx * 18; p.vz += fz * 18; }
    if (area) this.ev('quake', { x: cx, z: cz, r: area, pid: p.id });
    if (hits) { this.wear(p); A.hitAny = true; p.lastHitT = this.t; }
  }
  wear(p) { const w = this.weapon(p); if (!w || w.dur == null) return; w.dur--; if (w.dur <= 0) { this.ev('msg', { pid: p.id, msg: `${ITEM[w.id].name} broke!` }); p.weapons[p.cur] = null; } }
  shock(p, x, z, r, dmg) { for (const o of this.players) if (o !== p && o.alive && o.state === 'ground' && Math.hypot(o.x - x, o.z - z) < r) this.hit(p, o, dmg, { knock: 9, down: true }); this.ev('quake', { x, z, r, pid: p.id, big: true }); }

  // Damage pipeline: sanctuary -> i-frames -> block/parry -> armour, scrolls and wards -> hp.
  hit(att, def, dmg, o = {}) {
    if (!def.alive) return;
    // Walls protect: no blow, blast or beam passes between the inside of a house and the outside
    // (projectiles are stopped by the walls themselves as they fly).
    if (att && att !== def && !o.proj && (this.homes?.at(att.x, att.z, 0.2) || this.homes?.at(def.x, def.z, 0.2)) && this.wallBetween(att.x, att.z, def.x, def.z)) { this.ev('wallBlock', { pid: att.id, x: def.x, z: def.z }); return 'wall'; }
    if (def.ride != null) { // riders: a strong chariot takes much of the blow; from a one-horse chariot they are knocked off
      const v = this.vehicles[def.ride], K = v && VEHICLES[v.kind];
      if (K?.armour) dmg *= K.armour; else if (K) { this.dismount(def, true); o = { ...o, down: true }; }
    }
    if (def.sanct || att?.sanct) { this.ev('msg', { pid: att?.id, msg: 'Sanctuary: no fighting here', quiet: true }); return; }
    if (def.iframes > 0) { this.ev('dodged', { pid: def.id }); return; }
    const ax = att ? att.x : def.x, az = att ? att.z : def.z;
    const front = Math.abs(wrap(Math.atan2(ax - def.x, az - def.z) - def.yaw)) < 1.25;
    if (def.blocking && front && !o.unblockable) {
      if (def.parryT > 0 && o.melee && !o.guardBreak) { // perfect parry: no damage, the attacker is stunned
        if (att) { att.stun = 0.9; att.act = null; }
        this.ev('parry', { pid: def.id, x: def.x, z: def.z }); return 'parry';
      }
      if (def.parryT > 0 && o.proj && def.shield?.id === 'dhal_l') { this.ev('parry', { pid: def.id, x: def.x, z: def.z }); return 'reflect'; }
      if (o.guardBreak) { def.st = Math.max(0, def.st - 40); def.blocking = false; def.stun = 0.6; this.ev('guardBreak', { pid: def.id, x: def.x, z: def.z }); dmg *= 0.6; }
      else {
        const b = def.shield ? weaponStats(ITEM[def.shield.id]).block : 0.35;
        def.st -= dmg * (def.shield ? 0.8 : 1.6); dmg *= 1 - b;
        if (def.shield && def.shield.dur != null) { def.shield.dur--; if (def.shield.dur <= 0) { this.ev('msg', { pid: def.id, msg: 'Your shield broke!' }); def.shield = null; } }
        if (def.st <= 0) { def.st = 0; def.blocking = false; def.stun = 0.5; }
        this.ev('block', { pid: def.id, x: def.x, z: def.z });
      }
    }
    if (att && att.y > def.y + 4 && o.proj) dmg *= 1.15; // high ground
    this.damage(att, def, dmg, o.el || 'phys', o);
    if (o.knock && def.alive) { const dx = def.x - ax, dz = def.z - az, l = Math.hypot(dx, dz) || 1; def.vx += dx / l * o.knock; def.vz += dz / l * o.knock; }
    return 'hit';
  }
  damage(att, def, dmg, type = 'phys', o = {}) {
    if (!def.alive || dmg <= 0) return;
    if (type === 'phys') { const a = (def.armour ? ITEM[def.armour.id].armour : 0) + (def.perks.armour ? 0.08 : 0); dmg *= 1 - a; }
    if ((type === 'fire' && def.wards.fire > 0) || (type === 'thunder' && def.wards.thunder > 0)) dmg *= 0.5;
    if (def.kind === 'human' && type !== 'zone' && type !== 'drown' && att !== def) {
      const G = PLAYER_GUARD, cpu = att && att.kind !== 'human'; dmg *= !att || cpu ? (att?.boss ? G.boss : G.bot) : G.human;
      if (cpu) { // no being held down blow after blow by a crowd
        if (o.down) { if (this.t - (def.lastDownT ?? -99) < G.downGap) o = { ...o, down: false }; else def.lastDownT = this.t; }
        if (!o.down) { if (this.t - (def.lastStunT ?? -99) < G.stunGap) o = { ...o, noStun: true }; else def.lastStunT = this.t; }
      }
    }
    def.hp -= dmg; if (att) { att.dmg += dmg; def.lastHitBy = att.id; if (att !== def) att.astra = Math.min(ASTRA_MAX, att.astra + dmg * 1.25); }
    if (type !== 'zone' && type !== 'drown') def.astra = Math.min(ASTRA_MAX, def.astra + dmg * 0.55);
    if (def.act?.type === 'heal') { def.act = null; }
    this.cancelChannel(def);
    if (type !== 'zone' && type !== 'drown') { if (!def.blocking && !o.noStun) { def.stun = Math.max(def.stun, o.down ? 0.9 : o.heavyHit ? 0.4 : 0.2); if (o.down && !def.boss) { def.downT = 1.05; def.act = null; } else if (o.down && def.boss) def.stun = 0.45; } this.ev('hit', { pid: def.id, by: att?.id, dmg: Math.round(dmg), x: def.x, y: def.y, z: def.z, el: type, fam: o.fam, down: !!o.down, big: !!(o.down || o.big), heavy: !!(o.heavyHit || o.fin), melee: !!o.melee, combo: o.combo || 0, blocked: !!def.blocking }); }
    if (def.hp <= 0) this.kill(def, att || this.players.find((q) => q.id === def.lastHitBy), type);
  }
  kill(p, killer, how) {
    if (!p.alive) return;
    if (p.ride != null) this.dismount(p);
    p.alive = false; p.hp = 0; p.act = null; p.channel = null; p.state = 'dead';
    p.place = this.players.filter((q) => q.alive && !q.boss).length + (p.boss ? 0 : 1);
    if (killer && killer !== p) killer.kills++;
    this.ev('kill', { pid: p.id, by: killer?.id, how, place: p.place });
    this.feed.unshift({ t: this.t, a: killer?.name || (how === 'zone' ? 'The barrier' : how === 'drown' ? 'The waters' : ''), b: p.name, w: killer ? (this.weapon(killer) ? ITEM[this.weapon(killer).id].fam : 'fists') : how });
    this.feed.length = Math.min(this.feed.length, 6);
    // drop everything as loot around the body
    const drop = [...p.weapons.filter(Boolean), p.shield, p.relic, p.armour].filter(Boolean);
    if (p.boss) { for (const id of LOOT_TABLES.boss) if (!this.uniques.has(id)) { this.uniques.add(id); drop.push(this.makeItem(id)); break; } drop.push(this.makeItem('vial'), this.makeItem('arrows_el')); }
    if (p.arrows) drop.push({ id: 'arrows', qty: p.arrows }); if (p.vial) drop.push(this.makeItem('vial')); if (p.herb) drop.push(this.makeItem('herb'));
    if (p.mudra) drop.push({ id: 'mudra', qty: p.mudra });
    drop.forEach((it, i) => { const a = i / drop.length * TAU; this.dropItem(it, p.x + Math.cos(a) * 1.4, p.z + Math.sin(a) * 1.4); });
    p.weapons = [null, null]; p.shield = p.relic = p.armour = null; p.arrows = p.arrowsEl = p.mudra = p.vial = p.herb = 0;
  }
  checkWin() {
    if (this.over) return;
    const alive = this.players.filter((p) => p.alive && !p.boss);
    if (alive.length <= 1 && this.phase !== 'plane') { this.over = true; const w = alive[0]; if (w) w.place = 1; this.ev('win', { pid: w?.id }); }
  }

  // ---------------------------------------------------------------- projectiles
  shoot(p, o) {
    const pr = { id: this.projId++, owner: p.id, x: p.x + Math.sin(p.aimYaw) * 0.8, y: p.y + 1.4, z: p.z + Math.cos(p.aimYaw) * 0.8, ox: p.x, oz: p.z, dist: 0, hitSet: new Set(), back: false, ...o };
    this.proj.push(pr); this.ev('shoot', { pid: p.id, ptype: o.type });
  }
  stepProj(dt) {
    const map = this.map;
    this.proj = this.proj.filter((pr) => {
      const owner = this.players.find((q) => q.id === pr.owner);
      if (pr.returns && pr.back) { if (!owner || !owner.alive) return false; const dx = owner.x - pr.x, dy = owner.y + 1.3 - pr.y, dz = owner.z - pr.z, d = Math.hypot(dx, dy, dz); if (d < 1) return false; const sp = Math.hypot(pr.vx, pr.vz) || 30; pr.vx = dx / d * sp; pr.vy = dy / d * sp; pr.vz = dz / d * sp; }
      pr.vy -= (pr.grav || 0) * dt;
      const steps = 3;
      for (let s = 0; s < steps; s++) {
        const sx = pr.vx * dt / steps, sy = pr.vy * dt / steps, sz = pr.vz * dt / steps;
        pr.x += sx; pr.y += sy; pr.z += sz; pr.dist += Math.hypot(sx, sy, sz);
        if (pr.dist > pr.range) { if (pr.returns && !pr.back) { pr.back = true; pr.hitSet.clear(); } else { if (pr.thrown) this.landThrown(pr); return false; } }
        if (!map.inBounds(pr.x, pr.z) || pr.y < map.terrain(pr.x, pr.z) - 0.2) { this.ev('impact', { x: pr.x, y: pr.y, z: pr.z, ptype: pr.type }); if (pr.returns && !pr.back) { pr.back = true; continue; } if (pr.thrown) this.landThrown(pr); return false; }
        if (this.solidAt(pr.x, pr.z, pr.y)) { this.ev('impact', { x: pr.x, y: pr.y, z: pr.z, ptype: pr.type }); if (pr.returns && !pr.back) { pr.back = true; continue; } if (pr.thrown) this.landThrown(pr); return false; }
        for (const o of this.players) {
          if (!o.alive || o.id === pr.owner || o.state !== 'ground' || pr.hitSet.has(o.id)) continue;
          const dx = o.x - pr.x, dz = o.z - pr.z, dy = o.y + 1.1 - pr.y;
          if (dx * dx + dz * dz < 0.55 && Math.abs(dy) < 1.2) {
            pr.hitSet.add(o.id);
            const r = this.hit(owner, o, pr.dmg, { proj: true, el: pr.el, knock: pr.down ? 6 : 2, down: !!pr.down, big: !!pr.down, fam: pr.type });
            if (r === 'reflect') { pr.owner = o.id; pr.vx *= -1; pr.vz *= -1; pr.dist = 0; pr.hitSet.clear(); continue; }
            if (pr.el === 'fire' && r === 'hit') o.burn = { t: 3, by: owner?.id };
            if (pr.pierce > 0) { pr.pierce--; continue; }
            if (pr.returns) { if (!pr.back) { pr.back = true; pr.hitSet.clear(); } continue; }
            if (pr.thrown) { pr.vx *= -0.15; pr.vz *= -0.15; this.landThrown(pr); }
            return false;
          }
        }
      }
      return true;
    });
    // burning
    for (const p of this.players) if (p.alive && p.burn) { p.burn.t -= dt; this.damage(this.players.find((q) => q.id === p.burn.by), p, 4 * dt, 'fire'); if (p.burn?.t <= 0) p.burn = null; }
  }

  // ---------------------------------------------------------------- relics (telegraphed, cooldowns)
  // ---------------------------------------------------------------- warrior Special (U) and Astra (I)
  sig(p) { return SIGNATURES[p.defId] || SIGNATURES.suryaveer; }
  useSpecial(p) {
    const S = this.sig(p).special;
    if (p.act || p.stun > 0 || p.downT > 0 || p.swim) return;
    if (p.spCd > 0) { this.ev('msg', { pid: p.id, msg: `${S.name} ready in ${Math.ceil(p.spCd)} s`, quiet: true }); return; }
    if (p.sanct) { this.ev('msg', { pid: p.id, msg: 'Sanctuary: no fighting here', quiet: true }); return; }
    p.spCd = S.cd; this.cancelChannel(p); p.blocking = false;
    p.act = { type: 'special', kind: S.kind, pose: S.pose, t: 0, wind: S.wind, dur: S.dur, done: false, slow: 0.2, root: S.kind !== 'dashCut', hitSet: new Set() };
    if (S.kind === 'dashCut' || S.kind === 'shadowStep') p.iframes = Math.max(p.iframes, S.wind + 0.3);
    this.ev('special', { pid: p.id, name: S.name, kind: S.kind, x: p.x, z: p.z, yaw: p.aimYaw, tele: S.wind });
  }
  useAstra(p) {
    const S = this.sig(p).astra;
    if (p.act || p.stun > 0 || p.downT > 0 || p.swim) return;
    if (p.astra < ASTRA_MAX) { this.ev('msg', { pid: p.id, msg: `Astra charging: ${Math.floor(p.astra)}%`, quiet: true }); return; }
    if (p.sanct) { this.ev('msg', { pid: p.id, msg: 'Sanctuary: no fighting here', quiet: true }); return; }
    p.astra = 0; this.cancelChannel(p); p.blocking = false; p.iframes = Math.max(p.iframes, S.wind + 0.2);
    const tgt = this.astraTarget(p, S);
    p.act = { type: 'astra', kind: S.kind, pose: S.pose, t: 0, wind: S.wind, dur: S.dur, done: false, slow: 0, root: true, tx: tgt.x, tz: tgt.z, tick: 0, n: 0 };
    this.ev('astra', { pid: p.id, name: S.name, kind: S.kind, x: tgt.x, z: tgt.z, tele: S.wind, r: S.r });
  }
  astraTarget(p, S) {
    let best = null, bd = (S.r || 12) + 14;
    for (const o of this.players) { if (o === p || !o.alive || o.state !== 'ground') continue; const d = Math.hypot(o.x - p.x, o.z - p.z); if (d < bd && Math.abs(wrap(Math.atan2(o.x - p.x, o.z - p.z) - p.aimYaw)) < 1.2) { bd = d; best = o; } }
    if (best) return { x: best.x, z: best.z, foe: best };
    const d = Math.min(18, p.input.aimDist || 14); return { x: p.x + Math.sin(p.aimYaw) * d, z: p.z + Math.cos(p.aimYaw) * d };
  }
  foesNear(p, x, z, r) { return this.players.filter((o) => o !== p && o.alive && o.state === 'ground' && Math.hypot(o.x - x, o.z - z) < r); }
  runSignature(p, A, dt) {
    const fx = Math.sin(p.aimYaw), fz = Math.cos(p.aimYaw);
    if (A.type === 'special') {
      const S = this.sig(p).special;
      if (A.kind === 'dashCut') { // a lightning dash that cuts everyone on the way
        if (!A.dash && A.t >= A.wind) A.dash = { dx: fx, dz: fz, sp: S.range / 0.28, t: A.wind + 0.28 };
        if (A.dash && A.t < A.dash.t) for (const o of this.foesNear(p, p.x, p.z, 1.9)) if (!A.hitSet.has(o.id)) { A.hitSet.add(o.id); this.hit(p, o, S.dmg, { knock: 4, melee: true, big: true }); }
        return;
      }
      if (A.done || A.t < A.wind) return; A.done = true;
      if (A.kind === 'fireArrow') this.shoot(p, { type: 'fireArrow', dmg: S.dmg, el: 'fire', vx: fx * 52, vy: Math.sin(p.aimPitch) * 52 + (p.input.aim ? 0 : 1), vz: fz * 52, range: S.range, grav: 4, down: true });
      else if (A.kind === 'sunDisc') this.shoot(p, { type: 'chakra', dmg: S.dmg, el: 'fire', vx: fx * 34, vy: 0, vz: fz * 34, range: S.range, returns: true, grav: 0, pierce: 2 });
      else if (A.kind === 'cyclone') this.shoot(p, { type: 'cyclone', dmg: S.dmg, vx: fx * 16, vy: 0, vz: fz * 16, range: S.range, grav: 0, pierce: 4, down: true });
      else if (A.kind === 'slamWave') { for (let i = 0; i < 4; i++) this.marks.push({ kind: 'quake', x: p.x + fx * (2 + i * 2.6), z: p.z + fz * (2 + i * 2.6), t: i * 0.09, r: 2.6, dmg: S.dmg, by: p.id, down: true, knock: 6 }); }
      else if (A.kind === 'shadowStep') { // vanish, reappear behind the nearest foe ahead and stab
        const t = this.astraTarget(p, { r: S.range - 14 + 0.1 });
        const foe = t.foe && Math.hypot(t.foe.x - p.x, t.foe.z - p.z) < S.range ? t.foe : null;
        const from = { x: p.x, z: p.z };
        if (foe) { const bx = foe.x + Math.sin(foe.yaw) * -1.4, bz = foe.z + Math.cos(foe.yaw) * -1.4; if (!this.solidAt(bx, bz)) { p.x = bx; p.z = bz; } p.yaw = p.aimYaw = Math.atan2(foe.x - p.x, foe.z - p.z); this.hit(p, foe, S.dmg, { knock: 5, down: true, melee: true, unblockable: true }); }
        else { const nx = p.x + fx * 7, nz = p.z + fz * 7; if (!this.solidAt(nx, nz) && this.map.zoneAt(nx, nz) !== Z.WATER) { p.x = nx; p.z = nz; } }
        this.ev('blink', { pid: p.id, x0: from.x, z0: from.z, x: p.x, z: p.z });
      }
      return;
    }
    // Astra
    const S = this.sig(p).astra;
    if (A.t < A.wind) return;
    if (A.kind === 'arrowRain') { if (!A.done) { A.done = true; for (let i = 0; i < S.n; i++) { const a = this.rnd() * TAU, r = i ? this.rnd() * S.spread : 0; this.marks.push({ kind: 'rain', x: A.tx + Math.cos(a) * r, z: A.tz + Math.sin(a) * r, t: 0.25 + i * 0.1, r: S.r, dmg: S.dmg, by: p.id, el: 'fire', down: i % 3 === 0, knock: 2 }); } } return; }
    if (A.kind === 'quake') { if (!A.done) { A.done = true; this.marks.push({ kind: 'quake', x: p.x, z: p.z, t: 0, r: S.r, dmg: S.dmg, by: p.id, down: true, knock: 10, big: true }); this.marks.push({ kind: 'quake', x: p.x, z: p.z, t: 0.35, r: S.r * 1.3, dmg: S.dmg * 0.35, by: p.id, down: false, knock: 5 }); } return; }
    if (A.kind === 'sunBeam') { if (!A.done) { A.done = true; const L = S.r; for (const o of this.players) { if (o === p || !o.alive || o.state !== 'ground') continue; const dx = o.x - p.x, dz = o.z - p.z, along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx); if (along > 0 && along < L && side < 2.4) this.hit(p, o, S.dmg, { el: 'fire', knock: 8, down: true, unblockable: true, big: true }); } this.ev('beam', { pid: p.id, x: p.x, z: p.z, dx: fx, dz: fz, len: L }); } return; }
    if (A.kind === 'tornado') { A.tick -= dt; if (A.tick <= 0 && A.t < A.dur - 0.2) { A.tick = 0.3; this.marks.push({ kind: 'storm', x: p.x, z: p.z, t: 0, r: S.r, dmg: S.dmg, by: p.id, pull: 5, knock: 0, down: false }); } return; }
    if (A.kind === 'thousandCuts' || A.kind === 'clones') { // blink to each foe in turn
      A.tick -= dt; if (A.tick > 0 || A.n >= S.n) return; A.tick = A.kind === 'clones' ? 0.22 : 0.3;
      const foes = this.foesNear(p, p.x, p.z, S.r).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      const foe = foes[A.n % Math.max(1, foes.length)]; A.n++;
      if (!foe) return;
      const from = { x: p.x, z: p.z }, a = this.rnd() * TAU;
      if (A.kind === 'thousandCuts') { const bx = foe.x + Math.cos(a) * 1.3, bz = foe.z + Math.sin(a) * 1.3; if (!this.solidAt(bx, bz)) { p.x = bx; p.z = bz; } p.yaw = p.aimYaw = Math.atan2(foe.x - p.x, foe.z - p.z); }
      for (let k = 0; k < (A.kind === 'thousandCuts' ? 2 : 1); k++) this.hit(p, foe, S.dmg, { knock: 3, down: A.n >= S.n, unblockable: true, melee: true, big: true });
      this.ev('blink', { pid: p.id, x0: from.x, z0: from.z, x: A.kind === 'clones' ? foe.x + Math.cos(a) * 1.3 : p.x, z: A.kind === 'clones' ? foe.z + Math.sin(a) * 1.3 : p.z, clone: A.kind === 'clones' });
    }
  }
  useRelic(p) {
    if (!p.relic || p.relicCd > 0 || p.act || p.stun > 0) { if (p.relic && p.relicCd > 0) this.ev('msg', { pid: p.id, msg: `${ELEMENTS[ITEM[p.relic.id].el].power} ready in ${Math.ceil(p.relicCd)} s`, quiet: true }); return; }
    const it = ITEM[p.relic.id], E = ELEMENTS[it.el];
    p.relicCd = E.cd;
    let tx = p.x, tz = p.z;
    if (it.el === 'thunder') { const d = Math.min(E.range, Math.max(6, p.input.aimDist || 18)); tx = p.x + Math.sin(p.aimYaw) * d; tz = p.z + Math.cos(p.aimYaw) * d; }
    let dx = p.input.mx, dz = p.input.mz; const l = Math.hypot(dx, dz); if (l < 0.1) { dx = Math.sin(p.aimYaw); dz = Math.cos(p.aimYaw); } else { dx /= l; dz /= l; }
    p.act = { type: 'relic', el: it.el, t: 0, wind: E.tele, dur: E.tele + (it.el === 'wind' ? 0.45 : 0.35), done: false, tx, tz, dx, dz, root: it.el !== 'wind', slow: 0.3 };
    if (it.el === 'wind') p.iframes = 0.5;
    this.ev('relic', { pid: p.id, el: it.el, x: tx, z: tz, tele: E.tele, r: E.radius || 3 });
    if (p.relic.charges != null) { p.relic.charges--; if (p.relic.charges <= 0) { this.ev('msg', { pid: p.id, msg: `${it.name} is spent` }); p.relic = null; } }
  }
  resolveRelic(p, A) {
    const E = ELEMENTS[A.el];
    if (A.el === 'fire') { for (const o of this.players) if (o !== p && o.alive && Math.hypot(o.x - p.x, o.z - p.z) < E.radius) { this.hit(p, o, E.dmg, { el: 'fire', knock: 5, unblockable: false }); if (o.alive) o.burn = { t: 2, by: p.id }; } this.ev('flame', { x: p.x, z: p.z, r: E.radius }); }
    if (A.el === 'water') { p.buffs.heal += E.heal; p.buffs.swim = 8; this.ev('tide', { pid: p.id }); }
    if (A.el === 'wind') { p.act = { type: 'dash', t: 0, dur: E.dash / 34, dx: A.dx, dz: A.dz, slow: 1 }; for (const o of this.players) if (o !== p && o.alive && Math.hypot(o.x - p.x - A.dx * 6, o.z - p.z - A.dz * 6) < 7) { o.vx += -A.dz * 12; o.vz += A.dx * 12; o.stun = 0.4; } }
    if (A.el === 'thunder') {
      const strikes = p.relic?.id === 'relic_mythic' || A.mythic ? 3 : 1;
      for (let i = 0; i < strikes; i++) this.marks.push({ x: A.tx + (i ? (this.rnd() - 0.5) * 6 : 0), z: A.tz + (i ? (this.rnd() - 0.5) * 6 : 0), t: i * 0.5, r: E.radius, dmg: E.dmg, by: p.id });
    }
  }
  stepMarks(dt) {
    this.marks = this.marks.filter((m) => {
      m.t -= dt; if (m.t > 0) return true;
      const by = this.players.find((q) => q.id === m.by), kind = m.kind || 'bolt';
      for (const o of this.players) if (o !== by && o.alive && o.state === 'ground' && Math.hypot(o.x - m.x, o.z - m.z) < m.r) {
        if (m.pull) { const dx = m.x - o.x, dz = m.z - o.z, l = Math.hypot(dx, dz) || 1; o.vx += dx / l * m.pull; o.vz += dz / l * m.pull; }
        this.hit(by, o, m.dmg, { el: m.el || (kind === 'bolt' ? 'thunder' : 'phys'), unblockable: kind !== 'quake' || m.big, knock: m.knock ?? 3, down: m.down ?? kind === 'bolt', big: true });
      }
      if (kind === 'bolt') this.ev('bolt', { x: m.x, z: m.z, r: m.r }); else this.ev('mark', { kind, x: m.x, z: m.z, r: m.r, big: m.big, pid: m.by });
      return false;
    });
  }
  useHeal(p) {
    if (p.act || p.stun > 0) return;
    let id = null;
    if (p.hp < p.maxHp - 5) id = p.hp < 50 && p.vial ? 'vial' : p.herb ? 'herb' : p.vial ? 'vial' : null;
    if (!id && p.st < p.maxSt * 0.6 && p.tonic) id = 'tonic';
    if (!id) { this.ev('msg', { pid: p.id, msg: p.hp >= p.maxHp - 5 ? 'Already at full health' : 'No healing items', quiet: true }); return; }
    p[id]--; const it = ITEM[id];
    p.act = { type: 'heal', item: id, t: 0, dur: it.time, slow: 0.5 }; this.ev('healStart', { pid: p.id, item: id });
  }

  // ---------------------------------------------------------------- objectives (interact)
  nearestObjective(p, r = 4.5) { let best = null, bd = r; for (const o of this.map.objectives) { if (o.disabled) continue; const d = Math.hypot(o.x - p.x, o.z - p.z); if (d < bd) { bd = d; best = o; } } return best; }
  interact(p, objId, extra) {
    const o = this.map.objectives[objId]; if (!o || o.disabled || !p.alive || p.state !== 'ground' || Math.hypot(o.x - p.x, o.z - p.z) > 6) return;
    const key = o.type + o.id, S = this.objState, once = (k) => { const kk = key + ':' + (k ?? p.id); if (S[kk]) return false; S[kk] = 1; return true; };
    const say = (msg) => this.ev('msg', { pid: p.id, msg });
    const reward = (pool, risk) => { const id = this.rollItem(pool, risk); if (id) { const r = this.give(p, this.makeItem(id)); if (r.drop) this.dropItem(r.drop, p.x + 1, p.z); this.ev('pick', { pid: p.id, item: id, msg: r.msg }); } };
    const poi = this.map.pois[o.poi];
    switch (o.type) {
      case 'vault': { // underground route to the paired vault
        const pair = this.map.tunnels.find((t) => t.includes(o.id)); if (!pair) return say('This vault is sealed');
        const to = this.map.objectives[pair[0] === o.id ? pair[1] : pair[0]];
        p.x = to.x + 1.5; p.z = to.z + 1.5; p.y = this.map.ground(p.x, p.z); this.ev('tunnel', { pid: p.id, to: to.id }); say(`Through the tunnels to ${this.map.pois[to.poi].name}`);
        if (once('loot')) reward('metro', poi.risk + 1);
        break;
      }
      case 'lookout': if (!once()) return say('You already scouted from here'); p.channel = { type: 'lookout', t: 0, dur: 3, obj: o.id }; say('Scouting from the watchtower…'); break;
      case 'forge': {
        const w = this.weapon(p); if (!w) return say('Hold a weapon to upgrade it');
        const it = ITEM[w.id], next = upgradeOf(it); const C = LOOT_RULES.upgradeCost;
        if (!next) return say(`${it.name} cannot be improved at a forge`);
        if (p.frag < C.fragments || p.ore < C.ore) return say(`Upgrade needs ${C.fragments} fragments and ${C.ore} star iron (you have ${p.frag} and ${p.ore})`);
        p.channel = { type: 'forge', t: 0, dur: 4, obj: o.id, slot: p.cur, to: next.id }; say(`Forging ${next.name}… stay at the anvil`); break;
      }
      case 'trade': {
        const tr = TRADES[extra?.i ?? -1]; if (!tr) { this.ev('tradeMenu', { pid: p.id, obj: o.id }); return; }
        for (const k in tr.give) if ((p[k] || 0) < tr.give[k]) return say(`Not enough ${k === 'mudra' ? 'mudras' : k}`);
        for (const k in tr.give) p[k] -= tr.give[k];
        const r = this.give(p, this.makeItem(tr.get)); if (r.drop) this.dropItem(r.drop, p.x + 1, p.z); this.ev('pick', { pid: p.id, item: tr.get, msg: 'Bought ' + r.msg }); break;
      }
      case 'lore': this.ev('lore', { pid: p.id, poi: o.poi }); if (once()) { p.hp = Math.min(p.maxHp, p.hp + 15); say('The sanctuary steadies you (+15 health)'); } break;
      case 'altar': this.ev('lore', { pid: p.id, poi: o.poi, gurukul: true }); break;
      case 'trial': {
        const tr = S[key]; if (tr && this.t < tr.until) return say('A trial is already under way here');
        if (S[key + ':' + p.id]) return say('You have passed this trial');
        const dummies = this.map.structures.filter((s) => s.k === 'dummy' && s.poi === o.poi).map((s) => ({ x: s.x, z: s.z, hit: false }));
        if (!dummies.length) return say('The training ground is in ruins');
        S[key] = { pid: p.id, until: this.t + 14, dummies, obj: o.id, poi: o.poi }; say(`Trial: strike all ${dummies.length} training posts within 14 seconds!`); break;
      }
      case 'agni': // risk/reward: hold the flame while the braziers flare
        if (!once()) return say('The Agni flame has already chosen you');
        p.channel = { type: 'agni', t: 0, dur: 3.5, obj: o.id, tick: 0 }; say('Holding the Agni flame… the braziers flare!'); break;
      case 'herbs': if (!once()) return say('You already gathered herbs in this forest'); p.channel = { type: 'herbs', t: 0, dur: 2, obj: o.id }; say('Gathering herbs…'); break;
      case 'pool': if (!once('pool')) return say('The spirit pool is still'); reward('water', 3); say('The sacred waters answer you'); break;
      case 'armoury': if (!once()) return say('You already took your pick of the armoury'); reward('railway', poi.risk + 1); break;
      case 'heal': say('Rest here: the cave slowly restores health'); break;
      case 'boss': say('The Guardian defends the colosseum. Defeat it for a mythic reward.'); break;
    }
  }
  runChannel(p, dt) {
    const c = p.channel; c.t += dt;
    if (c.type === 'agni') { c.tick += dt; if (c.tick > 1) { c.tick = 0; if (this.authority) this.damage(null, p, 6, 'fire'); this.ev('flame', { x: p.x, z: p.z, r: 2 }); } }
    if (!this.authority) { if (c.t >= c.dur) p.channel = null; return; }
    if (c.t < c.dur) return;
    p.channel = null;
    const o = this.map.objectives[c.obj], say = (msg) => this.ev('msg', { pid: p.id, msg });
    if (c.type === 'lookout') { p.reveal = 25; say('From the watchtower you spot every warrior nearby (25 s)'); }
    if (c.type === 'forge') { const w = p.weapons[c.slot]; if (w) { const C = LOOT_RULES.upgradeCost; p.frag -= C.fragments; p.ore -= C.ore; p.weapons[c.slot] = this.makeItem(c.to); say(`Forged: ${ITEM[c.to].name}`); this.ev('forged', { pid: p.id }); } }
    if (c.type === 'agni') { const r = this.give(p, this.makeItem(this.rnd() < 0.5 ? 'relic_fire' : 'arrows_el')); if (r.drop) this.dropItem(r.drop, p.x + 1, p.z); say('Agni rewards your courage: ' + r.msg); }
    if (c.type === 'herbs') { p.herb += 2; say('+2 healing herbs'); }
    void o;
  }
  cancelChannel(p) { if (p.channel) { p.channel = null; this.ev('msg', { pid: p.id, msg: 'Interrupted', quiet: true }); } }
  // gurukul trial completion
  stepTrials() {
    for (const k in this.objState) {
      const tr = this.objState[k]; if (!tr || !tr.dummies) continue;
      if (this.t > tr.until) { this.objState[k] = null; this.ev('msg', { pid: tr.pid, msg: 'Trial failed: out of time' }); continue; }
      if (tr.dummies.every((d) => d.hit)) {
        this.objState[k] = null; this.objState[k + ':' + tr.pid] = 1;
        const p = this.players.find((q) => q.id === tr.pid); if (!p) continue;
        const id = this.rollItem('school', 4); const r = this.give(p, this.makeItem(id)); this.ev('pick', { pid: p.id, item: id, msg: 'Trial passed! ' + r.msg });
      }
    }
  }
}
function upgradeOf(it) { const order = ['common', 'rare', 'epic']; const i = order.indexOf(it.tier); if (i < 0 || i >= 2) return null; return Object.values(ITEM).find((x) => x.fam === it.fam && x.tier === order[i + 1] && !x.unique) || null; }
export function blankInput() { return { mx: 0, mz: 0, aimDist: 18, aim: false, light: false, heavy: false, block: false, dodge: false, jump: false, special: false, astra: false, relic: false, heal: false, swap: false }; }

// ---------------------------------------------------------------- CPU warriors
class BotBrain {
  constructor(sim, p, skill) {
    this.s = sim; this.p = p; this.skill = skill; this.t = 0; this.target = null; this.goal = null; this.stuckT = 0; this.last = { x: 0, z: 0 }; this.detour = 0; this.detourDir = 1;
    const sp = sim.map.spawns; this.drop = sp.length ? sp[Math.floor(sim.rnd() * sp.length)] : { x: 0, z: 0 };
    this.dropAt = 0.15 + sim.rnd() * 0.75; // fraction of the flight
    this.strafe = sim.rnd() < 0.5 ? 1 : -1;
  }
  think(dt) {
    const s = this.s, p = this.p, I = p.input;
    this.t -= dt;
    if (p.state === 'plane') { const pp = s.planePos(); const d = Math.hypot(pp.x - this.drop.x, pp.z - this.drop.z); if (d < 120 || s.flight.t * PLANE_SPEED / s.flight.len > this.dropAt + 0.2) I.jump = true; return; }
    if (p.state === 'fall') { this.steer(this.drop.x, this.drop.z, 1); return; }
    if (this.t > 0) { this.move(dt); return; }
    this.t = 0.12 + (1 - this.skill) * 0.2;
    // perception
    let foe = null, fd = Infinity;
    for (const o of s.players) {
      if (o === p || !o.alive || o.state !== 'ground' || o.sanct) continue;
      if (p.boss && o.boss) continue;
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      const range = p.boss ? (Math.hypot(o.x - p.home.x, o.z - p.home.z) < p.home.r ? 60 : 0) : o.inForest && !o.act ? 16 : s.zone.stage >= 4 ? 110 : 64; // warriors seek each other out: more fights, less wandering
      if (d >= range || d >= fd) continue;
      if (o.kind === 'human' && !p.boss && s.hunters(o, p) >= PLAYER_GUARD.gang) continue; // enough of them on that player already
      fd = d; foe = o;
    }
    if (p.sanct) foe = null;
    this.foe = foe; this.fd = fd;
    const st = s.stats(p), armed = !!s.weapon(p);
    // survival first: heal when safe, leave the barrier
    if (p.hp < 45 && (p.herb || p.vial) && (!foe || fd > 14) && !p.act) I.heal = true;
    const out = !s.inZone(p.x, p.z), to = s.zone.to, nextOut = to && Math.hypot(p.x - to.x, p.z - to.z) > to.r * 0.9;
    if (p.boss) { this.goal = foe ? null : p.home; }
    else if (out || (nextOut && s.zoneTimer() < 35)) this.goal = { x: to ? to.x : s.zone.x, z: to ? to.z : s.zone.z, why: 'zone' };
    else if (!armed || !foe) { const l = this.findLoot(); this.goal = l ? { x: l.x, z: l.z, lid: l.lid, why: 'loot' } : this.goal?.why === 'roam' && Math.hypot(this.goal.x - p.x, this.goal.z - p.z) > 6 ? this.goal : this.roam(); }
    else this.goal = null;
    // fight
    if (foe && (armed || fd < 4) && !(out && fd > 10)) {
      this.combat(foe, fd, st);
    } else { I.block = false; }
    if (this.goal?.lid && Math.hypot(this.goal.x - p.x, this.goal.z - p.z) < 2.4) { s.pickup(p, this.goal.lid); this.goal = null; }
    if (p.relic && foe && fd < 10 && p.relicCd <= 0 && s.rnd() < 0.3 * this.skill) { p.aimYaw = Math.atan2(foe.x - p.x, foe.z - p.z); I.aimDist = fd; I.relic = true; }
    if (foe && !p.act && !foe.sanct) { // signature moves
      const sg = s.sig(p);
      if (p.astra >= 100 && fd < (sg.astra.r || 10) * 0.8 && s.rnd() < 0.5) { p.aimYaw = Math.atan2(foe.x - p.x, foe.z - p.z); I.astra = true; }
      else if (p.spCd <= 0 && fd < sg.special.range * 0.7 && fd > 1.5 && s.rnd() < 0.12 + this.skill * 0.18) { p.aimYaw = Math.atan2(foe.x - p.x, foe.z - p.z); I.special = true; }
    }
    const other = p.weapons[1 - p.cur]; if (other && (!armed || (foe && (st.kind === 'ranged') !== (fd > 8) && FAMILIES[ITEM[other.id].fam].kind !== st.kind)) && this.s.t > (this.swapT || 0)) { I.swap = true; this.swapT = this.s.t + 2; }
    this.move(dt);
  }
  findLoot() {
    const s = this.s, p = this.p; let best = null, bs = 0;
    for (const l of s.loot.values()) {
      const d = Math.hypot(l.x - p.x, l.z - p.z); if (d > 55) continue;
      const it = ITEM[l.item.id]; let v = 0;
      if (it.fam && it.fam !== 'relic' && it.fam !== 'dhal') { const cur = s.weapon(p); v = !cur ? 10 : TIER[it.tier].rank > TIER[ITEM[cur.id].tier].rank ? 4 : p.weapons[1 - p.cur] ? 0 : 2; }
      else if (it.fam === 'dhal') v = p.shield ? 0 : 3;
      else if (it.fam === 'relic') v = p.relic ? 0 : 3;
      else if (it.kind === 'armour') v = !p.armour || ITEM[p.armour.id].armour < it.armour ? 4 : 0;
      else if (it.kind === 'heal') v = p.herb + p.vial < 4 ? 2 : 0;
      else if (it.kind === 'ammo') v = s.weapon(p) && ITEM[s.weapon(p).id].fam === 'bow' && p.arrows < 30 ? 3 : 0.3;
      else v = 0.4;
      const sc = v / (6 + d);
      if (sc > bs) { bs = sc; best = l; }
    }
    return best;
  }
  roam() {
    const s = this.s, to = s.zone.to || s.zone; const cand = s.map.pois.filter((q) => !q.neutral && !q.excluded && Math.hypot(q.x - to.x, q.z - to.z) < to.r * 0.85);
    const q = cand.length ? cand[Math.floor(s.rnd() * cand.length)] : { x: to.x + (s.rnd() - 0.5) * to.r, z: to.z + (s.rnd() - 0.5) * to.r };
    return { x: q.x + (s.rnd() - 0.5) * 10, z: q.z + (s.rnd() - 0.5) * 10, why: 'roam' };
  }
  combat(foe, d, st) {
    const s = this.s, p = this.p, I = p.input;
    const aim = Math.atan2(foe.x - p.x, foe.z - p.z), err = (1 - this.skill) * 0.25 * (s.rnd() - 0.5);
    p.aimYaw = aim + err; p.aimPitch = Math.atan2(foe.y - p.y, Math.max(1, d)) + (st.kind === 'ranged' ? d * 0.0035 : 0); I.aimDist = d;
    const want = st.kind === 'ranged' ? clamp(st.range * 0.4, 12, 30) : st.range * 0.75;
    this.goal = { x: foe.x - Math.sin(aim) * want + Math.cos(aim) * this.strafe * 3, z: foe.z - Math.cos(aim) * want - Math.sin(aim) * this.strafe * 3, why: 'fight' };
    if (s.rnd() < 0.05) this.strafe *= -1;
    // defend
    // React like a fighter, not a machine: a short, skill-based delay before reading a wind-up.
    const fa = foe.act, react = 0.05 + (1 - this.skill) * 0.16;
    const threat = (fa?.type === 'attack' && fa.t > react && fa.t < fa.wind + 0.05 && d < (s.stats(foe).range || 3) + 1.5) || ((fa?.type === 'special' || fa?.type === 'astra') && fa.t > react && d < 12);
    const whiff = fa?.type === 'attack' && fa.t > fa.wind + 0.08 && !fa.hitAny; // recovering from a miss: punish it
    I.block = false;
    if (threat && p.st > 12 && s.rnd() < this.skill * (p.shield ? 0.85 : 0.45)) I.block = true;
    else if (threat && (fa.heavy || fa.type !== 'attack') && s.rnd() < this.skill * 0.55) I.dodge = true;
    if (p.st < 18 && st.kind !== 'ranged') { this.goal.x -= Math.sin(aim) * 3; this.goal.z -= Math.cos(aim) * 3; } // winded: give ground
    // attack
    if (!I.block && !p.act && p.st > 15) {
      if (st.kind === 'ranged') { if (d < st.range * 0.9 && s.rnd() < 0.35 + this.skill * 0.4) { if (st.ammo && p.arrows + p.arrowsEl <= 0) I.swap = true; else { I.light = s.rnd() > 0.25; I.heavy = !I.light; } } }
      // a spare weapon in the other hand: hurl the bhala or gada at a foe closing in
      else if (d > 7 && d < 17 && s.canThrow(p) && p.weapons[1 - p.cur] && !p.act && p.st > 30 && s.rnd() < 0.06 * this.skill && !s.wallBetween(p.x, p.z, foe.x, foe.z)) I.throw = true;
      else if (d < st.range + 0.6) {
        const chaining = p.combo > 0 && s.t - (p.lastHitT || -9) < 0.7; // keep a landed chain going
        const go = whiff ? 0.9 : chaining ? 0.75 + this.skill * 0.2 : 0.4 + this.skill * 0.4;
        if (s.rnd() < go) { const guardUp = foe.blocking && (st.guardBreak || s.rnd() < 0.5); I.heavy = guardUp || (!chaining && s.rnd() < 0.25); I.light = !I.heavy; }
      }
    }
  }
  steer(x, z, k = 1) { const p = this.p, dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz); if (d < 0.8) { p.input.mx = p.input.mz = 0; return d; } p.input.mx = dx / d * Math.min(1, d / 3) * k; p.input.mz = dz / d * Math.min(1, d / 3) * k; return d; }
  move(dt) {
    const p = this.p, I = p.input, g = this.goal;
    if (!g) { I.mx *= 0.8; I.mz *= 0.8; return; }
    let dx = g.x - p.x, dz = g.z - p.z; const d = Math.hypot(dx, dz);
    if (d < 1) { I.mx = I.mz = 0; return; }
    const wp = this.s.homes && navThrough(this.s.homes, p.x, p.z, g.x, g.z); // rooms: go round by the doors
    if (wp) { dx = wp[0] - p.x; dz = wp[1] - p.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; } else { dx /= d; dz /= d; }
    // avoid deep water unless the goal is across it; detour around obstacles when stuck
    const ahead = this.s.map.deep(p.x + dx * 6, p.z + dz * 6) && !this.s.map.deep(g.x, g.z) && !p.swim;
    if (ahead) { const ox = -dz * this.detourDir, oz = dx * this.detourDir; dx = dx * 0.3 + ox; dz = dz * 0.3 + oz; }
    this.stuckT += dt;
    if (this.stuckT > 0.8) { const moved = Math.hypot(p.x - this.last.x, p.z - this.last.z); if (moved < 1.2 && g.why !== 'fight') { this.detour = 1.2; this.detourDir *= -1; } this.stuckT = 0; this.last = { x: p.x, z: p.z }; }
    if (this.detour > 0) { this.detour -= dt; const ox = -dz * this.detourDir, oz = dx * this.detourDir; dx = dx * (wp ? 0.5 : 0.2) + ox; dz = dz * (wp ? 0.5 : 0.2) + oz; }
    const l = Math.hypot(dx, dz) || 1, k = wp ? 1 : Math.min(1, d / 2.5);
    I.mx = dx / l * k; I.mz = dz / l * k;
    if (!this.foe) p.aimYaw = Math.atan2(dx, dz);
  }
}

export { BotBrain, BOTS };
