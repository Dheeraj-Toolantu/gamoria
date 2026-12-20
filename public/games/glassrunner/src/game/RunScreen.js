// Port of game/RunScreen.kt.
import { Paint, Path, RadialGradient, LinearGradient, RectF, Shader } from '../gfx.js';
import { Sfx, Track } from '../audio/Audio.js';
import { Catalog, Effects, GlassType, PowerUp, Tuning, Upgrade } from '../core/Defs.js';
import { Difficulty } from '../core/Director.js';
import { GestureRecognizer, GestureType } from '../core/Gesture.js';
import { EvType, RunConfig, RunSim, TutReq } from '../core/RunSim.js';
import { today } from '../data/Save.js';
import { Game, Screen, easeOutBack, easeInOut } from '../engine/Engine.js';
import { Particles } from '../engine/Particles.js';
import { Textures } from '../render/Textures.js';
import { WorldRenderer } from '../render/WorldRenderer.js';
import { RunnerArt } from '../render/RunnerArt.js';
import { Button, ButtonStyle } from '../ui/Widgets.js';
import { Icon, Icons } from '../ui/Icons.js';
import { Theme } from '../ui/Theme.js';
import { PauseOverlay, GameOverOverlay } from './Overlays.js';
import { reportRun } from '../gamoria.js';
import { clamp, atLeast, atMost, toInt, mod, kfmt, removeIf, minBy, defineEnum } from '../kt.js';

const abs = Math.abs;
const hypot = Math.hypot;
const max = Math.max;
const min = Math.min;
const sin = Math.sin;

class Phase {}
defineEnum(Phase, { PLAY: [], PAUSED: [], COUNTDOWN: [], ENDING: [], OVER: [] });

class Popup {
  constructor(text, x, y, color, size, life, max, big) {
    this.text = text; this.x = x; this.y = y; this.color = color; this.size = size; this.life = life; this.max = max; this.big = big;
  }
}
class Flyer { constructor(x, y, t) { this.x = x; this.y = y; this.t = t; } }
class Ripple { constructor(x, y, t, hit) { this.x = x; this.y = y; this.t = t; this.hit = hit; } }

/** Kotlin's String.toIntOrNull(). */
function toIntOrNull(s) { return /^[+-]?\d+$/.test(s) ? toInt(Number(s)) : null; }

/**
 * The run: input (gestures + glass taps), simulation stepping, camera director, effects, HUD,
 * tutorial prompts, pause / game over flow and the QA debug overlay.
 */
export class RunScreen extends Screen {
  constructor({
    tutorial = !Game.profile.tutorialDone,
    seed = Math.floor(performance.now() * 1000000) % 2147483647,
    worldId = Game.profile.world,
  } = {}) {
    super();
    this.tutorial = tutorial;
    this.seed = seed;
    this.worldId = worldId;
    this.r = new WorldRenderer();
    this.sim = null;
    this.gr = new GestureRecognizer();
    /** Optional autopilot (attract mode / automated screenshots). */
    this.bot = null;
    this.fx = new Particles({ cap: 500 });

    this.phase = Phase.PLAY;
    this.countdown = 0;
    this.endT = 0;
    this.record = null;

    this.popups = [];
    this.flyers = [];
    this.banner = null;
    this.bannerSub = null;
    this.bannerT = 0;
    this.bannerColor = Theme.CYAN;
    this.flash = 0;
    this.flashColor = (0xFFFFFFFF | 0);
    this.coinPulse = 0;
    this.comboPulse = 0;
    this.oopsText = null;
    this.oopsT = 0;
    this.lastScore = 0;
    this.shownScore = 0;
    this.fps = 60;
    this.music = null;
    this.boostsUsed = [];

    this.pauseBtn = new Button({ icon: Icon.PAUSE, style: ButtonStyle.GHOST, onClick: () => this.pause() });
    this.pauseBtn.iconColor = (0xFFFFFFFF | 0);
    this.comboBannerT = 0;
    this.comboBannerN = 0;
    this.comboPts = 0;
    this.comboShownPts = 0;
    this.ripples = [];
    this.tmp = new RectF();
    this.pt = new Array(2).fill(0);
    this.crashTip = null;
    this.tmpPath = new Path();

    this.widgets.push(this.pauseBtn);
    this.start();
  }

  start() {
    const p = Game.profile;
    this.boostsUsed.length = 0;
    const useBoost = (k) => {
      const n = p.boosts.get(k) ?? 0;
      if (n <= 0) return false;
      p.boosts.set(k, n - 1);
      this.boostsUsed.push(k);
      return true;
    };
    const cfg = new RunConfig(this.seed, {
      tutorial: this.tutorial,
      ballPower: p.level(Upgrade.BALL_POWER), comboLevel: p.level(Upgrade.COMBO_TIME),
      magnetLevel: p.level(Upgrade.MAGNET_RANGE), shieldLevel: p.level(Upgrade.SHIELD_TIME),
      startShield: useBoost('shield'), startMagnet: useBoost('magnet'), startMulti: useBoost('multi'),
    });
    if (this.boostsUsed.length > 0) Game.save();
    this.sim = new RunSim(cfg);
    const r = this.r;
    r.world = Catalog.world(this.worldId);
    r.character = Catalog.character(p.character);
    r.ball = Catalog.ball(p.ball);
    r.reducedFx = p.reducedFx;
    r.reducedCamera = p.reducedCamera;
    r.glass.clear();
    this.fx.clear();
    this.popups.length = 0; this.flyers.length = 0;
    this.phase = Phase.PLAY;
    this.record = null;
    this.endT = 0;
    this.flash = 0;
    this.shownScore = 0;
    r.updateCamera(this.sim, 0.016);
    if (this.tutorial) this.showBanner('TUTORIAL', 'Follow the prompts', Theme.CYAN);
    else this.showBanner('GO!', r.world.name.toUpperCase(), Theme.ORANGE);
    if (this.boostsUsed.length > 0) this.popup('BOOSTS ACTIVE', Game.W / 2, Game.H * 0.62, Theme.GOLD, 34, true);
  }

