// Port of engine/Engine.kt: global services, screens, overlays and the view that
// runs the frame loop on an HTML canvas.
import { Canvas, MotionEvent } from '../gfx.js';
import { Theme } from '../ui/Theme.js';
import { TouchEvent } from '../ui/Widgets.js';
import { clamp } from '../kt.js';

/**
 * Global services. The game is portrait: everything is drawn on a virtual canvas 720 units wide;
 * the height follows the window's aspect ratio (at least 1180 units: on wide windows the game is a
 * centred portrait column).
 */
export const Game = {
  W: 720,
  H: 1480,
  safeTop: 0,
  safeBottom: 0,
  time: 0,
  view: null,
  audio: null,
  saves: null,
  profile: null,
  appContext: null,
  initialised: false,

  /** Top/bottom edges of the safe content area. */
  get top() { return Game.safeTop; },
  get bottom() { return Game.H - Game.safeBottom; },

  save() { Game.saves.save(Game.profile); },
  go(s) { Game.view.navigate(s); },
  applySettings() {
    Game.audio.musicOn = Game.profile.music;
    Game.audio.sfxOn = Game.profile.sfx;
    Game.audio.hapticsOn = Game.profile.haptics;
  },
};

export class Overlay {
  constructor() {
    this.widgets = [];
    this.captured = null;
    this.anim = 0;
    this.closing = false;
  }
  get dim() { return 0.65; }

  update(dt) {
    this.anim = this.closing ? Math.max(this.anim - dt * 5, 0) : Math.min(this.anim + dt * 4, 1);
    this.widgets.forEach((w) => w.update(dt));
  }

  draw(c) { throw new Error('abstract'); }
  drawWidgets(c, { alpha = 1 } = {}) { this.widgets.forEach((w) => { if (w.visible) w.draw(c, { alpha }); }); }

  touch(e) {
    if (this.closing) return;
    if (e.down) {
      this.captured = findLast(this.widgets, (w) => w.visible && w.touch(e));
      if (this.captured == null) this.onTouch(e);
    } else {
      const cap = this.captured;
      if (cap != null) { cap.touch(e); if (e.up || e.cancel) this.captured = null; } else this.onTouch(e);
    }
  }

  onTouch(e) {}
  back() { this.close(); }
  close() { this.closing = true; }
  /** Pop-in scale for dialog content. */
  popScale() {
    const t = this.anim;
    return this.closing ? 0.9 + 0.1 * t : 0.85 + 0.15 * easeOutBack(t);
  }
}

// Kotlin's lastOrNull { } evaluates from the end, so touch() is only called
// until a widget takes the event.
function findLast(arr, f) { for (let i = arr.length - 1; i >= 0; i--) if (f(arr[i])) return arr[i]; return null; }

export class Screen {
  constructor() {
    this.widgets = [];
    this.captured = null;
    this.overlays = [];
    this.t = 0;
  }

  /** Called when the screen becomes active and whenever the canvas size changes. */
  layout() {}
  enter() {}
  leave() {}

  update(dt) {
    this.t += dt;
    this.widgets.forEach((w) => w.update(dt));
    this.overlays.forEach((o) => o.update(dt));
    for (let i = this.overlays.length - 1; i >= 0; i--) if (this.overlays[i].closing && this.overlays[i].anim <= 0) this.overlays.splice(i, 1);
  }

  draw(c) { throw new Error('abstract'); }

  drawWidgets(c, { alpha = 1 } = {}) { this.widgets.forEach((w) => { if (w.visible) w.draw(c, { alpha }); }); }

  drawOverlays(c) {
    for (const o of this.overlays) {
      if (o.dim > 0) {
        Theme.fill.shader = null;
        Theme.fill.color = Theme.withAlpha(0xff02040f | 0, o.dim * o.anim);
        c.drawRect(0, 0, Game.W, Game.H, Theme.fill);
      }
      o.draw(c);
    }
  }

  touch(e) {
    const top = findLast(this.overlays, (o) => !o.closing);
    if (top != null) { top.touch(e); this.captured = null; return; }
    if (e.down) {
      this.captured = findLast(this.widgets, (w) => w.visible && w.touch(e));
      if (this.captured == null) this.onTouch(e);
    } else {
      const cap = this.captured;
      if (cap != null) { cap.touch(e); if (e.up || e.cancel) this.captured = null; } else this.onTouch(e);
    }
  }

  onTouch(e) {}

  handleBack() {
    const top = findLast(this.overlays, (o) => !o.closing);
    if (top != null) top.back(); else this.back();
  }

  back() {}
  onPause() {}
}

/**
 * The game's view: a full-window canvas. Pointer events become TouchEvents in
 * design coordinates; requestAnimationFrame drives tick() and render().
 */
