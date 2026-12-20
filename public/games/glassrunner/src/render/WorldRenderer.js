// Port of render/WorldRenderer.kt: the pseudo-3D world of a run.
import { LinearGradient, Matrix, Paint, RadialGradient, RectF, Shader } from '../gfx.js';
import { Catalog, GlassType, ObstacleKind, PowerUp, Scenery, Tuning } from '../core/Defs.js';
import { Difficulty } from '../core/Director.js';
import { RunnerState } from '../core/RunSim.js';
import { Game } from '../engine/Engine.js';
import { Icon, Icons } from '../ui/Icons.js';
import { Theme } from '../ui/Theme.js';
import { Camera3D, Draw3D } from './Camera3D.js';
import { GlassFx } from './GlassFx.js';
import { Pose, RunnerArt } from './RunnerArt.js';
import { Textures } from './Textures.js';
import { atLeast, clamp, hashCode, KRandom, mod, toInt } from '../kt.js';

class Item {
  constructor() { this.z = 0; this.kind = 0; this.ref = null; this.i = 0; }
}

const K_OBST = 0, K_COIN = 1, K_PICK = 2, K_BALL = 3, K_RUNNER = 4;
const K_SCEN_L = 5, K_SCEN_R = 6, K_ARCH = 7, K_LAMP = 8, K_SHARDS = 9;
const K_TRACK = 10, K_TRAIN = 11;

const byZ = (a, b) => (b.z < a.z ? -1 : b.z > a.z ? 1 : 0); // b.z.compareTo(a.z)

/**
 * Pseudo-3D renderer for a run: camera director, parallax backdrop, road, per-world scenery,
 * obstacles, glass, coins, pickups, balls and the runner, painted far-to-near.
 */
export class WorldRenderer {
  constructor() {
    this.cam = new Camera3D();
    this.d = new Draw3D(this.cam);
    this.glass = new GlassFx(this.d);
    this.world = Catalog.worlds[0];
    this.character = Catalog.characters[0];
    this.ball = Catalog.balls[0];

    // camera director state
    this.camX = 0;
    this.camYOff = 0;
    this.fovK = 1;
    this.push = 0;
    this.shake = 0;
    this.shakeT = 0;
    this.tilt = 0;
    this.reducedCamera = false;
    this.reducedFx = false;
    /** Lateral offset added to the camera (e.g. menu attract mode). */
    this.horizonFrac = 0.3;

    this.mtx = new Matrix();
    this.src = new Array(8).fill(0);
    this.dst = new Array(8).fill(0);
    this.bmpPaint = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
    this.rect = new RectF();

    this.RW = 3.75; // road half width

    // frame
    this.pool = [];
    this.items = [];
    this.used = 0;

    // elevated rail line (city)
    this.TRAIN_CARS = 5;
    this.CAR_LEN = 13;
    this.trainClock = 0;

    this.carColors = [(0xFFE83A5A | 0), (0xFF2A8AFF | 0), (0xFFF2F4FF | 0), (0xFF2BE38A | 0), (0xFFFFB020 | 0), (0xFF8B5CFF | 0)];
    this.truckColors = [(0xFF2A6AD8 | 0), (0xFFD8402A | 0), (0xFF2AA86A | 0), (0xFF8A4AD8 | 0)];
  }

  get farZ() { return Tuning.VIEW_DIST; }

