import { Vector3 } from 'three';

/** A pair, left then right. The left side is the front one on the board. */
export type Pair<T> = [T, T];

/**
 * A pose as a person would describe it: where the hips, hands and feet are and which way things point. Everything is a
 * place or a direction in picture space, so half way between two poses is again a pose.
 */
export interface Stance {
  /** The middle between the two hip joints. */
  hips: Vector3;
  hipsUp: Vector3;
  hipsFacing: Vector3;
  chestUp: Vector3;
  chestFacing: Vector3;
  /** Extra downward slope at the collarbones when the arms hang loose, rad. */
  shoulderDrop: number;
  look: Vector3;
  crown: Vector3;
  /** Wrists, the way the fingers point, the way the palms face, and how far the fingers are closed, 0 to 1. */
  hands: Pair<Vector3>;
  fingers: Pair<Vector3>;
  palms: Pair<Vector3>;
  grip: Pair<number>;
  /** The way each elbow and knee points. */
  elbows: Pair<Vector3>;
  knees: Pair<Vector3>;
  /** Ankles, the way the toes point, the way the instep faces, and how far the toes bend up from the foot, rad. */
  feet: Pair<Vector3>;
  toes: Pair<Vector3>;
  insteps: Pair<Vector3>;
  toeBend: Pair<number>;
}

const two = (): Pair<Vector3> => [new Vector3(), new Vector3()];
export const emptyStance = (): Stance => ({
  hips: new Vector3(), hipsUp: new Vector3(0, 1, 0), hipsFacing: new Vector3(1, 0, 0), chestUp: new Vector3(0, 1, 0), chestFacing: new Vector3(1, 0, 0),
  shoulderDrop: 0, look: new Vector3(1, 0, 0), crown: new Vector3(0, 1, 0), hands: two(), fingers: two(), palms: two(), grip: [0, 0], elbows: two(), knees: two(),
  feet: two(), toes: two(), insteps: two(), toeBend: [0, 0],
});

const PLACES = ['hips'] as const;
const WAYS = ['hipsUp', 'hipsFacing', 'chestUp', 'chestFacing', 'look', 'crown'] as const;
const PLACE_PAIRS = ['hands', 'feet'] as const;
const WAY_PAIRS = ['fingers', 'palms', 'elbows', 'knees', 'toes', 'insteps'] as const;
const NUMBERS = ['grip', 'toeBend'] as const;

/** Turns `to` part of the way from `from`, the short way round even between opposite directions. */
function towards(from: Vector3, to: Vector3, share: number, out: Vector3): void {
  const angle = from.angleTo(to);
  if (angle < 1e-4) {
    out.copy(to).normalize();
    return;
  }
  const axis = new Vector3().crossVectors(from, to);
  if (axis.lengthSq() < 1e-8) axis.set(from.y, from.z, from.x).cross(from);
  out.copy(from).normalize().applyAxisAngle(axis.normalize(), angle * share);
}

/** A pose part of the way from one to another. `out` may be either of them. */
export function mixStances(a: Stance, b: Stance, share: number, out: Stance): Stance {
  out.shoulderDrop = a.shoulderDrop + (b.shoulderDrop - a.shoulderDrop) * share;
  for (const key of PLACES) out[key].lerpVectors(a[key], b[key], share);
  for (const key of WAYS) towards(a[key], b[key], share, out[key]);
  for (const i of [0, 1] as const) {
    for (const key of PLACE_PAIRS) out[key][i].lerpVectors(a[key][i], b[key][i], share);
    for (const key of WAY_PAIRS) towards(a[key][i], b[key][i], share, out[key][i]);
    for (const key of NUMBERS) out[key][i] = a[key][i] + (b[key][i] - a[key][i]) * share;
  }
  return out;
}

/** Copies a pose, moved by `by`. */
export function copyStance(from: Stance, out: Stance, by?: Vector3): Stance {
  mixStances(from, from, 1, out);
  if (by) for (const p of [out.hips, ...out.hands, ...out.feet]) p.add(by);
  return out;
}
