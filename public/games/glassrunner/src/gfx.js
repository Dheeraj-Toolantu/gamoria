// A small stand-in for android.graphics on top of the HTML canvas, so the game's
// drawing code ports over almost line for line. Colours are Android ARGB Ints
// (e.g. 0xFF29E6FF | 0). Angles are in degrees, as on Android.

// ------------------------------------------------------------------ colours
const cssCache = new Map();
/** CSS colour for an ARGB Int, with an extra alpha multiplier. */
export function css(c, mul = 1) {
  const a = ((c >>> 24) & 255) * mul;
  const key = mul === 1 ? c : c + ':' + mul;
  let s = cssCache.get(key);
  if (s === undefined) {
    s = `rgba(${(c >>> 16) & 255},${(c >>> 8) & 255},${c & 255},${Math.round((a / 255) * 1000) / 1000})`;
    if (cssCache.size > 20000) cssCache.clear();
    cssCache.set(key, s);
  }
  return s;
}
const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
export const Color = {
  BLACK: 0xff000000 | 0, WHITE: 0xffffffff | 0, TRANSPARENT: 0, RED: 0xffff0000 | 0, GREEN: 0xff00ff00 | 0, BLUE: 0xff0000ff | 0,
  YELLOW: 0xffffff00 | 0, CYAN: 0xff00ffff | 0, MAGENTA: 0xffff00ff | 0, GRAY: 0xff888888 | 0, DKGRAY: 0xff444444 | 0, LTGRAY: 0xffcccccc | 0,
  argb: (a, r, g, b) => ((clamp255(a) << 24) | (clamp255(r) << 16) | (clamp255(g) << 8) | clamp255(b)) | 0,
  rgb: (r, g, b) => ((255 << 24) | (clamp255(r) << 16) | (clamp255(g) << 8) | clamp255(b)) | 0,
  alpha: (c) => (c >>> 24) & 255, red: (c) => (c >>> 16) & 255, green: (c) => (c >>> 8) & 255, blue: (c) => c & 255,
  parseColor(s) { const h = s.replace('#', ''); const v = parseInt(h, 16); return (h.length === 6 ? (0xff000000 | v) : v) | 0; },
};

// ------------------------------------------------------------------ geometry
export class RectF {
  constructor(l = 0, t = 0, r = 0, b = 0) { if (l instanceof RectF) this.set(l); else { this.left = l; this.top = t; this.right = r; this.bottom = b; } }
  set(l, t, r, b) { if (l instanceof RectF) { this.left = l.left; this.top = l.top; this.right = l.right; this.bottom = l.bottom; } else { this.left = l; this.top = t; this.right = r; this.bottom = b; } return this; }
  width() { return this.right - this.left; }
  height() { return this.bottom - this.top; }
  centerX() { return (this.left + this.right) / 2; }
  centerY() { return (this.top + this.bottom) / 2; }
  inset(dx, dy) { this.left += dx; this.top += dy; this.right -= dx; this.bottom -= dy; }
  offset(dx, dy) { this.left += dx; this.top += dy; this.right += dx; this.bottom += dy; }
  offsetTo(x, y) { const w = this.width(), h = this.height(); this.left = x; this.top = y; this.right = x + w; this.bottom = y + h; }
  contains(x, y) { return this.left < this.right && this.top < this.bottom && x >= this.left && x < this.right && y >= this.top && y < this.bottom; }
  isEmpty() { return this.left >= this.right || this.top >= this.bottom; }
  setEmpty() { this.left = this.top = this.right = this.bottom = 0; }
  union(o) { if (o.isEmpty()) return; if (this.isEmpty()) { this.set(o); return; } this.left = Math.min(this.left, o.left); this.top = Math.min(this.top, o.top); this.right = Math.max(this.right, o.right); this.bottom = Math.max(this.bottom, o.bottom); }
  intersects(l, t, r, b) { return this.left < r && l < this.right && this.top < b && t < this.bottom; }
  sort() { if (this.left > this.right) [this.left, this.right] = [this.right, this.left]; if (this.top > this.bottom) [this.top, this.bottom] = [this.bottom, this.top]; }
}
/** android.graphics.Rect (ints); only used as a source rect or null. */
export class Rect extends RectF {}

