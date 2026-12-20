// Port of ui/Widgets.kt: touch events, the widget base class, buttons and toggles.
import { LinearGradient, MotionEvent, Paint, RadialGradient, RectF, Shader } from '../gfx.js';
import { Sfx } from '../audio/Audio.js';
import { Game } from '../engine/Engine.js';
import { atMost, defineEnum } from '../kt.js';
import { Theme } from './Theme.js';
import { Icon, Icons } from './Icons.js';

/** Touch event in design coordinates (720-unit-wide virtual canvas). [time] is in seconds. */
export class TouchEvent {
  constructor(action, x, y, { time = 0 } = {}) {
    this.action = action;
    this.x = x;
    this.y = y;
    this.time = time;
  }
  get down() { return this.action === MotionEvent.ACTION_DOWN; }
  get move() { return this.action === MotionEvent.ACTION_MOVE; }
  get up() { return this.action === MotionEvent.ACTION_UP; }
  get cancel() { return this.action === MotionEvent.ACTION_CANCEL; }
}

export class Widget {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.w = 0;
    this.h = 0;
    this.visible = true;
    this.enabled = true;
  }

  set(x, y, w, h) { this.x = x; this.y = y; this.w = w; this.h = h; return this; }
  contains(px, py, { pad = 6 } = {}) { return px >= this.x - pad && px <= this.x + this.w + pad && py >= this.y - pad && py <= this.y + this.h + pad; }
  draw(c, { alpha = 1 } = {}) { throw new Error('abstract'); }
  update(dt) {}
  /** Returns true when the widget captured the gesture. */
  touch(e) { throw new Error('abstract'); }
}

export class ButtonStyle {}
defineEnum(ButtonStyle, { PRIMARY: [], SECONDARY: [], GREEN: [], ROUND: [], TILE: [], GHOST: [], MENU: [] });

/** Button with pressed / disabled / selected (focused) states. */
export class Button extends Widget {
  constructor({ label = null, icon = null, style = ButtonStyle.PRIMARY, textSize = 0, onClick = () => {} } = {}) {
    super();
    this.label = label;
    this.icon = icon;
    this.style = style;
    this.textSize = textSize;
    this.onClick = onClick;
    this.pressed = false;
    this.pressAnim = 0;
    this.badge = null;
    this.badgeColor = Theme.ALERT;
    this.iconColor = Theme.TEXT;
    this.accent = Theme.CYAN;
    this.selected = false;
    this.pulse = false;
    this.sub = null;
    this.time = 0;
    this.sound = true;
    this.rect = new RectF();
  }

  update(dt) {
    this.time += dt;
    const target = this.pressed ? 1 : 0;
    this.pressAnim += (target - this.pressAnim) * atMost(dt * 22, 1);
  }

  touch(e) {
    if (!this.visible) return false;
    if (e.down) {
      if (this.contains(e.x, e.y)) { this.pressed = true; return true; }
    } else if (e.move) {
      this.pressed = this.contains(e.x, e.y, { pad: 24 }); return true;
    } else if (e.up) {
      const hit = this.pressed && this.contains(e.x, e.y, { pad: 24 });
      this.pressed = false;
      if (hit && this.enabled) {
        if (this.sound) Game.audio.play(Sfx.BUTTON);
        Game.audio.haptic(8);
        this.onClick();
      } else if (hit) Game.audio.play(Sfx.INVALID);
      return true;
    } else if (e.cancel) {
      this.pressed = false; return true;
    }
    return false;
  }

