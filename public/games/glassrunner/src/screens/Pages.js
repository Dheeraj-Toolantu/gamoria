// Port of screens/Pages.kt: results, how-to-play, worlds, characters, ball workshop,
// upgrades, missions, shop and settings pages.
import { LinearGradient, Paint, Path, RectF, Shader } from '../gfx.js';
import { Sfx } from '../audio/Audio.js';
import { Catalog, Effects, Missions, Upgrade } from '../core/Defs.js';
import { Profile, today } from '../data/Save.js';
import { Game, easeOutBack, easeInOut } from '../engine/Engine.js';
import { ConfirmOverlay, InfoOverlay } from '../game/Overlays.js';
import { RunScreen } from '../game/RunScreen.js';
import { Pose, RunnerArt } from '../render/RunnerArt.js';
import { Textures } from '../render/Textures.js';
import { Button, ButtonStyle, Toggle } from '../ui/Widgets.js';
import { Icon, Icons } from '../ui/Icons.js';
import { Theme } from '../ui/Theme.js';
import { atLeast, atMost, clamp, idiv, kfmt, toInt } from '../kt.js';
import { PageScreen } from './Common.js';
import { HomeScreen } from './Home.js';

function buy(price, onDone) {
  const p = Game.profile;
  if (p.coins < price) { Game.audio.play(Sfx.INVALID); return false; }
  p.coins -= price;
  onDone();
  Game.save();
  Game.audio.play(Sfx.PURCHASE);
  Game.audio.haptic(20);
  return true;
}

// ====================================================================== results
export class ResultsScreen extends PageScreen {
  constructor(rec, worldId) {
    super('RUN RESULTS');
    this.rec = rec;
    this.worldId = worldId;
    this.retry = new Button({ label: 'RUN AGAIN', icon: Icon.REPLAY, style: ButtonStyle.PRIMARY, onClick: () => Game.go(new RunScreen({ tutorial: false, worldId: this.worldId })) });
    this.home = new Button({ label: 'HOME', icon: Icon.HOME, style: ButtonStyle.SECONDARY, onClick: () => Game.go(new HomeScreen()) });
    this.widgets.push(this.retry, this.home); this.retry.pulse = true;
  }

  get showCoins() { return true; }

  layoutPage() {
    this.retry.set(60, Game.bottom - 150, Game.W - 320, 112);
    this.home.set(Game.W - 240, Game.bottom - 150, 180, 112);
  }

  drawPage(c) {
    const t = this.t;
    const rec = this.rec;
    const s = rec.stats;
    let y = this.contentTop + 10;
    const pop = t < 0.5 ? easeOutBack(t / 0.5) : 1;
    Theme.panel(c, 40, y, Game.W - 40, y + 230, { radius: 30 });
    Theme.drawText(c, 'FINAL SCORE', Game.W / 2, y + 52, 26, { color: Theme.TEXT_DIM, font: Theme.Font.HEAD });
    Theme.drawPunch(c, kfmt('%,d', s.score), Game.W / 2, y + 150, 104 * pop, (0xffffffff | 0), (0xffb8e8ff | 0), { glow: Theme.CYAN, skew: 0 });
    const bestLine = rec.newBestScore ? 'NEW PERSONAL BEST!' : `Personal best  ${kfmt('%,d', Math.max(rec.prevBestScore, s.score))}`;
    Theme.drawText(c, bestLine, Game.W / 2, y + 200, 26, { color: rec.newBestScore ? Theme.GOLD : Theme.TEXT_DIM, font: Theme.Font.TITLE });
    y += 256;
    const rows = [
      [Icon.ROAD, `Distance  ${toInt(s.distance)} m`, `+${toInt(s.distance)}`],
      [Icon.GLASS, `Glass smashed  ${s.glass}`, `${s.reinforced} reinforced`],
      [Icon.COMBO, `Best combo  ${s.bestCombo}x`, rec.newBestCombo ? 'NEW BEST' : ''],
      [Icon.BOLT, `Near misses  ${s.nearMiss}`, `+${s.nearMiss * 30}`],
      [Icon.STAR, `Perfect moves  ${s.perfect}`, `+${s.perfect * 40}`],
      [Icon.CLOCK, `Survived  ${toInt(s.time)} s`, ''],
      [Icon.COIN, 'Coins earned', `+${s.coins}`],
    ];
    const rh = 64;
    Theme.panel(c, 40, y, Game.W - 40, y + rows.length * rh + 20, { radius: 26 });
    rows.forEach((r, i) => {
      const ry = y + 10 + i * rh;
      const appear = clamp((t - 0.2 - i * 0.07) / 0.25, 0, 1);
      Icons.draw(c, r[0], 92, ry + rh / 2, 34, { color: r[0] === Icon.COIN ? Theme.GOLD : Theme.CYAN, alpha: appear });
      Theme.drawText(c, r[1], 130, ry + rh / 2 + 10, 28, { color: Theme.TEXT, font: Theme.Font.HEAD, align: Paint.Align.LEFT, alpha: appear });
      Theme.drawText(c, r[2], Game.W - 70, ry + rh / 2 + 10, 28, { color: r[0] === Icon.COIN || r[2] === 'NEW BEST' ? Theme.GOLD : Theme.SUCCESS, font: Theme.Font.TITLE, align: Paint.Align.RIGHT, alpha: appear });
    });
    y += rows.length * rh + 44;
    const notes = [...rec.missionsCompleted.map((it) => `✔ ${it.text}`), ...rec.unlockedWorlds.map((it) => `World unlocked: ${it}`)];
    if (notes.length > 0) {
      const h = 56 + Math.min(4, notes.length) * 40;
      if (y + h < Game.bottom - 170) {
        Theme.panel(c, 40, y, Game.W - 40, y + h, { radius: 26, border: Theme.GOLD });
        Theme.drawText(c, 'UNLOCKED THIS RUN', Game.W / 2, y + 40, 24, { color: Theme.GOLD, font: Theme.Font.TITLE });
        notes.slice(0, 4).forEach((n, i) => Theme.drawText(c, n, Game.W / 2, y + 80 + i * 40, 25, { color: Theme.TEXT, font: Theme.Font.BODY_BOLD }));
      }
    }
  }
}

