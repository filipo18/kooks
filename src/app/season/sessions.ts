import type { BreakId } from '../../sim/surf/breaks.ts';
import type { MoveName } from '../../sim/surf/score.ts';
import type { Voice } from './cast.ts';

/** One thing to do in a session. Each is worth a star, and the first one is what it takes to get through. */
export type Goal =
  /** Stay on one wave this long, s. With a side, only waves that go that way count. */
  | { kind: 'ride'; seconds: number; side?: 1 | -1 }
  /** Do a move this often on one wave. `least` is how long a barrel or floater has to last, s, or how high an air goes, m. */
  | { kind: 'move'; move: MoveName | 'turn'; count: number; least?: number }
  /** Do all of these on one wave. */
  | { kind: 'mix'; moves: MoveName[] }
  /** One wave worth this many points. */
  | { kind: 'score'; points: number }
  /** The best two waves together worth this many points. */
  | { kind: 'total'; points: number }
  /** Win the heat. */
  | { kind: 'win' };

export interface Session {
  id: string;
  place: BreakId;
  name: string;
  /** How many waves there are, and which of the sizes of this break they are. */
  waves: number;
  size: number;
  goals: readonly [Goal, Goal, Goal];
  /** Who it is against, and what they score, wave by wave. */
  rival?: { who: Voice; scores: readonly number[] };
  /** How to do what it asks for, in keys. For a wave that breaks right. */
  tip?: string;
}