  // ------------------------------------------------------------------ camera
  updateCamera(sim, dt) {
    const k = Math.min(1, dt * 7);
    this.camX += (sim.x * 0.7 - this.camX) * k;
    let wantY;
    if (sim.state === RunnerState.JUMP) wantY = sim.y * 0.38;
    else if (sim.state === RunnerState.SLIDE) wantY = -0.35;
    else wantY = 0;
    this.camYOff += (wantY - this.camYOff) * Math.min(1, dt * 6);
    const mul = sim.speed / Tuning.BASE_SPEED;
    const wantFov = this.reducedCamera ? 1 : 1 / (1 + (mul - 1) * 0.22);
    this.fovK += (wantFov - this.fovK) * Math.min(1, dt * 2);
    const slow = sim.comboSlowT > 0 || sim.timeScale < 0.8 ? 1 : 0;
    this.push += ((this.reducedCamera ? slow * 0.3 : slow) - this.push) * Math.min(1, dt * 5);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 2.5);
    this.shakeT += dt;
    const lean = clamp((Tuning.laneX(sim.lane) - sim.x) / Tuning.LANE_W, -1, 1);
    this.tilt += ((this.reducedCamera ? 0 : -lean * 1.6) - this.tilt) * Math.min(1, dt * 8);
    this.place(sim.s, { speed: sim.speed });
  }

  /** Places the camera behind distance [s]; used directly by menu backdrops. */
  place(s, { speed = Tuning.BASE_SPEED } = {}) {
    const cam = this.cam;
    cam.x = this.camX;
    cam.y = 5.6 + this.camYOff;
    cam.z = s - 5.0 + this.push * 1.0;
    cam.f = 660 * this.fovK * (1 + this.push * 0.06);
    cam.cx = Game.W / 2;
    cam.horizon = Game.H * this.horizonFrac - this.camYOff * 30;
    const sh = this.reducedCamera ? this.shake * 0.25 : this.shake;
    if (sh > 0) {
      cam.cx += Math.sin(this.shakeT * 61) * 14 * sh;
      cam.horizon += Math.sin(this.shakeT * 47 + 1) * 10 * sh;
    }
    void speed;
  }

  // ------------------------------------------------------------------ frame
  item(z, kind, ref, { i = 0 } = {}) {
    if (this.used >= this.pool.length) this.pool.push(new Item());
    const it = this.pool[this.used++];
    it.z = z; it.kind = kind; it.ref = ref; it.i = i;
    this.items.push(it);
  }

  /**
   * Draws the world. [targetable] marks glass in tap range; [t] is wall time for animation.
   */
  draw(c, sim, s, t, { targetable = () => false, runnerVisible = true } = {}) {
    const cam = this.cam, farZ = this.farZ;
    this.trainClock = t;
    c.save();
    if (this.tilt !== 0) c.rotate(this.tilt, Game.W / 2, Game.H * 0.7);
    this.backdrop(c, s);
    this.road(c, s, t);
    if (sim != null) for (const o of sim.obstacles) if (o.kind.ground) this.groundHazard(c, o, t);

    this.items.length = 0; this.used = 0;
    this.sceneryItems(s);
    if (sim != null) {
      for (const o of sim.obstacles) if (!o.kind.ground && o.z + o.kind.len > cam.z + cam.near && o.z - s < farZ) this.item(o.z, K_OBST, o);
      for (const cn of sim.coins) if (!cn.taken && cn.z > cam.z + 1 && cn.z - s < farZ) this.item(cn.z, K_COIN, cn);
      for (const p of sim.pickups) if (!p.taken && p.z > cam.z + 1 && p.z - s < farZ) this.item(p.z, K_PICK, p);
      for (const b of sim.balls) if (b.alive) this.item(b.z, K_BALL, b);
      if (runnerVisible) this.item(sim.s, K_RUNNER, sim);
    }
    this.item(s + 0.5, K_SHARDS, null, { i: 0 }); // marker: shards behind runner drawn before this
    this.items.sort(byZ);
    let shardsFarDone = false;
    for (const it of this.items) {
      if (!shardsFarDone && it.z <= s + 0.5) { this.glass.drawShards(c, s + 0.5, true); shardsFarDone = true; }
      switch (it.kind) {
        case K_OBST: this.obstacle(c, it.ref, sim, t, targetable); break;
        case K_COIN: this.coin(c, it.ref, t); break;
        case K_PICK: this.pickup(c, it.ref, t); break;
        case K_BALL: this.ballDraw(c, it.ref); break;
        case K_RUNNER: this.runner(c, it.ref, t); break;
        case K_SCEN_L: case K_SCEN_R: this.scenery(c, it.i, it.kind === K_SCEN_L ? -1 : 1, t); break;
        case K_ARCH: this.arch(c, it.i, t); break;
        case K_LAMP: this.lamp(c, it.i, t); break;
        case K_TRACK: this.track(c, it.i); break;
        case K_TRAIN: this.trainCar(c, it.i, s); break;
      }
    }
    if (!shardsFarDone) this.glass.drawShards(c, s + 0.5, true);
    this.glass.drawShards(c, s + 0.5, false);
    this.weather(c, t);
    c.restore();
  }

  fog(z) {
    const farZ = this.farZ;
    const dz = z - this.cam.z;
    const it = 1 - clamp((dz - farZ * 0.62) / (farZ * 0.38), 0, 1);
    return it * it;
  }

  // ------------------------------------------------------------------ backdrop & road
  backdrop(c, s) {
    const world = this.world, rect = this.rect;
    const bmp = Textures.backdrop(world, Game.W, atLeast(this.cam.horizon, 200), 1);
    const par = clamp(-this.camX * 9, -80, 80);
    rect.set(-80 + par, 0, Game.W + 80 + par, bmp.height);
    c.drawBitmap(bmp, null, rect, Textures.bmpPaint);
    if (rect.bottom < Game.H) {
      Theme.fill.shader = null;
      Theme.fill.color = world.fog;
      c.drawRect(0, rect.bottom - 2, Game.W, Game.H, Theme.fill);
    }
    void s;
  }

  road(c, s, t) {
    const cam = this.cam, d = this.d, world = this.world, RW = this.RW;
    const zn = cam.z + cam.near + 0.05;
    const zf = cam.z + this.farZ;
    const yN = cam.sy(0, zn); const yF = cam.sy(0, zf);
    let side;
    switch (world.scenery) {
      case Scenery.CITY: side = (0xFF232846 | 0); break;
      case Scenery.TEMPLE: side = (0xFF5A4636 | 0); break;
      case Scenery.FROZEN: side = (0xFFE6F2FF | 0); break;
      case Scenery.SPACE: side = (0xFF2E354C | 0); break;
      case Scenery.BRIDGE: side = (0xFF22163A | 0); break;
    }
    // ground beyond road (sidewalks / snow / deck)
    d.quad(-RW - 9, 0, zn, RW + 9, 0, zn, RW + 9, 0, zf, -RW - 9, 0, zf);
    d.fill.shader = new LinearGradient(0, yF, 0, yN, Theme.lerpColor(side, world.fog, 0.6), side, Shader.TileMode.CLAMP);
    c.drawPath(d.path, d.fill);
    // road
    d.quad(-RW, 0, zn, RW, 0, zn, RW, 0, zf, -RW, 0, zf);
    d.fill.shader = new LinearGradient(0, yF, 0, yN, [world.roadFar, Theme.lerpColor(world.roadFar, world.road, 0.6), world.road], [0, 0.25, 1], Shader.TileMode.CLAMP);
    c.drawPath(d.path, d.fill);
    d.fill.shader = null;
    // wet sheen / centre glow
    if (world.scenery === Scenery.CITY || world.scenery === Scenery.BRIDGE) {
      d.quad(-1.6, 0, zn, 1.6, 0, zn, 0.4, 0, zf, -0.4, 0, zf);
      d.fill.shader = new LinearGradient(0, yF, 0, yN, Theme.withAlpha(world.neonB, 0.22), Theme.withAlpha(world.neonA, 0.02), Shader.TileMode.CLAMP);
      c.drawPath(d.path, d.fill);
      d.fill.shader = null;
    }
    // transverse seams (sell the speed)
    const seam = 7;
    let z = Math.floor(zn / seam) * seam;
    while (z < zf) {
      if (z > zn) {
        const a = this.fog(z) * 0.28;
        if (a > 0.01) d.fillQuad(c, Theme.withAlpha((0xFF000000 | 0), a), -RW, 0, z, RW, 0, z, RW, 0, z + 0.18, -RW, 0, z + 0.18);
      }
      z += seam;
    }
    // dashed lane lines
    const dash = 6;
    z = Math.floor(zn / dash) * dash;
    while (z < zf) {
      const z0 = Math.max(z, zn); const z1 = z + 3.8;
      if (z1 > zn) {
        const a = this.fog(z0);
        for (const lx of [-Tuning.LANE_W / 2, Tuning.LANE_W / 2]) {
          d.fillQuad(c, Theme.withAlpha(world.line, 0.22 * a), lx - 0.3, 0, z0, lx + 0.3, 0, z0, lx + 0.3, 0, z1 + 0.4, lx - 0.3, 0, z1 + 0.4);
          d.fillQuad(c, Theme.withAlpha(world.line, 0.95 * a), lx - 0.09, 0, z0, lx + 0.09, 0, z0, lx + 0.09, 0, z1, lx - 0.09, 0, z1);
          d.fillQuad(c, Theme.withAlpha((0xFFFFF4C8 | 0), 0.8 * a), lx - 0.03, 0, z0, lx + 0.03, 0, z0, lx + 0.03, 0, z1, lx - 0.03, 0, z1);
        }
      }
      z += dash;
    }
    // neon edges
    for (const sx of [-1, 1]) {
      const ex = sx * (RW - 0.08);
      d.quad(ex - 0.28, 0, zn, ex + 0.28, 0, zn, ex + 0.28, 0, zf, ex - 0.28, 0, zf);
      d.fill.shader = new LinearGradient(0, yF, 0, yN, Theme.withAlpha(world.neonA, 0.05), Theme.withAlpha(world.neonA, 0.35), Shader.TileMode.CLAMP);
      c.drawPath(d.path, d.fill);
      d.quad(ex - 0.07, 0, zn, ex + 0.07, 0, zn, ex + 0.07, 0, zf, ex - 0.07, 0, zf);
      d.fill.shader = new LinearGradient(0, yF, 0, yN, Theme.withAlpha(world.neonA, 0.3), Theme.lerpColor(world.neonA, (0xFFFFFFFF | 0), 0.5), Shader.TileMode.CLAMP);
      c.drawPath(d.path, d.fill);
      d.fill.shader = null;
      // curb
      d.quad(sx * RW, 0, zn, sx * RW, 0.22, zn, sx * RW, 0.22, zf, sx * RW, 0, zf);
      d.fill.color = Theme.withAlpha(Theme.shade(side, 0.6), 0.9);
      c.drawPath(d.path, d.fill);
    }
    // horizon haze
    const hz = cam.horizon;
    d.fill.shader = new LinearGradient(0, hz - 70, 0, hz + 40, [0x00000000, Theme.withAlpha(world.fog, 0.85), 0x00000000], [0, 0.6, 1], Shader.TileMode.CLAMP);
    c.drawRect(0, hz - 70, Game.W, hz + 40, d.fill);
    d.fill.shader = null;
    void t; void s;
  }

  groundHazard(c, o, t) {
    const cam = this.cam, d = this.d, world = this.world;
    const z0 = Math.max(o.z, cam.z + cam.near + 0.05);
    const z1 = o.z + o.kind.len;
    if (z1 <= z0 || o.z - cam.z > this.farZ) return;
    const a = this.fog(o.z);
    const x0 = o.x - o.kind.hx; const x1 = o.x + o.kind.hx;
    if (o.kind === ObstacleKind.GAP) {
      // void with depth: far wall lit, abyss gradient
      d.quad(x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1);
      d.fill.shader = new LinearGradient(0, cam.sy(0, z1), 0, cam.sy(0, z0), Theme.withAlpha((0xFF000000 | 0), a), Theme.withAlpha((0xFF0A0418 | 0), a), Shader.TileMode.CLAMP);
      c.drawPath(d.path, d.fill);
      d.fill.shader = null;
      if (z1 > cam.z + cam.near) {
        const r = d.faceRect(x0, -1.2, x1, 0, z1);
        d.fill.shader = new LinearGradient(0, r.top, 0, r.bottom, Theme.withAlpha(Theme.shade(world.road, 1.4), a), Theme.withAlpha((0xFF000000 | 0), a), Shader.TileMode.CLAMP);
        c.drawRect(r, d.fill);
        d.fill.shader = null;
      }
      // hazard edge lights
      for (const ez of [o.z, z1]) if (ez > cam.z + cam.near) {
        d.line(c, x0, 0.02, ez, x1, 0.02, ez, Theme.withAlpha(Theme.ORANGE, a), Math.max(2, cam.scale(ez) * 0.08));
        const blink = (toInt(t * 3) % 2) === 0 ? 1 : 0.4;
        Textures.drawGlow(c, cam.sx(x0, ez), cam.sy(0.05, ez), cam.scale(ez) * 0.35, Theme.ORANGE, blink * a);
        Textures.drawGlow(c, cam.sx(x1, ez), cam.sy(0.05, ez), cam.scale(ez) * 0.35, Theme.ORANGE, blink * a);
      }
    } else {
      // damaged road: a molten crack field with broken, tilted slabs
      d.quad(x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1);
      d.fill.shader = new LinearGradient(0, cam.sy(0, z1), 0, cam.sy(0, z0), Theme.withAlpha((0xFF3A0A00 | 0), a), Theme.withAlpha((0xFF1A0500 | 0), a), Shader.TileMode.CLAMP);
      c.drawPath(d.path, d.fill);
      d.fill.shader = null;
      const pulse = 0.75 + 0.25 * Math.sin(t * 5 + o.id);
      Textures.drawGlow(c, cam.sx(o.x, o.z + o.kind.len / 2), cam.sy(0.1, o.z + o.kind.len / 2), cam.scale(o.z + 1.5) * 2.2, (0xFFFF5A10 | 0), 0.55 * a * pulse);
      const rr = new KRandom(o.id);
      const cols = 3; const rows = 3;
      const cw = (x1 - x0) / cols; const rl = o.kind.len / rows;
      for (let q = 0; q < rows; q++) for (let k = 0; k < cols; k++) {
        const sz0 = o.z + q * rl + 0.12; const sz1 = sz0 + rl - 0.24;
        if (sz0 < cam.z + cam.near + 0.1) continue;
        const sx0 = x0 + k * cw + 0.1; const sx1 = sx0 + cw - 0.2;
        const lift = rr.nextFloat() * 0.28;
        const tiltL = rr.nextFloat() * 0.2;
        // lava seam (glowing gap around each slab)
        d.fillQuad(c, Theme.withAlpha(Theme.lerpColor((0xFFFF3A00 | 0), (0xFFFFD040 | 0), rr.nextFloat()), a * pulse), sx0 - 0.08, 0.01, sz0 - 0.08, sx1 + 0.08, 0.01, sz0 - 0.08, sx1 + 0.08, 0.01, sz1 + 0.08, sx0 - 0.08, 0.01, sz1 + 0.08);
        // slab top
        d.fillQuad(c, Theme.withAlpha(Theme.shade(world.road, 1.15 + rr.nextFloat() * 0.25), a), sx0, lift + tiltL, sz0, sx1, lift, sz0, sx1, lift * 0.5, sz1, sx0, lift * 0.5 + tiltL, sz1);
        // slab front edge
        if (lift > 0.05) d.fillQuad(c, Theme.withAlpha(Theme.shade(world.road, 0.6), a), sx0, 0, sz0, sx1, 0, sz0, sx1, lift, sz0, sx0, lift + tiltL, sz0);
      }
      for (const sx of [x0 + 0.15, x1 - 0.15]) if (o.z > cam.z + cam.near) this.cone(c, sx, o.z, a);
    }
  }

  cone(c, x, z, a) {
    const d = this.d;
    d.path.reset();
    d.moveTo(x - 0.22, 0, z); d.lineTo(x + 0.22, 0, z); d.lineTo(x + 0.03, 0.62, z); d.lineTo(x - 0.03, 0.62, z); d.path.close();
    d.fill.color = Theme.withAlpha(Theme.ORANGE, a);
    c.drawPath(d.path, d.fill);
    d.fill.color = Theme.withAlpha((0xFFFFFFFF | 0), a);
    const r = d.faceRect(x - 0.12, 0.25, x + 0.12, 0.36, z);
    c.drawRect(r, d.fill);
  }

  // ------------------------------------------------------------------ scenery
  hash(k, side) {
    let h = (Math.imul(k, 374761393) + Math.imul(side, 668265263) + Math.imul(hashCode(this.world.id), (2246822519 | 0))) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return h ^ (h >>> 16);
  }
  rnd01(h, salt) { return ((((Math.imul(h, 31) + Math.imul(salt, 977)) | 0) >>> 1) % 10000) / 10000; }

  get slot() {
    switch (this.world.scenery) {
      case Scenery.CITY: return 15;
      case Scenery.TEMPLE: return 11;
      case Scenery.FROZEN: return 13;
      case Scenery.SPACE: return 12;
      case Scenery.BRIDGE: return 16;
    }
  }

  sceneryItems(s) {
    const cam = this.cam, world = this.world, farZ = this.farZ;
    const sp = this.slot;
    const k0 = toInt(Math.floor((cam.z - sp) / sp));
    const k1 = toInt(Math.floor((cam.z + farZ) / sp));
    for (let k = k0; k <= k1; k++) {
      const z = k * sp;
      this.item(z + 0.01, K_SCEN_L, null, { i: k });
      this.item(z + 0.02, K_SCEN_R, null, { i: k });
      if (world.scenery === Scenery.SPACE && k % 2 === 0) this.item(z + 6, K_ARCH, null, { i: k });
      if (world.scenery === Scenery.TEMPLE && k % 6 === 0) this.item(z + 5, K_ARCH, null, { i: k });
      if (world.scenery === Scenery.BRIDGE && k % 4 === 0) this.item(z + 8, K_ARCH, null, { i: k });
      if (world.scenery === Scenery.CITY && k % 2 === 1) this.item(z + 7, K_LAMP, null, { i: k });
      if (world.scenery === Scenery.CITY) this.item(z + 0.03, K_TRACK, null, { i: k });
    }
    if (world.scenery === Scenery.CITY) for (let j = 0; j < this.TRAIN_CARS; j++) {
      const z0 = this.carZ0(s, j);
      if (z0 + this.CAR_LEN > cam.z + 2 && z0 - cam.z < farZ) this.item(z0, K_TRAIN, null, { i: j });
    }
  }

  scenery(c, k, side, t) {
    const cam = this.cam, d = this.d, world = this.world;
    const sp = this.slot;
    const z0 = k * sp;
    const h = this.hash(k, side);
    const a = this.fog(z0);
    if (a <= 0.01) return;
    switch (world.scenery) {
      case Scenery.CITY: {
        const gap = 1.5 + this.rnd01(h, 1) * 2;
        const len = sp - gap;
        const ht = 9 + this.rnd01(h, 2) * 22;
        const inner = side > 0 ? 12.6 + this.rnd01(h, 3) * 1.4 : 6.0 + this.rnd01(h, 3) * 1.6;
        this.building(c, side, inner, inner + 9, ht, z0, z0 + len, Textures.facades(world)[(h >>> 3) % 4], a);
        if (this.rnd01(h, 4) < 0.55) this.neonSign(c, side, inner, ht, z0 + len * 0.3, h, t, a);
        break;
      }
      case Scenery.BRIDGE: {
        // distant towers + guard rail
        const ht = 14 + this.rnd01(h, 2) * 30;
        if (this.rnd01(h, 5) < 0.7) this.building(c, side, 15 + this.rnd01(h, 3) * 6, 24, ht, z0, z0 + sp * 0.7, Textures.facades(world)[(h >>> 3) % 4], a * 0.9);
        this.rail(c, side, z0, z0 + sp, a);
        if (this.rnd01(h, 4) < 0.45) this.holo(c, side, z0 + sp * 0.5, h, t, a);
        break;
      }
      case Scenery.TEMPLE: {
        // stone wall with carved facade, pillars and lanterns
        this.building(c, side, 7.2, 12, 6.5 + this.rnd01(h, 2) * 3, z0, z0 + sp, Textures.facades(world)[(h >>> 3) % 4], a);
        const px = side * 4.6;
        d.box(c, px - 0.4, px + 0.4, 0, 5.2, z0 + 2, z0 + 2.8, (0xFF8A6A54 | 0), (0xFF3A2820 | 0), (0xFF5A4232 | 0), (0xFFA88870 | 0), { alpha: a, sideDark: (0xFF2A1C14 | 0) });
        d.box(c, px - 0.55, px + 0.55, 5.2, 5.6, z0 + 1.85, z0 + 2.95, (0xFFB09078 | 0), (0xFF6A5040 | 0), (0xFF6A5040 | 0), (0xFFC8A890 | 0), { alpha: a });
        if (z0 + 2 > cam.z + cam.near) {
          const lx = px - side * 0.7;
          const ly = 4.2 + Math.sin(t * 2 + k) * 0.05;
          const r = d.faceRect(lx - 0.22, ly - 0.45, lx + 0.22, ly + 0.2, z0 + 2);
          Textures.drawGlow(c, r.centerX(), r.centerY(), r.width() * 3, (0xFFFFA040 | 0), 0.8 * a);
          Theme.roundRect(c, r.left, r.top, r.right, r.bottom, r.width() * 0.4, Theme.withAlpha((0xFFFF5A2A | 0), a));
          d.fill.color = Theme.withAlpha((0xFFFFE0A0 | 0), a);
          c.drawRect(r.left + r.width() * 0.3, r.top + r.height() * 0.2, r.right - r.width() * 0.3, r.bottom - r.height() * 0.2, d.fill);
        }
        break;
      }
      case Scenery.FROZEN: {
        this.building(c, side, 8 + this.rnd01(h, 3) * 2, 20, 7 + this.rnd01(h, 2) * 12, z0, z0 + sp * (0.6 + this.rnd01(h, 6) * 0.4), Textures.facades(world)[(h >>> 3) % 4], a);
        for (let q = 0; q <= 1; q++) {
          const tx = side * (4.8 + this.rnd01(h, 7 + q) * 2);
          this.pine(c, tx, z0 + 2 + q * sp * 0.5, 2.6 + this.rnd01(h, 9 + q) * 2.4, a);
        }
        break;
      }
      case Scenery.SPACE: {
        this.building(c, side, 5.4, 9, 8, z0, z0 + sp, Textures.facades(world)[(h >>> 3) % 4], a);
        if (z0 > cam.z + cam.near) {
          const x = side * 5.38;
          const r = d.faceRect(x - 0.04, 0.3, x + 0.04, 7.5, z0);
          Textures.drawGlow(c, r.centerX(), cam.sy(0.4, z0), cam.scale(z0) * 0.8, world.neonA, 0.6 * a);
        }
        break;
      }
    }
  }

  /** A building block along the road whose inner side wall faces the road, textured with a facade. */
  building(c, side, inner, outer, ht, z0, z1, bmp, a) {
    const cam = this.cam, d = this.d, dst = this.dst;
    if (z1 <= cam.z + cam.near) return;
    const x0 = side < 0 ? -outer : inner;
    const x1 = side < 0 ? -inner : outer;
    const zc = Math.max(z0, cam.z + cam.near + 0.02);
    const uCrop = clamp((zc - z0) / (z1 - z0), 0, 0.98);
    const ix = side < 0 ? x1 : x0;
    // inner face: quad (ix, 0..ht, zc..z1)
    this.setSrc(bmp, uCrop);
    // texture: u along z (near→far), v from top to bottom
    dst[0] = cam.sx(ix, zc); dst[1] = cam.sy(ht, zc);
    dst[2] = cam.sx(ix, z1); dst[3] = cam.sy(ht, z1);
    dst[4] = cam.sx(ix, z1); dst[5] = cam.sy(0, z1);
    dst[6] = cam.sx(ix, zc); dst[7] = cam.sy(0, zc);
    this.drawMapped(c, bmp, a * 0.92);
    // front face (towards the camera)
    if (z0 >= cam.z + cam.near) {
      this.setSrc(bmp, 0);
      dst[0] = cam.sx(x0, z0); dst[1] = cam.sy(ht, z0);
      dst[2] = cam.sx(x1, z0); dst[3] = cam.sy(ht, z0);
      dst[4] = cam.sx(x1, z0); dst[5] = cam.sy(0, z0);
      dst[6] = cam.sx(x0, z0); dst[7] = cam.sy(0, z0);
      this.drawMapped(c, bmp, a);
      const r = d.faceRect(x0, 0, x1, ht, z0);
      d.fill.shader = null;
      d.fill.color = Theme.withAlpha((0xFF000000 | 0), 0.35 * a);
      c.drawRect(r, d.fill);
      // rim light
      d.stroke.shader = null;
      d.stroke.color = Theme.withAlpha(this.world.neonA, 0.5 * a);
      d.stroke.strokeWidth = 1.5;
      c.drawLine(cam.sx(ix, z0), cam.sy(ht, z0), cam.sx(ix, z0), cam.sy(0, z0), d.stroke);
    }
    // fog tint over far buildings
    const fa = 1 - a;
    if (fa > 0.02) {
      d.quad(ix, ht, zc, ix, ht, z1, ix, 0, z1, ix, 0, zc);
      d.fill.color = Theme.withAlpha(this.world.fog, fa * 0.6);
      c.drawPath(d.path, d.fill);
    }
  }

  // ------------------------------------------------------------------ elevated rail line (city)
  carZ0(s, j) {
    const head = s + 190 - ((this.trainClock * 15) % 420);
    return head - (j + 1) * (this.CAR_LEN + 0.7);
  }

  track(c, k) {
    const cam = this.cam, d = this.d;
    const sp = this.slot;
    const z0 = Math.max(k * sp, cam.z + 2.5); const z1 = (k + 1) * sp;
    if (z1 <= z0) return;
    const a = this.fog(z0);
    const pz = k * sp + 6;
    if (pz > cam.z + 2) d.box(c, 9.6, 10.4, 0, 5.2, pz, pz + 0.8, (0xFF4A3A5E | 0), (0xFF22182E | 0), (0xFF2A2036 | 0), null, { alpha: a, sideDark: (0xFF140C1C | 0) });
    d.box(c, 8.2, 11.8, 5.2, 5.9, z0, z1, (0xFF5A4A6E | 0), (0xFF2A2036 | 0), (0xFF3A2C4A | 0), (0xFF6A5A80 | 0), { alpha: a });
    d.line(c, 8.25, 5.92, z0, 8.25, 5.92, z1, Theme.withAlpha((0xFFFFB052 | 0), 0.7 * a), Math.min(6, Math.max(1.2, cam.scale(z0) * 0.04)));
  }

  trainCar(c, j, s) {
    const cam = this.cam, d = this.d;
    const z0 = this.carZ0(s, j); const z1 = z0 + this.CAR_LEN;
    const zc = Math.max(z0, cam.z + 2);
    const a = this.fog(zc);
    d.box(c, 8.4, 11.6, 5.95, 9.1, z0, z1, (0xFFE6E8F2 | 0), (0xFF8A8EA6 | 0), (0xFFC8CCDA | 0), (0xFFD8DCE8 | 0), { alpha: a, sideDark: (0xFF7A7E96 | 0) });
    if (z1 <= zc) return;
    const x = 8.4;
    // red and gold livery stripes
    d.fillQuad(c, Theme.withAlpha((0xFFD8202A | 0), a), x, 6.55, zc, x, 6.55, z1, x, 6.95, z1, x, 6.95, zc);
    d.fillQuad(c, Theme.withAlpha((0xFFFFC531 | 0), a), x, 6.95, zc, x, 6.95, z1, x, 7.05, z1, x, 7.05, zc);
    // lit window band with pillars
    d.quad(x, 7.35, zc, x, 7.35, z1, x, 8.45, z1, x, 8.45, zc);
    d.fill.shader = new LinearGradient(0, cam.sy(8.45, zc), 0, cam.sy(7.35, zc), Theme.withAlpha((0xFFFFE2A0 | 0), a), Theme.withAlpha((0xFFFF9A40 | 0), a), Shader.TileMode.CLAMP);
    c.drawPath(d.path, d.fill);
    d.fill.shader = null;
    let wz = z0 + 1.2;
    while (wz < z1 - 0.5) {
      if (wz > zc) d.line(c, x, 7.35, wz, x, 8.45, wz, Theme.withAlpha((0xFF6A6E86 | 0), a), Math.min(10, Math.max(1.5, cam.scale(wz) * 0.12)));
      wz += 1.8;
    }
    if (z0 > cam.z + 2) {
      // rear face: tail lights + door
      const r = d.faceRect(8.4, 5.95, 11.6, 9.1, z0);
      Textures.drawGlow(c, r.left + r.width() * 0.15, r.bottom - r.height() * 0.25, r.width() * 0.18, (0xFFFF2A3A | 0), 0.8 * a);
      Textures.drawGlow(c, r.right - r.width() * 0.15, r.bottom - r.height() * 0.25, r.width() * 0.18, (0xFFFF2A3A | 0), 0.8 * a);
      d.fill.color = Theme.withAlpha((0xFF2A2E44 | 0), a);
      c.drawRect(r.centerX() - r.width() * 0.16, r.top + r.height() * 0.18, r.centerX() + r.width() * 0.16, r.bottom - r.height() * 0.08, d.fill);
    }
  }

  setSrc(bmp, uCrop) {
    const src = this.src;
    const w = bmp.width; const h = bmp.height;
    const u0 = w * uCrop;
    src[0] = u0; src[1] = 0; src[2] = w; src[3] = 0; src[4] = w; src[5] = h; src[6] = u0; src[7] = h;
  }

  drawMapped(c, bmp, a) {
    if (!this.mtx.setPolyToPoly(this.src, 0, this.dst, 0, 4)) return;
    this.bmpPaint.alpha = toInt(clamp(a, 0, 1) * 255);
    c.drawBitmap(bmp, this.mtx, this.bmpPaint);
  }

  neonSign(c, side, inner, ht, z, h, t, a) {
    const cam = this.cam, d = this.d, world = this.world;
    if (z <= cam.z + cam.near) return;
    const x = side * (inner - 0.05);
    const y0 = 3.5 + this.rnd01(h, 11) * atLeast(Math.min(6, ht - 5), 0);
    const col = this.rnd01(h, 12) < 0.5 ? world.neonA : world.neonB;
    const flick = this.rnd01(h, 13) < 0.2 && Math.sin(t * 23 + h) > 0.6 ? 0.3 : 1;
    d.quad(x, y0 + 3.2, z, x, y0 + 3.2, z + 1.0, x, y0, z + 1.0, x, y0, z);
    d.fill.color = Theme.withAlpha((0xFF0A0820 | 0), a);
    c.drawPath(d.path, d.fill);
    d.stroke.shader = null;
    d.stroke.color = Theme.withAlpha(col, a * flick);
    d.stroke.strokeWidth = Math.max(1.5, cam.scale(z) * 0.08);
    c.drawPath(d.path, d.stroke);
    const cx = cam.sx(x, z + 0.5); const cy = cam.sy(y0 + 1.6, z + 0.5);
    Textures.drawGlow(c, cx, cy, cam.scale(z) * 2.6, col, 0.45 * a * flick);
    // glyph bars
    for (let q = 0; q < 3; q++) {
      const yy = y0 + 0.6 + q * 0.9;
      d.line(c, x, yy, z + 0.25, x, yy, z + 0.75, Theme.withAlpha(Theme.lerpColor(col, (0xFFFFFFFF | 0), 0.5), a * flick), Math.max(1.5, cam.scale(z) * 0.12));
    }
  }

  rail(c, side, z0, z1, a) {
    const cam = this.cam, d = this.d, world = this.world;
    const x = side * (this.RW + 0.6);
    const zc = Math.max(z0, cam.z + 2.5);
    if (z1 <= zc) return;
    d.line(c, x, 1.0, zc, x, 1.0, z1, Theme.withAlpha(world.neonA, a), Math.max(1.5, cam.scale(zc) * 0.06));
    d.line(c, x, 0.5, zc, x, 0.5, z1, Theme.withAlpha(Theme.shade(world.neonA, 0.6), a), Math.max(1, cam.scale(zc) * 0.04));
    if (z0 > cam.z + cam.near) d.line(c, x, 0, z0, x, 1.0, z0, Theme.withAlpha((0xFF6A5A8A | 0), a), Math.max(1.5, cam.scale(z0) * 0.08));
  }

  holo(c, side, z, h, t, a) {
    const cam = this.cam, d = this.d, world = this.world;
    if (z <= cam.z + cam.near) return;
    const x0 = side * 5.2; const x1 = side * 9.5;
    const y0 = 4.5 + this.rnd01(h, 14) * 3;
    const r = d.faceRect(Math.min(x0, x1), y0, Math.max(x0, x1), y0 + 2.4, z);
    const col = this.rnd01(h, 15) < 0.5 ? world.neonA : world.neonB;
    const flick = 0.75 + 0.25 * Math.sin(t * 9 + h);
    d.fill.color = Theme.withAlpha(col, 0.18 * a * flick);
    c.drawRect(r, d.fill);
    d.stroke.shader = null;
    d.stroke.color = Theme.withAlpha(col, 0.9 * a * flick);
    d.stroke.strokeWidth = 2;
    c.drawRect(r, d.stroke);
    const words = ['SMASH', 'GLASS', 'RUN', 'NEON', 'FAST', 'BREAK'];
    Theme.drawText(c, words[(h >>> 5) % words.length], r.centerX(), r.centerY() + r.height() * 0.2, r.height() * 0.55, { color: Theme.withAlpha((0xFFFFFFFF | 0), flick), font: Theme.Font.TITLE, alpha: a });
    // scanlines
    let yy = r.top;
    d.stroke.strokeWidth = 1;
    d.stroke.color = Theme.withAlpha(col, 0.3 * a);
    while (yy < r.bottom) { c.drawLine(r.left, yy, r.right, yy, d.stroke); yy += 4; }
  }

  pine(c, x, z, ht, a) {
    const cam = this.cam, d = this.d;
    if (z <= cam.z + cam.near) return;
    d.box(c, x - 0.12, x + 0.12, 0, ht * 0.25, z, z + 0.2, (0xFF5A3A28 | 0), (0xFF3A2418 | 0), (0xFF3A2418 | 0), null, { alpha: a });
    for (let q = 0; q < 3; q++) {
      const yb = ht * (0.2 + q * 0.25); const w = ht * (0.42 - q * 0.1);
      d.path.reset();
      d.moveTo(x - w, yb, z); d.lineTo(x + w, yb, z); d.lineTo(x, yb + ht * 0.42, z); d.path.close();
      d.fill.color = Theme.withAlpha(Theme.lerpColor((0xFF1E5A5A | 0), (0xFF2A7A6A | 0), q / 2), a);
      c.drawPath(d.path, d.fill);
      d.path.reset();
      d.moveTo(x - w * 0.55, yb + ht * 0.18, z); d.lineTo(x + w * 0.55, yb + ht * 0.18, z); d.lineTo(x, yb + ht * 0.42, z); d.path.close();
      d.fill.color = Theme.withAlpha((0xFFF4FAFF | 0), a);
      c.drawPath(d.path, d.fill);
    }
  }

  lamp(c, k, t) {
    const cam = this.cam, d = this.d, world = this.world;
    const z = k * this.slot + 7;
    if (z <= cam.z + cam.near) return;
    const a = this.fog(z);
    for (const side of [-1, 1]) {
      const x = side * (this.RW + 0.9);
      d.line(c, x, 0, z, x, 6.2, z, Theme.withAlpha((0xFF2A3050 | 0), a), Math.max(2, cam.scale(z) * 0.12));
      d.line(c, x, 6.2, z, x - side * 1.6, 6.4, z, Theme.withAlpha((0xFF2A3050 | 0), a), Math.max(2, cam.scale(z) * 0.1));
      const lx = cam.sx(x - side * 1.6, z); const ly = cam.sy(6.3, z);
      Textures.drawGlow(c, lx, ly, cam.scale(z) * 1.8, world.neonA, 0.55 * a);
      Textures.drawGlow(c, cam.sx(x - side * 1.6, z), cam.sy(0, z), cam.scale(z) * 2.2, world.neonA, 0.12 * a);
    }
    void t;
  }

  /** Overhead structure spanning the road: space ribs, temple gates, bridge pylons. */
  arch(c, k, t) {
    const cam = this.cam, d = this.d, world = this.world;
    const z = k * this.slot + (world.scenery === Scenery.SPACE ? 6 : world.scenery === Scenery.TEMPLE ? 5 : 8);
    if (z + 0.8 <= cam.z + cam.near) return;
    const a = this.fog(z);
    if (world.scenery === Scenery.SPACE) {
      const top = (0xFF4A5470 | 0); const bot = (0xFF1C2236 | 0);
      d.box(c, -5.4, -4.6, 0, 8, z, z + 0.8, top, bot, (0xFF2A3048 | 0), (0xFF6A7490 | 0), { alpha: a });
      d.box(c, 4.6, 5.4, 0, 8, z, z + 0.8, top, bot, (0xFF2A3048 | 0), (0xFF6A7490 | 0), { alpha: a });
      d.box(c, -5.4, 5.4, 7.2, 8, z, z + 0.8, top, bot, (0xFF2A3048 | 0), (0xFF8A93B0 | 0), { alpha: a });
      if (z > cam.z + cam.near) {
        const glowA = 0.7 + 0.3 * Math.sin(t * 4 + k);
        d.line(c, -4.6, 7.15, z, 4.6, 7.15, z, Theme.withAlpha(world.neonA, a * glowA), Math.max(2, cam.scale(z) * 0.1));
        d.line(c, -4.62, 0.4, z, -4.62, 7.1, z, Theme.withAlpha(world.neonB, a * glowA), Math.max(2, cam.scale(z) * 0.08));
        d.line(c, 4.62, 0.4, z, 4.62, 7.1, z, Theme.withAlpha(world.neonB, a * glowA), Math.max(2, cam.scale(z) * 0.08));
      }
    } else if (world.scenery === Scenery.TEMPLE) {
      const red = (0xFFC8302A | 0); const dark = (0xFF7A1A14 | 0);
      d.box(c, -5.2, -4.5, 0, 7.4, z, z + 0.7, red, dark, dark, null, { alpha: a });
      d.box(c, 4.5, 5.2, 0, 7.4, z, z + 0.7, red, dark, dark, null, { alpha: a });
      d.box(c, -6.2, 6.2, 7.4, 8.1, z - 0.1, z + 0.8, (0xFF2A1A14 | 0), (0xFF140A08 | 0), (0xFF140A08 | 0), (0xFF3A2A20 | 0), { alpha: a });
      d.box(c, -5.6, 5.6, 6.2, 6.6, z, z + 0.7, red, dark, dark, null, { alpha: a });
    } else { // bridge pylon + cables
      for (const side of [-1, 1]) {
        const x = side * 5.4;
        d.box(c, x - 0.5, x + 0.5, 0, 26, z, z + 1, (0xFF3A2456 | 0), (0xFF140A24 | 0), (0xFF22143A | 0), null, { alpha: a });
        if (z > cam.z + 6) {
          d.line(c, x - side * 0.5, 25, z, x - side * 0.5, 0.5, z, Theme.withAlpha(world.neonA, 0.8 * a), Math.max(1.5, cam.scale(z) * 0.08));
          for (let q = 1; q <= 5; q++) d.line(c, x, 24, z + 0.5, x, 1.2, z + 0.5 + q * 6, Theme.withAlpha(world.neonB, 0.5 * a), Math.max(1, cam.scale(z) * 0.03));
        }
      }
    }
  }

  // ------------------------------------------------------------------ weather
  weather(c, t) {
    const d = this.d;
    if (this.world.scenery !== Scenery.FROZEN || this.reducedFx) return;
    d.fill.shader = null;
    for (let i = 0; i < 60; i++) {
      const px = ((i * 97.3 + t * (20 + (i % 7) * 6) + Math.sin(t + i) * 20) % (Game.W + 40)) - 20;
      const py = ((i * 151.7 + t * (90 + (i % 5) * 30)) % (Game.H + 40)) - 20;
      d.fill.color = Theme.withAlpha((0xFFFFFFFF | 0), 0.5 + (i % 3) * 0.15);
      c.drawCircle(px, py, 1.5 + (i % 4) * 0.9, d.fill);
    }
  }

  // ------------------------------------------------------------------ obstacles
  obstacle(c, o, sim, t, targetable) {
    const cam = this.cam, d = this.d, world = this.world;
    let a = this.fog(o.z);
    if (a <= 0.01) return;
    let xo = 0;
    let yo = 0;
    if (o.state === 3) { // knocked aside by a shield
      const k = Math.min(1, o.knockT / 0.5);
      xo = (o.x >= sim.x ? 1 : -1) * k * 3;
      yo = Math.sin(k * 3.14) * 1.2;
      a *= 1 - k * 0.7;
    }
    const x = o.x + xo;
    const z = o.z;
    const z1 = z + o.kind.len;
    switch (o.kind) {
      case ObstacleKind.GLASS: this.glass.drawPanel(c, o, world, t, targetable(o), sim.pendingDamage(o) > 0, a); break;
      case ObstacleKind.BARRIER: {
        d.box(c, x - 1.05, x + 1.05, yo, 0.85 + yo, z, z1, (0xFFE8EAF2 | 0), (0xFF8A90A8 | 0), (0xFF6A7088 | 0), (0xFFF4F6FF | 0), { alpha: a, sideDark: (0xFF3A4058 | 0) });
        if (z > cam.z + cam.near) {
          const r = d.faceRect(x - 1.05, 0.2 + yo, x + 1.05, 0.62 + yo, z);
          this.stripes(c, r, a);
          d.line(c, x - 1.05, 0.86 + yo, z, x + 1.05, 0.86 + yo, z, Theme.withAlpha(world.neonB, a), Math.max(2, cam.scale(z) * 0.07));
          Textures.drawGlow(c, r.centerX(), r.top, r.width() * 0.6, world.neonB, 0.25 * a);
        }
        break;
      }
      case ObstacleKind.BARRICADE: {
        for (const lx of [-0.85, 0.85]) d.box(c, x + lx - 0.08, x + lx + 0.08, yo, 1.0 + yo, z + 0.2, z + 0.35, (0xFF3A4058 | 0), (0xFF1A1E2E | 0), (0xFF22283A | 0), null, { alpha: a });
        d.box(c, x - 1.05, x + 1.05, 0.45 + yo, 0.95 + yo, z, z + 0.15, (0xFFFFD23A | 0), (0xFFE8A800 | 0), (0xFFB07A00 | 0), (0xFFFFE890 | 0), { alpha: a });
        if (z > cam.z + cam.near) {
          const r = d.faceRect(x - 1.05, 0.45 + yo, x + 1.05, 0.95 + yo, z);
          this.stripes(c, r, a, { dark: (0xFFE8302A | 0) });
          const blink = (toInt(t * 2.5 + o.id) % 2) === 0 ? 1 : 0.25;
          for (const lx of [-0.85, 0.85]) {
            const px = cam.sx(x + lx, z); const py = cam.sy(1.08 + yo, z);
            Textures.drawGlow(c, px, py, cam.scale(z) * 0.45, (0xFFFFB020 | 0), blink * a);
            d.fill.color = Theme.withAlpha((0xFFFFE070 | 0), a);
            c.drawCircle(px, py, cam.scale(z) * 0.07, d.fill);
          }
        }
        break;
      }
      case ObstacleKind.VEHICLE: case ObstacleKind.ONCOMING: this.car(c, o, x, yo, a, t); break;
      case ObstacleKind.OVERHEAD: {
        // gantry beam with hazard stripes; posts outside the lane
        for (const lx of [-1.22, 1.22]) d.box(c, x + lx - 0.07, x + lx + 0.07, 0, 3.4, z + 0.2, z + 0.35, (0xFF4A5470 | 0), (0xFF1C2236 | 0), (0xFF2A3048 | 0), null, { alpha: a });
        d.box(c, x - 1.25, x + 1.25, 1.1, 1.6, z, z1, (0xFFFFC531 | 0), (0xFFB38600 | 0), (0xFF8A6A00 | 0), (0xFFFFE080 | 0), { alpha: a });
        d.box(c, x - 1.25, x + 1.25, 3.0, 3.4, z, z1, (0xFF4A5470 | 0), (0xFF1C2236 | 0), (0xFF2A3048 | 0), (0xFF6A7490 | 0), { alpha: a });
        if (z > cam.z + cam.near) {
          const r = d.faceRect(x - 1.25, 1.1, x + 1.25, 1.6, z);
          this.stripes(c, r, a, { dark: (0xFF111111 | 0) });
          d.line(c, x - 1.2, 1.08, z, x + 1.2, 1.08, z, Theme.withAlpha(world.neonA, a), Math.max(2, cam.scale(z) * 0.06));
          Textures.drawGlow(c, r.centerX(), r.bottom, r.width() * 0.5, world.neonA, 0.4 * a);
          // warning sign hanging between bars
          const sr = d.faceRect(x - 0.55, 1.9, x + 0.55, 2.8, z);
          Theme.roundRect(c, sr.left, sr.top, sr.right, sr.bottom, sr.width() * 0.12, Theme.withAlpha((0xFF0A0F2E | 0), a));
          Icons.draw(c, Icon.DOWN, sr.centerX(), sr.centerY(), sr.height() * 0.7, { color: Theme.withAlpha(Theme.CYAN, a) });
        }
        break;
      }
      case ObstacleKind.BLOCKER: this.truck(c, o, x, a); break;
      default: break;
    }
  }

  stripes(c, r, a, { dark = (0xFFFF5A1A | 0) } = {}) {
    const d = this.d;
    c.save();
    c.clipRect(r);
    const w = r.height() * 0.9;
    let xx = r.left - r.height();
    d.fill.shader = null;
    d.fill.color = Theme.withAlpha(dark, a);
    while (xx < r.right) {
      d.path.reset();
      d.path.moveTo(xx, r.bottom); d.path.lineTo(xx + w * 0.5, r.bottom); d.path.lineTo(xx + w * 0.5 + r.height(), r.top); d.path.lineTo(xx + r.height(), r.top); d.path.close();
      c.drawPath(d.path, d.fill);
      xx += w;
    }
    c.restore();
  }

  car(c, o, x, yo, a, t) {
    const cam = this.cam, d = this.d;
    const z = o.z; const z1 = z + o.kind.len;
    const body = this.carColors[mod(o.variant, this.carColors.length)];
    const dark = Theme.shade(body, 0.45);
    const wheel = (0xFF0A0A12 | 0);
    // wheels
    for (const wz of [z + 0.6, z1 - 0.7]) for (const wx of [-0.85, 0.85])
      d.box(c, x + wx - 0.14, x + wx + 0.14, 0 + yo, 0.55 + yo, wz, wz + 0.6, wheel, wheel, wheel, null, { alpha: a });
    d.box(c, x - 0.95, x + 0.95, 0.25 + yo, 0.78 + yo, z, z1, body, dark, Theme.shade(body, 0.7), Theme.lerpColor(body, (0xFFFFFFFF | 0), 0.2), { alpha: a, sideDark: dark });
    // cabin
    const cz0 = z + (o.oncoming ? 1.3 : 0.9); const cz1 = z1 - (o.oncoming ? 0.8 : 1.2);
    d.box(c, x - 0.78, x + 0.78, 0.78 + yo, 1.2 + yo, cz0, cz1, (0xFF1A2A4A | 0), (0xFF0A1428 | 0), (0xFF142038 | 0), Theme.shade(body, 0.85), { alpha: a });
    if (z > cam.z + cam.near) {
      const r = d.faceRect(x - 0.95, 0.25 + yo, x + 0.95, 0.78 + yo, z);
      const lw = r.width() * 0.2;
      if (o.oncoming) {
        // headlights + beams
        const pulse = 0.85 + 0.15 * Math.sin(t * 10);
        for (const lx of [r.left + lw * 0.7, r.right - lw * 0.7]) {
          Textures.drawGlow(c, lx, r.top + r.height() * 0.35, r.width() * 0.5, (0xFFFFF6D0 | 0), pulse * a);
          d.fill.color = Theme.withAlpha((0xFFFFFFFF | 0), a);
          c.drawCircle(lx, r.top + r.height() * 0.35, r.height() * 0.13, d.fill);
        }
        const gz = z - 6;
        if (gz > cam.z + cam.near) {
          d.quad(x - 0.9, 0.01, z, x + 0.9, 0.01, z, x + 1.4, 0.01, gz, x - 1.4, 0.01, gz);
          d.fill.shader = new LinearGradient(0, cam.sy(0, z), 0, cam.sy(0, gz), Theme.withAlpha((0xFFFFF6D0 | 0), 0.3 * a), 0x00FFFFFF, Shader.TileMode.CLAMP);
          c.drawPath(d.path, d.fill);
          d.fill.shader = null;
        }
        // warning chevron above
        const wy = cam.sy(1.9 + yo + 0.1 * Math.sin(t * 8), z);
        Icons.draw(c, Icon.DOWN, cam.sx(x, z), wy, cam.scale(z) * 0.7, { color: Theme.withAlpha(Theme.ALERT, a) });
      } else {
        for (const lx of [r.left + lw * 0.6, r.right - lw * 0.6]) {
          Textures.drawGlow(c, lx, r.top + r.height() * 0.3, r.width() * 0.3, (0xFFFF2A3A | 0), 0.8 * a);
          d.fill.color = Theme.withAlpha((0xFFFF4A5A | 0), a);
          c.drawRect(lx - lw * 0.45, r.top + r.height() * 0.18, lx + lw * 0.45, r.top + r.height() * 0.42, d.fill);
        }
        // plate
        d.fill.color = Theme.withAlpha((0xFFF2F4FF | 0), a);
        c.drawRect(r.centerX() - lw * 0.6, r.top + r.height() * 0.55, r.centerX() + lw * 0.6, r.top + r.height() * 0.8, d.fill);
      }
    }
  }

  truck(c, o, x, a) {
    const cam = this.cam, d = this.d;
    const z = o.z; const z1 = z + o.kind.len;
    const col = this.truckColors[mod(o.variant, this.truckColors.length)];
    for (const wz of [z + 0.5, z + 1.6, z1 - 1.2]) for (const wx of [-0.9, 0.9])
      d.box(c, x + wx - 0.17, x + wx + 0.17, 0, 0.7, wz, wz + 0.75, (0xFF0A0A12 | 0), (0xFF0A0A12 | 0), (0xFF0A0A12 | 0), null, { alpha: a });
    d.box(c, x - 1.1, x + 1.1, 0.6, 3.6, z, z1, Theme.lerpColor(col, (0xFFFFFFFF | 0), 0.15), Theme.shade(col, 0.5), Theme.shade(col, 0.42), Theme.lerpColor(Theme.shade(col, 0.6), (0xFF8A94B8 | 0), 0.35), { alpha: a, sideDark: Theme.shade(col, 0.2) });
    // side stripes so trucks passing alongside read as vehicles
    const zs = Math.max(z, cam.z + 1.5);
    if (z1 > zs) for (const sx of [x - 1.1, x + 1.1]) {
      if ((sx < cam.x) === (x < cam.x)) {
        d.line(c, sx, 3.45, zs, sx, 3.45, z1, Theme.withAlpha((0xFFFFFFFF | 0), 0.35 * a), Math.min(8, Math.max(1.5, cam.scale(zs) * 0.05)));
        d.line(c, sx, 1.0, zs, sx, 1.0, z1, Theme.withAlpha(Theme.ORANGE, 0.7 * a), Math.min(8, Math.max(1.5, cam.scale(zs) * 0.05)));
      }
    }
    if (z > cam.z + cam.near) {
      const r = d.faceRect(x - 1.1, 0.6, x + 1.1, 3.6, z);
      d.stroke.shader = null;
      d.stroke.color = Theme.withAlpha(Theme.shade(col, 0.35), a);
      d.stroke.strokeWidth = Math.max(1.5, r.width() * 0.012);
      c.drawLine(r.centerX(), r.top + 3, r.centerX(), r.bottom - 3, d.stroke);
      for (let q = 1; q <= 3; q++) { const yy = r.top + (r.height() * q) / 4; c.drawLine(r.left + 4, yy, r.right - 4, yy, d.stroke); }
      // reflective bumper
      const br = d.faceRect(x - 1.1, 0.5, x + 1.1, 0.68, z);
      this.stripes(c, br, a, { dark: (0xFFFF2A3A | 0) });
      for (const lx of [r.left + r.width() * 0.08, r.right - r.width() * 0.08]) {
        Textures.drawGlow(c, lx, br.top - 4, r.width() * 0.18, (0xFFFF2A3A | 0), 0.8 * a);
      }
      // side-swipe hint arrows
      Icons.draw(c, Icon.LEFT, r.left + r.width() * 0.25, r.centerY(), r.width() * 0.18, { color: Theme.withAlpha((0xCCFFFFFF | 0), a) });
      Icons.draw(c, Icon.RIGHT, r.right - r.width() * 0.25, r.centerY(), r.width() * 0.18, { color: Theme.withAlpha((0xCCFFFFFF | 0), a) });
    }
  }

  // ------------------------------------------------------------------ pickups
  coin(c, cn, t) {
    const cam = this.cam, rect = this.rect;
    if (!cam.visible(cn.z)) return;
    const a = this.fog(cn.z);
    const sc = cam.scale(cn.z);
    const bob = Math.sin(t * 4 + cn.phase) * 0.08;
    const px = cam.sx(cn.x, cn.z); const py = cam.sy(cn.y + 0.55 + bob, cn.z);
    const rad = sc * 0.36;
    if (rad < 1) return;
    Textures.drawGlow(c, px, py, rad * 2.4, Theme.GOLD, 0.35 * a);
    const frames = Textures.coinFrames();
    const fr = frames[mod(toInt(t * 12 + cn.phase * 4), frames.length)];
    rect.set(px - rad, py - rad, px + rad, py + rad);
    Textures.bmpPaint.alpha = toInt(a * 255);
    c.drawBitmap(fr, null, rect, Textures.bmpPaint);
    Textures.bmpPaint.alpha = 255;
  }

  pickup(c, p, t) {
    const cam = this.cam, d = this.d, rect = this.rect;
    if (!cam.visible(p.z)) return;
    const a = this.fog(p.z);
    const sc = cam.scale(p.z);
    const px = cam.sx(p.x, p.z); const py = cam.sy(p.y + 1.0 + Math.sin(t * 3) * 0.12, p.z);
    const rad = sc * 0.55;
    const col = this.powerColor(p.kind);
    Textures.drawGlow(c, px, py, rad * 2.6, col, 0.6 * a);
    d.fill.shader = new RadialGradient(px - rad * 0.3, py - rad * 0.3, rad * 1.3, Theme.withAlpha(Theme.lerpColor(col, (0xFFFFFFFF | 0), 0.5), 0.9 * a), Theme.withAlpha(Theme.shade(col, 0.4), 0.9 * a), Shader.TileMode.CLAMP);
    c.drawCircle(px, py, rad, d.fill);
    d.fill.shader = null;
    d.stroke.shader = null;
    d.stroke.color = Theme.withAlpha((0xFFFFFFFF | 0), 0.9 * a);
    d.stroke.strokeWidth = Math.max(1.5, rad * 0.08);
    c.drawCircle(px, py, rad, d.stroke);
    Icons.draw(c, this.powerIcon(p.kind), px, py, rad * 1.1, { color: Theme.withAlpha((0xFFFFFFFF | 0), a) });
    // rotating ring
    rect.set(px - rad * 1.3, py - rad * 0.4, px + rad * 1.3, py + rad * 0.4);
    d.stroke.color = Theme.withAlpha(col, 0.8 * a);
    c.drawArc(rect, t * 200, 250, false, d.stroke);
  }

  powerColor(k) {
    switch (k) {
      case PowerUp.MAGNET: return (0xFFFF3B5C | 0);
      case PowerUp.SHIELD: return (0xFF29E6FF | 0);
      case PowerUp.MULTIBALL: return (0xFFFFC531 | 0);
      case PowerUp.SLOWMO: return (0xFF8B5CFF | 0);
      case PowerUp.MEGA_SMASH: return (0xFFFF7A1A | 0);
    }
  }

  powerIcon(k) {
    switch (k) {
      case PowerUp.MAGNET: return Icon.MAGNET;
      case PowerUp.SHIELD: return Icon.SHIELD;
      case PowerUp.MULTIBALL: return Icon.MULTI;
      case PowerUp.SLOWMO: return Icon.HOURGLASS;
      case PowerUp.MEGA_SMASH: return Icon.BOMB;
    }
  }

  ballDraw(c, b) {
    const cam = this.cam, d = this.d, ball = this.ball, rect = this.rect;
    if (!cam.visible(b.z)) return;
    // trail
    d.stroke.shader = null;
    let px = cam.sx(b.x, b.z); let py = cam.sy(b.y, b.z);
    const sc = cam.scale(b.z);
    for (let i = 1; i < b.trailN; i++) {
      const tz = b.trail[i * 3 + 2];
      if (!cam.visible(tz)) break;
      const qx = cam.sx(b.trail[i * 3], tz); const qy = cam.sy(b.trail[i * 3 + 1], tz);
      const k = 1 - i / b.trailN;
      d.stroke.color = Theme.withAlpha(ball.trail, 0.7 * k);
      d.stroke.strokeWidth = Math.max(1.5, cam.scale(tz) * 0.24 * k);
      c.drawLine(px, py, qx, qy, d.stroke);
      px = qx; py = qy;
    }
    const cx = cam.sx(b.x, b.z); const cy = cam.sy(b.y, b.z);
    const rad = Math.max(3, sc * 0.17);
    Textures.drawGlow(c, cx, cy, rad * 3, ball.trail, 0.5);
    rect.set(cx - rad, cy - rad, cx + rad, cy + rad);
    c.drawBitmap(Textures.ball(ball), null, rect, Textures.bmpPaint);
  }

  // ------------------------------------------------------------------ runner
  runner(c, sim, t) {
    const cam = this.cam, d = this.d, rect = this.rect;
    const z = sim.s;
    const u = cam.scale(z);
    const px = cam.sx(sim.x, z);
    const feet = cam.sy(sim.y, z);
    // ground shadow
    const gy = cam.sy(0, z);
    const sh = clamp(1 - sim.y / 3, 0.3, 1);
    rect.set(px - u * 0.45 * sh, gy - u * 0.1 * sh, px + u * 0.45 * sh, gy + u * 0.1 * sh);
    d.fill.shader = null;
    d.fill.color = 0x66000000;
    c.drawOval(rect, d.fill);
    let pose, k;
    switch (sim.state) {
      case RunnerState.JUMP: pose = Pose.JUMP; k = sim.jumpT / Tuning.JUMP_T; break;
      case RunnerState.SLIDE: pose = Pose.SLIDE; k = sim.slideT / Tuning.SLIDE_T; break;
      case RunnerState.CRASH: pose = Pose.CRASH; k = sim.crashT; break;
      default: pose = Pose.RUN; k = 0;
    }
    const throwK = clamp(1 - sim.throwT / 0.28, 0, 1);
    const lean = clamp((Tuning.laneX(sim.lane) - sim.x) / Tuning.LANE_W, -1, 1);
    const blink = sim.invulnT > 0 && (toInt(t * 16) % 2 === 0);
    RunnerArt.drawBack(c, px, feet, u, this.character, pose, sim.s * 1.15, k, throwK, lean, { alpha: blink ? 0.45 : 1 });
    // muzzle flash
    if (throwK > 0.6) Textures.drawGlow(c, px + u * 0.42, feet - u * 1.35, u * 0.5 * throwK, this.ball.trail, throwK);
    if (sim.shieldT > 0) {
      const fade = sim.shieldT < 2 ? (toInt(t * 8) % 2 === 0 ? 0.4 : 1) : 1;
      const cy = feet - u * 0.9;
      Textures.drawGlow(c, px, cy, u * 1.5, Theme.CYAN, 0.35 * fade);
      d.stroke.shader = null;
      d.stroke.color = Theme.withAlpha(Theme.CYAN, 0.75 * fade);
      d.stroke.strokeWidth = 3;
      rect.set(px - u * 0.9, cy - u * 1.15, px + u * 0.9, cy + u * 1.0);
      c.drawOval(rect, d.stroke);
      d.stroke.color = Theme.withAlpha((0xFFFFFFFF | 0), 0.5 * fade);
      c.drawArc(rect, 200 + t * 90, 60, false, d.stroke);
    }
    if (sim.magnetT > 0) {
      const r0 = u * (0.8 + ((t * 1.5) % 1) * 0.9);
      d.stroke.color = Theme.withAlpha((0xFFFF3B5C | 0), 0.5 * (1 - (t * 1.5) % 1));
      d.stroke.strokeWidth = 2.5;
      rect.set(px - r0, gy - r0 * 0.25, px + r0, gy + r0 * 0.25);
      c.drawOval(rect, d.stroke);
    }
  }

  /** Screen rect of a glass panel, padded for generous tap targets. */
  glassRect(o, out, pad) {
    if (!this.cam.visible(o.z)) return false;
    const r = this.d.faceRect(o.x - o.kind.hx, 0, o.x + o.kind.hx, o.kind.y1, o.z);
    out.set(r.left - pad, r.top - pad, r.right + pad, r.bottom + pad);
    return true;
  }

  /** Is [o] a glass panel whose current hp is not already covered by balls in flight? */
  needsBall(sim, o) { return o.isGlass && o.state === 0 && sim.pendingDamage(o) < o.hp - 0.001; }

  unusedRefs() { return [Math.abs(0), Difficulty.tierNames, GlassType.STANDARD]; }
}
