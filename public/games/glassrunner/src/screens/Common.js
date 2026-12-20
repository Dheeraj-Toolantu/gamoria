// Port of screens/Common.kt: the rolling menu backdrop and the shared sub-page frame.
import { LinearGradient, Shader } from '../gfx.js';
import { Catalog } from '../core/Defs.js';
import { Game, Screen } from '../engine/Engine.js';
import { WorldRenderer } from '../render/WorldRenderer.js';
import { Button, ButtonStyle } from '../ui/Widgets.js';
import { Icon } from '../ui/Icons.js';
import { Theme } from '../ui/Theme.js';
import { HomeScreen } from './Home.js';

/** Live, slowly rolling 3D world used behind every menu, dimmed for legibility. */
export const MenuBackdrop = {
  r: null,
  s: 0,

  draw(c, { dim = 0.55, worldId = Game.profile.world } = {}) {
    if (MenuBackdrop.r == null) MenuBackdrop.r = new WorldRenderer();
    const r = MenuBackdrop.r;
    r.world = Catalog.world(worldId);
    r.reducedFx = Game.profile.reducedFx;
    MenuBackdrop.s = Game.time * 9;
    const s = MenuBackdrop.s;
    r.horizonFrac = 0.4;
    r.place(s);
    c.drawColor(r.world.skyTop);
    r.draw(c, null, s, Game.time);
    Theme.fill.shader = new LinearGradient(0, 0, 0, Game.H,
      [Theme.withAlpha(0xff050824 | 0, dim * 0.7), Theme.withAlpha(0xff050824 | 0, dim * 0.35), Theme.withAlpha(0xff050824 | 0, dim + 0.25)],
      [0, 0.45, 1], Shader.TileMode.CLAMP);
    c.drawRect(0, 0, Game.W, Game.H, Theme.fill);
    Theme.fill.shader = null;
  },
};

/** Sub-page frame: rolling backdrop, back button, title, coin balance and transient toasts. */
export class PageScreen extends Screen {
  constructor(title, { icon = null } = {}) {
    super();
    this.title = title;
    this.icon = icon;
    this.backB = new Button({ icon: Icon.BACK, style: ButtonStyle.ROUND, onClick: () => this.back() });
    this._toast = null;
    this.toastColor = Theme.CYAN;
    this.toastT = 0;
    this.widgets.push(this.backB);
  }

  get contentTop() { return Game.top + 150; }
  get showCoins() { return true; }

  layout() {
    this.backB.set(22, Game.top + 26, 84, 84);
    this.layoutPage();
  }

  layoutPage() { throw new Error('abstract'); }

  back() { Game.go(new HomeScreen()); }

  toast(msg, { color = Theme.CYAN } = {}) { this._toast = msg; this.toastColor = color; this.toastT = 1.8; }

  update(dt) {
    super.update(dt);
    if (this.toastT > 0) this.toastT -= dt;
  }

  draw(c) {
    MenuBackdrop.draw(c, { dim: 0.72 });
    const title = this.title;
    Theme.drawPunch(c, title, Game.W / 2 - (this.showCoins ? 20 : 0), Game.top + 92, Math.min(54, 54 * 290 / Theme.textWidth(title, 54, { font: Theme.Font.TITLE })), (0xffffffff | 0), (0xff8fe9ff | 0), { glow: Theme.CYAN });
    if (this.showCoins) Theme.coinBadge(c, Game.W - 196, Game.top + 44, 176, 52, Game.profile.coins);
    this.drawPage(c);
    this.drawWidgets(c);
    if (this.toastT > 0 && this._toast != null) {
      const a = Math.min(1, this.toastT / 0.3);
      const y = Game.bottom - 150;
      Theme.panel(c, 70, y - 50, Game.W - 70, y + 30, { radius: 26, border: this.toastColor, alpha: a });
      Theme.drawText(c, this._toast, Game.W / 2, y + 2, 30, { color: Theme.TEXT, font: Theme.Font.HEAD, alpha: a });
    }
    this.drawOverlays(c);
  }

  drawPage(c) { throw new Error('abstract'); }
}
