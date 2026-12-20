// Port of ui/Icons.kt: the icon set, drawn as vector paths.
import { LinearGradient, Paint, Path, RadialGradient, RectF, Shader } from '../gfx.js';
import { defineEnum } from '../kt.js';
import { Theme } from './Theme.js';

const cos = Math.cos;
const sin = Math.sin;
const toRadians = (deg) => (deg * Math.PI) / 180;

export class Icon {}
defineEnum(Icon, Object.fromEntries([
  'PLAY', 'PAUSE', 'BACK', 'HOME', 'UNDO', 'RESET', 'HINT', 'SETTINGS', 'TROPHY', 'SHOP', 'CALENDAR', 'GIFT', 'BOOK', 'GLOBE', 'LOCK',
  'CHECK', 'MUSIC', 'SOUND', 'VIBRATE', 'LEFT', 'RIGHT', 'CLOCK', 'MOVES', 'STAR', 'CLOSE', 'INFO', 'ROTATE', 'MAP', 'REPLAY', 'NEXT', 'USER', 'ORB', 'LANG', 'TRASH',
  'BALL', 'BOLT', 'SHIELD', 'MAGNET', 'TARGET', 'LIST', 'HOURGLASS', 'BOMB', 'MULTI', 'EYE', 'CAMERA', 'BUG', 'CROWN', 'ROAD', 'GLASS', 'UP', 'DOWN', 'COMBO', 'COIN', 'TAP',
].map((n) => [n, []])));

const p = new Path();
const r = new RectF();
const f = new Paint(Paint.ANTI_ALIAS_FLAG); f.style = Paint.Style.FILL;
const s = new Paint(Paint.ANTI_ALIAS_FLAG); s.style = Paint.Style.STROKE; s.strokeCap = Paint.Cap.ROUND; s.strokeJoin = Paint.Join.ROUND;

function arrowHead(c, x, y, deg, len, color) {
  const a = toRadians(deg);
  const bx = x - len * cos(a);
  const by = y - len * sin(a);
  const nx = -sin(a) * len * 0.6;
  const ny = cos(a) * len * 0.6;
  p.reset(); p.moveTo(x + cos(a) * len * 0.3, y + sin(a) * len * 0.3); p.lineTo(bx + nx, by + ny); p.lineTo(bx - nx, by - ny); p.close();
  f.color = color;
  c.drawPath(p, f);
}

