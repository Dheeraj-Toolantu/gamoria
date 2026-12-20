// Port of render/GlassFx.kt.
import { LinearGradient, Shader } from '../gfx.js';
import { GlassType } from '../core/Defs.js';
import { Theme } from '../ui/Theme.js';
import { Textures } from './Textures.js';
import { KRandom, atLeast, clamp, getOrPut } from '../kt.js';

const WHITE = 0xFFFFFFFF | 0;

/**
 * Glass panels (per-class materials, crack stages, impact flash, target reticles) and a pooled
 * pre-fractured shard system. Shards are purely visual and never collide with the runner.
 */
export class GlassFx {
  constructor(d) {
    this.d = d;
    this.crackCache = new Map();

    // ---------------------------------------------------------------- shard pool
    const cap = 260;
    this.cap = cap;
    this.sx = new Float32Array(cap); this.sy = new Float32Array(cap); this.sz = new Float32Array(cap);
    this.vx = new Float32Array(cap); this.vy = new Float32Array(cap); this.vz = new Float32Array(cap);
    this.ang = new Float32Array(cap); this.spin = new Float32Array(cap);
    this.tum = new Float32Array(cap); this.tumS = new Float32Array(cap);
    this.life = new Float32Array(cap); this.maxLife = new Float32Array(cap);
    this.col = new Int32Array(cap);
    this.nv = new Int32Array(cap);
    this.vtx = new Float32Array(cap * 8);
    this.count = 0;
    this.rnd = new KRandom(11);
  }

  get cam() { return this.d.cam; }

  clear() { this.count = 0; }

  colorOf(g, w) {
    switch (g) {
      case GlassType.REINFORCED: return 0xFF5A9BFF | 0;
      case GlassType.CRYSTAL: return 0xFFE08CFF | 0;
      case GlassType.NEON: return w.neonB;
      case GlassType.ARMOURED: return 0xFFFFB347 | 0;
      case GlassType.MYSTERY: return 0xFFFFC531 | 0;
      case GlassType.BOSS: return 0xFFB46BFF | 0;
      default: return w.glass;
    }
  }