// ------------------------------------------------------------------ shaders
export const Shader = { TileMode: { CLAMP: 'clamp', REPEAT: 'repeat', MIRROR: 'mirror' } };
function stops(a, b) {
  // (color0, color1) or (colors[], positions[] | null)
  if (Array.isArray(a)) return a.map((c, i) => [b ? b[i] : a.length === 1 ? 0 : i / (a.length - 1), c]);
  return [[0, a], [1, b]];
}
class Gradient {
  grad(ctx, mul) {
    if (this._ctx === ctx && this._mul === mul) return this._g;
    const g = this.make(ctx);
    for (const [p, c] of this.stops) g.addColorStop(Math.min(1, Math.max(0, p)), css(c, mul));
    this._ctx = ctx; this._mul = mul; this._g = g;
    return g;
  }
}
export class LinearGradient extends Gradient {
  constructor(x0, y0, x1, y1, a, b, tile) { super(); this.x0 = x0; this.y0 = y0; this.x1 = x1; this.y1 = y1; this.stops = stops(a, b); this.tile = tile; }
  make(ctx) { return ctx.createLinearGradient(this.x0, this.y0, this.x1, this.y1); }
}
export class RadialGradient extends Gradient {
  constructor(cx, cy, r, a, b, tile) { super(); this.cx = cx; this.cy = cy; this.r = Math.max(r, 1e-4); this.stops = stops(a, b); this.tile = tile; }
  make(ctx) { return ctx.createRadialGradient(this.cx, this.cy, 0, this.cx, this.cy, this.r); }
}

// ------------------------------------------------------------------ fonts
export class Typeface {
  constructor(family = 'sans-serif', weight = 700) { this.family = family; this.weight = weight; }
}
Typeface.DEFAULT = new Typeface('sans-serif', 400);
Typeface.DEFAULT_BOLD = new Typeface('sans-serif', 700);

export const PorterDuff = { Mode: { SRC_IN: 'source-in', SRC_ATOP: 'source-atop', MULTIPLY: 'multiply' } };
export class PorterDuffColorFilter {
  constructor(color, mode = PorterDuff.Mode.SRC_IN) { this.color = color; this.mode = mode; }
}

// ------------------------------------------------------------------ paint
let measureCtx = null;
export class Paint {
  constructor(flagsOrPaint = 0) {
    this.color = 0xff000000 | 0;
    this.style = Paint.Style.FILL;
    this.strokeWidth = 0;
    this.strokeCap = Paint.Cap.BUTT;
    this.strokeJoin = Paint.Join.MITER;
    this.shader = null;
    this.textSize = 12;
    this.textAlign = Paint.Align.LEFT;
    this.typeface = Typeface.DEFAULT;
    this.textSkewX = 0;
    this.colorFilter = null;
    this.isAntiAlias = !!(flagsOrPaint & 1);
    this.isFilterBitmap = !!(flagsOrPaint & 2);
    if (flagsOrPaint instanceof Paint) this.set(flagsOrPaint);
  }
  get alpha() { return (this.color >>> 24) & 255; }
  set alpha(a) { this.color = ((clamp255(a) << 24) | (this.color & 0xffffff)) | 0; }
  reset() { this.set(new Paint()); }
  setAlpha(a) { this.alpha = a; }
  setColor(c) { this.color = c | 0; }
  setARGB(a, r, g, b) { this.color = Color.argb(a, r, g, b); }
  set(o) { for (const k of ['color', 'style', 'strokeWidth', 'strokeCap', 'strokeJoin', 'shader', 'textSize', 'textAlign', 'typeface', 'textSkewX', 'colorFilter', 'isAntiAlias', 'isFilterBitmap']) this[k] = o[k]; }
  font() { return `${this.typeface.weight} ${this.textSize}px ${this.typeface.family}`; }
  measureText(s) {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    measureCtx.font = this.font();
    return measureCtx.measureText(String(s)).width;
  }
}
Paint.ANTI_ALIAS_FLAG = 1;
Paint.FILTER_BITMAP_FLAG = 2;
Paint.Style = { FILL: 'fill', STROKE: 'stroke', FILL_AND_STROKE: 'fill_and_stroke' };
Paint.Cap = { BUTT: 'butt', ROUND: 'round', SQUARE: 'square' };
Paint.Join = { MITER: 'miter', ROUND: 'round', BEVEL: 'bevel' };
Paint.Align = { LEFT: 'left', CENTER: 'center', RIGHT: 'right' };

