// Settings screens for the controls: change any key, and drag the touch buttons where you like.
import { KEYS, KEY_LABELS, RESERVED, applyKeys, bindKey, packKeys, codeName } from './keys.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SETS = [['p1', 'Player 1 (and Rann Bhoomi)'], ['br', 'Rann Bhoomi extras'], ['p2', 'Player 2 (same keyboard)']];
const LAYERS = { brTouch: 'Rann Bhoomi', touch: 'Fights' };

export class ControlsUI {
  constructor(game) {
    this.g = game; this.set = 'p1'; this.wait = null;
    applyKeys(game.save.settings.keys);
    this.bindKeys(); this.bindLayout(); this.applyLayout();
  }
  // ---------------------------------------------------------------- keys
  bindKeys() {
    $('#sKeys').onclick = () => { this.g.audio.play('ui'); this.set = this.g.br ? 'br' : 'p1'; this.note(''); this.render(); this.g.overlay('keys', true); };
    $('#kDone').onclick = () => { this.stop(); this.g.audio.play('ui'); this.g.overlay('keys', false); };
    $('#kReset').onclick = () => { this.stop(); applyKeys(); this.save(); this.note('All keys are back to the defaults.'); this.render(); };
    // While waiting for a key, every key press belongs to this screen and not to the game.
    addEventListener('keydown', (e) => {
      if (!this.wait) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.code === 'Escape' || !e.code) { this.stop(); this.note(''); return this.render(); }
      this.take(e.code);
    }, true);
    addEventListener('mousedown', (e) => {
      if (!this.wait || this.wait.set !== 'br' || e.button > 2) return;
      e.preventDefault(); e.stopImmediatePropagation(); this.eat = performance.now(); this.take('Mouse' + e.button);
    }, true);
    // the click (or right-click menu) that follows a captured mouse button
    for (const ev of ['click', 'auxclick', 'contextmenu']) addEventListener(ev, (e) => { if (performance.now() - (this.eat || -1e9) < 400) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  }
  take(code) {
    const w = this.wait;
    if (RESERVED.includes(code)) { this.note(`${codeName(code)} pauses the game. Choose another key.`); return; }
    this.stop(); const taken = bindKey(w.set, w.act, code); this.save();
    this.note(taken ? `${codeName(code)} was used by “${taken}”. Its key has changed too: check it below.` : `${KEY_LABELS[w.set][w.act]} is now ${codeName(code)}.`);
    this.g.audio.play('ui'); this.render();
  }
  stop() { this.wait = null; }
  save() { this.g.save.settings.keys = packKeys(); this.g.persist(); this.g.input.keys.clear(); }
  note(t) { $('#kNote').textContent = t; }
  render() {
    $('#kTabs').innerHTML = SETS.map(([k, n]) => `<button class="btn ${k === this.set ? 'main' : ''}" data-set="${k}">${n}</button>`).join('');
    $('#kTabs').querySelectorAll('button').forEach((b) => (b.onclick = () => { this.stop(); this.set = b.dataset.set; this.note(''); this.render(); }));
    $('#kList').innerHTML = Object.entries(KEY_LABELS[this.set]).map(([a, n]) => {
      const on = this.wait?.act === a, codes = KEYS[this.set][a];
      return `<div class="set"><span>${esc(n)}</span><button class="btn kKey${on ? ' wait' : ''}" data-act="${a}" aria-label="Change the key for ${esc(n)}">${on ? (this.set === 'br' ? 'Press a key or mouse button…' : 'Press a key…') : codes.length ? codes.map((c) => esc(codeName(c))).join(' <small>or</small> ') : 'No key'}</button></div>`;
    }).join('');
    $('#kList').querySelectorAll('.kKey').forEach((b) => (b.onclick = () => { this.wait = { set: this.set, act: b.dataset.act }; this.note('Press the new key, or Esc to cancel.'); this.render(); $('#kList .wait')?.focus({ preventScroll: true }); }));
  }

  // ---------------------------------------------------------------- touch button layout
  // Buttons are placed by --r and --b (pixels from the right and the bottom, before the size setting).
  buttons(layer) { return [...document.querySelectorAll(`#${layer} [data-act]`)]; }
  applyLayout() {
    const P = this.g.save.settings.touchPos || {};
    for (const layer in LAYERS) for (const b of this.buttons(layer)) {
      b.dataset.r0 ??= b.style.getPropertyValue('--r'); b.dataset.b0 ??= b.style.getPropertyValue('--b');
      const own = P[layer]?.[b.dataset.act], ok = Array.isArray(own) && own.every(Number.isFinite);
      // a layout made on a bigger screen stays reachable on this one
      const [r, y] = ok ? this.clamp(b, own[0], own[1]) : [];
      b.style.setProperty('--r', ok ? r + 'px' : b.dataset.r0); b.style.setProperty('--b', ok ? y + 'px' : b.dataset.b0);
    }
  }
  clamp(b, r, y) {
    const k = this.g.save.settings.size || 1, s = parseFloat(b.style.getPropertyValue('--s')) || 54;
    const lim = (v, L) => Math.round(Math.max(0, Math.min(Math.max(0, (L - 24) / k - s), v)));
    return [lim(r, innerWidth), lim(y, innerHeight)];
  }
  bindLayout() {
    $('#sLayout').onclick = () => { this.g.audio.play('ui'); this.openLayout(this.g.br || !this.g.match ? 'brTouch' : 'touch'); };
    addEventListener('resize', () => this.applyLayout());
    let drag = null;
    const block = (e) => { if (!this.layer) return; if (e.target.closest?.('#layoutBar')) return; e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); };
    for (const ev of ['touchstart', 'touchmove', 'touchend']) addEventListener(ev, block, { capture: true, passive: false });
    addEventListener('pointerdown', (e) => {
      if (!this.layer || e.target.closest?.('#layoutBar')) return;
      const b = e.target.closest?.(`#${this.layer} [data-act]`); block(e); if (!b) return;
      drag = { b, id: e.pointerId, x: e.clientX, y: e.clientY, r: parseFloat(b.style.getPropertyValue('--r')), y0: parseFloat(b.style.getPropertyValue('--b')) }; b.classList.add('down');
    }, true);
    addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return; const k = this.g.save.settings.size || 1;
      const [r, y] = this.clamp(drag.b, drag.r - (e.clientX - drag.x) / k, drag.y0 - (e.clientY - drag.y) / k);
      drag.b.style.setProperty('--r', r + 'px'); drag.b.style.setProperty('--b', y + 'px'); drag.pos = [r, y];
    }, true);
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return; drag.b.classList.remove('down');
      if (drag.pos) { const S = this.g.save.settings; S.touchPos ||= {}; (S.touchPos[this.layer] ||= {})[drag.b.dataset.act] = drag.pos; this.g.persist(); }
      drag = null;
    };
    addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true);
    $('#lDone').onclick = () => this.closeLayout();
    $('#lReset').onclick = () => { const S = this.g.save.settings; if (S.touchPos) delete S.touchPos[this.layer]; this.g.persist(); this.applyLayout(); };
    $('#lSwitch').onclick = () => this.openLayout(this.layer === 'brTouch' ? 'touch' : 'brTouch');
  }
  openLayout(layer) {
    this.layer = layer; document.body.classList.add('layoutEdit');
    for (const l in LAYERS) $('#' + l).classList.toggle('editing', l === layer);
    $('#lSwitch').textContent = 'Switch to ' + LAYERS[layer === 'brTouch' ? 'touch' : 'brTouch'];
    $('#lTitle').textContent = LAYERS[layer] + ': drag the buttons where you want them';
  }
  closeLayout() { this.layer = null; document.body.classList.remove('layoutEdit'); for (const l in LAYERS) $('#' + l).classList.remove('editing'); this.g.audio.play('ui'); }
}