// ====================================================================== how to play
export class HowToScreen extends PageScreen {
  constructor() {
    super('HOW TO PLAY');
    this.practice = new Button({ label: 'PRACTICE RUN', icon: Icon.PLAY, style: ButtonStyle.PRIMARY, onClick: () => Game.go(new RunScreen({ tutorial: true })) });
    this.ok = new Button({ label: 'GOT IT', icon: Icon.CHECK, style: ButtonStyle.SECONDARY, onClick: () => Game.go(new HomeScreen()) });
    this.widgets.push(this.practice, this.ok);
  }

  layoutPage() {
    this.practice.set(60, Game.bottom - 150, Game.W - 340, 110);
    this.ok.set(Game.W - 260, Game.bottom - 150, 200, 110);
  }

  drawPage(c) {
    const contentTop = this.contentTop;
    const cards = [
      ['Swipe Up', 'to JUMP', 1],
      ['Swipe Down', 'to SLIDE', 2],
      ['Swipe Left / Right', 'to CHANGE LANE', 3],
      ['Tap on Glass', 'to SHOOT & BREAK', 0],
    ];
    const avail = Game.bottom - 180 - contentTop;
    const featH = 150;
    const ch = Math.min(170, (avail - 2 * featH - 70) / 4 - 18);
    cards.forEach((cd, i) => {
      const y = contentTop + i * (ch + 18);
      Theme.panel(c, 36, y, Game.W - 36, y + ch, { radius: 22, border: i === 3 ? Theme.ORANGE : Theme.BORDER });
      // square thumbnail
      const ts = ch - 20;
      Theme.gradientRect(c, 46, y + 10, 46 + ts, y + 10 + ts, 16, (0xff2a1660 | 0), (0xff0a0828 | 0));
      this.illustration(c, cd[2], 46 + ts / 2, y + 10 + ts / 2, ts * 0.44);
      const tx = 46 + ts + 28;
      Theme.drawText(c, cd[0], tx, y + ch * 0.44, 36, { color: Theme.TEXT, font: Theme.Font.TITLE, align: Paint.Align.LEFT });
      const kw = cd[1].startsWith('to ') ? cd[1].substring(3) : cd[1];
      const pre = 'to ';
      Theme.drawText(c, pre, tx, y + ch * 0.78, 32, { color: Theme.TEXT_DIM, font: Theme.Font.HEAD, align: Paint.Align.LEFT });
      Theme.drawText(c, kw, tx + Theme.textWidth(pre, 32, { font: Theme.Font.HEAD }), y + ch * 0.78, 36, { color: Theme.GOLD, font: Theme.Font.TITLE, align: Paint.Align.LEFT, outline: 0x66000000, outlineW: 3 });
    });
    // feature cards
    const fy = contentTop + 4 * (ch + 18) + 20;
    Theme.drawText(c, "WHAT YOU'LL MEET", Game.W / 2, fy + 8, 26, { color: Theme.TEXT_DIM, font: Theme.Font.HEAD });
    const feats = [
      ['Glass Break', Icon.GLASS], ['Slow-Mo Combo', Icon.HOURGLASS], ['Jump Vehicles', Icon.UP], ['Slide Barriers', Icon.DOWN],
      ['Damaged Road', Icon.ROAD], ['Collect Coins', Icon.COIN], ['Power-Ups', Icon.BOLT], ['Boss Glass', Icon.CROWN],
    ];
    const cols = [Theme.CYAN, Theme.ORANGE, Theme.SUCCESS, (0xffff4a5a | 0), (0xffff7a1a | 0), Theme.GOLD, (0xffb46bff | 0), (0xffff4ae0 | 0)];
    const fw = (Game.W - 72 - 3 * 10) / 4;
    feats.forEach((f, i) => {
      const x = 36 + (i % 4) * (fw + 10);
      const y = fy + 26 + idiv(i, 4) * (featH + 10);
      Theme.panel(c, x, y, x + fw, y + featH, { radius: 18, border: Theme.withAlpha(cols[i], 0.8) });
      Textures.drawGlow(c, x + fw / 2, y + featH * 0.4, fw * 0.4, cols[i], 0.3);
      Icons.draw(c, f[1], x + fw / 2, y + featH * 0.4, 58, { color: cols[i] });
      Theme.drawText(c, f[0], x + fw / 2, y + featH - 20, 17, { color: Theme.TEXT, font: Theme.Font.BODY_BOLD });
    });
  }

