import { taken } from '../sim/surf/catch.ts';
import type { World } from '../sim/world.ts';

/** How a ride ended. */
export type Ending =
  | 'fell' | 'stopped' | 'behind' | 'flat' | 'shoulder' | 'caught' | 'closed out'
  | 'paddled late' | 'let go' | 'stood early';

/** A ride that is over starts again by itself after this long, s. */
export const AGAIN_AFTER = 3;
/** This far behind the crest the wave has gone, and this far ahead of it there is no wave to ride, m. */
const BEHIND = 4;
const FLAT = 18;
/** This far behind the break there is only whitewater left, m, and this many wave heights ahead of it the wave is too flat to push. */
const BROKEN = 20;
const SHOULDER = 10;
/** White enough to be what threw a rider off. */
const WHITE = 0.3;
/** For this long, s, so a rider who only dips behind the top can come back. */
const SURE = 0.4;
/** Riders who start to paddle with the wave nearer than this are too late, m. */
const LATE = 14;

/** Notices when a ride is over. Everything that can happen to a rider ends up here, so nobody gets stuck. */
export class RideWatch {
  ending: Ending | null = null;
  /** Since it ended, s. */
  private since = 0;
  private lost = 0;
  /** The wave has picked up a rider who paddled for it. */
  caught = false;
  /** How near the wave was when they started to paddle, m. */
  private from = 0;
  private restarts = -1;
  /** When the ride began, on the world's clock, s. */
  private began = 0;

  /** Call after every step. */
  look(world: World, step: number): void {
    if (world.restarts !== this.restarts) {
      this.restarts = world.restarts;
      this.ending = null;
      this.since = this.lost = this.from = 0;
      this.caught = false;
      this.began = world.time;
    }
    if (this.ending) this.since += step;
    // A rider who falls after losing the wave has still lost the wave.
    else this.ending = this.ended(world, step);
  }

  private ended(world: World, step: number): Ending | null {
    const { mode, wave, paddler, time, boardPos: p } = world;
    const off = mode === 'crashed' || mode === 'swimming';
    if (!wave) return mode === 'crashed' ? 'fell' : off ? 'stopped' : null;

    const ahead = p[0] - wave.crestX(time);
    if (paddler) {
      if (!this.from && paddler.effort > 0) this.from = ahead;
      this.caught ||= taken(wave, time, p, world.boardVel);
      // It can still leave them behind before they stand.
      if (mode === 'paddling' && ahead < 0) this.caught = false;
    }
    /** Lying or not, the wave never had them. */
    const missed = paddler !== null && !this.caught;
    /** Metres along the wave from the break, or nothing on a wave that never breaks. */
    const clear = wave.peelSpeed(time) > 0 ? (p[2] - wave.breakZ(time)) * wave.side : null;
    this.lost = ahead < -BEHIND || (ahead > FLAT && !missed) || (clear !== null && clear < -BROKEN) ? this.lost + step : 0;
    if (!off && this.lost < SURE) return null;

    if (clear !== null && (clear < 0 || wave.foamAt(...p, time) > WHITE)) return this.length(world) > wave.lasts ? 'closed out' : 'caught';
    if (mode === 'crashed') return 'fell';
    if (missed) return mode === 'swimming' ? 'stood early' : this.from < LATE ? 'paddled late' : mode === 'paddling' ? 'let go' : 'stood early';
    if (clear !== null && clear > SHOULDER * wave.height) return 'shoulder';
    return off ? 'stopped' : ahead < 0 ? 'behind' : 'flat';
  }

  /** How long this ride has been going, s. */
  length(world: World): number {
    return world.time - this.began;
  }

  /** True once it is time to go again. */
  get again(): boolean {
    return this.since >= AGAIN_AFTER;
  }
}

/** False once any number that says where the board and rider are has broken. */
export const intact = ({ boardPos, boardRot, riderPos }: World) => [...boardPos, ...boardRot, ...riderPos].every(Number.isFinite);