/** The season, in order. Three sessions at each break, the last one a heat. */
export const SESSIONS: readonly Session[] = [
  {
    id: 'nursery-1', place: 'nursery', name: 'First light', waves: 4, size: 0,
    goals: [{ kind: 'ride', seconds: 8 }, { kind: 'move', move: 'bottom turn', count: 1 }, { kind: 'move', move: 'turn', count: 3 }],
  },
  {
    id: 'nursery-2', place: 'nursery', name: 'Up and down', waves: 4, size: 1,
    goals: [{ kind: 'move', move: 'turn', count: 2 }, { kind: 'mix', moves: ['bottom turn', 'top turn'] }, { kind: 'move', move: 'turn', count: 5 }],
  },
  {
    id: 'nursery-3', place: 'nursery', name: 'Beaten by a child', waves: 4, size: 2,
    goals: [{ kind: 'win' }, { kind: 'score', points: 3 }, { kind: 'total', points: 6.5 }],
    rival: { who: 'pip', scores: [1.5, 1.9, 0.9, 1.7] },
  },
  {
    id: 'point-1', place: 'point', name: 'The long way home', waves: 4, size: 0,
    goals: [{ kind: 'ride', seconds: 20 }, { kind: 'move', move: 'turn', count: 5 }, { kind: 'move', move: 'turn', count: 8 }],
  },
  {
    id: 'point-2', place: 'point', name: 'Back to the foam', waves: 5, size: 1,
    goals: [{ kind: 'move', move: 'cutback', count: 1 }, { kind: 'move', move: 'cutback', count: 2 }, { kind: 'score', points: 4.5 }],
    tip: 'A cutback: out ahead of the foam, hold A and S until the board points back at it. Then turn round again with D.',
  },
  {
    id: 'point-3', place: 'point', name: 'The other one', waves: 4, size: 2,
    goals: [{ kind: 'win' }, { kind: 'score', points: 4.5 }, { kind: 'total', points: 8.5 }],
    rival: { who: 'teo', scores: [2.4, 1.9, 3.1, 2.7] },
  },
  {
    id: 'jetty-1', place: 'jetty', name: 'Both ways', waves: 5, size: 0,
    goals: [{ kind: 'ride', seconds: 8, side: -1 }, { kind: 'move', move: 'top turn', count: 2 }, { kind: 'score', points: 3 }],
  },
  {
    id: 'jetty-2', place: 'jetty', name: 'A suggestion', waves: 6, size: 1,
    goals: [{ kind: 'move', move: 'air', count: 1 }, { kind: 'move', move: 'air', count: 1, least: 0.8 }, { kind: 'mix', moves: ['air', 'top turn'] }],
    tip: 'Build speed with W. Switch to D and Space, then let go of both about three quarters up the face. Press Space again to land.',
  },
  {
    id: 'jetty-3', place: 'jetty', name: 'Nine lives', waves: 5, size: 2,
    goals: [{ kind: 'win' }, { kind: 'score', points: 4 }, { kind: 'total', points: 7.5 }],
    tip: 'For a bigger air, turn back down just before releasing Space. Point the nose along your path to land.',
    rival: { who: 'noa', scores: [1.7, 0.6, 1.9, 0.5, 1.8] },
  },
  {
    id: 'shelf-1', place: 'shelf', name: 'Wait for it', waves: 6, size: 0,
    goals: [{ kind: 'move', move: 'barrel', count: 1 }, { kind: 'move', move: 'barrel', count: 1, least: 1 }, { kind: 'ride', seconds: 15 }],
    tip: 'A barrel: hold S until the lip has caught up with you. Then hold W and Space, and stay low until you are out.',
  },
  {
    id: 'shelf-2', place: 'shelf', name: 'Out of sight', waves: 6, size: 1,
    goals: [{ kind: 'move', move: 'barrel', count: 1, least: 1.5 }, { kind: 'mix', moves: ['barrel', 'top turn'] }, { kind: 'move', move: 'barrel', count: 1, least: 2.5 }],
    tip: 'A barrel: hold S until the lip has caught up with you. Then hold W and Space, and stay low until you are out.',
  },
  {
    id: 'shelf-3', place: 'shelf', name: 'Patience', waves: 5, size: 2,
    goals: [{ kind: 'win' }, { kind: 'score', points: 6 }, { kind: 'total', points: 10 }],
    tip: 'One barrel you come out of can win it.',
    rival: { who: 'sal', scores: [1.7, 2.9, 2.2, 3.4, 2.4] },
  },
  {
    id: 'widow-1', place: 'widow', name: 'Just looking', waves: 5, size: 0,
    goals: [{ kind: 'ride', seconds: 10 }, { kind: 'move', move: 'bottom turn', count: 1 }, { kind: 'score', points: 3.5 }],
  },
  {
    id: 'widow-2', place: 'widow', name: 'Introduce yourself', waves: 5, size: 1,
    goals: [{ kind: 'move', move: 'turn', count: 3 }, { kind: 'score', points: 4.5 }, { kind: 'move', move: 'barrel', count: 1 }],
  },
  {
    id: 'widow-3', place: 'widow', name: 'The wall', waves: 5, size: 2,
    goals: [{ kind: 'win' }, { kind: 'score', points: 6 }, { kind: 'total', points: 11 }],
    tip: 'An air or a barrel is worth most. The Needle holds on best out here, the Shortboard turns quicker.',
    rival: { who: 'mo', scores: [2.8, 3.2, 1.9, 3.4, 3.1] },
  },
];

export const sessionsAt = (place: BreakId) => SESSIONS.filter((session) => session.place === place);
export const sessionCalled = (id: string) => SESSIONS.find((session) => session.id === id);

const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];

/** What a goal asks for, in a few words. */
export function asks(goal: Goal, rival: string): string {
  switch (goal.kind) {
    case 'ride': return `Ride ${goal.side === -1 ? 'a left' : goal.side === 1 ? 'a right' : 'one wave'} for ${goal.seconds} seconds`;
    case 'move': {
      const { move, count, least } = goal;
      if (move === 'air') return least ? `Land an air ${least} m high` : 'Land an air';
      if (move === 'barrel') return least ? `Stay in the barrel for ${least} ${least === 1 ? 'second' : 'seconds'}` : 'Ride through a barrel';
      return `${count === 1 ? `Do a ${move}` : `Do ${COUNT[count] ?? count} ${move}s`}${count > 1 ? ' on one wave' : ''}`;
    }
    case 'mix': return `${goal.moves.map((move, i) => (i ? move : `${move === 'air' ? 'An' : 'A'} ${move}`)).join(' and ')} on the same wave`;
    case 'score': return `Score ${goal.points} on one wave`;
    case 'total': return `Score ${goal.points} with your best two waves`;
    case 'win': return `Beat ${rival}`;
  }
}