  layout() {
    this.pauseBtn.set(Game.W - 98, Game.top + 20, 78, 78);
  }

  enter() {
    this.playMusic(Track.RUN);
    Game.audio.play(Sfx.GO);
  }

  playMusic(t) { if (this.music !== t) { this.music = t; Game.audio.music(t); } }

  restart() {
    Game.go(new RunScreen({ tutorial: false, worldId: this.worldId }));
  }

  pause() {
    if (this.phase !== Phase.PLAY && this.phase !== Phase.COUNTDOWN) return;
    this.phase = Phase.PAUSED;
    this.gr.cancel();
    Game.audio.pause();
    this.overlays.push(new PauseOverlay(this));
  }

  resume() {
    this.phase = Phase.COUNTDOWN;
    this.countdown = 2.4;
    Game.audio.resume();
    Game.audio.play(Sfx.COUNT);
  }

  onPause() { if (this.phase === Phase.PLAY || this.phase === Phase.COUNTDOWN) this.pause(); }
  back() { if (this.phase === Phase.PLAY || this.phase === Phase.COUNTDOWN) this.pause(); }

  // ------------------------------------------------------------------ input
  onTouch(e) {
    if (this.phase !== Phase.PLAY) return;
    if (e.down) this.gr.down(e.x, e.y, e.time);
    else if (e.move) { const g = this.gr.move(e.x, e.y, e.time); if (g !== GestureType.NONE) this.sim.swipe(g); }
    else if (e.up) {
      const g = this.gr.up(e.x, e.y, e.time);
      if (g === GestureType.TAP) this.tap(e.x, e.y);
      else if (g === GestureType.NONE) { /* nothing */ }
      else this.sim.swipe(g);
    } else if (e.cancel) this.gr.cancel();
  }

  /**
   * Keyboard play (web only): arrows or WASD swipe, Space or Enter throws a ball at the nearest
   * glass panel in range, as if it had been tapped.
   */
  key(k) {
    if (this.phase !== Phase.PLAY) return false;
    const g = { ArrowLeft: GestureType.SWIPE_LEFT, a: GestureType.SWIPE_LEFT, ArrowRight: GestureType.SWIPE_RIGHT, d: GestureType.SWIPE_RIGHT,
      ArrowUp: GestureType.SWIPE_UP, w: GestureType.SWIPE_UP, ArrowDown: GestureType.SWIPE_DOWN, s: GestureType.SWIPE_DOWN }[k.length === 1 ? k.toLowerCase() : k];
    if (g) { this.sim.swipe(g); return true; }
    if (k === ' ' || k === 'Enter') {
      let best = null;
      for (const o of this.sim.obstacles) if (this.inRange(o) && (!best || o.z < best.z)) best = o;
      if (best && this.r.glassRect(best, this.tmp, 0)) this.tap(this.tmp.centerX(), this.tmp.centerY());
      return true;
    }
    return false;
  }

  inRange(o) { const dz = o.z - this.sim.s; return o.isGlass && o.state === 0 && dz >= 1.5 && dz <= Tuning.TARGET_RANGE; }

  /** Resolves a tap to a glass panel: padded hit-rects first (nearest wins), then a proximity fallback. */
  tap(x, y) {
    const hit = this.tapTarget(x, y);
    if (this.ripples.length < 6) this.ripples.push(new Ripple(x, y, 0, hit));
    return hit;
  }

  tapTarget(x, y) {
    const sim = this.sim, r = this.r, tmp = this.tmp;
    let best = null;
    let bestScore = Number.MAX_VALUE;
    for (const o of sim.obstacles) {
      if (!this.inRange(o)) continue;
      if (!r.glassRect(o, tmp, 26 + 18 * (1 - (o.z - sim.s) / Tuning.TARGET_RANGE))) continue;
      const inside = tmp.contains(x, y);
      const dist = hypot(tmp.centerX() - x, tmp.centerY() - y);
      const needs = r.needsBall(sim, o);
      // inside beats proximity; panels still needing hits beat ones already covered; nearer z breaks ties
      const sc = (inside ? 0 : 10000 + dist) + (needs ? 0 : 5000) + (o.z - sim.s) * 0.5;
      if (!inside && dist > 150) continue;
      if (sc < bestScore) { bestScore = sc; best = o; }
    }
    const t = best;
    if (t == null) return false;
    if (!sim.shoot(t)) return false;
    return true;
  }