  draw(c, { alpha = 1 } = {}) {
    if (!this.visible) return;
    const { x, y, w, h } = this;
    const pulseS = this.pulse && this.enabled ? 1 + 0.03 * Math.sin(this.time * 4.5) : 1;
    const sc = (1 - 0.06 * this.pressAnim) * pulseS;
    const cx = x + w / 2;
    const cy = y + h / 2;
    c.save();
    c.scale(sc, sc, cx, cy);
    const a = this.enabled ? alpha : alpha * 0.5;
    switch (this.style) {
      case ButtonStyle.PRIMARY: this.pill(c, 0xffffd45a | 0, 0xffff6a1a | 0, 0xffb02a00 | 0, Theme.TEXT, a, true); break;
      case ButtonStyle.SECONDARY: this.navy(c, a); break;
      case ButtonStyle.GREEN: this.pill(c, 0xff7dffb8 | 0, 0xff14b866 | 0, 0xff07703a | 0, Theme.TEXT, a, false); break;
      case ButtonStyle.ROUND: this.round(c, a); break;
      case ButtonStyle.TILE: this.tile(c, a); break;
      case ButtonStyle.GHOST: this.ghost(c, a); break;
      case ButtonStyle.MENU: this.menu(c, a); break;
    }
    const badge = this.badge;
    if (badge != null) {
      const br = 16;
      const bx = x + w - 8;
      const by = y + 8;
      Theme.fill.shader = null;
      Theme.fill.color = Theme.withAlpha(this.badgeColor, a);
      c.drawCircle(bx, by, br, Theme.fill);
      Theme.stroke.shader = null;
      Theme.stroke.strokeWidth = 2.5;
      Theme.stroke.color = Theme.withAlpha(0xffffffff | 0, a);
      c.drawCircle(bx, by, br, Theme.stroke);
      Theme.drawText(c, badge, bx, by + 7, 19, { color: Theme.TEXT, font: Theme.Font.BODY_BOLD, alpha: a });
    }
    c.restore();
  }

  pill(c, top, bottom, lip, textColor, a, hot) {
    const { x, y, w, h, rect } = this;
    const rad = h * 0.32;
    const lipH = h * 0.09;
    if (hot && this.enabled) Theme.glow(c, x + w / 2, y + h / 2, w * 0.6, 0xffff7a1a | 0, { alpha: 0.22 * a });
    rect.set(x, y + lipH, x + w, y + h + lipH * 0.4);
    Theme.fill.shader = null;
    Theme.fill.color = Theme.withAlpha(lip, a);
    c.drawRoundRect(rect, rad, rad, Theme.fill);
    rect.set(x, y, x + w, y + h - lipH * 0.4);
    Theme.fill.shader = new LinearGradient(0, y, 0, y + h, Theme.withAlpha(top, a), Theme.withAlpha(bottom, a), Shader.TileMode.CLAMP);
    c.drawRoundRect(rect, rad, rad, Theme.fill);
    Theme.fill.shader = null;
    Theme.fill.color = Theme.withAlpha(0x50ffffff, a);
    rect.set(x + rad * 0.5, y + h * 0.08, x + w - rad * 0.5, y + h * 0.36);
    c.drawRoundRect(rect, h * 0.12, h * 0.12, Theme.fill);
    Theme.stroke.shader = null;
    Theme.stroke.strokeWidth = 2.5;
    Theme.stroke.color = Theme.withAlpha(0x88ffffff | 0, a);
    rect.set(x + 1, y + 1, x + w - 1, y + h - lipH * 0.4 - 1);
    c.drawRoundRect(rect, rad, rad, Theme.stroke);
    this.drawContent(c, textColor, a, y + h * 0.47);
  }

  navy(c, a) {
    const { x, y, w, h } = this;
    const rad = h * 0.3;
    Theme.panel(c, x, y, x + w, y + h, { radius: rad, border: this.selected ? Theme.GOLD : this.accent, alpha: a, borderW: 2.5 });
    this.drawContent(c, Theme.TEXT, a, y + h * 0.5);
  }

  drawContent(c, textColor, a, midY) {
    const { x, w, h } = this;
    const ts = this.textSize > 0 ? this.textSize : h * 0.44;
    const lbl = this.label;
    const subS = this.sub;
    const icon = this.icon;
    const ty = midY + ts * 0.36 - (subS != null ? ts * 0.32 : 0);
    if (lbl != null && icon != null) {
      const tw = Theme.textWidth(lbl, ts, { font: Theme.Font.TITLE });
      const iconS = ts * 0.95;
      const total = tw + iconS + 12;
      const sx = x + (w - total) / 2;
      Icons.draw(c, icon, sx + iconS / 2, midY - (subS != null ? ts * 0.32 : 0), iconS, { color: textColor, alpha: a });
      this.drawLabel(c, lbl, sx + iconS + 12 + tw / 2, ty, ts, textColor, a);
    } else if (lbl != null) {
      this.drawLabel(c, lbl, x + w / 2, ty, ts, textColor, a);
    } else if (icon != null) {
      Icons.draw(c, icon, x + w / 2, midY, h * 0.5, { color: textColor, alpha: a });
    }
    if (subS != null) Theme.drawText(c, subS, x + w / 2, ty + ts * 0.82, ts * 0.52, { color: Theme.withAlpha(0xffffffff | 0, 0.85), font: Theme.Font.BODY_BOLD, alpha: a });
  }

