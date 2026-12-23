import type { BreakId } from '../sim/surf/breaks.ts';
import type { BoardId, RiderId } from '../sim/surf/gear.ts';

/** Who is drawn, on what, and where. Null is the open beach the game had before the season. */
export interface Dress {
  rider: RiderId;
  board: BoardId;
  place: BreakId | null;
}

/** What the menu wants to see up close, standing on the beach. */
export interface Showing {
  rider: RiderId;
  board: BoardId;
  focus: 'rider' | 'board';
}
