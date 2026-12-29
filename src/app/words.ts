import type { CrashCause, World } from '../sim/world.ts';
import type { Ending } from '../sim/surf/rideWatch.ts';
import { LIMITS, type Move, type Ride } from '../sim/surf/score.ts';
import type { Timed } from '../sim/surf/surfer.ts';
import type { Hint } from './hints.ts';
import type { Run } from './season/run.ts';
import { PLACES } from './season/cast.ts';
import { breakOf } from '../sim/surf/breaks.ts';
import { SET, type Visit } from './visit.ts';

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
export const direction = ({ wave, mode }: World, riding: number) => (mode === 'riding' && wave?.side === -1 && riding < 2.5 ? 'This one is a left. A goes up the wave, D comes down it' : '');

/** How to go again, or what comes by itself. In a session, `rival` is who the heat is against. */
export function again({ wave }: World, visit: Visit, run: Run | null = null, rival = ''): string {
  if (!wave) return 'R to go again, or wait a moment';
  if (run) {
    const theirs = run.rivalScores.at(-1);
    const answer = run.scores.length && theirs !== undefined ? `${rival} answers with ${theirs.toFixed(1)}. ` : '';
    if (run.over) return run.met.every(Boolean) ? 'That’s all three' : `${answer}That was the last wave`;
    return `${answer}Wave ${run.wave} of ${run.session.waves} is coming`;
  }
  if (!visit.movesOn) return 'R for the same wave, N for the next one';
  return `${visit.easier ? 'An easier set is coming' : 'The next wave is coming'}. R for the same one again`;
}

/** Which wave of the set this is, and the best ride so far. */
export function standing({ wave }: World, visit: Visit): string {
  const { wave: number, best } = visit;
  if (!wave) return '';
  const place = breakOf(visit.seed);
  return `${place ? `${PLACES[place].name}, wave` : 'Wave'} ${number} of ${SET}, ${wave.height.toFixed(1)} m${best === null ? '' : `\nBest ${best.toFixed(1)}`}`;
}

/** Keep a confirmed landing readable through the bottom turn that follows it. */
export function callout(moves: readonly Move[]): Move | undefined {
  const last = moves.at(-1);
  const previous = moves.at(-2);
  if (last?.name === 'bottom turn' && previous?.name === 'air' && last.at - previous.at < LIMITS.air.landed + 1) return previous;
  return last;
}

/** The name of a move that was just done. */
export function called({ name, turned, lasted, height }: Move): string {
  if (name === 'barrel') return `Barrel, ${lasted.toFixed(1)} s`;
  if (name === 'air') return turned > 300 ? 'Air 360' : turned > 150 ? 'Air 180' : `Air, ${height.toFixed(1)} m`;
  return name[0].toUpperCase() + name.slice(1);
}

const COUNT = ['no', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const many = (name: string, count: number) => (count === 1 ? `${name === 'air' ? 'an' : 'a'} ${name}` : `${COUNT[count] ?? count} ${name}s`);
/** Closer to the break than this is where the points are, and further than this is too far, in wave heights. */
const CLOSE = 3;
const FAR = 6;

/** What earned the score, in one line. */
export function earned({ moves, lost }: Ride): string {
  // Some of the same may still count.
  const cost = lost ? `The fall cost you ${moves.some(({ name }) => name === lost.name) ? 'one more' : many(lost.name, 1)}` : '';
  if (!moves.length) return cost || 'Turn up the wave and back down it for more';
  // The two kinds of move that were worth most.
  const kinds = new Map<string, { count: number; worth: number }>();
  for (const { name, worth } of moves) {
    const { count, worth: before } = kinds.get(name) ?? { count: 0, worth: 0 };
    kinds.set(name, { count: count + 1, worth: before + worth });
  }
  const best = [...kinds].sort(([, a], [, b]) => b.worth - a.worth).slice(0, 2).map(([name, { count }]) => many(name, count));
  const worth = moves.reduce((sum, move) => sum + move.worth, 0);
  const clear = moves.reduce((sum, move) => sum + move.worth * move.clear, 0) / worth;
  const where = cost ? '' : clear < CLOSE ? ' close to the break' : clear > FAR ? ', but far from the break' : '';
  const what = `${best.join(' and ')}${where}`;
  return `${what[0].toUpperCase()}${what.slice(1)}${cost ? `. ${cost}` : ''}`;
}

/** What is written by the surfer about a push, with how many good ones that makes in a row. */
export const timing = ({ timing: when }: Timed, row: number) =>
  when === 'short' ? 'Too short' : `${when[0].toUpperCase()}${when.slice(1)}${when === 'good' && row > 1 ? ` ×${row}` : ''}`;

/** The hint to give. On a left the turning keys are the other way round. */
export function hinted(hint: Hint, { wave }: World): string {
  const up = wave?.side === -1 ? 'A' : 'D';
  if (hint === 'air') return 'Let go near the lip to fly. Press Space again to land';
  if (hint === 'speed') return 'Press W to lean forward for speed';
  if (hint === 'pump') return 'Pump: W as you come over the top, let go to float back up, then W again';
  if (hint === 'bottom turn') return `Low on the wave, turn back up with ${up}`;
  if (hint === 'tap') return 'Tap A or D for small turns. Holding takes you all the way round';
  if (hint === 'tight') return 'Turn with S to snap or with Space to drive';
  return 'Hold Space through the turn, then release as you climb';
}