  drawLabel(c, s, cx, y, size, color, a) {
    Theme.drawText(c, s, cx, y, size, { color, font: Theme.Font.TITLE, outline: 0x66000000, outlineW: size * 0.1, alpha: a });
  }

  round(c, a) {
    const { x, y, w, h, selected } = this;
    const r = Math.min(w, h) / 2;
    const cx = x + w / 2;
    const cy = y + h / 2;
    Theme.fill.shader = null;
    Theme.fill.color = Theme.withAlpha(0x77000000, a);
    c.drawCircle(cx, cy + 4, r, Theme.fill);
    Theme.fill.shader = new LinearGradient(0, cy - r, 0, cy + r, Theme.withAlpha(selected ? 0xff2e5bd8 | 0 : 0xff1c2b66 | 0, a), Theme.withAlpha(selected ? 0xff16307e | 0 : 0xff0b1236 | 0, a), Shader.TileMode.CLAMP);
    c.drawCircle(cx, cy, r, Theme.fill);
    Theme.fill.shader = null;
    Theme.stroke.shader = null;
    Theme.stroke.strokeWidth = 2.5;
    Theme.stroke.color = Theme.withAlpha(this.accent, a);
    c.drawCircle(cx, cy, r - 1.5, Theme.stroke);
    if (this.icon != null) Icons.draw(c, this.icon, cx, cy, r * 0.95, { color: this.iconColor, alpha: a });
    if (this.label != null) Theme.drawText(c, this.label, cx, y + h + 24, 19, { color: Theme.TEXT, font: Theme.Font.BODY_BOLD, outline: Theme.BG, outlineW: 4, alpha: a });
  }

  tile(c, a) {
    const { x, y, w, h } = this;
    Theme.panel(c, x, y, x + w, y + h, { radius: 22, border: this.selected ? Theme.GOLD : this.accent, top: 0xf0341e7a | 0, bottom: 0xf0140a3c | 0, alpha: a });
    Theme.glow(c, x + w / 2, y + h * 0.4, Math.min(w, h) * 0.5, this.accent, { alpha: 0.18 * a });
    const lbl = this.label;
    const iconY = lbl != null ? y + h * 0.42 : y + h / 2;
    if (this.icon != null) Icons.draw(c, this.icon, x + w / 2, iconY, Math.min(w, h) * (lbl != null ? 0.42 : 0.55), { color: this.iconColor === Theme.TEXT ? this.accent : this.iconColor, alpha: a });
    if (lbl != null) Theme.drawText(c, lbl, x + w / 2, y + h - h * 0.12, this.textSize > 0 ? this.textSize : h * 0.18, { color: Theme.TEXT, font: Theme.Font.HEAD, alpha: a });
  }

  /** Purple pill with a coloured icon disc on the left and a left-aligned label. */
  menu(c, a) {
    const { x, y, w, h, rect } = this;
    const rad = h / 2;
    rect.set(x, y + 5, x + w, y + h + 5);
    Theme.fill.shader = null;
    Theme.fill.color = Theme.withAlpha(0xff1e0a4a | 0, a);
    c.drawRoundRect(rect, rad, rad, Theme.fill);
    rect.set(x, y, x + w, y + h);
    Theme.fill.shader = new LinearGradient(0, y, 0, y + h, Theme.withAlpha(this.selected ? 0xffa060ff | 0 : 0xff8a4cf0 | 0, a), Theme.withAlpha(0xff4a1ea8 | 0, a), Shader.TileMode.CLAMP);
    c.drawRoundRect(rect, rad, rad, Theme.fill);
    Theme.fill.shader = null;
    Theme.fill.color = Theme.withAlpha(0x33ffffff, a);
    rect.set(x + rad * 0.6, y + h * 0.08, x + w - rad * 0.6, y + h * 0.4);
    c.drawRoundRect(rect, h * 0.16, h * 0.16, Theme.fill);
    Theme.stroke.shader = null;
    Theme.stroke.strokeWidth = 2.5;
    Theme.stroke.color = Theme.withAlpha(0xaad8c0ff | 0, a);
    rect.set(x + 1, y + 1, x + w - 1, y + h - 1);
    c.drawRoundRect(rect, rad, rad, Theme.stroke);
    const ir = h * 0.36;
    const icx = x + rad + 4;
    const icy = y + h / 2;
    Theme.fill.shader = new RadialGradient(icx - ir * 0.3, icy - ir * 0.3, ir * 1.4, Theme.withAlpha(Theme.lerpColor(this.accent, 0xffffffff | 0, 0.35), a), Theme.withAlpha(this.accent, a), Shader.TileMode.CLAMP);
    c.drawCircle(icx, icy, ir, Theme.fill);
    Theme.fill.shader = null;
    if (this.icon != null) Icons.draw(c, this.icon, icx, icy, ir * 1.15, { color: 0xffffffff | 0, alpha: a });
    const ts = this.textSize > 0 ? this.textSize : h * 0.4;
    if (this.label != null) Theme.drawText(c, this.label, icx + ir + 22, y + h / 2 + ts * 0.36, ts, { color: Theme.TEXT, font: Theme.Font.TITLE, align: Paint.Align.LEFT, outline: 0x66000000, outlineW: ts * 0.1, alpha: a });
    Icons.draw(c, Icon.RIGHT, x + w - rad, y + h / 2, h * 0.34, { color: Theme.withAlpha(0xffffffff | 0, 0.7), alpha: a });
  }

