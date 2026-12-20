// Port of data/Save.kt: the player's profile and its persistence. The same versioned JSON as the
// Android version is kept in localStorage (instead of a file), with a backup copy and safe defaults.
import { Catalog, Missions, Stat } from '../core/Defs.js';
import { clamp, atLeast, atMost, toInt } from '../kt.js';

/** Result of recording a finished run, for the Game Over / Results screens. */
export class RunRecord {
  constructor(stats, newBestDistance, newBestScore, newBestCombo, prevBestDistance, prevBestScore, missionsCompleted, unlockedWorlds) {
    this.stats = stats;
    this.newBestDistance = newBestDistance;
    this.newBestScore = newBestScore;
    this.newBestCombo = newBestCombo;
    this.prevBestDistance = prevBestDistance;
    this.prevBestScore = prevBestScore;
    this.missionsCompleted = missionsCompleted;
    this.unlockedWorlds = unlockedWorlds;
  }
}

// --- org.json-style lenient readers (optInt / optString / …) over a parsed JSON object.
function optNum(o, k, def) {
  const v = o[k];
  if (typeof v === 'number' && Number.isFinite(v)) return Math.trunc(v);
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Math.trunc(Number(v));
  return def;
}
const optInt = (o, k, def = 0) => toInt(optNum(o, k, def));
const optLong = (o, k, def = 0) => optNum(o, k, def);
function optString(o, k, def = '') { const v = o[k]; return v === undefined || v === null ? def : String(v); }
function optBoolean(o, k, def = false) {
  const v = o[k];
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') { const s = v.toLowerCase(); if (s === 'true') return true; if (s === 'false') return false; }
  return def;
}
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const optJSONObject = (o, k) => (isObj(o[k]) ? o[k] : null);
const optJSONArray = (o, k) => (Array.isArray(o[k]) ? o[k] : null);

/** Everything persisted locally: versioned JSON, safe writes, backup copy, safe defaults. */
export class Profile {
  constructor() {
    this.version = Profile.SCHEMA;
    this._coins = 200;
    this.bestDistance = 0;
    this.bestScore = 0;
    this.bestCombo = 0;
    this.bestGlass = 0;
    this.totalGlass = 0;
    this.totalCoins = 0;
    this.totalRuns = 0;
    this.totalJumps = 0;
    this.totalSlides = 0;
    this.totalDistance = 0;
    this.totalNearMiss = 0;
    this.totalPerfect = 0;
    this.totalReinforced = 0;
    this.upgrades = new Map();
    this.ownedCharacters = new Set(['blaze']);
    this.character = 'blaze';
    this.ownedBalls = new Set(['steel']);
    this.ball = 'steel';
    this.world = 'neon';
    /** Consumable boosts bought in the shop and armed for the next run. */
    this.boosts = new Map();
    this.dailyDay = -1;
    this.dailyProgress = new Map();
    this.dailyClaimed = new Set();
    this.claimed = new Set();
    this.giftDay = -1;
    this.music = true;
    this.sfx = true;
    this.haptics = true;
    this.reducedFx = false;
    this.reducedCamera = false;
    this.debug = false;
    this.tutorialDone = false;
    this.bestTime = 0;
  }

  get coins() { return this._coins; }
  set coins(v) { this._coins = clamp(toInt(v), 0, Profile.MAX_COINS); }

  level(u) { return clamp(this.upgrades.get(u.name) ?? 0, 0, u.maxLevel); }
  worldUnlocked(id) { return this.bestDistance >= Catalog.world(id).unlockDistance; }
  playerLevel() { return 1 + atMost(toInt(Math.trunc(this.totalDistance / 2500)), 98); }
  levelProgress() { return (this.totalDistance % 2500) / 2500; }

  /** Rolls the optional daily missions over when the date changes. */
  ensureDaily(day) {
    if (this.dailyDay !== day) { this.dailyDay = day; this.dailyProgress.clear(); this.dailyClaimed.clear(); }
  }

  statValue(stat, s) {
    if (s != null) {
      switch (stat) {
        case Stat.GLASS: return s.glass;
        case Stat.COINS: return s.coins;
        case Stat.JUMPS: return s.jumps;
        case Stat.SLIDES: return s.slides;
        case Stat.COMBO: return s.bestCombo;
        case Stat.DISTANCE: return toInt(s.distance);
        case Stat.TIME: return toInt(s.time);
        case Stat.NEAR_MISS: return s.nearMiss;
        case Stat.PERFECT: return s.perfect;
        case Stat.REINFORCED: return s.reinforced;
        case Stat.RUNS: return 1;
      }
    } else {
      switch (stat) {
        case Stat.GLASS: return this.totalGlass;
        case Stat.COINS: return this.totalCoins;
        case Stat.JUMPS: return this.totalJumps;
        case Stat.SLIDES: return this.totalSlides;
        case Stat.COMBO: return this.bestCombo;
        case Stat.DISTANCE: return this.bestDistance;
        case Stat.TIME: return 0;
        case Stat.NEAR_MISS: return this.totalNearMiss;
        case Stat.PERFECT: return this.totalPerfect;
        case Stat.REINFORCED: return this.totalReinforced;
        case Stat.RUNS: return this.totalRuns;
      }
    }
    return 0;
  }

