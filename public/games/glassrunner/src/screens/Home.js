// Port of screens/Home.kt: the logo, the splash (loading) screen and the home menu.
import { Paint, Path, RadialGradient, RectF, Shader } from '../gfx.js';
import { Track } from '../audio/Audio.js';
import { Catalog } from '../core/Defs.js';
import { today } from '../data/Save.js';
import { Game, Screen, easeOutBack } from '../engine/Engine.js';
import { RunScreen } from '../game/RunScreen.js';
import { Pose, RunnerArt } from '../render/RunnerArt.js';
import { Textures } from '../render/Textures.js';
import { Button, ButtonStyle } from '../ui/Widgets.js';
import { Icon, Icons } from '../ui/Icons.js';
import { Theme } from '../ui/Theme.js';
import { kfmt } from '../kt.js';
import { MenuBackdrop } from './Common.js';
import { BallsScreen, CharactersScreen, HowToScreen, MissionsScreen, SettingsScreen, ShopScreen, UpgradesScreen, WorldScreen } from './Pages.js';

/** The game logo: cracked-glass "GLASS" over a molten "BREAKER", with flying shards. */
export const Logo = {
  path: null,

  draw(c, cx, cy, k, t, { alpha = 1 } = {}) {
    if (Logo.path == null) Logo.path = new Path();
    const path = Logo.path;
    c.save();
    c.scale(k, k, cx, cy);
    Textures.drawGlow(c, cx, cy - 20, 320, Theme.CYAN, 0.35 * alpha);
    Theme.drawPunch(c, 'GLASS', cx, cy - 30, 138, (0xfff2fdff | 0), (0xff29b8ff | 0), { outline: (0xff061032 | 0), glow: Theme.CYAN, alpha });
    // crack lines through GLASS
    Theme.stroke.shader = null;
    Theme.stroke.strokeWidth = 3;
    Theme.stroke.color = Theme.withAlpha((0xffffffff | 0), 0.9 * alpha);
    const ix = cx + 40; const iy = cy - 80;
    const rays = [-150, -40, -90, 50, 20, -70, 140, -20, 80, 40, -40, 55];
    let i = 0;
    while (i < rays.length) {
      path.reset(); path.moveTo(ix, iy);
      path.lineTo(ix + rays[i] * 0.5, iy + rays[i + 1] * 0.45 + 6);
      path.lineTo(ix + rays[i], iy + rays[i + 1]);
      c.drawPath(path, Theme.stroke);
      i += 2;
    }
    Textures.drawGlow(c, ix, iy, 40, (0xffffffff | 0), 0.9 * alpha);
    Theme.drawPunch(c, 'BREAKER', cx, cy + 70, 92, (0xffffe08a | 0), (0xffff5a1a | 0), { outline: (0xff2a0800 | 0), glow: Theme.ORANGE, alpha });
    // shards
    for (let q = 0; q < 7; q++) {
      const a = q * 0.9 + t * 0.6;
      const sx = cx + (q % 2 === 0 ? -1 : 1) * (230 + (q * 23) % 60) + Math.sin(a) * 8;
      const sy = cy - 120 + q * 30 + Math.sin(a * 1.3) * 10;
      const sz = 12 + (q * 7) % 14;
      path.reset(); path.moveTo(sx, sy - sz); path.lineTo(sx + sz * 0.7, sy + sz * 0.3); path.lineTo(sx - sz * 0.4, sy + sz * 0.8); path.close();
      Theme.fill.shader = null;
      Theme.fill.color = Theme.withAlpha((0xccb8f4ff | 0), alpha);
      c.drawPath(path, Theme.fill);
      Theme.stroke.strokeWidth = 1.5;
      Theme.stroke.color = Theme.withAlpha((0xffffffff | 0), alpha);
      c.drawPath(path, Theme.stroke);
    }
    c.restore();
  },
};

export class SplashScreen extends Screen {
  constructor() {
    super();
    this.progress = 0;
    this.done = false;
    this.shown = 0;
  }

  enter() {
    // Android ran this on a background thread; here prepare() may be sync or return a promise.
    (async () => {
      try { await Game.audio.prepare((it) => { this.progress = it; }); } catch (e) {}
      this.progress = 1;
      this.done = true;
    })();
  }

  update(dt) {
    super.update(dt);
    this.shown += (this.progress - this.shown) * Math.min(1, dt * 6);
    if (this.done && this.t > 1.6) Game.go(new HomeScreen());
  }

