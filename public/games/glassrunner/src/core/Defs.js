// Port of core/Defs.kt.
import { atLeast, defineEnum, KRandom, shuffled } from '../kt.js';

/**
 * Data-driven definitions: tuning constants, glass and obstacle catalogues, power-ups, upgrades,
 * cosmetics, worlds and missions. Pure JS (no drawing) so the simulation is testable.
 * World units are metres and seconds; +z is forward, +x right, +y up.
 */
export const Tuning = {
  LANE_W: 2.4,
  BASE_SPEED: 13.5,
  MAX_SPEED_MUL: 1.9,

  // runner
  RUNNER_HX: 0.38,
  RUNNER_HZ: 0.3,
  RUNNER_H: 1.75,
  SLIDE_H: 0.8,
  JUMP_T: 0.8,
  JUMP_H: 2.3,
  SLIDE_T: 0.78,
  LANE_T: 0.17,
  /** Collision forgiveness: obstacles are shortened at each end and lowered by this much. */
  FORGIVE_Z: 0.15,
  FORGIVE_Y: 0.08,
  GROUND_CLEAR: 0.12,

  // shooting
  FIRE_INTERVAL: 0.11,
  MAX_BALLS: 8,
  BALL_REL_SPEED: 72,
  TARGET_RANGE: 82,
  /** The blocking collider is removed this long after the final hit (break pass-through point). */
  PASS_POINT: 0.07,

  // spawning / view
  VIEW_DIST: 125,
  SPAWN_AHEAD: 150,
  ONCOMING_ACTIVATE: 58,

  // combo
  COMBO_WINDOW: 1.9,
  SLOWMO_SCALE: 0.32,
  SLOWMO_LEN: 0.95,
  SLOWMO_COOLDOWN: 4.5,

  // fairness (human budgets used by the validator)
  HUMAN_LANE_MARGIN: 0.14,
  HUMAN_TIMING_TOL: 0.1,
  HUMAN_RECOVERY: 0.15,
  HUMAN_TAP_GAP: 0.22,
  HUMAN_SHOOT_REACT: 1.0,

  /**
   * Normalised jump phase interval during which the feet are above [h].
   * Returns a Kotlin Pair as { first, second }, or null.
   */
  jumpClearPhase(h) {
    if (h >= Tuning.JUMP_H) return null;
    const d = Math.sqrt(1 - h / Tuning.JUMP_H);
    return { first: (1 - d) / 2, second: (1 + d) / 2 };
  },

  laneX(lane) { return (lane - 1) * Tuning.LANE_W; },
};

export class Response {}
defineEnum(Response, { JUMP: [], SLIDE: [], LANE: [], SHOOT: [] });

/** Physical obstacle catalogue. Heights are metres above the road; [ground] hazards hurt only while grounded. */
export class ObstacleKind {
  constructor(hx, y0, y1, len, response, label, tip, { ground = false } = {}) {
    this.hx = hx; this.y0 = y0; this.y1 = y1; this.len = len; this.response = response;
    this.ground = ground; this.label = label; this.tip = tip;
  }
  get effLen() { return atLeast(this.len - 2 * Tuning.FORGIVE_Z, 0.2); }
  get clearHeight() { return this.ground ? Tuning.GROUND_CLEAR : this.y1 - Tuning.FORGIVE_Y; }
}
defineEnum(ObstacleKind, {
  BARRIER: [1.05, 0, 0.85, 0.5, Response.JUMP, 'low wall', 'Swipe UP to jump low walls'],
  BARRICADE: [1.05, 0, 1.0, 0.7, Response.JUMP, 'barricade', 'Jump or change lane at barricades'],
  DAMAGED: [1.15, 0, 0, 3.0, Response.JUMP, 'damaged road', 'Jump over damaged road', { ground: true }],
  GAP: [1.2, 0, 0, 3.6, Response.JUMP, 'road gap', 'Swipe UP to jump gaps', { ground: true }],
  VEHICLE: [0.95, 0, 1.1, 3.8, Response.JUMP, 'car', 'Jump cars or change lane'],
  ONCOMING: [0.95, 0, 1.1, 3.8, Response.JUMP, 'oncoming car', 'Watch for oncoming cars: jump or dodge'],
  OVERHEAD: [1.2, 1.05, 3.4, 0.6, Response.SLIDE, 'overhead beam', 'Swipe DOWN to slide under beams'],
  BLOCKER: [1.1, 0, 3.6, 6.0, Response.LANE, 'truck', 'Swipe LEFT or RIGHT around trucks'],
  GLASS: [1.1, 0, 3.0, 0.3, Response.SHOOT, 'glass', 'TAP glass to smash it before you reach it'],
});

