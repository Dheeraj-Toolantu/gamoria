// Port of render/Textures.kt.
import { Bitmap, Canvas, LinearGradient, Paint, Path, PorterDuff, PorterDuffColorFilter, RadialGradient, RectF, Shader } from '../gfx.js';
import { Catalog, Scenery } from '../core/Defs.js';
import { Theme } from '../ui/Theme.js';
import { KRandom, atLeast, getOrPut, hashCode, listOf, toInt } from '../kt.js';

const PI = Math.PI;
const WHITE = 0xFFFFFFFF | 0;
const BLACK = 0xFF000000 | 0;

/** Paint.reset(): back to a default paint. */
function resetPaint(p) { p.set(new Paint()); }

/** Procedurally painted, cached bitmaps: backdrops, facades and sprites (no image assets). */
export const Textures = {
  f: (() => { const p = new Paint(Paint.ANTI_ALIAS_FLAG); p.style = Paint.Style.FILL; return p; })(),
  s: (() => { const p = new Paint(Paint.ANTI_ALIAS_FLAG); p.style = Paint.Style.STROKE; p.strokeCap = Paint.Cap.ROUND; return p; })(),
  r: new RectF(),
  p: new Path(),
  backdrops: new Map(),
  facadesCache: new Map(),
  coinFramesCache: null,
  balls: new Map(),
  glowBmp: null,
  tints: new Map(),
  bmpPaint: new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG),

  clear() { Textures.backdrops.clear(); },

  // ------------------------------------------------------------------ sprites
  glow() {
    if (Textures.glowBmp) return Textures.glowBmp;
    const f = Textures.f;
    const b = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888);
    const c = new Canvas(b);
    f.shader = new RadialGradient(32, 32, 32, [WHITE, 0x66FFFFFF, 0x00FFFFFF], [0, 0.35, 1], Shader.TileMode.CLAMP);
    c.drawCircle(32, 32, 32, f);
    f.shader = null;
    Textures.glowBmp = b;
    return b;
  },

  tint(color) { return getOrPut(Textures.tints, color, () => new PorterDuffColorFilter(color, PorterDuff.Mode.SRC_IN)); },

  /** Draws a tinted soft glow centred at (x, y). */
  drawGlow(c, x, y, radius, color, alpha) {
    if (radius < 1 || alpha <= 0.01) return;
    const bmpPaint = Textures.bmpPaint, r = Textures.r;
    bmpPaint.colorFilter = Textures.tint(color);
    bmpPaint.alpha = toInt(Math.min(1, Math.max(0, alpha)) * 255);
    r.set(x - radius, y - radius, x + radius, y + radius);
    c.drawBitmap(Textures.glow(), null, r, bmpPaint);
    bmpPaint.colorFilter = null;
    bmpPaint.alpha = 255;
  },

  coinFrames() {
    if (Textures.coinFramesCache) return Textures.coinFramesCache;
    const { f, s, r, p } = Textures;
    const frames = listOf(12, (i) => {
      const b = Bitmap.createBitmap(72, 72, Bitmap.Config.ARGB_8888);
      resetPaint(f); f.isAntiAlias = true;
      const c = new Canvas(b);
      const a = i / 12 * 2 * PI;
      const w = atLeast(Math.abs(Math.cos(a)), 0.12);
      const cx = 36, cy = 36, rad = 30;
      // edge (thickness)
      f.shader = null;
      f.color = 0xFFB86A00 | 0;
      r.set(cx - rad * w - 4 * (1 - w), cy - rad, cx + rad * w + 4 * (1 - w), cy + rad);
      c.drawOval(r, f);
      r.set(cx - rad * w, cy - rad, cx + rad * w, cy + rad);
      f.shader = new LinearGradient(0, cy - rad, 0, cy + rad, (0xFFFFF6A8 | 0), (0xFFFFA500 | 0), Shader.TileMode.CLAMP);
      c.drawOval(r, f);
      f.shader = null;
      s.strokeWidth = 4;
      s.color = 0xFFD98200 | 0;
      r.set(cx - rad * w * 0.68, cy - rad * 0.68, cx + rad * w * 0.68, cy + rad * 0.68);
      c.drawOval(r, s);
      if (w > 0.3) { // embossed star
        c.save();
        c.scale(w, 1, cx, cy);
        Theme.starPath(p, cx, cy + 1.5, rad * 0.5);
        f.color = 0xFFC86E00 | 0; c.drawPath(p, f);
        Theme.starPath(p, cx, cy, rad * 0.5);
        f.shader = new LinearGradient(0, cy - rad * 0.5, 0, cy + rad * 0.5, (0xFFFFF8C8 | 0), (0xFFFFB800 | 0), Shader.TileMode.CLAMP);
        c.drawPath(p, f); f.shader = null;
        c.restore();
      }
      f.color = 0xCCFFFFFF | 0;
      c.drawCircle(cx - rad * w * 0.35, cy - rad * 0.4, 4.5, f);
      return b;
    });
    Textures.coinFramesCache = frames;
    return frames;
  },

  ball(def) {
    return getOrPut(Textures.balls, def.id, () => {
      const { f, s, r } = Textures;
      const b = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888);
      const c = new Canvas(b);
      f.shader = new RadialGradient(24, 22, 40, [WHITE, def.light, def.dark, Theme.shade(def.dark, 0.5)], [0, 0.18, 0.75, 1], Shader.TileMode.CLAMP);
      c.drawCircle(32, 32, 29, f);
      // reflected horizon band
      f.shader = new LinearGradient(0, 34, 0, 46, Theme.withAlpha(def.trail, 0.0), Theme.withAlpha(def.trail, 0.55), Shader.TileMode.CLAMP);
      r.set(8, 34, 56, 50);
      c.drawOval(r, f);
      f.shader = null;
      f.color = 0xEEFFFFFF | 0;
      c.drawCircle(22, 20, 6, f);
      if (def.id === 'magma' || def.id === 'plasma') {
        s.strokeWidth = 2.5;
        s.color = Theme.withAlpha(def.trail, 0.9);
        c.drawLine(20, 40, 32, 30, s); c.drawLine(32, 30, 44, 38, s); c.drawLine(32, 30, 34, 16, s);
      }
      if (def.id === 'prism') {
        const cols = [(0xFFFF4D6A | 0), (0xFFFFC531 | 0), (0xFF2BE38A | 0), (0xFF29E6FF | 0), (0xFF8B5CFF | 0)];
        cols.forEach((col, i) => { s.color = Theme.withAlpha(col, 0.6); s.strokeWidth = 3; r.set(10 + i * 2, 10 + i * 2, 54 - i * 2, 54 - i * 2); c.drawArc(r, 200, 60, false, s); });
      }
      return b;
    });
  },

  // ------------------------------------------------------------------ facades
  facades(w) { return getOrPut(Textures.facadesCache, w.id, () => listOf(4, (i) => Textures.facade(w, i))); },

  facade(w, v) {
    const { f, s, r } = Textures;
    const bw = 128, bh = 256;
    const b = Bitmap.createBitmap(bw, bh, Bitmap.Config.ARGB_8888);
    const c = new Canvas(b);
    const rnd = new KRandom((Math.imul(hashCode(w.id), 31) + v) | 0);
    switch (w.scenery) {
      case Scenery.CITY:
      case Scenery.BRIDGE: {
        const base = w.scenery === Scenery.CITY ? [(0xFF151A3A | 0), (0xFF1D1440 | 0), (0xFF0E1E36 | 0), (0xFF22183E | 0)][v]
          : [(0xFF1E0A32 | 0), (0xFF2A0C3A | 0), (0xFF140A2A | 0), (0xFF240A30 | 0)][v];
        f.shader = new LinearGradient(0, 0, 0, bh, Theme.lerpColor(base, BLACK, 0.1), Theme.lerpColor(base, BLACK, 0.45), Shader.TileMode.CLAMP);
        c.drawRect(0, 0, bw, bh, f);
        f.shader = null;
        const cols = 4 + v % 3;
        const rows = 14 + v * 2;
        const cw = bw / cols;
        const rh = bh / rows;
        const warm = w.scenery === Scenery.CITY ? [(0xFFFFD27A | 0), (0xFF7AE8FF | 0), (0xFFFF9AE0 | 0)] : [(0xFFFF6AE0 | 0), (0xFF6AF0FF | 0), (0xFFFFB070 | 0)];
        for (let yy = 0; yy < rows; yy++) for (let xx = 0; xx < cols; xx++) {
          const lit = rnd.nextFloat() < 0.42;
          f.color = lit ? Theme.withAlpha(warm[rnd.nextInt(warm.length)], 0.55 + rnd.nextFloat() * 0.45) : (0xFF0A0C1C | 0);
          c.drawRect(xx * cw + cw * 0.18, yy * rh + rh * 0.22, (xx + 1) * cw - cw * 0.18, (yy + 1) * rh - rh * 0.18, f);
        }
        if (v % 2 === 0) { // vertical neon trim
          f.color = Theme.withAlpha(v === 0 ? w.neonA : w.neonB, 0.9);
          c.drawRect(0, 0, 3, bh, f); c.drawRect(bw - 3, 0, bw, bh, f);
        }
        f.color = Theme.withAlpha(w.neonB, 0.85);
        c.drawRect(0, 0, bw, 3, f);
        break;
      }
      case Scenery.TEMPLE: {
        f.shader = new LinearGradient(0, 0, 0, bh, (0xFF7A5A48 | 0), (0xFF3A2820 | 0), Shader.TileMode.CLAMP);
        c.drawRect(0, 0, bw, bh, f);
        f.shader = null;
        s.strokeWidth = 2;
        s.color = 0x66221410;
        let yy = 0;
        let row = 0;
        while (yy < bh) {
          c.drawLine(0, yy, bw, yy, s);
          let xx = row % 2 === 0 ? 0 : 20;
          while (xx < bw) { c.drawLine(xx, yy, xx, yy + 18, s); xx += 40; }
          yy += 18; row++;
        }
        // carved arch / window
        f.color = 0xFF1E120C | 0;
        r.set(34, 70 + v * 10, 94, 200);
        c.drawRoundRect(r, 30, 30, f);
        f.color = Theme.withAlpha((0xFFFFB347 | 0), 0.75);
        r.set(48, 130 + v * 6, 80, 196);
        c.drawRoundRect(r, 16, 16, f);
        s.color = 0xAAFFD28A | 0; s.strokeWidth = 3;
        c.drawLine(10, 40, 118, 40, s);
        break;
      }
      case Scenery.FROZEN: {
        f.shader = new LinearGradient(0, 0, bw, bh, (0xFFE8F6FF | 0), (0xFF5A8AC8 | 0), Shader.TileMode.CLAMP);
        c.drawRect(0, 0, bw, bh, f);
        f.shader = null;
        s.strokeWidth = 2;
        for (let k = 0; k < 14; k++) {
          s.color = Theme.withAlpha(k % 2 === 0 ? WHITE : (0xFF2A5A9A | 0), 0.35);
          const x0 = rnd.nextFloat() * bw;
          c.drawLine(x0, 0, x0 + rnd.nextFloat() * 40 - 20, bh, s);
        }
        f.color = 0xEEFFFFFF | 0;
        c.drawRect(0, 0, bw, 14, f);
        break;
      }
      case Scenery.SPACE: {
        f.shader = new LinearGradient(0, 0, 0, bh, (0xFF3A4260 | 0), (0xFF1A1F30 | 0), Shader.TileMode.CLAMP);
        c.drawRect(0, 0, bw, bh, f);
        f.shader = null;
        s.strokeWidth = 2;
        s.color = 0x55000000;
        for (let k = 0; k <= 4; k++) c.drawLine(0, k * 52 + 10, bw, k * 52 + 10, s);
        c.drawLine(64, 0, 64, bh, s);
        f.color = Theme.withAlpha(w.neonA, 0.9);
        for (let k = 0; k <= 4; k++) c.drawRect(8, k * 52 + 24, 56, k * 52 + 29, f);
        f.color = Theme.withAlpha(w.neonB, 0.7);
        for (let k = 0; k <= 4; k++) c.drawRect(72, k * 52 + 34, 120, k * 52 + 37, f);
        f.color = 0xFF8A93B0 | 0;
        for (let k = 0; k <= 4; k++) { c.drawCircle(6, k * 52 + 14, 2, f); c.drawCircle(122, k * 52 + 14, 2, f); }
        break;
      }
    }
    return b;
  },

  // ------------------------------------------------------------------ backdrops
  /** Sky, celestial body and distant silhouettes for a world; wider than the screen for parallax. */
  backdrop(w, width, horizon, px) {
    const key = `${w.id}_${toInt(width)}_${toInt(horizon)}_${toInt(px * 10)}`;
    return getOrPut(Textures.backdrops, key, () => {
      const bw = width + 160;
      const bh = horizon + 60;
      const b = Bitmap.createBitmap(atLeast(toInt(bw * px), 1), atLeast(toInt(bh * px), 1), Bitmap.Config.ARGB_8888);
      const c = new Canvas(b);
      c.scale(px, px);
      Textures.paintBackdrop(c, w, bw, bh, horizon);
      return b;
    });
  },

  paintBackdrop(c, w, bw, bh, hz) {
    const { f, r } = Textures;
    const rnd = new KRandom(hashCode(w.id));
    resetPaint(f); f.isAntiAlias = true;
    f.shader = new LinearGradient(0, 0, 0, hz, [w.skyTop, w.skyMid, w.skyLow], [0, 0.55, 1], Shader.TileMode.CLAMP);
    c.drawRect(0, 0, bw, bh, f);
    f.shader = null;
    // stars
    let starCount;
    switch (w.scenery) { case Scenery.SPACE: starCount = 260; break; case Scenery.TEMPLE: starCount = 40; break; case Scenery.CITY: starCount = 50; break; default: starCount = 140; }
    for (let i = 0; i < starCount; i++) {
      const sx = rnd.nextFloat() * bw;
      const sy = rnd.nextFloat() * hz * (w.scenery === Scenery.SPACE ? 1 : 0.7);
      f.color = Theme.withAlpha(WHITE, 0.25 + rnd.nextFloat() * 0.7);
      c.drawCircle(sx, sy, 0.6 + rnd.nextFloat() * 1.5, f);
    }
    switch (w.scenery) {
      case Scenery.CITY: {
        // sunset: low sun, glowing cloud streaks, layered purple skyline with warm windows
        Theme.glow(c, bw * 0.5, hz * 0.9, 420, (0xFFFF9A40 | 0), { alpha: 0.75 });
        f.shader = new RadialGradient(bw * 0.5, hz * 0.84, 95, (0xFFFFF0B0 | 0), (0xFFFF7A3A | 0), Shader.TileMode.CLAMP);
        c.drawCircle(bw * 0.5, hz * 0.84, 90, f);
        f.shader = null;
        for (let k = 0; k < 7; k++) {
          const cy = hz * (0.18 + k * 0.09) + rnd.nextFloat() * 20;
          const cx = rnd.nextFloat() * bw;
          const cw = 180 + rnd.nextFloat() * 260;
          f.shader = new LinearGradient(cx - cw / 2, 0, cx + cw / 2, 0, [0, Theme.withAlpha(k > 3 ? (0xFFFFB070 | 0) : (0xFFE070C0 | 0), 0.55), 0], null, Shader.TileMode.CLAMP);
          r.set(cx - cw / 2, cy, cx + cw / 2, cy + 10 + rnd.nextFloat() * 14);
          c.drawRoundRect(r, 12, 12, f);
        }
        f.shader = null;
        Textures.skyline(c, rnd, bw, hz, 0.7, (0xFF5A2A72 | 0), 0.25, w);
        Textures.glowBand(c, bw, hz, (0xFFFF7A3A | 0), 0.35);
        Textures.skyline(c, rnd, bw, hz, 0.42, (0xFF2A1240 | 0), 0.7, w);
        break;
      }
      case Scenery.TEMPLE: {
        Theme.glow(c, bw * 0.5, hz * 0.86, 260, (0xFFFFB347 | 0), { alpha: 0.6 });
        f.color = 0xFFFFD08A | 0;
        c.drawCircle(bw * 0.5, hz * 0.86, 70, f);
        Textures.mountains(c, rnd, bw, hz, 0.55, (0xFF6A3038 | 0), 9);
        Textures.mountains(c, rnd, bw, hz, 0.38, (0xFF3A1A22 | 0), 13);
        Textures.pagodas(c, rnd, bw, hz);
        for (let i = 0; i < 26; i++) {
          const lx = rnd.nextFloat() * bw, ly = rnd.nextFloat() * hz * 0.6;
          Theme.glow(c, lx, ly, 10, (0xFFFFA040 | 0), { alpha: 0.7 });
          f.color = 0xFFFFD08A | 0; c.drawCircle(lx, ly, 2.2, f);
        }
        break;
      }
      case Scenery.FROZEN:
        Textures.aurora(c, bw, hz);
        Textures.moon(c, bw * 0.25, hz * 0.22, 36, WHITE, (0xFFB8D8FF | 0));
        Textures.mountains(c, rnd, bw, hz, 0.6, (0xFF4A6A9A | 0), 7, { snow: true });
        Textures.mountains(c, rnd, bw, hz, 0.38, (0xFF2A4470 | 0), 11, { snow: true });
        break;
      case Scenery.SPACE: {
        for (let k = 0; k < 3; k++) {
          const nx = rnd.nextFloat() * bw, ny = rnd.nextFloat() * hz * 0.7;
          Theme.glow(c, nx, ny, 200 + rnd.nextFloat() * 120, [(0xFFFF3DD8 | 0), (0xFF3D7BFF | 0), (0xFF8B5CFF | 0)][k], { alpha: 0.22 });
        }
        Textures.planet(c, bw * 0.3, hz * 0.42, 120);
        Textures.moon(c, bw * 0.82, hz * 0.2, 22, (0xFFE0E6F4 | 0), (0xFF6A7490 | 0));
        Textures.stationSilhouette(c, rnd, bw, hz);
        break;
      }
      case Scenery.BRIDGE:
        Textures.synthSun(c, bw * 0.5, hz * 0.7, 130);
        Textures.skyline(c, rnd, bw, hz, 0.62, (0xFF3A0E50 | 0), 0.2, w);
        Textures.glowBand(c, bw, hz, w.neonA, 0.4);
        Textures.skyline(c, rnd, bw, hz, 0.4, (0xFF16062A | 0), 0.6, w);
        break;
    }
    // haze at the horizon line
    f.shader = new LinearGradient(0, hz - 70, 0, hz + 20, 0, Theme.withAlpha(w.fog, 0.85), Shader.TileMode.CLAMP);
    c.drawRect(0, hz - 70, bw, bh, f);
    f.shader = null;
  },

  moon(c, x, y, rad, light, dark) {
    const f = Textures.f;
    Theme.glow(c, x, y, rad * 3.2, light, { alpha: 0.25 });
    f.shader = new RadialGradient(x - rad * 0.3, y - rad * 0.3, rad * 1.3, light, dark, Shader.TileMode.CLAMP);
    c.drawCircle(x, y, rad, f);
    f.shader = null;
    f.color = Theme.withAlpha(dark, 0.4);
    c.drawCircle(x + rad * 0.3, y + rad * 0.1, rad * 0.18, f);
    c.drawCircle(x - rad * 0.25, y + rad * 0.35, rad * 0.12, f);
  },

  glowBand(c, bw, hz, col, a) {
    const f = Textures.f;
    f.shader = new LinearGradient(0, hz * 0.6, 0, hz, 0, Theme.withAlpha(col, a), Shader.TileMode.CLAMP);
    c.drawRect(0, hz * 0.6, bw, hz, f);
    f.shader = null;
  },

  skyline(c, rnd, bw, hz, maxH, col, lit, w) {
    const { f, s } = Textures;
    let x = -10;
    while (x < bw) {
      const bwid = 24 + rnd.nextFloat() * 50;
      const h = hz * maxH * (0.25 + rnd.nextFloat() * 0.75);
      f.color = col;
      c.drawRect(x, hz - h, x + bwid, hz + 10, f);
      if (rnd.nextFloat() < 0.25) { // antenna / spire
        s.color = col; s.strokeWidth = 2;
        c.drawLine(x + bwid / 2, hz - h, x + bwid / 2, hz - h - 20 - rnd.nextFloat() * 30, s);
        f.color = Theme.withAlpha((0xFFFF4D4D | 0), 0.9);
        c.drawCircle(x + bwid / 2, hz - h - 22, 1.8, f);
      }
      if (lit > 0) {
        const nk = toInt(h / 9), nj = toInt(bwid / 8);
        for (let k = 0; k < nk; k++) for (let j = 0; j < nj; j++) {
          if (rnd.nextFloat() < 0.22 * lit) {
            f.color = Theme.withAlpha(rnd.nextBoolean() ? (0xFFFFD27A | 0) : w.neonA, 0.5 + rnd.nextFloat() * 0.4);
            c.drawRect(x + 3 + j * 8, hz - h + 4 + k * 9, x + 6 + j * 8, hz - h + 8 + k * 9, f);
          }
        }
        if (rnd.nextFloat() < 0.3) { // neon outline on roof
          s.color = Theme.withAlpha(rnd.nextBoolean() ? w.neonA : w.neonB, 0.8); s.strokeWidth = 2;
          c.drawLine(x, hz - h, x + bwid, hz - h, s);
        }
      }
      x += bwid + rnd.nextFloat() * 6;
    }
  },

  mountains(c, rnd, bw, hz, maxH, col, peaks, { snow = false } = {}) {
    const { f, p } = Textures;
    p.reset();
    p.moveTo(-20, hz + 10);
    const pts = [];
    for (let i = 0; i <= peaks; i++) {
      const x = -20 + (bw + 40) * i / peaks;
      const y = hz - hz * maxH * (0.35 + rnd.nextFloat() * 0.65);
      pts.push([x, y]);
      p.lineTo(x - (bw / peaks) * 0.5, hz - hz * maxH * 0.25 * rnd.nextFloat());
      p.lineTo(x, y);
    }
    p.lineTo(bw + 20, hz + 10);
    p.close();
    f.shader = new LinearGradient(0, hz - hz * maxH, 0, hz, Theme.lerpColor(col, WHITE, 0.12), Theme.shade(col, 0.7), Shader.TileMode.CLAMP);
    c.drawPath(p, f);
    f.shader = null;
    if (snow) for (const [x, y] of pts) {
      p.reset();
      p.moveTo(x, y); p.lineTo(x + 22, y + 26); p.lineTo(x + 8, y + 20); p.lineTo(x - 4, y + 30); p.lineTo(x - 20, y + 24); p.close();
      f.color = 0xEEF4FAFF | 0;
      c.drawPath(p, f);
    }
  },

  pagodas(c, rnd, bw, hz) {
    const { f, s, p } = Textures;
    for (let k = 0; k < 4; k++) {
      const x = bw * (0.12 + k * 0.26) + rnd.nextFloat() * 30;
      const base = hz - 6;
      f.color = 0xFF24101A | 0;
      let w = 60;
      let y = base;
      for (let tier = 0; tier < 4; tier++) {
        c.drawRect(x - w * 0.32, y - 22, x + w * 0.32, y, f);
        p.reset(); p.moveTo(x - w * 0.62, y - 20); p.lineTo(x + w * 0.62, y - 20); p.lineTo(x + w * 0.4, y - 32); p.lineTo(x - w * 0.4, y - 32); p.close();
        c.drawPath(p, f);
        Theme.glow(c, x, y - 10, 8, (0xFFFFA040 | 0), { alpha: 0.8 });
        y -= 32; w *= 0.8;
      }
      s.color = 0xFF24101A | 0; s.strokeWidth = 2;
      c.drawLine(x, y, x, y - 18, s);
    }
  },

  aurora(c, bw, hz) {
    const { f, p } = Textures;
    const cols = [(0xFF2BE38A | 0), (0xFF29E6FF | 0), (0xFFB98CFF | 0)];
    for (let k = 0; k < 3; k++) {
      p.reset();
      const base = hz * (0.18 + k * 0.12);
      p.moveTo(0, base);
      let x = 0;
      while (x <= bw) { p.lineTo(x, base + Math.sin(x * 0.012 + k * 2) * 30); x += 20; }
      x = bw;
      while (x >= 0) { p.lineTo(x, base + 90 + Math.sin(x * 0.01 + k) * 20); x -= 20; }
      p.close();
      f.shader = new LinearGradient(0, base, 0, base + 100, Theme.withAlpha(cols[k], 0.4), 0, Shader.TileMode.CLAMP);
      c.drawPath(p, f);
      f.shader = null;
    }
  },

  planet(c, x, y, rad) {
    const { f, s, r } = Textures;
    Theme.glow(c, x, y, rad * 1.8, (0xFF3D7BFF | 0), { alpha: 0.35 });
    f.shader = new RadialGradient(x - rad * 0.4, y - rad * 0.4, rad * 1.5, [(0xFFFFC9A0 | 0), (0xFFD9603A | 0), (0xFF3A1020 | 0)], [0, 0.55, 1], Shader.TileMode.CLAMP);
    c.drawCircle(x, y, rad, f);
    f.shader = null;
    s.strokeWidth = 2;
    for (let k = 0; k < 5; k++) { s.color = Theme.withAlpha((0xFF7A2A1A | 0), 0.35); c.drawLine(x - rad * 0.9, y - rad * 0.5 + k * rad * 0.25, x + rad * 0.9, y - rad * 0.35 + k * rad * 0.25, s); }
    s.strokeWidth = 7;
    s.color = 0x99FFE0C0 | 0;
    r.set(x - rad * 1.9, y - rad * 0.32, x + rad * 1.9, y + rad * 0.32);
    c.save(); c.rotate(-14, x, y); c.drawOval(r, s); c.restore();
  },

  stationSilhouette(c, rnd, bw, hz) {
    const f = Textures.f;
    f.color = 0xFF0C1022 | 0;
    let x = 0;
    while (x < bw) {
      const h = 20 + rnd.nextFloat() * 60;
      c.drawRect(x, hz - h, x + 30 + rnd.nextFloat() * 40, hz + 10, f);
      if (rnd.nextFloat() < 0.4) { f.color = Theme.withAlpha((0xFFFF7A1A | 0), 0.9); c.drawCircle(x + 10, hz - h + 6, 2, f); f.color = 0xFF0C1022 | 0; }
      x += 40 + rnd.nextFloat() * 50;
    }
  },

  synthSun(c, x, y, rad) {
    const f = Textures.f;
    Theme.glow(c, x, y, rad * 2.4, (0xFFFF3DD8 | 0), { alpha: 0.35 });
    f.shader = new LinearGradient(0, y - rad, 0, y + rad, (0xFFFFE070 | 0), (0xFFFF2A8A | 0), Shader.TileMode.CLAMP);
    c.drawCircle(x, y, rad, f);
    f.shader = null;
    f.color = 0xFF3A0A5A | 0;
    for (let k = 0; k < 6; k++) { const yy = y + rad * (0.1 + k * 0.15); c.drawRect(x - rad, yy, x + rad, yy + 3 + k * 1.6, f); }
  },

  worldsAll() { return Catalog.worlds; },
};