  illustration(c, kind, cx, cy, r) {
    Theme.fill.shader = null;
    Theme.fill.color = (0xff0a1030 | 0);
    c.drawCircle(cx, cy, r, Theme.fill);
    Textures.drawGlow(c, cx, cy, r * 1.2, kind === 0 ? Theme.ORANGE : Theme.CYAN, 0.35);
    const ph = (this.t * 0.9) % 1;
    if (kind === 0) {
      // glass pane with impact
      const pr = new RectF(cx - r * 0.5, cy - r * 0.6, cx + r * 0.5, cy + r * 0.6);
      Theme.gradientRect(c, pr.left, pr.top, pr.right, pr.bottom, 6, (0xaa9af4ff | 0), 0x5529b8ff);
      Theme.stroke.shader = null; Theme.stroke.strokeWidth = 2; Theme.stroke.color = (0xffffffff | 0);
      c.drawRect(pr, Theme.stroke);
      if (ph > 0.35) {
        for (let q = 0; q < 6; q++) {
          const a = q * 1.05;
          c.drawLine(cx, cy, cx + Math.cos(a) * r * 0.45, cy + Math.sin(a) * r * 0.5, Theme.stroke);
        }
      }
      Theme.stroke.color = Theme.withAlpha(Theme.ORANGE, 1 - ph);
      Theme.stroke.strokeWidth = 4;
      c.drawCircle(cx, cy, r * 0.2 + ph * r * 0.5, Theme.stroke);
      Icons.draw(c, Icon.TAP, cx + r * 0.3, cy + r * 0.45, r * 0.7, { color: (0xffffffff | 0) });
    } else {
      const [dx, dy] = kind === 1 ? [0, -1] : kind === 2 ? [0, 1] : [1, 0];
      const k = easeInOut(ph);
      Theme.stroke.shader = null;
      Theme.stroke.strokeWidth = 8;
      Theme.stroke.color = Theme.withAlpha(Theme.CYAN, 0.8 * (1 - ph));
      const sx = cx - dx * r * 0.55; const sy = cy - dy * r * 0.55;
      c.drawLine(sx, sy, sx + dx * r * 1.1 * k, sy + dy * r * 1.1 * k, Theme.stroke);
      if (kind === 3) {
        Icons.draw(c, Icon.LEFT, cx - r * 0.55, cy - r * 0.5, r * 0.45, { color: Theme.CYAN });
        Icons.draw(c, Icon.RIGHT, cx + r * 0.55, cy - r * 0.5, r * 0.45, { color: Theme.CYAN });
      } else Icons.draw(c, kind === 1 ? Icon.UP : Icon.DOWN, cx, cy - dy * r * 0.62, r * 0.45, { color: Theme.CYAN });
      Icons.draw(c, Icon.TAP, sx + dx * r * 1.1 * k, sy + dy * r * 1.1 * k + r * 0.2, r * 0.7, { color: (0xffffffff | 0) });
    }
  }
}

// ====================================================================== worlds
export class WorldScreen extends PageScreen {
  constructor() {
    super('WORLD SELECT');
    this.cards = Catalog.worlds.map((w) => new Button({ style: ButtonStyle.GHOST, onClick: () => this.pick(w.id) }));
    this.rect = new RectF();
    this.widgets.push(...this.cards);
  }

  pick(id) {
    const p = Game.profile;
    const w = Catalog.world(id);
    if (!p.worldUnlocked(id)) { Game.audio.play(Sfx.INVALID); this.toast(`Reach ${kfmt('%,d', w.unlockDistance)} m in one run`, { color: Theme.ALERT }); return; }
    p.world = id;
    Game.save();
    this.toast(`${w.name} selected`, { color: Theme.SUCCESS });
  }

  layoutPage() {
    const contentTop = this.contentTop;
    const avail = Game.bottom - 40 - contentTop;
    const ch = Math.min(230, (avail - 4 * 14) / 5);
    this.cards.forEach((b, i) => b.set(36, contentTop + i * (ch + 14), Game.W - 72, ch));
  }

  drawPage(c) {
    const p = Game.profile;
    const rect = this.rect;
    Catalog.worlds.forEach((w, i) => {
      const b = this.cards[i];
      const unlocked = p.worldUnlocked(w.id);
      const sel = p.world === w.id;
      const sc = b.pressed ? 0.97 : 1;
      c.save(); c.scale(sc, sc, b.x + b.w / 2, b.y + b.h / 2);
      Theme.panel(c, b.x, b.y, b.x + b.w, b.y + b.h, { radius: 24, border: sel ? Theme.GOLD : w.neonA, borderW: sel ? 4 : 2.5 });
      // backdrop preview
      c.save();
      rect.set(b.x + 6, b.y + 6, b.x + b.w - 6, b.y + b.h - 6);
      const clip = new Path();
      clip.addRoundRect(rect, 20, 20, Path.Direction.CW);
      c.clipPath(clip);
      const bmp = Textures.backdrop(w, Game.W, 520, 0.5);
      const bh = rect.width() * bmp.height / bmp.width;
      rect.set(b.x + 6, b.y + b.h - 6 - bh * 0.92, b.x + b.w - 6, b.y + b.h - 6 + bh * 0.08);
      Textures.bmpPaint.alpha = unlocked ? 255 : 110;
      c.drawBitmap(bmp, null, rect, Textures.bmpPaint);
      Textures.bmpPaint.alpha = 255;
      Theme.fill.shader = new LinearGradient(b.x, 0, b.x + b.w, 0, (0xe6050824 | 0), 0x00050824, Shader.TileMode.CLAMP);
      c.drawRect(b.x, b.y, b.x + b.w, b.y + b.h, Theme.fill);
      Theme.fill.shader = null;
      c.restore();
      Theme.drawText(c, w.name.toUpperCase(), b.x + 30, b.y + b.h * 0.42, 42, { color: unlocked ? Theme.TEXT : Theme.TEXT_DIM, font: Theme.Font.TITLE, align: Paint.Align.LEFT, skew: -0.12 });
      Theme.drawText(c, w.desc, b.x + 30, b.y + b.h * 0.42 + 36, 21, { color: Theme.TEXT_DIM, font: Theme.Font.BODY, align: Paint.Align.LEFT });
      if (sel) {
        Theme.roundRect(c, b.x + b.w - 190, b.y + b.h - 62, b.x + b.w - 22, b.y + b.h - 18, 22, Theme.GOLD);
        Theme.drawText(c, 'SELECTED', b.x + b.w - 106, b.y + b.h - 31, 24, { color: Theme.INK, font: Theme.Font.TITLE });
      } else if (!unlocked) {
        Icons.draw(c, Icon.LOCK, b.x + b.w - 60, b.y + 50, 44, { color: Theme.TEXT_DIM });
        Theme.drawText(c, `Reach ${kfmt('%,d', w.unlockDistance)} m`, b.x + b.w - 30, b.y + b.h - 30, 24, { color: Theme.ORANGE, font: Theme.Font.HEAD, align: Paint.Align.RIGHT });
      } else Theme.drawText(c, 'TAP TO SELECT', b.x + b.w - 30, b.y + b.h - 30, 22, { color: Theme.CYAN, font: Theme.Font.HEAD, align: Paint.Align.RIGHT });
      c.restore();
    });
  }
}

