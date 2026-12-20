// Port of render/RunnerArt.kt.
import { Canvas, LinearGradient, Paint, Path, RadialGradient, RectF, Shader } from '../gfx.js';
import { Theme } from '../ui/Theme.js';
import { atMost, defineEnum, toInt } from '../kt.js';

export class Pose {}
defineEnum(Pose, { RUN: [], JUMP: [], SLIDE: [], CRASH: [], IDLE: [], CHEER: [] });

const PI = Math.PI;
const WHITE = 0xFFFFFFFF | 0;
const BLACK = 0xFF000000 | 0;

/**
 * Procedural runner art. Drawn in a local frame where 1 unit = 1 metre, origin at the feet,
 * y up (the canvas is flipped). Back view is used in gameplay, front view in menus.
 */
export const RunnerArt = {
  f: (() => { const p = new Paint(Paint.ANTI_ALIAS_FLAG); p.style = Paint.Style.FILL; return p; })(),
  s: (() => { const p = new Paint(Paint.ANTI_ALIAS_FLAG); p.style = Paint.Style.STROKE; p.strokeCap = Paint.Cap.ROUND; p.strokeJoin = Paint.Join.ROUND; return p; })(),
  p: new Path(),
  r: new RectF(),

  rr(l, b, rt, t, rad, col, { top = null } = {}) {
    const f = RunnerArt.f;
    RunnerArt.r.set(l, b, rt, t);
    f.shader = top !== null ? new LinearGradient(0, t, 0, b, top, col, Shader.TileMode.CLAMP) : null;
    f.color = col;
    RunnerArt.canvas.drawRoundRect(RunnerArt.r, rad, rad, f);
    f.shader = null;
  },

  /** @type {Canvas} */
  canvas: null,

  /** Limb as a thick rounded stroke from (x0,y0) to (x1,y1). */
  limb(x0, y0, x1, y1, w, col) {
    const s = RunnerArt.s;
    s.shader = null;
    s.color = col;
    s.strokeWidth = w;
    RunnerArt.canvas.drawLine(x0, y0, x1, y1, s);
  },

  /**
   * Back view. [phase] drives the run cycle (radians), [k] is pose progress (jump 0..1, crash time),
   * [throwK] 0..1 raises the launcher arm, [lean] tilts with lane changes.
   */
  drawBack(c, x, feetY, u, d, pose, phase, k, throwK, lean, { alpha = 1 } = {}) {
    const { f, s, p } = RunnerArt;
    const rr = RunnerArt.rr, limb = RunnerArt.limb;
    RunnerArt.canvas = c;
    const canvas = c;
    c.save();
    c.translate(x, feetY);
    c.scale(u, -u);
    if (alpha < 1) c.saveLayerAlpha(-2, -1, 2, 3, toInt(alpha * 255));
    let bob = 0;
    let squash = 1;
    let rot = lean * 9;
    switch (pose) {
      case Pose.RUN: bob = Math.abs(Math.sin(phase)) * 0.05; break;
      case Pose.JUMP: squash = 1; rot += (k - 0.5) * 6; break;
      case Pose.SLIDE: squash = 0.55; break;
      case Pose.CRASH: rot += atMost(k * 220, 80); break;
      default: break;
    }
    c.rotate(rot, 0, 0.6);
    c.translate(0, bob);
    if (pose === Pose.SLIDE) c.scale(1.12, squash);
    const jacket = d.jacket;
    const jdark = d.jacketDark;
    const pants = d.pants;
    // legs
    const legTop = 0.8;
    const tuck = pose === Pose.JUMP ? Math.sin(PI * k) * 0.32 : 0;
    for (const side of [-1, 1]) {
      let lift;
      if (pose === Pose.RUN) lift = Math.max(0, Math.sin(phase + (side < 0 ? 0 : PI))) * 0.26;
      else if (pose === Pose.JUMP) lift = tuck + (side < 0 ? 0.06 : 0);
      else lift = 0;
      const hx = side * 0.1;
      const footY = lift;
      const kneeY = legTop * 0.5 + lift * 0.9;
      limb(hx, legTop, hx + side * 0.02, kneeY, 0.15, Theme.lerpColor(pants, BLACK, 0.1));
      limb(hx + side * 0.02, kneeY, hx + side * 0.01, footY + 0.1, 0.13, pants);
      // shoe: sole visible when lifted
      rr(hx - 0.085, footY, hx + 0.085, footY + 0.13, 0.05, d.shoes, { top: Theme.lerpColor(d.shoes, WHITE, 0.3) });
      if (lift > 0.06) rr(hx - 0.08, footY - 0.01, hx + 0.08, footY + 0.045, 0.03, Theme.lerpColor(d.accent, WHITE, 0.3));
    }
    // arms (behind torso edges)
    const sw = pose === Pose.RUN ? Math.sin(phase) : 0;
    for (const side of [-1, 1]) {
      const raise = side > 0 ? throwK : 0;
      const swing = sw * side * 0.16;
      const sx = side * 0.25;
      const sy = 1.3;
      let ex, ey;
      if (pose === Pose.JUMP) { ex = side * 0.42; ey = 1.5 + 0.1 * k; }
      else if (pose === Pose.CRASH) { ex = side * 0.5; ey = 1.55; }
      else if (raise > 0.05) { ex = side * (0.33 - 0.1 * raise); ey = 1.05 + 0.55 * raise; }
      else { ex = side * 0.33; ey = 1.02 + swing; }
      const hx2 = ex + side * 0.02;
      const hy2 = ey - 0.24 + (raise > 0.05 ? 0.5 * raise : 0);
      limb(sx, sy, ex, ey, 0.13, jdark);
      limb(ex, ey, hx2, hy2, 0.115, jacket);
      if (side > 0) {
        // launcher gauntlet on the throwing arm
        rr(hx2 - 0.075, hy2 - 0.07, hx2 + 0.075, hy2 + 0.09, 0.04, (0xFF2A3350 | 0), { top: (0xFF6A7898 | 0) });
        f.color = d.accent;
        canvas.drawCircle(hx2, hy2 + 0.01, 0.03, f);
      } else {
        f.color = d.skin;
        canvas.drawCircle(hx2, hy2, 0.055, f);
      }
    }
    // torso (hoodie, seen from behind)
    p.reset();
    p.moveTo(-0.2, 0.78); p.lineTo(0.2, 0.78); p.lineTo(0.26, 1.3); p.quadTo(0, 1.42, -0.26, 1.3); p.close();
    f.shader = new LinearGradient(-0.25, 0, 0.25, 0, Theme.lerpColor(jacket, WHITE, 0.12), jdark, Shader.TileMode.CLAMP);
    canvas.drawPath(p, f);
    f.shader = null;
    // waistband
    rr(-0.21, 0.76, 0.21, 0.84, 0.03, jdark);
    // side seams in the accent colour
    s.color = d.accent; s.strokeWidth = 0.03;
    canvas.drawLine(-0.205, 0.86, -0.245, 1.26, s); canvas.drawLine(0.205, 0.86, 0.245, 1.26, s);
    // glowing triangle emblem on the back
    p.reset(); p.moveTo(-0.12, 1.2); p.lineTo(0.12, 1.2); p.lineTo(0, 0.97); p.close();
    f.color = Theme.withAlpha(d.accent, 0.35);
    canvas.drawPath(p, f);
    s.color = d.accent; s.strokeWidth = 0.035;
    canvas.drawPath(p, s);
    p.reset(); p.moveTo(-0.05, 1.165); p.lineTo(0.05, 1.165); p.lineTo(0, 1.07); p.close();
    f.color = Theme.lerpColor(d.accent, WHITE, 0.5);
    canvas.drawPath(p, f);
    // head
    f.color = d.skin;
    canvas.drawCircle(0, 1.47, 0.075, f); // neck
    const hy = 1.6;
    f.color = d.skin;
    canvas.drawCircle(-0.19, hy - 0.01, 0.045, f); canvas.drawCircle(0.19, hy - 0.01, 0.045, f); // ears
    RunnerArt.hairBack(d, hy);
    // hood draped over the shoulders (accent colour)
    p.reset(); p.moveTo(-0.24, 1.31); p.quadTo(-0.2, 1.52, 0, 1.5); p.quadTo(0.2, 1.52, 0.24, 1.31); p.quadTo(0, 1.22, -0.24, 1.31); p.close();
    f.shader = new LinearGradient(0, 1.22, 0, 1.52, Theme.shade(d.accent, 0.7), d.accent, Shader.TileMode.CLAMP);
    canvas.drawPath(p, f);
    f.shader = null;
    if (alpha < 1) c.restore();
    c.restore();
  },

  hairBack(d, hy) {
    const { f, p, r } = RunnerArt;
    const rr = RunnerArt.rr, canvas = RunnerArt.canvas;
    const hair = d.hair;
    f.shader = new RadialGradient(-0.05, hy + 0.08, 0.3, Theme.lerpColor(hair, WHITE, 0.18), hair, Shader.TileMode.CLAMP);
    canvas.drawCircle(0, hy, 0.2, f);
    f.shader = null;
    f.color = hair;
    switch (d.hairStyle) {
      case 0: { // spiky
        p.reset(); p.moveTo(-0.2, hy + 0.05);
        for (let i = 0; i <= 5; i++) { const a = -0.2 + i * 0.08; p.lineTo(a + 0.04, hy + 0.28 - Math.abs(i - 2.5) * 0.02); p.lineTo(a + 0.08, hy + 0.12); }
        p.lineTo(0.2, hy + 0.05); p.close(); canvas.drawPath(p, f);
        break;
      }
      case 1: // ponytail
        canvas.drawCircle(0, hy + 0.02, 0.21, f);
        p.reset(); p.moveTo(-0.05, hy - 0.02); p.quadTo(0.02, hy - 0.4, 0.12, hy - 0.5); p.quadTo(0.08, hy - 0.25, 0.06, hy - 0.02); p.close();
        canvas.drawPath(p, f);
        f.color = d.accent; canvas.drawCircle(0, hy - 0.04, 0.035, f);
        break;
      case 2: // cap
        rr(-0.22, hy + 0.02, 0.22, hy + 0.2, 0.1, d.accent, { top: Theme.lerpColor(d.accent, WHITE, 0.25) });
        rr(-0.12, hy - 0.02, 0.12, hy + 0.04, 0.02, Theme.shade(d.accent, 0.7));
        break;
      case 3: // mohawk
        p.reset(); p.moveTo(-0.05, hy + 0.12); p.lineTo(0, hy + 0.36); p.lineTo(0.05, hy + 0.12); p.close();
        canvas.drawPath(p, f);
        f.color = Theme.withAlpha(d.accent, 0.7); canvas.drawCircle(0, hy + 0.22, 0.03, f);
        break;
      default: // helmet
        rr(-0.23, hy - 0.16, 0.23, hy + 0.22, 0.2, (0xFFDDE4F4 | 0), { top: WHITE });
        f.color = d.accent; r.set(-0.23, hy - 0.02, 0.23, hy + 0.02); canvas.drawRect(r, f);
        break;
    }
  },

  /** Front view for menus (idle bounce, holding a metal ball). */
  drawFront(c, x, feetY, u, d, t, { pose = Pose.IDLE, ballLight = (0xFFF4F7FF | 0), ballDark = (0xFF59647E | 0), alpha = 1 } = {}) {
    const { f, s, p, r } = RunnerArt;
    const rr = RunnerArt.rr, limb = RunnerArt.limb;
    RunnerArt.canvas = c;
    c.save();
    c.translate(x, feetY);
    c.scale(u, -u);
    const bob = pose === Pose.CHEER ? Math.abs(Math.sin(t * 6)) * 0.08 : Math.sin(t * 2.4) * 0.015;
    c.translate(0, bob);
    // shadow
    f.color = 0x55000000;
    r.set(-0.4, -0.05 - bob, 0.4, 0.07 - bob); c.drawOval(r, f);
    const jacket = d.jacket;
    // legs
    for (const side of [-1, 1]) {
      const hx = side * 0.11;
      limb(hx, 0.8, hx + side * 0.04, 0.42, 0.16, Theme.lerpColor(d.pants, WHITE, 0.06));
      limb(hx + side * 0.04, 0.42, hx + side * 0.05, 0.1, 0.14, d.pants);
      rr(hx + side * 0.05 - 0.1, 0, hx + side * 0.05 + 0.1, 0.13, 0.06, d.shoes, { top: Theme.lerpColor(d.shoes, WHITE, 0.35) });
      rr(hx + side * 0.05 - 0.1, 0, hx + side * 0.05 + 0.1, 0.035, 0.02, d.accent);
    }
    // torso
    p.reset();
    p.moveTo(-0.21, 0.78); p.lineTo(0.21, 0.78); p.lineTo(0.27, 1.3); p.quadTo(0, 1.4, -0.27, 1.3); p.close();
    f.shader = new LinearGradient(-0.27, 1.3, 0.27, 0.78, Theme.lerpColor(jacket, WHITE, 0.2), d.jacketDark, Shader.TileMode.CLAMP);
    c.drawPath(p, f);
    f.shader = null;
    // zipper + chest stripe
    s.color = Theme.shade(d.jacketDark, 0.7); s.strokeWidth = 0.02;
    c.drawLine(0, 0.8, 0, 1.3, s);
    s.color = d.accent; s.strokeWidth = 0.035;
    c.drawLine(-0.24, 1.12, -0.05, 1.12, s);
    rr(-0.22, 0.76, 0.22, 0.84, 0.03, d.jacketDark);
    // triangle emblem on the chest
    p.reset(); p.moveTo(0.06, 1.2); p.lineTo(0.21, 1.2); p.lineTo(0.135, 1.06); p.close();
    f.color = Theme.withAlpha(d.accent, 0.4); c.drawPath(p, f);
    s.color = d.accent; s.strokeWidth = 0.025; c.drawPath(p, s);
    // hood around the neck
    p.reset(); p.moveTo(-0.25, 1.3); p.quadTo(-0.18, 1.5, 0, 1.46); p.quadTo(0.18, 1.5, 0.25, 1.3); p.quadTo(0, 1.4, -0.25, 1.3); p.close();
    f.shader = new LinearGradient(0, 1.3, 0, 1.5, Theme.shade(d.accent, 0.75), d.accent, Shader.TileMode.CLAMP);
    c.drawPath(p, f); f.shader = null;
    // arms
    const cheer = pose === Pose.CHEER;
    // left arm relaxed / cheering
    if (cheer) { limb(-0.27, 1.28, -0.42, 1.62, 0.13, d.jacketDark); f.color = d.skin; c.drawCircle(-0.46, 1.72, 0.06, f); }
    else { limb(-0.27, 1.28, -0.34, 0.98, 0.13, d.jacketDark); limb(-0.34, 0.98, -0.32, 0.8, 0.115, jacket); f.color = d.skin; c.drawCircle(-0.32, 0.76, 0.055, f); }
    // right arm holding the ball up with the launcher gauntlet
    limb(0.27, 1.28, 0.38, 1.02, 0.13, d.jacketDark);
    limb(0.38, 1.02, 0.36, 1.22 + (cheer ? 0.3 : 0), 0.115, jacket);
    const bx = 0.36;
    const by = 1.36 + (cheer ? 0.3 : 0);
    rr(bx - 0.08, by - 0.22, bx + 0.08, by - 0.06, 0.04, (0xFF2A3350 | 0), { top: (0xFF6A7898 | 0) });
    f.color = d.accent; c.drawCircle(bx, by - 0.14, 0.03, f);
    Theme.glow(c, bx, by, 0.24, d.accent, { alpha: 0.35 });
    f.shader = new RadialGradient(bx - 0.03, by + 0.04, 0.13, [WHITE, ballLight, ballDark], [0, 0.3, 1], Shader.TileMode.CLAMP);
    c.drawCircle(bx, by, 0.095, f);
    f.shader = null;
    // head
    f.color = d.skin;
    c.drawCircle(0, 1.44, 0.07, f);
    const hy = 1.6;
    f.shader = new RadialGradient(-0.06, hy + 0.06, 0.3, Theme.lerpColor(d.skin, WHITE, 0.15), Theme.shade(d.skin, 0.88), Shader.TileMode.CLAMP);
    c.drawCircle(0, hy, 0.2, f);
    f.shader = null;
    f.color = d.skin;
    c.drawCircle(-0.195, hy, 0.045, f); c.drawCircle(0.195, hy, 0.045, f);
    // face (eyes are drawn flipped-safe: circles)
    const blink = (t % 3.6) < 0.12;
    for (const side of [-1, 1]) {
      const ex = side * 0.075;
      if (blink) { s.color = (0xFF2A1A12 | 0); s.strokeWidth = 0.02; c.drawLine(ex - 0.03, hy - 0.01, ex + 0.03, hy - 0.01, s); }
      else {
        f.color = WHITE; c.drawCircle(ex, hy - 0.01, 0.042, f);
        f.color = (0xFF1A2440 | 0); c.drawCircle(ex + 0.006, hy - 0.014, 0.028, f);
        f.color = WHITE; c.drawCircle(ex + 0.016, hy, 0.01, f);
      }
      s.color = Theme.shade(d.hair, 0.8); s.strokeWidth = 0.018;
      c.drawLine(ex - 0.035, hy + 0.06 + (side > 0 ? 0.008 : 0), ex + 0.035, hy + 0.07, s);
    }
    if (d.id === 'blaze') { // signature sunglasses
      for (const side of [-1, 1]) {
        r.set(side * 0.075 - 0.058, hy - 0.045, side * 0.075 + 0.058, hy + 0.03);
        f.shader = new LinearGradient(0, hy + 0.03, 0, hy - 0.045, (0xFF3A4A6A | 0), (0xFF0A0E1A | 0), Shader.TileMode.CLAMP);
        c.drawRoundRect(r, 0.025, 0.025, f); f.shader = null;
        f.color = (0x88FFFFFF | 0); c.drawCircle(side * 0.075 - 0.02, hy + 0.008, 0.012, f);
      }
      s.color = (0xFF0A0E1A | 0); s.strokeWidth = 0.02;
      c.drawLine(-0.02, hy, 0.02, hy, s);
    }
    // smile
    s.color = (0xFF7A2E22 | 0); s.strokeWidth = 0.02;
    r.set(-0.05, hy - 0.13, 0.05, hy - 0.05);
    c.drawArc(r, 200, 140, false, s);
    f.color = Theme.withAlpha((0xFFFF7A7A | 0), 0.35);
    c.drawCircle(-0.12, hy - 0.06, 0.03, f); c.drawCircle(0.12, hy - 0.06, 0.03, f);
    RunnerArt.hairFront(d, hy);
    c.restore();
  },

  hairFront(d, hy) {
    const { f, p, r } = RunnerArt;
    const rr = RunnerArt.rr, canvas = RunnerArt.canvas;
    f.color = d.hair;
    switch (d.hairStyle) {
      case 0:
        p.reset(); p.moveTo(-0.22, hy + 0.02);
        p.lineTo(-0.2, hy + 0.2); p.lineTo(-0.1, hy + 0.3); p.lineTo(0.05, hy + 0.32); p.lineTo(0.18, hy + 0.24); p.lineTo(0.22, hy + 0.04);
        p.lineTo(0.14, hy + 0.12); p.lineTo(0.08, hy + 0.06); p.lineTo(0.02, hy + 0.13); p.lineTo(-0.06, hy + 0.07); p.lineTo(-0.12, hy + 0.14); p.close();
        canvas.drawPath(p, f);
        // swept fringe
        p.reset(); p.moveTo(-0.2, hy + 0.16); p.quadTo(0, hy + 0.3, 0.21, hy + 0.1); p.quadTo(0.05, hy + 0.16, -0.2, hy + 0.16); p.close();
        f.color = Theme.lerpColor(d.hair, WHITE, 0.12); canvas.drawPath(p, f);
        break;
      case 1:
        p.reset(); p.moveTo(-0.23, hy - 0.05); p.quadTo(-0.25, hy + 0.3, 0, hy + 0.24); p.quadTo(0.25, hy + 0.3, 0.23, hy - 0.05);
        p.quadTo(0.18, hy + 0.12, 0.02, hy + 0.1); p.quadTo(-0.16, hy + 0.14, -0.23, hy - 0.05); p.close();
        canvas.drawPath(p, f);
        break;
      case 2:
        rr(-0.22, hy + 0.06, 0.22, hy + 0.24, 0.1, d.accent, { top: Theme.lerpColor(d.accent, WHITE, 0.25) });
        rr(-0.06, hy + 0.06, 0.3, hy + 0.1, 0.02, Theme.shade(d.accent, 0.7));
        break;
      case 3:
        p.reset(); p.moveTo(-0.06, hy + 0.15); p.lineTo(0, hy + 0.38); p.lineTo(0.06, hy + 0.15); p.close();
        canvas.drawPath(p, f);
        rr(-0.2, hy + 0.1, 0.2, hy + 0.16, 0.03, Theme.shade(d.hair, 0.8));
        break;
      default:
        p.reset(); p.moveTo(-0.24, hy - 0.08); p.quadTo(-0.26, hy + 0.32, 0, hy + 0.3); p.quadTo(0.26, hy + 0.32, 0.24, hy - 0.08);
        p.lineTo(0.17, hy - 0.08); p.lineTo(0.17, hy + 0.1); p.lineTo(-0.17, hy + 0.1); p.lineTo(-0.17, hy - 0.08); p.close();
        f.shader = new LinearGradient(0, hy + 0.3, 0, hy - 0.1, WHITE, (0xFFB8C4DE | 0), Shader.TileMode.CLAMP);
        canvas.drawPath(p, f);
        f.shader = null;
        f.color = d.accent; r.set(-0.24, hy + 0.1, 0.24, hy + 0.13); canvas.drawRect(r, f);
        break;
    }
  },
};
