// Port of core/Director.kt.
import { KRandom, minBy } from '../kt.js';
import { Tuning, Response } from './Defs.js';
import { PatternLibrary } from './Patterns.js';
import { GestureType } from './Gesture.js';

/**
 * RunDifficultyDirector: controlled, staged escalation driven by active-run elapsed time.
 * Speed follows a smooth capped curve; spawn gaps shrink to a safe minimum; new pattern families
 * unlock per tier; reinforced glass becomes more likely late; recovery patterns follow intense ones.
 */
export const Difficulty = {
  tierStarts: [0, 30, 60, 100, 150, 210],
  tierNames: ['WARM-UP', 'TIER 2', 'TIER 3', 'TIER 4', 'TIER 5', 'ENDURANCE'],
  curveT: [0, 30, 60, 100, 150, 210, 330, 480],
  curveV: [1.0, 1.02, 1.16, 1.30, 1.46, 1.63, 1.78, Tuning.MAX_SPEED_MUL],
  gaps: [1.75, 1.55, 1.4, 1.3, 1.2, 1.12],
  /** Never spawn patterns closer than this (seconds): covers a full jump + recovery + two lane changes. */
  MIN_GAP: 1.1,

  tier(t) {
    let i = 0;
    while (i + 1 < Difficulty.tierStarts.length && t >= Difficulty.tierStarts[i + 1]) i++;
    return i;
  },

  speedMul(t) {
    const curveT = Difficulty.curveT, curveV = Difficulty.curveV;
    if (t <= 0) return curveV[0];
    for (let i = 0; i < curveT.length - 1; i++) {
      if (t < curveT[i + 1]) {
        const k = (t - curveT[i]) / (curveT[i + 1] - curveT[i]);
        const s = k * k * (3 - 2 * k);
        return curveV[i] + (curveV[i + 1] - curveV[i]) * s;
      }
    }
    return curveV[curveV.length - 1];
  },

  spawnGap(t) { return Math.max(Difficulty.MIN_GAP, Difficulty.gaps[Difficulty.tier(t)]); },

  /** Chance that a standard panel is upgraded to reinforced glass. */
  reinforcedChance(tier) { return [0, 0, 0, 0.08, 0.16, 0.26][tier]; },
};

export class RunDifficultyDirector {
  constructor(seed) {
    this.rng = new KRandom(seed);
    this.lastName = '';
    this.heavyStreak = 0;
    this.lastPattern = null;
  }

  /** Picks the next pattern for [tier]; recovery patterns follow intense sequences. */
  next(tier) {
    const forceRecovery = this.heavyStreak >= 2 || ((this.lastPattern?.intensity ?? 0) >= 3 && this.rng.nextFloat() < 0.6);
    const pool = forceRecovery ? PatternLibrary.recovery
      : PatternLibrary.all.filter((it) => it.tier <= tier && it.name !== this.lastName);
    let total = 0;
    const w = pool.map((p) => {
      let base;
      if (forceRecovery) base = 1;
      else if (p.intensity === 0) base = 0.5;
      else if (p.tier === tier) base = 3;
      else if (p.tier === tier - 1) base = 1.6;
      else base = 0.8;
      total += base;
      return base;
    });
    let r = this.rng.nextFloat() * total;
    let pick = pool[pool.length - 1];
    for (let i = 0; i < pool.length; i++) { r -= w[i]; if (r <= 0) { pick = pool[i]; break; } }
    this.heavyStreak = pick.intensity >= 2 ? this.heavyStreak + 1 : 0;
    this.lastName = pick.name;
    this.lastPattern = pick;
    return pick;
  }
}

// ------------------------------------------------------------------------------ fairness

/** One obstacle as seen from the runner: times (s from now) at which it overlaps the runner's z extent. */
export class Hazard {
  constructor(lane, response, tEnter, tExit, clearH, { shots = 0, tVisible = 0, ref = null } = {}) {
    this.lane = lane; this.response = response; this.tEnter = tEnter; this.tExit = tExit; this.clearH = clearH;
    this.shots = shots; this.tVisible = tVisible; this.ref = ref;
  }
}

export class PlanStep {
  constructor(time, action) { this.time = time; this.action = action; }
}

export class Plan {
  constructor(steps, lanes) { this.steps = steps; this.lanes = lanes; }
}

/** Kotlin's Float.MAX_VALUE. */
const INF = 3.4028234663852886e38;

/**
 * PatternFairnessValidator + planner. Groups body hazards into rows and runs a DP over lanes keeping
 * the earliest time the body is free (no jump/slide in progress). With [human] budgets it demands
 * timing tolerance, lane-change margins and recovery time, so validated sequences are humanly fair.
 * Glass (SHOOT) is handled by a separate shot-time budget because shooting does not occupy the body.
 */