// ------------------------------------------------------------------ path
const RAD = Math.PI / 180;
export class Path {
  constructor(src) { this.p = new Path2D(); this.fillType = Path.FillType.WINDING; this.cx = 0; this.cy = 0; this.sx = 0; this.sy = 0; this.empty = true; if (src instanceof Path) this.set(src); }
  set(o) { this.p = new Path2D(o.p); this.fillType = o.fillType; this.cx = o.cx; this.cy = o.cy; this.sx = o.sx; this.sy = o.sy; this.empty = o.empty; }
  reset() { this.p = new Path2D(); this.fillType = Path.FillType.WINDING; this.cx = this.cy = this.sx = this.sy = 0; this.empty = true; }
  rewind() { const ft = this.fillType; this.reset(); this.fillType = ft; }
  isEmpty() { return this.empty; }
  moveTo(x, y) { this.p.moveTo(x, y); this.cx = this.sx = x; this.cy = this.sy = y; this.empty = false; }
  lineTo(x, y) { if (this.empty) this.moveTo(0, 0); this.p.lineTo(x, y); this.cx = x; this.cy = y; }
  rMoveTo(dx, dy) { this.moveTo(this.cx + dx, this.cy + dy); }
  rLineTo(dx, dy) { this.lineTo(this.cx + dx, this.cy + dy); }
  quadTo(x1, y1, x2, y2) { if (this.empty) this.moveTo(0, 0); this.p.quadraticCurveTo(x1, y1, x2, y2); this.cx = x2; this.cy = y2; }
  cubicTo(x1, y1, x2, y2, x3, y3) { if (this.empty) this.moveTo(0, 0); this.p.bezierCurveTo(x1, y1, x2, y2, x3, y3); this.cx = x3; this.cy = y3; }
  close() { this.p.closePath(); this.cx = this.sx; this.cy = this.sy; }
  /** arcTo(oval, startAngle, sweepAngle, forceMoveTo = false); degrees, clockwise positive. */
  arcTo(a, b, c, d, e, f, g) {
    let l, t, r, bt, start, sweep, force;
    if (a instanceof RectF) { l = a.left; t = a.top; r = a.right; bt = a.bottom; start = b; sweep = c; force = !!d; } else { l = a; t = b; r = c; bt = d; start = e; sweep = f; force = !!g; }
    const cx = (l + r) / 2, cy = (t + bt) / 2, rx = Math.abs(r - l) / 2, ry = Math.abs(bt - t) / 2;
    const s = start * RAD, en = (start + sweep) * RAD;
    const x0 = cx + rx * Math.cos(s), y0 = cy + ry * Math.sin(s);
    if (force || this.empty) this.moveTo(x0, y0);
    this.p.ellipse(cx, cy, rx, ry, 0, s, en, sweep < 0);
    this.cx = cx + rx * Math.cos(en); this.cy = cy + ry * Math.sin(en);
  }
  addArc(oval, start, sweep) { this.arcTo(oval, start, sweep, true); }
  addCircle(x, y, r, dir = Path.Direction.CW) {
    const ccw = dir === Path.Direction.CCW;
    this.p.moveTo(x + r, y); this.p.arc(x, y, r, 0, ccw ? -2 * Math.PI : 2 * Math.PI, ccw); this.p.closePath();
    this.cx = this.sx = x + r; this.cy = this.sy = y; this.empty = false;
  }
  addOval(a, b, c, d, e) {
    let l, t, r, bt, dir;
    if (a instanceof RectF) { l = a.left; t = a.top; r = a.right; bt = a.bottom; dir = b; } else { l = a; t = b; r = c; bt = d; dir = e; }
    const ccw = dir === Path.Direction.CCW, cx = (l + r) / 2, cy = (t + bt) / 2;
    this.p.moveTo(r, cy); this.p.ellipse(cx, cy, Math.abs(r - l) / 2, Math.abs(bt - t) / 2, 0, 0, ccw ? -2 * Math.PI : 2 * Math.PI, ccw); this.p.closePath();
    this.cx = this.sx = r; this.cy = this.sy = cy; this.empty = false;
  }
  addRect(a, b, c, d, e) {
    let l, t, r, bt, dir;
    if (a instanceof RectF) { l = a.left; t = a.top; r = a.right; bt = a.bottom; dir = b; } else { l = a; t = b; r = c; bt = d; dir = e; }
    if (dir === Path.Direction.CCW) { this.p.moveTo(l, t); this.p.lineTo(l, bt); this.p.lineTo(r, bt); this.p.lineTo(r, t); }
    else { this.p.moveTo(l, t); this.p.lineTo(r, t); this.p.lineTo(r, bt); this.p.lineTo(l, bt); }
    this.p.closePath(); this.cx = this.sx = l; this.cy = this.sy = t; this.empty = false;
  }
  /** addRoundRect(rect, rx, ry, dir) or addRoundRect(l, t, r, b, rx, ry, dir) */
  addRoundRect(a, b, c, d, e, f, g) {
    let l, t, r, bt, rx, ry, dir;
    if (a instanceof RectF) { l = a.left; t = a.top; r = a.right; bt = a.bottom; rx = b; ry = c; dir = d; } else { l = a; t = b; r = c; bt = d; rx = e; ry = f; dir = g; }
    if (Array.isArray(rx)) { ry = rx[1]; rx = rx[0]; }
    rx = Math.min(Math.abs(rx), Math.abs(r - l) / 2); ry = Math.min(Math.abs(ry), Math.abs(bt - t) / 2);
    roundRectPath(this.p, l, t, r, bt, rx, ry, dir === Path.Direction.CCW);
    this.cx = this.sx = l + rx; this.cy = this.sy = t; this.empty = false;
  }
  addPath(o, dx = 0, dy = 0) { if (dx || dy) this.p.addPath(o.p, new DOMMatrix([1, 0, 0, 1, dx, dy])); else this.p.addPath(o.p); this.empty = this.empty && o.empty; }
  offset(dx, dy) { const q = new Path2D(); q.addPath(this.p, new DOMMatrix([1, 0, 0, 1, dx, dy])); this.p = q; this.cx += dx; this.cy += dy; this.sx += dx; this.sy += dy; }
}
Path.Direction = { CW: 'cw', CCW: 'ccw' };
Path.FillType = { WINDING: 'nonzero', EVEN_ODD: 'evenodd', INVERSE_WINDING: 'nonzero', INVERSE_EVEN_ODD: 'evenodd' };

