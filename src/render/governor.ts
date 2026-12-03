// Keeping pace on slower machines.
//
// When frames run long, the 3D view is drawn at a slightly lower resolution instead of
// stuttering. Nothing is hidden or delayed (no pop-in): the picture only gets a touch
// softer, never below `min` of the chosen quality, and sharpens again when there is room.
// This file is plain arithmetic so it can be tested without a graphics card.

export interface GovernorOptions {
  /** lowest resolution factor it may fall to */
  min?: number;
  step?: number;
  /** average frame time (ms) above which it steps down: 24 ms is about 42 frames a second */
  slowMs?: number;
  /** average frame time (ms) below which it may step back up */
  fastMs?: number;
}

export class ResGovernor {
  /** current resolution factor, 1 = full sharpness */
  scale = 1;
  private ceil = 1;
  private ceilAt = 0;
  private last = -1;
  private t = 0;
  private n = 0;
  private sum = 0;
  /** no step down / no step up until these run out (ms) */
  private holdDown: number;
  private holdUp = 0;
  /** how long a failed step up is remembered; doubles each time it fails again */
  private ceilWait = 180000;
  private raisedAt = -1e9;
  private clock = 0;
  private readonly min: number;
  private readonly step: number;
  private readonly slowMs: number;
  private readonly fastMs: number;

  constructor(o: GovernorOptions = {}) {
    this.min = o.min ?? 0.7;
    this.step = o.step ?? 0.1;
    this.slowMs = o.slowMs ?? 24;
    this.fastMs = o.fastMs ?? 18;
    this.holdDown = 5000; // let the first seconds (loading, shader warm-up) pass
  }

  reset() {
    this.scale = 1;
    this.ceil = 1;
    this.holdDown = 5000;
    this.holdUp = 0;
    this.ceilWait = 180000;
    this.t = this.n = this.sum = 0;
    this.last = -1;
  }

  /**
   * Call once per drawn frame with the current time in ms.
   * Returns true when `scale` changed and the view must be resized.
   */
  frame(now: number, hidden = false): boolean {
    const ft = this.last < 0 ? 0 : now - this.last;
    this.last = now;
    // ignore the first frame, pauses, tab switches and single long hitches
    if (ft <= 0 || ft > 400 || hidden) return false;
    this.clock += ft;
    this.sum += ft;
    this.n++;
    this.t += ft;
    if (this.holdDown > 0) this.holdDown -= ft;
    if (this.holdUp > 0) this.holdUp -= ft;
    // after a few minutes, allow full sharpness to be tried again (the scene may be lighter now)
    if (this.ceil < 1 && this.clock - this.ceilAt > this.ceilWait) this.ceil = 1;
    if (this.t < 1500) return false;
    const avg = this.sum / this.n;
    this.t = this.n = this.sum = 0;
    if (avg > this.slowMs && this.holdDown <= 0 && this.scale > this.min + 1e-3) {
      // if the last step up was only moments ago, it was too much: remember not to go there for a while
      if (this.clock - this.raisedAt < 10000) {
        this.ceil = Math.max(this.min, this.scale - this.step);
        this.ceilAt = this.clock;
        this.ceilWait = Math.min(1800000, this.ceilWait * 2);
      }
      this.scale = Math.max(this.min, +(this.scale - this.step).toFixed(3));
      this.holdDown = 4000;
      this.holdUp = 12000;
      return true;
    }
    if (avg < this.fastMs && this.holdUp <= 0 && this.scale < this.ceil - 1e-3) {
      this.scale = Math.min(this.ceil, +(this.scale + this.step).toFixed(3));
      this.raisedAt = this.clock;
      this.holdDown = 2500;
      this.holdUp = 12000;
      return true;
    }
    return false;
  }
}