// ====================================================================== characters
export class CharactersScreen extends PageScreen {
  constructor() {
    super('RUNNERS');
    const n = () => Catalog.characters.length;
    this.idx = atLeast(Catalog.characters.findIndex((it) => it.id === Game.profile.character), 0);
    this.prev = new Button({ icon: Icon.LEFT, style: ButtonStyle.ROUND, onClick: () => { this.idx = (this.idx + n() - 1) % n(); this.refresh(); } });
    this.next = new Button({ icon: Icon.RIGHT, style: ButtonStyle.ROUND, onClick: () => { this.idx = (this.idx + 1) % n(); this.refresh(); } });
    this.action = new Button({ label: 'SELECT', icon: null, style: ButtonStyle.PRIMARY, onClick: () => this.act() });
    this.thumbs = Catalog.characters.map((_, i) => new Button({ style: ButtonStyle.TILE, onClick: () => { this.idx = i; this.refresh(); } }));
    this.widgets.push(this.prev, this.next, this.action); this.widgets.push(...this.thumbs); this.refresh();
  }

  act() {
    const d = Catalog.characters[this.idx];
    const p = Game.profile;
    if (p.ownedCharacters.has(d.id)) { p.character = d.id; Game.save(); this.toast(`${d.name} is ready to run!`, { color: Theme.SUCCESS }); }
    else if (buy(d.price, () => { p.ownedCharacters.add(d.id); p.character = d.id; })) this.toast(`Unlocked ${d.name}!`, { color: Theme.GOLD });
    else this.toast('Not enough coins', { color: Theme.ALERT });
    this.refresh();
  }

  refresh() {
    const d = Catalog.characters[this.idx];
    const p = Game.profile;
    const action = this.action;
    this.thumbs.forEach((b, i) => { b.selected = i === this.idx; b.accent = Catalog.characters[i].accent; });
    if (p.character === d.id) { action.label = 'SELECTED'; action.sub = null; action.enabled = false; action.style = ButtonStyle.SECONDARY; }
    else if (p.ownedCharacters.has(d.id)) { action.label = 'SELECT'; action.sub = null; action.enabled = true; action.style = ButtonStyle.GREEN; }
    else { action.label = `UNLOCK  ${kfmt('%,d', d.price)}`; action.icon = Icon.COIN; action.enabled = p.coins >= d.price; action.style = ButtonStyle.PRIMARY; }
    if (p.ownedCharacters.has(d.id)) action.icon = null;
  }

  layoutPage() {
    const b = Game.bottom;
    const tw = (Game.W - 60 - 4 * 10) / 5;
    this.thumbs.forEach((t, i) => t.set(30 + i * (tw + 10), b - 180, tw, 150));
    this.action.set(110, b - 320, Game.W - 220, 110);
    const midY = (this.contentTop + b - 340) / 2;
    this.prev.set(26, midY - 42, 84, 84);
    this.next.set(Game.W - 110, midY - 42, 84, 84);
  }

  drawPage(c) {
    const t = this.t;
    const contentTop = this.contentTop;
    const d = Catalog.characters[this.idx];
    const p = Game.profile;
    const feet = Game.bottom - 440;
    const u = Math.min(230, (feet - contentTop - 160) / 1.95);
    Textures.drawGlow(c, Game.W / 2, feet - u * 0.8, u * 1.6, d.accent, 0.4);
    Textures.drawGlow(c, Game.W / 2, feet, 220, d.jacket, 0.5);
    RunnerArt.drawFront(c, Game.W / 2, feet, u, d, t, { pose: p.character === d.id ? Pose.CHEER : Pose.IDLE });
    Theme.drawPunch(c, d.name.toUpperCase(), Game.W / 2, contentTop + 50, 64, (0xffffffff | 0), Theme.lerpColor(d.jacket, (0xffffffff | 0), 0.3), { glow: d.jacket });
    Theme.drawText(c, d.desc, Game.W / 2, contentTop + 92, 24, { color: Theme.TEXT_DIM, font: Theme.Font.BODY });
    if (!p.ownedCharacters.has(d.id)) Icons.draw(c, Icon.LOCK, Game.W / 2 + u * 0.6, feet - u * 1.7, 48, { color: Theme.TEXT_DIM });
    this.thumbs.forEach((b, i) => {
      const cd = Catalog.characters[i];
      const owned = p.ownedCharacters.has(cd.id);
      c.save();
      c.clipRect(b.x, b.y, b.x + b.w, b.y + b.h);
      RunnerArt.drawFront(c, b.x + b.w / 2, b.y + b.h + 60, 92, cd, 0, { pose: Pose.IDLE, alpha: owned ? 1 : 0.45 });
      c.restore();
      if (!owned) Icons.draw(c, Icon.LOCK, b.x + b.w - 24, b.y + 26, 26, { color: Theme.TEXT_DIM });
      if (p.character === cd.id) Icons.draw(c, Icon.CHECK, b.x + b.w - 24, b.y + 26, 26, { color: Theme.SUCCESS });
    });
  }
}