  // ------------------------------------------------------------------ update
  update(dt) {
    super.update(dt);
    const sim = this.sim, r = this.r;
    if (dt > 0) this.fps += (1 / dt - this.fps) * 0.05;
    if (this.phase === Phase.PAUSED) return;
    if (this.phase === Phase.COUNTDOWN) {
      const before = this.countdown;
      this.countdown -= dt;
      if (toInt(before) !== toInt(this.countdown) && this.countdown > 0) Game.audio.play(Sfx.COUNT);
      if (this.countdown <= 0) { this.phase = Phase.PLAY; Game.audio.play(Sfx.GO); }
      return;
    }
    // fixed sub-steps so thin glass can never be tunnelled at top speed
    let left = dt;
    while (left > 1e-5) {
      const step = min(left, 1 / 120);
      this.bot?.update(step);
      sim.update(step);
      this.handleEvents();
      r.glass.update(step * sim.timeScale);
      left -= step;
    }
    r.updateCamera(sim, dt);
    this.fx.update(dt);
    const k = min(1, dt * 10);
    this.shownScore += (sim.stats.score - this.shownScore) * k;
    if (abs(sim.stats.score - this.shownScore) < 1) this.shownScore = sim.stats.score;
    for (const p of this.popups) { p.life -= dt; p.y -= dt * (p.big ? 30 : 70); }
    removeIf(this.popups, (it) => it.life <= 0);
    for (const f of this.flyers) f.t += dt * 2.4;
    removeIf(this.flyers, (it) => it.t >= 1);
    if (this.bannerT > 0) this.bannerT -= dt;
    if (this.flash > 0) this.flash = max(0, this.flash - dt * 2.5);
    if (this.coinPulse > 0) this.coinPulse = max(0, this.coinPulse - dt * 4);
    if (this.comboPulse > 0) this.comboPulse = max(0, this.comboPulse - dt * 3);
    if (this.oopsT > 0) this.oopsT -= dt;
    if (this.comboBannerT > 0) this.comboBannerT -= dt;
    for (const rp of this.ripples) rp.t += dt;
    removeIf(this.ripples, (it) => it.t > 0.45);
    if (sim.tier >= 3) this.playMusic(Track.RUN_HIGH);
    Game.audio.duck(sim.timeScale < 0.8 ? 0.45 : 1);

    if (this.phase === Phase.ENDING) {
      this.endT += dt;
      if (this.endT > 1.25 && this.record != null) {
        this.phase = Phase.OVER;
        this.overlays.push(new GameOverOverlay(this, this.record));
      }
    }
  }

  project(x, y, z, out) {
    out[0] = this.r.cam.sx(x, z); out[1] = this.r.cam.sy(y, z);
  }