  draw(c) {
    const t = this.t;
    MenuBackdrop.draw(c, { dim: 0.6 });
    const a = Math.min(1, t * 2);
    const pop = t < 0.6 ? easeOutBack(t / 0.6) : 1;
    Logo.draw(c, Game.W / 2, Game.H * 0.36, pop, t, { alpha: a });
    const hero = Catalog.character(Game.profile.character);
    const ball = Catalog.ball(Game.profile.ball);
    RunnerArt.drawFront(c, Game.W / 2, Game.H * 0.74, 150, hero, t, { pose: Pose.IDLE, ballLight: ball.light, ballDark: ball.dark, alpha: a });
    const bw = 420;
    const y = Game.bottom - 150;
    Theme.progressBar(c, Game.W / 2 - bw / 2, y, bw, 22, this.shown, { color: Theme.CYAN });
    Theme.drawText(c, this.done ? 'READY!' : 'Charging launcher…', Game.W / 2, y + 62, 26, { color: Theme.TEXT_DIM, font: Theme.Font.HEAD, alpha: a });
  }
}

export class HomeScreen extends Screen {
  constructor() {
    super();
    this.play = new Button({ label: 'PLAY', icon: Icon.PLAY, style: ButtonStyle.PRIMARY, onClick: () => this.startRun() });
    this.settings = new Button({ icon: Icon.SETTINGS, style: ButtonStyle.ROUND, onClick: () => Game.go(new SettingsScreen()) });
    this.menu = [
      new Button({ label: 'MISSIONS', icon: Icon.TARGET, style: ButtonStyle.MENU, onClick: () => Game.go(new MissionsScreen()) }),
      new Button({ label: 'UPGRADE', icon: Icon.UP, style: ButtonStyle.MENU, onClick: () => Game.go(new UpgradesScreen()) }),
      new Button({ label: 'CHARACTERS', icon: Icon.USER, style: ButtonStyle.MENU, onClick: () => Game.go(new CharactersScreen()) }),
      new Button({ label: 'SHOP', icon: Icon.SHOP, style: ButtonStyle.MENU, onClick: () => Game.go(new ShopScreen()) }),
    ];
    this.small = [
      new Button({ label: 'WORLDS', icon: Icon.GLOBE, style: ButtonStyle.ROUND, onClick: () => Game.go(new WorldScreen()) }),
      new Button({ label: 'BALLS', icon: Icon.BALL, style: ButtonStyle.ROUND, onClick: () => Game.go(new BallsScreen()) }),
      new Button({ label: 'HOW TO', icon: Icon.BOOK, style: ButtonStyle.ROUND, onClick: () => Game.go(new HowToScreen()) }),
    ];

    this.widgets.push(this.play, this.settings);
    this.widgets.push(...this.menu);
    this.widgets.push(...this.small);
    this.play.pulse = true;
    this.play.textSize = 64;
    const accents = [(0xffff4a5a | 0), Theme.SUCCESS, Theme.CYAN, Theme.ORANGE];
    this.menu.forEach((b, i) => { b.accent = accents[i]; b.textSize = 34; });
  }

  startRun() { Game.go(new RunScreen()); }

  enter() { Game.audio.music(Track.MENU); }

  layout() {
    const b = Game.bottom;
    this.settings.set(Game.W - 106, Game.top + 24, 84, 84);
    const rowH = 84; const gap = 14;
    const listTop = b - 150 - this.menu.length * (rowH + gap);
    this.menu.forEach((m, i) => m.set(90, listTop + i * (rowH + gap), Game.W - 180, rowH));
    this.play.set(130, listTop - 158, Game.W - 260, 128);
    const sw = 74;
    this.small.forEach((s, i) => s.set(Game.W / 2 - 1.5 * 150 + 75 - sw / 2 + i * 150, b - 128, sw, sw));
    const p = Game.profile;
    const n = p.claimableCount(today());
    this.menu[0].badge = n > 0 ? String(n) : null;
    this.menu[3].badge = '!';
    this.play.sub = !p.tutorialDone ? 'TUTORIAL FIRST' : Catalog.world(p.world).name.toUpperCase();
  }

