// Port of render/Camera3D.kt: the pinhole camera and shared 3D drawing primitives.
import { Paint, Path, RectF, LinearGradient, Shader } from '../gfx.js';
import { Theme } from '../ui/Theme.js';
import { atLeast } from '../kt.js';

/**
 * Pinhole camera looking down +z with a fixed horizon (no pitch), giving a cinematic third-person
 * runner view on a plain Canvas: screen x = cx + (x - camX)·f / dz, screen y = horizon + (camY - y)·f / dz.
 */
export class Camera3D {
  constructor() {
    this.x = 0;
    this.y = 4.3;
    this.z = 0;
    this.f = 640;
    this.cx = 360;
    this.horizon = 560;
    this.near = 0.8;
  }

  dz(pz) { return atLeast(pz - this.z, this.near); }
  sx(px, pz) { return this.cx + ((px - this.x) * this.f) / this.dz(pz); }
  sy(py, pz) { return this.horizon + ((this.y - py) * this.f) / this.dz(pz); }
  scale(pz) { return this.f / this.dz(pz); }
  visible(pz) { return pz - this.z > this.near; }
}

/** Shared 3D drawing primitives on top of [Camera3D]. */
export class Draw3D {
  constructor(cam) {
    this.cam = cam;
    this.path = new Path();
    this.fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    this.fill.style = Paint.Style.FILL;
    this.stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    this.stroke.style = Paint.Style.STROKE; this.stroke.strokeCap = Paint.Cap.ROUND; this.stroke.strokeJoin = Paint.Join.ROUND;
    this.rect = new RectF();
  }

  begin() { this.path.reset(); }
  moveTo(x, y, z) { this.path.moveTo(this.cam.sx(x, z), this.cam.sy(y, z)); }
  lineTo(x, y, z) { this.path.lineTo(this.cam.sx(x, z), this.cam.sy(y, z)); }

  quad(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3) {
    this.path.reset();
    this.moveTo(x0, y0, z0); this.lineTo(x1, y1, z1); this.lineTo(x2, y2, z2); this.lineTo(x3, y3, z3); this.path.close();
    return this.path;
  }

  fillQuad(c, color, x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3) {
    this.quad(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3);
    this.fill.shader = null;
    this.fill.color = color;
    c.drawPath(this.path, this.fill);
  }

  /** Front-face rectangle (facing the camera) at depth z. */
  faceRect(x0, y0, x1, y1, z) {
    const cam = this.cam;
    this.rect.set(cam.sx(x0, z), cam.sy(y1, z), cam.sx(x1, z), cam.sy(y0, z));
    return this.rect;
  }

  /**
   * Axis-aligned box. Draws the visible top, inner side and front faces. Colours may be null to skip.
   * [frontTop]/[frontBottom] give the front face a vertical gradient.
   */
  box(c, x0, x1, y0, y1, z0, z1, frontTop, frontBottom, side, top, { alpha = 1, sideDark = null } = {}) {
    const cam = this.cam, fill = this.fill;
    if (!cam.visible(z1)) return;
    const zf = Math.max(z0, cam.z + cam.near);
    // top
    if (top != null && y1 < cam.y) {
      fill.shader = null;
      fill.color = Theme.withAlpha(top, alpha);
      c.drawPath(this.quad(x0, y1, zf, x1, y1, zf, x1, y1, z1, x0, y1, z1), fill);
    }
    // side facing the camera axis
    if (x1 < cam.x) {
      this.quad(x1, y0, zf, x1, y1, zf, x1, y1, z1, x1, y0, z1);
      fill.shader = sideDark != null ? new LinearGradient(cam.sx(x1, zf), 0, cam.sx(x1, z1), 0, Theme.withAlpha(side, alpha), Theme.withAlpha(sideDark, alpha), Shader.TileMode.CLAMP) : null;
      fill.color = Theme.withAlpha(side, alpha);
      c.drawPath(this.path, fill);
      fill.shader = null;
    } else if (x0 > cam.x) {
      this.quad(x0, y0, zf, x0, y1, zf, x0, y1, z1, x0, y0, z1);
      fill.shader = sideDark != null ? new LinearGradient(cam.sx(x0, zf), 0, cam.sx(x0, z1), 0, Theme.withAlpha(side, alpha), Theme.withAlpha(sideDark, alpha), Shader.TileMode.CLAMP) : null;
      fill.color = Theme.withAlpha(side, alpha);
      c.drawPath(this.path, fill);
      fill.shader = null;
    }
    // front
    if (z0 >= cam.z + cam.near) {
      const r = this.faceRect(x0, y0, x1, y1, z0);
      fill.shader = frontTop !== frontBottom ? new LinearGradient(0, r.top, 0, r.bottom, Theme.withAlpha(frontTop, alpha), Theme.withAlpha(frontBottom, alpha), Shader.TileMode.CLAMP) : null;
      fill.color = Theme.withAlpha(frontTop, alpha);
      c.drawRect(r, fill);
      fill.shader = null;
    }
  }

  line(c, x0, y0, z0, x1, y1, z1, color, width) {
    const cam = this.cam;
    if (!cam.visible(z0) && !cam.visible(z1)) return;
    this.stroke.shader = null;
    this.stroke.color = color;
    this.stroke.strokeWidth = Math.min(width, 26);
    c.drawLine(cam.sx(x0, z0), cam.sy(y0, z0), cam.sx(x1, z1), cam.sy(y1, z1), this.stroke);
  }
}