  handleEvents() {
    const a = Game.audio;
    const sim = this.sim, r = this.r, fx = this.fx, pt = this.pt;
    const reduced = Game.profile.reducedFx;
    for (const e of sim.events) {
      switch (e.type) {
        case EvType.COIN: {
          this.project(e.x, e.y + 0.5, max(e.z, r.cam.z + 1), pt);
          if (e.value === 1) {
            a.play(Sfx.COIN, { volume: 0.55, rate: 1 + (sim.stats.coins % 6) * 0.04 });
            if (this.flyers.length < 24) this.flyers.push(new Flyer(pt[0], pt[1], 0));
          } else {
            a.play(Sfx.COIN, { volume: 0.9, rate: 1.25 });
            this.popup(`+${e.value}`, pt[0], pt[1] - 40, Theme.GOLD, 34, false);
            fx.burst(pt[0], pt[1], reduced ? 6 : 14, 380, Theme.GOLD, { k: Particles.Kind.STAR, lifeS: 0.8, sz: 9 });
          }
          this.coinPulse = 1;
          break;
        }
        case EvType.THROW: a.play(Sfx.THROW, { volume: 0.7, rate: 0.95 + (sim.balls.length % 4) * 0.04 }); a.haptic(6); break;
        case EvType.GLASS_HIT: {
          const o = e.ref;
          a.play(o.glass === GlassType.ARMOURED ? Sfx.ARMOR_HIT : Sfx.CRACK, { volume: 0.9, rate: 0.9 + e.value * 0.08 });
          this.project(e.x, e.y, o.z, pt);
          fx.burst(pt[0], pt[1], reduced ? 4 : 10, 300, o.glass === GlassType.ARMOURED ? Theme.GOLD : (0xFFFFFFFF | 0), { k: Particles.Kind.SPARK, lifeS: 0.4, sz: 5 });
          a.haptic(10);
          break;
        }
        case EvType.GLASS_BREAK: {
          const o = e.ref;
          const g = o.glass ?? GlassType.STANDARD;
          let snd;
          if (g === GlassType.REINFORCED || g === GlassType.ARMOURED) snd = Sfx.SHATTER_HEAVY;
          else if (g === GlassType.CRYSTAL) snd = Sfx.SHATTER_CRYSTAL;
          else if (g === GlassType.NEON) snd = Sfx.SHATTER_NEON;
          else snd = Sfx.SHATTER;
          a.play(snd, { volume: 1, rate: 0.92 + ((o.id * 13) % 7) * 0.025 });
          r.glass.shatter(o, r.world, reduced, sim.speed);
          this.project(o.x, 1.6, o.z, pt);
          this.popup(`+${e.value}`, pt[0], pt[1] - 30, r.glass.colorOf(g, r.world), 36, false);
          this.comboPts += e.value;
          if (!reduced) fx.burst(pt[0], pt[1], 12, 420, r.glass.colorOf(g, r.world), { k: Particles.Kind.SPARK, lifeS: 0.5, sz: 6 });
          r.shake = max(r.shake, g === GlassType.ARMOURED || g === GlassType.REINFORCED ? 0.35 : 0.18);
          a.haptic(g === GlassType.ARMOURED ? 28 : 16, { strong: g === GlassType.ARMOURED });
          break;
        }
        case EvType.JUMP: a.play(Sfx.JUMP, { volume: 0.8 }); break;
        case EvType.LAND: a.play(Sfx.LAND, { volume: 0.5 }); break;
        case EvType.SLIDE: a.play(Sfx.SLIDE, { volume: 0.8 }); break;
        case EvType.LANE: a.play(Sfx.LANE, { volume: 0.5, rate: e.value < 0 ? 0.95 : 1.05 }); break;
        case EvType.BLOCKED: a.play(Sfx.INVALID, { volume: 0.5 }); r.shake = max(r.shake, 0.12); break;
        case EvType.NEAR_MISS:
          a.play(Sfx.NEAR_MISS);
          this.popup('NEAR MISS +30', Game.W / 2, Game.H * 0.46, Theme.CYAN, 38, true);
          a.haptic(12);
          break;
        case EvType.PERFECT:
          a.play(Sfx.PERFECT);
          this.popup(`${e.text} +40`, Game.W / 2, Game.H * 0.42, Theme.SUCCESS, 40, true);
          break;
        case EvType.COMBO: {
          a.play(Sfx.COMBO, { volume: 0.8, rate: atMost(0.9 + e.value * 0.05, 1.6) });
          this.comboPulse = 1;
          if (e.text != null) {
            const n = toIntOrNull(e.text.startsWith('+') ? e.text.slice(1) : e.text);
            if (n != null) this.comboPts += n;
          }
          if (e.value >= 3) { this.comboBannerT = 1.4; this.comboBannerN = e.value; this.comboShownPts = this.comboPts; }
          if (e.text != null) a.haptic(25, { strong: true });
          break;
        }
        case EvType.SLOWMO:
          a.play(Sfx.SLOWMO);
          this.flash = 0.35; this.flashColor = Theme.CYAN;
          break;
        case EvType.POWERUP: {
          a.play(Sfx.POWERUP);
          const k = e.ref;
          this.popup(k.label.toUpperCase(), Game.W / 2, Game.H * 0.5, r.powerColor(k), 42, true);
          this.flash = 0.3; this.flashColor = r.powerColor(k);
          a.haptic(20);
          break;
        }
        case EvType.SHIELD_HIT:
          a.play(Sfx.SHIELD_BREAK);
          r.shake = 0.7;
          this.flash = 0.5; this.flashColor = Theme.CYAN;
          this.popup('SHIELD SAVED YOU!', Game.W / 2, Game.H * 0.46, Theme.CYAN, 40, true);
          a.hapticPattern(0, 30, 40, 30);
          break;
        case EvType.CRASH: this.crash(e.text); break;
        case EvType.TIER:
          a.play(Sfx.TIER);
          this.showBanner(e.text ?? '', 'SPEED UP!', Theme.ORANGE);
          break;
        case EvType.MILESTONE:
          a.play(Sfx.BEST, { volume: 0.6 });
          this.popup(`${e.value} m!  +100`, Game.W / 2, Game.top + 250, Theme.GOLD, 38, true);
          break;
        case EvType.MYSTERY:
          a.play(Sfx.MYSTERY);
          this.project(e.x, 2.2, e.z, pt);
          this.popup(e.text ?? '', Game.W / 2, Game.H * 0.36, Theme.GOLD, 42, true);
          fx.burst(pt[0], pt[1], reduced ? 8 : 20, 450, Theme.GOLD, { k: Particles.Kind.STAR, lifeS: 0.9, sz: 10 });
          break;
        case EvType.TUTORIAL_DONE:
          a.play(Sfx.BEST);
          this.showBanner('TUTORIAL COMPLETE!', 'Now run as far as you can', Theme.SUCCESS, { len: 2.4 });
          if (!Game.profile.tutorialDone) { Game.profile.tutorialDone = true; Game.save(); }
          break;
        case EvType.MEGA_SMASH:
          a.play(Sfx.SHATTER_HEAVY, { volume: 1, rate: 0.8 });
          this.flash = 0.6; this.flashColor = Theme.ORANGE;
          r.shake = 0.6;
          this.showBanner('MEGA SMASH!', null, Theme.ORANGE, { len: 1.2 });
          break;
        case EvType.TUTORIAL_OOPS:
          a.play(Sfx.INVALID);
          this.oopsText = e.text;
          this.oopsT = 2.2;
          this.flash = 0.3; this.flashColor = Theme.ALERT;
          break;
        case EvType.COMBO_END: this.comboPts = 0; break;
      }
    }
  }

  crash(tip) {
    const a = Game.audio;
    a.play(Sfx.CRASH);
    a.hapticPattern(0, 60, 50, 90);
    this.r.shake = 1;
    this.flash = 0.8; this.flashColor = Theme.ALERT;
    this.phase = Phase.ENDING;
    this.endT = 0;
    this.gr.cancel();
    this.crashTip = tip;
    this.record = Game.profile.record(this.sim.stats, today());
    reportRun(this.record);
    Game.save();
    Game.audio.duck(0.3);
  }

  popup(text, x, y, color, size, big) {
    if (big) removeIf(this.popups, (it) => it.big && it.y > y - 60 && it.y < y + 60);
    this.popups.push(new Popup(text, x, y, color, size, big ? 1.2 : 0.8, big ? 1.2 : 0.8, big));
  }

  showBanner(title, sub, color, { len = 1.8 } = {}) {
    this.banner = title; this.bannerSub = sub; this.bannerColor = color; this.bannerT = len;
  }

