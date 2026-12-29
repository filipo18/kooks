import type { Timed } from '../sim/surf/surfer.ts';
import type { World } from '../sim/world.ts';

/** Good pumps further apart than this are no longer in a row, s. */
const APART = 2.5;

/** Follows how the pumps and airs of a ride are timed, and how many good pumps came in a row. */
export class Rhythm {
  /** Good pumps in a row, up to now. */
  row = 0;
  private last: Timed | null = null;
  private pumped = -Infinity;
  private restarts = -1;

  /** Call after every step. Returns a push that was made just now, or null. */
  look({ surfer, restarts, time }: Pick<World, 'restarts' | 'time'> & { surfer?: { timed: Timed | null } | null }): Timed | null {
    if (restarts !== this.restarts) {
      this.restarts = restarts;
      this.row = 0;
      this.pumped = -Infinity;
      this.last = null;
    }
    if (time - this.pumped > APART) this.row = 0;
    const timed = surfer?.timed ?? null;
    if (timed === this.last) return null;
    this.last = timed;
    if (timed?.move === 'pump') {
      this.row = timed.timing === 'good' ? this.row + 1 : 0;
      this.pumped = time;
    }
    return timed;
  }
}
