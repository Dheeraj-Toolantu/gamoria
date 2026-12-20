// Port of core/RunSim.kt.
import { KRandom, clamp, atLeast, atMost, defineEnum, minBy, removeIf, sumOf, toInt } from '../kt.js';
import { Tuning, Response, ObstacleKind, GlassType, PowerUp, Effects } from './Defs.js';
import { Difficulty, RunDifficultyDirector, Hazard, Fairness } from './Director.js';
import { PatternLibrary } from './Patterns.js';
import { GestureType } from './Gesture.js';

/** Kotlin's Float.MAX_VALUE. */
const FLOAT_MAX = 3.4028234663852886e38;

export class RunConfig {
  constructor(seed, {
    tutorial = false,
    ballPower = 0,
    comboLevel = 0,
    magnetLevel = 0,
    shieldLevel = 0,
    startShield = false,
    startMagnet = false,
    startMulti = false,
  } = {}) {
    this.seed = seed;
    this.tutorial = tutorial;
    this.ballPower = ballPower;
    this.comboLevel = comboLevel;
    this.magnetLevel = magnetLevel;
    this.shieldLevel = shieldLevel;
    this.startShield = startShield;
    this.startMagnet = startMagnet;
    this.startMulti = startMulti;
  }
}

export class RunnerState {}
defineEnum(RunnerState, { RUN: [], JUMP: [], SLIDE: [], CRASH: [] });

export class Obstacle {
  constructor(id, kind, lane, x, z, variant) {
    this.id = id; this.kind = kind; this.lane = lane; this.x = x; this.z = z; this.variant = variant;
    this.vz = 0;
    this.oncoming = false;
    this.active = false;
    this.glass = null;
    this.hp = 0;
    this.maxHp = 0;
    this.group = -1;
    this.moving = false;
    this.movePhase = 0;
    /** 0 intact, 1 breaking, 2 broken, 3 knocked aside by a shield. */
    this.state = 0;
    this.breakT = 0;
    this.hitFlash = 0;
    this.hitU = 0.5;
    this.hitV = 0.5;
    this.passed = false;
    this.pattern = 0;
    this.tutorialStep = -1;
    this.knockT = 0;
    this.pendingBreak = -1;
    this.crackSeed = Math.imul(id, 7919);
  }
  get isGlass() { return this.kind === ObstacleKind.GLASS; }
  get blocking() { return this.state === 0 || (this.state === 1 && this.breakT < Tuning.PASS_POINT); }
  /** Visible crack stage 0..3 for multi-hit glass. */
  get damageStage() { return this.maxHp <= 1 || this.hp >= this.maxHp ? 0 : clamp(toInt(Math.ceil((1 - this.hp / this.maxHp) * 3)), 1, 3); }
}

export class Coin {
  constructor(x, y, z, phase) {
    this.x = x; this.y = y; this.z = z; this.phase = phase;
    this.taken = false;
    this.magnet = false;
  }
}

export class Pickup {
  constructor(kind, x, y, z) { this.kind = kind; this.x = x; this.y = y; this.z = z; this.taken = false; }
}

export class Ball {
  constructor(x, y, z, target, damage, sx, sy, sz, arc) {
    this.x = x; this.y = y; this.z = z; this.target = target; this.damage = damage;
    this.sx = sx; this.sy = sy; this.sz = sz; this.arc = arc;
    this.alive = true;
    this.age = 0;
    this.hit = false;
    this.trail = new Float32Array(18);
    this.trailN = 0;
  }
}

export class EvType {}
defineEnum(EvType, {
  COIN: [], THROW: [], GLASS_HIT: [], GLASS_BREAK: [], JUMP: [], LAND: [], SLIDE: [], LANE: [], NEAR_MISS: [], PERFECT: [], COMBO: [], COMBO_END: [], SLOWMO: [],
  POWERUP: [], SHIELD_HIT: [], CRASH: [], TIER: [], MILESTONE: [], MYSTERY: [], TUTORIAL_DONE: [], MEGA_SMASH: [], TUTORIAL_OOPS: [], BLOCKED: [],
});

export class Ev {
  constructor(type, { x = 0, y = 0, z = 0, value = 0, text = null, ref = null } = {}) {
    this.type = type; this.x = x; this.y = y; this.z = z; this.value = value; this.text = text; this.ref = ref;
  }
}

export class RunStats {
  constructor() {
    this.distance = 0;
    this.actionScore = 0;
    this.coins = 0;
    this.glass = 0;
    this.reinforced = 0;
    this.jumps = 0;
    this.slides = 0;
    this.nearMiss = 0;
    this.perfect = 0;
    this.bestCombo = 0;
    this.time = 0;
  }
  get score() { return toInt(Math.floor(this.distance)) + this.actionScore; }
}

export class TutReq {}
defineEnum(TutReq, { GLASS: [], LANE: [], JUMP: [], SLIDE: [] });

export class TutorialStep {
  constructor(req, lane, prompt, rows) { this.req = req; this.lane = lane; this.prompt = prompt; this.rows = rows; }
}

class Built {
  constructor(obstacles, coins, pickups, seq) { this.obstacles = obstacles; this.coins = coins; this.pickups = pickups; this.seq = seq; }
}

/** Stable sortedBy copy. */
const sortedBy = (arr, f) => arr.slice().sort((a, b) => f(a) - f(b));

/**
 * Deterministic endless-run simulation (pure JS). Everything that matters for fairness and
 * scoring happens here; the renderer only reads state and consumes [events].
 */