  /** Pre-fractured radial pattern around the impact point; [reduced] halves the shard count. */
  shatter(o, w, reduced, forward) {
    const rnd = this.rnd;
    const color = this.colorOf(o.glass, w);
    const pu = clamp(o.hitU, 0.15, 0.85);
    const pv = clamp(o.hitV, 0.15, 0.85);
    const n = reduced ? 6 : 11;
    const angles = new Array(n);
    for (let it = 0; it < n; it++) angles[it] = (it + rnd.nextFloat() * 0.7) / n * 6.2832;
    const ax = new Array(n).fill(0), ay = new Array(n).fill(0), mx = new Array(n).fill(0), my = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      const dx = Math.cos(angles[i]), dy = Math.sin(angles[i]);
      // distance from impact to the panel border along the ray (uv space, panel aspect folded in)
      const tx = dx > 0 ? (1 - pu) / dx : dx < 0 ? -pu / dx : 9;
      const ty = dy > 0 ? (1 - pv) / dy : dy < 0 ? -pv / dy : 9;
      const rb = Math.min(tx, ty);
      ax[i] = pu + dx * rb; ay[i] = pv + dy * rb;
      const fr = 0.3 + rnd.nextFloat() * 0.3;
      mx[i] = pu + dx * rb * fr; my[i] = pv + dy * rb * fr;
    }
    const wdt = o.kind.hx * 2;
    const hgt = o.kind.y1;
    const x0 = o.x - o.kind.hx;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.addShard([pu, pv, mx[i], my[i], mx[j], my[j]], x0, o.z, wdt, hgt, pu, pv, color, forward);
      this.addShard([mx[i], my[i], ax[i], ay[i], ax[j], ay[j], mx[j], my[j]], x0, o.z, wdt, hgt, pu, pv, color, forward);
    }
  }

  addShard(uv, x0, z, wdt, hgt, pu, pv, color, forward) {
    if (this.count >= this.cap) return;
    const rnd = this.rnd;
    const i = this.count++;
    const k = uv.length / 2;
    let cu = 0, cv = 0;
    for (let q = 0; q < k; q++) { cu += uv[q * 2]; cv += uv[q * 2 + 1]; }
    cu /= k; cv /= k;
    this.nv[i] = k;
    for (let q = 0; q < k; q++) {
      this.vtx[i * 8 + q * 2] = (uv[q * 2] - cu) * wdt;
      this.vtx[i * 8 + q * 2 + 1] = -(uv[q * 2 + 1] - cv) * hgt;
    }
    this.sx[i] = x0 + cu * wdt; this.sy[i] = (1 - cv) * hgt; this.sz[i] = z;
    const dx = cu - pu, dy = pv - cv;
    const len = atLeast(Math.sqrt(dx * dx + dy * dy), 0.05);
    const pow = 2.5 + rnd.nextFloat() * 4;
    this.vx[i] = dx / len * pow + (rnd.nextFloat() - 0.5) * 1.5;
    this.vy[i] = dy / len * pow + 1.5 + rnd.nextFloat() * 2.5;
    this.vz[i] = forward * (0.35 + rnd.nextFloat() * 0.5) + 3;
    this.ang[i] = 0; this.spin[i] = (rnd.nextFloat() - 0.5) * 14;
    this.tum[i] = rnd.nextFloat() * 6; this.tumS[i] = (rnd.nextFloat() - 0.5) * 16;
    this.life[i] = 1.3 + rnd.nextFloat() * 0.6; this.maxLife[i] = this.life[i];
    this.col[i] = color;
  }

  update(dt) {
    const { sx, sy, sz, vx, vy, vz, ang, spin, tum, tumS, life } = this;
    let i = 0;
    while (i < this.count) {
      life[i] -= dt;
      if (life[i] <= 0) { this.swapRemove(i); continue; }
      vy[i] -= 17 * dt;
      sx[i] += vx[i] * dt; sy[i] += vy[i] * dt; sz[i] += vz[i] * dt;
      if (sy[i] < 0.03) { sy[i] = 0.03; vy[i] = -vy[i] * 0.28; vx[i] *= 0.55; vz[i] *= 0.55; spin[i] *= 0.5; tumS[i] *= 0.4; }
      ang[i] += spin[i] * dt; tum[i] += tumS[i] * dt;
      i++;
    }
  }

  swapRemove(i) {
    const l = --this.count;
    for (const a of [this.sx, this.sy, this.sz, this.vx, this.vy, this.vz, this.ang, this.spin, this.tum, this.tumS, this.life, this.maxLife, this.col, this.nv]) a[i] = a[l];
    for (let q = 0; q < 8; q++) this.vtx[i * 8 + q] = this.vtx[l * 8 + q];
  }

  /** Draws shards farther than [splitZ] (far = true) or nearer (far = false). */
  drawShards(c, splitZ, far) {
    const d = this.d, cam = this.cam;
    const fp = d.fill;
    const sp = d.stroke;
    for (let i = 0; i < this.count; i++) {
      const szi = this.sz[i];
      if ((szi > splitZ) !== far) continue;
      if (!cam.visible(szi)) continue;
      const sc = cam.scale(szi);
      const px = cam.sx(this.sx[i], szi), py = cam.sy(this.sy[i], szi);
      const a = Math.min(1, this.life[i] / 0.45);
      const ca = Math.cos(this.ang[i]), sa = Math.sin(this.ang[i]);
      let tx = Math.cos(this.tum[i]); if (Math.abs(tx) < 0.18) tx = 0.18;
      d.path.reset();
      for (let q = 0; q < this.nv[i]; q++) {
        const lx = this.vtx[i * 8 + q * 2], ly = this.vtx[i * 8 + q * 2 + 1];
        const rx = (lx * ca - ly * sa) * tx;
        const ry = lx * sa + ly * ca;
        const qx = px + rx * sc, qy = py - ry * sc;
        if (q === 0) d.path.moveTo(qx, qy); else d.path.lineTo(qx, qy);
      }
      d.path.close();
      const glint = Math.sin(this.tum[i] * 2) > 0.85;
      fp.shader = null;
      fp.color = Theme.withAlpha(glint ? WHITE : Theme.lerpColor(this.col[i], WHITE, 0.35), a * (glint ? 0.85 : 0.5));
      c.drawPath(d.path, fp);
      sp.shader = null;
      sp.strokeWidth = 1.4;
      sp.color = Theme.withAlpha(WHITE, a * 0.75);
      c.drawPath(d.path, sp);
    }
  }

  // ---------------------------------------------------------------- panels
  /**
   * [inRange]: targetable (draw reticle); [targeted]: a ball is on its way.
   */
  drawPanel(c, o, w, t, inRange, targeted, fade) {
    const d = this.d, cam = this.cam;
    const hx = o.kind.hx;
    const x0 = o.x - hx, x1 = o.x + hx;
    const z = o.z;
    if (!cam.visible(z)) return;
    const color = this.colorOf(o.glass, w);
    const a = fade;
    // frame posts and bars (metal)
    const metalTop = o.glass === GlassType.ARMOURED ? (0xFF8A93A8 | 0) : (0xFF4A5470 | 0);
    const metalBot = 0xFF1C2236 | 0;
    d.box(c, x0 - 0.1, x0, 0, 3.12, z - 0.05, z + 0.3, metalTop, metalBot, (0xFF2A3048 | 0), (0xFF6A7490 | 0), { alpha: a });
    d.box(c, x1, x1 + 0.1, 0, 3.12, z - 0.05, z + 0.3, metalTop, metalBot, (0xFF2A3048 | 0), (0xFF6A7490 | 0), { alpha: a });
    d.box(c, x0 - 0.1, x1 + 0.1, 3.0, 3.12, z - 0.05, z + 0.3, metalTop, metalBot, (0xFF2A3048 | 0), (0xFF8A93B0 | 0), { alpha: a });
    const r = d.faceRect(x0, 0, x1, 3.0, z);
    const l = r.left, tp = r.top, rt = r.right, b = r.bottom;
    const wpx = rt - l, hpx = b - tp;
    if (o.state === 0) {
      if (o.glass === GlassType.BOSS) this.bossBehind(c, o, l, tp, rt, b, t, a);
      // glass body: bright blue pane with an inner glow
      const pulse = o.glass === GlassType.NEON ? 0.12 * Math.sin(t * 6) : 0;
      d.fill.shader = new LinearGradient(l, tp, rt, b, Theme.withAlpha(Theme.lerpColor(color, WHITE, 0.3), a * (0.62 + pulse)), Theme.withAlpha(Theme.shade(color, 0.7), a * 0.38), Shader.TileMode.CLAMP);
      c.drawRect(r, d.fill);
      d.fill.shader = null;
      Textures.drawGlow(c, (l + rt) / 2, (tp + b) / 2, wpx * 0.55, color, 0.28 * a);
      // reflections
      this.reflect(c, l, tp, wpx, hpx, 0.12, 0.22, 0.3 * a);
      this.reflect(c, l, tp, wpx, hpx, 0.42, 0.08, 0.16 * a);
      switch (o.glass) {
        case GlassType.REINFORCED: this.grid(c, l, tp, rt, b, wpx, a); break;
        case GlassType.CRYSTAL: this.facets(c, o, l, tp, wpx, hpx, a, t); break;
        case GlassType.ARMOURED: this.bars(c, l, tp, rt, b, wpx, hpx, a); break;
        case GlassType.MYSTERY:
          Textures.drawGlow(c, (l + rt) / 2, (tp + b) / 2, wpx * 0.7, (0xFFFFC531 | 0), 0.5 * a);
          Theme.drawPunch(c, '?', (l + rt) / 2, tp + hpx * 0.68, hpx * 0.55, (0xFFFFF6C0 | 0), (0xFFFFA000 | 0), { alpha: a, skew: 0 });
          break;
        default: break;
      }
      // glowing frame: soft halo + bright core line
      d.stroke.shader = null;
      d.stroke.strokeWidth = wpx * 0.09 + 3;
      d.stroke.color = Theme.withAlpha(color, a * 0.3);
      c.drawRect(r, d.stroke);
      d.stroke.strokeWidth = (o.glass === GlassType.NEON ? 0.09 : 0.05) * wpx / 2.2 + 1.5;
      d.stroke.color = Theme.withAlpha(Theme.lerpColor(color, WHITE, 0.55), a);
      c.drawRect(r, d.stroke);
      if (o.glass === GlassType.BOSS || (o.maxHp > 1 && o.hp < o.maxHp)) this.hpBar(c, o, l, tp, wpx, hpx, color, a);
      if (o.glass === GlassType.NEON) Textures.drawGlow(c, (l + rt) / 2, (tp + b) / 2, wpx * 0.9, color, (0.35 + pulse) * a);
      if (o.group >= 0) { // linked wall: chain links between panels
        d.stroke.color = Theme.withAlpha((0xFFFFC531 | 0), a * 0.9); d.stroke.strokeWidth = 2;
        c.drawLine(rt, tp + hpx * 0.5, rt + wpx * 0.05, tp + hpx * 0.5, d.stroke);
        Textures.drawGlow(c, rt, tp + hpx * 0.5, wpx * 0.08, (0xFFFFC531 | 0), a);
      }
      // cracks
      const stage = o.damageStage;
      if (stage > 0) this.cracks(c, o, stage, l, tp, wpx, hpx, a);
      if (o.hitFlash > 0) Textures.drawGlow(c, l + o.hitU * wpx, tp + o.hitV * hpx, wpx * 0.45, WHITE, o.hitFlash / 0.18 * a);
      if (o.moving) this.chevrons(c, (l + rt) / 2, tp - hpx * 0.1, wpx, t, a);
      if (inRange) this.reticle(c, l, tp, rt, b, wpx, t, targeted, a);
    } else {
      this.remnants(c, o, color, l, tp, wpx, hpx, a);
    }
  }

  /** Giant robot silhouette seen through boss glass, clipped to this panel (the wall spans all lanes). */
  bossBehind(c, o, l, tp, rt, b, t, a) {
    const d = this.d, cam = this.cam;
    c.save();
    c.clipRect(l, tp, rt, b);
    const u = cam.scale(o.z + 1.5);
    const cx = cam.sx(0, o.z + 1.5), by = cam.sy(0, o.z + 1.5);
    d.fill.shader = null;
    d.fill.color = Theme.withAlpha((0xFF14081E | 0), a);
    c.drawRect(l, tp, rt, b, d.fill);
    Textures.drawGlow(c, cx, by - u * 1.6, u * 3.2, (0xFF8A2AFF | 0), 0.5 * a);
    // torso, shoulders and arms
    d.path.reset();
    d.path.moveTo(cx - u * 1.9, by); d.path.lineTo(cx - u * 2.2, by - u * 2.1); d.path.lineTo(cx - u * 1.0, by - u * 2.5);
    d.path.lineTo(cx + u * 1.0, by - u * 2.5); d.path.lineTo(cx + u * 2.2, by - u * 2.1); d.path.lineTo(cx + u * 1.9, by); d.path.close();
    d.fill.shader = new LinearGradient(0, by - u * 2.5, 0, by, Theme.withAlpha((0xFF4A3A6A | 0), a), Theme.withAlpha((0xFF1A1028 | 0), a), Shader.TileMode.CLAMP);
    c.drawPath(d.path, d.fill);
    d.fill.shader = null;
    // reactor core
    const pulse = 0.7 + 0.3 * Math.sin(t * 6);
    Textures.drawGlow(c, cx, by - u * 1.5, u * 0.9, (0xFFFF6A1A | 0), pulse * a);
    d.fill.color = Theme.withAlpha((0xFFFFD080 | 0), a); c.drawCircle(cx, by - u * 1.5, u * 0.2, d.fill);
    // head + eyes
    d.fill.color = Theme.withAlpha((0xFF3A2C56 | 0), a);
    c.drawRect(cx - u * 0.55, by - u * 3.2, cx + u * 0.55, by - u * 2.45, d.fill);
    for (const sx of [-0.25, 0.25]) {
      Textures.drawGlow(c, cx + sx * u, by - u * 2.85, u * 0.35, (0xFFFF2A3A | 0), pulse * a);
      d.fill.color = Theme.withAlpha((0xFFFFB0B0 | 0), a); c.drawCircle(cx + sx * u, by - u * 2.85, u * 0.07, d.fill);
    }
    c.restore();
  }

  hpBar(c, o, l, tp, w, h, color, a) {
    const d = this.d;
    const bw = w * 0.8, bh = clamp(h * 0.035, 3, 12);
    const x = l + (w - bw) / 2, y = tp - bh * 2.2;
    d.fill.shader = null;
    d.fill.color = Theme.withAlpha((0xCC000000 | 0), a);
    c.drawRect(x - 1, y - 1, x + bw + 1, y + bh + 1, d.fill);
    d.fill.color = Theme.withAlpha(o.glass === GlassType.BOSS ? (0xFFFF3A5A | 0) : color, a);
    c.drawRect(x, y, x + bw * clamp(o.hp / o.maxHp, 0, 1), y + bh, d.fill);
    if (o.glass === GlassType.BOSS && o.lane === 1 && w > 40)
      Theme.drawPunch(c, 'BOSS GLASS', l + w / 2, y - bh * 1.5, clamp(w * 0.16, 12, 44), (0xFFFFE0F0 | 0), (0xFFB46BFF | 0), { glow: (0xFFB46BFF | 0), alpha: a });
  }

  reflect(c, l, t, w, h, at, width, alpha) {
    const d = this.d;
    d.path.reset();
    d.path.moveTo(l + w * at, t); d.path.lineTo(l + w * (at + width), t);
    d.path.lineTo(l + w * atLeast(at + width - 0.35, 0), t + h); d.path.lineTo(l + w * atLeast(at - 0.35, 0), t + h);
    d.path.close();
    c.save(); c.clipRect(l, t, l + w, t + h);
    d.fill.shader = new LinearGradient(l, t, l, t + h, Theme.withAlpha(WHITE, alpha), Theme.withAlpha(WHITE, alpha * 0.15), Shader.TileMode.CLAMP);
    c.drawPath(d.path, d.fill);
    d.fill.shader = null;
    c.restore();
  }

  grid(c, l, t, r, b, w, a) {
    const d = this.d;
    d.stroke.shader = null;
    d.stroke.strokeWidth = 1;
    d.stroke.color = Theme.withAlpha((0xFFDDEBFF | 0), 0.35 * a);
    const step = w / 7;
    let x = l + step;
    while (x < r) { c.drawLine(x, t, x, b, d.stroke); x += step; }
    let y = t + step;
    while (y < b) { c.drawLine(l, y, r, y, d.stroke); y += step; }
  }

  facets(c, o, l, t, w, h, a, time) {
    const d = this.d;
    const rr = new KRandom(o.crackSeed);
    d.stroke.shader = null;
    d.stroke.strokeWidth = 1.2;
    d.stroke.color = Theme.withAlpha((0xFFFFE6FF | 0), 0.45 * a);
    const pts = new Array(12);
    for (let i = 0; i < 12; i++) pts[i] = rr.nextFloat();
    for (let i = 0; i < 5; i++) c.drawLine(l + pts[i] * w, t + pts[i + 1] * h, l + pts[i + 2] * w, t + pts[i + 3] * h, d.stroke);
    for (let i = 0; i < 3; i++) {
      const px = l + pts[i * 3] * w, py = t + pts[i * 3 + 1] * h;
      const tw = (Math.sin(time * 4 + i * 2) * 0.5 + 0.5);
      Textures.drawGlow(c, px, py, w * 0.08 * (0.5 + tw), WHITE, tw * a);
    }
  }

  bars(c, l, t, r, b, w, h, a) {
    const d = this.d;
    for (let k = 0; k < 3; k++) {
      const y = t + h * (0.22 + k * 0.28);
      Theme.gradientRect(c, l, y - h * 0.035, r, y + h * 0.035, 2, Theme.withAlpha((0xFFD0D8E8 | 0), a), Theme.withAlpha((0xFF5A6480 | 0), a));
      d.fill.color = Theme.withAlpha((0xFF2A3048 | 0), a);
      c.drawCircle(l + w * 0.08, y, h * 0.015, d.fill); c.drawCircle(r - w * 0.08, y, h * 0.015, d.fill);
    }
  }

  chevrons(c, cx, y, w, t, a) {
    const d = this.d;
    d.stroke.shader = null;
    d.stroke.strokeWidth = atLeast(w * 0.025, 1.5);
    for (let k = -1; k <= 1; k++) {
      const ph = (t * 3 + k * 0.33) % 1;
      d.stroke.color = Theme.withAlpha((0xFFFFC531 | 0), a * (1 - Math.abs(ph - 0.5)));
      const ox = k * w * 0.12;
      c.drawLine(cx + ox - w * 0.04, y - w * 0.04, cx + ox, y, d.stroke);
      c.drawLine(cx + ox + w * 0.04, y - w * 0.04, cx + ox, y, d.stroke);
    }
  }

  reticle(c, l, t, r, b, w, time, targeted, a) {
    const d = this.d;
    const pad = w * 0.06 + 4;
    const len = atLeast(w * 0.18, 8);
    const pulse = 0.55 + 0.45 * Math.sin(time * 7);
    d.stroke.shader = null;
    d.stroke.strokeWidth = 3;
    d.stroke.color = Theme.withAlpha(targeted ? (0xFFFF7A1A | 0) : (0xFF29E6FF | 0), a * (targeted ? 1 : pulse));
    const L = l - pad, T = t - pad, R = r + pad, B = b + pad;
    c.drawLine(L, T, L + len, T, d.stroke); c.drawLine(L, T, L, T + len, d.stroke);
    c.drawLine(R, T, R - len, T, d.stroke); c.drawLine(R, T, R, T + len, d.stroke);
    c.drawLine(L, B, L + len, B, d.stroke); c.drawLine(L, B, L, B - len, d.stroke);
    c.drawLine(R, B, R - len, B, d.stroke); c.drawLine(R, B, R, B - len, d.stroke);
  }

  cracks(c, o, stage, l, t, w, h, a) {
    const d = this.d;
    const key = o.id * 8 + stage;
    const lines = getOrPut(this.crackCache, key, () => {
      if (this.crackCache.size > 300) this.crackCache.clear();
      return this.buildCracks(o, stage);
    });
    d.stroke.shader = null;
    d.stroke.color = Theme.withAlpha(WHITE, 0.85 * a);
    d.stroke.strokeWidth = clamp(w * 0.008, 1, 2.5);
    let i = 0;
    while (i + 3 < lines.length) {
      c.drawLine(l + lines[i] * w, t + lines[i + 1] * h, l + lines[i + 2] * w, t + lines[i + 3] * h, d.stroke);
      i += 4;
    }
    d.fill.color = Theme.withAlpha(WHITE, 0.5 * a);
    c.drawCircle(l + o.hitU * w, t + o.hitV * h, w * 0.025 * stage, d.fill);
  }

  buildCracks(o, stage) {
    const rr = new KRandom(o.crackSeed);
    const out = [];
    const pu = clamp(o.hitU, 0.1, 0.9), pv = clamp(o.hitV, 0.1, 0.9);
    const rays = 5 + stage * 3;
    const ends = [];
    for (let k = 0; k < rays; k++) {
      let a = k * 6.2832 / rays + rr.nextFloat() * 0.5;
      let x = pu, y = pv;
      const segs = 2 + stage;
      const pts = new Array(segs * 2).fill(0);
      for (let sIdx = 0; sIdx < segs; sIdx++) {
        const len = (0.06 + rr.nextFloat() * 0.1) * (0.6 + stage * 0.35);
        a += (rr.nextFloat() - 0.5) * 0.6;
        const nx = clamp(x + Math.cos(a) * len * 0.75, 0, 1);
        const ny = clamp(y + Math.sin(a) * len * 0.55, 0, 1);
        out.push(x, y, nx, ny);
        pts[sIdx * 2] = nx; pts[sIdx * 2 + 1] = ny;
        x = nx; y = ny;
      }
      ends.push(pts);
    }
    if (stage >= 2) for (let k = 0; k < ends.length; k++) { // concentric links
      const p1 = ends[k], p2 = ends[(k + 1) % ends.length];
      out.push(p1[0], p1[1], p2[0], p2[1]);
      if (stage >= 3) out.push(p1[2], p1[3], p2[2], p2[3]);
    }
    return out;
  }

  remnants(c, o, color, l, t, w, h, a) {
    const d = this.d;
    const rr = new KRandom(o.crackSeed + 5);
    d.fill.shader = null;
    d.fill.color = Theme.withAlpha(Theme.lerpColor(color, WHITE, 0.3), 0.45 * a);
    d.stroke.shader = null;
    d.stroke.strokeWidth = 1.2;
    d.stroke.color = Theme.withAlpha(WHITE, 0.6 * a);
    // jagged teeth along the frame edges
    for (let edge = 0; edge < 4; edge++) {
      let u = 0;
      while (u < 1) {
        const step = 0.12 + rr.nextFloat() * 0.12;
        const depth = 0.04 + rr.nextFloat() * 0.12;
        d.path.reset();
        switch (edge) {
          case 0: d.path.moveTo(l + u * w, t); d.path.lineTo(l + (u + step) * w, t); d.path.lineTo(l + (u + step * 0.5) * w, t + depth * h); break;
          case 1: d.path.moveTo(l + u * w, t + h); d.path.lineTo(l + (u + step) * w, t + h); d.path.lineTo(l + (u + step * 0.5) * w, t + h - depth * h * 0.6); break;
          case 2: d.path.moveTo(l, t + u * h); d.path.lineTo(l, t + (u + step) * h); d.path.lineTo(l + depth * w, t + (u + step * 0.5) * h); break;
          default: d.path.moveTo(l + w, t + u * h); d.path.lineTo(l + w, t + (u + step) * h); d.path.lineTo(l + w - depth * w, t + (u + step * 0.5) * h); break;
        }
        d.path.close();
        c.drawPath(d.path, d.fill);
        c.drawPath(d.path, d.stroke);
        u += step;
      }
    }
    if (o.state === 1 && o.breakT < 0.25) Textures.drawGlow(c, l + o.hitU * w, t + o.hitV * h, w * (0.4 + o.breakT * 3), WHITE, (1 - o.breakT / 0.25) * a);
  }
}
