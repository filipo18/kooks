import type { BreakId } from '../sim/surf/breaks.ts';

type Triple = readonly [number, number, number];

/**
 * Bearing runs from the beach towards the way the wave breaks, in degrees. Keep the sun behind the wave so light
 * comes through the top of it, and far enough out to sea that its glare stays clear of the rider.
 */
function light(height: number, bearing: number, sunlight: Triple, exposure: number, haze: number, disc: number, fill: number) {
  const up = height * Math.PI / 180;
  const round = bearing * Math.PI / 180;
  const sun: Triple = [Math.cos(up) * Math.cos(round), Math.sin(up), Math.cos(up) * Math.sin(round)];
  return { sun, sunlight, exposure, haze, disc, fill };
}

const places = {
  nursery: light(18, 175, [3.7, 3.06, 2.45], 1.17, 3.2, 0.08, 1),
  point: light(11, 171, [5.4, 3.18, 1.55], 1.09, 1.4, 1, 1.35),
  jetty: light(36, 172, [5, 4.55, 3.85], 1, 1, 1, 1),
  shelf: light(43, 166, [5.45, 5.12, 4.65], 0.96, 0.6, 1, 1),
  widow: light(19, 170, [3.75, 3.87, 3.72], 1.12, 1, 0, 1.75),
  lofoten: light(9, 168, [4.85, 3.23, 1.98], 1.13, 0.46, 0.39, 1.55),
  aurora: light(28, 168, [0.39, 0.54, 0.81], 2.25, 0.65, 0, 5.6),
};

/** In wave coordinates, so the worker and the picture agree even on a left. */
export const daylight = (place: BreakId | null) => places[place ?? 'jetty'];

/** The original beach. One unit of light is about 20 000 cd/m2. */
export const { sun: SUN, sunlight: SUNLIGHT } = daylight(null);

/** With no wave the sun stands ahead of the rider and to the left, and the land lies to the right. */
export const TURNED = 172 * Math.PI / 180 + 62 * Math.PI / 180;
