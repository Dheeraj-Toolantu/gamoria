// Port of core/Gesture.kt.
import { defineEnum } from '../kt.js';

export class GestureType {}
defineEnum(GestureType, { NONE: [], TAP: [], SWIPE_UP: [], SWIPE_DOWN: [], SWIPE_LEFT: [], SWIPE_RIGHT: [] });

/**
 * Centralised tap / swipe classifier. A gesture triggers at most one action:
 *  - a swipe fires as soon as the finger travels past [swipeThreshold] (classified by dominant axis),
 *    even if it started on a glass panel;
 *  - a tap fires on release only when movement stayed under [tapSlop] and the touch was short.
 * Thresholds are in design units (the screen is 720 units wide), i.e. screen-relative.
 */
export class GestureRecognizer {
  constructor({ swipeThreshold = 46, tapSlop = 26, tapMaxTime = 0.35 } = {}) {
    this.swipeThreshold = swipeThreshold;
    this.tapSlop = tapSlop;
    this.tapMaxTime = tapMaxTime;
    this.startX = 0;
    this.startY = 0;
    this.startT = 0;
    this.active = false;
    this.consumed = false;
    this.maxMove = 0;
    /** Last classification, for the QA debug overlay. */
    this.last = GestureType.NONE;
  }

  down(x, y, t) {
    this.startX = x; this.startY = y; this.startT = t;
    this.active = true; this.consumed = false; this.maxMove = 0;
  }

  /** Returns a swipe the moment it is recognised, otherwise NONE. */
  move(x, y, t) {
    if (!this.active || this.consumed) return GestureType.NONE;
    const dx = x - this.startX;
    const dy = y - this.startY;
    this.maxMove = Math.max(this.maxMove, Math.hypot(dx, dy));
    if (this.maxMove >= this.swipeThreshold) {
      this.consumed = true;
      this.last = this.classify(dx, dy);
      return this.last;
    }
    return GestureType.NONE;
  }

  /** Finishes the gesture: TAP, a fast flick missed by move events, or NONE. */
  up(x, y, t) {
    if (!this.active) return GestureType.NONE;
    this.active = false;
    if (this.consumed) return GestureType.NONE;
    const dx = x - this.startX;
    const dy = y - this.startY;
    const dist = Math.max(this.maxMove, Math.hypot(dx, dy));
    if (dist >= this.swipeThreshold) this.last = this.classify(dx, dy);
    else if (dist <= this.tapSlop && t - this.startT <= this.tapMaxTime) this.last = GestureType.TAP;
    else this.last = GestureType.NONE;
    return this.last;
  }

  cancel() { this.active = false; }

  classify(dx, dy) {
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? GestureType.SWIPE_RIGHT : GestureType.SWIPE_LEFT;
    return dy > 0 ? GestureType.SWIPE_DOWN : GestureType.SWIPE_UP;
  }
}
