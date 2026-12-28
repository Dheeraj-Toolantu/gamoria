// Battle royale presentation: warrior puppets (the roster's own models, re-armed with looted
// weapons), the vimana, loot, projectiles, telegraphs, third-person camera, controls and HUD.
import * as THREE from 'three';
import { byId, ROSTER } from './data.js';
import { Fighter } from './combat.js';
import { BRWorld } from './br_world.js';
import { FAMILIES, ITEM, TIER, ELEMENTS, FEATURE, THEMES, TRADES, weaponStats, LOOT_RULES, SIGNATURES, ASTRA_MAX } from './br_rules.js';
import { PLANE_Y, lobPitch } from './br_sim.js';
import { KEYS, keyName } from './keys.js';
import { Z } from './br_mapgen.js';
import { itemModel, modelPose, itemTag } from './br_items.js';
import { VEHICLES, drawVehicleIcon } from './br_vehicles.js';
import { vehicleModel, animateVehicle, disposeVehicle, warmVehicles, WHEEL_R } from './br_vehicle_models.js';
// Warriors are drawn larger than in the arena so they read well on the open battlefield (the
// simulation's reach and hit boxes are unchanged).
export const BR_SIZE = 1.25;

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const V = new THREE.Vector3(), V2 = new THREE.Vector3();
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const SIGCOL = { dhanurdhar: 0xff7a1a, vajra: 0xffc070, twinblade: 0x6ad8ff, suryaveer: 0xffd25a, vayurakshak: 0xbff4ff, chhayaketu: 0x9a5cff };
const ZOOMS = [1.4, 2, 3, 4.5], GLASS = 3; // scope steps; from GLASS on you look through the scope itself
const PUPPETS = [10, 16, 28]; // warriors drawn at once per detail level (the nearest ones)
const kbd = (touch, set, act) => `<kbd>${isTouch ? touch : esc(keyName(set, act))}</kbd>`;
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