  dailyValue(m) { return this.dailyProgress.get(m.id) ?? 0; }
  milestoneValue(m) {
    switch (m.stat) {
      case Stat.TIME: return this.bestTime;
      case Stat.GLASS: return this.bestGlass;
      case Stat.COMBO: return this.bestCombo;
      case Stat.DISTANCE: return this.bestDistance;
      default: return this.statValue(m.stat, null);
    }
  }

  /** Merges a finished run into records, lifetime stats and mission progress. */
  record(s, day) {
    this.ensureDaily(day);
    const beforeDone = new Set([
      ...Missions.daily(day).filter((it) => this.dailyValue(it) >= it.target),
      ...Missions.milestones.filter((it) => this.milestoneValue(it) >= it.target),
      ...Missions.achievements.filter((it) => this.achievementValue(it) >= it.target),
    ].map((it) => it.id));
    const prevD = this.bestDistance;
    const prevS = this.bestScore;
    const d = toInt(s.distance);
    const nbD = d > this.bestDistance;
    const nbS = s.score > this.bestScore;
    const nbC = s.bestCombo > this.bestCombo;
    const worldsBefore = new Set(Catalog.worlds.filter((it) => this.worldUnlocked(it.id)).map((it) => it.id));
    this.bestDistance = Math.max(this.bestDistance, d);
    this.bestScore = Math.max(this.bestScore, s.score);
    this.bestCombo = Math.max(this.bestCombo, s.bestCombo);
    this.bestGlass = Math.max(this.bestGlass, s.glass);
    this.bestTime = Math.max(this.bestTime, toInt(s.time));
    this.totalGlass += s.glass; this.totalCoins += s.coins; this.totalRuns++; this.totalJumps += s.jumps; this.totalSlides += s.slides;
    this.totalDistance += d; this.totalNearMiss += s.nearMiss; this.totalPerfect += s.perfect; this.totalReinforced += s.reinforced;
    this.coins += s.coins;
    for (const m of Missions.daily(day)) {
      const v = this.statValue(m.stat, s);
      this.dailyProgress.set(m.id, m.perRun ? Math.max(this.dailyValue(m), v) : this.dailyValue(m) + v);
    }
    const after = [
      ...Missions.daily(day).filter((it) => this.dailyValue(it) >= it.target),
      ...Missions.milestones.filter((it) => this.milestoneValue(it) >= it.target),
      ...Missions.achievements.filter((it) => this.achievementValue(it) >= it.target),
    ];
    const newly = after.filter((it) => !beforeDone.has(it.id));
    const worlds = Catalog.worlds.filter((it) => this.worldUnlocked(it.id) && !worldsBefore.has(it.id)).map((it) => it.name);
    return new RunRecord(s, nbD, nbS, nbC, prevD, prevS, newly, worlds);
  }

  achievementValue(m) { return m.perRun ? this.milestoneValue(m) : this.statValue(m.stat, null); }

  claimableCount(day) {
    this.ensureDaily(day);
    return Missions.daily(day).filter((it) => this.dailyValue(it) >= it.target && !this.dailyClaimed.has(it.id)).length +
      Missions.milestones.filter((it) => this.milestoneValue(it) >= it.target && !this.claimed.has(it.id)).length +
      Missions.achievements.filter((it) => this.achievementValue(it) >= it.target && !this.claimed.has(it.id)).length;
  }

  toJson() {
    return {
      version: this.version,
      coins: this.coins,
      bestDistance: this.bestDistance, bestScore: this.bestScore, bestCombo: this.bestCombo, bestGlass: this.bestGlass, bestTime: this.bestTime,
      totalGlass: this.totalGlass, totalCoins: this.totalCoins, totalRuns: this.totalRuns, totalJumps: this.totalJumps,
      totalSlides: this.totalSlides, totalDistance: this.totalDistance, totalNearMiss: this.totalNearMiss, totalPerfect: this.totalPerfect,
      totalReinforced: this.totalReinforced,
      upgrades: Object.fromEntries(this.upgrades),
      ownedCharacters: [...this.ownedCharacters], character: this.character,
      ownedBalls: [...this.ownedBalls], ball: this.ball,
      world: this.world,
      boosts: Object.fromEntries(this.boosts),
      dailyDay: this.dailyDay, dailyProgress: Object.fromEntries(this.dailyProgress), dailyClaimed: [...this.dailyClaimed],
      claimed: [...this.claimed], giftDay: this.giftDay,
      music: this.music, sfx: this.sfx, haptics: this.haptics, reducedFx: this.reducedFx, reducedCamera: this.reducedCamera, debug: this.debug,
      tutorialDone: this.tutorialDone,
    };
  }

