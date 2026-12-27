import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ROSTER, byId, ARENAS, DIFFICULTY, STORY, ACHIEVEMENTS } from './data.js';
import { Arena } from './arena.js';
import { FX } from './fx.js';
import { AudioEngine } from './audio.js';
import { ControlsUI } from './controls_ui.js';
import { keyText } from './keys.js';
import { Input } from './input.js';
import { AI, dummyInput } from './ai.js';
import { Match, Fighter, VICTORY_NAMES } from './combat.js';
import { RIM } from './model.js';
import { Net, unpackInput, EMOJI } from './net.js';
import { BattleRoyale } from './br_ui.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
// Final colour grade in display space: filmic S-curve, saturation, teal shadows / warm
// highlights, soft vignette and fine film grain.
const GRADE = {
  uniforms: {
    tDiffuse: { value: null }, uT: { value: 0 }, contrast: { value: 1.1 }, sat: { value: 1.06 },
    shadowTint: { value: new THREE.Color(0x1c2a3a) }, highTint: { value: new THREE.Color(0xffe2b8) }, tintAmt: { value: 0.12 }, vignette: { value: 0.32 }, lift: { value: 0.04 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uT, contrast, sat, tintAmt, vignette, lift; uniform vec3 shadowTint, highTint; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126,0.7152,0.0722));
      c = mix(vec3(l), c, sat);
      c = clamp((c - 0.5) * contrast + 0.5, 0.0, 1.0);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.25);
      float lum = dot(c, vec3(0.2126,0.7152,0.0722));
      c += (shadowTint - 0.5*lum) * tintAmt * (1.0 - smoothstep(0.0, 0.5, lum)) * 0.6;
      c = mix(c, c * highTint * 1.08, tintAmt * smoothstep(0.45, 1.0, lum));
      c = lift + c * (1.0 - lift); // lift the blacks so characters never sink into shadow
      vec2 d = vUv - 0.5; d.x *= 1.25;
      c *= 1.0 - vignette * smoothstep(0.25, 0.85, length(d));
      c += (h(vUv * 917.0 + fract(uT) * 31.0) - 0.5) * 0.018;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

// ---- full screen (mobile browsers)
const docEl = document.documentElement;
// Inside the Gamoria site (an iframe) the site owns full screen: it can
// also do it on iPhone, where the Fullscreen API is missing. The site tells
// us whether it is full screen with a { gamoria: 'fs', on } message.
const inGamoria = window.parent !== window && new URLSearchParams(location.search).has('embed');
let siteFs = false;
const fsElement = () => (inGamoria ? (siteFs ? docEl : null) : document.fullscreenElement || document.webkitFullscreenElement || null);
const fsApi = inGamoria ? () => {} : docEl.requestFullscreen || docEl.webkitRequestFullscreen || null;
// Installed web app or the Android app: already full screen. (Browser full screen also reports display-mode: fullscreen.)
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (matchMedia('(display-mode: fullscreen)').matches && !fsElement()) || navigator.standalone === true || !!window.YoddhaNet;
const isIOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function enterFullscreen() {
  if (inGamoria) { if (!siteFs) window.parent.postMessage({ gamoria: 'fullscreen', on: true }, location.origin); return; }
  if (!fsApi || fsElement() || isStandalone()) return;
  try {
    const r = fsApi.call(docEl, { navigationUI: 'hide' });
    const lock = () => screen.orientation?.lock?.('landscape').catch(() => {});
    if (r && r.then) r.then(lock, () => {}); else setTimeout(lock, 300);
  } catch (e) {}
}
function exitFullscreen() { if (inGamoria) { window.parent.postMessage({ gamoria: 'fullscreen', on: false }, location.origin); return; } try { (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {}); } catch (e) {} }

// ------------------------------------------------------------------ save data
const SAVE_KEY = 'yoddha.save.v1';
const DEFAULT_SAVE = () => ({ xp: 0, mastery: {}, ach: {}, story: { done: false, best: 0 }, stats: { wins: 0, matches: 0, parries: 0 }, settings: { music: 0.6, sfx: 0.85, quality: 'auto', shake: true, touch: 'auto', opacity: 0.85, size: 1, time: 60, rounds: 2, adaptive: true, brDay: true, fps: 'auto' } });
function loadSave() {
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s) { const d = DEFAULT_SAVE(); return { ...d, ...s, settings: { ...d.settings, ...s.settings }, stats: { ...d.stats, ...s.stats }, story: { ...d.story, ...s.story } }; } } catch (e) {}
  return DEFAULT_SAVE();
}
function levelInfo(xp) { let l = 1, need = 200; while (xp >= need) { xp -= need; l++; need = 200 + l * 100; } return { level: l, cur: xp, need }; }
const MASTERY = [0, 300, 800, 1600, 3000];
function masteryLevel(xp = 0) { let m = 0; for (let i = 0; i < MASTERY.length; i++) if (xp >= MASTERY[i]) m = i; return m; }

// ------------------------------------------------------------------ camera
class CamCtl {
  constructor(cam, game) { this.cam = cam; this.g = game; this.mode = 'menu'; this.pos = new THREE.Vector3(0, 2.4, 9); this.look = new THREE.Vector3(0, 1.1, 0); this.side = 1; this.shakeA = 0; this.t = 0; this.fwd = new THREE.Vector3(0, 0, -1); this.right = new THREE.Vector3(1, 0, 0); }
  shake(a) { if (this.g.save.settings.shake) this.shakeA = Math.min(1.2, this.shakeA + a); }
  set(mode, target) { this.mode = mode; this.target = target; this.t = 0; }
  update(dt) {
    this.t += dt;
    const tp = new THREE.Vector3(), tl = new THREE.Vector3(); let k = 1 - Math.exp(-5 * dt);
    const m = this.g.match;
    if ((this.mode === 'fight' || this.mode === 'intro') && m) {
      const [a, b] = m.fighters;
      const mid = new THREE.Vector3().addVectors(a.pos, b.pos).multiplyScalar(0.5);
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz) || 0.01;
      let n = new THREE.Vector3(-dz / d, 0, dx / d);
      const cur = new THREE.Vector3(this.pos.x - mid.x, 0, this.pos.z - mid.z);
      if (n.dot(cur) < 0) n.negate();
      const maxY = Math.max(a.pos.y, b.pos.y);
      const dist = THREE.MathUtils.clamp(2.7 + d * 0.74, 3.9, 11.5);
      if (this.mode === 'intro') {
        const ang = Math.max(0, 1 - this.t / 1.7) * 1.4;
        n.applyAxisAngle(new THREE.Vector3(0, 1, 0), ang * this.side);
        tp.copy(mid).addScaledVector(n, dist + 3 * ang).setY(1.2 + ang * 1.5);
        k = 1 - Math.exp(-3 * dt);
      } else tp.copy(mid).addScaledVector(n, dist).setY(1.55 + d * 0.07 + maxY * 0.45);
      tl.copy(mid).setY(1.05 + maxY * 0.55);
      // Keep the camera inside the arena-ish area and out of walls
      const r = Math.hypot(tp.x, tp.z); if (r > 17) { tp.x *= 17 / r; tp.z *= 17 / r; }
    } else if (this.mode === 'super' && this.target) {
      const f = this.target, fw = new THREE.Vector3(Math.sin(f.yaw), 0, Math.cos(f.yaw));
      const sd = new THREE.Vector3(fw.z, 0, -fw.x);
      tp.copy(f.pos).addScaledVector(fw, 1.9).addScaledVector(sd, 2.5 * this.side).setY(1.2 * (f.def.scale || 1) + 0.25);
      tl.copy(f.pos).setY(1.25 * (f.def.scale || 1));
      k = 1 - Math.exp(-9 * dt);
    } else if (this.mode === 'ko' && this.target) {
      const f = this.target; const a = this.t * 0.35 + (this.baseAng ??= Math.atan2(this.pos.z - f.pos.z, this.pos.x - f.pos.x));
      tp.set(f.pos.x + Math.cos(a) * 4.6, 1.5, f.pos.z + Math.sin(a) * 4.6); tl.copy(f.pos).setY(0.8);
      k = 1 - Math.exp(-2.5 * dt);
    } else if (this.mode === 'victory' && this.target) {
      const f = this.target, fw = new THREE.Vector3(Math.sin(f.yaw), 0, Math.cos(f.yaw)), sd = new THREE.Vector3(fw.z, 0, -fw.x);
      tp.copy(f.pos).addScaledVector(fw, 3.1).addScaledVector(sd, 0.8).setY(1.5); tl.copy(f.pos).setY(1.25 * (f.def.scale || 1));
      k = 1 - Math.exp(-2 * dt);
    } else if (this.mode === 'select') {
      tp.set(-1.15, 1.35, 3.9); tl.set(-0.85, 1.05, 0);
      if (innerWidth / innerHeight < 1.2) { tp.set(0, 1.5, 5.2); tl.set(0, 1.1, 0); }
      k = 1 - Math.exp(-4 * dt);
    } else {
      const a = this.t * 0.08;
      tp.set(Math.sin(a) * 7.8, 2.1 + Math.sin(this.t * 0.2) * 0.3, Math.cos(a) * 7.8); tl.set(0, 1.2, 0);
      k = 1 - Math.exp(-1.5 * dt);
    }
    if (this.mode !== 'ko') this.baseAng = undefined;
    this.pos.lerp(tp, k); this.look.lerp(tl, Math.min(1, k * 1.4));
    this.cam.position.copy(this.pos);
    if (this.shakeA > 0.001) {
      const s = this.shakeA * 0.22;
      this.cam.position.x += (Math.random() - 0.5) * s; this.cam.position.y += (Math.random() - 0.5) * s; this.cam.position.z += (Math.random() - 0.5) * s;
      this.shakeA *= Math.exp(-dt * 9);
    }
    this.cam.lookAt(this.look);
    const fw = new THREE.Vector3().subVectors(this.look, this.pos); fw.y = 0; fw.normalize();
    this.fwd.copy(fw); this.right.set(-fw.z, 0, fw.x);
  }
}