export class RunSim {
  constructor(cfg) {
    this.cfg = cfg;
    this.rng = new KRandom(cfg.seed);
    this.director = new RunDifficultyDirector(cfg.seed * 31 + 7);
    this.obstacles = [];
    this.coins = [];
    this.pickups = [];
    this.balls = [];
    this.events = [];
    this.stats = new RunStats();

    // runner
    this.s = 0;
    this.speed = Tuning.BASE_SPEED;
    this.lane = 1;
    this.x = 0;
    this.xFrom = 0;
    this.laneT = 1;
    this.y = 0;
    this.state = RunnerState.RUN;
    this.jumpT = 0;
    this.slideT = 0;
    this.dropping = false;
    this.jumpBuffer = 0;
    this.throwT = 9;
    this.crashT = 0;
    this.over = false;
    this.crashedInto = null;
    this.invulnT = 0;
    this.lastLaneFrom = 1;
    this.lastLaneTime = -9;
    this.perfectCandidate = null;

    // power-ups (seconds left)
    this.shieldT = 0;
    this.magnetT = 0;
    this.multiT = 0;
    this.slowPowerT = 0;

    // combo / time
    this.combo = 0;
    this.comboT = 0;
    this.comboSlowT = 0;
    this.slowCooldown = 0;
    this.timeScale = 1;
    /** Seconds of active difficulty time (excludes the tutorial). */
    this.clock = 0;
    this.tier = 0;
    this.fireCooldown = 0;
    this.nextMilestone = 500;

    // spawning
    this.nextPatternZ = 30;
    this.nextBossZ = 1000;
    this.patternSeq = 0;
    this.groupSeq = 0;
    this.idSeq = 0;
    this.lastPatternName = '';
    this.lastGap = 0;

    // tutorial
    this.tutorialActive = cfg.tutorial;
    this.tutorialSteps = [
      new TutorialStep(TutReq.GLASS, 1, 'TAP THE GLASS TO SMASH IT', [0]),
      new TutorialStep(TutReq.LANE, 0, 'SWIPE LEFT TO GRAB THE COINS', [2]),
      new TutorialStep(TutReq.JUMP, 0, 'SWIPE UP TO JUMP', [3]),
      new TutorialStep(TutReq.SLIDE, 0, 'SWIPE DOWN TO SLIDE', [4]),
      new TutorialStep(TutReq.LANE, 2, 'SWIPE RIGHT TO DODGE', [5]),
      new TutorialStep(TutReq.JUMP, 0, 'JUMP THE GAP', [6]),
      new TutorialStep(TutReq.GLASS, 0, 'SMASH 3 IN A ROW FOR A COMBO!', [7, 8, 9]),
    ];
    this.tutorialStep = -1;
    this.tutorialFreeze = 0;
    this.tutorialPromptVisible = false;

    this.damage = Effects.ballDamage(cfg.ballPower);
    this.comboWindow = Effects.comboWindow(cfg.comboLevel);
    this.pickupR = Effects.pickupRadius(cfg.magnetLevel);

    // init
    if (cfg.startShield) this.shieldT = Effects.shieldDuration(cfg.shieldLevel);
    if (cfg.startMagnet) this.magnetT = Effects.magnetDuration(cfg.magnetLevel);
    if (cfg.startMulti) this.multiT = PowerUp.MULTIBALL.baseDuration;
    if (this.tutorialActive) {
      this.spawnPattern(PatternLibrary.tutorial, 0, Tuning.BASE_SPEED, true);
      this.nextPatternZ = FLOAT_MAX;
    }
    this.spawnAhead();
  }

  get runnerHeight() { return this.state === RunnerState.SLIDE ? Tuning.SLIDE_H : Tuning.RUNNER_H; }
  get airborne() { return this.y > 0.01; }
  get bodyFreeIn() {
    switch (this.state) {
      case RunnerState.JUMP: return Tuning.JUMP_T - this.jumpT;
      case RunnerState.SLIDE: return Tuning.SLIDE_T - this.slideT;
      default: return 0;
    }
  }

  // ------------------------------------------------------------------ input
  swipe(g) {
    if (this.over) return;
    switch (g) {
      case GestureType.SWIPE_LEFT: this.changeLane(-1); break;
      case GestureType.SWIPE_RIGHT: this.changeLane(1); break;
      case GestureType.SWIPE_UP: this.jump(); break;
      case GestureType.SWIPE_DOWN: this.slide(); break;
      default: break;
    }
  }

  changeLane(d) {
    const nl = this.lane + d;
    if (nl < 0 || nl > 2) { this.events.push(new Ev(EvType.BLOCKED, { value: d })); return; }
    this.lastLaneFrom = this.lane;
    this.lastLaneTime = this.stats.time;
    this.lane = nl;
    this.xFrom = this.x;
    this.laneT = 0;
    this.events.push(new Ev(EvType.LANE, { value: d }));
  }

  jump() {
    if (this.state === RunnerState.JUMP) { this.jumpBuffer = 0.15; return; }
    this.state = RunnerState.JUMP;
    this.jumpT = 0;
    this.dropping = false;
    this.stats.jumps++;
    this.perfectCandidate = this.findPerfectCandidate(true);
    this.events.push(new Ev(EvType.JUMP, { x: this.x, y: 0, z: this.s }));
  }

  slide() {
    if (this.state === RunnerState.JUMP) this.dropping = true;
    const wasSliding = this.state === RunnerState.SLIDE;
    this.state = RunnerState.SLIDE;
    this.slideT = 0;
    if (!wasSliding) this.stats.slides++;
    this.perfectCandidate = this.findPerfectCandidate(false);
    this.events.push(new Ev(EvType.SLIDE, { x: this.x, y: 0, z: this.s }));
  }

