// Port of core/AutoPilot.kt.
import { toInt } from '../kt.js';
import { Tuning } from './Defs.js';
import { Fairness, PlanStep } from './Director.js';
import { RunnerState } from './RunSim.js';

/**
 * Perfect-information bot that drives a [RunSim] through the same input API as a player
 * (swipes + glass shots). It replans with [Fairness.plan] every few frames. Used by the automated
 * survival tests to prove that generated runs stay survivable, and usable as an attract-mode demo.
 */
export class AutoPilot {
  constructor(sim) {
    this.sim = sim;
    this.replanT = 0;
    this.steps = [];
    this.clock = 0;
    this.planFailures = 0;
    /** When false the pilot still steers but never fires (used for screenshots). */
    this.fire = true;
  }

  update(dt) {
    const sim = this.sim;
    const scaled = dt * sim.timeScale;
    this.clock += scaled;
    this.replanT -= scaled;
    if (this.replanT <= 0) { this.replan(); this.replanT = 0.08; }
    const due = this.steps.filter((it) => it.time <= this.clock + 1e-4);
    for (const st of due) sim.swipe(st.action);
    this.steps = this.steps.filter((it) => !due.includes(it));
    if (this.fire) this.shoot();
  }

  replan() {
    const sim = this.sim;
    const hz = sim.hazardsAhead();
    const curJump = sim.state === RunnerState.JUMP ? -sim.jumpT : null;
    const curSlide = sim.state === RunnerState.SLIDE ? -sim.slideT : null;
    const laneFree = (1 - sim.laneT) * Tuning.LANE_T;
    const p = Fairness.plan(hz, sim.lane, { laneFreeAt: laneFree, bodyFreeAt: sim.bodyFreeIn, human: false, curJumpStart: curJump, curSlideStart: curSlide });
    if (p == null) { this.planFailures++; this.steps.length = 0; return; }
    this.steps = p.steps.map((it) => new PlanStep(it.time + this.clock, it.action));
  }

  shoot() {
    const sim = this.sim;
    if (!sim.canFire()) return;
    let target = null;
    for (const it of sim.obstacles) {
      const dz = it.z - sim.s;
      if (!(it.isGlass && it.state === 0 && dz >= 1.5 && dz <= Tuning.TARGET_RANGE)) continue;
      if (!(sim.pendingDamage(it) < it.hp - 1e-3)) continue;
      // minWithOrNull(compareBy({ it.z }, { abs(it.lane - sim.lane) })): first minimum wins
      if (target == null || it.z < target.z ||
        (it.z === target.z && Math.abs(it.lane - sim.lane) < Math.abs(target.lane - sim.lane))) target = it;
    }
    if (target == null) return;
    sim.shoot(target);
  }

  static shotsNeeded(o, damage) { return toInt(Math.ceil(o.hp / damage - 1e-4)); }
}