  // ------------------------------------------------------------------ draw
  draw(c) {
    const sim = this.sim, r = this.r;
    // Paint.reset(): back to a default paint, then anti-aliased.
    Theme.fill.set(new Paint()); Theme.fill.isAntiAlias = true;
    c.drawColor(r.world.skyTop);
    r.draw(c, sim, sim.s, this.t, { targetable: (o) => this.inRange(o) });
    this.fx.draw(c);
    this.drawSpeedLines(c);
    this.drawSlowmo(c);
    this.drawFlyers(c);
    this.drawPopups(c);
    this.drawRipples(c);
    this.drawComboBanner(c);
    if (this.phase !== Phase.OVER) this.drawHud(c);
    this.drawTutorial(c);
    this.drawBanner(c);
    if (this.phase === Phase.COUNTDOWN) this.drawCountdown(c);
    if (this.flash > 0) {
      Theme.fill.shader = null;
      Theme.fill.color = Theme.withAlpha(this.flashColor, this.flash * 0.45);
      c.drawRect(0, 0, Game.W, Game.H, Theme.fill);
    }
    if (Game.profile.debug) this.drawDebug(c);
    this.drawWidgets(c, { alpha: this.phase === Phase.OVER || this.phase === Phase.ENDING ? 0 : 1 });
    this.drawOverlays(c);
  }

  drawSpeedLines(c) {
    if (Game.profile.reducedFx) return;
    const sim = this.sim, t = this.t;
    const mul = sim.speed / Tuning.BASE_SPEED;
    const k = clamp((mul - 1.15) / 0.6, 0, 1) + (sim.comboSlowT > 0 ? 0.6 : 0);
    if (k <= 0.02 || sim.over) return;
    const cx = Game.W / 2; const cy = this.r.cam.horizon;
    Theme.stroke.shader = null;
    for (let i = 0; i < 22; i++) {
      const ang = i * 0.2856 + 0.3;
      const ph = ((t * (1.6 + (i % 5) * 0.3) + i * 0.37) % 1);
      const d0 = 380 + ph * 700;
      const len = 90 + 120 * k;
      const dx = Math.cos(((ang * 6.2832) / 6.2832) * 1 + i); const dy = sin(ang + i * 1.3);
      const n = atLeast(hypot(dx, dy), 0.01);
      const ux = dx / n; const uy = dy / n;
      if (abs(uy) < 0.15 && abs(ux) < 0.5) continue;
      Theme.stroke.color = Theme.withAlpha((0xFFFFFFFF | 0), 0.16 * k * (1 - ph));
      Theme.stroke.strokeWidth = 2.5;
      c.drawLine(cx + ux * d0, cy + uy * d0, cx + ux * (d0 + len), cy + uy * (d0 + len), Theme.stroke);
    }
  }

  drawSlowmo(c) {
    const sim = this.sim;
    const k = clamp((1 - sim.timeScale) / 0.6, 0, 1);
    if (k <= 0.02 || (sim.tutorialActive && sim.tutorialFreeze > 0.1 && sim.comboSlowT <= 0)) {
      if (sim.tutorialFreeze > 0.05) this.vignette(c, Theme.CYAN, sim.tutorialFreeze * 0.35);
      return;
    }
    this.vignette(c, sim.slowPowerT > 0 ? Theme.PURPLE : Theme.CYAN, 0.5 * k);
    // cinematic letterbox
    const bar = 46 * k;
    Theme.fill.shader = null;
    Theme.fill.color = Theme.withAlpha((0xFF000000 | 0), 0.85);
    c.drawRect(0, 0, Game.W, bar, Theme.fill);
    c.drawRect(0, Game.H - bar, Game.W, Game.H, Theme.fill);
  }

  vignette(c, color, a) {
    Theme.fill.shader = new RadialGradient(Game.W / 2, Game.H / 2, Game.H * 0.62, [0x00000000, 0x00000000, Theme.withAlpha(color, a)], [0, 0.6, 1], Shader.TileMode.CLAMP);
    c.drawRect(0, 0, Game.W, Game.H, Theme.fill);
    Theme.fill.shader = null;
  }

  get coinHudX() { return Game.W - 150; }
  get coinHudY() { return Game.top + 54; }

  drawFlyers(c) {
    const frames = Textures.coinFrames();
    const tmp = this.tmp;
    for (const f of this.flyers) {
      const k = f.t * f.t;
      const x = f.x + (this.coinHudX - f.x) * k;
      const y = f.y + (this.coinHudY - f.y) * k - sin(f.t * 3.14) * 80;
      const rad = 16 - 4 * f.t;
      tmp.set(x - rad, y - rad, x + rad, y + rad);
      c.drawBitmap(frames[mod(toInt(this.t * 16) + this.flyers.indexOf(f), frames.length)], null, tmp, Textures.bmpPaint);
    }
  }

  drawPopups(c) {
    for (const p of this.popups) {
      const age = p.max - p.life;
      const pop = age < 0.18 ? easeOutBack(age / 0.18) : 1;
      const a = min(1, p.life / 0.3);
      if (p.big) Theme.drawPunch(c, p.text, p.x, p.y, p.size * pop, Theme.lerpColor(p.color, (0xFFFFFFFF | 0), 0.55), p.color, { glow: p.color, alpha: a });
      else Theme.drawText(c, p.text, p.x, p.y, p.size * pop, { color: p.color, font: Theme.Font.TITLE, outline: (0xFF0A0620 | 0), outlineW: 6, alpha: a });
    }
  }