function roundRectPath(p, l, t, r, b, rx, ry, ccw) {
  if (rx <= 0 || ry <= 0) { p.moveTo(l, t); if (ccw) { p.lineTo(l, b); p.lineTo(r, b); p.lineTo(r, t); } else { p.lineTo(r, t); p.lineTo(r, b); p.lineTo(l, b); } p.closePath(); return; }
  const H = Math.PI / 2;
  if (!ccw) {
    p.moveTo(l + rx, t); p.lineTo(r - rx, t); p.ellipse(r - rx, t + ry, rx, ry, 0, -H, 0);
    p.lineTo(r, b - ry); p.ellipse(r - rx, b - ry, rx, ry, 0, 0, H);
    p.lineTo(l + rx, b); p.ellipse(l + rx, b - ry, rx, ry, 0, H, 2 * H);
    p.lineTo(l, t + ry); p.ellipse(l + rx, t + ry, rx, ry, 0, 2 * H, 3 * H);
  } else {
    p.moveTo(l + rx, t); p.ellipse(l + rx, t + ry, rx, ry, 0, -H, -2 * H, true);
    p.lineTo(l, b - ry); p.ellipse(l + rx, b - ry, rx, ry, 0, 2 * H, H, true);
    p.lineTo(r - rx, b); p.ellipse(r - rx, b - ry, rx, ry, 0, H, 0, true);
    p.lineTo(r, t + ry); p.ellipse(r - rx, t + ry, rx, ry, 0, 0, -H, true);
  }
  p.closePath();
}

