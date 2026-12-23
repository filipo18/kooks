import { taken } from '../sim/surf/catch.ts';
import type { World } from '../sim/world.ts';

/** How a ride ended. */
export type Ending = 'fell' | 'stopped' | 'behind' | 'flat' | 'paddled late' | 'let go' | 'stood early';

/** A ride that is over starts again by itself after this long, s. */
export const AGAIN_AFTER = 3;
/** This far behind the crest the wave has gone, and this far ahead of it there is no wave to ride, m. */
const BEHIND = 4;
const FLAT = 18;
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

  /** Call after every step. */
  look(world: World, step: number): void {
    if (world.restarts !== this.restarts) {
      this.restarts = world.restarts;
      this.ending = null;
      this.since = this.lost = this.from = 0;
      this.caught = false;
    }
    if (this.ending) this.since += step;
    // A rider who falls after losing the wave has still lost the wave.
    else this.ending = this.ended(world, step);
  }

  private ended(world: World, step: number): Ending | null {
    const { mode, wave, paddler } = world;
    const ahead = wave ? world.boardPos[0] - wave.crestX(world.time) : 0;
    if (wave && paddler) {
      if (!this.from && paddler.effort > 0) this.from = ahead;
      this.caught ||= taken(wave, world.time, world.boardPos, world.boardVel);
      // It can still leave them behind before they stand.
      if (mode === 'paddling' && ahead < 0) this.caught = false;
    }
    /** Lying or not, the wave never had them. */
    const missed = paddler !== null && !this.caught;
    if (mode === 'crashed') return 'fell';
    if (mode === 'swimming') return missed ? 'stood early' : 'stopped';
    if (!wave) return null;
    this.lost = ahead < -BEHIND || (ahead > FLAT && !missed) ? this.lost + step : 0;
    if (this.lost < SURE) return null;
    if (missed) return this.from < LATE ? 'paddled late' : mode === 'paddling' ? 'let go' : 'stood early';
    return ahead < 0 ? 'behind' : 'flat';
  }

  /** True once it is time to go again. */
  get again(): boolean {
    return this.since >= AGAIN_AFTER;
  }
}

/** False once any number that says where the board and rider are has broken. */
export const intact = ({ boardPos, boardRot, riderPos }: World) => [...boardPos, ...boardRot, ...riderPos].every(Number.isFinite);
