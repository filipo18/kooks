/** Averages frame and physics times, and writes them out twice a second. */
export class Meter {
  private frames = 0;
  private total = 0;
  private worst = 0;
  private physics = 0;
  private steps = 0;
  private since = 0;
  private readonly out: HTMLElement;

  constructor(out: HTMLElement) {
    this.out = out;
  }

  add(frame: number, physics: number, steps: number, dropped: number): void {
    this.frames++;
    this.total += frame;
    this.worst = Math.max(this.worst, frame);
    this.physics += physics;
    this.steps += steps;
    this.since += frame;
    if (this.since < 500) return;
    const step = this.steps ? this.physics / this.steps : 0;
    this.out.textContent =
      `Frame ${(this.total / this.frames).toFixed(1)} ms, worst ${this.worst.toFixed(0)}\n` +
      `Physics ${step.toFixed(3)} ms a step, ${(this.physics / this.frames).toFixed(2)} a frame` +
      (dropped > 0.05 ? `\nSkipped ${dropped.toFixed(1)} s after stalls` : '');
    this.reset();
  }

  reset(): void {
    this.frames = this.total = this.worst = this.physics = this.steps = this.since = 0;
  }
}