/** Glass classes: hit points, score and reward behaviour. */
export class GlassType {
  constructor(hp, score, label, { coins = 0 } = {}) {
    this.hp = hp; this.score = score; this.label = label; this.coins = coins;
  }
}
defineEnum(GlassType, {
  STANDARD: [1, 25, 'Standard'],
  REINFORCED: [3, 60, 'Reinforced'],
  CRYSTAL: [2, 40, 'Crystal', { coins: 10 }],
  NEON: [1, 35, 'Neon'],
  ARMOURED: [5, 120, 'Armoured'],
  MYSTERY: [1, 30, 'Mystery'],
  BOSS: [8, 400, 'Boss', { coins: 40 }],
});

export class PowerUp {
  constructor(label, baseDuration) { this.label = label; this.baseDuration = baseDuration; }
}
defineEnum(PowerUp, {
  MAGNET: ['Coin Magnet', 9],
  SHIELD: ['Shield', 12],
  MULTIBALL: ['Multi-Ball', 8],
  SLOWMO: ['Slow Motion', 3.2],
  MEGA_SMASH: ['Mega Smash', 0],
});

const UPGRADE_COSTS = [250, 600, 1200, 2200, 3800];

export class Upgrade {
  constructor(label, desc, { maxLevel = 5 } = {}) { this.label = label; this.desc = desc; this.maxLevel = maxLevel; }

  cost(level) { return level >= 0 && level < UPGRADE_COSTS.length ? UPGRADE_COSTS[level] : 2147483647; }
}
defineEnum(Upgrade, {
  BALL_POWER: ['Ball Power', 'More damage per throw. Reinforced and armoured glass break faster.'],
  COMBO_TIME: ['Combo Window', 'More time between glass breaks to keep your combo alive.'],
  MAGNET_RANGE: ['Magnet Range', 'Bigger coin pickup radius and longer magnet power-up.'],
  SHIELD_TIME: ['Shield Duration', 'Shield power-up lasts longer before fading.'],
});

export const Effects = {
  ballDamage(level) { return 1 + 0.25 * level; },
  comboWindow(level) { return Tuning.COMBO_WINDOW + 0.3 * level; },
  pickupRadius(level) { return 1.0 + 0.22 * level; },
  magnetDuration(level) { return PowerUp.MAGNET.baseDuration + 1.5 * level; },
  shieldDuration(level) { return PowerUp.SHIELD.baseDuration + 3 * level; },
};

export class CharacterDef {
  constructor(id, name, desc, price, jacket, jacketDark, pants, hair, skin, accent, shoes, hairStyle) {
    this.id = id; this.name = name; this.desc = desc; this.price = price;
    this.jacket = jacket; this.jacketDark = jacketDark; this.pants = pants; this.hair = hair; this.skin = skin;
    this.accent = accent; this.shoes = shoes; this.hairStyle = hairStyle;
  }
}

export class BallDef {
  constructor(id, name, desc, price, light, dark, trail, impact) {
    this.id = id; this.name = name; this.desc = desc; this.price = price;
    this.light = light; this.dark = dark; this.trail = trail; this.impact = impact;
  }
}

export class Scenery {}
defineEnum(Scenery, { CITY: [], TEMPLE: [], FROZEN: [], SPACE: [], BRIDGE: [] });

export class WorldDef {
  constructor(id, name, desc, unlockDistance, scenery, skyTop, skyMid, skyLow, fog, road, roadFar, line, neonA, neonB, glass) {
    this.id = id; this.name = name; this.desc = desc; this.unlockDistance = unlockDistance; this.scenery = scenery;
    this.skyTop = skyTop; this.skyMid = skyMid; this.skyLow = skyLow; this.fog = fog; this.road = road; this.roadFar = roadFar;
    this.line = line; this.neonA = neonA; this.neonB = neonB; this.glass = glass;
  }
}

