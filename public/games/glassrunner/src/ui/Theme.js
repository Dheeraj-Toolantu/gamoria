// Port of ui/Theme.kt: colours, fonts, shared paints and drawing helpers.
import { Color, LinearGradient, Paint, Path, RadialGradient, RectF, Shader, Typeface } from '../gfx.js';
import { clamp, atLeast, toInt, defineEnum, kfmt } from '../kt.js';

class Font {}
defineEnum(Font, { TITLE: [], HEAD: [], BODY: [], BODY_BOLD: [] });

function makePaint(setup) { const p = new Paint(Paint.ANTI_ALIAS_FLAG); setup(p); return p; }

const tmpRect = new RectF();
const tmpPath = new Path();
const starP = new Path();

/**
 * Visual identity: cinematic neon action. Dark navy/indigo surfaces, electric-cyan glass highlights,
 * hot orange-red action accents and bright gold coins. Oswald (bold condensed) for display text,
 * Nunito (rounded sans) for HUD and body labels.
 */
export const Theme = {
  BG: 0xff0c0626 | 0,
  SURFACE: 0xff111a3f | 0,
  CARD: 0xff18245a | 0,
  CYAN: 0xff29e6ff | 0,
  BLUE: 0xff3d7bff | 0,
  BORDER: 0xffa77bff | 0,
  ORANGE: 0xffff7a1a | 0,
  RED: 0xffff3b3b | 0,
  GOLD: 0xffffc531 | 0,
  SUCCESS: 0xff2be38a | 0,
  ALERT: 0xffff3b5c | 0,
  PINK: 0xffff3dd8 | 0,
  PURPLE: 0xff8b5cff | 0,
  TEXT: 0xffffffff | 0,
  TEXT_DIM: 0xff9fb3e8 | 0,
  INK: 0xff2a0e00 | 0,

  titleFont: null,
  headFont: null,
  bodyFont: null,
  bodyBold: null,

  /** The page has loaded the 'Oswald' and 'Nunito' variable font families before this runs. */
  init() {
    Theme.titleFont = new Typeface('Oswald', 700);
    Theme.headFont = new Typeface('Oswald', 600);
    Theme.bodyFont = new Typeface('Nunito', 700);
    Theme.bodyBold = new Typeface('Nunito', 900);
  },

  // ---------------------------------------------------------------- paints
  fill: makePaint((p) => { p.style = Paint.Style.FILL; }),
  stroke: makePaint((p) => { p.style = Paint.Style.STROKE; p.strokeCap = Paint.Cap.ROUND; p.strokeJoin = Paint.Join.ROUND; }),
  text: makePaint((p) => { p.textAlign = Paint.Align.CENTER; }),

  withAlpha(color, a) {
    return Color.argb(toInt(Color.alpha(color) * clamp(a, 0, 1)), Color.red(color), Color.green(color), Color.blue(color)) | 0;
  },

  lerpColor(a, b, t) {
    const k = clamp(t, 0, 1);
    return Color.argb(
      toInt(Color.alpha(a) + (Color.alpha(b) - Color.alpha(a)) * k),
      toInt(Color.red(a) + (Color.red(b) - Color.red(a)) * k),
      toInt(Color.green(a) + (Color.green(b) - Color.green(a)) * k),
      toInt(Color.blue(a) + (Color.blue(b) - Color.blue(a)) * k),
    );
  },

  shade(color, f) {
    return Color.argb(
      Color.alpha(color),
      clamp(toInt(Color.red(color) * f), 0, 255),
      clamp(toInt(Color.green(color) * f), 0, 255),
      clamp(toInt(Color.blue(color) * f), 0, 255),
    );
  },

  // ---------------------------------------------------------------- text
  Font,

  font(f) {
    switch (f) {
      case Font.TITLE: return Theme.titleFont;
      case Font.HEAD: return Theme.headFont;
      case Font.BODY: return Theme.bodyFont;
      case Font.BODY_BOLD: return Theme.bodyBold;
    }
    return Theme.headFont;
  },

  drawText(c, s, x, y, size, { color = Theme.TEXT, font = Font.HEAD, align = Paint.Align.CENTER, outline = 0, outlineW = 0, alpha = 1, skew = 0 } = {}) {
    const text = Theme.text;
    text.typeface = Theme.font(font);
    text.textSize = size;
    text.textAlign = align;
    text.shader = null;
    text.textSkewX = skew;
    if (outline !== 0 && outlineW > 0) {
      text.style = Paint.Style.STROKE;
      text.strokeWidth = outlineW;
      text.strokeJoin = Paint.Join.ROUND;
      text.color = Theme.withAlpha(outline, alpha);
      c.drawText(s, x, y, text);
    }
    text.style = Paint.Style.FILL;
    text.color = Theme.withAlpha(color, alpha);
    c.drawText(s, x, y, text);
    text.textSkewX = 0;
  },

  textWidth(s, size, { font = Font.HEAD } = {}) {
    const text = Theme.text;
    text.typeface = Theme.font(font);
    text.textSize = size;
    return text.measureText(s);
  },

  /** Punchy display text: gradient fill, dark outline, optional coloured glow and italic skew. */
  drawPunch(c, s, x, y, size, top, bottom, { outline = 0xff0a0620 | 0, glow = 0, alpha = 1, skew = -0.18, align = Paint.Align.CENTER } = {}) {
    const text = Theme.text;
    text.typeface = Theme.titleFont;
    text.textSize = size;
    text.textAlign = align;
    text.textSkewX = skew;
    text.shader = null;
    if (glow !== 0) {
      text.style = Paint.Style.STROKE;
      text.strokeJoin = Paint.Join.ROUND;
      text.strokeWidth = size * 0.32;
      text.color = Theme.withAlpha(glow, 0.22 * alpha);
      c.drawText(s, x, y, text);
    }
    text.style = Paint.Style.STROKE;
    text.strokeJoin = Paint.Join.ROUND;
    text.strokeWidth = size * 0.16;
    text.color = Theme.withAlpha(outline, alpha);
    c.drawText(s, x, y + size * 0.05, text);
    text.style = Paint.Style.FILL;
    text.shader = new LinearGradient(0, y - size * 0.75, 0, y + size * 0.05, Theme.withAlpha(top, alpha), Theme.withAlpha(bottom, alpha), Shader.TileMode.CLAMP);
    c.drawText(s, x, y, text);
    text.shader = null;
    text.textSkewX = 0;
  },

  /** Wraps text into lines that fit [maxW]. */
  wrap(s, size, maxW, { font = Font.BODY } = {}) {
    const words = s.split(' ');
    const lines = [];
    let cur = '';
    for (const w of words) {
      const t = cur.length === 0 ? w : `${cur} ${w}`;
      if (Theme.textWidth(t, size, { font }) > maxW && cur.length !== 0) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur.length !== 0) lines.push(cur);
    return lines;
  },

  drawWrapped(c, s, x, y, size, maxW, { color = Theme.TEXT, font = Font.BODY, lineH = 1.3, align = Paint.Align.CENTER, alpha = 1 } = {}) {
    const lines = Theme.wrap(s, size, maxW, { font });
    let yy = y;
    for (const l of lines) { Theme.drawText(c, l, x, yy, size, { color, font, align, alpha }); yy += size * lineH; }
    return yy;
  },

  // ---------------------------------------------------------------- shapes
  glow(c, x, y, r, color, { alpha = 1 } = {}) {
    if (r <= 0.5 || alpha <= 0.01) return;
    const fill = Theme.fill;
    fill.shader = new RadialGradient(x, y, r, [Theme.withAlpha(color, alpha), Theme.withAlpha(color, alpha * 0.3), 0], [0, 0.4, 1], Shader.TileMode.CLAMP);
    c.drawCircle(x, y, r, fill);
    fill.shader = null;
  },

  /** Dark navy panel with an electric-blue luminous border (secondary surface / cards). */
  panel(c, l, t, r, b, { radius = 22, border = Theme.BORDER, top = 0xf02c1a6a | 0, bottom = 0xf0130a3a | 0, alpha = 1, borderW = 2.5 } = {}) {
    const fill = Theme.fill, stroke = Theme.stroke;
    tmpRect.set(l, t + 5, r, b + 7);
    fill.shader = null;
    fill.color = Theme.withAlpha(0x77000000, alpha);
    c.drawRoundRect(tmpRect, radius, radius, fill);
    tmpRect.set(l, t, r, b);
    fill.shader = new LinearGradient(0, t, 0, b, Theme.withAlpha(top, alpha), Theme.withAlpha(bottom, alpha), Shader.TileMode.CLAMP);
    c.drawRoundRect(tmpRect, radius, radius, fill);
    fill.shader = null;
    if (borderW > 0) {
      stroke.shader = null;
      stroke.strokeWidth = borderW + 6;
      stroke.color = Theme.withAlpha(border, 0.14 * alpha);
      c.drawRoundRect(tmpRect, radius, radius, stroke);
      stroke.strokeWidth = borderW;
      stroke.shader = new LinearGradient(0, t, 0, b, Theme.withAlpha(Theme.lerpColor(border, Color.WHITE, 0.35), alpha), Theme.withAlpha(Theme.shade(border, 0.45), alpha), Shader.TileMode.CLAMP);
      c.drawRoundRect(tmpRect, radius, radius, stroke);
      stroke.shader = null;
    }
  },

  /** Translucent HUD card. */
  hudCard(c, l, t, r, b, { radius = 18, alpha = 1, border = 0x88a77bff | 0 } = {}) {
    const fill = Theme.fill, stroke = Theme.stroke;
    tmpRect.set(l, t, r, b);
    fill.shader = null;
    fill.color = Theme.withAlpha(0xc0140a3a | 0, alpha);
    c.drawRoundRect(tmpRect, radius, radius, fill);
    stroke.shader = null;
    stroke.strokeWidth = 2;
    stroke.color = Theme.withAlpha(border, alpha);
    c.drawRoundRect(tmpRect, radius, radius, stroke);
  },

  roundRect(c, l, t, r, b, radius, color) {
    const fill = Theme.fill;
    tmpRect.set(l, t, r, b);
    fill.shader = null;
    fill.color = color;
    c.drawRoundRect(tmpRect, radius, radius, fill);
  },

  gradientRect(c, l, t, r, b, radius, top, bottom) {
    const fill = Theme.fill;
    tmpRect.set(l, t, r, b);
    fill.shader = new LinearGradient(0, t, 0, b, top, bottom, Shader.TileMode.CLAMP);
    c.drawRoundRect(tmpRect, radius, radius, fill);
    fill.shader = null;
  },

  progressBar(c, l, t, w, h, frac, { color = Theme.CYAN, label = null, alpha = 1 } = {}) {
    const fill = Theme.fill, stroke = Theme.stroke;
    tmpRect.set(l, t, l + w, t + h);
    fill.shader = null;
    fill.color = Theme.withAlpha(0xff050820 | 0, alpha);
    c.drawRoundRect(tmpRect, h / 2, h / 2, fill);
    stroke.shader = null;
    stroke.strokeWidth = 2;
    stroke.color = Theme.withAlpha(0x662fa8ff, alpha);
    c.drawRoundRect(tmpRect, h / 2, h / 2, stroke);
    const f = clamp(frac, 0, 1);
    if (f > 0.01) {
      const fw = (w - 4) * f;
      tmpRect.set(l + 2, t + 2, l + 2 + atLeast(fw, h - 4), t + h - 2);
      fill.shader = new LinearGradient(0, t, 0, t + h, Theme.withAlpha(Theme.lerpColor(color, Color.WHITE, 0.4), alpha), Theme.withAlpha(Theme.shade(color, 0.7), alpha), Shader.TileMode.CLAMP);
      c.drawRoundRect(tmpRect, (h - 4) / 2, (h - 4) / 2, fill);
      fill.shader = null;
    }
    if (label != null) Theme.drawText(c, label, l + w / 2, t + h * 0.74, h * 0.7, { color: Theme.TEXT, font: Font.BODY_BOLD, outline: 0xff050820 | 0, outlineW: 3, alpha });
  },

  starPath(path, cx, cy, r, { inner = 0.48, points = 5, rot = -90 } = {}) {
    path.reset();
    const n = points * 2;
    for (let i = 0; i < n; i++) {
      const rr = i % 2 === 0 ? r : r * inner;
      const a = ((rot + (i * 360.0) / n) * Math.PI) / 180;
      const px = cx + rr * Math.cos(a);
      const py = cy + rr * Math.sin(a);
      if (i === 0) path.moveTo(px, py); else path.lineTo(px, py);
    }
    path.close();
  },

  star(c, cx, cy, r, { filled = true, alpha = 1 } = {}) {
    const fill = Theme.fill, stroke = Theme.stroke;
    Theme.starPath(starP, cx, cy, r);
    fill.shader = filled
      ? new LinearGradient(0, cy - r, 0, cy + r, Theme.withAlpha(0xfffff3a8 | 0, alpha), Theme.withAlpha(0xffffa800 | 0, alpha), Shader.TileMode.CLAMP)
      : new LinearGradient(0, cy - r, 0, cy + r, Theme.withAlpha(0xff2a3a78 | 0, alpha), Theme.withAlpha(0xff141e48 | 0, alpha), Shader.TileMode.CLAMP);
    c.drawPath(starP, fill);
    fill.shader = null;
    stroke.strokeWidth = r * 0.12;
    stroke.color = Theme.withAlpha(filled ? 0xffb35c00 | 0 : 0xff3d5aa8 | 0, alpha);
    c.drawPath(starP, stroke);
  },

  coin(c, cx, cy, r, { alpha = 1 } = {}) {
    const fill = Theme.fill, stroke = Theme.stroke;
    fill.shader = null;
    fill.color = Theme.withAlpha(0xffb36b00 | 0, alpha);
    c.drawCircle(cx, cy + r * 0.12, r, fill);
    fill.shader = new LinearGradient(0, cy - r, 0, cy + r, Theme.withAlpha(0xfffff4a0 | 0, alpha), Theme.withAlpha(0xffffb000 | 0, alpha), Shader.TileMode.CLAMP);
    c.drawCircle(cx, cy, r, fill);
    fill.shader = null;
    stroke.shader = null;
    stroke.strokeWidth = r * 0.14;
    stroke.color = Theme.withAlpha(0xffd98a00 | 0, alpha);
    c.drawCircle(cx, cy, r * 0.66, stroke);
    Theme.starPath(tmpPath, cx, cy, r * 0.45);
    fill.color = Theme.withAlpha(0xfffff4b0 | 0, alpha);
    c.drawPath(tmpPath, fill);
    fill.color = Theme.withAlpha(0xaaffffff | 0, alpha);
    c.drawCircle(cx - r * 0.3, cy - r * 0.32, r * 0.18, fill);
  },

  /** Coin balance badge. */
  coinBadge(c, x, y, w, h, value, { alpha = 1 } = {}) {
    const fill = Theme.fill, stroke = Theme.stroke;
    tmpRect.set(x, y, x + w, y + h);
    fill.shader = null;
    fill.color = Theme.withAlpha(0xcc060a22 | 0, alpha);
    c.drawRoundRect(tmpRect, h / 2, h / 2, fill);
    stroke.shader = null;
    stroke.strokeWidth = 2;
    stroke.color = Theme.withAlpha(0x99ffc531 | 0, alpha);
    c.drawRoundRect(tmpRect, h / 2, h / 2, stroke);
    Theme.coin(c, x + h * 0.5, y + h * 0.5, h * 0.36, { alpha });
    Theme.drawText(c, kfmt('%,d', value), x + h * 0.95 + (w - h * 1.15) / 2, y + h * 0.68, h * 0.5, { color: Theme.TEXT, font: Font.BODY_BOLD, alpha });
  },
};
