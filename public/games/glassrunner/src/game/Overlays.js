// Port of game/Overlays.kt: pause menu, game over card and generic dialogs.
import { Sfx } from '../audio/Audio.js';
import { Game, Overlay } from '../engine/Engine.js';
import { HomeScreen } from '../screens/Home.js';
import { ResultsScreen } from '../screens/Pages.js';
import { Button, ButtonStyle, Toggle } from '../ui/Widgets.js';
import { Icon, Icons } from '../ui/Icons.js';
import { Theme } from '../ui/Theme.js';
import { kfmt, toInt } from '../kt.js';

export class PauseOverlay extends Overlay {
  constructor(run) {
    super();
    this.run = run;
    this.resumeB = new Button({ label: 'RESUME', icon: Icon.PLAY, style: ButtonStyle.PRIMARY, onClick: () => { this.close(); this.run.resume(); } });
    this.restartB = new Button({ label: 'RESTART', icon: Icon.REPLAY, style: ButtonStyle.SECONDARY, onClick: () => { this.close(); this.run.restart(); } });
    this.homeB = new Button({ label: 'QUIT TO HOME', icon: Icon.HOME, style: ButtonStyle.GHOST, onClick: () => { this.close(); Game.go(new HomeScreen()); } });
    this.music = new Toggle('Music', Icon.MUSIC, Game.profile.music, (it) => { Game.profile.music = it; Game.applySettings(); Game.save(); });
    this.sfx = new Toggle('Sound effects', Icon.SOUND, Game.profile.sfx, (it) => { Game.profile.sfx = it; Game.applySettings(); Game.save(); });
    this.haptics = new Toggle('Haptics', Icon.VIBRATE, Game.profile.haptics, (it) => { Game.profile.haptics = it; Game.applySettings(); Game.save(); });

    const l = 100; const w = Game.W - 200;
    const top = this.top;
    this.resumeB.set(l, top + 200, w, 104);
    this.restartB.set(l, top + 320, w, 88);
    this.music.set(l, top + 430, w, 84);
    this.sfx.set(l, top + 524, w, 84);
    this.haptics.set(l, top + 618, w, 84);
    this.homeB.set(l, top + 730, w, 76);
    this.widgets.push(this.resumeB, this.restartB, this.music, this.sfx, this.haptics, this.homeB);
  }

  get top() { return Game.H / 2 - 430; }

  back() { this.close(); this.run.resume(); }

  draw(c) {
    const s = this.popScale();
    const top = this.top;
    c.save();
    c.scale(s, s, Game.W / 2, Game.H / 2);
    Theme.panel(c, 70, top, Game.W - 70, top + 850, { radius: 34, alpha: this.anim });
    Theme.drawPunch(c, 'PAUSED', Game.W / 2, top + 100, 78, (0xFFFFFFFF | 0), (0xFF8FE9FF | 0), { glow: Theme.CYAN, alpha: this.anim });
    const st = this.run.sim.stats;
    Theme.drawText(c, `${toInt(st.distance)} m   ·   ${kfmt('%,d', st.score)} pts   ·   ${st.glass} glass`, Game.W / 2, top + 152, 24, { color: Theme.TEXT_DIM, font: Theme.Font.HEAD, alpha: this.anim });
    this.drawWidgets(c, { alpha: this.anim });
    c.restore();
  }
}

