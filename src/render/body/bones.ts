/**
 * The surfer's bones, in the order the body file keeps them. A bone called "half" sits in a joint and turns half as far
 * as the limb it carries, which keeps knees, elbows, hips and shoulders from folding flat when they bend a lot.
 */
export const MIDDLE = ['pelvis', 'spine1', 'spine2', 'spine3', 'spine4', 'chest', 'neck1', 'neck2', 'head'] as const;
export const FINGERS = [1, 2, 3, 4, 5].flatMap((finger) => [1, 2, 3].map((part) => `finger${finger}${part}`));
export const SIDE = [
  'clavicle', 'shoulderHalf', 'upper1', 'upper2', 'elbowHalf', 'fore1', 'fore2', 'hand', ...FINGERS,
  'hipHalf', 'thigh1', 'thigh2', 'kneeHalf', 'shin1', 'shin2', 'foot', 'toes',
];
/** Left first. The rider's left side is their front one. */
export const BONES: readonly string[] = [...MIDDLE, ...SIDE.map((name) => `${name}L`), ...SIDE.map((name) => `${name}R`)];

/** Teo's hems move independently. The calf flattens where it meets the cloth. */
export const WITH_SHORTS = [...BONES, 'hemL', 'hemR', 'calfL', 'calfR'];