  /** Nearest hazard in the runner's lane that a well-timed jump/slide started now would clear "perfectly". */
  findPerfectCandidate(jump) {
    const s = this.s;
    const o = this.obstacles.find((it) => it.lane === this.lane && it.blocking && !it.passed && it.z > s && it.z - s < this.speed * 1.2 &&
      it.kind.response === (jump ? Response.JUMP : Response.SLIDE)) ?? null;
    if (o == null) return null;
    const h = this.hazardOf(o, s, this.speed);
    if (h == null) return null;
    if (jump) {
      const ph = Tuning.jumpClearPhase(h.clearH);
      if (ph == null) return null;
      const lo = h.tExit - ph.second * Tuning.JUMP_T;
      const hi = h.tEnter - ph.first * Tuning.JUMP_T;
      // perfect = taking off in the later half of the valid window (committed, not panicked early)
      return 0 >= lo + (hi - lo) * 0.45 && 0 <= hi ? o : null;
    } else {
      return h.tEnter >= 0 && h.tEnter <= 0.32 ? o : null;
    }
  }

  /** Throws a ball at [target]. Runner keeps running. Returns false if rate/caps/target forbid it. */
  shoot(target) {
    if (this.over || this.fireCooldown > 0 || target.state !== 0 || !target.isGlass) return false;
    const dz = target.z - this.s;
    if (dz < 1.5 || dz > Tuning.TARGET_RANGE) return false;
    if (this.balls.filter((it) => it.alive).length >= Tuning.MAX_BALLS) return false;
    this.fireCooldown = Tuning.FIRE_INTERVAL;
    this.throwT = 0;
    this.launch(target, 0);
    if (this.multiT > 0) {
      const others = sortedBy(this.obstacles.filter((it) => it !== target && it.isGlass && it.state === 0 &&
        it.z - this.s >= 1.5 && it.z - this.s <= Tuning.TARGET_RANGE), (it) => it.z).slice(0, 2);
      if (others.length === 0) { this.launch(target, -0.5, { dmgMul: 0.5 }); this.launch(target, 0.5, { dmgMul: 0.5 }); }
      else others.forEach((o, i) => this.launch(o, i === 0 ? -0.5 : 0.5, { dmgMul: o.glass === GlassType.ARMOURED ? 0.5 : 1 }));
    }
    this.events.push(new Ev(EvType.THROW, { x: this.x, y: 1.3, z: this.s, ref: target }));
    return true;
  }

  launch(target, side, { dmgMul = 1 } = {}) {
    const hx = this.x + 0.35 + side * 0.3;
    const hy = this.y + 1.35;
    const hz = this.s + 0.4;
    this.balls.push(new Ball(hx, hy, hz, target, this.damage * dmgMul, hx, hy, hz, 0.5 + (target.z - this.s) * 0.012));
  }

  pendingDamage(o) { return sumOf(this.balls.filter((it) => it.alive && !it.hit && it.target === o), (it) => it.damage); }

  canFire() { return this.fireCooldown <= 0 && this.balls.filter((it) => it.alive).length < Tuning.MAX_BALLS; }

  // ------------------------------------------------------------------ update
  update(realDt) {
    this.events.length = 0;
    // time scale (combo slow motion, slow-mo power-up, tutorial gate)
    if (this.comboSlowT > 0) this.comboSlowT = Math.max(0, this.comboSlowT - realDt);
    if (this.slowPowerT > 0) this.slowPowerT = Math.max(0, this.slowPowerT - realDt);
    if (this.slowCooldown > 0) this.slowCooldown -= realDt;
    let sc = 1;
    if (this.comboSlowT > 0) {
      const e = Tuning.SLOWMO_LEN - this.comboSlowT;
      const k = Math.min(this.smooth(e / 0.1), this.smooth(this.comboSlowT / 0.4));
      sc = 1 + (Tuning.SLOWMO_SCALE - 1) * k;
    }
    if (this.slowPowerT > 0) sc *= 1 + (0.6 - 1) * Math.min(1, this.slowPowerT / 0.4);
    this.updateTutorialGate(realDt);
    if (this.tutorialFreeze > 0) sc *= 1 - 0.93 * this.tutorialFreeze;
    this.timeScale = sc;
    const dt = realDt * sc;
    if (this.over) { this.updateCrash(dt); return; }

    this.stats.time += dt;
    if (!this.tutorialActive) this.clock += dt;
    const nt = Difficulty.tier(this.clock);
    if (nt > this.tier) { this.tier = nt; this.events.push(new Ev(EvType.TIER, { value: this.tier, text: Difficulty.tierNames[this.tier] })); }
    this.speed = this.tutorialActive ? Tuning.BASE_SPEED : Tuning.BASE_SPEED * Difficulty.speedMul(this.clock);
    this.s += this.speed * dt;
    this.stats.distance = this.s;
    if (this.s >= this.nextMilestone) {
      this.stats.actionScore += 100;
      this.events.push(new Ev(EvType.MILESTONE, { value: this.nextMilestone }));
      this.nextMilestone += 500;
    }

    this.updateRunner(dt);
    // timers
    this.fireCooldown -= dt;
    this.throwT += dt;
    if (this.invulnT > 0) this.invulnT -= dt;
    if (this.shieldT > 0) this.shieldT = Math.max(0, this.shieldT - dt);
    if (this.magnetT > 0) this.magnetT = Math.max(0, this.magnetT - dt);
    if (this.multiT > 0) this.multiT = Math.max(0, this.multiT - dt);
    if (this.combo > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) { this.events.push(new Ev(EvType.COMBO_END, { value: this.combo })); this.combo = 0; }
    }

