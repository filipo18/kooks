import type { BreakId } from '../../sim/surf/breaks.ts';
import type { Trip } from '../visit.ts';
import type { Practice } from './practice.ts';
import type { Session } from './sessions.ts';

/** Where the player wants to go. Without a session or something to practise they surf there freely. */
export interface Plan {
  place: BreakId;
  session: Session | null;
  practice?: Practice;
}

/** Which waves come for it. The first session at a break and a practice begin with the friendliest one. */
export const tripFor = ({ place, session, practice }: Plan): Trip => ({
  place,
  size: (practice ?? session)?.size ?? 0,
  session: Boolean(practice ?? session),
  any: Boolean(session && !session.id.endsWith('-1')),
  rights: Boolean(practice),
});
