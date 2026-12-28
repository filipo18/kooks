import { smoothstep } from '../../sim/math.ts';
import type { Pose } from '../pose.ts';

export type Feeling = [effort: number, wide: number, wince: number, grin: number];
export const CALM: Feeling = [0, 0, 0, 0];

/** Wait for the board to settle before celebrating. A fall cuts the smile short. */
export class Face {
  private readonly feeling: Feeling = [...CALM];
  private airborne = false;
  private inside = false;
  private since = Infinity;
  private trim = 0;
  private falling = 0;

  react(pose: Pose, covered: number, fresh: boolean, dt: number): Feeling {
    const { mode, clearance, trim, load, edge, boardVel, flail } = pose;
    const riding = mode === 'riding';
    if (fresh || !riding) {
      this.airborne = this.inside = false;
      this.since = Infinity;
    }
    if (fresh) {
      this.feeling.fill(0);
      this.trim = trim;
      this.falling = 0;
    }
    this.since += dt;
    if (riding) {
      if (clearance > 0.18) this.airborne = true;
      if (covered > 0.65) this.inside = true;
      if (this.airborne && clearance < 0.01) {
        this.airborne = false;
        this.since = 0;
      }
      if (this.inside && covered < 0.1) {
        this.inside = false;
        this.since = 0;
      }
    }
    this.falling = mode === 'crashed' ? this.falling + dt : 0;
    const wince = mode === 'crashed' ? 1 - smoothstep(0.35, 0.95, this.falling) : smoothstep(0.46, 1, flail);
    const wide = riding ? Math.max(smoothstep(0.04, 0.28, clearance), smoothstep(1.7, 4.5, -boardVel[1])) : 0;
    const grin = smoothstep(0.08, 0.24, this.since) * (1 - smoothstep(0.48, 0.86, this.since));
    const push = smoothstep(0.08, 0.48, trim - this.trim);
    this.trim += (trim - this.trim) * (1 - Math.exp(-5 * dt));
    const effort = riding ? Math.max(push, smoothstep(1.24, 2.45, load), 0.78 * smoothstep(0.45, 1, Math.abs(edge)))
      : mode === 'paddling' ? 0.62 * pose.effort : 0;
    const ease = (i: number, goal: number) => {
      const now = this.feeling[i];
      this.feeling[i] = goal === 0 && now < 0.0001 ? 0 : now + (goal - now) * (1 - Math.exp(-dt * (goal > now ? 19 : 10)));
    };
    ease(0, effort * (1 - Math.max(wide, wince, grin)));
    ease(1, wide * (1 - wince));
    ease(2, wince);
    ease(3, grin * (1 - Math.max(wince, wide)));
    return this.feeling;
  }
}