  static ints(o, into) { if (o != null) for (const k of Object.keys(o)) into.set(k, atLeast(optInt(o, k), 0)); }
  static strs(a, into) { if (a != null) for (let i = 0; i < a.length; i++) into.add(a[i] === undefined || a[i] === null ? '' : String(a[i])); }

  /** Parses a save; unknown/missing fields fall back to defaults (forward/backward compatible). */
  static fromJson(o) {
    if (!isObj(o)) throw new Error('not a JSON object');
    const p = new Profile();
    p.version = optInt(o, 'version', Profile.SCHEMA);
    p.coins = optInt(o, 'coins', p.coins);
    p.bestDistance = atLeast(optInt(o, 'bestDistance'), 0); p.bestScore = atLeast(optInt(o, 'bestScore'), 0);
    p.bestCombo = atLeast(optInt(o, 'bestCombo'), 0); p.bestGlass = atLeast(optInt(o, 'bestGlass'), 0); p.bestTime = optInt(o, 'bestTime');
    p.totalGlass = optInt(o, 'totalGlass'); p.totalCoins = optInt(o, 'totalCoins'); p.totalRuns = optInt(o, 'totalRuns');
    p.totalJumps = optInt(o, 'totalJumps'); p.totalSlides = optInt(o, 'totalSlides'); p.totalDistance = optLong(o, 'totalDistance');
    p.totalNearMiss = optInt(o, 'totalNearMiss'); p.totalPerfect = optInt(o, 'totalPerfect'); p.totalReinforced = optInt(o, 'totalReinforced');
    Profile.ints(optJSONObject(o, 'upgrades'), p.upgrades);
    Profile.strs(optJSONArray(o, 'ownedCharacters'), p.ownedCharacters);
    { const c = optString(o, 'character', p.character); p.character = p.ownedCharacters.has(c) ? c : 'blaze'; }
    Profile.strs(optJSONArray(o, 'ownedBalls'), p.ownedBalls);
    { const b = optString(o, 'ball', p.ball); p.ball = p.ownedBalls.has(b) ? b : 'steel'; }
    { const id = optString(o, 'world', p.world); p.world = Catalog.worlds.some((it) => it.id === id) ? id : 'neon'; }
    Profile.ints(optJSONObject(o, 'boosts'), p.boosts);
    p.dailyDay = optLong(o, 'dailyDay', -1);
    Profile.ints(optJSONObject(o, 'dailyProgress'), p.dailyProgress);
    Profile.strs(optJSONArray(o, 'dailyClaimed'), p.dailyClaimed);
    Profile.strs(optJSONArray(o, 'claimed'), p.claimed);
    p.giftDay = optLong(o, 'giftDay', -1);
    p.music = optBoolean(o, 'music', true); p.sfx = optBoolean(o, 'sfx', true); p.haptics = optBoolean(o, 'haptics', true);
    p.reducedFx = optBoolean(o, 'reducedFx'); p.reducedCamera = optBoolean(o, 'reducedCamera'); p.debug = optBoolean(o, 'debug');
    p.tutorialDone = optBoolean(o, 'tutorialDone');
    if (!p.worldUnlocked(p.world)) p.world = 'neon';
    return p;
  }
}
Profile.SCHEMA = 1;
Profile.MAX_COINS = 999999999;

/** localStorage, or null where it is unavailable (some sandboxed iframes / private modes throw). */
function store() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
}

export class SaveManager {
  constructor() {
    this.file = 'glassrunner.save';
    this.backup = 'glassrunner.save.bak';
  }

  /** Loads the profile; falls back to the backup, then to a fresh default profile. Never throws. */
  load() {
    const ls = store();
    if (ls) {
      for (const f of [this.file, this.backup]) {
        try {
          const s = ls.getItem(f);
          if (s != null) return Profile.fromJson(JSON.parse(s));
        } catch (e) {}
      }
    }
    return new Profile();
  }

  /** Serialises first (so a failure never touches the stored save); previous good save kept as backup. */
  save(p) {
    try {
      const ls = store();
      if (!ls) return;
      const json = JSON.stringify(p.toJson());
      const prev = ls.getItem(this.file);
      if (prev != null) ls.setItem(this.backup, prev);
      ls.setItem(this.file, json);
    } catch (e) {}
  }

  wipe() {
    try { const ls = store(); if (ls) { ls.removeItem(this.file); ls.removeItem(this.backup); } } catch (e) {}
  }
}

/** Local calendar day number (used for daily missions and the free gift). */
export function today() {
  const now = Date.now();
  const offset = -new Date(now).getTimezoneOffset() * 60000;
  return Math.floor((now + offset) / 86400000);
}