export const Catalog = {
  characters: [
    new CharacterDef('blaze', 'Blaze', 'Street runner in a red hood. Never stops moving.', 0,
      (0xFF2A2A36 | 0), (0xFF101018 | 0), (0xFF16161E | 0), (0xFF3A2216 | 0), (0xFFE9B08C | 0), (0xFFFF2A3A | 0), (0xFFFF2A3A | 0), 0),
    new CharacterDef('nova', 'Nova', 'Cool-headed glass hunter from the neon district.', 1500,
      (0xFF29C8FF | 0), (0xFF0E6FA8 | 0), (0xFF262640 | 0), (0xFFF4F0FF | 0), (0xFFF2C6A6 | 0), (0xFFFF3DD8 | 0), (0xFF101426 | 0), 1),
    new CharacterDef('rex', 'Rex', 'Construction-yard parkour champion.', 3000,
      (0xFFFFD02A | 0), (0xFFB38600 | 0), (0xFF3A3F52 | 0), (0xFF181818 | 0), (0xFF9A6446 | 0), (0xFFFF4D1F | 0), (0xFFFF4D1F | 0), 2),
    new CharacterDef('vex', 'Vex', 'Cyberpunk rebel with a plasma launcher.', 5000,
      (0xFF8B5CFF | 0), (0xFF4B2AB3 | 0), (0xFF141428 | 0), (0xFF2BE38A | 0), (0xFFE8B898 | 0), (0xFF2BE38A | 0), (0xFF2A2A40 | 0), 3),
    new CharacterDef('kai', 'Kai', 'Armoured legend of the Space Station runs.', 8000,
      (0xFFEFF3FF | 0), (0xFF8C98B8 | 0), (0xFF2A3350 | 0), (0xFF3A2A20 | 0), (0xFFD9A07E | 0), (0xFFFFC531 | 0), (0xFFFFC531 | 0), 4),
  ],
  balls: [
    new BallDef('steel', 'Steel', 'Classic polished steel.', 0, (0xFFF4F7FF | 0), (0xFF59647E | 0), (0xFF9FD8FF | 0), (0xFFFFFFFF | 0)),
    new BallDef('chrome', 'Chrome Blue', 'Mirror chrome with a cyan streak.', 800, (0xFFE8FDFF | 0), (0xFF1E5A9A | 0), (0xFF29E6FF | 0), (0xFF29E6FF | 0)),
    new BallDef('gold', 'Gold Rush', 'Solid gold. Leaves a golden trail.', 1600, (0xFFFFF6C0 | 0), (0xFFB37800 | 0), (0xFFFFC531 | 0), (0xFFFFD45A | 0)),
    new BallDef('plasma', 'Plasma', 'Charged energy core with a violet trail.', 2600, (0xFFFFE8FF | 0), (0xFF7A2AD8 | 0), (0xFFFF3DD8 | 0), (0xFFFF3DD8 | 0)),
    new BallDef('magma', 'Magma', 'Obsidian shell, molten core, fire trail.', 3800, (0xFFFFD0A0 | 0), (0xFF3A1208 | 0), (0xFFFF5A1A | 0), (0xFFFF7A1A | 0)),
    new BallDef('prism', 'Prism', 'Refracts light into a rainbow trail.', 6000, (0xFFFFFFFF | 0), (0xFF5AD0C8 | 0), (0xFF2BE38A | 0), (0xFF2BE38A | 0)),
  ],
  worlds: [
    new WorldDef('neon', 'Neon City', 'Sunset city streets, electric-blue glass and golden lanes.', 0, Scenery.CITY,
      (0xFF1C0B4A | 0), (0xFF7A2A8E | 0), (0xFFFF8A4A | 0), (0xFF8A4A86 | 0), (0xFF34303F | 0), (0xFF6A4E72 | 0),
      (0xFFFFB52A | 0), (0xFFFFA62A | 0), (0xFF29E6FF | 0), (0xFF7FE8FF | 0)),
    new WorldDef('temple', 'Ancient Temple', 'Stone bridges, lanterns and carved walls.', 1000, Scenery.TEMPLE,
      (0xFF140A1E | 0), (0xFF5A2A30 | 0), (0xFFD9783A | 0), (0xFF8A4A3A | 0), (0xFF4A3A30 | 0), (0xFF7A5A48 | 0),
      (0xFFFFC56A | 0), (0xFFFFB347 | 0), (0xFF2BE38A | 0), (0xFF7DFFD8 | 0)),
    new WorldDef('frozen', 'Frozen Zone', 'Ice roads, snowfall and blue crystal glass.', 2000, Scenery.FROZEN,
      (0xFF0A1A3A | 0), (0xFF2A5A9A | 0), (0xFF9AD8FF | 0), (0xFF8AB8E0 | 0), (0xFFB8D4EE | 0), (0xFFD8EEFF | 0),
      (0xFFFFFFFF | 0), (0xFF8AE8FF | 0), (0xFFB98CFF | 0), (0xFFB8F4FF | 0)),
    new WorldDef('space', 'Space Station', 'Metal corridors, planets and sci-fi panels.', 3500, Scenery.SPACE,
      (0xFF02030A | 0), (0xFF0A1030 | 0), (0xFF1A2A5A | 0), (0xFF141E40 | 0), (0xFF2A3045 | 0), (0xFF3A4260 | 0),
      (0xFFFF7A1A | 0), (0xFFFF7A1A | 0), (0xFF29E6FF | 0), (0xFF8AFFD0 | 0)),
    new WorldDef('bridge', 'Cyberpunk Bridge', 'Purple skyline, holograms and a glowing road.', 5000, Scenery.BRIDGE,
      (0xFF0E0420 | 0), (0xFF3A0A5A | 0), (0xFFB0207A | 0), (0xFF5A1A6A | 0), (0xFF1A1030 | 0), (0xFF3A1A50 | 0),
      (0xFFFF3DD8 | 0), (0xFFFF3DD8 | 0), (0xFF29E6FF | 0), (0xFFFF9AF0 | 0)),
  ],

  character(id) { return Catalog.characters.find((c) => c.id === id) ?? Catalog.characters[0]; },
  ball(id) { return Catalog.balls.find((b) => b.id === id) ?? Catalog.balls[0]; },
  world(id) { return Catalog.worlds.find((w) => w.id === id) ?? Catalog.worlds[0]; },
};

