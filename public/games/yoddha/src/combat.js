import * as THREE from 'three';
import { buildFighterModel, animateCloth } from './model.js';
import { makeRng } from './net.js';
import { buildPoseSet, blend, JOINTS, POSE_SIZE } from './anim.js';
import { Trail } from './fx.js';

const DT = 1 / 60;
const GRAV = 24;
const BTN = ['light', 'heavy', 'block', 'dodge', 'jump', 'special', 'ult'];
const NEUTRAL = new Set(['idle', 'walk', 'block', 'blockstun', 'land']);
const SPECIAL_COST = 33;
const WHITE = new THREE.Color(1, 1, 1);
const V = new THREE.Vector3(), V2 = new THREE.Vector3();
const blankInput = () => ({ mx: 0, mz: 0, light: false, heavy: false, block: false, dodge: false, jump: false, special: false, ult: false });
const angTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
function wrapAng(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

export const VICTORY_NAMES = { dhanurdhar: 'Arrow to the Heavens', vajra: 'Earthshaker Roar', twinblade: 'Crossed Lightning', suryaveer: 'Salute to Surya', vayurakshak: 'Eye of the Storm', chhayaketu: 'Shadow Veil' };

export class Fighter {
  constructor(game, def, idx, skin = 0, opts = {}) {
    this.g = game; this.def = def; this.idx = idx; this.opts = opts;
    this.boss = !!opts.boss;
    this.model = buildFighterModel(def, skin, opts.boss ? { shadow: true } : {});
    game.scene.add(this.model.root);
    this.accent = (def.skins[skin] && def.skins[skin].accent) || def.colors.accent;
    if (this.boss) this.accent = 0xb040ff;
    this.poses = buildPoseSet(def);
    this.cur = Float32Array.from(this.poses.guard);
    this.tmp = new Float32Array(POSE_SIZE);
    this.maxHp = def.hp * (opts.hpMul || 1);
    this.moves = def.moves;
    this.radius = def.radius * (def.scale || 1);
    this.trail = new Trail(game.scene, this.accent);
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.yaw = 0;
    this.input = blankInput(); this.prev = blankInput(); this.buf = {};
    this.ult = 0; this.wins = 0; this.gait = 0; this.time = Math.random() * 10;
    this.stats = { maxCombo: 0, parries: 0, damageTaken: 0, ultLanded: 0 };
    if (def.id === 'chhayaketu' && !opts.noClones) {
      this.clones = [];
      for (let i = 0; i < 4; i++) {
        const c = buildFighterModel(def, skin, { shadow: true, alpha: 0.75 });
        c.root.visible = false; game.scene.add(c.root);
        c.pose = Float32Array.from(this.poses.guard);
        this.clones.push(c);
      }
    }
    this.addBlob();
    this.reset(0);
  }
  // Soft contact shadow (baked ambient occlusion) that grounds the feet; fades when airborne.
  addBlob() {
    if (!Fighter.blobTex) {
      const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
      const gr = x.createRadialGradient(64, 64, 4, 64, 64, 64);
      gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(0.45, 'rgba(0,0,0,0.42)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
      Fighter.blobTex = new THREE.CanvasTexture(c);
    }
    const r = this.radius * 2.1, geo = new THREE.PlaneGeometry(r * 2, r * 2); geo.rotateX(-Math.PI / 2);
    this.blob = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: Fighter.blobTex, transparent: true, depthWrite: false, opacity: 0.8, polygonOffset: true, polygonOffsetFactor: -3 }));
    this.blob.renderOrder = 1; this.g.scene.add(this.blob);
  }
  // Glowing ring on the floor, so players can tell two copies of the same warrior apart.
  addMarker(color) {
    const r = this.radius;
    const geo = new THREE.RingGeometry(r * 1.45, r * 1.85, 48); geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    this.marker = new THREE.Mesh(geo, mat); this.marker.renderOrder = 2;
    this.g.scene.add(this.marker);
    // Player colour: weapon trails, impacts and the hit flash on the opponent all use it,
    // so it is always clear whose attack landed.
    this.pcol = color; this.flashC = new THREE.Color(color).lerp(WHITE, 0.3);
    this.trail.mat.uniforms.uColor.value.set(color).lerp(new THREE.Color(this.accent), 0.25);
  }
  dispose() {
    const free = (mdl) => {
      this.g.scene.remove(mdl.root);
      mdl.root.traverse((o) => { if (o.userData.owned) o.geometry.dispose(); });
      new Set(Object.values(mdl.M).filter((m) => m && m.isMaterial)).forEach((m) => m.dispose());
    };
    free(this.model); this.trail.dispose(this.g.scene);
    if (this.marker) { this.g.scene.remove(this.marker); this.marker.geometry.dispose(); this.marker.material.dispose(); }
    if (this.blob) { this.g.scene.remove(this.blob); this.blob.geometry.dispose(); this.blob.material.dispose(); }
    if (this.clones) this.clones.forEach(free);
  }
  reset(x) {
    this.pos.set(x, 0, 0); this.vel.set(0, 0, 0);
    this.yaw = x < 0 ? Math.PI / 2 : -Math.PI / 2;
    this.hp = this.maxHp; this.energy = 40; this.guard = 100;
    this.state = 'intro'; this.stateT = 0; this.move = null; this.mf = 0;
    this.stunT = 0; this.hitstop = 0; this.invuln = 0; this.armor = false; this.flash = 0;
    this.hitCombo = 0; this.juggle = 0; this.comboShow = 0; this.comboDmg = 0; this.parryT = 0;
    this.hidden = false; this.airJumps = this.def.airJumps || 0; this.airDashed = false;
    this.held = null; this.react = 'hitH';
    for (const k of BTN) this.buf[k] = 0;
    this.model.root.visible = true;
    if (this.clones) this.clones.forEach((c) => (c.root.visible = false));
    this.cur.set(this.poses.salute);
  }
  get onGround() { return this.pos.y <= 0.0001 && this.vel.y <= 0; }
  get fwd() { return V2.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  setState(s) { this.state = s; this.stateT = 0; }

  // ---------------------------------------------------------------- simulation
  step(opp, match) {
    const I = this.input, P = this.prev;
    for (const k of BTN) { if (I[k] && !P[k]) this.buf[k] = 9; else if (this.buf[k] > 0) this.buf[k]--; }
    if (I.block && !P.block) this.parryT = 1; else if (this.parryT > 0 && ++this.parryT > 14) this.parryT = 0;
    Object.assign(this.prev, I);
    if (this.hitstop > 0) { this.hitstop--; return; }
    this.stateT++;
    if (this.invuln > 0) this.invuln--;
    if (this.comboShow > 0) this.comboShow--;
    this.energy = Math.min(100, this.energy + (match.infinite ? 5 : 0.11));
    this.guard = Math.min(100, this.guard + 0.22);
    if (match.infinite) this.ult = 100;

    switch (this.state) {
      case 'intro': case 'victory': case 'held': case 'outro': break;
      case 'idle': case 'walk': this.neutral(opp, match); break;
      case 'block':
        this.faceOpp(opp, 0.3); this.friction(0.75);
        if (this.tryActions(opp, match, true)) break;
        if (!I.block) this.setState('idle');
        break;
      case 'blockstun':
        this.friction(0.86);
        if (--this.stunT <= 0) this.setState(I.block ? 'block' : 'idle');
        break;
      case 'hitstun':
        this.friction(0.86);
        if (!this.onGround) { this.setState('juggle'); break; }
        if (--this.stunT <= 0) this.setState('idle');
        break;
      case 'stagger':
        this.friction(0.85);
        if (--this.stunT <= 0) this.setState('idle');
        break;
      case 'juggle':
        if (this.onGround && this.stateT > 2) {
          this.setState('down'); this.vel.multiplyScalar(0.3);
          this.g.fx.dust(this.pos, 14, this.g.arena?.dustColor); this.g.audio.play('land'); this.g.cam.shake(0.08);
        }
        break;
      case 'down':
        this.friction(0.8);
        if (this.stateT > 40 || (this.stateT > 18 && (I.light || I.heavy || I.jump || I.dodge || I.block))) { this.setState('getup'); this.invuln = 22; }
        break;
      case 'getup':
        if (this.stateT > 18) this.setState('idle');
        break;
      case 'ko': this.friction(0.85); break;
      case 'dodge': this.updateDodge(opp, match); break;
      case 'jump': this.updateAir(opp, match); break;
      case 'land':
        this.friction(0.6);
        if (this.stateT > 2 && this.tryActions(opp, match)) break;
        if (this.stateT > 5) this.setState('idle');
        break;
      case 'attack': this.updateMove(opp, match); break;
    }
    if (NEUTRAL.has(this.state) || this.state === 'getup') { this.hitCombo = 0; this.juggle = 0; }
    this.physics(match);
  }

  neutral(opp, match) {
    const I = this.input;
    this.faceOpp(opp, 0.25);
    if (this.tryActions(opp, match)) return;
    if (I.block) { this.setState('block'); this.vel.x = this.vel.z = 0; return; }
    const mag = Math.hypot(I.mx, I.mz);
    if (mag > 0.15) {
      const dx = I.mx / Math.max(1, mag), dz = I.mz / Math.max(1, mag);
      const f = this.fwd; const along = dx * f.x + dz * f.z;
      const spd = this.def.walk * (along > 0.3 ? 1 : along < -0.3 ? 0.78 : 0.85);
      this.vel.x = dx * spd; this.vel.z = dz * spd;
      if (this.state !== 'walk') this.setState('walk');
      if (Math.random() < 0.04) this.g.fx.dust(this.pos, 1, this.g.arena?.dustColor, 0.4);
    } else {
      this.vel.x *= 0.6; this.vel.z *= 0.6;
      if (this.state !== 'idle') this.setState('idle');
    }
  }

  tryActions(opp, match, fromBlock = false) {
    const b = this.buf;
    if (b.ult && this.ult >= 100 && this.moves.ULT) { b.ult = 0; return this.startMove('ULT', opp, match); }
    if (b.special && this.energy >= SPECIAL_COST) { b.special = 0; return this.startMove('SP', opp, match); }
    if (b.dodge) { b.dodge = 0; this.startDodge(opp); return true; }
    if (b.jump && !fromBlock) { b.jump = 0; this.startJump(); return true; }
    if (b.heavy) { b.heavy = 0; return this.startMove('H', opp, match); }
    if (b.light) { b.light = 0; return this.startMove('L1', opp, match); }
    return false;
  }

  startJump() {
    const I = this.input;
    this.vel.y = 8.2; this.vel.x = I.mx * this.def.walk * 1.05; this.vel.z = I.mz * this.def.walk * 1.05;
    this.setState('jump'); this.pos.y = 0.001;
    this.g.audio.play('jump'); this.g.fx.dust(this.pos, 6, this.g.arena?.dustColor, 0.8);
  }

  startDodge(opp) {
    const I = this.input; const mag = Math.hypot(I.mx, I.mz);
    if (mag > 0.3) this.dodgeDir = new THREE.Vector3(I.mx / mag, 0, I.mz / mag);
    else this.dodgeDir = new THREE.Vector3(this.pos.x - opp.pos.x, 0, this.pos.z - opp.pos.z).normalize();
    this.setState('dodge'); this.invuln = this.def.blink ? 14 : 12;
    this.g.audio.play(this.def.blink ? 'teleport' : 'dodge');
    this.g.emit('dodge', { f: this });
    if (this.def.blink) this.g.fx.sparks(V.copy(this.pos).setY(1), this.accent, 20, 3, 0.1);
  }
  updateDodge(opp, match) {
    const t = this.stateT;
    if (this.def.blink) {
      this.hidden = t >= 3 && t <= 10;
      if (t === 7) {
        this.pos.addScaledVector(this.dodgeDir, 2.8); this.clampArena(match); this.trail.pts.length = 0;
        this.g.fx.sparks(V.copy(this.pos).setY(1), this.accent, 20, 3, 0.1);
      }
      this.vel.x = this.vel.z = 0;
      if (t > 15) { this.hidden = false; this.setState('idle'); }
      return;
    }
    const k = Math.max(0, 1 - t / 16);
    this.vel.x = this.dodgeDir.x * 10 * k; this.vel.z = this.dodgeDir.z * 10 * k;
    if (t > 17) this.setState('idle');
  }

  updateAir(opp, match) {
    const I = this.input, b = this.buf;
    this.vel.x += I.mx * 0.08; this.vel.z += I.mz * 0.08;
    if (b.light && this.moves.AL) { b.light = 0; this.startMove('AL', opp, match); return; }
    if (b.heavy && this.moves.AH) { b.heavy = 0; this.startMove('AH', opp, match); return; }
    if (b.jump && this.airJumps > 0) {
      b.jump = 0; this.airJumps--; this.vel.y = 7.5; this.vel.x = I.mx * this.def.walk; this.vel.z = I.mz * this.def.walk;
      this.stateT = 0; this.g.audio.play('wind'); this.g.fx.ring(V.copy(this.pos), this.accent, 1.2, 0.3);
    }
    if (b.dodge && this.def.airDash && !this.airDashed) {
      b.dodge = 0; this.airDashed = true;
      const mag = Math.hypot(I.mx, I.mz); const f = this.fwd;
      const dx = mag > 0.3 ? I.mx / mag : f.x, dz = mag > 0.3 ? I.mz / mag : f.z;
      this.vel.set(dx * 11, 2, dz * 11); this.invuln = 8; this.g.audio.play('dodge');
      this.g.fx.ring(V.copy(this.pos).setY(this.pos.y + 1), this.accent, 1.4, 0.3, false);
    }
    if (this.onGround && this.stateT > 2) this.landNow();
  }
  landNow() {
    this.setState('land'); this.vel.x *= 0.3; this.vel.z *= 0.3;
    this.airJumps = this.def.airJumps || 0; this.airDashed = false;
    this.g.audio.play('land'); this.g.fx.dust(this.pos, 6, this.g.arena?.dustColor, 0.7);
  }

  startMove(id, opp, match) {
    const m = this.moves[id]; if (!m) return false;
    if (m.air && this.onGround) return false;
    if (!m.air && !this.onGround) return false;
    this.move = m; this.moveId = id; this.mf = 0; this.hits = 0; this.hitDone = false; this.evaded = false;
    this.ultCaught = null; this.ultLanded = false;
    this.setState('attack'); this.trail.pts.length = 0;
    this.ultPose = null;
    if (!m.air) this.faceOpp(opp, 1);
    if (m.special) { this.energy -= SPECIAL_COST; this.g.emit('special', { f: this }); }
    if (m.ult) { this.ult = 0; match.superFlash(this, id); this.g.emit('ult', { f: this }); }
    return true;
  }
  endMove() {
    this.move = null; this.armor = false; this.hidden = false;
    if (this.ultCaught) { const o = this.ultCaught; this.ultCaught = null; if (o.state === 'held') o.setState('idle'); }
    if (this.clones) this.clones.forEach((c) => (c.root.visible = false));
    this.setState(this.onGround ? 'idle' : 'jump');
  }

  updateMove(opp, match) {
    const m = this.move, f = this.mf++;
    const s = m.startup, a = m.active, total = s + a + m.recovery;
    if (this.ultCaught && this.ultCaught.state === 'ko') {
      this.ultCaught = null; this.invuln = 0; this.hidden = false; this.mf = s + a;
    }
    if (!m.air && m.ult !== 'quake') {
      if (f < s) this.faceOpp(opp, 0.2);
      const fw = this.fwd;
      if (f < s + a) { this.vel.x = fw.x * m.lunge; this.vel.z = fw.z * m.lunge; } else this.friction(0.7);
    }
    this.armor = !!(m.armor && f >= m.armor[0] && f <= m.armor[1]);
    if (m.invuln && f === m.invuln[0]) this.invuln = m.invuln[1] - m.invuln[0];
    if (f === Math.max(0, s - 3) && m.sfx) this.g.audio.play(m.sfx, m.power);
    if (m.teleport && f === m.teleport) this.teleportBehind(opp, match);
    if (m.shoot && f === m.shoot.frame) this.shoot(m.shoot, opp, match);
    if (m.windBlast && f === s) { this.g.fx.ring(V.copy(this.pos).addScaledVector(this.fwd, 1).setY(1.1), this.accent, 1.6, 0.35, false); this.windGust(); }
    if (m.quake && f === s) this.quakeFx(1.2, 0.25);
    if (m.ult) ULT[m.ult](this, f, opp, match);
    if (this.state !== 'attack') return; // ult script may have ended the move

    if (f >= s && f < s + a && m.damage > 0) {
      const multi = m.multi || 1, gap = Math.max(1, Math.floor(a / multi));
      if (this.hits < multi && f - s >= this.hits * gap && this.checkMelee(opp, m, match)) this.hits++;
    }
    // Combo chains and cancels
    const cancel = f >= s + Math.min(a, 2) && (this.hitDone || f >= s + a);
    if (cancel && f < total && !m.ult) {
      const b = this.buf;
      if (b.light && m.chain.light) { b.light = 0; this.startMove(m.chain.light, opp, match); return; }
      if (b.heavy && m.chain.heavy) { b.heavy = 0; this.startMove(m.chain.heavy, opp, match); return; }
      if (this.hitDone && b.special && this.energy >= SPECIAL_COST && !m.special) { b.special = 0; this.startMove('SP', opp, match); return; }
      if (this.hitDone && b.ult && this.ult >= 100) { b.ult = 0; this.startMove('ULT', opp, match); return; }
    }
    if (m.air && this.onGround && f > 1) { this.move = null; this.armor = false; this.landNow(); return; }
    if (f >= total) this.endMove();
  }

  checkMelee(opp, m, match) {
    if (opp.state === 'ko' || opp.state === 'held') return false;
    const dx = opp.pos.x - this.pos.x, dz = opp.pos.z - this.pos.z, d = Math.hypot(dx, dz);
    if (d > m.range * (this.def.scale || 1) + opp.radius) return false;
    const f = this.fwd;
    if (d > 0.35 && (dx * f.x + dz * f.z) / d < 0.3 && !m.spin) return false;
    const dy = opp.pos.y - this.pos.y;
    if (dy > 1.7 || dy < -1.5) return false;
    if (m.low && opp.pos.y > 0.4) return false;
    const pt = this.hitPoint(opp, m);
    const r = match.resolveHit(this, opp, m, pt);
    if (r === 'evade') { if (!this.evaded) { this.evaded = true; this.g.popText('EVADE', opp.idx, '#9fe8ff'); this.g.emit('evade', { f: opp }); } return false; }
    return true;
  }
  hitPoint(opp, m) {
    const t = this.model.trails[m.limb] || this.model.trails.R;
    t.tip.getWorldPosition(V);
    V2.copy(opp.pos).setY(opp.pos.y + 1.15 * (opp.def.scale || 1));
    return V.lerp(V2, 0.55).clone();
  }

  // Visual burst when an arrow leaves the string: sparks, a flash of light and a shock ring.
  releaseFx() {
    const fx = this.g.fx; this.model.rig.bow.nock.getWorldPosition(V);
    fx.sparks(V, this.accent, 14, 4, 0.07); fx.burst(V, this.accent, 0.7, 0.12);
    fx.flash(V, this.accent, 14, 0.12);
    fx.ring(V2.copy(V), this.accent, 0.8, 0.22, false);
  }
  shoot(sp, opp, match) {
    const f = this.fwd.clone(); const sc = this.def.scale || 1;
    const start = this.pos.clone().addScaledVector(f, 0.7);
    start.y += sp.type === 'shockwave' ? 0.05 : 1.3 * sc;
    let vel = f.clone().multiplyScalar(sp.speed);
    if (sp.dive) { vel = new THREE.Vector3(f.x * 0.75, -0.66, f.z * 0.75).normalize().multiplyScalar(sp.speed); }
    else if (sp.type !== 'shockwave' && sp.type !== 'cyclone') {
      // Aim slightly toward the opponent's body height
      const dy = (opp.pos.y + 1.1 * (opp.def.scale || 1)) - start.y;
      const dist = Math.max(1, Math.hypot(opp.pos.x - start.x, opp.pos.z - start.z));
      vel.y = THREE.MathUtils.clamp(dy / dist, -0.3, 0.5) * sp.speed;
    }
    if (sp.type === 'cyclone') start.y = 0.02;
    match.addProjectile(this, sp, start, vel);
    if (sp.type === 'fireArrow' || sp.type === 'sunDisc') { this.g.fx.burst(start, this.accent, 1.5, 0.2); this.g.fx.flash(start, this.accent, 25, 0.2); }
    this.g.audio.play(sp.type === 'cyclone' ? 'wind' : sp.type === 'shockwave' ? 'boom' : 'bow');
  }
  teleportBehind(opp, match) {
    this.g.fx.sparks(V.copy(this.pos).setY(1), this.accent, 26, 3, 0.12);
    const back = new THREE.Vector3(Math.sin(opp.yaw), 0, Math.cos(opp.yaw));
    this.pos.copy(opp.pos).addScaledVector(back, -1.0); this.pos.y = 0; this.trail.pts.length = 0;
    this.clampArena(match); this.faceOpp(opp, 1);
    this.g.fx.sparks(V.copy(this.pos).setY(1), this.accent, 26, 3, 0.12);
    this.g.audio.play('teleport');
  }
  windGust() {
    const f = this.fwd;
    for (let i = 0; i < 30; i++) this.g.fx.add.emit(this.pos.x + f.x * 0.6, 0.6 + Math.random() * 1.2, this.pos.z + f.z * 0.6, f.x * (6 + Math.random() * 6) + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, f.z * (6 + Math.random() * 6) + (Math.random() - 0.5) * 2, 0.12, 0.7, 1.6, 1.5, 0.7, 0.35, 0, 3);
  }
  quakeFx(size, shake) {
    const p = this.pos.clone().addScaledVector(this.fwd, 1.2); p.y = 0.05;
    this.g.fx.ring(p, this.accent, 2.6 * size, 0.4); this.g.fx.dust(p, 24, this.g.arena?.dustColor, 3 * size);
    this.g.fx.sparks(p, 0xffc070, 20, 6, 0.1); this.g.cam.shake(shake);
  }

  faceOpp(opp, k) {
    const target = angTo(this.pos, opp.pos);
    this.yaw += wrapAng(target - this.yaw) * k;
  }
  friction(k) { if (this.onGround) { this.vel.x *= k; this.vel.z *= k; } }
  clampArena(match) {
    const R = match.radius, d = Math.hypot(this.pos.x, this.pos.z);
    if (d > R) { this.pos.x *= R / d; this.pos.z *= R / d; return true; }
    return false;
  }
  physics(match) {
    if (this.state === 'held') { this.vel.set(0, 0, 0); return; }
    if (this.pos.y > 0 || this.vel.y > 0) {
      this.vel.y -= (this.state === 'juggle' ? 21 : GRAV) * DT;
      this.pos.y += this.vel.y * DT;
      if (this.pos.y <= 0) { this.pos.y = 0; if (this.vel.y < -6) this.g.fx.dust(this.pos, 5, this.g.arena?.dustColor, 0.8); this.vel.y = 0; }
    }
    this.pos.x += this.vel.x * DT; this.pos.z += this.vel.z * DT;
    if (this.clampArena(match) && (this.state === 'juggle' || this.state === 'hitstun') && Math.hypot(this.vel.x, this.vel.z) > 4) {
      this.vel.x *= -0.3; this.vel.z *= -0.3; this.g.fx.dust(this.pos, 10, this.g.arena?.dustColor, 1.2); this.g.cam.shake(0.1);
    }
  }

  // ------------------------------------------------------------------ animation
  // Signature victory: a short flourish, then the warrior's own pose (visual only; this.vic is not synced).
  victoryPose(dt) {
    const P = this.poses, fx = this.g.fx, id = this.def.id, ac = this.accent;
    const v = this.vic ||= { t: 0, done: {} };
    const t = (v.t += dt), once = (k, at) => (t >= at && !v.done[k] ? (v.done[k] = true) : false);
    const hold = P['vic_' + id] || (this.idx % 2 ? P.victory2 : P.victory);
    const at = (h) => V.copy(this.pos).setY(h * (this.def.scale || 1));
    v.lift = 0; v.spin = 0; v.hide = false; v.jaw = 0; v.draw = 0;
    switch (id) {
      case 'dhanurdhar': // Arrow to the Heavens: looses a blazing arrow straight up, then kneels with the bow raised
        if (t < 1.0) {
          v.draw = THREE.MathUtils.smoothstep(t, 0.1, 0.55) * (t < 0.6 ? 1 : 0);
          if (once('shot', 0.6)) { const p = at(1.9); fx.beam(p, new THREE.Vector3(0, 1, 0), ac, 22, 0.9); fx.sparks(p, ac, 30, 6, 0.1); fx.flash(p, ac, 40, 0.3); this.g.audio.play('bow'); }
          if (once('star', 0.95)) { const p = at(16); fx.burst(p, ac, 7, 0.6); fx.sparks(p, ac, 60, 9, 0.16); }
          return { tgt: P.skyShot, rate: 14 };
        }
        if (Math.random() < 0.25) fx.aura(this.pos, ac, 1.2, 1);
        return { tgt: hold, rate: 7 };
      case 'vajra': // Earthshaker Roar: slams the gada into the ground, then roars with it on his shoulder
        if (t < 0.9) {
          if (once('slam', 0.5)) { const p = at(0.05); fx.ring(p, ac, 4.5, 0.5); fx.ring(p, 0xffffff, 2.5, 0.35); fx.dust(this.pos, 40, this.g.arena?.dustColor, 4); fx.sparks(p, 0xffc070, 40, 8, 0.12); fx.flash(at(0.5), ac, 50, 0.3); this.g.cam.shake(0.35); this.g.audio.play('heavy'); }
          return { tgt: t < 0.35 ? (P.overhead_w || P.overhead) : P.slam, rate: t < 0.35 ? 12 : 40 };
        }
        v.jaw = Math.min(1, (t - 0.9) * 3) * (t < 2.2 ? 1 : 0.4);
        if (once('roar', 1.0)) { fx.ring(at(1.6), ac, 2.2, 0.4, false); this.g.audio.play('boom'); }
        return { tgt: hold, rate: 8 };
      case 'twinblade': // Crossed Lightning: a full spin of both blades, then the talwars crossed before his face
        if (t < 0.75) { v.spin = -THREE.MathUtils.smoothstep(t, 0.05, 0.7) * Math.PI * 2; if (Math.random() < 0.6) fx.sparks(at(1.2), ac, 3, 5, 0.08); return { tgt: P.spinSlash, rate: 25 }; }
        if (once('cross', 0.85)) { fx.sparks(at(1.5), 0xffffff, 30, 5, 0.08); fx.burst(at(1.5), ac, 1.6, 0.2); fx.flash(at(1.5), ac, 30, 0.2); this.g.audio.play('parry'); }
        if (Math.random() < 0.3) fx.sparks(at(1.5), ac, 2, 2, 0.06);
        return { tgt: hold, rate: 10 };
      case 'suryaveer': // Salute to Surya: gathers light, then raises the shield to the sky in a burst of sunlight
        if (t < 0.7) { fx.aura(this.pos, 0xffd27a, 1.8, 2); return { tgt: P.ultCharge, rate: 10 }; }
        if (once('sun', 0.85)) { const p = at(2.3); fx.burst(p, 0xffe08a, 4.5, 0.5); fx.flash(p, 0xffd27a, 70, 0.6); fx.ring(p, 0xffd27a, 2.4, 0.5, false); fx.sparks(p, 0xffe0a0, 50, 7, 0.12); }
        if (Math.random() < 0.4) fx.trailPuff(at(2.35), 0xffd27a, 0.5, 0.3, 0.3);
        return { tgt: hold, rate: 8 };
      case 'vayurakshak': { // Eye of the Storm: rises on a whirlwind, arms spread
        v.lift = THREE.MathUtils.smoothstep(t, 0.1, 1.1) * 0.55 + Math.sin(t * 2.2) * 0.04;
        for (let i = 0; i < 2; i++) { const a = t * 9 + i * Math.PI, r = 0.7 + Math.sin(t * 3 + i) * 0.15; fx.trailPuff(V.set(this.pos.x + Math.cos(a) * r, 0.15 + ((t * 1.3 + i * 0.5) % 1) * 1.8, this.pos.z + Math.sin(a) * r), ac, 0.18, 0.4, 0.05); }
        if (once('gust', 0.3)) fx.ring(at(0.1), ac, 3, 0.5);
        if (Math.random() < 0.3) fx.dust(this.pos, 1, 0xd8f0f0, 1.5);
        return { tgt: hold, rate: 6 };
      }
      case 'chhayaketu': // Shadow Veil: dissolves into smoke and steps back out of it, arms folded
        v.hide = t > 0.3 && t < 0.85;
        if (once('vanish', 0.3) || once('appear', 0.85)) { for (let i = 0; i < 26; i++) fx.smoke.emit(this.pos.x + (Math.random() - 0.5) * 0.8, 0.2 + Math.random() * 1.6, this.pos.z + (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 1.2, 0.4 + Math.random(), (Math.random() - 0.5) * 1.2, 0.5 + Math.random() * 0.4, 0.12, 0.06, 0.18, 0.75, 0.9 + Math.random() * 0.5, 0, 1.5, 1.2); fx.sparks(at(1), ac, 20, 3, 0.08); }
        if (t > 0.85 && Math.random() < 0.5) fx.smoke.emit(this.pos.x + (Math.random() - 0.5) * 0.7, 0.05, this.pos.z + (Math.random() - 0.5) * 0.7, 0, 0.5, 0, 0.35, 0.14, 0.06, 0.2, 0.5, 1.2, 0, 0.5, 1); // shadow pooling at his feet
        return { tgt: t < 0.3 ? P.guard : hold, rate: t < 0.85 ? 30 : 7 };
    }
    return { tgt: hold, rate: 5 };
  }
  // A natural run (Rann Bhoomi): the stride length grows with speed, so the feet keep pace with the
  // ground; the knee of the swinging leg folds high, the trailing foot pushes off, the arms pump
  // against the legs, the shoulders counter-rotate the hips, the body bounces through flight and
  // banks into turns. Slow movement blends back to a relaxed walk.
  runCycle(o, n, dt, speed) {
    const sc = this.scale || 1, runK = Math.min(1, Math.max(0, (speed - 2.2) / 3.5)), k = Math.min(1, speed / 1.6);
    const stepLen = (0.62 + 0.55 * runK) * sc;
    this.gait += dt * Math.PI * Math.max(speed, 0.8) / stepLen;
    const s = Math.sin(this.gait), c = Math.cos(this.gait);
    const ph = Math.floor(this.gait / Math.PI);
    if (ph !== this.stepPh) { this.stepPh = ph; if (k > 0.25) { if (this.g.brStep) this.g.brStep(this, k); else this.g.audio.footstep(this.g.arena?.id, k); } }
    const f = this.fwd, along = (this.vel.x * f.x + this.vel.z * f.z) / Math.max(0.01, speed), dir = along >= -0.3 ? 1 : -1;
    const A = (0.42 + 0.42 * runK) * k * dir;
    o[11 * 3] -= s * A; o[14 * 3] += s * A; // thighs (negative = forward)
    const kn = (0.12 + 0.95 * runK) * k, base = 0.08 * k;
    o[12 * 3] += base + Math.max(0, c) ** 1.4 * kn + Math.max(0, -c) * 0.18 * k * (1 - runK);
    o[15 * 3] += base + Math.max(0, -c) ** 1.4 * kn + Math.max(0, c) * 0.18 * k * (1 - runK);
    this.toeL = Math.max(0, -s) * 0.45 * runK * k; this.toeR = Math.max(0, s) * 0.45 * runK * k;
    const arm = (0.28 + 0.5 * runK) * k;
    o[5 * 3] += s * arm; o[8 * 3] -= s * arm; // arms opposite the legs
    o[6 * 3] -= (0.15 + 0.25 * Math.max(0, -s)) * runK * k; o[9 * 3] -= (0.15 + 0.25 * Math.max(0, s)) * runK * k;
    if (runK < 0.5) { o[6 * 3] -= 0.1 * k; o[9 * 3] -= 0.1 * k; }
    o[0 * 3 + 1] -= s * 0.14 * k; o[2 * 3 + 1] += s * 0.2 * k; o[3 * 3 + 1] -= s * 0.06 * k; // hips/shoulders counter-rotate, head steady
    o[0 * 3 + 2] += s * 0.05 * k; // pelvis drops on the swing side
    o[n] += runK > 0.3 ? (Math.abs(s) * 0.075 - 0.035) * runK : Math.abs(c) * 0.035 * k;
    // bank into turns
    const yr = this.lastYaw == null ? 0 : Math.atan2(Math.sin(this.yaw - this.lastYaw), Math.cos(this.yaw - this.lastYaw)) / Math.max(dt, 1e-3);
    this.lastYaw = this.yaw;
    const want = THREE.MathUtils.clamp(-yr * speed * 0.022, -0.22, 0.22);
    this.lean = (this.lean || 0) + (want - (this.lean || 0)) * Math.min(1, dt * 8);
    o[n + 3] += this.lean;
  }
  // Riding: pedalling legs on a cycle, hands on the bars, a lean into turns.
  rideCycle(o, n, dt, speed) {
    if (this.pedal) {
      this.gait += dt * speed * 1.6; const s = Math.sin(this.gait), c = Math.cos(this.gait);
      o[11 * 3] += s * 0.32; o[12 * 3] += c * 0.32 + 0.05; o[14 * 3] -= s * 0.32; o[15 * 3] -= c * 0.32 - 0.05;
    }
    const yr = this.lastYaw == null ? 0 : Math.atan2(Math.sin(this.yaw - this.lastYaw), Math.cos(this.yaw - this.lastYaw)) / Math.max(dt, 1e-3);
    this.lastYaw = this.yaw;
    const want = this.ridePose === 'rideCar' ? 0 : THREE.MathUtils.clamp(-yr * speed * 0.03, -0.35, 0.35);
    this.lean = (this.lean || 0) + (want - (this.lean || 0)) * Math.min(1, dt * 6);
    o[n + 3] += this.lean;
  }
  animate(dt, opp) {
    this.time += dt;
    if (this.state !== 'victory') this.vic = null;
    const P = this.poses; const st = this.state; const m = this.move;
    let tgt = P.guard, rate = 14;
    switch (st) {
      case 'intro': tgt = P.salute; rate = 6; break;
      case 'block': case 'blockstun': tgt = P.block; rate = 35; break;
      case 'attack': {
        const f = this.mf, s = m.startup, a = m.active;
        if (f < s) { tgt = P[m.pose + '_w'] || P.guard; rate = THREE.MathUtils.clamp(150 / s, 12, 45); }
        else if (f < s + a) { tgt = P[m.pose] || P.guard; rate = 55; }
        else { tgt = P.guard; rate = THREE.MathUtils.clamp(110 / m.recovery, 7, 20); }
        if (m.ult && this.ultPose) { tgt = P[this.ultPose]; rate = 30; }
        break;
      }
      case 'hitstun': tgt = P[this.react]; rate = 45; break;
      case 'stagger': tgt = P.stagger; rate = 25; break;
      case 'held': tgt = this.stateT % 12 < 6 ? P.hitB : P.hitH; rate = 30; break;
      case 'juggle': tgt = P.air; rate = 18; break;
      case 'down': case 'ko': tgt = P.down; rate = 9; break;
      case 'getup': tgt = P.getup; rate = 16; break;
      case 'dodge': tgt = P.dodge; rate = 30; break;
      case 'jump': tgt = P.jump; rate = 12; break;
      case 'land': tgt = P.land; rate = 30; break;
      case 'victory': ({ tgt, rate } = this.victoryPose(dt)); break;
      case 'outro': tgt = P.salute; rate = 5; break;
      case 'ride': tgt = P[this.ridePose] || P.rideMoped; rate = 12; break;
      case 'walk': if (this.runStyle) { const sp = Math.hypot(this.vel.x, this.vel.z); if (sp > 2.4) { tgt = P.run; rate = 8; } } break;
    }
    blend(this.cur, tgt, 1 - Math.exp(-rate * dt));
    const o = this.tmp; o.set(this.cur);
    const n = JOINTS.length * 3;
    // Procedural layers: breathing, walk cycle
    const br = Math.sin(this.time * 2.2);
    o[2 * 3] += br * 0.025; o[n] += br * 0.008;
    const speed = Math.hypot(this.vel.x, this.vel.z);
    if (st === 'walk' && this.onGround && this.runStyle) this.runCycle(o, n, dt, speed);
    else if (st === 'ride') this.rideCycle(o, n, dt, speed);
    else if (st === 'walk' && this.onGround) {
      this.gait += dt * (5 + speed * 2.2);
      const s = Math.sin(this.gait), k = Math.min(1, speed / 2.5);
      const ph = Math.floor(this.gait / Math.PI);
      if (ph !== this.stepPh) { this.stepPh = ph; if (k > 0.25) { if (this.g.brStep) this.g.brStep(this, k); else this.g.audio.footstep(this.g.arena?.id, k); } }
      // Walking legs (thL=11, knL=12, thR=14, knR=15)
      const f = this.fwd; const along = (this.vel.x * f.x + this.vel.z * f.z) / Math.max(0.01, speed);
      const dir = along >= -0.3 ? 1 : -1;
      o[11 * 3] += s * 0.55 * k * dir; o[14 * 3] -= s * 0.55 * k * dir;
      o[12 * 3] += Math.max(0, -s) * 0.7 * k; o[15 * 3] += Math.max(0, s) * 0.7 * k;
      o[n] += Math.abs(Math.cos(this.gait)) * 0.04 * k;
      if (Math.abs(along) < 0.5) { o[11 * 3 + 2] += s * 0.25 * k; o[14 * 3 + 2] += s * 0.25 * k; }
    }
    // Keep feet flat when standing (a runner's trailing foot pushes off from the toes)
    if (this.onGround && st !== 'down' && st !== 'ko' && st !== 'juggle') {
      o[13 * 3] = -(o[11 * 3] + o[12 * 3]); o[16 * 3] = -(o[14 * 3] + o[15 * 3]);
      if (this.toeL) { o[13 * 3] += this.toeL; o[16 * 3] += this.toeR; this.toeL = this.toeR = 0; }
    }
    if (this.runStyle && st !== 'walk' && st !== 'ride') this.lean += (0 - this.lean) * Math.min(1, dt * 6);
    if (this.vic) o[n] += this.vic.lift || 0;
    const J = this.model.joints;
    for (let i = 0; i < J.length; i++) J[i].rotation.set(o[i * 3], o[i * 3 + 1], o[i * 3 + 2]);
    const hips = this.model.rig.hips;
    hips.position.y = 0.98 + o[n]; hips.position.z = o[n + 1];
    const body = this.model.body;
    body.rotation.x = o[n + 2]; body.rotation.z = o[n + 3];
    body.position.y = (st === 'down' || st === 'ko') ? 0.12 : 0;
    // Spin attacks rotate the whole body during active frames
    body.rotation.y = 0;
    if (st === 'attack' && m.spin) {
      const t = THREE.MathUtils.clamp((this.mf - m.startup) / m.active, 0, 1);
      body.rotation.y = -t * Math.PI * 2 * m.spin;
    }
    if (this.vic?.spin) body.rotation.y = this.vic.spin;
    const root = this.model.root;
    root.position.copy(this.pos); root.rotation.y = this.yaw;
    root.visible = !this.hidden && !this.vic?.hide;
    if (this.blob) {
      const h = Math.max(0, this.pos.y); this.blob.position.set(this.pos.x, 0.02, this.pos.z);
      this.blob.visible = !this.hidden; this.blob.material.opacity = 0.8 / (1 + h * 1.6); this.blob.scale.setScalar(1 + h * 0.35);
    }
    if (this.marker) {
      this.marker.position.set(this.pos.x, 0.035, this.pos.z); this.marker.visible = !this.hidden;
      this.marker.material.opacity = 0.55 + 0.25 * Math.sin(this.time * 4);
    }
    // Hit flash and armour glow
    const fl = Math.max(0, this.flash);
    const armorK = this.armor ? 0.5 + Math.sin(this.time * 40) * 0.2 : 0;
    for (const mt of this.model.flashMats) {
      mt.emissive.copy(mt.userData.baseEm);
      if (fl > 0) mt.emissive.lerp(this.flashC || WHITE, fl * 0.55); // tinted by the attacker's player colour
      if (armorK) mt.emissive.lerp(new THREE.Color(1, 0.7, 0.2), armorK);
      mt.emissiveIntensity = mt.userData.baseEI + fl * 0.3 + armorK;
    }
    this.flash -= dt * 9;
    // Expression + bow draw for the cloth/face/bow animation.
    const ex = this.ex ||= {};
    ex.anger = st === 'attack' || st === 'block' || this.vic?.jaw ? 1 : 0;
    ex.pain = st === 'hitstun' || st === 'stagger' || st === 'held' || st === 'juggle' || st === 'down' || st === 'ko' ? 1 : 0;
    ex.draw = this.vic?.draw || 0; ex.roar = this.vic?.jaw || 0;
    if (st === 'attack' && m) {
      const sf = m.shoot ? m.shoot.frame : m.ult === 'arrowRain' ? 12 : 0;
      if (sf) ex.draw = this.mf <= sf ? THREE.MathUtils.smoothstep(this.mf, 1, sf) : Math.max(0, 1 - (this.mf - sf) / 3);
      if (sf && this.mf === sf && this.model.rig.bow && !this.relFx) { this.relFx = true; this.releaseFx(); }
      if (this.mf < sf) this.relFx = false;
    }
    ex.power = (this.ult >= 100 ? 0.7 : 0) + (st === 'attack' && m?.special ? 0.8 : 0);
    if (this.model.rig.bow && ex.draw > 0.3 && Math.random() < ex.draw * 0.6) { // energy gathering on the string
      this.model.rig.bow.nock.getWorldPosition(V); this.g.fx.trailPuff(V, this.accent, 0.06 + ex.power * 0.05, 0.25, 0.12);
    }
    animateCloth(this.model, this.time, speed + Math.abs(this.vel.y) * 0.3, st === 'attack' ? 0.3 : 0, ex);
    // Trail during active frames
    const trailOn = st === 'attack' && m && this.mf >= m.startup - 1 && this.mf < m.startup + (m.ult ? 14 : m.active + 3) && !m.shoot && (!m.ult || m.ult === 'thousandCuts');
    const tr = m ? (this.model.trails[m.limb] || this.model.trails.R) : this.model.trails.R;
    this.trail.update(tr.base, tr.tip, trailOn, dt);
    // Aura when ultimate is ready
    if (this.ult >= 100 && st !== 'ko') this.g.fx.aura(this.pos, this.accent, 1.9 * (this.def.scale || 1), 1);
    if (this.boss && Math.random() < 0.5) this.g.fx.aura(this.pos, 0x8020ff, 2, 1);
  }
}

// ---------------------------------------------------------------- projectiles
const PROJ_R = { arrow: 0.22, fireArrow: 0.32, sunDisc: 0.5, cyclone: 0.6, shockwave: 0.55, tornado: 1.3, rainArrow: 0.55 };
class Projectile {
  constructor(match, owner, spec, pos, vel) {
    this.m = match; this.owner = owner; this.spec = spec; this.type = spec.type;
    this.pos = pos.clone(); this.vel = vel.clone(); this.life = spec.life || 90; this.age = 0;
    this.radius = PROJ_R[this.type] || 0.3; this.hits = 0; this.cool = 0; this.dead = false;
    this.mesh = match.g.fx.projectileMesh(this.type === 'rainArrow' ? 'fireArrow' : this.type, owner.accent);
    match.g.scene.add(this.mesh);
    this.sync();
  }
  sync() {
    this.mesh.position.copy(this.pos);
    if (this.type.includes('rrow')) this.mesh.lookAt(V.copy(this.pos).add(this.vel));
  }
  step() {
    const fx = this.m.g.fx; this.age++;
    if (this.type === 'tornado') {
      const t = this.m.opponentOf(this.owner);
      const dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z, d = Math.hypot(dx, dz) || 1;
      this.vel.x += (dx / d * 4.5 - this.vel.x) * 0.06; this.vel.z += (dz / d * 4.5 - this.vel.z) * 0.06;
    }
    this.pos.addScaledVector(this.vel, DT);
    if (--this.life <= 0) return this.kill(false);
    if (this.cool > 0) this.cool--;
    if (this.type === 'shockwave') { this.pos.y = 0.05; if (this.age % 2 === 0) { fx.dust(this.pos, 2, this.m.g.arena?.dustColor, 1.2); fx.sparks(this.pos, this.owner.accent, 2, 3, 0.08); } }
    else if (this.type === 'cyclone' || this.type === 'tornado') {
      this.mesh.userData.shader.uniforms.uT.value += DT; this.mesh.rotation.y += 0.3;
      if (this.age % 2 === 0) fx.dust(this.pos, 1, 0xd8f0f0, 1.6);
    } else {
      fx.trailPuff(this.pos, this.owner.pcol ?? this.owner.accent, this.type === 'arrow' ? 0.12 : 0.3, this.type === 'arrow' ? 0.15 : 0.3); // trail in the shooter's player colour
      if (this.type.includes('rrow')) { // energy trail: a second, finer streak and stray motes
        V.copy(this.pos).addScaledVector(this.vel, -0.008); fx.trailPuff(V, this.owner.accent, 0.08, 0.22, 0.02);
        if (this.type !== 'arrow' && this.age % 2 === 0) fx.sparks(this.pos, this.owner.accent, 2, 1.5, 0.05);
      }
      if (this.type === 'sunDisc') this.mesh.userData.spin.rotation.z += 0.4;
    }
    if (this.type === 'rainArrow' && this.pos.y <= 0.05) {
      fx.burst(V.copy(this.pos).setY(0.2), this.owner.accent, 1.2, 0.2); fx.dust(this.pos, 4, 0xff9050, 1.5); fx.sparks(this.pos, this.owner.accent, 8, 4, 0.1);
      return this.kill(false);
    }
    if (this.pos.y < -0.3 || Math.hypot(this.pos.x, this.pos.z) > 30) return this.kill(false);
    this.sync();
    // Collision with target
    const t = this.m.opponentOf(this.owner);
    if (this.cool === 0 && t.state !== 'ko') {
      const sc = t.def.scale || 1;
      const cy = THREE.MathUtils.clamp(this.pos.y, t.pos.y + 0.2, t.pos.y + 1.7 * sc);
      const d = Math.hypot(this.pos.x - t.pos.x, this.pos.y - cy, this.pos.z - t.pos.z);
      if (d < this.radius + t.radius && !(this.spec.low && t.pos.y > 0.5)) {
        const sp = this.spec;
        const multi = sp.multi || 1;
        const final = this.hits + 1 >= multi;
        const hit = { ...sp, damage: sp.damage, knock: final ? sp.knock : (sp.midKnock || 'light'), lift: final ? sp.lift : sp.midLift || 0, power: sp.power || 2, projectile: true, dirVec: this.vel, chip: true, special: true };
        const r = this.m.resolveHit(this.owner, t, hit, this.pos.clone());
        if (r === 'evade') return;
        if (r === 'parry') { // Reflect it back
          this.owner = t; this.vel.multiplyScalar(-1.15); this.life = 80; this.mesh.lookAt(V.copy(this.pos).add(this.vel));
          return;
        }
        this.hits++;
        if (final) return this.kill(true);
        this.cool = sp.gap || 7;
      }
    }
  }
  kill(impact) {
    if (this.dead) return; this.dead = true;
    if (impact && this.type === 'tornado') this.m.g.fx.dust(this.pos, 30, 0xd8f0f0, 3);
    this.m.g.scene.remove(this.mesh);
    this.mesh.traverse((o) => { if (o.material && !o.material.userData.shared) o.material.dispose(); });
  }
}

// ---------------------------------------------------------------- ultimates
const ULT = {
  arrowRain(f, fr, opp, m) {
    const s = f.move.startup;
    f.ultPose = fr < s ? 'skyShot_w' : 'skyShot';
    if (fr === s) {
      f.g.audio.play('bow'); const p = f.pos.clone().setY(2.5 * f.def.scale);
      f.g.fx.burst(p, f.accent, 2.5, 0.3); f.g.fx.flash(p, f.accent, 40, 0.3);
      for (let i = 0; i < 20; i++) f.g.fx.trailPuff(V.copy(f.pos).setY(2 + i * 0.5), f.accent, 0.4, 0.5, 0.3);
    }
    if (fr >= s + 10 && fr <= s + 52 && (fr - s) % 3 === 0) {
      const k = (fr - s - 10) / 3; const last = fr >= s + 51;
      const tp = opp.pos.clone().add(new THREE.Vector3((m.rng() - 0.5) * 2.6, 0, (m.rng() - 0.5) * 2.6).add(opp.vel.clone().multiplyScalar(0.25)));
      const start = tp.clone().add(new THREE.Vector3(-1.5, 13, 0));
      const vel = tp.clone().sub(start).normalize().multiplyScalar(30);
      m.addProjectile(f, { type: 'rainArrow', damage: last ? 5 : 2.4, knock: last ? 'down' : 'light', lift: 5, push: 2, hitstun: 26, blockstun: 10, guardDmg: 6, power: 2, ult: true, life: 60 }, start, vel);
      if (k % 3 === 0) f.g.audio.play('swish');
    }
  },
  quake(f, fr, opp, m) {
    const s = f.move.startup;
    if (fr < s) { f.ultPose = 'ultCharge_w'; return; }
    if (fr === s) {
      const d = Math.min(9, Math.hypot(opp.pos.x - f.pos.x, opp.pos.z - f.pos.z));
      const dir = new THREE.Vector3(opp.pos.x - f.pos.x, 0, opp.pos.z - f.pos.z).normalize();
      f.vel.set(dir.x * d / 0.8, 9.6, dir.z * d / 0.8); f.pos.y = 0.01;
      f.g.fx.dust(f.pos, 20, f.g.arena?.dustColor, 2); f.g.audio.play('jump');
    }
    if (fr > s && !f.ultLanded) {
      f.ultPose = 'slam_w';
      f.vel.y -= 0.0; // gravity handled by physics
      // Prevent the generic lunge from overriding the leap velocity
      if (!f.onGround) { f.g.fx.aura(f.pos, f.accent, 1.8, 2); return; }
      f.ultLanded = true; f.ultPose = 'slam'; f.vel.set(0, 0, 0);
      const c = f.pos.clone();
      f.g.fx.ring(c.clone().setY(0.05), f.accent, 7, 0.6); f.g.fx.ring(c.clone().setY(0.1), 0xffffff, 4, 0.4);
      f.g.fx.dust(c, 60, f.g.arena?.dustColor, 5); f.g.fx.sparks(c.clone().setY(0.3), f.accent, 60, 10, 0.15);
      f.g.fx.rockSpikes(c, f.accent, 16, 4.2); f.g.fx.flash(c.clone().setY(1), f.accent, 60, 0.4);
      f.g.audio.play('boom'); f.g.cam.shake(0.7); m.slowmo(0.35, 0.35);
      const d = Math.hypot(opp.pos.x - c.x, opp.pos.z - c.z);
      if (d < 4.4 && opp.pos.y < 1.2) {
        m.resolveHit(f, opp, { damage: 30, knock: 'launch', lift: 12, push: 3, hitstun: 40, power: 4, unblockable: true, ult: true, dirVec: new THREE.Vector3(opp.pos.x - c.x, 0, opp.pos.z - c.z) }, opp.pos.clone().setY(1));
      }
      f.mf = f.move.startup + f.move.active; // jump to recovery
    }
  },
  thousandCuts(f, fr, opp, m) {
    const s = f.move.startup;
    if (!f.ultCaught) {
      if (fr >= s && fr < s + 16) {
        f.g.fx.trailPuff(V.copy(f.pos).setY(1), f.accent, 0.5, 0.4, 0.4);
        const d = Math.hypot(opp.pos.x - f.pos.x, opp.pos.z - f.pos.z);
        if (d < 1.5 && opp.state !== 'ko') {
          if (opp.invuln > 0) { f.g.popText('EVADE', opp.idx, '#9fe8ff'); f.mf = s + f.move.active; return; }
          f.ultCaught = opp; opp.setState('held'); opp.move = null; opp.hidden = false; f.ultStep = 0; f.invuln = 200;
          f.g.audio.play('zap'); m.slowmo(0.5, 0.2);
        }
      }
      if (fr === s + 16) { f.mf = s + f.move.active; }
      return;
    }
    f.vel.set(0, 0, 0);
    const k = fr - s - 16;
    if (k >= 0 && k % 5 === 0 && f.ultStep < 9) {
      f.ultStep++;
      const a = m.rng() * Math.PI * 2;
      const old = f.pos.clone();
      f.pos.set(opp.pos.x + Math.cos(a) * 1.2, 0, opp.pos.z + Math.sin(a) * 1.2); f.faceOpp(opp, 1); f.trail.pts.length = 0;
      for (let i = 0; i < 6; i++) f.g.fx.trailPuff(old.clone().lerp(f.pos, i / 6).setY(1), f.accent, 0.35, 0.3, 0.2);
      f.ultPose = f.ultStep % 2 ? 'slashR' : 'slashL';
      f.cur.set(f.poses[f.ultStep % 2 ? 'slashR_w' : 'slashL_w']);
      if (f.ultStep < 9) m.ultTick(f, opp, 3.1, f.hitPoint(opp, f.move));
      else {
        opp.setState('idle'); f.ultCaught = null; f.invuln = 0;
        m.resolveHit(f, opp, { damage: 8, knock: 'down', lift: 7, push: 7, hitstun: 40, power: 4, unblockable: true, ult: true }, f.hitPoint(opp, f.move));
        f.ultPose = 'spinSlash'; f.mf = s + f.move.active;
      }
    }
  },
  sunBeam(f, fr, opp, m) {
    const s = f.move.startup;
    const hand = f.pos.clone().addScaledVector(f.fwd, 0.6).setY(1.3 * f.def.scale);
    if (fr < s) {
      f.ultPose = 'cast_w';
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * 6.28, r = 1.5 + Math.random();
        f.g.fx.add.emit(hand.x + Math.cos(a) * r, hand.y + (Math.random() - 0.5) * 2, hand.z + Math.sin(a) * r, -Math.cos(a) * r * 3, 0, -Math.sin(a) * r * 3, 0.12, 2, 1.4, 0.4, 1, 0.3, 0, 0);
      }
      if (fr === s - 1) f.beamDir = new THREE.Vector3(opp.pos.x - f.pos.x, 0, opp.pos.z - f.pos.z).normalize();
      return;
    }
    f.ultPose = 'cast';
    const dir = f.beamDir || f.fwd.clone();
    if (fr === s) {
      f.g.fx.beam(hand, dir, f.accent, 18, 0.85); f.g.audio.play('zap'); f.g.audio.play('boom'); f.g.cam.shake(0.3);
      f.g.fx.flash(hand, f.accent, 60, 0.8);
    }
    if (fr > s && fr < s + 46) {
      f.g.cam.shake(0.05);
      if (Math.random() < 0.5) f.g.fx.sparks(hand, f.accent, 3, 5, 0.1);
      if ((fr - s) % 5 === 0) {
        const rel = new THREE.Vector3(opp.pos.x - hand.x, 0, opp.pos.z - hand.z);
        const along = rel.dot(dir); const perp = rel.clone().addScaledVector(dir, -along).length();
        if (along > 0 && along < 18 && perp < 1.0 + opp.radius && opp.pos.y < 2.6) {
          const last = fr >= s + 40;
          m.resolveHit(f, opp, { damage: last ? 7 : 2.7, knock: last ? 'down' : 'light', lift: 6, push: last ? 9 : 2.5, hitstun: last ? 40 : 14, blockstun: 8, guardDmg: 5, power: last ? 4 : 1, ult: true, chip: true, dirVec: dir }, opp.pos.clone().setY(opp.pos.y + 1.1));
        }
      }
    }
  },
  tornado(f, fr, opp, m) {
    const s = f.move.startup;
    f.ultPose = fr < s ? 'ultCharge_w' : 'cast';
    if (fr < s) { f.g.fx.aura(f.pos, f.accent, 2, 3); return; }
    if (fr === s) {
      const start = f.pos.clone().addScaledVector(f.fwd, 1.4).setY(0);
      m.addProjectile(f, { type: 'tornado', damage: 3.4, multi: 8, gap: 7, midKnock: 'launch', midLift: 4.2, knock: 'down', lift: 10, push: 7, hitstun: 40, blockstun: 8, guardDmg: 5, power: 2, ult: true, life: 170 }, start, f.fwd.clone().multiplyScalar(4));
      f.g.audio.play('wind'); f.g.audio.play('boom'); f.g.cam.shake(0.25);
    }
  },
  clones(f, fr, opp, m) {
    const s = f.move.startup;
    f.ultPose = 'ultCharge_w';
    if (fr < s) return;
    if (fr === s) {
      f.hidden = true; f.invuln = 80;
      f.g.audio.play('teleport');
      f.g.fx.sparks(V.copy(f.pos).setY(1), f.accent, 40, 4, 0.12);
      f.cloneHit = opp.invuln <= 0 && opp.state !== 'ko';
      if (f.cloneHit) { opp.setState('held'); opp.move = null; f.ultCaught = opp; }
      const cp = f.g.camera.position, ca = Math.atan2(cp.z - opp.pos.z, cp.x - opp.pos.x);
      f.clones.forEach((c, i) => {
        const a = ca + Math.PI + (i - 1.5) * 0.75;
        c.start = new THREE.Vector3(opp.pos.x + Math.cos(a) * 3.5, 0, opp.pos.z + Math.sin(a) * 3.5);
        c.root.position.copy(c.start); c.root.visible = true; c.t0 = s + 4 + i * 10;
        c.pose.set(f.poses.thrust_w);
      });
    }
    const T = fr;
    f.clones.forEach((c, i) => {
      if (!c.root.visible) return;
      const k = THREE.MathUtils.clamp((T - c.t0) / 8, 0, 1);
      const tp = new THREE.Vector3().lerpVectors(c.start, opp.pos, k * 0.78);
      c.root.position.copy(tp); c.root.rotation.y = angTo(tp, opp.pos);
      const pose = k < 1 ? f.poses.thrust_w : f.poses.thrust;
      blend(c.pose, pose, 0.35);
      c.joints.forEach((j, n) => j.rotation.set(c.pose[n * 3], c.pose[n * 3 + 1], c.pose[n * 3 + 2]));
      if (T === c.t0 + 8) {
        if (f.cloneHit) m.ultTick(f, opp, 4.6, opp.pos.clone().setY(1.1));
        else f.g.audio.play('swish');
        f.g.fx.trailPuff(V.copy(tp).setY(1), f.accent, 0.6, 0.4, 0.3);
      }
      if (T > c.t0 + 16) { c.root.visible = false; f.g.fx.sparks(V.copy(tp).setY(1), f.accent, 14, 2.5, 0.1); }
    });
    if (fr === s + 58) {
      f.hidden = false; f.invuln = 0;
      const back = new THREE.Vector3(Math.sin(opp.yaw), 0, Math.cos(opp.yaw));
      f.pos.copy(opp.pos).addScaledVector(back, -1.0); f.pos.y = 0; f.clampArena(m); f.faceOpp(opp, 1);
      f.g.fx.sparks(V.copy(f.pos).setY(1), f.accent, 30, 4, 0.12);
      f.ultPose = 'thrust'; f.cur.set(f.poses.thrust_w);
      if (f.cloneHit && opp.state === 'held') {
        opp.setState('idle'); f.ultCaught = null;
        m.resolveHit(f, opp, { damage: 9, knock: 'down', lift: 6, push: 6, hitstun: 40, power: 4, unblockable: true, ult: true }, opp.pos.clone().setY(1.1));
      }
      f.mf = s + f.move.active;
    }
  },
};

