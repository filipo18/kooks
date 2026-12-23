/** How high the sun stands, and which way it is, counted from the beach round to the way the wave breaks, rad. */
const HEIGHT = (36 * Math.PI) / 180;
const ROUND = (172 * Math.PI) / 180;

/**
 * Towards the sun: to the beach, up, and along the wave the way it breaks. It stands behind the wave, so light comes
 * through the top of it, and nearly straight out to sea, so its glare on the water stays clear of the rider.
 */
export const SUN: readonly [number, number, number] = [Math.cos(HEIGHT) * Math.cos(ROUND), Math.sin(HEIGHT), Math.cos(HEIGHT) * Math.sin(ROUND)];

/** With no wave the sky is turned this far, rad. The sun stands ahead of the rider and to the left, and the land lies to the right. */
export const TURNED = ROUND + (62 * Math.PI) / 180;

/** Sunlight on a surface facing it, down at the sea. One unit of light is about 20 000 cd/m2. */
export const SUNLIGHT: readonly [number, number, number] = [5, 4.55, 3.85];