  ghost(c, a) {
    const { x, y, w, h, icon } = this;
    const ts = this.textSize > 0 ? this.textSize : h * 0.45;
    if (icon != null) Icons.draw(c, icon, x + h / 2, y + h / 2, h * 0.6, { color: this.iconColor, alpha: a });
    const lbl = this.label;
    if (lbl != null) Theme.drawText(c, lbl, icon != null ? x + h + Theme.textWidth(lbl, ts) / 2 : x + w / 2, y + h / 2 + ts * 0.35, ts, { color: Theme.TEXT_DIM, font: Theme.Font.HEAD, alpha: a });
  }
}

/** On/off switch used in settings and pause. */
export class Toggle extends Widget {
  constructor(label, icon, value, onChange) {
    super();
    this.label = label;
    this.icon = icon;
    this.value = value;
    this.onChange = onChange;
    this.knob = value ? 1 : 0;
    this.down = false;
    this.sub = null;
  }

  update(dt) {
    this.knob += ((this.value ? 1 : 0) - this.knob) * atMost(dt * 14, 1);
  }

  touch(e) {
    if (e.down && this.contains(e.x, e.y)) { this.down = true; return true; }
    if (e.up && this.down) {
      this.down = false;
      if (this.contains(e.x, e.y, { pad: 24 })) {
        this.value = !this.value;
        Game.audio.play(Sfx.BUTTON);
        Game.audio.haptic(8);
        this.onChange(this.value);
      }
      return true;
    }
    return this.down;
  }

  draw(c, { alpha = 1 } = {}) {
    const { x, y, w, h } = this;
    Theme.panel(c, x, y, x + w, y + h, { radius: 18, alpha, borderW: 1.5, border: 0xff2a5ab8 | 0 });
    Icons.draw(c, this.icon, x + 40, y + h / 2, 32, { color: Theme.CYAN, alpha });
    const subS = this.sub;
    const ly = subS != null ? y + h / 2 - 2 : y + h / 2 + 10;
    Theme.drawText(c, this.label, x + 76, ly, 27, { color: Theme.TEXT, font: Theme.Font.HEAD, align: Paint.Align.LEFT, alpha });
    if (subS != null) Theme.drawText(c, subS, x + 76, y + h / 2 + 24, 18, { color: Theme.TEXT_DIM, font: Theme.Font.BODY, align: Paint.Align.LEFT, alpha });
    const sw = 78;
    const sh = 40;
    const sx = x + w - sw - 20;
    const sy = y + (h - sh) / 2;
    const on = Theme.lerpColor(0xff243163 | 0, Theme.CYAN, this.knob);
    Theme.gradientRect(c, sx, sy, sx + sw, sy + sh, sh / 2, Theme.withAlpha(Theme.lerpColor(on, 0xffffffff | 0, 0.15), alpha), Theme.withAlpha(Theme.shade(on, 0.75), alpha));
    const kx = sx + sh / 2 + (sw - sh) * this.knob;
    Theme.fill.color = Theme.withAlpha(0xffffffff | 0, alpha);
    c.drawCircle(kx, sy + sh / 2, sh / 2 - 4, Theme.fill);
  }
}
