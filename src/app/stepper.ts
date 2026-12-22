/**
 * Turns uneven frame times into whole physics steps. A computer running at 30 fps needs 4 steps a
 * frame. After a long stall the extra time is thrown away and counted, so the game never races to
 * catch up.
 */
export class Stepper {
  /** Seconds thrown away so far. */
  dropped = 0;
  private waiting = 0;
  readonly step: number;
  readonly most: number;

  constructor(step: number, most = 12) {
    this.step = step;
    this.most = most;
  }

  /** How many steps to run for a frame that took this long. */
  advance(seconds: number): number {
    this.waiting += Math.max(0, seconds);
    const steps = Math.floor(this.waiting / this.step);
    this.waiting -= steps * this.step;
    if (steps <= this.most) return steps;
    this.dropped += (steps - this.most) * this.step;
    return this.most;
  }

  /** How far the present is between the last two steps, 0 to 1. */
  get blend(): number {
    return this.waiting / this.step;
  }

  reset(): void {
    this.waiting = 0;
  }
}
