import { Vector3 } from 'three';

const STEP = 1 / 120;

/** Something with weight on a soft spring: it comes after what it follows, and goes a little past it. */
export class Sway {
  readonly at = new Vector3();
  private readonly speed = new Vector3();
  private readonly beats: number;
  private readonly calm: number;
  private started = false;

  /** `beats` is how quickly it swings, 1/s. `calm` is 1 for something that never goes past. */
  constructor(beats: number, calm: number) {
    this.beats = 2 * Math.PI * beats;
    this.calm = calm;
  }

  cut(): void {
    this.started = false;
  }

  /** Follows `goal`. `push` is what its own weight does to it, m/s2. */
  follow(goal: Vector3, dt: number, push?: Vector3): Vector3 {
    if (!this.started || dt > 0.25) {
      this.at.copy(goal);
      this.speed.set(0, 0, 0);
      this.started = true;
      return this.at;
    }
    const steps = Math.max(1, Math.ceil(dt / STEP));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.speed.addScaledVector(goal, this.beats ** 2 * h).addScaledVector(this.at, -(this.beats ** 2) * h).multiplyScalar(1 / (1 + 2 * this.calm * this.beats * h));
      if (push) this.speed.addScaledVector(push, h);
      this.at.addScaledVector(this.speed, h);
    }
    return this.at;
  }
}