export const Fairness = {
  INF,

  /** Full targeting window (from entering target range to impact) must fit the taps plus reaction and flight time. */
  shootBudgetOk(h) { return h.tEnter - h.tVisible >= h.shots * Tuning.HUMAN_TAP_GAP + Tuning.HUMAN_SHOOT_REACT; },

  plan(hazards, startLane, { laneFreeAt = 0, bodyFreeAt = 0, human = false, curJumpStart = null, curSlideStart = null } = {}) {
    if (human && hazards.some((it) => it.response === Response.SHOOT && !Fairness.shootBudgetOk(it))) return null;
    const body = hazards.filter((it) => it.response !== Response.SHOOT && it.tExit > 0).sort((a, b) => a.tEnter - b.tEnter);
    // group into rows of overlapping time intervals
    const rows = [];
    const ra = [];
    const rb = [];
    for (const h of body) {
      if (rows.length > 0 && h.tEnter <= rb[rb.length - 1] + 0.05) {
        rows[rows.length - 1].push(h); rb[rb.length - 1] = Math.max(rb[rb.length - 1], h.tExit);
      } else { rows.push([h]); ra.push(h.tEnter); rb.push(h.tExit); }
    }
    const n = rows.length;
    let best = [INF, INF, INF];
    best[startLane] = bodyFreeAt;
    const parent = Array.from({ length: n }, () => [-1, -1, -1]);
    const actT = Array.from({ length: n }, () => [-1, -1, -1]);
    const actK = Array.from({ length: n }, () => [0, 0, 0]); // 0 none, 1 jump, 2 slide
    const chgT = Array.from({ length: n }, () => [0, 0, 0]);
    const rec = human ? Tuning.HUMAN_RECOVERY : 0.02;
    const tol = human ? Tuning.HUMAN_TIMING_TOL : 0;
    const laneMargin = human ? Tuning.HUMAN_LANE_MARGIN : 0.03;
    for (let r = 0; r < n; r++) {
      const next = [INF, INF, INF];
      const prevEnd = r === 0 ? 0 : rb[r - 1];
      for (let l0 = 0; l0 <= 2; l0++) {
        const bf0 = best[l0];
        if (bf0 === INF) continue;
        for (let l = 0; l <= 2; l++) {
          const changes = Math.abs(l - l0);
          const start = Math.max(prevEnd, r === 0 ? laneFreeAt : prevEnd);
          if (changes > 0 && start + changes * Tuning.LANE_T + laneMargin > ra[r]) continue;
          // requirement in lane l
          let jumpLo = -INF, jumpHi = INF, slideLo = -INF, slideHi = INF;
          let needJump = false, needSlide = false, blocked = false;
          for (const h of rows[r]) {
            if (h.lane !== l && h.lane !== -1) continue;
            switch (h.response) {
              case Response.LANE: blocked = true; break;
              case Response.JUMP: {
                const ph = Tuning.jumpClearPhase(h.clearH);
                if (ph == null) blocked = true;
                else {
                  needJump = true;
                  jumpLo = Math.max(jumpLo, h.tExit - ph.second * Tuning.JUMP_T);
                  jumpHi = Math.min(jumpHi, h.tEnter - ph.first * Tuning.JUMP_T);
                }
                break;
              }
              case Response.SLIDE:
                needSlide = true;
                slideLo = Math.max(slideLo, h.tExit - Tuning.SLIDE_T);
                slideHi = Math.min(slideHi, h.tEnter - 0.05);
                break;
              case Response.SHOOT: break;
            }
          }
          if (blocked || (needJump && needSlide)) continue;
          let bf = bf0;
          let at = -1;
          let ak = 0;
          if (needJump) {
            const cj = curJumpStart;
            if (cj != null && cj >= jumpLo - 1e-4 && cj <= jumpHi + 1e-4 && r === 0) { at = cj; ak = 0; }
            else {
              const ts = Math.max(jumpLo, bf0 > 0 || r > 0 ? bf0 + rec : bf0);
              if (ts > jumpHi - tol) continue;
              at = ts; ak = 1; bf = ts + Tuning.JUMP_T;
            }
          } else if (needSlide) {
            const cs = curSlideStart;
            if (cs != null && cs >= slideLo - 1e-4 && cs <= slideHi + 1e-4 && r === 0) { at = cs; ak = 0; }
            else {
              const ts = Math.max(slideLo, bf0 > 0 || r > 0 ? bf0 + rec : bf0);
              if (ts > slideHi - tol) continue;
              at = ts; ak = 2; bf = ts + Tuning.SLIDE_T;
            }
          }
          if (bf < next[l]) {
            next[l] = bf; parent[r][l] = l0; actT[r][l] = at; actK[r][l] = ak;
            chgT[r][l] = start + 0.01;
          }
        }
      }
      best = next;
      if (best.every((it) => it === INF)) return null;
    }
    // reconstruct
    let lane = minBy([0, 1, 2], (it) => best[it]);
    if (n === 0) return new Plan([], []);
    const lanes = new Array(n).fill(0);
    const steps = [];
    for (let r = n - 1; r >= 0; r--) {
      lanes[r] = lane;
      const l0 = parent[r][lane];
      switch (actK[r][lane]) {
        case 1: steps.push(new PlanStep(actT[r][lane], GestureType.SWIPE_UP)); break;
        case 2: steps.push(new PlanStep(actT[r][lane], GestureType.SWIPE_DOWN)); break;
      }
      const d = lane - l0;
      for (let i = 0; i < Math.abs(d); i++) steps.push(new PlanStep(chgT[r][lane] + i * Tuning.LANE_T * 1.05, d > 0 ? GestureType.SWIPE_RIGHT : GestureType.SWIPE_LEFT));
      lane = l0;
    }
    steps.sort((a, b) => a.time - b.time);
    return new Plan(steps, lanes);
  },

  /** True when the hazards can be survived from every starting lane with the body free. */
  validFromAnyLane(hazards, { human = true } = {}) { return [0, 1, 2].every((it) => Fairness.plan(hazards, it, { human }) != null); },
};