// ====================================================================== balls
export class BallsScreen extends PageScreen {
  constructor() {
    super('BALL WORKSHOP');
    this.idx = atLeast(Catalog.balls.findIndex((it) => it.id === Game.profile.ball), 0);
    this.tiles = Catalog.balls.map((_, i) => new Button({ style: ButtonStyle.TILE, onClick: () => { this.idx = i; this.refresh(); } }));
    this.action = new Button({ label: 'SELECT', icon: null, style: ButtonStyle.PRIMARY, onClick: () => this.act() });
    this.rect = new RectF();
    this.widgets.push(...this.tiles); this.widgets.push(this.action); this.refresh();
  }

  act() {
    const d = Catalog.balls[this.idx];
    const p = Game.profile;
    if (p.ownedBalls.has(d.id)) { p.ball = d.id; Game.save(); this.toast(`${d.name} loaded!`, { color: Theme.SUCCESS }); }
    else if (buy(d.price, () => { p.ownedBalls.add(d.id); p.ball = d.id; })) this.toast(`Unlocked ${d.name}!`, { color: Theme.GOLD });
    else this.toast('Not enough coins', { color: Theme.ALERT });
    this.refresh();
  }

  refresh() {
    const d = Catalog.balls[this.idx];
    const p = Game.profile;
    const action = this.action;
    this.tiles.forEach((b, i) => { b.selected = i === this.idx; b.accent = Catalog.balls[i].trail; });
    action.icon = null;
    if (p.ball === d.id) { action.label = 'EQUIPPED'; action.enabled = false; action.style = ButtonStyle.SECONDARY; }
    else if (p.ownedBalls.has(d.id)) { action.label = 'EQUIP'; action.enabled = true; action.style = ButtonStyle.GREEN; }
    else { action.label = `UNLOCK  ${kfmt('%,d', d.price)}`; action.icon = Icon.COIN; action.enabled = p.coins >= d.price; action.style = ButtonStyle.PRIMARY; }
  }

  layoutPage() {
    const b = Game.bottom;
    const tw = (Game.W - 60 - 2 * 14) / 3;
    this.tiles.forEach((t, i) => t.set(30 + (i % 3) * (tw + 14), b - 370 + idiv(i, 3) * 172, tw, 160));
    this.action.set(110, b - 510, Game.W - 220, 110);
  }

  drawPage(c) {
    const t = this.t;
    const contentTop = this.contentTop;
    const rect = this.rect;
    const d = Catalog.balls[this.idx];
    const p = Game.profile;
    const cy = (contentTop + Game.bottom - 530) / 2 + 30;
    const rad = Math.min(150, (Game.bottom - 530 - contentTop) * 0.3);
    // orbiting trail
    Theme.stroke.shader = null;
    for (let q = 0; q < 18; q++) {
      const a0 = t * 2.4 - q * 0.12;
      const a = 1 - q / 18;
      Theme.stroke.color = Theme.withAlpha(d.trail, 0.6 * a);
      Theme.stroke.strokeWidth = 18 * a;
      const r1 = rad * 1.45;
      c.drawLine(Game.W / 2 + Math.cos(a0) * r1, cy + Math.sin(a0) * r1 * 0.35, Game.W / 2 + Math.cos(a0 - 0.12) * r1, cy + Math.sin(a0 - 0.12) * r1 * 0.35, Theme.stroke);
    }
    Textures.drawGlow(c, Game.W / 2, cy, rad * 2.2, d.trail, 0.55);
    rect.set(Game.W / 2 - rad, cy - rad, Game.W / 2 + rad, cy + rad);
    c.drawBitmap(Textures.ball(d), null, rect, Textures.bmpPaint);
    Theme.drawPunch(c, d.name.toUpperCase(), Game.W / 2, contentTop + 40, 56, (0xffffffff | 0), Theme.lerpColor(d.trail, (0xffffffff | 0), 0.3), { glow: d.trail });
    Theme.drawText(c, d.desc, Game.W / 2, cy + rad + 70, 24, { color: Theme.TEXT_DIM, font: Theme.Font.BODY });
    this.tiles.forEach((b, i) => {
      const bd = Catalog.balls[i];
      const owned = p.ownedBalls.has(bd.id);
      const r = b.h * 0.24;
      rect.set(b.x + b.w / 2 - r, b.y + b.h * 0.38 - r, b.x + b.w / 2 + r, b.y + b.h * 0.38 + r);
      Textures.bmpPaint.alpha = owned ? 255 : 120;
      c.drawBitmap(Textures.ball(bd), null, rect, Textures.bmpPaint);
      Textures.bmpPaint.alpha = 255;
      const lbl = p.ball === bd.id ? 'EQUIPPED' : owned ? bd.name : kfmt('%,d', bd.price);
      Theme.drawText(c, lbl, b.x + b.w / 2, b.y + b.h - 20, 22, { color: owned ? Theme.TEXT : Theme.GOLD, font: Theme.Font.HEAD });
      if (!owned) Icons.draw(c, Icon.LOCK, b.x + b.w - 24, b.y + 26, 24, { color: Theme.TEXT_DIM });
    });
  }
}

// ====================================================================== upgrades
export class UpgradesScreen extends PageScreen {
  constructor() {
    super('UPGRADES');
    this.buttons = Upgrade.values().map((u) => new Button({ label: '', icon: null, style: ButtonStyle.PRIMARY, onClick: () => this.up(u) }));
    this.icons = new Map([[Upgrade.BALL_POWER, Icon.BALL], [Upgrade.COMBO_TIME, Icon.COMBO], [Upgrade.MAGNET_RANGE, Icon.MAGNET], [Upgrade.SHIELD_TIME, Icon.SHIELD]]);
    this.widgets.push(...this.buttons); this.refresh();
  }

