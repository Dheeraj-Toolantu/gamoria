// Keyboard (two players), on-screen touch controls and gamepads.
// Each player state: x (screen right), y (screen up / into the scene) and buttons.
import { KEYS, isBound } from './keys.js';
const ACTIONS = ['light', 'heavy', 'block', 'dodge', 'jump', 'special', 'ult'];
// The bindings live in keys.js (players can change them in Settings).
export const KEYMAP = [KEYS.p1, KEYS.p2];
// When only one human is playing, they can also use the arrow keys (unless they gave them another job).
const SOLO_EXTRA = { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'] };
const usedSolo = (c) => [KEYS.p1, KEYS.br].some((set) => Object.values(set).some((L) => L.includes(c)));
const typing = (e) => !!e.target.closest?.('input,select,textarea');

export class Input {
  constructor() {
    this.keys = new Set();
    this.touch = { x: 0, y: 0 }; this.touchBtn = {};
    this.solo = true;
    addEventListener('keydown', (e) => {
      if (typing(e)) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Quote', 'Slash'].includes(e.code) || (isBound(e.code) && !e.ctrlKey && !e.metaKey && !/^(Enter|Key|Digit)/.test(e.code))) e.preventDefault();
      this.keys.add(e.code); this.lastDevice = 'keys';
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.touchBtn = {}; this.touch.x = this.touch.y = 0; });
  }
  any(codes) { return codes && codes.some((c) => this.keys.has(c)); }

  read(player) {
    const s = { x: 0, y: 0 };
    const map = KEYMAP[player];
    const extra = this.solo && player === 0 ? SOLO_EXTRA : {};
    const k = (n) => this.any(map[n]) || (extra[n] && !usedSolo(extra[n][0]) && this.any(extra[n]));
    s.x = (k('right') ? 1 : 0) - (k('left') ? 1 : 0);
    s.y = (k('up') ? 1 : 0) - (k('down') ? 1 : 0);
    for (const a of ACTIONS) s[a] = k(a);
    if (player === 0) {
      if (Math.abs(this.touch.x) + Math.abs(this.touch.y) > 0.01) { s.x = this.touch.x; s.y = this.touch.y; }
      for (const a of ACTIONS) s[a] = s[a] || !!this.touchBtn[a];
    }
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && pads[player];
    if (pad && pad.connected) {
      const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
      if (Math.abs(ax) > 0.2) s.x = ax; if (Math.abs(ay) > 0.2) s.y = -ay;
      const B = (i) => pad.buttons[i] && pad.buttons[i].pressed;
      if (B(14)) s.x = -1; if (B(15)) s.x = 1; if (B(12)) s.y = 1; if (B(13)) s.y = -1;
      s.light = s.light || B(2); s.heavy = s.heavy || B(3); s.jump = s.jump || B(0); s.dodge = s.dodge || B(1);
      s.block = s.block || B(4) || (B(6) && !this.brMode); s.aim = B(6); s.zoom = B(11); s.special = s.special || B(5); s.ult = s.ult || B(7);
      if (B(9)) this.padPause = true;
    }
    return s;
  }

  // On-screen controls: floating joystick on the left half, buttons on the right.
  // Phones use touch events, tracked per finger. Every touch event lists the fingers still
  // on the screen, so a finger whose release the browser never reported (iOS Safari drops
  // touchend/pointerup during multi-touch and system gestures) is let go on the next event.
  bindTouch(root, stickEl, knobEl) {
    const R = 55;
    const zone = root.querySelector('.stick-zone');
    const btns = [...root.querySelectorAll('[data-act]')];
    const fingers = new Map(); // touch id -> { kind: 'stick' | 'btn', el, act, ox, oy }
    let stickId = null;
    const refresh = () => {
      const held = {};
      for (const f of fingers.values()) if (f.kind === 'btn') held[f.act] = true;
      for (const b of btns) { const on = !!held[b.dataset.act]; this.touchBtn[b.dataset.act] = on; b.classList.toggle('down', on); }
    };
    const stickStart = (id, x, y) => {
      stickId = id; fingers.set(id, { kind: 'stick', ox: x, oy: y });
      stickEl.style.left = x + 'px'; stickEl.style.top = y + 'px'; stickEl.classList.add('on');
    };
    const stickMove = (f, x, y) => {
      let dx = x - f.ox, dy = y - f.oy; const d = Math.hypot(dx, dy);
      if (d > R) { dx *= R / d; dy *= R / d; }
      knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
      const nx = dx / R, ny = -dy / R;
      this.touch.x = Math.abs(nx) > 0.22 ? nx : 0; this.touch.y = Math.abs(ny) > 0.35 ? ny : 0;
    };
    const stickEnd = () => { stickId = null; this.touch.x = this.touch.y = 0; knobEl.style.transform = ''; stickEl.classList.remove('on'); };
    const release = (id) => { const f = fingers.get(id); if (!f) return; fingers.delete(id); if (f.kind === 'stick') stickEnd(); };
    const prevRelease = this.releaseTouch; // several touch layouts can be bound (fight, battle royale)
    this.releaseTouch = () => { prevRelease?.(); for (const id of [...fingers.keys()]) release(id); refresh(); };
    const buzz = () => { if (navigator.vibrate) try { navigator.vibrate(8); } catch (_) {} };

    if ('ontouchstart' in window) {
      const reconcile = (e) => {
        const live = new Set([...e.touches].map((t) => t.identifier));
        for (const id of [...fingers.keys()]) if (!live.has(id)) release(id);
      };
      root.addEventListener('touchstart', (e) => {
        let hit = false;
        for (const t of e.changedTouches) {
          const el = t.target instanceof Element ? t.target : null;
          const b = el && el.closest('[data-act]');
          if (b && root.contains(b)) { fingers.set(t.identifier, { kind: 'btn', act: b.dataset.act }); hit = true; buzz(); }
          else if (el && zone.contains(el)) { if (stickId === null) stickStart(t.identifier, t.clientX, t.clientY); hit = true; }
        }
        if (hit) { e.preventDefault(); this.lastDevice = 'touch'; }
        reconcile(e); refresh();
      }, { passive: false });
      document.addEventListener('touchmove', (e) => {
        for (const t of e.changedTouches) { const f = fingers.get(t.identifier); if (f && f.kind === 'stick') stickMove(f, t.clientX, t.clientY); }
        if (fingers.size) e.preventDefault();
      }, { passive: false });
      const end = (e) => { for (const t of e.changedTouches) release(t.identifier); reconcile(e); refresh(); };
      document.addEventListener('touchend', end, { passive: false, capture: true });
      document.addEventListener('touchcancel', end, { passive: false, capture: true });
      // iOS pinch/zoom gestures would otherwise steal the touches.
      for (const g of ['gesturestart', 'gesturechange']) document.addEventListener(g, (e) => e.preventDefault(), { passive: false });
    } else {
      // Pen or mouse on devices without touch events.
      zone.addEventListener('pointerdown', (e) => {
        if (stickId !== null) return; zone.setPointerCapture(e.pointerId);
        stickStart('p' + e.pointerId, e.clientX, e.clientY); this.lastDevice = 'touch'; e.preventDefault();
      });
      zone.addEventListener('pointermove', (e) => { const f = fingers.get('p' + e.pointerId); if (f) stickMove(f, e.clientX, e.clientY); });
      const pend = (e) => { release('p' + e.pointerId); refresh(); };
      zone.addEventListener('pointerup', pend); zone.addEventListener('pointercancel', pend);
      for (const b of btns) {
        b.addEventListener('pointerdown', (e) => { e.preventDefault(); fingers.set('p' + e.pointerId, { kind: 'btn', act: b.dataset.act }); this.lastDevice = 'touch'; refresh(); });
        for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, pend);
      }
    }
    // Let go of everything when the page loses focus or is hidden (call, notification, app switch).
    const all = () => this.releaseTouch();
    addEventListener('blur', all); addEventListener('pagehide', all);
    document.addEventListener('visibilitychange', () => { if (document.hidden) all(); });
  }
}
