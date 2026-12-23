import type { CrashCause, World } from '../sim/world.ts';
import type { Ending } from './rideWatch.ts';

const FELL: Record<CrashCause, string> = {
  'fell in': 'You fell in',
  flipped: 'The board flipped',
  'hard landing': 'Too hard a landing',
  overstretched: 'You lost the board',
  'pulled over': 'The pull tipped you over',
};

/** What happened, for a ride that is over. */
export function ended(ending: Ending, world: World): string {
  if (ending === 'fell') return FELL[world.crashCause ?? 'fell in'];
  if (ending === 'behind') return 'You went over the back of the wave';
  if (ending === 'flat') return 'You left the wave behind you';
  return world.wave ? 'You ran out of speed' : 'You stopped';
}

/** How to go again. */
export const again = (world: World) => (world.wave ? 'R for the same wave, N for the next one' : 'R to go again, or wait a moment');
