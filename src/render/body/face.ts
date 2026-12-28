import { smoothstep } from '../../sim/math.ts';
import { LIMITS } from '../../sim/surf/score.ts';
import type { Pose } from '../pose.ts';

export type Feeling = [effort: number, wide: number, wince: number, grin: number];
export const CALM: Feeling = [0, 0, 0, 0];

/** Wait for the board to settle before celebrating. A fall cuts the smile short. */
export class Face {
  private readonly feeling: Feeling = [...CALM];
  private flight?: { from: number; rise: number; clear: number; time: number };
  private landing = Infinity;
  private inside = 0;
  private outside = 0;
  private since = Infinity;
  private trim = 0;
  private falling = 0;

  /** The picture sees the current ride, not the verdict. Follow the judge's
   * limits at picture rate, including bounces and brief gaps under the lip. */
  private watch({ boardPos, clearance, wave, time }: Pose, covered: number, dt: number): void {
    const { air, barrel } = LIMITS;
    if (covered > barrel.inside) {
      this.outside = 0;
      this.inside += dt;
    } else if (this.inside && (this.outside += dt) > barrel.gap) {
      if (this.inside > barrel.lasts[0]) this.since = 0;
      this.inside = 0;
    }
    if (clearance > 0.005) {
      const flight = this.flight ??= { from: boardPos[1], rise: 0, clear: 0, time: 0 };
      flight.rise = Math.max(flight.rise, boardPos[1] - flight.from);
      flight.clear = Math.max(flight.clear, clearance);
      flight.time += dt;
      return;
    }
    if (this.flight) {
      const { clear, rise, time: lasted } = this.flight;
      this.flight = undefined;
      if (lasted >= air.lasts) {
        const onWave = !wave || boardPos[0] - wave.crestX(time) > -0.5 * wave.height;
        this.landing = onWave && clear >= air.clear[0] && rise >= air.rise ? air.landed : Infinity;
      } else if (clear > air.hop && this.landing < Infinity) this.landing = air.landed;
    }
    if ((this.landing -= dt) <= 0) {
      this.since = 0;
      this.landing = Infinity;
    }
  }

  react(pose: Pose, covered: number, fresh: boolean, dt: number): Feeling {
    const { mode, clearance, trim, load, edge, boardVel, flail } = pose;
    const riding = mode === 'riding';
    if (fresh || !riding) {
      this.flight = undefined;
      this.inside = this.outside = 0;
      this.feeling[3] = 0;
      this.landing = this.since = Infinity;
    }
    if (fresh) {
      this.feeling.fill(0);
      this.trim = trim;
      this.falling = 0;
    }
    this.since += dt;
    if (riding) this.watch(pose, covered, dt);
    this.falling = mode === 'crashed' ? this.falling + dt : 0;
    const wince = mode === 'crashed' ? 1 - smoothstep(0.35, 0.95, this.falling) : smoothstep(0.46, 1, flail);
    // A pump dips the nose too. Leave room for effort during the push and
    // release unless the rider has turned down the face or left the water.
    const down = edge * (pose.wave?.side ?? 1) < -0.25;
    const pumping = !down && Math.max(trim, this.trim) > 0.1;
    const drop = pumping ? smoothstep(2.8, 3.8, -boardVel[1]) : smoothstep(down ? 1.75 : 1.9, 2.6, -boardVel[1]);
    const wide = riding ? Math.max(smoothstep(0.1, LIMITS.air.clear[0], clearance), drop) : 0;
    const grin = smoothstep(0, 0.12, this.since) * (1 - smoothstep(0.42, 0.8, this.since));
    const push = smoothstep(0.08, 0.48, trim - this.trim);
    this.trim += (trim - this.trim) * (1 - Math.exp(-5 * dt));
    const effort = riding ? Math.max(push, smoothstep(1.24, 2.45, load), 0.78 * smoothstep(0.45, 1, Math.abs(edge)))
      : mode === 'paddling' ? 0.62 * pose.effort : 0;
    const ease = (i: number, goal: number, rate = 19) => {
      const now = this.feeling[i];
      this.feeling[i] = goal === 0 && now < 0.0001 ? 0 : now + (goal - now) * (1 - Math.exp(-dt * (goal > now ? rate : 10)));
    };
    ease(0, effort * (1 - Math.max(wide, wince, grin)));
    ease(1, wide * (1 - wince), 32);
    ease(2, wince);
    ease(3, grin * (1 - Math.max(wince, wide)));
    return this.feeling;
  }
}