  up(u) {
    const p = Game.profile;
    const lvl = p.level(u);
    if (lvl >= u.maxLevel) return;
    if (buy(u.cost(lvl), () => { p.upgrades.set(u.name, lvl + 1); })) this.toast(`${u.label} → level ${lvl + 1}`, { color: Theme.SUCCESS });
    else this.toast('Not enough coins', { color: Theme.ALERT });
    this.refresh();
  }

  refresh() {
    const p = Game.profile;
    Upgrade.values().forEach((u, i) => {
      const lvl = p.level(u);
      const b = this.buttons[i];
      if (lvl >= u.maxLevel) { b.label = 'MAX'; b.icon = null; b.enabled = false; b.style = ButtonStyle.SECONDARY; }
      else { b.label = kfmt('%,d', u.cost(lvl)); b.icon = Icon.COIN; b.enabled = p.coins >= u.cost(lvl); b.style = ButtonStyle.PRIMARY; }
      b.textSize = 30;
    });
  }

  rowH() { return Math.min(250, (Game.bottom - 40 - this.contentTop - 3 * 16) / 4); }

  layoutPage() {
    const h = this.rowH();
    this.buttons.forEach((b, i) => b.set(Game.W - 250, this.contentTop + i * (h + 16) + h - 92, 200, 72));
  }

  effect(u, lvl) {
    switch (u) {
      case Upgrade.BALL_POWER: return `${kfmt('%.2f', Effects.ballDamage(lvl))} dmg per ball`;
      case Upgrade.COMBO_TIME: return `${kfmt('%.1f', Effects.comboWindow(lvl))} s combo window`;
      case Upgrade.MAGNET_RANGE: return `${kfmt('%.1f', Effects.magnetDuration(lvl))} s magnet · ${kfmt('%.1f', Effects.pickupRadius(lvl))} m reach`;
      case Upgrade.SHIELD_TIME: return `${kfmt('%.0f', Effects.shieldDuration(lvl))} s shield`;
    }
    return '';
  }

  drawPage(c) {
    const p = Game.profile;
    const h = this.rowH();
    Upgrade.values().forEach((u, i) => {
      const y = this.contentTop + i * (h + 16);
      const lvl = p.level(u);
      Theme.panel(c, 30, y, Game.W - 30, y + h, { radius: 26 });
      Textures.drawGlow(c, 100, y + 70, 70, Theme.CYAN, 0.35);
      Icons.draw(c, this.icons.get(u), 100, y + 70, 64, { color: Theme.CYAN });
      Theme.drawText(c, u.label.toUpperCase(), 160, y + 58, 36, { color: Theme.TEXT, font: Theme.Font.TITLE, align: Paint.Align.LEFT, skew: -0.1 });
      Theme.drawText(c, this.effect(u, lvl), 160, y + 92, 22, { color: Theme.SUCCESS, font: Theme.Font.BODY_BOLD, align: Paint.Align.LEFT });
      Theme.drawWrapped(c, u.desc, 160, y + 128, 21, Game.W - 230, { color: Theme.TEXT_DIM, font: Theme.Font.BODY, align: Paint.Align.LEFT });
      for (let q = 0; q < u.maxLevel; q++) {
        const px = 60 + q * 52;
        Theme.roundRect(c, px, y + h - 56, px + 44, y + h - 34, 8, q < lvl ? Theme.CYAN : (0xff1e2a5a | 0));
      }
      Theme.drawText(c, `LV ${lvl}/${u.maxLevel}`, 60 + u.maxLevel * 52 + 10, y + h - 37, 22, { color: Theme.TEXT_DIM, font: Theme.Font.HEAD, align: Paint.Align.LEFT });
    });
  }
}

// ====================================================================== missions
export class MissionsScreen extends PageScreen {
  constructor() {
    super('MISSIONS');
    this.tab = 0;
    this.tabs = ['DAILY', 'MILESTONES', 'ACHIEVE'].map((s, i) => new Button({ label: s, icon: null, style: ButtonStyle.SECONDARY, onClick: () => { this.tab = i; this.refresh(); } }));
    this.claims = Array.from({ length: 8 }, (_, i) => new Button({ label: 'CLAIM', icon: null, style: ButtonStyle.GREEN, onClick: () => this.claim(i) }));
    this.list = [];
    this.widgets.push(...this.tabs); this.widgets.push(...this.claims); Game.profile.ensureDaily(today()); this.refresh();
  }

  value(m) {
    const p = Game.profile;
    switch (this.tab) { case 0: return p.dailyValue(m); case 1: return p.milestoneValue(m); default: return p.achievementValue(m); }
  }

  claimed(m) { return this.tab === 0 ? Game.profile.dailyClaimed.has(m.id) : Game.profile.claimed.has(m.id); }

  claim(i) {
    const m = this.list[i] ?? null;
    if (m == null) return;
    if (this.claimed(m) || this.value(m) < m.target) return;
    const p = Game.profile;
    if (this.tab === 0) p.dailyClaimed.add(m.id); else p.claimed.add(m.id);
    p.coins += m.reward;
    Game.save();
    Game.audio.play(Sfx.PURCHASE);
    this.toast(`+${m.reward} coins`, { color: Theme.GOLD });
    this.refresh();
  }

  refresh() {
    switch (this.tab) {
      case 0: this.list = Missions.daily(today()); break;
      case 1: this.list = Missions.milestones; break;
      default: this.list = Missions.achievements;
    }
    this.tabs.forEach((b, i) => { b.selected = i === this.tab; b.textSize = 26; });
    this.layoutPage();
  }