// ------------------------------------------------------------------ bitmaps and matrices
function makeCanvas(w, h) {
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}
export class Bitmap {
  constructor(w, h) { this.el = makeCanvas(w, h); this.width = this.el.width; this.height = this.el.height; this.tints = null; }
  static createBitmap(w, h) { return new Bitmap(w, h); }
  eraseColor(c) { const x = this.el.getContext('2d'); x.clearRect(0, 0, this.width, this.height); if (c) { x.fillStyle = css(c); x.fillRect(0, 0, this.width, this.height); } this.tints = null; }
  recycle() {}
  /** A copy of this bitmap filled with [color] wherever it is opaque (PorterDuff SRC_IN). */
  tinted(color) {
    if (!this.tints) this.tints = new Map();
    let t = this.tints.get(color);
    if (!t) {
      t = makeCanvas(this.width, this.height); const x = t.getContext('2d');
      x.drawImage(this.el, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = css(color); x.fillRect(0, 0, t.width, t.height);
      this.tints.set(color, t);
    }
    return t;
  }
}
Bitmap.Config = { ARGB_8888: 'argb8888', RGB_565: 'rgb565' };

/** Only setPolyToPoly with 4 points is used: a perspective mapping of a bitmap onto a quad. */
export class Matrix {
  constructor() { this.src = null; this.dst = null; this.h = null; }
  reset() { this.h = null; }
  setPolyToPoly(src, si, dst, di, count) {
    if (count !== 4) return false;
    this.src = src.slice(si, si + 8); this.dst = dst.slice(di, di + 8);
    this.h = homography(this.src, this.dst);
    return !!this.h;
  }
}
// Solves for the 3x3 homography taking 4 source points to 4 destination points.
function homography(s, d) {
  const A = [], B = [];
  for (let i = 0; i < 4; i++) {
    const x = s[2 * i], y = s[2 * i + 1], u = d[2 * i], v = d[2 * i + 1];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
  }
  // Gaussian elimination with partial pivoting.
  for (let c = 0; c < 8; c++) {
    let piv = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (Math.abs(A[piv][c]) < 1e-12) return null;
    [A[c], A[piv]] = [A[piv], A[c]]; [B[c], B[piv]] = [B[piv], B[c]];
    for (let r = c + 1; r < 8; r++) { const f = A[r][c] / A[c][c]; if (!f) continue; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; B[r] -= f * B[c]; }
  }
  const h = new Array(8);
  for (let r = 7; r >= 0; r--) { let sum = B[r]; for (let k = r + 1; k < 8; k++) sum -= A[r][k] * h[k]; h[r] = sum / A[r][r]; }
  return h;
}
function mapPt(h, x, y) { const w = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; }

// ------------------------------------------------------------------ canvas
export class Canvas {
  /** new Canvas(bitmap) to draw into a bitmap, or new Canvas(ctx2d) for the screen. */
  constructor(target) {
    if (target instanceof Bitmap) { this.bitmap = target; this.ctx = target.el.getContext('2d'); target.tints = null; }
    else this.ctx = target;
    this.alphaStack = [];
    this.layerAlpha = 1;
  }
  get width() { return this.ctx.canvas.width; }
  get height() { return this.ctx.canvas.height; }

  save() { this.ctx.save(); this.alphaStack.push(this.layerAlpha); return this.alphaStack.length; }
  /** An approximation: later drawing is faded by [alpha] (0-255) until restore(). */
  saveLayerAlpha(l, t, r, b, alpha) { const n = this.save(); this.layerAlpha *= (typeof l === 'object' && l ? t : alpha) / 255; return n; }
  saveLayer() { return this.save(); }
  restore() { this.ctx.restore(); if (this.alphaStack.length) this.layerAlpha = this.alphaStack.pop(); }
  restoreToCount(n) { while (this.alphaStack.length >= n && this.alphaStack.length) this.restore(); }
  translate(dx, dy) { this.ctx.translate(dx, dy); }
  scale(sx, sy = sx, px, py) { if (px !== undefined) { this.ctx.translate(px, py); this.ctx.scale(sx, sy); this.ctx.translate(-px, -py); } else this.ctx.scale(sx, sy); }
  rotate(deg, px, py) { if (px !== undefined) { this.ctx.translate(px, py); this.ctx.rotate(deg * RAD); this.ctx.translate(-px, -py); } else this.ctx.rotate(deg * RAD); }
  skew(sx, sy) { this.ctx.transform(1, sy, sx, 1, 0, 0); }
  clipRect(a, b, c, d) { const x = this.ctx; x.beginPath(); if (a instanceof RectF) x.rect(a.left, a.top, a.width(), a.height()); else x.rect(a, b, c - a, d - b); x.clip(); return true; }
  clipPath(path) { this.ctx.clip(path.p, path.fillType); return true; }