  drawHud(c) {
    const p = Game.profile;
    const sim = this.sim, r = this.r, tmp = this.tmp, t = this.t, tmpPath = this.tmpPath, pauseBtn = this.pauseBtn;
    const top = Game.top + 20;
    // --- row 1: avatar + name/level (left), distance pill + pause (right)
    const ax = 60; const ay = top + 39;
    Theme.fill.shader = null;
    Theme.fill.color = (0xFF2A1A5A | 0);
    c.drawCircle(ax, ay, 38, Theme.fill);
    c.save();
    tmpPath.reset(); tmpPath.addCircle(ax, ay, 35, Path.Direction.CW);
    c.clipPath(tmpPath);
    RunnerArt.drawFront(c, ax, ay + 1.6 * 120 + 6, 120, r.character, 0);
    c.restore();
    Theme.stroke.shader = null; Theme.stroke.strokeWidth = 3; Theme.stroke.color = (0xFFFFC531 | 0);
    c.drawCircle(ax, ay, 37, Theme.stroke);
    Theme.drawText(c, r.character.name, ax + 48, top + 30, 26, { color: Theme.TEXT, font: Theme.Font.HEAD, align: Paint.Align.LEFT });
    Theme.drawText(c, `Lv. ${p.playerLevel()}`, ax + 48, top + 56, 20, { color: Theme.TEXT_DIM, font: Theme.Font.BODY_BOLD, align: Paint.Align.LEFT });
    Theme.progressBar(c, ax + 48, top + 64, 130, 10, p.levelProgress(), { color: Theme.GOLD });
    // distance pill with flag
    const dx1 = Game.W - 110; const dx0 = dx1 - 196;
    Theme.hudCard(c, dx0, top + 8, dx1, top + 70, { radius: 31 });
    // checkered flag
    Theme.roundRect(c, dx0 + 22, top + 20, dx0 + 26, top + 60, 2, (0xFFE8E8F0 | 0));
    for (let fy = 0; fy < 3; fy++) for (let fx = 0; fx < 4; fx++) {
      const col = (fx + fy) % 2 === 0 ? (0xFFFFFFFF | 0) : (0xFF20203A | 0);
      const x0 = dx0 + 26 + fx * 7; const y0 = top + 20 + fy * 7 + sin(t * 6 + fx) * 1.5;
      Theme.roundRect(c, x0, y0, x0 + 7, y0 + 7, 0, col);
    }
    Theme.drawText(c, kfmt('%,d m', toInt(sim.stats.distance)), dx1 - 18, top + 52, 34, { color: Theme.TEXT, font: Theme.Font.TITLE, align: Paint.Align.RIGHT });
    // pause: blue rounded square behind the ghost button
    tmp.set(pauseBtn.x, pauseBtn.y, pauseBtn.x + pauseBtn.w, pauseBtn.y + pauseBtn.h);
    Theme.fill.shader = new LinearGradient(0, tmp.top, 0, tmp.bottom, (0xFF4A8CFF | 0), (0xFF1A44C8 | 0), Shader.TileMode.CLAMP);
    c.drawRoundRect(tmp, 20, 20, Theme.fill);
    Theme.fill.shader = null;
    Theme.stroke.strokeWidth = 2.5; Theme.stroke.color = (0xAAFFFFFF | 0);
    c.drawRoundRect(tmp, 20, 20, Theme.stroke);
    // --- row 2: [xN multiplier | score | coins]
    const by0 = top + 92; const by1 = by0 + 74;
    const bx0 = 26; const bx1 = Game.W - 26;
    Theme.hudCard(c, bx0, by0, bx1, by1, { radius: 24 });
    const mult = Math.max(1, sim.combo);
    const ms = 1 + this.comboPulse * 0.2;
    tmp.set(bx0 + 8, by0 + 8, bx0 + 118, by1 - 8);
    Theme.fill.shader = new LinearGradient(0, tmp.top, 0, tmp.bottom, (0xFF5A3A00 | 0), (0xFF2A1600 | 0), Shader.TileMode.CLAMP);
    c.drawRoundRect(tmp, 16, 16, Theme.fill);
    Theme.fill.shader = null;
    Theme.drawPunch(c, `x${mult}`, tmp.centerX(), tmp.bottom - 12, 44 * ms, (0xFFFFF2A0 | 0), (0xFFFFA000 | 0), { glow: mult > 1 ? Theme.ORANGE : 0, skew: 0 });
    if (sim.combo >= 2) {
      const frac = clamp(sim.comboT / Effects.comboWindow(p.level(Upgrade.COMBO_TIME)), 0, 1);
      Theme.roundRect(c, tmp.left + 6, tmp.bottom + 2, tmp.left + 6 + (tmp.width() - 12) * frac, tmp.bottom + 6, 2, Theme.ORANGE);
    }
    Theme.drawText(c, kfmt('%,d', toInt(this.shownScore)), bx0 + 290, by1 - 20, 46, { color: Theme.TEXT, font: Theme.Font.TITLE });
    const cs = 1 + this.coinPulse * 0.25;
    Theme.coin(c, bx1 - 190, (by0 + by1) / 2, 22 * cs);
    Theme.drawText(c, kfmt('%,d', sim.stats.coins), bx1 - 22, by1 - 22, 40, { color: Theme.GOLD, font: Theme.Font.TITLE, align: Paint.Align.RIGHT });
    // tier chip
    if (!sim.tutorialActive) {
      const tierName = Difficulty.tierNames[sim.tier];
      const txt = `${tierName}  ·  ${kfmt('%.2f', sim.speed / Tuning.BASE_SPEED)}x`;
      const tw = Theme.textWidth(txt, 20) + 30;
      Theme.hudCard(c, bx1 - tw, by1 + 10, bx1, by1 + 44, { radius: 17, alpha: 0.85, border: 0x55FF7A1A });
      Theme.drawText(c, txt, bx1 - tw / 2, by1 + 34, 20, { color: sim.tier >= 3 ? Theme.ORANGE : Theme.TEXT_DIM, font: Theme.Font.HEAD });
    }
    // power-up timers (left column)
    let py = by1 + 14;
    const timer = (k, left, total) => {
      if (left <= 0) return;
      const col = r.powerColor(k);
      const cx = 26 + 36; const cy = py + 36;
      Theme.fill.shader = null;
      Theme.fill.color = (0xC0140A3A | 0);
      c.drawCircle(cx, cy, 33, Theme.fill);
      Theme.stroke.shader = null;
      Theme.stroke.strokeWidth = 6;
      Theme.stroke.color = Theme.withAlpha(col, 0.25);
      c.drawCircle(cx, cy, 30, Theme.stroke);
      Theme.stroke.color = col;
      tmp.set(cx - 30, cy - 30, cx + 30, cy + 30);
      const blink = left < 2 && (toInt(t * 8) % 2 === 0);
      if (!blink) c.drawArc(tmp, -90, 360 * clamp(left / total, 0, 1), false, Theme.stroke);
      Icons.draw(c, r.powerIcon(k), cx, cy, 30, { color: (0xFFFFFFFF | 0) });
      py += 78;
    };
    timer(PowerUp.SHIELD, sim.shieldT, Effects.shieldDuration(p.level(Upgrade.SHIELD_TIME)));
    timer(PowerUp.MAGNET, sim.magnetT, Effects.magnetDuration(p.level(Upgrade.MAGNET_RANGE)));
    timer(PowerUp.MULTIBALL, sim.multiT, PowerUp.MULTIBALL.baseDuration);
    timer(PowerUp.SLOWMO, sim.slowPowerT, PowerUp.SLOWMO.baseDuration);
  }