// Small line icons per weapon family / item kind (stroke = currentColor).
const ICON = {
  fists: '<circle cx="12" cy="12" r="5"/><path d="M8 9h8"/>',
  sword: '<path d="M5 19L17 7l2-2M14 10l-6 6M6 14l4 4M4 20l2-2"/>',
  gada: '<circle cx="16" cy="8" r="4.5"/><path d="M13 11L5 19"/>',
  dhal: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/>',
  bhala: '<path d="M4 20L17 7M17 7l3-4-4 3z"/>',
  bow: '<path d="M7 3c8 4 8 14 0 18M7 3v18M4 12h15M19 12l-3-2M19 12l-3 2"/>',
  chakra: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/>',
  staff: '<path d="M5 19L19 5M4 17l3 3M17 4l3 3"/>',
  relic: '<path d="M12 3l6 9-6 9-6-9z"/><path d="M12 8l2.5 4L12 16l-2.5-4z"/>',
  armour: '<path d="M6 5l6-2 6 2v6c0 5-3 8-6 10-3-2-6-5-6-10z"/>',
  heal: '<path d="M12 6v12M6 12h12"/>', stam: '<path d="M13 3L6 13h5l-1 8 7-10h-5z"/>', ammo: '<path d="M4 20L18 6M15 5l4-1-1 4M7 21l-3-1 1-3"/>',
  coin: '<circle cx="12" cy="12" r="7"/><path d="M12 8v8M9.5 10h5"/>', mat: '<path d="M6 9l6-5 6 5-2 9H8z"/>', scroll: '<path d="M6 5h11a2 2 0 010 4H8v10H6a2 2 0 010-4h11"/>', ward: '<circle cx="12" cy="12" r="8"/><path d="M12 7v10M8 12h8"/>',
};
const icon = (k, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k] || ICON.relic}</svg>`;
const kindOf = (it) => (it.fam && it.fam !== 'relic' ? it.fam : it.fam === 'relic' ? 'relic' : it.kind);
export function itemLine(id) {
  const it = ITEM[id], t = TIER[it.tier], f = FAMILIES[it.fam];
  let d = f ? f.role : it.desc || { armour: `Reduces damage by ${Math.round((it.armour || 0) * 100)}%`, heal: `Restores ${it.heal} health`, stam: 'Restores all stamina', ammo: 'Arrows for bows', coin: 'Trade at a royal bazaar', mat: 'Crafting material for the forge', ward: `Halves ${it.el} damage for 90 s` }[it.kind] || '';
  if (it.sig) d = it.sig;
  if (it.fam === 'relic') d = `${ELEMENTS[it.el].power}: ${ELEMENTS[it.el].desc}` + (it.charges ? ` (${it.charges} charges)` : '');
  return { name: it.name, tier: t, desc: d, kind: kindOf(it) };
}

// ------------------------------------------------------------------ lore for discoveries
const LORE = {
  worship: 'An old place of quiet. Warriors lay down their weapons here; no blow can land inside the stones. Carvings tell of the first battle for these lands.',
  school: 'A warriors’ gurukul. Strike every training post within the time to earn an ability scroll.',
  railway: 'Once a gathering hall for caravans, now an armoury where weapons and armour lie on the racks.',
  metro: 'A sealed weapon vault. Its tunnels lead far underground to another vault.',
};

export class BRView {
  constructor(game, sim, map, opts) {
    this.g = game; this.sim = sim; this.map = map; this.opts = opts;
    this.scene = game.scene; this.cam = game.camera;
    warmVehicles((game.q?.detail ?? 1) < 1);
    this.world = new BRWorld(this.scene, map, game.q, { dayCycle: game.save.settings.brDay !== false });
    this.world.hooks = { lightning: (L) => this.onLightning(L) };
    game.brStep = (f, k) => this.stepSound(f, k);
    game.brStage = this.world; game.applyGrade?.();
    this.puppets = new Map(); this.projMeshes = new Map(); this.decals = []; this.vehMeshes = new Map();
    this.local = sim.players.find((p) => p.local);
    this.camYaw = Math.atan2(sim.flight.dx, sim.flight.dz); this.camPitch = 0.22; this.camDist = 6.2; this.camPos = new THREE.Vector3(0, PLANE_Y + 10, 0);
    this.prevBtn = {}; this.t = 0; this.discovered = new Set(); this.mapMarker = null;
    this.buildPlane(); this.buildLootPool(); this.buildGlider();
    // Lock-on marker under the foe your attacks will snap to.
    this.lockRing = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.95, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff4a4a, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false })); this.lockRing.renderOrder = 4; this.lockRing.visible = false; this.scene.add(this.lockRing);
    // Aiming scope: the path of a throw, a ring where it lands, and the current state.
    this.scope = { on: false, k: 0, zoom: game.save.settings.scopeZoom || 2, tap: false, foe: null, dist: 0 }; this.sight = new Map();
    this.arc = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(60 * 3), 3)), new THREE.PointsMaterial({ color: 0xffe27a, size: 5, sizeAttenuation: false, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false })); this.arc.frustumCulled = false; this.arc.visible = false;
    this.arcRing = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.75, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false, toneMapped: false })); this.arcRing.renderOrder = 6; this.arcRing.visible = false; this.scene.add(this.arc, this.arcRing);
    game.input.brMode = true;
    this.bindControls();
    this.cam.far = 2600; this.cam.updateProjectionMatrix();
    this.bindHud();
  }
  dispose() {
    for (const pp of this.puppets.values()) pp.f.dispose(); this.puppets.clear();
    for (const m of this.projMeshes.values()) this.scene.remove(m); this.projMeshes.clear();
    for (const m of this.vehMeshes.values()) this.scene.remove(m); this.vehMeshes.clear();
    for (const d of this.decals) { this.scene.remove(d.m); d.m.geometry.dispose(); d.m.material.dispose(); }
    this.disposed = true; if (this.g.brStep) this.g.brStep = null; this.cam.fov = 50; this.cam.updateProjectionMatrix(); this.scene.remove(this.plane, this.lootGroup, this.glider, this.lockRing, this.arc, this.arcRing); this.arc.geometry.dispose(); this.g.input.brMode = false; $('#brScope').className = ''; document.body.classList.remove('brscope'); this.world.dispose(); if (this.g.brStage === this.world) { this.g.brStage = null; this.g.applyGrade?.(); }
    this.cam.far = 420; this.cam.updateProjectionMatrix();
    this.unbind?.(); document.exitPointerLock?.();
    $('#brLabels').innerHTML = '';
  }

  // ---------------------------------------------------------------- scene pieces
  buildPlane() { // the vimana: a gilded flying chariot with lotus wings
    const g = new THREE.Group(), gold = new THREE.MeshStandardMaterial({ color: 0xd9a63a, metalness: 0.8, roughness: 0.3 }), red = new THREE.MeshStandardMaterial({ color: 0x9b1c22, roughness: 0.6 }), glow = new THREE.MeshBasicMaterial({ color: 0xffd080, toneMapped: false });
    const hull = new THREE.Mesh(new THREE.CapsuleGeometry(3, 14, 6, 12).rotateX(Math.PI / 2), gold); hull.scale.set(1, 0.6, 1); g.add(hull);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(5, 0.6, 12), red); deck.position.y = 1.6; g.add(deck);
    for (let i = 0; i < 3; i++) { const t = new THREE.Mesh(new THREE.ConeGeometry(1.6 - i * 0.3, 4 - i, 8), gold); t.position.set(0, 3.6 + i * 0.2, -3 + i * 3); g.add(t); }
    for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.SphereGeometry(5, 12, 6, 0, Math.PI), red); w.scale.set(1.6, 0.15, 0.9); w.position.set(s * 7, 0.8, 0); w.rotation.z = s * 0.25; g.add(w); const e = new THREE.Mesh(new THREE.SphereGeometry(1.2, 12, 8), glow); e.position.set(s * 3, -1.4, -6.5); g.add(e); }
    this.plane = g; this.scene.add(g);
  }
  buildGlider() { // the pankh: a saffron cloth canopy that opens near the ground
    const geo = new THREE.SphereGeometry(2.4, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2.6); geo.scale(1.3, 0.55, 1);
    this.glider = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xff8a1f, side: THREE.DoubleSide, roughness: 0.8 })); this.glider.visible = false; this.scene.add(this.glider);
  }
  buildLootPool() {
    this.lootGroup = new THREE.Group(); this.scene.add(this.lootGroup);
    const beamGeo = new THREE.CylinderGeometry(0.12, 0.3, 14, 8, 1, true).translate(0, 7, 0);
    const ringGeo = new THREE.RingGeometry(0.55, 0.7, 28).rotateX(-Math.PI / 2), discGeo = new THREE.CircleGeometry(0.55, 28).rotateX(-Math.PI / 2);
    this.lootPool = [];
    for (let i = 0; i < 70; i++) {
      const g = new THREE.Group(), holder = new THREE.Group(); g.add(holder);
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false })); ring.position.y = 0.06; g.add(ring);
      const disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, depthWrite: false, toneMapped: false })); disc.position.y = 0.05; g.add(disc);
      const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })); g.add(beam);
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false })); tag.scale.set(1.7, 0.37, 1); tag.position.y = 1.85; tag.renderOrder = 5; g.add(tag);
      g.visible = false; this.lootGroup.add(g); this.lootPool.push({ g, holder, models: new Map(), m: null, ring, disc, beam, tag, lid: 0, id: null });
    }
  }
  assignLoot() {
    const c = this.focus(); const near = [];
    for (const l of this.sim.loot.values()) { const d = Math.abs(l.x - c.x) + Math.abs(l.z - c.z); if (d < 70) near.push([d, l]); }
    near.sort((a, b) => a[0] - b[0]);
    this.lootPool.forEach((s, i) => {
      const e = near[i]; if (!e) { s.g.visible = false; s.lid = 0; return; }
      const l = e[1], it = ITEM[l.item.id], t = TIER[it.tier];
      s.g.visible = true; s.lid = l.lid; s.g.position.set(l.x, l.y, l.z);
      if (s.id !== it.id) { // swap in this item's own model
        s.id = it.id; const el = it.el ? ELEMENTS[it.el]?.color : null, mk = it.id;
        let m = s.models.get(mk); if (!m) { m = itemModel(it, el); const pose = modelPose(m.userData.key); m.userData.pose = pose; m.scale.setScalar(pose.scale); m.rotation.z = pose.tilt; s.models.set(mk, m); s.holder.add(m); }
        for (const o of s.models.values()) o.visible = o === m; s.m = m;
        s.tag.material.map = itemTag(it, t.color); s.tag.material.needsUpdate = true;
      }
      s.ring.material.color.set(t.color); s.disc.material.color.set(t.color); s.beam.visible = t.rank >= 1; s.beam.material.color.set(t.color); s.beam.material.opacity = t.rank >= 2 ? 0.3 : 0.14;
      s.dist = e[0];
    });
  }

  // ---------------------------------------------------------------- puppets
  modelWeapons(p) {
    const w = p.weapons[p.cur], fam = w ? ITEM[w.id].fam : 'fists', mw = { ...FAMILIES[fam].model };
    if (p.shield && !mw.L) mw.L = 'shield';
    return mw;
  }
  // Where to draw a player this frame: between the previous and the current simulation step
  // (the sim runs at 30 Hz, the screen at 60+). Teleports (landing, blinks) are not blended.
  rpos(p, out = this._rp || (this._rp = { x: 0, y: 0, z: 0 })) {
    const a = this.alpha ?? 1;
    if (p.ox === undefined || Math.abs(p.x - p.ox) + Math.abs(p.z - p.oz) > 6) { out.x = p.x; out.y = p.y; out.z = p.z; }
    else { out.x = p.ox + (p.x - p.ox) * a; out.y = p.oy + (p.y - p.oy) * a; out.z = p.oz + (p.z - p.oz) * a; }
    return out;
  }
  puppet(p) {
    let pp = this.puppets.get(p.id);
    const key = JSON.stringify(this.modelWeapons(p));
    if (pp && pp.key === key) return pp;
    const base = byId(p.defId) || ROSTER[0];
    const def = { ...base, weapons: this.modelWeapons(p) };
    const f = new Fighter(this.g, def, p.local ? 0 : 1, p.skin || 0, { noClones: true, boss: p.boss });
    if (p.local) f.addMarker(0x3ab0ff);
    f.model.root.scale.multiplyScalar(BR_SIZE); f.runStyle = true; f.scale = BR_SIZE;
    if (pp) { f.cur.set(pp.f.cur); pp.f.dispose(); }
    f.setState('idle');
    pp = { f, key, mf: 0, deadT: 0 }; this.puppets.set(p.id, pp);
    return pp;
  }
  updatePuppets(dt) {
    this.hitstop = Math.max(0, (this.hitstop || 0) - dt);
    // Up to 100 warriors can be close together: draw the nearest, first those in view (and in the
    // scope), and build at most two new models a frame so a crowd never stalls the game.
    const c = this.focus(), show = new Set(), near = []; let fresh = 0;
    for (const p of this.sim.players) {
      const pp = this.puppets.get(p.id), d = Math.hypot(p.x - c.x, p.z - c.z);
      if (p.state === 'plane' || d >= (pp ? 190 : 150) || (p.state === 'dead' && pp && pp.deadT > 8)) continue;
      const off = Math.abs(wrap(Math.atan2(p.x - c.x, p.z - c.z) - this.camYaw));
      near.push([p.local ? -1 : (d + 4) * (pp ? 0.85 : 1) * (p.alive ? 1 : 1.5) * (off > 1.1 && d > 12 ? 1.8 : this.scope.on && off < 0.3 ? 0.4 : 1), p.id]);
    }
    near.sort((a, b) => a[0] - b[0]); for (const e of near.slice(0, PUPPETS[this.g.q?.detail ?? 1] ?? 16)) show.add(e[1]);
    for (const p of this.sim.players) {
      let pp = this.puppets.get(p.id);
      const want = show.has(p.id) && (pp || p.local || fresh++ < 2);
      if (!want) { if (pp) { pp.f.dispose(); this.puppets.delete(p.id); } continue; }
      pp = this.puppet(p); const f = pp.f;
      const rp = this.rpos(p), px = rp.x, pz = rp.z, py = rp.y;
      const ground = p.state === 'fall' ? py : p.swim ? -0.95 : this.map.ground(px, pz);
      const A = p.act;
      let st = 'idle', move = null;
      if (p.state === 'dead') { st = 'ko'; pp.deadT += dt; }
      else if (p.state === 'fall') st = p.glide ? 'jump' : 'juggle';
      else if (p.downT > 0.25) st = 'down';
      else if (p.downT > 0) st = 'getup';
      else if (p.ride != null && this.sim.vehicles[p.ride]) { const v = this.sim.vehicles[p.ride], K = VEHICLES[v.kind]; st = 'ride';  pp.seat = K.seat; }
      else if (A?.type === 'attack' || A?.type === 'relic' || A?.type === 'special' || A?.type === 'astra' || A?.type === 'throw') {
        const fam = A.type === 'attack' ? FAMILIES[A.fam] || FAMILIES.fists : null;
        const pose = A.pose || (A.type === 'relic' ? (A.el === 'wind' ? 'dashSlash' : 'cast') : A.type !== 'attack' ? 'cast' : A.heavy ? fam.heavyPose : fam.pose);
        const su = Math.max(2, Math.round(A.wind * 60)), rec = Math.max(4, Math.round((A.dur - A.wind) * 60));
        move = pp.move?.pose === pose && pp.move.startup === su && pp.move.t0 === A ? pp.move : { t0: A, pose, startup: su, active: A.type === 'astra' ? Math.max(4, rec - 12) : 4, recovery: rec, limb: A.fam === 'bow' || pose === 'bowShot' || pose === 'skyShot' ? 'L' : 'R', spin: pose === 'spinSlash' ? 1 : 0, shoot: pose === 'bowShot' || pose === 'skyShot' ? { frame: su } : undefined };
        pp.move = move; st = 'attack'; f.mf = Math.floor(A.t * 60);
      }
      else if (A?.type === 'dodge' || A?.type === 'dash') st = 'dodge';
      else if (A?.type === 'heal' || p.channel) st = 'outro';
      else if (p.blocking) st = 'block';
      else if (p.stun > 0.25) st = p.stun > 0.55 ? 'stagger' : 'hitstun';
      else if (p.y > ground + 0.3 && !p.swim) st = 'jump';
      else if (Math.hypot(p.vx, p.vz) > 0.6) st = 'walk';
      if (this.sim.over && p.alive && p.place === 1) st = 'victory';
      if (f.state !== st) { f.setState(st); if (st === 'victory') f.vic = null; }
      f.move = move || (st === 'attack' ? f.move : null);
      f.react = 'hitH';
      f.pos.set(px, p.state === 'fall' ? 0 : st === 'ride' ? pp.seat - 0.98 * BR_SIZE : Math.max(0, py - ground), pz);
      f.vel.set(p.vx, 0, p.vz); f.yaw = p.yaw;
      f.hidden = !!(p.local && this.scope.on && this.scope.glass && this.scope.k > 0.6 && p.alive); // looking through the scope
      f.animate(this.hitstop > 0 ? dt * 0.08 : dt, f);
      if (A?.type === 'astra' && Math.random() < 0.5) this.g.fx.aura(V.set(px, ground, pz), SIGCOL[p.defId] || 0xffd27a, 2.2, 2);
      f.model.root.position.y += ground;
      if (f.blob) { f.blob.position.y = ground + 0.06; f.blob.visible = p.state !== 'fall' && !p.swim; }
      if (f.marker) f.marker.position.y = ground + 0.07;
      if (p.state === 'fall') { f.model.root.position.y = py; }
    }
    // the local player's glide canopy
    const L = this.local, gl = L && L.state === 'fall' && L.glide; this.glider.visible = !!gl;
    if (gl) { const r = this.rpos(L); this.glider.position.set(r.x, r.y + 3.4 * BR_SIZE, r.z); this.glider.rotation.y = L.yaw; }
  }

  // ---------------------------------------------------------------- vehicles
  // Models are made for the vehicles near the camera and dropped when far; a ridden one follows its
  // rider's smoothed position and tilts with the slope; its animals walk, trot or gallop to its speed.
  updateVehicles(dt) {
    const c = this.focus(), sim = this.sim;
    for (const v of sim.vehicles || []) {
      const d = Math.hypot(v.x - c.x, v.z - c.z); let m = this.vehMeshes.get(v.id);
      const drop = () => { this.scene.remove(m); disposeVehicle(m.userData.body); this.vehMeshes.delete(v.id); };
      if (d > (m ? 240 : 220)) { if (m) drop(); continue; }
      // close up the full model, further away (and always at low detail) a light one
      const far = (this.g.q?.detail ?? 1) < 1 || d > (m && !m.userData.far ? 48 : this.g.q?.detail > 1 ? 42 : 24);
      if (!m || m.userData.far !== far) {
        if (this.vehBuilt === this.t) { if (!m) continue; } // one new model a frame
        else { if (m) drop(); this.vehBuilt = this.t; m = new THREE.Group(); const body = vehicleModel(v.kind, v.tint, far); body.scale.setScalar(BR_SIZE * 0.92); m.add(body); m.userData = { body, far, yaw: v.yaw }; this.scene.add(m); this.vehMeshes.set(v.id, m); }
      }
      const rider = v.rider != null && sim.players.find((q) => q.id === v.rider), K = VEHICLES[v.kind];
      let x = v.x, z = v.z, yaw = v.yaw;
      if (rider) { const r = this.rpos(rider, this._vp || (this._vp = { x: 0, y: 0, z: 0 })); x = r.x; z = r.z; yaw = rider.yaw; }
      const sx = Math.sin(yaw), cz = Math.cos(yaw), hf = this.map.ground(x + sx * K.front, z + cz * K.front), hb = this.map.ground(x - sx, z - cz);
      m.position.set(x, this.map.ground(x, z), z); m.rotation.set(0, yaw, 0); m.userData.body.rotation.x = Math.atan2(hb - hf, K.front + 1);
      const sp = rider ? Math.hypot(rider.vx, rider.vz) : 0, turn = dt > 0 ? wrap(yaw - m.userData.yaw) / dt : 0; m.userData.yaw = yaw; m.userData.turn = THREE.MathUtils.damp(m.userData.turn || 0, turn, 5, dt);
      if (sp > 0.05) for (const w of m.userData.body.userData.wheels) w.rotation.x += sp * dt / (WHEEL_R[v.kind] * BR_SIZE * 0.92);
      if (d < 90) { // the animals: breathing and looking about at rest, hooves and dust on the move
        const steps = animateVehicle(m.userData.body, sp, Math.min(dt, 0.05), m.userData.turn);
        if (steps && d < 45) { this.g.audio.play(v.kind === 'gajrath' ? 'stomp' : 'hoof', 1 - d / 50); if (sp > 6 && Math.random() < 0.5) this.g.fx.dust(V.set(x + sx * K.front, this.map.ground(x, z) + 0.1, z + cz * K.front), 2, 0xc9b08a, 0.8); }
      }
    }
  }
  // ---------------------------------------------------------------- projectiles + telegraphs
  updateProj() {
    const live = new Set();
    for (const pr of this.sim.proj) {
      live.add(pr.id); let m = this.projMeshes.get(pr.id);
      if (!m) {
        if (pr.type === 'chakra') { m = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.06, 6, 20), new THREE.MeshBasicMaterial({ color: pr.el ? 0xff8a3a : 0xdfe8ff, toneMapped: false })); m.userData.spin = true; }
        else if (pr.type === 'cyclone') { m = new THREE.Mesh(new THREE.ConeGeometry(1.3, 3.2, 14, 1, true).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0xbff4ff, toneMapped: false, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false })); m.userData.twist = true; }
        else if (pr.type.startsWith('throw:')) { const id = pr.type.slice(6), it = ITEM[id]; m = new THREE.Group(); const im = itemModel(it || ITEM.bhala_c, it?.el ? ELEMENTS[it.el]?.color : null); im.scale.setScalar(BR_SIZE * 1.05); const fam = it?.fam;
          if (fam === 'gada') { m.userData.spin = 'gada'; } else im.rotation.x = Math.PI / 2; // the spear's shaft lies along its flight
          m.add(im); m.userData.inner = im; }
        else if (pr.type === 'crescent') { m = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.12, 6, 20, Math.PI), new THREE.MeshBasicMaterial({ color: 0xfff0b0, toneMapped: false, transparent: true, opacity: 0.85 })); m.userData.flat = true; }
        else m = this.g.fx.projectileMesh(pr.type === 'fireArrow' ? 'fireArrow' : 'arrow', pr.type === 'fireArrow' ? 0xff6a1a : 0xffe0a0);
        this.scene.add(m); this.projMeshes.set(pr.id, m);
      }
      m.position.set(pr.x, pr.y, pr.z);
      if (m.userData.spin === 'gada') { m.lookAt(V.set(pr.x + pr.vx, pr.y, pr.z + pr.vz)); m.userData.inner.rotation.x -= 0.32; }
      else if (m.userData.spin) { m.rotation.x = Math.PI / 2; m.rotation.z += 0.5; }
      else if (m.userData.twist) { m.rotation.set(0, m.rotation.y + 0.45, 0); m.position.y = this.map.ground(pr.x, pr.z) + 1.6; if (Math.random() < 0.5) this.g.fx.dust(V.set(pr.x, this.map.ground(pr.x, pr.z) + 0.1, pr.z), 2, 0xcfe8f0, 1.2); }
      else m.lookAt(V.set(pr.x + pr.vx, pr.y + pr.vy, pr.z + pr.vz));
      if (pr.type === 'fireArrow' && Math.random() < 0.6) this.g.fx.fire(m.position, 0.4);
    }
    for (const [id, m] of this.projMeshes) if (!live.has(id)) { this.scene.remove(m); m.traverse((o) => { if (o.geometry && !o.geometry.userData?.shared) {} }); this.projMeshes.delete(id); }
  }
  decal(x, z, r, color, life, pulse) {
    const m = new THREE.Mesh(new THREE.RingGeometry(r * 0.82, r, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
    m.position.set(x, this.map.ground(x, z) + 0.12, z); m.renderOrder = 3; this.scene.add(m); this.decals.push({ m, life, ml: life, pulse });
  }
  updateDecals(dt) {
    this.decals = this.decals.filter((d) => { d.life -= dt; const k = d.life / d.ml; d.m.material.opacity = (d.pulse ? 0.5 + 0.4 * Math.sin(this.t * 18) : 0.9) * Math.min(1, k * 3); if (d.life > 0) return true; this.scene.remove(d.m); d.m.geometry.dispose(); d.m.material.dispose(); return false; });
  }

  // ---------------------------------------------------------------- events from the sim
  onEvent(e) {
    const fx = this.g.fx, au = this.g.audio, L = this.local, mine = e.pid && L && e.pid === L.id;
    const near = (x, z, r = 45) => { const c = this.focus(); return Math.hypot(x - c.x, z - c.z) < r; };
    const pl = (id) => this.sim.players.find((q) => q.id === id);
    const at = (p, h = 1.2) => V.set(p.x, (p.state === 'fall' ? p.y : this.map.ground(p.x, p.z)) + h * BR_SIZE, p.z);
    switch (e.type) {
      case 'hit': {
        const p = pl(e.pid), by = pl(e.by); if (!p) break;
        const involved = by?.local || mine, phys = e.el === 'phys', weight = e.down ? 3 : e.heavy || e.dmg >= 20 ? 2 : 1;
        // Weight: a frozen beat, a camera kick and a burst on every blow you deal or take.
        if (involved && (phys || e.big) && near(e.x, e.z, 30)) { this.hitstop = Math.max(this.hitstop || 0, [0, 0.06, 0.1, 0.14][weight]); this.g.cam.shake?.([0, 0.07, 0.16, 0.3][weight] * (mine ? 1.2 : 1)); this.punch = Math.max(this.punch || 0, weight * 0.35); }
        else if (e.big && near(e.x, e.z, 25)) this.g.cam.shake?.(e.down ? 0.2 : 0.1);
        if (near(e.x, e.z, 35) && phys && by) {
          const ip = V.set((p.x * 2 + by.x) / 3, this.map.ground(p.x, p.z) + 1.25 * BR_SIZE, (p.z * 2 + by.z) / 3);
          fx.burst(ip, mine ? 0xff5a4a : by?.local ? 0x7ad0ff : 0xffd8a0, 0.7 + weight * 0.35, 0.12 + weight * 0.03);
          if (weight >= 2) { fx.flash(ip, 0xffe0b0, 18 + weight * 10, 0.12); fx.ring(V2.set(p.x, this.map.ground(p.x, p.z) + 0.12, p.z), 0xffe0b0, 1.6 + weight * 0.6, 0.3); }
          if (e.down || e.heavy) fx.dust(V2.set(p.x, this.map.ground(p.x, p.z) + 0.1, p.z), 10 + weight * 6, 0xb89a7a, 1.2);
          if (e.melee) au.play(e.fam === 'gada' || e.fam === 'fists' ? 'thud' : 'clang', weight >= 2 ? 1.4 : 1);
        }
        if (by?.local && e.el !== 'zone') { this.comboHit(); this.foe = p; this.foeT = this.t; }
        if (p?.local && by && !by.local) { this.foe = by; this.foeT = this.t; }
        const pp = this.puppets.get(p.id); if (pp) { pp.f.flash = 1; pp.f.flashC = new THREE.Color(by?.local ? 0x7ad0ff : e.el === 'fire' ? 0xff7a2a : e.el === 'thunder' ? 0xc9a6ff : 0xffb0a0); }
        if (near(e.x, e.z)) { fx.sparks(at(p), by?.local ? 0x3ab0ff : 0xffa060, 14, 5, 0.09); au.play('hit', e.dmg > 15 ? 2 : 1); }
        if (by?.local) this.popDamage(p, e.dmg, e.el, weight); else if (mine && e.dmg >= 1) this.popDamage(p, e.dmg, 'self', 1);
        if (mine) { this.g.screenFlash?.(0.12); this.hurtT = 0.5; this.hurtDir = by ? Math.atan2(by.x - p.x, by.z - p.z) : null; }
        break;
      }
      case 'block': if (near(e.x, e.z)) { const p = pl(e.pid); if (p) fx.sparks(at(p, 1.3), 0xffffff, 10, 4, 0.07); au.play('block'); } break;
      case 'parry': if (near(e.x, e.z)) { const p = pl(e.pid); if (p) { fx.burst(at(p, 1.3), 0xffffff, 1.4, 0.2); fx.flash(at(p, 1.3), 0xbfe0ff, 30, 0.2); } au.play('parry'); } if (mine) this.hint('Perfect parry!'); break;
      case 'guardBreak': if (near(e.x, e.z)) au.play('guardBreak'); if (mine) this.hint('Guard broken!'); break;
      case 'dodged': if (mine) this.hint('Dodged'); break;
      case 'atk': { const p = pl(e.pid); if (p && near(p.x, p.z, 35)) au.play(e.fam === 'bow' ? 'charge' : e.heavy || e.fam === 'gada' ? 'heavy' : 'swish'); break; }
      case 'throw': { const p = pl(e.pid); if (p && near(p.x, p.z, 50)) au.play('heavy', 1.2); if (mine) this.hint(e.fam === 'gada' ? 'Gada thrown! Pick it up again where it lands' : 'Bhala thrown! Pick it up again where it lands'); break; }
      case 'ride': { const p = pl(e.pid); if (p && near(p.x, p.z, 40)) au.play(e.on ? (e.kind === 'gajrath' ? 'trumpet' : 'neigh') : e.thrown ? 'crash' : 'land'); if (mine && (e.on || e.thrown)) this.hint(e.on ? 'Riding: steer with the stick, F / Get off to step down' : 'Knocked off!'); break; }
      case 'crash': if (near(e.x, e.z, 40)) { au.play('crash'); fx.dust(V.set(e.x, this.map.ground(e.x, e.z) + 0.2, e.z), 12, 0xb89a7a, 1.2); } break;
      case 'wallBlock': if (mine) this.hint('The wall protects them: get inside (or out) first'); if (near(e.x, e.z, 30)) fx.dust(V.set(e.x, this.map.ground(e.x, e.z) + 1, e.z), 6, 0xcfc4b0, 0.6); break;
      case 'shoot': { const p = pl(e.pid); if (p && near(p.x, p.z, 50)) au.play(e.ptype === 'chakra' ? 'zap' : 'bow'); break; }
      case 'impact': if (near(e.x, e.z, 40)) fx.sparks(V.set(e.x, e.y, e.z), 0xffd0a0, 6, 3, 0.06); break;
      case 'quake': if (near(e.x, e.z, 50)) { const y = this.map.ground(e.x, e.z) + 0.1; fx.ring(V.set(e.x, y, e.z), 0xffc070, e.r * 1.4, 0.4); if (e.big) this.g.cam.shake?.(0.3); au.play('heavy'); } break;
      case 'relic': {
        const E = ELEMENTS[e.el], p = pl(e.pid);
        if (e.el === 'thunder') this.decal(e.x, e.z, e.r, E.color, e.tele + 0.1, true);
        else if (e.el === 'fire' && p) this.decal(p.x, p.z, ELEMENTS.fire.radius, E.color, e.tele, true);
        if (p && near(p.x, p.z)) { fx.aura(at(p, 0), E.color, 2, 6); au.play('charge'); }
        break;
      }
      case 'bolt': if (near(e.x, e.z, 80)) { const y = this.map.ground(e.x, e.z); fx.beam(V.set(e.x, y + 40, e.z), V2.set(0, -1, 0), 0xc9a6ff, 40, 0.4); fx.ring(V.set(e.x, y + 0.1, e.z), 0xc9a6ff, e.r * 1.3, 0.4); fx.flash(V.set(e.x, y + 2, e.z), 0xc9a6ff, 80, 0.25); au.thunder?.(); this.g.cam.shake?.(0.25); } break;
      case 'flame': if (near(e.x, e.z)) { const y = this.map.ground(e.x, e.z); for (let i = 0; i < 26; i++) { const a = i / 26 * Math.PI * 2; fx.fire(V.set(e.x + Math.cos(a) * e.r, y, e.z + Math.sin(a) * e.r), 1); } au.play('boom'); } break;
      case 'tide': { const p = pl(e.pid); if (p && near(p.x, p.z)) fx.aura(at(p, 0), 0x3ac8ff, 2, 10); break; }
      case 'healStart': if (mine) this.hint(`Using ${ITEM[e.item].name}…`); break;
      case 'sfx': { const p = pl(e.pid); if (p && near(p.x, p.z, 30)) au.play(e.s === 'heal' ? 'ui' : e.s); break; }
      case 'jump': if (mine) { au.play('wind'); this.hint('Steer with the stick; the pankh opens near the ground'); } break;
      case 'land': { const p = pl(e.pid); if (p && near(p.x, p.z, 40)) { fx.ring(V.set(p.x, this.map.ground(p.x, p.z) + 0.1, p.z), 0xd8c8a0, 2.2, 0.4); au.play('land'); } if (mine) this.hint('Find a weapon! Walk to glowing loot and press Use (F).'); break; }
      case 'pick': if (mine) { const it = ITEM[e.item]; this.toast(`<b style="color:${TIER[it.tier].color}">${esc(e.msg)}</b>`); au.play('ui'); } break;
      case 'msg': if (mine) e.quiet ? this.hint(e.msg) : this.toast(esc(e.msg)); break;
      case 'swap': if (mine) au.play('ui'); break;
      case 'zone': this.g.banner(`<span style="font-size:.32em;display:block">${esc(e.msg)}</span>`, 2400); au.play('gong'); break;
      case 'tunnel': if (mine) { au.play('teleport'); this.g.screenFlash?.(0.5); } break;
      case 'forged': if (mine) au.play('parry'); break;
      case 'lore': if (mine) this.showLore(e.poi, e.gurukul); break;
      case 'tradeMenu': if (mine) this.showTrade(e.obj); break;
      case 'kill': {
        const p = pl(e.pid), by = pl(e.by);
        if (p && near(p.x, p.z, 60)) au.play('ko');
        if (by?.local && p) { this.g.banner(`<span style="font-size:.3em;display:block">Defeated ${esc(p.name)}</span>`, 1600); this.hitstop = 0.22; this.punch = 1.6; this.g.cam.shake?.(0.35); fx.burst(at(p), 0xffd23a, 2.4, 0.3); fx.flash(at(p), 0xffe8a0, 60, 0.25); au.play('boom'); }
        if (mine) this.onLocalDeath(by, e);
        break;
      }
      case 'win': this.onWin(e.pid); break;
      case 'special': { const p = pl(e.pid); if (!p) break; if (mine) this.hint(e.name); if (near(e.x, e.z, 45)) { au.play(e.kind === 'dashCut' || e.kind === 'shadowStep' ? 'zap' : 'charge'); fx.aura(at(p, 0), SIGCOL[p.defId] || 0xffd27a, 1.8, 4); this.say(p, e.name); } if (e.kind === 'slamWave') this.decal(p.x + Math.sin(e.yaw) * 6, p.z + Math.cos(e.yaw) * 6, 5.5, 0xffb060, e.tele + 0.3, true); break; }
      case 'astra': {
        const p = pl(e.pid); if (!p) break;
        if (near(e.x, e.z, 70) || mine) { this.g.banner(`<span style="font-size:.32em;display:block;letter-spacing:.2em">ASTRA</span>${esc(e.name)}`, 1500); au.play('super'); this.g.screenFlash?.(0.35); this.g.cam.shake?.(0.3); this.say(p, e.name); }
        if (e.r && e.kind !== 'sunBeam' && e.kind !== 'thousandCuts' && e.kind !== 'clones') this.decal(e.kind === 'arrowRain' ? e.x : p.x, e.kind === 'arrowRain' ? e.z : p.z, e.kind === 'arrowRain' ? 9 : e.r, SIGCOL[p.defId] || 0xffd27a, e.tele + (e.kind === 'tornado' ? 2.2 : 1.2), true);
        break;
      }
      case 'mark': if (near(e.x, e.z, 70)) {
        const y = this.map.ground(e.x, e.z);
        if (e.kind === 'quake') { fx.ring(V.set(e.x, y + 0.1, e.z), 0xffc070, e.r * 1.3, 0.45); fx.dust(V.set(e.x, y + 0.1, e.z), e.big ? 40 : 14, 0xb89a7a, e.r * 0.6); au.play('heavy'); if (e.big) { this.g.cam.shake?.(0.5); au.play('boom'); } }
        else if (e.kind === 'rain') { fx.beam(V.set(e.x, y + 26, e.z), V2.set(0.15, -1, 0.1).normalize(), 0xff7a2a, 26, 0.25); fx.fire(V.set(e.x, y, e.z), 1.2); fx.ring(V.set(e.x, y + 0.1, e.z), 0xff7a2a, e.r, 0.3); au.play('bow'); }
        else if (e.kind === 'storm') { for (let i = 0; i < 10; i++) { const a = Math.random() * Math.PI * 2, r = Math.random() * e.r; fx.dust(V.set(e.x + Math.cos(a) * r, y + 0.2 + Math.random() * 3, e.z + Math.sin(a) * r), 2, 0xd8f0ff, 0.8); } fx.ring(V.set(e.x, y + 0.2, e.z), 0xbff4ff, e.r, 0.3); if (Math.random() < 0.4) au.play('wind'); }
      } break;
      case 'blink': if (near(e.x, e.z, 60)) { const y0 = this.map.ground(e.x0, e.z0), y1 = this.map.ground(e.x, e.z); fx.burst(V.set(e.x0, y0 + 1.2, e.z0), 0x9a5cff, 1.4, 0.25); fx.flash(V.set(e.x, y1 + 1.2, e.z), 0xb08aff, 40, 0.2); fx.sparks(V.set(e.x, y1 + 1.2, e.z), 0xc9a6ff, 16, 5, 0.08); au.play('teleport'); } break;
      case 'beam': if (near(e.x, e.z, 80)) { const y = this.map.ground(e.x, e.z) + 1.4; fx.beam(V.set(e.x, y, e.z), V2.set(e.dx, 0, e.dz), 0xffd25a, e.len, 0.9); fx.flash(V.set(e.x, y, e.z), 0xffe08a, 80, 0.3); au.play('boom'); this.g.cam.shake?.(0.35); } break;
    }
  }
  // Footsteps by what is underfoot: house floors, wading, roads and paving, sand and snow, grass.
  stepSound(f, k) {
    const c = this.focus(), d = Math.hypot(f.pos.x - c.x, f.pos.z - c.z); if (d > 24) return;
    const x = f.pos.x, z = f.pos.z, map = this.map, kk = map.idx(x, z), L = this.world.look;
    let surf = 'grass';
    if (this.sim.homes?.at(x, z, -0.1)) surf = 'wood';
    else if (map.terrain(x, z) < 0.15 && map.zone[kk] === Z.WATER) surf = 'water';
    else if (kk >= 0 && (map.road[kk] || map.zone[kk] === Z.BAZAAR || map.zone[kk] === Z.COLOSSEUM || map.zone[kk] === Z.FORGE)) surf = L.dunes ? 'sand' : 'temple';
    else if (L.dunes || L.snowCap) surf = 'sand';
    this.g.audio.footstep(surf, k * (1 - d / 26) * (f === this.puppets.get(this.local?.id)?.f ? 1 : 0.7));
  }
  // Where you stand sets the ambience: wind on high ground, leaves in woods, rivers close by, rain, night.
  updateAmbience() {
    const c = this.focus(), map = this.map; if (!c) return;
    let water = 0, forest = 0, n = 0;
    for (const r of [6, 14, 26]) for (let a = 0; a < 8; a++) { const k = map.idx(c.x + Math.cos(a * 0.785) * r, c.z + Math.sin(a * 0.785) * r); if (k < 0) continue; n++; if (map.zone[k] === Z.WATER) water += 30 / (r + 10); if (map.zone[k] === Z.FOREST) forest += 1; }
    const L = this.world.look, high = Math.max(0, map.terrain(c.x, c.z) - 4) / 30;
    this.g.audio.brMix?.({ wind: Math.min(1, 0.15 + high + (L.weather === 'dust' ? 0.4 : 0) + (L.snowCap ? 0.3 : 0)), forest: Math.min(1, forest / Math.max(1, n) * 1.6), water: Math.min(1, water / 12), rain: L.weather === 'rain' ? 1 : 0, night: this.world.night ?? (L.night ? 1 : 0) });
  }
  onLightning(L) { // a distant bolt, then thunder after the light-to-sound delay
    const fx = this.g.fx, y = L.y; fx.beam(V.set(L.x, y + 70, L.z), V2.set((Math.random() - 0.5) * 0.3, -1, (Math.random() - 0.5) * 0.3).normalize(), 0xd8e4ff, 70, 0.22);
    fx.flash(V.set(L.x, y + 20, L.z), 0xcfe0ff, 220, 0.18);
    setTimeout(() => { if (!this.disposed) this.g.audio.thunder?.(); }, Math.min(2500, L.delay * 1000 * 3));
  }
  comboHit() {
    const now = this.t; this.combo = now - (this.comboT || 0) < 1.3 ? (this.combo || 0) + 1 : 1; this.comboT = now;
    const el = $('#brCombo'); if (!el) return;
    if (this.combo >= 2) { el.innerHTML = `<b>${this.combo}</b> HITS`; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); }
  }
  say(p, text) { // move name over a warrior's head
    const pp = this.puppets.get(p.id); if (!pp) return;
    this.sayings = (this.sayings || []).filter((s) => s.t > 0); this.sayings.push({ p, text, t: 1.4 });
  }
  popDamage(p, dmg, el, weight = 1) {
    const v = V.set(p.x, this.map.ground(p.x, p.z) + 2.4 * BR_SIZE, p.z).project(this.cam); if (v.z > 1) return;
    const d = document.createElement('div'); d.className = 'pop brdmg' + (weight >= 2 ? ' big' : '') + (el === 'self' ? ' self' : ''); d.textContent = (el === 'self' ? '-' : '') + Math.max(1, dmg) + (weight >= 3 ? '!' : ''); d.style.color = el === 'self' ? '#ff5a5a' : el === 'fire' ? '#ff8a3a' : el === 'thunder' ? '#d2b4ff' : weight >= 2 ? '#ffd23a' : '#fff2c0';
    d.style.left = ((v.x + 1) / 2 * innerWidth + (Math.random() - 0.5) * 30) + 'px'; d.style.top = ((1 - v.y) / 2 * innerHeight) + 'px'; document.body.appendChild(d); setTimeout(() => d.remove(), 900);
  }
  toast(html) { const t = $('#brToast'); const el = document.createElement('div'); el.innerHTML = html; t.prepend(el); setTimeout(() => el.remove(), 3200); while (t.children.length > 4) t.lastChild.remove(); }
  hint(text) { const h = $('#brHint'); h.textContent = text; h.classList.add('on'); clearTimeout(this.hintT); this.hintT = setTimeout(() => h.classList.remove('on'), 2200); }

  // ---------------------------------------------------------------- controls
  bindControls() {
    const cv = $('#gl'), on = [];
    const add = (el, ev, fn, o) => { el.addEventListener(ev, fn, o); on.push([el, ev, fn, o]); };
    this.keys = {}; // keys and mouse buttons held down
    add(cv, 'mousedown', (e) => {
      if (this.g.paused || $('#brMapBig').classList.contains('show')) return;
      if (document.pointerLockElement !== cv) { if (!isTouch) cv.requestPointerLock?.(); if (KEYS.br.aim.includes('Mouse' + e.button)) this.keys['Mouse' + e.button] = true; return; } // the first click takes the mouse; it can already aim
      e.preventDefault(); this.keys['Mouse' + e.button] = true;
    });
    add(document, 'mouseup', (e) => { this.keys['Mouse' + e.button] = false; });
    add(cv, 'contextmenu', (e) => e.preventDefault());
    add(document, 'mousemove', (e) => { if (document.pointerLockElement !== cv) return; this.look(e.movementX * 0.0026, e.movementY * 0.0022); });
    add(cv, 'wheel', (e) => { if (this.scope.on) { this.zoomScope(e.deltaY < 0 ? 1 : -1); return; } this.camDist = THREE.MathUtils.clamp(this.camDist + Math.sign(e.deltaY) * 0.8, 4, 14); }, { passive: true });
    add(window, 'blur', () => { this.keys = {}; });
    add(document, 'keydown', (e) => {
      if (e.repeat || e.target.closest?.('input,select,textarea')) return;
      const k = e.code; this.keys[k] = true;
      if (KEYS.br.map.includes(k)) { e.preventDefault(); this.toggleMap(); }
      if (k === 'Escape' && $('#brMapBig').classList.contains('show')) this.toggleMap(false);
    });
    add(document, 'keyup', (e) => { this.keys[e.code] = false; });
    // touch look: drag anywhere on the right side that is not a button
    const look = $('#brLook'); let lid = null, lx = 0, ly = 0;
    add(look, 'touchstart', (e) => { for (const t of e.changedTouches) if (lid === null) { lid = t.identifier; lx = t.clientX; ly = t.clientY; } e.preventDefault(); }, { passive: false });
    add(document, 'touchmove', (e) => { for (const t of e.changedTouches) if (t.identifier === lid) { this.look((t.clientX - lx) * 0.0065, (t.clientY - ly) * 0.005, true); lx = t.clientX; ly = t.clientY; } }, { passive: false });
    const end = (e) => { for (const t of e.changedTouches) if (t.identifier === lid) lid = null; };
    add(document, 'touchend', end); add(document, 'touchcancel', end);
    add(look, 'pointerdown', (e) => { if (e.pointerType === 'touch') return; lid = 'p'; lx = e.clientX; ly = e.clientY; look.setPointerCapture(e.pointerId); });
    add(look, 'pointermove', (e) => { if (lid !== 'p') return; this.look((e.clientX - lx) * 0.006, (e.clientY - ly) * 0.005); lx = e.clientX; ly = e.clientY; });
    add(look, 'pointerup', () => { if (lid === 'p') lid = null; });
    $('#brMapBtn').onclick = () => this.toggleMap();
    $('#brMapBig').onclick = (e) => this.mapClick(e);
    this.unbind = () => on.forEach(([el, ev, fn, o]) => el.removeEventListener(ev, fn, o));
  }
  // Turn the view. Through the scope it turns slower as it zooms, and on touch slower still over a target.
  look(dx, dy, touch) {
    this.lookT = this.t; const Sc = this.scope, k = Sc.on ? (Sc.foe && touch ? 0.55 : 1) / Math.max(1, Sc.zoom * 0.8) : 1;
    this.camYaw -= dx * k; this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * k, Sc.on ? -0.9 : -0.45, 1.1);
  }
  // ---------------------------------------------------------------- aiming scope
  // Longer steps only for weapons that shoot; throws and blades stay close.
  zoomSteps() { const F = this.sim.flight4(this.local); return F && !F.thrown ? ZOOMS : ZOOMS.slice(0, 2); }
  zoomScope(dir, wrapAround) {
    const Z4 = this.zoomSteps(), i = Math.max(0, Z4.indexOf(this.scope.zoom)); let n = i + dir;
    n = wrapAround ? (n + Z4.length) % Z4.length : Math.max(0, Math.min(Z4.length - 1, n)); if (n === i) return;
    this.scope.zoom = Z4[n]; if (Z4 === ZOOMS) { this.g.save.settings.scopeZoom = Z4[n]; this.g.persist(); } this.g.audio.play('ui');
  }
  setScope(on) {
    const Sc = this.scope, P = this.local; if (Sc.on === on) return; Sc.on = on; Sc.foe = null; this.sight.clear();
    if (!on) { Sc.tap = false; this.camPitch = THREE.MathUtils.clamp(this.restPitch ?? 0.22, -0.45, 1.1); return; }
    const Z4 = this.zoomSteps(), own = this.g.save.settings.scopeZoom || 2; Sc.zoom = Z4.includes(own) ? own : Z4[Z4.length - 1];
    // Open on the nearest foe in sight ahead of you; otherwise look straight ahead.
    this.restPitch = this.camPitch; let best = null, bs = 1e9;
    for (const o of this.sim.players) {
      if (!this.markable(o, 90)) continue; const d = Math.hypot(o.x - P.x, o.z - P.z), da = Math.abs(wrap(Math.atan2(o.x - P.x, o.z - P.z) - this.camYaw)); if (da > 0.45) continue;
      const sc = da * 60 + d; if (sc < bs && this.sim.canSee(P, o)) { bs = sc; best = o; }
    }
    this.camPitch = 0.03;
    if (best) for (let i = 0; i < 4; i++) { const { o, d } = this.scopePose(), dx = best.x - o.x, dz = best.z - o.z; void d; this.camYaw = Math.atan2(dx, dz); this.camPitch = -Math.atan2(best.y + 1.35 - o.y, Math.hypot(dx, dz)); }
    this.g.audio.play('ui');
  }
  // Foes the scope may mark: alive, on the ground, in range, and not hiding in a forest.
  markable(o, r) { const P = this.local; if (o === P || !o.alive || o.state !== 'ground') return false; const d = Math.hypot(o.x - P.x, o.z - P.z); return d < r && !(o.inForest && !o.act && d > 16); }
  // Where the scope camera stands (over the right shoulder, or at the eye through the glass) and looks.
  scopePose(R) {
    const P = R || this.local, Sc = this.scope, glass = Sc.glass = Sc.zoom >= GLASS, cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch), sy = Math.sin(this.camYaw), cy = Math.cos(this.camYaw);
    const d = this._sd || (this._sd = new THREE.Vector3()), o = this._so || (this._so = new THREE.Vector3()); d.set(sy * cp, -sp, cy * cp);
    const back = glass ? -0.35 : 3, side = glass ? 0 : 1.05, y = Math.max(this.map.ground(P.x, P.z), P.y) + (glass ? 1.75 : 1.85) * BR_SIZE;
    o.set(P.x - d.x * back - cy * side, y - d.y * back, P.z - d.z * back + sy * side); o.y = Math.max(o.y, this.map.ground(o.x, o.z) + 0.5);
    return { o, d };
  }
  // What the crosshair is on: the first warrior, wall or piece of ground along the line of sight.
  scopeRay(max) {
    const P = this.local, sim = this.sim, { o, d } = this.scopePose(), t0 = Math.max(0, (P.x - o.x) * d.x + (P.z - o.z) * d.z) + 0.8; let end = max + t0;
    for (let t = t0; t < end; t += 0.35 + t * 0.012) { const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t; if (y < this.map.terrain(x, z) || sim.solidAt(x, z, y)) { end = t; break; } }
    const h2 = d.x * d.x + d.z * d.z || 1e-6, pad = isTouch || this.g.input.lastDevice !== 'keys' && navigator.getGamepads?.()[0]?.connected ? 0.45 : 0.06; let foe = null, ft = end + 0.6;
    for (const q of sim.players) {
      if (q === P || !q.alive || q.state !== 'ground') continue;
      const t = ((q.x - o.x) * d.x + (q.z - o.z) * d.z) / h2; if (t < t0 || t > ft) continue;
      if (Math.hypot(o.x + d.x * t - q.x, o.z + d.z * t - q.z) > 0.7 + pad) continue; const y = o.y + d.y * t - q.y; if (y < -0.2 - pad || y > 2.9 + pad) continue;
      ft = t; foe = q;
    }
    const t = foe ? ft : end, at = this._hit || (this._hit = new THREE.Vector3()); at.set(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t);
    if (foe) { at.y = THREE.MathUtils.clamp(at.y, foe.y + 0.3, foe.y + 1.9); if (pad > 0.1) { at.x = foe.x; at.z = foe.z; } }
    return { foe, at };
  }
  // Aim the warrior at the crosshair, and show the path of a throw.
  aimScope() {
    const P = this.local, sim = this.sim, Sc = this.scope, A = P.act, F = sim.flight4(P, A?.type === 'attack' && A.heavy), st = sim.stats(P);
    const { foe, at } = this.scopeRay(130), yaw = Math.atan2(at.x - P.x, at.z - P.z);
    const fire = A?.type === 'special' && A.kind === 'fireArrow' ? { sp: 52, g: 4, y: 1.4, off: 0.8, reach: 60 } : F;
    const dist = Math.hypot(at.x - P.x, at.z - P.z); P.aimYaw = yaw; P.input.aimDist = Math.max(1, dist);
    P.aimPitch = fire ? lobPitch(dist - fire.off, at.y - (P.y + fire.y), fire.sp, fire.g) : -this.camPitch;
    Sc.foe = foe; Sc.dist = dist; Sc.reach = F ? F.reach : st.range + 0.5; this.aimTarget = foe; this.lockRing.visible = false;
    const thrown = F?.thrown && !A; this.arc.visible = this.arcRing.visible = !!thrown; if (!thrown) return;
    const pos = this.arc.geometry.attributes.position, cp = Math.cos(P.aimPitch), dt = 1 / 30; let x = P.x + Math.sin(yaw) * F.off, y = P.y + F.y, z = P.z + Math.cos(yaw) * F.off, vy = Math.sin(P.aimPitch) * F.sp, n = 0, gone = 0;
    for (let i = 0; i < 180 && n < 60; i++) {
      vy -= F.g * dt; x += Math.sin(yaw) * cp * F.sp * dt; y += vy * dt; z += Math.cos(yaw) * cp * F.sp * dt; gone += Math.hypot(cp * F.sp, vy) * dt;
      if (i % 2 === 1) pos.setXYZ(n++, x, y, z);
      if (gone > F.reach || y < this.map.terrain(x, z) || sim.solidAt(x, z, y) || (foe && Math.hypot(foe.x - x, foe.z - z) < 0.75 && Math.abs(foe.y + 1.1 - y) < 1.2)) break;
    }
    pos.needsUpdate = true; this.arc.geometry.setDrawRange(0, n);
    this.arcRing.position.set(x, this.map.ground(x, z) + 0.12, z); const c = foe && dist < F.reach ? 0xff5050 : 0xffe27a; this.arcRing.material.color.set(c); this.arc.material.color.set(c);
  }
  updateScopeHud() {
    const Sc = this.scope, on = Sc.on && this.local?.alive, inReach = Sc.dist <= Sc.reach + 0.5, cls = on ? 'on' + (Sc.glass ? ' glass' : '') + (Sc.foe ? (inReach ? ' hit' : ' far') : '') : '';
    const el = $('#brScope'); if (el.className !== cls) { el.className = cls; document.body.classList.toggle('brscope', !!on); } if (!on) return;
    const t = `${Sc.zoom}×` + (Sc.foe ? ` · <b>${esc(Sc.foe.name)}</b> ${Math.round(Sc.dist)} m${inReach ? '' : ' · out of reach'}` : Sc.dist < 125 ? ` · ${Math.round(Sc.dist)} m` : '');
    if (t !== this.lastScope) { this.lastScope = t; $('#brScopeInfo').innerHTML = t; }
  }
  // Read devices into the local player's intents (edge-triggered actions).
  readLocal(dt) {
    const P = this.local; if (!P || !P.alive) return null;
    const s = this.g.input.read(0), T = this.g.input.touchBtn, K = this.keys;
    const pad = navigator.getGamepads?.()[0];
    if (pad?.connected) { const rx = pad.axes[2] || 0, ry = pad.axes[3] || 0; if (Math.abs(rx) > 0.15) { this.look(rx * dt * 2.6, 0, true); } if (Math.abs(ry) > 0.15) this.look(0, ry * dt * 1.8, true); }
    const fw = V.set(Math.sin(this.camYaw), 0, Math.cos(this.camYaw)), rt = V2.set(-fw.z, 0, fw.x);
    const I = P.input;
    I.mx = rt.x * s.x + fw.x * s.y; I.mz = rt.z * s.x + fw.z * s.y;
    // buttons: held vs pressed
    const H = (a) => KEYS.br[a].some((c) => K[c]);
    const held = {
      light: s.light || H('attack'), heavy: s.heavy || H('power'), block: s.block || H('guard'), dodge: s.dodge,
      jump: s.jump, special: s.special, astra: s.ult, relic: H('relic') || T.brRelic, heal: H('heal') || T.brHeal, use: H('use') || T.brUse, throw: H('throw') || T.brThrow, swap: H('swap') || T.brSwap,
      aim: H('aim') || s.aim, aimTap: T.brAim, zoom: H('zoom') || s.zoom || T.brZoom,
    };
    const press = (k) => held[k] && !this.prevBtn[k];
    const out = { block: !!held.block };
    for (const k of ['light', 'heavy', 'dodge', 'jump', 'special', 'astra', 'relic', 'heal', 'swap', 'use', 'throw']) out[k] = press(k);
    // holding light keeps attacking
    if (held.light && !P.act && !out.light && this.prevBtn.light) out.light = true;
    // scope: hold the key (or press it once, a setting); the touch button always switches it on and off
    const Sc = this.scope, can = P.state === 'ground' && P.ride == null && !P.swim && !(P.downT > 0) && P.act?.type !== 'heal' && !P.channel;
    if (press('aimTap') || (this.g.save.settings.aimToggle && press('aim'))) Sc.tap = !Sc.on;
    if (!can) Sc.tap = false;
    this.setScope(can && (Sc.tap || (!this.g.save.settings.aimToggle && !!held.aim)));
    if (Sc.on && press('zoom')) this.zoomScope(1, true);
    I.aim = Sc.on;
    if (Sc.on && this.sim.canThrow(P) && (out.light || out.heavy)) { out.throw = press('light') || press('heavy'); out.light = out.heavy = false; } // aim, then attack: throw it
    Object.assign(this.prevBtn, held);
    if (Sc.on) { if (Sc.zoom > this.zoomSteps().at(-1)) Sc.zoom = this.zoomSteps().at(-1); this.aimScope(); return out; }
    this.arc.visible = this.arcRing.visible = false;
    // aim: camera direction, softly snapped toward the nearest foe in front
    let aimYaw = this.camYaw, aimPitch = -this.camPitch * 0.55 + 0.1, aimDist = 18;
    const w = P.weapons[P.cur], st = weaponStats(w ? ITEM[w.id] : null), ranged = st.kind === 'ranged';
    let best = null, bs = Infinity; const thr = P.ride == null && this.sim.canThrow(P);
    for (const o of this.sim.players) {
      if (o === P || !o.alive || o.state !== 'ground') continue;
      const dx = o.x - P.x, dz = o.z - P.z, d = Math.hypot(dx, dz), da = Math.abs(wrap(Math.atan2(dx, dz) - this.camYaw));
      const lim = ranged ? (d < st.range ? 0.16 : 0) : d < st.range + 1.8 ? 0.9 : thr && d < thr.range ? 0.24 : 0;
      if (da < lim && da * 10 + d < bs) { bs = da * 10 + d; best = o; }
    }
    if (best) { aimYaw = Math.atan2(best.x - P.x, best.z - P.z); const d = Math.hypot(best.x - P.x, best.z - P.z); aimDist = d; if (ranged || (thr && d > st.range + 1.8)) aimPitch = Math.atan2(best.y + 1.1 - (P.y + 1.4), d) + (ranged ? d * 0.003 : 0); }
    this.aimTarget = best;
    const lr = this.lockRing; if (lr) { lr.visible = !!best && !ranged && P.state === 'ground'; if (best) { lr.position.set(best.x, this.map.ground(best.x, best.z) + 0.1, best.z); lr.scale.setScalar(1 + Math.sin(this.t * 8) * 0.06); lr.rotation.y += dt * 2; } }
    P.aimYaw = aimYaw; P.aimPitch = aimPitch; I.aimDist = aimDist;
    return out;
  }
  // Context action for Use: nearest loot, else nearest objective.
  useTarget() {
    const P = this.local; if (!P || P.state !== 'ground') return null;
    if (P.ride != null) return { unride: true, veh: null };
    let best = null, bd = 2.6;
    for (const l of this.sim.loot.values()) { const d = Math.hypot(l.x - P.x, l.z - P.z); if (d < bd) { bd = d; best = l; } }
    if (best) return { loot: best };
    const v = this.sim.vehicleNear(P, 2.8); if (v) return { veh: v };
    const o = this.sim.nearestObjective(P, 4.5); if (o) return { obj: o };
    return null;
  }

  // ---------------------------------------------------------------- camera
  focus() { const P = this.local; if (P && (P.alive || !this.spectate)) return P; return this.spectate || P || { x: 0, y: 0, z: 0 }; }
  updateCamera(dt) {
    const P0 = this.focus(), sim = this.sim, cam = this.cam;
    const R = P0.id !== undefined ? this.rpos(P0, this._cp || (this._cp = { x: 0, y: 0, z: 0 })) : P0;
    const P = { x: R.x, y: R.y, z: R.z, state: P0.state, alive: P0.alive, swim: P0.swim };
    let tx, ty, tz, dist = this.camDist;
    // Indoors: lift the roof and swing the camera up over the walls so the room reads from above.
    const home = P.state === 'ground' && P.alive !== false ? sim.homes?.at(P.x, P.z, -0.05) : null; this.world.setInside(home);
    this.indoorK = THREE.MathUtils.damp(this.indoorK || 0, home && !this.scope.on ? 1 : 0, 6, dt);
    if (P.state === 'plane') { const pp = sim.planePos(); tx = pp.x; ty = pp.y; tz = pp.z; dist = 34; }
    else if (P.state === 'fall') { tx = P.x; ty = P.y + 2; tz = P.z; dist = 12; }
    else {
      tx = P.x; tz = P.z; ty = (P.swim ? -0.4 : this.map.ground(P.x, P.z) + Math.max(0, P.y - this.map.ground(P.x, P.z))) + 1.75 * BR_SIZE;
      // the ground under a running warrior rises and falls: follow it smoothly so the view does not bob
      this.camTy = this.camSnap || this.camTy === undefined ? ty : THREE.MathUtils.damp(this.camTy, ty, 9, dt); ty = this.camTy;
    }
    // In a melee fight, when you are not turning the camera yourself, it eases round to keep the
    // foe in front of you and pulls back a little so both warriors stay in frame.
    const T = this.aimTarget, fighting = T && !this.scope.on && P.state === 'ground' && this.t - (this.lookT || -9) > 0.9;
    if (fighting) { const want = Math.atan2(T.x - P.x, T.z - P.z), d = wrap(want - this.camYaw); if (Math.abs(d) < 2.2) this.camYaw += d * (1 - Math.exp(-2.2 * dt)); }
    this.fightK = THREE.MathUtils.damp(this.fightK || 0, T && !this.scope.on && P.state === 'ground' ? 1 : 0, 3, dt); dist += this.fightK * 1.1;
    { const v = P0.ride != null && sim.vehicles?.[P0.ride]; this.rideK = THREE.MathUtils.damp(this.rideK || 0, v ? VEHICLES[v.kind].cam : 0, 3, dt); dist += this.rideK; }
    const pitch = THREE.MathUtils.lerp(this.camPitch, Math.max(this.camPitch, 0.7), this.indoorK); dist = THREE.MathUtils.lerp(dist, Math.min(dist, 6), this.indoorK);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const fx = Math.sin(this.camYaw) * cp, fz = Math.cos(this.camYaw) * cp;
    const sh = P.state === 'ground' ? 0.85 : 0;
    const rx = -Math.cos(this.camYaw), rz = Math.sin(this.camYaw); // screen right
    if (P0.ride != null) { // the view from a chariot is far back: come closer where a wall or pillar would hide the rider
      let to = dist; for (let q = 2.5; q < dist; q += 0.5) if ([0, sh * q / dist, sh].some((o) => sim.solidAt(tx - fx * q + rx * o, tz - fz * q + rz * o, ty + sp * q))) { to = Math.max(3.5, q - 0.6); break; }
      const was = this.rideD ?? dist; this.rideD = THREE.MathUtils.damp(was, to, to < was ? 16 : 3, dt); dist = Math.min(dist, this.rideD);
    } else this.rideD = undefined;
    let x = tx - fx * dist + rx * sh, z = tz - fz * dist + rz * sh, y = ty + sp * dist + 0.6;
    y = Math.max(y, this.map.ground(x, z) + 0.8, 0.6);
    const k = 1 - Math.exp(-14 * dt);
    this.camPos.x += (x - this.camPos.x) * k; this.camPos.y += (y - this.camPos.y) * k; this.camPos.z += (z - this.camPos.z) * k;
    if (P.state === 'plane' || this.camSnap) { this.camPos.set(x, y, z); this.camSnap = false; }
    cam.position.copy(this.camPos);
    // The scope: glide from the normal view to the shoulder (or the glass) and zoom in.
    const Sc = this.scope; if (!P0.local || !P0.alive) Sc.on = false; Sc.k = THREE.MathUtils.damp(Sc.k, Sc.on ? 1 : 0, 16, dt); if (Sc.k < 0.002) Sc.k = 0; if (Sc.k > 0.995) Sc.k = 1;
    Sc.z = THREE.MathUtils.damp(Sc.z || 1, Sc.on ? Sc.zoom : 1, 14, dt);
    const lx = tx + rx * sh * 0.5, ly = ty + 0.2 - (P.state === 'ground' ? 0 : 1), lz = tz + rz * sh * 0.5; this._look = (this._look || new THREE.Vector3()).set(lx, ly, lz);
    if (Sc.k > 0) { const { o, d } = this.scopePose(R); cam.position.lerp(o, Sc.k); this._look.lerp(V.copy(o).addScaledVector(d, 30), Sc.k); }
    // FOV kick on heavy blows (eases back).
    this.punch = Math.max(0, (this.punch || 0) - dt * 4); const fov = 2 * Math.atan(Math.tan(25 * Math.PI / 180) / Sc.z) * 180 / Math.PI - this.punch * 4 / Sc.z; if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    if (this.g.cam.shakeA > 0.001) { const s = this.g.cam.shakeA * 0.2 / Sc.z; cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; this.g.cam.shakeA *= Math.exp(-dt * 9); }
    cam.lookAt(this._look);
    this.world.follow(V.set(tx, ty, tz));
  }

  // ---------------------------------------------------------------- frame
  update(dt) {
    this.t += dt; if (this.lockRing && !this.local?.alive) this.lockRing.visible = false; for (const sy of this.sayings || []) sy.t -= dt;
    const sim = this.sim, P = this.local;
    // vimana
    const pp = sim.planePos(); this.plane.visible = sim.phase === 'plane' || !pp.done;
    this.plane.position.set(pp.x, pp.y - 4, pp.z); this.plane.rotation.y = Math.atan2(sim.flight.dx, sim.flight.dz);
    this.updatePuppets(dt); this.updateVehicles(dt); this.updateProj(); this.updateDecals(dt);
    if ((this.lootT = (this.lootT || 0) - dt) <= 0) { this.lootT = 0.25; this.assignLoot(); }
    { const c = this.focus(); for (const s of this.lootPool) if (s.g.visible && s.m) {
      const pose = s.m.userData.pose; s.holder.rotation.y += dt * 1.3; s.holder.position.y = pose.y + Math.sin(this.t * 2 + s.lid) * 0.1;
      const d = Math.hypot(s.g.position.x - c.x, s.g.position.z - c.z); s.tag.visible = d < 7.5; s.tag.material.opacity = Math.min(1, (7.5 - d) / 2.5);
      s.ring.scale.setScalar(1 + Math.sin(this.t * 3 + s.lid) * 0.08);
    } }
    this.world.setBarrier(sim.zone.x, sim.zone.z, sim.zone.r);
    this.world.update(dt, this.g.fx, this.cam.position);
    if ((this.ambT = (this.ambT || 0) - dt) <= 0) { this.ambT = 0.5; this.updateAmbience(); }
    this.updateCamera(dt);
    this.updateHud(dt);
    // discovery of places
    if (P && P.alive && P.state === 'ground') { const poi = sim.poiAt(P.x, P.z, 4); if (poi && !this.discovered.has(poi.id)) { this.discovered.add(poi.id); this.discover(poi); } }
  }
  discover(poi) {
    const F = FEATURE[poi.cat], fn = F ? F.fn : poi.cat === 'ruins' ? 'Scattered weapons and supplies' : '';
    const el = $('#brPlace'); el.innerHTML = `<b>${esc(poi.name)}</b><small>${esc(fn)}${poi.neutral ? ' · no fighting inside' : ''}</small>`; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  }

  // ---------------------------------------------------------------- HUD
  bindHud() {
    this.mm = $('#brMini').getContext('2d');
    const big = $('#brMapBig canvas'); this.bigCtx = big.getContext('2d');
  }
  // The warrior you are fighting: name, health and armour at the top of the screen.
  updateFoe() {
    const el = $('#brFoe'); if (!el) return;
    const P = this.local, fresh = this.foe && this.t - (this.foeT || 0) < 5;
    const f = this.aimTarget || (fresh && this.foe.alive && Math.hypot(this.foe.x - P.x, this.foe.z - P.z) < 30 ? this.foe : null);
    if (!f || !P.alive) { if (this.foeShown) { el.classList.remove('on'); this.foeShown = null; } return; }
    const hp = Math.max(0, f.hp / f.maxHp), w = f.weapons?.[f.cur], wn = (w ? ITEM[w.id]?.name || '' : 'Bare hands') + (f.armour ? ' · ' + (ITEM[f.armour.id]?.name || 'Armour') : '') + (f.blocking ? ' · guarding' : '');
    const key = f.id + '|' + Math.round(hp * 200) + '|' + wn;
    if (key === this.foeShown) return; this.foeShown = key;
    el.innerHTML = `<div class="brFoeTop"><b>${esc(f.name)}</b><span>${esc(wn)}</span></div><div class="brFoeHp"><i class="lag" style="width:${(this.foeLag = Math.max(hp, f.id === this.foeLagId ? this.foeLag ?? hp : hp)) * 100}%"></i><i style="width:${hp * 100}%;background:${hp > 0.5 ? '#5ad16a' : hp > 0.25 ? '#ffb43a' : '#ff4a3a'}"></i></div>`;
    this.foeLagId = f.id; el.classList.add('on');
    clearTimeout(this.foeLagT); this.foeLagT = setTimeout(() => { this.foeLag = hp; this.foeShown = null; }, 600);
  }
  updateHud(dt) {
    const sim = this.sim, P = this.local; if (!P) return;
    const alive = sim.players.filter((p) => p.alive && !p.boss).length;
    $('#brAlive').textContent = alive; $('#brKills').textContent = P.kills;
    this.updateFoe(); this.updateScopeHud(); if (!this.scope.on) this.arc.visible = this.arcRing.visible = false;
    const Zn = sim.zone, tm = Math.ceil(sim.zoneTimer());
    $('#brZone').textContent = sim.phase === 'plane' && Zn.stage === 0 ? (P.state === 'plane' ? 'Jump from the vimana!' : 'The Maya barrier gathers…') : Zn.phase === 'final' ? 'Last stand' : Zn.phase === 'wait' ? `Barrier closes in ${Math.floor(tm / 60)}:${String(tm % 60).padStart(2, '0')}` : `Barrier closing · ${tm}s`;
    this.whereT = (this.whereT || 0) - dt; if (this.whereT <= 0) { this.whereT = 0.4; this.updateWhere(); }
    const outside = P.alive && P.state === 'ground' && !sim.inZone(P.x, P.z);
    $('#brZone').classList.toggle('warn', outside);
    $('#brOut').classList.toggle('on', outside);
    // health / stamina
    $('#brHp i').style.width = (P.hp / P.maxHp * 100) + '%'; $('#brHp').classList.toggle('low', P.hp < 30);
    $('#brSt i').style.width = (P.st / P.maxSt * 100) + '%';
    $('#brHpN').textContent = Math.ceil(P.hp);
    const SG = SIGNATURES[P.defId] || SIGNATURES.suryaveer, full = P.astra >= ASTRA_MAX;
    $('#brAstra i').style.width = Math.min(100, P.astra / ASTRA_MAX * 100) + '%'; $('#brAstra').classList.toggle('full', full);
    const sk = `${P.spCd > 0 ? Math.ceil(P.spCd) : 'ready'}|${full}|${P.ride != null}|${!!sim.flight4(P)}|${keyName('p1', 'special')}${keyName('p1', 'ult')}${keyName('br', 'aim')}`;
    if (sk !== this.lastSk) { this.lastSk = sk; $('#brSkills').innerHTML = `<span class="${P.spCd > 0 ? '' : 'ok'}">${kbd('Special', 'p1', 'special')}${esc(SG.special.name)}${P.spCd > 0 ? ` <i>${Math.ceil(P.spCd)}s</i>` : ''}</span><span class="${full ? 'ok astra' : ''}">${kbd('Astra', 'p1', 'ult')}${esc(SG.astra.name)}${full ? '' : ` <i>${Math.floor(P.astra)}%</i>`}</span>` + (isTouch ? '' : P.ride != null ? `<span class="ok">${kbd('', 'br', 'use')}Get off</span>` : sim.flight4(P) ? `<span class="ok">${kbd('Aim', 'br', 'aim')}Aim</span>` : ''); }
    const buffs = []; if (P.armour) buffs.push(`<span style="color:${TIER[ITEM[P.armour.id].tier].color}">${icon('armour')}${Math.round(ITEM[P.armour.id].armour * 100)}%</span>`);
    if (P.wards.fire > 0) buffs.push(`<span style="color:#ff8a3a">${icon('ward')}${Math.ceil(P.wards.fire)}s</span>`); if (P.wards.thunder > 0) buffs.push(`<span style="color:#c9a6ff">${icon('ward')}${Math.ceil(P.wards.thunder)}s</span>`);
    for (const k in P.perks) buffs.push(`<span title="${k}">${icon('scroll')}</span>`);
    if (P.reveal > 0) buffs.push(`<span style="color:#ffd27a">👁 ${Math.ceil(P.reveal)}s</span>`);
    if (P.sanct) buffs.push('<span style="color:#9fe0a0">Sanctuary</span>'); if (P.inForest) buffs.push('<span style="color:#8fd08f">Hidden in forest</span>'); if (P.swim) buffs.push('<span style="color:#7fd0ff">Swimming</span>');
    const bh = buffs.join(''); if (bh !== this.lastBuffs) { $('#brBuffs').innerHTML = bh; this.lastBuffs = bh; }
    // inventory
    const slot = (it, active, extra = '') => { if (!it) return `<div class="brSlot empty${active ? ' on' : ''}">${icon('fists')}<span>Bare hands</span></div>`; const I = ITEM[it.id], t = TIER[I.tier], st = weaponStats(I); return `<div class="brSlot${active ? ' on' : ''}" style="--tc:${t.color}">${icon(kindOf(I))}<span>${esc(I.name)}</span>${st.durability ? `<em style="width:${Math.max(0, it.dur / st.durability * 100)}%"></em>` : ''}${extra}</div>`; };
    const bowAmmo = (it) => it && ITEM[it.id].fam === 'bow' ? `<b class="ammo">${P.arrows}${P.arrowsEl ? `+<i style="color:#ff8a3a">${P.arrowsEl}</i>` : ''}</b>` : '';
    const relic = P.relic ? (() => { const I = ITEM[P.relic.id], E = ELEMENTS[I.el], cd = P.relicCd; return `<div class="brSlot relic" style="--tc:${TIER[I.tier].color};--ec:#${E.color.toString(16).padStart(6, '0')}">${icon('relic')}<span>${E.power}${P.relic.charges != null ? ` ×${P.relic.charges}` : ''}</span>${cd > 0 ? `<b class="cd">${Math.ceil(cd)}</b>` : ''}</div>`; })() : '';
    const inv = slot(P.weapons[0], P.cur === 0, bowAmmo(P.weapons[0])) + slot(P.weapons[1], P.cur === 1, bowAmmo(P.weapons[1])) + (P.shield ? slot(P.shield, false) : '') + relic;
    const bag = `<span>${icon('heal')}${P.herb}<small>herbs</small></span><span>${icon('heal')}${P.vial}<small>vials</small></span><span>${icon('stam')}${P.tonic}</span><span style="color:#f2c14e">${icon('coin')}${P.mudra}</span><span>${icon('mat')}${P.ore}<small>ore</small> ${P.cloth}<small>silk</small></span><span>◆${P.frag}<small>frag</small></span>`;
    const h = inv + '|' + bag; if (h !== this.lastInv) { $('#brInv').innerHTML = inv; $('#brBag').innerHTML = bag; this.lastInv = h; }
    // prompt
    const u = this.useTarget(); let prompt = '';
    if (P.state === 'plane') prompt = `${kbd('Jump', 'p1', 'jump')} Jump from the vimana`;
    else if (u?.loot) { const d = itemLine(u.loot.item.id); prompt = `${kbd('Use', 'br', 'use')} <b style="color:${d.tier.color}">${esc(d.name)}</b> <small style="color:${d.tier.color}">${d.tier.name}</small><br><small>${esc(d.desc)}</small>`; }
    else if (u?.unride) prompt = ''; // riding: nothing over the road (the way off is in the skills line and on the touch button)
    else if (u?.veh) prompt = isTouch ? '' : `${kbd('Ride', 'br', 'use')} Ride the <b>${esc(VEHICLES[u.veh.kind].name)}</b><br><small>${VEHICLES[u.veh.kind].note}</small>`;
    else if (u?.obj) prompt = `${kbd('Use', 'br', 'use')} ${esc(objLabel(u.obj, sim))}`;
    if (P.channel) prompt = `<div class="brBar"><i style="width:${Math.min(100, P.channel.t / P.channel.dur * 100)}%"></i></div>${esc({ lookout: 'Scouting', forge: 'Forging', agni: 'Holding the Agni flame', herbs: 'Gathering herbs' }[P.channel.type] || '')}…`;
    if (P.act?.type === 'heal') prompt = `<div class="brBar"><i style="width:${Math.min(100, P.act.t / P.act.dur * 100)}%"></i></div>Healing…`;
    if (prompt !== this.lastPrompt) { $('#brPrompt').innerHTML = prompt; $('#brPrompt').classList.toggle('on', !!prompt); this.lastPrompt = prompt; }
    // crosshair + hurt indicator
    const w = P.weapons[P.cur]; const ranged = w && FAMILIES[ITEM[w.id].fam].kind === 'ranged';
    $('#brCross').className = (ranged && !this.scope.on ? 'on' : '') + (this.aimTarget ? ' lock' : '');
    this.hurtT = Math.max(0, (this.hurtT || 0) - dt);
    const hi = $('#brHurt'); hi.style.opacity = this.hurtT * 2; if (this.hurtDir != null) hi.style.transform = `translate(-50%,-50%) rotate(${-(this.hurtDir - this.camYaw) * 180 / Math.PI}deg)`;
    // touch buttons state
    if ($('#brTouch').classList.contains('show')) {
      $('#brTouch [data-act=brRelic]').classList.toggle('ready', !!P.relic && P.relicCd <= 0);
      $('#brTouch [data-act=brRelic]').style.display = P.relic ? '' : 'none';
      $('#brTouch [data-act=brUse]').classList.toggle('ready', !!u);
      { const lb = u?.unride ? 'Get off' : u?.veh ? 'Ride' : u?.obj ? 'Use' : 'Pick up', b = $('#brTouch [data-act=brUse]'); if (b.textContent !== lb) b.textContent = lb; }
      { const b = $('#brTouch [data-act=brThrow]'), on = !!sim.canThrow(P) && P.ride == null; b.style.display = on ? '' : 'none'; }
      { const a = $('#brTouch [data-act=brAim]'); a.classList.toggle('ready', this.scope.on); a.style.display = P.state === 'ground' && P.ride == null ? '' : 'none'; $('#brTouch [data-act=brZoom]').style.display = this.scope.on ? '' : 'none'; }
      $('#brTouch [data-act=special]').classList.toggle('ready', P.spCd <= 0);
      $('#brTouch [data-act=ult]').classList.toggle('ready', full);
      $('#brTouch [data-act=jump]').textContent = P.state === 'plane' ? 'Drop' : 'Jump';
    }
    this.drawMini(); if ($('#brMapBig').classList.contains('show')) this.drawBig();
    // kill feed
    const fh = sim.feed.filter((f) => sim.t - f.t < 12).map((f) => `<div>${f.a ? `<b>${esc(f.a)}</b> ${icon(f.w in ICON ? f.w : 'fists')} ` : ''}${esc(f.b)}</div>`).join('');
    if (fh !== this.lastFeed) { $('#brFeed').innerHTML = fh; this.lastFeed = fh; }
    this.updateLabels();
  }
  // Line of sight to a foe, looked up a few times a second.
  inSight(p) {
    if (!this.markable(p, 120)) return false; let e = this.sight.get(p.id); if (!e) this.sight.set(p.id, (e = { t: -9, v: false }));
    if (this.t - e.t > 0.2) { e.t = this.t + Math.random() * 0.05; e.v = this.sim.canSee(this.local, p); } return e.v;
  }
  updateLabels() {
    const box = $('#brLabels'), c = this.focus(); const out = [];
    for (const p of this.sim.players) {
      if (p === this.local || !p.alive || p.state !== 'ground') continue;
      const d = Math.hypot(p.x - c.x, p.z - c.z), aimed = this.scope.on && this.inSight(p); if (d > 28 && !aimed) continue;
      const v = V.set(p.x, this.map.ground(p.x, p.z) + 2.5 * BR_SIZE, p.z).project(this.cam); if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) continue;
      out.push(`<div class="brTag${p.boss ? ' boss' : ''}${aimed ? ' aimed' : ''}" style="left:${(v.x + 1) / 2 * 100}%;top:${(1 - v.y) / 2 * 100}%"><span>${esc(p.name)}${aimed ? ` <em>${Math.round(d)} m</em>` : ''}</span><i><b style="width:${p.hp / p.maxHp * 100}%"></b></i></div>`);
    }
    for (const sy of this.sayings || []) { if (sy.t <= 0 || !sy.p.alive) continue; const p = sy.p; const v = V.set(p.x, this.map.ground(p.x, p.z) + 3.1 * BR_SIZE + (1.4 - sy.t) * 0.6, p.z).project(this.cam); if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) continue; out.push(`<div class="brSay" style="left:${(v.x + 1) / 2 * 100}%;top:${(1 - v.y) / 2 * 100}%;opacity:${Math.min(1, sy.t * 2)}">${esc(sy.text)}</div>`); }
    if (c.state === 'ground') for (const r of this.roadTags || []) {
      const v = V.set(r.x, this.map.ground(r.x, r.z) + 1.2, r.z).project(this.cam); if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) continue;
      out.push(`<div class="brRoadTag ${r.cls}" style="left:${((v.x + 1) / 2 * 100).toFixed(1)}%;top:${((1 - v.y) / 2 * 100).toFixed(1)}%">${esc(r.n)}</div>`);
    }
    const h = out.join(''); if (h !== this.lastLabels) { box.innerHTML = h; this.lastLabels = h; }
  }
  mapXY(x, z, s, cx, cz, size) { return [(x - cx) * s + size / 2, (z - cz) * s + size / 2]; }
  drawZoneAndMarks(g, s, cx, cz, size) {
    const sim = this.sim, Zn = sim.zone, P = (x, z) => this.mapXY(x, z, s, cx, cz, size);
    g.lineWidth = 2; g.strokeStyle = 'rgba(120,200,255,0.95)'; let [x, y] = P(Zn.x, Zn.z); g.beginPath(); g.arc(x, y, Zn.r * s, 0, Math.PI * 2); g.stroke();
    if (Zn.to && Zn.phase !== 'final') { g.strokeStyle = 'rgba(255,255,255,0.9)'; g.setLineDash([5, 4]); [x, y] = P(Zn.to.x, Zn.to.z); g.beginPath(); g.arc(x, y, Zn.to.r * s, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
    if (sim.phase === 'plane') { const f = sim.flight; g.strokeStyle = 'rgba(255,215,120,0.9)'; g.lineWidth = 2; g.beginPath(); g.moveTo(...P(f.ax, f.az)); g.lineTo(...P(f.bx, f.bz)); g.stroke(); const pp = sim.planePos(); [x, y] = P(pp.x, pp.z); g.fillStyle = '#ffd27a'; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
    if (this.mapMarker) { [x, y] = P(this.mapMarker.x, this.mapMarker.z); g.fillStyle = '#ffb22e'; g.beginPath(); g.moveTo(x, y); g.lineTo(x - 5, y - 10); g.lineTo(x + 5, y - 10); g.fill(); }
    // enemies seen from a lookout, or sensed with the Keen Eye scroll
    const L = this.local;
    if (L && (L.reveal > 0 || L.perks.sense)) for (const o of sim.players) { if (o === L || !o.alive || o.state !== 'ground') continue; const d = Math.hypot(o.x - L.x, o.z - L.z); if (L.reveal > 0 ? d < 260 : d < 100 && !o.inForest) { [x, y] = P(o.x, o.z); g.fillStyle = o.boss ? '#b040ff' : '#ff4040'; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); } }
    if (L) { const me = L.state === 'plane' ? sim.planePos() : L; [x, y] = P(me.x, me.z); g.save(); g.translate(x, y); g.rotate(-this.camYaw); g.fillStyle = '#3ab0ff'; g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, 7); g.lineTo(5, -5); g.lineTo(0, -2); g.lineTo(-5, -5); g.closePath(); g.fill(); g.stroke(); g.restore(); }
  }
  // Real road and area names on a map canvas, with halos, along the roads, without overlaps.
  drawLabels(g, s, cx, cz, size, big) {
    const Lb = this.map.labels; if (!Lb) return;
    const P = (x, z) => this.mapXY(x, z, s, cx, cz, size), boxes = [], px = size / (big ? 1 : 1);
    const free = (x, y, w, h) => { for (const b of boxes) if (Math.abs(b[0] - x) * 2 < b[2] + w && Math.abs(b[1] - y) * 2 < b[3] + h) return false; boxes.push([x, y, w, h]); return true; };
    const dpr = big ? Math.min(2, devicePixelRatio) : 1;
    g.save(); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    // areas first (they matter most), then roads by importance
    const af = Math.round((big ? 15 : 11) * dpr);
    g.font = `800 ${af}px Rajdhani, system-ui, sans-serif`;
    for (const pl of Lb.places) {
      const [x, y] = P(pl.x, pl.z); if (x < -40 || y < -20 || x > size + 40 || y > size + 20) continue;
      const t = pl.n.toUpperCase(), w = g.measureText(t).width + 8 * dpr; if (!free(x, y, w, af * 1.4)) continue;
      g.lineWidth = 4 * dpr; g.strokeStyle = 'rgba(20,10,40,0.85)'; g.strokeText(t, x, y); g.fillStyle = '#fff6dc'; g.fillText(t, x, y);
    }
    const rf = Math.round((big ? 13.5 : 9.5) * dpr);
    g.font = `600 ${rf}px system-ui, sans-serif`;
    for (const r of Lb.roads) {
      if (!big && r.cls === 'local' && s < 0.5) continue;
      const wc = (r._w ||= {}), w = wc[g.font] ??= g.measureText(r.n).width;
      for (const seg of r.segs) {
        // longest straight-ish run of the segment that fits the text
        let best = null;
        for (let i = 2; i < seg.length; i += 2) {
          const [x1, y1] = P(seg[i - 2], seg[i - 1]), [x2, y2] = P(seg[i], seg[i + 1]), L = Math.hypot(x2 - x1, y2 - y1);
          if (L > w + 6 && (!best || L > best[4])) best = [x1, y1, x2, y2, L];
        }
        if (!best) continue;
        const [x1, y1, x2, y2] = best, mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        if (mx < 0 || my < 0 || mx > size || my > size) continue;
        let a = Math.atan2(y2 - y1, x2 - x1); if (a > Math.PI / 2) a -= Math.PI; if (a < -Math.PI / 2) a += Math.PI;
        const bw = Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * rf, bh = Math.abs(Math.sin(a)) * w + Math.abs(Math.cos(a)) * rf;
        if (!free(mx, my, bw, bh)) continue;
        g.save(); g.translate(mx, my); g.rotate(a);
        g.lineWidth = 3 * dpr; g.strokeStyle = 'rgba(255,255,255,0.92)'; g.strokeText(r.n, 0, 0);
        g.fillStyle = r.cls === 'highway' ? '#7a3a00' : r.cls === 'arterial' ? '#3a2a14' : '#4a4a4a'; g.fillText(r.n, 0, 0);
        g.restore();
        break; // one label per road
      }
    }
    g.restore();
  }
  // Where am I: nearest named road and real area (for the location strip).
  whereIs(x, z) {
    const Lb = this.map.labels; if (!Lb) return {};
    let road = null, rd = 14, area = null, ad = 1e9; const near = [];
    for (const r of Lb.roads) {
      let bd = 70, bp = null;
      for (const seg of r.segs) for (let i = 2; i < seg.length; i += 2) {
        const ax = seg[i - 2], az = seg[i - 1], bx = seg[i], bz = seg[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
        if (d < rd) { rd = d; road = r.n; }
        if (d < bd) { bd = d; bp = [px, pz]; }
      }
      if (bp) near.push({ n: r.n, cls: r.cls, x: bp[0], z: bp[1], d: bd });
    }
    this.roadTags = near.filter((r) => r.d > 7).sort((a, b) => a.d - b.d).slice(0, 4);
    for (const p of Lb.places) { const d = Math.hypot(p.x - x, p.z - z); if (d < ad && d < 420) { ad = d; area = p.n; } }
    let poi = null; for (const p of this.map.pois) if (Math.hypot(p.x - x, p.z - z) < p.r * 1.4) { poi = p; break; }
    return { road, area, poi };
  }
  updateWhere() {
    const P = this.focus(); if (!P || P.state === 'plane') { $('#brLoc').classList.remove('on'); return; }
    const w = this.whereIs(P.x, P.z);
    const parts = [];
    if (w.area) parts.push(`<span>📍 ${esc(w.area)}</span>`);
    if (w.road) parts.push(`<span>🛣️ ${esc(w.road)}</span>`);
    if (w.poi) parts.push(`<span class="poi">${esc(w.poi.name)}${w.poi.real ? ` <small>${esc(w.poi.real)}</small>` : ''}</span>`);
    const html = parts.join('');
    if (html !== this.locHtml) { this.locHtml = html; $('#brLoc').innerHTML = html; $('#brLoc').classList.toggle('on', !!html); }
    if (w.area && w.area !== this.lastArea && P.state === 'ground') {
      this.lastArea = w.area; const b = $('#brArea');
      b.innerHTML = `<small>Entering</small>${esc(w.area)}`; b.classList.remove('on'); void b.offsetWidth; b.classList.add('on');
    }
  }
  // The free chariots. On the minimap the nearest one out of view waits at the rim, with its distance.
  drawVehicles(g, s, cx, cz, size, big) {
    const L = this.local, r = big ? size / 72 : 9, R = size / 2; let near = null, nd = 1e9;
    for (const v of this.sim.vehicles || []) {
      if (v.rider != null) continue;
      const [x, y] = this.mapXY(v.x, v.z, s, cx, cz, size), d = Math.hypot(x - R, y - R);
      if (big || d < R - r * 0.6) drawVehicleIcon(g, x, y, r, v.kind);
      if (d < nd) { nd = d; near = v; }
    }
    if (big || !near || nd < R - r * 0.6 || L?.ride != null || this.focus().state !== 'ground') return;
    const [x, y] = this.mapXY(near.x, near.z, s, cx, cz, size), a = Math.atan2(y - R, x - R), ex = R + Math.cos(a) * (R - r - 5), ey = R + Math.sin(a) * (R - r - 5);
    drawVehicleIcon(g, ex, ey, r, near.kind);
    const t = Math.round(nd / s) + ' m', tx = R + Math.cos(a) * (R - r - 27), ty = R + Math.sin(a) * (R - r - 22);
    g.font = '800 13px Rajdhani, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = 'rgba(20,10,40,.9)'; g.strokeText(t, tx, ty); g.fillStyle = '#ffe08a'; g.fillText(t, tx, ty);
  }
  drawMini() {
    const g = this.mm, size = g.canvas.width, src = this.world.groundCanvas, sim = this.sim, L = this.focus();
    const me = L.state === 'plane' ? sim.planePos() : L;
    const view = L.state === 'plane' || L.state === 'fall' ? 700 : 260, s = size / view, k = src.width / this.map.W;
    g.fillStyle = '#223'; g.fillRect(0, 0, size, size);
    g.drawImage(src, (me.x - view / 2 + this.map.W / 2) * k, (me.z - view / 2 + this.map.W / 2) * k, view * k, view * k, 0, 0, size, size);
    if (L.state === 'ground') this.drawLabels(g, s, me.x, me.z, size, false);
    this.drawVehicles(g, s, me.x, me.z, size, false);
    this.drawZoneAndMarks(g, s, me.x, me.z, size);
  }
  toggleMap(on) {
    const el = $('#brMapBig'); const show = on ?? !el.classList.contains('show'); el.classList.toggle('show', show);
    if (show) { document.exitPointerLock?.(); const c = el.querySelector('canvas'); const sz = Math.floor(Math.min(innerWidth, innerHeight) * 0.92); c.width = c.height = sz * Math.min(2, devicePixelRatio); c.style.width = c.style.height = sz + 'px'; this.drawBig(); }
  }
  drawBig() {
    const g = this.bigCtx, size = g.canvas.width, src = this.world.groundCanvas, W = this.map.W, s = size / W;
    g.drawImage(src, 0, 0, size, size);
    this.drawLabels(g, s, 0, 0, size, true);
    g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.font = `700 ${Math.round(size / 70)}px Rajdhani, sans-serif`;
    const col = { railway: '#ffcf6a', metro: '#6ac8ff', hospital: '#7affb0', school: '#ffe08a', fuel: '#ff8a3a', stadium: '#ff6a6a', hill: '#e0c090', worship: '#c8f0c8', park: '#9fe07a', commercial: '#ffd27a', industrial: '#c0b0a0', water: '#7fd0ff', ruins: '#d8c8b0' };
    for (const p of this.map.pois) {
      const [x, y] = this.mapXY(p.x, p.z, s, 0, 0, size);
      g.fillStyle = col[p.cat] || '#fff'; g.beginPath(); g.arc(x, y, size / 220, 0, 7); g.fill();
      if (['railway', 'metro', 'stadium', 'hill', 'commercial', 'industrial', 'school', 'hospital', 'fuel', 'worship'].includes(p.cat)) {
        const y0 = y - size / 140; g.lineWidth = 3; g.lineJoin = 'round'; g.strokeStyle = 'rgba(10,5,20,.8)'; g.strokeText(p.name, x, y0); g.fillStyle = col[p.cat]; g.fillText(p.name, x, y0);
        if (p.real) { const f = g.font; g.font = `500 ${Math.round(size / 95)}px system-ui, sans-serif`; g.strokeText(p.real, x, y0 + size / 75); g.fillStyle = '#fff'; g.fillText(p.real, x, y0 + size / 75); g.font = f; }
      }
    }
    this.drawVehicles(g, s, 0, 0, size, true);
    this.drawZoneAndMarks(g, s, 0, 0, size);
  }
  mapClick(e) {
    const c = $('#brMapBig canvas'); if (e.target !== c) { this.toggleMap(false); return; }
    const r = c.getBoundingClientRect(), W = this.map.W;
    const x = ((e.clientX - r.left) / r.width - 0.5) * W, z = ((e.clientY - r.top) / r.height - 0.5) * W;
    this.mapMarker = { x, z }; this.drawBig(); this.g.audio.play('ui');
  }
  showLore(poiId, gurukul) {
    const p = this.map.pois[poiId]; if (!p) return;
    const box = $('#brLore'); box.querySelector('h3').textContent = p.name;
    box.querySelector('p').textContent = gurukul ? LORE.school : LORE[p.cat] || LORE.worship;
    box.classList.add('show'); clearTimeout(this.loreT); this.loreT = setTimeout(() => box.classList.remove('show'), 7000);
  }
  showTrade(objId) {
    const P = this.local, box = $('#brTrade');
    box.querySelector('.list').innerHTML = TRADES.map((t, i) => `<button class="btn" data-i="${i}">${esc(t.label)} <small>${Object.entries(t.give).map(([k, v]) => `${v} ${k === 'mudra' ? 'mudras' : k}`).join(' + ')}</small></button>`).join('') + `<p class="note">You have ${P.mudra} mudras, ${P.cloth} silk.</p>`;
    box.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => { this.onTrade?.(objId, +b.dataset.i); setTimeout(() => this.showTrade(objId), 50); }));
    box.classList.add('show'); document.exitPointerLock?.();
  }
  onLocalDeath(by, e) {
    this.spectate = by && by.alive ? by : null;
    this.endScreen(false, e.place, by);
  }
  onWin(pid) {
    const L = this.local; if (!L) return;
    if (pid === L.id) this.endScreen(true, 1);
    else if (L.alive === false && !this.endShown) this.endScreen(false, L.place);
  }
  endScreen(win, place, by) {
    if (this.endShown && !win) return; this.endShown = true;
    const L = this.local, total = this.sim.players.filter((p) => !p.boss).length;
    setTimeout(() => this.onEnd?.({ win, place, kills: L.kills, dmg: Math.round(L.dmg), time: Math.round(this.sim.t), by: by?.name, total }), win ? 2600 : 1600);
  }
}

function objLabel(o, sim) {
  const p = sim.map.pois[o.poi];
  switch (o.type) {
    case 'vault': return 'Enter the vault tunnels';
    case 'lookout': return 'Climb the watchtower: reveal nearby warriors';
    case 'forge': return `Forge: upgrade your weapon (${LOOT_RULES.upgradeCost.fragments} fragments + ${LOOT_RULES.upgradeCost.ore} ore)`;
    case 'trade': return 'Trade at the bazaar';
    case 'lore': return 'Read the lore stone';
    case 'altar': return 'Read the gurukul scrolls';
    case 'trial': return 'Begin the training trial';
    case 'agni': return 'Take the Agni flame (risky)';
    case 'herbs': return 'Gather healing herbs';
    case 'pool': return 'Touch the sacred waters';
    case 'armoury': return 'Search the armoury racks';
    case 'heal': return 'Rest in the healing cave';
    case 'boss': return 'The Colosseum Guardian';
  }
  return p?.name || '';
}
export { icon, ICON };