  // Applies a paint for filling or stroking; returns false when nothing would show.
  fillWith(p) {
    const x = this.ctx;
    if (p.shader) { x.fillStyle = p.shader.grad(x, 1); x.globalAlpha = this.layerAlpha * (p.alpha / 255); }
    else { if (!(p.color >>> 24)) return false; x.fillStyle = css(p.color); x.globalAlpha = this.layerAlpha; }
    return true;
  }
  strokeWith(p) {
    const x = this.ctx;
    if (p.shader) { x.strokeStyle = p.shader.grad(x, 1); x.globalAlpha = this.layerAlpha * (p.alpha / 255); }
    else { if (!(p.color >>> 24)) return false; x.strokeStyle = css(p.color); x.globalAlpha = this.layerAlpha; }
    let w = p.strokeWidth;
    if (w <= 0) { const m = x.getTransform(); w = 1 / (Math.hypot(m.a, m.b) || 1); } // hairline
    x.lineWidth = w; x.lineCap = p.strokeCap; x.lineJoin = p.strokeJoin;
    return true;
  }
  paintPath(path2d, p, fillRule = 'nonzero') {
    const x = this.ctx;
    if (p.style !== Paint.Style.STROKE && this.fillWith(p)) x.fill(path2d, fillRule);
    if (p.style !== Paint.Style.FILL && this.strokeWith(p)) x.stroke(path2d);
  }

  drawColor(c) {
    const x = this.ctx; x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1;
    if (this.bitmap) x.clearRect(0, 0, x.canvas.width, x.canvas.height);
    x.fillStyle = css(c); x.fillRect(0, 0, x.canvas.width, x.canvas.height); x.restore();
  }
  drawARGB(a, r, g, b) { this.drawColor(Color.argb(a, r, g, b)); }
  drawPaint(p) { const x = this.ctx; x.save(); x.setTransform(1, 0, 0, 1, 0, 0); if (this.fillWith(p)) x.fillRect(0, 0, x.canvas.width, x.canvas.height); x.restore(); }