  /** Tilted "COMBO xN / +points" slash banner (left side), as in the key art. */
  drawComboBanner(c) {
    if (this.comboBannerT <= 0) return;
    const tmpPath = this.tmpPath;
    const age = 1.4 - this.comboBannerT;
    const k = age < 0.22 ? easeOutBack(age / 0.22) : 1;
    const a = min(1, this.comboBannerT / 0.3);
    const cx = 220; const cy = Game.top + 330;
    c.save();
    c.rotate(-12, cx, cy);
    c.scale(k, k, cx, cy);
    // red slash ribbon
    tmpPath.reset();
    tmpPath.moveTo(cx - 200, cy + 18); tmpPath.lineTo(cx + 210, cy + 4); tmpPath.lineTo(cx + 190, cy + 62); tmpPath.lineTo(cx - 170, cy + 70); tmpPath.close();
    Theme.fill.shader = new LinearGradient(cx - 200, 0, cx + 210, 0, Theme.withAlpha(0x00E8102A, a), Theme.withAlpha((0xFFE8102A | 0), a), Shader.TileMode.CLAMP);
    c.drawPath(tmpPath, Theme.fill);
    Theme.fill.shader = null;
    Theme.drawPunch(c, `COMBO x${this.comboBannerN}`, cx, cy, 66, (0xFFFFF4B0 | 0), (0xFFFFA000 | 0), { glow: Theme.ORANGE, alpha: a });
    Theme.drawPunch(c, kfmt('+%,d', this.comboShownPts), cx + 30, cy + 56, 42, (0xFFFFFFFF | 0), (0xFFFFD0D0 | 0), { alpha: a });
    c.restore();
  }

  drawRipples(c) {
    for (const rp of this.ripples) {
      const k = rp.t / 0.45;
      const col = rp.hit ? Theme.CYAN : (0xAAFFFFFF | 0);
      Theme.stroke.shader = null;
      for (let q = 0; q < 3; q++) {
        const rr = 14 + q * 16 + k * 40;
        Theme.stroke.strokeWidth = 5 - q;
        Theme.stroke.color = Theme.withAlpha(col, (1 - k) * (1 - q * 0.25));
        c.drawCircle(rp.x, rp.y, rr, Theme.stroke);
      }
      Theme.fill.shader = null;
      Theme.fill.color = Theme.withAlpha((0xFFFFFFFF | 0), 1 - k);
      c.drawCircle(rp.x, rp.y, 7, Theme.fill);
    }
  }

  drawBanner(c) {
    const title = this.banner;
    if (title == null) return;
    if (this.bannerT <= 0) return;
    const total = 1.8;
    const age = atLeast(total - this.bannerT, 0);
    const inK = age < 0.25 ? easeOutBack(age / 0.25) : 1;
    const a = min(1, this.bannerT / 0.3);
    const y = Game.H * 0.3;
    Theme.fill.shader = new LinearGradient(0, 0, Game.W, 0, [0x00000000, Theme.withAlpha((0xFF0A0F2E | 0), 0.8 * a), Theme.withAlpha((0xFF0A0F2E | 0), 0.8 * a), 0x00000000], [0, 0.2, 0.8, 1], Shader.TileMode.CLAMP);
    c.drawRect(0, y - 70, Game.W, y + (this.bannerSub != null ? 50 : 24), Theme.fill);
    Theme.fill.shader = null;
    Theme.drawPunch(c, title, Game.W / 2, y, 72 * inK, Theme.lerpColor(this.bannerColor, (0xFFFFFFFF | 0), 0.6), this.bannerColor, { glow: this.bannerColor, alpha: a });
    if (this.bannerSub != null) Theme.drawText(c, this.bannerSub, Game.W / 2, y + 38, 26, { color: Theme.TEXT, font: Theme.Font.HEAD, alpha: a });
  }

  drawCountdown(c) {
    const n = toInt(this.countdown) + 1;
    const f = this.countdown - toInt(this.countdown);
    Theme.drawPunch(c, String(n), Game.W / 2, Game.H * 0.45, 160 * (0.8 + 0.4 * f), (0xFFFFFFFF | 0), Theme.CYAN, { glow: Theme.CYAN, alpha: min(1, f * 3 + 0.2) });
  }

