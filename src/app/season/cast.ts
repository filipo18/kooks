import type { BreakId } from '../../sim/surf/breaks.ts';
import type { BoardId, RiderId } from '../../sim/surf/gear.ts';

/** Everyone who speaks. The four surfers can be played, Mo and Pip can't. */
export type Voice = RiderId | 'mo' | 'pip';

/** What someone or something is good at, out of 5. docs/breaks.md has the measurements behind it. */
export interface Traits {
  speed: number;
  turns: number;
  air: number;
  barrel: number;
  steady: number;
}
export const TRAITS: Record<keyof Traits, string> = { speed: 'Speed', turns: 'Turns', air: 'Air', barrel: 'Barrel', steady: 'Steady' };

export const NAMES: Record<Voice, string> = { maya: 'Maya', teo: 'Teo', noa: 'Noa', sal: 'Sal', mo: 'Mo', pip: 'Pip' };

export const SURFERS: Record<RiderId, { name: string; style: string; about: string; traits: Traits }> = {
  maya: {
    name: 'Maya Reyes', style: 'Flow', about: 'Quit an office in October. Finds the easy line down any wave and makes it look planned.',
    traits: { speed: 3, turns: 4, air: 3, barrel: 3, steady: 3 },
  },
  teo: {
    name: 'Teo Vance', style: 'Power', about: 'Laid bricks for ten years. Buries the rail and leans until something gives. It is never him.',
    traits: { speed: 4, turns: 5, air: 2, barrel: 4, steady: 4 },
  },
  noa: {
    name: 'Noa Adeyemi', style: 'Air', about: 'Former gymnast. Treats the top of a wave as a suggestion.',
    traits: { speed: 3, turns: 4, air: 5, barrel: 2, steady: 3 },
  },
  sal: {
    name: 'Sal Moretti', style: 'Barrels', about: 'Forty years of waiting for the right moment, and rarely wrong about it.',
    traits: { speed: 3, turns: 2, air: 1, barrel: 5, steady: 5 },
  },
};

export const GEAR: Record<BoardId, { name: string; about: string; traits: Traits }> = {
  door: {
    name: 'The Door', about: 'Soft foam, eight feet, and about as easy to tip over as a door. Turns like one too.',
    traits: { speed: 3, turns: 1, air: 2, barrel: 4, steady: 5 },
  },
  shortboard: {
    name: 'The Shortboard', about: 'Does what you ask. Whether you asked for the right thing is up to you.',
    traits: { speed: 3, turns: 4, air: 4, barrel: 2, steady: 3 },
  },
  fish: {
    name: 'The Fish', about: 'Short, wide and quick where the wave is weak. Gets nervous where it isn’t.',
    traits: { speed: 4, turns: 5, air: 2, barrel: 4, steady: 2 },
  },
  needle: {
    name: 'The Needle', about: 'Long and thin, for waves that would rather you weren’t there. Holds on when others let go.',
    traits: { speed: 4, turns: 2, air: 3, barrel: 3, steady: 4 },
  },
};

export const PLACES: Record<BreakId, { name: string; season: string; about: string }> = {
  nursery: { name: 'The Nursery', season: 'Spring', about: 'Small, soft and forgiving. Everyone here started on it, whatever they tell you.' },
  point: { name: 'Long Point', season: 'Summer', about: 'A right that runs so long you have time to think. That is where most people go wrong.' },
  jetty: { name: 'The Jetty', season: 'Autumn', about: 'Short and steep, left and right. Do it quickly or not at all.' },
  shelf: { name: 'Razor Shelf', season: 'Early winter', about: 'Hollow, over a reef, and it mostly goes left. The best place to be is where you can’t be seen.' },
  widow: { name: 'The Widow', season: 'The last swell', about: 'Breaks in the biggest swell of the year and at no other time.' },
  lofoten: { name: 'Lofoten Islands', season: 'A trip north', about: 'A cold, clear bay above the Arctic Circle, with mountains on every side. It breaks left and right, and nobody there asks how good you are.' },
  aurora: { name: 'Lofoten Islands at night', season: 'A trip north, after dark', about: 'The same bay under the northern lights. Smaller, longer and slower than by day, because you’ll be looking up.' },
};