  /** drawRect(l, t, r, b, paint) or drawRect(rect, paint) */
  drawRect(a, b, c, d, e) {
    let l, t, r, bt, p;
    if (a instanceof RectF) { l = a.left; t = a.top; r = a.right; bt = a.bottom; p = b; } else { l = a; t = b; r = c; bt = d; p = e; }
    const x = this.ctx;
    if (p.style !== Paint.Style.STROKE && this.fillWith(p)) x.fillRect(l, t, r - l, bt - t);
    if (p.style !== Paint.Style.FILL && this.strokeWith(p)) x.strokeRect(l, t, r - l, bt - t);
  }
  /** drawRoundRect(rect, rx, ry, paint) or drawRoundRect(l, t, r, b, rx, ry, paint) */
  drawRoundRect(a, b, c, d, e, f, g) {
    let l, t, r, bt, rx, ry, p;
    if (a instanceof RectF) { l = a.left; t = a.top; r = a.right; bt = a.bottom; rx = b; ry = c; p = d; } else { l = a; t = b; r = c; bt = d; rx = e; ry = f; p = g; }
    if (r < l) [l, r] = [r, l]; if (bt < t) [t, bt] = [bt, t];
    rx = Math.min(Math.abs(rx), (r - l) / 2); ry = Math.min(Math.abs(ry), (bt - t) / 2);
    const path = new Path2D(); roundRectPath(path, l, t, r, bt, rx, ry, false);
    this.paintPath(path, p);
  }
  drawCircle(cx, cy, r, p) {
    if (r <= 0) return;
    const path = new Path2D(); path.arc(cx, cy, r, 0, 2 * Math.PI); this.paintPath(path, p);
  }
  /** drawOval(rect, paint) or drawOval(l, t, r, b, paint) */
  drawOval(a, b, c, d, e) {
    let l, t, r, bt, p;
    if (a instanceof RectF) { l = a.left; t = a.top; r = a.right; bt = a.bottom; p = b; } else { l = a; t = b; r = c; bt = d; p = e; }
    const rx = Math.abs(r - l) / 2, ry = Math.abs(bt - t) / 2; if (rx <= 0 || ry <= 0) return;
    const path = new Path2D(); path.ellipse((l + r) / 2, (t + bt) / 2, rx, ry, 0, 0, 2 * Math.PI); this.paintPath(path, p);
  }
  /** drawArc(oval, start, sweep, useCenter, paint) or drawArc(l, t, r, b, start, sweep, useCenter, paint) */
  drawArc(a, b, c, d, e, f, g, h) {
    let l, t, r, bt, start, sweep, useCenter, p;
    if (a instanceof RectF) { l = a.left; t = a.top; r = a.right; bt = a.bottom; start = b; sweep = c; useCenter = d; p = e; }
    else { l = a; t = b; r = c; bt = d; start = e; sweep = f; useCenter = g; p = h; }
    const cx = (l + r) / 2, cy = (t + bt) / 2, rx = Math.abs(r - l) / 2, ry = Math.abs(bt - t) / 2;
    if (rx <= 0 || ry <= 0 || !sweep) return;
    if (sweep >= 360) sweep = 359.999; if (sweep <= -360) sweep = -359.999;
    const path = new Path2D();
    if (useCenter) path.moveTo(cx, cy);
    path.ellipse(cx, cy, rx, ry, 0, start * RAD, (start + sweep) * RAD, sweep < 0);
    if (useCenter) path.closePath();
    this.paintPath(path, p);
  }
  drawLine(x0, y0, x1, y1, p) {
    const x = this.ctx; if (!this.strokeWith(p)) return;
    x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke();
  }
  drawLines(pts, p) { const x = this.ctx; if (!this.strokeWith(p)) return; x.beginPath(); for (let i = 0; i + 3 < pts.length; i += 4) { x.moveTo(pts[i], pts[i + 1]); x.lineTo(pts[i + 2], pts[i + 3]); } x.stroke(); }
  drawPoint(px, py, p) { const w = Math.max(p.strokeWidth, 1); const q = new Paint(p); q.style = Paint.Style.FILL; if (p.strokeCap === Paint.Cap.ROUND) this.drawCircle(px, py, w / 2, q); else this.drawRect(px - w / 2, py - w / 2, px + w / 2, py + w / 2, q); }
  drawPath(path, p) { this.paintPath(path.p, p, path.fillType); }

  drawText(s, x0, y0, p) {
    s = String(s); const x = this.ctx;
    x.font = p.font(); x.textAlign = p.textAlign; x.textBaseline = 'alphabetic';
    const skew = p.textSkewX;
    if (skew) { x.save(); x.translate(x0, y0); x.transform(1, 0, skew, 1, 0, 0); x0 = 0; y0 = 0; }
    if (p.style !== Paint.Style.STROKE && this.fillWith(p)) x.fillText(s, x0, y0);
    if (p.style !== Paint.Style.FILL && this.strokeWith(p)) x.strokeText(s, x0, y0);
    if (skew) x.restore();
  }