// ------------------------------------------------------------------- missions & achievements
export class Stat {
  constructor(label) { this.label = label; }
}
defineEnum(Stat, {
  GLASS: ['glass'], COINS: ['coins'], JUMPS: ['jumps'], SLIDES: ['slides'], COMBO: ['combo'],
  DISTANCE: ['m'], TIME: ['s'], NEAR_MISS: ['near misses'], PERFECT: ['perfect moves'], REINFORCED: ['reinforced glass'], RUNS: ['runs'],
});

/** [perRun] missions need the target within a single run; otherwise progress accumulates. */
export class MissionDef {
  constructor(id, stat, target, reward, perRun, text) {
    this.id = id; this.stat = stat; this.target = target; this.reward = reward; this.perRun = perRun; this.text = text;
  }
}

export const Missions = {
  /** Optional daily pool; three are picked per day with a date seed. Small targets, no pressure. */
  dailyPool: [
    new MissionDef('d_glass30', Stat.GLASS, 30, 150, false, 'Break 30 glass panels'),
    new MissionDef('d_coins250', Stat.COINS, 250, 150, false, 'Collect 250 coins'),
    new MissionDef('d_jumps5', Stat.JUMPS, 5, 80, false, 'Perform 5 jumps'),
    new MissionDef('d_slides8', Stat.SLIDES, 8, 100, false, 'Slide 8 times'),
    new MissionDef('d_combo3', Stat.COMBO, 3, 120, true, 'Achieve a 3x combo'),
    new MissionDef('d_near5', Stat.NEAR_MISS, 5, 120, false, 'Pull off 5 near misses'),
    new MissionDef('d_perfect4', Stat.PERFECT, 4, 120, false, 'Land 4 perfect jumps or slides'),
    new MissionDef('d_dist800', Stat.DISTANCE, 800, 150, true, 'Run 800 m in one run'),
    new MissionDef('d_reinf6', Stat.REINFORCED, 6, 140, false, 'Break 6 reinforced panels'),
    new MissionDef('d_time60', Stat.TIME, 60, 100, true, 'Survive 60 seconds'),
  ],

  /** Run milestones (single run). */
  milestones: [
    new MissionDef('m_time60', Stat.TIME, 60, 200, true, 'Survive 60 seconds'),
    new MissionDef('m_dist1000', Stat.DISTANCE, 1000, 400, true, 'Reach 1,000 m'),
    new MissionDef('m_glass100', Stat.GLASS, 100, 600, true, 'Break 100 glass in one run'),
    new MissionDef('m_dist3000', Stat.DISTANCE, 3000, 1000, true, 'Reach 3,000 m'),
    new MissionDef('m_combo12', Stat.COMBO, 12, 600, true, 'Reach a 12x combo'),
  ],

  /** Lifetime achievements. */
  achievements: [
    new MissionDef('a_first', Stat.GLASS, 1, 100, false, 'First Smash'),
    new MissionDef('a_perfect', Stat.PERFECT, 25, 300, false, 'Perfect Jumper'),
    new MissionDef('a_combo', Stat.COMBO, 8, 400, true, 'Combo Master'),
    new MissionDef('a_coins', Stat.COINS, 5000, 500, false, 'Coin Collector'),
    new MissionDef('a_glass', Stat.GLASS, 1000, 800, false, 'Glass Legend'),
    new MissionDef('a_near', Stat.NEAR_MISS, 100, 500, false, 'Daredevil'),
    new MissionDef('a_marathon', Stat.DISTANCE, 5000, 1000, true, 'Marathon Runner'),
    new MissionDef('a_runs', Stat.RUNS, 50, 400, false, 'Dedicated Runner'),
  ],

  daily(day) {
    const r = new KRandom(day * 7919 + 17);
    return shuffled(Missions.dailyPool, r).slice(0, 3);
  },
};
