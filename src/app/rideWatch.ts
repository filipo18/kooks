import type { World } from '../sim/world.ts';

/** How a ride ended. */
export type Ending = 'fell' | 'stopped' | 'behind' | 'flat';

/** A ride that is over starts again by itself after this long, s. */
export const AGAIN_AFTER = 3;
/** This far behind the crest the wave has gone, and this far ahead of it there is no wave to ride, m. */
const BEHIND = 4;
const FLAT = 18;
/** For this long, s, so a rider who only dips behind the top can come back. */
const SURE = 0.4;

/** Notices when a ride is over. Everything that can happen to a rider ends up here, so nobody has to find a key to get going again. */
export class RideWatch {
  ending: Ending | null = null;
  /** Since it ended, s. */
  private since = 0;
  private lost = 0;
  private restarts = -1;

  /** Call after every step. */
  look(world: World, step: number): void {
    if (world.restarts !== this.restarts) {
      this.restarts = world.restarts;
      this.ending = null;
      this.since = this.lost = 0;
    }
    if (this.ending) this.since += step;
    // A rider who falls after losing the wave has still lost the wave.
    else this.ending = this.ended(world, step);
  }

  private ended(world: World, step: number): Ending | null {
    if (world.mode === 'crashed') return 'fell';
    if (world.mode === 'swimming') return 'stopped';
    if (!world.wave) return null;
    const ahead = world.boardPos[0] - world.wave.crestX(world.time);
    this.lost = ahead < -BEHIND || ahead > FLAT ? this.lost + step : 0;
    if (this.lost < SURE) return null;
    return ahead < 0 ? 'behind' : 'flat';
  }

  /** True once it is time to go again. */
  get again(): boolean {
    return this.since >= AGAIN_AFTER;
  }
}

/** False once any number that says where the board and rider are has broken. */
export const intact = ({ boardPos, boardRot, riderPos }: World) => [...boardPos, ...boardRot, ...riderPos].every(Number.isFinite);