export class GameOverOverlay extends Overlay {
  constructor(run, rec) {
    super();
    this.run = run;
    this.rec = rec;
    this.contB = new Button({ label: 'CONTINUE', icon: Icon.NEXT, style: ButtonStyle.PRIMARY, onClick: () => Game.go(new ResultsScreen(this.rec, this.run.r.world.id)) });
    this.retryB = new Button({ label: 'RESTART', icon: Icon.REPLAY, style: ButtonStyle.SECONDARY, onClick: () => this.run.restart() });
    this.homeB = new Button({ label: 'HOME', icon: Icon.HOME, style: ButtonStyle.GHOST, onClick: () => Game.go(new HomeScreen()) });
    this.t = 0;

    const top = this.top;
    this.contB.set(90, top + 700, Game.W - 180, 108);
    this.retryB.set(90, top + 825, (Game.W - 200) / 2, 86);
    this.homeB.set(110 + (Game.W - 200) / 2, top + 825, (Game.W - 200) / 2, 86);
    this.widgets.push(this.contB, this.retryB, this.homeB);
    this.contB.pulse = true;
    Game.audio.play(rec.newBestDistance || rec.newBestScore ? Sfx.BEST : Sfx.GAMEOVER);
  }

  get dim() { return 0.55; }
  get top() { return Game.H / 2 - 470; }

  update(dt) { super.update(dt); this.t += dt; }
  back() { Game.go(new ResultsScreen(this.rec, this.run.r.world.id)); }

  draw(c) {
    const s = this.popScale();
    const top = this.top;
    c.save();
    c.scale(s, s, Game.W / 2, Game.H / 2);
    const a = this.anim;
    Theme.panel(c, 50, top, Game.W - 50, top + 670, { radius: 34, border: Theme.ORANGE, alpha: a });
    Theme.drawPunch(c, 'CRASHED!', Game.W / 2, top + 105, 96, (0xFFFFE0C0 | 0), Theme.RED, { glow: Theme.ORANGE, alpha: a });
    // crash reason / tip
    const tip = this.run.crashTip;
    if (tip != null) {
      Theme.roundRect(c, 90, top + 140, Game.W - 90, top + 214, 20, Theme.withAlpha((0xFF0A0F2E | 0), a));
      const ts = Theme.textWidth(tip, 25, { font: Theme.Font.BODY_BOLD }) > Game.W - 260 ? 21 : 25;
      const tw = Theme.textWidth(tip, ts, { font: Theme.Font.BODY_BOLD });
      const x0 = Game.W / 2 - (tw + 48) / 2;
      Icons.draw(c, Icon.INFO, x0 + 18, top + 177, 34, { color: Theme.CYAN, alpha: a });
      Theme.drawText(c, tip, x0 + 48 + tw / 2, top + 186, ts, { color: Theme.TEXT, font: Theme.Font.BODY_BOLD, alpha: a });
    }
    const st = this.rec.stats;
    Theme.drawText(c, 'SCORE', Game.W / 2, top + 270, 26, { color: Theme.TEXT_DIM, font: Theme.Font.HEAD, alpha: a });
    Theme.drawPunch(c, kfmt('%,d', st.score), Game.W / 2, top + 360, 96, (0xFFFFFFFF | 0), (0xFFB8E8FF | 0), { glow: Theme.CYAN, alpha: a, skew: 0 });
    if (this.rec.newBestScore || this.rec.newBestDistance) {
      const pulse = 1 + 0.06 * Math.sin(this.t * 6);
      c.save(); c.rotate(-6, Game.W - 150, top + 300); c.scale(pulse, pulse, Game.W - 150, top + 300);
      Theme.gradientRect(c, Game.W - 250, top + 270, Game.W - 60, top + 326, 28, Theme.withAlpha((0xFFFFE070 | 0), a), Theme.withAlpha((0xFFFF9A00 | 0), a));
      Theme.drawText(c, 'NEW BEST!', Game.W - 155, top + 308, 30, { color: Theme.INK, font: Theme.Font.TITLE, alpha: a });
      c.restore();
    }
    // stat chips
    const cw = (Game.W - 180) / 3;
    const items = [
      [Icon.ROAD, `${toInt(st.distance)} m`, 'DISTANCE'],
      [Icon.GLASS, String(st.glass), 'GLASS'],
      [Icon.COIN, `+${st.coins}`, 'COINS'],
    ];
    items.forEach((it, i) => {
      const l = 90 + i * cw;
      Theme.hudCard(c, l + 6, top + 410, l + cw - 6, top + 560, { radius: 22, alpha: a });
      Icons.draw(c, it[0], l + cw / 2, top + 452, 40, { color: it[0] === Icon.COIN ? Theme.GOLD : Theme.CYAN, alpha: a });
      Theme.drawText(c, it[1], l + cw / 2, top + 512, 36, { color: Theme.TEXT, font: Theme.Font.TITLE, alpha: a });
      Theme.drawText(c, it[2], l + cw / 2, top + 544, 18, { color: Theme.TEXT_DIM, font: Theme.Font.HEAD, alpha: a });
    });
    Theme.drawText(c, `Best: ${Math.max(this.rec.prevBestDistance, toInt(st.distance))} m  ·  best combo ${st.bestCombo}x`, Game.W / 2, top + 620, 24, { color: Theme.TEXT_DIM, font: Theme.Font.HEAD, alpha: a });
    this.drawWidgets(c, { alpha: a });
    c.restore();
  }
}

