/** What each step draws: the share of the screen's pixels each way, the finest ripples, and the whitewater's body with its mist and glow. */
const STEPS = [
  { pixels: 1, fine: true, whitewater: true },
  { pixels: 0.85, fine: true, whitewater: true },
  { pixels: 0.7, fine: true, whitewater: true },
  { pixels: 0.7, fine: false, whitewater: true },
  { pixels: 0.6, fine: false, whitewater: false },
] as const;
const LOWEST = STEPS.length - 1;
/** A picture this late has missed its turn on a 60 Hz screen, s. */
const LATE = 0.023;
/** Normally watch 180 frames. Below 24 fps that would leave controls sluggish for over 7.5 seconds per step. */
const MANY = 180;
const SLOW = 1 / 24;
const SLOW_WINDOW = 2;
/** The first pictures after a change don't count. */
const SETTLE = 30;
/** Less drawing has to make the pictures come this much sooner, or drawing isn't what holds them up. */
const HELPS = 0.9;

/**
 * Draws less when the computer can't keep up. It goes by how late the pictures come, over seconds, so one stutter
 * changes nothing. It never goes back up by itself: a picture that changes back and forth is worse than a plain one.
 */
export class SurfQuality {
  private at = 0;
  private light = false;
  private seen = -SETTLE;
  private late = 0;
  private total = 0;
  /** Mean time between pictures before anything was left out, s. */
  private before = 0;
  private settled = false;

  get step(): (typeof STEPS)[number] {
    return STEPS[this.light ? LOWEST : this.at];
  }

  /** The player's own choice: as little as possible, or whatever the computer can keep up with. */
  choose(light: boolean): void {
    this.light = light;
    this.at = 0;
    this.settled = false;
    this.start();
  }

  private start(): void {
    this.seen = -SETTLE;
    this.late = this.total = 0;
  }

  /** Call it for every picture with the time since the last one, s. */
  look(took: number): void {
    if (this.light || this.settled || took <= 0 || ++this.seen <= 0) return;
    this.total += took;
    if (took > LATE) this.late++;
    const mean = this.total / this.seen;
    const slow = mean > SLOW && this.total >= SLOW_WINDOW;
    if (!slow && this.seen < MANY) return;
    if (this.late > this.seen / 3) {
      if (this.at === 0) this.before = mean;
      if (this.at < LOWEST) this.at = Math.min(LOWEST, this.at + (slow ? 2 : 1));
      else {
        this.settled = true;
        if (mean > HELPS * this.before) this.at = 0;
      }
    }
    this.start();
  }
}