  rowH() { return Math.min(120, (Game.bottom - 40 - this.contentTop - 100 - 7 * 10) / 8); }

  layoutPage() {
    const contentTop = this.contentTop;
    const tw = (Game.W - 60 - 20) / 3;
    this.tabs.forEach((b, i) => b.set(30 + i * (tw + 10), contentTop, tw, 72));
    const h = this.tab === 0 ? 150 : this.rowH();
    this.claims.forEach((b, i) => {
      const m = this.list[i] ?? null;
      b.visible = m != null && !this.claimed(m) && this.value(m) >= m.target;
      b.set(Game.W - 200, contentTop + 100 + i * (h + 10) + (h - 60) / 2, 160, 60);
      b.textSize = 26;
    });
  }

  drawPage(c) {
    const contentTop = this.contentTop;
    const tab = this.tab;
    const h = tab === 0 ? 150 : this.rowH();
    if (tab === 0) Theme.drawText(c, 'Optional daily goals · refresh at midnight', Game.W / 2, contentTop + 100 + 3 * (h + 10) + 40, 22, { color: Theme.TEXT_DIM, font: Theme.Font.BODY });
    this.list.forEach((m, i) => {
      const y = contentTop + 100 + i * (h + 10);
      const v = atMost(this.value(m), m.target);
      const done = v >= m.target;
      const cl = this.claimed(m);
      Theme.panel(c, 30, y, Game.W - 30, y + h, { radius: 20, border: cl ? (0xff2a5a4a | 0) : done ? Theme.SUCCESS : Theme.BORDER, borderW: 2 });
      const ic = tab === 2 ? Icon.TROPHY : tab === 1 ? Icon.ROAD : Icon.CALENDAR;
      Icons.draw(c, cl ? Icon.CHECK : ic, 76, y + h / 2, h * 0.38, { color: cl ? Theme.SUCCESS : done ? Theme.GOLD : Theme.CYAN });
      Theme.drawText(c, m.text, 116, y + h * 0.4, Math.min(28, h * 0.27), { color: cl ? Theme.TEXT_DIM : Theme.TEXT, font: Theme.Font.HEAD, align: Paint.Align.LEFT });
      Theme.progressBar(c, 116, y + h * 0.55, Game.W - 380, Math.min(16, h * 0.14), v / m.target, { color: done ? Theme.SUCCESS : Theme.CYAN });
      Theme.drawText(c, `${v}/${m.target}`, 116, y + h * 0.9, Math.min(20, h * 0.2), { color: Theme.TEXT_DIM, font: Theme.Font.BODY_BOLD, align: Paint.Align.LEFT });
      if (!this.claims[i].visible) {
        Theme.coin(c, Game.W - 160, y + h / 2, Math.min(16, h * 0.15));
        Theme.drawText(c, cl ? 'DONE' : `+${m.reward}`, Game.W - 60, y + h / 2 + 9, Math.min(26, h * 0.24), { color: cl ? Theme.TEXT_DIM : Theme.GOLD, font: Theme.Font.TITLE, align: Paint.Align.RIGHT });
      }
    });
  }
}

// ====================================================================== shop
class Item {
  constructor(key, name, desc, price, icon, color) {
    this.key = key; this.name = name; this.desc = desc; this.price = price; this.icon = icon; this.color = color;
  }
}

export class ShopScreen extends PageScreen {
  constructor() {
    super('SHOP');
    this.items = [
      new Item('shield', 'Starting Shield', 'Begin your next run protected from one crash.', 300, Icon.SHIELD, (0xff29e6ff | 0)),
      new Item('magnet', 'Starting Magnet', 'Pull in every coin for the first seconds.', 250, Icon.MAGNET, (0xffff3b5c | 0)),
      new Item('multi', 'Starting Multi-Ball', 'Each throw launches three balls at the start.', 350, Icon.MULTI, (0xffffc531 | 0)),
    ];
    this.gift = new Button({ label: 'CLAIM', icon: Icon.GIFT, style: ButtonStyle.GREEN, onClick: () => this.claimGift() });
    this.buys = this.items.map((it) => new Button({ label: kfmt('%,d', it.price), icon: Icon.COIN, style: ButtonStyle.PRIMARY, onClick: () => this.purchase(it) }));
    this.widgets.push(this.gift); this.widgets.push(...this.buys); this.refresh();
  }

  claimGift() {
    const p = Game.profile;
    if (p.giftDay === today()) return;
    p.giftDay = today();
    p.coins += 100;
    Game.save();
    Game.audio.play(Sfx.PURCHASE);
    this.toast('+100 free coins!', { color: Theme.GOLD });
    this.refresh();
  }

  purchase(it) {
    const p = Game.profile;
    if (buy(it.price, () => { p.boosts.set(it.key, (p.boosts.get(it.key) ?? 0) + 1); })) this.toast(`${it.name} armed for your next run`, { color: Theme.SUCCESS });
    else this.toast('Not enough coins', { color: Theme.ALERT });
    this.refresh();
  }

  refresh() {
    const p = Game.profile;
    const got = p.giftDay === today();
    this.gift.enabled = !got;
    this.gift.label = got ? 'CLAIMED' : 'CLAIM';
    this.items.forEach((it, i) => { this.buys[i].enabled = p.coins >= it.price; this.buys[i].textSize = 28; });
  }

  rowH() { return Math.min(190, (Game.bottom - 140 - this.contentTop - 220 - 2 * 14) / 3); }

  layoutPage() {
    const contentTop = this.contentTop;
    this.gift.set(Game.W - 250, contentTop + 110, 200, 76);
    const h = this.rowH();
    this.buys.forEach((b, i) => b.set(Game.W - 250, contentTop + 240 + i * (h + 14) + (h - 76) / 2, 200, 76));
  }