/** Generic yes/no dialog. */
export class ConfirmOverlay extends Overlay {
  constructor(title, message, yes, onYes) {
    super();
    this.title = title;
    this.message = message;
    this.onYes = onYes;
    this.yesB = new Button({ label: yes, icon: null, style: ButtonStyle.PRIMARY, onClick: () => { this.close(); this.onYes(); } });
    this.noB = new Button({ label: 'CANCEL', icon: null, style: ButtonStyle.SECONDARY, onClick: () => { this.close(); } });

    const top = this.top;
    this.yesB.set(90, top + 330, (Game.W - 200) / 2, 96);
    this.noB.set(110 + (Game.W - 200) / 2, top + 330, (Game.W - 200) / 2, 96);
    this.widgets.push(this.yesB, this.noB);
  }

  get top() { return Game.H / 2 - 260; }

  draw(c) {
    const s = this.popScale();
    const top = this.top;
    c.save(); c.scale(s, s, Game.W / 2, Game.H / 2);
    Theme.panel(c, 60, top, Game.W - 60, top + 470, { radius: 30, alpha: this.anim });
    Theme.drawPunch(c, this.title, Game.W / 2, top + 100, 56, (0xFFFFFFFF | 0), (0xFF8FE9FF | 0), { glow: Theme.CYAN, alpha: this.anim });
    Theme.drawWrapped(c, this.message, Game.W / 2, top + 170, 27, Game.W - 200, { color: Theme.TEXT, font: Theme.Font.BODY, alpha: this.anim });
    this.drawWidgets(c, { alpha: this.anim });
    c.restore();
  }
}

/** Scrollless text sheet (About & privacy). */
export class InfoOverlay extends Overlay {
  constructor(title, body) {
    super();
    this.title = title;
    this.body = body;
    this.okB = new Button({ label: 'OK', icon: null, style: ButtonStyle.PRIMARY, onClick: () => { this.close(); } });
    this.okB.set(Game.W / 2 - 150, this.bottom - 130, 300, 92); this.widgets.push(this.okB);
  }

  get top() { return Game.top + 120; }
  get bottom() { return Game.bottom - 120; }

  draw(c) {
    const s = this.popScale();
    const top = this.top, bottom = this.bottom;
    c.save(); c.scale(s, s, Game.W / 2, Game.H / 2);
    Theme.panel(c, 50, top, Game.W - 50, bottom, { radius: 30, alpha: this.anim });
    Theme.drawPunch(c, this.title, Game.W / 2, top + 90, 54, (0xFFFFFFFF | 0), (0xFF8FE9FF | 0), { glow: Theme.CYAN, alpha: this.anim });
    let y = top + 160;
    for (const p of this.body) {
      y = Theme.drawWrapped(c, p, Game.W / 2, y, 25, Game.W - 170, { color: Theme.TEXT, font: Theme.Font.BODY, alpha: this.anim }) + 18;
    }
    this.drawWidgets(c, { alpha: this.anim });
    c.restore();
  }
}
