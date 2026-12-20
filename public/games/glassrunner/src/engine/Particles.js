// Port of engine/Particles.kt.
import { Path } from '../gfx.js';
import { Theme } from '../ui/Theme.js';
import { KRandom, defineEnum } from '../kt.js';

class Kind {}
defineEnum(Kind, { DOT: [], SPARK: [], STAR: [], RING: [] });

/** Pooled particle system (sparkles, bursts, embers, motes). Fixed capacity, no per-frame allocation. */
export class Particles {
  static Kind = Kind;

  constructor({ cap = 400 } = {}) {
    this.cap = cap;
    this.x = new Float32Array(cap);
    this.y = new Float32Array(cap);
    this.vx = new Float32Array(cap);
    this.vy = new Float32Array(cap);
    this.life = new Float32Array(cap);
    this.max = new Float32Array(cap);
    this.size = new Float32Array(cap);
    this.color = new Int32Array(cap);
    this.grav = new Float32Array(cap);
    this.kind = new Array(cap).fill(null);
    this.n = 0;
    this.rnd = new KRandom(3);
    this.path = new Path();
  }

  emit(px, py, pvx, pvy, lifeS, sz, col, { k = Kind.DOT, g = 0 } = {}) {
    if (this.n >= this.cap) return;
    const n = this.n;
    this.x[n] = px; this.y[n] = py; this.vx[n] = pvx; this.vy[n] = pvy; this.life[n] = lifeS; this.max[n] = lifeS; this.size[n] = sz; this.color[n] = col; this.kind[n] = k; this.grav[n] = g;
    this.n++;
  }

  burst(px, py, count, speed, col, { k = Kind.SPARK, lifeS = 0.8, sz = 6, g = 120 } = {}) {
    const rnd = this.rnd;
    for (let it = 0; it < count; it++) {
      const a = rnd.nextFloat() * 6.2832;
      const s = speed * (0.35 + rnd.nextFloat() * 0.65);
      this.emit(px, py, Math.cos(a) * s, Math.sin(a) * s - speed * 0.2, lifeS * (0.6 + rnd.nextFloat() * 0.6), sz * (0.6 + rnd.nextFloat() * 0.7), col, { k, g });
    }
  }

  ring(px, py, col, radius, { lifeS = 0.6 } = {}) { this.emit(px, py, radius, 0, lifeS, 4, col, { k: Kind.RING }); }

  update(dt) {
    const { x, y, vx, vy, life, max, size, color, kind, grav } = this;
    let i = 0;
    while (i < this.n) {
      life[i] -= dt;
      if (life[i] <= 0) {
        const n = --this.n;
        x[i] = x[n]; y[i] = y[n]; vx[i] = vx[n]; vy[i] = vy[n]; life[i] = life[n]; max[i] = max[n];
        size[i] = size[n]; color[i] = color[n]; kind[i] = kind[n]; grav[i] = grav[n];
        continue;
      }
      if (kind[i] !== Kind.RING) {
        x[i] += vx[i] * dt;
        y[i] += vy[i] * dt;
        vy[i] += grav[i] * dt;
        vx[i] *= (1 - dt * 1.2);
      }
      i++;
    }
  }

  clear() { this.n = 0; }

  draw(c) {
    const { x, y, vx, life, max, size, color, kind, path } = this;
    const f = Theme.fill;
    f.shader = null;
    for (let i = 0; i < this.n; i++) {
      const t = life[i] / max[i];
      const a = t > 0.8 ? (1 - t) * 5 : t / 0.8;
      switch (kind[i]) {
        case Kind.DOT:
          f.color = Theme.withAlpha(color[i], a * 0.35);
          c.drawCircle(x[i], y[i], size[i] * 1.8, f);
          f.color = Theme.withAlpha(color[i], a);
          c.drawCircle(x[i], y[i], size[i] * 0.6, f);
          break;
        case Kind.SPARK: {
          f.color = Theme.withAlpha(color[i], a);
          const s = size[i] * (0.5 + t * 0.5);
          path.reset();
          path.moveTo(x[i], y[i] - s * 1.6); path.lineTo(x[i] + s * 0.4, y[i]); path.lineTo(x[i], y[i] + s * 1.6); path.lineTo(x[i] - s * 0.4, y[i]); path.close();
          path.moveTo(x[i] - s * 1.6, y[i]); path.lineTo(x[i], y[i] + s * 0.4); path.lineTo(x[i] + s * 1.6, y[i]); path.lineTo(x[i], y[i] - s * 0.4); path.close();
          c.drawPath(path, f);
          f.color = Theme.withAlpha((0xFFFFFFFF | 0), a * 0.8);
          c.drawCircle(x[i], y[i], s * 0.35, f);
          break;
        }
        case Kind.STAR:
          Theme.star(c, x[i], y[i], size[i] * (0.6 + 0.4 * t), { filled: true, alpha: a });
          break;
        case Kind.RING: {
          const st = Theme.stroke;
          st.shader = null;
          st.strokeWidth = 5 * t + 1;
          st.color = Theme.withAlpha(color[i], t);
          c.drawCircle(x[i], y[i], vx[i] * (1.15 - t), st);
          break;
        }
        default: break;
      }
    }
  }
}