  drawPage(c) {
    const contentTop = this.contentTop;
    const p = Game.profile;
    Theme.panel(c, 30, contentTop, Game.W - 30, contentTop + 216, { radius: 26, border: Theme.GOLD });
    Textures.drawGlow(c, 110, contentTop + 108, 90, Theme.GOLD, 0.5);
    Icons.draw(c, Icon.GIFT, 110, contentTop + 108, 84, { color: Theme.GOLD });
    Theme.drawText(c, 'FREE DAILY GIFT', 180, contentTop + 82, 36, { color: Theme.TEXT, font: Theme.Font.TITLE, align: Paint.Align.LEFT });
    Theme.drawText(c, '100 coins every day', 180, contentTop + 120, 24, { color: Theme.TEXT_DIM, font: Theme.Font.BODY, align: Paint.Align.LEFT });
    const h = this.rowH();
    this.items.forEach((it, i) => {
      const y = contentTop + 240 + i * (h + 14);
      Theme.panel(c, 30, y, Game.W - 30, y + h, { radius: 24, border: it.color });
      Textures.drawGlow(c, 100, y + h / 2, 70, it.color, 0.4);
      Icons.draw(c, it.icon, 100, y + h / 2, 62, { color: it.color });
      Theme.drawText(c, it.name.toUpperCase(), 160, y + h * 0.36, 30, { color: Theme.TEXT, font: Theme.Font.TITLE, align: Paint.Align.LEFT });
      Theme.drawWrapped(c, it.desc, 160, y + h * 0.56, 20, Game.W - 450, { color: Theme.TEXT_DIM, font: Theme.Font.BODY, align: Paint.Align.LEFT });
      const owned = p.boosts.get(it.key) ?? 0;
      if (owned > 0) Theme.drawText(c, `Armed ×${owned}`, 160, y + h - 18, 21, { color: Theme.SUCCESS, font: Theme.Font.BODY_BOLD, align: Paint.Align.LEFT });
    });
    Theme.drawText(c, 'Everything is bought with coins earned in-game. No real money.', Game.W / 2, Game.bottom - 40, 21, { color: Theme.TEXT_DIM, font: Theme.Font.BODY });
  }
}

// ====================================================================== settings
export class SettingsScreen extends PageScreen {
  constructor() {
    super('SETTINGS');
    const p = this.p;
    const withSub = (tg, sub) => { tg.sub = sub; return tg; };
    this.toggles = [
      new Toggle('Music', Icon.MUSIC, p.music, (it) => { this.p.music = it; this.apply(); }),
      new Toggle('Sound effects', Icon.SOUND, p.sfx, (it) => { this.p.sfx = it; this.apply(); }),
      new Toggle('Haptics', Icon.VIBRATE, p.haptics, (it) => { this.p.haptics = it; this.apply(); }),
      withSub(new Toggle('Reduced effects', Icon.EYE, p.reducedFx, (it) => { this.p.reducedFx = it; this.apply(); }), 'Fewer shards, particles and speed lines'),
      withSub(new Toggle('Reduced camera motion', Icon.CAMERA, p.reducedCamera, (it) => { this.p.reducedCamera = it; this.apply(); }), 'Less shake, tilt and zoom'),
      withSub(new Toggle('QA debug overlay', Icon.BUG, p.debug, (it) => { this.p.debug = it; this.apply(); }), 'Speed, tier, pattern, lanes, FPS'),
    ];
    this.tutorialB = new Button({ label: 'REPLAY TUTORIAL', icon: Icon.BOOK, style: ButtonStyle.SECONDARY, onClick: () => Game.go(new RunScreen({ tutorial: true })) });
    this.aboutB = new Button({
      label: 'ABOUT & PRIVACY', icon: Icon.INFO, style: ButtonStyle.SECONDARY, onClick: () => {
        this.overlays.push(new InfoOverlay('ABOUT', [
          'Glass Breaker — a neon endless runner. Smash glass, dodge traffic and chase combos.',
          'Privacy: no account, no ads and no tracking in the game. Progress is stored only in this browser. When played on Gamoria, your final score is sent to the site for your profile and leaderboards.',
          'No real-money purchases: everything is earned by playing.',
          'Version 1.0',
        ]));
      },
    });
    this.resetB = new Button({
      label: 'RESET PROGRESS', icon: Icon.TRASH, style: ButtonStyle.GHOST, onClick: () => {
        this.overlays.push(new ConfirmOverlay('RESET?', 'This erases coins, unlocks, upgrades and records on this device.', 'RESET', () => {
          Game.saves.wipe();
          Game.profile = new Profile();
          Game.save();
          Game.applySettings();
          Game.go(new HomeScreen());
        }));
      },
    });
    this.widgets.push(...this.toggles); this.widgets.push(this.tutorialB, this.aboutB, this.resetB);
  }

  get p() { return Game.profile; }

  apply() {
    Game.applySettings();
    Game.save();
  }

  layoutPage() {
    const contentTop = this.contentTop;
    const h = Math.min(100, (Game.bottom - contentTop - 330) / 6 - 10);
    this.toggles.forEach((tg, i) => tg.set(30, contentTop + i * (h + 10), Game.W - 60, h));
    const y = contentTop + 6 * (h + 10) + 10;
    this.tutorialB.set(30, y, (Game.W - 70) / 2, 90);
    this.aboutB.set(40 + (Game.W - 70) / 2, y, (Game.W - 70) / 2, 90);
    this.tutorialB.textSize = 25; this.aboutB.textSize = 25;
    this.resetB.set(Game.W / 2 - 170, y + 120, 340, 70);
    this.resetB.textSize = 26;
    this.resetB.iconColor = Theme.ALERT;
  }

  drawPage(c) {}
}
