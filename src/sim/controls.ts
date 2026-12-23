/** What the player is asking for on one physics step. Everything a device can do ends up here. */
export interface Controls {
  /** Lean on an edge. -1 is left, 1 is right. */
  edge: number;
  /** Weight on the feet. -1 is back, 1 is forward. */
  trim: number;
  /** Steer the kite. -1 is left, 1 is right. */
  steer: number;
  /** Tow speed down or up. */
  power: number;
  /** Legs bent while true. Letting go extends them. */
  crouch: boolean;
  release: boolean;
  restart: boolean;
  /** Take the next wave. */
  next: boolean;
}

export const neutralControls = (): Controls => ({
  edge: 0,
  trim: 0,
  steer: 0,
  power: 0,
  crouch: false,
  release: false,
  restart: false,
  next: false,
});