  /**
   * drawBitmap(bmp, src|null, dstRect, paint), drawBitmap(bmp, matrix, paint)
   * or drawBitmap(bmp, left, top, paint).
   */
  drawBitmap(bmp, a, b, c) {
    const x = this.ctx;
    let p, img = bmp.el;
    if (a instanceof Matrix) p = b; else if (typeof a === 'number') p = c; else p = c;
    if (p && p.colorFilter) img = bmp.tinted(p.colorFilter.color);
    x.globalAlpha = this.layerAlpha * (p ? p.alpha / 255 : 1);
    x.imageSmoothingEnabled = true;
    if (a instanceof Matrix) { if (a.h) this.drawProjected(img, a); return; }
    if (typeof a === 'number') { x.drawImage(img, a, b); return; }
    const dst = b;
    if (a) x.drawImage(img, a.left, a.top, a.right - a.left, a.bottom - a.top, dst.left, dst.top, dst.right - dst.left, dst.bottom - dst.top);
    else x.drawImage(img, dst.left, dst.top, dst.right - dst.left, dst.bottom - dst.top);
  }
  // Draws a bitmap through a perspective mapping, approximated by affine-mapped
  // vertical strips (the canvas has no projective transform).
  drawProjected(img, m) {
    const x = this.ctx, h = m.h, s = m.src;
    const xs = [s[0], s[2], s[4], s[6]], ys = [s[1], s[3], s[5], s[7]];
    const u0 = Math.min(...xs), u1 = Math.max(...xs), v0 = Math.min(...ys), v1 = Math.max(...ys);
    const N = 6;
    for (let i = 0; i < N; i++) {
      const ua = u0 + ((u1 - u0) * i) / N, ub = u0 + ((u1 - u0) * (i + 1)) / N;
      const pa = mapPt(h, ua, v0), pb = mapPt(h, ub, v0), pc = mapPt(h, ub, v1), pd = mapPt(h, ua, v1);
      this.tri(img, ua, v0, ub, v0, ub, v1, pa, pb, pc);
      this.tri(img, ua, v0, ub, v1, ua, v1, pa, pc, pd);
    }
  }
  // Draws the triangle (sx0,sy0)-(sx1,sy1)-(sx2,sy2) of img onto d0-d1-d2.
  tri(img, sx0, sy0, sx1, sy1, sx2, sy2, d0, d1, d2) {
    const x = this.ctx;
    const den = sx0 * (sy1 - sy2) + sx1 * (sy2 - sy0) + sx2 * (sy0 - sy1);
    if (!den) return;
    const a = (d0[0] * (sy1 - sy2) + d1[0] * (sy2 - sy0) + d2[0] * (sy0 - sy1)) / den;
    const cc = (d0[0] * (sx2 - sx1) + d1[0] * (sx0 - sx2) + d2[0] * (sx1 - sx0)) / den;
    const e = (d0[0] * (sx1 * sy2 - sx2 * sy1) + d1[0] * (sx2 * sy0 - sx0 * sy2) + d2[0] * (sx0 * sy1 - sx1 * sy0)) / den;
    const b = (d0[1] * (sy1 - sy2) + d1[1] * (sy2 - sy0) + d2[1] * (sy0 - sy1)) / den;
    const d = (d0[1] * (sx2 - sx1) + d1[1] * (sx0 - sx2) + d2[1] * (sx1 - sx0)) / den;
    const f = (d0[1] * (sx1 * sy2 - sx2 * sy1) + d1[1] * (sx2 * sy0 - sx0 * sy2) + d2[1] * (sx0 * sy1 - sx1 * sy0)) / den;
    // Grow the clip triangle a little so neighbouring strips leave no seams.
    const mx = (d0[0] + d1[0] + d2[0]) / 3, my = (d0[1] + d1[1] + d2[1]) / 3;
    const grow = (pt) => { const dx = pt[0] - mx, dy = pt[1] - my, l = Math.hypot(dx, dy) || 1; return [pt[0] + (dx / l) * 0.6, pt[1] + (dy / l) * 0.6]; };
    const g0 = grow(d0), g1 = grow(d1), g2 = grow(d2);
    x.save();
    x.beginPath(); x.moveTo(g0[0], g0[1]); x.lineTo(g1[0], g1[1]); x.lineTo(g2[0], g2[1]); x.closePath(); x.clip();
    x.transform(a, b, cc, d, e, f);
    x.drawImage(img, 0, 0);
    x.restore();
  }
}

/** android.view.MotionEvent action codes. */
export const MotionEvent = { ACTION_DOWN: 0, ACTION_UP: 1, ACTION_MOVE: 2, ACTION_CANCEL: 3 };
