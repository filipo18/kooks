import type { CrashCause, World } from '../sim/world.ts';
import type { Ending } from '../sim/surf/rideWatch.ts';

const FELL: Record<CrashCause, string> = {
  'fell in': 'You fell in',
  flipped: 'The board flipped',
  'hard landing': 'Too hard a landing',
  overstretched: 'You lost the board',
  'pulled over': 'The pull tipped you over',
  'nose dive': 'The nose dug in',
};

/** What happened, for a ride that is over. */
export function ended(ending: Ending, world: World): string {
  if (ending === 'fell') return FELL[world.crashCause ?? 'fell in'];
  if (ending === 'behind') return 'You went over the back of the wave';
  if (ending === 'flat') return 'You left the wave behind you';
  if (ending === 'caught') return 'The breaking wave caught you';
  if (ending === 'closed out') return 'You made it to the end. The whole wave closed out';
  if (ending === 'shoulder') return 'You got too far ahead of the break, where the wave is flat';
  if (ending === 'paddled late') return 'The wave went under you. Start paddling sooner';
  if (ending === 'let go') return 'The wave went under you. Point at the beach and paddle until it has you';
  if (ending === 'stood early') return 'You stood up before the wave had you';
  return world.wave ? 'You ran out of speed' : 'You stopped';
}

/** What to do next, for a rider lying on the board. */
export function paddling({ paddler }: World, caught: boolean): string {
  if (!paddler || paddler.rise > 0) return '';
  if (caught) return 'Space to stand up';
  return paddler.effort > 0 ? '' : 'Hold W to paddle';
}

/** Which way to go, for the first moments of a wave that isn't the usual way round. */
export const direction = ({ wave }: World, riding: number) => (wave?.side === -1 && riding < 2.5 ? 'This one is a left. A goes up the wave, D comes down it' : '');

/** How to go again. */
export const again = (world: World) => (world.wave ? 'R for the same wave, N for the next one' : 'R to go again, or wait a moment');