// ---------------------------------------------------------------- match
export class Match {
  constructor(game, cfg) {
    this.g = game; this.cfg = cfg;
    this.rng = makeRng(cfg.seed ?? (Math.random() * 2 ** 31) | 0);
    this.radius = 8.5;
    // Mirror match: never two identical warriors. The second one wears other colours,
    // and both get a floor ring: blue for you (player 1 in local versus), red for the opponent.
    const mirror = cfg.p1.def.id === cfg.p2.def.id;
    let skin2 = cfg.p2.skin || 0;
    if (mirror && skin2 === (cfg.p1.skin || 0) && !cfg.p2.opts?.boss) skin2 = (skin2 + 1) % cfg.p2.def.skins.length;
    this.fighters = [
      new Fighter(game, cfg.p1.def, 0, cfg.p1.skin, cfg.p1.opts),
      new Fighter(game, cfg.p2.def, 1, skin2, cfg.p2.opts),
    ];
    { // Blue ring for you / P1, red for the rival / P2 (matches the HUD nameplates).
      const me = cfg.online ? (game.net?.localIdx ?? 0) : 0;
      this.fighters.forEach((f) => f.addMarker(f.idx === me ? 0x3ab0ff : 0xff3b3b));
    }
    this.ctrl = [cfg.p1.ctrl, cfg.p2.ctrl];
    this.projectiles = [];
    this.round = 0; this.roundsToWin = cfg.rounds || 2; this.roundTime = cfg.time || 60;
    this.infinite = !!cfg.infinite; this.noKO = !!cfg.noKO; this.noTimer = !!cfg.noTimer;
    this.frame = 0; this.freeze = 0; this.result = null;
    this.startRound();
  }
  dispose() {
    this.fighters.forEach((f) => f.dispose());
    this.projectiles.forEach((p) => p.kill(false));
    this.projectiles.length = 0;
  }
  opponentOf(f) { return this.fighters[1 - f.idx]; }
  startRound() {
    this.round++;
    const [a, b] = this.fighters;
    a.reset(-2.4); b.reset(2.4);
    this.projectiles.forEach((p) => p.kill(false)); this.projectiles.length = 0;
    this.timer = this.roundTime * 60; this.state = 'intro'; this.stateT = 0; this.freeze = 0;
    this.g.fx.clear();
    this.g.onRoundStart(this);
  }
  addProjectile(owner, spec, pos, vel) { this.projectiles.push(new Projectile(this, owner, spec, pos, vel)); }