// ------------------------------------------------------------------ game
class Game {
  constructor() {
    this.save = loadSave();
    this.input = new Input(); this.audio = new AudioEngine();
    this.timeScale = 1; this.slowT = 0; this.paused = false; this.acc = 0;
    this.listeners = new Set();
    this.initRenderer();
    this.fx = new FX(this.scene);
    this.cam = new CamCtl(this.camera, this);
    this.applySettings();
    this.net = new Net(this);
    this.bindUI();
    this.bindOnline();
    this.last = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }

  quality() {
    let q = this.save.settings.quality;
    if (q === 'auto') q = isTouch || Math.min(screen.width, screen.height) < 700 ? 'medium' : 'high';
    const P = {
      low: { pr: 1, shadows: 0, bloom: false, grade: false, detail: 0 },
      medium: { pr: Math.min(devicePixelRatio, 1.5), shadows: 1024, bloom: true, grade: true, detail: 1 },
      high: { pr: Math.min(devicePixelRatio, 2), shadows: 2048, bloom: true, grade: true, detail: 2 },
      ultra: { pr: Math.min(devicePixelRatio, 2.5), shadows: 4096, bloom: true, grade: true, detail: 2, ultra: true },
    }[q] || { pr: 1, shadows: 0, bloom: false, grade: false, detail: 0 };
    // Phones and tablets, at any preset: cheaper shadow filtering, shadows redrawn every other
    // frame and a resolution that eases down sooner (see adaptRes), to keep them cool.
    if (isTouch) P.mobile = true;
    return P;
  }
  // Adaptive resolution: if frames run slow for a few seconds the render scale steps down (never
  // below 60% of the preset), and climbs back when there is headroom. Settings stay as chosen.
  adaptRes(dt) {
    if (this.save.settings.adaptive === false || !this.q) return;
    const A = (this.adapt ||= { acc: 0, n: 0, k: 1 }); A.acc += dt; A.n++;
    if (A.acc < 2.5) return;
    const ms = (A.acc / A.n) * 1000; A.acc = 0; A.n = 0;
    let k = A.k;
    if (this.q.mobile) {
      // Phones: hold the frame rate cap. A phone that can't keep up is working flat out (and
      // heating), so ease the render scale down sooner, to 70% at most, and back up with headroom.
      const target = 1000 / (this.fpsCap() || 60);
      if (ms > target * 1.3 && k > 0.7) k = Math.max(0.7, k - 0.1);
      else if (ms < target * 1.12 && k < 1) k = Math.min(1, k + 0.1);
    }
    // desktop: only when it is really struggling (under ~24 fps), and never softer than 80%: a
    // blurry picture is worse than a few dropped frames
    else if (ms > 42 && k > 0.8) k = Math.max(0.8, k - 0.1);
    else if (ms < 22 && k < 1) k = Math.min(1, k + 0.1);
    if (k === A.k) return;
    A.k = k; const pr = Math.max(this.q.mobile ? 0.75 : 1, this.q.pr * k);
    this.renderer.setPixelRatio(pr); this.composer.setPixelRatio(pr); this.composer.setSize(innerWidth, innerHeight);
  }
  initRenderer() {
    const canvas = $('#gl');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.3, 420);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.roomEnv = pm.fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environment = this.roomEnv;
    this.scene.environmentIntensity = 0.35;
    this.setupComposer();
    addEventListener('resize', () => this.resize());
  }
  setupComposer() {
    const q = this.quality(); this.q = q;
    this.renderer.setPixelRatio(q.pr);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.renderer.shadowMap.enabled = q.shadows > 0;
    // phones: plain PCF filtering, and the shadow map is redrawn every other frame (see loop)
    this.renderer.shadowMap.type = q.mobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap; this.renderer.shadowMap.needsUpdate = true;
    this.renderer.shadowMap.autoUpdate = !q.mobile;
    if (this.composer) this.composer.dispose?.();
    const rt = new THREE.WebGLRenderTarget(innerWidth * q.pr, innerHeight * q.pr, { type: THREE.HalfFloatType, samples: q.pr < 1.5 ? 4 : 2 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(q.pr); this.composer.setSize(innerWidth, innerHeight);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    if (q.bloom) { this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.6, 0.5, 0.85); this.composer.addPass(this.bloom); } else this.bloom = null;
    this.composer.addPass(new OutputPass());
    if (q.grade) { this.grade = new ShaderPass(GRADE); this.composer.addPass(this.grade); this.applyGrade(); } else this.grade = null;
  }
  // Per-arena colour grade (see GRADE): contrast curve, split toning, vignette, grain.
  applyGrade() {
    const stage = this.arena || this.brStage, g = stage?.grade || {};
    this.renderer.toneMappingExposure = g.exposure ?? 1.15;
    const rim = stage?.rim || {}; RIM.rimColor.value.set(rim.color ?? 0xbfd4ff); RIM.rimStrength.value = rim.strength ?? 0.2;
    if (!this.grade) return;
    const u = this.grade.uniforms;
    u.contrast.value = g.contrast ?? 1.1; u.sat.value = g.sat ?? 1.06;
    u.shadowTint.value.set(g.shadow ?? 0x1c2a3a); u.highTint.value.set(g.high ?? 0xffe2b8);
    u.tintAmt.value = g.tint ?? 0.12; u.vignette.value = g.vignette ?? 0.24; u.lift.value = g.lift ?? 0.04;
  }
  resize() {
    const k = innerWidth + 'x' + innerHeight;
    if (k === this.lastSize) return this.checkRotate();
    this.lastSize = k;
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight, false); this.composer.setSize(innerWidth, innerHeight);
    this.checkRotate();
  }
  checkRotate() {
    const portrait = isTouch && innerHeight > innerWidth * 1.1;
    $('#rotate').classList.toggle('show', portrait && !this.rotOk);
  }

  // ---------------------------------------------------------------- events
  emit(type, data) { for (const l of this.listeners) l(type, data); this.trackAch(type, data); }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  slowmo(scale, sec) { this.timeScale = scale; this.slowT = sec; }
  // Emoji bubble that floats above a fighter's head for a few seconds.
  showEmoji(idx, ch, who) {
    const f = this.match?.fighters[idx]; if (!f) return;
    (this.emos ||= []).filter((x) => x.idx === idx).forEach((x) => (x.t = 9));
    const el = document.createElement('div'); el.className = 'emo'; el.innerHTML = `${ch}<b></b>`; el.querySelector('b').textContent = who;
    document.body.appendChild(el);
    this.emos.push({ el, idx, t: 0 });
    this.audio.play('ui');
    this.updateEmojis(0);
  }
  updateEmojis(dt) {
    if (!this.emos?.length) return;
    this.emos = this.emos.filter((x) => {
      x.t += dt;
      const f = this.match?.fighters[x.idx];
      if (!f || x.t > 2.6) { x.el.remove(); return false; }
      const v = f.pos.clone().setY(f.pos.y + 2.5 * (f.def.scale || 1) + x.t * 0.12).project(this.camera);
      x.el.style.left = ((v.x + 1) / 2 * innerWidth) + 'px'; x.el.style.top = Math.max(150, (1 - v.y) / 2 * innerHeight) + 'px';
      x.el.style.opacity = x.t > 2.1 ? String(Math.max(0, (2.6 - x.t) / 0.5)) : '';
      return true;
    });
  }
  bindEmoji() {
    const bar = $('#emoBar');
    bar.innerHTML = EMOJI.map((e, i) => `<button data-i="${i}">${e}</button>`).join('');
    bar.querySelectorAll('button').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); if (this.net.sendEmoji(+b.dataset.i)) bar.hidden = true; }));
    document.querySelectorAll('.emoToggle').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); this.audio.play('ui'); bar.hidden = !bar.hidden; }));
    document.addEventListener('pointerdown', (e) => { if (!bar.hidden && !bar.contains(e.target) && !e.target.closest('.emoToggle')) bar.hidden = true; });
  }
  popText(text, idx, color) {
    const f = this.match?.fighters[idx]; if (!f) return;
    const v = f.pos.clone().setY(f.pos.y + 2.2 * (f.def.scale || 1)).project(this.camera);
    const el = document.createElement('div'); el.className = 'pop'; el.textContent = text; el.style.color = color;
    el.style.left = ((v.x + 1) / 2 * innerWidth) + 'px'; el.style.top = ((1 - v.y) / 2 * innerHeight) + 'px';
    document.body.appendChild(el); setTimeout(() => el.remove(), 900);
  }
  banner(html, ms = 1300) {
    const b = $('#banner'); b.className = ''; b.innerHTML = html; void b.offsetWidth; b.className = 'go1';
    clearTimeout(this.bT); this.bT = setTimeout(() => { b.className = ''; }, ms);
  }
  toast(text) {
    const t = $('#toast'); t.textContent = text; t.classList.remove('on'); void t.offsetWidth; t.classList.add('on');
    clearTimeout(this.tT); this.tT = setTimeout(() => t.classList.remove('on'), 2600);
  }
  screenFlash(op = 0.6) {
    if (!this.save.settings.shake) return;
    const f = $('#flash'); f.style.transition = 'none'; f.style.opacity = op; void f.offsetWidth; f.style.transition = 'opacity .35s'; f.style.opacity = 0;
  }

  // ---------------------------------------------------------------- screens
  show(id) {
    $$('.screen').forEach((s) => { if (!s.classList.contains('overlay') && s.id !== 'rotate') s.classList.remove('show'); });
    if (id) $('#' + id).classList.add('show');
    this.screen = id;
  }
  overlay(id, on = true) { $('#' + id).classList.toggle('show', on); }

  bindUI() {
    $('#tapStart').onclick = () => { if (isTouch) { this.wantFs = true; enterFullscreen(); } this.audio.init(); this.audio.setVolumes(this.save.settings.music, this.save.settings.sfx); this.audio.play('uiBig'); this.toMenu(); };
    $$('#menuNav .mbtn').forEach((b) => (b.onclick = () => { this.audio.play('ui'); this.menuGo(b.dataset.go); }));
    this.bindFullscreen();
    $$('[data-back]').forEach((b) => (b.onclick = () => { this.audio.play('ui'); this.toMenu(); }));
    $$('[data-close]').forEach((b) => (b.onclick = () => { this.audio.play('ui'); b.closest('.screen').classList.remove('show'); if (b.closest('#settings')) this.applySettings(true); }));
    this.bindEmoji();
    $('#pausebtn').onclick = () => this.togglePause(true);
    $('#resume').onclick = () => this.togglePause(false);
    $('#pMoves').onclick = () => this.showMoves(this.match?.fighters[0].def);
    $('#pSettings').onclick = () => this.openSettings();
    $('#pRestart').onclick = () => { this.togglePause(false); this.startMatch(this.lastCfg); };
    $('#pQuit').onclick = () => { const online = this.match?.cfg.online; this.togglePause(false); this.endMatchCleanup(); if (online) { this.net.leave(true); this.net.open(); } else this.toMenu(); };
    $('#tutSkip').onclick = () => this.tutorialAdvance(true);
    $('#pracReset').onclick = () => { if (this.match) { this.match.fighters[0].reset(-2.4); this.match.fighters[1].reset(2.4); this.match.fighters.forEach((f) => f.setState('idle')); } };
    $('#pracMoves').onclick = () => this.showMoves(this.match?.fighters[0].def);
    $('#pracInf').onchange = (e) => { if (this.match) this.match.infinite = e.target.checked; };
    $('#pracMode').onchange = (e) => { if (this.match) this.match.ctrl[1] = this.practiceCtrl(e.target.value); };
    $('#rotOk').onclick = () => { this.rotOk = true; this.checkRotate(); };
    addEventListener('keydown', (e) => {
      if ((e.code === 'Escape' || e.code === 'KeyP') && this.match && this.match.state !== 'over') this.togglePause(!this.paused);
    });
    this.input.bindTouch($('#touch'), $('#stick'), $('#knob'));
    // Settings fields
    const S = this.save.settings;
    const bind = (id, key, num) => { const el = $(id); const v = S[key]; if (el.type === 'checkbox') el.checked = !!v; else el.value = v; el.oninput = el.onchange = () => { S[key] = el.type === 'checkbox' ? el.checked : num ? +el.value : el.value; this.persist(); this.applySettings(key === 'quality'); }; };
    bind('#sMusic', 'music', 1); bind('#sSfx', 'sfx', 1); bind('#sQuality', 'quality'); bind('#sShake', 'shake'); bind('#sTouch', 'touch'); bind('#sAdaptive', 'adaptive'); bind('#sFps', 'fps'); bind('#sBrDay', 'brDay'); bind('#sAimT', 'aimToggle');
    bind('#sOpacity', 'opacity', 1); bind('#sSize', 'size', 1); bind('#sTime', 'time', 1); bind('#sRounds', 'rounds', 1);
    this.controls = new ControlsUI(this);
    $('#sReset').onclick = () => this.confirm('Reset all progress?', 'Your level, mastery, unlocked colours and achievements will be cleared. Settings are kept.', () => { const s = this.save.settings; this.save = DEFAULT_SAVE(); this.save.settings = s; this.persist(); this.refreshProfile(); });
    this.checkRotate();
  }
  confirm(title, text, yes) {
    $('#cfTitle').textContent = title; $('#cfText').textContent = text; this.overlay('confirm');
    $('#cfNo').onclick = () => this.overlay('confirm', false);
    $('#cfYes').onclick = () => { this.overlay('confirm', false); yes(); };
  }
  persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.save)); } catch (e) {} }
  applySettings(rebuild) {
    const S = this.save.settings;
    this.audio.setVolumes(S.music, S.sfx);
    document.documentElement.style.setProperty('--op', S.opacity);
    document.documentElement.style.setProperty('--bs', S.size); this.controls?.applyLayout();
    if (rebuild) {
      this.setupComposer();
      if (this.arena) { const id = this.arena.id; this.arena.dispose(); this.arena = new Arena(this.scene, id, this.q, this.audio); }
    }
    this.updateTouchVisibility();
  }
  updateTouchVisibility() {
    const t = this.save.settings.touch;
    const want = this.screen === 'hud' && (t === 'on' || (t === 'auto' && isTouch));
    $('#touch').classList.toggle('show', want);
    if (!want && !this.br) this.input.releaseTouch?.();
    this.brc?.touchVis();
  }
  openSettings() { this.overlay('settings'); }

  loadArena(id) {
    if (this.arena && this.arena.id === id) return;
    if (this.arena) this.arena.dispose();
    this.arena = new Arena(this.scene, id, this.q, this.audio);
    this.audio.setAmbience(id);
    this.applyGrade();
    // Image-based lighting from the sunset sky in the Rann, so gold and bronze reflect it; the night arenas
    // keep the neutral studio environment (a moonlit sky is too dark to light the fighters).
    this.scene.environment = this.roomEnv;
    if (this.arena.sky && id === 'rann') {
      const es = new THREE.Scene(); const sky = this.arena.sky.clone(); sky.material = this.arena.sky.material; sky.position.set(0, 0, 0); es.add(sky);
      es.add(new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: this.arena.groundTint ?? 0x3a2418 })));
      this.pmrem ||= new THREE.PMREMGenerator(this.renderer);
      const rt = this.pmrem.fromScene(es, 0.02);
      this.envRT?.dispose(); this.envRT = rt; this.scene.environment = rt.texture;
    }
    this.scene.environmentIntensity = { rann: 0.5, temple: 0.22, ghats: 0.16 }[id] ?? 0.3;
    this.fx.dustAlpha = id === 'ghats' ? 0.14 : id === 'temple' ? 0.22 : 0.34;
  }

  // ---------------------------------------------------------------- menu scene
  clearDisplay() { (this.display || []).forEach((f) => f.dispose()); this.display = []; }
  menuScene() {
    this.clearDisplay();
    this.loadArena(this.menuArena ||= ['temple', 'rann', 'ghats'][Math.floor(Math.random() * 3)]);
    const pick = [...ROSTER].sort(() => Math.random() - 0.5).slice(0, 2);
    const a = new Fighter(this, pick[0], 0, 0), b = new Fighter(this, pick[1], 1, 0);
    a.pos.set(-1.3, 0, 0); b.pos.set(1.3, 0, 0); a.yaw = Math.PI / 2; b.yaw = -Math.PI / 2;
    a.setState('idle'); b.setState('idle');
    this.display = [a, b]; this.showT = 1.5;
    this.cam.set('menu');
  }
  showcase(dt) {
    // Menu fighters spar for show.
    const D = this.display; if (!D || D.length !== 2) return;
    this.showT -= dt;
    for (const f of D) {
      if (f.state === 'attack') {
        f.mfAcc = (f.mfAcc || 0) + dt * 60;
        while (f.mfAcc >= 1) { f.mfAcc--; f.mf++; }
        const m = f.move;
        if (f.mf === m.startup + 1 && !f.sparked) { f.sparked = true; const o = D[1 - f.idx]; const p = o.pos.clone().lerp(f.pos, 0.4).setY(1.2); this.fx.sparks(p, f.accent, 18, 4, 0.1); this.fx.burst(p, f.accent, 1, 0.15); o.flash = 0.6; }
        if (f.mf > m.startup + m.active + m.recovery) { f.move = null; f.setState('idle'); }
      }
    }
    if (this.showT <= 0) {
      this.showT = 1.2 + Math.random() * 1.6;
      const f = D[Math.random() < 0.5 ? 0 : 1];
      if (f.state !== 'idle') return;
      const opts = ['L1', 'L2', 'L3', 'H', 'LH'].filter((k) => f.moves[k] && !f.moves[k].shoot);
      f.move = f.moves[opts[Math.floor(Math.random() * opts.length)]]; f.mf = 0; f.sparked = false; f.setState('attack'); f.trail.pts.length = 0;
    }
  }

  toMenu() {
    this.endMatchCleanup();
    this.menuScene();
    this.show('menu'); this.refreshProfile();
    this.audio.setMusic('menu');
    this.updateTouchVisibility();
  }
  refreshProfile() {
    const li = levelInfo(this.save.xp);
    $('#pLvl').textContent = li.level; $('#pXp').style.width = (li.cur / li.need * 100) + '%';
  }
  menuGo(go) {
    if (go === 'br') { this.brc ||= new BattleRoyale(this); return this.brc.open(); }
    if (go === 'online') return this.net.open();
    if (go === 'settings') return this.openSettings();
    if (go === 'legends') return this.showLegends();
    if (go === 'tutorial') return this.openSelect({ mode: 'tutorial' });
    this.openSelect({ mode: go });
  }

  // ---------------------------------------------------------------- select screen
  openSelect(opts) {
    this.sel = { mode: opts.mode, step: 0, picks: [], skin: 0, idx: ROSTER.findIndex((f) => f.id === (this.lastPick || 'suryaveer')), opp: -1, arena: Math.floor(Math.random() * ARENAS.length), diff: 1 };
    if (this.sel.idx < 0) this.sel.idx = 0;
    this.clearDisplay();
    this.loadArena(ARENAS[this.sel.arena].id);
    this.cam.set('select');
    this.show('select');
    this.renderSelect();
  }
  selKeys(e) {
    if (this.screen !== 'select') return;
    const s = this.sel;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') s.idx = (s.idx + 2) % ROSTER.length;
    else if (e.code === 'ArrowUp' || e.code === 'KeyW') s.idx = (s.idx + ROSTER.length - 2) % ROSTER.length;
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') s.idx = (s.idx + 1) % ROSTER.length;
    else if (e.code === 'ArrowLeft' || e.code === 'KeyA') s.idx = (s.idx + ROSTER.length - 1) % ROSTER.length;
    else if (e.code === 'Enter' || e.code === 'KeyJ') { this.selConfirm(); return; }
    else if (e.code === 'Escape' || e.code === 'Backspace') { if (s.step > 0) { s.step--; s.picks.pop(); } else this.toMenu(); return this.renderSelect(); }
    else return;
    s.skin = 0; this.audio.play('ui'); this.renderSelect();
  }
  renderSelect() {
    const s = this.sel, def = ROSTER[s.idx];
    const titles = { story: 'Story — choose your hero', quick: 'Quick fight', versus: s.step === 0 ? 'Versus — Player 1' : 'Versus — Player 2', practice: 'Practice', tutorial: 'Training — choose a warrior' };
    $('#selTitle').textContent = titles[s.mode];
    $('#selWho').textContent = s.mode === 'versus' ? (s.step === 0 ? 'Player 1 picks (WASD + J)' : 'Player 2 picks (arrows + Enter or tap)') : '';
    $('#grid').innerHTML = ROSTER.map((f, i) => {
      const ml = masteryLevel(this.save.mastery[f.id]);
      const p1 = s.mode === 'versus' && s.step === 1 && s.picks[0]?.id === f.id;
      return `<button class="card ${i === s.idx ? 'on' : ''} ${p1 ? 'p2' : ''}" data-i="${i}" style="--c1:${hex(f.colors.cloth)}"><b>${esc(f.name)}</b><span>${esc(f.archetype)}</span>${ml ? `<span class="tag">Mastery ${ml}</span>` : ''}</button>`;
    }).join('');
    $$('#grid .card').forEach((c) => (c.onclick = () => { const i = +c.dataset.i; if (i === s.idx) return this.selConfirm(); s.idx = i; s.skin = 0; this.audio.play('ui'); this.renderSelect(); }));
    const st = Object.entries(def.stats).map(([k, v]) => `<div class="stat"><span>${k[0].toUpperCase() + k.slice(1)}</span><div class="pips">${[1, 2, 3, 4, 5].map((n) => `<i class="${n <= v ? 'f' : ''}"></i>`).join('')}</div></div>`).join('');
    const ml = masteryLevel(this.save.mastery[def.id]);
    const skins = def.skins.map((k, i) => { const lock = (k.unlock || 0) > ml; return `<button class="skin ${i === s.skin ? 'on' : ''} ${lock ? 'lock' : ''}" data-k="${i}" ${lock ? 'disabled' : ''}>${esc(k.label)}${lock ? ` · mastery ${k.unlock}` : ''}</button>`; }).join('');
    $('#info').innerHTML = `<h3>${esc(def.name)}</h3><div class="ttl">${esc(def.title)} · ${esc(def.archetype)}</div><p>${esc(def.blurb)}</p>${st}
      <div class="abil"><b>Special — ${esc(def.special.name)}:</b> ${esc(def.special.desc)}</div>
      <div class="abil"><b>Astra — ${esc(def.ultimate.name)}:</b> ${esc(def.ultimate.desc)}</div>
      <div class="abil"><b>Strong:</b> ${esc(def.strengths)} · <b>Weak:</b> ${esc(def.weakness)}</div>
      <div class="skins">${skins}</div>`;
    $$('#info .skin').forEach((b) => (b.onclick = () => { s.skin = +b.dataset.k; this.audio.play('ui'); this.renderSelect(); }));
    // Options row
    const cyc = (id, label, value) => `<div class="cyc"><button data-c="${id}" data-d="-1" aria-label="Previous ${label}">‹</button><span><label>${label}</label>${esc(value)}</span><button data-c="${id}" data-d="1" aria-label="Next ${label}">›</button></div>`;
    let o = '';
    if (s.mode === 'quick' || s.mode === 'practice') o += cyc('opp', 'Opponent', s.opp < 0 ? 'Random' : ROSTER[s.opp].name);
    if (s.mode !== 'story' && s.mode !== 'tutorial') o += cyc('arena', 'Arena', ARENAS[s.arena].name + ' · ' + ARENAS[s.arena].sub);
    if (s.mode === 'quick') o += cyc('diff', 'Difficulty', DIFFICULTY[s.diff].name);
    o += `<button class="btn" id="selMoves">Move list</button><button class="go" id="selGo">${s.mode === 'versus' && s.step === 0 ? 'Next' : 'Fight'}</button>`;
    $('#selOpts').innerHTML = o;
    $$('#selOpts [data-c]').forEach((b) => (b.onclick = () => {
      const d = +b.dataset.d, c = b.dataset.c;
      if (c === 'opp') s.opp = ((s.opp + 1 + d + ROSTER.length + 1) % (ROSTER.length + 1)) - 1;
      if (c === 'arena') { s.arena = (s.arena + d + ARENAS.length) % ARENAS.length; this.loadArena(ARENAS[s.arena].id); }
      if (c === 'diff') s.diff = (s.diff + d + DIFFICULTY.length) % DIFFICULTY.length;
      this.audio.play('ui'); this.renderSelect();
    }));
    $('#selGo').onclick = () => this.selConfirm();
    $('#selMoves').onclick = () => this.showMoves(def);
    // 3D preview
    if (!this.display[0] || this.display[0].def !== def || this.display[0].skin !== s.skin) {
      this.clearDisplay();
      const f = new Fighter(this, def, 0, s.skin); f.skin = s.skin;
      f.pos.set(0, 0, 0); f.yaw = 0.25; f.setState('intro');
      setTimeout(() => { if (f.state === 'intro') f.setState('idle'); }, 900);
      this.display = [f];
      this.fx.ring(new THREE.Vector3(0, 0.05, 0), f.accent, 2, 0.5); this.fx.aura(f.pos, f.accent, 2, 30);
    }
  }
  selConfirm() {
    const s = this.sel, def = ROSTER[s.idx];
    this.audio.play('uiBig');
    s.picks.push({ id: def.id, skin: s.skin });
    if (s.mode === 'versus' && s.step === 0) { s.step = 1; s.idx = (s.idx + 3) % ROSTER.length; s.skin = 0; this.renderSelect(); return; }
    this.lastPick = s.picks[0].id;
    const arena = ARENAS[s.arena].id;
    if (s.mode === 'story') return this.storyBegin(s.picks[0]);
    if (s.mode === 'tutorial') return this.tutorialBegin(s.picks[0]);
    const p1 = s.picks[0];
    const oppId = s.mode === 'versus' ? s.picks[1].id : s.opp < 0 ? ROSTER.filter((f) => f.id !== p1.id)[Math.floor(Math.random() * (ROSTER.length - 1))].id : ROSTER[s.opp].id;
    const oppSkin = s.mode === 'versus' ? s.picks[1].skin : (oppId === p1.id ? 1 : 0);
    const S = this.save.settings;
    if (s.mode === 'practice') {
      return this.startMatch({ mode: 'practice', arena, p1: { def: byId(p1.id), skin: p1.skin, ctrl: { type: 'human', player: 0 } }, p2: { def: byId(oppId), skin: oppSkin, ctrl: this.practiceCtrl('stand') }, noKO: true, noTimer: true, infinite: true, rounds: 99 });
    }
    const vsSkin = s.mode === 'versus' && s.picks[1].id === p1.id && s.picks[1].skin === p1.skin ? (p1.skin + 1) % 3 : oppSkin;
    this.startMatch({
      mode: s.mode, arena, diff: DIFFICULTY[s.diff].id, rounds: S.rounds, time: S.time || 99, noTimer: !S.time,
      p1: { def: byId(p1.id), skin: p1.skin, ctrl: { type: 'human', player: 0 } },
      p2: { def: byId(oppId), skin: vsSkin, ctrl: s.mode === 'versus' ? { type: 'human', player: 1 } : { type: 'ai', ai: new AI(DIFFICULTY[s.diff].id) } },
    });
  }
  practiceCtrl(mode) {
    if (mode === 'cpu') return { type: 'ai', ai: new AI('normal') };
    if (mode === 'cpuhard') return { type: 'ai', ai: new AI('hard') };
    return { type: 'dummy', mode };
  }

  // ---------------------------------------------------------------- match control
  startMatch(cfg) {
    if (!cfg) return;
    this.endMatchCleanup();
    this.clearDisplay();
    this.lastCfg = cfg;
    if (cfg.p2.ctrl.type === 'ai') cfg.p2.ctrl.ai = new AI(cfg.p2.ctrl.ai?.level || cfg.diff || 'normal');
    this.loadArena(cfg.arena);
    this.input.solo = cfg.mode !== 'versus';
    this.match = new Match(this, cfg);
    this.match.radius = this.arena.radius;
    this.show('hud');
    $('#n0').textContent = cfg.p1.def.name; $('#n1').textContent = cfg.p2.opts?.boss ? cfg.p2.def.name + ' Unbound' : cfg.p2.def.name;
    $('#t0').textContent = cfg.mode === 'versus' ? 'P1' : 'YOU'; $('#t1').textContent = cfg.mode === 'versus' ? 'P2' : cfg.p2.ctrl.type === 'ai' ? (window.__gamoriaRival || 'CPU') : 'P2';
    if (cfg.online) {
      const L = this.net.localIdx;
      $('#n0').textContent = cfg[L ? 'p2' : 'p1'].def.name; $('#n1').textContent = cfg[L ? 'p1' : 'p2'].def.name;
      $('#t0').textContent = 'YOU'; $('#t1').textContent = (cfg.names?.[1 - L] || 'RIVAL').toUpperCase();
    }
    $('#prac').classList.toggle('show', cfg.mode === 'practice');
    if (cfg.mode === 'practice') { $('#pracMode').value = 'stand'; $('#pracInf').checked = true; }
    $('#tut').classList.toggle('show', cfg.mode === 'tutorial');
    this.ghost = [1, 1];
    this.audio.setMusic('fight', this.arena?.id);
    $('#emoBtn').hidden = !cfg.online; $('#emoBar').hidden = true;
    this.updateTouchVisibility();
    this.acc = 0;
  }
  endMatchCleanup() {
    if (this.match) { this.match.dispose(); this.match = null; }
    (this.emos || []).forEach((x) => x.el.remove()); this.emos = [];
    $('#emoBtn').hidden = true; $('#emoBar').hidden = true;
    this.fx.clear();
    $('#prac').classList.remove('show'); $('#tut').classList.remove('show');
    $('#super').classList.remove('on');
    this.overlay('results', false); this.overlay('pause', false);
    this.paused = false; this.timeScale = 1; this.slowT = 0;
    if (this.tutOff) { this.tutOff(); this.tutOff = null; }
  }
  togglePause(on) {
    if (!this.match) return;
    if (this.match.cfg.online) { this.paused = false; this.overlay('pause', on); $('#pRestart').hidden = true; return; }
    $('#pRestart').hidden = false;
    this.paused = on; this.overlay('pause', on);
    if (!on) { this.overlay('moves', false); this.overlay('settings', false); }
  }

  readInput(ctrl, f, opp, match) {
    let I = f.input;
    if (ctrl.type === 'human') {
      const s = this.input.read(ctrl.player);
      const R = this.cam.right, F = this.cam.fwd;
      I.mx = R.x * s.x + F.x * s.y; I.mz = R.z * s.x + F.z * s.y;
      for (const k of ['light', 'heavy', 'block', 'dodge', 'jump', 'special', 'ult']) I[k] = s[k];
    } else if (ctrl.type === 'ai') {
      Object.assign(I, ctrl.ai.think(f, opp, match));
    } else if (ctrl.type === 'net') {
      unpackInput(this.net.inputs[ctrl.idx].get(match.frame) || [0, 0, 0], I);
    } else if (ctrl.type === 'script') {
      Object.assign(I, ctrl.get(f, opp, match));
    } else {
      Object.assign(I, dummyInput(ctrl.mode, f, opp, match.frame));
    }
  }

  // Local player's input in world space (for online play, sampled ahead of time).
  sampleLocal() {
    const s = this.input.read(0);
    const R = this.cam.right, F = this.cam.fwd;
    const I = { mx: R.x * s.x + F.x * s.y, mz: R.z * s.x + F.z * s.y };
    for (const k of ['light', 'heavy', 'block', 'dodge', 'jump', 'special', 'ult']) I[k] = s[k];
    return I;
  }
  // Android Back button: returns true when the game handled it.
  androidBack() {
    if ($('#results.show') || $('#confirm.show')) return true;
    if (this.controls?.layer) { this.controls.closeLayout(); return true; }
    if ($('#keys').classList.contains('show')) { this.controls.stop(); this.overlay('keys', false); return true; }
    for (const id of ['moves', 'settings', 'legends']) if ($('#' + id).classList.contains('show')) { this.overlay(id, false); if (id === 'settings') this.applySettings(true); return true; }
    if (this.brc?.back()) return true;
    if (this.match) { this.togglePause(!$('#pause').classList.contains('show')); return true; }
    if (this.screen === 'online') { this.net.leave(true); this.toMenu(); return true; }
    if (this.screen && this.screen !== 'menu' && this.screen !== 'title') { this.toMenu(); return true; }
    return false;
  }
  masteryOf(id) { return masteryLevel(this.save.mastery[id]); }
  get localIdx() { return this.match?.cfg.online ? this.net.localIdx : 0; }

  bindFullscreen() {
    const btns = document.querySelectorAll('.fsToggle');
    const iosHint = isIOS && !fsApi && !isStandalone();
    const update = () => {
      const on = !!fsElement();
      btns.forEach((b) => { b.hidden = isStandalone() || (!fsApi && !iosHint); b.textContent = on ? 'Exit full screen' : 'Full screen'; });
      setTimeout(() => this.resize(), 120);
    };
    btns.forEach((b) => (b.onclick = (e) => {
      e.stopPropagation(); this.audio.play('ui');
      if (iosHint) { this.toast('iPhone: tap Share → Add to Home Screen, then open YODDHA from your home screen for full screen.'); return; }
      if (fsElement()) { this.wantFs = false; exitFullscreen(); } else { this.wantFs = true; enterFullscreen(); }
    }));
    $('#iosFsHint').hidden = !iosHint;
    document.addEventListener('fullscreenchange', update); document.addEventListener('webkitfullscreenchange', update);
    if (inGamoria) addEventListener('message', (e) => {
      if (e.source !== window.parent || e.data?.gamoria !== 'fs') return;
      siteFs = !!e.data.on; if (!siteFs) this.wantFs = false; update();
    });
    // Phones drop out of full screen with a swipe or the back gesture: the next tap brings it back.
    if (isTouch) addEventListener('pointerup', () => { if (this.wantFs && !fsElement()) enterFullscreen(); }, true);
    addEventListener('orientationchange', () => setTimeout(() => this.resize(), 300));
    visualViewport?.addEventListener('resize', () => this.resize());
    update();
  }
  bindOnline() {
    const n = this.net;
    $('#olHost').onclick = () => { this.audio.play('ui'); n.hostGame(); };
    $('#olCreate').onclick = () => { this.audio.play('ui'); n.hostOnline(); };
    $('#olJoinCode').onclick = () => { this.audio.play('ui'); n.joinOnline($('#olCodeIn').value); };
    $('#olCodeIn').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); n.joinOnline(e.target.value); } };
    $('#olCopy').onclick = () => { this.audio.play('ui'); n.copyCode(); };
    $('#olShare').hidden = !navigator.share;
    $('#olShare').onclick = () => { this.audio.play('ui'); n.shareCode(); };
    $('#olJoinIp').onclick = () => { this.audio.play('ui'); n.joinGame($('#olIp').value.trim()); };
    $('#olName').onchange = (e) => n.setName(e.target.value.trim());
    $('#olSkin').onclick = () => { this.audio.play('ui'); n.cycleSkin(); };
    $('#olReady').onclick = () => n.toggleReady();
    $('#olArena').onchange = (e) => n.setArena(e.target.value);
    $('#olLeave').onclick = () => { this.audio.play('ui'); n.leave(true); n.open(); };
    $('#olBack').onclick = () => { this.audio.play('ui'); n.leave(true); this.toMenu(); };
  }

  // Callbacks from the match
  onRoundStart(m) {
    this.cam.side = Math.random() < 0.5 ? 1 : -1; this.cam.set('intro');
    // Each player sees their own warrior on the left.
    if (m.cfg.online) this.cam.pos.set(0, 2.4, this.net.localIdx === 1 ? -9 : 9);
    if (m.cfg.mode === 'practice' || m.cfg.mode === 'tutorial') { m.stateT = 98; return; }
    const last = m.fighters.some((f) => f.wins === m.roundsToWin - 1) && m.fighters.every((f) => f.wins === m.roundsToWin - 1);
    this.banner(last ? 'FINAL<br>ROUND' : `ROUND ${m.round}`, 1400);
  }
  onFight(m) {
    this.cam.set('fight');
    if (m.cfg.mode !== 'practice' && m.cfg.mode !== 'tutorial') { this.banner('युद्ध!<small>FIGHT</small>', 1100); this.audio.play('gong'); }
  }
  onSuper(f) {
    this.cam.side = Math.random() < 0.5 ? 1 : -1; this.cam.set('super', f);
    const s = $('#super'); s.style.setProperty('--sc', hex(f.accent));
    $('#superName').textContent = f.def.ultimate.name; $('#superWho').textContent = f.def.name;
    s.classList.remove('on'); void s.offsetWidth; s.classList.add('on');
    this.screenFlash(0.35);
  }
  onSuperEnd() { $('#super').classList.remove('on'); this.cam.set('fight'); }
  onKO(att, def, m) {
    if (m.cfg.mode === 'practice' || m.cfg.mode === 'tutorial') return;
    $('#super').classList.remove('on');
    this.screenFlash(0.8);
    setTimeout(() => { if (this.match === m) this.cam.set('ko', def); }, 250);
    this.banner('K.O.', 1700);
  }
  onTimeUp(w, m) { this.banner('TIME', 1500); }
  onRoundEnd(w, m) {
    if (w) {
      if (m.result) { w.setState('victory'); this.cam.set('victory', w); this.banner(`<small style="font-size:26px">${esc(w.def.name)}</small>VICTORY${VICTORY_NAMES[w.def.id] ? `<small style="font-size:18px;letter-spacing:.2em">${esc(VICTORY_NAMES[w.def.id])}</small>` : ''}`, 3000); }
      else this.banner(`<small style="font-size:26px">${esc(w.def.name)}</small>wins the round`, 1300);
    } else this.banner('DRAW', 1300);
  }
  onMatchEnd(res) { setTimeout(() => this.showResults(res), 2600); } // leaves time for the winner's signature pose

  // ---------------------------------------------------------------- results & progression
  showResults(res) {
    const m = this.match; if (!m) return;
    const cfg = m.cfg; const L = cfg.online ? this.net.localIdx : 0; const me = m.fighters[L], foe = m.fighters[1 - L];
    const won = res.winner === L;
    const mult = { easy: 0.8, normal: 1, hard: 1.3, legend: 1.6 }[cfg.diff] || 1;
    let xp = 0, lines = [];
    if (cfg.mode !== 'versus') {
      xp = Math.round(((won ? 120 : 40) + me.stats.maxCombo * 4 + me.stats.parries * 10 + (me.stats.perfect ? 50 : 0)) * mult);
      const before = levelInfo(this.save.xp).level, mb = masteryLevel(this.save.mastery[me.def.id]);
      this.save.xp += xp; this.save.mastery[me.def.id] = (this.save.mastery[me.def.id] || 0) + xp;
      const after = levelInfo(this.save.xp).level, ma = masteryLevel(this.save.mastery[me.def.id]);
      if (after > before) lines.push(`Warrior level ${after} reached`);
      if (ma > mb) { lines.push(`${me.def.name} mastery ${ma}`); me.def.skins.forEach((k) => { if (k.unlock && k.unlock > mb && k.unlock <= ma) lines.push(`New colours unlocked: ${me.def.name} — ${k.label}`); }); }
      this.save.stats.matches++; if (won) this.save.stats.wins++;
      if (won) this.unlock('first');
      if (won && cfg.diff === 'legend') this.unlock('legend');
      if (me.stats.perfect && won) this.unlock('perfect');
      this.persist();
    }
    const story = cfg.mode === 'story';
    const title = cfg.mode === 'versus' ? `${esc(res.fighters[res.winner].def.name)} wins` : won ? 'Vijay!' : 'Defeat';
    const sub = cfg.mode === 'versus' ? `Player ${res.winner + 1} takes the match` : won ? 'Victory' : 'Rise again, warrior';
    const li = levelInfo(this.save.xp);
    $('#resPanel').innerHTML = `<h2 class="res-h">${title}</h2><p style="text-align:center;margin:-4px 0 4px" class="note">${sub}</p>
      <div class="res-grid"><div><b>${me.stats.maxCombo}</b><span>Best combo</span></div><div><b>${Math.round(foe.stats.damageTaken)}</b><span>Damage dealt</span></div><div><b>${me.stats.parries}</b><span>Parries</span></div></div>
      ${cfg.mode !== 'versus' ? `<div class="stat"><span>+${xp} XP</span><div class="xpbar" style="width:100%"><i style="width:${li.cur / li.need * 100}%"></i></div></div><p class="note">Level ${li.level} · ${li.cur} / ${li.need} XP</p>` : ''}
      ${lines.map((l) => `<div class="unl">${esc(l)}</div>`).join('')}
      ${cfg.online ? `<p class="note" id="rStatus" style="text-align:center"></p><div class="row"><button class="btn main" id="rNetAgain">Rematch</button><button class="btn" id="rNetRoom">Change fighters</button><button class="btn" id="rNetLeave">Leave</button></div>` : `<div class="row">${story ? (won ? '<button class="btn main" id="rNext">Continue story</button>' : '<button class="btn main" id="rRetry">Try again</button>') : '<button class="btn main" id="rAgain">Rematch</button>'}
      ${!story ? '<button class="btn" id="rChar">Change fighters</button>' : ''}<button class="btn" id="rMenu">Main menu</button></div>`}`;
    this.overlay('results');
    const bind = (id, fn) => { const b = $(id); if (b) b.onclick = () => { this.audio.play('ui'); this.overlay('results', false); fn(); }; };
    bind('#rAgain', () => this.startMatch(this.lastCfg));
    const nb = (id, fn) => { const b = $(id); if (b) b.onclick = () => { this.audio.play('ui'); fn(); }; };
    nb('#rNetAgain', () => this.net.requestRematch());
    nb('#rNetRoom', () => this.net.backToRoom());
    nb('#rNetLeave', () => { this.overlay('results', false); this.endMatchCleanup(); this.net.leave(true); this.net.open(); });
    bind('#rRetry', () => this.storyStage());
    bind('#rNext', () => { this.storyS.stage++; this.storyStage(); });
    bind('#rChar', () => { const mode = cfg.mode; this.endMatchCleanup(); this.openSelect({ mode }); });
    bind('#rMenu', () => this.toMenu());
  }
  unlock(id) {
    if (this.save.ach[id]) return;
    this.save.ach[id] = Date.now(); this.persist();
    const a = ACHIEVEMENTS.find((x) => x.id === id);
    if (a) this.toast(`Achievement unlocked: ${a.name}`);
  }
  trackAch(type, d) {
    if (!this.match || this.match.cfg.mode === 'versus') return;
    if (type === 'hit' && d.att.idx === 0) {
      if (d.combo >= 10) this.unlock('combo10');
      if (d.hit.ult) this.unlock('ult');
    }
    if (type === 'parry' && d.f.idx === 0) { this.save.stats.parries++; if (this.save.stats.parries >= 5) this.unlock('parry5'); this.persist(); }
  }

  // ---------------------------------------------------------------- story
  storyBegin(pick) {
    const hero = byId(pick.id);
    const pool = ROSTER.filter((f) => f.id !== hero.id && f.id !== 'chhayaketu');
    const opps = pool.slice(0, 4);
    this.storyS = { hero, skin: pick.skin, stage: -1, opps };
    this.storyCard(`<h2>${esc(STORY.title)}</h2><div class="k">Playing as ${esc(hero.name)}, ${esc(hero.title)}</div>${STORY.intro.map((p) => `<p>${esc(p)}</p>`).join('')}`, 'Begin', () => { this.storyS.stage = 0; this.storyStage(); });
  }
  storyCard(html, label, next) {
    this.endMatchCleanup();
    if (!this.display.length) this.menuScene();
    this.show('story');
    $('#storyCard').innerHTML = html + `<div class="row"><button class="btn" id="stMenu">Main menu</button><button class="btn main" id="stNext">${esc(label)}</button></div>`;
    $('#stNext').onclick = () => { this.audio.play('uiBig'); next(); };
    $('#stMenu').onclick = () => this.toMenu();
    this.audio.setMusic('menu');
  }
  storyStage() {
    const S = this.storyS, i = S.stage;
    if (i >= STORY.stages.length) {
      this.save.story.done = true; this.persist(); this.unlock('story');
      return this.storyCard(`<h2>Chapter complete</h2>${STORY.outro.map((p) => `<p>${esc(p)}</p>`).join('')}`, 'Main menu', () => this.toMenu());
    }
    const st = STORY.stages[i];
    const boss = st.boss; const opp = boss ? byId('chhayaketu') : S.opps[i];
    const pips = STORY.stages.map((_, k) => `<i class="${k < i ? 'd' : k === i ? 'c' : ''}"></i>`).join('');
    const who = boss ? 'Chhayaketu Unbound' : opp.name;
    this.storyCard(`<div class="stages">${pips}</div><h2>${esc(st.title)}</h2><div class="k">Stage ${i + 1} of ${STORY.stages.length} · ${esc(ARENAS.find((a) => a.id === st.arena).name)} · vs ${esc(who)}</div><p>${esc(st.line)}</p><blockquote>“${esc(boss ? 'I have walked in your shadow all along. Now, you will walk in mine.' : opp.quote)}” — ${esc(who)}</blockquote>`, 'Fight', () => {
      const S2 = this.save.settings;
      this.startMatch({
        mode: 'story', arena: st.arena, diff: st.diff, rounds: 2, time: S2.time || 99, noTimer: !S2.time,
        p1: { def: S.hero, skin: S.skin, ctrl: { type: 'human', player: 0 } },
        p2: { def: opp, skin: boss && S.hero.id === 'chhayaketu' ? 1 : 0, opts: boss ? { boss: true, hpMul: 1.35 } : {}, ctrl: { type: 'ai', ai: new AI(st.diff) } },
      });
    });
  }

  // ---------------------------------------------------------------- tutorial
  tutorialBegin(pick) {
    const hero = byId(pick.id);
    this.startMatch({ mode: 'tutorial', arena: 'temple', noKO: true, noTimer: true, infinite: false, rounds: 99, p1: { def: hero, skin: pick.skin, ctrl: { type: 'human', player: 0 } }, p2: { def: byId(hero.id === 'vajra' ? 'suryaveer' : 'vajra'), skin: 1, ctrl: { type: 'dummy', mode: 'stand' } } });
    const k = isTouch;
    const K = (key, btn) => `<kbd>${k ? btn : esc(keyText(key))}</kbd>`;
    this.tut = {
      i: 0, n: 0, steps: [
        { t: `Move with ${K('A / D', 'the left stick')}. Walk up to the dummy.`, need: 1, check: (m) => Math.hypot(m.fighters[0].pos.x - m.fighters[1].pos.x, m.fighters[0].pos.z - m.fighters[1].pos.z) < 1.8 },
        { t: `Sidestep around them: push ${K('W / S', 'the stick up or down')}. Fights are fully 3D.`, need: 60, frame: (m) => Math.abs(m.fighters[0].input.mx * this.cam.fwd.x + m.fighters[0].input.mz * this.cam.fwd.z) > 0.5 && m.fighters[0].state === 'walk' },
        { t: `Light attack ${K('J', 'Light')} three times quickly for a combo.`, need: 1, ev: (e, d) => e === 'hit' && d.att.idx === 0 && d.combo >= 3 },
        { t: `Finish a combo with Heavy: ${K('J, J, K', 'Light, Light, Heavy')} launches the foe into the air.`, need: 1, ev: (e, d) => e === 'hit' && d.att.idx === 0 && d.launch },
        { t: `Hold ${K('L', 'Block')} to guard. The dummy will now attack — block 3 hits.`, need: 3, dummy: 'attack', ev: (e, d) => e === 'block' && d.f.idx === 0 },
        { t: `Parry: tap ${K('L', 'Block')} just as the strike lands. It staggers the attacker.`, need: 1, dummy: 'attack', ev: (e, d) => e === 'parry' && d.f.idx === 0 },
        { t: `Dodge ${K('Shift', 'Dodge')} through an attack. Hold a direction to choose where you go.`, need: 1, dummy: 'attack', ev: (e, d) => e === 'evade' && d.f.idx === 0 },
        { t: `Jump ${K('Space', 'Jump')} and attack in the air with ${K('J', 'Light')} or ${K('K', 'Heavy')}.`, need: 1, ev: (e, d) => e === 'hit' && d.att.idx === 0 && d.att.move?.air },
        { t: `Your blue bar is Energy. Use your Special ${K('U', 'Special')} and land it.`, need: 1, setup: (m) => { m.fighters[0].energy = 100; }, ev: (e, d) => e === 'hit' && d.att.idx === 0 && d.hit.special },
        { t: `The gold ASTRA bar is full. Unleash your Ultimate with ${K('I', 'Astra')}!`, need: 1, setup: (m) => { m.fighters[0].ult = 100; }, ev: (e, d) => e === 'ult' && d.f.idx === 0 },
      ],
    };
    this.tutOff = this.on((e, d) => { const s = this.tut.steps[this.tut.i]; if (s && s.ev && s.ev(e, d)) this.tutProgress(); });
    this.tutorialShow();
  }
  tutProgress(n = 1) {
    const s = this.tut.steps[this.tut.i]; if (!s) return;
    this.tut.n += n; this.tutorialShow();
    if (this.tut.n >= s.need) { this.audio.play('uiBig'); $('#tut').classList.add('done'); setTimeout(() => this.tutorialAdvance(), 700); this.tut.n = -999; }
  }
  tutorialAdvance(skip) {
    if (!this.tut || !this.match) return;
    this.tut.i++; this.tut.n = 0; $('#tut').classList.remove('done');
    if (this.tut.i >= this.tut.steps.length) {
      this.unlock('tutorial');
      $('#tutStep').textContent = 'Training complete';
      $('#tutText').innerHTML = 'You are ready. Try the Story or a Quick fight. Press pause to leave, or keep practising here.';
      $('#tutProg').style.width = '100%';
      this.match.ctrl[1] = { type: 'ai', ai: new AI('easy') };
      return;
    }
    this.tutorialShow();
  }
  tutorialShow() {
    const T = this.tut, s = T.steps[T.i]; if (!s) return;
    $('#tutStep').textContent = `Step ${T.i + 1} of ${T.steps.length}`;
    $('#tutText').innerHTML = s.t;
    $('#tutProg').style.width = (Math.max(0, T.n) / s.need * 100) + '%';
    if (this.match) {
      this.match.ctrl[1] = { type: 'dummy', mode: s.dummy || 'stand' };
      if (s.setup && !s.done) { s.done = true; s.setup(this.match); }
    }
  }
  tutorialFrame() {
    const T = this.tut; if (!T || !this.match || this.match.cfg.mode !== 'tutorial') return;
    const s = T.steps[T.i]; if (!s || T.n < 0) return;
    if (s.check && s.check(this.match)) this.tutProgress();
    if (s.frame && s.frame(this.match)) this.tutProgress();
    if (s.setup && T.i >= 8) s.setup(this.match);
  }

  // ---------------------------------------------------------------- legends + moves
  showMoves(def) {
    if (!def) return;
    const k = (key, btn) => isTouch ? btn : keyText(key);
    const m = def.moves;
    const lightN = m.L4 ? 4 : 3;
    const rows = [
      ['Light string', `${lightN}-hit combo`, Array(lightN).fill(k('J', 'Light')).join(', ')],
      ['Launcher', 'Knocks the foe into the air for a juggle', `${k('J', 'Light')}, ${k('J', 'Light')}, ${k('K', 'Heavy')}`],
      ['Heavy', m.H.shoot ? 'Quick arrow shot' : m.H.armor ? 'Armoured swing, absorbs hits' : 'Slow, powerful strike', k('K', 'Heavy')],
      ['Air attacks', def.airJumps ? 'Double jump and air dash available' : 'Light or Heavy while airborne', `${k('Space', 'Jump')} then ${k('J / K', 'Light / Heavy')}`],
      [`Special — ${def.special.name}`, def.special.desc + ' Costs one third of the Energy bar.', k('U', 'Special')],
      [`Astra — ${def.ultimate.name}`, def.ultimate.desc + ' Needs a full Astra bar.', k('I', 'Astra')],
      ['Block / Parry', 'Hold to guard. Tap just before a hit to parry and stagger the attacker; parried projectiles are reflected.', k('L', 'Block')],
      ['Dodge', def.blink ? 'Shadow blink: vanish and reappear a short distance away' : 'Quick evasive step with invulnerability', `${k('Shift', 'Dodge')} + direction`],
      ['Cancels', 'On hit, any attack can cancel into Special or Astra.', '—'],
      ['Guard break', 'Blocking drains the guard. When it breaks you are stunned.', '—'],
    ];
    $('#mvTitle').textContent = `${def.name} — move list`;
    $('#mvList').innerHTML = rows.map(([a, b, c]) => `<div class="mv"><div><b>${esc(a)}</b><br><span>${esc(b)}</span></div><div><kbd>${esc(c)}</kbd></div></div>`).join('');
    this.overlay('moves');
  }
  showLegends() {
    const li = levelInfo(this.save.xp);
    $('#legPanel').innerHTML = `<h2>Legends</h2><p class="note">Warrior level ${li.level} · ${this.save.stats.wins} wins in ${this.save.stats.matches} matches. Mastery unlocks new colours; nothing here can be bought.</p>
      <div class="leg">${ROSTER.map((f) => { const x = this.save.mastery[f.id] || 0, ml = masteryLevel(x), nx = MASTERY[ml + 1]; return `<div style="border-left:3px solid ${hex(f.colors.accent)}"><b>${esc(f.name)}</b>${esc(f.archetype)} · Mastery ${ml}<div class="xpbar" style="width:100%;margin-top:4px"><i style="width:${nx ? ((x - MASTERY[ml]) / (nx - MASTERY[ml]) * 100) : 100}%"></i></div><span class="note">${f.skins.filter((k) => (k.unlock || 0) <= ml).length} of ${f.skins.length} colours</span></div>`; }).join('')}</div>
      <div class="ach">${ACHIEVEMENTS.map((a) => `<div class="${this.save.ach[a.id] ? 'got' : ''}"><span><b>${esc(a.name)}</b> — ${esc(a.desc)}</span><span>${this.save.ach[a.id] ? 'Earned' : 'Locked'}</span></div>`).join('')}</div>
      <div class="row"><button class="btn main" data-close>Close</button></div>`;
    $('#legPanel [data-close]').onclick = () => this.overlay('legends', false);
    this.overlay('legends');
  }

  // ---------------------------------------------------------------- HUD
  updateHUD() {
    const m = this.match; if (!m) return;
    const L = this.localIdx;
    m.fighters.forEach((f, fi) => {
      const i = fi ^ L; // HUD slot: your own warrior is always on the left
      const p = Math.max(0, f.hp / f.maxHp);
      this.ghost[i] = this.ghost[i] > p ? (f.hitCombo === 0 || f.state === 'ko' ? Math.max(p, this.ghost[i] - 0.006) : this.ghost[i]) : p;
      const h = $('#h' + i); h.style.width = p * 100 + '%'; h.classList.toggle('low', p < 0.25);
      $('#g' + i).style.width = this.ghost[i] * 100 + '%';
      $('#e' + i).style.width = f.energy + '%';
      const u = $('#u' + i); u.firstElementChild.style.width = f.ult + '%'; u.classList.toggle('full', f.ult >= 100);
      $('#ul' + i).textContent = f.ult >= 100 ? 'ASTRA READY' : 'ASTRA';
      const pips = Array.from({ length: m.roundsToWin > 5 ? 0 : m.roundsToWin }, (_, k) => `<i class="${k < f.wins ? 'w' : ''}"></i>`).join('');
      const w = $('#w' + i); if (w.dataset.v !== pips) { w.innerHTML = pips; w.dataset.v = pips; }
      const c = $('#c' + i);
      if (f.comboShow > 0 && f.comboCount >= 2) {
        const txt = `${f.comboCount} HITS<small>${Math.round(f.comboDmg)} damage</small>`;
        if (c.dataset.v !== txt) { c.innerHTML = txt; c.dataset.v = txt; c.classList.remove('on'); void c.offsetWidth; }
        c.classList.add('on');
      } else c.classList.remove('on');
    });
    const t = $('#timer');
    if (m.noTimer) { t.textContent = '∞'; t.classList.add('inf'); } else { t.textContent = Math.max(0, Math.ceil(m.timer / 60)); t.classList.remove('inf'); }
    const me = m.fighters[this.localIdx];
    const ub = document.querySelector('.tb[data-act=ult]'); ub.classList.toggle('ready', me.ult >= 100);
    document.querySelector('.tb[data-act=special]').classList.toggle('ready', me.energy >= 33);
    if (m.cfg.mode === 'practice') {
      const f = m.fighters[0]; $('#pracDmg').textContent = `Combo: ${f.comboCount || 0} hits · ${Math.round(f.comboDmg || 0)} dmg`;
    }
    if (this.input.padPause) { this.input.padPause = false; this.togglePause(!this.paused); }
  }

  // ---------------------------------------------------------------- loop
  // Frame rate cap. Phones with 90 or 120 Hz screens would otherwise draw twice as often as
  // needed and heat up; menus never need more than 30 frames a second.
  fpsCap() {
    const f = this.save.settings.fps || 'auto';
    const cap = f === 'max' ? 0 : f === '30' ? 30 : f === '60' ? 60 : isTouch ? 60 : 0;
    const menu = !this.br && !this.match;
    return menu ? Math.min(cap || 30, 30) : cap;
  }
  loop(t) {
    requestAnimationFrame((tt) => this.loop(tt));
    const cap = this.fpsCap();
    if (cap && t - this.last < 1000 / cap - 2.5) return; // too soon: skip this screen refresh
    const dt = Math.min(0.05, (t - this.last) / 1000); this.last = t;
    if (this.q?.mobile && this.renderer.shadowMap.enabled) this.renderer.shadowMap.needsUpdate = ((this.frameN = (this.frameN || 0) + 1) & 1) === 1;
    if (this.slowT > 0) { this.slowT -= dt; if (this.slowT <= 0) this.timeScale = 1; }
    if (this.br) { // Rann Bhoomi battle royale owns the frame
      this.br.frame(dt);
      if (this.grade) this.grade.uniforms.uT.value = t / 1000;
      this.composer.render();
      this.adaptRes(dt);
      return;
    }
    const ts = this.paused ? 0 : this.timeScale;
    const sdt = dt * ts;
    if (this.match && this.match.cfg.online) {
      this.net.pump(dt * this.timeScale);
      const [a, b] = this.match.fighters; a.animate(sdt, b); b.animate(sdt, a);
    } else if (this.match && !this.paused) {
      this.acc += sdt; let n = 0;
      while (this.acc >= 1 / 60 && n < 5) { this.match.step(); this.acc -= 1 / 60; n++; }
      if (n === 5) this.acc = 0;
      const [a, b] = this.match.fighters; a.animate(sdt, b); b.animate(sdt, a);
      this.tutorialFrame();
    }
    if (this.display) { if (!this.match) this.showcase(dt); this.display.forEach((f, i) => f.animate(dt, this.display[1 - i] || f)); }
    if (this.arena) this.arena.update(sdt || (this.paused ? 0 : dt), this.fx, this.camera);
    this.fx.update(sdt, this.camera);
    this.cam.update(this.paused ? 0 : dt);
    this.updateHUD();
    if (this.grade) this.grade.uniforms.uT.value = t / 1000;
    this.composer.render();
    this.updateEmojis(dt);
  }

  async boot() {
    const bar = $('#bootbar'), msg = $('#bootmsg');
    const steps = [['Lighting the lamps…', () => this.loadArena('temple')], ['Summoning the warriors…', () => this.menuScene()], ['Tuning the tabla…', () => {}]];
    for (let i = 0; i < steps.length; i++) {
      msg.textContent = steps[i][0]; bar.style.width = ((i + 1) / steps.length * 100) + '%';
      await new Promise((r) => setTimeout(r, 30)); steps[i][1]();
      this.menuArena = 'temple';
    }
    // Compile shaders up front to avoid a hitch on the first fight
    this.renderer.compile(this.scene, this.camera);
    this.show('title');
    this.cam.set('menu');
  }
}

const game = new Game();
window.__yoddha = game;
addEventListener('keydown', (e) => game.selKeys(e));
game.boot();