export class GameView {
  constructor(el, first) {
    this.el = el;
    this.ctx = el.getContext('2d');
    this.canvas = new Canvas(this.ctx);
    this.screen = first;
    this.next = null;
    this.fade = 1;
    this.fadingOut = false;
    this.last = 0;
    this.scale = 1;
    this.offX = 0;
    this.laidOut = false;
    this.pointer = null; // the one pointer we follow, like Android's pointer 0
    this.running = false;

    const resize = () => this.onSizeChanged();
    addEventListener('resize', resize);
    visualViewport?.addEventListener('resize', resize);
    const ev = (action) => (e) => this.onPointer(e, action);
    el.addEventListener('pointerdown', ev(MotionEvent.ACTION_DOWN));
    el.addEventListener('pointermove', ev(MotionEvent.ACTION_MOVE));
    el.addEventListener('pointerup', ev(MotionEvent.ACTION_UP));
    el.addEventListener('pointercancel', ev(MotionEvent.ACTION_CANCEL));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.onSizeChanged();
  }

  navigate(s) {
    if (this.next != null) return;
    this.next = s;
    this.fadingOut = true;
  }

  current() { return this.screen; }

  onSizeChanged() {
    const dpr = Math.min(devicePixelRatio || 1, 2.5);
    const cw = this.el.clientWidth || innerWidth, ch = this.el.clientHeight || innerHeight;
    if (!cw || !ch) return;
    this.el.width = Math.round(cw * dpr); this.el.height = Math.round(ch * dpr);
    this.dpr = dpr;
    // Fit the 720-wide design to the width, unless the window is so wide that
    // the design would be shorter than MIN_H: then fit the height and centre it.
    const MIN_H = 1180;
    let scale = cw / Game.W;
    if (ch / scale < MIN_H) scale = ch / MIN_H;
    this.scale = scale;
    this.offX = (cw - Game.W * scale) / 2;
    Game.H = ch / scale;
    const sa = (name) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;
    Game.safeTop = sa('--sat') / scale;
    Game.safeBottom = sa('--sab') / scale;
    if (!this.laidOut) { this.laidOut = true; this.screen.layout(); this.screen.enter(); } else this.screen.layout();
    if (!this.running) { this.running = true; requestAnimationFrame((t) => this.onDraw(t)); }
  }

  onDraw(now) {
    const dt = this.last === 0 ? 0.016 : clamp((now - this.last) / 1000, 0, 0.05);
    this.last = now;
    try {
      this.tick(dt);
      this.render();
    } catch (e) { console.error(e); }
    requestAnimationFrame((t) => this.onDraw(t));
  }

  /** Advances transitions and the active screen by [dt] seconds. */
  tick(dt) {
    if (!this.laidOut) return;
    Game.time += dt;
    if (this.fadingOut) {
      this.fade -= dt * 6;
      if (this.fade <= 0) {
        this.fade = 0;
        this.fadingOut = false;
        this.screen.leave();
        this.screen = this.next;
        this.next = null;
        this.screen.layout();
        this.screen.enter();
      }
    } else if (this.fade < 1) this.fade = Math.min(this.fade + dt * 5, 1);
    this.screen.update(dt);
  }

  /** Draws the active screen in virtual 720-unit-wide coordinates. */
  render() {
    if (!this.laidOut) return;
    const x = this.ctx;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalAlpha = 1;
    x.fillStyle = '#05030f';
    x.fillRect(0, 0, this.el.width, this.el.height);
    const c = this.canvas;
    c.save();
    x.setTransform(this.dpr * this.scale, 0, 0, this.dpr * this.scale, this.dpr * this.offX, 0);
    // Keep drawing inside the design column on wide windows.
    if (this.offX > 0.5) c.clipRect(0, 0, Game.W, Game.H);
    this.screen.draw(c);
    if (this.fade < 1) {
      Theme.fill.shader = null;
      Theme.fill.color = Theme.withAlpha(0xff02040f | 0, 1 - this.fade);
      c.drawRect(0, 0, Game.W, Game.H, Theme.fill);
    }
    c.restore();
  }

  onPointer(e, action) {
    e.preventDefault();
    if (action === MotionEvent.ACTION_DOWN) {
      Game.audio?.unlock?.();
      if (this.pointer !== null) return; // a second finger: ignored, as on Android
      this.pointer = e.pointerId;
      try { this.el.setPointerCapture(e.pointerId); } catch (err) {}
    } else if (e.pointerId !== this.pointer) return;
    if (action === MotionEvent.ACTION_UP || action === MotionEvent.ACTION_CANCEL) this.pointer = null;
    if (this.fadingOut) return;
    const r = this.el.getBoundingClientRect();
    const px = (e.clientX - r.left - this.offX) / this.scale, py = (e.clientY - r.top) / this.scale;
    this.screen.touch(new TouchEvent(action, px, py, { time: e.timeStamp / 1000 }));
  }

  back() { this.screen.handleBack(); }
  pause() { this.last = 0; this.screen.onPause(); }
}

export function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = t - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

export function easeOutCubic(t) { const x = 1 - clamp(t, 0, 1); return 1 - x * x * x; }
export function easeInOut(t) { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); }
export function lerp(a, b, t) { return a + (b - a) * t; }