  superFlash(f, id) {
    this.freeze = 48; this.freezeOwner = f;
    this.g.onSuper(f);
    this.g.audio.play('super');
  }
  slowmo(scale, sec) { this.g.slowmo(scale, sec); }

  step() {
    this.frame++;
    if (this.freeze > 0) {
      this.freeze--;
      const f = this.freezeOwner; f.ultPose = f.poses[f.moves.ULT.pose + '_w'] ? f.moves.ULT.pose + '_w' : 'ultCharge';
      this.g.fx.aura(f.pos, f.accent, 2.2, 2);
      if (this.freeze === 0) this.g.onSuperEnd(f);
      return;
    }
    this.stateT++;
    const [a, b] = this.fighters;
    if (this.state === 'intro') {
      if (this.stateT >= 70 && a.state === 'intro') { a.setState('idle'); b.setState('idle'); }
      if (this.stateT >= 100) { this.state = 'fight'; this.stateT = 0; this.g.onFight(this); }
    }
    // Inputs
    for (let i = 0; i < 2; i++) {
      const f = this.fighters[i], o = this.fighters[1 - i];
      if (this.state === 'fight') this.g.readInput(this.ctrl[i], f, o, this);
      else Object.assign(f.input, blankInput());
    }
    // Alternate update order to keep things fair
    const order = this.frame % 2 ? [a, b] : [b, a];
    for (const f of order) f.step(this.opponentOf(f), this);
    this.separate(a, b);
    for (const p of this.projectiles) p.step();
    this.clashProjectiles();
    this.projectiles = this.projectiles.filter((p) => !p.dead);

    if (this.state === 'fight') {
      if (!this.noTimer && --this.timer <= 0) this.timeUp();
      if (this.noKO) for (const f of this.fighters) if (f.hp < f.maxHp && f.hitCombo === 0 && NEUTRAL.has(f.state)) f.hp = Math.min(f.maxHp, f.hp + 0.6);
    } else if (this.state === 'ko') {
      if (this.stateT === 150) this.endRound();
    } else if (this.state === 'roundEnd') {
      if (this.stateT === 60) {
        if (this.result) { this.state = 'over'; this.g.onMatchEnd(this.result); }
        else this.startRound();
      }
    }
  }
  separate(a, b) {
    if (a.state === 'held' || b.state === 'held' || a.hidden || b.hidden) return;
    if ((a.move && a.move.passThrough && a.state === 'attack') || (b.move && b.move.passThrough && b.state === 'attack')) return;
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz);
    const min = a.radius + b.radius;
    if (d < min && Math.abs(a.pos.y - b.pos.y) < 1.1) {
      const push = (min - d) / 2, nx = d > 0.001 ? dx / d : 1, nz = d > 0.001 ? dz / d : 0;
      a.pos.x -= nx * push; a.pos.z -= nz * push; b.pos.x += nx * push; b.pos.z += nz * push;
      a.clampArena(this); b.clampArena(this);
    }
  }
  clashProjectiles() {
    const P = this.projectiles;
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const p = P[i], q = P[j];
      if (p.dead || q.dead || p.owner === q.owner || p.spec.ult || q.spec.ult) continue;
      if (p.pos.distanceTo(q.pos) < p.radius + q.radius) {
        this.g.fx.sparks(p.pos, 0xffffff, 30, 6, 0.12); this.g.fx.burst(p.pos, 0xffffff, 2, 0.25); this.g.audio.play('block');
        p.kill(false); q.kill(false);
      }
    }
  }

  // Core hit resolution: evade / parry / block / armour / hit.
  resolveHit(att, def, hit, point) {
    if (def.state === 'ko' || this.state !== 'fight') return 'miss';
    if (def.invuln > 0 && def.state !== 'held') return 'evade';
    const fx = this.g.fx, au = this.g.audio;
    const dir = hit.dirVec ? new THREE.Vector3(hit.dirVec.x, 0, hit.dirVec.z).normalize() : new THREE.Vector3(def.pos.x - att.pos.x, 0, def.pos.z - att.pos.z).normalize();
    if (!isFinite(dir.x)) dir.set(1, 0, 0);
    const df = new THREE.Vector3(Math.sin(def.yaw), 0, Math.cos(def.yaw));
    const facing = df.dot(dir) < -0.1;
    const canDefend = NEUTRAL.has(def.state);
    if (!hit.unblockable && facing && canDefend && def.onGround) {
      if (def.parryT > 0 && def.parryT <= 8) {
        // PARRY
        def.parryT = 0; def.setState('idle'); def.ult = Math.min(100, def.ult + 10); def.energy = Math.min(100, def.energy + 15);
        def.stats.parries++;
        if (!hit.projectile) { att.move = null; att.armor = false; att.setState('stagger'); att.stunT = 36; att.vel.set(-dir.x * 3, 0, -dir.z * 3); }
        att.hitstop = def.hitstop = 8;
        fx.ring(point, 0xffffff, 1.2, 0.3, false); fx.burst(point, 0xffffff, 2, 0.22); fx.sparks(point, 0xfff0c0, 40, 8, 0.12); fx.flash(point, 0xffffff, 50, 0.25);
        au.play('parry'); this.g.cam.shake(0.15); this.slowmo(0.3, 0.45);
        this.g.popText('PARRY!', def.idx, '#ffe27a');
        this.g.emit('parry', { f: def });
        return 'parry';
      }
      if (def.state === 'block' || def.state === 'blockstun') {
        const chip = (hit.special || hit.ult || hit.chip) ? hit.damage * 0.18 : 0;
        def.hp = Math.max(this.noKO ? 1 : 0, def.hp - chip);
        def.guard -= hit.guardDmg ?? 8;
        att.hitDone = true;
        att.ult = Math.min(100, att.ult + 2); def.ult = Math.min(100, def.ult + 3);
        att.hitstop = hit.projectile ? 0 : 5; def.hitstop = 5;
        fx.sparks(point, 0x9fd8ff, 14, 5, 0.09); fx.burst(point, 0x9fd8ff, 1.1, 0.14);
        if (def.guard <= 0) {
          def.guard = 55; def.setState('stagger'); def.stunT = 50;
          fx.ring(point, 0xff6040, 1.3, 0.35, false); au.play('guardBreak'); this.g.cam.shake(0.2);
          this.g.popText('GUARD BREAK', def.idx, '#ff7a50');
        } else {
          def.setState('blockstun'); def.stunT = hit.blockstun ?? 10;
          def.vel.set(dir.x * (hit.push || 1.5) * 0.7, 0, dir.z * (hit.push || 1.5) * 0.7);
          au.play('block');
        }
        this.g.emit('block', { f: def });
        if (def.hp <= 0) this.ko(att, def);
        return 'block';
      }
    }
    if (def.armor && !hit.ult) {
      const dmg = hit.damage * 0.6;
      def.hp = Math.max(this.noKO ? 1 : 0, def.hp - dmg); def.flash = 0.6; att.hitDone = true;
      att.hitstop = def.hitstop = 6;
      fx.sparks(point, 0xffc040, 18, 5, 0.1); au.play('hit', 1); au.play('block');
      this.g.popText('ARMOR', def.idx, '#ffc040');
      if (def.hp <= 0) this.ko(att, def);
      return 'armor';
    }
    // HIT
    const counter = def.state === 'attack' && def.move && def.mf < def.move.startup;
    const scale = Math.max(0.3, 1 - def.hitCombo * 0.07);
    const dmg = hit.damage * scale * (counter ? 1.25 : 1);
    this.applyDamage(att, def, dmg, point, hit.power || 1, counter);
    if (def.move) { def.move = null; def.armor = false; def.hidden = false; }
    if (def.ultCaught) { def.ultCaught.setState('idle'); def.ultCaught = null; }
    if (def.clones) def.clones.forEach((c) => (c.root.visible = false));
    const airborne = def.pos.y > 0.05 || def.state === 'juggle';
    const k = hit.knock;
    if (k === 'launch' || k === 'down' || airborne || (counter && (hit.power || 1) >= 2)) {
      def.setState('juggle'); def.juggle++;
      let lift = k === 'launch' ? hit.lift : k === 'down' ? (hit.lift || 3) : airborne ? Math.max(0, 5 - def.juggle * 0.7) : 4;
      if (def.juggle > 7) lift = Math.min(lift, 1);
      def.vel.y = Math.max(def.vel.y * 0.3, lift);
      const pk = k === 'down' ? 1.1 : k === 'launch' ? 0.25 : 0.5;
      def.vel.x = dir.x * (hit.push || 2) * pk; def.vel.z = dir.z * (hit.push || 2) * pk;
      def.pos.y = Math.max(def.pos.y, 0.02);
    } else {
      def.setState('hitstun'); def.stunT = hit.hitstun || 16;
      def.vel.set(dir.x * (hit.push || 1.5), 0, dir.z * (hit.push || 1.5));
      def.react = this.rng() < 0.5 ? 'hitH' : 'hitB';
    }
    def.faceOpp(att, 1);
    att.hitDone = true;
    if (counter) this.g.popText('COUNTER', att.idx, '#ff5a3a');
    if (hit.ult) att.stats.ultLanded++;
    this.g.emit('hit', { att, def, hit, counter, combo: def.hitCombo, launch: k === 'launch' });
    if (def.hp <= 0) this.ko(att, def);
    return 'hit';
  }
  applyDamage(att, def, dmg, point, power, counter) {
    const fx = this.g.fx;
    def.hp = Math.max(this.noKO ? 1 : 0, def.hp - dmg);
    def.stats.damageTaken += dmg;
    def.hitCombo++; def.flash = 1;
    att.comboShow = 90; att.comboCount = def.hitCombo; att.comboDmg = (def.hitCombo === 1 ? 0 : att.comboDmg || 0) + dmg;
    att.stats.maxCombo = Math.max(att.stats.maxCombo, def.hitCombo);
    att.ult = Math.min(100, att.ult + dmg * 1.4); def.ult = Math.min(100, def.ult + dmg * 0.9);
    att.energy = Math.min(100, att.energy + 3);
    const hs = Math.min(13, 3 + power * 2 + (counter ? 3 : 0));
    att.hitstop = Math.max(att.hitstop, hs); def.hitstop = Math.max(def.hitstop, hs);
    // Impact in the attacker's player colour (blue / red), with their warrior's accent sparks.
    const pc = att.pcol ?? att.accent; def.flashC = att.flashC;
    fx.sparks(point, pc, 10 + power * 6, 5 + power * 1.5, 0.08 + power * 0.012);
    fx.sparks(point, att.accent, 4 + power * 3, 4, 0.07);
    fx.sparks(point, 0xffffff, 4 + power * 2, 4, 0.06);
    fx.burst(point, pc, 0.8 + power * 0.32, 0.12 + power * 0.025);
    fx.flash(point, pc, 16 + power * 10, 0.14);
    fx.ring(point, pc, 0.3 + power * 0.22, 0.2, false);
    fx.ring(V.copy(def.pos).setY(0.06), pc, 0.9 + power * 0.35, 0.3); // damage ring on the floor under the defender
    if (power >= 2) {
      // Heavy hits kick up the ground under the defender.
      fx.dust(def.pos, 6 + power * 4, this.g.arena?.dustColor, 1 + power * 0.4);
      fx.sparks(V.copy(def.pos).setY(0.1), 0xffc070, 4 + power * 2, 3, 0.06);
    }
    this.g.cam.shake(0.03 + power * 0.05 + (counter ? 0.08 : 0));
    this.g.audio.play('hit', power + (counter ? 1 : 0));
  }
  // Damage during scripted ultimates (target is held).
  ultTick(att, def, dmg, point) {
    const scale = Math.max(0.45, 1 - def.hitCombo * 0.05);
    this.applyDamage(att, def, dmg * scale, point, 2, false);
    att.hitstop = 0; def.hitstop = 3; def.flash = 0.45;
    if (def.hp <= 0) { def.setState('juggle'); def.vel.set(0, 6, 0); this.ko(att, def); }
  }

  ko(att, def) {
    if (this.noKO) { def.hp = 1; return; }
    if (this.state !== 'fight') return;
    def.setState('ko'); def.move = null; def.hidden = false;
    if (att.ultCaught) att.ultCaught = null;
    const dir = new THREE.Vector3(def.pos.x - att.pos.x, 0, def.pos.z - att.pos.z).normalize();
    def.vel.set(dir.x * 5, 6.5, dir.z * 5); def.pos.y = Math.max(def.pos.y, 0.05);
    this.state = 'ko'; this.stateT = 0; this.winner = att;
    att.wins++;
    if (def.hp <= 0 && att.hp >= att.maxHp - 0.01) att.stats.perfect = true;
    this.g.audio.play('ko'); this.g.cam.shake(0.5);
    this.slowmo(0.22, 1.6);
    this.g.onKO(att, def, this);
  }
  timeUp() {
    const [a, b] = this.fighters;
    const pa = a.hp / a.maxHp, pb = b.hp / b.maxHp;
    this.state = 'ko'; this.stateT = 60;
    if (Math.abs(pa - pb) < 0.001) { this.winner = null; this.g.onTimeUp(null, this); return; }
    const w = pa > pb ? a : b; w.wins++; this.winner = w;
    this.opponentOf(w).setState('stagger'); this.opponentOf(w).stunT = 999;
    this.g.onTimeUp(w, this);
  }
  endRound() {
    const w = this.winner;
    this.state = 'roundEnd'; this.stateT = 0;
    if (w && w.wins >= this.roundsToWin) {
      w.setState('victory');
      this.result = { winner: w.idx, fighters: this.fighters, rounds: this.round };
    } else if (this.round >= 9) {
      this.result = { winner: this.fighters[0].wins >= this.fighters[1].wins ? 0 : 1, fighters: this.fighters, rounds: this.round };
    }
    this.g.onRoundEnd(w, this);
  }
}