  draw(c) {
    const t = this.t;
    MenuBackdrop.draw(c, { dim: 0.45 });
    const p = Game.profile;
    // player level (top-left)
    Theme.hudCard(c, 22, Game.top + 28, 300, Game.top + 104, { radius: 38 });
    Theme.fill.shader = new RadialGradient(62, Game.top + 60, 34, Theme.ORANGE, Theme.shade(Theme.ORANGE, 0.5), Shader.TileMode.CLAMP);
    c.drawCircle(62, Game.top + 66, 30, Theme.fill);
    Theme.fill.shader = null;
    Theme.drawText(c, String(p.playerLevel()), 62, Game.top + 78, 32, { color: Theme.TEXT, font: Theme.Font.TITLE });
    Theme.drawText(c, 'RUNNER LV', 104, Game.top + 60, 20, { color: Theme.TEXT_DIM, font: Theme.Font.HEAD, align: Paint.Align.LEFT });
    Theme.progressBar(c, 104, Game.top + 72, 176, 14, p.levelProgress(), { color: Theme.CYAN });
    Theme.coinBadge(c, Game.W - 300, Game.top + 40, 180, 56, p.coins);

    Logo.draw(c, Game.W / 2, Game.top + 250, 0.95, t);
    // best distance chip
    const chipY = Game.top + 370;
    Theme.hudCard(c, Game.W / 2 - 170, chipY, Game.W / 2 + 170, chipY + 56, { radius: 28, border: (0x88ffc531 | 0) });
    Icons.draw(c, Icon.TROPHY, Game.W / 2 - 132, chipY + 28, 32, { color: Theme.GOLD });
    Theme.drawText(c, `BEST  ${kfmt('%,d', p.bestDistance)} m`, Game.W / 2 + 16, chipY + 39, 30, { color: Theme.TEXT, font: Theme.Font.TITLE });

    // hero on a glowing platform
    const hero = Catalog.character(p.character);
    const ball = Catalog.ball(p.ball);
    const feet = this.play.y - 26;
    const u = Math.min(185, (feet - chipY - 80) / 1.95);
    this.drawShardBurst(c, Game.W / 2, feet - u * 1.1, u * 1.6);
    Textures.drawGlow(c, Game.W / 2, feet, 220, Theme.CYAN, 0.45);
    Theme.stroke.shader = null;
    Theme.stroke.strokeWidth = 3;
    Theme.stroke.color = Theme.withAlpha(Theme.CYAN, 0.7);
    const rr = new RectF(Game.W / 2 - 150, feet - 22, Game.W / 2 + 150, feet + 22);
    c.drawOval(rr, Theme.stroke);
    RunnerArt.drawFront(c, Game.W / 2, feet, u, hero, t, { pose: Pose.IDLE, ballLight: ball.light, ballDark: ball.dark });
    Theme.drawText(c, hero.name.toUpperCase(), Game.W / 2 + 175, feet - u * 1.5, 30, { color: Theme.withAlpha(Theme.TEXT, 0.9), font: Theme.Font.TITLE, skew: -0.15 });
    this.drawWidgets(c);
    this.drawOverlays(c);
  }

  /** Radiating blue glass shards behind the hero, like the key art. */
  drawShardBurst(c, cx, cy, r) {
    const t = this.t;
    Textures.drawGlow(c, cx, cy, r * 1.1, Theme.CYAN, 0.35);
    const path = new Path();
    for (let i = 0; i < 14; i++) {
      const ang = i * (Math.PI * 2 / 14) + 0.2 + Math.sin(t * 0.6 + i) * 0.04;
      const d0 = r * (0.55 + (i * 37 % 10) * 0.03);
      const d1 = d0 + r * (0.25 + (i * 53 % 7) * 0.05);
      const w = 0.07 + (i % 3) * 0.03;
      path.reset();
      path.moveTo(cx + Math.cos(ang) * d0, cy + Math.sin(ang) * d0);
      path.lineTo(cx + Math.cos(ang + w) * (d0 + d1) / 2, cy + Math.sin(ang + w) * (d0 + d1) / 2);
      path.lineTo(cx + Math.cos(ang) * d1, cy + Math.sin(ang) * d1);
      path.lineTo(cx + Math.cos(ang - w) * (d0 + d1) / 2, cy + Math.sin(ang - w) * (d0 + d1) / 2);
      path.close();
      Theme.fill.shader = null;
      Theme.fill.color = Theme.withAlpha((0xff7fe8ff | 0), 0.35);
      c.drawPath(path, Theme.fill);
      Theme.stroke.shader = null;
      Theme.stroke.strokeWidth = 2;
      Theme.stroke.color = Theme.withAlpha((0xffcff8ff | 0), 0.8);
      c.drawPath(path, Theme.stroke);
    }
  }

  /** On Android back from Home sent the app to the background; on the web it does nothing. */
  back() {}
}