  // ------------------------------------------------------------------ tutorial
  drawTutorial(c) {
    const sim = this.sim, tmp = this.tmp;
    if (this.oopsT > 0 && this.oopsText != null) {
      const a = min(1, this.oopsT / 0.3);
      Theme.panel(c, 60, Game.H * 0.56, Game.W - 60, Game.H * 0.56 + 90, { radius: 22, border: Theme.ALERT, alpha: a });
      Theme.drawText(c, 'OOPS!', Game.W / 2, Game.H * 0.56 + 36, 28, { color: Theme.ALERT, font: Theme.Font.TITLE, alpha: a });
      Theme.drawText(c, this.oopsText, Game.W / 2, Game.H * 0.56 + 70, 24, { color: Theme.TEXT, font: Theme.Font.BODY_BOLD, alpha: a });
    }
    if (!sim.tutorialActive || !sim.tutorialPromptVisible || sim.tutorialStep < 0) return;
    const step = sim.tutorialSteps[sim.tutorialStep];
    const y = Game.top + 300;
    const a = 1;
    Theme.panel(c, 50, y - 52, Game.W - 50, y + 26, { radius: 24, border: Theme.CYAN, alpha: 0.95 });
    Theme.drawPunch(c, step.prompt, Game.W / 2, y, 36, (0xFFFFFFFF | 0), (0xFFB8F4FF | 0), { glow: Theme.CYAN, skew: -0.1, alpha: a });
    // animated hand
    const ph = (this.t * 1.1) % 1;
    if (step.req === TutReq.GLASS) {
      const target = minBy(sim.obstacles.filter((it) => it.tutorialStep === sim.tutorialStep && it.state === 0 && this.inRange(it)), (it) => it.z);
      if (target != null && this.r.glassRect(target, tmp, 0)) {
        const cx = tmp.centerX(); const cy = tmp.centerY();
        const ring = 20 + ph * 60;
        Theme.stroke.shader = null;
        Theme.stroke.strokeWidth = 5;
        Theme.stroke.color = Theme.withAlpha(Theme.CYAN, 1 - ph);
        c.drawCircle(cx, cy, ring, Theme.stroke);
        this.hand(c, cx + 20, cy + 30 - (ph < 0.3 ? ph * 40 : 12));
      }
    } else {
      let dx, dy;
      if (step.req === TutReq.JUMP) { dx = 0; dy = -1; }
      else if (step.req === TutReq.SLIDE) { dx = 0; dy = 1; }
      else { dx = step.lane < sim.lane ? -1 : 1; dy = 0; }
      const cx = Game.W / 2; const cy = Game.H * 0.7;
      const k = easeInOut(ph);
      Theme.stroke.shader = null;
      Theme.stroke.strokeWidth = 10;
      Theme.stroke.color = Theme.withAlpha(Theme.CYAN, 0.6 * (1 - ph));
      c.drawLine(cx - dx * 90, cy - dy * 90, cx - dx * 90 + dx * 180 * k, cy - dy * 90 + dy * 180 * k, Theme.stroke);
      this.hand(c, cx - dx * 90 + dx * 180 * k + 16, cy - dy * 90 + dy * 180 * k + 20);
    }
  }

  hand(c, x, y) {
    const tmp = this.tmp;
    Theme.fill.shader = null;
    Theme.fill.color = (0xFFFFFFFF | 0);
    tmp.set(x - 14, y - 40, x + 6, y + 10);
    c.drawRoundRect(tmp, 10, 10, Theme.fill);
    tmp.set(x - 18, y - 2, x + 36, y + 50);
    c.drawRoundRect(tmp, 18, 18, Theme.fill);
    Theme.stroke.shader = null;
    Theme.stroke.strokeWidth = 3;
    Theme.stroke.color = (0xFF0A0F2E | 0);
    tmp.set(x - 14, y - 40, x + 6, y + 10);
    c.drawRoundRect(tmp, 10, 10, Theme.stroke);
    tmp.set(x - 18, y - 2, x + 36, y + 50);
    c.drawRoundRect(tmp, 18, 18, Theme.stroke);
  }

  // ------------------------------------------------------------------ debug
  drawDebug(c) {
    const sim = this.sim;
    const lines = [
      `FPS ${toInt(this.fps)}   seed ${this.seed}`,
      kfmt(`speed %.1f m/s (%.2fx)  tier ${sim.tier}  clock %.1fs`, sim.speed, sim.speed / Tuning.BASE_SPEED, sim.clock),
      kfmt(`pattern ${sim.lastPatternName}  gap %.2fs`, sim.lastGap),
      `lanes ${sim.laneOccupancy()}`,
      kfmt(`gesture ${this.gr.last}  timeScale %.2f`, sim.timeScale),
      `balls ${sim.balls.length}  shards ${this.r.glass.count}  obstacles ${sim.obstacles.length}`,
    ];
    const y0 = Game.bottom - 24 - lines.length * 26;
    Theme.fill.shader = null;
    Theme.fill.color = (0xAA000000 | 0);
    c.drawRect(0, y0 - 30, Game.W, Game.bottom, Theme.fill);
    lines.forEach((l, i) => Theme.drawText(c, l, 16, y0 + i * 26, 20, { color: (0xFF7CFFB0 | 0), font: Theme.Font.BODY, align: Paint.Align.LEFT }));
  }

  /** For tests: run [seconds] of simulation with an autopilot, as fast as possible. */
  simulate(seconds, { dt = 1 / 60 } = {}) {
    let t0 = 0;
    while (t0 < seconds) { this.update(dt); t0 += dt; }
  }
}