/** Vector icons drawn with paths, so they stay crisp at any size. */
export const Icons = {
  /** Draws [icon] centred at (cx, cy) inside a box of [size]. Colourful icons ignore [color]. */
  draw(c, icon, cx, cy, size, { color = Theme.TEXT, alpha = 1 } = {}) {
    const u = size / 2;
    const col = Theme.withAlpha(color, alpha);
    f.color = col;
    f.shader = null;
    s.color = col;
    s.shader = null;
    s.strokeWidth = size * 0.12;
    switch (icon) {
      case Icon.PLAY: case Icon.NEXT: {
        p.reset(); p.moveTo(cx - u * 0.45, cy - u * 0.7); p.lineTo(cx + u * 0.7, cy); p.lineTo(cx - u * 0.45, cy + u * 0.7); p.close();
        s.strokeWidth = size * 0.1;
        c.drawPath(p, f); c.drawPath(p, s);
        break;
      }
      case Icon.PAUSE: {
        r.set(cx - u * 0.55, cy - u * 0.62, cx - u * 0.15, cy + u * 0.62); c.drawRoundRect(r, u * 0.1, u * 0.1, f);
        r.set(cx + u * 0.15, cy - u * 0.62, cx + u * 0.55, cy + u * 0.62); c.drawRoundRect(r, u * 0.1, u * 0.1, f);
        break;
      }
      case Icon.BACK: case Icon.LEFT: {
        s.strokeWidth = size * 0.15;
        c.drawLine(cx + u * 0.25, cy - u * 0.6, cx - u * 0.35, cy, s);
        c.drawLine(cx - u * 0.35, cy, cx + u * 0.25, cy + u * 0.6, s);
        if (icon === Icon.BACK) c.drawLine(cx - u * 0.3, cy, cx + u * 0.65, cy, s);
        break;
      }
      case Icon.RIGHT: {
        s.strokeWidth = size * 0.15;
        c.drawLine(cx - u * 0.25, cy - u * 0.6, cx + u * 0.35, cy, s);
        c.drawLine(cx + u * 0.35, cy, cx - u * 0.25, cy + u * 0.6, s);
        break;
      }
      case Icon.HOME: {
        p.reset(); p.moveTo(cx, cy - u * 0.75); p.lineTo(cx + u * 0.8, cy - u * 0.05); p.lineTo(cx + u * 0.55, cy - u * 0.05);
        p.lineTo(cx + u * 0.55, cy + u * 0.7); p.lineTo(cx + u * 0.15, cy + u * 0.7); p.lineTo(cx + u * 0.15, cy + u * 0.25);
        p.lineTo(cx - u * 0.15, cy + u * 0.25); p.lineTo(cx - u * 0.15, cy + u * 0.7); p.lineTo(cx - u * 0.55, cy + u * 0.7);
        p.lineTo(cx - u * 0.55, cy - u * 0.05); p.lineTo(cx - u * 0.8, cy - u * 0.05); p.close();
        c.drawPath(p, f);
        break;
      }
      case Icon.UNDO: case Icon.REPLAY: case Icon.RESET: case Icon.ROTATE: {
        s.strokeWidth = size * 0.13;
        const clockwise = icon === Icon.RESET || icon === Icon.ROTATE;
        r.set(cx - u * 0.6, cy - u * 0.6, cx + u * 0.6, cy + u * 0.6);
        if (icon === Icon.UNDO) {
          p.reset(); p.moveTo(cx - u * 0.55, cy - u * 0.15); p.lineTo(cx + u * 0.25, cy - u * 0.15);
          p.quadTo(cx + u * 0.75, cy - u * 0.15, cx + u * 0.75, cy + u * 0.25);
          p.quadTo(cx + u * 0.75, cy + u * 0.65, cx + u * 0.2, cy + u * 0.65);
          c.drawPath(p, s);
          arrowHead(c, cx - u * 0.6, cy - u * 0.15, 180, u * 0.38, col);
        } else {
          c.drawArc(r, clockwise ? -60 : 240, clockwise ? 300 : -300, false, s);
          const a = toRadians(clockwise ? -60.0 : 240.0);
          arrowHead(c, cx + u * 0.6 * cos(a), cy + u * 0.6 * sin(a), clockwise ? 30 : 150, u * 0.38, col);
        }
        break;
      }
      case Icon.HINT: {
        Theme.glow(c, cx, cy - u * 0.15, u * 1.1, 0xffffe07a | 0, { alpha: 0.5 * alpha });
        f.shader = new LinearGradient(0, cy - u * 0.8, 0, cy + u * 0.3, Theme.withAlpha(0xfffff8c8 | 0, alpha), Theme.withAlpha(0xffffc21a | 0, alpha), Shader.TileMode.CLAMP);
        c.drawCircle(cx, cy - u * 0.2, u * 0.55, f);
        f.shader = null;
        f.color = Theme.withAlpha(0xff9aa3b8 | 0, alpha);
        r.set(cx - u * 0.3, cy + u * 0.3, cx + u * 0.3, cy + u * 0.72); c.drawRoundRect(r, u * 0.1, u * 0.1, f);
        s.color = Theme.withAlpha(0xff5e6680 | 0, alpha); s.strokeWidth = size * 0.05;
        c.drawLine(cx - u * 0.28, cy + u * 0.45, cx + u * 0.28, cy + u * 0.45, s);
        c.drawLine(cx - u * 0.28, cy + u * 0.58, cx + u * 0.28, cy + u * 0.58, s);
        break;
      }
      case Icon.SETTINGS: {
        p.reset();
        const teeth = 8;
        for (let i = 0; i < teeth * 2; i++) {
          const a = toRadians((i * 360.0) / (teeth * 2));
          const rr = i % 2 === 0 ? u * 0.82 : u * 0.62;
          const x1 = cx + rr * cos(a); const y1 = cy + rr * sin(a);
          if (i === 0) p.moveTo(x1, y1); else p.lineTo(x1, y1);
        }
        p.close();
        p.addCircle(cx, cy, u * 0.28, Path.Direction.CCW);
        p.fillType = Path.FillType.EVEN_ODD;
        c.drawPath(p, f);
        p.fillType = Path.FillType.WINDING;
        break;
      }
      case Icon.TROPHY: {
        const gold = new LinearGradient(0, cy - u, 0, cy + u, Theme.withAlpha(0xfffff1a0 | 0, alpha), Theme.withAlpha(0xffffa200 | 0, alpha), Shader.TileMode.CLAMP);
        s.shader = gold; s.strokeWidth = size * 0.1;
        r.set(cx - u * 0.85, cy - u * 0.6, cx - u * 0.25, cy + u * 0.05); c.drawArc(r, 90, 180, false, s);
        r.set(cx + u * 0.25, cy - u * 0.6, cx + u * 0.85, cy + u * 0.05); c.drawArc(r, 270, 180, false, s);
        s.shader = null;
        f.shader = gold;
        p.reset(); p.moveTo(cx - u * 0.55, cy - u * 0.75); p.lineTo(cx + u * 0.55, cy - u * 0.75);
        p.quadTo(cx + u * 0.55, cy + u * 0.2, cx, cy + u * 0.25); p.quadTo(cx - u * 0.55, cy + u * 0.2, cx - u * 0.55, cy - u * 0.75); p.close();
        c.drawPath(p, f);
        r.set(cx - u * 0.12, cy + u * 0.2, cx + u * 0.12, cy + u * 0.55); c.drawRect(r, f);
        r.set(cx - u * 0.45, cy + u * 0.55, cx + u * 0.45, cy + u * 0.8); c.drawRoundRect(r, u * 0.08, u * 0.08, f);
        f.shader = null;
        Theme.star(c, cx, cy - u * 0.3, u * 0.25, { filled: true, alpha });
        break;
      }
      case Icon.SHOP: {
        f.shader = new LinearGradient(0, cy - u, 0, cy + u, Theme.withAlpha(0xffffe27a | 0, alpha), Theme.withAlpha(0xffff9a1f | 0, alpha), Shader.TileMode.CLAMP);
        p.reset(); p.moveTo(cx - u * 0.85, cy - u * 0.55); p.lineTo(cx + u * 0.85, cy - u * 0.55); p.lineTo(cx + u * 0.6, cy + u * 0.3); p.lineTo(cx - u * 0.6, cy + u * 0.3); p.close();
        c.drawPath(p, f); f.shader = null;
        s.color = Theme.withAlpha(0xff8a4b00 | 0, alpha); s.strokeWidth = size * 0.06;
        for (let i = -1; i <= 1; i++) c.drawLine(cx + i * u * 0.35, cy - u * 0.5, cx + i * u * 0.28, cy + u * 0.25, s);
        s.color = col; s.strokeWidth = size * 0.08;
        c.drawLine(cx - u * 0.85, cy - u * 0.55, cx - u * 0.95, cy - u * 0.85, s);
        f.color = col;
        c.drawCircle(cx - u * 0.4, cy + u * 0.62, u * 0.16, f);
        c.drawCircle(cx + u * 0.4, cy + u * 0.62, u * 0.16, f);
        break;
      }
      case Icon.CALENDAR: {
        Theme.gradientRect(c, cx - u * 0.8, cy - u * 0.65, cx + u * 0.8, cy + u * 0.8, u * 0.18, Theme.withAlpha(0xffffffff | 0, alpha), Theme.withAlpha(0xffd9ccff | 0, alpha));
        Theme.gradientRect(c, cx - u * 0.8, cy - u * 0.65, cx + u * 0.8, cy - u * 0.2, u * 0.18, Theme.withAlpha(0xffb57bff | 0, alpha), Theme.withAlpha(0xff7a3cff | 0, alpha));
        f.color = Theme.withAlpha(0xff7a3cff | 0, alpha);
        for (let i = 0; i <= 2; i++) for (let j = 0; j <= 1; j++) c.drawCircle(cx - u * 0.45 + i * u * 0.45, cy + u * 0.1 + j * u * 0.38, u * 0.1, f);
        s.color = Theme.withAlpha(0xff4b1fa8 | 0, alpha); s.strokeWidth = size * 0.08;
        c.drawLine(cx - u * 0.4, cy - u * 0.85, cx - u * 0.4, cy - u * 0.5, s);
        c.drawLine(cx + u * 0.4, cy - u * 0.85, cx + u * 0.4, cy - u * 0.5, s);
        break;
      }
      case Icon.GIFT: {
        Theme.gradientRect(c, cx - u * 0.75, cy - u * 0.2, cx + u * 0.75, cy + u * 0.8, u * 0.1, Theme.withAlpha(0xffff7ad9 | 0, alpha), Theme.withAlpha(0xffd6247e | 0, alpha));
        Theme.gradientRect(c, cx - u * 0.85, cy - u * 0.5, cx + u * 0.85, cy - u * 0.1, u * 0.1, Theme.withAlpha(0xffff9ae6 | 0, alpha), Theme.withAlpha(0xffe0409a | 0, alpha));
        f.color = Theme.withAlpha(0xffffd64d | 0, alpha);
        c.drawRect(cx - u * 0.13, cy - u * 0.5, cx + u * 0.13, cy + u * 0.8, f);
        s.color = Theme.withAlpha(0xffffd64d | 0, alpha); s.strokeWidth = size * 0.1;
        r.set(cx - u * 0.6, cy - u * 0.95, cx, cy - u * 0.45); c.drawArc(r, 0, 300, false, s);
        r.set(cx, cy - u * 0.95, cx + u * 0.6, cy - u * 0.45); c.drawArc(r, 240, 300, false, s);
        break;
      }
      case Icon.BOOK: {
        f.shader = new LinearGradient(0, cy - u, 0, cy + u, Theme.withAlpha(0xffffe2a8 | 0, alpha), Theme.withAlpha(0xffd9a05b | 0, alpha), Shader.TileMode.CLAMP);
        p.reset(); p.moveTo(cx, cy - u * 0.45); p.quadTo(cx - u * 0.45, cy - u * 0.75, cx - u * 0.9, cy - u * 0.55);
        p.lineTo(cx - u * 0.9, cy + u * 0.6); p.quadTo(cx - u * 0.45, cy + u * 0.4, cx, cy + u * 0.7);
        p.quadTo(cx + u * 0.45, cy + u * 0.4, cx + u * 0.9, cy + u * 0.6); p.lineTo(cx + u * 0.9, cy - u * 0.55);
        p.quadTo(cx + u * 0.45, cy - u * 0.75, cx, cy - u * 0.45); p.close();
        c.drawPath(p, f); f.shader = null;
        s.color = Theme.withAlpha(0xff8a4b00 | 0, alpha); s.strokeWidth = size * 0.06;
        c.drawLine(cx, cy - u * 0.45, cx, cy + u * 0.7, s);
        for (let i = 0; i <= 2; i++) {
          c.drawLine(cx - u * 0.7, cy - u * 0.25 + i * u * 0.25, cx - u * 0.2, cy - u * 0.15 + i * u * 0.25, s);
          c.drawLine(cx + u * 0.2, cy - u * 0.15 + i * u * 0.25, cx + u * 0.7, cy - u * 0.25 + i * u * 0.25, s);
        }
        break;
      }
      case Icon.GLOBE: case Icon.MAP: {
        f.shader = new LinearGradient(0, cy - u, 0, cy + u, Theme.withAlpha(0xff7fe0ff | 0, alpha), Theme.withAlpha(0xff2264d6 | 0, alpha), Shader.TileMode.CLAMP);
        c.drawCircle(cx, cy, u * 0.82, f); f.shader = null;
        f.color = Theme.withAlpha(0xff52d46a | 0, alpha);
        p.reset(); p.moveTo(cx - u * 0.6, cy - u * 0.4); p.quadTo(cx - u * 0.1, cy - u * 0.75, cx + u * 0.1, cy - u * 0.3);
        p.quadTo(cx - u * 0.1, cy + u * 0.1, cx - u * 0.4, cy + u * 0.2); p.close(); c.drawPath(p, f);
        p.reset(); p.moveTo(cx + u * 0.2, cy + u * 0.1); p.quadTo(cx + u * 0.75, cy - u * 0.1, cx + u * 0.6, cy + u * 0.45);
        p.quadTo(cx + u * 0.3, cy + u * 0.75, cx + u * 0.1, cy + u * 0.5); p.close(); c.drawPath(p, f);
        s.color = Theme.withAlpha(0xffffd64d | 0, alpha); s.strokeWidth = size * 0.07;
        r.set(cx - u * 1.0, cy - u * 0.3, cx + u * 1.0, cy + u * 0.3); c.drawArc(r, 10, 160, false, s);
        break;
      }
      case Icon.LOCK: {
        s.strokeWidth = size * 0.13;
        r.set(cx - u * 0.38, cy - u * 0.8, cx + u * 0.38, cy - u * 0.05); c.drawArc(r, 180, 180, false, s);
        c.drawLine(cx - u * 0.38, cy - u * 0.42, cx - u * 0.38, cy - u * 0.1, s);
        c.drawLine(cx + u * 0.38, cy - u * 0.42, cx + u * 0.38, cy - u * 0.1, s);
        r.set(cx - u * 0.6, cy - u * 0.15, cx + u * 0.6, cy + u * 0.75); c.drawRoundRect(r, u * 0.15, u * 0.15, f);
        f.color = Theme.withAlpha(0xff2d1b5e | 0, alpha);
        c.drawCircle(cx, cy + u * 0.22, u * 0.13, f);
        c.drawRect(cx - u * 0.05, cy + u * 0.25, cx + u * 0.05, cy + u * 0.5, f);
        break;
      }
      case Icon.CHECK: {
        s.strokeWidth = size * 0.17;
        p.reset(); p.moveTo(cx - u * 0.55, cy); p.lineTo(cx - u * 0.12, cy + u * 0.45); p.lineTo(cx + u * 0.6, cy - u * 0.45);
        c.drawPath(p, s);
        break;
      }
      case Icon.CLOSE: {
        s.strokeWidth = size * 0.15;
        c.drawLine(cx - u * 0.5, cy - u * 0.5, cx + u * 0.5, cy + u * 0.5, s);
        c.drawLine(cx + u * 0.5, cy - u * 0.5, cx - u * 0.5, cy + u * 0.5, s);
        break;
      }
      case Icon.MUSIC: {
        c.drawCircle(cx - u * 0.35, cy + u * 0.5, u * 0.25, f);
        c.drawCircle(cx + u * 0.45, cy + u * 0.35, u * 0.25, f);
        s.strokeWidth = size * 0.1;
        c.drawLine(cx - u * 0.12, cy + u * 0.5, cx - u * 0.12, cy - u * 0.6, s);
        c.drawLine(cx + u * 0.68, cy + u * 0.35, cx + u * 0.68, cy - u * 0.75, s);
        s.strokeWidth = size * 0.16;
        c.drawLine(cx - u * 0.12, cy - u * 0.55, cx + u * 0.68, cy - u * 0.72, s);
        break;
      }
      case Icon.SOUND: {
        p.reset(); p.moveTo(cx - u * 0.75, cy - u * 0.25); p.lineTo(cx - u * 0.4, cy - u * 0.25); p.lineTo(cx, cy - u * 0.65);
        p.lineTo(cx, cy + u * 0.65); p.lineTo(cx - u * 0.4, cy + u * 0.25); p.lineTo(cx - u * 0.75, cy + u * 0.25); p.close();
        c.drawPath(p, f);
        s.strokeWidth = size * 0.08;
        r.set(cx - u * 0.3, cy - u * 0.4, cx + u * 0.5, cy + u * 0.4); c.drawArc(r, -50, 100, false, s);
        r.set(cx - u * 0.35, cy - u * 0.75, cx + u * 0.8, cy + u * 0.75); c.drawArc(r, -50, 100, false, s);
        break;
      }
      case Icon.VIBRATE: {
        r.set(cx - u * 0.35, cy - u * 0.7, cx + u * 0.35, cy + u * 0.7); c.drawRoundRect(r, u * 0.12, u * 0.12, f);
        s.strokeWidth = size * 0.07;
        c.drawLine(cx - u * 0.6, cy - u * 0.35, cx - u * 0.6, cy + u * 0.35, s);
        c.drawLine(cx + u * 0.6, cy - u * 0.35, cx + u * 0.6, cy + u * 0.35, s);
        c.drawLine(cx - u * 0.85, cy - u * 0.2, cx - u * 0.85, cy + u * 0.2, s);
        c.drawLine(cx + u * 0.85, cy - u * 0.2, cx + u * 0.85, cy + u * 0.2, s);
        break;
      }
      case Icon.CLOCK: {
        s.strokeWidth = size * 0.11;
        c.drawCircle(cx, cy, u * 0.72, s);
        c.drawLine(cx, cy, cx, cy - u * 0.42, s);
        c.drawLine(cx, cy, cx + u * 0.3, cy + u * 0.18, s);
        break;
      }
      case Icon.MOVES: {
        for (let k = 0; k <= 1; k++) {
          const ox = k === 0 ? -u * 0.35 : u * 0.35;
          const oy = k === 0 ? u * 0.2 : -u * 0.25;
          r.set(cx + ox - u * 0.22, cy + oy - u * 0.45, cx + ox + u * 0.22, cy + oy + u * 0.2); c.drawOval(r, f);
          c.drawCircle(cx + ox, cy + oy + u * 0.38, u * 0.14, f);
        }
        break;
      }
      case Icon.STAR: Theme.star(c, cx, cy, u * 0.9, { filled: true, alpha }); break;
      case Icon.INFO: {
        s.strokeWidth = size * 0.1;
        c.drawCircle(cx, cy, u * 0.75, s);
        c.drawCircle(cx, cy - u * 0.35, u * 0.09, f);
        s.strokeWidth = size * 0.12;
        c.drawLine(cx, cy - u * 0.05, cx, cy + u * 0.42, s);
        break;
      }
      case Icon.USER: {
        c.drawCircle(cx, cy - u * 0.3, u * 0.35, f);
        r.set(cx - u * 0.65, cy + u * 0.1, cx + u * 0.65, cy + u * 1.0); c.drawArc(r, 180, 180, true, f);
        break;
      }
      case Icon.ORB: {
        Theme.glow(c, cx, cy, u, 0xffffd64d | 0, { alpha });
        f.color = Theme.withAlpha(0xfffff7d0 | 0, alpha);
        c.drawCircle(cx, cy, u * 0.35, f);
        break;
      }
      case Icon.LANG: {
        s.strokeWidth = size * 0.08;
        c.drawCircle(cx, cy, u * 0.75, s);
        r.set(cx - u * 0.32, cy - u * 0.75, cx + u * 0.32, cy + u * 0.75); c.drawOval(r, s);
        c.drawLine(cx - u * 0.75, cy, cx + u * 0.75, cy, s);
        break;
      }
      case Icon.TRASH: {
        r.set(cx - u * 0.5, cy - u * 0.4, cx + u * 0.5, cy + u * 0.8); c.drawRoundRect(r, u * 0.1, u * 0.1, f);
        s.strokeWidth = size * 0.1;
        c.drawLine(cx - u * 0.7, cy - u * 0.55, cx + u * 0.7, cy - u * 0.55, s);
        c.drawLine(cx - u * 0.2, cy - u * 0.75, cx + u * 0.2, cy - u * 0.75, s);
        break;
      }
      case Icon.BALL: {
        f.shader = new RadialGradient(cx - u * 0.25, cy - u * 0.3, u * 0.95, Theme.withAlpha(0xffffffff | 0, alpha), Theme.withAlpha(0xff5a6684 | 0, alpha), Shader.TileMode.CLAMP);
        c.drawCircle(cx, cy, u * 0.72, f);
        f.shader = null;
        break;
      }
      case Icon.BOLT: {
        p.reset(); p.moveTo(cx + u * 0.15, cy - u * 0.85); p.lineTo(cx - u * 0.5, cy + u * 0.12); p.lineTo(cx - u * 0.02, cy + u * 0.12);
        p.lineTo(cx - u * 0.18, cy + u * 0.85); p.lineTo(cx + u * 0.52, cy - u * 0.15); p.lineTo(cx + u * 0.04, cy - u * 0.15); p.close();
        c.drawPath(p, f);
        break;
      }
      case Icon.SHIELD: {
        p.reset(); p.moveTo(cx, cy - u * 0.85); p.lineTo(cx + u * 0.7, cy - u * 0.55); p.quadTo(cx + u * 0.7, cy + u * 0.45, cx, cy + u * 0.88);
        p.quadTo(cx - u * 0.7, cy + u * 0.45, cx - u * 0.7, cy - u * 0.55); p.close();
        c.drawPath(p, f);
        s.color = Theme.withAlpha(0xff0a1030 | 0, alpha * 0.6); s.strokeWidth = size * 0.07;
        c.drawLine(cx, cy - u * 0.55, cx, cy + u * 0.55, s);
        break;
      }
      case Icon.MAGNET: {
        s.strokeWidth = size * 0.2; s.strokeCap = Paint.Cap.BUTT;
        r.set(cx - u * 0.6, cy - u * 0.55, cx + u * 0.6, cy + u * 0.65);
        c.drawArc(r, 0, 180, false, s);
        c.drawLine(cx - u * 0.6, cy + u * 0.05, cx - u * 0.6, cy - u * 0.5, s);
        c.drawLine(cx + u * 0.6, cy + u * 0.05, cx + u * 0.6, cy - u * 0.5, s);
        s.color = Theme.withAlpha(0xffffffff | 0, alpha);
        c.drawLine(cx - u * 0.6, cy - u * 0.5, cx - u * 0.6, cy - u * 0.8, s);
        c.drawLine(cx + u * 0.6, cy - u * 0.5, cx + u * 0.6, cy - u * 0.8, s);
        s.strokeCap = Paint.Cap.ROUND;
        break;
      }
      case Icon.TARGET: {
        s.strokeWidth = size * 0.09;
        c.drawCircle(cx, cy, u * 0.7, s); c.drawCircle(cx, cy, u * 0.38, s); c.drawCircle(cx, cy, u * 0.1, f);
        break;
      }
      case Icon.LIST: {
        s.strokeWidth = size * 0.1;
        for (let k = 0; k <= 2; k++) {
          const yy = cy - u * 0.5 + k * u * 0.5;
          c.drawCircle(cx - u * 0.55, yy, u * 0.11, f);
          c.drawLine(cx - u * 0.25, yy, cx + u * 0.7, yy, s);
        }
        break;
      }
      case Icon.HOURGLASS: {
        p.reset(); p.moveTo(cx - u * 0.5, cy - u * 0.8); p.lineTo(cx + u * 0.5, cy - u * 0.8); p.lineTo(cx + u * 0.08, cy); p.lineTo(cx + u * 0.5, cy + u * 0.8);
        p.lineTo(cx - u * 0.5, cy + u * 0.8); p.lineTo(cx - u * 0.08, cy); p.close();
        s.strokeWidth = size * 0.08;
        c.drawPath(p, s);
        p.reset(); p.moveTo(cx - u * 0.32, cy + u * 0.7); p.lineTo(cx + u * 0.32, cy + u * 0.7); p.lineTo(cx, cy + u * 0.3); p.close();
        c.drawPath(p, f);
        break;
      }
      case Icon.BOMB: {
        c.drawCircle(cx - u * 0.08, cy + u * 0.15, u * 0.6, f);
        s.strokeWidth = size * 0.08;
        c.drawLine(cx + u * 0.3, cy - u * 0.3, cx + u * 0.55, cy - u * 0.6, s);
        f.color = Theme.withAlpha(0xffffc531 | 0, alpha);
        c.drawCircle(cx + u * 0.62, cy - u * 0.68, u * 0.16, f);
        break;
      }
      case Icon.MULTI: {
        c.drawCircle(cx - u * 0.42, cy + u * 0.28, u * 0.32, f);
        c.drawCircle(cx + u * 0.42, cy + u * 0.28, u * 0.32, f);
        c.drawCircle(cx, cy - u * 0.38, u * 0.32, f);
        break;
      }
      case Icon.EYE: {
        p.reset(); p.moveTo(cx - u * 0.85, cy); p.quadTo(cx, cy - u * 0.85, cx + u * 0.85, cy); p.quadTo(cx, cy + u * 0.85, cx - u * 0.85, cy); p.close();
        s.strokeWidth = size * 0.08;
        c.drawPath(p, s);
        c.drawCircle(cx, cy, u * 0.25, f);
        break;
      }
      case Icon.CAMERA: {
        r.set(cx - u * 0.8, cy - u * 0.4, cx + u * 0.8, cy + u * 0.6); c.drawRoundRect(r, u * 0.15, u * 0.15, f);
        r.set(cx - u * 0.3, cy - u * 0.62, cx + u * 0.3, cy - u * 0.3); c.drawRect(r, f);
        f.color = Theme.withAlpha(0xff0a1030 | 0, alpha);
        c.drawCircle(cx, cy + u * 0.1, u * 0.3, f);
        break;
      }
      case Icon.BUG: {
        r.set(cx - u * 0.4, cy - u * 0.45, cx + u * 0.4, cy + u * 0.7); c.drawOval(r, f);
        c.drawCircle(cx, cy - u * 0.55, u * 0.25, f);
        s.strokeWidth = size * 0.07;
        for (let k = -1; k <= 1; k++) {
          const yy = cy + k * u * 0.32 + u * 0.1;
          c.drawLine(cx - u * 0.4, yy, cx - u * 0.8, yy - u * 0.1, s);
          c.drawLine(cx + u * 0.4, yy, cx + u * 0.8, yy - u * 0.1, s);
        }
        break;
      }
      case Icon.CROWN: {
        p.reset(); p.moveTo(cx - u * 0.8, cy + u * 0.55); p.lineTo(cx - u * 0.8, cy - u * 0.45); p.lineTo(cx - u * 0.38, cy);
        p.lineTo(cx, cy - u * 0.65); p.lineTo(cx + u * 0.38, cy); p.lineTo(cx + u * 0.8, cy - u * 0.45); p.lineTo(cx + u * 0.8, cy + u * 0.55); p.close();
        c.drawPath(p, f);
        break;
      }
      case Icon.ROAD: {
        p.reset(); p.moveTo(cx - u * 0.25, cy - u * 0.85); p.lineTo(cx + u * 0.25, cy - u * 0.85); p.lineTo(cx + u * 0.85, cy + u * 0.85); p.lineTo(cx - u * 0.85, cy + u * 0.85); p.close();
        c.drawPath(p, f);
        s.color = Theme.withAlpha(0xff0a1030 | 0, alpha); s.strokeWidth = size * 0.07;
        c.drawLine(cx, cy - u * 0.65, cx, cy - u * 0.35, s); c.drawLine(cx, cy - u * 0.05, cx, cy + u * 0.3, s); c.drawLine(cx, cy + u * 0.55, cx, cy + u * 0.8, s);
        break;
      }
      case Icon.GLASS: {
        r.set(cx - u * 0.62, cy - u * 0.82, cx + u * 0.62, cy + u * 0.82);
        f.color = Theme.withAlpha(color, alpha * 0.35); c.drawRect(r, f);
        s.strokeWidth = size * 0.07; c.drawRect(r, s);
        s.strokeWidth = size * 0.05;
        c.drawLine(cx + u * 0.1, cy - u * 0.1, cx - u * 0.4, cy - u * 0.7, s);
        c.drawLine(cx + u * 0.1, cy - u * 0.1, cx + u * 0.55, cy - u * 0.4, s);
        c.drawLine(cx + u * 0.1, cy - u * 0.1, cx + u * 0.3, cy + u * 0.75, s);
        c.drawLine(cx + u * 0.1, cy - u * 0.1, cx - u * 0.55, cy + u * 0.3, s);
        break;
      }
      case Icon.UP: case Icon.DOWN: {
        const dir = icon === Icon.UP ? -1 : 1;
        s.strokeWidth = size * 0.13;
        c.drawLine(cx, cy - dir * u * 0.7, cx, cy + dir * u * 0.5, s);
        c.drawLine(cx - u * 0.45, cy + dir * u * 0.1, cx, cy + dir * u * 0.6, s);
        c.drawLine(cx + u * 0.45, cy + dir * u * 0.1, cx, cy + dir * u * 0.6, s);
        break;
      }
      case Icon.COMBO: {
        p.reset();
        for (let k = 0; k < 16; k++) {
          const rr = k % 2 === 0 ? u * 0.9 : u * 0.45;
          const a = (k * Math.PI) / 8;
          if (k === 0) p.moveTo(cx + rr * cos(a), cy + rr * sin(a)); else p.lineTo(cx + rr * cos(a), cy + rr * sin(a));
        }
        p.close(); c.drawPath(p, f);
        break;
      }
      case Icon.COIN: Theme.coin(c, cx, cy, u * 0.75, { alpha }); break;
      case Icon.TAP: {
        s.strokeWidth = size * 0.06;
        c.drawCircle(cx, cy - u * 0.3, u * 0.55, s);
        c.drawCircle(cx, cy - u * 0.3, u * 0.22, f);
        r.set(cx - u * 0.18, cy - u * 0.3, cx + u * 0.18, cy + u * 0.85); c.drawRoundRect(r, u * 0.18, u * 0.18, f);
        break;
      }
    }
  },
};