    this.updateObstacles(dt);
    this.updateBalls(dt);
    this.collide();
    this.collectCoins(dt);
    this.collectPickups();
    this.passChecks();
    this.spawnAhead();
    this.cleanup();
  }

  smooth(v) { const k = clamp(v, 0, 1); return k * k * (3 - 2 * k); }

  updateRunner(dt) {
    if (this.laneT < 1) {
      this.laneT = Math.min(1, this.laneT + dt / Tuning.LANE_T);
      const k = 1 - (1 - this.laneT) * (1 - this.laneT);
      this.x = this.xFrom + (Tuning.laneX(this.lane) - this.xFrom) * k;
    } else this.x = Tuning.laneX(this.lane);
    switch (this.state) {
      case RunnerState.JUMP: {
        this.jumpT += dt;
        const u = clamp(this.jumpT / Tuning.JUMP_T, 0, 1);
        this.y = 4 * Tuning.JUMP_H * u * (1 - u);
        if (this.jumpT >= Tuning.JUMP_T) {
          this.y = 0;
          this.state = RunnerState.RUN;
          this.events.push(new Ev(EvType.LAND, { x: this.x, y: 0, z: this.s }));
          if (this.jumpBuffer > 0) { this.jumpBuffer = 0; this.jump(); }
        }
        break;
      }
      case RunnerState.SLIDE:
        if (this.dropping) {
          this.y = Math.max(0, this.y - 22 * dt);
          if (this.y <= 0) this.dropping = false;
        } else {
          this.slideT += dt;
          if (this.slideT >= Tuning.SLIDE_T) this.state = RunnerState.RUN;
        }
        break;
      default: break;
    }
    if (this.jumpBuffer > 0) this.jumpBuffer -= dt;
  }

  updateCrash(dt) {
    this.crashT += dt;
    this.speed = Math.max(0, this.speed - 60 * dt);
    this.s += this.speed * dt;
    this.updateBalls(dt);
    for (const o of this.obstacles) if (o.state === 1) o.breakT += dt;
  }

  movingLaneX(o) {
    // lane sequence 0→1→2→1→… with dwell; one cycle = 4 legs of 1.15 s
    const leg = 1.15;
    const t = o.movePhase;
    const cyc = toInt(t / leg);
    const f = (t - cyc * leg) / leg;
    const seq = [0, 1, 2, 1];
    const a = seq[cyc % 4];
    const b = seq[(cyc + 1) % 4];
    const m = this.smooth(clamp((f - 0.45) / 0.55, 0, 1));
    return Tuning.laneX(a) + (Tuning.laneX(b) - Tuning.laneX(a)) * m;
  }

  updateObstacles(dt) {
    for (const o of this.obstacles) {
      if (o.oncoming) {
        if (!o.active && o.z - this.s <= Tuning.ONCOMING_ACTIVATE) o.active = true;
        if (o.active) o.z += o.vz * dt;
      }
      if (o.moving && o.state === 0) {
        o.movePhase += dt;
        o.x = this.movingLaneX(o);
        o.lane = clamp(toInt((o.x / Tuning.LANE_W) + 1.5), 0, 2);
      }
      if (o.state === 1) {
        o.breakT += dt;
        if (o.breakT > 0.6) o.state = 2;
      }
      if (o.state === 3) o.knockT += dt;
      if (o.hitFlash > 0) o.hitFlash -= dt;
      if (o.pendingBreak >= 0 && o.state === 0) {
        o.pendingBreak -= dt;
        if (o.pendingBreak <= 0) { o.pendingBreak = -1; this.breakGlass(o, true); }
      }
    }
  }

  updateBalls(dt) {
    for (const b of this.balls) {
      if (!b.alive) continue;
      b.age += dt;
      // record trail
      if (b.trailN < 6) b.trailN++;
      for (let i = b.trailN - 1; i >= 1; i--) { b.trail[i * 3] = b.trail[(i - 1) * 3]; b.trail[i * 3 + 1] = b.trail[(i - 1) * 3 + 1]; b.trail[i * 3 + 2] = b.trail[(i - 1) * 3 + 2]; }
      b.trail[0] = b.x; b.trail[1] = b.y; b.trail[2] = b.z;
      const t = b.target;
      b.z += (this.speed + Tuning.BALL_REL_SPEED) * dt;
      const tz = t.z;
      const p = clamp((b.z - b.sz) / Math.max(0.5, tz - b.sz), 0, 1.2);
      const tx = t.x + this.hitOffsetX(b);
      const ty = 1.45;
      b.x = b.sx + (tx - b.sx) * p;
      b.y = b.sy + (ty - b.sy) * p + b.arc * Math.sin(Math.PI * atMost(p, 1));
      if (!b.hit && b.z >= tz) {
        b.hit = true;
        if (t.state === 0) {
          this.hitGlass(t, b);
          b.alive = false;
        }
      }
      if (b.age > 3 || b.z > this.s + Tuning.VIEW_DIST) b.alive = false;
    }
    removeIf(this.balls, (it) => !it.alive && it.age > 0.05);
  }

  /** Kotlin: private fun Ball.hitOffsetX() */
  hitOffsetX(b) { return ((b.target.id * 37 + toInt(b.sx * 10)) % 5 - 2) * 0.12; }

  hitGlass(o, b) {
    o.hp -= b.damage;
    o.hitFlash = 0.18;
    o.hitU = 0.5 + (b.x - o.x) / (o.kind.hx * 2);
    o.hitV = 1 - (b.y / o.kind.y1);
    if (o.hp <= 0.001) this.breakGlass(o, false);
    else this.events.push(new Ev(EvType.GLASS_HIT, { x: o.x, y: b.y, z: o.z, value: o.damageStage, ref: o }));
  }

  breakGlass(o, chained) {
    if (o.state !== 0) return;
    o.state = 1;
    o.breakT = 0;
    o.hp = 0;
    const g = o.glass ?? GlassType.STANDARD;
    const stats = this.stats;
    stats.glass++;
    if (g === GlassType.REINFORCED || g === GlassType.ARMOURED) stats.reinforced++;
    this.combo++;
    this.comboT = this.comboWindow;
    stats.bestCombo = Math.max(stats.bestCombo, this.combo);
    const combo = this.combo;
    const mult = 1 + Math.min(combo, 20) * 0.1;
    const pts = toInt(g.score * mult);
    stats.actionScore += pts;
    this.events.push(new Ev(EvType.GLASS_BREAK, { x: o.x, y: 1.5, z: o.z, value: pts, ref: o }));
    if (g.coins > 0) { stats.coins += g.coins; this.events.push(new Ev(EvType.COIN, { x: o.x, y: 1.5, z: o.z, value: g.coins })); }
    if (g === GlassType.MYSTERY) this.mysteryReward(o);
    let bonus;
    switch (combo) { case 3: bonus = 100; break; case 5: bonus = 250; break; case 8: bonus = 500; break; case 12: bonus = 800; break; case 20: bonus = 1500; break; default: bonus = 0; }
    if (bonus > 0) stats.actionScore += bonus;
    if (combo >= 2) this.events.push(new Ev(EvType.COMBO, { value: combo, text: bonus > 0 ? `+${bonus}` : null }));
    const milestone = combo === 3 || combo === 5 || combo === 8 || (combo > 8 && combo % 5 === 3);
    if (milestone && this.slowCooldown <= 0) {
      this.comboSlowT = Tuning.SLOWMO_LEN;
      this.slowCooldown = Tuning.SLOWMO_COOLDOWN;
      this.events.push(new Ev(EvType.SLOWMO, { value: combo }));
    }
    // linked walls break as a chain
    if (o.group >= 0 && !chained) {
      let k = 1;
      for (const other of sortedBy(this.obstacles, (it) => Math.abs(it.x - o.x))) {
        if (other !== o && other.group === o.group && other.state === 0) { other.pendingBreak = 0.08 * k; k++; }
      }
    }
  }

  mysteryReward(o) {
    const r = this.rng.nextFloat();
    const stats = this.stats;
    let text;
    if (r < 0.3) { stats.coins += 30; this.events.push(new Ev(EvType.COIN, { x: o.x, y: 1.5, z: o.z, value: 30 })); text = '+30 COINS'; }
    else if (r < 0.5) { stats.coins += 75; this.events.push(new Ev(EvType.COIN, { x: o.x, y: 1.5, z: o.z, value: 75 })); text = '+75 COINS'; }
    else if (r < 0.6) { stats.coins += 150; this.events.push(new Ev(EvType.COIN, { x: o.x, y: 1.5, z: o.z, value: 150 })); text = 'JACKPOT +150'; }
    else if (r < 0.73) { this.activate(PowerUp.MAGNET); text = 'COIN MAGNET'; }
    else if (r < 0.86) { this.activate(PowerUp.SHIELD); text = 'SHIELD'; }
    else { this.activate(PowerUp.MULTIBALL); text = 'MULTI-BALL'; }
    this.events.push(new Ev(EvType.MYSTERY, { x: o.x, y: 2, z: o.z, text }));
  }

  collide() {
    if (this.invulnT > 0) return;
    const h = this.runnerHeight;
    const s = this.s, x = this.x, y = this.y;
    for (const o of this.obstacles) {
      if (!o.blocking) continue;
      const z0 = o.z + Tuning.FORGIVE_Z;
      const z1 = o.z + o.kind.len - Tuning.FORGIVE_Z;
      if (z1 < s - Tuning.RUNNER_HZ || z0 > s + Tuning.RUNNER_HZ) continue;
      if (Math.abs(o.x - x) >= o.kind.hx + Tuning.RUNNER_HX - 0.05) continue;
      let hit;
      if (o.kind.ground) hit = y < Tuning.GROUND_CLEAR;
      else {
        const oy0 = o.kind.y0 > 0 ? o.kind.y0 + Tuning.FORGIVE_Y : 0;
        const oy1 = o.kind.y1 - Tuning.FORGIVE_Y;
        hit = y < oy1 && y + h > oy0;
      }
      if (!hit) continue;
      if (this.shieldT > 0 || this.tutorialActive) {
        if (this.tutorialActive && this.shieldT <= 0) this.events.push(new Ev(EvType.TUTORIAL_OOPS, { text: o.kind.tip }));
        else { this.shieldT = 0; this.events.push(new Ev(EvType.SHIELD_HIT, { x: o.x, y: 1, z: o.z })); }
        this.invulnT = 0.9;
        if (o.isGlass) this.breakGlass(o, false); else if (!o.kind.ground) { o.state = 3; o.knockT = 0; }
        return;
      }
      this.over = true;
      this.state = RunnerState.CRASH;
      this.crashedInto = o;
      this.crashT = 0;
      this.events.push(new Ev(EvType.CRASH, { x: o.x, y: 1, z: o.z, text: o.kind.tip, ref: o }));
      return;
    }
  }

  collectCoins(dt) {
    const magnetR = this.magnetT > 0 ? 9 + this.cfg.magnetLevel * 1.2 : 0;
    const s = this.s, x = this.x, y = this.y;
    for (const c of this.coins) {
      if (c.taken) continue;
      const dz = c.z - s;
      if (dz < -2 || dz > 40) continue;
      if (magnetR > 0 && dz < magnetR + 6) c.magnet = true;
      if (c.magnet) {
        const k = Math.min(1, dt * 14);
        c.x += (x - c.x) * k;
        c.y += (y + 1 - c.y) * k;
        c.z += (s + 0.3 - c.z) * k;
      }
      const dx = c.x - x;
      const dy = c.y - (y + this.runnerHeight * 0.5);
      if (Math.abs(c.z - s) < 0.9 && Math.abs(dx) < this.pickupR && Math.abs(dy) < 1.3) {
        c.taken = true;
        this.stats.coins++;
        this.events.push(new Ev(EvType.COIN, { x: c.x, y: c.y, z: c.z, value: 1 }));
      }
    }
  }

  collectPickups() {
    for (const p of this.pickups) {
      if (p.taken) continue;
      if (Math.abs(p.z - this.s) < 1.0 && Math.abs(p.x - this.x) < 1.1 && Math.abs(p.y - (this.y + 0.9)) < 1.5) {
        p.taken = true;
        this.activate(p.kind);
      }
    }
  }

  activate(k) {
    switch (k) {
      case PowerUp.MAGNET: this.magnetT = Effects.magnetDuration(this.cfg.magnetLevel); break;
      case PowerUp.SHIELD: this.shieldT = Effects.shieldDuration(this.cfg.shieldLevel); break;
      case PowerUp.MULTIBALL: this.multiT = PowerUp.MULTIBALL.baseDuration; break;
      case PowerUp.SLOWMO: this.slowPowerT = PowerUp.SLOWMO.baseDuration; break;
      case PowerUp.MEGA_SMASH: {
        let k2 = 0;
        const list = sortedBy(this.obstacles.filter((it) => it.isGlass && it.state === 0 && it.z - this.s >= 0 && it.z - this.s <= 72), (it) => it.z);
        for (const o of list) {
          if (o.glass === GlassType.ARMOURED) { o.hp = Math.max(0.5, o.hp - 2); o.hitFlash = 0.2; } else { o.pendingBreak = 0.05 + 0.07 * k2; k2++; }
        }
        this.events.push(new Ev(EvType.MEGA_SMASH));
        break;
      }
    }
    this.events.push(new Ev(EvType.POWERUP, { x: this.x, y: 1, z: this.s, text: k.label, ref: k }));
  }

  passChecks() {
    const stats = this.stats;
    for (const o of this.obstacles) {
      if (o.passed) continue;
      if (o.z + o.kind.len < this.s - Tuning.RUNNER_HZ) {
        o.passed = true;
        if (o.state === 0 || (o.state === 1 && o.breakT < Tuning.PASS_POINT)) {
          // perfect jump / slide
          if (this.perfectCandidate === o && o.lane === this.lane) {
            this.perfectCandidate = null;
            stats.perfect++;
            stats.actionScore += 40;
            this.events.push(new Ev(EvType.PERFECT, { x: o.x, y: 1, z: o.z, value: 40, text: o.kind.response === Response.SLIDE ? 'PERFECT SLIDE' : 'PERFECT JUMP' }));
          }
          // near miss: dodged out of this obstacle's lane at the last moment
          if (o.kind.response !== Response.SHOOT && o.lane === this.lastLaneFrom && o.lane !== this.lane && stats.time - this.lastLaneTime < 0.55 && !o.kind.ground) {
            stats.nearMiss++;
            stats.actionScore += 30;
            this.events.push(new Ev(EvType.NEAR_MISS, { x: o.x, y: 1, z: o.z, value: 30 }));
          }
        }
      }
    }
    if (this.tutorialActive) {
      const last = this.obstacles.filter((it) => it.tutorialStep >= 0);
      if (last.length > 0 && last.every((it) => it.passed)) this.finishTutorial();
    }
  }

  finishTutorial() {
    this.tutorialActive = false;
    this.tutorialStep = -1;
    this.tutorialFreeze = 0;
    this.nextPatternZ = this.s + this.speed * 2.5;
    this.events.push(new Ev(EvType.TUTORIAL_DONE));
  }

  cleanup() {
    const s = this.s;
    removeIf(this.obstacles, (it) => (it.z + it.kind.len < s - 12 && it.tutorialStep < 0) || it.z + it.kind.len < s - 60);
    removeIf(this.coins, (it) => it.taken || it.z < s - 6);
    removeIf(this.pickups, (it) => it.taken || it.z < s - 6);
  }

  // ------------------------------------------------------------------ tutorial gate
  updateTutorialGate(realDt) {
    if (!this.tutorialActive) { this.tutorialFreeze = Math.max(0, this.tutorialFreeze - realDt * 6); return; }
    let stepIdx = -1;
    for (let i = 0; i < this.tutorialSteps.length; i++) {
      const obs = this.obstacles.filter((it) => it.tutorialStep === i);
      if (obs.length === 0) continue;
      if (obs.some((it) => !it.passed)) { stepIdx = i; break; }
    }
    this.tutorialStep = stepIdx;
    if (stepIdx < 0) { this.tutorialFreeze = Math.max(0, this.tutorialFreeze - realDt * 6); this.tutorialPromptVisible = false; return; }
    const step = this.tutorialSteps[stepIdx];
    const obs = this.obstacles.filter((it) => it.tutorialStep === stepIdx && !it.passed);
    const relevant = step.req === TutReq.GLASS
      ? (minBy(obs.filter((it) => it.lane === this.lane && it.isGlass), (it) => it.z) ?? minBy(obs, (it) => it.z))
      : minBy(obs, (it) => it.z);
    const s = this.s;
    const h = this.hazardOf(relevant, s, Tuning.BASE_SPEED, { ignoreState: true });
    const ttr = h?.tEnter ?? ((relevant.z - s) / Tuning.BASE_SPEED);
    this.tutorialPromptVisible = ttr < 2.6;
    let satisfied;
    switch (step.req) {
      case TutReq.GLASS: satisfied = relevant.state !== 0 || this.pendingDamage(relevant) >= relevant.hp - 0.001; break;
      case TutReq.LANE: satisfied = this.lane === step.lane && this.laneT > 0.6; break;
      case TutReq.JUMP: satisfied = this.state === RunnerState.JUMP; break;
      case TutReq.SLIDE: satisfied = this.state === RunnerState.SLIDE; break;
    }
    let gate;
    switch (step.req) {
      case TutReq.GLASS: gate = ttr < 1.25; break;
      case TutReq.LANE: gate = ttr < 0.6; break;
      case TutReq.JUMP: {
        gate = false;
        if (h != null) {
          const ph = Tuning.jumpClearPhase(h.clearH);
          if (ph != null) {
            const lo = h.tExit - ph.second * Tuning.JUMP_T;
            const hi = h.tEnter - ph.first * Tuning.JUMP_T;
            gate = (lo + hi) / 2 <= 0;
          }
        }
        break;
      }
      case TutReq.SLIDE: gate = h != null && (h.tExit - Tuning.SLIDE_T + h.tEnter - 0.05) / 2 <= 0; break;
    }
    const target = gate && !satisfied ? 1 : 0;
    this.tutorialFreeze += (target - this.tutorialFreeze) * Math.min(1, realDt * (target > this.tutorialFreeze ? 9 : 7));
  }

  // ------------------------------------------------------------------ spawning
  spawnAhead() {
    if (this.tutorialActive) return;
    while (this.nextPatternZ < this.s + Tuning.SPAWN_AHEAD) {
      const v = Tuning.BASE_SPEED * Difficulty.speedMul(this.clock + (this.nextPatternZ - this.s) / Math.max(1, this.speed));
      const gap = Difficulty.spawnGap(this.clock);
      let pat = this.director.next(this.tier);
      if (this.nextPatternZ >= this.nextBossZ) { pat = PatternLibrary.boss; this.nextBossZ += 1000; }
      let start = this.nextPatternZ;
      // fairness gate: verify the new pattern together with the previous one; push it back or fall back if needed
      let ok = false;
      for (let attempt = 0; attempt < 4; attempt++) {
        const trial = this.buildEntities(pat, start, v);
        if (this.checkJunction(trial, v)) { this.commit(trial); ok = true; break; }
        if (attempt === 2) pat = PatternLibrary.recovery[this.rng.nextInt(PatternLibrary.recovery.length)];
        start += v * 0.3;
      }
      if (!ok) { const trial = this.buildEntities(PatternLibrary.recovery[0], start, v); this.commit(trial); }
      this.lastPatternName = pat.name;
      this.lastGap = gap;
      this.nextPatternZ = start + (pat.duration + gap) * v;
    }
  }

  commit(b) { this.obstacles.push(...b.obstacles); this.coins.push(...b.coins); this.pickups.push(...b.pickups); this.patternSeq = b.seq; }

  checkJunction(b, v) {
    const prev = this.obstacles.filter((it) => it.pattern === this.patternSeq && it.blocking);
    const all = prev.concat(b.obstacles);
    if (all.length === 0) return true;
    const ref = Math.min(...all.map((it) => it.z)) - v * 1.6;
    const hz = [];
    for (const it of all) { const h = this.hazardOf(it, Math.max(ref, this.s), v); if (h != null) hz.push(h); }
    return Fairness.validFromAnyLane(hz, { human: true });
  }

  spawnPattern(p, startZ, v, tutorial) {
    const b = this.buildEntities(p, startZ, v);
    if (tutorial) {
      this.tutorialSteps.forEach((step, i) => {
        for (const o of b.obstacles) {
          const rowIdx = p.rows.findIndex((it) => Math.abs(startZ + it.t * v - o.z) < 0.01 || o.oncoming);
          if (step.rows.includes(rowIdx)) o.tutorialStep = i;
        }
      });
    }
    this.commit(b);
  }

  buildEntities(p, startZ, v) {
    const seq = this.patternSeq + 1;
    const obs = [];
    const cs = [];
    const ps = [];
    const reinforced = Difficulty.reinforcedChance(this.tier);
    p.rows.forEach((row, ri) => {
      const z = startZ + row.t * v;
      let wallGroup = -1;
      for (let l = 0; l <= 2; l++) {
        const ch = row.cells[l];
        const lx = Tuning.laneX(l);
        let kind;
        switch (ch) {
          case 'b': kind = ObstacleKind.BARRIER; break;
          case 'k': kind = ObstacleKind.BARRICADE; break;
          case 'd': kind = ObstacleKind.DAMAGED; break;
          case 'g': kind = ObstacleKind.GAP; break;
          case 'v': kind = ObstacleKind.VEHICLE; break;
          case 'V': kind = ObstacleKind.ONCOMING; break;
          case 'o': kind = ObstacleKind.OVERHEAD; break;
          case 'T': kind = ObstacleKind.BLOCKER; break;
          case 'S': case 'R': case 'C': case 'N': case 'A': case 'M': case 'W': case 'm': case 'B': kind = ObstacleKind.GLASS; break;
          default: kind = null;
        }
        if (ch === 'p') {
          const kinds = PowerUp.values();
          const w = [3, 2, 3, 2, 1];
          let r = this.rng.nextFloat() * w.reduce((a, b) => a + b, 0);
          let k = kinds[0];
          for (let i = 0; i < kinds.length; i++) { r -= w[i]; if (r <= 0) { k = kinds[i]; break; } }
          ps.push(new Pickup(k, lx, 1.1, z));
        }
        if (kind == null) continue;
        const o = new Obstacle(++this.idSeq, kind, l, lx, z, this.rng.nextInt(1000));
        o.pattern = seq;
        if (kind === ObstacleKind.ONCOMING) {
          // place so that it meets the runner at the row time: parked until within activation range, then drives
          o.oncoming = true;
          o.vz = -8;
          const act = Tuning.ONCOMING_ACTIVATE;
          const meet = z;
          o.z = meet + (-o.vz) * act / (v - o.vz);
        }
        if (kind === ObstacleKind.GLASS) {
          switch (ch) {
            case 'R': o.glass = GlassType.REINFORCED; break;
            case 'C': o.glass = GlassType.CRYSTAL; break;
            case 'N': o.glass = GlassType.NEON; break;
            case 'A': o.glass = GlassType.ARMOURED; break;
            case 'M': o.glass = GlassType.MYSTERY; break;
            default: o.glass = this.rng.nextFloat() < reinforced ? GlassType.REINFORCED : GlassType.STANDARD;
          }
          if (ch === 'W' || ch === 'B') {
            if (wallGroup < 0) wallGroup = ++this.groupSeq;
            o.group = wallGroup;
            o.glass = ch === 'B' ? GlassType.BOSS : GlassType.STANDARD;
          }
          if (ch === 'm') { o.moving = true; o.movePhase = this.rng.nextFloat() * 4.6; o.x = this.movingLaneX(o); }
          o.hp = o.glass.hp;
          o.maxHp = o.hp;
        }
        obs.push(o);
      }
      // coins
      for (let l = 0; l <= 2; l++) {
        if (row.coins[l] !== 'c') continue;
        const endT = p.rows[ri + 1]?.t ?? (row.t + 1.1);
        const z0 = startZ + row.t * v - 2;
        const z1 = startZ + endT * v - 3;
        let cz = z0;
        const lx = Tuning.laneX(l);
        while (cz <= z1) {
          let cy = 0.9;
          let skip = false;
          for (const o of obs) {
            if (o.lane !== l) continue;
            const oc = o.z + o.kind.len / 2;
            const half = o.kind.len / 2 + 1.2;
            switch (o.kind.response) {
              case Response.JUMP: {
                const span = v * Tuning.JUMP_T * 0.5;
                const d = (cz - oc) / span;
                if (Math.abs(d) < 1) cy = Math.max(cy, 0.9 + (Tuning.JUMP_H + o.kind.clearHeight * 0.3) * (1 - d * d));
                break;
              }
              case Response.SLIDE: if (Math.abs(cz - oc) < half) cy = 0.45; break;
              default: if (Math.abs(cz - oc) < half + 1) skip = true;
            }
          }
          if (!skip) cs.push(new Coin(lx, cy, cz, cz * 0.37));
          cz += 2.4;
        }
      }
    });
    return new Built(obs, cs, ps, seq);
  }

  // ------------------------------------------------------------------ hazards (shared by bot, validator and tutorial)
  /** Time until the gap between runner centre and [edgeDist] ahead shrinks to [target], accounting for oncoming activation. */
  timeToGap(o, gap0, target, v, edgeOffset, sRef) {
    if (!o.oncoming) return (gap0 - target) / v;
    const vc = -o.vz;
    const frontGap = o.z - sRef; // activation is decided by the car's front
    const activeNow = (o.active && sRef === this.s) || frontGap <= Tuning.ONCOMING_ACTIVATE;
    if (activeNow) return (gap0 - target) / (v + vc);
    const tA = (frontGap - Tuning.ONCOMING_ACTIVATE) / v;
    const gapAtA = gap0 - v * tA;
    return gapAtA <= target ? (gap0 - target) / v : tA + (gapAtA - target) / (v + vc);
  }

  hazardOf(o, sRef, v, { ignoreState = false } = {}) {
    if (!ignoreState && !o.blocking) return null;
    const near = o.z + Tuning.FORGIVE_Z - sRef;
    const far = o.z + o.kind.len - Tuning.FORGIVE_Z - sRef;
    const tEnter = this.timeToGap(o, near, Tuning.RUNNER_HZ, v, 0, sRef);
    const tExit = this.timeToGap(o, far, -Tuning.RUNNER_HZ, v, 0, sRef);
    if (tExit < 0) return null;
    const shots = o.isGlass ? atLeast(toInt(Math.ceil(atLeast(o.hp, 0.01) / 1 - 1e-4)), 1) : 0;
    const tVis = o.isGlass ? (o.z - sRef - Tuning.TARGET_RANGE) / v : 0;
    return new Hazard(o.moving ? -1 : o.lane, o.kind.response, tEnter, tExit, o.kind.clearHeight, { shots, tVisible: tVis, ref: o });
  }

  /** All hazards ahead of the runner, for the planner/bot and the QA overlay. */
  hazardsAhead() {
    const out = [];
    for (const it of this.obstacles) {
      if (it.z - this.s < Tuning.VIEW_DIST) { const h = this.hazardOf(it, this.s, this.speed); if (h != null) out.push(h); }
    }
    return out;
  }

  /** Lane occupancy of the next pattern row ahead (for the debug overlay). */
  laneOccupancy() {
    const ahead = minBy(this.obstacles.filter((it) => it.blocking && it.z > this.s), (it) => it.z);
    if (ahead == null) return '...';
    const row = this.obstacles.filter((it) => it.blocking && Math.abs(it.z - ahead.z) < 1);
    return [0, 1, 2].map((l) => (row.some((it) => it.lane === l || it.moving) ? 'X' : '.')).join('');
  }

  /** Builds the hazards a fresh runner would face for [p] at speed [v] (used by pattern validation tests). */
  hazardsForPattern(p, v, lead) {
    const b = this.buildEntities(p, this.s + lead * v, v);
    const out = [];
    for (const it of b.obstacles) { const h = this.hazardOf(it, this.s, v, { ignoreState: true }); if (h != null) out.push(h); }
    return out;
  }
}

